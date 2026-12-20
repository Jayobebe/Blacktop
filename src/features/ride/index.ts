export { useActiveRide, useRideSpeed, useRideBasics, recordLean, recordG, zeroMaxLean, attachRideToConvoy, resumeConvoyRide, subscribeRawFixes, setGpsHighRate, setActiveRidePaused, getActiveRideStatus } from './hooks/useActiveRide';
export type { RawFix } from './hooks/useActiveRide';
export { useRideHistory } from './hooks/useRideHistory';
export { keepPeakTelemetry, usePeaksHidden, PEAK_HIDDEN } from './lib/telemetryPrivacy';
export { burnExpiredTrips, burnedAggregate, readBurnedLog, withBurnedRides, BURNED_LOG_KEY, NO_BIKE, aggregateRides, mergeAggregates, emptyAggregate, BURNED_TOTALS_KEY } from './lib/tripBurner';
export type { BurnTripsInterval, BurnedAggregate, BurnedTotals } from './lib/tripBurner';
export { useCrashDetection } from './hooks/useCrashDetection';
export { RideSummary } from './components/RideSummary';
export { RidePhotos } from './components/RidePhotos';
export { CornerReportCard } from './components/CornerReportCard';
export { analyseCorners, gradeFor } from './lib/cornerScoring';
export type { Corner, CornerReport } from './lib/cornerScoring';
export { renderRecapCard, shareRecapCard } from './lib/recapCard';
export {
  useSoloRoute,
  setSoloRoute,
  clearSoloRoute,
  addSoloStop,
  removeSoloStopAt,
} from './lib/soloRoute';
export type { SoloStop, SoloRouteState } from './lib/soloRoute';


export { badgeWallet, recordBadges, spendBadgesForCopy, soloBadgesForRide, BADGES_PER_COPY } from './lib/badgeWallet';
export type { BadgeWallet } from './lib/badgeWallet';
export { BadgeWalletPanel } from './components/BadgeWalletPanel';
export { SetOffPrompt } from './components/SetOffPrompt';
export { RideDial } from './components/RideDial';
export { ReceiptFlight } from './components/ReceiptFlight';
export { flyReceipt } from './lib/receiptFlight';
export { placeName } from './lib/rideNames';
export { WrappedPanel } from './components/WrappedPanel';
export { finishedWraps, useWrappedSeen } from './lib/wrapped';
export { packOldRides } from './lib/rideStore';
