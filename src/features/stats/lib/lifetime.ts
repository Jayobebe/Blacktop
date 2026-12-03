/**
 * The figures behind the Stats page's instruments, worked out from the rides
 * on the phone (the rider's own: passenger rides only in `together`). Totals
 * that must survive Burn trips come from `useRideHistory().stats` instead;
 * these are the shapes (days, places, vehicles, peaks and which ride set them).
 * Reads nothing a ride keeps packed (its track), so it's cheap.
 */
import type { RideSession } from '@/types/blacktop';

export interface Lifetime {
  rides: number;
  /** Ride with the longest distance / time, and the one that set each peak. */
  longest: { id: string; miles: number; at: string } | null;
  longestTime: { id: string; seconds: number } | null;
  topSpeed: { id: string; mph: number } | null;
  avgSpeed: number;
  lean: { id: string; left: number; right: number } | null;
  g: { id: string; g: number } | null;
  /** Lifetime friction circle: the largest envelope per direction, the largest peak per axis. */
  gEnvelope: number[] | null;
  gMax: { left: number; right: number; brake: number; accel: number } | null;
  /** Miles a day (yyyy-mm-dd), and the weekday ridden most (0 = Monday). */
  days: Map<string, number>;
  favouriteDay: number | null;
  /** Weeks in a row with a ride, up to this week (or last, if this one isn't ridden yet), and the best run. */
  streak: number;
  bestStreak: number;
  /** The last 12 weeks, oldest first: ridden or not. */
  recentWeeks: boolean[];
  /** Towns by how many rides passed through them. */
  places: Array<{ name: string; rides: number }>;
  climbing: { gain: number; climbs: number; rides: number; highest: { id: string; m: number } | null } | null;
  vehicles: Array<{ bikeId: string; miles: number; rides: number }>;
  together: { solo: number; convoy: number; passenger: number; convoyRides: number };
}

export const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Monday of the week a date falls in, at midnight. */
export function weekStart(d: Date): Date {
  const m = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  m.setDate(m.getDate() - ((m.getDay() + 6) % 7));
  return m;
}

export function lifetime(all: RideSession[], now = new Date()): Lifetime {
  const own = all.filter((r) => !r.passenger && r.endedAt);
  const out: Lifetime = {
    rides: own.length,
    longest: null,
    longestTime: null,
    topSpeed: null,
    avgSpeed: 0,
    lean: null,
    g: null,
    gEnvelope: null,
    gMax: null,
    days: new Map(),
    favouriteDay: null,
    streak: 0,
    bestStreak: 0,
    recentWeeks: [],
    places: [],
    climbing: null,
    vehicles: [],
    together: { solo: 0, convoy: 0, passenger: 0, convoyRides: 0 },
  };
  const weekday = new Array(7).fill(0);
  const towns = new Map<string, number>();
  const bikes = new Map<string, { miles: number; rides: number }>();
  const weeks = new Set<number>();
  let miles = 0;
  let seconds = 0;
  let gain = 0;
  let climbs = 0;
  let climbRides = 0;
  let highest: { id: string; m: number } | null = null;

  for (const r of all) if (r.passenger) out.together.passenger += r.distance || 0;
  for (const r of own) {
    const d = new Date(r.startedAt);
    // A ride with no date (burned before its line was kept) counts in every total, on no day.
    const dated = !Number.isNaN(d.getTime());
    const dist = r.distance || 0;
    miles += dist;
    seconds += r.duration || 0;
    if (dated) {
      const key = dayKey(d);
      out.days.set(key, (out.days.get(key) ?? 0) + dist);
      weekday[(d.getDay() + 6) % 7] += 1;
      weeks.add(weekStart(d).getTime());
      if (!out.longest || dist > out.longest.miles) out.longest = { id: r.id, miles: dist, at: r.startedAt };
    }
    if (!out.longestTime || (r.duration || 0) > out.longestTime.seconds) out.longestTime = { id: r.id, seconds: r.duration || 0 };
    if (r.maxSpeed > 0 && (!out.topSpeed || r.maxSpeed > out.topSpeed.mph)) out.topSpeed = { id: r.id, mph: r.maxSpeed };
    const left = r.maxLeanLeft || 0;
    const right = r.maxLeanRight || 0;
    if (left || right) {
      const deepest = Math.max(left, right);
      const had = out.lean ? Math.max(out.lean.left, out.lean.right) : 0;
      // The page shows the deepest each side: keep both, and the ride that set the deeper.
      out.lean = {
        id: deepest > had ? r.id : out.lean!.id,
        left: Math.max(out.lean?.left ?? 0, left),
        right: Math.max(out.lean?.right ?? 0, right),
      };
    }
    if (r.maxGForce && (!out.g || r.maxGForce > out.g.g)) out.g = { id: r.id, g: r.maxGForce };
    if (r.gEnvelope?.length) {
      const e = out.gEnvelope ?? new Array(r.gEnvelope.length).fill(0);
      r.gEnvelope.forEach((v, i) => (e[i] = Math.max(e[i] ?? 0, v || 0)));
      out.gEnvelope = e;
    }
    if (r.gMax) {
      const m = out.gMax ?? { left: 0, right: 0, brake: 0, accel: 0 };
      out.gMax = { left: Math.max(m.left, r.gMax.left), right: Math.max(m.right, r.gMax.right), brake: Math.max(m.brake, r.gMax.brake), accel: Math.max(m.accel, r.gMax.accel) };
    }
    for (const name of new Set((r.places ?? []).map((p) => p.name).filter(Boolean))) towns.set(name, (towns.get(name) ?? 0) + 1);
    if (r.elevation) {
      gain += r.elevation.gain;
      climbs += r.elevation.climbs;
      climbRides += 1;
      if (!highest || r.elevation.max > highest.m) highest = { id: r.id, m: r.elevation.max };
    }
    if (r.bikeId) {
      const b = bikes.get(r.bikeId) ?? { miles: 0, rides: 0 };
      bikes.set(r.bikeId, { miles: b.miles + dist, rides: b.rides + 1 });
    }
    if (r.isConvoyRide) {
      out.together.convoy += dist;
      out.together.convoyRides += 1;
    } else out.together.solo += dist;
  }

  out.avgSpeed = seconds > 0 ? miles / (seconds / 3600) : 0;
  const most = Math.max(...weekday);
  out.favouriteDay = most > 0 ? weekday.indexOf(most) : null;
  out.places = [...towns].map(([name, rides]) => ({ name, rides })).sort((a, b) => b.rides - a.rides || a.name.localeCompare(b.name));
  out.climbing = climbRides ? { gain, climbs, rides: climbRides, highest } : null;
  out.vehicles = [...bikes].map(([bikeId, v]) => ({ bikeId, ...v })).sort((a, b) => b.miles - a.miles);

  // Weeks in a row: from this week back (last week if this one has no ride yet).
  const WEEK = 7 * 864e5;
  const thisWeek = weekStart(now).getTime();
  const step = (t: number) => weekStart(new Date(t - WEEK + 12 * 3600e3)).getTime();
  let w = weeks.has(thisWeek) ? thisWeek : step(thisWeek);
  while (weeks.has(w)) {
    out.streak += 1;
    w = step(w);
  }
  const sorted = [...weeks].sort((a, b) => a - b);
  let run = 0;
  let prev = -Infinity;
  for (const t of sorted) {
    run = step(t) === prev ? run + 1 : 1;
    out.bestStreak = Math.max(out.bestStreak, run);
    prev = t;
  }
  let k = thisWeek;
  const recent: boolean[] = [];
  for (let i = 0; i < 12; i++) {
    recent.unshift(weeks.has(k));
    k = step(k);
  }
  out.recentWeeks = recent;
  return out;
}
