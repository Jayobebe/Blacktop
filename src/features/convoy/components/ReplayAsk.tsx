import { Clapperboard } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useSettings } from '@/features/settings';
import { isGuest } from '@/features/guest/lib/guest';
import { useDemoMode } from '@/lib/demoMode';
import { tr } from '@/lib/i18n';

/** Asked once, in the first lobby: may the convoy's phones keep this rider's line for the replay (ride/lib/convoyReplay)? */
export function ReplayAsk() {
  const { settings, updateSetting } = useSettings();
  const demo = useDemoMode().enabled;
  if (settings.convoyReplay != null || !settings.flyoverEnabled || demo || isGuest()) return null;
  return (
    <div data-tip="lobby-replay" className="rounded-2xl frost-accent border bg-card/60 p-3 mb-3 animate-fade-in">
      <div className="flex items-start gap-3">
        <Clapperboard className="w-5 h-5 shrink-0 mt-0.5 text-accent-2" />
        <div className="min-w-0">
          <p className="text-sm font-semibold">{tr("Be in the convoy's replay?")}</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {tr("Afterwards everyone who says yes rides together in the 3D flyover. Their phones keep your line from this and later convoys, without your speed or the ends you rode alone.")}
          </p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 mt-3">
        <Button variant="outline" className="h-12 rounded-2xl" onClick={() => updateSetting('convoyReplay', false)}>{tr("No thanks")}</Button>
        <Button className="h-12 rounded-2xl" onClick={() => updateSetting('convoyReplay', true)}>{tr("I'm in")}</Button>
      </div>
    </div>
  );
}
