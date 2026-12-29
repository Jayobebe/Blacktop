/**
 * npm run rescue:check
 *
 * Plays rescue calls through made-up signal (`RescueCall`) on a made-up clock:
 * nothing said to have gone that hasn't, each way tried until it has, nothing
 * sent twice, and no more tries once it's called off.
 */
import { RescueCall, type RescueCallState, type WayResult } from '../src/features/rescue/lib/rescueCall';

// A clock of its own: timers run in order, no waiting.
let now = 0;
let nextId = 1;
const timers = new Map<number, { at: number; fn: () => void }>();
globalThis.setTimeout = ((fn: () => void, ms = 0) => {
  timers.set(nextId, { at: now + ms, fn });
  return nextId++;
}) as unknown as typeof setTimeout;
globalThis.clearTimeout = ((id: number) => void timers.delete(id)) as unknown as typeof clearTimeout;
Date.now = () => now;
const settle = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};
async function until(t: number) {
  for (;;) {
    await settle();
    const next = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
    if (!next || next[1].at > t) break;
    now = next[1].at;
    timers.delete(next[0]);
    next[1].fn();
  }
  now = t;
  await settle();
}

let failed = 0;
const say = (ok: boolean, name: string, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? ' ok ' : 'FAIL'}  ${name}${ok ? '' : `: ${detail}`}`);
};
function way(label: string, answer: () => WayResult | 'hangs') {
  const w = { label, tries: 0, send: () => {
    w.tries++;
    const a = answer();
    return a === 'hangs' ? new Promise<WayResult>(() => {}) : Promise.resolve(a);
  } };
  return w;
}
const fresh = () => {
  now = 0;
  timers.clear();
};

fresh();
{
  const a = way('convoy', () => 'sent');
  const b = way('crew', () => 'nobody');
  const seen: RescueCallState[] = [];
  void new RescueCall([a, b], (s) => seen.push(s)).go();
  await until(600_000);
  const s = seen[seen.length - 1];
  say(s.settled && s.sent.join() === 'convoy' && a.tries === 1 && b.tries === 1, 'Good signal: each way once, only the one heard is said', JSON.stringify([s, a.tries, b.tries]));
}
fresh();
{
  const a = way('convoy', () => (now < 95_000 ? 'failed' : 'sent'));
  const b = way('crew', () => (now < 95_000 ? 'hangs' : 'sent'));
  const seen: RescueCallState[] = [];
  void new RescueCall([a, b], (s) => seen.push(s)).go();
  await until(90_000);
  say(seen.length > 0 && seen.every((s) => !s.sent.length && s.waiting.length === 2), 'No signal: nothing is said to have gone', JSON.stringify(seen));
  await until(240_000);
  const s = seen[seen.length - 1];
  say(s.settled && s.sent.length === 2, 'Signal back: both go by themselves', JSON.stringify(s));
}
fresh();
{
  const a = way('convoy', () => 'sent');
  const b = way('crew', () => (now < 60_000 ? 'failed' : 'sent'));
  void new RescueCall([a, b], () => {}).go();
  await until(600_000);
  say(a.tries === 1, 'A way that has gone is never sent again', `${a.tries} times`);
}
fresh();
{
  let up = false;
  const a = way('convoy', () => (up ? 'sent' : 'failed'));
  let s: RescueCallState | null = null;
  const c = new RescueCall([a], (x) => (s = x));
  void c.go();
  await until(100_000);
  up = true;
  void c.go(); // the phone says it's online
  await until(100_010);
  say((s as RescueCallState | null)?.settled === true, 'Back online: tried there and then', JSON.stringify(s));
}
fresh();
{
  const a = way('convoy', () => 'failed');
  const c = new RescueCall([a], () => {});
  void c.go();
  await until(20_000);
  const tries = a.tries;
  c.stop();
  await until(600_000);
  say(a.tries === tries, 'Called off: no more tries', `${a.tries - tries} more`);
}
fresh();
{
  const a = way('convoy', () => 'failed');
  void new RescueCall([a], () => {}).go();
  await until(5 * 3_600_000);
  say(a.tries > 50 && a.tries < 80 && timers.size === 0, 'Given up after an hour, a try a minute at most by then', `${a.tries} tries`);
}

if (failed) {
  console.error(`\n${failed} rescue check${failed === 1 ? '' : 's'} failed`);
  process.exit(1);
}
console.log('\nRescue calls: all scenarios pass');
