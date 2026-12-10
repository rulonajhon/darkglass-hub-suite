import { describe, expect, it } from "vitest";
import { explainChange } from "./PayrollTrendTab";

describe("explainChange", () => {
  it("splits regular pay into hours and rate, and the parts add up to the gross change", () => {
    const prev = { gross: 640 + 300 + 100, regularHours: 80, rate: 8, regularPay: 640, otPay: 0, commission: 300, grossReimb: 100 };
    const cur = { gross: 108 + 50 + 20 + 40 - 10, regularHours: 12, rate: 9, regularPay: 108, otPay: 50, commission: 20, grossReimb: 40, grossDeduct: 10 };
    const { diff, drivers } = explainChange(prev, cur);
    expect(diff).toBeCloseTo(cur.gross - prev.gross);
    const by = Object.fromEntries(drivers.map((d) => [d.label, d.impact]));
    expect(by.Hours).toBeCloseTo(-68 * 8);
    expect(by.Rate).toBeCloseTo(12);
    expect(by.Overtime).toBeCloseTo(50);
    expect(by.Commission).toBeCloseTo(-280);
    expect(by.Reimbursements).toBeCloseTo(-60);
    expect(by.Deductions).toBeCloseTo(-10);
    expect(by.Other ?? 0).toBeCloseTo(0);
    expect(drivers.reduce((s, d) => s + d.impact, 0)).toBeCloseTo(diff!);
  });
  it("adds taxes when explaining Total pay", () => {
    const { diff, drivers } = explainChange({ total: 900, taxes: 100, regularPay: 1000 }, { total: 850, taxes: 150, regularPay: 1000 }, "total");
    expect(diff).toBe(-50);
    expect(drivers).toEqual([{ label: "Taxes", text: expect.any(String), impact: -50 }]);
  });
  it("puts what it can't name under Other", () => {
    const { drivers } = explainChange({ gross: 500, regularPay: 500 }, { gross: 700, regularPay: 500 });
    expect(drivers).toEqual([{ label: "Other", text: expect.any(String), impact: 200 }]);
  });
  it("says when there's no earlier pay", () => {
    expect(explainChange(undefined, { gross: 10 }).diff).toBeNull();
  });
});

import { customLineQuantities, ticketCategoryCounts } from "./PayrollHistoryTab";
import type { TechCustomPayItem } from "@/lib/supabase/techPayroll";

describe("customLineQuantities", () => {
  const line = (label: string, value: number, rate: number, isWageIncludable = true) =>
    ({ id: label, profileId: "p", periodStart: "2026-10-11", periodEnd: "2026-10-24", label, value, rate, isWageIncludable, sortOrder: 0, workWeekStart: null }) as unknown as TechCustomPayItem;
  it("counts only ticket lines (A'Dejaun Tyson 10/11–10/24: 49, not 99)", () => {
    const q = customLineQuantities([
      line("Week 1 Minor", 22, 25),
      line("Week 1 Redo", 3, -25),
      line("Week 1 SQT", 3, 25),
      line("Week 1 Carryover", 3, 25),
      line("Week 1 OW Commission", 50, 0.2),
      line("Week 1 Customer check", 1, -75, false),
      line("Week 1 Mileage", 1748.8, 0.2, false),
      line("Week 1 Tip", 1, 7.5, false),
      line("Week 2 Minor", 20, 25),
      line("Week 2 Redo", 5, -25),
      line("Week 2 SQT", 1, 25),
      line("Week 2 Google Review", 1, 5),
      line("Week 2 Seal Repair R600", 1, 70),
    ]);
    expect(q.tickets).toBe(50);
    expect(q.miles).toBeCloseTo(1748.8);
  });
  it("breaks tickets out by category", () => {
    const counts = ticketCategoryCounts([
      line("Week 1 Minor", 22, 25),
      line("Week 1 Redo", 3, -25),
      line("Week 1 SQT", 3, 25),
      line("Week 1 Carryover", 3, 25),
      line("Week 1 OW Commission", 50, 0.2),
      line("Week 2 Minor", 20, 25),
      line("Week 2 Redo", 5, -25),
      line("Week 2 SQT", 1, 25),
      line("Week 2 Google Review", 1, 5),
      line("Week 2 Seal Repair R600", 1, 70),
      line("Week 2 Major", 2, 50),
      line("Week 2 2 Man Job", 1, 30),
    ]);
    expect(Object.fromEntries(counts)).toEqual({ minor: 42, redo: 8, sqt: 4, carryover: 3, seal: 1, major: 2, twoMan: 1 });
  });
});
