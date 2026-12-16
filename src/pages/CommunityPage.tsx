import {
  Award,
  Bell,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  Heart,
  ImagePlus,
  MapPin,
  MessageCircle,
  Pencil,
  Plus,
  Search,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { AnimatePresence, motion } from 'motion/react';
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AddressSearchField } from '../components/AddressSearchField';
import { KakaoPostcodeModal, KakaoPostcodeSelection } from '../components/KakaoPostcodeModal';
import { useAppState } from '../context/AppStateContext';
import { SEED_COMMUNITY_COMMENTS } from '../data/seoulSeedData';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  createCommentDoc,
  deleteCommentDoc,
  ensureCommunityStarterPost,
  formatFirestoreTimestamp,
  normalizeCleanupParticipants,
  updateCommentDoc,
} from '../services/firestoreService';
import { CommunityCategory, CommunityPost, LatLng, PostComment } from '../types/suhodae';
import { uploadImageOrCompactDataUrl, validateAndCompressImage } from '../utils/imageUpload';
import { matchKoreanQuery } from '../utils/koreanSearch';

type CategoryFilter = '전체' | CommunityCategory;

const CATEGORY_TABS: Array<{ id: CategoryFilter; label: string }> = [
  { id: '전체', label: '전체' },
  { id: '청소팀 모집', label: '청소팀' },
  { id: '자유 소통', label: '자유소통' },
];

const POST_CATEGORIES: CommunityCategory[] = ['자유 소통', '청소팀 모집'];

function CommunitySkylineGraphic() {
  return (
    <svg aria-hidden="true" viewBox="0 0 88 54" className="w-20 h-12 text-sky-500/35 shrink-0" fill="none">
      <rect x="6" y="22" width="12" height="30" rx="2" fill="currentColor" />
      <rect x="22" y="10" width="16" height="42" rx="2" fill="currentColor" opacity="0.85" />
      <rect x="42" y="18" width="14" height="34" rx="2" fill="currentColor" opacity="0.65" />
      <rect x="60" y="6" width="18" height="46" rx="2" fill="currentColor" opacity="0.9" />
      <rect x="26" y="16" width="3" height="4" rx="0.5" fill="white" />
      <rect x="31" y="16" width="3" height="4" rx="0.5" fill="white" />
      <rect x="65" y="14" width="3" height="4" rx="0.5" fill="white" />
      <rect x="70" y="14" width="3" height="4" rx="0.5" fill="white" />
    </svg>
  );
}

export function CommunityPage() {
  const navigate = useNavigate();
  const {
    authUser,
    isVerifiedUser,
    userProfile,
    selectedDistrict,
    currentDong,
    isAutoLocation,
    userLocation,
    communityPosts,
    cleanupEvents,
    cleanupCertifications,
    unreadNotificationCount,
    createPost,
    createCleanupEvent,
    editPost,
    removePost,
    toggleLikePost,
    showToast,
  } = useAppState();

  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('전체');
  const [onlyMine, setOnlyMine] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Post Detail & Comment CRUD state
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentInput, setCommentInput] = useState('');
  const [commentSubmitting, setCommentSubmitting] = useState(false);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentText, setEditingCommentText] = useState('');

  const activeDefaultLocation =
    isAutoLocation && currentDong !== '위치 확인 중...' && currentDong !== '위치 확인 실패'
      ? `${selectedDistrict.name}${currentDong !== selectedDistrict.shortName ? ` ${currentDong}` : ''}`
      : !isAutoLocation
        ? selectedDistrict.name
        : userProfile?.region || '';

  // Create / Edit Post modal state
  const [isComposeOpen, setIsComposeOpen] = useState(false);
  const [editingPost, setEditingPost] = useState<CommunityPost | null>(null);
  const [formCategory, setFormCategory] = useState<CommunityCategory>('자유 소통');
  const [formTitle, setFormTitle] = useState('');
  const [formLocation, setFormLocation] = useState(activeDefaultLocation);
  const [formContent, setFormContent] = useState('');
  const [formImage, setFormImage] = useState('');
  const [formEventDate, setFormEventDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [formEventTime, setFormEventTime] = useState('14:00');
  const [formEventCapacity, setFormEventCapacity] = useState(5);
  const [formRiskLevel, setFormRiskLevel] = useState<'위험' | '주의' | '안전'>('주의');
  const [formEventCoords, setFormEventCoords] = useState<LatLng | null>(null);
  const [formEventDistrict, setFormEventDistrict] = useState('');
  const [isPostcodeOpen, setIsPostcodeOpen] = useState(false);
  const [postSubmitting, setPostSubmitting] = useState(false);

  const selectedPost = useMemo(
    () => communityPosts.find((p) => p.postId === selectedPostId) ?? null,
    [communityPosts, selectedPostId],
  );

  // Real-time comments listener for selected post
  useEffect(() => {
    if (!selectedPost) {
      setComments([]);
      return;
    }

    const fallbackStarterComments: PostComment[] = (
      SEED_COMMUNITY_COMMENTS[selectedPost.postId] || []
    ).map((c) => ({
      commentId: c.commentId,
      postId: selectedPost.postId,
      userId: 'seed-user',
      authorName: c.authorName,
      content: c.content,
      createdAt: c.createdAt,
      updatedAt: c.createdAt,
    }));

    if (!isVerifiedUser) {
      setComments(fallbackStarterComments);
      return;
    }

    if (selectedPost.postId.startsWith('seed-post-') && authUser) {
      void ensureCommunityStarterPost(selectedPost, authUser.uid).catch(() => {
        // Keep starter comments fallback
      });
    }

    setCommentsLoading(true);
    const q = query(collection(db, 'comments'), where('postId', '==', selectedPost.postId));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const items: PostComment[] = snap.docs
          .map((d) => {
            const raw = d.data();
            return {
              commentId: d.id,
              postId: raw.postId as string,
              userId: raw.userId as string,
              authorName: raw.authorName as string,
              content: raw.content as string,
              createdAt: formatFirestoreTimestamp(raw.createdAt),
              updatedAt: formatFirestoreTimestamp(raw.updatedAt),
              _sortMs: raw.createdAt?.toMillis?.() ?? 0,
            };
          })
          .sort((a, b) => a._sortMs - b._sortMs)
          .map(({ _sortMs: _, ...rest }) => rest);
        setComments(items.length > 0 ? items : fallbackStarterComments);
        setCommentsLoading(false);
      },
      (err) => {
        setComments(fallbackStarterComments);
        setCommentsLoading(false);
        handleFirestoreError(err, OperationType.LIST, 'comments');
      },
    );

    return () => unsub();
  }, [selectedPost, isVerifiedUser, authUser]);

  const filteredPosts = useMemo(() => {
    const q = searchQuery.trim();
    return communityPosts.filter((post) => {
      if (categoryFilter !== '전체' && post.category !== categoryFilter) return false;
      if (onlyMine && (post.postId.startsWith('seed-post-') || post.userId !== authUser?.uid)) {
        return false;
      }
      if (!q) return true;
      return (
        matchKoreanQuery(post.title, q) ||
        matchKoreanQuery(post.content, q) ||
        matchKoreanQuery(post.location, q) ||
        matchKoreanQuery(post.authorName, q)
      );
    });
  }, [communityPosts, categoryFilter, onlyMine, searchQuery, authUser?.uid]);

  const openCreateModal = () => {
    const initialCategory: CommunityCategory =
      categoryFilter !== '전체' ? categoryFilter : '자유 소통';
    setEditingPost(null);
    setFormCategory(initialCategory);
    setFormTitle('');
    setFormLocation(initialCategory === '청소팀 모집' ? activeDefaultLocation : '');
    setFormContent('');
    setFormImage('');
    setFormEventDate(new Date().toISOString().slice(0, 10));
    setFormEventTime('14:00');
    setFormEventCapacity(5);
    setFormRiskLevel('주의');
    setFormEventCoords(null);
    setFormEventDistrict('');
    setIsComposeOpen(true);
  };

  const openEditModal = (post: CommunityPost) => {
    setEditingPost(post);
    setFormCategory(post.category);
    setFormTitle(post.title);
    setFormLocation(post.location);
    setFormContent(post.content);
    setFormImage(post.imageURL || '');
    setIsComposeOpen(true);
  };

  const handlePickPostImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const processed = await validateAndCompressImage(file);
      setFormImage(processed.dataUrl);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : '이미지 처리에 실패했습니다.', 'warning');
    }
    e.target.value = '';
  };

  const handlePostSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (formTitle.trim().length < 2) {
      showToast('제목을 2자 이상 입력해 주세요.', 'warning');
      return;
    }
    if (!formContent.trim()) {
      showToast('내용을 입력해 주세요.', 'warning');
      return;
    }
    if (formCategory === '청소팀 모집' && !formLocation.trim()) {
      showToast('청소팀 모집은 상세 도로명 주소를 입력해 주세요.', 'warning');
      return;
    }

    setPostSubmitting(true);
    try {
      if (editingPost) {
        await editPost(editingPost.postId, {
          category: formCategory,
          title: formTitle.trim(),
          content: formContent.trim(),
          location:
            formCategory === '청소팀 모집'
              ? formLocation.trim() || '서울특별시'
              : formLocation.trim(),
        });
      } else {
        let finalImageUrl: string | undefined;
        if (formImage && authUser) {
          finalImageUrl = await uploadImageOrCompactDataUrl(
            authUser.uid,
            'community',
            `post-${Date.now()}`,
            formImage,
          );
        }
        if (formCategory === '청소팀 모집') {
          const locationText = formLocation.trim() || selectedDistrict.name || '서울특별시';
          let resolvedCoords =
            formEventCoords ||
            userLocation ||
            selectedDistrict.center || { lat: 37.5665, lng: 126.978 };
          let resolvedDistrict = formEventDistrict || selectedDistrict.name || '서울특별시';

          // If user typed a custom location without selecting via Kakao Postcode, resolve coordinates automatically
          if (!formEventCoords && formLocation.trim() && formLocation.trim() !== activeDefaultLocation) {
            let foundFromPlace = false;
            try {
              const coordParams = userLocation
                ? `&lat=${userLocation.lat}&lng=${userLocation.lng}`
                : '';
              const res = await fetch(
                `/api/search-place?query=${encodeURIComponent(locationText)}${coordParams}`,
                { signal: AbortSignal.timeout(2500) },
              );
              if (res.ok) {
                const data = (await res.json()) as {
                  documents?: Array<{
                    placeName: string;
                    addressName: string;
                    lat: number;
                    lng: number;
                  }>;
                };
                const top = data.documents?.[0];
                if (top && Number.isFinite(top.lat) && Number.isFinite(top.lng)) {
                  resolvedCoords = { lat: top.lat, lng: top.lng };
                  foundFromPlace = true;
                  const tokens = (top.addressName || '').split(' ').filter(Boolean);
                  if (tokens.length >= 2) {
                    resolvedDistrict = `${tokens[0]} ${tokens[1]}`;
                  }
                }
              }
            } catch {
              // Try geocode-address fallback
            }
            if (!foundFromPlace) {
              try {
                const geoRes = await fetch(
                  `/api/geocode-address?address=${encodeURIComponent(locationText)}`,
                  { signal: AbortSignal.timeout(3500) },
                );
                if (geoRes.ok) {
                  const geo = (await geoRes.json()) as { lat: number | null; lng: number | null };
                  if (typeof geo.lat === 'number' && typeof geo.lng === 'number') {
                    resolvedCoords = { lat: geo.lat, lng: geo.lng };
                  }
                }
              } catch {
                // Keep GPS/district fallback coords
              }
            }
          }

          const coords = resolvedCoords;
          const dateValue = formEventDate || new Date().toISOString().slice(0, 10);
          const timeValue = formEventTime || '14:00';
          const authorDisplayName =
            userProfile?.displayName?.trim() ||
            authUser?.displayName?.trim() ||
            authUser?.email?.split('@')[0]?.trim() ||
            '수호대원';
          const { eventId } = await createCleanupEvent({
            title: formTitle.trim(),
            district: resolvedDistrict,
            address: locationText,
            lat: coords.lat,
            lng: coords.lng,
            date: dateValue,
            time: timeValue,
            capacity: formEventCapacity,
            description: formContent.trim(),
            imageURL: finalImageUrl,
            riskLevel: formRiskLevel,
          });
          setIsComposeOpen(false);
          navigate(`/cleanup/${eventId}`, {
            state: {
              createdEvent: {
                eventId,
                userId: authUser?.uid || '',
                authorName: authorDisplayName,
                title: formTitle.trim(),
                district: resolvedDistrict,
                address: locationText,
                lat: coords.lat,
                lng: coords.lng,
                date: dateValue,
                time: timeValue,
                capacity: formEventCapacity,
                participantIds: authUser ? [authUser.uid] : [],
                participantNames: [authorDisplayName],
                description: formContent.trim(),
                imageURL: finalImageUrl,
                riskLevel: formRiskLevel,
                status: 'recruiting',
                createdAt: '방금 전',
                updatedAt: '방금 전',
              },
            },
          });
          return;
        }
        await createPost({
          category: formCategory,
          title: formTitle.trim(),
          content: formContent.trim(),
          location: formLocation.trim(),
          imageURL: finalImageUrl,
        });
      }
      setIsComposeOpen(false);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : '저장에 실패했습니다.', 'warning');
    } finally {
      setPostSubmitting(false);
    }
  };

  const handleDeletePost = async (post: CommunityPost) => {
    if (post.isSeed) return;
    try {
      await removePost(post.postId);
      if (selectedPostId === post.postId) {
        setSelectedPostId(null);
      }
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : '삭제에 실패했습니다.', 'warning');
    }
  };

  const handleCreateComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPost) return;
    if (!authUser || !isVerifiedUser) {
      showToast('로그인 후 댓글을 작성할 수 있습니다.', 'warning');
      return;
    }
    if (!commentInput.trim()) return;

    const commenterName =
      userProfile?.displayName?.trim() ||
      authUser.displayName?.trim() ||
      authUser.email?.split('@')[0]?.trim() ||
      '수호대원';

    setCommentSubmitting(true);
    try {
      await createCommentDoc({
        postId: selectedPost.postId,
        uid: authUser.uid,
        authorName: commenterName,
        content: commentInput.trim(),
        starterPost: selectedPost,
      });
      setCommentInput('');
      showToast('댓글이 등록되었습니다.', 'success');
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : '댓글 등록에 실패했습니다.', 'warning');
    } finally {
      setCommentSubmitting(false);
    }
  };

  const handleSaveCommentEdit = async (commentId: string) => {
    if (!editingCommentText.trim()) return;
    try {
      await updateCommentDoc(commentId, editingCommentText.trim());
      setEditingCommentId(null);
      setEditingCommentText('');
      showToast('댓글이 수정되었습니다.', 'success');
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : '댓글 수정에 실패했습니다.', 'warning');
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    if (!selectedPost) return;
    try {
      await deleteCommentDoc(selectedPost.postId, commentId);
      showToast('댓글이 삭제되었습니다.', 'info');
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : '댓글 삭제에 실패했습니다.', 'warning');
    }
  };

  return (
    <div className="min-h-dvh bg-[#F8FAFC] pb-28">
      {/* 상단 고정 헤더 */}
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-[#E2E8F0]">
        <div className="max-w-lg mx-auto md:max-w-3xl px-4 h-14 flex items-center justify-between">
          <button
            type="button"
            onClick={() => navigate('/home')}
            aria-label="홈으로 돌아가기"
            className="min-w-[40px] min-h-[40px] -ml-2 rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-700"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <h1 className="text-base font-bold text-slate-900">커뮤니티</h1>
          <button
            type="button"
            onClick={() => navigate('/notifications')}
            aria-label="알림 센터"
            className="relative min-w-[40px] min-h-[40px] -mr-2 rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-700"
          >
            <Bell className="w-5 h-5" />
            {unreadNotificationCount > 0 && (
              <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-red-500 ring-2 ring-white" />
            )}
          </button>
        </div>
      </header>

      <div className="max-w-lg mx-auto md:max-w-3xl px-4 pt-4 space-y-4">
        {/* 수호대 커뮤니티 배너 */}
        <section className="rounded-3xl bg-gradient-to-r from-[#E6F4F1] via-[#E8F5FA] to-[#DCF0F7] border border-[#CBE4DE] px-5 py-4 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900 tracking-tight">수호대 커뮤니티</h2>
            <p className="text-xs sm:text-sm text-slate-600 mt-1">우리 동네 문제를 함께 해결해요.</p>
          </div>
          <CommunitySkylineGraphic />
        </section>

        {/* 검색 & 내 글만 보기 */}
        <div className="flex items-center gap-2">
          <div className="flex-1 flex items-center gap-2 rounded-xl bg-white border border-[#E2E8F0] px-3 min-h-[42px] focus-within:border-[#136F78]">
            <Search className="w-4 h-4 text-slate-400 shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="제목, 동네, 작성자 검색"
              className="w-full bg-transparent text-xs sm:text-sm text-slate-900 focus:outline-none placeholder:text-slate-400"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setOnlyMine((v) => !v)}
            className={`min-h-[42px] px-3 rounded-xl text-xs font-semibold border whitespace-nowrap shrink-0 transition-colors ${
              onlyMine
                ? 'bg-[#1E293B] text-white border-[#1E293B]'
                : 'bg-white text-slate-600 border-[#E2E8F0] hover:border-slate-300'
            }`}
          >
            내 글만
          </button>
        </div>

        {/* 카테고리 필터 */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {CATEGORY_TABS.map((tab) => {
            const active = categoryFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategoryFilter(tab.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-[#0284C7] text-white shadow-xs'
                    : 'bg-white text-slate-600 border border-[#E2E8F0] hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* 게시글 목록 */}
        <div className="space-y-3">
          {filteredPosts.length === 0 ? (
            <div className="rounded-3xl bg-white border border-[#E2E8F0] p-8 text-center space-y-3">
              <p className="text-sm font-bold text-slate-900">조건에 맞는 게시글이 없습니다</p>
              <p className="text-xs text-slate-500">
                우리 동네 빗물받이 상태나 청소 후기를 첫 번째로 공유해 보세요.
              </p>
              <button
                type="button"
                onClick={openCreateModal}
                className="min-h-[42px] px-4 rounded-xl bg-[#136F78] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                새 글 작성하기
              </button>
            </div>
          ) : (
            filteredPosts.map((post) => {
              const linkedEvent = post.linkedEventId
                ? cleanupEvents.find((e) => e.eventId === post.linkedEventId)
                : post.category === '청소팀 모집'
                  ? cleanupEvents.find((e) => e.userId === post.userId && e.title === post.title)
                  : undefined;
              const targetEventId =
                linkedEvent?.eventId ||
                post.linkedEventId ||
                (post.category === '청소팀 모집' ? `post-${post.postId}` : undefined);
              const normalizedParticipants = normalizeCleanupParticipants({
                userId: linkedEvent?.userId || post.userId,
                authorName: linkedEvent?.authorName || post.authorName,
                participantIds: linkedEvent?.participantIds,
                participantNames: linkedEvent?.participantNames,
              });
              const isStarterPost = post.postId.startsWith('seed-post-');
              const isAuthorPost = Boolean(!isStarterPost && authUser && post.userId === authUser.uid);
              const isJoinedEvent = Boolean(
                authUser &&
                  (normalizedParticipants.participantIds.includes(authUser.uid) || isAuthorPost),
              );
              const handleOpenPostTarget = () => {
                if (targetEventId) {
                  navigate(`/cleanup/${targetEventId}`);
                } else {
                  setSelectedPostId(post.postId);
                }
              };
              const isLiked = authUser ? post.likedBy.includes(authUser.uid) : false;
              const isMine = !post.isSeed && !isStarterPost && authUser?.uid === post.userId;

              const categoryTagStyle =
                post.category === '청소팀 모집' ? 'text-[#0284C7]' : 'text-[#136F78]';

              if (post.category === '청소팀 모집') {
                const participantCount = normalizedParticipants.participantIds.length;
                const participantNames = normalizedParticipants.participantNames;
                const organizerId = linkedEvent?.userId || post.userId;
                const capacity = linkedEvent ? linkedEvent.capacity : 5;
                const riskLevel = linkedEvent?.riskLevel || '주의';
                const eventDate = linkedEvent?.date || post.createdAt;
                const eventTime = linkedEvent?.time || '14:00';
                const eventAddress = linkedEvent?.address || post.location;
                const isFull = participantCount >= capacity;
                const isCompleted = Boolean(
                  linkedEvent?.status === 'completed' ||
                    (targetEventId &&
                      cleanupCertifications.some((c) => c.eventId === targetEventId)),
                );

                return (
                  <article
                    key={post.postId}
                    onClick={handleOpenPostTarget}
                    className={`rounded-3xl bg-white border overflow-hidden shadow-xs transition-colors cursor-pointer ${
                      isCompleted
                        ? 'border-emerald-200 hover:border-emerald-400'
                        : 'border-[#CBE4DE] hover:border-[#136F78]'
                    }`}
                  >
                    {/* 청소팀 모집 상단 배너 */}
                    <div
                      className={`px-3.5 py-2 flex items-center justify-between gap-2 border-b ${
                        isCompleted
                          ? 'bg-emerald-50 border-emerald-200'
                          : 'bg-[#E6F4F1] border-[#CBE4DE]'
                      }`}
                    >
                      <div
                        className={`flex items-center gap-1.5 text-[11px] font-bold min-w-0 ${
                          isCompleted ? 'text-emerald-800' : 'text-[#0F5961]'
                        }`}
                      >
                        {isCompleted ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        ) : (
                          <Users className="w-3.5 h-3.5 text-[#136F78] shrink-0" />
                        )}
                        <span className="truncate">
                          {isCompleted
                            ? '청소팀 활동 · 완료되었습니다!'
                            : '청소팀 모집 · 함께하면 더 큰 변화를 만들 수 있어요!'}
                        </span>
                      </div>
                      {isCompleted ? (
                        <span className="px-2 py-0.5 rounded-md text-[11px] font-bold shrink-0 bg-emerald-600 text-white">
                          완료되었습니다
                        </span>
                      ) : (
                        <span
                          className={`px-2 py-0.5 rounded-md text-[11px] font-bold shrink-0 ${
                            riskLevel === '위험'
                              ? 'bg-red-50 text-red-600'
                              : riskLevel === '주의'
                                ? 'bg-amber-50 text-amber-700'
                                : 'bg-emerald-50 text-emerald-700'
                          }`}
                        >
                          {riskLevel}
                        </span>
                      )}
                    </div>

                    {post.imageURL && (
                      <div className="h-36 sm:h-40 bg-slate-100 border-b border-slate-100 overflow-hidden">
                        <img
                          src={post.imageURL}
                          alt={post.title}
                          className="w-full h-full object-cover"
                        />
                      </div>
                    )}

                    <div className="p-3.5 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="text-sm sm:text-base font-bold text-slate-900 leading-snug">
                          {post.title}
                        </h3>
                        {isMine && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openEditModal(post);
                              }}
                              aria-label="게시글 수정"
                              className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleDeletePost(post);
                              }}
                              aria-label="게시글 삭제"
                              className="p-1 text-slate-400 hover:text-red-600 rounded-lg"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="space-y-1 text-xs text-slate-600">
                        <p className="flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-[#136F78] shrink-0" />
                          <span className="truncate">{eventAddress}</span>
                        </p>
                        <p className="flex items-center gap-1.5 tabular-nums">
                          <Calendar className="w-3.5 h-3.5 text-[#136F78] shrink-0" />
                          <span>
                            {eventDate} {eventTime}
                          </span>
                        </p>
                        <p className="flex items-center gap-1.5 tabular-nums flex-wrap">
                          <Users className="w-3.5 h-3.5 text-[#136F78] shrink-0" />
                          <span>
                            <strong className="text-slate-900">
                              {participantCount} / {capacity}명
                            </strong>{' '}
                            {isCompleted ? (
                              <span className="font-bold text-emerald-700">· 완료되었습니다</span>
                            ) : isFull ? (
                              '모집 마감'
                            ) : (
                              '모집중'
                            )}
                          </span>
                          {isJoinedEvent && (
                            <span
                              className={`ml-1 px-2 py-0.5 rounded-md border text-[11px] font-bold ${
                                isCompleted
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                  : 'bg-[#E6F4F1] border-[#CBE4DE] text-[#0F5961]'
                              }`}
                            >
                              {isCompleted
                                ? '활동 완료'
                                : isAuthorPost
                                  ? '글쓴이 참여 중'
                                  : '참여 신청 완료'}
                            </span>
                          )}
                        </p>
                        {participantNames.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] font-semibold text-slate-500">참여</span>
                            {participantNames.slice(0, 4).map((name, idx) => {
                              const isAuthorChip =
                                normalizedParticipants.participantIds[idx] === organizerId;
                              return (
                                <span
                                  key={`${post.postId}-participant-${idx}`}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F8FAFC] border border-[#E2E8F0] text-[11px] font-medium text-slate-700"
                                >
                                  <span>{name}</span>
                                  {isAuthorChip && (
                                    <span className="text-[10px] font-bold text-[#136F78]">
                                      글쓴이
                                    </span>
                                  )}
                                </span>
                              );
                            })}
                            {participantNames.length > 4 && (
                              <span className="text-[11px] font-semibold text-slate-500">
                                외 {participantNames.length - 4}명
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      <p className="rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] px-2.5 py-2 text-xs text-slate-700 leading-snug line-clamp-1">
                        {post.content}
                      </p>

                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenPostTarget();
                          }}
                          className={`flex-1 min-h-[38px] rounded-xl text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                            isCompleted
                              ? 'bg-emerald-600 hover:bg-emerald-700'
                              : 'bg-[#136F78] hover:bg-[#0F5961]'
                          }`}
                        >
                          {isCompleted ? (
                            <CheckCircle2 className="w-4 h-4" />
                          ) : (
                            <Users className="w-4 h-4" />
                          )}
                          {isCompleted
                            ? '완료되었습니다 · 상세 보기'
                            : isJoinedEvent
                              ? '모집 상세 · 청소 인증하기'
                              : '청소팀 모집 페이지 보기'}
                        </button>

                        {linkedEvent && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              navigate(
                                `/map?mode=normal&tab=drain&focusEventId=${encodeURIComponent(linkedEvent.eventId)}&lat=${linkedEvent.lat}&lng=${linkedEvent.lng}`,
                              );
                            }}
                            aria-label="빗물받이 지도에서 위치 보기"
                            className="min-h-[38px] px-2.5 rounded-xl border border-[#CBE4DE] bg-[#F0F9F8] hover:bg-[#E6F4F1] text-[#0F5961] text-xs font-semibold inline-flex items-center gap-1 shrink-0 transition-colors"
                          >
                            <MapPin className="w-3.5 h-3.5" />
                            <span>지도</span>
                          </button>
                        )}

                        <div className="flex items-center gap-3 shrink-0 text-xs text-slate-500">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedPostId(post.postId);
                            }}
                            className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-800 tabular-nums"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>{post.commentCount}</span>
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void toggleLikePost(post);
                            }}
                            className={`inline-flex items-center gap-1 tabular-nums transition-colors ${
                              isLiked ? 'text-red-500 font-semibold' : 'text-slate-500 hover:text-red-500'
                            }`}
                          >
                            <Heart className="w-3.5 h-3.5" fill={isLiked ? 'currentColor' : 'none'} />
                            <span>{post.likesCount}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              }

              return (
                <article
                  key={post.postId}
                  onClick={handleOpenPostTarget}
                  className="rounded-2xl bg-white border border-[#E2E8F0] p-4 shadow-xs hover:border-[#136F78]/45 transition-colors cursor-pointer"
                >
                  <div className="flex items-start gap-3.5">
                    {/* 좌측 썸네일 */}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleOpenPostTarget();
                      }}
                      className="w-12 h-12 rounded-2xl overflow-hidden bg-[#F1F5F9] border border-[#E2E8F0] shrink-0 flex items-center justify-center"
                    >
                      {post.imageURL ? (
                        <img
                          src={post.imageURL}
                          alt={post.title}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Users className="w-5 h-5 text-[#136F78]" />
                      )}
                    </button>

                    {/* 본문 영역 */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenPostTarget();
                          }}
                          className="text-left min-w-0 flex-1"
                        >
                          <h3 className="text-sm font-bold text-slate-900 leading-snug line-clamp-1">
                            <span className={`mr-1 ${categoryTagStyle}`}>
                              [{post.category}]
                            </span>
                            {post.title}
                          </h3>
                        </button>

                        {isMine && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openEditModal(post);
                              }}
                              aria-label="게시글 수정"
                              className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleDeletePost(post);
                              }}
                              aria-label="게시글 삭제"
                              className="p-1 text-slate-400 hover:text-red-600 rounded-lg"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      {/* 위치 + 상태 칩 */}
                      {(post.location.trim() || post.pointsBadge) && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px]">
                          {post.location.trim() && (
                            <span className="inline-flex items-center gap-1 text-slate-500">
                              <MapPin className="w-3 h-3 shrink-0" />
                              <span className="truncate max-w-[140px]">{post.location}</span>
                            </span>
                          )}

                          {post.pointsBadge && (
                            <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-700 font-bold tabular-nums inline-flex items-center gap-0.5">
                              <Award className="w-3 h-3" />+{post.pointsBadge}P
                            </span>
                          )}
                        </div>
                      )}

                      {/* 내용 미리보기 */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenPostTarget();
                        }}
                        className="mt-2 block text-left w-full"
                      >
                        <p className="text-xs text-slate-600 leading-relaxed line-clamp-2">
                          {post.content}
                        </p>
                      </button>

                      {/* 하단 메타 / 좋아요 / 댓글 */}
                      <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2 text-xs text-slate-500">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="truncate">
                            {post.authorName} · {post.createdAt}
                          </span>
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedPostId(post.postId);
                            }}
                            className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-800 tabular-nums"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>{post.commentCount}</span>
                          </button>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void toggleLikePost(post);
                            }}
                            className={`inline-flex items-center gap-1 tabular-nums transition-colors ${
                              isLiked ? 'text-red-500 font-semibold' : 'text-slate-500 hover:text-red-500'
                            }`}
                          >
                            <Heart className="w-3.5 h-3.5" fill={isLiked ? 'currentColor' : 'none'} />
                            <span>{post.likesCount}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </div>
      </div>

      {/* 글쓰기 플로팅 버튼 */}
      <button
        type="button"
        onClick={openCreateModal}
        aria-label="커뮤니티 글 작성"
        className="fixed bottom-24 right-4 md:right-[max(1.5rem,calc(50%-24rem))] z-30 w-13 h-13 rounded-full bg-[#136F78] hover:bg-[#0F5961] text-white shadow-lg flex items-center justify-center active:scale-95 transition-transform"
      >
        <Pencil className="w-5 h-5" />
      </button>

      {/* 게시글 상세 + 실시간 댓글 CRUD 모달 */}
      <AnimatePresence>
        {selectedPost && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 backdrop-blur-xs p-0 sm:p-4"
          >
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 24 }}
              className="w-full max-w-lg max-h-[88dvh] bg-white rounded-t-3xl sm:rounded-3xl border border-[#E2E8F0] shadow-2xl flex flex-col overflow-hidden"
            >
              <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[11px] font-bold text-[#136F78]">{selectedPost.category}</span>
                  <h3 className="text-base font-bold text-slate-900 truncate">{selectedPost.title}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPostId(null);
                    setEditingCommentId(null);
                  }}
                  aria-label="닫기"
                  className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                  <span>
                    <strong className="text-slate-900">{selectedPost.authorName}</strong> ·{' '}
                    {selectedPost.createdAt}
                  </span>
                  {selectedPost.location.trim() && (
                    <span className="inline-flex items-center gap-1 min-w-0 truncate">
                      <MapPin className="w-3.5 h-3.5 text-[#136F78] shrink-0" />
                      <span className="truncate">{selectedPost.location}</span>
                    </span>
                  )}
                </div>

                {selectedPost.imageURL && (
                  <div className="rounded-2xl overflow-hidden border border-[#E2E8F0] aspect-[16/10] bg-slate-100">
                    <img
                      src={selectedPost.imageURL}
                      alt={selectedPost.title}
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}

                <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">
                  {selectedPost.content}
                </p>

                {(selectedPost.linkedEventId || selectedPost.category === '청소팀 모집') &&
                  (() => {
                    const selectedTargetId =
                      selectedPost.linkedEventId || `post-${selectedPost.postId}`;
                    const selectedLinked = cleanupEvents.find(
                      (e) =>
                        e.eventId === selectedTargetId ||
                        (selectedPost.category === '청소팀 모집' &&
                          e.userId === selectedPost.userId &&
                          e.title === selectedPost.title),
                    );
                    const isSelectedCompleted = Boolean(
                      selectedLinked?.status === 'completed' ||
                        cleanupCertifications.some(
                          (c) => c.eventId === (selectedLinked?.eventId || selectedTargetId),
                        ),
                    );
                    return (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedPostId(null);
                          navigate(`/cleanup/${selectedLinked?.eventId || selectedTargetId}`);
                        }}
                        className={`w-full min-h-[44px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border ${
                          isSelectedCompleted
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-[#E6F4F1] text-[#0F5961] border-[#CBE4DE]'
                        }`}
                      >
                        {isSelectedCompleted ? (
                          <CheckCircle2 className="w-4 h-4" />
                        ) : (
                          <Users className="w-4 h-4" />
                        )}
                        {isSelectedCompleted
                          ? '완료되었습니다 · 상세 보기'
                          : '청소팀 모집 페이지로 이동하기'}
                      </button>
                    );
                  })()}

                <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => toggleLikePost(selectedPost)}
                    className={`min-h-[38px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 ${
                      authUser && selectedPost.likedBy.includes(authUser.uid)
                        ? 'bg-red-50 border-red-200 text-red-600'
                        : 'bg-white border-slate-200 text-slate-600'
                    }`}
                  >
                    <Heart
                      className="w-4 h-4"
                      fill={
                        authUser && selectedPost.likedBy.includes(authUser.uid)
                          ? 'currentColor'
                          : 'none'
                      }
                    />
                    공감해요 ({selectedPost.likesCount})
                  </button>

                  {!selectedPost.isSeed &&
                    !selectedPost.postId.startsWith('seed-post-') &&
                    authUser?.uid === selectedPost.userId && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedPostId(null);
                          openEditModal(selectedPost);
                        }}
                        className="text-xs font-semibold text-slate-600 hover:text-slate-900"
                      >
                        수정
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeletePost(selectedPost)}
                        className="text-xs font-semibold text-red-600 hover:text-red-700"
                      >
                        삭제
                      </button>
                    </div>
                  )}
                </div>

                {/* 댓글 목록 */}
                <div className="pt-3 border-t border-slate-100 space-y-3">
                  <p className="text-xs font-bold text-slate-900">
                    댓글 ({commentsLoading ? selectedPost.commentCount : comments.length})
                  </p>

                  {commentsLoading ? (
                    <p className="text-xs text-slate-400">댓글을 불러오는 중...</p>
                  ) : comments.length === 0 ? (
                    <p className="text-xs text-slate-500 py-2">
                      아직 댓글이 없습니다. 첫 번째 응원이나 현장 정보를 남겨보세요!
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {comments.map((cmt) => {
                        const isCommentMine =
                          !cmt.commentId.startsWith('seed-cmt-') && authUser?.uid === cmt.userId;
                        const isEditing = editingCommentId === cmt.commentId;
                        return (
                          <div
                            key={cmt.commentId}
                            className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3 space-y-1.5"
                          >
                            <div className="flex items-center justify-between text-[11px] text-slate-500">
                              <span className="font-bold text-slate-900">{cmt.authorName}</span>
                              <span>{cmt.createdAt}</span>
                            </div>

                            {isEditing ? (
                              <div className="flex items-center gap-2 mt-1">
                                <input
                                  type="text"
                                  value={editingCommentText}
                                  onChange={(e) => setEditingCommentText(e.target.value)}
                                  className="flex-1 rounded-lg bg-white border border-slate-300 px-2.5 py-1.5 text-xs focus:outline-none focus:border-[#136F78]"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleSaveCommentEdit(cmt.commentId)}
                                  className="px-2.5 py-1.5 rounded-lg bg-[#136F78] text-white text-[11px] font-semibold"
                                >
                                  저장
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingCommentId(null)}
                                  className="px-2 py-1.5 rounded-lg text-slate-500 text-[11px]"
                                >
                                  취소
                                </button>
                              </div>
                            ) : (
                              <p className="text-xs text-slate-700 leading-relaxed">{cmt.content}</p>
                            )}

                            {isCommentMine && !isEditing && (
                              <div className="flex items-center justify-end gap-2 pt-0.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingCommentId(cmt.commentId);
                                    setEditingCommentText(cmt.content);
                                  }}
                                  className="text-[11px] font-semibold text-slate-500 hover:text-slate-900"
                                >
                                  수정
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteComment(cmt.commentId)}
                                  className="text-[11px] font-semibold text-red-600 hover:text-red-700"
                                >
                                  삭제
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* 댓글 입력바 */}
              <form
                onSubmit={handleCreateComment}
                className="px-4 py-3 border-t border-slate-100 bg-white flex items-center gap-2"
              >
                  <input
                    type="text"
                    value={commentInput}
                    onChange={(e) => setCommentInput(e.target.value)}
                    placeholder="댓글을 입력해 주세요..."
                    maxLength={400}
                    className="flex-1 min-h-[42px] rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] px-3 text-xs text-slate-900 focus:outline-none focus:border-[#136F78]"
                  />
                  <button
                    type="submit"
                    disabled={commentSubmitting || !commentInput.trim()}
                    aria-label="댓글 등록"
                    className="min-w-[44px] min-h-[42px] rounded-xl bg-[#136F78] hover:bg-[#0F5961] text-white flex items-center justify-center disabled:opacity-50"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 게시글 작성 / 수정 모달 */}
      <AnimatePresence>
        {isComposeOpen && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 backdrop-blur-xs p-0 sm:p-4"
          >
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 24 }}
              className="w-full max-w-md max-h-[90dvh] bg-white rounded-t-3xl sm:rounded-3xl border border-[#E2E8F0] shadow-2xl flex flex-col overflow-hidden"
            >
              <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900">
                  {editingPost
                    ? '게시글 수정'
                    : formCategory === '청소팀 모집'
                      ? '청소팀 모집 작성'
                      : '커뮤니티 새 글 쓰기'}
                </h3>
                <button
                  type="button"
                  onClick={() => setIsComposeOpen(false)}
                  aria-label="닫기"
                  className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handlePostSubmit} className="p-5 space-y-3.5 overflow-y-auto">
                <div>
                  <label className="text-xs font-semibold text-slate-700">카테고리</label>
                  <div className="grid grid-cols-2 gap-1.5 mt-1.5">
                    {POST_CATEGORIES.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => {
                          setFormCategory(cat);
                          if (!editingPost) {
                            if (cat === '청소팀 모집' && !formLocation.trim()) {
                              setFormLocation(activeDefaultLocation);
                            } else if (cat === '자유 소통' && formLocation === activeDefaultLocation) {
                              setFormLocation('');
                            }
                          }
                        }}
                        className={`min-h-[38px] rounded-xl text-xs font-semibold border transition-colors ${
                          formCategory === cat
                            ? 'bg-[#136F78] text-white border-[#136F78]'
                            : 'bg-white text-slate-700 border-[#E2E8F0]'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>

                {!editingPost && formCategory === '청소팀 모집' && (
                  <div className="rounded-2xl bg-[#E6F4F1] border border-[#CBE4DE] px-3.5 py-2.5 flex items-center gap-2.5">
                    <Users className="w-4 h-4 text-[#136F78] shrink-0" />
                    <p className="text-[11px] font-medium text-[#0F5961] leading-snug">
                      등록 즉시 참여 신청·인원 확인·청소 인증(+100P)이 가능한 청소팀 모집 페이지 형식으로 생성됩니다.
                    </p>
                  </div>
                )}

                <div>
                  <label className="text-xs font-semibold text-slate-700">
                    {formCategory === '청소팀 모집' ? '모집 제목' : '제목'}
                  </label>
                  <input
                    type="text"
                    required
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    placeholder={
                      formCategory === '청소팀 모집'
                        ? '예: 역삼동 123-4 빗물받이 청소팀'
                        : '제목을 입력하세요'
                    }
                    maxLength={120}
                    className="mt-1 w-full min-h-[42px] rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] px-3 text-sm focus:outline-none focus:border-[#136F78]"
                  />
                </div>

                <AddressSearchField
                  id="community-post-address"
                  label={
                    formCategory === '청소팀 모집'
                      ? '상세 도로명 주소'
                      : '상세 도로명 주소 (선택)'
                  }
                  required={formCategory === '청소팀 모집'}
                  placeholder={
                    formCategory === '청소팀 모집'
                      ? "우측 '주소 검색'을 통해 찾으시거나 직접 입력하세요"
                      : "선택사항 — 필요 시 '주소 검색' 또는 직접 입력하세요"
                  }
                  value={formLocation}
                  onChange={(val) => {
                    setFormLocation(val);
                    setFormEventCoords(null);
                    setFormEventDistrict('');
                  }}
                  onOpenPostcode={() => setIsPostcodeOpen(true)}
                  helperRight={
                    !editingPost && formCategory === '청소팀 모집' && formEventCoords ? (
                      <span className="text-[11px] font-semibold text-[#136F78]">
                        지도 좌표 지정됨
                      </span>
                    ) : undefined
                  }
                />

                {!editingPost && formCategory === '청소팀 모집' && (
                  <div className="rounded-2xl bg-[#F0F9F8] border border-[#CBE4DE] p-3.5 space-y-3">
                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          모집 날짜
                        </label>
                        <input
                          type="date"
                          required
                          value={formEventDate}
                          onChange={(e) => setFormEventDate(e.target.value)}
                          className="w-full min-h-[38px] rounded-xl bg-white border border-[#E2E8F0] px-2.5 text-xs focus:outline-none focus:border-[#136F78]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          집결 시간
                        </label>
                        <input
                          type="time"
                          required
                          value={formEventTime}
                          onChange={(e) => setFormEventTime(e.target.value)}
                          className="w-full min-h-[38px] rounded-xl bg-white border border-[#E2E8F0] px-2.5 text-xs focus:outline-none focus:border-[#136F78]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        현장 위험도
                      </label>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(['위험', '주의', '안전'] as const).map((lvl) => (
                          <button
                            key={lvl}
                            type="button"
                            onClick={() => setFormRiskLevel(lvl)}
                            className={`min-h-[34px] rounded-xl text-xs font-semibold border transition-colors ${
                              formRiskLevel === lvl
                                ? lvl === '위험'
                                  ? 'bg-red-600 text-white border-red-600'
                                  : lvl === '주의'
                                    ? 'bg-amber-600 text-white border-amber-600'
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
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        모집 정원 ({formEventCapacity}명)
                      </label>
                      <input
                        type="range"
                        min={2}
                        max={15}
                        value={formEventCapacity}
                        onChange={(e) => setFormEventCapacity(Number(e.target.value))}
                        className="w-full accent-[#136F78]"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label className="text-xs font-semibold text-slate-700">내용</label>
                  <textarea
                    rows={4}
                    required
                    value={formContent}
                    onChange={(e) => setFormContent(e.target.value)}
                    placeholder="우리 동네 빗물받이 상태, 침수 예방 팁, 청소 모임 안내 등을 공유해 주세요."
                    maxLength={1000}
                    className="mt-1 w-full rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] p-3 text-sm focus:outline-none focus:border-[#136F78]"
                  />
                </div>

                {!editingPost && (
                  <div>
                    <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                      현장 사진 (선택)
                    </label>
                    {formImage ? (
                      <div className="relative rounded-2xl overflow-hidden border border-[#E2E8F0] h-36">
                        <img src={formImage} alt="첨부 사진" className="w-full h-full object-cover" />
                        <button
                          type="button"
                          onClick={() => setFormImage('')}
                          className="absolute top-2 right-2 w-7 h-7 rounded-full bg-slate-950/70 text-white flex items-center justify-center"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <label className="min-h-[44px] px-4 rounded-xl border border-dashed border-slate-300 bg-[#F8FAFC] flex items-center justify-center gap-2 text-xs font-semibold text-slate-600 cursor-pointer hover:border-[#136F78]">
                        <ImagePlus className="w-4 h-4 text-[#136F78]" />
                        사진 첨부하기
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          onChange={handlePickPostImage}
                          className="hidden"
                        />
                      </label>
                    )}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={postSubmitting}
                  className="w-full min-h-[48px] rounded-2xl bg-[#136F78] hover:bg-[#0F5961] text-white text-sm font-semibold transition-colors disabled:opacity-60"
                >
                  {postSubmitting
                    ? '저장 중...'
                    : editingPost
                      ? '수정 완료'
                      : formCategory === '청소팀 모집'
                        ? '청소팀 모집 등록하기'
                        : '게시글 등록하기'}
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 카카오 우편번호 API 모달 */}
      <KakaoPostcodeModal
        isOpen={isPostcodeOpen}
        onClose={() => setIsPostcodeOpen(false)}
        title={formCategory === '청소팀 모집' ? '청소팀 모집 주소 검색' : '상세 도로명 주소 검색'}
        onSelect={(sel: KakaoPostcodeSelection) => {
          setFormLocation(sel.address);
          setFormEventDistrict(sel.district);
          if (sel.lat !== null && sel.lng !== null) {
            setFormEventCoords({ lat: sel.lat, lng: sel.lng });
          } else {
            setFormEventCoords(null);
          }
          showToast('카카오 우편번호로 위치가 지정되었습니다.', 'success');
        }}
      />
    </div>
  );
}
