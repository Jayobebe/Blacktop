import { ChevronRight, Heart } from 'lucide-react';
import { HeaderButton } from '@/components/PageHeader';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';
import { isGoing } from '../lib/followMaths';
import { openFollowSheet, useFollow } from '../lib/followStore';
import { useFollowOffered } from '../lib/offered';

/** Opens the link's sheet: a pill on the ride screen (how many are watching), an icon in a lobby's header. */
export function FollowButton({ variant }: { variant: 'pill' | 'icon' }) {
  const offered = useFollowOffered();
  const { link, watching } = useFollow();
  if (!offered) return null;
  const on = isGoing(link);
  const label = on ? tr("Family link is on. {0} watching", [watching]) : tr("Follow my ride");
  if (variant === 'icon')
    return (
      <HeaderButton data-tip="follow" onClick={() => openFollowSheet()} aria-label={label} title={label} active={on}>
        <Heart className={cn('w-5 h-5 text-accent', on && 'fill-current')} />
      </HeaderButton>
    );
  return (
    <button
      type="button"
      data-tip="ride-follow"
      onClick={() => openFollowSheet()}
      aria-label={label}
      className="glove-hit flex items-center gap-1 text-accent text-xs font-medium px-2 py-0.5 bg-accent/10 rounded pressable"
    >
      <Heart className={cn('w-3 h-3', on && 'fill-current')} />
      {on && watching > 0 ? watching : null}
    </button>
  );
}

/** Settings → Safety. */
export function FollowRow() {
  const offered = useFollowOffered();
  const { link } = useFollow();
  if (!offered) return null;
  return (
    <button type="button" onClick={() => openFollowSheet()} className="w-full flex items-center gap-3 rounded-xl frost-accent bg-card/60 px-3 py-3 text-left touch-target">
      <Heart className={cn('w-5 h-5 text-accent shrink-0', isGoing(link) && 'fill-current')} />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{tr("Follow my ride")}</span>
        <span className="block text-[11px] text-muted-foreground">{isGoing(link) ? tr("Your link is on") : tr("A private link so family can see your ride on a live map, with no app")}</span>
      </span>
      <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
    </button>
  );
}
