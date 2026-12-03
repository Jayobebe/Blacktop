/**
 * Ghost Lap's bests: the fastest lap on each circuit, kept on the phone with
 * its ghost (where the lap was every tenth of a second), and what was picked
 * last. Demo mode keeps nothing: its laps live in memory until it's turned off.
 */
import { isDemoModeActive } from '@/lib/demoMode';

const KEY = 'blacktop_ghost_lap';

export interface Best {
  ms: number;
  /** The SwitchBack card it was set with. */
  card: string;
  at: number;
  /** Every tenth of a second: [lap metres, across the road], packed to whole decimetres / hundredths. */
  ghost: number[];
}

interface Stored {
  bests: Record<string, Best>;
  last?: { track?: number; card?: string; controls?: 'tilt' | 'thumbs' };
}

let memory: Stored | null = null;

function read(): Stored {
  if (isDemoModeActive()) return (memory ??= { bests: {} });
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (v && typeof v === 'object' && v.bests && typeof v.bests === 'object') return v as Stored;
  } catch {
    /* fresh */
  }
  return { bests: {} };
}

function write(s: Stored) {
  if (isDemoModeActive()) {
    memory = s;
    return;
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* a full phone: this lap isn't kept */
  }
}

export const bestFor = (track: number): Best | null => read().bests[String(track)] ?? null;
export const lastPicks = () => read().last ?? {};
export function setLastPicks(p: Stored['last']) {
  const s = read();
  write({ ...s, last: { ...s.last, ...p } });
}

/** Keeps a lap if it beats the best there; true when it did. */
export function offerLap(track: number, ms: number, card: string, samples: Array<[number, number]>): boolean {
  const s = read();
  const was = s.bests[String(track)];
  if (was && was.ms <= ms) return false;
  const ghost: number[] = [];
  for (const [z, x] of samples) ghost.push(Math.round(z * 10), Math.round(x * 100));
  write({ ...s, bests: { ...s.bests, [String(track)]: { ms: Math.round(ms), card, at: Date.now(), ghost } } });
  return true;
}

/** A best's ghost as [lap metres, across] every 0.1 s. */
export function ghostSamples(b: Best): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let i = 0; i + 1 < b.ghost.length; i += 2) out.push([b.ghost[i] / 10, b.ghost[i + 1] / 100]);
  return out;
}

/** Where the ghost was `ms` into its lap. */
export function ghostAt(samples: Array<[number, number]>, ms: number): { z: number; x: number } | null {
  if (samples.length < 2) return null;
  const f = ms / 100;
  const i = Math.floor(f);
  if (i >= samples.length - 1) return { z: samples[samples.length - 1][0], x: samples[samples.length - 1][1] };
  const k = f - i;
  return { z: samples[i][0] + (samples[i + 1][0] - samples[i][0]) * k, x: samples[i][1] + (samples[i + 1][1] - samples[i][1]) * k };
}

/** When the ghost reached `z` metres into its lap (ms), for the gap. */
export function ghostTimeAt(samples: Array<[number, number]>, z: number): number | null {
  if (samples.length < 2 || z > samples[samples.length - 1][0]) return null;
  let lo = 0;
  let hi = samples.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (samples[mid][0] < z) lo = mid;
    else hi = mid;
  }
  const a = samples[lo][0];
  const b = samples[hi][0];
  return (lo + (b > a ? (z - a) / (b - a) : 0)) * 100;
}
