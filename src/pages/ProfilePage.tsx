import {
  Award,
  Bell,
  Bookmark,
  Camera,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coins,
  ExternalLink,
  Gift,
  LogOut,
  MapPin,
  Pencil,
  Plus,
  QrCode,
  ShieldCheck,
  Trash2,
  Users,
  Wallet,
  Droplets,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CleanupCertModal } from '../components/CleanupCertModal';
import { useAppState } from '../context/AppStateContext';
import { GIFTICON_CATALOG, SEOUL_DISTRICTS } from '../data/seoulSeedData';
import { normalizeCleanupParticipants } from '../services/firestoreService';
import { CleanupEvent, DrainFacility, GifticonCatalogItem } from '../types/suhodae';
import { pickFloodPhoto } from '../utils/floodImages';
import {
  compressImageToMaxChars,
  uploadImageOrCompactDataUrl,
  validateAndCompressImage,
} from '../utils/imageUpload';

type ProfileTab = 'activities' | 'ledger' | 'gifticons';
type LedgerFilter = 'all' | 'earn' | 'spend' | 'revoke';
type ReportCategoryFilter = 'all' | 'drain' | 'flood';

const isFloodReportItem = (d: DrainFacility) =>
  Boolean(d.reportType?.includes('침수') || d.name?.includes('침수 제보'));

function BarcodeStrip({ code, used }: { code: string; used: boolean }) {
  const digits = code.split('');
  return (
    <div
      className={`rounded-xl border p-3 text-center ${
        used ? 'bg-slate-100 border-slate-200 opacity-60' : 'bg-white border-slate-200'
      }`}
    >
      <div className="flex items-stretch justify-center gap-[2px] h-10 px-2" aria-hidden="true">
        {digits.map((ch, idx) => {
          const val = Number(ch) || 1;
          const w = val % 3 === 0 ? 'w-[3px]' : val % 2 === 0 ? 'w-[2px]' : 'w-[1px]';
          return (
            <React.Fragment key={`${code}-${idx}`}>
              <span className={`${w} bg-slate-900 rounded-[0.5px]`} />
              <span className="w-[1.5px] bg-transparent" />
              <span className="w-[1px] bg-slate-800" />
            </React.Fragment>
          );
        })}
      </div>
      <p className="mt-1.5 text-xs font-mono font-bold tracking-[0.2em] text-slate-800 tabular-nums">
        {code.replace(/(\d{4})(\d{4})(\d{4})/, '$1 $2 $3')}
      </p>
    </div>
  );
}

export function ProfilePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const {
    authUser,
    userProfile,
    updateProfile,
    signOutUser,
    selectedDistrict,
    setSelectedDistrictByName,
    userLocation,
    currentDong,
    currentAddress,
    isAutoLocation,
    drains,
    favoriteIds,
    toggleFavorite,
    removeDrainReport,
    cleanupEvents,
    cleanupCertifications,
    removeCleanupCertification,
    communityPosts,
    unreadNotificationCount,
    pointBalanceDoc,
    pointTransactions,
    purchasedGifticons,
    redeemGifticon,
    useGifticon,
    showToast,
  } = useAppState();

  const initialTab = searchParams.get('tab');
  const [activeTab, setActiveTab] = useState<ProfileTab>(
    initialTab === 'ledger' || initialTab === 'gifticons' ? initialTab : 'activities',
  );

  useEffect(() => {
    const t = searchParams.get('tab');
    if (t === 'activities' || t === 'ledger' || t === 'gifticons') {
      setActiveTab(t);
    }
  }, [searchParams]);
  const [ledgerFilter, setLedgerFilter] = useState<LedgerFilter>('all');

  // Profile editing state
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [nicknameInput, setNicknameInput] = useState(userProfile?.displayName || '');
  const [regionInput, setRegionInput] = useState(userProfile?.region || selectedDistrict.name);
  const [savingProfile, setSavingProfile] = useState(false);

  // Cleanup Certification Modal
  const [showCertModal, setShowCertModal] = useState(false);

  // Gifticon loading
  const [redeemingItemId, setRedeemingItemId] = useState<string | null>(null);

  const [reportCategoryFilter, setReportCategoryFilter] = useState<ReportCategoryFilter>('all');

  const myDrains = useMemo(
    () => drains.filter((d) => d.dataSource === 'firestore' && d.userId === authUser?.uid),
    [drains, authUser?.uid],
  );

  const myFloodReports = useMemo(
    () => myDrains.filter((d) => isFloodReportItem(d)),
    [myDrains],
  );

  const myDrainOnlyReports = useMemo(
    () => myDrains.filter((d) => !isFloodReportItem(d)),
    [myDrains],
  );

  const filteredMyReports = useMemo(() => {
    if (reportCategoryFilter === 'flood') return myFloodReports;
    if (reportCategoryFilter === 'drain') return myDrainOnlyReports;
    return myDrains;
  }, [myDrains, myFloodReports, myDrainOnlyReports, reportCategoryFilter]);

  const myEvents = useMemo(() => {
    if (!authUser?.uid) return [] as CleanupEvent[];
    const baseEvents = cleanupEvents
      .filter(
        (e) =>
          !e.isSeed &&
          ((e.eventId !== 'seed-event-yeoksam-01' && e.userId === authUser.uid) ||
            e.participantIds.includes(authUser.uid)),
      )
      .map((e) => {
        const normalized = normalizeCleanupParticipants({
          userId: e.userId,
          authorName: e.authorName,
          participantIds: e.participantIds,
          participantNames: e.participantNames,
        });
        return {
          ...e,
          participantIds: normalized.participantIds,
          participantNames: normalized.participantNames,
        };
      });

    const knownIds = new Set(baseEvents.map((e) => e.eventId));
    const unlinkedAuthoredPosts: CleanupEvent[] = communityPosts
      .filter((p) => {
        if (
          p.isSeed ||
          p.postId.startsWith('seed-post-') ||
          p.category !== '청소팀 모집' ||
          p.userId !== authUser.uid
        ) {
          return false;
        }
        if (p.linkedEventId && knownIds.has(p.linkedEventId)) return false;
        if (knownIds.has(`post-${p.postId}`)) return false;
        return !baseEvents.some((e) => e.userId === p.userId && e.title === p.title);
      })
      .map((p) => {
        const mappedId = p.linkedEventId || `post-${p.postId}`;
        const isPostCertCompleted = cleanupCertifications.some((c) => c.eventId === mappedId);
        return {
          eventId: mappedId,
          userId: p.userId,
          authorName: p.authorName,
          title: p.title,
          district: p.location.split(' ').slice(0, 2).join(' ') || '서울특별시',
          address: p.location || '서울특별시',
          lat: 37.5665,
          lng: 126.978,
          date: p.createdAt,
          time: '14:00',
          capacity: 5,
          participantIds: [p.userId],
          participantNames: [p.authorName || '수호대원'],
          description: p.content,
          imageURL: p.imageURL,
          riskLevel: '주의' as const,
          status: (isPostCertCompleted ? 'completed' : 'recruiting') as CleanupEvent['status'],
          createdAt: p.createdAt,
          updatedAt: p.updatedAt,
        };
      });

    return [...baseEvents, ...unlinkedAuthoredPosts];
  }, [cleanupEvents, cleanupCertifications, communityPosts, authUser?.uid]);

  const myCertifications = useMemo(
    () => cleanupCertifications.filter((c) => c.userId === authUser?.uid),
    [cleanupCertifications, authUser?.uid],
  );

  const myBookmarkedDrains = useMemo(
    () => drains.filter((d) => favoriteIds.includes(d.id)),
    [drains, favoriteIds],
  );

  const myPosts = useMemo(
    () =>
      communityPosts.filter(
        (p) => !p.isSeed && !p.postId.startsWith('seed-post-') && p.userId === authUser?.uid,
      ),
    [communityPosts, authUser?.uid],
  );

  const filteredTransactions = useMemo(() => {
    if (ledgerFilter === 'all') return pointTransactions;
    return pointTransactions.filter((t) => t.transactionType === ledgerFilter);
  }, [pointTransactions, ledgerFilter]);

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !authUser || !userProfile) return;
    try {
      const processed = await validateAndCompressImage(file, 256, 0.72);
      let finalUrl = await uploadImageOrCompactDataUrl(
        authUser.uid,
        'avatars',
        `avatar-${Date.now()}`,
        processed.dataUrl,
      );
      // Firestore rule enforces photoURL <= 2000 bytes; fallback to micro-avatar if Storage unavailable
      if (finalUrl.length > 1950) {
        finalUrl = await compressImageToMaxChars(file, 1900);
        if (finalUrl.length > 1950) {
          throw new Error('프로필 이미지 용량을 2KB 이하로 줄이지 못했습니다. 더 단순한 이미지를 선택해 주세요.');
        }
      }
      await updateProfile({
        displayName: userProfile.displayName,
        region: userProfile.region,
        photoURL: finalUrl,
      });
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : '프로필 사진 업로드에 실패했습니다.', 'warning');
    }
    e.target.value = '';
  };

  const handleRemoveAvatar = async () => {
    if (!userProfile) return;
    try {
      await updateProfile({
        displayName: userProfile.displayName,
        region: userProfile.region,
        photoURL: '',
      });
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : '프로필 사진 삭제에 실패했습니다.', 'warning');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nicknameInput.trim()) {
      showToast('닉네임을 입력해 주세요.', 'warning');
      return;
    }
    setSavingProfile(true);
    try {
      await updateProfile({
        displayName: nicknameInput.trim(),
        region: regionInput,
      });
      setSelectedDistrictByName(regionInput);
      setIsEditingProfile(false);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : '프로필 수정에 실패했습니다.', 'warning');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleRedeem = async (item: GifticonCatalogItem) => {
    if (pointBalanceDoc.balance < item.price) {
      showToast('보유 포인트가 부족합니다.', 'warning');
      return;
    }
    setRedeemingItemId(item.id);
    try {
      await redeemGifticon(item);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : '기프티콘 교환에 실패했습니다.', 'warning');
    } finally {
      setRedeemingItemId(null);
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
    navigate('/login', { replace: true });
  };

  const hasCustomAvatar = Boolean(userProfile?.photoURL && userProfile.photoURL.length > 5);

  return (
    <div className="min-h-dvh bg-[#F8FAFC] pb-28">
      {/* 상단 고정 헤더 */}
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-[#E2E8F0]">
        <div className="relative max-w-lg mx-auto md:max-w-3xl px-4 h-14 flex items-center justify-between">
          <button
            type="button"
            onClick={() => navigate('/home')}
            aria-label="홈으로 돌아가기"
            className="min-w-[40px] min-h-[40px] -ml-2 rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-700"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <h1 className="absolute left-1/2 -translate-x-1/2 text-base font-bold text-slate-900 text-center pointer-events-none">
            마이페이지
          </h1>
          <div className="flex items-center gap-1 -mr-2">
            <button
              type="button"
              onClick={() => navigate('/notifications')}
              aria-label="알림 센터"
              className="relative min-w-[40px] min-h-[40px] rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-700"
            >
              <Bell className="w-5 h-5" />
              {unreadNotificationCount > 0 && (
                <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-red-500 ring-2 ring-white" />
              )}
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              aria-label="로그아웃"
              className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500 hover:text-red-600"
            >
              <LogOut className="w-4.5 h-4.5" />
            </button>
          </div>
        </div>
      </header>

      <div className="max-w-lg mx-auto md:max-w-3xl px-4 pt-5 space-y-5">
        {/* 프로필 카드 */}
        <section className="rounded-3xl bg-white border border-[#E2E8F0] p-5 shadow-xs">
          <div className="flex items-center gap-4">
            <div className="relative shrink-0">
              <div className="w-16 h-16 rounded-2xl bg-[#E6F4F1] border border-[#CBE4DE] overflow-hidden flex items-center justify-center text-[#136F78] font-bold text-xl">
                {hasCustomAvatar ? (
                  <img
                    src={userProfile?.photoURL}
                    alt="프로필 이미지"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  (userProfile?.displayName || '수').slice(0, 1)
                )}
              </div>
              <label
                aria-label="프로필 사진 변경"
                className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-[#136F78] text-white border-2 border-white flex items-center justify-center cursor-pointer shadow-sm"
              >
                <Camera className="w-3.5 h-3.5" />
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleAvatarUpload}
                  className="hidden"
                />
              </label>
            </div>

            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold text-slate-900 truncate">
                  {userProfile?.displayName || '수호대원'}
                </h2>
                <span className="px-2 py-0.5 rounded-md bg-[#E6F4F1] text-[#0F5961] text-[10px] font-bold shrink-0">
                  인증 수호대원
                </span>
              </div>
              <p className="text-xs text-slate-500 truncate mt-0.5">{userProfile?.email}</p>
              <p className="text-xs text-[#136F78] font-semibold mt-1 inline-flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5" />
                {isAutoLocation && currentDong !== '위치 확인 중...'
                  ? `${selectedDistrict.name}${currentDong !== selectedDistrict.shortName ? ` ${currentDong}` : ''}`
                  : userProfile?.region || selectedDistrict.name}
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                setNicknameInput(userProfile?.displayName || '');
                setRegionInput(
                  isAutoLocation
                    ? selectedDistrict.name
                    : userProfile?.region || selectedDistrict.name,
                );
                setIsEditingProfile((v) => !v);
              }}
              className="min-h-[36px] px-3 rounded-xl border border-[#E2E8F0] hover:border-slate-300 text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0"
            >
              {isEditingProfile ? '닫기' : '편집'}
            </button>
          </div>

          {hasCustomAvatar && isEditingProfile && (
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                onClick={handleRemoveAvatar}
                className="text-xs font-semibold text-red-600 hover:underline"
              >
                기본 아바타로 되돌리기
              </button>
            </div>
          )}

          <AnimatePresence>
            {isEditingProfile && (
              <motion.form
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                onSubmit={handleSaveProfile}
                className="overflow-hidden mt-4 pt-4 border-t border-slate-100 space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-slate-700">활동 닉네임</label>
                    <input
                      type="text"
                      value={nicknameInput}
                      onChange={(e) => setNicknameInput(e.target.value)}
                      maxLength={40}
                      className="mt-1 w-full min-h-[42px] rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] px-3 text-sm focus:outline-none focus:border-[#136F78]"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-700">관심 활동 지역</label>
                    <select
                      value={regionInput}
                      onChange={(e) => setRegionInput(e.target.value)}
                      className="mt-1 w-full min-h-[42px] rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] px-3 text-sm focus:outline-none focus:border-[#136F78]"
                    >
                      {!SEOUL_DISTRICTS.some((d) => d.name === regionInput) && regionInput && (
                        <option value={regionInput}>{regionInput} (현재 위치)</option>
                      )}
                      {SEOUL_DISTRICTS.map((d) => (
                        <option key={d.name} value={d.name}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="w-full min-h-[42px] rounded-xl bg-[#136F78] hover:bg-[#0F5961] text-white text-xs font-semibold"
                >
                  {savingProfile ? '저장 중...' : '프로필 변경 저장'}
                </button>
              </motion.form>
            )}
          </AnimatePresence>
        </section>

        {/* 딥 틸 포인트 지갑 카드 */}
        <section className="rounded-3xl bg-gradient-to-br from-[#136F78] to-[#0B4A52] text-white p-5 shadow-lg space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-teal-100 inline-flex items-center gap-1.5">
                <Wallet className="w-3.5 h-3.5" />
                수호대 리워드 지갑
              </p>
              <p className="text-3xl font-bold tracking-tight tabular-nums mt-1.5">
                {pointBalanceDoc.balance.toLocaleString()}
                <span className="text-lg font-semibold ml-1 text-teal-100">P</span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('gifticons')}
              className="min-h-[38px] px-3.5 rounded-xl bg-white text-[#0F5961] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 hover:bg-teal-50 transition-colors"
            >
              <Gift className="w-3.5 h-3.5" />
              교환소 가기
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2 pt-3 border-t border-white/15 text-xs">
            <div>
              <p className="text-teal-100/80 text-[11px]">총 적립</p>
              <p className="font-bold tabular-nums mt-0.5">
                +{pointBalanceDoc.totalEarned.toLocaleString()}P
              </p>
            </div>
            <div>
              <p className="text-teal-100/80 text-[11px]">총 사용</p>
              <p className="font-bold tabular-nums mt-0.5">
                -{pointBalanceDoc.totalSpent.toLocaleString()}P
              </p>
            </div>
            <div>
              <p className="text-teal-100/80 text-[11px]">삭제 회수</p>
              <p className="font-bold tabular-nums mt-0.5">
                -{pointBalanceDoc.totalRevoked.toLocaleString()}P
              </p>
            </div>
          </div>
        </section>

        {/* 활동 요약 KPI 4칸 */}
        <section className="grid grid-cols-4 gap-2">
          {[
            { label: '내 제보', count: myDrains.length, tab: 'activities' as const },
            { label: '청소 활동', count: myEvents.length, tab: 'activities' as const },
            { label: '청소 인증', count: myCertifications.length, tab: 'activities' as const },
            { label: '보유 쿠폰', count: purchasedGifticons.filter((g) => !g.isUsed).length, tab: 'gifticons' as const },
          ].map((stat) => (
            <button
              key={stat.label}
              type="button"
              onClick={() => setActiveTab(stat.tab)}
              className="rounded-2xl bg-white border border-[#E2E8F0] p-3 text-center hover:border-[#136F78]/40 transition-colors"
            >
              <p className="text-[11px] text-slate-500 font-medium">{stat.label}</p>
              <p className="text-lg font-bold text-slate-900 tabular-nums mt-1">{stat.count}</p>
            </button>
          ))}
        </section>

        {/* 메인 관리 탭 */}
        <nav className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-white border border-[#E2E8F0]">
          {(
            [
              { id: 'activities', label: '내 활동' },
              { id: 'ledger', label: '포인트 내역' },
              { id: 'gifticons', label: '기프티콘' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`min-h-[38px] rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                activeTab === t.id
                  ? 'bg-[#136F78] text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>

        {/* 탭 1: 내 활동 (제보 CRUD, 청소 활동, 청소 인증 CRUD, 북마크) */}
        {activeTab === 'activities' && (
          <div className="space-y-4">
            {/* 청소 전후 인증 배너 & 버튼 */}
            <div className="rounded-2xl bg-[#E6F4F1] border border-[#CBE4DE] p-4 flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-[#0F5961]">빗물받이 청소 전·후 인증 (+100P)</p>
                <p className="text-xs text-slate-700 mt-0.5">
                  직접 청소한 전·후 사진을 올리면 AI 검증 후 즉시 포인트가 적립됩니다.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCertModal(true)}
                className="min-h-[40px] px-3.5 rounded-xl bg-[#136F78] hover:bg-[#0F5961] text-white text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                인증하기
              </button>
            </div>

            {/* 내 제보 내역 (Read/Update/Delete) */}
            <div className="rounded-3xl bg-white border border-[#E2E8F0] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">
                  내 제보 ({myDrains.length})
                </h3>
                <button
                  type="button"
                  onClick={() =>
                    navigate(reportCategoryFilter === 'flood' ? '/report?category=flood' : '/report')
                  }
                  className="text-xs font-semibold text-[#136F78] hover:underline"
                >
                  + 새 제보 (+50P)
                </button>
              </div>

              {/* 침수 / 빗물받이 카테고리 필터 */}
              <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0]">
                {(
                  [
                    { id: 'all', label: `전체 (${myDrains.length})` },
                    { id: 'drain', label: `빗물받이 (${myDrainOnlyReports.length})` },
                    { id: 'flood', label: `침수 (${myFloodReports.length})` },
                  ] as const
                ).map((cat) => {
                  const active = reportCategoryFilter === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setReportCategoryFilter(cat.id)}
                      className={`min-h-[34px] rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
                        active
                          ? cat.id === 'flood'
                            ? 'bg-red-600 text-white shadow-xs'
                            : 'bg-[#136F78] text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {cat.label}
                    </button>
                  );
                })}
              </div>

              {filteredMyReports.length === 0 ? (
                <p className="text-xs text-slate-500 py-3">
                  {reportCategoryFilter === 'flood'
                    ? '아직 등록한 침수 제보가 없습니다. (+50P 적립)'
                    : reportCategoryFilter === 'drain'
                      ? '아직 등록한 빗물받이 제보가 없습니다. (+50P 적립)'
                      : '아직 등록한 제보가 없습니다. (+50P 적립)'}
                </p>
              ) : (
                <div className="space-y-2.5">
                  {filteredMyReports.map((d) => {
                    const isFlood = isFloodReportItem(d);
                    return (
                      <div
                        key={d.id}
                        className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3 flex items-start gap-3"
                      >
                        {d.photoUrl || isFlood ? (
                          <img
                            src={
                              d.photoUrl ||
                              pickFloodPhoto(`${d.name} ${d.address} ${d.reportType ?? ''}`)
                            }
                            alt={d.name}
                            referrerPolicy="no-referrer"
                            className="w-14 h-14 rounded-xl object-cover shrink-0 border border-slate-200"
                          />
                        ) : (
                          <div className="w-14 h-14 rounded-xl shrink-0 border border-red-200 bg-red-50 flex items-center justify-center text-red-600">
                            <Droplets className="w-6 h-6" />
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                                  isFlood
                                    ? 'bg-red-50 text-red-700 border border-red-200'
                                    : 'bg-[#E6F4F1] text-[#0F5961] border border-[#CBE4DE]'
                                }`}
                              >
                                {isFlood ? '침수' : '빗물받이'}
                              </span>
                              <span className="text-xs font-bold text-slate-900 truncate">
                                {d.name}
                              </span>
                            </div>
                            <span
                              className={`text-[11px] font-semibold shrink-0 ${
                                d.status === 'danger'
                                  ? 'text-red-600'
                                  : d.status === 'caution'
                                    ? 'text-amber-600'
                                    : 'text-[#136F78]'
                              }`}
                            >
                              {d.status === 'danger'
                                ? '위험'
                                : d.status === 'caution'
                                  ? '주의'
                                  : d.status === 'normal'
                                    ? '정상'
                                    : '점검중'}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 truncate mt-0.5">{d.address}</p>
                          <div className="mt-2 flex items-center justify-between">
                            <span className="text-[11px] text-slate-400">{d.updatedAt}</span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  navigate(`/report?editReportId=${encodeURIComponent(d.id)}`)
                                }
                                className="text-[11px] font-semibold text-slate-600 hover:text-slate-900 inline-flex items-center gap-0.5"
                              >
                                <Pencil className="w-3 h-3" />
                                수정
                              </button>
                              <button
                                type="button"
                                onClick={() => removeDrainReport(d.id)}
                                className="text-[11px] font-semibold text-red-600 hover:text-red-700 inline-flex items-center gap-0.5"
                              >
                                <Trash2 className="w-3 h-3" />
                                삭제 (-50P)
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 내 청소팀 모집/참여 */}
            <div className="rounded-3xl bg-white border border-[#E2E8F0] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">
                  내 청소팀 활동 ({myEvents.length})
                </h3>
                <button
                  type="button"
                  onClick={() => navigate('/community')}
                  className="text-xs font-semibold text-[#136F78] hover:underline"
                >
                  커뮤니티에서 보기
                </button>
              </div>
              {myEvents.length === 0 ? (
                <p className="text-xs text-slate-500 py-2">
                  참여하거나 개설한 청소팀이 없습니다.
                </p>
              ) : (
                <div className="space-y-2">
                  {myEvents.map((evt) => {
                    const isEvtCompleted = Boolean(
                      evt.status === 'completed' ||
                        cleanupCertifications.some((c) => c.eventId === evt.eventId),
                    );
                    return (
                      <button
                        key={evt.eventId}
                        type="button"
                        onClick={() => navigate(`/cleanup/${evt.eventId}`)}
                        className="w-full rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3 flex items-center justify-between gap-2 text-left hover:border-[#136F78]/40"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="text-xs font-bold text-slate-900 truncate">{evt.title}</p>
                            {isEvtCompleted && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold shrink-0">
                                완료되었습니다
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {evt.date} {evt.time} · {evt.participantIds.length}/{evt.capacity}명 참여
                          </p>
                        </div>
                        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 내 청소 인증 내역 */}
            <div className="rounded-3xl bg-white border border-[#E2E8F0] p-4 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">
                내 청소 인증 기록 ({myCertifications.length})
              </h3>
              {myCertifications.length === 0 ? (
                <p className="text-xs text-slate-500 py-2">아직 등록한 청소 인증이 없습니다.</p>
              ) : (
                <div className="space-y-2.5">
                  {myCertifications.map((cert) => (
                    <div
                      key={cert.certificationId}
                      className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-slate-900 truncate">{cert.address}</span>
                        <span className="text-[11px] font-bold text-emerald-700 shrink-0">+100P 승인</span>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div className="relative rounded-xl overflow-hidden h-20 border border-slate-200">
                          <img
                            src={cert.beforeImage}
                            alt="청소 전"
                            className="w-full h-full object-cover"
                          />
                          <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-slate-900/75 text-white text-[10px]">
                            청소 전
                          </span>
                        </div>
                        <div className="relative rounded-xl overflow-hidden h-20 border border-slate-200">
                          <img
                            src={cert.afterImage}
                            alt="청소 후"
                            className="w-full h-full object-cover"
                          />
                          <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-emerald-700/85 text-white text-[10px]">
                            청소 후
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span>{cert.createdAt}</span>
                        <button
                          type="button"
                          onClick={() => removeCleanupCertification(cert.certificationId)}
                          className="text-red-600 font-semibold hover:underline"
                        >
                          삭제 (-100P)
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 북마크한 빗물받이 */}
            <div className="rounded-3xl bg-white border border-[#E2E8F0] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">
                  북마크한 빗물받이 ({myBookmarkedDrains.length})
                </h3>
                <button
                  type="button"
                  onClick={() => navigate('/map?mode=normal')}
                  className="text-xs font-semibold text-[#136F78] hover:underline"
                >
                  지도에서 보기
                </button>
              </div>
              {myBookmarkedDrains.length === 0 ? (
                <p className="text-xs text-slate-500 py-2">
                  지도에서 관심 빗물받이를 북마크해 보세요.
                </p>
              ) : (
                <div className="space-y-2">
                  {myBookmarkedDrains.map((d) => (
                    <div
                      key={d.id}
                      className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3 flex items-center justify-between gap-2"
                    >
                      <button
                        type="button"
                        onClick={() => navigate('/map?mode=normal')}
                        className="text-left min-w-0 flex-1"
                      >
                        <p className="text-xs font-bold text-slate-900 truncate">{d.name}</p>
                        <p className="text-[11px] text-slate-500 truncate mt-0.5">{d.address}</p>
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleFavorite(d.id)}
                        aria-label="북마크 해제"
                        className="p-2 text-[#136F78] hover:bg-slate-100 rounded-xl"
                      >
                        <Bookmark className="w-4 h-4" fill="currentColor" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 작성 글 */}
            <div className="rounded-3xl bg-white border border-[#E2E8F0] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">
                  작성 글 ({myPosts.length})
                </h3>
                <button
                  type="button"
                  onClick={() => navigate('/community')}
                  className="text-xs font-semibold text-[#136F78] hover:underline"
                >
                  커뮤니티에서 보기
                </button>
              </div>
              {myPosts.length === 0 ? (
                <p className="text-xs text-slate-500 py-2">
                  아직 커뮤니티에 작성한 글이 없습니다.
                </p>
              ) : (
                <div className="space-y-2">
                  {myPosts.map((post) => {
                    const matchedEvent =
                      post.category === '청소팀 모집'
                        ? cleanupEvents.find(
                            (e) =>
                              (post.linkedEventId && e.eventId === post.linkedEventId) ||
                              (e.userId === post.userId && e.title === post.title),
                          )
                        : undefined;
                    const resolvedEventId =
                      matchedEvent?.eventId ||
                      post.linkedEventId ||
                      (post.category === '청소팀 모집' ? `post-${post.postId}` : undefined);
                    const isPostCompleted = Boolean(
                      post.category === '청소팀 모집' &&
                        (matchedEvent?.status === 'completed' ||
                          (resolvedEventId &&
                            cleanupCertifications.some((c) => c.eventId === resolvedEventId))),
                    );
                    const targetPath =
                      post.category === '청소팀 모집' && resolvedEventId
                        ? `/cleanup/${resolvedEventId}`
                        : '/community';
                    return (
                      <button
                        key={post.postId}
                        type="button"
                        onClick={() => navigate(targetPath)}
                        className="w-full rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3 flex items-center justify-between gap-2 text-left hover:border-[#136F78]/40"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="text-xs font-bold text-slate-900 truncate">
                              <span className="text-[#136F78] mr-1">[{post.category}]</span>
                              {post.title}
                            </p>
                            {isPostCompleted && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold shrink-0">
                                완료되었습니다
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500 truncate mt-0.5">
                            {post.location} · {post.createdAt}
                          </p>
                        </div>
                        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 탭 2: 포인트 거래 원장 */}
        {activeTab === 'ledger' && (
          <div className="rounded-3xl bg-white border border-[#E2E8F0] p-4 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">포인트 내역</h3>
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: 'all', label: '전체' },
                    { id: 'earn', label: '적립' },
                    { id: 'spend', label: '사용' },
                    { id: 'revoke', label: '회수' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setLedgerFilter(f.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                      ledgerFilter === f.id
                        ? 'bg-[#136F78] text-white'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredTransactions.length === 0 ? (
              <p className="text-xs text-slate-500 text-center py-6">
                해당 조건의 포인트 거래 내역이 없습니다.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredTransactions.map((tx) => {
                  const isEarn = tx.transactionType === 'earn' || tx.transactionType === 'refund';
                  const sign = isEarn ? '+' : '-';
                  return (
                    <div
                      key={tx.transactionId}
                      className="py-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 truncate">{tx.description}</p>
                        <p className="text-[11px] text-slate-400 mt-0.5 flex items-center gap-1.5">
                          <span>{tx.createdAt}</span>
                          <span>·</span>
                          <span>
                            {tx.transactionType === 'earn'
                              ? '적립'
                              : tx.transactionType === 'spend'
                                ? '사용'
                                : tx.transactionType === 'revoke'
                                  ? '회수'
                                  : '환불'}
                          </span>
                        </p>
                      </div>
                      <span
                        className={`text-sm font-bold tabular-nums shrink-0 ${
                          isEarn
                            ? 'text-emerald-700'
                            : tx.transactionType === 'revoke'
                              ? 'text-amber-700'
                              : 'text-red-600'
                        }`}
                      >
                        {sign}
                        {tx.amount.toLocaleString()}P
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* 탭 3: 기프티콘 교환소 & 내 쿠폰함 */}
        {activeTab === 'gifticons' && (
          <div className="space-y-4">
            {/* 내 쿠폰함 */}
            <div className="rounded-3xl bg-white border border-[#E2E8F0] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 inline-flex items-center gap-1.5">
                  <QrCode className="w-4 h-4 text-[#136F78]" />
                  내 기프티콘 보관함 ({purchasedGifticons.length})
                </h3>
              </div>

              {purchasedGifticons.length === 0 ? (
                <p className="text-xs text-slate-500 py-3">
                  아직 교환한 기프티콘이 없습니다. 아래 상품 목록에서 적립 포인트로 교환해 보세요!
                </p>
              ) : (
                <div className="space-y-3">
                  {purchasedGifticons.map((gift) => (
                    <div
                      key={gift.gifticonId}
                      className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-4 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="text-[11px] font-bold text-[#136F78]">{gift.brand}</span>
                          <h4 className="text-sm font-bold text-slate-900">{gift.itemName}</h4>
                          <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                            유효기간: ~{gift.expireDate} · PIN: {gift.pin}
                          </p>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[11px] font-bold shrink-0 ${
                            gift.isUsed
                              ? 'bg-slate-200 text-slate-600'
                              : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          }`}
                        >
                          {gift.isUsed ? '사용 완료' : '사용 가능'}
                        </span>
                      </div>

                      <BarcodeStrip code={gift.barcode} used={gift.isUsed} />

                      {!gift.isUsed && (
                        <button
                          type="button"
                          onClick={() => useGifticon(gift.gifticonId)}
                          className="w-full min-h-[40px] rounded-xl bg-[#1E293B] hover:bg-slate-800 text-white text-xs font-semibold transition-colors"
                        >
                          매장에서 사용 완료 처리
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 기프티콘 카탈로그 */}
            <div className="rounded-3xl bg-white border border-[#E2E8F0] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 inline-flex items-center gap-1.5">
                  <Coins className="w-4 h-4 text-[#136F78]" />
                  리워드 교환소
                </h3>
                <span className="text-xs font-bold text-[#136F78] tabular-nums">
                  보유 {pointBalanceDoc.balance.toLocaleString()}P
                </span>
              </div>

              <div className="space-y-2.5">
                {GIFTICON_CATALOG.map((item) => {
                  const canAfford = pointBalanceDoc.balance >= item.price;
                  const loading = redeemingItemId === item.id;
                  return (
                    <div
                      key={item.id}
                      className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <span className="text-[11px] font-bold text-[#136F78]">{item.brand}</span>
                        <h4 className="text-sm font-bold text-slate-900">{item.name}</h4>
                        <p className="text-[11px] text-slate-500 mt-0.5">{item.description}</p>
                        <p className="text-xs font-bold text-slate-900 tabular-nums mt-1">
                          {item.price.toLocaleString()}P
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={!canAfford || loading}
                        onClick={() => handleRedeem(item)}
                        className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                          canAfford
                            ? 'bg-[#136F78] hover:bg-[#0F5961] text-white'
                            : 'bg-slate-200 text-slate-500 cursor-not-allowed'
                        }`}
                      >
                        {loading ? '처리 중...' : canAfford ? '교환하기' : '포인트 부족'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

      </div>

      {/* 청소 전·후 인증 모달 */}
      {showCertModal && (
        <CleanupCertModal
          onClose={() => setShowCertModal(false)}
          defaultAddress={
            currentAddress !== '현재 위치 확인 중...'
              ? currentAddress
              : userProfile?.region || selectedDistrict.name
          }
          defaultLat={userLocation?.lat ?? selectedDistrict.center?.lat ?? null}
          defaultLng={userLocation?.lng ?? selectedDistrict.center?.lng ?? null}
        />
      )}
    </div>
  );
}
