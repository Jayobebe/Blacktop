/**
 * Which closed roads a route runs along, and when. A closure is on the route only where the route runs
 * along it (a road crossing over or under it, or beside it, isn't): for a line, the route has to follow it
 * for a way; for a single point, pass right by. Imports nothing (scripts/check-closures.ts runs it).
 */
export type LngLat = [number, number];

export interface Closure {
  id: string;
  lines: LngLat[][];
  road: string;
  why?: string;
  from: number;
  to: number | null;
  /** Only at certain hours in that time. */
  times?: boolean;
  /** A rider's report rather than the road authority's. */
  reported?: boolean;
}

export interface RouteLine {
  coordinates: LngLat[];
  seconds: number;
  startMs: number;
}

export interface ClosureHit {
  closure: Closure;
  /** Metres along the route to where it meets the closure. */
  at: number;
  /** When the rider would be there. */
  etaMs: number;
  spot: LngLat;
  /** The points of the route running along it. */
  along: LngLat[];
}

const NEAR_M = 28;
const POINT_M = 35;

function metres(a: LngLat, b: LngLat) {
  const k = Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180);
  return Math.hypot((b[1] - a[1]) * 110_540, (b[0] - a[0]) * 111_320 * k);
}

/** Distance (m) from a point to a segment, and the angle between the segment and a heading (0 to 90). */
function toSegment(p: LngLat, a: LngLat, b: LngLat): { d: number; heading: number } {
  const k = Math.cos((p[1] * Math.PI) / 180);
  const ax = (a[0] - p[0]) * 111_320 * k;
  const ay = (a[1] - p[1]) * 110_540;
  const bx = (b[0] - p[0]) * 111_320 * k;
  const by = (b[1] - p[1]) * 110_540;
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const f = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
  return { d: Math.hypot(ax + dx * f, ay + dy * f), heading: Math.atan2(dx, dy) };
}

export const shutAt = (c: Pick<Closure, 'from' | 'to'>, at: number) => c.from <= at && (c.to == null || c.to > at);

/** The closures a route runs along, first met first. `from`: how far along the rider already is (m). */
export function closuresOnRoute(closures: Closure[], route: RouteLine, from = 0): ClosureHit[] {
  const pts = route.coordinates;
  if (pts.length < 2 || !closures.length) return [];
  // The route every 40 m at most, with the distance along and the way it runs.
  const line: { p: LngLat; at: number; heading: number }[] = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const seg = metres(pts[i - 1], pts[i]);
    if (!seg) continue;
    const k = Math.cos((pts[i][1] * Math.PI) / 180);
    const heading = Math.atan2((pts[i][0] - pts[i - 1][0]) * k, pts[i][1] - pts[i - 1][1]);
    const n = Math.max(1, Math.ceil(seg / 40));
    for (let j = 0; j < n; j++) {
      const f = j / n;
      line.push({ p: [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f], at: total + seg * f, heading });
    }
    total += seg;
  }
  // Only route points in the closure's box are compared: squares of a hundredth of a degree.
  const grid = new Map<string, number[]>();
  line.forEach((q, i) => {
    const key = `${Math.floor(q.p[0] * 100)},${Math.floor(q.p[1] * 100)}`;
    const had = grid.get(key);
    if (had) had.push(i);
    else grid.set(key, [i]);
  });
  const near = (a: LngLat, b: LngLat) => {
    const out = new Set<number>();
    const pad = 0.0012;
    for (let x = Math.floor((Math.min(a[0], b[0]) - pad) * 100); x <= Math.floor((Math.max(a[0], b[0]) + pad) * 100); x++)
      for (let y = Math.floor((Math.min(a[1], b[1]) - pad) * 100); y <= Math.floor((Math.max(a[1], b[1]) + pad) * 100); y++) for (const i of grid.get(`${x},${y}`) ?? []) out.add(i);
    return out;
  };

  const hits: ClosureHit[] = [];
  for (const c of closures) {
    const on = new Set<number>();
    for (const l of c.lines) {
      if (l.length === 1) {
        for (const i of near(l[0], l[0])) if (metres(line[i].p, l[0]) < POINT_M) on.add(i);
        continue;
      }
      // Given as two far-apart ends, which says nothing of where it runs between them: the route has to pass both.
      if (l.length === 2 && metres(l[0], l[1]) > 300) {
        const passes = (end: LngLat) => {
          let best = -1;
          let bestD = 90;
          for (const i of near(end, end)) {
            const d = metres(line[i].p, end);
            if (d < bestD) {
              bestD = d;
              best = i;
            }
          }
          return best;
        };
        const i0 = passes(l[0]);
        const i1 = passes(l[1]);
        if (i0 >= 0 && i1 >= 0 && i0 !== i1 && Math.abs(line[i1].at - line[i0].at) < metres(l[0], l[1]) * 2.5) for (let i = Math.min(i0, i1); i <= Math.max(i0, i1); i++) on.add(i);
        continue;
      }
      for (let s = 1; s < l.length; s++) {
        for (const i of near(l[s - 1], l[s])) {
          const { d, heading } = toSegment(line[i].p, l[s - 1], l[s]);
          if (d > NEAR_M) continue;
          const off = Math.abs(Math.sin(line[i].heading - heading)); // 0 along it (either way), 1 across it
          if (off < 0.5) on.add(i);
        }
      }
    }
    const idx = [...on].sort((a, b) => a - b);
    if (!idx.length) continue;
    const isPoint = c.lines.every((l) => l.length === 1);
    // Along a line: 80 m of it at least, or all of a short one.
    const short = !isPoint && c.lines.every((l) => l.slice(1).reduce((n, p, i) => n + metres(l[i], p), 0) < 160);
    if (!isPoint && !short && idx.length < 3) continue;
    const first = line[idx[0]];
    if (first.at <= from) continue;
    const etaMs = route.startMs + (total ? ((first.at - from) / Math.max(1, total - from)) * route.seconds * 1000 : 0);
    if (!shutAt(c, etaMs)) continue;
    hits.push({ closure: c, at: first.at, etaMs, spot: first.p, along: idx.map((i) => line[i].p) });
  }
  return hits.sort((a, b) => a.at - b.at);
}

/** The point a route round it has to avoid: the middle of where the route runs along it. */
export function detourPoint(hit: ClosureHit): { lat: number; lng: number } {
  const p = hit.along[Math.floor(hit.along.length / 2)] ?? hit.spot;
  return { lat: p[1], lng: p[0] };
}
