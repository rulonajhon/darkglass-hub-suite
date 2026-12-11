import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/supabase/messaging", () => ({ getOrCreateDmThread: vi.fn(), sendMessage: vi.fn() }));
vi.mock("@/lib/supabase/notifications", () => ({ createNotification: vi.fn() }));

import { getModule } from "@/lib/modules";
import { hydrateModuleRoleGates } from "@/lib/moduleAccess";
import { canAccessSubmodule } from "@/lib/submoduleAccess";
import { deptCoachingLogPath, parseDeptCoachingLink } from "@/lib/supabase/deptCoachingLogs";
import { canCoachRole, coachingRank, isCoach } from "./deptCoaching";

const TECH = ["TECHNICIAN", "TECHNICIAN_MANAGER", "BRANCH_MANAGER", "SENIOR_BRANCH_MANAGER", "TECHNICAL_ASSISTANT_DIRECTOR", "TECHNICAL_DIRECTOR"];
const by = (role: string, extraRoles: string[] = []) => ({ role, extraRoles });

describe("who can coach whom — technicians", () => {
  it("each one coaches everyone below them, never their own level or up", () => {
    for (let c = 0; c < TECH.length; c++) for (let e = 0; e < TECH.length; e++) {
      expect(canCoachRole("tech", by(TECH[c]), TECH[e]), `${TECH[c]} → ${TECH[e]}`).toBe(c > e);
    }
  });
  it("goes by the main role: an extra role neither gives nor takes away a place", () => {
    expect(canCoachRole("tech", by("PARTS_MANAGER", ["BRANCH_MANAGER"]), "TECHNICIAN")).toBe(false);
    expect(canCoachRole("tech", by("BRANCH_MANAGER", ["TECHNICIAN_MANAGER", "TECHNICIAN"]), "TECHNICIAN_MANAGER")).toBe(true);
  });
  it("reads a role however it's spelled", () => {
    expect(coachingRank("tech", "Branch Manager")).toBe(3);
    expect(canCoachRole("tech", by("Branch Manager"), "technician manager")).toBe(true);
  });
  it("stays inside the department", () => {
    expect(canCoachRole("tech", by("TECHNICAL_DIRECTOR"), "CSR_AGENT")).toBe(false);
    expect(canCoachRole("tech", by("CSR_MANAGER"), "TECHNICIAN")).toBe(false);
    expect(canCoachRole("tech", by("HR_MANAGER"), "TECHNICIAN")).toBe(false);
    expect(canCoachRole("hr", by("TECHNICAL_DIRECTOR"), "HR")).toBe(false);
  });
});

describe("who can coach whom — HR", () => {
  it("HR Manager coaches HR", () => {
    expect(canCoachRole("hr", by("HR_MANAGER"), "HR")).toBe(true);
    expect(canCoachRole("hr", by("HR_MANAGER"), "HR_MANAGER")).toBe(false);
    expect(canCoachRole("hr", by("HR"), "HR")).toBe(false);
    expect(isCoach("hr", by("HR"))).toBe(false);
  });
});

describe("Admin, Super Admin and IT", () => {
  it("coach anyone in either department, and nobody outside them", () => {
    for (const role of ["ADMIN", "SUPERADMIN", "IT"]) {
      expect(canCoachRole("tech", by(role), "TECHNICAL_DIRECTOR")).toBe(true);
      expect(canCoachRole("hr", by(role), "HR_MANAGER")).toBe(true);
      expect(canCoachRole("tech", by(role), "CSR_AGENT")).toBe(false);
    }
    expect(canCoachRole("hr", by("HR", ["ADMIN"]), "HR_MANAGER")).toBe(true);
  });
});

describe("the Coaching Log tiles", () => {
  const tech = getModule("branch-technician")!.submodules.find((s) => s.slug === "tech-coaching-log")! as any;
  const hr = getModule("hr")!.submodules.find((s) => s.slug === "hr-coaching-log")! as any;
  const csr = getModule("csr")!.submodules.find((s) => s.slug === "coaching-log")! as any;
  const acc = getModule("accounting")!.submodules.find((s) => s.slug === "accounting-coaching-log")! as any;

  it("open for their own department and Admins only", () => {
    for (const role of [...TECH, "ADMIN", "SUPERADMIN", "IT"]) expect(canAccessSubmodule(role, [], "branch-technician", tech), role).toBe(true);
    for (const role of ["HR", "HR_MANAGER", "FINANCE", "CSR_AGENT", "CSR_MANAGER", "PARTS", "SENIOR_MANAGER", "BIZOPS_SENIOR_MANAGER"]) expect(canAccessSubmodule(role, [], "branch-technician", tech), role).toBe(false);
    for (const role of ["HR", "HR_MANAGER", "ADMIN", "SUPERADMIN"]) expect(canAccessSubmodule(role, [], "hr", hr), role).toBe(true);
    for (const role of [...TECH, "CSR_MANAGER", "PARTS_MANAGER", "FINANCE", "SENIOR_MANAGER"]) expect(canAccessSubmodule(role, [], "hr", hr), role).toBe(false);
  });
  it("HR and technicians can't open CSR's or Accounting's", () => {
    for (const role of [...TECH, "HR", "HR_MANAGER"]) {
      expect(canAccessSubmodule(role, [], "csr", csr), role).toBe(false);
      expect(canAccessSubmodule(role, [], "accounting", acc), role).toBe(false);
    }
  });
  it("an Accessibility Management choice for the page still wins", () => {
    hydrateModuleRoleGates({ "branch-technician:tech-coaching-log": ["TECHNICAL_DIRECTOR"] });
    expect(canAccessSubmodule("TECHNICIAN", [], "branch-technician", tech)).toBe(false);
    hydrateModuleRoleGates({});
  });
  it("links to a log read back as the same log", () => {
    for (const dept of ["hr", "tech"] as const) expect(parseDeptCoachingLink(`https://x.com${deptCoachingLogPath(dept, "abc-1")}`)).toEqual({ dept, logId: "abc-1" });
    expect(parseDeptCoachingLink("/m/csr/coaching-log?log=abc")).toBeNull();
    expect(deptCoachingLogPath("tech", "x")).toContain(`/m/branch-technician/${tech.slug}`);
    expect(deptCoachingLogPath("hr", "x")).toContain(`/m/hr/${hr.slug}`);
  });
});
