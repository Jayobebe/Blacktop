import { supabase } from '@/integrations/supabase/client';
import { isDemoModeActive } from '@/lib/demoMode';

/**
 * Which hazard reports and "Still there?" answers are this phone's. The server
 * doesn't know (migration 20261204000000_hazards_unlinked.sql): a report
 * carries only the SHA-256 of a random key kept here, and the key is what
 * takes it back.
 */
const MINE_KEY = 'blacktop_my_hazards';
const VOTES_KEY = 'blacktop_hazard_votes';
/** The longest a report lives unconfirmed is 30 days; a busy pothole gets renewed, and then it's everyone's. */
const KEEP_MS = 60 * 864e5;

type Mine = Record<string, { k: string; at: number }>;
type Votes = Record<string, { v: boolean; at: number }>;

function read<T extends Record<string, { at: number }>>(key: string): T {
  try {
    const all = JSON.parse(localStorage.getItem(key) || '{}') as T;
    const now = Date.now();
    return Object.fromEntries(Object.entries(all).filter(([, x]) => x && now - x.at < KEEP_MS)) as T;
  } catch {
    return {} as T;
  }
}
function write(key: string, value: object) {
  try {
    if (Object.keys(value).length) localStorage.setItem(key, JSON.stringify(value));
    else localStorage.removeItem(key);
  } catch {
    /* storage full: the report still stands, it just can't be taken back early */
  }
}

let mine = read<Mine>(MINE_KEY);
let votes = read<Votes>(VOTES_KEY);

export const isMyHazard = (id: string) => id in mine;
export const myHazardKey = (id: string) => mine[id]?.k ?? null;
export const myHazardVote = (id: string): boolean | null => votes[id]?.v ?? null;

export function rememberMyHazard(id: string, key: string) {
  mine = { ...mine, [id]: { k: key, at: Date.now() } };
  write(MINE_KEY, mine);
}
export function forgetMyHazard(id: string) {
  const { [id]: _gone, ...rest } = mine;
  mine = rest;
  write(MINE_KEY, mine);
}
export function rememberHazardVote(id: string, v: boolean) {
  votes = { ...votes, [id]: { v, at: Date.now() } };
  write(VOTES_KEY, votes);
}
export function forgetHazardVote(id: string) {
  const { [id]: _gone, ...rest } = votes;
  votes = rest;
  write(VOTES_KEY, votes);
}

/** A report's own id and key, and the hash of the key that's all the server is given. */
export async function newHazardKey(): Promise<{ id: string; key: string; hash: string }> {
  const key = [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return { id: crypto.randomUUID(), key, hash: [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('') };
}

/** Burn: the reports this phone made come off the map while it still holds their keys. */
export async function takeBackMyHazards(): Promise<void> {
  if (isDemoModeActive()) return;
  await Promise.all(Object.entries(mine).map(([id, m]) => supabase.rpc('remove_my_hazard' as never, { _id: id, _key: m.k } as never)));
}
