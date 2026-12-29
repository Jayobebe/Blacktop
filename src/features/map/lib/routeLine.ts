/**
 * The guided route on a map, cut at the rider's pin as it moves (lib/routeCut): the big map, the ride's mini map
 * and the passenger's all draw theirs with it, so nothing already ridden shows behind the pin on any of them.
 */
import type * as maplibregl from 'maplibre-gl';
import { RouteCut, type LngLat } from './routeCut';

/** At most this often: about a pin's radius of road at speed. */
const EVERY_MS = 100;

type Look = { id: string; paint: maplibregl.LineLayerSpecification['paint'] };

const line = (coordinates: LngLat[]): GeoJSON.Feature => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates } });

export class RouteLine {
  private cut = new RouteCut();
  private pts: LngLat[] = [];
  private cutAt = 0;
  private whole = true;
  /** The route from the pin on, the next kilometre or so of it. */
  road: LngLat[] = [];

  /** `looks` from the bottom up (a casing, then the line). */
  constructor(
    private map: maplibregl.Map,
    private id: string,
    private looks: Look[],
    private before?: string,
  ) {}

  /** The whole route, uncut (none: an empty line). Call with the style ready. */
  set(pts: LngLat[] | null) {
    this.pts = pts ?? [];
    this.cut.set(this.pts);
    this.whole = true;
    this.cutAt = 0;
    this.road = [];
    const far = this.source(this.id);
    if (far) {
      far.setData(line(this.pts));
      this.source(`${this.id}-near`)?.setData(line([]));
      return;
    }
    this.map.addSource(this.id, { type: 'geojson', data: line(this.pts) });
    this.map.addSource(`${this.id}-near`, { type: 'geojson', data: line([]) });
    const before = this.before && this.map.getLayer(this.before) ? this.before : undefined;
    for (const look of this.looks)
      for (const near of ['', '-near'])
        // Square ends: the two pieces meet without one's round cap showing over the other.
        this.map.addLayer({ id: look.id + near, type: 'line', source: this.id + near, layout: { 'line-join': 'round', 'line-cap': 'butt' }, paint: look.paint }, before);
  }

  /** The pin is here (`speed` in m/s). True when it's too soon to cut again: ask once more, or the pin could stop short of the cut. */
  ahead(at: { lat: number; lng: number }, anchor: number | null, speed: number): boolean {
    if (!this.pts.length) return false;
    const now = performance.now();
    if (now - this.cutAt < EVERY_MS) return true;
    const near = this.source(`${this.id}-near`);
    if (!near) return false;
    // Cut where the pin will be by the time it's drawn (the pin itself covers the difference).
    const next = this.cut.at(at, anchor, Math.max(0, speed) * 0.15);
    if (!next) return false;
    this.cutAt = now;
    this.road = next.near;
    near.setData(line(next.near));
    if (next.far) this.source(this.id)?.setData(line(next.far));
    this.whole = false;
    return false;
  }

  /** Not guiding any more: the whole line again. */
  uncut() {
    if (!this.whole) this.set(this.pts);
  }

  remove() {
    // The map (or its style) may already be gone.
    try {
      if (!this.map.getStyle()) return;
      for (const near of ['', '-near']) {
        for (const look of this.looks) if (this.map.getLayer(look.id + near)) this.map.removeLayer(look.id + near);
        if (this.map.getSource(this.id + near)) this.map.removeSource(this.id + near);
      }
    } catch {
      /* nothing to clean up */
    }
  }

  private source(id: string) {
    return this.map.getSource(id) as maplibregl.GeoJSONSource | undefined;
  }
}
