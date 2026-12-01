/**
 * What a reminder says, kept on the phone. With the app closed only a push can
 * wake a phone, so the server has to know when one is due, and that's all it's
 * told: an id that means nothing and a time. The push worker (public/push-sw.js)
 * looks the words up here by that id as the push lands, so the vehicle, the plan
 * or the date never leave the phone. (In the Android and iOS apps the phone's own
 * system shows a push, which can't look anything up: there it says only that
 * there's a reminder.) The `blacktop-reminders` database; Burn deletes it.
 */
const DB = 'blacktop-reminders';
const STORE = 'texts';
const SALT_KEY = 'bt.push.salt';

export interface ReminderText {
  /** The push's tag, `reminder-<id>`. */
  tag: string;
  kind: string;
  title: string;
  body: string;
  url: string;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'tag' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** One kind's reminders, in place of what was there for it. */
export async function keepReminderTexts(kind: string, texts: ReminderText[]): Promise<void> {
  const db = await open();
  try {
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const all = store.getAll();
    all.onsuccess = () => {
      for (const t of all.result as ReminderText[]) if (t.kind === kind) store.delete(t.tag);
      for (const t of texts) store.put(t);
    };
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** This phone's own salt, so an id can't be worked back to what it stands for. */
function salt(): string {
  let s = localStorage.getItem(SALT_KEY);
  if (!s) {
    s = crypto.randomUUID();
    localStorage.setItem(SALT_KEY, s);
  }
  return s;
}

/** The same reminder gets the same id each time, and the id says nothing about it. */
export async function reminderId(key: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt()}|${key}`));
  return Array.from(new Uint8Array(bytes).slice(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
}
