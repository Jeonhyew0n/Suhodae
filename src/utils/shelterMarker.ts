import { ShelterCategory } from '../types/suhodae';

export type ShelterFacilityCategory = Exclude<ShelterCategory, '전체'>;

export const SHELTER_MARKER_ASSETS: Record<ShelterFacilityCategory, string> = {
  학교: '/assets/markers/shelter-school.png',
  관공서: '/assets/markers/shelter-gov.png',
  경로당: '/assets/markers/shelter-senior.png',
  공공시설: '/assets/markers/shelter-public.png',
  기타시설: '/assets/markers/shelter-other.png',
};

export const SHELTER_MARKER_COLORS: Record<ShelterFacilityCategory, string> = {
  학교: '#F19A0D',
  관공서: '#2346A5',
  경로당: '#F34555',
  공공시설: '#0A887F',
  기타시설: '#5E6F84',
};

export function getShelterMarkerSrc(category: ShelterFacilityCategory): string {
  return SHELTER_MARKER_ASSETS[category] ?? SHELTER_MARKER_ASSETS.기타시설;
}
