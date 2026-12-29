import { useEffect, useMemo, useState } from 'react';
import type { RideSession } from '@/types/blacktop';
import { useRideHistory } from '@/features/ride/hooks/useRideHistory';
import { cornersOf, countCorners } from '@/features/ride/lib/rideCorners';
import { readRides } from '@/features/ride/lib/rideStore';
import { readBurnedLog } from '@/features/ride/lib/tripBurner';
import { DEMO_RIDES, isDemoModeActive } from '@/lib/demoMode';
import type { StoryRide } from '../lib/partStory';

/** Demo mode's rides have no tracks: made-up corners, the same each time, and one day at Brands Hatch. */
const demoRide = (r: RideSession, i: number): StoryRide => ({
  at: Date.parse(r.startedAt),
  distance: r.distance,
  corners: { left: Math.round(r.distance * (0.9 + (i % 4) * 0.12)), right: Math.round(r.distance * (0.75 + (i % 3) * 0.1)) },
  track: i === 12 ? { trackName: 'Brands Hatch Indy', laps: 34 } : null,
});

const onBike = (rides: RideSession[], bikeId: string) => rides.filter((r) => r.bikeId === bikeId && r.endedAt && !r.passenger);

/** A vehicle's rides as its parts' stories need them, the burned ones too. `count` false leaves the corners uncounted, where only distance matters. */
function storyRides(bikeId: string, rides: RideSession[], count: boolean): StoryRide[] {
  if (isDemoModeActive()) return onBike(DEMO_RIDES, bikeId).map(demoRide);
  const live = onBike(rides, bikeId);
  const have = new Set(live.map((r) => r.id));
  return [
    ...live.map((r) => ({ at: Date.parse(r.startedAt), distance: r.distance, corners: count ? cornersOf(r) : null, track: r.track ? { trackName: r.track.trackName, laps: r.track.laps } : null })),
    ...(readBurnedLog()[bikeId] ?? []).filter((r) => !have.has(r.id)).map((r) => ({ at: Date.parse(r.startedAt), distance: r.distance, corners: r.corners ?? null, track: r.track ?? null })),
  ];
}

/** For a moment that waits anyway (a hand-over, publishing a sale pack). */
export async function readStoryRides(bikeId: string): Promise<StoryRide[]> {
  const rides = isDemoModeActive() ? [] : readRides();
  await countCorners(onBike(rides, bikeId));
  return storyRides(bikeId, rides, true);
}

/** On screen: distances at once, the corners as soon as they're counted (only when `count`). */
export function useStoryRides(bikeId: string, count: boolean): { rides: StoryRide[]; counting: boolean } {
  const { rides } = useRideHistory();
  const [counted, setCounted] = useState<RideSession[] | null>(null);
  useEffect(() => {
    if (!count || counted === rides) return;
    let live = true;
    void countCorners(isDemoModeActive() ? [] : onBike(rides, bikeId)).then(() => live && setCounted(rides));
    return () => {
      live = false;
    };
  }, [rides, bikeId, count, counted]);
  const ready = count && counted === rides;
  return { rides: useMemo(() => storyRides(bikeId, rides, ready), [bikeId, rides, ready]), counting: count && !ready };
}
