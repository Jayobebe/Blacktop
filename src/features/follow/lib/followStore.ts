/**
 * The rider's own link (lib/followMaths): made and stopped on the server, kept on the phone so a ride carries on
 * with it after the app is reopened, and what the server is told tried until it has gone. The app shows the sheet
 * for it from one host (`openFollowSheet`), wherever it's asked for.
 */
import { useSyncExternalStore } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { isDemoModeActive, onDemoModeChange } from '@/lib/demoMode';
import { shareOrigin } from '@/lib/platform';
import { sayFollowChanged } from './followChannel';
import type { FollowLink, FollowStatus } from './followMaths';

const KEY = 'blacktop_follow';
type Result = Promise<{ data: unknown; error: { message?: string } | null }>;
const rpc = (fn: string, args?: object): Result => supabase.rpc(fn as never, args as never) as unknown as Result;

function read(): FollowLink | null {
  try {
    const l = JSON.parse(localStorage.getItem(KEY) ?? 'null') as FollowLink | null;
    return l && typeof l.id === 'string' && l.expiresAt > Date.now() ? l : null;
  } catch {
    return null;
  }
}
interface State {
  link: FollowLink | null;
  watching: number;
  sheet: boolean;
}
let state: State = { link: read(), watching: 0, sheet: false };
const DEMO_LINK: FollowLink = { id: 'demo', expiresAt: Date.now() + 8 * 3_600_000, status: 'live', at: Date.now(), told: 'live', rode: false };
let demo: State = { link: DEMO_LINK, watching: 2, sheet: false };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
onDemoModeChange(emit);

export const followState = () => (isDemoModeActive() ? demo : state);
export function useFollow(): State {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    followState,
    followState,
  );
}

export function setFollowLink(link: FollowLink | null) {
  if (link === state.link) return;
  state = { ...state, link };
  try {
    if (link) localStorage.setItem(KEY, JSON.stringify(link));
    else localStorage.removeItem(KEY);
  } catch {
    /* this launch only */
  }
  emit();
  void tellFollow();
}
export function setWatching(watching: number) {
  if (watching === state.watching) return;
  state = { ...state, watching };
  emit();
}
export function openFollowSheet(open = true) {
  if (isDemoModeActive()) demo = { ...demo, sheet: open };
  else state = { ...state, sheet: open };
  emit();
}

export const followUrl = (id: string) => `${shareOrigin()}/follow/${id}`;

/** A new link; null when it couldn't be made. */
export async function startFollow(): Promise<FollowLink | null> {
  const { data, error } = await rpc('start_follow');
  const row = Array.isArray(data) ? (data[0] as { id?: string; expires_at?: string } | undefined) : undefined;
  if (error || !row?.id) return null;
  const link: FollowLink = { id: row.id, expiresAt: Date.parse(row.expires_at ?? '') || Date.now() + 86_400_000, status: 'live', at: Date.now(), told: 'live', rode: false };
  setFollowLink(link);
  return link;
}

/** Stopped: the page is gone at once. False when the server couldn't be told (the link stays, to try again). */
export async function stopFollow(): Promise<boolean> {
  const link = state.link;
  if (!link) return true;
  const { error } = await rpc('stop_follow', { _id: link.id });
  if (error) return false;
  setFollowLink(null);
  void sayFollowChanged(link.id);
  return true;
}

/** The rider's own word: back safe. */
export function sayArrived() {
  if (state.link) setFollowLink({ ...state.link, status: 'arrived', at: Date.now() });
}

let telling = false;
/** Tells the server how the ride stands, if it doesn't know yet, then the open pages to look. Asked again by FollowHost until it has gone. */
export async function tellFollow(): Promise<void> {
  const link = state.link;
  if (!link || link.told === link.status || telling) return;
  telling = true;
  const status: FollowStatus = link.status;
  try {
    const { data, error } = await rpc('set_follow_status', { _id: link.id, _status: status, _at: new Date(link.at).toISOString() });
    if (error) return;
    // The server no longer has it: run out, or stopped from somewhere else.
    if (data === false) return setFollowLink(state.link?.id === link.id ? null : state.link);
    void sayFollowChanged(link.id);
    if (state.link?.id === link.id) setFollowLink({ ...state.link, told: status });
  } catch {
    /* no signal: again soon */
  } finally {
    telling = false;
    if (state.link && state.link.told !== state.link.status && state.link.status !== status) void tellFollow();
  }
}
