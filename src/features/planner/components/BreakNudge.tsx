import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Coffee } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { tr } from '@/lib/i18n';
import { haptics } from '@/lib/haptics';
import { travelTime } from '@/features/map/lib/eta';
import { speak } from '@/features/map/lib/speech';
import { requestMapSearch } from '@/features/map/lib/mapConsole';
import { openBlacktopMap } from '@/features/map/hooks/useMapOverlay';
import { dayKey } from '@/features/calendar/lib/calendarStore';
import { BreakWatch } from '../lib/breakWatch';
import { useSavedRoutes } from '@/features/map/lib/savedRoutes';
import { routeToday } from '../lib/routeDays';

/**
 * Break suggestions on a planned route's days (its own switch in Plan a route, off; being tried out there before ordinary rides):
 * spoken, and a card over the ride screen or the map with two big answers. Mounted on the ride screen, fed
 * by the ride's own speed; the watch outlives a ride, so two rides in a day add up and the gap between them
 * counts as the break it was.
 */
const SHOWN_MS = 25_000;
let watch: { route: string; day: string; w: BreakWatch; endedAt: number | null } | null = null;

export function BreakNudge({ active, paused, speedMph }: { active: boolean; paused: boolean; speedMph: number }) {
  const planned = routeToday(useSavedRoutes());
  const every = planned?.route.breaks ? (planned.route.breakEvery ?? 90) : null;
  const id = planned?.route.id ?? '';
  const [up, setUp] = useState<number | null>(null);
  const speed = useRef(0);
  speed.current = paused ? 0 : speedMph;

  useEffect(() => {
    if (!active || !every) return;
    const today = dayKey(Date.now());
    if (!watch || watch.route !== id || watch.day !== today) watch = { route: id, day: today, w: new BreakWatch(every * 60_000), endedAt: null };
    const w = watch;
    w.w.everyMs = every * 60_000;
    if (w.endedAt) w.w.rode(Date.now() - w.endedAt);
    w.endedAt = null;
    const read = () => {
      if (w.w.feed(Date.now(), speed.current)) {
        setUp(w.w.since);
        haptics.tick();
        speak(tr("You've been riding a while. Time for a break?"));
      }
    };
    // Every ten seconds is plenty for something counted in minutes.
    const timer = window.setInterval(read, 10_000);
    return () => {
      window.clearInterval(timer);
      w.endedAt = Date.now();
    };
  }, [active, every, id]);

  useEffect(() => {
    if (up == null) return;
    const t = window.setTimeout(() => setUp(null), SHOWN_MS);
    return () => window.clearTimeout(t);
  }, [up]);

  if (up == null) return null;
  return createPortal(
    <div role="dialog" aria-label={tr("Time for a break?")} className="fixed inset-x-0 bottom-0 z-[1400] px-3 pb-[calc(0.75rem+var(--safe-bottom))] flex justify-center pointer-events-none">
      <div className="pointer-events-auto w-full max-w-md rounded-2xl border border-accent bg-card/95 backdrop-blur shadow-2xl p-4 animate-slide-up">
        <p className="flex items-center gap-2 font-bold text-lg">
          <Coffee className="w-5 h-5 text-accent" /> {tr("Time for a break?")}
        </p>
        <p className="text-sm text-muted-foreground">{tr("{0} without a proper stop.", [travelTime(up / 1000)])}</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button
            variant="outline"
            className="h-14 rounded-2xl text-base"
            onClick={() => {
              watch?.w.snooze(Date.now());
              setUp(null);
            }}
          >
            {tr("Not yet")}
          </Button>
          <Button
            className="h-14 rounded-2xl text-base"
            onClick={() => {
              setUp(null);
              requestMapSearch({ category: 'coffee' });
              openBlacktopMap();
            }}
          >
            {tr("Find a stop")}
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
