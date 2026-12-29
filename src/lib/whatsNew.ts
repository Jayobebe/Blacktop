/**
 * What's new: a short card on Home after an update, the same lines kept in
 * Blacktop Console's notifications, and every release listed on `/whats-new`
 * (Settings, under Burn). Until that list has been opened since the newest
 * release, Home's Settings button glows, and so does What's new in Settings.
 *
 * Releases are written by hand in lib/releases.ts, newest first, each with its version (the
 * next one up), a few short lines each. The list goes back to Blacktop's first
 * ride (December 2025), worked out from the project's history; nothing about
 * payments goes in (the store build carries none). Lines
 * (every line is translated, so keep them short). A release with nothing worth
 * telling riders gets no entry. A rider who set up after the newest release
 * sees neither the card nor the glow (they get the tour).
 *
 * Kept on the phone (`blacktop_whats_new`, left out of backups): the newest
 * release whose card was shown, and the newest whose list was opened.
 */
import { useSyncExternalStore } from 'react';

/** The newest release in lib/releases.ts: moved on with every entry there. */
export const LATEST_RELEASE = '2026-12-29c';


const KEY = 'blacktop_whats_new';
interface Kept {
  /** Newest release whose card has been shown. */
  seen?: string;
  /** Newest release whose list has been opened. */
  opened?: string;
}

function read(): Kept {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    return v && typeof v === 'object' ? (v as Kept) : {};
  } catch {
    return {};
  }
}
let kept: Kept = typeof window !== 'undefined' ? read() : {};
const listeners = new Set<() => void>();
function write(next: Kept) {
  kept = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* this launch only */
  }
  listeners.forEach((l) => l());
}

const latestRelease = () => LATEST_RELEASE;

/** A rider who set up after the newest release has nothing to catch up on. */
export function settleForNewRider(createdAt: string | undefined) {
  const latest = latestRelease();
  if (!latest || kept.seen || kept.opened || !createdAt) return;
  if (createdAt.slice(0, 10) >= latest.slice(0, 10)) write({ seen: latest, opened: latest });
}
export function markWhatsNewSeen() {
  const latest = latestRelease();
  if (kept.seen !== latest) write({ ...kept, seen: latest });
}
export function markWhatsNewOpened() {
  const latest = latestRelease();
  if (kept.seen !== latest || kept.opened !== latest) write({ seen: latest, opened: latest });
}

export function useWhatsNew(): { card: boolean; unread: boolean } {
  const k = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => kept,
    () => kept,
  );
  const latest = latestRelease();
  return { card: !!latest && k.seen !== latest, unread: !!latest && k.opened !== latest };
}

/** "21 October 2026" from a release id. */
export function releaseDate(id: string): string {
  const d = new Date(`${id.slice(0, 10)}T12:00:00`);
  return d.toLocaleDateString(document.documentElement.lang || undefined, { day: 'numeric', month: 'long', year: 'numeric' });
}

/** "December 2025" from a release id. */
export function releaseMonth(id: string): string {
  const d = new Date(`${id.slice(0, 10)}T12:00:00`);
  return d.toLocaleDateString(document.documentElement.lang || undefined, { month: 'long', year: 'numeric' });
}
