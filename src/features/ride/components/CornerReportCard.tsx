import { useMemo, useState } from 'react';
import { CornerUpRight, ChevronDown, Spline } from 'lucide-react';
import { useSettings } from '@/features/settings';
import { useServerCap } from '@/lib/serverCaps';
import { speedText } from '@/lib/units';
import { openBlacktopMap } from '@/features/map/hooks/useMapOverlay';
import { analyseCorners } from '../lib/cornerScoring';
import type { RideSession } from '@/types/blacktop';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

interface Props {
  ride: RideSession;
}

function toneFor(score: number) {
  if (score >= 80) return 'text-accent';
  if (score >= 60) return 'text-foreground';
  if (score >= 45) return 'text-warning';
  return 'text-destructive';
}

export function CornerReportCard({ ride }: Props) {
  const report = useMemo(() => analyseCorners(ride), [ride]);
  const [expanded, setExpanded] = useState(false);
  const { updateSetting } = useSettings();
  const ratings = useServerCap('roadRatings');

  if (!report.count) return null;

  const shown = expanded ? report.corners : [...report.corners].sort((a, b) => b.score - a.score).slice(0, 3);

  return (
    <div className="bg-card rounded-xl border border-border mb-3 animate-slide-up overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-accent/15 flex items-center justify-center">
            <CornerUpRight className="w-5 h-5 text-accent" />
          </div>
          <div>
            <h3 className="font-semibold text-sm">{tr("Corner report")}</h3>
            <p className="text-xs text-muted-foreground">
              {tr("{0} corners · {1} turned", [report.count, `${report.totalArc}°`])}
            </p>
          </div>
        </div>
        <div className="text-right">
          <p className={cn('text-2xl font-display font-bold leading-none', toneFor(report.averageScore))}>
            {report.grade}
          </p>
          <p className="text-[10px] text-muted-foreground tabular-nums">{report.averageScore}/100</p>
        </div>
      </div>

      <ul className="px-3 pb-2 space-y-1.5">
        {shown.map((c) => (
          <li
            key={c.index}
            className="flex items-center gap-3 px-3 py-2 rounded-lg bg-secondary/40 border border-border/30"
          >
            <span className="text-[10px] uppercase tracking-widest text-muted-foreground w-10">
              {c.direction === 'left' ? tr("Left") : tr("Right")}
            </span>
            <span className="flex-1 text-xs text-muted-foreground truncate">
              {[`${c.arc}°`, tr("{0} at the apex", [speedText(c.apexSpeed)]), c.maxLean ? tr("{0}° lean", [c.maxLean]) : null].filter(Boolean).join(' · ')}
            </span>
            <span className={cn('text-sm font-bold tabular-nums', toneFor(c.score))}>{c.score}</span>
          </li>
        ))}
      </ul>

      {/* What riders make of these roads: the map, with its road ratings on. */}
      {ratings && (
        <button
          type="button"
          onClick={() => {
            updateSetting('roadRatingsEnabled', true);
            openBlacktopMap();
          }}
          className="w-full min-h-11 flex items-center justify-center gap-1.5 text-xs font-semibold text-accent border-t border-border/40"
        >
          <Spline className="w-4 h-4" />
          {tr("See road ratings on the map")}
        </button>
      )}

      {report.count > 3 && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="w-full flex items-center justify-center gap-1 py-2 text-[10px] uppercase tracking-widest text-muted-foreground hover:text-foreground border-t border-border/40"
        >
          {expanded ? tr("Show best 3") : tr("All {0} corners", [report.count])}
          <ChevronDown className={cn('w-3.5 h-3.5 transition-transform', expanded && 'rotate-180')} />
        </button>
      )}
    </div>
  );
}
