/**
 * Every road ridden, drawn once (imports nothing: `npm run roads:check`).
 *
 * Rides overlap: the same road home fifty times is fifty tracks a few metres apart. Each track is walked in even
 * steps, and a step that runs along a road already on the map counts as that road again; only what's left is new.
 * How good a road is here is how much it bends, never how it was ridden or how fast.
 */
export type LngLat = [number, number];

export const STEP_M = 25;
const SAME_ROAD_M = 20;
/** Two roads crossing aren't one road: the lines must run the same way, either way round, within this. */
const SAME_WAY = 35;
/** Fixes further apart than this are a gap, not a road. */
const GAP_M = 400;
/** A new road shorter than this is GPS wobble beside an old one. */
const LEAST_STEPS = 6;
const M = 111_320;

interface Dot {
  x: number;
  y: number;
  way: number;
  run: number;
  i: number;
  last: number;
  times: number;
  at: number;
  ride: string;
}
export interface Road {
  line: LngLat[];
  /** How many rides took it. */
  times: number;
  /** The last one: when (ms) and which. */
  at: number;
  ride: string;
}

export function metres(a: LngLat, b: LngLat) {
  return Math.hypot((b[1] - a[1]) * M, (b[0] - a[0]) * M * Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180));
}
const heading = (a: LngLat, b: LngLat) => (Math.atan2((b[0] - a[0]) * Math.cos((a[1] * Math.PI) / 180), b[1] - a[1]) * 180) / Math.PI;
const turn = (a: number, b: number) => Math.abs(((((b - a) % 360) + 540) % 360) - 180);
/** Between two lines, whichever way each is ridden. */
const across = (a: number, b: number) => {
  const d = turn(a, b);
  return Math.min(d, 180 - d);
};

/** Even steps along a track, in pieces split at its gaps. */
export function steps(track: LngLat[]): LngLat[][] {
  const out: LngLat[][] = [];
  let cur: LngLat[] = [];
  let from: LngLat | null = null;
  let carry = 0;
  for (const p of track) {
    const len = from ? metres(from, p) : 0;
    if (!from || len > GAP_M) {
      if (cur.length > 2) out.push(cur);
      cur = [p];
      from = p;
      carry = 0;
      continue;
    }
    if (len === 0) continue;
    let at = STEP_M - carry;
    for (; at <= len; at += STEP_M) cur.push([from[0] + ((p[0] - from[0]) * at) / len, from[1] + ((p[1] - from[1]) * at) / len]);
    carry = len - (at - STEP_M);
    from = p;
  }
  if (cur.length > 2) out.push(cur);
  return out;
}

export class RoadMap {
  private cells = new Map<number, Dot[]>();
  private runs = new Map<number, Dot[]>();
  private runId = 0;
  private rideNo = 0;
  /** Metres of road, each once. */
  length = 0;

  private row = (lat: number) => Math.floor(((lat + 90) * M) / SAME_ROAD_M);
  private col = (row: number, lng: number) => {
    const lat = (row * SAME_ROAD_M) / M - 90;
    return Math.floor(((lng + 180) * M * Math.max(0.02, Math.cos((lat * Math.PI) / 180))) / SAME_ROAD_M);
  };
  private key = (row: number, col: number) => row * 4_000_000 + col;

  /** The road already here that a step runs along. */
  private find(p: LngLat, way: number, run: number, i: number): Dot | null {
    const row = this.row(p[1]);
    const kx = M * Math.cos((p[1] * Math.PI) / 180);
    let best: Dot | null = null;
    let near = SAME_ROAD_M;
    for (let r = row - 1; r <= row + 1; r++) {
      const c = this.col(r, p[0]);
      for (let k = c - 1; k <= c + 1; k++)
        for (const d of this.cells.get(this.key(r, k)) ?? []) {
          // The road just ridden behind this step isn't a road met again.
          if (d.run === run && i - d.i < 8) continue;
          const m = Math.hypot((d.x - p[0]) * kx, (d.y - p[1]) * M);
          if (m < near && across(d.way, way) < SAME_WAY) {
            near = m;
            best = d;
          }
        }
    }
    return best;
  }

  /** One ride's track; metres of it that were new. */
  add(track: LngLat[], ride: { id: string; at: number }): number {
    const no = ++this.rideNo;
    const before = this.length;
    for (const pts of steps(track)) {
      let run: Dot[] = [];
      let id = ++this.runId;
      let lastMet: LngLat | null = null;
      let met: { p: LngLat; way: number; i: number }[] = [];
      const put = (p: LngLat, way: number, i: number) => {
        const d: Dot = { x: p[0], y: p[1], way, run: id, i, last: no, times: 1, at: ride.at, ride: ride.id };
        run.push(d);
        const r = this.row(p[1]);
        const k = this.key(r, this.col(r, p[0]));
        const had = this.cells.get(k);
        if (had) had.push(d);
        else this.cells.set(k, [d]);
      };
      const close = () => {
        if (run.length >= LEAST_STEPS) {
          this.runs.set(id, run);
          this.length += (run.length - 1) * STEP_M;
        } else
          for (const d of run) {
            const r = this.row(d.y);
            const k = this.key(r, this.col(r, d.x));
            this.cells.set(k, (this.cells.get(k) ?? []).filter((o) => o !== d));
          }
        run = [];
        id = ++this.runId;
      };
      pts.forEach((p, i) => {
        const way = heading(pts[Math.max(0, i - 1)], pts[Math.min(pts.length - 1, i + 1)]);
        const d = this.find(p, way, id, i);
        if (d) {
          if (d.last !== no) {
            d.last = no;
            d.times++;
            if (ride.at >= d.at) {
              d.at = ride.at;
              d.ride = ride.id;
            }
          }
          met.push({ p, way, i });
          // Touching an old road for a step or two (a junction) doesn't break the new one.
          if (met.length === 3 && run.length) {
            put(met[0].p, met[0].way, met[0].i);
            close();
          }
          lastMet = p;
          return;
        }
        if (run.length) for (const m of met) put(m.p, m.way, m.i);
        // Begins on the road it left, so the two join up.
        else if (lastMet) put(lastMet, way, i - 1);
        met = [];
        put(p, way, i);
      });
      close();
    }
    return this.length - before;
  }

  /** Is this spot, running this way, on a road ridden? */
  has(p: LngLat, way: number): boolean {
    return !!this.find(p, way, -1, 0);
  }

  /** The roads, each cut where the number of rides along it changes. */
  roads(): Road[] {
    const out: Road[] = [];
    for (const run of this.runs.values()) {
      let from = 0;
      for (let i = 1; i <= run.length; i++) {
        // A single step's miscount isn't a change.
        if (i < run.length && (run[i].times === run[from].times || run[Math.min(run.length - 1, i + 2)].times === run[from].times)) continue;
        const part = run.slice(from, Math.min(run.length, i + 1));
        if (part.length > 1) {
          const newest = part.reduce((a, d) => (d.at > a.at ? d : a));
          out.push({ line: part.map((d): LngLat => [d.x, d.y]), times: run[from].times, at: newest.at, ride: newest.ride });
        }
        from = i;
      }
    }
    return out;
  }

  /** Whole runs, for finding the best of them. */
  whole(): Road[] {
    return [...this.runs.values()].map((run) => {
      const newest = run.reduce((a, d) => (d.at > a.at ? d : a));
      const times = run.map((d) => d.times).sort((a, b) => a - b);
      return { line: run.map((d): LngLat => [d.x, d.y]), times: times[times.length >> 1], at: newest.at, ride: newest.ride };
    });
  }
}

/** The steps round a turn at a junction: square, all at one spot, straight before and after. Not a bend. */
function junctions(line: LngLat[]): Set<number> {
  const out = new Set<number>();
  const way = line.slice(1).map((p, i) => heading(line[i], p));
  const t = way.slice(1).map((h, i) => ((((h - way[i]) % 360) + 540) % 360) - 180);
  for (let i = 0; i < t.length; i++) {
    const square = Math.abs(t[i] + (t[i + 1] ?? 0));
    if (square < 60 || square > 125 || Math.abs(t[i - 1] ?? 0) + Math.abs(t[i + 2] ?? 0) > 20) continue;
    for (let k = i - 1; k <= i + 4; k++) out.add(k);
  }
  return out;
}

/** Degrees of bend a km, from a line in even steps. Read over 100 m at a time, so GPS wobble doesn't count as bends. */
export function bendiness(line: LngLat[]): number {
  if (line.length < 6) return 0;
  // Each point the middle of the three round it.
  const p = line.map((q, i): LngLat => {
    const a = line[Math.max(0, i - 1)];
    const b = line[Math.min(line.length - 1, i + 1)];
    return [(a[0] + q[0] + b[0]) / 3, (a[1] + q[1] + b[1]) / 3];
  });
  const square = junctions(line);
  let sum = 0;
  let n = 0;
  for (let i = 2; i + 2 < p.length; i++) {
    if (square.has(i)) {
      n++;
      continue;
    }
    sum += Math.max(0, Math.min(90, turn(heading(p[i - 2], p[i]), heading(p[i], p[i + 2]))) - 5);
    n++;
  }
  // Each step's turn is over the 50 m either side of it.
  return n ? (sum / n) * (1000 / (2 * STEP_M)) : 0;
}

/** 30 to 95 on the road ratings' own scale (map/lib/roadRatings RATING_STOPS), from bend alone. */
export function bendScore(perKm: number): number {
  const stops: [number, number][] = [[0, 32], [60, 50], [150, 67], [260, 80], [450, 93]];
  for (let i = 1; i < stops.length; i++) {
    const [a, x] = stops[i - 1];
    const [b, y] = stops[i];
    if (perKm < b) return Math.round(x + ((perKm - a) / (b - a)) * (y - x));
  }
  return 95;
}

const PIECE = 24;
/** A road cut into 600 m pieces, each with its own score, for colouring. */
export function scored(road: Road): Array<{ line: LngLat[]; score: number; times: number }> {
  const out: Array<{ line: LngLat[]; score: number; times: number }> = [];
  const n = Math.max(1, Math.round((road.line.length - 1) / PIECE));
  const size = (road.line.length - 1) / n;
  for (let k = 0; k < n; k++) {
    const [a, b] = [Math.round(k * size), Math.round((k + 1) * size)];
    // Judged with a little of the road either side, so a bend on the cut counts.
    out.push({ line: road.line.slice(a, b + 1), score: bendScore(bendiness(road.line.slice(Math.max(0, a - 4), b + 5))), times: road.times });
  }
  return out;
}

export interface Best extends Road {
  score: number;
  metres: number;
}

const BEST_STEPS = 120;
/** The best stretches ridden, about 3 km each, no two from the same place. */
export function best(roads: Road[], most = 10): Best[] {
  const all: Best[] = [];
  for (const r of roads) {
    for (let a = 0; a === 0 || a + BEST_STEPS / 2 < r.line.length; a += BEST_STEPS / 2) {
      const line = r.line.slice(a, a + BEST_STEPS + 1);
      // Going somewhere: not round a roundabout, or up a road and back.
      if (line.length < 48 || metres(line[0], line[line.length - 1]) < line.length * STEP_M * 0.3) continue;
      const score = bendScore(bendiness(line));
      if (score >= 55) all.push({ ...r, line, score, metres: (line.length - 1) * STEP_M });
    }
  }
  all.sort((x, y) => y.score - x.score || y.metres - x.metres);
  const mid = (b: Best) => b.line[b.line.length >> 1];
  const out: Best[] = [];
  for (const b of all) {
    if (out.some((o) => metres(mid(o), mid(b)) < 2500)) continue;
    out.push(b);
    if (out.length >= most) break;
  }
  return out;
}

/** Pieces of road joined end to end where one carries straight on into another: map tiles cut roads at every edge and bridge. */
export function joinUp<T extends { line: LngLat[]; weight: number }>(pieces: T[]): Array<{ line: LngLat[]; weight: number }> {
  const CELL = 0.002;
  const NEAR = 120;
  const ends = new Map<string, Array<{ i: number; head: boolean }>>();
  const key = (p: LngLat, dx = 0, dy = 0) => `${Math.floor(p[0] / CELL) + dx},${Math.floor(p[1] / CELL) + dy}`;
  pieces.forEach(({ line }, i) => {
    for (const head of [true, false]) {
      const k = key(head ? line[0] : line[line.length - 1]);
      ends.set(k, [...(ends.get(k) ?? []), { i, head }]);
    }
  });
  const used = new Set<number>();
  /** Goes on from the end of `line` as far as the road does. */
  const extend = (line: LngLat[], weight: number) => {
    for (;;) {
      const p = line[line.length - 1];
      const way = heading(line[Math.max(0, line.length - 3)], p);
      let next: LngLat[] | null = null;
      let which = -1;
      let cost = 1;
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++)
          for (const e of ends.get(key(p, dx, dy)) ?? []) {
            if (used.has(e.i) || pieces[e.i].weight !== weight) continue;
            const on = e.head ? pieces[e.i].line : [...pieces[e.i].line].reverse();
            const gap = metres(p, on[0]);
            // Over a gap (a tile's edge) it has to be straight ahead; where they touch, a bend will do.
            if (gap > NEAR || (gap > 15 && turn(way, heading(p, on[0])) > 35)) continue;
            const bend = turn(way, heading(on[0], on[Math.min(2, on.length - 1)]));
            const c = bend / 60 + gap / 400;
            if (bend < 60 && c < cost) {
              cost = c;
              next = on;
              which = e.i;
            }
          }
      if (!next) return line;
      used.add(which);
      line.push(...(metres(p, next[0]) < 1 ? next.slice(1) : next));
    }
  };
  const out: Array<{ line: LngLat[]; weight: number }> = [];
  pieces.forEach((piece, i) => {
    if (used.has(i)) return;
    used.add(i);
    const on = extend([...piece.line], piece.weight);
    out.push({ line: extend(on.reverse(), piece.weight), weight: piece.weight });
  });
  return out;
}

/** The share of a line already ridden, 0 to 1. */
export function riddenShare(map: RoadMap, line: LngLat[]): number {
  const pts = steps(line).flat();
  if (pts.length < 2) return 0;
  let on = 0;
  for (let i = 0; i < pts.length; i++) if (map.has(pts[i], heading(pts[Math.max(0, i - 1)], pts[Math.min(pts.length - 1, i + 1)]))) on++;
  return on / pts.length;
}
