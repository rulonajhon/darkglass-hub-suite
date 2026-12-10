import { describe, expect, it } from "vitest";
import { parseCsv } from "./csvParse";
import { flagBrokenRows, isTicketNumber, parseTicketCsv, type TicketFileRow } from "./ticketFileRows";

// Import Bulk Tickets: multi-line notes that broke their row (12/8–12/10).

const HEAD = ["Ticket No", "Cx Name", "Internal Note", "Technician", "Status"];
/** ER's grid export: every cell quoted, rows end in CRLF, a note's own line breaks are bare LF. */
const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
/** The same, but with the quote marks inside the note left as they are. */
const unescaped = (s: string) => `"${s}"`;
const csv = (rows: string[][], quote: (s: string) => string) => [HEAD, ...rows].map((r) => r.map(quote).join(",")).join("\r\n");

const BEFORE = ["033480794138", "Ann Lee", "called, no answer\nleft vm", "Tech A", "TR-Need Triage"];
const AFTER = ["400547432", "Bob Ray", "", "", "CL-Claimed"];
const noteRow = (note: string) => ["26001590733DFb", "Cy Poe", note, "Tech B", "CL-Data-Closed"];

describe("parseTicketCsv", () => {
  it.each([
    ["an inch mark", 'needs the 12" pan\nCSR KEVIN\nDTR'],
    ["a quoted word", 'cx said "no"\nKIAN 12/07 Under review\nKIAN 12/02 PA SUB.'],
    ["a quote mark and then a comma", 'the 12", then the other, smaller one\nKIAN 12/04 Under review'],
    ["a quote mark at the end of the note", 'line one\nneeds the 12"'],
    ["a quote mark at the start of the note", '"AS IS" per cx\nvlog and diagnosis section full'],
  ])("keeps a multi-line note with %s in its own row", (_label, note) => {
    const rows = [BEFORE, noteRow(note), AFTER];
    expect(parseTicketCsv(csv(rows, unescaped))).toEqual([HEAD, ...rows]);
    expect(parseTicketCsv(csv(rows, q))).toEqual([HEAD, ...rows]); // and when the file is right to begin with
  });

  it("works when only the note is quoted", () => {
    const plain = [HEAD.join(","), '1008165622-11,Cy Poe,"the 12" pan\nDTR",Tech B,CL-Claimed', "400547432,Bob Ray,,,CL-Claimed"].join("\r\n");
    expect(parseTicketCsv(plain)).toEqual([HEAD, ["1008165622-11", "Cy Poe", 'the 12" pan\nDTR', "Tech B", "CL-Claimed"], ["400547432", "Bob Ray", "", "", "CL-Claimed"]]);
  });

  it("reads a file it can't help exactly as before", () => {
    for (const text of ["", "a,b\n1,2\n3", "a,b\r\n1\r\n2,3,4", 'a,b\n"x\ny",1\n"z " y\nw",2']) expect(parseTicketCsv(text)).toEqual(parseCsv(text));
  });
});

describe("isTicketNumber", () => {
  it("takes every kind AHS has", () => {
    for (const no of ["SA-5135277", "053998184139", "1008280144-10", "26001175244DF", "26001598045DFb", "ARW20260937860882", "BG33175RVQ67", "3887714E1", "I-I-I-I-9014970884-1-1", "615-979-4808BL-41", "i-SNW-104888368987", "'-2058950857BL-6", "150493", "3.89E+07"])
      expect(isTicketNumber(no), no).toBe(true);
  });
  it("turns down note text", () => {
    for (const no of ["CSR KEVIN", 'CSR KEVIN"', "KIAN 12/07 Under review", 'DTR"', "(No ACF)\"", "Paid", "vlog and diagnosis section full", "12/07/2026", "Percy called triage and requested to add DC97-16350Q on the tx.\"", '"'])
      expect(isTicketNumber(no), no).toBe(false);
  });
});

describe("flagBrokenRows", () => {
  /** Ticket No, Cx Name, Internal Note, Technician, Status, Created — a row that's whole always has Created. */
  const row = (...cells: string[]): TicketFileRow => ({ cells, ticketNo: cells[0], customer: cells[1], status: cells[4] });
  const ok = (no: string) => row(no, "Ann Lee", "note", "Tech", "CL-Claimed", "12/01/2026");
  const flags = (...rows: TicketFileRow[]) => flagBrokenRows(rows, 6);

  it("marks the note's lines and the ticket they came from", () => {
    expect(
      flags(
        ok("400547432"),
        row("400547278", "Cy Poe", "KIAN 12/09", "", "", ""),
        row("KIAN 12/07 Under review", "", "", "", "", ""),
        row('KIAN 12/02 PA SUB."', "12/07/2026", "12/08/2026", "Paid", "Not Diagnosed", ""),
        ok("400547522")
      )
    ).toEqual([null, "cut", "note", "note", null]);
  });

  it("marks a note line that happens to be a number", () => {
    const cut = row("400547278", "Cy Poe", "see other ticket", "", "", "");
    expect(flags(ok("400547432"), cut, row("015908384138", "", "", "", "", ""), row('DTR"', "", "", "", "", ""))).toEqual([null, "cut", "note", "note"]);
    expect(flags(ok("400547432"), cut, row("015908384138", "12/07/2026", "", "", "Not Diagnosed", ""))).toEqual([null, "cut", "note"]);
  });

  it("leaves the ticket above a footer or a blank row alone", () => {
    expect(flags(ok("400547432"), ok("400547278"), row("Total: 2", "", "", "", "", ""))).toEqual([null, null, "note"]);
    expect(flags(ok("400547432"), row("", "", "", "", "", ""), ok("400547278"))).toEqual([null, null, null]);
  });

  it("marks a ticket whose cells run past the headers", () => {
    expect(flags(ok("400547432"), row("400547278", "Cy Poe", 'the 12"', " then more", "Tech", "CL-Claimed", "12/01/2026"))).toEqual([null, "cut"]);
  });

  it("marks nothing in a normal file, short rows included", () => {
    expect(flags(ok("400547432"), row("400547278", "Cy Poe", "", "", "CL-Claimed", ""), row("400547522", "", "", "", "CL-Claimed", ""))).toEqual([null, null, null]);
  });
});
