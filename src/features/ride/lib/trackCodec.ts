/**
 * A ride's track as short text, for storage (imports nothing but types, so `npm run track:check` can run it).
 *
 * As JSON a fix is about 120 characters and the phone's storage is about five
 * million, so a few hours' riding filled it, and then every ride on the phone
 * was cut to 900 points (2026-12-01: a four-hour drive kept a fix every 16 s,
 * which is what its flyover was made from). Here a fix is about nine: each
 * figure is the step from the one before, as a whole number, written in as few
 * characters as it needs (five bits a character, as the polyline format does,
 * with letters JSON never has to escape).
 */
import type { GpsPoint, GForceSample, LeanSample } from '@/types/blacktop';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const VALUES = new Int8Array(128).fill(-1);
for (let i = 0; i < LETTERS.length; i++) VALUES[LETTERS.charCodeAt(i)] = i;

/** Whole numbers, positive or negative, up to about 10^15 (so not with bit operators, which stop at 32 bits). */
export function put(out: string[], n: number) {
  let v = n < 0 ? -n * 2 - 1 : n * 2;
  while (v >= 32) {
    out.push(LETTERS[32 + (v % 32)]);
    v = Math.floor(v / 32);
  }
  out.push(LETTERS[v]);
}

export class Reader {
  private i = 0;
  constructor(private readonly s: string) {}
  get done() {
    return this.i >= this.s.length;
  }
  next(): number {
    let v = 0;
    let scale = 1;
    for (;;) {
      const d = this.i < this.s.length ? VALUES[this.s.charCodeAt(this.i)] : -1;
      if (d < 0) throw new Error('track text cut short');
      this.i++;
      v += (d % 32) * scale;
      if (d < 32) break;
      scale *= 32;
    }
    return v % 2 ? -(v + 1) / 2 : v / 2;
  }
}

const DEG = 1e6; // about 0.1 m
/** Fixes come about once a second, so a step in time is written as its difference from that. */
const STEP_MS = 1000;

/** Null when the points can't be written this way (a fix with no position): keep them as they are. */
export function packPoints(points: GpsPoint[]): string | null {
  const out: string[] = [];
  let lat = 0;
  let lng = 0;
  let t = 0;
  let speed = 0;
  let lean = 0;
  for (const p of points) {
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng) || !Number.isFinite(p.timestamp)) return null;
    const a = Math.round(p.lat * DEG);
    const o = Math.round(p.lng * DEG);
    const ms = Math.round(p.timestamp);
    const s = Math.round((Number.isFinite(p.speed) ? p.speed : 0) * 10);
    const l = Math.round((Number.isFinite(p.leanAngle) ? p.leanAngle! : 0) * 10);
    put(out, ms - t - STEP_MS);
    put(out, a - lat);
    put(out, o - lng);
    put(out, s - speed);
    put(out, l - lean);
    lat = a;
    lng = o;
    t = ms;
    speed = s;
    lean = l;
  }
  return out.join('');
}

export function unpackPoints(text: string): GpsPoint[] {
  const r = new Reader(text);
  const out: GpsPoint[] = [];
  let lat = 0;
  let lng = 0;
  let t = 0;
  let speed = 0;
  let lean = 0;
  while (!r.done) {
    t += r.next() + STEP_MS;
    lat += r.next();
    lng += r.next();
    speed += r.next();
    lean += r.next();
    out.push({ lat: lat / DEG, lng: lng / DEG, speed: speed / 10, timestamp: t, leanAngle: lean / 10 });
  }
  return out;
}

function packSeries(n: number, time: (i: number) => number, value: (i: number) => number, scale: number): string {
  const out: string[] = [];
  let t = 0;
  let v = 0;
  for (let i = 0; i < n; i++) {
    const ms = Math.round(time(i));
    const x = Math.round((Number.isFinite(value(i)) ? value(i) : 0) * scale);
    put(out, ms - t);
    put(out, x - v);
    t = ms;
    v = x;
  }
  return out.join('');
}

function unpackSeries<T>(text: string, scale: number, make: (value: number, timestamp: number) => T): T[] {
  const r = new Reader(text);
  const out: T[] = [];
  let t = 0;
  let v = 0;
  while (!r.done) {
    t += r.next();
    v += r.next();
    out.push(make(v / scale, t));
  }
  return out;
}

export const packLean = (s: LeanSample[]) => packSeries(s.length, (i) => s[i].timestamp, (i) => s[i].angle, 10);
export const unpackLean = (text: string) => unpackSeries<LeanSample>(text, 10, (angle, timestamp) => ({ angle, timestamp }));
export const packG = (s: GForceSample[]) => packSeries(s.length, (i) => s[i].timestamp, (i) => s[i].g, 100);
export const unpackG = (text: string) => unpackSeries<GForceSample>(text, 100, (g, timestamp) => ({ g, timestamp }));

/** The fixes' places on their roads (`roadMatch`), each as the step from its own fix; 0 for one left as it was. */
export function packMatch(match: Array<[number, number] | 0>, points: GpsPoint[]): string | null {
  if (match.length !== points.length) return null;
  const out: string[] = [];
  match.forEach((m, i) => {
    if (!m) return put(out, 0);
    const a = Math.round(m[0] * DEG) - Math.round(points[i].lat * DEG);
    // Never 0 for one that's there.
    put(out, a >= 0 ? a + 1 : a);
    put(out, Math.round(m[1] * DEG) - Math.round(points[i].lng * DEG));
  });
  return out.join('');
}

export function unpackMatch(text: string, points: GpsPoint[]): Array<[number, number] | 0> {
  const r = new Reader(text);
  const out: Array<[number, number] | 0> = [];
  for (const p of points) {
    if (r.done) return [];
    const a = r.next();
    if (!a) {
      out.push(0);
      continue;
    }
    out.push([(Math.round(p.lat * DEG) + (a > 0 ? a - 1 : a)) / DEG, (Math.round(p.lng * DEG) + r.next()) / DEG]);
  }
  return out;
}

/** At most `max` samples: the ride in equal pieces, each keeping its biggest, so no peak is lost. */
export function keepPeaks<T>(samples: T[], max: number, size: (s: T) => number): T[] {
  if (samples.length <= max || max <= 0) return samples;
  const out: T[] = [];
  for (let k = 0; k < max; k++) {
    const from = Math.floor((k * samples.length) / max);
    const to = Math.floor(((k + 1) * samples.length) / max);
    let best = samples[from];
    for (let i = from + 1; i < to; i++) if (size(samples[i]) > size(best)) best = samples[i];
    out.push(best);
  }
  return out;
}

/**
 * Fewer points with the same line: those a straight run between its neighbours
 * already passes within `tolM` of are dropped, unless that would leave a gap of
 * `maxGapMs` (so speeds and times still come out right).
 */
export function simplifyPoints(points: GpsPoint[], tolM: number, maxGapMs: number): GpsPoint[] {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, points.length - 1]];
  const kx = 111_320 * Math.cos((points[0].lat * Math.PI) / 180);
  while (stack.length) {
    const [a, b] = stack.pop()!;
    if (b - a < 2) continue;
    const A = points[a];
    const B = points[b];
    const dx = (B.lng - A.lng) * kx;
    const dy = (B.lat - A.lat) * 111_320;
    const len2 = dx * dx + dy * dy;
    let worst = -1;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const px = (points[i].lng - A.lng) * kx;
      const py = (points[i].lat - A.lat) * 111_320;
      const u = len2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / len2)) : 0;
      const d = Math.hypot(px - dx * u, py - dy * u);
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (worst > tolM) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    } else if (B.timestamp - A.timestamp > maxGapMs) {
      const mid = (a + b) >> 1;
      keep[mid] = 1;
      stack.push([a, mid], [mid, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}
