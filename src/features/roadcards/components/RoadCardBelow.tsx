import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Receipt, Route } from 'lucide-react';
import { PixelLoader } from '@/components/PixelLoader';
import { Button } from '@/components/ui/button';
import { useExperience } from '@/features/experience';
import { knownSpot } from '@/features/console/lib/whereRider';
import { useRideHistory } from '@/features/ride';
import { toast } from 'sonner';
import { kmText } from '@/lib/units';
import { tr } from '@/lib/i18n';
import { kmAway, planFor, type RoadCard, type RoadHeld } from '../lib/roadCards';
import { EARN } from '../lib/roadMaths';
import { WinterNote } from './RoadCard';

/** Opens Plan a route with the road as its two ends, by its own way. */
export function usePlanRoad(onLeave?: () => void) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const plan = async (road: RoadCard) => {
    setBusy(true);
    try {
      const plan = await planFor(road, knownSpot());
      onLeave?.();
      navigate('/routes/new', { state: { road: plan } });
    } catch {
      toast.error(tr("Couldn't open this road. Check your connection."));
    } finally {
      setBusy(false);
    }
  };
  return { plan, busy };
}

/** Under a road's card once it's lifted: how far there is to go, how far away it is, a route along it, the ride that earned it. */
export function RoadCardBelow({ road, held, onLeave }: { road: RoadCard; held?: RoadHeld; /** Told before it opens another page. */ onLeave?: () => void }) {
  const navigate = useNavigate();
  const { terms } = useExperience();
  const { allRides } = useRideHistory();
  const { plan, busy } = usePlanRoad(onLeave);
  const [spot] = useState(knownSpot);
  const share = held?.share ?? 0;
  const away = spot ? kmAway(road, spot) : null;
  const ride = held?.at && held.ride && allRides.some((r) => r.id === held.ride) ? held.ride : null;
  return (
    <div className="space-y-3">
      {!held?.at && (
        <div className="rounded-xl bg-card border border-border/50 px-3 py-2.5 text-center">
          <p className="text-sm font-semibold">{tr("Ride it to earn it")}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {share ? tr("You've ridden {0}% of it. {1}% earns the card, over as many rides as you like.", [Math.max(1, Math.floor(share * 100)), EARN * 100]) : tr("Riding {0}% of it earns the card, over as many rides as you like.", [EARN * 100])}
          </p>
          {share > 0 && (
            <span className="mt-2 block h-2 rounded-md bg-muted overflow-hidden" aria-hidden>
              <span className="block h-full bg-accent" style={{ width: `${Math.round(share * 100)}%` }} />
            </span>
          )}
        </div>
      )}
      {road.winter && <WinterNote />}
      <div className="flex gap-2">
        <Button className="flex-1 h-12 rounded-2xl" onClick={() => void plan(road)} disabled={busy}>
          {busy ? <PixelLoader className="w-4 h-4 mr-2" /> : <Route className="w-4 h-4 mr-2" />}
          {tr("Plan a route")}
        </Button>
        {ride && (
          <Button variant="outline" className="flex-1 h-12 rounded-2xl" onClick={() => {
              onLeave?.();
              navigate(`/ride/${ride}`);
            }}>
            <Receipt className="w-4 h-4 mr-2" />
            {terms.car ? tr("Open the drive") : tr("Open the ride")}
          </Button>
        )}
      </div>
      {away != null && !held?.at && <p className="text-center text-xs text-white/70">{tr("{0} away", [kmText(away)])}</p>}
    </div>
  );
}
