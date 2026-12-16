import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Crosshair,
  Loader2,
  MapPinOff,
  Minus,
  Plus,
  RefreshCw,
  Users,
  Wrench,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppMode,
  CleanupEvent,
  DrainFacility,
  EmergencyMapTab,
  FloodRiskZone,
  LatLng,
  NormalMapTab,
  SafeRoutePlan,
  ShelterFacility,
  SuhoCourseCheckpoint,
  SuhoCoursePlan,
} from '../../types/suhodae';
import { slicePolylineByProgress } from '../../utils/suhoCourses';
import { LocationErrorInfo } from '../../utils/geo';
import {
  getShelterMarkerSrc,
  SHELTER_MARKER_ASSETS,
  SHELTER_MARKER_COLORS,
  ShelterFacilityCategory,
} from '../../utils/shelterMarker';

interface InteractiveMapCanvasProps {
  mode: AppMode;
  activeTab: NormalMapTab | EmergencyMapTab;
  center: LatLng | null;
  userLocation: LatLng | null;
  drains: DrainFacility[];
  cleanupEvents?: CleanupEvent[];
  floodZones: FloodRiskZone[];
  shelters: ShelterFacility[];
  selectedDrainId: string | null;
  selectedCleanupEventId?: string | null;
  selectedFloodZoneId: string | null;
  selectedShelterId: string | null;
  activeRoute: SafeRoutePlan | null;
  onSelectDrain: (drain: DrainFacility) => void;
  onSelectCleanupEvent?: (event: CleanupEvent) => void;
  onSelectFloodZone: (zone: FloodRiskZone) => void;
  onSelectShelter: (shelter: ShelterFacility) => void;
  onRecenterUser: () => void;
  onUserPan?: () => void;
  onViewCenterChange?: (center: LatLng) => void;
  hideUserMarker?: boolean;
  locationSource?: 'gps' | 'manual' | 'idle' | 'error';
  locationAccuracy?: number | null;
  locationError?: LocationErrorInfo | null;
  isLocating?: boolean;
  userDongLabel?: string;
  zoomPreset?: { zoom: number; kakaoLevel: number; seq: number } | null;
  activeCourse?: {
    plan: SuhoCoursePlan;
    isRunning: boolean;
    progress01: number;
    stampedDrainIds: string[];
    currentWalkerCoords?: LatLng | null;
    nextCheckpointOrder?: number | null;
  } | null;
  onSelectCourseCheckpoint?: (checkpoint: SuhoCourseCheckpoint) => void;
}

interface KakaoLatLngInstance {
  getLat: () => number;
  getLng: () => number;
}

interface KakaoMapInstance {
  setCenter: (pos: KakaoLatLngInstance) => void;
  getCenter: () => KakaoLatLngInstance;
  setLevel: (level: number) => void;
  getLevel: () => number;
  relayout: () => void;
}

declare global {
  interface Window {
    kakao?: {
      maps?: {
        load: (cb: () => void) => void;
        LatLng: new (lat: number, lng: number) => KakaoLatLngInstance;
        Map: new (
          container: HTMLElement,
          options: { center: KakaoLatLngInstance; level: number },
        ) => KakaoMapInstance;
        Polygon: new (opts: Record<string, unknown>) => { setMap: (m: unknown) => void };
        Polyline: new (opts: Record<string, unknown>) => { setMap: (m: unknown) => void };
        CustomOverlay: new (opts: Record<string, unknown>) => { setMap: (m: unknown) => void };
        event: {
          addListener: (
            target: unknown,
            type: string,
            handler: (...args: unknown[]) => void,
          ) => void;
          removeListener: (
            target: unknown,
            type: string,
            handler: (...args: unknown[]) => void,
          ) => void;
        };
        Roadview: new (container: HTMLElement) => {
          setPanoId: (id: number, pos: unknown) => void;
          setViewpoint: (vp: { pan: number; tilt: number; zoom: number }) => void;
        };
        RoadviewClient: new () => {
          getNearestPanoId: (pos: unknown, radius: number, cb: (id: number | null) => void) => void;
        };
      };
    };
  }
}

const TILE_SIZE = 256;

function lngToWorldX(lng: number, zoom: number): number {
  return ((lng + 180) / 360) * TILE_SIZE * Math.pow(2, zoom);
}

function latToWorldY(lat: number, zoom: number): number {
  const sinLat = Math.sin((lat * Math.PI) / 180);
  const clamped = Math.max(-0.9999, Math.min(0.9999, sinLat));
  return (
    (0.5 - Math.log((1 + clamped) / (1 - clamped)) / (4 * Math.PI)) *
    TILE_SIZE *
    Math.pow(2, zoom)
  );
}

function worldXToLng(worldX: number, zoom: number): number {
  return (worldX / (TILE_SIZE * Math.pow(2, zoom))) * 360 - 180;
}

function worldYToLat(worldY: number, zoom: number): number {
  const n = Math.PI - (2 * Math.PI * worldY) / (TILE_SIZE * Math.pow(2, zoom));
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function InteractiveMapCanvas({
  mode,
  activeTab,
  center,
  userLocation,
  drains,
  cleanupEvents = [],
  floodZones,
  shelters,
  selectedDrainId,
  selectedCleanupEventId = null,
  selectedFloodZoneId,
  selectedShelterId,
  activeRoute,
  onSelectDrain,
  onSelectCleanupEvent,
  onSelectFloodZone,
  onSelectShelter,
  onRecenterUser,
  onUserPan,
  onViewCenterChange,
  hideUserMarker = false,
  locationSource = 'idle',
  locationAccuracy = null,
  locationError = null,
  isLocating = false,
  userDongLabel,
  zoomPreset = null,
  activeCourse = null,
  onSelectCourseCheckpoint,
}: InteractiveMapCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const kakaoContainerRef = useRef<HTMLDivElement>(null);
  const kakaoMapRef = useRef<KakaoMapInstance | null>(null);
  const kakaoOverlaysRef = useRef<Array<{ setMap: (m: unknown) => void }>>([]);
  const [hasKakaoSdk, setHasKakaoSdk] = useState(false);

  const [viewCenter, setViewCenter] = useState<LatLng | null>(center);
  const [zoomLevel, setZoomLevel] = useState<number>(15.5); // Web Mercator zoom 11.5..18
  const [viewportSize, setViewportSize] = useState({ width: 800, height: 600 });

  const onUserPanRef = useRef(onUserPan);
  onUserPanRef.current = onUserPan;
  const onViewCenterChangeRef = useRef(onViewCenterChange);
  onViewCenterChangeRef.current = onViewCenterChange;
  const onSelectDrainRef = useRef(onSelectDrain);
  onSelectDrainRef.current = onSelectDrain;
  const onSelectCleanupEventRef = useRef(onSelectCleanupEvent);
  onSelectCleanupEventRef.current = onSelectCleanupEvent;
  const onSelectFloodZoneRef = useRef(onSelectFloodZone);
  onSelectFloodZoneRef.current = onSelectFloodZone;
  const onSelectShelterRef = useRef(onSelectShelter);
  onSelectShelterRef.current = onSelectShelter;
  const onSelectCourseCheckpointRef = useRef(onSelectCourseCheckpoint);
  onSelectCourseCheckpointRef.current = onSelectCourseCheckpoint;

  const dragState = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    startWorldX: number;
    startWorldY: number;
    moved: boolean;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    startWorldX: 0,
    startWorldY: 0,
    moved: false,
  });

  useEffect(() => {
    setViewCenter(center);
  }, [center?.lat, center?.lng]);

  useEffect(() => {
    if (!hasKakaoSdk && viewCenter) {
      onViewCenterChangeRef.current?.(viewCenter);
    }
  }, [hasKakaoSdk, viewCenter?.lat, viewCenter?.lng]);

  // Measure map viewport for crisp projection & Kakao relayout
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      setViewportSize({
        width: el.clientWidth || 800,
        height: el.clientHeight || 600,
      });
      kakaoMapRef.current?.relayout();
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Load Kakao Maps SDK if VITE_KAKAO_MAP_KEY is provided, with safe fallback to built-in map on error
  useEffect(() => {
    const kakaoKey = (import.meta.env.VITE_KAKAO_MAP_KEY as string | undefined)?.trim();
    if (!kakaoKey) return;

    if (window.kakao?.maps?.Map) {
      setHasKakaoSdk(true);
      return;
    }

    let cancelled = false;
    const existingScript = document.querySelector<HTMLScriptElement>('script[data-kakao-maps-sdk="true"]');

    const activateSdk = () => {
      if (cancelled) return;
      if (window.kakao?.maps?.load) {
        window.kakao.maps.load(() => {
          if (!cancelled && window.kakao?.maps?.Map) {
            setHasKakaoSdk(true);
          }
        });
      } else {
        console.warn('[SuhoDae Map] Kakao SDK loaded without kakao.maps.load; using built-in map.');
        setHasKakaoSdk(false);
      }
    };

    const handleFailure = (reason: string) => {
      if (cancelled) return;
      console.warn(
        `[SuhoDae Map] 카카오 지도 SDK 연동 실패 (${reason}) — 현재 도메인(${window.location.origin})이 Kakao Developers 웹 플랫폼 도메인에 등록되어 있는지 확인해 주세요. 내장 지도로 자동 전환합니다.`,
      );
      setHasKakaoSdk(false);
    };

    if (existingScript) {
      if (existingScript.dataset.loaded === 'true') {
        activateSdk();
        return;
      }
      if (existingScript.dataset.failed === 'true') {
        handleFailure('이전 스크립트 로드 실패');
        return;
      }
      existingScript.addEventListener('load', activateSdk);
      const onErr = () => handleFailure('네트워크/도메인 차단(404)');
      existingScript.addEventListener('error', onErr);
      return () => {
        cancelled = true;
        existingScript.removeEventListener('load', activateSdk);
        existingScript.removeEventListener('error', onErr);
      };
    }

    const script = document.createElement('script');
    script.dataset.kakaoMapsSdk = 'true';
    script.src = `https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(kakaoKey)}&libraries=services&autoload=false`;
    script.async = true;

    const timeoutId = window.setTimeout(() => {
      if (!window.kakao?.maps?.Map) {
        script.dataset.failed = 'true';
        handleFailure('응답 시간 초과');
      }
    }, 6000);

    script.onload = () => {
      window.clearTimeout(timeoutId);
      script.dataset.loaded = 'true';
      activateSdk();
    };
    script.onerror = () => {
      window.clearTimeout(timeoutId);
      script.dataset.failed = 'true';
      handleFailure('HTTP 404 또는 도메인 불일치');
    };
    document.head.appendChild(script);

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, []);

  // Initialize Kakao Map instance ONLY when SDK is ready AND a valid coordinate center exists
  useEffect(() => {
    if (!hasKakaoSdk || !kakaoContainerRef.current || !window.kakao?.maps?.Map || !center) return;
    if (kakaoMapRef.current) return;

    const maps = window.kakao.maps;
    const map = new maps.Map(kakaoContainerRef.current, {
      center: new maps.LatLng(center.lat, center.lng),
      level: 4,
    });
    kakaoMapRef.current = map;

    const handleDragStart = () => {
      onUserPanRef.current?.();
    };

    const handleIdle = () => {
      const c = map.getCenter();
      const next = { lat: c.getLat(), lng: c.getLng() };
      setViewCenter(next);
      onViewCenterChangeRef.current?.(next);
    };

    maps.event.addListener(map, 'dragstart', handleDragStart);
    maps.event.addListener(map, 'idle', handleIdle);

    return () => {
      maps.event.removeListener(map, 'dragstart', handleDragStart);
      maps.event.removeListener(map, 'idle', handleIdle);
      kakaoOverlaysRef.current.forEach((ov) => ov.setMap(null));
      kakaoOverlaysRef.current = [];
      kakaoMapRef.current = null;
    };
  }, [hasKakaoSdk, Boolean(center)]);

  // Sync external center prop updates into Kakao Map via new kakao.maps.LatLng(lat, lng)
  useEffect(() => {
    if (!hasKakaoSdk || !kakaoMapRef.current || !window.kakao?.maps || !center) return;
    const map = kakaoMapRef.current;
    const current = map.getCenter();
    if (
      Math.abs(current.getLat() - center.lat) > 0.00003 ||
      Math.abs(current.getLng() - center.lng) > 0.00003
    ) {
      map.setCenter(new window.kakao.maps.LatLng(center.lat, center.lng));
    }
  }, [hasKakaoSdk, center?.lat, center?.lng]);

  useEffect(() => {
    if (!zoomPreset) return;
    setZoomLevel(zoomPreset.zoom);
    if (hasKakaoSdk && kakaoMapRef.current) {
      kakaoMapRef.current.setLevel(zoomPreset.kakaoLevel);
    }
  }, [hasKakaoSdk, zoomPreset?.seq]);

  const showDrains =
    (mode === 'normal' && (activeTab === 'drain' || activeTab === 'reports')) ||
    (mode === 'emergency' && activeTab === 'report');
  const showCleanupEvents = mode === 'normal' && activeTab === 'drain' && cleanupEvents.length > 0;
  const showFloodZones = mode === 'emergency' || activeTab === 'flood';
  const showShelters = activeTab === 'shelter' || Boolean(activeRoute);
  const showCourse = mode === 'normal' && activeTab === 'course' && Boolean(activeCourse);

  const courseSlice = useMemo(() => {
    if (!showCourse || !activeCourse) return null;
    if (!activeCourse.isRunning && activeCourse.progress01 <= 0) return null;
    return slicePolylineByProgress(activeCourse.plan.path, activeCourse.progress01);
  }, [showCourse, activeCourse]);

  const visibleDrains = useMemo(() => {
    const filtered =
      mode === 'emergency' && activeTab === 'report'
        ? drains.filter((d) => d.status === 'danger' || d.isEmergencyFloodReport)
        : drains;
    if (filtered.length <= 90) return filtered;
    const anchor = viewCenter ?? center;
    if (!anchor) return filtered.slice(0, 90);

    const priorityIds = new Set<string>();
    const prioritized: DrainFacility[] = [];
    for (const d of filtered) {
      if (d.dataSource === 'firestore' || d.id === selectedDrainId) {
        priorityIds.add(d.id);
        prioritized.push(d);
      }
    }

    const remainingBudget = Math.max(20, 90 - prioritized.length);
    const nearest = filtered
      .filter((d) => !priorityIds.has(d.id))
      .map((drain) => ({
        drain,
        distSq:
          (drain.lat - anchor.lat) * (drain.lat - anchor.lat) +
          (drain.lng - anchor.lng) * (drain.lng - anchor.lng),
      }))
      .sort((a, b) => a.distSq - b.distSq)
      .slice(0, remainingBudget)
      .map((item) => item.drain);

    return [...prioritized, ...nearest];
  }, [drains, mode, activeTab, viewCenter?.lat, viewCenter?.lng, center?.lat, center?.lng, selectedDrainId]);

  const visibleShelters = useMemo(() => {
    if (!showShelters) return [];
    if (shelters.length <= 35) return shelters;
    const anchor = viewCenter ?? center;
    if (!anchor) return shelters.slice(0, 35);

    const nearest = shelters
      .map((s) => ({
        shelter: s,
        distSq:
          (s.lat - anchor.lat) * (s.lat - anchor.lat) +
          (s.lng - anchor.lng) * (s.lng - anchor.lng),
      }))
      .sort((a, b) => a.distSq - b.distSq)
      .slice(0, 35)
      .map((item) => item.shelter);

    if (selectedShelterId && !nearest.some((s) => s.id === selectedShelterId)) {
      const selected = shelters.find((s) => s.id === selectedShelterId);
      if (selected) nearest.unshift(selected);
    }
    return nearest;
  }, [showShelters, shelters, viewCenter?.lat, viewCenter?.lng, center?.lat, center?.lng, selectedShelterId]);

  // Render polygons, polylines, markers, and user pin natively inside Kakao Map
  useEffect(() => {
    if (!hasKakaoSdk || !kakaoMapRef.current || !window.kakao?.maps) return;
    const maps = window.kakao.maps;
    const map = kakaoMapRef.current;

    kakaoOverlaysRef.current.forEach((ov) => ov.setMap(null));
    kakaoOverlaysRef.current = [];

    if (showFloodZones) {
      floodZones.forEach((zone) => {
        const isSelected = selectedFloodZoneId === zone.id;
        const isDanger = zone.level === 'danger';

        if (zone.polygon && zone.polygon.length >= 3) {
          const polygon = new maps.Polygon({
            path: zone.polygon.map((p) => new maps.LatLng(p.lat, p.lng)),
            strokeWeight: isSelected ? 3 : 2,
            strokeColor: isDanger ? '#DC2626' : '#F59E0B',
            strokeOpacity: isSelected ? 0.9 : 0.72,
            fillColor: isDanger ? '#EF4444' : '#F59E0B',
            fillOpacity: isSelected ? 0.28 : 0.16,
          });
          polygon.setMap(map);
          kakaoOverlaysRef.current.push(polygon);
        }

        const isTestZone = zone.dataSource === 'test-seed' || !zone.dataSource;
        const badge = document.createElement('button');
        badge.type = 'button';
        badge.className = `flex items-center gap-1 px-2.5 py-1 rounded-full border border-white shadow-md text-[11px] font-bold text-white cursor-pointer ${
          isDanger ? 'bg-red-600' : 'bg-amber-500'
        } ${isSelected ? 'scale-110 ring-4 ring-red-500/30' : ''}`;
        badge.textContent = isDanger
          ? isTestZone
            ? '⚠ 침수 위험 · 테스트'
            : '⚠ 침수 위험'
          : isTestZone
            ? '⚠ 주의 구역 · 테스트'
            : '⚠ 주의 구역';
        badge.addEventListener('click', (ev) => {
          ev.stopPropagation();
          onSelectFloodZoneRef.current(zone);
        });

        const overlay = new maps.CustomOverlay({
          position: new maps.LatLng(zone.center.lat, zone.center.lng),
          content: badge,
          yAnchor: 0.5,
          clickable: true,
        });
        overlay.setMap(map);
        kakaoOverlaysRef.current.push(overlay);
      });
    }

    if (activeRoute) {
      activeRoute.segments.forEach((seg) => {
        const color =
          seg.safety === 'safe' ? '#10B981' : seg.safety === 'caution' ? '#F59E0B' : '#EF4444';
        const outline = new maps.Polyline({
          path: seg.points.map((p) => new maps.LatLng(p.lat, p.lng)),
          strokeWeight: 9,
          strokeColor: '#FFFFFF',
          strokeOpacity: 0.95,
        });
        outline.setMap(map);
        kakaoOverlaysRef.current.push(outline);

        const line = new maps.Polyline({
          path: seg.points.map((p) => new maps.LatLng(p.lat, p.lng)),
          strokeWeight: 5.5,
          strokeColor: color,
          strokeOpacity: 0.95,
        });
        line.setMap(map);
        kakaoOverlaysRef.current.push(line);
      });
    }

    if (showDrains) {
      visibleDrains.forEach((drain) => {
        const isSelected = selectedDrainId === drain.id;
        const isReported = drain.dataSource === 'firestore';
        const isTestSeed = drain.dataSource === 'test-seed' || !drain.dataSource;
        const meta =
          drain.status === 'normal'
            ? { bg: '#059669', label: '정상', symbol: '✓' }
            : drain.status === 'caution'
              ? { bg: '#F59E0B', label: '주의', symbol: '!' }
              : drain.status === 'danger'
                ? { bg: '#DC2626', label: '위험', symbol: '▲' }
                : { bg: '#475569', label: '점검중', symbol: '⚙' };

        const labelText = isReported
          ? `제보 · ${meta.label}`
          : isTestSeed
            ? `테스트 · ${meta.label}`
            : meta.label;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.setAttribute('aria-label', `${drain.name} (${labelText})`);
        btn.style.cssText = 'display:flex;flex-direction:column;align-items:center;background:transparent;border:0;padding:0;cursor:pointer;';
        btn.innerHTML = `
          <span style="width:${isReported ? 28 : 26}px;height:${isReported ? 28 : 26}px;border-radius:10px;background:${meta.bg};color:#fff;border:2px solid #fff;box-shadow:0 2px 8px rgba(15,23,42,.24);display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:800;${
            isSelected
              ? 'outline:3px solid rgba(19,111,120,0.42);transform:scale(1.12);'
              : isReported
                ? 'outline:2px solid rgba(19,111,120,0.48);'
                : ''
          }">${meta.symbol}</span>
          <span style="margin-top:2px;padding:0 5px;border-radius:5px;background:${
            isReported ? '#E6F4F1' : isTestSeed ? '#FFFBEB' : 'rgba(255,255,255,0.95)'
          };border:1px solid ${
            isReported ? '#136F78' : isTestSeed ? '#FCD34D' : '#E2E8F0'
          };font-size:9px;font-weight:700;color:${
            isReported ? '#0F5961' : isTestSeed ? '#92400E' : '#1E293B'
          };box-shadow:0 1px 2px rgba(0,0,0,0.08);white-space:nowrap;">${escapeHtml(
            labelText,
          )}</span>
        `;
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          onSelectDrainRef.current(drain);
        });

        const overlay = new maps.CustomOverlay({
          position: new maps.LatLng(drain.lat, drain.lng),
          content: btn,
          yAnchor: 1,
          zIndex: isSelected ? 16 : isReported ? 7 : 2,
          clickable: true,
        });
        overlay.setMap(map);
        kakaoOverlaysRef.current.push(overlay);
      });
    }

    if (showCleanupEvents) {
      cleanupEvents.forEach((evt) => {
        const isSelected = selectedCleanupEventId === evt.eventId;
        const count = evt.participantIds.length;
        const isFull = evt.status === 'full' || count >= evt.capacity;
        const pinBg = isFull ? '#0F766E' : '#0284C7';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.setAttribute('aria-label', `청소팀 모집: ${evt.title} (${count}/${evt.capacity}명)`);
        btn.style.cssText = 'display:flex;flex-direction:column;align-items:center;background:transparent;border:0;padding:0;cursor:pointer;';
        btn.innerHTML = `
          <span style="width:30px;height:30px;border-radius:9999px;background:${pinBg};color:#fff;border:2px solid #fff;box-shadow:0 3px 10px rgba(2,132,199,.32);display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:800;${
            isSelected ? 'outline:4px solid rgba(2,132,199,0.35);transform:scale(1.12);' : ''
          }">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
          </span>
          <span style="margin-top:2px;padding:1px 6px;border-radius:6px;background:${pinBg};color:#fff;border:1px solid #fff;font-size:9.5px;font-weight:700;box-shadow:0 1px 4px rgba(15,23,42,0.2);white-space:nowrap;">청소모집 ${count}/${evt.capacity}</span>
        `;
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          onSelectCleanupEventRef.current?.(evt);
        });

        const overlay = new maps.CustomOverlay({
          position: new maps.LatLng(evt.lat, evt.lng),
          content: btn,
          yAnchor: 1,
          zIndex: isSelected ? 18 : 10,
          clickable: true,
        });
        overlay.setMap(map);
        kakaoOverlaysRef.current.push(overlay);
      });
    }

    if (showShelters) {
      visibleShelters.forEach((shelter) => {
        const isSelected = selectedShelterId === shelter.id;
        const markerSrc = getShelterMarkerSrc(shelter.category);
        const labelBg = SHELTER_MARKER_COLORS[shelter.category] ?? '#0F5961';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.setAttribute('aria-label', `${shelter.name} 대피소 (${shelter.category})`);
        btn.title = shelter.name;
        btn.style.cssText = 'display:flex;flex-direction:column;align-items:center;background:transparent;border:0;padding:0;cursor:pointer;';
        btn.innerHTML = `
          <img src="${markerSrc}" alt="" draggable="false" width="${isSelected ? 34 : 26}" height="${isSelected ? 41 : 31}" style="display:block;width:${isSelected ? 34 : 26}px;height:${isSelected ? 41 : 31}px;max-width:none;object-fit:contain;filter:drop-shadow(0 2px 4px rgba(15,23,42,0.28));transition:transform .15s ease;" />
          ${
            isSelected
              ? `<span style="margin-top:2px;padding:1px 6px;border-radius:6px;background:${labelBg};color:#FFFFFF;border:1px solid ${labelBg};font-size:10px;font-weight:700;box-shadow:0 1px 4px rgba(15,23,42,0.2);white-space:nowrap;max-width:110px;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(
                  shelter.name,
                )}</span>`
              : ''
          }
        `;
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          onSelectShelterRef.current(shelter);
        });

        const overlay = new maps.CustomOverlay({
          position: new maps.LatLng(shelter.lat, shelter.lng),
          content: btn,
          yAnchor: 1,
          clickable: true,
        });
        overlay.setMap(map);
        kakaoOverlaysRef.current.push(overlay);
      });
    }

    if (showCourse && activeCourse) {
      const { plan, isRunning, stampedDrainIds, currentWalkerCoords, nextCheckpointOrder } =
        activeCourse;

      const guideWhite = new maps.Polyline({
        path: plan.path.map((p) => new maps.LatLng(p.lat, p.lng)),
        strokeWeight: 8,
        strokeColor: '#FFFFFF',
        strokeOpacity: 0.78,
        strokeStyle: 'shortdash',
      });
      guideWhite.setMap(map);
      kakaoOverlaysRef.current.push(guideWhite);

      const guideLine = new maps.Polyline({
        path: plan.path.map((p) => new maps.LatLng(p.lat, p.lng)),
        strokeWeight: 4.5,
        strokeColor: plan.color,
        strokeOpacity: isRunning ? 0.42 : 0.85,
        strokeStyle: 'shortdash',
      });
      guideLine.setMap(map);
      kakaoOverlaysRef.current.push(guideLine);

      if (courseSlice && courseSlice.completedPoints.length >= 2) {
        const solidHalo = new maps.Polyline({
          path: courseSlice.completedPoints.map((p) => new maps.LatLng(p.lat, p.lng)),
          strokeWeight: 10,
          strokeColor: '#FFFFFF',
          strokeOpacity: 0.95,
          strokeStyle: 'solid',
        });
        solidHalo.setMap(map);
        kakaoOverlaysRef.current.push(solidHalo);

        const solidLine = new maps.Polyline({
          path: courseSlice.completedPoints.map((p) => new maps.LatLng(p.lat, p.lng)),
          strokeWeight: 6,
          strokeColor: plan.color,
          strokeOpacity: 0.98,
          strokeStyle: 'solid',
        });
        solidLine.setMap(map);
        kakaoOverlaysRef.current.push(solidLine);
      }

      plan.checkpoints.forEach((cp) => {
        const isStamped = stampedDrainIds.includes(cp.drain.id);
        const isNext = isRunning && !isStamped && nextCheckpointOrder === cp.order;
        const badgeBg = isStamped
          ? '#059669'
          : cp.drain.status === 'danger'
            ? '#DC2626'
            : '#F59E0B';

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.setAttribute('aria-label', `${cp.order}번 경유 빗물받이 ${cp.drain.name}`);
        btn.style.cssText =
          'display:flex;flex-direction:column;align-items:center;background:transparent;border:0;padding:0;cursor:pointer;';
        btn.innerHTML = `
          <span style="width:${isNext ? 34 : 30}px;height:${isNext ? 34 : 30}px;border-radius:9999px;background:${badgeBg};color:#fff;border:2.5px solid #fff;box-shadow:0 3px 10px rgba(15,23,42,.28);display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:800;${
            isNext ? `outline:4px solid ${plan.color}44;` : ''
          }">${isStamped ? '✓' : cp.order}</span>
          <span style="margin-top:2px;padding:1px 6px;border-radius:6px;background:${
            isStamped ? '#ECFDF5' : isNext ? plan.color : 'rgba(255,255,255,0.96)'
          };color:${
            isStamped ? '#047857' : isNext ? '#FFFFFF' : '#1E293B'
          };border:1px solid ${
            isStamped ? '#A7F3D0' : isNext ? plan.color : '#E2E8F0'
          };font-size:9.5px;font-weight:700;white-space:nowrap;box-shadow:0 1px 3px rgba(0,0,0,0.12);">${
            isStamped ? '정화 완료' : isNext ? '다음 목표' : cp.drain.status === 'danger' ? '위험' : '주의'
          }</span>
        `;
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          onSelectCourseCheckpointRef.current?.(cp);
        });

        const overlay = new maps.CustomOverlay({
          position: new maps.LatLng(cp.drain.lat, cp.drain.lng),
          content: btn,
          yAnchor: 1,
          zIndex: isNext ? 18 : 12,
          clickable: true,
        });
        overlay.setMap(map);
        kakaoOverlaysRef.current.push(overlay);
      });

      const walkerPt = currentWalkerCoords ?? courseSlice?.currentPoint;
      if (isRunning && walkerPt) {
        const walkerEl = document.createElement('div');
        walkerEl.style.cssText = 'pointer-events:none;display:flex;align-items:center;justify-content:center;';
        walkerEl.innerHTML = `<span style="width:20px;height:20px;border-radius:9999px;background:${plan.color};border:3px solid #fff;box-shadow:0 0 0 6px ${plan.color}33,0 3px 8px rgba(0,0,0,0.28);display:block;"></span>`;
        const walkerOverlay = new maps.CustomOverlay({
          position: new maps.LatLng(walkerPt.lat, walkerPt.lng),
          content: walkerEl,
          yAnchor: 0.5,
          zIndex: 25,
        });
        walkerOverlay.setMap(map);
        kakaoOverlaysRef.current.push(walkerOverlay);
      }
    }

    if (!hideUserMarker && userLocation && (locationSource === 'gps' || locationSource === 'manual')) {
      const labelText =
        userDongLabel && userDongLabel !== '위치 확인 중...'
          ? `현위치 · ${userDongLabel}`
          : '내 위치';
      const wrapper = document.createElement('div');
      wrapper.style.cssText = 'display:flex;flex-direction:column;align-items:center;pointer-events:none;';
      wrapper.innerHTML = `
        <div style="width:36px;height:36px;border-radius:9999px;background:rgba(19,111,120,0.18);border:1px solid rgba(19,111,120,0.45);display:flex;align-items:center;justify-content:center;">
          <span style="display:block;width:15px;height:15px;border-radius:9999px;background:#136F78;border:2px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.28);"></span>
        </div>
        <span style="margin-top:3px;padding:2px 7px;border-radius:6px;background:rgba(15,23,42,0.88);color:#fff;font-size:10px;font-weight:700;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,0.2);">${escapeHtml(
          labelText,
        )}</span>
      `;
      const overlay = new maps.CustomOverlay({
        position: new maps.LatLng(userLocation.lat, userLocation.lng),
        content: wrapper,
        yAnchor: 0.5,
      });
      overlay.setMap(map);
      kakaoOverlaysRef.current.push(overlay);
    }
  }, [
    hasKakaoSdk,
    center?.lat,
    center?.lng,
    showFloodZones,
    showDrains,
    showCleanupEvents,
    showShelters,
    showCourse,
    activeCourse,
    courseSlice,
    floodZones,
    visibleDrains,
    cleanupEvents,
    visibleShelters,
    activeRoute,
    selectedDrainId,
    selectedCleanupEventId,
    selectedFloodZoneId,
    selectedShelterId,
    hideUserMarker,
    locationSource,
    userLocation?.lat,
    userLocation?.lng,
    userDongLabel,
  ]);

  const centerWorld = useMemo(() => {
    if (!viewCenter) return null;
    return {
      x: lngToWorldX(viewCenter.lng, zoomLevel),
      y: latToWorldY(viewCenter.lat, zoomLevel),
    };
  }, [viewCenter?.lat, viewCenter?.lng, zoomLevel]);

  const project = useCallback(
    (pos: LatLng) => {
      if (!centerWorld) return { x: viewportSize.width / 2, y: viewportSize.height / 2 };
      const x = viewportSize.width / 2 + (lngToWorldX(pos.lng, zoomLevel) - centerWorld.x);
      const y = viewportSize.height / 2 + (latToWorldY(pos.lat, zoomLevel) - centerWorld.y);
      return { x, y };
    },
    [viewportSize.width, viewportSize.height, zoomLevel, centerWorld],
  );

  // Visible Web Mercator raster tiles matching exact project() math
  const visibleTiles = useMemo(() => {
    if (hasKakaoSdk || !centerWorld) return [];
    const tileZoom = Math.max(11, Math.min(18, Math.round(zoomLevel)));
    const tileScreenSize = TILE_SIZE * Math.pow(2, zoomLevel - tileZoom);
    const maxTileIdx = Math.pow(2, tileZoom);

    const topLeftWorldX = centerWorld.x - viewportSize.width / 2;
    const topLeftWorldY = centerWorld.y - viewportSize.height / 2;
    const bottomRightWorldX = centerWorld.x + viewportSize.width / 2;
    const bottomRightWorldY = centerWorld.y + viewportSize.height / 2;

    const minTx = Math.floor(topLeftWorldX / tileScreenSize);
    const maxTx = Math.floor(bottomRightWorldX / tileScreenSize);
    const minTy = Math.max(0, Math.floor(topLeftWorldY / tileScreenSize));
    const maxTy = Math.min(maxTileIdx - 1, Math.floor(bottomRightWorldY / tileScreenSize));

    const tiles: Array<{
      key: string;
      url: string;
      fallbackUrl: string;
      left: number;
      top: number;
      size: number;
    }> = [];

    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        const wrappedTx = ((tx % maxTileIdx) + maxTileIdx) % maxTileIdx;
        const left = tx * tileScreenSize - topLeftWorldX;
        const top = ty * tileScreenSize - topLeftWorldY;
        tiles.push({
          key: `${tileZoom}-${tx}-${ty}`,
          url: `https://basemaps.cartocdn.com/rastertiles/voyager/${tileZoom}/${wrappedTx}/${ty}.png`,
          fallbackUrl: `https://tile.openstreetmap.org/${tileZoom}/${wrappedTx}/${ty}.png`,
          left,
          top,
          size: tileScreenSize + 0.6,
        });
      }
    }
    return tiles;
  }, [hasKakaoSdk, zoomLevel, centerWorld?.x, centerWorld?.y, viewportSize.width, viewportSize.height]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (hasKakaoSdk || !viewCenter) return;
    if ((e.target as HTMLElement).closest('button')) return;
    dragState.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      startWorldX: lngToWorldX(viewCenter.lng, zoomLevel),
      startWorldY: latToWorldY(viewCenter.lat, zoomLevel),
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (hasKakaoSdk || !dragState.current.active || !viewCenter) return;
    const dx = e.clientX - dragState.current.startX;
    const dy = e.clientY - dragState.current.startY;
    if (!dragState.current.moved && (Math.abs(dx) > 4 || Math.abs(dy) > 4)) {
      dragState.current.moved = true;
      onUserPan?.();
    }
    const nextWorldX = dragState.current.startWorldX - dx;
    const nextWorldY = dragState.current.startWorldY - dy;
    const nextLat = Math.max(-85, Math.min(85, worldYToLat(nextWorldY, zoomLevel)));
    const nextLng = worldXToLng(nextWorldX, zoomLevel);
    setViewCenter({ lat: nextLat, lng: nextLng });
  };

  const handlePointerUp = () => {
    dragState.current.active = false;
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (hasKakaoSdk || !viewCenter) return;
    const delta = e.deltaY < 0 ? 0.5 : -0.5;
    setZoomLevel((z) => Math.max(11.5, Math.min(18, z + delta)));
  };

  const handleZoomIn = () => {
    if (!viewCenter) return;
    if (hasKakaoSdk && kakaoMapRef.current) {
      kakaoMapRef.current.setLevel(Math.max(1, kakaoMapRef.current.getLevel() - 1));
      return;
    }
    setZoomLevel((z) => Math.min(18, z + 0.6));
  };

  const handleZoomOut = () => {
    if (!viewCenter) return;
    if (hasKakaoSdk && kakaoMapRef.current) {
      kakaoMapRef.current.setLevel(Math.min(14, kakaoMapRef.current.getLevel() + 1));
      return;
    }
    setZoomLevel((z) => Math.max(11.5, z - 0.6));
  };

  const handleRecenter = () => {
    if (userLocation) {
      setViewCenter(userLocation);
      if (hasKakaoSdk && kakaoMapRef.current && window.kakao?.maps) {
        kakaoMapRef.current.setCenter(new window.kakao.maps.LatLng(userLocation.lat, userLocation.lng));
        kakaoMapRef.current.setLevel(3);
      } else {
        setZoomLevel(16);
      }
    }
    onRecenterUser();
  };

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onWheel={handleWheel}
      className={`relative w-full h-full overflow-hidden select-none ${
        hasKakaoSdk || !center ? '' : 'touch-none cursor-grab active:cursor-grabbing'
      } ${mode === 'emergency' ? 'bg-[#E2E8F0]' : 'bg-[#EEF2F0]'}`}
    >
      {/* 위치 조회 대기 또는 실패 상태 — 임의 좌표로 지도를 이동하지 않음 */}
      {!center && (
        <div className="absolute inset-0 z-10 flex items-center justify-center p-6 bg-slate-100/95">
          <div className="w-full max-w-sm rounded-3xl bg-white border border-[#E2E8F0] p-6 text-center shadow-lg space-y-3.5">
            <div className="w-12 h-12 rounded-2xl mx-auto flex items-center justify-center bg-[#E6F4F1] text-[#136F78]">
              {isLocating ? (
                <Loader2 className="w-6 h-6 animate-spin" />
              ) : (
                <MapPinOff className="w-6 h-6 text-amber-600" />
              )}
            </div>
            <div className="space-y-1">
              <p className="text-sm font-bold text-slate-900">
                {isLocating
                  ? '현재 위치를 확인하는 중...'
                  : locationError
                    ? `현재 위치 조회 실패 (코드 ${locationError.code} · ${locationError.label})`
                    : '현재 위치 좌표를 기다리는 중입니다'}
              </p>
              <p className="text-xs text-slate-600 leading-relaxed">
                {isLocating
                  ? '위치 조회가 완료되기 전에는 임의 좌표로 지도를 이동하지 않습니다.'
                  : locationError?.message ||
                    '위치 권한을 허용한 뒤 아래 버튼을 눌러 현재 위치를 다시 조회해 주세요.'}
              </p>
            </div>
            <button
              type="button"
              disabled={isLocating}
              onClick={handleRecenter}
              className="w-full min-h-[44px] rounded-xl bg-[#136F78] hover:bg-[#0F5961] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              {isLocating ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <RefreshCw className="w-4 h-4" />
              )}
              <span>{isLocating ? '위치 조회 중...' : '내 위치 다시 찾기'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Live Kakao Map background layer when SDK is loaded AND coordinate is ready */}
      {center && hasKakaoSdk && <div ref={kakaoContainerRef} className="absolute inset-0 z-0" />}

      {/* Built-in Fallback Map Layer (street grid + CARTO/OSM Web Mercator tiles) */}
      {center && !hasKakaoSdk && (
        <>
          {/* Subtle vector grid backdrop so map stays readable even while tiles load */}
          <svg
            aria-hidden="true"
            className="absolute inset-0 w-full h-full pointer-events-none z-0 opacity-60"
          >
            <defs>
              <pattern id="suhodae-map-grid" width="72" height="72" patternUnits="userSpaceOnUse">
                <path
                  d="M 72 0 L 0 0 0 72"
                  fill="none"
                  stroke={mode === 'emergency' ? '#CBD5E1' : '#D6E0DC'}
                  strokeWidth="1"
                />
                <path
                  d="M 36 0 L 36 72 M 0 36 L 72 36"
                  fill="none"
                  stroke={mode === 'emergency' ? '#E2E8F0' : '#E3ECE8'}
                  strokeWidth="0.6"
                />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="url(#suhodae-map-grid)" />
          </svg>

          <div
            aria-hidden="true"
            className={`absolute inset-0 pointer-events-none z-[1] ${
              mode === 'emergency' ? 'brightness-[0.94] contrast-[1.04]' : ''
            }`}
          >
            {visibleTiles.map((tile) => (
              <img
                key={tile.key}
                src={tile.url}
                alt=""
                draggable={false}
                decoding="async"
                onError={(e) => {
                  const img = e.currentTarget as HTMLImageElement;
                  if (img.dataset.retried !== '1') {
                    img.dataset.retried = '1';
                    img.src = tile.fallbackUrl;
                  } else {
                    img.style.opacity = '0';
                  }
                }}
                style={{
                  position: 'absolute',
                  left: tile.left,
                  top: tile.top,
                  width: tile.size,
                  height: tile.size,
                }}
                className="max-w-none select-none pointer-events-none"
              />
            ))}
          </div>

          {/* Safe Route & Course Vector Overlay */}
          <svg
            aria-hidden="true"
            className="absolute inset-0 w-full h-full pointer-events-none z-[2]"
            viewBox={`0 0 ${viewportSize.width} ${viewportSize.height}`}
          >
            {showFloodZones &&
              floodZones.map((zone) => {
                if (!zone.polygon || zone.polygon.length < 3) return null;
                const isSelected = selectedFloodZoneId === zone.id;
                const isDanger = zone.level === 'danger';
                const pts = zone.polygon
                  .map((p) => {
                    const pt = project(p);
                    return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
                  })
                  .join(' ');
                return (
                  <polygon
                    key={`poly-${zone.id}`}
                    points={pts}
                    fill={isDanger ? 'rgba(239, 68, 68, 0.18)' : 'rgba(245, 158, 11, 0.18)'}
                    stroke={isDanger ? '#DC2626' : '#F59E0B'}
                    strokeWidth={isSelected ? 2.5 : 1.5}
                    strokeDasharray={isDanger ? undefined : '5 3'}
                  />
                );
              })}

            {activeRoute &&
              activeRoute.segments.map((seg) => {
                const d = seg.points
                  .map((p, idx) => {
                    const pt = project(p);
                    return `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
                  })
                  .join(' ');
                const stroke =
                  seg.safety === 'safe'
                    ? '#10B981'
                    : seg.safety === 'caution'
                      ? '#F59E0B'
                      : '#EF4444';
                return (
                  <g key={seg.id}>
                    <path
                      d={d}
                      fill="none"
                      stroke="#FFFFFF"
                      strokeWidth="9"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d={d}
                      fill="none"
                      stroke={stroke}
                      strokeWidth="5.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </g>
                );
              })}

            {showCourse && activeCourse && (() => {
              const guideD = activeCourse.plan.path
                .map((p, idx) => {
                  const pt = project(p);
                  return `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
                })
                .join(' ');
              const solidD =
                courseSlice && courseSlice.completedPoints.length >= 2
                  ? courseSlice.completedPoints
                      .map((p, idx) => {
                        const pt = project(p);
                        return `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`;
                      })
                      .join(' ')
                  : '';

              return (
                <g>
                  <path
                    d={guideD}
                    fill="none"
                    stroke="rgba(255,255,255,0.88)"
                    strokeWidth="8.5"
                    strokeDasharray="9 7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d={guideD}
                    fill="none"
                    stroke={activeCourse.plan.color}
                    strokeOpacity={activeCourse.isRunning ? 0.36 : 0.86}
                    strokeWidth="4.5"
                    strokeDasharray="9 7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {solidD && (
                    <>
                      <path
                        d={solidD}
                        fill="none"
                        stroke="#FFFFFF"
                        strokeWidth="10.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <path
                        d={solidD}
                        fill="none"
                        stroke={activeCourse.plan.color}
                        strokeWidth="6"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </>
                  )}
                </g>
              );
            })()}
          </svg>

          {/* Interactive Flood Zone Clickable Badges */}
          {showFloodZones &&
            floodZones.map((zone) => {
              const pt = project(zone.center);
              const isSelected = selectedFloodZoneId === zone.id;
              const isDanger = zone.level === 'danger';
              const isTestZone = zone.dataSource === 'test-seed' || !zone.dataSource;
              return (
                <button
                  key={zone.id}
                  type="button"
                  onClick={() => onSelectFloodZone(zone)}
                  style={{
                    transform: `translate(${pt.x}px, ${pt.y}px) translate(-50%, -50%)`,
                  }}
                  aria-label={`${zone.name} ${zone.levelLabel}${isTestZone ? ' (테스트 데이터)' : ''}`}
                  className={`absolute top-0 left-0 z-10 flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border shadow-md transition-transform ${
                    isSelected ? 'scale-110 ring-4 ring-red-500/25' : 'hover:scale-105'
                  } ${
                    isDanger
                      ? 'bg-red-600 text-white border-white'
                      : 'bg-amber-500 text-white border-white'
                  }`}
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span className="text-[11px] font-bold whitespace-nowrap">
                    {isDanger
                      ? isTestZone
                        ? '침수 위험 · 테스트'
                        : '침수 위험'
                      : isTestZone
                        ? '주의 구역 · 테스트'
                        : '주의 구역'}
                  </span>
                </button>
              );
            })}

          {/* Drain Markers */}
          {showDrains &&
            visibleDrains.map((drain) => {
              const pt = project({ lat: drain.lat, lng: drain.lng });
              const isSelected = selectedDrainId === drain.id;
              const isReported = drain.dataSource === 'firestore';
              const isTestSeed = drain.dataSource === 'test-seed' || !drain.dataSource;

              const statusStyle =
                drain.status === 'normal'
                  ? { bg: 'bg-emerald-600', icon: CheckCircle2, label: '정상' }
                  : drain.status === 'caution'
                    ? { bg: 'bg-amber-500', icon: Clock, label: '주의' }
                    : drain.status === 'danger'
                      ? { bg: 'bg-red-600', icon: AlertTriangle, label: '위험' }
                      : { bg: 'bg-slate-600', icon: Wrench, label: '점검중' };

              const Icon = statusStyle.icon;
              const labelText = isReported
                ? `제보 · ${statusStyle.label}`
                : isTestSeed
                  ? `테스트 · ${statusStyle.label}`
                  : statusStyle.label;

              return (
                <button
                  key={drain.id}
                  type="button"
                  onClick={() => onSelectDrain(drain)}
                  style={{
                    transform: `translate(${pt.x}px, ${pt.y}px) translate(-50%, -100%)`,
                  }}
                  aria-label={`${drain.name} (${labelText})`}
                  className={`absolute top-0 left-0 group flex flex-col items-center transition-transform ${
                    isSelected
                      ? 'z-20 scale-115'
                      : isReported
                        ? 'z-[13] hover:scale-105'
                        : 'z-10 hover:scale-105'
                  }`}
                >
                  <span
                    style={{ width: isReported ? 30 : 28, height: isReported ? 30 : 28 }}
                    className={`rounded-xl ${statusStyle.bg} text-white border-2 border-white shadow-md flex items-center justify-center ${
                      isSelected
                        ? 'ring-4 ring-[#136F78]/35'
                        : isReported
                          ? 'ring-2 ring-[#136F78]/45'
                          : ''
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </span>
                  <span
                    className={`mt-0.5 px-1.5 rounded border text-[9px] font-bold shadow-xs whitespace-nowrap max-w-[110px] truncate ${
                      isReported
                        ? 'bg-[#E6F4F1] border-[#136F78] text-[#0F5961]'
                        : isTestSeed
                          ? 'bg-amber-50/95 border-amber-300 text-amber-900'
                          : 'bg-white/95 border-slate-200 text-slate-800'
                    }`}
                  >
                    {labelText}
                  </span>
                </button>
              );
            })}

          {/* Cleanup Team Recruitment Markers */}
          {showCleanupEvents &&
            cleanupEvents.map((evt) => {
              const pt = project({ lat: evt.lat, lng: evt.lng });
              const isSelected = selectedCleanupEventId === evt.eventId;
              const count = evt.participantIds.length;
              const isFull = evt.status === 'full' || count >= evt.capacity;

              return (
                <button
                  key={`cleanup-pin-${evt.eventId}`}
                  type="button"
                  onClick={() => onSelectCleanupEvent?.(evt)}
                  style={{
                    transform: `translate(${pt.x}px, ${pt.y}px) translate(-50%, -100%)`,
                  }}
                  aria-label={`청소팀 모집: ${evt.title} (${count}/${evt.capacity}명)`}
                  className={`absolute top-0 left-0 group flex flex-col items-center transition-transform ${
                    isSelected ? 'z-25 scale-115' : 'z-[15] hover:z-20 hover:scale-105'
                  }`}
                >
                  <span
                    style={{ width: 32, height: 32 }}
                    className={`rounded-full ${
                      isFull ? 'bg-teal-700' : 'bg-[#0284C7]'
                    } text-white border-2 border-white shadow-lg flex items-center justify-center ${
                      isSelected ? 'ring-4 ring-[#0284C7]/35' : ''
                    }`}
                  >
                    <Users className="w-4 h-4" />
                  </span>
                  <span
                    className={`mt-0.5 px-1.5 py-0.5 rounded-md border border-white text-[9.5px] font-bold text-white shadow-sm whitespace-nowrap max-w-[110px] truncate ${
                      isFull ? 'bg-teal-700' : 'bg-[#0284C7]'
                    }`}
                  >
                    청소모집 {count}/{evt.capacity}
                  </span>
                </button>
              );
            })}

          {/* Shelter Markers */}
          {showShelters &&
            visibleShelters.map((shelter) => {
              const pt = project({ lat: shelter.lat, lng: shelter.lng });
              const isSelected = selectedShelterId === shelter.id;
              const markerSrc = getShelterMarkerSrc(shelter.category);
              const labelBg = SHELTER_MARKER_COLORS[shelter.category] ?? '#0F5961';
              const markerW = isSelected ? 34 : 26;
              const markerH = isSelected ? 41 : 31;
              return (
                <button
                  key={shelter.id}
                  type="button"
                  onClick={() => onSelectShelter(shelter)}
                  style={{
                    transform: `translate(${pt.x}px, ${pt.y}px) translate(-50%, -100%)`,
                  }}
                  title={shelter.name}
                  aria-label={`${shelter.name} 대피소 (${shelter.category})`}
                  className={`group absolute top-0 left-0 z-10 flex flex-col items-center transition-transform ${
                    isSelected ? 'z-20 scale-110' : 'hover:z-20 hover:scale-110'
                  }`}
                >
                  <img
                    src={markerSrc}
                    alt=""
                    draggable={false}
                    width={markerW}
                    height={markerH}
                    style={{
                      display: 'block',
                      width: markerW,
                      height: markerH,
                      maxWidth: 'none',
                      objectFit: 'contain',
                      filter: 'drop-shadow(0 2px 4px rgba(15,23,42,0.28))',
                    }}
                  />
                  <span
                    style={
                      isSelected
                        ? { backgroundColor: labelBg, borderColor: labelBg, color: '#FFFFFF' }
                        : undefined
                    }
                    className={`mt-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold shadow-xs whitespace-nowrap max-w-[110px] truncate border ${
                      isSelected
                        ? 'block'
                        : 'hidden group-hover:block bg-white/95 text-slate-900 border-slate-200'
                    }`}
                  >
                    {shelter.name}
                  </span>
                </button>
              );
            })}

          {/* Suho Course Checkpoint Markers & Stamped Seals */}
          {showCourse &&
            activeCourse &&
            activeCourse.plan.checkpoints.map((cp) => {
              const pt = project({ lat: cp.drain.lat, lng: cp.drain.lng });
              const isStamped = activeCourse.stampedDrainIds.includes(cp.drain.id);
              const isNext =
                activeCourse.isRunning &&
                !isStamped &&
                activeCourse.nextCheckpointOrder === cp.order;

              const badgeBg = isStamped
                ? 'bg-emerald-600'
                : cp.drain.status === 'danger'
                  ? 'bg-red-600'
                  : 'bg-amber-500';

              return (
                <button
                  key={`course-cp-${cp.drain.id}`}
                  type="button"
                  onClick={() => onSelectCourseCheckpoint?.(cp)}
                  style={{
                    transform: `translate(${pt.x}px, ${pt.y}px) translate(-50%, -100%)`,
                  }}
                  aria-label={`${cp.order}번 경유 빗물받이 ${cp.drain.name}`}
                  className={`absolute top-0 left-0 flex flex-col items-center transition-transform ${
                    isNext ? 'z-20 scale-115' : 'z-15 hover:scale-105'
                  }`}
                >
                  <span
                    style={
                      isNext
                        ? { boxShadow: `0 0 0 5px ${activeCourse.plan.color}38` }
                        : undefined
                    }
                    className={`w-8 h-8 rounded-full ${badgeBg} text-white border-2 border-white shadow-lg flex items-center justify-center text-xs font-extrabold`}
                  >
                    {isStamped ? '✓' : cp.order}
                  </span>
                  <span
                    style={
                      isNext
                        ? {
                            backgroundColor: activeCourse.plan.color,
                            borderColor: activeCourse.plan.color,
                            color: '#FFFFFF',
                          }
                        : undefined
                    }
                    className={`mt-0.5 px-1.5 py-0.5 rounded-md border text-[10px] font-bold shadow-xs whitespace-nowrap ${
                      isStamped
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                        : isNext
                          ? ''
                          : 'bg-white/95 border-slate-200 text-slate-800'
                    }`}
                  >
                    {isStamped
                      ? '정화 완료'
                      : isNext
                        ? '다음 목표'
                        : cp.drain.status === 'danger'
                          ? '위험'
                          : '주의'}
                  </span>
                </button>
              );
            })}

          {/* Active Walker Cursor along GPS Drawing Path */}
          {showCourse &&
            activeCourse?.isRunning &&
            (() => {
              const walkerPos = activeCourse.currentWalkerCoords ?? courseSlice?.currentPoint;
              if (!walkerPos) return null;
              const wPt = project(walkerPos);
              return (
                <div
                  style={{
                    transform: `translate(${wPt.x}px, ${wPt.y}px) translate(-50%, -50%)`,
                  }}
                  aria-label="수호 코스 진행 위치"
                  className="absolute top-0 left-0 z-25 pointer-events-none"
                >
                  <span
                    style={{ backgroundColor: `${activeCourse.plan.color}30` }}
                    className="w-9 h-9 rounded-full flex items-center justify-center animate-pulse"
                  >
                    <span
                      style={{ backgroundColor: activeCourse.plan.color }}
                      className="w-4 h-4 rounded-full border-2 border-white shadow-md block"
                    />
                  </span>
                </div>
              );
            })()}

          {/* Current User Location Marker with Accuracy Ring */}
          {!hideUserMarker &&
            userLocation &&
            (locationSource === 'gps' || locationSource === 'manual') &&
            (() => {
              const userPt = project(userLocation);
              const metersPerPx =
                (156543.03392 * Math.cos((userLocation.lat * Math.PI) / 180)) /
                Math.pow(2, zoomLevel);
              const rawRingPx =
                locationSource === 'manual'
                  ? 34
                  : locationAccuracy && locationAccuracy > 0 && metersPerPx > 0
                    ? (locationAccuracy * 2) / metersPerPx
                    : 38;
              const ringSizePx = Math.round(Math.max(28, Math.min(128, rawRingPx)));
              return (
                <div
                  style={{
                    transform: `translate(${userPt.x}px, ${userPt.y}px) translate(-50%, -50%)`,
                  }}
                  aria-label="내 현재 위치"
                  className="absolute top-0 left-0 z-15 pointer-events-none flex flex-col items-center"
                >
                  <div
                    style={{ width: ringSizePx, height: ringSizePx }}
                    className="rounded-full bg-[#136F78]/16 border border-[#136F78]/40 flex items-center justify-center transition-all duration-300"
                  >
                    <span className="block w-4 h-4 rounded-full bg-[#136F78] border-2 border-white shadow-md" />
                  </div>
                  <span className="mt-1 px-2 py-0.5 rounded-md bg-slate-900/85 text-white text-[10px] font-semibold whitespace-nowrap shadow-xs">
                    {userDongLabel && userDongLabel !== '위치 확인 중...'
                      ? `현위치 · ${userDongLabel}`
                      : '내 위치'}
                  </span>
                </div>
              );
            })()}

          {/* OSM/Carto 지도 출처 표기 */}
          <div className="pointer-events-none absolute right-3 bottom-1.5 z-10 text-[9px] text-slate-600/75 bg-white/70 px-1.5 py-0.5 rounded">
            © OpenStreetMap · CARTO
          </div>
        </>
      )}

      {/* 좌측 하단 플로팅 범례 카드 */}
      {activeTab !== 'course' && (
        <div className="absolute left-3 bottom-22 md:bottom-6 z-20 rounded-2xl bg-white/95 backdrop-blur-md border border-[#E2E8F0] px-3 py-2.5 shadow-md">
          <p className="text-[11px] font-bold text-slate-900 mb-1.5">
            {activeTab === 'shelter'
              ? '대피소 구분'
              : mode === 'normal'
                ? '빗물받이 상태'
                : '침수 위험도'}
          </p>
          {activeTab === 'shelter' ? (
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-slate-700">
              {(Object.keys(SHELTER_MARKER_ASSETS) as ShelterFacilityCategory[]).map((cat) => (
                <span key={cat} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                  <img
                    src={SHELTER_MARKER_ASSETS[cat]}
                    alt=""
                    className="w-3.5 h-4 object-contain shrink-0"
                  />
                  {cat}
                </span>
              ))}
            </div>
          ) : mode === 'normal' ? (
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-slate-700">
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-600" />
                정상
              </span>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                주의
              </span>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-2.5 h-2.5 rounded-full bg-red-600" />
                위험
              </span>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-2.5 h-2.5 rounded-full bg-slate-600" />
                점검중
              </span>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#E6F4F1] border border-[#136F78]" />
                시민제보
              </span>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-2.5 h-2.5 rounded-full bg-[#0284C7]" />
                청소모집
              </span>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-slate-700">
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-600" />
                안전
              </span>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                주의
              </span>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-2.5 h-2.5 rounded-full bg-red-600" />
                위험
              </span>
              <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                <span className="w-2.5 h-2.5 rounded-xs bg-red-500/40 border border-red-600" />
                침수 제보
              </span>
            </div>
          )}
        </div>
      )}

      {/* 우측 지도 줌 & 내 위치 컨트롤 */}
      <div
        className={`absolute right-3 z-20 flex flex-col gap-2 ${
          activeTab === 'course'
            ? 'bottom-[264px] sm:bottom-[276px] md:bottom-6'
            : 'bottom-22 md:bottom-6'
        }`}
      >
        <button
          type="button"
          disabled={isLocating}
          onClick={handleRecenter}
          aria-label="내 실시간 위치로 이동"
          className="w-11 h-11 rounded-2xl bg-white/95 backdrop-blur-md border border-[#E2E8F0] shadow-md flex items-center justify-center text-[#136F78] hover:bg-white transition-colors disabled:opacity-70"
        >
          {isLocating ? (
            <Loader2 className="w-5 h-5 animate-spin" />
          ) : (
            <Crosshair className="w-5 h-5" />
          )}
        </button>

        <div className="rounded-2xl bg-white/95 backdrop-blur-md border border-[#E2E8F0] shadow-md overflow-hidden flex flex-col divide-y divide-[#E2E8F0]">
          <button
            type="button"
            onClick={handleZoomIn}
            aria-label="지도 확대"
            className="w-11 h-11 flex items-center justify-center text-slate-700 hover:bg-slate-50"
          >
            <Plus className="w-4.5 h-4.5" />
          </button>
          <button
            type="button"
            onClick={handleZoomOut}
            aria-label="지도 축소"
            className="w-11 h-11 flex items-center justify-center text-slate-700 hover:bg-slate-50"
          >
            <Minus className="w-4.5 h-4.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
