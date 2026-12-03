/**
 * Climbs: the hills along a route or a ride, from a height profile (heights
 * every `step` metres, read from the elevation tiles by `lib/elevation.ts`).
 * Imports nothing, so `npm run climbs:check` can play made-up profiles through it.
 *
 * The tiles are ground heights about 30 m apart, not the road: a bridge reads
 * as the valley under it and a tunnel as the hill over it. `cleanProfile` takes
 * those out (a drop or rise steeper than any road that comes back to the level
 * it left within 1.5 km is bridged over) and smooths what's left over about
 * 200 m, so a climb is what the road does, not the ground's noise.
 */

export interface Profile {
  /** Metres between heights. */
  step: number;
  /** Heights above the sea, metres, from the start. */
  ele: number[];
}

export interface Climb {
  kind: 'climb' | 'descent';
  /** Metres along from the start where it begins and ends. */
  start: number;
  end: number;
  length: number;
  /** Metres climbed (a descent: dropped). */
  gain: number;
  /** Average and steepest (over 100 m or more) grade, percent, always positive. */
  avg: number;
  max: number;
  /** Height at the top (a descent: where it starts). */
  top: number;
}

export interface ProfileSummary {
  gain: number;
  loss: number;
  max: number;
  min: number;
}

/** Steeper than this between two heights is the tiles, not a road. */
const ARTEFACT = 0.3;
/** How far a bridge or tunnel is looked across. */
const SPAN_M = 1500;

/** Bridges, tunnels and no-data taken out, then smoothed over about 200 m. */
export function cleanProfile(p: Profile): Profile {
  const n = p.ele.length;
  if (n < 3 || !(p.step > 0)) return { step: p.step, ele: [...p.ele] };
  const e = p.ele.map((v) => (Number.isFinite(v) && v > -500 ? v : NaN));
  // No-data (the sea's) filled from either side.
  fillGaps(e);
  if (e.some((v) => !Number.isFinite(v))) return { step: p.step, ele: [] };
  // A jump steeper than a road: look for where the line comes back to the level it left.
  const span = Math.max(2, Math.round(SPAN_M / p.step));
  for (let i = 1; i < n; i++) {
    const jump = e[i] - e[i - 1];
    if (Math.abs(jump) / p.step <= ARTEFACT || Math.abs(jump) < 8) continue;
    const base = e[i - 1];
    let back = -1;
    for (let j = i + 1; j < Math.min(n, i + span); j++) {
      // Back near the level it left, allowing a road's own slope across the gap.
      if (Math.abs(e[j] - base) <= 10 + 0.08 * (j - i + 1) * p.step) {
        back = j;
        break;
      }
    }
    if (back < 0) {
      // A single step that never comes back: a cliff edge in the tiles. Spread it over its neighbours.
      e[i] = e[i - 1] + Math.sign(jump) * ARTEFACT * p.step;
      continue;
    }
    for (let k = i; k < back; k++) e[k] = base + ((e[back] - base) * (k - i + 1)) / (back - i + 1);
    i = back;
  }
  // Smoothed: a moving average about 200 m wide.
  const half = Math.max(1, Math.round(100 / p.step));
  const out: number[] = new Array(n);
  let sum = 0;
  let lo = 0;
  let hi = -1;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - half);
    const b = Math.min(n - 1, i + half);
    while (hi < b) sum += e[++hi];
    while (lo < a) sum -= e[lo++];
    out[i] = sum / (hi - lo + 1);
  }
  return { step: p.step, ele: out };
}

function fillGaps(e: number[]) {
  const n = e.length;
  let i = 0;
  while (i < n) {
    if (Number.isFinite(e[i])) {
      i++;
      continue;
    }
    let j = i;
    while (j < n && !Number.isFinite(e[j])) j++;
    const left = i > 0 ? e[i - 1] : NaN;
    const right = j < n ? e[j] : NaN;
    for (let k = i; k < j; k++) {
      if (Number.isFinite(left) && Number.isFinite(right)) e[k] = left + ((right - left) * (k - i + 1)) / (j - i + 1);
      else e[k] = Number.isFinite(left) ? left : right;
    }
    i = j;
  }
}

/** Gain, loss, highest and lowest of a (clean) profile. Climbing under 2 m at a time counts as noise. */
export function summarise(p: Profile): ProfileSummary | null {
  if (!p.ele.length) return null;
  let gain = 0;
  let loss = 0;
  let max = -Infinity;
  let min = Infinity;
  let ref = p.ele[0];
  for (const v of p.ele) {
    max = Math.max(max, v);
    min = Math.min(min, v);
    const d = v - ref;
    if (d >= 2) {
      gain += d;
      ref = v;
    } else if (d <= -2) {
      loss -= d;
      ref = v;
    }
  }
  return { gain: Math.round(gain), loss: Math.round(loss), max: Math.round(max), min: Math.round(min) };
}

/** The rules a stretch has to meet to be named. */
export const CLIMB_RULES = {
  climb: { minLength: 500, minAvg: 4, minGain: 30 },
  descent: { minLength: 300, minAvg: 7, minMax: 10, minGain: 25 },
  /** A climb carries on over a dip of this much (or a quarter of what it has climbed). */
  dip: 10,
};

/**
 * The climbs and steep descents in a profile (cleaned first), in order along it.
 * A climb: 500 m or more at 4 % or more on average, 30 m or more of height.
 * A steep descent: 300 m or more averaging 7 % or with a stretch of 10 %, 25 m or more down.
 */
export function findClimbs(raw: Profile, clean = true): Climb[] {
  const p = clean ? cleanProfile(raw) : raw;
  const n = p.ele.length;
  if (n < 3) return [];
  const out: Climb[] = [];
  for (const kind of ['climb', 'descent'] as const) {
    const sign = kind === 'climb' ? 1 : -1;
    const v = p.ele.map((x) => x * sign);
    const emit = (s: number, t: number) => {
      // Trim the flat ends: a climb starts where it starts climbing.
      // (Judged over 200 m, so the tiles' noise on the flat before it doesn't count as climbing.)
      const w2 = Math.max(1, Math.ceil(200 / p.step));
      const flat = (a: number, b: number) => v[b] - v[a] < 0.02 * (b - a) * p.step;
      while (s < t && flat(s, Math.min(t, s + w2))) s++;
      while (t > s && flat(Math.max(s, t - w2), t)) t--;
      if (t <= s) return;
      const length = (t - s) * p.step;
      const gain = v[t] - v[s];
      const avg = (gain / length) * 100;
      const w = Math.max(1, Math.ceil(100 / p.step));
      let max = avg;
      for (let i = s; i + w <= t; i++) max = Math.max(max, ((v[i + w] - v[i]) / (w * p.step)) * 100);
      const ok =
        kind === 'climb'
          ? length >= CLIMB_RULES.climb.minLength && avg >= CLIMB_RULES.climb.minAvg && gain >= CLIMB_RULES.climb.minGain
          : length >= CLIMB_RULES.descent.minLength && gain >= CLIMB_RULES.descent.minGain && (avg >= CLIMB_RULES.descent.minAvg || max >= CLIMB_RULES.descent.minMax);
      if (!ok) return;
      out.push({
        kind,
        start: s * p.step,
        end: t * p.step,
        length,
        gain: Math.round(gain),
        avg: Math.round(avg * 10) / 10,
        max: Math.round(max * 10) / 10,
        top: Math.round(kind === 'climb' ? p.ele[t] : p.ele[s]),
      });
    };
    let s = 0;
    let t = 0;
    for (let i = 1; i < n; i++) {
      if (v[i] > v[t]) t = i;
      const rise = v[t] - v[s];
      if (t > s && v[t] - v[i] > Math.max(CLIMB_RULES.dip, rise * 0.25)) {
        emit(s, t);
        s = i;
        t = i;
        continue;
      }
      if (v[i] < v[s]) {
        s = i;
        t = i;
      }
    }
    if (t > s) emit(s, t);
  }
  return out.sort((a, b) => a.start - b.start);
}

/** The grade (percent, signed) at a distance along a clean profile, over 100 m. */
export function gradeAt(p: Profile, along: number): number {
  const n = p.ele.length;
  if (n < 2) return 0;
  const w = Math.max(1, Math.ceil(50 / p.step));
  const i = Math.min(n - 1, Math.max(0, Math.round(along / p.step)));
  const a = Math.max(0, i - w);
  const b = Math.min(n - 1, i + w);
  return b > a ? ((p.ele[b] - p.ele[a]) / ((b - a) * p.step)) * 100 : 0;
}

/** A profile's part between two distances along it. */
export function sliceProfile(p: Profile, from: number, to: number): Profile {
  const a = Math.max(0, Math.floor(from / p.step));
  const b = Math.min(p.ele.length - 1, Math.ceil(to / p.step));
  return { step: p.step, ele: p.ele.slice(a, b + 1) };
}

/** At most `n` heights, evenly picked (the highest in each bucket kept, so peaks survive). */
export function thinProfile(p: Profile, n: number): Profile {
  const len = p.ele.length;
  if (len <= n || n < 2) return p;
  const ele: number[] = [];
  for (let k = 0; k < n; k++) {
    const a = Math.floor((k * len) / n);
    const b = Math.max(a + 1, Math.floor(((k + 1) * len) / n));
    let m = -Infinity;
    for (let i = a; i < b; i++) m = Math.max(m, p.ele[i]);
    ele.push(m);
  }
  return { step: (p.step * (len - 1)) / (n - 1), ele };
}

/** How steep, as a colour: green under 3 %, then yellow, amber, red, and deep red past 12 %. */
export function gradeColour(grade: number): string {
  const g = Math.abs(grade);
  if (g < 3) return '#22c55e';
  if (g < 6) return '#eab308';
  if (g < 9) return '#f97316';
  if (g < 12) return '#ef4444';
  return '#b91c1c';
}
