/**
 * Android can drop the app while the phone's camera or photo picker is open
 * (it needs the memory), and the app then starts again at Home: the Binder,
 * which stays open in memory only, came back shut, its document half-added
 * (the back of a licence, 2026-12-03). A picker opened from inside something
 * locked notes where it was, for three minutes: if the app starts again in
 * that time it goes back there, and `pickerReturned(kind)` says so once, so
 * that screen can open again without asking. Cleared as soon as the picker
 * answers or the screen is shut by hand. Imports nothing.
 */
const KEY = 'blacktop_picker_return';
const WINDOW_MS = 3 * 60_000;

interface Mark {
  kind: string;
  path: string;
  until: number;
}

let returned: Mark | null = null;

export function notePicker(kind: string, path = location.pathname + location.search) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ kind, path, until: Date.now() + WINDOW_MS } satisfies Mark));
  } catch {
    /* nothing kept */
  }
}

export function clearPicker() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing kept */
  }
}

/** At start, before the router: back to where the picker was opened, when it's a restart within the window. */
export function restorePickerReturn() {
  try {
    const m = JSON.parse(localStorage.getItem(KEY) || 'null') as Mark | null;
    localStorage.removeItem(KEY);
    if (!m || typeof m.path !== 'string' || !m.path.startsWith('/') || !(m.until > Date.now())) return;
    returned = m;
    if (location.pathname + location.search !== m.path) history.replaceState(history.state, '', m.path);
  } catch {
    /* start as usual */
  }
}

/** True once, for the screen of that kind, when the app came back from a picker it had opened. */
export function pickerReturned(kind: string): boolean {
  if (!returned || returned.kind !== kind) return false;
  returned = null;
  return true;
}
