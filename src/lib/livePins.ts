import type { Map as MapLibreMap, Marker } from 'maplibre-gl';
import { isThermal } from '@/lib/thermal';
import { RemoteTrack, type Heard, type Spot } from '@/lib/remoteTrack';

/** Thermal mode and reduced motion: straight to each update, nothing in between. */
export const stillMotion = () => isThermal() || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const MPH = 0.44704;
/** A convoy member's last update, for `LivePins.heard`. */
export const memberSpot = (m: { currentLat?: number | null; currentLng?: number | null; currentSpeed?: number; heading?: number | null; heardAt?: number }): Heard => ({
  lat: m.currentLat as number,
  lng: m.currentLng as number,
  speed: m.currentSpeed != null ? m.currentSpeed * MPH : null,
  heading: m.heading ?? null,
  at: m.heardAt ?? 0,
});

/**
 * Other riders' pins on a map, moved by one frame loop from `RemoteTrack`. Hand every update to
 * `heard` as often as you like (the same one twice changes nothing: a member list redrawn because
 * someone spoke used to start every pin's glide again). `onFrame` is for a camera following one of
 * them: it says whether it still has somewhere to go. The loop stops once everything is still.
 */
export class LivePins {
  private pins = new Map<string, { marker: Marker; track: RemoteTrack; at: Spot }>();
  private raf = 0;
  private last = 0;
  private route: [number, number][] | null = null;
  private active = true;

  /** After each frame's moves (the name tags: lib/riderPins). */
  moved: (() => void) | null = null;

  constructor(private onFrame?: (now: number, dt: number) => boolean) {}

  /** The line the convoy is riding, [lng, lat]: riders on it are carried along it between updates. */
  setRoute(line: [number, number][] | null) {
    this.route = line;
    this.pins.forEach((p) => p.track.setRoute(line));
  }

  /** On screen or not: off, pins just sit at the last update. */
  setActive(on: boolean) {
    this.active = on;
    if (on) this.kick();
  }

  heard(id: string, marker: Marker, u: Heard) {
    let p = this.pins.get(id);
    if (!p || p.marker !== marker) {
      p = { marker, track: new RemoteTrack(), at: u };
      p.track.setRoute(this.route);
      this.pins.set(id, p);
      marker.setSubpixelPositioning(true); // moved every frame: rounded to whole pixels, it shivers
    }
    if (!p.track.heard(u)) return;
    this.kick();
  }

  drop(id: string) {
    this.pins.delete(id);
  }

  /** Where a rider is drawn, and the way they're going. */
  at(id: string): Spot | null {
    return this.pins.get(id)?.at ?? null;
  }
  heading(id: string): number | null {
    return this.pins.get(id)?.track.heading(Date.now()) ?? null;
  }

  kick = () => {
    if (!this.raf) this.raf = requestAnimationFrame(this.frame);
  };

  stop() {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.last = 0;
    this.pins.clear();
  }

  private frame = (now: number) => {
    this.raf = 0;
    const t = Date.now() - (performance.now() - now);
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 0;
    this.last = now;
    const still = !this.active || stillMotion();
    let busy = false;
    this.pins.forEach((p) => {
      const at = still ? p.track.latest : p.track.step(t);
      if (!at) return;
      p.at = at;
      p.marker.setLngLat([at.lng, at.lat]);
      if (!still && !p.track.settled(t)) busy = true;
    });
    if (this.active && this.onFrame?.(t, dt)) busy = true;
    this.moved?.();
    if (busy) this.kick();
    else this.last = 0;
  };
}

/** A share of the way from one bearing to another, the short way round. */
export const easeBearing = (from: number, to: number, dt: number, tau: number) => from + ((((((to - from) % 360) + 540) % 360) + 360) % 360 - 180) * (1 - Math.exp(-dt / tau));

/**
 * A camera that rides with a pin, frame by frame: it glides over from wherever the map is, then
 * stays on it, turning gently to the way it's going. It stands aside for a hand on the map (moving
 * the camera under a finger takes the gesture away from it) and for any other camera move.
 */
export class FollowCam {
  private from: { e: number; n: number } | null = null;
  private bearing = 0;
  private fingers = new Set<number>();
  private wheelAt = 0;
  private off: () => void;

  constructor(private map: MapLibreMap) {
    const el = map.getCanvasContainer();
    const down = (e: PointerEvent) => void this.fingers.add(e.pointerId);
    const up = (e: PointerEvent) => void this.fingers.delete(e.pointerId);
    const wheel = () => (this.wheelAt = Date.now());
    el.addEventListener('pointerdown', down);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    el.addEventListener('wheel', wheel, { passive: true });
    this.off = () => {
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      el.removeEventListener('wheel', wheel);
    };
  }

  /** Someone has the map: the next step glides over from where they leave it. */
  letGo() {
    this.from = null;
  }

  /** One frame over `at`, facing `heading` (null: as it is). True while there's still somewhere to go. */
  step(at: Spot, heading: number | null, dt: number): boolean {
    const { map } = this;
    if (this.fingers.size || Date.now() - this.wheelAt < 250 || map.isMoving()) {
      this.from = null;
      return true;
    }
    if (stillMotion()) {
      map.jumpTo({ center: [at.lng, at.lat], ...(heading != null ? { bearing: heading } : {}) });
      return false;
    }
    if (!this.from) {
      const c = map.getCenter();
      this.from = { e: c.lng - at.lng, n: c.lat - at.lat };
      this.bearing = map.getBearing();
    }
    const fade = Math.exp(-dt / 0.3);
    this.from.e *= fade;
    this.from.n *= fade;
    const want = heading ?? this.bearing;
    const was = this.bearing;
    this.bearing = easeBearing(was, want, dt, 0.6);
    map.jumpTo({ center: [at.lng + this.from.e, at.lat + this.from.n], bearing: this.bearing });
    return Math.hypot(this.from.e, this.from.n) > 1e-6 || Math.abs(this.bearing - was) > 0.01;
  }

  remove() {
    this.off();
  }
}
