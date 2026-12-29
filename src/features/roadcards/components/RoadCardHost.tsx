import { Suspense, lazy, useEffect, useState } from 'react';
import { useRides } from '@/features/ride/lib/rideStore';
import { useRideBasics } from '@/features/ride/hooks/useActiveRide';
import { useSettings } from '@/features/settings';

const RoadCardReveal = lazy(() => import('./RoadCardReveal'));

/**
 * Looks through the rides for great roads ridden (lib/roadCards), some seconds after launch, after each ride and
 * when the phone is back online, never during one; and shows a card being earned. The list of roads is loaded
 * with it, out of the app's first load.
 */
export function RoadCardHost() {
  const rides = useRides();
  const { settings } = useSettings();
  const { isActive } = useRideBasics();
  const on = settings.collectiblesEnabled && !isActive;
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (!on) return;
    const t = window.setTimeout(() => setTurn((n) => n + 1), 2500);
    const again = () => setTurn((n) => n + 1);
    window.addEventListener('online', again);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('online', again);
    };
  }, [on, rides]);
  return on && turn ? (
    <Suspense fallback={null}>
      <RoadCardReveal turn={turn} />
    </Suspense>
  ) : null;
}
