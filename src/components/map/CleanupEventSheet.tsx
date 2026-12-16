import {
  Calendar,
  CheckCircle2,
  ExternalLink,
  MapPin,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppState } from '../../context/AppStateContext';
import { normalizeCleanupParticipants } from '../../services/firestoreService';
import { CleanupEvent, LatLng } from '../../types/suhodae';
import { formatDistance, getHaversineDistanceMeters } from '../../utils/geo';

interface CleanupEventSheetProps {
  event: CleanupEvent;
  userLocation: LatLng | null;
  onClose: () => void;
}

export function CleanupEventSheet({ event, userLocation, onClose }: CleanupEventSheetProps) {
  const navigate = useNavigate();
  const { authUser, toggleJoinCleanup, showToast } = useAppState();
  const [isToggling, setIsToggling] = useState(false);

  const normalized = normalizeCleanupParticipants({
    userId: event.userId,
    authorName: event.authorName,
    participantIds: event.participantIds,
    participantNames: event.participantNames,
  });
  const participantIds = normalized.participantIds;
  const participantNames = normalized.participantNames;
  const isAuthor = Boolean(authUser && event.userId === authUser.uid);
  const isJoined = Boolean(authUser && (participantIds.includes(authUser.uid) || isAuthor));
  const isFull = participantIds.length >= event.capacity;
  const isCompleted = event.status === 'completed';

  const distanceText = userLocation
    ? formatDistance(getHaversineDistanceMeters(userLocation, { lat: event.lat, lng: event.lng }))
    : '거리 확인 중';

  const riskBadgeCls =
    event.riskLevel === '위험'
      ? 'bg-red-50 text-red-700 border-red-200'
      : event.riskLevel === '주의'
        ? 'bg-amber-50 text-amber-800 border-amber-200'
        : 'bg-emerald-50 text-emerald-700 border-emerald-200';

  return (
    <motion.div
      initial={{ opacity: 0, y: 28 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 28 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className="fixed bottom-16 md:bottom-auto md:top-24 md:right-4 left-0 right-0 md:left-auto z-30 md:w-[410px] max-h-[72dvh] md:max-h-[calc(100dvh-7.5rem)] bg-white rounded-t-3xl md:rounded-3xl border border-[#E2E8F0] shadow-2xl flex flex-col overflow-hidden"
    >
      {/* Mobile drag handle */}
      <div className="pt-2.5 pb-1 flex justify-center md:hidden">
        <span className="w-10 h-1.5 rounded-full bg-slate-300" />
      </div>

      {/* Header */}
      <div className="px-5 pt-2 pb-3 border-b border-slate-100 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5 text-xs mb-1">
            {isCompleted ? (
              <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white font-bold inline-flex items-center gap-1">
                <CheckCircle2 className="w-3 h-3" />
                완료되었습니다
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded-md bg-sky-50 border border-sky-200 text-sky-700 font-bold inline-flex items-center gap-1">
                <Users className="w-3 h-3" />
                청소팀 모집
              </span>
            )}
            <span className={`px-2 py-0.5 rounded-md border font-semibold ${riskBadgeCls}`}>
              {event.riskLevel}
            </span>
            <span className="font-semibold text-[#136F78] tabular-nums">{distanceText}</span>
          </div>
          <h3 className="text-base font-bold text-slate-900 leading-snug">{event.title}</h3>
          <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1">
            <MapPin className="w-3.5 h-3.5 shrink-0 text-slate-400" />
            <span className="truncate">{event.address}</span>
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="청소팀 모집 패널 닫기"
          className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500 shrink-0"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto no-scrollbar p-5 space-y-4">
        {event.imageURL && (
          <div className="relative rounded-2xl overflow-hidden border border-[#E2E8F0] bg-slate-100 aspect-[16/9]">
            <img
              src={event.imageURL}
              alt={event.title}
              className="w-full h-full object-cover"
            />
          </div>
        )}

        <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3.5 space-y-2 text-xs text-slate-700">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-medium text-slate-600 tabular-nums">
              <Calendar className="w-4 h-4 text-[#136F78] shrink-0" />
              {event.date} {event.time}
            </span>
            <span
              className={`px-2 py-0.5 rounded-md text-[11px] font-bold tabular-nums ${
                isCompleted
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : isFull
                    ? 'bg-slate-200 text-slate-700'
                    : 'bg-[#E6F4F1] text-[#0F5961]'
              }`}
            >
              {participantIds.length} / {event.capacity}명{' '}
              {isCompleted ? '· 완료되었습니다' : isFull ? '마감' : '모집중'}
            </span>
          </div>
          {event.description && (
            <p className="text-xs text-slate-700 leading-relaxed pt-1 border-t border-slate-200/70">
              {event.description}
            </p>
          )}
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="text-slate-900">참여 중인 수호대원</span>
            <span className="text-[#136F78] tabular-nums">{participantNames.length}명</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {participantNames.map((name, idx) => {
              const isOrganizer = participantIds[idx] === event.userId;
              return (
                <span
                  key={`${participantIds[idx] || idx}`}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white border border-[#E2E8F0] text-[11px] font-medium text-slate-700"
                >
                  <UserIcon className="w-3 h-3 text-[#136F78]" />
                  <span>{name}</span>
                  {isOrganizer && (
                    <span className="text-[10px] font-bold text-[#136F78]">글쓴이</span>
                  )}
                </span>
              );
            })}
          </div>
        </div>

        {isCompleted ? (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 flex items-center gap-2 text-xs font-bold text-emerald-700">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            <span>완료되었습니다</span>
          </div>
        ) : (
          isJoined && (
            <div className="rounded-xl bg-[#E6F4F1] border border-[#CBE4DE] px-3.5 py-2.5 flex items-center gap-2 text-xs font-semibold text-[#0F5961]">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-[#136F78]" />
              <span>
                {isAuthor
                  ? '내가 등록한 청소팀 모집입니다.'
                  : '참여 신청이 완료된 청소팀입니다.'}
              </span>
            </div>
          )
        )}

        <div className="space-y-2 pt-1">
          {!isAuthor && !isCompleted && (
            <button
              type="button"
              disabled={isToggling || (!isJoined && isFull)}
              onClick={async () => {
                setIsToggling(true);
                try {
                  await toggleJoinCleanup({
                    ...event,
                    participantIds,
                    participantNames,
                  });
                } catch (err: unknown) {
                  showToast(err instanceof Error ? err.message : '처리 실패', 'warning');
                } finally {
                  setIsToggling(false);
                }
              }}
              className={`w-full min-h-[44px] rounded-2xl text-xs font-semibold transition-colors disabled:opacity-65 ${
                isJoined
                  ? 'bg-slate-900 hover:bg-slate-800 text-white'
                  : 'bg-[#0284C7] hover:bg-[#0369A1] disabled:bg-slate-300 text-white'
              }`}
            >
              {isToggling
                ? '처리 중...'
                : isJoined
                  ? '참여 신청 취소하기'
                  : isFull
                    ? '모집 마감'
                    : '청소팀 참여 신청하기'}
            </button>
          )}

          <button
            type="button"
            onClick={() => navigate(`/cleanup/${event.eventId}`)}
            className="w-full min-h-[44px] rounded-2xl bg-[#136F78] hover:bg-[#0F5961] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <ExternalLink className="w-4 h-4" />
            {isCompleted ? '완료된 청소팀 상세 보기' : '청소팀 모집 페이지 상세 보기'}
          </button>
        </div>
      </div>
    </motion.div>
  );
}
