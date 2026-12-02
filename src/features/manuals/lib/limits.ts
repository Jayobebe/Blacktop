/**
 * Legal tyre tread limits, only where an official text says so (each names
 * it). Anywhere else the Manuals say there's no official figure here and point
 * to the tyre's own wear bars. Read 2026-12-02: check the source before changing.
 */
import type { VehicleType } from '@/features/experience';
import { tr } from '@/lib/i18n';

export interface Limit {
  text: string;
  source: { name: string; url: string };
}

/** The EU and the rest of the EEA, where Directive 89/459/EEC sets cars' tread. */
const EEA = new Set([
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL',
  'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'NO', 'IS', 'LI',
]);

const MOT_CARS = { name: 'GOV.UK: MOT inspection manual, cars (5. Axles, wheels, tyres and suspension)', url: 'https://www.gov.uk/guidance/mot-inspection-manual-for-private-passenger-and-light-commercial-vehicles/5-axles-wheels-tyres-and-suspension' };
const MOT_BIKES = { name: 'GOV.UK: MOT inspection manual, motorcycles (5. Wheels, tyres and suspension)', url: 'https://www.gov.uk/guidance/mot-inspection-manual-for-motorcycles/5-wheels-tyres-and-suspension' };
const EU_TREAD = { name: 'EUR-Lex: Council Directive 89/459/EEC', url: 'https://eur-lex.europa.eu/eli/dir/1989/459' };
const STVZO = { name: 'gesetze-im-internet.de: § 36 StVZO', url: 'https://www.gesetze-im-internet.de/stvzo_2012/__36.html' };

/** The tread limit for this kind of vehicle in this country, or null where the app has no official figure. */
export function treadLimit(kind: VehicleType, country: string | null): Limit | null {
  const c = (country ?? '').toUpperCase();
  if (kind === 'car') {
    if (c === 'GB') return { text: tr("At least 1.6 mm across the central three-quarters of the tread, all the way round."), source: MOT_CARS };
    if (EEA.has(c)) return { text: tr("At least 1.6 mm in the main grooves (the central three-quarters of the tread)."), source: EU_TREAD };
    return null;
  }
  if (kind === 'motorcycle') {
    if (c === 'GB') return { text: tr("At least 1 mm across three-quarters of the tread's width, all the way round. 50 cc and under: a visible tread pattern all over."), source: MOT_BIKES };
    if (c === 'DE') return { text: tr("At least 1.6 mm in the main tread, all the way round. Mopeds and light motorcycles have their own rule: read the source."), source: STVZO };
    return null;
  }
  return null;
}
