import { useMemo } from 'react';
import PassengerMap from './PassengerMap';
import { PacenoteDeck } from './PacenoteDeck';
import { usePassengerPacenotes } from '../hooks/usePassengerPacenotes';

/**
 * The passenger screen's top two thirds, loaded on its own (MapLibre stays out of the screen's
 * first load): the map following the bike with its live speed (a tap opens it full screen), and
 * under it the pace notes for the road ahead as cards.
 */
export default function PassengerPanels({
  mapOpen,
  onOpenMap,
  onCloseMap,
  leaderName,
}: {
  mapOpen: boolean;
  onOpenMap: () => void;
  onCloseMap: () => void;
  leaderName: string | null;
}) {
  const notes = usePassengerPacenotes();
  const line = useMemo(() => notes.line, [notes.line]);
  return (
    <>
      <div className="min-h-0 min-w-0 flex-1 landscape:h-full">
        <PassengerMap expanded={mapOpen} onExpand={onOpenMap} onClose={onCloseMap} route={line} along={notes.line ? notes.along : null} />
      </div>
      <div data-tip="pillion-notes" className="min-h-0 min-w-0 flex-1 landscape:flex-[1.15] landscape:h-full pt-1 pb-5 short:pt-0">
        <PacenoteDeck data={notes} leaderName={leaderName} />
      </div>
    </>
  );
}
