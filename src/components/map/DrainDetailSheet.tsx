import {
  AlertCircle,
  Bookmark,
  Calendar,
  Compass,
  Droplets,
  ExternalLink,
  Eye,
  Flag,
  MapPin,
  Pencil,
  ShieldAlert,
  Star,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppState } from '../../context/AppStateContext';
import { normalizeCleanupParticipants } from '../../services/firestoreService';
import { DrainFacility, IncorrectInfoReport, LatLng } from '../../types/suhodae';
import { isDefaultDrainPhoto } from '../../utils/drainImages';
import { pickFloodPhoto } from '../../utils/floodImages';
import { formatDistance, getHaversineDistanceMeters } from '../../utils/geo';

interface DrainDetailSheetProps {
  drain: DrainFacility;
  userLocation: LatLng | null;
  isFloodContext?: boolean;
  onClose: () => void;
  onCleanupCreated?: (eventId: string) => void;
  onOpenCleanupEvent?: (eventId: string) => void;
}

const REVIEW_CHECK_OPTIONS = [
  '배수 양호',
  '낙엽/쓰레기 막힘',
  '물 고임 있음',
  '악취/역류',
  '그레이팅 파손',
];

const FLOOD_REVIEW_CHECK_OPTIONS = [
  '물 빠짐 완료',
  '도로 물고임 지속',
  '차량 통행 불가',
  '보행 위험·우회 필요',
  '배수구 역류',
];

const INCORRECT_TYPES: IncorrectInfoReport['reportType'][] = [
  '위치 오류',
  '이미 청소됨',
  '시설물 철거',
  '기타',
];

function getIncorrectTypeLabel(type: IncorrectInfoReport['reportType'], isFlood: boolean): string {
  if (!isFlood) return type;
  if (type === '이미 청소됨') return '침수 해소됨';
  if (type === '시설물 철거') return '오보·현장 없음';
  return type;
}

export function DrainDetailSheet({
  drain,
  userLocation,
  isFloodContext = false,
  onClose,
  onCleanupCreated,
  onOpenCleanupEvent,
}: DrainDetailSheetProps) {
  const navigate = useNavigate();
  const {
    authUser,
    isVerifiedUser,
    favoriteIds,
    toggleFavorite,
    reviews,
    addReview,
    updateReview,
    deleteReview,
    incorrectReports,
    addIncorrectReport,
    updateIncorrectReport,
    deleteIncorrectReport,
    removeDrainReport,
    cleanupEvents,
    createCleanupEvent,
    showToast,
  } = useAppState();

  const isMyFirestoreReport = drain.dataSource === 'firestore' && drain.userId === authUser?.uid;
  const isFloodReport = Boolean(
    isFloodContext ||
      drain.reportType?.includes('침수') ||
      drain.name?.includes('침수 제보'),
  );
  const hasCustomNonDrainPhoto = Boolean(
    drain.reportPhotoUrl || (drain.photoUrl && !isDefaultDrainPhoto(drain.photoUrl)),
  );
  const effectivePhotoUrl = isFloodReport
    ? hasCustomNonDrainPhoto
      ? drain.reportPhotoUrl || drain.photoUrl
      : pickFloodPhoto(`${drain.name} ${drain.address} ${drain.reportType ?? ''}`)
    : drain.photoUrl;

  const [activeSubTab, setActiveSubTab] = useState<
    'overview' | 'recruit' | 'roadview' | 'reviews' | 'report'
  >('overview');
  const [roadviewPan, setRoadviewPan] = useState(drain.roadviewHeading);
  const roadviewRef = useRef<HTMLDivElement>(null);
  const [kakaoRoadviewReady, setKakaoRoadviewReady] = useState(false);
  const [expandedPhoto, setExpandedPhoto] = useState<'report' | 'result' | null>(null);

  // Review Form State
  const [editingReviewId, setEditingReviewId] = useState<string | null>(null);
  const [rating, setRating] = useState(5);
  const [reviewContent, setReviewContent] = useState('');
  const [selectedChecks, setSelectedChecks] = useState<string[]>(
    isFloodReport ? ['도로 물고임 지속'] : ['배수 양호'],
  );

  // Incorrect Report Form State
  const [editingReportId, setEditingReportId] = useState<string | null>(null);
  const [reportType, setReportType] = useState<IncorrectInfoReport['reportType']>('이미 청소됨');
  const [reportReason, setReportReason] = useState('');

  // Quick Cleanup Team Recruitment State
  const defaultRiskLevel: '위험' | '주의' | '안전' =
    drain.status === 'danger' ? '위험' : drain.status === 'caution' ? '주의' : '안전';
  const [recruitTitle, setRecruitTitle] = useState(
    isFloodReport ? `${drain.name} 대응팀 모집` : `${drain.name} 청소팀 모집`,
  );
  const [recruitDate, setRecruitDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [recruitTime, setRecruitTime] = useState('14:00');
  const [recruitCapacity, setRecruitCapacity] = useState(4);
  const [recruitRiskLevel, setRecruitRiskLevel] = useState<'위험' | '주의' | '안전'>(defaultRiskLevel);
  const [recruitDesc, setRecruitDesc] = useState(
    drain.aiReport?.recommendation ||
      drain.description ||
      (isFloodReport
        ? `${drain.address} 일대 침수 현장 배수 확보 및 안전 정비를 함께할 수호대원을 모집합니다.`
        : `${drain.address} 주변 빗물받이 낙엽 및 쓰레기를 함께 청소할 수호대원을 모집합니다.`),
  );
  const [isSubmittingCleanup, setIsSubmittingCleanup] = useState(false);

  const nearbyActiveCleanup = useMemo(() => {
    return cleanupEvents.find((evt) => {
      if (evt.status === 'completed') return false;
      if (evt.address === drain.address) return true;
      return (
        getHaversineDistanceMeters(
          { lat: drain.lat, lng: drain.lng },
          { lat: evt.lat, lng: evt.lng },
        ) <= 35
      );
    });
  }, [cleanupEvents, drain.address, drain.lat, drain.lng]);

  const isBookmarked = favoriteIds.includes(drain.id);
  const distanceText = userLocation
    ? formatDistance(getHaversineDistanceMeters(userLocation, { lat: drain.lat, lng: drain.lng }))
    : '거리 확인 중';
  const facilityReviews = reviews.filter((r) => r.facilityId === drain.id);
  const facilityIncorrectReports = incorrectReports.filter((r) => r.facilityId === drain.id);

  // Try Kakao RoadviewClient within 120m radius if SDK is active
  useEffect(() => {
    if (activeSubTab !== 'roadview') return;
    const maps = window.kakao?.maps;
    const container = roadviewRef.current;
    if (!maps?.RoadviewClient || !maps?.Roadview || !container) {
      setKakaoRoadviewReady(false);
      return;
    }

    try {
      const client = new maps.RoadviewClient();
      const pos = new maps.LatLng(drain.lat, drain.lng);
      client.getNearestPanoId(pos, 120, (panoId) => {
        if (!panoId) {
          setKakaoRoadviewReady(false);
          return;
        }
        setKakaoRoadviewReady(true);
        const rv = new maps.Roadview(container);
        rv.setPanoId(panoId, pos);
        rv.setViewpoint({ pan: roadviewPan, tilt: -8, zoom: 0 });
      });
    } catch {
      setKakaoRoadviewReady(false);
    }
  }, [activeSubTab, drain.lat, drain.lng, roadviewPan]);

  const statusMeta =
    drain.status === 'normal'
      ? { label: '정상', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' }
      : drain.status === 'caution'
        ? { label: '주의', cls: 'bg-amber-50 text-amber-800 border-amber-200' }
        : drain.status === 'danger'
          ? { label: '위험', cls: 'bg-red-50 text-red-700 border-red-200' }
          : { label: '점검중', cls: 'bg-slate-100 text-slate-700 border-slate-300' };

  const handleToggleCheck = (item: string) => {
    setSelectedChecks((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item],
    );
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = reviewContent.trim();
    if (!trimmed) return;
    try {
      if (editingReviewId) {
        await updateReview(editingReviewId, rating, trimmed, selectedChecks);
        setEditingReviewId(null);
      } else {
        await addReview(drain.id, rating, trimmed, selectedChecks);
      }
      setReviewContent('');
      setRating(5);
      setSelectedChecks(isFloodReport ? ['도로 물고임 지속'] : ['배수 양호']);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : '리뷰 저장에 실패했습니다.', 'warning');
    }
  };

  const handleIncorrectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = reportReason.trim();
    if (!trimmed) return;
    try {
      if (editingReportId) {
        await updateIncorrectReport(editingReportId, reportType, trimmed);
        setEditingReportId(null);
      } else {
        await addIncorrectReport(drain.id, reportType, trimmed);
      }
      setReportReason('');
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : '정보 신고 저장에 실패했습니다.', 'warning');
    }
  };

  const handleCleanupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authUser || !isVerifiedUser) {
      showToast(
        isFloodReport
          ? '로그인 및 이메일 인증 후 침수 대응팀을 모집할 수 있습니다.'
          : '로그인 및 이메일 인증 후 청소팀을 모집할 수 있습니다.',
        'warning',
      );
      return;
    }
    if (recruitTitle.trim().length < 2) {
      showToast('모집 제목을 2자 이상 입력해 주세요.', 'warning');
      return;
    }
    setIsSubmittingCleanup(true);
    try {
      const safeImage =
        effectivePhotoUrl && effectivePhotoUrl.length <= 350000 ? effectivePhotoUrl : undefined;
      const { eventId } = await createCleanupEvent({
        title: recruitTitle.trim(),
        district: drain.district || '서울특별시',
        address: drain.address,
        lat: drain.lat,
        lng: drain.lng,
        date: recruitDate || new Date().toISOString().slice(0, 10),
        time: recruitTime || '14:00',
        capacity: recruitCapacity,
        description:
          recruitDesc.trim() ||
          (isFloodReport
            ? `${drain.address} 침수 현장 배수 확보 및 안전 정비를 함께할 시민을 모집합니다.`
            : `${drain.address} 주변 빗물받이 이물질을 함께 청소할 시민을 모집합니다.`),
        imageURL: safeImage,
        riskLevel: recruitRiskLevel,
      });
      setActiveSubTab('overview');
      if (onCleanupCreated) {
        onCleanupCreated(eventId);
      } else {
        navigate(`/cleanup/${eventId}`);
      }
    } catch (err: unknown) {
      showToast(
        err instanceof Error
          ? err.message
          : isFloodReport
            ? '침수 대응팀 모집 등록에 실패했습니다.'
            : '청소팀 모집 등록에 실패했습니다.',
        'warning',
      );
    } finally {
      setIsSubmittingCleanup(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 28 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 28 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className="fixed bottom-16 md:bottom-auto md:top-24 md:right-4 left-0 right-0 md:left-auto z-30 md:w-[410px] max-h-[72dvh] md:max-h-[calc(100dvh-7.5rem)] bg-white rounded-t-3xl md:rounded-3xl border border-[#E2E8F0] shadow-2xl flex flex-col overflow-hidden"
    >
      {/* Drag Handle on mobile */}
      <div className="pt-2.5 pb-1 flex justify-center md:hidden">
        <span className="w-10 h-1.5 rounded-full bg-slate-300" />
      </div>

      {/* Header */}
      <div className="px-5 pt-2 pb-3 border-b border-slate-100 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 mb-1">
            <span className={`px-2 py-0.5 rounded-md border font-semibold ${statusMeta.cls}`}>
              {statusMeta.label}
            </span>
            <span
              className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                drain.dataSource === 'firestore'
                  ? 'bg-[#E6F4F1] text-[#0F5961]'
                  : drain.dataSource === 'official'
                    ? 'bg-sky-50 text-sky-800 border border-sky-200'
                    : 'bg-amber-50 text-amber-800 border border-amber-200'
              }`}
            >
              {drain.dataSource === 'firestore'
                ? '실시간 시민 제보'
                : drain.dataSource === 'official'
                  ? '성동구 민원 데이터'
                  : '테스트 데이터'}
            </span>
            <span>관리번호 {drain.manageNo}</span>
            <span aria-hidden="true">·</span>
            <span className="font-semibold text-[#136F78] tabular-nums">{distanceText}</span>
          </div>
          <h3 className="text-base font-bold text-slate-900 leading-snug">{drain.name}</h3>
          <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1">
            <MapPin className="w-3.5 h-3.5 shrink-0 text-slate-400" />
            <span className="truncate">{drain.address}</span>
          </p>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={async () => {
              try {
                await toggleFavorite(drain.id);
              } catch (err: unknown) {
                showToast(
                  err instanceof Error ? err.message : '북마크 처리에 실패했습니다.',
                  'warning',
                );
              }
            }}
            aria-label={isBookmarked ? '북마크 해제' : '북마크 추가'}
            className={`min-w-[40px] min-h-[40px] rounded-xl border flex items-center justify-center transition-colors ${
              isBookmarked
                ? 'bg-[#E6F4F1] border-[#136F78]/30 text-[#136F78]'
                : 'bg-white border-slate-200 text-slate-500 hover:text-slate-800'
            }`}
          >
            <Bookmark className="w-4.5 h-4.5" fill={isBookmarked ? 'currentColor' : 'none'} />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="상세 패널 닫기"
            className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="px-4 py-2 bg-[#F8FAFC] border-b border-slate-100 grid grid-cols-5 gap-1">
        {(
          [
            { id: 'overview', label: '현장·AI' },
            { id: 'recruit', label: '팀 모집' },
            { id: 'roadview', label: '로드뷰' },
            { id: 'reviews', label: `리뷰(${facilityReviews.length})` },
            { id: 'report', label: '정보신고' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveSubTab(tab.id)}
            className={`min-h-[36px] px-1 rounded-xl text-[11px] font-semibold transition-colors whitespace-nowrap ${
              activeSubTab === tab.id
                ? tab.id === 'recruit'
                  ? 'bg-[#0284C7] text-white shadow-xs'
                  : 'bg-white text-[#136F78] shadow-xs border border-[#E2E8F0]'
                : tab.id === 'recruit'
                  ? 'text-[#0284C7] bg-sky-50/70 hover:bg-sky-100/70'
                  : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto no-scrollbar p-5 space-y-4">
        {activeSubTab === 'recruit' && (
          <form onSubmit={handleCleanupSubmit} className="space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-7 h-7 rounded-lg bg-[#0284C7] text-white flex items-center justify-center shrink-0">
                  <Users className="w-4 h-4" />
                </span>
                <div>
                  <h4 className="text-sm font-bold text-slate-900">
                    {isFloodReport ? '침수 대응·배수 지원팀 모집' : '이 빗물받이 청소팀 바로 모집'}
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    등록 즉시 지도와 커뮤니티에 반영됩니다
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveSubTab('overview')}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                상세로
              </button>
            </div>

            {(!authUser || !isVerifiedUser) && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 flex items-center justify-between gap-2 text-[11px] font-medium text-amber-800">
                <span>로그인 및 이메일 인증 후 모집을 등록할 수 있습니다.</span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    navigate('/login');
                  }}
                  className="px-2 py-1 rounded-lg bg-amber-600 text-white font-bold shrink-0 hover:bg-amber-700"
                >
                  로그인
                </button>
              </div>
            )}

            <div className="rounded-2xl bg-[#E6F4F1] border border-[#CBE4DE] px-3.5 py-2.5 flex items-center gap-2.5">
              <MapPin className="w-4 h-4 text-[#136F78] shrink-0" />
              <div className="min-w-0">
                <p className="text-[11px] font-bold text-[#0F5961]">
                  {isFloodReport ? '선택한 침수 제보 위치 자동 연동' : '선택한 빗물받이 위치 자동 연동'}
                </p>
                <p className="text-xs text-slate-700 truncate">{drain.address}</p>
              </div>
            </div>

            <div>
              <label
                htmlFor="drain-recruit-title"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                모집 제목
              </label>
              <input
                id="drain-recruit-title"
                type="text"
                required
                maxLength={120}
                value={recruitTitle}
                onChange={(e) => setRecruitTitle(e.target.value)}
                placeholder={
                  isFloodReport
                    ? '예: 강남역 일대 침수 대응·배수 지원팀 모집'
                    : '예: 역삼동 빗물받이 청소팀 모집'
                }
                className="w-full min-h-[40px] rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] px-3 text-xs text-slate-900 focus:outline-none focus:border-[#136F78]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor="drain-recruit-date"
                  className="block text-[11px] font-semibold text-slate-700 mb-1"
                >
                  모집 날짜
                </label>
                <input
                  id="drain-recruit-date"
                  type="date"
                  required
                  value={recruitDate}
                  onChange={(e) => setRecruitDate(e.target.value)}
                  className="w-full min-h-[38px] rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] px-2.5 text-xs focus:outline-none focus:border-[#136F78]"
                />
              </div>
              <div>
                <label
                  htmlFor="drain-recruit-time"
                  className="block text-[11px] font-semibold text-slate-700 mb-1"
                >
                  집결 시간
                </label>
                <input
                  id="drain-recruit-time"
                  type="time"
                  required
                  value={recruitTime}
                  onChange={(e) => setRecruitTime(e.target.value)}
                  className="w-full min-h-[38px] rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] px-2.5 text-xs focus:outline-none focus:border-[#136F78]"
                />
              </div>
            </div>

            <div>
              <span className="block text-[11px] font-semibold text-slate-700 mb-1">
                현장 위험도
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {(['위험', '주의', '안전'] as const).map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setRecruitRiskLevel(lvl)}
                    className={`min-h-[34px] rounded-xl text-xs font-semibold border transition-colors ${
                      recruitRiskLevel === lvl
                        ? lvl === '위험'
                          ? 'bg-red-600 text-white border-red-600'
                          : lvl === '주의'
                            ? 'bg-amber-500 text-white border-amber-500'
                            : 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-white text-slate-600 border-[#E2E8F0]'
                    }`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="block text-[11px] font-semibold text-slate-700 mb-1">
                모집 인원
              </span>
              <div className="flex flex-wrap gap-1.5">
                {[2, 3, 4, 5, 6, 8, 10].map((cap) => (
                  <button
                    key={cap}
                    type="button"
                    onClick={() => setRecruitCapacity(cap)}
                    className={`min-h-[32px] px-2.5 rounded-xl text-xs font-semibold border transition-colors ${
                      recruitCapacity === cap
                        ? 'bg-[#136F78] text-white border-[#136F78]'
                        : 'bg-white text-slate-700 border-[#E2E8F0]'
                    }`}
                  >
                    {cap}명
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="drain-recruit-desc"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                모집 안내
              </label>
              <textarea
                id="drain-recruit-desc"
                rows={3}
                maxLength={600}
                value={recruitDesc}
                onChange={(e) => setRecruitDesc(e.target.value)}
                placeholder="집결 장소, 준비물, 현장 상태 등을 안내해 주세요."
                className="w-full rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] p-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#136F78]"
              />
            </div>

            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setActiveSubTab('overview')}
                className="min-h-[42px] px-4 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                취소
              </button>
              <button
                type="submit"
                disabled={isSubmittingCleanup}
                className="flex-1 min-h-[42px] rounded-xl bg-[#0284C7] hover:bg-[#0369A1] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                <Users className="w-4 h-4" />
                {isSubmittingCleanup
                  ? '모집 등록 중...'
                  : isFloodReport
                    ? '침수 대응팀 모집 시작하기'
                    : '청소팀 모집 시작하기'}
              </button>
            </div>
          </form>
        )}

        {activeSubTab === 'overview' && (
          <>
            <div className="rounded-2xl bg-gradient-to-r from-[#E6F4F1] to-sky-50 border border-[#CBE4DE] px-3.5 py-2.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#0F5961]">
                  {isFloodReport ? '이 지점 침수 대응팀 바로 모집하기' : '이 지점 청소팀 바로 모집하기'}
                </p>
                <p className="text-[11px] text-slate-600 truncate mt-0.5">
                  현재 위치와 현장 정보가 자동으로 연동됩니다
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveSubTab('recruit')}
                className="px-3 py-2 rounded-xl bg-[#0284C7] hover:bg-[#0369A1] text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 shadow-xs transition-colors"
              >
                <Users className="w-3.5 h-3.5" />
                <span>바로 모집</span>
              </button>
            </div>
                {nearbyActiveCleanup && (
                  <div className="rounded-2xl bg-sky-50 border border-sky-200 px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[11px] font-bold text-sky-800 inline-flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 shrink-0" />
                        {isFloodReport ? '이 주변 활동 중인 대응팀' : '이 주변 모집 중인 청소팀'} (
                        {
                          normalizeCleanupParticipants({
                            userId: nearbyActiveCleanup.userId,
                            authorName: nearbyActiveCleanup.authorName,
                            participantIds: nearbyActiveCleanup.participantIds,
                            participantNames: nearbyActiveCleanup.participantNames,
                          }).participantIds.length
                        }
                        /{nearbyActiveCleanup.capacity}명)
                      </p>
                      <p className="text-xs font-semibold text-slate-900 truncate mt-0.5">
                        {nearbyActiveCleanup.title}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (onOpenCleanupEvent) {
                          onOpenCleanupEvent(nearbyActiveCleanup.eventId);
                        } else {
                          navigate(`/cleanup/${nearbyActiveCleanup.eventId}`);
                        }
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-white border border-sky-200 text-[11px] font-bold text-sky-700 hover:bg-sky-100 shrink-0 inline-flex items-center gap-1"
                    >
                      <span>보기</span>
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  </div>
                )}
            {/* 현장 사진 */}
            {drain.reportPhotoUrl && drain.resultPhotoUrl ? (
              <div className="space-y-2.5">
                {expandedPhoto && (
                  <div className="relative rounded-2xl overflow-hidden border border-[#E2E8F0] bg-slate-900">
                    <img
                      src={expandedPhoto === 'report' ? drain.reportPhotoUrl : drain.resultPhotoUrl}
                      alt={
                        expandedPhoto === 'report'
                          ? `${drain.name} 신고 사진 확대`
                          : `${drain.name} 처리 결과 사진 확대`
                      }
                      referrerPolicy="no-referrer"
                      className="w-full max-h-[320px] object-contain mx-auto"
                    />
                    <div className="absolute inset-x-0 top-0 p-2.5 flex items-center justify-between bg-gradient-to-b from-slate-950/65 to-transparent text-white text-xs">
                      <span className="font-semibold">
                        {expandedPhoto === 'report' ? '신고 사진 (접수 현장)' : '처리 결과 사진 (정비 완료)'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setExpandedPhoto(null)}
                        aria-label="확대 사진 닫기"
                        className="w-7 h-7 rounded-lg bg-slate-900/75 hover:bg-slate-900 flex items-center justify-center"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedPhoto((prev) => (prev === 'report' ? null : 'report'))
                    }
                    className={`group relative w-full rounded-2xl overflow-hidden border bg-slate-100 aspect-[16/10] text-left transition-all ${
                      expandedPhoto === 'report'
                        ? 'border-[#136F78] ring-2 ring-[#136F78]/30'
                        : 'border-[#E2E8F0] hover:border-[#136F78]/60'
                    }`}
                  >
                    <img
                      src={drain.reportPhotoUrl}
                      alt={`${drain.name} 신고 사진`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/75 via-slate-950/25 to-transparent p-3 text-white flex items-center justify-between text-xs">
                      <span className="font-semibold">신고 사진</span>
                      <span className="tabular-nums opacity-90">{drain.updatedAt}</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setExpandedPhoto((prev) => (prev === 'result' ? null : 'result'))
                    }
                    className={`group relative w-full rounded-2xl overflow-hidden border bg-slate-100 aspect-[16/10] text-left transition-all ${
                      expandedPhoto === 'result'
                        ? 'border-[#136F78] ring-2 ring-[#136F78]/30'
                        : 'border-[#E2E8F0] hover:border-[#136F78]/60'
                    }`}
                  >
                    <img
                      src={drain.resultPhotoUrl}
                      alt={`${drain.name} 처리 결과 사진`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/75 via-slate-950/25 to-transparent p-3 text-white flex items-center justify-between text-xs">
                      <span className="font-semibold">처리 결과 사진</span>
                      <span className="opacity-90">{drain.complaintStatus || '처리완료'}</span>
                    </div>
                  </button>
                </div>

                <div className="flex items-center justify-between text-[11px] text-slate-500 px-0.5">
                  <span>사진을 누르면 크게 볼 수 있습니다</span>
                  <span className="tabular-nums">{drain.updatedAt}</span>
                </div>
              </div>
            ) : effectivePhotoUrl ? (
              <div className="relative rounded-2xl overflow-hidden border border-[#E2E8F0] bg-slate-100 aspect-[16/10]">
                <img
                  src={effectivePhotoUrl}
                  alt={isFloodReport ? `${drain.name} 침수 현장 사진` : `${drain.name} 현장 사진`}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/75 via-slate-950/25 to-transparent p-3 text-white flex items-center justify-between text-xs">
                  <span>
                    {isFloodReport
                      ? hasCustomNonDrainPhoto
                        ? '침수 현장 제보 사진'
                        : drain.dataSource === 'test-seed'
                          ? '침수 현장 참고 사진 (테스트 데이터)'
                          : '침수 현장 참고 사진'
                      : drain.dataSource === 'official'
                        ? '상태별 안내 이미지'
                        : '최근 현장 촬영'}
                  </span>
                  <span className="tabular-nums">{drain.updatedAt}</span>
                </div>
              </div>
            ) : null}

            {drain.dataSource === 'official' ? (
              <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-7 h-7 rounded-lg bg-[#136F78] text-white flex items-center justify-center">
                      <Droplets className="w-4 h-4" />
                    </span>
                    <span className="text-sm font-bold text-slate-900">성동구 민원·정비 내역</span>
                  </div>
                  <span className="text-xs text-slate-500 tabular-nums">{drain.updatedAt}</span>
                </div>

                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-xl bg-white border border-slate-200 p-2.5">
                    <span className="text-slate-500">민원 유형</span>
                    <p className="text-sm font-bold text-slate-900 mt-0.5">
                      {drain.reportType || (isFloodReport ? '침수·배수 민원' : '빗물받이 민원')}
                    </p>
                  </div>
                  <div className="rounded-xl bg-white border border-slate-200 p-2.5">
                    <span className="text-slate-500">처리 상태</span>
                    <p
                      className={`text-sm font-bold mt-0.5 ${
                        drain.status === 'danger'
                          ? 'text-red-600'
                          : drain.status === 'caution'
                            ? 'text-amber-600'
                            : drain.status === 'normal'
                              ? 'text-emerald-700'
                              : 'text-slate-700'
                      }`}
                    >
                      {drain.complaintStatus || statusMeta.label}
                    </p>
                  </div>
                </div>

                <div className="text-xs space-y-1.5 text-slate-700">
                  <p>
                    <strong className="font-semibold text-slate-900">담당 팀:</strong>{' '}
                    {drain.assignedTeam || '-'}
                  </p>
                  <p className="leading-relaxed">
                    <strong className="font-semibold text-slate-900">접수 경로·조치:</strong>{' '}
                    {drain.intakeChannel || drain.description || '-'}
                  </p>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-7 h-7 rounded-lg text-white flex items-center justify-center ${
                        isFloodReport ? 'bg-red-600' : 'bg-[#136F78]'
                      }`}
                    >
                      <Droplets className="w-4 h-4" />
                    </span>
                    <span className="text-sm font-bold text-slate-900">
                      {isFloodReport ? '침수 제보 · 현장 위험도' : 'AI 막힘·위험도 분석'}
                    </span>
                  </div>
                  <span className="text-xs text-slate-500">
                    {isFloodReport && !drain.aiAnalysis
                      ? `${drain.updatedAt} 제보`
                      : `${drain.aiReport.verifiedAt} 판독`}
                  </span>
                </div>

                {drain.floodDepthLabel && (
                  <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 flex items-center justify-between text-xs">
                    <span className="font-semibold text-red-700">제보 침수 깊이·상황</span>
                    <span className="font-bold text-red-800">{drain.floodDepthLabel}</span>
                  </div>
                )}

                {isFloodReport && drain.situations && drain.situations.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {drain.situations.map((sit) => (
                      <span
                        key={sit}
                        className="px-2 py-0.5 rounded-md bg-white border border-red-200 text-[11px] font-semibold text-red-700"
                      >
                        {sit}
                      </span>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <div className="rounded-xl bg-white border border-slate-200 p-2.5">
                    <span className="text-slate-500">
                      {isFloodReport
                        ? drain.aiAnalysis
                          ? 'AI 침수 심각도'
                          : '침수 위험 지수'
                        : '예상 막힘 수치'}
                    </span>
                    <p className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                      {drain.aiReport.clogPercent}%
                    </p>
                  </div>
                  <div className="rounded-xl bg-white border border-slate-200 p-2.5">
                    <span className="text-slate-500">침수 위험 판정</span>
                    <p
                      className={`text-lg font-bold mt-0.5 ${
                        drain.aiReport.riskLevel === '위험'
                          ? 'text-red-600'
                          : drain.aiReport.riskLevel === '주의'
                            ? 'text-amber-600'
                            : 'text-emerald-700'
                      }`}
                    >
                      {drain.aiReport.riskLevel}
                    </p>
                  </div>
                </div>

                <div className="text-xs space-y-1.5 text-slate-700">
                  <p>
                    <strong className="font-semibold text-slate-900">
                      {isFloodReport ? '침수 유형·관찰 요인:' : '주요 적치물:'}
                    </strong>{' '}
                    {drain.aiReport.debrisType}
                  </p>
                  {isFloodReport &&
                    drain.description &&
                    drain.description.trim() !== drain.aiReport.recommendation.trim() && (
                      <p className="leading-relaxed">
                        <strong className="font-semibold text-slate-900">제보자 현장 설명:</strong>{' '}
                        {drain.description}
                      </p>
                    )}
                  <p className="leading-relaxed">
                    <strong className="font-semibold text-slate-900">
                      {isFloodReport ? '대응·조치 권고:' : '조치 권고:'}
                    </strong>{' '}
                    {drain.aiReport.recommendation}
                  </p>
                </div>
              </div>
            )}

            {isMyFirestoreReport && (
              <div className="rounded-2xl bg-white border border-[#E2E8F0] p-3.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-900">내가 등록한 실시간 제보</span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        const isFlood = Boolean(
                          drain.reportType?.includes('침수') || drain.name?.includes('침수 제보'),
                        );
                        const returnTo = isFlood
                          ? `/map?mode=emergency&tab=report&focusDrainId=${encodeURIComponent(drain.id)}&lat=${drain.lat}&lng=${drain.lng}`
                          : `/map?mode=normal&tab=drain&focusDrainId=${encodeURIComponent(drain.id)}&lat=${drain.lat}&lng=${drain.lng}`;
                        onClose();
                        navigate(
                          `/report?editReportId=${encodeURIComponent(drain.id)}&returnTo=${encodeURIComponent(returnTo)}`,
                        );
                      }}
                      className="text-[#136F78] hover:text-[#0F5961] font-semibold inline-flex items-center gap-1"
                    >
                      <Pencil className="w-3 h-3" />
                      제보 수정
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await removeDrainReport(drain.id);
                          onClose();
                        } catch (err: unknown) {
                          showToast(
                            err instanceof Error ? err.message : '제보 삭제에 실패했습니다.',
                            'warning',
                          );
                        }
                      }}
                      className="text-red-600 hover:text-red-700 font-semibold inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3 h-3" />
                      삭제 (-50P)
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {activeSubTab === 'roadview' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
                <Eye className="w-4 h-4 text-[#136F78]" />
                반경 120m 거리 로드뷰
              </span>
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Compass className="w-3.5 h-3.5 text-[#136F78]" />
                방위각 {roadviewPan}°
              </span>
            </div>

            <div className="relative rounded-2xl overflow-hidden border border-[#E2E8F0] bg-slate-900 aspect-[16/10]">
              <div
                ref={roadviewRef}
                className={`w-full h-full ${kakaoRoadviewReady ? 'block' : 'hidden'}`}
              />
              {!kakaoRoadviewReady && (
                <div className="relative w-full h-full overflow-hidden">
                  {effectivePhotoUrl ? (
                    <img
                      src={effectivePhotoUrl}
                      alt={`${drain.name} 거리 로드뷰`}
                      referrerPolicy="no-referrer"
                      style={{
                        transform: `scale(1.16) translateX(${((roadviewPan - 180) / 180) * -28}px)`,
                      }}
                      className="w-full h-full object-cover transition-transform duration-200"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-slate-800 via-slate-900 to-slate-950 flex flex-col items-center justify-center text-slate-300 px-4 text-center">
                      <MapPin className="w-7 h-7 text-red-400 mb-1.5" />
                      <p className="text-xs font-semibold text-white">침수 제보 위치 미리보기</p>
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-transparent to-slate-950/20 p-3 flex flex-col justify-between text-white">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="px-2 py-1 rounded-lg bg-slate-900/70 backdrop-blur-xs">
                        거리 파노라마 미리보기 (반경 120m)
                      </span>
                      <span className="px-2 py-1 rounded-lg bg-slate-900/70 tabular-nums">
                        {drain.lat.toFixed(4)}, {drain.lng.toFixed(4)}
                      </span>
                    </div>
                    <p className="text-xs font-medium">{drain.roadviewDescription}</p>
                  </div>
                </div>
              )}
            </div>

            <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700">카메라 시선 회전</span>
                <span className="font-semibold text-[#136F78] tabular-nums">{roadviewPan}°</span>
              </div>
              <input
                type="range"
                min={0}
                max={359}
                value={roadviewPan}
                onChange={(e) => setRoadviewPan(Number(e.target.value))}
                aria-label="로드뷰 회전 각도"
                className="w-full accent-[#136F78]"
              />
            </div>
          </div>
        )}

        {activeSubTab === 'reviews' && (
          <div className="space-y-4">
            <form
              onSubmit={handleReviewSubmit}
              className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3.5 space-y-3"
            >
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-slate-900">
                  {editingReviewId
                    ? isFloodReport
                      ? '침수 현장 리뷰 수정'
                      : '현장 점검 리뷰 수정'
                    : isFloodReport
                      ? '침수 현장 상황 리뷰 남기기 (+10P)'
                      : '현장 점검 리뷰 남기기 (+10P)'}
                </p>
                <div className="flex items-center gap-0.5">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      onClick={() => setRating(star)}
                      aria-label={`별점 ${star}점`}
                      className="p-0.5 text-amber-400"
                    >
                      <Star
                        className="w-4.5 h-4.5"
                        fill={star <= rating ? 'currentColor' : 'none'}
                      />
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {(isFloodReport ? FLOOD_REVIEW_CHECK_OPTIONS : REVIEW_CHECK_OPTIONS).map((opt) => {
                  const active = selectedChecks.includes(opt);
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => handleToggleCheck(opt)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                        active
                          ? 'bg-[#136F78] text-white border-[#136F78]'
                          : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>

              <textarea
                rows={2}
                value={reviewContent}
                onChange={(e) => setReviewContent(e.target.value)}
                placeholder={
                  isFloodReport
                    ? '현재 침수 수위 변화, 통행 가능 여부 등 현장 상황을 기록해 주세요.'
                    : '현장 배수 상태나 특이사항을 기록해 주세요.'
                }
                className="w-full rounded-xl bg-white border border-slate-200 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#136F78]"
              />

              <div className="flex items-center gap-2">
                {editingReviewId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingReviewId(null);
                      setReviewContent('');
                    }}
                    className="min-h-[40px] px-3 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600"
                  >
                    취소
                  </button>
                )}
                <button
                  type="submit"
                  className="flex-1 min-h-[40px] rounded-xl bg-[#136F78] hover:bg-[#0F5961] text-white text-xs font-semibold transition-colors"
                >
                  {editingReviewId
                    ? '수정 저장'
                    : isFloodReport
                      ? '침수 현장 리뷰 등록하고 +10P 받기'
                      : '점검 리뷰 등록하고 +10P 받기'}
                </button>
              </div>
            </form>

            <div className="space-y-2.5">
              {facilityReviews.length === 0 ? (
                <p className="text-center text-xs text-slate-500 py-4">
                  {isFloodReport
                    ? '아직 등록된 침수 현장 리뷰가 없습니다. 현재 수위나 통행 상황을 남겨보세요!'
                    : '아직 등록된 현장 점검 리뷰가 없습니다. 첫 점검 기록을 남겨보세요!'}
                </p>
              ) : (
                facilityReviews.map((rev) => (
                  <div
                    key={rev.id}
                    className="rounded-2xl bg-white border border-[#E2E8F0] p-3.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-bold text-slate-900">{rev.authorName}</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-slate-500">{rev.createdAt}</span>
                      </div>
                      <div className="flex items-center gap-1 text-amber-500 text-xs font-semibold tabular-nums">
                        <Star className="w-3.5 h-3.5" fill="currentColor" />
                        <span>{rev.rating}.0</span>
                      </div>
                    </div>

                    <p className="text-xs text-slate-700 leading-relaxed">{rev.content}</p>

                    {rev.checks.length > 0 && (
                      <p className="text-[11px] text-[#136F78] font-medium">
                        {rev.checks.join(' · ')}
                      </p>
                    )}

                    {rev.isMine && (
                      <div className="pt-1 flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingReviewId(rev.id);
                            setRating(rev.rating);
                            setReviewContent(rev.content);
                            setSelectedChecks(rev.checks);
                          }}
                          className="text-[11px] font-semibold text-slate-600 hover:text-slate-900 inline-flex items-center gap-1"
                        >
                          <Pencil className="w-3 h-3" />
                          수정
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await deleteReview(rev.id);
                            } catch (err: unknown) {
                              showToast(
                                err instanceof Error ? err.message : '리뷰 삭제에 실패했습니다.',
                                'warning',
                              );
                            }
                          }}
                          className="text-[11px] font-semibold text-red-600 hover:text-red-700 inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3 h-3" />
                          삭제
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {activeSubTab === 'report' && (
          <div className="space-y-4">
            <form
              onSubmit={handleIncorrectSubmit}
              className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3.5 space-y-3"
            >
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                <Flag className="w-4 h-4 text-[#136F78]" />
                <span>
                  {editingReportId
                    ? '잘못된 정보 신고 수정'
                    : isFloodReport
                      ? '잘못된 침수 정보 신고'
                      : '잘못된 시설 정보 신고'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {INCORRECT_TYPES.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setReportType(t)}
                    className={`min-h-[36px] rounded-xl text-xs font-medium border transition-colors ${
                      reportType === t
                        ? 'bg-[#1E293B] text-white border-[#1E293B]'
                        : 'bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    {getIncorrectTypeLabel(t, isFloodReport)}
                  </button>
                ))}
              </div>

              <textarea
                rows={2}
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                placeholder={
                  isFloodReport
                    ? '위치 오류나 물 빠짐 완료 등 정확한 현장 사유를 입력해 주세요.'
                    : '수정이 필요한 정확한 사유를 입력해 주세요.'
                }
                className="w-full rounded-xl bg-white border border-slate-200 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#136F78]"
              />

              <div className="flex items-center gap-2">
                {editingReportId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingReportId(null);
                      setReportReason('');
                    }}
                    className="min-h-[40px] px-3 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600"
                  >
                    취소
                  </button>
                )}
                <button
                  type="submit"
                  className="flex-1 min-h-[40px] rounded-xl bg-[#1E293B] hover:bg-slate-800 text-white text-xs font-semibold transition-colors"
                >
                  {editingReportId ? '신고 내용 수정' : '정보 수정 요청하기'}
                </button>
              </div>
            </form>

            {facilityIncorrectReports.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-700">내가 접수한 수정 요청</p>
                {facilityIncorrectReports.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-2xl bg-white border border-[#E2E8F0] p-3 text-xs space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900 inline-flex items-center gap-1">
                        <ShieldAlert className="w-3.5 h-3.5 text-amber-600" />
                        {getIncorrectTypeLabel(item.reportType, isFloodReport)}
                      </span>
                      <span className="text-slate-400">{item.createdAt}</span>
                    </div>
                    <p className="text-slate-700">{item.reason}</p>
                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingReportId(item.id);
                          setReportType(item.reportType);
                          setReportReason(item.reason);
                        }}
                        className="text-[11px] font-semibold text-slate-600 hover:text-slate-900 inline-flex items-center gap-1"
                      >
                        <Pencil className="w-3 h-3" />
                        수정
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await deleteIncorrectReport(item.id);
                          } catch (err: unknown) {
                            showToast(
                              err instanceof Error ? err.message : '신고 삭제에 실패했습니다.',
                              'warning',
                            );
                          }
                        }}
                        className="text-[11px] font-semibold text-red-600 hover:text-red-700 inline-flex items-center gap-1"
                      >
                        <Trash2 className="w-3 h-3" />
                        삭제
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {facilityIncorrectReports.length === 0 && (
              <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3 flex items-center gap-2 text-xs text-slate-600">
                <AlertCircle className="w-4 h-4 text-slate-400 shrink-0" />
                <span>
                  {isFloodReport
                    ? '침수 위치가 다르거나 이미 물이 빠져 통행이 가능해졌다면 알려주시면 지도에 반영됩니다.'
                    : '현장 위치가 다르거나 이미 준설 완료된 경우 알려주시면 즉시 반영됩니다.'}
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      {activeSubTab !== 'recruit' && (
        <div className="px-5 py-3 bg-white border-t border-slate-100 shrink-0">
          <button
            type="button"
            onClick={() => setActiveSubTab('recruit')}
            className="w-full min-h-[44px] rounded-2xl bg-[#136F78] hover:bg-[#0F5961] text-white text-xs font-bold inline-flex items-center justify-center gap-2 shadow-xs transition-colors"
          >
            <Users className="w-4 h-4" />
            <span>
              {isFloodReport ? '이 지점 침수 대응팀 바로 모집하기' : '이 빗물받이 청소팀 바로 모집하기'}
            </span>
          </button>
        </div>
      )}
    </motion.div>
  );
}
