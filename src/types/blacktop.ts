import type { TrackReceipt } from '@/lib/trackReceipt';
import type { BadgeType } from './convoy';
export interface UserProfile {
  name: string;
  createdAt: string;
  preferredNavApp: NavigationApp;
}

export interface BadgeCounts {
  speedDemon: number;
  journeyman: number;
  fallback: number;
}

export interface RidePhoto {
  id: string;
  /** Its picture, on photos from before they had a store of their own (ride/lib/ridePhotoStore). */
  dataUrl?: string;
  /** The moment of the ride it was taken (ms), so the flyover shows it there. None: not placed. */
  at?: number;
  addedAt: string;
  caption?: string;
}

export interface RideRecording {
  id: string;
  filename: string;
  blobUrl?: string; // Temporary URL for pending download
  thumbnailUrl?: string; // Thumbnail image from the recording
  savedAt?: string; // When it was saved to device
  duration?: number; // Recording duration in seconds
  size?: number; // File size in bytes
}

export interface LeanSample {
  angle: number; // in degrees, positive = right, negative = left
  timestamp: number;
}

export interface GForceSample {
  g: number; // total acceleration magnitude in g (includes gravity, ~1.0 at rest)
  timestamp: number;
}

export interface RideSession {
  id: string;
  name?: string; // Optional custom name for the ride
  /** The name was made by the app (ride/lib/rideNames), not typed: a later automatic name may replace it, the rider's never. */
  autoNamed?: boolean;
  /** Towns the ride passed through and the ride time each was reached (the flyover's corner; looked up once). */
  places?: Array<{ at: number; name: string }>;
  /** Gaps in the GPS filled with the road between them, for the flyover (ride/lib/roadGaps; asked for once). */
  roadGaps?: Array<{ after: number; path: Array<[number, number]> }>;
  /** The gaps have been looked at (so a ride with none isn't asked again). */
  roadChecked?: boolean;
  /** Each fix on the road it was on (ride/lib/roadMatch), aligned to `gpsPoints`, 0 where left as recorded; for the flyover. */
  roadMatch?: Array<[number, number] | 0>;
  /** The ground's heights along the ride (ride/lib/rideHeights, read once after it's saved): the receipt's profile and Max elevation. */
  elevation?: RideElevation;
  /** The weather it was ridden in (garage/lib/rideWeather, asked once): what the vehicle picked up. */
  weather?: { wet: number; temp: number };
  /** Who else is in its convoy replay (ride/lib/convoyReplay holds their lines). */
  convoyWith?: string[];
  starred?: boolean; // Starred rides are never burned from Ride History
  startedAt: string;
  endedAt: string | null;
  isConvoyRide: boolean;
  distance: number; // in miles
  duration: number; // in seconds
  averageSpeed: number; // in mph
  maxSpeed: number; // in mph
  maxLeanLeft: number; // in degrees (absolute value)
  maxLeanRight: number; // in degrees (absolute value)
  maxGForce?: number; // peak total G magnitude during the ride; absent on rides recorded before this feature existed
  gpsPoints: GpsPoint[];
  leanSamples?: LeanSample[]; // High-frequency lean data (10Hz)
  gForceSamples?: GForceSample[]; // High-frequency G-force data (10Hz)
  /** Friction-circle peaks (lib/gForceVector): envelope per direction and peak per axis. Absent on older rides. */
  gEnvelope?: number[];
  gMax?: { left: number; right: number; brake: number; accel: number };
  earnedBadges?: BadgeType[]; // Badges earned in this ride (convoy only)
  photos?: RidePhoto[]; // Local-only photos
  recording?: RideRecording; // Video recording from live stream
  overlayAvailable?: boolean; // Overlay video stored locally for download
  overlayBlobUrl?: string; // Legacy: temporary blob URL (not persisted); kept for backward compatibility
  bikeId?: string; // Garage: which bike this ride was logged against
  /** Ridden as someone's passenger (pillion/lib/passengerRide): whose, in what, and whether they shared their peaks. Never counted as the rider's own riding. */
  passenger?: { rider: string; vehicle: string | null; peaks: boolean; /** The vehicle's picture, small, for the receipt. */ photo?: string | null };
  track?: TrackReceipt; // Track Pack session run during this ride
  /** The trip this ride is a leg of (features/ride/lib/trips): legs finished on it, `from` up to (not including) `to`, of `total`. */
  trip?: { tripId: string; name: string; from: number; to: number; total: number };
}

/** A ride's heights from the elevation tiles (lib/elevation), cleaned (lib/climbs): at most 200, metres. */
export interface RideElevation {
  step: number;
  ele: number[];
  max: number;
  min: number;
  gain: number;
  loss: number;
  /** Named climbs ridden (lib/climbs). */
  climbs: number;
}

export interface GpsPoint {
  lat: number;
  lng: number;
  speed: number; // in mph
  timestamp: number;
  leanAngle?: number; // in degrees, positive = right, negative = left
}

export interface RideStats {
  totalRides: number;
  totalDistance: number; // in miles
  totalDuration: number; // in seconds
  personalTopSpeed: number; // in mph
  personalMaxGForce: number; // peak total G magnitude across all rides; 0 if none recorded
  personalMaxLean: number; // deepest lean either side across all rides, in degrees; 0 if none recorded
  averageRideLength: number; // in miles
  convoyRides: number;
  badges: BadgeCounts;
}

export interface GpsStatus {
  accuracy: number | null; // in meters
  lastUpdate: number | null; // timestamp
  source: 'device' | 'calculated' | 'none';
}

export interface ActiveRideState {
  isActive: boolean;
  startedAt: string | null;
  isConvoyMode: boolean;
  isPaused: boolean;
  currentSpeed: number;
  maxSpeed: number;
  currentLean: number; // in degrees, positive = right, negative = left
  maxLeanLeft: number; // in degrees (absolute value)
  maxLeanRight: number; // in degrees (absolute value)
  maxGForce: number; // peak total G magnitude so far this ride
  distance: number;
  duration: number;
  gpsPoints: GpsPoint[];
  leanSamples: LeanSample[]; // High-frequency lean data (10Hz)
  gForceSamples: GForceSample[]; // High-frequency G-force data (10Hz)
  /** Friction-circle peaks so far this ride (lib/gForceVector). */
  gEnvelope?: number[];
  gMax?: { left: number; right: number; brake: number; accel: number };
  gpsStatus: GpsStatus;
  inactivityTimedOut: boolean; // true once the inactivity guard has paused tracking
}

export type NavigationApp = 'google' | 'waze' | 'apple' | 'blacktop';

export interface AppSettings {
  preferredNavApp: NavigationApp;
  hasCompletedOnboarding: boolean;
}
