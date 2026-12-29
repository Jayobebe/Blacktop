// npm run circuits:check — circuit pace notes (src/features/track/lib/circuitNotesMaths.ts): a made-up
// circuit drawn with a pen, whose corners must come back in order, once each, wherever the start line
// is; a kart track's told apart; the made-up lap's clock; the test's wrong answers. Then every circuit
// in the library read, and a few real ones against how they really go.
import { readFileSync } from 'node:fs';
import { atClock, clockAt, lapClock, readCircuit, wrongAnswers, type Circuit } from '../src/features/track/lib/circuitNotesMaths';

let failed = 0;
const check = (name: string, ok: boolean, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failed++;
};
const [LAT0, LNG0, M_LAT] = [52, -1, 111_320];
const M_LNG = M_LAT * Math.cos((LAT0 * Math.PI) / 180);

/** Straights and arcs (radius m, degrees; + right), a point every `gap` metres. */
function pen(pieces: ({ straight: number } | { radius: number; turn: number })[], gap = 5) {
  let [x, y, h] = [0, 0, 0];
  const out = [{ lat: LAT0, lng: LNG0 }];
  for (const p of pieces) {
    const length = 'straight' in p ? p.straight : (p.radius * Math.abs(p.turn) * Math.PI) / 180;
    const n = Math.max(1, Math.round(length / gap));
    for (let i = 0; i < n; i++) {
      const dh = 'straight' in p ? 0 : (p.turn * Math.PI) / 180 / n;
      h += dh / 2;
      x += (Math.sin(h) * length) / n;
      y += (Math.cos(h) * length) / n;
      h += dh / 2;
      out.push({ lat: LAT0 + y / M_LAT, lng: LNG0 + x / M_LNG });
    }
  }
  return out;
}
const said = (c: Circuit | null) => c?.corners.map((k) => `${k.dir[0].toUpperCase()}${k.sev === 'hairpin' ? 'H' : k.sev}`).join(' ') ?? 'nothing';
/** The same corners going round, wherever they're counted from, each number within one. */
const round = (c: Circuit | null, want: string) => {
  const got = said(c).split(' ');
  const w = want.split(' ');
  return got.length === w.length && got.some((_, k) => w.every((x, i) => x[0] === got[(i + k) % got.length][0] && Math.abs(+x[1] - +got[(i + k) % got.length][1]) <= 1));
};
const turnFrom = <T,>(list: T[], i: number) => [...list.slice(i), ...list.slice(0, i)];

// A rounded box, 1.9 km: two rights of 60 m and two of 100 m.
const box = pen([{ straight: 300 }, { radius: 60, turn: 90 }, { straight: 340 }, { radius: 100, turn: 90 }, { straight: 240 }, { radius: 100, turn: 90 }, { straight: 340 }, { radius: 60, turn: 90 }]);
const plain = readCircuit(box)!;
check('each corner once, in order', said(plain) === 'R3 R4 R4 R3', said(plain));
check('and backwards they are lefts', round(readCircuit([...box].reverse()), 'L3 L4 L4 L3'), said(readCircuit([...box].reverse())));
const everywhere = Array.from({ length: 12 }, (_, k) => readCircuit(turnFrom(box.slice(0, -1), Math.round((k * (box.length - 1)) / 12)))!);
check('the same four wherever the start line is', everywhere.every((c) => c.corners.length === 4), everywhere.map((c) => c.corners.length).join(' '));
check('a corner on the line is whole', everywhere.every((c) => [...c.corners].map((k) => k.sev).sort().join('') === '3344'), everywhere.map(said).join(' | '));
check('numbered round the lap', plain.notes.every((n, i) => n.first === 1 + plain.notes.slice(0, i).reduce((a, m) => a + m.corners.length, 0)));
const sparse = readCircuit(box.filter((_, i) => i % 4 === 0));
check('drawn with points 20 m apart, the same', round(sparse, said(plain)), said(sparse));

const kart = pen([{ straight: 120 }, { radius: 8, turn: 90 }, { straight: 60 }, { radius: 22, turn: 90 }, { straight: 106 }, { radius: 22, turn: 90 }, { straight: 60 }, { radius: 8, turn: 90 }]);
const karts = said(readCircuit(kart));
check("a kart track's corners are told apart", new Set(karts.replace(/[RL]/g, '').split(' ')).size > 1 && karts.split(' ').length === 4, karts);

const clock = lapClock(plain);
check('the lap takes a sensible time', clock.seconds > 40 && clock.seconds < 100, `${clock.seconds.toFixed(0)} s for ${plain.length.toFixed(0)} m`);
check('the clock reads both ways', [0, 77, 900, 1500].every((d) => Math.abs(atClock(plain, clock, clockAt(plain, clock, d)).along - d) < 1));
const slow = atClock(plain, clock, clockAt(plain, clock, (plain.corners[0].along + plain.corners[0].end) / 2)).speed;
const quick = atClock(plain, clock, clockAt(plain, clock, 150)).speed;
check('slower through a corner than along a straight', slow < quick * 0.8, `${slow.toFixed(0)} against ${quick.toFixed(0)} m/s`);

// ── the real ones ──
const read = (f: string) => JSON.parse(readFileSync(`public/circuits/${f}.json`, 'utf8'));
const index: { id: number; name: string }[] = [...read('index').circuits, ...read('karts').circuits];
const began = Date.now();
let none = 0;
let same = 0;
let lost = 0;
const text = (c: Circuit['corners']) => c.map((k) => `${k.dir}${k.sev}${k.tightens ?? ''}`).join();
const real = new Map<string, Circuit>();
for (const { id, name } of index) {
  const c = readCircuit(read(String(id)).loop.map(([lat, lng]: [number, number]) => ({ lat, lng })));
  if (!c?.notes.length) {
    none++;
    continue;
  }
  if (!real.has(name)) real.set(name, c);
  if (c.notes.reduce((a, n) => a + n.corners.length, 0) !== c.corners.length || c.notes.some((n, i) => i > 0 && n.along < c.notes[i - 1].end - 1)) lost++;
  for (const n of c.notes) if (new Set([text(n.corners), ...wrongAnswers(n.corners).map(text)]).size < 3) same++;
}
check('every circuit in the library reads', none < 10 && lost === 0, `${index.length} in ${Date.now() - began} ms, ${none} with no corners, ${lost} out of order`);
check('the wrong answers are always wrong', same === 0, `${same} the same`);
const turns = (name: string) => real.get(name)?.corners.map((k) => k.dir[0].toUpperCase()).join('') ?? '';
/** Its corners in this order somewhere round the lap (the library's line begins anywhere). */
const goes = (name: string, order: string) => (turns(name) + turns(name)).includes(order);
check('Brands Hatch Indy: Paddock, Druids, Graham Hill, Surtees, Clearways', goes('Brands Hatch Indy', 'RRLLR'), turns('Brands Hatch Indy'));
check('Donington National: Redgate, Old Hairpin, Starkeys', goes('Donington Park National', 'RRL'), turns('Donington Park National'));

console.log(failed ? `\n${failed} failed` : '\nAll passed');
process.exit(failed ? 1 : 0);
