import { AlertTriangle, Navigation, Shield, X } from 'lucide-react';
import { motion } from 'motion/react';
import { FloodRiskZone, LatLng } from '../../types/suhodae';
import { pickFloodPhoto } from '../../utils/floodImages';
import { formatDistance, getHaversineDistanceMeters } from '../../utils/geo';

interface FloodZoneDetailSheetProps {
  zone: FloodRiskZone;
  userLocation: LatLng | null;
  onClose: () => void;
  onViewSafeRoute: (zone: FloodRiskZone) => void;
  onViewNearbyShelters: (zone: FloodRiskZone) => void;
}

export function FloodZoneDetailSheet({
  zone,
  userLocation,
  onClose,
  onViewSafeRoute,
  onViewNearbyShelters,
}: FloodZoneDetailSheetProps) {
  const isDanger = zone.level === 'danger';
  const distanceText = userLocation
    ? formatDistance(getHaversineDistanceMeters(userLocation, zone.center))
    : '-';

  return (
    <motion.div
      initial={{ opacity: 0, y: 28 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 28 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className="fixed bottom-16 md:bottom-auto md:top-24 md:right-4 left-0 right-0 md:left-auto z-30 md:w-[400px] bg-white rounded-t-3xl md:rounded-3xl border border-[#E2E8F0] shadow-2xl overflow-hidden"
    >
      <div className="pt-2.5 pb-1 flex justify-center md:hidden">
        <span className="w-10 h-1.5 rounded-full bg-slate-300" />
      </div>

      <div className="p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-1.5 text-xs mb-1.5">
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md font-bold ${
                  isDanger ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                {zone.levelLabel}
              </span>
              {(zone.dataSource === 'test-seed' || !zone.dataSource) && (
                <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-semibold">
                  테스트 데이터
                </span>
              )}
              <span className="text-slate-500 tabular-nums">거리 {distanceText}</span>
            </div>
            <h3 className="text-base font-bold text-slate-900 leading-snug">{zone.name}</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {zone.district} · 시민 침수 제보 {zone.reportCount}건
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="상세 닫기"
            className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 침수 구역 현장 참고 사진 */}
        <div className="relative rounded-2xl overflow-hidden border border-[#E2E8F0] bg-slate-100 aspect-[16/9]">
          <img
            src={pickFloodPhoto(`${zone.name} ${zone.district} ${zone.summary}`)}
            alt={`${zone.name} 침수 위험 구역 참고 사진`}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/75 via-slate-950/25 to-transparent px-3 py-2 text-white flex items-center justify-between text-[11px]">
            <span className="font-semibold">침수 위험 구역 참고 사진</span>
            <span className="opacity-90">{zone.expectedDepth}</span>
          </div>
        </div>

        {/* 침수 위험 현황 요약 */}
        <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-700">예상 침수 수준</span>
            <span className="font-bold text-red-600">{zone.expectedDepth}</span>
          </div>
          <p className="text-xs text-slate-700 leading-relaxed">{zone.summary}</p>
          <div className="pt-2 border-t border-slate-200/80 text-xs text-slate-800 font-medium">
            {zone.trafficNotice}
          </div>
        </div>

        {/* 2개 핵심 액션 버튼 */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => onViewSafeRoute(zone)}
            className="min-h-[46px] px-3 rounded-xl bg-[#136F78] hover:bg-[#0F5961] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Navigation className="w-4 h-4 shrink-0" />
            <span>안전한 이동 경로 보기</span>
          </button>

          <button
            type="button"
            onClick={() => onViewNearbyShelters(zone)}
            className="min-h-[46px] px-3 rounded-xl bg-[#1E293B] hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Shield className="w-4 h-4 shrink-0" />
            <span>가까운 대피소 보기</span>
          </button>
        </div>
      </div>
    </motion.div>
  );
}
