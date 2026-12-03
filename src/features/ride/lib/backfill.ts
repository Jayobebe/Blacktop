/**
 * Rides saved before the towns along a ride and its heights were worked out
 * (`places`, `elevation`) get them later, one at a time, while Stats is open:
 * newest first, a dozen a visit, never in demo mode or with the page hidden.
 * Heights read the free elevation tiles; towns go through the map's reverse
 * lookup by kilometre square, cached, so neighbouring rides share answers.
 * A ride that can't be filled (no track, offline, the sea) is tried once a launch.
 */
import { isDemoModeActive } from '@/lib/demoMode';
import { readRides } from './rideStore';
import { heightsForRide } from './rideHeights';
import { placesAlongRide, storedRide } from './rideNames';

const PER_VISIT = 12;
const tried = new Set<string>();
let running = false;

export async function backfillRides(stillWanted: () => boolean): Promise<void> {
  if (running || isDemoModeActive()) return;
  running = true;
  try {
    const todo = readRides()
      .filter((r) => r.endedAt && !r.passenger && !tried.has(r.id) && (!r.places?.length || !r.elevation))
      .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
      .slice(0, PER_VISIT)
      .map((r) => r.id);
    for (const id of todo) {
      if (!stillWanted() || document.hidden) return;
      tried.add(id);
      try {
        await heightsForRide(id);
        const ride = storedRide(id);
        if (ride && !ride.places?.length) await placesAlongRide(ride);
      } catch {
        /* next one */
      }
    }
  } finally {
    running = false;
  }
}
