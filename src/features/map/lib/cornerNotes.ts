// Corner memory on the pace notes: what the rider's phone remembers of the corners on the route
// (ride/lib/cornerMemory), said with the call ("Left 4. Rough last time.") and shown on the passenger's cards.
// A passenger's phone has no such rides of its own, so the rider's sends its passengers just these marks for the
// route ahead (pillion/lib/passengerRide): where a corner is, how many times it's been ridden, rough or smooth.
import { together, type Known, type Mood } from '@/features/ride/lib/cornerMemoryMaths';
import type { CornerMemory } from '@/features/ride/lib/cornerMemoryMaths';
import type { Pacenote } from './pacenotes';
import { tr } from '@/lib/i18n';

/** [lat, lng, 0 left / 1 right, times, 0 nothing / 1 rough / 2 smooth] */
export type CornerMark = [number, number, 0 | 1, number, 0 | 1 | 2];
export const MAX_MARKS = 400;

const MOODS: Mood[] = [null, 'rough', 'smooth'];

export function marksFor(notes: Pacenote[], memory: CornerMemory): CornerMark[] {
  const out: CornerMark[] = [];
  for (const n of notes)
    for (const c of n.corners) {
      if (c.junction) continue;
      const k = memory.known({ lat: c.at[1], lng: c.at[0], heading: c.heading, dir: c.dir });
      if (k) out.push([Math.round(c.at[1] * 1e5) / 1e5, Math.round(c.at[0] * 1e5) / 1e5, c.dir === 'left' ? 0 : 1, k.times, MOODS.indexOf(k.mood) as 0 | 1 | 2]);
    }
  return out;
}

/** The notes with what's remembered of their corners. */
export function withMarks(notes: Pacenote[], marks: CornerMark[]): Pacenote[] {
  if (!marks.length) return notes;
  return notes.map((n) => {
    const bends = n.corners.filter((c) => !c.junction);
    const known = together(
      bends.map((c): Known | null => {
        const kx = 111_320 * Math.cos((c.at[1] * Math.PI) / 180);
        const m = marks.find((x) => x[2] === (c.dir === 'left' ? 0 : 1) && Math.hypot((x[1] - c.at[0]) * kx, (x[0] - c.at[1]) * 111_320) < 25);
        return m ? { times: m[3], mood: MOODS[m[4]], usual: 0 } : null;
      }),
    );
    return known ? { ...n, known } : n;
  });
}

/** The call, with a word of warning where the rider's last few times round weren't tidy. */
export const spokenNote = (n: Pacenote) => (n.known?.mood === 'rough' ? tr("{0}. Rough last time.", [n.text]) : n.text);

/** Marks from another phone: only what fits the shape. */
export function cleanMarks(v: unknown): CornerMark[] {
  if (!Array.isArray(v)) return [];
  return v
    .slice(0, MAX_MARKS)
    .filter(
      (m): m is CornerMark =>
        Array.isArray(m) && m.length === 5 && m.every((x) => typeof x === 'number' && Number.isFinite(x)) && Math.abs(m[0]) <= 90 && Math.abs(m[1]) <= 180 && (m[2] === 0 || m[2] === 1) && m[3] >= 1 && m[3] < 10_000 && [0, 1, 2].includes(m[4]),
    );
}
