/**
 * HR and Technician coaching logs (migration 0522) — one row per coaching
 * session, the same form as Accounting's (accountingCoachingLogs.ts) with a
 * department on each row. Who may write which part, who sees a log, the
 * signing order and the lock are enforced by the table's triggers and RLS;
 * this file just reads and writes.
 */
import type { CoachingDept } from "@/lib/deptCoaching";
import { getAppUrl } from "../appUrl";
import { accountingCoachingStatus, isAccountingCoachingWaitingOn, type AccountingCoachingLog, type AccountingCoachingLogEvent, type AccountingCoachingStatus } from "./accountingCoachingLogs";
import { supabase } from "./client";
import { getOrCreateDmThread, sendMessage } from "./messaging";
import { createNotification } from "./notifications";

export interface DeptCoachingLog extends AccountingCoachingLog {
  department: CoachingDept;
}
export type DeptCoachingLogEvent = AccountingCoachingLogEvent;
export type CoachingStatus = AccountingCoachingStatus;

/** Same steps as Accounting's: coach fills in → person coached fills in → they sign → the coach signs → locked. */
export const coachingStatus = accountingCoachingStatus;
export const isCoachingWaitingOn = isAccountingCoachingWaitingOn;

const COLUMNS =
  "id, department, employee_profile_id, employee_name, coach_profile_id, coach_name, issue, coaching_date, summary, employee_explanation, coaching_discussion, employee_action_plan, coach_action_plan, employee_signature, employee_signed_name, employee_signed_at, creator_signature, creator_signed_name, creator_signed_at, created_by, created_by_name, created_at, updated_at, deleted_at, deleted_by_name, sent_at, sent_by_name";

const PAGE_SIZE = 1000;

function mapRow(r: any): DeptCoachingLog {
  return {
    id: r.id,
    department: r.department,
    employeeProfileId: r.employee_profile_id,
    employeeName: r.employee_name ?? "",
    coachProfileId: r.coach_profile_id ?? null,
    coachName: r.coach_name ?? null,
    issue: r.issue ?? "",
    coachingDate: r.coaching_date,
    summary: r.summary ?? "",
    employeeExplanation: r.employee_explanation ?? "",
    coachingDiscussion: r.coaching_discussion ?? "",
    employeeActionPlan: r.employee_action_plan ?? "",
    coachActionPlan: r.coach_action_plan ?? "",
    employeeSignature: r.employee_signature ?? null,
    employeeSignedName: r.employee_signed_name ?? null,
    employeeSignedAt: r.employee_signed_at ?? null,
    creatorSignature: r.creator_signature ?? null,
    creatorSignedName: r.creator_signed_name ?? null,
    creatorSignedAt: r.creator_signed_at ?? null,
    createdBy: r.created_by ?? null,
    createdByName: r.created_by_name ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at ?? null,
    deletedByName: r.deleted_by_name ?? null,
    sentAt: r.sent_at ?? null,
    sentByName: r.sent_by_name ?? null,
  };
}

function friendly(message: string): string {
  return /dept_coaching_log/i.test(message) && /does not exist|schema cache|could not find/i.test(message)
    ? "This Coaching Log needs migration 0522. Run it in the Supabase SQL Editor first."
    : message;
}

/** Every log of this department the caller can see (RLS: their own, and those of everyone below them), deleted ones included. */
export async function getDeptCoachingLogs(dept: CoachingDept): Promise<DeptCoachingLog[]> {
  const all: DeptCoachingLog[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("dept_coaching_logs")
      .select(COLUMNS)
      .eq("department", dept)
      .order("coaching_date", { ascending: false })
      .order("created_at", { ascending: false })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(friendly(error.message));
    all.push(...(data ?? []).map(mapRow));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return all;
}

/** Coach side: header + sections I, III, V. */
export interface CoachFieldsInput {
  issue: string;
  coachingDate: string;
  summary: string;
  coachingDiscussion: string;
  coachActionPlan: string;
}
const coachColumns = (f: CoachFieldsInput) => ({
  issue: f.issue,
  coaching_date: f.coachingDate,
  summary: f.summary,
  coaching_discussion: f.coachingDiscussion,
  coach_action_plan: f.coachActionPlan,
});

/** The server fills in the coach: whoever creates the log. */
export async function createDeptCoachingLog(input: CoachFieldsInput & { department: CoachingDept; employeeProfileId: string; employeeName: string }): Promise<DeptCoachingLog> {
  const row = { department: input.department, employee_profile_id: input.employeeProfileId, employee_name: input.employeeName, ...coachColumns(input) };
  const { data, error } = await supabase.from("dept_coaching_logs").insert(row).select(COLUMNS).single();
  if (error) throw new Error(friendly(error.message));
  return mapRow(data);
}

async function updateRow(id: string, patch: Record<string, unknown>): Promise<DeptCoachingLog> {
  const { data, error } = await supabase.from("dept_coaching_logs").update(patch).eq("id", id).select(COLUMNS).single();
  if (error) throw new Error(friendly(error.message));
  return mapRow(data);
}

export const saveCoachFields = (id: string, f: CoachFieldsInput) => updateRow(id, coachColumns(f));

/** Person coached: sections II and IV. */
export const saveEmployeeFields = (id: string, employeeExplanation: string, employeeActionPlan: string) =>
  updateRow(id, { employee_explanation: employeeExplanation, employee_action_plan: employeeActionPlan });

/** The server stamps the signed-at time; the caller's part in the log decides which slot is allowed. */
export const signAsEmployee = (id: string, signature: string, signedName: string) =>
  updateRow(id, { employee_signature: signature, employee_signed_name: signedName, employee_signed_at: new Date().toISOString() });
export const signAsCoach = (id: string, signature: string, signedName: string) =>
  updateRow(id, { creator_signature: signature, creator_signed_name: signedName, creator_signed_at: new Date().toISOString() });

/** Coach side: stamp "sent" (the server sets the time and sender). */
export const markDeptCoachingLogSent = (id: string) => updateRow(id, { sent_at: new Date().toISOString() });
export const deleteDeptCoachingLog = (id: string) => updateRow(id, { deleted_at: new Date().toISOString() });
export const restoreDeptCoachingLog = (id: string) => updateRow(id, { deleted_at: null });

/** Create / edit / send / sign / delete / restore history of the logs the caller oversees (both departments — the page keeps its own). */
export async function getDeptCoachingLogEvents(): Promise<DeptCoachingLogEvent[]> {
  const all: DeptCoachingLogEvent[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from("dept_coaching_log_events")
      .select("id, log_id, action, actor_name, created_at")
      .order("created_at", { ascending: false })
      .range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(friendly(error.message));
    all.push(...(data ?? []).map((r: any) => ({ id: r.id, logId: r.log_id, action: r.action, actorName: r.actor_name ?? null, createdAt: r.created_at })));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return all;
}

/** How many logs are waiting on this person, per department — for the Home / module badges. */
export async function getDeptCoachingWaiting(profileId: string): Promise<Record<CoachingDept, number>> {
  const out: Record<CoachingDept, number> = { hr: 0, tech: 0 };
  const { data, error } = await supabase
    .from("dept_coaching_logs")
    .select("department, employee_profile_id, created_by, summary, employee_explanation, coaching_discussion, employee_action_plan, coach_action_plan, employee_signed_at, creator_signed_at, deleted_at")
    .or(`employee_profile_id.eq.${profileId},created_by.eq.${profileId}`)
    .is("deleted_at", null)
    .is("creator_signed_at", null);
  if (error) return out;
  for (const l of (data ?? []).map(mapRow)) if (isCoachingWaitingOn(l, profileId)) out[l.department]++;
  return out;
}

// ---------------------------------------------------------------------------
// Sending: a Team Messenger message from the sender with a link to the log,
// plus a bell notification.
// ---------------------------------------------------------------------------

const PAGE: Record<CoachingDept, string> = { hr: "/m/hr/hr-coaching-log", tech: "/m/branch-technician/tech-coaching-log" };

export const deptCoachingLogPath = (dept: CoachingDept, id: string): string => `${PAGE[dept]}?log=${id}`;

/** The log a link points at ("/m/branch-technician/tech-coaching-log?log=…"), or null — for the mobile app. */
export function parseDeptCoachingLink(link: string): { dept: CoachingDept; logId: string | null } | null {
  for (const dept of Object.keys(PAGE) as CoachingDept[]) {
    if (link.includes(PAGE[dept])) return { dept, logId: /[?&]log=([^&#]+)/.exec(link)?.[1] ?? null };
  }
  return null;
}

export async function sendDeptCoachingLogMessage(input: { department: CoachingDept; fromId: string; fromName: string; toId: string; logId: string; body: string }): Promise<void> {
  const path = deptCoachingLogPath(input.department, input.logId);
  const thread = await getOrCreateDmThread(input.fromId, input.toId);
  await sendMessage({ dmThreadId: thread.id, senderId: input.fromId, senderName: input.fromName, body: `${input.body} Open it here: ${getAppUrl()}${path}` });
  await createNotification({ recipientId: input.toId, senderId: input.fromId, senderName: input.fromName, body: input.body, linkTo: path }).catch(() => undefined);
}
