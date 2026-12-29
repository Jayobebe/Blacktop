// Rally pace notes from the planned route (the maths is lib/pacenoteMaths): every bend in the
// road's shape and every turn at a junction, called as left or right 1 (tightest) to 6 (nearly
// flat), hairpins named, and corners that come one after another joined ("Left 6 into right 3").
// With the rally voice these are the only directions (no road names, no "turn left onto …"); a
// roundabout is called by its exit. Each note keeps its corners and the road round them, which
// the passenger's cards draw. Worked out once per route.
import type { NavRoute } from './navigation';
import { chainCorners, type Corner, type CornerChain } from './pacenoteMaths';
import { tr } from '@/lib/i18n';

export { callLead, type Corner } from './pacenoteMaths';

export interface Pacenote extends CornerChain {
  text: string;
  /** What the rider's phone remembers of it (lib/cornerNotes). */
  known?: { times: number; mood: 'rough' | 'smooth' | null };
}

export function cornerLabel(c: Corner, lower = false): string {
  let s: string;
  if (c.roundabout !== undefined) s = c.roundabout ? tr("Roundabout, exit {0}", [c.roundabout]) : tr("Roundabout");
  else if (c.keep) s = c.dir === 'left' ? tr("Keep left") : tr("Keep right");
  else if (c.sev === 'hairpin') s = c.dir === 'left' ? tr("Hairpin left") : tr("Hairpin right");
  else if (c.tightens) s = c.dir === 'left' ? tr("Left {0} tightens {1}", [c.sev, c.tightens]) : tr("Right {0} tightens {1}", [c.sev, c.tightens]);
  else s = c.dir === 'left' ? tr("Left {0}", [c.sev]) : tr("Right {0}", [c.sev]);
  return lower ? s.charAt(0).toLowerCase() + s.slice(1) : s;
}

export function noteText(corners: Corner[]): string {
  if (corners.length === 1) return cornerLabel(corners[0]);
  if (corners.length === 2) return tr("{0} into {1}", [cornerLabel(corners[0]), cornerLabel(corners[1], true)]);
  return tr("{0} into {1} into {2}", [cornerLabel(corners[0]), cornerLabel(corners[1], true), cornerLabel(corners[2], true)]);
}

export function buildPacenotes(nav: NavRoute | null): Pacenote[] {
  return chainCorners(nav).map((c) => ({ ...c, text: noteText(c.corners) }));
}
