/**
 * Road ratings: how good a road is to ride, from riders' corner reports (opt-in,
 * Settings → Navigation → Help rate roads; migration 20261201000000_road_ratings.sql).
 *
 * After a ride, each corner of its corner report goes up as a small square of
 * map (about 55 m), its score, how far it turns and how tight it is, and nothing
 * else: no account, ride, vehicle, speed, direction or time is kept with it. The
 * phone leaves out everything near the start and end of the ride first (nobody's
 * road home), town junctions, Track Day rides, and a corner it sent within the
 * week (a commute isn't five opinions). With Public Road Privacy on nothing goes:
 * a corner's score is a peak's cousin, and those stay on the phone.
 *
 * What comes back is the mean of three ratings or more a square, read by the box
 * of map being looked at and kept for the session.
 */
import { supabase } from '@/integrations/supabase/client';
import { hasServerCap } from '@/lib/serverCaps';
import { isDemoModeActive } from '@/lib/demoMode';
import type { RideSession } from '@/types/blacktop';

/** Squares a degree: the same sum as the migration's. */
const PER_DEG = 2000;
export const cellOf = (lat: number, lng: number): [number, number] => [Math.floor(lat * PER_DEG), Math.floor(lng * PER_DEG)];
export const cellCentre = (latI: number, lngI: number) => ({ lat: (latI + 0.5) / PER_DEG, lng: (lngI + 0.5) / PER_DEG });

/** Nothing within this far (m) of where a ride began or ended is ever sent. */
const ENDS_M = 800;
/** A junction, not a bend: this tight and this far round. */
const JUNCTION_RADIUS_M = 16;
const MAX_RADIUS_M = 400;
const MIN_MPH = 15;
const MAX_SENT = 300;
const WEEK_MS = 7 * 864e5;
const SENT_KEY = 'blacktop_road_rated';

export interface RateableCorner {
  lat: number;
  lng: number;
  score: number;
  arc: number;
  radius: number;
  apexSpeed: number;
}

function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const k = Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
  return Math.hypot((b.lat - a.lat) * 111_320, (b.lng - a.lng) * 111_320 * k);
}

/** The corners of a ride worth sending, as [lat square, lng square, score, arc, radius]. */
export function ratingsFrom(corners: RateableCorner[], start: { lat: number; lng: number }, end: { lat: number; lng: number }): number[][] {
  const out = new Map<string, number[]>();
  for (const c of corners) {
    if (c.apexSpeed < MIN_MPH || c.radius > MAX_RADIUS_M || c.radius < 10) continue;
    if (c.radius < JUNCTION_RADIUS_M && c.arc >= 60) continue;
    if (metres(c, start) < ENDS_M || metres(c, end) < ENDS_M) continue;
    const [a, o] = cellOf(c.lat, c.lng);
    // A square counts once a ride: the lower of two corners in it, so a good one doesn't cover a bad one.
    const had = out.get(`${a},${o}`);
    if (!had || c.score < had[2]) out.set(`${a},${o}`, [a, o, Math.round(c.score), Math.round(Math.min(720, Math.max(25, c.arc))), Math.round(c.radius)]);
  }
  return [...out.values()].slice(0, MAX_SENT);
}

function sentLately(): Record<string, number> {
  try {
    const all = JSON.parse(localStorage.getItem(SENT_KEY) || '{}') as Record<string, number>;
    const now = Date.now();
    return Object.fromEntries(Object.entries(all).filter(([, at]) => now - at < WEEK_MS));
  } catch {
    return {};
  }
}

/** After a ride is saved: its corners, when the rider has said so. Fire and forget. */
export async function shareRoadRatings(ride: RideSession, settings: { rateRoads: boolean; logPeakTelemetry: boolean }, motorised: boolean): Promise<number> {
  if (!settings.rateRoads || settings.logPeakTelemetry === false || !motorised || ride.track || isDemoModeActive() || !hasServerCap('roadRatings')) return 0;
  const pts = ride.gpsPoints ?? [];
  if (pts.length < 30) return 0;
  const { analyseCorners } = await import('@/features/ride/lib/cornerScoring');
  const sent = sentLately();
  const fresh = ratingsFrom(analyseCorners(ride).corners, pts[0], pts[pts.length - 1]).filter(([a, o]) => !sent[`${a},${o}`]);
  if (!fresh.length) return 0;
  const { data, error } = await supabase.rpc('submit_road_ratings' as never, { _corners: fresh } as never);
  if (error || !Number(data)) return 0;
  const now = Date.now();
  for (const [a, o] of fresh) sent[`${a},${o}`] = now;
  try {
    localStorage.setItem(SENT_KEY, JSON.stringify(sent));
  } catch {
    /* sent again next time, at worst */
  }
  return fresh.length;
}

export interface RatedCell {
  lat_i: number;
  lng_i: number;
  n: number;
  score: number;
  arc: number;
  radius: number;
}
export interface RatedArea {
  row_i: number;
  col_i: number;
  corners: number;
  score: number;
}

// Read in fixed pieces of map, so panning back asks nothing: corners a quarter of a degree, areas four degrees.
const CELL_PIECE = 0.25;
const AREA_PIECE = 4;
const KEEP_MS = 30 * 60_000;
const cells = new Map<string, { at: number; rows: RatedCell[] }>();
const areas = new Map<string, { at: number; rows: RatedArea[] }>();

/** Demo mode's made-up ratings, along the roads the map is showing. */
export function demoCells(lines: Array<Array<[number, number]>>): RatedCell[] {
  const out = new Map<string, RatedCell>();
  for (const line of lines) {
    for (const [lng, lat] of line) {
      const [a, o] = cellOf(lat, lng);
      out.set(`${a},${o}`, { lat_i: a, lng_i: o, n: 3 + (Math.abs(a + o) % 9), score: Math.round(64 + 28 * Math.sin(a / 60 + o / 90)), arc: 60, radius: 70 });
    }
  }
  return [...out.values()];
}

async function piece<T>(store: Map<string, { at: number; rows: T[] }>, fn: string, size: number, row: number, col: number, demo: () => T[]): Promise<T[]> {
  const key = `${row},${col}`;
  const had = store.get(key);
  if (had && Date.now() - had.at < KEEP_MS) return had.rows;
  if (isDemoModeActive()) return demo();
  // Remembered before it answers, so a map moving about doesn't ask twice; a failure is asked again in a minute.
  store.set(key, { at: Date.now() - KEEP_MS + 60_000, rows: had?.rows ?? [] });
  const { data, error } = await supabase.rpc(fn as never, { _west: col * size, _south: row * size, _east: (col + 1) * size, _north: (row + 1) * size } as never);
  if (error) return had?.rows ?? [];
  const rows = (data ?? []) as unknown as T[];
  store.set(key, { at: Date.now(), rows });
  return rows;
}

async function inBox<T>(store: Map<string, { at: number; rows: T[] }>, fn: string, size: number, box: Box, demo: (r: number, c: number) => T[]): Promise<T[]> {
  const asks: Array<Promise<T[]>> = [];
  for (let r = Math.floor(box.south / size); r <= Math.floor(box.north / size); r++) {
    for (let c = Math.floor(box.west / size); c <= Math.floor(box.east / size); c++) {
      if (asks.length < 9) asks.push(piece(store, fn, size, r, c, () => demo(r, c)));
    }
  }
  return (await Promise.all(asks)).flat();
}

export interface Box {
  west: number;
  south: number;
  east: number;
  north: number;
}
export const ratedCells = (box: Box) => inBox(cells, 'road_ratings_in_bbox', CELL_PIECE, box, () => [] as RatedCell[]);
export const ratedAreas = (box: Box) =>
  inBox(areas, 'road_areas_in_bbox', AREA_PIECE, box, (r, c) =>
    Array.from({ length: 12 }, (_, k) => ({ row_i: r * 40 + ((k * 7) % 40), col_i: c * 40 + ((k * 13) % 40), corners: 20 + k * 9, score: 50 + ((k * 17) % 45) })),
  );

/** A rated square's colour: grey-red for a poor one, through amber and green to cyan for the best. */
export const RATING_STOPS: Array<[number, string]> = [
  [30, '#ef4444'],
  [50, '#f59e0b'],
  [65, '#eab308'],
  [78, '#22c55e'],
  [92, '#22d3ee'],
];
/** The corner report's own letters. */
export function gradeLetter(score: number): string {
  return score >= 90 ? 'S' : score >= 80 ? 'A' : score >= 70 ? 'B' : score >= 58 ? 'C' : score >= 45 ? 'D' : 'E';
}

/**
 * The stretches of the roads in `lines` that run through rated squares, each with
 * its score (the mean of the ratings within `NEAR_M` of its middle).
 */
const NEAR_M = 55;
export function rateLines(lines: Array<Array<[number, number]>>, rated: RatedCell[]): Array<{ line: Array<[number, number]>; score: number }> {
  const grid = new Map<string, RatedCell>();
  for (const c of rated) grid.set(`${c.lat_i},${c.lng_i}`, c);
  const scoreAt = (lng: number, lat: number): number | null => {
    const [a, o] = cellOf(lat, lng);
    let sum = 0;
    let weight = 0;
    for (let da = -1; da <= 1; da++) {
      for (let dO = -2; dO <= 2; dO++) {
        const c = grid.get(`${a + da},${o + dO}`);
        if (!c) continue;
        const d = metres({ lat, lng }, cellCentre(c.lat_i, c.lng_i));
        if (d > NEAR_M) continue;
        const w = c.n * (1 - d / (NEAR_M * 1.5));
        sum += c.score * w;
        weight += w;
      }
    }
    return weight ? sum / weight : null;
  };
  const out: Array<{ line: Array<[number, number]>; score: number }> = [];
  for (const line of lines) {
    let run: { line: Array<[number, number]>; score: number; n: number } | null = null;
    for (let i = 1; i < line.length; i++) {
      const [ax, ay] = line[i - 1];
      const [bx, by] = line[i];
      const s = scoreAt((ax + bx) / 2, (ay + by) / 2);
      if (s == null) {
        run = null;
        continue;
      }
      // One piece while the score holds; a new one where it changes by a colour or so.
      if (run && Math.abs(run.score - s) < 6) {
        run.line.push([bx, by]);
        run.score = (run.score * run.n + s) / (run.n + 1);
        run.n++;
      } else {
        run = { line: [[ax, ay], [bx, by]], score: s, n: 1 };
        out.push(run);
      }
    }
  }
  return out.map(({ line, score }) => ({ line, score: Math.round(score) }));
}
