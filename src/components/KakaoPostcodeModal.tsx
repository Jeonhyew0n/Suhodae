import { Loader2, MapPin, RefreshCw, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { SEOUL_DISTRICTS } from '../data/seoulSeedData';

export interface KakaoPostcodeData {
  zonecode: string;
  address: string;
  addressType: 'R' | 'J';
  userSelectedType: 'R' | 'J';
  roadAddress: string;
  jibunAddress: string;
  autoRoadAddress: string;
  autoJibunAddress: string;
  sido: string;
  sigungu: string;
  bname: string;
  bname1: string;
  buildingName: string;
  apartment: string;
}

export interface KakaoPostcodeSelection {
  zonecode: string;
  address: string;
  roadAddress: string;
  jibunAddress: string;
  district: string;
  dong: string;
  buildingName: string;
  lat: number | null;
  lng: number | null;
}

type KakaoPostcodeCtor = new (options: {
  oncomplete: (data: KakaoPostcodeData) => void;
  onclose?: (state: 'FORCE_CLOSE' | 'COMPLETE_CLOSE') => void;
  width?: string | number;
  height?: string | number;
}) => {
  embed: (element: HTMLElement, options?: { q?: string; autoClose?: boolean }) => void;
};

declare global {
  interface Window {
    daum?: {
      Postcode?: KakaoPostcodeCtor;
    };
  }
}

const POSTCODE_SCRIPT_URL =
  'https://t1.kakaocdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js';

function getPostcodeCtor(): KakaoPostcodeCtor | undefined {
  if (typeof window === 'undefined') return undefined;
  const win = window as Window & { kakao?: { Postcode?: KakaoPostcodeCtor } };
  return win.kakao?.Postcode || win.daum?.Postcode;
}

let scriptLoadPromise: Promise<void> | null = null;

function loadKakaoPostcodeScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('브라우저 환경에서만 사용할 수 있습니다.'));
  }
  if (getPostcodeCtor()) {
    return Promise.resolve();
  }
  if (scriptLoadPromise) {
    return scriptLoadPromise;
  }

  scriptLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-kakao-postcode="true"]');
    if (existing) {
      if (getPostcodeCtor()) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => {
          scriptLoadPromise = null;
          reject(new Error('카카오 우편번호 스크립트를 불러오지 못했습니다.'));
        },
        { once: true },
      );
      return;
    }

    const script = document.createElement('script');
    script.src = POSTCODE_SCRIPT_URL;
    script.async = true;
    script.dataset.kakaoPostcode = 'true';
    script.onload = () => {
      if (getPostcodeCtor()) {
        resolve();
      } else {
        scriptLoadPromise = null;
        reject(new Error('카카오 우편번호 서비스를 초기화하지 못했습니다.'));
      }
    };
    script.onerror = () => {
      scriptLoadPromise = null;
      reject(new Error('네트워크 상태를 확인한 후 다시 시도해 주세요.'));
    };
    document.head.appendChild(script);
  });

  return scriptLoadPromise;
}

function normalizeSidoName(sido: string): string {
  const s = sido.trim();
  const map: Record<string, string> = {
    서울: '서울특별시',
    부산: '부산광역시',
    대구: '대구광역시',
    인천: '인천광역시',
    광주: '광주광역시',
    대전: '대전광역시',
    울산: '울산광역시',
    세종: '세종특별자치시',
    경기: '경기도',
    강원: '강원특별자치도',
    충북: '충청북도',
    충남: '충청남도',
    전북: '전북특별자치도',
    전남: '전라남도',
    경북: '경상북도',
    경남: '경상남도',
    제주: '제주특별자치도',
  };
  return map[s] || s;
}

async function resolveAddressCoords(
  data: KakaoPostcodeData,
  baseAddress: string,
  district: string,
): Promise<{ lat: number | null; lng: number | null }> {
  const roadAddr = data.roadAddress || data.autoRoadAddress || '';
  const jibunAddr = data.jibunAddress || data.autoJibunAddress || '';

  // 1. Try client-side Kakao Maps Geocoder if SDK is already loaded
  const kakaoGeocoderCtor = (
    window as Window & {
      kakao?: {
        maps?: {
          services?: {
            Status?: { OK?: string };
            Geocoder?: new () => {
              addressSearch: (
                addr: string,
                cb: (result: Array<{ x: string; y: string }>, status: string) => void,
              ) => void;
            };
          };
        };
      };
    }
  ).kakao?.maps?.services?.Geocoder;

  if (kakaoGeocoderCtor) {
    const okStatus =
      (
        window as Window & {
          kakao?: { maps?: { services?: { Status?: { OK?: string } } } };
        }
      ).kakao?.maps?.services?.Status?.OK ?? 'OK';
    const queryAddr = roadAddr || jibunAddr || baseAddress;
    const sdkResult = await new Promise<{ lat: number | null; lng: number | null }>((resolve) => {
      try {
        const geocoder = new kakaoGeocoderCtor();
        geocoder.addressSearch(queryAddr, (results, status) => {
          if (status === okStatus && results?.[0]) {
            const lat = Number(results[0].y);
            const lng = Number(results[0].x);
            if (Number.isFinite(lat) && Number.isFinite(lng)) {
              resolve({ lat, lng });
              return;
            }
          }
          resolve({ lat: null, lng: null });
        });
      } catch {
        resolve({ lat: null, lng: null });
      }
    });
    if (sdkResult.lat !== null && sdkResult.lng !== null) {
      return sdkResult;
    }
  }

  // 2. Call backend /api/geocode-address (Kakao Local Address API -> OSM Nominatim)
  try {
    const params = new URLSearchParams({
      address: baseAddress,
      roadAddress: roadAddr,
      jibunAddress: jibunAddr,
      sido: data.sido || '',
      sigungu: data.sigungu || '',
      bname: data.bname || data.bname1 || '',
      buildingName: data.buildingName || '',
    });
    const res = await fetch(`/api/geocode-address?${params.toString()}`, {
      signal: AbortSignal.timeout(7000),
    });
    if (res.ok) {
      const payload = (await res.json()) as { lat: number | null; lng: number | null };
      if (
        typeof payload.lat === 'number' &&
        typeof payload.lng === 'number' &&
        Number.isFinite(payload.lat) &&
        Number.isFinite(payload.lng)
      ) {
        return { lat: payload.lat, lng: payload.lng };
      }
    }
  } catch {
    // Fall back to district center if available
  }

  const matchedDistrict = SEOUL_DISTRICTS.find(
    (d) =>
      d.name === district ||
      (data.sigungu && (d.shortName === data.sigungu || d.name.includes(data.sigungu))),
  );
  if (matchedDistrict?.center) {
    return { lat: matchedDistrict.center.lat, lng: matchedDistrict.center.lng };
  }

  return { lat: null, lng: null };
}

interface KakaoPostcodeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (selection: KakaoPostcodeSelection) => void | Promise<void>;
  title?: string;
  initialQuery?: string;
}

export function KakaoPostcodeModal({
  isOpen,
  onClose,
  onSelect,
  title = '카카오 우편번호 주소 검색',
  initialQuery,
}: KakaoPostcodeModalProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const onSelectRef = useRef(onSelect);
  const onCloseRef = useRef(onClose);
  onSelectRef.current = onSelect;
  onCloseRef.current = onClose;

  const [loadingScript, setLoadingScript] = useState(false);
  const [resolvingCoords, setResolvingCoords] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [retrySeq, setRetrySeq] = useState(0);

  const handleRetry = useCallback(() => {
    scriptLoadPromise = null;
    setLoadError('');
    setRetrySeq((n) => n + 1);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setLoadingScript(true);
    setLoadError('');
    setResolvingCoords(false);

    loadKakaoPostcodeScript()
      .then(() => {
        if (cancelled) return;
        const container = containerRef.current;
        const PostcodeCtor = getPostcodeCtor();
        if (!container || !PostcodeCtor) {
          throw new Error('카카오 우편번호 위젯을 표시할 수 없습니다.');
        }
        container.innerHTML = '';

        const postcode = new PostcodeCtor({
          width: '100%',
          height: '100%',
          oncomplete: async (data) => {
            if (cancelled) return;
            setResolvingCoords(true);
            try {
              const roadAddr = data.roadAddress || data.autoRoadAddress || '';
              const jibunAddr = data.jibunAddress || data.autoJibunAddress || '';
              const baseAddress =
                data.userSelectedType === 'R'
                  ? roadAddr || data.address || jibunAddr
                  : jibunAddr || data.address || roadAddr;
              const normalizedSido = normalizeSidoName(data.sido || '');
              const district = [normalizedSido, data.sigungu].filter(Boolean).join(' ').trim();
              const dong = (data.bname || data.bname1 || data.sigungu || '').trim();
              const displayAddress =
                data.buildingName &&
                data.userSelectedType === 'R' &&
                !baseAddress.includes(data.buildingName)
                  ? `${baseAddress} (${data.buildingName})`
                  : baseAddress;

              const coords = await resolveAddressCoords(data, baseAddress, district);
              if (cancelled) return;

              await onSelectRef.current({
                zonecode: data.zonecode,
                address: displayAddress,
                roadAddress: roadAddr || baseAddress,
                jibunAddress: jibunAddr || baseAddress,
                district: district || '서울특별시',
                dong,
                buildingName: data.buildingName || '',
                lat: coords.lat,
                lng: coords.lng,
              });
              onCloseRef.current();
            } finally {
              if (!cancelled) {
                setResolvingCoords(false);
              }
            }
          },
        });

        postcode.embed(container, {
          q: initialQuery?.trim() || undefined,
          autoClose: false,
        });
        setLoadingScript(false);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLoadingScript(false);
          setLoadError(
            err instanceof Error
              ? err.message
              : '카카오 우편번호 서비스를 불러오지 못했습니다.',
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, retrySeq, initialQuery]);

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4"
        >
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            className="w-full max-w-lg rounded-t-3xl sm:rounded-3xl bg-white border border-[#E2E8F0] shadow-2xl overflow-hidden flex flex-col"
          >
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2 bg-white">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-[#E6F4F1] text-[#136F78] flex items-center justify-center shrink-0">
                  <MapPin className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 truncate">{title}</h3>
                  <p className="text-[11px] text-slate-500 truncate">
                    도로명 · 지번 · 건물명을 검색해 선택하세요
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="닫기"
                className="min-w-[38px] min-h-[38px] rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="relative w-full h-[460px] sm:h-[490px] bg-white">
              <div ref={containerRef} className="w-full h-full" />

              {(loadingScript || resolvingCoords) && !loadError && (
                <div className="absolute inset-0 bg-white/90 backdrop-blur-xs flex flex-col items-center justify-center gap-2.5 text-slate-700 z-10">
                  <Loader2 className="w-6 h-6 animate-spin text-[#136F78]" />
                  <p className="text-xs font-semibold">
                    {resolvingCoords
                      ? '선택한 주소의 지도 좌표를 확인하고 있습니다...'
                      : '카카오 우편번호 서비스를 불러오는 중...'}
                  </p>
                </div>
              )}

              {loadError && (
                <div className="absolute inset-0 bg-white flex flex-col items-center justify-center p-6 text-center gap-3 z-10">
                  <p className="text-sm font-bold text-slate-900">
                    카카오 우편번호 창을 열지 못했습니다
                  </p>
                  <p className="text-xs text-slate-500 leading-relaxed max-w-xs">{loadError}</p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleRetry}
                      className="min-h-[40px] px-4 rounded-xl bg-[#136F78] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      다시 시도
                    </button>
                    <button
                      type="button"
                      onClick={onClose}
                      className="min-h-[40px] px-4 rounded-xl border border-slate-200 text-slate-700 text-xs font-semibold"
                    >
                      닫기
                    </button>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
