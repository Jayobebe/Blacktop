/**
 * Ride it again: a ride turned into a saved route. The router is asked for the way between the ride's ends, and
 * where it would go another way a point of the ride is put in for it to ride through, until it takes the roads
 * the rider took. Those points are the route's `shape`: ridden as "Twisty leg" stops, never stops of a trip.
 */
import type { RideSession } from '@/types/blacktop';
import type { SavedRouteEnd } from '@/features/map/lib/savedRoutes';
import { fetchRouteThroughStops } from '@/features/map/lib/routing';
import { tr } from '@/lib/i18n';
import { withRoadMatch } from './roadMatch';
import { withRoadGaps } from './roadGaps';
import { metres } from './convoyReplayMaths';
import { placeAt } from './rideNames';
import { misses, pointAt, trimLine, type Line } from './rideAgainMaths';

/** Left off each end when asked, so a route passed on doesn't lead to anyone's door. */
export const TRIM_M = 800;
/** A plan holds 25 stops (MAX_PLAN_STOPS), start and end among them. */
const MAX_SHAPE = 21;
const ROUNDS = 5;

export interface AgainRoute {
  from: SavedRouteEnd;
  to: SavedRouteEnd;
  distanceMeters: number;
  durationSeconds: number;
}

/** The route, 'short' when there's too little of a ride to make one, or null when the router couldn't be reached. */
export async function routeOfRide(ride: RideSession, opts: { trim: boolean }): Promise<AgainRoute | 'short' | null> {
  const clean = withRoadGaps(withRoadMatch(ride.gpsPoints ?? [], ride.roadMatch ?? null).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng)), ride.roadGaps ?? []);
  const line: Line = trimLine(clean, opts.trim ? TRIM_M : 0, metres);
  const total = line.length ? line[line.length - 1].m : 0;
  if (total < 1000) return 'short';
  const from = line[0];
  const to = line[line.length - 1];
  const first = Math.min(8, Math.max(1, Math.round(total / 8000)));
  let at = Array.from({ length: first }, (_, i) => (total * (i + 1)) / (first + 1));
  let best: { at: number[]; missed: number; distance: number; duration: number } | null = null;
  for (let round = 0; round < ROUNDS; round++) {
    const route = await fetchRouteThroughStops([from, ...at.map((m) => pointAt(line, m)), to], { quiet: true });
    if (!route) break;
    const off = misses(line, route.geometry.coordinates as [number, number][]);
    const missed = off.reduce((n, o) => n + o.to - o.from, 0);
    if (!best || missed < best.missed) best = { at, missed, distance: route.distanceMeters, duration: route.durationSeconds };
    const room = MAX_SHAPE - at.length;
    if (!off.length || room <= 0) break;
    const more = [...off].sort((a, b) => b.to - b.from - (a.to - a.from)).slice(0, Math.min(room, 6)).map((o) => (o.from + o.to) / 2);
    at = [...at, ...more].sort((a, b) => a - b);
  }
  if (!best) return null;
  const end = (p: { lat: number; lng: number; t: number }, name: string): SavedRouteEnd => ({ lat: p.lat, lng: p.lng, name: placeAt(ride.places ?? [], (p.t - clean[0].timestamp) / 1000) ?? name });
  return {
    from: end(from, tr("Start")),
    to: { ...end(to, tr("Finish")), shape: best.at.map((m) => pointAt(line, m)) },
    distanceMeters: best.distance,
    durationSeconds: best.duration,
  };
}
