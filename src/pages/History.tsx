import { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useRideHistory, burnExpiredTrips, type BurnTripsInterval } from '@/features/ride';
import { useSettings } from '@/features/settings';
import { useGarage } from '@/features/garage';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { toast } from 'sonner';
import { Map as MapIcon, Users, User, UserRound, Clock, Route, Pencil, Star, Flame, ChevronDown, Trophy, Timer, Zap, Disc3 as BikeIcon } from 'lucide-react';
import { formatDuration, formatDistance, formatDate, formatSpeed, getDistanceLabel, getSpeedLabel } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useExperience } from '@/features/experience';
import { HeaderButton, PageHeader } from '@/components/PageHeader';
import { tr } from '@/lib/i18n';
import { PageTips } from '@/features/guide';
import { PEAK_HIDDEN, usePeaksHidden } from '@/features/ride';
import { useTrips, legCount, tripFinished, type Trip } from '@/features/ride/lib/trips';
import type { RideSession } from '@/types/blacktop';
import { isDemoRideNew, isRideNew, useHistorySeen } from '@/features/ride/lib/historySeen';
import { isDemoModeActive } from '@/lib/demoMode';

const BURN_LABELS: Record<BurnTripsInterval, string> = {
  off: 'Off',
  week: tr("Every week"),
  month: tr("Every month"),
};

export default function History() {
  useHistorySeen();
  const demoOn = isDemoModeActive();
  const peaksHidden = usePeaksHidden();
  const navigate = useNavigate();
  const { allRides: rides, updateRideName, updateRideBike, toggleRideStarred } = useRideHistory();
  const trips = useTrips();
  const tripById = new Map(trips.map((t) => [t.id, t]));
  const shownTrips = new Set<string>();
  const { settings, updateSetting } = useSettings();
  const { terms, showGroup } = useExperience();
  const { bikes } = useGarage();
  const [editingRideId, setEditingRideId] = useState<string | null>(null);
  const [editedName, setEditedName] = useState('');
  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editingRideId && nameInputRef.current) {
      nameInputRef.current.focus();
      nameInputRef.current.select();
    }
  }, [editingRideId]);

  const handleEditStart = (rideId: string, currentName: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingRideId(rideId);
    setEditedName(currentName);
  };

  const handleNameSave = (rideId: string) => {
    updateRideName(rideId, editedName);
    setEditingRideId(null);
  };

  const handleBurnChange = (value: string) => {
    const interval = value as BurnTripsInterval;
    updateSetting('burnTripsInterval', interval);
    if (interval === 'off') {
      toast(tr("Burn trips off"), { description: tr("{0} stay until you delete them.", [terms.Rides]) });
      return;
    }
    const burned = burnExpiredTrips(interval);
    const age = interval === 'week' ? 'a week' : 'a month';
    toast.success(tr("Burning unstarred {0} older than {1}", [terms.rides, age]), {
      description: burned > 0
        ? tr("{0} burned now. Your totals and stats are kept.", [burned])
        : tr("Star a ride to keep it. Your totals and stats are kept."),
    });
  };

  const handleNameKeyDown = (e: React.KeyboardEvent, rideId: string) => {
    if (e.key === 'Enter') {
      handleNameSave(rideId);
    } else if (e.key === 'Escape') {
      setEditingRideId(null);
    }
  };

  return (
    <div className="h-dvh max-h-dvh overflow-hidden flex flex-col p-4 landscape:p-3 safe-top safe-bottom">
      {/* Header */}
      <PageHeader
        title={tr("{0} history", [terms.Ride])}
        subtitle={tr("{0} recorded", [`${rides.length} ${rides.length === 1 ? terms.ride : terms.rides}`])}
        backTo="/"
        right={
          <>
          <HeaderButton data-tip="history-roads" onClick={() => navigate('/roads')} aria-label={tr("Your roads")}>
            <MapIcon className="w-5 h-5 text-accent" />
          </HeaderButton>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                data-tip="history-burn"
                className={cn(
                  'pressable h-10 px-3.5 rounded-xl flex items-center gap-1.5 frost-accent text-[13px] font-medium',
                  settings.burnTripsInterval !== 'off' ? 'text-[hsl(var(--burn))]' : 'text-foreground',
                )}
                aria-label={tr("Burn trips: {0}", [BURN_LABELS[settings.burnTripsInterval]])}
              >
                <Flame className="w-4 h-4" />
                {tr("Burn trips")}
                <ChevronDown className="w-3.5 h-3.5 opacity-70" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
                {tr("Unstarred {0} are wiped to save storage. Totals and stats stay.", [terms.rides])}
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuRadioGroup value={settings.burnTripsInterval} onValueChange={handleBurnChange}>
                <DropdownMenuRadioItem value="week">{BURN_LABELS.week}</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="month">{BURN_LABELS.month}</DropdownMenuRadioItem>
                <DropdownMenuSeparator />
                <DropdownMenuRadioItem value="off">{BURN_LABELS.off}</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          </>
        }
      />

      {/* First-time tips. Burn trips is always there; the other two need something recorded, so they're their own set. */}
      <PageTips
        page="history"
        tips={[
          { target: '[data-tip="history-burn"]', text: tr("Burn trips wipes anything unstarred older than a week or a month to save storage. Your totals and stats stay.") },
        ]}
      />
      <PageTips
        page="history-rides"
        when={rides.length > 0 && !editingRideId}
        tips={[
          { target: '[data-tip="history-ride"]', text: tr("Tap an entry for its route, its receipt and a recap card to share.") },
          { target: '[data-tip="history-star"]', text: tr("Star the ones you want to keep. Starred entries are never burned.") },
        ]}
      />

      <PageTips
        page="history-roads"
        when={!editingRideId}
        tips={[{ target: '[data-tip="history-roads"]', text: tr("Every road you've ridden, on one map, and good ones near you still to ride.") }]}
      />
      <PageTips
        page="history-trips"
        when={!editingRideId}
        tips={[{ target: '[data-tip="history-trip"]', text: tr("A trip's legs fold into one card. Tap it for the whole trip's receipt, or to carry on.") }]}
      />
      {/* Rides List */}
      <div className="flex-1 overflow-y-auto min-h-0 space-y-3 landscape:space-y-2 pr-1">
        {rides.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 landscape:py-8 text-center animate-fade-in">
            <div className="w-16 h-16 rounded-2xl bg-card/50 border border-border/30 flex items-center justify-center mb-4">
              <Route className="w-8 h-8 text-muted-foreground/50" />
            </div>
            <p className="text-muted-foreground font-medium">{tr("No {0} yet", [terms.rides])}</p>
            <p className="text-sm text-muted-foreground/70 mt-1">{tr("Start your first {0} to see it here", [terms.ride])}</p>
          </div>
        ) : (
          rides.map((ride, index) => {
            // A trip's rides fold into one card, where its latest leg sits.
            const trip = ride.trip ? tripById.get(ride.trip.tripId) : undefined;
            if (trip) {
              if (shownTrips.has(trip.id)) return null;
              shownTrips.add(trip.id);
              return <TripCard key={trip.id} trip={trip} rides={rides} index={index} />;
            }
            const isLatest = index === 0;
            const displayName = ride.name || formatDate(ride.startedAt);
            const hasBadges = settings.collectiblesEnabled && ride.earnedBadges && ride.earnedBadges.length > 0;
            return (
              // A row with buttons of its own on it (star, rename): a button can't hold buttons, so it's a div that acts as one.
              <div
                key={ride.id}
                data-tip="history-ride"
                role="button"
                tabIndex={0}
                onClick={() => navigate(`/ride/${ride.id}`)}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
                  e.preventDefault();
                  navigate(`/ride/${ride.id}`);
                }}
                className={cn(
                  "pressable w-full bg-card border rounded-[20px] p-4 landscape:p-3 text-left hover:bg-secondary/60 transition-colors animate-slide-up touch-target cursor-pointer",
                  isLatest ? "border-accent/35" : "border-white/[0.06]",
                  // Not opened yet: it glows, as History's button on Home does while it's there.
                  (demoOn ? isDemoRideNew(ride, rides) : isRideNew(ride)) && "news-glow",
                )}
                style={{ animationDelay: `${index * 60}ms` }}
              >
                <div className={cn("flex items-start justify-between", settings.speedFocusEnabled && "mb-2 landscape:mb-1.5")}>
                  <div className="flex-1 min-w-0">
                    {editingRideId === ride.id ? (
                      <Input
                        ref={nameInputRef}
                        value={editedName}
                        onChange={(e) => setEditedName(e.target.value)}
                        onBlur={() => handleNameSave(ride.id)}
                        onKeyDown={(e) => handleNameKeyDown(e, ride.id)}
                        onClick={(e) => e.stopPropagation()}
                        maxLength={30}
                        className="h-8 text-sm font-medium rounded-xl"
                        placeholder={tr("{0} name", [terms.Ride])}
                      />
                    ) : (
                      <div className="flex items-center gap-2">
                        <p className="font-semibold text-sm leading-snug line-clamp-2 [overflow-wrap:anywhere]">{displayName}</p>
                        <button
                          data-tip="history-star"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleRideStarred(ride.id);
                          }}
                          className={cn(
                            "p-1.5 rounded-lg hover:bg-white/[0.07] transition-colors",
                            ride.starred ? "text-accent" : "text-muted-foreground hover:text-foreground",
                          )}
                          aria-label={ride.starred ? tr("Unstar") : tr("Star to keep")}
                          aria-pressed={!!ride.starred}
                        >
                          <Star className={cn("w-3.5 h-3.5", ride.starred && "fill-current")} />
                        </button>
                        <button
                          onClick={(e) => handleEditStart(ride.id, ride.name || '', e)}
                          className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-white/[0.07] transition-colors"
                          aria-label={tr("Rename")}
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                    <div className="flex items-center gap-2 mt-1 flex-wrap">
                      {ride.passenger ? (
                        <span className="flex items-center gap-1 text-[10px] text-[hsl(48_90%_60%)] bg-[hsl(48_90%_55%)]/10 px-2 py-0.5 rounded-lg font-medium">
                          <UserRound className="w-2.5 h-2.5" />
                          {ride.passenger.vehicle ? tr("Passenger · {0}", [ride.passenger.vehicle]) : tr("Passenger")}
                        </span>
                      ) : ride.isConvoyRide ? (
                        <span className="flex items-center gap-1 text-[10px] text-[hsl(212_80%_66%)] bg-[hsl(212_80%_60%)]/10 px-2 py-0.5 rounded-lg font-medium">
                          <Users className="w-2.5 h-2.5" />
                          {tr("Convoy")}
                        </span>
                      ) : showGroup ? (
                        // Solo-only riders don't need every card labelled "Solo".
                        <span className="flex items-center gap-1 text-[10px] text-muted-foreground bg-muted/50 px-2 py-0.5 rounded-lg font-medium">
                          <User className="w-2.5 h-2.5" />
                          {tr("Solo")}
                        </span>
                      ) : null}
                      {ride.track && (
                        <span className="flex items-center gap-1 text-[10px] text-[hsl(330_81%_60%)] bg-[hsl(330_81%_60%)]/10 px-2 py-0.5 rounded-lg font-medium">
                          <Zap className="w-2.5 h-2.5" />
                          {ride.track.trackName}
                        </span>
                      )}
                      {hasBadges && (
                        <span className="flex items-center gap-1 text-[10px] text-yellow-400 bg-yellow-500/10 px-2 py-0.5 rounded-lg font-medium">
                          <Trophy className="w-2.5 h-2.5" />
                          {ride.earnedBadges!.length}
                        </span>
                      )}
                      <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
                        <Clock className="w-2.5 h-2.5" />
                        {formatDuration(ride.duration)}
                      </span>
                      {isLatest && (
                        <span className="text-[10px] text-accent font-semibold">{tr("Latest")}</span>
                      )}
                      {settings.garageEnabled && bikes.length > 0 && !ride.passenger && (
                        <div onClick={(e) => e.stopPropagation()} className="ml-auto">
                          <Select
                            value={ride.bikeId ?? 'none'}
                            onValueChange={(v) => updateRideBike(ride.id, v === 'none' ? null : v)}
                          >
                            <SelectTrigger className="h-6 px-2 py-0 text-[10px] rounded-lg bg-secondary/60 border-border/40 gap-1 w-auto min-w-0">
                              <BikeIcon className="w-2.5 h-2.5 text-muted-foreground" />
                              <SelectValue placeholder={tr("Vehicle")} />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="none">{tr("No vehicle")}</SelectItem>
                              {bikes.map((b) => (
                                <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="text-right flex-shrink-0 ml-3">
                    <p className="font-mono text-xl landscape:text-lg font-bold">{formatDistance(ride.distance, settings.distanceUnit)}</p>
                    <p className="text-[10px] text-muted-foreground">{getDistanceLabel(settings.distanceUnit)}</p>
                  </div>
                </div>
                {settings.speedFocusEnabled && (
                  <div className="flex gap-4 text-xs text-muted-foreground pt-2 border-t border-border/30">
                    <span>{tr("Avg:")}{" "}{formatSpeed(ride.averageSpeed, settings.speedUnit)} {getSpeedLabel(settings.speedUnit)}</span>
                    <span>
                      {tr("Max:")}{" "}
                      {peaksHidden || ride.passenger?.peaks === false ? PEAK_HIDDEN : `${formatSpeed(ride.maxSpeed, settings.speedUnit)} ${getSpeedLabel(settings.speedUnit)}`}
                    </span>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

/**
 * A trip in History: its rides as one card (mint, as its receipts), how many
 * legs are done, and the distance and time of them all; it opens the trip's
 * page with the combined receipt and each leg's own.
 */
function TripCard({ trip, rides, index }: { trip: Trip; rides: RideSession[]; index: number }) {
  const navigate = useNavigate();
  const { settings } = useSettings();
  const mine = rides.filter((r) => r.trip?.tripId === trip.id);
  const distance = mine.reduce((n, r) => n + (r.distance || 0), 0);
  const duration = mine.reduce((n, r) => n + (r.duration || 0), 0);
  const done = tripFinished(trip);
  const open = () => navigate(`/trip/${trip.id}`);
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={open}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          open();
        }
      }}
      data-tip="history-trip"
      className={cn(
        "pressable w-full bg-card border border-[hsl(150_55%_50%)]/35 rounded-[20px] p-4 landscape:p-3 text-left hover:bg-secondary/60 transition-colors animate-slide-up touch-target cursor-pointer",
        mine.some((r) => (isDemoModeActive() ? isDemoRideNew(r, rides) : isRideNew(r))) && "news-glow",
      )}
      style={{ animationDelay: `${index * 60}ms` }}
    >
      <p className="font-semibold text-sm truncate">{trip.name}</p>
      <div className="flex items-center gap-2 mt-1 flex-wrap">
        <span className="flex items-center gap-1 text-[10px] text-[hsl(150_55%_58%)] bg-[hsl(150_55%_50%)]/10 px-2 py-0.5 rounded-lg font-medium">
          <Route className="w-2.5 h-2.5" />
          {tr("Trip")}
        </span>
        <span className="text-[10px] font-medium text-muted-foreground">
          {done ? tr("Finished") : tr("Leg {0} of {1}", [trip.legsDone + 1, legCount(trip)])}
        </span>
        {trip.convoy && (
          <span className="flex items-center gap-1 text-[10px] text-[hsl(212_80%_66%)] bg-[hsl(212_80%_60%)]/10 px-2 py-0.5 rounded-lg font-medium">
            <Users className="w-2.5 h-2.5" />
            {tr("Convoy")}
          </span>
        )}
        <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
          <Clock className="w-2.5 h-2.5" />
          {formatDuration(duration)}
        </span>
      </div>
      <div className="flex items-baseline gap-1 mt-2">
        <span className="font-mono text-2xl font-bold">{formatDistance(distance, settings.distanceUnit)}</span>
        <span className="text-xs text-muted-foreground">{getDistanceLabel(settings.distanceUnit)}</span>
        <span className="ml-auto text-[11px] text-muted-foreground">{mine.length === 1 ? tr("1 ride") : tr("{0} rides", [mine.length])}</span>
      </div>
    </div>
  );
}
