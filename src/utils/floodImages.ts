import streetFloodImg from '../assets/images/flood_street_rain_1797326682018.jpg';
import riversideFloodImg from '../assets/images/flood_riverside_road_1797326683131.jpg';
import alleyFloodImg from '../assets/images/flood_alley_puddle_1797326682189.jpg';

export const FLOOD_PHOTOS = {
  street: streetFloodImg,
  riverside: riversideFloodImg,
  alley: alleyFloodImg,
} as const;

export function pickFloodPhoto(hintText: string): string {
  const text = hintText || '';
  if (/천|대교|강변|교차|하천|램프|지하|터널|고속/.test(text)) {
    return FLOOD_PHOTOS.riverside;
  }
  if (/골목|시장|먹자|상가|로데오|주택|반지하|빌라/.test(text)) {
    return FLOOD_PHOTOS.alley;
  }
  return FLOOD_PHOTOS.street;
}
