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
import { isDemoModeActive, onDemoModeChange, DEMO_BIKE_ID } from '@/lib/demoMode';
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
  };
  return demo;
}
if (typeof window !== 'undefined') onDemoModeChange(() => listeners.forEach((l) => l()));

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
  if (isDemoModeActive()) return ['GB', 'NL', 'IL', 'US'];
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
