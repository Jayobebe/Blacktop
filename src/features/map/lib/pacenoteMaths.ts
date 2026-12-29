// The maths behind rally pace notes (lib/pacenotes words them): the corners on a planned route,
// bends in the road's shape and turns at junctions, each with a severity from 1 (tightest) to 6
// (nearly flat), and the corners close enough together to be one call. Imports nothing, so
// `npm run pacenotes:check` runs it in Node.
import type { NavRoute } from './navigation';

export type Severity = number | 'hairpin';
export type Dir = 'left' | 'right';

export interface Corner {
  /** Metres from the route start to the corner's entry and exit. */
  along: number;
  end: number;
  dir: Dir;
  sev: Severity;
  /** Its middle, [lng, lat], and the way the road runs going in: what corner memory knows it by. */
  at: [number, number];
  heading: number;
  /** It closes up on the way round, to this. */
  tightens?: number;
  /** A turn at a junction (from the route's manoeuvres), not a bend in the road. */
  junction: boolean;
  /** Keep left / right at a fork, where there's barely a turn. */
  keep?: boolean;
  /** A roundabout, by its exit. */
  roundabout?: number | null;
}

const STEP_M = 10;
/** Corners closer than this are one call: "… into …". */
export const JOIN_M = 90;
/** At most this many corners in one call. */
const CHAIN_MAX = 3;
/** A bend this close to a junction turn is that turn. */
const JUNCTION_M = 45;
/** How much road either side of a note its drawing shows. */
const SHAPE_PAD_M = 60;

const toRad = (d: number) => (d * Math.PI) / 180;

function bearing(a: [number, number], b: [number, number]): number {
  const y = Math.sin(toRad(b[0] - a[0])) * Math.cos(toRad(b[1]));
  const x = Math.cos(toRad(a[1])) * Math.sin(toRad(b[1])) - Math.sin(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.cos(toRad(b[0] - a[0]));
  return (Math.atan2(y, x) * 180) / Math.PI;
}
const delta = (a: number, b: number) => ((b - a + 540) % 360) - 180;

/** Point on the line at `d` metres along. */
function pointAt(nav: NavRoute, d: number, hint: { i: number }): [number, number] {
  const { coords, cum } = nav;
  const dd = Math.max(0, Math.min(nav.length, d));
  if (cum[hint.i] > dd) hint.i = 0;
  while (hint.i < cum.length - 2 && cum[hint.i + 1] < dd) hint.i++;
  const i = hint.i;
  const seg = cum[i + 1] - cum[i] || 1;
  const t = Math.min(1, Math.max(0, (dd - cum[i]) / seg));
  return [coords[i][0] + (coords[i + 1][0] - coords[i][0]) * t, coords[i][1] + (coords[i + 1][1] - coords[i][1]) * t];
}

function severity(radius: number, arc: number): Severity | null {
  if (arc >= 135 && radius < 25) return 'hairpin';
  if (radius < 25) return 1;
  if (radius < 45) return 2;
  if (radius < 75) return 3;
  if (radius < 115) return 4;
  if (radius < 170) return 5;
  if (radius < 260) return 6;
  return null;
}

/** A junction turn by how far it turns: a square turn is a 2, as in rally notes. */
function junctionSeverity(angle: number): Severity {
  const a = Math.abs(angle);
  if (a >= 150) return 'hairpin';
  if (a >= 110) return 1;
  if (a >= 75) return 2;
  if (a >= 55) return 3;
  if (a >= 40) return 4;
  if (a >= 28) return 5;
  return 6;
}

type Bare = Omit<Corner, 'at' | 'heading'>;

/** The bends in the road's own shape. */
function shapeBends(nav: NavRoute): Bare[] {
  const hint = { i: 0 };
  const pts: [number, number][] = [];
  for (let d = 0; d <= nav.length; d += STEP_M) pts.push(pointAt(nav, d, hint));
  const brg: number[] = [];
  for (let i = 1; i < pts.length; i++) brg.push(bearing(pts[i - 1], pts[i]));
  const turn: number[] = [];
  for (let i = 1; i < brg.length; i++) turn.push(delta(brg[i - 1], brg[i]));

  const bends: Bare[] = [];
  let i = 0;
  while (i < turn.length) {
    // A 6 (260 m radius) turns about 2.2 degrees every 10 m: anything less is straight.
    if (Math.abs(turn[i]) < 2) {
      i++;
      continue;
    }
    const sign = Math.sign(turn[i]);
    let arc = 0;
    let j = i;
    let quiet = 0;
    while (j < turn.length) {
      const t = turn[j];
      if (Math.sign(t) === -sign && Math.abs(t) > 2) break;
      if (Math.abs(t) < 1) {
        if (++quiet > 3) break;
      } else quiet = 0;
      if (Math.sign(t) === sign) arc += Math.abs(t);
      j++;
    }
    const end = j - quiet;
    const len = Math.max(STEP_M, (end - i) * STEP_M);
    if (arc >= 25) {
      const sev = severity(len / toRad(arc), arc);
      if (sev != null) {
        const bend: Bare = { along: i * STEP_M, end: end * STEP_M, dir: sign > 0 ? 'right' : 'left', sev, junction: false };
        const tighter = closesTo(turn.slice(i, end), sev);
        if (tighter != null) bend.tightens = tighter;
        bends.push(bend);
      }
    }
    i = Math.max(j, i + 1);
  }
  return bends;
}

/** The number a bend closes up to in its second half, when that's two numbers or more tighter than it opens. */
function closesTo(turns: number[], sev: Severity): number | null {
  const half = turns.length >> 1;
  if (half < 3 || sev === 'hairpin') return null;
  const number = (part: number[]) => {
    const arc = part.reduce((a, t) => a + Math.abs(t), 0);
    const s = severity((part.length * STEP_M) / toRad(Math.max(1, arc)), 0);
    return s == null ? 7 : (s as number);
  };
  const [opens, closes] = [number(turns.slice(0, half)), number(turns.slice(-half))];
  return opens - closes >= 2 && closes < (sev as number) ? closes : null;
}

const TURN_TYPES = new Set(['turn', 'end of road', 'fork', 'on ramp', 'off ramp', 'merge', 'continue', 'new name']);

/** The turns at junctions, from the route's manoeuvres, measured on the line itself. */
function junctionTurns(nav: NavRoute): Bare[] {
  const out: Bare[] = [];
  const hint = { i: 0 };
  for (const m of nav.maneuvers) {
    if (m.type === 'depart' || m.type === 'arrive') continue;
    if (m.type === 'roundabout' || m.type === 'rotary' || m.type === 'roundabout turn' || m.type === 'exit roundabout' || m.type === 'exit rotary') {
      if (m.type.startsWith('exit')) continue;
      out.push({ along: m.along, end: m.along + 20, dir: m.modifier?.includes('left') ? 'left' : 'right', sev: 3, junction: true, roundabout: m.exit ?? null });
      continue;
    }
    if (!TURN_TYPES.has(m.type)) continue;
    const before = pointAt(nav, m.along - 25, hint);
    const at = pointAt(nav, m.along, hint);
    const after = pointAt(nav, m.along + 25, hint);
    const angle = delta(bearing(before, at), bearing(at, after));
    const dir: Dir = angle < 0 ? 'left' : 'right';
    const slight = Math.abs(angle) < 20;
    // A straight-on manoeuvre (a road renamed) is no corner.
    if (slight && (m.type === 'continue' || m.type === 'new name' || m.type === 'merge')) continue;
    if (slight && !(m.type === 'fork' || m.type.endsWith('ramp'))) continue;
    out.push({ along: m.along - 10, end: m.along + 15, dir, sev: junctionSeverity(angle), junction: true, keep: slight || undefined });
  }
  return out;
}

/** Every corner on the route in order: junction turns, and the road's bends away from them. */
export function buildCorners(nav: NavRoute | null): Corner[] {
  if (!nav || nav.coords.length < 3 || nav.length < STEP_M * 4) return [];
  const turns = junctionTurns(nav);
  const bends = shapeBends(nav).filter((b) => !turns.some((t) => b.end > t.along - JUNCTION_M && b.along < t.end + JUNCTION_M));
  return [...turns, ...bends]
    .sort((a, b) => a.along - b.along)
    .map((c) => {
      const hint = { i: 0 };
      return { ...c, heading: bearing(pointAt(nav, c.along - 15, hint), pointAt(nav, c.along + 5, hint)), at: pointAt(nav, (c.along + c.end) / 2, hint) };
    });
}

function shapeOf(nav: NavRoute, from: number, to: number) {
  const hint = { i: 0 };
  const a = Math.max(0, from - SHAPE_PAD_M);
  const b = Math.min(nav.length, to + SHAPE_PAD_M);
  const n = 40;
  const shape: [number, number][] = [];
  for (let k = 0; k <= n; k++) shape.push(pointAt(nav, a + ((b - a) * k) / n, hint));
  return { shape, shapeFrom: a, shapeTo: b };
}

/** A call: corners that come close one after another, "… into …", with the road drawn round them. */
export interface CornerChain {
  along: number;
  end: number;
  corners: Corner[];
  /** The road from a little before to a little after, [lng, lat], evenly spaced, for drawing. */
  shape: [number, number][];
  /** Metres along the route of the drawing's first and last points. */
  shapeFrom: number;
  shapeTo: number;
}

export function chainCorners(nav: NavRoute | null): CornerChain[] {
  const corners = buildCorners(nav);
  if (!nav) return [];
  const out: CornerChain[] = [];
  for (let k = 0; k < corners.length; ) {
    const chain = [corners[k]];
    while (chain.length < CHAIN_MAX && k + chain.length < corners.length) {
      const next = corners[k + chain.length];
      if (next.along - chain[chain.length - 1].end >= JOIN_M) break;
      chain.push(next);
    }
    const along = chain[0].along;
    const end = chain[chain.length - 1].end;
    out.push({ along, end, corners: chain, ...shapeOf(nav, along, end) });
    k += chain.length;
  }
  return out;
}

/**
 * How far ahead a call is made: about 12 seconds at the speed, at least 150 m, at most 600 m.
 * Rally crews call well before the corner; at 5 s the call landed in it.
 */
export function callLead(speedMps: number): number {
  return Math.min(600, Math.max(150, speedMps * 12));
}
