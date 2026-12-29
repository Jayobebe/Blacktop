/**
 * The weather each ride was ridden in, for the grime on the vehicle: Open-Meteo's hours over it, asked once after
 * the ride and kept on it as `weather`. Only the middle of the ride goes, to a tenth of a degree (about 11 km),
 * never its ends. Rides from before are filled in while the Garage is open: the last two months, a dozen a visit.
 */
import { isDemoModeActive } from '@/lib/demoMode';
import { fetchForecast, forecastUrl } from '@/lib/weatherApi';
import { readRides } from '@/features/ride/lib/rideStore';
import { patchStoredRide, storedRide } from '@/features/ride/lib/rideNames';
import { weatherFrom, type Hour } from './grimeMaths';

const DAY = 86_400_000;
/** As far back as the forecast service answers for, with room to spare. */
const BACK = 60 * DAY;
const PER_VISIT = 12;
const tried = new Set<string>();
const day = (t: number) => new Date(t).toISOString().slice(0, 10);

export async function weatherForRide(id: string): Promise<void> {
  if (isDemoModeActive() || tried.has(id)) return;
  const ride = storedRide(id);
  if (!ride?.endedAt || ride.weather || ride.passenger) return;
  const from = Date.parse(ride.startedAt);
  const to = Date.parse(ride.endedAt);
  const mid = ride.gpsPoints[ride.gpsPoints.length >> 1];
  if (!mid || !(to > from) || Date.now() - from > BACK) return;
  tried.add(id);
  const url = forecastUrl();
  url.searchParams.set('latitude', mid.lat.toFixed(1));
  url.searchParams.set('longitude', mid.lng.toFixed(1));
  url.searchParams.set('hourly', 'temperature_2m,precipitation');
  url.searchParams.set('timeformat', 'unixtime');
  url.searchParams.set('timezone', 'GMT');
  url.searchParams.set('start_date', day(from - 3_600_000));
  url.searchParams.set('end_date', day(to));
  try {
    const res = await fetchForecast(url);
    const h = res.ok ? (await res.json())?.hourly : null;
    if (!Array.isArray(h?.time)) return;
    const hours: Hour[] = h.time.map((t: number, i: number) => ({ at: t * 1000, temp: h.temperature_2m?.[i] ?? null, rain: h.precipitation?.[i] ?? null }));
    const weather = weatherFrom(hours, from, to);
    if (weather) patchStoredRide(id, { weather });
  } catch {
    /* offline: asked again at the next launch */
  }
}

let running = false;
/** The rides on a vehicle since its last wash that don't know their weather yet. */
export async function fillRideWeather(bikeId: string, since: number, stillWanted: () => boolean): Promise<void> {
  if (running || isDemoModeActive()) return;
  running = true;
  try {
    const todo = readRides()
      .filter((r) => r.bikeId === bikeId && r.endedAt && !r.weather && !r.passenger && !tried.has(r.id) && Date.parse(r.startedAt) > Math.max(since, Date.now() - BACK))
      .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
      .slice(0, PER_VISIT);
    for (const r of todo) {
      if (!stillWanted() || document.hidden) return;
      await weatherForRide(r.id);
    }
  } finally {
    running = false;
  }
}
