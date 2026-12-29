import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Mic, MicOff, LogOut } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/PageHeader';
import { useConvoyState, getConvoySnapshot, convoyRemembered } from '@/features/convoy';
import { useProfile } from '@/features/profile';
import { useVoiceChannel, unlockIOSAudio } from '@/features/voice';
import { useRescue, RescueAlert, CrashCheckPrompt, HoldRescueButton, rescuePosition } from '@/features/rescue';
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

// The map and the pace notes load on their own: this screen opens eagerly, and MapLibre must stay out of its first load.
const PassengerPanels = lazy(() => import('@/features/pillion/components/PassengerPanels'));

/**
 * Passenger screen for a convoy ride, in thirds: the map following the bike with its live speed
 * (a tap opens it full screen), the pace notes for the road ahead as cards to call out to the
 * rider (`PacenoteDeck`), and the buttons in banks swiped sideways (voice, waves and reactions,
 * who they're riding with and leaving) over the rescue button. No ride recording of its own: the
 * rider's phone shares its ride (pillion/lib/passengerRide).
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
      // Still remembered: the phone just couldn't ask (no signal), and will again.
      if (endedRef.current || getConvoySnapshot().isActive || convoyRemembered()) return;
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
    void rescuePosition().then((at) => {
      if (at) void sendRescueRequest(at.lat, at.lng);
      else toast.error(tr("Unable to get your location"));
    });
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
  const tipsFree = !confirmRescue && !showMap && rescueRequests.length === 0;

  const voiceBank = (
    <div className="h-full flex items-center gap-3 landscape:flex-col landscape:justify-center landscape:text-center">
      <button
        onClick={handleVoice}
        className={cn(
          'h-full max-h-24 landscape:h-24 aspect-square rounded-2xl flex items-center justify-center transition-all touch-target shrink-0',
          isConnected && !isMuted
            ? 'bg-ptt-active shadow-glow'
            : isConnected
              ? 'bg-accent/20 border-2 border-accent/60'
              : 'bg-card border-2 border-border',
        )}
        aria-label={!isConnected ? tr("Join voice") : isMuted ? tr("Unmute") : tr("Mute")}
      >
        {isConnected && !isMuted ? (
          <Mic className="w-10 h-10 text-background" />
        ) : (
          <MicOff className={cn('w-10 h-10', isConnected ? 'text-accent' : 'text-muted-foreground')} />
        )}
      </button>
      <div className="min-w-0 flex-1 landscape:flex-none space-y-2">
        <p className="text-sm font-semibold">
          {!isConnected ? tr("Tap to join voice") : isMuted ? tr("Muted · tap to talk") : tr("Live · tap to mute")}
        </p>
        {others.length > 0 && (
          <div className="flex flex-wrap gap-1.5 landscape:justify-center">
            {others.map((m) => (
              <span
                key={m.userId}
                className={cn(
                  'px-2.5 py-1 rounded-lg text-xs border transition-colors',
                  speakingUsers.has(m.userId) ? 'border-accent bg-accent/20 text-accent' : 'border-border/60 text-muted-foreground',
                )}
              >
                {m.name}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  const reactionButton = (r: (typeof REACTIONS)[number]) => (
    <button
      key={r.emoji}
      onClick={() => react(r.emoji)}
      className="min-h-12 rounded-2xl bg-card border border-border/60 text-2xl flex items-center justify-center hover:bg-secondary active:scale-95 transition-all"
      aria-label={r.label}
      title={r.label}
    >
      {r.emoji}
    </button>
  );
  // Wave and the first four, then the rest: every button kept glove-sized.
  const reactBank = (
    <div data-tip="pillion-reactions" className="h-full flex flex-col gap-2">
      <Button onClick={() => react(WAVE)} className="w-full h-12 text-base font-semibold shrink-0">
        <span className="text-xl mr-2">{WAVE}</span>{" "}{tr("Wave")}
      </Button>
      <div className="min-h-0 flex-1 grid grid-cols-4 landscape:grid-cols-2 gap-2">{REACTIONS.slice(0, 4).map(reactionButton)}</div>
    </div>
  );
  const moreBank = <div className="h-full grid grid-cols-4 landscape:grid-cols-2 auto-rows-[minmax(3rem,7rem)] landscape:auto-rows-fr content-center landscape:content-stretch gap-2">{REACTIONS.slice(4).map(reactionButton)}</div>;

  const rideBank = (
    <div className="h-full flex flex-col gap-2">
      {riders.length > 0 && (
        <div data-tip="pillion-with" className="min-h-0 flex-1 overflow-y-auto rounded-2xl border border-[hsl(48_90%_55%)]/30 bg-card p-3 space-y-2">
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
      <Button onClick={handleLeave} variant="ghost" className="w-full h-11 text-muted-foreground shrink-0">
        <LogOut className="w-4 h-4 mr-2" />
        {confirmLeave ? tr("Tap again to leave the convoy") : tr("Leave convoy")}
      </Button>
    </div>
  );

  return (
    <div className="h-dvh max-h-dvh overflow-hidden flex flex-col p-3 gap-2 safe-top safe-bottom short:gap-0">
      <RescueAlert
        requests={rescueRequests}
        isLeader={false}
        onAddWaypoint={() => {}}
        onRespond={respondToRescue}
        onDismiss={dismissRescue}
      />

      {/* First-time tips: the pace notes and the map first, then the buttons. */}
      <PageTips
        page="pillion-notes"
        when={tipsFree}
        tips={[
          { target: '[data-tip="pillion-notes"]', text: tr("Pace notes for the road ahead: call them out to your rider. Each card goes once the corner is passed; flick cards away to read further ahead.") },
          { target: '[data-tip="pillion-map"]', text: tr("Tap the map to open it full screen. It follows the bike, with the other riders on it.") },
          { target: '[data-tip="pillion-banks"]', text: tr("Swipe sideways for more: voice, waves and reactions, and who you're riding with.") },
        ]}
      />
      <PageTips page="pillion-call" when={tipsFree} tips={[{ target: '.note-call', text: tr("When a card lights up, it's time to call it out.") }]} />
      <PageTips
        page="pillion-with"
        when={tipsFree}
        tips={[{ target: '[data-tip="pillion-with"]', text: tr("This ride goes in your History too, on yellow paper with the vehicle you rode in. It never counts as your own riding.") }]}
      />

      {/* A phone on its side, or a very small one, has no height to spare for a title: whose convoy it is goes on the map. */}
      <div className="short:hidden [@media(max-height:620px)]:hidden">
      <PageHeader
        title={tr("Passenger")}
        subtitle={`${leader ? tr("{0}'s convoy", [leader.name]) : tr("Convoy")} · ${convoy.members.length === 1 ? tr("1 rider") : tr("{0} riders", [convoy.members.length])}`}
        backTo={false}
      />
      </div>

      {/* Thirds: the map, the pace notes, the buttons (side by side in landscape). */}
      <div className="min-h-0 flex-1 flex flex-col landscape:flex-row gap-2">
        <Suspense
          fallback={
            <>
              <div className="min-h-0 flex-1 rounded-3xl border border-border/60 bg-card" />
              <div className="min-h-0 flex-1 landscape:flex-[1.15] pt-1 pb-5 short:pt-0"><div className="h-full rounded-3xl frost border border-border/60" /></div>
            </>
          }
        >
          <PassengerPanels mapOpen={showMap} onOpenMap={() => setShowMap(true)} onCloseMap={() => setShowMap(false)} leaderName={leader && leader.userId !== userId ? leader.name : null} />
        </Suspense>

        <div className="min-h-0 flex-1 flex flex-col gap-2 landscape:flex-none landscape:w-[15rem] [@media(max-height:620px)_and_(orientation:portrait)]:flex-[1.45]">
          <ControlBanks banks={REACTIONS.length > 4 ? [voiceBank, reactBank, moreBank, rideBank] : [voiceBank, reactBank, rideBank]} labels={REACTIONS.length > 4 ? [tr("Voice"), tr("Reactions"), tr("More"), tr("Ride")] : [tr("Voice"), tr("Reactions"), tr("Ride")]} />
          {/* Rescue is never swiped away. */}
          <HoldRescueButton
            onHeld={handleRescue}
            onTap={hasPendingRescue ? handleRescue : undefined}
            fill="bg-[hsl(var(--burn)/0.25)]"
            className={cn(
              'w-full h-14 shrink-0 rounded-2xl text-base landscape:px-2 landscape:text-sm font-semibold border-2 bg-transparent',
              hasPendingRescue
                ? 'border-[hsl(var(--burn))] text-[hsl(var(--burn))] animate-pulse'
                : 'border-[hsl(var(--burn)/0.7)] text-[hsl(var(--burn))]',
            )}
          >
            {/* The same R as the ride screen's rescue button. */}
            <span aria-hidden className="mr-2 flex h-7 w-7 items-center justify-center rounded-md text-sm font-black leading-none bg-[hsl(var(--burn))] text-white">
              R
            </span>
            {hasPendingRescue ? tr("Rescue sent · tap to cancel") : tr("Hold to request rescue")}
          </HoldRescueButton>
        </div>
      </div>

      {confirmRescue && <CrashCheckPrompt manual timeoutSec={20} onImFine={() => setConfirmRescue(false)} onTimeout={() => setConfirmRescue(false)} onSendNow={sendRescue} />}
    </div>
  );
}

/**
 * The passenger's buttons in banks swiped sideways (one bank a screen's width, snapping), with a
 * row of labelled pips under them that also move between banks.
 */
function ControlBanks({ banks, labels }: { banks: ReactNode[]; labels: string[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const onScroll = () => {
    const el = box.current;
    if (el) setAt(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
  };
  // Turning the phone changes a bank's width: stay on the one that was showing, never between two.
  const atRef = useRef(at);
  atRef.current = at;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let width = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      el.scrollLeft = atRef.current * width;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const go = (i: number) => {
    const el = box.current;
    if (el) el.scrollTo({ left: i * el.clientWidth, behavior: 'smooth' });
  };
  return (
    <div data-tip="pillion-banks" className="min-h-0 flex-1 flex flex-col gap-1.5">
      <div ref={box} onScroll={onScroll} data-no-swipe className="min-h-0 flex-1 flex overflow-x-auto snap-x snap-mandatory scrollbar-none overscroll-x-contain">
        {banks.map((b, i) => (
          <div key={i} className="h-full w-full shrink-0 snap-start snap-always px-0.5" aria-hidden={i !== at} {...(i !== at ? ({ inert: '' } as Record<string, string>) : {})}>
            {b}
          </div>
        ))}
      </div>
      <div className="flex justify-center gap-1" role="tablist" aria-label={tr("Buttons")}>
        {labels.map((l, i) => (
          <button
            key={l}
            type="button"
            role="tab"
            aria-selected={at === i}
            onClick={() => go(i)}
            className={cn('tall-hit h-6 px-2.5 rounded-md text-[10px] font-semibold uppercase tracking-wider transition-colors', at === i ? 'bg-accent text-accent-foreground' : 'text-muted-foreground')}
          >
            {l}
          </button>
        ))}
      </div>
    </div>
  );
}
