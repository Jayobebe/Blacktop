/**
 * The convoy in a ride's flyover: what's worked out from everyone's positions (imports nothing, so
 * `npm run replay:check` runs it on made-up convoys).
 *
 * A rider's phone says where they are every four seconds, up to a hundred metres apart, so their line is laid
 * along this rider's own where they were on the same road: joined straight it cut every bend. Nobody else's
 * positions are ever sent anywhere to be matched to a road.
 */
export interface ReplayPoint {
  lat: number;
  lng: number;
  /** ms */
  t: number;
  /** Nothing heard for a while after this one, and no road to carry them along: not shown until the next. */
  gap?: boolean;
}
export interface ReplayRider {
  id: string;
  name: string;
  /** Their accent, `h s% l%`. */
  color: string;
  points: ReplayPoint[];
}
export type Moment = { t: number; kind: 'lead'; id: string } | { t: number; kind: 'split'; metres: number } | { t: number; kind: 'together' };

const M_LAT = 111_320;
const CELL = 60;
/** This near this rider's own line is the same road. */
const SAME_ROAD_M = 30;
/** Longer than this unheard, off the road, and they're not shown. */
const GAP_MS = 45_000;
/** A stretch at either end of someone's line that they rode without this rider, left out: it could lead to their home. */
const END_M = 300;
const APART_M = 500;

export function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  return Math.hypot((a.lat - b.lat) * M_LAT, (a.lng - b.lng) * M_LAT * Math.cos((a.lat * Math.PI) / 180));
}

/** This rider's own track, asked how far along it a place is. */
export class OwnLine {
  readonly pts: ReplayPoint[];
  readonly along: number[] = [0];
  private readonly mLng: number;
  private readonly grid = new Map<string, number[]>();

  constructor(points: Array<{ lat: number; lng: number; timestamp: number }>) {
    this.pts = points.map((p) => ({ lat: p.lat, lng: p.lng, t: p.timestamp }));
    this.mLng = M_LAT * Math.cos(((this.pts[0]?.lat ?? 0) * Math.PI) / 180);
    for (let i = 1; i < this.pts.length; i++) {
      const [ax, ay] = this.xy(this.pts[i - 1]);
      const [bx, by] = this.xy(this.pts[i]);
      const len = Math.hypot(bx - ax, by - ay);
      this.along[i] = this.along[i - 1] + len;
      const steps = Math.min(200, Math.max(1, Math.ceil(len / (CELL / 2))));
      let last = '';
      for (let k = 0; k <= steps; k++) {
        const key = `${Math.floor((ax + ((bx - ax) * k) / steps) / CELL)},${Math.floor((ay + ((by - ay) * k) / steps) / CELL)}`;
        if (key === last) continue;
        last = key;
        const list = this.grid.get(key);
        if (list) list.push(i);
        else this.grid.set(key, [i]);
      }
    }
  }

  private xy(p: { lat: number; lng: number }): [number, number] {
    return [(p.lng - (this.pts[0]?.lng ?? 0)) * this.mLng, (p.lat - (this.pts[0]?.lat ?? 0)) * M_LAT];
  }

  /** How far along (m) this rider was at a moment. */
  alongAt(t: number): number {
    const i = this.before(t);
    const a = this.pts[i];
    const b = this.pts[i + 1];
    if (!b) return this.along[i] ?? 0;
    return this.along[i] + (this.along[i + 1] - this.along[i]) * Math.max(0, Math.min(1, (t - a.t) / Math.max(1, b.t - a.t)));
  }

  private before(t: number): number {
    let lo = 0;
    let hi = this.pts.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.pts[mid].t <= t) lo = mid;
      else hi = mid;
    }
    return hi > 0 && this.pts[hi].t <= t ? hi : lo;
  }

  /** Where a place is along the line, or null off it. A road ridden twice: the time this rider was there nearest `t`. */
  project(p: { lat: number; lng: number }, t: number): number | null {
    const [x, y] = this.xy(p);
    const cx = Math.floor(x / CELL);
    const cy = Math.floor(y / CELL);
    let best = Infinity;
    let at: number | null = null;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const i of this.grid.get(`${cx + dx},${cy + dy}`) ?? []) {
          const [ax, ay] = this.xy(this.pts[i - 1]);
          const [bx, by] = this.xy(this.pts[i]);
          const l2 = (bx - ax) ** 2 + (by - ay) ** 2;
          const k = l2 ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l2)) : 0;
          const d = Math.hypot(ax + (bx - ax) * k - x, ay + (by - ay) * k - y);
          if (d > SAME_ROAD_M) continue;
          const when = this.pts[i - 1].t + (this.pts[i].t - this.pts[i - 1].t) * k;
          const cost = d + (Math.abs(when - t) / 1000) * 0.25;
          if (cost < best) {
            best = cost;
            at = this.along[i - 1] + (this.along[i] - this.along[i - 1]) * k;
          }
        }
      }
    }
    return at;
  }

  /** The place a distance along. */
  at(m: number): { lat: number; lng: number } {
    const i = Math.max(1, this.vertexAfter(m));
    const a = this.pts[i - 1];
    const b = this.pts[i] ?? a;
    const len = (this.along[i] ?? 0) - this.along[i - 1];
    const k = len > 0 ? Math.max(0, Math.min(1, (m - this.along[i - 1]) / len)) : 0;
    return { lat: a.lat + (b.lat - a.lat) * k, lng: a.lng + (b.lng - a.lng) * k };
  }

  /** The first of the line's points at or past a distance. */
  vertexAfter(m: number): number {
    let lo = 0;
    let hi = this.along.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.along[mid] >= m) hi = mid;
      else lo = mid + 1;
    }
    return lo;
  }
}

/** What's kept of someone else's line: not where they set off from or went on to without this rider. */
export function trimEnds(points: ReplayPoint[], own: Array<{ lat: number; lng: number; timestamp: number }>): ReplayPoint[] {
  if (points.length < 2 || !own.length) return [];
  const mine = new OwnLine(own);
  const near = (p: ReplayPoint) => metres(p, mine.at(mine.alongAt(p.t))) <= APART_M;
  let first = points.findIndex(near);
  if (first < 0) return [];
  let last = points.length - 1;
  while (!near(points[last])) last--;
  const whole = (from: number, to: number, step: 1 | -1) => {
    // From where they were last together, back towards their own end: all but its last END_M.
    let total = 0;
    for (let i = from; i !== to; i += step) total += metres(points[i], points[i + step]);
    let gone = 0;
    let i = from;
    while (i !== to && gone + metres(points[i], points[i + step]) <= total - END_M) {
      gone += metres(points[i], points[i + step]);
      i += step;
    }
    return i;
  };
  first = whole(first, 0, -1);
  last = whole(last, points.length - 1, 1);
  return points.slice(first, last + 1);
}

/** A rider's line laid along this rider's own wherever they were on the same road. */
export function layAlong(points: ReplayPoint[], own: OwnLine): ReplayPoint[] {
  if (own.pts.length < 2) return points;
  const along = points.map((p) => own.project(p, p.t));
  const out: ReplayPoint[] = [];
  points.forEach((p, i) => {
    const a = along[i];
    const here: ReplayPoint = a == null ? { ...p } : { ...own.at(a), t: p.t };
    out.push(here);
    const next = points[i + 1];
    if (!next) return;
    const b = along[i + 1];
    const straight = metres(p, next);
    const by = a == null || b == null ? 0 : b - a;
    if (a != null && b != null && Math.abs(by) > 5 && Math.abs(by) <= straight * 2.5 + 40) {
      const back = by < 0;
      const from = own.vertexAfter(Math.min(a, b) + 0.01);
      const to = own.vertexAfter(Math.max(a, b));
      const between: ReplayPoint[] = [];
      for (let v = from; v < to; v++) {
        const k = (own.along[v] - a) / by;
        if (k > 0 && k < 1) between.push({ lat: own.pts[v].lat, lng: own.pts[v].lng, t: p.t + (next.t - p.t) * k });
      }
      out.push(...(back ? between.reverse() : between));
    } else if (next.t - p.t > GAP_MS && straight > 60) here.gap = true;
  });
  return out;
}

/** Where a rider was, or null when they aren't there to be shown. */
export function riderAt(points: ReplayPoint[], t: number): { lat: number; lng: number; i: number } | null {
  if (points.length < 2 || t < points[0].t - 6000 || t > points[points.length - 1].t + 8000) return null;
  let lo = 0;
  let hi = points.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (points[mid].t <= t) lo = mid;
    else hi = mid;
  }
  const a = points[lo];
  const b = points[hi];
  if (a.gap && t - a.t > 8000 && b.t - t > 0) return null;
  const k = Math.max(0, Math.min(1, (t - a.t) / Math.max(1, b.t - a.t)));
  return { lat: a.lat + (b.lat - a.lat) * k, lng: a.lng + (b.lng - a.lng) * k, i: lo };
}

const STEP_MS = 5000;
const TOGETHER_M = 400;
const SPLIT_M = 1200;

/** Everyone on the road at a moment, front first; `ahead` is metres past this rider (`me`). Riders on another road aren't in it. */
export function orderAt(riders: ReplayRider[], own: OwnLine, t: number): Array<{ id: string; ahead: number }> {
  const mine = own.alongAt(t);
  const list = [{ id: 'me', ahead: 0 }];
  for (const r of riders) {
    const p = riderAt(r.points, t);
    const along = p ? own.project(p, t) : null;
    if (along != null) list.push({ id: r.id, ahead: along - mine });
  }
  return list.sort((a, b) => b.ahead - a.ahead);
}

/** What's worth saying as the replay plays: someone new at the front, the convoy split up, and back together. */
export function convoyMoments(riders: ReplayRider[], own: OwnLine): Moment[] {
  const out: Moment[] = [];
  if (!riders.length || own.pts.length < 2) return out;
  let front: string | null = null;
  let rival = null as { id: string; since: number } | null;
  let lastLead = -Infinity;
  let apart = false;
  let since: number | null = null;
  const end = own.pts[own.pts.length - 1].t;
  for (let t = own.pts[0].t; t <= end; t += STEP_MS) {
    const order = orderAt(riders, own, t);
    if (order.length < 2) {
      since = null;
      rival = null;
      continue;
    }
    const spread = order[0].ahead - order[order.length - 1].ahead;
    const turning = apart ? spread < TOGETHER_M : spread > SPLIT_M;
    if (!turning) since = null;
    else {
      since ??= t;
      if (t - since >= (apart ? 15_000 : 60_000)) {
        apart = !apart;
        out.push(apart ? { t: since, kind: 'split', metres: spread } : { t: since, kind: 'together' });
        since = null;
      }
    }
    const lead = order[0].id;
    if (front === null) front = lead;
    else if (lead === front || order[0].ahead - order[1].ahead < 12) rival = null;
    else {
      if (rival?.id !== lead) rival = { id: lead, since: t };
      // Held for a while: two riders side by side swap all day.
      if (t - rival.since >= 20_000) {
        front = lead;
        if (rival.since - lastLead > 90_000) {
          out.push({ t: rival.since, kind: 'lead', id: lead });
          lastLead = rival.since;
        }
        rival = null;
      }
    }
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Past this from the rider, someone isn't in the convoy's picture. */
const IN_VIEW_M = 1500;

/** For each frame, the camera that holds everyone near: how far its middle is from the rider, and its zoom. Smoothed. */
export function convoyCamera(
  riders: ReplayRider[],
  frames: Array<{ lat: number; lng: number; elapsed: number }>,
  start: number,
  opts: { fps: number; maxZoom: number; fitPx: number },
): Array<{ dLat: number; dLng: number; zoom: number }> {
  const raw = frames.map((f) => {
    let n = f.lat;
    let s = f.lat;
    let e = f.lng;
    let w = f.lng;
    for (const r of riders) {
      const p = riderAt(r.points, start + f.elapsed * 1000);
      if (!p || metres(p, f) > IN_VIEW_M) continue;
      n = Math.max(n, p.lat);
      s = Math.min(s, p.lat);
      e = Math.max(e, p.lng);
      w = Math.min(w, p.lng);
    }
    const cos = Math.cos((f.lat * Math.PI) / 180);
    const size = Math.max(1, metres({ lat: n, lng: e }, { lat: s, lng: w }));
    return { dLat: (n + s) / 2 - f.lat, dLng: (e + w) / 2 - f.lng, zoom: Math.min(opts.maxZoom, Math.max(12, Math.log2((78_271 * cos * opts.fitPx) / size))) };
  });
  const half = Math.round(opts.fps * 0.9);
  // Running sums: three averages over tens of thousands of frames.
  const smooth = (key: 'dLat' | 'dLng' | 'zoom') => {
    const sum = [0];
    raw.forEach((r, i) => sum.push(sum[i] + r[key]));
    return raw.map((_, i) => {
      const a = Math.max(0, i - half);
      const b = Math.min(raw.length, i + half + 1);
      return (sum[b] - sum[a]) / (b - a);
    });
  };
  const [dLat, dLng, zoom] = [smooth('dLat'), smooth('dLng'), smooth('zoom')];
  return raw.map((_, i) => ({ dLat: dLat[i], dLng: dLng[i], zoom: zoom[i] }));
}
