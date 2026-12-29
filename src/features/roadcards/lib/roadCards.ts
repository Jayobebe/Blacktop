/**
 * Road cards: great roads as cards that only riding them earns. Everything is worked out on the phone from its own
 * rides: which roads a ride went near comes from the list's boxes (built in), then that road's own line is read
 * from the app's files and the ride laid over it (roadMaths). Nothing about it is sent anywhere.
 *
 * Kept as `blacktop_road_cards` (in backups): how much of each road has been ridden, over as many rides as it
 * takes, when its card was earned and on which ride. A card once earned stays, whatever happens to the ride. A
 * ride is looked at once; one whose road couldn't be read (no signal, on the website) is looked at again later.
 * Track Day and passenger rides don't count: a card is for the one riding.
 */
import { useSyncExternalStore } from 'react';
import { isDemoModeActive, useDemoMode } from '@/lib/demoMode';
import { notify } from '@/lib/inbox';
import { isGuest } from '@/features/guest/lib/guest';
import { getLanguage, tr } from '@/lib/i18n';
import type { SavedRoute } from '@/features/map/lib/savedRoutes';
import type { CardTier } from '@/features/cards/types';
import { readRides } from '@/features/ride/lib/rideStore';
import { withRoadGaps } from '@/features/ride/lib/roadGaps';
import list from '../roads.json';
import { EARN, marksOf, near, pack, readLine, ridden, shareOf, unpack, type Box, type LngLat } from './roadMaths';

export interface RoadCard {
  id: string;
  name: string;
  /** ISO country code. */
  country: string;
  /** Its length, m. */
  m: number;
  bends: number;
  /** Its highest point, and what it climbs the harder way, m. */
  top: number;
  climb: number;
  /** Usually shut in winter. */
  winter?: boolean;
  box: Box;
  ends: [LngLat, LngLat];
  tier: CardTier;
}
export const ROADS = list as unknown as RoadCard[];
export const roadById = (id: string | null | undefined) => ROADS.find((r) => r.id === id) ?? null;

export interface RoadHeld {
  /** The marks ridden so far (roadMaths `pack`). */
  on: string;
  /** 0 to 1. */
  share: number;
  /** When the card was earned (ms) and on which ride. */
  at?: number;
  ride?: string;
  /** Rides that took the whole road. */
  times: number;
  /** Its card has been shown being earned. */
  shown?: boolean;
}
interface Kept {
  seen: string[];
  roads: Record<string, RoadHeld>;
}

const KEY = 'blacktop_road_cards';
const listeners = new Set<() => void>();
function load(): Kept {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (v && Array.isArray(v.seen) && v.roads && typeof v.roads === 'object') return v;
  } catch {
    /* start afresh */
  }
  return { seen: [], roads: {} };
}
let state = load();
function commit(next: Kept) {
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* this launch only */
  }
  listeners.forEach((l) => l());
}

const lines = new Map<string, Promise<LngLat[]>>();
/** A road's own line. */
export function roadLine(id: string): Promise<LngLat[]> {
  let l = lines.get(id);
  if (!l) {
    l = fetch(`/roads/${id}.json`).then(async (r) => {
      if (!r.ok) throw new Error(`road ${r.status}`);
      return readLine(((await r.json()) as { line: string }).line);
    });
    l.catch(() => lines.delete(id));
    lines.set(id, l);
  }
  return l;
}

let running = false;
/** Lay the rides not looked at yet over the roads they went near. */
export async function lookForRoads(): Promise<void> {
  if (running || isDemoModeActive() || isGuest()) return;
  running = true;
  try {
    const rides = readRides();
    const there = new Set(rides.map((r) => r.id));
    const seen = new Set(state.seen);
    const todo = rides.filter((r) => r.endedAt && !seen.has(r.id)).sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
    if (!todo.length) return;
    const roads = { ...state.roads };
    const earned: RoadCard[] = [];
    let t = performance.now();
    for (const ride of todo) {
      if (performance.now() - t > 12) {
        await new Promise((r) => setTimeout(r, 0));
        t = performance.now();
      }
      let whole = true;
      const found: Record<string, RoadHeld> = {};
      const won: RoadCard[] = [];
      if (!ride.track && !ride.passenger) {
        const track = withRoadGaps(ride.gpsPoints ?? [], ride.roadGaps ?? [])
          .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))
          .map((p): LngLat => [p.lng, p.lat]);
        for (const road of ROADS) {
          if (!near(track, road.box)) continue;
          let marks: LngLat[];
          try {
            marks = marksOf(await roadLine(road.id));
          } catch {
            whole = false;
            break;
          }
          const now = ridden(marks, track);
          const share = shareOf(now);
          if (!share) continue;
          const had = roads[road.id];
          const before = had ? unpack(had.on, marks.length) : null;
          const all = now.map((v, i) => v || !!before?.[i]);
          const next: RoadHeld = { ...had, on: pack(all), share: shareOf(all), times: (had?.times ?? 0) + (share >= EARN ? 1 : 0) };
          if (next.share >= EARN && !next.at) {
            next.at = Date.parse(ride.endedAt as string) || Date.now();
            next.ride = ride.id;
            won.push(road);
          }
          found[road.id] = next;
        }
      }
      // A road that couldn't be read: this ride waits, with the ones after it, rather than count for some of its roads.
      if (!whole) break;
      seen.add(ride.id);
      Object.assign(roads, found);
      earned.push(...won);
    }
    commit({ seen: [...seen].filter((id) => there.has(id)), roads });
    for (const r of earned) notify({ kind: 'cards', title: tr("Road card earned: {0}", [r.name]), body: tr("It's in your vault."), url: `/world?road=${r.id}` });
  } finally {
    running = false;
  }
}

/** Its card has been shown being earned. */
export function markRoadShown(ids: string[]) {
  if (isDemoModeActive()) return;
  const roads = { ...state.roads };
  for (const id of ids) if (roads[id]) roads[id] = { ...roads[id], shown: true };
  commit({ ...state, roads });
}

// Demo mode: a summer's worth, never kept.
const DAY = 86_400_000;
let demo: Record<string, RoadHeld> | null = null;
function demoRoads() {
  if (demo) return demo;
  const held = (days: number, times: number, ride?: string): RoadHeld => ({ on: '', share: 1, times, at: Date.now() - days * DAY, ride, shown: true });
  const some = (share: number): RoadHeld => ({ on: '', share, times: 0 });
  demo = {
    stelvio: held(118, 1),
    'cat-and-fiddle': held(26, 7),
    trollstigen: held(150, 1),
    'snake-pass': held(12, 4),
    bealach: held(74, 2),
    amalfi: held(171, 1),
    grossglockner: some(0.62),
    'black-mountain': some(0.41),
  };
  return demo;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
/** How each road stands: earned (`at`), part ridden, or not there at all. */
export function useRoadsHeld(): Record<string, RoadHeld> {
  const { enabled } = useDemoMode();
  const real = useSyncExternalStore(subscribe, () => state.roads, () => state.roads);
  return enabled ? demoRoads() : real;
}
/** The same, read once. */
export const roadsHeld = () => (isDemoModeActive() ? demoRoads() : state.roads);
export function countryName(code: string) {
  try {
    return new Intl.DisplayNames([getLanguage()], { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}
/** The roads whose card is held, newest first. */
export const heldRoads = (held: Record<string, RoadHeld>) => ROADS.filter((r) => held[r.id]?.at).sort((a, b) => held[b.id].at! - held[a.id].at!);

export const kmAway = (r: RoadCard, at: { lat: number; lng: number }) => {
  const to = ([lng, lat]: LngLat) => Math.hypot((lat - at.lat) * 111.32, (lng - at.lng) * 111.32 * Math.cos((((lat + at.lat) / 2) * Math.PI) / 180));
  return Math.min(...r.ends.map(to));
};
/** The nearest roads whose card isn't held. */
export const roadsNear = (held: Record<string, RoadHeld>, at: { lat: number; lng: number }) =>
  ROADS.filter((r) => !held[r.id]?.at)
    .map((road) => ({ road, km: kmAway(road, at) }))
    .sort((a, b) => a.km - b.km);

/** The road as a plan's two stops, by its own way: Plan a route takes it from `state.road`. */
export async function planFor(road: RoadCard, from: { lat: number; lng: number } | null) {
  const line = await roadLine(road.id);
  const end = ([lng, lat]: LngLat) => ({ lat, lng });
  const [a, z] = [line[0], line[line.length - 1]];
  const d = ([lng, lat]: LngLat) => (from ? Math.hypot(lat - from.lat, (lng - from.lng) * Math.cos((lat * Math.PI) / 180)) : 0);
  const way = from && d(z) < d(a) ? [...line].reverse() : line;
  // Close enough together that the router keeps to the road.
  const marks = marksOf(way);
  const n = Math.max(3, Math.min(20, Math.round(road.m / 7000)));
  const shape = Array.from({ length: n }, (_, i) => end(marks[Math.round(((i + 1) / (n + 1)) * (marks.length - 1))]));
  return { name: road.name, legs: [{ ...end(way[0]), name: road.name }, { ...end(way[way.length - 1]), name: tr("End of {0}", [road.name]), shape }] };
}
/** The road as a route to load now, as a saved one is: to its near end, then along it. */
export async function routeFor(road: RoadCard, from: { lat: number; lng: number } | null): Promise<SavedRoute> {
  const { legs } = await planFor(road, from);
  return { id: `road:${road.id}`, name: road.name, from: legs[0], to: legs[1], distanceMeters: road.m, durationSeconds: 0, createdAt: new Date().toISOString() };
}
