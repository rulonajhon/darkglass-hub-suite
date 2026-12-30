/**
 * Logistics → Stock Deduction — reads and writes (migration 0538). The rules
 * live in src/lib/stockDeduction.ts. Parts and tickets are only read here;
 * writes go to the stock_deduction_* tables.
 *
 * Until 0538 is run, the page still works from the parts alone (default
 * windows, no imports / decisions / snapshots) and says the tables are missing.
 */
import { supabase } from "./client";
import { branchLabel } from "@/lib/branchName";
import {
  DEFAULT_STOCK_SETTINGS,
  IN_STOCK_STATUSES,
  mapAhsStockPart,
  mapImportRow,
  ticketPartKey,
  type AhsStockPart,
  type ColumnMap,
  type ImportRow,
  type ImportRowStatus,
  type PartOrderLine,
  type SnapshotRow,
  type StockDistributor,
  type StockSettings,
} from "@/lib/stockDeduction";

const PAGE = 1000;

/** The 0538 tables aren't there yet (PostgREST "table not found" / Postgres "undefined table"). */
export function isMissingTableError(err: { code?: string; message?: string } | null | undefined): boolean {
  return !!err && (err.code === "PGRST205" || err.code === "42P01" || /could not find the table|does not exist/i.test(err.message ?? ""));
}

async function pageAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) throw Object.assign(new Error(error.message), { code: error.code });
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) return out;
  }
}

// ── Settings ─────────────────────────────────────────────────────────────

export interface StockSettingsRecord extends StockSettings {
  updatedByName: string | null;
  updatedAt: string | null;
  tablesMissing: boolean;
}

export async function getStockSettings(): Promise<StockSettingsRecord> {
  const { data, error } = await supabase
    .from("stock_deduction_settings")
    .select("marcone_days, encompass_days, squaretrade_days, goal_pct, updated_by_name, updated_at")
    .limit(1)
    .maybeSingle();
  if (error) {
    if (isMissingTableError(error)) return { ...DEFAULT_STOCK_SETTINGS, updatedByName: null, updatedAt: null, tablesMissing: true };
    throw new Error(error.message);
  }
  if (!data) return { ...DEFAULT_STOCK_SETTINGS, updatedByName: null, updatedAt: null, tablesMissing: false };
  return {
    days: { Marcone: data.marcone_days, Encompass: data.encompass_days, SquareTrade: data.squaretrade_days },
    goalPct: Number(data.goal_pct),
    updatedByName: data.updated_by_name ?? null,
    updatedAt: data.updated_at ?? null,
    tablesMissing: false,
  };
}

export async function saveStockSettings(s: StockSettings, by: { profileId: string | null; name: string | null }): Promise<void> {
  const { error } = await supabase.from("stock_deduction_settings").upsert(
    {
      marcone_days: s.days.Marcone,
      encompass_days: s.days.Encompass,
      squaretrade_days: s.days.SquareTrade,
      goal_pct: s.goalPct,
      updated_by: by.profileId,
      updated_by_name: by.name,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "company_id" },
  );
  if (error) throw new Error(error.code === "42501" ? "Only a Parts Manager or Admin can change these settings." : error.message);
}

// ── Page data ────────────────────────────────────────────────────────────

export interface StockDecision {
  itemKey: string;
  decision: string;
  note: string;
  decidedByName: string | null;
  decidedAt: string | null;
}

export interface StockImport {
  id: string;
  distributor: StockDistributor;
  fileName: string;
  columnMap: ColumnMap;
  rowCount: number;
  addedCount: number;
  skippedCount: number;
  uploadedByName: string | null;
  uploadedAt: string;
}

export interface StockPageData {
  parts: AhsStockPart[];
  importRows: ImportRow[];
  ahsKeysOnFileTickets: Set<string>;
  /** AHS status of the part line a file row matches (same ticket + part #). */
  ahsStatusOnFileTickets: Map<string, string>;
  decisions: Map<string, StockDecision>;
  imports: StockImport[];
  /** dedupe_key of every saved file row — a new row never takes one of these (see checkImportRows). */
  savedDedupeKeys: Set<string>;
  tablesMissing: boolean;
}

const PART_COLUMNS = "id, ticket_id, part_no, part_desc, part_dist, status, quantity, part_price, invoice_no, invoice_date, po_date, received_date, tickets!inner(ticket_no, location)";
const IMPORT_ROW_COLUMNS =
  "id, import_id, distributor, claim_no, ticket_id, ticket_no, part_no, part_desc, supplier, invoice_no, order_date, ship_date, due_date, tracking_no, qty, price, core_charged, status, status_by_name, status_at, dedupe_key, tickets(ticket_no, location)";

export async function loadStockPageData(): Promise<StockPageData> {
  const partsPromise = pageAll<any>((from, to) =>
    supabase
      .from("parts")
      .select(PART_COLUMNS)
      .in("status", [...IN_STOCK_STATUSES])
      .or("part_dist.ilike.*marcone*,part_dist.ilike.*encompass*,part_dist.ilike.*square*")
      .order("id")
      .range(from, to),
  );

  let tablesMissing = false;
  const tolerant = async <T,>(p: Promise<T[]>): Promise<T[]> => {
    try {
      return await p;
    } catch (err: any) {
      if (isMissingTableError(err)) { tablesMissing = true; return []; }
      throw err;
    }
  };
  const [partRows, importRowRecords, decisionRows, importRecords] = await Promise.all([
    partsPromise,
    tolerant(pageAll<any>((from, to) => supabase.from("stock_deduction_import_rows").select(IMPORT_ROW_COLUMNS).order("created_at").order("id").range(from, to))),
    tolerant(pageAll<any>((from, to) => supabase.from("stock_deduction_decisions").select("item_key, decision, note, decided_by_name, decided_at").range(from, to))),
    tolerant(pageAll<any>((from, to) => supabase.from("stock_deduction_imports").select("id, distributor, file_name, column_map, row_count, added_count, skipped_count, uploaded_by_name, uploaded_at").order("uploaded_at", { ascending: false }).range(from, to))),
  ]);

  const importRows = importRowRecords.map(mapImportRow);
  const rowsPerImport = new Map<string, number>();
  for (const r of importRows) rowsPerImport.set(r.importId, (rowsPerImport.get(r.importId) ?? 0) + 1);
  const ticketIds = [...new Set(importRows.map((r) => r.ticketId).filter(Boolean))] as string[];
  const ahsKeysOnFileTickets = new Set<string>();
  const ahsStatusOnFileTickets = new Map<string, string>();
  for (let i = 0; i < ticketIds.length; i += 100) {
    const { data, error } = await supabase.from("parts").select("ticket_id, part_no, status").in("ticket_id", ticketIds.slice(i, i + 100));
    if (error) throw new Error(error.message);
    for (const p of data ?? []) {
      const k = ticketPartKey(p.ticket_id, p.part_no);
      ahsKeysOnFileTickets.add(k);
      if (!ahsStatusOnFileTickets.has(k)) ahsStatusOnFileTickets.set(k, p.status ?? "");
    }
  }

  return {
    parts: partRows.map(mapAhsStockPart),
    importRows,
    ahsKeysOnFileTickets,
    ahsStatusOnFileTickets,
    decisions: new Map(
      decisionRows.map((d) => [d.item_key, { itemKey: d.item_key, decision: d.decision ?? "", note: d.note ?? "", decidedByName: d.decided_by_name ?? null, decidedAt: d.decided_at ?? null }]),
    ),
    imports: importRecords.map((r) => ({
      id: r.id,
      distributor: r.distributor,
      fileName: r.file_name ?? "",
      columnMap: (r.column_map ?? {}) as ColumnMap,
      rowCount: r.row_count ?? 0,
      // The parts really saved (the database may have refused some as already saved).
      addedCount: tablesMissing ? r.added_count ?? 0 : rowsPerImport.get(r.id) ?? 0,
      skippedCount: tablesMissing ? r.skipped_count ?? 0 : Math.max(0, (r.row_count ?? 0) - (rowsPerImport.get(r.id) ?? 0)),
      uploadedByName: r.uploaded_by_name ?? null,
      uploadedAt: r.uploaded_at,
    })),
    savedDedupeKeys: new Set(importRowRecords.map((r) => String(r.dedupe_key ?? ""))),
    tablesMissing,
  };
}

/**
 * Part lines with these part #s and a PO date on/after `since` (any
 * distributor, any status) — for "Used 90 days", "Used at" and "Ordered
 * despite stock".
 */
export async function loadPartLinesFor(partNos: string[], since: string): Promise<PartOrderLine[]> {
  const unique = [...new Set(partNos.map((p) => p.trim()).filter(Boolean))];
  const out: PartOrderLine[] = [];
  for (let i = 0; i < unique.length; i += 80) {
    const rows = await pageAll<any>((from, to) =>
      supabase
        .from("parts")
        .select("id, ticket_id, part_no, part_desc, part_dist, status, po_date, quantity, part_price, tickets!inner(ticket_no, location)")
        .in("part_no", unique.slice(i, i + 80))
        .gte("po_date", since)
        .order("id")
        .range(from, to),
    );
    for (const r of rows) {
      out.push({
        id: r.id,
        ticketId: r.ticket_id ?? null,
        ticketNo: r.tickets?.ticket_no ?? "",
        location: branchLabel(r.tickets?.location),
        partNo: r.part_no ?? "",
        description: r.part_desc ?? "",
        partDist: r.part_dist ?? "",
        status: r.status ?? "",
        poDate: r.po_date ?? null,
        quantity: Number(r.quantity ?? 0),
        price: Number(r.part_price ?? 0),
      });
    }
  }
  return out;
}

/** Snapshots on/after `since` (empty until 0538 is run). */
export async function loadSnapshots(since: string): Promise<SnapshotRow[]> {
  try {
    const rows = await pageAll<any>((from, to) =>
      supabase
        .from("stock_deduction_snapshots")
        .select("snap_date, item_key, distributor, location, part_no, status, qty, amount")
        .gte("snap_date", since)
        .order("snap_date")
        .order("item_key")
        .range(from, to),
    );
    return rows.map((r) => ({
      snapDate: r.snap_date,
      itemKey: r.item_key,
      distributor: r.distributor,
      location: r.location ?? "",
      partNo: r.part_no ?? "",
      status: r.status ?? "",
      qty: Number(r.qty ?? 0),
      amount: Number(r.amount ?? 0),
    }));
  } catch (err: any) {
    if (isMissingTableError(err)) return [];
    throw err;
  }
}

/** Current AHS status of these parts (ones that left stock this month). */
export async function getPartStatuses(partIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < partIds.length; i += 150) {
    const { data, error } = await supabase.from("parts").select("id, status").in("id", partIds.slice(i, i + 150));
    if (error) throw new Error(error.message);
    for (const p of data ?? []) out.set(p.id, p.status ?? "");
  }
  return out;
}

// ── Writes ───────────────────────────────────────────────────────────────

export async function saveStockDecisions(
  list: { itemKey: string; decision: string; note: string }[],
  by: { profileId: string | null; name: string | null },
): Promise<void> {
  if (!list.length) return;
  const now = new Date().toISOString();
  const rows = list.map((d) => ({
    item_key: d.itemKey,
    part_id: d.itemKey.startsWith("part:") ? d.itemKey.slice(5) : null,
    import_row_id: d.itemKey.startsWith("import:") ? d.itemKey.slice(7) : null,
    decision: d.decision,
    note: d.note,
    decided_by: by.profileId,
    decided_by_name: by.name,
    decided_at: now,
  }));
  const { error } = await supabase.from("stock_deduction_decisions").upsert(rows, { onConflict: "company_id,item_key" });
  if (error) throw new Error(error.message);
}

export async function setImportRowStatus(id: string, status: ImportRowStatus, byName: string | null): Promise<void> {
  const { error } = await supabase
    .from("stock_deduction_import_rows")
    .update({ status, status_by_name: byName, status_at: new Date().toISOString() })
    .eq("id", id);
  if (error) throw new Error(error.message);
}

/** Ticket #s that exist → their id and branch (RLS keeps it to the company). */
export async function findTicketsByNumbers(numbers: string[]): Promise<Map<string, { id: string; location: string }>> {
  const unique = [...new Set(numbers.filter(Boolean))];
  const out = new Map<string, { id: string; location: string }>();
  for (let i = 0; i < unique.length; i += 150) {
    const { data, error } = await supabase.from("tickets").select("id, ticket_no, location").in("ticket_no", unique.slice(i, i + 150));
    if (error) throw new Error(error.message);
    for (const t of data ?? []) out.set(t.ticket_no, { id: t.id, location: branchLabel(t.location) });
  }
  return out;
}

export interface NewImportRow {
  claim_no: string | null;
  ticket_id: string | null;
  ticket_no: string | null;
  part_no: string;
  part_desc: string | null;
  supplier: string | null;
  invoice_no: string | null;
  order_date: string | null;
  ship_date: string | null;
  due_date: string | null;
  tracking_no: string | null;
  qty: number;
  price: number | null;
  core_charged: string | null;
  dedupe_key: string;
}

/**
 * Saves the upload and its new rows; a row whose key is already saved (someone
 * uploaded the same file a moment ago) is refused by the database. Returns how
 * many were really added — an upload that added nothing is removed again.
 */
export async function createStockImport(input: {
  distributor: StockDistributor;
  fileName: string;
  columnMap: ColumnMap;
  rowCount: number;
  skippedCount: number;
  rows: NewImportRow[];
  by: { profileId: string | null; name: string | null };
}): Promise<{ importId: string; added: number }> {
  const { data, error } = await supabase
    .from("stock_deduction_imports")
    .insert({
      distributor: input.distributor,
      file_name: input.fileName,
      column_map: input.columnMap,
      row_count: input.rowCount,
      added_count: input.rows.length,
      skipped_count: input.skippedCount,
      uploaded_by: input.by.profileId,
      uploaded_by_name: input.by.name,
    })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  const importId = data.id as string;
  let added = 0;
  for (let i = 0; i < input.rows.length; i += 500) {
    const chunk = input.rows.slice(i, i + 500).map((r) => ({ ...r, import_id: importId, distributor: input.distributor }));
    const { data: inserted, error: rowErr } = await supabase.from("stock_deduction_import_rows").upsert(chunk, { onConflict: "company_id,dedupe_key", ignoreDuplicates: true }).select("id");
    if (rowErr) {
      await supabase.from("stock_deduction_imports").delete().eq("id", importId);
      throw new Error(rowErr.message);
    }
    added += inserted?.length ?? 0;
  }
  if (!added) await supabase.from("stock_deduction_imports").delete().eq("id", importId);
  return { importId, added };
}

/** Undo an upload: its rows (and their decisions) go with it. */
export async function deleteStockImport(id: string): Promise<void> {
  const { error } = await supabase.from("stock_deduction_imports").delete().eq("id", id);
  if (error) throw new Error(error.message);
}
