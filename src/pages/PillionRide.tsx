import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Mic, MicOff, LogOut, Map as MapIcon } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { PageHeader, HeaderButton } from '@/components/PageHeader';
import { useConvoyState, getConvoySnapshot } from '@/features/convoy';
import { useProfile } from '@/features/profile';
import { useVoiceChannel, unlockIOSAudio } from '@/features/voice';
import { useRescue, RescueAlert, CrashCheckPrompt, HoldRescueButton } from '@/features/rescue';
import { useConvoyMergeSync, useProximityState } from '@/features/proximity';
import { useRideRole, setPillionRiding, clearRideRole, useReactionsListener, sendReaction, REACTIONS, WAVE, rideWith, usePassengerRide, usePassengerCopy, savePassengerRide } from '@/features/pillion';
import { useWakeLock } from '@/hooks/useWakeLock';
import { useBackgroundAudio } from '@/hooks/useBackgroundAudio';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';
import { PageTips } from '@/features/guide';
import { flyReceipt } from '@/features/ride';
import { heightsForRide } from '@/features/ride/lib/rideHeights';
import { autoNameRide } from '@/features/ride/lib/rideNames';
import { milesText } from '@/lib/units';

// The map loads on demand: this screen opens eagerly, and MapLibre must stay out of its first load.
const PassengerMap = lazy(() => import('@/features/pillion/components/PassengerMap'));

/**
 * Passenger screen for a convoy ride: voice, Wave / emoji reactions, rescue
 * and a map that follows the bike (`PassengerMap`, nothing drawn on it) —
 * no stats, no ride recording (the operator's phone does all of that).
 */
export default function PillionRide() {
  const navigate = useNavigate();
  const { convoy, leaveConvoy, joinConvoy } = useConvoyState();
  const { user, profile } = useProfile();
  const role = useRideRole();
  const proximity = useProximityState();
  const userId = user?.id ?? null;
  const name = profile.name || 'Pillion';

  const { isConnected, isMuted, speakingUsers, connect, disconnect, toggleMute } = useVoiceChannel(convoy.id ?? undefined);
  const { rescueRequests, hasPendingRescue, sendRescueRequest, dismissRescue, cancelRescueRequest, respondToRescue } = useRescue(
    convoy.id,
    convoy.isLeader,
    userId,
    name,
  );
  useReactionsListener(convoy.id, userId);
  // This passenger's copy of their rider's ride (pillion/lib/passengerRide).
  const copy = usePassengerRide();
  usePassengerCopy(convoy.id, { id: userId, name });
  // Follow the convoy through a merge/unmerge like any other member.
  useConvoyMergeSync({
    convoy,
    userId,
    actions: { joinConvoy, leaveConvoy, attachRide: () => {}, getConvoyId: () => getConvoySnapshot().id },
  });

  const wakeLock = useWakeLock();
  useEffect(() => {
    wakeLock.request();
    return () => {
      void wakeLock.release();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useBackgroundAudio(isConnected && convoy.members.length > 1);

  const [confirmRescue, setConfirmRescue] = useState(false);
  const [showMap, setShowMap] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);

  // Remember we're mid-ride so a reload comes straight back here.
  useEffect(() => {
    if (role.role === 'pillion' && !role.riding) setPillionRiding(true);
  }, [role.role, role.riding]);

  // The ride goes in this passenger's History, and its receipt prints over Home.
  const finishRide = () => {
    const ride = savePassengerRide();
    if (!ride) return;
    void autoNameRide(ride.id, null);
    void heightsForRide(ride.id);
    flyReceipt({
      rideId: ride.id,
      members: [],
      rideStats: { duration: ride.duration, distance: ride.distance, maxSpeed: ride.maxSpeed, averageSpeed: ride.averageSpeed },
      bikeName: ride.passenger?.vehicle ?? null,
      bikePhoto: ride.passenger?.photo ?? null,
      passenger: ride.passenger,
    });
  };
  // Only one other rider: that's who they're with. A scanned rider's name comes from the member list.
  const riders = convoy.members.filter((m) => m.userId !== userId);
  const withMember = riders.find((m) => m.userId === copy.rider?.userId);
  useEffect(() => {
    if (copy.rider && withMember && copy.rider.name !== withMember.name) rideWith({ ...copy.rider, name: withMember.name });
    else if (!copy.rider && riders.length === 1) rideWith({ userId: riders[0].userId, name: riders[0].name });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [copy.rider?.userId, withMember?.name, riders.length]);

  // Ride over: the leader ended it (convoy goes inactive). Ignore the brief
  // gap while moving between convoys in a merge.
  const endedRef = useRef(false);
  useEffect(() => {
    if (convoy.isRestoring || convoy.isActive || proximity.busy) return;
    const t = setTimeout(() => {
      if (endedRef.current || getConvoySnapshot().isActive) return;
      endedRef.current = true;
      disconnect();
      finishRide();
      clearRideRole();
      toast.info(tr("Ride over"), { description: tr("Thanks for riding pillion.") });
      navigate('/', { replace: true });
    }, 3000);
    return () => clearTimeout(t);
  }, [convoy.isActive, convoy.isRestoring, proximity.busy, disconnect, navigate]);

  const handleVoice = async () => {
    unlockIOSAudio();
    if (!isConnected) {
      const res = await connect();
      if (!res.success) {
        toast.error(tr("Could not join voice"), { description: res.error || tr("Check microphone permission") });
        return;
      }
      toast.success(tr("Voice on"), { description: tr("You're live. Tap again to mute.") });
      return;
    }
    toggleMute();
  };

  const handleRescue = () => {
    if (hasPendingRescue) {
      void cancelRescueRequest();
      return;
    }
    // Asked first, on the same "Are you okay?" card as the ride screen: No sends it.
    setConfirmRescue(true);
  };
  const sendRescue = () => {
    setConfirmRescue(false);
    navigator.geolocation.getCurrentPosition(
      (pos) => void sendRescueRequest(pos.coords.latitude, pos.coords.longitude),
      () => toast.error(tr("Unable to get your location")),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 5000 },
    );
  };

  const handleLeave = async () => {
    if (!confirmLeave) {
      setConfirmLeave(true);
      setTimeout(() => setConfirmLeave(false), 4000);
      return;
    }
    endedRef.current = true;
    disconnect();
    finishRide();
    await leaveConvoy();
    clearRideRole();
    navigate('/', { replace: true });
  };

  const react = async (emoji: string) => {
    if (!userId) return;
    const sent = await sendReaction(userId, name, emoji);
    if (sent) toast(tr("{0}  Sent", [emoji]), { duration: 1200 });
  };

  const leader = convoy.members.find((m) => m.isLeader);
  const others = convoy.members.filter((m) => m.userId !== userId);

  return (
    <div className="h-dvh max-h-dvh overflow-y-auto flex flex-col p-4 landscape:p-3 safe-top safe-bottom">
      <RescueAlert
        requests={rescueRequests}
        isLeader={false}
        onAddWaypoint={() => {}}
        onRespond={respondToRescue}
        onDismiss={dismissRescue}
      />

      {/* First-time tip */}
      <PageTips
        page="pillion"
        scroll
        when={!confirmRescue && !showMap && rescueRequests.length === 0}
        tips={[{ target: '[data-tip="pillion-reactions"]', text: tr("Tap a reaction to signal the whole convoy without talking.") }]}
      />
      <PageTips
        page="pillion-more"
        when={!confirmRescue && !showMap && rescueRequests.length === 0}
        tips={[{ target: '[data-tip="pillion-map"]', text: tr("A map that follows the bike, with the other riders on it. Pan it to look around; it comes back by itself.") }]}
      />

      <PageTips
        page="pillion-with"
        when={!confirmRescue && !showMap && rescueRequests.length === 0}
        tips={[{ target: '[data-tip="pillion-with"]', text: tr("This ride goes in your History too, on yellow paper with the vehicle you rode in. It never counts as your own riding.") }]}
      />

      <PageHeader
        title={tr("Pillion")}
        subtitle={`${leader ? tr("{0}'s convoy", [leader.name]) : tr("Convoy")} · ${convoy.members.length === 1 ? tr("1 rider") : tr("{0} riders", [convoy.members.length])}`}
        backTo={false}
        right={
          <HeaderButton data-tip="pillion-map" onClick={() => setShowMap(true)} aria-label={tr("Map")}>
            <MapIcon className="w-5 h-5" />
          </HeaderButton>
        }
      />

      {/* Voice */}
      <div className="flex flex-col items-center gap-3 py-4">
        <button
          onClick={handleVoice}
          className={cn(
            'w-28 h-28 rounded-2xl flex items-center justify-center transition-all touch-target',
            isConnected && !isMuted
              ? 'bg-ptt-active shadow-glow'
              : isConnected
                ? 'bg-accent/20 border-2 border-accent/60'
                : 'bg-card border-2 border-border',
          )}
          aria-label={!isConnected ? tr("Join voice") : isMuted ? tr("Unmute") : tr("Mute")}
        >
          {isConnected && !isMuted ? (
            <Mic className="w-12 h-12 text-background" />
          ) : (
            <MicOff className={cn('w-12 h-12', isConnected ? 'text-accent' : 'text-muted-foreground')} />
          )}
        </button>
        <p className="text-sm text-muted-foreground">
          {!isConnected ? tr("Tap to join voice") : isMuted ? tr("Muted · tap to talk") : tr("Live · tap to mute")}
        </p>
        {others.length > 0 && (
          <div className="flex flex-wrap justify-center gap-1.5 max-w-sm">
            {others.map((m) => (
              <span
                key={m.userId}
                className={cn(
                  'px-2.5 py-1 rounded-full text-xs border transition-colors',
                  speakingUsers.has(m.userId) ? 'border-accent bg-accent/20 text-accent' : 'border-border/60 text-muted-foreground',
                )}
              >
                {m.name}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Whose ride goes in this passenger's History */}
      {riders.length > 0 && (
        <div data-tip="pillion-with" className="mb-4 rounded-2xl border border-[hsl(48_90%_55%)]/30 bg-card p-3 space-y-2">
          <p className="text-xs text-muted-foreground">
            {copy.startedAt
              ? tr("Riding with {0}: {1} so far. It goes in your History at the end.", [copy.rider?.name || tr("Rider"), milesText(copy.distance)])
              : copy.rider
                ? tr("Riding with {0}. Waiting for their phone to share the ride.", [copy.rider.name || tr("Rider")])
                : tr("Who are you riding with? Their ride goes in your History, as a passenger.")}
          </p>
          {riders.length > 1 && (
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={tr("Riding with")}>
              {riders.map((m) => (
                <button
                  key={m.userId}
                  role="radio"
                  aria-checked={copy.rider?.userId === m.userId}
                  onClick={() => rideWith({ userId: m.userId, name: m.name })}
                  className={cn('min-h-11 px-3 rounded-xl border text-sm', copy.rider?.userId === m.userId ? 'border-[hsl(48_90%_55%)] bg-[hsl(48_90%_55%)]/15' : 'border-border text-muted-foreground')}
                >
                  {m.name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Wave + reactions */}
      <div className="space-y-3">
        <Button onClick={() => react(WAVE)} className="w-full h-14 text-lg font-semibold">
          <span className="text-2xl mr-2">{WAVE}</span>{" "}{tr("Wave")}
        </Button>
        <div data-tip="pillion-reactions" className="grid grid-cols-4 gap-2">
          {REACTIONS.map((r) => (
            <button
              key={r.emoji}
              onClick={() => react(r.emoji)}
              className="aspect-square rounded-2xl bg-card border border-border/60 text-3xl flex items-center justify-center hover:bg-secondary active:scale-95 transition-all"
              aria-label={r.label}
              title={r.label}
            >
              {r.emoji}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1" />

      {showMap && (
        <Suspense fallback={null}>
          <PassengerMap onClose={() => setShowMap(false)} />
        </Suspense>
      )}

      {confirmRescue && <CrashCheckPrompt manual timeoutSec={20} onImFine={() => setConfirmRescue(false)} onTimeout={() => setConfirmRescue(false)} onSendNow={sendRescue} />}

      {/* Rescue + leave */}
      <div className="space-y-2 pt-4">
        <HoldRescueButton
          onHeld={handleRescue}
          onTap={hasPendingRescue ? handleRescue : undefined}
          fill="bg-[hsl(var(--burn)/0.25)]"
          className={cn(
            'w-full h-14 rounded-md text-base font-semibold border-2 bg-transparent',
            hasPendingRescue
              ? 'border-[hsl(var(--burn))] text-[hsl(var(--burn))] animate-pulse'
              : 'border-[hsl(var(--burn)/0.7)] text-[hsl(var(--burn))]',
          )}
        >
          {/* The same R as the ride screen's rescue button. */}
          <span aria-hidden className="mr-2 flex h-7 w-7 items-center justify-center rounded-full text-sm font-black leading-none bg-[hsl(var(--burn))] text-white">
            R
          </span>
          {hasPendingRescue ? tr("Rescue sent · tap to cancel") : tr("Hold to request rescue")}
        </HoldRescueButton>
        <Button onClick={handleLeave} variant="ghost" className="w-full h-11 text-muted-foreground">
          <LogOut className="w-4 h-4 mr-2" />
          {confirmLeave ? tr("Tap again to leave the convoy") : tr("Leave convoy")}
        </Button>
      </div>

    </div>
  );
}
