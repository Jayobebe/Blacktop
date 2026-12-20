import { useSyncExternalStore } from 'react';
import type { RideSession } from '@/types/blacktop';
import type { GMax } from '@/lib/gForceVector';

/**
 * A guest: someone new to Blacktop who opened a convoy's QR with their phone's own camera and
 * rides with it without setting up. They get a nameless sign-in (convoy channels are for members
 * only) and a name on that convoy, nothing else: no profile on the phone, no history, stats,
 * garage or crew. At the end they can save the receipt, then everything goes (the account on the
 * server too). Kept as `blacktop_guest`, left out of backups; Burn's sweep takes it.
 *
 * This file imports nothing of the app's, so the profile store, the ride and the passenger code
 * can all ask `isGuest()`.
 */
export const GUEST_KEY = 'blacktop_guest';

/** What the receipt at the end needs, and nothing more (no track). */
export interface GuestReceipt {
  endedAt: string;
  convoy: boolean;
  stats: { duration: number; distance: number; maxSpeed: number; averageSpeed: number; maxLean?: number; maxGForce?: number; gEnvelope?: number[]; gMax?: GMax };
  passenger: RideSession['passenger'] | null;
}

export interface GuestState {
  name: string;
  since: string;
  receipt: GuestReceipt | null;
}

function read(): GuestState | null {
  try {
    const raw = localStorage.getItem(GUEST_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<GuestState>;
    if (typeof p.name !== 'string' || !p.name) return null;
    return { name: p.name, since: typeof p.since === 'string' ? p.since : new Date().toISOString(), receipt: p.receipt ?? null };
  } catch {
    return null;
  }
}

let state: GuestState | null = typeof window === 'undefined' ? null : read();
const listeners = new Set<() => void>();

function write(next: GuestState | null) {
  state = next;
  try {
    if (next) localStorage.setItem(GUEST_KEY, JSON.stringify(next));
    else localStorage.removeItem(GUEST_KEY);
  } catch {
    /* kept in memory for this launch */
  }
  listeners.forEach((l) => l());
}

export const isGuest = () => state !== null;
export const getGuest = () => state;

export function setGuest(name: string) {
  write({ name, since: new Date().toISOString(), receipt: null });
}
export function clearGuest() {
  write(null);
}

/** A finished ride, kept for the end screen instead of going into History. */
export function setGuestReceipt(receipt: GuestReceipt) {
  if (state) write({ ...state, receipt });
}

/** The ride's receipt from a finished ride (the ride itself is not kept). */
export function guestReceiptOf(ride: RideSession): GuestReceipt {
  return {
    endedAt: ride.endedAt ?? new Date().toISOString(),
    convoy: !!ride.isConvoyRide,
    passenger: ride.passenger ?? null,
    stats: {
      duration: ride.duration,
      distance: ride.distance,
      maxSpeed: ride.maxSpeed,
      averageSpeed: ride.averageSpeed,
      maxLean: Math.max(ride.maxLeanLeft || 0, ride.maxLeanRight || 0) || undefined,
      maxGForce: ride.maxGForce,
      gEnvelope: ride.gEnvelope,
      gMax: ride.gMax,
    },
  };
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}
export function useGuest(): GuestState | null {
  return useSyncExternalStore(subscribe, getGuest, getGuest);
}
