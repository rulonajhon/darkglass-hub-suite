import { beforeEach, describe, expect, it, vi } from "vitest";

// A tiny stand-in for the database: counts requests, and can lack a column.
const db = vi.hoisted(() => ({ tables: {} as Record<string, any[]>, missing: null as string | null, log: [] as { table: string; cols: string; from: number }[], failNext: false }));

vi.mock("./client", () => ({
  supabase: {
    from: (table: string) => {
      const q: any = { cols: "", ids: null as string[] | null, eqs: [] as [string, any][], a: 0, b: 999, count: false };
      const run = () => {
        db.log.push({ table, cols: q.cols, from: q.a });
        if (db.failNext) { db.failNext = false; return { data: null, error: { message: "offline" }, count: null }; }
        if (db.missing && q.cols.includes(db.missing)) return { data: null, error: { code: "42703", message: `column ${db.missing} does not exist` }, count: null };
        let rows = (db.tables[table] ?? []).filter((r) => (!q.ids || q.ids.includes(r.id)) && q.eqs.every(([k, v]: [string, any]) => r[k] === v));
        const count = q.count ? rows.length : null;
        rows = rows.slice(q.a, q.b + 1).map((r) => Object.fromEntries(q.cols.split(",").map((c: string) => c.trim()).filter((c: string) => c in r).map((c: string) => [c, r[c]])));
        return { data: rows, error: null, count };
      };
      const api: any = {
        select: (c: string, o?: any) => { q.cols = c; q.count = o?.count === "exact"; return api; },
        neq: () => api, order: () => api,
        eq: (k: string, v: any) => { q.eqs.push([k, v]); return api; },
        in: (_k: string, ids: string[]) => { q.ids = ids; return api; },
        range: (a: number, b: number) => { q.a = a; q.b = b; return api; },
        maybeSingle: async () => { const r = run(); return { data: r.data?.[0] ?? null, error: r.error }; },
        then: (ok: any, no: any) => Promise.resolve(run()).then(ok, no),
      };
      return api;
    },
  },
}));
vi.mock("@/lib/approvalDirectory", () => ({ registerApprovalDirectory: vi.fn(async () => {}) }));
vi.mock("@/lib/inactiveNames", () => ({ setInactiveNamesFromRoster: vi.fn() }));
vi.mock("@/lib/firebase/users", () => ({ getCompanyUsers: vi.fn() }));
vi.mock("./moduleActivityLog", () => ({ getModuleActivityLogByAction: vi.fn() }));

import { getCompanyUsers, getMyProfileId, invalidateCompanyUsersCache } from "./users";
import { getModuleRoleGateOverrides } from "./moduleRoleGates";

const person = (i: number, extra = {}) => ({
  id: `p${i}`, firebase_uid: `u${i}`, display_name: `Person ${i}`, role: "TECHNICIAN", is_active: true, working_hours: 7.5, meal_minutes: 30,
  schedule_timezone: "CST", master_list_extra_departments: null, personal_email: null, work_phone: null, tier_level: null, staff_note: null,
  presence_seen_at: null, presence_active_at: null, employment_type: null, frozen: null, seal_status: null, trainee_access_granted: null, ...extra,
});

beforeEach(() => {
  db.tables = {}; db.missing = null; db.log = []; db.failNext = false;
  invalidateCompanyUsersCache();
});

describe("getCompanyUsers", () => {
  const people = () => [
    ...Array.from({ length: 249 }, (_, i) => person(i)),
    person(249, { employment_type: "trainee", frozen: true, seal_status: "certified", trainee_access_granted: true, master_list_extra_departments: ["Parts"] }),
  ];

  it("reads the whole staff list in one request, without the work plans", async () => {
    db.tables.profiles = people();
    const rows = await getCompanyUsers();
    expect(rows).toHaveLength(250);
    expect(db.log).toHaveLength(1);
    expect(db.log[0].cols).not.toContain("work_plan");
  });

  it("gives the same people and values as reading it in parts, when a column isn't there yet", async () => {
    db.tables.profiles = people();
    const fast = await getCompanyUsers();
    invalidateCompanyUsersCache();
    db.log = [];
    db.missing = "staff_note"; // a migration that hasn't been run
    const parts = await getCompanyUsers();
    expect(db.log.length).toBeGreaterThan(10);
    // personal_email … staff_note share one read, so they come back empty together; here they're empty anyway.
    expect(parts).toEqual(fast);
  });

  it("gets everyone past 1,000 people", async () => {
    db.tables.profiles = Array.from({ length: 1001 }, (_, i) => person(i));
    expect(await getCompanyUsers()).toHaveLength(1001);
    expect(db.log).toHaveLength(2);
  });
});

describe("getMyProfileId", () => {
  it("asks once however many parts of the page want it, and again for another sign-in", async () => {
    db.tables.profiles = [person(1), person(2)];
    expect(await Promise.all([getMyProfileId("u1"), getMyProfileId("u1"), getMyProfileId("u1")])).toEqual(["p1", "p1", "p1"]);
    expect(db.log).toHaveLength(1);
    expect(await getMyProfileId("u2")).toBe("p2");
  });

  it("doesn't remember a failure or a missing profile", async () => {
    db.tables.profiles = [person(3)];
    db.failNext = true;
    expect(await getMyProfileId("u3")).toBeNull();
    expect(await getMyProfileId("u3")).toBe("p3");
  });
});

describe("getModuleRoleGateOverrides", () => {
  it("reads every page of permissions", async () => {
    db.tables.module_role_gate_overrides = Array.from({ length: 2953 }, (_, i) => ({ id: `g${i}`, module_slug: "hr", submodule_slug: `s${i % 50}`, role: `R${i}` }));
    const out = await getModuleRoleGateOverrides();
    expect(Object.values(out).flat()).toHaveLength(2953);
    expect(db.log.map((l) => l.from)).toEqual([0, 1000, 2000]);
  });
});
