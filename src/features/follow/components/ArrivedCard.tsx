import { Check, Heart } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { tr } from '@/lib/i18n';
import { sayArrived, useFollow } from '../lib/followStore';

/** On the card after the ride: the rider's own word that they're back. */
export function ArrivedCard() {
  const { link } = useFollow();
  if (!link) return null;
  const said = link.status === 'arrived';
  return (
    <div className="rounded-2xl bg-card border border-border/40 p-4">
      <div className="flex items-center gap-2 mb-1">
        <Heart className="w-4 h-4 text-accent" />
        <p className="text-sm font-semibold text-foreground">{tr("Let whoever's following know?")}</p>
      </div>
      <p className="text-xs text-muted-foreground mb-3">
        {said ? (link.told === 'arrived' ? tr("Their page says you've arrived safe.") : tr("Their page changes as soon as your phone has signal.")) : tr("Their page says the ride has finished. One tap says you're safe.")}
      </p>
      <Button className="w-full h-12 text-base font-semibold gap-2" variant={said ? 'outline' : 'default'} disabled={said} onClick={sayArrived}>
        {said ? <Check className="w-4 h-4" /> : <Heart className="w-4 h-4" />}
        {tr("I've arrived safe")}
      </Button>
    </div>
  );
}
