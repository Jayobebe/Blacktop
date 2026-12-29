import { useCallback, useMemo } from 'react';
import { toast } from 'sonner';
import { useLocalStorage } from '@/hooks/useLocalStorage';
import { RideSession, RideStats, RidePhoto, RideRecording } from '@/types/blacktop';
import { useDemoMode, DEMO_RIDES, isDemoModeActive } from '@/lib/demoMode';
import { recordRideDay } from '../lib/rideStreak';
import { recordBadges, soloBadgesForRide } from '../lib/badgeWallet';
import { BadgeType } from '@/types/convoy';
import { clearAllLogbooks } from '@/features/logbook/lib/logbookStore';
import { clearTrackData } from '@/features/track/lib/trackStore';
import { dropTripRides } from '../lib/trips';
import { BURNED_TOTALS_KEY, EMPTY_BURNED_TOTALS, BurnedTotals, burnedAggregate, mergeAggregates, emptyAggregate, NO_BIKE } from '../lib/tripBurner';
import { clearRides, readRides, useRides, writeRides, writeRidesMakingRoom } from '../lib/rideStore';
import { rememberPushLocation, schedulePushResync } from '@/features/notifications';
import { tr } from '@/lib/i18n';

/** Photos and convoy replays of rides that are gone go too (never on an empty list, which could be one that couldn't be read). */
export const sweepPhotosSoon = () => {
  window.setTimeout(() => {
    const ids = readRides().map((r) => r.id);
    if (ids.length && !isDemoModeActive()) {
      void import('../lib/ridePhotoStore').then((m) => m.sweepPhotos(ids));
      void import('../lib/convoyReplay').then((m) => m.sweepConvoyReplays(ids));
    }
  }, 1500);
};

/** Changes the list and saves it. */
const setRides = (change: (prev: RideSession[]) => RideSession[]) => writeRides(change(readRides()));

function receiptOnlyRide(ride: RideSession): RideSession {
  const {
    photos: _photos,
    recording: _recording,
    overlayAvailable: _overlayAvailable,
    overlayBlobUrl: _overlayBlobUrl,
    ...receipt
  } = ride;

  return {
    ...receipt,
    gpsPoints: [],
    leanSamples: [],
    gForceSamples: [],
  };
}

export function useRideHistory() {
  const realRides = useRides();
  const { enabled: demoEnabled } = useDemoMode();
  // In demo mode, swap rides at the read boundary so History/RideDetail show
  // matching entries. Mutating callbacks below still target the REAL list so
  // local user data is never overwritten.
  const allRides = demoEnabled ? DEMO_RIDES : realRides;
  // `rides` is the rider's own riding, which every total, board, badge, vehicle and card is worked out from;
  // rides as a passenger are only in `allRides` (History and the ride's own page).
  const rides = useMemo(() => (allRides.some((r) => r.passenger) ? allRides.filter((r) => !r.passenger) : allRides), [allRides]);
  // Totals of rides burned from history (see tripBurner) — added back into
  // every lifetime stat so burning only saves storage.
  const [realBurnedTotals, setBurnedTotals, clearBurnedTotals] = useLocalStorage<BurnedTotals>(BURNED_TOTALS_KEY, EMPTY_BURNED_TOTALS);
  const burnedTotals = demoEnabled ? EMPTY_BURNED_TOTALS : realBurnedTotals;

  const addRide = useCallback((ride: RideSession) => {
    // Short of room, the oldest rides' tracks give up detail first; the ride just ridden last.
    const ridesBefore = readRides();
    const savedFullRide = writeRidesMakingRoom([ride, ...ridesBefore], ride.id);

    // Where the ride ended is the best guess at "your area" for weather alerts.
    const end = ride.gpsPoints?.[ride.gpsPoints.length - 1];
    if (end && ride.endedAt) {
      rememberPushLocation(end.lat, end.lng, new Date(ride.endedAt).getTime());
      schedulePushResync();
    }

    // Threshold badges any rider can earn solo — banked as spendable currency.
    const day = new Date(ride.startedAt).toDateString();
    const ridesToday =
      ridesBefore.filter(r => !r.passenger && new Date(r.startedAt).toDateString() === day).length + 1;
    recordBadges(soloBadgesForRide(ride, ridesToday));
    // Track Day dog-tag badges, banked like any others.
    if (ride.track?.badges?.length) recordBadges(ride.track.badges);

    // 3+ consecutive ride days earns a card copy (once per streak run).
    const streakGrant = recordRideDay(ride.endedAt ? new Date(ride.endedAt) : new Date());
    // Card-copy messages only mean something to riders who collect.
    let collects = true;
    try {
      collects = JSON.parse(localStorage.getItem('blacktop-settings') ?? '{}')?.collectiblesEnabled !== false;
    } catch {
      /* default: show */
    }
    if (!collects) {
      // Copy is still banked; the rider just isn't told about a feature they switched off.
    } else if (streakGrant === 'granted') {
      toast.success(tr("3-day streak"), { description: tr("Card copy earned — drop it on the map.") });
    } else if (streakGrant === 'capped') {
      toast(tr("Copy bank full"), { description: tr("9/month max. Resets on the 1st. Earn all 9 for a 10th bonus copy.") });
    }

    if (savedFullRide) return true;

    // No room even so: the receipt, without the track.
    const savedReceiptOnlyRide = writeRides([receiptOnlyRide(ride), ...readRides()]) || writeRides([receiptOnlyRide(ride), ...readRides().map(receiptOnlyRide)]);
    return savedReceiptOnlyRide;
  }, []);

  const updateRideBadges = useCallback((rideId: string, badges: BadgeType[]) => {
    recordBadges(badges);
    setRides(prev => prev.map(r => 
      r.id === rideId ? { ...r, earnedBadges: badges } : r
    ));
  }, []);

  const updateRideName = useCallback((rideId: string, name: string) => {
    setRides(prev => prev.map(r => 
      r.id === rideId ? { ...r, name: name.trim() || undefined, autoNamed: false } : r
    ));
  }, []);

  const toggleRideStarred = useCallback((rideId: string) => {
    setRides(prev => prev.map(r =>
      r.id === rideId ? { ...r, starred: !r.starred || undefined } : r
    ));
  }, []);

  const updateRideBike = useCallback((rideId: string, bikeId: string | null) => {
    setRides(prev => prev.map(r =>
      r.id === rideId ? { ...r, bikeId: bikeId || undefined } : r
    ));
  }, []);

  /**
   * A vehicle left this garage (handed over): its rides stay in the rider's
   * history and totals, they just stop belonging to that vehicle.
   */
  const detachBike = useCallback((bikeId: string) => {
    setRides(prev => prev.map(r => (r.bikeId === bikeId ? { ...r, bikeId: undefined } : r)));
    setBurnedTotals(prev => {
      if (!prev[bikeId]) return prev;
      const { [bikeId]: moved, ...rest } = prev;
      return { ...rest, [NO_BIKE]: mergeAggregates(rest[NO_BIKE] ?? emptyAggregate(), moved) };
    });
  }, [setBurnedTotals]);

  const deleteRide = useCallback((rideId: string) => {
    setRides(prev => prev.filter(r => r.id !== rideId));
    // Out of its trip too (a trip left with no rides goes).
    dropTripRides([rideId]);
    sweepPhotosSoon();
  }, []);

  const addRidePhoto = useCallback((rideId: string, photo: RidePhoto) => {
    setRides(prev => prev.map(r => 
      r.id === rideId 
        ? { ...r, photos: [...(r.photos || []), photo] }
        : r
    ));
  }, []);

  const updateRidePhoto = useCallback((rideId: string, photoId: string, patch: Partial<RidePhoto>) => {
    setRides(prev => prev.map(r => (r.id === rideId ? { ...r, photos: (r.photos || []).map(p => (p.id === photoId ? { ...p, ...patch } : p)) } : r)));
  }, []);

  const removeRidePhoto = useCallback((rideId: string, photoId: string) => {
    setRides(prev => prev.map(r => 
      r.id === rideId 
        ? { ...r, photos: (r.photos || []).filter(p => p.id !== photoId) }
        : r
    ));
  }, []);

  const addRideRecording = useCallback((rideId: string, recording: RideRecording) => {
    setRides(prev => prev.map(r => 
      r.id === rideId 
        ? { ...r, recording }
        : r
    ));
  }, []);

  const markRecordingSaved = useCallback((rideId: string) => {
    setRides(prev => prev.map(r => 
      r.id === rideId && r.recording
        ? { ...r, recording: { ...r.recording, savedAt: new Date().toISOString(), blobUrl: undefined } }
        : r
    ));
  }, []);

  const removeRideRecording = useCallback((rideId: string) => {
    setRides(prev => prev.map(r => 
      r.id === rideId ? { ...r, recording: undefined } : r
    ));
  }, []);

  const setRideOverlayAvailable = useCallback((rideId: string, overlayAvailable: boolean) => {
    setRides(prev => prev.map(r =>
      r.id === rideId ? { ...r, overlayAvailable, overlayBlobUrl: overlayAvailable ? undefined : r.overlayBlobUrl } : r
    ));
  }, []);

  const clearRideOverlay = useCallback((rideId: string) => {
    setRides(prev => prev.map(r =>
      r.id === rideId ? { ...r, overlayAvailable: false, overlayBlobUrl: undefined } : r
    ));
  }, []);

  const stats: RideStats = useMemo(() => {
    // Demo rides roll up to DEMO_STATS — recomputing here keeps Stats and
    // History byte-for-byte consistent regardless of demo toggle.
    const completedRides = rides.filter(r => r.endedAt !== null);
    const burned = burnedAggregate(burnedTotals);
    const totalRides = completedRides.length + burned.rides;
    const totalDistance = completedRides.reduce((sum, r) => sum + r.distance, burned.distance);
    const totalDuration = completedRides.reduce((sum, r) => sum + r.duration, burned.duration);
    const personalTopSpeed = Math.max(burned.maxSpeed, ...completedRides.map(r => r.maxSpeed));
    const personalMaxGForce = Math.max(burned.maxGForce, ...completedRides.map(r => r.maxGForce || 0));
    const personalMaxLean = Math.max(burned.maxLeanLeft || 0, burned.maxLeanRight || 0, ...completedRides.map(r => Math.max(r.maxLeanLeft || 0, r.maxLeanRight || 0)));
    const convoyRides = completedRides.filter(r => r.isConvoyRide).length + burned.convoyRides;
    
    // Count badges (only from convoy rides)
    const badges = completedRides.reduce(
      (acc, r) => {
        if (r.earnedBadges) {
          r.earnedBadges.forEach(badge => {
            if (badge === 'speed-demon') acc.speedDemon++;
            else if (badge === 'journeyman') acc.journeyman++;
            else if (badge === 'fallback') acc.fallback++;
          });
        }
        return acc;
      },
      { ...burned.badges }
    );

    return {
      totalRides,
      totalDistance,
      totalDuration,
      personalTopSpeed,
      personalMaxGForce,
      personalMaxLean,
      averageRideLength: totalRides > 0 ? totalDistance / totalRides : 0,
      convoyRides,
      badges,
    };
  }, [rides, burnedTotals]);

  // Ride receipts (Ride History) are rendered on demand from `rides` and the
  // garage's bike data - there is no separate receipt image/cache stored
  // anywhere. Clearing `rides` here (plus burnGarage() at the call site, for
  // bike name/photo) already removes every input a receipt is built from, so
  // burning leaves no banked receipt behind. If a rendered-receipt cache is
  // ever added, it MUST be wiped here too.
  const burnAllData = useCallback(() => {
    clearRides();
    clearBurnedTotals();
    clearAllLogbooks();
    clearTrackData();
    try { localStorage.removeItem('bt.cards.v1'); } catch { console.warn('[RideHistory] Failed to clear card cache'); }
    try { localStorage.removeItem('bt.collected_cards.v1'); } catch { console.warn('[RideHistory] Failed to clear collected cards'); }
    try { localStorage.removeItem('bt.spectre_cards.v1'); } catch { console.warn('[RideHistory] Failed to clear spectre cards'); }
  }, [clearBurnedTotals]);


  return {
    rides,
    allRides,
    stats,
    burnedTotals,
    addRide,
    updateRideBadges,
    updateRideName,
    updateRideBike,
    toggleRideStarred,
    detachBike,
    deleteRide,
    addRidePhoto,
    removeRidePhoto,
    updateRidePhoto,
    addRideRecording,
    markRecordingSaved,
    removeRideRecording,
    setRideOverlayAvailable,
    clearRideOverlay,
    burnAllData,
  };
}
