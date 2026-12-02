/**
 * A box of the rider's own photos in an IndexedDB database of its own, for
 * things whose details carry only the ids (the Binder's documents, the
 * Manuals' pinned steps). Never in a backup; Burn sweeps the database (its
 * name is in `burnLocal.ts`); counted on the Storage page.
 */
import { useEffect, useState } from 'react';
import { shrinkPhoto } from '@/features/ride/lib/ridePhotoStore';

const STORE = 'photos';

export interface PhotoBox {
  add(file: Blob): Promise<string>;
  load(id: string): Promise<Blob | null>;
  remove(ids: string[]): Promise<void>;
  size(): Promise<number>;
  useUrls(ids: string[]): Record<string, string>;
}

export function photoBox(dbName: string, prefix: string): PhotoBox {
  let db: Promise<IDBDatabase> | null = null;
  const open = (): Promise<IDBDatabase> => {
    db ??= new Promise((resolve, reject) => {
      const req = indexedDB.open(dbName, 1);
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
  };
  const done = (tx: IDBTransaction) =>
    new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });

  const add = async (file: Blob) => {
    const blob = await shrinkPhoto(file);
    const id = `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const tx = (await open()).transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put({ id, blob });
    await done(tx);
    return id;
  };

  const load = async (id: string): Promise<Blob | null> => {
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
  };

  const remove = async (ids: string[]) => {
    if (!ids.length) return;
    try {
      const tx = (await open()).transaction(STORE, 'readwrite');
      ids.forEach((id) => tx.objectStore(STORE).delete(id));
      await done(tx);
    } catch {
      /* Burn sweeps the database */
    }
  };

  const size = async () => {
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
  };

  function useUrls(ids: string[]): Record<string, string> {
    const [urls, setUrls] = useState<Record<string, string>>({});
    const key = ids.join('|');
    useEffect(() => {
      let live = true;
      const made: string[] = [];
      void Promise.all(
        ids.map(async (id) => {
          const blob = await load(id);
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

  return { add, load, remove, size, useUrls };
}
