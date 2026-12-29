/**
 * The Track Day session being timed, put by every ten seconds and at each lap.
 * It only ever lived in memory until it was ended, so a phone that ran flat or
 * an app the system closed took every lap of the session with it. One left
 * behind is saved as a finished session the next time Track Day opens.
 */
import type { TrackSession } from '../types';
import { packSession, saveSession, unpackSession } from './trackStore';

const KEY = 'blacktop_track_live';

export function saveLiveSession(session: TrackSession) {
  try {
    localStorage.setItem(KEY, JSON.stringify(packSession(session)));
  } catch {
    /* no room: the session is still in memory */
  }
}

export function clearLiveSession() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable */
  }
}

/** Saves a session that never got to end. Null when there's none (or nothing in it worth keeping). */
export function recoverLiveSession(): TrackSession | null {
  let session: TrackSession | null = null;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) session = unpackSession(JSON.parse(raw));
  } catch {
    /* unreadable */
  }
  if (session && Array.isArray(session.laps) && session.laps.length > 0) {
    // Only let go of once it's safely with the others.
    if (!saveSession(session)) return null;
    clearLiveSession();
    return session;
  }
  clearLiveSession();
  return null;
}
