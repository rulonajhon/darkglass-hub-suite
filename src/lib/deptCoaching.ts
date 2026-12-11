/**
 * Coaching Log for HR and for technicians (migration 0522): who can coach
 * whom. By MAIN role — extra roles are often only there for access. The
 * database enforces the same ladders (dept_coaching_rank); this only decides
 * what the pages offer.
 */
import { hasDashboardAccess } from "@/lib/dashboardAccess";
import { normalizeRole } from "@/lib/roleLabels";

export type CoachingDept = "hr" | "tech";

/** Lowest first: each one coaches everyone below them. */
export const COACHING_LADDER: Record<CoachingDept, readonly string[]> = {
  // Technician = Tier 1 to Tier 3.
  tech: ["TECHNICIAN", "TECHNICIAN_MANAGER", "BRANCH_MANAGER", "SENIOR_BRANCH_MANAGER", "TECHNICAL_ASSISTANT_DIRECTOR", "TECHNICAL_DIRECTOR"],
  hr: ["HR", "HR_MANAGER"],
};

/** Place on the department's ladder (1 = lowest), or null when they're not in it. */
export function coachingRank(dept: CoachingDept, role: string | null | undefined): number | null {
  const i = COACHING_LADDER[dept].indexOf(normalizeRole(role));
  return i < 0 ? null : i + 1;
}

/** Admin, Super Admin and IT coach anyone and see every log, in both departments. */
export const isCoachingAdmin = (role: string | null | undefined, extraRoles: string[] | null | undefined): boolean =>
  hasDashboardAccess(["ADMIN", "SUPERADMIN", "SUPERSUPERADMIN"], role, extraRoles);

interface Coach {
  role: string | null | undefined;
  extraRoles: string[] | null | undefined;
}

/** May this person write a coaching log for someone with this main role? */
export function canCoachRole(dept: CoachingDept, coach: Coach, employeeRole: string | null | undefined): boolean {
  const theirs = coachingRank(dept, employeeRole);
  if (theirs === null) return false;
  return isCoachingAdmin(coach.role, coach.extraRoles) || (coachingRank(dept, coach.role) ?? 0) > theirs;
}

/** Is there anyone in the department they could coach? */
export const isCoach = (dept: CoachingDept, coach: Coach): boolean =>
  COACHING_LADDER[dept].some((r) => canCoachRole(dept, coach, r));
