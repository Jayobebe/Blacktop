/**
 * The Binder: the rider's documents, each a sleeve holding their own photo of
 * it (never a redrawn official document). A vehicle's (registration,
 * insurance, its inspection certificate, tax, warranty) or the rider's own,
 * the "You" compartment (licence, breakdown cover, track licence, an
 * international driving permit, passport or ID card).
 *
 * The details are kept here (`blacktop_binder`), the photos in their own
 * database (`binderPhotos.ts`). Left out of backups unless the rider ticks it
 * (`inBackup`, read by lib/backup as the Medical ID's is); the photos never
 * travel. Burn sweeps both. Opening it needs the alarm's pattern (`unlock.ts`),
 * but expiry dates are said everywhere a vehicle's tax and inspection are
 * (`binderDates`, folded into `checkDates`): the calendar, its reminders, the
 * Console, the Garage's glow and Mecha-Nick. Demo mode shows sample sleeves
 * and saves nothing. Imports nothing heavy, so officialChecks can read it.
 */
import { useSyncExternalStore } from 'react';
import { isDemoModeActive, onDemoModeChange, DEMO_BIKE_ID } from '@/lib/demoMode';

export const BINDER_KEY = 'blacktop_binder';
/** Whose a document is: a garage vehicle's id, or the rider's own. */
export const YOU = 'you';

export type DocKind =
  | 'registration' | 'insurance' | 'inspection' | 'tax' | 'warranty'
  | 'licence' | 'breakdown' | 'trackLicence' | 'idp' | 'id'
  | 'other';

export interface BinderDoc {
  id: string;
  /** A vehicle id, or `YOU`. */
  owner: string;
  kind: DocKind;
  /** Who issued it or what it is ("Admiral", "Annual pass"); the name itself for `other`. */
  title?: string;
  /** Policy, licence or membership number. */
  ref?: string;
  /** A number to ring (breakdown cover, an insurer's claims line). */
  phone?: string;
  /** YYYY-MM-DD. */
  expires?: string;
  note?: string;
  /** Photo ids in `binderPhotos` (front, back…). */
  photos: string[];
  addedAt: number;
}

interface Stored {
  docs: BinderDoc[];
  inBackup?: boolean;
}

const KINDS: DocKind[] = ['registration', 'insurance', 'inspection', 'tax', 'warranty', 'licence', 'breakdown', 'trackLicence', 'idp', 'id', 'other'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const str = (v: unknown, n = 120) => (typeof v === 'string' && v.trim() ? v.slice(0, n) : undefined);

function cleanDoc(v: unknown): BinderDoc | null {
  if (!v || typeof v !== 'object') return null;
  const d = v as Record<string, unknown>;
  if (typeof d.id !== 'string' || typeof d.owner !== 'string' || !KINDS.includes(d.kind as DocKind)) return null;
  return {
    id: d.id,
    owner: d.owner,
    kind: d.kind as DocKind,
    title: str(d.title),
    ref: str(d.ref, 60),
    phone: str(d.phone, 30),
    expires: typeof d.expires === 'string' && DAY.test(d.expires) ? d.expires : undefined,
    note: str(d.note, 400),
    photos: Array.isArray(d.photos) ? d.photos.filter((p): p is string => typeof p === 'string').slice(0, 4) : [],
    addedAt: typeof d.addedAt === 'number' ? d.addedAt : 0,
  };
}

function read(): Stored {
  try {
    const raw = JSON.parse(localStorage.getItem(BINDER_KEY) || '{}');
    const docs = Array.isArray(raw?.docs) ? raw.docs.map(cleanDoc).filter((d: BinderDoc | null): d is BinderDoc => !!d) : [];
    return { docs, inBackup: raw?.inBackup === true || undefined };
  } catch {
    return { docs: [] };
  }
}

/** Sample sleeves for demo mode (no photos: the sleeves show their outline). */
function demoStored(): Stored {
  const year = new Date().getFullYear();
  const soon = new Date(Date.now() + 19 * 864e5).toISOString().slice(0, 10);
  return {
    docs: [
      { id: 'demo-ins', owner: DEMO_BIKE_ID, kind: 'insurance', title: 'Bennetts', ref: 'BN-4471-0921', phone: '0800 000 000', expires: soon, photos: [], addedAt: 3 },
      { id: 'demo-v5', owner: DEMO_BIKE_ID, kind: 'registration', ref: 'V5C 1234 5678 901', photos: [], addedAt: 2 },
      // The same date as the demo register's MOT (officialChecks), so the two agree and it's said once.
      { id: 'demo-mot', owner: DEMO_BIKE_ID, kind: 'inspection', expires: new Date(Date.now() + 12 * 864e5).toISOString().slice(0, 10), photos: [], addedAt: 1 },
      { id: 'demo-lic', owner: YOU, kind: 'licence', ref: 'RIDER 801234 AB9CD', expires: `${year + 6}-08-02`, photos: [], addedAt: 3 },
      { id: 'demo-bd', owner: YOU, kind: 'breakdown', title: 'RAC', ref: 'RAC 55 1209 33', phone: '0800 000 000', expires: `${year + 1}-02-28`, photos: [], addedAt: 2 },
    ],
  };
}

let state: Stored = typeof window !== 'undefined' ? (isDemoModeActive() ? demoStored() : read()) : { docs: [] };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

if (typeof window !== 'undefined') {
  onDemoModeChange(() => {
    state = isDemoModeActive() ? demoStored() : read();
    emit();
  });
}

function save(next: Stored) {
  state = next;
  emit();
  if (isDemoModeActive()) return; // the demo's sleeves live in memory only
  try {
    if (next.docs.length || next.inBackup) localStorage.setItem(BINDER_KEY, JSON.stringify(next));
    else localStorage.removeItem(BINDER_KEY);
  } catch {
    /* this launch only */
  }
}

export const getBinder = () => state;

/** Told of every change (officialChecks refreshes its dates with it). */
export function subscribeBinder(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useBinder(): Stored {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => state,
  );
}

export function putDoc(doc: BinderDoc) {
  const clean = cleanDoc(doc);
  if (!clean) return;
  const others = state.docs.filter((d) => d.id !== clean.id);
  save({ ...state, docs: [...others, clean] });
}

/** Takes a document out and returns its photo ids, for the caller to delete. */
export function removeDoc(id: string): string[] {
  const doc = state.docs.find((d) => d.id === id);
  save({ ...state, docs: state.docs.filter((d) => d.id !== id) });
  return doc?.photos ?? [];
}

/** A vehicle gone from the garage takes its sleeves with it; returns their photo ids. */
export function removeOwner(owner: string): string[] {
  const gone = state.docs.filter((d) => d.owner === owner);
  if (!gone.length) return [];
  save({ ...state, docs: state.docs.filter((d) => d.owner !== owner) });
  return gone.flatMap((d) => d.photos);
}

export function setBinderInBackup(on: boolean) {
  save({ ...state, inBackup: on || undefined });
}

export const docsFor = (owner: string, all: BinderDoc[] = state.docs) =>
  all.filter((d) => d.owner === owner).sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || b.addedAt - a.addedAt);

/** The order sleeves sit in. */
export const ORDER: DocKind[] = ['licence', 'id', 'idp', 'breakdown', 'trackLicence', 'registration', 'insurance', 'inspection', 'tax', 'warranty', 'other'];

/** A document that's in date (or has no date): what the abroad list ticks off. */
export function holds(kind: DocKind, owners: string[], all: BinderDoc[] = state.docs): boolean {
  const today = new Date().toISOString().slice(0, 10);
  return all.some((d) => d.kind === kind && owners.includes(d.owner) && (!d.expires || d.expires >= today));
}

/** Breakdown cover with a number to ring, in date: the call button on the safety screens. */
export function breakdownCover(all: BinderDoc[] = state.docs): BinderDoc | null {
  const today = new Date().toISOString().slice(0, 10);
  return all.find((d) => d.kind === 'breakdown' && d.phone && (!d.expires || d.expires >= today)) ?? null;
}

export const newDocId = () => `doc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
