// Whether a stretch of road runs through a town, from how many roads are round it on the map's own tiles: a town's
// junctions and roundabouts turn as much as a mountain pass does, and nobody would call them a good road. Measured
// (2026-12-29): within 400 m, the Snake Pass, Long Hill and the Cat and Fiddle have 0 to 1 km of road and a village
// 3; Leek, Buxton and Stoke 8 to 11. (The tiles' built-up areas miss too many town centres to go by.)
import { PbfReader } from 'pbf';
import { VectorTile } from '@mapbox/vector-tile';
import type { LngLat } from './bendyRoads';
import { loadTile } from './planHints';

const Z = 12;
const N = 2 ** Z;
const ROUND_M = 400;
const TOWN_M = 4500;
/** A dot for every this many metres of road. */
const DOT_M = 40;
const SPOTS = 6;
const ROADS = new Set(['minor', 'service', 'tertiary', 'secondary', 'primary', 'trunk']);
/** A tile's roads as evenly spaced dots, in tiles across and down. */
const tiles = new Map<string, Promise<Float32Array | null>>();

async function read(x: number, y: number): Promise<Float32Array | null> {
  const data = await loadTile({ z: Z, x, y });
  if (!data) return null;
  const layer = new VectorTile(new PbfReader(new Uint8Array(data))).layers.transportation;
  const step = DOT_M / tileMetres(y + 0.5);
  const dots: number[] = [];
  for (let i = 0; i < (layer?.length ?? 0); i++) {
    const f = layer.feature(i);
    if (f.type !== 2 || !ROADS.has(String(f.properties.class))) continue;
    for (const line of f.loadGeometry()) {
      let carry = 0;
      for (let k = 1; k < line.length; k++) {
        const [ax, ay, bx, by] = [line[k - 1].x, line[k - 1].y, line[k].x, line[k].y].map((v) => v / layer.extent);
        const len = Math.hypot(bx - ax, by - ay);
        let at = step - carry;
        for (; at <= len; at += step) dots.push(ax + ((bx - ax) * at) / len, ay + ((by - ay) * at) / len);
        carry = len - (at - step);
      }
    }
  }
  return new Float32Array(dots);
}

const tileMetres = (y: number) => (40_075_016 * Math.cos(Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / N))))) / N;

/** False too where the tiles can't be had. */
export async function inTown(line: LngLat[]): Promise<boolean> {
  const hits = await Promise.all(
    Array.from({ length: SPOTS }, async (_, i) => {
      const [lng, lat] = line[Math.round(((line.length - 1) * (i + 0.5)) / SPOTS)];
      const r = (lat * Math.PI) / 180;
      const x = ((lng + 180) / 360) * N;
      const y = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * N;
      const key = `${Math.floor(x)},${Math.floor(y)}`;
      let tile = tiles.get(key);
      if (!tile) {
        tile = read(Math.floor(x), Math.floor(y)).catch(() => {
          tiles.delete(key);
          return null;
        });
        tiles.set(key, tile);
      }
      const dots = await tile;
      if (!dots) return false;
      const near = (ROUND_M / tileMetres(y)) ** 2;
      let n = 0;
      for (let k = 0; k < dots.length; k += 2) if ((dots[k] - (x % 1)) ** 2 + (dots[k + 1] - (y % 1)) ** 2 < near) n++;
      return n * DOT_M > TOWN_M;
    }),
  );
  return hits.filter(Boolean).length > SPOTS / 3;
}
