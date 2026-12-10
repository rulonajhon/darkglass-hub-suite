import { beforeEach, describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";

// Import Bulk Tickets: ticket numbers Excel changed. Runs the real import in
// preview mode — Square Trade zeros are put back, Midea / Samsung numbers are
// added, and numbers that may be wrong are listed instead of added.

const db = vi.hoisted(() => ({ existing: [] as string[], zip: "23502" }));

vi.mock("./client", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        in: async (_col: string, nos: string[]) => ({
          data: db.existing
            .filter((no) => nos.includes(no))
            .map((ticket_no) => ({ ticket_no, status: "CL-Claimed", schedule_date: null, technician: "Tech", customers: { zip: db.zip } })),
          error: null,
        }),
      }),
    }),
  },
}));
vi.mock("./selectAllPages", () => ({ selectAllPages: async () => ({ data: [], error: null }) }));
vi.mock("./tickets", () => ({ invalidateCompanyTicketsCache: () => {} }));
vi.mock("./erBackfill", () => ({ invalidateErBackfillIds: () => {} }));

import { importTickets, looksLikeTicketExport, mayBeExcelChanged, readImportFile, squareTradeTicketNo } from "./ticketBulkImport";

type Row = [no: string | number, source: string];
const HEAD = ["TicketNo", "StatusDesc", "CxUserName", "CxZipCode", "MfgName"];
const table = (rows: Row[]) => [HEAD, ...rows.map(([no, source], i) => [no, "CL-Claimed", `Customer ${i}`, "23502", source])];
const asCsv = (rows: Row[]) => new File([table(rows).map((r) => r.join(",")).join("\r\n")], "tickets.csv", { type: "text/csv" });
const asXlsx = (rows: Row[]) =>
  new File([XLSX.write({ SheetNames: ["Tickets"], Sheets: { Tickets: XLSX.utils.aoa_to_sheet(table(rows)) } }, { type: "array", bookType: "xlsx" })], "tickets.xlsx");
const preview = async (file: File) => importTickets(await readImportFile(file), undefined, { dryRun: true });
const onExisting = (s: Awaited<ReturnType<typeof preview>>) => [...s.unchanged, ...s.updated.map((u) => u.ticketNo)];

const SQT = "SQUARE TRADE";
const REAL: Row[] = [["004704794135", SQT], ["008093794134", SQT], ["097633894137", SQT], ["150493", "*SPPN"], ["002331894136", SQT], ["4187522999", "Samsung"], ["400547999", "Call in"]];
const IN_EXCEL: Row[] = REAL.map(([no, source]) => [Number(no), source]);
const ALL_NOS = REAL.map(([no]) => no as string);

beforeEach(() => {
  db.existing = [];
  db.zip = "23502";
});

describe("tickets that start with 0", () => {
  it.each([
    ["a CSV as downloaded", () => asCsv(REAL)],
    ["an Excel file with text numbers", () => asXlsx(REAL)],
    ["an Excel file that dropped the zeros", () => asXlsx(IN_EXCEL)],
    ["a CSV re-saved in Excel", () => asCsv(IN_EXCEL)],
  ])("are added with their right numbers from %s", async (_label, file) => {
    const s = await preview(file());
    expect(s.added).toEqual(ALL_NOS);
    expect(s.skippedExcelNumbers).toEqual([]);
  });

  it("lists the numbers it put zeros back on, and only those", async () => {
    expect((await preview(asCsv(REAL))).restoredZeros).toEqual([]);
    expect((await preview(asCsv(IN_EXCEL))).restoredZeros).toEqual([
      { fileNo: "4704794135", ticketNo: "004704794135" },
      { fileNo: "8093794134", ticketNo: "008093794134" },
      { fileNo: "97633894137", ticketNo: "097633894137" },
      { fileNo: "2331894136", ticketNo: "002331894136" },
    ]);
  });

  it("match the ticket already in AHS instead of being added again", async () => {
    db.existing = ["004704794135", "097633894137"];
    for (const file of [asXlsx(IN_EXCEL), asCsv(IN_EXCEL)]) {
      const s = await preview(file);
      expect(onExisting(s)).toEqual(["004704794135", "097633894137"]);
      expect(s.added).toEqual(["008093794134", "150493", "002331894136", "4187522999", "400547999"]);
      expect(s.skippedExcelNumbers).toEqual([]);
    }
  });

  it("match it even when the zeros were typed back wrong", async () => {
    db.existing = ["004704794135", "011775594137"];
    const s = await preview(asCsv([["04704794135", SQT], ["0011775594137", ""]]));
    expect(onExisting(s)).toEqual(["004704794135", "011775594137"]);
    expect(s.added).toEqual([]);
  });

  it("count once when the file has the right and the changed number", async () => {
    const s = await preview(asCsv([["004704794135", SQT], ["4704794135", SQT]]));
    expect(s.added).toEqual(["004704794135"]);
    expect(s.skippedDuplicate).toEqual(["004704794135"]);
  });
});

describe("Midea and Samsung numbers", () => {
  it("are added from an Excel file", async () => {
    const s = await preview(asXlsx([[4187522999, "Samsung"], [400547999, "Call in"], [400547700, ""], [4187524131, "Samsung"]]));
    expect(s.added).toEqual(["4187522999", "400547999", "400547700", "4187524131"]);
    expect(s.restoredZeros).toEqual([]);
    expect(s.skippedExcelNumbers).toEqual([]);
  });

  it("are added from a file that also has Excel-changed numbers", async () => {
    db.existing = ["3890096E1"];
    const s = await preview(asCsv([["38900960", "AIG WARRANTY"], ["400547999", ""], ["4187522999", ""]]));
    expect(onExisting(s)).toEqual(["3890096E1"]);
    expect(s.added).toEqual(["400547999", "4187522999"]);
  });
});

describe("numbers that may still be wrong are listed, not added", () => {
  it("AIG numbers without their E, from any file", async () => {
    for (const file of [asCsv([["38900960", "AIG WARRANTY"]]), asXlsx([[38900960, "AIG WARRANTY"]])]) {
      const s = await preview(file);
      expect(s.added).toEqual([]);
      expect(s.skippedExcelNumbers).toEqual(["38900960"]);
    }
  });

  it("3.89E+07", async () => {
    expect((await preview(asCsv([["3.89E+07", ""]]))).skippedExcelNumbers).toEqual(["3.89E+07"]);
  });

  it("in an Excel file: what looks like an E number or a Square Trade number the file doesn't name", async () => {
    const s = await preview(asXlsx([[38900960, ""], [2331894136, "Call in"]]));
    expect(s.added).toEqual([]);
    expect(s.skippedExcelNumbers).toEqual(["38900960", "2331894136"]);
  });

  it("real AIG numbers and the same shapes in an untouched CSV are still added", async () => {
    const s = await preview(asCsv([["3890096E1", "AIG WARRANTY"], ["12345670", "ASSURANT SOLUTIONS"]]));
    expect(s.added).toEqual(["3890096E1", "12345670"]);
  });
});

describe("squareTradeTicketNo", () => {
  it("leaves every other brand's number alone", () => {
    for (const no of ["150493", "147691", "4187522999", "400547999", "4187524131", "400544131", "073476068", "09018316073", "SA-6237700", "3890096E1", "26001278516DFb", "1008165622-11", ""]) expect(squareTradeTicketNo(no, false)).toBeNull();
    expect(squareTradeTicketNo("150493", true)).toBeNull();
    expect(squareTradeTicketNo("144131", true)).toBeNull();
  });
  it("keeps a right number as it is", () => {
    expect(squareTradeTicketNo("097633894137", true)).toBe("097633894137");
  });
});

describe("mayBeExcelChanged", () => {
  it("only doubts plain numbers when the file went through Excel", () => {
    expect(mayBeExcelChanged("38900960", "", false)).toBe(false);
    expect(mayBeExcelChanged("38900960", "", true)).toBe(true);
    expect(mayBeExcelChanged("150493", "", true)).toBe(false);
    expect(mayBeExcelChanged("SA-6237700", "GE", true)).toBe(false);
  });
});

describe("notes that were split over several rows", () => {
  const HEADERS = ["Ticket No", "Src/Brand", "Cx Name", "Internal Note", "Technician", "Schedule", "Status", "Created"];
  const whole = (no: string) => [no, "Samsung", "Ann Lee", "called", "Tech", "12/09/2026", "CL-Completed", "12/01/2026"];
  /** The 12/10 file: one ticket's note cut at its line breaks, the rest of its row under the wrong headers. */
  const SPLIT = [
    HEADERS,
    whole("4187522999"),
    ["400547278", "Call in", "Cy Poe", "KIAN 12/09 called", "", "", "", ""],
    ["KIAN 12/07 Under review", "", "", "", "", "", "", ""],
    ["KIAN 12/04 Under review", "", "", "", "", "", "", ""],
    ['KIAN 12/02 PA SUB."', "Tech B", "02/30/2026", "Paid", "", "02/30/2026", "Not Diagnosed", ""],
    whole("4187524131"),
  ];
  const quoted = (t: string[][]) => t.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\r\n");
  const files = (): [string, File][] => [
    ["xlsx", new File([XLSX.write({ SheetNames: ["S"], Sheets: { S: XLSX.utils.aoa_to_sheet(SPLIT) } }, { type: "array", bookType: "xlsx" })], "t.xlsx")],
    ["csv", new File([quoted(SPLIT)], "t.csv", { type: "text/csv" })],
  ];

  it("aren't imported as tickets", async () => {
    for (const [kind, file] of files()) {
      const s = await preview(file);
      expect(s.added, kind).toEqual(["4187522999", "4187524131"]);
      expect(s.cutOffRows, kind).toEqual(["400547278"]);
      expect(s.noteRows, kind).toEqual([
        { line: 4, text: "KIAN 12/07 Under review" },
        { line: 5, text: "KIAN 12/04 Under review" },
        { line: 6, text: 'KIAN 12/02 PA SUB."' },
      ]);
    }
  });

  it("leave a ticket already in AHS as it is", async () => {
    db.existing = ["400547278"];
    for (const [, file] of files()) expect(onExisting(await preview(file))).toEqual([]);
  });

  it("are read whole when the file still shows where each row ends", async () => {
    const note = 'needs the 12" pan\nKIAN 12/07 Under review\nKIAN 12/02 PA SUB.';
    const row = ["400547278", "Call in", "Cy Poe", note, "Tech", "12/09/2026", "CL-Completed", "12/01/2026"];
    const text = [HEADERS, whole("4187522999"), row, whole("4187524131")].map((r) => r.map((c) => `"${c}"`).join(",")).join("\r\n");
    const rows = await readImportFile(new File([text], "t.csv", { type: "text/csv" }));
    expect(rows[1]).toMatchObject({ TicketNo: "400547278", NoteInternal: note, StatusDesc: "CL-Completed", ScheduleDate: "2026-12-09" });
    const s = await importTickets(rows, undefined, { dryRun: true });
    expect(s.added).toEqual(["4187522999", "400547278", "4187524131"]);
    expect([s.noteRows, s.cutOffRows]).toEqual([[], []]);
  });

  it("don't stop the file from being recognised when they're at the top", async () => {
    const rows = await readImportFile(new File([quoted([SPLIT[0], ...SPLIT.slice(2)])], "t.csv", { type: "text/csv" }));
    expect(looksLikeTicketExport(rows)).toBe(true);
  });
});
