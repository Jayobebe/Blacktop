import { useNavigate } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { tr } from '@/lib/i18n';
import { heldRoads, useRoadsHeld } from '../lib/roadCards';
import { roadPicture } from './RoadCard';

/** On a ride's page: the road cards it earned. */
export function RideRoadCards({ rideId }: { rideId: string }) {
  const held = useRoadsHeld();
  const navigate = useNavigate();
  return (
    <>
      {heldRoads(held)
        .filter((r) => held[r.id].ride === rideId)
        .map((r) => (
          <button key={r.id} type="button" onClick={() => navigate(`/world?road=${r.id}`)} className="w-full flex items-center gap-3 rounded-2xl bg-card border border-border/40 p-3 text-left">
            <img src={roadPicture(r.id)} alt="" className="w-[4.6rem] aspect-[4/3] rounded-lg border border-black/50 object-cover [image-rendering:pixelated] shrink-0" />
            <span className="flex-1 min-w-0">
              <span className="block text-xs text-accent font-semibold">{tr("Road card earned")}</span>
              <span className="block text-sm font-semibold line-clamp-2">{r.name}</span>
            </span>
            <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
          </button>
        ))}
    </>
  );
}
