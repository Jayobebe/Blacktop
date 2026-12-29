/**
 * Corner memory: the corners in the rides on this phone, read in the background the first time something asks
 * (pace notes while guiding, a ride's corner report) and kept only while the app is open. Nothing is stored for it
 * and nothing goes to the server: a ride deleted or burned takes its corners with it.
 */
import type { RideSession } from '@/types/blacktop';
import { isDemoModeActive } from '@/lib/demoMode';
import { readRides } from './rideStore';
import { analyseCorners, type Corner } from './cornerScoring';
import { CornerMemory, type Visit } from './cornerMemoryMaths';

const read = new Map<string, Visit[]>();
let building: Promise<CornerMemory> | null = null;
let built: { rides: RideSession[]; memory: CornerMemory } | null = null;

/** A junction turn, not a bend. */
const isJunction = (c: Corner) => c.radius < 16 && c.arc >= 60;

export function visitsOf(ride: RideSession): Visit[] {
  const start = ride.gpsPoints?.[0]?.timestamp ?? Date.parse(ride.startedAt);
  return analyseCorners(ride)
    .corners.filter((c) => !isJunction(c))
    .map((c) => ({ lat: c.lat, lng: c.lng, heading: c.heading, dir: c.direction, smooth: c.smooth, at: start + c.atSec * 1000 }));
}

/** Everything remembered; read a few rides at a time so nothing on screen waits for it. */
export function cornerMemory(): Promise<CornerMemory> {
  const rides = isDemoModeActive() ? [] : readRides();
  if (built?.rides === rides) return Promise.resolve(built.memory);
  building ??= (async () => {
    try {
      const memory = new CornerMemory();
      let t = performance.now();
      for (const ride of rides) {
        // The rider's own road riding: not a circuit's laps, nor a ride on someone else's.
        if (ride.track || ride.passenger || !ride.endedAt) continue;
        let v = read.get(ride.id);
        if (!v) {
          v = visitsOf(ride);
          read.set(ride.id, v);
          if (performance.now() - t > 8) {
            await new Promise((r) => setTimeout(r, 30));
            t = performance.now();
          }
        }
        v.forEach((x) => memory.add(x));
      }
      built = { rides, memory };
      return memory;
    } finally {
      building = null;
    }
  })();
  return building;
}

export interface Past {
  /** Times ridden before this ride. */
  times: number;
  /** Against the last few of them; null when it was much the same, or couldn't be told. */
  change: 'smoother' | 'rougher' | null;
}
const MUCH = 12;

/** Each corner of a ride against the rides before it, by its place in the report. */
export async function againstUsual(ride: RideSession, corners: Corner[]): Promise<Map<number, Past>> {
  const out = new Map<number, Past>();
  // Demo mode's rides never share a road: a few made-up ones, so the report shows what it does.
  if (isDemoModeActive()) {
    corners.forEach((c, i) => i % 3 !== 2 && !isJunction(c) && out.set(c.index, { times: 2 + ((i * 5) % 7), change: (['smoother', null, 'smoother', 'rougher'] as const)[i % 4] }));
    return out;
  }
  const memory = await cornerMemory();
  const began = ride.gpsPoints?.[0]?.timestamp ?? Date.parse(ride.startedAt);
  for (const c of corners) {
    if (isJunction(c)) continue;
    const k = memory.known({ lat: c.lat, lng: c.lng, heading: c.heading, dir: c.direction }, began);
    if (!k) continue;
    const by = k.usual == null || c.smooth == null ? 0 : c.smooth - k.usual;
    out.set(c.index, { times: k.times, change: by >= MUCH ? 'smoother' : by <= -MUCH ? 'rougher' : null });
  }
  return out;
}
