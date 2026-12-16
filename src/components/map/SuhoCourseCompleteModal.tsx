import { Award, Check, Loader2, Share2, Sparkles, Trophy, X } from 'lucide-react';
import { motion } from 'motion/react';
import { SuhoCoursePlan } from '../../types/suhodae';
import { getNormalizedSvgPoints } from '../../utils/suhoCourses';

interface SuhoCourseCompleteModalProps {
  course: SuhoCoursePlan;
  areaName: string;
  stampedCount: number;
  certifiedCount: number;
  bonusClaimed: boolean;
  isSubmitting: boolean;
  onShareToCommunity: () => void;
  onClaimAndClose: () => void;
  onClose: () => void;
}

export function SuhoCourseCompleteModal({
  course,
  areaName,
  stampedCount,
  certifiedCount,
  bonusClaimed,
  isSubmitting,
  onShareToCommunity,
  onClaimAndClose,
  onClose,
}: SuhoCourseCompleteModalProps) {
  const svgPts = getNormalizedSvgPoints(course.path, 260, 172, 24);
  const pathD = svgPts
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(' ');

  const cleanupPoints = certifiedCount * 100;
  const totalEarnedPoints = cleanupPoints + course.bonusPoints;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="course-complete-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 20 }}
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl border border-[#E2E8F0] p-5 shadow-2xl space-y-4 max-h-[92dvh] overflow-y-auto"
      >
        {/* 상단 축하 헤더 */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="w-11 h-11 rounded-2xl bg-[#E6F4F1] text-[#136F78] flex items-center justify-center shrink-0">
              <Trophy className="w-6 h-6" />
            </span>
            <div>
              <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-[10px] font-bold mb-1">
                <Sparkles className="w-3 h-3" />
                GPS 드로잉 100% 완성!
              </div>
              <h2 id="course-complete-title" className="text-lg font-extrabold text-slate-900">
                {course.name} 완주 축하해요
              </h2>
              <p className="text-xs text-slate-500">
                {areaName} · {course.shapeLabel}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="결과 카드 닫기"
            className="min-w-[38px] min-h-[38px] rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 완성된 GPS 아트 미니맵 카드 */}
        <div className="rounded-2xl bg-gradient-to-br from-[#F0FDF9] to-[#EFF6FF] border border-[#CBE4DE] p-3.5 space-y-2">
          <div className="flex items-center justify-between text-[11px] font-bold text-[#0F5961]">
            <span>완성된 GPS 아트 경로</span>
            <span className="px-2 py-0.5 rounded-full bg-white/90 border border-[#CBE4DE] text-[10px]">
              {course.shapeLabel}
            </span>
          </div>

          <div className="rounded-xl bg-white border border-slate-200/80 overflow-hidden shadow-inner">
            <svg viewBox="0 0 260 172" className="w-full h-44 block">
              <defs>
                <pattern
                  id="course-art-grid"
                  width="26"
                  height="26"
                  patternUnits="userSpaceOnUse"
                >
                  <path
                    d="M 26 0 L 0 0 0 26"
                    fill="none"
                    stroke="#F1F5F9"
                    strokeWidth="1"
                  />
                </pattern>
              </defs>
              <rect width="260" height="172" fill="#F8FAFC" />
              <rect width="260" height="172" fill="url(#course-art-grid)" />

              {/* 외곽 흰색 글로우 + 완성 컬러 실선 */}
              <path
                d={pathD}
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="11"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d={pathD}
                fill="none"
                stroke={course.color}
                strokeWidth="5.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />

              {/* 경유 빗물받이 정화 스탬프 */}
              {course.checkpoints.map((cp) => {
                const pt = svgPts[cp.pathIndex];
                if (!pt) return null;
                return (
                  <g key={cp.drain.id} transform={`translate(${pt.x}, ${pt.y})`}>
                    <circle r="9.5" fill="#059669" stroke="#FFFFFF" strokeWidth="2.5" />
                    <path
                      d="M-3.5 0.2 L-1 2.8 L3.8 -2.4"
                      fill="none"
                      stroke="#FFFFFF"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </g>
                );
              })}
            </svg>
          </div>
        </div>

        {/* 정화 성과 & 획득 포인트 요약 */}
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-2xl bg-[#F8FAFC] border border-slate-200 p-2.5">
            <p className="text-[11px] text-slate-500 font-medium">정화한 빗물받이</p>
            <p className="text-base font-extrabold text-slate-900 mt-0.5 tabular-nums">
              {stampedCount}개소
            </p>
          </div>
          <div className="rounded-2xl bg-[#F8FAFC] border border-slate-200 p-2.5">
            <p className="text-[11px] text-slate-500 font-medium">코스 거리</p>
            <p className="text-base font-extrabold text-slate-900 mt-0.5 tabular-nums">
              {(course.totalDistanceMeters / 1000).toFixed(2)}km
            </p>
          </div>
          <div className="rounded-2xl bg-[#F0F9F8] border border-[#CBE4DE] p-2.5">
            <p className="text-[11px] text-[#0F5961] font-semibold">총 획득 포인트</p>
            <p className="text-base font-extrabold text-[#136F78] mt-0.5 tabular-nums">
              +{totalEarnedPoints.toLocaleString()}P
            </p>
          </div>
        </div>

        <div className="rounded-xl bg-slate-50 border border-slate-200/80 px-3 py-2 flex items-center justify-between text-[11px] text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <Award className="w-3.5 h-3.5 text-[#136F78]" />
            {certifiedCount > 0
              ? `간편 정화 ${stampedCount}개소 · 사진 인증 +${cleanupPoints}P + 완주 보너스 +${course.bonusPoints}P`
              : `간편 정화 ${stampedCount}개소 완료 · 코스 완주 보너스 +${course.bonusPoints}P`}
          </span>
          {bonusClaimed && (
            <span className="text-emerald-700 font-bold">보너스 지급 완료</span>
          )}
        </div>

        {/* 하단 액션 버튼 */}
        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onShareToCommunity}
            className="min-h-[46px] px-3 rounded-2xl bg-[#F0F9F8] hover:bg-[#E1F3EF] border border-[#CBE4DE] text-[#0F5961] text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60"
          >
            {isSubmitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Share2 className="w-4 h-4" />
            )}
            <span>커뮤니티에 자랑하기</span>
          </button>

          <button
            type="button"
            disabled={isSubmitting}
            onClick={onClaimAndClose}
            className="min-h-[46px] px-3 rounded-2xl bg-[#136F78] hover:bg-[#0F5961] text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-60 shadow-sm"
          >
            {isSubmitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Check className="w-4 h-4" />
            )}
            <span>확인(포인트 받기)</span>
          </button>
        </div>
      </motion.div>
    </div>
  );
}
