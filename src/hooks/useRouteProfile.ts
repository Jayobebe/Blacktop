import { useEffect, useState } from 'react';
import { profileAlong } from '@/lib/elevation';
import { cleanProfile, findClimbs, summarise, type Climb, type Profile, type ProfileSummary } from '@/lib/climbs';

export interface RouteProfile {
  /** Cleaned (bridges, tunnels and noise out). */
  profile: Profile;
  climbs: Climb[];
  summary: ProfileSummary;
}

type LngLat = [number, number];

// The last few lines' answers, so going back to a route doesn't read the tiles again.
const done = new Map<string, RouteProfile | null>();
const keyOf = (c: LngLat[]) => {
  const a = c[0];
  const b = c[c.length - 1];
  const m = c[c.length >> 1];
  return `${c.length}:${a[0].toFixed(5)},${a[1].toFixed(5)}:${m[0].toFixed(5)},${m[1].toFixed(5)}:${b[0].toFixed(5)},${b[1].toFixed(5)}`;
};

/** A route line's heights, climbs and steep descents (null until read; null if the tiles can't be had). */
export async function routeProfile(coords: LngLat[], signal?: AbortSignal): Promise<RouteProfile | null> {
  if (coords.length < 2) return null;
  const key = keyOf(coords);
  if (done.has(key)) return done.get(key) ?? null;
  const raw = await profileAlong(coords, { signal });
  if (signal?.aborted) return null;
  const profile = raw ? cleanProfile(raw) : null;
  const summary = profile ? summarise(profile) : null;
  const out = profile && summary ? { profile, climbs: findClimbs(profile, false), summary } : null;
  done.set(key, out);
  while (done.size > 8) done.delete(done.keys().next().value as string);
  return out;
}

/** `routeProfile` for a component: the answer for these coords, or null while it's read. */
export function useRouteProfile(coords: LngLat[] | null | undefined, on = true): RouteProfile | null {
  const [state, setState] = useState<{ coords: LngLat[]; out: RouteProfile | null } | null>(null);
  useEffect(() => {
    if (!coords || coords.length < 2 || !on) return;
    const ctl = new AbortController();
    void routeProfile(coords, ctl.signal).then((out) => {
      if (!ctl.signal.aborted) setState({ coords, out });
    });
    return () => ctl.abort();
  }, [coords, on]);
  return on && state && state.coords === coords ? state.out : null;
}
