import { Mountain, TrendingDown } from 'lucide-react';
import { tr } from '@/lib/i18n';
import { heightText, metresText } from '@/lib/units';
import { gradeColour, sliceProfile, summarise, type Climb } from '@/lib/climbs';
import type { RouteProfile } from '@/hooks/useRouteProfile';
import { ClimbProfile } from './ClimbProfile';

interface Props {
  data: RouteProfile;
  /** Part of the route only (metres along the profile): a day of a tour. */
  from?: number;
  to?: number;
  /** Just the chart and the one line, no list of climbs. */
  compact?: boolean;
}

/** A route's height profile coloured by steepness, what it climbs, and its named climbs and steep descents. */
export function RouteClimbs({ data, from, to, compact }: Props) {
  const part = from != null && to != null;
  const profile = part ? sliceProfile(data.profile, from, to) : data.profile;
  const offset = part ? Math.max(0, Math.floor(from / data.profile.step)) * data.profile.step : 0;
  const end = offset + (profile.ele.length - 1) * profile.step;
  const climbs: Climb[] = data.climbs
    .filter((c) => c.start >= offset - 1 && c.start < end)
    .map((c) => ({ ...c, start: c.start - offset, end: Math.min(end, c.end) - offset }));
  const s = part ? summarise(profile) : data.summary;
  if (!s || profile.ele.length < 2) return null;
  const shown = climbs.slice(0, compact ? 0 : 4);
  return (
    <div className="space-y-1.5" data-tip="route-climbs">
      <ClimbProfile profile={profile} climbs={climbs} className="h-14 rounded-lg overflow-hidden bg-background/40" />
      <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <Mountain className="w-3.5 h-3.5 text-accent-2 shrink-0" />
        <span className="min-w-0">{tr("{0} up, {1} down, highest point {2}", [heightText(s.gain), heightText(s.loss), heightText(s.max)])}</span>
      </p>
      {shown.length > 0 && (
        <ul className="space-y-1">
          {shown.map((c, i) => (
            <li key={i} className="flex items-center gap-2 text-xs">
              <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: gradeColour(c.kind === 'climb' ? c.avg : c.max) }} />
              {c.kind === 'descent' && <TrendingDown className="w-3.5 h-3.5 text-muted-foreground shrink-0 -ml-1" />}
              <span className="flex-1 min-w-0 truncate">
                {c.kind === 'climb'
                  ? tr("Climb: {0} at {1}%", [metresText(c.length), Math.round(c.avg)])
                  : tr("Steep descent: {0} at up to {1}%", [metresText(c.length), Math.round(c.max)])}
              </span>
              <span className="text-[11px] text-muted-foreground font-mono shrink-0">{c.start < 100 ? tr("at the start") : tr("after {0}", [metresText(c.start)])}</span>
            </li>
          ))}
          {climbs.length > shown.length && <li className="text-[11px] text-muted-foreground">{tr("and {0} more", [climbs.length - shown.length])}</li>}
        </ul>
      )}
    </div>
  );
}
