/**
 * Where Stats' and Wrapped's figures come from, laid out for /device-check:
 * the rides on the phone, the cleared rides' logbook lines and the cleared
 * totals, with anything odd among them (repeats, a ride too long or too fast
 * to be true, no time, a date in the future). Figures only: no names, places
 * or tracks.
 */
import { readRides } from './rideStore';
import { BURNED_TOTALS_KEY, burnedAggregate, readBurnedLog, type BurnedTotals } from './tripBurner';

const mi = (n: number) => `${n.toFixed(1)} mi`;
const h = (s: number) => `${(s / 3600).toFixed(1)} h`;

export function rideFiguresReport(): string[] {
  const out: string[] = [];
  const rides = readRides();
  const own = rides.filter((r) => !r.passenger && r.endedAt);
  const sum = (xs: Array<{ distance?: number; duration?: number }>) => [xs.reduce((a, r) => a + (r.distance || 0), 0), xs.reduce((a, r) => a + (r.duration || 0), 0)];
  const [kd, kt] = sum(own);
  out.push(`On the phone: ${own.length} rides, ${mi(kd)}, ${h(kt)}, top ${Math.max(0, ...own.map((r) => r.maxSpeed || 0)).toFixed(0)} mph, convoy ${own.filter((r) => r.isConvoyRide).length}, Track Day ${own.filter((r) => r.track).length}, passenger ${rides.filter((r) => r.passenger).length}, unfinished ${rides.filter((r) => !r.endedAt).length}`);

  const log = readBurnedLog();
  const lines = Object.values(log).flat();
  const ids = new Map<string, number>();
  for (const l of lines) ids.set(l.id, (ids.get(l.id) ?? 0) + 1);
  const repeats = [...ids.values()].filter((n) => n > 1).length;
  const onBoth = lines.filter((l) => own.some((r) => r.id === l.id)).length;
  const [ld, lt] = sum(lines);
  out.push(`Cleared (logbook lines): ${lines.length} lines, ${ids.size} rides, ${repeats} repeated, ${onBoth} also on the phone, ${mi(ld)}, ${h(lt)}, top ${Math.max(0, ...lines.map((l) => l.maxSpeed || 0)).toFixed(0)} mph`);

  let totals: BurnedTotals = {};
  try {
    totals = JSON.parse(localStorage.getItem(BURNED_TOTALS_KEY) || '{}') as BurnedTotals;
  } catch {
    /* none */
  }
  const agg = burnedAggregate(totals);
  out.push(`Cleared (totals): ${agg.rides} rides, ${mi(agg.distance)}, ${h(agg.duration)}, top ${agg.maxSpeed.toFixed(0)} mph, convoy ${agg.convoyRides}`);

  const now = Date.now();
  const all = [...own, ...lines];
  const odd = [
    ['over 1,000 mi in one ride', all.filter((r) => (r.distance || 0) > 1000).length],
    ['over 200 mph', all.filter((r) => (r.maxSpeed || 0) > 200).length],
    ['average over 120 mph', all.filter((r) => r.duration > 0 && (r.distance || 0) / (r.duration / 3600) > 120).length],
    ['no time', all.filter((r) => !(r.duration > 0)).length],
    ['no distance', all.filter((r) => !(r.distance > 0)).length],
    ['dated in the future', all.filter((r) => Date.parse(r.startedAt) > now + 864e5).length],
    ['unreadable date', all.filter((r) => Number.isNaN(Date.parse(r.startedAt))).length],
  ] as const;
  out.push(`Odd: ${odd.map(([k, n]) => `${n} ${k}`).join(', ')}`);
  const years = new Map<number, [number, number]>();
  for (const r of all) {
    const y = new Date(r.startedAt).getFullYear();
    const v = years.get(y) ?? [0, 0];
    years.set(y, [v[0] + 1, v[1] + (r.distance || 0)]);
  }
  out.push(`By year: ${[...years].sort((a, b) => a[0] - b[0]).map(([y, [n, d]]) => `${y} ${n} rides ${mi(d)}`).join('; ')}`);
  return out;
}
