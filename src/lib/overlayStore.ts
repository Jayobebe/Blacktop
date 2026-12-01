const DB_NAME = 'blacktop_overlays';
const STORE_NAME = 'overlays';
const PIECES = 'pieces';
const DB_VERSION = 2;

type OverlayRecord = {
  rideId: string;
  blob: Blob;
  createdAt: number;
  mimeType: string;
  size: number;
};

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'rideId' });
      }
      if (!db.objectStoreNames.contains(PIECES)) db.createObjectStore(PIECES, { keyPath: ['session', 'part', 'seq'] });
    };

    request.onsuccess = () => {
      // A newer version opening in another tab (or Burn) mustn't wait on this one.
      request.result.onversionchange = () => {
        request.result.close();
        dbPromise = null;
      };
      resolve(request.result);
    };
    request.onerror = () => {
      dbPromise = null;
      reject(request.error);
    };
  });

  return dbPromise;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

const finished = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });

// ── While it's being recorded ────────────────────────────────────────────────
// A recording goes to the phone's storage a few seconds at a time, never kept in
// memory (a long drive's video was gigabytes there by the end, and the page went
// white), in parts of a quarter of an hour, each a video of its own.

interface Piece {
  session: string;
  part: number;
  seq: number;
  blob: Blob;
}

/** A recording stopped and waiting for its ride: `finishOverlay` gives it to the ride. */
export interface OverlayRecording {
  session: string;
  parts: number[];
  mimeType: string;
}

export async function addOverlayPiece(session: string, part: number, seq: number, blob: Blob): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(PIECES, 'readwrite');
  tx.objectStore(PIECES).put({ session, part, seq, blob } satisfies Piece);
  await finished(tx);
}

const partKey = (rideId: string, n: number) => (n === 0 ? rideId : `${rideId}#${n}`);
/** Every part of a ride's video: its own id, then `#1` and up. */
const isRides = (key: string, rideId: string) => key === rideId || key.startsWith(`${rideId}#`);

/** The recording's parts become the ride's videos, in order; how many there are. */
export async function finishOverlay(rec: OverlayRecording, rideId: string): Promise<number> {
  const db = await openDb();
  let n = 0;
  for (const part of rec.parts) {
    const range = IDBKeyRange.bound([rec.session, part, 0], [rec.session, part, Infinity]);
    const pieces = await requestToPromise<Piece[]>(db.transaction(PIECES, 'readonly').objectStore(PIECES).getAll(range));
    if (!pieces.length) continue;
    const blob = new Blob(pieces.map((p) => p.blob), { type: rec.mimeType });
    const tx = db.transaction([STORE_NAME, PIECES], 'readwrite');
    tx.objectStore(STORE_NAME).put({ rideId: partKey(rideId, n), blob, createdAt: Date.now(), mimeType: rec.mimeType, size: blob.size } satisfies OverlayRecord);
    tx.objectStore(PIECES).delete(range);
    await finished(tx);
    n++;
  }
  return n;
}

/** Pieces nothing will ever claim (a ride too short to save, the app closed mid-recording): cleared at launch, with no ride going. */
export async function dropOverlayPieces(): Promise<void> {
  try {
    const db = await openDb();
    const tx = db.transaction(PIECES, 'readwrite');
    tx.objectStore(PIECES).clear();
    await finished(tx);
  } catch {
    /* nothing there */
  }
}

/** The ride's overlay video: its parts in order (one, unless the ride ran past a quarter of an hour). */
export async function getRideOverlayParts(rideId: string): Promise<Blob[]> {
  const db = await openDb();
  const store = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME);
  const keys = (await requestToPromise<IDBValidKey[]>(store.getAllKeys())).filter((k): k is string => typeof k === 'string' && isRides(k, rideId));
  const at = (k: string) => (k === rideId ? 0 : Number(k.slice(rideId.length + 1)));
  const out: Blob[] = [];
  for (const k of keys.sort((a, b) => at(a) - at(b))) {
    const r = await requestToPromise<OverlayRecord | undefined>(db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(k));
    if (r?.blob) out.push(r.blob);
  }
  return out;
}

export async function deleteRideOverlayBlob(rideId: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  const store = tx.objectStore(STORE_NAME);
  store.delete(rideId);
  store.delete(IDBKeyRange.bound(`${rideId}#`, `${rideId}#\uffff`));
  await finished(tx);
}

/** Every stored overlay video, without reading the videos themselves (the Storage page). */
export async function listRideOverlays(): Promise<Array<{ rideId: string; size: number; createdAt: number }>> {
  try {
    const db = await openDb();
    const store = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME);
    const all = await requestToPromise<OverlayRecord[]>(store.getAll());
    const rides = new Map<string, { rideId: string; size: number; createdAt: number }>();
    for (const r of all) {
      const rideId = r.rideId.split('#')[0];
      const size = r.size || r.blob?.size || 0;
      const had = rides.get(rideId);
      if (had) had.size += size;
      else rides.set(rideId, { rideId, size, createdAt: r.createdAt });
    }
    return [...rides.values()];
  } catch {
    return [];
  }
}
