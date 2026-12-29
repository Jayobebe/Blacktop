/**
 * Convoy replay: everyone in a convoy in this rider's own flyover. What the convoy's riders say over its live
 * channel as they ride (where they are, every four seconds) is kept on this phone while it rides, and goes with
 * the ride once it's saved.
 *
 * Only riders who said yes are kept (`convoyReplay`, asked in the lobby; their phone marks what it sends), only
 * by riders who said yes themselves, never on the server, never with their speed, and without the ends of
 * their ride they rode alone (`trimEnds`). Saying no part-way takes back what was kept so far. A guest neither
 * keeps nor is kept.
 *
 * Kept in their own database (`blacktop_convoy_tracks`), a row a ride, as ride photos are: swept when the ride
 * goes, in a backup, wiped by Burn.
 */
import type { GpsPoint } from '@/types/blacktop';
import { ACCENT_COLORS } from '@/features/settings/hooks/useSettings';
import { getConvoySnapshot } from '@/features/convoy/hooks/useConvoyState';
import { setConvoyHeardListener } from '@/lib/convoyLive';
import { isGuest } from '@/features/guest/lib/guest';
import { isDemoModeActive } from '@/lib/demoMode';
import { put, Reader } from './trackCodec';
import { trimEnds, type ReplayPoint, type ReplayRider } from './convoyReplayMaths';

const DB = 'blacktop_convoy_tracks';
const STORE = 'rides';
const LIVE = 'live';
/** Fewer than this isn't worth a pin (they were there under a minute). */
const MIN_POINTS = 12;
const SAVE_MS = 60_000;

interface Row {
  id: string;
  /** The ride in progress it belongs to (its start time); only on the live row. */
  startedAt?: string;
  riders: Array<{ id: string; name: string; color: string; t: string }>;
}

/** This rider may be shown on a convoy mate's family map (features/follow; asked in the lobby). */
export function familyCanSee(): boolean {
  if (isGuest() || isDemoModeActive()) return false;
  try {
    return (JSON.parse(localStorage.getItem('blacktop-settings') ?? '{}') as { familyCanSee?: boolean | null }).familyCanSee === true;
  } catch {
    return false;
  }
}

/** This rider has said yes, and is one who keeps rides. */
export function convoyReplayOn(): boolean {
  if (isGuest() || isDemoModeActive()) return false;
  try {
    return (JSON.parse(localStorage.getItem('blacktop-settings') ?? '{}') as { convoyReplay?: boolean | null }).convoyReplay === true;
  } catch {
    return false;
  }
}

let db: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  db ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE, { keyPath: 'id' });
    };
    req.onsuccess = () => {
      req.result.onversionchange = () => {
        req.result.close();
        db = null;
      };
      resolve(req.result);
    };
    req.onerror = () => {
      db = null;
      reject(req.error);
    };
  });
  return db;
}
const ask = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
const store = async (mode: IDBTransactionMode) => (await open()).transaction(STORE, mode).objectStore(STORE);

export function packReplay(points: ReplayPoint[]): string {
  const out: string[] = [];
  let [t, lat, lng] = [0, 0, 0];
  for (const p of points) {
    const [a, b, c] = [Math.round(p.t / 100), Math.round(p.lat * 1e5), Math.round(p.lng * 1e5)];
    put(out, a - t);
    put(out, b - lat);
    put(out, c - lng);
    [t, lat, lng] = [a, b, c];
  }
  return out.join('');
}
export function unpackReplay(s: string): ReplayPoint[] {
  const r = new Reader(s);
  const out: ReplayPoint[] = [];
  let [t, lat, lng] = [0, 0, 0];
  while (!r.done) {
    t += r.next();
    lat += r.next();
    lng += r.next();
    out.push({ t: t * 100, lat: lat / 1e5, lng: lng / 1e5 });
  }
  return out;
}
const packed = (riders: Iterable<ReplayRider>): Row['riders'] => [...riders].map((r) => ({ id: r.id, name: r.name, color: r.color, t: packReplay(r.points) }));

// ---- The ride in progress --------------------------------------------------------------------------------

let ride: string | null = null;
const riders = new Map<string, ReplayRider>();
let savedAt = 0;

function saveLive() {
  if (!ride) return;
  savedAt = Date.now();
  const row: Row = { id: LIVE, startedAt: ride, riders: packed(riders.values()) };
  void store('readwrite').then((s) => s.put(row)).catch(() => {});
}

/** A ride with a convoy is under way (again, after a reload: what was kept so far is read back). */
export function startConvoyReplay(startedAt: string | null) {
  if (!startedAt || ride === startedAt || !convoyReplayOn()) return;
  ride = startedAt;
  riders.clear();
  savedAt = Date.now();
  void store('readonly')
    .then((s) => ask<Row | undefined>(s.get(LIVE)))
    .then((row) => {
      if (row?.startedAt !== startedAt || ride !== startedAt) return;
      for (const r of row.riders) {
        const now = riders.get(r.id);
        riders.set(r.id, { id: r.id, name: now?.name ?? r.name, color: now?.color ?? r.color, points: [...unpackReplay(r.t), ...(now?.points ?? [])] });
      }
    })
    .catch(() => {});
}

setConvoyHeardListener((id, s) => {
  if (!ride) return;
  if (!s.replay) {
    // Not one of theirs to keep, or they've changed their mind.
    if (riders.delete(id)) saveLive();
    return;
  }
  if (s.currentLat == null || s.currentLng == null || !convoyReplayOn()) return;
  const member = getConvoySnapshot().members.find((m) => m.userId === id);
  let r = riders.get(id);
  if (!r) riders.set(id, (r = { id, name: '', color: '', points: [] }));
  if (member) {
    r.name = member.name;
    r.color = (ACCENT_COLORS.find((c) => c.id === member.accentColor) ?? ACCENT_COLORS[0]).hsl;
  }
  r.points.push({ lat: s.currentLat, lng: s.currentLng, t: s.heardAt ?? Date.now() });
  if (Date.now() - savedAt > SAVE_MS) saveLive();
});
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && riders.size) saveLive();
  });
}

/** The ride's over: who was on it, their lines kept with it (`rideId` null: the ride wasn't, so nor are they). */
export function takeConvoyReplay(rideId: string | null, own: GpsPoint[]): string[] {
  if (!ride) return [];
  const kept = rideId
    ? [...riders.values()].map((r) => ({ ...r, points: trimEnds(r.points, own) })).filter((r) => r.name && r.points.length >= MIN_POINTS)
    : [];
  ride = null;
  riders.clear();
  void store('readwrite')
    .then((s) => {
      s.delete(LIVE);
      if (rideId && kept.length) s.put({ id: rideId, riders: packed(kept) } satisfies Row);
    })
    .catch(() => {});
  return kept.map((r) => r.name);
}

// ---- Kept with a ride ------------------------------------------------------------------------------------

export async function convoyReplayFor(rideId: string): Promise<ReplayRider[]> {
  try {
    const row = await ask<Row | undefined>((await store('readonly')).get(rideId));
    return (row?.riders ?? []).map((r) => ({ id: r.id, name: r.name, color: r.color, points: unpackReplay(r.t) }));
  } catch {
    return [];
  }
}

/** The lines of rides that are gone go too. */
export async function sweepConvoyReplays(rideIds: Iterable<string>): Promise<void> {
  try {
    const keep = new Set<IDBValidKey>([...rideIds, LIVE]);
    const s = await store('readwrite');
    for (const k of await ask(s.getAllKeys())) if (!keep.has(k)) s.delete(k);
  } catch {
    /* next time */
  }
}

export async function replaysForBackup(): Promise<Row[] | null> {
  const rows = (await ask<Row[]>((await store('readonly')).getAll())).filter((r) => r.id !== LIVE);
  return rows.length ? rows : null;
}

/** From a backup file: only what has the right shape. */
export async function restoreReplays(rows: unknown): Promise<void> {
  if (!Array.isArray(rows)) return;
  try {
    const s = await store('readwrite');
    for (const row of rows as Row[]) {
      if (typeof row?.id !== 'string' || row.id === LIVE || !Array.isArray(row.riders)) continue;
      const ok = row.riders
        .filter((r) => r && [r.id, r.name, r.color, r.t].every((v) => typeof v === 'string') && /^[\d. %]{5,24}$/.test(r.color) && /^[\w-]*$/.test(r.t))
        .map((r) => ({ id: r.id, name: r.name.slice(0, 40), color: r.color, t: r.t }));
      if (ok.length) s.put({ id: row.id, riders: ok } satisfies Row);
    }
  } catch {
    /* the rides themselves are back */
  }
}
