import { PageHeader } from '@/components/PageHeader';
import { ACCENT_COLORS, useSettings } from '@/features/settings';
import { GhostLap } from '@/features/arcade/games/ghostlap/GhostLap';
import { PageTips } from '@/features/guide';
import { tr } from '@/lib/i18n';

export default function ArcadeGhostLap() {
  const { settings } = useSettings();
  const accentHsl = ACCENT_COLORS.find((c) => c.id === settings.accentColor)?.hsl ?? ACCENT_COLORS[0].hsl;
  const accentColor = `hsl(${accentHsl.trim().split(/\s+/).join(', ')})`;

  return (
    <div className="h-dvh flex flex-col pt-4 landscape:pt-3 safe-top overflow-hidden">
      <div className="px-4 landscape:px-3">
        <PageHeader title={tr("Ghost Lap")} subtitle={tr("Real circuits, against your own best")} className="!mb-3" />
      </div>
      <PageTips
        page="ghost-lap"
        tips={[
          { target: '[data-tip="ghost-track"]', text: tr("Every circuit and kart track in the Track Day library, laid out as it really is.") },
          { target: '[data-tip="ghost-machine"]', text: tr("Race any Road shelf card, or a SwitchBack card you hold: its real top speed, its G-force pull and its grip in Corners.") },
          { target: '[data-tip="ghost-start"]', text: tr("Your best lap on each track races you as a ghost. The throttle is always open: hold Brake for the bends.") },
        ]}
      />
      <div className="relative flex-1 min-h-0">
        <GhostLap accent={accentColor} showSpeed={settings.speedFocusEnabled !== false} />
      </div>
    </div>
  );
}
