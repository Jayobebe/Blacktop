// The climb or steep descent coming up (lib/climbs): set by the Blacktop map while it guides
// (it stays mounted, hidden, during a ride), shown in the map's top slot, at the top of the
// ride screen with the map closed (ClimbAlertHost) and in the mini map's pill. Imports nothing
// heavy, so the eager ride screen can read it.
import { useSyncExternalStore } from 'react';
import { getExperience } from '@/features/experience/lib/profile';

export interface ClimbWarning {
  /** Which climb (its start along the route), so each is announced once. */
  id: number;
  kind: 'climb' | 'descent';
  /** Metres long. */
  length: number;
  /** Percent: a climb's average, a descent's steepest. */
  grade: number;
  /** Metres until it. */
  distance: number;
}

let current: ClimbWarning | null = null;
const listeners = new Set<() => void>();

export function setClimbWarning(next: ClimbWarning | null) {
  if (next === current || (next && current && next.id === current.id && next.distance === current.distance)) return;
  current = next;
  listeners.forEach((l) => l());
}

export function useClimbWarning(): ClimbWarning | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
    () => current,
  );
}

/**
 * What the rider is warned about (Settings → Navigation → Climbs, `climbWarnings`): null until
 * touched means on, except for a car. Steep descents for anything on two wheels; climbs only
 * for riders who pedal or ride on a battery (an e-scooter), where a hill is the ride.
 */
export function climbWarningsOn(pref: boolean | null | undefined): boolean {
  return pref ?? getExperience().vehicles[0] !== 'car';
}

export function warnsClimbs(): boolean {
  const v = getExperience().vehicles[0];
  return v === 'bicycle' || v === 'ebike' || v === 'escooter';
}
