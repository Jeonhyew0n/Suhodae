import { ArrowUpDown, CheckCircle2, Navigation, Play, Square, X } from 'lucide-react';
import { motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { LatLng, SafeRoutePlan, ShelterFacility } from '../../types/suhodae';
import { formatDistance, getHaversineDistanceMeters } from '../../utils/geo';

interface SafeRoutePanelProps {
  originLabel: string;
  destinationLabel: string;
  routePlan: SafeRoutePlan;
  shelters: ShelterFacility[];
  userLocation: LatLng | null;
  isNavigating: boolean;
  onChangeRoute: (origin: string, destination: string, targetCoords?: LatLng) => void;
  onStartNavigation: () => void;
  onStopNavigation: () => void;
  onClose: () => void;
}

export function SafeRoutePanel({
  originLabel,
  destinationLabel,
  routePlan,
  shelters,
  userLocation,
  isNavigating,
  onChangeRoute,
  onStartNavigation,
  onStopNavigation,
  onClose,
}: SafeRoutePanelProps) {
  const [originInput, setOriginInput] = useState(originLabel);
  const [destInput, setDestInput] = useState(destinationLabel);

  const quickShelters = useMemo(() => {
    if (!userLocation) return shelters.slice(0, 3);
    return [...shelters]
      .sort(
        (a, b) =>
          getHaversineDistanceMeters(userLocation, { lat: a.lat, lng: a.lng }) -
          getHaversineDistanceMeters(userLocation, { lat: b.lat, lng: b.lng }),
      )
      .slice(0, 3);
  }, [shelters, userLocation]);

  const handleRecalculate = (e: React.FormEvent) => {
    e.preventDefault();
    const matchedShelter = shelters.find((s) =>
      s.name.toLowerCase().includes(destInput.trim().toLowerCase()),
    );
    onChangeRoute(
      originInput.trim() || '현재 내 위치',
      destInput.trim() || quickShelters[0]?.name || '가까운 대피소',
      matchedShelter ? { lat: matchedShelter.lat, lng: matchedShelter.lng } : undefined,
    );
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 28 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 28 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className="fixed bottom-16 md:bottom-auto md:top-24 md:right-4 left-0 right-0 md:left-auto z-30 md:w-[410px] max-h-[72dvh] md:max-h-[calc(100dvh-7.5rem)] bg-white rounded-t-3xl md:rounded-3xl border border-[#E2E8F0] shadow-2xl flex flex-col overflow-hidden"
    >
      <div className="pt-2.5 pb-1 flex justify-center md:hidden">
        <span className="w-10 h-1.5 rounded-full bg-slate-300" />
      </div>

      <div className="px-5 pt-2 pb-3 border-b border-slate-100 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="w-8 h-8 rounded-xl bg-[#E6F4F1] text-[#136F78] flex items-center justify-center">
            <Navigation className="w-4 h-4" />
          </span>
          <div>
            <h3 className="text-base font-bold text-slate-900">안전한 이동 경로</h3>
            <p className="text-[11px] text-slate-500">침수 위험 구역을 우회하는 고지대 보행 경로</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="경로 뷰 닫기"
          className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto no-scrollbar p-5 space-y-4">
        {/* 출발지 / 도착지 입력 */}
        <form onSubmit={handleRecalculate} className="space-y-2">
          <div className="flex items-center gap-2">
            <div className="flex-1 space-y-1.5">
              <input
                type="text"
                value={originInput}
                onChange={(e) => setOriginInput(e.target.value)}
                aria-label="출발지"
                placeholder="출발지 입력"
                className="w-full min-h-[40px] rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] px-3 text-xs font-medium text-slate-900 focus:outline-none focus:border-[#136F78]"
              />
              <input
                type="text"
                value={destInput}
                onChange={(e) => setDestInput(e.target.value)}
                aria-label="도착지"
                placeholder="도착지 (대피소 또는 안전지대)"
                className="w-full min-h-[40px] rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] px-3 text-xs font-medium text-slate-900 focus:outline-none focus:border-[#136F78]"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setOriginInput(destInput);
                setDestInput(originInput);
              }}
              aria-label="출발지와 도착지 바꾸기"
              className="w-10 h-10 rounded-xl border border-[#E2E8F0] hover:bg-slate-50 flex items-center justify-center text-slate-600 shrink-0"
            >
              <ArrowUpDown className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {quickShelters.map((sh) => (
              <button
                key={sh.id}
                type="button"
                onClick={() => {
                  setDestInput(sh.name);
                  onChangeRoute(originInput || '현재 내 위치', sh.name, {
                    lat: sh.lat,
                    lng: sh.lng,
                  });
                }}
                className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-[#E6F4F1] text-[11px] font-medium text-slate-700 hover:text-[#136F78] whitespace-nowrap shrink-0 transition-colors"
              >
                {sh.name}
              </button>
            ))}
            <button
              type="submit"
              className="ml-auto px-3 py-1.5 rounded-lg bg-slate-900 text-white text-[11px] font-semibold whitespace-nowrap shrink-0"
            >
              경로 재탐색
            </button>
          </div>
        </form>

        {/* 경로 요약 */}
        <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3.5 flex items-center justify-between">
          <div>
            <p className="text-xs text-slate-500">예상 도보 시간 · 거리</p>
            <p className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
              약 {routePlan.estimatedMinutes}분 · {formatDistance(routePlan.totalDistanceMeters)}
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-xs font-bold inline-flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5" />
            {routePlan.safetySummary}
          </span>
        </div>

        {/* 안전 / 주의 / 위험 구간별 안내 */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs text-slate-600">
            <span className="font-semibold text-slate-800">구간별 안전도 안내</span>
            <div className="flex items-center gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                안전
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-amber-500" />
                주의
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-red-500" />
                우회/위험
              </span>
            </div>
          </div>

          <div className="space-y-2">
            {routePlan.segments.map((seg, idx) => {
              const badge =
                seg.safety === 'safe'
                  ? { label: '안전 구간', cls: 'bg-emerald-50 text-emerald-700' }
                  : seg.safety === 'caution'
                    ? { label: '주의 구간', cls: 'bg-amber-50 text-amber-800' }
                    : { label: '위험 우회', cls: 'bg-red-50 text-red-700' };

              return (
                <div
                  key={seg.id}
                  className="rounded-xl border border-[#E2E8F0] bg-white p-3 flex items-start justify-between gap-2.5"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-[11px]">
                      <span className="font-bold text-slate-400 tabular-nums">0{idx + 1}</span>
                      <span className={`px-1.5 py-0.5 rounded font-semibold ${badge.cls}`}>
                        {badge.label}
                      </span>
                      <span className="text-slate-500 tabular-nums">
                        {formatDistance(seg.distanceMeters)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-800 font-medium">{seg.instruction}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* 하단 고정 액션 버튼 */}
      <div className="p-4 border-t border-slate-100 bg-white">
        {!isNavigating ? (
          <button
            type="button"
            onClick={onStartNavigation}
            className="w-full min-h-[46px] rounded-xl bg-[#136F78] hover:bg-[#0F5961] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            <Play className="w-4 h-4" fill="currentColor" />
            경로 안내 시작하기
          </button>
        ) : (
          <button
            type="button"
            onClick={onStopNavigation}
            className="w-full min-h-[46px] rounded-xl bg-[#1E293B] hover:bg-slate-800 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            <Square className="w-4 h-4" fill="currentColor" />
            실시간 안내 종료하기
          </button>
        )}
      </div>
    </motion.div>
  );
}
