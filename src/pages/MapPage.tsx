import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  ChevronLeft,
  List,
  LocateFixed,
  MapPin,
  Navigation,
  Search,
  Users,
  X,
} from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CleanupCertModal } from '../components/CleanupCertModal';
import { KakaoPostcodeModal, KakaoPostcodeSelection } from '../components/KakaoPostcodeModal';
import { CleanupEventSheet } from '../components/map/CleanupEventSheet';
import { DrainDetailSheet } from '../components/map/DrainDetailSheet';
import { FloodZoneDetailSheet } from '../components/map/FloodZoneDetailSheet';
import { InteractiveMapCanvas } from '../components/map/InteractiveMapCanvas';
import { SafeRoutePanel } from '../components/map/SafeRoutePanel';
import { ShelterDetailSheet } from '../components/map/ShelterDetailSheet';
import { ShelterListPanel } from '../components/map/ShelterListPanel';
import { SuhoCourseCompleteModal } from '../components/map/SuhoCourseCompleteModal';
import { SuhoCoursePanel } from '../components/map/SuhoCoursePanel';
import { useAppState } from '../context/AppStateContext';
import { SEONGDONG_CENTER, SEONGDONG_DRAINS } from '../data/seongdongDrains';
import {
  AppMode,
  CleanupEvent,
  DrainFacility,
  DrainStatus,
  EmergencyMapTab,
  FloodRiskZone,
  LatLng,
  NormalMapTab,
  SafeRoutePlan,
  ShelterFacility,
  SuhoCourseCheckpoint,
  SuhoCoursePlan,
  SuhoCourseThemeId,
} from '../types/suhodae';
import {
  fetchReverseGeocode,
  formatDistance,
  getHaversineDistanceMeters,
} from '../utils/geo';
import { matchKoreanQuery } from '../utils/koreanSearch';
import { getShelterMarkerSrc } from '../utils/shelterMarker';
import {
  generateSuhoCourses,
  renderCourseArtCardImage,
  slicePolylineByProgress,
} from '../utils/suhoCourses';

type DrainMapFilter = 'all' | 'cleanup' | 'reported' | 'needs_cleaning' | DrainStatus;

type ActiveOverlay =
  | { type: 'none' }
  | { type: 'drain'; drainId: string }
  | { type: 'cleanup'; eventId: string }
  | { type: 'flood'; zoneId: string }
  | { type: 'shelter-detail'; shelterId: string }
  | { type: 'route'; originLabel: string; destinationLabel: string; targetCoords: LatLng }
  | { type: 'shelters'; referencePoint: LatLng };

function buildSafeRoutePlan(
  origin: LatLng,
  target: LatLng,
  originLabel: string,
  destinationLabel: string,
): SafeRoutePlan {
  const mid1: LatLng = {
    lat: origin.lat + (target.lat - origin.lat) * 0.32 + 0.0011,
    lng: origin.lng + (target.lng - origin.lng) * 0.28 - 0.0009,
  };
  const mid2: LatLng = {
    lat: origin.lat + (target.lat - origin.lat) * 0.68 + 0.0008,
    lng: origin.lng + (target.lng - origin.lng) * 0.72 + 0.0006,
  };

  const d1 = getHaversineDistanceMeters(origin, mid1);
  const d2 = getHaversineDistanceMeters(mid1, mid2);
  const d3 = getHaversineDistanceMeters(mid2, target);
  const total = Math.max(240, d1 + d2 + d3);

  return {
    originLabel,
    destinationLabel,
    totalDistanceMeters: total,
    estimatedMinutes: Math.max(3, Math.round(total / 65)),
    safetySummary: '저지대 우회 완료',
    segments: [
      {
        id: 'seg-1',
        safety: 'danger',
        instruction: '저지대 침수 주의 구간 우회 후 인접 고지대 보도 진입',
        distanceMeters: Math.max(80, d1),
        points: [origin, mid1],
      },
      {
        id: 'seg-2',
        safety: 'caution',
        instruction: '간선도로 횡단보도 이동 (노면 물고임 주의)',
        distanceMeters: Math.max(90, d2),
        points: [mid1, mid2],
      },
      {
        id: 'seg-3',
        safety: 'safe',
        instruction: `${destinationLabel} 고지대 안전 보행로 도착`,
        distanceMeters: Math.max(70, d3),
        points: [mid2, target],
      },
    ],
  };
}

function isCitizenFloodReport(drain: DrainFacility): boolean {
  return Boolean(drain.reportType?.includes('침수') || drain.name?.includes('침수 제보'));
}

export function MapPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    selectedDistrict,
    userLocation,
    locationSource,
    locationAccuracy,
    locationError,
    currentDong,
    isAutoLocation,
    isLocating,
    refreshLiveLocation,
    setCustomUserLocation,
    drains,
    cleanupEvents,
    floodZones,
    shelters,
    showToast,
    awardCourseBonusPoints,
    createPost,
  } = useAppState();

  const initialMode: AppMode =
    searchParams.get('mode') === 'emergency' ? 'emergency' : 'normal';
  const [mode, setMode] = useState<AppMode>(initialMode);
  const [normalTab, setNormalTab] = useState<NormalMapTab>('drain');
  const [emergencyTab, setEmergencyTab] = useState<EmergencyMapTab>('flood');

  const [mapCenter, setMapCenter] = useState<LatLng | null>(
    isAutoLocation ? userLocation : selectedDistrict.center,
  );
  const mapCenterRef = useRef<LatLng | null>(mapCenter);
  mapCenterRef.current = mapCenter;
  const userManuallyPannedRef = useRef(false);
  const lastCenteredSourceRef = useRef<'idle' | 'error' | 'gps' | 'manual'>('idle');
  const pannedFocusKeyRef = useRef<string>('');
  const [overlay, setOverlay] = useState<ActiveOverlay>({ type: 'none' });
  const [selectedShelterId, setSelectedShelterId] = useState<string | null>(null);
  const [isListDrawerOpen, setIsListDrawerOpen] = useState(false);
  const [drainStatusFilter, setDrainStatusFilter] = useState<DrainMapFilter>('all');
  const [citizenReportCategory, setCitizenReportCategory] = useState<'all' | 'drain' | 'flood'>(
    'all',
  );
  const [zoomPreset, setZoomPreset] = useState<{
    zoom: number;
    kakaoLevel: number;
    seq: number;
  } | null>(null);

  // Location calibration / pin-pick mode
  const [isPickingLocation, setIsPickingLocation] = useState<boolean>(
    () => searchParams.get('pickLocation') === '1',
  );
  const [pickCenter, setPickCenter] = useState<LatLng | null>(userLocation);
  const [pickPreview, setPickPreview] = useState<{
    district: string;
    dong: string;
    address: string;
  }>({
    district: selectedDistrict.name,
    dong: currentDong,
    address: '지도를 움직여 내 위치를 맞춰주세요',
  });
  const [isResolvingPick, setIsResolvingPick] = useState(false);
  const [dismissedAccuracyBanner, setDismissedAccuracyBanner] = useState(false);

  // Search with 400ms debounce + Korean Chosung + live place search
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [isPostcodeOpen, setIsPostcodeOpen] = useState(false);
  const [placeSearchResults, setPlaceSearchResults] = useState<
    Array<{ placeName: string; addressName: string; lat: number; lng: number }>
  >([]);

  // Live navigation banner state
  const [isNavigating, setIsNavigating] = useState(false);

  // Suho Course (GPS Drawing Cleanup) state
  const [selectedCourseId, setSelectedCourseId] = useState<SuhoCourseThemeId>('droplet');
  const [isCourseRunning, setIsCourseRunning] = useState(false);
  const [courseProgress01, setCourseProgress01] = useState(0);
  const [stampedDrainIds, setStampedDrainIds] = useState<string[]>([]);
  const [certifiedDrainIds, setCertifiedDrainIds] = useState<string[]>([]);
  const [walkerCoords, setWalkerCoords] = useState<LatLng | null>(null);
  const [courseRunId, setCourseRunId] = useState<string>('');
  const [focusedCheckpointOrder, setFocusedCheckpointOrder] = useState<number | null>(null);
  const [isAnimatingCourseStep, setIsAnimatingCourseStep] = useState(false);
  const [certTargetDrain, setCertTargetDrain] = useState<DrainFacility | null>(null);
  const [completedCourseRun, setCompletedCourseRun] = useState<{
    course: SuhoCoursePlan;
    runId: string;
    stampedCount: number;
    certifiedCount: number;
    bonusClaimed: boolean;
  } | null>(null);
  const [isClaimingCourseBonus, setIsClaimingCourseBonus] = useState(false);
  const stepAnimRafRef = useRef<number | null>(null);

  useEffect(() => {
    const paramMode = searchParams.get('mode');
    const resolvedMode: AppMode =
      paramMode === 'emergency' ? 'emergency' : paramMode === 'normal' ? 'normal' : mode;
    if (paramMode === 'emergency' || paramMode === 'normal') {
      setMode(paramMode);
    }

    const paramTab = searchParams.get('tab');
    if (resolvedMode === 'emergency') {
      if (paramTab === 'flood' || paramTab === 'report' || paramTab === 'shelter') {
        setEmergencyTab(paramTab);
      }
    } else if (paramTab === 'drain' || paramTab === 'reports' || paramTab === 'course') {
      setNormalTab(paramTab);
      if (paramTab === 'reports') {
        setIsListDrawerOpen(true);
      }
    } else if (paramTab === 'flood') {
      setMode('emergency');
      setEmergencyTab('flood');
    }

    const action = searchParams.get('action');
    if (action === 'navigate_shelter' && shelters.length > 0) {
      const shelterId = searchParams.get('shelterId');
      const refOrigin = userLocation ?? selectedDistrict.center ?? SEONGDONG_CENTER;
      const targetShelter =
        (shelterId ? shelters.find((s) => s.id === shelterId) : null) ??
        [...shelters].sort(
          (a, b) =>
            getHaversineDistanceMeters(refOrigin, { lat: a.lat, lng: a.lng }) -
            getHaversineDistanceMeters(refOrigin, { lat: b.lat, lng: b.lng }),
        )[0];

      if (targetShelter) {
        setMode('emergency');
        setEmergencyTab('shelter');
        setSelectedShelterId(targetShelter.id);
        userManuallyPannedRef.current = true;
        setMapCenter({ lat: targetShelter.lat, lng: targetShelter.lng });
        setZoomPreset((prev) => ({
          zoom: 15.5,
          kakaoLevel: 4,
          seq: (prev?.seq ?? 0) + 1,
        }));
        setOverlay({
          type: 'route',
          originLabel: '현재 내 위치',
          destinationLabel: targetShelter.name,
          targetCoords: { lat: targetShelter.lat, lng: targetShelter.lng },
        });
        setIsNavigating(true);
      }
      const next = new URLSearchParams(searchParams);
      next.delete('action');
      next.delete('shelterId');
      setSearchParams(next, { replace: true });
    } else if (action === 'filter_drains') {
      const rawStatus = searchParams.get('status') || 'needs_cleaning';
      const validStatuses: Array<'all' | 'needs_cleaning' | DrainStatus> = [
        'all',
        'needs_cleaning',
        'danger',
        'caution',
        'normal',
        'inspecting',
      ];
      const nextFilter = validStatuses.includes(rawStatus as 'all' | 'needs_cleaning' | DrainStatus)
        ? (rawStatus as 'all' | 'needs_cleaning' | DrainStatus)
        : 'needs_cleaning';

      setMode('normal');
      setNormalTab('drain');
      setDrainStatusFilter(nextFilter);
      setOverlay({ type: 'none' });
      if (searchParams.get('openList') === '1') {
        setIsListDrawerOpen(true);
      }

      const refOrigin = userLocation ?? selectedDistrict.center ?? SEONGDONG_CENTER;
      const matching = drains.filter((d) =>
        nextFilter === 'all'
          ? true
          : nextFilter === 'needs_cleaning'
            ? d.status === 'danger' || d.status === 'caution'
            : d.status === nextFilter,
      );
      const nearestMatching = [...matching].sort(
        (a, b) =>
          getHaversineDistanceMeters(refOrigin, { lat: a.lat, lng: a.lng }) -
          getHaversineDistanceMeters(refOrigin, { lat: b.lat, lng: b.lng }),
      )[0];
      if (nearestMatching) {
        userManuallyPannedRef.current = true;
        setMapCenter({ lat: nearestMatching.lat, lng: nearestMatching.lng });
        setZoomPreset((prev) => ({
          zoom: 15.0,
          kakaoLevel: 5,
          seq: (prev?.seq ?? 0) + 1,
        }));
      }

      const next = new URLSearchParams(searchParams);
      next.delete('action');
      next.delete('status');
      next.delete('openList');
      setSearchParams(next, { replace: true });
    } else if (action === 'show_flood_risk') {
      setMode('emergency');
      setEmergencyTab('flood');

      const refOrigin = userLocation ?? selectedDistrict.center ?? SEONGDONG_CENTER;
      const closestZone = [...floodZones].sort(
        (a, b) =>
          getHaversineDistanceMeters(refOrigin, a.center) -
          getHaversineDistanceMeters(refOrigin, b.center),
      )[0];
      if (closestZone) {
        userManuallyPannedRef.current = true;
        setMapCenter(closestZone.center);
        setOverlay({ type: 'flood', zoneId: closestZone.id });
      } else {
        setOverlay({ type: 'none' });
      }
      const next = new URLSearchParams(searchParams);
      next.delete('action');
      setSearchParams(next, { replace: true });
    }

    const focusDrainId = searchParams.get('focusDrainId');
    const focusEventId = searchParams.get('focusEventId');
    const paramLat = Number(searchParams.get('lat'));
    const paramLng = Number(searchParams.get('lng'));
    const hasParamCoords =
      searchParams.get('lat') !== null &&
      searchParams.get('lng') !== null &&
      Number.isFinite(paramLat) &&
      Number.isFinite(paramLng);

    if (focusDrainId) {
      const targetDrain = drains.find((d) => d.id === focusDrainId);
      const isEmergencyFocus =
        paramMode === 'emergency' || Boolean(targetDrain?.reportType?.includes('침수'));
      if (isEmergencyFocus) {
        setMode('emergency');
        setEmergencyTab('report');
      } else {
        setMode('normal');
        setNormalTab('drain');
        setDrainStatusFilter('all');
      }
      const focusKey = `drain:${focusDrainId}`;
      if (targetDrain) {
        userManuallyPannedRef.current = true;
        setMapCenter({ lat: targetDrain.lat, lng: targetDrain.lng });
        setZoomPreset((prev) => ({ zoom: 16.2, kakaoLevel: 3, seq: (prev?.seq ?? 0) + 1 }));
        setOverlay({ type: 'drain', drainId: targetDrain.id });
        const next = new URLSearchParams(searchParams);
        next.delete('focusDrainId');
        next.delete('lat');
        next.delete('lng');
        setSearchParams(next, { replace: true });
      } else if (hasParamCoords && pannedFocusKeyRef.current !== focusKey) {
        pannedFocusKeyRef.current = focusKey;
        userManuallyPannedRef.current = true;
        setMapCenter({ lat: paramLat, lng: paramLng });
        setZoomPreset((prev) => ({ zoom: 16.2, kakaoLevel: 3, seq: (prev?.seq ?? 0) + 1 }));
      }
    } else if (focusEventId) {
      setMode('normal');
      setNormalTab('drain');
      setDrainStatusFilter('all');
      const focusKey = `event:${focusEventId}`;
      const targetEvent = cleanupEvents.find((e) => e.eventId === focusEventId);
      if (targetEvent) {
        userManuallyPannedRef.current = true;
        setMapCenter({ lat: targetEvent.lat, lng: targetEvent.lng });
        setZoomPreset((prev) => ({ zoom: 16.0, kakaoLevel: 3, seq: (prev?.seq ?? 0) + 1 }));
        setOverlay({ type: 'cleanup', eventId: targetEvent.eventId });
        const next = new URLSearchParams(searchParams);
        next.delete('focusEventId');
        next.delete('lat');
        next.delete('lng');
        setSearchParams(next, { replace: true });
      } else if (hasParamCoords && pannedFocusKeyRef.current !== focusKey) {
        pannedFocusKeyRef.current = focusKey;
        userManuallyPannedRef.current = true;
        setMapCenter({ lat: paramLat, lng: paramLng });
        setZoomPreset((prev) => ({ zoom: 16.0, kakaoLevel: 3, seq: (prev?.seq ?? 0) + 1 }));
      }
    }

    if (searchParams.get('pickLocation') === '1') {
      if (userLocation || mapCenterRef.current) {
        setIsPickingLocation(true);
        setOverlay({ type: 'none' });
        setPickCenter(userLocation ?? mapCenterRef.current);
      } else {
        setIsPickingLocation(false);
      }
    }
  }, [searchParams, userLocation, shelters, drains, cleanupEvents, floodZones, selectedDistrict.center, mode, setSearchParams]);

  // Reverse geocode center pin while user pans in calibration mode
  useEffect(() => {
    if (!isPickingLocation || !pickCenter) return;
    let active = true;
    setIsResolvingPick(true);
    const timer = window.setTimeout(async () => {
      const geo = await fetchReverseGeocode(pickCenter.lat, pickCenter.lng);
      if (!active) return;
      setPickPreview({
        district: geo.districtName || '현재 위치',
        dong: geo.dongName || geo.districtName || '내 위치',
        address: geo.fullAddress || `${pickCenter.lat.toFixed(5)}, ${pickCenter.lng.toFixed(5)}`,
      });
      setIsResolvingPick(false);
    }, 320);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [isPickingLocation, pickCenter?.lat, pickCenter?.lng]);

  // Move map center ONLY after real GPS or manual coordinates resolve (never on idle/error)
  useEffect(() => {
    if (!isAutoLocation || overlay.type !== 'none' || isPickingLocation) return;
    if (!userLocation || (locationSource !== 'gps' && locationSource !== 'manual')) return;

    const sourceRank: Record<'idle' | 'error' | 'gps' | 'manual', number> = {
      idle: 0,
      error: 0,
      gps: 1,
      manual: 2,
    };

    const isUpgrade =
      sourceRank[locationSource] > sourceRank[lastCenteredSourceRef.current];

    if (isUpgrade || !mapCenterRef.current) {
      userManuallyPannedRef.current = false;
      lastCenteredSourceRef.current = locationSource;
      setMapCenter(userLocation);
      return;
    }

    if (
      !userManuallyPannedRef.current &&
      getHaversineDistanceMeters(mapCenterRef.current, userLocation) >= 20
    ) {
      setMapCenter(userLocation);
    }
  }, [isAutoLocation, locationSource, userLocation, overlay.type, isPickingLocation]);

  useEffect(() => {
    if (!isAutoLocation && selectedDistrict.center) {
      userManuallyPannedRef.current = false;
      setMapCenter(selectedDistrict.center);
    }
  }, [isAutoLocation, selectedDistrict.center]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const q = debouncedQuery.trim();
    if (q.length < 2) {
      setPlaceSearchResults([]);
      return;
    }
    let active = true;
    const coordParams = userLocation ? `&lat=${userLocation.lat}&lng=${userLocation.lng}` : '';
    fetch(`/api/search-place?query=${encodeURIComponent(q)}${coordParams}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setPlaceSearchResults(Array.isArray(data.documents) ? data.documents.slice(0, 4) : []);
      })
      .catch(() => {
        if (active) setPlaceSearchResults([]);
      });
    return () => {
      active = false;
    };
  }, [debouncedQuery, userLocation?.lat, userLocation?.lng]);

  const courseAnchor = useMemo(
    () => userLocation ?? selectedDistrict.center ?? SEONGDONG_CENTER,
    [userLocation, selectedDistrict.center],
  );

  const suhoCourses = useMemo(
    () =>
      generateSuhoCourses(
        courseAnchor,
        drains,
        selectedDistrict.shortName,
        currentDong,
      ),
    [courseAnchor, drains, selectedDistrict.shortName, currentDong],
  );

  const selectedCourse = useMemo(
    () => suhoCourses.find((c) => c.id === selectedCourseId) ?? suhoCourses[0],
    [suhoCourses, selectedCourseId],
  );

  const focusCourseOnMap = useCallback((course: SuhoCoursePlan) => {
    if (!course.path.length) return;
    const avgLat = course.path.reduce((s, p) => s + p.lat, 0) / course.path.length;
    const avgLng = course.path.reduce((s, p) => s + p.lng, 0) / course.path.length;
    userManuallyPannedRef.current = true;
    // Slight south offset so the drawing sits cleanly above the bottom card
    setMapCenter({ lat: avgLat - 0.00055, lng: avgLng });
    setZoomPreset((prev) => ({
      zoom: 15.2,
      kakaoLevel: 4,
      seq: (prev?.seq ?? 0) + 1,
    }));
  }, []);

  const stopStepAnimation = useCallback(() => {
    if (stepAnimRafRef.current !== null) {
      window.cancelAnimationFrame(stepAnimRafRef.current);
      stepAnimRafRef.current = null;
    }
    setIsAnimatingCourseStep(false);
  }, []);

  useEffect(() => () => stopStepAnimation(), [stopStepAnimation]);

  const handleToggleMode = () => {
    const nextMode: AppMode = mode === 'normal' ? 'emergency' : 'normal';
    setMode(nextMode);
    setSearchParams({ mode: nextMode });
    setOverlay({ type: 'none' });
    setIsListDrawerOpen(false);
    setIsNavigating(false);
    stopStepAnimation();
    setIsCourseRunning(false);
    showToast(
      nextMode === 'emergency'
        ? '재난 대응 모드(침수 위험 지도)로 전환했습니다.'
        : '일상 모드(빗물받이 지도)로 전환했습니다.',
      nextMode === 'emergency' ? 'warning' : 'info',
    );
  };

  const activeTab: NormalMapTab | EmergencyMapTab =
    mode === 'normal' ? normalTab : emergencyTab;

  const handleTabChange = (nextTab: NormalMapTab | EmergencyMapTab) => {
    if (mode === 'normal') {
      setNormalTab(nextTab as NormalMapTab);
    } else {
      setEmergencyTab(nextTab as EmergencyMapTab);
    }
    if (nextTab !== 'course') {
      stopStepAnimation();
      setIsCourseRunning(false);
    }
    if (nextTab === 'reports') {
      setOverlay({ type: 'none' });
      setIsListDrawerOpen(true);
      return;
    }
    setIsListDrawerOpen(false);
    const refPoint = userLocation ?? mapCenter;
    if (nextTab === 'shelter' && refPoint) {
      setOverlay({ type: 'shelters', referencePoint: refPoint });
    } else if (nextTab === 'course') {
      setOverlay({ type: 'none' });
      if (selectedCourse) {
        focusCourseOnMap(selectedCourse);
      }
    } else if (overlay.type === 'shelters' || nextTab === 'flood' || nextTab === 'drain') {
      setOverlay({ type: 'none' });
    }
  };

  // Real GPS proximity detection while walking a Suho Course
  useEffect(() => {
    if (!isCourseRunning || !userLocation || mode !== 'normal' || normalTab !== 'course') return;

    const newlyStamped: SuhoCourseCheckpoint[] = [];
    for (const cp of selectedCourse.checkpoints) {
      if (stampedDrainIds.includes(cp.drain.id)) continue;
      const dist = getHaversineDistanceMeters(userLocation, {
        lat: cp.drain.lat,
        lng: cp.drain.lng,
      });
      if (dist <= 45) {
        newlyStamped.push(cp);
      }
    }

    if (newlyStamped.length > 0) {
      const nextStamped = Array.from(
        new Set([...stampedDrainIds, ...newlyStamped.map((c) => c.drain.id)]),
      );
      setStampedDrainIds(nextStamped);
      const maxProg = Math.max(...newlyStamped.map((c) => c.progressAt));
      setCourseProgress01((prev) => Math.max(prev, maxProg));
      setWalkerCoords(userLocation);
      showToast(
        `${newlyStamped[0].order}번 빗물받이 지점에 도착해 정화 스탬프가 적립되었어요!`,
        'success',
      );
    }
  }, [isCourseRunning, userLocation, mode, normalTab, selectedCourse, stampedDrainIds, showToast]);

  const animateProgressTo = useCallback(
    (from01: number, to01: number, course: SuhoCoursePlan, onDone: () => void) => {
      stopStepAnimation();
      setIsAnimatingCourseStep(true);
      const startTime = performance.now();
      const durationMs = 680;

      const step = (now: number) => {
        const rawT = Math.min(1, (now - startTime) / durationMs);
        const eased = 1 - Math.pow(1 - rawT, 3);
        const curr = from01 + (to01 - from01) * eased;
        setCourseProgress01(curr);
        const sliced = slicePolylineByProgress(course.path, curr);
        setWalkerCoords(sliced.currentPoint);

        if (rawT < 1) {
          stepAnimRafRef.current = window.requestAnimationFrame(step);
        } else {
          stepAnimRafRef.current = null;
          setIsAnimatingCourseStep(false);
          onDone();
        }
      };

      stepAnimRafRef.current = window.requestAnimationFrame(step);
    },
    [stopStepAnimation],
  );

  const openCourseCompletionModal = useCallback(
    (course: SuhoCoursePlan, stampedCount: number, certifiedCount: number) => {
      setCompletedCourseRun({
        course,
        runId: courseRunId || `${course.id}-${Date.now()}`,
        stampedCount,
        certifiedCount,
        bonusClaimed: false,
      });
    },
    [courseRunId],
  );

  const handleSimulateNextCheckpoint = useCallback(() => {
    if (!isCourseRunning || isAnimatingCourseStep) return;
    const stampedSet = new Set(stampedDrainIds);
    const nextCp = selectedCourse.checkpoints.find((cp) => !stampedSet.has(cp.drain.id));

    if (nextCp) {
      const targetProgress = Math.max(courseProgress01 + 0.04, nextCp.progressAt);
      animateProgressTo(courseProgress01, targetProgress, selectedCourse, () => {
        const updatedStamped = Array.from(new Set([...stampedDrainIds, nextCp.drain.id]));
        setStampedDrainIds(updatedStamped);
        setFocusedCheckpointOrder(nextCp.order);
        showToast(`${nextCp.order}번 빗물받이 도착 · 정화 스탬프 획득!`, 'success');
      });
    } else {
      animateProgressTo(courseProgress01, 1.0, selectedCourse, () => {
        showToast(`${selectedCourse.name} 도안을 100% 완성했습니다!`, 'success');
        openCourseCompletionModal(
          selectedCourse,
          stampedDrainIds.length || selectedCourse.checkpoints.length,
          certifiedDrainIds.length,
        );
      });
    }
  }, [
    isCourseRunning,
    isAnimatingCourseStep,
    stampedDrainIds,
    selectedCourse,
    courseProgress01,
    animateProgressTo,
    showToast,
    openCourseCompletionModal,
    certifiedDrainIds.length,
  ]);

  const handleQuickStampCheckpoint = useCallback(
    (cp: SuhoCourseCheckpoint) => {
      if (!isCourseRunning || isAnimatingCourseStep) return;
      if (stampedDrainIds.includes(cp.drain.id)) {
        setFocusedCheckpointOrder(cp.order);
        return;
      }

      const nextStamped = Array.from(new Set([...stampedDrainIds, cp.drain.id]));
      const allStampedNow = selectedCourse.checkpoints.every((item) =>
        nextStamped.includes(item.drain.id),
      );
      const nextUnstamped = selectedCourse.checkpoints.find(
        (item) => !nextStamped.includes(item.drain.id),
      );

      setStampedDrainIds(nextStamped);
      if (nextUnstamped) {
        setFocusedCheckpointOrder(nextUnstamped.order);
      } else {
        setFocusedCheckpointOrder(cp.order);
      }

      const targetProgress = allStampedNow
        ? 1.0
        : Math.max(courseProgress01 + 0.03, cp.progressAt);

      animateProgressTo(courseProgress01, targetProgress, selectedCourse, () => {
        if (allStampedNow) {
          showToast(`${selectedCourse.name} 도안을 100% 완성했습니다!`, 'success');
          openCourseCompletionModal(
            selectedCourse,
            nextStamped.length,
            certifiedDrainIds.length,
          );
        } else {
          showToast(`${cp.order}번 빗물받이 간편 정화 완료!`, 'success');
        }
      });
    },
    [
      isCourseRunning,
      isAnimatingCourseStep,
      stampedDrainIds,
      selectedCourse,
      courseProgress01,
      animateProgressTo,
      showToast,
      openCourseCompletionModal,
      certifiedDrainIds.length,
    ],
  );

  // Search autocomplete results across drains, flood zones, and shelters
  const searchResults = useMemo(() => {
    const q = debouncedQuery.trim();
    if (!q) return [];

    const drainMatches = drains
      .filter(
        (d) =>
          matchKoreanQuery(d.name, q) ||
          matchKoreanQuery(d.address, q) ||
          matchKoreanQuery(d.district, q),
      )
      .map((d) => ({
        id: d.id,
        kind: 'drain' as const,
        title: d.name,
        subtitle: d.address,
        coords: { lat: d.lat, lng: d.lng },
        item: d,
      }));

    const floodMatches = floodZones
      .filter(
        (z) => matchKoreanQuery(z.name, q) || matchKoreanQuery(z.district, q),
      )
      .map((z) => ({
        id: z.id,
        kind: 'flood' as const,
        title: z.name,
        subtitle: z.levelLabel,
        coords: z.center,
        item: z,
      }));

    const shelterMatches = shelters
      .filter(
        (s) => matchKoreanQuery(s.name, q) || matchKoreanQuery(s.address, q),
      )
      .map((s) => ({
        id: s.id,
        kind: 'shelter' as const,
        title: s.name,
        subtitle: `${s.category} · ${s.address}`,
        coords: { lat: s.lat, lng: s.lng },
        item: s,
      }));

    const cleanupMatches = cleanupEvents
      .filter((evt) => evt.status !== 'completed')
      .filter(
        (evt) =>
          matchKoreanQuery(evt.title, q) ||
          matchKoreanQuery(evt.address, q) ||
          matchKoreanQuery(evt.district, q),
      )
      .map((evt) => ({
        id: evt.eventId,
        kind: 'cleanup' as const,
        title: evt.title,
        subtitle: `청소팀 모집 (${evt.participantIds.length}/${evt.capacity}명) · ${evt.address}`,
        coords: { lat: evt.lat, lng: evt.lng },
        item: evt,
      }));

    const placeMatches = placeSearchResults.map((p, idx) => ({
      id: `place-${idx}`,
      kind: 'place' as const,
      title: p.placeName,
      subtitle: p.addressName,
      coords: { lat: p.lat, lng: p.lng },
      item: p,
    }));

    return [...cleanupMatches, ...drainMatches, ...floodMatches, ...shelterMatches, ...placeMatches].slice(0, 10);
  }, [debouncedQuery, cleanupEvents, drains, floodZones, shelters, placeSearchResults]);

  const handleSelectDrain = useCallback(
    (drain: DrainFacility) => {
      if (mode === 'normal' && normalTab === 'reports' && drain.dataSource !== 'firestore') {
        setNormalTab('drain');
      }
      userManuallyPannedRef.current = true;
      setMapCenter({ lat: drain.lat, lng: drain.lng });
      setOverlay({ type: 'drain', drainId: drain.id });
      setIsListDrawerOpen(false);
      setIsSearchFocused(false);
    },
    [mode, normalTab],
  );

  const handleSelectCleanupEvent = useCallback((event: CleanupEvent) => {
    userManuallyPannedRef.current = true;
    setMode('normal');
    setNormalTab('drain');
    setMapCenter({ lat: event.lat, lng: event.lng });
    setOverlay({ type: 'cleanup', eventId: event.eventId });
    setIsListDrawerOpen(false);
    setIsSearchFocused(false);
  }, []);

  const handleSelectFloodZone = useCallback((zone: FloodRiskZone) => {
    setMode('emergency');
    setEmergencyTab('flood');
    setMapCenter(zone.center);
    setOverlay({ type: 'flood', zoneId: zone.id });
    setIsListDrawerOpen(false);
    setIsSearchFocused(false);
  }, []);

  const handleSelectShelter = useCallback((shelter: ShelterFacility) => {
    setMapCenter({ lat: shelter.lat, lng: shelter.lng });
    setSelectedShelterId(shelter.id);
    setOverlay({ type: 'shelter-detail', shelterId: shelter.id });
    setIsListDrawerOpen(false);
    setIsSearchFocused(false);
  }, []);

  const handleOpenSafeRouteFromZone = (zone: FloodRiskZone) => {
    const nearestShelter = [...shelters].sort(
      (a, b) =>
        getHaversineDistanceMeters(zone.center, a) -
        getHaversineDistanceMeters(zone.center, b),
    )[0];
    if (!nearestShelter) return;
    setMapCenter(zone.center);
    setOverlay({
      type: 'route',
      originLabel: '현재 내 위치',
      destinationLabel: nearestShelter.name,
      targetCoords: { lat: nearestShelter.lat, lng: nearestShelter.lng },
    });
  };

  const handleViewRouteToShelter = (shelter: ShelterFacility) => {
    setSelectedShelterId(shelter.id);
    setMapCenter({ lat: shelter.lat, lng: shelter.lng });
    setOverlay({
      type: 'route',
      originLabel: '현재 내 위치',
      destinationLabel: shelter.name,
      targetCoords: { lat: shelter.lat, lng: shelter.lng },
    });
  };

  const activeRoutePlan = useMemo(() => {
    if (overlay.type !== 'route') return null;
    const originCoords = userLocation ?? mapCenter;
    if (!originCoords) return null;
    return buildSafeRoutePlan(
      originCoords,
      overlay.targetCoords,
      overlay.originLabel,
      overlay.destinationLabel,
    );
  }, [overlay, userLocation, mapCenter]);

  const selectedDrain =
    overlay.type === 'drain'
      ? drains.find((d) => d.id === overlay.drainId) ?? null
      : null;

  const selectedCleanupEvent =
    overlay.type === 'cleanup'
      ? cleanupEvents.find((e) => e.eventId === overlay.eventId) ?? null
      : null;

  const selectedFloodZone =
    overlay.type === 'flood'
      ? floodZones.find((z) => z.id === overlay.zoneId) ?? null
      : null;

  const selectedShelter =
    overlay.type === 'shelter-detail'
      ? shelters.find((s) => s.id === overlay.shelterId) ?? null
      : null;

  const activeCleanupEvents = useMemo(
    () => cleanupEvents.filter((e) => e.status !== 'completed'),
    [cleanupEvents],
  );

  const sortedCleanupEvents = useMemo(
    () =>
      userLocation
        ? [...activeCleanupEvents].sort(
            (a, b) =>
              getHaversineDistanceMeters(userLocation, { lat: a.lat, lng: a.lng }) -
              getHaversineDistanceMeters(userLocation, { lat: b.lat, lng: b.lng }),
          )
        : activeCleanupEvents,
    [activeCleanupEvents, userLocation],
  );

  const sortedFloodZones = useMemo(
    () =>
      userLocation
        ? [...floodZones].sort(
            (a, b) =>
              getHaversineDistanceMeters(userLocation, a.center) -
              getHaversineDistanceMeters(userLocation, b.center),
          )
        : floodZones,
    [floodZones, userLocation],
  );

  const sortedShelters = useMemo(
    () =>
      userLocation
        ? [...shelters].sort(
            (a, b) =>
              getHaversineDistanceMeters(userLocation, { lat: a.lat, lng: a.lng }) -
              getHaversineDistanceMeters(userLocation, { lat: b.lat, lng: b.lng }),
          )
        : shelters,
    [shelters, userLocation],
  );

  const filteredDrainsForDrawer = useMemo(() => {
    if (mode === 'emergency' && emergencyTab === 'report') {
      const floodBase = drains.filter((d) => d.status === 'danger' || d.isEmergencyFloodReport);
      return userLocation
        ? [...floodBase].sort(
            (a, b) =>
              getHaversineDistanceMeters(userLocation, { lat: a.lat, lng: a.lng }) -
              getHaversineDistanceMeters(userLocation, { lat: b.lat, lng: b.lng }),
          )
        : floodBase;
    }
    if (drainStatusFilter === 'cleanup') return [];
    const base =
      drainStatusFilter === 'all'
        ? drains
        : drainStatusFilter === 'reported'
          ? drains.filter((d) => d.dataSource === 'firestore')
          : drainStatusFilter === 'needs_cleaning'
            ? drains.filter((d) => d.status === 'danger' || d.status === 'caution')
            : drains.filter((d) => d.status === drainStatusFilter);
    return userLocation
      ? [...base].sort(
          (a, b) =>
            getHaversineDistanceMeters(userLocation, { lat: a.lat, lng: a.lng }) -
            getHaversineDistanceMeters(userLocation, { lat: b.lat, lng: b.lng }),
        )
      : base;
  }, [drains, drainStatusFilter, userLocation, mode, emergencyTab]);

  const citizenReports = useMemo(() => {
    const base = drains.filter((d) => d.dataSource === 'firestore');
    return userLocation
      ? [...base].sort(
          (a, b) =>
            getHaversineDistanceMeters(userLocation, { lat: a.lat, lng: a.lng }) -
            getHaversineDistanceMeters(userLocation, { lat: b.lat, lng: b.lng }),
        )
      : base;
  }, [drains, userLocation]);

  const citizenDrainReports = useMemo(
    () => citizenReports.filter((d) => !isCitizenFloodReport(d)),
    [citizenReports],
  );

  const citizenFloodReports = useMemo(
    () => citizenReports.filter((d) => isCitizenFloodReport(d)),
    [citizenReports],
  );

  const filteredCitizenReports = useMemo(() => {
    if (citizenReportCategory === 'drain') return citizenDrainReports;
    if (citizenReportCategory === 'flood') return citizenFloodReports;
    return citizenReports;
  }, [citizenReportCategory, citizenDrainReports, citizenFloodReports, citizenReports]);

  const mapVisibleDrains = useMemo(() => {
    if (mode === 'normal' && normalTab === 'reports') {
      return filteredCitizenReports;
    }
    if (mode !== 'normal' || normalTab !== 'drain' || drainStatusFilter === 'all') {
      return drains;
    }
    if (drainStatusFilter === 'cleanup') {
      return [];
    }
    if (drainStatusFilter === 'reported') {
      return drains.filter((d) => d.dataSource === 'firestore');
    }
    if (drainStatusFilter === 'needs_cleaning') {
      return drains.filter((d) => d.status === 'danger' || d.status === 'caution');
    }
    return drains.filter((d) => d.status === drainStatusFilter);
  }, [drains, mode, normalTab, drainStatusFilter, filteredCitizenReports]);

  const mapVisibleCleanupEvents = useMemo(() => {
    if (mode !== 'normal' || normalTab !== 'drain') return [];
    if (drainStatusFilter === 'all' || drainStatusFilter === 'cleanup') {
      return activeCleanupEvents;
    }
    return [];
  }, [activeCleanupEvents, mode, normalTab, drainStatusFilter]);

  const liveDrainCount = citizenReports.length;

  const isEmergency = mode === 'emergency';

  return (
    <div className="relative w-full h-dvh overflow-hidden flex flex-col bg-slate-100">
      {/* 상단 듀얼 모드 헤더 */}
      <header
        className={`relative z-30 transition-colors duration-200 ${
          isEmergency
            ? 'bg-[#1E293B] text-white border-b border-slate-700'
            : 'bg-white text-slate-900 border-b border-[#E2E8F0]'
        }`}
      >
        <div className="max-w-6xl mx-auto px-3.5 sm:px-6 pt-3 pb-3 space-y-2.5">
          {/* 1행: 뒤로가기 + 모드 타이틀 + 모드 전환 버튼 */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => navigate('/home')}
                aria-label="홈으로 돌아가기"
                className={`min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center transition-colors shrink-0 ${
                  isEmergency ? 'hover:bg-white/10 text-white' : 'hover:bg-slate-100 text-slate-700'
                }`}
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <h1 className="text-base sm:text-lg font-bold tracking-tight truncate">
                  {isEmergency ? '침수 위험 지도' : '빗물받이 지도'}
                </h1>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      userManuallyPannedRef.current = false;
                      const res = await refreshLiveLocation();
                      if (res.ok && res.coords) {
                        setMapCenter(res.coords);
                        showToast(res.message, 'success');
                      } else {
                        showToast(res.message, 'warning');
                      }
                    }}
                    className={`inline-flex items-center gap-1 text-[11px] font-medium truncate transition-colors ${
                      isEmergency
                        ? 'text-sky-300 hover:text-white'
                        : 'text-[#136F78] hover:text-[#0F5961]'
                    }`}
                  >
                    <LocateFixed className="w-3 h-3 shrink-0" />
                    <span className="truncate">
                      {isAutoLocation
                        ? locationError && locationSource === 'error'
                          ? `위치 오류 (코드 ${locationError.code} · ${locationError.label})`
                          : selectedDistrict.shortName &&
                              currentDong !== '위치 확인 중...' &&
                              selectedDistrict.shortName !== currentDong
                            ? `현위치: ${selectedDistrict.shortName} ${currentDong}`
                            : `현위치: ${currentDong}`
                        : `선택 지역: ${selectedDistrict.shortName}`}
                    </span>
                  </button>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setIsListDrawerOpen((v) => !v)}
                className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  isEmergency
                    ? 'bg-slate-700/80 hover:bg-slate-700 text-slate-100'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                }`}
              >
                <List className="w-3.5 h-3.5" />
                목록
              </button>

              <button
                type="button"
                onClick={handleToggleMode}
                className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  isEmergency
                    ? 'bg-[#136F78] hover:bg-[#0F5961] text-white'
                    : 'bg-[#1E293B] hover:bg-slate-800 text-white'
                }`}
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                {isEmergency ? '일상 모드' : '재난 모드'}
              </button>
            </div>
          </div>

          {/* 2행: 세그먼트 탭 + 통합 검색창 */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            {/* 세그먼트 탭 */}
            <div
              className={`grid p-1 rounded-xl shrink-0 ${
                isEmergency
                  ? 'grid-cols-3 sm:w-[310px] bg-slate-800/90 border border-slate-700'
                  : 'grid-cols-3 sm:w-[276px] bg-slate-100'
              }`}
            >
              {isEmergency
                ? (
                    [
                      { id: 'flood', label: '침수 위험' },
                      { id: 'report', label: '침수 제보' },
                      { id: 'shelter', label: '대피소' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => handleTabChange(tab.id)}
                      className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                        emergencyTab === tab.id
                          ? 'bg-red-600 text-white shadow-xs'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))
                : (
                    [
                      { id: 'drain', label: '빗물받이' },
                      { id: 'reports', label: '시민 제보' },
                      { id: 'course', label: '수호 코스' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => handleTabChange(tab.id)}
                      className={`min-h-[36px] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                        normalTab === tab.id
                          ? 'bg-white text-[#136F78] shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
            </div>

            {/* 통합 검색바 (한글 초성 검색 + 400ms 디바운싱 자동완성) */}
            <div className="relative flex-1">
              <div
                className={`flex items-center gap-2 rounded-xl px-3 min-h-[42px] border transition-colors ${
                  isEmergency
                    ? 'bg-slate-800/90 border-slate-700 text-white focus-within:border-sky-400'
                    : 'bg-[#F8FAFC] border-[#E2E8F0] text-slate-900 focus-within:border-[#136F78]'
                }`}
              >
                <Search
                  className={`w-4 h-4 shrink-0 ${
                    isEmergency ? 'text-slate-400' : 'text-slate-400'
                  }`}
                />
                <input
                  type="text"
                  value={searchInput}
                  onFocus={() => setIsSearchFocused(true)}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="장소, 빗물받이, 대피소 검색 (예: 성수동, 강남)"
                  aria-label="지도 통합 검색"
                  className="w-full bg-transparent text-xs sm:text-sm focus:outline-none placeholder:text-slate-400"
                />
                {searchInput && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchInput('');
                      setDebouncedQuery('');
                    }}
                    aria-label="검색어 지우기"
                    className="p-1 rounded-lg hover:bg-slate-500/15"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsPostcodeOpen(true)}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-bold whitespace-nowrap shrink-0 transition-colors ${
                    isEmergency
                      ? 'bg-sky-500 hover:bg-sky-400 text-white'
                      : 'bg-[#136F78] hover:bg-[#0F5961] text-white'
                  }`}
                >
                  주소 검색
                </button>
              </div>

              {/* 자동완성 드롭다운 */}
              {isSearchFocused && debouncedQuery.trim().length > 0 && (
                <div className="absolute left-0 right-0 top-12 z-40 rounded-2xl bg-white border border-[#E2E8F0] shadow-xl overflow-hidden text-slate-900 max-h-72 overflow-y-auto">
                  {searchResults.length === 0 ? (
                    <div className="p-4 text-center text-xs text-slate-500">
                      &ldquo;{debouncedQuery}&rdquo;에 해당하는 시설이나 구역이 없습니다.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {searchResults.map((res) => (
                        <div
                          key={`${res.kind}-${res.id}`}
                          className="w-full px-4 py-2.5 hover:bg-slate-50 flex items-center justify-between gap-2 transition-colors"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              if (res.kind === 'cleanup') handleSelectCleanupEvent(res.item);
                              else if (res.kind === 'drain') handleSelectDrain(res.item);
                              else if (res.kind === 'flood') handleSelectFloodZone(res.item);
                              else if (res.kind === 'shelter') handleSelectShelter(res.item);
                              else {
                                userManuallyPannedRef.current = true;
                                setMapCenter(res.coords);
                                setOverlay({ type: 'none' });
                                setIsSearchFocused(false);
                              }
                            }}
                            className="flex-1 min-w-0 text-left py-0.5"
                          >
                            <div className="flex items-center gap-1.5">
                              <p className="text-xs font-bold text-slate-900 truncate">{res.title}</p>
                              {((res.kind === 'drain' &&
                                (res.item.dataSource === 'test-seed' || !res.item.dataSource)) ||
                                (res.kind === 'flood' &&
                                  (res.item.dataSource === 'test-seed' || !res.item.dataSource))) && (
                                <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[9px] font-bold shrink-0">
                                  테스트 데이터
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-slate-500 truncate mt-0.5">
                              {res.subtitle}
                            </p>
                          </button>

                          {res.kind === 'place' ? (
                            <button
                              type="button"
                              onClick={async () => {
                                const tokens = res.subtitle.split(' ').filter(Boolean);
                                const updated = await setCustomUserLocation(res.coords, {
                                  district: tokens.length >= 2 ? `${tokens[0]} ${tokens[1]}` : undefined,
                                  address: res.subtitle || res.title,
                                });
                                userManuallyPannedRef.current = false;
                                setMapCenter(res.coords);
                                setOverlay({ type: 'none' });
                                setIsSearchFocused(false);
                                setIsPickingLocation(false);
                                showToast(`내 위치를 ${updated.dong}(으)로 설정했습니다.`, 'success');
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-[#E6F4F1] hover:bg-[#D5ECE7] text-[#0F5961] text-[11px] font-bold whitespace-nowrap shrink-0"
                            >
                              내 위치로 설정
                            </button>
                          ) : (
                            <span
                              className={`text-[11px] font-semibold shrink-0 ${
                                res.kind === 'cleanup' ? 'text-[#0284C7]' : 'text-[#136F78]'
                              }`}
                            >
                              {res.kind === 'cleanup'
                                ? '청소모집'
                                : res.kind === 'drain'
                                  ? '빗물받이'
                                  : res.kind === 'flood'
                                    ? '침수구역'
                                    : '대피소'}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* 실시간 경로 안내 배너 */}
      {isNavigating && activeRoutePlan && (
        <div className="relative z-20 bg-[#136F78] text-white px-4 py-2.5 flex items-center justify-between gap-3 text-xs shadow-md">
          <div className="flex items-center gap-2 min-w-0">
            <Navigation className="w-4 h-4 shrink-0" />
            <span className="font-semibold truncate">
              안내 중: {activeRoutePlan.destinationLabel}까지 약{' '}
              {activeRoutePlan.estimatedMinutes}분 ({formatDistance(activeRoutePlan.totalDistanceMeters)})
            </span>
          </div>
          <button
            type="button"
            onClick={() => setIsNavigating(false)}
            className="px-2.5 py-1 rounded-lg bg-white/20 hover:bg-white/30 font-semibold whitespace-nowrap shrink-0"
          >
            종료
          </button>
        </div>
      )}

      {/* 위치 오류(코드 1/2/3) 안내 배너 */}
      {!isPickingLocation &&
        !dismissedAccuracyBanner &&
        overlay.type === 'none' &&
        isAutoLocation &&
        locationError && (
          <div className="relative z-20 bg-amber-50 border-b border-amber-200 px-3.5 py-2 flex items-center justify-between gap-2 text-xs text-amber-950">
            <div className="min-w-0 flex items-center gap-2">
              <span className="px-1.5 py-0.5 rounded bg-red-600 text-white text-[10px] font-bold shrink-0">
                코드 {locationError.code} · {locationError.label}
              </span>
              <span className="truncate font-medium">{locationError.message}</span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={isLocating}
                onClick={async () => {
                  userManuallyPannedRef.current = false;
                  const res = await refreshLiveLocation();
                  if (res.ok && res.coords) {
                    setMapCenter(res.coords);
                  }
                  showToast(res.message, res.ok ? 'success' : 'warning');
                }}
                className="px-2.5 py-1 rounded-lg bg-[#136F78] hover:bg-[#0F5961] text-white text-[11px] font-semibold whitespace-nowrap disabled:opacity-60"
              >
                {isLocating ? '조회 중...' : '내 위치 다시 찾기'}
              </button>
              {mapCenter && (
                <button
                  type="button"
                  onClick={() => {
                    setPickCenter(mapCenter);
                    setIsPickingLocation(true);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-amber-700 text-white text-[11px] font-semibold whitespace-nowrap"
                >
                  직접 맞추기
                </button>
              )}
              <button
                type="button"
                onClick={() => setDismissedAccuracyBanner(true)}
                aria-label="안내 닫기"
                className="p-1 text-amber-700 hover:text-amber-950"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

      {/* 메인 지도 영역 */}
      <div className="relative flex-1 min-h-0">
        <InteractiveMapCanvas
          mode={mode}
          activeTab={activeTab}
          center={mapCenter}
          userLocation={userLocation}
          drains={mapVisibleDrains}
          cleanupEvents={mapVisibleCleanupEvents}
          floodZones={floodZones}
          shelters={shelters}
          selectedDrainId={selectedDrain?.id ?? null}
          selectedCleanupEventId={selectedCleanupEvent?.eventId ?? null}
          selectedFloodZoneId={selectedFloodZone?.id ?? null}
          selectedShelterId={selectedShelterId}
          activeRoute={activeRoutePlan}
          onSelectDrain={handleSelectDrain}
          onSelectCleanupEvent={handleSelectCleanupEvent}
          onSelectFloodZone={handleSelectFloodZone}
          onSelectShelter={handleSelectShelter}
          locationSource={locationSource}
          locationAccuracy={locationAccuracy}
          locationError={locationError}
          isLocating={isLocating}
          userDongLabel={isAutoLocation ? currentDong : undefined}
          zoomPreset={zoomPreset}
          hideUserMarker={isPickingLocation}
          activeCourse={
            mode === 'normal' && normalTab === 'course' && selectedCourse
              ? {
                  plan: selectedCourse,
                  isRunning: isCourseRunning,
                  progress01: courseProgress01,
                  stampedDrainIds,
                  currentWalkerCoords: walkerCoords,
                  nextCheckpointOrder:
                    focusedCheckpointOrder ??
                    selectedCourse.checkpoints.find((cp) => !stampedDrainIds.includes(cp.drain.id))
                      ?.order ??
                    null,
                }
              : null
          }
          onSelectCourseCheckpoint={(cp) => {
            setFocusedCheckpointOrder(cp.order);
            if (isCourseRunning) {
              if (!stampedDrainIds.includes(cp.drain.id)) {
                handleQuickStampCheckpoint(cp);
              } else {
                showToast(`${cp.order}번 지점은 이미 정화 스탬프가 찍혔어요.`, 'info');
              }
            } else {
              handleSelectDrain(cp.drain);
            }
          }}
          onViewCenterChange={(c) => {
            if (isPickingLocation) {
              setPickCenter(c);
            }
          }}
          onUserPan={() => {
            userManuallyPannedRef.current = true;
          }}
          onRecenterUser={async () => {
            userManuallyPannedRef.current = false;
            const res = await refreshLiveLocation();
            if (res.ok && res.coords) {
              setMapCenter(res.coords);
              if (isPickingLocation) {
                setPickCenter(res.coords);
              }
              showToast(res.message, 'success');
            } else {
              showToast(res.message, 'warning');
            }
          }}
        />

        {/* 수호 코스 진행 중 시연용 다음 체크포인트 이동 버튼 (우측 상단 구석 소형) */}
        {!isPickingLocation &&
          mode === 'normal' &&
          normalTab === 'course' &&
          isCourseRunning && (
            <button
              type="button"
              disabled={isAnimatingCourseStep}
              onClick={handleSimulateNextCheckpoint}
              className="absolute top-3 right-3 z-25 min-h-[34px] px-2.5 py-1 rounded-xl bg-white/95 backdrop-blur-md border border-[#CBE4DE] shadow-md text-[11px] font-bold text-[#0F5961] hover:bg-[#F0F9F8] inline-flex items-center gap-1 transition-colors disabled:opacity-60"
            >
              <Navigation className="w-3 h-3 shrink-0 text-[#136F78]" />
              <span>
                {stampedDrainIds.length < selectedCourse.checkpoints.length
                  ? '다음 체크포인트 이동 (시연)'
                  : '도안 100% 완주 (시연)'}
              </span>
            </button>
          )}

        {/* 성동구 등록 데이터 빠른 이동 + 상태 필터 칩 바 */}
        {!isPickingLocation &&
          !isListDrawerOpen &&
          overlay.type === 'none' &&
          mode === 'normal' &&
          normalTab === 'drain' && (
            <div className="absolute top-3 left-3 right-3 z-20 flex flex-wrap items-center gap-1.5 pointer-events-none">
              <button
                type="button"
                onClick={() => {
                  userManuallyPannedRef.current = true;
                  setDrainStatusFilter('all');
                  setMapCenter({ lat: SEONGDONG_CENTER.lat, lng: SEONGDONG_CENTER.lng });
                  setZoomPreset((prev) => ({
                    zoom: 13.0,
                    kakaoLevel: 6,
                    seq: (prev?.seq ?? 0) + 1,
                  }));
                  showToast(
                    `성동구 빗물받이 ${SEONGDONG_DRAINS.length}개 지점으로 이동했습니다.`,
                    'info',
                  );
                }}
                className="pointer-events-auto min-h-[36px] px-3 rounded-xl bg-white/95 backdrop-blur-md border border-[#E2E8F0] shadow-md text-xs font-bold text-[#136F78] hover:bg-white inline-flex items-center gap-1.5 transition-colors shrink-0"
              >
                <MapPin className="w-3.5 h-3.5 shrink-0" />
                <span>성동구 데이터 ({SEONGDONG_DRAINS.length})</span>
              </button>

              <div className="pointer-events-auto flex items-center gap-1 overflow-x-auto no-scrollbar rounded-xl bg-white/95 backdrop-blur-md border border-[#E2E8F0] shadow-md p-1 max-w-full">
                {(
                  [
                    { id: 'all', label: '전체' },
                    { id: 'cleanup', label: `청소모집 (${activeCleanupEvents.length})` },
                    { id: 'reported', label: `시민제보 (${liveDrainCount})` },
                    { id: 'needs_cleaning', label: '청소필요' },
                    { id: 'danger', label: '막힘·위험' },
                    { id: 'caution', label: '주의' },
                    { id: 'normal', label: '양호' },
                  ] as const
                ).map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setDrainStatusFilter(pill.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap transition-colors ${
                      drainStatusFilter === pill.id
                        ? pill.id === 'cleanup'
                          ? 'bg-[#0284C7] text-white'
                          : 'bg-[#136F78] text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
            </div>
          )}

        {/* 시민 제보 탭 플로팅 카테고리 바 (목록 닫힘 상태) */}
        {!isPickingLocation &&
          !isListDrawerOpen &&
          overlay.type === 'none' &&
          mode === 'normal' &&
          normalTab === 'reports' && (
            <div className="absolute top-3 left-3 right-3 z-20 flex flex-wrap items-center gap-1.5 pointer-events-none">
              <button
                type="button"
                onClick={() => setIsListDrawerOpen(true)}
                className="pointer-events-auto min-h-[36px] px-3 rounded-xl bg-white/95 backdrop-blur-md border border-[#E2E8F0] shadow-md text-xs font-bold text-[#136F78] hover:bg-white inline-flex items-center gap-1.5 transition-colors shrink-0"
              >
                <List className="w-3.5 h-3.5 shrink-0" />
                <span>시민 제보 목록 ({filteredCitizenReports.length})</span>
              </button>

              <div className="pointer-events-auto flex items-center gap-1 overflow-x-auto no-scrollbar rounded-xl bg-white/95 backdrop-blur-md border border-[#E2E8F0] shadow-md p-1 max-w-full">
                {(
                  [
                    { id: 'all', label: `전체 (${citizenReports.length})` },
                    { id: 'drain', label: `빗물받이 제보 (${citizenDrainReports.length})` },
                    { id: 'flood', label: `침수 제보 (${citizenFloodReports.length})` },
                  ] as const
                ).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCitizenReportCategory(cat.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap transition-colors ${
                      citizenReportCategory === cat.id
                        ? cat.id === 'flood'
                          ? 'bg-red-600 text-white'
                          : 'bg-[#136F78] text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>
          )}

        {/* 지도 Pin-Pick 위치 보정 오버레이 */}
        {isPickingLocation && pickCenter && (
          <>
            <div className="pointer-events-none absolute inset-0 z-25 flex items-center justify-center">
              <div className="-mt-9 flex flex-col items-center">
                <span className="px-2.5 py-1 rounded-full bg-slate-900/90 text-white text-[11px] font-bold shadow-md mb-1.5 whitespace-nowrap">
                  여기가 내 위치예요
                </span>
                <div className="w-10 h-10 rounded-full bg-[#136F78] text-white border-2 border-white shadow-xl flex items-center justify-center">
                  <MapPin className="w-5 h-5" />
                </div>
                <span className="w-2.5 h-2.5 rounded-full bg-slate-900/35 mt-1" />
              </div>
            </div>

            <div className="absolute left-3 right-3 bottom-22 md:bottom-6 md:left-1/2 md:-translate-x-1/2 md:max-w-md z-30 rounded-2xl bg-white/95 backdrop-blur-md border border-[#E2E8F0] p-4 shadow-2xl space-y-3">
              <div>
                <p className="text-[11px] font-bold text-[#136F78]">
                  지도를 움직여 정확한 내 위치에 핀을 맞춰주세요
                </p>
                <p className="text-sm font-bold text-slate-900 mt-0.5 truncate">
                  {isResolvingPick ? '주소 확인 중...' : pickPreview.dong}
                </p>
                <p className="text-xs text-slate-500 truncate mt-0.5">{pickPreview.address}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsPickingLocation(false);
                    if (searchParams.get('pickLocation') === '1') {
                      const next = new URLSearchParams(searchParams);
                      next.delete('pickLocation');
                      setSearchParams(next);
                    }
                  }}
                  className="flex-1 min-h-[42px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold"
                >
                  취소
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const updated = await setCustomUserLocation(pickCenter, pickPreview);
                    setMapCenter(pickCenter);
                    userManuallyPannedRef.current = false;
                    setIsPickingLocation(false);
                    if (searchParams.get('pickLocation') === '1') {
                      const next = new URLSearchParams(searchParams);
                      next.delete('pickLocation');
                      setSearchParams(next);
                    }
                    showToast(`내 위치가 ${updated.dong}(으)로 정확히 설정되었습니다.`, 'success');
                  }}
                  className="flex-[2] min-h-[42px] rounded-xl bg-[#136F78] hover:bg-[#0F5961] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  이 위치로 내 위치 확정
                </button>
              </div>
            </div>
          </>
        )}

        {/* 목록 탐색 드로어 (선택적) */}
        {isListDrawerOpen && (
          <div className="absolute top-3 left-3 right-3 md:right-auto md:w-[370px] z-25 max-h-[58dvh] rounded-2xl bg-white/95 backdrop-blur-md border border-[#E2E8F0] shadow-xl overflow-hidden flex flex-col">
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-xs font-bold text-slate-900">
                  {activeTab === 'flood'
                    ? `침수 위험 구역 (${floodZones.length})`
                    : activeTab === 'shelter'
                      ? `대피소 목록 (${shelters.length.toLocaleString()})`
                      : activeTab === 'course'
                        ? `수호 코스 도안 (${suhoCourses.length})`
                        : activeTab === 'reports'
                          ? `시민 제보 목록 (${filteredCitizenReports.length})`
                          : mode === 'emergency' && activeTab === 'report'
                            ? `침수 제보·위험 지점 (${filteredDrainsForDrawer.length})`
                            : drainStatusFilter === 'cleanup'
                              ? `청소팀 모집 (${sortedCleanupEvents.length})`
                              : `주변 빗물받이 (${filteredDrainsForDrawer.length})`}
                </span>
                {activeTab === 'reports' ? (
                  <p className="text-[10px] text-slate-500">
                    빗물받이 제보 {citizenDrainReports.length}건 · 침수 제보 {citizenFloodReports.length}건
                  </p>
                ) : mode === 'emergency' && activeTab === 'report' ? (
                  <p className="text-[10px] text-slate-500">
                    침수 위험 구역 및 실시간 침수 제보 지점
                  </p>
                ) : (
                  activeTab !== 'flood' &&
                  activeTab !== 'shelter' &&
                  activeTab !== 'course' && (
                    <p className="text-[10px] text-slate-500">
                      시민제보 {liveDrainCount}건 · 청소팀 모집 {activeCleanupEvents.length}건
                    </p>
                  )
                )}
              </div>
              <button
                type="button"
                onClick={() => setIsListDrawerOpen(false)}
                aria-label="목록 닫기"
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {activeTab === 'reports' ? (
              <div className="px-3 py-2 border-b border-slate-100 flex items-center gap-1.5 overflow-x-auto no-scrollbar bg-[#F8FAFC]">
                {(
                  [
                    { id: 'all', label: `전체 (${citizenReports.length})` },
                    { id: 'drain', label: `빗물받이 제보 (${citizenDrainReports.length})` },
                    { id: 'flood', label: `침수 제보 (${citizenFloodReports.length})` },
                  ] as const
                ).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCitizenReportCategory(cat.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-colors ${
                      citizenReportCategory === cat.id
                        ? cat.id === 'flood'
                          ? 'bg-red-600 text-white'
                          : 'bg-[#136F78] text-white'
                        : 'bg-white text-slate-600 border border-[#E2E8F0] hover:bg-slate-50'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            ) : (
              activeTab !== 'flood' &&
              activeTab !== 'shelter' &&
              activeTab !== 'course' &&
              !(mode === 'emergency' && activeTab === 'report') && (
                <div className="px-3 py-2 border-b border-slate-100 flex items-center gap-1 overflow-x-auto no-scrollbar bg-[#F8FAFC]">
                  {(
                    [
                      { id: 'all', label: '전체' },
                      { id: 'cleanup', label: '청소모집' },
                      { id: 'reported', label: '시민제보' },
                      { id: 'needs_cleaning', label: '청소필요' },
                      { id: 'danger', label: '위험' },
                      { id: 'caution', label: '주의' },
                      { id: 'normal', label: '정상' },
                      { id: 'inspecting', label: '점검중' },
                    ] as const
                  ).map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setDrainStatusFilter(st.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap ${
                        drainStatusFilter === st.id
                          ? st.id === 'cleanup'
                            ? 'bg-[#0284C7] text-white'
                            : 'bg-[#136F78] text-white'
                          : 'bg-white text-slate-600 border border-[#E2E8F0]'
                      }`}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              )
            )}

            <div className="overflow-y-auto divide-y divide-slate-100">
              {activeTab === 'reports' ? (
                citizenReports.length === 0 ? (
                  <div className="p-6 text-center space-y-3">
                    <p className="text-xs font-semibold text-slate-700">
                      아직 등록된 시민 제보가 없습니다.
                    </p>
                    <p className="text-[11px] text-slate-500">
                      동네 빗물받이 막힘이나 침수 현장을 제보하면 이곳에 즉시 공유됩니다.
                    </p>
                    <div className="flex items-center justify-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => navigate('/report')}
                        className="px-3 py-2 rounded-xl bg-[#136F78] hover:bg-[#0F5961] text-white text-[11px] font-bold transition-colors"
                      >
                        빗물받이 제보하기
                      </button>
                      <button
                        type="button"
                        onClick={() => navigate('/report?category=flood')}
                        className="px-3 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-[11px] font-bold transition-colors"
                      >
                        침수 제보하기
                      </button>
                    </div>
                  </div>
                ) : citizenReportCategory === 'all' ? (
                  <div>
                    <div>
                      <div className="px-4 py-2 bg-[#F0F9F8] border-b border-slate-100 flex items-center justify-between">
                        <span className="text-[11px] font-bold text-[#0F5961]">
                          빗물받이 제보 ({citizenDrainReports.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => navigate('/report')}
                          className="text-[11px] font-bold text-[#136F78] hover:underline"
                        >
                          + 제보하기
                        </button>
                      </div>
                      {citizenDrainReports.length === 0 ? (
                        <div className="px-4 py-4 text-[11px] text-slate-500 text-center">
                          등록된 빗물받이 제보가 없습니다.
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-100">
                          {citizenDrainReports.map((d) => (
                            <button
                              key={d.id}
                              type="button"
                              onClick={() => handleSelectDrain(d)}
                              className="w-full px-4 py-3 text-left hover:bg-slate-50 flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="px-1.5 py-0.5 rounded bg-[#E6F4F1] text-[#0F5961] text-[9px] font-bold shrink-0">
                                    빗물받이
                                  </span>
                                  <p className="text-xs font-bold text-slate-900 truncate">
                                    {d.name}
                                  </p>
                                </div>
                                <p className="text-[11px] text-slate-500 truncate mt-0.5">
                                  {userLocation
                                    ? `${formatDistance(getHaversineDistanceMeters(userLocation, { lat: d.lat, lng: d.lng }))} · `
                                    : ''}
                                  {d.address}
                                </p>
                                <p className="text-[10px] text-slate-400 truncate mt-0.5">
                                  {d.reportType || '빗물받이 제보'} · {d.updatedAt}
                                </p>
                              </div>
                              <span
                                className={`text-[11px] font-bold shrink-0 ${
                                  d.status === 'danger'
                                    ? 'text-red-600'
                                    : d.status === 'caution'
                                      ? 'text-amber-600'
                                      : d.status === 'normal'
                                        ? 'text-emerald-700'
                                        : 'text-slate-600'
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
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="border-t border-slate-200">
                      <div className="px-4 py-2 bg-red-50/80 border-b border-red-100 flex items-center justify-between">
                        <span className="text-[11px] font-bold text-red-700">
                          침수 제보 ({citizenFloodReports.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => navigate('/report?category=flood')}
                          className="text-[11px] font-bold text-red-600 hover:underline"
                        >
                          + 침수 제보
                        </button>
                      </div>
                      {citizenFloodReports.length === 0 ? (
                        <div className="px-4 py-4 text-[11px] text-slate-500 text-center">
                          등록된 침수 제보가 없습니다.
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-100">
                          {citizenFloodReports.map((d) => (
                            <button
                              key={d.id}
                              type="button"
                              onClick={() => handleSelectDrain(d)}
                              className="w-full px-4 py-3 text-left hover:bg-red-50/40 flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="px-1.5 py-0.5 rounded bg-red-100 text-red-700 text-[9px] font-bold shrink-0">
                                    침수 제보
                                  </span>
                                  <p className="text-xs font-bold text-slate-900 truncate">
                                    {d.name}
                                  </p>
                                </div>
                                <p className="text-[11px] text-slate-500 truncate mt-0.5">
                                  {userLocation
                                    ? `${formatDistance(getHaversineDistanceMeters(userLocation, { lat: d.lat, lng: d.lng }))} · `
                                    : ''}
                                  {d.address}
                                </p>
                                <p className="text-[10px] text-slate-400 truncate mt-0.5">
                                  {d.floodDepthLabel || d.reportType || '침수 제보'} · {d.updatedAt}
                                </p>
                              </div>
                              <span
                                className={`text-[11px] font-bold shrink-0 ${
                                  d.status === 'danger'
                                    ? 'text-red-600'
                                    : d.status === 'caution'
                                      ? 'text-amber-600'
                                      : d.status === 'normal'
                                        ? 'text-emerald-700'
                                        : 'text-slate-600'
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
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ) : filteredCitizenReports.length === 0 ? (
                  <div className="p-6 text-center space-y-3">
                    <p className="text-xs font-semibold text-slate-700">
                      {citizenReportCategory === 'flood'
                        ? '등록된 침수 제보가 없습니다.'
                        : '등록된 빗물받이 제보가 없습니다.'}
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        navigate(
                          citizenReportCategory === 'flood' ? '/report?category=flood' : '/report',
                        )
                      }
                      className={`px-3.5 py-2 rounded-xl text-white text-[11px] font-bold transition-colors ${
                        citizenReportCategory === 'flood'
                          ? 'bg-red-600 hover:bg-red-700'
                          : 'bg-[#136F78] hover:bg-[#0F5961]'
                      }`}
                    >
                      {citizenReportCategory === 'flood' ? '침수 제보하기' : '빗물받이 제보하기'}
                    </button>
                  </div>
                ) : (
                  filteredCitizenReports.map((d) => {
                    const isFlood = isCitizenFloodReport(d);
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => handleSelectDrain(d)}
                        className="w-full px-4 py-3 text-left hover:bg-slate-50 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[9px] font-bold shrink-0 ${
                                isFlood
                                  ? 'bg-red-100 text-red-700'
                                  : 'bg-[#E6F4F1] text-[#0F5961]'
                              }`}
                            >
                              {isFlood ? '침수 제보' : '빗물받이'}
                            </span>
                            <p className="text-xs font-bold text-slate-900 truncate">{d.name}</p>
                          </div>
                          <p className="text-[11px] text-slate-500 truncate mt-0.5">
                            {userLocation
                              ? `${formatDistance(getHaversineDistanceMeters(userLocation, { lat: d.lat, lng: d.lng }))} · `
                              : ''}
                            {d.address}
                          </p>
                          <p className="text-[10px] text-slate-400 truncate mt-0.5">
                            {isFlood
                              ? d.floodDepthLabel || d.reportType || '침수 제보'
                              : d.reportType || '빗물받이 제보'}{' '}
                            · {d.updatedAt}
                          </p>
                        </div>
                        <span
                          className={`text-[11px] font-bold shrink-0 ${
                            d.status === 'danger'
                              ? 'text-red-600'
                              : d.status === 'caution'
                                ? 'text-amber-600'
                                : d.status === 'normal'
                                  ? 'text-emerald-700'
                                  : 'text-slate-600'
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
                      </button>
                    );
                  })
                )
              ) : activeTab === 'course'
                ? suhoCourses.map((course) => (
                    <button
                      key={course.id}
                      type="button"
                      onClick={() => {
                        stopStepAnimation();
                        setIsCourseRunning(false);
                        setCourseProgress01(0);
                        setStampedDrainIds([]);
                        setCertifiedDrainIds([]);
                        setSelectedCourseId(course.id);
                        focusCourseOnMap(course);
                        setIsListDrawerOpen(false);
                      }}
                      className="w-full px-4 py-3 text-left hover:bg-slate-50 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 truncate">{course.name}</p>
                        <p className="text-[11px] text-slate-500 truncate mt-0.5">
                          {course.shapeLabel} · {(course.totalDistanceMeters / 1000).toFixed(2)}km · 경유{' '}
                          {course.checkpoints.length}개소
                        </p>
                      </div>
                      <span
                        className="px-2 py-0.5 rounded-lg text-[11px] font-bold shrink-0"
                        style={{ backgroundColor: course.accentBg, color: course.color }}
                      >
                        +{course.totalMaxPoints}P
                      </span>
                    </button>
                  ))
                : activeTab === 'flood'
                ? sortedFloodZones.map((zone) => (
                    <button
                      key={zone.id}
                      type="button"
                      onClick={() => handleSelectFloodZone(zone)}
                      className="w-full px-4 py-3 text-left hover:bg-slate-50 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="text-xs font-bold text-slate-900 truncate">{zone.name}</p>
                          {(zone.dataSource === 'test-seed' || !zone.dataSource) && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[9px] font-bold shrink-0">
                              테스트 데이터
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {zone.expectedDepth}
                          {userLocation
                            ? ` · ${formatDistance(getHaversineDistanceMeters(userLocation, zone.center))}`
                            : ''}
                        </p>
                      </div>
                      <AlertTriangle
                        className={`w-4 h-4 shrink-0 ${
                          zone.level === 'danger' ? 'text-red-600' : 'text-amber-500'
                        }`}
                      />
                    </button>
                  ))
                : activeTab === 'shelter'
                  ? sortedShelters.slice(0, 60).map((sh) => (
                      <button
                        key={sh.id}
                        type="button"
                        onClick={() => handleSelectShelter(sh)}
                        className="w-full px-4 py-3 text-left hover:bg-slate-50 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 truncate">{sh.name}</p>
                          <p className="text-[11px] text-slate-500 truncate mt-0.5">
                            {userLocation
                              ? `${formatDistance(getHaversineDistanceMeters(userLocation, { lat: sh.lat, lng: sh.lng }))} · `
                              : ''}
                            {sh.address}
                          </p>
                        </div>
                        <img
                          src={getShelterMarkerSrc(sh.category)}
                          alt=""
                          className="w-5 h-6 object-contain shrink-0"
                        />
                      </button>
                    ))
                  : (
                      <>
                        {!(mode === 'emergency' && activeTab === 'report') &&
                          (drainStatusFilter === 'all' || drainStatusFilter === 'cleanup') &&
                          sortedCleanupEvents.map((evt) => (
                            <button
                              key={`drawer-evt-${evt.eventId}`}
                              type="button"
                              onClick={() => handleSelectCleanupEvent(evt)}
                              className="w-full px-4 py-3 text-left bg-[#F0F9FF]/60 hover:bg-[#E0F2FE]/70 flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="px-1.5 py-0.5 rounded bg-[#0284C7] text-white text-[9px] font-bold shrink-0 inline-flex items-center gap-0.5">
                                    <Users className="w-2.5 h-2.5" />
                                    청소모집
                                  </span>
                                  <p className="text-xs font-bold text-slate-900 truncate">
                                    {evt.title}
                                  </p>
                                </div>
                                <p className="text-[11px] text-slate-500 truncate mt-0.5">
                                  {userLocation
                                    ? `${formatDistance(getHaversineDistanceMeters(userLocation, { lat: evt.lat, lng: evt.lng }))} · `
                                    : ''}
                                  {evt.address} · {evt.date} {evt.time}
                                </p>
                              </div>
                              <span className="text-[11px] font-bold text-[#0284C7] tabular-nums shrink-0">
                                {evt.participantIds.length}/{evt.capacity}명
                              </span>
                            </button>
                          ))}

                        {filteredDrainsForDrawer.slice(0, 80).map((d) => (
                          <button
                            key={d.id}
                            type="button"
                            onClick={() => handleSelectDrain(d)}
                            className="w-full px-4 py-3 text-left hover:bg-slate-50 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <p className="text-xs font-bold text-slate-900 truncate">{d.name}</p>
                                {d.dataSource === 'firestore' && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#E6F4F1] text-[#0F5961] text-[9px] font-bold shrink-0">
                                    제보
                                  </span>
                                )}
                                {d.dataSource === 'official' && (
                                  <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[9px] font-bold shrink-0">
                                    성동구
                                  </span>
                                )}
                                {(d.dataSource === 'test-seed' || !d.dataSource) && (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[9px] font-bold shrink-0">
                                    테스트 데이터
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-slate-500 truncate mt-0.5">
                                {userLocation
                                  ? `${formatDistance(getHaversineDistanceMeters(userLocation, { lat: d.lat, lng: d.lng }))} · `
                                  : ''}
                                {d.address}
                              </p>
                            </div>
                            <span
                              className={`text-[11px] font-bold shrink-0 ${
                                d.status === 'danger'
                                  ? 'text-red-600'
                                  : d.status === 'caution'
                                    ? 'text-amber-600'
                                    : d.status === 'normal'
                                      ? 'text-emerald-700'
                                      : 'text-slate-600'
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
                          </button>
                        ))}
                      </>
                    )}
            </div>
          </div>
        )}

        {/* 상세 / 경로 / 대피소 시트 */}
        <AnimatePresence mode="wait">
          {selectedDrain && (
            <DrainDetailSheet
              key={`${selectedDrain.id}-${mode}`}
              drain={selectedDrain}
              userLocation={userLocation}
              isFloodContext={mode === 'emergency'}
              onClose={() => setOverlay({ type: 'none' })}
              onCleanupCreated={(eventId) => {
                setMode('normal');
                setNormalTab('drain');
                if (drainStatusFilter !== 'all' && drainStatusFilter !== 'cleanup') {
                  setDrainStatusFilter('all');
                }
                setOverlay({ type: 'cleanup', eventId });
              }}
              onOpenCleanupEvent={(eventId) => {
                setMode('normal');
                setNormalTab('drain');
                if (drainStatusFilter !== 'all' && drainStatusFilter !== 'cleanup') {
                  setDrainStatusFilter('all');
                }
                setOverlay({ type: 'cleanup', eventId });
              }}
            />
          )}

          {selectedCleanupEvent && (
            <CleanupEventSheet
              key={selectedCleanupEvent.eventId}
              event={selectedCleanupEvent}
              userLocation={userLocation}
              onClose={() => setOverlay({ type: 'none' })}
            />
          )}

          {selectedFloodZone && (
            <FloodZoneDetailSheet
              key={selectedFloodZone.id}
              zone={selectedFloodZone}
              userLocation={userLocation}
              onClose={() => setOverlay({ type: 'none' })}
              onViewSafeRoute={handleOpenSafeRouteFromZone}
              onViewNearbyShelters={(zone) =>
                setOverlay({ type: 'shelters', referencePoint: zone.center })
              }
            />
          )}

          {overlay.type === 'route' && activeRoutePlan && (
            <SafeRoutePanel
              key="safe-route"
              originLabel={overlay.originLabel}
              destinationLabel={overlay.destinationLabel}
              routePlan={activeRoutePlan}
              shelters={shelters}
              userLocation={userLocation}
              isNavigating={isNavigating}
              onChangeRoute={(origin, dest, targetCoords) => {
                setOverlay({
                  type: 'route',
                  originLabel: origin,
                  destinationLabel: dest,
                  targetCoords: targetCoords ?? overlay.targetCoords,
                });
              }}
              onStartNavigation={() => {
                setIsNavigating(true);
                showToast('안전 이동 경로 안내를 시작합니다.', 'success');
              }}
              onStopNavigation={() => {
                setIsNavigating(false);
                showToast('경로 안내를 종료했습니다.', 'info');
              }}
              onClose={() => {
                setIsNavigating(false);
                setOverlay({ type: 'none' });
              }}
            />
          )}

          {selectedShelter && (
            <ShelterDetailSheet
              key={selectedShelter.id}
              shelter={selectedShelter}
              userLocation={userLocation}
              onClose={() => {
                setSelectedShelterId(null);
                setOverlay({ type: 'none' });
              }}
              onViewSafeRoute={handleViewRouteToShelter}
              onOpenShelterList={() => {
                const refPoint = userLocation ?? mapCenter;
                if (refPoint) {
                  setOverlay({ type: 'shelters', referencePoint: refPoint });
                } else {
                  setOverlay({ type: 'none' });
                }
              }}
            />
          )}

          {overlay.type === 'shelters' && (
            <ShelterListPanel
              key="shelters"
              shelters={shelters}
              referencePoint={overlay.referencePoint}
              selectedShelterId={selectedShelterId}
              onSelectShelter={handleSelectShelter}
              onViewRouteToShelter={handleViewRouteToShelter}
              onClose={() => setOverlay({ type: 'none' })}
            />
          )}

          {!isPickingLocation &&
            overlay.type === 'none' &&
            mode === 'normal' &&
            normalTab === 'course' &&
            selectedCourse && (
              <SuhoCoursePanel
                key="suho-course-panel"
                courses={suhoCourses}
                selectedCourse={selectedCourse}
                isRunning={isCourseRunning}
                progress01={courseProgress01}
                stampedDrainIds={stampedDrainIds}
                certifiedDrainIds={certifiedDrainIds}
                focusedCheckpointOrder={focusedCheckpointOrder}
                onSelectCourse={(courseId) => {
                  const next = suhoCourses.find((c) => c.id === courseId);
                  setSelectedCourseId(courseId);
                  setCourseProgress01(0);
                  setStampedDrainIds([]);
                  setCertifiedDrainIds([]);
                  setFocusedCheckpointOrder(null);
                  if (next) focusCourseOnMap(next);
                }}
                onStartCourse={() => {
                  stopStepAnimation();
                  const newRunId = `${selectedCourse.id}-${Date.now()}`;
                  setCourseRunId(newRunId);
                  setIsCourseRunning(true);
                  setCourseProgress01(0.03);
                  setStampedDrainIds([]);
                  setCertifiedDrainIds([]);
                  setFocusedCheckpointOrder(selectedCourse.checkpoints[0]?.order ?? 1);
                  setWalkerCoords(selectedCourse.path[0] ?? courseAnchor);
                  focusCourseOnMap(selectedCourse);
                  showToast(
                    `${selectedCourse.name}를 시작했습니다! 경로를 따라 이동하며 빗물받이를 정화해 주세요.`,
                    'success',
                  );
                }}
                onStopCourse={() => {
                  stopStepAnimation();
                  setIsCourseRunning(false);
                  setCourseProgress01(0);
                  setStampedDrainIds([]);
                  setCertifiedDrainIds([]);
                  setWalkerCoords(null);
                  setFocusedCheckpointOrder(null);
                  showToast('수호 코스 진행을 중단했습니다.', 'info');
                }}
                onFocusCheckpoint={(cp) => {
                  setFocusedCheckpointOrder(cp.order);
                  userManuallyPannedRef.current = true;
                  setMapCenter({ lat: cp.drain.lat - 0.0004, lng: cp.drain.lng });
                }}
                onQuickStampCheckpoint={handleQuickStampCheckpoint}
                onCertifyCheckpoint={(cp) => {
                  setFocusedCheckpointOrder(cp.order);
                  setCertTargetDrain(cp.drain);
                }}
                onFinishCourseEarly={() => {
                  animateProgressTo(courseProgress01, 1.0, selectedCourse, () => {
                    openCourseCompletionModal(
                      selectedCourse,
                      stampedDrainIds.length || selectedCourse.checkpoints.length,
                      certifiedDrainIds.length,
                    );
                  });
                }}
              />
            )}

          {certTargetDrain && (
            <CleanupCertModal
              key={`course-cert-${certTargetDrain.id}`}
              defaultAddress={certTargetDrain.address}
              defaultLat={certTargetDrain.lat}
              defaultLng={certTargetDrain.lng}
              onClose={() => setCertTargetDrain(null)}
              onSubmitted={() => {
                const cp = selectedCourse.checkpoints.find(
                  (item) => item.drain.id === certTargetDrain.id,
                );
                const nextStamped = Array.from(
                  new Set([...stampedDrainIds, certTargetDrain.id]),
                );
                const nextCertified = Array.from(
                  new Set([...certifiedDrainIds, certTargetDrain.id]),
                );
                setStampedDrainIds(nextStamped);
                setCertifiedDrainIds(nextCertified);

                if (cp) {
                  setCourseProgress01((prev) => Math.max(prev, cp.progressAt));
                  setWalkerCoords({ lat: cp.drain.lat, lng: cp.drain.lng });
                  showToast(
                    `${cp.order}번 빗물받이 청소 인증 & 정화 스탬프가 기록되었습니다!`,
                    'success',
                  );
                }

                const allStampedNow = selectedCourse.checkpoints.every((item) =>
                  nextStamped.includes(item.drain.id),
                );
                if (allStampedNow) {
                  animateProgressTo(
                    Math.max(courseProgress01, cp?.progressAt ?? 0),
                    1.0,
                    selectedCourse,
                    () => {
                      openCourseCompletionModal(
                        selectedCourse,
                        nextStamped.length,
                        nextCertified.length,
                      );
                    },
                  );
                }
              }}
            />
          )}

          {completedCourseRun && (
            <SuhoCourseCompleteModal
              key={`course-complete-${completedCourseRun.runId}`}
              course={completedCourseRun.course}
              areaName={
                currentDong && currentDong !== '위치 확인 중...'
                  ? `${selectedDistrict.shortName} ${currentDong}`
                  : selectedDistrict.shortName
              }
              stampedCount={completedCourseRun.stampedCount}
              certifiedCount={completedCourseRun.certifiedCount}
              bonusClaimed={completedCourseRun.bonusClaimed}
              isSubmitting={isClaimingCourseBonus}
              onClose={() => {
                setCompletedCourseRun(null);
              }}
              onClaimAndClose={async () => {
                setIsClaimingCourseBonus(true);
                try {
                  if (!completedCourseRun.bonusClaimed) {
                    const res = await awardCourseBonusPoints(
                      completedCourseRun.runId,
                      completedCourseRun.course.name,
                      completedCourseRun.course.bonusPoints,
                    );
                    if (res.awarded) {
                      showToast(
                        `수호 코스 완주 보너스 +${completedCourseRun.course.bonusPoints}P가 적립되었습니다!`,
                        'success',
                      );
                    }
                  }
                  setCompletedCourseRun(null);
                  setIsCourseRunning(false);
                  setCourseProgress01(0);
                  setStampedDrainIds([]);
                  setCertifiedDrainIds([]);
                  setWalkerCoords(null);
                  setFocusedCheckpointOrder(null);
                } catch (err: unknown) {
                  showToast(
                    err instanceof Error ? err.message : '포인트 적립 중 오류가 발생했습니다.',
                    'warning',
                  );
                } finally {
                  setIsClaimingCourseBonus(false);
                }
              }}
              onShareToCommunity={async () => {
                setIsClaimingCourseBonus(true);
                try {
                  if (!completedCourseRun.bonusClaimed) {
                    await awardCourseBonusPoints(
                      completedCourseRun.runId,
                      completedCourseRun.course.name,
                      completedCourseRun.course.bonusPoints,
                    );
                    setCompletedCourseRun((prev) =>
                      prev ? { ...prev, bonusClaimed: true } : null,
                    );
                  }
                  const areaLabel =
                    currentDong && currentDong !== '위치 확인 중...'
                      ? `${selectedDistrict.shortName} ${currentDong}`
                      : selectedDistrict.shortName;
                  const totalPts =
                    completedCourseRun.certifiedCount * 100 +
                    completedCourseRun.course.bonusPoints;
                  const cardDataUrl = renderCourseArtCardImage({
                    course: completedCourseRun.course,
                    cleanedCount: completedCourseRun.stampedCount,
                    totalPoints: totalPts,
                    areaName: areaLabel,
                  });
                  await createPost({
                    category: '자유 소통',
                    title: `[수호 코스 완주] ${areaLabel} ${completedCourseRun.course.name} GPS 드로잉 완성!`,
                    content: `${areaLabel} 일대에서 '${completedCourseRun.course.name}' (${completedCourseRun.course.shapeLabel}) 경로를 따라 걸으며 빗물받이 ${completedCourseRun.stampedCount}개소를 정화하고 총 +${totalPts}P를 획득했어요! 함께 동네 빗물받이를 지켜요.`,
                    location: areaLabel,
                    imageURL: cardDataUrl || undefined,
                  });
                  setCompletedCourseRun(null);
                  setIsCourseRunning(false);
                  setCourseProgress01(0);
                  setStampedDrainIds([]);
                  setCertifiedDrainIds([]);
                  setWalkerCoords(null);
                  setFocusedCheckpointOrder(null);
                  navigate('/community');
                } catch (err: unknown) {
                  showToast(
                    err instanceof Error ? err.message : '커뮤니티 공유 중 오류가 발생했습니다.',
                    'warning',
                  );
                } finally {
                  setIsClaimingCourseBonus(false);
                }
              }}
            />
          )}
        </AnimatePresence>

        <KakaoPostcodeModal
          isOpen={isPostcodeOpen}
          onClose={() => setIsPostcodeOpen(false)}
          title="지도 위치 우편번호 검색"
          onSelect={(sel: KakaoPostcodeSelection) => {
            if (sel.lat === null || sel.lng === null) {
              showToast('선택한 주소의 지도 좌표를 확인하지 못했습니다.', 'warning');
              return;
            }
            const nextCoords = { lat: sel.lat, lng: sel.lng };
            userManuallyPannedRef.current = true;
            setMapCenter(nextCoords);
            setZoomPreset((prev) => ({
              zoom: 16.0,
              kakaoLevel: 3,
              seq: (prev?.seq ?? 0) + 1,
            }));
            if (isPickingLocation) {
              setPickCenter(nextCoords);
            }
            setIsSearchFocused(false);
            showToast(`${sel.address} 위치로 지도를 이동했습니다.`, 'success');
          }}
        />
      </div>
    </div>
  );
}
