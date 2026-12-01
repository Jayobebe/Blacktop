/**
 * npm run track:check — a ride's track packed for storage and read back, the ride
 * list kept, changed and made to fit a full phone, and a long flyover cut into parts.
 */
import type { GpsPoint, RideSession } from '../src/types/blacktop';

class Storage {
  map = new Map<string, string>();
  constructor(public room = 5_000_000) {}
  get length() { return this.map.size; }
  key(i: number) { return [...this.map.keys()][i] ?? null; }
  getItem(k: string) { return this.map.get(k) ?? null; }
  setItem(k: string, v: string) {
    let used = v.length;
    for (const [key, val] of this.map) if (key !== k) used += key.length + val.length;
    if (used > this.room) throw new Error('QuotaExceededError');
    this.map.set(k, v);
  }
  removeItem(k: string) { this.map.delete(k); }
}
const phone = (room?: number) => {
  const s = new Storage(room);
  (globalThis as { localStorage?: unknown }).localStorage = s;
  return s;
};
phone();

const codec = await import('../src/features/ride/lib/trackCodec');
const store = await import('../src/features/ride/lib/rideStore');
const fly = await import('../src/features/ride/lib/flyover');

let failed = 0;
const ok = (label: string, cond: boolean, extra = '') => {
  if (!cond) failed++;
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${label}${extra ? `  (${extra})` : ''}`);
};

/** A ride with bends and changes of pace, a fix a second. */
function ride(id: string, hours: number, startMs: number): RideSession {
  const pts: GpsPoint[] = [];
  let lat = 50.8;
  let lng = -0.14;
  let dir = 0.4;
  for (let i = 0; i < hours * 3600; i++) {
    dir += Math.sin(i / 37) * 0.04 + Math.sin(i / 211) * 0.02;
    const mph = 35 + 25 * Math.sin(i / 90);
    const m = mph * 0.447;
    lat += (Math.cos(dir) * m) / 111_320;
    lng += (Math.sin(dir) * m) / 70_000;
    pts.push({ lat: lat + Math.random() * 2e-5, lng: lng + Math.random() * 2e-5, speed: Math.round(mph), timestamp: startMs + i * 1000 + Math.floor(Math.random() * 40), leanAngle: Math.round(20 * Math.sin(i / 37)) });
  }
  const lean = Array.from({ length: hours * 36_000 }, (_, i) => ({ angle: Math.round(25 * Math.sin(i / 300)), timestamp: startMs + i * 100 }));
  const g = lean.map((s, i) => ({ g: 1 + Math.abs(Math.sin(i / 77)) * 0.4 + (i === 5000 ? 3 : 0), timestamp: s.timestamp }));
  return {
    id, startedAt: new Date(startMs).toISOString(), endedAt: new Date(startMs + hours * 3.6e6).toISOString(), isConvoyRide: false, distance: hours * 35, duration: hours * 3600,
    averageSpeed: 35, maxSpeed: 60, maxLeanLeft: 25, maxLeanRight: 25, gpsPoints: pts, leanSamples: lean, gForceSamples: g,
  };
}
const top = (s: { g: number }[]) => s.reduce((m, x) => Math.max(m, x.g), 0);
const near = (a: GpsPoint, b: GpsPoint) => Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lng - b.lng) < 1e-6 && a.timestamp === b.timestamp && Math.abs(a.speed - b.speed) < 0.06 && Math.abs((a.leanAngle ?? 0) - (b.leanAngle ?? 0)) < 0.06;

const four = ride('four', 4, Date.UTC(2026, 10, 1, 9));
const text = codec.packPoints(four.gpsPoints)!;
const back = codec.unpackPoints(text);
ok('every fix comes back', back.length === four.gpsPoints.length && back.every((p, i) => near(p, four.gpsPoints[i])));
ok('four hours of fixes are under 200 KB', text.length < 200_000, `${Math.round(text.length / 1000)} KB, as JSON ${Math.round(JSON.stringify(four.gpsPoints).length / 1000)} KB`);
ok('nothing needs escaping', JSON.stringify(text).length === text.length + 2);
ok('a fix with no position is kept as it is', codec.packPoints([{ lat: NaN, lng: 0, speed: 0, timestamp: 1 }]) === null);
const south: GpsPoint[] = [{ lat: -33.9, lng: 151.2, speed: 0, timestamp: 5 }, { lat: -33.9001, lng: -179.99999, speed: 12.3, timestamp: 1e6, leanAngle: -44.4 }];
ok('the other hemispheres, and a jump', codec.unpackPoints(codec.packPoints(south)!).every((p, i) => near(p, south[i])));
const gs = codec.unpackG(codec.packG(codec.keepPeaks(four.gForceSamples!, 7200, (s) => s.g)));
ok('thinned samples keep the peak', gs.length === 7200 && Math.abs(top(gs) - top(four.gForceSamples!)) < 0.011);
const match = four.gpsPoints.map((p, i) => (i % 3 ? ([p.lat + 3e-5, p.lng - 2e-5] as [number, number]) : (0 as const)));
const matched = codec.unpackMatch(codec.packMatch(match, four.gpsPoints)!, back);
ok('points on their roads come back', matched.length === match.length && matched.every((m, i) => (m === 0 ? match[i] === 0 : match[i] !== 0 && Math.abs(m[0] - (match[i] as number[])[0]) < 2e-6 && Math.abs(m[1] - (match[i] as number[])[1]) < 2e-6)));
const thin = codec.simplifyPoints(four.gpsPoints, 4, 20_000);
ok('a simplified line is shorter and keeps its ends', thin.length < four.gpsPoints.length / 2 && thin[0] === four.gpsPoints[0] && thin[thin.length - 1] === four.gpsPoints[four.gpsPoints.length - 1], `${thin.length} of ${four.gpsPoints.length}`);

// ── The list ──
ok('a four-hour ride is saved whole', store.writeRidesMakingRoom([four], 'four'));
ok('and read back whole', store.readRides()[0].gpsPoints.length === four.gpsPoints.length && store.readRides()[0].gpsPoints.every((p, i) => near(p, four.gpsPoints[i])));
const before = localStorage.getItem('blacktop_rides')!;
store.writeRides(store.readRides().map((r) => ({ ...r, name: 'To Wales' })));
const pk = (s: string) => JSON.stringify(JSON.parse(s)[0].pk);
ok('renaming leaves the track as it was', pk(localStorage.getItem('blacktop_rides')!) === pk(before) && store.readRides()[0].name === 'To Wales');
store.writeRides(store.readRides().map((r) => ({ ...r, roadMatch: match })));
ok('a ride keeps the points on its roads', store.readRides()[0].roadMatch?.length === match.length);
// Old rides, as plain JSON.
phone().map.set('blacktop_rides', JSON.stringify([{ ...ride('old', 0.2, Date.UTC(2026, 1, 1)), leanSamples: [], gForceSamples: [] }]));
store.clearRides();
localStorage.setItem('blacktop_rides', JSON.stringify([{ ...ride('old', 0.2, Date.UTC(2026, 1, 1)), leanSamples: [], gForceSamples: [] }]));
const oldSize = localStorage.getItem('blacktop_rides')!.length;
store.packOldRides();
ok('an old ride is packed and still whole', localStorage.getItem('blacktop_rides')!.length < oldSize / 5 && store.readRides()[0].gpsPoints.length === 720);

// A phone that fills: long rides until there's no room, the newest always whole or near it.
phone(5_000_000);
store.clearRides();
let saved = true;
let detail = 1;
for (let i = 0; i < 40 && saved; i++) {
  const r = ride(`r${i}`, 4, Date.UTC(2026, 0, 1) + i * 864e5);
  saved = store.writeRidesMakingRoom([r, ...store.readRides()], r.id);
  detail = Math.min(detail, (store.readRides()[0].gpsPoints.length || 0) / r.gpsPoints.length);
}
ok('forty four-hour rides all fit (160 hours)', saved && store.readRides().length === 40);
ok('the newest is always kept whole', detail === 1, `${Math.round(detail * 100)}%`);
const oldest = store.readRides()[39].gpsPoints.length;
ok('the oldest still has its line', oldest > 100, `${oldest} fixes`);

// ── Flyover parts ──
const parts = fly.flyoverParts(four.gpsPoints);
ok('four hours is sixteen parts', parts.length === 16);
ok('each starts where the last ended', parts.every((p, i) => !i || p[0] === parts[i - 1][1]));
ok('a short ride is one', fly.flyoverParts(ride('s', 0.25, 0).gpsPoints).length === 1);
const A = fly.buildFlyoverFrames(four.gpsPoints, { durationSec: 30, from: parts[3][0], to: parts[3][1] });
const B = fly.buildFlyoverFrames(four.gpsPoints, { durationSec: 30, from: parts[4][0], to: parts[4][1] });
const a = A[A.length - 1];
const b = B[0];
const spin = Math.abs(((((a.bearing - b.bearing) % 360) + 540) % 360) - 180);
ok('parts join: the place, the clock and the camera', Math.abs(a.lat - b.lat) < 1e-9 && a.elapsed === b.elapsed && spin < 2, `camera ${spin.toFixed(2)} degrees apart`);
ok('a part counts from the start of the ride', Math.abs(B[0].elapsed - 4 * 900) < 2 && B[0].distance > 10);

console.log(failed ? `${failed} failed` : 'all good');
process.exit(failed ? 1 : 0);
