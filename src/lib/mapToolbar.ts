/**
 * What the rider last chose on the map's toolbar, kept for the next ride: the dark map or satellite, 3D, rain
 * shown or not, and the loop planner's style and length. Light: settings reads it on every start.
 */
import { useSyncExternalStore } from 'react';

export interface MapToolbar {
  basemap: 'dark' | 'satellite';
  threeD: boolean;
  /** Off pauses the radar and weather routing on the map; their switches in Settings stay as they are. */
  rain: boolean;
  loopVibe?: string;
  loopLength?: { n: number; miles: boolean };
}

const KEY = 'blacktop_map_toolbar';
const listeners = new Set<() => void>();
let state: MapToolbar = read();

function read(): MapToolbar {
  let v: Partial<MapToolbar> = {};
  try {
    v = JSON.parse(localStorage.getItem(KEY) || '{}') ?? {};
  } catch {
    // Unreadable: the usual map.
  }
  return { ...v, basemap: v.basemap === 'satellite' ? 'satellite' : 'dark', threeD: v.threeD === true, rain: v.rain !== false };
}

export const mapToolbar = () => state;

export function setMapToolbar(patch: Partial<MapToolbar>) {
  state = { ...state, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // A full phone: it holds until the app closes.
  }
  listeners.forEach((l) => l());
}

/** Rain switched on anywhere else (Settings, Console) shows on the map again, whatever its button was left at. */
export function rainSettingChanged(patch: object) {
  const p = patch as { weatherOverlayEnabled?: boolean; weatherRoutingEnabled?: boolean };
  if ((p.weatherOverlayEnabled || p.weatherRoutingEnabled) && !state.rain) setMapToolbar({ rain: true });
}

export function useMapToolbar(): MapToolbar {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    mapToolbar,
    mapToolbar,
  );
}
