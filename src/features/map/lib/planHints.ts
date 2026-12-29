/**
 * What the phone gives the twisty and loop planners beyond the two ends: the bendy roads it found in
 * the map's own tiles (bendyRoads.ts) and riders' road ratings there. Nothing here may hold a plan up
 * or fail it: past the time allowed, or with no tiles, the planner guesses as it used to.
 */
import { hasServerCap } from '@/lib/serverCaps';
import { corridorBox, hintsBetween, hintsRound, loopBox, ratingLookup, readLines, stretchesIn, tilesFor, type Box, type LngLat, type RatedSquare, type TileId } from './bendyRoads';
import { ratedCells } from './roadRatings';

const TILEJSON = 'https://tiles.openfreemap.org/planet';
const LIMIT_MS = 6000;
let template: Promise<string | null> | null = null;

function tileTemplate(): Promise<string | null> {
  template ??= fetch(TILEJSON)
    .then((r) => r.json())
    .then((j) => (typeof j?.tiles?.[0] === 'string' ? (j.tiles[0] as string) : null))
    .catch(() => {
      template = null;
      return null;
    });
  return template;
}

export async function loadTile(t: TileId): Promise<ArrayBuffer | null> {
  const url = await tileTemplate();
  if (!url) return null;
  const res = await fetch(url.replace('{z}', String(t.z)).replace('{x}', String(t.x)).replace('{y}', String(t.y)));
  return res.ok ? res.arrayBuffer() : null;
}

async function ratedIn(box: Box): Promise<RatedSquare[]> {
  if (!hasServerCap('roadRatings')) return [];
  const cells = await ratedCells(box).catch(() => []);
  return [...cells]
    .sort((a, b) => b.n - a.n)
    .slice(0, 1500)
    .map((c) => [c.lat_i, c.lng_i, c.score] as RatedSquare);
}

export interface PlanHints {
  hints?: LngLat[][];
  rated?: RatedSquare[];
}

function within(work: Promise<PlanHints>): Promise<PlanHints> {
  return Promise.race([work.catch(() => ({})), new Promise<PlanHints>((r) => window.setTimeout(() => r({}), LIMIT_MS))]);
}

const pack = (hints: LngLat[][], rated: RatedSquare[]): PlanHints => ({ ...(hints.length ? { hints } : {}), ...(rated.length ? { rated } : {}) });

/** The roads in a box from the map's tiles, in the pieces they come in (Your roads), and riders' ratings there; null when no tile could be had. */
export async function roadsIn(box: Box): Promise<{ lines: Array<{ line: LngLat[]; weight: number }>; rating: (p: LngLat) => number | null } | null> {
  const [rated, parts] = await Promise.all([
    ratedIn(box),
    Promise.all(
      tilesFor(box, 30).map(async (t) => {
        const data = await loadTile(t).catch(() => null);
        return data ? readLines(data, t) : null;
      }),
    ),
  ]);
  return parts.some(Boolean) ? { lines: parts.flatMap((p) => p ?? []), rating: ratingLookup(rated) } : null;
}

/** For a way through these stops (the planner bends the first hop; one with stops on the way is left to it). */
export function twistyHints(stops: { lat: number; lng: number }[]): Promise<PlanHints> {
  return within(
    (async () => {
      const a: LngLat = [stops[0].lng, stops[0].lat];
      const b: LngLat = [stops[stops.length - 1].lng, stops[stops.length - 1].lat];
      const box = corridorBox(a, b);
      const rated = await ratedIn(box);
      const hints = stops.length === 2 ? hintsBetween(a, b, await stretchesIn(box, loadTile, rated)) : [];
      return pack(hints, rated);
    })(),
  );
}

/** For a loop of this length from here. */
export function loopHints(start: { lat: number; lng: number }, km: number): Promise<PlanHints> {
  return within(
    (async () => {
      const home: LngLat = [start.lng, start.lat];
      const box = loopBox(home, km);
      const rated = await ratedIn(box);
      return pack(hintsRound(home, km, await stretchesIn(box, loadTile, rated)).map((h) => [h]), rated);
    })(),
  );
}
