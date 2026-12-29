import { useCallback, useSyncExternalStore } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { tr } from '@/lib/i18n';
import { demoBlocked } from '@/lib/demoGuard';
import { isDemoModeActive } from '@/lib/demoMode';
import { sessionUser } from '@/lib/sessionUser';
import { wordsAt } from '@/lib/what3words';

/**
 * Discord: the rider's own webhook, kept on their phone (`blacktop_discord`)
 * and posted to straight from it. Until December 2026 it was stored on the
 * server and three Edge Functions posted for it; whoever holds a webhook can
 * post to that channel, so it has no business anywhere but here. A webhook
 * saved before is brought home once (`bringDiscordHome`) and its row deleted.
 *
 * A convoy's rescue call is posted by the rider who calls (their own webhook)
 * and by the leader's phone when the call reaches it: nobody's webhook is ever
 * handed to another phone.
 */
export interface DiscordIntegration {
  webhook_url: string;
  server_name: string | null;
  role_to_ping: string | null;
  auto_announce: boolean;
}

const KEY = 'blacktop_discord';
const MOVED_KEY = 'blacktop_discord_moved';
const WEBHOOK = /^https:\/\/(canary\.|ptb\.)?discord(app)?\.com\/api\/webhooks\/\d+\/[\w-]+/;
export const isDiscordWebhook = (url: string) => WEBHOOK.test(url.trim());

function read(): DiscordIntegration | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!v || typeof v.webhook_url !== 'string' || !isDiscordWebhook(v.webhook_url)) return null;
    return {
      webhook_url: v.webhook_url,
      server_name: typeof v.server_name === 'string' ? v.server_name : null,
      role_to_ping: typeof v.role_to_ping === 'string' ? v.role_to_ping : null,
      auto_announce: v.auto_announce !== false,
    };
  } catch {
    return null;
  }
}
let current: DiscordIntegration | null = typeof window === 'undefined' ? null : read();
const listeners = new Set<() => void>();
function keep(next: DiscordIntegration | null): boolean {
  try {
    if (next) localStorage.setItem(KEY, JSON.stringify(next));
    else localStorage.removeItem(KEY);
  } catch {
    return false;
  }
  current = next;
  listeners.forEach((l) => l());
  return true;
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const snapshot = () => current;

/** Once a phone: a webhook saved on the server before comes here, and its row there goes. */
export async function bringDiscordHome(): Promise<void> {
  try {
    if (isDemoModeActive() || localStorage.getItem(MOVED_KEY)) return;
    const user = await sessionUser();
    if (!user) return;
    const { data, error } = await supabase
      .from('discord_integrations' as never)
      .select('webhook_url, server_name, role_to_ping, auto_announce')
      .eq('user_id', user.id)
      .maybeSingle();
    if (error) {
      // The table is gone: nothing left to bring.
      if (error.code === 'PGRST205' || error.code === '42P01') localStorage.setItem(MOVED_KEY, '1');
      return;
    }
    const row = data as unknown as DiscordIntegration | null;
    if (row) {
      if (!current && isDiscordWebhook(row.webhook_url) && !keep(row)) return;
      const { error: gone } = await supabase.from('discord_integrations' as never).delete().eq('user_id', user.id);
      if (gone) return;
    }
    localStorage.setItem(MOVED_KEY, '1');
  } catch {
    /* next launch */
  }
}

export function useDiscordIntegration() {
  const integration = useSyncExternalStore(subscribe, snapshot, snapshot);

  const save = useCallback(async (payload: Partial<DiscordIntegration> & { webhook_url: string }) => {
    if (demoBlocked()) return false;
    const ok = isDiscordWebhook(payload.webhook_url) && keep({
      webhook_url: payload.webhook_url.trim(),
      server_name: payload.server_name ?? null,
      role_to_ping: payload.role_to_ping ?? null,
      auto_announce: payload.auto_announce ?? true,
    });
    if (!ok) {
      toast.error(tr("Failed to save Discord integration"));
      return false;
    }
    toast.success(tr("Discord server connected"));
    return true;
  }, []);

  const disconnect = useCallback(async () => {
    if (demoBlocked()) return;
    if (!keep(null)) {
      toast.error(tr("Failed to disconnect"));
      return;
    }
    toast.success(tr("Discord disconnected"));
  }, []);

  return { integration, loading: false, save, disconnect };
}

// Cooldown so the same trigger over and over (mashing rescue, making convoys) can't flood the channel.
// Keyed per action: a rescue is never held up by a convoy announcement, nor by another convoy's rescue.
const COOLDOWN_MS = 30_000;
const lastPostAt = new Map<string, number>();

const clean = (s: string, max: number) =>
  (s ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x1F\x7F]/g, ' ')
    .replace(/`{3,}/g, '``')
    .trim()
    .slice(0, max);

type Posted = 'sent' | 'skipped' | 'failed';

async function post(key: string, body: (rolePrefix: string) => Promise<Record<string, unknown>> | Record<string, unknown>): Promise<Posted> {
  const d = current;
  if (!d || !d.auto_announce || isDemoModeActive()) return 'skipped';
  const now = Date.now();
  if (now - (lastPostAt.get(key) ?? 0) < COOLDOWN_MS) return 'skipped';
  lastPostAt.set(key, now);
  const role = d.role_to_ping && /^\d+$/.test(d.role_to_ping) ? d.role_to_ping : null;
  try {
    const message = await body(role ? `<@&${role}> ` : '');
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 15_000);
    const res = await fetch(d.webhook_url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // Only the rider's own chosen role can ever be pinged, whatever the text says.
      body: JSON.stringify({ ...message, allowed_mentions: role ? { roles: [role] } : { parse: [] } }),
      signal: stop.signal,
    }).finally(() => clearTimeout(timer));
    if (res.ok) return 'sent';
    console.warn('[Discord] refused', res.status);
  } catch (e) {
    console.warn('[Discord] not sent', e);
  }
  // It didn't go: the next try needn't wait.
  lastPostAt.delete(key);
  return 'failed';
}

async function rescueMessage(prefix: string, riderName: string, lat: number, lng: number) {
  // The what3words square too, when Blacktop has a what3words key; never worth holding a rescue up for.
  const words = await Promise.race([
    wordsAt(lat, lng).then((p) => p?.words ?? null).catch(() => null),
    new Promise<null>((r) => setTimeout(() => r(null), 2500)),
  ]);
  const w3w = words ? ` · ///${words} https://w3w.co/${words}` : '';
  return { content: `${prefix}🚨 ${clean(riderName, 64)} needs rescue, https://www.google.com/maps?q=${lat},${lng}${w3w}` };
}

export async function announceConvoyToDiscord(args: { convoyCode: string; convoyName?: string; joinUrl?: string; leaderName?: string }) {
  const name = clean(args.leaderName || 'A rider', 64);
  return (
    (await post('convoy', (prefix) => ({
      content: `${prefix}🏁 **${name}** started a convoy!`,
      embeds: [
        {
          title: clean(args.convoyName || `${name}'s Convoy`, 80),
          description: `Convoy code: **${args.convoyCode}**`,
          color: 0xff6a00,
          footer: { text: 'Blacktop' },
          timestamp: new Date().toISOString(),
        },
      ],
    }))) === 'sent'
  );
}

/** Posted by the caller's phone and by the leader's, each to its own channel. */
export async function announceRescueToDiscord(args: { convoyId: string; riderName: string; lat: number; lng: number }) {
  const r = await post(`rescue:${args.convoyId}:${args.riderName}`, (p) => rescueMessage(p, args.riderName, args.lat, args.lng));
  return { ok: r === 'sent', skipped: r === 'skipped' };
}

export async function announceSoloRescueToDiscord(args: { riderName: string; lat: number; lng: number }) {
  const r = await post('solo-rescue', (p) => rescueMessage(p, args.riderName, args.lat, args.lng));
  return { ok: r === 'sent', skipped: r === 'skipped' };
}
