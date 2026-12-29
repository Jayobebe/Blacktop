// npm run corners:check — corner memory (src/features/ride/lib/cornerMemoryMaths.ts): made-up rides over a made-up
// road played through the corner report and the memory. How smooth never depends on how fast; braking in the corner
// and wobbling cost; a corner is known by where it is, which way it's ridden and which way it turns.
import { analyseCorners } from '../src/features/ride/lib/cornerScoring';
import { CornerMemory, smoothness, together, type Visit } from '../src/features/ride/lib/cornerMemoryMaths';
import { buildCorners } from '../src/features/map/lib/pacenoteMaths';
import type { NavRoute } from '../src/features/map/lib/navigation';

let failed = 0;
const check = (name: string, ok: boolean, detail: unknown = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail !== '' ? `  (${detail})` : ''}`);
  if (!ok) failed++;
};

// How smooth.
const tidy = [40, 37, 35, 35, 37, 41];
const grabby = [40, 40, 33, 24, 22, 30];
const nervous = [40, 34, 40, 33, 39, 34, 40];
check('a tidy corner is smooth', smoothness(tidy, [])! >= 90, smoothness(tidy, []));
check('braking hard once turned in is not', smoothness(grabby, [])! < 55, smoothness(grabby, []));
check('on and off the throttle is not', smoothness(nervous, [])! < 60, smoothness(nervous, []));
for (const [name, v] of [['tidy', tidy], ['grabby', grabby], ['nervous', nervous]] as const) {
  const marks = [0.4, 0.7, 1, 1.5, 2].map((k) => smoothness(v.map((s) => s * k), []));
  check(`${name}: the same at any speed`, new Set(marks).size === 1, marks.join(' '));
}
const one = [2, 12, 25, 30, 24, 10];
const fidget = [5, 25, 12, 28, 14, 26, 8];
check('one lean in and out costs nothing', smoothness(tidy, one) === smoothness(tidy, []));
check('leaning, standing it up and leaning again costs', smoothness(tidy, fidget)! < smoothness(tidy, [])!, smoothness(tidy, fidget));
check('too few fixes to say says nothing', smoothness([30, 28, 30], []) === null);

// A road: 400 m, a left, 300 m, a right, 400 m, a left again.
const LAT = 53.7;
const LNG = -2.9;
const ML = 111_320;
const KX = ML * Math.cos((LAT * Math.PI) / 180);
function road(pieces: [straight: number, radius: number, turn: number][]) {
  const pts: [number, number][] = [[0, 0]];
  let [x, y, h] = [0, 0, 0];
  const step = (d: number) => {
    x += Math.sin((h * Math.PI) / 180) * d;
    y += Math.cos((h * Math.PI) / 180) * d;
    pts.push([x, y]);
  };
  for (const [s, r, t] of pieces) {
    for (let d = 0; d < s; d += 5) step(5);
    if (!r) continue;
    const arc = (Math.abs(t) * Math.PI * r) / 180;
    const n = Math.ceil(arc / 3);
    for (let i = 0; i < n; i++) {
      h += t / n / 2;
      step(arc / n);
      h += t / n / 2;
    }
  }
  return pts;
}
const ROAD = road([[400, 60, -80], [300, 45, 90], [400, 70, -60], [400, 0, 0]]);
const nav = (pts: [number, number][]): NavRoute => {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { coords: pts.map(([x, y]) => [LNG + x / KX, LAT + y / ML]), cum, length: cum[cum.length - 1], maneuvers: [], legEnds: [cum[cum.length - 1]] } as unknown as NavRoute;
};
/** Ridden at `mph`, a fix a second with a few metres of wobble; `brake` slams it down in the second corner. */
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
function ride(pts: [number, number][], mph: number, at: number, brake = false) {
  const n = nav(pts);
  const out: { lat: number; lng: number; speed: number; timestamp: number }[] = [];
  let i = 0;
  const second = buildCorners(n)[1];
  for (let d = 0, t = 0; d < n.length; t++) {
    while (n.cum[i + 1] < d) i++;
    const k = (d - n.cum[i]) / (n.cum[i + 1] - n.cum[i]);
    // Turned in, then braked harder and harder to the way out.
    const through = (d - second.along) / (second.end - second.along);
    const v = mph * (brake && through > 0.25 && through < 1.1 ? 1 - 0.6 * Math.min(1, (through - 0.25) / 0.5) : 1) + rnd() * 0.4;
    out.push({
      lat: n.coords[i][1] + (n.coords[i + 1][1] - n.coords[i][1]) * k + (rnd() * 1.5) / ML,
      lng: n.coords[i][0] + (n.coords[i + 1][0] - n.coords[i][0]) * k + (rnd() * 1.5) / KX,
      speed: v, timestamp: at + t * 1000,
    });
    d += v * 0.44704;
  }
  return analyseCorners({ gpsPoints: out, distance: n.length / 1609, startedAt: new Date(at).toISOString() } as never).corners.map(
    (c): Visit => ({ lat: c.lat, lng: c.lng, heading: c.heading, dir: c.direction, smooth: c.smooth ?? 0, at: at + c.atSec * 1000 }),
  );
}
const DAY = 864e5;
const memory = new CornerMemory();
[[28, 1], [34, 2], [30, 3]].forEach(([mph, day]) => ride(ROAD, mph, day * DAY).forEach((v) => memory.add(v)));
ride(ROAD, 31, 4 * DAY, true).forEach((v) => memory.add(v));
const corners = buildCorners(nav(ROAD)).map((c) => ({ lat: c.at[1], lng: c.at[0], heading: c.heading, dir: c.dir }));
const known = corners.map((c) => memory.known(c));
// Faster, slower and wobblier passes all find the same corners, whatever the phone's fixes landed on.
let missed = 0;
for (let day = 10; day < 60; day++) {
  const m = new CornerMemory();
  ride(ROAD, 18 + (day % 12) * 3, day * DAY).forEach((v) => m.add(v));
  missed += corners.filter((c) => !m.known(c)).length;
}
check('fifty rides at 18 to 51 mph: nearly every corner known', missed <= 6, `${missed} of 150 missed`);
check('three corners on the road', corners.length === 3, corners.map((c) => c.dir).join(' '));
check('every corner is known, once a ride', known.every((k) => k?.times === 4), known.map((k) => k?.times).join(' '));
check('the first is smooth every time', known[0]?.mood === 'smooth', known[0]?.usual);
const only = new CornerMemory();
ride(ROAD, 31, 4 * DAY, true).forEach((v) => only.add(v));
check('braked hard in once: rough last time', only.known(corners[1])?.mood === 'rough', only.known(corners[1])?.usual);
check('…but not when it usually goes well', known[1]?.mood !== 'rough', known[1]?.usual);
check('before the first ride, nothing', memory.known(corners[0], DAY) === null);
const back = buildCorners(nav([...ROAD].reverse())).map((c) => ({ lat: c.at[1], lng: c.at[0], heading: c.heading, dir: c.dir }));
check('the road ridden the other way is other corners', back.every((c) => memory.known(c) === null));
check('a corner 300 m off is another', memory.known({ ...corners[0], lat: corners[0].lat + 300 / ML }) === null);
check('joined: the rough one speaks', together([{ times: 2, mood: 'smooth', usual: 90 }, { times: 5, mood: 'rough', usual: 30 }])?.mood === 'rough');
check('joined: smooth only when all are', together([{ times: 2, mood: 'smooth', usual: 90 }, null])?.mood === null);

// A year of riding is quick to look through.
const big = new CornerMemory();
for (let i = 0; i < 40_000; i++) big.add({ lat: 53 + (i % 200) * 0.004, lng: -3 + Math.floor(i / 200) * 0.006, heading: 90, dir: 'left', smooth: 70, at: i * 1e6 });
const t = performance.now();
for (let i = 0; i < 1000; i++) big.known({ lat: 53 + (i % 200) * 0.004, lng: -2.9, heading: 90, dir: 'left' });
check('a thousand corners looked up among 40,000 in under 100 ms', performance.now() - t < 100, `${(performance.now() - t).toFixed(0)} ms`);

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
