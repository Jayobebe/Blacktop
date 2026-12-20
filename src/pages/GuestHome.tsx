import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { PixelLoader } from '@/components/PixelLoader';
import { useConvoyState } from '@/features/convoy';
import { RideSummary } from '@/features/ride/components/RideSummary';
import { useGuest } from '@/features/guest/lib/guest';
import { endGuest } from '@/features/guest/lib/guestSetup';
import { tr } from '@/lib/i18n';

/**
 * Where a guest (features/guest) lands whenever they aren't in the lobby or riding: back into
 * the convoy while they're in one; after the ride, its receipt over the Blacktop backdrop with
 * Save, and Done, which takes everything off the phone and the server.
 */
export default function GuestHome() {
  const guest = useGuest();
  const { convoy } = useConvoyState();
  const navigate = useNavigate();
  const [ending, setEnding] = useState(false);

  if (convoy.id && !guest?.receipt) return <Navigate to="/lobby" replace />;

  const done = async () => {
    setEnding(true);
    await endGuest();
  };
  const receipt = guest?.receipt ?? null;

  return (
    <div className="min-h-dvh safe-top safe-bottom px-4 py-6 flex flex-col items-center overflow-y-auto">
      <div className="w-full max-w-[360px] my-auto space-y-5">
        {receipt ? (
          <>
            <p className="text-center text-sm text-muted-foreground">
              {tr("Thanks for riding, {0}. Save your receipt: nothing from this ride is kept once you're done.", [guest?.name ?? ''])}
            </p>
            <RideSummary
              variant="embedded"
              members={[]}
              rideStats={receipt.stats}
              convoy={receipt.convoy}
              passenger={receipt.passenger}
              bikeName={receipt.passenger?.vehicle ?? null}
              bikePhoto={receipt.passenger?.photo ?? null}
              printedAt={receipt.endedAt}
            />
          </>
        ) : (
          <div className="frost rounded-2xl p-5 text-center space-y-2">
            <h1 className="text-xl font-bold">{tr("You're not in a ride")}</h1>
            <p className="text-sm text-muted-foreground">{tr("Scan a convoy's QR with your phone's camera to join one, or finish here.")}</p>
            <Button variant="outline" onClick={() => navigate('/join-convoy')} className="w-full h-12 mt-2">
              {tr("Enter a convoy code")}
            </Button>
          </div>
        )}
        <Button onClick={done} disabled={ending} className="w-full h-12 text-base font-semibold">
          {ending ? <PixelLoader className="w-5 h-5 mr-2" /> : null}
          {tr("Done")}
        </Button>
        <p className="text-center text-xs text-muted-foreground">
          {tr("Done takes your name and this ride off Blacktop. Want to keep your rides next time? Set up Blacktop after.")}
        </p>
      </div>
    </div>
  );
}
