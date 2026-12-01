// The planner: who owes who, when a break is suggested, a route's days, and the link that carries a plan.
// Also where a photo belongs on a ride.  npm run planner:check
import { BreakWatch, BREAK_MS } from '../src/features/planner/lib/breakWatch.ts';
import { balances, settle } from '../src/features/planner/lib/settle.ts';
import { dateOfDay, planLink, readPlanLink, routeDays, routeToday } from '../src/features/planner/lib/routeDays.ts';
import { exifTime, placeOnRide, readExif } from '../src/features/ride/lib/photoTime.ts';

let bad = 0;
const ok = (what: string, yes: boolean, got?: unknown) => {
  if (!yes) bad++;
  console.log(yes ? 'ok  ' : 'FAIL', what, yes || got === undefined ? '' : JSON.stringify(got));
};

// ---- Who owes who
ok('two people, one cost', JSON.stringify(settle(2, [{ amount: 10, by: 0, for: [] }])) === '[{"from":1,"to":0,"amount":5}]');
ok('square already', settle(2, [{ amount: 10, by: 0, for: [] }, { amount: 10, by: 1, for: [] }]).length === 0);
let drift = 0;
for (let run = 0; run < 500; run++) {
  const n = 2 + (run % 6);
  const costs = Array.from({ length: 1 + (run % 9) }, (_, k) => ({ amount: Math.round(Math.random() * 20000) / 100, by: (run + k) % n, for: k % 3 ? [] : [0, (k + 1) % n].filter((x, i, a) => a.indexOf(x) === i) }));
  const b = balances(n, costs);
  if (b.reduce((a, x) => a + x, 0) !== 0) drift++;
  for (const p of settle(n, costs)) {
    b[p.from] += Math.round(p.amount * 100);
    b[p.to] -= Math.round(p.amount * 100);
  }
  if (b.some((x) => x !== 0)) drift++;
  if (settle(n, costs).length > n - 1) drift++;
}
ok('500 made-up trips come out square to the penny, in n-1 payments at most', drift === 0, drift);

// ---- Breaks: a reading every ten seconds
const MIN = 60_000;
function ride(w: BreakWatch, minutes: number, mph: number, from: number): { at: number; asked: number[] } {
  const asked: number[] = [];
  let t = from;
  for (let i = 0; i < minutes * 6; i++) {
    t += 10_000;
    if (w.feed(t, mph)) asked.push(Math.round((t - from) / MIN));
  }
  return { at: t, asked };
}
{
  const w = new BreakWatch(90 * MIN);
  ok('ninety minutes asks at ninety', JSON.stringify(ride(w, 100, 50, 0).asked) === '[90]');
}
{
  const w = new BreakWatch(60 * MIN);
  const a = ride(w, 50, 50, 0);
  const stop = ride(w, 12, 0, a.at);
  const b = ride(w, 50, 50, stop.at);
  ok('a twelve-minute stop starts it again', a.asked.length === 0 && b.asked.length === 0);
  const lights = ride(w, 3, 0, b.at);
  ok('a three-minute one does not', ride(w, 15, 50, lights.at).asked.length === 1);
}
{
  const w = new BreakWatch(60 * MIN);
  ok('never asked standing still', ride(w, 59, 50, 0).asked.length === 0 && !w.feed(59 * MIN + 10_000, 0));
}
{
  const w = new BreakWatch(60 * MIN);
  const a = ride(w, 61, 50, 0);
  w.snooze(a.at);
  ok('not yet means twenty minutes', JSON.stringify(ride(w, 25, 50, a.at).asked) === '[20]');
}
{
  const w = new BreakWatch(90 * MIN);
  w.today = 5 * 3_600_000;
  ok('late in a long day it comes sooner', ride(w, 70, 50, 0).asked[0] === 60);
}
{
  const w = new BreakWatch(60 * MIN);
  const a = ride(w, 50, 50, 0);
  w.rode(BREAK_MS + 1);
  ok('a break between two rides counts', ride(w, 50, 50, a.at + 30 * MIN).asked.length === 0);
}
{
  const w = new BreakWatch(60 * MIN);
  const a = ride(w, 50, 50, 0);
  ok('the app away for an hour mid-ride adds nothing', !w.feed(a.at + 60 * MIN, 50) && w.since < 51 * MIN);
}

// ---- Days
const p = (name: string, night = false) => ({ lat: 52 + name.length / 10, lng: -3, name, ...(night ? { night: { phone: '+44 1', website: 'https://x.example' } } : {}) });
const way = { name: 'Wales', from: p('Home'), via: [p('Cafe'), p('Bunkhouse', true), p('Pass'), p('Camp', true)], to: p('Homeagain'), distanceMeters: 600_000, durationSeconds: 36_000, dayTotals: [[200_000, 12_000], [100_000, 9_000], [300_000, 15_000]] as Array<[number, number]> };
const days = routeDays(way);
ok('two nights make three days', days.length === 3 && days.map((d) => d.stops).join() === '1,1,0' && days[1].from.name === 'Bunkhouse' && days[2].meters === 300_000, days);
ok('no nights is one day, the whole way', routeDays({ ...way, via: [p('Cafe')] })[0].meters === 600_000);
ok('dates run on over a month end', dateOfDay('2027-01-30', 3) === '2027-02-02' && dateOfDay('2027-03-27', 2) === '2027-03-29');
ok('today is its second day', routeToday([{ ...way, id: 'r', createdAt: '', start: '2027-05-01' }], '2027-05-02')?.day === 1 && routeToday([{ ...way, id: 'r', createdAt: '', start: '2027-05-01' }], '2027-05-04') === null);
const link = await planLink({ ...way, start: '2027-05-01', via: [{ ...way.via[0], shape: [{ lat: 52.5, lng: -3.2 }] }, ...way.via.slice(1)] }, 'https://blacktoplive.com');
const back = await readPlanLink(link.slice(link.indexOf('#')));
ok('a plan goes through its link whole', back?.name === 'Wales' && back.via?.length === 4 && back.via[1].night?.website === 'https://x.example' && back.via[0].shape?.[0].lng === -3.2 && back.start === '2027-05-01' && back.to.name === 'Homeagain', back);
ok('a link stays a link\'s length', link.length < 700, link.length);
const pack = async (o: unknown) => {
  const bytes = new Uint8Array(await new Response(new Blob([JSON.stringify(o)]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
  return '#' + Buffer.from(bytes).toString('base64url');
};
ok('nonsense is not a plan', (await readPlanLink('#abcdefghijkl')) === null && (await readPlanLink(await pack({ v: 1, n: 'x', p: [[999, 0, 'a', 0], [1, 1, 'b', 0]] }))) === null);
const evil = await readPlanLink(await pack({ v: 1, n: 'x', p: [[1, 1, 'a', 0], [2, 2, 'b', ['1', 'javascript:alert(1)']], [3, 3, 'c', 0]] }));
ok('only a web address comes through', !!evil && evil.via?.[0].night !== undefined && !evil.via[0].night!.website);

// ---- Photos
ok('a camera time with its offset', exifTime('2026:08:01 14:32:10', '+02:00') === Date.parse('2026-08-01T12:32:10Z'));
ok('not a time', exifTime('0000:00:00 00:00:00') === null && exifTime('yesterday') === null);
const track = Array.from({ length: 61 }, (_, i) => ({ lat: 53 + i * 0.001, lng: -2, timestamp: 1_000_000 + i * 60_000 }));
ok('by when it was taken', placeOnRide({ at: 1_000_000 + 30 * 60_000, lat: null, lng: null }, track) === 1_000_000 + 30 * 60_000);
ok('just after the end is the end', placeOnRide({ at: 1_000_000 + 65 * 60_000, lat: null, lng: null }, track) === 1_000_000 + 60 * 60_000);
ok('another day, but on the road', placeOnRide({ at: 9e12, lat: 53.02, lng: -2.0005 }, track) === 1_000_000 + 20 * 60_000);
ok('another day, somewhere else', placeOnRide({ at: 9e12, lat: 50, lng: 0 }, track) === null);
// A made-up JPEG header: little-endian TIFF, ExifIFD with DateTimeOriginal and its offset, GPS.
{
  const b = new ArrayBuffer(400);
  const v = new DataView(b);
  const put = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  put(20, 'Exif\0\0');
  const T = 26;
  put(T, 'II');
  v.setUint16(T + 2, 42, true);
  v.setUint32(T + 4, 8, true);
  const entry = (o: number, tag: number, type: number, count: number, val: number) => {
    v.setUint16(T + o, tag, true);
    v.setUint16(T + o + 2, type, true);
    v.setUint32(T + o + 4, count, true);
    v.setUint32(T + o + 8, val, true);
  };
  v.setUint16(T + 8, 2, true);
  entry(10, 0x8769, 4, 1, 50);
  entry(22, 0x8825, 4, 1, 100);
  v.setUint16(T + 50, 2, true);
  entry(52, 0x9003, 2, 20, 180);
  entry(64, 0x9011, 2, 7, 210);
  put(T + 180, '2026:08:01 14:32:10\0');
  put(T + 210, '+01:00\0');
  v.setUint16(T + 100, 4, true);
  entry(102, 1, 2, 2, 'N'.charCodeAt(0));
  entry(114, 2, 5, 3, 230);
  entry(126, 3, 2, 2, 'W'.charCodeAt(0));
  entry(138, 4, 5, 3, 254);
  [53, 30, 0, 2, 15, 0].forEach((n, i) => {
    v.setUint32(T + 230 + i * 8, n, true);
    v.setUint32(T + 234 + i * 8, 1, true);
  });
  const f = readExif(b);
  ok('read out of a picture: when', f.at === Date.parse('2026-08-01T13:32:10Z'), f);
  ok('read out of a picture: where', f.lat === 53.5 && f.lng === -2.25, f);
  ok('a picture that says nothing', readExif(new ArrayBuffer(64)).at === null);
}
console.log(bad ? `${bad} failed` : 'all ok');
process.exit(bad ? 1 : 0);
