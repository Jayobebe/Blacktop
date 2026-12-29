/**
 * What a part has been through since it was fitted: distance, rides, corners each way, track days, and when it'll
 * have done what the rider expects of it at the pace they ride. Added up from the vehicle's rides, never measured.
 * Imports nothing of the app's but types, so `npm run parts:check` runs it in Node.
 */
import type { Part, PartKind, VehicleLedger } from './ledger';

const DAY = 86_400_000;
const KM_PER_MI = 1.609344;

/** A ride as the story needs it. `corners` is null where they were never counted (its track had already gone). */
export interface StoryRide {
  at: number;
  /** Miles. */
  distance: number;
  corners: { left: number; right: number } | null;
  track?: { trackName: string; laps: number } | null;
}
/** What it had done for keepers before this one: it travels with a hand-over, since their rides don't count here. */
export interface PartPast {
  rides: number;
  left: number;
  right: number;
  trackDays: number;
  laps: number;
}
export interface PartStory extends PartPast {
  km: number;
  /** Rides whose corners were never counted. */
  uncounted: number;
  /** The circuits it's been round, most laps first. */
  circuits: string[];
  /** How far the last one of its kind went, when there was one. */
  last: { name: string; km: number } | null;
  /** When it'll have gone as far as it's expected to, at the last 60 days' pace; null without a life set, once past it, or with too little riding to say. */
  wornBy: number | null;
}

export function kmADay(rides: StoryRide[], now = Date.now()): number {
  return rides.filter((r) => r.at >= now - 60 * DAY && r.at <= now).reduce((n, r) => n + r.distance * KM_PER_MI, 0) / 60;
}

/** When a part reaches the life the rider gave it. */
export function wornBy(p: Part, odometerKm: number, perDay: number, now = Date.now()): number | null {
  if (!p.lifeKm || p.replacedAt || perDay < 0.3) return null;
  const left = p.lifeKm - (odometerKm - p.fittedKm);
  const days = left / perDay;
  // Years off, it's a guess about the rider rather than the part.
  return left <= 0 || days > 730 ? null : now + days * DAY;
}

export function partStory(p: Part, parts: Part[], rides: StoryRide[], odometerKm: number, now = Date.now()): PartStory {
  const mine = rides.filter((r) => r.at >= p.fittedAt && r.at < (p.replacedAt ?? Infinity));
  const past = p.before ?? { rides: 0, left: 0, right: 0, trackDays: 0, laps: 0 };
  const laps = new Map<string, number>();
  const days = new Set<string>();
  for (const r of mine) {
    if (!r.track) continue;
    laps.set(r.track.trackName, (laps.get(r.track.trackName) ?? 0) + r.track.laps);
    days.add(new Date(r.at).toDateString());
  }
  const before = parts
    .filter((x) => x.id !== p.id && x.kind === p.kind && x.kind !== 'other' && x.replacedAt && x.replacedAt <= p.fittedAt + DAY && x.replacedKm != null)
    .sort((a, b) => b.replacedAt! - a.replacedAt!)[0];
  const sum = (f: (r: StoryRide) => number) => mine.reduce((n, r) => n + f(r), 0);
  return {
    km: Math.max(0, (p.replacedKm ?? odometerKm) - p.fittedKm),
    rides: past.rides + mine.length,
    left: past.left + sum((r) => r.corners?.left ?? 0),
    right: past.right + sum((r) => r.corners?.right ?? 0),
    uncounted: mine.filter((r) => !r.corners).length,
    trackDays: past.trackDays + days.size,
    laps: past.laps + [...laps.values()].reduce((a, b) => a + b, 0),
    circuits: [...laps].sort((a, b) => b[1] - a[1]).map(([name]) => name),
    last: before ? { name: before.name, km: before.replacedKm! - before.fittedKm } : null,
    wornBy: wornBy(p, odometerKm, kmADay(rides, now), now),
  };
}

/** The odometer on a day gone by: today's, less what's been ridden since. */
export function odometerOn(at: number, rides: StoryRide[], odometerKm: number): number {
  return Math.max(0, odometerKm - rides.filter((r) => r.at >= at).reduce((n, r) => n + r.distance * KM_PER_MI, 0));
}

/** The ledger's parts as they're handed over: each carrying what it's done so far. */
export function partsWithPast(v: VehicleLedger, rides: StoryRide[], odometerKm: number): Part[] {
  return v.parts.map((p) => {
    const { rides: n, left, right, trackDays, laps } = partStory(p, v.parts, rides, odometerKm);
    return { ...p, before: { rides: n, left, right, trackDays, laps } };
  });
}

/** Tyres are the ones worn by corners; the rest by distance and the track. */
export const isTyre = (k: PartKind) => k === 'tyre_front' || k === 'tyre_rear';
