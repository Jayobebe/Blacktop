import { isGuest, setGuestReceipt, guestReceiptOf } from '@/features/guest/lib/guest';
import { takePendingTrackReceipt } from '@/lib/trackReceipt';
import { takeTripLeg, getTrip } from '../lib/trips';
import { convoyReplayOn, familyCanSee, startConvoyReplay, takeConvoyReplay } from '../lib/convoyReplay';
import { mergeGVector, type GMax } from '@/lib/gForceVector';
import { useCallback, useRef, useSyncExternalStore, useEffect } from 'react';
import { Geolocation, Position, CallbackID } from '@capacitor/geolocation';
import { Capacitor } from '@capacitor/core';
import { backgroundGpsAvailable, startBackgroundGps, stopBackgroundGps } from '../lib/backgroundGps';
import { App } from '@capacitor/app';
import { ActiveRideState, RideSession, GpsPoint } from '@/types/blacktop';
import { getActiveBikeIdSnapshot } from '@/features/garage/hooks/useGarage';
import { useRideHistory } from './useRideHistory';
import { keepPeakTelemetry } from '../lib/telemetryPrivacy';
import { supabase } from '@/integrations/supabase/client';
import { noteLocationGranted } from '@/lib/locationGrant';
import { toast } from 'sonner';
import { tr } from '@/lib/i18n';
import { currentUnits, metresText } from '@/lib/units';
import { getExperience } from '@/features/experience/lib/profile';
import { rescueIsOut } from '@/features/rescue/lib/rescueCall';
import { Odometer } from '../lib/odometer';
import { SpeedFilter, speedLimitsFor } from '../lib/speedFilter';
import { countUsage } from '@/lib/usage';
import { sessionUser } from '@/lib/sessionUser';
import { holdConvoyLive, sendConvoyLive, setConvoyLiveAnswer } from '@/lib/convoyLive';
import { keepPeaks, packG, packLean, packPoints, unpackG, unpackLean, unpackPoints } from '../lib/trackCodec';

const SPEED_SMOOTHING_FACTOR = 0.75; // Higher = more responsive to current reading
const MIN_SPEED_THRESHOLD = 0.3; // mph - very low threshold to catch movement early
const MAX_SPEED_SANITY = 200; // mph - reject speeds above this
const CONVOY_SYNC_FAST_INTERVAL = 4000; // ms - broadcast cadence while moving
const CONVOY_SYNC_SLOW_INTERVAL = 30000; // ms - broadcast cadence while idle
const CONVOY_SYNC_BACKGROUND_INTERVAL = 45000; // ms - fallback cadence while app is backgrounded
const CONVOY_IDLE_SPEED_MPH = 15 / 1.60934; // 15 km/h, converted to mph (currentSpeed's unit)
const CONVOY_IDLE_GRACE_MS = 30000; // how long below threshold before dropping to slow cadence
const SPEED_CHANGE_THRESHOLD = 5; // mph - if speed changes more than this, reduce smoothing
const INACTIVITY_TIMEOUT_MS = 15 * 60 * 1000; // 15 minutes fully stationary triggers the inactivity guard
const INACTIVITY_RADIUS_MILES = 5 / 1609.34; // "a few meters" of GPS drift still counts as stationary
const SPEED_DISTANCE_MAX_GAP_SEC = 120; // cap speed-based distance fallback across stale GPS gaps
const MIN_MOVING_SPEED_FOR_SAVE_MPH = 5;

const RIDE_STATE_KEY = 'blacktop_active_ride';

/**
 * Max lean only counts real cornering, not the phone being picked up or turned
 * on its mount: the bike has to be moving at LEAN_MIN_MPH or more (about 10 km/h;
 * nothing leans much slower, and handling the phone mostly happens stopped or
 * walking), and an angle has to be held for LEAN_HOLD_MS (a hand flicks the
 * phone past an angle; a corner stays there). What's held is the smallest lean,
 * on one side, across that window.
 */
const LEAN_MIN_MPH = 6;
const LEAN_HOLD_MS = 300;
let leanWindow: Array<{ t: number; a: number }> = [];
function heldLean(lean: number, speedMph: number, now: number): number {
  if (!(speedMph >= LEAN_MIN_MPH)) {
    leanWindow = [];
    return 0;
  }
  leanWindow.push({ t: now, a: lean });
  while (leanWindow.length && now - leanWindow[0].t > LEAN_HOLD_MS) leanWindow.shift();
  if (now - leanWindow[0].t < LEAN_HOLD_MS * 0.8) return 0;
  const right = leanWindow.every((s) => s.a > 0);
  const left = leanWindow.every((s) => s.a < 0);
  if (!right && !left) return 0;
  const least = Math.min(...leanWindow.map((s) => Math.abs(s.a)));
  return right ? least : -least;
}

// Battery optimization: track consecutive stationary readings
let stationaryCount = 0;
const STATIONARY_THRESHOLD = 3; // Number of zero-speed readings before throttling
const THROTTLE_SKIP_COUNT = 2; // Skip this many updates when stationary (process every 3rd)

// Track stationary time for Fallback badge
let stationaryTimeSeconds = 0;
let lastStationaryCheck: number | null = null;

// Inactivity checkout guard - tracks continuous time spent at speed 0 within
// a tight GPS radius, so an unattended phone doesn't keep broadcasting (and
// racking up Realtime usage) all night.
let inactivityAnchor: { lat: number; lng: number } | null = null;
let inactivityLastCheck: number | null = null;
let inactivityStationarySeconds = 0;
let inactivityTriggered = false;

// ── Abandoned-ride watchdog ────────────────────────────────────────────────
// GPS callbacks stop firing once tracking pauses (and can dry up entirely if
// the OS suspends the app), so the stationary guard above can't be the only
// safety net. This wall-clock ticker pauses an idle ride and then auto-ends it
// so a phone left on with an active ride can't log a 75-hour session.
const AUTO_END_AFTER_PAUSE_MS = 15 * 60 * 1000; // idle-paused this long -> end + save
const MAX_RIDE_DURATION_MS = 12 * 60 * 60 * 1000; // absolute hard stop
const WATCHDOG_INTERVAL_MS = 30_000;
let lastMovementAtMs: number | null = null;
let watchdogInterval: ReturnType<typeof setInterval> | null = null;
let autoEndRide: (() => Promise<unknown>) | null = null;
let autoEndInFlight = false;


// Check if running as native app
const isNative = Capacitor.isNativePlatform();

// Shared state
type Listener = () => void;
const listeners = new Set<Listener>();

// ── Persistence ──────────────────────────────────────────────────────────────
// The ride is saved so a reload or a killed tab can pick it back up. It used to
// be written on every state change (every GPS fix and ~20 sensor updates a
// second), each time re-serialising every point and sample of the ride: an hour
// in, that was megabytes of JSON dozens of times a second, the biggest battery
// drain in the app. Now it's written at most every PERSIST_INTERVAL_MS, straight
// away when the ride starts, pauses, resumes or ends, and whenever the app goes
// to the background. The 10Hz sensor samples are stored compactly (flat number
// arrays, timestamps as deltas) so long rides fit in storage.

const PERSIST_INTERVAL_MS = 10_000;
let lastPersistAt = 0;
let persistTimer: ReturnType<typeof setTimeout> | null = null;
let persistedFlags = '';

/**
 * What's saved is the ride's figures and the newest stretch of its track; the
 * rest is set aside in pieces, each written once and never again. A whole long
 * ride used to be written out every ten seconds (megabytes by the third hour,
 * and past what the phone would take, after which a reload lost the rest).
 */
const CHUNK_KEY = 'blacktop_ride_chunk_';
/** A piece is set aside once there's this much more than it to keep in hand. */
const CHUNK_POINTS = 300;
const CHUNK_SAMPLES = 3000;
/** Samples set aside are kept twice a second, each the biggest of its half second. */
const CHUNK_KEEP = 600;
/** How much of each track is in pieces, and how many pieces there are. */
let sealed = { points: 0, lean: 0, g: 0, pieces: 0 };

function clearChunks() {
  sealed = { points: 0, lean: 0, g: 0, pieces: 0 };
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(CHUNK_KEY)) keys.push(k);
    }
    keys.forEach((k) => localStorage.removeItem(k));
  } catch {
    /* nothing there */
  }
}

/** Sets aside whatever's grown past the stretch kept in hand. The samples are thinned in memory too. */
function sealTrack(state: ActiveRideState) {
  try {
    while (state.gpsPoints.length - sealed.points >= CHUNK_POINTS * 2) {
      const text = packPoints(state.gpsPoints.slice(sealed.points, sealed.points + CHUNK_POINTS));
      if (text == null) break;
      localStorage.setItem(`${CHUNK_KEY}${sealed.pieces}`, `p${text}`);
      sealed.points += CHUNK_POINTS;
      sealed.pieces++;
    }
    if (state.leanSamples.length - sealed.lean >= CHUNK_SAMPLES * 2) {
      const thin = keepPeaks(state.leanSamples.slice(sealed.lean, sealed.lean + CHUNK_SAMPLES), CHUNK_KEEP, (s) => Math.abs(s.angle));
      localStorage.setItem(`${CHUNK_KEY}${sealed.pieces}`, `l${packLean(thin)}`);
      state.leanSamples.splice(sealed.lean, CHUNK_SAMPLES, ...thin);
      sealed.lean += thin.length;
      sealed.pieces++;
    }
    if (state.gForceSamples.length - sealed.g >= CHUNK_SAMPLES * 2) {
      const thin = keepPeaks(state.gForceSamples.slice(sealed.g, sealed.g + CHUNK_SAMPLES), CHUNK_KEEP, (s) => s.g);
      localStorage.setItem(`${CHUNK_KEY}${sealed.pieces}`, `g${packG(thin)}`);
      state.gForceSamples.splice(sealed.g, CHUNK_SAMPLES, ...thin);
      sealed.g += thin.length;
      sealed.pieces++;
    }
  } catch (e) {
    console.warn('[Ride] No room to set the track aside', e); // kept in hand instead
  }
}

function serialiseRide(state: ActiveRideState): string {
  const { leanSamples, gForceSamples, gpsPoints, ...rest } = state;
  const tail = gpsPoints.slice(sealed.points);
  const packed = packPoints(tail);
  return JSON.stringify({
    ...rest,
    v: 3,
    sealed,
    clock: { pausedMs: totalPausedTime, pausedAt: pausedAtMs },
    ...(packed == null ? { gpsPoints: tail } : { pointsText: packed }),
    leanText: packLean(leanSamples.slice(sealed.lean)),
    gText: packG(gForceSamples.slice(sealed.g)),
  });
}

type SavedRide = ActiveRideState & {
  v?: number;
  sealed?: typeof sealed;
  /** Time paused so far, and when the pause it's in began: without them a reload counted every pause as riding. */
  clock?: { pausedMs?: number; pausedAt?: number | null };
  pointsText?: string;
  leanText?: string;
  gText?: string;
  leanPacked?: { t0: number; data: number[] };
  gForcePacked?: { t0: number; data: number[] };
};

/** v2's samples: one flat list of (ms since the one before, value) pairs. */
function unpackV2<T>(packed: { t0: number; data: number[] } | undefined, make: (value: number, timestamp: number) => T): T[] {
  if (!packed || !Array.isArray(packed.data)) return [];
  const out: T[] = [];
  let t = packed.t0;
  for (let i = 0; i + 1 < packed.data.length; i += 2) {
    t += packed.data[i];
    out.push(make(packed.data[i + 1], t));
  }
  return out;
}

let restoredClock: { pausedMs: number; pausedAt: number | null } = { pausedMs: 0, pausedAt: null };

// Try to restore ride state from localStorage
function loadPersistedState(): ActiveRideState | null {
  try {
    const stored = localStorage.getItem(RIDE_STATE_KEY);
    if (stored) {
      const parsed = JSON.parse(stored) as SavedRide;
      // Validate it's still an active ride
      if (parsed && parsed.isActive && parsed.startedAt) {
        console.log('[Ride] Restored persisted ride state');
        const { v, leanPacked, gForcePacked, pointsText, leanText, gText, sealed: was, clock, ...rest } = parsed;
        restoredClock = { pausedMs: Number(clock?.pausedMs) || 0, pausedAt: Number(clock?.pausedAt) || null };
        if ((v ?? 0) >= 3) {
          const points: GpsPoint[] = [];
          const lean: ActiveRideState['leanSamples'] = [];
          const g: ActiveRideState['gForceSamples'] = [];
          const pieces = was?.pieces ?? 0;
          for (let i = 0; i < pieces; i++) {
            const text = localStorage.getItem(`${CHUNK_KEY}${i}`);
            if (!text) continue;
            try {
              const body = text.slice(1);
              if (text[0] === 'p') for (const p of unpackPoints(body)) points.push(p);
              else if (text[0] === 'l') for (const s of unpackLean(body)) lean.push(s);
              else for (const s of unpackG(body)) g.push(s);
            } catch {
              /* a piece cut short: the rest of the ride still counts */
            }
          }
          sealed = { points: points.length, lean: lean.length, g: g.length, pieces };
          for (const p of pointsText ? unpackPoints(pointsText) : (parsed.gpsPoints ?? [])) points.push(p);
          for (const s of unpackLean(leanText ?? '')) lean.push(s);
          for (const s of unpackG(gText ?? '')) g.push(s);
          return { ...rest, gpsPoints: points, leanSamples: lean, gForceSamples: g, isPaused: Boolean(parsed.isPaused) };
        }
        return {
          ...rest,
          // Never missing: every screen reads its length.
          gpsPoints: Array.isArray(parsed.gpsPoints) ? parsed.gpsPoints : [],
          // v2 stores the sensor samples packed; older saves have the plain arrays.
          leanSamples: v === 2 ? unpackV2(leanPacked, (angle, timestamp) => ({ angle, timestamp })) : (parsed.leanSamples ?? []),
          gForceSamples: v === 2 ? unpackV2(gForcePacked, (g, timestamp) => ({ g, timestamp })) : (parsed.gForceSamples ?? []),
          isPaused: Boolean(parsed.isPaused),
        };
      }
    }
  } catch (e) {
    console.warn('[Ride] Failed to restore persisted state:', e);
  }
  return null;
}

function writeRideState(state: ActiveRideState) {
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  lastPersistAt = Date.now();
  persistedFlags = `${state.isActive}|${state.isPaused}|${state.isConvoyMode}`;
  try {
    if (state.isActive) {
      sealTrack(state);
      localStorage.setItem(RIDE_STATE_KEY, serialiseRide(state));
    } else {
      localStorage.removeItem(RIDE_STATE_KEY);
      clearChunks();
    }
  } catch (e) {
    console.warn('[Ride] Failed to persist state:', e);
  }
}

/** Throttled save; start / pause / resume / end are written straight away. */
function persistState(state: ActiveRideState) {
  const flags = `${state.isActive}|${state.isPaused}|${state.isConvoyMode}`;
  if (!state.isActive || flags !== persistedFlags || Date.now() - lastPersistAt >= PERSIST_INTERVAL_MS) {
    writeRideState(state);
    return;
  }
  if (!persistTimer) {
    persistTimer = setTimeout(() => {
      persistTimer = null;
      writeRideState(rideState);
    }, PERSIST_INTERVAL_MS - (Date.now() - lastPersistAt));
  }
}

/** Save now if a write is pending (the app is going to the background or closing). */
function flushRideState() {
  if (persistTimer) writeRideState(rideState);
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushRideState);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flushRideState();
      return;
    }
    // Back in a browser after being away: its watch is often left throttled (a fix every 5 s or
    // so) or stopped, so it's started again. The apps' background GPS carries on by itself.
    if (rideState.isActive && !rideState.isPaused && watchId !== null && !watchIsBackground && !isNative) {
      void stopGpsWatch().then(() => {
        if (rideState.isActive && !rideState.isPaused && watchId === null) void startGpsWatch();
      });
    }
  });
}

const restoredState = loadPersistedState();

let rideState: ActiveRideState = restoredState || {
  isActive: false,
  startedAt: null,
  isConvoyMode: false,
  isPaused: false,
  currentSpeed: 0,
  maxSpeed: 0,
  currentLean: 0,
  maxLeanLeft: 0,
  maxLeanRight: 0,
  maxGForce: 0,
  distance: 0,
  duration: 0,
  gpsPoints: [],
  leanSamples: [],
  gForceSamples: [],
  gpsStatus: { accuracy: null, lastUpdate: null, source: 'none' },
  inactivityTimedOut: false,
};

let watchId: number | string | null = null;
/** True when watchId is the native background watcher (lib/backgroundGps). */
let watchIsBackground = false;
let durationInterval: ReturnType<typeof setInterval> | null = null;
let convoySyncTimeout: ReturnType<typeof setTimeout> | null = null;
let convoySyncDelay: number = CONVOY_SYNC_FAST_INTERVAL;
let belowIdleThresholdSince: number | null = null;
let worldSyncTimeout: ReturnType<typeof setTimeout> | null = null;
const WORLD_SYNC_INTERVAL = 120_000; // ms: the globe counts a rider for 10 minutes after their last write
let isAppBackgrounded = false;

// App-state changes (background/minimize/deep-link out) override the speed-based
// cadence with a conservative fallback ticker. The realtime channels themselves
// (voice, convoy mesh) are untouched here - only this polling cadence changes.
App.addListener('appStateChange', ({ isActive }) => {
  const backgrounded = !isActive;
  if (backgrounded === isAppBackgrounded) return;
  isAppBackgrounded = backgrounded;
  console.log(backgrounded
    ? '[Convoy] App backgrounded - downscaling sync to 45s fallback'
    : '[Convoy] App foregrounded - restoring active sync cadence');
  forceRescheduleConvoySync();
});
let lastPosition: { lat: number; lng: number; timestamp: number } | null = null;
let rideStartedAtMs: number | null = restoredState?.startedAt ? new Date(restoredState.startedAt).getTime() : null;
let smoothedSpeed = 0;
// What a fix's speed is allowed to be, for the vehicle being ridden (lib/speedFilter).
const speedFilter = new SpeedFilter(speedLimitsFor(getExperience().vehicles[0]));
let currentConvoyId: string | null = null;
let isPaused = restoredState?.isPaused ?? false;
/** The ride's distance (lib/odometer), carrying on from the last place saved after a reload. */
const odometer = new Odometer();
{
  const last = restoredState?.gpsPoints[restoredState.gpsPoints.length - 1];
  if (last && !restoredState?.isPaused) odometer.reset({ lat: last.lat, lng: last.lng, t: last.timestamp });
}
let totalPausedTime = restoredClock.pausedMs;
let pausedAtMs: number | null = isPaused ? (restoredClock.pausedAt ?? Date.now()) : null;
let hasRestoredGps = false; // Track if we've already restored GPS for this session
let currentLeanAngle = 0; // Current lean angle for recording with GPS points
let lastLeanSampleTime = 0; // Track last lean sample time for 10Hz recording
const LEAN_SAMPLE_INTERVAL = 100; // 100ms = 10Hz
let lastGForceSampleTime = 0; // Track last G-force sample time for 10Hz recording
const GFORCE_SAMPLE_INTERVAL = 100; // 100ms = 10Hz
/** Updates arrive every ~100ms, so allow for timer jitter or every other sample would be dropped. */
const SAMPLE_JITTER_MS = 15;

function getSnapshot(): ActiveRideState {
  return rideState;
}

function getServerSnapshot(): ActiveRideState {
  return rideState;
}

function subscribe(listener: Listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function emitChange() {
  listeners.forEach(l => l());
}

function setRideState(updater: (prev: ActiveRideState) => ActiveRideState) {
  rideState = updater(rideState);
  persistState(rideState); // Persist on every state change
  emitChange();
}

function calculateDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 3959; // Earth's radius in miles
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = 
    Math.sin(dLat/2) * Math.sin(dLat/2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * 
    Math.sin(dLon/2) * Math.sin(dLon/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  return R * c;
}

function estimateDistanceFromSpeedSamples(points: GpsPoint[]): number {
  if (points.length < 2) return 0;

  let estimatedMiles = 0;
  for (let i = 1; i < points.length; i++) {
    const previous = points[i - 1];
    const current = points[i];
    const elapsedSeconds = (current.timestamp - previous.timestamp) / 1000;

    if (elapsedSeconds <= 0 || elapsedSeconds > SPEED_DISTANCE_MAX_GAP_SEC) continue;

    const previousSpeed = Math.max(0, Math.min(previous.speed || 0, MAX_SPEED_SANITY));
    const currentSpeed = Math.max(0, Math.min(current.speed || 0, MAX_SPEED_SANITY));
    const averageSpeed = (previousSpeed + currentSpeed) / 2;
    estimatedMiles += averageSpeed * (elapsedSeconds / 3600);
  }

  return estimatedMiles;
}

// Unified position handler for both web and native
function handlePositionUpdate(latitude: number, longitude: number, deviceSpeed: number | null | undefined, accuracy: number | null | undefined, timestamp: number) {
  // Skip distance tracking when paused
  if (isPaused) {
    // Still update GPS status but don't accumulate distance
    setRideState(prev => ({
      ...prev,
      currentSpeed: 0,
      gpsStatus: { accuracy: accuracy ?? null, lastUpdate: timestamp, source: 'none' },
    }));
    return;
  }

  // Battery optimization: throttle updates when stationary
  const deviceSpeedMphQuick = deviceSpeed != null && deviceSpeed >= 0 ? deviceSpeed * 2.237 : null;
  const isStationary = deviceSpeedMphQuick !== null && deviceSpeedMphQuick < MIN_SPEED_THRESHOLD;
  
  // Track stationary time for Fallback badge
  const now = Date.now();
  if (isStationary) {
    if (lastStationaryCheck !== null) {
      const elapsed = (now - lastStationaryCheck) / 1000;
      if (elapsed > 0 && elapsed < 10) { // Sanity check - max 10 seconds between updates
        stationaryTimeSeconds += elapsed;
      }
    }
    lastStationaryCheck = now;
    
    stationaryCount++;
    // When stationary for a while, process fewer updates to save battery
    if (stationaryCount > STATIONARY_THRESHOLD && stationaryCount % (THROTTLE_SKIP_COUNT + 1) !== 0) {
      return;
    }
  } else {
    stationaryCount = 0; // Reset when moving
    lastStationaryCheck = null;
  }

  // Device speed from GPS chip (m/s -> mph) - Doppler-based, very accurate for vehicles
  const deviceSpeedMph = deviceSpeed != null && deviceSpeed >= 0 ? deviceSpeed * 2.237 : null;

  // Prefer device speed - it's hardware-measured and more accurate than position deltas
  // The phone's own speed when it gives one (it can truly report 0), else worked out over the last few
  // seconds of fixes; either way held to what the vehicle could do, so a GPS spike never reaches the screen.
  const currentSpeed = speedFilter.next({ lat: latitude, lng: longitude, t: timestamp, deviceMph: deviceSpeedMph, accuracy: accuracy ?? null });
  const speedSource = speedFilter.source;
  const distanceIncrement = odometer.add({ lat: latitude, lng: longitude, t: timestamp, deviceMph: deviceSpeedMph, accuracy: accuracy ?? null });

  // Adaptive smoothing: less smoothing when speed is changing rapidly (acceleration/braking)
  const speedDelta = Math.abs(currentSpeed - smoothedSpeed);
  const adaptiveFactor = speedDelta > SPEED_CHANGE_THRESHOLD 
    ? Math.min(0.9, SPEED_SMOOTHING_FACTOR + 0.15) // More responsive during rapid changes
    : SPEED_SMOOTHING_FACTOR;

  // Apply exponential smoothing
  smoothedSpeed = adaptiveFactor * currentSpeed + (1 - adaptiveFactor) * smoothedSpeed;

  // Apply minimum threshold to filter GPS drift when stationary
  const displaySpeed = smoothedSpeed < MIN_SPEED_THRESHOLD ? 0 : Math.round(smoothedSpeed);

  const confirmedSpeed = speedFilter.confirmed(displaySpeed);

  notifyConvoySyncOfSpeed(displaySpeed);

  if (displaySpeed > 0) lastMovementAtMs = Date.now();

  // Applies to solo rides too - an abandoned solo ride is exactly the case
  // that produced multi-day sessions sitting at 0 mph.
  checkInactivityGuard(latitude, longitude, displaySpeed, timestamp);


  const gpsPoint: GpsPoint = {
    lat: latitude,
    lng: longitude,
    speed: displaySpeed,
    timestamp,
    leanAngle: currentLeanAngle, // Include current lean angle
  };

  // Always update lastPosition so future deltas can recover quickly
  lastPosition = { lat: latitude, lng: longitude, timestamp };

  setRideState(prev => ({
    ...prev,
    currentSpeed: displaySpeed,
    // A top speed needs two readings running to agree.
    maxSpeed: Math.max(prev.maxSpeed, confirmedSpeed),
    distance: prev.distance + distanceIncrement,
    gpsPoints: [...prev.gpsPoints, gpsPoint],
    gpsStatus: { accuracy: accuracy ?? null, lastUpdate: timestamp, source: speedSource },
  }));
}

// Web geolocation handler
// ── Raw fix tap + GPS rate ──────────────────────────────────────────────────
// Lap timing needs every fix with its device timestamp, before the ride
// tracker's smoothing/throttling. Listeners get fixes while a ride is running.
export interface RawFix {
  lat: number;
  lng: number;
  /** m/s from the device, when it reports one. */
  speed: number | null;
  accuracy: number | null;
  /** Device fix time, epoch ms. */
  t: number;
}
const rawFixListeners = new Set<(fix: RawFix) => void>();
export function subscribeRawFixes(cb: (fix: RawFix) => void) {
  rawFixListeners.add(cb);
  return () => {
    rawFixListeners.delete(cb);
  };
}
function emitRawFix(latitude: number, longitude: number, speed: number | null | undefined, accuracy: number | null | undefined, timestamp: number) {
  if (rawFixListeners.size === 0) return;
  const fix: RawFix = { lat: latitude, lng: longitude, speed: speed ?? null, accuracy: accuracy ?? null, t: timestamp };
  rawFixListeners.forEach((l) => l(fix));
}

/**
 * High-rate GPS (Track Pack): ask the platform for fixes as fast as it can.
 * Normal rides ask for one a second (Android otherwise defaults to 5-10 s).
 */
let gpsHighRate = false;
export async function setGpsHighRate(on: boolean) {
  if (gpsHighRate === on) return;
  gpsHighRate = on;
  if (watchId !== null) {
    await stopGpsWatch();
    await startGpsWatch();
  }
}

function handleWebPosition(position: GeolocationPosition) {
  const { latitude, longitude, speed, accuracy } = position.coords;
  emitRawFix(latitude, longitude, speed, accuracy, position.timestamp);
  handlePositionUpdate(latitude, longitude, speed, accuracy, position.timestamp);
}

// Native Capacitor geolocation handler
function handleNativePosition(position: Position | null) {
  if (!position) return;
  const { latitude, longitude, speed, accuracy } = position.coords;
  emitRawFix(latitude, longitude, speed, accuracy, position.timestamp);
  handlePositionUpdate(latitude, longitude, speed, accuracy, position.timestamp);
}

function handlePositionError(error: GeolocationPositionError | unknown) {
  if (error && typeof error === 'object') {
    const maybeError = error as Partial<GeolocationPositionError>;
    console.warn('[GPS] Error:', maybeError.code || error, maybeError.message || '');
    return;
  }

  console.warn('[GPS] Error:', error);
}

// Helper: Start GPS watch
async function startGpsWatch() {
  console.log('[GPS] Starting watch, native:', isNative);
  
  // Native app, normal rides: GPS that carries on with the screen locked. Track Pack's
  // high rate stays on the plain plugin (it sets the platform's fastest interval).
  if (backgroundGpsAvailable() && !gpsHighRate) {
    try {
      watchId = await startBackgroundGps(({ lat, lng, speed, accuracy, time }) => {
        emitRawFix(lat, lng, speed, accuracy, time);
        handlePositionUpdate(lat, lng, speed, accuracy, time);
      });
      watchIsBackground = true;
      console.log('[GPS] Background watch started, id:', watchId);
      return;
    } catch (error) {
      console.error('[GPS] Background watch failed, falling back:', error);
    }
  }

  if (isNative) {
    try {
      const permissions = await Geolocation.requestPermissions();
      console.log('[GPS] Permissions:', permissions);

      const position = await Geolocation.getCurrentPosition({ enableHighAccuracy: true });
      handleNativePosition(position);

      watchId = await Geolocation.watchPosition(
        {
          enableHighAccuracy: true,
          // Android only: without these the plugin delivers a fix every 5-10 s.
          interval: gpsHighRate ? 100 : 1000,
          minimumUpdateInterval: gpsHighRate ? 0 : 500,
        },
        handleNativePosition
      );
      console.log('[GPS] Native watch started, id:', watchId);
    } catch (error) {
      console.error('[GPS] Native error:', error);
      handlePositionError(error);
    }
  } else {
    const geoOptions: PositionOptions = {
      enableHighAccuracy: true,
      timeout: 10000,
      maximumAge: 0,
    };

    const onWebFix = (position: GeolocationPosition) => {
      noteLocationGranted();
      handleWebPosition(position);
    };
    navigator.geolocation.getCurrentPosition(onWebFix, handlePositionError, geoOptions);
    watchId = navigator.geolocation.watchPosition(onWebFix, handlePositionError, geoOptions);
    console.log('[GPS] Web watch started, id:', watchId);
  }
}

// Helper: Stop GPS watch
async function stopGpsWatch() {
  if (watchId !== null) {
    console.log('[GPS] Stopping watch, id:', watchId);
    if (watchIsBackground) {
      await stopBackgroundGps(watchId as string);
      watchIsBackground = false;
    } else if (isNative) {
      await Geolocation.clearWatch({ id: watchId as string });
    } else {
      navigator.geolocation.clearWatch(watchId as number);
    }
    watchId = null;
  }
}

// This rider's position and stats, to the convoy over its live channel (lib/convoyLive): nothing of it is written to
// the server. All the database is told, every quarter of an hour, is that they're still there, which keeps the server
// from ending a long tour as abandoned (no member heard from for 16 hours).
const CONVOY_STILL_HERE_MS = 15 * 60_000;
let stillHereAt = 0;
let stillHereConvoy: string | null = null;
let releaseConvoyLive: (() => void) | null = null;

/** The way the ride is going (degrees from north), over its last few metres; null barely moving. */
function rideHeading(): number | null {
  const pts = rideState.gpsPoints;
  const here = pts[pts.length - 1];
  if (!here || rideState.currentSpeed < 6) return null;
  for (let i = pts.length - 2; i >= Math.max(0, pts.length - 6); i--) {
    const n = (here.lat - pts[i].lat) * 111_320;
    const e = (here.lng - pts[i].lng) * 111_320 * Math.cos((here.lat * Math.PI) / 180);
    if (Math.hypot(e, n) >= 8) return Math.round(((Math.atan2(e, n) * 180) / Math.PI + 360) % 360);
  }
  return null;
}

async function syncConvoyStats() {
  const convoyId = currentConvoyId;
  if (!convoyId || !rideState.isActive) return;
  const stats = {
    currentSpeed: Math.round(rideState.currentSpeed),
    // Public Road Privacy: the peak stays on the phone (null: convoy mates see "--", no Speed Demon from it).
    topSpeed: keepPeakTelemetry(false) ? Math.round(rideState.maxSpeed) : null,
    distanceDriven: Number(rideState.distance.toFixed(2)),
    stationaryTime: Math.round(stationaryTimeSeconds),
    currentLat: lastPosition?.lat ?? null,
    currentLng: lastPosition?.lng ?? null,
    heading: rideHeading(),
    replay: convoyReplayOn(),
    family: familyCanSee(),
  };

  const user = await sessionUser();
  if (!user) return;
  sendConvoyLive(convoyId, user.id, stats);

  if (stillHereConvoy === convoyId && Date.now() - stillHereAt < CONVOY_STILL_HERE_MS) return;
  stillHereConvoy = convoyId;
  stillHereAt = Date.now();
  const { error } = await supabase
    .from('convoy_members')
    .update({ last_seen: new Date().toISOString() })
    .eq('convoy_id', convoyId)
    .eq('user_id', user.id);
  if (error) {
    console.warn('[Convoy] Not marked as still here:', error.message);
    // Asked again in a minute, not with every position.
    stillHereAt = Date.now() - CONVOY_STILL_HERE_MS + 60_000;
  }
}

// Someone has just joined the convoy or come back to it: tell them where this rider is.
setConvoyLiveAnswer(() => {
  if (convoySyncTimeout) void syncConvoyStats().catch(() => {});
});

// Picks the next sync delay. Backgrounded app overrides everything with the
// conservative fallback ticker; otherwise fast while moving, slow only after
// sitting below the idle threshold for the grace period.
function computeConvoySyncDelay(): number {
  if (isAppBackgrounded) {
    belowIdleThresholdSince = null;
    return CONVOY_SYNC_BACKGROUND_INTERVAL;
  }
  if (rideState.currentSpeed > CONVOY_IDLE_SPEED_MPH) {
    belowIdleThresholdSince = null;
    return CONVOY_SYNC_FAST_INTERVAL;
  }
  if (belowIdleThresholdSince === null) {
    belowIdleThresholdSince = Date.now();
  }
  const idleFor = Date.now() - belowIdleThresholdSince;
  return idleFor >= CONVOY_IDLE_GRACE_MS ? CONVOY_SYNC_SLOW_INTERVAL : CONVOY_SYNC_FAST_INTERVAL;
}

function scheduleConvoySync() {
  convoySyncDelay = computeConvoySyncDelay();
  convoySyncTimeout = setTimeout(() => {
    syncConvoyStats().catch(err => console.warn('[Convoy] Sync error:', err));
    scheduleConvoySync();
  }, convoySyncDelay);
}

// Cancels whatever wait is in flight and re-evaluates the cadence right away -
// used when an event (app foregrounded, speed crossing the idle threshold)
// shouldn't have to wait out the currently scheduled delay.
function forceRescheduleConvoySync() {
  if (!convoySyncTimeout) return;
  clearTimeout(convoySyncTimeout);
  scheduleConvoySync();
}

function startConvoySync() {
  if (convoySyncTimeout) clearTimeout(convoySyncTimeout);
  belowIdleThresholdSince = null;
  const release = releaseConvoyLive;
  releaseConvoyLive = currentConvoyId ? holdConvoyLive(currentConvoyId) : null;
  if (currentConvoyId) startConvoyReplay(rideState.startedAt);
  release?.();
  scheduleConvoySync();
}

function stopConvoySync() {
  if (convoySyncTimeout) {
    clearTimeout(convoySyncTimeout);
    convoySyncTimeout = null;
  }
  // The channel itself lingers a few seconds, so a ride's last figures still get out.
  releaseConvoyLive?.();
  releaseConvoyLive = null;
  belowIdleThresholdSince = null;
}

// Whole degrees only: that's all the globe is ever told (get_world_presence).
// World location sync — writes to world_locations for any active rider (solo or
// convoy) who has opted into Blacktop World. Reads the flag directly from
// localStorage so it doesn't need to be threaded through the hook's props.
function isWorldSharingEnabled(): boolean {
  try {
    const s = JSON.parse(localStorage.getItem('blacktop-settings') ?? '{}');
    return s?.blacktopWorldEnabled === true;
  } catch { return false; }
}

async function syncWorldLocation() {
  if (!rideState.isActive || !lastPosition || !isWorldSharingEnabled()) return;
  const user = await sessionUser();
  if (!user) return;
  await supabase.from('world_locations').upsert(
    { user_id: user.id, lat: Math.round(lastPosition.lat), lng: Math.round(lastPosition.lng), last_seen: new Date().toISOString() },
    { onConflict: 'user_id' },
  );
}

async function clearWorldLocation() {
  const user = await sessionUser();
  if (!user) return;
  await supabase.from('world_locations').delete().eq('user_id', user.id);
}

function startWorldSync() {
  if (worldSyncTimeout) clearTimeout(worldSyncTimeout);
  worldSyncTimeout = setTimeout(() => {
    syncWorldLocation().catch(() => {});
    startWorldSync();
  }, WORLD_SYNC_INTERVAL);
}

function stopWorldSync() {
  if (worldSyncTimeout) {
    clearTimeout(worldSyncTimeout);
    worldSyncTimeout = null;
  }
}

// Called on every speed update so crossing back above the idle threshold
// snaps the cadence back to fast immediately, instead of waiting out
// whatever slow-cadence wait is already in flight. A no-op while backgrounded -
// the background fallback ticker takes priority over speed.
function notifyConvoySyncOfSpeed(speedMph: number) {
  if (!convoySyncTimeout || !currentConvoyId || isAppBackgrounded) return;
  if (speedMph > CONVOY_IDLE_SPEED_MPH && belowIdleThresholdSince !== null) {
    belowIdleThresholdSince = null;
    if (convoySyncDelay !== CONVOY_SYNC_FAST_INTERVAL) {
      forceRescheduleConvoySync();
    }
  }
}

function resetInactivityTracking() {
  inactivityAnchor = null;
  inactivityLastCheck = null;
  inactivityStationarySeconds = 0;
  inactivityTriggered = false;
}

// ── Abandoned-ride watchdog ────────────────────────────────────────────────
function startRideWatchdog() {
  if (watchdogInterval) return;
  lastMovementAtMs = Date.now();
  autoEndInFlight = false;
  watchdogInterval = setInterval(() => {
    if (!rideState.isActive) return;
    const now = Date.now();

    // Hard ceiling - nothing legitimate runs past this.
    if (rideStartedAtMs && now - rideStartedAtMs >= MAX_RIDE_DURATION_MS) {
      finishAbandonedRide(tr("Ride ended automatically"), tr("Reached the 12-hour maximum ride length."));
      return;
    }

    // Someone's been called to this phone: it keeps saying where it is.
    if (rescueIsOut()) {
      if (!isPaused) lastMovementAtMs = now;
      return;
    }

    if (!isPaused) {
      // No movement (or no GPS fixes at all) for the timeout -> soft pause.
      const since = lastMovementAtMs ?? rideStartedAtMs ?? now;
      if (now - since >= INACTIVITY_TIMEOUT_MS) {
        inactivityTriggered = true;
        pauseRideTracking(true);
      }
      return;
    }

    // Already paused by the inactivity guard - end and save after the grace
    // window so the session doesn't sit open indefinitely.
    if (rideState.inactivityTimedOut && pausedAtMs && now - pausedAtMs >= AUTO_END_AFTER_PAUSE_MS) {
      finishAbandonedRide(tr("Ride ended automatically"), tr("No movement for 30 minutes — your ride was saved."));
    }
  }, WATCHDOG_INTERVAL_MS);
}

function stopRideWatchdog() {
  if (watchdogInterval) {
    clearInterval(watchdogInterval);
    watchdogInterval = null;
  }
  lastMovementAtMs = null;
}

function finishAbandonedRide(title: string, description: string) {
  if (autoEndInFlight || !autoEndRide) return;
  autoEndInFlight = true;
  stopRideWatchdog();
  toast(title, { description });
  Promise.resolve(autoEndRide())
    .catch(err => console.warn('[Ride] Auto-end failed:', err))
    .finally(() => { autoEndInFlight = false; });
}


// Pauses GPS + convoy sync. `dueToInactivity` distinguishes the 15-minute
// auto-shutdown (which also halts the convoy stats polling loop and surfaces
// a toast) from a manual pause-button tap (which leaves convoy sync running
// at its normal idle cadence, as before).
function pauseRideTracking(dueToInactivity: boolean) {
  if (isPaused) return;
  isPaused = true;
  pausedAtMs = Date.now();
  stopGpsWatch();
  if (dueToInactivity) {
    stopConvoySync();
    stopWorldSync();
    clearWorldLocation().catch(() => {});
    console.log('[Ride] Inactivity guard - tracking paused after 15 stationary minutes');
    toast(tr("Tracking paused due to inactivity."), {
      description: tr("No movement detected for 15 minutes. Resume the ride to continue broadcasting your location."),
    });
  } else {
    console.log('[Ride] Paused - GPS stopped to save battery');
  }
  setRideState(prev => ({ ...prev, isPaused: true, currentSpeed: 0, inactivityTimedOut: dueToInactivity }));
}

// Checks continuous stationary time (speed 0 and GPS within a few meters of
// the last stationary fix) and triggers the soft-shutdown pause once it
// crosses the inactivity timeout. Only meaningful while in an active convoy.
function checkInactivityGuard(lat: number, lng: number, speedMph: number, timestamp: number) {
  if (speedMph > 0) {
    resetInactivityTracking();
    return;
  }

  if (!inactivityAnchor) {
    inactivityAnchor = { lat, lng };
    inactivityLastCheck = timestamp;
    inactivityStationarySeconds = 0;
    return;
  }

  const distanceMiles = calculateDistance(inactivityAnchor.lat, inactivityAnchor.lng, lat, lng);
  if (distanceMiles > INACTIVITY_RADIUS_MILES) {
    inactivityAnchor = { lat, lng };
    inactivityLastCheck = timestamp;
    inactivityStationarySeconds = 0;
    return;
  }

  if (inactivityLastCheck !== null) {
    const elapsed = (timestamp - inactivityLastCheck) / 1000;
    if (elapsed > 0 && elapsed < 60) { // sanity guard against stale/huge gaps
      inactivityStationarySeconds += elapsed;
    }
  }
  inactivityLastCheck = timestamp;

  if (!inactivityTriggered && !rescueIsOut() && inactivityStationarySeconds * 1000 >= INACTIVITY_TIMEOUT_MS) {
    inactivityTriggered = true;
    pauseRideTracking(true);
  }
}

/**
 * Move a ride that's already running onto a convoy (or off one, with null)
 * without restarting it — used when nearby riders pair up or convoys
 * merge/unmerge mid-ride. Restarts the member stats sync against the new
 * convoy so the rider shows up on its map straight away.
 */
export function attachRideToConvoy(convoyId: string | null) {
  if (!rideState.isActive) return;
  stopConvoySync();
  currentConvoyId = convoyId;
  setRideState(prev => ({ ...prev, isConvoyMode: !!convoyId }));
  if (convoyId && !isPaused) {
    startConvoySync();
    syncConvoyStats().catch(err => console.warn('[Convoy] Sync error:', err));
  }
}

/**
 * A convoy ride picked up after a reload: its convoy is only known once the store has read it back, after the ride
 * itself has resumed, so until December 2026 such a rider never went back to sharing with the convoy.
 */
export function resumeConvoyRide(convoyId: string) {
  if (!rideState.isActive || !rideState.isConvoyMode || isPaused) return;
  if (currentConvoyId === convoyId && convoySyncTimeout) return;
  attachRideToConvoy(convoyId);
}

/** The ride's clock: wall time since the start, less the pauses. One, however the ride came to be running (started, resumed, or picked up after a reload). */
function runRideClock() {
  if (durationInterval) return;
  if (!rideStartedAtMs && rideState.startedAt) rideStartedAtMs = new Date(rideState.startedAt).getTime();
  durationInterval = setInterval(() => {
    if (!rideStartedAtMs || isPaused) return;
    const seconds = Math.max(0, Math.floor((Date.now() - rideStartedAtMs - totalPausedTime) / 1000));
    if (seconds === rideState.duration) return; // ticks twice a second; only re-render when it changes
    setRideState((prev) => ({ ...prev, duration: seconds }));
  }, 500);
}

/**
 * Pause or resume the running ride from outside the ride screen (the
 * anti-theft alarm pauses it while the vehicle is parked and locked). Same as
 * the ride screen's pause button.
 */
export function setActiveRidePaused(paused: boolean) {
  if (paused && !isPaused) {
    pauseRideTracking(false);
  } else if (!paused && isPaused) {
    // Resuming from pause - restart GPS (and convoy sync, if the
    // inactivity guard had stopped it)
    if (pausedAtMs) {
      totalPausedTime += Date.now() - pausedAtMs;
    }
    isPaused = false;
    pausedAtMs = null;
    stationaryCount = 0; // Reset throttle counter
    resetInactivityTracking();
    lastMovementAtMs = Date.now();
    startRideWatchdog();
    // Wherever the phone went while paused isn't part of the ride.
    odometer.reset();
    startGpsWatch();
    hasRestoredGps = true;
    runRideClock();
    if (!convoySyncTimeout && currentConvoyId && rideState.isConvoyMode) {
      startConvoySync();
    }
    if (!worldSyncTimeout) startWorldSync();
    setRideState(prev => ({ ...prev, isPaused: false, inactivityTimedOut: false }));
    console.log('[Ride] Resumed - GPS restarted, total paused time:', totalPausedTime);
  }
}

/** The ride as it stands, for module code that only looks (a passenger's copy). */
export const getRideSnapshot = (): ActiveRideState => rideState;

/** Whether a ride is running and paused, without useActiveRide's side effects. */
export function getActiveRideStatus(): { isActive: boolean; isPaused: boolean; currentSpeed: number } {
  return { isActive: rideState.isActive, isPaused, currentSpeed: rideState.currentSpeed };
}

/**
 * Read-only: whether a ride is on and its current speed, without the side
 * effects useActiveRide runs (it resumes GPS / convoy sync for a restored ride).
 * For app-wide listeners like the backdrop.
 */
export function useRideSpeed(): { isActive: boolean; currentSpeed: number } {
  const isActive = useSyncExternalStore(subscribe, () => getSnapshot().isActive, () => getServerSnapshot().isActive);
  const currentSpeed = useSyncExternalStore(subscribe, () => getSnapshot().currentSpeed, () => getServerSnapshot().currentSpeed);
  return { isActive, currentSpeed };
}

/** The ride without its sensors: as `useRideBasics` reads it. */
export interface RideBasics {
  isActive: boolean;
  isPaused: boolean;
  isConvoyMode: boolean;
}
let basics: RideBasics = { isActive: false, isPaused: false, isConvoyMode: false };
function getBasics(): RideBasics {
  const { isActive, isPaused: paused, isConvoyMode } = rideState;
  if (basics.isActive !== isActive || basics.isPaused !== paused || basics.isConvoyMode !== isConvoyMode) basics = { isActive, isPaused: paused, isConvoyMode };
  return basics;
}

/**
 * Read-only: whether a ride is on, paused, with a convoy. For anything that
 * only needs that: `useActiveRide` redraws with every sensor reading (the map
 * did, ten to twenty times a second, all ride long).
 */
export const useRideBasics = () => useSyncExternalStore(subscribe, getBasics, getBasics);

/**
 * A sensor reading put into the ride without telling every screen: whoever shows
 * the sensor is already being redrawn by it, and the rest (a fix or the clock
 * redraws them within the second) have no use for it. Twice the redraws otherwise.
 */
function quietly(patch: Partial<ActiveRideState>) {
  rideState = { ...rideState, ...patch };
  persistState(rideState);
}

/** The lean, ten times a second (useLeanAngle's `onSample`). */
export function recordLean(currentLean: number) {
  if (!rideState.isActive || isPaused) return;
  // Kept for the next fix.
  currentLeanAngle = currentLean;
  const now = Date.now();
  if (now - lastLeanSampleTime >= LEAN_SAMPLE_INTERVAL - SAMPLE_JITTER_MS) {
    lastLeanSampleTime = now;
    // Appended in place: only the receipt and history read the samples, at the end of the
    // ride, and copying a 10Hz array that grows all ride long on every sample adds up.
    rideState.leanSamples.push({ angle: currentLean, timestamp: now });
  }
  const held = heldLean(currentLean, rideState.currentSpeed, now);
  const left = held < 0 ? Math.max(rideState.maxLeanLeft, -held) : rideState.maxLeanLeft;
  const right = held > 0 ? Math.max(rideState.maxLeanRight, held) : rideState.maxLeanRight;
  if (left !== rideState.maxLeanLeft || right !== rideState.maxLeanRight) setRideState((prev) => ({ ...prev, currentLean, maxLeanLeft: left, maxLeanRight: right }));
  else if (currentLean !== rideState.currentLean) quietly({ currentLean });
}

/**
 * The lean bar zeroed: what it read before was off by the mount's tilt, so the ride's max lean
 * starts again, and the bar's "max 0°" is how the rider sees it took (no toast, nothing moves).
 */
export function zeroMaxLean() {
  if (!rideState.isActive) return;
  setRideState((prev) => ({ ...prev, maxLeanLeft: 0, maxLeanRight: 0 }));
}

/** The G, at 10Hz at most (useGForce's `onSample`). */
export function recordG(g: number) {
  if (!rideState.isActive || isPaused) return;
  const now = Date.now();
  if (now - lastGForceSampleTime < GFORCE_SAMPLE_INTERVAL - SAMPLE_JITTER_MS) return;
  lastGForceSampleTime = now;
  rideState.gForceSamples.push({ g, timestamp: now }); // in place, as for lean above
}

export function useActiveRide(convoyId?: string | null) {
  const { addRide } = useRideHistory();
  const state = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const addRideRef = useRef(addRide);
  addRideRef.current = addRide;

  // Resume GPS tracking if we have an active ride from restored state
  useEffect(() => {
    if (state.isActive && !state.isPaused && !hasRestoredGps && watchId === null) {
      console.log('[Ride] Resuming GPS tracking for restored ride');
      hasRestoredGps = true;
      
      // Restore rideStartedAtMs from startedAt if not set
      if (!rideStartedAtMs && state.startedAt) {
        rideStartedAtMs = new Date(state.startedAt).getTime();
      }
      
      // Start GPS tracking
      startGpsWatch();
      
      runRideClock();

      // Start convoy sync if in convoy mode
      if (state.isConvoyMode && convoyId && !convoySyncTimeout) {
        currentConvoyId = convoyId;
        console.log('[Convoy] Resuming stats sync for convoy:', convoyId);
        startConvoySync();
      }

      // Resume world sync
      if (!worldSyncTimeout) startWorldSync();

      // Abandoned-ride safety net
      startRideWatchdog();
    }
  }, [state.isActive, state.isPaused, state.isConvoyMode, state.startedAt, convoyId]);

  const startRide = useCallback((isConvoyMode: boolean = false, activeConvoyId?: string | null) => {
    if (!navigator.geolocation) {
      console.error('Geolocation not supported');
      return false;
    }

    const startedAt = new Date().toISOString();
    rideStartedAtMs = Date.now();
    smoothedSpeed = 0;
    speedFilter.limits = speedLimitsFor(getExperience().vehicles[0]);
    speedFilter.reset();
    lastPosition = null;
    odometer.reset();
    currentConvoyId = activeConvoyId || convoyId || null;
    isPaused = false;
    totalPausedTime = 0;
    stationaryTimeSeconds = 0; // Reset stationary tracking
    lastStationaryCheck = null;
    pausedAtMs = null;
    stationaryCount = 0; // Reset battery optimization counter
    hasRestoredGps = true; // Mark as handled so restoration effect doesn't double-start
    clearChunks();
    resetInactivityTracking();

    setRideState(() => ({
      isActive: true,
      startedAt,
      isConvoyMode,
      isPaused: false,
      currentSpeed: 0,
      maxSpeed: 0,
      currentLean: 0,
      maxLeanLeft: 0,
      maxLeanRight: 0,
      maxGForce: 0,
      gEnvelope: undefined,
      gMax: undefined,
      distance: 0,
      duration: 0,
      gpsPoints: [],
      leanSamples: [],
      gForceSamples: [],
      gpsStatus: { accuracy: null, lastUpdate: null, source: 'none' },
      inactivityTimedOut: false,
    }));

    // Start convoy sync if in convoy mode
    if (isConvoyMode && currentConvoyId) {
      console.log('[Convoy] Starting stats sync for convoy:', currentConvoyId);
      startConvoySync();
    }

    // World location sync (convoy + solo, gated by blacktopWorldEnabled setting)
    startWorldSync();
    syncWorldLocation().catch(() => {});

    // Start GPS tracking using helper
    startGpsWatch();

    // Abandoned-ride safety net (idle pause -> auto-end + save)
    startRideWatchdog();


    runRideClock();

    // The anonymous tally of rides started (lib/usage.ts): a number, nothing about this ride.
    void countUsage(isConvoyMode ? 'ride_convoy' : 'ride');
    return true;
  }, [convoyId]);

  const endRide = useCallback(async (): Promise<string | null> => {
    // Stop GPS tracking using helper
    stopGpsWatch(); // Don't await - non-blocking
    stopRideWatchdog();

    // Stop duration counter
    if (durationInterval) {
      clearInterval(durationInterval);
      durationInterval = null;
    }

    // Stop convoy sync schedule
    stopConvoySync();

    // Final sync in background (non-blocking)
    if (currentConvoyId) {
      syncConvoyStats().catch(err => console.warn('[Convoy] Final sync error:', err));
    }
    currentConvoyId = null;

    // Stop world sync and remove this rider from the live count
    stopWorldSync();
    clearWorldLocation().catch(() => {});

    // Save the ride
    const currentState = rideState;
    const nowIso = new Date().toISOString();
    // Use the already-calculated duration from state (which correctly excludes paused time)
    // Fallback to wall-clock calculation minus paused time if state duration is 0
    const finalDuration = currentState.duration > 0 
      ? currentState.duration 
      : rideStartedAtMs
        ? Math.max(0, Math.floor((Date.now() - rideStartedAtMs - totalPausedTime) / 1000))
        : 0;
    // A ride that lasted is counted as finished (the anonymous tally again).
    if (finalDuration >= 120) void countUsage('ride_done');

    let savedRideId: string | null = null;

    // Free the persisted active-ride snapshot before writing history. Long
    // rides can be bulky; keeping both copies during save can exceed mobile
    // storage limits even when the final history receipt would fit.
    try {
      localStorage.removeItem(RIDE_STATE_KEY);
    } catch {
      console.warn('[Ride] Failed to clear active ride snapshot before save');
    }
    clearChunks();

    // Guard against accidental/rapid-fire start-stop sessions corrupting
    // garage stats, odometer rollups, and trading-card XP. Anything shorter
    // than MIN_RIDE_DURATION_SEC or MIN_RIDE_DISTANCE_MI is dropped before it
    // ever touches local storage so no receipt, no stats write, no card
    // recalculation happens.
    const MIN_RIDE_DURATION_SEC = 60;
    const MIN_RIDE_DISTANCE_MI = 0.09;
    const speedEstimatedDistance = estimateDistanceFromSpeedSamples(currentState.gpsPoints);
    const finalDistance = Math.max(currentState.distance, speedEstimatedDistance);
    const hasMovementEvidence = currentState.maxSpeed >= MIN_MOVING_SPEED_FOR_SAVE_MPH && currentState.gpsPoints.length >= 2;
    const isValidRide =
      !!currentState.startedAt &&
      finalDuration >= MIN_RIDE_DURATION_SEC &&
      (finalDistance >= MIN_RIDE_DISTANCE_MI || hasMovementEvidence);

    if (isValidRide) {
      const rideId = crypto.randomUUID();
      const bikeId = getActiveBikeIdSnapshot() ?? undefined;
      const track = takePendingTrackReceipt();
      // A leg (or part of one) of a trip: the trip remembers this ride, and the ride its legs.
      const trip = takeTripLeg(rideId);
      const ride: RideSession = {
        id: rideId,
        startedAt: currentState.startedAt!,
        endedAt: nowIso,
        isConvoyRide: currentState.isConvoyMode,
        distance: finalDistance,
        duration: finalDuration,
        averageSpeed: finalDuration > 0 ? (finalDistance / (finalDuration / 3600)) : 0,
        maxSpeed: currentState.maxSpeed,
        maxLeanLeft: currentState.maxLeanLeft,
        maxLeanRight: currentState.maxLeanRight,
        maxGForce: currentState.maxGForce > 0 ? currentState.maxGForce : undefined,
        gpsPoints: currentState.gpsPoints,
        leanSamples: currentState.leanSamples,
        gForceSamples: currentState.gForceSamples,
        gEnvelope: currentState.gEnvelope?.some((v) => v > 0) ? currentState.gEnvelope : undefined,
        gMax: currentState.gMax,
        bikeId,
        track,
        trip,
        // Kept from Burn trips: convoy rides and the legs of a saved route's trip. Solo rides burn as set.
        starred: currentState.isConvoyMode || !!(trip && getTrip(trip.tripId)?.routeId) || undefined,
        // Track Day: 3 Speed Demon per dog tag collected on the board.
        earnedBadges: track?.badges?.length ? track.badges : undefined,
      };
      // A guest (features/guest) keeps nothing: the receipt is shown at the end, the ride goes.
      const guest = isGuest();
      const convoyWith = takeConvoyReplay(guest ? null : rideId, currentState.gpsPoints);
      if (convoyWith.length) ride.convoyWith = convoyWith;
      if (guest) setGuestReceipt(guestReceiptOf(ride));
      const didSaveRide = guest || addRideRef.current(ride);
      if (guest) {
        // Nothing saved, nothing to say.
      } else if (didSaveRide) {
        savedRideId = rideId;
      } else {
        toast.error(tr("Ride could not be saved"), {
          description: tr("Device storage is full. Burn old data or remove large ride photos, then try again."),
        });
      }
    } else if (currentState.startedAt) {
      // Not saved (too short): its trip lets go of it; legs it reached still count.
      takeTripLeg(null);
      takeConvoyReplay(null, []);
      console.log('[Ride] Discarded invalid session', {
        duration: finalDuration,
        distance: currentState.distance,
        speedEstimatedDistance,
      });
      const tooShort = finalDuration < MIN_RIDE_DURATION_SEC;
      const tooFar = finalDistance < MIN_RIDE_DISTANCE_MI && !hasMovementEvidence;
      // The floor and the ride, in the rider's units ("0.1 mi" is about 150 m).
      const metric = currentUnits().distance === 'km';
      const floor = metric ? metresText(150) : tr("{0} mi", [(Math.round(MIN_RIDE_DISTANCE_MI * 10) / 10).toString()]);
      const ridden = metric ? metresText(finalDistance * 1609.344, 2) : tr("{0} mi", [finalDistance.toFixed(2)]);
      toast.info(tr("Ride not saved"), {
        description: tooShort && tooFar
          ? tr("Rides under 1 min and {0} are discarded.", [floor])
          : tooShort
            ? tr("Ride was under 1 minute ({0}s) — not saved.", [finalDuration])
            : tr("Ride was under {0} ({1}) — not saved.", [floor, ridden]),
      });
    }

    rideStartedAtMs = null;
    resetInactivityTracking();

    setRideState(() => ({
      isActive: false,
      startedAt: null,
      isConvoyMode: false,
      isPaused: false,
      currentSpeed: 0,
      maxSpeed: 0,
      currentLean: 0,
      maxLeanLeft: 0,
      maxLeanRight: 0,
      maxGForce: 0,
      gEnvelope: undefined,
      gMax: undefined,
      distance: 0,
      duration: 0,
      gpsPoints: [],
      leanSamples: [],
      gForceSamples: [],
      gpsStatus: { accuracy: null, lastUpdate: null, source: 'none' },
      inactivityTimedOut: false,
    }));

    return savedRideId;
  }, []);

  // Let the module-level watchdog end + save an abandoned ride.
  autoEndRide = endRide;



  const setRidePaused = useCallback((paused: boolean) => setActiveRidePaused(paused), []);

  // Update lean angle during ride (called from components using useLeanAngle)
  // The sensor's own maximum (the last two arguments) is no longer used: picking the phone up or
  // turning it set it. A ride's max lean is now only what heldLean() lets through.
  const updateLeanAngle = useCallback((currentLean: number, _maxLeanLeft?: number, _maxLeanRight?: number) => recordLean(currentLean), []);

  // Update G-force during ride (called from components using useGForce)
  const updateGForce = useCallback((currentG: number, maxG: number, vector?: { envelope: number[]; max: GMax }) => {
    if (!rideState.isActive || isPaused) return;
    recordG(currentG);
    const merged = vector && rideState.gEnvelope && rideState.gMax ? mergeGVector({ envelope: rideState.gEnvelope, max: rideState.gMax }, vector) : vector;
    // Friction circle: merged, so a restored ride (the sensor starting from zero again) keeps what it had before.
    quietly(merged ? { maxGForce: Math.max(rideState.maxGForce, maxG), gEnvelope: merged.envelope, gMax: merged.max } : { maxGForce: Math.max(rideState.maxGForce, maxG) });
  }, []);

  return {
    rideState: state,
    startRide,
    endRide,
    setRidePaused,
    updateLeanAngle,
    updateGForce,
  };
}
