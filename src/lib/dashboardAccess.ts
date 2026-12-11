import { normalizeRole, withIncludedRoles, ATTENDANCE_MANAGER_TIER_ROLES_ARRAY } from "./roleLabels";
import { getModuleRoleGate } from "./moduleAccess";

/**
 * Role gates for the Dashboard module's submodules (mod.slug === "dashboard"),
 * plus hr-dashboard, accounting-dashboard, and the CSR module's daily-report/
 * team-composition even though they now live in their own HR/Accounting/CSR
 * modules (see modules.ts and getDashboardRoleGate below) — moving modules
 * didn't change who's allowed to open them. Keyed by submodule slug. A
 * submodule with no entry here is open to every signed-in user (e.g. the
 * Employee Self-Service Portal).
 *
 * SUPERADMIN always passes regardless of this list — same convention as the
 * admin-module gate in m.$module.$submodule.tsx.
 */
export const DASHBOARD_ROLE_GATES: Record<string, string[]> = {
  "daily-activity": ["ADMIN", "BIZOPS_MANAGER", "BIZOPS_SENIOR_MANAGER", "BIZOPS_TEAM_LEADER", "BIZOPS_ASSOCIATE", "CSR_MANAGER", "HR", "MANAGER", "SENIOR_MANAGER"],
  // Same slice of the Daily Activity Report, restricted to Technical Support
  // itself (TRIAGE_USER/TRIAGE_MANAGER) plus the same oversight roles above —
  // a Technical Support agent can see their own team's activity here even
  // though they can't open the company-wide daily-activity tile.
  "triage-dashboard": ["ADMIN", "BIZOPS_MANAGER", "BIZOPS_SENIOR_MANAGER", "BIZOPS_TEAM_LEADER", "BIZOPS_ASSOCIATE", "HR", "MANAGER", "SENIOR_MANAGER", "TRIAGE_USER", "TRIAGE_MANAGER"],
  "overall-status": ["ADMIN", "BIZOPS_MANAGER", "BIZOPS_SENIOR_MANAGER", "BIZOPS_TEAM_LEADER", "BIZOPS_ASSOCIATE", "MANAGER", "SENIOR_MANAGER"],
  "accounting-dashboard": ["ADMIN", "FINANCE"],
  // Manager-tier roles (see ATTENDANCE_MANAGER_TIER_ROLES_ARRAY) are scoped to
  // their own direct reports here (AttendanceMonitoringPage.tsx's
  // visibleAttendanceProfileIds) — ADMIN/HR/FINANCE/SUPERADMIN see everyone.
  "attendance-monitoring": ["ADMIN", "HR", "FINANCE", "TECHNICAL_ASSISTANT_DIRECTOR", ...ATTENDANCE_MANAGER_TIER_ROLES_ARRAY],
  "payroll-calculation": ["ADMIN", "FINANCE"],
  // Accounting → Paystubs (custom: "paystubs", migration 0418) — same as
  // Payroll. The rows themselves are Finance / HR / Admin only (RLS).
  "paystubs": ["ADMIN", "FINANCE"],
  "expense-tracking": ["ADMIN", "FINANCE"],
  // Technician Incentives (custom: "incentives", migration 0426) — one page
  // under both HR and Accounting: HR submits, Finance approves (approving
  // writes payroll). The rows themselves are HR / Admin / Finance only (RLS).
  "incentives": ["ADMIN", "HR", "FINANCE"],
  // View access matches expense-tracking (SUPERADMIN always bypasses per
  // hasDashboardAccess) — write access (scheduling/editing a trip) is
  // further restricted inside FlashTechCalendarPage.tsx itself and by the
  // flash_tech_trips RLS policies (migration 0129) to just those three.
  "flash-tech-calendar": ["ADMIN", "FINANCE"],
  // Whole-page gate — every CSR role needs to pass this to open the page at
  // all, since its To Do List tab is for everyone. The Team List and Team
  // Composition tabs narrow further INSIDE CSRMainDashboard.tsx itself
  // (Team List: Manager + Team Leader; Team Composition: Manager only) —
  // that's UI-level tab visibility, not a second role gate here.
  "csr-dashboard": ["ADMIN", "CSR_MANAGER", "BIZOPS_MANAGER", "BIZOPS_SENIOR_MANAGER", "BIZOPS_TEAM_LEADER", "BIZOPS_ASSOCIATE", "CSR_AGENT", "CSR_TEAM_LEADER"],
  // Manager tier, plus Team Leader (scoped to just their own team inside
  // CSRTeamDailyReport.tsx itself — a Team Leader sees only their own
  // team's rows there, never every team). A plain CSR Associate (CSR_AGENT)
  // still doesn't fill this in or see it at all, per explicit request.
  "daily-report": ["ADMIN", "CSR_MANAGER", "BIZOPS_MANAGER", "BIZOPS_SENIOR_MANAGER", "BIZOPS_TEAM_LEADER", "BIZOPS_ASSOCIATE", "CSR_TEAM_LEADER"],
  // Self-entry counterpart to "daily-report" above — same audience as it
  // USED to be (every CSR role); this one still needs CSR_AGENT, since
  // agents are the ones logging their own GH numbers here. Replaces the old
  // "self-service" tally tile (CsrSelfServiceTally.tsx, deleted); CSR_MANAGER
  // additionally gets the aggregated cross-agent view here (CsrGhTracker.tsx's
  // own isCsrManagerRole check), everyone else the agent-facing one.
  "gh-tracker": ["ADMIN", "CSR_MANAGER", "BIZOPS_MANAGER", "BIZOPS_SENIOR_MANAGER", "BIZOPS_TEAM_LEADER", "BIZOPS_ASSOCIATE", "CSR_AGENT", "CSR_TEAM_LEADER"],
  // Manager tier only, same as daily-report — neither a plain CSR Associate
  // nor a CSR Team Leader sees this per-branch aging report either.
  "ltp-report": ["ADMIN", "CSR_MANAGER", "BIZOPS_MANAGER", "BIZOPS_SENIOR_MANAGER", "BIZOPS_TEAM_LEADER", "BIZOPS_ASSOCIATE"],
  // Reschedule Requests (custom: "csr-reschedule-requests") — same CSR-wide
  // audience as gh-tracker; view-only there too (no approve/reject, just
  // Phone DX/Rerouted/Notes annotation).
  "reschedule-requests": ["ADMIN", "CSR_MANAGER", "BIZOPS_MANAGER", "BIZOPS_SENIOR_MANAGER", "BIZOPS_TEAM_LEADER", "BIZOPS_ASSOCIATE", "CSR_AGENT", "CSR_TEAM_LEADER"],
  // CSR module's own-slug copy of Candidate Reviews (modules.ts's
  // csrMod.submodules — "csr-candidate-reviews", not the bare
  // "candidate-reviews" every other module's copy shares) — Manager tier
  // only, per explicit request; HR's own copy (and every other module's) is
  // unaffected, since they're gated by the shared "candidate-reviews" slug
  // instead of this one.
  "csr-candidate-reviews": ["ADMIN", "CSR_MANAGER", "BIZOPS_MANAGER", "BIZOPS_SENIOR_MANAGER"],
  "hr-dashboard": ["ADMIN", "HR"],
  // HR module's Paperworks page (custom: "hr-paperworks") — the Automated
  // Forms group that used to live inside hr-dashboard's own sidebar. Same
  // audience as hr-dashboard, since it's the same sensitive form-sending
  // tooling just moved to its own module.
  "hr-paperworks": ["ADMIN", "HR"],
  // HR module's To-Do List (custom: "hr-todo-list" — the new-hire setup
  // checklist, migration 0220). Same audience as hr-dashboard; keyed by its
  // submodule slug since mod.slug === "hr" routes through getDashboardRoleGate.
  "todo-list": ["ADMIN", "HR"],
  // HR module's Technician Form Checklist (custom: "technician-form-checklist") — same audience as hr-dashboard/todo-list.
  "technician-form-checklist": ["ADMIN", "HR"],
  // HR module's Hiring Analytics (custom: "hiring-analytics") — candidate
  // status/team-activity charts, same audience as the rest of Hiring.
  "hiring-analytics": ["ADMIN", "HR"],
  // HR module's Training List (custom: "training-list") — per-branch roster
  // of technicians currently in their trainee window, editable training end
  // date. Same audience as the rest of HR.
  "training-list": ["ADMIN", "HR"],
  // Same sensitivity as hr-dashboard — personal emails, addresses, DOB-
  // adjacent contact info per branch.
  "staff-list": ["ADMIN", "HR"],
  // Company-wide for ADMIN/HR/FINANCE/SUPERADMIN; manager-tier roles (see
  // ATTENDANCE_MANAGER_TIER_ROLES_ARRAY) can also open this now, scoped to
  // their own reports inside AbsentListPage.tsx's
  // visibleEmployeeMonitoringProfileIds — a Team Leader sees only their
  // direct reports, Branch Manager tier and up sees their whole downward
  // chain. Same audience shape as attendance-monitoring above.
  "absent-list": ["ADMIN", "HR", "FINANCE", "TECHNICAL_ASSISTANT_DIRECTOR", ...ATTENDANCE_MANAGER_TIER_ROLES_ARRAY],
  "live-chat-support": ["ADMIN", "BIZOPS_MANAGER", "BIZOPS_SENIOR_MANAGER", "BIZOPS_TEAM_LEADER", "BIZOPS_ASSOCIATE", "CSR_AGENT", "CSR_TEAM_LEADER", "CSR_MANAGER"],
  // CSR Coaching Log (migration 0356): agents only ever see their own logs (RLS). Not HR (0522).
  "coaching-log": ["ADMIN", "CSR_MANAGER", "CSR_TEAM_LEADER", "CSR_AGENT", "SENIOR_MANAGER"],
  // Accounting Coaching Log (migration 0433): plain Accounting staff only ever see their own logs (RLS). Not HR (0522).
  "accounting-coaching-log": ["ADMIN", "FINANCE", "SENIOR_MANAGER"],
  // HR's and the technicians' Coaching Logs (migration 0522): who sees which log is by the ladder in lib/deptCoaching.ts (RLS).
  "hr-coaching-log": ["ADMIN", "HR"],
  "tech-coaching-log": ["ADMIN", "TECHNICIAN", "TECHNICIAN_MANAGER", "BRANCH_MANAGER", "SENIOR_BRANCH_MANAGER", "TECHNICAL_ASSISTANT_DIRECTOR", "TECHNICAL_DIRECTOR"],
  // Tech Damages (migration 0440): Finance / Admin write, HR reads (RLS too).
  "tech-damages": ["ADMIN", "FINANCE", "HR"],
  // Daily Mileage (migration 0451): Finance / Admin read and write (RLS too).
  "daily-mileage": ["ADMIN", "FINANCE"],
  // IT Tickets now lives only in the Admin module (m.$module.$submodule.tsx
  // reuses this same list via getDashboardRoleGate("it-tickets") to carve
  // an exception into the Admin-module's Admin/SuperAdmin-only gate) — IT
  // and Admin get full edit/delete, Senior-tier managers are view-only,
  // both enforced again inside ItTicketsPage.tsx and by the it_tickets RLS
  // policies (migration 0112), not just this list.
  "it-tickets": ["IT", "ADMIN", "SENIOR_MANAGER", "SENIOR_BRANCH_MANAGER", "BIZOPS_SENIOR_MANAGER"],
  // Tickets module's Receiving Status (custom: "receiving-status") — Admin
  // and above only. Reached via the special-case in m.$module.$submodule.tsx
  // (sub.custom === "receiving-status"), not the mod.slug === "dashboard" |
  // "hr" | "accounting" list above, since the Tickets module also has its
  // own unrelated "todo-list" submodule that must NOT inherit HR's
  // "todo-list" gate if "tickets" were added to that list wholesale.
  "receiving-status": ["ADMIN"],
};

/**
 * Company overrides (migration 0151, module_role_gate_overrides — shared
 * with every other module, see moduleAccess.ts) win over the hardcoded
 * default above. Every one of getDashboardRoleGate()'s 9 call sites (incl.
 * a server-side check in liveChatBridge.ts) stays synchronous and unaware
 * an override cache even exists; it just starts seeing the company's
 * customized list once auth.tsx's hydration resolves.
 */
const CSR_MODULE_SUBMODULE_SLUGS = new Set([
  "csr-dashboard",
  "daily-report",
  "gh-tracker",
  "ltp-report",
  "csr-daily-report",
  "call-tracker",
  "csr-status-summary",
  "reschedule-requests",
  "csr-candidate-reviews",
  "coaching-log",
]);

export function getDashboardRoleGate(subSlug: string): string[] | null {
  // hr-dashboard, accounting-dashboard, and the CSR module's submodules
  // (CSR_MODULE_SUBMODULE_SLUGS — daily-report/team-composition were born
  // there directly, the other three moved from the Dashboard module) each
  // have their overrides under the "hr"/"accounting"/"csr" namespace
  // instead of "dashboard" (see
  // modules.ts; migrations 0219_hr_module_role_gate_rename.sql,
  // 0249_accounting_module_role_gate_rename.sql, and
  // 0269_csr_module_role_gate_rename.sql moved the existing rows for the
  // ones that had any), matching what AccessibilityManagementPage.tsx's
  // gateRows now reports as their module. Every other submodule here still
  // queries "dashboard" as before.
  const overrideModuleSlug =
    subSlug === "hr-dashboard" ? "hr" :
    subSlug === "accounting-dashboard" ? "accounting" :
    CSR_MODULE_SUBMODULE_SLUGS.has(subSlug) ? "csr" :
    "dashboard";
  return getModuleRoleGate(overrideModuleSlug, subSlug) ?? DASHBOARD_ROLE_GATES[subSlug] ?? null;
}

/**
 * True if `role` (primary) or anything in `extraRoles` satisfies one of the
 * `allowedRoles` for a gated page. SUPERADMIN always passes. A role passes
 * wherever a role it includes does (ROLE_INCLUDES — Accounting Manager
 * wherever Accounting is allowed), company overrides included.
 */
export function hasDashboardAccess(
  allowedRoles: string[],
  role: string | null | undefined,
  extraRoles: string[] | null | undefined
): boolean {
  // Super Admin, or a primary role carrying its access (IT).
  if (withIncludedRoles([role]).includes("SUPERADMIN")) return true;
  // normalizeRole() so legacy space-separated role values (e.g. "CSR Manager")
  // still match the underscore-form codes in allowedRoles (e.g. "CSR_MANAGER").
  const normalizedAllowed = allowedRoles.map((r) => normalizeRole(r));
  return withIncludedRoles([role, ...(extraRoles || [])]).some((r) => normalizedAllowed.includes(r));
}
