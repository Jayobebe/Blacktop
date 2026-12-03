/**
 * Viewing notes: a vehicle the rider is going to look at, kept apart from the
 * Garage's own vehicles so it never becomes the one rides, cards or the
 * Console count against. Kept on the phone (`blacktop_viewings`, carried by
 * backups); its photos are in their own database (`viewingPhotos.ts`, never
 * in a backup). The day and place of the viewing are a calendar plan (so the
 * calendar, Up next and the hour-before reminder have it); its plate's
 * official record is an Official check under `viewing:<id>`.
 *
 * Nothing is stamped or judged: the notes are the rider's own, and a viewing
 * is removed like a Garage vehicle when they're done with it.
 */
import { useSyncExternalStore } from 'react';
import type { VehicleType } from '@/features/experience/lib/vehicles';
import type { BikePhotos, BikePlacement } from '@/features/garage/types';
import { addCalendarItem, removeCalendarItem, updateCalendarItem, type PlanItem } from '@/features/calendar/lib/calendarStore';
import { forgetCheck } from '@/features/garage/lib/officialChecks';
import { isDemoModeActive, onDemoModeChange } from '@/lib/demoMode';
import { tr } from '@/lib/i18n';
import { deleteViewingPhotos } from './viewingPhotos';

export type Mark = 'ok' | 'worry' | 'bad';
export const MARKS: Mark[] = ['ok', 'worry', 'bad'];

export interface ViewingCheck {
  mark?: Mark;
  note?: string;
  /** A photo id (viewingPhotos). */
  photo?: string;
}

export interface Place {
  lat: number;
  lng: number;
  name: string;
  address?: string;
}

export interface Viewing {
  id: string;
  createdAt: number;
  name: string;
  kind: VehicleType;
  year?: string;
  /** The asking price, in the ledger's currency. */
  price?: number;
  /** The day (YYYY-MM-DD), time (HH:MM) and place of the viewing. */
  day?: string;
  time?: string;
  place?: Place;
  /** The calendar plan made for it. */
  calId?: string;
  /** Its picture on the shop floor (as a Garage vehicle's). */
  photos?: BikePhotos;
  placement?: BikePlacement;
  /** Photos clipped to the notes (ids). */
  pics: string[];
  /** The walk-round, by check id. */
  checks: Record<string, ViewingCheck>;
  /** The paperwork ticked. */
  papers: Record<string, boolean>;
  notes?: string;
  /** Running costs, as the rider types them. */
  power?: 'fuel' | 'electric';
  /** mpg / litres per 100 km for fuel, distance per kWh for electric. */
  economy?: number;
  /** A litre (a gallon in the US) or a kWh. */
  unitPrice?: number;
  /** An insurance quote for a year. */
  insurance?: number;
  /** The seller's sale pack it was started from (its id at blacktoplive.com/sale/<id>). */
  sale?: string;
  /** The plate the sale pack showed, offered for the official record. */
  salePlate?: string;
}

export const VIEWINGS_KEY = 'blacktop_viewings';
/** Three side by side is as many as compare well; more can be kept. */
export const MAX_VIEWINGS = 6;
export const MAX_PICS = 6;

/** The Official check key for a viewing. */
export const recordKey = (id: string) => `viewing:${id}`;

let viewings: Viewing[] = read();
const listeners = new Set<() => void>();

function read(): Viewing[] {
  try {
    const raw = JSON.parse(localStorage.getItem(VIEWINGS_KEY) || '[]') as unknown;
    return Array.isArray(raw) ? raw.filter((v): v is Viewing => !!v && typeof v === 'object' && typeof (v as Viewing).id === 'string').map(clean) : [];
  } catch {
    return [];
  }
}

function clean(v: Viewing): Viewing {
  return { ...v, name: String(v.name || '').slice(0, 60), pics: Array.isArray(v.pics) ? v.pics.slice(0, MAX_PICS) : [], checks: v.checks && typeof v.checks === 'object' ? v.checks : {}, papers: v.papers && typeof v.papers === 'object' ? v.papers : {} };
}

// Demo mode: one viewing, changed in memory only.
const day = (n: number) => {
  const d = new Date(Date.now() + n * 864e5);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
let demo: Viewing[] | null = null;
function demoViewings(): Viewing[] {
  demo ??= [
    {
      id: 'demo-viewing',
      createdAt: Date.now() - 864e5,
      name: 'Triumph Street Triple',
      kind: 'motorcycle',
      year: '2019',
      price: 6450,
      day: day(3),
      time: '11:00',
      place: { lat: 50.8429, lng: -0.1313, name: 'Brighton' },
      pics: [],
      checks: { 'm-forks': { mark: 'ok' }, 'm-crash': { mark: 'worry', note: 'Scuffed left bar end and footpeg' }, 'm-chain': { mark: 'bad', note: 'Tight spots, hooked rear sprocket' } },
      papers: { doc: true, vin: true },
      power: 'fuel',
    },
  ];
  return demo;
}

const snapshot = () => (isDemoModeActive() ? demoViewings() : viewings);
const emit = () => listeners.forEach((l) => l());
if (typeof window !== 'undefined') onDemoModeChange(emit);

function save(next: Viewing[]) {
  if (isDemoModeActive()) {
    demo = next;
    emit();
    return;
  }
  viewings = next;
  try {
    localStorage.setItem(VIEWINGS_KEY, JSON.stringify(next));
  } catch {
    /* this launch only */
  }
  emit();
}

export function useViewings(): Viewing[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    snapshot,
    snapshot,
  );
}

export const getViewings = snapshot;

export function addViewing(name: string, kind: VehicleType): Viewing | null {
  const list = snapshot();
  if (list.length >= MAX_VIEWINGS) return null;
  const v: Viewing = { id: crypto.randomUUID(), createdAt: Date.now(), name: name.trim().slice(0, 60), kind, pics: [], checks: {}, papers: {} };
  save([...list, v]);
  return v;
}

export function updateViewing(id: string, patch: Partial<Viewing> | ((v: Viewing) => Partial<Viewing>)) {
  save(snapshot().map((v) => (v.id === id ? { ...v, ...(typeof patch === 'function' ? patch(v) : patch) } : v)));
}

export function setCheck(id: string, check: string, patch: Partial<ViewingCheck>) {
  updateViewing(id, (v) => ({ checks: { ...v.checks, [check]: { ...v.checks[check], ...patch } } }));
}

/** The day, time and place, kept in step with its calendar plan. */
export function setWhen(id: string, when: { day?: string; time?: string; place?: Place }) {
  const v = snapshot().find((x) => x.id === id);
  if (!v) return;
  const next = { ...v, ...when };
  let calId = v.calId;
  if (!isDemoModeActive()) {
    const plan: Omit<PlanItem, 'id' | 'createdAt'> = { kind: 'plan', day: next.day!, time: next.time, title: tr("Viewing: {0}", [next.name]), place: next.place, notify: true };
    if (!next.day) {
      if (calId) removeCalendarItem(calId);
      calId = undefined;
    } else if (calId) updateCalendarItem(calId, plan);
    else calId = addCalendarItem(plan).id;
  }
  updateViewing(id, { ...when, calId });
}

/** Gone, with its calendar plan, its official record and its photos. */
export function removeViewing(id: string) {
  const v = snapshot().find((x) => x.id === id);
  if (!v) return;
  save(snapshot().filter((x) => x.id !== id));
  if (isDemoModeActive()) return;
  if (v.calId) removeCalendarItem(v.calId);
  forgetCheck(recordKey(id));
  const photos = [...v.pics, ...Object.values(v.checks).map((c) => c.photo).filter((p): p is string => !!p)];
  void deleteViewingPhotos(photos);
}
