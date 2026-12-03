/**
 * Ground heights along a line, from the free elevation tiles the flyover's
 * terrain already reads (AWS Terrain Tiles on AWS Open Data, Terrarium
 * encoding: metres = R × 256 + G + B / 256 − 32768). Only tile addresses
 * leave the phone. Zoom 12 (about 30 m a pixel) where the line crosses few
 * enough tiles, coarser for a long tour; heights are read between pixels
 * (bilinear). Decoded tiles are kept for the session (the last 48).
 */
import type { Profile } from './climbs';

const TILE = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const MAX_TILES = 40;
const MAX_POINTS = 1500;
const MIN_STEP = 40;
const KEEP = 48;

const cache = new Map<string, Promise<Float32Array>>();

type LngLat = [number, number];

function metres(a: LngLat, b: LngLat): number {
  const r = Math.PI / 180;
  const dLat = (b[1] - a[1]) * r;
  const dLng = (b[0] - a[0]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Where a point falls in the tile grid at zoom z, in tile units. */
function worldXY(lng: number, lat: number, z: number): [number, number] {
  const n = 2 ** z;
  const r = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  return [((lng + 180) / 360) * n, ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n];
}

function tile(z: number, x: number, y: number, signal: AbortSignal): Promise<Float32Array> {
  const key = `${z}/${x}/${y}`;
  const had = cache.get(key);
  if (had) {
    cache.delete(key);
    cache.set(key, had);
    return had;
  }
  const job = (async () => {
    const res = await fetch(TILE.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y)), { signal });
    if (!res.ok) throw new Error(`tile ${res.status}`);
    const bitmap = await createImageBitmap(await res.blob());
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('no 2d');
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close?.();
    const d = ctx.getImageData(0, 0, 256, 256).data;
    const out = new Float32Array(256 * 256);
    for (let i = 0; i < out.length; i++) out[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
    return out;
  })();
  cache.set(key, job);
  job.catch(() => cache.delete(key));
  while (cache.size > KEEP) cache.delete(cache.keys().next().value as string);
  return job;
}

/** Points every `step` metres along a line (at most MAX_POINTS). */
export function pointsAlong(coords: LngLat[], wantStep?: number): { step: number; points: LngLat[] } {
  const cum = [0];
  for (let i = 1; i < coords.length; i++) cum.push(cum[i - 1] + metres(coords[i - 1], coords[i]));
  const total = cum[cum.length - 1] ?? 0;
  const step = Math.max(wantStep ?? MIN_STEP, total / (MAX_POINTS - 1), 1);
  const count = Math.max(2, Math.floor(total / step) + 1);
  const points: LngLat[] = [];
  let j = 0;
  for (let k = 0; k < count; k++) {
    const target = k * step;
    while (j < cum.length - 2 && cum[j + 1] < target) j++;
    const span = cum[j + 1] - cum[j] || 1;
    const t = Math.min(1, Math.max(0, (target - cum[j]) / span));
    const a = coords[j];
    const b = coords[Math.min(coords.length - 1, j + 1)];
    points.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  }
  return { step, points };
}

/**
 * Ground heights every `step` metres along a line of [lng, lat] (40 m, more on
 * a long route), or null when the tiles can't be had in time. Heights are raw:
 * `cleanProfile` (lib/climbs) takes out bridges and tunnels.
 */
export async function profileAlong(coords: LngLat[], opts: { step?: number; timeoutMs?: number; signal?: AbortSignal } = {}): Promise<Profile | null> {
  if (coords.length < 2) return null;
  const { step, points } = pointsAlong(coords, opts.step);
  // The finest zoom whose tiles the line crosses are few enough.
  let z = 12;
  let keys: string[] = [];
  for (; z >= 7; z--) {
    const seen = new Set<string>();
    for (const [lng, lat] of points) {
      const [x, y] = worldXY(lng, lat, z);
      seen.add(`${Math.floor(x)}/${Math.floor(y)}`);
      if (seen.size > MAX_TILES) break;
    }
    if (seen.size <= MAX_TILES) {
      keys = [...seen];
      break;
    }
  }
  if (!keys.length) return null;
  const ctl = new AbortController();
  const timer = window.setTimeout(() => ctl.abort(), opts.timeoutMs ?? 8000);
  const stop = () => ctl.abort();
  opts.signal?.addEventListener('abort', stop);
  try {
    const tiles = new Map<string, Float32Array>();
    // Six at a time; a tile that won't come leaves its heights to be filled from either side.
    let next = 0;
    const worker = async () => {
      while (next < keys.length) {
        const k = keys[next++];
        const [x, y] = k.split('/').map(Number);
        try {
          tiles.set(k, await tile(z, x, y, ctl.signal));
        } catch {
          if (ctl.signal.aborted) throw new Error('aborted');
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(6, keys.length) }, worker));
    if (!tiles.size) return null;
    const ele = points.map(([lng, lat]) => heightAt(tiles, z, lng, lat));
    return { step, ele };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
    opts.signal?.removeEventListener('abort', stop);
  }
}

function heightAt(tiles: Map<string, Float32Array>, z: number, lng: number, lat: number): number {
  const [wx, wy] = worldXY(lng, lat, z);
  const px = wx * 256 - 0.5;
  const py = wy * 256 - 0.5;
  const x0 = Math.floor(px);
  const y0 = Math.floor(py);
  const fx = px - x0;
  const fy = py - y0;
  const at = (gx: number, gy: number): number => {
    const t = tiles.get(`${Math.floor(gx / 256)}/${Math.floor(gy / 256)}`);
    if (!t) return NaN;
    return t[(((gy % 256) + 256) % 256) * 256 + (((gx % 256) + 256) % 256)];
  };
  const a = at(x0, y0);
  const b = at(x0 + 1, y0);
  const c = at(x0, y0 + 1);
  const d = at(x0 + 1, y0 + 1);
  // A neighbour in a tile that isn't loaded: the nearest pixel alone.
  if (![a, b, c, d].every(Number.isFinite)) return at(Math.round(px), Math.round(py));
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy;
}
