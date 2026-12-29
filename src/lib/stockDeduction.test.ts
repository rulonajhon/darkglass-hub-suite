import { describe, expect, it } from "vitest";
import {
  autoMapColumns,
  buildStockItems,
  DEFAULT_STOCK_SETTINGS,
  findHeaderRow,
  checkImportRows,
  importDupBase,
  isCutByExcel,
  longNumberText,
  leftStockAs,
  mapAhsStockPart,
  monthSummary,
  orderedDespiteStock,
  parseImportRows,
  parseLooseDate,
  partDeadline,
  stockDistributorOf,
  ticketCandidates,
  ticketPartKey,
  topOtherBranch,
  usageByPartAndLocation,
  validDate,
  type AhsStockPart,
  type ImportRow,
  type PartOrderLine,
  type StockItem,
} from "./stockDeduction";

const TODAY = "2026-12-28";

function part(over: Partial<AhsStockPart> = {}): AhsStockPart {
  return {
    id: "p1",
    ticketId: "t1",
    ticketNo: "SA-1000001",
    location: "Atlanta",
    partNo: "WR55X10025",
    description: "THERMISTOR",
    partDist: "MARCONE-162468",
    status: "Not Used & Stocked",
    quantity: 1,
    price: 20,
    invoiceNo: "79116297-1",
    invoiceDate: "2026-10-01",
    poDate: "2026-09-30",
    receivedDate: null,
    ...over,
  };
}

function fileRow(over: Partial<ImportRow> = {}): ImportRow {
  return {
    id: "r1",
    importId: "i1",
    distributor: "SquareTrade",
    claimNo: "claim_000111222333",
    ticketId: "t9",
    ticketNo: "000111222333",
    location: "Memphis",
    partNo: "W10181986",
    description: "",
    supplier: "UED",
    invoiceNo: "",
    orderDate: "2026-12-15",
    shipDate: "2026-12-16",
    dueDate: "2027-01-14",
    trackingNo: "548986984083",
    qty: 1,
    price: null,
    coreCharged: "No",
    status: "not_used_stocked",
    statusByName: null,
    statusAt: null,
    ...over,
  };
}

describe("distributors and dates", () => {
  it("groups part_dist into the three distributors", () => {
    expect(stockDistributorOf("MARCONE-162468")).toBe("Marcone");
    expect(stockDistributorOf("Marcone- Birmingham / Montgomery")).toBe("Marcone");
    expect(stockDistributorOf("ENCOMPASS-BIRMINGHAM / MONTGOMERY")).toBe("Encompass");
    expect(stockDistributorOf("SquareTrade")).toBe("SquareTrade");
    expect(stockDistributorOf("NSA")).toBeNull();
    expect(stockDistributorOf(null)).toBeNull();
  });

  it("only trusts years 2000–2099", () => {
    expect(validDate("2026-10-01")).toBe("2026-10-01");
    expect(validDate("0003-08-01")).toBeNull();
    expect(validDate("")).toBeNull();
  });

  it("reads spreadsheet dates", () => {
    expect(parseLooseDate("12/15/2026")).toBe("2026-12-15");
    expect(parseLooseDate("1/14/2027")).toBe("2027-01-14");
    expect(parseLooseDate("12/15/26")).toBe("2026-12-15");
    expect(parseLooseDate("2026-12-15T05:00:00Z")).toBe("2026-12-15");
    expect(parseLooseDate(46371)).toBe("2026-12-15");
    expect(parseLooseDate("13/40/2026")).toBeNull();
    expect(parseLooseDate("not a date")).toBeNull();
    expect(parseLooseDate("")).toBeNull();
  });
});

describe("buildStockItems", () => {
  const build = (parts: AhsStockPart[], rows: ImportRow[] = [], ahsKeys = new Set<string>()) =>
    buildStockItems({ parts, ahsKeysOnFileTickets: ahsKeys, importRows: rows, settings: DEFAULT_STOCK_SETTINGS, today: TODAY });

  it("Marcone: 90 days from the invoice date", () => {
    const [it] = build([part()]);
    expect(it.deadline).toBe("2026-12-30");
    expect(it.daysLeft).toBe(2);
    expect(it.age).toBe(88);
    expect(it.baseLabel).toBe("Invoice");
    expect(it.amount).toBe(20);
  });

  it("Encompass: 30 days, PO date when the invoice date is a typo", () => {
    const [it] = build([part({ partDist: "ENCOMPASS", invoiceDate: "0003-08-15", poDate: "2026-11-20", quantity: 2, price: 12.5 })]);
    expect(it.baseLabel).toBe("PO");
    expect(it.deadline).toBe("2026-12-20");
    expect(it.daysLeft).toBe(-8);
    expect(it.amount).toBe(25);
  });

  it("only Not Used & Stocked and Defective count", () => {
    const items = build([
      part({ id: "a", status: "Part Ready" }),
      part({ id: "b", status: "Tech Pickup" }),
      part({ id: "c", status: "Hold for next vist" }),
      part({ id: "d", status: "Defective" }),
      part({ id: "e", status: "Not Used & Stocked", partDist: "NSA" }),
    ]);
    expect(items.map((i) => i.partId)).toEqual(["d"]);
  });

  it("a SquareTrade AHS line with no date takes the file's due date", () => {
    const p = part({ id: "st", ticketId: "t9", partNo: "W10181986", partDist: "SquareTrade", invoiceDate: null, poDate: null, price: 0 });
    const r = fileRow();
    const items = build([p], [r], new Set([ticketPartKey("t9", "w10181986")]));
    expect(items).toHaveLength(1);
    expect(items[0].key).toBe("part:st");
    expect(items[0].deadline).toBe("2027-01-14");
    expect(items[0].deadlineFromFile).toBe(true);
  });

  it("a file row whose part is on the AHS ticket isn't counted twice — even if the AHS line is Used", () => {
    const items = build([], [fileRow()], new Set([ticketPartKey("t9", "W10181986")]));
    expect(items).toHaveLength(0);
  });

  it("a file row on its own counts once Logistics marks it in stock", () => {
    expect(build([], [fileRow({ status: "not_checked" })])).toHaveLength(0);
    const [it] = build([], [fileRow()]);
    expect(it.key).toBe("import:r1");
    expect(it.deadline).toBe("2027-01-14");
    expect(it.daysLeft).toBe(17);
    expect(it.status).toBe("Not Used & Stocked");
    expect(it.uniqueId).toBe("548986984083");
  });

  it("a file row without a due date: SquareTrade from the order date, Marcone from the invoice (ship) date", () => {
    const [st] = build([], [fileRow({ dueDate: null })]);
    expect(st.deadline).toBe("2027-01-14");
    const [mc] = build([], [fileRow({ distributor: "Marcone", dueDate: null, orderDate: "2026-10-01", shipDate: "2026-10-03" })]);
    expect(mc.deadline).toBe("2027-01-01");
    expect(mc.baseLabel).toBe("Ship");
  });

  it("partDeadline (Part Return) agrees with buildStockItems", () => {
    const p = part({ partDist: "ENCOMPASS", invoiceDate: "2026-12-10" });
    const [it] = build([p]);
    expect(partDeadline(p, DEFAULT_STOCK_SETTINGS, TODAY)).toEqual({ deadline: it.deadline, daysLeft: it.daysLeft });
    expect(partDeadline({ partDist: "GE", invoiceDate: "2026-12-10", poDate: null, receivedDate: null }, DEFAULT_STOCK_SETTINGS, TODAY)).toEqual({ deadline: null, daysLeft: null });
  });
});

describe("import", () => {
  // Same layout as SquareTrade's parts list (names and e-mails made up).
  const sheet: unknown[][] = [
    ["Details for Count of email - email: SOMEONE@EXAMPLE.COM", "", ""],
    [],
    ["first_name", "last_name", "id", "date_call_created", "scheduled_repair_date", "technician", "email", "order_date", "part_distributor", "part_number", "ship_date", "tracking_number", "core_charged", "part_return_due_date"],
    ["Ann", "Test", "claim_000111222333", "12/15/2026", "12/21/2026", "GSL00000", "a@example.com", "12/15/2026", "UED", "eBG61305805", "12/16/2026", "552774328610", "No", "1/14/2027"],
    ["Ann", "Test", "claim_000111222333", "12/15/2026", "12/21/2026", "GSL00000", "a@example.com", "12/15/2026", "UED", "EBG61305805", "12/16/2026", "552774328610", "No", "1/14/2027"],
    ["Bob", "Test", "claim_000111222444", "12/16/2026", "12/28/2026", "GSL00000", "b@example.com", "12/16/2026", "MARCONE", "WH03X34137", "12/17/2026", "386961584371386000000000", "No", "1/15/2027"],
    ["", "", "", "", "", "", "", "", "", "", "", "", "", ""],
  ];

  it("finds the column names under the title line and maps SquareTrade's columns", () => {
    const h = findHeaderRow(sheet);
    expect(h).toBe(2);
    const map = autoMapColumns(sheet[h].map(String));
    expect(map).toMatchObject({
      claim: "id",
      partNo: "part_number",
      supplier: "part_distributor",
      orderDate: "order_date",
      shipDate: "ship_date",
      dueDate: "part_return_due_date",
      trackingNo: "tracking_number",
      coreCharged: "core_charged",
    });
    expect(map.description).toBeUndefined();
    expect(Object.values(map)).not.toContain("email");
    expect(Object.values(map)).not.toContain("first_name");
  });

  it("parses the rows (blank rows dropped, part # upper-cased, dates read)", () => {
    const h = findHeaderRow(sheet);
    const rows = parseImportRows(sheet, h, autoMapColumns(sheet[h].map(String)));
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({ claim: "claim_000111222333", partNo: "EBG61305805", supplier: "UED", orderDate: "2026-12-15", shipDate: "2026-12-16", dueDate: "2027-01-14", trackingNo: "552774328610", qty: 1, price: null });
    expect(rows[2].trackingNo).toBe("386961584371386000000000");
    // The same line twice (same tracking #) → the 2nd is skipped.
    expect(checkImportRows("SquareTrade", rows, [], new Set()).map((c) => [c.result, c.sameAsLine])).toEqual([["new", null], ["twice", 4], ["new", null]]);
  });

  it("ticket candidates: SquareTrade claim digits, PO # with branch / line endings dropped", () => {
    expect(ticketCandidates("claim_034222094134")).toEqual(["034222094134", "claim_034222094134"]);
    expect(ticketCandidates("SA-4814213-MG-3")).toEqual(["SA-4814213-MG-3", "SA-4814213-MG", "SA-4814213"]);
    expect(ticketCandidates("")).toEqual([]);
  });
});

describe("usage, ordered despite stock, this month", () => {
  const line = (over: Partial<PartOrderLine>): PartOrderLine => ({
    id: "o1", ticketId: "t5", ticketNo: "SA-2", location: "Atlanta", partNo: "WR55X10025", description: "", partDist: "MARCONE", status: "Used", poDate: "2026-12-10", quantity: 1, price: 20, ...over,
  });

  it("counts use per branch in the last 90 days and picks the other branch for a transfer", () => {
    const usage = usageByPartAndLocation([
      line({ id: "1", location: "Atlanta" }),
      line({ id: "2", location: "Memphis" }),
      line({ id: "3", location: "Memphis" }),
      line({ id: "4", location: "Nashville", status: "Part Ready" }),
      line({ id: "5", location: "Nashville", poDate: "2026-08-01" }),
    ], TODAY);
    expect(usage.get("WR55X10025")?.get("Atlanta")).toBe(1);
    expect(usage.get("WR55X10025")?.get("Memphis")).toBe(2);
    expect(usage.get("WR55X10025")?.has("Nashville")).toBe(false);
    expect(topOtherBranch(usage, "wr55x10025", "Atlanta")).toEqual({ location: "Memphis", count: 2 });
  });

  it("ordered despite stock: exact from the day's snapshot, estimated before snapshots", () => {
    const stockNow = buildStockItems({ parts: [part({ id: "s1", ticketId: "t1", invoiceDate: "2026-11-01" })], ahsKeysOnFileTickets: new Set(), importRows: [], settings: DEFAULT_STOCK_SETTINGS, today: TODAY });
    const orders = [
      line({ id: "o-est", ticketId: "t5", status: "Part Ready", poDate: "2026-12-05" }),
      line({ id: "o-before", ticketId: "t6", poDate: "2026-10-15" }),
      line({ id: "o-snap", ticketId: "t7", poDate: "2026-12-27" }),
      line({ id: "o-cancel", ticketId: "t8", status: "Cancelled", poDate: "2026-12-06" }),
    ];
    const snapshots = [{ snapDate: "2026-12-27", itemKey: "part:s1", distributor: "Marcone", location: "Atlanta", partNo: "WR55X10025", status: "Not Used & Stocked", qty: 1, amount: 20 }];
    const rows = orderedDespiteStock({ orders, stockNow, snapshots, today: TODAY });
    expect(rows.map((r) => [r.order.id, r.estimated])).toEqual([["o-snap", false], ["o-est", true]]);
  });

  it("this month: start + added − used − returned − other = now; goal and status", () => {
    const start = [
      { snapDate: "2026-12-01", itemKey: "part:a", distributor: "Marcone", location: "Atlanta", partNo: "X", status: "Not Used & Stocked", qty: 1, amount: 100 },
      { snapDate: "2026-12-01", itemKey: "part:b", distributor: "Marcone", location: "Atlanta", partNo: "Y", status: "Not Used & Stocked", qty: 1, amount: 50 },
      { snapDate: "2026-12-01", itemKey: "part:c", distributor: "Marcone", location: "Atlanta", partNo: "Z", status: "Defective", qty: 1, amount: 30 },
    ];
    const now = [
      { key: "part:a", location: "Atlanta", amount: 100, daysLeft: -3 },
      { key: "part:d", location: "Atlanta", amount: 10, daysLeft: 20 },
    ] as StockItem[];
    const [r] = monthSummary({ startSnapshot: start, stockNow: now, currentStatusByKey: new Map([["part:b", "Used"], ["part:c", "RA - Defect"]]), goalPct: 5 });
    expect(r).toMatchObject({ location: "Atlanta", start: 180, now: 110, added: 10, used: 50, returned: 30, other: 0, goal: 171, pastDeadline: 100 });
    expect(r.toGo).toBeLessThan(0);
    expect(r.changePct).toBeCloseTo(-70 / 180);
  });

  it("\"Jackson,TN\" and \"Jackson, TN\" are one branch everywhere (shown \"Jackson, TN\")", () => {
    const a = mapAhsStockPart({ id: "a", part_no: "X", part_dist: "MARCONE", status: "Defective", quantity: 1, part_price: 10, invoice_date: "2026-12-01", tickets: { ticket_no: "1", location: "Jackson,TN" } });
    const b = mapAhsStockPart({ id: "b", part_no: "X", part_dist: "ENCOMPASS", status: "Not Used & Stocked", quantity: 1, part_price: 5, invoice_date: "2026-12-01", tickets: { ticket_no: "2", location: "Jackson, TN" } });
    expect([a.location, b.location]).toEqual(["Jackson, TN", "Jackson, TN"]);
    const stock = buildStockItems({ parts: [a, b], ahsKeysOnFileTickets: new Set(), importRows: [], settings: DEFAULT_STOCK_SETTINGS, today: TODAY });
    const snap = [{ snapDate: "2026-12-01", itemKey: "part:a", distributor: "Marcone", location: "Jackson,TN", partNo: "X", status: "Defective", qty: 1, amount: 10 }];
    const rows = monthSummary({ startSnapshot: snap, stockNow: stock, currentStatusByKey: new Map(), goalPct: 5 });
    expect(rows.map((r) => [r.location, r.start, r.now])).toEqual([["Jackson, TN", 10, 15]]);
    const usage = usageByPartAndLocation([line({ id: "u1", partNo: "X", location: "Jackson,TN" }), line({ id: "u2", partNo: "X", location: "Jackson, TN" })], TODAY);
    expect(usage.get("X")?.get("Jackson, TN")).toBe(2);
    expect(topOtherBranch(usage, "X", "Jackson,TN")).toBeNull();
  });

  it("left-stock statuses", () => {
    expect(leftStockAs("Claimed")).toBe("used");
    expect(leftStockAs("RA - PNN")).toBe("returned");
    expect(leftStockAs("RA- DMG")).toBe("returned");
    expect(leftStockAs("returned")).toBe("returned");
    expect(leftStockAs("Part Ready")).toBe("other");
  });
});

describe("import duplicates", () => {
  type R = { line: number; claim: string; partNo: string; orderDate: string | null; shipDate: string | null; trackingNo: string };
  const row = (line: number, claim: string, partNo: string, orderDate: string | null, trackingNo = "", shipDate: string | null = null): R => ({ line, claim, partNo, orderDate, shipDate, trackingNo });
  const savedOf = (rows: R[], distributor: "Marcone" | "Encompass" | "SquareTrade" = "SquareTrade") =>
    rows.map((r) => ({ distributor, claimNo: r.claim, partNo: r.partNo, orderDate: r.orderDate, shipDate: r.shipDate, trackingNo: r.trackingNo }));
  /** Upload `rows` on top of `saved`: what's new, and the keys they'd be saved with. */
  const upload = (rows: R[], saved: R[] = [], keys: string[] = [], dist: "Marcone" | "Encompass" | "SquareTrade" = "SquareTrade", savedDist: "Marcone" | "Encompass" | "SquareTrade" = "SquareTrade") =>
    checkImportRows(dist, rows, savedOf(saved, savedDist), new Set(keys));
  const file = [
    row(4, "claim_034222094134", "WR55X10942", "2026-12-01", "552774328610"),
    row(5, "claim_034222094134", "WR55X10942", "2026-12-01", "552774328999"), // 2nd shipment of the same part
    row(6, "claim_034222094555", "EBG61305805", "2026-12-02", "386961584371386000000000"), // cut by Excel
  ];

  it("Excel's long numbers read the same from .xlsx and .csv", () => {
    expect(longNumberText(3.86961584371386e23)).toBe("386961584371386000000000");
    expect(longNumberText("3.86961584371386E+23")).toBe("386961584371386000000000");
    expect(longNumberText("386961584371386000000000")).toBe("386961584371386000000000");
    expect(longNumberText("552774328610")).toBe("552774328610");
    expect(longNumberText(552774328610)).toBe("552774328610");
    expect(longNumberText("1Z999AA10123456784")).toBe("1Z999AA10123456784");
    expect(isCutByExcel("386961584371386000000000")).toBe(true);
    expect(isCutByExcel("9400111899223100000123")).toBe(false);
    expect(isCutByExcel("552774328610")).toBe(false);
  });

  it("claim / part # written differently is the same part", () => {
    const a = importDupBase({ claim: "claim_034222094134", partNo: "WR55X10942", orderDate: "2026-12-01", shipDate: null });
    expect(importDupBase({ claim: "034222094134", partNo: "wr55x-10942", orderDate: "2026-12-01", shipDate: null })).toBe(a);
    expect(importDupBase({ claim: "34222094134", partNo: "WR55X 10942", orderDate: "2026-12-01", shipDate: null })).toBe(a);
    expect(importDupBase({ claim: "034222094134", partNo: "WR55X10942", orderDate: "2026-12-02", shipDate: null })).not.toBe(a);
  });

  it("first upload: every part is new, the 2nd shipment too, each with its own key", () => {
    const c = upload(file);
    expect(c.map((x) => x.result)).toEqual(["new", "new", "new"]);
    expect(new Set(c.map((x) => x.key)).size).toBe(3);
    expect(c[1]).toMatchObject({ sameAsLine: 4, unsure: false });
  });

  it("the same file again adds nothing", () => {
    const keys = upload(file).map((x) => x.key!);
    expect(upload(file, file, keys).map((x) => x.result)).toEqual(["saved", "saved", "saved"]);
  });

  it("the .xlsx copy (tracking #s turned into 3.86E+23) adds nothing", () => {
    const xlsx = file.map((r) => ({ ...r, trackingNo: longNumberText(r.trackingNo === "386961584371386000000000" ? 3.86961584371386e23 : r.trackingNo) }));
    expect(upload(xlsx, file).map((x) => x.result)).toEqual(["saved", "saved", "saved"]);
  });

  it("a later export with tracking #s filled in, or rows in another order, adds nothing", () => {
    const first = file.map((r) => ({ ...r, trackingNo: "" }));
    expect(upload(file, first).map((x) => x.result)).toEqual(["saved", "saved", "saved"]);
    expect(upload([...file].reverse(), file).map((x) => x.result)).toEqual(["saved", "saved", "saved"]);
  });

  it("uploaded under the wrong distributor: already saved, and says which", () => {
    const c = upload(file, file, [], "SquareTrade", "Marcone");
    expect(c.map((x) => [x.result, x.savedAs])).toEqual([["saved", "Marcone"], ["saved", "Marcone"], ["saved", "Marcone"]]);
  });

  it("a 3rd shipment, or a re-order on another day, is new; a returned one dropped from the file doesn't hide it", () => {
    const keys = upload(file).map((x) => x.key!);
    const third = row(7, "claim_034222094134", "WR55X10942", "2026-12-01", "552774328777");
    const reorder = row(8, "claim_034222094134", "WR55X10942", "2026-12-20", "552774300000");
    const c = upload([...file, third, reorder], file, keys);
    expect(c.map((x) => x.result)).toEqual(["saved", "saved", "saved", "new", "new"]);
    expect(keys).not.toContain(c[3].key);
    // Next week: the first shipment went back and is off the file; the 3rd one is still new.
    expect(upload([file[1], third], file, keys).map((x) => x.result)).toEqual(["saved", "new"]);
  });

  it("the same row twice in a file is skipped unless added anyway; once saved, both read as saved", () => {
    const twin = row(9, "claim_034222094134", "WR55X10942", "2026-12-01", "552774328610");
    expect(upload([file[0], twin]).map((x) => x.result)).toEqual(["new", "twice"]);
    const added = upload([file[0], twin], [], [], "SquareTrade", "SquareTrade");
    const both = checkImportRows("SquareTrade", [file[0], twin], [], new Set(), new Set([9]));
    expect(both.map((x) => x.result)).toEqual(["new", "new"]);
    expect(added[0].key).not.toBe(both[1].key);
    expect(upload([file[0], twin], [file[0], twin], both.map((x) => x.key!)).map((x) => x.result)).toEqual(["saved", "saved"]);
  });

  it("same claim, part and date with no tracking # to tell apart: counted twice, flagged", () => {
    const a = row(10, "SA-4814213-MG", "WR55X10942", null, "", "2026-12-05");
    const b = row(11, "SA-4814213-MG", "WR55X10942", null, "", "2026-12-05");
    const c = upload([a, b]);
    expect(c.map((x) => [x.result, x.unsure])).toEqual([["new", false], ["new", true]]);
    expect(upload([a, b], [a, b], c.map((x) => x.key!)).map((x) => x.result)).toEqual(["saved", "saved"]);
  });

  it("a new key never takes one already in the database", () => {
    const base = importDupBase(file[0]);
    const c = upload([file[0]], [], [`${base}|1`, `${base}|2`]);
    expect(c[0].key).toBe(`${base}|3`);
  });
});
