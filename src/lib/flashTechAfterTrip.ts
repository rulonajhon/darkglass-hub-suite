/**
 * Flash Tech — what happens on a trip's last day: the technician goes home,
 * transfers to another location, or extends the stay (migration 0519).
 *
 * Picked on the trip (Schedule / Edit Trip, or the Tracker's "After Trip"
 * column). When nothing is picked, a back-to-back next trip answers it: same
 * branch = extended, another branch = transferred. Going home is never
 * guessed — no next trip can also mean nobody has decided yet.
 */
export const AFTER_TRIP_KINDS = ["home", "transfer", "extend"] as const;
export type AfterTripKind = (typeof AFTER_TRIP_KINDS)[number];

export const AFTER_TRIP_LABELS: Record<AfterTripKind, string> = {
  home: "Going home",
  transfer: "Transferring",
  extend: "Extending stay",
};

export const asAfterTripKind = (v: unknown): AfterTripKind | null =>
  (AFTER_TRIP_KINDS as readonly unknown[]).includes(v) ? (v as AfterTripKind) : null;

/** The parts of a trip this needs. */
export interface AfterTripInput {
  id: string;
  technicianProfileId: string | null;
  technicianName: string;
  destinationLocation: string;
  startDate: string; // "YYYY-MM-DD"
  endDate: string; // "YYYY-MM-DD"
  status: string;
  afterTrip: AfterTripKind | null;
  afterTripLocation: string | null;
}

export interface AfterTrip {
  kind: AfterTripKind;
  /** Transfers: where from — the branch this trip was at. */
  from: string | null;
  /** Transfers: where to, when known. */
  location: string | null;
  /** Transfers / extensions: the last day of the next trip, once it's scheduled. */
  until: string | null;
}

const addDays = (iso: string, days: number): string => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

type TripPlace = Pick<AfterTripInput, "id" | "technicianProfileId" | "technicianName" | "startDate" | "endDate">;

const sameTechnician = (a: TripPlace, b: TripPlace): boolean =>
  a.technicianProfileId || b.technicianProfileId
    ? a.technicianProfileId === b.technicianProfileId
    : a.technicianName.trim().toLowerCase() === b.technicianName.trim().toLowerCase();

/** The technician's next trip, when it's back-to-back: it starts by the day after this one ends (it may overlap this one's last days). */
export function nextTripOf<T extends AfterTripInput>(trip: TripPlace, trips: readonly T[]): T | null {
  const latestStart = addDays(trip.endDate, 1);
  let next: T | null = null;
  for (const t of trips) {
    if (t.id === trip.id || t.status === "Cancelled" || !sameTechnician(t, trip)) continue;
    if (t.startDate <= trip.startDate || t.startDate > latestStart || t.endDate <= trip.endDate) continue;
    if (!next || t.startDate < next.startDate) next = t;
  }
  return next;
}

/** What happens after this trip, or null when it isn't known yet (or the trip is cancelled). */
export function afterTripOf<T extends AfterTripInput>(trip: T, trips: readonly T[]): AfterTrip | null {
  if (trip.status === "Cancelled") return null;
  const next = nextTripOf(trip, trips);
  const here = trip.destinationLocation;
  const kind = trip.afterTrip ?? (next ? (next.destinationLocation === here ? "extend" : "transfer") : null);
  if (kind === "transfer") {
    // The branch picked, else the one the next trip goes to.
    const location = trip.afterTripLocation ?? (next && next.destinationLocation !== here ? next.destinationLocation : null);
    return { kind, from: here, location, until: location && next?.destinationLocation === location ? next.endDate : null };
  }
  if (kind === "extend") return { kind, from: null, location: null, until: next?.destinationLocation === here ? next.endDate : null };
  return kind ? { kind, from: null, location: null, until: null } : null;
}

/** A transfer's "St. Louis → Dallas", or null when it isn't a transfer or where to isn't known yet. */
export const transferRoute = (a: AfterTrip | null | undefined): string | null =>
  a?.kind === "transfer" && a.from && a.location ? `${a.from} → ${a.location}` : null;

/** "Going home", "Transferring to Mobile", "Extending stay". */
export const afterTripText = (a: AfterTrip): string =>
  a.kind === "transfer" && a.location ? `Transferring to ${a.location}` : AFTER_TRIP_LABELS[a.kind];

const monthDay = (iso: string): string => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;

/** The calendar's second line on the last day: "St. Louis → Dallas · until 1/5", "until 12/19", or null. */
export function afterTripLine(a: AfterTrip | null | undefined): string | null {
  const parts = [transferRoute(a), a?.until ? `until ${monthDay(a.until)}` : null].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

/** In full: "Transferring: St. Louis → Dallas, until 1/5", "Extending stay, until 12/19", "Going home". */
export function afterTripFullText(a: AfterTrip): string {
  const route = transferRoute(a);
  return `${route ? `${AFTER_TRIP_LABELS.transfer}: ${route}` : afterTripText(a)}${a.until ? `, until ${monthDay(a.until)}` : ""}`;
}
