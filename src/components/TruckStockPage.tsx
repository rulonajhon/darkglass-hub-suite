/**
 * Parts → Truck Stock panel — embedded as the "Truck Stock" tab inside
 * PartInventory.tsx (previously its own routed submodule, merged in so both
 * live under one Part Inventory page).
 *
 * Lists every part currently in-house, grouped by branch, with a
 * branch-or-all filter. The same row also shows cross-branch availability
 * so a tech can see at a glance whether another location already has the
 * part before placing a new PO.
 *
 * Wired to the `truck_stock` table via src/lib/supabase/truckStock.ts.
 * Import / Export files: src/lib/truckStockFile.ts + TruckStockImportModal.
 * The Used view lists parts used on a ticket (truck_stock_used, filled by
 * Import from the workbook's Used rows) — they never count as stock.
 * Import is Admin and above only: every import, and every attempt by anyone
 * else (as an alert), goes on Admin → Activity Logs under Parts.
 */

import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearch } from "@tanstack/react-router";
import { Plus, Pencil, Trash2, Save, X, Upload, Download, ChevronDown, ArrowRightLeft, Lock, History } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { isAdminOrAboveHolder, normalizeRole, ROLE_LABELS } from "@/lib/roleLabels";
import { logModuleActivity } from "@/lib/supabase/moduleActivityLog";
import {
  getTruckStock,
  getTruckStockRowById,
  upsertTruckStockRow,
  deleteTruckStockRow,
  deleteTruckStockRows,
  renameTruckStockRows,
  bulkUpsertTruckStock,
  decrementTruckStock,
  getTruckStockUsed,
  getTruckStockHistory,
  type TruckStockHistoryEntry,
  bulkUpsertTruckStockUsed,
  deleteTruckStockUsedRow,
  revertTruckStockUsed,
  ticketNosInApp,
  toTruckStockStatus,
  getTruckStockMissing,
  addTruckStockMissing,
  markTruckStockMissingFound,
  deleteTruckStockMissing,
  syncImportedMissing,
  isMissingListMigrationMissing,
  getTruckStockOnTicket,
  addTruckStockOnTicket,
  returnOnTicketToStock,
  deleteTruckStockOnTicket,
  isOnTicketMigrationMissing,
  checkTicketForOnTicket,
  getTruckStockStatusLines,
  addTruckStockStatusLine,
  markStatusLineReturned,
  returnStatusLineToStock,
  deleteTruckStockStatusLine,
  isStatusLinesMigrationMissing,
  type TruckStockStatusLine,
  type TruckStockStatusLineKind,
  pullRequestPartId,
  incrementTruckStock,
  type TruckStockOnTicketRow,
  type TruckStockMissingRow,
  type TruckStockRow,
  type TruckStockStatus,
  type TruckStockUsedRow,
} from "@/lib/supabase/truckStock";
import { TRUCK_STOCK_BRANDS, TRUCK_STOCK_DESCRIPTIONS, TRUCK_STOCK_STATUSES, truckStockBrandValue, truckStockDescriptionOption, truckStockStatusOption, type TruckStockOption } from "@/lib/truckStockOptions";
import { allocateOnEbay, ebayPartFirst, ebayPartKey, getOnEbayCounts, onEbayWithoutStock } from "@/lib/supabase/truckStockEbay";
import { createTruckStockTransferRequest } from "@/lib/supabase/truckStockTransfers";
import { notifyPartsManagerOfMissing, notifyPartsManagerOfTransferRequest } from "@/lib/truckStockNotify";
import { getLocations, type LocationRow } from "@/lib/supabase/locationManagement";
import { normBranch } from "@/lib/approvalDirectory";
import { branchMatchKey } from "@/lib/branchName";
import { todayISO } from "@/lib/localDate";
import { logActivity } from "@/lib/supabase/hrActivityLog";
import { createEbayListing, createEbayOrder, EBAY_SALES_ACCOUNTS, findOrdersByOrderId, getEbayAccounts, getEbayBranchCents, type EbayBranchCent } from "@/lib/supabase/partDailyReportEbay";
import { getPartTransactionsByPartNo, type PartUsageRow } from "@/lib/supabase/tickets";
import { exportToCSV } from "@/lib/csvExport";
import {
  readTruckStockFile,
  parseTruckStockTables,
  downloadTruckStockXlsx,
  TRUCK_STOCK_EXPORT_HEADERS,
  TRUCK_STOCK_USED_EXPORT_HEADERS,
  usedDateText,
  type ParsedImport,
} from "@/lib/truckStockFile";
import { TruckStockImportModal, type ImportSave } from "@/components/TruckStockImportModal";
import { PasswordGateModal } from "@/components/PasswordGateModal";
import { TruckStockBranchDeleteModal } from "@/components/TruckStockBranchDeleteModal";
import { BulkChangeHistoryModal } from "@/components/BulkChangeHistoryModal";
import { diffEntries, readRows, trySaveBulkChange } from "@/lib/supabase/bulkChangeHistory";
import { needsPassword } from "@/lib/passwordChecks";

const TRUCK_STOCK_IMPORT_CHECK = "truck-stock-import";
const TRUCK_STOCK_DELETE_CHECK = "truck-stock-delete";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useRememberedState } from "@/hooks/useRememberedState";
import { useColumnFunnels } from "@/hooks/useColumnFunnels";

const PAGE_SIZE_OPTIONS = [25, 50, 75, 100, 125] as const;

/** The last loaded lists, kept in memory for this browser tab so coming back to Truck Stock is instant. */
const pageCache: {
  rows?: TruckStockRow[];
  used?: TruckStockUsedRow[];
  missing?: TruckStockMissingRow[];
  onTicket?: TruckStockOnTicketRow[];
  lines?: TruckStockStatusLine[];
  onEbay?: Map<string, number>;
} = {};

const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });

function formatDateAdded(iso?: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString();
}

/** Rows in TRUCK_STOCK_EXPORT_HEADERS order (Export, and the copy Clear first downloads). */
/** Status as shown on the page: an IN STOCK row with Qty 0 reads OUT OF STOCK (display only). */
function shownStatusLabel(r: TruckStockRow): string {
  return r.status === "in_stock" && r.quantity <= 0 ? "OUT OF STOCK" : truckStockStatusOption(r.status).label;
}

function exportData(rows: TruckStockRow[]): (string | number)[][] {
  return rows.map((r) => [
    r.branch,
    r.partNo,
    r.storageLocation,
    r.description,
    r.manufacturer,
    r.quantity,
    shownStatusLabel(r),
    r.notes,
    r.createdAt ? formatDateAdded(r.createdAt) : "",
  ]);
}

/** Used rows in TRUCK_STOCK_USED_EXPORT_HEADERS order; Status "Used" so Import reads them back as used parts. */
function exportUsedData(rows: TruckStockUsedRow[]): (string | number)[][] {
  return rows.map((r) => [r.branch, r.partNo, r.ticketNo, r.quantity, usedDateText(r.usedDate), r.tech, r.storageLocation, r.description, r.notes, "Used"]);
}

/** Days since the row was added — how long a part has been sitting in stock. */
function agingDays(iso?: string): number | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return Math.max(0, Math.floor((Date.now() - d.getTime()) / 86400000));
}

function agingClass(days: number): string {
  if (days >= 90) return "text-red-300 font-semibold";
  if (days >= 30) return "text-amber-300 font-semibold";
  return "text-slate-300";
}

const emptyDraft = (): TruckStockRow => ({
  id: "",
  branch: "",
  partNo: "",
  description: "",
  manufacturer: "",
  quantity: 1,
  storageLocation: "",
  notes: "",
  status: "in_stock",
});

/** Tabs that are the Stock table filtered to one status (same rows, same editing). */
const STATUS_TABS = ["sold", "ebay", "b2b", "return"] as const;
type StatusTab = (typeof STATUS_TABS)[number];
// One key per part # for the "Other branches" / "Total in stock" columns:
// the part # is the Part No's first word, so "WB44X48678 HIDDEN BAKE ELEMENT"
// counts with "WB44X48678" (same first-word rule as the eBay matching).
const stockPartKey = (partNo: string) => ebayPartFirst(partNo) || ebayPartKey(partNo);

/**
 * Per part # across branches: units on the shelf (IN STOCK + EBAY rows), units
 * listed on eBay included. `ebay` = how many of them are eBay (marked EBAY or
 * listed); `listed` = how many are listed on eBay Listings.
 */
type PartTotals = { total: number; ebay: number; listed: number; branches: { branch: string; qty: number; ebay: number; listed: number }[] };

/** Tooltip words for a count's eBay units: "3 eBay (1 listed, 2 marked EBAY, not listed yet)". */
const ebaySplit = (ebay: number, listed: number) =>
  listed <= 0 ? `${ebay} marked EBAY (not listed yet)` : listed >= ebay ? `${ebay} listed on eBay` : `${ebay} eBay (${listed} listed, ${ebay - listed} marked EBAY, not listed yet)`;

/** "Other branches" cell: where else the part is. Green = IN STOCK, purple = eBay (marked EBAY or listed). */
function OtherBranchesChips({ elsewhere }: { elsewhere: PartTotals["branches"] }) {
  if (elsewhere.length === 0) return <span className="text-slate-500">none elsewhere</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {elsewhere.map((e) => {
        const allEbay = e.ebay >= e.qty;
        return (
          <span
            key={e.branch}
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] ${allEbay ? "border-violet-400/40 bg-violet-500/15 text-violet-200" : "border-emerald-400/30 bg-emerald-500/15 text-emerald-200"}`}
            title={e.ebay > 0 ? `${e.qty} at ${e.branch}: ${e.qty - e.ebay} IN STOCK, ${ebaySplit(e.ebay, e.listed)}` : `${e.qty} in stock at ${e.branch}`}
          >
            {e.branch} · {e.qty}
            {e.ebay > 0 ? <span className="text-[8px] font-semibold uppercase text-violet-300">{allEbay ? "EBAY" : `${e.ebay} EBAY`}</span> : null}
          </span>
        );
      })}
    </div>
  );
}

const isStatusTab = (v: string): v is StatusTab => (STATUS_TABS as readonly string[]).includes(v);
const STATUS_TAB_LABEL: Record<StatusTab, string> = { sold: "Sold", ebay: "eBay", b2b: "B2B", return: "Return" };
/** Statuses that ask "how many" and keep those units on their own list (migration 0501). eBay stays whole-row. */
const LINE_KINDS = ["sold", "b2b", "return"] as const;
const isLineKind = (v: string): v is TruckStockStatusLineKind => (LINE_KINDS as readonly string[]).includes(v);

export function TruckStockPanel() {
  const { displayName, role, realRole, extraRoles } = useAuth();
  // Import is Admin / SuperAdmin / SuperSuperAdmin (primary or extra role) — the real role, so a "View as" preview doesn't change it.
  const canImport = isAdminOrAboveHolder(realRole ?? role, extraRoles);
  const [rows, setRows] = useState<TruckStockRow[]>(() => pageCache.rows ?? []);
  // Parts used on a ticket (migration 0422). null until loaded, or when the table isn't there yet (usedError).
  const [usedRows, setUsedRows] = useState<TruckStockUsedRow[] | null>(() => pageCache.used ?? null);
  const [usedError, setUsedError] = useState<string | null>(null);
  const [view, setView] = useState<"stock" | StatusTab | "ticket" | "used" | "missing">("stock");
  // Stock and the Sold / eBay / B2B / Return tabs all show the stock table.
  const stockLike = view === "stock" || isStatusTab(view);
  // Used list: only the ones used without a ticket.
  const [noTicketOnly, setNoTicketOnly] = useState(false);
  // Parts nobody can find (migration 0478). null until loaded, or when the table isn't there yet (missingError).
  const [missingRows, setMissingRows] = useState<TruckStockMissingRow[] | null>(() => pageCache.missing ?? null);
  const [missingError, setMissingError] = useState<string | null>(null);
  const [missingShow, setMissingShow] = useState<"open" | "found" | "all">("open");
  // Parts taken for a ticket, not used yet (migration 0498). null until loaded, or when the table isn't there yet (onTicketError).
  const [onTicketRows, setOnTicketRows] = useState<TruckStockOnTicketRow[] | null>(() => pageCache.onTicket ?? null);
  const [onTicketError, setOnTicketError] = useState<string | null>(null);
  // Sold / B2B / Return units (migration 0501). null until loaded, or when the table isn't there yet.
  const [statusLines, setStatusLines] = useState<TruckStockStatusLine[] | null>(() => pageCache.lines ?? null);
  const [statusLinesError, setStatusLinesError] = useState<string | null>(null);
  // Status set to Ticket / Used / Missing on save: how many, ticket # / reason, note.
  const [moveAsk, setMoveAsk] = useState<"ticket" | "used" | "missing" | TruckStockStatusLineKind | null>(null);
  // Status changed to EBAY: ask to list it on eBay (EbayListDialog).
  const [ebayAsk, setEbayAsk] = useState(false);
  // A "marked MISSING" bell links here with ?tab=truck-stock&view=missing.
  const linkedView = ((useSearch({ strict: false }) as { view?: string }) ?? {}).view;
  useEffect(() => {
    if (linkedView === "missing" || linkedView === "used" || linkedView === "ticket" || (linkedView && isStatusTab(linkedView))) setView(linkedView as typeof view);
  }, [linkedView]);
  /** Ticket numbers on the Used list that are tickets in the app (linked); null until looked up. */
  const [ticketsInApp, setTicketsInApp] = useState<Set<string> | null>(null);
  const [locations, setLocations] = useState<LocationRow[]>([]);
  const [loading, setLoading] = useState(() => !pageCache.rows);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Keep the last copy for the next visit (shown at once, then refreshed).
  useEffect(() => { if (!loading) pageCache.rows = rows; }, [rows, loading]);
  useEffect(() => { if (usedRows) pageCache.used = usedRows; }, [usedRows]);
  useEffect(() => { if (missingRows) pageCache.missing = missingRows; }, [missingRows]);
  useEffect(() => { if (onTicketRows) pageCache.onTicket = onTicketRows; }, [onTicketRows]);
  useEffect(() => { if (statusLines) pageCache.lines = statusLines; }, [statusLines]);

  // Search, branch and status are remembered while this tab is open (useRememberedState).
  const [search, setSearch] = useRememberedState("truck-stock:search", "");
  // Several branches can be picked; saved as "A|B|C" (branch names can hold commas).
  const [branchFilter, setBranchFilter] = useRememberedState("truck-stock:branch", "");
  const branchKeys = useMemo(() => new Set(branchFilter.split("|").map((b) => b.trim()).filter(Boolean).map(normBranch)), [branchFilter]);
  const branchOk = (b: string) => branchKeys.size === 0 || branchKeys.has(normBranch(b));
  const [statusFilter, setStatusFilter] = useRememberedState<"" | TruckStockStatus>("truck-stock:status", "");
  // Page size: a real number of rows per page, or "all" to show every row —
  // same convention as TicketList.tsx. Truck Stock can have thousands of
  // rows across every branch, and rendering them all at once is what was
  // causing the lag.
  const [pageSize, setPageSize] = useState<number | "all">(100);
  const [currentPage, setCurrentPage] = useState(1);
  const [draft, setDraft] = useState<TruckStockRow | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [readingFile, setReadingFile] = useState(false);
  const [importFile, setImportFile] = useState<{ name: string; parsed: ParsedImport } | null>(null);
  const [importNote, setImportNote] = useState<{ ok: boolean; text: string } | null>(null);
  // Import asks for the importer's own login password first, every time. Once
  // it checks out, the next file picked (within 2 minutes) is let through.
  const [askingImportPassword, setAskingImportPassword] = useState(false);
  // Deletes: password once per visit to this page (deleteUnlocked resets when
  // they leave), then a Yes / No on every delete.
  const deleteUnlocked = useRef(false);
  const [deletePassword, setDeletePassword] = useState<{ ok: () => void; cancel: () => void } | null>(null);
  const [deleteAsk, setDeleteAsk] = useState<{ message: string; resolve: (yes: boolean) => void } | null>(null);
  const askDelete = (message: string) =>
    new Promise<boolean>((resolve) => {
      const confirmStep = () => setDeleteAsk({ message, resolve });
      if (deleteUnlocked.current || !needsPassword(TRUCK_STOCK_DELETE_CHECK)) {
        confirmStep();
        return;
      }
      setDeletePassword({
        ok: () => { deleteUnlocked.current = true; setDeletePassword(null); confirmStep(); },
        cancel: () => { setDeletePassword(null); resolve(false); },
      });
    });
  // Delete a whole branch's list (Admin and above, password every time — migration 0484).
  const [showBranchDelete, setShowBranchDelete] = useState(false);
  const [showImportHistory, setShowImportHistory] = useState(false);
  const importUnlockedAt = useRef(0);
  const IMPORT_UNLOCK_MS = 2 * 60_000;
  const [usagePartNo, setUsagePartNo] = useState<string | null>(null);
  // Who changed this row's status / description / brand / qty … and when (migration 0464).
  const [historyRow, setHistoryRow] = useState<TruckStockRow | null>(null);
  const [showTransferForm, setShowTransferForm] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        // A copy from the last visit is already showing: refresh quietly behind it.
        if (!pageCache.rows) setLoading(true);
        const [stock, locs] = await Promise.all([getTruckStock(), getLocations().catch(() => [])]);
        if (!alive) return;
        setRows(stock);
        setLocations(locs);
      } catch (err) {
        if (!alive) return;
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    getTruckStockUsed()
      .then(setUsedRows)
      .catch((err) => setUsedError(err instanceof Error ? err.message : String(err)));
  }, []);

  useEffect(() => {
    getTruckStockMissing()
      .then(setMissingRows)
      .catch((err) => setMissingError(err instanceof Error ? err.message : String(err)));
  }, []);

  // On Ticket and Used change behind the page (a part marked Used on its ticket moves its line over),
  // so both are read again whenever one of those tabs is opened.
  useEffect(() => {
    if (view !== "ticket" && view !== "used") return;
    let alive = true;
    getTruckStockOnTicket()
      .then((r) => { if (alive) { setOnTicketRows(r); setOnTicketError(null); } })
      .catch((err) => alive && setOnTicketError(err instanceof Error ? err.message : String(err)));
    if (view === "used") getTruckStockUsed().then((r) => alive && setUsedRows(r)).catch(() => {});
    setTicketsInApp(null);
    return () => {
      alive = false;
    };
  }, [view]);
  useEffect(() => {
    getTruckStockStatusLines()
      .then((r) => { setStatusLines(r); setStatusLinesError(null); })
      .catch((err) => setStatusLinesError(err instanceof Error ? err.message : String(err)));
  }, [view]);
  useEffect(() => {
    getTruckStockOnTicket()
      .then(setOnTicketRows)
      .catch((err) => setOnTicketError(err instanceof Error ? err.message : String(err)));
  }, []);

  // Units Listed on Parts Daily Report eBAY (migration 0477): still on the
  // shelf, but not available to pull or transfer. Marking a listing Sold
  // there takes it off Quantity.
  const [onEbayCounts, setOnEbayCounts] = useState<Map<string, number>>(() => pageCache.onEbay ?? new Map());
  useEffect(() => {
    getOnEbayCounts()
      .then((m) => { pageCache.onEbay = m; setOnEbayCounts(m); })
      .catch((err) => console.warn("Couldn't load eBay listings for Truck Stock:", err));
  }, []);
  const onEbayByRow = useMemo(() => allocateOnEbay(rows, onEbayCounts), [rows, onEbayCounts]);
  // Branches that sell on eBay = the eBay page's branch list (Assignments tab,
  // branch cents). null = not loaded (or the list is empty): flag nothing.
  const [ebayBranchKeys, setEbayBranchKeys] = useState<Set<string> | null>(null);
  useEffect(() => {
    let alive = true;
    getEbayBranchCents()
      .then((c) => { if (alive && c.length > 0) setEbayBranchKeys(new Set(c.map((x) => branchMatchKey(x.branch)))); })
      .catch((err) => console.warn("Couldn't load the eBay branch list:", err));
    return () => { alive = false; };
  }, []);
  // Listed units with no Truck Stock row behind them (branch|part → units).
  const onEbayNoStock = useMemo(() => onEbayWithoutStock(rows, onEbayCounts), [rows, onEbayCounts]);
  const availableOf = (r: TruckStockRow) => r.quantity - (onEbayByRow.get(r.id) ?? 0);
  // What the transfer form may send: on-eBay units held back.
  const transferRows = useMemo(
    () => rows.map((r) => (onEbayByRow.has(r.id) ? { ...r, quantity: r.quantity - (onEbayByRow.get(r.id) ?? 0) } : r)),
    [rows, onEbayByRow],
  );

  useEffect(() => {
    if ((view !== "used" && view !== "ticket") || (!usedRows && !onTicketRows) || ticketsInApp) return;
    let alive = true;
    ticketNosInApp([...(usedRows ?? []), ...(onTicketRows ?? [])].map((r) => r.ticketNo))
      .then((found) => alive && setTicketsInApp(found))
      .catch(() => alive && setTicketsInApp(new Set()));
    return () => {
      alive = false;
    };
  }, [view, usedRows, onTicketRows, ticketsInApp]);

  // Branches = union of saved Location records + any branches already
  // present on a truck_stock row (handles rows entered before a Location
  // record exists). Sorted alphabetically. One entry per branch however it's
  // spaced — Location Management says "Jackson,MS", the imported stock rows
  // "Jackson, MS" (normBranch) — shown the way the stock rows spell it, so
  // picking it finds them and a new row saves alongside them.
  const branchOptions = useMemo(() => {
    const byKey = new Map<string, string>();
    const add = (b: string | null | undefined) => {
      if (b && !byKey.has(normBranch(b))) byKey.set(normBranch(b), b);
    };
    rows.forEach((r) => add(r.branch));
    usedRows?.forEach((r) => add(r.branch));
    locations.forEach((l) => add(l.location));
    return Array.from(byKey.values()).sort((a, b) => a.localeCompare(b));
  }, [locations, rows, usedRows]);

  // Units per part across all branches — drives the "Other branches" chips
  // and the "Total in stock" column (display only). IN STOCK and EBAY rows
  // count, units listed on eBay Listings included: eBay units are still on
  // the shelf until they sell (a Shipped order takes them off the row). eBay
  // units = a row marked EBAY, or the listed units of an IN STOCK row. Sold /
  // used / returned / B2B / ticket parts don't count. A branch spelled two
  // ways ("Jackson,MS" / "Jackson, MS") is one branch.
  const totalsByPart = useMemo(() => {
    const map = new Map<string, PartTotals>();
    rows.forEach((r) => {
      if (r.status !== "in_stock" && r.status !== "ebay") return;
      const qty = Math.max(0, r.quantity);
      const listed = Math.min(qty, onEbayByRow.get(r.id) ?? 0);
      const ebay = r.status === "ebay" ? qty : listed;
      const key = stockPartKey(r.partNo);
      if (!map.has(key)) map.set(key, { total: 0, ebay: 0, listed: 0, branches: [] });
      const entry = map.get(key)!;
      entry.total += qty;
      entry.ebay += ebay;
      entry.listed += listed;
      const b = entry.branches.find((x) => normBranch(x.branch) === normBranch(r.branch));
      if (b) {
        b.qty += qty;
        b.ebay += ebay;
        b.listed += listed;
      } else entry.branches.push({ branch: r.branch, qty, ebay, listed });
    });
    map.forEach((e) => e.branches.sort((a, b) => a.branch.localeCompare(b.branch)));
    return map;
  }, [rows, onEbayByRow]);

  // Cost (migration 0504): shown once the column exists.
  const hasCost = useMemo(() => rows.some((r) => r.unitCost !== undefined), [rows]);
  const rowById = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);
  // Slow parts: on the shelf 90+ days and not listed on eBay.
  const [slowOnly, setSlowOnly] = useState(false);
  const isSlow = (r: TruckStockRow) =>
    (r.status === "in_stock" || r.status === "ebay") && r.quantity > 0 && (agingDays(r.createdAt) ?? 0) >= 90 && (onEbayByRow.get(r.id) ?? 0) === 0;

  const filteredRows = useMemo(() => {
    const s = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (!branchOk(r.branch)) return false;
      // Sold / eBay / B2B / Return have their own tabs; Stock shows everything else.
      // eBay tab = parts with a Listed listing on Parts Daily Report eBay → Listings (not the EBAY label).
      const listed = onEbayByRow.get(r.id) ?? 0;
      if (view === "ebay") {
        if (listed <= 0) return false;
      } else if (isStatusTab(view)) {
        if (r.status !== view) return false;
      } else {
        // Stock: everything not Sold / B2B / Return, except rows whose every unit is listed (those are on the eBay tab).
        if (r.status !== "ebay" && isStatusTab(r.status)) return false;
        if (listed > 0 && listed >= r.quantity) return false;
        if (statusFilter && !isStatusTab(statusFilter) && r.status !== statusFilter) return false;
        if (slowOnly && !isSlow(r)) return false;
      }
      if (!s) return true;
      return (
        r.partNo.toLowerCase().includes(s) ||
        r.description.toLowerCase().includes(s) ||
        r.manufacturer.toLowerCase().includes(s) ||
        r.storageLocation.toLowerCase().includes(s)
      );
    });
  }, [rows, search, branchFilter, statusFilter, view, onEbayByRow, slowOnly]);

  // Row counts per status tab (whole list, before search / branch).
  const statusTabCounts = useMemo(() => {
    const out: Record<StatusTab | "stock", number> = { stock: 0, sold: 0, ebay: 0, b2b: 0, return: 0 };
    rows.forEach((r) => {
      const listed = onEbayByRow.get(r.id) ?? 0;
      if (listed > 0) out.ebay++;
      if (r.status !== "ebay" && isStatusTab(r.status)) out[r.status]++;
      else if (!(listed > 0 && listed >= r.quantity)) out.stock++;
    });
    (statusLines ?? []).forEach((l) => {
      if (!l.closedAt) out[l.kind]++;
    });
    return out;
  }, [rows, statusLines, onEbayByRow]);

  const searchedLines = useMemo(() => {
    if (!isLineKind(view)) return [];
    const s = search.trim().toLowerCase();
    return (statusLines ?? []).filter((l) => {
      if (l.kind !== view) return false;
      if (!branchOk(l.branch)) return false;
      if (!s) return true;
      return [l.partNo, l.description, l.storageLocation, l.notes, l.returnType, l.createdByName, l.orderRef].some((v) => v.toLowerCase().includes(s));
    });
  }, [statusLines, view, search, branchFilter]);

  // Excel-style funnels on the stock table's headers — one set across every
  // branch section and page, applied after the search / branch / status boxes.
  const totalOf = (r: TruckStockRow) => totalsByPart.get(stockPartKey(r.partNo))?.total ?? 0;
  const stockFunnels = useColumnFunnels(
    filteredRows,
    {
      "Part No": (r) => r.partNo.trim(),
      "Stored At": (r) => r.storageLocation.trim(),
      Description: (r) => r.description.trim(),
      Brand: (r) => r.manufacturer.trim(),
      Qty: (r) => String(r.quantity),
      Cost: (r) => (r.unitCost === null || r.unitCost === undefined ? "No cost" : money(r.unitCost)),
      "On eBay": (r) => ((onEbayByRow.get(r.id) ?? 0) > 0 ? `${onEbayByRow.get(r.id)}/${r.quantity}` : "Not listed"),
      Available: (r) => String(availableOf(r)),
      Status: (r) => shownStatusLabel(r),
      "Other branches": (r) =>
        (totalsByPart.get(stockPartKey(r.partNo))?.branches ?? []).some((b) => normBranch(b.branch) !== normBranch(r.branch) && b.qty > 0)
          ? "At other branches"
          : "None elsewhere",
      "Total in stock": (r) => String(totalOf(r)),
      Notes: (r) => r.notes.trim(),
      "Date Added": (r) => (r.createdAt ? formatDateAdded(r.createdAt) : ""),
      Aging: (r) => {
        const d = agingDays(r.createdAt);
        return d === null ? "" : d >= 90 ? "90+ days" : d >= 30 ? "30–89 days" : "Under 30 days";
      },
    },
    (r) => r.id,
  );
  const shownRows = stockFunnels.visible;

  const searchedUsed = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (usedRows ?? []).filter((r) => {
      if (!branchOk(r.branch)) return false;
      if (noTicketOnly && r.ticketNo.trim()) return false;
      if (!s) return true;
      return [r.partNo, r.ticketNo, r.description, r.tech, r.storageLocation, r.notes].some((v) => v.toLowerCase().includes(s));
    });
  }, [usedRows, search, branchFilter, noTicketOnly]);

  const searchedMissing = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (missingRows ?? []).filter((r) => {
      if (!branchOk(r.branch)) return false;
      if (missingShow === "open" && r.foundAt) return false;
      if (missingShow === "found" && !r.foundAt) return false;
      if (!s) return true;
      return [r.partNo, r.description, r.storageLocation, r.notes, r.reportedByName, r.foundByName].some((v) => v.toLowerCase().includes(s));
    });
  }, [missingRows, search, branchFilter, missingShow]);
  const openMissingCount = useMemo(() => (missingRows ?? []).filter((r) => !r.foundAt).length, [missingRows]);

  const searchedOnTicket = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (onTicketRows ?? []).filter((r) => {
      if (!branchOk(r.branch)) return false;
      if (!s) return true;
      return [r.partNo, r.ticketNo, r.description, r.tech, r.storageLocation, r.notes, r.takenByName].some((v) => v.toLowerCase().includes(s));
    });
  }, [onTicketRows, search, branchFilter]);

  // Excel-style funnels on the Sold / B2B / Return, Used, On Ticket and Missing tables.
  const dayText = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString("en-US") : "");
  const lineType = (l: TruckStockStatusLine) =>
    l.ebayOrderId ? EBAY_LINE_TAG[ebayLineKind(l)].label : l.closedAt ? "Returned" : l.kind === "sold" ? "Independent" : "By hand";
  const lineFunnels = useColumnFunnels(
    searchedLines,
    {
      Branch: (l) => l.branch.trim(),
      "Part No": (l) => l.partNo.trim(),
      Qty: (l) => (l.ebayOrderId ? `${l.quantity}/${l.ebayOrderQty ?? l.quantity}` : String(l.quantity)),
      "Return Type": (l) => l.returnType.trim(),
      Description: (l) => l.description.trim(),
      "Stored At": (l) => l.storageLocation.trim(),
      "eBay Status": (l) => (l.ebayOrderId ? l.ebayStatus || "Not found" : "Not eBay"),
      "Order Date": (l) => (l.ebayOrderDate ? l.ebayOrderDate : l.ebayOrderId ? "No date" : "Not eBay"),
      Note: (l) => l.notes.trim(),
      Added: (l) => dayText(l.createdAt),
      "Added By": (l) => l.createdByName.trim(),
      Type: lineType,
    },
    (l) => l.id,
  );
  // Sold tab: a count in the summary bar shows only those lines (click again for all).
  const [soldKind, setSoldKind] = useState<SoldKindFilter | null>(null);
  const filteredLines = useMemo(
    () =>
      view === "sold" && soldKind
        ? lineFunnels.visible.filter((l) => (soldKind === "ebay" ? !!l.ebayOrderId : soldKindOf(l) === soldKind))
        : lineFunnels.visible,
    [lineFunnels.visible, view, soldKind],
  );
  const usedFunnels = useColumnFunnels(
    searchedUsed,
    {
      "Part No": (r) => r.partNo.trim(),
      "Ticket #": (r) => r.ticketNo.trim(),
      Qty: (r) => String(r.quantity),
      "Date Used": (r) => usedDateText(r.usedDate),
      Tech: (r) => r.tech.trim(),
      "Stored At": (r) => r.storageLocation.trim(),
      Description: (r) => r.description.trim(),
      Notes: (r) => r.notes.trim(),
    },
    (r) => r.id,
  );
  const filteredUsed = usedFunnels.visible;
  const onTicketFunnels = useColumnFunnels(
    searchedOnTicket,
    {
      "Part No": (r) => r.partNo.trim(),
      "Ticket #": (r) => r.ticketNo.trim(),
      Qty: (r) => String(r.quantity),
      Request: (r) => (r.requestStatus === null ? "Set to TICKET" : r.requestStatus || "—"),
      "Date Taken": (r) => usedDateText(r.takenDate),
      Tech: (r) => r.tech.trim(),
      "Stored At": (r) => r.storageLocation.trim(),
      Description: (r) => r.description.trim(),
      Notes: (r) => r.notes.trim(),
    },
    (r) => r.id,
  );
  const filteredOnTicket = onTicketFunnels.visible;
  const missingFunnels = useColumnFunnels(
    searchedMissing,
    {
      Branch: (r) => r.branch.trim(),
      "Part No": (r) => r.partNo.trim(),
      Qty: (r) => String(r.quantity),
      Description: (r) => r.description.trim(),
      "Stored At": (r) => r.storageLocation.trim(),
      Note: (r) => r.notes.trim(),
      Reported: (r) => dayText(r.reportedAt),
      Status: (r) => (r.foundAt ? "Found" : "Missing"),
    },
    (r) => r.id,
  );
  const filteredMissing = missingFunnels.visible;
  const anyFunnel = stockFunnels.activeCount + lineFunnels.activeCount + usedFunnels.activeCount + onTicketFunnels.activeCount + missingFunnels.activeCount > 0;

  // Sold card date range: a month (this month by default), or From / To dates
  // (YYYY-MM-DD) — when either date is set it wins over the month.
  const [soldMonth, setSoldMonth] = useState(() => todayISO().slice(0, 7));
  const [soldFrom, setSoldFrom] = useState("");
  const [soldTo, setSoldTo] = useState("");
  const soldWindow = useMemo(() => {
    const fmt = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    const p = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00`) : null);
    const f = p(soldFrom);
    const t = p(soldTo);
    if (f || t) {
      const end = t ? new Date(t.getFullYear(), t.getMonth(), t.getDate() + 1) : null;
      return { from: f ? f.getTime() : -Infinity, to: end ? end.getTime() : Infinity, label: `${f ? fmt(f) : "…"} – ${t ? fmt(t) : "today"}` };
    }
    const m = /^(\d{4})-(\d{2})$/.exec(soldMonth);
    const now = new Date();
    const start = m ? new Date(Number(m[1]), Number(m[2]) - 1, 1) : new Date(now.getFullYear(), now.getMonth(), 1);
    const end = new Date(start.getFullYear(), start.getMonth() + 1, 1);
    return { from: start.getTime(), to: end.getTime(), label: start.toLocaleDateString("en-US", { month: "long", year: "numeric" }) };
  }, [soldMonth, soldFrom, soldTo]);

  // Summary cards (follow the branch filter): per branch and in total.
  const summary = useMemo(() => {
    type Sum = { branch: string; units: number; parts: number; value: number; noCost: number; onEbay: number; soldUnits: number; soldEarnings: number; soldProfit: number; soldNoCost: number; missing: number; slow: number; slowUnits: number };
    const blank = (branch: string): Sum => ({ branch, units: 0, parts: 0, value: 0, noCost: 0, onEbay: 0, soldUnits: 0, soldEarnings: 0, soldProfit: 0, soldNoCost: 0, missing: 0, slow: 0, slowUnits: 0 });
    const by = new Map<string, Sum>();
    const get = (b: string) => {
      const label = b || "Unassigned";
      const k = normBranch(label);
      if (!by.has(k)) by.set(k, blank(label));
      return by.get(k)!;
    };
    for (const r of rows) {
      if (!branchOk(r.branch) || (r.status !== "in_stock" && r.status !== "ebay") || r.quantity <= 0) continue;
      const g = get(r.branch);
      g.units += r.quantity;
      g.parts++;
      g.onEbay += onEbayByRow.get(r.id) ?? 0;
      if (r.unitCost === null || r.unitCost === undefined) g.noCost++;
      else g.value += r.unitCost * r.quantity;
      if (isSlow(r)) { g.slow++; g.slowUnits += r.quantity; }
    }
    for (const l of statusLines ?? []) {
      // eBay sales count on the order's Order Date (like the eBay page's Total
      // Earnings); other sales on the day they were marked Sold.
      const at = l.ebayOrderDate && /^\d{4}-\d{2}-\d{2}$/.test(l.ebayOrderDate) ? new Date(`${l.ebayOrderDate}T00:00:00`).getTime() : Date.parse(l.createdAt);
      if (l.kind !== "sold" || !branchOk(l.branch) || !(at >= soldWindow.from && at < soldWindow.to)) continue;
      const g = get(l.branch);
      g.soldUnits += l.quantity;
      if (l.ebayEarnings !== null) {
        g.soldEarnings += l.ebayEarnings;
        const cost = l.truckStockId ? rowById.get(l.truckStockId)?.unitCost : undefined;
        if (cost === null || cost === undefined) g.soldNoCost++;
        else g.soldProfit += l.ebayEarnings - cost * l.quantity;
      }
    }
    for (const m of missingRows ?? []) {
      if (m.foundAt || !branchOk(m.branch)) continue;
      get(m.branch).missing += m.quantity;
    }
    const list = [...by.values()].sort((a, b) => a.branch.localeCompare(b.branch));
    const total = list.reduce((t, g) => {
      (Object.keys(t) as (keyof Sum)[]).forEach((k) => { if (k !== "branch") (t[k] as number) += g[k] as number; });
      return t;
    }, blank("All"));
    // Listed on the eBay page but no Truck Stock to take them from (follows the branch filter).
    let listedNoStock = 0;
    for (const [key, units] of onEbayNoStock) {
      const b = key.slice(0, key.indexOf("|"));
      if (branchKeys.size === 0 || branchKeys.has(b)) listedNoStock += units;
    }
    return { list, total, monthLabel: soldWindow.label, listedNoStock };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, statusLines, missingRows, onEbayByRow, onEbayNoStock, branchKeys, rowById, branchFilter, soldWindow]);
  const [showSummaryBranches, setShowSummaryBranches] = useRememberedState("truck-stock:summary-branches", "");

  // Any filter changing invalidates whatever page we were on.
  useEffect(() => {
    setCurrentPage(1);
  }, [search, branchFilter, statusFilter, view]);

  const listLength = view === "used" ? filteredUsed.length : view === "missing" ? filteredMissing.length : view === "ticket" ? filteredOnTicket.length : shownRows.length;
  const totalPages = pageSize === "all" ? 1 : Math.max(1, Math.ceil(listLength / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const pagedRows = useMemo(() => {
    if (pageSize === "all") return shownRows;
    const start = (safePage - 1) * pageSize;
    return shownRows.slice(start, start + pageSize);
  }, [shownRows, safePage, pageSize]);

  const pagedMissing = useMemo(
    () => (pageSize === "all" ? filteredMissing : filteredMissing.slice((safePage - 1) * pageSize, safePage * pageSize)),
    [filteredMissing, safePage, pageSize],
  );

  const groupedUsed = useMemo(() => {
    const paged = pageSize === "all" ? filteredUsed : filteredUsed.slice((safePage - 1) * pageSize, safePage * pageSize);
    const map = new Map<string, TruckStockUsedRow[]>();
    paged.forEach((r) => {
      const key = r.branch || "Unassigned";
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(r);
    });
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [filteredUsed, safePage, pageSize]);

  const groupedOnTicket = useMemo(() => {
    const paged = pageSize === "all" ? filteredOnTicket : filteredOnTicket.slice((safePage - 1) * pageSize, safePage * pageSize);
    const map = new Map<string, { label: string; rows: TruckStockOnTicketRow[] }>();
    paged.forEach((r) => {
      const label = r.branch || "Unassigned";
      const key = normBranch(label);
      if (!map.has(key)) map.set(key, { label, rows: [] });
      map.get(key)!.rows.push(r);
    });
    return Array.from(map.values())
      .map((g) => [g.label, g.rows] as [string, TruckStockOnTicketRow[]])
      .sort((a, b) => a[0].localeCompare(b[0]));
  }, [filteredOnTicket, safePage, pageSize]);

  // A branch whose rows didn't change keeps its old array, so after a save
  // only the edited branch's section redraws (BranchSection is memoized).
  const prevBranchRows = useRef(new Map<string, TruckStockRow[]>());
  const groupedByBranch = useMemo(() => {
    const map = new Map<string, { label: string; rows: TruckStockRow[] }>();
    pagedRows.forEach((r) => {
      const label = r.branch || "Unassigned";
      const key = normBranch(label);
      if (!map.has(key)) map.set(key, { label, rows: [] });
      map.get(key)!.rows.push(r);
    });
    const prev = prevBranchRows.current;
    const next = new Map<string, TruckStockRow[]>();
    const out = Array.from(map.entries())
      .map(([key, g]) => {
        const old = prev.get(key);
        const rows = old && old.length === g.rows.length && old.every((r, i) => r === g.rows[i]) ? old : g.rows;
        next.set(key, rows);
        return [g.label, rows] as [string, TruckStockRow[]];
      })
      .sort((a, b) => a[0].localeCompare(b[0]));
    prevBranchRows.current = next;
    return out;
  }, [pagedRows]);

  const handleSave = () => void saveDraft();

  // "Mark as Sold → Yes, on eBay": the row keeps its status and a Shipped
  // order goes on Parts Daily Report eBay → Orders. That order takes the units
  // off the row and lists the sale on Sold by itself (0502), so the sale is
  // only ever counted once.
  const sellOnEbay = async (d: TruckStockRow, before: TruckStockRow | undefined, qty: number, note: string, sale: EbaySale) => {
    const partNo = ebayListingPartNo(d, rows);
    setBusy(true);
    try {
      if (sale.orderId) {
        const same = (await findOrdersByOrderId(sale.orderId, ["Shipped", "Pending"])).filter((o) => stockPartKey(o.partNo) === stockPartKey(partNo));
        if (same.length > 0) {
          alert(`Order ${sale.orderId} for ${partNo} is already in Orders on Parts Daily Report eBay (${same[0].status}), so this sale is already counted. Nothing was changed.`);
          return;
        }
      }
      const saved = await upsertTruckStockRow({ ...d, status: before && before.status !== "sold" ? before.status : "in_stock" });
      setRows((prev) => (prev.some((r) => r.id === saved.id) ? prev.map((r) => (r.id === saved.id ? saved : r)) : [...prev, saved]));
      const order = await createEbayOrder({
        orderExtId: sale.orderId,
        partNo,
        quantity: qty,
        status: "Shipped",
        orderEarnings: sale.amount,
        orderDate: sale.orderDate,
        salesAccount: sale.account,
        branch: sale.branch,
        notes: note,
        ...(sale.fromListing ? {} : { noListing: true }),
      });
      void logActivity({
        action: "ebay_order_added",
        targetType: "ebay_daily_report",
        targetId: order.id,
        targetLabel: `${order.branch} — ${order.partNo || order.orderExtId || order.id}`,
        details: { status: "Shipped", quantity: qty, earnings: sale.amount, orderDate: sale.orderDate, via: "Truck Stock: Mark as Sold (eBay)" },
      });
      setDraft(null);
      // The database took the units off and added the Sold line: read them back.
      try {
        const [fresh, lines, counts] = await Promise.all([getTruckStockRowById(saved.id), getTruckStockStatusLines(), getOnEbayCounts()]);
        if (fresh) setRows((prev) => prev.map((r) => (r.id === fresh.id ? fresh : r)));
        setStatusLines(lines);
        pageCache.onEbay = counts;
        setOnEbayCounts(counts);
      } catch {
        /* shows on the next load */
      }
    } catch (err) {
      alert(`Couldn't add the eBay order: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };


  // Status changed to Used or Missing → StockMoveDialog asks how many (and the
  // ticket # / reason, or a note); those units go to the Used / Missing list
  // and come off the row (the way Import treats a Used row). The row keeps the
  // rest under its old status, or takes the new one when none are left.
  const saveDraft = async (move?: StockMove, ebay?: EbayListInput | "mark") => {
    if (!draft) return;
    if (!draft.branch.trim() || !draft.partNo.trim()) {
      alert("Branch and Part No are required.");
      return;
    }
    let toSave = draft;
    let usedLine: Omit<TruckStockUsedRow, "id" | "createdAt"> | null = null;
    let missingLine: Parameters<typeof addTruckStockMissing>[0] | null = null;
    let onTicketLine: Parameters<typeof addTruckStockOnTicket>[0] | null = null;
    let partListed = true;
    const before = draft.id ? rows.find((r) => r.id === draft.id) : undefined;
    let statusLine: Parameters<typeof addTruckStockStatusLine>[0] | null = null;
    const moving = (draft.status === "used" || draft.status === "missing" || draft.status === "ticket" || isLineKind(draft.status)) && before?.status !== draft.status && draft.quantity > 0;
    if (moving && !move) {
      if (isLineKind(draft.status) && statusLines === null) {
        alert(
          statusLinesError && isStatusLinesMigrationMissing(statusLinesError)
            ? "Sold / B2B / Return quantities aren't set up yet: migration 0501 (supabase/migrations/0501_truck_stock_status_lines.sql) needs running in Supabase."
            : `Can't set this status yet — ${statusLinesError || "the list hasn't loaded yet"}. Try again.`,
        );
        return;
      }
      if (isLineKind(draft.status)) {
        setMoveAsk(draft.status);
        return;
      }
      if (draft.status === "ticket" && onTicketRows === null) {
        alert(
          onTicketError && isOnTicketMigrationMissing(onTicketError)
            ? "The On Ticket list isn't set up yet: migration 0498 (supabase/migrations/0498_truck_stock_on_ticket.sql) needs running in Supabase."
            : `Can't put this part on a ticket — ${onTicketError || "the On Ticket list hasn't loaded yet"}. Pick another status, or try again.`,
        );
        return;
      }
      if (draft.status === "used" && usedRows === null) {
        alert(`Can't move this part to the Used list — ${usedError || "the Used list hasn't loaded yet"}. Pick another status, or try again.`);
        return;
      }
      if (draft.status === "missing" && missingRows === null) {
        alert(
          missingError && isMissingListMigrationMissing(missingError)
            ? "The Missing list isn't set up yet: migration 0478 (supabase/migrations/0478_truck_stock_missing.sql) needs running in Supabase."
            : `Can't move this part to the Missing list — ${missingError || "it hasn't loaded yet"}. Pick another status, or try again.`,
        );
        return;
      }
      setMoveAsk(draft.status === "used" ? "used" : draft.status === "ticket" ? "ticket" : "missing");
      return;
    }
    if (moving && move?.ebay) {
      await sellOnEbay(draft, before, move.qty, move.reason, move.ebay);
      return;
    }
    if (moving && move) {
      const remaining = draft.quantity - move.qty;
      const keep: TruckStockStatus = before && before.status !== "used" && before.status !== "missing" && before.status !== "ticket" && !isLineKind(before.status) ? before.status : "in_stock";
      // Sold / B2B / Return: the row keeps its status (even at 0) — the units are on the list, not the row.
      toSave = { ...draft, quantity: remaining, status: remaining > 0 || isLineKind(draft.status) ? keep : draft.status };
      if (isLineKind(draft.status)) {
        statusLine = {
          truckStockId: draft.id || null,
          kind: draft.status,
          branch: draft.branch,
          partNo: draft.partNo,
          quantity: move.qty,
          returnType: draft.status === "return" ? move.returnType ?? "" : "",
          description: draft.description,
          storageLocation: draft.storageLocation,
          notes: move.reason.trim(),
          ...(move.sale ? { saleAmount: move.sale.amount, orderRef: move.sale.orderId } : {}),
        };
      } else if (draft.status === "ticket") {
        try {
          const check = await checkTicketForOnTicket(move.ticketNo.trim(), draft.partNo);
          if (!check.exists) {
            alert(`Ticket ${move.ticketNo.trim()} isn't in the app. Check the number.`);
            return;
          }
          partListed = check.hasPart;
          if (
            !check.hasPart &&
            !confirm(
              `Ticket ${move.ticketNo.trim()} doesn't have part ${draft.partNo.trim()} in its Part Transaction.\n\nIt will stay On Ticket and will NOT move to Used by itself until the part is added to the ticket and marked Used.\n\nPut it on the ticket anyway?`,
            )
          )
            return;
        } catch (err) {
          alert(`Couldn't check the ticket: ${err instanceof Error ? err.message : String(err)}`);
          return;
        }
        onTicketLine = {
          truckStockId: draft.id || null,
          branch: draft.branch,
          partNo: draft.partNo,
          ticketNo: move.ticketNo.trim(),
          quantity: move.qty,
          description: draft.description,
          storageLocation: draft.storageLocation,
          notes: move.reason.trim(),
        };
      } else if (draft.status === "used") {
        const ticketNo = move.ticketNo.trim();
        const same = (usedRows ?? []).find(
          (u) => normBranch(u.branch) === normBranch(draft.branch) && u.partNo.trim().toLowerCase() === draft.partNo.trim().toLowerCase() && u.ticketNo.trim().toLowerCase() === ticketNo.toLowerCase(),
        );
        usedLine = {
          branch: same?.branch ?? draft.branch,
          partNo: same?.partNo ?? draft.partNo,
          ticketNo: same?.ticketNo ?? ticketNo,
          quantity: (same?.quantity ?? 0) + move.qty,
          usedDate: same?.usedDate || new Date().toISOString().slice(0, 10),
          tech: same?.tech ?? "",
          storageLocation: draft.storageLocation,
          description: draft.description,
          notes: [same?.notes, ticketNo ? "" : `No ticket — ${move.reason.trim()}`, `Marked Used by ${displayName || "someone"}`].filter(Boolean).join(" · ").slice(0, 500),
        };
      } else {
        missingLine = {
          truckStockId: draft.id || null,
          branch: draft.branch,
          partNo: draft.partNo,
          quantity: move.qty,
          description: draft.description,
          storageLocation: draft.storageLocation,
          notes: move.reason.trim(),
        };
      }
    }
    // Status changed to EBAY → EbayListDialog asks to list it on Parts Daily
    // Report eBay → Listings. Listed: the row stays IN STOCK and the database
    // turns it EBAY by itself once every unit is listed (0482), and back to
    // IN STOCK if the listing is ended. "Just mark EBAY" sets it by hand.
    const listedNow = draft.id ? onEbayByRow.get(draft.id) ?? 0 : 0;
    const toEbay = draft.status === "ebay" && before?.status !== "ebay" && draft.quantity - listedNow > 0;
    if (toEbay && !ebay) {
      setEbayAsk(true);
      return;
    }
    const listing = toEbay && ebay && ebay !== "mark" ? ebay : null;
    if (listing) toSave = { ...toSave, status: "in_stock" };
    let listingError: string | null = null;
    setBusy(true);
    try {
      if (usedLine) {
        // Used list first, so a failure never leaves the part off stock without a Used record.
        const { errors } = await bulkUpsertTruckStockUsed([usedLine]);
        if (errors.length > 0) throw new Error(`couldn't add it to the Used list (${errors[0]})`);
        setUsedRows(await getTruckStockUsed());
        setTicketsInApp(null);
      }
      if (statusLine) {
        // The list first, so a failure never leaves units off the row without a record.
        try {
          const added = await addTruckStockStatusLine(statusLine);
          setStatusLines((prev) => [added, ...(prev ?? [])]);
        } catch (err) {
          throw new Error(`couldn't add it to the ${statusLine.kind === "b2b" ? "B2B" : statusLine.kind === "sold" ? "Sold" : "Return"} list (${err instanceof Error ? err.message : String(err)})`);
        }
      }
      if (onTicketLine) {
        // On Ticket list first, for the same reason.
        try {
          const added = { ...(await addTruckStockOnTicket(onTicketLine)), notOnTicketParts: !partListed };
          setOnTicketRows((prev) => [added, ...(prev ?? [])]);
          setTicketsInApp(null);
        } catch (err) {
          throw new Error(`couldn't add it to the On Ticket list (${err instanceof Error ? err.message : String(err)})`);
        }
      }
      if (missingLine) {
        // Missing list first, for the same reason.
        try {
          const added = await addTruckStockMissing(missingLine);
          setMissingRows((prev) => [added, ...(prev ?? [])]);
        } catch (err) {
          throw new Error(`couldn't add it to the Missing list (${err instanceof Error ? err.message : String(err)})`);
        }
      }
      const saved = await upsertTruckStockRow(toSave);
      if (missingLine) {
        void notifyPartsManagerOfMissing({
          actorName: displayName || "Someone",
          partNo: missingLine.partNo,
          qty: missingLine.quantity,
          branch: missingLine.branch,
          storageLocation: missingLine.storageLocation,
          note: missingLine.notes,
        });
      }
      setRows((prev) => {
        const idx = prev.findIndex((r) => r.id === saved.id);
        if (idx >= 0) {
          const next = prev.slice();
          next[idx] = saved;
          return next;
        }
        return [...prev, saved];
      });
      if (listing) {
        let fallback: TruckStockRow | null = null;
        try {
          const created = await createEbayListing({
            partNo: listing.partNo,
            ebayAccount: listing.account,
            branch: listing.branch,
            price: listing.price,
            quantity: listing.qty,
            listedDate: listing.listedDate,
            status: "Listed",
          });
          void logActivity({
            action: "ebay_listing_added",
            targetType: "ebay_daily_report",
            targetId: created.id,
            targetLabel: `${created.branch} — ${created.partNo || created.id}`,
            details: { branch: created.branch, listedDate: created.listedDate, price: created.price, via: "Truck Stock: Status changed to EBAY" },
          });
        } catch (err) {
          listingError = err instanceof Error ? err.message : String(err);
          // Keep what they picked: EBAY by hand (not listed yet).
          try {
            fallback = await upsertTruckStockRow({ ...saved, status: "ebay" });
          } catch {
            /* the row stays IN STOCK */
          }
        }
        // The database may have turned the row EBAY: read it back, with the On eBay counts.
        try {
          const [fresh, counts] = await Promise.all([fallback ? Promise.resolve(fallback) : getTruckStockRowById(saved.id), getOnEbayCounts()]);
          pageCache.onEbay = counts;
          setOnEbayCounts(counts);
          if (fresh) setRows((prev) => prev.map((r) => (r.id === fresh.id ? fresh : r)));
        } catch {
          /* shows on the next load */
        }
      }
      setDraft(null);
      if (listingError) {
        alert(`Saved the row, but couldn't add the eBay listing: ${listingError}\n\nIt's marked EBAY (not listed yet). Add the listing on Parts Daily Report eBay → Listings.`);
      }
    } catch (err) {
      alert(`Save failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (row: TruckStockRow) => {
    if (!await askDelete(`Remove ${row.partNo} from ${row.branch}?`)) return;
    setBusy(true);
    try {
      await deleteTruckStockRow(row.id);
      setRows((prev) => prev.filter((r) => r.id !== row.id));
    } catch (err) {
      alert(`Delete failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  // Missing list: Found puts the units back on their stock row (0478's truck_stock_missing_found).
  const handleFound = async (m: TruckStockMissingRow) => {
    if (!confirm(`Found ${m.quantity} × ${m.partNo} at ${m.branch}? They go back on Truck Stock as IN STOCK.`)) return;
    setBusy(true);
    try {
      await markTruckStockMissingFound(m.id);
      const [stock, missing] = await Promise.all([getTruckStock(), getTruckStockMissing()]);
      setRows(stock);
      setMissingRows(missing);
    } catch (err) {
      alert(`Couldn't mark it Found: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteMissing = async (m: TruckStockMissingRow) => {
    if (!await askDelete(`Remove this Missing entry (${m.quantity} × ${m.partNo} at ${m.branch})?${m.foundAt ? "" : "\n\nThis does NOT put them back on stock — use Found for that."}`)) return;
    setBusy(true);
    try {
      await deleteTruckStockMissing(m.id);
      setMissingRows((prev) => (prev ?? []).filter((r) => r.id !== m.id));
    } catch (err) {
      alert(`Delete failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  // On Ticket: not needed after all — the units go back on the row as IN STOCK.
  const handleBackToStock = async (line: TruckStockOnTicketRow) => {
    // Pulled on the ticket: it follows its Truck Stock Request.
    if (line.pullRequestId) {
      if (line.requestStatus === "approved") {
        alert(`This pull is already approved and on its way to the ticket's branch. Handle it in Truck Stock Requests (In Transit) or on ticket ${line.ticketNo}.`);
        return;
      }
      if (line.requestStatus === "received") {
        alert(`This part was already received at the ticket's branch. Handle it on ticket ${line.ticketNo} (set the part's status there).`);
        return;
      }
      if (!confirm(`Not needed? This cancels the pending Truck Stock Request for ${line.quantity} × ${line.partNo}: it's rejected, the units go back to ${line.branch} stock, and the part on ticket ${line.ticketNo} goes back to Need PO.`)) return;
      setBusy(true);
      try {
        const { rejectPendingTruckStockPullRequest, isCancelledStatus } = await import("@/lib/supabase/truckStockRequests");
        const { getPartById, updateTicketPart } = await import("@/lib/supabase/tickets");
        const reason = `Not needed — sent back from On Ticket by ${displayName || "someone"}`;
        const changed = await rejectPendingTruckStockPullRequest(line.pullRequestId, null, reason);
        if (!changed) throw new Error("someone already acted on this request — refresh to see where it stands");
        await incrementTruckStock({ branch: line.branch, partNo: line.partNo, qty: line.quantity, createIfMissing: { storageLocation: line.storageLocation } });
        const partId = await pullRequestPartId(line.pullRequestId);
        const part = partId ? await getPartById(partId) : null;
        if (partId && part && !isCancelledStatus(part.status)) {
          const noteAdd = `Truck Stock pull cancelled: ${reason}.`;
          await updateTicketPart(partId, { ...part, status: "Need PO", note: part.note ? `${part.note}
${noteAdd}` : noteAdd });
        }
        const [stock, onTicket] = await Promise.all([getTruckStock(), getTruckStockOnTicket()]);
        setRows(stock);
        setOnTicketRows(onTicket);
      } catch (err) {
        alert(`Couldn't cancel the request: ${err instanceof Error ? err.message : String(err)}`);
      } finally {
        setBusy(false);
      }
      return;
    }
    if (!confirm(`Put ${line.quantity} × ${line.partNo} back on ${line.branch} stock (IN STOCK)? It comes off ticket ${line.ticketNo}'s list.`)) return;
    setBusy(true);
    try {
      const res = await returnOnTicketToStock(line);
      if (!res.ok) {
        alert(res.message);
        return;
      }
      const [stock, onTicket] = await Promise.all([getTruckStock(), getTruckStockOnTicket()]);
      setRows(stock);
      setOnTicketRows(onTicket);
    } catch (err) {
      alert(`Couldn't put it back on stock: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteOnTicket = async (line: TruckStockOnTicketRow) => {
    if (line.pullRequestId && line.requestStatus !== "rejected" && line.requestStatus !== "") {
      alert("This line follows its Truck Stock Request — it leaves On Ticket when the request is rejected, or moves to Used when the part is marked Used on the ticket. Use Back to stock to cancel a pending request.");
      return;
    }
    if (!await askDelete(`Remove this On Ticket line (${line.quantity} × ${line.partNo}, ticket ${line.ticketNo})?\n\nThis does NOT put them back on stock — use Back to stock for that.`)) return;
    setBusy(true);
    try {
      await deleteTruckStockOnTicket(line.id);
      setOnTicketRows((prev) => (prev ?? []).filter((r) => r.id !== line.id));
    } catch (err) {
      alert(`Delete failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  // Sold / B2B / Return lines.
  const handleLineBack = async (l: TruckStockStatusLine) => {
    if (!confirm(`Put ${l.quantity} × ${l.partNo} back on ${l.branch} stock (IN STOCK)?`)) return;
    setBusy(true);
    try {
      const res = await returnStatusLineToStock(l);
      if (!res.ok) {
        alert(res.message);
        return;
      }
      const [stock, lines] = await Promise.all([getTruckStock(), getTruckStockStatusLines()]);
      setRows(stock);
      setStatusLines(lines);
    } catch (err) {
      alert(`Couldn't put it back on stock: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };
  const handleLineReturned = async (l: TruckStockStatusLine) => {
    if (!confirm(`Mark ${l.quantity} × ${l.partNo} (${l.returnType || "Return"}) as returned to the vendor?`)) return;
    setBusy(true);
    try {
      await markStatusLineReturned(l.id, displayName || "");
      setStatusLines(await getTruckStockStatusLines());
    } catch (err) {
      alert(`Couldn't mark it returned: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };
  const handleLineDelete = async (l: TruckStockStatusLine) => {
    if (!await askDelete(`Remove this line (${l.quantity} × ${l.partNo} at ${l.branch})?\n\nThis does NOT put them back on stock — use Back to stock for that.`)) return;
    setBusy(true);
    try {
      await deleteTruckStockStatusLine(l.id);
      setStatusLines((prev) => (prev ?? []).filter((x) => x.id !== l.id));
    } catch (err) {
      alert(`Delete failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleRevertUsed = async (row: TruckStockUsedRow) => {
    if (!confirm(`Revert Used: put ${row.quantity} × ${row.partNo} back on ${row.branch} stock (IN STOCK) and take it off the Used list?${row.ticketNo ? `

The part's status on ticket ${row.ticketNo} is not changed.` : ""}`)) return;
    setBusy(true);
    try {
      const res = await revertTruckStockUsed(row);
      if (!res.ok) {
        alert(res.message);
        return;
      }
      const [stock, used] = await Promise.all([getTruckStock(), getTruckStockUsed()]);
      setRows(stock);
      setUsedRows(used);
    } catch (err) {
      alert(`Couldn't revert it: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteUsed = async (row: TruckStockUsedRow) => {
    if (!await askDelete(`Remove ${row.partNo}${row.ticketNo ? ` (ticket ${row.ticketNo})` : ""} from the Used list at ${row.branch}?`)) return;
    setBusy(true);
    try {
      await deleteTruckStockUsedRow(row.id);
      setUsedRows((prev) => (prev ?? []).filter((r) => r.id !== row.id));
    } catch (err) {
      alert(`Delete failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  // Import is locked to Admin and above: anyone else is told so, and the
  // attempt goes on the Activity Log (Parts) as an alert.
  const handleImportClick = () => {
    if (canImport) {
      // Turned off (or once per session and already given) on Password and Email Management → Password Checks.
      if (!needsPassword(TRUCK_STOCK_IMPORT_CHECK)) importUnlockedAt.current = Date.now();
      if (Date.now() - importUnlockedAt.current < IMPORT_UNLOCK_MS) return fileInputRef.current?.click();
      setImportNote(null);
      setAskingImportPassword(true);
      return;
    }
    setImportNote({ ok: false, text: "Admin access required: only an Admin (or above) can import Truck Stock. Ask an Admin to import the file." });
    void logModuleActivity({
      module: "truck-stock",
      actorName: displayName,
      action: "truck_stock_import_blocked",
      targetType: "truck_stock",
      targetLabel: `Truck Stock Import (Admin and above only) — role: ${[realRole ?? role, ...extraRoles].filter(Boolean).map((r) => ROLE_LABELS[normalizeRole(r)] ?? r).join(", ") || "none"}`,
      details: { role: realRole ?? role, extraRoles },
    });
  };

  // Import: read the picked file (this page's export, the inventory workbook,
  // or one tab of it as CSV), then show the preview — nothing is saved until
  // the user confirms there.
  const handleImportFile = async (file: File) => {
    if (Date.now() - importUnlockedAt.current >= IMPORT_UNLOCK_MS) {
      setImportNote({ ok: false, text: "Click Import and enter your password first." });
      return;
    }
    importUnlockedAt.current = 0; // used up — the next import asks again
    setImportNote(null);
    setReadingFile(true);
    try {
      const parsed = parseTruckStockTables(await readTruckStockFile(file));
      if (parsed.parts.length === 0 && parsed.used.length === 0) {
        setImportNote({ ok: false, text: `Nothing to import from ${file.name}: no Part # column or Truck Stock section found.` });
        return;
      }
      setImportFile({ name: file.name, parsed });
    } catch (err) {
      setImportNote({ ok: false, text: `Couldn't read ${file.name}: ${err instanceof Error ? err.message : String(err)}` });
    } finally {
      setReadingFile(false);
    }
  };

  const handleApplyImport = async (save: ImportSave, onProgress: (done: number, total: number) => void) => {
    const fileName = importFile?.name ?? "the file";
    // Clear first: download what the branches hold now before touching them (throws, saving nothing, if it can't).
    if (save.backup) {
      const where = save.backup.branches.length === 1 ? `_${save.backup.branches[0].replace(/[^A-Za-z0-9]+/g, "_")}` : "";
      await downloadTruckStockXlsx(`truck_stock_before_import${where}`, exportData(save.backup.rows));
    }
    // History (migration 0487): copy every row the import can touch now, so it can be Reverted.
    const stockKey = (b: string, pn: string) => `${b.trim()}|${pn.trim()}`;
    const usedKey = (b: string, pn: string, t: string) => `${b.trim()}|${pn.trim()}|${t.trim()}`;
    const upsertKeys = new Set(save.upserts.map((u) => stockKey(u.branch, u.partNo)));
    const usedKeys = new Set(save.usedUpserts.map((u) => usedKey(u.branch, u.partNo, u.ticketNo)));
    const stockIds = new Set([
      ...save.renames.map((r) => r.id),
      ...save.removeIds,
      ...rows.filter((r) => upsertKeys.has(stockKey(r.branch, r.partNo))).map((r) => r.id),
    ]);
    const usedIds = new Set((usedRows ?? []).filter((u) => usedKeys.has(usedKey(u.branch, u.partNo, u.ticketNo))).map((u) => u.id));
    const before = await Promise.all([readRows("truck_stock", [...stockIds]), readRows("truck_stock_used", [...usedIds])]).catch((err) => {
      console.warn("Import history: couldn't copy the rows first", err);
      return null;
    });
    // Look-alikes taking the file's part number first, so the upsert below hits the renamed rows (throws, saving nothing, if it can't).
    if (save.renames.length > 0) await renameTruckStockRows(save.renames);
    const total = save.upserts.length + save.usedUpserts.length;
    const { errors } = await bulkUpsertTruckStock(save.upserts, { chunkSize: 500, onProgress: (done) => onProgress(done, total) });
    // Only remove once everything else saved, so a failed batch never leaves a branch emptier than the file.
    if (errors.length === 0 && save.removeIds.length > 0) await deleteTruckStockRows(save.removeIds);
    let usedErrors: string[] = [];
    let freshUsed: TruckStockUsedRow[] | null = null;
    if (save.usedUpserts.length > 0) {
      usedErrors = (await bulkUpsertTruckStockUsed(save.usedUpserts, (done) => onProgress(save.upserts.length + done, total))).errors;
      freshUsed = await getTruckStockUsed();
      setUsedRows(freshUsed);
      setTicketsInApp(null);
    }
    // MISSING / LOST parts → the Missing list (migration 0478).
    let missingText = "";
    if (save.missingLines.length > 0) {
      try {
        const { added, updated } = await syncImportedMissing(save.missingLines);
        setMissingRows(await getTruckStockMissing());
        missingText = `; missing parts: ${added} added${updated ? `, ${updated} updated` : ""}`;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        missingText = isMissingListMigrationMissing(message)
          ? "; missing parts not saved — run migration 0478 in Supabase first"
          : `; missing parts didn't save (${message})`;
      }
    }
    const freshRows = await getTruckStock();
    setRows(freshRows);
    setImportFile(null);
    const branches = [...new Set([...save.upserts.map((r) => r.branch), ...save.usedUpserts.map((r) => r.branch), ...(save.backup?.branches ?? [])])].sort();
    // History: the same rows (plus the ones the import added) as they are now.
    let historyText = "";
    if (before) {
      try {
        for (const r of freshRows) if (upsertKeys.has(stockKey(r.branch, r.partNo))) stockIds.add(r.id);
        for (const u of freshUsed ?? []) if (usedKeys.has(usedKey(u.branch, u.partNo, u.ticketNo))) usedIds.add(u.id);
        const [afterStock, afterUsed] = await Promise.all([readRows("truck_stock", [...stockIds]), readRows("truck_stock_used", [...usedIds])]);
        const { error: histErr } = await trySaveBulkChange({
          module: "truck-stock",
          action: "import",
          label: `Import ${fileName} (${branches.join(", ") || "no branch"})`,
          entries: [...diffEntries("truck_stock", before[0], afterStock), ...diffEntries("truck_stock_used", before[1], afterUsed)],
          byName: displayName || "Admin",
        });
        if (histErr) historyText = ` (not kept in History: ${histErr})`;
      } catch (err) {
        historyText = ` (not kept in History: ${err instanceof Error ? err.message : String(err)})`;
      }
    } else {
      historyText = " (not kept in History: couldn't copy the rows first)";
    }
    const removed = errors.length === 0 ? save.removeIds.length : 0;
    void logModuleActivity({
      module: "truck-stock",
      actorName: displayName,
      action: "truck_stock_imported",
      targetType: "truck_stock",
      targetLabel: `${fileName} (${branches.join(", ") || "no branch"}) — ${save.added} added, ${save.updated} updated${removed ? `, ${removed} removed` : ""}${save.backup ? ", cleared first" : ""}${save.usedUpserts.length ? `, used parts ${save.usedAdded} added / ${save.usedUpdated} updated` : ""}${errors.length || usedErrors.length ? `; ${errors.length + usedErrors.length} batch(es) failed` : ""}`,
      details: { fileName, branches, added: save.added, updated: save.updated, renamed: save.renames.length, removed, clearedFirst: !!save.backup, usedAdded: save.usedAdded, usedUpdated: save.usedUpdated, failedBatches: errors.length + usedErrors.length },
    });
    const usedText = save.usedUpserts.length ? `; used parts: ${save.usedAdded} added, ${save.usedUpdated} updated` : "";
    setImportNote(
      errors.length > 0
        ? { ok: false, text: `${fileName}: ${errors.length} batch(es) didn't save (${errors[0]})${save.removeIds.length ? "; nothing was removed" : ""}. Import it again to retry.` }
        : usedErrors.length > 0
          ? { ok: false, text: `${fileName}: stock saved, but ${usedErrors.length} batch(es) of used parts didn't (${usedErrors[0]}). Import it again to retry.` }
          : { ok: true, text: `Imported ${fileName}: ${save.added} added, ${save.updated} updated${save.removeIds.length ? `, ${save.removeIds.length} removed` : ""}${usedText}${missingText}.${historyText || " Revert it from Import History."}` },
    );
  };

  // Export: the rows the search and filters show, every page — same columns Import reads back.
  const handleExport = (kind: "xlsx" | "csv") => {
    if (view === "ticket") {
      const name = `truck_stock_on_ticket${branchFilter ? `_${branchFilter.replace(/[^A-Za-z0-9]+/g, "_")}` : ""}`;
      const headers = ["Branch", "Part No", "Ticket #", "Qty", "On ticket's parts?", "Request", "Date Taken", "Tech", "Stored At", "Description", "Notes", "Taken By"];
      const data = filteredOnTicket.map((m) => [m.branch, m.partNo, m.ticketNo, m.quantity, m.notOnTicketParts ? "NO" : "Yes", m.requestStatus === null ? "Set to TICKET" : m.requestStatus, usedDateText(m.takenDate), m.tech, m.storageLocation, m.description, m.notes, m.takenByName]);
      if (kind === "csv") exportToCSV(name, headers, data);
      else
        void downloadTruckStockXlsx(name, data, headers, "On Ticket").catch((err) =>
          setImportNote({ ok: false, text: `Export failed: ${err instanceof Error ? err.message : String(err)}` }),
        );
      return;
    }
    if (view === "missing") {
      const name = `truck_stock_missing${branchFilter ? `_${branchFilter.replace(/[^A-Za-z0-9]+/g, "_")}` : ""}`;
      const headers = ["Branch", "Part No", "Qty", "Description", "Stored At", "Note", "Reported", "Reported By", "Found", "Found By"];
      const data = filteredMissing.map((m) => [
        m.branch, m.partNo, m.quantity, m.description, m.storageLocation, m.notes,
        formatDateAdded(m.reportedAt), m.reportedByName, m.foundAt ? formatDateAdded(m.foundAt) : "", m.foundByName,
      ]);
      if (kind === "csv") exportToCSV(name, headers, data);
      else
        void downloadTruckStockXlsx(name, data, headers, "Missing").catch((err) =>
          setImportNote({ ok: false, text: `Export failed: ${err instanceof Error ? err.message : String(err)}` }),
        );
      return;
    }
    const used = view === "used";
    const name = `truck_stock${used ? "_used" : ""}${branchFilter ? `_${branchFilter.replace(/[^A-Za-z0-9]+/g, "_")}` : ""}`;
    const headers = used ? TRUCK_STOCK_USED_EXPORT_HEADERS : TRUCK_STOCK_EXPORT_HEADERS;
    const data = used ? exportUsedData(filteredUsed) : exportData(shownRows);
    if (kind === "csv") exportToCSV(name, headers, data);
    else
      void downloadTruckStockXlsx(name, data, headers, used ? "Used" : "Truck Stock").catch((err) =>
        setImportNote({ ok: false, text: `Export failed: ${err instanceof Error ? err.message : String(err)}` }),
      );
  };

  // Sends `qty` of an existing in-stock part from one branch to another —
  // reserves it at the source branch immediately (same "decrement now,
  // review after" pattern as a ticket pull request) and lands a pending
  // row for the destination branch's Parts Manager to approve/reject.
  const handleRequestTransfer = async (input: { partNo: string; fromBranch: string; toBranch: string; quantity: number; notes: string }) => {
    setBusy(true);
    try {
      const sourceRow = rows.find((r) => r.branch === input.fromBranch && r.partNo.toLowerCase() === input.partNo.toLowerCase());
      await decrementTruckStock({ branch: input.fromBranch, partNo: input.partNo, qty: input.quantity });
      const requestId = await createTruckStockTransferRequest({
        partNo: input.partNo,
        description: sourceRow?.description,
        manufacturer: sourceRow?.manufacturer,
        quantity: input.quantity,
        fromBranch: input.fromBranch,
        toBranch: input.toBranch,
        notes: input.notes,
      });
      void notifyPartsManagerOfTransferRequest({
        actorName: displayName || "Someone",
        partNo: input.partNo,
        qty: input.quantity,
        fromBranch: input.fromBranch,
        toBranch: input.toBranch,
        requestId,
      });
      const fresh = await getTruckStock();
      setRows(fresh);
      setShowTransferForm(false);
    } catch (err) {
      alert(`Transfer request failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => setShowTransferForm(true)}
          disabled={busy}
          title="Request that a part currently in stock at one branch be sent to another branch"
          className="inline-flex items-center gap-1 rounded-md border border-sky-400/40 bg-sky-500/15 px-3 py-2 text-sm font-medium text-sky-200 hover:bg-sky-500/25 disabled:opacity-40"
        >
          <ArrowRightLeft className="h-4 w-4" /> Request Transfer
        </button>
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              disabled={loading || listLength === 0}
              title="Download the rows shown (search and filters apply) — edit them and bring them back with Import"
              className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/5 px-3 py-2 text-sm font-medium text-slate-200 hover:bg-white/10 disabled:opacity-40"
            >
              <Download className="h-4 w-4" /> Export <ChevronDown className="h-3.5 w-3.5 opacity-70" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-[200px]">
            <DropdownMenuItem onSelect={() => handleExport("xlsx")} className="cursor-pointer flex-col items-start gap-0">
              Excel (.xlsx)
              <span className="text-[11px] text-muted-foreground">Keeps long part numbers intact</span>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => handleExport("csv")} className="cursor-pointer">
              CSV (.csv)
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {canImport ? (
          <button
            type="button"
            onClick={handleImportClick}
            disabled={readingFile || busy || loading || (usedRows === null && !usedError)}
            title="Import a Truck Stock export, the PROJECT A USAPP inventory workbook, or one of its tabs saved as CSV — you'll see every change before anything is saved"
            className="inline-flex items-center gap-1 rounded-md border border-amber-400/40 bg-amber-500/15 px-3 py-2 text-sm font-medium text-amber-200 hover:bg-amber-500/25 disabled:opacity-40"
          >
            <Upload className="h-4 w-4" /> {readingFile ? "Reading…" : "Import"}
          </button>
        ) : (
          <button
            type="button"
            onClick={handleImportClick}
            title="Import is for Admin and above"
            className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/5 px-3 py-2 text-sm font-medium text-slate-400 hover:bg-white/10"
          >
            <Lock className="h-4 w-4" /> Import
          </button>
        )}
        {canImport && (
          <button
            type="button"
            onClick={() => setShowBranchDelete(true)}
            disabled={busy || loading}
            title="Delete one branch's whole Truck Stock list for a clean reset — preview, backup, password, and Revert from History"
            className="inline-flex items-center gap-1 rounded-md border border-rose-400/40 bg-rose-500/10 px-3 py-2 text-sm font-medium text-rose-200 hover:bg-rose-500/20 disabled:opacity-40"
          >
            <Trash2 className="h-4 w-4" /> Delete branch stock
          </button>
        )}
        {canImport && (
          <button
            type="button"
            onClick={() => setShowImportHistory(true)}
            disabled={busy || loading}
            title="Every Truck Stock import, with Revert"
            className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-slate-800 px-3 py-2 text-sm font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-40"
          >
            <History className="h-4 w-4" /> Import History
          </button>
        )}
        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,.xlsx,.xls,text/csv"
          className="hidden"
          aria-label="Truck Stock import file"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void handleImportFile(file);
          }}
        />
        <button
          type="button"
          onClick={() => setDraft(emptyDraft())}
          disabled={busy}
          className="inline-flex items-center gap-1 rounded-md bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-40"
        >
          <Plus className="h-4 w-4" /> Add stock
        </button>
      </div>

      {importNote ? (
          <div className={`flex items-start justify-between gap-3 rounded border px-3 py-2 text-xs ${importNote.ok ? "border-emerald-400/40 bg-emerald-500/10 text-emerald-100" : "border-rose-500/40 bg-rose-500/10 text-rose-200"}`}>
            <span>{importNote.text}</span>
            <button type="button" onClick={() => setImportNote(null)} className="rounded p-0.5 opacity-70 hover:opacity-100" aria-label="Dismiss">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : null}

        {loading ? null : <StockSummaryCards
          summary={summary}
          hasCost={hasCost}
          showBranches={showSummaryBranches === "1"}
          onToggleBranches={() => setShowSummaryBranches(showSummaryBranches === "1" ? "" : "1")}
          onView={(v) => { setView(v); if (v !== "stock") setSlowOnly(false); }}
          onSlow={() => { setView("stock"); setSlowOnly(true); }}
          branchFilter={branchFilter}
          soldMonth={soldMonth}
          onSoldMonth={setSoldMonth}
          soldFrom={soldFrom}
          soldTo={soldTo}
          onSoldFrom={setSoldFrom}
          onSoldTo={setSoldTo}
        />}

        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-white/5 p-3">
          <div className="inline-flex rounded-md border border-white/15 bg-slate-950 p-0.5 text-sm" role="tablist" aria-label="Truck Stock view">
            {(["stock", ...STATUS_TABS, "ticket", "used", "missing"] as const).map((v) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={view === v}
                onClick={() => setView(v)}
                title={
                  isStatusTab(v)
                    ? v === "ebay"
                      ? "Parts with a Listed listing on Parts Daily Report eBay → Listings (On eBay). Enter a listing there and the part shows here."
                      : `Truck Stock rows set to ${STATUS_TAB_LABEL[v].toUpperCase()} — change a row's Status and it moves to that tab`
                    : v === "ticket"
                    ? "Parts taken off the truck for a ticket, not used yet — they move to Used by themselves when the part is marked Used on the ticket"
                    : v === "used"
                    ? "Parts used — on a ticket (with its number) or without one (with the reason) — not counted as stock"
                    : v === "missing"
                      ? "Parts nobody can find — off stock until someone marks them Found"
                      : "Parts in stock at each branch"
                }
                className={`rounded px-3 py-1 font-medium ${view === v ? "bg-blue-600 text-white" : "text-slate-300 hover:bg-white/10"}`}
              >
                {v === "stock"
                  ? `Stock (${statusTabCounts.stock.toLocaleString()})`
                  : isStatusTab(v)
                    ? `${STATUS_TAB_LABEL[v]} (${statusTabCounts[v].toLocaleString()})`
                  : v === "ticket"
                    ? `On Ticket${onTicketRows ? ` (${onTicketRows.length.toLocaleString()})` : ""}`
                  : v === "used"
                    ? `Used${usedRows ? ` (${usedRows.length.toLocaleString()})` : ""}`
                    : <>Missing{openMissingCount > 0 ? <span className="ml-1 rounded-full bg-orange-600 px-1.5 text-[10px] font-bold text-white">{openMissingCount}</span> : null}</>}
              </button>
            ))}
          </div>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              view === "used" || view === "ticket"
                ? "Search part #, ticket #, reason, description, tech, or bin"
                : view === "missing"
                  ? "Search part #, description, bin, note, or who"
                  : "Search part #, description, brand, or bin"
            }
            className="min-w-[240px] flex-1 rounded border border-white/15 bg-slate-950 px-3 py-1.5 text-sm text-white focus:outline-none focus:border-blue-500"
          />
          <BranchMultiSelect options={branchOptions} value={branchFilter} onChange={setBranchFilter} />
          {view === "used" ? (
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-300" title="Only parts used without a ticket (each has its reason)">
              <input type="checkbox" checked={noTicketOnly} onChange={(e) => setNoTicketOnly(e.target.checked)} />
              No ticket only
            </label>
          ) : null}
          {view === "missing" ? (
            <div className="inline-flex rounded-md border border-white/15 bg-slate-950 p-0.5 text-xs" role="group" aria-label="Which missing parts">
              {(["open", "found", "all"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={missingShow === s}
                  onClick={() => setMissingShow(s)}
                  className={`rounded px-2.5 py-1 font-medium ${missingShow === s ? "bg-orange-600 text-white" : "text-slate-300 hover:bg-white/10"}`}
                >
                  {s === "open" ? "Still missing" : s === "found" ? "Found" : "All"}
                </button>
              ))}
            </div>
          ) : null}
          <select
            title="Filter by status"
            hidden={view !== "stock"}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value ? toTruckStockStatus(e.target.value) : "")}
            className="rounded border border-white/15 bg-slate-950 px-3 py-1.5 text-sm text-white focus:outline-none focus:border-blue-500"
          >
            <option value="">All statuses</option>
            {TRUCK_STOCK_STATUSES.filter((s) => !isStatusTab(s.value)).map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
          {slowOnly && view === "stock" ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/50 bg-amber-500/15 px-2.5 py-1 text-xs font-semibold text-amber-200" title="IN STOCK / EBAY rows added 90+ days ago with nothing listed on eBay: list them, or send them to a branch that needs them">
              Slow parts: 90+ days, not on eBay
              <button type="button" onClick={() => setSlowOnly(false)} className="rounded p-0.5 hover:bg-white/10" aria-label="Show all stock">
                <X className="h-3 w-3" />
              </button>
            </span>
          ) : null}
          {(search || branchFilter || statusFilter || anyFunnel || slowOnly) && (
            <button
              type="button"
              onClick={() => { setSearch(""); setBranchFilter(""); setStatusFilter(""); setSlowOnly(false); stockFunnels.clear(); lineFunnels.clear(); usedFunnels.clear(); onTicketFunnels.clear(); missingFunnels.clear(); }}
              className="rounded border border-white/15 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/10"
            >
              Clear filters
            </button>
          )}
          <div className="text-xs text-slate-400">
            {view === "ticket"
              ? `${filteredOnTicket.length} of ${(onTicketRows ?? []).length} on tickets`
              : view === "used"
              ? `${filteredUsed.length} of ${(usedRows ?? []).length} used parts`
              : view === "missing"
                ? `${filteredMissing.length} of ${(missingRows ?? []).length} missing entries`
                : `${shownRows.length} of ${rows.length} rows`}{" "}
            · {branchOptions.length} branches
          </div>
          {stockLike && stockFunnels.activeCount > 0 && (
            <button
              type="button"
              onClick={stockFunnels.clear}
              className="rounded border border-blue-500/40 bg-blue-500/10 px-2 py-1 text-xs font-semibold text-blue-300 hover:bg-blue-500/20"
              title="Clear every column funnel filter"
            >
              Clear {stockFunnels.activeCount} column filter{stockFunnels.activeCount === 1 ? "" : "s"}
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
          <span>
            {listLength === 0
              ? "Showing 0 rows"
              : pageSize === "all"
              ? `Showing all ${listLength} of ${listLength} rows`
              : `Showing ${(safePage - 1) * pageSize + 1}–${Math.min(safePage * pageSize, listLength)} of ${listLength} rows`}
          </span>
          <div className="flex items-center gap-1.5">
            <span>Show:</span>
            {PAGE_SIZE_OPTIONS.map((size) => (
              <button
                key={size}
                type="button"
                onClick={() => { setPageSize(size); setCurrentPage(1); }}
                className={`px-2 py-1 rounded border transition-colors ${pageSize === size ? "border-blue-500/40 bg-blue-500/15 text-blue-300" : "border-white/10 bg-white/5 hover:bg-white/10 text-slate-400"}`}
              >
                {size}
              </button>
            ))}
            <button
              type="button"
              onClick={() => { setPageSize("all"); setCurrentPage(1); }}
              className={`px-2 py-1 rounded border transition-colors ${pageSize === "all" ? "border-blue-500/40 bg-blue-500/15 text-blue-300" : "border-white/10 bg-white/5 hover:bg-white/10 text-slate-400"}`}
            >
              All
            </button>
          </div>
        </div>

        {error ? (
          <div className="rounded border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-200">
            {error}
          </div>
        ) : null}

        {/* Only a genuinely new row (no id yet) uses the top form — editing an
            existing row happens inline, in its own place in the table below,
            so there's no need to scroll back up just to change a field. */}
        {view === "sold" && statusLines ? (() => {
          // Should match Parts Daily Report eBay → Shipped: one eBay line per Shipped order.
          const sold = statusLines.filter((l) => l.kind === "sold");
          const ebay = sold.filter((l) => l.ebayOrderId);
          const kinds = ebay.map(soldKindOf);
          const took = kinds.filter((k) => k === "taken").length;
          const notFound = kinds.filter((k) => k === "notFound").length;
          const rowZero = kinds.filter((k) => k === "rowZero").length;
          const listingNone = kinds.filter((k) => k === "listingNone").length;
          const byHand = sold.length - ebay.length + rows.filter((r) => r.status === "sold").length;
          // Each count filters the list below; click it again (or "Show all") for everything.
          // Plain text + a small colored dot (same dots as the Type column), easy on the eyes in both themes.
          const chip = (k: SoldKindFilter, count: number, text: string, dot: string, title: string) => (
            <button
              type="button"
              onClick={() => setSoldKind((cur) => (cur === k ? null : k))}
              title={soldKind === k ? `${title} Showing only these. Click again to show all.` : `${title} Click to show only these.`}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 ${soldKind === k ? "border-blue-400/40 bg-blue-500/20 text-blue-200" : "border-white/10 text-slate-300 hover:bg-white/10"}`}
            >
              <span className={`h-2 w-2 shrink-0 rounded-full ${dot}`} />
              <span className="font-semibold tabular-nums">{count.toLocaleString()}</span>
              {text}
            </button>
          );
          return (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs text-slate-300">
              {chip("ebay", ebay.length, "eBay orders", "bg-slate-400", "Every Shipped order on Parts Daily Report eBay.")}
              {chip("taken", took, "taken off stock", "bg-emerald-500", "eBay sales that came off Truck Stock (by the order or its listing).")}
              {notFound > 0 ? chip("notFound", notFound, "not on Truck Stock", "bg-rose-500", "The order's part # isn't on that branch's Truck Stock, so nothing came off.") : null}
              {rowZero > 0 ? chip("rowZero", rowZero, "row was already 0", "bg-amber-500", "The Truck Stock row was already at 0, so nothing came off.") : null}
              {listingNone > 0 ? chip("listingNone", listingNone, "listing took nothing", "bg-amber-500", "Its listing turned Sold but took nothing off Truck Stock.") : null}
              {chip("independent", byHand, "Independent", "bg-sky-500", "Sold another way, not an eBay order.")}
              {soldKind ? (
                <button type="button" onClick={() => setSoldKind(null)} className="ml-auto rounded px-1.5 py-0.5 text-blue-200 hover:bg-white/10 hover:underline">
                  Show all
                </button>
              ) : null}
            </div>
          );
        })() : null}

        {draft && !draft.id ? <DraftEditor showCost={hasCost} draft={draft} setDraft={setDraft} onSave={handleSave} onCancel={() => setDraft(null)} branchOptions={branchOptions} busy={busy} /> : null}

        {view === "ticket" ? (
          onTicketRows === null ? (
            <div className="rounded border border-white/10 bg-white/5 p-6 text-center text-sm text-slate-400">
              {onTicketError
                ? isOnTicketMigrationMissing(onTicketError)
                  ? "The On Ticket list isn't set up yet: migration 0498 (supabase/migrations/0498_truck_stock_on_ticket.sql) needs running in Supabase."
                  : `Couldn't load the On Ticket list: ${onTicketError}`
                : "Loading…"}
            </div>
          ) : groupedOnTicket.length === 0 ? (
            <div className="rounded border border-white/10 bg-white/5 p-6 text-center text-sm text-slate-400">
              {onTicketRows.length === 0
                ? "Nothing on a ticket. Set a stock row's Status to TICKET (it asks for the ticket # and how many), or pull a part from Truck Stock on the ticket (it shows here once the request is approved)."
                : "No parts on tickets match the search."}
            </div>
          ) : (
            <>
              <p className="text-xs text-slate-400">When a part is marked <span className="font-semibold text-slate-200">Used</span> on its ticket, its line moves to the Used tab by itself. Not needed? <span className="font-semibold text-slate-200">Back to stock</span> puts it back.</p>
              {groupedOnTicket.map(([branch, branchRows]) => (
                <OnTicketBranchSection key={branch} funnel={onTicketFunnels.funnel} branch={branch} rows={branchRows} ticketsInApp={ticketsInApp} onBack={handleBackToStock} onDelete={handleDeleteOnTicket} busy={busy} />
              ))}
            </>
          )
        ) : view === "used" ? (
          usedRows === null ? (
            <div className="rounded border border-white/10 bg-white/5 p-6 text-center text-sm text-slate-400">
              {usedError
                ? /truck_stock_used|schema cache|does not exist/i.test(usedError)
                  ? "The Used list isn't set up yet: migration 0422 (supabase/migrations/0422_truck_stock_used.sql) needs running in Supabase."
                  : `Couldn't load the Used list: ${usedError}`
                : "Loading…"}
            </div>
          ) : groupedUsed.length === 0 ? (
            <div className="rounded border border-white/10 bg-white/5 p-6 text-center text-sm text-slate-400">
              {usedRows.length === 0
                ? "No used parts yet. Import the inventory workbook or a branch tab: its Used rows come in here with their ticket numbers."
                : "No used parts match the search."}
            </div>
          ) : (
            groupedUsed.map(([branch, branchRows]) => (
              <UsedBranchSection key={branch} funnel={usedFunnels.funnel} branch={branch} rows={branchRows} ticketsInApp={ticketsInApp} onDelete={handleDeleteUsed} onRevert={handleRevertUsed} busy={busy} />
            ))
          )
        ) : view === "missing" ? (
          missingRows === null ? (
            <div className="rounded border border-white/10 bg-white/5 p-6 text-center text-sm text-slate-400">
              {missingError
                ? isMissingListMigrationMissing(missingError)
                  ? "The Missing list isn't set up yet: migration 0478 (supabase/migrations/0478_truck_stock_missing.sql) needs running in Supabase."
                  : `Couldn't load the Missing list: ${missingError}`
                : "Loading…"}
            </div>
          ) : pagedMissing.length === 0 ? (
            <div className="rounded border border-white/10 bg-white/5 p-6 text-center text-sm text-slate-400">
              {missingRows.length === 0
                ? "Nothing missing. Set a stock row's Status to MISSING (it asks how many), or Import a workbook with MISSING / LOST rows."
                : "No missing parts match the search / filters."}
            </div>
          ) : (
            <MissingList funnel={missingFunnels.funnel} rows={pagedMissing} onFound={handleFound} onDelete={handleDeleteMissing} busy={busy} />
          )
        ) : loading ? (
          <div className="rounded border border-white/10 bg-white/5 p-6 text-center text-sm text-slate-400">
            Loading…
          </div>
        ) : isLineKind(view) && (statusLines === null || filteredLines.length > 0) && groupedByBranch.length === 0 ? (
          <StatusLinesBlock funnel={lineFunnels.funnel} kind={view} lines={statusLines} error={statusLinesError} filtered={filteredLines} onBack={handleLineBack} onReturned={handleLineReturned} onDelete={handleLineDelete} busy={busy} />
        ) : groupedByBranch.length === 0 ? (
          <div className="rounded border border-white/10 bg-white/5 p-6 text-center text-sm text-slate-400">
            {isStatusTab(view)
              ? view === "ebay"
                ? `No parts with a Listed eBay listing${search || branchFilter ? " match the search" : ""}. Enter listings on Parts Daily Report eBay → Listings and they show here.`
                : `No ${STATUS_TAB_LABEL[view]} rows${search || branchFilter ? " match the search" : ""}. Set a row's Status to ${STATUS_TAB_LABEL[view].toUpperCase()} on Stock and it shows here.`
              : rows.length === 0
                ? 'No stock rows yet. Click "Add stock" to register the first part, or Import a file.'
                : "No stock rows match the search / filters."}
          </div>
        ) : (
          <>
          {isLineKind(view) ? (
            <StatusLinesBlock funnel={lineFunnels.funnel} kind={view} lines={statusLines} error={statusLinesError} filtered={filteredLines} onBack={handleLineBack} onReturned={handleLineReturned} onDelete={handleLineDelete} busy={busy} />
          ) : null}
          {isLineKind(view) && filteredLines.length > 0 ? <p className="text-xs text-slate-400">Rows set to {STATUS_TAB_LABEL[view].toUpperCase()} as a whole (before "how many"):</p> : null}
          {groupedByBranch.map(([branch, branchRows]) => (
            <BranchSection
              key={branch}
              branch={branch}
              rows={branchRows}
              totalsByPart={totalsByPart}
              onEbayByRow={onEbayByRow}
              availableOf={availableOf}
              funnel={stockFunnels.funnel}
              rowPin={stockFunnels.rowPin}
              editingRow={draft && draft.id && branchRows.some((r) => r.id === draft.id) ? draft : null}
              anyEditing={!!(draft && draft.id)}
              funnelState={stockFunnels.filters}
              showCost={hasCost}
              showAvailable={view !== "ebay"}
              noEbay={!!ebayBranchKeys && !ebayBranchKeys.has(branchMatchKey(branch))}
              funnelRows={filteredRows}
              setEditingRow={setDraft}
              onEdit={(r) => setDraft({ ...r })}
              onDelete={handleDelete}
              onShowUsage={setUsagePartNo}
              onShowHistory={setHistoryRow}
              onSaveEdit={handleSave}
              onCancelEdit={() => setDraft(null)}
              branchOptions={branchOptions}
              busy={busy}
            />
          ))}
          </>
        )}

        {pageSize !== "all" && totalPages > 1 && (
          <div className="flex items-center justify-center gap-2 text-sm text-slate-400">
            <button
              type="button"
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={safePage <= 1}
              className="rounded border border-white/15 px-3 py-1.5 hover:bg-white/10 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Prev
            </button>
            <span className="text-xs">Page {safePage} of {totalPages}</span>
            <button
              type="button"
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              disabled={safePage >= totalPages}
              className="rounded border border-white/15 px-3 py-1.5 hover:bg-white/10 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Next
            </button>
          </div>
        )}

        {moveAsk && draft ? (
          <StockMoveDialog
            kind={moveAsk}
            row={draft}
            listed={draft.id ? onEbayByRow.get(draft.id) ?? 0 : 0}
            onCancel={() => setMoveAsk(null)}
            onConfirm={(move) => {
              setMoveAsk(null);
              void saveDraft(move);
            }}
          />
        ) : null}

        {ebayAsk && draft ? (
          <EbayListDialog
            row={draft}
            free={draft.quantity - (draft.id ? onEbayByRow.get(draft.id) ?? 0 : 0)}
            partNo={ebayListingPartNo(draft, rows)}
            onCancel={() => setEbayAsk(false)}
            onMarkOnly={() => {
              setEbayAsk(false);
              void saveDraft(undefined, "mark");
            }}
            onList={(input) => {
              setEbayAsk(false);
              void saveDraft(undefined, input);
            }}
          />
        ) : null}

        {usagePartNo ? <PartUsageModal partNo={usagePartNo} onClose={() => setUsagePartNo(null)} /> : null}
        {historyRow ? <StockHistoryModal row={historyRow} onClose={() => setHistoryRow(null)} /> : null}

        {showTransferForm ? (
          <TransferRequestModal
            rows={transferRows}
            branchOptions={branchOptions}
            busy={busy}
            onSubmit={handleRequestTransfer}
            onClose={() => setShowTransferForm(false)}
          />
        ) : null}

        {showImportHistory && canImport ? (
          <BulkChangeHistoryModal
            module="truck-stock"
            title="Truck Stock — Import History"
            actorName={displayName || "Admin"}
            gateKey="truck-stock-import"
            canRevert={canImport}
            describe={(e) => {
              const r = (e.after ?? e.before ?? {}) as Record<string, unknown>;
              const qty = e.before && e.after && e.before.quantity !== e.after.quantity ? ` (qty ${e.before.quantity} → ${e.after.quantity})` : "";
              return `${e.table === "truck_stock_used" ? "Used · " : ""}${r.branch ?? ""} · ${r.part_no ?? ""}${r.ticket_no ? ` · #${r.ticket_no}` : ""}${qty}`;
            }}
            onChanged={async () => {
              setRows(await getTruckStock());
              getTruckStockUsed().then(setUsedRows).catch(() => {});
            }}
            onClose={() => setShowImportHistory(false)}
          />
        ) : null}
        {showBranchDelete && canImport ? (
          <TruckStockBranchDeleteModal
            branchOptions={branchOptions}
            actorName={displayName || "Admin"}
            onChanged={async () => {
              setRows(await getTruckStock());
              getTruckStockUsed().then(setUsedRows).catch(() => {});
              getTruckStockMissing().then(setMissingRows).catch(() => {});
            }}
            onClose={() => setShowBranchDelete(false)}
          />
        ) : null}

        {deletePassword ? (
          <PasswordGateModal gateKey={TRUCK_STOCK_DELETE_CHECK} title="Delete on Truck Stock" onUnlocked={deletePassword.ok} onCancel={deletePassword.cancel} />
        ) : null}
        {deleteAsk ? (
          <DeleteConfirmDialog
            message={deleteAsk.message}
            onAnswer={(yes) => { deleteAsk.resolve(yes); setDeleteAsk(null); }}
          />
        ) : null}

        {askingImportPassword ? (
          <PasswordGateModal
            gateKey={TRUCK_STOCK_IMPORT_CHECK}
            title="Import to Truck Stock"
            onUnlocked={() => {
              setAskingImportPassword(false);
              importUnlockedAt.current = Date.now();
              setImportNote({ ok: true, text: "Password accepted — choose the file to import. If the file window didn't open, click Import again." });
              fileInputRef.current?.click();
            }}
            onCancel={() => setAskingImportPassword(false)}
          />
        ) : null}

        {importFile ? (
          <TruckStockImportModal
            fileName={importFile.name}
            parsed={importFile.parsed}
            existing={rows}
            existingUsed={usedRows}
            branchOptions={branchOptions}
            onEbayByRow={onEbayByRow}
            onApply={handleApplyImport}
            onClose={() => setImportFile(null)}
          />
        ) : null}
    </div>
  );
}

// Memoized: typing in an edit row only redraws that row's branch. Function
// props are left out of the check on purpose (they're re-made every render
// but do the same thing); the data they read is compared instead.
const BranchSection = memo(BranchSectionInner, (a, b) =>
  a.branch === b.branch &&
  a.rows === b.rows &&
  a.totalsByPart === b.totalsByPart &&
  a.onEbayByRow === b.onEbayByRow &&
  a.editingRow === b.editingRow &&
  a.anyEditing === b.anyEditing &&
  a.funnelState === b.funnelState &&
  a.funnelRows === b.funnelRows &&
  a.showCost === b.showCost &&
  a.showAvailable === b.showAvailable &&
  a.noEbay === b.noEbay &&
  a.branchOptions === b.branchOptions &&
  a.busy === b.busy,
);

function BranchSectionInner({
  branch,
  rows,
  totalsByPart,
  onEbayByRow,
  availableOf,
  funnel,
  rowPin,
  editingRow,
  anyEditing,
  showCost,
  showAvailable,
  noEbay,
  setEditingRow,
  onEdit,
  onDelete,
  onSaveEdit,
  onCancelEdit,
  onShowUsage,
  onShowHistory,
  branchOptions,
  busy,
}: {
  branch: string;
  rows: TruckStockRow[];
  totalsByPart: Map<string, PartTotals>;
  /** Units of each row Listed on eBay (migration 0477). */
  onEbayByRow: Map<string, number>;
  availableOf: (r: TruckStockRow) => number;
  /** Header funnel for a column (useColumnFunnels — shared by every branch section). */
  funnel: (col: string) => React.ReactNode;
  rowPin: (key: string) => { onFocus: () => void; onBlur: (e: React.FocusEvent<HTMLElement>) => void };
  editingRow: TruckStockRow | null;
  /** Some row (maybe in another branch) is being edited: lock the other rows' buttons. */
  anyEditing: boolean;
  /** Cost column (migration 0504 in). */
  showCost: boolean;
  /** Off on the eBay tab: every row there is listed, so On eBay (1/1, 1/2) already says what is free. */
  showAvailable: boolean;
  /** This branch isn't on the eBay page's branch list: it has no eBay. */
  noEbay: boolean;
  /** Only used to know when to redraw (funnel selections / the rows they list). */
  funnelState: unknown;
  funnelRows: unknown;
  setEditingRow: (r: TruckStockRow | null) => void;
  onEdit: (r: TruckStockRow) => void;
  onDelete: (r: TruckStockRow) => void;
  onSaveEdit: () => void;
  onCancelEdit: () => void;
  onShowUsage: (partNo: string) => void;
  onShowHistory: (row: TruckStockRow) => void;
  branchOptions: string[];
  busy: boolean;
}) {
  const branchTotal = rows.reduce((sum, r) => sum + r.quantity, 0);
  return (
    <div className="rounded-xl border border-white/10 bg-white/5">
      <div className="sticky top-0 z-20 flex items-center justify-between rounded-t-xl px-4 py-2.5 border-b border-white/10 bg-slate-900 shadow-[0_4px_8px_-4px_rgba(0,0,0,0.6)]">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
          {branch}
          {noEbay ? (
            <span
              className="rounded-full border border-slate-400/40 bg-slate-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-300"
              title={`${branch} isn't on the eBay page's branch list (Assignments tab), so its parts can't be listed or sold on eBay from here.`}
            >
              No eBay
            </span>
          ) : null}
        </h2>
        <span className="text-xs text-slate-400">{rows.length} parts · {branchTotal} units</span>
      </div>
      <div className="overflow-x-auto">
        {/* Fixed column widths so every branch section lines up. */}
        <table className={`w-full ${showCost ? "min-w-[1480px]" : "min-w-[1400px]"} table-fixed text-xs text-white [overflow-wrap:anywhere]`}>
          <colgroup>
            <col className="w-[9%]" />
            <col className="w-[8%]" />
            <col className="w-[9%]" />
            <col className="w-[6%]" />
            <col className="w-[5%]" />
            {showCost ? <col className="w-[5%]" /> : null}
            <col className="w-[5%]" />
            {showAvailable ? <col className="w-[6%]" /> : null}
            <col className="w-[7%]" />
            <col className="" />
            <col className="w-[7%]" />
            <col className="w-[9%]" />
            <col className="w-[7%]" />
            <col className="w-[5%]" />
            <col className="w-24" />
          </colgroup>
          <thead className="bg-slate-900/60 text-slate-300">
            <tr>
              {[
                { h: "Part No" },
                { h: "Stored At" },
                { h: "Description" },
                { h: "Brand" },
                { h: "Qty", right: true },
                ...(showCost ? [{ h: "Cost", right: true, title: "Cost of one unit. Value = Qty × Cost." }] : []),
                { h: "On eBay", right: true, title: "Listed on eBay / Qty on this row — e.g. 1/3 = 1 of the 3 is listed (Parts Daily Report eBAY → Listings, status Listed). Still on the shelf, but can't be pulled or transferred." },
                ...(showAvailable ? [{ h: "Available", right: true, title: "Qty minus the units listed on eBay (Parts Daily Report eBay → Listings)" }] : []),
                { h: "Status" },
                { h: "Other branches", title: "Units at other branches (IN STOCK + eBay, listed units included). Green = IN STOCK, purple = all eBay (marked EBAY or listed)." },
                { h: "Total in stock", right: true, title: "Units across every branch, this one included (IN STOCK + eBay, listed units included). 2/24 = 2 of the 24 are eBay: marked EBAY or listed (purple)." },
                { h: "Notes" },
                { h: "Date Added" },
                { h: "Aging" },
              ].map(({ h, right, title }) => (
                <th key={h} className={`px-3 py-2 align-bottom leading-tight ${right ? "text-right" : "text-left"}`} title={title}>
                  <span className={`inline-flex items-center gap-0.5 ${right ? "justify-end" : ""}`}>
                    {h}
                    {funnel(h)}
                  </span>
                </th>
              ))}
              <th className="px-3 py-2 w-24"></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const totals = totalsByPart.get(stockPartKey(row.partNo));
              const elsewhere = (totals?.branches || []).filter((b) => normBranch(b.branch) !== normBranch(row.branch) && b.qty > 0);
              const totalInStock = totals?.total ?? 0;
              const totalCell = (
                <td
                  className="px-3 py-2 text-right font-semibold text-emerald-200"
                  title={`${totalInStock} across all branches, this one included${totals?.ebay ? `. Of them, ${ebaySplit(totals.ebay, totals.listed)}` : ""}. Listed units count until they sell.`}
                >
                  {totals?.ebay ? (
                    <>
                      <span className="text-violet-300">{totals.ebay}</span>
                      <span className="text-slate-500">/</span>
                    </>
                  ) : null}
                  {totalInStock}
                </td>
              );
              const listed = onEbayByRow.get(row.id) ?? 0;
              const ebayCells = (
                <>
                  <td className="px-3 py-2 text-right">
                    {listed > 0 ? (
                      <Link
                        to="/m/$module/$submodule"
                        params={{ module: "parts", submodule: "part-daily-report-ebay" }}
                        search={{ listing: row.partNo.trim() } as never}
                        className="inline-flex items-center rounded-full border border-violet-400/40 bg-violet-500/15 px-2 py-0.5 text-[10px] font-semibold text-violet-200 hover:bg-violet-500/30"
                        title={`${listed} of the ${row.quantity} on this row ${listed === 1 ? "is" : "are"} listed on eBay — open its listings on Parts Daily Report eBAY. Marking a listing Sold there takes it off Qty.`}
                      >
                        {listed}/{row.quantity}
                      </Link>
                    ) : (
                      <span className="text-slate-600">—</span>
                    )}
                  </td>
                  {showAvailable ? <td className={`px-3 py-2 text-right font-semibold ${listed > 0 ? "text-amber-200" : "text-slate-300"}`}>{availableOf(row)}</td> : null}
                </>
              );
              const isEditing = editingRow?.id === row.id;

              if (isEditing) {
                const d = editingRow;
                const setField = <K extends keyof TruckStockRow>(k: K, v: TruckStockRow[K]) =>
                  setEditingRow({ ...d, [k]: v });
                return (
                  <tr key={row.id} className="border-t border-blue-400/30 bg-blue-500/10" {...rowPin(row.id)}>
                    <td className="px-2 py-1.5">
                      <input value={d.partNo} onChange={(e) => setField("partNo", e.target.value)} className="w-full rounded border border-white/15 bg-slate-950 px-2 py-1 font-mono text-white focus:outline-none focus:border-blue-500" placeholder="Part No" />
                    </td>
                    <td className="px-2 py-1.5">
                      <input value={d.storageLocation} onChange={(e) => setField("storageLocation", e.target.value)} className="w-full rounded border border-white/15 bg-slate-950 px-2 py-1 text-white focus:outline-none focus:border-blue-500" placeholder="Shelf A-1, TS-3, …" />
                    </td>
                    <td className="px-2 py-1.5">
                      <DescriptionSelect value={d.description} onChange={(v) => setField("description", v)} className="w-full rounded border border-white/15 bg-slate-950 px-2 py-1 text-white focus:outline-none focus:border-blue-500" />
                    </td>
                    <td className="px-2 py-1.5">
                      <BrandSelect value={d.manufacturer} onChange={(v) => setField("manufacturer", v)} className="w-full rounded border border-white/15 bg-slate-950 px-2 py-1 text-white focus:outline-none focus:border-blue-500" />
                    </td>
                    <td className="px-2 py-1.5">
                      <input type="number" min={0} title="Quantity" value={d.quantity} onChange={(e) => setField("quantity", Number(e.target.value) || 0)} className="w-full rounded border border-white/15 bg-slate-950 px-2 py-1 text-right text-white focus:outline-none focus:border-blue-500" />
                    </td>
                    {showCost ? (
                      <td className="px-2 py-1.5">
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          title="Cost of one unit ($)"
                          placeholder="$"
                          value={d.unitCost ?? ""}
                          onChange={(e) => setField("unitCost", e.target.value === "" ? null : Math.max(0, Number(e.target.value)))}
                          className="w-full rounded border border-white/15 bg-slate-950 px-2 py-1 text-right text-white focus:outline-none focus:border-blue-500"
                        />
                      </td>
                    ) : null}
                    {ebayCells}
                    <td className="px-2 py-1.5">
                      <StatusSelect value={d.status} onChange={(v) => setField("status", v)} className="w-full rounded border border-white/15 bg-slate-950 px-2 py-1 text-white focus:outline-none focus:border-blue-500" />
                    </td>
                    <td className="px-3 py-2">
                      <OtherBranchesChips elsewhere={elsewhere} />
                    </td>
                    {totalCell}
                    <td className="px-2 py-1.5">
                      <input value={d.notes} onChange={(e) => setField("notes", e.target.value)} className="w-full rounded border border-white/15 bg-slate-950 px-2 py-1 text-white focus:outline-none focus:border-blue-500" placeholder="Notes" />
                    </td>
                    <td className="px-3 py-2 text-slate-300 whitespace-nowrap">{formatDateAdded(row.createdAt)}</td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      {(() => {
                        const days = agingDays(row.createdAt);
                        if (days === null) return <span className="text-slate-500">—</span>;
                        return <span className={agingClass(days)}>{days}d</span>;
                      })()}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center justify-end gap-1">
                        <button type="button" onClick={onSaveEdit} disabled={busy} className="rounded p-1 text-emerald-300 hover:bg-emerald-500/15 hover:text-emerald-200 disabled:opacity-40" title="Save">
                          <Save className="h-3.5 w-3.5" />
                        </button>
                        <button type="button" onClick={onCancelEdit} disabled={busy} className="rounded p-1 text-slate-300 hover:bg-white/10 hover:text-white disabled:opacity-40" title="Cancel">
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              }

              return (
                <tr key={row.id} className="border-t border-white/5 hover:bg-white/5">
                  <td className="px-3 py-2 font-mono">
                    {(() => {
                      // "5304522340 HEATER": part # on top, the words typed after it smaller underneath.
                      const [pn, ...rest] = row.partNo.trim().split(/\s+/);
                      return (
                        <button
                          type="button"
                          onClick={() => onShowUsage(pn)}
                          className="block w-full text-left hover:text-blue-300"
                          title={`${row.partNo} · see every ticket using this part`}
                        >
                          <span className="underline decoration-dotted underline-offset-2">{pn}</span>
                          {rest.length > 0 ? <span className="block font-sans text-[10px] leading-tight text-slate-400">{rest.join(" ")}</span> : null}
                        </button>
                      );
                    })()}
                  </td>
                  <td className="px-3 py-2">
                    {row.storageLocation ? (
                      <span className="inline-flex items-center rounded border border-sky-400/30 bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-200">
                        {row.storageLocation}
                      </span>
                    ) : (
                      <span className="text-slate-500">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {truckStockDescriptionOption(row.description) ? (
                      <OptionChip option={truckStockDescriptionOption(row.description)!} />
                    ) : (
                      row.description || "—"
                    )}
                  </td>
                  <td className="px-3 py-2">{row.manufacturer || "—"}</td>
                  <td className="px-3 py-2 text-right font-semibold">{row.quantity}</td>
                  {showCost ? (
                    <td className="px-3 py-2 text-right tabular-nums" title={row.unitCost != null ? `Value ${money(row.unitCost * row.quantity)}` : "No cost entered"}>
                      {row.unitCost != null ? money(row.unitCost) : <span className="text-slate-600">—</span>}
                    </td>
                  ) : null}
                  {ebayCells}
                  <td className="px-3 py-2 whitespace-nowrap">
                    {row.statusAutoEbay ? (
                      <span
                        className="inline-flex items-center gap-1"
                        title={
                          row.status === "sold"
                            ? "Set automatically: every unit listed on eBay sold. Undo on the eBay page brings it back."
                            : "Set automatically: every unit is listed on eBay. It goes back to IN STOCK when a listing is Ended or Undone."
                        }
                      >
                        <OptionChip option={truckStockStatusOption(row.status)} />
                        <span className="text-[9px] font-semibold uppercase tracking-wide text-violet-300">auto</span>
                      </span>
                    ) : row.status === "in_stock" && row.quantity <= 0 ? (
                      // Display only: the row is still IN STOCK in the database (adding units brings it back), but nothing is on the shelf.
                      <span
                        className="inline-flex items-center rounded-full border border-rose-400/50 bg-rose-500/15 px-2 py-0.5 text-[11px] font-semibold text-rose-200"
                        title="Qty is 0, so nothing is on the shelf (e.g. it sold on eBay). The row stays IN STOCK underneath: add units and it shows IN STOCK again."
                      >
                        OUT OF STOCK
                      </span>
                    ) : (
                      <OptionChip option={truckStockStatusOption(row.status)} />
                    )}
                    {row.status === "ebay" && !(onEbayByRow.get(row.id) ?? 0) ? (
                      <div
                        className="mt-0.5 w-fit whitespace-normal rounded-full border border-amber-400/50 bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-semibold leading-tight text-amber-200"
                        title="Marked EBAY, but it is not on Parts Daily Report eBay → Listings yet, so it stays on the Stock tab. Enter the listing there once it is up (it moves to the eBay tab), or set the Status back to IN STOCK."
                      >
                        not listed yet
                      </div>
                    ) : null}
                    {row.status !== "ebay" && (onEbayByRow.get(row.id) ?? 0) > 0 && (onEbayByRow.get(row.id) ?? 0) < row.quantity ? (
                      <div
                        className="mt-0.5 w-fit whitespace-nowrap rounded-full border border-violet-400/40 bg-violet-500/15 px-1.5 py-0.5 text-[9px] font-semibold leading-tight text-violet-200"
                        title="Some units are listed on eBay, the rest are free. It turns EBAY by itself once every unit is listed."
                      >
                        {onEbayByRow.get(row.id)} of {row.quantity} on eBay
                      </div>
                    ) : null}
                  </td>
                  <td className="px-3 py-2">
                    <OtherBranchesChips elsewhere={elsewhere} />
                  </td>
                  {totalCell}
                  <td className="px-3 py-2 text-slate-300">{row.notes || ""}</td>
                  <td className="px-3 py-2 text-slate-300 whitespace-nowrap">{formatDateAdded(row.createdAt)}</td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {(() => {
                      const days = agingDays(row.createdAt);
                      if (days === null) return <span className="text-slate-500">—</span>;
                      return <span className={agingClass(days)}>{days}d</span>;
                    })()}
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => onShowHistory(row)}
                        className="rounded p-1 text-slate-300 hover:bg-white/10 hover:text-white"
                        title="History — who changed this row, and when"
                      >
                        <History className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onEdit(row)}
                        disabled={anyEditing}
                        className="rounded p-1 text-slate-300 hover:bg-white/10 hover:text-white disabled:opacity-40"
                        title="Edit"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDelete(row)}
                        disabled={anyEditing}
                        className="rounded p-1 text-rose-300 hover:bg-rose-500/15 hover:text-rose-200 disabled:opacity-40"
                        title="Delete"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** One branch's used parts: what went on which ticket. Ticket numbers that are tickets in the app link to them. */
function UsedBranchSection({
  funnel,
  branch,
  rows,
  ticketsInApp,
  onDelete,
  onRevert,
  busy,
}: {
  branch: string;
  rows: TruckStockUsedRow[];
  ticketsInApp: Set<string> | null;
  onDelete: (r: TruckStockUsedRow) => void;
  onRevert: (r: TruckStockUsedRow) => void;
  busy: boolean;
  /** Header funnel for a column (useColumnFunnels). */
  funnel: (col: string) => React.ReactNode;
}) {
  const units = rows.reduce((sum, r) => sum + r.quantity, 0);
  return (
    <div className="rounded-xl border border-white/10 bg-white/5">
      <div className="sticky top-0 z-20 flex items-center justify-between rounded-t-xl px-4 py-2.5 border-b border-white/10 bg-slate-900 shadow-[0_4px_8px_-4px_rgba(0,0,0,0.6)]">
        <h2 className="text-sm font-semibold text-white">{branch}</h2>
        <span className="text-xs text-slate-400">
          {rows.length} used parts · {units} units
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1100px] table-fixed text-xs text-white [overflow-wrap:anywhere]">
          <colgroup>
            <col className="w-[13%]" />
            <col className="w-[13%]" />
            <col className="w-[5%]" />
            <col className="w-[9%]" />
            <col className="w-[11%]" />
            <col className="w-[9%]" />
            <col className="w-[14%]" />
            <col className="" />
            <col className="w-32" />
          </colgroup>
          <thead className="bg-slate-900/60 text-slate-300">
            <tr>
              <th className="px-3 py-2 text-left"><span className="inline-flex items-center gap-1">Part No{funnel("Part No")}</span></th>
              <th className="px-3 py-2 text-left"><span className="inline-flex items-center gap-1">Ticket #{funnel("Ticket #")}</span></th>
              <th className="px-3 py-2 text-center"><span className="inline-flex w-full items-center justify-center gap-1">Qty{funnel("Qty")}</span></th>
              <th className="px-3 py-2 text-left"><span className="inline-flex items-center gap-1">Date Used{funnel("Date Used")}</span></th>
              <th className="px-3 py-2 text-left"><span className="inline-flex items-center gap-1">Tech{funnel("Tech")}</span></th>
              <th className="px-3 py-2 text-left"><span className="inline-flex items-center gap-1">Stored At{funnel("Stored At")}</span></th>
              <th className="px-3 py-2 text-left"><span className="inline-flex items-center gap-1">Description{funnel("Description")}</span></th>
              <th className="px-3 py-2 text-left"><span className="inline-flex items-center gap-1">Notes{funnel("Notes")}</span></th>
              <th className="px-3 py-2 w-32"></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t border-white/5 hover:bg-white/5">
                <td className="px-3 py-2 font-mono">{row.partNo}</td>
                <td className="px-3 py-2 font-mono whitespace-nowrap">
                  {!row.ticketNo ? (
                    <span className="inline-flex items-center rounded-full border border-amber-400/40 bg-amber-500/10 px-2 py-0.5 font-sans text-[10px] font-semibold text-amber-200" title="Used without a ticket — the reason is in Notes">
                      No ticket
                    </span>
                  ) : ticketsInApp?.has(row.ticketNo) ? (
                    <Link to="/ticket/$ticketNo" params={{ ticketNo: row.ticketNo }} target="_blank" rel="noreferrer" className="text-blue-400 hover:text-blue-300 hover:underline">
                      {row.ticketNo}
                    </Link>
                  ) : (
                    <span title={ticketsInApp ? "Not a ticket in the app (from the sheet)" : undefined}>{row.ticketNo}</span>
                  )}
                </td>
                <td className="px-3 py-2 text-center font-semibold">{row.quantity}</td>
                <td className="px-3 py-2 text-slate-300 whitespace-nowrap">{usedDateText(row.usedDate) || "—"}</td>
                <td className="px-3 py-2 text-slate-300">{row.tech || "—"}</td>
                <td className="px-3 py-2">
                  {row.storageLocation ? (
                    <span className="inline-flex items-center rounded border border-sky-400/30 bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-200">{row.storageLocation}</span>
                  ) : (
                    <span className="text-slate-500">—</span>
                  )}
                </td>
                <td className="px-3 py-2">{row.description || "—"}</td>
                <td className="px-3 py-2 text-slate-300">{row.notes}</td>
                <td className="px-3 py-2 text-right">
                  <div className="flex items-center justify-end gap-1">
                  <button
                    type="button"
                    onClick={() => onRevert(row)}
                    disabled={busy}
                    className="rounded border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-40 whitespace-nowrap"
                    title="Not used after all — puts the units back on Truck Stock as IN STOCK"
                  >
                    Revert Used
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(row)}
                    disabled={busy}
                    className="rounded p-1 text-rose-300 hover:bg-rose-500/15 hover:text-rose-200 disabled:opacity-40"
                    title="Remove from the Used list"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** One branch's parts on tickets, waiting to be used: Back to stock if not needed. */
function OnTicketBranchSection({
  funnel,
  branch,
  rows,
  ticketsInApp,
  onBack,
  onDelete,
  busy,
}: {
  branch: string;
  rows: TruckStockOnTicketRow[];
  ticketsInApp: Set<string> | null;
  onBack: (r: TruckStockOnTicketRow) => void;
  onDelete: (r: TruckStockOnTicketRow) => void;
  busy: boolean;
  /** Header funnel for a column (useColumnFunnels). */
  funnel: (col: string) => React.ReactNode;
}) {
  const units = rows.reduce((sum, r) => sum + r.quantity, 0);
  return (
    <div className="rounded-xl border border-indigo-400/25 bg-white/5">
      <div className="sticky top-0 z-20 flex items-center justify-between rounded-t-xl px-4 py-2.5 border-b border-white/10 bg-slate-900 shadow-[0_4px_8px_-4px_rgba(0,0,0,0.6)]">
        <h2 className="text-sm font-semibold text-white">{branch}</h2>
        <span className="text-xs text-slate-400">
          {rows.length} on tickets · {units} units
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1100px] table-fixed text-xs text-white [overflow-wrap:anywhere]">
          <colgroup>
            <col className="w-[13%]" />
            <col className="w-[11%]" />
            <col className="w-[5%]" />
            <col className="w-[9%]" />
            <col className="w-[9%]" />
            <col className="w-[10%]" />
            <col className="w-[8%]" />
            <col className="w-[12%]" />
            <col className="" />
            <col className="w-36" />
          </colgroup>
          <thead className="bg-slate-900/60 text-slate-300">
            <tr>
              <th className="px-3 py-2 text-left"><span className="inline-flex items-center gap-1">Part No{funnel("Part No")}</span></th>
              <th className="px-3 py-2 text-left"><span className="inline-flex items-center gap-1">Ticket #{funnel("Ticket #")}</span></th>
              <th className="px-3 py-2 text-center"><span className="inline-flex w-full items-center justify-center gap-1">Qty{funnel("Qty")}</span></th>
              <th className="px-3 py-2 text-left"><span className="inline-flex items-center gap-1">Request{funnel("Request")}</span></th>
              <th className="px-3 py-2 text-left"><span className="inline-flex items-center gap-1">Date Taken{funnel("Date Taken")}</span></th>
              <th className="px-3 py-2 text-left"><span className="inline-flex items-center gap-1">Tech{funnel("Tech")}</span></th>
              <th className="px-3 py-2 text-left"><span className="inline-flex items-center gap-1">Stored At{funnel("Stored At")}</span></th>
              <th className="px-3 py-2 text-left"><span className="inline-flex items-center gap-1">Description{funnel("Description")}</span></th>
              <th className="px-3 py-2 text-left"><span className="inline-flex items-center gap-1">Notes{funnel("Notes")}</span></th>
              <th className="px-3 py-2 w-36"></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-t border-white/5 hover:bg-white/5">
                <td className="px-3 py-2 font-mono">
                  {row.partNo}
                  {row.notOnTicketParts ? (
                    <div
                      className="mt-0.5 inline-flex items-center rounded-full border border-rose-400/50 bg-rose-500/15 px-2 py-0.5 font-sans text-[10px] font-semibold text-rose-200 whitespace-nowrap"
                      title="Declared on this ticket, but the ticket's Part Transaction doesn't list this part #. It won't move to Used by itself — add the part to the ticket, or use Back to stock."
                    >
                      Not on ticket's parts
                    </div>
                  ) : null}
                </td>
                <td className="px-3 py-2 font-mono whitespace-nowrap">
                  {ticketsInApp?.has(row.ticketNo) ? (
                    <Link to="/ticket/$ticketNo" params={{ ticketNo: row.ticketNo }} target="_blank" rel="noreferrer" className="text-blue-400 hover:text-blue-300 hover:underline">
                      {row.ticketNo}
                    </Link>
                  ) : (
                    <span title={ticketsInApp ? "Not a ticket in the app" : undefined}>{row.ticketNo}</span>
                  )}
                </td>
                <td className="px-3 py-2 text-center font-semibold">{row.quantity}</td>
                <td className="px-3 py-2 whitespace-nowrap">
                  {row.requestStatus === null ? (
                    <span className="text-[11px] text-slate-400" title="Put on the ticket by setting the stock row to TICKET — no approval needed">Set to TICKET</span>
                  ) : row.requestStatus === "pending" ? (
                    <span className="inline-flex items-center rounded-full border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-200" title="Pulled on the ticket — waiting for the Parts Manager to approve or reject">Pending</span>
                  ) : row.requestStatus === "approved" || row.requestStatus === "received" ? (
                    <span className="inline-flex items-center rounded-full border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-200" title={row.requestStatus === "received" ? "Pull approved and received" : "Pull approved"}>{row.requestStatus === "received" ? "Received" : "Approved"}</span>
                  ) : (
                    <span className="text-[11px] text-slate-400">{row.requestStatus || "—"}</span>
                  )}
                </td>
                <td className="px-3 py-2 text-slate-300 whitespace-nowrap">
                  {usedDateText(row.takenDate) || "—"}
                  {row.takenByName ? <div className="text-[10px] text-slate-500">{row.takenByName}</div> : null}
                </td>
                <td className="px-3 py-2 text-slate-300">{row.tech || "—"}</td>
                <td className="px-3 py-2">
                  {row.storageLocation ? (
                    <span className="inline-flex items-center rounded border border-sky-400/30 bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-200">{row.storageLocation}</span>
                  ) : (
                    <span className="text-slate-500">—</span>
                  )}
                </td>
                <td className="px-3 py-2">{row.description || "—"}</td>
                <td className="px-3 py-2 text-slate-300">{row.notes}</td>
                <td className="px-3 py-2">
                  <div className="flex items-center justify-end gap-1">
                    <button
                      type="button"
                      onClick={() => onBack(row)}
                      disabled={busy}
                      className="rounded border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-40 whitespace-nowrap"
                      title="Not needed on the ticket — puts the units back on Truck Stock as IN STOCK"
                    >
                      Back to stock
                    </button>
                    <button
                      type="button"
                      onClick={() => onDelete(row)}
                      disabled={busy}
                      className="rounded p-1 text-rose-300 hover:bg-rose-500/15 hover:text-rose-200 disabled:opacity-40"
                      title="Remove this line (doesn't put it back on stock)"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** What EbayListDialog hands back: the listing to add on Parts Daily Report eBay → Listings. */
type EbayListInput = { partNo: string; account: string; branch: string; price: number; qty: number; listedDate: string };

/** Same as the eBay page's Add Listing: the dollars typed, the cents fixed per branch (Atlanta → $X.97). */
function applyListingCents(price: number, cents: number): number {
  return Number((Math.floor(Math.max(0, price)) + cents / 100).toFixed(2));
}

/**
 * Part # for a listing made from this row: the part # itself (first word —
 * "WB44X48678 HIDDEN BAKE ELEMENT" lists as WB44X48678, which still ties to
 * this row), or the whole Part No when the branch also has a row with just
 * that part #, so the listing ties to this row and not that one.
 */
function ebayListingPartNo(row: TruckStockRow, rows: TruckStockRow[]): string {
  const pn = ebayPartFirst(row.partNo) || row.partNo.trim();
  if (ebayPartKey(pn) === ebayPartKey(row.partNo)) return pn;
  const clash = rows.some((r) => r.id !== row.id && branchMatchKey(r.branch) === branchMatchKey(row.branch) && ebayPartKey(r.partNo) === ebayPartKey(pn));
  return clash ? row.partNo.trim() : pn;
}

/**
 * Status changed to EBAY: list it on Parts Daily Report eBay → Listings with
 * the same details as Add Listing there (account, price with the branch's
 * cents, how many, date), or just mark it EBAY by hand (not listed yet).
 */
function EbayListDialog({
  row,
  free,
  partNo,
  onCancel,
  onMarkOnly,
  onList,
}: {
  row: TruckStockRow;
  free: number;
  partNo: string;
  onCancel: () => void;
  onMarkOnly: () => void;
  onList: (input: EbayListInput) => void;
}) {
  const [accounts, setAccounts] = useState<string[] | null>(null);
  const [cents, setCents] = useState<EbayBranchCent[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [account, setAccount] = useState("");
  const [price, setPrice] = useState("");
  const [qty, setQty] = useState(free);
  const [listedDate, setListedDate] = useState(todayISO());
  useEffect(() => {
    let alive = true;
    Promise.all([getEbayAccounts().catch(() => [] as { name: string }[]), getEbayBranchCents()])
      .then(([acc, c]) => {
        if (!alive) return;
        const names = acc.length > 0 ? acc.map((a) => a.name) : [...EBAY_SALES_ACCOUNTS];
        setAccounts(names);
        setAccount((cur) => cur || names[0] || "");
        setCents(c);
      })
      .catch((err) => {
        if (alive) setLoadError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      alive = false;
    };
  }, []);

  const listedBefore = row.quantity - free;
  const ebayBranch = cents?.find((c) => branchMatchKey(c.branch) === branchMatchKey(row.branch)) ?? null;
  const typed = Number(price);
  const priceOk = price.trim() !== "" && Number.isFinite(typed) && typed > 0;
  const finalPrice = priceOk ? (ebayBranch ? applyListingCents(typed, ebayBranch.cents) : Number(typed.toFixed(2))) : 0;
  const qtyOk = Number.isInteger(qty) && qty >= 1 && qty <= free;
  const loaded = !!accounts && !!cents;
  const canList = loaded && !!ebayBranch && !!account && priceOk && finalPrice > 0 && qtyOk && !!listedDate;
  const money2 = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
  const box = "rounded border bg-slate-900 px-2 py-1.5 text-white focus:outline-none focus:border-blue-500";
  const input = `${box} border-white/15`;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4" onClick={onCancel}>
      <div className="w-full max-w-md rounded-xl border border-white/10 bg-slate-950 text-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <header className="rounded-t-xl border-b border-white/10 bg-white/5 px-5 py-3">
          <h2 className="text-base font-semibold">List it on eBay?</h2>
          <p className="text-xs text-slate-400">
            Adds it to Parts Daily Report eBay → Listings, same as Add Listing there.
          </p>
        </header>
        <form
          className="space-y-3 p-5 text-xs"
          onSubmit={(e) => {
            e.preventDefault();
            if (canList && ebayBranch) onList({ partNo, account, branch: ebayBranch.branch, price: finalPrice, qty, listedDate });
          }}
        >
          <div className="grid grid-cols-2 gap-2 rounded-md border border-white/10 bg-white/5 p-3">
            <div>
              <div className="text-slate-400">Part #</div>
              <div className="font-mono font-semibold">{partNo}</div>
            </div>
            <div>
              <div className="text-slate-400">Branch</div>
              <div className="font-semibold">{ebayBranch?.branch ?? row.branch}</div>
            </div>
            <div className="col-span-2 text-slate-400">
              {row.quantity} on this row{listedBefore > 0 ? `, ${listedBefore} already listed` : ""} · {free} can be listed
            </div>
          </div>

          {loadError ? (
            <p className="rounded-md border border-rose-400/40 bg-rose-500/10 p-2 text-rose-200">Couldn't load the eBay accounts / branches: {loadError}</p>
          ) : !loaded ? (
            <p className="text-slate-400">Loading eBay accounts…</p>
          ) : !ebayBranch ? (
            <p className="rounded-md border border-amber-400/40 bg-amber-500/10 p-2 text-amber-100">
              <span className="mr-1.5 rounded-full border border-slate-400/40 bg-slate-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-300">No eBay</span>
              {row.branch} has no eBay (it isn't on the eBay page's branch list), so it can't be listed. Mark it EBAY only if another branch will list it.
            </p>
          ) : null}

          <label className="flex flex-col gap-1">
            <span className="text-slate-300">eBay account *</span>
            <select value={account} onChange={(e) => setAccount(e.target.value)} disabled={!accounts} className={input}>
              {(accounts ?? []).map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-slate-300">{ebayBranch ? `Price ($, cents auto-set to .${String(ebayBranch.cents).padStart(2, "0")})` : "Price ($)"} *</span>
              <input
                type="number"
                min={0}
                step="0.01"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                // Same as the eBay page: the branch's set cents fill in (45 → 45.97 for a .97 branch).
                onBlur={() => {
                  if (priceOk && ebayBranch) setPrice(applyListingCents(typed, ebayBranch.cents).toFixed(2));
                }}
                placeholder="0"
                autoFocus
                className={input}
              />
              {priceOk && ebayBranch ? (
                <span className="text-slate-400">
                  Saved as <span className="font-semibold text-emerald-300">{money2(finalPrice)}</span> ({ebayBranch.branch} prices end in .{String(ebayBranch.cents).padStart(2, "0")})
                </span>
              ) : !priceOk ? (
                <span className="text-slate-500">Enter the price.</span>
              ) : null}
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-slate-300">How many? *</span>
              <input
                type="number"
                min={1}
                max={free}
                value={Number.isFinite(qty) ? qty : ""}
                onChange={(e) => setQty(e.target.value === "" ? NaN : Math.trunc(Number(e.target.value)))}
                className={`${box} ${qtyOk ? "border-white/15" : "border-rose-500"}`}
              />
              {!qtyOk ? <span className="text-rose-300">Enter 1 to {free}.</span> : null}
            </label>
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-slate-300">Listed date *</span>
            <input type="date" value={listedDate} onChange={(e) => setListedDate(e.target.value)} className={`${input} w-40 [color-scheme:dark]`} />
          </label>

          {qtyOk ? (
            <p className="text-slate-400">
              {qty >= free
                ? "Every unit is listed, so the row turns EBAY by itself and moves to the eBay tab. If the listing is ended, it goes back to IN STOCK."
                : `${free - qty} stay IN STOCK; the row shows ${listedBefore + qty} of ${row.quantity} on eBay.`}
            </p>
          ) : null}

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button type="button" onClick={onCancel} className="rounded border border-white/15 px-3 py-1.5 text-sm text-slate-300 hover:bg-white/10">
              Cancel
            </button>
            <button
              type="button"
              onClick={onMarkOnly}
              title="Saves the row as EBAY without a listing. It shows “not listed yet” until the listing is entered on the eBay page."
              className="rounded border border-violet-400/40 px-3 py-1.5 text-sm text-violet-200 hover:bg-violet-500/15"
            >
              Just mark EBAY
            </button>
            <button type="submit" disabled={!canList} className="rounded bg-blue-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-40">
              {`List ${qtyOk ? qty : ""} on eBay`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/** What StockMoveDialog hands back: how many, and the ticket # / reason (Used) or note (Missing). */
type StockMove = { qty: number; ticketNo: string; reason: string; returnType?: string; ebay?: EbaySale; sale?: { amount: number; orderId: string } };
/**
 * How an eBay Sold line came off Truck Stock (0502): by the order itself, by
 * the eBay listing that sold (that listing took the units — not "row was 0"),
 * or not at all, and why.
 */
type EbayLineKind = "order" | "listing" | "listingNone" | "notFound" | "rowZero";
function ebayLineKind(l: TruckStockStatusLine): EbayLineKind {
  if (l.ebayTookStock) return "order";
  if (l.ebayListingTook !== null) return l.ebayListingTook > 0 ? "listing" : "listingNone";
  if (!l.truckStockId) return "notFound";
  return "rowZero";
}
const EBAY_LINE_TAG: Record<EbayLineKind, { label: string; dot: string; text: string; title: string }> = {
  order: {
    label: "eBay",
    dot: "bg-emerald-500",
    text: "text-slate-200",
    title: "eBay sale — taken off Truck Stock when the order was marked Shipped. To undo, set that order back to Pending / Cancelled on Parts Daily Report eBay — the stock comes back by itself.",
  },
  listing: {
    label: "eBay",
    dot: "bg-emerald-500",
    text: "text-slate-200",
    title: "eBay sale — taken off Truck Stock when its eBay listing turned Sold (Parts Daily Report eBay → Listings). To undo, set the order back to Pending / Cancelled — the stock comes back by itself.",
  },
  listingNone: {
    label: "eBay",
    dot: "bg-amber-500",
    text: "text-slate-200",
    title: "eBay sale — its listing turned Sold but took nothing off Truck Stock (marked Sold only, or no stock at that branch).",
  },
  notFound: {
    label: "NOT ON TRUCK STOCK",
    dot: "bg-rose-500",
    text: "text-rose-300",
    title: "This part # isn't on that branch's Truck Stock, so nothing was taken off. Check the order's part # / branch, or add the part to Truck Stock.",
  },
  rowZero: {
    label: "eBay",
    dot: "bg-amber-500",
    text: "text-slate-200",
    title: "eBay sale — the Truck Stock row was already at 0 when the order was Shipped, so nothing was taken off (it was probably marked sold by hand).",
  },
};

/** The Sold tab's summary counts, used to filter the list ("ebay" = every eBay line). */
type SoldKindFilter = "ebay" | "taken" | "notFound" | "rowZero" | "listingNone" | "independent";
function soldKindOf(l: TruckStockStatusLine): Exclude<SoldKindFilter, "ebay"> {
  if (!l.ebayOrderId) return "independent";
  const k = ebayLineKind(l);
  return k === "order" || k === "listing" ? "taken" : k;
}

/** "Yes, on eBay" on Mark as Sold: the Shipped order to add on Parts Daily Report eBay → Orders. */
type EbaySale = { amount: number; orderId: string; account: string; branch: string; orderDate: string; fromListing: boolean };

/** RETURN types — the same RA list as a part's status on the ticket. */
const RETURN_TYPES = ["RA - Defect", "RA - DMG", "RA - PNN", "RA - Qty Discrepancy"] as const;

/**
 * Status set to USED or MISSING on a stock row: how many of the row's units,
 * then for Used a ticket # — or, with no ticket, a reason (required) — and for
 * Missing an optional note (where it was last seen …).
 */
function StockMoveDialog({ kind, row, listed = 0, onCancel, onConfirm }: { kind: "ticket" | "used" | "missing" | TruckStockStatusLineKind; row: TruckStockRow; listed?: number; onCancel: () => void; onConfirm: (move: StockMove) => void }) {
  const [qty, setQty] = useState(kind === "ticket" || kind === "used" ? Math.min(1, row.quantity) : row.quantity);
  const [ticketNo, setTicketNo] = useState("");
  const [reason, setReason] = useState("");
  if (kind === "sold" || kind === "b2b" || kind === "return") return <StatusQtyForm kind={kind} row={row} listed={listed} onCancel={onCancel} onConfirm={onConfirm} />;
  if (kind === "ticket" || kind === "used")
    return <TicketMoveForm mode={kind} row={row} qty={qty} setQty={setQty} ticketNo={ticketNo} setTicketNo={setTicketNo} note={reason} setNote={setReason} onCancel={onCancel} onConfirm={onConfirm} />;
  // Only Missing gets here now (Used and Ticket use TicketMoveForm, Return its own form).
  const used: boolean = false;
  const qtyOk = Number.isInteger(qty) && qty >= 1 && qty <= row.quantity;
  const reasonNeeded = used && !ticketNo.trim();
  const canSave = qtyOk && (!reasonNeeded || reason.trim().length > 0);
  const left = row.quantity - (qtyOk ? qty : 0);
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4" onClick={onCancel}>
      <div className="w-full max-w-md rounded-xl border border-white/10 bg-slate-950 text-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <header className="rounded-t-xl border-b border-white/10 bg-white/5 px-5 py-3">
          <h2 className="text-base font-semibold">{used ? "Mark as Used" : "Mark as Missing"}</h2>
          <p className="text-xs text-slate-400">
            <span className="font-mono">{row.partNo}</span> at {row.branch} — {row.quantity} on this row.{" "}
            {used ? "They move to the Used tab and come off stock." : "They move to the Missing tab and come off stock until someone marks them Found. The branch's Parts Manager gets a bell."}
          </p>
        </header>
        <form
          className="space-y-3 p-5 text-xs"
          onSubmit={(e) => {
            e.preventDefault();
            if (canSave) onConfirm({ qty, ticketNo: used ? ticketNo.trim() : "", reason: reason.trim() });
          }}
        >
          <label className="flex flex-col gap-1">
            <span className="text-slate-300">How many {used ? "were used" : "are missing"}? *</span>
            <input
              type="number"
              min={1}
              max={row.quantity}
              value={Number.isFinite(qty) ? qty : ""}
              onChange={(e) => setQty(e.target.value === "" ? NaN : Math.trunc(Number(e.target.value)))}
              className="w-28 rounded border border-white/15 bg-slate-900 px-2 py-1.5 text-white focus:outline-none focus:border-blue-500"
              autoFocus
            />
            {!qtyOk ? <span className="text-rose-300">Enter 1 to {row.quantity}.</span> : <span className="text-slate-500">{left} stay{left === 1 ? "s" : ""} on the row.</span>}
          </label>
          {used ? (
            <label className="flex flex-col gap-1">
              <span className="text-slate-300">Ticket # (leave blank if it wasn't for a ticket)</span>
              <input
                value={ticketNo}
                onChange={(e) => setTicketNo(e.target.value)}
                placeholder="e.g. 26000774644DF"
                className="rounded border border-white/15 bg-slate-900 px-2 py-1.5 font-mono text-white focus:outline-none focus:border-blue-500"
              />
            </label>
          ) : null}
          {!used || reasonNeeded ? (
            <label className="flex flex-col gap-1">
              <span className="text-slate-300">{used ? "Reason (no ticket) *" : "Note — where it was last seen, who checked …"}</span>
              <input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={used ? "e.g. branch use, shop unit, warranty swap" : "Optional"}
                maxLength={300}
                className="rounded border border-white/15 bg-slate-900 px-2 py-1.5 text-white focus:outline-none focus:border-blue-500"
              />
              {used && !reason.trim() ? <span className="text-amber-300">Without a ticket #, say what it was used for.</span> : null}
            </label>
          ) : null}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onCancel} className="rounded border border-white/15 px-3 py-1.5 text-sm text-slate-300 hover:bg-white/10">
              Cancel
            </button>
            <button type="submit" disabled={!canSave} className={`rounded px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-40 ${used ? "bg-red-700 hover:bg-red-600" : "bg-orange-600 hover:bg-orange-500"}`}>
              {used ? `Mark ${qtyOk ? qty : ""} Used` : `Mark ${qtyOk ? qty : ""} Missing`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/** Status set to SOLD / B2B / RETURN: how many (they come off the row onto that tab's list), Return's type (required), and a note. */
function StatusQtyForm({ kind, row, listed = 0, onCancel, onConfirm }: { kind: TruckStockStatusLineKind; row: TruckStockRow; listed?: number; onCancel: () => void; onConfirm: (move: StockMove) => void }) {
  const [qty, setQty] = useState(Math.min(1, row.quantity));
  const [type, setType] = useState("");
  const [note, setNote] = useState("");
  // Sold on eBay: adds a Shipped order on Parts Daily Report eBay (amount,
  // order ID, account, date) — that order takes it off stock, so it's never
  // counted twice. Sold another way: just the Sold line.
  const [soldWhere, setSoldWhere] = useState<"" | "ebay" | "other">("");
  const [amount, setAmount] = useState("");
  const [orderId, setOrderId] = useState("");
  const [account, setAccount] = useState("");
  const [orderDate, setOrderDate] = useState(todayISO());
  const [fromListing, setFromListing] = useState(true);
  const [accounts, setAccounts] = useState<string[] | null>(null);
  const [cents, setCents] = useState<EbayBranchCent[] | null>(null);
  const [ebayLoadError, setEbayLoadError] = useState<string | null>(null);
  const isReturn = kind === "return";
  const isSold = kind === "sold";
  useEffect(() => {
    if (!isSold || accounts) return;
    let alive = true;
    Promise.all([getEbayAccounts().catch(() => [] as { name: string }[]), getEbayBranchCents()])
      .then(([acc, c]) => {
        if (!alive) return;
        const names = acc.length > 0 ? acc.map((a) => a.name) : [...EBAY_SALES_ACCOUNTS];
        setAccounts(names);
        setAccount((cur) => cur || names.find((n) => /warehouse_101/i.test(n)) || names[0] || "");
        setCents(c);
      })
      .catch((err) => {
        if (alive) setEbayLoadError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      alive = false;
    };
  }, [isSold, soldWhere, accounts]);
  const ebayLoaded = !!accounts && !!cents;
  const ebayBranch = cents?.find((c) => branchMatchKey(c.branch) === branchMatchKey(row.branch)) ?? null;
  // The branch isn't on the eBay page's branch list: it has no eBay, so only "sold another way".
  const noEbay = !!cents && cents.length > 0 && !ebayBranch;
  useEffect(() => {
    if (noEbay) setSoldWhere((w) => (w === "other" ? w : "other"));
  }, [noEbay]);
  const amountOk = amount.trim() !== "" && Number.isFinite(Number(amount)) && Number(amount) > 0;
  const box = "rounded border bg-slate-900 px-2 py-1.5 text-white focus:outline-none focus:border-blue-500";
  const ebayOk = ebayLoaded && !!ebayBranch && !!account && amountOk && !!orderDate && orderId.trim() !== "";
  const amountFields = (
    <div className="grid grid-cols-2 gap-3">
      <label className="flex flex-col gap-1">
        <span className="text-slate-300">{soldWhere === "ebay" ? "Earnings ($) *" : "Amount ($) *"}</span>
        <input type="number" min={0} step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" className={`${box} ${amount === "" || amountOk ? "border-white/15" : "border-rose-500"}`} />
        {!amountOk ? <span className="text-slate-500">{soldWhere === "ebay" ? "What eBay paid (Earnings)." : "What the buyer paid."}</span> : null}
      </label>
      <label className="flex flex-col gap-1">
        <span className="text-slate-300">{soldWhere === "ebay" ? "Order ID *" : "Order ID"}</span>
        <input value={orderId} onChange={(e) => setOrderId(e.target.value)} placeholder={soldWhere === "ebay" ? "eBay order #" : "Optional"} maxLength={60} className={`${box} border-white/15`} />
        {soldWhere === "ebay" && !orderId.trim() ? <span className="text-slate-500">Needed for eBay: Orders requires it, and it stops the same sale being entered twice.</span> : null}
      </label>
    </div>
  );
  const label = kind === "sold" ? "Sold" : kind === "b2b" ? "B2B" : "Return";
  const qtyOk = Number.isInteger(qty) && qty >= 1 && qty <= row.quantity;
  const canSave = qtyOk && (!isReturn || !!type) && (!isSold || (soldWhere === "other" && amountOk) || (soldWhere === "ebay" && ebayOk));
  const left = row.quantity - (qtyOk ? qty : 0);
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4" onClick={onCancel}>
      <div className="w-full max-w-md rounded-xl border border-white/10 bg-slate-950 text-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <header className="rounded-t-xl border-b border-white/10 bg-white/5 px-5 py-3">
          <h2 className="text-base font-semibold">Mark as {label}</h2>
          <p className="text-xs text-slate-400">
            <span className="font-mono">{row.partNo}</span> at {row.branch} — {row.quantity} on this row. They move to the {label} tab and come off stock.
          </p>
        </header>
        <form
          className="space-y-3 p-5 text-xs"
          onSubmit={(e) => {
            e.preventDefault();
            if (!canSave) return;
            if (isSold && soldWhere === "ebay" && ebayBranch) {
              onConfirm({
                qty,
                ticketNo: "",
                reason: note.trim(),
                ebay: { amount: Number(Number(amount).toFixed(2)), orderId: orderId.trim(), account, branch: ebayBranch.branch, orderDate, fromListing: listed > 0 && fromListing },
              });
              return;
            }
            onConfirm({
              qty,
              ticketNo: "",
              reason: isSold ? ["Not eBay", note.trim()].filter(Boolean).join(" · ") : note.trim(),
              returnType: isReturn ? type : undefined,
              sale: isSold ? { amount: Number(Number(amount).toFixed(2)), orderId: orderId.trim() } : undefined,
            });
          }}
        >
          {isSold && noEbay ? (
            <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-white/15 bg-white/5 p-3 text-slate-200">
              <span className="rounded-full border border-slate-400/40 bg-slate-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-300">No eBay</span>
              {row.branch} has no eBay, so this is an <span className="font-semibold">Independent</span> sale.
            </div>
          ) : isSold ? (
            <div className="space-y-2 rounded-md border border-amber-400/40 bg-amber-500/10 p-3">
              <div className="font-semibold text-amber-200">Was this sold on eBay? *</div>
              <div className="flex flex-wrap gap-2">
                {([["ebay", "Yes, on eBay"], ["other", "No, sold another way"]] as const).map(([v, t]) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setSoldWhere(v)}
                    className={`rounded border px-3 py-1.5 font-semibold ${soldWhere === v ? (v === "ebay" ? "border-amber-400 bg-amber-500/30 text-white" : "border-blue-400 bg-blue-500/30 text-white") : "border-white/15 text-slate-300 hover:bg-white/10"}`}
                  >
                    {t}
                  </button>
                ))}
              </div>
              {soldWhere === "ebay" ? (
                <p className="text-amber-100">
                  Adds it as a <span className="font-semibold">Shipped</span> order on{" "}
                  <Link to="/m/$module/$submodule" params={{ module: "parts", submodule: "part-daily-report-ebay" }} className="font-semibold text-blue-300 underline">
                    Parts Daily Report eBay
                  </Link>{" "}
                  → Orders. That order takes it off Truck Stock and shows on Sold, so it's counted once.
                </p>
              ) : soldWhere === "" ? (
                <p className="text-slate-400">eBay sales come off Truck Stock by themselves once the order is Shipped.</p>
              ) : null}
            </div>
          ) : null}
          <label className="flex flex-col gap-1">
            <span className="text-slate-300">How many? *</span>
            <input
              type="number"
              min={1}
              max={row.quantity}
              value={Number.isFinite(qty) ? qty : ""}
              onChange={(e) => setQty(e.target.value === "" ? NaN : Math.trunc(Number(e.target.value)))}
              autoFocus
              className={`w-28 rounded border bg-slate-900 px-2 py-1.5 text-white focus:outline-none focus:border-blue-500 ${qtyOk ? "border-white/15" : "border-rose-500"}`}
            />
            {Number.isFinite(qty) && qty > row.quantity ? (
              <span className="inline-flex w-fit items-center rounded-full border border-rose-400/60 bg-rose-600 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white">
                Over stock — only {row.quantity} on this row
              </span>
            ) : !qtyOk ? (
              <span className="text-rose-300">Enter 1 to {row.quantity}.</span>
            ) : (
              <span className="text-slate-500">{left} stay{left === 1 ? "s" : ""} on the row.</span>
            )}
          </label>
          {isSold && soldWhere === "other" ? amountFields : null}
          {isSold && soldWhere === "ebay" ? (
            <div className="space-y-3">
              {ebayLoadError ? (
                <p className="rounded-md border border-rose-400/40 bg-rose-500/10 p-2 text-rose-200">Couldn't load the eBay accounts / branches: {ebayLoadError}</p>
              ) : !ebayLoaded ? (
                <p className="text-slate-400">Loading eBay accounts…</p>
              ) : !ebayBranch ? (
                <p className="rounded-md border border-amber-400/40 bg-amber-500/10 p-2 text-amber-100">
                  {row.branch} isn't set up on the eBay page yet (Assignments tab, branch cents), so the order can't be added from here.
                </p>
              ) : null}
              {amountFields}
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1">
                  <span className="text-slate-300">eBay account *</span>
                  <select value={account} onChange={(e) => setAccount(e.target.value)} disabled={!accounts} className={`${box} border-white/15`}>
                    {(accounts ?? []).map((a) => (
                      <option key={a} value={a}>{a}</option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-slate-300">Order date *</span>
                  <input type="date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} className={`${box} border-white/15 [color-scheme:dark]`} />
                </label>
              </div>
              {listed > 0 ? (
                <label className="flex items-start gap-2 rounded-md border border-violet-400/30 bg-violet-500/10 p-2 text-violet-100">
                  <input type="checkbox" checked={fromListing} onChange={(e) => setFromListing(e.target.checked)} className="mt-0.5" />
                  <span>
                    It sold from its eBay listing ({listed} listed). That listing turns Sold. Untick if it was a separate sale; the listing then stays up.
                  </span>
                </label>
              ) : null}
            </div>
          ) : null}
          {isReturn ? (
            <label className="flex flex-col gap-1">
              <span className="text-slate-300">Return type *</span>
              <select
                value={type}
                onChange={(e) => setType(e.target.value)}
                className={`rounded border bg-slate-900 px-2 py-1.5 text-white focus:outline-none focus:border-blue-500 ${type ? "border-white/15" : "border-amber-500/60"}`}
              >
                <option value="">Pick a return type…</option>
                {RETURN_TYPES.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
              {!type ? <span className="text-amber-300">Pick the return type.</span> : null}
            </label>
          ) : null}
          <label className="flex flex-col gap-1">
            <span className="text-slate-300">{isReturn ? "Note / RA #" : kind === "sold" ? (soldWhere === "ebay" ? "Note" : "Note — buyer") : "Note — which B2B account / order #"}</span>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Optional"
              maxLength={300}
              className="rounded border border-white/15 bg-slate-900 px-2 py-1.5 text-white focus:outline-none focus:border-blue-500"
            />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onCancel} className="rounded border border-white/15 px-3 py-1.5 text-sm text-slate-300 hover:bg-white/10">
              Cancel
            </button>
            <button type="submit" disabled={!canSave} className="rounded bg-blue-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-40">
              {isSold && soldWhere === "ebay" ? `Mark ${qtyOk ? qty : ""} Sold on eBay` : `Mark ${qtyOk ? qty : ""} ${label}`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/** Sold / B2B / Return tab: the units set to that status (how many), with Back to stock — and Mark Returned for a Return. */
function StatusLinesBlock({
  funnel, kind, lines, error, filtered, onBack, onReturned, onDelete, busy,
}: {
  kind: TruckStockStatusLineKind;
  lines: TruckStockStatusLine[] | null;
  error: string | null;
  filtered: TruckStockStatusLine[];
  onBack: (l: TruckStockStatusLine) => void;
  onReturned: (l: TruckStockStatusLine) => void;
  onDelete: (l: TruckStockStatusLine) => void;
  busy: boolean;
  /** Header funnel for a column (useColumnFunnels). */
  funnel: (col: string) => React.ReactNode;
}) {
  if (lines === null) {
    return (
      <div className="rounded border border-white/10 bg-white/5 p-6 text-center text-sm text-slate-400">
        {error
          ? isStatusLinesMigrationMissing(error)
            ? "Sold / B2B / Return quantities aren't set up yet: migration 0501 (supabase/migrations/0501_truck_stock_status_lines.sql) needs running in Supabase."
            : `Couldn't load the list: ${error}`
          : "Loading…"}
      </div>
    );
  }
  if (filtered.length === 0) return null;
  const isReturn = kind === "return";
  const isSold = kind === "sold";
  const ebayStatusClass = (st: string) =>
    st === "Shipped" ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-200"
      : st === "Returned" || st === "Refunded" ? "border-amber-400/50 bg-amber-500/15 text-amber-200"
        : st === "Cancelled" ? "border-rose-400/50 bg-rose-500/15 text-rose-200"
          : "border-white/20 bg-white/5 text-slate-300";
  const stamp = (iso: string | null) => (iso ? new Date(iso).toLocaleString([], { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "");
  return (
    <div className="rounded-xl border border-white/10 bg-white/5">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1000px] table-fixed text-xs text-white [overflow-wrap:anywhere]">
          <colgroup>
            <col className="w-[11%]" />
            <col className="w-[13%]" />
            <col className="w-[5%]" />
            {isReturn ? <col className="w-[11%]" /> : null}
            <col className="w-[12%]" />
            <col className="w-[8%]" />
            {isSold ? <col className="w-[8%]" /> : null}
            {isSold ? <col className="w-[6%]" /> : null}
            {isSold ? <col className="w-[8%]" /> : null}
            <col />
            <col className="w-[13%]" />
            <col className="w-44" />
          </colgroup>
          <thead className="bg-slate-900/60 text-slate-300">
            <tr>
              <th className="px-3 py-2 text-left"><span className="inline-flex items-center gap-1">Branch{funnel("Branch")}</span></th>
              <th className="px-3 py-2 text-left"><span className="inline-flex items-center gap-1">Part No{funnel("Part No")}</span></th>
              <th className="px-3 py-2 text-center"><span className="inline-flex w-full items-center justify-center gap-1">Qty{funnel("Qty")}</span></th>
              {isReturn ? <th className="px-3 py-2 text-left"><span className="inline-flex items-center gap-1">Return Type{funnel("Return Type")}</span></th> : null}
              <th className="px-3 py-2 text-left"><span className="inline-flex items-center gap-1">Description{funnel("Description")}</span></th>
              <th className="px-3 py-2 text-left"><span className="inline-flex items-center gap-1">Stored At{funnel("Stored At")}</span></th>
              {isSold ? <th className="px-3 py-2 text-left"><span className="inline-flex items-center gap-1">eBay Status{funnel("eBay Status")}</span></th> : null}
              {isSold ? <th className="px-3 py-2 text-right" title="The eBay order's Earnings on Parts Daily Report eBay">Earnings</th> : null}
              {isSold ? <th className="px-3 py-2 text-left" title="The eBay order's Order Date on Parts Daily Report eBay → Orders"><span className="inline-flex items-center gap-1">Order Date{funnel("Order Date")}</span></th> : null}
              <th className="px-3 py-2 text-left"><span className="inline-flex items-center gap-1">Note{funnel("Note")}</span></th>
              <th className="px-3 py-2 text-left"><span className="inline-flex items-center gap-1">Added{funnel("Added")}{funnel("Added By")}</span></th>
              <th className="px-3 py-2 text-right"><span className="inline-flex w-full items-center justify-end gap-1">Type{funnel("Type")}</span></th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((l) => (
              <tr key={l.id} className={`border-t border-white/5 hover:bg-white/5 ${l.closedAt ? "opacity-70" : ""}`}>
                <td className="px-3 py-2">{l.branch}</td>
                <td className="px-3 py-2 font-mono">{l.partNo}</td>
                <td
                  className="px-3 py-2 text-center font-semibold tabular-nums"
                  title={l.ebayOrderId ? `${l.quantity} of the eBay order's ${l.ebayOrderQty ?? l.quantity}` : undefined}
                >
                  {l.ebayOrderId ? `${l.quantity}/${l.ebayOrderQty ?? l.quantity}` : l.quantity}
                </td>
                {isReturn ? (
                  <td className="px-3 py-2">
                    <span className="inline-flex items-center rounded-full border border-white/30 bg-neutral-800 px-2 py-0.5 text-[10px] font-semibold text-white whitespace-nowrap">{l.returnType || "—"}</span>
                  </td>
                ) : null}
                <td className="px-3 py-2">{l.description || "—"}</td>
                <td className="px-3 py-2">
                  {l.storageLocation ? (
                    <span className="inline-flex items-center rounded border border-sky-400/30 bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-200">{l.storageLocation}</span>
                  ) : (
                    <span className="text-slate-500">—</span>
                  )}
                </td>
                {isSold ? (
                  <td className="px-3 py-2">
                    {l.ebayOrderId ? (
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap ${ebayStatusClass(l.ebayStatus)}`}
                        title="The order's status right now on Parts Daily Report eBay"
                      >
                        {l.ebayStatus || "Not found"}
                      </span>
                    ) : (
                      <span className="text-slate-500" title="Marked SOLD by hand, not from an eBay order">—</span>
                    )}
                  </td>
                ) : null}
                {isSold ? (
                  <>
                    <td
                      className="px-3 py-2 text-right tabular-nums text-slate-200"
                      title={l.ebayEarnings !== null ? "The eBay order's Earnings" : l.saleAmount !== null ? "Sold another way: the Amount typed on Mark as Sold" : undefined}
                    >
                      {l.ebayEarnings !== null ? money(l.ebayEarnings) : l.saleAmount !== null ? money(l.saleAmount) : <span className="text-slate-600">—</span>}
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap text-slate-200">
                      {l.ebayOrderDate ? (
                        l.ebayOrderDate
                      ) : (
                        <span className="text-slate-600" title={l.ebayOrderId ? "The eBay order has no date" : "Marked SOLD by hand, not from an eBay order (see Added)"}>—</span>
                      )}
                    </td>
                  </>
                ) : null}
                <td className="px-3 py-2 text-slate-300">
                  {l.orderRef ? <div className="font-semibold text-slate-200">Order {l.orderRef}</div> : null}
                  {l.notes}
                </td>
                <td className="px-3 py-2 text-slate-300">
                  {stamp(l.createdAt)}
                  <div className="text-[10px] text-slate-500">{l.createdByName || "—"}</div>
                </td>
                <td className="px-3 py-2">
                  <div className="flex items-center justify-end gap-1">
                    {l.ebayOrderId ? (
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border border-white/15 px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap ${EBAY_LINE_TAG[ebayLineKind(l)].text}`}
                        title={EBAY_LINE_TAG[ebayLineKind(l)].title}
                      >
                        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${EBAY_LINE_TAG[ebayLineKind(l)].dot}`} />
                        {EBAY_LINE_TAG[ebayLineKind(l)].label}
                      </span>
                    ) : l.closedAt ? (
                      <span className="text-[11px] text-emerald-300" title={stamp(l.closedAt)}>
                        Returned{l.closedByName ? ` by ${l.closedByName}` : ""}
                        <div className="text-[10px] text-slate-500">{stamp(l.closedAt)}</div>
                      </span>
                    ) : (
                      <>
                        {isSold ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap text-slate-200" title="Independent sale — sold another way, not an eBay order">
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-sky-500" />
                            Independent
                          </span>
                        ) : null}
                        {isReturn ? (
                          <button
                            type="button"
                            onClick={() => onReturned(l)}
                            disabled={busy}
                            className="rounded border border-sky-400/40 bg-sky-500/15 px-2 py-0.5 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-40 whitespace-nowrap"
                            title="Sent back to the vendor — kept here as a record"
                          >
                            Mark Returned
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => onBack(l)}
                          disabled={busy || !!l.ebayOrderId}
                          className="rounded border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-40 whitespace-nowrap"
                          title={l.ebayOrderId ? "Comes from an eBay order — change the order on Parts Daily Report eBAY instead (Cancelled / Returned / Delete gives back exactly what it took)" : "Mistake — puts the units back on Truck Stock as IN STOCK"}
                        >
                          Back to stock
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => onDelete(l)}
                      disabled={busy || !!l.ebayOrderId}
                      className="rounded p-1 text-rose-300 hover:bg-rose-500/15 hover:text-rose-200 disabled:opacity-40"
                      title={l.ebayOrderId ? "Comes from an eBay order — change the order instead" : "Remove this line (doesn't put it back on stock)"}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Status set to TICKET: the ticket # (required) and how many go on it; they come off the row onto the On Ticket tab. */
function TicketMoveForm({
  mode, row, qty, setQty, ticketNo, setTicketNo, note, setNote, onCancel, onConfirm,
}: {
  /** ticket = Put on a ticket (On Ticket tab); used = Mark as Used (Used tab). Both need a ticket # that's in the app. */
  mode: "ticket" | "used";
  row: TruckStockRow;
  qty: number;
  setQty: (n: number) => void;
  ticketNo: string;
  setTicketNo: (s: string) => void;
  note: string;
  setNote: (s: string) => void;
  onCancel: () => void;
  onConfirm: (move: StockMove) => void;
}) {
  const qtyOk = Number.isInteger(qty) && qty >= 1 && qty <= row.quantity;
  // Looks the ticket up as they type (short pause): not in the app → can't save; no such part on it → warning.
  const [lookup, setLookup] = useState<{ no: string; state: "checking" | "missing" | "noPart" | "ok" | "error" } | null>(null);
  useEffect(() => {
    const no = ticketNo.trim();
    if (!no) {
      setLookup(null);
      return;
    }
    let alive = true;
    setLookup({ no, state: "checking" });
    const timer = setTimeout(() => {
      checkTicketForOnTicket(no, row.partNo)
        .then((c) => alive && setLookup({ no, state: !c.exists ? "missing" : c.hasPart ? "ok" : "noPart" }))
        .catch(() => alive && setLookup({ no, state: "error" }));
    }, 400);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [ticketNo, row.partNo]);
  const ticketState = lookup && lookup.no === ticketNo.trim() ? lookup.state : null;
  // Used only: "No ticket" (sold before it was checked, damaged, used in the shop …) — no ticket #, a reason instead.
  const [noTicket, setNoTicket] = useState(false);
  const skipTicket = mode === "used" && noTicket;
  const canSave = skipTicket
    ? qtyOk && note.trim().length > 0
    : qtyOk && ticketNo.trim().length > 0 && (ticketState === "ok" || ticketState === "noPart" || ticketState === "error");
  const left = row.quantity - (qtyOk ? qty : 0);
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4" onClick={onCancel}>
      <div className="w-full max-w-md rounded-xl border border-white/10 bg-slate-950 text-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <header className="rounded-t-xl border-b border-white/10 bg-white/5 px-5 py-3">
          <h2 className="text-base font-semibold">{mode === "used" ? "Mark as Used" : "Put on a ticket"}</h2>
          <p className="text-xs text-slate-400">
            <span className="font-mono">{row.partNo}</span> at {row.branch} — {row.quantity} on this row.{" "}
            {mode === "used"
              ? skipTicket
                ? "They move to the Used tab with your reason and come off stock."
                : "They move to the Used tab with the ticket # and come off stock."
              : "They move to the On Ticket tab and come off stock. When the part is marked Used on that ticket, it moves to Used by itself."}
          </p>
        </header>
        <form
          className="space-y-3 p-5 text-xs"
          onSubmit={(e) => {
            e.preventDefault();
            if (canSave) onConfirm({ qty, ticketNo: skipTicket ? "" : ticketNo.trim(), reason: note.trim() });
          }}
        >
          {mode === "used" ? (
            <div className="flex flex-col gap-1">
              <span className="text-slate-300">Was it used on a ticket? *</span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setNoTicket(false)}
                  className={`flex-1 rounded border px-2 py-1.5 font-semibold ${!noTicket ? "border-blue-400 bg-blue-500/20 text-blue-100" : "border-white/15 text-slate-300 hover:bg-white/10"}`}
                >
                  Yes, on a ticket
                </button>
                <button
                  type="button"
                  onClick={() => setNoTicket(true)}
                  className={`flex-1 rounded border px-2 py-1.5 font-semibold ${noTicket ? "border-amber-400 bg-amber-500/20 text-amber-100" : "border-white/15 text-slate-300 hover:bg-white/10"}`}
                >
                  No ticket
                </button>
              </div>
            </div>
          ) : null}
          {skipTicket ? null : (
          <label className="flex flex-col gap-1">
            <span className="text-slate-300">Ticket # *</span>
            <input
              value={ticketNo}
              onChange={(e) => setTicketNo(e.target.value)}
              placeholder="e.g. 26000774644DF"
              className={`rounded border bg-slate-900 px-2 py-1.5 font-mono text-white focus:outline-none focus:border-blue-500 ${!ticketNo.trim() ? "border-amber-500/60" : ticketState === "missing" ? "border-rose-500" : "border-white/15"}`}
              autoFocus
            />
            {!ticketNo.trim() ? (
              <span className="text-amber-300">Enter the ticket this part is for.</span>
            ) : ticketState === "checking" || ticketState === null ? (
              <span className="text-slate-500">Checking the ticket…</span>
            ) : ticketState === "missing" ? (
              <span className="inline-flex w-fit items-center rounded-full border border-rose-400/60 bg-rose-600 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white">Ticket not found</span>
            ) : ticketState === "noPart" ? (
              <span className="text-amber-300">Ticket found, but its Part Transaction doesn't have {row.partNo.trim()}.{mode === "ticket" ? " It won't move to Used by itself and will be flagged." : ""}</span>
            ) : ticketState === "error" ? (
              <span className="text-amber-300">Couldn't check the ticket right now.</span>
            ) : (
              <span className="text-emerald-300">Ticket found, and it has this part.</span>
            )}
          </label>
          )}
          <label className="flex flex-col gap-1">
            <span className="text-slate-300">How many? *</span>
            <input
              type="number"
              min={1}
              max={row.quantity}
              value={Number.isFinite(qty) ? qty : ""}
              onChange={(e) => setQty(e.target.value === "" ? NaN : Math.trunc(Number(e.target.value)))}
              className={`w-28 rounded border bg-slate-900 px-2 py-1.5 text-white focus:outline-none focus:border-blue-500 ${qtyOk ? "border-white/15" : "border-rose-500"}`}
            />
            {Number.isFinite(qty) && qty > row.quantity ? (
              <span className="inline-flex w-fit items-center rounded-full border border-rose-400/60 bg-rose-600 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white" title={`This row has only ${row.quantity}`}>
                Over stock — only {row.quantity} on this row
              </span>
            ) : !qtyOk ? (
              <span className="text-rose-300">Enter 1 to {row.quantity}.</span>
            ) : (
              <span className="text-slate-500">{left} stay{left === 1 ? "s" : ""} on the row.</span>
            )}
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-slate-300">{skipTicket ? "Reason *" : "Note"}</span>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={skipTicket ? "e.g. sold before it was checked, damaged, used in the shop" : "Optional"}
              maxLength={300}
              className={`rounded border bg-slate-900 px-2 py-1.5 text-white focus:outline-none focus:border-blue-500 ${skipTicket && !note.trim() ? "border-amber-500/60" : "border-white/15"}`}
            />
            {skipTicket && !note.trim() ? <span className="text-amber-300">Say why there's no ticket.</span> : null}
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onCancel} className="rounded border border-white/15 px-3 py-1.5 text-sm text-slate-300 hover:bg-white/10">
              Cancel
            </button>
            <button type="submit" disabled={!canSave} className={`rounded px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-40 ${mode === "used" ? "bg-red-700 hover:bg-red-600" : "bg-indigo-600 hover:bg-indigo-500"}`}>
              {mode === "used" ? `Mark ${qtyOk ? qty : ""} Used` : `Put ${qtyOk ? qty : ""} on ticket`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/** Truck Stock's Missing list (migration 0478): what's still missing, and what was found (kept as a record). */
function MissingList({ funnel, rows, onFound, onDelete, busy }: { funnel: (col: string) => React.ReactNode; rows: TruckStockMissingRow[]; onFound: (m: TruckStockMissingRow) => void; onDelete: (m: TruckStockMissingRow) => void; busy: boolean }) {
  const stamp = (iso: string | null) => (iso ? new Date(iso).toLocaleString([], { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "");
  return (
    <div className="rounded-xl border border-orange-400/25 bg-white/5">
      <div className="overflow-x-auto">
        <table className="w-full text-xs text-white">
          <thead className="bg-slate-900/60 text-slate-300">
            <tr>
              <th className="px-3 py-2 text-left"><span className="inline-flex items-center gap-1">Branch{funnel("Branch")}</span></th>
              <th className="px-3 py-2 text-left"><span className="inline-flex items-center gap-1">Part No{funnel("Part No")}</span></th>
              <th className="px-3 py-2 text-center"><span className="inline-flex w-full items-center justify-center gap-1">Qty{funnel("Qty")}</span></th>
              <th className="px-3 py-2 text-left"><span className="inline-flex items-center gap-1">Description{funnel("Description")}</span></th>
              <th className="px-3 py-2 text-left"><span className="inline-flex items-center gap-1">Stored At{funnel("Stored At")}</span></th>
              <th className="px-3 py-2 text-left"><span className="inline-flex items-center gap-1">Note{funnel("Note")}</span></th>
              <th className="px-3 py-2 text-left"><span className="inline-flex items-center gap-1">Reported{funnel("Reported")}</span></th>
              <th className="px-3 py-2 text-left"><span className="inline-flex items-center gap-1">Status{funnel("Status")}</span></th>
              <th className="px-3 py-2 w-28"></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.id} className={`border-t border-white/5 hover:bg-white/5 ${m.foundAt ? "opacity-70" : ""}`}>
                <td className="px-3 py-2 whitespace-nowrap">{m.branch}</td>
                <td className="px-3 py-2 font-mono">{m.partNo}</td>
                <td className="px-3 py-2 text-center font-semibold">{m.quantity}</td>
                <td className="px-3 py-2">{m.description || "—"}</td>
                <td className="px-3 py-2">
                  {m.storageLocation ? (
                    <span className="inline-flex items-center rounded border border-sky-400/30 bg-sky-500/10 px-2 py-0.5 text-[11px] font-medium text-sky-200">{m.storageLocation}</span>
                  ) : (
                    <span className="text-slate-500">—</span>
                  )}
                </td>
                <td className="px-3 py-2 text-slate-300">{m.notes || ""}</td>
                <td className="px-3 py-2 whitespace-nowrap text-slate-300">
                  {stamp(m.reportedAt)}
                  <div className="text-[10px] text-slate-500">{m.source === "import" ? "from Import" : m.reportedByName || "—"}</div>
                </td>
                <td className="px-3 py-2 whitespace-nowrap">
                  {m.foundAt ? (
                    <span className="text-emerald-300" title={`Back on stock ${stamp(m.foundAt)}`}>
                      Found{m.foundByName ? ` by ${m.foundByName}` : ""}
                      <div className="text-[10px] text-slate-500">{stamp(m.foundAt)}</div>
                    </span>
                  ) : (
                    <span className="inline-flex items-center rounded-full border border-orange-400/50 bg-orange-600 px-2 py-0.5 text-[10px] font-semibold text-white">MISSING</span>
                  )}
                </td>
                <td className="px-3 py-2">
                  <div className="flex items-center justify-end gap-1">
                    {!m.foundAt ? (
                      <button
                        type="button"
                        onClick={() => onFound(m)}
                        disabled={busy}
                        className="rounded border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-40"
                        title="Found it — puts the units back on Truck Stock as IN STOCK"
                      >
                        Found
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => onDelete(m)}
                      disabled={busy}
                      className="rounded p-1 text-rose-300 hover:bg-rose-500/15 hover:text-rose-200 disabled:opacity-40"
                      title="Remove this entry (doesn't change stock)"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function DraftEditor({
  showCost,
  draft,
  setDraft,
  onSave,
  onCancel,
  branchOptions,
  busy,
}: {
  draft: TruckStockRow;
  setDraft: (d: TruckStockRow | null) => void;
  onSave: () => void;
  onCancel: () => void;
  branchOptions: string[];
  busy: boolean;
  showCost: boolean;
}) {
  const isEdit = !!draft.id;
  return (
    <div className="rounded-xl border border-blue-400/30 bg-blue-500/10 p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-blue-100">
          {isEdit ? "Edit truck stock row" : "Add truck stock row"}
        </h3>
        <button
          type="button"
          onClick={onCancel}
          className="rounded p-1 text-slate-300 hover:bg-white/10 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-6 gap-3 text-xs">
        <label className="md:col-span-2 flex flex-col gap-1">
          <span className="text-slate-300">Branch *</span>
          <select
            value={draft.branch}
            onChange={(e) => setDraft({ ...draft, branch: e.target.value })}
            className="rounded border border-white/15 bg-slate-950 px-2 py-1.5 text-white focus:outline-none focus:border-blue-500"
          >
            <option value="">Select branch</option>
            {branchOptions.map((b) => (
              <option key={b} value={b}>{b}</option>
            ))}
          </select>
        </label>
        <label className="md:col-span-2 flex flex-col gap-1">
          <span className="text-slate-300">Part No *</span>
          <input
            value={draft.partNo}
            onChange={(e) => setDraft({ ...draft, partNo: e.target.value })}
            placeholder="WH16X27179"
            className="rounded border border-white/15 bg-slate-950 px-2 py-1.5 font-mono text-white focus:outline-none focus:border-blue-500"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-slate-300">Quantity</span>
          <input
            type="number"
            min={0}
            value={draft.quantity}
            onChange={(e) => setDraft({ ...draft, quantity: Number(e.target.value) || 0 })}
            className="rounded border border-white/15 bg-slate-950 px-2 py-1.5 text-white focus:outline-none focus:border-blue-500"
          />
        </label>
        {showCost ? (
          <label className="flex flex-col gap-1">
            <span className="text-slate-300">Cost per unit ($)</span>
            <input
              type="number"
              min={0}
              step="0.01"
              value={draft.unitCost ?? ""}
              onChange={(e) => setDraft({ ...draft, unitCost: e.target.value === "" ? null : Math.max(0, Number(e.target.value)) })}
              placeholder="Optional"
              className="rounded border border-white/15 bg-slate-950 px-2 py-1.5 text-white focus:outline-none focus:border-blue-500"
            />
          </label>
        ) : null}
        <label className="flex flex-col gap-1">
          <span className="text-slate-300">Status</span>
          <StatusSelect
            value={draft.status}
            onChange={(v) => setDraft({ ...draft, status: v })}
            className="rounded border border-white/15 bg-slate-950 px-2 py-1.5 text-white focus:outline-none focus:border-blue-500"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-slate-300">Stored At</span>
          <input
            value={draft.storageLocation}
            onChange={(e) => setDraft({ ...draft, storageLocation: e.target.value })}
            placeholder="Shelf A-1, Box 2, TS-3, …"
            className="rounded border border-white/15 bg-slate-950 px-2 py-1.5 text-white focus:outline-none focus:border-blue-500"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-slate-300">Brand</span>
          <BrandSelect
            value={draft.manufacturer}
            onChange={(v) => setDraft({ ...draft, manufacturer: v })}
            className="rounded border border-white/15 bg-slate-950 px-2 py-1.5 text-white focus:outline-none focus:border-blue-500"
          />
        </label>
        <label className="md:col-span-3 flex flex-col gap-1">
          <span className="text-slate-300">Description</span>
          <DescriptionSelect
            value={draft.description}
            onChange={(v) => setDraft({ ...draft, description: v })}
            className="rounded border border-white/15 bg-slate-950 px-2 py-1.5 text-white focus:outline-none focus:border-blue-500"
          />
        </label>
        <label className="md:col-span-3 flex flex-col gap-1">
          <span className="text-slate-300">Notes</span>
          <input
            value={draft.notes}
            onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
            placeholder="Bin location, condition, …"
            className="rounded border border-white/15 bg-slate-950 px-2 py-1.5 text-white focus:outline-none focus:border-blue-500"
          />
        </label>
      </div>
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="rounded border border-white/15 px-3 py-1.5 text-xs text-slate-200 hover:bg-white/10"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={onSave}
          disabled={busy}
          className="inline-flex items-center gap-1 rounded bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
        >
          <Save className="h-3.5 w-3.5" /> {busy ? "Saving…" : "Save"}
        </button>
      </div>
    </div>
  );
}

/**
 * "Request Transfer" fill-up form — send `quantity` of an existing
 * in-stock part from one branch to another. Part No drives everything
 * else: picking one narrows From Branch to only branches that actually
 * have it in stock right now (with quantity shown), and Quantity is
 * capped at whatever's available there.
 */
function TransferRequestModal({
  rows,
  branchOptions,
  busy,
  onSubmit,
  onClose,
}: {
  rows: TruckStockRow[];
  branchOptions: string[];
  busy: boolean;
  onSubmit: (input: { partNo: string; fromBranch: string; toBranch: string; quantity: number; notes: string }) => void;
  onClose: () => void;
}) {
  const [partNo, setPartNo] = useState("");
  const [fromBranch, setFromBranch] = useState("");
  const [toBranch, setToBranch] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState("");

  const partNoOptions = useMemo(
    () => Array.from(new Set(rows.map((r) => r.partNo).filter(Boolean))).sort((a, b) => a.localeCompare(b)),
    [rows],
  );

  // Every branch that currently has this exact part in stock, with how
  // much — the only valid sources for this transfer.
  const sourceOptions = useMemo(() => {
    const needle = partNo.trim().toLowerCase();
    if (!needle) return [] as { branch: string; qty: number }[];
    return rows
      .filter((r) => r.partNo.toLowerCase() === needle && r.quantity > 0)
      .map((r) => ({ branch: r.branch, qty: r.quantity }))
      .sort((a, b) => a.branch.localeCompare(b.branch));
  }, [rows, partNo]);

  const available = sourceOptions.find((s) => s.branch === fromBranch)?.qty ?? 0;
  const destinationOptions = branchOptions.filter((b) => b !== fromBranch);
  const canSubmit = Boolean(partNo.trim() && fromBranch && toBranch && toBranch !== fromBranch && quantity >= 1 && quantity <= available);

  const handleSubmit = () => {
    if (!canSubmit) return;
    onSubmit({ partNo: partNo.trim(), fromBranch, toBranch, quantity, notes });
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div className="w-full max-w-lg rounded-xl border border-white/10 bg-slate-950 text-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <header className="flex items-center justify-between gap-4 rounded-t-xl bg-white/5 px-5 py-3 border-b border-white/10">
          <div>
            <h2 className="text-base font-semibold flex items-center gap-2"><ArrowRightLeft className="h-4 w-4 text-sky-300" /> Request Branch Transfer</h2>
            <p className="text-xs text-slate-400">Sends part(s) from one branch's Truck Stock to another — needs the destination branch's Parts Manager to approve.</p>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 text-slate-300 hover:bg-white/10 hover:text-white" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="p-5 space-y-3 text-xs">
          <label className="flex flex-col gap-1">
            <span className="text-slate-300">Part No *</span>
            <input
              list="truck-stock-transfer-part-options"
              value={partNo}
              onChange={(e) => { setPartNo(e.target.value); setFromBranch(""); }}
              placeholder="WH16X27179"
              className="rounded border border-white/15 bg-slate-900 px-2 py-1.5 font-mono text-white focus:outline-none focus:border-sky-500"
            />
            <datalist id="truck-stock-transfer-part-options">
              {partNoOptions.map((p) => <option key={p} value={p} />)}
            </datalist>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-slate-300">From Branch *</span>
            <select
              value={fromBranch}
              onChange={(e) => { setFromBranch(e.target.value); setQuantity(1); }}
              disabled={sourceOptions.length === 0}
              className="rounded border border-white/15 bg-slate-900 px-2 py-1.5 text-white focus:outline-none focus:border-sky-500 disabled:opacity-40"
            >
              <option value="">{partNo.trim() ? (sourceOptions.length === 0 ? "No branch has this part in stock" : "Select a branch") : "Enter a Part No first"}</option>
              {sourceOptions.map((s) => (
                <option key={s.branch} value={s.branch}>{s.branch} — {s.qty} available</option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1">
              <span className="text-slate-300">Quantity *{fromBranch ? ` (max ${available})` : ""}</span>
              <input
                type="number"
                min={1}
                max={available || undefined}
                value={quantity}
                onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
                disabled={!fromBranch}
                className="rounded border border-white/15 bg-slate-900 px-2 py-1.5 text-white focus:outline-none focus:border-sky-500 disabled:opacity-40"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-slate-300">To Branch *</span>
              <select
                value={toBranch}
                onChange={(e) => setToBranch(e.target.value)}
                disabled={!fromBranch}
                className="rounded border border-white/15 bg-slate-900 px-2 py-1.5 text-white focus:outline-none focus:border-sky-500 disabled:opacity-40"
              >
                <option value="">Select branch</option>
                {destinationOptions.map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
            </label>
          </div>

          <label className="flex flex-col gap-1">
            <span className="text-slate-300">Notes</span>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              placeholder="Why this branch needs it, urgency, etc. (optional)"
              className="rounded border border-white/15 bg-slate-900 px-2 py-1.5 text-white focus:outline-none focus:border-sky-500 resize-none"
            />
          </label>

          {fromBranch && quantity > available ? (
            <p className="text-rose-300">Only {available} available at {fromBranch}.</p>
          ) : null}
        </div>

        <div className="flex justify-end gap-2 border-t border-white/10 px-5 py-3">
          <button type="button" onClick={onClose} className="rounded border border-white/15 px-3 py-1.5 text-xs text-slate-200 hover:bg-white/10">
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={!canSubmit || busy}
            className="inline-flex items-center gap-1 rounded bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-40"
          >
            <ArrowRightLeft className="h-3.5 w-3.5" /> {busy ? "Submitting…" : "Submit Request"}
          </button>
        </div>
      </div>
    </div>
  );
}

const PART_STATUS_BADGE: Record<string, string> = {
  Claimed: "bg-emerald-500/15 text-emerald-200 border-emerald-400/30",
  "PO Made": "bg-sky-500/15 text-sky-200 border-sky-400/30",
  Cancelled: "bg-rose-500/15 text-rose-200 border-rose-400/30",
};

function PartUsageModal({ partNo, onClose }: { partNo: string; onClose: () => void }) {
  const [rows, setRows] = useState<PartUsageRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await getPartTransactionsByPartNo(partNo);
        if (alive) setRows(data);
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [partNo]);

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div
        className="w-full max-w-3xl rounded-xl border border-white/10 bg-slate-950 text-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-center justify-between gap-4 rounded-t-xl bg-white/5 px-5 py-3 border-b border-white/10">
          <div>
            <h2 className="text-base font-semibold font-mono">{partNo}</h2>
            <p className="text-xs text-slate-400">Every ticket where this part number was actually pulled from Truck Stock (approved requests only)</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-300 hover:bg-white/10 hover:text-white"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="max-h-[65vh] overflow-y-auto">
          {loading ? (
            <div className="px-5 py-8 text-center text-sm text-slate-400">Looking up part usage…</div>
          ) : error ? (
            <div className="px-5 py-4 text-sm text-rose-300">{error}</div>
          ) : rows.length === 0 ? (
            <div className="px-5 py-8 text-center text-sm text-slate-400">This part hasn't been pulled from Truck Stock on any ticket yet.</div>
          ) : (
            <table className="w-full text-xs">
              <thead className="bg-slate-900/60 text-slate-300 sticky top-0">
                <tr>
                  <th className="px-3 py-2 text-left font-semibold">Ticket</th>
                  <th className="px-3 py-2 text-left font-semibold">Status</th>
                  <th className="px-3 py-2 text-left font-semibold">Source / PO No</th>
                  <th className="px-3 py-2 text-right font-semibold">Qty</th>
                  <th className="px-3 py-2 text-left font-semibold">Responsible</th>
                  <th className="px-3 py-2 text-left font-semibold">Added</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const pulledFromTruckStock = r.partDist.startsWith("In-House (");
                  return (
                    <tr key={r.id} className="border-t border-white/5 hover:bg-white/5">
                      <td className="px-3 py-2 font-mono">
                        {r.ticketNo ? (
                          <Link to="/ticket/$ticketNo" params={{ ticketNo: r.ticketNo }} className="text-blue-400 hover:text-blue-300 hover:underline">
                            {r.ticketNo}
                          </Link>
                        ) : (
                          <span className="text-slate-500">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${PART_STATUS_BADGE[r.status] || "bg-slate-500/15 text-slate-300 border-slate-400/30"}`}>
                          {r.status || "—"}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-slate-300">
                        {pulledFromTruckStock ? (
                          <span className="text-emerald-300">{r.partDist}</span>
                        ) : (
                          r.partDist || r.poNo || "—"
                        )}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold">{r.quantity || "—"}</td>
                      <td className="px-3 py-2 text-slate-300">
                        {r.pulledBy || (pulledFromTruckStock ? <span className="text-slate-500">Unknown</span> : <span className="text-slate-500">—</span>)}
                      </td>
                      <td className="px-3 py-2 text-slate-400 whitespace-nowrap">
                        {r.createdAt ? new Date(r.createdAt).toLocaleDateString() : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

/** A Status / Description value as the workbook's coloured chip. */
function OptionChip({ option }: { option: TruckStockOption }) {
  return (
    <span className={`inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${option.chip}`}>
      {option.label}
    </span>
  );
}

/** Status dropdown — the workbook's list; a row still saying In Use keeps it until changed. */
function StatusSelect({ value, onChange, className }: { value: TruckStockStatus; onChange: (v: TruckStockStatus) => void; className: string }) {
  const current = truckStockStatusOption(value);
  return (
    <select title="Status" value={value} onChange={(e) => onChange(toTruckStockStatus(e.target.value))} className={className} style={current.option}>
      {!TRUCK_STOCK_STATUSES.some((s) => s.value === value) && <option value={value} style={current.option}>{current.label}</option>}
      {TRUCK_STOCK_STATUSES.map((s) => (
        <option key={s.value} value={s.value} style={s.option}>{s.label}</option>
      ))}
    </select>
  );
}

/**
 * Description dropdown — the workbook's list. A row's older text that isn't on
 * it (a part name, "Below $20" …) stays selected as its current value, so
 * editing the row never wipes it.
 */
function DescriptionSelect({ value, onChange, className }: { value: string; onChange: (v: string) => void; className: string }) {
  const listed = truckStockDescriptionOption(value);
  const selected = listed ? listed.value : value;
  return (
    <select title="Description" value={selected} onChange={(e) => onChange(e.target.value)} className={className} style={listed?.option}>
      <option value="">—</option>
      {value && !listed && <option value={value}>{value} (current)</option>}
      {TRUCK_STOCK_DESCRIPTIONS.map((d) => (
        <option key={d.value} value={d.value} style={d.option}>{d.label}</option>
      ))}
    </select>
  );
}

/** Brand dropdown — the appliance brands on our tickets; a row's older brand that isn't listed stays as its current value. */
function BrandSelect({ value, onChange, className }: { value: string; onChange: (v: string) => void; className: string }) {
  const listed = truckStockBrandValue(value);
  const selected = listed ?? value;
  return (
    <select title="Brand" value={selected} onChange={(e) => onChange(e.target.value)} className={className}>
      <option value="">—</option>
      {value && !listed && <option value={value}>{value} (current)</option>}
      {TRUCK_STOCK_BRANDS.map((b) => (
        <option key={b} value={b}>{b}</option>
      ))}
    </select>
  );
}

const HISTORY_FIELD_LABEL: Record<string, string> = {
  status: "Status",
  description: "Description",
  manufacturer: "Brand",
  quantity: "Qty",
  storage_location: "Stored At",
  notes: "Notes",
  branch: "Branch",
  part_no: "Part No",
};

/** A row's history (migration 0464): who added / changed / deleted it, when, and each field's old → new value. */
function StockHistoryModal({ row, onClose }: { row: TruckStockRow; onClose: () => void }) {
  const [entries, setEntries] = useState<TruckStockHistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    getTruckStockHistory(row.id)
      .then((e) => { if (alive) setEntries(e); })
      .catch((err) => { if (alive) setError(err instanceof Error ? err.message : String(err)); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [row.id]);

  const show = (field: string | null, v: string | null) => {
    if (v == null || v === "") return "—";
    return field === "status" ? truckStockStatusOption(toTruckStockStatus(v)).label : v;
  };
  const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div className="w-full max-w-3xl rounded-xl border border-white/10 bg-slate-950 text-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <header className="flex items-center justify-between gap-4 rounded-t-xl bg-white/5 px-5 py-3 border-b border-white/10">
          <div>
            <h2 className="text-base font-semibold"><span className="font-mono">{row.partNo}</span> · {row.branch}</h2>
            <p className="text-xs text-slate-400">Who changed this row, and when — status, description, brand, qty, stored at, notes</p>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 text-slate-300 hover:bg-white/10 hover:text-white" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </header>
        <div className="max-h-[65vh] overflow-y-auto">
          {loading ? (
            <div className="px-5 py-8 text-center text-sm text-slate-400">Loading history…</div>
          ) : error ? (
            <div className="px-5 py-4 text-sm text-rose-300">{error}</div>
          ) : entries.length === 0 ? (
            <div className="px-5 py-8 text-center text-sm text-slate-400">No changes recorded yet — changes are recorded from when history was turned on.</div>
          ) : (
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-slate-900 text-xs uppercase tracking-wide text-slate-400">
                <tr>
                  <th className="px-4 py-2 text-left">When</th>
                  <th className="px-4 py-2 text-left">Who</th>
                  <th className="px-4 py-2 text-left">What</th>
                  <th className="px-4 py-2 text-left">Before</th>
                  <th className="px-4 py-2 text-left">After</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => (
                  <tr key={e.id} className="border-t border-white/5 align-top">
                    <td className="whitespace-nowrap px-4 py-2 text-slate-300">{when(e.at)}</td>
                    <td className="whitespace-nowrap px-4 py-2">{e.byName || <span className="text-slate-500">System</span>}</td>
                    <td className="px-4 py-2">
                      {e.action === "added" ? (
                        <span className="text-emerald-300">Added</span>
                      ) : e.action === "deleted" ? (
                        <span className="text-rose-300">Deleted</span>
                      ) : (
                        HISTORY_FIELD_LABEL[e.field ?? ""] ?? e.field
                      )}
                    </td>
                    <td className="px-4 py-2 text-slate-400">{e.action === "added" ? "—" : e.action === "deleted" ? `Qty ${show(e.field, e.before)}` : show(e.field, e.before)}</td>
                    <td className="px-4 py-2">{e.action === "deleted" ? "—" : e.action === "added" ? `Qty ${show(e.field, e.after)}` : show(e.field, e.after)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

/** Branch filter with checkboxes. value/onChange use "A|B|C"; "" = all branches. */
function BranchMultiSelect({ options, value, onChange }: { options: string[]; value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const picked = useMemo(() => value.split("|").map((b) => b.trim()).filter(Boolean), [value]);
  const pickedKeys = useMemo(() => new Set(picked.map(normBranch)), [picked]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);
  const toggle = (b: string) => {
    const next = pickedKeys.has(normBranch(b)) ? picked.filter((p) => normBranch(p) !== normBranch(b)) : [...picked, b];
    onChange(next.join("|"));
  };
  const label = picked.length === 0 ? "All branches" : picked.length === 1 ? picked[0] : `${picked.length} branches`;
  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title={picked.length > 1 ? picked.join(", ") : undefined}
        className={`inline-flex min-w-[170px] items-center justify-between gap-2 rounded border bg-slate-950 px-3 py-1.5 text-sm text-white focus:outline-none focus:border-blue-500 ${picked.length ? "border-blue-500/60" : "border-white/15"}`}
      >
        <span className="truncate">{label}</span>
        <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition ${open ? "rotate-180" : ""}`} />
      </button>
      {open ? (
        <div className="absolute right-0 z-50 mt-1 w-60 rounded-md border border-white/15 bg-slate-950 shadow-xl">
          <div className="flex items-center justify-between border-b border-white/10 px-3 py-1.5 text-[11px]">
            <span className="text-slate-400">{picked.length ? `${picked.length} selected` : "All branches"}</span>
            <div className="flex gap-2">
              <button type="button" onClick={() => onChange(options.join("|"))} className="text-blue-300 hover:underline">Select all</button>
              <button type="button" onClick={() => onChange("")} className="text-slate-300 hover:underline">Clear</button>
            </div>
          </div>
          <div className="max-h-72 overflow-y-auto py-1">
            {options.map((b) => (
              <label key={b} className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm text-slate-200 hover:bg-white/5">
                <input type="checkbox" checked={pickedKeys.has(normBranch(b))} onChange={() => toggle(b)} className="accent-blue-500" />
                <span className="truncate">{b}</span>
              </label>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Yes / No before a delete. Esc or clicking outside = No. */
function DeleteConfirmDialog({ message, onAnswer }: { message: string; onAnswer: (yes: boolean) => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onAnswer(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onAnswer]);
  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center bg-black/60 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onAnswer(false); }}>
      <div role="alertdialog" aria-modal="true" className="w-full max-w-md rounded-xl border border-white/15 bg-slate-900 p-5 shadow-2xl">
        <div className="mb-2 flex items-center gap-2 text-base font-semibold text-white">
          <Trash2 className="h-4 w-4 text-rose-400" /> Delete?
        </div>
        <p className="whitespace-pre-line text-sm text-slate-300">{message}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" autoFocus onClick={() => onAnswer(false)} className="rounded border border-white/15 bg-slate-800 px-4 py-1.5 text-sm font-semibold text-slate-200 hover:bg-white/10">
            No
          </button>
          <button type="button" onClick={() => onAnswer(true)} className="rounded bg-rose-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-rose-700">
            Yes, delete
          </button>
        </div>
      </div>
    </div>
  );
}

type StockSummaryRow = { branch: string; units: number; parts: number; value: number; noCost: number; onEbay: number; soldUnits: number; soldEarnings: number; soldProfit: number; soldNoCost: number; missing: number; slow: number; slowUnits: number };

/** Chrome only opens a date / month field's calendar from its small icon —
 *  this opens it from a click anywhere on the field (no-op where unsupported). */
const openNativePicker = (e: { currentTarget: HTMLInputElement }) => {
  try {
    (e.currentTarget as HTMLInputElement & { showPicker?: () => void }).showPicker?.();
  } catch {
    /* not allowed here — the icon still works */
  }
};

/** Cards at the top of Truck Stock (follow the branch filter), with an optional per-branch table. */
function StockSummaryCards({
  summary, hasCost, showBranches, onToggleBranches, onView, onSlow, branchFilter, soldMonth, onSoldMonth, soldFrom, soldTo, onSoldFrom, onSoldTo,
}: {
  soldMonth: string;
  onSoldMonth: (v: string) => void;
  soldFrom: string;
  soldTo: string;
  onSoldFrom: (v: string) => void;
  onSoldTo: (v: string) => void;
  summary: { list: StockSummaryRow[]; total: StockSummaryRow; monthLabel: string; listedNoStock: number };
  hasCost: boolean;
  showBranches: boolean;
  onToggleBranches: () => void;
  onView: (v: "stock" | "ebay" | "sold" | "missing") => void;
  onSlow: () => void;
  branchFilter: string;
}) {
  const t = summary.total;
  const n = (v: number) => v.toLocaleString("en-US");
  const scope = branchFilter ? (branchFilter.split("|").filter(Boolean).length === 1 ? branchFilter.split("|")[0] : `${branchFilter.split("|").filter(Boolean).length} branches`) : "All branches";
  const card = (label: string, value: string, sub: string, onClick: (() => void) | null, tone: string, title?: string, note?: string) => (
    <button
      type="button"
      onClick={onClick ?? undefined}
      disabled={!onClick}
      title={title}
      className={`flex min-w-0 flex-col items-start rounded-lg border bg-slate-950/60 px-3 py-2 text-left transition ${onClick ? "hover:bg-white/10" : "cursor-default"} ${tone}`}
    >
      <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{label}</span>
      <span className="text-lg font-bold tabular-nums text-white">{value}</span>
      <span className="truncate text-[11px] text-slate-400">{sub}</span>
      {note ? <span className="mt-0.5 text-[10px] leading-snug text-slate-500">{note}</span> : null}
    </button>
  );
  const soldDates = !!(soldFrom || soldTo);
  return (
    <div className="space-y-2 rounded-xl border border-white/10 bg-white/5 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-slate-300">Summary · {scope}</span>
        <div className="ml-auto flex flex-wrap items-center gap-1.5 text-xs" title="Date range for Sold (units, eBay earnings, profit). The other cards are what's there right now.">
          <span className="text-slate-400">Sold in</span>
          <input
            type="month"
            value={soldMonth}
            onChange={(e) => { onSoldMonth(e.target.value); onSoldFrom(""); onSoldTo(""); }}
            onClick={openNativePicker}
            title={soldDates ? "Not used while From / To dates are set — pick a month to go back to it" : "Month for the Sold numbers"}
            className={`rounded border border-white/15 bg-slate-950 px-2 py-1 text-white [color-scheme:dark] focus:outline-none focus:border-blue-500${soldDates ? " opacity-40" : ""}`}
          />
          <span className="text-slate-500">or</span>
          <input type="date" value={soldFrom} max={soldTo || undefined} onChange={(e) => onSoldFrom(e.target.value)} onClick={openNativePicker} title="From (empty = from the start)" className="rounded border border-white/15 bg-slate-950 px-2 py-1 text-white [color-scheme:dark] focus:outline-none focus:border-blue-500" />
          <span className="text-slate-500">to</span>
          <input type="date" value={soldTo} min={soldFrom || undefined} onChange={(e) => onSoldTo(e.target.value)} onClick={openNativePicker} title="To (empty = today)" className="rounded border border-white/15 bg-slate-950 px-2 py-1 text-white [color-scheme:dark] focus:outline-none focus:border-blue-500" />
          {soldDates ? (
            <button type="button" onClick={() => { onSoldFrom(""); onSoldTo(""); }} className="text-blue-300 hover:underline" title="Clear the dates and go back to the month">
              Clear dates
            </button>
          ) : null}
        </div>
        <button type="button" onClick={onToggleBranches} className="inline-flex items-center gap-1 text-xs text-blue-300 hover:underline">
          {showBranches ? "Hide" : "Show"} by branch
          <ChevronDown className={`h-3 w-3 transition ${showBranches ? "rotate-180" : ""}`} />
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {card("On the shelf · now", `${n(t.units)} units`, `${n(t.parts)} part rows (IN STOCK + EBAY)`, () => onView("stock"), "border-white/10", "Units = every row’s Qty added up (rows with at least 1). The tabs below count rows, not units, so their numbers are smaller.", "Units = Qty added up. The tabs below count rows, so they show smaller numbers.")}
        {card(
          "Stock value · now",
          hasCost ? money(t.value) : "—",
          hasCost ? (t.noCost ? `${n(t.noCost)} rows have no cost yet` : "Qty × Cost") : "Needs migration 0504",
          null,
          "border-white/10",
          hasCost ? "Qty × Cost per unit, for rows with a cost entered" : "Run migration 0504 to add Cost",
        )}
        {card(
          "On eBay · now",
          `${n(t.onEbay)} units`,
          summary.listedNoStock ? `+${n(summary.listedNoStock)} listed with no stock row` : "Units on Listed listings (eBay page)",
          () => onView("ebay"),
          summary.listedNoStock ? "border-amber-400/50" : "border-violet-400/30",
          summary.listedNoStock
            ? `${n(t.onEbay)} listed units are on Truck Stock rows. ${n(summary.listedNoStock)} more are Listed on the eBay page with nothing on Truck Stock behind them (no row for that part at that branch, or more listed than the row has). On the eBay page → Listings they show "Not in Truck Stock" / "Not at <branch>": fix the listing's branch or Part #, or the Truck Stock row. Units, not listings.`
            : "Units, not listings — the eBay page's Active Listings card counts listings (one listing can have several units).",
        )}
        {card(
          `Sold · ${summary.monthLabel}`,
          `${n(t.soldUnits)} units`,
          t.soldEarnings ? `${money(t.soldEarnings)} eBay earnings${hasCost && t.soldProfit ? ` · ${money(t.soldProfit)} profit` : ""}` : "No eBay earnings yet",
          () => onView("sold"),
          "border-emerald-400/30",
          ["eBay earnings = Shipped eBay orders, by Order Date. The eBay page's Total Earnings also adds Pending orders and takes off returns / refunds.", hasCost && t.soldNoCost ? `Profit leaves out ${t.soldNoCost} sale(s) whose part has no cost.` : ""].filter(Boolean).join(" "),
        )}
        {card("Missing · now", `${n(t.missing)} units`, "Open, not found yet", () => onView("missing"), t.missing ? "border-orange-400/40" : "border-white/10")}
        {card("Slow parts · now", `${n(t.slowUnits)} units`, `${n(t.slow)} rows: 90+ days, not on eBay`, onSlow, t.slow ? "border-amber-400/40" : "border-white/10", "Click to list them: on the shelf 90+ days and not listed on eBay")}
      </div>
      {showBranches ? (
        <div className="overflow-x-auto rounded-lg border border-white/10">
          <table className="w-full min-w-[820px] text-xs text-white">
            <thead className="bg-slate-900/60 text-slate-300">
              <tr>
                <th className="px-3 py-1.5 text-left">Branch</th>
                <th className="px-3 py-1.5 text-right">Units</th>
                <th className="px-3 py-1.5 text-right">Part rows</th>
                {hasCost ? <th className="px-3 py-1.5 text-right">Value</th> : null}
                <th className="px-3 py-1.5 text-right">On eBay</th>
                <th className="px-3 py-1.5 text-right">Sold ({summary.monthLabel})</th>
                <th className="px-3 py-1.5 text-right">eBay earnings</th>
                {hasCost ? <th className="px-3 py-1.5 text-right">Profit</th> : null}
                <th className="px-3 py-1.5 text-right">Missing</th>
                <th className="px-3 py-1.5 text-right">Slow (units)</th>
              </tr>
            </thead>
            <tbody>
              {[...summary.list, t].map((g) => (
                <tr key={g.branch} className={`border-t border-white/5 ${g === t ? "bg-white/5 font-semibold" : "hover:bg-white/5"}`}>
                  <td className="px-3 py-1.5">{g === t ? "Total" : g.branch}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{n(g.units)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{n(g.parts)}</td>
                  {hasCost ? <td className="px-3 py-1.5 text-right tabular-nums">{money(g.value)}</td> : null}
                  <td className="px-3 py-1.5 text-right tabular-nums">{n(g.onEbay)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{n(g.soldUnits)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums">{money(g.soldEarnings)}</td>
                  {hasCost ? <td className={`px-3 py-1.5 text-right tabular-nums ${g.soldProfit < 0 ? "text-rose-300" : ""}`}>{money(g.soldProfit)}</td> : null}
                  <td className={`px-3 py-1.5 text-right tabular-nums ${g.missing ? "text-orange-300" : ""}`}>{n(g.missing)}</td>
                  <td className={`px-3 py-1.5 text-right tabular-nums ${g.slowUnits ? "text-amber-300" : ""}`}>{n(g.slowUnits)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
