import { dropTripRides } from './trips';
import { isDemoModeActive } from '@/lib/demoMode';
import { readRides, writeRides } from './rideStore';
import { cornersOf } from './rideCorners';

import { RideSession } from '@/types/blacktop';

/**
 * Burn trips: unstarred rides older than the chosen window are deleted from
 * Ride History to save storage. Their numbers are folded into a small
 * per-vehicle archive first, so lifetime stats (totals, top speed, vehicle
 * odometers and card tiers) don't move when the rides disappear.
 */

export type BurnTripsInterval = 'off' | 'week' | 'month';


export const BURNED_TOTALS_KEY = 'blacktop_burned_ride_totals';
/** Burned rides' logbook lines (no GPS), keyed by bikeId: the logbook keeps them after a burn. */
export const BURNED_LOG_KEY = 'blacktop_burned_log_rides';

export interface BurnedLogRide {
  id: string;
  startedAt: string;
  endedAt: string | null;
  name?: string;
  isConvoyRide: boolean;
  distance: number;
  duration: number;
  averageSpeed: number;
  maxSpeed: number;
  maxLeanLeft: number;
  maxLeanRight: number;
  maxGForce?: number;
  earnedBadges?: RideSession['earnedBadges'];
  track?: { trackName: string; laps: number; bestLapMs: number | null };
  /** The towns it passed through and the climbing, for Stats and Wrapped (none on lines burned before 2026-12-03). */
  places?: string[];
  climb?: { gain: number; loss: number; max: number; min: number; climbs: number };
  /** Corners each way, for what its parts have been through (none on lines burned before 2026-12-29). */
  corners?: { left: number; right: number };
  /** The weather it was ridden in, for the grime on the vehicle. */
  weather?: { wet: number; temp: number };
}

export function readBurnedLog(): Record<string, BurnedLogRide[]> {
  return readJson<Record<string, BurnedLogRide[]>>(BURNED_LOG_KEY, {});
}

function toBurnedLog(r: RideSession): BurnedLogRide {
  return {
    id: r.id, startedAt: r.startedAt, endedAt: r.endedAt, name: r.name, isConvoyRide: r.isConvoyRide,
    distance: r.distance, duration: r.duration, averageSpeed: r.averageSpeed, maxSpeed: r.maxSpeed,
    maxLeanLeft: r.maxLeanLeft, maxLeanRight: r.maxLeanRight, maxGForce: r.maxGForce, earnedBadges: r.earnedBadges,
    track: r.track ? { trackName: r.track.trackName, laps: r.track.laps, bestLapMs: r.track.bestLapMs } : undefined,
    places: r.places?.length ? [...new Set(r.places.map((p) => p.name))] : undefined,
    climb: r.elevation ? { gain: r.elevation.gain, loss: r.elevation.loss, max: r.elevation.max, min: r.elevation.min, climbs: r.elevation.climbs } : undefined,
    corners: cornersOf(r) ?? undefined,
    weather: r.weather,
  };
}

let burnedMemo: { raw: string; rides: RideSession[] } | null = null;

/** A ride with no date: one counted in the burned totals that has no logbook line to say when. */
export const isUndated = (r: Pick<RideSession, 'startedAt'>) => Number.isNaN(new Date(r.startedAt).getTime());

/**
 * Rides Burn trips took off the phone, as light rides with no track (from their
 * logbook lines), so Stats and Wrapped count every ride ever ridden, not only
 * the ones still kept. The phone's own rides win where an id is in both.
 *
 * Rides burned before lines were kept (or whose line couldn't be saved) are
 * only in the running totals History counts from: what the totals hold past
 * the lines comes back as undated rides (`startedAt` empty, `isUndated`),
 * sharing out the distance and time, the first carrying the peaks the lines
 * don't reach. They count towards all time and every total, never towards a
 * dated week, month, year or calendar day.
 */
export function withBurnedRides(rides: RideSession[]): RideSession[] {
  let raw = '';
  try {
    raw = `${localStorage.getItem(BURNED_LOG_KEY) ?? ''}\u0000${localStorage.getItem(BURNED_TOTALS_KEY) ?? ''}`;
  } catch {
    /* none */
  }
  // Demo mode's rides are made up: the rider's own cleared rides never join them.
  if (raw === '\u0000' || isDemoModeActive()) return rides;
  if (burnedMemo?.raw !== raw) {
    const out: RideSession[] = [];
    const seen = new Set<string>();
    const log = readBurnedLog();
    for (const [bike, lines] of Object.entries(log)) {
      for (const l of lines ?? []) {
        // Once each, however many vehicles' lines it ended up under.
        if (!l?.id || !l.startedAt || !l.endedAt || seen.has(l.id)) continue;
        seen.add(l.id);
        out.push({
          ...l,
          bikeId: bike === NO_BIKE ? undefined : bike,
          gpsPoints: [],
          leanSamples: [],
          places: l.places?.map((name) => ({ at: 0, name })),
          elevation: l.climb ? ({ step: 0, ele: [], ...l.climb } as unknown as RideSession['elevation']) : undefined,
          track: l.track as unknown as RideSession['track'],
          burned: true,
        } as unknown as RideSession);
      }
    }
    // What the totals hold that no line does, across every vehicle at once: a vehicle
    // taken out of the garage moves its totals to no vehicle while its lines stay put.
    // Stats and Wrapped are the rider's, whichever vehicle (or none) a ride was on.
    const total = burnedAggregate(readJson<BurnedTotals>(BURNED_TOTALS_KEY, {}));
    const lined = aggregateRides(out);
    const n = Math.round((total.rides || 0) - lined.rides);
    if (n > 0) {
      const distance = Math.max(0, (total.distance || 0) - lined.distance);
      const duration = Math.max(0, (total.duration || 0) - lined.duration);
      const convoy = Math.max(0, (total.convoyRides || 0) - lined.convoyRides);
      const peak = (all: number, lines: number) => (all > lines ? all : 0);
      for (let i = 0; i < n; i++) {
        out.push({
          id: `burned-rest:${i}`,
          startedAt: '',
          endedAt: 'undated',
          isConvoyRide: i < convoy,
          distance: distance / n,
          duration: duration / n,
          averageSpeed: duration > 0 ? distance / (duration / 3600) : 0,
          maxSpeed: i === 0 ? peak(total.maxSpeed || 0, lined.maxSpeed) : 0,
          maxLeanLeft: i === 0 ? peak(total.maxLeanLeft || 0, lined.maxLeanLeft) : 0,
          maxLeanRight: i === 0 ? peak(total.maxLeanRight || 0, lined.maxLeanRight) : 0,
          maxGForce: i === 0 ? peak(total.maxGForce || 0, lined.maxGForce) : 0,
          gpsPoints: [],
          leanSamples: [],
          burned: true,
        } as unknown as RideSession);
      }
    }
    burnedMemo = { raw, rides: out };
  }
  const have = new Set(rides.map((r) => r.id));
  const extra = burnedMemo.rides.filter((r) => !have.has(r.id));
  return extra.length ? [...rides, ...extra] : rides;
}

const INTERVAL_MS: Record<Exclude<BurnTripsInterval, 'off'>, number> = {
  week: 7 * 24 * 60 * 60 * 1000,
  month: 30 * 24 * 60 * 60 * 1000,
};

/** Aggregate of burned rides for one vehicle (or rides with no vehicle). */
export interface BurnedAggregate {
  rides: number;
  convoyRides: number;
  distance: number; // miles
  duration: number; // seconds
  maxSpeed: number; // mph
  maxGForce: number;
  maxLeanLeft: number;
  maxLeanRight: number;
  longestRide: number; // miles
  badges: { speedDemon: number; journeyman: number; fallback: number };
}

/** Keyed by bikeId; rides logged without a vehicle live under NO_BIKE. */
export type BurnedTotals = Record<string, BurnedAggregate>;

export const NO_BIKE = '_none';
export const EMPTY_BURNED_TOTALS: BurnedTotals = {};

export function emptyAggregate(): BurnedAggregate {
  return {
    rides: 0,
    convoyRides: 0,
    distance: 0,
    duration: 0,
    maxSpeed: 0,
    maxGForce: 0,
    maxLeanLeft: 0,
    maxLeanRight: 0,
    longestRide: 0,
    badges: { speedDemon: 0, journeyman: 0, fallback: 0 },
  };
}

/** The ride fields an aggregate needs (full RideSessions and logbook entries both fit). */
/** A ride's totals; peaks may be null (a handed-over logbook ride with Public Road Privacy on), counted as 0. */
export type AggregatableRide = Pick<RideSession, 'isConvoyRide' | 'distance' | 'duration' | 'earnedBadges'> & {
  maxSpeed: number | null;
  maxGForce?: number | null;
  maxLeanLeft: number | null;
  maxLeanRight: number | null;
};

function addRide(agg: BurnedAggregate, ride: AggregatableRide): BurnedAggregate {
  const badges = { ...agg.badges };
  for (const badge of ride.earnedBadges ?? []) {
    if (badge === 'speed-demon') badges.speedDemon++;
    else if (badge === 'journeyman') badges.journeyman++;
    else if (badge === 'fallback') badges.fallback++;
  }
  return {
    rides: agg.rides + 1,
    convoyRides: agg.convoyRides + (ride.isConvoyRide ? 1 : 0),
    distance: agg.distance + (ride.distance || 0),
    duration: agg.duration + (ride.duration || 0),
    maxSpeed: Math.max(agg.maxSpeed, ride.maxSpeed || 0),
    maxGForce: Math.max(agg.maxGForce, ride.maxGForce || 0),
    maxLeanLeft: Math.max(agg.maxLeanLeft, ride.maxLeanLeft || 0),
    maxLeanRight: Math.max(agg.maxLeanRight, ride.maxLeanRight || 0),
    longestRide: Math.max(agg.longestRide, ride.distance || 0),
    badges,
  };
}

export function mergeAggregates(a: BurnedAggregate, b: BurnedAggregate): BurnedAggregate {
  return {
    rides: a.rides + b.rides,
    convoyRides: a.convoyRides + b.convoyRides,
    distance: a.distance + b.distance,
    duration: a.duration + b.duration,
    maxSpeed: Math.max(a.maxSpeed, b.maxSpeed),
    maxGForce: Math.max(a.maxGForce, b.maxGForce),
    maxLeanLeft: Math.max(a.maxLeanLeft, b.maxLeanLeft),
    maxLeanRight: Math.max(a.maxLeanRight, b.maxLeanRight),
    longestRide: Math.max(a.longestRide, b.longestRide),
    badges: {
      speedDemon: a.badges.speedDemon + b.badges.speedDemon,
      journeyman: a.badges.journeyman + b.badges.journeyman,
      fallback: a.badges.fallback + b.badges.fallback,
    },
  };
}

/** Burned totals for one vehicle, or across every vehicle when bikeId is omitted. */
export function burnedAggregate(totals: BurnedTotals, bikeId?: string): BurnedAggregate {
  if (bikeId !== undefined) return totals[bikeId] ?? emptyAggregate();
  return Object.values(totals).reduce(mergeAggregates, emptyAggregate());
}

/** Aggregate of a list of rides (e.g. a vehicle's logbook). */
export function aggregateRides(rides: AggregatableRide[]): BurnedAggregate {
  return rides.reduce(addRide, emptyAggregate());
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function readInterval(): BurnTripsInterval {
  const value = readJson<{ burnTripsInterval?: BurnTripsInterval }>('blacktop-settings', {}).burnTripsInterval;
  return value === 'week' || value === 'month' ? value : 'off';
}

/**
 * Delete every finished, unstarred ride older than the window. Reads and
 * writes localStorage directly and notifies mounted useLocalStorage hooks, so
 * it can run on app start and whenever the setting changes. Returns how many
 * rides were burned.
 */
export function burnExpiredTrips(interval: BurnTripsInterval = readInterval(), now = Date.now()): number {
  if (interval === 'off') return 0;
  const cutoff = now - INTERVAL_MS[interval];

  const rides = readRides();
  const expired = (r: RideSession) =>
    !r.starred && r.endedAt !== null && new Date(r.endedAt).getTime() < cutoff;
  const burned = rides.filter(expired);
  if (burned.length === 0) return 0;

  const totals = { ...readJson<BurnedTotals>(BURNED_TOTALS_KEY, {}) };
  // (A ride as a passenger was never in the totals.)
  for (const ride of burned.filter((r) => !r.passenger)) {
    const key = ride.bikeId || NO_BIKE;
    totals[key] = addRide(totals[key] ?? emptyAggregate(), ride);
  }
  const log = readBurnedLog();
  for (const ride of burned.filter((r) => !r.passenger)) {
    const key = ride.bikeId || NO_BIKE;
    log[key] = [...(log[key] ?? []).filter((x) => x.id !== ride.id), toBurnedLog(ride)];
  }
  try {
    localStorage.setItem(BURNED_LOG_KEY, JSON.stringify(log));
  } catch (e) {
    console.warn('[TripBurner] logbook lines not kept', e);
  }

  try {
    // Totals first: if the ride write then fails, the rides are still there
    // and would be counted twice, so roll the totals back.
    const prevTotals = localStorage.getItem(BURNED_TOTALS_KEY);
    localStorage.setItem(BURNED_TOTALS_KEY, JSON.stringify(totals));
    if (!writeRides(rides.filter((r) => !expired(r)))) {
      if (prevTotals === null) localStorage.removeItem(BURNED_TOTALS_KEY);
      else localStorage.setItem(BURNED_TOTALS_KEY, prevTotals);
      throw new Error('rides not written');
    }
  } catch (error) {
    console.error('[TripBurner] Failed to burn trips', error);
    return 0;
  }

  for (const key of [BURNED_TOTALS_KEY, BURNED_LOG_KEY]) {
    window.dispatchEvent(new CustomEvent('bt-local-storage-change', { detail: { key } }));
  }
  // Burned rides come out of their trips too (lib/trips); a trip left with none goes. A saved route's
  // trip legs are starred as they're saved, so only solo trips burn like this.
  dropTripRides(burned.map((r) => r.id));
  return burned.length;
}
