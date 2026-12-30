/**
 * Payroll period locks (migration 0469): each pay period's declared cutoff —
 * the Central Time date and time after which nothing in that period can
 * change. Admin sets / moves / reopens them (Admin → Payroll Locks);
 * Accounting sees the countdown and goes view-only once a period locks.
 * The database enforces it (enforce_payroll_lock), so this file only reads
 * and manages the locks themselves.
 */
import { supabase } from "@/lib/supabase/client";
import { TECHNICIAN_PAY_ROLES, normalizeRole } from "@/lib/roleLabels";

export const PAYROLL_LOCK_TZ = "America/Chicago";

/**
 * Each payroll has its own cutoff per period (migration 0518). Order = the
 * Payroll Locks page's tabs.
 */
export const PAYROLL_LOCK_GROUPS = [
  { key: "ph", label: "PH Payroll", hint: "Everyone assigned to the Philippines branch" },
  { key: "us_office", label: "US Office Payroll", hint: "US staff who aren't technicians" },
  { key: "tech", label: "Technician Payroll", hint: "Technicians, Tech Managers, Technical Directors, Branch Managers" },
] as const;
export type PayrollLockGroup = (typeof PAYROLL_LOCK_GROUPS)[number]["key"];
export const payrollLockGroupLabel = (key: string | null | undefined) =>
  key ? PAYROLL_LOCK_GROUPS.find((g) => g.key === key)?.label ?? key : "All payrolls";

/** Which payroll's lock applies to this employee — same rule as the database's payroll_lock_group. */
export function payrollLockGroupOf(emp: { assignedBranch?: string | null; role?: string | null }): PayrollLockGroup {
  if ((emp.assignedBranch ?? "").trim().toLowerCase() === "philippines") return "ph";
  if (TECHNICIAN_PAY_ROLES.has(normalizeRole(emp.role))) return "tech";
  return "us_office";
}

/** What a reopen can be limited to (migration 0485). Order = the form's order. */
export const PAYROLL_LOCK_AREAS = [
  { key: "timecard", label: "Timecard & attendance", hint: "Hours, punches, time corrections, attendance notes" },
  { key: "taxes", label: "Taxes", hint: "Tax lines" },
  { key: "custom_lines", label: "Custom lines", hint: "Includables, reimbursements, deductions, manual pay, counts, Hourly + OT" },
  { key: "adjustments", label: "Adjustments", hint: "PH / US Office reimbursements and deductions" },
  { key: "review", label: "Review / Done", hint: "Done marks, breakdowns, notes to the employee" },
  { key: "mileage", label: "Mileage", hint: "Daily mileage and mileage entries" },
  { key: "pto", label: "PTO", hint: "PTO requests in the period" },
  { key: "rates", label: "Pay rates", hint: "Rate changes dated in (or before) the period" },
  { key: "paystubs", label: "Paystubs", hint: "Upload, confirm, withdraw, replace" },
] as const;
export type PayrollLockArea = (typeof PAYROLL_LOCK_AREAS)[number]["key"];
export const payrollLockAreaLabel = (key: string) => PAYROLL_LOCK_AREAS.find((a) => a.key === key)?.label ?? key;

/** Who / what a reopen covers. An empty list means "all". */
export interface ReopenScope {
  areas: PayrollLockArea[];
  /** Staff who may make the changes (profile ids). */
  editors: string[];
  /** Employees whose payroll is reopened (profile ids). */
  employees: string[];
}
export const EMPTY_REOPEN_SCOPE: ReopenScope = { areas: [], editors: [], employees: [] };
const isScopeScoped = (s: ReopenScope) => s.areas.length > 0 || s.editors.length > 0 || s.employees.length > 0;
/** Is the reopen limited at all (to some areas, editors or employees)? */
export const isScopedReopen = (scope: ReopenScope) => isScopeScoped(scope);

type ScopeColumns = { reopen_areas?: string[] | null; reopen_editors?: string[] | null; reopen_employees?: string[] | null };
const scopeOf = (r: ScopeColumns): ReopenScope => ({
  areas: (r.reopen_areas ?? []) as PayrollLockArea[],
  editors: r.reopen_editors ?? [],
  employees: r.reopen_employees ?? [],
});

export interface PayrollPeriodLock {
  id: string;
  /** Whose payroll this cutoff is for. Before migration 0518: "tech" (one lock for everyone — see `appliesTo`). */
  group: PayrollLockGroup;
  /** False before 0518: the one lock covers every payroll. */
  grouped: boolean;
  periodStart: string;
  periodEnd: string;
  /** ISO timestamp (UTC). */
  lockAt: string;
  reopenedUntil: string | null;
  reopenReason: string | null;
  /** What the current reopen is limited to (all lists empty = everything). */
  reopenScope: ReopenScope;
  updatedByName: string | null;
  updatedAt: string;
}

export interface PayrollPeriodLockHistory {
  id: string;
  /** Null: logged before 0518, when one lock covered every payroll. */
  group: PayrollLockGroup | null;
  periodStart: string;
  periodEnd: string;
  /** "extended" needs migration 0491; before it, an extension logs as "reopened". */
  action: "set" | "moved" | "reopened" | "extended" | "relocked" | "removed";
  lockAt: string | null;
  reopenedUntil: string | null;
  reason: string | null;
  scope: ReopenScope;
  byName: string | null;
  at: string;
}

type LockRow = {
  id: string;
  payroll_group?: string | null;
  period_start: string;
  period_end: string;
  lock_at: string;
  reopened_until: string | null;
  reopen_reason: string | null;
  updated_by_name: string | null;
  updated_at: string;
} & ScopeColumns;

const asGroup = (g: string | null | undefined): PayrollLockGroup | null =>
  PAYROLL_LOCK_GROUPS.some((x) => x.key === g) ? (g as PayrollLockGroup) : null;

const fromRow = (r: LockRow): PayrollPeriodLock => ({
  id: r.id,
  group: asGroup(r.payroll_group) ?? "tech",
  grouped: asGroup(r.payroll_group) !== null,
  periodStart: r.period_start,
  periodEnd: r.period_end,
  lockAt: r.lock_at,
  reopenedUntil: r.reopened_until,
  reopenReason: r.reopen_reason,
  reopenScope: scopeOf(r),
  updatedByName: r.updated_by_name,
  updatedAt: r.updated_at,
});

// "*" so this still reads before migration 0485 adds the reopen_* columns.
const COLUMNS = "*";

/** Missing table (0469 not run yet) — callers treat it as "no locks". */
const isMissingTable = (message: string) => /payroll_period_lock|relation .* does not exist|schema cache/i.test(message);

export async function getPayrollPeriodLocks(): Promise<PayrollPeriodLock[]> {
  const { data, error } = await supabase.from("payroll_period_locks").select(COLUMNS).order("period_start", { ascending: false });
  if (error) {
    if (isMissingTable(error.message)) return [];
    throw new Error(error.message);
  }
  return ((data ?? []) as LockRow[]).map(fromRow);
}

/** The locks that apply to one payroll: its own, plus (before 0518) the one lock for everyone. */
export const locksForGroup = (locks: PayrollPeriodLock[], group: PayrollLockGroup) =>
  locks.filter((l) => !l.grouped || l.group === group);

/** Sets (or moves) one payroll's cutoff for a period. `lockAt` is an ISO timestamp. */
export async function setPayrollPeriodLock(companyId: string, periodStart: string, periodEnd: string, lockAt: string, group: PayrollLockGroup): Promise<void> {
  const { error } = await supabase
    .from("payroll_period_locks")
    .upsert(
      { company_id: companyId, period_start: periodStart, period_end: periodEnd, lock_at: lockAt, reopened_until: null, reopen_reason: null, payroll_group: group },
      { onConflict: "company_id,period_start,period_end,payroll_group" },
    );
  if (!error) return;
  if (/payroll_group|no unique or exclusion constraint/i.test(error.message)) {
    throw new Error("Separate PH / US Office / Technician cutoffs need migration 0518 — run it in the Supabase SQL Editor first.");
  }
  throw new Error(error.message);
}

/**
 * Reopens a locked period until `until` (ISO); it locks again by itself then.
 * `scope` limits it to some areas / editors / employees (empty = all).
 */
export async function reopenPayrollPeriod(id: string, until: string, reason: string, scope: ReopenScope = EMPTY_REOPEN_SCOPE): Promise<void> {
  const base = { reopened_until: until, reopen_reason: reason.trim() };
  const { error } = await supabase
    .from("payroll_period_locks")
    .update({
      ...base,
      reopen_areas: scope.areas.length ? scope.areas : null,
      reopen_editors: scope.editors.length ? scope.editors : null,
      reopen_employees: scope.employees.length ? scope.employees : null,
    })
    .eq("id", id);
  if (!error) return;
  if (/reopen_(areas|editors|employees)/.test(error.message)) {
    // 0485 not run yet: a plain reopen still works, a limited one can't.
    if (isScopeScoped(scope)) throw new Error("Choosing areas or people needs migration 0485 — run it in the Supabase SQL Editor first.");
    const retry = await supabase.from("payroll_period_locks").update(base).eq("id", id);
    if (retry.error) throw new Error(retry.error.message);
    return;
  }
  throw new Error(error.message);
}

/** `untilIso` pushed later by `minutes` — the new end of an extended reopen. */
export function extendedUntil(untilIso: string, minutes: number): string {
  return new Date(Date.parse(untilIso) + minutes * 60_000).toISOString();
}

/**
 * Extends a running reopen to `until` (ISO). Only the end time changes —
 * reason, areas, editors and employees stay as they are.
 */
export async function extendPayrollPeriodReopen(id: string, until: string): Promise<void> {
  const { error } = await supabase.from("payroll_period_locks").update({ reopened_until: until }).eq("id", id);
  if (error) throw new Error(error.message);
}

/** Ends a reopening early. */
export async function relockPayrollPeriod(id: string): Promise<void> {
  const { error } = await supabase.from("payroll_period_locks").update({ reopened_until: null, reopen_reason: null }).eq("id", id);
  if (error) throw new Error(error.message);
}

export async function deletePayrollPeriodLock(id: string): Promise<void> {
  const { error } = await supabase.from("payroll_period_locks").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

/** Newest first. The page filters by date — older entries are still needed to tell an extension from a new reopen. */
export async function getPayrollPeriodLockHistory(limit = 2000): Promise<PayrollPeriodLockHistory[]> {
  const { data, error } = await supabase
    .from("payroll_period_lock_history")
    .select("*")
    .order("at", { ascending: false })
    .limit(limit);
  if (error) {
    if (isMissingTable(error.message)) return [];
    throw new Error(error.message);
  }
  return ((data ?? []) as ({ id: string; payroll_group?: string | null; period_start: string; period_end: string; action: PayrollPeriodLockHistory["action"]; lock_at: string | null; reopened_until: string | null; reason: string | null; by_name: string | null; at: string } & ScopeColumns)[]).map((r) => ({
    id: r.id,
    group: asGroup(r.payroll_group),
    periodStart: r.period_start,
    periodEnd: r.period_end,
    action: r.action,
    lockAt: r.lock_at,
    reopenedUntil: r.reopened_until,
    reason: r.reason,
    scope: scopeOf(r),
    byName: r.by_name,
    at: r.at,
  }));
}

// ── State ────────────────────────────────────────────────────────────────

export type LockState =
  | { kind: "none" }
  | { kind: "scheduled"; lockAt: string }
  | { kind: "locked"; lockAt: string }
  | { kind: "reopened"; lockAt: string; until: string; reason: string | null; scope: ReopenScope };

export function lockStateOf(lock: PayrollPeriodLock | null | undefined, now: Date = new Date()): LockState {
  if (!lock) return { kind: "none" };
  const t = now.getTime();
  if (Date.parse(lock.lockAt) > t) return { kind: "scheduled", lockAt: lock.lockAt };
  if (lock.reopenedUntil && Date.parse(lock.reopenedUntil) > t) return { kind: "reopened", lockAt: lock.lockAt, until: lock.reopenedUntil, reason: lock.reopenReason, scope: lock.reopenScope ?? EMPTY_REOPEN_SCOPE };
  return { kind: "locked", lockAt: lock.lockAt };
}

export const isLockedNow = (lock: PayrollPeriodLock | null | undefined, now?: Date) => lockStateOf(lock, now).kind === "locked";

/**
 * Locked for this editor (and employee / area, when given)? True past the
 * cutoff unless reopened for them. Without an area, an area-limited reopen
 * counts as open — the database refuses the areas that aren't reopened, with
 * a message naming the ones that are. With an area, it's locked unless that
 * area is reopened too.
 */
export function isLockedFor(lock: PayrollPeriodLock | null | undefined, who: { editorId: string | null; employeeId?: string | null; area?: PayrollLockArea }, now?: Date): boolean {
  const st = lockStateOf(lock, now);
  if (st.kind === "locked") return true;
  if (st.kind !== "reopened") return false;
  const { areas, editors, employees } = st.scope;
  if (editors.length && !(who.editorId && editors.includes(who.editorId))) return true;
  if (who.employeeId !== undefined && employees.length && !(who.employeeId && employees.includes(who.employeeId))) return true;
  if (who.area && areas.length && !areas.includes(who.area)) return true;
  return false;
}

/** The database's lock message (enforce_payroll_lock) — show it as is. */
export const isPayrollLockedError = (message: string | null | undefined) => /is locked \(cutoff passed/i.test(message ?? "");

// ── Central Time ─────────────────────────────────────────────────────────

/** Minutes Central Time is ahead of UTC at that instant (−300 CDT, −360 CST). */
function chicagoOffsetMinutes(at: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: PAYROLL_LOCK_TZ,
    hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return Math.round((asUtc - at.getTime()) / 60_000);
}

/** "YYYY-MM-DDTHH:mm" read as Central Time → ISO (UTC). */
export function centralLocalToISO(local: string): string {
  const [d, t = "00:00"] = local.split("T");
  const [y, m, day] = d.split("-").map(Number);
  const [hh, mm] = t.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, day, hh, mm);
  // Two passes settle the offset across a daylight-saving change.
  let utc = guess - chicagoOffsetMinutes(new Date(guess)) * 60_000;
  utc = guess - chicagoOffsetMinutes(new Date(utc)) * 60_000;
  return new Date(utc).toISOString();
}

/** ISO → "YYYY-MM-DDTHH:mm" in Central Time (for a datetime-local input). */
export function isoToCentralLocal(iso: string): string {
  const at = new Date(iso);
  const shifted = new Date(at.getTime() + chicagoOffsetMinutes(at) * 60_000);
  return shifted.toISOString().slice(0, 16);
}

/** "Tue, Nov 24, 2026, 5:00 PM CST" */
export function formatCentral(iso: string): string {
  return new Date(iso).toLocaleString("en-US", {
    timeZone: PAYROLL_LOCK_TZ,
    weekday: "short", month: "short", day: "numeric", year: "numeric",
    hour: "numeric", minute: "2-digit", timeZoneName: "short",
  });
}

/** "2d 4h", "3h 12m", "8m" until `iso`. */
export function timeLeft(iso: string, now: Date = new Date()): string {
  const ms = Math.max(Date.parse(iso) - now.getTime(), 0);
  const mins = Math.floor(ms / 60_000);
  const d = Math.floor(mins / 1440), h = Math.floor((mins % 1440) / 60), m = mins % 60;
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m`;
}

/**
 * The tables a lock guards (migration 0485), and how each one is dated —
 * "range" = period_start / period_end, "pto" = start_date / end_date,
 * otherwise the one date column.
 */
const PAYROLL_DATA_TABLES: { table: string; date: string }[] = [
  { table: "timecard_entries", date: "work_date" },
  { table: "trainee_timecard_entries", date: "work_date" },
  { table: "timecard_corrections", date: "work_date" },
  { table: "attendance_notes", date: "note_date" },
  { table: "payroll_paid_day_credits", date: "work_date" },
  { table: "tech_daily_mileage", date: "work_date" },
  { table: "mileage_entries", date: "work_date" },
  { table: "pto_requests", date: "pto" },
  { table: "tech_custom_pay_items", date: "range" },
  { table: "tech_manual_pay_items", date: "range" },
  { table: "tech_category_overrides", date: "range" },
  { table: "payroll_hourly_ot_overrides", date: "range" },
  { table: "tech_tax_lines", date: "range" },
  { table: "payroll_adjustments", date: "range" },
  { table: "payroll_review_breakdowns", date: "range" },
  { table: "payroll_review_marks", date: "range" },
  { table: "payroll_employee_notes", date: "range" },
  { table: "employee_files", date: "range" },
];

/**
 * Of `profileIds`, the ones with anything dated in `start`–`end` that the
 * period's lock guards: hours, attendance, mileage, PTO, custom / tax lines,
 * adjustments, review marks, paystubs. A reopen's "Whose payroll" lists
 * these deactivated people next to the active ones (no "Show deactivated"
 * needed). A table that can't be read is skipped.
 */
export async function profilesWithPayrollData(start: string, end: string, profileIds: string[]): Promise<Set<string>> {
  const found = new Set<string>();
  const chunks: string[][] = [];
  for (let i = 0; i < profileIds.length; i += 100) chunks.push(profileIds.slice(i, i + 100));
  await Promise.all(
    PAYROLL_DATA_TABLES.flatMap(({ table, date }) =>
      chunks.map(async (ids) => {
        let q = supabase.from(table).select("profile_id").in("profile_id", ids);
        if (date === "range") q = q.lte("period_start", end).gte("period_end", start);
        else if (date === "pto") q = q.lte("start_date", end).gte("end_date", start);
        else q = q.gte(date, start).lte(date, end);
        const { data, error } = await q.limit(1000);
        if (error) { console.warn(`payroll locks: ${table}`, error.message); return; }
        for (const r of (data ?? []) as { profile_id: string | null }[]) if (r.profile_id) found.add(r.profile_id);
      })
    )
  );
  return found;
}
