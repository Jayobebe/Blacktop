import { useSyncExternalStore } from 'react';
import { useDemoMode } from '@/lib/demoMode';
import { demoTrackData } from '@/lib/demoTrack';
import type { TelemetrySample, TrackDef, TrackSession } from '../types';
import { metres } from './geometry';
import { packTelemetry, unpackTelemetry } from './telemetryCodec';

/** Saved tracks and finished sessions, on this device. */
const TRACKS_KEY = 'bt.tracks.v1';
const SESSIONS_KEY = 'bt.track_sessions.v1';
/** Keep session telemetry bounded (≈ 1 h at 5 Hz). */
const MAX_SAMPLES = 18_000;
const MAX_SESSIONS = 40;

interface Store {
  tracks: TrackDef[];
  sessions: TrackSession[];
}

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

/** A session as stored: its telemetry packed (older saves have it as it is). */
type StoredSession = Omit<TrackSession, 'samples'> & { samples?: TelemetrySample[]; packed?: string };

export function packSession(s: TrackSession): StoredSession {
  const packed = packTelemetry(s.samples);
  if (packed == null) return s;
  const { samples: _samples, ...rest } = s;
  return { ...rest, packed };
}

export function unpackSession(s: StoredSession): TrackSession {
  const { packed, ...rest } = s;
  let samples = s.samples ?? [];
  if (packed) {
    try {
      samples = unpackTelemetry(packed);
    } catch {
      /* cut short: the laps still count */
    }
  }
  return { ...rest, samples };
}

const persistSessions = (sessions: TrackSession[]) => persist(SESSIONS_KEY, sessions.map(packSession));

let store: Store = { tracks: read(TRACKS_KEY, []), sessions: read<StoredSession[]>(SESSIONS_KEY, []).map(unpackSession) };
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function persist(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (e) {
    console.warn('[Track] save failed', e);
    return false;
  }
}

let demoStore: Store | null = null;

/** Tracks and sessions; the demo circuit and session in demo mode. */
export function useTrackStore(): Store {
  const demo = useDemoMode().enabled;
  const real = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => store,
    () => store,
  );
  if (!demo) return real;
  if (!demoStore) {
    const { track, session } = demoTrackData();
    demoStore = { tracks: [track], sessions: [session] };
  }
  return demoStore;
}

export function getTracks() {
  return store.tracks;
}

export function saveTrack(track: TrackDef) {
  const prev = store.tracks.find((t) => t.id === track.id);
  const saved = { ...track, starred: track.starred ?? prev?.starred, lastUsedAt: Date.now() };
  const tracks = [saved, ...store.tracks.filter((t) => t.id !== track.id)];
  store = { ...store, tracks };
  persist(TRACKS_KEY, tracks);
  emit();
}

/** Stamps a track as just used, so it leads the Previous tracks list. */
export function markTrackUsed(id: string) {
  const at = Date.now();
  const tracks = store.tracks.map((t) => (t.id === id ? { ...t, lastUsedAt: at } : t));
  store = { ...store, tracks };
  persist(TRACKS_KEY, tracks);
  emit();
}

export function toggleStar(id: string) {
  const tracks = store.tracks.map((t) => (t.id === id ? { ...t, starred: !t.starred } : t));
  store = { ...store, tracks };
  persist(TRACKS_KEY, tracks);
  emit();
}

/** Lap length in metres, from the outline (null for old tracks without one). */
export function trackLength(t: TrackDef): number | null {
  const o = t.outline;
  if (!o || o.length < 3) return null;
  let d = 0;
  for (let i = 1; i <= o.length; i++) d += metres(o[i - 1], o[i % o.length]);
  return d;
}

export function deleteTrack(id: string) {
  const tracks = store.tracks.filter((t) => t.id !== id);
  store = { ...store, tracks };
  persist(TRACKS_KEY, tracks);
  emit();
}

function thin(samples: TelemetrySample[]): TelemetrySample[] {
  if (samples.length <= MAX_SAMPLES) return samples;
  const step = samples.length / MAX_SAMPLES;
  const out: TelemetrySample[] = [];
  for (let i = 0; i < MAX_SAMPLES; i++) out.push(samples[Math.floor(i * step)]);
  return out;
}

/** Saves a finished session; drops the oldest sessions' telemetry if storage is tight. */
export function saveSession(session: TrackSession): boolean {
  const s = { ...session, samples: thin(session.samples) };
  let sessions = [s, ...store.sessions.filter((x) => x.id !== s.id)].slice(0, MAX_SESSIONS);
  let ok = persistSessions(sessions);
  // Out of space: keep lap times for older sessions, drop their traces.
  for (let i = sessions.length - 1; !ok && i > 0; i--) {
    sessions = sessions.map((x, j) => (j === i ? { ...x, samples: [] } : x));
    ok = persistSessions(sessions);
  }
  store = { ...store, sessions };
  emit();
  return ok;
}

export function deleteSession(id: string) {
  const sessions = store.sessions.filter((x) => x.id !== id);
  store = { ...store, sessions };
  persistSessions(sessions);
  emit();
}

export function clearTrackData() {
  store = { tracks: [], sessions: [] };
  try {
    localStorage.removeItem(TRACKS_KEY);
    localStorage.removeItem(SESSIONS_KEY);
  } catch {
    /* ignore */
  }
  emit();
}
