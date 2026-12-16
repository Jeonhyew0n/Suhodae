import { getDownloadURL, ref, uploadString } from 'firebase/storage';
import { storage } from '../lib/firebase';

const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_RAW_FILE_BYTES = 10 * 1024 * 1024; // 10MB

export interface ProcessedImageResult {
  dataUrl: string;
  mimeType: 'image/jpeg';
}

export async function validateAndCompressImage(
  file: File,
  maxWidth = 900,
  quality = 0.76,
): Promise<ProcessedImageResult> {
  if (!ALLOWED_MIME_TYPES.includes(file.type)) {
    throw new Error('JPG, PNG, WEBP 형식의 이미지 파일만 업로드할 수 있습니다.');
  }
  if (file.size > MAX_RAW_FILE_BYTES) {
    throw new Error('파일 크기는 10MB 이하만 허용됩니다.');
  }

  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('이미지를 읽을 수 없습니다.'));
      el.src = bitmapUrl;
    });

    const scale = Math.min(1, maxWidth / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    let curW = width;
    let curH = height;
    canvas.width = curW;
    canvas.height = curH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('이미지 캔버스 초기화에 실패했습니다.');
    }
    ctx.drawImage(img, 0, 0, curW, curH);

    let q = quality;
    let dataUrl = canvas.toDataURL('image/jpeg', q);
    // Keep strictly under Firestore/Rules 350,000 char ceiling when stored directly
    while (dataUrl.length > 310000 && q > 0.35) {
      q -= 0.12;
      dataUrl = canvas.toDataURL('image/jpeg', q);
    }
    while (dataUrl.length > 310000 && Math.max(curW, curH) > 240) {
      curW = Math.max(1, Math.round(curW * 0.75));
      curH = Math.max(1, Math.round(curH * 0.75));
      canvas.width = curW;
      canvas.height = curH;
      ctx.drawImage(img, 0, 0, curW, curH);
      dataUrl = canvas.toDataURL('image/jpeg', Math.max(0.35, q));
    }

    return { dataUrl, mimeType: 'image/jpeg' };
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

export async function shrinkDataUrlToMaxChars(
  sourceUrl: string,
  maxChars: number,
  initialMaxDim = 640,
): Promise<string> {
  if (!sourceUrl.startsWith('data:image/') || sourceUrl.length <= maxChars) {
    return sourceUrl;
  }

  return new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      let curDim = Math.min(initialMaxDim, Math.max(img.width, img.height));
      let out = sourceUrl;

      for (let step = 0; step < 6; step += 1) {
        const scale = Math.min(1, curDim / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) break;
        ctx.drawImage(img, 0, 0, width, height);

        for (let q = 0.68; q >= 0.28; q -= 0.12) {
          out = canvas.toDataURL('image/jpeg', q);
          if (out.length <= maxChars) {
            resolve(out);
            return;
          }
        }
        curDim = Math.max(24, Math.round(curDim * 0.65));
      }

      resolve(out);
    };
    img.onerror = () => resolve(sourceUrl);
    img.src = sourceUrl;
  });
}

export async function compressImageToMaxChars(
  file: File,
  maxChars = 1900,
): Promise<string> {
  const initial = await validateAndCompressImage(file, 72, 0.55);
  return shrinkDataUrlToMaxChars(initial.dataUrl, maxChars, 72);
}

export async function uploadImageOrCompactDataUrl(
  uid: string,
  folder: string,
  fileId: string,
  dataUrl: string,
): Promise<string> {
  // If it's already a static asset path or https URL, return as-is
  if (!dataUrl.startsWith('data:image/')) {
    return dataUrl;
  }

  try {
    const storageRef = ref(storage, `suhodae/${uid}/${folder}/${fileId}.jpg`);
    const uploadTask = uploadString(storageRef, dataUrl, 'data_url').then(() =>
      getDownloadURL(storageRef),
    );
    const timeoutTask = new Promise<never>((_, reject) =>
      window.setTimeout(() => reject(new Error('Storage upload timeout')), 3500),
    );
    return await Promise.race([uploadTask, timeoutTask]);
  } catch {
    // Fallback to compact JPEG data URL (< 350KB) if Storage bucket isn't provisioned yet
    return shrinkDataUrlToMaxChars(dataUrl, 310000, 900);
  }
}

export async function imageSourceToAiDataUrl(
  sourceUrl: string,
  maxDim = 720,
  quality = 0.72,
): Promise<string> {
  let workingUrl = sourceUrl;
  if (!workingUrl.startsWith('data:')) {
    const res = await fetch(workingUrl);
    if (!res.ok) {
      throw new Error('사진 데이터를 불러오지 못했습니다. 사진을 다시 선택해 주세요.');
    }
    const blob = await res.blob();
    workingUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('사진 변환에 실패했습니다.'));
      reader.readAsDataURL(blob);
    });
  }

  return new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const width = Math.max(1, Math.round(img.width * scale));
      const height = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(workingUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      let q = quality;
      let out = canvas.toDataURL('image/jpeg', q);
      while (out.length > 260000 && q > 0.35) {
        q -= 0.12;
        out = canvas.toDataURL('image/jpeg', q);
      }
      resolve(out);
    };
    img.onerror = () => resolve(workingUrl);
    img.src = workingUrl;
  });
}
