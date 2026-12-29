import { Suspense, lazy, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { getConvoySnapshot } from '@/features/convoy/hooks/useConvoyState';
import { rescueIsOut } from '@/features/rescue/lib/rescueCall';
import { getRideSnapshot } from '@/features/ride/hooks/useActiveRide';
import { getSoloRoute } from '@/features/ride/lib/soloRoute';
import { navShare } from '@/features/map/lib/navShare';
import { liveStatsOf } from '@/lib/convoyLive';
import { useDemoMode } from '@/lib/demoMode';
import { sessionUser } from '@/lib/sessionUser';
import { HERE_EVENT, SEND_MS, dropOwnChannel, followTopic, setOwnChannel } from '../lib/followChannel';
import { isGoing, nextLink, type FollowMate, type FollowUpdate } from '../lib/followMaths';
import { followState, setFollowLink, setWatching, tellFollow, useFollow } from '../lib/followStore';

const FollowSheet = lazy(() => import('./FollowSheet'));

/** The accent the rider picked, for their pin. */
const accentId = () => {
  try {
    return (JSON.parse(localStorage.getItem('blacktop-settings') ?? '{}') as { accentColor?: string }).accentColor ?? '';
  } catch {
    return '';
  }
};

/** Each convoy mate's number on this link: their account id stays in the convoy. */
const numbers = new Map<string, number>();
const numberOf = (user: string) => numbers.get(user) ?? (numbers.set(user, numbers.size + 1), numbers.size);

function update(me: string | null): FollowUpdate | null {
  const ride = getRideSnapshot();
  const here = ride.gpsPoints[ride.gpsPoints.length - 1];
  if (!ride.isActive || !here) return null;
  const before = ride.gpsPoints[ride.gpsPoints.length - 4];
  const [e, n] = before ? [(here.lng - before.lng) * Math.cos((here.lat * Math.PI) / 180), here.lat - before.lat] : [0, 0];
  const convoy = getConvoySnapshot();
  const inConvoy = ride.isConvoyMode && convoy.isActive;
  const mates: FollowMate[] = [];
  if (inConvoy && convoy.id)
    for (const m of convoy.members) {
      if (m.userId === me) continue;
      const s = liveStatsOf(convoy.id, m.userId);
      // Only those who've said a mate's family may see them (their phone marks what it sends).
      if (!s?.family || s.currentLat == null || s.currentLng == null || Date.now() - (s.heardAt ?? 0) > 120_000) continue;
      mates.push({ i: numberOf(m.userId), name: m.name, color: m.accentColor ?? '', lat: s.currentLat, lng: s.currentLng, heading: s.heading ?? null });
    }
  const to = (inConvoy ? convoy.destination?.name : getSoloRoute().destination?.name)?.split(',')[0].trim() || null;
  return {
    lat: +here.lat.toFixed(5),
    lng: +here.lng.toFixed(5),
    heading: ride.currentSpeed > 6 && (e || n) ? Math.round(((Math.atan2(e, n) * 180) / Math.PI + 360) % 360) : null,
    paused: ride.isPaused,
    color: accentId(),
    distance: +ride.distance.toFixed(1),
    to,
    eta: to ? navShare().arriveAt : null,
    riders: inConvoy ? Math.max(1, convoy.members.length) : 1,
    mates,
  };
}

/**
 * The rider's half of Follow my ride (mounted once in App): while there's a link it keeps an eye on the ride, holds
 * the link's channel and, while a page is open, sends where the ride is every five seconds; a page that has just
 * opened gets it at once. What the server has to know (ended, arrived, a call for help) is tried until it's gone.
 */
export function FollowHost() {
  const { link, sheet } = useFollow();
  const demo = useDemoMode().enabled;
  const id = !demo && link ? link.id : null;

  useEffect(() => {
    if (!id) return;
    let gone = false;
    let count = 0;
    let me: string | null = null;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    void sessionUser().then((u) => (me = u?.id ?? null));
    const send = () => {
      const l = followState().link;
      if (!count || !channel || !isGoing(l)) return;
      const payload = update(me);
      if (payload) void channel.send({ type: 'broadcast', event: HERE_EVENT, payload });
    };
    const close = () => {
      if (!channel) return;
      dropOwnChannel(id);
      void supabase.removeChannel(channel);
      channel = null;
      count = 0;
      setWatching(0);
    };
    const open = () => {
      const ch = supabase.channel(followTopic(id), { config: { broadcast: { self: false } } });
      channel = ch;
      setOwnChannel({ id, channel: ch });
      ch.on('presence', { event: 'sync' }, () => {
        const now = Object.keys(ch.presenceState()).length;
        const more = now > count;
        count = now;
        setWatching(now);
        if (more) send();
      }).subscribe();
    };
    const look = () => {
      const l = followState().link;
      if (gone || !l || l.id !== id) return;
      if (Date.now() > l.expiresAt) return setFollowLink(null);
      setFollowLink(nextLink(l, Date.now(), { active: getRideSnapshot().isActive, rescue: rescueIsOut() }));
      const after = followState().link;
      if (!after) return;
      // Over: the pages are told, then the channel goes. The link stays a while to say "arrived safe" from.
      const over = !isGoing(after);
      if (!over && !channel) open();
      if (over && after.told === after.status && Date.now() - after.at > 20 * 60_000) close();
      if (over && after.told === after.status && Date.now() - after.at > 60 * 60_000) return setFollowLink(null);
      send();
    };
    const tell = () => void tellFollow();
    look();
    tell();
    const beat = window.setInterval(look, SEND_MS);
    const again = window.setInterval(tell, 20_000);
    window.addEventListener('online', tell);
    return () => {
      gone = true;
      window.clearInterval(beat);
      window.clearInterval(again);
      window.removeEventListener('online', tell);
      // Stopping says so on the channel first.
      window.setTimeout(close, 800);
    };
  }, [id]);

  return sheet ? (
    <Suspense fallback={null}>
      <FollowSheet />
    </Suspense>
  ) : null;
}
