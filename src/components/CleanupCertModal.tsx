import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Loader2,
  LocateFixed,
  ShieldCheck,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { motion } from 'motion/react';
import React, { useState } from 'react';
import { AddressSearchField } from './AddressSearchField';
import { KakaoPostcodeModal, KakaoPostcodeSelection } from './KakaoPostcodeModal';
import { useAppState } from '../context/AppStateContext';
import { CleanupVerificationResult } from '../types/suhodae';
import {
  imageSourceToAiDataUrl,
  uploadImageOrCompactDataUrl,
  validateAndCompressImage,
} from '../utils/imageUpload';

interface CleanupCertModalProps {
  defaultAddress: string;
  defaultLat: number | null;
  defaultLng: number | null;
  eventId?: string;
  initialBeforeImage?: string;
  onClose: () => void;
  onSubmitted?: () => void;
}

export function CleanupCertModal({
  defaultAddress,
  defaultLat,
  defaultLng,
  eventId,
  initialBeforeImage,
  onClose,
  onSubmitted,
}: CleanupCertModalProps) {
  const {
    authUser,
    userLocation,
    currentAddress,
    isLocating,
    refreshLiveLocation,
    submitCleanupCertification,
    showToast,
  } = useAppState();
  const [address, setAddress] = useState(
    defaultAddress || (currentAddress !== '현재 위치 확인 중...' ? currentAddress : ''),
  );
  const [coords, setCoords] = useState<{ lat: number | null; lng: number | null }>({
    lat: defaultLat ?? userLocation?.lat ?? null,
    lng: defaultLng ?? userLocation?.lng ?? null,
  });
  const [beforeImage, setBeforeImage] = useState(initialBeforeImage || '');
  const [afterImage, setAfterImage] = useState('');
  const [description, setDescription] = useState('');
  const [stage, setStage] = useState<'idle' | 'verifying' | 'saving'>('idle');
  const [verificationResult, setVerificationResult] = useState<CleanupVerificationResult | null>(
    null,
  );
  const [verifyError, setVerifyError] = useState('');
  const [isPostcodeOpen, setIsPostcodeOpen] = useState(false);

  const handleFilePick = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'before' | 'after',
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const processed = await validateAndCompressImage(file);
      if (target === 'before') setBeforeImage(processed.dataUrl);
      else setAfterImage(processed.dataUrl);
      setVerificationResult(null);
      setVerifyError('');
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : '이미지 처리 실패', 'warning');
    }
    e.target.value = '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!beforeImage || !afterImage) {
      showToast('청소 전과 청소 후 사진을 모두 첨부해 주세요.', 'warning');
      return;
    }
    if (beforeImage === afterImage) {
      const msg = '청소 전과 청소 후 사진이 동일합니다. 청소 전·후를 각각 다르게 촬영해 주세요.';
      setVerifyError(msg);
      showToast(msg, 'warning');
      return;
    }
    if (coords.lat === null || coords.lng === null) {
      showToast('청소 위치 좌표가 아직 확인되지 않았습니다. 현위치 버튼을 눌러 주세요.', 'warning');
      return;
    }
    if (!authUser) return;

    setStage('verifying');
    setVerifyError('');
    setVerificationResult(null);

    try {
      const [beforeAiDataUrl, afterAiDataUrl, idToken] = await Promise.all([
        imageSourceToAiDataUrl(beforeImage, 720, 0.72),
        imageSourceToAiDataUrl(afterImage, 720, 0.72),
        authUser.getIdToken(),
      ]);

      const verifyRes = await fetch('/api/ai/verify-cleanup', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          beforeImageBase64: beforeAiDataUrl,
          afterImageBase64: afterAiDataUrl,
          beforeMimeType: 'image/jpeg',
          afterMimeType: 'image/jpeg',
          address: address.trim() || defaultAddress,
          description: description.trim(),
        }),
      });

      const rawText = await verifyRes.text();
      let payload: {
        verified?: boolean;
        result?: CleanupVerificationResult;
        error?: string;
      } | null = null;
      try {
        payload = JSON.parse(rawText) as {
          verified?: boolean;
          result?: CleanupVerificationResult;
          error?: string;
        };
      } catch {
        if (verifyRes.status === 413) {
          throw new Error('사진 용량이 너무 큽니다. 더 작은 사진으로 다시 시도해 주세요.');
        }
        if (verifyRes.status === 408 || verifyRes.status === 502 || verifyRes.status === 504) {
          throw new Error('AI 사진 검증 응답 시간이 초과되었습니다. 잠시 후 다시 시도해 주세요.');
        }
        throw new Error(
          `AI 사진 검증 서버 응답을 확인하지 못했습니다 (HTTP ${verifyRes.status}). 잠시 후 다시 시도해 주세요.`,
        );
      }

      if (!verifyRes.ok) {
        throw new Error(payload?.error || 'AI 청소 사진 검증에 실패했습니다.');
      }

      const aiResult = payload?.result;
      if (!payload?.verified || !aiResult?.approved) {
        if (aiResult) {
          setVerificationResult(aiResult);
        }
        const rejectMsg =
          aiResult?.reason ||
          '실제 빗물받이 청소 전·후 사진으로 확인되지 않아 인증이 반려되었습니다.';
        setVerifyError(rejectMsg);
        showToast('허위·부적합 사진으로 판별되어 인증이 반려되었습니다.', 'warning');
        return;
      }

      setVerificationResult(aiResult);
      setStage('saving');

      const ts = Date.now();
      const [beforeUrl, afterUrl] = await Promise.all([
        uploadImageOrCompactDataUrl(authUser.uid, 'certifications', `before-${ts}`, beforeImage),
        uploadImageOrCompactDataUrl(authUser.uid, 'certifications', `after-${ts}`, afterImage),
      ]);

      await submitCleanupCertification({
        eventId,
        address: address.trim() || defaultAddress,
        lat: coords.lat,
        lng: coords.lng,
        beforeImage: beforeUrl,
        afterImage: afterUrl,
        description:
          description.trim() || '빗물받이 이물질을 수거하고 배수구 주변을 정비했습니다.',
        aiVerification: aiResult,
      });
      onSubmitted?.();
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '청소 인증 처리 중 오류가 발생했습니다.';
      setVerifyError(msg);
      showToast(msg, 'warning');
    } finally {
      setStage('idle');
    }
  };

  const submitting = stage !== 'idle';
  const checklistItems = verificationResult
    ? [
        { label: '실제 야외 빗물받이', ok: verificationResult.bothAreRealOutdoorDrains },
        { label: '직접 촬영한 실사', ok: verificationResult.isAuthenticLivePhoto },
        { label: '전·후 동일 장소 일치', ok: verificationResult.isSameDrainLocation },
        { label: '중복·변형 사진 아님', ok: verificationResult.isDifferentPhotoNotDuplicate },
        { label: '실제 청소 개선 확인', ok: verificationResult.showsActualCleanupImprovement },
      ]
    : [];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="cert-modal-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 backdrop-blur-xs p-0 sm:p-4"
    >
      <motion.div
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 24 }}
        className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl border border-[#E2E8F0] p-5 max-h-[90dvh] overflow-y-auto shadow-2xl space-y-4"
      >
        <div className="flex items-center justify-between">
          <div>
            <h2 id="cert-modal-title" className="text-base font-bold text-slate-900">
              청소 전·후 인증 (+100P)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              청소 완료 사진 AI 정밀 검증 통과 시 100P가 즉시 적립됩니다.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-slate-100 flex items-center justify-center text-slate-500"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="rounded-xl bg-[#F0F9F8] border border-[#CBE4DE] px-3 py-2.5 flex items-start gap-2 text-[11px] text-[#0F5961] leading-relaxed">
          <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-[#136F78]" />
          <span>
            동일 장소의 빗물받이 여부, 실제 현장 촬영 여부, 청소 전·후 개선 상태를 AI가 자동 검증하며 허위·중복·무관 사진은 차단됩니다.
          </span>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <AddressSearchField
            id="cert-address"
            label="상세 도로명 주소"
            required
            value={address}
            onChange={(val) => setAddress(val)}
            onOpenPostcode={() => setIsPostcodeOpen(true)}
            disabled={submitting}
            helperRight={
              <button
                type="button"
                disabled={isLocating || submitting}
                onClick={async () => {
                  const res = await refreshLiveLocation();
                  if (res.ok && res.coords) {
                    setCoords(res.coords);
                    if (res.address && res.address !== '현재 위치 확인 중...') {
                      setAddress(res.address);
                    }
                    showToast(res.message, 'success');
                  } else {
                    showToast(res.message, 'warning');
                  }
                }}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#136F78] hover:text-[#0F5961] disabled:opacity-60"
              >
                {isLocating ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <LocateFixed className="w-3 h-3" />
                )}
                <span>현위치 맞추기</span>
              </button>
            }
          />

          <div className="grid grid-cols-2 gap-3">
            {/* 청소 전 사진 */}
            <div className="space-y-1.5">
              <span className="block text-xs font-semibold text-slate-700">청소 전 사진</span>
              <label className="relative block aspect-[4/3] rounded-2xl border-2 border-dashed border-slate-300 hover:border-[#136F78] bg-[#F8FAFC] overflow-hidden cursor-pointer">
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => void handleFilePick(e, 'before')}
                  disabled={submitting}
                  className="sr-only"
                />
                {beforeImage ? (
                  <img
                    src={beforeImage}
                    alt="청소 전 사진"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="h-full flex flex-col items-center justify-center text-slate-500 gap-1 p-2 text-center">
                    <Camera className="w-5 h-5" />
                    <span className="text-[11px] font-medium">청소 전 촬영/선택</span>
                  </div>
                )}
              </label>
            </div>

            {/* 청소 후 사진 */}
            <div className="space-y-1.5">
              <span className="block text-xs font-semibold text-slate-700">청소 후 사진</span>
              <label className="relative block aspect-[4/3] rounded-2xl border-2 border-dashed border-slate-300 hover:border-[#136F78] bg-[#F8FAFC] overflow-hidden cursor-pointer">
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => void handleFilePick(e, 'after')}
                  disabled={submitting}
                  className="sr-only"
                />
                {afterImage ? (
                  <img
                    src={afterImage}
                    alt="청소 후 사진"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="h-full flex flex-col items-center justify-center text-slate-500 gap-1 p-2 text-center">
                    <Upload className="w-5 h-5" />
                    <span className="text-[11px] font-medium">청소 후 촬영/선택</span>
                  </div>
                )}
              </label>
            </div>
          </div>

          {verificationResult && !verificationResult.approved && (
            <div className="rounded-2xl bg-red-50 border border-red-200 p-3.5 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-1.5 text-red-700 text-xs font-bold">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>AI 인증 반려 (포인트 미지급)</span>
                </div>
                <span className="text-[10px] font-semibold text-red-600 tabular-nums">
                  판정 신뢰도 {Math.round(verificationResult.confidence * 100)}%
                </span>
              </div>

              <p className="text-xs text-red-800 leading-relaxed font-medium">
                {verificationResult.reason}
              </p>

              <div className="grid grid-cols-1 gap-1 pt-1 border-t border-red-200/70">
                {checklistItems.map((item) => (
                  <div key={item.label} className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-700">{item.label}</span>
                    {item.ok ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        통과
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-red-600 font-semibold">
                        <XCircle className="w-3.5 h-3.5" />
                        미충족
                      </span>
                    )}
                  </div>
                ))}
              </div>

              {(verificationResult.beforeStateSummary || verificationResult.afterStateSummary) && (
                <div className="rounded-xl bg-white/80 border border-red-100 p-2.5 space-y-1 text-[11px] text-slate-600">
                  {verificationResult.beforeStateSummary && (
                    <p>
                      <strong className="text-slate-800">전 사진:</strong>{' '}
                      {verificationResult.beforeStateSummary}
                    </p>
                  )}
                  {verificationResult.afterStateSummary && (
                    <p>
                      <strong className="text-slate-800">후 사진:</strong>{' '}
                      {verificationResult.afterStateSummary}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {verifyError && !verificationResult && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2.5 text-xs text-amber-900 leading-relaxed flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
              <span>{verifyError}</span>
            </div>
          )}

          <div className="space-y-1">
            <label htmlFor="cert-desc" className="block text-xs font-semibold text-slate-700">
              활동 내용 설명
            </label>
            <textarea
              id="cert-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="수거한 쓰레기 종류와 청소 후 배수 상태를 간단히 남겨주세요."
              className="w-full rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs text-slate-900 focus:outline-none focus:border-[#136F78]"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[48px] rounded-2xl bg-[#136F78] hover:bg-[#0F5961] disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            {submitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <CheckCircle2 className="w-4.5 h-4.5" />
            )}
            <span>
              {stage === 'verifying'
                ? 'AI 청소 전·후 정밀 검증 중...'
                : stage === 'saving'
                  ? '인증 저장 및 +100P 지급 중...'
                  : 'AI 검증 후 청소 인증 (+100P)'}
            </span>
          </button>
        </form>
      </motion.div>

      <KakaoPostcodeModal
        isOpen={isPostcodeOpen}
        onClose={() => setIsPostcodeOpen(false)}
        title="청소 활동 위치 우편번호 검색"
        onSelect={(sel: KakaoPostcodeSelection) => {
          setAddress(sel.address);
          if (sel.lat !== null && sel.lng !== null) {
            setCoords({ lat: sel.lat, lng: sel.lng });
          }
          showToast('카카오 우편번호로 청소 위치가 설정되었습니다.', 'success');
        }}
      />
    </div>
  );
}
