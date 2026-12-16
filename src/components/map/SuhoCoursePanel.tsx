import { Award, Camera, Check, Clock, MapPin, Play, Route, Sparkles, Square } from 'lucide-react';
import { motion } from 'motion/react';
import { SuhoCourseCheckpoint, SuhoCoursePlan, SuhoCourseThemeId } from '../../types/suhodae';
import { getNormalizedSvgPoints } from '../../utils/suhoCourses';

interface SuhoCoursePanelProps {
  courses: SuhoCoursePlan[];
  selectedCourse: SuhoCoursePlan;
  isRunning: boolean;
  progress01: number;
  stampedDrainIds: string[];
  certifiedDrainIds: string[];
  focusedCheckpointOrder: number | null;
  onSelectCourse: (courseId: SuhoCourseThemeId) => void;
  onStartCourse: () => void;
  onStopCourse: () => void;
  onFocusCheckpoint: (checkpoint: SuhoCourseCheckpoint) => void;
  onQuickStampCheckpoint: (checkpoint: SuhoCourseCheckpoint) => void;
  onCertifyCheckpoint: (checkpoint: SuhoCourseCheckpoint) => void;
  onFinishCourseEarly: () => void;
}

export function SuhoCoursePanel({
  courses,
  selectedCourse,
  isRunning,
  progress01,
  stampedDrainIds,
  certifiedDrainIds,
  focusedCheckpointOrder,
  onSelectCourse,
  onStartCourse,
  onStopCourse,
  onFocusCheckpoint,
  onQuickStampCheckpoint,
  onCertifyCheckpoint,
  onFinishCourseEarly,
}: SuhoCoursePanelProps) {
  const pct = Math.min(100, Math.max(0, Math.round(progress01 * 100)));
  const stampedSet = new Set(stampedDrainIds);
  const certifiedSet = new Set(certifiedDrainIds);

  const nextUnstampedCp =
    selectedCourse.checkpoints.find((cp) => !stampedSet.has(cp.drain.id)) ?? null;
  const focusedCp =
    selectedCourse.checkpoints.find((cp) => cp.order === focusedCheckpointOrder) ??
    nextUnstampedCp ??
    selectedCourse.checkpoints[0] ??
    null;

  const allStamped =
    selectedCourse.checkpoints.length > 0 &&
    selectedCourse.checkpoints.every((cp) => stampedSet.has(cp.drain.id));

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 20 }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className="absolute left-2.5 right-2.5 bottom-[72px] md:bottom-[92px] md:left-1/2 md:-translate-x-1/2 md:w-full md:max-w-[520px] z-25 rounded-2xl bg-white/95 backdrop-blur-md border border-[#E2E8F0] shadow-2xl p-3.5 space-y-2.5"
    >
      {!isRunning ? (
        <>
          {/* 코스 도안 선택 스트립 */}
          <div className="grid grid-cols-4 gap-1.5">
            {courses.map((course) => {
              const selected = course.id === selectedCourse.id;
              const svgPts = getNormalizedSvgPoints(course.path, 28, 28, 4);
              const d = svgPts
                .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
                .join(' ');
              const shortLabel =
                course.id === 'shield'
                  ? '방패'
                  : course.id === 'heart'
                    ? '하트'
                    : course.id === 'umbrella'
                      ? '우산'
                      : '물방울';

              return (
                <button
                  key={course.id}
                  type="button"
                  onClick={() => onSelectCourse(course.id)}
                  className={`rounded-xl px-1.5 py-1.5 flex items-center justify-center gap-1.5 border text-[11px] font-bold transition-all whitespace-nowrap ${
                    selected
                      ? 'bg-[#F0F9F8] border-[#136F78] text-[#0F5961] shadow-xs'
                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <svg width="22" height="22" viewBox="0 0 28 28" className="shrink-0">
                    <path
                      d={d}
                      fill="none"
                      stroke={selected ? course.color : '#64748B'}
                      strokeWidth="2.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                  <span>{shortLabel}</span>
                </button>
              );
            })}
          </div>

          {/* 선택한 코스 요약 헤더 */}
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold"
                  style={{ backgroundColor: selectedCourse.accentBg, color: selectedCourse.color }}
                >
                  <Sparkles className="w-3 h-3" />
                  {selectedCourse.shapeLabel}
                </span>
                <h3 className="text-sm font-bold text-slate-900 truncate">{selectedCourse.name}</h3>
              </div>
              <p className="text-[11px] text-slate-500 truncate mt-0.5">{selectedCourse.tagline}</p>
            </div>
          </div>

          {/* 거리 / 시간 / 경유 개수 / 포인트 */}
          <div className="grid grid-cols-4 gap-1.5 text-center">
            <div className="rounded-xl bg-[#F8FAFC] border border-slate-200/80 px-1.5 py-1.5">
              <p className="text-[10px] text-slate-500 flex items-center justify-center gap-0.5">
                <Route className="w-3 h-3 text-slate-400" />총 거리
              </p>
              <p className="text-xs font-bold text-slate-900 tabular-nums mt-0.5">
                {(selectedCourse.totalDistanceMeters / 1000).toFixed(2)}km
              </p>
            </div>

            <div className="rounded-xl bg-[#F8FAFC] border border-slate-200/80 px-1.5 py-1.5">
              <p className="text-[10px] text-slate-500 flex items-center justify-center gap-0.5">
                <Clock className="w-3 h-3 text-slate-400" />
                예상 시간
              </p>
              <p className="text-xs font-bold text-slate-900 tabular-nums mt-0.5">
                약 {selectedCourse.estimatedMinutes}분
              </p>
            </div>

            <div className="rounded-xl bg-[#F8FAFC] border border-slate-200/80 px-1.5 py-1.5">
              <p className="text-[10px] text-slate-500 flex items-center justify-center gap-0.5">
                <MapPin className="w-3 h-3 text-slate-400" />
                경유 정화
              </p>
              <p className="text-xs font-bold text-slate-900 tabular-nums mt-0.5">
                {selectedCourse.checkpoints.length}개소
              </p>
            </div>

            <div className="rounded-xl bg-[#F0F9F8] border border-[#CBE4DE] px-1.5 py-1.5">
              <p className="text-[10px] text-[#0F5961] flex items-center justify-center gap-0.5 font-semibold">
                <Award className="w-3 h-3" />
                완주 혜택
              </p>
              <p className="text-xs font-extrabold text-[#136F78] tabular-nums mt-0.5">
                +{selectedCourse.totalMaxPoints}P
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span className="text-[10px] font-medium text-slate-500 truncate">
              원터치 간편 정화 완주 +{selectedCourse.bonusPoints}P · 사진 인증(선택) +100P
            </span>
            <button
              type="button"
              onClick={onStartCourse}
              className="min-h-[40px] px-4 rounded-xl bg-[#136F78] hover:bg-[#0F5961] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-sm transition-colors shrink-0 whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              수호 코스 시작하기
            </button>
          </div>
        </>
      ) : (
        <>
          {/* 진행 모드 상단 헤더 */}
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0 animate-pulse"
                  style={{ backgroundColor: selectedCourse.color }}
                />
                <h3 className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                  {selectedCourse.name} 진행 중
                </h3>
                <span className="px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-bold tabular-nums">
                  {pct}%
                </span>
              </div>
              <p className="text-[10px] text-slate-500 mt-0.5">
                스탬프 {stampedDrainIds.length}/{selectedCourse.checkpoints.length}개소 · 완주 보너스 +
                {selectedCourse.bonusPoints}P
                {certifiedDrainIds.length > 0 && ` · 사진 인증 +${certifiedDrainIds.length * 100}P`}
              </p>
            </div>
            <button
              type="button"
              onClick={onStopCourse}
              className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold inline-flex items-center gap-1 shrink-0"
            >
              <Square className="w-3 h-3 fill-current" />
              중단
            </button>
          </div>

          {/* 실시간 도안 채움 프로그레스 바 */}
          <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{ width: `${pct}%`, backgroundColor: selectedCourse.color }}
            />
          </div>

          {/* 경유 빗물받이 스탬프 체크포인트 목록 */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {selectedCourse.checkpoints.map((cp) => {
              const isStamped = stampedSet.has(cp.drain.id);
              const isCertified = certifiedSet.has(cp.drain.id);
              const isNext = nextUnstampedCp?.order === cp.order;
              const isFocused = focusedCp?.order === cp.order;

              return (
                <button
                  key={cp.drain.id}
                  type="button"
                  onClick={() => onFocusCheckpoint(cp)}
                  className={`flex-1 min-w-[60px] rounded-xl px-2 py-1.5 border text-center transition-all ${
                    isStamped
                      ? 'bg-emerald-50 border-emerald-400 text-emerald-800'
                      : isFocused || isNext
                        ? 'bg-[#F0F9F8] border-[#136F78] text-[#0F5961] ring-1 ring-[#136F78]/30'
                        : 'bg-slate-50 border-slate-200 text-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-center gap-1 text-[11px] font-bold">
                    {isStamped ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    ) : (
                      <span>{cp.order}번</span>
                    )}
                    <span className="text-[10px]">
                      {isCertified ? '인증' : isStamped ? '스탬프' : isNext ? '목표' : '대기'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* 간편 정화 스탬프(1-탭) + 선택 사진 인증 */}
          <div className="flex items-center gap-2">
            {focusedCp && !allStamped && (
              <button
                type="button"
                onClick={() => {
                  if (!stampedSet.has(focusedCp.drain.id)) {
                    onQuickStampCheckpoint(focusedCp);
                  } else if (nextUnstampedCp) {
                    onQuickStampCheckpoint(nextUnstampedCp);
                  }
                }}
                className="flex-1 min-h-[42px] px-3 rounded-xl bg-[#136F78] hover:bg-[#0F5961] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shadow-xs"
              >
                <Check className="w-4 h-4" />
                <span>
                  {!stampedSet.has(focusedCp.drain.id)
                    ? `${focusedCp.order}번 간편 정화 완료`
                    : nextUnstampedCp
                      ? `${nextUnstampedCp.order}번 간편 정화 완료`
                      : '정화 완료'}
                </span>
              </button>
            )}
            {allStamped && (
              <button
                type="button"
                onClick={onFinishCourseEarly}
                className="flex-1 min-h-[42px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shadow-xs"
              >
                <Check className="w-4 h-4" />
                완주 카드 & 보너스 받기
              </button>
            )}
            {focusedCp && (
              <button
                type="button"
                onClick={() => onCertifyCheckpoint(focusedCp)}
                title="선택 사항: 사진 인증으로 +100P 추가 적립"
                className="min-h-[42px] px-2.5 rounded-xl bg-[#F0F9F8] hover:bg-[#E1F3EF] border border-[#CBE4DE] text-[#0F5961] text-[11px] font-bold inline-flex items-center justify-center gap-1 shrink-0 whitespace-nowrap transition-colors"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>
                  {certifiedSet.has(focusedCp.drain.id) ? '사진 완료' : '사진(+100P)'}
                </span>
              </button>
            )}
          </div>
        </>
      )}
    </motion.div>
  );
}
