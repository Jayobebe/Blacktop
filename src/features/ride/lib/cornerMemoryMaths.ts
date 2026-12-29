/**
 * What the phone remembers of corners already ridden (imports types only: `npm run corners:check`).
 *
 * How smooth, never how fast: every measure is a share of the rider's own speed through that corner, so the same
 * line ridden at half the pace scores the same. It marks down braking once turned in, coming on and off the
 * throttle part-way round, and lean that's corrected and corrected again.
 */
export type Dir = 'left' | 'right';
export interface Visit {
  lat: number;
  lng: number;
  /** The way the road ran going in, degrees. */
  heading: number;
  dir: Dir;
  /** Null with too few fixes round it to say. */
  smooth: number | null;
  /** When, ms. */
  at: number;
}
export type Mood = 'rough' | 'smooth' | null;
export interface Known {
  times: number;
  /** Rough last time and usually; smooth every time lately; or neither. */
  mood: Mood;
  /** How smooth the last few were, 0 to 100 (null: none could be told). */
  usual: number | null;
}

const M = 111_320;
/** A corner's middle lands within this of where it was last time: a fix a second is 25 m apart at 55 mph. */
const REACH_M = 45;
/** Slowing by this share after turning in is an ordinary corner. */
const EASY_BRAKE = 0.15;
const ROUGH = 50;
const SMOOTH = 80;
/** The visits that say how a corner usually goes. */
const LATELY = 4;

/** Times a line changes its mind: turning points bigger than `least`, past the one every corner has. */
function wobbles(v: number[], least: number): number {
  let turns = 0;
  let way = 0;
  let from = v[0];
  for (const x of v) {
    if (way >= 0 && x > from) from = x;
    else if (way <= 0 && x < from) from = x;
    else if (Math.abs(x - from) >= least) {
      if (way) turns++;
      way = Math.sign(x - from);
      from = x;
    }
    if (!way && Math.abs(x - v[0]) >= least) {
      way = Math.sign(x - v[0]);
      from = x;
    }
  }
  return Math.max(0, turns - 1);
}

/** 0 to 100 from the speeds (any unit) and lean angles through a corner; null with too little to say. */
export function smoothness(speeds: number[], leans: number[]): number | null {
  if (speeds.length < 4) return null;
  const mean = speeds.reduce((a, b) => a + b, 0) / speeds.length;
  if (mean <= 0) return null;
  const into = Math.max(...speeds.slice(0, Math.max(1, Math.ceil(speeds.length / 3))));
  const brake = Math.max(0, (into - Math.min(...speeds)) / into - EASY_BRAKE);
  const lean = leans.some((l) => Math.abs(l) > 5) ? wobbles(leans.map(Math.abs), 7) : 0;
  return Math.round(100 * Math.max(0, Math.min(1, 1 - brake * 1.6 - wobbles(speeds, mean * 0.09) * 0.22 - lean * 0.18)));
}

const apart = (a: number, b: number) => Math.abs(((((b - a) % 360) + 540) % 360) - 180);

export class CornerMemory {
  private cells = new Map<string, Visit[]>();

  private key(row: number, lng: number, step: number) {
    // A column is as wide as a row is tall: about 110 m.
    const k = Math.max(0.1, Math.cos((Math.floor((row * 0.001) / 1) * Math.PI) / 180));
    return `${row},${Math.floor((lng * k) / 0.001) + step}`;
  }

  add(v: Visit) {
    const k = this.key(Math.floor(v.lat / 0.001), v.lng, 0);
    const had = this.cells.get(k);
    if (had) had.push(v);
    else this.cells.set(k, [v]);
  }

  /** Every time this corner was ridden this way round, newest first (`before` a time, if given). */
  visits(c: { lat: number; lng: number; heading: number; dir: Dir }, before = Infinity): Visit[] {
    const row = Math.floor(c.lat / 0.001);
    const kx = M * Math.cos((c.lat * Math.PI) / 180);
    const found: Array<Visit & { d: number }> = [];
    for (let r = -1; r <= 1; r++)
      for (let s = -1; s <= 1; s++)
        for (const v of this.cells.get(this.key(row + r, c.lng, s)) ?? []) {
          if (v.dir !== c.dir || v.at >= before || apart(v.heading, c.heading) > 55) continue;
          const d = Math.hypot((v.lng - c.lng) * kx, (v.lat - c.lat) * M);
          if (d <= REACH_M) found.push({ ...v, d });
        }
    // Two bends of a set can both be near: once a pass, the nearer.
    found.sort((a, b) => b.at - a.at);
    const out: typeof found = [];
    for (const v of found) {
      const last = out[out.length - 1];
      if (last && last.at - v.at < 60_000) {
        if (v.d < last.d) out[out.length - 1] = v;
      } else out.push(v);
    }
    return out;
  }

  known(c: Parameters<CornerMemory['visits']>[0], before?: number): Known | null {
    const all = this.visits(c, before);
    if (!all.length) return null;
    const late = all.map((v) => v.smooth).filter((s): s is number => s != null).slice(0, LATELY);
    if (!late.length) return { times: all.length, mood: null, usual: null };
    const usual = Math.round(late.reduce((a, b) => a + b, 0) / late.length);
    const mood: Mood = late[0] < ROUGH && usual < ROUGH + 10 ? 'rough' : late.length >= 3 && Math.min(...late) >= SMOOTH - 10 && usual >= SMOOTH ? 'smooth' : null;
    return { times: all.length, mood, usual };
  }
}

/** Corners called together, as one: the roughest says it, smooth only when they all are. */
export function together(known: Array<Known | null>): { times: number; mood: Mood } | null {
  const got = known.filter((k): k is Known => !!k);
  if (!got.length) return null;
  const mood: Mood = got.some((k) => k.mood === 'rough') ? 'rough' : got.length === known.length && got.every((k) => k.mood === 'smooth') ? 'smooth' : null;
  return { times: Math.max(...got.map((k) => k.times)), mood };
}
