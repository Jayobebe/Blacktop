/**
 * A backup of this phone: everything Blacktop keeps in local storage (rides,
 * the garage and logbook, cards, tracks and sessions, badges, stickers, saved
 * places, settings) as one JSON file the rider keeps wherever they like, and
 * can bring back on this phone or another. Nothing goes through a server.
 *
 * What isn't in it, on purpose:
 *   - what belongs to the account, not the phone (SwitchBack' cards, RPM and
 *     dog tags, Enterprise workspaces): a stale copy of the server's answer
 *     would only mislead (`lib/recovery.ts` is how the account itself moves).
 *     What the rider chose in SwitchBack on this phone does come: the deck,
 *     its three dog tags, and the cards won and unlocked here (`VAULT_PICKS`,
 *     cut out of the game's own key, which is otherwise left out). The rider's name
 *     is in it, so a backup restored from the welcome screen can make an
 *     account to go with it; on a phone that has one, the server's name wins
 *     again at the next start;
 *   - what belongs to this device or this moment (permissions it was given,
 *     its push registration, audio devices, a ride or convoy in progress,
 *     offline map packs whose tiles aren't in the file, demo mode);
 *   - IndexedDB (overlay videos, map tiles, radio stations): too big for a file.
 *
 * The unlock pattern's hash is in it, so Public Road Privacy can't be lifted
 * by restoring a backup onto a phone with no pattern.
 */
import { renameBackupKeys } from './renamedKeys';
const PREFIXES = ['blacktop', 'bt.', 'bt-'];
const LEFT_OUT = new Set([
  // A guest ride (features/guest): of the moment, and gone when it is done.
  'blacktop_guest',
  // The family link to the ride going on (features/follow).
  'blacktop_follow',
  // Sale packs belong to the account (the server has them), and so does the owner mark.
  'blacktop_sale_packs',
  'bt.app_owner',
  // Blacktop Calendar: the forecast, crew plans as last read (the server has them), the stopwatch (of the moment).
  'blacktop_calendar_forecast',
  'blacktop_storage_warned',
  'blacktop_whats_new',
  'blacktop_wrapped_seen',
  'blacktop_history_seen',
  'blacktop_garage_seen',
  // Medical ID: only when the rider includes it (its own `inBackup`, see `medicalInBackup`).
  'blacktop_medical_id',
  // The Binder: details only when ticked, the same way (its photos are in IndexedDB and never travel).
  'blacktop_binder',
  // A Binder document half-added when Android dropped the app (of the moment, and its photos never travel).
  'blacktop_binder_draft',
  // Where a photo picker was opened from, for a restart while it was up (lib/pickerReturn; of the moment).
  'blacktop_picker_return',
  'blacktop_calendar_crew',
  'blacktop_stopwatch',
  // Blacktop Console: the forecast, what the pip last showed, where the crew board stood (all of the moment).
  'blacktop_console_weather',
  'blacktop_console_seen',
  'blacktop_console_crew_rank',
  // Old names (lib/renamedKeys): renamed on arrival, so never saved under them again.
  'bt.card_wars.v1',
  'bt.card_wars_howto',
  'blacktop_arcade_legacy_derez_wins',
  'blacktop_derez_lobby_id',
  'blacktop_profile_country',
  'blacktop_country',
  'blacktop_discord_moved',
  'blacktop_hazard_votes',
  'blacktop_enterprise_workspaces',
  'bt.switchback.v1',
  'bt.server_caps',
  'blacktop_active_convoy_id',
  'blacktop_active_ride',
  'blacktop_track_live',
  'blacktop_ride_chunk_',
  'blacktop_road_rated',
  'blacktop_passenger_ride',
  'blacktop_convoy_merge',
  'blacktop_gridlock_lobby_id',
  'blacktop_burn_reveal',
  'blacktop_demo_mode',
  'blacktop_crash_trace',
  'blacktop_recovery_pending',
  'blacktop_devicecheck_last',
  'blacktop_location_granted',
  'blacktop_motion_granted',
  'blacktop_motion_refused_at',
  'blacktop_push_nudged',
  'blacktop_usage_day',
  'blacktop_setoff_snooze',
  'blacktop_voice_state',
  'blacktop_audio_input',
  'blacktop_audio_output',
  'bt.push.enabled.v1',
  'bt.push.salt',
  'bt.push.location.v1',
  'bt.push.registered.v1',
  'blacktop_place_names',
  'blacktop_battery_saver',
  'blacktop_parked', // where the last ride ended: belongs to the moment
  'blacktop_rotation_tip', // the one-time Rotation Lock tip on iPhones: belongs to the device
  'blacktop_tour_offered', // the one-time tour offer after setup: belongs to the device
  'blacktop_inbox', // the notifications in Blacktop Console: belong to the device and the moment
  'blacktop_trip_active', // the trip a ride in progress belongs to: the moment, like the ride itself
  'bt.map.offlinePacks.v1',
]);

const inBackup = (key: string) => PREFIXES.some((p) => key.startsWith(p)) && !LEFT_OUT.has(key) && !key.startsWith('blacktop_ride_chunk_'); // the ride in progress's pieces are numbered

/** The Medical ID travels only when the rider has said so on it (`inBackup`). */
const MEDICAL_KEY = 'blacktop_medical_id';
function medicalInBackup(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try {
    return JSON.parse(value)?.inBackup === true;
  } catch {
    return false;
  }
}

/** The Binder's details travel the same way, without the ids of photos that stay behind. */
const BINDER_KEY = 'blacktop_binder';
function binderForBackup(value: unknown): string | null {
  if (!medicalInBackup(value)) return null;
  try {
    const b = JSON.parse(value);
    return JSON.stringify({ ...b, docs: Array.isArray(b.docs) ? b.docs.map((d: Record<string, unknown>) => ({ ...d, photos: [] })) : [] });
  } catch {
    return null;
  }
}

/**
 * SwitchBack keeps everything under one key (`switchback/lib/store.ts`): what the
 * server said (cards held, their condition), a battle in progress, and the
 * rider's own choices. Only the choices travel: these lists of ids.
 */
export const VAULT_KEY = 'bt.switchback.v1';
const VAULT_PICKS = ['deck', 'tags', 'rewards', 'unlocks'] as const;
/** The rider's own SwitchBack choices out of a stored vault, as JSON (null: none worth keeping). */
export function vaultPicks(stored: string | null): string | null {
  try {
    const vault = JSON.parse(stored || 'null') as Record<string, unknown> | null;
    if (!vault || typeof vault !== 'object') return null;
    const picks: Record<string, string[]> = {};
    for (const k of VAULT_PICKS) picks[k] = Array.isArray(vault[k]) ? (vault[k] as unknown[]).filter((x): x is string => typeof x === 'string') : [];
    return VAULT_PICKS.some((k) => picks[k].length) ? JSON.stringify(picks) : null;
  } catch {
    return null;
  }
}
/** A vault with the backup's choices put over whatever this phone's had (which keeps its battle in progress and what the server told it). */
function vaultWith(current: string | null, picks: string): string {
  let vault: Record<string, unknown> = {};
  try {
    const now = JSON.parse(current || 'null');
    if (now && typeof now === 'object') vault = now;
  } catch {
    /* start from the picks */
  }
  return JSON.stringify({ ...vault, ...JSON.parse(picks) });
}

export interface Backup {
  app: 'blacktop';
  kind: 'backup';
  v: 1;
  /** When it was made (ISO). */
  at: string;
  keys: Record<string, string>;
  /** Ride photos (ride/lib/ridePhotoStore), which aren't in local storage; checked as they're put back. */
  photos?: unknown;
  /** The other riders' lines on convoy rides (ride/lib/convoyReplay), the same. */
  replays?: unknown;
}

function ourKeys(): string[] {
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && inBackup(k)) keys.push(k);
  }
  return keys;
}

export function makeBackup(): Backup {
  const keys: Record<string, string> = {};
  for (const k of ourKeys()) {
    const v = localStorage.getItem(k);
    if (v != null) keys[k] = v;
  }
  const picks = vaultPicks(localStorage.getItem(VAULT_KEY));
  if (picks) keys[VAULT_KEY] = picks;
  const medical = localStorage.getItem(MEDICAL_KEY);
  if (medicalInBackup(medical)) keys[MEDICAL_KEY] = medical;
  const binder = binderForBackup(localStorage.getItem(BINDER_KEY));
  if (binder) keys[BINDER_KEY] = binder;
  return { app: 'blacktop', kind: 'backup', v: 1, at: new Date().toISOString(), keys };
}

/**
 * What the file picker offers. On Android it's left open: its picker goes by
 * what each folder says a file is, and a backup that came through a share
 * sheet or a cloud drive is often filed as plain "binary", which a JSON-only
 * picker greys out. Whatever is picked is checked by `parseBackup` anyway.
 */
export const BACKUP_ACCEPT: string | undefined = typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent) ? undefined : 'application/json,.json';
// (lib/fileKind.ts has the same test as `isAndroid`; this file imports nothing so the check script can run it.)

export const backupFileName = (b: Backup) => `blacktop-backup-${b.at.slice(0, 10)}.json`;

/** Reads a file the rider picked: the backup, or null if it isn't one. Only our own keys are kept. */
export function parseBackup(text: string): Backup | null {
  try {
    const raw = JSON.parse(text) as Partial<Backup> | null;
    if (!raw || raw.app !== 'blacktop' || raw.kind !== 'backup' || raw.v !== 1 || typeof raw.keys !== 'object' || !raw.keys) return null;
    // An older file has some things under the names they had then.
    raw.keys = renameBackupKeys(raw.keys as Record<string, unknown>) as Record<string, string>;
    const keys: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw.keys)) if (inBackup(k) && typeof v === 'string') keys[k] = v;
    if (medicalInBackup(raw.keys[MEDICAL_KEY])) keys[MEDICAL_KEY] = raw.keys[MEDICAL_KEY] as string;
    const binder = binderForBackup(raw.keys[BINDER_KEY]);
    if (binder) keys[BINDER_KEY] = binder;
    // Only the choices are ever taken from a file's SwitchBack entry, whatever else it holds.
    const picks = typeof raw.keys[VAULT_KEY] === 'string' ? vaultPicks(raw.keys[VAULT_KEY]) : null;
    if (picks) keys[VAULT_KEY] = picks;
    if (!Object.keys(keys).length) return null;
    return { app: 'blacktop', kind: 'backup', v: 1, at: typeof raw.at === 'string' ? raw.at : '', keys, ...(Array.isArray(raw.photos) ? { photos: raw.photos } : {}) };
  } catch {
    return null;
  }
}

/**
 * Replaces what's on the phone with the backup. All or nothing: if the phone
 * runs out of room part-way, what was there is put back and false comes back.
 * The caller reloads the app after a true (every store reads storage at start).
 */
export function restoreBackup(b: Backup): boolean {
  const before: Record<string, string> = {};
  for (const k of ourKeys()) before[k] = localStorage.getItem(k) ?? '';
  const vaultBefore = localStorage.getItem(VAULT_KEY);
  const put = (keys: Record<string, string>) => {
    for (const k of ourKeys()) localStorage.removeItem(k);
    for (const [k, v] of Object.entries(keys)) if (k !== VAULT_KEY) localStorage.setItem(k, v);
  };
  try {
    put(b.keys);
    if (b.keys[VAULT_KEY]) localStorage.setItem(VAULT_KEY, vaultWith(vaultBefore, b.keys[VAULT_KEY]));
    return true;
  } catch {
    try {
      put(before);
      if (vaultBefore === null) localStorage.removeItem(VAULT_KEY);
      else localStorage.setItem(VAULT_KEY, vaultBefore);
    } catch {
      // It fitted a moment ago; nothing more to try.
    }
    return false;
  }
}
