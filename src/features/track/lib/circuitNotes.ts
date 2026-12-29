// A circuit's pace notes as the cards take them (the maths is lib/circuitNotesMaths), the rider's own
// best lap to play them to, and how the test went last.
import { useSyncExternalStore } from 'react';
import { noteText, type Pacenote } from '@/features/map/lib/pacenotes';
import { isDemoModeActive } from '@/lib/demoMode';
import type { LatLng, TrackDef, TrackSession } from '../types';
import { gateCentre } from './walker';
import { Centerline, isClosedLap } from './centerline';
import { loadCircuit } from './circuitLibrary';
import { readCircuit, type Circuit, type CircuitNote } from './circuitNotesMaths';

export type LapNote = Pacenote & Pick<CircuitNote, 'first'>;
export interface LearnTrack {
  key: string;
  name: string;
  circuit: Circuit;
  notes: LapNote[];
  /** False when nobody has said where the start line is, so the corners count from where the map's drawing begins. */
  started: boolean;
}

/** What a circuit is remembered by: the library's own number, so a saved copy of it is the same circuit. */
export const learnKey = (t: Pick<TrackDef, 'id' | 'osmId'>) => (t.osmId ? `osm:${t.osmId}` : `track:${t.id}`);
export const canLearn = (t: TrackDef) => isClosedLap(t.outline);

function from(loop: LatLng[], start: LatLng | undefined): LatLng[] {
  if (!start) return loop;
  const line = new Centerline(loop);
  return line.from(line.project(start).d);
}

const learn = (key: string, name: string, loop: LatLng[], start: LatLng | undefined): LearnTrack | null => {
  const circuit = readCircuit(from(loop, start));
  return circuit && { key, name, circuit, notes: circuit.notes.map((n) => ({ ...n, text: noteText(n.corners) })), started: !!start };
};

export const learnSaved = (t: TrackDef): LearnTrack | null => (canLearn(t) ? learn(learnKey(t), t.name, t.outline!, gateCentre(t.startFinish)) : null);
export async function learnCircuit(id: number): Promise<LearnTrack | null> {
  const c = await loadCircuit(id);
  return learn(`osm:${id}`, c.name, c.loop, c.start);
}

/** The rider's best lap here: its clock round the line, and the slowest they went through each note, m/s. */
export function ownLap(circuit: Circuit, sessions: TrackSession[], trackId: string): { t: number[]; seconds: number; slowest: (number | null)[] } | null {
  let best: { s: TrackSession; n: number; ms: number; startT: number } | null = null;
  for (const s of sessions) if (s.trackId === trackId) for (const l of s.laps) if (l.valid && (!best || l.ms < best.ms)) best = { s, n: l.n, ms: l.ms, startT: l.startT };
  if (!best) return null;
  const { s, n, ms, startT } = best;
  const fixes = s.samples.filter((x) => x.lap === n);
  const far = fixes[fixes.length - 1]?.d ?? 0;
  if (fixes.length < 20 || Math.abs(far - circuit.length) > circuit.length * 0.15) return null;
  // Distances ridden, laid over the circuit's own length.
  const at = [{ d: 0, t: 0 }, ...fixes.map((x) => ({ d: (x.d / far) * circuit.length, t: (x.t - startT) / 1000 })).filter((x) => x.d > 0 && x.t > 0 && x.t < ms / 1000 && x.d < circuit.length), { d: circuit.length, t: ms / 1000 }];
  const count = circuit.line.length;
  const t: number[] = [];
  let i = 0;
  for (let k = 0; k <= count; k++) {
    const d = (circuit.length * k) / count;
    while (i < at.length - 2 && at[i + 1].d < d) i++;
    const f = (d - at[i].d) / (at[i + 1].d - at[i].d || 1);
    // Always moving on, however the fixes wobble: the clock is read both ways.
    t.push(Math.max((t[k - 1] ?? -1e-3) + 1e-3, at[i].t + (at[i + 1].t - at[i].t) * Math.max(0, Math.min(1, f))));
  }
  const slowest = circuit.notes.map((c) => {
    const v = fixes.filter((x) => (x.d / far) * circuit.length >= c.along && (x.d / far) * circuit.length <= c.end).map((x) => x.v);
    return v.length ? v.reduce((a, b) => Math.min(a, b)) : null;
  });
  return { t, seconds: t[count], slowest };
}

// ── how the test went ───────────────────────────────────────────────────────

export interface Learnt {
  best: number;
  of: number;
}
const KEY = 'blacktop_circuits_learnt';
let learnt: Record<string, Learnt> | null = null;
const listeners = new Set<() => void>();
function read(): Record<string, Learnt> {
  if (!learnt) {
    try {
      learnt = JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {};
    } catch {
      learnt = {};
    }
  }
  return learnt!;
}
/** Keeps the best score (a circuit whose lines were moved, with another number of corners, starts again). */
export function saveLearnt(key: string, right: number, of: number) {
  const was = read()[key];
  if (was && was.of === of && was.best >= right) return;
  learnt = { ...read(), [key]: { best: right, of } };
  if (!isDemoModeActive()) {
    try {
      localStorage.setItem(KEY, JSON.stringify(learnt));
    } catch {
      // A full phone: remembered until the app closes.
    }
  }
  listeners.forEach((l) => l());
}
export function useLearnt(key: string | null): Learnt | null {
  const all = useSyncExternalStore((cb) => {
    listeners.add(cb);
    return () => listeners.delete(cb);
  }, read);
  return key ? all[key] ?? null : null;
}
