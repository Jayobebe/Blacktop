// npm run roadcards:check — road cards (src/features/roadcards): made-up rides laid over the real roads that have a
// card. A road ridden either way, over one ride or several, counts; crossing it, a road beside it or half of it doesn't.
import { existsSync, readFileSync } from 'node:fs';
import { EARN, marksOf, near, pack, readLine, ridden, shareOf, unpack, type Box, type LngLat } from '../src/features/roadcards/lib/roadMaths';

let failed = 0;
const check = (name: string, ok: boolean, detail: unknown = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail !== '' ? `  (${detail})` : ''}`);
  if (!ok) failed++;
};
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
const M = 111_320;
const metres = (a: LngLat, b: LngLat) => Math.hypot((b[1] - a[1]) * M, (b[0] - a[0]) * M * Math.cos((a[1] * Math.PI) / 180));
const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

interface Row { id: string; name: string; m: number; bends: number; top: number; climb: number; box: Box; ends: [LngLat, LngLat]; tier: string }
const ROADS: Row[] = JSON.parse(readFileSync('src/features/roadcards/roads.json', 'utf8'));
const lineOf = (id: string) => readLine(JSON.parse(readFileSync(`public/roads/${id}.json`, 'utf8')).line);

/** A ride along a line: a fix every `gap` metres, wandering up to `off` metres as GPS does. */
function ride(line: LngLat[], { gap = 25, off = 8 } = {}): LngLat[] {
  const out: LngLat[] = [];
  let [left, dx, dy] = [0, 0, 0];
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const l = metres(a, b);
    let d = left;
    for (; d < l; d += gap) {
      dx = Math.max(-off, Math.min(off, dx * 0.9 + rnd() * off * 0.5));
      dy = Math.max(-off, Math.min(off, dy * 0.9 + rnd() * off * 0.5));
      out.push([a[0] + ((b[0] - a[0]) * d) / l + dx / (M * Math.cos((a[1] * Math.PI) / 180)), a[1] + ((b[1] - a[1]) * d) / l + dy / M]);
    }
    left = d - l;
  }
  return out;
}

// The library.
check('a hundred roads or more, no id twice', ROADS.length >= 100 && new Set(ROADS.map((r) => r.id)).size === ROADS.length, ROADS.length);
const bad = ROADS.filter((r) => {
  if (!existsSync(`public/roads/${r.id}.json`) || !existsSync(`public/roads/${r.id}.png`)) return true;
  const line = lineOf(r.id);
  const long = line.reduce((a, p, i) => a + (i ? metres(line[i - 1], p) : 0), 0);
  return !near(line, r.box) || Math.abs(long - r.m) / r.m > 0.03 || !r.name || !r.tier || !(r.top > 0);
});
check('every one has its line, as long as its card says, and its picture', !bad.length, bad.map((r) => r.id).join(', '));

// Every road ridden, each way.
let least = 1;
let worst = '';
const t = performance.now();
for (const r of ROADS) {
  const line = lineOf(r.id);
  const marks = marksOf(line);
  for (const track of [ride(line), ride([...line].reverse(), { gap: 33 })]) {
    const s = shareOf(ridden(marks, track));
    if (s < least) [least, worst] = [s, r.id];
  }
}
check('every road ridden end to end, either way, earns its card', least >= 0.97, `least ${pct(least)}, ${worst}`);
check('all of them, twice, in under 20 s', performance.now() - t < 20_000, `${(performance.now() - t).toFixed(0)} ms`);

const line = lineOf('stelvio');
const marks = marksOf(line);
const cut = (a: number, b: number) => marks.slice(Math.round(marks.length * a), Math.round(marks.length * b));
const share = (track: LngLat[]) => shareOf(ridden(marks, track));
{
  const half = ridden(marks, ride(cut(0, 0.55)));
  check('half of a road is half of it', Math.abs(shareOf(half) - 0.55) < 0.03, pct(shareOf(half)));
  const rest = ridden(marks, ride(cut(0.5, 1)));
  const both = half.map((v, i) => v || rest[i]);
  check('the other half another day finishes it', shareOf(both) >= EARN && shareOf(half) < EARN && shareOf(rest) < EARN, pct(shareOf(both)));
  check('kept and read back the same', unpack(pack(half), marks.length).every((v, i) => v === half[i]), `${pack(half).length} characters`);
}
{
  const mid = marks[Math.floor(marks.length / 3)];
  // Three kilometres straight over a hairpin road: it goes by several bends.
  const across: LngLat[] = Array.from({ length: 80 }, (_, i) => [mid[0] + (i - 40) * 0.0004, mid[1] + (i - 40) * 0.0003]);
  check('a road crossed isn\'t ridden', share(across) < 0.05, pct(share(across)));
  // Where the road runs east and west, the one beside it slides along it: a little of it is the same.
  const flat = marksOf(lineOf('ditchling'));
  const beside = flat.map(([x, y]): LngLat => [x + 120 / (M * Math.cos((y * Math.PI) / 180)), y]);
  check('a road 120 m to the side isn\'t it', shareOf(ridden(flat, ride(beside, { off: 5 }))) < 0.2, pct(shareOf(ridden(flat, ride(beside, { off: 5 })))));
}
{
  const thin = ride(line, { gap: 180, off: 6 });
  check('an old ride kept thin still counts', share(thin) >= EARN, pct(share(thin)));
  // GPS lost: no line drawn across the hole, but the rest counts.
  const lost = [...ride(cut(0, 0.4)), ...ride(cut(0.7, 1))];
  check('what the GPS missed isn\'t made up', Math.abs(share(lost) - 0.7) < 0.03, pct(share(lost)));
  check('nowhere near it', !near(ride(lineOf('cat-and-fiddle')), ROADS.find((r) => r.id === 'stelvio')!.box) && share(ride(lineOf('cat-and-fiddle'))) === 0);
}
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
