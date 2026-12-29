import { supabase } from '@/integrations/supabase/client';
import { burnLocalDevice } from '@/lib/burnLocal';
import { regionOfPhone } from '@/lib/riderCountry';
import { VEHICLES, vehiclesPatch, setExperience, type VehicleType } from '@/features/experience';
import type { AppSettings } from '@/features/settings';
import { clearGuest, setGuest, getGuest } from './guest';

const SETTINGS_KEY = 'blacktop-settings';
/** Countries that sign roads in miles. */
const IMPERIAL = new Set(['GB', 'US', 'LR', 'MM']);

/**
 * A guest's setup, the same for everyone: what a ride with others needs and nothing that keeps
 * anything. On: the live speed and distance, voice with the convoy (joined by hand in the lobby),
 * spoken directions and hazard warnings, speed cameras for motor vehicles, the rescue button to
 * the convoy, lean for what leans. Off: everything that collects or keeps (garage, cards, badges,
 * Blacktop World, crews, radio, overlay video and flyover, ride updates, the parked spot and
 * fill-up questions, nearby riders, Track Day, road ratings) and crash check, which needs its own
 * agreement. Units from the phone's region.
 */
export function guestSettings(vehicle: VehicleType): Partial<AppSettings> {
  const region = regionOfPhone();
  const imperial = !region || IMPERIAL.has(region);
  const v = VEHICLES[vehicle];
  return {
    ...vehiclesPatch([vehicle]),
    distanceUnit: imperial ? 'miles' : 'km',
    speedUnit: imperial ? 'mph' : 'kph',
    speedFocusEnabled: true,
    leanAngleEnabled: v.canLean,
    gForceEnabled: false,
    trafficCamerasEnabled: v.motorised,
    navVoiceEnabled: true,
    hazardVoiceEnabled: true,
    roadClosuresEnabled: true,
    uiSoundsEnabled: true,
    logPeakTelemetry: true,
    autoRescueEnabled: false,
    rescueToConvoy: true,
    rescueToCrew: false,
    rescueToDiscord: false,
    rescueToNearby: false,
    safeArrivalText: false,
    garageEnabled: false,
    collectiblesEnabled: false,
    blacktopWorldEnabled: false,
    radioEnabled: false,
    rideOverlayEnabled: false,
    voiceRecordingEnabled: false,
    flyoverEnabled: false,
    rideUpdatesEnabled: false,
    parkedSpotEnabled: false,
    fillUpPromptEnabled: false,
    setOffPromptEnabled: false,
    proximityEnabled: false,
    trackPackEnabled: false,
    rateRoads: false,
    convoyReplay: false,
    familyCanSee: false,
    alwaysUnlockRides: false,
  };
}

function applySettings(patch: Partial<AppSettings>) {
  try {
    const old = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') ?? {};
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...old, ...patch }));
    window.dispatchEvent(new CustomEvent('bt-local-storage-change', { detail: { key: SETTINGS_KEY } }));
  } catch {
    /* the defaults ride instead */
  }
}

/**
 * Makes this phone a guest: the setup above, then a nameless sign-in with the name on it (convoy
 * members are named from it). The guest mark goes on first, so the profile store never takes the
 * new sign-in's name for a profile of its own. False when there's no connection.
 */
export async function beginGuest(name: string, vehicle: VehicleType): Promise<boolean> {
  setGuest(name);
  applySettings(guestSettings(vehicle));
  setExperience({ vehicles: [vehicle], rideMode: 'group', style: null, configured: true });
  try {
    let { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      const { data, error } = await supabase.auth.signInAnonymously();
      if (error) throw error;
      session = data.session;
    }
    const user = session?.user;
    if (!user) throw new Error('no user');
    const { error } = await supabase.from('profiles').upsert({ id: user.id, display_name: name });
    if (error) throw error;
    return true;
  } catch (e) {
    console.warn('[Guest] Could not start:', e);
    clearGuest();
    return false;
  }
}

/**
 * Done: the nameless account goes from the server (its convoy rows with it, as Burn does), then
 * everything on the phone, and the app starts again at the welcome screen.
 */
export async function endGuest(): Promise<void> {
  if (!getGuest()) return;
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (session) {
      const { error } = await supabase.functions.invoke('burn-account');
      if (error) console.warn('[Guest] Account not deleted:', error);
    }
  } catch (e) {
    console.warn('[Guest] Account not deleted:', e);
  }
  try {
    await supabase.auth.signOut();
  } catch {
    /* gone with the local sweep */
  }
  await burnLocalDevice();
  clearGuest();
  window.location.replace('/');
}
