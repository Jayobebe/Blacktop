// Pace notes for a circuit, to learn it before a Track Day: the lap's outline read by the same maths
// as a road's (map/lib/pacenoteMaths), joined up over the start line so a corner there is whole. The
// numbers are the road's own (1 tightest to 6 nearly flat); a kart track, where every corner would be
// a 1, is read as if it were three times the size, so its numbers tell its own corners apart. Also
// the pace of the made-up lap the cards play to, and the test's wrong answers. Imports only the
// corner maths, so `npm run circuits:check` runs it in Node.
import { buildCorners, chainCorners, type Corner, type CornerChain } from '../../map/lib/pacenoteMaths';
import type { NavRoute } from '../../map/lib/navigation';

type LatLng = { lat: number; lng: number };
type XY = [number, number];

const M_LAT = 111_320;
/** The lap is walked at this, and its corners rounded over this much either side: drawn lines have points far apart. */
const STEP_M = 4;
/** How much of the lap is repeated either side of the start line. */
const OVER_M = 400;
/** Shorter than this is a kart track. */
const KART_M = 1500;
const KART_SCALE = 3;

export interface CircuitNote extends CornerChain {
  /** Its corners' numbers round the lap, from the start line. */
  first: number;
}

export interface Circuit {
  /** One lap from the start line, evenly spaced [lng, lat]. */
  line: XY[];
  /** Metres round it. */
  length: number;
  corners: Corner[];
  notes: CircuitNote[];
}

/** Evenly spaced points round a closed loop. */
function walk(loop: XY[], step: number): XY[] {
  const cum = [0];
  for (let i = 1; i <= loop.length; i++) {
    const [a, b] = [loop[i - 1], loop[i % loop.length]];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const length = cum[loop.length];
  const n = Math.max(3, Math.round(length / step));
  const out: XY[] = [];
  let i = 0;
  for (let k = 0; k < n; k++) {
    const d = (length * k) / n;
    while (cum[i + 1] < d) i++;
    const f = (d - cum[i]) / (cum[i + 1] - cum[i] || 1);
    const [a, b] = [loop[i], loop[(i + 1) % loop.length]];
    out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
  }
  return out;
}

function rounded(pts: XY[], reach: number): XY[] {
  const n = pts.length;
  return pts.map((_, i) => {
    let [x, y] = [0, 0];
    for (let k = -reach; k <= reach; k++) {
      const p = pts[(i + k + n) % n];
      x += p[0];
      y += p[1];
    }
    return [x / (reach * 2 + 1), y / (reach * 2 + 1)];
  });
}

/** The lap (closed, in running order, from the start line) read for its corners. */
export function readCircuit(loop: LatLng[]): Circuit | null {
  if (loop.length < 4) return null;
  const [lat0, lng0] = [loop[0].lat, loop[0].lng];
  const mLng = M_LAT * Math.cos((lat0 * Math.PI) / 180);
  const flat = loop.map((p) => [(p.lng - lng0) * mLng, (p.lat - lat0) * M_LAT] as XY).filter((p, i, a) => !i || Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) > 0.5);
  if (flat.length < 4) return null;
  const real = walk(flat, STEP_M).length * STEP_M;
  if (real < 150) return null;
  const k = real < KART_M ? KART_SCALE : 1;
  const big = rounded(walk(flat.map(([x, y]) => [x * k, y * k]), STEP_M), 3);
  const n = big.length;
  const over = Math.min(n, Math.round(OVER_M / STEP_M));
  const coords: XY[] = [];
  const cum: number[] = [];
  for (let i = -over; i <= n + over; i++) {
    const p = big[((i % n) + n) % n];
    const prev = i > -over ? big[(((i - 1) % n) + n) % n] : p;
    cum.push((cum[cum.length - 1] ?? 0) + Math.hypot(p[0] - prev[0], p[1] - prev[1]));
    coords.push([lng0 + p[0] / mLng, lat0 + p[1] / M_LAT]);
  }
  const from = cum[over];
  const lap = cum[over + n] - from;
  const nav: NavRoute = { coords, cum, length: cum[cum.length - 1], maneuvers: [], legEnds: [] };
  // Each corner once: the one that starts this side of the line.
  const corners = buildCorners(nav).filter((c) => c.along >= from && c.along < from + lap);
  // Back to the circuit's own size and place.
  const metre = (d: number) => (d - from) / k;
  const place = ([lng, lat]: XY): XY => [lng0 + (lng - lng0) / k, lat0 + (lat - lat0) / k];
  const own = (c: Corner): Corner => ({ ...c, along: metre(c.along), end: metre(c.end), at: place(c.at) });
  let first = 1;
  const notes = chainCorners(nav, corners).map((c) => {
    const note: CircuitNote = { along: metre(c.along), end: metre(c.end), corners: c.corners.map(own), shape: c.shape.map(place), shapeFrom: metre(c.shapeFrom), shapeTo: metre(c.shapeTo), first };
    first += c.corners.length;
    return note;
  });
  return { line: coords.slice(over, over + n).map(place), length: lap / k, corners: corners.map(own), notes };
}

/**
 * How long into a lap each point of the line comes, in seconds: steady through the corners, quicker
 * between them, for the cards to play to. Nobody's real pace, and never shown as a speed.
 */
export function lapClock(c: Circuit): { t: number[]; seconds: number } {
  const n = c.line.length;
  const step = c.length / n;
  const mLng = M_LAT * Math.cos((c.line[0][1] * Math.PI) / 180);
  const way = c.line.map((p, i) => {
    const q = c.line[(i + 1) % n];
    return Math.atan2((q[0] - p[0]) * mLng, (q[1] - p[1]) * M_LAT);
  });
  const reach = Math.max(1, Math.round(12 / step));
  const v = way.map((_, i) => {
    let turn = way[(i + reach) % n] - way[(i - reach + n) % n];
    turn = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)));
    return Math.min(45, Math.sqrt((8 * reach * 2 * step) / Math.max(1e-4, turn)));
  });
  // Twice round each way, so the start of the lap knows its end.
  for (let i = 1; i < n * 2; i++) v[i % n] = Math.min(v[i % n], Math.sqrt(v[(i - 1) % n] ** 2 + 2 * 3.5 * step));
  for (let i = n * 2; i > 0; i--) v[(i - 1) % n] = Math.min(v[(i - 1) % n], Math.sqrt(v[i % n] ** 2 + 2 * 6 * step));
  const t = [0];
  for (let i = 1; i <= n; i++) t.push(t[i - 1] + (2 * step) / (v[i - 1] + v[i % n]));
  return { t, seconds: t[n] };
}

/** Where on the lap (metres) the clock is, and the pace there. */
export function atClock(c: Circuit, clock: { t: number[]; seconds: number }, seconds: number): { along: number; speed: number } {
  const n = c.line.length;
  const s = Math.max(0, Math.min(clock.seconds, seconds));
  let [lo, hi] = [0, n - 1];
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (clock.t[mid] <= s) lo = mid;
    else hi = mid - 1;
  }
  const step = c.length / n;
  const took = clock.t[lo + 1] - clock.t[lo];
  return { along: Math.min(c.length, (lo + (s - clock.t[lo]) / took) * step), speed: step / took };
}

/** And back: when the clock is at a place on the lap. */
export function clockAt(c: Circuit, clock: { t: number[] }, along: number): number {
  const x = (Math.max(0, Math.min(c.length, along)) / c.length) * c.line.length;
  const i = Math.min(c.line.length - 1, Math.floor(x));
  return clock.t[i] + (clock.t[i + 1] - clock.t[i]) * (x - i);
}

const other = (c: Corner): Corner => ({ ...c, dir: c.dir === 'left' ? 'right' : 'left' });
const shifted = (c: Corner, by: number): Corner => {
  const was = c.sev === 'hairpin' ? 0 : c.sev;
  const now = Math.max(1, Math.min(6, was + by));
  return { ...c, sev: now === was ? Math.max(1, Math.min(6, was - by)) : now, tightens: undefined };
};

/** Two wrong answers for "what comes next?": the way round it isn't, and the right way at the wrong number. */
export function wrongAnswers(corners: Corner[]): [Corner[], Corner[]] {
  return [corners.map(other), corners.map((c, i) => (i ? c : shifted(c, c.sev === 'hairpin' || c.sev <= 3 ? 3 : -3)))];
}
