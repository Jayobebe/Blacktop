// npm run climbs:check — climbs and steep descents (src/lib/climbs.ts) found in made-up height
// profiles: flat roads with the tiles' noise, a real climb, a steep descent, rolling hills that
// aren't climbs, a bridge over a valley and a tunnel under a hill (the tiles' ground, not the road),
// a climb with a dip in it, and the gain / loss / highest point of each.
import { cleanProfile, findClimbs, summarise, thinProfile, type Profile } from '../src/lib/climbs';

let failed = 0;
const check = (name: string, ok: boolean, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failed++;
};

let seed = 11;
const noise = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280) - 0.5;
const STEP = 40;
/** A profile from a height function of metres along, with ±`wobble` m of tile noise. */
const make = (km: number, f: (m: number) => number, wobble = 3): Profile => ({
  step: STEP,
  ele: Array.from({ length: Math.round((km * 1000) / STEP) + 1 }, (_, i) => f(i * STEP) + noise() * 2 * wobble),
});
const ramp = (m: number, a: number, b: number, from: number, to: number) => (m <= a ? from : m >= b ? to : from + ((to - from) * (m - a)) / (b - a));
const say = (p: Profile) => findClimbs(p).map((c) => `${c.kind} ${Math.round(c.start)}–${Math.round(c.end)} m, ${c.gain} m at ${c.avg} % (max ${c.max} %)`).join('; ') || 'none';

// Flat with noise: nothing.
{
  const p = make(20, () => 50, 4);
  check('a flat road with 4 m of tile noise has no climbs', findClimbs(p).length === 0, say(p));
  const s = summarise(cleanProfile(p))!;
  check('…and climbs next to nothing', s.gain < 15, `${s.gain} m`);
}

// A 3 km climb at 6 %: one climb, about 180 m, about 6 %.
{
  const p = make(10, (m) => ramp(m, 2000, 5000, 100, 280));
  const c = findClimbs(p);
  check('a 3 km climb at 6 % is one climb', c.length === 1 && c[0].kind === 'climb', say(p));
  check('…of about 180 m', c.length === 1 && Math.abs(c[0].gain - 180) < 20, say(p));
  check('…starting near 2 km and ending near 5 km', c.length === 1 && Math.abs(c[0].start - 2000) < 250 && Math.abs(c[0].end - 5000) < 250, say(p));
  check('…averaging about 6 %', c.length === 1 && Math.abs(c[0].avg - 6) < 1, say(p));
  check('…with its top at about 280 m', c.length === 1 && Math.abs(c[0].top - 280) < 10, say(p));
  const s = summarise(cleanProfile(p))!;
  check('the summary has the gain, the top and the bottom', Math.abs(s.gain - 180) < 25 && Math.abs(s.max - 280) < 8 && Math.abs(s.min - 100) < 8, JSON.stringify(s));
}

// A steep descent: 800 m at 10 %.
{
  const p = make(6, (m) => ramp(m, 2000, 2800, 300, 220));
  const c = findClimbs(p);
  check('800 m down at 10 % is a steep descent', c.length === 1 && c[0].kind === 'descent' && c[0].gain >= 70, say(p));
}

// A gentle descent: 3 km at 3 % is neither.
{
  const p = make(8, (m) => ramp(m, 1000, 4000, 300, 210));
  check('3 km down at 3 % is not a steep descent', findClimbs(p).length === 0, say(p));
}

// A short sharp rise: 200 m at 10 % (20 m) is too short to be a climb.
{
  const p = make(4, (m) => ramp(m, 1000, 1200, 50, 70));
  check('200 m at 10 % is too little to name', findClimbs(p).filter((c) => c.kind === 'climb').length === 0, say(p));
}

// Rolling hills: 15 m up and down every kilometre.
{
  const p = make(20, (m) => 80 + 15 * Math.sin((m / 1000) * Math.PI * 2));
  check('rolling 15 m hills are no climbs', findClimbs(p).length === 0, say(p));
}

// A bridge: flat road over a 60 m deep valley 600 m wide.
{
  const p = make(6, (m) => (m > 2500 && m < 3100 ? 40 : 100), 1);
  const c = findClimbs(p);
  check('a bridge over a valley is no climb and no descent', c.length === 0, say(p));
  const s = summarise(cleanProfile(p))!;
  check('…and climbs nothing', s.gain < 10 && s.min > 90, JSON.stringify(s));
}

// A tunnel: flat road under a 120 m hill 1 km long.
{
  const p = make(6, (m) => (m > 2000 && m < 3000 ? 220 : 100), 1);
  check('a tunnel under a hill is no climb', findClimbs(p).length === 0, say(p));
}

// A climb with a 6 m dip halfway: still one climb.
{
  const p = make(10, (m) => ramp(m, 1000, 3000, 100, 220) - (m > 3000 && m < 3400 ? 6 : 0) + ramp(m, 3400, 5000, 0, 100), 1);
  const c = findClimbs(p).filter((x) => x.kind === 'climb');
  check('a climb with a short dip in it stays one climb', c.length === 1 && c[0].gain > 190, say(p));
}

// Two climbs with a real descent between them: two climbs and the descent.
{
  const p = make(14, (m) => ramp(m, 1000, 3000, 100, 260) - ramp(m, 4000, 5000, 0, 120) + ramp(m, 7000, 9500, 0, 200), 1);
  const c = findClimbs(p);
  check('two climbs either side of a steep descent are told apart', c.filter((x) => x.kind === 'climb').length === 2 && c.filter((x) => x.kind === 'descent').length === 1, say(p));
  check('…in order along the road', c.every((x, i) => i === 0 || c[i - 1].start <= x.start), say(p));
}

// The sea's no-data in the middle is filled, not a 30 km cliff.
{
  const p = make(4, () => 20, 0);
  p.ele[40] = -32768;
  p.ele[41] = -32768;
  check('no-data is filled from either side', findClimbs(p).length === 0 && summarise(cleanProfile(p))!.min > 10, say(p));
}

// Thinning keeps the peak.
{
  const p = make(30, (m) => ramp(m, 10000, 15000, 100, 900) - ramp(m, 15000, 20000, 0, 800), 0);
  const t = thinProfile(p, 120);
  check('a thinned profile keeps its highest point', t.ele.length === 120 && Math.max(...t.ele) >= 895, `${Math.max(...t.ele)}`);
}

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
