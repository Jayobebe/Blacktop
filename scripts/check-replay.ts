/**
 * npm run replay:check: made-up convoys through the convoy replay's maths (other riders heard every 4 s, laid
 * along this rider's road, who's at the front, split up and back together, the ends left out), and made-up
 * rides turned back into routes.
 */
import { convoyCamera, convoyMoments, layAlong, metres, orderAt, OwnLine, riderAt, trimEnds, type ReplayPoint, type ReplayRider } from '../src/features/ride/lib/convoyReplayMaths';
import { placeLabels, type Box, type Label } from '../src/features/ride/lib/labelPlacement';
import { misses, pointAt, trimLine } from '../src/features/ride/lib/rideAgainMaths';

const M = 111_320;
const LAT = 53;
const ML = M * Math.cos((LAT * Math.PI) / 180);
let failed = 0;
const ok = (name: string, pass: boolean, said = '') => {
  if (!pass) failed++;
  console.log(` ${pass ? 'ok  ' : 'FAIL'} ${name}${said ? `  (${said})` : ''}`);
};
/** A winding road north: how far along (m) to a place. */
const road = (m: number) => {
  const x = 120 * Math.sin(m / 90);
  return { lat: LAT + (m * 0.75) / M, lng: x / ML };
};
let seed = 11;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
const T0 = 1_760_000_000_000;
const V = 20;
const SECS = 1500;
const own = Array.from({ length: SECS }, (_, s) => ({ ...road(s * V), timestamp: T0 + s * 1000 }));
/** Another rider: how far ahead of this one at each second. */
const mate = (id: string, ahead: (s: number) => number | null, noise = 6): ReplayRider => {
  const points: ReplayPoint[] = [];
  for (let s = 0; s < SECS; s += 4) {
    const a = ahead(s);
    if (a == null) continue;
    const p = road(s * V + a);
    points.push({ lat: p.lat + (rnd() * noise) / M, lng: p.lng + (rnd() * noise) / ML, t: T0 + s * 1000 });
  }
  return { id, name: id, color: '', points };
};
const line = new OwnLine(own);

{
  const raw = mate('sam', () => -80);
  const laid = layAlong(raw.points, line);
  let worst = 0;
  let plain = 0;
  for (let s = 20; s < SECS - 20; s += 0.5) {
    const t = T0 + s * 1000;
    const real = road(s * V - 80);
    worst = Math.max(worst, metres(riderAt(laid, t)!, real));
    plain = Math.max(plain, metres(riderAt(raw.points, t)!, real));
  }
  ok('a rider heard every 4 s stays on the bends', worst < 12 && plain > worst, `${worst.toFixed(1)} m off, ${plain.toFixed(1)} m joined straight`);
}
{
  const r = mate('sam', (s) => (s < 300 || s > 700 ? -60 : null));
  const laid = layAlong(r.points, line);
  const mid = riderAt(laid, T0 + 500_000);
  ok('lost for minutes on this road: carried along it', !!mid && metres(mid, road(500 * V - 60)) < 60, mid ? `${metres(mid, road(500 * V - 60)).toFixed(0)} m off` : 'not shown');
  const off = r.points.map((p, i) => (i >= 75 ? { ...p, lng: p.lng + 0.05 } : p));
  ok('lost and gone another way: not drawn across country', riderAt(layAlong(off, line), T0 + 500_000) === null);
}
{
  // Sam behind, past at 400 s; both drop Jo from 700 s to 1100 s.
  const sam = mate('sam', (s) => (s < 400 ? -40 : 60));
  const jo = mate('jo', (s) => (s < 700 ? -120 : s < 900 ? -120 - (s - 700) * 9 : s < 1100 ? -1920 + (s - 900) * 9 : -120));
  const riders = [sam, jo].map((r) => ({ ...r, points: layAlong(r.points, line) }));
  const m = convoyMoments(riders, line);
  ok('one new leader, one split, one regroup', m.map((x) => x.kind).join() === 'lead,split,together', m.map((x) => `${x.kind} ${(x.t - T0) / 1000}`).join(', '));
  ok('the leader is Sam, at about 400 s', m[0]?.kind === 'lead' && m[0].id === 'sam' && Math.abs(m[0].t - T0 - 400_000) < 15_000);
  ok('order on the road', orderAt(riders, line, T0 + 600_000).map((o) => o.id).join() === 'sam,me,jo');
  const frames = own.filter((_, i) => i % 2 === 0).map((p) => ({ lat: p.lat, lng: p.lng, elapsed: (p.timestamp - T0) / 1000 }));
  const cam = convoyCamera(riders, frames, T0, { fps: 30, maxZoom: 16, fitPx: 420 });
  const jumps = cam.slice(1).map((c, i) => Math.abs(c.zoom - cam[i].zoom));
  ok('the camera eases in and out', Math.max(...jumps) < 0.2 && Math.min(...cam.map((c) => c.zoom)) < 15.5, `biggest step ${Math.max(...jumps).toFixed(3)}`);
}
{
  const near = mate('sam', (s) => (Math.floor(s / 10) % 2 ? 8 : -8));
  ok('side by side: nobody keeps taking the front', convoyMoments([{ ...near, points: layAlong(near.points, line) }], line).length === 0);
}
{
  // Out and back on one road.
  const back = Array.from({ length: 800 }, (_, s) => ({ ...road(s < 400 ? s * V : (800 - s) * V), timestamp: T0 + s * 1000 }));
  const l = new OwnLine(back);
  const pts: ReplayPoint[] = [];
  for (let s = 0; s < 796; s += 4) pts.push({ ...road(s < 397 ? s * V + 60 : (800 - s) * V - 60), t: T0 + s * 1000 });
  // (60 on the made-up road's own counter is 45 to 92 m of it.)
  const [front] = orderAt([{ id: 'sam', name: '', color: '', points: layAlong(pts, l) }], l, T0 + 600_000);
  ok('out and back: still ahead coming home', front.id === 'sam' && front.ahead > 40 && front.ahead < 95, `${front.ahead.toFixed(0)} m`);
}
{
  // Sam meets this rider 2 km in, and leaves 2 km before the end down another road, to their house.
  const pts = mate('sam', () => -40).points.map((p) => {
    const s = (p.t - T0) / 1000;
    const away = s < 100 ? (100 - s) * V : s > 1300 ? (s - 1300) * V : 0;
    return { ...p, lng: p.lng + away / ML };
  });
  const kept = trimEnds(pts, own);
  ok('where they came from and went to is left out', metres(kept[0], pts[0]) >= 290 && metres(kept[kept.length - 1], pts[pts.length - 1]) >= 290 && kept.length > 250);
  ok('never together: nothing kept', trimEnds(pts.map((p) => ({ ...p, lat: p.lat + 0.2 })), own).length === 0);
}
{
  const l = trimLine(own, 800, metres);
  const total = l[l.length - 1].m;
  ok('both ends left out', metres(l[0], own[0]) > 400 && metres(l[l.length - 1], own[own.length - 1]) > 400);
  const same = l.map((p) => [p.lng, p.lat] as [number, number]);
  ok('the same roads: nothing missed', misses(l, same).length === 0);
  // A straight bypass for the middle third.
  const by = [...same.slice(0, Math.floor(same.length / 3)), ...same.slice(Math.floor((same.length * 2) / 3)).map(([x, y]) => [x, y] as [number, number])];
  const m = misses(l, by);
  ok('a bypass: the road missed is found', m.length > 0 && m.every((x) => x.from > total / 3 - 200 && x.to < (total * 2) / 3 + 200), `${m.length} stretches`);
  ok('a point put in is one of the ride’s own', l.some((p) => p.lat === pointAt(l, total / 2).lat));
}
{
  // Three riders nose to tail up a road that winds up the screen, for 20 s of frames.
  const kept = new Map<string, number>();
  const bend = (y: number, t: number) => 640 + 70 * Math.sin(y / 120 + t);
  let hit = 0;
  let onRoad = 0;
  let moves = 0;
  let was = '';
  for (let f = 0; f < 600; f++) {
    const t = f / 90;
    const labels: Label[] = [
      { id: 'me', x: bend(430, t), y: 430, r: 7, w: 160, h: 122 },
      { id: 'sam', x: bend(400 + f / 20, t), y: 400 + f / 20, r: 8, w: 56, h: 26 },
      { id: 'jo', x: bend(480, t), y: 480, r: 8, w: 40, h: 26 },
    ];
    const ahead = Array.from({ length: 30 }, (_, i) => [bend(400 - i * 12, t), 400 - i * 12] as [number, number]);
    const boxes = [...placeLabels(labels, { width: 1280, height: 720, ahead, kept }).values()];
    const cross = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    boxes.forEach((b, i) => {
      if (boxes.some((o, j) => j > i && cross(b, o))) hit++;
      if (labels.some((l) => l.x > b.x && l.x < b.x + b.w && l.y > b.y && l.y < b.y + b.h)) hit++;
      if (ahead.some(([x, y]) => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h)) onRoad++;
    });
    const now = JSON.stringify([...kept]);
    if (was && now !== was) moves++;
    was = now;
  }
  ok('labels never cover each other, a pin or the road ahead', !hit && !onRoad, `${hit} hits, ${onRoad} on the road`);
  ok('and hold their places', moves <= 6, `${moves} moves in 20 s`);
}
console.log(failed ? `\n${failed} failed` : '\nEverything passes');
process.exit(failed ? 1 : 0);
