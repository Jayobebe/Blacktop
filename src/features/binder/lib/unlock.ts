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
import { clearPicker, notePicker, pickerReturned } from '@/lib/pickerReturn';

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
  clearPicker();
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

/** Opens it without asking when the app has just come back from the Binder's own photo picker. */
export function reopenAfterPicker() {
  if (isOpen() || !pickerReturned('binder')) return;
  openUntil = Date.now() + IDLE_MS;
  arm();
  emit();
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

/**
 * The phone's photo picker or camera puts the app in the background, which
 * would shut the Binder (and the sheet the photo was for) under the rider: a
 * picker opened from inside it holds it open for up to ten minutes, until the
 * picker answers.
 */
let pickingUntil = 0;
/** Where the open Binder is (the Garage's Inspections tab at its vehicle, or /binder): the tab isn't in the address. */
let binderHome: string | undefined;
export function setBinderHome(path: string) {
  binderHome = path;
}
export function holdBinderForPicker() {
  pickingUntil = Date.now() + 10 * 60_000;
  notePicker('binder', binderHome);
  touchBinder();
}
export function releaseBinderPicker() {
  pickingUntil = 0;
  clearPicker();
  touchBinder();
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      // Back from the picker: its answer comes straight after, a cancel never does.
      // A minute: the chooser and then the camera can each hide the app in turn.
      if (pickingUntil) {
        const hold = pickingUntil;
        // Only this hold: a later pick (the other side) keeps its own.
        window.setTimeout(() => pickingUntil === hold && (pickingUntil = 0), 60_000);
      }
      return;
    }
    if (pickingUntil > Date.now()) return;
    lockBinder();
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
