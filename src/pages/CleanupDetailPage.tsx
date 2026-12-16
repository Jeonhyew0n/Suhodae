import {
  Calendar,
  CheckCircle2,
  ChevronLeft,
  MapPin,
  Pencil,
  Trash2,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import { doc, getDoc } from 'firebase/firestore';
import { AnimatePresence } from 'motion/react';
import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { CleanupCertModal } from '../components/CleanupCertModal';
import { useAppState } from '../context/AppStateContext';
import { DRAIN_IMAGES } from '../data/seoulSeedData';
import { db } from '../lib/firebase';
import { formatFirestoreTimestamp, normalizeCleanupParticipants } from '../services/firestoreService';
import { CleanupEvent } from '../types/suhodae';

export function CleanupDetailPage() {
  const { eventId } = useParams<{ eventId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const routeStateEvent = (location.state as { createdEvent?: CleanupEvent } | null)?.createdEvent;
  const {
    authUser,
    cleanupEvents,
    cleanupCertifications,
    communityPosts,
    dataLoading,
    toggleJoinCleanup,
    editCleanupEvent,
    removeCleanupEvent,
    showToast,
  } = useAppState();

  const [fetchedEvent, setFetchedEvent] = useState<CleanupEvent | null>(null);
  const [fetchingEvent, setFetchingEvent] = useState(false);

  const liveEvent = cleanupEvents.find((e) => e.eventId === eventId);

  const legacyPostEvent: CleanupEvent | undefined =
    !liveEvent && eventId?.startsWith('post-')
      ? (() => {
          const post = communityPosts.find((p) => p.postId === eventId.slice(5));
          if (!post) return undefined;
          return {
            eventId,
            userId: post.userId,
            authorName: post.authorName,
            title: post.title,
            district: post.location.split(' ').slice(0, 2).join(' ') || '서울특별시',
            address: post.location || '서울특별시',
            lat: 37.5665,
            lng: 126.978,
            date: post.createdAt || new Date().toISOString().slice(0, 10),
            time: '14:00',
            capacity: 5,
            participantIds: [post.userId],
            participantNames: [post.authorName],
            description: post.content,
            imageURL: post.imageURL,
            riskLevel: '주의',
            status: 'recruiting',
            createdAt: post.createdAt,
            updatedAt: post.updatedAt,
          };
        })()
      : undefined;

  useEffect(() => {
    if (!eventId || liveEvent || eventId.startsWith('post-')) {
      setFetchingEvent(false);
      return;
    }
    let cancelled = false;
    setFetchingEvent(true);
    getDoc(doc(db, 'cleanup_events', eventId))
      .then((snap) => {
        if (cancelled) return;
        if (snap.exists()) {
          const raw = snap.data();
          setFetchedEvent({
            eventId: snap.id,
            userId: raw.userId as string,
            authorName: raw.authorName as string,
            title: raw.title as string,
            district: raw.district as string,
            address: raw.address as string,
            lat: Number(raw.lat) || 37.498,
            lng: Number(raw.lng) || 127.027,
            date: raw.date as string,
            time: raw.time as string,
            capacity: Number(raw.capacity) || 5,
            participantIds: Array.isArray(raw.participantIds) ? (raw.participantIds as string[]) : [],
            participantNames: Array.isArray(raw.participantNames)
              ? (raw.participantNames as string[])
              : [],
            description: raw.description as string,
            imageURL: raw.imageURL as string | undefined,
            riskLevel: (raw.riskLevel as CleanupEvent['riskLevel']) || '주의',
            status: (raw.status as CleanupEvent['status']) || 'recruiting',
            createdAt: formatFirestoreTimestamp(raw.createdAt),
            updatedAt: formatFirestoreTimestamp(raw.updatedAt),
          });
        }
      })
      .catch(() => {
        // Fallback to route state or not-found UI
      })
      .finally(() => {
        if (!cancelled) setFetchingEvent(false);
      });
    return () => {
      cancelled = true;
    };
  }, [eventId, liveEvent]);

  const event =
    liveEvent ||
    (fetchedEvent?.eventId === eventId ? fetchedEvent : undefined) ||
    (routeStateEvent?.eventId === eventId ? routeStateEvent : undefined) ||
    legacyPostEvent;

  const [showCertModal, setShowCertModal] = useState(false);
  const [isTogglingJoin, setIsTogglingJoin] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editTitle, setEditTitle] = useState(event?.title || '');
  const [editDate, setEditDate] = useState(event?.date || '');
  const [editTime, setEditTime] = useState(event?.time || '');
  const [editCapacity, setEditCapacity] = useState(event?.capacity || 5);
  const [editDesc, setEditDesc] = useState(event?.description || '');

  if (!event && (dataLoading || fetchingEvent)) {
    return (
      <div className="min-h-dvh bg-[#F8FAFC] flex flex-col items-center justify-center gap-3 p-4 text-slate-600">
        <div className="w-8 h-8 rounded-full border-3 border-[#136F78] border-t-transparent animate-spin" />
        <p className="text-xs font-semibold">청소팀 모집 정보를 불러오는 중...</p>
      </div>
    );
  }

  if (!event) {
    return (
      <div className="min-h-dvh bg-[#F8FAFC] flex items-center justify-center p-4">
        <div className="rounded-3xl bg-white border border-[#E2E8F0] p-6 text-center space-y-3 max-w-sm w-full">
          <p className="text-sm font-bold text-slate-900">청소팀 모집 정보를 찾을 수 없습니다.</p>
          <button
            type="button"
            onClick={() => navigate('/community')}
            className="min-h-[42px] px-4 rounded-xl bg-[#136F78] text-white text-xs font-semibold"
          >
            커뮤니티로 돌아가기
          </button>
        </div>
      </div>
    );
  }

  const isAuthor = Boolean(authUser && event.userId === authUser.uid);
  const isOwner = Boolean(
    isAuthor &&
      !event.isSeed &&
      !event.eventId.startsWith('post-') &&
      event.eventId !== 'seed-event-yeoksam-01',
  );
  const normalizedParticipants = normalizeCleanupParticipants({
    userId: event.userId,
    authorName: event.authorName,
    participantIds: event.participantIds,
    participantNames: event.participantNames,
  });
  const participantIds = normalizedParticipants.participantIds;
  const participantNames = normalizedParticipants.participantNames;
  const isJoined = Boolean(
    authUser && (participantIds.includes(authUser.uid) || isAuthor),
  );
  const isFull = participantIds.length >= event.capacity;
  const isCompleted = Boolean(
    event.status === 'completed' ||
      cleanupCertifications.some((c) => c.eventId === event.eventId),
  );

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await editCleanupEvent(event.eventId, {
        title: editTitle,
        date: editDate,
        time: editTime,
        capacity: editCapacity,
        description: editDesc,
      });
      setIsEditing(false);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : '모집 수정에 실패했습니다.', 'warning');
    }
  };

  const handleDelete = async () => {
    try {
      await removeCleanupEvent(event.eventId);
      navigate('/community');
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : '모집 삭제에 실패했습니다.', 'warning');
    }
  };

  return (
    <div className="min-h-dvh bg-[#F8FAFC] pb-28">
      <header className="sticky top-0 z-20 bg-white border-b border-[#E2E8F0]">
        <div className="max-w-lg mx-auto md:max-w-3xl px-4 h-14 flex items-center justify-between">
          <button
            type="button"
            onClick={() => navigate(-1)}
            aria-label="뒤로 가기"
            className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-700"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <h1 className="text-base font-bold text-slate-900">
            {isCompleted ? '청소팀 활동 완료' : '청소팀 모집'}
          </h1>
          <div className="w-10" />
        </div>
      </header>

      <main className="max-w-lg mx-auto md:max-w-3xl px-4 pt-4 space-y-4">
        {/* 상단 응원 / 완료 배너 */}
        <div
          className={`rounded-2xl border p-4 flex items-center gap-3 ${
            isCompleted
              ? 'bg-emerald-50 border-emerald-200'
              : 'bg-[#E6F4F1] border-[#CBE4DE]'
          }`}
        >
          <span
            className={`w-10 h-10 rounded-full bg-white flex items-center justify-center shrink-0 ${
              isCompleted ? 'text-emerald-600' : 'text-[#136F78]'
            }`}
          >
            {isCompleted ? (
              <CheckCircle2 className="w-5 h-5" />
            ) : (
              <Users className="w-5 h-5" />
            )}
          </span>
          <div>
            <p className="text-xs font-bold text-slate-900">
              {isCompleted
                ? '청소가 완료되었습니다!'
                : '함께하면 더 큰 변화를 만들 수 있어요!'}
            </p>
            <p className="text-[11px] text-slate-600 mt-0.5">
              {isCompleted
                ? '수호대원들의 참여로 현장 빗물받이 정비가 성공적으로 마무리되었습니다.'
                : '우리 동네를 함께 지켜줄 시민을 모집해요.'}
            </p>
          </div>
        </div>

        {/* 메인 카드 */}
        <div className="rounded-3xl bg-white border border-[#E2E8F0] overflow-hidden shadow-xs">
          <div className="aspect-[16/10] bg-slate-100">
            <img
              src={event.imageURL || DRAIN_IMAGES.danger}
              alt={event.title}
              className="w-full h-full object-cover"
            />
          </div>

          <div className="p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <h2 className="text-lg font-bold text-slate-900 leading-snug">{event.title}</h2>
              <div className="flex items-center gap-1.5 shrink-0">
                {isCompleted && (
                  <span className="px-2.5 py-0.5 rounded-md text-xs font-bold bg-emerald-600 text-white">
                    완료되었습니다
                  </span>
                )}
                <span
                  className={`px-2.5 py-0.5 rounded-md text-xs font-bold ${
                    event.riskLevel === '위험'
                      ? 'bg-red-50 text-red-600'
                      : event.riskLevel === '주의'
                        ? 'bg-amber-50 text-amber-700'
                        : 'bg-emerald-50 text-emerald-700'
                  }`}
                >
                  {event.riskLevel}
                </span>
              </div>
            </div>

            <div className="space-y-1.5 text-xs text-slate-600">
              <div className="flex items-center justify-between gap-2">
                <p className="flex items-center gap-2 min-w-0">
                  <MapPin className="w-4 h-4 text-[#136F78] shrink-0" />
                  <span className="truncate">{event.address}</span>
                </p>
                <button
                  type="button"
                  onClick={() =>
                    navigate(
                      `/map?mode=normal&tab=drain&focusEventId=${encodeURIComponent(event.eventId)}&lat=${event.lat}&lng=${event.lng}`,
                    )
                  }
                  className="px-2.5 py-1 rounded-lg bg-[#E6F4F1] hover:bg-[#D5ECE7] text-[#0F5961] text-[11px] font-bold whitespace-nowrap shrink-0 transition-colors"
                >
                  지도에서 보기
                </button>
              </div>
              <p className="flex items-center gap-2 tabular-nums">
                <Calendar className="w-4 h-4 text-[#136F78] shrink-0" />
                <span>
                  {event.date} {event.time}
                </span>
              </p>
              <p className="flex items-center gap-2 tabular-nums">
                <Users className="w-4 h-4 text-[#136F78] shrink-0" />
                <span>
                  <strong className="text-slate-900">
                    {participantIds.length} / {event.capacity}명
                  </strong>{' '}
                  {isCompleted ? (
                    <span className="font-bold text-emerald-700">· 완료되었습니다</span>
                  ) : isFull ? (
                    '모집 마감'
                  ) : (
                    '모집중'
                  )}
                </span>
              </p>
            </div>

            <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3.5 text-xs text-slate-700 leading-relaxed">
              {event.description}
            </div>

            <div className="space-y-2">
              {isCompleted ? (
                <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-3 flex items-center justify-center gap-2 text-xs font-bold text-emerald-700">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                  <span>완료되었습니다</span>
                </div>
              ) : (
                <>
                  {isJoined && (
                    <div className="rounded-xl bg-[#E6F4F1] border border-[#CBE4DE] px-3.5 py-2.5 flex items-center gap-2 text-xs font-semibold text-[#0F5961]">
                      <CheckCircle2 className="w-4 h-4 shrink-0 text-[#136F78]" />
                      <span>
                        {isAuthor
                          ? '모집 작성자(글쓴이)로 자동 참여 중입니다. 내 청소팀 활동에서도 확인할 수 있습니다.'
                          : '참여 신청이 완료되었습니다. 내 청소팀 활동에서도 확인할 수 있습니다.'}
                      </span>
                    </div>
                  )}

                  {!isAuthor && (
                    <button
                      type="button"
                      disabled={isTogglingJoin || (!isJoined && isFull)}
                      onClick={async () => {
                        setIsTogglingJoin(true);
                        try {
                          await toggleJoinCleanup({
                            ...event,
                            participantIds,
                            participantNames,
                          });
                        } catch (err: unknown) {
                          showToast(err instanceof Error ? err.message : '처리 실패', 'warning');
                        } finally {
                          setIsTogglingJoin(false);
                        }
                      }}
                      className={`w-full min-h-[48px] rounded-2xl text-sm font-semibold transition-colors disabled:opacity-65 ${
                        isJoined
                          ? 'bg-slate-900 hover:bg-slate-800 text-white'
                          : 'bg-[#136F78] hover:bg-[#0F5961] disabled:bg-slate-300 text-white'
                      }`}
                    >
                      {isTogglingJoin
                        ? isJoined
                          ? '참여 취소 처리 중...'
                          : '참여 신청 처리 중...'
                        : isJoined
                          ? '참여 신청 취소하기'
                          : isFull
                            ? '모집 마감'
                            : '참여 신청하기'}
                    </button>
                  )}

                  {(isJoined || isOwner) && !event.isSeed && (
                    <button
                      type="button"
                      onClick={() => setShowCertModal(true)}
                      className="w-full min-h-[44px] rounded-2xl bg-[#E6F4F1] hover:bg-[#D5ECE7] text-[#136F78] text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      청소 완료 전·후 사진 인증하기 (+100P)
                    </button>
                  )}
                </>
              )}

              {isOwner && (
                <div className={`grid gap-2 pt-1 ${isCompleted ? 'grid-cols-1' : 'grid-cols-2'}`}>
                  {!isCompleted && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditTitle(event.title);
                        setEditDate(event.date);
                        setEditTime(event.time);
                        setEditCapacity(event.capacity);
                        setEditDesc(event.description);
                        setIsEditing(true);
                      }}
                      className="min-h-[40px] rounded-xl border border-[#E2E8F0] text-xs font-semibold text-slate-700 inline-flex items-center justify-center gap-1"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      모집 수정
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleDelete()}
                    className="min-h-[40px] rounded-xl border border-red-200 text-xs font-semibold text-red-600 inline-flex items-center justify-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    모집 삭제
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* 함께하는 시민 목록 */}
        <section className="rounded-3xl bg-white border border-[#E2E8F0] p-5 space-y-3">
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="text-slate-900">함께하는 시민</span>
            <span className="text-[#136F78] tabular-nums">{participantNames.length}명</span>
          </div>
          <div className="flex flex-wrap gap-3">
            {participantNames.map((name, idx) => {
              const isParticipantAuthor = participantIds[idx] === event.userId;
              return (
                <div key={`${participantIds[idx] || idx}`} className="flex flex-col items-center gap-1 w-16">
                  <span className="w-11 h-11 rounded-full bg-[#E6F4F1] text-[#136F78] flex items-center justify-center">
                    <UserIcon className="w-5 h-5" />
                  </span>
                  <span className="text-[11px] font-medium text-slate-700 truncate w-full text-center">
                    {name}
                  </span>
                  {isParticipantAuthor && (
                    <span className="px-1.5 py-0.5 rounded bg-[#E6F4F1] text-[#0F5961] text-[10px] font-bold leading-none">
                      글쓴이
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </main>

      {/* 수정 모달 */}
      <AnimatePresence>
        {isEditing && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4">
            <div className="w-full max-w-md rounded-3xl bg-white p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900">청소팀 모집 수정</h3>
                <button type="button" onClick={() => setIsEditing(false)} className="p-1">
                  <X className="w-5 h-5 text-slate-500" />
                </button>
              </div>
              <form onSubmit={handleSaveEdit} className="space-y-3">
                <input
                  type="text"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-[#E2E8F0] px-3 text-xs"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    value={editDate}
                    onChange={(e) => setEditDate(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl border border-[#E2E8F0] px-3 text-xs"
                  />
                  <input
                    type="text"
                    required
                    value={editTime}
                    onChange={(e) => setEditTime(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl border border-[#E2E8F0] px-3 text-xs"
                  />
                </div>
                <textarea
                  rows={3}
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  className="w-full rounded-xl border border-[#E2E8F0] p-3 text-xs"
                />
                <button
                  type="submit"
                  className="w-full min-h-[44px] rounded-xl bg-[#136F78] text-white text-xs font-semibold"
                >
                  수정 저장하기
                </button>
              </form>
            </div>
          </div>
        )}
      </AnimatePresence>

      {/* 청소 인증 모달 */}
      <AnimatePresence>
        {showCertModal && (
          <CleanupCertModal
            defaultAddress={event.address}
            defaultLat={event.lat}
            defaultLng={event.lng}
            eventId={event.eventId}
            initialBeforeImage={event.imageURL}
            onClose={() => setShowCertModal(false)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
