/**
 * Logistics → Stock Deduction (USAPP's Part → Inventory Reduction) for
 * Marcone, Encompass and SquareTrade parts sitting in stock (Not Used &
 * Stocked / Defective). Rules: src/lib/stockDeduction.ts. Data:
 * src/lib/supabase/stockDeduction.ts (migration 0538).
 *
 * Tabs: This month (per branch vs the start of the month), Return before
 * the deadline, Past the deadline (decision + note per part), Ordered
 * despite stock, Import (xlsx / csv — e.g. SquareTrade's parts list; those
 * parts stay on this report only), Settings (return windows, goal %).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { ChevronLeft, Download, RefreshCw, Save, Trash2, Upload } from "lucide-react";
import { useSmartBack } from "@/hooks/useSmartBack";
import { useAuth } from "@/lib/auth";
import { usePersistedTab } from "@/lib/usePersistedTab";
import { todayISO } from "@/lib/localDate";
import { hasDashboardAccess } from "@/lib/dashboardAccess";
import { getMyProfileId } from "@/lib/supabase/users";
import { downloadStyledReport, type ReportSheet } from "@/lib/styledReportExport";
import type { ModuleDef, SubModuleDef } from "@/lib/modules";
import {
  addDays,
  autoMapColumns,
  buildStockItems,
  daysBetween,
  findHeaderRow,
  IMPORT_FIELDS,
  IMPORT_ROW_STATUSES,
  checkImportRows,
  isCutByExcel,
  orderedDespiteStock,
  PART_RETURN_PICKED_KEY,
  stockDistributorOf,
  monthSummary,
  parseImportRows,
  STOCK_DECISIONS,
  STOCK_DISTRIBUTORS,
  ticketCandidates,
  ticketPartKey,
  topOtherBranch,
  usageByPartAndLocation,
  type ColumnMap,
  type ImportField,
  type ImportRowCheck,
  type ImportRowStatus,
  type MonthRow,
  type ParsedImportRow,
  type PartOrderLine,
  type SnapshotRow,
  type StockDistributor,
  type StockItem,
  type StockSettings,
} from "@/lib/stockDeduction";
import {
  createStockImport,
  deleteStockImport,
  findTicketsByNumbers,
  getPartStatuses,
  getStockSettings,
  loadPartLinesFor,
  loadSnapshots,
  loadStockPageData,
  saveStockDecisions,
  saveStockSettings,
  setImportRowStatus,
  type NewImportRow,
  type StockPageData,
  type StockSettingsRecord,
} from "@/lib/supabase/stockDeduction";

type TabKey = "month" | "before" | "past" | "ordered" | "import" | "settings";
const TABS: { key: TabKey; label: string }[] = [
  { key: "month", label: "This month" },
  { key: "before", label: "Return before the deadline" },
  { key: "past", label: "Past the deadline" },
  { key: "ordered", label: "Ordered despite stock" },
  { key: "import", label: "Import" },
  { key: "settings", label: "Settings" },
];
const TAB_KEYS = TABS.map((t) => t.key);

const SETTINGS_ROLES = ["PARTS_MANAGER", "ADMIN", "SUPERADMIN", "SUPERSUPERADMIN"];

const money = (n: number) => {
  const v = Math.round(n);
  return v < 0 ? `-$${Math.abs(v).toLocaleString("en-US")}` : `$${(v || 0).toLocaleString("en-US")}`;
};
const money2 = (n: number) => {
  const v = Math.round(n * 100) / 100;
  const s = Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return v < 0 ? `-$${s}` : `$${s}`;
};
function usDate(iso: string | null | undefined): string {
  const m = String(iso ?? "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[2]}/${m[3]}/${m[1]}` : "";
}
function stamp(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.toLocaleDateString("en-US")} ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`;
}
function daysLeftClass(n: number | null): string {
  if (n == null) return "";
  if (n < 0) return "sd-red";
  if (n <= 14) return "sd-amber";
  return "";
}

function TicketCell({ ticketNo }: { ticketNo: string }) {
  if (!ticketNo) return <>—</>;
  return (
    <Link className="ticket-link" to="/ticket/$ticketNo" params={{ ticketNo }} target="_blank" rel="noreferrer">
      {ticketNo}
    </Link>
  );
}

export function StockDeductionPage({ mod, sub }: { mod: ModuleDef; sub: SubModuleDef }) {
  const navigate = useNavigate();
  const goBack = useSmartBack(() => navigate({ to: "/m/$module", params: { module: mod.slug } }));
  const { ready, uid, displayName, role, extraRoles } = useAuth();
  const [tab, setTab] = usePersistedTab<TabKey>("ahs:stock-deduction-tab", TAB_KEYS, "month");
  const [distributor, setDistributor] = useState<"" | StockDistributor>("");
  const [location, setLocation] = useState("");
  const [search, setSearch] = useState("");

  const [data, setData] = useState<StockPageData | null>(null);
  const [settings, setSettings] = useState<StockSettingsRecord | null>(null);
  const [snapshots, setSnapshots] = useState<SnapshotRow[]>([]);
  const [lines, setLines] = useState<PartOrderLine[]>([]);
  const [leftStatuses, setLeftStatuses] = useState<Map<string, string>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [profileId, setProfileId] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const reload = useCallback(() => setReloadTick((n) => n + 1), []);

  const today = todayISO();
  const monthStart = `${today.slice(0, 7)}-01`;
  const by = { profileId, name: displayName };
  const canEditSettings = hasDashboardAccess(SETTINGS_ROLES, role, extraRoles);

  useEffect(() => {
    if (ready && uid) getMyProfileId(uid).then(setProfileId).catch(() => setProfileId(null));
  }, [ready, uid]);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const since = addDays(today, -91);
        const [d, s, snaps] = await Promise.all([loadStockPageData(), getStockSettings(), loadSnapshots(since)]);
        if (cancelled) return;
        const items = buildStockItems({ parts: d.parts, ahsKeysOnFileTickets: d.ahsKeysOnFileTickets, importRows: d.importRows, settings: s, today });
        const partNos = [...items.map((i) => i.partNo), ...snaps.map((x) => x.partNo)];
        const [orderLines, statuses] = await Promise.all([
          loadPartLinesFor(partNos, addDays(today, -90)),
          (async () => {
            // Where the parts that left stock since the month's first snapshot went.
            const nowKeys = new Set(items.map((i) => i.key));
            const startDate = snaps.find((x) => x.snapDate >= monthStart)?.snapDate;
            const leftKeys = snaps.filter((x) => x.snapDate === startDate && !nowKeys.has(x.itemKey)).map((x) => x.itemKey);
            const out = new Map<string, string>();
            const partIds = leftKeys.filter((k) => k.startsWith("part:")).map((k) => k.slice(5));
            for (const [id, st] of await getPartStatuses(partIds)) out.set(`part:${id}`, st);
            for (const r of d.importRows) out.set(`import:${r.id}`, r.status);
            return out;
          })(),
        ]);
        if (cancelled) return;
        setData(d);
        setSettings(s);
        setSnapshots(snaps);
        setLines(orderLines);
        setLeftStatuses(statuses);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [ready, reloadTick, today, monthStart]);

  const allItems = useMemo<StockItem[]>(
    () => (data && settings ? buildStockItems({ parts: data.parts, ahsKeysOnFileTickets: data.ahsKeysOnFileTickets, importRows: data.importRows, settings, today }) : []),
    [data, settings, today],
  );
  const usage = useMemo(() => usageByPartAndLocation(lines, today, 90), [lines, today]);
  const usedHere = (it: StockItem) => usage.get(it.partNo.trim().toUpperCase())?.get(it.location) ?? 0;

  const locations = useMemo(() => [...new Set(allItems.map((i) => i.location).filter(Boolean))].sort(), [allItems]);
  const matchesFilters = (it: { distributor: string; location: string }) => (!distributor || it.distributor === distributor) && (!location || it.location === location);
  const matchesSearch = (it: StockItem) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return [it.ticketNo, it.partNo, it.description, it.uniqueId, it.location, it.distributor, it.status].join(" ").toLowerCase().includes(q);
  };
  const items = useMemo(() => allItems.filter(matchesFilters), [allItems, distributor, location]);

  // ── This month ──
  const startDate = useMemo(() => snapshots.find((s) => s.snapDate >= monthStart)?.snapDate ?? null, [snapshots, monthStart]);
  const monthRows = useMemo<MonthRow[]>(() => {
    if (!settings) return [];
    const start = startDate ? snapshots.filter((s) => s.snapDate === startDate && (!distributor || s.distributor === distributor)) : [];
    return monthSummary({ startSnapshot: start, stockNow: allItems.filter((i) => !distributor || i.distributor === distributor), currentStatusByKey: leftStatuses, goalPct: settings.goalPct }).filter(
      (r) => !location || r.location === location,
    );
  }, [snapshots, startDate, allItems, distributor, location, leftStatuses, settings]);

  // ── Return before the deadline ──
  const [within, setWithin] = usePersistedTab<string>("ahs:stock-deduction-within", ["7", "14", "30", "60", "90", "nodate"], "30");
  const beforeRows = useMemo(() => {
    const rows = within === "nodate"
      ? items.filter((i) => i.deadline == null)
      : items.filter((i) => i.daysLeft != null && i.daysLeft >= 0 && i.daysLeft <= Number(within));
    return rows.filter(matchesSearch).sort((a, b) => (a.daysLeft ?? 9999) - (b.daysLeft ?? 9999) || b.amount - a.amount);
  }, [items, within, search]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  useEffect(() => setPicked(new Set()), [within, distributor, location, tab]);

  const openInPartReturn = () => {
    const ids = beforeRows.filter((r) => picked.has(r.key) && r.partId).map((r) => r.partId!) as string[];
    if (!ids.length) return;
    sessionStorage.setItem(PART_RETURN_PICKED_KEY, JSON.stringify({ ids, at: Date.now() }));
    navigate({ to: "/m/$module/$submodule", params: { module: mod.slug, submodule: "part-return" } });
  };

  // ── Past the deadline ──
  const [decisionFilter, setDecisionFilter] = useState("");
  const [edits, setEdits] = useState<Record<string, { decision: string; note: string }>>({});
  const [savingDecisions, setSavingDecisions] = useState(false);
  const decisionOf = (key: string) => edits[key] ?? { decision: data?.decisions.get(key)?.decision ?? "", note: data?.decisions.get(key)?.note ?? "" };
  const pastRows = useMemo(
    () =>
      items
        .filter((i) => i.daysLeft != null && i.daysLeft < 0)
        .filter(matchesSearch)
        .filter((i) => {
          const d = (edits[i.key]?.decision ?? data?.decisions.get(i.key)?.decision) || "";
          return !decisionFilter || (decisionFilter === "__none__" ? !d : d === decisionFilter);
        })
        .sort((a, b) => b.amount - a.amount || (a.daysLeft ?? 0) - (b.daysLeft ?? 0)),
    [items, search, decisionFilter, edits, data],
  );
  const changedDecisions = Object.entries(edits).filter(([key, v]) => {
    const saved = data?.decisions.get(key);
    return (saved?.decision ?? "") !== v.decision || (saved?.note ?? "") !== v.note;
  });
  const saveDecisions = async () => {
    setSavingDecisions(true);
    setError(null);
    try {
      await saveStockDecisions(changedDecisions.map(([itemKey, v]) => ({ itemKey, ...v })), by);
      setMessage(`Saved ${changedDecisions.length} decision${changedDecisions.length === 1 ? "" : "s"}.`);
      setEdits({});
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingDecisions(false);
    }
  };

  // ── Ordered despite stock ──
  const orderedRows = useMemo(
    () => orderedDespiteStock({ orders: lines, stockNow: allItems, snapshots, today }).filter((r) => (!location || r.order.location === location) && (!distributor || stockDistributorOf(r.order.partDist) === distributor)),
    [lines, allItems, snapshots, today, location, distributor],
  );

  useEffect(() => {
    if (!message) return;
    const t = window.setTimeout(() => setMessage(null), 6000);
    return () => window.clearTimeout(t);
  }, [message]);

  // ── Excel ──
  const download = async (kind: "month" | "before" | "past" | "ordered") => {
    const scope = [distributor || "All distributors", location || "All locations"].join(" · ");
    const itemCols = [
      { header: "Distributor", width: 13 },
      { header: "Location", width: 16 },
      { header: "Ticket #", width: 18 },
      { header: "Part #", width: 18 },
      { header: "Description", width: 30 },
      { header: "Unique ID", width: 20 },
      { header: "Date", width: 12 },
      { header: "Counted from", width: 13 },
      { header: "Deadline", width: 12 },
    ];
    let sheet: ReportSheet;
    if (kind === "month") {
      sheet = {
        name: "This month",
        title: "Stock Deduction — This month",
        subtitle: `${scope} · start of month ${startDate ? usDate(startDate) : "(no snapshot yet)"} · goal −${settings?.goalPct ?? 5}%`,
        columns: [
          { header: "Location", width: 18 },
          { header: "Start of month", width: 14, numFmt: '"$"#,##0.00', total: true },
          { header: "Goal", width: 14, numFmt: '"$"#,##0.00', total: true },
          { header: "Now", width: 14, numFmt: '"$"#,##0.00', total: true },
          { header: "Change", width: 10, numFmt: "0.0%" },
          { header: "Added", width: 12, numFmt: '"$"#,##0.00', total: true },
          { header: "Used", width: 12, numFmt: '"$"#,##0.00', total: true },
          { header: "Returned", width: 12, numFmt: '"$"#,##0.00', total: true },
          { header: "Other", width: 12, numFmt: '"$"#,##0.00', total: true },
          { header: "Status", width: 18 },
          { header: "Past the deadline", width: 16, numFmt: '"$"#,##0.00', total: true },
        ],
        rows: monthRows.map((r) => [r.location || "(no location)", startDate ? r.start : null, startDate ? r.goal : null, r.now, r.changePct, r.added, r.used, r.returned, r.other, monthStatus(r, !!startDate), r.pastDeadline]),
        totalsRow: true,
      };
    } else if (kind === "before") {
      sheet = {
        name: "Return before deadline",
        title: "Stock Deduction — Return before the deadline",
        subtitle: `${scope} · ${within === "nodate" ? "no date" : `deadline within ${within} days`} · ${beforeRows.length} lines, ${money2(beforeRows.reduce((s, r) => s + r.amount, 0))}`,
        columns: [...itemCols, { header: "Days left", width: 10 }, { header: "Status", width: 18 }, { header: "Qty", width: 7, total: true }, { header: "Used 90 days", width: 12 }, { header: "Price", width: 11, numFmt: '"$"#,##0.00' }, { header: "Amount", width: 12, numFmt: '"$"#,##0.00', total: true }],
        rows: beforeRows.map((r) => [r.distributor, r.location, r.ticketNo, r.partNo, r.description, r.uniqueId, usDate(r.baseDate), r.baseLabel ?? "", usDate(r.deadline), r.daysLeft, r.status, r.qty, usedHere(r), r.price, r.amount]),
        totalsRow: true,
      };
    } else if (kind === "past") {
      sheet = {
        name: "Past the deadline",
        title: "Stock Deduction — Past the deadline",
        subtitle: `${scope} · ${pastRows.length} lines, ${money2(pastRows.reduce((s, r) => s + r.amount, 0))}`,
        columns: [...itemCols, { header: "Age (days)", width: 10 }, { header: "Status", width: 18 }, { header: "Qty", width: 7, total: true }, { header: "Amount", width: 12, numFmt: '"$"#,##0.00', total: true }, { header: "Used here (90 days)", width: 12 }, { header: "Used at", width: 18 }, { header: "Decision", width: 22 }, { header: "Note", width: 30, wrap: true }, { header: "Decided by", width: 18 }, { header: "Decided", width: 18 }],
        rows: pastRows.map((r) => {
          const other = topOtherBranch(usage, r.partNo, r.location);
          const saved = data?.decisions.get(r.key);
          const d = decisionOf(r.key);
          return [r.distributor, r.location, r.ticketNo, r.partNo, r.description, r.uniqueId, usDate(r.baseDate), r.baseLabel ?? "", usDate(r.deadline), r.age, r.status, r.qty, r.amount, usedHere(r), other ? `${other.location} (${other.count})` : "", d.decision, d.note, saved?.decidedByName ?? "", stamp(saved?.decidedAt)];
        }),
        totalsRow: true,
      };
    } else {
      sheet = {
        name: "Ordered despite stock",
        title: "Stock Deduction — Ordered despite stock",
        subtitle: `${scope} · last 90 days · ${orderedRows.length} lines`,
        columns: [{ header: "PO date", width: 12 }, { header: "Location", width: 16 }, { header: "Part #", width: 18 }, { header: "Description", width: 30 }, { header: "Ordered for ticket", width: 18 }, { header: "Distributor", width: 18 }, { header: "Status", width: 16 }, { header: "Qty", width: 7 }, { header: "Price", width: 11, numFmt: '"$"#,##0.00' }, { header: "In stock then", width: 34, wrap: true }, { header: "How we know", width: 16 }],
        rows: orderedRows.map((r) => [usDate(r.order.poDate), r.order.location, r.order.partNo, r.order.description, r.order.ticketNo, r.order.partDist, r.order.status, r.order.quantity, r.order.price, r.stock.map((s) => `${s.ticketNo || s.key.slice(0, 13)} ×${s.qty}${s.since ? ` since ${usDate(s.since)}` : ""}`).join("; "), r.estimated ? "Estimated" : "Day's snapshot"]),
      };
    }
    try {
      await downloadStyledReport(`Stock Deduction ${sheet.name} ${today}.xlsx`, [sheet]);
    } catch (err) {
      setError(`Download failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const totalOf = (rows: StockItem[]) => rows.reduce((s, r) => s + r.amount, 0);

  return (
    <div className="min-h-screen flex flex-col">
      <main className="flex-1 w-full min-w-0 px-4 lg:px-6 py-8">
        <style>{`
          .sd-panel { width: 100%; min-width: 0; }
          .sd-panel + .sd-panel { margin-top: 0.9rem; }
          .sd-filters { display: flex; flex-wrap: wrap; gap: 0.75rem; align-items: flex-end; }
          .sd-field { display: flex; flex-direction: column; gap: 0.25rem; min-width: 170px; }
          .sd-field label { font-size: 0.78rem; font-weight: 700; color: #e5e7eb; }
          .sd-field input, .sd-field select, .sd-input { padding: 0.5rem 0.65rem; border-radius: 6px; border: 1px solid rgba(255,255,255,0.2); background: rgba(17,24,39,0.95); color: #fff; font-size: 0.85rem; }
          .sd-tabs { display: flex; flex-wrap: wrap; gap: 0.5rem; margin: 1.1rem 0; }
          .sd-tab { padding: 0.6rem 1.2rem; border: 1px solid rgba(255,255,255,0.2); background: rgba(255,255,255,0.05); color: #fff; border-radius: 8px; cursor: pointer; font-size: 0.88rem; font-weight: 600; }
          .sd-tab:hover { background: rgba(255,255,255,0.1); }
          .sd-tab.active { background: #1d4ed8; border-color: #1d4ed8; }
          .sd-actions { display: flex; align-items: center; gap: 0.6rem; flex-wrap: wrap; margin-bottom: 0.7rem; justify-content: space-between; }
          .sd-info { font-size: 0.84rem; font-weight: 600; color: #bfdbfe; }
          .sd-note { font-size: 0.78rem; color: #94a3b8; }
          .sd-btn { display: inline-flex; align-items: center; gap: 0.4rem; padding: 0.45rem 0.85rem; border-radius: 6px; border: 1px solid #2563eb; background: #2563eb; color: #fff; font-size: 0.82rem; font-weight: 600; cursor: pointer; }
          .sd-btn:hover:not(:disabled) { background: #1d4ed8; }
          .sd-btn.ghost { background: rgba(255,255,255,0.05); border-color: rgba(255,255,255,0.2); }
          .sd-btn.danger { background: transparent; border-color: rgba(248,113,113,0.5); color: #fca5a5; }
          .sd-btn:disabled { opacity: 0.5; cursor: not-allowed; }
          .sd-wrap { overflow-x: auto; border: 1px solid rgba(255,255,255,0.2); border-radius: 8px; background: #111827; max-width: 100%; }
          .sd-table { width: 100%; border-collapse: collapse; font-size: 0.8rem; white-space: nowrap; }
          .sd-table thead tr { background: #1e3a5f; color: #fff; }
          .sd-table th { padding: 0.5rem 0.65rem; text-align: left; font-weight: 700; border-bottom: 2px solid #2563eb; }
          .sd-table td { padding: 0.42rem 0.65rem; border-bottom: 1px solid rgba(255,255,255,0.1); color: #e5e7eb; vertical-align: middle; }
          .sd-table tbody tr:hover { background: rgba(255,255,255,0.04); }
          .sd-table tfoot td { font-weight: 700; border-top: 2px solid rgba(255,255,255,0.25); color: #fff; }
          .sd-table .num { text-align: right; }
          .sd-table .wrap { white-space: normal; min-width: 180px; }
          .sd-table select, .sd-table input[type=text] { padding: 0.22rem 0.4rem; border-radius: 4px; border: 1px solid rgba(255,255,255,0.25); background: #0b1220; color: #fff; font-size: 0.78rem; }
          .sd-red { color: #f87171 !important; font-weight: 700; }
          .sd-amber { color: #fbbf24 !important; font-weight: 700; }
          .sd-green { color: #4ade80 !important; font-weight: 700; }
          .ticket-link { color: #60a5fa; text-decoration: none; font-weight: 600; }
          .ticket-link:hover { text-decoration: underline; }
          .sd-banner { border: 1px solid rgba(251,191,36,0.45); background: rgba(251,191,36,0.08); color: #fde68a; border-radius: 8px; padding: 0.6rem 0.85rem; font-size: 0.82rem; margin-bottom: 0.9rem; }
          .sd-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 0.6rem; }
          .sd-tag { display: inline-block; padding: 0.1rem 0.45rem; border-radius: 999px; font-size: 0.7rem; font-weight: 700; background: rgba(255,255,255,0.08); color: #cbd5e1; }
        `}</style>

        <div className="mb-4">
          <div className="flex items-center gap-3 mb-6">
            <button type="button" onClick={goBack} className="btn hover:bg-white/15"><ChevronLeft className="h-4 w-4" /></button>
          </div>
          <h1 className="text-4xl font-display font-bold tracking-tight mb-2">{sub.title}</h1>
          <p className="text-sm text-muted-foreground">
            Marcone, Encompass and SquareTrade parts sitting in stock (Not Used &amp; Stocked or Defective) and their return deadline — Marcone{" "}
            {settings?.days.Marcone ?? 90} days from the invoice, Encompass {settings?.days.Encompass ?? 30} days, SquareTrade {settings?.days.SquareTrade ?? 30} days.
          </p>
        </div>

        {data?.tablesMissing && (
          <div className="sd-banner">
            Stock Deduction's tables aren't set up yet (migration 0538). The lists below work from the parts already; Import, decisions, settings and the start-of-month value need it.
          </div>
        )}

        <div className="glass-panel sd-panel">
          <div className="sd-filters">
            <div className="sd-field">
              <label htmlFor="sdDistributor">Distributor</label>
              <select id="sdDistributor" value={distributor} onChange={(e) => setDistributor(e.target.value as "" | StockDistributor)}>
                <option value="">All</option>
                {STOCK_DISTRIBUTORS.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </div>
            <div className="sd-field">
              <label htmlFor="sdLocation">Location</label>
              <select id="sdLocation" value={location} onChange={(e) => setLocation(e.target.value)}>
                <option value="">All</option>
                {locations.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
            </div>
            <div className="sd-field" style={{ minWidth: 220 }}>
              <label htmlFor="sdSearch">Search</label>
              <input id="sdSearch" type="text" placeholder="ticket, part #, description…" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <button type="button" className="sd-btn ghost" onClick={reload} disabled={loading}>
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
            </button>
          </div>
        </div>

        <div className="sd-tabs">
          {TABS.map((t) => (
            <button key={t.key} type="button" className={`sd-tab ${tab === t.key ? "active" : ""}`} onClick={() => setTab(t.key)}>{t.label}</button>
          ))}
        </div>

        {error && <p className="text-sm text-red-400 mb-3">{error}</p>}
        {message && <p className="text-sm text-green-300 mb-3">{message}</p>}

        {loading && !data ? (
          <p className="text-sm text-muted-foreground py-6">Loading…</p>
        ) : !data || !settings ? null : tab === "month" ? (
          <MonthTab rows={monthRows} startDate={startDate} goalPct={settings.goalPct} onDownload={() => download("month")} />
        ) : tab === "before" ? (
          <div className="glass-panel sd-panel">
            <div className="sd-actions">
              <div className="flex items-center gap-3 flex-wrap">
                <div className="sd-field" style={{ minWidth: 150 }}>
                  <label htmlFor="sdWithin">Deadline within</label>
                  <select id="sdWithin" value={within} onChange={(e) => setWithin(e.target.value)}>
                    {["7", "14", "30", "60", "90"].map((d) => <option key={d} value={d}>{d} days</option>)}
                    <option value="nodate">No date (can't tell)</option>
                  </select>
                </div>
                <button type="button" className="sd-btn" disabled={![...picked].some((k) => beforeRows.find((r) => r.key === k)?.partId)} onClick={openInPartReturn}>
                  Open the selected in Part Return
                </button>
                <button type="button" className="sd-btn ghost" onClick={() => download("before")}><Download className="h-3.5 w-3.5" /> Excel</button>
                <span className="sd-info">{beforeRows.length} lines, {money2(totalOf(beforeRows))}</span>
              </div>
            </div>
            <div className="sd-wrap">
              <table className="sd-table">
                <thead>
                  <tr>
                    <th>
                      <input
                        type="checkbox"
                        aria-label="Select all"
                        checked={beforeRows.some((r) => r.partId) && beforeRows.filter((r) => r.partId).every((r) => picked.has(r.key))}
                        onChange={(e) => setPicked(e.target.checked ? new Set(beforeRows.filter((r) => r.partId).map((r) => r.key)) : new Set())}
                      />
                    </th>
                    <th>Distributor</th><th>Location</th><th>Ticket #</th><th>Part #</th><th>Description</th><th>Unique ID</th>
                    <th>Date</th><th>Deadline</th><th className="num">Days left</th><th>Status</th><th className="num">Qty</th>
                    <th className="num">Used 90 days</th><th className="num">Price</th><th className="num">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {beforeRows.length === 0 ? (
                    <tr><td colSpan={15} className="text-center py-8 text-muted-foreground">Nothing due in this window.</td></tr>
                  ) : beforeRows.map((r) => (
                    <tr key={r.key}>
                      <td>
                        {r.partId ? (
                          <input type="checkbox" checked={picked.has(r.key)} onChange={() => setPicked((p) => { const n = new Set(p); if (n.has(r.key)) n.delete(r.key); else n.add(r.key); return n; })} />
                        ) : <span className="sd-tag" title="From an uploaded file — not a part line in AHS">file</span>}
                      </td>
                      <td>{r.distributor}</td>
                      <td>{r.location || "—"}</td>
                      <td><TicketCell ticketNo={r.ticketNo} /></td>
                      <td>{r.partNo}</td>
                      <td className="wrap">{r.description || "—"}</td>
                      <td>{r.uniqueId || "—"}</td>
                      <td title={r.baseLabel ?? ""}>{usDate(r.baseDate) || "—"}{r.baseLabel && r.baseLabel !== "Invoice" ? <span className="sd-note"> ({r.baseLabel})</span> : null}</td>
                      <td>{usDate(r.deadline) || "—"}{r.deadlineFromFile ? <span className="sd-note"> (file)</span> : null}</td>
                      <td className={`num ${daysLeftClass(r.daysLeft)}`}>{r.daysLeft ?? "—"}</td>
                      <td>{r.status}</td>
                      <td className="num">{r.qty}</td>
                      <td className="num">{usedHere(r)}</td>
                      <td className="num">{r.price ? money2(r.price) : "—"}</td>
                      <td className="num">{r.amount ? money2(r.amount) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="sd-note mt-2">
              Date = invoice date (else PO date, else received date). Used 90 days = lines of the same part # used at this branch with a PO date in the last 90 days. Only AHS part lines can be opened in Part Return; parts from an uploaded file are marked "file".
            </p>
          </div>
        ) : tab === "past" ? (
          <div className="glass-panel sd-panel">
            <div className="sd-actions">
              <div className="flex items-center gap-3 flex-wrap">
                <button type="button" className="sd-btn" disabled={!changedDecisions.length || savingDecisions || data.tablesMissing} onClick={saveDecisions}>
                  <Save className="h-3.5 w-3.5" /> {savingDecisions ? "Saving…" : `Save the decisions${changedDecisions.length ? ` (${changedDecisions.length})` : ""}`}
                </button>
                <div className="sd-field" style={{ minWidth: 190 }}>
                  <label htmlFor="sdDecisionFilter">Decision</label>
                  <select id="sdDecisionFilter" value={decisionFilter} onChange={(e) => setDecisionFilter(e.target.value)}>
                    <option value="">All</option>
                    <option value="__none__">Not decided</option>
                    {STOCK_DECISIONS.map((d) => <option key={d} value={d}>{d}</option>)}
                  </select>
                </div>
                <button type="button" className="sd-btn ghost" onClick={() => download("past")}><Download className="h-3.5 w-3.5" /> Excel</button>
                <span className="sd-info">{pastRows.length} lines, {money2(totalOf(pastRows))}</span>
              </div>
            </div>
            <div className="sd-wrap">
              <table className="sd-table">
                <thead>
                  <tr>
                    <th>Part #</th><th>Description</th><th>Distributor</th><th>Location</th><th>Ticket #</th><th>Unique ID</th><th>Date</th><th>Deadline</th>
                    <th className="num">Age (days)</th><th>Status</th><th className="num">Qty</th><th className="num">Amount</th><th className="num">Used here 90 days</th>
                    <th>Used at</th><th>Decision</th><th>Note</th><th>Decided by</th><th>Decided</th>
                  </tr>
                </thead>
                <tbody>
                  {pastRows.length === 0 ? (
                    <tr><td colSpan={18} className="text-center py-8 text-muted-foreground">Nothing past the deadline.</td></tr>
                  ) : pastRows.map((r) => {
                    const d = decisionOf(r.key);
                    const saved = data.decisions.get(r.key);
                    const other = topOtherBranch(usage, r.partNo, r.location);
                    const setEdit = (patch: Partial<{ decision: string; note: string }>) => setEdits((cur) => ({ ...cur, [r.key]: { ...d, ...patch } }));
                    return (
                      <tr key={r.key}>
                        <td>{r.partNo}</td>
                        <td className="wrap">{r.description || "—"}</td>
                        <td>{r.distributor}{r.source === "import" ? <> <span className="sd-tag">file</span></> : null}</td>
                        <td>{r.location || "—"}</td>
                        <td><TicketCell ticketNo={r.ticketNo} /></td>
                        <td>{r.uniqueId || "—"}</td>
                        <td>{usDate(r.baseDate) || "—"}</td>
                        <td className="sd-red">{usDate(r.deadline)}</td>
                        <td className="num">{r.age ?? "—"}</td>
                        <td>{r.status}</td>
                        <td className="num">{r.qty}</td>
                        <td className="num">{r.amount ? money2(r.amount) : "—"}</td>
                        <td className="num">{usedHere(r)}</td>
                        <td>{other ? `${other.location} (${other.count})` : "—"}</td>
                        <td>
                          <select value={d.decision} onChange={(e) => setEdit({ decision: e.target.value })} disabled={data.tablesMissing}>
                            <option value="">—</option>
                            {STOCK_DECISIONS.map((x) => <option key={x} value={x}>{x}</option>)}
                          </select>
                        </td>
                        <td><input type="text" value={d.note} placeholder="Note" onChange={(e) => setEdit({ note: e.target.value })} disabled={data.tablesMissing} style={{ minWidth: 180 }} /></td>
                        <td>{saved?.decidedByName ?? ""}</td>
                        <td>{stamp(saved?.decidedAt)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="sd-note mt-2">Used at = the other branch that used the same part # the most in the last 90 days (a transfer candidate).</p>
          </div>
        ) : tab === "ordered" ? (
          <div className="glass-panel sd-panel">
            <div className="sd-actions">
              <span className="sd-info">
                {orderedRows.length} part line{orderedRows.length === 1 ? "" : "s"} ordered in the last 90 days while the same part # was in stock at that branch ·{" "}
                {money2(orderedRows.reduce((s, r) => s + r.order.price * (r.order.quantity || 1), 0))}
              </span>
              <button type="button" className="sd-btn ghost" onClick={() => download("ordered")}><Download className="h-3.5 w-3.5" /> Excel</button>
            </div>
            <div className="sd-wrap">
              <table className="sd-table">
                <thead>
                  <tr><th>PO date</th><th>Location</th><th>Part #</th><th>Description</th><th>Ordered for</th><th>Distributor</th><th>Status</th><th className="num">Qty</th><th className="num">Price</th><th>In stock then</th><th>How we know</th></tr>
                </thead>
                <tbody>
                  {orderedRows.length === 0 ? (
                    <tr><td colSpan={11} className="text-center py-8 text-muted-foreground">No orders while the part was in stock.</td></tr>
                  ) : orderedRows.map((r) => (
                    <tr key={r.order.id}>
                      <td>{usDate(r.order.poDate)}</td>
                      <td>{r.order.location || "—"}</td>
                      <td>{r.order.partNo}</td>
                      <td className="wrap">{r.order.description || "—"}</td>
                      <td><TicketCell ticketNo={r.order.ticketNo} /></td>
                      <td>{r.order.partDist || "—"}</td>
                      <td>{r.order.status}</td>
                      <td className="num">{r.order.quantity}</td>
                      <td className="num">{r.order.price ? money2(r.order.price) : "—"}</td>
                      <td className="wrap">{r.stock.map((s) => `${s.ticketNo || "snapshot"} ×${s.qty}${s.since ? ` since ${usDate(s.since)}` : ""}`).join("; ")}</td>
                      <td>{r.estimated ? <span className="sd-tag" title="Before snapshots started: today's stock whose date is before the order — the part may not have been in stock yet that day.">Estimated</span> : "Day's snapshot"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="sd-note mt-2">
              "Day's snapshot" = the part # was Not Used &amp; Stocked at that branch on the order day (saved every morning from now on). "Estimated" = before the first snapshot; AHS doesn't record when a part became stock, so it's checked against today's stock and its invoice / PO date.
            </p>
          </div>
        ) : tab === "import" ? (
          <ImportTab
            data={data}
            settings={settings}
            today={today}
            distributorFilter={distributor}
            search={search}
            by={by}
            onSaved={(msg) => { setMessage(msg); reload(); }}
            onError={setError}
            onRowStatus={(rowId, status, byName) =>
              setData((d) => (d ? { ...d, importRows: d.importRows.map((r) => (r.id === rowId ? { ...r, status, statusByName: byName, statusAt: new Date().toISOString() } : r)) } : d))
            }
          />
        ) : (
          <SettingsTab settings={settings} canEdit={canEditSettings && !data.tablesMissing} by={by} onSaved={() => { setMessage("Settings saved."); reload(); }} onError={setError} />
        )}
      </main>
    </div>
  );
}

function monthStatus(r: MonthRow, hasStart: boolean): string {
  if (!hasStart) return "";
  return r.toGo <= 0 ? "Goal reached" : `${money(r.toGo)} to go`;
}

function MonthTab({ rows, startDate, goalPct, onDownload }: { rows: MonthRow[]; startDate: string | null; goalPct: number; onDownload: () => void }) {
  const hasStart = !!startDate;
  const sum = (k: keyof MonthRow) => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0);
  const total: MonthRow = {
    location: "Total", start: sum("start"), goal: sum("goal"), now: sum("now"), changePct: null, added: sum("added"), used: sum("used"),
    returned: sum("returned"), other: sum("other"), pastDeadline: sum("pastDeadline"), toGo: sum("now") - sum("goal"),
  };
  total.changePct = total.start > 0 ? (total.now - total.start) / total.start : null;
  const cell = (r: MonthRow) => (
    <>
      <td className="num">{hasStart ? money(r.start) : "—"}</td>
      <td className="num">{hasStart ? money(r.goal) : "—"}</td>
      <td className="num">{money(r.now)}</td>
      <td className={`num ${r.changePct != null && r.changePct > 0 ? "sd-red" : r.changePct != null && r.changePct < 0 ? "sd-green" : ""}`}>
        {hasStart && r.changePct != null ? `${r.changePct > 0 ? "+" : ""}${(r.changePct * 100).toFixed(1)}%` : "—"}
      </td>
      <td className="num">{hasStart ? money(r.added) : "—"}</td>
      <td className="num">{hasStart ? (r.used ? `-${money(r.used)}` : "$0") : "—"}</td>
      <td className="num">{hasStart ? (r.returned ? `-${money(r.returned)}` : "$0") : "—"}</td>
      <td className="num">{hasStart ? money(-r.other) : "—"}</td>
      <td className={hasStart ? (r.toGo <= 0 ? "sd-green" : "sd-red") : ""}>{monthStatus(r, hasStart) || "—"}</td>
      <td className="num">{money(r.pastDeadline)}</td>
    </>
  );
  return (
    <div className="glass-panel sd-panel">
      <div className="sd-actions">
        <span className="sd-info">
          {hasStart ? `Start of month = the stock on ${usDate(startDate)}` : "No start-of-month value yet"} · Goal = {goalPct}% less than the start
        </span>
        <button type="button" className="sd-btn ghost" onClick={onDownload}><Download className="h-3.5 w-3.5" /> Excel</button>
      </div>
      {!hasStart && (
        <p className="sd-note mb-2">
          AHS keeps no history of part statuses, so the start-of-month value can't be rebuilt for past days. The stock is saved every morning from now on (hourly job, first run of the day); the first full month to compare is next month.
        </p>
      )}
      <div className="sd-wrap">
        <table className="sd-table">
          <thead>
            <tr>
              <th>Location</th><th className="num">Start of month</th><th className="num">Goal (−{goalPct}%)</th><th className="num">Now</th><th className="num">Change</th>
              <th className="num">Added</th><th className="num">Used</th><th className="num">Returned</th><th className="num">Other</th><th>Status</th><th className="num">Past the deadline</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={11} className="text-center py-8 text-muted-foreground">Nothing in stock.</td></tr>
            ) : rows.map((r) => (
              <tr key={r.location}>
                <td>{r.location || "(no location)"}</td>
                {cell(r)}
              </tr>
            ))}
          </tbody>
          {rows.length > 1 && (
            <tfoot>
              <tr><td>Total</td>{cell(total)}</tr>
            </tfoot>
          )}
        </table>
      </div>
      <p className="sd-note mt-2">
        Added = parts that became stock this month. Used / Returned = parts that left stock and are now Used / Claimed or in an RA status. Other = anything else that moved the value (status changed back, price edited). Values are qty × price; SquareTrade parts have no price in AHS.
      </p>
    </div>
  );
}

// ── Import ─────────────────────────────────────────────────────────────────

interface MatchedRow extends ParsedImportRow {
  ticketId: string | null;
  ticketNo: string | null;
  location: string;
  dueShown: string | null;
  dueComputed: boolean;
}

type PreviewRow = MatchedRow & ImportRowCheck;

function ImportTab({
  data,
  settings,
  today,
  distributorFilter,
  search,
  by,
  onSaved,
  onError,
  onRowStatus,
}: {
  data: StockPageData;
  settings: StockSettings;
  today: string;
  distributorFilter: "" | StockDistributor;
  search: string;
  by: { profileId: string | null; name: string | null };
  onSaved: (msg: string) => void;
  onError: (msg: string | null) => void;
  /** A file part's status changed — the page's other tabs use it right away. */
  onRowStatus: (id: string, status: ImportRowStatus, byName: string | null) => void;
}) {
  const [distributor, setDistributor] = useState<StockDistributor>("SquareTrade");
  const [fileName, setFileName] = useState("");
  const [sheetRows, setSheetRows] = useState<unknown[][] | null>(null);
  const [headerRow, setHeaderRow] = useState(0);
  const [map, setMap] = useState<ColumnMap>({});
  const [matched, setMatched] = useState<MatchedRow[] | null>(null);
  /** Lines that look like the same row twice but the user said to add. */
  const [addAnyway, setAddAnyway] = useState<Set<number>>(new Set());
  const setPreview = (v: null) => { setMatched(v); setAddAnyway(new Set()); };
  const preview = useMemo<PreviewRow[] | null>(() => {
    if (!matched) return null;
    const checks = checkImportRows(distributor, matched, data.importRows, data.savedDedupeKeys, addAnyway);
    return matched.map((r, i) => ({ ...r, ...checks[i] }));
  }, [matched, distributor, data.importRows, data.savedDedupeKeys, addAnyway]);
  const [busy, setBusy] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"" | ImportRowStatus>("");

  const headers = useMemo(() => (sheetRows?.[headerRow] ?? []).map((h) => String(h ?? "").trim()).filter(Boolean), [sheetRows, headerRow]);

  const mapFor = (dist: StockDistributor, hs: string[]): ColumnMap => {
    const auto = autoMapColumns(hs);
    const previous = data.imports.find((i) => i.distributor === dist)?.columnMap ?? {};
    const prevFits = Object.values(previous).every((h) => !h || hs.includes(String(h)));
    return prevFits && Object.keys(previous).length ? { ...auto, ...previous } : auto;
  };

  const readFile = async (f: File) => {
    onError(null);
    setPreview(null);
    setBusy("Reading the file…");
    try {
      const XLSX = await import("xlsx");
      const isCsv = /\.(csv|txt)$/i.test(f.name);
      // CSV as text with raw values (keeps long tracking #s as written); xlsx as numbers / Excel dates.
      const wb = isCsv ? XLSX.read(await f.text(), { type: "string", raw: true }) : XLSX.read(await f.arrayBuffer(), { type: "array" });
      const ws = wb.Sheets[wb.SheetNames[0]];
      if (!ws) throw new Error("The file has no sheet.");
      const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: "", raw: true, blankrows: false });
      if (!rows.length) throw new Error("The file is empty.");
      const h = findHeaderRow(rows);
      const hs = (rows[h] ?? []).map((x) => String(x ?? "").trim()).filter(Boolean);
      setSheetRows(rows);
      setHeaderRow(h);
      setFileName(f.name);
      setMap(mapFor(distributor, hs));
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
      setSheetRows(null);
    } finally {
      setBusy(null);
    }
  };

  const buildPreview = async () => {
    if (!sheetRows) return;
    onError(null);
    setBusy("Matching tickets…");
    try {
      const parsed = parseImportRows(sheetRows, headerRow, map);
      const candidates = parsed.flatMap((r) => ticketCandidates(r.claim));
      const found = await findTicketsByNumbers(candidates);
      const out: MatchedRow[] = parsed.map((r) => {
        const hit = ticketCandidates(r.claim).find((c) => found.has(c));
        const t = hit ? found.get(hit)! : null;
        const base = distributor === "SquareTrade" ? r.orderDate ?? r.shipDate : r.shipDate ?? r.orderDate;
        const dueShown = r.dueDate ?? (base ? addDays(base, settings.days[distributor]) : null);
        return { ...r, ticketId: t?.id ?? null, ticketNo: hit ?? null, location: t?.location ?? "", dueShown, dueComputed: !r.dueDate && !!dueShown };
      });
      setMatched(out);
      setAddAnyway(new Set());
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    if (!preview) return;
    const fresh = preview.filter((r) => r.result === "new" && r.key);
    setBusy("Saving…");
    onError(null);
    try {
      const rows: NewImportRow[] = fresh.map((r) => ({
        claim_no: r.claim || null,
        ticket_id: r.ticketId,
        ticket_no: r.ticketNo,
        part_no: r.partNo,
        part_desc: r.description || null,
        supplier: r.supplier || null,
        invoice_no: r.invoiceNo || null,
        order_date: r.orderDate,
        ship_date: r.shipDate,
        due_date: r.dueDate,
        tracking_no: r.trackingNo || null,
        qty: r.qty,
        price: r.price,
        core_charged: r.coreCharged || null,
        dedupe_key: r.key!,
      }));
      const { added } = await createStockImport({ distributor, fileName, columnMap: map, rowCount: preview.length, skippedCount: preview.length - fresh.length, rows, by });
      setPreview(null);
      setSheetRows(null);
      setFileName("");
      const skipped = preview.length - added;
      onSaved(
        added
          ? `Saved ${added} part${added === 1 ? "" : "s"} from ${fileName}${skipped ? ` (${skipped} skipped)` : ""}.${added < fresh.length ? ` ${fresh.length - added} had just been saved by someone else.` : ""} Set each one's status below.`
          : `Nothing new in ${fileName} — someone saved these parts a moment ago.`,
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const undo = async (id: string, name: string, count: number) => {
    if (!window.confirm(`Remove the upload "${name}" and its ${count} part${count === 1 ? "" : "s"} from this report? Their statuses and decisions go too.`)) return;
    setBusy("Removing…");
    try {
      await deleteStockImport(id);
      onSaved(`Removed "${name}".`);
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const changeStatus = async (id: string, status: ImportRowStatus) => {
    const before = data.importRows.find((r) => r.id === id);
    onRowStatus(id, status, by.name);
    try {
      await setImportRowStatus(id, status, by.name);
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
      if (before) onRowStatus(id, before.status, before.statusByName);
    }
  };

  const fileRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.importRows
      .filter((r) => (!distributorFilter || r.distributor === distributorFilter) && (!statusFilter || r.status === statusFilter))
      .filter((r) => !q || [r.ticketNo, r.claimNo, r.partNo, r.supplier, r.trackingNo, r.location].join(" ").toLowerCase().includes(q))
      .sort((a, b) => String(a.dueDate ?? "9999").localeCompare(String(b.dueDate ?? "9999")) || a.partNo.localeCompare(b.partNo));
  }, [data.importRows, distributorFilter, statusFilter, search]);

  const counts = preview
    ? {
        new: preview.filter((r) => r.result === "new").length,
        saved: preview.filter((r) => r.result === "saved").length,
        twice: preview.filter((r) => r.result === "twice").length,
        nopart: preview.filter((r) => r.result === "nopart").length,
        noTicket: preview.filter((r) => !r.ticketId).length,
        cutTracking: preview.filter((r) => isCutByExcel(r.trackingNo)).length,
        unsure: preview.filter((r) => r.result === "new" && r.unsure).length,
      }
    : null;
  const toggleAddAnyway = (line: number) =>
    setAddAnyway((prev) => {
      const next = new Set(prev);
      if (next.has(line)) next.delete(line);
      else next.add(line);
      return next;
    });
  const resultCell = (r: PreviewRow) => {
    const same = r.sameAsLine ? ` line ${r.sameAsLine}` : "";
    if (r.result === "nopart") return <span className="sd-red">No part #</span>;
    if (r.result === "saved") return <>Already saved{r.savedAs ? <span className="sd-amber"> (as {r.savedAs})</span> : null}</>;
    if (r.result === "twice")
      return (
        <label className="inline-flex items-center gap-1.5" title="Same claim, part #, date and tracking # as an earlier row in this file — skipped unless you tick it.">
          <input type="checkbox" checked={false} onChange={() => toggleAddAnyway(r.line)} /> Same as{same} — add anyway
        </label>
      );
    return (
      <>
        <span className="sd-green">New</span>
        {addAnyway.has(r.line) ? (
          <label className="inline-flex items-center gap-1.5 ml-2">
            <input type="checkbox" checked onChange={() => toggleAddAnyway(r.line)} /> added anyway
          </label>
        ) : r.sameAsLine ? (
          <span className={r.unsure ? "sd-amber" : "sd-note"}> · another one of{same}{r.unsure ? " (no tracking # to tell them apart)" : " (other tracking #)"}</span>
        ) : null}
      </>
    );
  };

  if (data.tablesMissing) {
    return <div className="glass-panel sd-panel"><p className="sd-note">Import needs migration 0538 to be run first.</p></div>;
  }

  return (
    <>
      <div className="glass-panel sd-panel">
        <h3 className="text-base font-semibold mb-1">Upload a parts file</h3>
        <p className="sd-note mb-3">
          .xlsx, .xls or .csv — for a Google Sheet use File → Download → .xlsx or .csv. Only the columns below are saved (no customer names or e-mails). The parts stay on this report only; they are never added to a ticket. When the same part is on the ticket in AHS, the AHS line is counted instead.
        </p>
        <div className="sd-filters mb-3">
          <div className="sd-field">
            <label htmlFor="sdImpDist">Distributor</label>
            <select
              id="sdImpDist"
              value={distributor}
              onChange={(e) => {
                const d = e.target.value as StockDistributor;
                setDistributor(d);
                setPreview(null);
                if (sheetRows) setMap(mapFor(d, headers));
              }}
            >
              {STOCK_DISTRIBUTORS.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </div>
          <label className="sd-btn" style={{ cursor: busy ? "not-allowed" : "pointer" }}>
            <Upload className="h-3.5 w-3.5" /> Choose file
            <input type="file" accept=".xlsx,.xls,.csv,.txt" className="sr-only" disabled={!!busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) void readFile(f); e.target.value = ""; }} />
          </label>
          {fileName && <span className="sd-info">{fileName}</span>}
          {busy && <span className="sd-note">{busy}</span>}
        </div>

        {sheetRows && (
          <>
            <p className="sd-note mb-2">Column names found on row {headerRow + 1}. Check which column is which{data.imports.some((i) => i.distributor === distributor) ? " (filled in from the last " + distributor + " upload where they match)" : ""}:</p>
            <div className="sd-grid mb-3">
              {IMPORT_FIELDS.map((f) => (
                <div key={f.field} className="sd-field" style={{ minWidth: 0 }}>
                  <label>{f.label}{f.required ? " *" : ""}</label>
                  <select value={map[f.field] ?? ""} onChange={(e) => { setMap((m) => ({ ...m, [f.field as ImportField]: e.target.value || undefined })); setPreview(null); }}>
                    <option value="">— not in the file —</option>
                    {headers.map((h) => <option key={h} value={h}>{h}</option>)}
                  </select>
                </div>
              ))}
            </div>
            <div className="flex items-center gap-3 flex-wrap mb-3">
              <button type="button" className="sd-btn" disabled={!map.partNo || !!busy} onClick={buildPreview}>Preview</button>
              {!map.partNo && <span className="sd-note">Pick the Part # column.</span>}
              {preview && counts && (
                <>
                  <button type="button" className="sd-btn" disabled={!counts.new || !!busy} onClick={save}><Save className="h-3.5 w-3.5" /> Save {counts.new} new part{counts.new === 1 ? "" : "s"}</button>
                  <span className="sd-info">
                    {counts.new} new · {counts.saved} already saved · {counts.twice} twice in the file · {counts.nopart} without a part # · {counts.noTicket} with no AHS ticket
                  </span>
                </>
              )}
            </div>
            {preview && (
              <p className="sd-note mb-2">
                A part counts as already saved when the same claim, part # and order date (ship date if there's none) was uploaded before — as .csv or .xlsx, with or without tracking #s, under any distributor. Two rows with the same claim, part # and date are two parts when their tracking #s differ.
              </p>
            )}
            {counts && counts.cutTracking > 0 && (
              <p className="sd-amber text-sm mb-2">
                {counts.cutTracking} tracking # {counts.cutTracking === 1 ? "was" : "were"} cut short by Excel (only the first 15 digits are real, zeros after). {counts.cutTracking === 1 ? "It isn't" : "They aren't"} used to tell parts apart. To keep the full numbers, download the file again and upload the .csv without opening it in Excel.
              </p>
            )}
            {counts && counts.unsure > 0 && (
              <p className="sd-amber text-sm mb-2">
                {counts.unsure} new part{counts.unsure === 1 ? " has" : "s have"} the same claim, part # and date as another row and no tracking # to tell them apart — counted as {counts.unsure === 1 ? "another part" : "other parts"}. Check {counts.unsure === 1 ? "it" : "them"} after saving.
              </p>
            )}
            {preview && (
              <div className="sd-wrap" style={{ maxHeight: 420, overflowY: "auto" }}>
                <table className="sd-table">
                  <thead>
                    <tr><th>Line</th><th>Claim / ticket in file</th><th>AHS ticket</th><th>Branch</th><th>Part #</th><th>Supplier</th><th>Order</th><th>Ship</th><th>Return due</th><th>Tracking #</th><th className="num">Qty</th><th className="num">Price</th><th>Result</th></tr>
                  </thead>
                  <tbody>
                    {preview.slice(0, 500).map((r) => (
                      <tr key={r.line}>
                        <td>{r.line}</td>
                        <td>{r.claim || "—"}</td>
                        <td>{r.ticketNo ? <TicketCell ticketNo={r.ticketNo} /> : <span className="sd-amber">not found</span>}</td>
                        <td>{r.location || "—"}</td>
                        <td>{r.partNo || <span className="sd-red">missing</span>}</td>
                        <td>{r.supplier || "—"}</td>
                        <td>{usDate(r.orderDate) || "—"}</td>
                        <td>{usDate(r.shipDate) || "—"}</td>
                        <td>{usDate(r.dueShown) || "—"}{r.dueComputed ? <span className="sd-note"> (computed)</span> : null}</td>
                        <td>{r.trackingNo || "—"}</td>
                        <td className="num">{r.qty}</td>
                        <td className="num">{r.price != null ? money2(r.price) : "—"}</td>
                        <td>{resultCell(r)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>

      <div className="glass-panel sd-panel">
        <div className="sd-actions">
          <h3 className="text-base font-semibold">Parts from files ({fileRows.length})</h3>
          <div className="sd-field" style={{ minWidth: 190 }}>
            <label htmlFor="sdImpStatus">Status</label>
            <select id="sdImpStatus" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as "" | ImportRowStatus)}>
              <option value="">All</option>
              {IMPORT_ROW_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </div>
        </div>
        <p className="sd-note mb-2">Only Not Used &amp; Stocked and Defective parts count on the other tabs. Set each part's status once you know what happened to it.</p>
        <div className="sd-wrap" style={{ maxHeight: 520, overflowY: "auto" }}>
          <table className="sd-table">
            <thead>
              <tr><th>Distributor</th><th>Ticket #</th><th>Branch</th><th>Part #</th><th>Supplier</th><th>Order</th><th>Ship</th><th>Return due</th><th className="num">Days left</th><th>Tracking #</th><th>Status</th><th>On the AHS ticket</th><th>Set by</th></tr>
            </thead>
            <tbody>
              {fileRows.length === 0 ? (
                <tr><td colSpan={13} className="text-center py-8 text-muted-foreground">No parts from files yet.</td></tr>
              ) : fileRows.map((r) => {
                const due = r.dueDate ?? ((r.distributor === "SquareTrade" ? r.orderDate ?? r.shipDate : r.shipDate ?? r.orderDate) ? addDays((r.distributor === "SquareTrade" ? r.orderDate ?? r.shipDate : r.shipDate ?? r.orderDate)!, settings.days[r.distributor]) : null);
                const left = due ? daysBetween(today, due) : null;
                const ahs = r.ticketId ? data.ahsStatusOnFileTickets.get(ticketPartKey(r.ticketId, r.partNo)) : undefined;
                return (
                  <tr key={r.id}>
                    <td>{r.distributor}</td>
                    <td>{r.ticketNo ? <TicketCell ticketNo={r.ticketNo} /> : <span className="sd-note">{r.claimNo || "—"}</span>}</td>
                    <td>{r.location || "—"}</td>
                    <td>{r.partNo}</td>
                    <td>{r.supplier || "—"}</td>
                    <td>{usDate(r.orderDate) || "—"}</td>
                    <td>{usDate(r.shipDate) || "—"}</td>
                    <td>{usDate(due) || "—"}</td>
                    <td className={`num ${daysLeftClass(left)}`}>{left ?? "—"}</td>
                    <td>{r.trackingNo || "—"}</td>
                    <td>
                      <select value={r.status} onChange={(e) => void changeStatus(r.id, e.target.value as ImportRowStatus)} disabled={ahs !== undefined} title={ahs !== undefined ? "This part is on the ticket in AHS — its AHS status is used." : ""}>
                        {IMPORT_ROW_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                      </select>
                    </td>
                    <td>{ahs !== undefined ? ahs || "(blank)" : "—"}</td>
                    <td className="sd-note">{r.statusByName ? `${r.statusByName} ${stamp(r.statusAt)}` : ""}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="glass-panel sd-panel">
        <h3 className="text-base font-semibold mb-2">Uploads</h3>
        {data.imports.length === 0 ? (
          <p className="sd-note">None yet.</p>
        ) : (
          <div className="sd-wrap">
            <table className="sd-table">
              <thead><tr><th>Uploaded</th><th>By</th><th>Distributor</th><th>File</th><th className="num">Rows</th><th className="num">Added</th><th className="num">Skipped</th><th></th></tr></thead>
              <tbody>
                {data.imports.map((i) => (
                  <tr key={i.id}>
                    <td>{stamp(i.uploadedAt)}</td>
                    <td>{i.uploadedByName ?? "—"}</td>
                    <td>{i.distributor}</td>
                    <td>{i.fileName}</td>
                    <td className="num">{i.rowCount}</td>
                    <td className="num">{i.addedCount}</td>
                    <td className="num">{i.skippedCount}</td>
                    <td>
                      <button type="button" className="sd-btn danger" disabled={!!busy} onClick={() => void undo(i.id, i.fileName, i.addedCount)}>
                        <Trash2 className="h-3.5 w-3.5" /> Undo
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

// ── Settings ───────────────────────────────────────────────────────────────

function SettingsTab({
  settings,
  canEdit,
  by,
  onSaved,
  onError,
}: {
  settings: StockSettingsRecord;
  canEdit: boolean;
  by: { profileId: string | null; name: string | null };
  onSaved: () => void;
  onError: (msg: string | null) => void;
}) {
  const [days, setDays] = useState(settings.days);
  const [goalPct, setGoalPct] = useState(settings.goalPct);
  const [saving, setSaving] = useState(false);
  const valid = STOCK_DISTRIBUTORS.every((d) => Number.isInteger(days[d]) && days[d] >= 1 && days[d] <= 3650) && goalPct >= 0 && goalPct <= 100;
  const save = async () => {
    setSaving(true);
    onError(null);
    try {
      await saveStockSettings({ days, goalPct }, by);
      onSaved();
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="glass-panel sd-panel">
      <h3 className="text-base font-semibold mb-1">Return window and goal</h3>
      <p className="sd-note mb-3">
        Days from the invoice date (else PO date, else received date) until the part must be back with the distributor. A SquareTrade file's own due date is used when it has one. Goal = how much lower the stock should be at the end of the month than at the start.
        {!canEdit && " Only a Parts Manager or Admin can change these."}
      </p>
      <div className="sd-filters mb-3">
        {STOCK_DISTRIBUTORS.map((d) => (
          <div key={d} className="sd-field">
            <label htmlFor={`sdDays${d}`}>{d} (days)</label>
            <input id={`sdDays${d}`} type="number" min={1} max={3650} step={1} value={days[d]} disabled={!canEdit} onChange={(e) => setDays((cur) => ({ ...cur, [d]: Math.round(Number(e.target.value)) }))} />
          </div>
        ))}
        <div className="sd-field">
          <label htmlFor="sdGoal">Monthly goal (% lower)</label>
          <input id="sdGoal" type="number" min={0} max={100} step={0.5} value={goalPct} disabled={!canEdit} onChange={(e) => setGoalPct(Number(e.target.value))} />
        </div>
        <button type="button" className="sd-btn" disabled={!canEdit || !valid || saving} onClick={save}><Save className="h-3.5 w-3.5" /> {saving ? "Saving…" : "Save"}</button>
      </div>
      {settings.updatedByName && <p className="sd-note">Last changed by {settings.updatedByName} on {stamp(settings.updatedAt)}.</p>}
    </div>
  );
}
