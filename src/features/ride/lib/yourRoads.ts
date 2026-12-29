/**
 * Your roads: every road in the rides on this phone, each drawn once, and the bendy ones near by not ridden yet.
 * Worked out when the page opens and kept only while the app is: nothing is stored for it and no ride leaves the
 * phone (new roads come from the map's own tiles for the area, as any map view fetches them).
 */
import type { RideSession } from '@/types/blacktop';
import { DEMO_RIDES, isDemoModeActive } from '@/lib/demoMode';
import { roadsIn } from '@/features/map/lib/planHints';
import { inTown } from '@/features/map/lib/towns';
import type { Box } from '@/features/map/lib/bendyRoads';
import { readRides } from './rideStore';
import { withRoadMatch } from './roadMatch';
import { withRoadGaps } from './roadGaps';
import { RoadMap, STEP_M, best, joinUp, metres, riddenShare, scored, steps, type Best, type LngLat } from './yourRoadsMaths';

export interface YourRoads {
  map: RoadMap;
  /** Pieces to draw. */
  pieces: Array<{ line: LngLat[]; score: number; times: number }>;
  best: Best[];
  metres: number;
  /** Metres the latest ride added. */
  latest: number;
}
export interface NewRoad {
  line: LngLat[];
  score: number;
  metres: number;
}

/** A new road has to be worth going to: 1.8 km of it at least. */
const LEAST_NEW = 72;
/** Roads a list shows. */
const MOST = 10;

let built: { rides: RideSession[]; roads: YourRoads } | null = null;
let building: Promise<YourRoads> | null = null;

/** The first `most` that aren't in a town. */
async function outOfTown<T extends { line: LngLat[] }>(roads: T[], most: number): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < roads.length && out.length < most; i += most) {
    const some = roads.slice(i, i + most);
    const town = await Promise.all(some.map((r) => inTown(r.line)));
    out.push(...some.filter((_, k) => !town[k]));
  }
  return out.slice(0, most);
}

const summed = async (map: RoadMap, latest: number): Promise<YourRoads> => ({
  map,
  pieces: map.roads().flatMap(scored),
  best: await outOfTown(best(map.whole(), 40), MOST),
  metres: map.length,
  latest,
});

/** Read a few rides at a time, so the page stays alive. */
export function yourRoads(): Promise<YourRoads> {
  const rides = readRides();
  if (built?.rides === rides) return Promise.resolve(built.roads);
  building ??= (async () => {
    try {
      const map = new RoadMap();
      let latest = 0;
      let t = performance.now();
      const mine = rides.filter((r) => !r.track && !r.passenger && r.endedAt).sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
      for (const ride of mine) {
        const pts = withRoadGaps(withRoadMatch(ride.gpsPoints ?? [], ride.roadMatch), ride.roadGaps ?? []);
        latest = map.add(pts.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng)).map((p): LngLat => [p.lng, p.lat]), { id: ride.id, at: Date.parse(ride.startedAt) });
        if (performance.now() - t > 12) {
          await new Promise((r) => setTimeout(r, 0));
          t = performance.now();
        }
      }
      built = { rides, roads: await summed(map, latest) };
      return built.roads;
    } finally {
      building = null;
    }
  })();
  return building;
}

export const boxRound = (at: { lat: number; lng: number }, km: number): Box => {
  const k = Math.max(0.2, Math.cos((at.lat * Math.PI) / 180));
  return { west: at.lng - km / 111 / k, east: at.lng + km / 111 / k, south: at.lat - km / 111, north: at.lat + km / 111 };
};

type Found = Array<{ line: LngLat[]; weight: number; score: number }>;

/** The box's good roads, about 3 km at a time, best first; null when the map's tiles couldn't be had. */
async function goodRoads(box: Box): Promise<Found | null> {
  const got = await roadsIn(box);
  if (!got) return null;
  const out: Found = [];
  for (const { line, weight } of joinUp(got.lines)) {
    if (weight < 0.9) continue; // lanes and dual carriageways
    for (const pts of steps(line))
      for (const b of best([{ line: pts, times: 0, at: 0, ride: '' }], 40)) {
        const rated = b.line.map(got.rating).filter((r): r is number => r != null);
        out.push({ line: b.line, weight, score: rated.length >= 3 ? Math.round((b.score + rated.reduce((a, r) => a + r, 0) / rated.length) / 2) : b.score });
      }
  }
  // A few miles of good road beat a short bit of a slightly better one.
  const worth = (r: Found[number]) => r.score + Math.min(12, r.line.length / 10);
  return out.filter((r) => r.line.length >= LEAST_NEW).sort((a, b) => worth(b) - worth(a));
}

const middle = (line: LngLat[]) => line[line.length >> 1];

/** The best roads in a box not ridden yet; null when the map's tiles couldn't be had. */
export async function newRoads(box: Box, ridden: RoadMap): Promise<NewRoad[] | null> {
  const found = await goodRoads(box);
  if (!found) return null;
  const out: NewRoad[] = [];
  for (const { line, score } of found) {
    if (score < 55 || out.some((o) => metres(middle(o.line), middle(line)) < 2500) || riddenShare(ridden, line) > 0.4) continue;
    out.push({ line, score, metres: (line.length - 1) * STEP_M });
    if (out.length >= 60) break;
  }
  return outOfTown(out, MOST);
}

/** Demo mode's rides have no tracks: some of the good roads round about, ridden a few times each. */
export async function demoRoads(at: { lat: number; lng: number }): Promise<YourRoads> {
  if (!isDemoModeActive()) return yourRoads();
  const map = new RoadMap();
  const got = await roadsIn(boxRound(at, 20));
  // Whole roads, so the map looks ridden rather than sampled.
  const roads = joinUp(got?.lines ?? []).filter((r) => r.weight >= 0.9 && r.line.length > 12).sort((a, b) => b.line.length - a.line.length);
  let latest = 0;
  roads.slice(0, 60).forEach((r, i) => {
    if (i % 3 === 1) return;
    const ride = DEMO_RIDES[i % DEMO_RIDES.length];
    for (let k = 0; k <= (i * 7) % 5; k++) latest = map.add(r.line, { id: ride.id, at: Date.parse(ride.startedAt) }) || latest;
  });
  return summed(map, latest);
}
