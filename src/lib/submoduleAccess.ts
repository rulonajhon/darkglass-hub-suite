/**
 * Single source of truth for "can this role open this (module, submodule)"
 * — mirrors the step-by-step gate logic m.$module.$submodule.tsx actually
 * enforces (CSR restriction, admin-module gate with its it-tickets/
 * user-management/activity-log/internal-message-support carve-outs,
 * company-settings, and the generic Dashboard-hardcoded-or-DB-override
 * gate), collapsed into one synchronous boolean. Used by surfaces that
 * only LIST/LINK to submodules (home.tsx's module cards, ModuleNavigator's
 * quick-switch dropdown) so they don't advertise something the same user
 * would immediately be blocked from opening — that route's own checks
 * remain the actual enforcement; this is a read-only mirror of them, not a
 * replacement.
 */
import { isSubmoduleAllowed, isSubmoduleAllowedForTrainee, isSubmoduleAllowedForFrozen, isCompanySuperAdminRole, normalizeRole, isTechScopedViewer, TECH_SCOPED_PAGES, withIncludedRoles } from "./roleLabels";
import { getDashboardRoleGate, hasDashboardAccess } from "./dashboardAccess";
import { getModuleRoleGate, getEmailVaultGrant, MODULE_LEVEL_GATE_SLUG } from "./moduleAccess";
import { canSeeTicketTour } from "./tours/ticketTours";
import { guideDepartmentFor } from "./tours/guideDepartments";

const DASHBOARD_FAMILY_MODULES = new Set(["dashboard", "hr", "accounting", "csr"]);

/**
 * The per-page role list a (module, submodule) is gated by. A company
 * override saved against the page's REAL module (what Accessibility
 * Management writes, e.g. ("accounting", "expenses")) always wins. Only
 * when there's none do the Dashboard-family modules fall back to
 * getDashboardRoleGate's hardcoded defaults — which look overrides up under
 * the "dashboard" namespace for most slugs, so using it FIRST (as this used
 * to) silently ignored a real ("accounting", "expenses") override and read
 * Accounting → Expenses as open to every role.
 */
/** Super Admin as primary or extra role — the same test as the database's is_company_superadmin(). */
export function isEmailVaultSuperAdmin(role: string | null | undefined, extraRoles: string[] | null | undefined): boolean {
  return withIncludedRoles([role, ...(extraRoles ?? [])]).includes("SUPERADMIN");
}

/**
 * Admin → Email Vault (migration 0436): Super Admin, or someone a Super
 * Admin added on the page itself (moduleAccess.ts's getEmailVaultGrant).
 * By person, so no role gate or Accessibility Management override applies —
 * RLS enforces the same rule.
 */
export function canOpenEmailVault(role: string | null | undefined, extraRoles: string[] | null | undefined): boolean {
  return isEmailVaultSuperAdmin(role, extraRoles) || getEmailVaultGrant() === true;
}

export function resolveSubmoduleAllowedRoles(moduleSlug: string, subSlug: string, explicitModuleOverride: string[] | null): string[] | null {
  if (explicitModuleOverride) return explicitModuleOverride;
  const borrowed = BORROWED_DEFAULT_GATES[`${moduleSlug}:${subSlug}`];
  if (borrowed) return resolveSubmoduleAllowedRoles(borrowed.moduleSlug, borrowed.subSlug, null);
  return DASHBOARD_FAMILY_MODULES.has(moduleSlug) ? getDashboardRoleGate(subSlug) : null;
}

/**
 * A copy of a page in another module that starts with the ORIGINAL page's
 * audience (its own Accessibility override, else its hardcoded default)
 * until the company sets one for the copy itself. Report → LTP Report is
 * CSR → LTP Report: Admin, CSR Manager and BizOps by default, never the
 * whole Report module (which every CSR Associate and technician can open).
 * Keyed "module:submodule", same as Accessibility Management's rows.
 */
export const BORROWED_DEFAULT_GATES: Record<string, { moduleSlug: string; subSlug: string }> = {
  "report:report-ltp-report": { moduleSlug: "csr", subSlug: "ltp-report" },
  // Branch/Technician has no default gates of its own (dashboardAccess.ts has this one): HR, Accounting and others can open the module, not this page.
  "branch-technician:tech-coaching-log": { moduleSlug: "dashboard", subSlug: "tech-coaching-log" },
};

/**
 * The module's "Whole Module" gate (Accessibility Management's module-level
 * box, stored under MODULE_LEVEL_GATE_SLUG). When set it's authoritative for
 * every page inside the module — same rule home.tsx and m.$module.tsx
 * already apply to the module tile/grid. The submodule route never checked
 * it, so a pasted /m/accounting/expenses link opened for a role locked out
 * of Accounting entirely.
 */
export function passesModuleLevelGate(role: string | null | undefined, extraRoles: string[] | null | undefined, moduleSlug: string): boolean {
  // Admin is exempt: it already has its own dedicated page gate (Admin/
  // SuperAdmin plus per-page carve-outs for IT Tickets, User Management,
  // Activity Logs, Technician Whereabouts, Messages), and its module-level
  // list is narrower than those carve-outs — applying it here would bounce
  // IT out of IT Tickets, HR out of User Management, etc.
  if (moduleSlug === "admin") return true;
  const moduleLevelGate = getModuleRoleGate(moduleSlug, MODULE_LEVEL_GATE_SLUG);
  return !moduleLevelGate || hasDashboardAccess(moduleLevelGate, role, extraRoles);
}

export const ADMIN_MODULE_ROLES = ["ADMIN", "SUPERADMIN"];
// DEFAULTS only, not floors — a company can widen or narrow any of these
// three from Accessibility Management (module "admin", the matching
// submodule slug) exactly like any other page, via module_role_gate_
// overrides. This list is only what a company gets until it configures its
// own; see canAccessSubmodule below, which checks explicitModuleOverride
// first and falls back to these.
export const USER_MANAGEMENT_DEFAULT_ROLES = ["HR", "FINANCE", "MANAGER", "SENIOR_BRANCH_MANAGER", "ADMIN", "SUPERADMIN"];
export const ACTIVITY_LOG_DEFAULT_ROLES = ["SENIOR_BRANCH_MANAGER", "ADMIN", "SUPERADMIN"];
// Technical Director oversees dispatch/route visibility company-wide, same
// operational reason Senior Branch Manager already gets a broader default
// above for Activity Logs — full Admin access isn't needed just to see
// where technicians are.
export const WHEREABOUTS_DEFAULT_ROLES = ["TECHNICAL_DIRECTOR", "ADMIN", "SUPERADMIN"];
/** Guides → BizOps Operations: BizOps roles plus Admin / SuperAdmin (primary or extra role). */
export const BIZOPS_GUIDE_DEFAULT_ROLES = ["BIZOPS_ASSOCIATE", "BIZOPS_TEAM_LEADER", "BIZOPS_MANAGER", "BIZOPS_SENIOR_MANAGER", "ADMIN", "SUPERADMIN", "SUPERSUPERADMIN"];
/** Claims → Pre-Auth: Claims, Parts and BizOps roles plus Admin / SuperAdmin (primary or extra role). */
export const PRE_AUTH_DEFAULT_ROLES = [
  "CLAIMS", "CLAIMS_TEAM_LEADER", "CLAIMS_MANAGER",
  "PARTS", "PARTS_TEAM_LEADER", "PARTS_MANAGER",
  "BIZOPS_ASSOCIATE", "BIZOPS_TEAM_LEADER", "BIZOPS_MANAGER", "BIZOPS_SENIOR_MANAGER",
  "ADMIN", "SUPERADMIN", "SUPERSUPERADMIN",
];
// Admin-module submodules open to everyone regardless of the admin gate —
// company-wide utilities, same carve-out as m.$module.$submodule.tsx's own.
const ALL_ROLES_ADMIN_SUBMODULES = new Set(["internal-message-support"]);

export function canAccessSubmodule(
  role: string | null | undefined,
  extraRoles: string[] | null | undefined,
  moduleSlug: string,
  sub: { slug: string; custom?: string },
  isTrainee?: boolean,
  isFrozen?: boolean
): boolean {
  if (isTrainee && !isSubmoduleAllowedForTrainee(isTrainee, moduleSlug, sub.slug)) return false;
  if (isFrozen && !isSubmoduleAllowedForFrozen(isFrozen, moduleSlug, sub.slug)) return false;
  // Technical Assistant Director's technician-only HR / Accounting pages — none of the gates below apply.
  if (isTechScopedViewer(role, extraRoles, moduleSlug)) return TECH_SCOPED_PAGES[moduleSlug].has(sub.slug);

  const isAllRolesAdminSubmodule = moduleSlug === "admin" && ALL_ROLES_ADMIN_SUBMODULES.has(sub.slug);
  if (!passesModuleLevelGate(role, extraRoles, moduleSlug)) return false;
  if (moduleSlug === "admin" && sub.custom === "email-vault") return canOpenEmailVault(role, extraRoles);

  const explicitModuleOverride = getModuleRoleGate(moduleSlug, sub.slug);
  // Same resolver m.$module.$submodule.tsx uses — keep them identical.
  const moduleAllowedRoles = resolveSubmoduleAllowedRoles(moduleSlug, sub.slug, explicitModuleOverride);

  if (!explicitModuleOverride && !isSubmoduleAllowed(role, moduleSlug, sub.slug, extraRoles)) return false;

  const isUserManagementSubmodule = sub.custom === "user-management";
  const isActivityLogSubmodule = sub.custom === "universal-activity-log";
  const isWhereaboutsSubmodule = sub.custom === "technician-whereabouts";
  const hasAdminAccess = hasDashboardAccess(ADMIN_MODULE_ROLES, role, extraRoles);
  const hasItTicketsAccess = sub.custom === "it-tickets" && hasDashboardAccess(getDashboardRoleGate("it-tickets") || [], role, extraRoles);

  if (
    moduleSlug === "admin" &&
    !hasAdminAccess &&
    !hasItTicketsAccess &&
    !ALL_ROLES_ADMIN_SUBMODULES.has(sub.slug) &&
    !isUserManagementSubmodule &&
    !isActivityLogSubmodule &&
    !isWhereaboutsSubmodule
  ) {
    return false;
  }

  if (isUserManagementSubmodule && !hasDashboardAccess(explicitModuleOverride ?? USER_MANAGEMENT_DEFAULT_ROLES, role, extraRoles)) return false;
  if (isActivityLogSubmodule && !hasDashboardAccess(explicitModuleOverride ?? ACTIVITY_LOG_DEFAULT_ROLES, role, extraRoles)) return false;
  if (isWhereaboutsSubmodule && !hasDashboardAccess(explicitModuleOverride ?? WHEREABOUTS_DEFAULT_ROLES, role, extraRoles)) return false;
  if (sub.custom === "company-settings" && !isCompanySuperAdminRole(role, extraRoles)) return false;
  if (sub.custom === "bizops-guide" && !hasDashboardAccess(explicitModuleOverride ?? BIZOPS_GUIDE_DEFAULT_ROLES, role, extraRoles)) return false;
  if ((sub.custom === "pre-auth" || sub.custom === "claims-guide") && !hasDashboardAccess(explicitModuleOverride ?? PRE_AUTH_DEFAULT_ROLES, role, extraRoles)) return false;
  // Guides → department tiles: that department's roles only (Admin / SuperAdmin see every one).
  const guideDept = String(sub.custom ?? "").startsWith("guide-") ? guideDepartmentFor(sub.custom) : null;
  if (guideDept && !explicitModuleOverride && !canSeeTicketTour(guideDept.roleKey, role, extraRoles)) return false;

  // Same carve-out as the admin-module gate above (ALL_ROLES_ADMIN_SUBMODULES)
  // — internal-message-support must stay unrestrictable even if a company
  // configures a role-gate override for it via Accessibility Management,
  // which doesn't know this submodule is meant to be exempt. See
  // m.$module.$submodule.tsx's identical moduleAccessOk exemption.
  if (moduleAllowedRoles && !isAllRolesAdminSubmodule && !hasDashboardAccess(moduleAllowedRoles, role, extraRoles)) return false;

  return true;
}
