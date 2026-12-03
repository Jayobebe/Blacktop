/**
 * A sale pack opened by someone with Blacktop of their own becomes a viewing
 * in one tap: the clipboard starts with the vehicle's name, kind and year, the
 * asking price (when it's in the buyer's own currency), its garage picture,
 * the seller's photos clipped on, the plate ready for the official record and
 * the seller's words in the notes, with a link back to the pack.
 */
import { tr } from '@/lib/i18n';
import { addViewing, getViewings, updateViewing, type Viewing } from '@/features/viewing';
import { addViewingPhoto } from '@/features/viewing/lib/viewingPhotos';
import { MAX_PICS } from '@/features/viewing/lib/viewingStore';
import { getLedger, ledgerCurrency, moneyText } from '@/features/garage/lib/ledger';
import type { PublicSalePack } from './pack';

export const viewingForSale = (saleId: string): Viewing | undefined => getViewings().find((v) => v.sale === saleId);

export async function viewingFromSale(saleId: string, pack: PublicSalePack): Promise<Viewing | 'full'> {
  const had = viewingForSale(saleId);
  if (had) return had;
  const d = pack.data;
  const v = addViewing(d.title, d.kind ?? 'motorcycle');
  if (!v) return 'full';
  const mine = ledgerCurrency(getLedger());
  const priceHere = d.price && d.price.currency === mine ? d.price.amount : undefined;
  const notes = [
    d.price && priceHere == null ? tr("Asking {0}.", [moneyText(d.price.amount, d.price.currency)]) : null,
    d.description ? tr("From the seller: {0}", [d.description]) : null,
  ]
    .filter(Boolean)
    .join('\n\n')
    .slice(0, 2000);
  updateViewing(v.id, {
    sale: saleId,
    salePlate: d.official?.plate,
    year: d.year ? String(d.year) : undefined,
    price: priceHere,
    notes: notes || undefined,
    photos: d.picture ? { hero: d.picture } : undefined,
  });
  const pics: string[] = [];
  for (const p of d.photos.slice(0, MAX_PICS)) {
    try {
      pics.push(await addViewingPhoto(await (await fetch(p)).blob()));
    } catch {
      /* the phone's full: the rest stay on the pack */
    }
  }
  if (pics.length) updateViewing(v.id, { pics });
  return getViewings().find((x) => x.id === v.id) ?? v;
}
