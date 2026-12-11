import { describe, expect, it } from "vitest";
import { afterTripFullText, afterTripLine, afterTripOf, afterTripText, asAfterTripKind, nextTripOf, transferRoute, type AfterTripInput } from "./flashTechAfterTrip";

let n = 0;
const trip = (over: Partial<AfterTripInput> = {}): AfterTripInput => ({
  id: `t${++n}`,
  technicianProfileId: "p1",
  technicianName: "Test Tech",
  destinationLocation: "Mobile",
  startDate: "2026-11-14",
  endDate: "2026-11-21",
  status: "Open",
  afterTrip: null,
  afterTripLocation: null,
  ...over,
});

describe("Flash Tech — what happens after a trip", () => {
  it("uses what was picked on the trip", () => {
    expect(afterTripOf(trip({ afterTrip: "home" }), [])).toEqual({ kind: "home", from: null, location: null, until: null });
    expect(afterTripText(afterTripOf(trip({ afterTrip: "transfer", afterTripLocation: "Tampa" }), [])!)).toBe("Transferring to Tampa");
    expect(afterTripText(afterTripOf(trip({ afterTrip: "transfer" }), [])!)).toBe("Transferring");
    // A branch left over from an earlier Transfer pick isn't shown on another one.
    expect(afterTripOf(trip({ afterTrip: "extend", afterTripLocation: "Tampa" }), [])?.location).toBeNull();
  });

  it("a transfer reads as from → to, with its last day once that trip is scheduled", () => {
    const a = trip({ destinationLocation: "St. Louis", startDate: "2026-11-29", endDate: "2026-12-22", afterTrip: "transfer", afterTripLocation: "Dallas" });
    expect(transferRoute(afterTripOf(a, [a]))).toBe("St. Louis → Dallas");
    expect(afterTripLine(afterTripOf(a, [a]))).toBe("St. Louis → Dallas");
    const b = trip({ destinationLocation: "Dallas", startDate: "2026-12-22", endDate: "2027-01-05" });
    expect(afterTripLine(afterTripOf(a, [a, b]))).toBe("St. Louis → Dallas · until 1/5");
    expect(afterTripFullText(afterTripOf(a, [a, b])!)).toBe("Transferring: St. Louis → Dallas, until 1/5");
    // The next trip goes somewhere else: its date isn't Dallas's.
    expect(afterTripOf(a, [a, { ...b, destinationLocation: "Memphis" }])).toEqual({ kind: "transfer", from: "St. Louis", location: "Dallas", until: null });
    // Picked without a branch: the next trip says where.
    expect(afterTripLine(afterTripOf({ ...a, afterTripLocation: null }, [a, b]))).toBe("St. Louis → Dallas · until 1/5");
  });

  it("where to isn't known yet, or it isn't a transfer", () => {
    expect(transferRoute(afterTripOf(trip({ afterTrip: "transfer" }), []))).toBeNull();
    expect(afterTripLine(afterTripOf(trip({ afterTrip: "transfer" }), []))).toBeNull();
    expect(afterTripLine(afterTripOf(trip({ afterTrip: "home" }), []))).toBeNull();
    expect(afterTripLine(null)).toBeNull();
  });

  it("a pick wins over the next trip", () => {
    const a = trip({ afterTrip: "home" });
    expect(afterTripOf(a, [a, trip({ startDate: "2026-11-21", endDate: "2026-11-23" })])).toEqual({ kind: "home", from: null, location: null, until: null });
  });

  it("a back-to-back trip to another branch is a transfer", () => {
    const a = trip();
    const b = trip({ startDate: "2026-11-21", endDate: "2026-11-23", destinationLocation: "Tallahassee" });
    expect(afterTripOf(a, [a, b])).toEqual({ kind: "transfer", from: "Mobile", location: "Tallahassee", until: "2026-11-23" });
    expect(afterTripOf(b, [a, b])).toBeNull();
  });

  it("a back-to-back trip to the same branch is an extended stay, the day after too", () => {
    const a = trip();
    expect(afterTripFullText(afterTripOf(a, [a, trip({ startDate: "2026-11-22", endDate: "2026-11-28" })])!)).toBe("Extending stay, until 11/28");
    // Overlapping the last days of this one.
    expect(afterTripOf(a, [a, trip({ startDate: "2026-11-19", endDate: "2026-11-28" })])?.kind).toBe("extend");
    // Across a month end.
    const c = trip({ startDate: "2026-11-22", endDate: "2026-11-30" });
    expect(afterTripOf(c, [c, trip({ startDate: "2026-12-01", endDate: "2026-12-04" })])?.kind).toBe("extend");
  });

  it("stays unknown when there is a gap, another technician, or the next trip is cancelled", () => {
    const a = trip();
    expect(afterTripOf(a, [a])).toBeNull();
    expect(afterTripOf(a, [a, trip({ startDate: "2026-11-23", endDate: "2026-11-28" })])).toBeNull();
    expect(afterTripOf(a, [a, trip({ technicianProfileId: "p2", startDate: "2026-11-21", endDate: "2026-11-28" })])).toBeNull();
    expect(afterTripOf(a, [a, trip({ status: "Cancelled", startDate: "2026-11-21", endDate: "2026-11-28" })])).toBeNull();
    // A trip inside this one isn't what comes after it.
    expect(afterTripOf(a, [a, trip({ startDate: "2026-11-16", endDate: "2026-11-18" })])).toBeNull();
  });

  it("finds the next trip for dates still being edited", () => {
    const b = trip({ startDate: "2026-12-22", endDate: "2027-01-05" });
    const editing = { id: "new", technicianProfileId: "p1", technicianName: "Test Tech", startDate: "2026-11-29", endDate: "2026-12-22" };
    expect(nextTripOf(editing, [b])?.id).toBe(b.id);
    expect(nextTripOf({ ...editing, endDate: "2026-12-18" }, [b])).toBeNull();
  });

  it("a cancelled trip has nothing after it", () => {
    expect(afterTripOf(trip({ status: "Cancelled", afterTrip: "home" }), [])).toBeNull();
  });

  it("matches by name when the trip isn't linked to a profile", () => {
    const a = trip({ technicianProfileId: null });
    expect(afterTripOf(a, [a, trip({ technicianProfileId: null, technicianName: " test tech", startDate: "2026-11-21", endDate: "2026-11-28" })])?.kind).toBe("extend");
    expect(afterTripOf(a, [a, trip({ technicianProfileId: "p1", startDate: "2026-11-21", endDate: "2026-11-28" })])).toBeNull();
  });

  it("ignores anything that isn't one of the three", () => {
    expect(asAfterTripKind("home")).toBe("home");
    expect(asAfterTripKind("later")).toBeNull();
    expect(asAfterTripKind(undefined)).toBeNull();
  });
});
