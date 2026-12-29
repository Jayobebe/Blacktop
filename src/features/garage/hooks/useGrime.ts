import { useEffect, useMemo } from 'react';
import { useRideHistory } from '@/features/ride/hooks/useRideHistory';
import { readBurnedLog } from '@/features/ride/lib/tripBurner';
import { useSettings } from '@/features/settings/hooks/useSettings';
import { DEMO_RIDES, useDemoMode } from '@/lib/demoMode';
import { lowerName, tr } from '@/lib/i18n';
import type { Bike } from '../types';
import { CLEAN, filth, grimeOf, onIt, type Filth, type Grime, type GrimeKind, type GrimeRide } from '../lib/grimeMaths';
import { fillRideWeather } from '../lib/rideWeather';
import { useWashes } from '../lib/washes';

/** Demo mode's rides have no weather of their own: a warm month with some rain in it. */
const DEMO_WEATHER = [{ wet: 0.7, temp: 12 }, { wet: 0, temp: 21 }, { wet: 0, temp: 18 }, { wet: 0.3, temp: 14 }];
const DEMO_SINCE = 9;

export interface VehicleGrime {
  grime: Grime;
  level: Filth;
  kinds: GrimeKind[];
  /** Rides since the last wash. */
  rides: number;
  washedAt: number | null;
}

/** What's on a vehicle since its last wash; null with it switched off. `fill` looks up the weather its rides don't know yet. */
export function useGrime(bike: Bike | null, fill = false): VehicleGrime | null {
  const { settings } = useSettings();
  const { rides } = useRideHistory();
  const { enabled: demo } = useDemoMode();
  const washes = useWashes(bike?.id);
  const on = settings.vehicleGrime !== false && settings.garageEnabled && !!bike;
  const washedAt = washes.length ? washes[washes.length - 1] : null;
  // Never washed here: since it came into the Garage.
  const id = bike?.id;
  const since = washedAt ?? 0;
  useEffect(() => {
    if (!on || !fill || !id) return;
    let live = true;
    void fillRideWeather(id, since, () => live);
    return () => {
      live = false;
    };
  }, [on, fill, id, since]);
  const motorised = !bike?.kind || bike.kind === 'motorcycle' || bike.kind === 'car';
  return useMemo(() => {
    if (!on || !id) return null;
    let list: GrimeRide[];
    if (demo) {
      list = [...DEMO_RIDES]
        .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
        .slice(0, DEMO_SINCE)
        .map((r, i) => ({ at: Date.parse(r.startedAt), distance: r.distance, weather: DEMO_WEATHER[i % DEMO_WEATHER.length] }));
    } else {
      const live = rides.filter((r) => r.bikeId === id && r.endedAt);
      const have = new Set(live.map((r) => r.id));
      list = [...live, ...(readBurnedLog()[id] ?? []).filter((r) => !have.has(r.id))].map((r) => ({ at: Date.parse(r.endedAt ?? r.startedAt), distance: r.distance, weather: r.weather ?? null }));
    }
    const grime = list.length ? grimeOf(list, since, motorised) : CLEAN;
    return { grime, level: filth(grime), kinds: onIt(grime), rides: list.filter((r) => r.at > since && r.distance > 0).length, washedAt };
  }, [on, id, demo, rides, since, motorised, washedAt]);
}

export const filthName = (f: Filth): string => [tr("Clean"), tr("Dusty"), tr("Dirty"), tr("Filthy")][f];
export const grimeName = (k: GrimeKind): string => ({ dust: tr("Dust"), spray: tr("Road spray"), bugs: tr("Bugs"), salt: tr("Road salt") })[k];
/** "Road spray, bugs". */
export const grimeList = (k: GrimeKind[]): string => k.map((x, i) => (i ? lowerName(grimeName(x)) : grimeName(x))).join(', ');
export const sinceWash = (n: number): string => (n === 0 ? tr("No rides since its wash") : n === 1 ? tr("1 ride since its last wash") : tr("{0} rides since its last wash", [n]));
