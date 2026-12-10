/**
 * Import Bulk Tickets: files whose multi-line notes broke their row.
 *
 * A note typed over several lines is one quoted cell in the export. When the
 * quoting is off (a quote mark inside the note, or the file was re-saved by
 * something that split the cell), the row ends at the note's line break: the
 * note's other lines become rows of their own, with the note text where the
 * ticket number goes and the row's remaining cells shifted under the wrong
 * headers. 24 of those were imported as tickets on 12/8–12/10 ("CSR KEVIN",
 * "KIAN 12/07 Under review").
 *
 * - parseTicketCsv puts such rows back together when the file still shows
 *   where each row ends.
 * - flagBrokenRows marks what can't be put back: "note" (a leftover note
 *   line, not a ticket) and "cut" (the ticket whose row was cut off).
 */
import { parseCsv } from "@/lib/csvParse";

/**
 * Letters, digits and dashes with at least one digit — every ServicePower /
 * ER ticket in AHS (26,351 on 12-10, 4 to 22 long). A leading apostrophe is
 * ER's export protecting a number that starts with "-", and "3.89E+07" is
 * let through so the Excel check can list it.
 */
export function isTicketNumber(no: string): boolean {
  return /^'?(?=.*\d)[A-Za-z0-9-]{3,30}$/.test(no) || /^\d+(\.\d+)?E\+\d+$/i.test(no);
}

/** One row's cells where a quote only closes its cell right before a comma or the end — a quote mark inside a note doesn't. */
function splitLenient(record: string): string[] {
  const cells: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < record.length; i++) {
    const c = record[i];
    if (inQuotes) {
      if (c !== '"') field += c;
      else if (record[i + 1] === '"') {
        field += '"';
        i++;
      } else if (i + 1 === record.length || record[i + 1] === ",") inQuotes = false;
      else field += '"';
    } else if (c === '"' && field.length === 0) inQuotes = true;
    else if (c === ",") {
      cells.push(field);
      field = "";
    } else field += c;
  }
  cells.push(field);
  return cells;
}

/** One row's cells, only when they come out to exactly `width`. */
function splitRecord(record: string, width: number): string[] | null {
  // ER's grid export quotes every cell, so `","` is always between two cells.
  if (record.length > 1 && record.startsWith('"') && record.endsWith('"')) {
    const cells = record.slice(1, -1).split('","');
    if (cells.length === width) return cells.map((c) => c.replace(/""/g, '"'));
  }
  const cells = splitLenient(record);
  return cells.length === width ? cells : null;
}

const wrongWidth = (rows: string[][]) => rows.filter((r) => r.length !== rows[0].length).length;

/**
 * CSV text → rows, the same as parseCsv for a well-formed file. When rows come
 * out uneven and the file ends its rows with CRLF (as ER, Excel and Google
 * Sheets do — a line break inside a note is a bare LF), each row is read on
 * its own instead, so one bad note can't spill into the rows below.
 */
export function parseTicketCsv(text: string): string[][] {
  const rows = parseCsv(text);
  if (rows.length === 0 || wrongWidth(rows) === 0) return rows;
  const records = text.split("\r\n").filter((r) => r.trim() !== "");
  if (records.length < 2 || records[0].includes("\n")) return rows;
  const width = rows[0].length;
  const byRecord = records.flatMap((r) => {
    const cells = splitRecord(r, width);
    return cells ? [cells] : parseCsv(r);
  });
  return byRecord.length > 0 && wrongWidth(byRecord) < wrongWidth(rows) ? byRecord : rows;
}

/** "note": leftover note text, not a ticket. "cut": a ticket whose row was cut off at its note. */
export type BrokenRow = "note" | "cut";

/** One data row (the header isn't one): its cells as read, and what's under the key headers. */
export interface TicketFileRow {
  cells: string[];
  ticketNo: string;
  customer: string;
  status: string;
}

/** Where a row's last filled cell is (-1 = the row is blank). */
const lastFilled = (cells: string[]) => cells.reduce((last, c, i) => (c.trim() !== "" ? i : last), -1);

/** Which rows of the file are broken (null = fine). `width` is the number of header columns. */
export function flagBrokenRows(rows: TicketFileRow[], width: number): (BrokenRow | null)[] {
  // Not a ticket number, a "customer name" without a single letter (a shifted date), or nothing but the number.
  const note = rows.map((r) => r.ticketNo !== "" && (!isTicketNumber(r.ticketNo) || (r.customer !== "" && !/\p{L}/u.test(r.customer)) || r.cells.filter((c) => c.trim() !== "").length === 1));
  const leftover = rows.map((r, i) => note[i] || (r.ticketNo === "" && lastFilled(r.cells) >= 0));
  const ends = rows.map((r) => lastFilled(r.cells));
  // A ticket right above leftover text lost its end when it stops short of where every whole row reaches.
  const whole = ends.filter((_, i) => !leftover[i] && !leftover[i + 1]);
  const usualEnd = whole.length > 0 ? Math.min(...whole) : Infinity;
  return rows.map((r, i) => {
    if (note[i]) return "note";
    if (leftover[i]) return null; // no ticket number — listed as that
    if (ends[i] >= width) return "cut"; // text past the last header: its cells are under the wrong ones
    const aboveLeftover = note[i + 1] || (leftover[i + 1] && whole.length > 0);
    return aboveLeftover && (r.status === "" || ends[i] < usualEnd) ? "cut" : null;
  });
}
