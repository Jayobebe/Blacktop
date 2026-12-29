// npm run parts:check — a part's story (src/features/garage/lib/partStory.ts): made-up rides on a made-up bike,
// each counted for the parts that were on it that day and no others, across a tyre change, a hand-over, burned
// rides with no corners counted, a track day in two goes, and the odometer worked out for a day gone by.
import type { Part } from '../src/features/garage/lib/ledger';
import { kmADay, odometerOn, partStory, partsWithPast, wornBy, type StoryRide } from '../src/features/garage/lib/partStory';

let failed = 0;
const check = (name: string, ok: boolean, detail: unknown = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail !== '' ? `  (${detail})` : ''}`);
  if (!ok) failed++;
};
const near = (a: number, b: number, by = 0.5) => Math.abs(a - b) <= by;
const DAY = 86_400_000;
const NOW = new Date(2026, 5, 30, 12).getTime();
const ago = (d: number) => NOW - d * DAY;
const KM = 1.609344;

// Forty rides of 50 miles, one every three days, 6 lefts and 4 rights each; the odometer began at 1,000 km.
const rides: StoryRide[] = Array.from({ length: 40 }, (_, i) => ({ at: ago(i * 3 + 1), distance: 50, corners: { left: 6, right: 4 } }));
const odo = 1000 + 40 * 50 * KM;
const old: Part = { id: 'a', kind: 'tyre_rear', name: 'First', fittedAt: ago(200), fittedKm: 1000, replacedAt: ago(60), replacedKm: odometerOn(ago(60), rides, odo) };
const now: Part = { id: 'b', kind: 'tyre_rear', name: 'Second', fittedAt: ago(60), fittedKm: old.replacedKm!, lifeKm: 5000 };
const front: Part = { id: 'c', kind: 'tyre_front', name: 'Front', fittedAt: ago(200), fittedKm: 1000 };
const parts = [old, now, front];
const [a, b, c] = parts.map((p) => partStory(p, parts, rides, odo, NOW));

check('every ride is on one rear tyre or the other', a.rides + b.rides === 40 && a.rides === 20, `${a.rides} and ${b.rides}`);
check('and all of them on the front', c.rides === 40 && c.left === 240 && c.right === 160);
check('the distance is the odometer between fitting and replacing', near(a.km, 20 * 50 * KM) && near(b.km, 20 * 50 * KM), `${a.km.toFixed(0)} and ${b.km.toFixed(0)} km`);
check('corners each way', b.left === 120 && b.right === 80);
check('the last one is the last of its kind', b.last?.name === 'First' && near(b.last.km, a.km) && a.last === null && c.last === null);

const pace = kmADay(rides, NOW);
check('the pace is the last 60 days', near(pace, (20 * 50 * KM) / 60, 0.1), pace.toFixed(1));
check('worn when the rest of its life is ridden', near((b.wornBy! - NOW) / DAY, (5000 - b.km) / pace, 0.1), `${((b.wornBy! - NOW) / DAY).toFixed(0)} days`);
check('no date without a life, once replaced, past it, or parked up', [wornBy(front, odo, pace, NOW), wornBy({ ...old, lifeKm: 9000 }, odo, pace, NOW), wornBy({ ...now, lifeKm: 100 }, odo, pace, NOW), wornBy(now, odo, 0.1, NOW)].every((x) => x === null));

const track: StoryRide[] = [
  { at: ago(10) - 3 * 3_600_000, distance: 20, corners: { left: 90, right: 200 }, track: { trackName: 'Brands Hatch Indy', laps: 18 } },
  { at: ago(10), distance: 18, corners: { left: 80, right: 180 }, track: { trackName: 'Brands Hatch Indy', laps: 16 } },
  { at: ago(30), distance: 40, corners: { left: 100, right: 90 }, track: { trackName: 'Cadwell Park', laps: 20 } },
];
const t = partStory(now, parts, [...rides, ...track], odo, NOW);
check('two goes in a day are one track day', t.trackDays === 2 && t.laps === 54, `${t.trackDays} days, ${t.laps} laps`);
check('circuits by laps', t.circuits.join() === 'Brands Hatch Indy,Cadwell Park');

const burned = partStory(front, parts, rides.map((r, i) => (i < 30 ? r : { ...r, corners: null })), odo, NOW);
check('a ride whose track had gone still counts, and says so', burned.rides === 40 && burned.uncounted === 10 && burned.left === 180);

// Handed over: the new keeper has none of those rides, and adds their own.
const given = partsWithPast({ fills: [], costs: [], parts }, [...rides, ...track], odo);
const after = partStory(given[1], given, [{ at: NOW + DAY, distance: 10, corners: { left: 1, right: 2 } }], odo + 10 * KM, NOW + 2 * DAY);
check('a hand-over carries what it had done', after.rides === t.rides + 1 && after.left === t.left + 1 && after.right === t.right + 2 && after.laps === t.laps && near(after.km, t.km + 10 * KM));
check('the odometer on a day gone by', near(odometerOn(ago(31), rides, odo), odo - 11 * 50 * KM) && odometerOn(0, rides, 100) === 0, odometerOn(ago(31), rides, odo).toFixed(0));

console.log(failed ? `\n${failed} failed` : '\nAll passed');
process.exit(failed ? 1 : 0);
