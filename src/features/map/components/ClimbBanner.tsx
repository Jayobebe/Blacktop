import { Mountain, TrendingDown, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';
import { metresText } from '@/lib/units';
import { gradeColour } from '@/lib/climbs';
import { setClimbWarning, useClimbWarning, type ClimbWarning } from '../lib/climbWarning';
import { useWindWarning } from '../lib/windWarning';
import { useMapOverlay } from '../hooks/useMapOverlay';
import { useHazardWarning } from '@/features/hazards/lib/bannerStore';

/** A climb or steep descent ahead (lib/climbs), in the hazard banner's look, coloured by how steep. */
export function ClimbBanner({ warning, className }: { warning: ClimbWarning; className?: string }) {
  const colour = gradeColour(warning.grade);
  const Icon = warning.kind === 'climb' ? Mountain : TrendingDown;
  const title = warning.kind === 'climb' ? tr("Climb ahead") : tr("Steep descent ahead");
  const g = Math.round(warning.grade);
  const detail =
    warning.kind === 'climb'
      ? tr("{0} at {1}% · {2}", [metresText(warning.length), g, metresText(warning.distance)])
      : tr("{0} at up to {1}% · {2}", [metresText(warning.length), g, metresText(warning.distance)]);
  return (
    <div role="alert" className={cn('animate-slide-up', className)}>
      <div className="flex items-center gap-3 rounded-2xl border-2 bg-card/95 backdrop-blur px-3 py-2.5 shadow-2xl" style={{ borderColor: colour }}>
        <span className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: colour }}>
          <Icon className="w-5 h-5 text-white" strokeWidth={2.4} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-bold leading-tight truncate">{title}</span>
          <span className="block text-xs text-muted-foreground truncate">{detail}</span>
        </span>
        <button onClick={() => setClimbWarning(null)} className="glove-hit p-1.5 text-muted-foreground" aria-label={tr("Dismiss")}>
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

/** The warning on top of whatever's on screen while the map is closed (mounted once in App); the map shows its own. */
export function ClimbAlertHost() {
  const warning = useClimbWarning();
  const { isOpen } = useMapOverlay();
  const hazard = useHazardWarning();
  const wind = useWindWarning();
  if (!warning || isOpen) return null;
  // Under a hazard's and a wind warning's banners when they're up.
  const above = (hazard ? 1 : 0) + (wind ? 1 : 0);
  return (
    <div className="fixed left-1/2 -translate-x-1/2 z-[1300] w-[min(24rem,calc(100%-1.5rem))]" style={{ top: `calc(var(--safe-top) + ${4.75 + above * 4.75}rem)` }}>
      <ClimbBanner warning={warning} />
    </div>
  );
}
