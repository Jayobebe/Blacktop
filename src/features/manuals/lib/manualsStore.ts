/**
 * What the rider writes into their Manuals: each vehicle's Specifications (their
 * own figures from the handbook) and the photos pinned to steps (ids only; the
 * pictures are in `blacktop_manuals`, never in a backup). Kept as
 * `blacktop_manuals`, carried by backups. Demo mode reads sample figures for the
 * demo bike and writes nothing.
 */
import { useSyncExternalStore } from 'react';
import { isDemoModeActive, onDemoModeChange } from '@/lib/demoMode';
import type { SpecKey } from './specs';

export const MANUALS_KEY = 'blacktop_manuals';

export interface ManualsState {
  specs: Record<string, Partial<Record<SpecKey, string>>>;
  /** `bikeId|jobId|step` → photo id. */
  pins: Record<string, string>;
}

const EMPTY: ManualsState = { specs: {}, pins: {} };

// The demo bike's Specifications stay empty: a figure there reads as Blacktop
// recommending it, and every vehicle's handbook says its own.
const DEMO: ManualsState = { specs: {}, pins: {} };

function clean(raw: unknown): ManualsState {
  if (!raw || typeof raw !== 'object') return EMPTY;
  const o = raw as Partial<ManualsState>;
  const specs: ManualsState['specs'] = {};
  for (const [bike, vals] of Object.entries(o.specs ?? {})) {
    if (!vals || typeof vals !== 'object') continue;
    const out: Partial<Record<SpecKey, string>> = {};
    for (const [k, v] of Object.entries(vals)) if (typeof v === 'string' && v.trim()) out[k as SpecKey] = v.slice(0, 80);
    specs[bike] = out;
  }
  const pins: ManualsState['pins'] = {};
  for (const [k, v] of Object.entries(o.pins ?? {})) if (typeof v === 'string') pins[k] = v;
  return { specs, pins };
}

let state: ManualsState = (() => {
  try {
    return clean(JSON.parse(localStorage.getItem(MANUALS_KEY) ?? 'null'));
  } catch {
    return EMPTY;
  }
})();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
onDemoModeChange(emit);

const current = () => (isDemoModeActive() ? DEMO : state);

function write(next: ManualsState) {
  if (isDemoModeActive()) return;
  state = next;
  try {
    localStorage.setItem(MANUALS_KEY, JSON.stringify(next));
  } catch {
    /* full: the change still shows until reload */
  }
  emit();
}

export function useManuals(): ManualsState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    current,
    current,
  );
}

export const getManuals = current;

export function setSpec(bikeId: string, key: SpecKey, value: string) {
  const vals = { ...(state.specs[bikeId] ?? {}) };
  const v = value.trim().slice(0, 80);
  if (v) vals[key] = v;
  else delete vals[key];
  write({ ...state, specs: { ...state.specs, [bikeId]: vals } });
}

export const pinKey = (bikeId: string, jobId: string, step: number) => `${bikeId}|${jobId}|${step}`;

/** Pins a photo to a step; returns the id it replaced, for deleting. */
export function setPin(key: string, photoId: string | null): string | undefined {
  const old = state.pins[key];
  const pins = { ...state.pins };
  if (photoId) pins[key] = photoId;
  else delete pins[key];
  write({ ...state, pins });
  return old;
}

/** A vehicle leaves the garage: its figures go and the ids of its photos come back for deleting. */
export function removeVehicleManuals(bikeId: string): string[] {
  const pins: ManualsState['pins'] = {};
  const gone: string[] = [];
  for (const [k, v] of Object.entries(state.pins)) {
    if (k.startsWith(`${bikeId}|`)) gone.push(v);
    else pins[k] = v;
  }
  const specs = { ...state.specs };
  delete specs[bikeId];
  write({ specs, pins });
  return gone;
}
