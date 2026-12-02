/**
 * Photos riders pin to a job's steps, in their own database (`blacktop_manuals`).
 * Never in a backup, swept by Burn, listed on the Storage page.
 */
import { photoBox } from '@/lib/photoBox';

const box = photoBox('blacktop_manuals', 'mp');

export const addStepPhoto = box.add;
export const deleteStepPhotos = box.remove;
export const stepPhotosSize = box.size;
export const useStepPhotoUrls = box.useUrls;
