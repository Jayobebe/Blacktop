import { useEffect, useRef } from 'react';
import { useRideHistory } from '@/features/ride';
import { useArcadeScores } from '@/features/arcade';
import { useProfile } from '@/features/profile';
import { useSettings } from '@/features/settings';
import { useDemoMode } from '@/lib/demoMode';
import { nudgePush } from '@/features/notifications';
import { useCrew } from './useCrew';
import { crewTotals, publishCrewTotals, publishWeekStats, weekStats } from './stats';

const PUBLISHED_KEY = 'bt.crew.published_ride.v1';

/**
 * After every ride, and as soon as a crew is joined (with Blacktop World on),
 * publishes the rider's crew-board totals and this week's challenge stats to
 * every crew they're in (the same rows the crew screens publish), so crew mates
 * can be notified when they're passed or a challenge is decided without anyone
 * having to open those screens first. A rider with no rides yet is published
 * too (with nothing ridden): until 2026-12-20 they weren't, so a mate who had
 * just scanned the crew QR was on no board, and a crew nobody had published to
 * answered every lookup empty, which looked like the join hadn't worked.
 */
export function CrewStatsPublisher() {
  const { rides, burnedTotals } = useRideHistory();
  const { scores } = useArcadeScores();
  const { profile } = useProfile();
  const { settings } = useSettings();
  const { enabled: demo } = useDemoMode();
  const crew = useCrew();

  const latest = useRef({ rides, burnedTotals, scores });
  latest.current = { rides, burnedTotals, scores };
  const latestRideId = rides[0]?.id ?? null;

  useEffect(() => {
    if (demo || !settings.blacktopWorldEnabled || !crew.crews.length) return;
    let published: string | null = null;
    try {
      published = localStorage.getItem(PUBLISHED_KEY);
    } catch {
      /* treat as unpublished */
    }
    const codes = crew.crews.map((c) => c.code);
    const stamp = `${codes.join(',')}:${latestRideId ?? 'none'}`;
    if (published === stamp) return;

    let cancelled = false;
    (async () => {
      const { rides: r, burnedTotals: b, scores: s } = latest.current;
      const name = profile.name || 'Rider';
      const totals = crewTotals(r, b, s);
      const week = weekStats(r);
      const results = await Promise.all(
        codes.flatMap((code) => [publishCrewTotals(code, name, totals), publishWeekStats(code, name, week)]),
      );
      if (cancelled || !results.every(Boolean)) return;
      try {
        localStorage.setItem(PUBLISHED_KEY, stamp);
      } catch {
        /* publishes again next time: harmless */
      }
      nudgePush();
    })();
    return () => {
      cancelled = true;
    };
  }, [demo, settings.blacktopWorldEnabled, latestRideId, crew.crews, profile.name]);

  return null;
}
