import { DistrictOption, LatLng } from '../types/suhodae';

const EARTH_RADIUS_M = 6371000;

export const GEOLOCATION_OPTIONS: PositionOptions = {
  enableHighAccuracy: true,
  timeout: 10000,
  maximumAge: 0,
};

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function getHaversineDistanceMeters(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return Math.round(2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)));
}

export function formatDistance(meters: number): string {
  if (meters < 1000) {
    return `${meters}m`;
  }
  return `${(meters / 1000).toFixed(1)}km`;
}

export function formatLocationTimestamp(date: Date | number = new Date()): string {
  const d = typeof date === 'number' ? new Date(date) : date;
  return d.toLocaleTimeString('ko-KR', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export type LocationErrorReason =
  | 'permission_denied'
  | 'unavailable'
  | 'timeout'
  | 'unsupported';

export interface LocationErrorInfo {
  code: number;
  reason: LocationErrorReason;
  label: string;
  message: string;
}

export interface DetectedLocationResult {
  coords: LatLng | null;
  source: 'gps' | 'error';
  accuracy: number | null;
  updatedAt: string | null;
  error?: LocationErrorInfo;
}

export interface ReverseGeocodeResult {
  source: string;
  lat: number;
  lng: number;
  districtName: string;
  dongName: string;
  fullAddress: string;
}

export function mapGeolocationError(err: unknown): LocationErrorInfo {
  const geoErr = err as Partial<GeolocationPositionError> | undefined;
  const code = typeof geoErr?.code === 'number' ? geoErr.code : 2;
  const nativeMsg = geoErr?.message ? ` (${geoErr.message})` : '';

  if (code === 1) {
    return {
      code: 1,
      reason: 'permission_denied',
      label: '권한 거부',
      message: `위치 권한이 거부되었습니다 (에러 코드 1). 브라우저 주소창에서 위치 권한을 허용한 뒤 "내 위치 다시 찾기"를 눌러 주세요.${nativeMsg}`,
    };
  }
  if (code === 3) {
    return {
      code: 3,
      reason: 'timeout',
      label: '시간 초과',
      message: `현재 위치 응답 시간이 초과되었습니다 (에러 코드 3, 10초 초과). GPS/Wi-Fi 상태를 확인한 뒤 "내 위치 다시 찾기"를 눌러 주세요.${nativeMsg}`,
    };
  }
  return {
    code: 2,
    reason: 'unavailable',
    label: '위치 확인 불가',
    message: `현재 위치 정보를 확인할 수 없습니다 (에러 코드 2). 기기 위치 서비스가 켜져 있는지 확인한 뒤 다시 시도해 주세요.${nativeMsg}`,
  };
}

export function isCoarseNetworkAccuracy(accuracy: number | null): boolean {
  return accuracy !== null && accuracy > 150;
}

function getCurrentPositionPromise(options: PositionOptions): Promise<GeolocationPosition> {
  return new Promise<GeolocationPosition>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, options);
  });
}

/**
 * Standard browser Geolocation API lookup.
 * Strictly uses navigator.geolocation.getCurrentPosition with:
 * { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }.
 * Never substitutes IP estimation or arbitrary default coordinates.
 */
export async function detectUserLocation(): Promise<DetectedLocationResult> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    const error: LocationErrorInfo = {
      code: 0,
      reason: 'unsupported',
      label: '지원되지 않음',
      message: '현재 브라우저 환경에서 Geolocation API를 지원하지 않습니다.',
    };
    console.warn('[SuhoDae Geo] Geolocation API unsupported:', error);
    return {
      coords: null,
      source: 'error',
      accuracy: null,
      updatedAt: formatLocationTimestamp(),
      error,
    };
  }

  try {
    const position = await getCurrentPositionPromise(GEOLOCATION_OPTIONS);
    const { latitude, longitude, accuracy } = position.coords;

    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      const invalidErr: LocationErrorInfo = {
        code: 2,
        reason: 'unavailable',
        label: '위치 확인 불가',
        message: '유효한 위도·경도 좌표를 수신하지 못했습니다 (에러 코드 2).',
      };
      console.warn('[SuhoDae Geo] Invalid coordinates from getCurrentPosition:', invalidErr);
      return {
        coords: null,
        source: 'error',
        accuracy: null,
        updatedAt: formatLocationTimestamp(),
        error: invalidErr,
      };
    }

    const roundedAcc = Number.isFinite(accuracy) ? Math.round(accuracy) : null;
    const updatedAt = formatLocationTimestamp(position.timestamp || Date.now());

    console.info('[SuhoDae Geo] navigator.geolocation.getCurrentPosition 성공:', {
      lat: latitude,
      lng: longitude,
      accuracy: roundedAcc,
      updatedAt,
    });

    return {
      coords: { lat: latitude, lng: longitude },
      source: 'gps',
      accuracy: roundedAcc,
      updatedAt,
    };
  } catch (err: unknown) {
    const mapped = mapGeolocationError(err);
    console.warn('[SuhoDae Geo] navigator.geolocation.getCurrentPosition 실패:', {
      code: mapped.code,
      reason: mapped.reason,
      label: mapped.label,
      message: mapped.message,
    });
    return {
      coords: null,
      source: 'error',
      accuracy: null,
      updatedAt: formatLocationTimestamp(),
      error: mapped,
    };
  }
}

export async function fetchReverseGeocode(lat: number, lng: number): Promise<ReverseGeocodeResult> {
  try {
    const res = await fetch(`/api/reverse-geocode?lat=${lat}&lng=${lng}`);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const data = (await res.json()) as ReverseGeocodeResult;
    if (data.source === 'coordinates') {
      console.warn('[SuhoDae Geo] Reverse geocode returned coordinate fallback:', data);
    } else {
      console.info('[SuhoDae Geo] Reverse geocode success:', data);
    }
    return data;
  } catch (err) {
    console.warn('[SuhoDae Geo] Reverse geocode request failed:', { lat, lng, err });
    return {
      source: 'coordinates',
      lat,
      lng,
      districtName: '주소 변환 실패',
      dongName: `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
      fullAddress: `위도 ${lat.toFixed(5)}, 경도 ${lng.toFixed(5)}`,
    };
  }
}

export function findNearestDistrict(coords: LatLng, districts: DistrictOption[]): DistrictOption | null {
  let best: DistrictOption | null = null;
  let minDist = Infinity;
  for (const d of districts) {
    if (!d.center) continue;
    const dist = getHaversineDistanceMeters(coords, d.center);
    if (dist < minDist) {
      minDist = dist;
      best = d;
    }
  }
  return best;
}
