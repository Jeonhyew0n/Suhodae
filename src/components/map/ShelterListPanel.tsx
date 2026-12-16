import { MapPin, Navigation, Search, Shield, X } from 'lucide-react';
import { motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { LatLng, ShelterCategory, ShelterFacility } from '../../types/suhodae';
import { formatDistance, getHaversineDistanceMeters } from '../../utils/geo';
import { matchKoreanQuery } from '../../utils/koreanSearch';
import { getShelterMarkerSrc } from '../../utils/shelterMarker';

interface ShelterListPanelProps {
  shelters: ShelterFacility[];
  referencePoint: LatLng;
  selectedShelterId: string | null;
  onSelectShelter: (shelter: ShelterFacility) => void;
  onViewRouteToShelter: (shelter: ShelterFacility) => void;
  onClose: () => void;
}

const SHELTER_FILTERS: ShelterCategory[] = [
  '전체',
  '학교',
  '관공서',
  '경로당',
  '공공시설',
  '기타시설',
];
const GRADE_FILTERS = ['전체', '안전 대피소', '긴급 대피소'] as const;
type GradeFilter = (typeof GRADE_FILTERS)[number];

const MAX_DISPLAY_SHELTERS = 60;

export function ShelterListPanel({
  shelters,
  referencePoint,
  selectedShelterId,
  onSelectShelter,
  onViewRouteToShelter,
  onClose,
}: ShelterListPanelProps) {
  const [filter, setFilter] = useState<ShelterCategory>('전체');
  const [gradeFilter, setGradeFilter] = useState<GradeFilter>('전체');
  const [query, setQuery] = useState('');

  const sortedShelters = useMemo(() => {
    const trimmed = query.trim();
    return shelters
      .filter((s) => filter === '전체' || s.category === filter)
      .filter((s) => {
        if (gradeFilter === '전체') return true;
        const grade = s.shelterGrade ?? (s.accessStatus === 'risk' ? '긴급' : '안전');
        return gradeFilter === '긴급 대피소' ? grade === '긴급' : grade === '안전';
      })
      .filter((s) => {
        if (!trimmed) return true;
        return (
          matchKoreanQuery(s.name, trimmed) ||
          matchKoreanQuery(s.address, trimmed) ||
          matchKoreanQuery(s.district, trimmed)
        );
      })
      .map((s) => ({
        shelter: s,
        distance: getHaversineDistanceMeters(referencePoint, { lat: s.lat, lng: s.lng }),
      }))
      .sort((a, b) => a.distance - b.distance);
  }, [shelters, filter, gradeFilter, query, referencePoint]);

  const displayedShelters = useMemo(
    () => sortedShelters.slice(0, MAX_DISPLAY_SHELTERS),
    [sortedShelters],
  );

  return (
    <motion.div
      initial={{ opacity: 0, y: 28 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 28 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className="fixed bottom-16 md:bottom-auto md:top-24 md:right-4 left-0 right-0 md:left-auto z-30 md:w-[410px] max-h-[70dvh] md:max-h-[calc(100dvh-7.5rem)] bg-white rounded-t-3xl md:rounded-3xl border border-[#E2E8F0] shadow-2xl flex flex-col overflow-hidden"
    >
      <div className="pt-2.5 pb-1 flex justify-center md:hidden">
        <span className="w-10 h-1.5 rounded-full bg-slate-300" />
      </div>

      <div className="px-5 pt-2 pb-3 border-b border-slate-100 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="w-8 h-8 rounded-xl bg-[#E6F4F1] text-[#136F78] flex items-center justify-center">
            <Shield className="w-4 h-4" />
          </span>
          <div>
            <h3 className="text-base font-bold text-slate-900">
              가까운 대피소 안내 ({sortedShelters.length.toLocaleString()})
            </h3>
            <p className="text-[11px] text-slate-500">
              서울시 지정 수해 대피시설 · 현재 위치 기준 거리순
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="대피소 목록 닫기"
          className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* 필터 및 검색 */}
      <div className="px-5 py-2.5 bg-[#F8FAFC] border-b border-slate-100 space-y-2">
        <div className="flex items-center gap-2 rounded-xl bg-white border border-[#E2E8F0] px-3 min-h-[36px] focus-within:border-[#136F78]">
          <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="대피소 이름, 동/구, 도로명 검색"
            aria-label="대피소 검색"
            className="w-full bg-transparent text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="대피소 검색어 지우기"
              className="text-slate-400 hover:text-slate-600"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          {GRADE_FILTERS.map((gf) => (
            <button
              key={gf}
              type="button"
              onClick={() => setGradeFilter(gf)}
              className={`min-h-[34px] rounded-xl text-xs font-semibold whitespace-nowrap transition-colors ${
                gradeFilter === gf
                  ? 'bg-[#0284C7] text-white shadow-xs'
                  : 'bg-white text-slate-600 border border-[#E2E8F0] hover:text-slate-900'
              }`}
            >
              {gf}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {SHELTER_FILTERS.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setFilter(cat)}
              className={`px-3 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors ${
                filter === cat
                  ? 'bg-[#136F78] text-white'
                  : 'bg-white text-slate-600 border border-[#E2E8F0] hover:text-slate-900'
              }`}
            >
              {cat !== '전체' && (
                <img
                  src={getShelterMarkerSrc(cat)}
                  alt=""
                  className="w-3.5 h-4 object-contain shrink-0"
                />
              )}
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* 대피소 목록 */}
      <div className="flex-1 overflow-y-auto no-scrollbar p-4 space-y-2.5">
        {displayedShelters.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">
            조건에 맞는 대피소가 없습니다.
          </div>
        ) : (
          <>
            {displayedShelters.map(({ shelter, distance }) => {
              const isSelected = selectedShelterId === shelter.id;
              const isEmergencyGrade =
                (shelter.shelterGrade ?? (shelter.accessStatus === 'risk' ? '긴급' : '안전')) ===
                '긴급';

              return (
                <div
                  key={shelter.id}
                  className={`rounded-2xl border p-3.5 transition-colors ${
                    isSelected
                      ? 'border-[#136F78] bg-[#E6F4F1]/40'
                      : 'border-[#E2E8F0] bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectShelter(shelter)}
                      className="text-left min-w-0 flex-1"
                    >
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 mb-1">
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
                          <img
                            src={getShelterMarkerSrc(shelter.category)}
                            alt=""
                            className="w-3.5 h-4 object-contain shrink-0"
                          />
                          {shelter.rawCategory || shelter.category}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`px-1.5 py-0.5 rounded font-semibold ${
                            isEmergencyGrade
                              ? 'bg-amber-50 text-amber-800'
                              : 'bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          {isEmergencyGrade ? '긴급 대피소' : '안전 대피소'}
                        </span>
                        <span className="px-1.5 py-0.5 rounded font-semibold bg-slate-100 text-slate-700 tabular-nums">
                          수용 {shelter.capacityMax.toLocaleString()}명
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-bold text-slate-800 tabular-nums">
                          {formatDistance(distance)} · 약 {Math.max(1, Math.round(distance / 70))}분
                        </span>
                      </div>
                      <h4 className="text-sm font-bold text-slate-900 truncate">{shelter.name}</h4>
                      <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1 truncate">
                        <MapPin className="w-3 h-3 shrink-0" />
                        <span className="truncate">{shelter.address}</span>
                      </p>
                      <p className="text-[11px] text-slate-600 mt-1.5">{shelter.elevationNote}</p>
                    </button>

                    <button
                      type="button"
                      onClick={() => onViewRouteToShelter(shelter)}
                      className="min-h-[38px] px-3 rounded-xl bg-[#136F78] hover:bg-[#0F5961] text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
                    >
                      <Navigation className="w-3.5 h-3.5" />
                      경로 보기
                    </button>
                  </div>
                </div>
              );
            })}
            {sortedShelters.length > MAX_DISPLAY_SHELTERS && (
              <p className="text-center text-[11px] text-slate-400 pt-1 pb-2">
                가까운 {MAX_DISPLAY_SHELTERS}개소를 표시 중입니다. 검색어로 원하는 대피소를 찾을 수 있습니다.
              </p>
            )}
          </>
        )}
      </div>
    </motion.div>
  );
}

