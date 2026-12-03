/**
 * A ride's heights, read once after it's saved (beside its name, ride/lib/rideNames): the
 * ground under its track from the elevation tiles (lib/elevation; only tile addresses leave
 * the phone, as the flyover's terrain already does), cleaned of bridges and tunnels
 * (lib/climbs), thinned to 200 and kept on the ride as `elevation`. The receipt draws it as
 * an ink profile and prints Max elevation. Nothing when the tiles can't be had; never in demo mode.
 */
import { profileAlong } from '@/lib/elevation';
import { cleanProfile, findClimbs, summarise, thinProfile } from '@/lib/climbs';
import { isDemoModeActive } from '@/lib/demoMode';
import { patchStoredRide, storedRide } from './rideNames';

export async function heightsForRide(rideId: string): Promise<void> {
  if (isDemoModeActive()) return;
  const ride = storedRide(rideId);
  const pts = ride?.gpsPoints ?? [];
  if (!ride || ride.elevation || pts.length < 10) return;
  // A fix every few metres is more than the tiles can tell apart: at most 3,000 of them.
  const every = Math.max(1, Math.ceil(pts.length / 3000));
  const coords = pts.filter((_, i) => i % every === 0 || i === pts.length - 1).map((p) => [p.lng, p.lat] as [number, number]);
  const raw = await profileAlong(coords, { timeoutMs: 20_000 });
  if (!raw) return;
  const clean = cleanProfile(raw);
  const s = summarise(clean);
  if (!s || clean.ele.length < 2) return;
  const thin = thinProfile(clean, 200);
  patchStoredRide(rideId, {
    elevation: {
      step: Math.round(thin.step * 10) / 10,
      ele: thin.ele.map((v) => Math.round(v)),
      ...s,
      climbs: findClimbs(clean, false).filter((c) => c.kind === 'climb').length,
    },
  });
}
