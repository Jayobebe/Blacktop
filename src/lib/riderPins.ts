/**
 * Other riders on a live map, as the 3D flyover draws them: a solid pin in their colour with their name on a
 * tag beside it. The tags are placed by the flyover's own rules (ride/lib/labelPlacement): beside the pin,
 * never over the rider's own pin, another pin or tag, or the route ahead, on another bearing when they'd meet.
 * The pins themselves are moved by lib/livePins; `nudge` it after they have.
 */
import * as maplibregl from 'maplibre-gl';
import { placeLabels, type Label } from '@/features/ride/lib/labelPlacement';

type Place = { lng: number; lat: number };

export interface RiderLook {
  name: string;
  /** Any CSS colour, solid. */
  color: string;
  talking?: boolean;
  /** The one the map is following. */
  followed?: boolean;
}

interface Pin {
  marker: maplibregl.Marker;
  dot: HTMLDivElement;
  tag: HTMLDivElement;
  stem: HTMLDivElement;
  w: number;
  h: number;
  /** The tag's direction from the pin, kept unwound so the stem never spins the long way round. */
  turn: number;
  hidden: boolean;
}

/** Tags are placed again at most this often; between, they ride along with their pins. */
const EVERY_MS = 150;

export class RiderPins {
  private pins = new Map<string, Pin>();
  private kept = new Map<string, number>();
  private last = 0;
  private timer = 0;

  constructor(
    private map: maplibregl.Map,
    private o: {
      /** The mini map's. */
      small?: boolean;
      /** The rider's own pin, kept clear. */
      own?: () => Place | null;
      /** The route still to ride, [lng, lat], nearest first. */
      ahead?: () => [number, number][];
      onTap?: (id: string) => void;
    } = {},
  ) {
    map.on('move', this.nudge);
    map.on('resize', this.nudge);
  }

  /** A rider's pin, made at `at` the first time. */
  set(id: string, look: RiderLook, at: Place): maplibregl.Marker {
    let p = this.pins.get(id);
    if (!p) {
      // MapLibre moves the outer box by its transform; everything drawn is inside it.
      const box = document.createElement('div');
      box.className = `rider-pin${this.o.small ? ' rider-pin-small' : ''}${this.o.onTap ? ' cursor-pointer' : ''}`;
      const [stem, tag, dot] = ['stem', 'tag', 'dot'].map((c) => {
        const el = document.createElement('div');
        el.className = `rider-pin-${c}`;
        box.appendChild(el);
        return el;
      });
      if (this.o.onTap) box.addEventListener('click', () => this.o.onTap?.(id));
      p = { dot, tag, stem, w: 0, h: 0, turn: 0, hidden: false, marker: new maplibregl.Marker({ element: box, subpixelPositioning: true }).setLngLat([at.lng, at.lat]).addTo(this.map) };
      this.pins.set(id, p);
    }
    const name = look.name.trim() || '?';
    p.marker.getElement().style.setProperty('--rider', look.color);
    p.marker.getElement().dataset.rider = name;
    if (p.tag.textContent !== name || !p.w) {
      p.tag.textContent = name;
      p.w = p.tag.offsetWidth;
      p.h = p.tag.offsetHeight;
    }
    p.dot.parentElement!.classList.toggle('rider-pin-talking', !!look.talking);
    p.dot.parentElement!.classList.toggle('rider-pin-followed', !!look.followed);
    this.nudge();
    return p.marker;
  }

  /** Only the pin, no name (off the edge of the mini map). */
  hideTag(id: string, hidden: boolean) {
    const p = this.pins.get(id);
    if (!p || p.hidden === hidden) return;
    p.hidden = hidden;
    p.tag.style.opacity = p.stem.style.opacity = hidden ? '0' : '';
    this.nudge();
  }

  has(id: string) {
    return this.pins.has(id);
  }
  ids() {
    return [...this.pins.keys()];
  }

  drop(id: string) {
    this.pins.get(id)?.marker.remove();
    this.pins.delete(id);
    this.kept.delete(id);
    this.nudge();
  }

  remove() {
    window.clearTimeout(this.timer);
    this.map.off('move', this.nudge);
    this.map.off('resize', this.nudge);
    this.pins.forEach((p) => p.marker.remove());
    this.pins.clear();
  }

  nudge = () => {
    if (this.timer || !this.pins.size) return;
    this.timer = window.setTimeout(this.place, Math.max(0, EVERY_MS - (performance.now() - this.last)));
  };

  private place = () => {
    this.timer = 0;
    this.last = performance.now();
    const { clientWidth: width, clientHeight: height } = this.map.getContainer();
    if (!width || !height) return;
    const r = this.o.small ? 5 : 8;
    const labels: Label[] = [];
    this.pins.forEach((p, id) => {
      if (p.hidden) return;
      const at = this.map.project(p.marker.getLngLat());
      if (at.x < -20 || at.y < -20 || at.x > width + 20 || at.y > height + 20) return;
      if (!p.w) {
        p.w = p.tag.offsetWidth; // the map was hidden when it was made
        p.h = p.tag.offsetHeight;
      }
      labels.push({ id, x: at.x, y: at.y, r, w: p.w, h: p.h });
    });
    if (!labels.length) return;
    const own = this.o.own?.();
    const me = own ? this.map.project([own.lng, own.lat]) : null;
    const seats = placeLabels(labels, {
      width,
      height,
      ahead: this.road(width, height),
      pins: me ? [{ x: me.x, y: me.y, r: this.o.small ? 9 : 18 }] : [],
      kept: this.kept,
      gap: this.o.small ? 5 : 10,
    });
    for (const l of labels) {
      const p = this.pins.get(l.id)!;
      const b = seats.get(l.id)!;
      const [cx, cy] = [b.x + b.w / 2 - l.x, b.y + b.h / 2 - l.y];
      // To the tag's nearest edge, from the pin's middle (the dot covers the start).
      const [ex, ey] = [Math.max(b.x - l.x, Math.min(0, b.x + b.w - l.x)), Math.max(b.y - l.y, Math.min(0, b.y + b.h - l.y))];
      const to = (Math.atan2(ey, ex) * 180) / Math.PI;
      p.turn += ((((to - p.turn) % 360) + 540) % 360) - 180;
      p.tag.style.transform = `translate(-50%, -50%) translate(${cx.toFixed(1)}px, ${cy.toFixed(1)}px)`;
      p.stem.style.transform = `rotate(${p.turn.toFixed(1)}deg) scaleX(${Math.hypot(ex, ey).toFixed(1)})`;
    }
  };

  /** The route ahead as points on the screen, close enough together that no tag slips between two. */
  private road(width: number, height: number): [number, number][] {
    const out: [number, number][] = [];
    let was: { x: number; y: number } | null = null;
    for (const c of this.o.ahead?.() ?? []) {
      const p = this.map.project(c);
      const off = p.x < -80 || p.y < -80 || p.x > width + 80 || p.y > height + 80;
      if (was && !(off && out.length > 40)) {
        const n = Math.min(40, Math.ceil(Math.hypot(p.x - was.x, p.y - was.y) / 16));
        for (let i = 1; i <= n; i++) out.push([was.x + ((p.x - was.x) * i) / n, was.y + ((p.y - was.y) * i) / n]);
      }
      was = p;
      if (out.length > 160) break;
    }
    return out;
  }
}
