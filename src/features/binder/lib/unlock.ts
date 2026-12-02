/**
 * The Binder opens with the alarm's unlock pattern (set first if there isn't
 * one) and stays open while it's being used: it closes after five minutes
 * without a touch, when the app goes to the background, or by hand. Kept in
 * memory only, so a restart always finds it shut. Demo mode needs no pattern.
 */
import { useSyncExternalStore } from 'react';
import { hasAlarmPattern, requestPattern } from '@/features/alarm';
import { isDemoModeActive } from '@/lib/demoMode';
import { tr } from '@/lib/i18n';

const IDLE_MS = 5 * 60_000;
let openUntil = 0;
let timer = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

const isOpen = () => openUntil > Date.now();

function arm() {
  window.clearTimeout(timer);
  timer = window.setTimeout(lockBinder, Math.max(0, openUntil - Date.now()) + 50);
}

export function lockBinder() {
  if (!openUntil) return;
  openUntil = 0;
  window.clearTimeout(timer);
  emit();
}

/** Any touch inside keeps it open. */
export function touchBinder() {
  if (!isOpen()) return;
  openUntil = Date.now() + IDLE_MS;
  arm();
}

/** Asks for the pattern (or for one to be set); true once it's open. */
export async function unlockBinder(): Promise<boolean> {
  if (isOpen()) return true;
  if (!isDemoModeActive()) {
    const ok = hasAlarmPattern()
      ? await requestPattern('check', tr("Draw your unlock pattern"), tr("Your Binder opens with the pattern that turns off the anti-theft alarm."))
      : await requestPattern('set', tr("Set your unlock pattern"), tr("Your Binder opens with it. It's the same pattern that turns off the anti-theft alarm."));
    if (!ok) return false;
  }
  openUntil = Date.now() + IDLE_MS;
  arm();
  emit();
  return true;
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) lockBinder();
  });
}

export function useBinderOpen(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    isOpen,
    isOpen,
  );
}
