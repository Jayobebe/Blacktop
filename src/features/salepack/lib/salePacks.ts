/**
 * The rider's sale packs: one a vehicle at most, published to the server
 * (migration 20261205000000_sale_packs.sql) and remembered here by vehicle
 * (`blacktop_sale_packs`, with the choices made for each; left out of backups:
 * a pack belongs to the account). Burn deletes the packs with the account.
 */
import { useSyncExternalStore } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { DEMO_BIKE, isDemoModeActive, onDemoModeChange } from '@/lib/demoMode';
import { shareOrigin } from '@/lib/platform';
import { DEFAULT_CHOICES, type PublicSalePack, type SaleChoices, type SalePackData } from './pack';

export interface MyPack {
  id: string;
  status: 'live' | 'sold';
  views: number;
  createdAt: number;
  expiresAt: number;
  soldAt?: number;
}

interface Stored {
  packs: Record<string, MyPack>;
  choices: Record<string, SaleChoices>;
}

const KEY = 'blacktop_sale_packs';
const rpc = (name: string, args?: Record<string, unknown>) => supabase.rpc(name as never, args as never) as unknown as Promise<{ data: unknown; error: { message?: string; code?: string } | null }>;

function read(): Stored {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (v && typeof v === 'object' && v.packs && v.choices) return v as Stored;
  } catch {
    /* afresh */
  }
  return { packs: {}, choices: {} };
}

let state: Stored = typeof window !== 'undefined' ? read() : { packs: {}, choices: {} };
// Demo mode: the demo Ducati listed a month ago with five days left, so the
// Console card offers Renew, the calendar has its end and the page opens.
const DEMO_ID = 'demo';
const DEMO_PACKS: Stored = {
  packs: { [DEMO_BIKE.id]: { id: DEMO_ID, status: 'live', views: 143, createdAt: Date.now() - 25 * 864e5, expiresAt: Date.now() + 5 * 864e5 } },
  choices: {},
};
function demoData(): SalePackData {
  return {
    v: 1,
    title: DEMO_BIKE.name,
    makeModel: DEMO_BIKE.makeModel,
    kind: 'motorcycle',
    year: 2021,
    price: { amount: 15995, currency: 'GBP' },
    description: "Lovely bike, always garaged. Two keys, owner's manual and the original exhaust.",
    picture: DEMO_BIKE.photos?.hero,
    photos: [],
    unit: 'mi',
    odometerKm: 13460,
    ownedSince: DEMO_BIKE.createdAt,
    keepers: 2,
    loggedKm: 9260,
    loggedRides: 38,
    services: DEMO_BIKE.maintenance.map((m) => ({ name: m.name, lastKm: m.lastServiceKm, intervalKm: m.intervalKm, tone: m.name === 'Chain lube' ? 'over' : 'ok' })),
    jobs: [{ title: 'Chain adjusted', at: Date.now() - 40 * 864e5, km: 12900 }],
    parts: [
      { kind: 'tyre_rear', name: 'Pirelli Diablo Rosso IV', fittedAt: Date.now() - 120 * 864e5, fittedKm: 7900, story: { km: 2290, corners: 2046, trackDays: 1 } },
      { kind: 'pads', name: 'Brembo Z04', fittedAt: Date.now() - 300 * 864e5, fittedKm: 4800, story: { km: 5390, corners: 2046, trackDays: 1 } },
    ],
    official: { country: 'GB' },
    madeAt: Date.now() - 25 * 864e5,
  };
}
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
if (typeof window !== 'undefined') onDemoModeChange(emit);

function save(next: Stored) {
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* this launch only */
  }
  emit();
}

const current = () => (isDemoModeActive() ? DEMO_PACKS : state);

export function useSalePacks(): Stored {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    current,
    current,
  );
}

export const saleUrl = (id: string) => `${shareOrigin()}/sale/${id}`;
export const choicesFor = (bikeId: string): SaleChoices => ({ ...DEFAULT_CHOICES, ...(current().choices[bikeId] ?? {}) });

export function rememberChoices(bikeId: string, c: SaleChoices) {
  if (isDemoModeActive()) return;
  save({ ...state, choices: { ...state.choices, [bikeId]: c } });
}

const ms = (v: unknown) => (typeof v === 'string' ? Date.parse(v) : 0);

/** Reads the rider's packs back from the server (views, sold, gone). */
export async function refreshMyPacks(): Promise<void> {
  if (isDemoModeActive()) return;
  const { data, error } = await rpc('my_sale_packs');
  if (error || !Array.isArray(data)) return;
  const packs: Record<string, MyPack> = {};
  for (const r of data as Array<Record<string, unknown>>) {
    const bike = String(r.vehicle_key ?? '');
    if (!bike || packs[bike]) continue;
    packs[bike] = {
      id: String(r.id),
      status: r.status === 'sold' ? 'sold' : 'live',
      views: Number(r.views) || 0,
      createdAt: ms(r.created_at),
      expiresAt: ms(r.expires_at),
      soldAt: r.sold_at ? ms(r.sold_at) : undefined,
    };
  }
  save({ ...state, packs });
}

export type PublishResult = 'ok' | 'too_big' | 'too_many' | 'limited' | 'failed';

export async function publishPack(bikeId: string, data: SalePackData): Promise<PublishResult> {
  const existing = state.packs[bikeId];
  const { data: res, error } = await rpc('publish_sale_pack', { _id: existing?.status === 'live' ? existing.id : null, _vehicle: bikeId, _data: data });
  if (error) {
    const m = error.message ?? '';
    if (/too big/.test(m)) return 'too_big';
    if (/too many/.test(m)) return 'too_many';
    if (/rate limited/.test(m)) return 'limited';
    return 'failed';
  }
  const row = Array.isArray(res) ? (res[0] as Record<string, unknown> | undefined) : undefined;
  if (!row?.id) return 'failed';
  save({
    ...state,
    packs: {
      ...state.packs,
      [bikeId]: { id: String(row.id), status: 'live', views: existing?.status === 'live' ? existing.views : 0, createdAt: existing?.status === 'live' ? existing.createdAt : Date.now(), expiresAt: ms(row.expires_at) },
    },
  });
  return 'ok';
}

const drop = (bikeId: string) => {
  const packs = { ...state.packs };
  delete packs[bikeId];
  save({ ...state, packs });
};

export async function withdrawPack(bikeId: string): Promise<boolean> {
  const p = state.packs[bikeId];
  if (!p) return true;
  const { error } = await rpc('withdraw_sale_pack', { _id: p.id });
  if (error) return false;
  drop(bikeId);
  return true;
}

export async function markPackSold(bikeId: string): Promise<boolean> {
  const p = state.packs[bikeId];
  if (!p) return false;
  const { data, error } = await rpc('mark_sale_pack_sold', { _id: p.id });
  if (error || !data) return false;
  save({ ...state, packs: { ...state.packs, [bikeId]: { ...p, status: 'sold', soldAt: Date.now(), expiresAt: Date.now() + 14 * 864e5 } } });
  return true;
}

export async function renewPack(bikeId: string): Promise<boolean> {
  const p = state.packs[bikeId];
  if (!p) return false;
  const { data, error } = await rpc('renew_sale_pack', { _id: p.id });
  if (error || !data) return false;
  save({ ...state, packs: { ...state.packs, [bikeId]: { ...p, expiresAt: ms(data) || Date.now() + 90 * 864e5 } } });
  return true;
}

/** A pack of the rider's own as it stands on the server (to start an update from its photos). */
export async function myPackData(id: string): Promise<SalePackData | null> {
  if (id === DEMO_ID && isDemoModeActive()) return demoData();
  const { data, error } = await rpc('my_sale_pack_data', { _id: id });
  return error || !data || typeof data !== 'object' ? null : (data as SalePackData);
}

/** The page a buyer opens: anyone, no account. Counts a view. */
export async function loadPublicPack(id: string): Promise<PublicSalePack | null | 'down'> {
  if (id === DEMO_ID && isDemoModeActive()) {
    const p = DEMO_PACKS.packs[DEMO_BIKE.id];
    return { data: demoData(), status: 'live', views: p.views, createdAt: new Date(p.createdAt).toISOString(), updatedAt: new Date(p.createdAt).toISOString(), soldAt: null, expiresAt: new Date(p.expiresAt).toISOString() };
  }
  const { data, error } = await rpc('sale_pack_public', { _id: id });
  if (error) return 'down';
  if (!data || typeof data !== 'object') return null;
  const d = data as PublicSalePack;
  if (!d.data || typeof d.data !== 'object' || !Array.isArray(d.data.photos)) return null;
  return d;
}

export type ReportReason = 'scam' | 'not_theirs' | 'wrong' | 'offensive' | 'other';

export async function reportPack(id: string, reason: ReportReason, note: string): Promise<boolean> {
  const { error } = await rpc('report_sale_pack', { _id: id, _reason: reason, _note: note.slice(0, 500) });
  return !error;
}
