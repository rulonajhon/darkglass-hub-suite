/**
 * Admin → Payroll Locks: each pay period's payroll cutoff, declared per
 * period in Central Time (no fixed "N days after" rule — holidays move it).
 * Once a period's cutoff passes, nothing in it can change anywhere —
 * hours, attendance, custom lines, taxes, Done marks, mileage, PTO, rates
 * and paystubs dated in it (enforced by the database, migrations 0469 /
 * 0485). Internal Notes stay open.
 *
 * Admin / SuperAdmin set, move and remove cutoffs, and can reopen a locked
 * period until a set time with a reason (it locks again by itself). A
 * reopen can be limited to some areas (Taxes, Timecard, …), to the staff
 * who may edit, and to the employees whose payroll is opened. Every change
 * is kept in the History below.
 *
 * The last row, "Before 09/13/2026 (pre-AHS)", is one lock for everything
 * dated before AHS payroll began — off-cycle ranges like 08/27 – 09/12 too.
 *
 * PH, US Office and Technician payroll each have their own cutoffs (one tab
 * each, migration 0518): a lock only stops changes for the employees on that
 * payroll.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ChevronDown, ChevronLeft, Clock, Loader2, Lock, LockOpen, Pencil, RotateCcw, Search, Trash2, X } from "lucide-react";
import { useSmartBack } from "@/hooks/useSmartBack";
import type { ModuleDef, SubModuleDef } from "@/lib/modules";
import { useAuth } from "@/lib/auth";
import { getCompanyUsers, getMyProfileAndCompanyIds, type ProfileRow } from "@/lib/supabase/users";
import { addDaysISO } from "@/lib/localDate";
import { ROLE_LABELS } from "@/lib/roleLabels";
import { formatLockPeriod, isPreAhsPeriod, listPayPeriods, payPeriodContaining, PRE_AHS_PERIOD, type PayPeriod } from "@/lib/payPeriods";
import {
  centralLocalToISO,
  deletePayrollPeriodLock,
  extendedUntil,
  extendPayrollPeriodReopen,
  formatCentral,
  getPayrollPeriodLockHistory,
  getPayrollPeriodLocks,
  isoToCentralLocal,
  isScopedReopen,
  lockStateOf,
  PAYROLL_LOCK_AREAS,
  PAYROLL_LOCK_GROUPS,
  payrollLockAreaLabel,
  payrollLockGroupLabel,
  payrollLockGroupOf,
  profilesWithPayrollData,
  relockPayrollPeriod,
  reopenPayrollPeriod,
  setPayrollPeriodLock,
  timeLeft,
  type PayrollLockArea,
  type PayrollLockGroup,
  type PayrollPeriodLock,
  type PayrollPeriodLockHistory,
  type ReopenScope,
} from "@/lib/supabase/payrollPeriodLocks";

const fmtDay = (iso: string) => `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`;
/** "09/13/2026 – 09/26/2026", or "Before 09/13/2026 (pre-AHS)". */
const periodText = (start: string, end: string) => formatLockPeriod(start, end, fmtDay);
const ACTION_LABEL: Record<PayrollPeriodLockHistory["action"], string> = {
  set: "Cutoff set",
  moved: "Cutoff moved",
  reopened: "Reopened",
  extended: "Extended",
  relocked: "Locked again",
  removed: "Cutoff removed",
};

type Person = { id: string; name: string; sub: string; active: boolean; role: string; canEditPayroll: boolean; group: PayrollLockGroup };

const TAB_KEY = "payrollLocks.tab";
const savedTab = (): PayrollLockGroup => {
  try {
    const v = localStorage.getItem(TAB_KEY);
    return PAYROLL_LOCK_GROUPS.some((g) => g.key === v) ? (v as PayrollLockGroup) : PAYROLL_LOCK_GROUPS[0].key;
  } catch {
    return PAYROLL_LOCK_GROUPS[0].key;
  }
};
const personName = (p: ProfileRow) => (p.display_name || "").trim() || p.email;

/** Who can be appointed to edit during a reopen: HR and Accounting people — by role (main or extra) or department. */
const PAYROLL_EDITOR_ROLES = new Set(["HR", "HR_MANAGER", "FINANCE", "ACCOUNTING_MANAGER"]);
const PAYROLL_EDITOR_DEPT = /^(hr|human resources?|hr department|accounting|finance)\b/i;
// The app's own role names (FINANCE shows as "Accounting"), else the code tidied up.
const prettyRole = (r: string) => ROLE_LABELS[r] ?? r.toLowerCase().split("_").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");

/** "Taxes, Paystubs · editors: Shin Seo · for: Zac Coisman" ("" when it covers everything). */
function scopeSummary(scope: ReopenScope, nameOf: (id: string) => string): string {
  if (!isScopedReopen(scope)) return "";
  const parts: string[] = [];
  parts.push(scope.areas.length ? scope.areas.map(payrollLockAreaLabel).join(", ") : "All areas");
  if (scope.editors.length) parts.push(`editors: ${scope.editors.map(nameOf).join(", ")}`);
  if (scope.employees.length) parts.push(`for: ${scope.employees.map(nameOf).join(", ")}`);
  return parts.join(" · ");
}

/**
 * A history entry made while reopened. Includes "moved" with an end time:
 * the database logs an edit that changes only the reason as "moved"
 * (setting a cutoff clears the reopen, so a real move never has one).
 */
const isReopenEntry = (h: PayrollPeriodLockHistory) =>
  h.action === "reopened" || h.action === "extended" || (h.action === "moved" && !!h.reopenedUntil);

const sameScope = (a: ReopenScope, b: ReopenScope) => {
  const key = (s: ReopenScope) => JSON.stringify([[...s.areas].sort(), [...s.editors].sort(), [...s.employees].sort()]);
  return key(a) === key(b);
};

/**
 * History entry id → minutes added, for each reopen that extended the one
 * before it. Migration 0491 logs those as "extended"; before it (and for
 * older rows) they're "reopened" — spotted here as a reopen of the same
 * period, straight after another (no relock between), with the same reason
 * and scope and a later end. `history` is newest first.
 */
function extensionMinutes(history: PayrollPeriodLockHistory[]): Map<string, number> {
  const out = new Map<string, number>();
  history.forEach((h, i) => {
    if (!isReopenEntry(h) || !h.reopenedUntil) return;
    const prev = history.slice(i + 1).find((p) => p.periodStart === h.periodStart && p.periodEnd === h.periodEnd);
    if (!prev || !isReopenEntry(prev) || !prev.reopenedUntil) return;
    const added = Math.round((Date.parse(h.reopenedUntil) - Date.parse(prev.reopenedUntil)) / 60_000);
    if (added <= 0) return;
    if (h.action === "extended" || ((h.reason ?? "") === (prev.reason ?? "") && sameScope(h.scope, prev.scope))) out.set(h.id, added);
  });
  return out;
}

/**
 * History entry id → what an edit of a running reopen changed, e.g.
 * "Areas: Paystubs → Paystubs, Taxes · Editors: Luida → Luida, Shin Seo".
 * An edit is a reopen of the same period made while the one before it was
 * still running (a new reopen can only be made once it's locked again).
 * Extensions are left to extensionMinutes. `history` is newest first.
 */
function reopenEdits(history: PayrollPeriodLockHistory[], nameOf: (id: string) => string, extensions: Map<string, number>): Map<string, string> {
  const out = new Map<string, string>();
  const list = (ids: string[], all: string, label: (id: string) => string) => (ids.length ? ids.map(label).join(", ") : all);
  history.forEach((h, i) => {
    if (!isReopenEntry(h) || !h.reopenedUntil || extensions.has(h.id)) return;
    const prev = history.slice(i + 1).find((p) => p.periodStart === h.periodStart && p.periodEnd === h.periodEnd);
    if (!prev || !isReopenEntry(prev) || !prev.reopenedUntil) return;
    if (Date.parse(prev.reopenedUntil) <= Date.parse(h.at)) return;
    const parts: string[] = [];
    const diff = (label: string, a: string[], b: string[], all: string, name: (id: string) => string) => {
      const before = list(a, all, name), after = list(b, all, name);
      if (JSON.stringify([...a].sort()) !== JSON.stringify([...b].sort())) parts.push(`${label}: ${before} → ${after}`);
    };
    diff("Areas", prev.scope.areas, h.scope.areas, "All areas", payrollLockAreaLabel);
    diff("Editors", prev.scope.editors, h.scope.editors, "anyone", nameOf);
    diff("For", prev.scope.employees, h.scope.employees, "all employees", nameOf);
    if ((prev.reason ?? "") !== (h.reason ?? "")) parts.push("reason changed");
    if (prev.reopenedUntil !== h.reopenedUntil) parts.push(`end moved from ${formatCentral(prev.reopenedUntil)}`);
    if (parts.length) out.set(h.id, parts.join(" · "));
  });
  return out;
}

const HISTORY_PAGE = 25;
const HISTORY_RANGES = [
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "7d", label: "Last 7 days" },
  { key: "30d", label: "Last 30 days" },
  { key: "all", label: "All time" },
  { key: "custom", label: "Pick dates" },
] as const;
type HistoryRange = (typeof HISTORY_RANGES)[number]["key"];

/** [from, to] Central Time days (YYYY-MM-DD), inclusive; "" = open. `today` is CT. */
function historyBounds(range: HistoryRange, today: string, from: string, to: string): [string, string] {
  switch (range) {
    case "today": return [today, today];
    case "yesterday": return [addDaysISO(today, -1), addDaysISO(today, -1)];
    case "7d": return [addDaysISO(today, -6), today];
    case "30d": return [addDaysISO(today, -29), today];
    case "all": return ["", ""];
    case "custom": return from && to && from > to ? [to, from] : [from, to];
  }
}

/** 135 → "2h 15m", 2 → "2m". */
const fmtMinutes = (m: number) => {
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  return [d && `${d}d`, h && `${h}h`, mm && `${mm}m`].filter(Boolean).join(" ") || "0m";
};

export function PayrollLocksPage({ mod, sub }: { mod: ModuleDef; sub: SubModuleDef }) {
  const navigate = useNavigate();
  const goBack = useSmartBack(() => navigate({ to: "/m/$module", params: { module: mod.slug } }));
  const { uid, role, extraRoles } = useAuth();
  const canManage = [role, ...extraRoles].some((r) => r === "ADMIN" || r === "SUPERADMIN" || r === "SUPERSUPERADMIN" || r === "IT");
  const [companyId, setCompanyId] = useState<string | null>(null);
  const [locks, setLocks] = useState<PayrollPeriodLock[]>([]);
  const [history, setHistory] = useState<PayrollPeriodLockHistory[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  // Which payroll's cutoffs are shown (remembered on this device).
  const [tab, setTab] = useState<PayrollLockGroup>(PAYROLL_LOCK_GROUPS[0].key);
  useEffect(() => { setTab(savedTab()); }, []);
  const pickTab = (g: PayrollLockGroup) => {
    setTab(g);
    try { localStorage.setItem(TAB_KEY, g); } catch { /* private mode */ }
  };

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (uid) void getMyProfileAndCompanyIds(uid).then((ids) => setCompanyId(ids?.companyId ?? null));
  }, [uid]);
  // Everyone, deactivated included, so History can still name them; the
  // pickers list active people only.
  useEffect(() => {
    getCompanyUsers()
      .then((rows) =>
        setPeople(
          rows
            .map((p) => ({
              id: p.id,
              name: personName(p),
              sub: prettyRole(p.role),
              active: !!p.is_active,
              role: prettyRole(p.role),
              canEditPayroll: [p.role, ...(p.extra_roles ?? [])].some((r) => PAYROLL_EDITOR_ROLES.has(r)) || PAYROLL_EDITOR_DEPT.test((p.department || "").trim()),
              group: payrollLockGroupOf({ assignedBranch: p.assigned_branch, role: p.role }),
            }))
            .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name))
        )
      )
      .catch((err) => console.error("payroll locks: people", err));
  }, []);
  const nameOf = useMemo(() => {
    const m = new Map(people.map((p) => [p.id, p.name]));
    return (id: string) => m.get(id) ?? "Unknown";
  }, [people]);

  const load = async () => {
    try {
      const [l, h] = await Promise.all([getPayrollPeriodLocks(), getPayrollPeriodLockHistory()]);
      setLocks(l);
      setHistory(h);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't load payroll locks.");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { void load(); }, []);

  // The next period (so its cutoff can be declared ahead), every period
  // so far, any locked period older than the picker's list, and the
  // pre-AHS row (everything before 09/13/2026), which sorts last.
  // This tab's locks. A lock from before migration 0518 has no payroll — it
  // covers all three, so it shows in every tab.
  const tabLocks = useMemo(() => locks.filter((l) => !l.grouped || l.group === tab), [locks, tab]);
  const ungrouped = locks.some((l) => !l.grouped);
  // History: this payroll's entries, plus the ones from before the split.
  const tabHistory = useMemo(() => history.filter((h) => h.group === null || h.group === tab), [history, tab]);
  const tabPeople = useMemo(() => people.filter((p) => p.group === tab), [people, tab]);
  const tabLabel = payrollLockGroupLabel(tab);
  // Tabs: a dot while one of the payroll's periods is reopened.
  const reopenedIn = (g: PayrollLockGroup) => locks.some((l) => (!l.grouped || l.group === g) && lockStateOf(l, now).kind === "reopened");

  const periods = useMemo(() => {
    const list = listPayPeriods();
    const next = list[0] ? payPeriodContaining(addDaysISO(list[0].end, 1)) : null;
    const all: PayPeriod[] = next ? [next, ...list] : [...list];
    all.push(PRE_AHS_PERIOD);
    for (const l of tabLocks) {
      if (!all.some((p) => p.start === l.periodStart && p.end === l.periodEnd)) all.push({ start: l.periodStart, end: l.periodEnd });
    }
    return all.sort((a, b) => b.start.localeCompare(a.start));
  }, [tabLocks]);
  // History shown: by the day it happened (Central Time), a page at a time.
  const [histRange, setHistRange] = useState<HistoryRange>("7d");
  const [histFrom, setHistFrom] = useState("");
  const [histTo, setHistTo] = useState("");
  const [histShown, setHistShown] = useState(HISTORY_PAGE);
  useEffect(() => { setHistShown(HISTORY_PAGE); }, [tab, histRange, histFrom, histTo]);
  const today = isoToCentralLocal(now.toISOString()).slice(0, 10);
  const [rangeFrom, rangeTo] = historyBounds(histRange, today, histFrom, histTo);
  const shownHistory = useMemo(
    () => tabHistory.filter((h) => {
      const day = isoToCentralLocal(h.at).slice(0, 10);
      return (!rangeFrom || day >= rangeFrom) && (!rangeTo || day <= rangeTo);
    }),
    [tabHistory, rangeFrom, rangeTo],
  );
  const extensions = useMemo(() => extensionMinutes(tabHistory), [tabHistory]);
  const edits = useMemo(() => reopenEdits(tabHistory, nameOf, extensions), [tabHistory, nameOf, extensions]);
  const lockFor = (p: PayPeriod) => tabLocks.find((l) => l.periodStart === p.start && l.periodEnd === p.end) ?? null;
  // Periods a reopen can also be applied to: cutoff passed (locked, or already reopened).
  const reopenable: OtherPeriod[] = periods.flatMap((p) => {
    const l = lockFor(p);
    const kind = lockStateOf(l, now).kind;
    return l && (kind === "locked" || kind === "reopened") ? [{ lockId: l.id, start: p.start, end: p.end, running: kind === "reopened" }] : [];
  });
  const periodLabel = (lockId: string) => {
    const l = locks.find((x) => x.id === lockId);
    return l ? periodText(l.periodStart, l.periodEnd) : "?";
  };

  const run = async (fn: () => Promise<void>) => {
    try {
      await fn();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save.");
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      <main className="flex-1 max-w-[1200px] mx-auto w-full px-4 sm:px-6 py-8">
        <div className="flex flex-wrap items-center gap-3 mb-2">
          <button type="button" onClick={goBack} className="btn hover:bg-white/15" aria-label="Back"><ChevronLeft className="h-4 w-4" /></button>
          <div className="flex-1 min-w-[14rem]">
            <h1 className="text-2xl font-bold">{sub.title}</h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              Declare each pay period's payroll cutoff (Central Time), separately for PH, US Office and Technician payroll. After it passes, nothing in that
              period can be changed for the employees on that payroll: hours, attendance, includables, reimbursements, custom and tax lines, Done marks,
              mileage, PTO, rates or paystubs dated in it. Internal Notes stay open.
              {!canManage && " Only Admin and SuperAdmin can change cutoffs."}
            </p>
          </div>
        </div>

        <div role="tablist" aria-label="Payroll" className="mt-4 flex flex-wrap gap-1 border-b border-white/10">
          {PAYROLL_LOCK_GROUPS.map((g) => {
            const on = g.key === tab;
            return (
              <button
                key={g.key}
                type="button"
                role="tab"
                aria-selected={on}
                title={g.hint}
                onClick={() => pickTab(g.key)}
                className={`-mb-px inline-flex items-center gap-2 border-b-2 px-4 py-2 text-sm font-medium transition-colors ${on ? "border-blue-500 text-white" : "border-transparent text-muted-foreground hover:text-slate-200"}`}
              >
                {g.label}
                {reopenedIn(g.key) && <span className="h-1.5 w-1.5 rounded-full bg-amber-400" title="A period is reopened" />}
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">
          {PAYROLL_LOCK_GROUPS.find((g) => g.key === tab)?.hint}.
          {tabPeople.length > 0 && ` ${tabPeople.filter((p) => p.active).length} active employee${tabPeople.filter((p) => p.active).length === 1 ? "" : "s"}.`}
        </p>
        {ungrouped && (
          <p className="mt-2 text-xs text-amber-200 bg-amber-500/10 border border-amber-500/30 rounded-md px-3 py-2">
            Run migration 0518 in the Supabase SQL Editor to give each payroll its own cutoffs. Until then, a cutoff here applies to all three payrolls.
          </p>
        )}

        {error && <p className="mt-4 text-sm text-red-300 bg-red-500/10 border border-red-500/30 rounded-md px-3 py-2">{error}</p>}

        {loading ? (
          <div className="mt-8 flex justify-center"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
        ) : (
          <div className="panel mt-4 overflow-x-auto p-0">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-white/10 text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                  <th className="px-4 py-2.5">Pay period</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Cutoff (Central Time)</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {periods.map((p) => (
                  <PeriodRow
                    key={`${tab}:${p.start}`}
                    period={p}
                    lock={lockFor(p)}
                    groupLabel={tabLabel}
                    now={now}
                    people={people}
                    employeePeople={tabPeople}
                    nameOf={nameOf}
                    canManage={canManage && !!companyId}
                    onSet={(iso, allPayrolls) => run(async () => {
                      // This tab's payroll first, so a failure on another doesn't hide that this one saved.
                      const groups = allPayrolls ? [tab, ...PAYROLL_LOCK_GROUPS.map((g) => g.key).filter((g) => g !== tab)] : [tab];
                      for (const g of groups) await setPayrollPeriodLock(companyId!, p.start, p.end, iso, g);
                    })}
                    otherPeriods={reopenable.filter((o) => o.start !== p.start)}
                    onReopen={(targets, reason, scope) => run(async () => {
                      // One period at a time, so a failure says which ones already went through.
                      const done: string[] = [];
                      for (const t of targets) {
                        try {
                          await reopenPayrollPeriod(t.id, t.until, reason, scope);
                          done.push(t.id);
                        } catch (err) {
                          const msg = err instanceof Error ? err.message : "Couldn't save.";
                          throw new Error(`${periodLabel(t.id)}: ${msg}${done.length ? ` (already saved: ${done.map(periodLabel).join(", ")})` : ""}`);
                        }
                      }
                    })}
                    onExtend={(id, until) => run(() => extendPayrollPeriodReopen(id, until))}
                    onRelock={(id) => run(() => relockPayrollPeriod(id))}
                    onRemove={(id) => run(() => deletePayrollPeriodLock(id))}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="panel mt-6">
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <h2 className="text-sm font-semibold mr-2">History · {tabLabel}</h2>
            <div className="flex flex-wrap gap-1">
              {HISTORY_RANGES.map((r) => (
                <button
                  key={r.key}
                  type="button"
                  onClick={() => {
                    setHistRange(r.key);
                    // Pick dates starts on today, so one day is a single pick away.
                    if (r.key === "custom" && !histFrom && !histTo) { setHistFrom(today); setHistTo(today); }
                  }}
                  className={`rounded-md border px-2 py-0.5 text-[11px] ${histRange === r.key ? "border-blue-400/50 bg-blue-500/15 text-blue-200" : "border-white/10 text-muted-foreground hover:bg-white/5"}`}
                >
                  {r.label}
                </button>
              ))}
            </div>
            {histRange === "custom" && (
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <input type="date" value={histFrom} max={today} onChange={(e) => setHistFrom(e.target.value)} aria-label="From" className="glass-input text-xs py-0.5 px-1.5 rounded-md" />
                to
                <input type="date" value={histTo} max={today} onChange={(e) => setHistTo(e.target.value)} aria-label="To" className="glass-input text-xs py-0.5 px-1.5 rounded-md" />
              </div>
            )}
            <span className="ml-auto text-[11px] text-muted-foreground">
              {shownHistory.length} change{shownHistory.length === 1 ? "" : "s"}{histRange === "all" ? "" : " · Central Time days"}
            </span>
          </div>
          {shownHistory.length === 0 ? (
            <p className="text-xs text-muted-foreground">{tabHistory.length === 0 ? "No cutoff changes yet." : "No cutoff changes in these dates."}</p>
          ) : (
            <>
            <ul className="divide-y divide-white/5 text-xs">
              {shownHistory.slice(0, histShown).map((h) => {
                const isReopen = isReopenEntry(h);
                const scope = isReopen ? scopeSummary(h.scope, nameOf) : "";
                const added = extensions.get(h.id);
                const edit = edits.get(h.id);
                return (
                  <li key={h.id} className="py-2 flex flex-wrap gap-x-3 gap-y-0.5">
                    {added ? (
                      <span className="font-semibold text-sky-300">Extended +{fmtMinutes(added)}</span>
                    ) : edit ? (
                      <span className="font-semibold text-violet-300" title={edit}>Reopen changed</span>
                    ) : (
                      <span className="font-semibold text-slate-200">{ACTION_LABEL[h.action]}</span>
                    )}
                    <span className="text-muted-foreground">{periodText(h.periodStart, h.periodEnd)}</span>
                    {h.group === null && (
                      <span className="rounded bg-white/5 px-1.5 text-[10px] text-muted-foreground" title="Logged before each payroll had its own cutoff">All payrolls</span>
                    )}
                    {isReopen && h.reopenedUntil ? (
                      <span>until {formatCentral(h.reopenedUntil)}{h.reason ? ` · “${h.reason}”` : ""}{scope ? <span className="text-amber-200/90"> · {scope}</span> : null}</span>
                    ) : h.lockAt && h.action !== "removed" && h.action !== "relocked" ? (
                      <span>cutoff {formatCentral(h.lockAt)}</span>
                    ) : null}
                    <span className="ml-auto text-muted-foreground">
                      {h.byName || "Unknown"} · {new Date(h.at).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })}
                    </span>
                    {edit && <span className="basis-full text-violet-200/90">Changed — {edit}</span>}
                  </li>
                );
              })}
            </ul>
            {shownHistory.length > histShown && (
              <div className="mt-2 flex items-center gap-3 text-[11px] text-muted-foreground">
                <button type="button" onClick={() => setHistShown((n) => n + HISTORY_PAGE)} className="btn text-xs px-2.5 py-1">
                  Show {Math.min(HISTORY_PAGE, shownHistory.length - histShown)} more
                </button>
                Showing {histShown} of {shownHistory.length}
              </div>
            )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}

/** Quick picks for Extend, in minutes. */
const EXTEND_PRESETS = [
  { label: "+15m", minutes: 15 },
  { label: "+30m", minutes: 30 },
  { label: "+1h", minutes: 60 },
  { label: "+2h", minutes: 120 },
];

type OtherPeriod = { lockId: string; start: string; end: string; running: boolean };

function PeriodRow({ period, lock, groupLabel, now, people, employeePeople, nameOf, canManage, otherPeriods, onSet, onReopen, onExtend, onRelock, onRemove }: {
  period: PayPeriod;
  /** Other periods whose cutoff has passed — offered under "Also apply to". */
  otherPeriods: OtherPeriod[];
  lock: PayrollPeriodLock | null;
  /** "PH Payroll", … — the tab this row is on. */
  groupLabel: string;
  now: Date;
  people: Person[];
  /** The employees on this payroll — offered under "Whose payroll". */
  employeePeople: Person[];
  nameOf: (id: string) => string;
  canManage: boolean;
  /** `allPayrolls`: set the same cutoff for PH, US Office and Technician. */
  onSet: (iso: string, allPayrolls: boolean) => Promise<void>;
  /** This row's lock first, then any periods ticked under "Also apply to". */
  onReopen: (targets: { id: string; until: string }[], reason: string, scope: ReopenScope) => Promise<void>;
  onExtend: (id: string, until: string) => Promise<void>;
  onRelock: (id: string) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
}) {
  const state = lockStateOf(lock, now);
  const [cutoff, setCutoff] = useState(lock ? isoToCentralLocal(lock.lockAt) : "");
  const [allPayrolls, setAllPayrolls] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [until, setUntil] = useState("");
  const [reason, setReason] = useState("");
  const [areas, setAreas] = useState<Set<PayrollLockArea>>(new Set());
  const [editors, setEditors] = useState<string[]>([]);
  const [employees, setEmployees] = useState<string[]>([]);
  const [alsoIds, setAlsoIds] = useState<string[]>([]);
  const [extending, setExtending] = useState(false);
  const [extHours, setExtHours] = useState("");
  const [extMins, setExtMins] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setCutoff(lock ? isoToCentralLocal(lock.lockAt) : ""); }, [lock?.lockAt]);
  // Deactivated people still on this period's payroll (hours, lines, marks…
  // dated in it) — "Whose payroll" lists them with the active ones.
  const whosePeople = lock?.grouped ? employeePeople : people;
  const [inPayroll, setInPayroll] = useState<Set<string>>(new Set());
  const [inPayrollLoading, setInPayrollLoading] = useState(false);
  const deactivatedKey = whosePeople.filter((p) => !p.active).map((p) => p.id).join(",");
  useEffect(() => {
    if (!reopening || !deactivatedKey) return;
    let cancelled = false;
    setInPayrollLoading(true);
    profilesWithPayrollData(period.start, period.end, deactivatedKey.split(","))
      .then((ids) => { if (!cancelled) setInPayroll(ids); })
      .catch((err) => console.error("payroll locks: deactivated on payroll", err))
      .finally(() => { if (!cancelled) setInPayrollLoading(false); });
    return () => { cancelled = true; };
  }, [reopening, deactivatedKey, period.start, period.end]);
  const resetExtend = () => { setExtending(false); setExtHours(""); setExtMins(""); };
  // Edit = the Reopen form, filled with the running reopen, saved over it.
  const editingRunning = reopening && state.kind === "reopened";
  const startEdit = () => {
    if (state.kind !== "reopened") return;
    resetExtend();
    setUntil(isoToCentralLocal(state.until));
    setReason(state.reason ?? "");
    setAreas(new Set(state.scope.areas));
    setEditors([...state.scope.editors]);
    setEmployees([...state.scope.employees]);
    setReopening(true);
  };
  const sortedKey = (xs: readonly string[]) => JSON.stringify([...xs].sort());
  // The time box shows minutes only — an untouched end time keeps its exact stored value.
  const untilKept = editingRunning && until === isoToCentralLocal(state.until);
  const untilToSave = () => (untilKept && state.kind === "reopened" ? state.until : centralLocalToISO(until));
  const editUnchanged =
    untilKept &&
    alsoIds.length === 0 &&
    state.kind === "reopened" &&
    reason.trim() === (state.reason ?? "").trim() &&
    sortedKey([...areas]) === sortedKey(state.scope.areas) &&
    sortedKey(editors) === sortedKey(state.scope.editors) &&
    sortedKey(employees) === sortedKey(state.scope.employees);
  // Whole hours / minutes only; blank = 0.
  const toInt = (v: string) => (/^\d+$/.test(v.trim()) ? Number(v.trim()) : v.trim() === "" ? 0 : NaN);
  const extMinutes = toInt(extHours) * 60 + toInt(extMins);
  const extValid = Number.isFinite(extMinutes) && extMinutes > 0;

  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); } finally { setBusy(false); }
  };
  const cutoffChanged = !!cutoff && (!lock || isoToCentralLocal(lock.lockAt) !== cutoff);
  const lockingNow = cutoffChanged && Date.parse(centralLocalToISO(cutoff)) <= now.getTime();
  const resetReopen = () => { setReopening(false); setUntil(""); setReason(""); setAreas(new Set()); setEditors([]); setEmployees([]); setAlsoIds([]); };
  const toggleArea = (a: PayrollLockArea) => setAreas((prev) => {
    const next = new Set(prev);
    if (next.has(a)) next.delete(a); else next.add(a);
    // Every area ticked = all areas.
    return next.size === PAYROLL_LOCK_AREAS.length ? new Set() : next;
  });

  const scopeText = state.kind === "reopened" ? scopeSummary(state.scope, nameOf) : "";
  const badge =
    state.kind === "locked" ? <span className="inline-flex items-center gap-1 rounded-full bg-red-500/15 px-2 py-0.5 text-[11px] font-semibold text-red-300"><Lock className="h-3 w-3" /> Locked</span>
    : state.kind === "reopened" ? <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-300" title={state.reason ?? undefined}><LockOpen className="h-3 w-3" /> {scopeText ? "Partly reopened" : "Reopened"} · {timeLeft(state.until, now)} left</span>
    : state.kind === "scheduled" ? <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/15 px-2 py-0.5 text-[11px] font-semibold text-sky-300"><Clock className="h-3 w-3" /> Locks in {timeLeft(state.lockAt, now)}</span>
    : <span className="text-[11px] text-muted-foreground">No cutoff declared</span>;

  return (
    <>
      <tr className="border-b border-white/5 align-middle">
        <td className="px-4 py-2.5 font-medium">
          <span className="whitespace-nowrap">{periodText(period.start, period.end)}</span>
          {isPreAhsPeriod(period.start, period.end) && (
            <p className="mt-0.5 max-w-[16rem] text-[10px] font-normal text-muted-foreground">
              Everything dated on or before {fmtDay(period.end)}, custom ranges included (pay before AHS payroll).
            </p>
          )}
        </td>
        <td className="px-4 py-2.5">
          <span className="whitespace-nowrap">{badge}</span>
          {state.kind === "reopened" && (
            <>
              <p className="mt-0.5 max-w-[28rem] break-words text-[10px] text-muted-foreground">until {formatCentral(state.until)}{state.reason ? ` · ${state.reason}` : ""}</p>
              {scopeText && <p className="mt-0.5 max-w-[28rem] break-words text-[10px] text-amber-200/90">Only: {scopeText}</p>}
            </>
          )}
        </td>
        <td className="px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="datetime-local"
              value={cutoff}
              disabled={!canManage || busy}
              onChange={(e) => setCutoff(e.target.value)}
              className="glass-input text-sm py-1 px-2 rounded-md"
            />
            <span className="text-[11px] text-muted-foreground">CT</span>
            {canManage && cutoffChanged && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  const what = allPayrolls ? "every payroll" : groupLabel;
                  if (lockingNow && !confirm(`That time has already passed, so ${periodText(period.start, period.end)} locks right away for ${what}. Continue?`)) return;
                  if (allPayrolls && !lockingNow && !confirm(`Set this cutoff for PH, US Office and Technician payroll? It replaces their own cutoffs (and ends any reopen) for ${periodText(period.start, period.end)}.`)) return;
                  void act(async () => { await onSet(centralLocalToISO(cutoff), allPayrolls); setAllPayrolls(false); });
                }}
                className="btn text-xs px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : lock ? "Save new cutoff" : "Set cutoff"}
              </button>
            )}
          </div>
          {canManage && cutoffChanged && (
            <label className="mt-1 inline-flex items-center gap-1.5 text-[11px] text-muted-foreground cursor-pointer">
              <input type="checkbox" checked={allPayrolls} onChange={(e) => setAllPayrolls(e.target.checked)} className="accent-blue-500" />
              Same cutoff for all 3 payrolls
            </label>
          )}
          {lock && <p className="mt-0.5 text-[10px] text-muted-foreground">{formatCentral(lock.lockAt)}{lock.updatedByName ? ` · set by ${lock.updatedByName}` : ""}</p>}
        </td>
        <td className="px-4 py-2.5 text-right whitespace-nowrap">
          {canManage && lock && (
            <div className="inline-flex items-center gap-1.5">
              {state.kind === "locked" && (
                <button type="button" disabled={busy} onClick={() => setReopening((v) => !v)} className="btn text-xs px-2.5 py-1 flex items-center gap-1 disabled:opacity-50">
                  <LockOpen className="h-3.5 w-3.5" /> Reopen
                </button>
              )}
              {state.kind === "reopened" && (
                <>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => (editingRunning ? resetReopen() : startEdit())}
                    title="Change who can edit, whose payroll, the areas, reason or end time — without locking it in between"
                    className="btn text-xs px-2.5 py-1 flex items-center gap-1 disabled:opacity-50"
                  >
                    <Pencil className="h-3.5 w-3.5" /> Edit
                  </button>
                  <button type="button" disabled={busy} onClick={() => { resetReopen(); setExtending((v) => !v); }} title="Add time to this reopen — same reason, areas and people" className="btn text-xs px-2.5 py-1 flex items-center gap-1 disabled:opacity-50">
                    <Clock className="h-3.5 w-3.5" /> Extend
                  </button>
                  <button type="button" disabled={busy} onClick={() => void act(() => onRelock(lock.id))} className="btn text-xs px-2.5 py-1 flex items-center gap-1 disabled:opacity-50">
                    <RotateCcw className="h-3.5 w-3.5" /> Lock now
                  </button>
                </>
              )}
              <button
                type="button"
                disabled={busy}
                title="Remove this period's cutoff"
                onClick={() => { if (confirm(`Remove the ${lock.grouped ? `${groupLabel} ` : ""}cutoff for ${periodText(period.start, period.end)}? The period becomes editable again${lock.grouped ? ` for ${groupLabel}` : ""}.`)) void act(() => onRemove(lock.id)); }}
                className="text-muted-foreground hover:text-red-300 p-1 disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          )}
        </td>
      </tr>
      {extending && lock && state.kind === "reopened" && (
        <tr className="border-b border-white/5 bg-white/[0.02]">
          <td colSpan={4} className="px-4 py-3">
            <div className="flex flex-wrap items-end gap-3">
              <div className="flex flex-col gap-1 text-[11px] text-muted-foreground">
                Add time
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    inputMode="numeric"
                    value={extHours}
                    onChange={(e) => setExtHours(e.target.value)}
                    placeholder="0"
                    aria-label="Hours to add"
                    className="glass-input w-16 text-sm py-1 px-2 rounded-md"
                  />
                  <span>h</span>
                  <input
                    type="number"
                    min={0}
                    max={59}
                    inputMode="numeric"
                    value={extMins}
                    onChange={(e) => setExtMins(e.target.value)}
                    placeholder="0"
                    aria-label="Minutes to add"
                    className="glass-input w-16 text-sm py-1 px-2 rounded-md"
                  />
                  <span>m</span>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 pb-0.5">
                {EXTEND_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => { setExtHours(String(Math.floor(p.minutes / 60))); setExtMins(String(p.minutes % 60)); }}
                    className={`rounded-md border px-2 py-1 text-xs ${extMinutes === p.minutes ? "border-amber-400/50 bg-amber-500/10 text-amber-200" : "border-white/10 hover:bg-white/5"}`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2 pb-0.5">
                <button
                  type="button"
                  disabled={busy || !extValid}
                  onClick={() => void act(async () => {
                    // The page clock ticks every 30s — it may have ended since.
                    if (Date.parse(state.until) <= Date.now()) {
                      alert("This reopen has already ended, so it can't be extended. Use Reopen instead.");
                      resetExtend();
                      return;
                    }
                    await onExtend(lock.id, extendedUntil(state.until, extMinutes));
                    resetExtend();
                  })}
                  className="btn text-xs px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white disabled:opacity-50"
                >
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Extend"}
                </button>
                <button type="button" onClick={resetExtend} className="btn text-xs px-3 py-1.5">Cancel</button>
              </div>
            </div>
            <p className="mt-2 text-[11px] text-muted-foreground">
              {extValid
                ? <>Stays open until <span className="text-amber-200">{formatCentral(extendedUntil(state.until, extMinutes))}</span> (now {formatCentral(state.until)}). Same reason, areas and people.</>
                : <>Ends {formatCentral(state.until)}. Enter whole hours and/or minutes to add.</>}
            </p>
          </td>
        </tr>
      )}
      {reopening && lock && (state.kind === "locked" || state.kind === "reopened") && (
        <tr className="border-b border-white/5 bg-white/[0.02]">
          <td colSpan={4} className="px-4 py-3 space-y-3">
            {editingRunning && (
              <p className="text-[11px] text-violet-200/90">Editing the running reopen — it stays open while you change it. Saving replaces its end time, reason, areas and people.</p>
            )}
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1 text-[11px] text-muted-foreground">
                Reopen until (CT)
                <input type="datetime-local" value={until} onChange={(e) => setUntil(e.target.value)} className="glass-input text-sm py-1 px-2 rounded-md" />
              </label>
              <label className="flex flex-1 min-w-[16rem] flex-col gap-1 text-[11px] text-muted-foreground">
                Reason (required)
                <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. late timecard correction for J. Smith" className="glass-input text-sm py-1 px-2 rounded-md" />
              </label>
            </div>

            <div>
              <p className="text-[11px] text-muted-foreground mb-1.5">What to unlock <span className="opacity-70">— none ticked = everything</span></p>
              <div className="flex flex-wrap gap-1.5">
                <label className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs cursor-pointer ${areas.size === 0 ? "border-amber-400/50 bg-amber-500/10 text-amber-200" : "border-white/10 hover:bg-white/5"}`}>
                  <input type="checkbox" checked={areas.size === 0} onChange={() => setAreas(new Set())} className="accent-amber-500" />
                  All areas
                </label>
                {PAYROLL_LOCK_AREAS.map((a) => (
                  <label key={a.key} title={a.hint} className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs cursor-pointer ${areas.has(a.key) ? "border-amber-400/50 bg-amber-500/10 text-amber-200" : "border-white/10 hover:bg-white/5"}`}>
                    <input type="checkbox" checked={areas.has(a.key)} onChange={() => toggleArea(a.key)} className="accent-amber-500" />
                    {a.label}
                  </label>
                ))}
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <PeoplePicker
                label="Who can edit"
                emptyText="Everyone with normal access — or appoint HR / Accounting people"
                people={people.filter((p) => p.active && p.canEditPayroll)}
                selected={editors}
                onChange={setEditors}
                nameOf={nameOf}
              />
              <PeoplePicker
                label="Whose payroll"
                emptyText={lock.grouped ? `All employees on ${groupLabel}` : "All employees"}
                people={whosePeople}
                allowDeactivated
                alwaysShow={inPayroll}
                alwaysShowNote={inPayrollLoading ? "Checking deactivated people on this payroll…" : inPayroll.size ? `Includes ${inPayroll.size} deactivated ${inPayroll.size === 1 ? "person" : "people"} with pay data in this period` : ""}
                selected={employees}
                onChange={setEmployees}
                nameOf={nameOf}
              />
            </div>

            {otherPeriods.length > 0 && (
              <div>
                <p className="text-[11px] text-muted-foreground mb-1.5">
                  Also apply to <span className="opacity-70">— reopen these periods too, with the same end time, reason, areas and people</span>
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {otherPeriods.map((o) => {
                    const on = alsoIds.includes(o.lockId);
                    return (
                      <label
                        key={o.lockId}
                        title={o.running ? "Already reopened — saving replaces its current reopen" : "Locked"}
                        className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs cursor-pointer ${on ? "border-amber-400/50 bg-amber-500/10 text-amber-200" : "border-white/10 hover:bg-white/5"}`}
                      >
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={() => setAlsoIds((prev) => (prev.includes(o.lockId) ? prev.filter((x) => x !== o.lockId) : [...prev, o.lockId]))}
                          className="accent-amber-500"
                        />
                        {periodText(o.start, o.end)}
                        {o.running ? <LockOpen className="h-3 w-3 text-amber-300" /> : <Lock className="h-3 w-3 opacity-60" />}
                      </label>
                    );
                  })}
                  {otherPeriods.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setAlsoIds(alsoIds.length === otherPeriods.length ? [] : otherPeriods.map((o) => o.lockId))}
                      className="rounded-md border border-white/10 px-2 py-1 text-xs hover:bg-white/5"
                    >
                      {alsoIds.length === otherPeriods.length ? "Clear" : "Select all"}
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy || !until || !reason.trim() || editUnchanged || Date.parse(centralLocalToISO(until || "1970-01-01T00:00")) <= now.getTime()}
                onClick={() => void act(async () => {
                  const others = otherPeriods.filter((o) => alsoIds.includes(o.lockId));
                  const replacing = others.filter((o) => o.running);
                  if (
                    replacing.length &&
                    !confirm(`${replacing.map((o) => periodText(o.start, o.end)).join(", ")} ${replacing.length === 1 ? "is" : "are"} already reopened. Replace ${replacing.length === 1 ? "its" : "their"} end time, reason, areas and people with these?`)
                  ) return;
                  // Other periods get the typed end time; only this row keeps its exact stored one.
                  await onReopen(
                    [{ id: lock.id, until: untilToSave() }, ...others.map((o) => ({ id: o.lockId, until: centralLocalToISO(until) }))],
                    reason,
                    { areas: [...areas], editors, employees },
                  );
                  resetReopen();
                })}
                className="btn text-xs px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white disabled:opacity-50"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : `${editingRunning ? "Save changes" : "Reopen"}${alsoIds.length ? ` (${alsoIds.length + 1} periods)` : ""}`}
              </button>
              <button type="button" onClick={resetReopen} className="btn text-xs px-3 py-1.5">Cancel</button>
              <span className="text-[11px] text-muted-foreground">
                {scopeSummary({ areas: [...areas], editors, employees }, nameOf) || "Reopens everything, for everyone."}
              </span>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

/**
 * Search + checkbox list, grouped by role (each group has its
 * own tick-all), with Select all. Picked people show as chips (a count when
 * many). Empty = everyone.
 */
function PeoplePicker({ label, emptyText, people: everyone, selected, onChange, nameOf, allowDeactivated = false, alwaysShow, alwaysShowNote }: {
  label: string;
  emptyText: string;
  people: Person[];
  selected: string[];
  onChange: (ids: string[]) => void;
  nameOf: (id: string) => string;
  /** Deactivated people can be picked too (their last payroll may still need fixing) — behind "Show deactivated", or by searching their name. */
  allowDeactivated?: boolean;
  /** Deactivated people listed with the active ones anyway — still on this period's payroll. */
  alwaysShow?: ReadonlySet<string>;
  /** A line under the box about `alwaysShow` ("Includes 2 deactivated…"). */
  alwaysShowNote?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [showDeactivated, setShowDeactivated] = useState(false);
  const listed = (p: Person) => p.active || (allowDeactivated && !!alwaysShow?.has(p.id));
  const deactivatedCount = allowDeactivated ? everyone.filter((p) => !listed(p)).length : 0;
  const people = useMemo(
    () => everyone.filter((p) => listed(p) || (allowDeactivated && (showDeactivated || q.trim() !== "" || selected.includes(p.id)))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [everyone, allowDeactivated, alwaysShow, showDeactivated, q, selected]
  );
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const picked = useMemo(() => new Set(selected), [selected]);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return needle ? people.filter((p) => p.name.toLowerCase().includes(needle) || p.sub.toLowerCase().includes(needle)) : people;
  }, [people, q]);
  const groups = useMemo(() => {
    const m = new Map<string, Person[]>();
    for (const p of shown) {
      const k = p.role || "Other";
      (m.get(k) ?? m.set(k, []).get(k)!).push(p);
    }
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [shown]);

  const setMany = (ids: string[], on: boolean) => {
    const next = new Set(picked);
    for (const id of ids) { if (on) next.add(id); else next.delete(id); }
    onChange([...next]);
  };
  const toggle = (id: string) => setMany([id], !picked.has(id));
  const allShownIds = shown.map((p) => p.id);
  const allShownPicked = allShownIds.length > 0 && allShownIds.every((id) => picked.has(id));

  return (
    <div ref={ref}>
      <p className="text-[11px] text-muted-foreground mb-1.5">{label}</p>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="glass-input w-full min-h-[2.1rem] rounded-md px-2 py-1 text-left text-xs flex flex-wrap items-center gap-1"
      >
        {selected.length === 0 ? (
          <span className="text-muted-foreground">{emptyText}</span>
        ) : selected.length > 4 ? (
          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-200">{selected.length} people picked</span>
        ) : (
          selected.map((id) => (
            <span key={id} className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-200">
              {nameOf(id)}
              <span
                role="button"
                tabIndex={0}
                aria-label={`Remove ${nameOf(id)}`}
                onClick={(e) => { e.stopPropagation(); toggle(id); }}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); toggle(id); } }}
                className="opacity-70 hover:opacity-100"
              >
                <X className="h-3 w-3" />
              </span>
            </span>
          ))
        )}
        <ChevronDown className="ml-auto h-3.5 w-3.5 text-muted-foreground" />
      </button>
      {alwaysShowNote && <p className="mt-1 text-[10px] text-amber-300/80">{alwaysShowNote}</p>}
      {open && (
        // In the flow, not absolute: the table's panel scrolls and would clip a popup.
        <div className="mt-1 w-full rounded-md border border-white/10 bg-slate-900 shadow-xl">
          <div className="flex items-center gap-1.5 border-b border-white/10 px-2 py-1.5">
            <Search className="h-3.5 w-3.5 text-muted-foreground" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or role" className="w-full bg-transparent text-xs outline-none" />
          </div>
          <div className="flex flex-wrap items-center gap-2 border-b border-white/10 px-3 py-1.5 text-[11px]">
            <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-slate-200">
              <input type="checkbox" checked={allShownPicked} onChange={() => setMany(allShownIds, !allShownPicked)} className="accent-amber-500" />
              Select all{q.trim() ? " shown" : ""} ({allShownIds.length})
            </label>
            {selected.length > 0 && (
              <button type="button" onClick={() => onChange([])} className="text-muted-foreground hover:text-slate-200">Clear ({selected.length})</button>
            )}
            {deactivatedCount > 0 && (
              <label className="ml-auto inline-flex cursor-pointer items-center gap-1.5 text-muted-foreground" title="Deactivated accounts — e.g. to fix a final paycheck. Searching a name finds them too.">
                <input type="checkbox" checked={showDeactivated} onChange={(e) => setShowDeactivated(e.target.checked)} className="accent-amber-500" />
                Show deactivated ({deactivatedCount})
              </label>
            )}
          </div>
          <div className="max-h-72 overflow-y-auto py-1 text-xs">
            {groups.length === 0 && <p className="px-3 py-2 text-muted-foreground">No one matches.</p>}
            {groups.map(([group, members]) => {
              const ids = members.map((m) => m.id);
              const n = ids.filter((id) => picked.has(id)).length;
              return (
                <div key={group}>
                  {/* One group only: Select all above already does what its header would. */}
                  {groups.length > 1 && <label className="sticky top-0 z-10 flex cursor-pointer items-center gap-2 bg-slate-800/95 px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-300">
                    <input
                      type="checkbox"
                      checked={n === ids.length}
                      ref={(el) => { if (el) el.indeterminate = n > 0 && n < ids.length; }}
                      onChange={() => setMany(ids, n !== ids.length)}
                      className="accent-amber-500"
                    />
                    {group}
                    <span className="ml-auto font-normal normal-case text-muted-foreground">{n ? `${n} / ` : ""}{ids.length}</span>
                  </label>}
                  {members.map((p) => (
                    <label key={p.id} className="flex cursor-pointer items-center gap-2 py-1.5 pl-7 pr-3 hover:bg-white/5">
                      <input type="checkbox" checked={picked.has(p.id)} onChange={() => toggle(p.id)} className="accent-amber-500" />
                      <span className="flex-1 min-w-0 truncate">{p.name}</span>
                      {!p.active && (
                        <span className={`shrink-0 text-[10px] ${alwaysShow?.has(p.id) ? "text-amber-300/80" : "text-slate-500"}`}>
                          {alwaysShow?.has(p.id) ? "deactivated · on this payroll" : "deactivated"}
                        </span>
                      )}
                    </label>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
