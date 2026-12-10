import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Download, Loader2, MessageSquareWarning, Search } from "lucide-react";
import { toast } from "sonner";
import { getPayrollReviewBreakdowns, getPayrollReviewBreakdownsForProfile, getPayrollReviewPeriods, reviewBreakdownTotal, type PayrollReviewAmounts, type PayrollReviewBreakdown } from "@/lib/supabase/payrollReviewBreakdowns";
import { getPayrollReviewDatesByPeriod, getPayrollReviewMarks, getPayrollReviewMarksForProfile, type PayrollReviewMark } from "@/lib/supabase/payrollReviewMarks";
import { getTechCustomPayItems, type TechCustomPayItem } from "@/lib/supabase/techPayroll";
import { getPayrollNotesForPeriod, getPayrollNotesForProfile, savePayrollNote, type PayrollNote } from "@/lib/supabase/payrollNotes";
import { createNotification } from "@/lib/supabase/notifications";
import { getTechTaxLinesForPeriod, getTechTaxLinesForProfile, taxLineAmount, type TechTaxLine } from "@/lib/supabase/techTaxLines";
import { isPayPeriod as isBiweeklyPayPeriod } from "@/lib/payPeriods";

export interface PayrollHistoryRun {
  id: string;
  period_start: string;
  period_end: string;
  status: string;
  generated_at: string | null;
}

export interface PayrollHistoryLineItem {
  payroll_run_id: string;
  profile_id: string;
  hours_worked: number;
  overtime_hours: number;
  hourly_rate: number;
  regular_pay: number;
  overtime_pay: number;
  gross_pay: number;
  /** gross + reimbursements − deductions − tax (migration 0393); equals gross when there are no adjustments. */
  net_pay?: number | null;
  currency: string;
  extra_pay: number;
  notes: string | null;
  paid: boolean;
  paid_at: string | null;
  compensation_type: "hourly" | "fixed";
  annual_salary: number | null;
  breakdown?: { adjustments?: { kind: string; description: string; amount: number; percent: number | null }[] } | null;
}

export interface PayrollHistoryPerson {
  id: string;
  full_name: string;
  department: string | null;
  roleLabel: string | null;
  assigned_branch?: string;
  country: string | null;
}

// Same categories and order as Reviewed Periods (Finance's summary format).
const REVIEW_LINES: { key: keyof PayrollReviewAmounts; label: string; subtract?: boolean }[] = [
  { key: "regularPay", label: "Regular hours (incl. state reg match)" },
  { key: "otPay", label: "OT hours (incl. OT premium match)" },
  { key: "bonus", label: "Bonus (LTP, Performance, OW Incentive)" },
  { key: "commission", label: "Commission (tickets / piece rate)" },
  { key: "ptoPay", label: "PTO" },
  { key: "salaryMatch", label: "Salary match" },
  { key: "mileageOtherReimb", label: "Mileage + other reimbursements" },
  { key: "deduction", label: "Deduction", subtract: true },
  { key: "pretaxInsurance", label: "Pre-tax insurance", subtract: true },
];

export interface HistoryRow {
  id: string;
  /** null = reviewed/broken down but not in the saved payroll run. */
  li: PayrollHistoryLineItem | null;
  name: string;
  department: string;
  role: string;
  branch: string;
  isPH: boolean;
  /** Technician department, or has a Tech Activity Report breakdown. */
  isTech: boolean;
  rate: number;
  regularPay: number;
  overtimePay: number;
  annualSalary: number | null;
  /** null = no pay recorded anywhere for this person yet. */
  grossPay: number | null;
  extraPay: number;
  /** Reimbursements (+), deductions and tax (−) saved with the run line, in USD. */
  adjustments: { kind: string; description: string; amount: number; percent: number | null }[];
  totalPay: number | null;
}

// Pay periods run two weeks, Sunday through Saturday — see payPeriods.ts.
function isPayPeriod(key: string): boolean {
  const [start, end] = key.split("|");
  return isBiweeklyPayPeriod(start, end);
}

const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });

/** Department picker with checkboxes: "All departments", or tick any mix. Nothing ticked = all. */
function DepartmentChecklist({ departments, selected, onChange }: { departments: string[]; selected: Set<string>; onChange: (next: Set<string>) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);
  const all = selected.size === 0;
  const label = all ? "All departments" : selected.size <= 2 ? [...selected].sort().join(", ") : `${selected.size} departments`;
  const toggle = (d: string) => {
    const next = new Set(selected);
    if (next.has(d)) next.delete(d); else next.add(d);
    // Ticking every department is the same as all.
    onChange(next.size === departments.length ? new Set() : next);
  };
  return (
    <div ref={ref} className="relative normal-case tracking-normal">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex min-w-[12rem] max-w-[18rem] items-center justify-between gap-2 rounded-lg border border-white/10 bg-slate-800 px-3 py-1.5 text-left text-sm text-white"
      >
        <span className="truncate">{label}</span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="absolute left-0 top-full z-30 mt-1 max-h-80 w-full min-w-[12rem] overflow-y-auto rounded-lg border border-white/10 bg-slate-800 py-1 shadow-xl">
          <label className="flex cursor-pointer items-center gap-2 border-b border-white/10 px-3 py-1.5 text-sm font-semibold text-white hover:bg-white/5">
            <input type="checkbox" checked={all} onChange={() => onChange(new Set())} />
            All departments
          </label>
          {departments.map((d) => (
            <label key={d} className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm text-slate-200 hover:bg-white/5">
              <input type="checkbox" checked={!all && selected.has(d)} onChange={() => toggle(d)} />
              {d}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

type HistoryGroup = "all" | "tech" | "us" | "ph";
const HISTORY_GROUPS: { id: HistoryGroup; label: string }[] = [
  { id: "all", label: "All Employees" },
  { id: "tech", label: "Technicians" },
  { id: "us", label: "US Office" },
  { id: "ph", label: "PH Office" },
];
/** Technicians are their own group; everyone else splits by country into US / PH office. */
const inGroup = (r: { isTech: boolean; isPH: boolean }, g: HistoryGroup) =>
  g === "all" || (g === "tech" ? r.isTech : !r.isTech && (g === "ph" ? r.isPH : !r.isPH));
const hrs = (n: number) => n.toFixed(2);

/**
 * One person's pay for one period: the saved run line (if any), with a
 * technician's reviewed breakdown as the final gross and their tax lines
 * taken off. Shared by the By period and By person views.
 */
export function buildHistoryRow(
  id: string,
  emp: PayrollHistoryPerson | undefined,
  li: PayrollHistoryLineItem | null,
  review: PayrollReviewBreakdown | undefined,
  taxLines: Pick<TechTaxLine, "label" | "mode" | "amount">[],
): HistoryRow {
  const base = {
    id,
    li,
    name: emp?.full_name || review?.technicianName || "Unknown employee",
    department: emp?.department || "Unspecified",
    role: emp?.roleLabel || "",
    branch: emp?.assigned_branch || review?.branch || "",
    isPH: emp?.country === "PH",
    isTech: (emp?.department ?? "").trim().toLowerCase() === "technician" || !!review,
  };
  const taxesOn = (gross: number) =>
    taxLines
      .map((t) => ({ kind: "tax", description: t.label.trim() || "Tax", amount: taxLineAmount(t, gross), percent: t.mode === "percent" ? t.amount : null }))
      .filter((t) => Math.abs(t.amount) >= 0.005);
  if (!li) {
    // Not in the saved run — the reviewed breakdown is the only pay record.
    const total = review ? reviewBreakdownTotal(review) : null;
    const taxes = total != null ? taxesOn(total) : [];
    const tax = taxes.reduce((sum, t) => sum + t.amount, 0);
    return { ...base, rate: 0, regularPay: 0, overtimePay: 0, annualSalary: null, grossPay: total, extraPay: 0, adjustments: taxes, totalPay: total != null ? total - tax : null };
  }
  // A technician's reviewed breakdown (Tech Activity Report → Done) is the
  // final pay; the run line can be a snapshot saved before the period's
  // hours / report were finished (35 of 105 hrs, no tickets or mileage).
  const savedGross = li.gross_pay;
  const grossPay = review ? reviewBreakdownTotal(review) : savedGross;
  const extraPay = li.extra_pay || 0;
  // Net pay already includes the adjustments; older lines have net = gross.
  const netPay = (li.net_pay != null ? Number(li.net_pay) : savedGross) - savedGross + grossPay;
  // Saved adjustments, then the technician's tax lines (Net Pay After Tax on the report).
  const techTaxes = taxesOn(grossPay);
  const adjustments = [...(li.breakdown?.adjustments ?? []).map((a) => ({ ...a, amount: Number(a.amount) })), ...techTaxes];
  const techTaxTotal = techTaxes.reduce((sum, t) => sum + t.amount, 0);
  return {
    ...base,
    rate: li.hourly_rate,
    regularPay: li.regular_pay,
    overtimePay: li.overtime_pay,
    annualSalary: li.annual_salary != null ? li.annual_salary : null,
    grossPay,
    extraPay,
    adjustments,
    totalPay: netPay + extraPay - techTaxTotal,
  };
}

/**
 * Taxes / deductions / reimbursements for one row: the run line's
 * adjustments, plus a technician's custom-line deductions, pre-tax
 * insurance and mileage from the reviewed breakdown.
 */
export function splitPay(r: HistoryRow, review: PayrollReviewBreakdown | undefined) {
  const out = { taxes: 0, deductions: 0, reimbursements: 0 };
  for (const a of r.adjustments) {
    const amount = Math.abs(Number(a.amount) || 0);
    if (a.kind === "tax") out.taxes += amount;
    else if (a.kind === "deduction") out.deductions += amount;
    else if (a.kind === "reimbursement") out.reimbursements += amount;
  }
  if (review) {
    out.deductions += (review.deduction || 0) + (review.pretaxInsurance || 0);
    out.reimbursements += review.mileageOtherReimb || 0;
  }
  return out;
}
const fmtDay = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const fmtStamp = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

/**
 * Accounting Dashboard → Payroll History: a past payroll run, read-only.
 * Pick the period (labelled with when it was reviewed), filter by
 * department, and click a name to see what made up that person's pay —
 * the run's stored hours/rate/regular/OT/extra, plus Finance's reviewed
 * breakdown (bonus, commission, mileage, deductions…) when one was saved.
 */
export function PayrollHistoryTab({
  runs,
  lineItems,
  employees,
  currentPeriodStart,
  myProfileId,
  myName,
}: {
  runs: PayrollHistoryRun[];
  lineItems: PayrollHistoryLineItem[];
  /** Every profile, active or not, so past line items still resolve a name. */
  employees: PayrollHistoryPerson[];
  /** The Payroll tab's period start — the default pick is the latest run that ended before it. */
  currentPeriodStart: string;
  /** Who's writing notes to employees (author + notification sender). */
  myProfileId: string | null;
  myName: string | null;
}) {
  const [reviewDates, setReviewDates] = useState<Map<string, { lastReviewedAt: string; count: number }>>(new Map());
  const [breakdownPeriods, setBreakdownPeriods] = useState<string[]>([]);
  useEffect(() => {
    getPayrollReviewDatesByPeriod()
      .then(setReviewDates)
      .catch((err) => console.error("Failed to load payroll review dates:", err));
    getPayrollReviewPeriods()
      .then((list) => setBreakdownPeriods(list.map((p) => `${p.periodStart}|${p.periodEnd}`)))
      .catch((err) => console.error("Failed to load reviewed periods:", err));
  }, []);

  // A period shows up once it has a saved run, a review mark, or a saved
  // reviewed breakdown — reviewing doesn't create a run line, so a period
  // can be fully reviewed while its run holds only a few people (or none).
  const runByPeriod = useMemo(() => {
    const m = new Map<string, PayrollHistoryRun>();
    for (const r of runs) {
      const key = `${r.period_start}|${r.period_end}`;
      const prev = m.get(key);
      if (!prev || (r.generated_at ?? "") > (prev.generated_at ?? "")) m.set(key, r);
    }
    return m;
  }, [runs]);
  const allPeriodKeys = useMemo(
    () =>
      [...new Set([...runByPeriod.keys(), ...reviewDates.keys(), ...breakdownPeriods])].sort((a, b) => {
        const [as, ae] = a.split("|");
        const [bs, be] = b.split("|");
        return bs.localeCompare(as) || be.localeCompare(ae);
      }),
    [runByPeriod, reviewDates, breakdownPeriods]
  );
  // Every ad-hoc range picked on the Payroll tab leaves review marks behind,
  // so by default only real pay periods are listed; the rest stay reachable
  // behind "Show all date ranges".
  const [showAllRanges, setShowAllRanges] = useState(false);
  const [selectedKey, setSelectedKey] = useState("");
  const periodKeys = useMemo(
    () => (showAllRanges ? allPeriodKeys : allPeriodKeys.filter((k) => isPayPeriod(k) || k === selectedKey)),
    [allPeriodKeys, showAllRanges, selectedKey]
  );
  const hiddenRangeCount = allPeriodKeys.filter((k) => !isPayPeriod(k)).length;

  useEffect(() => {
    if (selectedKey && allPeriodKeys.includes(selectedKey)) return;
    const candidates = allPeriodKeys.filter(isPayPeriod);
    const pool = candidates.length > 0 ? candidates : allPeriodKeys;
    const previous = currentPeriodStart ? pool.find((k) => k.split("|")[1] < currentPeriodStart) : undefined;
    setSelectedKey(previous ?? pool[0] ?? "");
  }, [allPeriodKeys, currentPeriodStart, selectedKey]);
  const [periodStart, periodEnd] = selectedKey ? selectedKey.split("|") : ["", ""];
  const run = runByPeriod.get(selectedKey) ?? null;

  // Per-period detail: who was marked reviewed (and when), and Finance's
  // saved category breakdown for reviewed technicians.
  const [marks, setMarks] = useState<Map<string, PayrollReviewMark>>(new Map());
  const [breakdowns, setBreakdowns] = useState<Map<string, PayrollReviewBreakdown>>(new Map());
  const [notes, setNotes] = useState<Map<string, PayrollNote>>(new Map());
  // Technicians' tax lines (Tech Activity Report) — taken off Total Pay, since
  // they aren't stored on the payroll line.
  const [taxLines, setTaxLines] = useState<Map<string, Pick<TechTaxLine, "label" | "mode" | "amount">[]>>(new Map());
  const [notesError, setNotesError] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  useEffect(() => {
    setMarks(new Map());
    setBreakdowns(new Map());
    setNotes(new Map());
    setTaxLines(new Map());
    setNotesError(null);
    if (!periodStart || !periodEnd) return;
    let cancelled = false;
    setDetailLoading(true);
    Promise.all([
      getPayrollReviewMarks(periodStart, periodEnd).catch((err) => {
        console.error("Failed to load payroll review marks:", err);
        return new Map<string, PayrollReviewMark>();
      }),
      getPayrollReviewBreakdowns(periodStart, periodEnd).catch((err) => {
        console.error("Failed to load payroll review breakdowns:", err);
        return [] as PayrollReviewBreakdown[];
      }),
      getTechTaxLinesForPeriod(periodStart, periodEnd),
      getPayrollNotesForPeriod(periodStart, periodEnd).catch((err) => {
        if (!cancelled) setNotesError(err instanceof Error ? err.message : "Failed to load notes.");
        return new Map<string, PayrollNote>();
      }),
    ])
      .then(([m, b, t, n]) => {
        if (cancelled) return;
        setMarks(m);
        setNotes(n);
        setTaxLines(t);
        setBreakdowns(new Map(b.map((r) => [r.profileId, r])));
      })
      .finally(() => { if (!cancelled) setDetailLoading(false); });
    return () => { cancelled = true; };
  }, [periodStart, periodEnd]);

  const employeeById = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);
  const rows = useMemo((): HistoryRow[] => {
    const lineByProfile = new Map(run ? lineItems.filter((li) => li.payroll_run_id === run.id).map((li) => [li.profile_id, li] as const) : []);
    const ids = new Set([...lineByProfile.keys(), ...marks.keys(), ...breakdowns.keys()]);
    return [...ids]
      .map((id) => buildHistoryRow(id, employeeById.get(id), lineByProfile.get(id) ?? null, breakdowns.get(id), taxLines.get(id) ?? []))
      .sort((a, b) => a.department.localeCompare(b.department) || a.name.localeCompare(b.name));
  }, [run, lineItems, marks, breakdowns, taxLines, employeeById]);

  // By period (everyone in one period) or By person (one person, every period).
  const [view, setView] = useState<"period" | "person">("period");
  const [personId, setPersonId] = useState("");
  const openPerson = (id: string) => { setPersonId(id); setView("person"); };
  const [group, setGroup] = useState<HistoryGroup>("all");
  /** Ticked departments; empty = all departments. */
  const [selectedDepts, setSelectedDepts] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  useEffect(() => { setExpanded(new Set()); }, [selectedKey]);
  const groupCounts = useMemo(() => {
    const out: Record<HistoryGroup, number> = { all: 0, tech: 0, us: 0, ph: 0 };
    for (const r of rows) for (const g of HISTORY_GROUPS) if (inGroup(r, g.id)) out[g.id]++;
    return out;
  }, [rows]);
  const groupRows = useMemo(() => rows.filter((r) => inGroup(r, group)), [rows, group]);
  // Department list follows the group: only departments that have people in it.
  const departments = useMemo(() => [...new Set(groupRows.map((r) => r.department))].sort(), [groupRows]);
  // Drop ticks for departments no longer in this group.
  useEffect(() => {
    setSelectedDepts((prev) => {
      const kept = [...prev].filter((d) => departments.includes(d));
      return kept.length === prev.size ? prev : new Set(kept);
    });
  }, [departments]);
  const deptLabel = selectedDepts.size === 0 ? "" : [...selectedDepts].sort().join(", ");

  const q = search.trim().toLowerCase();
  const visible = groupRows.filter((r) => (selectedDepts.size === 0 || selectedDepts.has(r.department)) && (!q || r.name.toLowerCase().includes(q)));
  const visibleTotal = visible.reduce((s, r) => s + (r.totalPay ?? 0), 0);
  const notInRun = visible.filter((r) => !r.li).length;
  const splitOf = (r: HistoryRow) => splitPay(r, breakdowns.get(r.id));
  const totals = useMemo(() => {
    const t = { gross: 0, net: 0, taxes: 0, deductions: 0, reimbursements: 0 };
    for (const r of visible) {
      const s = splitOf(r);
      t.gross += r.grossPay ?? 0;
      t.net += r.totalPay ?? 0;
      t.taxes += s.taxes;
      t.deductions += s.deductions;
      t.reimbursements += s.reimbursements;
    }
    return t;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, breakdowns]);

  const [exporting, setExporting] = useState(false);
  const exportVisible = async () => {
    if (visible.length === 0) return;
    setExporting(true);
    try {
      const excelModule = await import("exceljs");
      const ExcelJS = excelModule.default ?? excelModule;
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("Payroll History");
      const groupLabel = HISTORY_GROUPS.find((g) => g.id === group)?.label ?? "All Employees";
      ws.addRow([`Payroll History · ${fmtDay(periodStart)} – ${fmtDay(periodEnd)} · ${groupLabel}${deptLabel ? ` · ${deptLabel}` : ""}${q ? ` · "${search.trim()}"` : ""}`]).font = { bold: true, size: 13 };
      ws.addRow([]);
      const header = ws.addRow(["Name", "Role", "Department", "Branch", "Office", "Reviewed", "Gross Pay", "Taxes", "Deductions", "Reimbursements", "Total Pay", "In saved run"]);
      header.font = { bold: true, color: { argb: "FFFFFFFF" } };
      header.eachCell((c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A5F" } }; });
      const first = ws.rowCount + 1;
      for (const r of visible) {
        const s = splitOf(r);
        const mark = marks.get(r.id);
        ws.addRow([
          r.name, r.role, r.department, r.branch, r.isTech ? "Technician" : r.isPH ? "PH Office" : "US Office",
          mark ? fmtStamp(mark.reviewedAt) : "Not reviewed",
          r.grossPay ?? 0, s.taxes, s.deductions, s.reimbursements, r.totalPay ?? 0, r.li ? "Yes" : "No",
        ]);
      }
      const last = ws.rowCount;
      const total = ws.addRow(["TOTAL", "", "", "", "", `${visible.length} people`]);
      for (const col of ["G", "H", "I", "J", "K"]) total.getCell(col).value = { formula: `SUM(${col}${first}:${col}${last})` };
      total.font = { bold: true };
      for (const col of [7, 8, 9, 10, 11]) ws.getColumn(col).numFmt = '"$"#,##0.00;[Red]-"$"#,##0.00';
      [28, 20, 16, 16, 12, 14, 14, 12, 14, 16, 14, 12].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
      ws.views = [{ state: "frozen", ySplit: 3 }];
      const buffer = await wb.xlsx.writeBuffer();
      const url = URL.createObjectURL(new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `payroll_history_${periodStart}_to_${periodEnd}_${group}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      toast.error(`Export failed: ${err instanceof Error ? err.message : "Unknown error"}`);
    } finally {
      setExporting(false);
    }
  };

  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const periodLabel = (key: string) => {
    const [start, end] = key.split("|");
    const reviewed = reviewDates.get(key);
    const generatedAt = runByPeriod.get(key)?.generated_at;
    const when = reviewed
      ? `reviewed ${fmtStamp(reviewed.lastReviewedAt)}`
      : generatedAt
        ? `generated ${fmtStamp(generatedAt)}`
        : "not reviewed";
    return `${fmtDay(start)} – ${fmtDay(end)} · ${when}`;
  };

  if (view === "person") {
    return (
      <PersonHistory
        personId={personId}
        onPersonChange={setPersonId}
        employees={employees}
        runByPeriod={runByPeriod}
        lineItems={lineItems}
        myProfileId={myProfileId}
        myName={myName}
        viewSwitch={<ViewSwitch view={view} onChange={setView} />}
      />
    );
  }

  return (
    <div className="bg-slate-900/60 border border-white/10 rounded-xl overflow-hidden">
      <div className="px-4 py-3 border-b border-white/10 flex flex-wrap items-center gap-3">
        <div>
          <h2 className="font-semibold text-sm text-white">Payroll History</h2>
          <p className="text-xs text-slate-400">Past pay periods. Click a name to see what made up their pay.</p>
        </div>
        <ViewSwitch view={view} onChange={setView} />
        {detailLoading && <Loader2 className="h-4 w-4 animate-spin text-slate-400" />}
        <div className="flex flex-wrap gap-1 rounded-lg border border-white/10 bg-slate-950/50 p-1" role="tablist" aria-label="Employee group">
          {HISTORY_GROUPS.map((g) => (
            <button
              key={g.id}
              type="button"
              role="tab"
              aria-selected={group === g.id}
              onClick={() => setGroup(g.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${group === g.id ? "bg-blue-500/20 text-blue-200 ring-1 ring-blue-400/40" : "text-slate-400 hover:bg-white/5 hover:text-slate-200"}`}
            >
              {g.label} <span className="ml-1 tabular-nums text-[10px] opacity-70">{groupCounts[g.id]}</span>
            </button>
          ))}
        </div>
        <span className="ml-auto text-xs text-slate-400">
          {visible.length} {visible.length === 1 ? "person" : "people"} · <span className="text-green-300 font-semibold">{money(visibleTotal)}</span>
          {notInRun > 0 && <span className="block text-[10px] text-amber-300/80">{notInRun} not in the saved payroll run</span>}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-px border-b border-white/10 bg-white/10 sm:grid-cols-3 lg:grid-cols-5">
        {[
          { label: "Total Gross Pay", value: totals.gross, tone: "text-white", hint: "Gross pay of everyone shown. For technicians this already includes their reimbursements and deductions." },
          { label: "Total Taxes", value: totals.taxes, tone: "text-red-300", hint: "Tax lines (MCWH, SSWH, FITW, SITW, …) taken off gross." },
          { label: "Total Deductions", value: totals.deductions, tone: "text-red-300", hint: "Payroll deductions, plus technicians' custom-line deductions and pre-tax insurance." },
          { label: "Total Reimbursements", value: totals.reimbursements, tone: "text-violet-300", hint: "Payroll reimbursements, plus technicians' mileage and other reimbursements." },
          { label: "Total Net Pay", value: totals.net, tone: "text-green-300", hint: "Total Pay of everyone shown (gross − taxes, with adjustments)." },
        ].map((s) => (
          <div key={s.label} className="bg-slate-900/80 px-4 py-2.5" title={s.hint}>
            <div className="text-[10px] uppercase tracking-wide text-slate-400">{s.label}</div>
            <div className={`mt-0.5 text-base font-semibold tabular-nums ${s.tone}`}>{money(s.value)}</div>
          </div>
        ))}
      </div>

      <div className="px-4 py-3 border-b border-white/10 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-[10px] uppercase tracking-wide text-slate-400">
          Payroll period
          <select
            value={selectedKey}
            onChange={(e) => setSelectedKey(e.target.value)}
            className="bg-slate-800 border border-white/10 rounded-lg px-3 py-1.5 text-sm text-white normal-case tracking-normal min-w-[18rem]"
          >
            {periodKeys.length === 0 && <option value="">No pay periods yet</option>}
            {periodKeys.map((k) => (
              <option key={k} value={k}>{periodLabel(k)}</option>
            ))}
          </select>
        </label>
        {hiddenRangeCount > 0 && (
          <label className="flex items-center gap-1.5 pb-2 text-xs text-slate-400 cursor-pointer" title="Ranges that aren't a Sunday–Saturday two-week pay period, e.g. dates picked for a one-off check">
            <input type="checkbox" checked={showAllRanges} onChange={(e) => setShowAllRanges(e.target.checked)} />
            Show all date ranges ({hiddenRangeCount} more)
          </label>
        )}
        <div className="flex flex-col gap-1 text-[10px] uppercase tracking-wide text-slate-400">
          Department
          <DepartmentChecklist departments={departments} selected={selectedDepts} onChange={setSelectedDepts} />
        </div>
        <label className="flex flex-col gap-1 text-[10px] uppercase tracking-wide text-slate-400">
          Search
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search employee…"
            className="bg-slate-800 border border-white/10 rounded-lg px-3 py-1.5 text-sm text-white normal-case tracking-normal w-56"
          />
        </label>
        <button
          type="button"
          onClick={() => void exportVisible()}
          disabled={exporting || visible.length === 0}
          title="Download the rows shown (this group, department and search) as Excel"
          className="ml-auto flex items-center gap-2 rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
        >
          {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
          Export Data
        </button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-white/10">
              <th className="w-8" />
              <th className="px-3 py-2 text-left text-xs text-slate-400 uppercase">Name</th>
              <th className="px-3 py-2 text-left text-xs text-slate-400 uppercase">Department</th>
              <th className="px-3 py-2 text-left text-xs text-slate-400 uppercase">Branch</th>
              <th className="px-3 py-2 text-left text-xs text-slate-400 uppercase">Reviewed</th>
              <th className="px-3 py-2 text-right text-xs text-slate-400 uppercase">Gross Pay</th>
              <th className="px-3 py-2 text-right text-xs text-slate-400 uppercase">Taxes</th>
              <th className="px-3 py-2 text-right text-xs text-slate-400 uppercase">Deductions</th>
              <th className="px-3 py-2 text-right text-xs text-slate-400 uppercase">Reimb.</th>
              <th className="px-3 py-2 text-right text-xs text-slate-400 uppercase">Total Pay</th>
              <th className="px-3 py-2 text-left text-xs text-slate-400 uppercase">Note</th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 && (
              <tr>
                <td colSpan={11} className="px-4 py-8 text-center text-slate-500 text-sm">
                  {periodKeys.length === 0 ? "No pay periods yet. Generate or review payroll from the Payroll tab." : detailLoading ? "Loading…" : "No one matches these filters for this period."}
                </td>
              </tr>
            )}
            {visible.map((r) => {
              const id = r.id;
              const open = expanded.has(id);
              const mark = marks.get(id);
              const review = breakdowns.get(id);
              const note = notes.get(id) ?? null;
              const split = splitOf(r);
              const cell = (n: number, tone: string) => (n >= 0.005 ? <span className={tone}>{money(n)}</span> : <span className="text-slate-600">—</span>);
              return (
                <Fragment key={id}>
                  <tr className="border-b border-white/5 hover:bg-white/5 cursor-pointer" onClick={() => toggle(id)}>
                    <td className="pl-4 text-slate-400">{open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}</td>
                    <td className="px-3 py-2.5">
                      <div className="text-blue-300 hover:underline">{r.name}</div>
                      {r.role && <div className="text-[10px] text-slate-500">{r.role}</div>}
                      {!r.li && <div className="text-[10px] text-amber-300/80">Not in saved payroll run</div>}
                    </td>
                    <td className="px-3 py-2.5 text-slate-300">{r.department}</td>
                    <td className="px-3 py-2.5 text-slate-300">{r.branch || "—"}</td>
                    <td className="px-3 py-2.5 text-xs">
                      {mark ? <span className="text-green-300">{fmtStamp(mark.reviewedAt)}</span> : <span className="text-slate-500">Not reviewed</span>}
                    </td>
                    <td className="px-3 py-2.5 text-right text-slate-300">{r.grossPay != null ? money(r.grossPay) : "—"}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{cell(split.taxes, "text-red-300")}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{cell(split.deductions, "text-red-300")}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{cell(split.reimbursements, "text-violet-300")}</td>
                    <td className="px-3 py-2.5 text-right font-semibold text-green-300">{r.totalPay != null ? money(r.totalPay) : <span className="text-slate-500 font-normal">—</span>}</td>
                    <td className="px-3 py-2.5 text-xs whitespace-nowrap">
                      {note ? (
                        <span className={`inline-flex items-center gap-1 ${note.acknowledgedAt ? "text-green-300" : "text-amber-300"}`} title={note.body}>
                          <MessageSquareWarning className="h-3.5 w-3.5" />
                          {note.acknowledgedAt ? `Read ${fmtStamp(note.acknowledgedAt)}` : "Not read yet"}
                        </span>
                      ) : (
                        <span className="text-slate-600">—</span>
                      )}
                    </td>
                  </tr>
                  {open && (
                    <tr className="border-b border-white/5">
                      <td colSpan={11} className="bg-slate-800/60 px-6 py-4">
                        <div className="mb-3 flex justify-end">
                          <button
                            type="button"
                            onClick={() => openPerson(id)}
                            className="rounded-lg border border-blue-400/30 bg-blue-500/10 px-3 py-1 text-xs font-semibold text-blue-200 hover:bg-blue-500/20"
                          >
                            All periods for {r.name} →
                          </button>
                        </div>
                        <PayBreakdown row={r} mark={mark} review={review} />
                        <NoteToEmployee
                          key={`${id}|${selectedKey}`}
                          row={r}
                          note={note}
                          disabledReason={notesError}
                          periodStart={periodStart}
                          periodEnd={periodEnd}
                          myProfileId={myProfileId}
                          myName={myName}
                          onSaved={(saved) =>
                            setNotes((prev) => {
                              const next = new Map(prev);
                              if (saved) next.set(id, saved);
                              else next.delete(id);
                              return next;
                            })
                          }
                        />
                        <PayQuantities row={r} review={review} periodStart={periodStart} periodEnd={periodEnd} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ViewSwitch({ view, onChange }: { view: "period" | "person"; onChange: (v: "period" | "person") => void }) {
  return (
    <div className="flex gap-1 rounded-lg border border-white/10 bg-slate-950/50 p-1" role="tablist" aria-label="View">
      {([["period", "By period"], ["person", "By person"]] as const).map(([id, label]) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={view === id}
          onClick={() => onChange(id)}
          className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${view === id ? "bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/40" : "text-slate-400 hover:bg-white/5 hover:text-slate-200"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** Search-as-you-type person picker. */
function PersonPicker({ people, value, onChange }: { people: { id: string; name: string; sub: string }[]; value: string; onChange: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);
  const current = people.find((p) => p.id === value);
  const needle = q.trim().toLowerCase();
  const matches = (needle ? people.filter((p) => p.name.toLowerCase().includes(needle) || p.sub.toLowerCase().includes(needle)) : people).slice(0, 60);
  return (
    <div ref={ref} className="relative normal-case tracking-normal">
      <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-slate-800 px-3 py-1.5 w-80">
        <Search className="h-4 w-4 shrink-0 text-slate-400" />
        <input
          value={open ? q : current?.name ?? ""}
          onFocus={() => { setOpen(true); setQ(""); }}
          onChange={(e) => { setQ(e.target.value); setOpen(true); }}
          onKeyDown={(e) => {
            if (e.key === "Escape") setOpen(false);
            if (e.key === "Enter" && matches[0]) { onChange(matches[0].id); setOpen(false); }
          }}
          placeholder="Search a name…"
          className="flex-1 bg-transparent text-sm text-white outline-none placeholder:text-slate-500"
        />
      </div>
      {open && (
        <div className="absolute left-0 top-full z-30 mt-1 max-h-80 w-full overflow-y-auto rounded-lg border border-white/10 bg-slate-800 py-1 shadow-xl">
          {matches.length === 0 && <div className="px-3 py-2 text-xs text-slate-500">No one matches.</div>}
          {matches.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => { onChange(p.id); setOpen(false); }}
              className={`flex w-full items-baseline justify-between gap-2 px-3 py-1.5 text-left text-sm hover:bg-white/5 ${p.id === value ? "text-emerald-200" : "text-slate-200"}`}
            >
              <span className="truncate">{p.name}</span>
              <span className="shrink-0 text-[10px] text-slate-500">{p.sub}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Payroll History → By person: one employee's pay across every period on
 * one page — the same numbers as By period (saved run line, reviewed
 * breakdown, tax lines), one row per period, newest first.
 */
function PersonHistory({
  personId,
  onPersonChange,
  employees,
  runByPeriod,
  lineItems,
  myProfileId,
  myName,
  viewSwitch,
}: {
  personId: string;
  onPersonChange: (id: string) => void;
  employees: PayrollHistoryPerson[];
  runByPeriod: Map<string, PayrollHistoryRun>;
  lineItems: PayrollHistoryLineItem[];
  myProfileId: string | null;
  myName: string | null;
  viewSwitch: React.ReactNode;
}) {
  const emp = employees.find((e) => e.id === personId);
  // Everyone with a payroll line comes first in the picker; the rest are still searchable.
  const people = useMemo(() => {
    const withLines = new Set(lineItems.map((li) => li.profile_id));
    return employees
      .map((e) => ({ id: e.id, name: e.full_name || "Unknown", sub: [e.roleLabel || e.department, e.assigned_branch].filter(Boolean).join(" · "), has: withLines.has(e.id) }))
      .sort((a, b) => Number(b.has) - Number(a.has) || a.name.localeCompare(b.name));
  }, [employees, lineItems]);

  // The list shown before anyone is picked: everyone, A–Z or grouped by role,
  // with how many saved payroll periods they have and the latest one.
  const [rosterSort, setRosterSort] = useState<"name" | "role">("name");
  const [rosterQ, setRosterQ] = useState("");
  const [showNoPayroll, setShowNoPayroll] = useState(false);
  const roster = useMemo(() => {
    const runPeriod = new Map([...runByPeriod].map(([key, run]) => [run.id, key] as const));
    const byPerson = new Map<string, Set<string>>();
    for (const li of lineItems) {
      const key = runPeriod.get(li.payroll_run_id);
      if (!key) continue;
      if (!byPerson.has(li.profile_id)) byPerson.set(li.profile_id, new Set());
      byPerson.get(li.profile_id)!.add(key);
    }
    return employees.map((e) => {
      const keys = [...(byPerson.get(e.id) ?? [])].sort();
      return {
        id: e.id,
        name: e.full_name || "Unknown",
        role: e.roleLabel || e.department || "Unspecified",
        department: e.department || "",
        branch: e.assigned_branch || "",
        periods: keys.length,
        latest: keys.length ? keys[keys.length - 1].split("|") : null,
      };
    });
  }, [employees, lineItems, runByPeriod]);
  const noPayrollCount = roster.filter((r) => r.periods === 0).length;
  const rosterShown = useMemo(() => {
    const q = rosterQ.trim().toLowerCase();
    return roster
      .filter((r) => (showNoPayroll || r.periods > 0) && (!q || `${r.name} ${r.role} ${r.department} ${r.branch}`.toLowerCase().includes(q)))
      .sort((a, b) => (rosterSort === "role" ? a.role.localeCompare(b.role) : 0) || a.name.localeCompare(b.name));
  }, [roster, rosterQ, rosterSort, showNoPayroll]);

  const [breakdowns, setBreakdowns] = useState<Map<string, PayrollReviewBreakdown>>(new Map());
  const [marks, setMarks] = useState<Map<string, PayrollReviewMark>>(new Map());
  const [taxLines, setTaxLines] = useState<Map<string, Pick<TechTaxLine, "label" | "mode" | "amount">[]>>(new Map());
  const [notes, setNotes] = useState<Map<string, PayrollNote>>(new Map());
  const [notesError, setNotesError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [showAllRanges, setShowAllRanges] = useState(false);
  useEffect(() => {
    setBreakdowns(new Map());
    setMarks(new Map());
    setTaxLines(new Map());
    setNotes(new Map());
    setNotesError(null);
    setExpanded(new Set());
    if (!personId) return;
    let cancelled = false;
    setLoading(true);
    Promise.all([
      getPayrollReviewBreakdownsForProfile(personId).catch((err) => { console.error("By person: breakdowns", err); return [] as PayrollReviewBreakdown[]; }),
      getPayrollReviewMarksForProfile(personId).catch((err) => { console.error("By person: review marks", err); return new Map<string, PayrollReviewMark>(); }),
      getTechTaxLinesForProfile(personId),
      getPayrollNotesForProfile(personId).catch((err) => {
        if (!cancelled) setNotesError(err instanceof Error ? err.message : "Failed to load notes.");
        return new Map<string, PayrollNote>();
      }),
    ])
      .then(([b, m, t, n]) => {
        if (cancelled) return;
        setBreakdowns(new Map(b.map((r) => [`${r.periodStart}|${r.periodEnd}`, r])));
        setMarks(m);
        setTaxLines(t);
        setNotes(n);
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [personId]);

  // Every period with a pay record for them: a line in that period's latest
  // run (as By period shows it), a review mark, or a reviewed breakdown.
  const periods = useMemo(() => {
    if (!personId) return [];
    const lineByRun = new Map(lineItems.filter((li) => li.profile_id === personId).map((li) => [li.payroll_run_id, li] as const));
    const lineByPeriod = new Map<string, PayrollHistoryLineItem>();
    for (const [key, run] of runByPeriod) {
      const li = lineByRun.get(run.id);
      if (li) lineByPeriod.set(key, li);
    }
    const keys = [...new Set([...lineByPeriod.keys(), ...marks.keys(), ...breakdowns.keys()])].sort((a, b) => b.localeCompare(a));
    return keys.map((key) => {
      const [start, end] = key.split("|");
      const review = breakdowns.get(key);
      const row = buildHistoryRow(personId, emp, lineByPeriod.get(key) ?? null, review, taxLines.get(key) ?? []);
      return { key, start, end, row, review, mark: marks.get(key), split: splitPay(row, review) };
    });
  }, [personId, emp, lineItems, runByPeriod, marks, breakdowns, taxLines]);
  const hiddenRangeCount = periods.filter((p) => !isPayPeriod(p.key)).length;
  const ranged = showAllRanges ? periods : periods.filter((p) => isPayPeriod(p.key));

  // Year-to-date: a period counts toward the year its end date falls in.
  // Defaults to this year when they have pay in it, else their latest year.
  const [yearPick, setYearPick] = useState<string | null>(null);
  useEffect(() => setYearPick(null), [personId]);
  const years = useMemo(() => [...new Set(ranged.map((p) => p.end.slice(0, 4)))].sort((a, b) => b.localeCompare(a)), [ranged]);
  const thisYear = String(new Date().getFullYear());
  const year = yearPick && (yearPick === "all" || years.includes(yearPick)) ? yearPick : years.includes(thisYear) ? thisYear : years[0] ?? "all";
  const isYtd = year !== "all";
  const visible = isYtd ? ranged.filter((p) => p.end.startsWith(year)) : ranged;
  // Running YTD as of each period (oldest → newest within the year).
  const ytdByKey = useMemo(() => {
    const out = new Map<string, { gross: number; taxes: number; deductions: number; reimbursements: number; net: number }>();
    if (!isYtd) return out;
    const run = { gross: 0, taxes: 0, deductions: 0, reimbursements: 0, net: 0 };
    for (const p of [...visible].sort((a, b) => a.end.localeCompare(b.end) || a.start.localeCompare(b.start))) {
      run.gross += p.row.grossPay ?? 0;
      run.taxes += p.split.taxes;
      run.deductions += p.split.deductions;
      run.reimbursements += p.split.reimbursements;
      run.net += p.row.totalPay ?? 0;
      out.set(p.key, { ...run });
    }
    return out;
  }, [visible, isYtd]);

  const totals = useMemo(() => {
    const t = { gross: 0, net: 0, taxes: 0, deductions: 0, reimbursements: 0, regHours: 0, otHours: 0 };
    for (const p of visible) {
      t.gross += p.row.grossPay ?? 0;
      t.net += p.row.totalPay ?? 0;
      t.taxes += p.split.taxes;
      t.deductions += p.split.deductions;
      t.reimbursements += p.split.reimbursements;
      t.regHours += p.review?.regularHours ?? p.row.li?.hours_worked ?? 0;
      t.otHours += p.review?.otHours ?? p.row.li?.overtime_hours ?? 0;
    }
    return t;
  }, [visible]);

  const [exporting, setExporting] = useState(false);
  const exportPerson = async () => {
    if (!emp || visible.length === 0) return;
    setExporting(true);
    try {
      const excelModule = await import("exceljs");
      const ExcelJS = excelModule.default ?? excelModule;
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("Payroll History");
      ws.addRow([`Payroll History · ${emp.full_name}${emp.roleLabel ? ` · ${emp.roleLabel}` : ""}${emp.assigned_branch ? ` · ${emp.assigned_branch}` : ""}${isYtd ? ` · ${year} YTD` : ""}`]).font = { bold: true, size: 13 };
      ws.addRow([]);
      const header = ws.addRow([
        "Period start", "Period end", "Reviewed", "Regular hrs", "OT hrs", "Gross Pay", "Taxes", "Deductions", "Reimbursements", "Total Pay", "Paid", "In saved run",
        ...(isYtd ? ["YTD Gross Pay", "YTD Taxes", "YTD Deductions", "YTD Reimbursements", "YTD Total Pay"] : []),
      ]);
      header.font = { bold: true, color: { argb: "FFFFFFFF" } };
      header.eachCell((c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E3A5F" } }; });
      const first = ws.rowCount + 1;
      for (const p of visible) {
        const li = p.row.li;
        ws.addRow([
          p.start, p.end,
          p.mark ? fmtStamp(p.mark.reviewedAt) : "Not reviewed",
          p.review?.regularHours ?? li?.hours_worked ?? "",
          p.review?.otHours ?? li?.overtime_hours ?? "",
          p.row.grossPay ?? 0, p.split.taxes, p.split.deductions, p.split.reimbursements, p.row.totalPay ?? 0,
          li ? (li.paid ? `Yes${li.paid_at ? ` ${fmtStamp(li.paid_at)}` : ""}` : "No") : "",
          li ? "Yes" : "No",
          ...(() => {
            const y = ytdByKey.get(p.key);
            return y ? [y.gross, y.taxes, y.deductions, y.reimbursements, y.net] : [];
          })(),
        ]);
      }
      const last = ws.rowCount;
      const total = ws.addRow([isYtd ? `${year} YTD` : "TOTAL", `${visible.length} periods`]);
      for (const col of ["D", "E", "F", "G", "H", "I", "J"]) total.getCell(col).value = { formula: `SUM(${col}${first}:${col}${last})` };
      total.font = { bold: true };
      for (const col of [4, 5]) ws.getColumn(col).numFmt = "0.00";
      for (const col of [6, 7, 8, 9, 10, 13, 14, 15, 16, 17]) ws.getColumn(col).numFmt = '"$"#,##0.00;[Red]-"$"#,##0.00';
      [13, 13, 14, 12, 10, 14, 12, 14, 16, 14, 16, 12, 15, 13, 15, 18, 15].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
      ws.views = [{ state: "frozen", ySplit: 3 }];
      const buffer = await wb.xlsx.writeBuffer();
      const url = URL.createObjectURL(new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `payroll_history_${(emp.full_name || "employee").replace(/[^\w]+/g, "_")}${isYtd ? `_${year}` : ""}.xlsx`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      toast.error(`Export failed: ${err instanceof Error ? err.message : "Unknown error"}`);
    } finally {
      setExporting(false);
    }
  };

  const toggle = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const cell = (n: number, tone: string) => (n >= 0.005 ? <span className={tone}>{money(n)}</span> : <span className="text-slate-600">—</span>);

  if (!personId) {
    // Nobody picked yet: everyone, A–Z or by role — click a name to open their history.
    let lastRole = "";
    return (
      <div className="bg-slate-900/60 border border-white/10 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-white/10 flex flex-wrap items-center gap-3">
          <div>
            <h2 className="font-semibold text-sm text-white">Payroll History</h2>
            <p className="text-xs text-slate-400">Click a name to see every pay period for them on one page.</p>
          </div>
          {viewSwitch}
          <span className="ml-auto text-xs text-slate-400">{rosterShown.length} {rosterShown.length === 1 ? "person" : "people"}</span>
        </div>
        <div className="px-4 py-3 border-b border-white/10 flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-[10px] uppercase tracking-wide text-slate-400">
            Search
            <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-slate-800 px-3 py-1.5 w-80 normal-case tracking-normal">
              <Search className="h-4 w-4 shrink-0 text-slate-400" />
              <input
                value={rosterQ}
                onChange={(e) => setRosterQ(e.target.value)}
                placeholder="Name, role, department or branch…"
                className="flex-1 bg-transparent text-sm text-white outline-none placeholder:text-slate-500"
              />
            </div>
          </label>
          <div className="flex flex-col gap-1 text-[10px] uppercase tracking-wide text-slate-400">
            Sort
            <div className="flex gap-1 rounded-lg border border-white/10 bg-slate-950/50 p-1 normal-case tracking-normal">
              {([["name", "A–Z"], ["role", "By role"]] as const).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setRosterSort(id)}
                  className={`rounded-md px-3 py-1 text-xs font-semibold transition ${rosterSort === id ? "bg-blue-500/20 text-blue-200 ring-1 ring-blue-400/40" : "text-slate-400 hover:bg-white/5 hover:text-slate-200"}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {noPayrollCount > 0 && (
            <label className="flex items-center gap-1.5 pb-2 text-xs text-slate-400 cursor-pointer" title="People with no saved payroll run line — e.g. new hires, or technicians only in Reviewed Periods">
              <input type="checkbox" checked={showNoPayroll} onChange={(e) => setShowNoPayroll(e.target.checked)} />
              Include people with no saved payroll ({noPayrollCount})
            </label>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-white/10">
                <th className="px-4 py-2 text-left text-xs text-slate-400 uppercase">Name</th>
                <th className="px-3 py-2 text-left text-xs text-slate-400 uppercase">Role</th>
                <th className="px-3 py-2 text-left text-xs text-slate-400 uppercase">Department</th>
                <th className="px-3 py-2 text-left text-xs text-slate-400 uppercase">Branch</th>
                <th className="px-3 py-2 text-right text-xs text-slate-400 uppercase">Periods</th>
                <th className="px-3 py-2 text-left text-xs text-slate-400 uppercase">Latest period</th>
              </tr>
            </thead>
            <tbody>
              {rosterShown.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500 text-sm">No one matches.</td>
                </tr>
              )}
              {rosterShown.map((r) => {
                const header = rosterSort === "role" && r.role !== lastRole;
                lastRole = r.role;
                return (
                  <Fragment key={r.id}>
                    {header && (
                      <tr className="bg-slate-950/40">
                        <td colSpan={6} className="px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                          {r.role} <span className="font-normal opacity-70">· {rosterShown.filter((x) => x.role === r.role).length}</span>
                        </td>
                      </tr>
                    )}
                    <tr className="border-b border-white/5 hover:bg-white/5 cursor-pointer" onClick={() => onPersonChange(r.id)}>
                      <td className="px-4 py-2 text-blue-300">{r.name}</td>
                      <td className="px-3 py-2 text-slate-300">{r.role}</td>
                      <td className="px-3 py-2 text-slate-400">{r.department || "—"}</td>
                      <td className="px-3 py-2 text-slate-400">{r.branch || "—"}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-300">{r.periods || <span className="text-slate-600">—</span>}</td>
                      <td className="px-3 py-2 text-xs text-slate-400 whitespace-nowrap">{r.latest ? `${fmtDay(r.latest[0])} – ${fmtDay(r.latest[1])}` : "—"}</td>
                    </tr>
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-slate-900/60 border border-white/10 rounded-xl overflow-hidden">
      <div className="px-4 py-3 border-b border-white/10 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => onPersonChange("")}
          className="rounded-lg border border-white/10 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/5"
        >
          ← Everyone
        </button>
        <div>
          <h2 className="font-semibold text-sm text-white">Payroll History</h2>
          <p className="text-xs text-slate-400">One person, every pay period. Click a period to see what made up their pay.</p>
        </div>
        {viewSwitch}
        {loading && <Loader2 className="h-4 w-4 animate-spin text-slate-400" />}
        {emp && (
          <span className="ml-auto text-xs text-slate-400 text-right">
            <span className="block text-sm font-semibold text-white">{emp.full_name}</span>
            {[emp.roleLabel || emp.department, emp.assigned_branch].filter(Boolean).join(" · ")}
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-px border-b border-white/10 bg-white/10 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { label: isYtd ? `Periods in ${year}` : "Periods", text: String(visible.length), tone: "text-white", hint: isYtd ? `Pay periods ending in ${year}.` : "Pay periods with a pay record for this person." },
          { label: isYtd ? "YTD Gross Pay" : "Total Gross Pay", value: totals.gross, tone: "text-white", hint: "For technicians this already includes their reimbursements and deductions." },
          { label: isYtd ? "YTD Taxes" : "Total Taxes", value: totals.taxes, tone: "text-red-300", hint: "Tax lines (MCWH, SSWH, FITW, SITW, …) taken off gross." },
          { label: isYtd ? "YTD Deductions" : "Total Deductions", value: totals.deductions, tone: "text-red-300", hint: "Payroll deductions, custom-line deductions and pre-tax insurance." },
          { label: isYtd ? "YTD Reimbursements" : "Total Reimbursements", value: totals.reimbursements, tone: "text-violet-300", hint: "Mileage and other reimbursements." },
          { label: isYtd ? "YTD Net Pay" : "Total Net Pay", value: totals.net, tone: "text-green-300", hint: isYtd ? `Total Pay of the pay periods ending in ${year} (year-to-date).` : "Total Pay across the periods shown." },
        ].map((s) => (
          <div key={s.label} className="bg-slate-900/80 px-4 py-2.5" title={s.hint}>
            <div className="text-[10px] uppercase tracking-wide text-slate-400">{s.label}</div>
            <div className={`mt-0.5 text-base font-semibold tabular-nums ${s.tone}`}>{s.text ?? money(s.value ?? 0)}</div>
          </div>
        ))}
      </div>

      <div className="px-4 py-3 border-b border-white/10 flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1 text-[10px] uppercase tracking-wide text-slate-400">
          Employee
          <PersonPicker people={people} value={personId} onChange={onPersonChange} />
        </div>
        {years.length > 0 && (
          <label className="flex flex-col gap-1 text-[10px] uppercase tracking-wide text-slate-400" title="Year-to-date: a pay period counts toward the year its end date falls in">
            Year (YTD)
            <select
              value={year}
              onChange={(e) => setYearPick(e.target.value)}
              className="rounded-lg border border-white/10 bg-slate-800 px-3 py-1.5 text-sm normal-case tracking-normal text-white outline-none"
            >
              {years.map((y) => <option key={y} value={y}>{y}</option>)}
              <option value="all">All years</option>
            </select>
          </label>
        )}
        {hiddenRangeCount > 0 && (
          <label className="flex items-center gap-1.5 pb-2 text-xs text-slate-400 cursor-pointer" title="Ranges that aren't a Sunday–Saturday two-week pay period, e.g. dates picked for a one-off check">
            <input type="checkbox" checked={showAllRanges} onChange={(e) => setShowAllRanges(e.target.checked)} />
            Show all date ranges ({hiddenRangeCount} more)
          </label>
        )}
        <button
          type="button"
          onClick={() => void exportPerson()}
          disabled={exporting || !emp || visible.length === 0}
          title="Download this person's periods as Excel"
          className="ml-auto flex items-center gap-2 rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
        >
          {exporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
          Export Data
        </button>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-white/10">
              <th className="w-8" />
              <th className="px-3 py-2 text-left text-xs text-slate-400 uppercase">Pay period</th>
              <th className="px-3 py-2 text-left text-xs text-slate-400 uppercase">Reviewed</th>
              <th className="px-3 py-2 text-right text-xs text-slate-400 uppercase">Reg hrs</th>
              <th className="px-3 py-2 text-right text-xs text-slate-400 uppercase">OT hrs</th>
              <th className="px-3 py-2 text-right text-xs text-slate-400 uppercase">Gross Pay</th>
              <th className="px-3 py-2 text-right text-xs text-slate-400 uppercase">Taxes</th>
              <th className="px-3 py-2 text-right text-xs text-slate-400 uppercase">Deductions</th>
              <th className="px-3 py-2 text-right text-xs text-slate-400 uppercase">Reimb.</th>
              <th className="px-3 py-2 text-right text-xs text-slate-400 uppercase">Total Pay</th>
              <th className="px-3 py-2 text-left text-xs text-slate-400 uppercase">Paid</th>
              <th className="px-3 py-2 text-left text-xs text-slate-400 uppercase">Note</th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 && (
              <tr>
                <td colSpan={12} className="px-4 py-8 text-center text-slate-500 text-sm">
                  {!personId ? "Pick an employee to see every pay period for them." : loading ? "Loading…" : "No payroll recorded for this person yet."}
                </td>
              </tr>
            )}
            {visible.map((p) => {
              const open = expanded.has(p.key);
              const li = p.row.li;
              const regH = p.review?.regularHours ?? li?.hours_worked ?? null;
              const otH = p.review?.otHours ?? li?.overtime_hours ?? null;
              const note = notes.get(p.key) ?? null;
              const ytd = ytdByKey.get(p.key);
              const ytdLine = (n: number | undefined) => (ytd && n != null ? <div className="text-[10px] font-normal text-slate-500 tabular-nums" title={`Year-to-date ${year}, through this period`}>YTD {money(n)}</div> : null);
              return (
                <Fragment key={p.key}>
                  <tr className="border-b border-white/5 hover:bg-white/5 cursor-pointer" onClick={() => toggle(p.key)}>
                    <td className="pl-4 text-slate-400">{open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <div className="text-blue-300">{fmtDay(p.start)} – {fmtDay(p.end)}</div>
                      {!li && <div className="text-[10px] text-amber-300/80">Not in saved payroll run</div>}
                    </td>
                    <td className="px-3 py-2.5 text-xs">
                      {p.mark ? <span className="text-green-300">{fmtStamp(p.mark.reviewedAt)}</span> : <span className="text-slate-500">Not reviewed</span>}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-300">{regH != null ? hrs(regH) : "—"}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-slate-300">{otH != null && otH > 0 ? hrs(otH) : <span className="text-slate-600">—</span>}</td>
                    <td className="px-3 py-2.5 text-right text-slate-300">{p.row.grossPay != null ? money(p.row.grossPay) : "—"}{ytdLine(ytd?.gross)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{cell(p.split.taxes, "text-red-300")}{ytdLine(ytd?.taxes)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{cell(p.split.deductions, "text-red-300")}{ytdLine(ytd?.deductions)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{cell(p.split.reimbursements, "text-violet-300")}{ytdLine(ytd?.reimbursements)}</td>
                    <td className="px-3 py-2.5 text-right font-semibold text-green-300">{p.row.totalPay != null ? money(p.row.totalPay) : <span className="text-slate-500 font-normal">—</span>}{ytdLine(ytd?.net)}</td>
                    <td className="px-3 py-2.5 text-xs whitespace-nowrap">
                      {li ? (li.paid ? <span className="text-green-300">Paid{li.paid_at ? ` ${fmtStamp(li.paid_at)}` : ""}</span> : <span className="text-slate-500">Not paid</span>) : <span className="text-slate-600">—</span>}
                    </td>
                    <td className="px-3 py-2.5 text-xs whitespace-nowrap">
                      {note ? (
                        <span className={`inline-flex items-center gap-1 ${note.acknowledgedAt ? "text-green-300" : "text-amber-300"}`} title={note.body}>
                          <MessageSquareWarning className="h-3.5 w-3.5" />
                          {note.acknowledgedAt ? `Read ${fmtStamp(note.acknowledgedAt)}` : "Not read yet"}
                        </span>
                      ) : (
                        <span className="text-slate-600">—</span>
                      )}
                    </td>
                  </tr>
                  {open && (
                    <tr className="border-b border-white/5">
                      <td colSpan={12} className="bg-slate-800/60 px-6 py-4">
                        <PayBreakdown row={p.row} mark={p.mark} review={p.review} />
                        <NoteToEmployee
                          key={`${personId}|${p.key}`}
                          row={p.row}
                          note={note}
                          disabledReason={notesError}
                          periodStart={p.start}
                          periodEnd={p.end}
                          myProfileId={myProfileId}
                          myName={myName}
                          onSaved={(saved) =>
                            setNotes((prev) => {
                              const next = new Map(prev);
                              if (saved) next.set(p.key, saved);
                              else next.delete(p.key);
                              return next;
                            })
                          }
                        />
                        <PayQuantities row={p.row} review={p.review} periodStart={p.start} periodEnd={p.end} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
          {(visible.length > 1 || (isYtd && visible.length > 0)) && (
            <tfoot>
              <tr className="border-t border-white/15 bg-slate-900/80 font-semibold">
                <td />
                <td className="px-3 py-2.5 text-xs uppercase text-slate-400">{isYtd ? `${year} YTD` : "Total"} · {visible.length} {visible.length === 1 ? "period" : "periods"}</td>
                <td />
                <td className="px-3 py-2.5 text-right tabular-nums text-slate-200">{hrs(totals.regHours)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-slate-200">{hrs(totals.otHours)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-white">{money(totals.gross)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-red-300">{money(totals.taxes)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-red-300">{money(totals.deductions)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-violet-300">{money(totals.reimbursements)}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-green-300">{money(totals.net)}</td>
                <td colSpan={2} />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}

function Line({ label, detail, amount, strong, negative }: { label: string; detail?: string; amount: number; strong?: boolean; negative?: boolean }) {
  return (
    <div className={`flex items-baseline gap-3 py-1 ${strong ? "border-t border-white/10 mt-1 pt-2 font-semibold text-white" : "text-slate-300"}`}>
      <span className="flex-1">
        {label}
        {detail && <span className="ml-2 text-xs text-slate-500">{detail}</span>}
      </span>
      <span className={`tabular-nums ${negative ? "text-red-300" : strong ? "text-green-300" : ""}`}>
        {negative ? `−${money(amount)}` : money(amount)}
      </span>
    </div>
  );
}

function PayBreakdown({
  row: r,
  mark,
  review,
}: {
  row: HistoryRow;
  mark: PayrollReviewMark | undefined;
  review: PayrollReviewBreakdown | undefined;
}) {
  const li = r.li;
  const fixed = li?.compensation_type === "fixed";
  // Technicians' gross includes tickets, bonuses, mileage, etc. on top of
  // their hourly pay — the run only stores regular/OT separately, so the
  // rest shows as one line (itemised below when a reviewed breakdown exists).
  const gross = r.grossPay ?? 0;
  const other = gross - r.regularPay - r.overtimePay;
  // From what was saved: PH lines before 2026-10-22 were straight time (1×).
  const otMultiplier = li && li.overtime_hours > 0 && r.rate > 0 && Math.abs(r.overtimePay - li.overtime_hours * r.rate) < 0.01 ? 1 : 1.5;
  const reviewTotal = review ? reviewBreakdownTotal(review) : 0;

  return (
    <div className="grid gap-6 md:grid-cols-2 text-sm">
      <div>
        <div className="text-[10px] uppercase tracking-wide text-slate-400 mb-1">Payroll run</div>
        {li ? (
          <>
            {/* Reviewed: the breakdown on the right is the pay; the run line's
                hours / regular / OT can be an early snapshot, so they aren't shown. */}
            {review ? null : fixed ? (
              <Line label="Salary for this period" detail={r.annualSalary != null ? `${money(r.annualSalary)}/yr` : undefined} amount={r.regularPay} />
            ) : (
              <>
                <Line label="Regular hours" detail={`${hrs(li.hours_worked)} hrs × ${money(r.rate)}`} amount={r.regularPay} />
                <Line label="Overtime" detail={`${hrs(li.overtime_hours)} hrs × ${money(r.rate)}${otMultiplier !== 1 ? " × 1.5" : ""}`} amount={r.overtimePay} />
              </>
            )}
            {!review && Math.abs(other) >= 0.01 && (
              <Line label="Other earnings" detail="tickets, bonuses, mileage, matches" amount={Math.abs(other)} negative={other < 0} />
            )}
            <Line label="Gross pay" amount={gross} strong />
            {r.adjustments.map((a, i) => (
              <Line
                key={i}
                label={a.description || (a.kind === "tax" ? "Tax" : a.kind === "deduction" ? "Deduction" : "Reimbursement")}
                detail={a.kind === "tax" ? (a.percent != null ? `tax · ${a.percent}% of gross` : "tax") : a.kind}
                amount={Math.abs(a.amount)}
                negative={a.kind !== "reimbursement"}
              />
            ))}
            {Math.abs(r.extraPay) >= 0.01 && <Line label="Extra pay" amount={Math.abs(r.extraPay)} negative={r.extraPay < 0} />}
            {li.notes && <div className="text-xs text-slate-400 py-1">Note: {li.notes}</div>}
            <Line label="Total pay" amount={r.totalPay ?? 0} strong />
          </>
        ) : (
          <div className="text-xs text-amber-300/80 py-1">
            No saved payroll line for this period. They were reviewed, but their pay was never saved, or was removed when payroll was regenerated without them ticked. To fix: on the Payroll tab, pick this period, tick them, and click Generate Payroll.
            {review ? " Until then, the pay shown here comes from their reviewed breakdown." : ""}
            {r.grossPay != null && (
              <div className="mt-2 text-sm">
                <Line label="Gross pay" detail="reviewed breakdown total" amount={gross} strong />
                {r.adjustments.map((a, i) => (
                  <Line
                    key={i}
                    label={a.description || "Tax"}
                    detail={a.percent != null ? `tax · ${a.percent}% of gross` : "tax"}
                    amount={Math.abs(a.amount)}
                    negative
                  />
                ))}
                <Line label="Total pay" amount={r.totalPay ?? 0} strong />
              </div>
            )}
          </div>
        )}
        <div className="mt-2 text-xs text-slate-500">
          {li ? (li.paid ? `Paid${li.paid_at ? ` ${fmtStamp(li.paid_at)}` : ""}` : "Not marked paid") : "No run line"}
          {" · "}
          {mark ? `Reviewed ${fmtStamp(mark.reviewedAt)}${mark.reviewedByName ? ` by ${mark.reviewedByName}` : ""}` : "Not reviewed"}
        </div>
      </div>

      <div>
        <div className="text-[10px] uppercase tracking-wide text-slate-400 mb-1">Reviewed breakdown</div>
        {review ? (
          <>
            {REVIEW_LINES.filter((l) => Math.abs(review[l.key]) >= 0.01).map((l) => (
              <Line key={l.key} label={l.label} amount={review[l.key]} negative={l.subtract} />
            ))}
            <Line label="Breakdown total" amount={reviewTotal} strong />
            <div className="mt-2 text-xs text-slate-500">
              {review.source === "manual" ? "Added by hand" : "Saved at review"}
              {review.updatedByName ? ` · last edited by ${review.updatedByName}` : ""}
            </div>
          </>
        ) : (
          <div className="text-xs text-slate-500 py-1">
            No category breakdown was saved for this person. Breakdowns are saved when a technician's payroll is marked Done in the Tech Activity Report.
          </div>
        )}
      </div>
    </div>
  );
}

// How a custom pay line reads in Payroll History's quantities view.
export type LineKind = "tickets" | "bonus" | "mileage" | "reimbursement" | "deduction";
export function lineKind(item: TechCustomPayItem): LineKind {
  const amount = item.value * item.rate;
  if (/bonus|ltp|performance|incentive/i.test(item.label)) return "bonus";
  if (/deduct|insur|pre-?tax|overpaid/i.test(item.label) || (!item.isWageIncludable && amount < 0)) return "deduction";
  if (/mileage/i.test(item.label)) return "mileage";
  if (!item.isWageIncludable) return "reimbursement";
  return "tickets";
}
const KIND_LABELS: Record<LineKind, string> = {
  tickets: "Tickets / commission",
  bonus: "Bonuses",
  mileage: "Mileage",
  reimbursement: "Other reimbursements",
  deduction: "Deductions",
};
/**
 * Ticket categories on the custom lines, by name ("Week 1 Minor" + "Week 2
 * Minor" = Minor). Checked in this order, so "SQT Redo" is a Redo. Only these
 * count as tickets — commission / review / tip lines carry dollars or a
 * percent base as their quantity (A'Dejaun Tyson 10/11–10/24: "OW Commission"
 * 50 × $0.20 was counted as 50 tickets, 99 instead of 49).
 */
export const TICKET_CATEGORIES = [
  { key: "redo", label: "Redo", re: /\bredo\b/i },
  { key: "carryover", label: "Carryover", re: /\bcarry\s*-?\s*over\b/i },
  { key: "sqt", label: "SQT", re: /\bsqt\b/i },
  { key: "major", label: "Major", re: /\bmajor\b/i },
  { key: "minor", label: "Minor", re: /\bminor\b/i },
  { key: "seal", label: "Seal", re: /\bseal/i },
  { key: "twoMan", label: "2 Man", re: /\b(2\s*man|two\s*(man|tech))\b/i },
] as const;
export type TicketCategoryKey = (typeof TICKET_CATEGORIES)[number]["key"];

/** Tickets per category on one person's custom lines; a category with no line is left out. */
export function ticketCategoryCounts(items: TechCustomPayItem[]): Map<TicketCategoryKey, number> {
  const out = new Map<TicketCategoryKey, number>();
  for (const item of items) {
    if (lineKind(item) !== "tickets" || !Number.isFinite(item.value)) continue;
    const cat = TICKET_CATEGORIES.find((c) => c.re.test(item.label));
    if (!cat) continue;
    // A paid ticket has a per-ticket rate; Redo's rate is the minus amount per redo.
    if (cat.key !== "redo" && item.rate < 1) continue;
    out.set(cat.key, (out.get(cat.key) ?? 0) + item.value);
  }
  return out;
}

/**
 * Tickets and miles behind a technician's custom lines (Finance, 2026-10-20):
 * tickets = every ticket category but Redo (see TICKET_CATEGORIES); miles =
 * per-mile lines only (rate under $1/mi) — a line entered as dollars × $1, or
 * a lump sum, has no mile count.
 */
export function customLineQuantities(items: TechCustomPayItem[]): { tickets: number; miles: number; lumpMileage: boolean; hasTickets: boolean; hasMileage: boolean } {
  const ticketLines = items.filter((i) => lineKind(i) === "tickets");
  const mileageLines = items.filter((i) => lineKind(i) === "mileage");
  const perMile = mileageLines.filter((i) => i.rate > 0 && i.rate < 1);
  const byCategory = ticketCategoryCounts(items);
  return {
    tickets: [...byCategory.entries()].reduce((sum, [k, n]) => (k === "redo" ? sum : sum + n), 0),
    miles: perMile.reduce((sum, i) => sum + i.value, 0),
    lumpMileage: mileageLines.length > perMile.length,
    hasTickets: ticketLines.length > 0,
    hasMileage: perMile.length > 0,
  };
}
const fmtQty = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
const weekLabel = (iso: string | null) => (iso ? `Wk ${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}` : "");

/**
 * Quantities behind the dollars (Finance, 2026-10-20): hours and OT hours,
 * tickets, miles driven and each bonus by category — from the hours
 * snapshotted at Done (else the payroll run line) and the technician's
 * custom pay lines for the period.
 */
function PayQuantities({ row: r, review, periodStart, periodEnd }: { row: HistoryRow; review: PayrollReviewBreakdown | undefined; periodStart: string; periodEnd: string }) {
  const [items, setItems] = useState<TechCustomPayItem[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    setItems(null);
    getTechCustomPayItems(r.id, periodStart, periodEnd)
      .then((rows) => { if (!cancelled) setItems(rows); })
      .catch((err) => { console.error("Failed to load custom pay lines:", err); if (!cancelled) setItems([]); });
    return () => { cancelled = true; };
  }, [r.id, periodStart, periodEnd]);

  const regularHours = review?.regularHours ?? r.li?.hours_worked ?? null;
  const otHours = review?.otHours ?? r.li?.overtime_hours ?? null;
  const groups = useMemo(() => {
    const m = new Map<LineKind, TechCustomPayItem[]>();
    for (const item of items ?? []) {
      const k = lineKind(item);
      m.set(k, [...(m.get(k) ?? []), item]);
    }
    return m;
  }, [items]);
  const { tickets, miles, lumpMileage } = customLineQuantities(items ?? []);
  const bonuses = groups.get("bonus") ?? [];

  const Stat = ({ label, value, sub }: { label: string; value: string; sub?: string }) => (
    <div className="bg-slate-900/60 border border-white/10 rounded-lg px-3 py-2 min-w-[8rem]">
      <div className="text-[10px] uppercase tracking-wide text-slate-400">{label}</div>
      <div className="text-white font-semibold">{value}</div>
      {sub && <div className="text-[10px] text-slate-500">{sub}</div>}
    </div>
  );

  return (
    <div className="mt-5 pt-4 border-t border-white/10 text-sm">
      <div className="text-[10px] uppercase tracking-wide text-slate-400 mb-2">Quantities</div>
      <div className="flex flex-wrap gap-2 mb-3">
        <Stat label="Regular hours" value={regularHours != null ? hrs(regularHours) : "—"} sub={regularHours == null ? "not saved — re-click Done to record" : undefined} />
        <Stat label="OT hours" value={otHours != null ? hrs(otHours) : "—"} />
        <Stat label="Tickets" value={items == null ? "…" : fmtQty(tickets)} />
        <Stat label="Miles driven" value={items == null ? "…" : miles > 0 ? `${fmtQty(miles)} mi` : "—"} sub={lumpMileage ? "some mileage entered as a $ amount" : undefined} />
        <Stat label="Bonuses" value={items == null ? "…" : bonuses.length ? money(bonuses.reduce((s, i) => s + i.value * i.rate, 0)) : "—"} sub={bonuses.length ? [...new Set(bonuses.map((b) => b.label.trim()))].join(", ") : undefined} />
      </div>
      {items == null ? (
        <div className="text-xs text-slate-500 flex items-center gap-2"><Loader2 className="h-3 w-3 animate-spin" /> Loading pay lines…</div>
      ) : items.length === 0 ? (
        <div className="text-xs text-slate-500">No ticket, bonus or mileage lines recorded for this period.</div>
      ) : (
        <div className="grid gap-x-6 gap-y-3 md:grid-cols-2">
          {(Object.keys(KIND_LABELS) as LineKind[]).filter((k) => groups.has(k)).map((k) => (
            <div key={k}>
              <div className="text-xs text-slate-400 mb-1">{KIND_LABELS[k]}</div>
              <table className="w-full text-xs">
                <tbody>
                  {groups.get(k)!.map((i) => {
                    const amount = i.value * i.rate;
                    return (
                      <tr key={i.id} className="border-b border-white/5">
                        <td className="py-1 text-slate-200">{i.label.trim() || "—"}</td>
                        <td className="py-1 text-slate-500">{weekLabel(i.workWeekStart)}</td>
                        <td className="py-1 text-right text-slate-400 tabular-nums">{fmtQty(i.value)} × {money(i.rate)}</td>
                        <td className={`py-1 text-right tabular-nums ${amount < 0 ? "text-red-300" : "text-slate-200"}`}>{amount < 0 ? `−${money(-amount)}` : money(amount)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Note to the employee for this period (migration 0399) — shown to them in
 * Self-Service → My Payroll as a banner and on their payslip until they
 * click "I've read this". Saving also sends them a bell notification.
 */
function NoteToEmployee({
  row: r,
  note,
  disabledReason,
  periodStart,
  periodEnd,
  myProfileId,
  myName,
  onSaved,
}: {
  row: HistoryRow;
  note: PayrollNote | null;
  disabledReason: string | null;
  periodStart: string;
  periodEnd: string;
  myProfileId: string | null;
  myName: string | null;
  onSaved: (note: PayrollNote | null) => void;
}) {
  const [text, setText] = useState(note?.body ?? "");
  const [saving, setSaving] = useState(false);
  const dirty = text.trim() !== (note?.body ?? "");
  const save = async () => {
    setSaving(true);
    try {
      const saved = await savePayrollNote(r.id, periodStart, periodEnd, text, { id: myProfileId, name: myName });
      onSaved(saved);
      if (saved) {
        void createNotification({
          recipientId: r.id,
          senderId: myProfileId,
          senderName: "Payroll",
          body: `📌 Payroll left you a note about your ${periodStart} – ${periodEnd} pay. Please read it.`,
          linkTo: "/m/dashboard/employee-self-service?tab=payroll",
        }).catch((err) => console.error("Failed to notify", r.id, err));
        toast.success(`Note saved — ${r.name} has been notified.`);
      } else {
        toast.success("Note removed.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save the note.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-5 pt-4 border-t border-white/10 text-sm">
      <div className="flex items-center gap-2 mb-1">
        <span className="text-[10px] uppercase tracking-wide text-slate-400">Note to {r.name}</span>
        {note && (
          <span className={`text-[10px] ${note.acknowledgedAt ? "text-green-300" : "text-amber-300"}`}>
            {note.acknowledgedAt ? `Read ${fmtStamp(note.acknowledgedAt)}` : "Not read yet"}
            {note.createdByName ? ` · by ${note.createdByName}` : ""}
          </span>
        )}
      </div>
      {disabledReason ? (
        <div className="text-xs text-amber-300/80">{disabledReason}</div>
      ) : (
        <>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={2}
            placeholder="e.g. You were overpaid by $138.79. It will be deducted from your next pay."
            className="w-full bg-slate-900 border border-white/10 rounded-lg px-3 py-2 text-sm text-white placeholder:text-slate-600"
          />
          <div className="mt-1 flex items-center gap-3">
            <button
              type="button"
              onClick={() => void save()}
              disabled={saving || !dirty}
              className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              {saving && <Loader2 className="h-3 w-3 animate-spin" />}
              {note && !text.trim() ? "Remove note" : note ? "Update note" : "Save & notify"}
            </button>
            <span className="text-[11px] text-slate-500">
              Shows at the top of their My Payroll and on their payslip until they click "I've read this". Changing it asks them to read it again.
            </span>
          </div>
        </>
      )}
    </div>
  );
}
