import { List, MapPin, Navigation, Users, X } from 'lucide-react';
import { motion } from 'motion/react';
import { LatLng, ShelterFacility } from '../../types/suhodae';
import { formatDistance, getHaversineDistanceMeters } from '../../utils/geo';
import { getShelterMarkerSrc } from '../../utils/shelterMarker';

interface ShelterDetailSheetProps {
  shelter: ShelterFacility;
  userLocation: LatLng | null;
  onClose: () => void;
  onViewSafeRoute: (shelter: ShelterFacility) => void;
  onOpenShelterList: () => void;
}

export function ShelterDetailSheet({
  shelter,
  userLocation,
  onClose,
  onViewSafeRoute,
  onOpenShelterList,
}: ShelterDetailSheetProps) {
  const distanceMeters = userLocation
    ? getHaversineDistanceMeters(userLocation, { lat: shelter.lat, lng: shelter.lng })
    : null;
  const distanceText = distanceMeters !== null ? formatDistance(distanceMeters) : '위치 확인 중';
  const walkMinutes = distanceMeters !== null ? Math.max(1, Math.round(distanceMeters / 70)) : null;

  const isEmergencyGrade =
    (shelter.shelterGrade ?? (shelter.accessStatus === 'risk' ? '긴급' : '안전')) === '긴급';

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
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-xs mb-1.5">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md font-bold bg-slate-100 text-slate-800">
                <img
                  src={getShelterMarkerSrc(shelter.category)}
                  alt=""
                  className="w-3.5 h-4 object-contain shrink-0"
                />
                {shelter.rawCategory || shelter.category}
              </span>
              <span
                className={`px-2 py-0.5 rounded-md font-bold ${
                  isEmergencyGrade
                    ? 'bg-amber-50 text-amber-800'
                    : 'bg-emerald-50 text-emerald-700'
                }`}
              >
                {isEmergencyGrade ? '긴급 대피소' : '안전 대피소'}
              </span>
              <span className="font-bold text-slate-700 tabular-nums">
                거리 {distanceText}
                {walkMinutes !== null ? ` · 도보 약 ${walkMinutes}분` : ''}
              </span>
            </div>

            <h3 className="text-base font-bold text-slate-900 leading-snug break-keep">
              {shelter.name}
            </h3>
            <p className="text-xs text-slate-600 mt-1 flex items-start gap-1.5 leading-relaxed">
              <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5 text-slate-400" />
              <span>{shelter.address}</span>
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="대피소 상세 닫기"
            className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 대피소 상세 정보 카드 */}
        <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-4 grid grid-cols-3 gap-2 text-center">
          <div>
            <p className="text-[11px] text-slate-500">내 위치 거리</p>
            <p className="text-sm font-bold text-[#136F78] mt-0.5 tabular-nums">{distanceText}</p>
          </div>
          <div className="border-x border-slate-200/80 px-1">
            <p className="text-[11px] text-slate-500 flex items-center justify-center gap-1">
              <Users className="w-3 h-3" />
              수용 인원
            </p>
            <p className="text-sm font-bold text-slate-900 mt-0.5 tabular-nums">
              {shelter.capacityMax.toLocaleString()}명
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500">시설 면적</p>
            <p className="text-sm font-bold text-slate-900 mt-0.5 tabular-nums">
              {shelter.areaSqm ? `${shelter.areaSqm.toLocaleString()}㎡` : '-'}
            </p>
          </div>
        </div>

        {/* 액션 버튼 */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => onViewSafeRoute(shelter)}
            className="min-h-[46px] px-3 rounded-xl bg-[#136F78] hover:bg-[#0F5961] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Navigation className="w-4 h-4 shrink-0" />
            <span>안전 이동 경로</span>
          </button>

          <button
            type="button"
            onClick={onOpenShelterList}
            className="min-h-[46px] px-3 rounded-xl bg-[#1E293B] hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <List className="w-4 h-4 shrink-0" />
            <span>대피소 전체 목록</span>
          </button>
        </div>
      </div>
    </motion.div>
  );
}
