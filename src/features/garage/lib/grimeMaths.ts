/**
 * The living garage: what a vehicle has picked up since its last wash, from the rides on it. Dust comes with the
 * distance, spray with the wet miles, bugs with the warm ones and salt with the cold wet ones; each builds quickly
 * at first and levels off. Never from how fast it was ridden. Imports nothing, so `npm run grime:check` runs it
 * in Node.
 */

/** The weather a ride was ridden in (garage/lib/rideWeather). */
export interface RideWeather {
  /** Share of the ride in rain or on roads just rained on, 0 to 1. */
  wet: number;
  /** Mean temperature, °C. */
  temp: number;
}
export interface GrimeRide {
  at: number;
  /** Miles. */
  distance: number;
  /** null: not known, so only its dust counts. */
  weather: RideWeather | null;
}
export type GrimeKind = 'dust' | 'spray' | 'bugs' | 'salt';
export type Grime = Record<GrimeKind, number>;
export type Filth = 0 | 1 | 2 | 3;

export const CLEAN: Grime = { dust: 0, spray: 0, bugs: 0, salt: 0 };
/** Miles that take each to about two thirds of its worst. */
const MILES: Grime = { dust: 260, spray: 70, bugs: 170, salt: 60 };
/** What's ridden slowly and shorter picks its dirt up in fewer miles, and hardly a bug. */
const PEDALS: Grime = { dust: 0.3, spray: 0.3, bugs: 4, salt: 0.3 };
const clamp = (v: number) => Math.max(0, Math.min(1, v));

export function grimeOf(rides: GrimeRide[], washedAt: number, motorised = true): Grime {
  const sum: Grime = { ...CLEAN };
  for (const r of [...rides].sort((a, b) => a.at - b.at)) {
    if (!(r.at > washedAt) || !(r.distance > 0)) continue;
    const wet = clamp(r.weather?.wet ?? 0);
    // Rain takes some of the dust off before it leaves its own.
    sum.dust *= 1 - 0.4 * wet;
    sum.dust += r.distance * (1 - wet);
    if (!r.weather) continue;
    const { temp } = r.weather;
    sum.spray += r.distance * wet;
    sum.bugs += r.distance * (1 - wet) * clamp((temp - 11) / 9);
    // Gritted roads: near freezing, and it's the damp that throws it up.
    sum.salt += r.distance * clamp((5 - temp) / 4) * (0.35 + 0.65 * wet);
  }
  const level = (k: GrimeKind) => 1 - Math.exp(-sum[k] / (MILES[k] * (motorised ? 1 : PEDALS[k])));
  return { dust: level('dust'), spray: level('spray'), bugs: level('bugs'), salt: level('salt') };
}

/** How dirty in all, 0 to 1: the worst of it, and a bit for the rest. */
export function grimeTotal(g: Grime): number {
  const v = [g.dust * 0.75, g.spray, g.bugs * 0.7, g.salt * 0.95].sort((a, b) => b - a);
  return clamp(v[0] * 0.8 + v[1] * 0.25 + v[2] * 0.1);
}
/** Clean, a bit dusty, dirty, filthy. */
export function filth(g: Grime): Filth {
  const t = grimeTotal(g);
  return t < 0.08 ? 0 : t < 0.32 ? 1 : t < 0.62 ? 2 : 3;
}
/** What there is of it, the most first. */
export const onIt = (g: Grime): GrimeKind[] => (Object.keys(g) as GrimeKind[]).filter((k) => g[k] >= 0.12).sort((a, b) => g[b] - g[a]);

/** One hour's weather. */
export interface Hour {
  at: number;
  temp: number | null;
  rain: number | null;
}
/** The ride's weather from the hours over it (rain falling, or having fallen the hour before); null when they don't say. */
export function weatherFrom(hours: Hour[], from: number, to: number): RideWeather | null {
  const HOUR = 3_600_000;
  const over = hours.filter((h) => h.at > from - HOUR && h.at < to && h.temp != null && h.rain != null);
  if (!over.length) return null;
  const wet = over.filter((h) => h.rain! >= 0.2 || (hours.find((p) => p.at === h.at - HOUR)?.rain ?? 0) >= 0.5).length / over.length;
  return { wet: Math.round(wet * 100) / 100, temp: Math.round((over.reduce((s, h) => s + h.temp!, 0) / over.length) * 10) / 10 };
}
