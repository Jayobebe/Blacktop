import { useSyncExternalStore } from 'react';
import { Capacitor } from '@capacitor/core';
import { supabase } from '@/integrations/supabase/client';
import { whenPwaCleanedUp } from '@/pwa';
import { isDemoModeActive } from '@/lib/demoMode';
import { getCrewCode, getCrews } from '@/features/crew/useCrew';
import { getLanguage, tr } from '@/lib/i18n';
import { keepReminderTexts, reminderId } from './reminderTexts';
import { sessionUser } from '@/lib/sessionUser';
import { kmText } from '@/lib/units';
import { paymentsAvailable } from '@/lib/platform';
import { notify, type InboxKind } from '@/lib/inbox';

const INBOX_KIND: Partial<Record<PushCategory, InboxKind>> = {
  rescue: 'rescue',
  rescue_nearby: 'rescue',
  weather: 'weather',
  card_pickups: 'cards',
  leaderboard: 'crew',
  crew_convoys: 'crew',
  challenges: 'crew',
  maintenance: 'service',
  calendar: 'calendar',
  crew_events: 'calendar',
};
import { nativePermission, nativePushAvailable, nativePushEndpoint, requestNativePermission, unregisterNativePush } from './nativePush';

/**
 * Push notifications (Web Push) for the installed web app.
 *
 * Turning them on (from a tap) asks the browser for permission, registers the
 * notifications worker, subscribes with the server's VAPID key and stores the
 * subscription via `register_push_subscription`. On every launch `syncPush()`
 * re-registers, which keeps the endpoint current and moves the device to
 * whoever is signed in now.
 */

const SW_URL = '/push-sw.js';
const PREF_KEY = 'bt.push.enabled.v1';

const CATEGORIES_KEY = 'bt.push.categories.v1';
const LOCATION_KEY = 'bt.push.location.v1';

/** Kinds of notification a device can switch on or off (ids match send-push). */
const CATEGORY_DEFS = [
  { id: 'rescue', label: tr("Rescue calls"), desc: tr("A convoy or crew mate calls for rescue, with where they are") },
  { id: 'rescue_nearby', label: tr("Riders near me who need help"), get desc() { return tr("Another rider close by calls for rescue. Keeps this phone’s rough area (about {0}) on the server", [kmText(11)]); } },
  { id: 'weather', label: tr("Heavy weather"), desc: tr("Storms, heavy rain, snow or strong winds heading to your area") },
  { id: 'timeattack', label: tr("Track records"), desc: tr("Someone beats your lap time on a circuit leaderboard") },
  { id: 'card_pickups', label: tr("Card pickups"), desc: tr("Someone picks up a card you dropped") },
  { id: 'leaderboard', label: tr("Crew leaderboard"), desc: tr("A crew mate passes you on the crew board") },
  { id: 'crew_convoys', label: tr("Crew convoys"), desc: tr("A crew mate opens an unlocked convoy you can join") },
  { id: 'challenges', label: tr("Crew challenges"), desc: tr("Targets hit, weekly and monthly results, and a 5-days-left nudge") },
  { id: 'maintenance', label: tr("Maintenance"), desc: tr("Service items coming due or overdue") },
  { id: 'calendar', label: tr("Calendar"), desc: tr("Your plans and reminders on the Blacktop Calendar") },
  { id: 'crew_events', label: tr("Crew plans"), desc: tr("A crew mate plans a ride or a meet, and the evening before one you're going to") },
] as const;

export type PushCategory = (typeof CATEGORY_DEFS)[number]['id'] | 'blacktank';
type CategoryDef = { id: PushCategory; label: string; desc: string };
/** Blacktank is a crypto feature: only in the Nimiq Pay mini app (paymentsAvailable); the store build doesn't carry it. */
const TANK_DEFS: CategoryDef[] = __STORE_BUILD__ ? [] : [{ id: 'blacktank', label: tr("Blacktank"), desc: tr("Requests to vote on, approvals, chip-ins and payouts") }];
export const PUSH_CATEGORY_DEFS: CategoryDef[] = [...CATEGORY_DEFS.slice(0, 3), ...(paymentsAvailable() ? TANK_DEFS : []), ...CATEGORY_DEFS.slice(3)];
const ALL_CATEGORIES = PUSH_CATEGORY_DEFS.map((d) => d.id) as PushCategory[];

function readCategories(): PushCategory[] {
  try {
    const raw = localStorage.getItem(CATEGORIES_KEY);
    if (!raw) return ALL_CATEGORIES;
    const saved = JSON.parse(raw) as string[];
    return ALL_CATEGORIES.filter((c) => saved.includes(c));
  } catch {
    return ALL_CATEGORIES;
  }
}

export type PushSupport =
  | 'supported'
  | 'needs-install' // iPhone / iPad: only works from the Home Screen app
  | 'in-frame' // an embedded preview can't ask for permission
  | 'native-app' // the native app, built without native push (lib/nativePush)
  | 'unsupported';

export interface PushState {
  support: PushSupport;
  permission: NotificationPermission | 'unsupported';
  enabled: boolean;
  busy: boolean;
  error: string | null;
  /** Which kinds of notification this device wants. */
  categories: PushCategory[];
}

function isIOS() {
  const ua = navigator.userAgent;
  // iPadOS reports itself as a Mac; touch support gives it away.
  return /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

function isStandalone() {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function inFrame() {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function detectSupport(): PushSupport {
  if (typeof window === 'undefined') return 'unsupported';
  // The native app uses the phone's own push (lib/nativePush) when it's built in.
  if (Capacitor.isNativePlatform()) return nativePushAvailable() ? 'supported' : 'native-app';
  if (inFrame()) return 'in-frame';
  const apis = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  if (isIOS() && !isStandalone()) return 'needs-install';
  return apis ? 'supported' : 'unsupported';
}

function readPref(): boolean {
  try {
    return localStorage.getItem(PREF_KEY) === '1';
  } catch {
    return false;
  }
}

function writePref(on: boolean) {
  try {
    if (on) localStorage.setItem(PREF_KEY, '1');
    else localStorage.removeItem(PREF_KEY);
  } catch {
    /* storage unavailable: the subscription itself still works */
  }
}

let state: PushState = {
  support: detectSupport(),
  permission: typeof Notification !== 'undefined' ? Notification.permission : 'unsupported',
  enabled: false,
  busy: false,
  error: null,
  categories: readCategories(),
};
const listeners = new Set<() => void>();

function set(patch: Partial<PushState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export function usePush(): PushState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => state,
  );
}

export function getPushState() {
  return state;
}

/** Re-reads the browser permission (e.g. after the rider changed it in phone settings). */
export function refreshPushPermission() {
  if (nativePushAvailable()) {
    void nativePermission().then((permission) => permission !== state.permission && set({ permission })).catch(() => {});
    return;
  }
  if (typeof Notification === 'undefined') return;
  if (Notification.permission !== state.permission) set({ permission: Notification.permission });
}

// ── plumbing ────────────────────────────────────────────────────────────────

async function registerWorker(): Promise<ServiceWorkerRegistration> {
  await whenPwaCleanedUp();
  const reg = await navigator.serviceWorker.register(SW_URL, { scope: '/' });
  if (reg.active) return reg;
  return navigator.serviceWorker.ready;
}

function base64UrlToBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64url.length + 3) % 4);
  const bin = atob(b64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

function sameKey(a: ArrayBuffer | null | undefined, b: Uint8Array) {
  if (!a) return false;
  const x = new Uint8Array(a);
  return x.length === b.length && x.every((v, i) => v === b[i]);
}

class PushSetupError extends Error {}

const SETTINGS_KEY = 'blacktop-settings';

/** The rider's units from Settings (miles / mph when unset), sent with the registration. */
export function pushUnits(): { distance: 'miles' | 'km'; speed: 'mph' | 'kph' } {
  try {
    const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') as { distanceUnit?: string; speedUnit?: string };
    return { distance: s.distanceUnit === 'km' ? 'km' : 'miles', speed: s.speedUnit === 'kph' ? 'kph' : 'mph' };
  } catch {
    return { distance: 'miles', speed: 'mph' };
  }
}

// ── weather location ────────────────────────────────────────────────────────
// Only ever sent rounded (the server keeps 0.1°, about 11 km). Comes from the
// end of the last ride when there is one, otherwise a quick low-accuracy fix,
// and never triggers a location prompt in the background.

interface KnownLocation {
  lat: number;
  lng: number;
  at: number;
}

function readLocation(): KnownLocation | null {
  try {
    const l = JSON.parse(localStorage.getItem(LOCATION_KEY) || 'null') as KnownLocation | null;
    return l && Number.isFinite(l.lat) && Number.isFinite(l.lng) ? l : null;
  } catch {
    return null;
  }
}

/** Remembers where the rider last was (e.g. the end of a ride) for weather alerts. */
export function rememberPushLocation(lat: number, lng: number, at = Date.now()) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
  const known = readLocation();
  if (known && known.at >= at) return;
  try {
    localStorage.setItem(LOCATION_KEY, JSON.stringify({ lat: Math.round(lat * 100) / 100, lng: Math.round(lng * 100) / 100, at }));
  } catch {
    /* not fatal */
  }
}

async function weatherLocation(): Promise<{ lat: number; lng: number } | null> {
  const known = readLocation();
  if (known && Date.now() - known.at < 6 * 3600000) return known;
  if (!navigator.geolocation || !navigator.permissions?.query) return known;
  try {
    const perm = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
    if (perm.state !== 'granted') return known;
  } catch {
    return known;
  }
  const fix = await new Promise<{ lat: number; lng: number } | null>((resolve) =>
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: false, maximumAge: 30 * 60000, timeout: 8000 },
    ),
  );
  if (fix) rememberPushLocation(fix.lat, fix.lng);
  return fix ?? known;
}

async function ensureSession() {
  const { data } = await supabase.auth.getSession();
  if (data.session) return;
  const { error } = await supabase.auth.signInAnonymously();
  if (error) throw new PushSetupError(tr("Couldn't sign in to Blacktop ({0}). Check your connection and try again.", [error.message]));
}

async function serverPublicKey(): Promise<string> {
  const { data, error } = await supabase.functions.invoke('send-push', { body: { action: 'config' } });
  if (error || !data?.publicKey) {
    const ctx = (error as { context?: unknown } | null)?.context;
    const status = ctx instanceof Response ? ctx.status : undefined;
    if (status === 503 || status === 404) {
      throw new PushSetupError(tr("Notifications aren't switched on for Blacktop's server yet."));
    }
    // Say what failed, so a screenshot is enough to diagnose it.
    const detail = status ? `error ${status}` : error ? error.name || 'network error' : 'no key returned';
    throw new PushSetupError(tr("Couldn't reach Blacktop's notification server ({0}). Check your connection and try again.", [detail]));
  }
  return String(data.publicKey);
}

/** Subscribes this device (re-using a valid existing subscription) and stores it server-side. */
async function subscribeAndRegister(reg: ServiceWorkerRegistration) {
  await ensureSession();
  const key = base64UrlToBytes(await serverPublicKey());
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub.options.applicationServerKey, key)) {
    // The server's keys changed: the old subscription can't be used any more.
    await sub.unsubscribe().catch(() => {});
    sub = null;
  }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });

  const json = sub.toJSON();
  await registerDevice(sub.endpoint, json.keys?.p256dh ?? '', json.keys?.auth ?? '');
}

/** The native app: the phone's push token stands in for the subscription (no keys). */
async function registerNative() {
  await ensureSession();
  let endpoint: string;
  try {
    endpoint = await nativePushEndpoint();
  } catch (e) {
    throw new PushSetupError(tr("Couldn't set up notifications on this phone ({0}). Try again in a moment.", [String((e as Error)?.message ?? e)]));
  }
  await registerDevice(endpoint, 'native', 'native');
}

const REGISTERED_KEY = 'bt.push.registered.v1';
const REREGISTER_MS = 24 * 3600_000;

/**
 * Stores this device server-side with its switches, crews and rough area.
 * The app calls this on every launch, after rides and on every change; when
 * nothing in it has changed since the last time the server took it (within a
 * day, so the server still hears the device is alive), the call is skipped.
 */
async function registerDevice(endpoint: string, p256dh: string, auth: string) {
  // Rough area (to ~11 km) for weather alerts and for helping nearby riders.
  const loc = state.categories.includes('weather') || state.categories.includes('rescue_nearby') ? await weatherLocation() : null;
  const base = {
    _endpoint: endpoint,
    _p256dh: p256dh,
    _auth: auth,
    _categories: state.categories,
    _user_agent: null, // nothing ever read it (an older server's function still takes the parameter)
    _crew_code: getCrewCode(),
    // To 0.1°, as the server keeps it: rounded here, so nothing finer is sent.
    _lat: loc ? Math.round(loc.lat * 10) / 10 : null,
    _lng: loc ? Math.round(loc.lng * 10) / 10 : null,
  };
  // Every crew this rider is in, and their own name for each (crew
  // notifications start with it). A server from before several crews doesn't
  // know these parameters (PGRST202): then just the active crew, as before.
  const crews = getCrews();
  const withCrews = {
    ...base,
    _crew_codes: crews.map((c) => c.code),
    // Only names the rider chose; the server says "Crew CODE" for the rest.
    _crew_names: Object.fromEntries(crews.filter((c) => c.custom).map((c) => [c.code, c.name])),
  };
  // The rider's units, so crew scores and wind gusts arrive in them. A server
  // without these parameters yet (PGRST202) gets the call without them.
  const units = pushUnits();
  // The app's language, so every notification arrives in it (send-push/i18n.ts). A server
  // without the parameter yet (PGRST202) gets the call without it, as with the units.
  const language = getLanguage();
  // The area as the server keeps it (to 0.1°), so a phone moving about town doesn't count as a change.
  const sent = JSON.stringify({ ...withCrews, _lat: loc ? Math.round(loc.lat * 10) : null, _lng: loc ? Math.round(loc.lng * 10) : null, _user_agent: undefined, units, language, who: (await sessionUser())?.id ?? null });
  try {
    const last = JSON.parse(localStorage.getItem(REGISTERED_KEY) || 'null') as { sent: string; at: number } | null;
    if (last && last.sent === sent && Date.now() - last.at < REREGISTER_MS) return;
  } catch { /* ask the server */ }
  const withUnits = { ...withCrews, _distance_unit: units.distance, _speed_unit: units.speed };
  let { error } = await supabase.rpc('register_push_subscription' as never, { ...withUnits, _language: language } as never);
  if (error?.code === 'PGRST202') ({ error } = await supabase.rpc('register_push_subscription' as never, withUnits as never));
  if (error?.code === 'PGRST202') ({ error } = await supabase.rpc('register_push_subscription' as never, withCrews as never));
  if (error?.code === 'PGRST202') ({ error } = await supabase.rpc('register_push_subscription' as never, base as never));
  if (error) throw new PushSetupError(tr("Couldn't register this device ({0}). Try again in a moment.", [error.code || error.message]));
  try { localStorage.setItem(REGISTERED_KEY, JSON.stringify({ sent, at: Date.now() })); } catch { /* asks again next time */ }
}

function message(err: unknown) {
  return err instanceof PushSetupError ? err.message : tr("Something went wrong turning notifications on.");
}

// ── actions ─────────────────────────────────────────────────────────────────

/** Turns notifications on. Call straight from a tap (browsers require it). */
export async function enablePush(): Promise<boolean> {
  if (state.support !== 'supported' || state.busy) return false;
  set({ busy: true, error: null });
  if (nativePushAvailable()) {
    try {
      const permission = await requestNativePermission();
      set({ permission });
      if (permission !== 'granted') {
        set({ busy: false, enabled: false });
        return false;
      }
      writePref(true);
      await registerNative();
      set({ enabled: true, busy: false });
      return true;
    } catch (err) {
      console.warn('[Push] native enable failed', err);
      set({ busy: false, enabled: false, error: message(err) });
      return false;
    }
  }
  try {
    // Ask first, before any other await, so the tap still counts as the gesture.
    const permission = await Notification.requestPermission();
    set({ permission });
    if (permission !== 'granted') {
      set({ busy: false, enabled: false });
      return false;
    }
    // Remember the choice now: if the server isn't reachable yet, every
    // launch retries (syncPush) until the device is registered.
    writePref(true);
    const reg = await registerWorker();
    await subscribeAndRegister(reg);
    set({ enabled: true, busy: false });
    return true;
  } catch (err) {
    console.warn('[Push] enable failed', err);
    set({ busy: false, enabled: false, error: message(err) });
    return false;
  }
}

/** Turns notifications off on this device (also used by the Burn button). */
export async function disablePush(): Promise<void> {
  try { localStorage.removeItem(REGISTERED_KEY); } catch { /* nothing kept */ }
  writePref(false);
  set({ busy: true, error: null });
  try {
    if (nativePushAvailable()) {
      const endpoint = await nativePushEndpoint().catch(() => null);
      if (endpoint) {
        for (const kind of ['maintenance', 'calendar']) {
          await supabase.rpc('set_push_reminders' as never, { _category: kind, _reminders: [] } as never);
          delete lastReminders[kind];
        }
        await supabase.rpc('unregister_push_subscription' as never, { _endpoint: endpoint } as never);
      }
      await unregisterNativePush();
    } else if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration('/');
      const sub = await reg?.pushManager?.getSubscription();
      if (sub) {
        for (const kind of ['maintenance', 'calendar']) {
          await supabase.rpc('set_push_reminders' as never, { _category: kind, _reminders: [] } as never);
          delete lastReminders[kind];
        }
        await supabase.rpc('unregister_push_subscription' as never, { _endpoint: sub.endpoint } as never);
        await sub.unsubscribe().catch(() => {});
      }
    }
  } catch (err) {
    console.warn('[Push] disable failed', err);
  } finally {
    set({ enabled: false, busy: false });
  }
}

/** On launch: keep this device's subscription current if notifications are on. */
export async function syncPush(): Promise<void> {
  const support = detectSupport();
  if (nativePushAvailable()) {
    const permission = await nativePermission().catch(() => 'default' as NotificationPermission);
    set({ support, permission });
    if (!readPref()) return;
    if (permission !== 'granted') {
      set({ enabled: false });
      return;
    }
    try {
      await registerNative();
      set({ enabled: true, error: null });
    } catch (err) {
      console.warn('[Push] native sync failed', err);
      set({ enabled: false });
    }
    return;
  }
  const permission = typeof Notification !== 'undefined' ? Notification.permission : 'unsupported';
  set({ support, permission });
  if (!readPref() || support !== 'supported') return;
  if (permission !== 'granted') {
    // Permission was withdrawn in the browser / phone settings.
    set({ enabled: false });
    return;
  }
  try {
    const reg = await registerWorker();
    await subscribeAndRegister(reg);
    set({ enabled: true, error: null });
  } catch (err) {
    console.warn('[Push] sync failed', err);
    // Not registered yet; the next launch (or the Settings switch) retries.
    set({ enabled: false });
  }
}

/** Sends a test notification to this rider's devices (optionally 10 s later). */
export async function sendTestPush(delayed = false): Promise<{ ok: boolean; message: string }> {
  const { data, error } = await supabase.functions.invoke('send-push', { body: { action: 'test', delayed } });
  if (error) {
    const status = (error as { context?: Response }).context?.status;
    if (status === 429) return { ok: false, message: tr("Too many tests. Try again in a few minutes.") };
    if (status === 503) return { ok: false, message: tr("Notifications aren't switched on for Blacktop's server yet.") };
    return { ok: false, message: tr("Could not send a test notification.") };
  }
  if (!data?.devices) return { ok: false, message: tr("This device isn't registered. Turn notifications off and on again.") };
  if (data.queued) return { ok: true, message: tr("Close Blacktop or lock your phone now. It arrives in about 10 seconds.") };
  if (!data.sent) return { ok: false, message: tr("The push service refused it. Turn notifications off and on again.") };
  return { ok: true, message: tr("Sent. It should appear in a moment.") };
}

// ── per-kind switches ───────────────────────────────────────────────────────

let resyncTimer: number | null = null;

/** Re-registers soon (debounced) so the server has the latest switches / crew / location. */
export function schedulePushResync(delayMs = 800) {
  if (!readPref()) return;
  if (resyncTimer) window.clearTimeout(resyncTimer);
  resyncTimer = window.setTimeout(() => {
    resyncTimer = null;
    void syncPush();
  }, delayMs);
}

export function setPushCategory(id: PushCategory, on: boolean) {
  const next = on ? [...new Set([...state.categories, id])] : state.categories.filter((c) => c !== id);
  const ordered = ALL_CATEGORIES.filter((c) => next.includes(c));
  try {
    localStorage.setItem(CATEGORIES_KEY, JSON.stringify(ordered));
  } catch {
    /* not fatal */
  }
  set({ categories: ordered });
  schedulePushResync();
}

export function wantsPush(id: PushCategory) {
  return state.enabled && state.permission === 'granted' && state.categories.includes(id);
}

// ── sending ─────────────────────────────────────────────────────────────────

export interface RescueNotice {
  convoyId?: string | null;
  /** Crew to tell: left out = all this rider's crews; null = don't tell the crews. */
  crewCode?: string | null;
  lat: number;
  lng: number;
  /** Fired by crash detection rather than the rider. */
  auto?: boolean;
  /** Also reach opted-in riders within this many km. */
  nearbyKm?: number | null;
}

const crewFor = (code: string | null | undefined) => (code === undefined ? getCrewCode() : code);
/** Every crew to tell (a server from before several crews reads only `crewCode`, the active one). */
const crewsFor = (code: string | null | undefined) => (code === undefined ? getCrews().map((c) => c.code) : code ? [code] : []);

/** Tells this rider's convoy and crew they need rescue. Works even with notifications off here. `failed`: it never got there (no signal, or the server refused), which isn't the same as nobody to tell. */
export async function notifyRescue(n: RescueNotice): Promise<{ sent: number; failed?: boolean }> {
  if (isDemoModeActive()) return { sent: 0 };
  try {
    await ensureSession();
    const { data, error } = await supabase.functions.invoke('send-push', {
      body: { action: 'rescue', convoyId: n.convoyId ?? null, crewCode: crewFor(n.crewCode), crewCodes: crewsFor(n.crewCode), lat: n.lat, lng: n.lng, auto: !!n.auto, nearbyKm: n.nearbyKm ?? null },
    });
    return error ? { sent: 0, failed: true } : { sent: Number(data?.sent) || 0 };
  } catch {
    return { sent: 0, failed: true };
  }
}

/** False when it didn't get there. */
export async function notifyRescueCancel(n: Omit<RescueNotice, 'lat' | 'lng' | 'auto'> & { lat?: number; lng?: number } = {}): Promise<boolean> {
  if (isDemoModeActive()) return true;
  try {
    const { error } = await supabase.functions.invoke('send-push', {
      body: { action: 'rescue_cancel', convoyId: n.convoyId ?? null, crewCode: crewFor(n.crewCode), crewCodes: crewsFor(n.crewCode), nearbyKm: n.nearbyKm ?? null, lat: n.lat ?? null, lng: n.lng ?? null },
    });
    return !error;
  } catch {
    return false;
  }
}

let lastNudge = 0;

/**
 * Asks the server to send anything the database just queued. The database
 * normally does this itself; this is the fallback when it can't.
 */
export function nudgePush() {
  if (isDemoModeActive() || Date.now() - lastNudge < 3000) return;
  lastNudge = Date.now();
  void supabase.functions.invoke('send-push', { body: { action: 'drain' } }).catch(() => {});
}

/** A notification from this phone itself (no server), if the rider wants that kind. */
export async function showLocalNotification(
  kind: PushCategory,
  n: { title: string; body: string; tag?: string; url?: string },
): Promise<void> {
  // Kept in Blacktop Console's notifications whether or not the phone shows it.
  notify({ kind: INBOX_KIND[kind] ?? 'general', title: n.title, body: n.body, url: n.url && n.url !== '/' ? n.url : undefined, ref: n.tag });
  if (!wantsPush(kind) || !('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    await reg?.showNotification(n.title, { body: n.body, icon: '/pwa-192x192.png', tag: n.tag, data: { url: n.url ?? '/' } });
  } catch (err) {
    console.warn('[Push] local notification failed', err);
  }
}

export interface PushReminder {
  key: string;
  title: string;
  body: string;
  url?: string;
  /** ISO time to send it. */
  due_at: string;
}

/** What each kind last sent (kinds are synced separately, so one doesn't hide the other's change). */
const lastReminders: Record<string, string> = {};

/**
 * This rider's upcoming dated reminders of one kind (replacing the old set). The server is told when each is due,
 * by an id that means nothing; what it says stays on the phone, where the push worker reads it (reminderTexts).
 */
export async function syncPushReminders(kind: 'maintenance' | 'calendar', reminders: PushReminder[]): Promise<void> {
  if (isDemoModeActive()) return;
  const list = wantsPush(kind) ? reminders : [];
  const sig = JSON.stringify([kind, list]);
  if (sig === lastReminders[kind]) return;
  try {
    const blind = await Promise.all(
      list.map(async (r) => ({ key: await reminderId(`${kind}:${r.key}`), title: tr("Blacktop reminder"), body: tr("Open Blacktop to see it."), url: kind === 'maintenance' ? '/garage' : '/calendar', due_at: r.due_at })),
    );
    // The words first: a push is never due before the phone can say what it's about.
    await keepReminderTexts(kind, list.map((r, i) => ({ tag: `reminder-${blind[i].key}`, kind, title: r.title, body: r.body, url: r.url ?? blind[i].url })));
    await ensureSession();
    const { error } = await supabase.rpc('set_push_reminders' as never, { _category: kind, _reminders: blind } as never);
    if (!error) lastReminders[kind] = sig;
  } catch {
    /* retried on the next change */
  }
}
