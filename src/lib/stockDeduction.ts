/**
 * Logistics → Stock Deduction (USAPP's "Inventory Reduction") — the rules,
 * importing only src/lib/branchName.ts, so the hourly snapshot job (src/lib/
 * server/stockDeductionSnapshot.ts) and the page (StockDeductionPage.tsx,
 * Part Return's Deadline column) apply exactly the same ones.
 *
 * Branches: tickets spell two branches two ways ("Jackson,TN" / "Jackson, TN",
 * "Jackson,MS" / "Jackson, MS"), so every branch here goes through
 * branchLabel — one branch, shown "Jackson, TN" like the app's branch list.
 *
 * The user's rules (12-28):
 * - Distributors: Marcone, Encompass, SquareTrade (parts.part_dist).
 * - Return window: Marcone 90 days from the invoice date, Encompass and
 *   SquareTrade 30 days (stock_deduction_settings can change them).
 *   SquareTrade's own parts file has a due date (order date + 30) — used
 *   when present.
 * - Only parts in stock count: status Not Used & Stocked or Defective.
 * - Parts from an uploaded file (stock_deduction_import_rows) stay on this
 *   report only. When the same part is on the ticket in AHS (same ticket,
 *   same part #), the AHS line is the one counted — the file's row is not
 *   counted twice, but its due date is used when the AHS line has no date.
 *
 * Deadline date: invoice date, else PO date, else received date — the
 * invoice date only when its year is 2000–2099 (a few lines have 0003 or
 * other typos).
 */

import { branchLabel } from "./branchName";

export type StockDistributor = "Marcone" | "Encompass" | "SquareTrade";
export const STOCK_DISTRIBUTORS: StockDistributor[] = ["Marcone", "Encompass", "SquareTrade"];

export interface StockSettings {
  days: Record<StockDistributor, number>;
  goalPct: number;
}
export const DEFAULT_STOCK_SETTINGS: StockSettings = { days: { Marcone: 90, Encompass: 30, SquareTrade: 30 }, goalPct: 5 };

/** parts.part_dist → one of the three, or null (other distributors aren't on this report). */
export function stockDistributorOf(partDist: string | null | undefined): StockDistributor | null {
  const d = String(partDist ?? "").toLowerCase();
  if (d.includes("marcone")) return "Marcone";
  if (d.includes("encompass")) return "Encompass";
  if (d.includes("square")) return "SquareTrade";
  return null;
}

/** AHS part statuses that mean "sitting in stock". */
export const IN_STOCK_STATUSES = ["Not Used & Stocked", "Defective"] as const;
export function isInStockStatus(status: string | null | undefined): boolean {
  return (IN_STOCK_STATUSES as readonly string[]).includes(String(status ?? ""));
}

/** Status of a part from an uploaded file — set by Logistics on the report. */
export type ImportRowStatus = "not_checked" | "used" | "not_used_stocked" | "defective" | "returned";
export const IMPORT_ROW_STATUSES: { value: ImportRowStatus; label: string }[] = [
  { value: "not_checked", label: "Not checked" },
  { value: "used", label: "Used" },
  { value: "not_used_stocked", label: "Not Used & Stocked" },
  { value: "defective", label: "Defective" },
  { value: "returned", label: "Returned" },
];
export function importStatusLabel(s: string): string {
  return IMPORT_ROW_STATUSES.find((x) => x.value === s)?.label ?? s;
}
export function isImportRowInStock(s: string): boolean {
  return s === "not_used_stocked" || s === "defective";
}

/** Stock Deduction → "Open the selected in Part Return" leaves the part ids here (sessionStorage); Part Return reads them once on open. */
export const PART_RETURN_PICKED_KEY = "ahs:part-return:picked";

/** Past the deadline → Decision options. */
export const STOCK_DECISIONS = ["Return anyway", "Transfer to another branch", "Keep as stock", "List on eBay", "Scrap"] as const;

// ── Dates ───────────────────────────────────────────────────────────────

/** "YYYY-MM-DD" when it's a real date in 2000–2099, else null. */
export function validDate(value: string | null | undefined): string | null {
  const m = String(value ?? "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const y = Number(m[1]);
  if (y < 2000 || y > 2099) return null;
  return `${m[1]}-${m[2]}-${m[3]}`;
}

export function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** b − a in whole days ("YYYY-MM-DD" both). */
export function daysBetween(a: string, b: string): number {
  const [ay, am, ad] = a.slice(0, 10).split("-").map(Number);
  const [by, bm, bd] = b.slice(0, 10).split("-").map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86400000);
}

/** Today in America/Chicago ("YYYY-MM-DD") — the company's day, used by the snapshot job. */
export function chicagoToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/**
 * A date as a spreadsheet gives it: "12/15/2026", "12/15/26", "2026-12-15",
 * "2026-12-15T…", an Excel serial number (46371), or a Date. Null when it
 * isn't one.
 */
export function parseLooseDate(value: unknown): string | null {
  if (value == null || value === "") return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : validDate(value.toISOString());
  if (typeof value === "number" || /^\d{5}(\.\d+)?$/.test(String(value).trim())) {
    const serial = Number(value);
    if (serial < 30000 || serial > 80000) return null; // 1982–2119
    return validDate(new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * 86400000).toISOString());
  }
  const s = String(value).trim();
  const iso = validDate(s);
  if (iso) return iso;
  const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})\b/);
  if (!m) return null;
  const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  const month = Number(m[1]);
  const day = Number(m[2]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return validDate(`${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`);
}

// ── Items ───────────────────────────────────────────────────────────────

export interface AhsStockPart {
  id: string;
  ticketId: string | null;
  ticketNo: string;
  location: string;
  partNo: string;
  description: string;
  partDist: string;
  status: string;
  quantity: number;
  price: number;
  invoiceNo: string;
  invoiceDate: string | null;
  poDate: string | null;
  receivedDate: string | null;
}

export interface ImportRow {
  id: string;
  importId: string;
  distributor: StockDistributor;
  claimNo: string;
  ticketId: string | null;
  ticketNo: string;
  location: string;
  partNo: string;
  description: string;
  supplier: string;
  invoiceNo: string;
  orderDate: string | null;
  shipDate: string | null;
  dueDate: string | null;
  trackingNo: string;
  qty: number;
  price: number | null;
  coreCharged: string;
  status: ImportRowStatus;
  statusByName: string | null;
  statusAt: string | null;
}

export interface StockItem {
  /** "part:<parts.id>" or "import:<import row id>" — also the decision / snapshot key. */
  key: string;
  source: "part" | "import";
  partId: string | null;
  importRowId: string | null;
  distributor: StockDistributor;
  location: string;
  ticketId: string | null;
  ticketNo: string;
  partNo: string;
  description: string;
  /** Invoice # (AHS / file) or tracking # (file without invoice). */
  uniqueId: string;
  /** "Not Used & Stocked" / "Defective". */
  status: string;
  /** The date the deadline counts from, and what it is. */
  baseDate: string | null;
  baseLabel: "Invoice" | "PO" | "Received" | "Order" | "Ship" | "File due date" | null;
  deadline: string | null;
  /** deadline − today; negative = past the deadline. */
  daysLeft: number | null;
  /** today − base date. */
  age: number | null;
  qty: number;
  price: number;
  amount: number;
  /** The deadline came from the uploaded file's due date. */
  deadlineFromFile: boolean;
}

/** Same ticket + same part # (case-insensitive) — how a file row is matched to an AHS part line. */
export function ticketPartKey(ticketId: string | null | undefined, partNo: string | null | undefined): string {
  return `${ticketId ?? ""}|${String(partNo ?? "").trim().toUpperCase()}`;
}

function deadlineFrom(base: string | null, days: number, today: string) {
  if (!base) return { deadline: null, daysLeft: null, age: null };
  const deadline = addDays(base, days);
  return { deadline, daysLeft: daysBetween(today, deadline), age: daysBetween(base, today) };
}

/**
 * Everything in stock for the three distributors.
 * - `parts`: AHS part lines (any status / distributor — filtered here).
 * - `ahsKeysOnFileTickets`: ticketPartKey of EVERY AHS part line on the
 *   tickets the file rows point at (any status), so a file row whose part
 *   is already on the ticket isn't counted a second time.
 * - `importRows`: rows from uploaded files.
 */
export function buildStockItems(input: {
  parts: AhsStockPart[];
  ahsKeysOnFileTickets: Set<string>;
  importRows: ImportRow[];
  settings: StockSettings;
  today: string;
}): StockItem[] {
  const { parts, ahsKeysOnFileTickets, importRows, settings, today } = input;
  // A file's due date for the matching AHS line (first one with a date).
  const fileDueByKey = new Map<string, string>();
  for (const r of importRows) {
    if (!r.ticketId || !r.dueDate) continue;
    const k = ticketPartKey(r.ticketId, r.partNo);
    if (!fileDueByKey.has(k)) fileDueByKey.set(k, r.dueDate);
  }

  const items: StockItem[] = [];
  for (const p of parts) {
    const distributor = stockDistributorOf(p.partDist);
    if (!distributor || !isInStockStatus(p.status)) continue;
    const qty = Number(p.quantity) > 0 ? Number(p.quantity) : 1;
    const price = Number(p.price) || 0;
    const inv = validDate(p.invoiceDate);
    const po = validDate(p.poDate);
    const rec = validDate(p.receivedDate);
    const base = inv ?? po ?? rec;
    const baseLabel: StockItem["baseLabel"] = inv ? "Invoice" : po ? "PO" : rec ? "Received" : null;
    const fileDue = base ? null : fileDueByKey.get(ticketPartKey(p.ticketId, p.partNo)) ?? null;
    const d = fileDue
      ? { deadline: fileDue, daysLeft: daysBetween(today, fileDue), age: null }
      : deadlineFrom(base, settings.days[distributor], today);
    items.push({
      key: `part:${p.id}`,
      source: "part",
      partId: p.id,
      importRowId: null,
      distributor,
      location: p.location || "",
      ticketId: p.ticketId,
      ticketNo: p.ticketNo,
      partNo: p.partNo,
      description: p.description,
      uniqueId: p.invoiceNo,
      status: p.status,
      baseDate: fileDue ? null : base,
      baseLabel: fileDue ? "File due date" : baseLabel,
      ...d,
      qty,
      price,
      amount: round2(qty * price),
      deadlineFromFile: !!fileDue,
    });
  }

  for (const r of importRows) {
    if (!isImportRowInStock(r.status)) continue;
    if (r.ticketId && ahsKeysOnFileTickets.has(ticketPartKey(r.ticketId, r.partNo))) continue;
    const qty = Number(r.qty) > 0 ? Number(r.qty) : 1;
    const price = Number(r.price) || 0;
    // SquareTrade counts from the order date (their due date = order + 30);
    // Marcone / Encompass from the invoice (a file's "Invoice date" is read as the ship date).
    const orderFirst = r.distributor === "SquareTrade";
    const base = orderFirst ? r.orderDate ?? r.shipDate : r.shipDate ?? r.orderDate;
    const baseLabel: StockItem["baseLabel"] = !base ? null : base === r.orderDate && (orderFirst || !r.shipDate) ? "Order" : "Ship";
    const d = r.dueDate
      ? { deadline: r.dueDate, daysLeft: daysBetween(today, r.dueDate), age: base ? daysBetween(base, today) : null }
      : deadlineFrom(base, settings.days[r.distributor], today);
    items.push({
      key: `import:${r.id}`,
      source: "import",
      partId: null,
      importRowId: r.id,
      distributor: r.distributor,
      location: r.location || "",
      ticketId: r.ticketId,
      ticketNo: r.ticketNo || r.claimNo,
      partNo: r.partNo,
      description: r.description,
      uniqueId: r.invoiceNo || r.trackingNo,
      status: importStatusLabel(r.status),
      baseDate: base,
      baseLabel,
      ...d,
      qty,
      price,
      amount: round2(qty * price),
      deadlineFromFile: !!r.dueDate,
    });
  }
  return items;
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Deadline + days left for one AHS part (Part Return's columns) — same rule as buildStockItems. */
export function partDeadline(
  p: { partDist: string; invoiceDate: string | null; poDate: string | null; receivedDate: string | null },
  settings: StockSettings,
  today: string,
): { deadline: string | null; daysLeft: number | null } {
  const distributor = stockDistributorOf(p.partDist);
  if (!distributor) return { deadline: null, daysLeft: null };
  const base = validDate(p.invoiceDate) ?? validDate(p.poDate) ?? validDate(p.receivedDate);
  const d = deadlineFrom(base, settings.days[distributor], today);
  return { deadline: d.deadline, daysLeft: d.daysLeft };
}

// ── Usage (Used 90 days / Used at) and Ordered despite stock ─────────────

export interface PartOrderLine {
  id: string;
  ticketId: string | null;
  ticketNo: string;
  location: string;
  partNo: string;
  description: string;
  partDist: string;
  status: string;
  poDate: string | null;
  quantity: number;
  price: number;
}

/** Statuses that mean the part went into a repair. */
export const USED_STATUSES = ["Used", "Claimed", "PAID", "CX Home"];

/** Part # (upper) → location → how many lines were used with a PO date in the last `days` days. */
export function usageByPartAndLocation(lines: PartOrderLine[], today: string, days = 90): Map<string, Map<string, number>> {
  const since = addDays(today, -days);
  const out = new Map<string, Map<string, number>>();
  for (const l of lines) {
    if (!USED_STATUSES.includes(l.status)) continue;
    const po = validDate(l.poDate);
    if (!po || po < since || po > today) continue;
    const pn = l.partNo.trim().toUpperCase();
    const loc = branchLabel(l.location);
    const byLoc = out.get(pn) ?? new Map<string, number>();
    byLoc.set(loc, (byLoc.get(loc) ?? 0) + 1);
    out.set(pn, byLoc);
  }
  return out;
}

/** The other branch that used this part # the most (for "Used at" / transfer). */
export function topOtherBranch(usage: Map<string, Map<string, number>>, partNo: string, location: string): { location: string; count: number } | null {
  const byLoc = usage.get(partNo.trim().toUpperCase());
  if (!byLoc) return null;
  let best: { location: string; count: number } | null = null;
  const here = branchLabel(location);
  for (const [loc, count] of byLoc) {
    if (loc === here || !loc) continue;
    if (!best || count > best.count || (count === best.count && loc < best.location)) best = { location: loc, count };
  }
  return best;
}

export interface SnapshotRow {
  snapDate: string;
  itemKey: string;
  distributor: string;
  location: string;
  partNo: string;
  status: string;
  qty: number;
  amount: number;
}

export interface OrderedDespiteStockRow {
  order: PartOrderLine;
  /** The stock that was at the branch: from the snapshot of the order's day when there is one, else today's stock. */
  stock: { key: string; ticketNo: string; qty: number; amount: number; since: string | null }[];
  /** true = from today's stock and its dates (no snapshot that day yet) — may include a part that wasn't in stock yet on the order day. */
  estimated: boolean;
}

/**
 * Part lines ordered (PO date in the last `days` days, not Cancelled) for a
 * branch while the same part # sat there as Not Used & Stocked. Exact from
 * the snapshot of the order's day when one exists; before snapshots
 * started, estimated from today's stock whose date is before the order.
 */
export function orderedDespiteStock(input: {
  orders: PartOrderLine[];
  stockNow: StockItem[];
  snapshots: SnapshotRow[];
  today: string;
  days?: number;
}): OrderedDespiteStockRow[] {
  const { orders, stockNow, snapshots, today } = input;
  const since = addDays(today, -(input.days ?? 90));
  const snapByDate = new Map<string, SnapshotRow[]>();
  for (const s of snapshots) {
    if (s.status !== "Not Used & Stocked") continue;
    const list = snapByDate.get(s.snapDate) ?? [];
    list.push(s);
    snapByDate.set(s.snapDate, list);
  }
  const snapshotDates = new Set(snapshots.map((s) => s.snapDate));
  const nowByLocPart = new Map<string, StockItem[]>();
  for (const it of stockNow) {
    if (it.status !== "Not Used & Stocked") continue;
    const k = `${branchLabel(it.location)}|${it.partNo.trim().toUpperCase()}`;
    nowByLocPart.set(k, [...(nowByLocPart.get(k) ?? []), it]);
  }
  const out: OrderedDespiteStockRow[] = [];
  for (const o of orders) {
    const po = validDate(o.poDate);
    if (!po || po < since || po > today || o.status === "Cancelled") continue;
    const pn = o.partNo.trim().toUpperCase();
    if (!pn) continue;
    const self = `part:${o.id}`;
    if (snapshotDates.has(po)) {
      const stock = (snapByDate.get(po) ?? []).filter((s) => branchLabel(s.location) === branchLabel(o.location) && s.partNo.trim().toUpperCase() === pn && s.itemKey !== self);
      if (stock.length) out.push({ order: o, stock: stock.map((s) => ({ key: s.itemKey, ticketNo: "", qty: s.qty, amount: s.amount, since: null })), estimated: false });
      continue;
    }
    const stock = (nowByLocPart.get(`${branchLabel(o.location)}|${pn}`) ?? []).filter((s) => s.key !== self && s.ticketId !== o.ticketId && s.baseDate != null && s.baseDate < po);
    if (stock.length) out.push({ order: o, stock: stock.map((s) => ({ key: s.key, ticketNo: s.ticketNo, qty: s.qty, amount: s.amount, since: s.baseDate })), estimated: true });
  }
  return out.sort((a, b) => String(b.order.poDate).localeCompare(String(a.order.poDate)));
}

// ── This month ───────────────────────────────────────────────────────────

export interface MonthRow {
  location: string;
  start: number;
  goal: number;
  now: number;
  /** (now − start) / start; null when start is 0. */
  changePct: number | null;
  added: number;
  used: number;
  returned: number;
  /** Whatever else moved the value (status changed back, price edited, deleted). start + added − used − returned − other = now. */
  other: number;
  pastDeadline: number;
  /** now − goal; ≤ 0 = goal reached. */
  toGo: number;
}

/** Where a part that left stock went, from its current status. */
export function leftStockAs(status: string | null | undefined): "used" | "returned" | "other" {
  const s = String(status ?? "");
  if (USED_STATUSES.includes(s) || s === "used") return "used";
  if (/^RA\b|^RA-|^RA -/i.test(s) || s === "returned" || /returned/i.test(s)) return "returned";
  return "other";
}

/**
 * Per branch: value at the start of the month (the month's first snapshot)
 * vs now. `currentStatusByKey` = where each part that LEFT stock is now (AHS
 * status, or the file row's status).
 */
export function monthSummary(input: {
  startSnapshot: SnapshotRow[];
  stockNow: StockItem[];
  currentStatusByKey: Map<string, string>;
  goalPct: number;
}): MonthRow[] {
  const { startSnapshot, stockNow, currentStatusByKey, goalPct } = input;
  const nowKeys = new Set(stockNow.map((i) => i.key));
  const startKeys = new Set(startSnapshot.map((s) => s.itemKey));
  const rows = new Map<string, MonthRow>();
  const row = (loc: string) => {
    let r = rows.get(loc);
    if (!r) {
      r = { location: loc, start: 0, goal: 0, now: 0, changePct: null, added: 0, used: 0, returned: 0, other: 0, pastDeadline: 0, toGo: 0 };
      rows.set(loc, r);
    }
    return r;
  };
  for (const s of startSnapshot) {
    const r = row(branchLabel(s.location));
    r.start += s.amount;
    if (!nowKeys.has(s.itemKey)) {
      const as = leftStockAs(currentStatusByKey.get(s.itemKey));
      if (as === "used") r.used += s.amount;
      else if (as === "returned") r.returned += s.amount;
    }
  }
  for (const it of stockNow) {
    const r = row(branchLabel(it.location));
    r.now += it.amount;
    if (!startKeys.has(it.key)) r.added += it.amount;
    if (it.daysLeft != null && it.daysLeft < 0) r.pastDeadline += it.amount;
  }
  for (const r of rows.values()) {
    r.start = round2(r.start);
    r.now = round2(r.now);
    r.added = round2(r.added);
    r.used = round2(r.used);
    r.returned = round2(r.returned);
    r.pastDeadline = round2(r.pastDeadline);
    r.other = round2(r.start + r.added - r.used - r.returned - r.now);
    r.goal = round2(r.start * (1 - goalPct / 100));
    r.changePct = r.start > 0 ? (r.now - r.start) / r.start : null;
    r.toGo = round2(r.now - r.goal);
  }
  return [...rows.values()].sort((a, b) => a.location.localeCompare(b.location));
}

// ── Import (xlsx / csv) ──────────────────────────────────────────────────

export type ImportField =
  | "claim" | "partNo" | "description" | "supplier" | "invoiceNo"
  | "orderDate" | "shipDate" | "dueDate" | "trackingNo" | "qty" | "price" | "coreCharged";

export const IMPORT_FIELDS: { field: ImportField; label: string; required?: boolean; synonyms: string[] }[] = [
  { field: "claim", label: "Claim / Ticket / PO #", synonyms: ["id", "claim", "claim id", "claim no", "claim number", "ticket", "ticket no", "ticket number", "ticket #", "po", "po no", "po number", "po #", "purchase order", "reference", "service order", "call no", "order reference"] },
  { field: "partNo", label: "Part #", required: true, synonyms: ["part number", "part_number", "part no", "part #", "part", "item", "item number", "item no", "sku", "mfg part"] },
  { field: "description", label: "Description", synonyms: ["description", "part description", "desc", "item description"] },
  { field: "supplier", label: "Supplier", synonyms: ["part distributor", "part_distributor", "distributor", "supplier", "vendor", "warehouse"] },
  { field: "invoiceNo", label: "Invoice #", synonyms: ["invoice", "invoice no", "invoice number", "invoice #", "document no", "document number"] },
  { field: "orderDate", label: "Order date", synonyms: ["order date", "order_date", "ordered", "po date", "date ordered"] },
  { field: "shipDate", label: "Ship date", synonyms: ["ship date", "ship_date", "shipped", "date shipped", "invoice date"] },
  { field: "dueDate", label: "Return due date", synonyms: ["part return due date", "part_return_due_date", "return due date", "due date", "return by", "deadline"] },
  { field: "trackingNo", label: "Tracking #", synonyms: ["tracking number", "tracking_number", "tracking", "tracking no", "tracking #"] },
  { field: "qty", label: "Qty", synonyms: ["qty", "quantity", "qty shipped", "shipped qty"] },
  { field: "price", label: "Price", synonyms: ["price", "unit price", "cost", "unit cost", "amount", "extended price"] },
  { field: "coreCharged", label: "Core charged", synonyms: ["core charged", "core_charged", "core"] },
];

export type ColumnMap = Partial<Record<ImportField, string>>;

function normHeader(h: unknown): string {
  return String(h ?? "").trim().toLowerCase().replace(/[_\s]+/g, " ").replace(/[#:.]/g, (c) => (c === "#" ? " #" : "")).replace(/\s+/g, " ").trim();
}

/** The row (0-based) holding the column names: the one among the first 25 with the most known names (≥ 2), else the first with 3+ filled cells. */
export function findHeaderRow(rows: unknown[][]): number {
  const known = new Set(IMPORT_FIELDS.flatMap((f) => f.synonyms.map(normHeader)));
  let best = -1;
  let bestScore = 1;
  for (let i = 0; i < Math.min(rows.length, 25); i++) {
    const score = (rows[i] ?? []).filter((c) => known.has(normHeader(c))).length;
    if (score > bestScore) { best = i; bestScore = score; }
  }
  if (best >= 0) return best;
  const firstFull = rows.findIndex((r) => (r ?? []).filter((c) => String(c ?? "").trim() !== "").length >= 3);
  return firstFull >= 0 ? firstFull : 0;
}

/** Each field → the file column whose name matches one of its names (exact first, then "contains"). */
export function autoMapColumns(headers: string[]): ColumnMap {
  const map: ColumnMap = {};
  const used = new Set<string>();
  const norm = headers.map((h) => ({ raw: h, n: normHeader(h) }));
  for (const pass of ["exact", "contains"] as const) {
    for (const f of IMPORT_FIELDS) {
      if (map[f.field]) continue;
      const syn = f.synonyms.map(normHeader);
      const hit = norm.find((h) => h.n && !used.has(h.raw) && (pass === "exact" ? syn.includes(h.n) : syn.some((s) => s.length > 3 && h.n.includes(s))));
      if (hit) { map[f.field] = hit.raw; used.add(hit.raw); }
    }
  }
  return map;
}

export interface ParsedImportRow {
  line: number;
  claim: string;
  partNo: string;
  description: string;
  supplier: string;
  invoiceNo: string;
  orderDate: string | null;
  shipDate: string | null;
  dueDate: string | null;
  trackingNo: string;
  qty: number;
  price: number | null;
  coreCharged: string;
}

function cellText(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : String(v);
  return String(v).trim();
}

/**
 * Tracking / invoice #s. Excel keeps only 15 digits of a long number and shows it
 * as 3.86961584371386E+23; written out the way a CSV saved from Excel has it
 * ("386961584371386000000000"), so the .xlsx and .csv copies of a file read the same.
 */
export function longNumberText(v: unknown): string {
  const full = (n: number) => {
    const [mantissa, exp] = n.toExponential(14).split("e");
    const digits = mantissa.replace(".", "");
    return digits + "0".repeat(Math.max(0, Number(exp) + 1 - digits.length));
  };
  if (typeof v === "number" && Number.isFinite(v) && v >= 1e15) return full(v);
  const s = cellText(v);
  if (/^\d(\.\d+)?e\+?\d+$/i.test(s)) {
    const n = Number(s);
    if (Number.isFinite(n) && n >= 1e15) return full(n);
  }
  return s;
}

/** A long number Excel cut to its first 15 digits (zeros after) — the real one can't be read from the file. */
export function isCutByExcel(value: string): boolean {
  return /^\d{16,}$/.test(value) && /^0+$/.test(value.slice(15));
}

/** Data rows (after the header row) → parsed rows; rows with nothing in them are dropped. */
export function parseImportRows(rows: unknown[][], headerRow: number, map: ColumnMap): ParsedImportRow[] {
  const headers = (rows[headerRow] ?? []).map((h) => String(h ?? ""));
  const col = (f: ImportField) => (map[f] ? headers.indexOf(map[f]!) : -1);
  const idx = Object.fromEntries(IMPORT_FIELDS.map((f) => [f.field, col(f.field)])) as Record<ImportField, number>;
  const get = (r: unknown[], f: ImportField) => (idx[f] >= 0 ? r[idx[f]] : "");
  const out: ParsedImportRow[] = [];
  for (let i = headerRow + 1; i < rows.length; i++) {
    const r = rows[i] ?? [];
    if (!r.some((c) => String(c ?? "").trim() !== "")) continue;
    const qtyNum = Number(String(get(r, "qty") ?? "").replace(/[^0-9.-]/g, ""));
    const priceText = String(get(r, "price") ?? "").replace(/[$,\s]/g, "");
    const priceNum = priceText === "" ? NaN : Number(priceText);
    out.push({
      line: i + 1,
      claim: cellText(get(r, "claim")),
      partNo: cellText(get(r, "partNo")).toUpperCase(),
      description: cellText(get(r, "description")),
      supplier: cellText(get(r, "supplier")),
      invoiceNo: longNumberText(get(r, "invoiceNo")),
      orderDate: parseLooseDate(get(r, "orderDate")),
      shipDate: parseLooseDate(get(r, "shipDate")),
      dueDate: parseLooseDate(get(r, "dueDate")),
      trackingNo: longNumberText(get(r, "trackingNo")),
      qty: Number.isFinite(qtyNum) && qtyNum > 0 ? qtyNum : 1,
      price: Number.isFinite(priceNum) ? priceNum : null,
      coreCharged: cellText(get(r, "coreCharged")),
    });
  }
  return out;
}

/**
 * Ticket #s to look for, most likely first: SquareTrade's "claim_034222094134"
 * → "034222094134"; a PO # like "SA-4814213-MG-3" → itself, then with the
 * last dash-parts dropped ("SA-4814213-MG", "SA-4814213").
 */
export function ticketCandidates(value: string): string[] {
  const v = String(value ?? "").trim();
  if (!v) return [];
  const out: string[] = [];
  const claim = v.match(/^claim[_\s-]*(\w+)$/i);
  if (claim) out.push(claim[1]);
  out.push(v);
  const parts = v.split("-");
  for (let n = parts.length - 1; n >= 1; n--) out.push(parts.slice(0, n).join("-"));
  return [...new Set(out.filter((s) => s.length >= 4))];
}

// ── Duplicates on import ─────────────────────────────────────────────────
//
// A file part is its claim / PO #, part # and order date (ship date when there
// is none). Not the tracking or invoice # — Excel cuts long ones and they're
// filled in on a later export — and not the distributor picked, so the same file
// uploaded again as .csv or .xlsx, later with tracking #s, or under the wrong
// distributor adds nothing. Two rows with the same claim, part and date are two
// parts (two shipments) unless their tracking # is the same too.

const dupText = (v: string, stripClaim: boolean) => {
  let s = String(v ?? "").trim();
  if (stripClaim) s = s.replace(/^claim[_\s-]*/i, "");
  s = s.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return /^\d+$/.test(s) ? s.replace(/^0+(?=\d)/, "") : s;
};

/** Claim / PO #, part # and date as compared for duplicates ("claim_0341…" = "341…", "WR-55X" = "WR55X"). */
export function importDupBase(r: { claim: string; partNo: string; orderDate: string | null; shipDate: string | null }): string {
  return [dupText(r.claim, true), dupText(r.partNo, false), r.orderDate || r.shipDate || ""].join("|");
}

/** Tracking # as compared: blank when there's none or Excel cut it. */
function dupTracking(t: string): string {
  const s = String(t ?? "").trim();
  return !s || isCutByExcel(s) ? "" : s.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** A saved file part, as the duplicate check reads it. */
export interface SavedFilePart {
  distributor: StockDistributor;
  claimNo: string;
  partNo: string;
  orderDate: string | null;
  shipDate: string | null;
  trackingNo: string;
}

export interface ImportRowCheck {
  /** new = saved by this upload; saved = already on the report; twice = the same row again in this file (skipped); nopart = no part #. */
  result: "new" | "saved" | "twice" | "nopart";
  /** Key the new row is saved with (the database refuses a key twice, e.g. two people uploading at once). */
  key: string | null;
  /** Already saved, under this other distributor. */
  savedAs: StockDistributor | null;
  /** Line of the first row in this file with the same claim, part # and date. */
  sameAsLine: number | null;
  /** That other row can't be told apart (tracking # blank or cut by Excel), so this is counted as another part. */
  unsure: boolean;
}

/**
 * Which rows of a file are new. Per claim + part # + date: rows already saved are
 * matched by tracking # first (when both have a readable one), then by count; only
 * the rest are new. `addAnyway` = lines the user said to add although they look
 * like the same row twice.
 */
export function checkImportRows(
  distributor: StockDistributor,
  rows: Array<Pick<ParsedImportRow, "line" | "claim" | "partNo" | "orderDate" | "shipDate" | "trackingNo">>,
  saved: SavedFilePart[],
  savedKeys: Set<string>,
  addAnyway: Set<number> = new Set(),
): ImportRowCheck[] {
  const out: ImportRowCheck[] = rows.map(() => ({ result: "nopart", key: null, savedAs: null, sameAsLine: null, unsure: false }));
  const savedByBase = new Map<string, Array<{ track: string; distributor: StockDistributor; used: boolean }>>();
  for (const s of saved) {
    const base = importDupBase({ claim: s.claimNo, partNo: s.partNo, orderDate: s.orderDate, shipDate: s.shipDate });
    savedByBase.set(base, [...(savedByBase.get(base) ?? []), { track: dupTracking(s.trackingNo), distributor: s.distributor, used: false }]);
  }
  // This file's parts, per claim + part # + date (file order).
  const units = new Map<string, Array<{ i: number; track: string }>>();
  rows.forEach((r, i) => {
    if (!String(r.partNo ?? "").trim()) return;
    const base = importDupBase(r);
    const track = dupTracking(r.trackingNo);
    const group = units.get(base) ?? [];
    if (track && group.some((u) => u.track === track) && !addAnyway.has(r.line)) {
      out[i] = { result: "twice", key: null, savedAs: null, sameAsLine: rows[group.find((u) => u.track === track)!.i].line, unsure: false };
      return;
    }
    if (group.length) out[i].sameAsLine = rows[group[0].i].line;
    out[i].unsure = group.length > 0 && (!track || group.some((u) => !u.track));
    group.push({ i, track });
    units.set(base, group);
  });
  const used = new Set(savedKeys);
  for (const [base, group] of units) {
    const pool = savedByBase.get(base) ?? [];
    const match = (u: { i: number }, s: { distributor: StockDistributor; used: boolean }) => {
      s.used = true;
      out[u.i].result = "saved";
      out[u.i].savedAs = s.distributor !== distributor ? s.distributor : null;
    };
    const open = () => group.filter((u) => out[u.i].result === "nopart");
    // 1. Same readable tracking #. 2. A readable one vs a saved part saved without one. 3. No readable tracking #: by count.
    for (const u of open()) { if (!u.track) continue; const s = pool.find((p) => !p.used && p.track === u.track); if (s) match(u, s); }
    for (const u of open()) { if (!u.track) continue; const s = pool.find((p) => !p.used && !p.track); if (s) match(u, s); }
    for (const u of open()) { if (u.track) continue; const s = pool.find((p) => !p.used); if (s) match(u, s); }
    for (const u of open()) {
      let n = 1;
      while (used.has(`${base}|${n}`)) n++;
      used.add(`${base}|${n}`);
      out[u.i].result = "new";
      out[u.i].key = `${base}|${n}`;
    }
  }
  // A repeat that was added anyway on an earlier upload is "already saved", not "twice".
  rows.forEach((r, i) => {
    if (out[i].result !== "twice") return;
    const s = (savedByBase.get(importDupBase(r)) ?? []).find((p) => !p.used && p.track === dupTracking(r.trackingNo));
    if (s) {
      s.used = true;
      out[i] = { ...out[i], result: "saved", savedAs: s.distributor !== distributor ? s.distributor : null };
    }
  });
  return out;
}

// ── Row mapping (page loader + snapshot job) ─────────────────────────────

/** A parts row (with tickets(ticket_no, location)) as the rules read it. */
export function mapAhsStockPart(p: any): AhsStockPart {
  return {
    id: p.id,
    ticketId: p.ticket_id ?? null,
    ticketNo: p.tickets?.ticket_no ?? "",
    location: branchLabel(p.tickets?.location),
    partNo: p.part_no ?? "",
    description: p.part_desc ?? "",
    partDist: p.part_dist ?? "",
    status: p.status ?? "",
    quantity: Number(p.quantity ?? 0),
    price: Number(p.part_price ?? 0),
    invoiceNo: p.invoice_no ?? "",
    invoiceDate: p.invoice_date ?? null,
    poDate: p.po_date ?? null,
    receivedDate: p.received_date ?? null,
  };
}

/** A stock_deduction_import_rows row (with tickets(ticket_no, location)) as the rules read it. */
export function mapImportRow(r: any): ImportRow {
  return {
    id: r.id,
    importId: r.import_id,
    distributor: r.distributor as StockDistributor,
    claimNo: r.claim_no ?? "",
    ticketId: r.ticket_id ?? null,
    ticketNo: r.tickets?.ticket_no ?? r.ticket_no ?? "",
    location: branchLabel(r.tickets?.location),
    partNo: r.part_no ?? "",
    description: r.part_desc ?? "",
    supplier: r.supplier ?? "",
    invoiceNo: r.invoice_no ?? "",
    orderDate: r.order_date ?? null,
    shipDate: r.ship_date ?? null,
    dueDate: r.due_date ?? null,
    trackingNo: r.tracking_no ?? "",
    qty: Number(r.qty ?? 1),
    price: r.price == null ? null : Number(r.price),
    coreCharged: r.core_charged ?? "",
    status: r.status,
    statusByName: r.status_by_name ?? null,
    statusAt: r.status_at ?? null,
  };
}
