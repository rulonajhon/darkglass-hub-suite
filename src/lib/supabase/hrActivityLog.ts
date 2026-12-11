import { supabase } from "./client";
import { isHiringEmailKind, type HiringEmailKind } from "@/lib/hiringEmails";

/** Human-readable label for each action code — new codes just show as-is (title-cased) if not listed here, so logging a new action never needs a UI change to be readable. */
export const ACTIVITY_ACTION_LABELS: Record<string, string> = {
  account_created: "Created account",
  candidate_added: "Added candidate",
  candidate_status_changed: "Changed candidate status",
  candidate_attempt_logged: "Logged call/text attempt",
  candidate_deleted: "Deleted candidate",
  candidate_cv_forwarded: "Forwarded CV",
  candidate_cv_added: "Added CV",
  candidate_email_sent: "Emailed candidate",
  hiring_gmail_disconnected: "Disconnected a Hiring Gmail",
  hiring_gmail_shared: "Shared a Hiring Gmail with HR",
  hiring_gmail_unshared: "Stopped sharing a Hiring Gmail",
  hiring_signature_added: "Added an email signature",
  hiring_signature_removed: "Removed an email signature",
  hiring_signature_shared: "Shared an email signature with HR",
  hiring_signature_unshared: "Stopped sharing an email signature",
  staffing_target_updated: "Updated Staff Needed",
  onboarding_document_added: "Filed onboarding document",
  onboarding_document_deleted: "Removed onboarding document",
  employee_status_changed: "Changed employee status",
  employee_start_date_changed: "Changed start date",
  employee_branch_changed: "Changed branch",
  employee_phone_changed: "Changed phone number",
  employee_address_changed: "Changed address",
  employee_email_changed: "Changed login email",
  warning_note_reviewed: "Reviewed warning/mistake",
  warning_note_retracted: "Retracted warning/mistake",
  coe_sent: "Sent Certificate of Employment",
  form_sent_again_inconsistency: "Sent a form again (didn't match their other forms)",
  signed_form_edited: "Corrected a signed form (Form Inconsistencies)",
  warning_form_sent: "Sent Employee Warning Form",
  warning_form_signed: "Signed Employee Warning Form",
  nda_form_sent: "Sent Non-Disclosure Agreement",
  nda_form_signed: "Signed Non-Disclosure Agreement",
  warning_form_confirmed: "Confirmed Employee Warning Form",
  warning_form_reverted: "Reverted Employee Warning Form",
  warning_form_cancelled: "Cancelled Employee Warning Form",
  warning_form_deleted: "Deleted Employee Warning Form",
  warning_form_reassigned: "Sent Warning Form to next recipient",
  i9_form_sent: "Sent Form I-9 (Section 1)",
  i9_section1_signed: "Signed Form I-9 Section 1",
  i9_section2_completed: "Completed Form I-9 Section 2",
  w4r_form_sent: "Sent Form W-4R",
  w4r_form_signed: "Signed Form W-4R",
  wage_ack_sent: "Sent Acknowledgment of Wage",
  wage_ack_signed: "Signed Acknowledgment of Wage",
  wage_ack_employer_signed: "Completed Acknowledgment of Wage (employer signature)",
  master_w2_agreement_sent: "Sent Master W-2 Technician Agreement",
  master_w2_agreement_signed: "Signed Master W-2 Technician Agreement",
  master_w2_agreement_employer_signed: "Completed Master W-2 Technician Agreement (employer signature)",
  master_w2_office_agreement_sent: "Sent Master W-2 Office Agreement",
  master_w2_office_agreement_signed: "Signed Master W-2 Office Agreement",
  master_w2_office_agreement_employer_signed: "Completed Master W-2 Office Agreement (employer signature)",
  master_ph_contractor_agreement_sent: "Sent Master PH Contractor Agreement",
  master_ph_contractor_agreement_signed: "Signed Master PH Contractor Agreement",
  master_ph_contractor_agreement_employer_signed: "Completed Master PH Contractor Agreement (employer signature)",
  master_mx_contractor_agreement_sent: "Sent Master Mexico Contractor Agreement",
  master_mx_contractor_agreement_signed: "Signed Master Mexico Contractor Agreement",
  master_mx_contractor_agreement_employer_signed: "Completed Master Mexico Contractor Agreement (employer signature)",
  master_us_contractor_agreement_sent: "Sent Master US Contractor Agreement",
  master_us_contractor_agreement_signed: "Signed Master US Contractor Agreement",
  master_us_contractor_agreement_employer_signed: "Completed Master US Contractor Agreement (employer signature)",
  master_w2_executive_agreement_sent: "Sent W-2 Executive Exempt Management Agreement",
  master_w2_executive_agreement_signed: "Signed W-2 Executive Exempt Management Agreement",
  master_w2_executive_agreement_employer_signed: "Completed W-2 Executive Exempt Management Agreement (employer signature)",
  performance_bonus_policy_sent: "Sent Performance Bonus Policy & Acknowledgment Form",
  performance_bonus_policy_signed: "Signed Performance Bonus Policy & Acknowledgment Form",
  confidentiality_noncompete_agreement_sent: "Sent Master Confidentiality & Non-Compete Agreement",
  confidentiality_noncompete_agreement_signed: "Signed Master Confidentiality & Non-Compete Agreement",
  confidentiality_noncompete_agreement_employer_signed: "Completed Master Confidentiality & Non-Compete Agreement (employer signature)",
  ph_anti_cloning_agreement_sent: "Sent Master PH Independent Contractor & Anti-Cloning Agreement",
  ph_anti_cloning_agreement_signed: "Signed Master PH Independent Contractor & Anti-Cloning Agreement",
  ph_anti_cloning_agreement_employer_signed: "Completed Master PH Independent Contractor & Anti-Cloning Agreement (employer signature)",
  car_iq_agreement_sent: "Sent Car IQ Technician Agreement",
  car_iq_agreement_signed: "Signed Car IQ Technician Agreement",
  vehicle_agreement_sent: "Sent Company Vehicle Use Agreement",
  vehicle_agreement_signed: "Signed Company Vehicle Use Agreement",
  employee_confidentiality_sent: "Sent Employee Confidentiality Agreement",
  employee_confidentiality_signed: "Signed Employee Confidentiality Agreement",
  substance_screening_sent: "Sent Substance Screening & Conduct Agreement",
  substance_screening_signed: "Signed Substance Screening & Conduct Agreement",
  meal_rest_break_sent: "Sent Meal & Rest Break Acknowledgment",
  meal_rest_break_signed: "Signed Meal & Rest Break Acknowledgment",
  meal_rest_break_employer_signed: "Completed Meal & Rest Break Acknowledgment (employer signature)",
  pto_ack_sent: "Sent PTO & Sick Leave Policy Acknowledgment",
  pto_ack_signed: "Signed PTO & Sick Leave Policy Acknowledgment",
  parts_responsibility_sent: "Sent Parts Responsibility & Floor Protection Acknowledgment",
  parts_responsibility_signed: "Signed Parts Responsibility & Floor Protection Acknowledgment",
  parts_responsibility_manager_signed: "Completed Parts Responsibility & Floor Protection Acknowledgment (manager signature)",
  mileage_fuel_sent: "Sent Mileage & Fuel Policy Agreement",
  mileage_fuel_signed: "Signed Mileage & Fuel Policy Agreement",
  mileage_fuel_employer_signed: "Completed Mileage & Fuel Policy Agreement (employer signature)",
  location_consent_sent: "Sent Location Sharing Consent Agreement",
  location_consent_signed: "Signed Location Sharing Consent Agreement",
  location_consent_employer_signed: "Completed Location Sharing Consent Agreement (employer signature)",
  damage_sent: "Sent Damage, Part Loss, and Tool Penalty Commission Deduction Agreement",
  damage_signed: "Signed Damage, Part Loss, and Tool Penalty Commission Deduction Agreement",
  damage_employer_signed: "Completed Damage, Part Loss, and Tool Penalty Commission Deduction Agreement (employer signature)",
  contractor_data_sent: "Sent Employee Data form",
  contractor_data_signed: "Submitted Employee Data form",
  contractor_data_us_sent: "Sent Contractor Data (US) form",
  contractor_data_us_signed: "Submitted Contractor Data (US) form",
  vehicle_use_agreement_sent: "Sent Vehicle Use Agreement form",
  vehicle_use_agreement_signed: "Submitted Vehicle Use Agreement form",
  contractor_addendum_sent: "Sent Master Independent Contractor Subcontractor Agreement Addendum",
  contractor_addendum_signed: "Signed Master Independent Contractor Subcontractor Agreement Addendum",
  contractor_addendum_finalized: "Finalized Master Independent Contractor Subcontractor Agreement Addendum",
  direct_deposit_sent: "Sent Direct Deposit Authorization form",
  direct_deposit_signed: "Submitted Direct Deposit Authorization form",
  direct_deposit_filed_by_hr: "Filed Direct Deposit Authorization on behalf of employee",
  jotform_submission_deleted: "Deleted Jotform submission",
  jotform_submission_restored: "Restored Jotform submission",
  part_receive_marked_received: "Marked part received",
  part_receive_unmarked_received: "Unmarked part received",
  part_receive_qty_changed: "Changed quantity received",
  part_receive_date_changed: "Changed receive date",
  part_receive_invoice_changed: "Changed invoice #",
  part_receive_note_changed: "Changed parts note",
  part_receive_status_changed: "Changed part status",
  compensation_update_sent: "Sent Promotion Paper and Wage Increase",
  compensation_update_signed: "Signed Promotion Paper and Wage Increase",
  part_daily_pickup_marked_picked_up: "Marked picked up",
  part_daily_pickup_unmarked_picked_up: "Unmarked picked up",
  part_daily_collection_marked_collected: "Marked collected",
  time_correction_exempted: "Exempted time correction from the monthly limit",
  time_correction_exemption_removed: "Removed time correction exemption",
  part_daily_collection_unmarked_collected: "Unmarked collected",
  technician_frozen: "Froze account",
  technician_unfrozen: "Unfroze account",
  trainee_access_granted: "Granted trainee full access",
  trainee_access_revoked: "Revoked trainee full access",
  attendance_hr_status_changed: "Changed HR Status",
  attendance_note_changed: "Changed note",
  attendance_attachment_added: "Added attachment",
  attendance_attachment_removed: "Removed attachment",
  ebay_order_added: "Added eBay order",
  ebay_order_status_changed: "Changed order status",
  ebay_order_deleted: "Deleted eBay order",
  ebay_listing_added: "Added eBay listing",
  ebay_listing_status_changed: "Changed listing status",
  ebay_listing_deleted: "Deleted eBay listing",
  ebay_branch_assigned: "Changed branch assignment",
  ebay_branch_daily_status_changed: "Changed a day's Listings status",
  ebay_order_edited: "Edited order",
  ebay_listing_edited: "Edited listing",
  branch_commission_value_changed: "Changed Branch Commission value",
  branch_commission_period_labeled: "Named commission period",
};

export function activityActionLabel(action: string): string {
  return ACTIVITY_ACTION_LABELS[action] ?? action.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
}

export interface HrActivityLogEntry {
  id: string;
  actorId: string | null;
  actorName: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  targetLabel: string | null;
  details: Record<string, any>;
  createdAt: string;
}

const SELECT =
  "id, actor_id, action, target_type, target_id, target_label, details, created_at, actor:actor_id (display_name, username)";

function mapRow(r: any): HrActivityLogEntry {
  return {
    id: r.id,
    actorId: r.actor_id,
    actorName: r.actor?.display_name || r.actor?.username || null,
    action: r.action,
    targetType: r.target_type,
    targetId: r.target_id,
    targetLabel: r.target_label,
    details: r.details ?? {},
    createdAt: r.created_at,
  };
}

/** 42P01 = relation doesn't exist yet (0051 not applied) — swallow so logging can never break the action it's attached to. */
function isMissingTableError(error: { code?: string } | null): boolean {
  return error?.code === "42P01";
}

export interface LogActivityInput {
  action: string;
  targetType?: string;
  targetId?: string;
  targetLabel?: string;
  details?: Record<string, any>;
}

/**
 * Fire-and-forget audit log write — logging a click should never be able
 * to break the actual feature it's attached to, so failures here are
 * swallowed (and reported to the console) rather than thrown.
 */
export async function logActivity(input: LogActivityInput): Promise<void> {
  try {
    const { error } = await supabase.from("hr_activity_log").insert({
      action: input.action,
      target_type: input.targetType ?? null,
      target_id: input.targetId ?? null,
      target_label: input.targetLabel ?? null,
      details: input.details ?? {},
    });
    if (error && !isMissingTableError(error)) throw new Error(error.message);
  } catch (err) {
    console.error("Failed to write HR activity log entry:", err);
  }
}

export interface CandidateEmailLogEntry {
  kind: HiringEmailKind;
  from: string;
  to: string;
  cc: string;
  subject: string;
  /** The signature's name, if one was added. */
  signature: string;
  /** The Discord link it went out with: the next email of this kind starts on the latest one. */
  discordLink: string;
  sentByName: string | null;
  date: string;
}

/** The Congratulatory / Status Update emails sent so far, by candidate id, newest first — from the "candidate_email_sent" log entries. */
export async function getCandidateEmailLog(): Promise<Map<string, CandidateEmailLogEntry[]>> {
  const rows = await getActivityLog({ action: "candidate_email_sent", targetType: "candidate", limit: 1000 });
  const byCandidate = new Map<string, CandidateEmailLogEntry[]>();
  for (const r of rows) {
    if (!r.targetId) continue;
    const entry: CandidateEmailLogEntry = {
      kind: isHiringEmailKind(r.details?.kind) ? r.details.kind : "status_update",
      from: r.details?.from ?? "",
      to: r.details?.to ?? "",
      cc: r.details?.cc ?? "",
      subject: r.details?.subject ?? "",
      signature: r.details?.signature ?? "",
      discordLink: r.details?.discordLink ?? "",
      sentByName: r.actorName,
      date: r.createdAt,
    };
    const list = byCandidate.get(r.targetId);
    if (list) list.push(entry); else byCandidate.set(r.targetId, [entry]);
  }
  return byCandidate;
}

export interface GetActivityLogFilters {
  actorId?: string;
  action?: string;
  /** Narrows to entries logged against one specific target row (e.g. one employee's profile id) — see Master List's per-employee "Recent Activity" popup section. */
  targetId?: string;
  /** Narrows to one category of target (e.g. "part_receive") — see Part Receive's page-level activity panel. */
  targetType?: string;
  from?: string;
  to?: string;
  search?: string;
  limit?: number;
}

/**
 * The newest `limit` entries created at or before `before` (and not before
 * `after`), both ISO and optional — Activity Logs loads a page at a time.
 * `before` is inclusive so entries sharing the last shown timestamp aren't
 * skipped; the caller drops the ones it already has.
 */
export async function getActivityLogPage(opts: { before?: string | null; after?: string | null; limit: number }): Promise<HrActivityLogEntry[]> {
  let query = supabase.from("hr_activity_log").select(SELECT).order("created_at", { ascending: false }).order("id").limit(opts.limit);
  if (opts.before) query = query.lte("created_at", opts.before);
  if (opts.after) query = query.gte("created_at", opts.after);
  const { data, error } = await query;
  if (error) {
    if (isMissingTableError(error)) return [];
    throw new Error(error.message);
  }
  return (data ?? []).map(mapRow);
}

export async function getActivityLog(filters?: GetActivityLogFilters): Promise<HrActivityLogEntry[]> {
  let query = supabase.from("hr_activity_log").select(SELECT).order("created_at", { ascending: false });
  if (filters?.actorId) query = query.eq("actor_id", filters.actorId);
  if (filters?.action) query = query.eq("action", filters.action);
  if (filters?.targetId) query = query.eq("target_id", filters.targetId);
  if (filters?.targetType) query = query.eq("target_type", filters.targetType);
  if (filters?.from) query = query.gte("created_at", filters.from);
  if (filters?.to) query = query.lt("created_at", filters.to);
  query = query.limit(filters?.limit ?? 500);

  const { data, error } = await query;
  if (error) {
    if (isMissingTableError(error)) return [];
    throw new Error(error.message);
  }
  let rows = (data ?? []).map(mapRow);
  if (filters?.search) {
    const q = filters.search.trim().toLowerCase();
    rows = rows.filter(
      (r) =>
        (r.actorName ?? "").toLowerCase().includes(q) ||
        (r.targetLabel ?? "").toLowerCase().includes(q) ||
        r.action.toLowerCase().includes(q)
    );
  }
  return rows;
}
