/** Somewhere to stay near a spot: hotels, guest houses, hostels and campsites, from OpenStreetMap (place-search). */
import { supabase } from '@/integrations/supabase/client';
import { tr } from '@/lib/i18n';

export type StayKind = 'rooms' | 'camp';
/** The map's own values (place-search TOURISM_VALUES). */
const VALUES: Record<StayKind, string[]> = {
  rooms: ['hotel', 'guest_house', 'motel', 'hostel'],
  camp: ['camp_site', 'caravan_site'],
};

export interface FoundStay {
  id: string;
  name: string;
  lat: number;
  lng: number;
  address?: string;
  phone?: string;
  website?: string;
  kind: string;
  km: number;
}

export function stayName(kind: string): string {
  switch (kind) {
    case 'hotel':
      return tr("Hotel");
    case 'guest_house':
      return tr("Guest house");
    case 'motel':
      return tr("Motel");
    case 'hostel':
      return tr("Hostel");
    case 'camp_site':
      return tr("Campsite");
    case 'caravan_site':
      return tr("Caravan site");
    default:
      return tr("Somewhere to stay");
  }
}

interface Element {
  id: string;
  lat: number;
  lon: number;
  tags?: Record<string, string>;
}

/** The nearest thirty within 15 km (null: couldn't be asked). */
export async function findStays(at: { lat: number; lng: number }, kind: StayKind): Promise<FoundStay[] | null> {
  const { data, error } = await supabase.functions.invoke('place-search', { body: { kind: 'overpass', lat: at.lat, lon: at.lng, radius_m: 15000, amenities: VALUES[kind], limit: 60 } });
  if (error || !Array.isArray(data)) return null;
  const k = Math.cos((at.lat * Math.PI) / 180);
  return (data as Element[])
    .filter((e) => e.tags?.name && VALUES[kind].includes(e.tags.tourism ?? ''))
    .map((e) => {
      const t = e.tags!;
      const website = t.website ?? t['contact:website'] ?? '';
      return {
        id: String(e.id),
        name: t.name,
        kind: t.tourism,
        lat: e.lat,
        lng: e.lon,
        address: [t['addr:street'], t['addr:city'], t['addr:postcode']].filter(Boolean).join(', ') || undefined,
        phone: t.phone ?? t['contact:phone'] ?? undefined,
        website: /^https?:\/\//.test(website) ? website : undefined,
        km: Math.hypot((e.lat - at.lat) * 110.54, (e.lon - at.lng) * 111.32 * k),
      };
    })
    .sort((a, b) => a.km - b.km)
    .slice(0, 30);
}
