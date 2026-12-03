import { useRideHistory } from '@/features/ride';
import { useSettings } from '@/features/settings';
import { BadgeWalletPanel, WrappedPanel } from '@/features/ride';
import { StatsBoard } from '@/features/stats';
import { useExperience } from '@/features/experience';
import { PageHeader } from '@/components/PageHeader';
import { PageTips } from '@/features/guide';
import { tr } from '@/lib/i18n';

/** Statistics: Wrapped, then every figure as its own instrument (features/stats), then the badges. */
export default function Stats() {
  const { stats } = useRideHistory();
  const { settings } = useSettings();
  const { terms } = useExperience();

  return (
    <div className="min-h-dvh flex flex-col p-4 landscape:p-3 safe-top safe-bottom overflow-y-auto">
      <PageHeader title={tr("Statistics")} subtitle={tr("Your journey")} backTo="/" />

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
      <PageTips
        page="stats-instruments"
        scroll
        when={stats.totalRides > 0}
        tips={[{ target: '[data-tip="stats-totals"]', text: tr("Tap any of these to turn it over: a fact on the back, and the way to where it came from.") }]}
      />

      <WrappedPanel className="mb-4" />

      {stats.totalRides > 0 ? (
        <StatsBoard />
      ) : (
        <p className="rounded-2xl border border-border/60 bg-card/50 p-4 text-sm text-muted-foreground" data-tip="stats-totals">
          {terms.car ? tr("Your figures show here after your first drive.") : tr("Your figures show here after your first ride.")}
        </p>
      )}

      <p className="text-[11px] text-muted-foreground text-center mt-4 px-4">
        {settings.blacktopWorldEnabled
          ? tr("Stored on your device. Crew leaderboards only see the totals you publish.")
          : tr("All statistics stored locally on your device")}
      </p>

      {settings.collectiblesEnabled && (
        <div data-tip="stats-badges" className="mt-4 pb-2">
          <BadgeWalletPanel />
        </div>
      )}
    </div>
  );
}
