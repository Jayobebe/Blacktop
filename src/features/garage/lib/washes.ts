/** When each vehicle was washed (`blacktop_washes`, in backups; in memory only in demo mode). */
import { useSyncExternalStore } from 'react';
import { isDemoModeActive, onDemoModeChange } from '@/lib/demoMode';

const KEY = 'blacktop_washes';
const KEEP = 60;
type Washes = Record<string, number[]>;
const NONE: number[] = [];
const listeners = new Set<() => void>();
let real: Washes | null = null;
let demo: Washes = {};

function read(): Washes {
  if (isDemoModeActive()) return demo;
  if (!real) {
    try {
      const v = JSON.parse(localStorage.getItem(KEY) || '{}');
      real = v && typeof v === 'object' && !Array.isArray(v) ? (v as Washes) : {};
    } catch {
      real = {};
    }
  }
  return real;
}
function write(next: Washes) {
  if (isDemoModeActive()) demo = next;
  else {
    real = next;
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* full: washed until the app closes */
    }
  }
  listeners.forEach((l) => l());
}
onDemoModeChange(() => {
  demo = {};
  listeners.forEach((l) => l());
});

export function markWashed(bikeId: string) {
  const all = read();
  write({ ...all, [bikeId]: [...(all[bikeId] ?? NONE), Date.now()].slice(-KEEP) });
}
export function forgetWashes(bikeId: string) {
  const { [bikeId]: _gone, ...rest } = read();
  write(rest);
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
/** A vehicle's washes, oldest first. */
export function useWashes(bikeId: string | undefined): number[] {
  return useSyncExternalStore(subscribe, () => {
    const v = bikeId ? read()[bikeId] : undefined;
    return Array.isArray(v) ? v : NONE;
  });
}
