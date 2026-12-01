/**
 * When, and where, a photo was taken, read from the photo itself (EXIF), and where that puts it on a
 * ride. Imports nothing (scripts/check-track.ts plays it).
 */
export interface PhotoFacts {
  /** ms, or null when the file doesn't say. */
  at: number | null;
  lat: number | null;
  lng: number | null;
}

const NOTHING: PhotoFacts = { at: null, lat: null, lng: null };

/** "2026:08:01 14:32:10" with an offset ("+01:00") where the camera wrote one, else in the phone's own time. */
export function exifTime(text: string, offset?: string | null): number | null {
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(text);
  if (!m) return null;
  const zone = offset && /^[+-]\d{2}:\d{2}$/.test(offset) ? offset : '';
  const t = Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${zone}`);
  return Number.isFinite(t) && t > 0 ? t : null;
}

/** Reads a photo's first bytes. Anything it can't follow comes back as nothing known. */
export function readExif(buffer: ArrayBuffer): PhotoFacts {
  try {
    const v = new DataView(buffer);
    // "Exif\0\0" then the TIFF header: in a JPEG's APP1, and as-is inside a HEIC.
    const bytes = new Uint8Array(buffer);
    let tiff = -1;
    for (let i = 0; i + 14 < bytes.length; i++) {
      if (bytes[i] === 0x45 && bytes[i + 1] === 0x78 && bytes[i + 2] === 0x69 && bytes[i + 3] === 0x66 && bytes[i + 4] === 0 && bytes[i + 5] === 0) {
        tiff = i + 6;
        break;
      }
    }
    if (tiff < 0) return NOTHING;
    const little = v.getUint16(tiff) === 0x4949;
    if (!little && v.getUint16(tiff) !== 0x4d4d) return NOTHING;
    const u16 = (o: number) => v.getUint16(o, little);
    const u32 = (o: number) => v.getUint32(o, little);
    const entries = (ifd: number) => {
      const out = new Map<number, { type: number; count: number; at: number }>();
      const n = u16(ifd);
      if (n > 300) return out;
      for (let i = 0; i < n; i++) {
        const o = ifd + 2 + i * 12;
        const type = u16(o + 2);
        const count = u32(o + 4);
        const size = ([0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8][type] ?? 1) * count;
        out.set(u16(o), { type, count, at: size > 4 ? tiff + u32(o + 8) : o + 8 });
      }
      return out;
    };
    const text = (e?: { count: number; at: number }) => (e ? String.fromCharCode(...bytes.slice(e.at, e.at + Math.min(40, e.count))).replace(/\0.*$/s, '') : '');
    const rational = (o: number) => u32(o) / (u32(o + 4) || 1);
    const root = entries(tiff + u32(tiff + 4));
    const exifAt = root.get(0x8769);
    const gpsAt = root.get(0x8825);
    const exif = exifAt ? entries(tiff + u32(exifAt.at)) : new Map();
    const at = exifTime(text(exif.get(0x9003)) || text(root.get(0x0132)), text(exif.get(0x9011)) || text(exif.get(0x9010)));
    let lat: number | null = null;
    let lng: number | null = null;
    if (gpsAt) {
      const gps = entries(tiff + u32(gpsAt.at));
      const degrees = (tag: number, refTag: number, negative: string) => {
        const e = gps.get(tag);
        if (!e || e.count !== 3) return null;
        const d = rational(e.at) + rational(e.at + 8) / 60 + rational(e.at + 16) / 3600;
        return Number.isFinite(d) ? (text(gps.get(refTag)).startsWith(negative) ? -d : d) : null;
      };
      lat = degrees(2, 1, 'S');
      lng = degrees(4, 3, 'W');
      // Zeroes are a phone that hid it.
      if (lat == null || lng == null || (lat === 0 && lng === 0)) {
        lat = null;
        lng = null;
      }
    }
    return { at, lat, lng };
  } catch {
    return NOTHING;
  }
}

/** A photo's own facts; the file's date stands in for one that says nothing (a copy's date may be its copying: it's only used if it falls in the ride). */
export async function photoFacts(file: Blob & { lastModified?: number }): Promise<PhotoFacts> {
  const facts = readExif(await file.slice(0, 512 * 1024).arrayBuffer());
  return facts.at == null && file.lastModified ? { ...facts, at: file.lastModified } : facts;
}

const EDGE_MS = 10 * 60_000;
const NEAR_M = 400;

/** The moment of the ride (ms) a photo belongs to: when it was taken, else where; null when it's neither. */
export function placeOnRide(facts: PhotoFacts, points: Array<{ lat: number; lng: number; timestamp: number }>): number | null {
  if (points.length < 2) return null;
  const start = points[0].timestamp;
  const end = points[points.length - 1].timestamp;
  if (facts.at != null && facts.at >= start - EDGE_MS && facts.at <= end + EDGE_MS) return Math.min(end, Math.max(start, facts.at));
  if (facts.lat == null || facts.lng == null) return null;
  const k = Math.cos((facts.lat * Math.PI) / 180);
  let best = null as number | null;
  let bestD = NEAR_M;
  for (const p of points) {
    const d = Math.hypot((p.lat - facts.lat) * 110_540, (p.lng - facts.lng) * 111_320 * k);
    if (d < bestD) {
      bestD = d;
      best = p.timestamp;
    }
  }
  return best;
}
