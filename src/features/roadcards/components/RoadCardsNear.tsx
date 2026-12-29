import { useNavigate } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { tr } from '@/lib/i18n';
import { kmText } from '@/lib/units';
import { roadsNear, useRoadsHeld } from '../lib/roadCards';
import { roadPicture } from './RoadCard';

/** How far off a road still counts as one to go for, km. */
const REACH_KM = 250;

/** On Your roads, above the bendy roads near by: the great ones within reach whose card isn't held. */
export function RoadCardsNear({ at }: { at: { lat: number; lng: number } | null }) {
  const held = useRoadsHeld();
  const navigate = useNavigate();
  const close = at ? roadsNear(held, at).filter((n) => n.km < REACH_KM).slice(0, 3) : [];
  if (!close.length) return null;
  return (
    <li className="rounded-2xl border border-white/[0.06] bg-card overflow-hidden" data-road-cards>
      <p className="px-3 pt-2.5 pb-1 text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">{tr("Road cards to earn")}</p>
      {close.map(({ road, km }) => (
        <button key={road.id} type="button" onClick={() => navigate(`/world?road=${road.id}`)} className="w-full min-h-14 flex items-center gap-3 px-3 py-2 text-left">
          <img src={roadPicture(road.id)} alt="" className="w-12 aspect-[4/3] rounded-md border border-black/50 object-cover [image-rendering:pixelated] shrink-0" />
          <span className="flex-1 min-w-0">
            <span className="block text-sm font-semibold leading-snug line-clamp-2">{road.name}</span>
            <span className="block text-xs text-muted-foreground">
              {[kmText(road.m / 1000), tr("{0} away", [kmText(km)]), held[road.id]?.share ? tr("{0}% ridden", [Math.max(1, Math.floor(held[road.id].share * 100))]) : null].filter(Boolean).join(' · ')}
            </span>
          </span>
          <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
        </button>
      ))}
    </li>
  );
}
