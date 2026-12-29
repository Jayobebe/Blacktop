import { supabase } from '@/integrations/supabase/client';

type ChannelConfig = NonNullable<Parameters<typeof supabase.channel>[1]>['config'];

/**
 * A convoy's live channel (`convoy-control:`, `voice:`, `map-presence:`, `rescue-`,
 * `route-request-`, `regroup-`, `reactions-`, `prox-convoy:` + the convoy id), opened as a
 * private channel so only the convoy's members can join, read or send: the rule on
 * realtime.messages (`is_convoy_member` through `convoy_id_from_topic`, migration
 * 20261102000000_private_convoy_channels.sql) only applies to private channels, and opened as
 * public, anyone signed in who knew the convoy's id could end the ride for everyone or join its
 * voice. A new convoy channel goes through here and gets its prefix added to that function.
 * Spectating stays public (`spectate:`): it's for the crew, who aren't members.
 */
export function convoyChannel(topic: string, config: ChannelConfig = {}) {
  return supabase.channel(topic, { config: { ...config, private: true } });
}

/**
 * Says one thing on a convoy channel. The client hands back the channel already open for a
 * topic, whose `subscribe` then does nothing and never calls back: anything that opened "its
 * own" to say something waited for that call and said nothing (the leader's end-ride, until
 * 2026-12-28), and removing it afterwards shut the screen's. So: the open one if there is one,
 * else one opened for this and closed again. False when it didn't go.
 */
export async function sayOnConvoyChannel(topic: string, event: string, payload: object, waitMs = 2500): Promise<boolean> {
  const open = supabase.getChannels().find((c) => c.topic === `realtime:${topic}`);
  if (open) return (await open.send({ type: 'broadcast', event, payload })) === 'ok';
  const ch = convoyChannel(topic, { broadcast: { self: false, ack: true } });
  try {
    const joined = await new Promise<boolean>((resolve) => {
      const t = setTimeout(() => resolve(false), waitMs);
      ch.subscribe((status) => {
        clearTimeout(t);
        resolve(status === 'SUBSCRIBED');
      });
    });
    return joined && (await ch.send({ type: 'broadcast', event, payload })) === 'ok';
  } finally {
    void supabase.removeChannel(ch);
  }
}
