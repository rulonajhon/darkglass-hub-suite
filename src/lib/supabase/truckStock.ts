/**
 * Supabase service for Truck Stock (per-branch in-house inventory).
 *
 * Backs the Parts → Truck Stock page and the in-house counts shown by the
 * Marcone Lookup button on Part Transaction. All rows are company-scoped
 * by RLS; the `truck_stock_set_company` trigger auto-stamps company_id on
 * insert from the caller's profile.
 */

import { supabase } from "./client";
import { allocateOnEbay, availableAfterEbay, ebayPartFirst, getOnEbayCounts } from "./truckStockEbay";
import { branchMatchKey } from "@/lib/branchName";

/** The workbook's Status list (truckStockOptions.ts, migration 0461) + missing (0478); in_use is from before it — kept, not offered. */
export type TruckStockStatus = "in_stock" | "in_use" | "sold" | "ebay" | "b2b" | "return" | "ticket" | "used" | "missing";

const STATUS_CODES: readonly TruckStockStatus[] = ["in_stock", "in_use", "sold", "ebay", "b2b", "return", "ticket", "used", "missing"];

/** A saved code or the workbook's own wording ("IN STOCK", "In Use", "Ebay", "B2B" …) → its code; anything else is in stock. */
export function toTruckStockStatus(value: unknown): TruckStockStatus {
  const v = String(value ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  return (STATUS_CODES as readonly string[]).includes(v) ? (v as TruckStockStatus) : "in_stock";
}

export type TruckStockRow = {
  id: string;
  branch: string;
  partNo: string;
  description: string;
  manufacturer: string;
  quantity: number;
  storageLocation: string;
  notes: string;
  status: TruckStockStatus;
  /** Status set by the database from eBay listings (migration 0482) — read only, never sent. */
  statusAutoEbay?: boolean;
  /** Cost of one unit (migration 0504). null = not entered; undefined = the column isn't there yet (never sent then). */
  unitCost?: number | null;
  createdAt?: string;
  updatedAt?: string;
};

function fromDb(r: any): TruckStockRow {
  return {
    id: r.id,
    branch: r.branch ?? "",
    partNo: r.part_no ?? "",
    description: r.description ?? "",
    manufacturer: r.manufacturer ?? "",
    quantity: Number(r.quantity ?? 0),
    storageLocation: r.storage_location ?? "",
    notes: r.notes ?? "",
    status: toTruckStockStatus(r.status),
    statusAutoEbay: r.status_auto_ebay === true,
    unitCost: "unit_cost" in r ? (r.unit_cost === null || r.unit_cost === undefined ? null : Number(r.unit_cost)) : undefined,
    createdAt: r.created_at ?? undefined,
    updatedAt: r.updated_at ?? undefined,
  };
}

function toDb(row: TruckStockRow): Record<string, unknown> {
  return {
    branch: row.branch.trim(),
    part_no: row.partNo.trim(),
    description: row.description?.trim() || null,
    manufacturer: row.manufacturer?.trim() || null,
    quantity: Number.isFinite(row.quantity) ? Math.max(0, Math.trunc(row.quantity)) : 0,
    storage_location: row.storageLocation?.trim() || null,
    notes: row.notes?.trim() || null,
    status: toTruckStockStatus(row.status),
    // Only once migration 0504 is in (the row came back with unit_cost), so saves never fail before it.
    ...(row.unitCost !== undefined ? { unit_cost: row.unitCost === null || !Number.isFinite(row.unitCost) ? null : Math.max(0, Math.round(row.unitCost * 100) / 100) } : {}),
  };
}

/** One line of a stock row's history (migration 0464 — written by the database on every add / change / delete). */
export type TruckStockHistoryEntry = {
  id: string;
  action: "added" | "changed" | "deleted";
  /** status · description · manufacturer · quantity · storage_location · notes · branch · part_no */
  field: string | null;
  before: string | null;
  after: string | null;
  /** Who did it — null when nobody was signed in (shown as "System"). */
  byName: string | null;
  at: string;
};

/** A stock row's history, newest first. Throws "Run migration 0464…" until that's run. */
export async function getTruckStockHistory(truckStockId: string): Promise<TruckStockHistoryEntry[]> {
  const { data, error } = await supabase
    .from("truck_stock_history")
    .select("id, action, field, before_value, after_value, changed_by_name, changed_at")
    .eq("truck_stock_id", truckStockId)
    .order("changed_at", { ascending: false })
    .limit(500);
  if (error) {
    if (/truck_stock_history|schema cache|does not exist/i.test(error.message)) throw new Error("Run migration 0464_truck_stock_history.sql in Supabase to start recording changes.");
    throw new Error(error.message);
  }
  return (data ?? []).map((r: any) => ({
    id: r.id,
    action: r.action,
    field: r.field ?? null,
    before: r.before_value ?? null,
    after: r.after_value ?? null,
    byName: r.changed_by_name ?? null,
    at: r.changed_at,
  }));
}

/** All truck stock rows for the caller's company, ordered by branch then part. */
export async function getTruckStock(): Promise<TruckStockRow[]> {
  // Supabase caps a single SELECT at 1000 rows by default. The inventory
  // workbook seeds ~7k rows, so we page through with explicit range()
  // calls until the server returns less than a full page.
  const pageSize = 1000;
  const page = (from: number) =>
    supabase
      .from("truck_stock")
      .select("*")
      .order("branch", { ascending: true })
      .order("part_no", { ascending: true })
      .order("id", { ascending: true })
      .range(from, from + pageSize - 1);
  // Fast path: count first, then fetch every page at once (not one after another).
  const { count, error: countError } = await supabase.from("truck_stock").select("id", { count: "exact", head: true });
  if (!countError && typeof count === "number") {
    const pages = Math.max(1, Math.ceil(count / pageSize));
    const results = await Promise.all(Array.from({ length: pages }, (_, i) => page(i * pageSize)));
    const failed = results.find((r) => r.error);
    if (!failed) {
      const all = results.flatMap((r) => (r.data ?? []).map(fromDb));
      // Rows added while loading spill past the counted pages: fetch the rest one by one.
      for (let from = pages * pageSize; (results[results.length - 1].data ?? []).length === pageSize; from += pageSize) {
        const { data, error } = await page(from);
        if (error) throw new Error(error.message);
        all.push(...(data ?? []).map(fromDb));
        if ((data ?? []).length < pageSize) break;
      }
      return all;
    }
  }
  const all: TruckStockRow[] = [];
  for (let from = 0; ; from += pageSize) {
    const to = from + pageSize - 1;
    const { data, error } = await supabase
      .from("truck_stock")
      .select("*")
      .order("branch", { ascending: true })
      .order("part_no", { ascending: true })
      .range(from, to);
    if (error) {
      console.error("getTruckStock error:", error.message);
      throw new Error(error.message);
    }
    const chunk = (data ?? []).map(fromDb);
    all.push(...chunk);
    if (chunk.length < pageSize) break;
  }
  return all;
}

/** Insert (no uuid id) or update (uuid id) a single row; returns the saved row. */
/** One row as it is now — e.g. after the database changed its Status (eBay listing). */
export async function getTruckStockRowById(id: string): Promise<TruckStockRow | null> {
  const { data, error } = await supabase.from("truck_stock").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? fromDb(data) : null;
}

export async function upsertTruckStockRow(row: TruckStockRow): Promise<TruckStockRow> {
  const payload = toDb(row);
  const isUuid = /^[0-9a-f-]{36}$/i.test(row.id);
  if (isUuid) {
    const { data, error } = await supabase
      .from("truck_stock")
      .update(payload)
      .eq("id", row.id)
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return fromDb(data);
  }

  // No uuid id: try to find an existing (branch, part_no) row and bump it
  // instead of creating a duplicate (the DB also enforces uniqueness, but
  // doing it here lets us return the merged result cleanly).
  const { data: existing } = await supabase
    .from("truck_stock")
    .select("id")
    .ilike("branch", row.branch.trim())
    .ilike("part_no", row.partNo.trim())
    .maybeSingle();
  if (existing?.id) {
    const { data, error } = await supabase
      .from("truck_stock")
      .update(payload)
      .eq("id", existing.id)
      .select("*")
      .single();
    if (error) throw new Error(error.message);
    return fromDb(data);
  }

  const { data, error } = await supabase
    .from("truck_stock")
    .insert(payload)
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return fromDb(data);
}

export async function deleteTruckStockRow(id: string): Promise<void> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  const { error } = await supabase.from("truck_stock").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

/** Gives rows a new part number (Import: a look-alike takes the file's tidier spelling). Run before the upsert that then hits them. */
export async function renameTruckStockRows(renames: Array<{ id: string; partNo: string }>): Promise<void> {
  for (let i = 0; i < renames.length; i += 10) {
    const results = await Promise.all(
      renames
        .slice(i, i + 10)
        .filter((r) => /^[0-9a-f-]{36}$/i.test(r.id))
        .map((r) => supabase.from("truck_stock").update({ part_no: r.partNo.trim() }).eq("id", r.id)),
    );
    const failed = results.find((r) => r.error);
    if (failed?.error) throw new Error(failed.error.message);
  }
}

/** Deletes many rows (Clear first: parts at the branch that aren't in the file), 200 ids per request. */
export async function deleteTruckStockRows(ids: string[]): Promise<void> {
  const valid = ids.filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  for (let i = 0; i < valid.length; i += 200) {
    const { error } = await supabase.from("truck_stock").delete().in("id", valid.slice(i, i + 200));
    if (error) throw new Error(error.message);
  }
}

/**
 * Find in-house stock for a specific part number across all branches.
 *
 * Used by the Marcone Lookup button on the Part Transaction page so the
 * tech can see whether anyone else in the company already has the part
 * before placing a new PO. Returns an empty array if nothing matches —
 * never throws on a missing part. Quantities are what's available: units
 * Listed on eBay (0477) are left out.
 */
export async function findTruckStockForPart(partNo: string): Promise<TruckStockRow[]> {
  const trimmed = partNo.trim();
  if (!trimmed) return [];
  const { data, error } = await supabase
    .from("truck_stock")
    .select("*")
    .ilike("part_no", trimmed)
    .gt("quantity", 0)
    .eq("status", "in_stock")
    .order("quantity", { ascending: false });
  if (error) {
    console.warn("findTruckStockForPart error:", error.message);
    return [];
  }
  return availableAfterEbay((data ?? []).map(fromDb));
}


/**
 * Bulk insert / update truck_stock rows in chunks. Used by the Import
 * button on the Truck Stock page (src/lib/truckStockFile.ts plans the rows).
 *
 * Uses Postgres upsert on (company_id, branch, part_no) so a row that
 * already exists is overwritten with the given values instead of erroring
 * on the unique constraint.
 */
export async function bulkUpsertTruckStock(
  rows: Array<Omit<TruckStockRow, "id" | "updatedAt">>,
  options: { chunkSize?: number; onProgress?: (done: number, total: number) => void } = {},
): Promise<{ inserted: number; errors: string[] }> {
  const chunkSize = options.chunkSize ?? 500;
  const total = rows.length;
  let inserted = 0;
  const errors: string[] = [];

  for (let i = 0; i < total; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize).map((r) => ({
      branch: r.branch.trim(),
      part_no: r.partNo.trim(),
      description: r.description?.trim() || null,
      manufacturer: r.manufacturer?.trim() || null,
      quantity: Number.isFinite(r.quantity) ? Math.max(0, Math.trunc(r.quantity)) : 0,
      storage_location: r.storageLocation?.trim() || null,
      notes: r.notes?.trim() || null,
      status: toTruckStockStatus(r.status),
    }));
    const { error, count } = await supabase
      .from("truck_stock")
      .upsert(chunk, { onConflict: "company_id,branch,part_no", count: "exact" });
    if (error) {
      errors.push(`Chunk ${i / chunkSize + 1}: ${error.message}`);
    } else if (typeof count === "number") {
      inserted += count;
    } else {
      inserted += chunk.length;
    }
    options.onProgress?.(Math.min(i + chunkSize, total), total);
  }
  return { inserted, errors };
}


/**
 * A part used on a ticket (truck_stock_used, migration 0422): what the
 * inventory workbook marks Used, kept apart from truck_stock so it never
 * counts as stock. Listed under "Used" on the Truck Stock page.
 */
export type TruckStockUsedRow = {
  id: string;
  branch: string;
  partNo: string;
  /** "" when the sheet gave none. */
  ticketNo: string;
  quantity: number;
  /** yyyy-mm-dd, or "". */
  usedDate: string;
  tech: string;
  storageLocation: string;
  description: string;
  notes: string;
  createdAt?: string;
};

function usedFromDb(r: any): TruckStockUsedRow {
  return {
    id: r.id,
    branch: r.branch ?? "",
    partNo: r.part_no ?? "",
    ticketNo: r.ticket_no ?? "",
    quantity: Number(r.quantity ?? 0),
    usedDate: r.used_date ?? "",
    tech: r.tech ?? "",
    storageLocation: r.storage_location ?? "",
    description: r.description ?? "",
    notes: r.notes ?? "",
    createdAt: r.created_at ?? undefined,
  };
}

/** Every used row for the caller's company, newest use first. Throws when migration 0422 hasn't been run. */
export async function getTruckStockUsed(): Promise<TruckStockUsedRow[]> {
  const pageSize = 1000;
  const all: TruckStockUsedRow[] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from("truck_stock_used")
      .select("*")
      .order("used_date", { ascending: false, nullsFirst: false })
      .order("branch", { ascending: true })
      .order("part_no", { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw new Error(error.message);
    const chunk = (data ?? []).map(usedFromDb);
    all.push(...chunk);
    if (chunk.length < pageSize) break;
  }
  return all;
}

/** Insert / update used rows (Import), on (company_id, branch, part_no, ticket_no), 500 per request. */
export async function bulkUpsertTruckStockUsed(
  rows: Array<Omit<TruckStockUsedRow, "id" | "createdAt">>,
  onProgress?: (done: number, total: number) => void,
): Promise<{ errors: string[] }> {
  const errors: string[] = [];
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500).map((r) => ({
      branch: r.branch.trim(),
      part_no: r.partNo.trim(),
      ticket_no: r.ticketNo.trim(),
      quantity: Number.isFinite(r.quantity) ? Math.max(0, Math.trunc(r.quantity)) : 1,
      used_date: r.usedDate || null,
      tech: r.tech.trim() || null,
      storage_location: r.storageLocation.trim() || null,
      description: r.description.trim() || null,
      notes: r.notes.trim() || null,
    }));
    const { error } = await supabase.from("truck_stock_used").upsert(chunk, { onConflict: "company_id,branch,part_no,ticket_no" });
    if (error) errors.push(`Used chunk ${i / 500 + 1}: ${error.message}`);
    onProgress?.(Math.min(i + 500, rows.length), rows.length);
  }
  return { errors };
}

/**
 * Revert Used: the part wasn't used after all. The units go back on the
 * branch's row as IN STOCK (a row left at 0 under another status takes them
 * back as IN STOCK; no row → added again), then the Used line is removed.
 * A row with units under another status (SOLD, EBAY …) is left alone and
 * nothing changes. The part's status on the ticket itself is not touched.
 */
export async function revertTruckStockUsed(row: TruckStockUsedRow): Promise<{ ok: true; quantity: number } | { ok: false; message: string }> {
  const qty = Math.max(0, Math.trunc(row.quantity));
  if (qty > 0) {
    const stock = await truckStockRowFor(row.branch, row.partNo);
    if (stock && stock.status !== "in_stock" && stock.quantity > 0) {
      return { ok: false, message: `${row.partNo} at ${row.branch} has ${stock.quantity} under another status — change that row first.` };
    }
    if (stock) {
      const patch: Record<string, unknown> = { quantity: stock.quantity + qty, status: "in_stock" };
      if (!stock.storageLocation.trim() && row.storageLocation.trim()) patch.storage_location = row.storageLocation.trim();
      const { data, error } = await supabase.from("truck_stock").update(patch).eq("id", stock.id).eq("quantity", stock.quantity).select("id");
      if (error) throw new Error(error.message);
      if ((data ?? []).length === 0) return { ok: false, message: "That stock row changed just now. Try again." };
    } else {
      const res = await addPartToTruckStock({
        branch: row.branch,
        partNo: row.partNo,
        qty,
        description: row.description,
        storageLocation: row.storageLocation,
        notes: `Reverted from Used${row.ticketNo ? ` (ticket ${row.ticketNo})` : ""}`,
      });
      if (res.outcome === "blocked") return { ok: false, message: `${row.partNo} at ${row.branch} is under another status — change that row first.` };
    }
  }
  const { error } = await supabase.from("truck_stock_used").delete().eq("id", row.id);
  if (error) throw new Error(`back on stock, but the Used line couldn't be removed (${error.message})`);
  return { ok: true, quantity: qty };
}

export async function deleteTruckStockUsedRow(id: string): Promise<void> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return;
  const { error } = await supabase.from("truck_stock_used").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

// ---------- Missing list (migration 0478) ----------

/** Units that couldn't be found: off the stock row until Found puts them back. */
export type TruckStockMissingRow = {
  id: string;
  truckStockId: string | null;
  branch: string;
  partNo: string;
  quantity: number;
  description: string;
  storageLocation: string;
  notes: string;
  source: "manual" | "import";
  reportedAt: string;
  reportedByName: string;
  /** null while still missing. */
  foundAt: string | null;
  foundByName: string;
};

export type NewTruckStockMissing = Pick<TruckStockMissingRow, "truckStockId" | "branch" | "partNo" | "quantity" | "description" | "storageLocation" | "notes">;

function missingFromDb(r: any): TruckStockMissingRow {
  return {
    id: r.id,
    truckStockId: r.truck_stock_id ?? null,
    branch: r.branch ?? "",
    partNo: r.part_no ?? "",
    quantity: Number(r.quantity ?? 0),
    description: r.description ?? "",
    storageLocation: r.storage_location ?? "",
    notes: r.notes ?? "",
    source: r.source === "import" ? "import" : "manual",
    reportedAt: r.reported_at ?? "",
    reportedByName: r.reported_by_name ?? "",
    foundAt: r.found_at ?? null,
    foundByName: r.found_by_name ?? "",
  };
}

/** True when migration 0478 (the Missing list / MISSING status) hasn't been run yet. */
export function isMissingListMigrationMissing(message: string): boolean {
  return /truck_stock_missing|truck_stock_status_check|schema cache/i.test(message);
}

/** Every Missing entry (open and found), newest first. Throws until migration 0478 is run. */
export async function getTruckStockMissing(): Promise<TruckStockMissingRow[]> {
  const all: TruckStockMissingRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("truck_stock_missing")
      .select("*")
      .order("reported_at", { ascending: false })
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    all.push(...(data ?? []).map(missingFromDb));
    if ((data ?? []).length < 1000) return all;
  }
}

function missingToDb(m: NewTruckStockMissing, source: "manual" | "import") {
  return {
    truck_stock_id: m.truckStockId && /^[0-9a-f-]{36}$/i.test(m.truckStockId) ? m.truckStockId : null,
    branch: m.branch.trim(),
    part_no: m.partNo.trim(),
    quantity: Math.max(1, Math.trunc(m.quantity)),
    description: m.description?.trim() || null,
    storage_location: m.storageLocation?.trim() || null,
    notes: m.notes?.trim() || null,
    source,
  };
}

/** Put units on the Missing list (the caller takes them off the stock row). */
export async function addTruckStockMissing(m: NewTruckStockMissing): Promise<TruckStockMissingRow> {
  const { data, error } = await supabase.from("truck_stock_missing").insert(missingToDb(m, "manual")).select("*").single();
  if (error) throw new Error(error.message);
  return missingFromDb(data);
}

/** Found: the units go back on their stock row as IN STOCK (or the row is added again). Returns the row's new Qty. */
export async function markTruckStockMissingFound(id: string): Promise<number> {
  const { data, error } = await supabase.rpc("truck_stock_missing_found", { p_id: id });
  if (error) throw new Error(error.message);
  return Number(data ?? 0);
}

export async function deleteTruckStockMissing(id: string): Promise<void> {
  const { error } = await supabase.from("truck_stock_missing").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

/**
 * Import: the file's MISSING / LOST parts onto the Missing list. A part that
 * already has an open entry from an import gets the file's count (so the
 * same file twice doesn't double it); one reported by hand is left alone.
 */
export async function syncImportedMissing(lines: NewTruckStockMissing[]): Promise<{ added: number; updated: number }> {
  const key = (branch: string, partNo: string) => `${branch.toLowerCase().replace(/[^a-z0-9]/g, "")}\u0000${partNo.trim().toUpperCase()}`;
  const open = new Map<string, TruckStockMissingRow>();
  for (const m of await getTruckStockMissing()) if (!m.foundAt && !open.has(key(m.branch, m.partNo))) open.set(key(m.branch, m.partNo), m);
  const inserts: ReturnType<typeof missingToDb>[] = [];
  let updated = 0;
  for (const line of lines) {
    if (line.quantity < 1 || !line.branch.trim() || !line.partNo.trim()) continue;
    const have = open.get(key(line.branch, line.partNo));
    if (!have) {
      inserts.push(missingToDb(line, "import"));
      continue;
    }
    if (have.source !== "import" || have.quantity === line.quantity) continue;
    const { error } = await supabase.from("truck_stock_missing").update({ quantity: line.quantity }).eq("id", have.id);
    if (error) throw new Error(error.message);
    updated++;
  }
  for (let i = 0; i < inserts.length; i += 500) {
    const { error } = await supabase.from("truck_stock_missing").insert(inserts.slice(i, i + 500));
    if (error) throw new Error(error.message);
  }
  return { added: inserts.length, updated };
}

/** Which of `ticketNos` are tickets in the app (so the Used list only links those). */
export async function ticketNosInApp(ticketNos: string[]): Promise<Set<string>> {
  const found = new Set<string>();
  const unique = [...new Set(ticketNos.filter(Boolean))];
  for (let i = 0; i < unique.length; i += 200) {
    const { data, error } = await supabase.from("tickets").select("ticket_no").in("ticket_no", unique.slice(i, i + 200));
    if (error) throw new Error(error.message);
    (data ?? []).forEach((t: { ticket_no: string }) => found.add(t.ticket_no));
  }
  return found;
}

/**
 * Pull `qty` units of a part from a specific branch's truck stock.
 *
 * Called when the user clicks "Use from <branch>" on a Marcone Lookup
 * result inside Part Transaction — instead of buying from a distributor
 * we're shipping an existing in-house part to the customer. Decrement
 * is atomic on the row (Supabase update with the new value) so concurrent
 * pulls from two open tabs can't oversell stock; we re-read the row first
 * to validate quantity.
 *
 * Returns the new on-hand quantity for that row, or throws if the row
 * doesn't exist or there's not enough stock.
 */
export async function decrementTruckStock(args: {
  branch: string;
  partNo: string;
  qty: number;
}): Promise<{ newQuantity: number; storageLocation: string }> {
  const qty = Math.max(1, Math.trunc(args.qty || 1));
  const { data: row, error: readErr } = await supabase
    .from("truck_stock")
    .select("id, quantity, storage_location")
    .ilike("branch", args.branch.trim())
    .ilike("part_no", args.partNo.trim())
    .maybeSingle();
  if (readErr) throw new Error(readErr.message);
  if (!row) throw new Error(`No truck stock row for ${args.partNo} at ${args.branch}.`);
  const current = Number(row.quantity ?? 0);
  // Units Listed on eBay (0477) stay on the shelf but can't be pulled — this
  // branch's listings, matched to its rows the way a sale is (0481: "5304531011"
  // listed counts against "5304531011 HEATER").
  const onEbay = await onEbayForRow(row.id, args.branch, args.partNo, current);
  if (current - onEbay < qty) {
    throw new Error(
      onEbay > 0
        ? `Only ${current - onEbay} of ${args.partNo} available at ${args.branch} (${onEbay} listed on eBay); can't pull ${qty}.`
        : `Only ${current} of ${args.partNo} in stock at ${args.branch}; can't pull ${qty}.`,
    );
  }
  const next = current - qty;
  const { error: updErr } = await supabase
    .from("truck_stock")
    .update({ quantity: next })
    .eq("id", row.id);
  if (updErr) throw new Error(updErr.message);
  return { newQuantity: next, storageLocation: row.storage_location ?? "" };
}

/** Units of one stock row held by this branch's eBay listings (0 when that can't be read). */
async function onEbayForRow(rowId: string, branch: string, partNo: string, quantity: number): Promise<number> {
  try {
    const counts = await getOnEbayCounts();
    const prefix = `${branchMatchKey(branch)}|`;
    const here = new Map([...counts].filter(([k]) => k.startsWith(prefix)));
    if (here.size === 0) return 0;
    // The rows at this branch a listing could be for: this part # and "this part # + description".
    const first = (ebayPartFirst(partNo) || partNo.trim()).replace(/[%_\\]/g, "");
    const { data, error } = await supabase
      .from("truck_stock")
      .select("id, branch, part_no, quantity, status")
      .ilike("branch", branch.trim())
      .ilike("part_no", `${first}%`);
    if (error) throw new Error(error.message);
    const rows = (data ?? []).map((r: any) => ({ id: r.id, branch: r.branch ?? "", partNo: r.part_no ?? "", quantity: Number(r.quantity ?? 0), status: toTruckStockStatus(r.status) }));
    if (!rows.some((r) => r.id === rowId)) rows.push({ id: rowId, branch, partNo, quantity, status: "in_stock" });
    return Math.min(quantity, allocateOnEbay(rows, here).get(rowId) ?? 0);
  } catch {
    return 0;
  }
}

/**
 * Restore `qty` units to a branch's truck stock — the symmetric inverse of
 * decrementTruckStock. Used when a Truck Stock pull request is rejected: the
 * quantity was reserved (decremented) at request time, so rejecting it needs
 * to give those units back.
 */
export async function incrementTruckStock(args: {
  branch: string;
  partNo: string;
  qty: number;
  /** Give units back even when the row is gone (e.g. the branch's list was reset) — adds it as a new row. */
  createIfMissing?: { storageLocation?: string };
}): Promise<{ newQuantity: number }> {
  const qty = Math.max(1, Math.trunc(args.qty || 1));
  const { data: row, error: readErr } = await supabase
    .from("truck_stock")
    .select("id, quantity")
    .ilike("branch", args.branch.trim())
    .ilike("part_no", args.partNo.trim())
    .maybeSingle();
  if (readErr) throw new Error(readErr.message);
  if (!row && args.createIfMissing) {
    const { error: insErr } = await supabase.from("truck_stock").insert({
      branch: args.branch.trim(),
      part_no: args.partNo.trim(),
      quantity: qty,
      storage_location: args.createIfMissing.storageLocation?.trim() || null,
      notes: "Added back when a request was rejected (the row was gone)",
    });
    if (insErr) throw new Error(insErr.message);
    return { newQuantity: qty };
  }
  if (!row) throw new Error(`No truck stock row for ${args.partNo} at ${args.branch}.`);
  const next = Number(row.quantity ?? 0) + qty;
  const { error: updErr } = await supabase
    .from("truck_stock")
    .update({ quantity: next })
    .eq("id", row.id);
  if (updErr) throw new Error(updErr.message);
  return { newQuantity: next };
}

/** For .ilike(): a part # or branch matched as written, not as a pattern ("_" / "%" are wildcards there). */
const likeLiteral = (s: string) => s.trim().replace(/[%_\\]/g, (c) => `\\${c}`);

/** A branch's Truck Stock row for one part # (one per branch + part #), or null when there's none. */
export async function truckStockRowFor(
  branch: string,
  partNo: string,
): Promise<{ id: string; quantity: number; status: TruckStockStatus; storageLocation: string } | null> {
  const { data, error } = await supabase
    .from("truck_stock")
    .select("id, quantity, status, storage_location")
    .ilike("branch", likeLiteral(branch))
    .ilike("part_no", likeLiteral(partNo))
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data
    ? { id: data.id, quantity: Number(data.quantity ?? 0), status: toTruckStockStatus(data.status), storageLocation: data.storage_location ?? "" }
    : null;
}

/**
 * Put `qty` units of a part that came back unused (a cancelled ticket's
 * part, CancelledTicketPartsModal) into a branch's Truck Stock. A branch has
 * one row per part # (unique on company + branch + part #):
 *   - none yet     → a new IN STOCK row ("created")
 *   - IN STOCK row → its quantity goes up ("added"); its storage location is
 *                    filled only when it has none
 *   - any other status (SOLD, EBAY, USED, MISSING, …) → nothing is written
 *     ("blocked"): that row's quantity counts something else, so adding an
 *     in-stock unit to it would be wrong. Callers check truckStockRowFor
 *     first so they can refuse before changing anything else.
 * The quantity is only raised from the value just read (retried if someone
 * changed it in between), so two people adding at once don't lose one.
 */
export async function addPartToTruckStock(args: {
  branch: string;
  partNo: string;
  qty: number;
  description?: string;
  storageLocation?: string;
  notes?: string;
}): Promise<{ outcome: "created" | "added"; quantity: number } | { outcome: "blocked"; status: TruckStockStatus }> {
  const qty = Math.max(1, Math.trunc(args.qty || 1));
  const storage = args.storageLocation?.trim() || "";
  for (let attempt = 0; attempt < 3; attempt++) {
    const row = await truckStockRowFor(args.branch, args.partNo);
    if (row && row.status !== "in_stock") return { outcome: "blocked", status: row.status };
    if (row) {
      const patch: Record<string, unknown> = { quantity: row.quantity + qty };
      if (!row.storageLocation.trim() && storage) patch.storage_location = storage;
      const { data, error } = await supabase.from("truck_stock").update(patch).eq("id", row.id).eq("quantity", row.quantity).select("id");
      if (error) throw new Error(error.message);
      if ((data ?? []).length > 0) return { outcome: "added", quantity: row.quantity + qty };
      continue; // someone changed the quantity just now — read it again
    }
    const { error } = await supabase.from("truck_stock").insert({
      branch: args.branch.trim(),
      part_no: args.partNo.trim(),
      description: args.description?.trim() || null,
      quantity: qty,
      storage_location: storage || null,
      notes: args.notes?.trim() || null,
      status: "in_stock",
    });
    if (!error) return { outcome: "created", quantity: qty };
    if (error.code !== "23505") throw new Error(error.message);
    // Someone created the row just now — add to it instead.
  }
  throw new Error("Truck Stock kept changing while adding the part. Try again.");
}

// ---------- On Ticket list (migration 0498) ----------

/**
 * Units taken off the truck for a ticket, not used yet. When that part turns
 * Used on its ticket, a DB trigger moves the line to the Used list; Back to
 * stock puts the units back on the row instead.
 */
export type TruckStockOnTicketRow = {
  id: string;
  truckStockId: string | null;
  pullRequestId: string | null;
  branch: string;
  partNo: string;
  ticketNo: string;
  quantity: number;
  takenDate: string;
  tech: string;
  description: string;
  storageLocation: string;
  notes: string;
  takenByName: string;
  createdAt: string;
  /** Pulled on the ticket: that pull request's status (pending / approved / received). null = put on by setting the stock row to TICKET. */
  requestStatus: string | null;
  /** Flag: the ticket's Part Transaction doesn't list this part #, so it can't move to Used by itself. */
  notOnTicketParts: boolean;
};

export type NewTruckStockOnTicket = Pick<TruckStockOnTicketRow, "truckStockId" | "branch" | "partNo" | "ticketNo" | "quantity" | "description" | "storageLocation" | "notes">;

function onTicketFromDb(r: any): TruckStockOnTicketRow {
  return {
    id: r.id,
    truckStockId: r.truck_stock_id ?? null,
    pullRequestId: r.pull_request_id ?? null,
    branch: r.branch ?? "",
    partNo: r.part_no ?? "",
    ticketNo: r.ticket_no ?? "",
    quantity: Number(r.quantity ?? 0),
    takenDate: r.taken_date ?? "",
    tech: r.tech ?? "",
    description: r.description ?? "",
    storageLocation: r.storage_location ?? "",
    notes: r.notes ?? "",
    takenByName: r.taken_by_name ?? "",
    createdAt: r.created_at ?? "",
    requestStatus: null,
    notOnTicketParts: false,
  };
}

/** Same match as migration 0498's trigger: equal, or the stock part # is the ticket's followed by a space. */
function ticketPartMatches(ticketPartNo: string | null, stockPartNo: string): boolean {
  const theirs = (ticketPartNo ?? "").trim().toUpperCase();
  const mine = stockPartNo.trim().toUpperCase();
  return !!theirs && (theirs === mine || mine.startsWith(theirs + " "));
}

/** Flags lines whose ticket doesn't list the part in its Part Transaction (pulled lines always do). */
async function withPartFlags(rows: TruckStockOnTicketRow[]): Promise<TruckStockOnTicketRow[]> {
  const manual = rows.filter((r) => !r.pullRequestId);
  const nos = [...new Set(manual.map((r) => r.ticketNo.trim()).filter(Boolean))];
  if (nos.length === 0) return rows;
  const idByNo = new Map<string, string>();
  for (let i = 0; i < nos.length; i += 200) {
    const { data, error } = await supabase.from("tickets").select("id, ticket_no").in("ticket_no", nos.slice(i, i + 200));
    if (error) throw new Error(error.message);
    for (const tk of data ?? []) idByNo.set(String(tk.ticket_no).trim().toUpperCase(), tk.id);
  }
  const ids = [...new Set(idByNo.values())];
  const partsById = new Map<string, string[]>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabase.from("parts").select("ticket_id, part_no").in("ticket_id", ids.slice(i, i + 200));
    if (error) throw new Error(error.message);
    for (const p of data ?? []) {
      if (!partsById.has(p.ticket_id)) partsById.set(p.ticket_id, []);
      partsById.get(p.ticket_id)!.push(p.part_no ?? "");
    }
  }
  return rows.map((r) => {
    if (r.pullRequestId) return r;
    const id = idByNo.get(r.ticketNo.trim().toUpperCase());
    const listed = id ? (partsById.get(id) ?? []).some((p) => ticketPartMatches(p, r.partNo)) : false;
    return listed ? r : { ...r, notOnTicketParts: true };
  });
}

/** Fills requestStatus from truck_stock_pull_requests for lines that came from a pull. */
async function withRequestStatus(rows: TruckStockOnTicketRow[]): Promise<TruckStockOnTicketRow[]> {
  const ids = [...new Set(rows.map((r) => r.pullRequestId).filter((x): x is string => !!x))];
  if (ids.length === 0) return rows;
  const status = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabase.from("truck_stock_pull_requests").select("id, status").in("id", ids.slice(i, i + 200));
    if (error) throw new Error(error.message);
    for (const p of data ?? []) status.set(p.id, p.status ?? "");
  }
  return rows.map((r) => (r.pullRequestId ? { ...r, requestStatus: status.get(r.pullRequestId) ?? "" } : r));
}

/** True when migration 0498 (the On Ticket list) hasn't been run yet. */
export function isOnTicketMigrationMissing(message: string): boolean {
  return /truck_stock_on_ticket|schema cache|does not exist/i.test(message);
}

/** Every On Ticket line, newest first. Throws until migration 0498 is run. */
export async function getTruckStockOnTicket(): Promise<TruckStockOnTicketRow[]> {
  const all: TruckStockOnTicketRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("truck_stock_on_ticket")
      .select("*")
      .order("created_at", { ascending: false })
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    all.push(...(data ?? []).map(onTicketFromDb));
    if ((data ?? []).length < 1000) return withPartFlags(await withRequestStatus(all)).catch(() => withRequestStatus(all));
  }
}

/** The ticket by ticket # (its number as saved, and its technician), or null when it isn't a ticket in the app. */
async function findTicketForOnTicket(ticketNo: string): Promise<{ ticketNo: string; tech: string } | null> {
  const { data, error } = await supabase.from("tickets").select("ticket_no, technician").ilike("ticket_no", likeLiteral(ticketNo)).limit(1);
  if (error) throw new Error(error.message);
  const row = (data ?? [])[0] as { ticket_no?: string; technician?: string } | undefined;
  return row ? { ticketNo: row.ticket_no ?? ticketNo, tech: row.technician?.trim() ?? "" } : null;
}

/**
 * Before putting a part On Ticket: is the ticket in the app, and does its
 * Part Transaction list this part #? (Same match as migration 0498's trigger:
 * equal, or the stock part # is the ticket's followed by a space.) Only a
 * listed part can move to Used by itself when it's marked Used there.
 */
export async function checkTicketForOnTicket(ticketNo: string, partNo: string): Promise<{ exists: boolean; hasPart: boolean }> {
  const { data, error } = await supabase.from("tickets").select("id").ilike("ticket_no", likeLiteral(ticketNo)).limit(1);
  if (error) throw new Error(error.message);
  const id = ((data ?? [])[0] as { id?: string } | undefined)?.id;
  if (!id) return { exists: false, hasPart: false };
  const { data: parts, error: pErr } = await supabase.from("parts").select("part_no").eq("ticket_id", id);
  if (pErr) throw new Error(pErr.message);
  const hasPart = (parts ?? []).some((p: { part_no: string | null }) => ticketPartMatches(p.part_no, partNo));
  return { exists: true, hasPart };
}

/** Put units on the On Ticket list (the caller takes them off the stock row). */
export async function addTruckStockOnTicket(m: NewTruckStockOnTicket): Promise<TruckStockOnTicketRow> {
  const ticket = await findTicketForOnTicket(m.ticketNo.trim());
  if (!ticket) throw new Error(`ticket ${m.ticketNo.trim()} isn't in the app — check the number`);
  const ticketNo = ticket.ticketNo;
  const tech = ticket.tech;
  const { data, error } = await supabase
    .from("truck_stock_on_ticket")
    .insert({
      truck_stock_id: m.truckStockId && /^[0-9a-f-]{36}$/i.test(m.truckStockId) ? m.truckStockId : null,
      branch: m.branch.trim(),
      part_no: m.partNo.trim(),
      ticket_no: ticketNo,
      quantity: Math.max(1, Math.trunc(m.quantity)),
      tech: tech || null,
      description: m.description?.trim() || null,
      storage_location: m.storageLocation?.trim() || null,
      notes: m.notes?.trim() || null,
    })
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return onTicketFromDb(data);
}

/**
 * Not needed on the ticket: the units go back on the branch's row as IN STOCK
 * (a row left at 0 under TICKET / USED / MISSING takes them back as IN STOCK;
 * no row → added again), then the line is removed. A row with units under
 * another status (SOLD, EBAY …) is left alone and nothing changes.
 */
export async function returnOnTicketToStock(line: TruckStockOnTicketRow): Promise<{ ok: true; quantity: number } | { ok: false; message: string }> {
  const row = await truckStockRowFor(line.branch, line.partNo);
  if (row && row.status !== "in_stock" && row.quantity > 0) {
    return { ok: false, message: `${line.partNo} at ${line.branch} has ${row.quantity} under another status — change that row first.` };
  }
  let quantity = line.quantity;
  if (row) {
    quantity = row.quantity + line.quantity;
    const patch: Record<string, unknown> = { quantity, status: "in_stock" };
    if (!row.storageLocation.trim() && line.storageLocation.trim()) patch.storage_location = line.storageLocation.trim();
    const { data, error } = await supabase.from("truck_stock").update(patch).eq("id", row.id).eq("quantity", row.quantity).select("id");
    if (error) throw new Error(error.message);
    if ((data ?? []).length === 0) return { ok: false, message: "That stock row changed just now. Try again." };
  } else {
    const res = await addPartToTruckStock({
      branch: line.branch,
      partNo: line.partNo,
      qty: line.quantity,
      description: line.description,
      storageLocation: line.storageLocation,
      notes: `Back from ticket ${line.ticketNo}`,
    });
    if (res.outcome === "blocked") return { ok: false, message: `${line.partNo} at ${line.branch} is under another status — change that row first.` };
    quantity = res.quantity;
  }
  const { error } = await supabase.from("truck_stock_on_ticket").delete().eq("id", line.id);
  if (error) throw new Error(`back on stock, but the On Ticket line couldn't be removed (${error.message})`);
  return { ok: true, quantity };
}

export async function deleteTruckStockOnTicket(id: string): Promise<void> {
  const { error } = await supabase.from("truck_stock_on_ticket").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

/** The ticket part line a Truck Stock pull request is for (parts.id), or null. */
export async function pullRequestPartId(pullRequestId: string): Promise<string | null> {
  const { data, error } = await supabase.from("truck_stock_pull_requests").select("part_id").eq("id", pullRequestId).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as { part_id?: string } | null)?.part_id ?? null;
}

// ---------- Sold / B2B / Return lines (migration 0501) ----------

export type TruckStockStatusLineKind = "sold" | "b2b" | "return";

/** Units set to SOLD / B2B / RETURN (how many), off their stock row. */
export type TruckStockStatusLine = {
  id: string;
  truckStockId: string | null;
  kind: TruckStockStatusLineKind;
  branch: string;
  partNo: string;
  quantity: number;
  returnType: string;
  description: string;
  storageLocation: string;
  notes: string;
  createdByName: string;
  createdAt: string;
  /** Return: when it went back to the vendor (null while still here). */
  closedAt: string | null;
  closedByName: string;
  /** Set when an eBay order marked Shipped put it here (migration 0502) — undo it on the order, not here. */
  ebayOrderId: string | null;
  /** eBay line that took the units off Truck Stock (false = record only: history, no row, or already 0). */
  ebayTookStock: boolean;
  /** The eBay order's status right now on Parts Daily Report eBay ("" = not an eBay line / not found). */
  ebayStatus: string;
  /** The eBay order's Earnings ($), null when not an eBay line. */
  ebayEarnings: number | null;
  /** The eBay order's Order Date (YYYY-MM-DD) — null when not an eBay line. */
  ebayOrderDate: string | null;
  /** The eBay order's Qty — null when not an eBay line. */
  ebayOrderQty: number | null;
  /** Sold through an eBay listing: the units that listing took off Truck Stock (0 = none); null when the order sold no listing. */
  ebayListingTook: number | null;
  /** Sold another way: the Amount ($) typed on Mark as Sold (migration 0520), null when none. */
  saleAmount: number | null;
  /** Sold another way: the Order ID typed on Mark as Sold (migration 0520), "" when none. */
  orderRef: string;
};

export type NewTruckStockStatusLine = Pick<TruckStockStatusLine, "truckStockId" | "kind" | "branch" | "partNo" | "quantity" | "returnType" | "description" | "storageLocation" | "notes"> & {
  saleAmount?: number | null;
  orderRef?: string;
};

function statusLineFromDb(r: any): TruckStockStatusLine {
  return {
    id: r.id,
    truckStockId: r.truck_stock_id ?? null,
    kind: r.kind === "sold" || r.kind === "b2b" ? r.kind : "return",
    branch: r.branch ?? "",
    partNo: r.part_no ?? "",
    quantity: Number(r.quantity ?? 0),
    returnType: r.return_type ?? "",
    description: r.description ?? "",
    storageLocation: r.storage_location ?? "",
    notes: r.notes ?? "",
    createdByName: r.created_by_name ?? "",
    createdAt: r.created_at ?? "",
    closedAt: r.closed_at ?? null,
    closedByName: r.closed_by_name ?? "",
    ebayOrderId: r.ebay_order_id ?? null,
    ebayTookStock: !!r.ebay_took_stock,
    ebayStatus: "",
    ebayEarnings: null,
    ebayOrderDate: null,
    ebayOrderQty: null,
    ebayListingTook: null,
    saleAmount: r.sale_amount !== null && r.sale_amount !== undefined ? Number(r.sale_amount) : null,
    orderRef: r.order_ref ?? "",
  };
}

/** True when migration 0501 (Sold / B2B / Return lines) hasn't been run yet. */
export function isStatusLinesMigrationMissing(message: string): boolean {
  return /truck_stock_status_lines|schema cache|does not exist/i.test(message);
}

export async function getTruckStockStatusLines(): Promise<TruckStockStatusLine[]> {
  const all: TruckStockStatusLine[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("truck_stock_status_lines")
      .select("*")
      .order("created_at", { ascending: false })
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    all.push(...(data ?? []).map(statusLineFromDb));
    if ((data ?? []).length < 1000) return withEbayOrderAdders(all);
  }
}

/** eBay order lines are written by the database, so they have no "added by".
 *  Fill it in from the eBay page's activity log: whoever added the order,
 *  else whoever last changed it. Best-effort - a failed lookup leaves "—". */
async function withEbayOrderAdders(lines: TruckStockStatusLine[]): Promise<TruckStockStatusLine[]> {
  const allIds = [...new Set(lines.filter((l) => l.ebayOrderId).map((l) => l.ebayOrderId as string))];
  const ids = [...new Set(lines.filter((l) => l.ebayOrderId && !l.createdByName).map((l) => l.ebayOrderId as string))];
  if (allIds.length === 0) return lines;
  const added = new Map<string, string>();
  const changed = new Map<string, string>();
  const statusOf = new Map<string, string>();
  const earningsOf = new Map<string, number>();
  const dateOf = new Map<string, string>();
  const qtyOf = new Map<string, number>();
  const listingTookOf = new Map<string, number>();
  try {
    for (let i = 0; i < allIds.length; i += 100) {
      const { data, error } = await supabase.from("ebay_orders").select("id, status, order_earnings, order_date, quantity").in("id", allIds.slice(i, i + 100));
      if (error) break;
      for (const r of (data ?? []) as { id: string; status: string | null; order_earnings: number | string | null; order_date: string | null; quantity: number | string | null }[]) {
        statusOf.set(r.id, r.status ?? "");
        if (r.order_date) dateOf.set(r.id, String(r.order_date).slice(0, 10));
        if (r.quantity !== null && r.quantity !== undefined) qtyOf.set(r.id, Number(r.quantity));
        if (r.order_earnings !== null && r.order_earnings !== undefined) earningsOf.set(r.id, Number(r.order_earnings));
      }
    }
  } catch {
    /* status column just stays blank */
  }
  try {
    // Orders that sold an eBay listing: that listing took the stock (0477), not the order.
    for (let i = 0; i < allIds.length; i += 100) {
      const { data, error } = await supabase.from("ebay_listings").select("sold_order_id, stock_taken").eq("status", "Sold").in("sold_order_id", allIds.slice(i, i + 100));
      if (error) break;
      for (const r of (data ?? []) as { sold_order_id: string | null; stock_taken: number | string | null }[]) {
        if (r.sold_order_id) listingTookOf.set(r.sold_order_id, (listingTookOf.get(r.sold_order_id) ?? 0) + (Number(r.stock_taken) || 0));
      }
    }
  } catch {
    /* the Type tag falls back to the old wording */
  }
  try {
    for (let i = 0; i < ids.length; i += 100) {
      const { data, error } = await supabase
        .from("hr_activity_log")
        .select("action, target_id, created_at, actor:actor_id (display_name, username)")
        .eq("target_type", "ebay_daily_report")
        .in("target_id", ids.slice(i, i + 100))
        .order("created_at", { ascending: false });
      if (error) break;
      for (const r of (data ?? []) as Array<{ action: string; target_id: string; actor: { display_name: string | null; username: string | null } | { display_name: string | null; username: string | null }[] | null }>) {
        const actor = Array.isArray(r.actor) ? r.actor[0] : r.actor;
        const name = (actor?.display_name || actor?.username || "").trim();
        if (!name) continue;
        if (r.action === "ebay_order_added") added.set(r.target_id, name);
        else if (!changed.has(r.target_id)) changed.set(r.target_id, name);
      }
    }
  } catch {
    /* names just stay blank */
  }
  return lines.map((l) => {
    if (!l.ebayOrderId) return l;
    const name = l.createdByName || added.get(l.ebayOrderId) || changed.get(l.ebayOrderId) || "";
    return { ...l, createdByName: name, ebayStatus: statusOf.get(l.ebayOrderId) ?? "", ebayEarnings: earningsOf.get(l.ebayOrderId) ?? null, ebayOrderDate: dateOf.get(l.ebayOrderId) ?? null, ebayOrderQty: qtyOf.get(l.ebayOrderId) ?? null, ebayListingTook: listingTookOf.get(l.ebayOrderId) ?? null };
  });
}

/** Put units on the Sold / B2B / Return list (the caller takes them off the stock row). */
export async function addTruckStockStatusLine(m: NewTruckStockStatusLine): Promise<TruckStockStatusLine> {
  // Amount / Order ID only when given, so B2B / Return lines don't need migration 0520.
  const sale: Record<string, unknown> = {};
  if (m.saleAmount !== null && m.saleAmount !== undefined) sale.sale_amount = m.saleAmount;
  if (m.orderRef?.trim()) sale.order_ref = m.orderRef.trim();
  const { data, error } = await supabase
    .from("truck_stock_status_lines")
    .insert({
      ...sale,
      truck_stock_id: m.truckStockId && /^[0-9a-f-]{36}$/i.test(m.truckStockId) ? m.truckStockId : null,
      kind: m.kind,
      branch: m.branch.trim(),
      part_no: m.partNo.trim(),
      quantity: Math.max(1, Math.trunc(m.quantity)),
      return_type: m.returnType?.trim() || null,
      description: m.description?.trim() || null,
      storage_location: m.storageLocation?.trim() || null,
      notes: m.notes?.trim() || null,
    })
    .select("*")
    .single();
  if (error) {
    if (/sale_amount|order_ref/.test(error.message || "")) {
      throw new Error("Run migration 0520_truck_stock_sold_amount.sql in Supabase first (it saves the Amount and Order ID of a part sold another way).");
    }
    throw new Error(error.message);
  }
  return statusLineFromDb(data);
}

/** Return: sent back to the vendor — kept on the list as a record. */
export async function markStatusLineReturned(id: string, byName: string): Promise<void> {
  const { error } = await supabase
    .from("truck_stock_status_lines")
    .update({ closed_at: new Date().toISOString(), closed_by_name: byName.trim() || null })
    .eq("id", id)
    .is("closed_at", null);
  if (error) throw new Error(error.message);
}

/**
 * Back to stock: the units go back on the branch's row as IN STOCK (a row
 * left at 0 under another status takes them back as IN STOCK; no row → added
 * again), then the line is removed. A row with units under another status is
 * left alone.
 */
export async function returnStatusLineToStock(line: TruckStockStatusLine): Promise<{ ok: true } | { ok: false; message: string }> {
  // An eBay order's line follows its order (0502): changing the order gives back exactly what it took.
  if (line.ebayOrderId) {
    return { ok: false, message: "This line comes from an eBay order — change the order on Parts Daily Report eBAY instead (Cancelled / Returned / Delete gives back exactly what it took)." };
  }
  const row = await truckStockRowFor(line.branch, line.partNo);
  if (row && row.status !== "in_stock" && row.quantity > 0) {
    return { ok: false, message: `${line.partNo} at ${line.branch} has ${row.quantity} under another status — change that row first.` };
  }
  if (row) {
    const patch: Record<string, unknown> = { quantity: row.quantity + line.quantity, status: "in_stock" };
    if (!row.storageLocation.trim() && line.storageLocation.trim()) patch.storage_location = line.storageLocation.trim();
    const { data, error } = await supabase.from("truck_stock").update(patch).eq("id", row.id).eq("quantity", row.quantity).select("id");
    if (error) throw new Error(error.message);
    if ((data ?? []).length === 0) return { ok: false, message: "That stock row changed just now. Try again." };
  } else {
    const res = await addPartToTruckStock({
      branch: line.branch,
      partNo: line.partNo,
      qty: line.quantity,
      description: line.description,
      storageLocation: line.storageLocation,
      notes: `Back from ${line.kind === "b2b" ? "B2B" : line.kind === "sold" ? "Sold" : "Return"}`,
    });
    if (res.outcome === "blocked") return { ok: false, message: `${line.partNo} at ${line.branch} is under another status — change that row first.` };
  }
  const { error } = await supabase.from("truck_stock_status_lines").delete().eq("id", line.id);
  if (error) throw new Error(`back on stock, but the line couldn't be removed (${error.message})`);
  return { ok: true };
}

export async function deleteTruckStockStatusLine(id: string): Promise<void> {
  const { error } = await supabase.from("truck_stock_status_lines").delete().eq("id", id);
  if (error) throw new Error(error.message);
}
