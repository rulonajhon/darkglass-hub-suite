import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/client", () => ({ supabase: {} }));

import { EMPTY_REOPEN_SCOPE, extendedUntil, isLockedFor, locksForGroup, lockStateOf, payrollLockGroupOf, type PayrollPeriodLock } from "./payrollPeriodLocks";

describe("payroll lock — extending a reopen", () => {
  it("adds hours and minutes to the current end, not to now", () => {
    expect(extendedUntil("2026-12-01T18:14:00.000Z", 90)).toBe("2026-12-01T19:44:00.000Z");
    expect(extendedUntil("2026-12-01T23:30:00.000Z", 60)).toBe("2026-12-02T00:30:00.000Z");
  });
});

const now = new Date("2026-11-30T16:00:00Z");
const lock = (over: Partial<PayrollPeriodLock> = {}): PayrollPeriodLock => ({
  id: "l1",
  group: "tech",
  grouped: true,
  periodStart: "2026-11-08",
  periodEnd: "2026-11-21",
  lockAt: "2026-11-24T17:01:00Z",
  reopenedUntil: null,
  reopenReason: null,
  reopenScope: EMPTY_REOPEN_SCOPE,
  updatedByName: null,
  updatedAt: "2026-11-24T17:01:00Z",
  ...over,
});
const reopened = (scope: Partial<typeof EMPTY_REOPEN_SCOPE>) =>
  lock({ reopenedUntil: "2026-11-30T18:00:00Z", reopenReason: "taxes", reopenScope: { ...EMPTY_REOPEN_SCOPE, ...scope } });

describe("payroll lock — who a reopen covers", () => {
  it("locked past the cutoff, open before it", () => {
    expect(isLockedFor(lock(), { editorId: "shin" }, now)).toBe(true);
    expect(isLockedFor(lock({ lockAt: "2026-12-01T00:00:00Z" }), { editorId: "shin" }, now)).toBe(false);
  });

  it("a plain reopen opens it for everyone", () => {
    expect(isLockedFor(reopened({}), { editorId: "anyone", employeeId: "zac" }, now)).toBe(false);
  });

  it("an editor list keeps everyone else out", () => {
    const l = reopened({ editors: ["shin"] });
    expect(isLockedFor(l, { editorId: "shin" }, now)).toBe(false);
    expect(isLockedFor(l, { editorId: "angella" }, now)).toBe(true);
    expect(isLockedFor(l, { editorId: null }, now)).toBe(true);
  });

  it("an employee list opens only those employees (and isn't checked without one)", () => {
    const l = reopened({ employees: ["zac"] });
    expect(isLockedFor(l, { editorId: "shin", employeeId: "zac" }, now)).toBe(false);
    expect(isLockedFor(l, { editorId: "shin", employeeId: "farrah" }, now)).toBe(true);
    expect(isLockedFor(l, { editorId: "shin" }, now)).toBe(false);
  });

  it("areas don't close it here — the database refuses the other areas", () => {
    expect(isLockedFor(reopened({ areas: ["taxes"] }), { editorId: "shin", employeeId: "zac" }, now)).toBe(false);
    const st = lockStateOf(reopened({ areas: ["taxes", "paystubs"] }), now);
    expect(st.kind === "reopened" && st.scope.areas).toEqual(["taxes", "paystubs"]);
  });

  it("locks again by itself when the reopen ends", () => {
    expect(isLockedFor(reopened({ editors: ["shin"] }), { editorId: "shin" }, new Date("2026-11-30T19:00:00Z"))).toBe(true);
  });
});

describe("payroll lock — separate PH / US Office / Technician cutoffs", () => {
  it("puts each employee on one payroll", () => {
    expect(payrollLockGroupOf({ assignedBranch: "Philippines", role: "CSR" })).toBe("ph");
    expect(payrollLockGroupOf({ assignedBranch: "Philippines", role: "TECHNICIAN" })).toBe("ph");
    expect(payrollLockGroupOf({ assignedBranch: "Dallas", role: "TECHNICIAN" })).toBe("tech");
    expect(payrollLockGroupOf({ assignedBranch: "Dallas", role: "Branch Manager" })).toBe("tech");
    expect(payrollLockGroupOf({ assignedBranch: "Dallas", role: "CSR_MANAGER" })).toBe("us_office");
    expect(payrollLockGroupOf({ assignedBranch: null, role: null })).toBe("us_office");
  });
  it("a payroll sees only its own locks, plus a lock from before the split", () => {
    const locks = [lock({ id: "ph", group: "ph" }), lock({ id: "tech", group: "tech" }), lock({ id: "old", grouped: false })];
    expect(locksForGroup(locks, "ph").map((l) => l.id)).toEqual(["ph", "old"]);
    expect(locksForGroup(locks, "us_office").map((l) => l.id)).toEqual(["old"]);
  });
});
