import type { addProtocol as AddProtocol } from 'maplibre-gl';

// Persists downloaded basemap tile bytes in IndexedDB so a recurring/local
// ride re-fetches them from disk instead of over cellular. Same IndexedDB
// pattern as src/lib/overlayStore.ts (open/keyPath/requestToPromise), scoped
// here since it's specific to the map feature's tile loading.
const DB_NAME = 'blacktop_tile_cache';
const STORE_NAME = 'tiles';
const DB_VERSION = 1;
const CACHED_AT_INDEX = 'cachedAt';
const MAX_CACHE_BYTES = 75 * 1024 * 1024; // ~75MB ceiling on cached basemap tiles
const TILE_PROTOCOL = 'blacktop-tile';

interface CachedTile {
  url: string; // keyPath
  data: ArrayBuffer;
  size: number;
  cachedAt: number;
  // Tiles belonging to a downloaded offline pack. Pinned tiles are exempt from
  // the LRU eviction pass — the rider explicitly asked to keep them.
  pinned?: boolean;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'url' });
        store.createIndex(CACHED_AT_INDEX, 'cachedAt');
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  return dbPromise;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function getCachedTile(url: string): Promise<ArrayBuffer | null> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_NAME, 'readonly');
    const record = await requestToPromise<CachedTile | undefined>(tx.objectStore(STORE_NAME).get(url));
    return record?.data ?? null;
  } catch {
    // The cache is a pure optimization - never let it block a tile load.
    return null;
  }
}

let evicting = false;

// Deletes oldest-cached tiles first until total size is back under budget.
async function evictOverBudget(db: IDBDatabase) {
  if (evicting) return;
  evicting = true;
  try {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    let total = 0;
    await new Promise<void>((resolve, reject) => {
      const cursorReq = store.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (cursor) {
          const rec = cursor.value as CachedTile;
          if (!rec.pinned) total += rec.size;
          cursor.continue();
        } else {
          resolve();
        }
      };
      cursorReq.onerror = () => reject(cursorReq.error);
    });
    if (total <= MAX_CACHE_BYTES) return;

    let overBy = total - MAX_CACHE_BYTES;
    const index = store.index(CACHED_AT_INDEX); // ascending - oldest first
    await new Promise<void>((resolve, reject) => {
      const cursorReq = index.openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (!cursor || overBy <= 0) {
          resolve();
          return;
        }
        const rec = cursor.value as CachedTile;
        if (!rec.pinned) {
          overBy -= rec.size;
          cursor.delete();
        }
        cursor.continue();
      };
      cursorReq.onerror = () => reject(cursorReq.error);
    });
  } catch {
    // Best-effort - a failed eviction pass just means we try again next write.
  } finally {
    evicting = false;
  }
}

async function putCachedTile(url: string, data: ArrayBuffer): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put({ url, data, size: data.byteLength, cachedAt: Date.now() } satisfies CachedTile);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    await evictOverBudget(db);
  } catch {
    // Best-effort cache - the tile was already returned to MapLibre either way.
  }
}

let protocolRegistered = false;

/** Registers the `blacktop-tile://` custom protocol once. Call before constructing the Map. */
/**
 * MapLibre's `addProtocol` is handed in by the map (never imported here):
 * offline packs and Storage import this file, and an import of MapLibre here
 * pulled the whole library into the app's first load.
 */
export function registerTileCacheProtocol(addProtocol: typeof AddProtocol) {
  if (protocolRegistered) return;
  protocolRegistered = true;

  addProtocol(TILE_PROTOCOL, async (params, abortController) => {
    const realUrl = params.url.slice(`${TILE_PROTOCOL}://`.length);

    const cached = await getCachedTile(realUrl);
    if (cached) return { data: cached };

    const response = await fetch(realUrl, { signal: abortController.signal });
    if (!response.ok) throw new Error(`Tile request failed (${response.status}): ${realUrl}`);
    const data = await response.arrayBuffer();
    putCachedTile(realUrl, data); // fire-and-forget - don't delay the tile render on the cache write
    return { data };
  });
}

/** Wraps a real tile URL so MapLibre routes it through the cache-backed protocol above. */
export function toCachedTileUrl(url: string): string {
  return `${TILE_PROTOCOL}://${url}`;
}


// ── Offline pack support ──────────────────────────────────────────────────
// Pinned tiles are written by the offline pack downloader and survive eviction
// until the rider deletes the pack.

/** True if this tile URL is already stored (pack downloads skip re-fetching). */
export async function isTileCached(url: string): Promise<boolean> {
  return (await getCachedTile(url)) !== null;
}

/** Fetches a tile and stores it pinned. Returns bytes written (0 on failure). */
export async function cacheTilePinned(url: string, signal?: AbortSignal): Promise<number> {
  try {
    const db = await openDb();
    const existing = await requestToPromise<CachedTile | undefined>(
      db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(url),
    );
    if (existing?.pinned) return 0;

    const data = existing?.data ?? (await (await fetch(url, { signal })).arrayBuffer());
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put({
      url,
      data,
      size: data.byteLength,
      cachedAt: Date.now(),
      pinned: true,
    } satisfies CachedTile);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    return data.byteLength;
  } catch {
    return 0;
  }
}

/** Removes the given tile URLs from the cache (used when deleting a pack). */
export async function deleteCachedTiles(urls: string[]): Promise<void> {
  if (urls.length === 0) return;
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    urls.forEach((u) => store.delete(u));
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } catch {
    // Best-effort: a failed delete just leaves tiles that eviction can reclaim.
  }
}

// ── Storage manager (pages/Storage) ───────────────────────────────────────

/** Bytes held: the map cache that refills by itself, and tiles pinned by offline packs. */
export async function tileCacheSizes(): Promise<{ cache: number; pinned: number }> {
  const out = { cache: 0, pinned: 0 };
  try {
    const db = await openDb();
    const store = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME);
    await new Promise<void>((resolve, reject) => {
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return resolve();
        const rec = cursor.value as CachedTile;
        if (rec.pinned) out.pinned += rec.size;
        else out.cache += rec.size;
        cursor.continue();
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    // Nothing countable: shown as nothing.
  }
  return out;
}

/** Clears the map cache (never an offline pack's tiles): it refills as the map is used. */
export async function clearTileCache(): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    await new Promise<void>((resolve, reject) => {
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return resolve();
        if (!(cursor.value as CachedTile).pinned) cursor.delete();
        cursor.continue();
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    // Best-effort, like the cache itself.
  }
}
