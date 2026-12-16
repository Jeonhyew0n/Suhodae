import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  CloudRain,
  Loader2,
  MapPin,
  Navigation,
  Send,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppState } from '../context/AppStateContext';
import { SEONGDONG_CENTER } from '../data/seongdongDrains';
import { getHaversineDistanceMeters } from '../utils/geo';

interface ClientAction {
  type:
    | 'navigate_to_shelter'
    | 'find_nearby_drains'
    | 'open_drain_report'
    | 'check_flood_risk'
    | 'navigate_app_screen';
  badge?: string;
  shelterId?: string;
  shelterName?: string;
  distanceMeters?: number;
  startNavigation?: boolean;
  statusFilter?: string;
  matchingCount?: number;
  openList?: boolean;
  reportMode?: 'report' | 'cleanup_cert';
  showRiskLayerOnMap?: boolean;
  isElevated?: boolean;
  riskLevelLabel?: string;
  weatherLabel?: string;
  precipitationMm?: number;
  closestZoneName?: string | null;
  closestZoneDistance?: number | null;
  needsCleaningCount?: number;
  targetScreen?: string;
  screenLabel?: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  clientAction?: ClientAction | null;
  actionTargetPath?: string;
  isError?: boolean;
}

const FIRST_DELAY_MS = 3000;
const INTERVAL_MS = 20000;
const BUBBLE_MS = 5000;

const QUICK_ACTION_CHIPS = [
  {
    label: '가까운 대피소 길안내',
    prompt: '가장 가까운 대피소로 길안내 해줘',
    icon: Navigation,
  },
  {
    label: '주변 막힌 빗물받이 찾기',
    prompt: '근처에 막힌 빗물받이 찾아줘',
    icon: MapPin,
  },
  {
    label: '현재 위치 위험도 확인',
    prompt: '현재 동네 침수 위험도 알려줘',
    icon: AlertTriangle,
  },
  {
    label: '빗물받이 신고하기',
    prompt: '여기 빗물받이 막혔다고 신고할래',
    icon: Camera,
  },
  {
    label: '내 활동 내역 보기',
    prompt: '내 활동 내역 보여줘',
    icon: User,
  },
] as const;

function resolveActionTargetPath(action: ClientAction): string | null {
  switch (action.type) {
    case 'navigate_to_shelter': {
      const params = new URLSearchParams({
        mode: 'emergency',
        tab: 'shelter',
        action: 'navigate_shelter',
      });
      if (action.shelterId) params.set('shelterId', action.shelterId);
      return `/map?${params.toString()}`;
    }
    case 'find_nearby_drains': {
      const params = new URLSearchParams({
        mode: 'normal',
        tab: 'drain',
        action: 'filter_drains',
        status: action.statusFilter || 'needs_cleaning',
      });
      if (action.openList) params.set('openList', '1');
      return `/map?${params.toString()}`;
    }
    case 'open_drain_report':
      return action.reportMode === 'cleanup_cert'
        ? '/report?action=cert'
        : '/report?action=camera';
    case 'check_flood_risk': {
      return '/map?mode=emergency&tab=flood&action=show_flood_risk';
    }
    case 'navigate_app_screen': {
      switch (action.targetScreen) {
        case 'home':
          return '/home';
        case 'map_normal':
          return '/map?mode=normal&tab=drain';
        case 'map_emergency':
          return '/map?mode=emergency&tab=flood';
        case 'map_course':
          return '/map?mode=normal&tab=course';
        case 'report':
          return '/report';
        case 'community':
          return '/community';
        case 'profile_activities':
          return '/profile?tab=activities';
        case 'profile_ledger':
          return '/profile?tab=ledger';
        case 'profile_gifticons':
          return '/profile?tab=gifticons';
        case 'notifications':
          return '/notifications';
        default:
          return '/profile?tab=activities';
      }
    }
    default:
      return null;
  }
}

export function HomeChatbot() {
  const navigate = useNavigate();
  const {
    selectedDistrict,
    currentDong,
    currentAddress,
    userLocation,
    weatherStatus,
    districtStats,
    pointBalanceDoc,
    drains,
    shelters,
    floodZones,
    showToast,
  } = useAppState();

  const btnRef = useRef<HTMLButtonElement | null>(null);
  const bubbleTimerRef = useRef<number | null>(null);
  const actionNavTimerRef = useRef<number | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [isBubbleVisible, setIsBubbleVisible] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const isOpenRef = useRef(false);
  isOpenRef.current = isOpen;

  const conditionText =
    weatherStatus.conditionText ||
    selectedDistrict.weatherLabel.split('·')[0]?.trim() ||
    '맑음';

  const [messages, setMessages] = useState<ChatMessage[]>(() => [
    {
      id: 'welcome',
      role: 'assistant',
      text: `안녕하세요! 수호대 스마트 에이전트 수호봇이에요.\n현재 ${selectedDistrict.shortName} 날씨는 '${conditionText}' 상태예요. 대피소 길안내, 막힌 빗물받이 탐색, 제보·화면 이동까지 말씀하시면 바로 실행해 드릴게요!`,
    },
  ]);
  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);

  const anchorCoords = useMemo(
    () => userLocation ?? selectedDistrict.center ?? SEONGDONG_CENTER,
    [userLocation, selectedDistrict.center],
  );

  const agentContextPayload = useMemo(() => {
    const nearestShelterObj =
      shelters.length > 0
        ? [...shelters]
            .map((s) => ({
              s,
              dist: Math.round(
                getHaversineDistanceMeters(anchorCoords, { lat: s.lat, lng: s.lng }),
              ),
            }))
            .sort((a, b) => a.dist - b.dist)[0]
        : null;

    const nearbyDrains = drains.filter(
      (d) => getHaversineDistanceMeters(anchorCoords, { lat: d.lat, lng: d.lng }) <= 3000,
    );
    const drainScope = nearbyDrains.length > 0 ? nearbyDrains : drains;
    const dangerCount = drainScope.filter((d) => d.status === 'danger').length;
    const cautionCount = drainScope.filter((d) => d.status === 'caution').length;
    const normalCount = drainScope.filter((d) => d.status === 'normal').length;
    const inspectingCount = drainScope.filter((d) => d.status === 'inspecting').length;

    const closestProblem = drainScope
      .filter((d) => d.status === 'danger' || d.status === 'caution')
      .map((d) => ({
        d,
        dist: Math.round(
          getHaversineDistanceMeters(anchorCoords, { lat: d.lat, lng: d.lng }),
        ),
      }))
      .sort((a, b) => a.dist - b.dist)[0];

    const sortedZones = [...floodZones]
      .map((z) => ({
        id: z.id,
        name: z.name,
        level: z.level,
        levelLabel: z.levelLabel,
        expectedDepth: z.expectedDepth,
        distanceMeters: Math.round(getHaversineDistanceMeters(anchorCoords, z.center)),
        summary: z.summary,
      }))
      .sort((a, b) => a.distanceMeters - b.distanceMeters)
      .slice(0, 3);

    return {
      district: selectedDistrict.name,
      dong: currentDong,
      address: currentAddress,
      weatherLabel: selectedDistrict.weatherLabel,
      precipitationMm: selectedDistrict.precipitationMm,
      dailyPrecipitationMm: weatherStatus.dailyPrecipitationMm ?? null,
      todayReports: districtStats.todayReports,
      cleaningInProgress: districtStats.cleaningInProgress,
      resolvedCount: districtStats.resolvedCount,
      pointsBalance: pointBalanceDoc.balance,
      isEmergencyRecommended: selectedDistrict.precipitationMm >= 15,
      nearestShelter: nearestShelterObj
        ? {
            id: nearestShelterObj.s.id,
            name: nearestShelterObj.s.name,
            category: nearestShelterObj.s.category,
            address: nearestShelterObj.s.address,
            distanceMeters: nearestShelterObj.dist,
            capacityStatus: nearestShelterObj.s.capacityStatus,
            lat: nearestShelterObj.s.lat,
            lng: nearestShelterObj.s.lng,
          }
        : null,
      nearbyDrainSummary: {
        totalCount: drainScope.length,
        dangerCount,
        cautionCount,
        normalCount,
        inspectingCount,
        needsCleaningCount: dangerCount + cautionCount,
        closestProblemDrain: closestProblem
          ? {
              id: closestProblem.d.id,
              name: closestProblem.d.name,
              status: closestProblem.d.status,
              address: closestProblem.d.address,
              distanceMeters: closestProblem.dist,
            }
          : null,
      },
      nearbyFloodZones: sortedZones,
    };
  }, [
    anchorCoords,
    shelters,
    drains,
    floodZones,
    selectedDistrict.name,
    selectedDistrict.weatherLabel,
    selectedDistrict.precipitationMm,
    currentDong,
    currentAddress,
    weatherStatus.dailyPrecipitationMm,
    districtStats.todayReports,
    districtStats.cleaningInProgress,
    districtStats.resolvedCount,
    pointBalanceDoc.balance,
  ]);

  const hideBubble = useCallback(() => {
    setIsBubbleVisible(false);
    if (bubbleTimerRef.current !== null) {
      window.clearTimeout(bubbleTimerRef.current);
      bubbleTimerRef.current = null;
    }
  }, []);

  const showBubble = useCallback(() => {
    if (isOpenRef.current) return;
    setIsBubbleVisible(true);
    if (bubbleTimerRef.current !== null) {
      window.clearTimeout(bubbleTimerRef.current);
    }
    bubbleTimerRef.current = window.setTimeout(() => {
      setIsBubbleVisible(false);
      bubbleTimerRef.current = null;
    }, BUBBLE_MS);
  }, []);

  const boing = useCallback(() => {
    if (isOpenRef.current) return;
    const btn = btnRef.current;
    if (btn) {
      btn.classList.remove('boing');
      void btn.offsetWidth;
      btn.classList.add('boing');
    }
    showBubble();
  }, [showBubble]);

  useEffect(() => {
    const firstTimer = window.setTimeout(() => {
      if (!document.hidden && !isOpenRef.current) {
        boing();
      }
    }, FIRST_DELAY_MS);

    const intervalTimer = window.setInterval(() => {
      if (!document.hidden && !isOpenRef.current) {
        boing();
      }
    }, INTERVAL_MS);

    return () => {
      window.clearTimeout(firstTimer);
      window.clearInterval(intervalTimer);
      if (bubbleTimerRef.current !== null) {
        window.clearTimeout(bubbleTimerRef.current);
      }
      if (actionNavTimerRef.current !== null) {
        window.clearTimeout(actionNavTimerRef.current);
      }
    };
  }, [boing]);

  useEffect(() => {
    if (!isOpen) return;
    const focusTimer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 180);
    return () => window.clearTimeout(focusTimer);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isSending, isOpen]);

  const handleOpenChat = () => {
    hideBubble();
    setIsOpen(true);
  };

  const executeAgentAction = useCallback(
    (action: ClientAction, replyText: string) => {
      const targetPath = resolveActionTargetPath(action);
      if (!targetPath) return;

      const shouldAutoNavigate =
        action.type === 'navigate_to_shelter' ||
        action.type === 'find_nearby_drains' ||
        action.type === 'open_drain_report' ||
        action.type === 'navigate_app_screen' ||
        (action.type === 'check_flood_risk' && Boolean(action.showRiskLayerOnMap));

      if (!shouldAutoNavigate) return;

      if (actionNavTimerRef.current !== null) {
        window.clearTimeout(actionNavTimerRef.current);
      }

      const delayMs = action.type === 'check_flood_risk' ? 900 : 520;
      actionNavTimerRef.current = window.setTimeout(() => {
        actionNavTimerRef.current = null;
        if (targetPath === '/home') {
          setIsOpen(false);
          showToast(replyText, 'info');
          return;
        }
        setIsOpen(false);
        showToast(replyText, action.type === 'navigate_to_shelter' ? 'success' : 'info');
        navigate(targetPath);
      }, delayMs);
    },
    [navigate, showToast],
  );

  const sendMessage = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || isSending) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text,
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInputText('');
    setIsSending(true);

    try {
      const apiMessages = nextHistory
        .filter((m) => !m.isError)
        .slice(-10)
        .map((m) => ({ role: m.role, text: m.text }));

      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: apiMessages,
          context: agentContextPayload,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        reply?: string;
        clientAction?: ClientAction | null;
        error?: string;
      };

      if (!res.ok || !data.reply) {
        throw new Error(data.error || '답변을 불러오지 못했습니다.');
      }

      const action = data.clientAction ?? null;
      const targetPath = action ? resolveActionTargetPath(action) ?? undefined : undefined;

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: data.reply!,
          clientAction: action,
          actionTargetPath: targetPath,
        },
      ]);

      if (action) {
        executeAgentAction(action, data.reply);
      }
    } catch (err: unknown) {
      const errMsg =
        err instanceof Error && err.message
          ? err.message
          : '잠시 연결이 원활하지 않아요. 다시 한 번 질문해 주세요.';
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          text: errMsg,
          isError: true,
        },
      ]);
    } finally {
      setIsSending(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage(inputText);
  };

  return (
    <>
      {/* 말풍선 */}
      {!isOpen && (
        <button
          type="button"
          onClick={handleOpenChat}
          aria-hidden={!isBubbleVisible}
          tabIndex={isBubbleVisible ? 0 : -1}
          className={`chatbot-bubble fixed right-3 sm:right-5 bottom-[200px] sm:bottom-[216px] md:bottom-[162px] z-40 max-w-[210px] px-3.5 py-2.5 border-0 rounded-[14px] bg-white text-[#1f3a5f] text-[14px] font-semibold shadow-[0_6px_16px_rgba(30,80,140,0.2)] cursor-pointer ${
            isBubbleVisible ? 'show' : ''
          }`}
        >
          도움이 필요하신가요?
        </button>
      )}

      {/* 우측 하단 수호봇 마스코트 버튼 */}
      {!isOpen && (
        <button
          ref={btnRef}
          type="button"
          onClick={handleOpenChat}
          onMouseEnter={boing}
          onAnimationEnd={() => btnRef.current?.classList.remove('boing')}
          aria-label="수호봇 챗봇 열기"
          className="chatbot-btn fixed right-3 sm:right-5 bottom-[74px] md:bottom-5 z-40 w-[120px] h-[120px] sm:w-[136px] sm:h-[136px] p-0 border-0 bg-transparent cursor-pointer focus:outline-none"
        >
          <img
            src="/assets/aistudio/image_90e6a4a3.png"
            alt="수호봇 마스코트"
            className="w-full h-full object-contain pointer-events-none drop-shadow-[0_6px_8px_rgba(30,80,140,0.25)]"
          />
        </button>
      )}

      {/* 스마트 AI 에이전트 대화 패널 */}
      <AnimatePresence>
        {isOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="suhobot-dialog-title"
            className="fixed inset-0 z-50 flex items-end sm:items-end justify-center sm:justify-end bg-slate-950/35 backdrop-blur-[2px] p-0 sm:p-5"
            onClick={() => setIsOpen(false)}
          >
            <motion.div
              initial={{ opacity: 0, y: 24, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 24, scale: 0.97 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-[440px] h-[84dvh] sm:h-[620px] max-h-[680px] bg-white rounded-t-3xl sm:rounded-3xl border border-[#E2E8F0] shadow-2xl flex flex-col overflow-hidden"
            >
              {/* 상단 헤더 */}
              <div className="px-4 py-3.5 bg-gradient-to-r from-[#136F78] to-[#0F5961] text-white flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-12 h-12 rounded-2xl bg-white/95 p-1 flex items-center justify-center shrink-0 shadow-xs">
                    <img
                      src="/assets/aistudio/image_90e6a4a3.png"
                      alt="수호봇"
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h3
                        id="suhobot-dialog-title"
                        className="text-sm font-bold tracking-tight truncate"
                      >
                        수호봇 AI 에이전트
                      </h3>
                      <Sparkles className="w-3.5 h-3.5 text-sky-200 shrink-0" />
                    </div>
                    <p className="text-[11px] text-teal-100 truncate">
                      {selectedDistrict.shortName}
                      {currentDong &&
                      currentDong !== '위치 확인 중...' &&
                      currentDong !== selectedDistrict.shortName
                        ? ` · ${currentDong}`
                        : ''}{' '}
                      실시간 연동 · 명령 즉시 실행
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  aria-label="챗봇 닫기"
                  className="min-w-[36px] min-h-[36px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* 대화 내역 */}
              <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3 bg-[#F8FAFC]">
                {messages.map((msg) => {
                  const isUser = msg.role === 'user';
                  const action = !isUser ? msg.clientAction : null;

                  return (
                    <div
                      key={msg.id}
                      className={`flex items-end gap-2 ${
                        isUser ? 'justify-end' : 'justify-start'
                      }`}
                    >
                      {!isUser && (
                        <div className="w-9 h-9 rounded-full bg-white border border-[#E2E8F0] p-0.5 flex items-center justify-center shrink-0 shadow-2xs">
                          <img
                            src="/assets/aistudio/image_90e6a4a3.png"
                            alt=""
                            className="w-full h-full object-contain"
                          />
                        </div>
                      )}

                      <div
                        className={`max-w-[82%] flex flex-col gap-1.5 ${
                          isUser ? 'items-end' : 'items-start'
                        }`}
                      >
                        <div
                          className={`px-3.5 py-2.5 rounded-2xl text-xs sm:text-[13px] leading-relaxed whitespace-pre-wrap ${
                            isUser
                              ? 'bg-[#136F78] text-white rounded-br-md'
                              : msg.isError
                                ? 'bg-red-50 text-red-700 border border-red-200 rounded-bl-md'
                                : 'bg-white text-slate-800 border border-[#E2E8F0] rounded-bl-md shadow-2xs'
                          }`}
                        >
                          {msg.text}
                        </div>

                        {/* 침수 위험도 브리핑 요약 카드 */}
                        {action?.type === 'check_flood_risk' && (
                          <div className="w-full rounded-2xl bg-white border border-[#E2E8F0] p-3 space-y-2 shadow-2xs text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1 font-bold text-slate-800">
                                <CloudRain className="w-3.5 h-3.5 text-[#136F78]" />
                                실시간 위험 브리핑
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                  action.isElevated
                                    ? 'bg-red-100 text-red-700'
                                    : 'bg-emerald-50 text-emerald-700'
                                }`}
                              >
                                {action.riskLevelLabel || '보통 · 안전'}
                              </span>
                            </div>
                            <div className="grid grid-cols-2 gap-1.5 text-[11px] text-slate-600">
                              <div className="rounded-lg bg-[#F8FAFC] px-2 py-1.5">
                                <span className="block text-[10px] text-slate-400">강수량</span>
                                <span className="font-bold text-slate-900 tabular-nums">
                                  {(action.precipitationMm ?? 0).toFixed(1)}mm/h
                                </span>
                              </div>
                              <div className="rounded-lg bg-[#F8FAFC] px-2 py-1.5">
                                <span className="block text-[10px] text-slate-400">정비 필요 배수구</span>
                                <span className="font-bold text-slate-900 tabular-nums">
                                  {action.needsCleaningCount ?? 0}곳
                                </span>
                              </div>
                            </div>
                            {action.closestZoneName && (
                              <p className="text-[11px] text-slate-600">
                                인접 구역: <strong className="text-slate-900">{action.closestZoneName}</strong>{' '}
                                ({action.closestZoneDistance ?? 0}m)
                              </p>
                            )}
                          </div>
                        )}

                        {/* 실행 결과 및 바로가기 버튼 */}
                        {action && msg.actionTargetPath && (
                          <button
                            type="button"
                            onClick={() => {
                              setIsOpen(false);
                              navigate(msg.actionTargetPath!);
                            }}
                            className="px-3 py-1.5 rounded-xl bg-[#E6F4F1] hover:bg-[#D5ECE7] text-[#0F5961] text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#136F78]" />
                            <span>
                              {action.type === 'check_flood_risk' && !action.showRiskLayerOnMap
                                ? '지도에서 침수 위험 레이어 켜기'
                                : action.badge || '실행 화면 열기'}
                            </span>
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}

                {isSending && (
                  <div className="flex items-end gap-2 justify-start">
                    <div className="w-9 h-9 rounded-full bg-white border border-[#E2E8F0] p-0.5 flex items-center justify-center shrink-0 shadow-2xs">
                      <img
                        src="/assets/aistudio/image_90e6a4a3.png"
                        alt=""
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <div className="px-3.5 py-2.5 rounded-2xl rounded-bl-md bg-white border border-[#E2E8F0] text-xs text-slate-500 flex items-center gap-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#136F78]" />
                      <span>수호봇이 요청을 파악해 실행하고 있어요...</span>
                    </div>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>

              {/* 하단 원터치 추천 명령어 칩 (Quick Actions) */}
              <div className="px-3 pt-2 pb-1.5 bg-white border-t border-slate-100 shrink-0">
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                  {QUICK_ACTION_CHIPS.map((chip) => {
                    const Icon = chip.icon;
                    return (
                      <button
                        key={chip.label}
                        type="button"
                        disabled={isSending}
                        onClick={() => void sendMessage(chip.prompt)}
                        className="px-2.5 py-1.5 rounded-xl bg-[#F0F9F8] hover:bg-[#E1F3EF] border border-[#CBE4DE] text-[11px] font-bold text-[#0F5961] inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors disabled:opacity-50"
                      >
                        <Icon className="w-3 h-3 text-[#136F78] shrink-0" />
                        <span>{chip.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 입력 폼 */}
              <form
                onSubmit={handleSubmit}
                className="p-3 pt-1.5 pb-safe bg-white flex items-center gap-2 shrink-0"
              >
                <input
                  ref={inputRef}
                  type="text"
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder="예: 가장 가까운 대피소로 길안내 해줘"
                  disabled={isSending}
                  className="flex-1 min-h-[42px] px-3.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] focus:border-[#136F78] focus:bg-white text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none transition-colors"
                />
                <button
                  type="submit"
                  disabled={isSending || !inputText.trim()}
                  aria-label="질문 보내기"
                  className="min-w-[42px] min-h-[42px] rounded-xl bg-[#136F78] hover:bg-[#0F5961] disabled:bg-slate-200 disabled:text-slate-400 text-white flex items-center justify-center transition-colors shrink-0"
                >
                  {isSending ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
