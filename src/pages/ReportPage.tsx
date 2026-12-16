import {
  AlertCircle,
  AlertTriangle,
  Award,
  Camera,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Droplets,
  FileText,
  HelpCircle,
  ImagePlus,
  Loader2,
  LocateFixed,
  MapPin,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Users,
  Waves,
  Wind,
  Wrench,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AddressSearchField } from '../components/AddressSearchField';
import { CleanupCertModal } from '../components/CleanupCertModal';
import { KakaoPostcodeModal, KakaoPostcodeSelection } from '../components/KakaoPostcodeModal';
import { useAppState } from '../context/AppStateContext';
import { DRAIN_IMAGES, SEOUL_DISTRICTS } from '../data/seoulSeedData';
import { DrainStatus, GeminiAnalysisResult } from '../types/suhodae';
import {
  shrinkDataUrlToMaxChars,
  uploadImageOrCompactDataUrl,
  validateAndCompressImage,
} from '../utils/imageUpload';

type ReportCategory = 'drain' | 'flood';
type ReportStep = 1 | 2 | 3 | 4;

const DRAIN_REPORT_TYPES = [
  { id: '빗물받이 막힘', label: '빗물받이 막힘' },
  { id: '이물질 적재', label: '이물질 적재' },
  { id: '파손/손상', label: '파손/손상' },
  { id: '기타', label: '기타' },
];

const FLOOD_REPORT_TYPES = [
  { id: '침수 제보 · 도로 침수', label: '도로 침수' },
  { id: '침수 제보 · 지하차도', label: '보도·지하차도 침수' },
  { id: '침수 제보 · 하수 역류', label: '하수 역류' },
  { id: '침수 제보 · 주택·상가', label: '주택·상가 침수' },
];

const FLOOD_DEPTH_OPTIONS = [
  { id: '발목 이하 (~15cm)', label: '발목 이하 (~15cm)', danger: false },
  { id: '무릎 높이 (~40cm)', label: '무릎 높이 (~40cm)', danger: true },
  { id: '허리 이상 (60cm+)', label: '허리 이상 (60cm+)', danger: true },
  { id: '차량·보행 통제', label: '차량·보행 통제', danger: true },
];

const DRAIN_SITUATION_OPTIONS = [
  { id: '물 고임', label: '물 고임', icon: Droplets },
  { id: '역류', label: '역류', icon: AlertTriangle },
  { id: '냄새', label: '냄새', icon: Wind },
  { id: '통행 불편', label: '통행 불편', icon: AlertCircle },
  { id: '없음', label: '없음', icon: Check },
  { id: '기타', label: '기타', icon: HelpCircle },
];

const FLOOD_SITUATION_OPTIONS = [
  { id: '차량 통제 필요', label: '차량 통제 필요', icon: AlertTriangle },
  { id: '보행 불가', label: '보행 불가', icon: AlertCircle },
  { id: '맨홀·역류 위험', label: '맨홀·역류 위험', icon: Waves },
  { id: '감전·시설 주의', label: '감전·시설 주의', icon: AlertTriangle },
  { id: '지하 공간 유입', label: '지하 공간 유입', icon: Droplets },
  { id: '기타', label: '기타', icon: HelpCircle },
];

export function ReportPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    authUser,
    userProfile,
    selectedDistrict,
    userLocation,
    locationSource,
    locationError,
    currentDong,
    currentAddress,
    isLocating,
    refreshLiveLocation,
    drains,
    submitDrainReport,
    editDrainReport,
    createCleanupEvent,
    showToast,
  } = useAppState();

  const editReportId = searchParams.get('editReportId');
  const rawReturnTo = searchParams.get('returnTo');
  const editReturnPath =
    rawReturnTo && rawReturnTo.startsWith('/') && !rawReturnTo.startsWith('//')
      ? rawReturnTo
      : '/profile';
  const editingDrain = editReportId
    ? drains.find((d) => d.id === editReportId) ?? null
    : null;
  const hydratedEditIdRef = useRef<string | null>(null);

  const [reportCategory, setReportCategory] = useState<ReportCategory>(() =>
    searchParams.get('category') === 'flood' ? 'flood' : 'drain',
  );
  const [step, setStep] = useState<ReportStep>(1);
  const [infoSubStep, setInfoSubStep] = useState<1 | 2>(1);

  // Step 1: Photo
  const [photoDataUrl, setPhotoDataUrl] = useState<string>('');
  const [photoMime, setPhotoMime] = useState<string>('image/jpeg');
  const [showPhotoGuide, setShowPhotoGuide] = useState(false);

  // Step 2: AI Analysis
  const [analyzing, setAnalyzing] = useState(false);
  const [aiError, setAiError] = useState('');
  const [aiResult, setAiResult] = useState<GeminiAnalysisResult | null>(null);

  // Recruitment sub-modal
  const [showRecruitForm, setShowRecruitForm] = useState(false);
  const [recruitTitle, setRecruitTitle] = useState('');
  const [recruitDate, setRecruitDate] = useState('2026-11-29');
  const [recruitTime, setRecruitTime] = useState('15:00');
  const [recruitCapacity, setRecruitCapacity] = useState(5);
  const [recruitDesc, setRecruitDesc] = useState('');

  // Direct cleanup cert modal
  const [showCertModal, setShowCertModal] = useState(false);

  useEffect(() => {
    const categoryParam = searchParams.get('category');
    if (categoryParam === 'flood' || categoryParam === 'drain') {
      setReportCategory(categoryParam);
      if (categoryParam === 'flood') {
        setReportType('침수 제보 · 도로 침수');
        setSituations([]);
      } else {
        setReportType('빗물받이 막힘');
        setSituations(['물 고임']);
      }
      const next = new URLSearchParams(searchParams);
      next.delete('category');
      setSearchParams(next, { replace: true });
      return;
    }

    const action = searchParams.get('action');
    if (action === 'cert') {
      setShowCertModal(true);
      const next = new URLSearchParams(searchParams);
      next.delete('action');
      setSearchParams(next, { replace: true });
    } else if (action === 'camera') {
      setStep(1);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      const next = new URLSearchParams(searchParams);
      next.delete('action');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  // Step 3: Location, Type & Details
  const [hasEditedLocation, setHasEditedLocation] = useState(false);
  const [address, setAddress] = useState(() =>
    currentAddress && currentAddress !== '현재 위치 확인 중...'
      ? currentAddress
      : `${selectedDistrict.name}${currentDong !== '위치 확인 중...' ? ` ${currentDong}` : ''}`,
  );
  const [districtName, setDistrictName] = useState(selectedDistrict.name);
  const [lat, setLat] = useState<number | null>(userLocation?.lat ?? selectedDistrict.center?.lat ?? null);
  const [lng, setLng] = useState<number | null>(userLocation?.lng ?? selectedDistrict.center?.lng ?? null);
  const [showLocationEditor, setShowLocationEditor] = useState(false);
  const [showPostcodeModal, setShowPostcodeModal] = useState(false);
  const [placeQuery, setPlaceQuery] = useState('');
  const [placeResults, setPlaceResults] = useState<
    Array<{ placeName: string; addressName: string; lat: number; lng: number }>
  >([]);

  useEffect(() => {
    if (hasEditedLocation) return;
    setLat(userLocation?.lat ?? selectedDistrict.center?.lat ?? null);
    setLng(userLocation?.lng ?? selectedDistrict.center?.lng ?? null);
    setDistrictName(selectedDistrict.name);
    if (currentAddress && currentAddress !== '현재 위치 확인 중...') {
      setAddress(currentAddress);
    }
  }, [hasEditedLocation, userLocation?.lat, userLocation?.lng, selectedDistrict.center?.lat, selectedDistrict.center?.lng, currentAddress, selectedDistrict.name]);

  const [reportType, setReportType] = useState(() =>
    searchParams.get('category') === 'flood' ? '침수 제보 · 도로 침수' : '빗물받이 막힘',
  );
  const [floodDepth, setFloodDepth] = useState('발목 이하 (~15cm)');
  const [description, setDescription] = useState('');
  const [situations, setSituations] = useState<string[]>(() =>
    searchParams.get('category') === 'flood' ? [] : ['물 고임'],
  );
  const [extraImages, setExtraImages] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // Step 4: Receipt
  const [receipt, setReceipt] = useState<{
    reportId: string;
    manageNo: string;
    pointsAwarded: number;
    submittedAt: string;
    lat: number;
    lng: number;
    category: ReportCategory;
    isEdit?: boolean;
  } | null>(null);

  // Hydrate full original report when returning to /report?editReportId=...
  useEffect(() => {
    if (!editReportId) {
      if (hydratedEditIdRef.current) {
        hydratedEditIdRef.current = null;
        setStep(1);
        setInfoSubStep(1);
        setReceipt(null);
        setPhotoDataUrl('');
        setExtraImages([]);
        setDescription('');
        setAiResult(null);
        setAiError('');
        setHasEditedLocation(false);
      }
      return;
    }
    if (!editingDrain) return;
    if (hydratedEditIdRef.current === editingDrain.id) return;
    if (authUser?.uid && editingDrain.userId && editingDrain.userId !== authUser.uid) {
      showToast('본인이 작성한 제보만 수정할 수 있습니다.', 'warning');
      navigate('/profile', { replace: true });
      return;
    }

    hydratedEditIdRef.current = editingDrain.id;
    const isFlood = Boolean(
      editingDrain.reportType?.includes('침수') || editingDrain.name?.includes('침수 제보'),
    );
    setReportCategory(isFlood ? 'flood' : 'drain');
    setHasEditedLocation(true);
    setAddress(editingDrain.address);
    setDistrictName(editingDrain.district);
    setLat(editingDrain.lat);
    setLng(editingDrain.lng);
    setDescription(editingDrain.description || '');
    setExtraImages(editingDrain.extraImages ?? []);
    setPhotoDataUrl(
      editingDrain.reportPhotoUrl ?? (isFlood ? '' : editingDrain.photoUrl || ''),
    );

    if (isFlood) {
      const savedType = editingDrain.reportType || '침수 제보 · 도로 침수';
      setReportType(savedType);
      const rawSituations = editingDrain.situations ?? [];
      const matchedDepth = rawSituations.find((s) =>
        FLOOD_DEPTH_OPTIONS.some((opt) => opt.id === s),
      );
      setFloodDepth(matchedDepth || FLOOD_DEPTH_OPTIONS[0].id);
      setSituations(rawSituations.filter((s) => s !== matchedDepth));
      setAiResult(editingDrain.aiAnalysis ?? null);
    } else {
      setReportType(editingDrain.reportType || '빗물받이 막힘');
      setSituations(editingDrain.situations ?? []);
      setAiResult(
        editingDrain.aiAnalysis ?? {
          isValidDrainPhoto: true,
          riskLevel: editingDrain.aiReport.riskLevel,
          blockageLevel:
            editingDrain.status === 'danger'
              ? '높음'
              : editingDrain.status === 'normal'
                ? '낮음'
                : '보통',
          clogPercent: editingDrain.aiReport.clogPercent,
          detectedObjects: editingDrain.aiReport.debrisType
            ? editingDrain.aiReport.debrisType
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean)
            : [],
          analysis: editingDrain.description || editingDrain.aiReport.recommendation || '',
          recommendation: editingDrain.aiReport.recommendation || '',
          confidence: 0.9,
          limitations: '',
        },
      );
    }
    setAiError('');
    setReceipt(null);
    setInfoSubStep(1);
    setStep(3);
  }, [editReportId, editingDrain, authUser?.uid, navigate, showToast]);

  const handleSelectCategory = (nextCategory: ReportCategory) => {
    if (nextCategory === reportCategory) return;
    setReportCategory(nextCategory);
    setAiResult(null);
    setAiError('');
    setAnalyzing(false);
    setReceipt(null);
    if (step === 2 || step === 4) {
      setStep(1);
    }
    setInfoSubStep(1);
    if (nextCategory === 'flood') {
      setReportType('침수 제보 · 도로 침수');
      setFloodDepth('발목 이하 (~15cm)');
      setSituations([]);
    } else {
      setReportType('빗물받이 막힘');
      setSituations(['물 고임']);
    }
  };

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const processed = await validateAndCompressImage(file);
      setPhotoDataUrl(processed.dataUrl);
      setPhotoMime(processed.mimeType);
      setAiResult(null);
      setAiError('');
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : '이미지 처리 실패', 'warning');
    }
  };

  const handleExtraImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || extraImages.length >= 3) return;
    try {
      const processed = await validateAndCompressImage(file, 720, 0.72);
      setExtraImages((prev) => [...prev, processed.dataUrl]);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : '이미지 처리 실패', 'warning');
    }
  };

  const handleUseSamplePhoto = async (samplePath: string) => {
    try {
      const res = await fetch(samplePath);
      const blob = await res.blob();
      const file = new File([blob], 'sample-drain.jpg', { type: 'image/jpeg' });
      const processed = await validateAndCompressImage(file);
      setPhotoDataUrl(processed.dataUrl);
      setPhotoMime(processed.mimeType);
      setAiResult(null);
      setAiError('');
    } catch {
      setPhotoDataUrl(samplePath);
      setAiResult(null);
      setAiError('');
    }
  };

  const shrinkImageForAi = async (sourceUrl: string): Promise<string> => {
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('load failed'));
        el.src = sourceUrl;
      });
      const maxDim = 640;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return sourceUrl;
      ctx.drawImage(img, 0, 0, w, h);
      return canvas.toDataURL('image/jpeg', 0.68);
    } catch {
      return sourceUrl;
    }
  };

  const runAiAnalysis = async () => {
    if (!photoDataUrl) {
      showToast(
        reportCategory === 'flood'
          ? '먼저 침수 현장 사진을 선택하거나 촬영해 주세요.'
          : '먼저 빗물받이 사진을 선택하거나 촬영해 주세요.',
        'warning',
      );
      return;
    }
    setStep(2);
    setAnalyzing(true);
    setAiError('');
    setAiResult(null);

    try {
      let base64Payload = photoDataUrl;
      if (!photoDataUrl.startsWith('data:')) {
        const resp = await fetch(photoDataUrl);
        const blob = await resp.blob();
        base64Payload = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(String(reader.result || ''));
          reader.readAsDataURL(blob);
        });
      }

      const aiPayloadUrl = await shrinkImageForAi(base64Payload);
      const aiMime = aiPayloadUrl.startsWith('data:image/jpeg') ? 'image/jpeg' : photoMime;

      let lastErrMsg = 'AI 사진 분석 중 오류가 발생했습니다.';
      for (let attempt = 0; attempt < 2; attempt += 1) {
        if (attempt > 0) {
          await new Promise((r) => setTimeout(r, 900));
        }
        const apiRes = await fetch('/api/ai/analyze-drain', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64: aiPayloadUrl,
            mimeType: aiMime,
            address,
            description,
            category: reportCategory,
          }),
        });
        const rawText = await apiRes.text();
        let data: { result?: GeminiAnalysisResult; error?: string; code?: string } | null = null;
        try {
          data = JSON.parse(rawText) as {
            result?: GeminiAnalysisResult;
            error?: string;
            code?: string;
          };
        } catch {
          lastErrMsg =
            'AI 분석 서버 응답이 일시적으로 지연되었습니다. 잠시 후 "다시 분석"을 눌러 주세요.';
          continue;
        }
        if (apiRes.ok && data?.result) {
          setAiResult(data.result);
          return;
        }
        lastErrMsg = data?.error || 'AI 분석 응답을 받지 못했습니다.';
        if (apiRes.status !== 503 && apiRes.status !== 502 && apiRes.status !== 504) {
          break;
        }
      }
      throw new Error(lastErrMsg);
    } catch (err: unknown) {
      setAiError(
        err instanceof Error ? err.message : 'AI 사진 분석 중 오류가 발생했습니다.',
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSearchPlaces = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!placeQuery.trim()) return;
    try {
      const coordParams = userLocation ? `&lat=${userLocation.lat}&lng=${userLocation.lng}` : '';
      const res = await fetch(
        `/api/search-place?query=${encodeURIComponent(placeQuery.trim())}${coordParams}`,
      );
      const data = (await res.json()) as {
        documents?: Array<{ placeName: string; addressName: string; lat: number; lng: number }>;
      };
      setPlaceResults(data.documents || []);
    } catch {
      showToast('장소 검색에 실패했습니다.', 'warning');
    }
  };

  const toggleSituation = (id: string) => {
    setSituations((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleFinalSubmit = async () => {
    if (!authUser) {
      showToast('로그인 후 제보를 접수할 수 있습니다.', 'warning');
      navigate('/login');
      return;
    }
    if (reportCategory === 'drain' && (!aiResult || !aiResult.isValidDrainPhoto)) {
      showToast('AI 판독으로 실제 빗물받이가 확인된 사진만 제보할 수 있습니다.', 'warning');
      setStep(1);
      return;
    }
    if (reportCategory === 'flood' && aiResult && !aiResult.isValidDrainPhoto) {
      showToast('AI 판독에서 침수 현장 사진이 아닌 것으로 확인되었습니다. 다른 사진을 선택해 주세요.', 'warning');
      setStep(1);
      return;
    }
    if (lat === null || lng === null) {
      showToast('제보 위치 좌표가 확인되지 않았습니다. "내 위치 다시 찾기" 또는 "위치 수정"을 진행해 주세요.', 'warning');
      return;
    }
    if (!description.trim()) {
      showToast('상세 내용을 입력해 주세요.', 'warning');
      return;
    }

    setSubmitting(true);
    try {
      const ts = Date.now();
      const uploadedMain = photoDataUrl
        ? await uploadImageOrCompactDataUrl(
            authUser.uid,
            'reports',
            `main-${ts}`,
            photoDataUrl,
          )
        : reportCategory === 'drain'
          ? DRAIN_IMAGES.caution
          : '';
      const rawExtras = await Promise.all(
        extraImages.map((img, i) =>
          uploadImageOrCompactDataUrl(authUser.uid, 'reports', `extra-${ts}-${i}`, img),
        ),
      );
      const inlineMainLen = uploadedMain.startsWith('data:image/') ? uploadedMain.length : 0;
      const inlineExtras = rawExtras.filter((img) => img.startsWith('data:image/'));
      const perExtraBudget =
        inlineExtras.length > 0
          ? Math.max(60000, Math.floor((620000 - inlineMainLen) / inlineExtras.length))
          : 250000;
      const uploadedExtras = await Promise.all(
        rawExtras.map((img) =>
          img.startsWith('data:image/')
            ? shrinkDataUrlToMaxChars(img, perExtraBudget, 560)
            : Promise.resolve(img),
        ),
      );

      const isFlood = reportCategory === 'flood';
      const depthMeta = FLOOD_DEPTH_OPTIONS.find((d) => d.id === floodDepth);
      const status: DrainStatus = isFlood
        ? aiResult?.riskLevel === '위험' || depthMeta?.danger
          ? 'danger'
          : 'caution'
        : aiResult?.riskLevel === '위험'
          ? 'danger'
          : aiResult?.riskLevel === '안전'
            ? 'normal'
            : 'caution';

      const finalSituations = isFlood
        ? [floodDepth, ...situations.filter((item) => item !== floodDepth)]
        : situations;

      const reportName = `${address.split(' ').slice(-2).join(' ')} ${isFlood ? '침수 제보' : '빗물받이'}`;
      const submittedAtStr = new Date().toLocaleString('ko-KR', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });

      if (editingDrain) {
        await editDrainReport(editingDrain.id, {
          name: reportName,
          district: districtName,
          address,
          lat,
          lng,
          status,
          reportType,
          situations: finalSituations,
          description: description.trim(),
          imageURL: uploadedMain,
          extraImages: uploadedExtras,
          aiAnalysis: aiResult ?? undefined,
        });
        setReceipt({
          reportId: editingDrain.id,
          manageNo: editingDrain.manageNo,
          pointsAwarded: 0,
          lat,
          lng,
          category: reportCategory,
          submittedAt: submittedAtStr,
          isEdit: true,
        });
        setStep(4);
      } else {
        const created = await submitDrainReport({
          name: reportName,
          district: districtName,
          address,
          lat,
          lng,
          status,
          reportType,
          situations: finalSituations,
          description: description.trim(),
          imageURL: uploadedMain,
          extraImages: uploadedExtras,
          aiAnalysis: aiResult ?? undefined,
          reportCategory,
        });

        setReceipt({
          ...created,
          lat,
          lng,
          category: reportCategory,
          submittedAt: submittedAtStr,
        });
        setStep(4);
      }
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : '제보 저장 실패', 'warning');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateCleanupFromAi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authUser) {
      navigate('/login');
      return;
    }
    if (lat === null || lng === null) {
      showToast('모집 위치 좌표가 확인되지 않았습니다. 위치 확인 후 다시 시도해 주세요.', 'warning');
      return;
    }
    try {
      const rawCleanupImg = photoDataUrl
        ? await uploadImageOrCompactDataUrl(authUser.uid, 'cleanups', `evt-${Date.now()}`, photoDataUrl)
        : undefined;
      const uploadedImg =
        rawCleanupImg && rawCleanupImg.length <= 350000 ? rawCleanupImg : undefined;
      const titleVal = recruitTitle.trim() || `${address} 빗물받이 청소팀`;
      const descVal =
        recruitDesc.trim() ||
        aiResult?.recommendation ||
        '함께 빗물받이 이물질을 청소하실 시민을 모집합니다.';
      const riskVal = aiResult?.riskLevel || '위험';
      const authorDisplayName =
        userProfile?.displayName?.trim() ||
        authUser.displayName?.trim() ||
        authUser.email?.split('@')[0]?.trim() ||
        '수호대원';
      const { eventId } = await createCleanupEvent({
        title: titleVal,
        district: districtName,
        address,
        lat,
        lng,
        date: recruitDate,
        time: recruitTime,
        capacity: recruitCapacity,
        description: descVal,
        imageURL: uploadedImg,
        riskLevel: riskVal,
      });
      setShowRecruitForm(false);
      navigate(`/cleanup/${eventId}`, {
        state: {
          createdEvent: {
            eventId,
            userId: authUser.uid,
            authorName: authorDisplayName,
            title: titleVal,
            district: districtName,
            address,
            lat,
            lng,
            date: recruitDate,
            time: recruitTime,
            capacity: recruitCapacity,
            participantIds: [authUser.uid],
            participantNames: [authorDisplayName],
            description: descVal,
            imageURL: uploadedImg,
            riskLevel: riskVal,
            status: 'recruiting',
            createdAt: '방금 전',
            updatedAt: '방금 전',
          },
        },
      });
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : '모집글 생성 실패', 'warning');
    }
  };

  const isFloodMode = reportCategory === 'flood';
  const activeTypesList = isFloodMode ? FLOOD_REPORT_TYPES : DRAIN_REPORT_TYPES;
  const activeSituationsList = isFloodMode ? FLOOD_SITUATION_OPTIONS : DRAIN_SITUATION_OPTIONS;
  const selectedReportTypeLabel =
    activeTypesList.find((item) => item.id === reportType)?.label || reportType;

  const stepsMeta = [
    { num: 1, label: isFloodMode ? '사진 첨부' : '사진 촬영', icon: Camera },
    { num: 2, label: 'AI 분석', icon: Sparkles },
    { num: 3, label: isFloodMode ? '내용 작성' : '정보 입력', icon: FileText },
    { num: 4, label: '제보 완료', icon: Check },
  ];

  return (
    <div className="min-h-dvh bg-[#F8FAFC] pb-28">
      {/* 상단 앱 바 & 제보 카테고리 선택 & 4단계 인디케이터 */}
      <header className="sticky top-0 z-20 bg-white border-b border-[#E2E8F0]">
        <div className="max-w-lg mx-auto md:max-w-3xl px-4 h-14 flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              if (step === 3 && infoSubStep === 2) {
                setInfoSubStep(1);
              } else if (step === 3 && isFloodMode && !aiResult) {
                setStep(1);
              } else if (step > 1 && step < 4) {
                setStep((s) => (s - 1) as ReportStep);
              } else {
                navigate(editingDrain ? editReturnPath : '/home');
              }
            }}
            aria-label="이전 단계"
            className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-700"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-1.5 min-w-0">
            <h1 className="text-base font-bold text-slate-900">
              {editingDrain ? '제보 수정' : '제보하기'}
            </h1>
            <span className="text-slate-300 text-sm">&gt;</span>
            <span
              className={`text-sm font-bold ${
                isFloodMode ? 'text-red-600' : 'text-[#136F78]'
              }`}
            >
              {isFloodMode ? '침수 제보' : '빗물받이 제보'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => navigate(editingDrain ? editReturnPath : '/home')}
            aria-label="닫기"
            className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 제보하기 > 침수 제보 / 빗물받이 제보 카테고리 탭 */}
        {step < 4 && (
          <div className="max-w-lg mx-auto md:max-w-3xl px-4 pb-2.5">
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-100 border border-slate-200/80">
              <button
                type="button"
                onClick={() => handleSelectCategory('drain')}
                className={`min-h-[40px] rounded-xl px-3 text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                  !isFloodMode
                    ? 'bg-[#136F78] text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Droplets className="w-3.5 h-3.5 shrink-0" />
                <span>빗물받이 제보</span>
              </button>
              <button
                type="button"
                onClick={() => handleSelectCategory('flood')}
                className={`min-h-[40px] rounded-xl px-3 text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                  isFloodMode
                    ? 'bg-red-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Waves className="w-3.5 h-3.5 shrink-0" />
                <span>침수 제보</span>
              </button>
            </div>
          </div>
        )}

        {/* 4단계 프로그레스 바 */}
        <div className="max-w-lg mx-auto md:max-w-3xl px-6 pb-3 pt-1">
          <div className="grid grid-cols-4 gap-2 relative">
            {stepsMeta.map((s) => {
              const Icon = s.icon;
              const isCurrent = step === s.num;
              const isDone = step > s.num;
              const canJumpInEdit =
                Boolean(editingDrain) &&
                step < 4 &&
                (s.num === 1 ||
                  s.num === 3 ||
                  (s.num === 2 && Boolean(aiResult || photoDataUrl)));
              const activeBg = isFloodMode
                ? 'bg-red-600 text-white border-red-600'
                : 'bg-[#136F78] text-white border-[#136F78]';
              const activeText = isFloodMode ? 'font-bold text-red-600' : 'font-bold text-[#136F78]';
              return (
                <button
                  key={s.num}
                  type="button"
                  disabled={!canJumpInEdit}
                  onClick={() => {
                    if (!canJumpInEdit) return;
                    if (s.num === 2 && !aiResult && photoDataUrl) {
                      void runAiAnalysis();
                      return;
                    }
                    if (s.num === 3) {
                      setInfoSubStep(1);
                    }
                    setStep(s.num as ReportStep);
                  }}
                  className={`flex flex-col items-center text-center gap-1 ${
                    canJumpInEdit ? 'cursor-pointer hover:opacity-85' : 'cursor-default'
                  }`}
                >
                  <span
                    className={`w-8 h-8 rounded-full flex items-center justify-center border text-xs font-bold transition-colors ${
                      isCurrent
                        ? `${activeBg} shadow-xs`
                        : isDone
                          ? activeBg
                          : 'bg-slate-100 text-slate-400 border-slate-200'
                    }`}
                  >
                    {isDone ? <Check className="w-4 h-4" /> : <Icon className="w-4 h-4" />}
                  </span>
                  <span
                    className={`text-[11px] whitespace-nowrap ${
                      isCurrent || isDone ? activeText : 'text-slate-400'
                    }`}
                  >
                    {s.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <main className="max-w-lg mx-auto md:max-w-3xl px-4 pt-5 space-y-5">
        {/* STEP 1: 사진 촬영 / 앨범 선택 */}
        {step === 1 && (
          <motion.section
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-4"
          >
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span
                  className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                    isFloodMode
                      ? 'bg-red-50 text-red-700 border border-red-200'
                      : 'bg-[#E6F4F1] text-[#0F5961] border border-[#CBE4DE]'
                  }`}
                >
                  {isFloodMode ? '긴급·실시간 침수 제보' : '일상·예방 빗물받이 제보'}
                </span>
              </div>
              <h2 className="text-xl font-bold text-slate-900">
                {isFloodMode
                  ? '침수 현장 사진을 첨부해주세요'
                  : '빗물받이 사진을 촬영해주세요'}
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 mt-1">
                {isFloodMode
                  ? '침수 사진을 첨부해 AI 위험도 분석을 받거나 바로 위치와 현장 내용을 작성할 수 있습니다.'
                  : 'AI가 빗물받이 상태와 위험도를 분석합니다.'}
              </p>
            </div>

            {/* 카메라 뷰파인더 프리뷰 */}
            <div className="relative aspect-[4/3] rounded-3xl overflow-hidden bg-slate-900 border border-[#E2E8F0]">
              {photoDataUrl ? (
                <>
                  <img
                    src={photoDataUrl}
                    alt={isFloodMode ? '선택된 침수 현장 사진' : '선택된 빗물받이 사진'}
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setPhotoDataUrl('');
                      setAiResult(null);
                      setAiError('');
                    }}
                    aria-label="사진 삭제"
                    className="absolute top-3 right-3 min-w-[38px] min-h-[38px] rounded-xl bg-slate-950/70 text-white flex items-center justify-center hover:bg-slate-950"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </>
              ) : (
                <div className="relative w-full h-full flex flex-col items-center justify-center text-white/80 p-6">
                  {!isFloodMode && (
                    <img
                      src={DRAIN_IMAGES.caution}
                      alt="촬영 예시 배경"
                      className="absolute inset-0 w-full h-full object-cover opacity-35 blur-[2px]"
                    />
                  )}
                  {isFloodMode && (
                    <div className="absolute inset-0 bg-gradient-to-br from-slate-800 via-slate-900 to-red-950/60" />
                  )}
                  {/* 모서리 뷰파인더 프레임 */}
                  <span className="absolute top-5 left-5 w-7 h-7 border-t-3 border-l-3 border-white/90 rounded-tl-md" />
                  <span className="absolute top-5 right-5 w-7 h-7 border-t-3 border-r-3 border-white/90 rounded-tr-md" />
                  <span className="absolute bottom-5 left-5 w-7 h-7 border-b-3 border-l-3 border-white/90 rounded-bl-md" />
                  <span className="absolute bottom-5 right-5 w-7 h-7 border-b-3 border-r-3 border-white/90 rounded-br-md" />

                  {isFloodMode ? (
                    <Waves className="w-10 h-10 relative z-10 mb-2 text-red-300" />
                  ) : (
                    <Camera className="w-10 h-10 relative z-10 mb-2 text-white" />
                  )}
                  <p className="text-xs font-medium relative z-10 text-white text-center">
                    {isFloodMode
                      ? '침수된 도로·보도·지하차도 사진을 촬영하거나 선택하세요'
                      : '아래 버튼으로 사진을 촬영하거나 앨범에서 선택하세요'}
                  </p>
                </div>
              )}

              <button
                type="button"
                onClick={() => setShowPhotoGuide(true)}
                className="absolute bottom-3 right-3 z-10 px-3 py-1.5 rounded-full bg-white/95 text-slate-800 text-[11px] font-semibold shadow-sm inline-flex items-center gap-1"
              >
                <HelpCircle
                  className={`w-3.5 h-3.5 ${isFloodMode ? 'text-red-600' : 'text-[#136F78]'}`}
                />
                촬영 가이드
              </button>
            </div>

            {/* 앨범에서 선택 / 사진 촬영 */}
            <div className="grid grid-cols-2 gap-3">
              <label
                className={`min-h-[48px] rounded-2xl bg-white border border-[#E2E8F0] text-slate-800 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                  isFloodMode ? 'hover:border-red-500' : 'hover:border-[#136F78]'
                }`}
              >
                <ImagePlus
                  className={`w-4.5 h-4.5 ${isFloodMode ? 'text-red-600' : 'text-[#136F78]'}`}
                />
                <span>앨범에서 선택</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => void handleImagePick(e)}
                  className="sr-only"
                />
              </label>

              <label
                className={`min-h-[48px] rounded-2xl text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                  isFloodMode
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-[#136F78] hover:bg-[#0F5961]'
                }`}
              >
                <Camera className="w-4.5 h-4.5" />
                <span>사진 촬영</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  capture="environment"
                  onChange={(e) => void handleImagePick(e)}
                  className="sr-only"
                />
              </label>
            </div>

            {/* 카테고리별 하단 안내 / 샘플 사진 */}
            {!isFloodMode ? (
              <div className="rounded-2xl bg-white border border-[#E2E8F0] p-3.5 space-y-2">
                <p className="text-xs text-slate-600">
                  더 정확한 분석을 위해 빗물받이가 잘 보이도록 촬영해 주세요. (테스트 샘플 사진 선택 가능)
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { label: '막힘 위험 예시', src: DRAIN_IMAGES.danger },
                    { label: '낙엽 주의 예시', src: DRAIN_IMAGES.caution },
                    { label: '정상 배수 예시', src: DRAIN_IMAGES.normal },
                  ].map((sample) => (
                    <button
                      key={sample.label}
                      type="button"
                      onClick={() => void handleUseSamplePhoto(sample.src)}
                      className="rounded-xl border border-slate-200 hover:border-[#136F78] p-1.5 text-center space-y-1 transition-colors"
                    >
                      <img
                        src={sample.src}
                        alt={sample.label}
                        className="w-full aspect-[4/3] object-cover rounded-lg"
                      />
                      <span className="block text-[10px] font-medium text-slate-700 truncate">
                        {sample.label}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="rounded-2xl bg-red-50/70 border border-red-200 p-3.5 space-y-1.5">
                <p className="text-xs font-bold text-red-800 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  침수 현장 제보 안내
                </p>
                <p className="text-xs text-red-900/80 leading-relaxed">
                  제보한 침수 위치와 사진은 재난 모드 <strong>침수 제보 지도</strong>에 즉시 공유됩니다. 감전·급류 위험이 있으니 반드시 안전한 인도 위에서 촬영하세요.
                </p>
              </div>
            )}

            <div className="space-y-2.5">
              <button
                type="button"
                disabled={!photoDataUrl}
                onClick={() => void runAiAnalysis()}
                className={`w-full min-h-[50px] rounded-2xl disabled:bg-slate-300 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors ${
                  isFloodMode
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-[#136F78] hover:bg-[#0F5961]'
                }`}
              >
                <Sparkles className="w-4.5 h-4.5" />
                {isFloodMode ? 'AI 침수 위험 분석 시작하기' : 'AI 분석 시작하기'}
              </button>

              {editingDrain && !isFloodMode && photoDataUrl && aiResult?.isValidDrainPhoto && (
                <button
                  type="button"
                  onClick={() => {
                    setInfoSubStep(1);
                    setStep(3);
                  }}
                  className="w-full min-h-[46px] rounded-2xl bg-white border border-[#E2E8F0] hover:border-[#136F78] text-slate-800 text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <FileText className="w-4 h-4 text-[#136F78]" />
                  <span>현재 사진 그대로 내용 수정하기</span>
                </button>
              )}

              {isFloodMode && (
                <button
                  type="button"
                  onClick={() => {
                    setAiResult(null);
                    setAiError('');
                    setInfoSubStep(1);
                    setStep(3);
                  }}
                  className="w-full min-h-[46px] rounded-2xl bg-white border border-[#E2E8F0] hover:border-red-400 text-slate-800 text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <FileText className="w-4 h-4 text-red-600" />
                  <span>
                    {photoDataUrl
                      ? '첨부 사진으로 바로 내용 작성하기'
                      : '사진 없이 긴급 침수 내용 작성하기'}
                  </span>
                </button>
              )}
            </div>
          </motion.section>
        )}

        {/* STEP 2: AI 분석 중 & AI 분석 결과 */}
        {step === 2 && (
          <motion.section
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-4"
          >
            {analyzing && (
              <div className="rounded-3xl bg-white border border-[#E2E8F0] p-8 text-center space-y-5 mt-6">
                <div className="w-16 h-16 rounded-2xl bg-[#136F78] text-white flex items-center justify-center mx-auto shadow-lg">
                  <Sparkles className="w-8 h-8" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="text-lg font-bold text-slate-900">
                    AI가 제보해주신 사진과 데이터를 꼼꼼히 분석하고 있어요!
                  </h2>
                  <p className="text-xs text-slate-500">잠시만 기다려 주세요 (약 3초 소요)</p>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                  <motion.div
                    initial={{ x: '-100%' }}
                    animate={{ x: '100%' }}
                    transition={{ duration: 1.2, repeat: Infinity, ease: 'easeInOut' }}
                    className="w-1/2 h-full rounded-full bg-[#136F78]"
                  />
                </div>
                <div className="rounded-2xl bg-[#F8FAFC] border border-[#E2E8F0] p-3 text-left flex items-center gap-3">
                  <span className="w-9 h-9 rounded-xl bg-[#E6F4F1] text-[#136F78] flex items-center justify-center shrink-0">
                    <Droplets className="w-4.5 h-4.5" />
                  </span>
                  <div>
                    <p className="text-xs font-bold text-slate-900">정확한 정보 확인 중</p>
                    <p className="text-[11px] text-slate-500">Gemini Vision Multimodal Analysis</p>
                  </div>
                </div>
              </div>
            )}

            {!analyzing && aiError && (
              <div className="rounded-3xl bg-white border border-red-200 p-6 text-center space-y-4">
                <div className="w-12 h-12 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center mx-auto">
                  <AlertTriangle className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-base font-bold text-slate-900">AI 사진 분석을 완료하지 못했습니다</h2>
                  <p className="text-xs text-red-700 leading-relaxed">{aiError}</p>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => void runAiAnalysis()}
                    className="min-h-[44px] rounded-xl bg-[#136F78] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                  >
                    <RefreshCw className="w-4 h-4" />
                    다시 분석
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAiError('');
                      setStep(1);
                    }}
                    className="min-h-[44px] rounded-xl border border-[#E2E8F0] text-slate-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                  >
                    <Camera className="w-4 h-4" />
                    사진 다시 선택
                  </button>
                </div>
              </div>
            )}

            {!analyzing && aiResult && !aiResult.isValidDrainPhoto && (
              <div className="rounded-3xl bg-white border border-red-200 p-5 space-y-4">
                <div className="rounded-2xl bg-red-50/80 border border-red-200 p-4 flex items-start gap-3.5">
                  <img
                    src={photoDataUrl}
                    alt="반려된 사진"
                    className="w-20 h-20 rounded-2xl object-cover shrink-0 border border-white shadow-xs"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-red-600 text-white">
                        {isFloodMode ? '제보 불가 · 침수 현장 아님' : '제보 불가 · 빗물받이 아님'}
                      </span>
                    </div>
                    <h2 className="text-base font-bold text-slate-900">
                      {isFloodMode
                        ? '실제 침수·물고임 현장 사진이 아닙니다'
                        : '실제 빗물받이 사진이 아닙니다'}
                    </h2>
                    <p className="text-xs text-slate-700 mt-1 leading-relaxed">
                      {aiResult.analysis ||
                        (isFloodMode
                          ? '사진에서 실제 침수 또는 물고임 현장 정황을 확인할 수 없습니다.'
                          : '사진에서 실제 빗물받이(도로 배수구)를 확인할 수 없습니다.')}
                    </p>
                  </div>
                </div>

                <div className="rounded-2xl bg-amber-50 border border-amber-200 px-3.5 py-3 text-xs text-amber-900 leading-relaxed">
                  {isFloodMode
                    ? '침수 현장과 무관하거나 허위로 판단된 사진은 제보 및 포인트 적립을 진행할 수 없습니다. 도로·보도 물고임이나 침수 상황이 보이도록 다시 촬영해 주세요.'
                    : '빗물받이와 무관하거나 허위로 판단된 사진은 제보 및 포인트 적립을 진행할 수 없습니다. 도로·보도의 빗물받이 격자가 선명히 보이도록 다시 촬영해 주세요.'}
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setPhotoDataUrl('');
                      setAiResult(null);
                      setAiError('');
                      setStep(1);
                    }}
                    className="min-h-[46px] rounded-xl bg-[#136F78] hover:bg-[#0F5961] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Camera className="w-4 h-4" />
                    다른 사진 선택하기
                  </button>
                  <button
                    type="button"
                    onClick={() => void runAiAnalysis()}
                    className="min-h-[46px] rounded-xl border border-[#E2E8F0] hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <RefreshCw className="w-4 h-4" />
                    다시 분석
                  </button>
                </div>
              </div>
            )}

            {!analyzing && aiResult && aiResult.isValidDrainPhoto && (
              <div className="space-y-4">
                {/* AI 결과 헤더 배너 */}
                <div
                  className={`rounded-3xl border p-4 flex items-start gap-3.5 ${
                    aiResult.riskLevel === '위험'
                      ? 'bg-red-50/70 border-red-200'
                      : aiResult.riskLevel === '주의'
                        ? 'bg-amber-50/70 border-amber-200'
                        : 'bg-emerald-50/70 border-emerald-200'
                  }`}
                >
                  <img
                    src={photoDataUrl}
                    alt="분석 대상 사진"
                    className="w-20 h-20 rounded-2xl object-cover shrink-0 border border-white shadow-xs"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[11px] font-bold text-white ${
                          aiResult.riskLevel === '위험'
                            ? 'bg-red-600'
                            : aiResult.riskLevel === '주의'
                              ? 'bg-amber-500'
                              : 'bg-emerald-600'
                        }`}
                      >
                        {aiResult.riskLevel}
                      </span>
                      <span className="text-[11px] text-slate-600 tabular-nums">
                        신뢰도 {Math.round((aiResult.confidence || 0.85) * 100)}%
                      </span>
                    </div>
                    <h2 className="text-base font-bold text-slate-900">
                      {isFloodMode
                        ? aiResult.riskLevel === '위험'
                          ? '침수 위험이 높은 현장입니다'
                          : aiResult.riskLevel === '주의'
                            ? '물고임·침수 주의가 필요합니다'
                            : '경미한 우천 노면 상태입니다'
                        : aiResult.riskLevel === '위험'
                          ? '빗물받이가 많이 막혀있어요'
                          : aiResult.riskLevel === '주의'
                            ? '빗물받이 점검이 필요해요'
                            : '배수 상태가 비교적 양호해요'}
                    </h2>
                    <p className="text-xs text-slate-700 mt-1 leading-relaxed">
                      {aiResult.analysis}
                    </p>
                  </div>
                </div>

                {/* AI 분석 내역 */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-900">AI 분석 내역</h3>
                    <button
                      type="button"
                      onClick={() => void runAiAnalysis()}
                      className="text-xs font-semibold text-[#136F78] inline-flex items-center gap-1"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      다시 분석
                    </button>
                  </div>

                  <div className="rounded-2xl bg-white border border-[#E2E8F0] divide-y divide-slate-100 text-xs">
                    <div className="px-4 py-3 flex items-center justify-between">
                      <span className="text-slate-500">
                        {isFloodMode ? '침수 심각도' : '막힘 정도'}
                      </span>
                      <span className="font-bold text-red-600 tabular-nums">
                        {aiResult.blockageLevel} ({aiResult.clogPercent}%)
                      </span>
                    </div>
                    <div className="px-4 py-3 flex items-center justify-between gap-4">
                      <span className="text-slate-500 shrink-0">
                        {isFloodMode ? '관찰 위험 요인' : '주요 이물질'}
                      </span>
                      <span className="font-semibold text-slate-900 text-right">
                        {aiResult.detectedObjects.length > 0
                          ? aiResult.detectedObjects.join(', ')
                          : isFloodMode
                            ? '특이 위험 요인 없음'
                            : '특이 이물질 없음'}
                      </span>
                    </div>
                    <div className="px-4 py-3 flex items-center justify-between">
                      <span className="text-slate-500">
                        {isFloodMode ? '침수 위험도' : '배수 위험도'}
                      </span>
                      <span className="font-bold text-slate-900">{aiResult.riskLevel}</span>
                    </div>
                    <div className="px-4 py-3 flex items-center justify-between gap-4">
                      <span className="text-slate-500 shrink-0">권장 조치</span>
                      <span className="font-semibold text-slate-900 text-right">
                        {aiResult.recommendation}
                      </span>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500 px-1">{aiResult.limitations}</p>
                </div>

                {/* 이렇게 참여할 수 있어요! (빗물받이 제보 전용 액션) */}
                {!isFloodMode && (
                  <div className="space-y-2.5">
                    <h3 className="text-sm font-bold text-slate-900">이렇게 참여할 수 있어요!</h3>

                    <button
                      type="button"
                      onClick={() => {
                        setRecruitTitle(`${address.split(' ').slice(-2).join(' ')} 빗물받이 청소팀`);
                        setShowRecruitForm(true);
                      }}
                      className="w-full rounded-2xl bg-white border border-[#E2E8F0] hover:border-[#136F78] p-4 flex items-center justify-between gap-3 text-left transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <span className="w-10 h-10 rounded-xl bg-[#E6F4F1] text-[#136F78] flex items-center justify-center shrink-0">
                          <Users className="w-5 h-5" />
                        </span>
                        <div>
                          <p className="text-sm font-bold text-slate-900">청소팀 모집하기</p>
                          <p className="text-xs text-slate-500">함께 청소할 시민을 모집해요</p>
                        </div>
                      </div>
                      <ChevronRight className="w-4.5 h-4.5 text-slate-400" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowCertModal(true)}
                      className="w-full rounded-2xl bg-white border border-[#E2E8F0] hover:border-[#136F78] p-4 flex items-center justify-between gap-3 text-left transition-colors"
                    >
                      <div className="flex items-center gap-3">
                        <span className="w-10 h-10 rounded-xl bg-[#E6F4F1] text-[#136F78] flex items-center justify-center shrink-0">
                          <Wrench className="w-5 h-5" />
                        </span>
                        <div>
                          <p className="text-sm font-bold text-slate-900">직접 청소하기</p>
                          <p className="text-xs text-slate-500">직접 청소하고 인증해요 (+100P)</p>
                        </div>
                      </div>
                      <ChevronRight className="w-4.5 h-4.5 text-slate-400" />
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setInfoSubStep(1);
                    setStep(3);
                  }}
                  className={`w-full min-h-[50px] rounded-2xl text-white text-sm font-semibold transition-colors ${
                    isFloodMode
                      ? 'bg-red-600 hover:bg-red-700'
                      : 'bg-[#136F78] hover:bg-[#0F5961]'
                  }`}
                >
                  {isFloodMode ? '이대로 침수 제보 작성하기' : '이대로 제보하기'}
                </button>
              </div>
            )}
          </motion.section>
        )}

        {/* STEP 3: 정보 입력 (Substep 1: 위치/제보유형(/침수깊이), Substep 2: 상세내용/현재상황/사진추가) */}
        {step === 3 && infoSubStep === 1 && (
          <motion.section
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-5"
          >
            <div>
              <h2 className="text-xl font-bold text-slate-900">
                {isFloodMode ? '침수 위치와 유형을 선택해주세요.' : '추가 정보를 입력해주세요.'}
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                {isFloodMode
                  ? '침수 위험 지도에 즉시 반영되어 주변 시민들에게 안전 경로가 안내됩니다.'
                  : '더 정확한 분석과 빠른 조치를 위해 추가 정보를 입력해주세요.'}
              </p>
            </div>

            {/* 위치 정보 카드 */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-slate-800">위치 정보</p>
                {(hasEditedLocation ||
                  locationSource === 'manual' ||
                  locationSource === 'error' ||
                  locationSource === 'idle') && (
                  <span
                    className={`text-[11px] font-medium ${
                      locationError && !hasEditedLocation ? 'text-amber-700' : 'text-[#136F78]'
                    }`}
                  >
                    {hasEditedLocation
                      ? '직접 지정 위치'
                      : locationSource === 'manual'
                        ? '직접 지정한 내 위치'
                        : locationSource === 'error'
                          ? `위치 확인 실패${locationError ? ` (코드 ${locationError.code} · ${locationError.label})` : ''}`
                          : '위치 확인 중'}
                  </span>
                )}
              </div>
              <div className="rounded-3xl bg-white border border-[#E2E8F0] overflow-hidden">
                <div className="relative h-36 bg-[#EAF1EE] flex items-center justify-center px-12">
                  <div className="absolute top-3 max-w-[75%] truncate px-3 py-1 rounded-full bg-white/95 border border-slate-200 text-xs font-semibold text-slate-800 shadow-xs">
                    {address}
                  </div>
                  <div
                    className={`w-9 h-9 rounded-full text-white flex items-center justify-center shadow-md border-2 border-white mt-4 ${
                      isFloodMode ? 'bg-red-600' : 'bg-[#136F78]'
                    }`}
                  >
                    <MapPin className="w-4.5 h-4.5" />
                  </div>
                  <button
                    type="button"
                    disabled={isLocating}
                    onClick={async () => {
                      const res = await refreshLiveLocation();
                      if (res.ok && res.coords) {
                        setHasEditedLocation(false);
                        setLat(res.coords.lat);
                        setLng(res.coords.lng);
                        if (res.district) {
                          setDistrictName(res.district);
                        }
                        if (res.address && res.address !== '현재 위치 확인 중...') {
                          setAddress(res.address);
                        }
                        showToast(res.message, 'success');
                      } else {
                        showToast(res.message, 'warning');
                      }
                    }}
                    aria-label="현재 위치 재탐색"
                    className="absolute top-3 right-3 w-9 h-9 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-[#136F78] shadow-xs disabled:opacity-60"
                  >
                    {isLocating ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Crosshair className="w-4 h-4" />
                    )}
                  </button>
                </div>

                <div className="px-4 py-3 flex items-center justify-between gap-2 border-t border-slate-100">
                  <span className="text-xs font-medium text-slate-800 truncate">{address}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowPostcodeModal(true)}
                      className="px-3 py-1.5 rounded-xl bg-[#136F78] hover:bg-[#0F5961] text-white text-xs font-bold whitespace-nowrap transition-colors"
                    >
                      주소 검색
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowLocationEditor(true)}
                      className="px-3 py-1.5 rounded-xl border border-[#E2E8F0] hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap transition-colors"
                    >
                      위치 수정
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* 제보 유형 (필수) */}
            <div className="space-y-2">
              <p className="text-xs font-bold text-slate-800">
                {isFloodMode ? '침수 유형' : '제보 유형'}{' '}
                <span className="text-red-500">(필수)</span>
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                {activeTypesList.map((item) => {
                  const active = reportType === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setReportType(item.id)}
                      className={`min-h-[54px] rounded-2xl px-3 border text-xs font-semibold flex items-center justify-center transition-colors ${
                        active
                          ? isFloodMode
                            ? 'bg-red-600 text-white border-red-600'
                            : 'bg-[#136F78] text-white border-[#136F78]'
                          : 'bg-white text-slate-800 border-[#E2E8F0] hover:border-slate-300'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 침수 깊이 (침수 제보 전용 필수) */}
            {isFloodMode && (
              <div className="space-y-2">
                <p className="text-xs font-bold text-slate-800">
                  예상 침수 깊이 <span className="text-red-500">(필수)</span>
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  {FLOOD_DEPTH_OPTIONS.map((opt) => {
                    const active = floodDepth === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setFloodDepth(opt.id)}
                        className={`min-h-[48px] rounded-2xl px-3 border text-xs font-semibold flex items-center justify-center transition-colors ${
                          active
                            ? 'bg-red-50 text-red-700 border-red-500 ring-1 ring-red-500/20'
                            : 'bg-white text-slate-700 border-[#E2E8F0] hover:border-slate-300'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setInfoSubStep(2)}
              className={`w-full min-h-[50px] rounded-2xl text-white text-sm font-semibold transition-colors ${
                isFloodMode
                  ? 'bg-red-600 hover:bg-red-700'
                  : 'bg-[#136F78] hover:bg-[#0F5961]'
              }`}
            >
              다음으로 (사진·상세 내용 작성)
            </button>
          </motion.section>
        )}

        {step === 3 && infoSubStep === 2 && (
          <motion.section
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-5"
          >
            {/* 상세 내용 (필수) */}
            <div className="space-y-1.5">
              <label htmlFor="report-desc" className="block text-xs font-bold text-slate-800">
                {isFloodMode ? '침수 상황 상세 내용' : '상세 내용'}{' '}
                <span className="text-red-500">(필수)</span>
              </label>
              <div className="rounded-2xl bg-white border border-[#E2E8F0] p-3.5 focus-within:border-[#136F78]">
                <textarea
                  id="report-desc"
                  rows={4}
                  maxLength={200}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={
                    isFloodMode
                      ? '침수 범위, 차량·보행 통행 가능 여부, 역류 지점 등 현장 상황을 입력해주세요.'
                      : '추가로 발견한 내용을 입력해주세요. (예: 주변 도로 상황, 물이 고여있는 정도 등)'
                  }
                  className="w-full bg-transparent text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none resize-none"
                />
                <div className="text-right text-[11px] text-slate-400 tabular-nums mt-1">
                  {description.length}/200
                </div>
              </div>
            </div>

            {/* 현재 상황 / 주변 위험 상황 (선택) */}
            <div className="space-y-2">
              <p className="text-xs font-bold text-slate-800">
                {isFloodMode ? '주변 위험 상황' : '현재 상황'}{' '}
                <span className={isFloodMode ? 'text-red-600' : 'text-[#136F78]'}>(선택)</span>
              </p>
              <div className="grid grid-cols-3 gap-2">
                {activeSituationsList.map((opt) => {
                  const Icon = opt.icon;
                  const active = situations.includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => toggleSituation(opt.id)}
                      className={`min-h-[68px] rounded-2xl border p-2 flex flex-col items-center justify-center gap-1.5 text-xs font-semibold transition-colors ${
                        active
                          ? isFloodMode
                            ? 'bg-red-50 border-red-500 text-red-700'
                            : 'bg-[#E6F4F1] border-[#136F78] text-[#136F78]'
                          : 'bg-white border-[#E2E8F0] text-slate-700 hover:border-slate-300'
                      }`}
                    >
                      <Icon className="w-4.5 h-4.5" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 사진 첨부 및 추가 (선택) */}
            <div className="space-y-2">
              <p className="text-xs font-bold text-slate-800">
                {isFloodMode ? '현장 사진 첨부·추가' : '사진 추가'}{' '}
                <span className={isFloodMode ? 'text-red-600' : 'text-[#136F78]'}>(선택)</span>
              </p>
              <p className="text-[11px] text-slate-500">
                {isFloodMode
                  ? '침수 범위나 물 높이가 보이는 현장 사진을 첨부하면 대응과 대피 안내에 큰 도움이 됩니다.'
                  : '여러 각도의 사진을 첨부하면 더 정확한 분석이 가능해요.'}
              </p>
              <div className="grid grid-cols-3 gap-2.5">
                {photoDataUrl ? (
                  <div className="relative aspect-square rounded-2xl overflow-hidden border border-[#E2E8F0]">
                    <img src={photoDataUrl} alt="대표 사진" className="w-full h-full object-cover" />
                    <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-slate-950/70 text-[10px] text-white">
                      대표
                    </span>
                    {isFloodMode && (
                      <button
                        type="button"
                        onClick={() => {
                          setPhotoDataUrl('');
                          setAiResult(null);
                        }}
                        aria-label="대표 사진 삭제"
                        className="absolute top-1 right-1 w-6 h-6 rounded-full bg-slate-950/70 text-white flex items-center justify-center"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ) : (
                  isFloodMode && (
                    <label className="aspect-square rounded-2xl border-2 border-dashed border-red-300 hover:border-red-500 bg-red-50/40 flex flex-col items-center justify-center gap-1 text-red-600 cursor-pointer">
                      <Camera className="w-5 h-5" />
                      <span className="text-[11px] font-semibold">대표 사진 첨부</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(e) => void handleImagePick(e)}
                        className="sr-only"
                      />
                    </label>
                  )
                )}
                {extraImages.map((img, i) => (
                  <div
                    key={i}
                    className="relative aspect-square rounded-2xl overflow-hidden border border-[#E2E8F0]"
                  >
                    <img src={img} alt={`추가 사진 ${i + 1}`} className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setExtraImages((prev) => prev.filter((_, idx) => idx !== i))}
                      aria-label="추가 사진 삭제"
                      className="absolute top-1 right-1 w-6 h-6 rounded-full bg-slate-950/70 text-white flex items-center justify-center"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
                {extraImages.length < 3 && (
                  <label className="aspect-square rounded-2xl border-2 border-dashed border-slate-300 hover:border-[#136F78] bg-white flex flex-col items-center justify-center gap-1 text-slate-500 cursor-pointer">
                    <ImagePlus className="w-5 h-5" />
                    <span className="text-[11px] font-medium">사진 추가</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => void handleExtraImagePick(e)}
                      className="sr-only"
                    />
                  </label>
                )}
              </div>
            </div>

            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleFinalSubmit()}
              className={`w-full min-h-[50px] rounded-2xl disabled:opacity-60 text-white text-sm font-semibold transition-colors ${
                isFloodMode
                  ? 'bg-red-600 hover:bg-red-700'
                  : 'bg-[#136F78] hover:bg-[#0F5961]'
              }`}
            >
              {submitting
                ? '제보 저장 중...'
                : editingDrain
                  ? '수정 내용 저장하기'
                  : isFloodMode
                    ? '침수 제보 완료하기 (+50P)'
                    : '제보 완료하기 (+50P)'}
            </button>
          </motion.section>
        )}

        {/* STEP 4: 제보 완료 */}
        {step === 4 && receipt && (
          <motion.section
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            className="space-y-4 pt-2"
          >
            <div className="text-center space-y-2 py-2">
              <div
                className={`w-16 h-16 rounded-full text-white flex items-center justify-center mx-auto shadow-lg ${
                  receipt.category === 'flood' ? 'bg-red-600' : 'bg-[#136F78]'
                }`}
              >
                <CheckCircle2 className="w-9 h-9" />
              </div>
              <h2 className="text-xl font-bold text-slate-900">
                {receipt.isEdit
                  ? '제보 내용이 성공적으로 수정되었습니다!'
                  : receipt.category === 'flood'
                    ? '침수 제보가 성공적으로 접수되었습니다!'
                    : '제보가 성공적으로 접수되었습니다!'}
              </h2>
              <p className="text-xs text-slate-600">
                {receipt.isEdit
                  ? '수정된 위치와 현장 정보가 지도에 즉시 반영되었습니다.'
                  : receipt.category === 'flood'
                    ? '제보하신 침수 위치가 침수 위험 지도에 즉시 반영되어 시민 안전 안내에 활용됩니다.'
                    : '시민 여러분의 소중한 참여로 우리 동네 침수 위험이 한 걸음 예방됩니다.'}
              </p>
            </div>

            {/* 제보 접수 내역 */}
            <div className="rounded-3xl bg-white border border-[#E2E8F0] p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <span className="font-bold text-slate-900">제보 접수 내역</span>
                <span className="text-slate-400 tabular-nums">{receipt.submittedAt}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">제보 카테고리</span>
                <span
                  className={`font-bold ${
                    receipt.category === 'flood' ? 'text-red-600' : 'text-[#136F78]'
                  }`}
                >
                  {receipt.category === 'flood' ? '침수 제보' : '빗물받이 제보'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">제보 번호</span>
                <span className="font-bold text-slate-900 tabular-nums">{receipt.manageNo}</span>
              </div>
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-500 shrink-0">위치</span>
                <span className="font-medium text-slate-900 text-right truncate">{address}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">제보 유형</span>
                <span
                  className={`font-semibold ${
                    receipt.category === 'flood' ? 'text-red-600' : 'text-[#136F78]'
                  }`}
                >
                  {selectedReportTypeLabel}
                </span>
              </div>
              {receipt.category === 'flood' && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">예상 침수 깊이</span>
                  <span className="font-semibold text-red-700">{floodDepth}</span>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span className="text-slate-500">
                  {receipt.category === 'flood' ? '주변 위험 상황' : '현재 상황'}
                </span>
                <span className="font-medium text-slate-800">
                  {situations.length > 0
                    ? situations.join(' · ')
                    : receipt.category === 'flood'
                      ? '현장 제보'
                      : '일반 점검'}
                </span>
              </div>
              {aiResult && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">AI 분석 판정</span>
                  <span className="font-bold text-red-600 tabular-nums">
                    {aiResult.riskLevel} ({aiResult.clogPercent}%)
                  </span>
                </div>
              )}
            </div>

            {/* 수호 활동 포인트 지급 */}
            {!receipt.isEdit && (
              <div className="rounded-2xl bg-[#E6F4F1] border border-[#CBE4DE] p-4 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <span className="w-10 h-10 rounded-xl bg-white text-[#136F78] flex items-center justify-center">
                    <Award className="w-5 h-5" />
                  </span>
                  <div>
                    <p className="text-xs font-bold text-slate-900">수호 활동 포인트 지급</p>
                    <p className="text-[11px] text-slate-600">마이페이지에서 내역 확인 가능</p>
                  </div>
                </div>
                <div className="text-right">
                  <p className="text-base font-extrabold text-[#136F78] tabular-nums">
                    +{receipt.pointsAwarded}P
                  </p>
                  <p className="text-[11px] font-semibold text-emerald-700">적립 완료</p>
                </div>
              </div>
            )}

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() =>
                  navigate(
                    receipt.category === 'flood'
                      ? `/map?mode=emergency&tab=report&focusDrainId=${encodeURIComponent(receipt.reportId)}&lat=${receipt.lat}&lng=${receipt.lng}`
                      : `/map?mode=normal&tab=drain&focusDrainId=${encodeURIComponent(receipt.reportId)}&lat=${receipt.lat}&lng=${receipt.lng}`,
                  )
                }
                className={`w-full min-h-[48px] rounded-2xl text-white text-sm font-semibold transition-colors ${
                  receipt.category === 'flood'
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-[#136F78] hover:bg-[#0F5961]'
                }`}
              >
                {receipt.category === 'flood'
                  ? '침수 위험 지도에서 제보 위치 확인하기'
                  : '지도에서 방금 제보한 위치 확인하기'}
              </button>

              {receipt.isEdit && (
                <button
                  type="button"
                  onClick={() => navigate(editReturnPath)}
                  className="w-full min-h-[46px] rounded-2xl bg-white border border-[#E2E8F0] hover:bg-slate-50 text-slate-700 text-sm font-semibold transition-colors"
                >
                  {editReturnPath.startsWith('/map')
                    ? '지도로 돌아가기'
                    : '내 제보 목록으로 돌아가기'}
                </button>
              )}
            </div>
          </motion.section>
        )}
      </main>

      {/* 촬영 가이드 모달 */}
      <AnimatePresence>
        {showPhotoGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4">
            <div className="w-full max-w-sm rounded-3xl bg-white p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900">
                  {isFloodMode ? '침수 현장 촬영 가이드' : '빗물받이 촬영 가이드'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowPhotoGuide(false)}
                  className="p-1 text-slate-500"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <ul className="text-xs text-slate-700 space-y-2 list-disc pl-4 leading-relaxed">
                {isFloodMode ? (
                  <>
                    <li>도로 연석·차량 바퀴·표지판 등 수심을 가늠할 수 있는 기준물이 함께 보이게 촬영하세요.</li>
                    <li>전신주·가로등·신호등 제어함 주변이나 급류가 흐르는 곳은 감전·휩쓸림 위험이 있으니 접근하지 마세요.</li>
                    <li>반드시 안전한 인도나 높은 곳에서 촬영한 뒤 위치와 상황을 제보해주세요.</li>
                  </>
                ) : (
                  <>
                    <li>빗물받이 그레이팅(철제 격자) 전체가 화면 중앙에 들어오게 촬영하세요.</li>
                    <li>낙엽, 담배꽁초, 불법 덮개, 물고임 여부가 잘 보이도록 위에서 내려다보며 찍으면 AI 판독 정확도가 높아집니다.</li>
                    <li>차량 통행이 많은 도로변에서는 반드시 인도 위 안전한 위치에서 촬영하세요.</li>
                  </>
                )}
              </ul>
              <button
                type="button"
                onClick={() => setShowPhotoGuide(false)}
                className={`w-full min-h-[42px] rounded-xl text-white text-xs font-semibold ${
                  isFloodMode ? 'bg-red-600' : 'bg-[#136F78]'
                }`}
              >
                확인
              </button>
            </div>
          </div>
        )}
      </AnimatePresence>

      {/* 위치 수정 모달 */}
      <AnimatePresence>
        {showLocationEditor && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 p-0 sm:p-4">
            <div className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900">제보 위치 수정</h3>
                <button
                  type="button"
                  onClick={() => setShowLocationEditor(false)}
                  className="p-1 text-slate-500"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <button
                type="button"
                disabled={isLocating}
                onClick={async () => {
                  const res = await refreshLiveLocation();
                  if (res.ok && res.coords) {
                    setHasEditedLocation(false);
                    setLat(res.coords.lat);
                    setLng(res.coords.lng);
                    if (res.district) {
                      setDistrictName(res.district);
                    }
                    if (res.address && res.address !== '현재 위치 확인 중...') {
                      setAddress(res.address);
                    }
                    showToast(res.message, 'success');
                    setShowLocationEditor(false);
                  } else {
                    showToast(res.message, 'warning');
                  }
                }}
                className="w-full min-h-[42px] rounded-xl bg-[#F0F9F8] border border-[#CBE4DE] text-[#0F5961] text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-[#E6F4F1] transition-colors disabled:opacity-60"
              >
                {isLocating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <LocateFixed className="w-3.5 h-3.5" />
                )}
                <span>{isLocating ? '위치 조회 중...' : '내 위치 다시 찾기'}</span>
              </button>

              <form onSubmit={handleSearchPlaces} className="flex gap-2">
                <div className="flex-1 flex items-center gap-2 rounded-xl border border-[#E2E8F0] px-3 min-h-[42px]">
                  <Search className="w-4 h-4 text-slate-400" />
                  <input
                    type="text"
                    value={placeQuery}
                    onChange={(e) => setPlaceQuery(e.target.value)}
                    placeholder="도로명, 역삼동, 강남역 등 검색"
                    className="w-full text-xs focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 rounded-xl bg-[#136F78] text-white text-xs font-semibold"
                >
                  검색
                </button>
              </form>

              {placeResults.length > 0 && (
                <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 border border-slate-100 rounded-xl">
                  {placeResults.map((p, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setHasEditedLocation(true);
                        const resolvedAddr = p.addressName || p.placeName;
                        setAddress(resolvedAddr);
                        setLat(p.lat);
                        setLng(p.lng);
                        const tokens = resolvedAddr.split(' ').filter(Boolean);
                        if (tokens.length >= 2) {
                          setDistrictName(`${tokens[0]} ${tokens[1]}`);
                        }
                        setShowLocationEditor(false);
                      }}
                      className="w-full px-3 py-2.5 text-left hover:bg-slate-50 text-xs"
                    >
                      <p className="font-bold text-slate-900">{p.placeName}</p>
                      <p className="text-slate-500">{p.addressName}</p>
                    </button>
                  ))}
                </div>
              )}

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700">행정구역 선택</label>
                <select
                  value={districtName}
                  onChange={(e) => {
                    const found = SEOUL_DISTRICTS.find((d) => d.name === e.target.value);
                    setHasEditedLocation(true);
                    setDistrictName(e.target.value);
                    if (found?.center) {
                      setLat(found.center.lat);
                      setLng(found.center.lng);
                    }
                  }}
                  className="w-full min-h-[42px] rounded-xl border border-[#E2E8F0] px-3 text-xs"
                >
                  {!SEOUL_DISTRICTS.some((d) => d.name === districtName) && districtName && (
                    <option value={districtName}>{districtName} (현재 위치)</option>
                  )}
                  {SEOUL_DISTRICTS.map((d) => (
                    <option key={d.name} value={d.name}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>

              <AddressSearchField
                id="report-address-input"
                label="상세 도로명 주소"
                required
                value={address}
                onChange={(val) => {
                  setHasEditedLocation(true);
                  setAddress(val);
                }}
                onOpenPostcode={() => setShowPostcodeModal(true)}
                helperRight={
                  <button
                    type="button"
                    onClick={async () => {
                      const q = address.trim();
                      if (!q) return;
                      try {
                        const coordParams = userLocation
                          ? `&lat=${userLocation.lat}&lng=${userLocation.lng}`
                          : '';
                        const res = await fetch(
                          `/api/search-place?query=${encodeURIComponent(q)}${coordParams}`,
                        );
                        const data = (await res.json()) as {
                          documents?: Array<{
                            placeName: string;
                            addressName: string;
                            lat: number;
                            lng: number;
                          }>;
                        };
                        const first = data.documents?.[0];
                        if (first) {
                          setHasEditedLocation(true);
                          setLat(first.lat);
                          setLng(first.lng);
                          const tokens = (first.addressName || first.placeName)
                            .split(' ')
                            .filter(Boolean);
                          if (tokens.length >= 2) {
                            setDistrictName(`${tokens[0]} ${tokens[1]}`);
                          }
                          showToast('입력한 주소의 지도 좌표를 맞췄습니다.', 'success');
                        } else {
                          showToast('해당 주소의 좌표를 찾지 못해 주소 검색을 이용해 주세요.', 'warning');
                        }
                      } catch {
                        showToast('좌표 조회에 실패했습니다.', 'warning');
                      }
                    }}
                    className="text-[11px] font-semibold text-[#136F78] hover:underline"
                  >
                    입력 주소 좌표 맞추기
                  </button>
                }
              />

              <button
                type="button"
                onClick={() => setShowLocationEditor(false)}
                className="w-full min-h-[44px] rounded-xl bg-[#136F78] text-white text-xs font-semibold"
              >
                위치 적용하기
              </button>
            </div>
          </div>
        )}
      </AnimatePresence>

      {/* AI 분석 -> 청소팀 모집 생성 모달 */}
      <AnimatePresence>
        {showRecruitForm && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 24 }}
              className="w-full max-w-md rounded-t-3xl sm:rounded-3xl bg-white p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900">청소팀 모집하기</h3>
                <button
                  type="button"
                  onClick={() => setShowRecruitForm(false)}
                  className="p-1 text-slate-500"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleCreateCleanupFromAi} className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">모집 제목</label>
                  <input
                    type="text"
                    required
                    value={recruitTitle}
                    onChange={(e) => setRecruitTitle(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl border border-[#E2E8F0] px-3 text-xs"
                  />
                </div>
                <AddressSearchField
                  id="recruit-address-input"
                  label="상세 도로명 주소"
                  required
                  value={address}
                  onChange={(val) => {
                    setHasEditedLocation(true);
                    setAddress(val);
                  }}
                  onOpenPostcode={() => setShowPostcodeModal(true)}
                />
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">모집 날짜</label>
                    <input
                      type="date"
                      required
                      value={recruitDate}
                      onChange={(e) => setRecruitDate(e.target.value)}
                      className="w-full min-h-[42px] rounded-xl border border-[#E2E8F0] px-3 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">집결 시간</label>
                    <input
                      type="time"
                      required
                      value={recruitTime}
                      onChange={(e) => setRecruitTime(e.target.value)}
                      className="w-full min-h-[42px] rounded-xl border border-[#E2E8F0] px-3 text-xs"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    모집 정원 ({recruitCapacity}명)
                  </label>
                  <input
                    type="range"
                    min={2}
                    max={15}
                    value={recruitCapacity}
                    onChange={(e) => setRecruitCapacity(Number(e.target.value))}
                    className="w-full accent-[#136F78]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">모집 안내</label>
                  <textarea
                    rows={3}
                    value={recruitDesc}
                    onChange={(e) => setRecruitDesc(e.target.value)}
                    placeholder="준비물(장갑/집게) 및 집결 위치를 알려주세요."
                    className="w-full rounded-xl border border-[#E2E8F0] p-3 text-xs"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full min-h-[46px] rounded-xl bg-[#136F78] text-white text-sm font-semibold"
                >
                  청소팀 모집 등록하기
                </button>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* 직접 청소하기 -> 청소 전·후 인증 모달 */}
      <AnimatePresence>
        {showCertModal && (
          <CleanupCertModal
            defaultAddress={address}
            defaultLat={lat}
            defaultLng={lng}
            initialBeforeImage={photoDataUrl}
            onClose={() => setShowCertModal(false)}
            onSubmitted={() => navigate('/profile')}
          />
        )}
      </AnimatePresence>

      {/* 카카오 우편번호 API 모달 */}
      <KakaoPostcodeModal
        isOpen={showPostcodeModal}
        onClose={() => setShowPostcodeModal(false)}
        title="제보 위치 우편번호 검색"
        onSelect={(sel: KakaoPostcodeSelection) => {
          setHasEditedLocation(true);
          setAddress(sel.address);
          if (sel.district) {
            setDistrictName(sel.district);
          }
          if (sel.lat !== null && sel.lng !== null) {
            setLat(sel.lat);
            setLng(sel.lng);
          }
          setShowLocationEditor(false);
          showToast('카카오 우편번호로 위치가 설정되었습니다.', 'success');
        }}
      />
    </div>
  );
}
