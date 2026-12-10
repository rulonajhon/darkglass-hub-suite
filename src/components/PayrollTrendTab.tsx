/**
 * Payroll Trend (Accounting Dashboard): how each person's pay moves from one
 * pay period to the next, as a line graph and a period-by-period table.
 *
 * Every number is Payroll History's own, from the same code
 * (buildHistoryRow / splitPay / customLineQuantities), so the two tabs always
 * agree: the saved payroll run, with a technician's Tech Activity Report
 * (saved at Done) as the final pay, their tax lines taken off, and tickets /
 * miles counted from their custom lines.
 */
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ChevronRight, Loader2, Search } from "lucide-react";
import { Area, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { getPayrollReviewBreakdownsInRange, getPayrollReviewPeriods, type PayrollReviewBreakdown } from "@/lib/supabase/payrollReviewBreakdowns";
import { getAllTechCustomPayItemsForPeriod, type TechCustomPayItem } from "@/lib/supabase/techPayroll";
import { getTechTaxLinesForPeriod, type TechTaxLine } from "@/lib/supabase/techTaxLines";
import { isPayPeriod } from "@/lib/payPeriods";
import {
  buildHistoryRow,
  customLineQuantities,
  splitPay,
  TICKET_CATEGORIES,
  ticketCategoryCounts,
  type TicketCategoryKey,
  type PayrollHistoryLineItem,
  type PayrollHistoryPerson,
  type PayrollHistoryRun,
} from "@/components/PayrollHistoryTab";

// ── Metrics ──────────────────────────────────────────────────────────────
type MetricKey =
  | "gross" | "taxes" | "deductions" | "reimbursements" | "total"
  | "totalHours" | "regularHours" | "otHours" | "rate"
  | "regularPay" | "otPay" | "commission" | "bonus" | "pto"
  | TicketMetric | "miles";
/** One metric per ticket category: tk_minor, tk_sqt, … */
type TicketMetric = `tk_${TicketCategoryKey}`;
const ticketMetric = (k: TicketCategoryKey): TicketMetric => `tk_${k}`;
type MetricKind = "money" | "hours" | "rate" | "count" | "miles";

const METRICS: { key: MetricKey; label: string; kind: MetricKind; hint: string; group?: string }[] = [
  { key: "gross", label: "Gross pay", kind: "money", hint: "Payroll History's Gross Pay: technicians' Tech Activity Report total (saved at Done), else the saved payroll run" },
  { key: "taxes", label: "Taxes", kind: "money", hint: "Payroll History's Taxes" },
  { key: "deductions", label: "Deductions", kind: "money", hint: "Payroll History's Deductions" },
  { key: "reimbursements", label: "Reimbursements", kind: "money", hint: "Payroll History's Reimb. (mileage and other reimbursements)" },
  { key: "total", label: "Total pay", kind: "money", hint: "Payroll History's Total Pay (after tax)" },
  { key: "totalHours", label: "Total hours", kind: "hours", hint: "Regular + OT hours (saved at Done, else the payroll run)" },
  { key: "regularHours", label: "Regular hours", kind: "hours", hint: "Regular hours (saved at Done, else the payroll run)" },
  { key: "otHours", label: "OT hours", kind: "hours", hint: "Overtime hours (saved at Done, else the payroll run)" },
  { key: "rate", label: "Hourly rate", kind: "rate", hint: "Hourly rate on the payroll run (fixed-salary people are left out)" },
  { key: "regularPay", label: "Regular pay", kind: "money", hint: "Regular hours pay, incl. the state regular-hours match for technicians" },
  { key: "otPay", label: "OT pay", kind: "money", hint: "Overtime pay, incl. the OT premium match for technicians" },
  { key: "commission", label: "Commission", kind: "money", hint: "Tickets / piece rate (Minor, Major, SQT, Carryover, Redo…) — Tech Activity Report" },
  { key: "bonus", label: "Bonus", kind: "money", hint: "LTP, Performance, OW Incentive and other bonus lines — Tech Activity Report" },
  { key: "pto", label: "PTO pay", kind: "money", hint: "PTO pay — Tech Activity Report" },
  { key: "miles", label: "Miles driven", kind: "miles", hint: "Payroll History's Miles Driven: miles on the per-mile custom lines" },
  // Tickets by category, from the custom lines ("Week 1 Minor" + "Week 2 Minor" = Minor).
  ...TICKET_CATEGORIES.map((c) => ({
    key: ticketMetric(c.key) as MetricKey,
    label: c.key === "redo" ? "Redo" : `${c.label} tickets`,
    kind: "count" as MetricKind,
    group: "Tickets by category",
    hint: c.key === "redo"
      ? "Redos on the Redo custom lines (each one takes its rate off)"
      : `Tickets on the ${c.label} custom lines (Week 1 + Week 2)`,
  })),
];
const metricOf = (k: MetricKey) => METRICS.find((m) => m.key === k)!;

const fmtValue = (v: number | null | undefined, kind: MetricKind) => {
  if (v == null) return "—";
  if (kind === "money") return `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (kind === "rate") return `$${v.toFixed(2)}/hr`;
  if (kind === "hours") return v.toFixed(2);
  if (kind === "miles") return `${v.toLocaleString("en-US", { maximumFractionDigits: 1 })} mi`;
  return Number.isInteger(v) ? String(v) : v.toFixed(2);
};
const fmtAxis = (v: number, kind: MetricKind) =>
  kind === "money" ? (Math.abs(v) >= 1000 ? `$${(v / 1000).toFixed(1)}k` : `$${Math.round(v)}`) : kind === "rate" ? `$${v}` : String(v);

// Dark-surface categorical palette, fixed order (validated on #0f172a: CVD ΔE ≥ 10, contrast ≥ 3:1).
const SERIES_COLORS = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"];
const MAX_LINES = SERIES_COLORS.length;
/** People ticked past the 8 colors: thin muted context lines, no legend (never a 9th hue). */
const CONTEXT_COLOR = "#64748b";
const fmtDeactivated = (iso: string) => new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

/** Header "select all" box, with the in-between state when only some are ticked. */
function SelectAllBox({ checked, partly, onChange, title }: { checked: boolean; partly: boolean; onChange: () => void; title: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (ref.current) ref.current.indeterminate = partly && !checked; }, [partly, checked]);
  return <input ref={ref} type="checkbox" checked={checked} onChange={onChange} title={title} className="accent-blue-500" />;
}

// ── Period helpers ───────────────────────────────────────────────────────
const shortDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return `${m}/${d}${y !== new Date().getFullYear() ? `/${String(y).slice(2)}` : ""}`;
};
const periodLabel = (key: string) => {
  const [s, e] = key.split("|");
  return `${shortDate(s)}–${shortDate(e)}`;
};
const normName = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/**
 * One person's numbers for one period. `grossReimb` / `grossDeduct` are the
 * reimbursements / deductions already inside Gross pay (a technician's
 * reviewed breakdown total includes them) — used to explain changes.
 */
type Cell = Partial<Record<MetricKey | "grossReimb" | "grossDeduct", number>>;

interface Person {
  id: string;
  name: string;
  department: string;
  role: string;
  branch: string;
  region: "US" | "PH";
  /** Account deactivated in User Management (and when, if logged). */
  deactivated: boolean;
  deactivatedOn: string | null;
  values: Map<string, Cell>;
  /** periodKey -> where the pay came from: the Tech Activity Report saved at Done, or the saved payroll run. */
  sources: Map<string, "review" | "run">;
}

/** Everything Payroll History loads for one period. */
interface PeriodData {
  breakdowns: Map<string, PayrollReviewBreakdown>;
  taxLines: Map<string, Pick<TechTaxLine, "label" | "mode" | "amount">[]>;
  customItems: Map<string, TechCustomPayItem[]>;
}

type GraphBy = "person" | "department" | "role" | "branch" | "total";
const GRAPH_BY: { id: GraphBy; label: string }[] = [
  { id: "person", label: "People" },
  { id: "department", label: "Department" },
  { id: "role", label: "Role" },
  { id: "branch", label: "Branch" },
  { id: "total", label: "Total" },
];
const RANGES = [6, 12, 26, 0] as const;

// ── Why did it change? ───────────────────────────────────────────────────
interface Driver { label: string; text: string; impact: number }
const money = (v: number) => fmtValue(Math.abs(v), "money");
const signed = (v: number) => `${v >= 0 ? "+" : "−"}${money(v)}`;

/**
 * Splits one period's change in Gross pay (or Total pay) vs the period
 * before into what moved it: regular hours (at the old rate), the rate (on
 * the new hours), OT, commission, bonus, PTO, reimbursements and deductions
 * inside gross, taxes (Total pay only), and whatever's left (state / salary
 * match, guarantees, other lines). Largest first; the parts add up.
 */
export function explainChange(prev: Cell | undefined, cur: Cell | undefined, target: "gross" | "total" = "gross"): { diff: number | null; drivers: Driver[] } {
  const a = prev?.[target];
  const b = cur?.[target];
  if (a == null && b == null) return { diff: null, drivers: [] };
  if (a == null) return { diff: null, drivers: [{ label: "New", text: "No pay in the period before", impact: 0 }] };
  if (b == null) return { diff: null, drivers: [{ label: "None", text: "No pay this period", impact: 0 }] };
  const drivers: Driver[] = [];
  const push = (label: string, text: string, impact: number) => { if (Math.abs(impact) >= 0.005) drivers.push({ label, text, impact }); };
  let explained = 0;
  const rh0 = prev?.regularHours ?? 0;
  const rh1 = cur?.regularHours ?? 0;
  const r0 = prev?.rate;
  const r1 = cur?.rate;
  const rp0 = prev?.regularPay ?? 0;
  const rp1 = cur?.regularPay ?? 0;
  if (r0 != null && r1 != null && (Math.abs(rp0 - rh0 * r0) < 0.05 && Math.abs(rp1 - rh1 * r1) < 0.05)) {
    // Regular pay is exactly hours × rate: split it into the two.
    const hoursEffect = (rh1 - rh0) * r0;
    const rateEffect = rh1 * (r1 - r0);
    push("Hours", `Regular hours ${rh0.toFixed(2)} → ${rh1.toFixed(2)}`, hoursEffect);
    push("Rate", `Rate $${r0.toFixed(2)} → $${r1.toFixed(2)}/hr`, rateEffect);
  } else {
    const hoursNote = prev?.regularHours != null || cur?.regularHours != null ? ` (hours ${rh0.toFixed(2)} → ${rh1.toFixed(2)})` : "";
    push("Regular pay", `Regular pay ${money(rp0)} → ${money(rp1)}${hoursNote}`, rp1 - rp0);
  }
  explained += rp1 - rp0;
  const step = (key: keyof Cell, label: string, text: (x: number, y: number) => string, sign = 1) => {
    const x = prev?.[key] ?? 0;
    const y = cur?.[key] ?? 0;
    push(label, text(x, y), sign * (y - x));
    explained += sign * (y - x);
  };
  step("otPay", "Overtime", (x, y) => `OT pay ${money(x)} → ${money(y)} (OT hours ${(prev?.otHours ?? 0).toFixed(2)} → ${(cur?.otHours ?? 0).toFixed(2)})`);
  step("commission", "Commission", (x, y) => {
    const moved = TICKET_CATEGORIES
      .map((c) => ({ c, a: prev?.[ticketMetric(c.key)] ?? 0, b: cur?.[ticketMetric(c.key)] ?? 0 }))
      .filter(({ a, b }) => Math.abs(b - a) > 0.004)
      .map(({ c, a, b }) => `${c.label} ${fmtValue(a, "count")} → ${fmtValue(b, "count")}`);
    return `Commission ${money(x)} → ${money(y)}${moved.length ? ` (${moved.join(", ")})` : ""}`;
  });
  step("bonus", "Bonus", (x, y) => `Bonus ${money(x)} → ${money(y)}`);
  step("pto", "PTO", (x, y) => `PTO pay ${money(x)} → ${money(y)}`);
  step("grossReimb", "Reimbursements", (x, y) => `Reimbursements ${money(x)} → ${money(y)}`);
  step("grossDeduct", "Deductions", (x, y) => `Deductions ${money(x)} → ${money(y)}`, -1);
  if (target === "total") step("taxes", "Taxes", (x, y) => `Taxes ${money(x)} → ${money(y)}`, -1);
  push("Other", "Other (state / salary match, guarantees, other adjustments)", b - a - explained);
  drivers.sort((x, y) => Math.abs(y.impact) - Math.abs(x.impact));
  return { diff: b - a, drivers };
}

/** A group's value for one period: the sum, or the average for rates. */
function combine(values: number[], kind: MetricKind): number | null {
  if (values.length === 0) return null;
  const sum = values.reduce((a, b) => a + b, 0);
  return kind === "rate" ? sum / values.length : sum;
}

export function PayrollTrendTab({
  runs,
  lineItems,
  employees,
  deactivatedOn,
}: {
  runs: PayrollHistoryRun[];
  lineItems: PayrollHistoryLineItem[];
  /** Every profile, active or not, so past line items still resolve a name. */
  employees: PayrollHistoryPerson[];
  /** Deactivated accounts -> when they were deactivated (null if not logged). */
  deactivatedOn?: Map<string, string | null>;
}) {
  // Latest run per period (a regenerate makes a new one) — same as Payroll History.
  const runByPeriod = useMemo(() => {
    const m = new Map<string, PayrollHistoryRun>();
    for (const r of runs) {
      if (!isPayPeriod(r.period_start, r.period_end)) continue;
      const key = `${r.period_start}|${r.period_end}`;
      const prev = m.get(key);
      if (!prev || (r.generated_at ?? "") > (prev.generated_at ?? "")) m.set(key, r);
    }
    return m;
  }, [runs]);

  const [breakdownPeriods, setBreakdownPeriods] = useState<string[]>([]);
  useEffect(() => {
    getPayrollReviewPeriods()
      .then((list) => setBreakdownPeriods(list.filter((p) => isPayPeriod(p.periodStart, p.periodEnd)).map((p) => `${p.periodStart}|${p.periodEnd}`)))
      .catch((err) => console.error("Payroll Trend: reviewed periods:", err));
  }, []);

  const allPeriods = useMemo(() => [...new Set([...runByPeriod.keys(), ...breakdownPeriods])].sort(), [runByPeriod, breakdownPeriods]);
  const [range, setRange] = useState<(typeof RANGES)[number]>(12);
  const periods = useMemo(() => (range === 0 ? allPeriods : allPeriods.slice(-range)), [allPeriods, range]);

  // Per-period data, loaded once per period and kept when the range changes.
  const [periodData, setPeriodData] = useState<Map<string, PeriodData>>(new Map());
  const [loadingPeriods, setLoadingPeriods] = useState(false);
  useEffect(() => {
    const missing = periods.filter((k) => !periodData.has(k));
    if (missing.length === 0) return;
    let cancelled = false;
    setLoadingPeriods(true);
    const first = missing[0].split("|")[0];
    const last = missing[missing.length - 1].split("|")[0];
    Promise.all([
      getPayrollReviewBreakdownsInRange(first, last).catch((err) => {
        console.error("Payroll Trend: breakdowns:", err);
        return [] as PayrollReviewBreakdown[];
      }),
      Promise.all(missing.map((k) => {
        const [s, e] = k.split("|");
        return Promise.all([
          getTechTaxLinesForPeriod(s, e),
          getAllTechCustomPayItemsForPeriod(s, e).catch((err) => {
            console.error("Payroll Trend: custom lines:", err);
            return [] as TechCustomPayItem[];
          }),
        ]);
      })),
    ])
      .then(([breakdowns, perPeriod]) => {
        if (cancelled) return;
        setPeriodData((prev) => {
          const next = new Map(prev);
          missing.forEach((k, i) => {
            const [s, e] = k.split("|");
            const items = new Map<string, TechCustomPayItem[]>();
            for (const item of perPeriod[i][1]) items.set(item.profileId, [...(items.get(item.profileId) ?? []), item]);
            next.set(k, {
              breakdowns: new Map(breakdowns.filter((b) => b.periodStart === s && b.periodEnd === e).map((b) => [b.profileId, b])),
              taxLines: perPeriod[i][0],
              customItems: items,
            });
          });
          return next;
        });
      })
      .finally(() => { if (!cancelled) setLoadingPeriods(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periods]);

  const [metric, setMetric] = useState<MetricKey>("gross");
  const m = metricOf(metric);

  // ── Everyone with pay in the range, built exactly like Payroll History ──
  const people = useMemo((): Person[] => {
    const empById = new Map(employees.map((e) => [e.id, e]));
    const byId = new Map<string, Person>();
    for (const key of periods) {
      const data = periodData.get(key);
      if (!data) continue;
      const run = runByPeriod.get(key);
      const lineByProfile = new Map(run ? lineItems.filter((li) => li.payroll_run_id === run.id).map((li) => [li.profile_id, li] as const) : []);
      const ids = new Set([...lineByProfile.keys(), ...data.breakdowns.keys()]);
      for (const id of ids) {
        const emp = empById.get(id);
        const li = lineByProfile.get(id) ?? null;
        const review = data.breakdowns.get(id);
        const row = buildHistoryRow(id, emp, li, review, data.taxLines.get(id) ?? []);
        if (row.grossPay == null) continue;
        let p = byId.get(id);
        if (!p) {
          p = {
            id,
            name: row.name,
            department: row.department,
            role: row.role || "Unspecified",
            branch: row.branch || "Unspecified",
            region: row.isPH ? "PH" : "US",
            deactivated: !!deactivatedOn?.has(id),
            deactivatedOn: deactivatedOn?.get(id) ?? null,
            values: new Map(),
            sources: new Map(),
          };
          byId.set(id, p);
        }
        const split = splitPay(row, review);
        const regularHours = review?.regularHours ?? li?.hours_worked ?? null;
        const otHours = review?.otHours ?? li?.overtime_hours ?? null;
        const c: Cell = {
          gross: row.grossPay,
          taxes: split.taxes,
          deductions: split.deductions,
          reimbursements: split.reimbursements,
          total: row.totalPay ?? undefined,
          regularPay: review ? review.regularPay : li?.regular_pay ?? undefined,
          otPay: review ? review.otPay : li?.overtime_pay ?? undefined,
          grossReimb: review ? review.mileageOtherReimb || 0 : 0,
          grossDeduct: review ? (review.deduction || 0) + (review.pretaxInsurance || 0) : 0,
        };
        if (regularHours != null) c.regularHours = Number(regularHours);
        if (otHours != null) c.otHours = Number(otHours);
        if (regularHours != null || otHours != null) c.totalHours = Number(regularHours ?? 0) + Number(otHours ?? 0);
        if (li && li.compensation_type !== "fixed" && Number(li.hourly_rate) > 0) c.rate = Number(li.hourly_rate);
        if (review) {
          c.commission = review.commission;
          c.bonus = review.bonus;
          c.pto = review.ptoPay;
        }
        const items = data.customItems.get(id);
        if (items?.length) {
          const q = customLineQuantities(items);
          if (q.hasMileage) c.miles = q.miles;
          for (const [k, n] of ticketCategoryCounts(items)) c[ticketMetric(k)] = n;
        }
        p.values.set(key, c);
        p.sources.set(key, review ? "review" : "run");
      }
    }
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [employees, periods, periodData, runByPeriod, lineItems, deactivatedOn]);

  // ── Filters ───────────────────────────────────────────────────────────
  const [regions, setRegions] = useState<Set<string>>(new Set());
  const [departments, setDepartments] = useState<Set<string>>(new Set());
  const [roles, setRoles] = useState<Set<string>>(new Set());
  const [branches, setBranches] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");
  const passes = (p: Person, skip?: "region" | "department" | "role" | "branch") =>
    (skip === "region" || regions.size === 0 || regions.has(p.region)) &&
    (skip === "department" || departments.size === 0 || departments.has(p.department)) &&
    (skip === "role" || roles.size === 0 || roles.has(p.role)) &&
    (skip === "branch" || branches.size === 0 || branches.has(p.branch));
  // Each list shows what's left after the other filters, with counts.
  const optionsFor = (field: "region" | "department" | "role" | "branch") => {
    const counts = new Map<string, number>();
    for (const p of people) if (passes(p, field)) counts.set(p[field], (counts.get(p[field]) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  };
  const q = normName(search);
  // Only people with a value for the picked metric somewhere in the range.
  const filtered = people.filter((p) => passes(p) && (!q || normName(p.name).includes(q)) && periods.some((k) => p.values.get(k)?.[metric] != null));

  // ── Graph series ──────────────────────────────────────────────────────
  const [graphBy, setGraphBy] = useState<GraphBy>("person");
  /** Ticked people, id -> color slot (a slot stays with its person); -1 = past the 8 colors, a muted line. */
  const [picked, setPicked] = useState<Map<string, number>>(new Map());
  const addPeople = (prev: Map<string, number>, ids: string[]) => {
    const next = new Map(prev);
    const used = new Set(next.values());
    for (const id of ids) {
      if (next.has(id)) continue;
      const slot = SERIES_COLORS.findIndex((_, i) => !used.has(i));
      next.set(id, slot);
      if (slot >= 0) used.add(slot);
    }
    return next;
  };
  const togglePerson = (id: string) =>
    setPicked((prev) => {
      if (!prev.has(id)) return addPeople(prev, [id]);
      const next = new Map(prev);
      next.delete(id);
      return next;
    });

  const valueOf = (p: Person, key: string) => p.values.get(key)?.[metric] ?? null;
  const filteredKey = filtered.map((p) => p.id).join(",");

  const groupRows = useMemo(() => {
    if (graphBy === "person") return [];
    const field = graphBy === "total" ? null : graphBy;
    const groups = new Map<string, Person[]>();
    for (const p of filtered) {
      const name = field ? p[field] : "Total";
      groups.set(name, [...(groups.get(name) ?? []), p]);
    }
    return [...groups.entries()]
      .map(([name, members]) => ({
        name,
        count: members.length,
        values: new Map(periods.map((k) => [k, combine(members.map((p) => valueOf(p, k)).filter((v): v is number => v != null), m.kind)])),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graphBy, filteredKey, periods, metric, people]);

  const series = useMemo((): { id: string; name: string; color: string; context?: boolean; values: Map<string, number | null> }[] => {
    if (graphBy === "person") {
      const byId = new Map(people.map((p) => [p.id, p]));
      return [...picked.entries()]
        .filter(([id]) => byId.has(id))
        // Muted lines first, so the colored ones draw on top.
        .sort((a, b) => Number(a[1] >= 0) - Number(b[1] >= 0))
        .map(([id, slot]) => {
          const p = byId.get(id)!;
          return { id, name: p.name, color: slot >= 0 ? SERIES_COLORS[slot] : CONTEXT_COLOR, context: slot < 0, values: new Map(periods.map((k) => [k, valueOf(p, k)])) };
        });
    }
    // Groups: the 7 with the most people get their own line (in name order); the rest fold into "Other".
    const shown = groupRows.length > MAX_LINES ? [...groupRows].sort((a, b) => b.count - a.count).slice(0, MAX_LINES - 1).sort((a, b) => a.name.localeCompare(b.name)) : groupRows;
    const rest = groupRows.filter((g) => !shown.includes(g));
    const out = shown.map((g, i) => ({ id: g.name, name: g.name, color: SERIES_COLORS[i], values: g.values }));
    if (rest.length) {
      out.push({
        id: "__other",
        name: `Other (${rest.length})`,
        color: SERIES_COLORS[MAX_LINES - 1],
        values: new Map(periods.map((k) => [k, combine(rest.map((g) => g.values.get(k)).filter((v): v is number => v != null), m.kind)])),
      });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graphBy, picked, people, periods, groupRows, metric]);

  const chartData = periods.map((k) => {
    const row: Record<string, string | number | null> = { period: periodLabel(k) };
    for (const s of series) row[s.id] = s.values.get(k) ?? null;
    return row;
  });

  // ── Table ─────────────────────────────────────────────────────────────
  const [sortBy, setSortBy] = useState<"name" | "change">("name");
  /** People opened in the table to see what changed. */
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const toggleExpanded = (id: string) =>
    setExpanded((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const changeOf = (values: (number | null)[]) => {
    const present = values.filter((v): v is number => v != null);
    if (present.length < 2) return null;
    const first = present[0];
    const last = present[present.length - 1];
    return { diff: last - first, pct: Math.abs(first) > 0.0001 ? ((last - first) / Math.abs(first)) * 100 : null };
  };
  type TableRow = { id: string; name: string; sub: string; values: (number | null)[]; pickable: boolean };
  const tableRows: TableRow[] = (
    graphBy === "person"
      ? filtered.map((p) => ({ id: p.id, name: p.name, sub: [p.department, p.role !== p.department ? p.role : "", p.branch].filter(Boolean).join(" · "), values: periods.map((k) => valueOf(p, k)), pickable: true }))
      : groupRows.map((g) => ({ id: g.name, name: g.name, sub: `${g.count} ${g.count === 1 ? "person" : "people"}`, values: periods.map((k) => g.values.get(k) ?? null), pickable: false }))
  ).sort((a, b) => {
    if (sortBy === "change") return Math.abs(changeOf(b.values)?.diff ?? 0) - Math.abs(changeOf(a.values)?.diff ?? 0);
    return a.name.localeCompare(b.name);
  });

  const personById = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);
  const explainTarget: "gross" | "total" | null = metric === "gross" || metric === "total" ? metric : null;
  const whyTitle = (p: Person, i: number, target: "gross" | "total") => {
    if (i === 0) return undefined;
    const { diff, drivers } = explainChange(p.values.get(periods[i - 1]), p.values.get(periods[i]), target);
    if (diff == null) return drivers[0]?.text;
    return [`${target === "gross" ? "Gross" : "Total pay"} ${signed(diff)} vs ${periodLabel(periods[i - 1])}:`, ...drivers.map((d) => `• ${d.text}: ${signed(d.impact)}`)].join("\n");
  };
  const pickedCount = picked.size;
  const shownPersonIds = graphBy === "person" ? tableRows.map((r) => r.id) : [];
  const shownPicked = shownPersonIds.filter((id) => picked.has(id)).length;
  const allShownPicked = shownPersonIds.length > 0 && shownPicked === shownPersonIds.length;
  const toggleAllShown = () =>
    setPicked((prev) => {
      if (allShownPicked) {
        const next = new Map(prev);
        for (const id of shownPersonIds) next.delete(id);
        return next;
      }
      return addPeople(prev, shownPersonIds);
    });
  const coloredCount = series.filter((s) => !s.context).length;
  const contextCount = series.length - coloredCount;

  const filterList = (title: string, field: "region" | "department" | "role" | "branch", value: Set<string>, set: (s: Set<string>) => void) => {
    const options = optionsFor(field);
    return (
      <div className="min-w-0">
        <div className="flex items-center justify-between mb-1">
          <p className="text-[10px] uppercase tracking-wide text-slate-400">{title}</p>
          {value.size > 0 && (
            <button type="button" onClick={() => set(new Set())} className="text-[10px] text-blue-300 hover:underline">Clear</button>
          )}
        </div>
        <div className="max-h-36 overflow-y-auto rounded-lg border border-white/10 bg-slate-900/60 p-1.5 space-y-0.5">
          {options.length === 0 && <p className="text-xs text-slate-500 px-1">None</p>}
          {options.map(([name, count]) => (
            <label key={name} className="flex items-center gap-2 text-xs text-slate-200 px-1 py-0.5 rounded hover:bg-white/5 cursor-pointer">
              <input
                type="checkbox"
                checked={value.has(name)}
                onChange={() => { const next = new Set(value); if (next.has(name)) next.delete(name); else next.add(name); set(next); }}
                className="accent-blue-500"
              />
              <span className="truncate flex-1">{name}</span>
              <span className="text-slate-500">{count}</span>
            </label>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Controls: one row above the chart */}
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <p className="text-[10px] uppercase tracking-wide text-slate-400 mb-1">Show</p>
          <select
            value={metric}
            onChange={(e) => setMetric(e.target.value as MetricKey)}
            title={m.hint}
            className="bg-slate-900 border border-white/10 rounded-lg px-3 py-2 text-sm text-white"
          >
            {METRICS.filter((x) => !x.group).map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
            {[...new Set(METRICS.filter((x) => x.group).map((x) => x.group!))].map((g) => (
              <optgroup key={g} label={g}>
                {METRICS.filter((x) => x.group === g).map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
              </optgroup>
            ))}
          </select>
        </div>
        <div>
          <p className="text-[10px] uppercase tracking-wide text-slate-400 mb-1">Periods</p>
          <div className="flex rounded-lg border border-white/10 bg-slate-900 p-0.5 text-xs">
            {RANGES.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRange(r)}
                className={`px-2.5 py-1.5 rounded-md transition ${range === r ? "bg-blue-600 text-white" : "text-slate-400 hover:text-white"}`}
              >
                {r === 0 ? "All" : `Last ${r}`}
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="text-[10px] uppercase tracking-wide text-slate-400 mb-1">Graph by</p>
          <div className="flex rounded-lg border border-white/10 bg-slate-900 p-0.5 text-xs">
            {GRAPH_BY.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => setGraphBy(g.id)}
                className={`px-2.5 py-1.5 rounded-md transition ${graphBy === g.id ? "bg-blue-600 text-white" : "text-slate-400 hover:text-white"}`}
              >
                {g.label}
              </button>
            ))}
          </div>
        </div>
        {loadingPeriods && (
          <span className="flex items-center gap-1.5 text-xs text-slate-400 pb-2">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Loading periods…
          </span>
        )}
        <p className="text-xs text-slate-500 pb-2 ml-auto max-w-md">{m.hint}</p>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {filterList("Region", "region", regions, setRegions)}
        {filterList("Department", "department", departments, setDepartments)}
        {filterList("Role", "role", roles, setRoles)}
        {filterList("Branch", "branch", branches, setBranches)}
      </div>

      {/* Graph */}
      <div className="bg-slate-800/50 border border-white/10 rounded-xl p-4">
        <div className="flex items-center justify-between gap-3 mb-2">
          <p className="text-sm font-semibold text-white">
            {m.label}
            <span className="text-slate-400 font-normal">
              {" "}· {graphBy === "person" ? "people ticked below" : graphBy === "total" ? (m.kind === "rate" ? "average" : "total") : `by ${graphBy} (${m.kind === "rate" ? "average" : "total"})`}
            </span>
          </p>
          {graphBy === "person" && pickedCount > 0 && (
            <div className="flex items-center gap-3 text-xs">
              {contextCount > 0 && <span className="text-slate-400">{coloredCount} in color · {contextCount} more in gray</span>}
              <button type="button" onClick={() => setPicked(new Map())} className="text-blue-300 hover:underline">Clear graph</button>
            </div>
          )}
        </div>
        {periods.length === 0 ? (
          <p className="text-sm text-slate-400 py-16 text-center">No saved payroll periods yet.</p>
        ) : series.length === 0 ? (
          <p className="text-sm text-slate-400 py-16 text-center">
            Tick people in the table below to graph them (the first {MAX_LINES} get their own color), or graph by Department, Role, Branch or Total.
          </p>
        ) : (
          <div className="h-96 animate-in fade-in duration-500">
            <ResponsiveContainer width="100%" height="100%">
              {/* Keyed on what's shown, so switching metric / range / grouping replays the draw-in. */}
              <ComposedChart key={`${metric}|${range}|${graphBy}`} data={chartData} margin={{ top: 8, right: 16, bottom: 0, left: 4 }}>
                <defs>
                  {series.filter((x) => !x.context).map((x) => (
                    <linearGradient key={x.id} id={`trend-fill-${x.id.replace(/[^A-Za-z0-9_-]/g, "_")}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={x.color} stopOpacity={0.28} />
                      <stop offset="100%" stopColor={x.color} stopOpacity={0} />
                    </linearGradient>
                  ))}
                </defs>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="period" tick={{ fill: "#9c9c9c", fontSize: 11 }} axisLine={{ stroke: "rgba(255,255,255,0.15)" }} tickLine={false} />
                <YAxis tick={{ fill: "#9c9c9c", fontSize: 11 }} axisLine={false} tickLine={false} width={56} tickFormatter={(v: number) => fmtAxis(v, m.kind)} />
                <Tooltip
                  cursor={{ stroke: "rgba(255,255,255,0.25)", strokeWidth: 1 }}
                  content={({ active, label, payload }) => {
                    if (!active || !payload?.length) return null;
                    // One entry per series (the soft fill under a line repeats its value).
                    const items = payload.filter((p, i, all) => typeof p.value === "number" && all.findIndex((q) => q.dataKey === p.dataKey) === i);
                    const colored = items.filter((p) => p.color !== CONTEXT_COLOR).sort((a, b) => Number(b.value) - Number(a.value));
                    const others = items.filter((p) => p.color === CONTEXT_COLOR).map((p) => Number(p.value));
                    return (
                      <div className="rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-xs shadow-xl">
                        <p className="mb-1 font-semibold text-slate-100">{label}</p>
                        {colored.map((p) => (
                          <div key={String(p.dataKey)} className="flex items-center justify-between gap-4 text-slate-200">
                            <span className="flex items-center gap-1.5"><span className="inline-block h-0.5 w-3 rounded-full" style={{ background: p.color }} />{p.name}</span>
                            <span className="tabular-nums">{fmtValue(Number(p.value), m.kind)}</span>
                          </div>
                        ))}
                        {others.length > 0 && (
                          <div className="mt-1 border-t border-white/10 pt-1 text-slate-400">
                            +{others.length} more · {m.kind === "rate" ? "avg" : "total"} {fmtValue(combine(others, m.kind), m.kind)}
                          </div>
                        )}
                      </div>
                    );
                  }}
                />
                {coloredCount >= 2 && <Legend wrapperStyle={{ fontSize: 12, color: "#efefef" }} iconType="plainline" />}
                {/* Soft fill under up to 3 colored lines; more would muddy the plot. */}
                {coloredCount <= 3 && series.filter((x) => !x.context).map((x) => (
                  <Area
                    key={`fill-${x.id}`}
                    type="monotone"
                    dataKey={x.id}
                    stroke="none"
                    fill={`url(#trend-fill-${x.id.replace(/[^A-Za-z0-9_-]/g, "_")})`}
                    legendType="none"
                    tooltipType="none"
                    connectNulls={false}
                    isAnimationActive
                    animationDuration={900}
                    animationEasing="ease-out"
                  />
                ))}
                {series.map((s) => (
                  <Line
                    key={s.id}
                    type="monotone"
                    dataKey={s.id}
                    name={s.name}
                    stroke={s.color}
                    strokeWidth={s.context ? 1.25 : 2}
                    strokeOpacity={s.context ? 0.55 : 1}
                    legendType={s.context ? "none" : "plainline"}
                    dot={s.context ? false : { r: 4, strokeWidth: 2, stroke: "#0f172a", fill: s.color }}
                    activeDot={s.context ? false : { r: 5, strokeWidth: 2, stroke: "#0f172a" }}
                    connectNulls={false}
                    isAnimationActive={!s.context}
                    animationDuration={900}
                    animationEasing="ease-out"
                  />
                ))}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Table */}
      <div className="bg-slate-800/50 border border-white/10 rounded-xl">
        <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-white/10">
          <p className="text-sm font-semibold text-white">
            {m.label} by period <span className="text-slate-400 font-normal">· {tableRows.length} {graphBy === "person" ? "people" : "groups"}</span>
          </p>
          {graphBy === "person" && (
            <div className="relative">
              <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search name…"
                className="bg-slate-900 border border-white/10 rounded-lg pl-8 pr-3 py-1.5 text-sm text-white placeholder:text-slate-500"
              />
            </div>
          )}
          {graphBy === "person" && <p className="text-xs text-slate-500">Click a name to see what changed.</p>}
          <div className="ml-auto flex items-center gap-2 text-xs text-slate-400">
            Sort
            <select value={sortBy} onChange={(e) => setSortBy(e.target.value as "name" | "change")} className="bg-slate-900 border border-white/10 rounded-lg px-2 py-1 text-xs text-white">
              <option value="name">Name</option>
              <option value="change">Biggest change</option>
            </select>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-[11px] uppercase text-slate-400 border-b border-white/10">
                {graphBy === "person" && (
                  <th className="w-8 px-3 py-2">
                    <SelectAllBox
                      checked={allShownPicked}
                      partly={shownPicked > 0}
                      onChange={toggleAllShown}
                      title={allShownPicked ? "Take everyone shown off the graph" : `Graph everyone shown (${shownPersonIds.length}) — the first ${MAX_LINES} in color, the rest in gray`}
                    />
                  </th>
                )}
                <th className="text-left px-3 py-2 font-medium sticky left-0 bg-slate-900">{graphBy === "person" ? "Name" : GRAPH_BY.find((g) => g.id === graphBy)?.label}</th>
                {periods.map((k) => <th key={k} className="text-right px-3 py-2 font-medium whitespace-nowrap">{periodLabel(k)}</th>)}
                <th className="text-right px-3 py-2 font-medium whitespace-nowrap" title="Last period with a value vs the first one in the range">Change</th>
              </tr>
            </thead>
            <tbody>
              {tableRows.length === 0 && (
                <tr><td colSpan={periods.length + 3} className="px-3 py-10 text-center text-slate-400">{loadingPeriods ? "Loading…" : "Nobody matches these filters."}</td></tr>
              )}
              {tableRows.map((r) => {
                const slot = picked.get(r.id);
                const change = changeOf(r.values);
                const person = r.pickable ? personById.get(r.id) : undefined;
                const isOpen = !!person && expanded.has(r.id);
                return (
                  <Fragment key={r.id}>
                    <tr className={`border-b border-white/5 hover:bg-white/[0.03] ${isOpen ? "bg-white/[0.03]" : ""}`}>
                      {graphBy === "person" && (
                        <td className="px-3 py-2">
                          <input
                            type="checkbox"
                            checked={slot != null}
                            title="Show on the graph"
                            onChange={() => togglePerson(r.id)}
                            className="accent-blue-500"
                          />
                        </td>
                      )}
                      <td className="px-3 py-2 sticky left-0 bg-slate-900">
                        <div className="flex items-center gap-2">
                          {person && (
                            <button type="button" onClick={() => toggleExpanded(r.id)} title="What changed" className="text-slate-400 hover:text-white shrink-0">
                              <ChevronRight className={`h-4 w-4 transition-transform duration-200 ${isOpen ? "rotate-90" : ""}`} />
                            </button>
                          )}
                          {slot != null && <span className="inline-block h-0.5 w-4 rounded-full shrink-0" style={{ background: slot >= 0 ? SERIES_COLORS[slot] : CONTEXT_COLOR }} />}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <button type="button" disabled={!person} onClick={() => toggleExpanded(r.id)} className="text-white truncate text-left hover:underline disabled:no-underline">{r.name}</button>
                              {person?.deactivated && (
                                <span
                                  className="shrink-0 rounded-full border border-red-500/40 bg-red-500/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-red-300"
                                  title="Account deactivated in User Management"
                                >
                                  Deactivated{person.deactivatedOn ? ` · ${fmtDeactivated(person.deactivatedOn)}` : ""}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 truncate">{r.sub}</p>
                          </div>
                        </div>
                      </td>
                      {r.values.map((v, i) => {
                        const prev = i > 0 ? r.values[i - 1] : null;
                        const delta = v != null && prev != null ? v - prev : null;
                        return (
                          <td
                            key={periods[i]}
                            className="px-3 py-2 text-right whitespace-nowrap tabular-nums"
                            title={person && explainTarget ? whyTitle(person, i, explainTarget) : undefined}
                          >
                            <span className={v == null ? "text-slate-600" : "text-slate-100"}>{fmtValue(v, m.kind)}</span>
                            {delta != null && Math.abs(delta) > 0.004 && (
                              <span className={`ml-1 inline-flex items-center text-[10px] ${delta > 0 ? "text-emerald-300" : "text-rose-300"}`}>
                                {delta > 0 ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}
                              </span>
                            )}
                          </td>
                        );
                      })}
                      <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                        {change == null ? (
                          <span className="text-slate-600">—</span>
                        ) : (
                          <span className={Math.abs(change.diff) < 0.005 ? "text-slate-400" : change.diff > 0 ? "text-emerald-300" : "text-rose-300"}>
                            {change.diff > 0 ? "+" : change.diff < 0 ? "−" : ""}
                            {fmtValue(Math.abs(change.diff), m.kind)}
                            {change.pct != null && Math.abs(change.diff) >= 0.005 && <span className="text-slate-400"> ({change.pct > 0 ? "+" : ""}{change.pct.toFixed(0)}%)</span>}
                          </span>
                        )}
                      </td>
                    </tr>
                    {isOpen && person && <PersonDetailRows person={person} periods={periods} />}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

/**
 * A person opened in the table: every number side by side, period by period
 * (the same ones Payroll History shows), where the pay came from, and what
 * moved Gross pay and Total pay vs the period before (largest first).
 */
function PersonDetailRows({ person, periods }: { person: Person; periods: string[] }) {
  const lead = <td className="px-3 py-1" />;
  const labelCell = (text: string, hint?: string) => (
    <td className="px-3 py-1 pl-9 sticky left-0 bg-slate-950 text-[11px] text-slate-400 whitespace-nowrap" title={hint}>{text}</td>
  );
  const whyRow = (target: "gross" | "total") => (
    <tr className="bg-slate-950/60 border-t border-white/5 animate-in fade-in duration-500">
      {lead}
      {labelCell(target === "gross" ? "Why gross changed" : "Why total pay changed", "What moved it vs the period before, largest first")}
      {periods.map((k, i) => {
        if (i === 0) return <td key={k} />;
        const { diff, drivers } = explainChange(person.values.get(periods[i - 1]), person.values.get(k), target);
        return (
          <td key={k} className="px-3 py-1.5 align-top text-right text-[11px] whitespace-nowrap">
            {diff == null ? (
              <span className="text-slate-500">{drivers[0]?.text ?? ""}</span>
            ) : (
              <div className="space-y-0.5">
                <div className={`font-semibold ${Math.abs(diff) < 0.005 ? "text-slate-400" : diff > 0 ? "text-emerald-300" : "text-rose-300"}`}>
                  {target === "gross" ? "Gross" : "Total"} {signed(diff)}
                </div>
                {drivers.slice(0, 4).map((d) => (
                  <div key={d.label} title={`${d.text}: ${signed(d.impact)}`} className="text-slate-300">
                    {d.label} <span className={d.impact > 0 ? "text-emerald-300" : "text-rose-300"}>{signed(d.impact)}</span>
                  </div>
                ))}
              </div>
            )}
          </td>
        );
      })}
      <td />
    </tr>
  );
  return (
    <>
      {METRICS.map((x) => {
        const values = periods.map((k) => person.values.get(k)?.[x.key] ?? null);
        if (values.every((v) => v == null)) return null;
        return (
          <tr key={x.key} className="bg-slate-950/60 animate-in fade-in slide-in-from-top-1 duration-300">
            {lead}
            {labelCell(x.label, x.hint)}
            {values.map((v, i) => {
              const prev = i > 0 ? values[i - 1] : null;
              const delta = v != null && prev != null ? v - prev : null;
              return (
                <td key={periods[i]} className="px-3 py-1 text-right whitespace-nowrap tabular-nums text-[11px]">
                  <span className={v == null ? "text-slate-600" : "text-slate-300"}>{fmtValue(v, x.kind)}</span>
                  {delta != null && Math.abs(delta) > 0.004 && (
                    <span className={`ml-1 ${delta > 0 ? "text-emerald-300" : "text-rose-300"}`}>
                      {delta > 0 ? "+" : "−"}{fmtValue(Math.abs(delta), x.kind)}
                    </span>
                  )}
                </td>
              );
            })}
            <td />
          </tr>
        );
      })}
      <tr className="bg-slate-950/60 animate-in fade-in duration-300">
        {lead}
        {labelCell("Source", "Report = the Tech Activity Report saved at Done. Run = the saved payroll run (Generate Payroll).")}
        {periods.map((k) => {
          const src = person.sources.get(k);
          return (
            <td key={k} className="px-3 py-1 text-right text-[11px] text-slate-500 whitespace-nowrap">
              {src === "review" ? "Report (Done)" : src === "run" ? "Payroll run" : "—"}
            </td>
          );
        })}
        <td />
      </tr>
      {whyRow("gross")}
      {whyRow("total")}
    </>
  );
}
