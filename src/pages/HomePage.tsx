import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Check,
  ChevronRight,
  Cloud,
  CloudRain,
  CloudSun,
  Coins,
  Droplets,
  Loader2,
  LocateFixed,
  MapPin,
  Snowflake,
  Sun,
  Umbrella,
  Waves,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { HomeChatbot } from '../components/HomeChatbot';
import { KakaoPostcodeModal, KakaoPostcodeSelection } from '../components/KakaoPostcodeModal';
import { useAppState } from '../context/AppStateContext';
import { SEOUL_DISTRICTS } from '../data/seoulSeedData';

function CitySkylineIllustration() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 124 44"
      className="w-24 h-9 text-[#136F78]/20 shrink-0 hidden sm:block"
      fill="none"
    >
      <path
        d="M4 42V22h12v20M18 42V14h14v28M34 42V26h10v16M46 42V8h18v34M66 42V18h14v24M82 42V12h16v30M100 42V24h18v18"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M2 42h120" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <rect x="51" y="14" width="3" height="4" rx="0.5" fill="currentColor" />
      <rect x="57" y="14" width="3" height="4" rx="0.5" fill="currentColor" />
      <rect x="51" y="22" width="3" height="4" rx="0.5" fill="currentColor" />
      <rect x="57" y="22" width="3" height="4" rx="0.5" fill="currentColor" />
      <rect x="87" y="18" width="3" height="4" rx="0.5" fill="currentColor" />
      <rect x="92" y="18" width="3" height="4" rx="0.5" fill="currentColor" />
    </svg>
  );
}

export function HomePage() {
  const navigate = useNavigate();
  const {
    selectedDistrict,
    setSelectedDistrictByName,
    districtStats,
    simulateHeavyRain,
    setSimulateHeavyRain,
    weatherStatus,
    pointBalanceDoc,
    drains,
    notifications,
    unreadNotificationCount,
    markNotificationRead,
    showToast,
    locationSource,
    locationPermission,
    locationError,
    currentDong,
    currentAddress,
    isAutoLocation,
    isLocating,
    refreshLiveLocation,
    setCustomUserLocation,
    userLocation,
  } = useAppState();

  const [isRegionModalOpen, setIsRegionModalOpen] = useState(false);
  const [isPostcodeOpen, setIsPostcodeOpen] = useState(false);
  const [regionSearchQuery, setRegionSearchQuery] = useState('');
  const [regionSearchResults, setRegionSearchResults] = useState<
    Array<{ placeName: string; addressName: string; lat: number; lng: number }>
  >([]);
  const [isSearchingRegion, setIsSearchingRegion] = useState(false);
  const [isAlertDrawerOpen, setIsAlertDrawerOpen] = useState(false);
  const [hasUnreadAlerts, setHasUnreadAlerts] = useState(false);
  const [seenFloodIds, setSeenFloodIds] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem('suhodae_seen_flood_alert_ids');
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });
  const [sessionNewFloodIds, setSessionNewFloodIds] = useState<string[]>([]);

  const liveFloodAlerts = useMemo(
    () =>
      drains.filter(
        (d) =>
          d.dataSource === 'firestore' &&
          Boolean(d.reportType?.includes('침수') || d.name?.includes('침수 제보')),
      ),
    [drains],
  );

  const unseenFloodAlerts = useMemo(
    () => liveFloodAlerts.filter((d) => !seenFloodIds.includes(d.id)),
    [liveFloodAlerts, seenFloodIds],
  );

  useEffect(() => {
    const q = regionSearchQuery.trim();
    if (!isRegionModalOpen || q.length < 2) {
      setRegionSearchResults([]);
      setIsSearchingRegion(false);
      return;
    }
    let active = true;
    setIsSearchingRegion(true);
    const timer = window.setTimeout(async () => {
      try {
        const coordParams = userLocation ? `&lat=${userLocation.lat}&lng=${userLocation.lng}` : '';
        const res = await fetch(
          `/api/search-place?query=${encodeURIComponent(q)}${coordParams}`,
        );
        const data = (await res.json()) as {
          documents?: Array<{ placeName: string; addressName: string; lat: number; lng: number }>;
        };
        if (active) {
          setRegionSearchResults(Array.isArray(data.documents) ? data.documents.slice(0, 5) : []);
        }
      } catch {
        if (active) setRegionSearchResults([]);
      } finally {
        if (active) setIsSearchingRegion(false);
      }
    }, 350);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [regionSearchQuery, isRegionModalOpen, userLocation?.lat, userLocation?.lng]);

  const isEmergencyRecommended = selectedDistrict.precipitationMm >= 15;

  const handleOpenAlerts = () => {
    setHasUnreadAlerts(false);
    const newlyUnseen = unseenFloodAlerts.map((d) => d.id);
    setSessionNewFloodIds(newlyUnseen);
    if (liveFloodAlerts.length > 0) {
      const nextSeen = Array.from(new Set([...seenFloodIds, ...liveFloodAlerts.map((d) => d.id)]));
      setSeenFloodIds(nextSeen);
      try {
        window.localStorage.setItem('suhodae_seen_flood_alert_ids', JSON.stringify(nextSeen));
      } catch {
        // ignore storage quota errors
      }
    }
    setIsAlertDrawerOpen(true);
  };

  return (
    <div className="min-h-dvh bg-[#F8FAFC] pb-28">
      <div className="max-w-lg mx-auto md:max-w-4xl px-4 md:px-8 pt-6 flex flex-col gap-6">
        {/* 상단 헤더 */}
        <header className="flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <img
                src="/assets/aistudio/image_ba3a5a4b.png"
                alt="수호대 로고"
                className="w-10 h-10 object-contain shrink-0"
              />
              <h1 className="text-[28px] sm:text-3xl font-extrabold leading-none tracking-tight text-slate-900">
                수호대
              </h1>
            </div>
            <p className="text-sm text-slate-600 mt-1">함께 만드는 안전한 우리 동네</p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <CitySkylineIllustration />
            <button
              type="button"
              onClick={() => navigate('/profile')}
              aria-label="내 포인트 지갑"
              className="min-h-[44px] px-3 rounded-2xl bg-white border border-[#E2E8F0] hover:border-[#136F78]/40 flex items-center gap-1.5 text-xs font-bold text-[#136F78] tabular-nums whitespace-nowrap transition-colors"
            >
              <Coins className="w-4 h-4" />
              <span>{pointBalanceDoc.balance.toLocaleString()}P</span>
            </button>
            <button
              type="button"
              onClick={handleOpenAlerts}
              aria-label="기상 및 침수 알림 확인"
              className="relative min-w-[44px] min-h-[44px] rounded-2xl bg-white border border-[#E2E8F0] hover:border-slate-300 flex items-center justify-center text-slate-700 transition-colors"
            >
              <Bell className="w-5 h-5" />
              {(hasUnreadAlerts || unreadNotificationCount > 0 || unseenFloodAlerts.length > 0) && (
                <span
                  aria-label="읽지 않은 알림 있음"
                  className="absolute top-2.5 right-2.5 w-2 h-2 rounded-full bg-red-500 ring-2 ring-white"
                />
              )}
            </button>
          </div>
        </header>

        {/* 기상청 강수량 임계치 초과 시 재난 대응 모드 권장 배너 */}
        <AnimatePresence>
          {isEmergencyRecommended && (
            <motion.section
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="rounded-2xl bg-[#1E293B] text-white p-4 md:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border border-slate-700"
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-red-500/20 text-red-300 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <p className="text-xs font-medium text-sky-300">
                    기상청 초단기예보 · {selectedDistrict.shortName}
                  </p>
                  <p className="text-sm font-semibold mt-0.5 text-white">
                    {selectedDistrict.weatherLabel} — 재난 대응 모드 전환을 권장합니다
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => navigate('/map?mode=emergency')}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-red-500 hover:bg-red-600 text-white text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                재난 지도 바로가기
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </motion.section>
          )}
        </AnimatePresence>

        {/* 듀얼 모드 진입 2단 빅 카드 */}
        <section aria-labelledby="dual-mode-heading">
          <h2 id="dual-mode-heading" className="sr-only">
            운영 모드 선택
          </h2>
          <div className="grid grid-cols-2 gap-3 md:gap-4">
            {/* 일상 모드 카드 */}
            <motion.button
              type="button"
              whileTap={{ scale: 0.98 }}
              onClick={() => navigate('/map?mode=normal')}
              className="group relative text-left rounded-3xl p-4 sm:p-5 bg-gradient-to-br from-[#E6F4F1] to-[#D5ECE7] border border-[#CBE4DE] hover:border-[#136F78]/40 transition-all min-h-[168px] flex flex-col justify-between overflow-hidden"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="w-11 h-11 rounded-2xl bg-white/85 text-[#136F78] flex items-center justify-center shadow-xs">
                  <Droplets className="w-5 h-5" />
                </div>
                <span className="text-xs font-semibold text-[#0F766E] group-hover:translate-x-0.5 transition-transform inline-flex items-center gap-0.5 whitespace-nowrap">
                  열기
                  <ChevronRight className="w-3.5 h-3.5" />
                </span>
              </div>

              <div className="mt-4">
                <h3 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                  일상 모드
                </h3>
                <p className="text-xs sm:text-sm text-[#0F5961] font-medium mt-1 leading-snug">
                  지금, 빗물받이를 지켜요
                </p>
              </div>
            </motion.button>

            {/* 재난 대응 모드 카드 */}
            <motion.button
              type="button"
              whileTap={{ scale: 0.98 }}
              onClick={() => navigate('/map?mode=emergency')}
              className="group relative text-left rounded-3xl p-4 sm:p-5 bg-gradient-to-br from-[#EBF3FA] to-[#DCEAF7] border border-[#CDE0F2] hover:border-[#1E293B]/40 transition-all min-h-[168px] flex flex-col justify-between overflow-hidden"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="w-11 h-11 rounded-2xl bg-white/85 text-[#1E293B] flex items-center justify-center shadow-xs">
                  <Umbrella className="w-5 h-5" />
                </div>
                <span className="text-xs font-semibold text-[#1E293B] group-hover:translate-x-0.5 transition-transform inline-flex items-center gap-0.5 whitespace-nowrap">
                  열기
                  <ChevronRight className="w-3.5 h-3.5" />
                </span>
              </div>

              <div className="mt-4">
                <h3 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                  재난 대응 모드
                </h3>
                <p className="text-xs sm:text-sm text-slate-700 font-medium mt-1 leading-snug">
                  폭우 사태 안전하게
                </p>
              </div>
            </motion.button>
          </div>
        </section>

        {/* 오늘의 날씨 실시간 현황 섹션 */}
        {(() => {
          const isHeavy = simulateHeavyRain || selectedDistrict.precipitationMm >= 30;
          const isRaining = !isHeavy && (selectedDistrict.ptyCode > 0 || selectedDistrict.precipitationMm > 0);
          const conditionLabel = simulateHeavyRain
            ? '호우 경보'
            : weatherStatus.conditionText ||
              selectedDistrict.weatherLabel.split('·')[0]?.trim() ||
              '맑음';
          const tempValue =
            typeof weatherStatus.temperatureC === 'number'
              ? `${weatherStatus.temperatureC}°C`
              : '--°C';
          const hasDailyPrecip =
            !simulateHeavyRain &&
            typeof weatherStatus.dailyPrecipitationMm === 'number' &&
            Number.isFinite(weatherStatus.dailyPrecipitationMm);
          const precipTitle = hasDailyPrecip ? '일 강수량' : '시간당 강수량';
          const precipValue = simulateHeavyRain
            ? `${selectedDistrict.precipitationMm.toFixed(1)}mm/h`
            : hasDailyPrecip
              ? `${weatherStatus.dailyPrecipitationMm!.toFixed(1)}mm`
              : `${selectedDistrict.precipitationMm.toFixed(1)}mm/h`;

          const WeatherIcon =
            selectedDistrict.ptyCode === 3 || selectedDistrict.ptyCode === 7
              ? Snowflake
              : isHeavy || isRaining
                ? CloudRain
                : weatherStatus.skyCode === 4
                  ? Cloud
                  : weatherStatus.skyCode === 3
                    ? CloudSun
                    : Sun;

          const iconBoxCls = isHeavy
            ? 'bg-red-50 text-red-600'
            : isRaining
              ? 'bg-sky-50 text-sky-700'
              : 'bg-[#E6F4F1] text-[#136F78]';

          const conditionTextCls = isHeavy
            ? 'text-red-600'
            : isRaining
              ? 'text-sky-700'
              : 'text-slate-900';

          return (
            <section aria-labelledby="today-weather-heading" className="flex flex-col gap-6">
              <div className="flex items-center justify-between gap-2 min-h-[40px]">
                <h2
                  id="today-weather-heading"
                  className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight leading-snug"
                >
                  오늘의 날씨는?
                </h2>
                <p className="text-xs font-medium text-slate-500 whitespace-nowrap">
                  {simulateHeavyRain
                    ? '호우 시뮬레이션'
                    : weatherStatus.isTestData
                      ? '테스트 기준'
                      : `기상청 연동 · ${weatherStatus.updatedAt}`}
                </p>
              </div>

              <div className="rounded-2xl bg-white border border-[#E2E8F0] p-4 sm:p-5">
                <div className="flex items-center justify-start gap-3 pb-4 border-b border-slate-100">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${iconBoxCls}`}
                  >
                    <WeatherIcon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 text-left">
                    <p className="text-sm sm:text-base font-bold text-slate-900 truncate">
                      {selectedDistrict.name}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5 truncate">
                      기상청 초단기실황 · 일 강수량 관측
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-3 divide-x divide-[#E2E8F0] pt-4">
                  <div className="pr-2 text-center flex flex-col justify-center">
                    <p className="text-xs text-slate-500 font-medium">날씨</p>
                    <p
                      className={`text-xl sm:text-2xl font-bold mt-1.5 whitespace-nowrap truncate ${conditionTextCls}`}
                    >
                      {conditionLabel}
                    </p>
                  </div>
                  <div className="px-2 text-center flex flex-col justify-center">
                    <p className="text-xs text-slate-500 font-medium">현재 기온</p>
                    <p className="text-xl sm:text-3xl font-bold text-[#136F78] tabular-nums mt-1.5 whitespace-nowrap">
                      {tempValue}
                    </p>
                  </div>
                  <div className="pl-2 text-center flex flex-col justify-center">
                    <p className="text-xs text-slate-500 font-medium whitespace-nowrap">
                      {precipTitle}
                    </p>
                    <p className="text-xl sm:text-3xl font-bold text-sky-700 tabular-nums mt-1.5 whitespace-nowrap">
                      {precipValue}
                    </p>
                  </div>
                </div>
              </div>
            </section>
          );
        })()}

        {/* 우리 동네 실시간 현황 섹션 */}
        <section aria-labelledby="local-status-heading" className="flex flex-col gap-6">
          <div className="flex items-center justify-between gap-2 min-h-[40px]">
            <h2
              id="local-status-heading"
              className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight leading-snug"
            >
              지금 우리 동네는?
            </h2>

            <button
              type="button"
              onClick={() => setIsRegionModalOpen(true)}
              className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white border border-[#E2E8F0] hover:border-[#136F78]/50 text-xs sm:text-sm font-semibold text-slate-800 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <MapPin className="w-3.5 h-3.5 text-[#136F78] shrink-0" />
              <span>
                {isAutoLocation
                  ? locationError && locationSource === 'error'
                    ? `위치 오류 (코드 ${locationError.code}) · 재시도`
                    : currentDong !== '위치 확인 중...' &&
                        selectedDistrict.shortName &&
                        selectedDistrict.shortName !== currentDong
                      ? `${selectedDistrict.shortName} ${currentDong}`
                      : currentDong
                  : selectedDistrict.name}
              </span>
              {isAutoLocation && (locationSource === 'gps' || locationSource === 'manual') && (
                <span className="px-1.5 py-0.5 rounded bg-[#E6F4F1] text-[#0F5961] text-[10px] font-bold">
                  {locationSource === 'manual' ? '직접 설정' : 'GPS'}
                </span>
              )}
              <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </button>
          </div>

          <div className="rounded-2xl bg-white border border-[#E2E8F0] p-4 sm:p-5">
            <div className="grid grid-cols-3 divide-x divide-[#E2E8F0]">
              <div className="pr-2 text-center">
                <p className="text-xs text-slate-500 font-medium">오늘 제보</p>
                <p className="text-2xl sm:text-3xl font-bold text-slate-900 tabular-nums mt-1.5">
                  {districtStats.todayReports}
                </p>
              </div>
              <div className="px-2 text-center">
                <p className="text-xs text-slate-500 font-medium">청소 진행중</p>
                <p className="text-2xl sm:text-3xl font-bold text-[#136F78] tabular-nums mt-1.5">
                  {districtStats.cleaningInProgress}
                </p>
              </div>
              <div className="pl-2 text-center">
                <p className="text-xs text-slate-500 font-medium">해결 완료</p>
                <p className="text-2xl sm:text-3xl font-bold text-emerald-700 tabular-nums mt-1.5">
                  {districtStats.resolvedCount}
                </p>
              </div>
            </div>

            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-xs text-slate-600">
              <span className="truncate">우리 동네 빗물받이·신고 지점을 지도에서 바로 확인하세요</span>
              <button
                type="button"
                onClick={() => navigate('/map?mode=normal')}
                className="font-semibold text-[#136F78] hover:underline whitespace-nowrap shrink-0"
              >
                지도에서 보기
              </button>
            </div>
          </div>
        </section>

        {/* 캠페인 배너 카드 */}
        <section aria-label="시민 참여 캠페인">
          <div className="rounded-3xl bg-gradient-to-r from-[#E6F4F1] to-[#D5ECE7] border border-[#CBE4DE] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-sm sm:text-base font-bold text-[#0F5961]">
                작은 참여가 큰 변화를 만듭니다.
              </p>
              <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                깨끗한 빗물받이가 안전한 도시를 만듭니다. 집 앞 배수구 상태를 함께 살펴봐 주세요.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/map?mode=normal')}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#136F78] hover:bg-[#0F5961] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              주변 빗물받이 점검
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </section>
      </div>

      {/* 지역 변경 모달 */}
      <AnimatePresence>
        {isRegionModalOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="region-modal-title"
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-0 sm:p-4"
          >
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 24 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl border border-[#E2E8F0] p-5 pb-8 sm:pb-5 shadow-2xl"
            >
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 id="region-modal-title" className="text-base font-bold text-slate-900">
                    내 동네 설정
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsRegionModalOpen(false)}
                  aria-label="닫기"
                  className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500 shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* 현재 위치로 동네 인증하기 카드 */}
              <div className="rounded-2xl bg-[#F0F9F8] border border-[#CBE4DE] p-3.5 mb-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    {!(isAutoLocation && locationSource === 'gps') && (
                      <p className="text-[11px] font-bold text-[#0F5961]">
                        {isAutoLocation
                          ? locationSource === 'manual'
                            ? '지도·검색으로 직접 지정한 내 위치'
                            : locationSource === 'error'
                              ? `위치 조회 실패${locationError ? ` (에러 코드 ${locationError.code} · ${locationError.label})` : ''}`
                              : '위치 확인 중'
                          : '수동 선택 지역 사용 중'}
                      </p>
                    )}
                    <p className="text-sm font-bold text-slate-900 mt-0.5 truncate">
                      {currentDong}
                    </p>
                    <p className="text-xs text-slate-600 truncate mt-0.5">{currentAddress}</p>
                  </div>
                </div>

                {(locationPermission === 'denied' || locationError) && (
                  <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-900 leading-relaxed">
                    {locationError?.message ||
                      '브라우저 위치 권한이 차단되어 있습니다. 주소창 좌측 아이콘에서 위치 허용을 켜거나 아래에서 직접 동네를 검색해 주세요.'}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={isLocating}
                    onClick={async () => {
                      const res = await refreshLiveLocation();
                      showToast(res.message, res.ok ? 'success' : 'warning');
                      if (res.ok && res.coords) {
                        setIsRegionModalOpen(false);
                      }
                    }}
                    className="w-full min-h-[42px] rounded-xl bg-[#136F78] hover:bg-[#0F5961] disabled:opacity-60 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    {isLocating ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <LocateFixed className="w-4 h-4" />
                    )}
                    <span>{isLocating ? '위치 조회 중...' : '내 위치 다시 찾기'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsRegionModalOpen(false);
                      navigate('/map?pickLocation=1');
                    }}
                    className="w-full min-h-[42px] rounded-xl bg-white hover:bg-slate-50 border border-[#CBE4DE] text-[#0F5961] text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <MapPin className="w-4 h-4" />
                    <span>지도에서 직접 위치 맞추기</span>
                  </button>
                </div>
              </div>

              {/* 동네 / 주소 직접 검색 */}
              <div className="mb-4 space-y-1.5">
                <label htmlFor="region-search-input" className="block text-xs font-bold text-slate-800">
                  상세 도로명 주소
                  <span className="text-rose-500 ml-0.5">*</span>
                </label>
                <div className="flex items-center gap-2">
                  <div className="flex-1 min-w-0 flex items-center gap-2 rounded-2xl bg-white border border-[#E2E8F0] px-4 min-h-[46px] focus-within:border-[#136F78] focus-within:ring-2 focus-within:ring-[#136F78]/15 transition-colors">
                    <input
                      id="region-search-input"
                      type="text"
                      value={regionSearchQuery}
                      onChange={(e) => setRegionSearchQuery(e.target.value)}
                      placeholder="우측 '주소 검색'을 통해 찾으시거나 직접 입력하세요"
                      className="w-full bg-transparent text-xs sm:text-sm text-slate-900 focus:outline-none placeholder:text-slate-400"
                    />
                    {regionSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setRegionSearchQuery('')}
                        aria-label="검색어 지우기"
                        className="p-1 text-slate-400 hover:text-slate-700 shrink-0"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsPostcodeOpen(true)}
                    className="min-h-[46px] px-4 rounded-2xl bg-[#136F78] hover:bg-[#0F5961] active:scale-[0.99] text-white text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 shadow-xs transition-all"
                  >
                    주소 검색
                  </button>
                </div>

                {regionSearchQuery.trim().length >= 2 && (
                  <div className="max-h-40 overflow-y-auto rounded-xl border border-[#E2E8F0] divide-y divide-slate-100 bg-white">
                    {isSearchingRegion ? (
                      <div className="p-3 text-center text-xs text-slate-500">주소를 검색하는 중...</div>
                    ) : regionSearchResults.length === 0 ? (
                      <div className="p-3 text-center text-xs text-slate-500">
                        일치하는 주소가 없습니다. 동/구 단위로 검색해 보세요.
                      </div>
                    ) : (
                      regionSearchResults.map((place, idx) => (
                        <button
                          key={`${place.placeName}-${idx}`}
                          type="button"
                          onClick={async () => {
                            const tokens = place.addressName.split(' ').filter(Boolean);
                            const res = await setCustomUserLocation(
                              { lat: place.lat, lng: place.lng },
                              {
                                district:
                                  tokens.length >= 2 ? `${tokens[0]} ${tokens[1]}` : place.placeName,
                                address: place.addressName || place.placeName,
                              },
                            );
                            setRegionSearchQuery('');
                            setIsRegionModalOpen(false);
                            showToast(`우리 동네가 ${res.dong}(으)로 설정되었습니다.`, 'success');
                          }}
                          className="w-full px-3 py-2.5 text-left hover:bg-slate-50 transition-colors"
                        >
                          <p className="text-xs font-bold text-slate-900 truncate">{place.placeName}</p>
                          <p className="text-[11px] text-slate-500 truncate mt-0.5">{place.addressName}</p>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>

              <p className="text-xs font-bold text-slate-500 mb-1.5 px-1">다른 지역 둘러보기</p>
              <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto">
                {SEOUL_DISTRICTS.map((district) => {
                  const isManualSelected = !isAutoLocation && district.name === selectedDistrict.name;
                  const isAutoMatched = isAutoLocation && district.name === selectedDistrict.name;
                  return (
                    <button
                      key={district.name}
                      type="button"
                      onClick={() => {
                        setSelectedDistrictByName(district.name);
                        setIsRegionModalOpen(false);
                        showToast(`${district.name} 기준으로 동네를 변경했습니다.`, 'info');
                      }}
                      className="w-full min-h-[52px] py-2.5 px-2 flex items-center justify-between text-left hover:bg-slate-50 rounded-xl transition-colors"
                    >
                      <div>
                        <div className="flex items-center gap-1.5">
                          <p className="text-sm font-semibold text-slate-900">{district.name}</p>
                          {isAutoMatched && (
                            <span className="text-[10px] font-semibold text-[#136F78] bg-[#E6F4F1] px-1.5 py-0.5 rounded">
                              자동 매칭
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">{district.weatherLabel}</p>
                      </div>
                      {(isManualSelected || isAutoMatched) && (
                        <Check className="w-5 h-5 text-[#136F78] shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 기상 및 침수 알림 시트 */}
      <AnimatePresence>
        {isAlertDrawerOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="alert-modal-title"
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-0 sm:p-4"
          >
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 24 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="w-full max-w-md max-h-[85dvh] bg-white rounded-t-3xl sm:rounded-3xl border border-[#E2E8F0] p-5 pb-8 sm:pb-5 shadow-2xl flex flex-col gap-4 overflow-hidden"
            >
              <div className="flex items-center justify-between shrink-0">
                <h3 id="alert-modal-title" className="text-base font-bold text-slate-900">
                  기상 · 재난 안전 알림
                </h3>
                <button
                  type="button"
                  onClick={() => setIsAlertDrawerOpen(false)}
                  aria-label="닫기"
                  className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-3 overflow-y-auto pr-0.5">
                {/* 실시간 침수 제보 알림 */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900">
                      <Waves className="w-3.5 h-3.5 text-red-600" />
                      실시간 침수 제보 알림
                      <span
                        className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums ${
                          liveFloodAlerts.length > 0
                            ? 'bg-red-100 text-red-700'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {liveFloodAlerts.length}건
                      </span>
                    </span>
                    {liveFloodAlerts.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsAlertDrawerOpen(false);
                          navigate('/map?mode=emergency&tab=report');
                        }}
                        className="text-[11px] font-semibold text-red-600 hover:underline"
                      >
                        지도에서 보기
                      </button>
                    )}
                  </div>

                  {liveFloodAlerts.length === 0 ? (
                    <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] px-3.5 py-3 text-xs text-slate-500">
                      현재 접수된 실시간 침수 제보가 없습니다. 침수 제보가 등록되면 이곳에 즉시 알림이 표시됩니다.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-52 overflow-y-auto">
                      {liveFloodAlerts.slice(0, 5).map((alertItem) => {
                        const isDanger = alertItem.status === 'danger';
                        const isNew = sessionNewFloodIds.includes(alertItem.id);
                        return (
                          <button
                            key={alertItem.id}
                            type="button"
                            onClick={() => {
                              const matchingNotif = notifications.find(
                                (n) => !n.isRead && n.relatedId === alertItem.id,
                              );
                              if (matchingNotif) {
                                void markNotificationRead(matchingNotif.notificationId);
                              }
                              setIsAlertDrawerOpen(false);
                              navigate(
                                `/map?mode=emergency&tab=report&focusDrainId=${encodeURIComponent(alertItem.id)}&lat=${alertItem.lat}&lng=${alertItem.lng}`,
                              );
                            }}
                            className={`w-full rounded-2xl border p-3 text-left transition-colors ${
                              isDanger
                                ? 'bg-red-50/75 border-red-200 hover:border-red-400'
                                : 'bg-amber-50/75 border-amber-200 hover:border-amber-400'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span
                                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold text-white shrink-0 ${
                                    isDanger ? 'bg-red-600' : 'bg-amber-600'
                                  }`}
                                >
                                  {isDanger ? '침수 위험' : '침수 주의'}
                                </span>
                                {isNew && (
                                  <span className="px-1.5 py-0.5 rounded-md bg-slate-900 text-white text-[9px] font-bold shrink-0">
                                    NEW
                                  </span>
                                )}
                                <span className="text-[11px] font-bold text-slate-800 truncate">
                                  {alertItem.floodDepthLabel || alertItem.reportType || '침수 제보'}
                                </span>
                              </div>
                              <span className="text-[10px] text-slate-500 shrink-0 tabular-nums">
                                {alertItem.aiReport?.verifiedAt || alertItem.updatedAt}
                              </span>
                            </div>
                            <p className="text-xs font-bold text-slate-900 truncate mt-1">
                              {alertItem.address}
                            </p>
                            {alertItem.description && (
                              <p className="text-[11px] text-slate-600 truncate mt-0.5">
                                {alertItem.description}
                              </p>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3.5">
                  <p className="text-xs font-semibold text-[#136F78]">
                    {selectedDistrict.name} · 초단기예보
                  </p>
                  <p className="text-sm font-medium text-slate-900 mt-1">
                    {selectedDistrict.weatherLabel}
                  </p>
                  <p className="text-xs text-slate-600 mt-1">
                    시간당 강수량 15mm 이상 시 재난 대응 모드 전환 알림이 자동으로 표시됩니다.
                  </p>
                </div>

                <div className="rounded-2xl bg-white border border-[#E2E8F0] p-3.5 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">호우 특보 시뮬레이션</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      강수량 36mm/h 임계치 초과 상태 미리보기
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={simulateHeavyRain}
                    onClick={() => {
                      const next = !simulateHeavyRain;
                      setSimulateHeavyRain(next);
                      showToast(
                        next
                          ? '호우 특보 상태가 활성화되었습니다.'
                          : '실시간 기상 상태로 복원되었습니다.',
                        next ? 'warning' : 'info',
                      );
                    }}
                    className={`w-12 h-7 rounded-full transition-colors p-1 shrink-0 ${
                      simulateHeavyRain ? 'bg-[#136F78]' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`block w-5 h-5 rounded-full bg-white shadow transition-transform ${
                        simulateHeavyRain ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setIsAlertDrawerOpen(false);
                    navigate('/notifications');
                  }}
                  className="w-full min-h-[44px] rounded-2xl bg-[#136F78] hover:bg-[#0F5961] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <span>전체 알림 센터 보기 ({unreadNotificationCount}건 미확인)</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <HomeChatbot />

      <KakaoPostcodeModal
        isOpen={isPostcodeOpen}
        onClose={() => setIsPostcodeOpen(false)}
        title="내 동네 우편번호 검색"
        onSelect={async (sel: KakaoPostcodeSelection) => {
          if (sel.lat === null || sel.lng === null) {
            showToast('선택한 주소의 좌표를 확인하지 못했습니다. 지도에서 직접 위치를 맞춰 주세요.', 'warning');
            return;
          }
          const res = await setCustomUserLocation(
            { lat: sel.lat, lng: sel.lng },
            {
              district: sel.district,
              dong: sel.dong,
              address: sel.address,
            },
          );
          setRegionSearchQuery('');
          setIsRegionModalOpen(false);
          showToast(`우리 동네가 ${res.dong || sel.dong || sel.address}(으)로 설정되었습니다.`, 'success');
        }}
      />
    </div>
  );
}
