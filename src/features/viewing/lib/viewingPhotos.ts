/**
 * Photos clipped to viewing notes, in their own database (`blacktop_viewings`).
 * Never in a backup, swept by Burn, listed on the Storage page.
 */
import { photoBox } from '@/lib/photoBox';

const box = photoBox('blacktop_viewings', 'vw');

export const addViewingPhoto = box.add;
export const deleteViewingPhotos = box.remove;
export const viewingPhotosSize = box.size;
export const useViewingPhotoUrls = box.useUrls;
