/**
 * The Binder's photos, in their own database (`blacktop_binder`): a document's
 * details carry only the ids. Never in a backup (they're the documents
 * themselves) and swept by Burn; listed on the Storage page.
 */
import { useEffect, useState } from 'react';
import { shrinkPhoto } from '@/features/ride/lib/ridePhotoStore';

const DB = 'blacktop_binder';
const STORE = 'photos';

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

const done = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });

/** A picked picture, shrunk and kept; its id. */
export async function addDocPhoto(file: Blob): Promise<string> {
  const blob = await shrinkPhoto(file);
  const id = `bp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const tx = (await open()).transaction(STORE, 'readwrite');
  tx.objectStore(STORE).put({ id, blob });
  await done(tx);
  return id;
}

export async function loadDocPhoto(id: string): Promise<Blob | null> {
  try {
    const tx = (await open()).transaction(STORE);
    const req = tx.objectStore(STORE).get(id);
    return await new Promise((resolve) => {
      req.onsuccess = () => resolve((req.result as { blob?: Blob } | undefined)?.blob ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function deleteDocPhotos(ids: string[]): Promise<void> {
  if (!ids.length) return;
  try {
    const tx = (await open()).transaction(STORE, 'readwrite');
    ids.forEach((id) => tx.objectStore(STORE).delete(id));
    await done(tx);
  } catch {
    /* Burn sweeps the database */
  }
}

/** How much the Binder's photos take (the Storage page). */
export async function docPhotosSize(): Promise<number> {
  try {
    const tx = (await open()).transaction(STORE);
    const req = tx.objectStore(STORE).getAll();
    const rows = await new Promise<Array<{ blob: Blob }>>((resolve) => {
      req.onsuccess = () => resolve(req.result as Array<{ blob: Blob }>);
      req.onerror = () => resolve([]);
    });
    return rows.reduce((n, r) => n + (r.blob?.size ?? 0), 0);
  } catch {
    return 0;
  }
}

/** Addresses for photos, for <img>. */
export function useDocPhotoUrls(ids: string[]): Record<string, string> {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const key = ids.join('|');
  useEffect(() => {
    let live = true;
    const made: string[] = [];
    void Promise.all(
      ids.map(async (id) => {
        const blob = await loadDocPhoto(id);
        if (!blob || !live) return null;
        const url = URL.createObjectURL(blob);
        made.push(url);
        return [id, url] as const;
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
