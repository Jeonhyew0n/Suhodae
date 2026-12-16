import normalDrainImg from '../assets/images/drain_normal_seoul_1795671066908.jpg';
import cautionDrainImg from '../assets/images/drain_caution_leaves_1795671068646.jpg';
import dangerDrainImg from '../assets/images/drain_danger_clogged_1795671068461.jpg';

export const DRAIN_PHOTOS = {
  normal: normalDrainImg,
  caution: cautionDrainImg,
  danger: dangerDrainImg,
} as const;

const DEFAULT_DRAIN_PHOTO_SET = new Set<string>([
  DRAIN_PHOTOS.normal,
  DRAIN_PHOTOS.caution,
  DRAIN_PHOTOS.danger,
]);

export function isDefaultDrainPhoto(photoUrl?: string | null): boolean {
  if (!photoUrl) return false;
  return DEFAULT_DRAIN_PHOTO_SET.has(photoUrl) || photoUrl.includes('/src/assets/images/drain_');
}
