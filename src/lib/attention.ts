/**
 * "Needs your attention" — what's waiting on the signed-in person, computed
 * once and shared by every place that shows it: Home's attention strip, the
 * red badges on module and page cards, the breadcrumb strip above pages,
 * and tab badges inside pages (e.g. Attendance Monitoring's PTO / Corrections
 * / Ticket Dispute tabs).
 *
 *  - Team managers: what's assigned to THEM to approve — leave / sick leave
 *    and time corrections at the Manager step, and ticket time disputes.
 *    Same rules as Attendance Monitoring's own Approve buttons
 *    (canReviewPtoStage / canReviewCorrectionStage / canReviewTicketDispute,
 *    Approval Chain registered first), so the counts match what they find.
 *  - HR / Admin / Super Admin / Finance: company-wide pending PTO and time
 *    corrections, plus anyone over the monthly correction limit
 *    (Admin / HR / Super Admin).
 *  - HR / Admin / Super Admin (everyone) and the Technical Assistant
 *    Director (technicians): people with 5+ sick days this sick-leave year
 *    or 3+ working days off in a row, until marked Reviewed
 *    (lib/attendanceAlerts.ts, migration 0509).
 *  - HR / Admin / Super Admin: people who finished every form on Staff Form
 *    Checklist since this viewer last opened it.
 *  - Trainee days waiting on approval: HR / Admin / Super Admin / Finance see
 *    the whole company's, managers their own + Approval Chain trainees,
 *    anyone else only trainees who list them as Manager.
 *  - Everyone: unread notifications and messages.
 *
 * Cached for a minute per person so moving between pages doesn't refetch.
 * Parts "click DONE" lives in this browser (partsDoneQueue) and is added by
 * the strip itself so it updates live.
 */
import { findPersonByName } from "@/lib/personName";
import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import { canAccessSubmodule } from "@/lib/submoduleAccess";
import { isAttendanceFullAccessRole, isAttendanceManagerTierRole, isTechScopedViewer, normalizeRole } from "@/lib/roleLabels";
import { getTraineeDaysAwaitingApproval } from "@/lib/supabase/traineeTimecards";
import { getCompanyUsers, type ProfileRow } from "@/lib/supabase/users";
import { isOnCorrectionLimitList } from "@/lib/correctionLimitGroups";
import { getProfileIdByFirebaseUid } from "@/lib/supabase/timecards";
import { registerApprovalDirectory } from "@/lib/approvalDirectory";
import { getCompanyPtoRequests, canReviewPtoStage } from "@/lib/supabase/pto";
import { getCompanyTimecardCorrections, canReviewCorrectionStage } from "@/lib/supabase/timecardCorrections";
import { getCompanyEmployeeRequests, canReviewTicketDispute } from "@/lib/supabase/employeeRequests";
import { getCorrectionExemptions } from "@/lib/supabase/correctionExemptions";
import { getSignableDocumentsLight } from "@/lib/supabase/signableDocuments";
import { collectTimeCardWarnings } from "@/lib/timeCardWarnings";
import { getMyNotifications } from "@/lib/supabase/notifications";
import { getUnreadCounts } from "@/lib/supabase/messaging";
import { getCoachingWaitingCount } from "@/lib/supabase/csrCoachingLogs";
import { getAccountingCoachingWaitingCount } from "@/lib/supabase/accountingCoachingLogs";
import { getDeptCoachingWaiting } from "@/lib/supabase/deptCoachingLogs";
import { coachingRank, isCoachingAdmin } from "@/lib/deptCoaching";

/** Corrections allowed per person per month (Exceeded → Time Corrections). */
export const MAX_CORRECTIONS_PER_MONTH = 2;

export type AttentionKind = "pto" | "sick" | "corrections" | "disputes" | "trainee" | "over-limit" | "attendance-alert" | "coaching" | "accounting-coaching" | "hr-coaching" | "tech-coaching" | "forms-complete" | "wage-adjust" | "notifications" | "messages";
export type AttentionTone = "warn" | "alert" | "info" | "good";

export interface AttentionItem {
  kind: AttentionKind;
  count: number;
  label: string;
  tone: AttentionTone;
  title?: string;
  /** Page to open: [module, submodule]. */
  to?: [string, string];
  /** Query string for `to` — e.g. { tab: "trainee-attendance" }. */
  search?: Record<string, string>;
  href?: string;
  /** The messenger opens instead of navigating. */
  opensMessenger?: boolean;
}

export interface Attention {
  items: AttentionItem[];
  /** "module/submodule" → pending count, for card and breadcrumb badges. */
  pageCounts: Record<string, number>;
  /** "page:tab" → pending count, for tab badges inside a page (e.g. "attendance-monitoring:corrections", "absent-list:ptoManagement"). */
  tabCounts: Record<string, number>;
}

const COMPANY_WIDE_ROLES = new Set(["ADMIN", "SUPERADMIN", "SUPERSUPERADMIN", "HR", "HR_MANAGER", "FINANCE", "ACCOUNTING_MANAGER"]);
const LIMIT_ROLES = new Set(["ADMIN", "HR", "HR_MANAGER", "SUPERADMIN"]);
// Told when someone finishes every form on Staff Form Checklist.
const FORMS_DONE_ROLES = new Set(["ADMIN", "HR", "HR_MANAGER", "SUPERADMIN", "SUPERSUPERADMIN"]);
// Can be coached or coach on CSR → Coaching Log.
const COACHING_ROLES = new Set(["CSR", "CSR_AGENT", "CSR_TEAM_LEADER", "CSR_MANAGER", "ADMIN", "SUPERADMIN"]);
// Can be coached or coach on Accounting → Coaching Log.
const ACCOUNTING_COACHING_ROLES = new Set(["FINANCE", "ACCOUNTING_MANAGER", "ADMIN", "SUPERADMIN", "SUPERSUPERADMIN"]);
// Told when a promotion / wage increase is completed and the rate still needs changing in Payroll — Accounting, Admin, Super Admin.
const WAGE_ADJUST_ROLES = new Set(["FINANCE", "ACCOUNTING_MANAGER", "ADMIN", "SUPERADMIN"]);
const CACHE_MS = 60_000;

let cache: { key: string; at: number; data: Attention } | null = null;

// The last counts, kept for this browser tab — Home and the badges show them at once on a reload
// while fresh counts load in the background (instead of "Checking what needs you today…").
const STORED_KEY = "ahs:attention:v1";
function readStored(key: string): Attention | null {
  try {
    const raw = sessionStorage.getItem(STORED_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { key: string; data: Attention };
    return parsed.key === key ? parsed.data : null;
  } catch {
    return null;
  }
}
function writeStored(key: string, data: Attention): void {
  try { sessionStorage.setItem(STORED_KEY, JSON.stringify({ key, data })); } catch { /* storage off — fine */ }
}
let inflight: { key: string; promise: Promise<Attention> } | null = null;
const listeners = new Set<(a: Attention) => void>();

function localISO(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** The requester's current manager and that manager's own manager, by name — the fallbacks the review rules take. */
function managerChain(profiles: ProfileRow[], requesterId: string): [string | null, string | null] {
  const managerName = profiles.find((p) => p.id === requesterId)?.manager_name ?? null;
  const managersManager = managerName
    ? findPersonByName(managerName, profiles)?.manager_name ?? null
    : null;
  return [managerName, managersManager];
}

interface Who {
  uid: string;
  role: string | null;
  extraRoles: string[];
  displayName: string | null;
  isTrainee: boolean;
  isFrozen: boolean;
}

async function compute(who: Who): Promise<Attention> {
  const { uid, role, extraRoles: extra, displayName, isTrainee, isFrozen } = who;
  // Loaded here, not as a top-level import: modules.ts is its own build chunk
  // and imports from src/lib, so a static import from this src/lib file made
  // the two chunks import each other and crashed the Worker at startup
  // ("Cannot access ALL_TECHNICIANS before initialization").
  const { getModule } = await import("@/lib/modules");
  const heldRoles = [role, ...extra].filter(Boolean).map((r) => normalizeRole(r as string));
  const isCompanyWide = heldRoles.some((r) => COMPANY_WIDE_ROLES.has(r));
  const isTeamManager = !isCompanyWide && isAttendanceManagerTierRole(role, extra);
  const firstPage = (candidates: [string, string][]): [string, string] | null => {
    for (const [mod, sub] of candidates) {
      const s = getModule(mod)?.submodules.find((x) => x.slug === sub);
      if (s && canAccessSubmodule(role, extra, mod, s, isTrainee, isFrozen)) return [mod, sub];
    }
    return null;
  };
  const approvalsPage = firstPage([
    ["dashboard", "attendance-monitoring"],
    ["accounting", "attendance-monitoring"],
    ["hr", "attendance-monitoring"],
  ]);
  const absentPage = firstPage([
    ["hr", "absent-list"],
    ["accounting", "absent-list"],
  ]);
  const canSeeLimit = !!absentPage && heldRoles.some((r) => LIMIT_ROLES.has(r));
  const wantsPto = isTeamManager || (isCompanyWide && (!!absentPage || !!approvalsPage));
  const wantsCorrections = isTeamManager || canSeeLimit || (isCompanyWide && !!approvalsPage);

  const myId = await getProfileIdByFirebaseUid(uid).catch(() => null);
  const month = localISO().slice(0, 7);
  const limitApplies = canSeeLimit && !!absentPage;
  const traineeScope = isAttendanceFullAccessRole(role, extra) ? "everyone" : isTeamManager ? "chain" : "own";
  const checklistPage = heldRoles.some((r) => FORMS_DONE_ROLES.has(r)) ? firstPage([["hr", "technician-form-checklist"]]) : null;
  const wagePage = heldRoles.some((r) => WAGE_ADJUST_ROLES.has(r)) ? firstPage([["accounting", "accounting-dashboard"]]) : null;
  const none = <T,>(v: T) => Promise.resolve(v);

  // Everything at once — it used to be one request after another (up to ~9 in a row) —
  // and only what the counts need: PENDING PTO, corrections that are pending or from this month.
  const [profiles, pto, corrections, requests, exemptions, notifications, unread, traineeDays, warningForms, coachingWaiting, accountingCoachingWaiting, deptCoachingWaiting, finishedAll, toAdjust] = await Promise.all([
    isTeamManager || limitApplies ? getCompanyUsers().catch(() => [] as ProfileRow[]) : none([] as ProfileRow[]),
    wantsPto ? getCompanyPtoRequests({ pendingOnly: true }).catch(() => []) : none([]),
    wantsCorrections ? getCompanyTimecardCorrections({ pendingOrSince: `${month}-01` }).catch(() => []) : none([]),
    isTeamManager ? getCompanyEmployeeRequests().catch(() => []) : none([]),
    canSeeLimit ? getCorrectionExemptions().catch(() => []) : none([]),
    myId ? getMyNotifications(myId, 50).catch(() => []) : none([]),
    myId ? getUnreadCounts(myId).catch(() => ({ total: 0 })) : none({ total: 0 }),
    myId && approvalsPage ? getTraineeDaysAwaitingApproval(myId, traineeScope).catch(() => 0) : none(0),
    limitApplies ? getSignableDocumentsLight("warning_form").catch(() => []) : none([]),
    myId && heldRoles.some((r) => COACHING_ROLES.has(r)) ? getCoachingWaitingCount(myId).catch(() => 0) : none(0),
    myId && heldRoles.some((r) => ACCOUNTING_COACHING_ROLES.has(r)) ? getAccountingCoachingWaitingCount(myId).catch(() => 0) : none(0),
    // HR's and the technicians' coaching logs (migration 0522).
    myId && (isCoachingAdmin(role, extra) || coachingRank("hr", role) !== null || coachingRank("tech", role) !== null)
      ? getDeptCoachingWaiting(myId).catch(() => ({ hr: 0, tech: 0 }))
      : none({ hr: 0, tech: 0 }),
    // Loaded on demand, like modules.ts above — it pulls in the form registries.
    checklistPage ? import("@/lib/staffFormChecklist").then((m) => m.getStaffWhoFinishedAllForms()).catch(() => []) : none([]),
    wagePage ? import("@/lib/supabase/newPromotions").then((m) => m.countWagesToAdjust()).catch(() => 0) : none(0),
  ]);
  if (isTeamManager) await registerApprovalDirectory(profiles).catch(() => undefined);

  const items: AttentionItem[] = [];
  const pageCounts: Record<string, number> = {};
  const tabCounts: Record<string, number> = {};
  const bump = (page: [string, string] | null, n: number) => {
    if (page && n > 0) pageCounts[page.join("/")] = (pageCounts[page.join("/")] ?? 0) + n;
  };
  const tab = (key: string, n: number) => {
    if (n > 0) tabCounts[`attendance-monitoring:${key}`] = (tabCounts[`attendance-monitoring:${key}`] ?? 0) + n;
  };

  if (isTeamManager) {
    const managerStep = (requesterId: string, kind: "pto" | "correction", req: any) => {
      const [mgr, mgrsMgr] = managerChain(profiles, requesterId);
      return kind === "pto"
        ? canReviewPtoStage(req, "manager", myId, role, extra, displayName, mgr, mgrsMgr)
        : canReviewCorrectionStage(req, "manager", myId, role, extra, displayName, mgr, mgrsMgr);
    };
    const leaveWaiting = pto.filter((r) => r.profileId !== myId && r.status === "pending" && r.managerStatus === "pending" && managerStep(r.profileId, "pto", r));
    const sick = leaveWaiting.filter((r) => r.ptoType === "sick").length;
    const leave = leaveWaiting.length - sick;
    const fixes = corrections.filter((c) => c.profileId !== myId && c.status === "pending" && c.managerStatus === "pending" && managerStep(c.profileId, "correction", c)).length;
    const disputes = requests.filter(
      (r) => r.profileId !== myId && r.requestType === "ticket_time_dispute" && r.status === "pending" && canReviewTicketDispute(r.profileId, role, extra, displayName, profiles)
    ).length;
    const title = "Approve in Attendance Monitoring";
    const to = approvalsPage ?? undefined;
    if (leave > 0) items.push({ kind: "pto", count: leave, label: leave === 1 ? "PTO / leave request" : "PTO / leave requests", tone: "warn", title, to });
    if (sick > 0) items.push({ kind: "sick", count: sick, label: sick === 1 ? "Sick leave request" : "Sick leave requests", tone: "warn", title, to });
    if (fixes > 0) items.push({ kind: "corrections", count: fixes, label: fixes === 1 ? "Time correction" : "Time corrections", tone: "warn", title, to });
    if (disputes > 0) items.push({ kind: "disputes", count: disputes, label: disputes === 1 ? "Ticket time dispute" : "Ticket time disputes", tone: "warn", title, to });
    bump(approvalsPage, leave + sick + fixes + disputes);
    tab("pto-management", leave + sick);
    tab("corrections", fixes);
    tab("ticket-dispute", disputes);
  } else if (isCompanyWide) {
    const pendingPto = pto.filter((r) => r.status === "pending").length;
    if (absentPage && pendingPto > 0) {
      bump(absentPage, pendingPto);
      items.push({ kind: "pto", count: pendingPto, label: pendingPto === 1 ? "PTO request pending" : "PTO requests pending", tone: "warn", title: "Employee Monitoring → PTO Management", to: absentPage });
    }
    if (approvalsPage) tab("pto-management", pendingPto);
    if (absentPage && pendingPto > 0) tabCounts["absent-list:ptoManagement"] = pendingPto;
    const pendingFixes = corrections.filter((c) => c.status === "pending").length;
    if (approvalsPage && pendingFixes > 0) {
      bump(approvalsPage, pendingFixes);
      tab("corrections", pendingFixes);
      items.push({ kind: "corrections", count: pendingFixes, label: pendingFixes === 1 ? "Time correction to review" : "Time corrections to review", tone: "warn", title: "Attendance Monitoring", to: approvalsPage });
    }
  }

  // Trainee days that need this viewer's approval (Attendance Monitoring → Trainee Attendance).
  if (approvalsPage && traineeDays > 0) {
    bump(approvalsPage, traineeDays);
    tab("trainee-attendance", traineeDays);
    items.push({
      kind: "trainee",
      count: traineeDays,
      label: traineeDays === 1 ? "Trainee day needs your approval" : "Trainee days need your approval",
      tone: "warn",
      title: "Attendance Monitoring → Trainee Attendance",
      to: approvalsPage,
      search: { tab: "trainee-attendance" },
    });
  }

  if (limitApplies && absentPage) {
    const exempt = new Set(exemptions.filter((e) => !e.removedAt).map((e) => e.correctionId));
    // Only people Exceeded → Time Corrections actually lists (active, in its groups) — so the badge
    // never says "1" over a list with nobody over the limit (a deactivated person, a CSR…).
    const listed = new Set(profiles.filter(isOnCorrectionLimitList).map((p) => p.id));
    const perPerson = new Map<string, number>();
    for (const c of corrections) {
      if (!c.workDate.startsWith(month) || c.status === "rejected" || exempt.has(c.id)) continue;
      if (profiles.length && !listed.has(c.profileId)) continue;
      perPerson.set(c.profileId, (perPerson.get(c.profileId) ?? 0) + 1);
    }
    // Someone already sent a time-card warning for this month no longer counts (Exceeded → Time Corrections' Warning Form column).
    const warned = new Set(
      collectTimeCardWarnings(warningForms)
        .filter((w) => w.day.startsWith(month))
        .map((w) => w.employeeId)
    );
    const over = Array.from(perPerson.entries()).filter(([id, n]) => n > MAX_CORRECTIONS_PER_MONTH && !warned.has(id)).length;
    if (over > 0) {
      tabCounts["absent-list:exceeded"] = over;
      tabCounts["absent-list:timeCorrections"] = over;
    }
    if (over > 0)
      items.push({
        kind: "over-limit",
        count: over,
        label: over === 1 ? "Person over the correction limit" : "People over the correction limit",
        tone: "alert",
        title: `More than ${MAX_CORRECTIONS_PER_MONTH} corrections this month — Exceeded → Time Corrections`,
        to: absentPage,
      });
  }

  // 5+ sick days this sick-leave year, or 3+ working days off in a row (sick / Unnoticed), until marked
  // Reviewed — HR / Admin / Super Admin for everyone, the Technical Assistant Director for technicians.
  const alertsTechOnly = !heldRoles.some((r) => LIMIT_ROLES.has(r)) && isTechScopedViewer(role, extra, "hr");
  if (absentPage && (heldRoles.some((r) => LIMIT_ROLES.has(r)) || alertsTechOnly)) {
    const loaded = await import("@/lib/supabase/attendanceAlerts")
      .then((m) => m.loadAttendanceAlerts({ techOnly: alertsTechOnly, profiles }))
      .catch(() => null);
    if (loaded) {
      const waiting = new Set(loaded.alerts.filter((a) => !loaded.reviews?.has(a.key)).map((a) => a.profileId)).size;
      if (waiting > 0) {
        bump(absentPage, waiting);
        tabCounts["absent-list:exceeded"] = (tabCounts["absent-list:exceeded"] ?? 0) + waiting;
        tabCounts["absent-list:sickDaysOff"] = waiting;
        items.push({
          kind: "attendance-alert",
          count: waiting,
          label: waiting === 1 ? "Person with 5 sick days or 3+ days off" : "People with 5 sick days or 3+ days off",
          tone: "alert",
          title: "5+ sick days this sick-leave year, or 3+ working days off in a row (sick or Unnoticed) — Absent List → Exceeded → Sick & Days Off",
          to: absentPage,
          search: { view: "sick-days-off" },
        });
      }
    }
  }

  // Coaching logs to fill in / sign (the person coached) or to sign (the coach).
  if (coachingWaiting > 0) {
    const coachingPage: [string, string] = ["csr", "coaching-log"];
    bump(coachingPage, coachingWaiting);
    items.push({
      kind: "coaching",
      count: coachingWaiting,
      label: coachingWaiting === 1 ? "Coaching log to fill in or sign" : "Coaching logs to fill in or sign",
      tone: "warn",
      title: "CSR → Coaching Log",
      to: coachingPage,
    });
  }
  if (accountingCoachingWaiting > 0) {
    const accountingCoachingPage: [string, string] = ["accounting", "accounting-coaching-log"];
    bump(accountingCoachingPage, accountingCoachingWaiting);
    items.push({
      kind: "accounting-coaching",
      count: accountingCoachingWaiting,
      label: accountingCoachingWaiting === 1 ? "Accounting coaching log to fill in or sign" : "Accounting coaching logs to fill in or sign",
      tone: "warn",
      title: "Accounting → Coaching Log",
      to: accountingCoachingPage,
    });
  }

  for (const [dept, kind, page, title] of [
    ["hr", "hr-coaching", ["hr", "hr-coaching-log"], "HR → Coaching Log"],
    ["tech", "tech-coaching", ["branch-technician", "tech-coaching-log"], "Branch/Technician → Coaching Log"],
  ] as [keyof typeof deptCoachingWaiting, AttentionKind, [string, string], string][]) {
    const waiting = deptCoachingWaiting[dept];
    if (waiting <= 0) continue;
    bump(page, waiting);
    items.push({
      kind,
      count: waiting,
      label: waiting === 1 ? "Coaching log to fill in or sign" : "Coaching logs to fill in or sign",
      tone: "warn",
      title,
      to: page,
    });
  }

  // Staff Form Checklist: people who finished every form since this viewer last opened it.
  if (checklistPage) {
    const { staffFormChecklistSeenAt, staffFormNoticePreviewOn } = await import("@/lib/staffFormChecklist");
    const seenAt = staffFormChecklistSeenAt(uid);
    let finished = finishedAll.filter((f) => f.finishedAt > seenAt);
    // Local preview with nobody finished yet: one example so the card can be seen.
    if (finished.length === 0 && staffFormNoticePreviewOn()) finished = [{ profileId: "example", name: "Example User (preview)", finishedAt: new Date().toISOString() }];
    if (finished.length > 0) {
      bump(checklistPage, finished.length);
      const names = finished.slice(0, 5).map((f) => f.name).join(", ") + (finished.length > 5 ? `, +${finished.length - 5} more` : "");
      items.push({
        kind: "forms-complete",
        count: finished.length,
        label: finished.length === 1 ? "user completed all the forms" : "users completed all the forms",
        tone: "good",
        title: `Staff Form Checklist — ${names}`,
        to: checklistPage,
      });
    }
  }

  // Completed promotions / wage increases whose new rate Accounting hasn't marked Adjusted yet.
  if (wagePage && toAdjust > 0) {
    bump(wagePage, toAdjust);
    items.push({
      kind: "wage-adjust",
      count: toAdjust,
      label: toAdjust === 1 ? "New promotion need to adjust rate" : "New promotions need to adjust rate",
      tone: "alert",
      title: "Accounting Dashboard → New Promotion / New wage",
      to: wagePage,
      search: { tab: "payroll", open: "newWages" },
    });
  }

  const unreadNotifications = notifications.filter((n) => !n.isRead).length;
  if (unreadNotifications > 0)
    items.push({ kind: "notifications", count: unreadNotifications, label: unreadNotifications === 1 ? "Unread notification" : "Unread notifications", tone: "info", href: "/notifications" });
  if (unread.total > 0)
    items.push({ kind: "messages", count: unread.total, label: unread.total === 1 ? "Unread message" : "Unread messages", tone: "info", opensMessenger: true });

  return { items, pageCounts, tabCounts };
}

/** What's waiting on the signed-in person — null while loading. Shared and cached across the app. */
export function useAttention(): Attention | null {
  const { uid, role, extraRoles, displayName, isTrainee, isFrozen } = useAuth();
  const extra = extraRoles ?? [];
  const key = [uid, role, extra.join(","), displayName, isTrainee, isFrozen].join("|");
  const [data, setData] = useState<Attention | null>(() => (cache && cache.key === key ? cache.data : readStored(key)));

  useEffect(() => {
    if (!uid) return;
    let alive = true;
    const listener = (a: Attention) => alive && setData(a);
    listeners.add(listener);
    if (cache && cache.key === key && Date.now() - cache.at < CACHE_MS) {
      setData(cache.data);
    } else {
      if (!inflight || inflight.key !== key) {
        const promise = compute({ uid, role, extraRoles: extra, displayName, isTrainee, isFrozen }).then((d) => {
          cache = { key, at: Date.now(), data: d };
          writeStored(key, d);
          if (inflight?.promise === promise) inflight = null;
          listeners.forEach((l) => l(d));
          return d;
        });
        promise.catch(() => {
          if (inflight?.promise === promise) inflight = null;
        });
        inflight = { key, promise };
      }
    }
    return () => {
      alive = false;
      listeners.delete(listener);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return data;
}

/** Drop the cached counts so the next page that shows them refetches (e.g. after opening Staff Form Checklist). */
export function clearAttentionCache(): void {
  cache = null;
  try { sessionStorage.removeItem(STORED_KEY); } catch { /* fine */ }
}

/** Red count badge text — "99+" past 99. */
export function badgeText(n: number): string {
  return n > 99 ? "99+" : String(n);
}
