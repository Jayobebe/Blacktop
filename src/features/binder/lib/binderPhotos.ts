/**
 * The Binder's photos, in their own database (`blacktop_binder`): a document's
 * details carry only the ids. Never in a backup (they're the documents
 * themselves) and swept by Burn; listed on the Storage page.
 */
import { photoBox } from '@/lib/photoBox';

const box = photoBox('blacktop_binder', 'bp');

export const addDocPhoto = box.add;
export const loadDocPhoto = box.load;
export const deleteDocPhotos = box.remove;
/** How much the Binder's photos take (the Storage page). */
export const docPhotosSize = box.size;
/** Addresses for photos, for <img>. */
export const useDocPhotoUrls = box.useUrls;
