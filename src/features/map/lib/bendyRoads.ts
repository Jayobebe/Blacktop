/**
 * The bendy roads between two places, or round one, found on the phone: the map's own vector tiles
 * for the area (a CDN's, fetched like any the map draws) are read for how much each road turns, and
 * the best stretches become hints the twisty and loop planners try (place-search `hints`). Guessed
 * detours, which is all they had, pass through points in fields and hope a good road is near.
 *
 * Riders' road ratings count for more than the shape of the line where a road has them, and are sent
 * along so the planner scores every candidate on them too (`rated`).
 *
 * Imports only the tile readers, so scripts/eval-routing.ts can run it.
 */
import { PbfReader } from 'pbf';
import { VectorTile } from '@mapbox/vector-tile';

export type LngLat = [number, number];
/** A rated square: [lat square, lng square, score], the road ratings' own squares (PER_DEG a degree). */
export type RatedSquare = [number, number, number];
const PER_DEG = 2000;

export interface Box {
  west: number;
  south: number;
  east: number;
  north: number;
}
export interface TileId {
  z: number;
  x: number;
  y: number;
}

export interface Stretch {
  /** Near its two ends (clear of the junctions there) and its middle, all on the road. */
  a: LngLat;
  mid: LngLat;
  b: LngLat;
  /** Degrees of bend a km. */
  twist: number;
  /** The mean of riders' ratings along it, when it has some. */
  rated: number | null;
  worth: number;
}

// What a bend is worth on each class of road (as routing.ts's CLASS_WEIGHT, for the classes tiles name).
const CLASS: Record<string, number> = { primary: 0.95, secondary: 1, tertiary: 0.95, minor: 0.45, trunk: 0.3 };
/** A stretch's length (m): long enough to be worth the detour, short enough to be one road. */
const WINDOW_M = 2600;
const MIN_M = 1500;

const toXY = (lng: number, lat: number, z: number) => {
  const n = 2 ** z;
  const r = (lat * Math.PI) / 180;
  return [((lng + 180) / 360) * n, ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n] as const;
};

export function metres(a: LngLat, b: LngLat) {
  const k = Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180);
  return Math.hypot((b[1] - a[1]) * 110_540, (b[0] - a[0]) * 111_320 * k);
}

/** The tiles a box needs, at the closest zoom that keeps to `max` of them (11 has every tertiary road, 10 the main ones). */
export function tilesFor(box: Box, max = 20): TileId[] {
  for (const z of [11, 10, 9]) {
    const [x0, y0] = toXY(box.west, box.north, z);
    const [x1, y1] = toXY(box.east, box.south, z);
    const out: TileId[] = [];
    for (let x = Math.floor(x0); x <= Math.floor(x1); x++) for (let y = Math.floor(y0); y <= Math.floor(y1); y++) out.push({ z, x, y });
    if (out.length <= max) return out;
  }
  return [];
}

const turn = (a: number, b: number) => {
  const d = Math.abs(b - a) % 360;
  return d > 180 ? 360 - d : d;
};
const heading = (a: LngLat, b: LngLat) => (Math.atan2((b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180), b[1] - a[1]) * 180) / Math.PI;

/** Resampled every 25 m (what the planner scores on), so a densely drawn road isn't twistier than a sparse one. */
function resample(line: LngLat[]): LngLat[] {
  const STEP = 25;
  const out: LngLat[] = [line[0]];
  let carry = 0;
  for (let i = 1; i < line.length; i++) {
    const seg = metres(line[i - 1], line[i]);
    if (!seg) continue;
    let at = STEP - carry;
    while (at <= seg) {
      const f = at / seg;
      out.push([line[i - 1][0] + (line[i][0] - line[i - 1][0]) * f, line[i - 1][1] + (line[i][1] - line[i - 1][1]) * f]);
      at += STEP;
    }
    carry = seg - (at - STEP);
  }
  return out;
}

/** The stretches of one road worth riding. */
export function stretchesOf(line: LngLat[], weight: number, rating: (p: LngLat) => number | null): Stretch[] {
  const pts = resample(line);
  if ((pts.length - 1) * 25 < MIN_M) return [];
  const per = Math.max(1, Math.round((pts.length * 25) / WINDOW_M));
  const size = Math.floor(pts.length / per);
  const out: Stretch[] = [];
  for (let w = 0; w < per; w++) {
    const p = pts.slice(w * size, w === per - 1 ? pts.length : (w + 1) * size + 1);
    let bend = 0;
    let scoreSum = 0;
    let scored = 0;
    for (let i = 2; i < p.length; i++) {
      bend += Math.min(turn(heading(p[i - 2], p[i - 1]), heading(p[i - 1], p[i])), 32);
      const r = rating(p[i]);
      if (r != null) {
        scoreSum += r;
        scored++;
      }
    }
    const twist = bend / (((p.length - 1) * 25) / 1000);
    const rated = scored >= 3 ? scoreSum / scored : null;
    // A road riders rate poorly is worth less than its bends; one they rate highly is worth more.
    const worth = twist * weight + (rated == null ? 0 : (rated - 60) * 1.5);
    if (worth > 40) out.push({ a: p[Math.floor(p.length * 0.12)], mid: p[Math.floor(p.length / 2)], b: p[Math.ceil(p.length * 0.88) - 1], twist, rated, worth });
  }
  return out;
}

/** A tile's roads that could be worth riding, as the tile has them: often in pieces. */
export function readLines(data: ArrayBuffer, t: TileId): Array<{ line: LngLat[]; weight: number }> {
  const layer = new VectorTile(new PbfReader(new Uint8Array(data))).layers.transportation;
  if (!layer) return [];
  const out: Array<{ line: LngLat[]; weight: number }> = [];
  const n = 2 ** t.z;
  for (let i = 0; i < layer.length; i++) {
    const f = layer.feature(i);
    const weight = CLASS[String(f.properties.class ?? '')];
    if (!weight || f.type !== 2 || f.properties.ramp || f.properties.surface === 'unpaved' || f.properties.access === 'no') continue;
    for (const ring of f.loadGeometry()) {
      const line: LngLat[] = [];
      for (const p of ring) {
        // Not the buffer: the next tile has it.
        if (p.x < 0 || p.y < 0 || p.x > layer.extent || p.y > layer.extent) continue;
        const x = (t.x + p.x / layer.extent) / n;
        const y = (t.y + p.y / layer.extent) / n;
        line.push([x * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI]);
      }
      if (line.length > 1) out.push({ line, weight });
    }
  }
  return out;
}

/** Every stretch worth riding in a tile. */
export const readTile = (data: ArrayBuffer, t: TileId, rating: (p: LngLat) => number | null): Stretch[] =>
  readLines(data, t).flatMap(({ line, weight }) => (line.length > 2 ? stretchesOf(line, weight, rating) : []));

/** Looks a point's rating up in the squares known (its own and the ones touching it). */
export function ratingLookup(rated: RatedSquare[]): (p: LngLat) => number | null {
  const grid = new Map(rated.map(([a, o, s]) => [`${a},${o}`, s]));
  if (!grid.size) return () => null;
  return ([lng, lat]) => {
    const a = Math.floor(lat * PER_DEG);
    const o = Math.floor(lng * PER_DEG);
    for (const [da, dO] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const s = grid.get(`${a + da},${o + dO}`);
      if (s != null) return s;
    }
    return null;
  };
}

const key = (p: LngLat) => `${p[0].toFixed(4)},${p[1].toFixed(4)}`;
const round = (p: LngLat): LngLat => [Math.round(p[0] * 1e5) / 1e5, Math.round(p[1] * 1e5) / 1e5];

/** The best of them, none within `apart` metres of a better one. */
function spread(all: Stretch[], apart: number, most: number): Stretch[] {
  const out: Stretch[] = [];
  for (const s of [...all].sort((x, y) => y.worth - x.worth)) {
    if (out.some((o) => metres(o.mid, s.mid) < apart)) continue;
    out.push(s);
    if (out.length >= most) break;
  }
  return out;
}

/** The area worth looking in for a detour. */
export function corridorBox(a: LngLat, b: LngLat): Box {
  const pad = Math.max(0.05, Math.min(0.3, (metres(a, b) / 111_000) * 0.35));
  const k = Math.max(0.2, Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180));
  return { west: Math.min(a[0], b[0]) - pad / k, east: Math.max(a[0], b[0]) + pad / k, south: Math.min(a[1], b[1]) - pad, north: Math.max(a[1], b[1]) + pad };
}

/**
 * Ways through the best stretches between A and B, each the points to go through in order: single
 * stretches (in at one end, out at the other) and chains of them heading the right way.
 */
export function hintsBetween(a: LngLat, b: LngLat, all: Stretch[]): LngLat[][] {
  const direct = metres(a, b);
  const budget = direct * 1.3 + 4000;
  const inReach = all.filter((s) => metres(a, s.mid) + metres(s.mid, b) < budget && metres(a, s.mid) > 2500 && metres(s.mid, b) > 2500);
  const best = spread(inReach, Math.max(2500, direct * 0.06), 14);
  if (!best.length) return [];
  // Ridden from the end nearer A.
  const through = (s: Stretch): LngLat[] => (metres(a, s.a) + metres(s.b, b) <= metres(a, s.b) + metres(s.a, b) ? [s.a, s.b] : [s.b, s.a]);
  const out: LngLat[][] = best.slice(0, 3).map(through);
  // Chains: from each of the best four, the rest by worth while the way through them still fits the budget.
  const along = (s: Stretch) => metres(a, s.mid) - metres(s.mid, b);
  const length = (c: Stretch[]) => {
    const pts = [a, ...c.map((s) => s.mid), b];
    return pts.slice(1).reduce((sum, p, i) => sum + metres(pts[i], p), 0);
  };
  for (const first of best.slice(0, 4)) {
    let chain = [first];
    for (const s of best) {
      if (chain.includes(s) || chain.length >= 4) continue;
      const next = [...chain, s].sort((x, y) => along(x) - along(y));
      if (length(next) < budget) chain = next;
    }
    if (chain.length > 1) out.push(chain.length > 2 ? chain.map((s) => s.mid) : chain.flatMap(through));
  }
  const seen = new Set<string>();
  return out
    .filter((h) => {
      const k = h.map(key).join('|');
      return !seen.has(k) && !!seen.add(k);
    })
    .slice(0, 6)
    .map((h) => h.map(round));
}

/** Where to look round a point for a loop of this length. */
export function loopBox([lng, lat]: LngLat, km: number): Box {
  const r = Math.min(0.5, ((km / 1.3 / (2 * Math.PI)) * 1.55 * 1.3) / 111);
  const k = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  return { west: lng - r / k, east: lng + r / k, south: lat - r, north: lat + r };
}

/** The best stretches' middles round a point, for a loop to pass through. */
export function hintsRound(home: LngLat, km: number, all: Stretch[]): LngLat[] {
  const r = (km / 1.3 / (2 * Math.PI)) * 1.55 * 1000;
  return spread(all.filter((s) => metres(home, s.mid) > r * 0.35 && metres(home, s.mid) < r * 1.5), Math.max(2500, r * 0.18), 24).map((s) => round(s.mid));
}

/** Every stretch in a box, from its tiles (`load` fetches one; a tile that can't be had is left out). */
export async function stretchesIn(box: Box, load: (t: TileId) => Promise<ArrayBuffer | null>, rated: RatedSquare[] = []): Promise<Stretch[]> {
  const lookup = ratingLookup(rated);
  const parts = await Promise.all(
    tilesFor(box).map(async (t) => {
      try {
        const data = await load(t);
        return data ? readTile(data, t, lookup) : [];
      } catch {
        return [];
      }
    }),
  );
  return parts.flat();
}
