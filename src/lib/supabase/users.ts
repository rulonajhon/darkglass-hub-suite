/**
 * Supabase user/profile service.
 *
 * Model:
 *  - Firebase Auth owns the login credential (email/password) + uid.
 *  - Supabase `profiles` stores who that uid is: company, role, username, etc.
 *  - RLS auto-scopes every read/write to the caller's company.
 *
 * Creating a user:
 *  - We create the Firebase Auth credential using a SECONDARY Firebase app so
 *    the currently logged-in admin is NOT signed out.
 *  - Then we insert the matching row into Supabase `profiles`.
 */

import { setInactiveNamesFromRoster } from "@/lib/inactiveNames";
import { registerApprovalDirectory } from "@/lib/approvalDirectory";
import { initializeApp, deleteApp, getApps } from "firebase/app";
import { getAuth, createUserWithEmailAndPassword } from "firebase/auth";
import { supabase } from "./client";
import { getCompanyUsers as getFirestoreCompanyUsers } from "@/lib/firebase/users";
import { getModuleActivityLogByAction } from "./moduleActivityLog";

export type UserRole =
  | "SUPERSUPERADMIN" // Platform-level: access to all companies, creates/manages companies+admins
  | "SUPERADMIN"    // Per-company: same as ADMIN, plus can edit its own company's record
  | "ADMIN"         // Company admin, full access to company data
  | "MANAGER"       // Can manage tickets, employees, reports
  | "SENIOR_MANAGER" // Senior tier of MANAGER (generic, not branch/BizOps-specific)
  | "CSR"           // Customer Service Rep, ticket management
  | "TECHNICIAN"    // Field technician
  | "TECHNICIAN_MANAGER" // Field technician manager (supervises techs)
  | "DISPATCHER"    // Dispatch management
  | "HR"            // HR and payroll access
  | "IT"            // IT support
  | "PARTS"         // Parts management
  | "FINANCE"       // Financial reports and billing
  | "CSR_AGENT" | "CSR_TEAM_LEADER" | "CSR_MANAGER"
  | "BRANCH_MANAGER" | "SENIOR_BRANCH_MANAGER" | "CLAIMS_MANAGER"
  | "PARTS_MANAGER" | "PARTS_TEAM_LEADER" | "PARTS_ORDER" | "EBAY" | "BIZOPS_ASSOCIATE" | "BIZOPS_TEAM_LEADER" | "BIZOPS_MANAGER" | "BIZOPS_SENIOR_MANAGER" | "CLAIMS"
  | "TRIAGE_USER" | "TRIAGE_MANAGER" | "TECHNICAL_DIRECTOR" | "TECHNICAL_ASSISTANT_DIRECTOR" | "CLAIMS_TEAM_LEADER"
  | "SENIOR_DIRECTOR" | "ASSISTANT_MANAGER" | "SALES_MANAGER" | "ACCOUNTING_MANAGER" | "HR_MANAGER";

/** profiles.seal_status (migration 0532): Seal System Certified, Seal System Trainee, or not seal (null). */
export type SealStatus = "certified" | "trainee" | null;

export interface ProfileRow {
  id: string;
  firebase_uid: string;
  company_id: string;
  email: string;
  username: string | null;
  display_name: string | null;
  role: UserRole;
  /** Additional roles beyond the primary one. Stored as text[] in Postgres. */
  extra_roles: UserRole[] | null;
  phone_number: string | null;
  department: string | null;
  manager_name: string | null;
  assigned_branch: string | null;
  branch_access: string | null;
  technician_id: string | null;
  po_initials: string | null;
  email_report_location: string | null;
  sms_status: string | null;
  off_days: number[] | null;
  required_check_in: string | null;
  required_check_out: string | null;
  /** Explicit override for the Time In/Out-derived scheduled shift length — see migration 0109. */
  working_hours: number | null;
  /** How many minutes this person's meal break should be. Not enforced anywhere yet, just stored/shown. */
  meal_minutes: number | null;
  /** Which zone required_check_in/required_check_out are actually in — "CST" or "EST". See migration 0155. */
  schedule_timezone: "CST" | "EST" | null;
  /** Extra Master List department tabs this person also shows up under, on top of their real/primary one. See migration 0159. */
  master_list_extra_departments: string[] | null;
  /** Personal (non-company) email — Staff List's per-branch tab. See migration 0162. */
  personal_email: string | null;
  /** A second phone number, distinct from phone_number — Staff List's per-branch tab. See migration 0162. */
  work_phone: string | null;
  /** Technician skill tier (e.g. "Tier 2") — NOT an org role, just free text from Staff List. See migration 0162. */
  tier_level: string | null;
  /** Free-text note shown on Staff List's per-branch tab. See migration 0162. */
  staff_note: string | null;
  /** Sealed-system status — "certified", "trainee" (seal system trainee) or null. Its own field because seal doesn't follow tier_level one-to-one. Best-effort fetch; null if migration 0532 hasn't been run. */
  seal_status: SealStatus;
  /** Heartbeat/activity presence — see migration 0163 and touchPresenceSeen/touchPresenceActive. */
  presence_seen_at: string | null;
  presence_active_at: string | null;
  /** Not on getCompanyUsers() rows (it was 90% of that download) — read one person's with getProfileByUsername(). */
  work_plan?: Record<string, any> | null;
  /** Trainee vs Regular — see migration 0152. Fetched separately/best-effort in getCompanyUsers (like working_hours/meal_minutes below), so it defaults to "regular" instead of breaking the whole roster if that migration hasn't been run yet. */
  employment_type: "trainee" | "regular";
  /** HR-initiated freeze (migration 0223) — see roleLabels.ts's isSubmoduleAllowedForFrozen. Same best-effort fetch pattern as employment_type; defaults to false. */
  frozen: boolean;
  /** HR override (migration 0268/0271) — a trainee with this set gets full access to their real role's modules/submodules despite employment_type still being "trainee" (see getProfileForLogin's isTrainee). Same best-effort fetch pattern as employment_type/frozen; defaults to false. */
  trainee_access_granted: boolean;
  is_active: boolean;
  /** Set by AdminUserManagementPage.tsx's Reset Password actions — see migration 0103. Forces a redirect to /profile until they change it (__root.tsx). */
  must_change_password: boolean;
  /** Consecutive failed sign-in attempts — see migration 0122 / loginLockoutBridge.ts. Resets to 0 on a successful login. */
  failed_login_count: number;
  /** Set once failed_login_count reaches 5; the account can't sign in again until this passes (or an admin clicks "Unlock Now" on LoginLockoutsPage.tsx). */
  locked_until: string | null;
  created_at: string;
}

/**
 * Generate username from display name: "Jhon Norban Rulona" -> "Jhon.Rulona"
 */
export function generateUsername(displayName: string): string {
  const parts = displayName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0];
  return `${parts[0]}.${parts[parts.length - 1]}`;
}

/**
 * Get the profile for a Firebase uid (for login). Returns the auth-relevant fields.
 * Uses the company legacy_code as the companyId the rest of the app expects.
 * companyLoginAlias is a second, optional string that also works as the
 * "Company ID" typed at login (see migration 0066).
 */
export async function getProfileForLogin(firebaseUid: string): Promise<{
  email: string;
  companyId: string;
  companyLoginAlias: string | null;
  /** false only when this profile's company has been frozen (companies.is_active
   *  = false) — true (never blocks) when there's no company at all, i.e. the
   *  platform SUPERSUPERADMIN, who isn't subject to company freezes. */
  companyIsActive: boolean;
  role: string;
  /** Secondary roles this profile also holds, beyond the primary `role` — see getMyRoles(). Selected in the same row fetch as everything else here, so this is free (no extra round trip). */
  extraRoles: string[];
  displayName: string;
  isActive: boolean;
  workPlan: Record<string, any> | null;
  branchAccess: string | null;
  mustChangePassword: boolean;
  /** Trainee vs Regular (Master List's Employment Status column, migration 0152) — drives the "trainee sees only Employee Self-Service" restriction, see roleLabels.ts's isSubmoduleAllowedForTrainee. */
  isTrainee: boolean;
  /** HR-initiated freeze (migration 0223) — drives the narrower "frozen sees only Messages" restriction, see roleLabels.ts's isSubmoduleAllowedForFrozen. Independent of isTrainee/role. */
  isFrozen: boolean;
  scheduleTimezone: string | null;
} | null> {
  let { data, error } = await supabase
    .from("profiles")
    .select("email, role, extra_roles, display_name, is_active, work_plan, branch_access, must_change_password, employment_type, frozen, trainee_access_granted, schedule_timezone, companies:company_id (legacy_code, login_alias, is_active)")
    .eq("firebase_uid", firebaseUid)
    .maybeSingle();

  // 42703 = "a selected column doesn't exist" — either migration 0223
  // (frozen) or 0268/0271 (trainee_access_granted) hasn't been run yet. This runs
  // on every login, so falling back to the pre-0223/0268/0271 SELECT (both
  // default to false) has to work, not just degrade — a broken login for
  // the entire company is a much worse failure than one missing feature.
  if (error?.code === "42703") {
    ({ data, error } = await supabase
      .from("profiles")
      .select("email, role, extra_roles, display_name, is_active, work_plan, branch_access, must_change_password, employment_type, companies:company_id (legacy_code, login_alias, is_active)")
      .eq("firebase_uid", firebaseUid)
      .maybeSingle());
  }

  if (error) {
    console.error("getProfileForLogin error:", error.message);
    return null;
  }
  if (!data) return null;

  const legacyCode = (data as any).companies?.legacy_code ?? "";
  const loginAlias = (data as any).companies?.login_alias ?? null;
  const companyIsActive = (data as any).companies?.is_active ?? true;
  return {
    email: data.email,
    companyId: legacyCode,
    companyLoginAlias: loginAlias,
    companyIsActive,
    role: data.role,
    extraRoles: ((data as any).extra_roles as string[] | null) ?? [],
    displayName: data.display_name ?? data.email,
    isActive: data.is_active,
    workPlan: (data as any).work_plan ?? null,
    branchAccess: (data as any).branch_access ?? null,
    mustChangePassword: (data as any).must_change_password ?? false,
    // A trainee with trainee_access_granted set (migration 0268/0271, HR's "Grant
    // Access" button on Master List's Trainee tab) gets full access to their
    // real role despite employment_type still reading "trainee" — the
    // restriction itself (roleLabels.ts's isModuleAllowedForTrainee) never
    // needs to know about the override, since it just stops seeing isTrainee
    // as true once granted.
    isTrainee: (data as any).employment_type === "trainee" && (data as any).trainee_access_granted !== true,
    isFrozen: (data as any).frozen === true,
    /** Master List time zone ("CST" / "EST") — drives todayISO() (src/lib/localDate.ts). */
    scheduleTimezone: ((data as any).schedule_timezone as string | null) ?? null,
  };
}

/**
 * Force (or clear) "must change password on next login" for one or more
 * profiles — see migration 0103. Used by AdminUserManagementPage.tsx's
 * Reset Password / Reset All Passwords actions (value=true), and by
 * profile.tsx after a successful self-service password change (value=false).
 */
export async function setMustChangePassword(profileIds: string[], value: boolean): Promise<void> {
  if (profileIds.length === 0) return;
  const { error } = await supabase.from("profiles").update({ must_change_password: value }).in("id", profileIds);
  if (error) throw new Error(error.message);
}

/**
 * Freezes (or unfreezes) a technician's account — see migration 0223.
 * While frozen: desktop module gating restricts them to Messages only
 * (roleLabels.ts's isSubmoduleAllowedForFrozen), the ticket detail route
 * blocks entirely, and two DB triggers block their own timecard punch and
 * any ticket write server-side, not just in the UI. Unfreezing just clears
 * the flag; the stamped frozen_at/frozen_by/frozen_by_name are left as a
 * historical record of the last freeze, overwritten the next time this is
 * called with frozen=true.
 */
export async function setProfileFrozen(profileId: string, frozen: boolean, actorId: string, actorName: string): Promise<void> {
  const { error } = await supabase
    .from("profiles")
    .update(
      frozen
        ? { frozen: true, frozen_at: new Date().toISOString(), frozen_by: actorId, frozen_by_name: actorName }
        : { frozen: false }
    )
    .eq("id", profileId);
  if (error) throw new Error(error.message);
}

/**
 * Grants (or revokes) a trainee's full access to their real role — see
 * migration 0268/0271. Only lifts the access restriction (roleLabels.ts's
 * isModuleAllowedForTrainee/isSubmoduleAllowedForTrainee, via
 * getProfileForLogin's isTrainee); employment_type itself is left alone, so
 * Master List's Employment Status column keeps reading "Trainee" for
 * payroll/HR classification. Takes effect the next time they log in or
 * reload (same as the Frozen restriction above — this isn't pushed live to
 * an already-open session). Revoking just clears the flag; the stamped
 * trainee_access_granted_at/_by/_by_name are left as a historical record of
 * the last grant, overwritten the next time this is called with granted=true.
 */
export async function setTraineeAccessGranted(profileId: string, granted: boolean, actorId: string, actorName: string): Promise<void> {
  const { error } = await supabase
    .from("profiles")
    .update(
      granted
        ? { trainee_access_granted: true, trainee_access_granted_at: new Date().toISOString(), trainee_access_granted_by: actorId, trainee_access_granted_by_name: actorName }
        : { trainee_access_granted: false }
    )
    .eq("id", profileId);
  if (error) throw new Error(error.message);
}

/** Clears the caller's own must_change_password flag by Firebase uid — used right after a successful self-service password change. */
export async function clearMyMustChangePassword(firebaseUid: string): Promise<void> {
  const { error } = await supabase.from("profiles").update({ must_change_password: false }).eq("firebase_uid", firebaseUid);
  if (error) throw new Error(error.message);
}

/** Update a profile's last login timestamp (best-effort). */
export async function touchLastLogin(firebaseUid: string): Promise<void> {
  const { error } = await supabase
    .from("profiles")
    .update({ last_login: new Date().toISOString() })
    .eq("firebase_uid", firebaseUid);
  if (error) console.warn("touchLastLogin skipped:", error.message);
}

/**
 * Presence heartbeat (migration 0163) — written every ~60s while the app
 * is open, regardless of activity. Master List's Online/Idle/Offline
 * column treats a stale presence_seen_at as Offline (see auth.tsx for the
 * interval that calls this).
 */
export async function touchPresenceSeen(firebaseUid: string): Promise<void> {
  const { error } = await supabase
    .from("profiles")
    .update({ presence_seen_at: new Date().toISOString() })
    .eq("firebase_uid", firebaseUid);
  if (error) console.warn("touchPresenceSeen skipped:", error.message);
}

/**
 * Presence activity (migration 0163) — written only on real user
 * interaction (mouse/keyboard/scroll/touch), throttled client-side.
 * Master List treats a stale presence_active_at (but fresh
 * presence_seen_at) as Idle.
 */
export async function touchPresenceActive(firebaseUid: string): Promise<void> {
  const { error } = await supabase
    .from("profiles")
    .update({ presence_active_at: new Date().toISOString() })
    .eq("firebase_uid", firebaseUid);
  if (error) console.warn("touchPresenceActive skipped:", error.message);
}

/**
 * Look up a user's email by username within a company (by legacy company code).
 * Used for username login BEFORE authentication — so there is no Supabase
 * session yet and RLS would block a direct table read. We call a SECURITY
 * DEFINER RPC (`login_email_for_username`) that safely resolves the username
 * to a single email without leaking any other company data.
 */
export async function getUserByUsername(
  username: string,
  companyLegacyCode: string
): Promise<{ email: string; isActive: boolean } | null> {
  const { data, error } = await supabase.rpc("login_email_for_username", {
    p_username: username,
    p_company_code: companyLegacyCode,
  });
  if (error) {
    // Surface the real reason. A missing function (migration not run) reports
    // a 404/"function ... does not exist" here — very different from a genuine
    // "no matching user".
    console.error("getUserByUsername RPC error:", error);
    throw new Error(`Username lookup failed: ${error.message}`);
  }
  // RPC returns the email string (or null) for an active matching profile.
  if (!data) return null;
  return { email: data as string, isActive: true };
}

/**
 * Is this Company ID currently valid for any company? Called only after
 * getUserByUsername comes back empty, to tell the user "wrong company
 * code" apart from "wrong username" instead of always blaming the
 * username.
 */
export async function isValidCompanyCode(companyCode: string): Promise<boolean> {
  const { data, error } = await supabase.rpc("login_company_code_is_valid", {
    p_company_code: companyCode,
  });
  if (error) {
    console.error("isValidCompanyCode RPC error:", error);
    // Fail open — don't invent a "wrong company code" message off a broken check.
    return true;
  }
  return Boolean(data);
}

/**
 * Resolve the current user's Supabase profile id (uuid) from their Firebase
 * uid. Cheap, scoped by RLS. Returns null if the profile hasn't been created
 * yet (e.g. legacy Firebase-only user pre-migration).
 */
export async function getMyProfileId(firebaseUid: string): Promise<string | null> {
  if (!firebaseUid) return null;
  if (myProfileId?.uid === firebaseUid) return myProfileId.promise;
  const promise = fetchMyProfileId(firebaseUid);
  const entry = { uid: firebaseUid, promise };
  myProfileId = entry;
  // Only a found id is kept: not found / failed is asked again next time.
  void promise.then((id) => { if (!id && myProfileId === entry) myProfileId = null; }, () => { if (myProfileId === entry) myProfileId = null; });
  return promise;
}

// A sign-in's profile id never changes, and ~10 parts of every page each ask
// for it as they open — one request answers them all.
let myProfileId: { uid: string; promise: Promise<string | null> } | null = null;

async function fetchMyProfileId(firebaseUid: string): Promise<string | null> {
  const { data, error } = await supabase
    .from("profiles")
    .select("id")
    .eq("firebase_uid", firebaseUid)
    .maybeSingle();
  if (error) {
    console.error("getMyProfileId error:", error.message);
    return null;
  }
  return data?.id ?? null;
}

/**
 * The signed-in person's profile id and company uuid (profiles.company_id),
 * for inserts into tables whose company_id is a uuid. useAuth().companyId
 * can be the legacy company code instead (e.g. "COMP001" — what the storage
 * folders still use), which Postgres rejects as a uuid.
 */
export async function getMyProfileAndCompanyIds(firebaseUid: string): Promise<{ profileId: string; companyId: string } | null> {
  if (!firebaseUid) return null;
  const { data, error } = await supabase
    .from("profiles")
    .select("id, company_id")
    .eq("firebase_uid", firebaseUid)
    .maybeSingle();
  if (error) {
    console.error("getMyProfileAndCompanyIds error:", error.message);
    return null;
  }
  return data?.id && data.company_id ? { profileId: data.id, companyId: data.company_id } : null;
}

/**
 * Resolve the current user's primary role + extra_roles from their Firebase
 * uid. Used by page-level role gates (useAuth().role alone doesn't carry
 * extra_roles — see getProfileForLogin).
 */
export async function getMyRoles(firebaseUid: string): Promise<{ role: string | null; extraRoles: string[] }> {
  if (!firebaseUid) return { role: null, extraRoles: [] };
  const { data, error } = await supabase
    .from("profiles")
    .select("role, extra_roles")
    .eq("firebase_uid", firebaseUid)
    .maybeSingle();
  if (error) {
    console.error("getMyRoles error:", error.message);
    return { role: null, extraRoles: [] };
  }
  return { role: (data?.role as string | undefined) ?? null, extraRoles: (data?.extra_roles as string[] | null) ?? [] };
}

/**
 * Firebase uids of every profile with roleCode as either their PRIMARY
 * role or one of their extra_roles — for notification fan-out that needs
 * to reach secondary-role holders too, not just the primary-role lookup
 * Firestore's users_index.userType supports (see getUidsForFirestoreRole
 * in lib/firebase/notifications.ts). No company_id filter needed:
 * profiles_select RLS already scopes plain selects to the caller's own
 * company.
 */
export async function getFirebaseUidsForRole(roleCode: string): Promise<string[]> {
  return getFirebaseUidsForRoles([roleCode]);
}

/** Same as getFirebaseUidsForRole, but for a whole role list at once (matches ANY of them, as either primary or extra role). */
export async function getFirebaseUidsForRoles(roleCodes: string[]): Promise<string[]> {
  if (roleCodes.length === 0) return [];
  const { data, error } = await supabase
    .from("profiles")
    .select("firebase_uid, role, extra_roles")
    .eq("is_active", true)
    .or(roleCodes.map((code) => `role.eq.${code},extra_roles.cs.{${code}}`).join(","));
  if (error) {
    console.error("getFirebaseUidsForRoles error:", error.message);
    return [];
  }
  return (data ?? []).map((r: any) => r.firebase_uid as string).filter(Boolean);
}

/**
 * The caller's own editable account fields — used by the self-service
 * /profile page. Distinct from getProfileForLogin (login-time only, no
 * phone/department/branch) and getMyProfileSchedule (schedule fields only).
 */
export async function getMyFullProfile(firebaseUid: string): Promise<{
  profileId: string;
  email: string;
  displayName: string;
  phoneNumber: string;
  department: string;
  assignedBranch: string;
  poInitials: string;
  role: string;
  requiredCheckIn: string;
  requiredCheckOut: string;
  scheduleTimezone: "CST" | "EST";
  workingHours: number | null;
  mealMinutes: number | null;
} | null> {
  const { data, error } = await supabase
    .from("profiles")
    .select("id, email, display_name, phone_number, department, assigned_branch, po_initials, role, required_check_in, required_check_out")
    .eq("firebase_uid", firebaseUid)
    .maybeSingle();
  if (error) {
    console.error("getMyFullProfile error:", error.message);
    return null;
  }
  if (!data) return null;

  // Fetched separately, best-effort — if migration 0109 hasn't been applied
  // yet (or any future optional column has an issue), that must never take
  // down the rest of this profile (name/phone/department/etc), which is
  // exactly what happened when this was one combined select: a single
  // column-not-found error nulled out the ENTIRE profile, breaking Save
  // ("Could not resolve your profile") for fields that have nothing to do
  // with Working Hours/Meal Time.
  let workingHours: number | null = null;
  let mealMinutes: number | null = null;
  let scheduleTimezone: "CST" | "EST" = "CST";
  const { data: extra, error: extraError } = await supabase
    .from("profiles")
    .select("working_hours, meal_minutes, schedule_timezone")
    .eq("id", data.id)
    .maybeSingle();
  if (extraError) {
    console.error("getMyFullProfile (working_hours/meal_minutes/schedule_timezone) error:", extraError.message);
  } else {
    workingHours = extra?.working_hours ?? null;
    mealMinutes = extra?.meal_minutes ?? null;
    scheduleTimezone = (extra?.schedule_timezone as "CST" | "EST" | null) ?? "CST";
  }

  return {
    profileId: data.id,
    email: data.email,
    displayName: data.display_name ?? "",
    phoneNumber: data.phone_number ?? "",
    department: data.department ?? "",
    assignedBranch: data.assigned_branch ?? "",
    poInitials: data.po_initials ?? "",
    role: data.role,
    requiredCheckIn: data.required_check_in ?? "",
    requiredCheckOut: data.required_check_out ?? "",
    scheduleTimezone,
    workingHours,
    mealMinutes,
  };
}

// Supabase caps an unbounded select at 1000 rows — a company's full
// profiles roster can exceed that. Page through in chunks of 1000.
const PAGE_SIZE = 1000;

// getCompanyUsers is called independently from 50+ components (every one of
// them mounts, needs the roster, and fetches it fresh — there's no shared
// data layer between them). Each call is itself 5 sequential/parallel
// queries (see the best-effort column-isolation comments below), so an
// uncached roster fetch is one of the single largest sustained load sources
// in the whole app. A short TTL cache shared across every caller — plus
// in-flight dedup so N components mounting in the same tick share one fetch
// instead of firing N — turns most of those calls into free cache hits.
// invalidateCompanyUsersCache() is called by every mutation below so an
// admin's own edit is never hidden behind a stale cache.
// 5 minutes (was 30 s) — ~80 pages load the staff list. Adding / editing / (de)activating someone
// clears it at once (invalidateCompanyUsersCache), so changes made here still show right away.
const COMPANY_USERS_CACHE_TTL_MS = 5 * 60_000;
let companyUsersCache: { data: ProfileRow[]; expiresAt: number } | null = null;
let companyUsersInFlight: Promise<ProfileRow[]> | null = null;

export function invalidateCompanyUsersCache(): void {
  companyUsersCache = null;
}

/**
 * Active people only — use this for anything that LISTS or PICKS staff
 * (rosters, dropdowns, team lists). getCompanyUsers() deliberately returns
 * deactivated accounts too, because it also backs name lookups for history
 * ("approved by …" someone who has since left).
 */
export async function getActiveCompanyUsers(): Promise<ProfileRow[]> {
  return (await getCompanyUsers()).filter((p) => p.is_active);
}

export async function getCompanyUsers(): Promise<ProfileRow[]> {
  if (companyUsersCache && companyUsersCache.expiresAt > Date.now()) {
    return companyUsersCache.data;
  }
  if (companyUsersInFlight) return companyUsersInFlight;
  companyUsersInFlight = fetchCompanyUsersUncached()
    .then(async (rows) => {
      // Approval chain data (profiles + which SBM owns which branch) — ready
      // before any caller gets the users, so approval checks never run blind.
      await registerApprovalDirectory(rows);
      return rows;
    })
    .finally(() => {
      companyUsersInFlight = null;
    });
  const rows = await companyUsersInFlight;
  companyUsersCache = { data: rows, expiresAt: Date.now() + COMPANY_USERS_CACHE_TTL_MS };
  setInactiveNamesFromRoster(rows);
  return rows;
}

/**
 * A lean, independent company roster for reports: one query, no work_plan
 * (the bulk of getCompanyUsers' ~2.4 MB), no follow-up queries, no approval
 * directory, no shared in-flight promise — so a slow or stalled
 * getCompanyUsers elsewhere in the app can't hold a report up. Fields not
 * selected here are left empty on the returned rows.
 */
export async function getCompanyUsersLite(): Promise<ProfileRow[]> {
  const base = "id, firebase_uid, company_id, email, username, display_name, role, extra_roles, department, manager_name, assigned_branch, branch_access, technician_id, off_days, is_active, created_at";
  const run = async (cols: string) => {
    const rows: ProfileRow[] = [];
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data, error } = await supabase
        .from("profiles")
        .select(cols)
        .neq("role", "SUPERSUPERADMIN")
        .order("display_name", { ascending: true })
        .range(from, from + PAGE_SIZE - 1);
      if (error) return { rows, error };
      rows.push(...((data ?? []) as unknown as ProfileRow[]));
      if (!data || data.length < PAGE_SIZE) break;
    }
    return { rows, error: null };
  };
  // tier_level (migration 0162) and employment_type (0152) are newer
  // columns — fall back without them, best-effort like the full roster.
  let res = await run(`${base}, tier_level, employment_type`);
  if (res.error) res = await run(`${base}, tier_level`);
  if (res.error) res = await run(base);
  if (res.error) throw new Error(res.error.message);
  return res.rows;
}

const ROSTER_COLUMNS =
  "id, firebase_uid, company_id, email, username, display_name, role, extra_roles, phone_number, department, manager_name, assigned_branch, branch_access, technician_id, po_initials, off_days, required_check_in, required_check_out, is_active, must_change_password, failed_login_count, locked_until, created_at";
/** Columns added by later migrations (0109 … 0532) — read with the rest in one go, see fetchRosterInOneQuery. */
const ROSTER_LATER_COLUMNS =
  "working_hours, meal_minutes, schedule_timezone, master_list_extra_departments, personal_email, work_phone, tier_level, staff_note, presence_seen_at, presence_active_at, employment_type, frozen, seal_status, trainee_access_granted";

/** The later columns' defaults — the same values the one-by-one reads below give. */
function withRosterDefaults(row: any): ProfileRow {
  return {
    ...row,
    working_hours: row.working_hours ?? null,
    meal_minutes: row.meal_minutes ?? null,
    schedule_timezone: row.schedule_timezone ?? null,
    master_list_extra_departments: row.master_list_extra_departments ?? [],
    personal_email: row.personal_email ?? null,
    work_phone: row.work_phone ?? null,
    tier_level: row.tier_level ?? null,
    staff_note: row.staff_note ?? null,
    presence_seen_at: row.presence_seen_at ?? null,
    presence_active_at: row.presence_active_at ?? null,
    employment_type: row.employment_type ?? "regular",
    frozen: row.frozen === true,
    seal_status: row.seal_status === "certified" || row.seal_status === "trainee" ? row.seal_status : null,
    trainee_access_granted: row.trainee_access_granted === true,
  };
}

/**
 * The whole staff list with every column in one request. It used to be ~24
 * requests, ~15 of them one after another (the main list, then the later
 * columns 100 people at a time), which every page that shows people waited
 * on. null = it failed (e.g. a migration not run yet) — the caller then
 * reads it the old way, where one missing column can't take the list down.
 */
async function fetchRosterInOneQuery(): Promise<ProfileRow[] | null> {
  const rows: ProfileRow[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("profiles")
      .select(`${ROSTER_COLUMNS}, ${ROSTER_LATER_COLUMNS}`)
      .neq("role", "SUPERSUPERADMIN")
      .order("display_name", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);
    if (error) {
      console.warn("getCompanyUsers: one-request read failed, reading it in parts:", error.message);
      return null;
    }
    rows.push(...((data ?? []) as any[]).map(withRosterDefaults));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
}

async function fetchCompanyUsersUncached(): Promise<ProfileRow[]> {
  return (await fetchRosterInOneQuery()) ?? fetchRosterInParts();
}

/** The old way: the main list, then each group of later columns on its own, best-effort. */
async function fetchRosterInParts(): Promise<ProfileRow[]> {
  const rows: ProfileRow[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("profiles")
      .select(ROSTER_COLUMNS)
      // Only the platform-level SUPERSUPERADMIN is excluded here — the new
      // per-company SUPERADMIN role is a real company employee and should
      // show up in the roster like any ADMIN.
      .neq("role", "SUPERSUPERADMIN")
      .order("display_name", { ascending: true })
      .range(from, from + PAGE_SIZE - 1);

    if (error) {
      console.error("getCompanyUsers error:", error.message);
      throw new Error(error.message);
    }
    rows.push(...((data ?? []) as ProfileRow[]));
    if (!data || data.length < PAGE_SIZE) break;
  }

  // Fetched separately, best-effort — see getMyFullProfile's comment on why
  // working_hours/meal_minutes (migration 0109) must never be combined into
  // the main select: this function is used across many pages (User
  // Management, Payroll, etc), so a missing/future column here must not be
  // able to break all of them at once.
  if (rows.length > 0) {
    const ids = rows.map((r) => r.id);
    // Two SEPARATE best-effort queries, not one combined select — if
    // migration 0162's newer columns (personal_email/work_phone/
    // tier_level/staff_note) haven't been run yet, a single combined
    // query errors out as a whole and would silently null out
    // working_hours/meal_minutes too (they've existed since 0109 and may
    // have real data) even though only the newer columns are missing.
    // Chunked: one `.in("id", <every profile>)` puts ~37 chars per id in the
    // URL and outgrew the request limit (~360 profiles ≈ 13.5KB), failing
    // intermittently — and silently nulling working_hours, so scheduled
    // hours (PTO credit, leave labels) flipped between refreshes.
    const byChunks = async (columns: string) => {
      const out: any[] = [];
      for (let i = 0; i < ids.length; i += 100) {
        const { data, error } = await supabase.from("profiles").select(columns).in("id", ids.slice(i, i + 100));
        if (error) return { data: null, error };
        out.push(...(data ?? []));
      }
      return { data: out, error: null };
    };
    const [{ data: hoursRows, error: hoursError }, { data: staffListRows, error: staffListError }, { data: presenceRows, error: presenceError }] = await Promise.all([
      byChunks("id, working_hours, meal_minutes, schedule_timezone, master_list_extra_departments"),
      byChunks("id, personal_email, work_phone, tier_level, staff_note"),
      byChunks("id, presence_seen_at, presence_active_at"),
    ]);
    if (hoursError) {
      console.error("getCompanyUsers (working_hours/meal_minutes/schedule_timezone/master_list_extra_departments) error:", hoursError.message);
    }
    if (staffListError) {
      console.error("getCompanyUsers (personal_email/work_phone/tier_level/staff_note) error:", staffListError.message);
    }
    if (presenceError) {
      console.error("getCompanyUsers (presence_seen_at/presence_active_at) error:", presenceError.message);
    }
    {
      const hoursById = new Map((hoursRows ?? []).map((r: any) => [r.id, r]));
      const staffListById = new Map((staffListRows ?? []).map((r: any) => [r.id, r]));
      const presenceById = new Map((presenceRows ?? []).map((r: any) => [r.id, r]));
      for (const row of rows) {
        const hours = hoursById.get(row.id);
        row.working_hours = hours?.working_hours ?? null;
        row.meal_minutes = hours?.meal_minutes ?? null;
        row.schedule_timezone = hours?.schedule_timezone ?? null;
        row.master_list_extra_departments = hours?.master_list_extra_departments ?? [];
        const staffList = staffListById.get(row.id);
        row.personal_email = staffList?.personal_email ?? null;
        row.work_phone = staffList?.work_phone ?? null;
        row.tier_level = staffList?.tier_level ?? null;
        row.staff_note = staffList?.staff_note ?? null;
        const presence = presenceById.get(row.id);
        row.presence_seen_at = presence?.presence_seen_at ?? null;
        row.presence_active_at = presence?.presence_active_at ?? null;
      }
    }
  }

  // Same best-effort pattern, in its OWN separate query (not merged into the
  // one above) — employment_type (migration 0152) is newer/optional, so it
  // must not be able to break working_hours/meal_minutes (or the rest of
  // this function's callers) if that migration hasn't been run yet.
  for (const row of rows) row.employment_type = "regular";
  if (rows.length > 0) {
    const { data: empTypeRows, error: empTypeError } = await supabase
      .from("profiles")
      .select("id, employment_type")
      .in("id", rows.map((r) => r.id));
    if (empTypeError) {
      console.error("getCompanyUsers (employment_type) error:", empTypeError.message);
    } else {
      const empTypeById = new Map((empTypeRows ?? []).map((r: any) => [r.id, r.employment_type]));
      for (const row of rows) {
        row.employment_type = empTypeById.get(row.id) ?? "regular";
      }
    }
  }

  // Same best-effort pattern again — frozen (migration 0223) is newer/optional too.
  for (const row of rows) row.frozen = false;
  if (rows.length > 0) {
    const { data: frozenRows, error: frozenError } = await supabase
      .from("profiles")
      .select("id, frozen")
      .in("id", rows.map((r) => r.id));
    if (frozenError) {
      console.error("getCompanyUsers (frozen) error:", frozenError.message);
    } else {
      const frozenById = new Map((frozenRows ?? []).map((r: any) => [r.id, r.frozen]));
      for (const row of rows) {
        row.frozen = frozenById.get(row.id) === true;
      }
    }
  }

  // Same best-effort pattern again — seal_status (migration 0532) is newer/optional too.
  for (const row of rows) row.seal_status = null;
  if (rows.length > 0) {
    const ids = rows.map((r) => r.id);
    const sealById = new Map<string, SealStatus>();
    let sealError: string | null = null;
    for (let i = 0; i < ids.length; i += 100) {
      const { data, error } = await supabase.from("profiles").select("id, seal_status").in("id", ids.slice(i, i + 100));
      if (error) { sealError = error.message; break; }
      for (const r of (data ?? []) as any[]) {
        if (r.seal_status === "certified" || r.seal_status === "trainee") sealById.set(r.id, r.seal_status);
      }
    }
    if (sealError) {
      console.error("getCompanyUsers (seal_status) error:", sealError);
    } else {
      for (const row of rows) row.seal_status = sealById.get(row.id) ?? null;
    }
  }

  // Same best-effort pattern again — trainee_access_granted (migration 0268/0271) is newer/optional too.
  for (const row of rows) row.trainee_access_granted = false;
  if (rows.length > 0) {
    const { data: grantRows, error: grantError } = await supabase
      .from("profiles")
      .select("id, trainee_access_granted")
      .in("id", rows.map((r) => r.id));
    if (grantError) {
      console.error("getCompanyUsers (trainee_access_granted) error:", grantError.message);
    } else {
      const grantById = new Map((grantRows ?? []).map((r: any) => [r.id, r.trainee_access_granted]));
      for (const row of rows) {
        row.trainee_access_granted = grantById.get(row.id) === true;
      }
    }
  }
  return rows;
}

/** One real, active technician — canonical shape returned by getCompanyTechnicians(). */
export interface TechnicianOption {
  /** Real profile id — used by TechnicianWhereaboutsPage to match a live GPS ping (technicianLocationPings.ts), which has no better key than this since it's the app's own table, unlike the ticket-derived side of that page which only has technician name text to go on. */
  id: string;
  name: string;
  /** assigned_branch, for branch-scoped views (Work Planner columns, Work Map's per-location list). "" if unset. */
  branch: string;
}

/**
 * Real, active technicians for the caller's company — role === "TECHNICIAN"
 * or "TECHNICIAN_MANAGER", whether that's the primary role or a secondary
 * one (extra_roles). Canonical live source for every technician dropdown/
 * roster in the app, replacing the old hand-maintained static list
 * (TECHNICIANS_BY_LOCATION / ALL_TECHNICIANS in src/lib/locations.ts),
 * which needed a manual code edit on every hire/departure and silently
 * drifted from who's actually active.
 */
export async function getCompanyTechnicians(): Promise<TechnicianOption[]> {
  const users = await getCompanyUsers();
  return users
    .filter((u) => {
      const roles = [u.role, ...(u.extra_roles ?? [])].map((r) => (r || "").toUpperCase());
      return u.is_active && (roles.includes("TECHNICIAN") || roles.includes("TECHNICIAN_MANAGER"));
    })
    // .trim() the name -- a stray leading/trailing space or tab in
    // display_name (real data seen in production: "Alexxis Henry\t") makes
    // this string silently fail every exact `ticket.technician === tech`
    // comparison Work Planner and Work Map do, since the ticket's own
    // technician text is clean. The tech's column still renders (the
    // whitespace is invisible), it just always shows 0 tickets.
    .map((u) => ({ id: u.id, name: (u.display_name || u.email).trim(), branch: u.assigned_branch || "" }))
    .filter((t) => t.name)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export interface EmployeeInfo {
  bankName?: string;
  routingNumber?: string;
  accountNumber?: string;
  /** Name on the bank account — not always the employee's own name (e.g. a joint account). */
  accountName?: string;
  photoName?: string;
  photoDataUrl?: string;
  address1?: string;
  address2?: string;
  city?: string;
  state?: string;
  zipCode?: string;
  employeeId?: string;
  employeeSsn?: string;
  employeeSalary?: string;
  birthDate?: string;
  hireDate?: string;
  terminateDate?: string;
  employeeNote?: string;
  attachments?: string[];
  employmentStatus?: "active" | "inactive" | "terminated" | "resigned" | "cancelled" | "withdrawn";
  employmentStatusDate?: string;
  /** Onboarding Documents checklist — keyed by document name (e.g. "W4"), true = collected. */
  onboardingDocs?: Record<string, boolean>;
  /** Does this manager/director have a company-installed Car IQ vehicle tracking device? Drives their mileage reimbursement rate ($0.20/mi with, $0.40/mi without) — see the Accounting Dashboard's Car IQ tab. Undefined = not yet set. */
  hasCarIq?: boolean;
}

/** Load the employee_info JSON for a profile (by profile id). */
export async function getProfileEmployeeInfo(profileId: string): Promise<EmployeeInfo | null> {
  const { data, error } = await supabase
    .from("profiles")
    .select("employee_info")
    .eq("id", profileId)
    .maybeSingle();
  if (error) {
    console.error("getProfileEmployeeInfo error:", error.message);
    return null;
  }
  const info = (data as any)?.employee_info;
  return info && typeof info === "object" ? (info as EmployeeInfo) : null;
}

/**
 * Bulk-load employee_info for a set of profiles in one query — used by
 * employee-list views (e.g. HR & Recruitment Dashboard) that need each
 * row's hire date without paying for employee_info (which can carry a
 * base64 photoDataUrl) on every getCompanyUsers() call.
 */
/**
 * Just the Master List Hire Date (employee_info.hireDate) for these
 * profiles — what PTO balances are anchored to (see pto.ts's ptoYearWindow).
 * Reads only that one field, so a manager reviewing PTO never pulls anyone's
 * full employee_info (bank / address) into the browser.
 */
export async function getHireDatesByProfileIds(profileIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const uniq = Array.from(new Set(profileIds.filter(Boolean)));
  for (let i = 0; i < uniq.length; i += 200) {
    const { data, error } = await supabase
      .from("profiles")
      .select("id, hire_date:employee_info->>hireDate")
      .in("id", uniq.slice(i, i + 200));
    if (error) {
      console.error("getHireDatesByProfileIds error:", error.message);
      return out;
    }
    for (const row of (data ?? []) as unknown as { id: string; hire_date: string | null }[]) {
      if (row.hire_date) out.set(row.id, row.hire_date.slice(0, 10));
    }
  }
  return out;
}

export interface EmploymentStatusInfo {
  status: EmployeeInfo["employmentStatus"] | null;
  statusDate: string | null;
  terminateDate: string | null;
}

/**
 * Master List employment status (Terminated / Resigned / Inactive / Active)
 * and its dates for these profiles — only those three fields of
 * employee_info, never the rest of it (bank / address).
 */
export async function getEmploymentStatusesByProfileIds(profileIds: string[]): Promise<Map<string, EmploymentStatusInfo>> {
  const out = new Map<string, EmploymentStatusInfo>();
  const uniq = Array.from(new Set(profileIds.filter(Boolean)));
  for (let i = 0; i < uniq.length; i += 200) {
    const { data, error } = await supabase
      .from("profiles")
      .select("id, status:employee_info->>employmentStatus, status_date:employee_info->>employmentStatusDate, terminate_date:employee_info->>terminateDate")
      .in("id", uniq.slice(i, i + 200));
    if (error) {
      console.error("getEmploymentStatusesByProfileIds error:", error.message);
      return out;
    }
    for (const row of (data ?? []) as unknown as { id: string; status: string | null; status_date: string | null; terminate_date: string | null }[]) {
      out.set(row.id, {
        status: (row.status as EmploymentStatusInfo["status"]) || null,
        statusDate: row.status_date?.slice(0, 10) || null,
        terminateDate: row.terminate_date?.slice(0, 10) || null,
      });
    }
  }
  return out;
}

export async function getEmployeeInfoByProfileIds(profileIds: string[]): Promise<Map<string, EmployeeInfo>> {
  const out = new Map<string, EmployeeInfo>();
  const uniq = Array.from(new Set(profileIds.filter(Boolean)));
  if (uniq.length === 0) return out;
  const { data, error } = await supabase
    .from("profiles")
    .select("id, employee_info")
    .in("id", uniq);
  if (error) {
    console.error("getEmployeeInfoByProfileIds error:", error.message);
    return out;
  }
  for (const row of data ?? []) {
    const info = (row as any).employee_info;
    if (info && typeof info === "object") out.set((row as any).id, info as EmployeeInfo);
  }
  return out;
}

/**
 * Bulk-load Master List's "Total Work Hours" (profiles.working_hours) for a
 * set of profiles in one query — same field ReportHRDaily.tsx's Master List
 * tab edits directly, kept in sync so any page that just needs to DISPLAY
 * it (rather than edit it) never has to duplicate that resolution logic.
 */
export async function getWorkingHoursByProfileIds(profileIds: string[]): Promise<Map<string, number | null>> {
  const out = new Map<string, number | null>();
  const uniq = Array.from(new Set(profileIds.filter(Boolean)));
  if (uniq.length === 0) return out;
  const { data, error } = await supabase
    .from("profiles")
    .select("id, working_hours")
    .in("id", uniq);
  if (error) {
    console.error("getWorkingHoursByProfileIds error:", error.message);
    return out;
  }
  for (const row of data ?? []) {
    out.set((row as any).id, (row as any).working_hours ?? null);
  }
  return out;
}

/**
 * Bulk-load profiles.training_end_date (migration 0297 — the $100/day
 * trainee guarantee's window close, paired with employee_info.hireDate as
 * its open) for a set of profiles in one query — same "display without
 * paying for the full employee_info payload" pattern as
 * getWorkingHoursByProfileIds above.
 */
export async function getTrainingEndDatesByProfileIds(profileIds: string[]): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  const uniq = Array.from(new Set(profileIds.filter(Boolean)));
  if (uniq.length === 0) return out;
  const { data, error } = await supabase
    .from("profiles")
    .select("id, training_end_date")
    .in("id", uniq);
  if (error) {
    console.error("getTrainingEndDatesByProfileIds error:", error.message);
    return out;
  }
  for (const row of data ?? []) {
    out.set((row as any).id, (row as any).training_end_date ?? null);
  }
  return out;
}

/** Save the employee_info JSON for a profile (by profile id). */
export async function saveProfileEmployeeInfo(profileId: string, info: EmployeeInfo): Promise<void> {
  // .select("id") so an RLS-blocked update (returns { error: null }, 0 rows
  // touched) throws instead of silently pretending to succeed — see
  // updateCompanyUser's matching fix for the full rationale.
  const { data, error } = await supabase
    .from("profiles")
    .update({ employee_info: info })
    .eq("id", profileId)
    .select("id");
  if (error) {
    console.error("saveProfileEmployeeInfo error:", error.message);
    throw new Error(error.message);
  }
  if (!data || data.length === 0) {
    throw new Error("This change wasn't saved — you may not have permission to edit this profile.");
  }
}

/**
 * Toggle the Car IQ tab's per-manager flag (employee_info.hasCarIq).
 * saveProfileEmployeeInfo replaces the WHOLE employee_info JSON blob, so
 * this reads the current object first and merges the one field in — writing
 * `{ hasCarIq: value }` directly would silently wipe out this profile's
 * address/bank/onboarding-doc fields already stored there.
 */
export async function setEmployeeHasCarIq(profileId: string, hasCarIq: boolean): Promise<void> {
  const current = (await getProfileEmployeeInfo(profileId)) ?? {};
  await saveProfileEmployeeInfo(profileId, { ...current, hasCarIq });
}

export interface TechnicianHome {
  name: string;          // display name
  branch: string;        // assigned branch / office location
  address: string;       // home street address
  city: string;
  state: string;
  zip: string;
}

/**
 * Return every TECHNICIAN-role user's home address + assigned branch for the
 * Work Map, so we can pin each tech's house under their branch. Reads
 * employee_info (home address) and assigned_branch. Company-scoped via RLS.
 */
export async function getCompanyTechnicianHomes(): Promise<TechnicianHome[]> {
  // Match either the primary `role` or any entry in `extra_roles` — a user
  // can be both a manager and a technician (Daven Hodge, for example), and
  // we want them on the Work Map regardless of which slot the TECHNICIAN
  // tag sits in.
  const { data, error } = await supabase
    .from("profiles")
    .select("display_name, username, email, role, extra_roles, assigned_branch, employee_info")
    .eq("is_active", true)
    .or("role.eq.TECHNICIAN,extra_roles.cs.{TECHNICIAN}");
  if (error) {
    console.error("getCompanyTechnicianHomes error:", error.message);
    return [];
  }
  return (data ?? []).map((row: any) => {
    const info = (row.employee_info && typeof row.employee_info === "object" ? row.employee_info : {}) as EmployeeInfo;
    const addr1 = info.address1 || "";
    const addr2 = info.address2 || "";
    return {
      name: row.display_name || row.username || row.email || "",
      branch: row.assigned_branch || info.city || "",
      address: [addr1, addr2].filter(Boolean).join(" "),
      city: info.city || "",
      state: info.state || "",
      zip: info.zipCode || "",
    } as TechnicianHome;
  });
}

export interface TechnicianContactInfo {
  phone: string;
  email: string;
  /** Full home address (employee_info's address1/address2/city/state/zip joined) — not the job-site address. */
  address: string;
}

/**
 * Each given technician's OWN phone/email/home-address, keyed by profile
 * id — used by Mileage's Address/Contact Number/Email columns, which
 * should show who actually drove (the technician), not the customer they
 * drove to (see syncMileageFromTickets, which used to pull the ticket's
 * own customer contact info there by mistake). Scoped to a specific id
 * list (the technicians a given sync run actually covers) rather than
 * reusing getCompanyTechnicianHomes' TECHNICIAN-only role filter, since
 * mileage sync also covers TECHNICIAN_MANAGER.
 */
export async function getTechnicianContactInfoByIds(profileIds: string[]): Promise<Map<string, TechnicianContactInfo>> {
  const map = new Map<string, TechnicianContactInfo>();
  if (profileIds.length === 0) return map;
  const { data, error } = await supabase
    .from("profiles")
    .select("id, phone_number, email, employee_info")
    .in("id", profileIds);
  if (error) {
    console.error("getTechnicianContactInfoByIds error:", error.message);
    return map;
  }
  for (const row of data ?? []) {
    const info = (row.employee_info && typeof row.employee_info === "object" ? row.employee_info : {}) as EmployeeInfo;
    const address = [info.address1, info.address2, [info.city, info.state].filter(Boolean).join(", "), info.zipCode]
      .filter((part) => part && String(part).trim())
      .join(", ");
    map.set(row.id, {
      phone: row.phone_number || "",
      email: row.email || "",
      address,
    });
  }
  return map;
}

/**
 * Create a new user: Firebase Auth credential (via secondary app so the admin
 * stays logged in) + Supabase profile row.
 *
 * @returns the new Firebase uid
 */
export async function createCompanyUser(input: {
  email: string;
  password: string;
  displayName: string;
  /** The Add User modal's "Login Name" field — the real login credential (e.g. "FirstName.LastName"), matched case-insensitively by login_email_for_username. Falls back to displayName (space-preserved) when omitted, for any caller that doesn't collect a separate login name. */
  loginName?: string;
  role: UserRole;
  extraRoles?: UserRole[];
  companyId?: string;
  phoneNumber?: string;
  department?: string;
  managerName?: string;
  assignedBranch?: string;
  branchAccess?: string;
  technicianId?: string;
  poInitials?: string;
  requiredCheckIn?: string;
  requiredCheckOut?: string;
  workingHours?: number;
  mealMinutes?: number;
  employmentType?: "trainee" | "regular";
  /** Date.getDay() indices (0=Sunday..6=Saturday) — see AdminUserManagementPage.tsx's DAYS_OF_WEEK_INDEX comment for why this isn't just display position. */
  offDays?: number[];
}): Promise<{ uid: string; profileId: string }> {
  // --- 1. Create the Firebase Auth credential on a SECONDARY app ---
  const primaryApp = getApps()[0];
  if (!primaryApp) throw new Error("Firebase not initialized");

  // Reuse a named secondary app if present, else create one.
  const secondaryName = "user-provisioner";
  const existing = getApps().find((a) => a.name === secondaryName);
  const secondaryApp = existing ?? initializeApp(primaryApp.options, secondaryName);
  const secondaryAuth = getAuth(secondaryApp);

  let newUid: string;
  try {
    const cred = await createUserWithEmailAndPassword(
      secondaryAuth,
      input.email,
      input.password
    );
    newUid = cred.user.uid;
    // sign the secondary app back out so it holds no session
    await secondaryAuth.signOut();
  } catch (error: any) {
    if (error.code === "auth/email-already-in-use") throw new Error("Email already in use");
    if (error.code === "auth/weak-password") throw new Error("Password too weak (min 6 characters)");
    if (error.code === "auth/invalid-email") throw new Error("Invalid email address");
    throw new Error(error.message || "Failed to create login credential");
  } finally {
    // Clean up the secondary app instance.
    if (!existing) {
      try { await deleteApp(secondaryApp); } catch { /* ignore */ }
    }
  }

  // --- 2. Insert the Supabase profile row ---
  // company_id is stamped server-side by the trg_profiles_stamp_company trigger
  // from the calling admin's company (auth_company_id()), so we don't send it.
  // This avoids the client passing the wrong format (e.g. legacy "COMP001").
  // Username is whatever was typed into the Add User modal's "Login Name"
  // field — the real login credential (still the "FirstName.LastName"
  // dotted convention every existing account uses), matched
  // case-insensitively by getUserByUsername/login_email_for_username. Falls
  // back to the full name (space-preserved) only for a caller that never
  // collected a separate login name.
  const username = input.loginName?.trim() || input.displayName.trim().replace(/\s+/g, " ");
  // De-duplicate extra roles and strip the primary one so it isn't double-stored.
  const extras = Array.from(new Set((input.extraRoles ?? []).filter((r) => r && r !== input.role)));
  const basePayload = {
    firebase_uid: newUid,
    email: input.email,
    username,
    display_name: input.displayName,
    role: input.role,
    extra_roles: extras,
    phone_number: input.phoneNumber ?? "",
    department: input.department ?? "",
    manager_name: input.managerName ?? "",
    assigned_branch: input.assignedBranch ?? "",
    branch_access: input.branchAccess ?? "",
    technician_id: input.technicianId ?? "",
    po_initials: input.poInitials ?? "",
    required_check_in: input.requiredCheckIn ?? "",
    required_check_out: input.requiredCheckOut ?? "",
    off_days: input.offDays ?? [],
    working_hours: input.workingHours ?? null,
    meal_minutes: input.mealMinutes ?? null,
    is_active: true,
  };
  let { data: insertedRows, error: insertErr } = await supabase
    .from("profiles")
    .insert({ ...basePayload, employment_type: input.employmentType ?? "regular" })
    .select("id");
  if (insertErr?.code === "42703") {
    // employment_type (migration 0152) not applied yet — retry without it,
    // same best-effort treatment getCompanyUsers already gives that column.
    ({ data: insertedRows, error: insertErr } = await supabase.from("profiles").insert(basePayload).select("id"));
  }

  if (insertErr) {
    console.error("createCompanyUser profile insert error:", insertErr.message);
    throw new Error(`Login created, but profile save failed: ${insertErr.message}`);
  }

  invalidateCompanyUsersCache();
  // profiles.id (a real Postgres UUID) is a different value from the
  // Firebase uid — callers that need to reference this new row from another
  // table with a uuid FK (e.g. seedOnboardingTasks's employee_onboarding_tasks.profile_id)
  // need this, not the Firebase uid.
  return { uid: newUid, profileId: insertedRows?.[0]?.id as string };
}

/**
 * Who created each account (and when), keyed by lowercased email — for the
 * HR Hiring table's "Created by" line under Account Status. The
 * module_activity_log's "user_created" entries (see createCompanyUser's
 * caller, AdminUserManagementPage.tsx's handleCreateUser) record targetId
 * as the new profile's firebase_uid, not its profiles.id — and target_id
 * has no declared FK for PostgREST to embed through (the same column holds
 * IDs for every target type this log covers), so this cross-references the
 * two client-side: firebase_uid -> email from profiles, then email ->
 * {actorName, createdAt} from the activity log. Accounts created before
 * this logging existed (or via any path other than Add New User) simply
 * won't have an entry — not an error, just nothing to show.
 */
export async function getAccountCreatorsByEmail(): Promise<Map<string, { createdByName: string | null; createdAt: string }>> {
  const result = new Map<string, { createdByName: string | null; createdAt: string }>();
  const [{ data: profileRows, error: profileError }, activity] = await Promise.all([
    supabase.from("profiles").select("firebase_uid, email"),
    getModuleActivityLogByAction("user-management", "user_created"),
  ]);
  if (profileError) {
    console.error("getAccountCreatorsByEmail (profiles) error:", profileError.message);
    return result;
  }
  const emailByFirebaseUid = new Map<string, string>();
  for (const r of (profileRows ?? []) as { firebase_uid: string; email: string }[]) {
    if (r.firebase_uid && r.email) emailByFirebaseUid.set(r.firebase_uid, r.email);
  }
  // Newest-first from getModuleActivityLogByAction — first entry seen per
  // email is its latest "user_created" record (there should only ever be
  // one per account, but this guards against a stray duplicate anyway).
  for (const entry of activity) {
    if (!entry.targetId) continue;
    const email = emailByFirebaseUid.get(entry.targetId);
    if (!email) continue;
    const key = email.trim().toLowerCase();
    if (result.has(key)) continue;
    result.set(key, { createdByName: entry.actorName, createdAt: entry.createdAt });
  }
  return result;
}

/** An account's latest Activate / Deactivate (see getUserStatusChanges). */
export interface AccountStatusChange {
  action: "user_activated" | "user_deactivated";
  /** When it was done (the log entry's timestamp). */
  at: string;
  /** The day it took effect ("YYYY-MM-DD") when one was picked — reactivations from 2026-10-26 on; otherwise use `at`. */
  date: string | null;
  /** Why the account was reactivated — asked for since 2026-10-26, so null on older entries. */
  reason: string | null;
  byName: string | null;
}

/**
 * Most recent Activate/Deactivate per profile, sourced from the User
 * Management Activity Log (module_activity_log) rather than a DB column —
 * that log has already been recording every real toggle since
 * handleToggleUserActive started calling logModuleActivity, so this gives
 * real history for accounts deactivated long before this lookup existed,
 * not just ones toggled from now on. Unlike user_created's targetId (a
 * Firebase uid — see getAccountCreatorsByEmail above), user_activated/
 * user_deactivated's targetId is the Supabase profile id, so this keys
 * straight off profileId with no email/uid indirection needed. User
 * Management and HR's Master List both write these entries
 * (recordAccountStatusChange) and both read them back here.
 */
/** Activate/Deactivate entries by these people are left out of the Status column (User Management, HR Master List). */
const STATUS_HIDDEN_ACTORS = new Set(["angelo mendoza"]);

export async function getUserStatusChanges(): Promise<Map<string, AccountStatusChange>> {
  const result = new Map<string, AccountStatusChange>();
  const [activated, deactivated] = await Promise.all([
    getModuleActivityLogByAction("user-management", "user_activated"),
    getModuleActivityLogByAction("user-management", "user_deactivated"),
  ]);
  // Merge both action lists and keep only the latest entry seen per
  // profile — whichever of the two actions happened most recently is when
  // the account's CURRENT status took effect.
  const merged = [...activated, ...deactivated].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  for (const entry of merged) {
    if (!entry.targetId || result.has(entry.targetId)) continue;
    // Still in the Activity Log, just not shown as anyone's status — except a
    // deactivation's date (without the name), so every deactivated account has one.
    const hiddenActor = STATUS_HIDDEN_ACTORS.has((entry.actorName ?? "").trim().toLowerCase());
    if (hiddenActor && entry.action !== "user_deactivated") continue;
    const reason = typeof entry.details?.reason === "string" ? entry.details.reason.trim() : "";
    const date = typeof entry.details?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(entry.details.date) ? entry.details.date : null;
    result.set(entry.targetId, {
      action: entry.action as AccountStatusChange["action"],
      at: entry.createdAt,
      date,
      reason: reason || null,
      byName: hiddenActor ? null : entry.actorName,
    });
  }
  return result;
}

/**
 * The FIRST time each account was deactivated ("YYYY-MM-DD"), from the same
 * Activity Log — the day it took effect when one was picked, else the day it
 * was done. Accounts deactivated, reactivated and deactivated again keep
 * their first date (Attendance Monitoring Report).
 */
export async function getFirstDeactivations(): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const deactivated = await getModuleActivityLogByAction("user-management", "user_deactivated");
  for (const entry of [...deactivated].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    if (!entry.targetId || result.has(entry.targetId)) continue;
    const picked = typeof entry.details?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(entry.details.date) ? entry.details.date : null;
    const d = new Date(entry.createdAt);
    result.set(entry.targetId, picked ?? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
  }
  return result;
}

export interface Separation {
  /** Master List status when it says they left, else "Deactivated". */
  label: "Terminated" | "Resigned" | "Cancelled" | "Withdrawn" | "Inactive" | "Deactivated";
  /** "YYYY-MM-DD" — the Master List's status date (else Terminate Date), else the first account deactivation. */
  date: string | null;
  source: "Master List" | "User Management" | null;
}

/**
 * When and why each deactivated account left — the Master List's Employment
 * Status and its date first (what HR records as the real last day; a batch
 * of accounts switched off on one day would otherwise all show that day),
 * the first User Management deactivation when the Master List has no date.
 * Only deactivated accounts are in the map.
 */
// The deactivation log is a big read — fetched once and shared for a few
// minutes, and started early by preloadSeparations so the dates are ready
// by the time a page has its people.
let firstOffCache: { at: number; promise: Promise<Map<string, string>> } | null = null;
function firstDeactivationsCached(): Promise<Map<string, string>> {
  if (!firstOffCache || Date.now() - firstOffCache.at > 5 * 60_000) {
    firstOffCache = { at: Date.now(), promise: getFirstDeactivations().catch(() => { firstOffCache = null; return new Map<string, string>(); }) };
  }
  return firstOffCache.promise;
}
/** Start loading the deactivation dates before the page's people arrive. */
export function preloadSeparations(): void {
  void firstDeactivationsCached();
}

export async function getSeparations(people: Pick<ProfileRow, "id" | "is_active">[]): Promise<Map<string, Separation>> {
  const gone = people.filter((p) => p.is_active === false).map((p) => p.id);
  const out = new Map<string, Separation>();
  if (gone.length === 0) return out;
  const [statuses, firstOff] = await Promise.all([
    getEmploymentStatusesByProfileIds(gone).catch(() => new Map<string, EmploymentStatusInfo>()),
    firstDeactivationsCached(),
  ]);
  for (const id of gone) {
    const info = statuses.get(id);
    const label = info?.status === "terminated" ? "Terminated" : info?.status === "resigned" ? "Resigned" : info?.status === "cancelled" ? "Cancelled" : info?.status === "withdrawn" ? "Withdrawn" : info?.status === "inactive" ? "Inactive" : "Deactivated";
    const masterDate = info?.statusDate || info?.terminateDate || null;
    const date = masterDate || firstOff.get(id) || null;
    out.set(id, { label, date, source: masterDate ? "Master List" : date ? "User Management" : null });
  }
  return out;
}

/**
 * Log an account Activate / Deactivate in User Management's Activity Log —
 * the record User Management and HR's Master List read the status date and
 * the reactivation reason back from (getUserStatusChanges). Unlike
 * logModuleActivity this throws, so a reactivation never quietly goes
 * through with its reason unsaved.
 */
export async function recordAccountStatusChange(input: {
  profileId: string;
  label: string;
  action: AccountStatusChange["action"];
  byName: string;
  /** Required by both pages' Reactivate dialogs. */
  reason?: string;
  /** "YYYY-MM-DD" the change took effect. */
  date?: string;
  source: "user-management" | "master-list" | "training-list";
}): Promise<void> {
  const { error } = await supabase.from("module_activity_log").insert({
    module: "user-management",
    actor_name: input.byName,
    action: input.action,
    target_type: "profile",
    target_id: input.profileId,
    target_label: input.label,
    details: {
      ...(input.reason?.trim() ? { reason: input.reason.trim() } : {}),
      ...(input.date ? { date: input.date } : {}),
      source: input.source,
    },
  });
  if (error) throw new Error(error.message);
}

/**
 * Create the Supabase profile for an admin created through SuperAdmin's
 * Firestore-based Add Admin flow (createUserAccount in firebase/users.ts).
 * Without this, the admin has no Supabase profile at all — every RLS
 * policy resolves the caller's company through profiles (auth_company_id()),
 * so they'd log in fine but see no tickets/users/anything Supabase-backed.
 *
 * Unlike createCompanyUser() above, this targets an ARBITRARY company (the
 * one SuperAdmin picked), not the caller's own — only a SuperAdmin session
 * can do this (profiles_insert's RLS check allows is_superadmin() with any
 * company_id; a regular admin/manager session would be rejected).
 */
export async function createSupabaseAdminProfile(input: {
  firebaseUid: string;
  email: string;
  displayName: string;
  role: UserRole;
  /** Omit only for SUPERSUPERADMIN — the platform-level role isn't tied to
   *  any one company (see 0099_role_hierarchy_split.sql's set_company_id()).
   *  Every other role must pass a real company. */
  companyLegacyCode?: string;
  phoneNumber?: string;
}): Promise<void> {
  let companyId: string | null = null;
  if (input.companyLegacyCode) {
    const { data: company, error: companyErr } = await supabase
      .from("companies")
      .select("id")
      .eq("legacy_code", input.companyLegacyCode)
      .maybeSingle();
    if (companyErr) throw new Error(companyErr.message);
    if (!company) {
      throw new Error(`No Supabase company found for '${input.companyLegacyCode}'`);
    }
    companyId = company.id;
  } else if (input.role !== "SUPERSUPERADMIN") {
    throw new Error("A company is required for every role except Super Super Admin");
  }

  const username = generateUsername(input.displayName);
  const { error } = await supabase.from("profiles").insert({
    firebase_uid: input.firebaseUid,
    company_id: companyId,
    email: input.email,
    username,
    display_name: input.displayName,
    role: input.role,
    phone_number: input.phoneNumber ?? "",
    is_active: true,
  });
  if (error) throw new Error(error.message);
  invalidateCompanyUsersCache();
}

/**
 * Delete a user's profile from Supabase (company-scoped via RLS).
 * Note: this removes the Supabase profile only. The Firebase Auth credential
 * (if any) should be removed separately in the Firebase console or via admin SDK.
 */
export async function deleteCompanyUser(profileId: string): Promise<void> {
  // manager_name is free text (not a real foreign key to another profile),
  // so nothing clears it automatically - without this, everyone who had
  // this person as their manager would keep showing that name forever,
  // pointing at someone who no longer exists. Capture it before the delete
  // since there's nothing left to look up afterward.
  const { data: deletedProfile } = await supabase
    .from("profiles")
    .select("display_name")
    .eq("id", profileId)
    .maybeSingle();

  const { error } = await supabase.from("profiles").delete().eq("id", profileId);
  if (error) {
    console.error("deleteCompanyUser error:", error.message);
    throw new Error(error.message);
  }

  const deletedDisplayName = deletedProfile?.display_name;
  if (deletedDisplayName) {
    const { error: clearErr } = await supabase
      .from("profiles")
      .update({ manager_name: null })
      .eq("manager_name", deletedDisplayName);
    // Best-effort - the delete itself already succeeded and is the
    // primary action; don't fail the whole operation over this cleanup.
    if (clearErr) {
      console.warn("deleteCompanyUser: failed to clear manager_name references:", clearErr.message);
    }
  }
  invalidateCompanyUsersCache();
}


/**
 * Get a single company profile by username (RLS-scoped to the caller's company).
 * Returns the full ProfileRow for the user detail page.
 */
export async function getProfileByUsername(username: string): Promise<ProfileRow | null> {
  const { data, error } = await supabase
    .from("profiles")
    .select("id, firebase_uid, company_id, email, username, display_name, role, extra_roles, phone_number, department, manager_name, assigned_branch, branch_access, technician_id, po_initials, email_report_location, sms_status, off_days, work_plan, required_check_in, required_check_out, is_active, created_at")
    .ilike("username", username)
    .maybeSingle();
  if (error) {
    console.error("getProfileByUsername error:", error.message);
    return null;
  }
  if (!data) return null;

  // Fetched separately, best-effort — see getMyFullProfile's comment on why
  // working_hours/meal_minutes (migration 0109) must never be combined into
  // the main select: a missing/future column there shouldn't be able to null
  // out this entire profile (breaking the whole employee detail page).
  const { data: extra, error: extraError } = await supabase
    .from("profiles")
    .select("working_hours, meal_minutes")
    .eq("id", data.id)
    .maybeSingle();
  if (extraError) console.error("getProfileByUsername (working_hours/meal_minutes) error:", extraError.message);

  return {
    ...(data as ProfileRow),
    working_hours: extra?.working_hours ?? null,
    meal_minutes: extra?.meal_minutes ?? null,
  };
}

/**
 * Update an existing user's profile fields (company-scoped via RLS).
 */
export async function updateCompanyUser(
  profileId: string,
  fields: Partial<{
    username: string;
    displayName: string;
    /** Only pass this after the caller has already updated the user's real
     *  Firebase Auth email via /api/admin-update-email — see
     *  adminUpdateEmailBridge.ts for why the two must never be set independently. */
    email: string;
    role: UserRole;
    /** Additional roles beyond the primary (e.g. a manager who is also a TECHNICIAN). */
    extraRoles: UserRole[];
    phoneNumber: string;
    department: string;
    managerName: string;
    assignedBranch: string;
    branchAccess: string;
    technicianId: string;
    poInitials: string;
    requiredCheckIn: string;
    requiredCheckOut: string;
    scheduleTimezone: "CST" | "EST";
    masterListExtraDepartments: string[];
    personalEmail: string | null;
    workPhone: string | null;
    tierLevel: string | null;
    staffNote: string | null;
    /** Seal status — see migration 0532. */
    sealStatus: SealStatus;
    workingHours: number | null;
    mealMinutes: number | null;
    emailReportLocation: string;
    smsStatus: string;
    offDays: number[];
    workPlan: Record<string, any>;
    isActive: boolean;
    /** Trainee vs Regular. See migration 0152. */
    employmentType: "trainee" | "regular";
    /** Trainee daily $100 guarantee window's end date ("YYYY-MM-DD") — every
     *  day from this profile's hireDate through this date is a trainee day
     *  for payroll purposes. Pass null to clear. See migration 0291. */
    trainingEndDate: string | null;
  }>
): Promise<void> {
  const payload: Record<string, unknown> = {};
  if (fields.username !== undefined) payload.username = fields.username;
  if (fields.displayName !== undefined) payload.display_name = fields.displayName;
  if (fields.email !== undefined) payload.email = fields.email;
  if (fields.role !== undefined) payload.role = fields.role;
  if (fields.extraRoles !== undefined) {
    // Dedupe + remove the primary role from extras so it isn't double-stored.
    const primary = fields.role;
    payload.extra_roles = Array.from(
      new Set((fields.extraRoles || []).filter((r) => r && r !== primary)),
    );
  }
  if (fields.phoneNumber !== undefined) payload.phone_number = fields.phoneNumber;
  if (fields.department !== undefined) payload.department = fields.department;
  if (fields.managerName !== undefined) payload.manager_name = fields.managerName;
  if (fields.assignedBranch !== undefined) payload.assigned_branch = fields.assignedBranch;
  if (fields.branchAccess !== undefined) payload.branch_access = fields.branchAccess;
  if (fields.technicianId !== undefined) payload.technician_id = fields.technicianId;
  if (fields.poInitials !== undefined) payload.po_initials = fields.poInitials;
  if (fields.requiredCheckIn !== undefined) payload.required_check_in = fields.requiredCheckIn;
  if (fields.requiredCheckOut !== undefined) payload.required_check_out = fields.requiredCheckOut;
  if (fields.scheduleTimezone !== undefined) payload.schedule_timezone = fields.scheduleTimezone;
  if (fields.masterListExtraDepartments !== undefined) payload.master_list_extra_departments = fields.masterListExtraDepartments;
  if (fields.personalEmail !== undefined) payload.personal_email = fields.personalEmail;
  if (fields.workPhone !== undefined) payload.work_phone = fields.workPhone;
  if (fields.tierLevel !== undefined) payload.tier_level = fields.tierLevel;
  if (fields.staffNote !== undefined) payload.staff_note = fields.staffNote;
  if (fields.sealStatus !== undefined) payload.seal_status = fields.sealStatus;
  if (fields.workingHours !== undefined) payload.working_hours = fields.workingHours;
  if (fields.mealMinutes !== undefined) payload.meal_minutes = fields.mealMinutes;
  if (fields.emailReportLocation !== undefined) payload.email_report_location = fields.emailReportLocation;
  if (fields.smsStatus !== undefined) payload.sms_status = fields.smsStatus;
  if (fields.offDays !== undefined) payload.off_days = fields.offDays;
  if (fields.workPlan !== undefined) payload.work_plan = fields.workPlan;
  if (fields.isActive !== undefined) payload.is_active = fields.isActive;
  if (fields.employmentType !== undefined) payload.employment_type = fields.employmentType;
  if (fields.trainingEndDate !== undefined) payload.training_end_date = fields.trainingEndDate;

  // .select("id") makes Supabase return the rows actually touched — without
  // it, an RLS policy silently blocking this update still comes back as
  // { error: null }, no exception, and callers have no way to tell "saved"
  // from "the database quietly ignored it". That's the exact shape of bug
  // where an edit looks like it worked (optimistic UI update stays) but
  // reverts the moment the page is reloaded and re-fetches the real value.
  const { data, error } = await supabase.from("profiles").update(payload).eq("id", profileId).select("id");
  if (error) {
    console.error("updateCompanyUser error:", error.message);
    // Postgres unique_violation on (company_id, username) - surface this
    // specific, foreseeable case in plain language instead of the raw
    // constraint-name error.
    if (error.code === "23505" && fields.username !== undefined) {
      throw new Error(`"${fields.username}" is already taken by another user in this company.`);
    }
    if (fields.sealStatus !== undefined && /seal_status/i.test(error.message)) {
      throw new Error("Seal status needs migration 0532 — run it in the Supabase SQL Editor first.");
    }
    throw new Error(error.message);
  }
  if (!data || data.length === 0) {
    throw new Error("This change wasn't saved — you may not have permission to edit this profile.");
  }
  invalidateCompanyUsersCache();
}


/**
 * One-time migration: copy existing Firestore users for a company into
 * Supabase `profiles`. Skips users already present (by firebase_uid).
 *
 * @param firestoreCompanyId  the LEGACY company code stored in Firestore (e.g. "COMP001")
 * @returns summary of how many were migrated / skipped
 */
export async function migrateFirestoreUsersToSupabase(
  firestoreCompanyId: string
): Promise<{ migrated: number; skipped: number; failed: number; details: string[] }> {
  const details: string[] = [];
  let migrated = 0;
  let skipped = 0;
  let failed = 0;

  // 1. Read existing Firestore users for this company.
  const fsUsers = await getFirestoreCompanyUsers(firestoreCompanyId);
  if (fsUsers.length === 0) {
    details.push("No Firestore users found for company " + firestoreCompanyId);
    return { migrated, skipped, failed, details };
  }

  // 2. Read which firebase_uids already exist in Supabase (RLS-scoped to my company).
  const { data: existing, error: existErr } = await supabase
    .from("profiles")
    .select("firebase_uid");
  if (existErr) {
    throw new Error("Could not read existing profiles: " + existErr.message);
  }
  const existingUids = new Set((existing ?? []).map((r) => r.firebase_uid));

  // 3. Insert the ones not yet in Supabase. company_id is auto-stamped from the
  //    migrating admin's session. Use upsert on firebase_uid so re-running can
  //    never create duplicates.
  for (const u of fsUsers) {
    if (existingUids.has(u.uid)) {
      skipped++;
      continue;
    }
    const username = u.username || generateUsername(u.displayName || u.email);
    const { error } = await supabase.from("profiles").upsert(
      {
        firebase_uid: u.uid,
        email: u.email,
        username,
        display_name: u.displayName || u.email,
        role: (u.role as UserRole) || "TECHNICIAN",
        phone_number: u.phoneNumber || "",
        department: u.department || "",
        is_active: u.isActive !== false,
        // company_id auto-stamped by trg_profiles_stamp_company
      },
      { onConflict: "firebase_uid", ignoreDuplicates: true }
    );
    if (error) {
      failed++;
      details.push(`❌ ${u.email}: ${error.message}`);
    } else {
      migrated++;
      details.push(`✅ ${u.email} (${username})`);
    }
  }

  return { migrated, skipped, failed, details };
}

/**
 * Just enough of a profile to preview the "Send Credentials" email
 * (ReportHRDaily.tsx's Forward Candidate dialog) before actually sending it
 * — plain profile fields already readable under normal RLS, never the
 * password/token itself (the default password is a fixed app-wide
 * constant, not stored per-user; see gmailBridge.ts's send-hiring-credentials).
 */
export async function getProfileCredentialsPreview(profileId: string): Promise<{ username: string | null; technicianId: string | null; email: string | null; name: string | null } | null> {
  const { data, error } = await supabase.from("profiles").select("username, technician_id, email, display_name").eq("id", profileId).single();
  if (error) {
    console.error("getProfileCredentialsPreview error:", error.message);
    return null;
  }
  return { username: data.username ?? null, technicianId: data.technician_id ?? null, email: data.email ?? null, name: data.display_name ?? null };
}
