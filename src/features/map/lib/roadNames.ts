// What a road is called, from the map's own tiles ("A537 · Cat and Fiddle Road"): no server asked, the same tiles
// the map draws. Null where it has no name, or no signal.
import { PbfReader } from 'pbf';
import { VectorTile } from '@mapbox/vector-tile';
import { metres, type LngLat } from './bendyRoads';
import { loadTile } from './planHints';
import { tr } from '@/lib/i18n';

const NEAR_M = 60;
const known = new Map<string, Promise<string | null>>();

export function roadName(at: LngLat): Promise<string | null> {
  const key = `${at[0].toFixed(4)},${at[1].toFixed(4)}`;
  let had = known.get(key);
  if (!had) {
    had = read(at).catch(() => {
      known.delete(key);
      return null;
    });
    known.set(key, had);
  }
  return had;
}

/** Main roads are named at 13; the closest tiles have the rest. */
const read = async (at: LngLat) => (await readAt(at, 13)) ?? (await readAt(at, 14)) ?? near(at);

/** The nearest village or town, for a road with no name of its own. */
async function near(at: LngLat): Promise<string | null> {
  const n = 2 ** 11;
  const r = (at[1] * Math.PI) / 180;
  const x = ((at[0] + 180) / 360) * n;
  const y = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n;
  const data = await loadTile({ z: 11, x: Math.floor(x), y: Math.floor(y) });
  const layer = data && new VectorTile(new PbfReader(new Uint8Array(data))).layers.place;
  let best: string | null = null;
  let least = Infinity;
  for (let i = 0; i < (layer ? layer.length : 0); i++) {
    const f = layer!.feature(i);
    const p = f.loadGeometry()[0]?.[0];
    const name = String(f.properties['name:latin'] ?? f.properties.name ?? '');
    if (!p || !name || !/city|town|village|hamlet/.test(String(f.properties.class))) continue;
    const d = Math.hypot(p.x / layer!.extent - (x % 1), p.y / layer!.extent - (y % 1));
    if (d < least) {
      least = d;
      best = name;
    }
  }
  return best && tr("Road near {0}", [best]);
}

async function readAt(at: LngLat, z: number): Promise<string | null> {
  const n = 2 ** z;
  const r = (at[1] * Math.PI) / 180;
  const x = Math.floor(((at[0] + 180) / 360) * n);
  const y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
  const data = await loadTile({ z, x, y });
  const layer = data && new VectorTile(new PbfReader(new Uint8Array(data))).layers.transportation_name;
  if (!layer) return null;
  let best: string | null = null;
  let near = NEAR_M;
  for (let i = 0; i < layer.length; i++) {
    const f = layer.feature(i);
    if (f.type !== 2) continue;
    const ref = String(f.properties.ref ?? '').replace(/;.*/, '');
    const name = String(f.properties['name:latin'] ?? f.properties.name ?? '');
    const text = ref && name && ref !== name ? `${ref} · ${name}` : ref || name;
    if (!text) continue;
    for (const ring of f.loadGeometry()) {
      let a: LngLat | null = null;
      for (const p of ring) {
        const b: LngLat = [((x + p.x / layer.extent) / n) * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + p.y / layer.extent)) / n))) * 180) / Math.PI];
        if (a) {
          const d = toSegment(at, a, b);
          if (d < near) {
            near = d;
            best = text;
          }
        }
        a = b;
      }
    }
  }
  return best;
}

function toSegment(p: LngLat, a: LngLat, b: LngLat): number {
  const k = Math.cos((p[1] * Math.PI) / 180);
  const [dx, dy] = [(b[0] - a[0]) * k, b[1] - a[1]];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * k * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return metres(p, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
}
