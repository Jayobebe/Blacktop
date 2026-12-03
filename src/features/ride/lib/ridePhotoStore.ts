/**
 * Ride photos, kept on the phone in their own database (`blacktop_ride_photos`): the ride itself only
 * carries a photo's id and the moment of the ride it belongs to. Kept in the ride, as they were until
 * 2026-12-01, a few of them filled local storage, which is where every ride, setting and card lives.
 */
import { useEffect, useState } from 'react';
import type { RidePhoto, RideSession } from '@/types/blacktop';

const DB = 'blacktop_ride_photos';
const STORE = 'photos';
import { decodeSmall, releaseCanvas } from '@/lib/decodeSmall';

const MAX_SIDE = 1600;

interface Row {
  id: string;
  rideId: string;
  blob: Blob;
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

export async function savePhoto(id: string, rideId: string, blob: Blob): Promise<void> {
  const tx = (await open()).transaction(STORE, 'readwrite');
  tx.objectStore(STORE).put({ id, rideId, blob } satisfies Row);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function loadPhoto(id: string): Promise<Blob | null> {
  try {
    const row = await ask<Row | undefined>((await open()).transaction(STORE).objectStore(STORE).get(id));
    return row?.blob ?? null;
  } catch {
    return null;
  }
}

export async function deletePhotos(ids: string[]): Promise<void> {
  if (!ids.length) return;
  try {
    const store = (await open()).transaction(STORE, 'readwrite').objectStore(STORE);
    ids.forEach((id) => store.delete(id));
  } catch {
    /* swept later */
  }
}

/** Every photo kept, without its picture (a size each). */
export async function listPhotos(): Promise<Array<{ id: string; rideId: string; size: number }>> {
  try {
    const rows = await ask<Row[]>((await open()).transaction(STORE).objectStore(STORE).getAll());
    return rows.map((r) => ({ id: r.id, rideId: r.rideId, size: r.blob.size }));
  } catch {
    return [];
  }
}

/** The photos of rides that are gone go too. */
export async function sweepPhotos(rideIds: Iterable<string>): Promise<void> {
  const kept = new Set(rideIds);
  await deletePhotos((await listPhotos()).filter((p) => !kept.has(p.rideId)).map((p) => p.id));
}

/** A picked picture as a JPEG of a sensible size. */
export async function shrinkPhoto(file: Blob): Promise<Blob> {
  // Decoded already shrunk: a full-size camera photo decoded whole killed the app on Android.
  const bitmap = await decodeSmall(file, MAX_SIDE);
  const k = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bitmap.width * k));
  c.height = Math.max(1, Math.round(bitmap.height * k));
  c.getContext('2d')!.drawImage(bitmap, 0, 0, c.width, c.height);
  bitmap.close();
  try {
    return await new Promise<Blob>((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('no picture'))), 'image/jpeg', 0.82));
  } finally {
    releaseCanvas(c);
  }
}

/** A photo's picture, wherever it's kept. */
export async function photoBlob(p: RidePhoto): Promise<Blob | null> {
  if (p.dataUrl) return (await fetch(p.dataUrl)).blob().catch(() => null);
  return loadPhoto(p.id);
}

/** Addresses for a ride's photos, for <img> (older ones carry their own picture). */
export function usePhotoUrls(photos: RidePhoto[]): Record<string, string> {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const key = photos.map((p) => p.id).join('|');
  useEffect(() => {
    let live = true;
    const made: string[] = [];
    void Promise.all(
      photos.map(async (p) => {
        if (p.dataUrl) return [p.id, p.dataUrl] as const;
        const blob = await loadPhoto(p.id);
        if (!blob || !live) return null;
        const url = URL.createObjectURL(blob);
        made.push(url);
        return [p.id, url] as const;
      }),
    ).then((pairs) => {
      if (live) setUrls(Object.fromEntries(pairs.filter((x): x is readonly [string, string] => !!x)));
    });
    return () => {
      live = false;
      made.forEach((u) => URL.revokeObjectURL(u));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return urls;
}

/** The photos with a moment on the ride, in order (older ones placed by when they were added have none). */
export const placedPhotos = (ride: Pick<RideSession, 'photos'>) => (ride.photos ?? []).filter((p) => p.at != null).sort((a, b) => a.at! - b.at!);

// ---- In a backup -----------------------------------------------------------------------------------------

const dataUrl = (b: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(b);
  });

export type BackupPhoto = [id: string, rideId: string, dataUrl: string];
/** Past this they're left out of a backup file, which a phone has to hold whole to save or read. */
const BACKUP_BYTES = 60 * 1024 * 1024;

export async function photosForBackup(): Promise<BackupPhoto[] | null> {
  const list = await listPhotos();
  if (!list.length || list.reduce((n, p) => n + p.size, 0) > BACKUP_BYTES) return null;
  const out: BackupPhoto[] = [];
  for (const p of list) {
    const blob = await loadPhoto(p.id);
    if (blob) out.push([p.id, p.rideId, await dataUrl(blob)]);
  }
  return out;
}

export async function restorePhotos(photos: unknown): Promise<void> {
  if (!Array.isArray(photos)) return;
  for (const p of photos) {
    if (!Array.isArray(p) || typeof p[0] !== 'string' || typeof p[1] !== 'string' || typeof p[2] !== 'string' || !p[2].startsWith('data:image/jpeg;base64,')) continue;
    try {
      await savePhoto(p[0], p[1], await (await fetch(p[2])).blob());
    } catch {
      return; // no room: the rides themselves are back
    }
  }
}
