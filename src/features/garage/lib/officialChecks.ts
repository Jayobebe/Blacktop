/**
 * Official checks: a vehicle looked up in its country's own public register (the
 * `vehicle-check` Edge Function: DVLA and DVSA in the UK, RDW in the Netherlands,
 * Statens vegvesen in Norway, data.gov.il in Israel, NHTSA by VIN in the US).
 * Only when the rider asks. The plate and the answer are kept on the phone
 * (`blacktop_vehicle_checks`, carried by backups, never by a logbook hand-over);
 * the server passes the plate to the register and keeps nothing.
 */
import { useSyncExternalStore } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { tr } from '@/lib/i18n';
import { isDemoModeActive, onDemoModeChange, DEMO_BIKE_ID } from '@/lib/demoMode';
import { getBinder, subscribeBinder, YOU } from '@/features/binder/lib/binderStore';
import { docName } from '@/features/binder/lib/kinds';
import { homeCountry } from '@/lib/riderCountry';
import type { Country, VehicleRecord } from '../../../../supabase/functions/vehicle-check/providers';

export type { Country, VehicleRecord };

export interface OfficialCheck {
  country: Country;
  plate: string;
  /** When it was looked up. */
  at: number;
  vehicle: VehicleRecord;
}

const KEY = 'blacktop_vehicle_checks';
let checks: Record<string, OfficialCheck> = (() => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}') as Record<string, OfficialCheck>;
  } catch {
    return {};
  }
})();
const listeners = new Set<() => void>();

function save(next: Record<string, OfficialCheck>) {
  checks = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* this launch only */
  }
  listeners.forEach((l) => l());
}

const dayIn = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
let demo: Record<string, OfficialCheck> | null = null;
function demoChecks() {
  demo ??= {
    [DEMO_BIKE_ID]: {
      country: 'GB', plate: 'BT26 DMO', at: Date.now() - 2 * 864e5,
      vehicle: {
        country: 'GB', source: 'DVLA, DVSA', make: 'DUCATI', model: 'STREETFIGHTER V4', colour: 'RED', year: 2021, fuel: 'PETROL', engineCc: 1103, firstRegistered: '2021-04-12',
        tax: { status: 'Taxed', due: dayIn(140) }, inspection: { status: 'valid', expires: dayIn(12) }, insured: null, scrapped: false, exported: false, recalls: { open: false, items: [] },
        tests: [
          { date: dayIn(-353), passed: true, odometer: 14820, unit: 'mi', notes: [{ text: 'Rear tyre worn close to legal limit', kind: 'advisory' }] },
          { date: dayIn(-718), passed: true, odometer: 9410, unit: 'mi', notes: [] },
        ],
      },
    },
    // The demo viewing's record: a mileage that went down between tests, and advisories to look at.
    'viewing:demo-viewing': {
      country: 'GB', plate: 'BT19 VWG', at: Date.now() - 864e5,
      vehicle: {
        country: 'GB', source: 'DVLA, DVSA', make: 'TRIUMPH', model: 'STREET TRIPLE RS', colour: 'GREY', year: 2019, fuel: 'PETROL', engineCc: 765, firstRegistered: '2019-03-28',
        tax: { status: 'Taxed', due: dayIn(60) }, inspection: { status: 'valid', expires: dayIn(95) }, insured: null, scrapped: false, exported: false, recalls: { open: false, items: [] },
        tests: [
          { date: dayIn(-270), passed: true, odometer: 17950, unit: 'mi', notes: [{ text: 'Front brake disc worn, pitted or scored, but not seriously weakened', kind: 'advisory' }, { text: 'Drive chain slightly slack', kind: 'advisory' }] },
          { date: dayIn(-635), passed: true, odometer: 19210, unit: 'mi', notes: [] },
          { date: dayIn(-1000), passed: false, odometer: 12480, unit: 'mi', notes: [{ text: 'Headlamp aim too high', kind: 'major' }] },
        ],
      },
    },
  };
  return demo;
}
if (typeof window !== 'undefined') onDemoModeChange(() => listeners.forEach((l) => l()));
// The Binder's dates are folded into `checkDates`: a new snapshot when it changes, so everything reading the dates redraws.
if (typeof window !== 'undefined') {
  subscribeBinder(() => {
    checks = { ...checks };
    if (demo) demo = { ...demo };
    listeners.forEach((l) => l());
  });
}

const snapshot = () => (isDemoModeActive() ? demoChecks() : checks);
export const useOfficialChecks = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    snapshot,
    snapshot,
  );

/** The registers the server can ask (none: the function isn't there yet, or offline). */
export async function checkCountries(): Promise<Country[]> {
  if (isDemoModeActive()) return ['GB'];
  const { data, error } = await supabase.functions.invoke('vehicle-check', { body: { action: 'status' } });
  const list = (data as { countries?: unknown } | null)?.countries;
  return !error && Array.isArray(list) ? (list as Country[]) : [];
}

export type CheckResult = 'ok' | 'not_found' | 'bad_plate' | 'limited' | 'down';

export async function runCheck(bikeId: string, country: Country, plate: string): Promise<CheckResult> {
  const { data, error } = await supabase.functions.invoke('vehicle-check', { body: { action: 'check', country, plate } });
  const d = data as { vehicle?: VehicleRecord | null; error?: string } | null;
  if (error || !d) return 'down';
  if (d.error) return d.error === 'bad_plate' ? 'bad_plate' : d.error === 'limited' ? 'limited' : 'down';
  if (!d.vehicle) return 'not_found';
  save({ ...checks, [bikeId]: { country, plate: plate.toUpperCase().trim(), at: Date.now(), vehicle: d.vehicle } });
  return 'ok';
}

export function forgetCheck(bikeId: string) {
  if (!checks[bikeId]) return;
  const { [bikeId]: _gone, ...rest } = checks;
  save(rest);
}

/** Whole days from today to a date (negative: past). */
export function daysUntil(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  const now = new Date();
  return Math.round((new Date(y, m - 1, d).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 864e5);
}

/** What each country calls its periodic inspection (their own names). */
export function inspectionName(country: Country): string {
  switch (country) {
    case 'GB':
      return 'MOT';
    case 'NL':
      return 'APK';
    case 'NO':
      return 'EU-kontroll';
    case 'IL':
      return tr("Vehicle licence");
    default:
      return tr("Inspection");
  }
}

/** A date on a vehicle's record that runs out. */
export interface CheckDate {
  bikeId: string;
  bikeName: string;
  /** A Binder document's date is `doc` (its id in `docId`; `bikeId` is `you` for the rider's own). */
  kind: 'tax' | 'mot' | 'doc';
  docId?: string;
  name: string;
  day: string;
  /** Days left (negative: past). */
  left: number;
}
/** From this many days before, it's worth saying (the Garage's glow, the Console). */
export const CHECK_WARN_DAYS = 30;
/** A date this long past is a record nobody has looked up since, not news. */
const STALE_DAYS = -120;

/** Every date on the garage's vehicles' records, soonest first (their Checks tab, the calendar, the Console, reminders). */
export function checkDates(bikes: Array<{ id: string; name: string }>, all: Record<string, OfficialCheck> = snapshot()): CheckDate[] {
  const out: CheckDate[] = [];
  for (const b of bikes) {
    const c = all[b.id];
    if (!c) continue;
    const add = (kind: 'tax' | 'mot', name: string, day: string | null | undefined) => {
      if (!day) return;
      const left = daysUntil(day);
      if (left >= STALE_DAYS) out.push({ bikeId: b.id, bikeName: b.name, kind, name, day, left });
    };
    add('mot', inspectionName(c.country), c.vehicle.inspection?.expires);
    add('tax', tr("Vehicle tax"), c.vehicle.tax?.due);
  }
  // The Binder's documents with a date: the vehicles' and the rider's own.
  const owners = new Map<string, string>([...bikes.map((b) => [b.id, b.name] as const), [YOU, tr("You")]]);
  const country = homeCountry();
  for (const d of getBinder().docs) {
    if (!d.expires || !owners.has(d.owner)) continue;
    // A record looked up in the register says the same date: say it once.
    if (out.some((o) => o.bikeId === d.owner && o.day === d.expires && ((o.kind === 'mot' && d.kind === 'inspection') || (o.kind === 'tax' && d.kind === 'tax')))) continue;
    const left = daysUntil(d.expires);
    if (left >= STALE_DAYS) out.push({ bikeId: d.owner, bikeName: owners.get(d.owner)!, kind: 'doc', docId: d.id, name: docName(d, country), day: d.expires, left });
  }
  return out.sort((a, b) => a.day.localeCompare(b.day));
}

/** Where a record's date is looked after: the vehicle's Binder (its register check is clipped in at the front), or the rider's own. */
export const checksUrl = (bikeId: string) => (bikeId === YOU ? '/binder' : `/garage?tab=binder&bike=${bikeId}`);

/** "MOT runs out in 12 days", as it's said everywhere. */
export function checkDateText(d: CheckDate): string {
  if (d.left < 0) return tr("{0} ran out", [d.name]);
  if (d.left === 0) return tr("{0} runs out today", [d.name]);
  if (d.left === 1) return tr("{0} runs out tomorrow", [d.name]);
  return tr("{0} runs out in {1} days", [d.name, d.left]);
}
