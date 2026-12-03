/**
 * The owner of Blacktop: an account made so by entering the owner's password,
 * which only the server can check (it keeps its SHA-256, five guesses an hour).
 * The phone remembers the answer (`bt.app_owner`) to know whether to ask; every
 * owner action is checked again on the server.
 */
import { useSyncExternalStore } from 'react';
import { supabase } from '@/integrations/supabase/client';

const KEY = 'bt.app_owner';
const rpc = (name: string, args?: Record<string, unknown>) => supabase.rpc(name as never, args as never) as unknown as Promise<{ data: unknown; error: unknown }>;

let owner = (() => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
})();
const listeners = new Set<() => void>();
function set(v: boolean) {
  owner = v;
  try {
    if (v) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
  } catch {
    /* this launch only */
  }
  listeners.forEach((l) => l());
}

export const useAppOwner = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => owner,
    () => owner,
  );

/** Asks the server whether this account is the owner (null when it couldn't say). */
export async function checkOwner(): Promise<boolean | null> {
  const { data, error } = await rpc('is_app_owner');
  if (error) return null;
  set(data === true);
  return data === true;
}

export async function claimOwner(password: string): Promise<boolean> {
  const { data, error } = await rpc('owner_claim', { _password: password });
  const ok = !error && data === true;
  if (ok) set(true);
  return ok;
}
