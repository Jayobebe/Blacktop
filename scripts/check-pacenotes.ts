// npm run pacenotes:check — rally pace notes (src/features/map/lib/pacenoteMaths.ts): made-up roads
// with known corners played through it. Bends get the right direction and number, a square junction
// turn is called (as a 2) without its bend being called twice, corners close together are one call
// ("left 4 into right 2"), corners far apart aren't, a long sweeping road calls nothing, a hairpin
// is named, and calls are made early.
import { buildCorners, chainCorners, callLead, type Corner } from '../src/features/map/lib/pacenoteMaths';
import type { NavRoute, NavManeuver } from '../src/features/map/lib/navigation';

let failed = 0;
const check = (name: string, ok: boolean, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failed++;
};

const LAT0 = 51;
const M_LAT = 111_320;
const M_LNG = 111_320 * Math.cos((LAT0 * Math.PI) / 180);

/** A road drawn by a pen: straights and arcs (radius m, degrees; + right, − left). */
type Piece = { straight: number } | { radius: number; turn: number } | { junction: number; type?: string };
function road(pieces: Piece[]): NavRoute {
  let x = 0;
  let y = 0;
  let heading = 0; // degrees, 0 = north, clockwise
  const pts: [number, number][] = [[0, 0]];
  const turns: { at: number; type: string }[] = [];
  let len = 0;
  const step = (d: number) => {
    const h = (heading * Math.PI) / 180;
    x += Math.sin(h) * d;
    y += Math.cos(h) * d;
    pts.push([x, y]);
    len += d;
  };
  for (const p of pieces) {
    if ('straight' in p) {
      for (let d = 0; d < p.straight; d += 5) step(5);
    } else if ('radius' in p) {
      const arc = (Math.abs(p.turn) * Math.PI * p.radius) / 180;
      const n = Math.max(2, Math.ceil(arc / 3));
      for (let i = 0; i < n; i++) {
        heading += p.turn / n / 2;
        step(arc / n);
        heading += p.turn / n / 2;
      }
    } else {
      turns.push({ at: len, type: p.type ?? 'turn' });
      heading += p.junction;
    }
  }
  const coords = pts.map(([px, py]) => [px / M_LNG, LAT0 + py / M_LAT] as [number, number]);
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const maneuvers: NavManeuver[] = turns.map((t, index) => ({
    type: t.type, modifier: null, exit: null, location: null, name: 'A Street', ref: '', rotary: '', distance: 0, duration: 0,
    along: t.at, leg: 0, index, silent: false,
  }));
  return { coords, cum, length: cum[cum.length - 1], maneuvers, legEnds: [cum[cum.length - 1]] };
}

const say = (c: Corner) => `${c.dir} ${c.sev}${c.junction ? ' (junction)' : ''}`;
const list = (cs: Corner[]) => cs.map(say).join(', ');

// A left of radius 100 m (a 4) then a right of 40 m (a 2), 40 m apart: one call.
{
  const nav = road([{ straight: 300 }, { radius: 100, turn: -70 }, { straight: 40 }, { radius: 40, turn: 80 }, { straight: 400 }]);
  const cs = buildCorners(nav);
  check('a left 4 and a right 2 are found', cs.length === 2 && cs[0].dir === 'left' && cs[0].sev === 4 && cs[1].dir === 'right' && cs[1].sev === 2, list(cs));
  const ch = chainCorners(nav);
  check('…40 m apart, they are one call', ch.length === 1 && ch[0].corners.length === 2, `${ch.length} calls`);
  check('…and the call carries the road round them to draw', ch[0]?.shape.length > 10);
}

// The same two corners 400 m apart: two calls.
{
  const ch = chainCorners(road([{ straight: 300 }, { radius: 100, turn: -70 }, { straight: 400 }, { radius: 40, turn: 80 }, { straight: 400 }]));
  check('corners 400 m apart are two calls', ch.length === 2 && ch.every((c) => c.corners.length === 1), `${ch.length} calls`);
}

// A square junction turn: a right 2, called once (the line's own kink isn't a second corner).
{
  const cs = buildCorners(road([{ straight: 400 }, { junction: 90 }, { straight: 400 }]));
  check('a square right turn at a junction is one right 2', cs.length === 1 && cs[0].junction && cs[0].dir === 'right' && cs[0].sev === 2, list(cs));
}

// A junction straight on (the road renamed): nothing.
{
  const cs = buildCorners(road([{ straight: 400 }, { junction: 0, type: 'new name' }, { straight: 400 }]));
  check('a road renamed straight on is no corner', cs.length === 0, list(cs));
}

// A fork bearing left: keep left.
{
  const cs = buildCorners(road([{ straight: 400 }, { junction: -10, type: 'fork' }, { straight: 400 }]));
  check('a fork bearing left is keep left', cs.length === 1 && cs[0].keep === true && cs[0].dir === 'left', list(cs));
}

// A gentle bend of 200 m radius: a 6.
{
  const cs = buildCorners(road([{ straight: 200 }, { radius: 200, turn: 45 }, { straight: 200 }]));
  check('a 200 m radius bend is a right 6', cs.length === 1 && cs[0].dir === 'right' && cs[0].sev === 6, list(cs));
}

// A long sweep of radius 600 m: nothing to call.
{
  const cs = buildCorners(road([{ straight: 200 }, { radius: 600, turn: 40 }, { straight: 200 }]));
  check('a long sweep (600 m radius) calls nothing', cs.length === 0, list(cs));
}

// A hairpin: 180 degrees on a 15 m radius.
{
  const cs = buildCorners(road([{ straight: 200 }, { radius: 15, turn: -180 }, { straight: 200 }]));
  check('a tight 180 is a hairpin left', cs.length === 1 && cs[0].sev === 'hairpin' && cs[0].dir === 'left', list(cs));
}

// Three corners in a row are one call; a fourth starts the next.
{
  const ch = chainCorners(road([
    { straight: 200 }, { radius: 60, turn: 60 }, { straight: 30 }, { radius: 60, turn: -60 }, { straight: 30 },
    { radius: 60, turn: 60 }, { straight: 30 }, { radius: 60, turn: -60 }, { straight: 300 },
  ]));
  check('four linked corners: a call of three, then one', ch.length === 2 && ch[0].corners.length === 3 && ch[1].corners.length === 1, ch.map((c) => c.corners.length).join('+'));
}

// A bend that closes up says to what; an even one, and one that opens out, say nothing.
{
  const closing = buildCorners(road([{ straight: 200 }, { radius: 200, turn: 25 }, { radius: 50, turn: 80 }, { straight: 200 }]));
  check('a bend that closes up tightens', closing.length === 1 && closing[0].tightens != null && closing[0].tightens <= 3, `${list(closing)} tightens ${closing[0]?.tightens}`);
  const even = [40, 60, 100, 150, 200].map((radius) => buildCorners(road([{ straight: 200 }, { radius, turn: 80 }, { straight: 200 }]))[0]);
  check('an even bend never does', even.every((c) => c && c.tightens == null), even.map((c) => c?.tightens ?? '-').join(' '));
  const opening = buildCorners(road([{ straight: 200 }, { radius: 50, turn: 80 }, { radius: 200, turn: 25 }, { straight: 200 }]));
  check('one that opens out does not', opening.every((c) => c.tightens == null), list(opening));
}

// Calls are early: 12 s at speed, never under 150 m or over 600 m.
check('calls at 60 mph come ~320 m ahead', Math.abs(callLead(26.8) - 321.6) < 1, `${callLead(26.8)} m`);
check('calls at walking pace still come 150 m ahead', callLead(1) === 150);
check('calls at 150 mph come no more than 600 m ahead', callLead(67) === 600);

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
