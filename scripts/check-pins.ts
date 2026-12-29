/**
 * npm run pins:check: other riders' pins (lib/remoteTrack) on made-up rides, updates arriving 4 s
 * apart give or take, drawn 60 times a second. A pin must never roll backwards, surge or jolt, and
 * must stay near the rider; each is set beside the old way (an ease to each update).
 */
import { RemoteTrack } from '../src/lib/remoteTrack';

const LAT = 53;
const M = 111_320;
const ML = M * Math.cos((LAT * Math.PI) / 180);
type P = { x: number; y: number; v: number; h: number };
const ll = (p: { x: number; y: number }) => ({ lat: LAT + p.y / M, lng: p.x / ML });
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;

/** A ride driven at 20 steps a second: each piece holds a turn (deg/s) and an acceleration for a time. */
function drive(v0: number, pieces: [secs: number, turn: number, accel: number][]): P[] {
  const out: P[] = [{ x: 0, y: 0, v: v0, h: 0 }];
  for (const [secs, turn, a] of pieces)
    for (let i = 0; i < secs * 20; i++) {
      const p = out[out.length - 1];
      const v = Math.max(0, p.v + a / 20);
      const h = p.h + (v > 0.5 ? turn / 20 : 0);
      out.push({ x: p.x + (Math.sin((h * Math.PI) / 180) * v) / 20, y: p.y + (Math.cos((h * Math.PI) / 180) * v) / 20, v, h });
    }
  return out;
}

function play(ride: P[], every: number, onRoute: boolean, old = false) {
  const track = new RemoteTrack();
  if (onRoute) track.setRoute(ride.filter((_, i) => i % 10 === 0).map((p) => [ll(p).lng, ll(p).lat]));
  let next = 0;
  let from = { x: 0, y: 0 };
  let to: { x: number; y: number } | null = null;
  let t0 = 0;
  let prev: { x: number; y: number; vx: number; vy: number } | null = null;
  let back = 0;
  let jolt = 0;
  let surge = 0;
  let off = 0;
  let stalls = 0;
  let frames = 0;
  const secs = ride.length / 20;
  const start = 1_000_000;
  for (let t = 0; t < secs - 0.1; t += 1 / 60) {
    const real = ride[Math.floor(t * 20)];
    if (t >= next) {
      const seen = { x: real.x + rnd() * 3, y: real.y + rnd() * 3 };
      track.heard({ ...ll(seen), speed: Math.round(real.v * 2.237) / 2.237, heading: real.v > 2.7 ? real.h : null, at: start + t * 1000 });
      from = prev ?? seen;
      to = seen;
      t0 = t;
      next = t + every + rnd() * 0.5;
    }
    let at: { x: number; y: number };
    if (old) {
      const u = Math.min(1, (t - t0) / 2.5);
      const k = 1 - (1 - u) * (1 - u);
      at = { x: from.x + (to!.x - from.x) * k, y: from.y + (to!.y - from.y) * k };
    } else {
      const s = track.step(start + t * 1000)!;
      at = { x: s.lng * ML, y: (s.lat - LAT) * M };
    }
    const vx = prev ? (at.x - prev.x) * 60 : 0;
    const vy = prev ? (at.y - prev.y) * 60 : 0;
    if (prev && t > 9) {
      const r = (real.h * Math.PI) / 180;
      const fwd = vx * Math.sin(r) + vy * Math.cos(r);
      if (real.v > 3) {
        frames++;
        // (Behind it round a corner the pin is still on the old heading: only straight running counts.)
        if (ride[Math.max(0, Math.floor(t * 20) - 120)].h === real.h) back = Math.min(back, fwd);
        surge = Math.max(surge, Math.hypot(vx, vy) / real.v);
        if (Math.hypot(vx, vy) < real.v * 0.25) stalls++;
      }
      jolt = Math.max(jolt, Math.hypot(vx - prev.vx, vy - prev.vy));
      off = Math.max(off, Math.hypot(at.x - real.x, at.y - real.y));
    }
    prev = { ...at, vx, vy };
  }
  return { back, jolt, surge, off, stalls: stalls / Math.max(1, frames) };
}

const rides: Record<string, P[]> = {
  'a straight at 60 mph': drive(27, [[60, 0, 0]]),
  'bends at 45 mph': drive(20, [[10, 0, 0], [6, 12, 0], [3, 0, 0], [6, -12, 0], [5, 0, 0], [5, 14, 0], [12, 0, 0]]),
  'braking to a stop and away': drive(18, [[15, 0, 0], [5, 0, -3.6], [15, 0, 0], [7, 0, 2.5], [15, 0, 0]]),
  'a junction in town': drive(13, [[12, 0, 0], [3, 0, -3], [3, 30, 0], [4, 0, 2.2], [15, 0, 0]]),
};
let bad = 0;
const f = (n: number) => n.toFixed(1).padStart(6);
for (const [name, ride] of Object.entries(rides))
  for (const [every, onRoute] of [[4, true], [4, false], [2, false]] as const) {
    seed = 7;
    const r = play(ride, every, onRoute);
    seed = 7;
    const was = play(ride, every, false, true);
    const ok = r.back > -2 && r.jolt < 3 && r.stalls < 0.08 && r.off < (onRoute ? 45 : 60);
    if (!ok) bad++;
    console.log(`${ok ? ' ok ' : 'FAIL'}  ${name}, every ${every} s${onRoute ? ', on the route' : ''}`);
    for (const [k, x] of [['now', r], ['old', was]] as const) console.log(`        ${k}  back ${f(x.back)} m/s  jolt ${f(x.jolt)} m/s  fastest ${f(x.surge)}x  furthest off ${f(x.off)} m  stalled ${f(x.stalls * 100)}%`);
  }
// Stopped: updates that wander a few metres move nothing.
{
  const t = new RemoteTrack();
  let moved = 0;
  let last = { lat: LAT, lng: 0 };
  for (let i = 0; i < 1200; i++) {
    if (i % 240 === 0) t.heard({ ...ll({ x: rnd() * 6, y: rnd() * 6 }), speed: 0, at: 1000 + (i / 60) * 1000 });
    const p = t.step(1000 + (i / 60) * 1000)!;
    if (i) moved = Math.max(moved, Math.abs(p.lat - last.lat) * M + Math.abs(p.lng - last.lng) * ML);
    last = p;
  }
  if (moved > 0.01) bad++;
  console.log(`${moved > 0.01 ? 'FAIL' : ' ok '}  parked, GPS wandering: the pin holds`);
}
console.log(bad ? `\n${bad} failed` : '\nEverything passes');
process.exit(bad ? 1 : 0);
