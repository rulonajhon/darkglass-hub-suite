/**
 * Supabase timecard corrections service — Attendance Monitoring "Corrections" tab.
 * See migration 0028: timecard_corrections + an append-only
 * timecard_correction_history audit trail populated by a DB trigger.
 *
 * Approval is staged (0098_timecard_correction_two_stage_approval.sql,
 * quorum rule updated by 0270_timecard_correction_two_of_three_quorum.sql):
 * Manager, HR, and Accounting (the FINANCE role app-wide) can each review
 * independently at any time — none of the three is gated behind another
 * going first, so an unavailable manager doesn't stall a correction that
 * needs to land fast. Overall approval needs ANY 2 of the 3 stages to
 * approve; any single stage rejecting still rejects the whole request. The
 * legacy `status` column is derived server-side by a trigger from the three
 * stage columns, so existing code checking `status === "approved"` keeps
 * working unchanged.
 */

import { requireRejectReason, requireApproveNote, RejectCancelledError, APPROVE_CANCELLED_MESSAGE } from "@/lib/rejectReason";
import { askAccountingSignature } from "@/lib/accountingSignature";
import { chainCanApproveCorrection } from "@/lib/approvalDirectory";
import { supabase } from "./client";
import { getServerNow, zonedDateKey } from "@/lib/serverTime";
import { createNotification } from "./notifications";
import { getCompanyUsers } from "./users";
import { isAttendanceManagerTierRole } from "@/lib/roleLabels";

export type CorrectionStatus = "pending" | "approved" | "rejected";
export type CorrectionStage = "manager" | "hr" | "accounting";
/** Original Exception Type values (older corrections) plus the Time Correction Issue choices (migration 0333). */
export type ExceptionType = "missed_workday" | "late_early" | "missed_visit" | "other" | "forgot_to_clock" | "system_issue" | "account_issue" | "internet_issue";
export type HrPaperworkStatus = "pending" | "approved" | "additional_review_required";

export interface TimecardCorrectionRow {
  id: string;
  profileId: string;
  workDate: string;
  originalCheckIn: string;
  originalCheckOut: string;
  correctedCheckIn: string;
  correctedCheckOut: string;
  originalMealStart: string;
  originalMealEnd: string;
  correctedMealStart: string;
  correctedMealEnd: string;
  reason: string;
  status: CorrectionStatus;
  requestedBy: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
  managerId: string | null;
  managerStatus: CorrectionStatus;
  managerReviewedBy: string | null;
  managerReviewedAt: string | null;
  hrStatus: CorrectionStatus;
  hrReviewedBy: string | null;
  hrReviewedAt: string | null;
  accountingStatus: CorrectionStatus;
  accountingReviewedBy: string | null;
  accountingReviewedAt: string | null;
  // "Employee Attendance & Visit Exception Report" fields — folded directly
  // into this same request instead of a separate document type (see
  // timecardCorrectionPdf.ts). exceptionType/employee signature are
  // captured at submission; managerSignature is captured the instant the
  // manager stage is approved (any of the 5 places that can approve it);
  // the HR signature is a SEPARATE track from hrStatus (the quorum vote) —
  // see migration 0304's header comment for why.
  exceptionType: ExceptionType | null;
  otherDescription: string;
  employeeSignatureUrl: string | null;
  employeeSignatureName: string | null;
  employeeSignedAt: string | null;
  managerComments: string;
  managerSignatureUrl: string | null;
  managerSignatureName: string | null;
  managerSignedAt: string | null;
  hrPaperworkStatus: HrPaperworkStatus;
  hrSignatureUrl: string | null;
  hrSignatureName: string | null;
  hrSignedAt: string | null;
  hrReceivedDate: string | null;
  hrReviewerName: string | null;
  pdfUrl: string | null;
  /** Why it was rejected — "Rejected by <name> (<step>): <reason>" lines (migration 0334). */
  reviewNote: string | null;
  /** Each stage's required note on its decision (migration 0376) — shown under that stage's status. */
  managerNote: string | null;
  hrNote: string | null;
  accountingNote: string | null;
  /** Accounting's signature on an exception-report approval (migration 0376). */
  accountingSignatureUrl: string | null;
  accountingSignatureName: string | null;
  accountingSignedAt: string | null;
}

export interface TimecardCorrectionHistoryRow {
  id: string;
  correctionId: string;
  action: string;
  changedBy: string | null;
  previousStatus: string | null;
  newStatus: string | null;
  createdAt: string;
}

const SELECT_COLUMNS_NO_NOTE =
  "id, profile_id, work_date, original_check_in, original_check_out, corrected_check_in, corrected_check_out, original_meal_start, original_meal_end, corrected_meal_start, corrected_meal_end, reason, status, requested_by, reviewed_by, reviewed_at, created_at, manager_id, manager_status, manager_reviewed_by, manager_reviewed_at, hr_status, hr_reviewed_by, hr_reviewed_at, accounting_status, accounting_reviewed_by, accounting_reviewed_at, exception_type, other_description, employee_signature_url, employee_signature_name, employee_signed_at, manager_comments, manager_signature_url, manager_signature_name, manager_signed_at, hr_paperwork_status, hr_signature_url, hr_signature_name, hr_signed_at, hr_received_date, hr_reviewer_name, pdf_url";
const SELECT_COLUMNS = SELECT_COLUMNS_NO_NOTE + ", review_note";

// review_note only exists after migration 0334 — if a read fails on it,
// drop it for the rest of the session instead of breaking every list.
let noteColumnMissing = false;
// Same for the stage notes (migration 0376).
const STAGE_NOTE_COLUMNS = ", manager_note, hr_note, accounting_note, accounting_signature_url, accounting_signature_name, accounting_signed_at";
let stageNotesMissing = false;
const isStageNoteError = (error: { message: string } | null) => !!error && /manager_note|hr_note|accounting_note|accounting_sign/.test(error.message);
async function selectWithNoteFallback(run: (cols: string) => PromiseLike<{ data: any; error: { message: string } | null }>): Promise<{ data: any; error: { message: string } | null }> {
  if (!stageNotesMissing && !noteColumnMissing) {
    const withNotes = await run(SELECT_COLUMNS + STAGE_NOTE_COLUMNS);
    if (!isStageNoteError(withNotes.error)) return withNotes;
    stageNotesMissing = true;
  }
  let res = await run(noteColumnMissing ? SELECT_COLUMNS_NO_NOTE : SELECT_COLUMNS);
  if (res.error && !noteColumnMissing && /review_note/.test(res.error.message)) {
    noteColumnMissing = true;
    res = await run(SELECT_COLUMNS_NO_NOTE);
  }
  return res;
}

function mapRow(row: any): TimecardCorrectionRow {
  return {
    id: row.id,
    profileId: row.profile_id,
    workDate: row.work_date,
    originalCheckIn: row.original_check_in ?? "",
    originalCheckOut: row.original_check_out ?? "",
    correctedCheckIn: row.corrected_check_in ?? "",
    correctedCheckOut: row.corrected_check_out ?? "",
    originalMealStart: row.original_meal_start ?? "",
    originalMealEnd: row.original_meal_end ?? "",
    correctedMealStart: row.corrected_meal_start ?? "",
    correctedMealEnd: row.corrected_meal_end ?? "",
    reason: row.reason ?? "",
    status: row.status,
    requestedBy: row.requested_by ?? null,
    reviewedBy: row.reviewed_by ?? null,
    reviewedAt: row.reviewed_at ?? null,
    createdAt: row.created_at,
    managerId: row.manager_id ?? null,
    managerStatus: row.manager_status,
    managerReviewedBy: row.manager_reviewed_by ?? null,
    managerReviewedAt: row.manager_reviewed_at ?? null,
    hrStatus: row.hr_status,
    hrReviewedBy: row.hr_reviewed_by ?? null,
    hrReviewedAt: row.hr_reviewed_at ?? null,
    accountingStatus: row.accounting_status,
    accountingReviewedBy: row.accounting_reviewed_by ?? null,
    accountingReviewedAt: row.accounting_reviewed_at ?? null,
    exceptionType: row.exception_type ?? null,
    otherDescription: row.other_description ?? "",
    employeeSignatureUrl: row.employee_signature_url ?? null,
    employeeSignatureName: row.employee_signature_name ?? null,
    employeeSignedAt: row.employee_signed_at ?? null,
    managerComments: row.manager_comments ?? "",
    managerSignatureUrl: row.manager_signature_url ?? null,
    managerSignatureName: row.manager_signature_name ?? null,
    managerSignedAt: row.manager_signed_at ?? null,
    hrPaperworkStatus: row.hr_paperwork_status ?? "pending",
    hrSignatureUrl: row.hr_signature_url ?? null,
    hrSignatureName: row.hr_signature_name ?? null,
    hrSignedAt: row.hr_signed_at ?? null,
    hrReceivedDate: row.hr_received_date ?? null,
    hrReviewerName: row.hr_reviewer_name ?? null,
    pdfUrl: row.pdf_url ?? null,
    reviewNote: row.review_note ?? null,
    managerNote: row.manager_note ?? (row.manager_comments || null),
    hrNote: row.hr_note ?? null,
    accountingNote: row.accounting_note ?? null,
    accountingSignatureUrl: row.accounting_signature_url ?? null,
    accountingSignatureName: row.accounting_signature_name ?? null,
    accountingSignedAt: row.accounting_signed_at ?? null,
  };
}

// Supabase caps an unbounded select at 1000 rows — a company's full
// correction (or correction-history) log can exceed that. Page through in
// chunks of 1000.
const PAGE_SIZE = 1000;

/** All timecard corrections for the caller's company (RLS-scoped), newest first. */
export async function getCompanyTimecardCorrections(opts: { pendingOrSince?: string } = {}): Promise<TimecardCorrectionRow[]> {
  const all: TimecardCorrectionRow[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await selectWithNoteFallback((cols) => {
      let q = supabase.from("timecard_corrections").select(cols);
      // Home / badges: only pending ones and this month's (the correction limit) — not the whole history.
      if (opts.pendingOrSince) q = q.or(`status.eq.pending,work_date.gte.${opts.pendingOrSince}`);
      return q.order("created_at", { ascending: false }).range(from, from + PAGE_SIZE - 1);
    });
    if (error) {
      console.error("getCompanyTimecardCorrections error:", error.message);
      return [];
    }
    all.push(...(data ?? []).map(mapRow));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return all;
}

/** The full correction-history audit trail for the company, newest first. */
export async function getCompanyTimecardCorrectionHistory(): Promise<TimecardCorrectionHistoryRow[]> {
  const all: TimecardCorrectionHistoryRow[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("timecard_correction_history")
      .select("id, correction_id, action, changed_by, previous_status, new_status, created_at")
      .order("created_at", { ascending: false })
      .range(from, from + PAGE_SIZE - 1);
    if (error) {
      console.error("getCompanyTimecardCorrectionHistory error:", error.message);
      return [];
    }
    all.push(
      ...(data ?? []).map((row: any) => ({
        id: row.id,
        correctionId: row.correction_id,
        action: row.action,
        changedBy: row.changed_by ?? null,
        previousStatus: row.previous_status ?? null,
        newStatus: row.new_status ?? null,
        createdAt: row.created_at,
      }))
    );
    if (!data || data.length < PAGE_SIZE) break;
  }
  return all;
}

/** Range query for consumers that need to know WHERE a correction is pending
 * (profileId + date) — mirrors getCompanyHolidaysInRange's shape in
 * companyHolidays.ts. "pending" here is the trigger-derived overall status:
 * not yet reviewed, or manager-approved but still awaiting HR/Accounting.
 * Returns full rows (not just profileId/workDate) so callers that want to
 * show the actual requested correction (reason, corrected times, per-stage
 * status) — e.g. a detail popup — don't need a second fetch. */
/** One employee's APPROVED corrections in a date range — used to label a fixed day "Corrected by <approver>". */
export async function getApprovedCorrectionsForProfile(profileId: string, startDate: string, endDate: string): Promise<TimecardCorrectionRow[]> {
  const { data, error } = await selectWithNoteFallback((cols) =>
    supabase.from("timecard_corrections").select(cols).eq("profile_id", profileId).eq("status", "approved").gte("work_date", startDate).lte("work_date", endDate)
  );
  if (error) {
    console.error("getApprovedCorrectionsForProfile error:", error.message);
    return [];
  }
  return (data ?? []).map(mapRow);
}

/** Every correction (any status) whose work_date falls in the range — each
 * one is a timecard issue on that day (Technician Performance's Error Count). */
export async function getCorrectionsInRange(startDate: string, endDate: string): Promise<TimecardCorrectionRow[]> {
  const all: TimecardCorrectionRow[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await selectWithNoteFallback((cols) =>
      supabase
        .from("timecard_corrections")
        .select(cols)
        .gte("work_date", startDate)
        .lte("work_date", endDate)
        .order("work_date", { ascending: true })
        .range(from, from + PAGE_SIZE - 1)
    );
    if (error) {
      console.error("getCorrectionsInRange error:", error.message);
      return [];
    }
    all.push(...(data ?? []).map(mapRow));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return all;
}

export async function getPendingCorrectionsInRange(startDate: string, endDate: string): Promise<TimecardCorrectionRow[]> {
  const { data, error } = await selectWithNoteFallback((cols) =>
    supabase.from("timecard_corrections").select(cols).eq("status", "pending").gte("work_date", startDate).lte("work_date", endDate)
  );
  if (error) {
    console.error("getPendingCorrectionsInRange error:", error.message);
    return [];
  }
  return (data ?? []).map(mapRow);
}

/**
 * Can `viewerProfileId` (with `viewerRole`) act on the given approval stage?
 * The manager stage is for the specific resolved direct manager (or anyone
 * with the generic MANAGER role as a stand-in if none was resolved at
 * submission time). HR and Accounting (the FINANCE role app-wide — see
 * dashboardAccess.ts's "accounting-dashboard": ["ADMIN","FINANCE"]) can act
 * at any time — all three stages are open in parallel, not gated behind the
 * manager going first, so an unavailable manager doesn't block a correction
 * that needs to land fast. See sync_timecard_correction_overall_status
 * (migration 0270) for the "any 2 of 3 approve" quorum that decides overall
 * approval from these three independent stage columns. Both SUPERADMIN (a
 * company's own top-tier admin) and SUPERSUPERADMIN (the platform-level
 * role) bypass every stage, same as PTO — a single approval from either is
 * final.
 */
export function canReviewCorrectionStage(
  request: Pick<TimecardCorrectionRow, "managerId"> & { profileId?: string },
  stage: CorrectionStage,
  viewerProfileId: string | null,
  viewerRole: string | null | undefined,
  viewerExtraRoles?: string[] | null,
  /** The viewer's own display_name — only needed for the current-manager
   *  and manager's-manager fallbacks below; every existing caller that
   *  omits it just loses those fallbacks, not correctness for the common
   *  case. */
  viewerDisplayName?: string | null,
  /** The requester's CURRENT manager_name (profiles.manager_name), looked
   *  up fresh by the caller — NOT request.managerId, which is a one-time
   *  snapshot resolved at submission. Mirrors canReviewPtoStage's
   *  requesterCurrentManagerName: request.managerId can go stale (a
   *  reassignment, a CSR team-lead swap, or the resolver picking the wrong
   *  person originally) and would otherwise strand the request with nobody
   *  who has real, current authority over it able to act. */
  requesterCurrentManagerName?: string | null,
  /** The requester's manager's OWN manager_name (profiles.manager_name of
   *  whoever request.managerId resolved to), looked up fresh by the
   *  caller — same "walk up one level" fallback canReviewPtoStage uses.
   *  Lets that person (a senior manager, in practice) also act on the
   *  manager stage when the direct manager is unavailable, scoped only to
   *  this requester's own chain, not senior managers in general. */
  requesterManagersManagerName?: string | null
): boolean {
  // Held roles pile up: a secondary HR/FINANCE/MANAGER role grants that
  // stage's authority just as well as holding it as the primary role.
  const heldRoles = [viewerRole, ...(viewerExtraRoles ?? [])].map((r) => (r || "").toUpperCase()).filter(Boolean);
  const has = (r: string) => heldRoles.includes(r);
  if (has("SUPERADMIN") || has("SUPERSUPERADMIN")) return true;
  if (stage === "manager") {
    // Non-PH field staff (Technician → Branch / Parts Manager → Senior Branch
    // Manager → Admin / Directors): the Approval Chain decides, by role +
    // branch + area — migration 0332 enforces the same rule in the database.
    // Checked first so the buttons match what the database allows.
    // Correction-specific rule (0366): Logistics and the tech side approve only their own people.
    const chain = chainCanApproveCorrection(viewerProfileId, request.profileId);
    if (chain !== null) return chain;
    // Everyone else: team leaders (CSR/Claims/Parts _TEAM_LEADER) can't approve the manager
    // stage — per the user's explicit call, a team member's time correction
    // is approved by a manager (e.g. Robyn Heredia), never their team
    // leader. CSR requests are routed to the team leader
    // (resolveTeamLeadOrManager), so the manager reaches them through the
    // chain below: the requester's manager_name, or that person's own
    // manager_name. Someone who ALSO holds a real manager-tier role (e.g.
    // PARTS_TEAM_LEADER + PARTS_MANAGER) keeps it through that role.
    const isTeamLeaderRole = (r: string) => r.endsWith("_TEAM_LEADER");
    const nonLeaderRoles = heldRoles.filter((r) => !isTeamLeaderRole(r));
    if (heldRoles.some(isTeamLeaderRole) && !isAttendanceManagerTierRole(nonLeaderRoles[0] ?? null, nonLeaderRoles.slice(1))) return false;
    if (request.managerId === viewerProfileId) return true;
    const currentManagerName = (requesterCurrentManagerName || "").trim().toLowerCase();
    const managersManagerName = (requesterManagersManagerName || "").trim().toLowerCase();
    const viewerName = (viewerDisplayName || "").trim().toLowerCase();
    if (currentManagerName && viewerName && currentManagerName === viewerName) return true;
    if (managersManagerName && viewerName && managersManagerName === viewerName) return true;
    if (request.managerId) return false;
    // Any attendance manager-tier role (CSR_MANAGER, CSR_TEAM_LEADER,
    // BRANCH_MANAGER, TECHNICIAN_MANAGER, ...) can stand in here, not just
    // the literal "MANAGER" role string — a correction whose managerId
    // never resolved at submission time (no manager_name match, or the CSR
    // team-lead lookup found nobody) still needs SOME manager-tier person
    // able to act on it, and restricting that to one specific role code
    // left every other manager-tier role — CSR chief among them — locked
    // out of ever approving these.
    return isAttendanceManagerTierRole(viewerRole, viewerExtraRoles);
  }
  if (stage === "hr") return has("HR") || has("HR_MANAGER");
  return has("FINANCE") || has("ACCOUNTING_MANAGER");
}

/**
 * Submit a new correction request on behalf of an employee (profileId).
 * Every submission now carries the "Employee Attendance & Visit Exception
 * Report" fields (exceptionType + the employee's own signature) — see
 * migration 0304 and timecardCorrectionPdf.ts, which builds/uploads the PDF
 * and the signature image BEFORE this call using a client-generated `id` (so
 * the storage path can be keyed by the row's id before the row exists —
 * same pre-generated-key pattern MobileTicketTimeDisputeView already uses
 * for its own attachments) and passes the resulting URLs in here.
 */
/** A shift longer than this (corrected check-in → check-out) must include a meal break. */
export const CORRECTION_MEAL_REQUIRED_AFTER_MINUTES = 6 * 60;
/** Someone scheduled for this many hours or less never has to add a meal — the time clock doesn't let them take one (MobileTechApp's Meal button). */
export const CORRECTION_MEAL_EXEMPT_SCHEDULE_HOURS = 6;

/** True when the person's gross scheduled shift (resolveScheduledShiftHours) is 6 hours or less. No schedule on file (null/0) = false. */
export function isShortScheduleForMeal(scheduledShiftHours?: number | null): boolean {
  return typeof scheduledShiftHours === "number" && scheduledShiftHours > 0 && scheduledShiftHours <= CORRECTION_MEAL_EXEMPT_SCHEDULE_HOURS + 1e-9;
}

/**
 * Whether a correction needs Meal Out and Meal In: the shift runs over 6
 * hours, unless the person is scheduled for 6 hours or less — they clock out
 * a minute or two late all the time, and the time clock never let them take
 * a meal, so it would force a meal they didn't take. No schedule on file:
 * the shift alone decides, as before.
 */
export function correctionMealRequired(shiftMinutes: number | null, scheduledShiftHours?: number | null): boolean {
  return shiftMinutes !== null && shiftMinutes > CORRECTION_MEAL_REQUIRED_AFTER_MINUTES && !isShortScheduleForMeal(scheduledShiftHours);
}

function timeToMinutes(t: string): number | null {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(t.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) + Number(m[3] ?? 0) / 60 : null;
}

/** Minutes between two "HH:MM[:SS]" times, or null if either is blank/unparseable or out isn't after in. */
export function correctionShiftMinutes(checkIn: string, checkOut: string): number | null {
  const a = timeToMinutes(checkIn);
  const b = timeToMinutes(checkOut);
  return a === null || b === null || b <= a ? null : b - a;
}

/** e.g. 390 → "6h 30m". */
export function formatShift(minutes: number): string {
  const total = Math.round(minutes);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

/**
 * Rules every Time Correction Request submission must pass (desktop and
 * mobile share this). Check In and Check Out are both required — a day can
 * only be corrected once it's been clocked out (validateSelfCorrectionDate),
 * so the full shift is known. Out must be after in, and a meal break is
 * required once that shift runs over 6 hours (optional at 6 hours or less,
 * and for anyone scheduled for 6 hours or less — correctionMealRequired).
 * Any meal given must be complete, in order, and inside the shift.
 * Returns an error message to show, or null when valid.
 */
export function validateCorrectionTimes(t: { checkIn: string; checkOut: string; mealStart: string; mealEnd: string; scheduledShiftHours?: number | null }): string | null {
  const hasMealStart = Boolean(t.mealStart);
  const hasMealEnd = Boolean(t.mealEnd);
  if (!t.checkIn || !t.checkOut) {
    return "Corrected Check In and Corrected Check Out are both required.";
  }
  const shift = correctionShiftMinutes(t.checkIn, t.checkOut);
  if (shift === null) {
    return `Check out (${t.checkOut}) must be after check in (${t.checkIn}). Double-check the AM/PM on the time picker.`;
  }
  if (correctionMealRequired(shift, t.scheduledShiftHours) && (!hasMealStart || !hasMealEnd)) {
    return "This shift is over 6 hours, so Corrected Meal Start and Corrected Meal End are both required.";
  }
  if (hasMealStart !== hasMealEnd) return "Enter both Corrected Meal Start and Corrected Meal End, or leave both blank.";
  if (hasMealStart && hasMealEnd) {
    if (correctionShiftMinutes(t.mealStart, t.mealEnd) === null) {
      return `Meal end (${t.mealEnd}) must be after meal start (${t.mealStart}). Double-check the AM/PM on the time picker.`;
    }
    if (timeToMinutes(t.mealStart)! < timeToMinutes(t.checkIn)! || timeToMinutes(t.mealEnd)! > timeToMinutes(t.checkOut)!) {
      return "The meal break has to fall between the corrected check in and check out.";
    }
  }
  return null;
}

/** The four punches a correction can change — ticked on the form to unlock that field. */
export type CorrectionPunch = "checkIn" | "checkOut" | "mealStart" | "mealEnd";
export type CorrectionPunchSelection = Record<CorrectionPunch, boolean>;
export const NO_CORRECTION_PUNCHES: CorrectionPunchSelection = { checkIn: false, checkOut: false, mealStart: false, mealEnd: false };
/** Meal Out = leaving for the meal (meal_start), Meal In = back from it (meal_end) — same words as the time clock. */
export const CORRECTION_PUNCHES: { key: CorrectionPunch; label: string }[] = [
  { key: "checkIn", label: "Clock In" },
  { key: "checkOut", label: "Clock Out" },
  { key: "mealStart", label: "Meal Out" },
  { key: "mealEnd", label: "Meal In" },
];

/**
 * validateCorrectionTimes plus the checkbox rules: at least one punch ticked,
 * and a punch the employee needs but that's blank on the timecard (so the
 * locked, unticked field is empty) points them at the box to tick.
 */
export function validateCorrectionSelection(
  fix: CorrectionPunchSelection,
  t: { checkIn: string; checkOut: string; mealStart: string; mealEnd: string; scheduledShiftHours?: number | null }
): string | null {
  if (!CORRECTION_PUNCHES.some(({ key }) => fix[key])) {
    return "Tick at least one punch to correct (Clock In, Clock Out, Meal Out or Meal In).";
  }
  const shift = correctionShiftMinutes(t.checkIn, t.checkOut);
  const mealNeeded = correctionMealRequired(shift, t.scheduledShiftHours);
  for (const { key, label } of CORRECTION_PUNCHES) {
    const needed = key === "checkIn" || key === "checkOut" || mealNeeded;
    if (needed && !fix[key] && !t[key]) return `Your timecard has no ${label} for that day. Tick ${label} and enter it.`;
  }
  return validateCorrectionTimes(t);
}

/** Validate against the server clock in the employee's attendance timezone. */
export async function validateTimecardCorrectionDate(profileId: string, workDate: string): Promise<void> {
  const { data: profile, error } = await supabase
    .from("profiles")
    .select("schedule_timezone")
    .eq("id", profileId)
    .single();
  if (error) throw error;
  const today = zonedDateKey(await getServerNow(), profile.schedule_timezone === "EST" ? "EST" : "CST");
  if (workDate > today) {
    throw new Error("Time correction requests cannot be submitted for future dates. Choose today or an earlier date.");
  }
}

/** YYYY-MM-DD plus `days`, calendar-only (no timezone drift). */
function shiftIsoDay(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}
/**
 * Employee self-service window, in calendar days: until they've clocked out
 * today they can correct today and the 2 days before it; once today has a
 * Check Out, only today and yesterday. On a Monday with no Saturday or Sunday
 * timecard (`fridayOpen`), Friday is still open too. Returns the earliest
 * work date that's still correctable when it's `today`. Today itself is
 * closed while they're still clocked in (validateSelfCorrectionDate).
 * (HR/Admin filing on someone's behalf isn't limited by this.)
 */
export function selfCorrectionEarliestDate(today: string, clockedOutToday: boolean, fridayOpen = false): string {
  return shiftIsoDay(today, fridayOpen ? -3 : clockedOutToday ? -1 : -2);
}

function isMondayIso(iso: string): boolean {
  return new Date(iso + "T00:00:00Z").getUTCDay() === 1;
}

/**
 * Per day: whether it has any punch, and whether it has a Check Out — on the
 * real timecard, or (a trainee) on a day still awaiting approval
 * (trainee_timecard_entries, migration 0216). A notes-only row isn't a punch.
 */
async function getDayPunches(profileId: string, workDates: string[]): Promise<Map<string, { punched: boolean; checkedIn: boolean; checkedOut: boolean }>> {
  const cols = "work_date, check_in, check_out, meal_start, meal_end";
  const [real, trainee] = await Promise.all([
    supabase.from("timecard_entries").select(cols).eq("profile_id", profileId).in("work_date", workDates),
    supabase.from("trainee_timecard_entries").select(cols).eq("profile_id", profileId).in("work_date", workDates),
  ]);
  if (real.error) throw real.error;
  const days = new Map<string, { punched: boolean; checkedIn: boolean; checkedOut: boolean }>();
  // Non-trainees have no rows there; a failed read just leaves the real timecard's answer.
  for (const r of [...(real.data ?? []), ...(trainee.error ? [] : (trainee.data ?? []))]) {
    const prev = days.get(r.work_date);
    days.set(r.work_date, {
      punched: !!prev?.punched || !!(r.check_in || r.check_out || r.meal_start || r.meal_end),
      checkedIn: !!prev?.checkedIn || !!r.check_in,
      checkedOut: !!prev?.checkedOut || !!r.check_out,
    });
  }
  return days;
}

export interface SelfCorrectionWindow {
  today: string;
  earliest: string;
  clockedOutToday: boolean;
  /** Today has a Check In but no Check Out yet — today can't be corrected until they clock out. */
  clockedInToday: boolean;
  /** Monday with no Saturday or Sunday timecard: Friday can still be corrected. */
  fridayOpen: boolean;
}

/** The employee's self-service window right now — server clock in their attendance timezone, plus today's Check Out and (on a Monday) the weekend's punches. */
export async function getSelfCorrectionWindow(profileId: string): Promise<SelfCorrectionWindow> {
  const { data: profile, error } = await supabase.from("profiles").select("schedule_timezone").eq("id", profileId).single();
  if (error) throw error;
  const today = zonedDateKey(await getServerNow(), profile.schedule_timezone === "EST" ? "EST" : "CST");
  const monday = isMondayIso(today);
  const saturday = shiftIsoDay(today, -2);
  const sunday = shiftIsoDay(today, -1);
  const days = await getDayPunches(profileId, monday ? [today, saturday, sunday] : [today]);
  const clockedOutToday = !!days.get(today)?.checkedOut;
  const clockedInToday = !!days.get(today)?.checkedIn && !clockedOutToday;
  // Worked Saturday or Sunday → Friday stays closed.
  const fridayOpen = monday && !days.get(saturday)?.punched && !days.get(sunday)?.punched;
  return { today, earliest: selfCorrectionEarliestDate(today, clockedOutToday, fridayOpen), clockedOutToday, clockedInToday, fridayOpen };
}

/** Self-service submit check (desktop Employee Self Service + mobile): no future dates, not today while still clocked in, and within the window above. */
export async function validateSelfCorrectionDate(profileId: string, workDate: string): Promise<void> {
  const { today, earliest, clockedOutToday, clockedInToday, fridayOpen } = await getSelfCorrectionWindow(profileId);
  if (workDate > today) {
    throw new Error("Time correction requests cannot be submitted for future dates. Choose today or an earlier date.");
  }
  if (workDate === today && clockedInToday) {
    throw new Error("You're still clocked in today. Clock out first, then send the time correction for today.");
  }
  if (workDate < earliest) {
    throw new Error(
      isMondayIso(today) && workDate === shiftIsoDay(today, -3)
        ? "Friday can only be corrected on Monday if you have no Saturday or Sunday timecard. Contact HR to correct it."
        : clockedOutToday && !fridayOpen
          ? `You've already clocked out today, so you can only correct today or yesterday (${earliest}). Contact HR for older days.`
          : `That day can no longer be corrected here. The earliest date you can pick today is ${earliest}. Contact HR for older days.`
    );
  }
}

export async function createTimecardCorrection(input: {
  id: string;
  profileId: string;
  workDate: string;
  originalCheckIn: string;
  originalCheckOut: string;
  correctedCheckIn: string;
  correctedCheckOut: string;
  originalMealStart?: string;
  originalMealEnd?: string;
  correctedMealStart?: string;
  correctedMealEnd?: string;
  reason: string;
  requestedBy: string | null;
  managerId?: string | null;
  /**
   * Optional — AttendanceMonitoringPage.tsx's own "file a correction on
   * behalf of an employee" utility (HR/Admin fixing someone's punch
   * directly, the employee not present to sign anything) still creates a
   * plain correction with no exception paperwork. Every technician-facing
   * self-service submission (EmployeeSelfServicePage.tsx, mobile) always
   * provides these — see buildCorrectionSubmissionPdf.
   */
  exceptionType?: ExceptionType;
  otherDescription?: string;
  employeeSignatureUrl?: string;
  employeeSignatureName?: string;
  pdfUrl?: string;
}): Promise<void> {
  await validateTimecardCorrectionDate(input.profileId, input.workDate);
  const { error } = await supabase.from("timecard_corrections").insert({
    id: input.id,
    profile_id: input.profileId,
    work_date: input.workDate,
    original_check_in: input.originalCheckIn || null,
    original_check_out: input.originalCheckOut || null,
    corrected_check_in: input.correctedCheckIn || null,
    corrected_check_out: input.correctedCheckOut || null,
    original_meal_start: input.originalMealStart || null,
    original_meal_end: input.originalMealEnd || null,
    corrected_meal_start: input.correctedMealStart || null,
    corrected_meal_end: input.correctedMealEnd || null,
    reason: input.reason || null,
    status: "pending",
    requested_by: input.requestedBy,
    manager_id: input.managerId ?? null,
    exception_type: input.exceptionType ?? null,
    other_description: input.otherDescription || null,
    employee_signature_url: input.employeeSignatureUrl ?? null,
    employee_signature_name: input.employeeSignatureName ?? null,
    employee_signed_at: input.employeeSignatureUrl ? new Date().toISOString() : null,
    pdf_url: input.pdfUrl ?? null,
  });
  if (error) {
    console.error("createTimecardCorrection error:", error.message);
    throw new Error(error.message);
  }
}

/**
 * Record a manager/HR/Accounting decision on one stage of a correction
 * request. `corrected` optionally updates the proposed corrected punch —
 * any reviewing stage may adjust it, not just whoever submitted it.
 *
 * On final approval (any 2 of the 3 stages approved — read back from the DB
 * after the update, since the overall `status` is derived server-side by a
 * trigger) the corrected punch is merged into the
 * real timecard_entries row, exactly like the old single-stage
 * approveTimecardCorrection used to do immediately. On rejection at any
 * stage, or on just one of the three approving so far, only a notification
 * goes out — nothing is applied to the employee's timecard yet.
 */
export async function reviewCorrectionStage(
  correction: Pick<TimecardCorrectionRow, "id" | "profileId" | "workDate" | "managerId">,
  stage: CorrectionStage,
  decision: "approved" | "rejected",
  reviewerId: string,
  reviewerName: string,
  corrected?: { checkIn?: string; checkOut?: string; mealStart?: string; mealEnd?: string },
  /**
   * Only meaningful when stage === "manager" && decision === "approved" —
   * the paper form's Manager/SBM Review & Approval signature, captured the
   * instant the manager clicks Approve (every one of the 5 places that can
   * approve a correction passes this the same way). `pdfUrl` is the
   * already-rendered-and-uploaded PDF with this signature stamped on
   * (built by timecardCorrectionPdf.ts BEFORE this call, same convention
   * as every other signable-document flow in this app: render/upload in
   * the caller, persist the URL here).
   */
  signature?: { url: string; name: string; comments: string; pdfUrl: string },
  /**
   * This stage's note (migration 0376) — the rejection reason, or the
   * approval note. Required either way: asked for with the shared popup
   * when not given (throws RejectCancelledError if the reviewer cancels).
   * A manager's signed approval uses its comments when this is empty.
   */
  stageNote?: string
): Promise<void> {
  const nowIso = new Date().toISOString();
  const stageLabelFor = stage === "manager" ? "Manager" : stage === "hr" ? "HR" : "Accounting";
  const reason = decision === "rejected" ? await requireRejectReason(stageNote, `Reject this time correction (${stageLabelFor})`) : "";
  // Accounting approving an exception-report correction signs like the
  // Manager does — comments + signature stamped in the PDF (migration 0376).
  const accountingSigned = stage === "accounting" && decision === "approved" && !signature ? await signCorrectionAsAccounting(correction.id, reviewerName) : null;
  const note =
    decision === "rejected"
      ? reason
      : accountingSigned
        ? accountingSigned.comments
        : await requireApproveNote(stageNote || signature?.comments, `Approve this time correction (${stageLabelFor}) — notes`);
  const stagePayload: Record<string, unknown> =
    stage === "manager"
      ? { manager_status: decision, manager_reviewed_by: reviewerId, manager_reviewed_at: nowIso }
      : stage === "hr"
        ? { hr_status: decision, hr_reviewed_by: reviewerId, hr_reviewed_at: nowIso }
        : { accounting_status: decision, accounting_reviewed_by: reviewerId, accounting_reviewed_at: nowIso };
  if (!stageNotesMissing) stagePayload[`${stage}_note`] = note;
  if (accountingSigned) {
    stagePayload.accounting_signature_url = accountingSigned.url;
    stagePayload.accounting_signature_name = reviewerName;
    stagePayload.accounting_signed_at = nowIso;
    stagePayload.pdf_url = accountingSigned.pdfUrl;
  }

  if (stage === "manager" && decision === "approved" && signature) {
    stagePayload.manager_signature_url = signature.url;
    stagePayload.manager_signature_name = signature.name;
    stagePayload.manager_signed_at = nowIso;
    stagePayload.manager_comments = signature.comments || null;
    stagePayload.pdf_url = signature.pdfUrl;
  }

  if (decision === "rejected") {
    const { data: prev } = await supabase.from("timecard_corrections").select("review_note").eq("id", correction.id).maybeSingle();
    const line = `Rejected by ${reviewerName} (${stageLabelFor}): ${reason}`;
    stagePayload.review_note = prev?.review_note ? `${prev.review_note}\n${line}` : line;
  }
  if (corrected?.checkIn !== undefined) stagePayload.corrected_check_in = corrected.checkIn || null;
  if (corrected?.checkOut !== undefined) stagePayload.corrected_check_out = corrected.checkOut || null;
  if (corrected?.mealStart !== undefined) stagePayload.corrected_meal_start = corrected.mealStart || null;
  if (corrected?.mealEnd !== undefined) stagePayload.corrected_meal_end = corrected.mealEnd || null;

  let { data, error } = await supabase
    .from("timecard_corrections")
    .update(stagePayload)
    .eq("id", correction.id)
    .select(noteColumnMissing ? SELECT_COLUMNS_NO_NOTE : SELECT_COLUMNS)
    .single();
  if (isStageNoteError(error)) {
    // 0376 not run yet — save the decision without the note column.
    stageNotesMissing = true;
    delete stagePayload[`${stage}_note`];
    delete stagePayload.accounting_signature_url;
    delete stagePayload.accounting_signature_name;
    delete stagePayload.accounting_signed_at;
    ({ data, error } = await supabase.from("timecard_corrections").update(stagePayload).eq("id", correction.id).select(noteColumnMissing ? SELECT_COLUMNS_NO_NOTE : SELECT_COLUMNS).single());
  }
  // Before migration 0334 there's no review_note column — save the decision without it.
  if (error && /review_note/.test(error.message)) {
    delete stagePayload.review_note;
    ({ data, error } = await supabase.from("timecard_corrections").update(stagePayload).eq("id", correction.id).select(SELECT_COLUMNS_NO_NOTE).single());
  }
  if (error) {
    console.error("reviewCorrectionStage error:", error.message);
    throw new Error(error.message);
  }
  const updated = mapRow(data);

  // Accounting approves with a click, not a signature — rebuild the Exception
  // Report PDF so its "7. Accounting Approval" section shows who and when.
  // Best-effort and in the background: the approval itself is already saved.
  if (stage === "accounting" && decision === "approved" && updated.exceptionType !== null && !accountingSigned) {
    void (async () => {
      const [{ regenerateCorrectionPdf }, { employeeInfoFor }] = await Promise.all([
        import("@/lib/timecardCorrectionPdf"),
        import("@/components/CorrectionSignModals"),
      ]);
      const profiles = await getCompanyUsers();
      const companyId = profiles.find((p) => p.id === updated.profileId)?.company_id;
      if (!companyId) return;
      const { pdfUrl } = await regenerateCorrectionPdf({ correction: updated, companyId, employeeInfo: employeeInfoFor(updated, profiles) });
      await updateCorrectionPdfUrl(updated.id, pdfUrl);
    })().catch((err) => console.error("Couldn't refresh the Exception Report PDF after Accounting approval:", err));
  }
  const stageLabel = stage === "manager" ? "your manager" : stage === "hr" ? "HR" : "Accounting";

  if (decision === "rejected") {
    await createNotification({
      recipientId: correction.profileId,
      senderId: reviewerId,
      senderName: reviewerName,
      body: `❌ Your time correction request for ${correction.workDate} was rejected by ${stageLabel}. Reason: ${reason}`,
      linkTo: "/m/dashboard/employee-self-service?tab=requests",
    }).catch((err) => console.error("Failed to notify correction rejection:", err));
    return;
  }

  if (updated.status === "approved") {
    // Final approval — merge the corrected punch into the real timecard
    // row. A corrected meal time overrides whatever's there, but if none
    // was given, preserve the existing meal_start/meal_end/notes rather
    // than clobbering them (a plain upsert would null them out since they
    // aren't part of every correction).
    // A blank corrected Check In/Out (e.g. someone still working who only
    // fixed their Check In) keeps the punch already on the timecard —
    // including a Check Out made after the request was sent.
    await applyCorrectionToTimecard(updated);
    await createNotification({
      recipientId: correction.profileId,
      senderId: reviewerId,
      senderName: reviewerName,
      body: `✅ Your time correction request for ${correction.workDate} was approved.`,
      linkTo: "/m/dashboard/employee-self-service?tab=requests",
    }).catch((err) => console.error("Failed to notify correction approval:", err));
    return;
  }

  // Exactly one of the three stages has approved so far (still "pending"
  // overall) — ping whoever holds the OTHER two stages that one more
  // approval (from any of them) finalizes it. Manager, HR, and Accounting
  // are symmetric under the 2-of-3 quorum, so this fires regardless of
  // which stage just acted, not just the manager.
  if (updated.status === "pending") {
    try {
      const roster = await getCompanyUsers();
      const requesterName = roster.find((p) => p.id === correction.profileId)?.display_name || "An employee";
      const recipients = roster.filter((p) => {
        if (p.id === reviewerId || !p.is_active) return false;
        const heldRoles = [p.role, ...(p.extra_roles ?? [])].map((r) => (r || "").toUpperCase());
        const isManager = correction.managerId ? p.id === correction.managerId : heldRoles.includes("MANAGER");
        const isHr = heldRoles.includes("HR") || heldRoles.includes("HR_MANAGER");
        const isFinance = heldRoles.includes("FINANCE") || heldRoles.includes("ACCOUNTING_MANAGER");
        if (stage === "manager") return isHr || isFinance;
        if (stage === "hr") return isManager || isFinance;
        return isManager || isHr; // stage === "accounting"
      });
      const stageDoneLabel = stage === "manager" ? "the manager" : stage === "hr" ? "HR" : "Accounting";
      await Promise.all(
        recipients.map((r) =>
          createNotification({
            recipientId: r.id,
            senderId: reviewerId,
            senderName: reviewerName,
            body: `⏱️ Time correction for ${requesterName} (${correction.workDate}) was approved by ${stageDoneLabel} — one more approval (Manager, HR, or Accounting) finalizes it.`,
            linkTo: "/m/dashboard/attendance-monitoring?tab=corrections",
          })
        )
      );
    } catch (err) {
      console.error("Failed to notify remaining stages of pending correction:", err);
    }
  }
}

/**
 * Accounting's sign popup for an exception-report correction — returns null
 * for a correction with no Exception Report (those just take the notes
 * popup). Cancelling throws RejectCancelledError (nothing saved). Renders
 * and uploads the PDF with the new signature before the approval is saved.
 */
async function signCorrectionAsAccounting(correctionId: string, reviewerName: string): Promise<{ url: string; pdfUrl: string; comments: string } | null> {
  const { data } = await selectWithNoteFallback((cols) => supabase.from("timecard_corrections").select(cols).eq("id", correctionId).maybeSingle());
  if (!data || data.exception_type == null) return null;
  const full = mapRow(data);
  const signed = await askAccountingSignature(`Signing approves this correction as the Accounting stage (${full.workDate}).`, reviewerName);
  if (!signed) throw new RejectCancelledError(APPROVE_CANCELLED_MESSAGE);
  const [{ buildCorrectionAccountingSignaturePdf }, { employeeInfoFor }] = await Promise.all([
    import("@/lib/timecardCorrectionPdf"),
    import("@/components/CorrectionSignModals"),
  ]);
  const profiles = await getCompanyUsers();
  const companyId = profiles.find((p) => p.id === full.profileId)?.company_id;
  if (!companyId) throw new Error("Couldn't find this employee's company — try again in a moment.");
  const { pdfUrl, accountingSignatureUrl } = await buildCorrectionAccountingSignaturePdf({
    correction: full,
    companyId,
    employeeInfo: employeeInfoFor(full, profiles),
    accountingName: reviewerName,
    accountingComments: signed.comments,
    accountingSignatureDataUrl: signed.dataUrl,
  });
  return { url: accountingSignatureUrl, pdfUrl, comments: signed.comments };
}

/**
 * Merge an approved correction's corrected punch into the real timecard row.
 * A corrected meal time overrides what's there; a blank corrected Check In /
 * Out keeps the punch already on the timecard (incl. one made after the
 * request was sent); notes are kept.
 */
export async function applyCorrectionToTimecard(
  c: Pick<TimecardCorrectionRow, "profileId" | "workDate" | "correctedCheckIn" | "correctedCheckOut" | "correctedMealStart" | "correctedMealEnd">
): Promise<void> {
  const { data: existing } = await supabase
    .from("timecard_entries")
    .select("check_in, check_out, meal_start, meal_end, notes")
    .eq("profile_id", c.profileId)
    .eq("work_date", c.workDate)
    .maybeSingle();
  const { error } = await supabase.from("timecard_entries").upsert(
    {
      profile_id: c.profileId,
      work_date: c.workDate,
      check_in: c.correctedCheckIn || existing?.check_in || null,
      check_out: c.correctedCheckOut || existing?.check_out || null,
      meal_start: c.correctedMealStart || existing?.meal_start || null,
      meal_end: c.correctedMealEnd || existing?.meal_end || null,
      notes: existing?.notes ?? null,
    },
    { onConflict: "profile_id,work_date" }
  );
  if (error) {
    console.error("applyCorrectionToTimecard error:", error.message);
    throw new Error(error.message);
  }
}

/**
 * Puts the actual punch times back on the timecard for a correction that had
 * been applied — only what the correction changed. A punch it didn't touch
 * keeps what's on the timecard now (e.g. a Time Out punched after the request
 * was sent, whose "original" was still blank then, is never erased).
 */
export async function restoreOriginalTimecard(
  c: Pick<
    TimecardCorrectionRow,
    | "profileId" | "workDate"
    | "originalCheckIn" | "originalCheckOut" | "originalMealStart" | "originalMealEnd"
    | "correctedCheckIn" | "correctedCheckOut" | "correctedMealStart" | "correctedMealEnd"
  >
): Promise<void> {
  const { data: existing } = await supabase
    .from("timecard_entries")
    .select("check_in, check_out, meal_start, meal_end, notes")
    .eq("profile_id", c.profileId)
    .eq("work_date", c.workDate)
    .maybeSingle();
  const mealWasCorrected = Boolean(c.correctedMealStart || c.correctedMealEnd);
  const { error } = await supabase.from("timecard_entries").upsert(
    {
      profile_id: c.profileId,
      work_date: c.workDate,
      check_in: c.correctedCheckIn ? c.originalCheckIn || null : existing?.check_in ?? null,
      check_out: c.correctedCheckOut ? c.originalCheckOut || null : existing?.check_out ?? null,
      meal_start: mealWasCorrected ? c.originalMealStart || null : existing?.meal_start ?? null,
      meal_end: mealWasCorrected ? c.originalMealEnd || null : existing?.meal_end ?? null,
      notes: existing?.notes ?? null,
    },
    { onConflict: "profile_id,work_date" }
  );
  if (error) {
    console.error("restoreOriginalTimecard error:", error.message);
    throw new Error(`Restoring the original timecard failed: ${error.message}`);
  }
}

/**
 * HR rejects a correction from Exception Reports — including one that was
 * already fully approved. Any single stage rejecting makes the overall
 * status "rejected" (DB trigger, migration 0270). If it HAD been approved,
 * reviewCorrectionStage's final-approval step already merged the corrected
 * punch into timecard_entries, so this puts the original times back; a meal
 * the correction didn't touch is left as it is.
 */
export async function rejectCorrectionAsHr(
  c: Pick<
    TimecardCorrectionRow,
    | "id" | "profileId" | "workDate" | "managerId" | "status"
    | "originalCheckIn" | "originalCheckOut" | "originalMealStart" | "originalMealEnd"
    | "correctedCheckIn" | "correctedCheckOut" | "correctedMealStart" | "correctedMealEnd"
  >,
  reviewerId: string,
  reviewerName: string,
  reason?: string
): Promise<void> {
  const wasApproved = c.status === "approved";
  await reviewCorrectionStage(c, "hr", "rejected", reviewerId, reviewerName, undefined, undefined, reason);
  if (!wasApproved) return;
  try {
    await restoreOriginalTimecard(c);
  } catch (err) {
    throw new Error(`Correction rejected, but ${err instanceof Error ? err.message.charAt(0).toLowerCase() + err.message.slice(1) : "restoring the original timecard failed"}`);
  }
}

/**
 * The paper form's "5. HR Department Use Only" sign-off. This function
 * itself only ever touches the hr_paperwork_* columns — it stays
 * independent of reviewCorrectionStage's hr_status quorum vote at the DB
 * level, since Accounting can still cast that quorum's second vote and
 * finalize the correction without an actual HR person ever touching the
 * paperwork. Callable independently of whether hrStatus/accountingStatus
 * have already resolved the correction — an HR person can catch up on the
 * paperwork after the fact.
 *
 * CorrectionHrSignModal.tsx (the only caller) additionally calls
 * reviewCorrectionStage(..., "hr", "approved") right after this, whenever
 * the action status is "Approved" and hrStatus is still "pending" — signing
 * as HR is the ONLY way to cast the HR quorum vote on an exception-report
 * row, since every plain one-click "Approve (HR)" button in the UI is
 * hidden for those rows precisely so it can't happen without a signature.
 * "Additional Review Required" never votes.
 */
export async function signCorrectionHrPaperwork(
  correctionId: string,
  reviewerId: string,
  reviewerName: string,
  signature: { url: string; name: string },
  hrReceivedDate: string,
  hrActionStatus: Exclude<HrPaperworkStatus, "pending">,
  pdfUrl: string,
  /** HR's note (migration 0376), shown under the HR status. */
  hrNote?: string
): Promise<void> {
  const nowIso = new Date().toISOString();
  const payload: Record<string, unknown> = {
    hr_paperwork_status: hrActionStatus,
    hr_signature_url: signature.url,
    hr_signature_name: signature.name,
    hr_signed_at: nowIso,
    hr_received_date: hrReceivedDate || null,
    hr_reviewer_name: reviewerName,
    pdf_url: pdfUrl,
  };
  if (hrNote?.trim() && !stageNotesMissing) payload.hr_note = hrNote.trim();
  let { error } = await supabase.from("timecard_corrections").update(payload).eq("id", correctionId);
  if (isStageNoteError(error)) {
    stageNotesMissing = true;
    delete payload.hr_note;
    ({ error } = await supabase.from("timecard_corrections").update(payload).eq("id", correctionId));
  }
  if (error) {
    console.error("signCorrectionHrPaperwork error:", error.message);
    throw new Error(error.message);
  }
}

/** Swaps in a freshly re-rendered PDF (see timecardCorrectionPdf.ts's regenerateCorrectionPdf) — no signature/status change, just the file. */
export async function updateCorrectionPdfUrl(correctionId: string, pdfUrl: string): Promise<void> {
  const { error } = await supabase.from("timecard_corrections").update({ pdf_url: pdfUrl }).eq("id", correctionId);
  if (error) {
    console.error("updateCorrectionPdfUrl error:", error.message);
    throw new Error(error.message);
  }
}


