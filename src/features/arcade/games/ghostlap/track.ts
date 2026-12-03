/**
 * Ghost Lap's road, made from a real circuit's lap (the Track Day library's
 * outline): the lap is walked in equal steps of `SEG_M` metres, each step
 * keeps how much the road turns over it (its curve), smoothed a little so GPS
 * mapping wobble doesn't read as a bend, and kerbs go where it turns hard.
 * Imports nothing, so it can be checked on its own.
 */

export const SEG_M = 6;

export interface Segment {
  /** How much the road bends over this segment, in the renderer's units (+ right). */
  curve: number;
  /** A bend tight enough for kerbs. */
  kerb: boolean;
}

export interface GameTrack {
  segments: Segment[];
  /** Lap length, metres. */
  length: number;
  /** The tightest bend's curve, for the minimap's scale. */
  maxCurve: number;
  /** The lap's outline, in metres east / north of its first point, for the minimap. */
  outline: Array<[number, number]>;
}

const R = 6_371_000;
const rad = Math.PI / 180;

/**
 * The renderer's curve for a turn of `a` radians over one segment. True to
 * scale a segment's curve is about 200 a radian (the camera's units), which
 * makes a hairpin a wall across the screen: it's eased off towards `CURVE_MAX`,
 * so fast bends keep their true shape and tight ones read as tight but playable.
 */
const CURVE_MAX = 8;
const toCurve = (a: number) => CURVE_MAX * Math.tanh((200 * a) / CURVE_MAX);

export function buildTrack(loop: Array<{ lat: number; lng: number }>): GameTrack {
  // To metres on a flat plane round the lap's first point.
  const lat0 = loop[0].lat;
  const pts = loop.map((p) => [(p.lng - loop[0].lng) * rad * R * Math.cos(lat0 * rad), (p.lat - lat0) * rad * R] as [number, number]);
  // Closed: the last point back to the first.
  const first = pts[0];
  const last = pts[pts.length - 1];
  if (Math.hypot(first[0] - last[0], first[1] - last[1]) > 1) pts.push([first[0], first[1]]);

  // Walk it in equal steps.
  const along = [0];
  for (let i = 1; i < pts.length; i++) along.push(along[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const length = along[along.length - 1];
  const n = Math.max(40, Math.round(length / SEG_M));
  const step = length / n;
  const sampled: Array<[number, number]> = [];
  let j = 0;
  for (let k = 0; k < n; k++) {
    const d = k * step;
    while (j < along.length - 2 && along[j + 1] < d) j++;
    const span = along[j + 1] - along[j] || 1;
    const f = (d - along[j]) / span;
    sampled.push([pts[j][0] + (pts[j + 1][0] - pts[j][0]) * f, pts[j][1] + (pts[j + 1][1] - pts[j][1]) * f]);
  }

  // Heading at each step (looking a few steps either side, which smooths the mapping's corners).
  const look = 2;
  const heading = sampled.map((_, k) => {
    const a = sampled[(k - look + n) % n];
    const b = sampled[(k + look) % n];
    return Math.atan2(b[0] - a[0], b[1] - a[1]);
  });
  const raw = heading.map((h, k) => {
    let d = heading[(k + 1) % n] - h;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    return d;
  });
  // A light running average over five segments.
  const curve = raw.map((_, k) => {
    let s = 0;
    for (let o = -2; o <= 2; o++) s += raw[(k + o + n) % n];
    return toCurve(s / 5);
  });
  const maxCurve = Math.max(0.01, ...curve.map(Math.abs));
  return {
    segments: curve.map((c) => ({ curve: c, kerb: Math.abs(c) > 6 })),
    length,
    maxCurve,
    outline: sampled.filter((_, k) => k % 3 === 0),
  };
}

/** A lap time as 1:23.456. */
export function lapText(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '--';
  const m = Math.floor(ms / 60000);
  const s = (ms % 60000) / 1000;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}

/** A gap to the ghost as +0.42 / −1.07. */
export function gapText(ms: number): string {
  const s = Math.abs(ms) / 1000;
  return `${ms < 0 ? '−' : '+'}${s.toFixed(2)}`;
}
