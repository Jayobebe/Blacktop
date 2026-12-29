import { Check } from 'lucide-react';
import { tr } from '@/lib/i18n';
import { kmText } from '@/lib/units';
import { cn } from '@/lib/utils';
import type { FoundRoad } from '../hooks/useFoundRoads';

/** A road card in a list of search results. Its button carries `data-road`. */
export function RoadRow({ found: { road, held, km }, onPick, className }: { found: FoundRoad; onPick: () => void; className?: string }) {
  return (
    <button type="button" data-road={road.id} onClick={onPick} className={cn('w-full flex items-center gap-3 p-3 text-left hover:bg-accent/10 active:bg-accent/20 transition-colors border-b border-border', className)}>
      <img src={`/roads/${road.id}.png`} alt="" className="w-10 aspect-[4/3] rounded-md border border-black/50 object-cover [image-rendering:pixelated] shrink-0" />
      <span className="flex-1 min-w-0">
        <span className="block font-semibold text-sm truncate">{road.name}</span>
        <span className="flex items-center gap-1 text-xs text-muted-foreground whitespace-nowrap overflow-hidden">
          {held?.at && <Check className="w-3 h-3 text-accent shrink-0" aria-hidden />}
          <span className="truncate">{[tr("Road card"), held?.at ? tr("Earned") : held?.share ? tr("{0}% ridden", [Math.max(1, Math.floor(held.share * 100))]) : kmText(road.m / 1000)].join(' · ')}</span>
        </span>
      </span>
      {km != null && <span className="text-[10px] font-mono text-muted-foreground/80 shrink-0 ml-1">{kmText(km)}</span>}
    </button>
  );
}
