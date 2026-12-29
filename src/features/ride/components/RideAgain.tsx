import { useState } from 'react';
import { ChevronRight, Route } from 'lucide-react';
import { toast } from 'sonner';
import { useNavigate } from 'react-router-dom';
import type { RideSession } from '@/types/blacktop';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { PixelLoader } from '@/components/PixelLoader';
import { saveRoute } from '@/features/map/lib/savedRoutes';
import { useExperience } from '@/features/experience';
import { demoBlocked } from '@/lib/demoGuard';
import { formatDate } from '@/lib/format';
import { metresText } from '@/lib/units';
import { tr } from '@/lib/i18n';
import { routeOfRide, TRIM_M } from '../lib/rideAgain';

/** Ride it again: this ride as a saved route, opened in Plan a route, where it can be dated, sent or ridden. */
export function RideAgain({ ride }: { ride: RideSession }) {
  const navigate = useNavigate();
  const { terms } = useExperience();
  const [open, setOpen] = useState(false);
  const [trim, setTrim] = useState(true);
  const [busy, setBusy] = useState(false);

  const make = async () => {
    if (busy || demoBlocked()) return;
    setBusy(true);
    const route = await routeOfRide(ride, { trim }).catch(() => null);
    setBusy(false);
    if (!route) return void toast.error(tr("Couldn't work the route out. Check your connection and try again."));
    if (route === 'short') return void toast.error(tr("There isn't enough of this one to make a route."));
    const kept = saveRoute({ name: ride.name || formatDate(ride.startedAt), ...route });
    toast.success(tr("Route saved"), { description: tr("Pick a day for it, send it, or find it in the map's search under Saved routes.") });
    navigate(`/routes/new?edit=${kept.id}`);
  };

  return (
    <>
      <button
        data-tip="ride-again"
        onClick={() => setOpen(true)}
        className="w-full bg-card rounded-xl overflow-hidden border border-border mb-3 animate-slide-up hover:bg-secondary/40 transition-colors"
      >
        <div className="flex items-center justify-between px-4 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 shrink-0 rounded-lg bg-accent/15 flex items-center justify-center">
              <Route className="w-5 h-5 text-accent" />
            </div>
            <div className="text-left min-w-0">
              <h3 className="font-semibold text-sm">{terms.car ? tr("Drive it again") : tr("Ride it again")}</h3>
              <p className="text-xs text-muted-foreground">{tr("Make it a route: for another day, or for your crew")}</p>
            </div>
          </div>
          <ChevronRight className="w-5 h-5 shrink-0 text-muted-foreground" />
        </div>
      </button>
      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{terms.car ? tr("Drive it again") : tr("Ride it again")}</DialogTitle>
            <DialogDescription>{tr("The same roads as a saved route, with spoken directions.")}</DialogDescription>
          </DialogHeader>
          <label className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card/60 p-3">
            <span>
              <span className="block text-sm font-medium">{tr("Leave out both ends")}</span>
              <span className="block text-xs text-muted-foreground">{tr("The first and last {0} stay out of it, so sending it on doesn't show where you live.", [metresText(TRIM_M)])}</span>
            </span>
            <Switch checked={trim} onCheckedChange={setTrim} disabled={busy} aria-label={tr("Leave out both ends")} />
          </label>
          <Button className="h-12 rounded-2xl" onClick={() => void make()} disabled={busy}>
            {busy ? <PixelLoader className="w-4 h-4 mr-2" /> : <Route className="w-4 h-4 mr-2" />}
            {busy ? tr("Finding the roads you took…") : tr("Save the route")}
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}
