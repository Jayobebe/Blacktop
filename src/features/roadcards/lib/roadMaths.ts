/**
 * Whether a ride took one of the great roads (imports only the track codec's reader: `npm run roadcards:check`).
 *
 * A road is a mark every 100 m along its line. A ride's track passes a mark when it comes within 35 m of it, and
 * only stretches count: a few marks alone are a road crossed, and a hole in a stretch (a tunnel, the GPS losing
 * its way, an old ride kept thin) is filled when the ride came out at the other end of it. Nothing here knows how
 * fast anyone went, and either direction is the same road.
 */
import { Reader } from '@/features/ride/lib/trackCodec';

export type LngLat = [number, number];
export const MARK_M = 100;
const NEAR_M = 35;
/** Fixes further apart than this aren't joined by a straight line. */
const JOIN_M = 500;
/** Marks missing in the middle of a stretch that are filled in: half a kilometre. */
const HOLE = 5;
/** The least of a road that counts as being on it, in marks. */
const LEAST = 5;
/** Ridden this much of, a road's card is earned: a detour or a closed end doesn't cost it. */
export const EARN = 0.9;
const M = 111_320;
const kx = (lat: number) => M * Math.max(0.05, Math.cos((lat * Math.PI) / 180));
const metres = (a: LngLat, b: LngLat) => Math.hypot((b[1] - a[1]) * M, (b[0] - a[0]) * kx((a[1] + b[1]) / 2));

/** A road's file (`public/roads/<id>.json`, written by scripts/build-road-cards.ts). */
export function readLine(text: string): LngLat[] {
  const r = new Reader(text);
  const out: LngLat[] = [];
  let [x, y] = [0, 0];
  while (!r.done) {
    x += r.next();
    y += r.next();
    out.push([x / 1e5, y / 1e5]);
  }
  return out;
}

export function marksOf(line: LngLat[]): LngLat[] {
  const out: LngLat[] = [];
  let left = 0;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const l = metres(a, b);
    let d = left;
    for (; d < l; d += MARK_M) out.push([a[0] + ((b[0] - a[0]) * d) / l, a[1] + ((b[1] - a[1]) * d) / l]);
    left = d - l;
  }
  return out;
}

export type Box = [west: number, south: number, east: number, north: number];
/** Whether any of a track is in a road's box. */
export function near(track: LngLat[], [w, s, e, n]: Box): boolean {
  const pad = 0.002;
  return track.some(([x, y]) => x > w - pad && x < e + pad && y > s - pad && y < n + pad);
}

/** The marks a track took, as true / false along the road. */
export function ridden(marks: LngLat[], track: LngLat[]): boolean[] {
  const on = new Array<boolean>(marks.length).fill(false);
  if (!marks.length) return on;
  const CELL = 0.001;
  const cells = new Map<string, number[]>();
  marks.forEach(([x, y], i) => {
    const k = `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;
    const had = cells.get(k);
    if (had) had.push(i);
    else cells.set(k, [i]);
  });
  const look = (p: LngLat) => {
    const reach = Math.ceil(NEAR_M / (CELL * kx(p[1])));
    const [cx, cy] = [Math.floor(p[0] / CELL), Math.floor(p[1] / CELL)];
    for (let a = -reach; a <= reach; a++)
      for (let b = -1; b <= 1; b++) for (const i of cells.get(`${cx + a},${cy + b}`) ?? []) if (!on[i] && metres(marks[i], p) <= NEAR_M) on[i] = true;
  };
  for (let i = 0; i < track.length; i++) {
    const p = track[i];
    look(p);
    const q = track[i + 1];
    if (!q) break;
    const l = metres(p, q);
    if (l > JOIN_M) continue;
    for (let d = 25; d < l; d += 25) look([p[0] + ((q[0] - p[0]) * d) / l, p[1] + ((q[1] - p[1]) * d) / l]);
  }
  // Holes filled, then what's left too short to be a stretch of it dropped.
  for (let i = 0, last = -1; i < on.length; i++) {
    if (!on[i]) continue;
    if (last >= 0 && i - last - 1 <= HOLE) on.fill(true, last + 1, i);
    last = i;
  }
  for (let i = 0; i < on.length; ) {
    let j = i;
    while (j < on.length && on[j] === on[i]) j++;
    if (on[i] && j - i < Math.min(LEAST, on.length)) on.fill(false, i, j);
    i = j;
  }
  return on;
}

export const shareOf = (on: boolean[]) => (on.length ? on.reduce((a, v) => a + (v ? 1 : 0), 0) / on.length : 0);

/** Marks as text for storage: how many off, how many on, how many off… */
export function pack(on: boolean[]): string {
  const out: number[] = [];
  let v = false;
  let n = 0;
  for (const x of on) {
    if (x !== v) {
      out.push(n);
      v = x;
      n = 0;
    }
    n++;
  }
  out.push(n);
  return out.join('.');
}
export function unpack(text: string, length: number): boolean[] {
  const on: boolean[] = [];
  let v = false;
  for (const n of text.split('.')) {
    for (let k = Number(n) || 0; k > 0 && on.length < length; k--) on.push(v);
    v = !v;
  }
  while (on.length < length) on.push(false);
  return on;
}
