/**
 * npm run odometer:check
 *
 * Plays made-up rides through the ride's distance (`Odometer`): towns and
 * motorways with GPS wobble, a stop with the position wandering, tunnels, a
 * locked iPhone, fast GPS, a phone that gives no speed, jumps and pauses.
 */
import { Odometer } from '../src/features/ride/lib/odometer';

let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const gauss = () => Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd());

interface Leg {
  secs: number;
  mph: number;
  /** No fixes. */
  dark?: boolean;
  /** The position jumps this many metres away for this leg's first fix. */
  jump?: number;
}
function ride(legs: Leg[], opts: { hz?: number; noise?: number; speed?: boolean; accuracy?: number } = {}) {
  const { hz = 1, noise = 3, speed = true, accuracy = 8 } = opts;
  const o = new Odometer();
  let x = 0; // metres along a gently bending road
  let t = 1_000_000;
  let miles = 0;
  let n = [0, 0];
  for (const leg of legs) {
    const steps = Math.round(leg.secs * hz);
    for (let i = 0; i < steps; i++) {
      x += (leg.mph * 0.44704) / hz;
      t += 1000 / hz;
      // Wobble that drifts, as real GPS does, rather than white noise.
      const k = Math.pow(0.9, 1 / hz);
      n = n.map((v) => v * k + gauss() * noise * Math.sqrt(1 - k * k));
      if (leg.dark) continue;
      const dx = i === 0 && leg.jump ? leg.jump : 0;
      const lat = 53 + (x + n[0] + dx) / 111320;
      const lng = -2 + (400 * Math.sin(x / 1500) + n[1]) / (111320 * Math.cos((53 * Math.PI) / 180));
      miles += o.add({ lat, lng, t, deviceMph: speed ? Math.max(0, leg.mph + (leg.mph ? gauss() * 0.5 : Math.abs(gauss()) * 0.2)) : null, accuracy });
    }
  }
  // The true length of the bending road.
  let real = 0;
  for (let m = 0; m < x; m += 5) real += Math.hypot(5, 400 * (Math.sin((m + 5) / 1500) - Math.sin(m / 1500)));
  return { miles, real: real / 1609.344 };
}

let failed = 0;
function check(name: string, got: { miles: number; real: number }, within: number, extra = 0) {
  const off = Math.abs(got.miles - got.real);
  const ok = off <= got.real * within + extra;
  if (!ok) failed++;
  console.log(`${ok ? ' ok ' : 'FAIL'}  ${name}: ${got.miles.toFixed(2)} of ${got.real.toFixed(2)} mi`);
}

check('An hour at 50 mph', ride([{ secs: 3600, mph: 50 }]), 0.01);
check('Walking-pace traffic', ride([{ secs: 1200, mph: 5 }]), 0.12);
check('Parked for half an hour, position wandering', ride([{ secs: 60, mph: 30 }, { secs: 1800, mph: 0 }, { secs: 60, mph: 30 }], { noise: 8 }), 0.02, 0.03);
check('The same with no speed from the phone', ride([{ secs: 60, mph: 30 }, { secs: 1800, mph: 0 }, { secs: 60, mph: 30 }], { noise: 4, speed: false }), 0.05, 0.12);
check('Town riding with no speed from the phone', ride([{ secs: 900, mph: 25 }], { speed: false }), 0.03);
check('A bicycle with no speed from the phone', ride([{ secs: 1800, mph: 9 }], { speed: false }), 0.06);
check('A tunnel: 90 s at 60 mph with no fixes', ride([{ secs: 300, mph: 60 }, { secs: 90, mph: 60, dark: true }, { secs: 300, mph: 60 }]), 0.02);
check('An iPhone locked for ten minutes at 40 mph', ride([{ secs: 300, mph: 40 }, { secs: 600, mph: 40, dark: true }, { secs: 300, mph: 40 }]), 0.03);
check('Out of the tunnel straight into a stop', ride([{ secs: 300, mph: 50 }, { secs: 60, mph: 50, dark: true }, { secs: 60, mph: 0 }]), 0.02);
check('Ten fixes a second', ride([{ secs: 600, mph: 70 }], { hz: 10 }), 0.01);
check('A jump of two kilometres and back', ride([{ secs: 300, mph: 50 }, { secs: 300, mph: 50, jump: 2000 }]), 0.02);
check('A jump while parked', ride([{ secs: 300, mph: 50 }, { secs: 600, mph: 0, jump: 900 }, { secs: 100, mph: 50 }]), 0.02);
check('A vague network fix each second', ride([{ secs: 300, mph: 30 }], { accuracy: 1500, noise: 400 }), 1);

if (failed) {
  console.error(`\n${failed} odometer check${failed === 1 ? '' : 's'} failed`);
  process.exit(1);
}
console.log('\nOdometer: all scenarios pass');
