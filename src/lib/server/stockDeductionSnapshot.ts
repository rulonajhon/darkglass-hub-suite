/**
 * Logistics → Stock Deduction: once a day (the first hourly run of the
 * America/Chicago day), save what's in stock for Marcone / Encompass /
 * SquareTrade into stock_deduction_snapshots (migration 0538) — one row per
 * part. "This month" compares today with the month's first snapshot, and
 * "Ordered despite stock" checks the stock on the day a part was ordered.
 * AHS keeps no status history, so these snapshots are the only record of
 * what was in stock on a past day.
 *
 * Same rules as the page (src/lib/stockDeduction.ts buildStockItems).
 * Writes only to stock_deduction_snapshots. Skips quietly until 0538 is run.
 */
import {
  buildStockItems,
  chicagoToday,
  DEFAULT_STOCK_SETTINGS,
  IN_STOCK_STATUSES,
  mapAhsStockPart,
  mapImportRow,
  ticketPartKey,
  type StockSettings,
} from "../stockDeduction";

export interface StockDeductionSnapshotSummary {
  date: string;
  companies: number;
  rows: number;
  skipped?: string;
  errors: string[];
}

export async function runStockDeductionSnapshot(env: Record<string, string | undefined>, opts: { now?: Date } = {}): Promise<StockDeductionSnapshotSummary> {
  const today = chicagoToday(opts.now);
  const summary: StockDeductionSnapshotSummary = { date: today, companies: 0, rows: 0, errors: [] };
  const g = globalThis as any;
  const supabaseUrl = (g.__SUPABASE_URL__ || undefined) ?? env.VITE_SUPABASE_URL;
  const serviceKey = (g.__SUPABASE_SERVICE_KEY__ || undefined) ?? env.SUPABASE_SERVICE_KEY;
  if (!supabaseUrl || !serviceKey) {
    summary.errors.push("Missing Supabase URL/service key.");
    return summary;
  }
  const headers = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json" };
  const getAll = async (path: string): Promise<any[]> => {
    const out: any[] = [];
    for (let from = 0; ; from += 1000) {
      const res = await fetch(`${supabaseUrl}/rest/v1/${path}`, { headers: { ...headers, Range: `${from}-${from + 999}` } });
      if (!res.ok) throw Object.assign(new Error(`${path.split("?")[0]}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`), { status: res.status });
      const page = await res.json();
      out.push(...page);
      if (page.length < 1000) return out;
    }
  };

  // Companies that already have today's snapshot.
  let done: Set<string>;
  try {
    done = new Set((await getAll(`stock_deduction_snapshots?snap_date=eq.${today}&select=company_id`)).map((r) => r.company_id));
  } catch (err: any) {
    if (err?.status === 404 || /PGRST205|does not exist/i.test(String(err?.message))) {
      summary.skipped = "stock_deduction tables not set up yet (migration 0538)";
      return summary;
    }
    summary.errors.push(String(err?.message ?? err));
    return summary;
  }

  try {
    const statusList = IN_STOCK_STATUSES.map((s) => `"${s}"`).join(",");
    const partRows = await getAll(
      `parts?select=id,ticket_id,part_no,part_desc,part_dist,status,quantity,part_price,invoice_no,invoice_date,po_date,received_date,tickets!inner(ticket_no,location,company_id)` +
        `&status=in.(${encodeURIComponent(statusList)})&or=(part_dist.ilike.*marcone*,part_dist.ilike.*encompass*,part_dist.ilike.*square*)&order=id`,
    );
    const importRows = await getAll(
      `stock_deduction_import_rows?select=id,company_id,import_id,distributor,claim_no,ticket_id,ticket_no,part_no,part_desc,supplier,invoice_no,order_date,ship_date,due_date,tracking_no,qty,price,core_charged,status,tickets(ticket_no,location)&order=id`,
    );
    const settingsRows = await getAll(`stock_deduction_settings?select=company_id,marcone_days,encompass_days,squaretrade_days,goal_pct`);

    // AHS part lines on the tickets the file rows point at (any status).
    const fileTicketIds = [...new Set(importRows.map((r) => r.ticket_id).filter(Boolean))] as string[];
    const ahsKeys = new Set<string>();
    for (let i = 0; i < fileTicketIds.length; i += 100) {
      const chunk = fileTicketIds.slice(i, i + 100);
      for (const p of await getAll(`parts?select=ticket_id,part_no&ticket_id=in.(${chunk.join(",")})`)) ahsKeys.add(ticketPartKey(p.ticket_id, p.part_no));
    }

    const companies = new Set<string>([...partRows.map((p) => p.tickets?.company_id), ...importRows.map((r) => r.company_id)].filter(Boolean));
    for (const companyId of companies) {
      if (done.has(companyId)) continue;
      const s = settingsRows.find((r) => r.company_id === companyId);
      const settings: StockSettings = s
        ? { days: { Marcone: s.marcone_days, Encompass: s.encompass_days, SquareTrade: s.squaretrade_days }, goalPct: Number(s.goal_pct) }
        : DEFAULT_STOCK_SETTINGS;
      const items = buildStockItems({
        parts: partRows.filter((p) => p.tickets?.company_id === companyId).map(mapAhsStockPart),
        ahsKeysOnFileTickets: ahsKeys,
        importRows: importRows.filter((r) => r.company_id === companyId).map(mapImportRow),
        settings,
        today,
      });
      if (!items.length) continue;
      const rows = items.map((it) => ({
        company_id: companyId,
        snap_date: today,
        item_key: it.key,
        distributor: it.distributor,
        location: it.location,
        part_no: it.partNo,
        status: it.status,
        qty: it.qty,
        amount: it.amount,
      }));
      for (let i = 0; i < rows.length; i += 500) {
        const res = await fetch(`${supabaseUrl}/rest/v1/stock_deduction_snapshots?on_conflict=company_id,snap_date,item_key`, {
          method: "POST",
          headers: { ...headers, Prefer: "return=minimal,resolution=ignore-duplicates" },
          body: JSON.stringify(rows.slice(i, i + 500)),
        });
        if (!res.ok) throw new Error(`snapshot insert: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
      }
      summary.companies++;
      summary.rows += rows.length;
    }
  } catch (err: any) {
    summary.errors.push(String(err?.message ?? err));
  }
  return summary;
}
