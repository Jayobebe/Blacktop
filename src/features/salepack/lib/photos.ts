/**
 * Photos for a sale pack: re-drawn on a canvas as a JPEG (which leaves behind
 * every bit of EXIF, the place it was taken included), shrunk to suit a page,
 * and squeezed further when the pack would be too big for the server.
 */
import { decodeSmall } from '@/lib/decodeSmall';

const load = (src: Blob | string, maxSide: number) =>
  typeof src === 'string'
    ? new Promise<HTMLImageElement>((ok, fail) => {
        const i = new Image();
        i.onload = () => ok(i);
        i.onerror = () => fail(new Error('no picture'));
        i.src = src;
      })
    : decodeSmall(src, maxSide);

export async function cleanPhoto(src: Blob | string, maxSide = 1200, quality = 0.78): Promise<string> {
  const img = await load(src, maxSide);
  const w = img.width;
  const h = img.height;
  const k = Math.min(1, maxSide / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  const g = c.getContext('2d')!;
  g.fillStyle = '#111';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  if ('close' in img) img.close();
  return c.toDataURL('image/jpeg', quality);
}

/** Squeezes the photos until the whole pack fits `budget` characters. */
export async function fitPhotos(photos: string[], rest: number, budget: number): Promise<string[]> {
  let out = photos;
  const steps: Array<[number, number]> = [
    [1000, 0.7],
    [860, 0.62],
    [720, 0.55],
    [600, 0.5],
  ];
  for (const [side, q] of steps) {
    if (rest + out.reduce((n, p) => n + p.length, 0) <= budget) return out;
    out = await Promise.all(photos.map((p) => cleanPhoto(p, side, q)));
  }
  return out;
}
