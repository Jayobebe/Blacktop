import { ABROAD_COUNTRIES } from '@/features/binder/lib/abroad';
import { letters } from '@/lib/riderCountry';

/**
 * The countries each day of a planned route crosses, in the order it reaches
 * them, worked out on the phone from the route's line (the world map is
 * loaded only then; nothing is sent). The line is shared out between the days
 * by their road distances, as the height profile is, and sampled every 15 km
 * or so. Only countries with a Going abroad list come back.
 */
export async function dayCountries(line: [number, number][], dayMeters: number[]): Promise<string[][]> {
  if (line.length < 2 || !dayMeters.length) return dayMeters.map(() => []);
  const { countryAt } = await import('@/lib/countryAt');
  const rad = Math.PI / 180;
  const step = (a: [number, number], b: [number, number]) =>
    Math.hypot((b[0] - a[0]) * Math.cos(((a[1] + b[1]) / 2) * rad), b[1] - a[1]) * rad * 6_371_000;
  const along = [0];
  for (let i = 1; i < line.length; i++) along.push(along[i - 1] + step(line[i - 1], line[i]));
  const length = along[along.length - 1];
  const total = dayMeters.reduce((a, b) => a + b, 0) || 1;
  const known = new Set(ABROAD_COUNTRIES);
  const out: string[][] = [];
  let before = 0;
  let i = 0;
  for (const m of dayMeters) {
    const from = (before / total) * length;
    const to = ((before + m) / total) * length;
    before += m;
    const seen: string[] = [];
    const n = Math.max(2, Math.ceil((to - from) / 15_000));
    for (let k = 0; k <= n; k++) {
      const at = from + ((to - from) * k) / n;
      while (i < along.length - 2 && along[i + 1] < at) i++;
      const f = along[i + 1] > along[i] ? (at - along[i]) / (along[i + 1] - along[i]) : 0;
      const lng = line[i][0] + (line[i + 1][0] - line[i][0]) * f;
      const lat = line[i][1] + (line[i + 1][1] - line[i][1]) * f;
      const id = countryAt(lat, lng);
      const c = id === null ? null : letters(id);
      if (c && known.has(c) && !seen.includes(c)) seen.push(c);
    }
    out.push(seen);
  }
  return out;
}
