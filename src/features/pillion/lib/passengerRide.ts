/**
 * A passenger's own copy of the ride they're on the back of (or in the car for).
 *
 * The rider's phone does all the measuring; the passenger's only listens. While
 * someone is riding with it, the rider's phone sends the ride so far every 20 s
 * on the convoy's reactions channel: its figures, the vehicle's name and the
 * fixes since the last time, packed (about 200 bytes), and its picture once, made small. A passenger who missed
 * some (a phone asleep in a pocket) asks for them from where theirs stop. When
 * the ride ends the passenger's phone saves what it has as a passenger ride:
 * theirs in History, on yellow paper with the vehicle they rode in, and never
 * counted in their own distance, vehicles, badges or boards.
 *
 * Who may have it: the rider's own QR carries a one-time word, so a passenger who
 * scanned it off the rider's phone is let in by itself; anyone else who says they
 * ride with someone has to be let in by that rider. With the rider's peaks
 * private, no speeds, lean or top speed are sent at all. Nothing is stored on the
 * server.
 */
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import type { ActiveRideState, GpsPoint, RideSession } from '@/types/blacktop';
import { packPoints, unpackPoints } from '@/features/ride/lib/trackCodec';
import { readRides, writeRidesMakingRoom } from '@/features/ride/lib/rideStore';
import { getRideSnapshot } from '@/features/ride/hooks/useActiveRide';
import { keepPeakTelemetry } from '@/features/ride/lib/telemetryPrivacy';
import { isDemoModeActive } from '@/lib/demoMode';
import { tr } from '@/lib/i18n';
import { shareOrigin } from '@/lib/platform';
import { getGuest, guestReceiptOf, setGuestReceipt } from '@/features/guest/lib/guest';
import { onConvoyMessage, sendConvoyMessage } from './reactions';
import { cleanMarks, MAX_MARKS, type CornerMark } from '@/features/map/lib/cornerNotes';
import { navShare, onNavShare } from '@/features/map/lib/navShare';

// ── The QR ───────────────────────────────────────────────────────────────────

/** This launch's word: in the QR, and in what a passenger who scanned it says. */
const word = (() => {
  const b = new Uint8Array(9);
  crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_');
})();

/**
 * A convoy QR: a link to join (`/join?code=ABC123&r=<account>.<word>`), so a phone's own camera
 * opens it (the app where it's installed, a guest ride for someone new: features/guest), and the
 * in-app scanners read it too. `r` says whose phone it was on, for a passenger. Until 2026-12-20
 * it was `ABC123.<account>.<word>`, which only the app could read; that's still read.
 */
export const convoyQr = (code: string, userId: string | null | undefined) =>
  `${shareOrigin()}/join?code=${encodeURIComponent(code)}${userId ? `&r=${encodeURIComponent(`${userId}.${word}`)}` : ''}`;

export interface ScannedRider {
  userId: string;
  word: string;
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function readConvoyQr(text: string): { code: string; rider: ScannedRider | null } | null {
  let raw = text.trim();
  if (/^https?:\/\//i.test(raw)) {
    try {
      const url = new URL(raw);
      if (!/^\/join(-convoy)?\/?$/.test(url.pathname)) return null;
      raw = [url.searchParams.get('code') ?? '', url.searchParams.get('r') ?? ''].filter(Boolean).join('.');
    } catch {
      return null;
    }
  }
  const [head, id, w] = raw.split('.');
  const code = head.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  if (code.length !== 6) return null;
  return { code, rider: id && UUID.test(id) && /^[\w-]{6,24}$/.test(w ?? '') ? { userId: id.toLowerCase(), word: w } : null };
}

// ── The passenger's side ─────────────────────────────────────────────────────

const KEY = 'blacktop_passenger_ride';
/** A rider who hasn't answered is asked again this often. */
const ASK_MS = 15_000;
const SEND_MS = 20_000;
/** At most this many fixes in a message (about 25 KB). */
const CHUNK = 2500;
const MIN_SEC = 60;
const MIN_MI = 0.09;

interface Copy {
  /** Who's being ridden with, and the word off their QR. */
  rider: { userId: string; name: string; word?: string } | null;
  startedAt: string | null;
  vehicle: string | null;
  /** The vehicle's picture, small. */
  photo: string | null;
  distance: number;
  duration: number;
  averageSpeed: number;
  /** null: the rider keeps peaks private. */
  maxSpeed: number | null;
  /** Fixes so far, packed, and how many. */
  points: string;
  count: number;
  /** When the rider's phone was last heard. */
  heardAt: number;
}
const EMPTY: Copy = { rider: null, startedAt: null, vehicle: null, photo: null, distance: 0, duration: 0, averageSpeed: 0, maxSpeed: null, points: '', count: 0, heardAt: 0 };

let copy: Copy = (() => {
  try {
    return { ...EMPTY, ...(JSON.parse(localStorage.getItem(KEY) || '{}') as Partial<Copy>) };
  } catch {
    return EMPTY;
  }
})();
/** The fixes themselves, while the app is open. */
let fixes: GpsPoint[] | null = null;
const listeners = new Set<() => void>();
function setCopy(next: Copy) {
  copy = next;
  try {
    if (next.rider) localStorage.setItem(KEY, JSON.stringify(next));
    else localStorage.removeItem(KEY);
  } catch {
    /* kept while the app is open */
  }
  listeners.forEach((l) => l());
}
export const usePassengerRide = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => copy,
    () => copy,
  );

/** Who this passenger is riding with; anyone else's ride so far is let go. */
export function rideWith(rider: { userId: string; name: string; word?: string } | null) {
  if (rider && copy.rider?.userId === rider.userId) {
    setCopy({ ...copy, rider: { ...copy.rider, ...rider, word: rider.word ?? copy.rider.word } });
    return;
  }
  fixes = null;
  setCopy({ ...EMPTY, rider });
}

interface Update {
  from: string;
  to: string[];
  vehicle: string | null;
  startedAt: string;
  distance: number;
  duration: number;
  averageSpeed: number;
  maxSpeed: number | null;
  /** Where these fixes go in the ride, and the fixes. */
  at: number;
  points: string;
}
/** A picture made by `smallPicture`, and nothing else: what's put in an <img>. */
const MAX_PHOTO = 90_000;
const isPhoto = (v: unknown): v is string => typeof v === 'string' && v.length < MAX_PHOTO && /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(v);

/** A vehicle's picture small enough to send (a receipt's is about this size), its see-through parts kept. */
async function smallPicture(src: string): Promise<string | null> {
  try {
    const img = new Image();
    img.src = src;
    await img.decode();
    // Its see-through margin off first, so the vehicle fills what's sent (found on a 100-pixel copy).
    const W = img.naturalWidth;
    const H = img.naturalHeight;
    const look = document.createElement('canvas');
    look.width = look.height = 100;
    const g = look.getContext('2d', { willReadFrequently: true });
    g?.drawImage(img, 0, 0, 100, 100);
    const alpha = g?.getImageData(0, 0, 100, 100).data;
    let [x0, y0, x1, y1] = [100, 100, -1, -1];
    for (let i = 0; alpha && i < 10_000; i++) {
      if (alpha[i * 4 + 3] < 24) continue;
      x0 = Math.min(x0, i % 100);
      x1 = Math.max(x1, i % 100);
      y0 = Math.min(y0, Math.floor(i / 100));
      y1 = Math.max(y1, Math.floor(i / 100));
    }
    if (x1 < 0) return null;
    const [sx, sy, sw, sh] = [(x0 / 100) * W, (y0 / 100) * H, ((x1 - x0 + 1) / 100) * W, ((y1 - y0 + 1) / 100) * H];
    for (const side of [280, 180, 120]) {
      const k = Math.min(1, side / Math.max(sw, sh));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(sw * k));
      c.height = Math.max(1, Math.round(sh * k));
      c.getContext('2d')?.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
      // (A phone that can't make WebP makes a PNG instead.)
      const out = c.toDataURL('image/webp', 0.8);
      if (isPhoto(out)) return out;
    }
  } catch {
    /* no picture then */
  }
  return null;
}

// What the rider's phone remembers of the corners ahead: on the cards, and nowhere after (never saved).
let marks: CornerMark[] = [];
const markListeners = new Set<() => void>();
function setMarks(next: CornerMark[]) {
  marks = next;
  markListeners.forEach((l) => l());
}
export const useRiderMarks = () =>
  useSyncExternalStore(
    (l) => {
      markListeners.add(l);
      return () => markListeners.delete(l);
    },
    () => marks,
  );

const num = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= max ? v : 0);

/** The passenger screen: asks the rider's phone for the ride and keeps it as it comes. */
export function usePassengerCopy(convoyId: string | null, me: { id: string | null; name: string }) {
  const rider = usePassengerRide().rider;
  const meRef = useRef(me);
  meRef.current = me;
  useEffect(() => {
    if (!convoyId || !me.id || !rider || isDemoModeActive()) return;
    const ask = () =>
      sendConvoyMessage('passenger-ask', { from: meRef.current.id, name: meRef.current.name.slice(0, 30), to: rider.userId, word: rider.word ?? null, have: copy.count, startedAt: copy.startedAt, photo: !!copy.photo });
    const off = onConvoyMessage('passenger-ride', (payload) => {
      const u = payload as Partial<Update>;
      if (u.from !== rider.userId || !Array.isArray(u.to) || !u.to.includes(meRef.current.id!) || typeof u.startedAt !== 'string' || u.startedAt.length > 40) return;
      let next = copy;
      // Another ride begun since: the one before is left behind.
      if (next.startedAt !== u.startedAt) {
        fixes = [];
        next = { ...EMPTY, rider: copy.rider, photo: copy.photo };
      }
      try {
        fixes ??= next.points ? unpackPoints(next.points) : [];
        if (typeof u.points === 'string' && u.points.length < 120_000 && typeof u.at === 'number') {
          if (u.at > fixes.length) void ask(); // some were missed
          else {
            const got = unpackPoints(u.points);
            fixes = [...fixes.slice(0, u.at), ...got];
          }
        }
      } catch {
        /* a message cut short: the next one brings it */
      }
      const points = packPoints(fixes ?? []) ?? next.points;
      setCopy({
        ...next,
        startedAt: u.startedAt,
        vehicle: typeof u.vehicle === 'string' ? u.vehicle.slice(0, 40) : null,
        distance: Math.max(next.distance, num(u.distance, 5000)),
        duration: Math.max(next.duration, num(u.duration, 5e5)),
        averageSpeed: num(u.averageSpeed, 250),
        maxSpeed: u.maxSpeed == null ? null : num(u.maxSpeed, 250),
        points,
        count: fixes?.length ?? next.count,
        heardAt: Date.now(),
      });
    });
    const offPhoto = onConvoyMessage('passenger-photo', (payload) => {
      const p = payload as { from?: string; to?: string; photo?: unknown };
      if (p.from === rider.userId && p.to === meRef.current.id && isPhoto(p.photo)) setCopy({ ...copy, photo: p.photo });
    });
    const offMarks = onConvoyMessage('passenger-corners', (payload) => {
      const p = payload as { from?: string; to?: unknown; marks?: unknown };
      if (p.from === rider.userId && Array.isArray(p.to) && p.to.includes(meRef.current.id)) setMarks(cleanMarks(p.marks));
    });
    const timer = window.setInterval(() => {
      if (Date.now() - copy.heardAt > ASK_MS * 2) void ask();
    }, ASK_MS);
    // Once the channel has had a moment to open.
    const first = window.setTimeout(() => void ask(), 2500);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void ask();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      off();
      offPhoto();
      offMarks();
      setMarks([]);
      window.clearInterval(timer);
      window.clearTimeout(first);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [convoyId, me.id, rider]);
}

/** The ride's over for this passenger: saved if there's enough of it (its id), and the copy let go. */
export function savePassengerRide(): RideSession | null {
  const c = copy;
  const pts = fixes ?? (c.points ? safeUnpack(c.points) : []);
  fixes = null;
  setCopy(EMPTY);
  if (!c.rider || !c.startedAt || isDemoModeActive()) return null;
  if (c.duration < MIN_SEC || c.distance < MIN_MI) return null;
  const ride: RideSession = {
    id: crypto.randomUUID(),
    startedAt: c.startedAt,
    endedAt: new Date(Math.min(Date.now(), Date.parse(c.startedAt) + Math.max(c.duration * 1000, (c.heardAt || Date.now()) - Date.parse(c.startedAt)))).toISOString(),
    isConvoyRide: true,
    distance: c.distance,
    duration: c.duration,
    averageSpeed: c.averageSpeed,
    maxSpeed: c.maxSpeed ?? 0,
    maxLeanLeft: 0,
    maxLeanRight: 0,
    gpsPoints: pts,
    starred: true, // as convoy rides are
    passenger: { rider: c.rider.name, vehicle: c.vehicle, peaks: c.maxSpeed != null, photo: c.photo },
  };
  // A guest keeps nothing: the receipt is shown at the end and the ride goes.
  if (getGuest()) {
    setGuestReceipt(guestReceiptOf(ride));
    return null;
  }
  return writeRidesMakingRoom([ride, ...readRides()], ride.id) ? ride : null;
}
function safeUnpack(text: string): GpsPoint[] {
  try {
    return unpackPoints(text);
  } catch {
    return [];
  }
}

// ── The rider's side ─────────────────────────────────────────────────────────

/** Passengers this rider's phone is sending the ride to, by account. */
const carrying = new Map<string, string>();
const refused = new Set<string>();
/** Fixes already sent to everyone; a passenger behind that is caught up separately. */
let sentTo = 0;
let sentRide: string | null = null;

/** Without peaks: the line and its times, nothing that says how fast. */
const hushed = (p: GpsPoint): GpsPoint => ({ lat: p.lat, lng: p.lng, speed: 0, timestamp: p.timestamp });

function message(ride: ActiveRideState, me: string, vehicle: string | null, to: string[], at: number): { body: Update; next: number } | null {
  if (!ride.startedAt) return null;
  const peaks = keepPeakTelemetry(false);
  const slice = ride.gpsPoints.slice(at, at + CHUNK);
  const points = packPoints(peaks ? slice : slice.map(hushed));
  if (points == null) return null;
  return {
    next: at + slice.length,
    body: {
      from: me,
      to,
      vehicle,
      startedAt: ride.startedAt,
      distance: Math.round(ride.distance * 100) / 100,
      duration: ride.duration,
      averageSpeed: ride.duration > 0 ? Math.round((ride.distance / (ride.duration / 3600)) * 10) / 10 : 0,
      maxSpeed: peaks ? ride.maxSpeed : null,
      at,
      points,
    },
  };
}

function sendSoFar(me: string, vehicle: string | null): Promise<boolean> | null {
  const ride = getRideSnapshot();
  if (!ride.isActive || !carrying.size) return null;
  if (sentRide !== ride.startedAt) {
    sentRide = ride.startedAt;
    sentTo = 0;
  }
  const m = message(ride, me, vehicle, [...carrying.keys()], sentTo);
  if (!m) return null;
  sentTo = m.next;
  return sendConvoyMessage('passenger-ride', m.body);
}

/** The ride screen: answers passengers who ask, and sends them the ride as it goes. */
export function useCarryPassengers(convoyId: string | null, me: string | null, vehicle: string | null, photo: string | null, memberIds: string[]) {
  const ref = useRef({ vehicle, photo, memberIds });
  ref.current = { vehicle, photo, memberIds };
  useEffect(() => {
    if (!convoyId || !me || isDemoModeActive()) return;
    const catchUp = (id: string, have: number) => {
      const ride = getRideSnapshot();
      let at = Math.max(0, Math.min(have, ride.gpsPoints.length));
      // What they're missing, a piece at a time (a four-hour ride is six).
      for (let k = 0; k < 12; k++) {
        const m = message(ride, me, ref.current.vehicle, [id], at);
        if (!m) return;
        void sendConvoyMessage('passenger-ride', m.body);
        if (m.next === at || m.next >= ride.gpsPoints.length) return;
        at = m.next;
      }
    };
    const sendPhoto = async (id: string) => {
      const src = ref.current.photo;
      const small = src ? await smallPicture(src) : null;
      if (small) void sendConvoyMessage('passenger-photo', { from: me, to: id, photo: small });
    };
    // Rough or smooth says something of the riding, so it stays here with peaks private.
    const sendMarks = (to: string[]) => {
      const m = keepPeakTelemetry(false) ? navShare().marks : [];
      if (to.length) void sendConvoyMessage('passenger-corners', { from: me, to, marks: m.slice(0, MAX_MARKS) });
    };
    let sentMarks = navShare().marks;
    const offMarks = onNavShare(() => {
      if (navShare().marks === sentMarks) return;
      sentMarks = navShare().marks;
      sendMarks([...carrying.keys()]);
    });
    const off = onConvoyMessage('passenger-ask', (payload) => {
      const p = payload as { from?: string; name?: string; to?: string; word?: string | null; have?: number; startedAt?: string | null; photo?: boolean };
      if (p.to !== me || typeof p.from !== 'string' || p.from === me || !ref.current.memberIds.includes(p.from)) return;
      const ride = getRideSnapshot();
      if (!ride.isActive) return;
      const have = p.startedAt === ride.startedAt && typeof p.have === 'number' ? p.have : 0;
      const name = String(p.name || tr("Rider")).slice(0, 30);
      const id = p.from;
      const letIn = () => {
        carrying.set(id, name);
        catchUp(id, have);
        sendMarks([id]);
        if (!p.photo) void sendPhoto(id);
      };
      if (carrying.has(id)) {
        catchUp(id, have);
        sendMarks([id]);
        // Asked again without it: it was lost on the way.
        if (!p.photo) void sendPhoto(id);
        return;
      }
      if (p.word === word) {
        toast.success(tr("{0} is riding with you", [name]), { description: tr("They get a copy of this ride when it ends.") });
        return letIn();
      }
      if (refused.has(id)) return;
      refused.add(id); // asked once
      toast(tr("{0} says they're your passenger", [name]), {
        description: tr("Share this ride with them when it ends?"),
        duration: 20_000,
        action: { label: tr("Share ride"), onClick: letIn },
      });
    });
    const timer = window.setInterval(() => void sendSoFar(me, ref.current.vehicle), SEND_MS);
    return () => {
      off();
      offMarks();
      window.clearInterval(timer);
    };
  }, [convoyId, me]);
}

/** The ride is ending: the last of it goes now, before the convoy closes (a second and a half at most). */
export async function finishCarrying(me: string | null | undefined, vehicle: string | null) {
  if (!me || !carrying.size) return;
  const sent = sendSoFar(me, vehicle);
  if (sent) await Promise.race([sent, new Promise((r) => setTimeout(r, 1500))]).catch(() => {});
  carrying.clear();
  refused.clear();
  sentTo = 0;
  sentRide = null;
}
