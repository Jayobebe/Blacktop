/**
 * The link's own broadcast channel, `follow:<id>`: the id is 160 random bits, so only someone with the link can
 * find it. Public, since the family has no account; nothing on it is stored. The rider's phone sends only while a
 * page is open (its presence, which carries no name).
 */
import { supabase } from '@/integrations/supabase/client';

export const followTopic = (id: string) => `follow:${id}`;
export const HERE_EVENT = 'here';
/** The server has something new to say about the link: ask it. */
export const CHANGED_EVENT = 'changed';
export const SEND_MS = 5000;

let own: { id: string; channel: ReturnType<typeof supabase.channel> } | null = null;
/** The rider's phone holds the channel here, so a change is said on it rather than on a second one with the same name. */
export const setOwnChannel = (c: NonNullable<typeof own>) => void (own = c);
export const dropOwnChannel = (id: string) => void (own?.id === id && (own = null));

export async function sayFollowChanged(id: string) {
  if (own?.id === id) await own.channel.send({ type: 'broadcast', event: CHANGED_EVENT, payload: {} }).catch(() => {});
}
