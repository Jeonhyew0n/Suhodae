import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  increment,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  CleanupEvent,
  CleanupVerificationResult,
  CommunityCategory,
  CommunityPost,
  DrainStatus,
  GeminiAnalysisResult,
  GifticonCatalogItem,
  IncorrectInfoReport,
  NotificationType,
  PointBalance,
  UserProfile,
} from '../types/suhodae';
import { SEED_COMMUNITY_COMMENTS, SEED_COMMUNITY_POSTS } from '../data/seoulSeedData';

export const POINT_POLICY = {
  WELCOME_BONUS: 1000,
  REPORT_CREATE: 50,
  CLEANUP_CERT: 100,
  REVIEW_CREATE: 10,
} as const;

export function formatFirestoreTimestamp(value: unknown): string {
  if (!value) return '방금 전';
  if (typeof value === 'string') return value;
  if (value instanceof Timestamp) {
    const date = value.toDate();
    return date.toLocaleString('ko-KR', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  return '방금 전';
}

export function generateSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now()}-${rand}`;
}

export async function ensureUserInitialized(params: {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  defaultRegion?: string;
}): Promise<UserProfile> {
  const userRef = doc(db, 'users', params.uid);
  const balanceRef = doc(db, 'point_balances', params.uid);
  const welcomeTxId = `${params.uid}_welcome_signup`;
  const welcomeTxRef = doc(db, 'point_transactions', welcomeTxId);

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await runTransaction(db, async (tx) => {
        const currentUser = await tx.get(userRef);
        const currentBalance = await tx.get(balanceRef);
        const currentWelcomeTx = await tx.get(welcomeTxRef);

        if (!currentUser.exists()) {
          const safeEmail =
            (params.email || '').trim().slice(0, 200) || `${params.uid.slice(0, 16)}@suhodae.kr`;
          const safeDisplayName = (params.displayName || '').trim().slice(0, 40) || '수호대원';
          const safeRegion = (params.defaultRegion || '').trim().slice(0, 80);
          const safePhoto = (params.photoURL || '').trim().slice(0, 2000);
          tx.set(userRef, {
            uid: params.uid,
            email: safeEmail.length >= 3 ? safeEmail : `${params.uid.slice(0, 16)}@suhodae.kr`,
            displayName: safeDisplayName,
            ...(safePhoto ? { photoURL: safePhoto } : {}),
            region: safeRegion.length >= 2 ? safeRegion : '위치 미설정',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        if (!currentWelcomeTx.exists() && !currentBalance.exists()) {
          tx.set(balanceRef, {
            userId: params.uid,
            balance: POINT_POLICY.WELCOME_BONUS,
            totalEarned: POINT_POLICY.WELCOME_BONUS,
            totalSpent: 0,
            totalRevoked: 0,
            updatedAt: serverTimestamp(),
          });
          tx.set(welcomeTxRef, {
            transactionId: welcomeTxId,
            userId: params.uid,
            amount: POINT_POLICY.WELCOME_BONUS,
            transactionType: 'earn',
            category: 'welcome',
            relatedId: 'signup',
            description: '수호대 가입 축하 포인트',
            createdAt: serverTimestamp(),
          });
        }
      });

      const welcomeNotifId = generateSafeId('notif');
      await setDoc(doc(db, 'notifications', welcomeNotifId), {
        notificationId: welcomeNotifId,
        userId: params.uid,
        type: '포인트' as NotificationType,
        title: '가입 축하 포인트 지급 완료',
        content: '수호대 가입 환영 보너스 +1,000P가 지갑에 적립되었습니다.',
        relatedId: welcomeTxId,
        targetPath: '/profile',
        isRead: false,
        createdAt: serverTimestamp(),
      });
    }

    try {
      await syncPointBalanceTo3000(params.uid);
    } catch {
      // Non-fatal test point adjustment
    }

    const latest = await getDoc(userRef);
    const data = latest.data();
    return {
      uid: params.uid,
      email: (data?.email as string) || params.email,
      displayName: (data?.displayName as string) || params.displayName,
      photoURL: data?.photoURL as string | undefined,
      region: (data?.region as string) || '위치 미설정',
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${params.uid}`);
  }
}

async function syncPointBalanceTo3000(uid: string): Promise<void> {
  const TARGET_BALANCE = 3000;
  const localFlagKey = `suhodae_point_target_3000_${uid}`;
  try {
    if (typeof window !== 'undefined' && window.localStorage.getItem(localFlagKey) === '1') {
      return;
    }
  } catch {
    // ignore storage access errors
  }

  const balanceRef = doc(db, 'point_balances', uid);
  const revokeTxId = `${uid}_other_adjust_target_3000`;
  const earnTxId = `${uid}_welcome_adjust_target_3000`;
  const revokeTxRef = doc(db, 'point_transactions', revokeTxId);
  const earnTxRef = doc(db, 'point_transactions', earnTxId);

  for (let stepIdx = 0; stepIdx < 6; stepIdx += 1) {
    const stepRelatedId =
      stepIdx === 0 ? 'adjust_target_3000' : `adjust_target_3000_${stepIdx + 1}`;
    const stepRevokeId = `${uid}_other_${stepRelatedId}`;
    const stepEarnId = `${uid}_welcome_${stepRelatedId}`;
    const stepRevokeRef = doc(db, 'point_transactions', stepRevokeId);
    const stepEarnRef = doc(db, 'point_transactions', stepEarnId);
    let done = false;

    await runTransaction(db, async (tx) => {
      const balSnap = await tx.get(balanceRef);
      if (!balSnap.exists()) {
        done = true;
        return;
      }

      const existingRevoke = await tx.get(revokeTxRef);
      const existingEarn = await tx.get(earnTxRef);
      const stepRevokeSnap = stepIdx === 0 ? existingRevoke : await tx.get(stepRevokeRef);
      const stepEarnSnap = stepIdx === 0 ? existingEarn : await tx.get(stepEarnRef);

      if (stepIdx === 0 && (existingRevoke.exists() || existingEarn.exists())) {
        done = true;
        return;
      }
      if (stepIdx > 0 && (stepRevokeSnap.exists() || stepEarnSnap.exists())) {
        done = true;
        return;
      }

      const bal = balSnap.data() as PointBalance;
      const totalEarned = Number(bal.totalEarned) || 0;
      const totalSpent = Number(bal.totalSpent) || 0;
      const totalRevoked = Number(bal.totalRevoked) || 0;
      const currentBalance = totalEarned - totalSpent - totalRevoked;

      if (currentBalance === TARGET_BALANCE || currentBalance < 0) {
        done = true;
        return;
      }

      if (currentBalance > TARGET_BALANCE) {
        const diff = currentBalance - TARGET_BALANCE;
        const chunk = Math.min(diff, 1000, currentBalance);
        if (chunk <= 0) {
          done = true;
          return;
        }
        const nextRevoked = totalRevoked + chunk;
        const nextBalance = totalEarned - totalSpent - nextRevoked;

        tx.update(balanceRef, {
          balance: nextBalance,
          totalEarned,
          totalSpent,
          totalRevoked: nextRevoked,
          updatedAt: serverTimestamp(),
        });

        tx.set(stepRevokeRef, {
          transactionId: stepRevokeId,
          userId: uid,
          amount: chunk,
          transactionType: 'revoke',
          category: 'other',
          relatedId: stepRelatedId,
          description: '테스트용 보유 포인트 3,000P 조정',
          createdAt: serverTimestamp(),
        });

        if (nextBalance <= TARGET_BALANCE) {
          done = true;
        }
      } else {
        const needed = TARGET_BALANCE - currentBalance;
        const chunk = Math.min(needed, 1000);
        if (chunk <= 0) {
          done = true;
          return;
        }
        const nextEarned = totalEarned + chunk;
        const nextBalance = nextEarned - totalSpent - totalRevoked;

        tx.update(balanceRef, {
          balance: nextBalance,
          totalEarned: nextEarned,
          totalSpent,
          totalRevoked,
          updatedAt: serverTimestamp(),
        });

        tx.set(stepEarnRef, {
          transactionId: stepEarnId,
          userId: uid,
          amount: chunk,
          transactionType: 'earn',
          category: 'welcome',
          relatedId: stepRelatedId,
          description: '테스트용 보유 포인트 3,000P 충전',
          createdAt: serverTimestamp(),
        });

        if (nextBalance >= TARGET_BALANCE) {
          done = true;
        }
      }
    });

    if (done) break;
  }

  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(localFlagKey, '1');
    }
  } catch {
    // ignore storage access errors
  }
}

export async function updateUserProfileDoc(
  uid: string,
  updates: { displayName: string; region: string; photoURL?: string },
): Promise<void> {
  try {
    const safeDisplayName = (updates.displayName || '').trim().slice(0, 40) || '수호대원';
    const rawRegion = (updates.region || '').trim().slice(0, 80);
    const safeRegion = rawRegion.length >= 2 ? rawRegion : '위치 미설정';
    const payload: Record<string, unknown> = {
      displayName: safeDisplayName,
      region: safeRegion,
      updatedAt: serverTimestamp(),
    };
    if (updates.photoURL !== undefined) {
      const safePhoto = updates.photoURL.trim();
      if (safePhoto.length <= 2000) {
        payload.photoURL = safePhoto;
      }
    }
    await updateDoc(doc(db, 'users', uid), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

/**
 * Atomic idempotent point payout. Guarantees duplicate payouts for the same
 * (uid, category, relatedId) cannot happen even under concurrent retries.
 */
export async function awardPointsIdempotent(params: {
  uid: string;
  category: 'report' | 'cleaning' | 'review' | 'other';
  relatedId: string;
  amount: number;
  description: string;
}): Promise<{ awarded: boolean; newBalance: number }> {
  const txId = `${params.uid}_${params.category}_${params.relatedId}`;
  const txRef = doc(db, 'point_transactions', txId);
  const balanceRef = doc(db, 'point_balances', params.uid);

  try {
    return await runTransaction(db, async (tx) => {
      const existingTx = await tx.get(txRef);
      const balanceSnap = await tx.get(balanceRef);
      const balData = balanceSnap.exists()
        ? (balanceSnap.data() as PointBalance)
        : {
            userId: params.uid,
            balance: 0,
            totalEarned: 0,
            totalSpent: 0,
            totalRevoked: 0,
          };

      if (existingTx.exists()) {
        return { awarded: false, newBalance: balData.balance };
      }

      const nextEarned = balData.totalEarned + params.amount;
      const nextBalance = nextEarned - balData.totalSpent - balData.totalRevoked;

      tx.set(balanceRef, {
        userId: params.uid,
        balance: nextBalance,
        totalEarned: nextEarned,
        totalSpent: balData.totalSpent,
        totalRevoked: balData.totalRevoked,
        updatedAt: serverTimestamp(),
      });

      tx.set(txRef, {
        transactionId: txId,
        userId: params.uid,
        amount: params.amount,
        transactionType: 'earn',
        category: params.category,
        relatedId: params.relatedId,
        description: params.description.slice(0, 200),
        createdAt: serverTimestamp(),
      });

      return { awarded: true, newBalance: nextBalance };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `point_transactions/${txId}`);
  }
}

/**
 * Atomic point revocation when a user deletes a report/certification.
 * Original earn ledger record is preserved; a separate 'revoke' entry is appended.
 */
export async function revokePointsForDeletedItem(params: {
  uid: string;
  category: 'report' | 'cleaning' | 'review';
  relatedId: string;
  amount: number;
  description: string;
}): Promise<void> {
  const earnTxId = `${params.uid}_${params.category}_${params.relatedId}`;
  const revokeTxId = `${params.uid}_revoke_${params.category}_${params.relatedId}`;
  const earnTxRef = doc(db, 'point_transactions', earnTxId);
  const revokeTxRef = doc(db, 'point_transactions', revokeTxId);
  const balanceRef = doc(db, 'point_balances', params.uid);

  try {
    await runTransaction(db, async (tx) => {
      const earnSnap = await tx.get(earnTxRef);
      const revokeSnap = await tx.get(revokeTxRef);
      const balSnap = await tx.get(balanceRef);

      if (!earnSnap.exists() || revokeSnap.exists() || !balSnap.exists()) {
        return;
      }

      const bal = balSnap.data() as PointBalance;
      const effectiveRevoke = Math.min(params.amount, bal.balance);
      if (effectiveRevoke <= 0) return;

      const nextRevoked = bal.totalRevoked + effectiveRevoke;
      const nextBalance = bal.totalEarned - bal.totalSpent - nextRevoked;

      tx.set(balanceRef, {
        userId: params.uid,
        balance: Math.max(0, nextBalance),
        totalEarned: bal.totalEarned,
        totalSpent: bal.totalSpent,
        totalRevoked: nextRevoked,
        updatedAt: serverTimestamp(),
      });

      tx.set(revokeTxRef, {
        transactionId: revokeTxId,
        userId: params.uid,
        amount: effectiveRevoke,
        transactionType: 'revoke',
        category: params.category,
        relatedId: params.relatedId,
        description: params.description.slice(0, 200),
        createdAt: serverTimestamp(),
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `point_transactions/${revokeTxId}`);
  }
}

export async function redeemGifticonTransaction(params: {
  uid: string;
  item: GifticonCatalogItem;
}): Promise<{ gifticonId: string; barcode: string; pin: string; expireDate: string }> {
  const gifticonId = generateSafeId('gift');
  const txId = `${params.uid}_gifticon_${gifticonId}`;
  const balanceRef = doc(db, 'point_balances', params.uid);
  const txRef = doc(db, 'point_transactions', txId);
  const giftRef = doc(db, 'purchased_gifticons', gifticonId);

  const barcode = Array.from({ length: 12 }, () => Math.floor(Math.random() * 10)).join('');
  const pin = [
    Math.floor(1000 + Math.random() * 9000),
    Math.floor(1000 + Math.random() * 9000),
    Math.floor(1000 + Math.random() * 9000),
  ].join('-');
  const exp = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);
  const expireDate = `${exp.getFullYear()}.${String(exp.getMonth() + 1).padStart(2, '0')}.${String(exp.getDate()).padStart(2, '0')}`;

  try {
    await runTransaction(db, async (tx) => {
      const balSnap = await tx.get(balanceRef);
      if (!balSnap.exists()) {
        throw new Error('포인트 잔액 정보를 찾을 수 없습니다.');
      }
      const bal = balSnap.data() as PointBalance;
      if (bal.balance < params.item.price) {
        throw new Error(`포인트가 부족합니다. (현재 ${bal.balance.toLocaleString()}P)`);
      }

      const nextSpent = bal.totalSpent + params.item.price;
      const nextBalance = bal.totalEarned - nextSpent - bal.totalRevoked;

      tx.set(balanceRef, {
        userId: params.uid,
        balance: nextBalance,
        totalEarned: bal.totalEarned,
        totalSpent: nextSpent,
        totalRevoked: bal.totalRevoked,
        updatedAt: serverTimestamp(),
      });

      tx.set(txRef, {
        transactionId: txId,
        userId: params.uid,
        amount: params.item.price,
        transactionType: 'spend',
        category: 'gifticon',
        relatedId: gifticonId,
        description: `${params.item.brand} ${params.item.name} 교환`,
        createdAt: serverTimestamp(),
      });

      tx.set(giftRef, {
        gifticonId,
        userId: params.uid,
        itemId: params.item.id,
        itemName: params.item.name,
        brand: params.item.brand,
        price: params.item.price,
        barcode,
        pin,
        expireDate,
        isUsed: false,
        createdAt: serverTimestamp(),
      });
    });

    return { gifticonId, barcode, pin, expireDate };
  } catch (err) {
    if (err instanceof Error && err.message.includes('포인트가 부족')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `purchased_gifticons/${gifticonId}`);
  }
}

export async function markGifticonUsed(gifticonId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'purchased_gifticons', gifticonId), {
      isUsed: true,
      usedAt: new Date().toLocaleDateString('ko-KR'),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `purchased_gifticons/${gifticonId}`);
  }
}

export async function createDrainReportDoc(params: {
  uid: string;
  authorName: string;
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
}): Promise<{ reportId: string; manageNo: string; pointsAwarded: number }> {
  const reportId = generateSafeId('rep');
  const manageNo = `SH-${new Date().getFullYear()}-${String(Math.floor(1000 + Math.random() * 9000))}`;

  const safeAuthorName = (params.authorName || '').trim().slice(0, 40) || '수호대원';
  const rawDistrict = (params.district || '').trim().slice(0, 60);
  const safeDistrict = rawDistrict.length >= 2 ? rawDistrict : '서울특별시';
  const rawAddress = (params.address || '').trim().slice(0, 200);
  const safeAddress = rawAddress.length >= 2 ? rawAddress : safeDistrict;
  const isFloodReport =
    params.reportCategory === 'flood' || params.reportType.includes('침수');
  const rawName = (params.name || '').trim().slice(0, 120);
  const safeName =
    rawName.length >= 2
      ? rawName
      : `${safeAddress.slice(0, 40)} ${isFloodReport ? '침수 제보' : '빗물받이'}`;
  const safeReportType = (params.reportType || '').trim().slice(0, 40) || '기타';
  const safeDescription = (params.description || '').trim().slice(0, 500);

  const safeImageUrl =
    params.imageURL && params.imageURL.length <= 350000 ? params.imageURL : '';

  try {
    await setDoc(doc(db, 'drain_reports', reportId), {
      reportId,
      userId: params.uid,
      authorName: safeAuthorName,
      manageNo,
      name: safeName,
      district: safeDistrict,
      address: safeAddress,
      lat: params.lat,
      lng: params.lng,
      status: params.status,
      reportType: safeReportType,
      situations: params.situations.slice(0, 10),
      description: safeDescription,
      ...(safeImageUrl ? { imageURL: safeImageUrl } : {}),
      ...(params.extraImages && params.extraImages.length > 0
        ? { extraImages: params.extraImages.filter((x) => x.length <= 350000).slice(0, 4) }
        : {}),
      ...(params.aiAnalysis ? { aiAnalysis: params.aiAnalysis } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await awardPointsIdempotent({
      uid: params.uid,
      category: 'report',
      relatedId: reportId,
      amount: POINT_POLICY.REPORT_CREATE,
      description: `${isFloodReport ? '침수 제보' : '빗물받이 제보'} (${safeAddress.slice(0, 40)})`,
    });

    try {
      const notifId = generateSafeId('notif');
      await setDoc(doc(db, 'notifications', notifId), {
        notificationId: notifId,
        userId: params.uid,
        type: (isFloodReport ? '침수 위험' : '빗물받이 제보') as NotificationType,
        title: (isFloodReport ? '침수 제보 접수 완료 (+50P)' : '빗물받이 제보 접수 완료 (+50P)').slice(0, 100),
        content: (isFloodReport
          ? `${safeAddress} 침수 제보가 침수 위험 지도에 실시간 반영되었습니다.`
          : `${safeAddress} 제보가 빗물받이 지도에 실시간 반영되었습니다.`
        ).slice(0, 300),
        relatedId: reportId,
        targetPath: (isFloodReport
          ? `/map?mode=emergency&tab=report&focusDrainId=${encodeURIComponent(reportId)}&lat=${params.lat}&lng=${params.lng}`
          : `/map?mode=normal&tab=drain&focusDrainId=${encodeURIComponent(reportId)}&lat=${params.lat}&lng=${params.lng}`
        ).slice(0, 120),
        isRead: false,
        createdAt: serverTimestamp(),
      });
    } catch {
      // Ignore secondary notification failure after report & points succeeded
    }

    return { reportId, manageNo, pointsAwarded: POINT_POLICY.REPORT_CREATE };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `drain_reports/${reportId}`);
  }
}

export async function updateDrainReportDoc(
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
): Promise<void> {
  try {
    const safeName = (updates.name || '').trim().slice(0, 120);
    const safeAddress = (updates.address || '').trim().slice(0, 200);
    const safeDescription = (updates.description || '').trim().slice(0, 500);
    const payload: Record<string, unknown> = {
      name: safeName.length >= 2 ? safeName : '시민 제보',
      address: safeAddress.length >= 2 ? safeAddress : '서울특별시',
      status: updates.status,
      description: safeDescription,
      updatedAt: serverTimestamp(),
    };
    if (updates.district !== undefined) {
      const safeDistrict = updates.district.trim().slice(0, 60);
      payload.district = safeDistrict.length >= 2 ? safeDistrict : '서울특별시';
    }
    if (typeof updates.lat === 'number' && Number.isFinite(updates.lat)) {
      payload.lat = updates.lat;
    }
    if (typeof updates.lng === 'number' && Number.isFinite(updates.lng)) {
      payload.lng = updates.lng;
    }
    if (updates.reportType !== undefined) {
      const safeReportType = updates.reportType.trim().slice(0, 40);
      payload.reportType = safeReportType || '기타';
    }
    if (updates.situations !== undefined) {
      payload.situations = updates.situations.slice(0, 10);
    }
    if (updates.imageURL !== undefined) {
      payload.imageURL = updates.imageURL.slice(0, 350000);
    }
    if (updates.extraImages !== undefined) {
      payload.extraImages = updates.extraImages.slice(0, 4);
    }
    if (updates.aiAnalysis !== undefined) {
      payload.aiAnalysis = updates.aiAnalysis;
    }
    await updateDoc(doc(db, 'drain_reports', reportId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `drain_reports/${reportId}`);
  }
}

export async function deleteDrainReportDoc(uid: string, reportId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'drain_reports', reportId));
    await revokePointsForDeletedItem({
      uid,
      category: 'report',
      relatedId: reportId,
      amount: POINT_POLICY.REPORT_CREATE,
      description: '제보 삭제로 인한 지급 포인트 회수',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `drain_reports/${reportId}`);
  }
}

export async function createReviewDoc(params: {
  uid: string;
  authorName: string;
  facilityId: string;
  rating: number;
  content: string;
  checks: string[];
}): Promise<string> {
  const safeContent = (params.content || '').trim().slice(0, 400);
  if (!safeContent) {
    throw new Error('리뷰 내용을 입력해 주세요.');
  }
  const safeRating = Math.min(5, Math.max(1, Math.round(Number(params.rating) || 5)));
  const reviewId = generateSafeId('rev');
  try {
    await setDoc(doc(db, 'reviews', reviewId), {
      reviewId,
      facilityId: params.facilityId,
      userId: params.uid,
      authorName: (params.authorName || '').trim().slice(0, 40) || '수호대원',
      rating: safeRating,
      content: safeContent,
      checks: params.checks.slice(0, 8),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await awardPointsIdempotent({
      uid: params.uid,
      category: 'review',
      relatedId: reviewId,
      amount: POINT_POLICY.REVIEW_CREATE,
      description: '빗물받이 현장 점검 리뷰 작성',
    });
    return reviewId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `reviews/${reviewId}`);
  }
}

export async function updateReviewDoc(
  reviewId: string,
  updates: { rating: number; content: string; checks: string[] },
): Promise<void> {
  const safeContent = (updates.content || '').trim().slice(0, 400);
  if (!safeContent) {
    throw new Error('리뷰 내용을 입력해 주세요.');
  }
  const safeRating = Math.min(5, Math.max(1, Math.round(Number(updates.rating) || 5)));
  try {
    await updateDoc(doc(db, 'reviews', reviewId), {
      rating: safeRating,
      content: safeContent,
      checks: updates.checks.slice(0, 8),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `reviews/${reviewId}`);
  }
}

export async function deleteReviewDoc(uid: string, reviewId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'reviews', reviewId));
    await revokePointsForDeletedItem({
      uid,
      category: 'review',
      relatedId: reviewId,
      amount: POINT_POLICY.REVIEW_CREATE,
      description: '리뷰 삭제로 인한 지급 포인트 회수',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `reviews/${reviewId}`);
  }
}

export async function toggleFavoriteDoc(params: {
  uid: string;
  facilityId: string;
  name: string;
  address: string;
  currentlyFavorited: boolean;
}): Promise<void> {
  const favoriteId = `${params.uid}_${params.facilityId}`;
  const favRef = doc(db, 'favorites', favoriteId);
  try {
    if (params.currentlyFavorited) {
      await deleteDoc(favRef);
    } else {
      await setDoc(favRef, {
        favoriteId,
        userId: params.uid,
        facilityId: params.facilityId,
        name: params.name.slice(0, 120),
        address: params.address.slice(0, 200),
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `favorites/${favoriteId}`);
  }
}

export async function createIncorrectReportDoc(params: {
  uid: string;
  facilityId: string;
  reportType: IncorrectInfoReport['reportType'];
  reason: string;
}): Promise<string> {
  const safeReason = (params.reason || '').trim().slice(0, 400);
  if (!safeReason) {
    throw new Error('수정 요청 사유를 입력해 주세요.');
  }
  const reportId = generateSafeId('inc');
  try {
    await setDoc(doc(db, 'incorrect_reports', reportId), {
      reportId,
      facilityId: params.facilityId,
      userId: params.uid,
      reportType: params.reportType,
      reason: safeReason,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return reportId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `incorrect_reports/${reportId}`);
  }
}

export async function updateIncorrectReportDoc(
  reportId: string,
  reportType: IncorrectInfoReport['reportType'],
  reason: string,
): Promise<void> {
  const safeReason = (reason || '').trim().slice(0, 400);
  if (!safeReason) {
    throw new Error('수정 요청 사유를 입력해 주세요.');
  }
  try {
    await updateDoc(doc(db, 'incorrect_reports', reportId), {
      reportType,
      reason: safeReason,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `incorrect_reports/${reportId}`);
  }
}

export async function deleteIncorrectReportDoc(reportId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'incorrect_reports', reportId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `incorrect_reports/${reportId}`);
  }
}

export function normalizeCleanupParticipants(input: {
  userId?: string;
  authorName?: string;
  participantIds?: string[];
  participantNames?: string[];
}): { participantIds: string[]; participantNames: string[] } {
  const rawIds = Array.isArray(input.participantIds) ? [...input.participantIds] : [];
  const rawNames = Array.isArray(input.participantNames) ? [...input.participantNames] : [];

  const ids: string[] = [];
  const names: string[] = [];
  const safeAuthorName = (input.authorName || '').trim().slice(0, 40) || '수호대원';

  for (let i = 0; i < rawIds.length; i += 1) {
    const id = rawIds[i];
    if (!id || ids.includes(id)) continue;
    ids.push(id);
    const candidateName = (rawNames[i] || '').trim();
    names.push(candidateName || (id === input.userId ? safeAuthorName : '수호대원'));
  }

  if (input.userId && !ids.includes(input.userId)) {
    ids.unshift(input.userId);
    names.unshift(safeAuthorName);
  }

  return { participantIds: ids, participantNames: names };
}

export async function createCleanupEventAndPost(params: {
  uid: string;
  authorName: string;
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
}): Promise<{ eventId: string; postId: string }> {
  const eventId = generateSafeId('evt');
  const postId = generateSafeId('post');

  const safeAuthorName = (params.authorName || '').trim().slice(0, 40) || '수호대원';
  const safeTitle = (params.title || '').trim().slice(0, 120);
  const safeTitleFinal = safeTitle.length >= 2 ? safeTitle : '빗물받이 청소팀 모집';
  const safeDistrict = (params.district || '').trim().slice(0, 60);
  const safeDistrictFinal = safeDistrict.length >= 2 ? safeDistrict : '서울특별시';
  const safeAddress = (params.address || '').trim().slice(0, 200);
  const safeAddressFinal = safeAddress.length >= 2 ? safeAddress : safeDistrictFinal;
  const safeDescription = (params.description || '').trim().slice(0, 600);
  const safeContent = (params.description || '').trim().slice(0, 1000) || safeTitleFinal;

  const safeDate = (params.date || '').trim().slice(0, 30);
  const safeTime = (params.time || '').trim().slice(0, 20);
  const safeImageUrl =
    params.imageURL && params.imageURL.length <= 350000 ? params.imageURL : undefined;

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'cleanup_events', eventId), {
      eventId,
      userId: params.uid,
      authorName: safeAuthorName,
      title: safeTitleFinal,
      district: safeDistrictFinal,
      address: safeAddressFinal,
      lat: params.lat,
      lng: params.lng,
      date: safeDate,
      time: safeTime,
      capacity: Math.max(2, Math.min(20, params.capacity)),
      participantIds: [params.uid],
      participantNames: [safeAuthorName],
      description: safeDescription,
      ...(safeImageUrl ? { imageURL: safeImageUrl } : {}),
      riskLevel: params.riskLevel,
      status: 'recruiting',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'community_posts', postId), {
      postId,
      userId: params.uid,
      authorName: safeAuthorName,
      category: '청소팀 모집' as CommunityCategory,
      title: safeTitleFinal,
      content: safeContent,
      location: safeAddressFinal,
      ...(safeImageUrl ? { imageURL: safeImageUrl } : {}),
      linkedEventId: eventId,
      likedBy: [],
      likesCount: 0,
      commentCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();

    try {
      const notifId = generateSafeId('notif');
      await setDoc(doc(db, 'notifications', notifId), {
        notificationId: notifId,
        userId: params.uid,
        type: '청소팀 모집' as NotificationType,
        title: '청소팀 모집 글이 등록되었습니다',
        content: `${safeTitleFinal} (${safeDate} ${safeTime}) 모집이 시작되었습니다.`.slice(0, 300),
        relatedId: eventId,
        targetPath: `/cleanup/${eventId}`,
        isRead: false,
        createdAt: serverTimestamp(),
      });
    } catch {
      // Ignore secondary notification failure after primary event creation succeeded
    }

    return { eventId, postId };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `cleanup_events/${eventId}`);
  }
}

export async function toggleJoinCleanupEvent(params: {
  eventId: string;
  uid: string;
  displayName: string;
  initialEvent?: CleanupEvent;
}): Promise<{ joined: boolean; participantCount: number; capacity: number }> {
  const eventRef = doc(db, 'cleanup_events', params.eventId);
  const safeDisplayName = (params.displayName || '').trim().slice(0, 40) || '수호대원';

  let txResult: { joined: boolean; participantCount: number; capacity: number; title: string; date: string; time: string };
  try {
    txResult = await runTransaction(db, async (tx) => {
      const snap = await tx.get(eventRef);
      if (!snap.exists()) {
        const seed = params.initialEvent;
        if (!seed) {
          throw new Error('청소팀 모집 정보를 찾을 수 없습니다.');
        }

        const capacity = Math.max(2, Math.min(20, Number(seed.capacity) || 5));
        const normalized = normalizeCleanupParticipants({
          userId: seed.userId,
          authorName: seed.authorName,
          participantIds: seed.participantIds,
          participantNames: seed.participantNames,
        });
        const ids = normalized.participantIds;
        const names = normalized.participantNames;

        if (!ids.includes(params.uid)) {
          if (ids.length >= capacity) {
            throw new Error('모집 인원이 마감되었습니다.');
          }
          ids.push(params.uid);
          names.push(safeDisplayName);
        }

        const safeAuthorName = (seed.authorName || '').trim().slice(0, 40) || safeDisplayName;
        const rawSeedTitle = (seed.title || '').trim().slice(0, 120);
        const safeTitle = rawSeedTitle.length >= 2 ? rawSeedTitle : '빗물받이 청소팀';
        const rawSeedDistrict = (seed.district || '').trim().slice(0, 60);
        const safeDistrict = rawSeedDistrict.length >= 2 ? rawSeedDistrict : '서울특별시 강남구';
        const rawSeedAddress = (seed.address || '').trim().slice(0, 200);
        const safeAddress = rawSeedAddress.length >= 2 ? rawSeedAddress : safeDistrict;
        const safeSeedImage =
          seed.imageURL && seed.imageURL.length <= 350000 ? seed.imageURL : undefined;
        const nextStatus: CleanupEvent['status'] = ids.length >= capacity ? 'full' : 'recruiting';

        tx.set(eventRef, {
          eventId: params.eventId,
          userId: params.uid,
          authorName: safeAuthorName,
          title: safeTitle,
          district: safeDistrict,
          address: safeAddress,
          lat: Number(seed.lat) || 37.498,
          lng: Number(seed.lng) || 127.027,
          date: (seed.date || '').slice(0, 30),
          time: (seed.time || '').slice(0, 20),
          capacity,
          participantIds: ids.slice(0, 20),
          participantNames: names.slice(0, 20),
          description: (seed.description || '').slice(0, 600),
          ...(safeSeedImage ? { imageURL: safeSeedImage } : {}),
          riskLevel: seed.riskLevel || '주의',
          status: nextStatus,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        return {
          joined: true,
          participantCount: ids.length,
          capacity,
          title: safeTitle,
          date: seed.date || '',
          time: seed.time || '',
        };
      }

      const data = snap.data();
      if (data.status === 'completed') {
        throw new Error('이미 완료된 청소팀 모집입니다.');
      }

      const normalized = normalizeCleanupParticipants({
        userId: data.userId as string | undefined,
        authorName: data.authorName as string | undefined,
        participantIds: Array.isArray(data.participantIds) ? (data.participantIds as string[]) : [],
        participantNames: Array.isArray(data.participantNames)
          ? (data.participantNames as string[])
          : [],
      });
      const ids = normalized.participantIds;
      const names = normalized.participantNames;
      const capacity = Math.max(2, Math.min(20, Number(data.capacity) || 5));
      const alreadyJoined = ids.includes(params.uid);

      if (alreadyJoined && data.userId === params.uid) {
        throw new Error('모집 작성자(글쓴이)는 기본 참여 인원으로 유지됩니다.');
      }

      if (alreadyJoined) {
        const idx = ids.indexOf(params.uid);
        if (idx !== -1) {
          ids.splice(idx, 1);
          if (idx < names.length) {
            names.splice(idx, 1);
          }
        }
      } else {
        if (ids.length >= capacity) {
          throw new Error('모집 인원이 마감되었습니다.');
        }
        ids.push(params.uid);
        names.push(safeDisplayName);
      }

      const nextStatus: CleanupEvent['status'] = ids.length >= capacity ? 'full' : 'recruiting';
      tx.update(eventRef, {
        participantIds: ids,
        participantNames: names,
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });

      return {
        joined: !alreadyJoined,
        participantCount: ids.length,
        capacity,
        title: (data.title as string) || '빗물받이 청소팀',
        date: (data.date as string) || '',
        time: (data.time as string) || '',
      };
    });
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('모집 인원이') ||
        err.message.includes('찾을 수 없습니다') ||
        err.message.includes('이미 완료된') ||
        err.message.includes('모집 작성자'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `cleanup_events/${params.eventId}`);
  }

  // Confirm server-side persistence directly against Firestore
  try {
    const confirmedSnap = await getDocFromServer(eventRef);
    if (!confirmedSnap.exists()) {
      throw new Error('서버 저장 확인에 실패했습니다.');
    }
    const confirmedIds = Array.isArray(confirmedSnap.data().participantIds)
      ? (confirmedSnap.data().participantIds as string[])
      : [];
    const serverJoined = confirmedIds.includes(params.uid);
    if (serverJoined !== txResult.joined) {
      throw new Error('참여 상태가 서버와 일치하지 않습니다. 다시 시도해 주세요.');
    }

    if (txResult.joined) {
      try {
        const notifId = generateSafeId('notif');
        await setDoc(doc(db, 'notifications', notifId), {
          notificationId: notifId,
          userId: params.uid,
          type: '청소팀 모집' as NotificationType,
          title: '청소팀 참여 신청 완료',
          content: `${txResult.title} (${txResult.date} ${txResult.time}) 참여 신청이 확정되었습니다.`.slice(0, 300),
          relatedId: params.eventId,
          targetPath: `/cleanup/${params.eventId}`,
          isRead: false,
          createdAt: serverTimestamp(),
        });
      } catch {
        // Ignore secondary notification failure after primary join succeeded
      }
    }

    return {
      joined: serverJoined,
      participantCount: confirmedIds.length,
      capacity: txResult.capacity,
    };
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message.includes('서버 저장') || err.message.includes('참여 상태가'))
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.GET, `cleanup_events/${params.eventId}`);
  }
}

export async function updateCleanupEventDoc(
  eventId: string,
  updates: {
    title: string;
    date: string;
    time: string;
    capacity: number;
    description: string;
  },
): Promise<void> {
  const safeTitle = (updates.title || '').trim().slice(0, 120);
  if (safeTitle.length < 2) {
    throw new Error('모집 제목은 2자 이상 입력해 주세요.');
  }
  try {
    await updateDoc(doc(db, 'cleanup_events', eventId), {
      title: safeTitle,
      date: (updates.date || '').trim().slice(0, 30),
      time: (updates.time || '').trim().slice(0, 20),
      capacity: Math.max(2, Math.min(20, Number(updates.capacity) || 5)),
      description: (updates.description || '').trim().slice(0, 600),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `cleanup_events/${eventId}`);
  }
}

export async function deleteCleanupEventDoc(eventId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'cleanup_events', eventId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `cleanup_events/${eventId}`);
  }
}

export async function createCleanupCertificationDoc(params: {
  uid: string;
  authorName: string;
  eventId?: string;
  address: string;
  lat: number;
  lng: number;
  beforeImage: string;
  afterImage: string;
  description: string;
  aiVerification: CleanupVerificationResult;
}): Promise<{ certificationId: string; pointsAwarded: number }> {
  if (!params.aiVerification?.approved) {
    throw new Error('AI 청소 전·후 사진 인증을 통과해야 포인트를 적립할 수 있습니다.');
  }

  const certificationId = generateSafeId('cert');
  const safeAuthorName = (params.authorName || '').trim().slice(0, 40) || '수호대원';
  const rawAddress = (params.address || '').trim().slice(0, 200);
  const safeAddress = rawAddress.length >= 2 ? rawAddress : '서울특별시';
  const safeBeforeImage = params.beforeImage.slice(0, 350000);
  const safeAfterImage = params.afterImage.slice(0, 350000);

  try {
    await setDoc(doc(db, 'cleanup_certifications', certificationId), {
      certificationId,
      userId: params.uid,
      authorName: safeAuthorName,
      ...(params.eventId ? { eventId: params.eventId.slice(0, 128) } : {}),
      address: safeAddress,
      lat: params.lat,
      lng: params.lng,
      beforeImage: safeBeforeImage,
      afterImage: safeAfterImage,
      description: (params.description || '').trim().slice(0, 500),
      aiVerification: params.aiVerification,
      status: 'approved',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await awardPointsIdempotent({
      uid: params.uid,
      category: 'cleaning',
      relatedId: certificationId,
      amount: POINT_POLICY.CLEANUP_CERT,
      description: `빗물받이 청소 완료 인증 (${safeAddress.slice(0, 40)})`,
    });

    if (
      params.eventId &&
      !params.eventId.startsWith('post-') &&
      params.eventId !== 'seed-event-yeoksam-01'
    ) {
      try {
        const eventRef = doc(db, 'cleanup_events', params.eventId);
        const eventSnap = await getDoc(eventRef);
        if (eventSnap.exists() && eventSnap.data().status !== 'completed') {
          await updateDoc(eventRef, {
            status: 'completed',
            updatedAt: serverTimestamp(),
          });
        }
      } catch {
        // Non-fatal if cleanup event completion status update fails after cert & points succeeded
      }
    }

    try {
      const notifId = generateSafeId('notif');
      await setDoc(doc(db, 'notifications', notifId), {
        notificationId: notifId,
        userId: params.uid,
        type: '청소 인증' as NotificationType,
        title: '청소 인증 승인 완료 (+100P)',
        content: `${safeAddress} 청소 전·후 인증이 완료되어 100P가 적립되었습니다.`.slice(0, 300),
        relatedId: certificationId,
        targetPath: '/profile',
        isRead: false,
        createdAt: serverTimestamp(),
      });
    } catch {
      // Ignore secondary notification failure after primary cert & points succeeded
    }

    return { certificationId, pointsAwarded: POINT_POLICY.CLEANUP_CERT };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `cleanup_certifications/${certificationId}`);
  }
}

export async function deleteCleanupCertificationDoc(
  uid: string,
  certificationId: string,
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'cleanup_certifications', certificationId));
    await revokePointsForDeletedItem({
      uid,
      category: 'cleaning',
      relatedId: certificationId,
      amount: POINT_POLICY.CLEANUP_CERT,
      description: '청소 인증 삭제로 인한 지급 포인트 회수',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `cleanup_certifications/${certificationId}`);
  }
}

export async function createCommunityPostDoc(params: {
  uid: string;
  authorName: string;
  category: CommunityCategory;
  title: string;
  content: string;
  location: string;
  imageURL?: string;
}): Promise<string> {
  const safeTitle = (params.title || '').trim().slice(0, 120);
  const safeContent = (params.content || '').trim().slice(0, 1000);
  if (safeTitle.length < 2) {
    throw new Error('제목을 2자 이상 입력해 주세요.');
  }
  if (!safeContent) {
    throw new Error('내용을 입력해 주세요.');
  }
  const safeImageUrl =
    params.imageURL && params.imageURL.length <= 350000 ? params.imageURL : undefined;

  const postId = generateSafeId('post');
  try {
    await setDoc(doc(db, 'community_posts', postId), {
      postId,
      userId: params.uid,
      authorName: (params.authorName || '').trim().slice(0, 40) || '수호대원',
      category: params.category,
      title: safeTitle,
      content: safeContent,
      location: (params.location || '').trim().slice(0, 200),
      ...(safeImageUrl ? { imageURL: safeImageUrl } : {}),
      likedBy: [],
      likesCount: 0,
      commentCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return postId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `community_posts/${postId}`);
  }
}

export async function updateCommunityPostDoc(
  postId: string,
  updates: {
    category: CommunityCategory;
    title: string;
    content: string;
    location: string;
  },
): Promise<void> {
  const safeTitle = (updates.title || '').trim().slice(0, 120);
  const safeContent = (updates.content || '').trim().slice(0, 1000);
  if (safeTitle.length < 2) {
    throw new Error('제목을 2자 이상 입력해 주세요.');
  }
  if (!safeContent) {
    throw new Error('내용을 입력해 주세요.');
  }
  try {
    await updateDoc(doc(db, 'community_posts', postId), {
      category: updates.category,
      title: safeTitle,
      content: safeContent,
      location: (updates.location || '').trim().slice(0, 200),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `community_posts/${postId}`);
  }
}

export async function deleteCommunityPostDoc(postId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'community_posts', postId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `community_posts/${postId}`);
  }
}

export async function ensureCommunityStarterPost(
  post: CommunityPost,
  uid: string,
): Promise<void> {
  if (!post.postId.startsWith('seed-post-')) return;
  const postRef = doc(db, 'community_posts', post.postId);
  try {
    const existingPost = await getDoc(postRef);
    const starterComments = SEED_COMMUNITY_COMMENTS[post.postId] || [];

    if (!existingPost.exists()) {
      await setDoc(postRef, {
        postId: post.postId,
        userId: uid,
        authorName: (post.authorName || '').trim().slice(0, 40) || '수호대원',
        category: post.category,
        title: post.title.slice(0, 120),
        content: post.content.slice(0, 1000),
        location: post.location.slice(0, 200),
        ...(post.imageURL ? { imageURL: post.imageURL } : {}),
        ...(post.linkedEventId ? { linkedEventId: post.linkedEventId } : {}),
        likedBy: Array.isArray(post.likedBy) ? post.likedBy : [],
        likesCount: Array.isArray(post.likedBy) ? post.likedBy.length : post.likesCount || 0,
        commentCount: starterComments.length,
        ...(typeof post.pointsBadge === 'number' ? { pointsBadge: post.pointsBadge } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const cmt of starterComments) {
      const cmtRef = doc(db, 'comments', cmt.commentId);
      const cmtSnap = await getDoc(cmtRef);
      if (!cmtSnap.exists()) {
        await setDoc(cmtRef, {
          commentId: cmt.commentId,
          postId: post.postId,
          userId: uid,
          authorName: (cmt.authorName || '').trim().slice(0, 40) || '수호대원',
          content: cmt.content.slice(0, 400),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `community_posts/${post.postId}`);
  }
}

export async function seedInitialCommunityPostsOnce(uid: string): Promise<void> {
  const FLAG_KEY = 'suhodae_real_starter_posts_v1';
  try {
    if (localStorage.getItem(FLAG_KEY) === '1') {
      return;
    }
  } catch {
    // Ignore storage access failure
  }

  for (const post of SEED_COMMUNITY_POSTS) {
    await ensureCommunityStarterPost(post, uid);
  }

  try {
    localStorage.setItem(FLAG_KEY, '1');
  } catch {
    // Ignore storage access failure
  }
}

export async function toggleCommunityLikeDoc(
  postId: string,
  uid: string,
  starterPost?: CommunityPost,
): Promise<void> {
  const postRef = doc(db, 'community_posts', postId);
  try {
    if (starterPost && postId.startsWith('seed-post-')) {
      const preSnap = await getDoc(postRef);
      if (!preSnap.exists()) {
        await ensureCommunityStarterPost(starterPost, uid);
      }
    }
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(postRef);
      if (!snap.exists()) return;
      const data = snap.data();
      const likedBy: string[] = Array.isArray(data.likedBy) ? [...data.likedBy] : [];
      const idx = likedBy.indexOf(uid);
      if (idx === -1) {
        likedBy.push(uid);
      } else {
        likedBy.splice(idx, 1);
      }
      tx.update(postRef, {
        likedBy,
        likesCount: likedBy.length,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `community_posts/${postId}`);
  }
}

export async function createCommentDoc(params: {
  postId: string;
  uid: string;
  authorName: string;
  content: string;
  starterPost?: CommunityPost;
}): Promise<string> {
  const safeContent = (params.content || '').trim().slice(0, 400);
  if (!safeContent) {
    throw new Error('댓글 내용을 입력해 주세요.');
  }
  const commentId = generateSafeId('cmt');
  try {
    if (params.starterPost && params.postId.startsWith('seed-post-')) {
      const postSnap = await getDoc(doc(db, 'community_posts', params.postId));
      if (!postSnap.exists()) {
        await ensureCommunityStarterPost(params.starterPost, params.uid);
      }
    }
    await setDoc(doc(db, 'comments', commentId), {
      commentId,
      postId: params.postId,
      userId: params.uid,
      authorName: (params.authorName || '').trim().slice(0, 40) || '수호대원',
      content: safeContent,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'community_posts', params.postId), {
      commentCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    return commentId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `comments/${commentId}`);
  }
}

export async function updateCommentDoc(commentId: string, content: string): Promise<void> {
  const safeContent = (content || '').trim().slice(0, 400);
  if (!safeContent) {
    throw new Error('댓글 내용을 입력해 주세요.');
  }
  try {
    await updateDoc(doc(db, 'comments', commentId), {
      content: safeContent,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `comments/${commentId}`);
  }
}

export async function deleteCommentDoc(postId: string, commentId: string): Promise<void> {
  try {
    await runTransaction(db, async (tx) => {
      const postRef = doc(db, 'community_posts', postId);
      const commentRef = doc(db, 'comments', commentId);
      const postSnap = await tx.get(postRef);
      tx.delete(commentRef);
      if (postSnap.exists()) {
        const currentCount = Number(postSnap.data().commentCount) || 0;
        tx.update(postRef, {
          commentCount: Math.max(0, currentCount - 1),
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `comments/${commentId}`);
  }
}

export async function markNotificationReadDoc(notificationId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'notifications', notificationId), { isRead: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${notificationId}`);
  }
}

export async function markAllNotificationsRead(notificationIds: string[]): Promise<void> {
  if (notificationIds.length === 0) return;
  try {
    const batch = writeBatch(db);
    notificationIds.forEach((id) => {
      batch.update(doc(db, 'notifications', id), { isRead: true });
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'notifications/batch');
  }
}

export async function awardCourseBonusDoc(params: {
  uid: string;
  courseRunId: string;
  courseName: string;
  amount?: number;
}): Promise<{ awarded: boolean; newBalance: number }> {
  const bonus = Math.min(150, Math.max(10, Math.round(params.amount ?? 150)));
  const safeRelatedId = params.courseRunId.replace(/[^a-zA-Z0-9_\-]/g, '-').slice(0, 100);
  const res = await awardPointsIdempotent({
    uid: params.uid,
    category: 'other',
    relatedId: safeRelatedId,
    amount: bonus,
    description: `수호 코스 완주 보너스 (${params.courseName.slice(0, 40)})`,
  });

  if (res.awarded) {
    try {
      const notifId = generateSafeId('notif');
      await setDoc(doc(db, 'notifications', notifId), {
        notificationId: notifId,
        userId: params.uid,
        type: '포인트' as NotificationType,
        title: `수호 코스 완주 보너스 (+${bonus}P)`.slice(0, 100),
        content: `${params.courseName} GPS 드로잉 정화를 완주해 +${bonus}P 보너스가 적립되었습니다.`.slice(0, 300),
        relatedId: safeRelatedId,
        targetPath: '/profile',
        isRead: false,
        createdAt: serverTimestamp(),
      });
    } catch {
      // Ignore secondary notification write failure after atomic payout succeeded
    }
  }

  return res;
}

