import { Heart } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useSettings } from '@/features/settings';
import { useDemoMode } from '@/lib/demoMode';
import { tr } from '@/lib/i18n';
import { useFollowOffered } from '../lib/offered';

/** Asked once, in a lobby, after the replay question: may a convoy mate's family see this rider on their map? */
export function FamilyAsk() {
  const { settings, updateSetting } = useSettings();
  const demo = useDemoMode().enabled;
  const offered = useFollowOffered();
  if (!offered || demo || settings.familyCanSee != null || (settings.convoyReplay == null && settings.flyoverEnabled)) return null;
  return (
    <div className="rounded-2xl frost-accent border bg-card/60 p-3 mb-3 animate-fade-in">
      <div className="flex items-start gap-3">
        <Heart className="w-5 h-5 shrink-0 mt-0.5 text-accent-2" />
        <div className="min-w-0">
          <p className="text-sm font-semibold">{tr("Show you on friends' family maps?")}</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {tr("Someone in your convoys may share their ride with family. Say yes and that map shows your name and where you are too, never your speed, only while you ride together.")}
          </p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 mt-3">
        <Button variant="outline" className="h-12 rounded-2xl" onClick={() => updateSetting('familyCanSee', false)}>{tr("No thanks")}</Button>
        <Button className="h-12 rounded-2xl" onClick={() => updateSetting('familyCanSee', true)}>{tr("Yes, show me")}</Button>
      </div>
    </div>
  );
}
