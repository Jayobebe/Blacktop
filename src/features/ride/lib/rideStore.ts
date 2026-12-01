/**
 * The rides on this phone: one list, read from storage once and shared.
 *
 * Every screen (and everything that watched the ride in progress) used to keep
 * its own parsed copy of the whole history, tracks and all, and read the lot
 * again on every change: a few long rides were tens of megabytes many times
 * over, which is what emptied the page on a long drive (2026-12-01). Now there's
 * one list, its tracks stay as the packed text they're stored as (lib/trackCodec)
 * until something asks for them, and what's asked for can be let go again.
 */
import { useSyncExternalStore } from 'react';
import type { GpsPoint, GForceSample, LeanSample, RideSession } from '@/types/blacktop';
import { keepPeaks, packG, packLean, packMatch, packPoints, simplifyPoints, unpackG, unpackLean, unpackMatch, unpackPoints } from './trackCodec';

export const RIDES_KEY = 'blacktop_rides';

/** A stored ride's tracks: points, lean, G, and the points on their roads. */
interface Packed {
  p?: string;
  l?: string;
  g?: string;
  m?: string;
}
type StoredRide = Omit<RideSession, 'gpsPoints'> & { gpsPoints?: GpsPoint[]; pk?: Packed };

/** The most lean or G samples a ride keeps (its peaks always among them). */
const MAX_SAMPLES = 7200;

/** Text an array was read from, or has been written as: it isn't worked out again. */
const textOf = new WeakMap<object, string>();

/** A track read when it's first looked at, and let go when nothing is using it. */
function lazy<T extends object>(ride: object, key: string, text: string, read: (text: string) => T) {
  let held: WeakRef<T> | T | null = null;
  Object.defineProperty(ride, key, {
    enumerable: true,
    configurable: true,
    get() {
      const had = held && typeof WeakRef !== 'undefined' && held instanceof WeakRef ? held.deref() : (held as T | null);
      if (had) return had;
      let value: T;
      try {
        value = read(text);
      } catch (e) {
        console.warn('[Rides] track unreadable', e);
        value = [] as unknown as T;
      }
      textOf.set(value, text);
      held = typeof WeakRef !== 'undefined' ? new WeakRef(value) : value;
      return value;
    },
    set(value: T) {
      Object.defineProperty(ride, key, { value, enumerable: true, configurable: true, writable: true });
    },
  });
}

function fromStored(stored: StoredRide): RideSession {
  const { pk, ...rest } = stored;
  const ride = rest as RideSession;
  if (!Array.isArray(ride.gpsPoints)) ride.gpsPoints = [];
  if (pk?.p) lazy<GpsPoint[]>(ride, 'gpsPoints', pk.p, unpackPoints);
  if (pk?.l) lazy<LeanSample[]>(ride, 'leanSamples', pk.l, unpackLean);
  if (pk?.g) lazy<GForceSample[]>(ride, 'gForceSamples', pk.g, unpackG);
  if (pk?.m) lazy(ride, 'roadMatch', pk.m, (text) => unpackMatch(text, ride.gpsPoints));
  if (pk) packedOf.set(ride, pk);
  return ride;
}

/** What a ride read from storage was packed as: its tracks needn't be opened to be written back. */
const packedOf = new WeakMap<RideSession, Packed>();
const isLazy = (ride: RideSession, key: string) => !!Object.getOwnPropertyDescriptor(ride, key)?.get;

function toStored(ride: RideSession): StoredRide {
  const was = packedOf.get(ride);
  const out: Record<string, unknown> = {};
  const pk: Packed = {};
  for (const key of Object.keys(ride)) {
    if (key === 'gpsPoints' || key === 'leanSamples' || key === 'gForceSamples' || key === 'roadMatch') continue;
    out[key] = (ride as unknown as Record<string, unknown>)[key];
  }
  const written = <T extends object>(key: 'gpsPoints' | 'leanSamples' | 'gForceSamples' | 'roadMatch', short: keyof Packed, pack: (v: T) => string | null) => {
    if (was?.[short] && isLazy(ride, key)) {
      pk[short] = was[short];
      return;
    }
    const value = ride[key] as unknown as T | undefined;
    if (!value || !(value as unknown as unknown[]).length) return;
    const text = textOf.get(value) ?? pack(value);
    if (text == null) out[key] = value;
    else {
      textOf.set(value, text);
      pk[short] = text;
    }
  };
  written<GpsPoint[]>('gpsPoints', 'p', packPoints);
  written<LeanSample[]>('leanSamples', 'l', (v) => packLean(keepPeaks(v, MAX_SAMPLES, (s) => Math.abs(s.angle))));
  written<GForceSample[]>('gForceSamples', 'g', (v) => packG(keepPeaks(v, MAX_SAMPLES, (s) => s.g)));
  // (Read against the points, so only with them; a match for other points is no use.)
  written<Array<[number, number] | 0>>('roadMatch', 'm', (v) => (pk.p ? (packMatch(v, ride.gpsPoints) ?? '') : null));
  if (!pk.m) delete pk.m;
  if (!out.gpsPoints) out.gpsPoints = []; // older versions read it straight
  if (Object.keys(pk).length) out.pk = pk;
  return out as unknown as StoredRide;
}

let cache: RideSession[] | null = null;
const listeners = new Set<() => void>();

/** Every ride, newest first. The same list until something changes. */
export function readRides(): RideSession[] {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(RIDES_KEY);
    const list = raw ? (JSON.parse(raw) as StoredRide[]) : [];
    cache = Array.isArray(list) ? list.map(fromStored) : [];
  } catch (e) {
    console.error('[Rides] history unreadable', e);
    return (cache = []);
  }
  return cache;
}

/** Saves the list; false when the phone has no room for it (nothing changes). */
export function writeRides(next: RideSession[]): boolean {
  const stored = next.map(toStored);
  try {
    localStorage.setItem(RIDES_KEY, JSON.stringify(stored));
  } catch (e) {
    console.warn('[Rides] no room', e instanceof Error ? e.name : e);
    return false;
  }
  // Kept as it would be read back, so a ride that's just been saved lets its track go too.
  cache = next.map((r, i) => (packedOf.has(r) && isLazy(r, 'gpsPoints') ? r : fromStored(stored[i])));
  listeners.forEach((l) => l());
  return true;
}

export function clearRides() {
  try {
    localStorage.removeItem(RIDES_KEY);
  } catch {
    /* nothing to do */
  }
  cache = null;
  listeners.forEach((l) => l());
}

function lighter(ride: RideSession, tolM: number, gapMs: number, samples: number): RideSession {
  const pts = ride.gpsPoints ?? [];
  const thin = simplifyPoints(pts, tolM, gapMs);
  const cut = thin.length < pts.length;
  return {
    ...ride,
    gpsPoints: thin,
    leanSamples: ride.leanSamples && keepPeaks(ride.leanSamples, samples, (s) => Math.abs(s.angle)),
    gForceSamples: ride.gForceSamples && keepPeaks(ride.gForceSamples, samples, (s) => s.g),
    // Both are by the points' places in the list: worked out again when the flyover is next opened.
    ...(cut ? { roadMatch: undefined, roadGaps: undefined, roadChecked: undefined } : {}),
  };
}

/**
 * The list made to fit when the phone is short of room: the oldest rides give
 * up detail first (a point a straight line passes within a few metres of is no
 * loss to a map), a few at a time, and `keep` (the ride just ridden) last.
 */
export function writeRidesMakingRoom(next: RideSession[], keep: string): boolean {
  if (writeRides(next)) return true;
  const passes: Array<[number, number, number]> = [
    [2, 10_000, 1800],
    [6, 30_000, 360],
    [20, 120_000, 120],
  ];
  let list = [...next];
  for (const [tol, gap, samples] of passes) {
    for (let i = list.length - 1; i >= 0; i -= 5) {
      for (let k = Math.max(0, i - 4); k <= i; k++) if (list[k].id !== keep) list[k] = lighter(list[k], tol, gap, samples);
      if (writeRides(list)) return true;
    }
    list = list.map((r) => (r.id === keep ? lighter(r, Math.min(tol, 4), gap, samples) : r));
    if (writeRides(list)) return true;
  }
  return false;
}

/**
 * Rides saved before tracks were packed, packed (once, at a quiet moment after
 * launch): it's what gives a phone that had filled up its room back.
 */
export function packOldRides() {
  try {
    const raw = localStorage.getItem(RIDES_KEY);
    if (!raw) return;
    const old = (JSON.parse(raw) as StoredRide[]).some((r) => (r.gpsPoints?.length ?? 0) > 1 && !r.pk?.p);
    if (old) writeRides(readRides());
  } catch {
    /* as they are */
  }
}

if (typeof window !== 'undefined') {
  // Another tab, or code that writes the key itself.
  window.addEventListener('storage', (e) => {
    if (e.key !== RIDES_KEY && e.key !== null) return;
    cache = null;
    listeners.forEach((l) => l());
  });
  window.addEventListener('bt-local-storage-change', (e) => {
    if ((e as CustomEvent<{ key: string }>).detail?.key !== RIDES_KEY) return;
    cache = null;
    listeners.forEach((l) => l());
  });
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export const useRides = () => useSyncExternalStore(subscribe, readRides, readRides);
