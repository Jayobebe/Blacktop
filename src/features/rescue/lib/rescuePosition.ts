import { getRideSnapshot } from '@/features/ride/hooks/useActiveRide';

/**
 * Where a rescue call is sent from: a fix from now if the phone can get one,
 * else the last place the ride recorded (under a bike, in a ravine or in a
 * tunnel the GPS may never answer, and where it was lost is where to look),
 * else a rough network fix. Null when the phone has no idea.
 */
export async function rescuePosition(): Promise<{ lat: number; lng: number } | null> {
  const ride = getRideSnapshot();
  const last = ride.isActive ? ride.gpsPoints[ride.gpsPoints.length - 1] : undefined;
  if (last && Date.now() - last.timestamp < 10_000) return { lat: last.lat, lng: last.lng };
  const ask = (o: PositionOptions) =>
    new Promise<{ lat: number; lng: number } | null>((resolve) => {
      if (!navigator.geolocation) return resolve(null);
      navigator.geolocation.getCurrentPosition(
        (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
        () => resolve(null),
        o,
      );
    });
  const now = await ask({ enableHighAccuracy: true, timeout: 8000, maximumAge: 5000 });
  if (now) return now;
  if (last) return { lat: last.lat, lng: last.lng };
  return ask({ enableHighAccuracy: false, timeout: 5000, maximumAge: 10 * 60_000 });
}
