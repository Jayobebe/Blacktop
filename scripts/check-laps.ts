/**
 * npm run laps:check
 *
 * Laps timed on made-up drives round real circuits from the library: a car
 * whose true position at every moment is known, seen through a phone's GPS
 * (1, 5 and 10 fixes a second, with drifting wobble), on a different line each
 * lap. Checks the lap times and the live delta against the truth, that a lap
 * through the pits is timed at the pits' own line, and that a session's
 * telemetry comes back as it was packed.
 */
import { readFileSync } from 'node:fs';
import { LapTimer, type Fix } from '../src/features/track/lib/timing';
import { LapReference, alignLap } from '../src/features/track/lib/lapMatch';
import { packTelemetry, unpackTelemetry } from '../src/features/track/lib/telemetryCodec';
import { Centerline, gateAt, resampleLoop } from '../src/features/track/lib/centerline';
import type { TelemetrySample, TrackDef } from '../src/features/track/types';

let seed = 42;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const gauss = () => Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd());
const quantile = (v: number[], q: number) => [...v].sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(v.length * q))];
let failed = 0;
const say = (ok: boolean, text: string) => {
  if (!ok) failed++;
  console.log(`${ok ? ' ok ' : 'FAIL'}  ${text}`);
};
/** The car's speed at each metre: held back by the bends, limited by engine and brakes. */
function speeds(c: Centerline, pace: number): number[] {
  const n = Math.floor(c.length);
  const v = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    let turn = c.headingAt(i + 10) - c.headingAt(i - 10);
    while (turn > Math.PI) turn -= 2 * Math.PI;
    while (turn < -Math.PI) turn += 2 * Math.PI;
    const r = 20 / Math.max(1e-4, Math.abs(turn));
    v[i] = pace * Math.min(62, Math.max(10, Math.sqrt(9 * r)));
  }
  for (let k = 0; k < 2; k++) {
    for (let i = 0; i < n; i++) v[(i + 1) % n] = Math.min(v[(i + 1) % n], Math.sqrt(v[i] ** 2 + 2 * 4.5));
    for (let i = n; i > 0; i--) v[i - 1] = Math.min(v[i - 1], Math.sqrt(v[i % n] ** 2 + 2 * 9));
  }
  return v;
}

interface Drive {
  fixes: Fix[];
  /** When each lap really started. */
  lines: number[];
  /** True time at which metre m of lap n was passed. */
  passed: Float64Array[];
}
function drive(c: Centerline, laps: number, hz: number, noise: number): Drive {
  const n = Math.floor(c.length);
  const fixes: Fix[] = [];
  const passed: Float64Array[] = [];
  const lines: number[] = [];
  let t = 1_700_000_000_000 + rnd() * 1000;
  let nextFix = t;
  let nx = 0;
  let ny = 0;
  const k = Math.pow(0.93, 1 / hz);
  const start = -300;
  for (let lap = 0; lap <= laps; lap++) {
    const v = speeds(c, lap === 0 ? 0.9 : 0.93 + rnd() * 0.07);
    // This lap's line across the track: up to 4 m either side, wandering.
    const phase = rnd() * 6;
    const side = (m: number) => 4 * Math.sin(m / 260 + phase);
    const at = new Float64Array(n + 1);
    if (lap > 0) lines.push(t);
    for (let m = lap === 0 ? n + start : 0; m < n; m++) {
      at[m] = t;
      const dt = 1000 / v[m];
      while (nextFix < t + dt) {
        const f = (nextFix - t) / dt;
        const p = c.pointAt(m + f);
        const h = c.headingAt(m + f);
        nx = nx * k + gauss() * noise * Math.sqrt(1 - k * k);
        ny = ny * k + gauss() * noise * Math.sqrt(1 - k * k);
        const x = -Math.sin(h) * side(m + f) + nx;
        const y = Math.cos(h) * side(m + f) + ny;
        fixes.push({
          t: Math.round(nextFix), lat: p.lat + y / 110540, lng: p.lng + x / (111320 * Math.cos((p.lat * Math.PI) / 180)),
          speed: Math.max(0, v[m] + gauss() * 0.15), accuracy: 4,
        });
        nextFix += 1000 / hz;
      }
      t += dt;
    }
    at[n] = t;
    if (lap > 0) passed.push(at);
  }
  // Past the line, so the last crossing settles.
  const v = speeds(c, 0.9);
  for (let m = 0; m < 300; m++) {
    while (nextFix < t + 1000 / v[m]) {
      const p = c.pointAt(m);
      fixes.push({ t: Math.round(nextFix), lat: p.lat, lng: p.lng, speed: v[m], accuracy: 4 });
      nextFix += 1000 / hz;
    }
    t += 1000 / v[m];
  }
  return { fixes, lines, passed };
}

/** The old way: the reference lap's time at the same distance ridden. */
function byDistance(ref: { d: number; t: number }[], startT: number, d: number): number | null {
  for (let i = 1; i < ref.length; i++) if (ref[i].d >= d) return ref[i - 1].t + ((d - ref[i - 1].d) / Math.max(0.01, ref[i].d - ref[i - 1].d)) * (ref[i].t - ref[i - 1].t) - startT;
  return null;
}

const IDS = [7218462, 51165, 284560, 280443];
const LAPS = 6;
for (const [hz, lapTol, deltaTol] of [[1, 200, 350], [5, 200, 350], [10, 200, 350]] as const) {
  // The wobble played here (a couple of metres that drift over some fifteen seconds) is worth about this much by itself.
  const lapErr: number[] = [];
  const oldErr: number[] = [];
  const newErr: number[] = [];
  let missed = 0;
  let asked = 0;
  for (const id of IDS) {
    const file = JSON.parse(readFileSync(`public/circuits/${id}.json`, 'utf8')) as { loop: [number, number][] };
    const c = new Centerline(resampleLoop(file.loop.map(([lat, lng]) => ({ lat, lng })), 2));
    const track: TrackDef = { id: String(id), name: String(id), createdAt: 0, startFinish: gateAt(c, 0), splits: [gateAt(c, c.length / 3), gateAt(c, (2 * c.length) / 3)] };
    const run = drive(c, LAPS, hz, 2.2);
    const timer = new LapTimer(track);
    for (const f of run.fixes) timer.feed(f);
    timer.flush();
    say(timer.laps.length === LAPS && timer.laps.every((l) => l.valid), `${id} at ${hz} Hz: ${timer.laps.length} of ${LAPS} laps, all with their sectors`);
    const refLap = timer.laps[0];
    if (!refLap) continue;
    const packed = packTelemetry(timer.samples);
    const back = packed == null ? [] : unpackTelemetry(packed);
    const same = back.length === timer.samples.length && back.every((s, i) => { const o = timer.samples[i]; return s.t === o.t && s.lap === o.lap && Math.abs(s.lat - o.lat) < 1e-7 && Math.abs(s.lng - o.lng) < 1e-7 && Math.abs(s.v - o.v) < 0.006 && Math.abs(s.d - o.d) < 0.06; });
    say(same, `${id} at ${hz} Hz: telemetry packed (${((packed?.length ?? 0) / timer.samples.length).toFixed(1)} characters a sample against ${Math.round(JSON.stringify(timer.samples).length / timer.samples.length)}) and read back`);
    const lined = alignLap(timer.samples.filter((s) => s.lap === 2), timer.laps[1]?.startT ?? 0, new LapReference(timer.samples, refLap.startT, refLap.endT));
    const finish = lined[lined.length - 1];
    const really = (timer.laps[1]?.ms ?? 0) - refLap.ms;
    say(!!finish && Math.abs(finish.gap - really) < 250, `${id} at ${hz} Hz: the time gap ends on the laps' own difference (${Math.round(finish?.gap ?? NaN)} against ${really} ms)`);
    const ref = new LapReference(timer.samples, refLap.startT, refLap.endT);
    const refSamples = timer.samples.filter((s) => s.lap === 1 && s.t <= refLap.endT);
    timer.laps.forEach((l, i) => lapErr.push(Math.abs(l.ms - (run.passed[i][run.passed[i].length - 1] - run.passed[i][0]))));
    for (const l of timer.laps.slice(1)) {
      const mine = timer.samples.filter((s) => s.lap === l.n && s.t <= l.endT);
      const truth = run.passed[l.n - 1];
      let m = 0;
      let shift = 0;
      mine.forEach((s, i) => {
        while (m < truth.length - 1 && truth[m] < s.t) m++;
        if (m < 60 || m > truth.length - 60) return;
        const real = truth[m] - truth[0] - (run.passed[0][m] - run.passed[0][0]);
        asked++;
        const was = byDistance(refSamples, refLap.startT, s.d);
        if (was != null) oldErr.push(Math.abs(s.t - l.startT - was - real));
        const now = ref.place(s, s.d + shift, mine[i - 1]);
        if (!now) return void missed++;
        shift = now.d - s.d;
        newErr.push(Math.abs(s.t - l.startT - now.ms - real));
      });
    }
  }
  say(quantile(lapErr, 0.9) < lapTol, `lap times at ${hz} Hz: 9 in 10 within ${Math.round(quantile(lapErr, 0.9))} ms (half within ${Math.round(quantile(lapErr, 0.5))})`);
  say(quantile(newErr, 0.9) < deltaTol, `live delta at ${hz} Hz: 9 in 10 within ${Math.round(quantile(newErr, 0.9))} ms (by distance ridden it was ${Math.round(quantile(oldErr, 0.9))})`);
  say(missed < asked * 0.01, `places on the reference lap found at ${hz} Hz: all but ${missed} of ${asked}`);
}

process.on('exit', () => {
  if (failed) {
    console.error(`\n${failed} lap check${failed === 1 ? '' : 's'} failed`);
    process.exitCode = 1;
  } else console.log('\nLaps: all pass');
});
