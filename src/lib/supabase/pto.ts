/**
 * Supabase PTO requests service — Attendance Monitoring "PTO Management" tab
 * and Employee Self-Service "Manage Requests" tab.
 * Rows are keyed by profile_id (see migration 0027), company-scoped by RLS.
 *
 * PTO requests are staged: manager first (see migration 0036), then EITHER
 * HR or Accounting (Finance) gives the final approval — an OR gate, added by
 * migration 0057 (see canReviewPtoStage/reviewPtoStage below), mirroring
 * timecard-correction's manager+(HR or Accounting) pattern.
 * manager_status/hr_status/accounting_status are tracked separately; the
 * overall `status` column is derived from them by a DB trigger (a rejection
 * at any stage immediately denies the whole request).
 */

import { getCompanyHolidaysInRange } from "./companyHolidays";
import { requireRejectReason, requireApproveNote, RejectCancelledError, APPROVE_CANCELLED_MESSAGE } from "@/lib/rejectReason";
import { askAccountingSignature } from "@/lib/accountingSignature";
import { chainCanApprovePto, isRequesterDepartmentManager } from "@/lib/approvalDirectory";
import { supabase } from "./client";
import { createNotification } from "./notifications";
import { getCompanyUsers } from "./users";
import { uploadPtoRequestAttachment, deleteAttachmentByUrl } from "@/lib/firebase/storage";
import { localISODate, todayISO } from "@/lib/localDate";
import { paysAsTechnician } from "@/lib/roleLabels";

export type PtoType = "vacation" | "sick" | "personal" | "holiday" | "unpaid" | "bereavement";

/**
 * Absent List's HR Status values that are leave types (see HrCalendarTab,
 * which re-exports this). Lives here in src/lib, not in the component: a
 * src/lib file importing a VALUE from a component makes the server bundle's
 * "vendor" chunk depend on "app-components" (see vite.config.ts
 * manualChunks), a chunk cycle that crashes the Worker at startup
 * ("Cannot access 'cva' before initialization").
 */
export const HR_STATUS_TO_PTO_TYPE: Partial<Record<string, PtoType>> = {
  Vacation: "vacation",
  Sick: "sick",
  Personal: "personal",
  Holiday: "holiday",
  Unpaid: "unpaid",
  Bereavement: "bereavement",
};
export type PtoStatus = "pending" | "approved" | "denied" | "cancelled";
export type PtoStageStatus = "pending" | "approved" | "rejected";
export type PtoStage = "manager" | "hr" | "accounting";
export type PtoExceptionReportType = "missed_workday" | "late_early" | "missed_visit" | "other";
export type PtoHrPaperworkStatus = "pending" | "approved" | "additional_review_required";

/** Only Vacation is paid PTO (it draws on the PTO balance) and is credited to
 *  payroll. Sick, Personal, Unpaid, Holiday and Bereavement are unpaid time
 *  off, same as PtoBalanceSummary shows them — Personal used to count as paid
 *  here, crediting a Personal day as a full scheduled day of pay. */
export function isPaidPtoType(ptoType: PtoType): boolean {
  return ptoType === "vacation";
}

export const LEAVE_TYPE_NAME: Record<PtoType, string> = {
  vacation: "Vacation Leave",
  sick: "Sick Leave",
  personal: "Personal Leave",
  holiday: "Holiday",
  unpaid: "Unpaid Leave",
  bereavement: "Bereavement Leave",
};

/** What a no-punch day on approved leave shows instead of "Absent": "Sick Leave · Unpaid", "Vacation Leave · Paid". */
export function leaveDayLabel(ptoType: PtoType): string {
  return `${LEAVE_TYPE_NAME[ptoType] ?? "Leave"} · ${isPaidPtoType(ptoType) ? "Paid" : "Unpaid"}`;
}

/**
 * Employees need 1 year of tenure before they're eligible for PTO. Tenure is
 * measured from profiles.employee_info.hireDate if HR has set one, falling
 * back to the profile's created_at (same fallback ReportHRDaily.tsx uses)
 * since every profile has that regardless of whether hireDate was filled in.
 */
export function ptoEligibleDate(hireDate: string | null | undefined, createdAt: string | null | undefined): string | null {
  const base = (hireDate || createdAt || "").slice(0, 10);
  if (!base) return null;
  const d = new Date(base + "T00:00:00");
  if (Number.isNaN(d.getTime())) return null;
  d.setFullYear(d.getFullYear() + 1);
  return localISODate(d);
}

/** True once the employee has reached 1 year of tenure (see ptoEligibleDate). */
export function isEligibleForPto(hireDate: string | null | undefined, createdAt: string | null | undefined): boolean {
  const eligibleDate = ptoEligibleDate(hireDate, createdAt);
  if (!eligibleDate) return true;
  return todayISO() >= eligibleDate;
}

/**
 * Annual PTO allowance by tenure year. Tenure year 1 is the employee's first
 * PTO-eligible year (the year starting at their 1-year hire anniversary) and
 * grants 5 days; each following tenure year adds 1 (year 2 -> 6, year 3 -> 7,
 * ...), uncapped, per HR policy. `unpaid` PTO doesn't draw against this — it
 * exists for time off once the allowance is exhausted.
 */
export function ptoAllowanceForTenureYear(tenureYear: number): number {
  return tenureYear < 1 ? 0 : 4 + tenureYear;
}

/** How many whole years have elapsed from `from` to `to` (anniversary-based, not calendar-year). */
function fullYearsElapsed(from: Date, to: Date): number {
  let years = to.getFullYear() - from.getFullYear();
  const fromMonthDay = from.getMonth() * 100 + from.getDate();
  const toMonthDay = to.getMonth() * 100 + to.getDate();
  if (toMonthDay < fromMonthDay) years -= 1;
  return years;
}

export interface PtoYearWindow {
  tenureYear: number;
  start: string; // "YYYY-MM-DD", inclusive
  end: string; // "YYYY-MM-DD", exclusive — the next anniversary
  allowance: number;
}

/**
 * Which PTO tenure-year `onDate` falls in, anchored to the employee's hire
 * anniversary (not the calendar year) — so the allowance resets on their
 * anniversary each year, not every Jan 1. Returns null before the employee
 * is PTO-eligible (see isEligibleForPto).
 */
export function ptoYearWindow(
  hireDate: string | null | undefined,
  createdAt: string | null | undefined,
  onDate: string = todayISO()
): PtoYearWindow | null {
  const base = (hireDate || createdAt || "").slice(0, 10);
  if (!base) return null;
  const hire = new Date(base + "T00:00:00");
  const target = new Date(onDate + "T00:00:00");
  if (Number.isNaN(hire.getTime()) || Number.isNaN(target.getTime())) return null;

  const tenureYear = fullYearsElapsed(hire, target);
  if (tenureYear < 1) return null;

  const start = new Date(hire);
  start.setFullYear(hire.getFullYear() + tenureYear);
  const end = new Date(hire);
  end.setFullYear(hire.getFullYear() + tenureYear + 1);

  return {
    tenureYear,
    // Local calendar date, not toisostring() (utc) — that's the previous day for ph staff (utc+8) and the next day for us staff late in the evening.
    start: localISODate(start),
    end: localISODate(end),
    allowance: ptoAllowanceForTenureYear(tenureYear),
  };
}

/**
 * Requests that count against a PTO (vacation) year window — pending or
 * approved, dated inside the window. Only Vacation (paid PTO, isPaidPtoType)
 * draws on the allowance: Personal, Holiday, Bereavement and Unpaid are
 * unpaid time off, and Sick has its own Sick Leave allowance
 * (sickRequestsInYear below).
 */
export function ptoRequestsInYear<T extends Pick<PtoRequestRow, "ptoType" | "status" | "startDate" | "hoursRequested">>(
  requests: T[],
  window: Pick<PtoYearWindow, "start" | "end">
): T[] {
  return requests.filter(
    (r) =>
      isPaidPtoType(r.ptoType) &&
      r.status !== "denied" &&
      r.status !== "cancelled" &&
      r.startDate >= window.start &&
      r.startDate < window.end
  );
}

/**
 * Days APPROVED inside a PTO (vacation) year window — what comes off the
 * balance. A pending request isn't deducted until it's approved; it shows
 * next to the balance instead ("5 left (3 pending)", ptoDaysPending).
 */
export function ptoDaysUsed(
  requests: Pick<PtoRequestRow, "ptoType" | "status" | "startDate" | "hoursRequested">[],
  window: Pick<PtoYearWindow, "start" | "end">
): number {
  return ptoRequestsInYear(requests, window).filter((r) => r.status === "approved").reduce((sum, r) => sum + r.hoursRequested / 8, 0);
}

/** Days still PENDING inside a PTO (vacation) year window — not deducted yet. */
export function ptoDaysPending(
  requests: Pick<PtoRequestRow, "ptoType" | "status" | "startDate" | "hoursRequested">[],
  window: Pick<PtoYearWindow, "start" | "end">
): number {
  return ptoRequestsInYear(requests, window).filter((r) => r.status === "pending").reduce((sum, r) => sum + r.hoursRequested / 8, 0);
}

/**
 * Sick Leave is its own allowance, entirely separate from vacation PTO:
 * available from day 1 of employment (no 1-year wait), flat at 5 days every
 * tenure year (never increments like vacation does), and always unpaid (see
 * isPaidPtoType) — so it's tracked with its own window/allowance/usage
 * functions rather than folding into ptoYearWindow/ptoDaysUsed above.
 */
export const SICK_LEAVE_ANNUAL_ALLOWANCE = 5;

export interface SickYearWindow {
  /** 0 = the employee's first year, 1 = second year, etc. — unlike PtoYearWindow, year 0 is valid since Sick Leave has no eligibility wait. */
  tenureYear: number;
  start: string; // "YYYY-MM-DD", inclusive
  end: string; // "YYYY-MM-DD", exclusive — the next anniversary
  allowance: number;
}

/** Which Sick Leave tenure-year `onDate` falls in, anchored to the employee's hire anniversary. Unlike ptoYearWindow, this never returns null for tenure — only when there's no hire/created date to anchor to at all. */
export function sickYearWindow(
  hireDate: string | null | undefined,
  createdAt: string | null | undefined,
  onDate: string = todayISO()
): SickYearWindow | null {
  const base = (hireDate || createdAt || "").slice(0, 10);
  if (!base) return null;
  const hire = new Date(base + "T00:00:00");
  const target = new Date(onDate + "T00:00:00");
  if (Number.isNaN(hire.getTime()) || Number.isNaN(target.getTime())) return null;

  const tenureYear = Math.max(0, fullYearsElapsed(hire, target));
  const start = new Date(hire);
  start.setFullYear(hire.getFullYear() + tenureYear);
  const end = new Date(hire);
  end.setFullYear(hire.getFullYear() + tenureYear + 1);

  return {
    tenureYear,
    // Local calendar date, not toisostring() (utc) — that's the previous day for ph staff (utc+8) and the next day for us staff late in the evening.
    start: localISODate(start),
    end: localISODate(end),
    allowance: SICK_LEAVE_ANNUAL_ALLOWANCE,
  };
}

/** Sick Leave requests (pending or approved) dated inside a Sick Leave year window. */
export function sickRequestsInYear<T extends Pick<PtoRequestRow, "ptoType" | "status" | "startDate" | "hoursRequested">>(
  requests: T[],
  window: Pick<SickYearWindow, "start" | "end">
): T[] {
  return requests.filter(
    (r) =>
      r.ptoType === "sick" &&
      r.status !== "denied" &&
      r.status !== "cancelled" &&
      r.startDate >= window.start &&
      r.startDate < window.end
  );
}

/** Sick Leave days APPROVED inside a Sick Leave year window — pending ones aren't deducted until approved (sickDaysPending). */
export function sickDaysUsed(
  requests: Pick<PtoRequestRow, "ptoType" | "status" | "startDate" | "hoursRequested">[],
  window: Pick<SickYearWindow, "start" | "end">
): number {
  return sickRequestsInYear(requests, window).filter((r) => r.status === "approved").reduce((sum, r) => sum + r.hoursRequested / 8, 0);
}

/** Sick Leave days still PENDING inside a Sick Leave year window — not deducted yet. */
export function sickDaysPending(
  requests: Pick<PtoRequestRow, "ptoType" | "status" | "startDate" | "hoursRequested">[],
  window: Pick<SickYearWindow, "start" | "end">
): number {
  return sickRequestsInYear(requests, window).filter((r) => r.status === "pending").reduce((sum, r) => sum + r.hoursRequested / 8, 0);
}

export interface PtoRequestRow {
  id: string;
  profileId: string;
  ptoType: PtoType;
  startDate: string; // "YYYY-MM-DD"
  endDate: string;
  hoursRequested: number;
  reason: string;
  status: PtoStatus;
  requestedBy: string | null;
  managerId: string | null;
  managerStatus: PtoStageStatus;
  managerReviewedBy: string | null;
  managerReviewedAt: string | null;
  hrStatus: PtoStageStatus;
  hrReviewedBy: string | null;
  hrReviewedAt: string | null;
  accountingStatus: PtoStageStatus;
  accountingReviewedBy: string | null;
  accountingReviewedAt: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  createdAt: string;
  /** Firebase Storage download URL for a file backing up this request (e.g. a doctor's note for a sick day) — see uploadPtoAttachment. */
  attachmentPath: string | null;
  /** Who attached the current (or most recently removed) file, and when. See migration 0246. */
  attachmentAddedBy: string | null;
  attachmentAddedAt: string | null;
  /** Set when a previously-attached file was removed; kept even after
   *  attachmentPath goes back to null so "Removed by X" can still show. */
  attachmentRemovedBy: string | null;
  attachmentRemovedAt: string | null;
  // "Employee Attendance & Visit Exception Report" fields — Sick Leave and
  // Unpaid Leave only (migration 0306), folded directly into this same
  // request instead of a separate document type, same treatment migrations
  // 0304/0305 gave Time Correction / Ticket Time Dispute. See
  // ptoExceptionReportPdf.ts.
  exceptionType: PtoExceptionReportType | null;
  otherDescription: string;
  employeeSignatureUrl: string | null;
  employeeSignatureName: string | null;
  employeeSignedAt: string | null;
  managerComments: string;
  managerSignatureUrl: string | null;
  managerSignatureName: string | null;
  managerSignedAt: string | null;
  hrPaperworkStatus: PtoHrPaperworkStatus;
  hrSignatureUrl: string | null;
  hrSignatureName: string | null;
  hrSignedAt: string | null;
  hrReceivedDate: string | null;
  hrReviewerName: string | null;
  pdfUrl: string | null;
  /** Each stage's required note on its decision (migration 0376) — shown under that stage's status. */
  managerNote: string | null;
  hrNote: string | null;
  accountingNote: string | null;
  /** Accounting's signature on an exception-report approval (migration 0376). */
  accountingSignatureUrl: string | null;
  accountingSignatureName: string | null;
  accountingSignedAt: string | null;
}

const SELECT_COLUMNS =
  "id, profile_id, pto_type, start_date, end_date, hours_requested, reason, status, requested_by, manager_id, manager_status, manager_reviewed_by, manager_reviewed_at, hr_status, hr_reviewed_by, hr_reviewed_at, accounting_status, accounting_reviewed_by, accounting_reviewed_at, reviewed_by, reviewed_at, review_note, created_at, attachment_path, attachment_added_by, attachment_added_at, attachment_removed_by, attachment_removed_at, exception_type, other_description, employee_signature_url, employee_signature_name, employee_signed_at, manager_comments, manager_signature_url, manager_signature_name, manager_signed_at, hr_paperwork_status, hr_signature_url, hr_signature_name, hr_signed_at, hr_received_date, hr_reviewer_name, pdf_url";

// Falls back to this if attachment_added_by/etc. don't exist yet — i.e.
// 0246_attachment_added_removed_by.sql hasn't been run against this database.
// Stage notes (migration 0376) — dropped when that hasn't been run yet.
const SELECT_COLUMNS_WITH_NOTES = SELECT_COLUMNS + ", manager_note, hr_note, accounting_note, accounting_signature_url, accounting_signature_name, accounting_signed_at";

/** True when an error is about the 0376 note columns not existing yet. */
function isNoteColumnError(error: { code?: string; message?: string } | null): boolean {
  return !!error && /manager_note|hr_note|accounting_note|accounting_sign/.test(error.message ?? "");
}

const SELECT_COLUMNS_NO_ATTACHMENT_META =
  "id, profile_id, pto_type, start_date, end_date, hours_requested, reason, status, requested_by, manager_id, manager_status, manager_reviewed_by, manager_reviewed_at, hr_status, hr_reviewed_by, hr_reviewed_at, accounting_status, accounting_reviewed_by, accounting_reviewed_at, reviewed_by, reviewed_at, review_note, created_at, attachment_path";

// Falls back further to this if attachment_path doesn't exist either — i.e.
// 0240_pto_requests_attachment.sql hasn't been run against this database.
const SELECT_COLUMNS_NO_ATTACHMENT =
  "id, profile_id, pto_type, start_date, end_date, hours_requested, reason, status, requested_by, manager_id, manager_status, manager_reviewed_by, manager_reviewed_at, hr_status, hr_reviewed_by, hr_reviewed_at, accounting_status, accounting_reviewed_by, accounting_reviewed_at, reviewed_by, reviewed_at, review_note, created_at";

/** Postgres 42703 = "column ... does not exist" — a newer migration hasn't been applied yet. */
function isMissingColumnError(error: { code?: string } | null): boolean {
  return error?.code === "42703";
}

function mapRow(row: any): PtoRequestRow {
  return {
    id: row.id,
    profileId: row.profile_id,
    ptoType: row.pto_type,
    startDate: row.start_date,
    endDate: row.end_date,
    hoursRequested: Number(row.hours_requested) || 0,
    reason: row.reason ?? "",
    status: row.status,
    requestedBy: row.requested_by ?? null,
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
    reviewedBy: row.reviewed_by ?? null,
    reviewedAt: row.reviewed_at ?? null,
    reviewNote: row.review_note ?? null,
    createdAt: row.created_at,
    attachmentPath: row.attachment_path ?? null,
    attachmentAddedBy: row.attachment_added_by ?? null,
    attachmentAddedAt: row.attachment_added_at ?? null,
    attachmentRemovedBy: row.attachment_removed_by ?? null,
    attachmentRemovedAt: row.attachment_removed_at ?? null,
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
    managerNote: row.manager_note ?? (row.manager_comments || null),
    hrNote: row.hr_note ?? null,
    accountingNote: row.accounting_note ?? null,
    accountingSignatureUrl: row.accounting_signature_url ?? null,
    accountingSignatureName: row.accounting_signature_name ?? null,
    accountingSignedAt: row.accounting_signed_at ?? null,
  };
}

// Supabase caps an unbounded select at 1000 rows — a company's full PTO
// request history can exceed that. Page through in chunks of 1000.
const PAGE_SIZE = 1000;

/** All PTO requests for the caller's company (RLS-scoped), newest first. */
export async function getCompanyPtoRequests(opts: { pendingOnly?: boolean; ptoType?: PtoType; endOnOrAfter?: string } = {}): Promise<PtoRequestRow[]> {
  const all: PtoRequestRow[] = [];
  let select = SELECT_COLUMNS_WITH_NOTES;
  for (let from = 0; ; from += PAGE_SIZE) {
    const runQuery = (cols: string) => {
      let q = supabase.from("pto_requests").select(cols).not("profile_id", "is", null);
      // Home / badges only count what's waiting — no need for the whole history.
      if (opts.pendingOnly) q = q.eq("status", "pending");
      // Sick / days-off alerts only need sick requests that end inside the last year.
      if (opts.ptoType) q = q.eq("pto_type", opts.ptoType);
      if (opts.endOnOrAfter) q = q.gte("end_date", opts.endOnOrAfter);
      return q.order("created_at", { ascending: false }).range(from, from + PAGE_SIZE - 1);
    };
    let { data, error } = await runQuery(select);
    if (isMissingColumnError(error) && select === SELECT_COLUMNS_WITH_NOTES) {
      select = SELECT_COLUMNS;
      ({ data, error } = await runQuery(select));
    }
    if (isMissingColumnError(error) && select === SELECT_COLUMNS) {
      select = SELECT_COLUMNS_NO_ATTACHMENT_META;
      ({ data, error } = await runQuery(select));
    }
    if (isMissingColumnError(error) && select === SELECT_COLUMNS_NO_ATTACHMENT_META) {
      select = SELECT_COLUMNS_NO_ATTACHMENT;
      ({ data, error } = await runQuery(select));
    }
    if (error) {
      console.error("getCompanyPtoRequests error:", error.message);
      return [];
    }
    all.push(...(data ?? []).map(mapRow));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return all;
}

/**
 * Uploads a photo attachment for a PTO request (e.g. a doctor's note) and
 * records its URL — Firebase Storage (same as every other ad hoc file
 * upload in this app, see firebase/storage.ts's uploadPtoRequestAttachment),
 * not Supabase Storage. `attachment_path` stores the download URL directly,
 * so no separate "resolve a signed URL" step is needed to view it later.
 * `addedBy` (the uploader's profile id) is stamped as attachment_added_by,
 * and any prior removal record is cleared since this attachment supersedes it.
 */
export async function uploadPtoAttachment(requestId: string, companyId: string, file: File, addedBy?: string | null): Promise<void> {
  const url = await uploadPtoRequestAttachment(companyId, requestId, file);
  const { error } = await supabase
    .from("pto_requests")
    .update({
      attachment_path: url,
      attachment_added_by: addedBy ?? null,
      attachment_added_at: new Date().toISOString(),
      attachment_removed_by: null,
      attachment_removed_at: null,
    })
    .eq("id", requestId);
  if (error) throw new Error(error.message);
}

/**
 * Records an already-uploaded proof (uploadPtoRequestAttachment) on a request
 * — Sick / Unpaid Leave submissions upload the photo BEFORE creating the
 * request (so a failed upload never leaves a request without its required
 * proof), then stamp it here.
 */
export async function setPtoAttachmentUrl(requestId: string, url: string, addedBy?: string | null): Promise<void> {
  const { error } = await supabase
    .from("pto_requests")
    .update({
      attachment_path: url,
      attachment_added_by: addedBy ?? null,
      attachment_added_at: new Date().toISOString(),
      attachment_removed_by: null,
      attachment_removed_at: null,
    })
    .eq("id", requestId);
  if (error) throw new Error(error.message);
}

/**
 * Removes a PTO request's attachment — deletes the Firebase Storage file and
 * clears attachment_path. `removedBy` (the remover's profile id) is stamped
 * as attachment_removed_by so "Removed by X" can still show even with no
 * file left to view; attachment_added_by/at are left untouched as a record
 * of who originally attached it.
 */
export async function removePtoAttachment(requestId: string, attachmentUrl: string, removedBy?: string | null): Promise<void> {
  await deleteAttachmentByUrl(attachmentUrl).catch((err) => {
    // Storage delete failing (already gone, permission hiccup, etc.) shouldn't
    // block clearing the DB reference — an orphaned Storage object is a far
    // smaller problem than a "Remove" button that silently does nothing.
    console.warn("removePtoAttachment: Storage delete failed, clearing DB reference anyway:", err);
  });
  const { error } = await supabase
    .from("pto_requests")
    .update({ attachment_path: null, attachment_removed_by: removedBy ?? null, attachment_removed_at: new Date().toISOString() })
    .eq("id", requestId);
  if (error) throw new Error(error.message);
}

/**
 * Can `viewerProfileId` (with `viewerRole`) act on the given approval stage?
 * The manager stage is for the specific resolved manager (or anyone with
 * the generic MANAGER role as a stand-in if none was resolved) and is the
 * ONLY stage open while the request is fresh — HR and Accounting can't act
 * (or even see an actionable button) until the manager has approved first;
 * a request the manager hasn't touched yet must not be approvable/rejectable
 * by HR/Accounting just because they also happen to have access to this
 * screen. Once the manager approves, HR and Accounting can each
 * independently approve or reject (an OR gate — whichever acts first
 * decides it, mirroring canReviewCorrectionStage's timecard-correction
 * pattern). Being an ADMIN does NOT grant access to every stage — an admin
 * who happens to be someone's manager can still only act as manager, not
 * also as HR/Accounting. Both SUPERADMIN (a company's own top-tier admin)
 * and SUPERSUPERADMIN (the platform-level role) bypass this entirely — a
 * single approval from either is final, no separate manager+HR/Accounting
 * sign-off needed.
 */
export function canReviewPtoStage(
  request: Pick<PtoRequestRow, "managerId" | "managerStatus"> & { profileId?: string },
  stage: PtoStage,
  viewerProfileId: string | null,
  viewerRole: string | null | undefined,
  viewerExtraRoles?: string[] | null,
  /** The viewer's own display_name — only needed for the stale-snapshot
   *  fallback below; every existing caller that omits it just loses the
   *  fallback, not correctness for the common case. */
  viewerDisplayName?: string | null,
  /** The requester's CURRENT manager_name (profiles.manager_name), looked
   *  up fresh by the caller — NOT request.managerId, which is a one-time
   *  snapshot resolved at submission. See the fallback note below. */
  requesterCurrentManagerName?: string | null,
  /** The requester's manager's OWN manager_name — i.e. one level further up
   *  the chain, looked up fresh by the caller the same way as
   *  requesterCurrentManagerName. Lets that person (a senior manager, in
   *  practice) also act on the manager stage when the direct manager is
   *  unavailable, without granting approval rights to senior managers in
   *  general — only to whoever is specifically this requester's manager's
   *  own manager. */
  requesterManagersManagerName?: string | null
): boolean {
  // Held roles pile up: a secondary HR/FINANCE/MANAGER role grants that
  // stage's authority just as well as holding it as the primary role.
  const heldRoles = [viewerRole, ...(viewerExtraRoles ?? [])].map((r) => (r || "").toUpperCase()).filter(Boolean);
  const has = (r: string) => heldRoles.includes(r);
  if (has("SUPERADMIN") || has("SUPERSUPERADMIN")) return true;
  if (stage === "manager") {
    // The tech line (Tech Director > Tech Asst. Director > SBM > BM >
    // Technician) and the Parts line (Parts head > Parts Manager > Parts):
    // each approves only its own people — chainCanApprovePto; migration 0384
    // enforces the same rule in the database.
    const chain = chainCanApprovePto(viewerProfileId, request.profileId);
    if (chain !== null) return chain;
    if (request.managerId === viewerProfileId) return true;
    // request.managerId is resolved ONCE, at submission time, from
    // whatever the requester's manager_name matched back then. If their
    // manager assignment has since changed, that snapshot goes stale and
    // the request is otherwise stranded forever — nobody with real
    // authority over it today can act, since the snapshot still points at
    // whoever used to be their manager. Falling back to "is the viewer the
    // requester's manager RIGHT NOW" keeps a reassignment from silently
    // orphaning any request that was already pending when it happened.
    const currentManagerName = (requesterCurrentManagerName || "").trim().toLowerCase();
    const managersManagerName = (requesterManagersManagerName || "").trim().toLowerCase();
    const viewerName = (viewerDisplayName || "").trim().toLowerCase();
    if (currentManagerName && viewerName && currentManagerName === viewerName) return true;
    // The requester's manager's own manager (e.g. a senior manager one
    // level up) can also act — covers the direct manager being absent —
    // scoped to specifically THIS requester's chain, not senior managers
    // in general.
    if (managersManagerName && viewerName && managersManagerName === viewerName) return true;
    if (request.managerId) return false;
    // No manager on the request: a manager of the requester's own
    // department — not any manager company-wide. (HR + Accounting still
    // decide it between them if no such manager acts.)
    return isRequesterDepartmentManager(viewerProfileId, request.profileId) ?? has("MANAGER");
  }
  // HR and Accounting no longer wait for the manager — any 2 of the 3 stages
  // decide a leave request, in any order (migration 0335).
  if (stage === "hr") return has("HR") || has("HR_MANAGER");
  return has("FINANCE") || has("ACCOUNTING_MANAGER");
}

/**
 * Days a leave actually deducts: every date in the inclusive range EXCEPT
 * the employee's own scheduled rest days (profiles.off_days, JS getDay()
 * indices, 0=Sunday). A Friday–Tuesday leave for someone off Sat/Sun counts
 * 3 days; for someone off Sun/Mon it counts Fri, Sat, Tue = 3. Anyone with no
 * rest days on file is treated as off Saturday and Sunday. Can be 0 when the
 * whole range is rest days.
 */
export function workingDayCount(
  startDate: string,
  endDate: string,
  offDays?: number[] | null,
  /** Company holidays already paid for this employee ("YYYY-MM-DD", getPaidHolidayNamesFor) — PTO can't be filed for them, so they're not counted either. */
  holidays?: { has(date: string): boolean } | null,
): number {
  return leaveDaysIn(startDate, endDate, offDays, holidays).length;
}

const isoOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** The days in the range that count as leave: not a rest day, not a holiday already paid. */
function leaveDaysIn(startDate: string, endDate: string, offDays?: number[] | null, holidays?: { has(date: string): boolean } | null): string[] {
  const restDays = new Set(offDays && offDays.length > 0 ? offDays : [0, 6]);
  const start = new Date(startDate + "T00:00:00");
  const end = new Date(endDate + "T00:00:00");
  const days: string[] = [];
  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    const iso = isoOf(d);
    if (!restDays.has(d.getDay()) && !holidays?.has(iso)) days.push(iso);
  }
  return days;
}

/**
 * Filing-date rules for an employee filing their own leave (HR plotting time
 * off for someone is exempt):
 *  - PTO (Vacation/Personal) and Unpaid Leave can't start on a past date;
 *  - Sick Leave must be filed at least 1 day ahead (start tomorrow or later).
 * Returns the reason it's refused, or null when the start date is fine.
 */
export function leaveFilingDateError(ptoType: PtoType, startDate: string, today: string = todayISO()): string | null {
  if (!startDate) return null;
  if (ptoType === "sick") {
    const [y, m, d] = today.split("-").map(Number);
    const tomorrow = isoOf(new Date(y, m - 1, d + 1));
    return startDate < tomorrow
      ? `Sick Leave must be filed at least 1 day ahead — the earliest start date you can file for is ${new Date(tomorrow + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}.`
      : null;
  }
  if (ptoType === "vacation" || ptoType === "personal" || ptoType === "unpaid") {
    return startDate < today ? `${ptoType === "unpaid" ? "Unpaid Leave" : "PTO"} can't be filed for past dates — pick today or a later start date.` : null;
  }
  return null;
}

/** Earliest start date an employee can pick for this leave type (see leaveFilingDateError). */
export function earliestLeaveStart(ptoType: PtoType, today: string = todayISO()): string {
  if (ptoType !== "sick") return today;
  const [y, m, d] = today.split("-").map(Number);
  return isoOf(new Date(y, m - 1, d + 1));
}

/** Declared holidays (Holiday Calendar) in the range, date → name. */
export async function getHolidayNamesInRange(startDate: string, endDate: string): Promise<Map<string, string>> {
  return new Map((await getCompanyHolidaysInRange(startDate, endDate)).map((h) => [h.date, h.name]));
}

/**
 * Declared holidays in the range that are already PAID for this employee,
 * date → name. Only these can't take PTO (the day is paid anyway). Same
 * rule as payroll (holidayPay.ts paidHolidayDates): technician-tier roles
 * never get holiday pay; anyone else is paid when the holiday's Hourly /
 * Fixed Salary pay setting (Holiday Calendar) is on for their rate that
 * day. An unpaid holiday (No Work, No Pay — e.g. hourly staff) is a normal
 * leave day: they file PTO for it to be paid.
 */
export async function getPaidHolidayNamesFor(profileId: string, startDate: string, endDate: string): Promise<Map<string, string>> {
  const [holidays, profile, salary] = await Promise.all([
    getCompanyHolidaysInRange(startDate, endDate),
    supabase.from("profiles").select("role").eq("id", profileId).maybeSingle(),
    supabase.from("salary_entries").select("compensation_type, effective_date, created_at").eq("profile_id", profileId).lte("effective_date", endDate),
  ]);
  const paid = new Map<string, string>();
  if (holidays.length === 0 || paysAsTechnician((profile.data as { role?: string | null } | null)?.role)) return paid;
  // Newest first: the rate in effect on a date is the first one dated on or before it.
  const entries = ((salary.data ?? []) as { compensation_type: string; effective_date: string; created_at: string }[])
    .slice()
    .sort((a, b) => b.effective_date.localeCompare(a.effective_date) || b.created_at.localeCompare(a.created_at));
  for (const h of holidays) {
    const fixed = entries.find((e) => e.effective_date <= h.date)?.compensation_type === "fixed";
    if ((fixed ? h.fixedSalaryPaid : h.hourlyPaid) === true) paid.set(h.date, h.name);
  }
  return paid;
}

/**
 * Why a range has nothing to file leave for — "Dec 25 (Christmas Day) is a
 * paid company holiday…" when it's paid holidays (plus rest days), else the rest-day
 * message. Shared by the filing forms and createPtoRequest/updatePtoRequest.
 */
export function noLeaveDaysMessage(startDate: string, endDate: string, offDays: number[] | null | undefined, holidays: Map<string, string>): string {
  const restDays = new Set(offDays && offDays.length > 0 ? offDays : [0, 6]);
  const hit: string[] = [];
  for (const [date, name] of holidays) {
    if (date >= startDate && date <= endDate && !restDays.has(new Date(date + "T00:00:00").getDay())) {
      hit.push(`${new Date(date + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" })} (${name})`);
    }
  }
  return hit.length
    ? `${hit.join(", ")} ${hit.length === 1 ? "is a paid company holiday" : "are paid company holidays"} for this employee — it's already paid, so no PTO is needed.`
    : "Every day in that range is a scheduled rest day — there's nothing to file leave for.";
}

async function getProfileOffDays(profileId: string): Promise<number[] | null> {
  const { data, error } = await supabase.from("profiles").select("off_days").eq("id", profileId).maybeSingle();
  if (error) {
    console.error("getProfileOffDays error:", error.message);
    return null;
  }
  return (data?.off_days as number[] | null) ?? null;
}

async function leaveHoursFor(profileId: string, startDate: string, endDate: string): Promise<number> {
  const [offDays, holidays] = await Promise.all([getProfileOffDays(profileId), getPaidHolidayNamesFor(profileId, startDate, endDate)]);
  // Holidays already paid for this employee aren't leave days — a request that's only those (and rest days) is refused.
  // An unpaid holiday (No Work, No Pay) counts like any working day.
  const days = workingDayCount(startDate, endDate, offDays, holidays);
  if (days === 0) throw new Error(noLeaveDaysMessage(startDate, endDate, offDays, holidays));
  return days * 8;
}

/** Submit a new PTO request on behalf of an employee (profileId). */
/** Returns the created row (its `id` is what a caller needs right after, e.g. to attach a photo via uploadPtoAttachment) — callers that don't need it can just ignore the return value, as every existing caller already does. */
export async function createPtoRequest(input: {
  /**
   * Only Sick Leave / Unpaid Leave submissions (EmployeeSelfServicePage.tsx)
   * pre-generate this — same pre-generated-key pattern createTimecardCorrection
   * uses, so the signature/PDF storage paths can be keyed by the row's id
   * before the row exists. Every other caller leaves it out and gets the
   * DB-generated default.
   */
  id?: string;
  profileId: string;
  ptoType: PtoType;
  startDate: string;
  endDate: string;
  reason: string;
  requestedBy: string | null;
  managerId?: string | null;
  /**
   * Skip the manager/HR/Accounting staged approval flow entirely — every
   * stage is inserted already approved, credited to this reviewer id. For
   * HR plotting time off directly (e.g. HrCalendarTab.tsx's "create" dialog)
   * rather than an employee submitting their own request: HR made the call
   * themselves, so there's nothing left for manager/HR/Accounting to sign
   * off on. sync_pto_overall_status (0036/0101) derives the overall
   * `status` from these three columns on insert, so setting all three here
   * is enough — no separate reviewPtoStage calls needed.
   */
  autoApprovedBy?: string | null;
  // Exception Report fields — Sick Leave / Unpaid Leave only (migration 0306).
  exceptionType?: PtoExceptionReportType;
  otherDescription?: string;
  employeeSignatureUrl?: string;
  employeeSignatureName?: string;
  pdfUrl?: string;
}): Promise<PtoRequestRow> {
  // An employee filing their own leave — HR plotting it for someone (autoApprovedBy / another requester) is exempt.
  if (!input.autoApprovedBy && input.requestedBy === input.profileId) {
    const dateError = leaveFilingDateError(input.ptoType, input.startDate);
    if (dateError) throw new Error(dateError);
  }
  const hoursRequested = await leaveHoursFor(input.profileId, input.startDate, input.endDate);
  const insertPayload: Record<string, unknown> = {
    ...(input.id ? { id: input.id } : {}),
    profile_id: input.profileId,
    pto_type: input.ptoType,
    start_date: input.startDate,
    end_date: input.endDate,
    hours_requested: hoursRequested,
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
  };
  if (input.autoApprovedBy) {
    const nowIso = new Date().toISOString();
    Object.assign(insertPayload, {
      manager_status: "approved",
      manager_reviewed_by: input.autoApprovedBy,
      manager_reviewed_at: nowIso,
      hr_status: "approved",
      hr_reviewed_by: input.autoApprovedBy,
      hr_reviewed_at: nowIso,
      accounting_status: "approved",
      accounting_reviewed_by: input.autoApprovedBy,
      accounting_reviewed_at: nowIso,
      reviewed_by: input.autoApprovedBy,
      reviewed_at: nowIso,
      review_note: "Auto-approved — set directly by HR.",
    });
  }
  let { data, error } = await supabase.from("pto_requests").insert(insertPayload).select(SELECT_COLUMNS).single();
  if (isMissingColumnError(error)) {
    ({ data, error } = await supabase.from("pto_requests").insert(insertPayload).select(SELECT_COLUMNS_NO_ATTACHMENT).single());
  }
  if (error) {
    console.error("createPtoRequest error:", error.message);
    throw new Error(error.message);
  }
  return mapRow(data);
}

/**
 * Direct HR edit of an existing request's core fields (type/dates/reason) —
 * e.g. from the Calendar tab's click-to-edit. Recomputes hoursRequested from
 * the (possibly changed) date range, same as createPtoRequest. Leaves
 * status/review fields untouched — use updatePtoRequestStatus/reviewPtoStage
 * for those.
 */
export async function updatePtoRequest(
  id: string,
  input: { ptoType: PtoType; startDate: string; endDate: string; reason: string }
): Promise<void> {
  const { data: existing, error: lookupError } = await supabase.from("pto_requests").select("profile_id").eq("id", id).single();
  if (lookupError) {
    console.error("updatePtoRequest lookup error:", lookupError.message);
    throw new Error(lookupError.message);
  }
  const hoursRequested = await leaveHoursFor(existing.profile_id, input.startDate, input.endDate);
  const { error } = await supabase
    .from("pto_requests")
    .update({
      pto_type: input.ptoType,
      start_date: input.startDate,
      end_date: input.endDate,
      hours_requested: hoursRequested,
      reason: input.reason || null,
    })
    .eq("id", id);
  if (error) {
    console.error("updatePtoRequest error:", error.message);
    throw new Error(error.message);
  }
}

/** Cancel a still-pending PTO request (the employee withdrawing their own request). */
export async function updatePtoRequestStatus(
  id: string,
  status: PtoStatus,
  reviewedBy: string | null,
  reviewNote?: string
): Promise<void> {
  const { error } = await supabase
    .from("pto_requests")
    .update({
      status,
      reviewed_by: reviewedBy,
      reviewed_at: new Date().toISOString(),
      review_note: reviewNote || null,
    })
    .eq("id", id);
  if (error) {
    console.error("updatePtoRequestStatus error:", error.message);
    throw new Error(error.message);
  }
}

/**
 * Record a manager/HR/Accounting decision on one stage of a PTO request, and
 * notify whoever needs to know next: the employee if this stage rejected it
 * or was the final approval, otherwise HR+Accounting once the manager has
 * approved (so the OR-gate second stage doesn't stall on nobody knowing
 * it's their turn).
 */
export async function reviewPtoStage(
  request: Pick<PtoRequestRow, "id" | "profileId" | "managerId" | "startDate" | "endDate">,
  stage: PtoStage,
  decision: "approved" | "rejected",
  reviewerId: string,
  reviewerName: string,
  /**
   * Only meaningful when stage === "manager" && decision === "approved" —
   * the Exception Report's Manager/SBM signature, captured the instant the
   * manager clicks Approve (mirrors reviewCorrectionStage's identical
   * param for Time Correction, migration 0304). `pdfUrl` is the already-
   * rendered-and-uploaded PDF with this signature stamped on.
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
  const stepLabel = stage === "manager" ? "Manager" : stage === "hr" ? "HR" : "Accounting";
  const reason = decision === "rejected" ? await requireRejectReason(stageNote, `Reject this leave request (${stepLabel})`) : "";
  // Accounting approving an exception-report request signs like the
  // Manager does — comments + signature stamped in the PDF (migration 0376).
  const accountingSigned = stage === "accounting" && decision === "approved" && !signature ? await signPtoAsAccounting(request.id, reviewerName) : null;
  const note =
    decision === "rejected"
      ? reason
      : accountingSigned
        ? accountingSigned.comments
        : await requireApproveNote(stageNote || signature?.comments, `Approve this leave request (${stepLabel}) — notes`);
  const payload: Record<string, unknown> =
    stage === "manager"
      ? { manager_status: decision, manager_reviewed_by: reviewerId, manager_reviewed_at: nowIso }
      : stage === "hr"
        ? { hr_status: decision, hr_reviewed_by: reviewerId, hr_reviewed_at: nowIso }
        : { accounting_status: decision, accounting_reviewed_by: reviewerId, accounting_reviewed_at: nowIso };
  payload[`${stage}_note`] = note;
  if (accountingSigned) {
    payload.accounting_signature_url = accountingSigned.url;
    payload.accounting_signature_name = reviewerName;
    payload.accounting_signed_at = nowIso;
    payload.pdf_url = accountingSigned.pdfUrl;
  }

  if (stage === "manager" && decision === "approved" && signature) {
    payload.manager_signature_url = signature.url;
    payload.manager_signature_name = signature.name;
    payload.manager_signed_at = nowIso;
    payload.manager_comments = signature.comments || null;
    payload.pdf_url = signature.pdfUrl;
  }

  if (decision === "rejected") {
    // pto_requests.review_note — shown to the employee in Self-Service → My Requests.
    const { data: prev } = await supabase.from("pto_requests").select("review_note").eq("id", request.id).maybeSingle();
    const line = `Rejected by ${reviewerName} (${stepLabel}): ${reason}`;
    payload.review_note = prev?.review_note ? `${prev.review_note}
${line}` : line;
  }

  let { data, error } = await supabase
    .from("pto_requests")
    .update(payload)
    .eq("id", request.id)
    .select(SELECT_COLUMNS)
    .single();
  if (isNoteColumnError(error)) {
    // 0376 not run yet — save the decision without the note column.
    delete payload[`${stage}_note`];
    delete payload.accounting_signature_url;
    delete payload.accounting_signature_name;
    delete payload.accounting_signed_at;
    ({ data, error } = await supabase.from("pto_requests").update(payload).eq("id", request.id).select(SELECT_COLUMNS).single());
  }
  if (isMissingColumnError(error)) {
    // attachment_path (0240) not applied yet — the update itself never
    // referenced it, only the RETURNING select did.
    ({ data, error } = await supabase.from("pto_requests").update(payload).eq("id", request.id).select(SELECT_COLUMNS_NO_ATTACHMENT).single());
  }
  if (error) {
    console.error("reviewPtoStage error:", error.message);
    throw new Error(error.message);
  }
  const updated = mapRow(data);

  // Accounting approves with a click, not a signature — rebuild the Exception
  // Report PDF so its "7. Accounting Approval" section shows who and when.
  if (stage === "accounting" && decision === "approved" && updated.exceptionType !== null && !accountingSigned) {
    void (async () => {
      const [{ regeneratePtoExceptionReportPdf }, { employeeInfoForPto }, { getCompanyUsers }] = await Promise.all([
        import("@/lib/ptoExceptionReportPdf"),
        import("@/components/PtoSignModals"),
        import("./users"),
      ]);
      const profiles = await getCompanyUsers();
      const companyId = profiles.find((p) => p.id === updated.profileId)?.company_id;
      if (!companyId) return;
      const { pdfUrl } = await regeneratePtoExceptionReportPdf({ request: updated, companyId, employeeInfo: employeeInfoForPto(updated, profiles) });
      await updatePtoPdfUrl(updated.id, pdfUrl);
    })().catch((err) => console.error("Couldn't refresh the Exception Report PDF after Accounting approval:", err));
  }

  const dateRange = `${request.startDate} to ${request.endDate}`;
  const stageLabel = stage === "manager" ? "your manager" : stage === "hr" ? "HR" : "Accounting";

  if (decision === "rejected") {
    await createNotification({
      recipientId: request.profileId,
      senderId: reviewerId,
      senderName: reviewerName,
      body: `❌ Your PTO request (${dateRange}) was rejected by ${stageLabel}. Reason: ${reason}`,
      linkTo: "/m/dashboard/employee-self-service?tab=requests",
    }).catch((err) => console.error("Failed to notify PTO rejection:", err));
    return;
  }

  if (updated.status === "approved") {
    await createNotification({
      recipientId: request.profileId,
      senderId: reviewerId,
      senderName: reviewerName,
      body: `✅ Your PTO request (${dateRange}) has been fully approved!`,
      linkTo: "/m/dashboard/employee-self-service?tab=requests",
    }).catch((err) => console.error("Failed to notify PTO approval:", err));
    return;
  }

  // Manager-only approval so far — ping HR and Accounting that it's their turn.
  if (stage === "manager") {
    try {
      const roster = await getCompanyUsers();
      const requesterName = roster.find((p) => p.id === request.profileId)?.display_name || "An employee";
      // Held roles pile up here too, same as canReviewPtoStage — someone
      // with HR/FINANCE only as a secondary role can still approve this
      // stage, so they need to be notified just as reliably as a primary
      // holder, not silently skipped.
      const recipients = roster.filter((p) => {
        if (p.id === reviewerId || !p.is_active) return false;
        const heldRoles = [p.role, ...(p.extra_roles ?? [])].map((r) => (r || "").toUpperCase());
        return heldRoles.includes("HR") || heldRoles.includes("HR_MANAGER") || heldRoles.includes("FINANCE") || heldRoles.includes("ACCOUNTING_MANAGER");
      });
      await Promise.all(
        recipients.map((r) =>
          createNotification({
            recipientId: r.id,
            senderId: reviewerId,
            senderName: reviewerName,
            body: `🗓️ PTO request from ${requesterName} (${dateRange}) was approved by the manager — awaiting HR or Accounting review.`,
            linkTo: "/m/dashboard/attendance-monitoring?tab=pto-management",
          })
        )
      );
    } catch (err) {
      console.error("Failed to notify HR/Accounting of pending PTO request:", err);
    }
  }
}

/**
 * Accounting's sign popup for an exception-report (Sick / Unpaid) request —
 * returns null for a request with no Exception Report (those just take the
 * notes popup). Cancelling throws RejectCancelledError (nothing saved).
 * Renders and uploads the PDF with the new signature before the approval
 * is saved.
 */
async function signPtoAsAccounting(requestId: string, reviewerName: string): Promise<{ url: string; pdfUrl: string; comments: string } | null> {
  let { data, error } = await supabase.from("pto_requests").select(SELECT_COLUMNS_WITH_NOTES).eq("id", requestId).maybeSingle();
  if (isMissingColumnError(error)) ({ data, error } = await supabase.from("pto_requests").select(SELECT_COLUMNS).eq("id", requestId).maybeSingle());
  if (error || !data || (data as any).exception_type == null) return null;
  const full = mapRow(data);
  const signed = await askAccountingSignature(`Signing approves this leave request as the Accounting stage (${full.startDate} to ${full.endDate}).`, reviewerName);
  if (!signed) throw new RejectCancelledError(APPROVE_CANCELLED_MESSAGE);
  const [{ buildPtoAccountingSignaturePdf }, { employeeInfoForPto }] = await Promise.all([
    import("@/lib/ptoExceptionReportPdf"),
    import("@/components/PtoSignModals"),
  ]);
  const profiles = await getCompanyUsers();
  const companyId = profiles.find((p) => p.id === full.profileId)?.company_id;
  if (!companyId) throw new Error("Couldn't find this employee's company — try again in a moment.");
  const { pdfUrl, accountingSignatureUrl } = await buildPtoAccountingSignaturePdf({
    request: full,
    companyId,
    employeeInfo: employeeInfoForPto(full, profiles),
    accountingName: reviewerName,
    accountingComments: signed.comments,
    accountingSignatureDataUrl: signed.dataUrl,
  });
  return { url: accountingSignatureUrl, pdfUrl, comments: signed.comments };
}

/**
 * The paper form's "5. HR Department Use Only" sign-off. This function
 * itself only ever touches the hr_paperwork_* columns — it stays
 * independent of hrStatus/accountingStatus (the manager-then-HR-OR-
 * Accounting quorum) at the DB level, same reasoning as
 * signCorrectionHrPaperwork/signTicketDisputeHrPaperwork.
 *
 * PtoHrSignModal.tsx (the only caller) additionally calls
 * reviewPtoStage(..., "hr", "approved") right after this, whenever the
 * action status is "Approved" and hrStatus is still "pending" — signing as
 * HR is the ONLY way to cast the HR quorum vote on an exception-report row,
 * since every plain one-click "Approve (HR)" button in the UI is hidden for
 * those rows precisely so it can't happen without a signature.
 * "Additional Review Required" never votes.
 */
export async function signPtoHrPaperwork(
  id: string,
  reviewerName: string,
  signature: { url: string; name: string },
  hrReceivedDate: string,
  hrActionStatus: Exclude<PtoHrPaperworkStatus, "pending">,
  pdfUrl: string,
  /** HR's note (migration 0376), shown under the HR status. */
  hrNote?: string
): Promise<void> {
  const payload: Record<string, unknown> = {
    hr_paperwork_status: hrActionStatus,
    hr_signature_url: signature.url,
    hr_signature_name: signature.name,
    hr_signed_at: new Date().toISOString(),
    hr_received_date: hrReceivedDate || null,
    hr_reviewer_name: reviewerName,
    pdf_url: pdfUrl,
  };
  if (hrNote?.trim()) payload.hr_note = hrNote.trim();
  let { error } = await supabase.from("pto_requests").update(payload).eq("id", id);
  if (isNoteColumnError(error)) {
    delete payload.hr_note;
    ({ error } = await supabase.from("pto_requests").update(payload).eq("id", id));
  }
  if (error) {
    console.error("signPtoHrPaperwork error:", error.message);
    throw new Error(error.message);
  }
}

/** Swaps in a freshly re-rendered PDF — no signature/status change, just the file (see ptoExceptionReportPdf.ts's regeneratePtoExceptionReportPdf). */
export async function updatePtoPdfUrl(id: string, pdfUrl: string): Promise<void> {
  const { error } = await supabase.from("pto_requests").update({ pdf_url: pdfUrl }).eq("id", id);
  if (error) {
    console.error("updatePtoPdfUrl error:", error.message);
    throw new Error(error.message);
  }
}
