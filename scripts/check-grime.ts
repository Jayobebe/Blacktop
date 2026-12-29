// npm run grime:check — the living garage (src/features/garage/lib/grimeMaths.ts): made-up rides and weather, and
// what they leave on a vehicle: nothing from nothing, rain leaves spray, warm days bugs, cold wet ones salt, a wash
// clears it, more riding never makes it cleaner of what it's in, and speed isn't in it at all.
import { CLEAN, filth, grimeOf, grimeTotal, onIt, weatherFrom, type GrimeRide } from '../src/features/garage/lib/grimeMaths';

let failed = 0;
const check = (name: string, ok: boolean, detail: unknown = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail !== '' ? `  (${detail})` : ''}`);
  if (!ok) failed++;
};
const rides = (n: number, distance: number, weather: GrimeRide['weather']): GrimeRide[] => Array.from({ length: n }, (_, i) => ({ at: 1000 + i, distance, weather }));
const text = (g: object) => Object.entries(g).map(([k, v]) => `${k} ${(v as number).toFixed(2)}`).join(', ');
const dry = { wet: 0, temp: 8 };
const summer = { wet: 0, temp: 22 };
const rain = { wet: 1, temp: 10 };
const winter = { wet: 0.8, temp: 1 };

check('no rides, nothing on it', filth(grimeOf([], 0)) === 0 && grimeTotal(CLEAN) === 0);
const one = grimeOf(rides(1, 15, dry), 0);
check('a short dry ride leaves it clean', filth(one) === 0, text(one));
const week = grimeOf(rides(4, 30, dry), 0);
check('a dry week leaves dust and only dust', filth(week) === 1 && onIt(week).join() === 'dust', text(week));
const wet = grimeOf(rides(2, 40, rain), 0);
check('two wet rides leave it dirty with spray', filth(wet) >= 2 && onIt(wet)[0] === 'spray', text(wet));
const hot = grimeOf(rides(5, 60, summer), 0);
check('summer rides bring bugs home', hot.bugs > 0.5 && hot.salt === 0 && hot.spray === 0, text(hot));
const cold = grimeOf(rides(4, 40, winter), 0);
check('winter rides bring salt, and no bugs', cold.salt > 0.6 && cold.bugs === 0 && filth(cold) === 3, text(cold));
check('weather not known: dust only', onIt(grimeOf(rides(9, 40, null), 0)).join() === 'dust');
const all = [...rides(3, 50, rain), ...rides(3, 50, summer)];
check('a wash clears what came before it', filth(grimeOf(all, 5000)) === 0 && filth(grimeOf(all, 0)) > 1);
check('only rides after the wash count', JSON.stringify(grimeOf([...all, { at: 9000, distance: 30, weather: rain }], 5000)) === JSON.stringify(grimeOf([{ at: 9000, distance: 30, weather: rain }], 0)));
let grew = true;
let before = 0;
for (let n = 1; n < 40; n++) {
  const t = grimeTotal(grimeOf(rides(n, 25, winter), 0));
  if (t < before) grew = false;
  before = t;
}
check('more of the same never makes it cleaner, and it levels off', grew && before <= 1, before.toFixed(2));
check('rain takes dust off', grimeOf([...rides(6, 60, dry), { at: 2000, distance: 20, weather: rain }], 0).dust < grimeOf(rides(6, 60, dry), 0).dust);
check('a bicycle gets dirty in fewer miles', filth(grimeOf(rides(2, 15, rain), 0, false)) > filth(grimeOf(rides(2, 15, rain), 0, true)));
const mixed = all.map((r, i) => ({ ...r, at: 1000 + i }));
check('the order the rides are given in changes nothing', JSON.stringify(grimeOf([...mixed].reverse(), 0)) === JSON.stringify(grimeOf(mixed, 0)));

const H = 3_600_000;
const hours = [0, 0, 1.2, 0, 0, 0].map((mm, i) => ({ at: i * H, temp: 10 + i, rain: mm }));
check('dry hours are dry', weatherFrom(hours, 0, 1.5 * H)?.wet === 0);
check('the hour after rain is still wet', weatherFrom(hours, 3.2 * H, 3.8 * H)?.wet === 1);
check('half a ride in rain is half wet', weatherFrom(hours, 0.1 * H, 3.9 * H)?.wet === 0.5, weatherFrom(hours, 0.1 * H, 3.9 * H)?.wet);
check('no figures, no weather', weatherFrom(hours.map((h) => ({ ...h, rain: null })), 0, H) === null && weatherFrom([], 0, H) === null);

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log('\nAll passed');
