/**
 * The grime drawn on a vehicle's own picture, in its pixels (about 120 across it, as pixelArt draws): dust over
 * everything and thickest low down, spray thrown up from the wheels, salt a pale haze along the bottom, bugs
 * across the top. The same vehicle and dirt always draw the same. One canvas pixel is one pixel of dirt; the page
 * lays the canvas over the picture and stretches it.
 */
import type { Grime } from './grimeMaths';

const ACROSS = 120;
export interface GrimeMap {
  w: number;
  h: number;
  /** Colour and cover (0 to 255) of the dirt on each pixel, r g b a. */
  dirt: Uint8ClampedArray;
  /** Pixels with the vehicle under them. */
  body: Uint8Array;
}
interface Shape {
  w: number;
  h: number;
  body: Uint8Array;
  box: [number, number, number, number];
}
const shapes = new Map<string, Promise<Shape | null>>();

function load(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!src.startsWith('data:') && !src.startsWith('blob:')) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image'));
    img.src = src;
  });
}
function readAt(img: HTMLImageElement, w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true });
  if (!x) return null;
  x.drawImage(img, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data;
  const body = new Uint8Array(w * h);
  let [x0, y0, x1, y1] = [w, h, -1, -1];
  for (let i = 0; i < w * h; i++) {
    if (d[i * 4 + 3] <= 110) continue;
    body[i] = 1;
    const px = i % w;
    const py = (i - px) / w;
    x0 = Math.min(x0, px);
    x1 = Math.max(x1, px);
    y0 = Math.min(y0, py);
    y1 = Math.max(y1, py);
  }
  return x1 < 0 ? null : { w, h, body, box: [x0, y0, x1, y1] as [number, number, number, number] };
}
async function shapeOf(src: string): Promise<Shape | null> {
  const img = await load(src);
  const long = Math.max(img.naturalWidth, img.naturalHeight);
  if (!long) return null;
  const at = (k: number) => readAt(img, Math.max(1, Math.round(img.naturalWidth * k)), Math.max(1, Math.round(img.naturalHeight * k)));
  const probe = at(Math.min(1, 240 / long));
  if (!probe) return null;
  const [x0, y0, x1, y1] = probe.box;
  // A picture with no cut-out background: dirt would cover the background too.
  if ((x1 - x0 + 1) * (y1 - y0 + 1) > probe.w * probe.h * 0.97 && probe.body[0] && probe.body[probe.w - 1]) return null;
  const k = (probe.w / img.naturalWidth) * (ACROSS / Math.max(x1 - x0 + 1, y1 - y0 + 1));
  return at(Math.min(k, 360 / long));
}

/** A number in 0..1 for a pixel, always the same. */
const rnd = (x: number, y: number, s: number) => {
  let n = Math.imul(x + 1, 374761393) ^ Math.imul(y + 1, 668265263) ^ Math.imul(s + 1, 2246822519);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
};
/** Soft patches `size` pixels across. */
const patch = (x: number, y: number, size: number, s: number) => {
  const gx = Math.floor(x / size);
  const gy = Math.floor(y / size);
  const fx = x / size - gx;
  const fy = y / size - gy;
  const ease = (t: number) => t * t * (3 - 2 * t);
  const top = rnd(gx, gy, s) + (rnd(gx + 1, gy, s) - rnd(gx, gy, s)) * ease(fx);
  const low = rnd(gx, gy + 1, s) + (rnd(gx + 1, gy + 1, s) - rnd(gx, gy + 1, s)) * ease(fx);
  return top + (low - top) * ease(fy);
};

export async function grimeMap(src: string, g: Grime): Promise<GrimeMap | null> {
  let p = shapes.get(src);
  if (!p) shapes.set(src, (p = shapeOf(src).catch(() => null)));
  const shape = await p;
  if (!shape) return null;
  const { w, h, body } = shape;
  const [x0, y0, x1, y1] = shape.box;
  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;
  const dirt = new Uint8ClampedArray(w * h * 4);
  const put = (i: number, r: number, gr: number, b: number, a: number) => {
    const o = i * 4;
    const under = dirt[o + 3] / 255;
    const out = a + under * (1 - a);
    if (!out) return;
    dirt[o] = (r * a + dirt[o] * under * (1 - a)) / out;
    dirt[o + 1] = (gr * a + dirt[o + 1] * under * (1 - a)) / out;
    dirt[o + 2] = (b * a + dirt[o + 2] * under * (1 - a)) / out;
    dirt[o + 3] = out * 255;
  };
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = y * w + x;
      if (!body[i]) continue;
      const low = (y - y0) / bh;
      const speck = rnd(x, y, 1);
      // Dust: a film in steps, so it reads as pixels and not a tint.
      const film = g.dust * (0.35 + 0.75 * low) * (0.55 + 0.9 * patch(x, y, 9, 2)) + (speck - 0.5) * 0.18 * g.dust;
      if (film > 0.12) put(i, 176, 152, 112, Math.min(0.62, Math.round(film * 6) / 9));
      // Spray: up from both wheels, in streaks.
      const across = (x - x0) / bw;
      const wheel = Math.max(0, 1 - Math.min(Math.abs(across - 0.2), Math.abs(across - 0.8)) / 0.34);
      const up = low - (1 - g.spray * (0.42 + 0.4 * wheel));
      const streak = patch(x, y * 0.45, 4, 3);
      if (g.spray > 0.05 && up + (streak - 0.5) * 0.5 > 0.04 + speck * 0.12) {
        const dark = streak > 0.55;
        put(i, dark ? 58 : 92, dark ? 44 : 70, dark ? 30 : 48, Math.min(0.9, 0.5 + g.spray * 0.4));
      }
      // Salt: a thin chalky haze low down, in soft steps, with a faint dried edge where the wet reached.
      const tide = low + (patch(x, y, 14, 4) - 0.5) * 0.28 - (1 - g.salt * 0.5);
      if (g.salt > 0.05 && tide > 0) {
        const edge = tide < 0.025;
        const haze = Math.round(Math.min(1, tide * 3) * (0.6 + 0.4 * patch(x, y, 10, 5)) * 4) / 4;
        put(i, 188, 187, 180, edge ? 0.3 : 0.1 + haze * 0.26);
      }
    }
  }
  // Bugs: small splats on whatever is up in the wind.
  const count = Math.round(g.bugs * 34);
  for (let n = 0, tries = 0; n < count && tries < 600; tries++) {
    const x = x0 + Math.floor(rnd(tries, 1, 7) * bw);
    const y = y0 + Math.floor(rnd(tries, 2, 7) ** 1.4 * bh * 0.72);
    if (!body[y * w + x]) continue;
    n++;
    const pale = rnd(tries, 3, 7) > 0.45;
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [-1, 0], [1, 1], [-1, -1]].slice(0, 2 + Math.floor(rnd(tries, 4, 7) * 5))) {
      const i = (y + dy) * w + x + dx;
      if (x + dx < 0 || x + dx >= w || !body[i]) continue;
      if (dx || dy) put(i, pale ? 196 : 70, pale ? 186 : 58, pale ? 96 : 34, 0.8);
      else put(i, 34, 28, 22, 0.95);
    }
  }
  return { w, h, dirt, body };
}

/** The dirt onto a canvas of its own size. `left` (0 to 1 a pixel) is how much of it is still there. */
export function drawGrime(canvas: HTMLCanvasElement, map: GrimeMap, left?: Float32Array, foam?: Float32Array) {
  if (canvas.width !== map.w || canvas.height !== map.h) {
    canvas.width = map.w;
    canvas.height = map.h;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const image = ctx.createImageData(map.w, map.h);
  image.data.set(map.dirt);
  const d = image.data;
  if (left || foam) {
    for (let i = 0; i < map.w * map.h; i++) {
      const o = i * 4;
      if (left) d[o + 3] *= left[i];
      const f = foam?.[i] ?? 0;
      if (f <= 0 || !map.body[i]) continue;
      const x = i % map.w;
      // Bubbles: clumps of a few pixels that pop one after another.
      const y = (i - x) / map.w;
      if (patch(x, y, 3, 11) * 0.85 + rnd(x, y, 11) * 0.15 > f * 0.8) continue;
      const shade = patch(x, y, 2, 12) > 0.42 ? 250 : 208;
      d[o] = shade;
      d[o + 1] = shade;
      d[o + 2] = 255;
      d[o + 3] = 235;
    }
  }
  ctx.putImageData(image, 0, 0);
}
