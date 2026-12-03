import { useCallback, useState, useSyncExternalStore } from 'react';
import { toast } from 'sonner';
import { Trophy, Sparkles, Anchor, Repeat } from 'lucide-react';
import { BADGE_ICON } from '../lib/badgeIcons';
import { getDistanceLabel } from '@/lib/format';
import { cn } from '@/lib/utils';
import { BADGE_ORDER, BADGE_INFO, type BadgeType } from '@/types/convoy';
import { badgeWallet, spendBadgesForCopy, BADGES_PER_COPY } from '../lib/badgeWallet';
import { useSettings } from '@/features/settings';
import { useExperience, badgeVisible } from '@/features/experience';
import { isDemoModeActive, useDemoMode } from '@/lib/demoMode';
import { tr } from '@/lib/i18n';

function subscribe(cb: () => void) {
  window.addEventListener('blacktop-badges', cb);
  return () => window.removeEventListener('blacktop-badges', cb);
}

/** How a badge is earned, on the back of its box (so it's short). The long-haul distance is in the rider's units. */
function howToEarn(type: BadgeType | 'kickback', longHaul: string): string {
  switch (type) {
    case 'speed-demon':
      return tr("Set the highest top speed in a convoy.");
    case 'journeyman':
      return tr("Cover the most distance in a convoy.");
    case 'lean-fiend':
      return tr("Lean further than anyone else in a convoy.");
    case 'g-lock':
      return tr("Pull the highest G-force in a convoy.");
    case 'corner-carver':
      return tr("Score the best corners in a convoy.");
    case 'night-owl':
      return tr("Set off between 20:00 and 05:00.");
    case 'hard-ass':
      return tr("Cover {0} or more in one go.", [longHaul]);
    case 'always-out':
      return tr("Head out three times in one day.");
    case 'fallback':
      return tr("Spend the longest standing still in a convoy.");
    case 'kickback':
      return tr("Another rider collects one of the cards you dropped on the map.");
  }
}

/** Each pin's enamel. Fallback is plain iron: it costs a point. */
const ENAMEL: Record<BadgeType | 'kickback', string> = {
  'speed-demon': '#d9412f',
  journeyman: '#2a56b8',
  'lean-fiend': '#7b3fb8',
  'g-lock': '#11877f',
  'corner-carver': '#2f8a3e',
  'night-owl': '#22305e',
  'hard-ass': '#b5652a',
  'always-out': '#d8a316',
  fallback: '#5b5e66',
  kickback: 'hsl(var(--accent))',
};

const SHIELD = 'M32,3 L58,12 V36 C58,52 46,63 32,69 C18,63 6,52 6,36 V12 Z';

/**
 * An enamel pin, as the Garage's covers are drawn: an ink line, a gold rim
 * (iron for Fallback), the enamel in the badge's colour with a glint, the icon
 * in cream, and a sticker with the count. Not earned yet: only the dashed
 * spot on the felt where it will go.
 */
function Pin({ type, icon: Icon, count, label }: { type: BadgeType | 'kickback'; icon: typeof Trophy; count: number; label: string }) {
  const iron = type === 'fallback';
  const earned = count > 0;
  const gid = `pin-${type}`;
  return (
    <span className="flex flex-col items-center gap-1 min-w-0">
      <span className="relative block w-12 h-[3.4rem]">
        {earned ? (
          <>
            <svg viewBox="-2 -2 72 78" className="absolute inset-0 w-full h-full overflow-visible" aria-hidden>
              <defs>
                <linearGradient id={gid} x1="0" y1="0" x2="0.6" y2="1">
                  <stop offset="0" stopColor={iron ? '#c9ccd2' : '#fff0a8'} />
                  <stop offset="0.5" stopColor={iron ? '#7d828c' : '#d9a520'} />
                  <stop offset="1" stopColor={iron ? '#a9adb5' : '#f6d35a'} />
                </linearGradient>
              </defs>
              <path d={SHIELD} fill="rgba(0,0,0,0.55)" transform="translate(3 4)" />
              <path d={SHIELD} fill={`url(#${gid})`} stroke="#141414" strokeWidth={3.5} strokeLinejoin="round" />
              <path d={SHIELD} transform="translate(32 36) scale(0.76) translate(-32 -36)" style={{ fill: ENAMEL[type] }} stroke="#141414" strokeOpacity={0.6} strokeWidth={2} />
              <path d="M17,15 L32,10 L36,12 L20,18 Z" fill="#fff" fillOpacity={0.35} />
            </svg>
            <Icon className="absolute left-1/2 top-[44%] -translate-x-1/2 -translate-y-1/2 w-5 h-5 text-[#fbfaf6] drop-shadow-[0_1px_0_rgba(0,0,0,0.6)]" strokeWidth={2.4} aria-hidden />
            <span className="absolute -top-1.5 -right-2.5 min-w-[1.35rem] h-[1.35rem] px-1 rounded-full border-2 border-black/85 bg-[#ffd43b] text-[10px] font-black text-black/90 flex items-center justify-center shadow-[1.5px_1.5px_0_rgba(0,0,0,0.55)] rotate-6 tabular-nums">
              {count}
            </span>
          </>
        ) : (
          <svg viewBox="-2 -2 72 78" className="absolute inset-0 w-full h-full" aria-hidden>
            <path d={SHIELD} fill="rgba(0,0,0,0.18)" stroke="#fff" strokeOpacity={0.3} strokeWidth={2} strokeDasharray="4 4" />
            <circle cx={32} cy={36} r={2.5} fill="#000" fillOpacity={0.45} />
          </svg>
        )}
      </span>
      <span className={cn('max-w-full text-center text-[10px] font-bold leading-tight', earned ? 'text-[#f1ede2]' : 'text-[#f1ede2]/45')}>{label}</span>
    </span>
  );
}

/**
 * A pin on the felt: tapped, it turns over to a paper tag saying how it's
 * earned, and back again. Both faces share one grid cell, so it never jumps.
 */
function PinFlip({ flipped, onFlip, label, className, style, front, back }: { flipped: boolean; onFlip: () => void; label: string; className?: string; style?: React.CSSProperties; front: React.ReactNode; back: React.ReactNode }) {
  return (
    <button type="button" onClick={onFlip} aria-pressed={flipped} aria-label={label} className={cn('badge-flip pressable animate-scale-in', className)} style={style}>
      <span className={cn('badge-flip-inner', flipped && 'is-flipped')}>
        <span className="badge-face flex items-center justify-center py-1.5">{front}</span>
        <span className="badge-face badge-back flex items-center justify-center p-0.5" aria-hidden={!flipped}>
          <span className="w-full h-full rounded-md border-2 border-black/85 bg-[#f4f1ea] p-1.5 flex items-center justify-center text-center shadow-[2px_3px_0_rgba(0,0,0,0.55)]">
            <span className="font-typewriter text-[10px] leading-snug font-bold text-[#141414]">{back}</span>
          </span>
        </span>
      </span>
    </button>
  );
}

/** Badge collection, pinned to a felt banner, and the badges-for-card-copies economy on a paper ticket. */
export function BadgeWalletPanel() {
  useDemoMode(); // re-read the wallet when demo mode flips
  const wallet = useSyncExternalStore(subscribe, () => JSON.stringify(badgeWallet()));
  const w = JSON.parse(wallet) as ReturnType<typeof badgeWallet>;
  const { settings } = useSettings();
  const { canLean } = useExperience();
  // One pin turned over at a time.
  const [open, setOpen] = useState<BadgeType | 'kickback' | null>(null);
  const flip = (type: BadgeType | 'kickback') => setOpen((o) => (o === type ? null : type));
  const longHaul = `${settings.distanceUnit === 'km' ? 241 : 150} ${getDistanceLabel(settings.distanceUnit)}`;
  // Card copies are of your own garage card and get dropped on the World map.
  const cardEconomy = settings.garageEnabled && settings.blacktopWorldEnabled;
  const vis = { speed: settings.speedFocusEnabled, lean: canLean && settings.leanAngleEnabled, g: settings.gForceEnabled };

  const trade = useCallback(() => {
    if (isDemoModeActive()) {
      toast(tr("Trading is off in demo mode"));
      return;
    }
    if (spendBadgesForCopy()) {
      toast.success(tr("Card copy unlocked"), {
        description: tr("{0} badges traded — drop it on the map.", [BADGES_PER_COPY]),
      });
    } else {
      toast(tr("Not enough badges"), {
        description: tr("{0} badge points buys one card copy.", [BADGES_PER_COPY]),
      });
    }
  }, []);

  const pins: Array<{ type: BadgeType | 'kickback'; icon: typeof Trophy; count: number; label: string }> = [
    ...BADGE_ORDER.filter((t) => t !== 'fallback' && badgeVisible(t, vis)).map((type) => ({ type, icon: BADGE_ICON[type], count: w.counts[type] || 0, label: BADGE_INFO[type].label })),
    ...(cardEconomy ? [{ type: 'kickback' as const, icon: Repeat, count: w.kickbacks, label: tr("Kickback") }] : []),
    // Fallback last, in iron: it takes a point off.
    { type: 'fallback' as const, icon: Anchor, count: w.counts.fallback || 0, label: BADGE_INFO.fallback.label },
  ];
  const perRow = pins.length <= 4 ? pins.length : Math.min(5, Math.ceil(pins.length / 2));
  const filled = Math.min(BADGES_PER_COPY, Math.max(0, w.balance));

  return (
    <div>
      <div className="flex items-center gap-2 mb-3 landscape:mb-2">
        <Trophy className="w-4 h-4 text-accent" />
        <h2 className="text-sm font-semibold">{tr("Badges")}</h2>
        {cardEconomy && <span className="ml-auto text-xs text-muted-foreground">{w.balance}{" "}{tr("pts banked")}</span>}
      </div>

      {/* The felt banner, stitched round its edge. */}
      <div
        className="no-frost rounded-xl border-[3px] border-black/85 p-1.5 shadow-[4px_5px_0_rgba(0,0,0,0.55)]"
        style={{ background: 'radial-gradient(rgba(255,255,255,0.05) 1px, transparent 1.3px) 0 0 / 3px 3px, radial-gradient(ellipse at 30% 0%, #2c3c5e, #1a2440 70%)' }}
      >
        <div className="rounded-lg border-2 border-dashed border-white/25 px-2 pt-3 pb-2">
          {/* Rows that balance (six go 3 and 3, seven 4 and 3), every pin the same width, a short last row centred. */}
          <div className="flex flex-wrap justify-center gap-y-2">
            {pins.map((p, index) => (
              <PinFlip
                key={p.type}
                style={{ animationDelay: `${index * 50}ms`, flexBasis: `${100 / perRow}%` }}
                flipped={open === p.type}
                onFlip={() => flip(p.type)}
                label={tr("{0}: how to earn it", [p.label])}
                front={<Pin {...p} />}
                back={howToEarn(p.type, longHaul)}
              />
            ))}
          </div>

        </div>
      </div>

      {/* The economy: a paper ticket, punched once for every point banked. */}
      {cardEconomy && (
        <div className="no-frost mt-4 rounded-md border-[3px] border-black/85 bg-[#f4f1ea] p-3 text-[#141414] shadow-[4px_5px_0_rgba(0,0,0,0.55)]">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#d9412f]" />
            <p className="text-xs font-black uppercase tracking-wide">{tr("Trade badges for a card copy")}</p>
          </div>
          <p className="font-typewriter text-[11px] leading-snug mt-1.5 text-black/75">
            {BADGES_PER_COPY}{" "}{tr("badge points buys one spare copy of your trading card to plant on the Blacktop map. Fallback costs you a point. Every card of yours that another rider collects earns you a kickback point. Traded copies never count against the monthly copy cap.")}
          </p>
          {w.kickbacks > 0 && (
            <p className="text-[11px] font-bold mt-1.5 text-[#2a56b8]">{w.kickbacks === 1 ? tr("1 kickback pt from collected drops") : tr("{0} kickback pts from collected drops", [w.kickbacks])}</p>
          )}
          <div className="mt-3 border-t-2 border-dashed border-black/30 pt-3 flex items-center gap-3">
            <span className="flex-1 flex flex-wrap gap-1" aria-hidden>
              {Array.from({ length: BADGES_PER_COPY }, (_, i) => (
                <span key={i} className={cn('w-4 h-4 rounded-full border-2', i < filled ? 'border-black/85 bg-[#1a1a1a] shadow-[inset_0_1px_2px_rgba(255,255,255,0.15)]' : 'border-black/25')} />
              ))}
            </span>
            <span className="font-mono text-[11px] font-bold shrink-0">
              {w.balance}/{BADGES_PER_COPY}
              {w.spent > 0 && tr(" · {0} spent", [w.spent])}
            </span>
          </div>
          <button
            type="button"
            onClick={trade}
            disabled={w.balance < BADGES_PER_COPY}
            aria-label={tr("Trade badges for a card copy")}
            className="mt-3 w-full min-h-11 rounded-xl border-[2.5px] border-black/85 bg-accent text-accent-foreground text-[13px] font-black shadow-[2px_3px_0_rgba(0,0,0,0.55)] disabled:opacity-40 active:translate-y-px"
          >
            {tr("Trade")}{" "}{BADGES_PER_COPY}
          </button>
        </div>
      )}
    </div>
  );
}
