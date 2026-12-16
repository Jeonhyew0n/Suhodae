import { onIdTokenChanged, signOut, User } from 'firebase/auth';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  SEED_CLEANUP_EVENTS,
  SEED_COMMUNITY_POSTS,
  SEED_DRAINS,
  SEED_FLOOD_ZONES,
  SEED_REVIEWS,
  SEED_SHELTERS,
  SEOUL_DISTRICTS,
} from '../data/seoulSeedData';
import { auth, db, handleFirestoreError, OperationType, testConnection } from '../lib/firebase';
import {
  awardCourseBonusDoc,
  createCleanupCertificationDoc,
  createCleanupEventAndPost,
  createCommunityPostDoc,
  createDrainReportDoc,
  createIncorrectReportDoc,
  createReviewDoc,
  deleteCleanupCertificationDoc,
  deleteCleanupEventDoc,
  deleteCommunityPostDoc,
  deleteDrainReportDoc,
  deleteIncorrectReportDoc,
  deleteReviewDoc,
  ensureUserInitialized,
  formatFirestoreTimestamp,
  markAllNotificationsRead,
  markGifticonUsed,
  markNotificationReadDoc,
  normalizeCleanupParticipants,
  POINT_POLICY,
  redeemGifticonTransaction,
  seedInitialCommunityPostsOnce,
  toggleCommunityLikeDoc,
  toggleFavoriteDoc,
  toggleJoinCleanupEvent,
  updateCleanupEventDoc,
  updateCommunityPostDoc,
  updateDrainReportDoc,
  updateIncorrectReportDoc,
  updateReviewDoc,
  updateUserProfileDoc,
} from '../services/firestoreService';
import {
  AppNotification,
  CleanupCertification,
  CleanupEvent,
  CleanupVerificationResult,
  CommunityCategory,
  CommunityPost,
  DistrictOption,
  DrainFacility,
  DrainReview,
  DrainStatus,
  FloodRiskZone,
  GeminiAnalysisResult,
  GifticonCatalogItem,
  IncorrectInfoReport,
  LatLng,
  PointBalance,
  PointTransaction,
  PurchasedGifticon,
  ShelterFacility,
  UserProfile,
} from '../types/suhodae';
import {
  detectUserLocation,
  fetchReverseGeocode,
  formatLocationTimestamp,
  getHaversineDistanceMeters,
  LocationErrorInfo,
} from '../utils/geo';

export interface ToastItem {
  id: string;
  message: string;
  tone: 'success' | 'warning' | 'info';
}

export interface PointsRewardModal {
  amount: number;
  reason: string;
}

export interface WeatherApiStatus {
  source: string;
  isTestData: boolean;
  notice: string;
  updatedAt: string;
  conditionText?: string;
  temperatureC?: number | null;
  dailyPrecipitationMm?: number | null;
  precipitationMm?: number;
  ptyCode?: number;
  skyCode?: number;
}

interface AppStateContextValue {
  authUser: User | null;
  authReady: boolean;
  isVerifiedUser: boolean;
  userProfile: UserProfile | null;
  updateProfile: (updates: { displayName: string; region: string; photoURL?: string }) => Promise<void>;
  signOutUser: () => Promise<void>;

  selectedDistrict: DistrictOption;
  setSelectedDistrictByName: (name: string) => void;
  simulateHeavyRain: boolean;
  setSimulateHeavyRain: (value: boolean) => void;
  weatherStatus: WeatherApiStatus;

  userLocation: LatLng | null;
  locationSource: 'gps' | 'manual' | 'idle' | 'error';
  locationAccuracy: number | null;
  locationUpdatedAt: string | null;
  locationPermission: 'prompt' | 'granted' | 'denied' | 'unsupported';
  locationError: LocationErrorInfo | null;
  currentDong: string;
  currentAddress: string;
  isAutoLocation: boolean;
  isLocating: boolean;
  refreshLiveLocation: () => Promise<{
    ok: boolean;
    source: 'gps' | 'manual' | 'idle' | 'error';
    accuracy: number | null;
    coords: LatLng | null;
    district: string;
    dong: string;
    address: string;
    message: string;
    error?: LocationErrorInfo;
  }>;
  setCustomUserLocation: (
    coords: LatLng,
    hint?: { district?: string; dong?: string; address?: string },
  ) => Promise<{ dong: string; address: string }>;

  drains: DrainFacility[];
  floodZones: FloodRiskZone[];
  shelters: ShelterFacility[];
  dataLoading: boolean;

  favoriteIds: string[];
  toggleFavorite: (facilityId: string) => Promise<void>;

  reviews: DrainReview[];
  addReview: (
    facilityId: string,
    rating: number,
    content: string,
    checks: string[],
  ) => Promise<void>;
  updateReview: (
    reviewId: string,
    rating: number,
    content: string,
    checks: string[],
  ) => Promise<void>;
  deleteReview: (reviewId: string) => Promise<void>;

  incorrectReports: IncorrectInfoReport[];
  addIncorrectReport: (
    facilityId: string,
    reportType: IncorrectInfoReport['reportType'],
    reason: string,
  ) => Promise<void>;
  updateIncorrectReport: (
    reportId: string,
    reportType: IncorrectInfoReport['reportType'],
    reason: string,
  ) => Promise<void>;
  deleteIncorrectReport: (reportId: string) => Promise<void>;

  submitDrainReport: (input: {
    name: string;
    district: string;
    address: string;
    lat: number;
    lng: number;
    status: DrainStatus;
    reportType: string;
    situations: string[];
    description: string;
    imageURL: string;
    extraImages?: string[];
    aiAnalysis?: GeminiAnalysisResult;
    reportCategory?: 'drain' | 'flood';
  }) => Promise<{ reportId: string; manageNo: string; pointsAwarded: number }>;
  editDrainReport: (
    reportId: string,
    updates: {
      name: string;
      district?: string;
      address: string;
      lat?: number;
      lng?: number;
      status: DrainStatus;
      reportType?: string;
      situations?: string[];
      description: string;
      imageURL?: string;
      extraImages?: string[];
      aiAnalysis?: GeminiAnalysisResult;
    },
  ) => Promise<void>;
  removeDrainReport: (reportId: string) => Promise<void>;

  cleanupEvents: CleanupEvent[];
  createCleanupEvent: (input: {
    title: string;
    district: string;
    address: string;
    lat: number;
    lng: number;
    date: string;
    time: string;
    capacity: number;
    description: string;
    imageURL?: string;
    riskLevel: '위험' | '주의' | '안전';
  }) => Promise<{ eventId: string; postId: string }>;
  toggleJoinCleanup: (event: CleanupEvent) => Promise<{ joined: boolean; participantCount: number } | undefined>;
  editCleanupEvent: (
    eventId: string,
    updates: { title: string; date: string; time: string; capacity: number; description: string },
  ) => Promise<void>;
  removeCleanupEvent: (eventId: string) => Promise<void>;

  cleanupCertifications: CleanupCertification[];
  submitCleanupCertification: (input: {
    eventId?: string;
    address: string;
    lat: number;
    lng: number;
    beforeImage: string;
    afterImage: string;
    description: string;
    aiVerification: CleanupVerificationResult;
  }) => Promise<{ certificationId: string; pointsAwarded: number }>;
  removeCleanupCertification: (certificationId: string) => Promise<void>;

  communityPosts: CommunityPost[];
  createPost: (input: {
    category: CommunityCategory;
    title: string;
    content: string;
    location: string;
    imageURL?: string;
  }) => Promise<string>;
  editPost: (
    postId: string,
    updates: { category: CommunityCategory; title: string; content: string; location: string },
  ) => Promise<void>;
  removePost: (postId: string) => Promise<void>;
  toggleLikePost: (post: CommunityPost) => Promise<void>;

  notifications: AppNotification[];
  unreadNotificationCount: number;
  markNotificationRead: (notificationId: string) => Promise<void>;
  markAllNotificationsAsRead: () => Promise<void>;

  pointBalanceDoc: PointBalance;
  pointsBalance: number;
  pointTransactions: PointTransaction[];
  purchasedGifticons: PurchasedGifticon[];
  redeemGifticon: (item: GifticonCatalogItem) => Promise<void>;
  useGifticon: (gifticonId: string) => Promise<void>;

  toasts: ToastItem[];
  showToast: (message: string, tone?: ToastItem['tone']) => void;
  dismissToast: (id: string) => void;
  pointsModal: PointsRewardModal | null;
  triggerPointsModal: (amount: number, reason: string) => void;
  closePointsModal: () => void;
  awardCourseBonusPoints: (
    courseRunId: string,
    courseName: string,
    amount?: number,
  ) => Promise<{ awarded: boolean; newBalance: number }>;

  districtStats: {
    todayReports: number;
    cleaningInProgress: number;
    resolvedCount: number;
  };
}

const AppStateContext = createContext<AppStateContextValue | null>(null);

const STORAGE_DISTRICT_KEY = 'suhodae_district_v1';
const STORAGE_PINNED_LOC_KEY = 'suhodae_pinned_location_v1';

export function AppStateProvider({ children }: { children: React.ReactNode }) {
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isTokenVerified, setIsTokenVerified] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);

  const [selectedDistrictName, setSelectedDistrictName] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_DISTRICT_KEY) || '';
    } catch {
      return '';
    }
  });
  const [simulateHeavyRain, setSimulateHeavyRain] = useState<boolean>(false);
  const [weatherStatus, setWeatherStatus] = useState<WeatherApiStatus>({
    source: 'test-seed',
    isTestData: true,
    notice: '기상청 API 미연동 상태로 테스트 기준 기상 정보를 표시 중입니다.',
    updatedAt: new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }),
  });

  const [userLocation, setUserLocation] = useState<LatLng | null>(null);
  const [locationSource, setLocationSource] = useState<'gps' | 'manual' | 'idle' | 'error'>('idle');
  const [locationAccuracy, setLocationAccuracy] = useState<number | null>(null);
  const [locationUpdatedAt, setLocationUpdatedAt] = useState<string | null>(null);
  const [locationPermission, setLocationPermission] = useState<
    'prompt' | 'granted' | 'denied' | 'unsupported'
  >('prompt');
  const [locationError, setLocationError] = useState<LocationErrorInfo | null>(null);
  const [currentDong, setCurrentDong] = useState<string>('위치 확인 중...');
  const [currentAddress, setCurrentAddress] = useState<string>('현재 위치 확인 중...');
  const [detectedDistrictName, setDetectedDistrictName] = useState<string>('');
  const [liveWeather, setLiveWeather] = useState<{
    precipitationMm: number;
    ptyCode: number;
    weatherLabel: string;
  } | null>(null);
  const [isAutoLocation, setIsAutoLocation] = useState<boolean>(true);
  const [isLocating, setIsLocating] = useState<boolean>(false);
  const isAutoLocationRef = useRef<boolean>(true);
  const locationSourceRef = useRef<'gps' | 'manual' | 'idle' | 'error'>('idle');
  const locationAccuracyRef = useRef<number | null>(null);
  const currentDongRef = useRef<string>('위치 확인 중...');
  const currentAddressRef = useRef<string>('현재 위치 확인 중...');
  const detectedDistrictRef = useRef<string>('');
  const lastGeocodedCoordsRef = useRef<LatLng | null>(null);

  useEffect(() => {
    isAutoLocationRef.current = isAutoLocation;
  }, [isAutoLocation]);

  // Firestore real-time state
  const [dataLoading, setDataLoading] = useState(false);
  const [firestoreDrains, setFirestoreDrains] = useState<DrainFacility[]>([]);
  const [firestoreReviews, setFirestoreReviews] = useState<DrainReview[]>([]);
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const [incorrectReports, setIncorrectReports] = useState<IncorrectInfoReport[]>([]);
  const [firestoreCleanupEvents, setFirestoreCleanupEvents] = useState<CleanupEvent[]>([]);
  const [cleanupCertifications, setCleanupCertifications] = useState<CleanupCertification[]>([]);
  const [firestorePosts, setFirestorePosts] = useState<CommunityPost[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [pointTransactions, setPointTransactions] = useState<PointTransaction[]>([]);
  const [pointBalanceDoc, setPointBalanceDoc] = useState<PointBalance>({
    userId: '',
    balance: 0,
    totalEarned: 0,
    totalSpent: 0,
    totalRevoked: 0,
    updatedAt: '',
  });
  const [purchasedGifticons, setPurchasedGifticons] = useState<PurchasedGifticon[]>([]);

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [pointsModal, setPointsModal] = useState<PointsRewardModal | null>(null);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, tone: ToastItem['tone'] = 'info') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-2), { id, message, tone }]);
      window.setTimeout(() => {
        dismissToast(id);
      }, 3200);
    },
    [dismissToast],
  );

  const triggerPointsModal = useCallback((amount: number, reason: string) => {
    setPointsModal({ amount, reason });
  }, []);

  const closePointsModal = useCallback(() => {
    setPointsModal(null);
  }, []);

  // Startup connection validation & Auth / ID-token listener
  useEffect(() => {
    void testConnection();
    let mounted = true;
    const unsub = onIdTokenChanged(auth, async (user) => {
      if (!mounted) return;
      if (user && user.emailVerified) {
        let verifiedClaim = false;
        try {
          let tokenResult = await user.getIdTokenResult();
          if (!tokenResult.claims.email_verified) {
            await user.getIdToken(true);
            tokenResult = await user.getIdTokenResult();
          }
          verifiedClaim = Boolean(tokenResult.claims.email_verified);
        } catch {
          verifiedClaim = false;
        }
        if (!mounted) return;
        setAuthUser(user);
        setIsTokenVerified(verifiedClaim);
        setAuthReady(true);

        if (verifiedClaim) {
          try {
            const profile = await ensureUserInitialized({
              uid: user.uid,
              email: user.email || '',
              displayName: user.displayName || user.email?.split('@')[0] || '수호대원',
              photoURL: user.photoURL || undefined,
              defaultRegion: detectedDistrictRef.current || selectedDistrictName || '',
            });
            if (!mounted) return;
            setUserProfile(profile);
            if (!isAutoLocationRef.current && profile.region) {
              setSelectedDistrictName(profile.region);
            }
          } catch (err) {
            console.error('Failed to initialize user profile:', err);
          }
        }
      } else {
        setAuthUser(user);
        setIsTokenVerified(false);
        setUserProfile(null);
        setAuthReady(true);
      }
    });
    return () => {
      mounted = false;
      unsub();
    };
  }, []);

  const applyLiveCoords = useCallback(
    async (
      coords: LatLng,
      source: 'gps' | 'manual',
      accuracy: number | null,
      forceDistrictSync = false,
      hint?: { district?: string; dong?: string; address?: string },
      updatedAt?: string | null,
    ): Promise<{ dong: string; address: string; district: string }> => {
      const rank: Record<'error' | 'idle' | 'gps' | 'manual', number> = {
        error: 0,
        idle: 0,
        gps: 1,
        manual: 2,
      };
      // Never overwrite an explicit in-session manual pin unless forced
      if (!forceDistrictSync && rank[source] < rank[locationSourceRef.current]) {
        return {
          dong: currentDongRef.current,
          address: currentAddressRef.current,
          district: detectedDistrictRef.current,
        };
      }

      const prevAcc = locationAccuracyRef.current;

      locationSourceRef.current = source;
      locationAccuracyRef.current = accuracy;
      setLocationError(null);
      setUserLocation(coords);
      setLocationSource(source);
      setLocationAccuracy(accuracy);
      setLocationUpdatedAt(updatedAt || formatLocationTimestamp());

      const prev = lastGeocodedCoordsRef.current;
      const movedMeters = prev ? getHaversineDistanceMeters(prev, coords) : Infinity;
      const significantlyMoreAccurate =
        accuracy !== null && prevAcc !== null && accuracy < prevAcc * 0.5 && movedMeters >= 10;

      let resolvedDong = currentDongRef.current;
      let resolvedAddress = currentAddressRef.current;
      let resolvedDistrict = detectedDistrictRef.current;

      if (!prev || movedMeters >= 25 || significantlyMoreAccurate || forceDistrictSync) {
        const geo = await fetchReverseGeocode(coords.lat, coords.lng);
        const geoValid = geo.source !== 'coordinates';
        if (geoValid) {
          lastGeocodedCoordsRef.current = coords;
        }
        resolvedDong =
          (geoValid ? geo.dongName : hint?.dong) || geo.dongName || geo.districtName || '현재 위치';
        resolvedAddress =
          (geoValid ? geo.fullAddress : hint?.address) || geo.fullAddress || resolvedDong;
        resolvedDistrict =
          (geoValid ? geo.districtName : hint?.district) || geo.districtName || resolvedDong;

        currentDongRef.current = resolvedDong;
        currentAddressRef.current = resolvedAddress;
        detectedDistrictRef.current = resolvedDistrict;

        setCurrentDong(resolvedDong);
        setCurrentAddress(resolvedAddress);
        setDetectedDistrictName(resolvedDistrict);

        if (isAutoLocationRef.current || forceDistrictSync) {
          const exactDistrict = SEOUL_DISTRICTS.find(
            (d) =>
              resolvedDistrict.includes(d.shortName) ||
              resolvedAddress.includes(d.shortName),
          );
          if (exactDistrict) {
            setSelectedDistrictName(exactDistrict.name);
          } else {
            setSelectedDistrictName(resolvedDistrict);
          }
        }
      }

      return { dong: resolvedDong, address: resolvedAddress, district: resolvedDistrict };
    },
    [],
  );

  const handleGeolocationFailure = useCallback((err: LocationErrorInfo, updatedAt?: string | null) => {
    console.warn('[SuhoDae Geo] 위치 조회 실패:', {
      code: err.code,
      reason: err.reason,
      label: err.label,
      message: err.message,
    });
    setLocationError(err);
    setLocationUpdatedAt(updatedAt || formatLocationTimestamp());
    if (err.reason === 'permission_denied') {
      setLocationPermission('denied');
    } else if (err.reason === 'unsupported') {
      setLocationPermission('unsupported');
    }
    if (locationSourceRef.current === 'idle' || locationSourceRef.current === 'error') {
      locationSourceRef.current = 'error';
      setLocationSource('error');
      currentDongRef.current = '위치 확인 실패';
      currentAddressRef.current = err.message;
      setCurrentDong('위치 확인 실패');
      setCurrentAddress(err.message);
    }
  }, []);

  const setCustomUserLocation = useCallback(
    async (
      coords: LatLng,
      hint?: { district?: string; dong?: string; address?: string },
    ): Promise<{ dong: string; address: string }> => {
      setIsAutoLocation(true);
      isAutoLocationRef.current = true;
      const res = await applyLiveCoords(coords, 'manual', 10, true, hint);
      try {
        localStorage.setItem(
          STORAGE_PINNED_LOC_KEY,
          JSON.stringify({
            lat: coords.lat,
            lng: coords.lng,
            dong: res.dong,
            address: res.address,
            district: detectedDistrictRef.current,
          }),
        );
      } catch {
        // Ignore storage errors
      }
      return { dong: res.dong, address: res.address };
    },
    [applyLiveCoords],
  );

  const refreshLiveLocation = useCallback(async () => {
    setIsLocating(true);
    setIsAutoLocation(true);
    isAutoLocationRef.current = true;
    try {
      try {
        localStorage.removeItem(STORAGE_PINNED_LOC_KEY);
        localStorage.removeItem(STORAGE_DISTRICT_KEY);
      } catch {
        // Ignore
      }
      const res = await detectUserLocation();
      if (res.source === 'gps' && res.coords) {
        setLocationPermission('granted');
        const { dong, address, district } = await applyLiveCoords(
          res.coords,
          'gps',
          res.accuracy,
          true,
          undefined,
          res.updatedAt,
        );
        const accSuffix = res.accuracy !== null ? ` (정확도 ±${res.accuracy}m)` : '';
        return {
          ok: true,
          source: 'gps' as const,
          accuracy: res.accuracy,
          coords: res.coords,
          district,
          dong,
          address,
          message: `현재 위치(${district} ${dong})${accSuffix}로 갱신되었습니다.`,
        };
      }

      const errInfo: LocationErrorInfo = res.error ?? {
        code: 2,
        reason: 'unavailable',
        label: '위치 확인 불가',
        message: '현재 위치를 가져오지 못했습니다. 위치 권한과 기기 설정을 확인 후 다시 시도해 주세요.',
      };
      handleGeolocationFailure(errInfo, res.updatedAt);
      return {
        ok: false,
        source: 'error' as const,
        accuracy: null,
        coords: null,
        district: '',
        dong: '',
        address: '',
        error: errInfo,
        message: errInfo.message,
      };
    } finally {
      setIsLocating(false);
    }
  }, [applyLiveCoords, handleGeolocationFailure]);

  // First-entry standard navigator.geolocation.getCurrentPosition lookup (no IP or arbitrary fallback)
  useEffect(() => {
    let active = true;

    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'geolocation' })
        .then((status) => {
          if (!active) return;
          setLocationPermission(status.state);
          status.onchange = () => {
            if (!active) return;
            setLocationPermission(status.state);
            if (status.state === 'granted') {
              void refreshLiveLocation();
            }
          };
        })
        .catch(() => {
          // Ignore browsers without permissions.query support for geolocation
        });
    } else if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setLocationPermission('unsupported');
    }

    try {
      localStorage.removeItem(STORAGE_PINNED_LOC_KEY);
    } catch {
      // Ignore
    }

    setIsLocating(true);
    detectUserLocation()
      .then((res) => {
        if (!active) return;
        if (res.source === 'gps' && res.coords) {
          setLocationPermission('granted');
          void applyLiveCoords(res.coords, 'gps', res.accuracy, true, undefined, res.updatedAt);
        } else {
          const errInfo: LocationErrorInfo = res.error ?? {
            code: 2,
            reason: 'unavailable',
            label: '위치 확인 불가',
            message: '초기 위치 확인에 실패했습니다. 위치 권한을 확인한 뒤 다시 시도해 주세요.',
          };
          handleGeolocationFailure(errInfo, res.updatedAt);
        }
      })
      .finally(() => {
        if (active) setIsLocating(false);
      });

    return () => {
      active = false;
    };
  }, [applyLiveCoords, handleGeolocationFailure, refreshLiveLocation]);

  const isVerifiedUser = Boolean(authUser && authUser.emailVerified && isTokenVerified);

  // Real-time Firestore onSnapshot listeners (only when verified auth & JWT claim are ready)
  useEffect(() => {
    if (!authReady || !authUser || !authUser.emailVerified || !isTokenVerified) {
      setFirestoreDrains([]);
      setFirestoreReviews([]);
      setFavoriteIds([]);
      setIncorrectReports([]);
      setFirestoreCleanupEvents([]);
      setCleanupCertifications([]);
      setFirestorePosts([]);
      setNotifications([]);
      setPointTransactions([]);
      setPurchasedGifticons([]);
      setPointBalanceDoc({
        userId: '',
        balance: 0,
        totalEarned: 0,
        totalSpent: 0,
        totalRevoked: 0,
        updatedAt: '',
      });
      return;
    }

    const uid = authUser.uid;
    setDataLoading(true);

    const unsubs: Array<() => void> = [];

    // 1. User profile
    unsubs.push(
      onSnapshot(
        doc(db, 'users', uid),
        (snap) => {
          if (snap.exists()) {
            const d = snap.data();
            setUserProfile({
              uid,
              email: (d.email as string) || '',
              displayName: (d.displayName as string) || '수호대원',
              photoURL: d.photoURL as string | undefined,
              region: (d.region as string) || '서울특별시 강남구',
            });
          }
        },
        (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}`),
      ),
    );

    // 2. Point balance
    unsubs.push(
      onSnapshot(
        doc(db, 'point_balances', uid),
        (snap) => {
          if (snap.exists()) {
            const d = snap.data();
            setPointBalanceDoc({
              userId: uid,
              balance: Number(d.balance) || 0,
              totalEarned: Number(d.totalEarned) || 0,
              totalSpent: Number(d.totalSpent) || 0,
              totalRevoked: Number(d.totalRevoked) || 0,
              updatedAt: formatFirestoreTimestamp(d.updatedAt),
            });
          }
        },
        (err) => handleFirestoreError(err, OperationType.GET, `point_balances/${uid}`),
      ),
    );

    // 3. Point transactions ledger
    unsubs.push(
      onSnapshot(
        query(collection(db, 'point_transactions'), where('userId', '==', uid)),
        (snap) => {
          const items: PointTransaction[] = snap.docs
            .map((d) => {
              const raw = d.data();
              return {
                transactionId: d.id,
                userId: raw.userId as string,
                amount: Number(raw.amount) || 0,
                transactionType: raw.transactionType as PointTransaction['transactionType'],
                category: raw.category as PointTransaction['category'],
                relatedId: raw.relatedId as string,
                description: raw.description as string,
                createdAt: formatFirestoreTimestamp(raw.createdAt),
                _sortMs: raw.createdAt?.toMillis?.() ?? 0,
              };
            })
            .sort((a, b) => b._sortMs - a._sortMs)
            .map(({ _sortMs: _, ...rest }) => rest);
          setPointTransactions(items);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'point_transactions'),
      ),
    );

    // 4. Drain reports
    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'drain_reports'),
          where('status', 'in', ['normal', 'caution', 'danger', 'inspecting']),
        ),
        (snap) => {
          const items: DrainFacility[] = snap.docs
            .map((d) => {
              const raw = d.data();
              const ai = (raw.aiAnalysis || {}) as Partial<GeminiAnalysisResult>;
              const rawSituations = Array.isArray(raw.situations) ? (raw.situations as string[]) : [];
              const rawReportType = (raw.reportType as string) || '';
              const isFloodReport = rawReportType.includes('침수');
              return {
                id: d.id,
                manageNo: (raw.manageNo as string) || d.id.slice(0, 10),
                name: (raw.name as string) || (isFloodReport ? '시민 침수 제보' : '시민 제보 빗물받이'),
                district: (raw.district as string) || '서울특별시 강남구',
                address: (raw.address as string) || '',
                lat: Number(raw.lat) || 37.498,
                lng: Number(raw.lng) || 127.027,
                status: (raw.status as DrainStatus) || 'caution',
                photoUrl:
                  (raw.imageURL as string) || (isFloodReport ? '' : SEED_DRAINS[0].photoUrl),
                aiReport: {
                  clogPercent: Number(ai.clogPercent ?? (isFloodReport ? 75 : 60)),
                  debrisType:
                    Array.isArray(ai.detectedObjects) && ai.detectedObjects.length > 0
                      ? ai.detectedObjects.join(', ')
                      : rawReportType || (isFloodReport ? '도로·보행로 침수 제보' : '시민 현장 제보'),
                  riskLevel:
                    (ai.riskLevel as '안전' | '주의' | '위험') ||
                    (raw.status === 'danger' ? '위험' : '주의'),
                  recommendation:
                    (ai.recommendation as string) ||
                    (raw.description as string) ||
                    (isFloodReport
                      ? '침수 구역 접근을 자제하고 안전한 우회 경로를 이용해 주세요.'
                      : '현장 확인 필요'),
                  verifiedAt: formatFirestoreTimestamp(raw.createdAt),
                },
                roadviewHeading: 45,
                roadviewDescription: (raw.address as string) || '현장 제보 위치',
                updatedAt: formatFirestoreTimestamp(raw.updatedAt),
                isEmergencyFloodReport: isFloodReport || raw.status === 'danger',
                floodDepthLabel: isFloodReport ? rawSituations[0] || rawReportType : undefined,
                dataSource: 'firestore' as const,
                userId: raw.userId as string,
                authorName: raw.authorName as string,
                reportType: rawReportType,
                situations: rawSituations,
                description: raw.description as string,
                extraImages: Array.isArray(raw.extraImages) ? (raw.extraImages as string[]) : [],
                reportPhotoUrl: (raw.imageURL as string) || undefined,
                aiAnalysis: raw.aiAnalysis ? (raw.aiAnalysis as GeminiAnalysisResult) : undefined,
                _sortMs: raw.createdAt?.toMillis?.() ?? 0,
              };
            })
            .sort((a, b) => b._sortMs - a._sortMs)
            .map(({ _sortMs: _, ...rest }) => rest);
          setFirestoreDrains(items);
          setDataLoading(false);
        },
        (err) => {
          setDataLoading(false);
          handleFirestoreError(err, OperationType.LIST, 'drain_reports');
        },
      ),
    );

    // 5. Reviews
    unsubs.push(
      onSnapshot(
        query(collection(db, 'reviews'), where('rating', 'in', [1, 2, 3, 4, 5])),
        (snap) => {
          const items: DrainReview[] = snap.docs
            .map((d) => {
              const raw = d.data();
              return {
                id: d.id,
                facilityId: raw.facilityId as string,
                userId: raw.userId as string,
                authorName: raw.authorName as string,
                rating: Number(raw.rating) || 5,
                content: raw.content as string,
                checks: Array.isArray(raw.checks) ? (raw.checks as string[]) : [],
                createdAt: formatFirestoreTimestamp(raw.createdAt),
                isMine: raw.userId === uid,
                _sortMs: raw.createdAt?.toMillis?.() ?? 0,
              };
            })
            .sort((a, b) => b._sortMs - a._sortMs)
            .map(({ _sortMs: _, ...rest }) => rest);
          setFirestoreReviews(items);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'reviews'),
      ),
    );

    // 6. Favorites
    unsubs.push(
      onSnapshot(
        query(collection(db, 'favorites'), where('userId', '==', uid)),
        (snap) => {
          setFavoriteIds(snap.docs.map((d) => d.data().facilityId as string));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'favorites'),
      ),
    );

    // 7. Incorrect reports
    unsubs.push(
      onSnapshot(
        query(collection(db, 'incorrect_reports'), where('userId', '==', uid)),
        (snap) => {
          setIncorrectReports(
            snap.docs.map((d) => {
              const raw = d.data();
              return {
                id: d.id,
                facilityId: raw.facilityId as string,
                userId: raw.userId as string,
                reportType: raw.reportType as IncorrectInfoReport['reportType'],
                reason: raw.reason as string,
                createdAt: formatFirestoreTimestamp(raw.createdAt),
                isMine: true,
              };
            }),
          );
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'incorrect_reports'),
      ),
    );

    // 8. Cleanup events
    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'cleanup_events'),
          where('status', 'in', ['recruiting', 'full', 'completed']),
        ),
        (snap) => {
          const items: CleanupEvent[] = snap.docs
            .map((d) => {
              const raw = d.data();
              const normalized = normalizeCleanupParticipants({
                userId: raw.userId as string | undefined,
                authorName: raw.authorName as string | undefined,
                participantIds: Array.isArray(raw.participantIds) ? (raw.participantIds as string[]) : [],
                participantNames: Array.isArray(raw.participantNames)
                  ? (raw.participantNames as string[])
                  : [],
              });
              return {
                eventId: d.id,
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
                participantIds: normalized.participantIds,
                participantNames: normalized.participantNames,
                description: raw.description as string,
                imageURL: raw.imageURL as string | undefined,
                riskLevel: (raw.riskLevel as CleanupEvent['riskLevel']) || '주의',
                status: (raw.status as CleanupEvent['status']) || 'recruiting',
                createdAt: formatFirestoreTimestamp(raw.createdAt),
                updatedAt: formatFirestoreTimestamp(raw.updatedAt),
                _sortMs: raw.createdAt?.toMillis?.() ?? 0,
              };
            })
            .sort((a, b) => b._sortMs - a._sortMs)
            .map(({ _sortMs: _, ...rest }) => rest);
          setFirestoreCleanupEvents(items);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'cleanup_events'),
      ),
    );

    // 9. Cleanup certifications
    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'cleanup_certifications'),
          where('status', 'in', ['approved', 'pending']),
        ),
        (snap) => {
          const items: CleanupCertification[] = snap.docs
            .map((d) => {
              const raw = d.data();
              return {
                certificationId: d.id,
                userId: raw.userId as string,
                authorName: raw.authorName as string,
                eventId: raw.eventId as string | undefined,
                address: raw.address as string,
                lat: Number(raw.lat) || 37.498,
                lng: Number(raw.lng) || 127.027,
                beforeImage: raw.beforeImage as string,
                afterImage: raw.afterImage as string,
                description: raw.description as string,
                aiVerification: raw.aiVerification as CleanupVerificationResult | undefined,
                status: (raw.status as CleanupCertification['status']) || 'approved',
                createdAt: formatFirestoreTimestamp(raw.createdAt),
                updatedAt: formatFirestoreTimestamp(raw.updatedAt),
                _sortMs: raw.createdAt?.toMillis?.() ?? 0,
              };
            })
            .sort((a, b) => b._sortMs - a._sortMs)
            .map(({ _sortMs: _, ...rest }) => rest);
          setCleanupCertifications(items);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'cleanup_certifications'),
      ),
    );

    // 10. Community posts
    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'community_posts'),
          where('category', 'in', ['청소팀 모집', '자유 소통']),
        ),
        (snap) => {
          const items: CommunityPost[] = snap.docs
            .map((d) => {
              const raw = d.data();
              return {
                postId: d.id,
                userId: raw.userId as string,
                authorName: raw.authorName as string,
                category: raw.category as CommunityCategory,
                title: raw.title as string,
                content: raw.content as string,
                location: raw.location as string,
                imageURL: raw.imageURL as string | undefined,
                linkedEventId: raw.linkedEventId as string | undefined,
                likedBy: Array.isArray(raw.likedBy) ? (raw.likedBy as string[]) : [],
                likesCount: Number(raw.likesCount) || 0,
                commentCount: Number(raw.commentCount) || 0,
                pointsBadge: raw.pointsBadge ? Number(raw.pointsBadge) : undefined,
                createdAt: formatFirestoreTimestamp(raw.createdAt),
                updatedAt: formatFirestoreTimestamp(raw.updatedAt),
                _sortMs: raw.createdAt?.toMillis?.() ?? 0,
              };
            })
            .sort((a, b) => {
              const aStarter = a.postId.startsWith('seed-post-');
              const bStarter = b.postId.startsWith('seed-post-');
              if (aStarter !== bStarter) return aStarter ? 1 : -1;
              if (aStarter && bStarter) return a.postId.localeCompare(b.postId);
              return b._sortMs - a._sortMs;
            })
            .map(({ _sortMs: _, ...rest }) => rest);
          setFirestorePosts(items);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'community_posts'),
      ),
    );

    if (authUser.emailVerified) {
      void seedInitialCommunityPostsOnce(uid).catch(() => {
        // Fallback starter data remains visible even if initial seeding fails
      });
    }

    // 11. Notifications
    unsubs.push(
      onSnapshot(
        query(collection(db, 'notifications'), where('userId', '==', uid)),
        (snap) => {
          const items: AppNotification[] = snap.docs
            .map((d) => {
              const raw = d.data();
              return {
                notificationId: d.id,
                userId: raw.userId as string,
                type: raw.type as AppNotification['type'],
                title: raw.title as string,
                content: raw.content as string,
                relatedId: raw.relatedId as string | undefined,
                targetPath: raw.targetPath as string | undefined,
                isRead: Boolean(raw.isRead),
                createdAt: formatFirestoreTimestamp(raw.createdAt),
                _sortMs: raw.createdAt?.toMillis?.() ?? 0,
              };
            })
            .sort((a, b) => b._sortMs - a._sortMs)
            .map(({ _sortMs: _, ...rest }) => rest);
          setNotifications(items);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'notifications'),
      ),
    );

    // 12. Purchased gifticons
    unsubs.push(
      onSnapshot(
        query(collection(db, 'purchased_gifticons'), where('userId', '==', uid)),
        (snap) => {
          const items: PurchasedGifticon[] = snap.docs
            .map((d) => {
              const raw = d.data();
              return {
                gifticonId: d.id,
                userId: raw.userId as string,
                itemId: raw.itemId as string,
                itemName: raw.itemName as string,
                brand: raw.brand as string,
                price: Number(raw.price) || 0,
                barcode: raw.barcode as string,
                pin: raw.pin as string,
                expireDate: raw.expireDate as string,
                isUsed: Boolean(raw.isUsed),
                usedAt: raw.usedAt as string | undefined,
                createdAt: formatFirestoreTimestamp(raw.createdAt),
                _sortMs: raw.createdAt?.toMillis?.() ?? 0,
              };
            })
            .sort((a, b) => b._sortMs - a._sortMs)
            .map(({ _sortMs: _, ...rest }) => rest);
          setPurchasedGifticons(items);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'purchased_gifticons'),
      ),
    );

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, authUser, authUser?.emailVerified, isTokenVerified]);

  const selectedDistrict = useMemo(() => {
    const preset = SEOUL_DISTRICTS.find((d) => d.name === selectedDistrictName);
    let base: DistrictOption;
    if (isAutoLocation) {
      const hasResolved = locationSource === 'gps' || locationSource === 'manual';
      const resolvedName =
        detectedDistrictName ||
        (hasResolved && currentDong !== '위치 확인 중...' ? currentDong : '') ||
        (locationError ? '위치 확인 실패' : '위치 확인 중');
      const shortName =
        detectedDistrictName.split(' ').filter(Boolean).slice(-1)[0] ||
        (hasResolved && currentDong !== '위치 확인 중...' ? currentDong : '') ||
        (locationError ? '위치 오류' : '위치 확인 중');
      const useLive = Boolean(liveWeather && !weatherStatus.isTestData);
      const defaultPrecip = useLive
        ? liveWeather!.precipitationMm
        : (preset?.precipitationMm ?? liveWeather?.precipitationMm ?? 0);
      const defaultPty = useLive
        ? liveWeather!.ptyCode
        : (preset?.ptyCode ?? liveWeather?.ptyCode ?? 0);
      const defaultWeatherLabel = useLive
        ? liveWeather!.weatherLabel
        : preset?.weatherLabel ?? liveWeather?.weatherLabel ?? '맑음 · 강수량 0.0mm/h';
      base = {
        name: resolvedName,
        shortName,
        center: userLocation,
        precipitationMm: defaultPrecip,
        ptyCode: defaultPty,
        weatherLabel: defaultWeatherLabel,
      };
    } else {
      const useLive = Boolean(liveWeather && !weatherStatus.isTestData);
      base = preset
        ? {
            ...preset,
            ...(useLive
              ? {
                  precipitationMm: liveWeather!.precipitationMm,
                  ptyCode: liveWeather!.ptyCode,
                  weatherLabel: liveWeather!.weatherLabel,
                }
              : {}),
          }
        : {
            name: selectedDistrictName || '지역 선택',
            shortName: selectedDistrictName.split(' ').slice(-1)[0] || '지역 선택',
            center: userLocation,
            precipitationMm: liveWeather?.precipitationMm ?? 0,
            ptyCode: liveWeather?.ptyCode ?? 0,
            weatherLabel: liveWeather?.weatherLabel ?? '맑음 · 강수량 0.0mm/h',
          };
    }

    if (simulateHeavyRain) {
      return {
        ...base,
        precipitationMm: Math.max(base.precipitationMm, 36.0),
        ptyCode: 1,
        weatherLabel: '호우 경보 임계 초과 · 36.0mm/h',
      };
    }
    return base;
  }, [
    selectedDistrictName,
    isAutoLocation,
    locationSource,
    locationError,
    detectedDistrictName,
    currentDong,
    userLocation,
    liveWeather,
    weatherStatus.isTestData,
    simulateHeavyRain,
  ]);

  // Query backend weather-mode API only after active coordinates are ready
  useEffect(() => {
    if (isAutoLocation && locationSource !== 'gps' && locationSource !== 'manual') {
      return;
    }
    const weatherCoords = isAutoLocation ? userLocation : selectedDistrict.center;
    if (!weatherCoords) return;
    let active = true;
    const weatherLabel =
      isAutoLocation && detectedDistrictName
        ? detectedDistrictName
        : isAutoLocation && currentDong
          ? currentDong
          : selectedDistrict.name;
    fetch(
      `/api/weather-mode?lat=${weatherCoords.lat}&lng=${weatherCoords.lng}&district=${encodeURIComponent(weatherLabel)}`,
      { cache: 'no-store' },
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        const mm = Number(data.precipitationMm ?? 0) || 0;
        const dailyMm =
          typeof data.dailyPrecipitationMm === 'number' && Number.isFinite(data.dailyPrecipitationMm)
            ? data.dailyPrecipitationMm
            : null;
        const precipText =
          dailyMm !== null ? `일 강수량 ${dailyMm.toFixed(1)}mm` : `강수량 ${mm.toFixed(1)}mm/h`;
        const pty = Number(data.ptyCode ?? 0) || 0;
        const sky = Number(data.skyCode ?? 1) || 1;
        const temp =
          typeof data.temperatureC === 'number' && Number.isFinite(data.temperatureC)
            ? data.temperatureC
            : null;
        const tempStr = temp !== null ? `${temp}°C · ` : '';
        const skyText = sky === 4 ? '흐림' : sky === 3 ? '구름많음' : '맑음';
        const ptyText =
          pty === 2 ? '비/눈' : pty === 3 ? '눈' : pty === 5 ? '빗방울' : pty === 6 || pty === 7 ? '눈날림' : '비';
        const conditionText =
          mm >= 30
            ? '호우 경보'
            : mm >= 15
              ? '집중 호우'
              : mm > 0 || pty > 0
                ? ptyText
                : skyText;
        const label =
          mm >= 30
            ? `호우 경보 임계 초과 · ${tempStr}${mm.toFixed(1)}mm/h`
            : mm >= 15
              ? `집중 호우 주의 · ${tempStr}강수량 ${mm.toFixed(1)}mm/h`
              : mm > 0 || pty > 0
                ? `${ptyText} · ${tempStr}${precipText}`
                : `${skyText} · ${tempStr}${precipText}`;
        setLiveWeather({
          precipitationMm: mm,
          ptyCode: pty,
          weatherLabel: label,
        });
        setWeatherStatus({
          source: data.source || 'test-seed',
          isTestData: Boolean(data.isTestData),
          notice: data.notice || '',
          updatedAt: new Date(data.updatedAt || Date.now()).toLocaleTimeString('ko-KR', {
            hour: '2-digit',
            minute: '2-digit',
          }),
          conditionText,
          temperatureC: temp,
          dailyPrecipitationMm: dailyMm,
          precipitationMm: mm,
          ptyCode: pty,
          skyCode: sky,
        });
      })
      .catch(() => {
        // Keep fallback weatherStatus
      });
    return () => {
      active = false;
    };
  }, [
    isAutoLocation,
    locationSource,
    userLocation,
    detectedDistrictName,
    selectedDistrict.name,
    selectedDistrict.center,
    currentDong,
  ]);

  const setSelectedDistrictByName = useCallback(
    (name: string) => {
      setIsAutoLocation(false);
      isAutoLocationRef.current = false;
      setSelectedDistrictName(name);
      try {
        localStorage.setItem(STORAGE_DISTRICT_KEY, name);
      } catch {
        // Ignore
      }
      if (authUser && authUser.emailVerified && userProfile) {
        void updateUserProfileDoc(authUser.uid, {
          displayName: userProfile.displayName,
          region: name,
        }).catch(() => {});
      }
      const target = SEOUL_DISTRICTS.find((d) => d.name === name);
      if (target) {
        showToast(`${target.shortName} 지역으로 전환되었습니다.`, 'info');
      }
    },
    [authUser, userProfile, showToast],
  );

  const updateProfile = useCallback(
    async (updates: { displayName: string; region: string; photoURL?: string }) => {
      if (!authUser) return;
      await updateUserProfileDoc(authUser.uid, updates);
      showToast('프로필 정보가 저장되었습니다.', 'success');
    },
    [authUser, showToast],
  );

  const signOutUser = useCallback(async () => {
    await signOut(auth);
    showToast('로그아웃되었습니다.', 'info');
  }, [showToast]);

  // Deduplicated merged datasets (Firestore live docs take precedence over test seeds)
  const drains = useMemo(() => {
    const seenManage = new Set(firestoreDrains.map((d) => d.manageNo));
    const seedFiltered = SEED_DRAINS.filter((s) => !seenManage.has(s.manageNo)).map((s) => ({
      ...s,
      dataSource: s.dataSource ?? ('test-seed' as const),
    }));
    return [...firestoreDrains, ...seedFiltered];
  }, [firestoreDrains]);

  const floodZones = useMemo(
    () => SEED_FLOOD_ZONES.map((z) => ({ ...z, dataSource: 'test-seed' as const })),
    [],
  );

  const shelters = useMemo(
    () =>
      SEED_SHELTERS.map((s) => ({
        ...s,
        accessStatus: s.accessStatus ?? ('accessible' as const),
        dataSource: s.dataSource ?? ('public-api' as const),
      })),
    [],
  );

  const reviews = useMemo(() => {
    return [...firestoreReviews, ...SEED_REVIEWS];
  }, [firestoreReviews]);

  const cleanupEvents = useMemo(() => {
    const liveIds = new Set(firestoreCleanupEvents.map((e) => e.eventId));
    const fallbackSeeds = SEED_CLEANUP_EVENTS.filter((s) => !liveIds.has(s.eventId));
    return [...firestoreCleanupEvents, ...fallbackSeeds];
  }, [firestoreCleanupEvents]);

  const communityPosts = useMemo(() => {
    const liveIds = new Set(firestorePosts.map((p) => p.postId));
    const fallbackSeeds = SEED_COMMUNITY_POSTS.filter((s) => !liveIds.has(s.postId));
    return [...firestorePosts, ...fallbackSeeds];
  }, [firestorePosts]);

  // Action wrappers
  const toggleFavorite = useCallback(
    async (facilityId: string) => {
      if (!authUser || !authUser.emailVerified) {
        showToast('로그인 및 이메일 인증 후 이용할 수 있습니다.', 'warning');
        return;
      }
      const target = drains.find((d) => d.id === facilityId);
      const currentlyFavorited = favoriteIds.includes(facilityId);
      await toggleFavoriteDoc({
        uid: authUser.uid,
        facilityId,
        name: target?.name || '빗물받이 시설',
        address: target?.address || '',
        currentlyFavorited,
      });
      showToast(
        currentlyFavorited ? '북마크에서 해제했습니다.' : '관심 빗물받이에 북마크했습니다.',
        currentlyFavorited ? 'info' : 'success',
      );
    },
    [authUser, drains, favoriteIds, showToast],
  );

  const addReview = useCallback(
    async (facilityId: string, rating: number, content: string, checks: string[]) => {
      if (!authUser || !authUser.emailVerified) {
        showToast('로그인 후 리뷰를 작성할 수 있습니다.', 'warning');
        return;
      }
      await createReviewDoc({
        uid: authUser.uid,
        authorName: userProfile?.displayName || '수호대원',
        facilityId,
        rating,
        content,
        checks,
      });
      triggerPointsModal(POINT_POLICY.REVIEW_CREATE, '빗물받이 현장 점검 리뷰 등록');
    },
    [authUser, userProfile, showToast, triggerPointsModal],
  );

  const updateReview = useCallback(
    async (reviewId: string, rating: number, content: string, checks: string[]) => {
      await updateReviewDoc(reviewId, { rating, content, checks });
      showToast('현장 점검 리뷰가 수정되었습니다.', 'success');
    },
    [showToast],
  );

  const deleteReview = useCallback(
    async (reviewId: string) => {
      if (!authUser) return;
      await deleteReviewDoc(authUser.uid, reviewId);
      showToast('현장 점검 리뷰가 삭제되고 적립 포인트가 조정되었습니다.', 'info');
    },
    [authUser, showToast],
  );

  const addIncorrectReport = useCallback(
    async (facilityId: string, reportType: IncorrectInfoReport['reportType'], reason: string) => {
      if (!authUser || !authUser.emailVerified) {
        showToast('로그인 후 신고할 수 있습니다.', 'warning');
        return;
      }
      await createIncorrectReportDoc({ uid: authUser.uid, facilityId, reportType, reason });
      showToast('잘못된 정보 수정 요청이 접수되었습니다.', 'success');
    },
    [authUser, showToast],
  );

  const updateIncorrectReport = useCallback(
    async (reportId: string, reportType: IncorrectInfoReport['reportType'], reason: string) => {
      await updateIncorrectReportDoc(reportId, reportType, reason);
      showToast('신고 내역이 수정되었습니다.', 'success');
    },
    [showToast],
  );

  const deleteIncorrectReport = useCallback(
    async (reportId: string) => {
      await deleteIncorrectReportDoc(reportId);
      showToast('신고 내역이 삭제되었습니다.', 'info');
    },
    [showToast],
  );

  const resolveAuthorName = useCallback(() => {
    if (!authUser) return '수호대원';
    return (
      userProfile?.displayName?.trim() ||
      authUser.displayName?.trim() ||
      authUser.email?.split('@')[0]?.trim() ||
      '수호대원'
    );
  }, [authUser, userProfile?.displayName]);

  const submitDrainReport = useCallback(
    async (input: {
      name: string;
      district: string;
      address: string;
      lat: number;
      lng: number;
      status: DrainStatus;
      reportType: string;
      situations: string[];
      description: string;
      imageURL: string;
      extraImages?: string[];
      aiAnalysis?: GeminiAnalysisResult;
      reportCategory?: 'drain' | 'flood';
    }) => {
      if (!authUser || !authUser.emailVerified) {
        throw new Error('로그인 및 이메일 인증이 필요합니다.');
      }
      const authorName = resolveAuthorName();
      const created = await createDrainReportDoc({
        uid: authUser.uid,
        authorName,
        ...input,
      });
      const isFloodReport =
        input.reportCategory === 'flood' || input.reportType.includes('침수');
      const optimisticDrain: DrainFacility = {
        id: created.reportId,
        manageNo: created.manageNo,
        name: input.name,
        district: input.district,
        address: input.address,
        lat: input.lat,
        lng: input.lng,
        status: input.status,
        photoUrl: input.imageURL,
        aiReport: {
          clogPercent: Number(input.aiAnalysis?.clogPercent ?? (isFloodReport ? 75 : 60)),
          debrisType:
            input.aiAnalysis?.detectedObjects && input.aiAnalysis.detectedObjects.length > 0
              ? input.aiAnalysis.detectedObjects.join(', ')
              : input.reportType || (isFloodReport ? '도로·보행로 침수 제보' : '시민 현장 제보'),
          riskLevel:
            input.aiAnalysis?.riskLevel || (input.status === 'danger' ? '위험' : '주의'),
          recommendation:
            input.aiAnalysis?.recommendation ||
            input.description ||
            (isFloodReport
              ? '침수 구역 접근을 자제하고 안전한 우회 경로를 이용해 주세요.'
              : '현장 확인 필요'),
          verifiedAt: '방금 전',
        },
        roadviewHeading: 45,
        roadviewDescription: input.address || '현장 제보 위치',
        updatedAt: '방금 전',
        isEmergencyFloodReport: isFloodReport || input.status === 'danger',
        floodDepthLabel: isFloodReport ? input.situations[0] || input.reportType : undefined,
        dataSource: 'firestore',
        userId: authUser.uid,
        authorName,
        reportType: input.reportType,
        situations: input.situations,
        description: input.description,
        extraImages: input.extraImages,
        reportPhotoUrl: input.imageURL || undefined,
        aiAnalysis: input.aiAnalysis,
      };
      setFirestoreDrains((prev) =>
        prev.some((d) => d.id === optimisticDrain.id) ? prev : [optimisticDrain, ...prev],
      );
      return created;
    },
    [authUser, resolveAuthorName],
  );

  const editDrainReport = useCallback(
    async (
      reportId: string,
      updates: {
        name: string;
        district?: string;
        address: string;
        lat?: number;
        lng?: number;
        status: DrainStatus;
        reportType?: string;
        situations?: string[];
        description: string;
        imageURL?: string;
        extraImages?: string[];
        aiAnalysis?: GeminiAnalysisResult;
      },
    ) => {
      await updateDrainReportDoc(reportId, updates);
      setFirestoreDrains((prev) =>
        prev.map((d) => {
          if (d.id !== reportId) return d;
          const nextReportType = updates.reportType ?? d.reportType ?? '';
          const isFloodReport = nextReportType.includes('침수');
          return {
            ...d,
            name: updates.name,
            district: updates.district ?? d.district,
            address: updates.address,
            lat: updates.lat ?? d.lat,
            lng: updates.lng ?? d.lng,
            status: updates.status,
            reportType: nextReportType,
            situations: updates.situations ?? d.situations,
            description: updates.description,
            photoUrl:
              updates.imageURL !== undefined
                ? updates.imageURL || (isFloodReport ? '' : SEED_DRAINS[0].photoUrl)
                : d.photoUrl,
            reportPhotoUrl: updates.imageURL !== undefined ? updates.imageURL || undefined : d.reportPhotoUrl,
            extraImages: updates.extraImages ?? d.extraImages,
            aiAnalysis: updates.aiAnalysis ?? d.aiAnalysis,
            isEmergencyFloodReport: isFloodReport || updates.status === 'danger',
            floodDepthLabel: isFloodReport
              ? (updates.situations ?? d.situations)?.[0] || nextReportType
              : undefined,
            updatedAt: '방금 전',
          };
        }),
      );
      showToast('제보 내용이 수정되었습니다.', 'success');
    },
    [showToast],
  );

  const removeDrainReport = useCallback(
    async (reportId: string) => {
      if (!authUser) return;
      await deleteDrainReportDoc(authUser.uid, reportId);
      setFirestoreDrains((prev) => prev.filter((d) => d.id !== reportId));
      showToast('제보가 삭제되고 지급된 50P가 회수되었습니다.', 'info');
    },
    [authUser, showToast],
  );

  const createCleanupEvent = useCallback(
    async (input: {
      title: string;
      district: string;
      address: string;
      lat: number;
      lng: number;
      date: string;
      time: string;
      capacity: number;
      description: string;
      imageURL?: string;
      riskLevel: '위험' | '주의' | '안전';
    }) => {
      if (!authUser || !authUser.emailVerified) {
        throw new Error('로그인 및 이메일 인증이 필요합니다.');
      }
      const authorName = resolveAuthorName();
      const res = await createCleanupEventAndPost({
        uid: authUser.uid,
        authorName,
        ...input,
      });
      const optimisticEvent: CleanupEvent = {
        eventId: res.eventId,
        userId: authUser.uid,
        authorName,
        title: input.title,
        district: input.district,
        address: input.address,
        lat: input.lat,
        lng: input.lng,
        date: input.date,
        time: input.time,
        capacity: input.capacity,
        participantIds: [authUser.uid],
        participantNames: [authorName],
        description: input.description,
        imageURL: input.imageURL,
        riskLevel: input.riskLevel,
        status: 'recruiting',
        createdAt: '방금 전',
        updatedAt: '방금 전',
      };
      setFirestoreCleanupEvents((prev) =>
        prev.some((e) => e.eventId === optimisticEvent.eventId)
          ? prev
          : [optimisticEvent, ...prev],
      );
      showToast('청소팀 모집이 생성되어 커뮤니티와 지도에 반영되었습니다.', 'success');
      return res;
    },
    [authUser, resolveAuthorName, showToast],
  );

  const toggleJoinCleanup = useCallback(
    async (event: CleanupEvent) => {
      if (!authUser || !authUser.emailVerified) {
        showToast('로그인 및 이메일 인증 후 참여할 수 있습니다.', 'warning');
        return undefined;
      }
      if (!isTokenVerified) {
        await authUser.getIdToken(true);
      }
      const displayName = resolveAuthorName();
      const result = await toggleJoinCleanupEvent({
        eventId: event.eventId,
        uid: authUser.uid,
        displayName,
        initialEvent:
          event.isSeed || event.eventId.startsWith('post-') ? event : undefined,
      });
      showToast(
        result.joined
          ? `청소팀 참여 신청이 완료되었습니다! (${result.participantCount}/${result.capacity}명)`
          : '청소팀 참여를 취소했습니다.',
        result.joined ? 'success' : 'info',
      );
      return result;
    },
    [authUser, isTokenVerified, resolveAuthorName, showToast],
  );

  const editCleanupEvent = useCallback(
    async (
      eventId: string,
      updates: { title: string; date: string; time: string; capacity: number; description: string },
    ) => {
      await updateCleanupEventDoc(eventId, updates);
      showToast('청소팀 모집 정보가 수정되었습니다.', 'success');
    },
    [showToast],
  );

  const removeCleanupEvent = useCallback(
    async (eventId: string) => {
      await deleteCleanupEventDoc(eventId);
      showToast('청소팀 모집이 삭제되었습니다.', 'info');
    },
    [showToast],
  );

  const submitCleanupCertification = useCallback(
    async (input: {
      eventId?: string;
      address: string;
      lat: number;
      lng: number;
      beforeImage: string;
      afterImage: string;
      description: string;
      aiVerification: CleanupVerificationResult;
    }) => {
      if (!authUser || !authUser.emailVerified) {
        throw new Error('로그인 및 이메일 인증이 필요합니다.');
      }
      if (!input.aiVerification?.approved) {
        throw new Error('AI 청소 전·후 사진 검증을 통과해야 인증할 수 있습니다.');
      }
      if (input.beforeImage === input.afterImage) {
        throw new Error('청소 전 사진과 청소 후 사진이 동일합니다. 각각 다른 사진을 올려 주세요.');
      }
      const alreadySubmittedSamePhoto = cleanupCertifications.some(
        (c) =>
          c.userId === authUser.uid &&
          (c.afterImage === input.afterImage ||
            (c.beforeImage === input.beforeImage && c.afterImage === input.afterImage)),
      );
      if (alreadySubmittedSamePhoto) {
        throw new Error('이미 포인트가 적립된 사진입니다. 새로운 청소 현장 사진으로 인증해 주세요.');
      }
      const res = await createCleanupCertificationDoc({
        uid: authUser.uid,
        authorName: resolveAuthorName(),
        ...input,
      });
      triggerPointsModal(POINT_POLICY.CLEANUP_CERT, '빗물받이 청소 전·후 AI 정밀 인증 완료');
      return res;
    },
    [authUser, resolveAuthorName, cleanupCertifications, triggerPointsModal],
  );

  const removeCleanupCertification = useCallback(
    async (certificationId: string) => {
      if (!authUser) return;
      await deleteCleanupCertificationDoc(authUser.uid, certificationId);
      showToast('청소 인증이 삭제되고 지급 포인트가 회수되었습니다.', 'info');
    },
    [authUser, showToast],
  );

  const createPost = useCallback(
    async (input: {
      category: CommunityCategory;
      title: string;
      content: string;
      location: string;
      imageURL?: string;
    }) => {
      if (!authUser || !authUser.emailVerified) {
        throw new Error('로그인 및 이메일 인증이 필요합니다.');
      }
      const postId = await createCommunityPostDoc({
        uid: authUser.uid,
        authorName: resolveAuthorName(),
        ...input,
      });
      showToast('커뮤니티 게시글이 등록되었습니다.', 'success');
      return postId;
    },
    [authUser, resolveAuthorName, showToast],
  );

  const editPost = useCallback(
    async (
      postId: string,
      updates: { category: CommunityCategory; title: string; content: string; location: string },
    ) => {
      await updateCommunityPostDoc(postId, updates);
      showToast('게시글이 수정되었습니다.', 'success');
    },
    [showToast],
  );

  const removePost = useCallback(
    async (postId: string) => {
      await deleteCommunityPostDoc(postId);
      showToast('게시글이 삭제되었습니다.', 'info');
    },
    [showToast],
  );

  const toggleLikePost = useCallback(
    async (post: CommunityPost) => {
      if (!authUser || !authUser.emailVerified) {
        showToast('로그인 후 좋아요를 누를 수 있습니다.', 'warning');
        return;
      }
      await toggleCommunityLikeDoc(post.postId, authUser.uid, post);
    },
    [authUser, showToast],
  );

  const markNotificationRead = useCallback(async (notificationId: string) => {
    await markNotificationReadDoc(notificationId);
  }, []);

  const markAllNotificationsAsRead = useCallback(async () => {
    const unreadIds = notifications.filter((n) => !n.isRead).map((n) => n.notificationId);
    await markAllNotificationsRead(unreadIds);
    showToast('모든 알림을 읽음 처리했습니다.', 'info');
  }, [notifications, showToast]);

  const redeemGifticon = useCallback(
    async (item: GifticonCatalogItem) => {
      if (!authUser || !authUser.emailVerified) {
        throw new Error('로그인이 필요합니다.');
      }
      await redeemGifticonTransaction({ uid: authUser.uid, item });
      showToast(`${item.brand} ${item.name} 교환이 완료되었습니다!`, 'success');
    },
    [authUser, showToast],
  );

  const useGifticon = useCallback(
    async (gifticonId: string) => {
      await markGifticonUsed(gifticonId);
      showToast('기프티콘 사용 처리가 완료되었습니다.', 'success');
    },
    [showToast],
  );

  const awardCourseBonusPoints = useCallback(
    async (courseRunId: string, courseName: string, amount = 150) => {
      if (!authUser || !authUser.emailVerified) {
        throw new Error('로그인 및 이메일 인증이 필요합니다.');
      }
      const res = await awardCourseBonusDoc({
        uid: authUser.uid,
        courseRunId,
        courseName,
        amount,
      });
      if (res.awarded) {
        triggerPointsModal(amount, `${courseName} GPS 드로잉 정화 완주 보너스`);
      }
      return res;
    },
    [authUser, triggerPointsModal],
  );

  const unreadNotificationCount = useMemo(
    () => notifications.filter((n) => !n.isRead).length,
    [notifications],
  );

  const districtStats = useMemo(() => {
    const isNearUser = (lat: number, lng: number) =>
      isAutoLocation &&
      userLocation !== null &&
      getHaversineDistanceMeters(userLocation, { lat, lng }) <= 5000;

    const regionalLiveReports = firestoreDrains.filter(
      (d) => d.district === selectedDistrict.name || isNearUser(d.lat, d.lng),
    ).length;
    const regionalSeedReports = SEED_DRAINS.filter(
      (d) =>
        (d.district === selectedDistrict.name || isNearUser(d.lat, d.lng)) &&
        (d.status === 'danger' || d.status === 'caution'),
    ).length;
    const activeCleanups = cleanupEvents.filter(
      (e) =>
        (e.district === selectedDistrict.name || isNearUser(e.lat, e.lng)) &&
        e.status !== 'completed',
    ).length;
    const resolvedCerts =
      cleanupCertifications.length + firestoreDrains.filter((d) => d.status === 'normal').length;

    return {
      todayReports: regionalLiveReports + regionalSeedReports,
      cleaningInProgress: activeCleanups,
      resolvedCount: resolvedCerts + SEED_DRAINS.filter((d) => d.status === 'normal').length,
    };
  }, [
    firestoreDrains,
    cleanupEvents,
    cleanupCertifications,
    selectedDistrict.name,
    isAutoLocation,
    userLocation,
  ]);

  const value: AppStateContextValue = {
    authUser,
    authReady,
    isVerifiedUser,
    userProfile,
    updateProfile,
    signOutUser,

    selectedDistrict,
    setSelectedDistrictByName,
    simulateHeavyRain,
    setSimulateHeavyRain,
    weatherStatus,

    userLocation,
    locationSource,
    locationAccuracy,
    locationUpdatedAt,
    locationPermission,
    locationError,
    currentDong,
    currentAddress,
    isAutoLocation,
    isLocating,
    refreshLiveLocation,
    setCustomUserLocation,

    drains,
    floodZones,
    shelters,
    dataLoading,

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

    submitDrainReport,
    editDrainReport,
    removeDrainReport,

    cleanupEvents,
    createCleanupEvent,
    toggleJoinCleanup,
    editCleanupEvent,
    removeCleanupEvent,

    cleanupCertifications,
    submitCleanupCertification,
    removeCleanupCertification,

    communityPosts,
    createPost,
    editPost,
    removePost,
    toggleLikePost,

    notifications,
    unreadNotificationCount,
    markNotificationRead,
    markAllNotificationsAsRead,

    pointBalanceDoc,
    pointsBalance: pointBalanceDoc.balance,
    pointTransactions,
    purchasedGifticons,
    redeemGifticon,
    useGifticon,

    toasts,
    showToast,
    dismissToast,
    pointsModal,
    triggerPointsModal,
    closePointsModal,
    awardCourseBonusPoints,

    districtStats,
  };

  return <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>;
}

export function useAppState(): AppStateContextValue {
  const ctx = useContext(AppStateContext);
  if (!ctx) {
    throw new Error('useAppState must be used within AppStateProvider');
  }
  return ctx;
}
