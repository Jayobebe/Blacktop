import { supabase } from '@/integrations/supabase/client';
import { convoyChannel, sayOnConvoyChannel } from '@/lib/convoyChannel';

/**
 * Where everyone in a convoy is and how fast, over the convoy's own private
 * live channel (`convoy-live:<convoy id>`, members only: migration
 * 20261203000000_live_convoys.sql) and nowhere else: until December 2026 every
 * rider wrote it into `convoy_members` every few seconds, so the server held
 * it. Nothing is stored now; a phone keeps the last it heard from each rider
 * while it's in the convoy. Someone joining late, or coming back, asks and every
 * rider's phone answers once.
 */
export interface LiveStats {
  currentSpeed: number;
  /** Null: that rider keeps peaks private (Public Road Privacy), shown as "--". */
  topSpeed: number | null;
  distanceDriven: number;
  stationaryTime: number;
  currentLat: number | null;
  currentLng: number | null;
  /** The way they're going (degrees from north), so other phones can carry their pin on between updates. */
  heading?: number | null;
  /** When this phone heard it (ms). */
  heardAt?: number;
  /** They've agreed to be in the convoy's replays (ride/lib/convoyReplay). */
  replay?: boolean;
  /** They've agreed to be on a convoy mate's family map (features/follow). */
  family?: boolean;
}

interface Wire {
  u: string;
  s: number;
  t: number | null;
  d: number;
  w: number;
  lat: number | null;
  lng: number | null;
  /** Heading; not sent by apps before 2026-12-29. */
  h?: number | null;
  /** 1: may be kept for a convoy replay. */
  k?: 1;
  /** 1: may be shown to a convoy mate's family. */
  f?: 1;
}

/** A channel dropped and picked straight up again (ride screen to lobby) is the same one. */
const LINGER_MS = 5000;
/** Answers to a newcomer are spread out, and at most this often. */
const ANSWER_MIN_MS = 3000;
const ANSWER_SPREAD_MS = 1200;

let channel: ReturnType<typeof supabase.channel> | null = null;
let channelConvoy: string | null = null;
let joined = false;
let holders = 0;
let lingerTimer: ReturnType<typeof setTimeout> | null = null;
let lastAnswer = 0;
const heard = new Map<string, LiveStats>();

let onStats: ((userId: string, stats: LiveStats) => void) | null = null;
let onAsked: (() => void) | null = null;

/** The convoy store: each rider's figures as they arrive. */
export function setConvoyLiveListener(fn: (userId: string, stats: LiveStats) => void) {
  onStats = fn;
}
let onHeard: ((userId: string, stats: LiveStats) => void) | null = null;
/** Convoy replay: every other rider's figures as they arrive. */
export function setConvoyHeardListener(fn: (userId: string, stats: LiveStats) => void) {
  onHeard = fn;
}
/** The ride: somebody has just arrived and needs to be told where this rider is. */
export function setConvoyLiveAnswer(fn: () => void) {
  onAsked = fn;
}
let onMaybeOver: (() => void) | null = null;
/** The convoy store: the leader says the ride's over, or the channel has turned this phone away. Both want checking. */
export function setConvoyOverListener(fn: () => void) {
  onMaybeOver = fn;
}
/** The leader, once the database has it: the ride's over for everyone. */
export const sayConvoyOver = (convoyId: string) => sayOnConvoyChannel(`convoy-live:${convoyId}`, 'over', {});

/** The last heard from a rider in this convoy. */
export const liveStatsOf = (convoyId: string, userId: string) => (convoyId === channelConvoy ? heard.get(userId) : undefined);

const num = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, v)) : 0);
const coord = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= max ? v : null);

function take(p: Partial<Wire> | null | undefined, own = false) {
  if (!p || typeof p.u !== 'string') return;
  const lat = coord(p.lat, 90);
  const lng = coord(p.lng, 180);
  const before = heard.get(p.u);
  const stats: LiveStats = {
    currentSpeed: num(p.s, 200),
    topSpeed: p.t === null ? null : num(p.t, 200),
    distanceDriven: num(p.d, 1000),
    stationaryTime: num(p.w, 86400),
    // A rider who has lost GPS stays where they were last.
    currentLat: lat !== null && lng !== null ? lat : (before?.currentLat ?? null),
    currentLng: lat !== null && lng !== null ? lng : (before?.currentLng ?? null),
    heading: typeof p.h === 'number' && Number.isFinite(p.h) ? ((p.h % 360) + 360) % 360 : null,
    heardAt: Date.now(),
    replay: p.k === 1,
    family: p.f === 1,
  };
  heard.set(p.u, stats);
  onStats?.(p.u, stats);
  if (!own) onHeard?.(p.u, lat !== null && lng !== null ? stats : { ...stats, currentLat: null, currentLng: null });
}

function close() {
  if (lingerTimer) clearTimeout(lingerTimer);
  lingerTimer = null;
  if (channel) supabase.removeChannel(channel);
  channel = null;
  channelConvoy = null;
  joined = false;
  heard.clear();
}

/** Holds the convoy's live channel open until what's returned is called. */
export function holdConvoyLive(convoyId: string): () => void {
  if (channelConvoy !== convoyId) {
    close();
    holders = 0;
    channelConvoy = convoyId;
    const ch = convoyChannel(`convoy-live:${convoyId}`, { broadcast: { self: false } });
    channel = ch;
    ch.on('broadcast', { event: 'stats' }, ({ payload }) => take(payload as Partial<Wire>))
      .on('broadcast', { event: 'ask' }, () => {
        if (!onAsked || Date.now() - lastAnswer < ANSWER_MIN_MS) return;
        lastAnswer = Date.now();
        setTimeout(() => onAsked?.(), Math.random() * ANSWER_SPREAD_MS);
      })
      .on('broadcast', { event: 'over' }, () => onMaybeOver?.())
      .subscribe((status) => {
        if (channel !== ch) return;
        joined = status === 'SUBSCRIBED';
        // Joined, or joined again after a tunnel: where is everyone?
        if (joined) void ch.send({ type: 'broadcast', event: 'ask', payload: {} });
        else if (status === 'CHANNEL_ERROR') {
          console.warn('[Convoy] Live channel refused or lost');
          onMaybeOver?.();
        }
      });
  }
  if (lingerTimer) clearTimeout(lingerTimer);
  lingerTimer = null;
  holders += 1;
  let released = false;
  return () => {
    if (released || channelConvoy !== convoyId) return;
    released = true;
    holders = Math.max(0, holders - 1);
    if (holders === 0) lingerTimer = setTimeout(close, LINGER_MS);
  };
}

/** This rider's own figures, to the convoy (and to this phone's own member list). */
export function sendConvoyLive(convoyId: string, userId: string, s: LiveStats) {
  if (channelConvoy !== convoyId || !channel) return;
  const payload: Wire = { u: userId, s: s.currentSpeed, t: s.topSpeed, d: s.distanceDriven, w: s.stationaryTime, lat: s.currentLat, lng: s.currentLng, h: s.heading ?? null, ...(s.replay ? { k: 1 as const } : {}), ...(s.family ? { f: 1 as const } : {}) };
  take(payload, true);
  // Not joined, the client would post it over HTTP instead: the next one is seconds away.
  if (joined) void channel.send({ type: 'broadcast', event: 'stats', payload });
}
