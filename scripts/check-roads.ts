// npm run roads:check — Your roads (src/features/ride/lib/yourRoadsMaths.ts): made-up rides over made-up roads.
// A road ridden many times is one road, junctions don't merge two, and bends count however wobbly the GPS.
import { RoadMap, bendiness, bendScore, best, joinUp, riddenShare, scored, steps, type LngLat } from '../src/features/ride/lib/yourRoadsMaths';

let failed = 0;
const check = (name: string, ok: boolean, detail: unknown = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail !== '' ? `  (${detail})` : ''}`);
  if (!ok) failed++;
};
const ML = 111_320;
let seed = 11;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
const LAT = 53.2;
const LNG = -1.9;
const KX = ML * Math.cos((LAT * Math.PI) / 180);
/** Metres east and north to a place. */
const at = (x: number, y: number): LngLat => [LNG + x / KX, LAT + y / ML];
/** A road `km` long, swinging `deg` either way over `wave` metres; a point every `gap` metres, `off` metres of slow GPS drift. */
function road(km: number, deg = 0, wave = 400, { gap = 20, off = 0, x0 = 0, y0 = 0, way = 0 } = {}): LngLat[] {
  const out: LngLat[] = [];
  let [x, y, dx, dy] = [x0, y0, off * rnd(), off * rnd()];
  for (let d = 0, last = -gap; d <= km * 1000; d += 2) {
    const h = ((way + deg * Math.sin((d / wave) * 2 * Math.PI)) * Math.PI) / 180;
    x += Math.sin(h) * 2;
    y += Math.cos(h) * 2;
    if (d - last < gap) continue;
    last = d;
    dx = dx * 0.9 + rnd() * off * 0.4;
    dy = dy * 0.9 + rnd() * off * 0.4;
    out.push(at(x + dx, y + dy));
  }
  return out;
}
const km = (m: RoadMap) => m.length / 1000;
const near = (a: number, b: number, by: number) => Math.abs(a - b) <= by;

{
  const m = new RoadMap();
  for (let i = 0; i < 20; i++) m.add(i % 2 ? road(5, 40, 500, { off: 6, gap: 12 + i }).reverse() : road(5, 40, 500, { off: 6, gap: 12 + i }), { id: `r${i}`, at: i });
  check('one road ridden twenty times, both ways, is about one road', near(km(m), 5, 0.6), `${km(m).toFixed(2)} km`);
  const main = m.whole().sort((a, b) => b.line.length - a.line.length)[0];
  check('…ridden about twenty times', main.times >= 18 && main.times <= 20, main.times);
  check('…last on the newest', main.ride === 'r19', main.ride);
}
{
  const m = new RoadMap();
  m.add(road(4), { id: 'a', at: 1 });
  const fresh = m.add(road(4, 0, 400, { x0: -2000, y0: 2000, way: 90 }), { id: 'b', at: 2 });
  check('a road crossing another is a road of its own', near(fresh / 1000, 4, 0.1), `${(fresh / 1000).toFixed(2)} km`);
  check('…and neither counts twice', m.roads().every((r) => r.times === 1), m.roads().map((r) => r.times).join(' '));
  check('a crossing leaves the new road whole', m.whole().length === 2, m.whole().length);
  const par = m.add(road(4, 0, 400, { x0: 60 }), { id: 'c', at: 3 });
  check('a road 60 m alongside is another road', near(par / 1000, 4, 0.1), `${(par / 1000).toFixed(2)} km`);
}
{
  // Out 3 km and back the same way in one ride.
  const out = road(3, 30, 600, { off: 3 });
  const m = new RoadMap();
  m.add([...out, ...[...out].reverse()], { id: 'a', at: 1 });
  check('out and back is one road, ridden once', near(km(m), 3, 0.35) && m.roads().every((r) => r.times === 1), `${km(m).toFixed(2)} km`);
}
{
  const m = new RoadMap();
  m.add([...road(2), ...road(2, 0, 400, { y0: 9000 })], { id: 'a', at: 1 });
  check('a gap in the GPS is not a road', near(km(m), 4, 0.1), `${km(m).toFixed(2)} km`);
}
{
  // Half of it ridden again.
  const m = new RoadMap();
  m.add(road(6), { id: 'a', at: 1 });
  m.add(road(3), { id: 'b', at: 2 });
  const r = m.roads().sort((a, b) => b.times - a.times);
  check('a road half ridden again is cut in two', r.length === 2 && r[0].times === 2 && r[1].times === 1, r.map((x) => `${x.times}x ${x.line.length}`).join(', '));
}
{
  // One road cut in five as a tile cuts it, some pieces backwards, with a gap at a tile's edge, and another crossing it.
  const whole = road(6, 40, 500);
  const cut = [0, 60, 118, 180, 240, whole.length - 1];
  const pieces = cut.slice(1).map((b, i) => whole.slice(cut[i] + (i === 2 ? 2 : 0), b + 1)).map((l, i) => ({ line: i % 2 ? [...l].reverse() : l, weight: 1 }));
  const cross = { line: road(2, 0, 400, { x0: -1000, y0: 2500, way: 90 }), weight: 1 };
  const out = joinUp([pieces[2], cross, pieces[0], pieces[4], pieces[1], pieces[3]]);
  check('a road in five pieces is joined up, the one crossing it left alone', out.length === 2 && Math.max(...out.map((o) => o.line.length)) >= whole.length - 3, out.map((o) => o.line.length).join(' '));
  check('a lane carrying on from a main road is not joined to it', joinUp([{ ...pieces[0], weight: 1 }, { ...pieces[1], weight: 0.45 }]).length === 2);
}
const flat = (l: LngLat[]) => steps(l).flat();
{
  const straight = bendScore(bendiness(flat(road(5, 0, 400, { off: 5 }))));
  const sweeping = bendScore(bendiness(flat(road(5, 25, 900, { off: 5 }))));
  const twisty = bendScore(bendiness(flat(road(5, 50, 450, { off: 5 }))));
  const pass = bendScore(bendiness(flat(road(5, 80, 320, { off: 5 }))));
  check('straight, sweeping, twisty, a mountain pass: each better', straight < 45 && straight < sweeping - 5 && sweeping < twisty - 5 && twisty < pass, [straight, sweeping, twisty, pass].join(' '));
  // Town: a square turn every 250 m.
  const grid: LngLat[] = [];
  let [gx, gy] = [0, 0];
  for (let k = 0; k < 16; k++) for (let d = 0; d < 250; d += 12) grid.push(at((gx += k % 2 ? 12 : 0) + rnd() * 2, (gy += k % 2 ? 0 : 12) + rnd() * 2));
  const town = bendScore(bendiness(flat(grid)));
  check('turning at junctions is not bends', town < 50, town);
  // Hairpins of 14 m radius joined by 250 m of road.
  const pins: LngLat[] = [];
  let [hx, hy, h] = [0, 0, 80];
  for (let k = 0; k < 14; k++) {
    for (let d = 0; d < 250; d += 5) pins.push(at((hx += Math.sin((h * Math.PI) / 180) * 5), (hy += Math.cos((h * Math.PI) / 180) * 5)));
    for (let a = 0; a < 160; a += 20) {
      h += k % 2 ? 20 : -20;
      pins.push(at((hx += Math.sin((h * Math.PI) / 180) * 5), (hy += Math.cos((h * Math.PI) / 180) * 5)));
    }
  }
  const climb = bendScore(bendiness(flat(pins)));
  check('hairpins are', climb > 72, climb);
  const wobble = [0, 1, 2, 3, 4].map(() => bendScore(bendiness(flat(road(5, 50, 450, { off: 6 })))));
  check('GPS wobble barely moves the score', Math.max(...wobble) - Math.min(...wobble) <= 6, wobble.join(' '));
}
{
  const m = new RoadMap();
  m.add(road(8), { id: 'dull', at: 1 });
  m.add(road(6, 60, 400, { x0: 9000 }), { id: 'good', at: 2 });
  const b = best(m.whole());
  check('the best are from the bendy road, not the straight one', b.length > 0 && b.every((x) => x.ride === 'good'), b.map((x) => `${x.ride} ${x.score}`).join(', '));
  check('a road ridden is known as ridden', riddenShare(m, road(3, 60, 400, { x0: 9000, off: 3 })) > 0.9);
  check('…and one that is not', riddenShare(m, road(3, 60, 400, { x0: 20000 })) === 0);
  const s = scored(m.whole()[0]);
  check('coloured pieces join up end to end', s.every((p, i) => !i || p.line[0] === s[i - 1].line[s[i - 1].line.length - 1]), s.length);
}
{
  const m = new RoadMap();
  const t = performance.now();
  for (let i = 0; i < 300; i++) m.add(road(40, 40, 700, { off: 5, x0: (i % 60) * 900, way: (i % 3) * 5 }), { id: `r${i}`, at: i });
  const took = performance.now() - t;
  check('300 rides of 40 km in under 6 s', took < 6000, `${took.toFixed(0)} ms, ${km(m).toFixed(0)} km of road`);
}
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
