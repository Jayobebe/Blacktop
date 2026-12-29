import type { Page } from '@playwright/test';

/** What a test's made-up realtime server heard, and how it says something to the page. */
export interface Realtime {
  deaf: boolean;
  heard: string[];
  say: (topic: string, event: string, payload: object) => void;
  /** Who is on a channel (its presence keys). */
  present?: (topic: string, keys: string[]) => void;
}
export const newRealtime = (): Realtime => ({ deaf: false, heard: [], say: () => {} });

/** Plays Supabase Realtime: every channel joins, every send is heard, and the test decides what's said back. */
export async function fakeRealtime(page: Page, server: Realtime) {
  await page.routeWebSocket(/realtime\/v1\/websocket/, (ws) => {
    server.say = (topic, event, payload) => ws.send(JSON.stringify([null, null, `realtime:${topic}`, 'broadcast', { type: 'broadcast', event, payload }]));
    server.present = (topic, keys) => ws.send(JSON.stringify([null, null, `realtime:${topic}`, 'presence_state', Object.fromEntries(keys.map((k, i) => [k, { metas: [{ phx_ref: `r${i}` }] }]))]));
    ws.onMessage((raw) => {
      const text = typeof raw === 'string' ? raw : raw.toString('utf8');
      if (server.deaf && (typeof raw !== 'string' || text.includes('"broadcast"'))) return;
      server.heard.push(text);
      if (typeof raw !== 'string') {
        // Binary broadcast: 1 kind, 4 lengths and more, then join ref, ref, topic. Its ref is what the reply needs.
        const [joinLen, refLen, topicLen] = [raw[1], raw[2], raw[3]];
        const from = text.indexOf('realtime:');
        const head = raw.subarray(from - joinLen - refLen, from + topicLen).toString('utf8');
        ws.send(JSON.stringify([head.slice(0, joinLen), head.slice(joinLen, joinLen + refLen), head.slice(joinLen + refLen), 'phx_reply', { status: 'ok', response: {} }]));
        return;
      }
      const [joinRef, ref, topic, event, payload] = JSON.parse(text) as [string, string, string, string, { config?: { postgres_changes?: object[] } }];
      const response = event === 'phx_join' ? { postgres_changes: (payload.config?.postgres_changes ?? []).map((c, i) => ({ ...c, id: i + 1 })) } : {};
      ws.send(JSON.stringify([joinRef, ref, topic, 'phx_reply', { status: 'ok', response }]));
    });
  });
}
