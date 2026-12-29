/**
 * How many corners a ride took each way, for what a tyre has been through (garage/lib/partStory). Counted from
 * its track, bends only (a turn at a junction isn't one); a ride burned off the phone has its count on its
 * logbook line (lib/tripBurner), taken as it went.
 */
import type { RideSession } from '@/types/blacktop';
import { analyseCorners } from './cornerScoring';

export interface CornerCount {
  left: number;
  right: number;
}
const known = new Map<string, CornerCount | null>();

/** Null for a ride with no track to count from. */
export function cornersOf(ride: Pick<RideSession, 'id' | 'gpsPoints' | 'distance' | 'startedAt'>): CornerCount | null {
  const had = known.get(ride.id);
  if (had !== undefined) return had;
  let count: CornerCount | null = null;
  if ((ride.gpsPoints?.length ?? 0) >= 6) {
    // A fix a second: Track Day's come up to ten times as often, each turning too little to read as a bend.
    let last = -Infinity;
    const gpsPoints = ride.gpsPoints.filter((p) => p.timestamp - last >= 900 && ((last = p.timestamp), true));
    const bends = analyseCorners({ ...ride, gpsPoints }).corners.filter((c) => !(c.radius < 16 && c.arc >= 60));
    const left = bends.filter((c) => c.direction === 'left').length;
    count = { left, right: bends.length - left };
  }
  known.set(ride.id, count);
  return count;
}

/** The same for a whole list, a few at a time so nothing on screen waits for it. */
export async function countCorners(rides: RideSession[]): Promise<void> {
  let t = performance.now();
  for (const r of rides) {
    if (known.has(r.id)) continue;
    cornersOf(r);
    if (performance.now() - t > 12) {
      await new Promise((go) => setTimeout(go, 0));
      t = performance.now();
    }
  }
}
