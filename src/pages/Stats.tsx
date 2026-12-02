import { useRideHistory } from '@/features/ride';
import { useSettings } from '@/features/settings';
import { Route, Clock, TrendingUp, Hash, Users, Zap, Ruler, Bike, UserRound } from 'lucide-react';
import { formatDuration, formatDistance, formatSpeed, getDistanceLabel, getSpeedLabel } from '@/lib/format';
import { BadgeWalletPanel, WrappedPanel } from '@/features/ride';
import { useExperience } from '@/features/experience';
import { PageHeader } from '@/components/PageHeader';
import { PageTips } from '@/features/guide';
import { tr } from '@/lib/i18n';
import { PEAK_HIDDEN, usePeaksHidden } from '@/features/ride';

export default function Stats() {
  const peaksHidden = usePeaksHidden();
  const { stats, allRides } = useRideHistory();
  const passenger = allRides.filter((r) => r.passenger);
  const { settings } = useSettings();
  const { terms, showGroup, canLean } = useExperience();

  // Only the numbers this rider said they care about.
  const statCards = [
    {
      icon: Hash,
      label: tr("Total {0}", [terms.Rides]),
      value: stats.totalRides.toString(),
      unit: terms.rides,
    },
    {
      icon: Route,
      label: tr("Total Distance"),
      value: formatDistance(stats.totalDistance, settings.distanceUnit),
      unit: getDistanceLabel(settings.distanceUnit),
    },
    {
      icon: Ruler,
      label: tr("Average {0}", [terms.Ride]),
      value: stats.totalRides > 0 ? formatDistance(stats.averageRideLength, settings.distanceUnit) : '—',
      unit: stats.totalRides > 0 ? getDistanceLabel(settings.distanceUnit) : '',
    },
    {
      icon: Clock,
      label: tr("Time on the road"),
      value: formatDuration(stats.totalDuration),
      unit: '',
    },
    settings.speedFocusEnabled && {
      icon: TrendingUp,
      label: tr("Top speed"),
      value: peaksHidden ? PEAK_HIDDEN : formatSpeed(stats.personalTopSpeed, settings.speedUnit).toString(),
      unit: peaksHidden ? '' : getSpeedLabel(settings.speedUnit),
    },
    showGroup && {
      icon: Users,
      label: tr("Convoy {0}", [terms.Rides]),
      value: stats.convoyRides.toString(),
      unit: tr("convoys"),
    },
    // Never part of the totals above: their own line.
    passenger.length > 0 && {
      icon: UserRound,
      label: tr("As a passenger"),
      value: formatDistance(passenger.reduce((n, r) => n + (r.distance || 0), 0), settings.distanceUnit),
      unit: getDistanceLabel(settings.distanceUnit),
    },
    canLean && settings.leanAngleEnabled && {
      icon: Bike,
      label: tr("Max lean"),
      value: peaksHidden ? PEAK_HIDDEN : stats.personalMaxLean > 0 ? Math.round(stats.personalMaxLean).toString() : '—',
      unit: !peaksHidden && stats.personalMaxLean > 0 ? '°' : '',
    },
    settings.gForceEnabled && {
      icon: Zap,
      label: tr("Max G-force"),
      value: peaksHidden ? PEAK_HIDDEN : stats.personalMaxGForce > 0 ? stats.personalMaxGForce.toFixed(1) : '—',
      unit: !peaksHidden && stats.personalMaxGForce > 0 ? 'G' : '',
    },
  ].filter(Boolean) as { icon: typeof Hash; label: string; value: string; unit: string }[];

  return (
    <div className="min-h-dvh flex flex-col p-4 landscape:p-3 safe-top safe-bottom overflow-y-auto">
      {/* Header */}
      <PageHeader title={tr("Statistics")} subtitle={tr("Your journey")} backTo="/" />

      {/* First-time tips */}
      <PageTips
        page="stats"
        scroll
        tips={[
          { target: '[data-tip="stats-totals"]', text: tr("These are your all-time totals. They stay even when old trips are burned.") },
          { target: '[data-tip="stats-badges"]', text: tr("Badges are earned on your own and in convoys. Tap one to see how.") },
        ]}
      />
      <PageTips
        page="stats-wrapped"
        scroll
        tips={[{ target: '[data-tip="stats-wrapped"]', text: tr("Wrapped plays your week, month, year or all time as slides, with a card to share at the end.") }]}
      />

      {/* The figures first, then the badges. (The rider's own card lives in the vault.) */}
      <div className="flex flex-col landscape:flex-row gap-4 landscape:gap-3 landscape:flex-1 landscape:min-h-0">
        <div className="landscape:flex-1 landscape:min-h-0 pr-1">
          {/* Wrapped: the week, month, year and all time as story slides; a finished one not seen yet glows. */}
          <WrappedPanel className="mb-4" />
          <div data-tip="stats-totals" className="flex flex-col gap-2">
            {statCards.map((stat, index) => (
              <div
                key={stat.label}
                className="bg-card/50 rounded-2xl p-4 landscape:p-3 border border-border/30 animate-slide-up"
                style={{ animationDelay: `${index * 60}ms` }}
              >
                <div className="flex items-center gap-3">
                  <div className="p-2.5 bg-secondary/50 rounded-xl flex-shrink-0">
                    <stat.icon className="w-5 h-5 landscape:w-4 landscape:h-4 text-muted-foreground" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-[10px] text-muted-foreground uppercase tracking-widest">
                      {stat.label}
                    </p>
                    <p className="font-mono text-xl landscape:text-lg font-bold break-words">
                      {stat.value}
                      {stat.unit && (
                        <span className="text-xs text-muted-foreground ml-1 font-normal">{stat.unit}</span>
                      )}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Disclaimer */}
          <p className="text-[10px] text-muted-foreground text-center mt-4 px-4 landscape:mt-3">
            {settings.blacktopWorldEnabled
              ? tr("Stored on your device. Crew leaderboards only see the totals you publish.")
              : tr("All statistics stored locally on your device")}
          </p>
        </div>

        {/* Badges */}
        {settings.collectiblesEnabled && (
          <div data-tip="stats-badges" className="landscape:flex-1 landscape:overflow-y-auto pb-2">
            <BadgeWalletPanel />
          </div>
        )}
      </div>
    </div>
  );
}
