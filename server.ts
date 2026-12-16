import { type FunctionDeclaration, GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import { XMLParser } from 'fast-xml-parser';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let firebaseWebApiKey = '';
try {
  const fbCfgRaw = fs.readFileSync(path.join(__dirname, 'firebase-applet-config.json'), 'utf8');
  const fbCfg = JSON.parse(fbCfgRaw) as { apiKey?: string };
  firebaseWebApiKey = typeof fbCfg.apiKey === 'string' ? fbCfg.apiKey : '';
} catch {
  firebaseWebApiKey = '';
}

async function verifyFirebaseBearerToken(
  authHeader: string | undefined,
): Promise<{ uid: string; emailVerified: boolean } | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken || idToken.length > 4096 || !firebaseWebApiKey) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseWebApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        signal: controller.signal,
      },
    );
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = (await res.json()) as {
      users?: Array<{ localId?: string; emailVerified?: boolean }>;
    };
    const user = data.users?.[0];
    if (!user?.localId) return null;
    return {
      uid: user.localId,
      emailVerified: user.emailVerified === true,
    };
  } catch {
    clearTimeout(timer);
    return null;
  }
}

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '6mb' }));
app.use(
  (
    err: unknown,
    _req: Request,
    res: Response,
    next: (e?: unknown) => void,
  ) => {
    if (err && typeof err === 'object' && 'status' in err) {
      const statusErr = err as { status?: number; type?: string };
      if (statusErr.type === 'entity.too.large' || statusErr.status === 413) {
        res.status(413).json({
          error: '업로드한 사진 용량이 너무 큽니다. 더 작은 사진으로 다시 시도해 주세요.',
          code: 'PAYLOAD_TOO_LARGE',
        });
        return;
      }
      if (statusErr.status === 400) {
        res.status(400).json({
          error: '잘못된 요청 형식입니다.',
          code: 'INVALID_JSON',
        });
        return;
      }
    }
    next(err);
  },
);

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  trimValues: true,
});

// Simple in-memory TTL cache for public API responses
interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}
const apiCache = new Map<string, CacheEntry<unknown>>();

function getCached<T>(key: string): T | null {
  const hit = apiCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    apiCache.delete(key);
    return null;
  }
  return hit.value as T;
}

function setCached<T>(key: string, value: T, ttlMs: number): void {
  apiCache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

// Centralized point policy configuration
export const POINT_POLICY = {
  WELCOME_BONUS: 1000,
  REPORT_CREATE: 50,
  CLEANUP_CERT: 100,
  REVIEW_CREATE: 10,
} as const;

// SSRF protection helper for external URL parsing / image proxy
function isPrivateOrLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower === '0.0.0.0' ||
    lower.endsWith('.local') ||
    lower === '169.254.169.254'
  ) {
    return true;
  }
  const ipv4Match = lower.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [, a, b] = ipv4Match.map(Number);
    if (a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254)) {
      return true;
    }
  }
  return false;
}

// Convert lat/lng to KMA DFS grid (nx, ny)
function toKmaGrid(lat: number, lng: number): { nx: number; ny: number } {
  const RE = 6371.00877;
  const GRID = 5.0;
  const SLAT1 = 30.0;
  const SLAT2 = 60.0;
  const OLON = 126.0;
  const OLAT = 38.0;
  const XO = 43;
  const YO = 136;
  const DEGRAD = Math.PI / 180.0;

  const re = RE / GRID;
  const slat1 = SLAT1 * DEGRAD;
  const slat2 = SLAT2 * DEGRAD;
  const olon = OLON * DEGRAD;
  const olat = OLAT * DEGRAD;

  let sn = Math.tan(Math.PI * 0.25 + slat2 * 0.5) / Math.tan(Math.PI * 0.25 + slat1 * 0.5);
  sn = Math.log(Math.cos(slat1) / Math.cos(slat2)) / Math.log(sn);
  let sf = Math.tan(Math.PI * 0.25 + slat1 * 0.5);
  sf = (Math.pow(sf, sn) * Math.cos(slat1)) / sn;
  let ro = Math.tan(Math.PI * 0.25 + olat * 0.5);
  ro = (re * sf) / Math.pow(ro, sn);

  let ra = Math.tan(Math.PI * 0.25 + lat * DEGRAD * 0.5);
  ra = (re * sf) / Math.pow(ra, sn);
  let theta = lng * DEGRAD - olon;
  if (theta > Math.PI) theta -= 2.0 * Math.PI;
  if (theta < -Math.PI) theta += 2.0 * Math.PI;
  theta *= sn;

  const nx = Math.floor(ra * Math.sin(theta) + XO + 0.5);
  const ny = Math.floor(ro - ra * Math.cos(theta) + YO + 0.5);
  return { nx, ny };
}

function getLatestKmaBaseDateTime(): { baseDate: string; baseTime: string } {
  const now = new Date(Date.now() + 9 * 60 * 60 * 1000); // KST
  if (now.getUTCMinutes() < 42) {
    now.setUTCHours(now.getUTCHours() - 1);
  }
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(now.getUTCDate()).padStart(2, '0');
  const hh = String(now.getUTCHours()).padStart(2, '0');
  return { baseDate: `${yyyy}${mm}${dd}`, baseTime: `${hh}00` };
}

const KMA_GRID_NX = 149;
const KMA_GRID_NY = 253;
const KMA_GRID_TOTAL = KMA_GRID_NX * KMA_GRID_NY;

function formatKstYmDh(dateMs: number): string {
  const d = new Date(dateMs + 9 * 60 * 60 * 1000);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  return `${yyyy}${mm}${dd}${hh}`;
}

function getKmaVsrtCandidates(): Array<{ tmfc: string; tmef: string }> {
  const nowMs = Date.now();
  const kstNow = new Date(nowMs + 9 * 60 * 60 * 1000);
  const roundedMin = Math.floor(kstNow.getUTCMinutes() / 10) * 10;
  const baseKstMs =
    Date.UTC(
      kstNow.getUTCFullYear(),
      kstNow.getUTCMonth(),
      kstNow.getUTCDate(),
      kstNow.getUTCHours(),
      roundedMin,
      0,
    ) -
    9 * 60 * 60 * 1000;

  const candidates: Array<{ tmfc: string; tmef: string }> = [];
  for (const offsetMin of [10, 20, 30, 40, 50, 60]) {
    const fcMs = baseKstMs - offsetMin * 60 * 1000;
    const fcKst = new Date(fcMs + 9 * 60 * 60 * 1000);
    const tmfc = `${fcKst.getUTCFullYear()}${String(fcKst.getUTCMonth() + 1).padStart(2, '0')}${String(
      fcKst.getUTCDate(),
    ).padStart(2, '0')}${String(fcKst.getUTCHours()).padStart(2, '0')}${String(
      fcKst.getUTCMinutes(),
    ).padStart(2, '0')}`;
    const fcHourMs =
      Date.UTC(
        fcKst.getUTCFullYear(),
        fcKst.getUTCMonth(),
        fcKst.getUTCDate(),
        fcKst.getUTCHours(),
        0,
        0,
      ) -
      9 * 60 * 60 * 1000;
    const tmef = formatKstYmDh(fcHourMs + 60 * 60 * 1000);
    candidates.push({ tmfc, tmef });
  }
  return candidates;
}

async function fetchKmaApiHubGridVar(
  tmfc: string,
  tmef: string,
  varName: 'T1H' | 'RN1' | 'PTY' | 'SKY',
  authKey: string,
): Promise<number[] | null> {
  const cacheKey = `kma-hub-grid:${tmfc}:${tmef}:${varName}`;
  const cached = getCached<number[]>(cacheKey);
  if (cached) return cached;

  const url = `https://apihub.kma.go.kr/api/typ01/cgi-bin/url/nph-dfs_vsrt_grd?tmfc=${encodeURIComponent(
    tmfc,
  )}&tmef=${encodeURIComponent(tmef)}&vars=${encodeURIComponent(varName)}&authKey=${encodeURIComponent(
    authKey,
  )}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const text = await res.text();
    const values = text
      .replace(/,/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map(Number)
      .filter((n) => !Number.isNaN(n));
    if (values.length < KMA_GRID_TOTAL) {
      return null;
    }
    setCached(cacheKey, values, 10 * 60 * 1000);
    return values;
  } catch {
    clearTimeout(timer);
    return null;
  }
}

const KMA_ASOS_STATIONS: Array<{ id: string; name: string; lat: number; lng: number }> = [
  { id: '108', name: '서울', lat: 37.5714, lng: 126.9658 },
  { id: '112', name: '인천', lat: 37.4777, lng: 126.6249 },
  { id: '119', name: '수원', lat: 37.2575, lng: 126.983 },
  { id: '98', name: '동두천', lat: 37.9019, lng: 127.0607 },
  { id: '99', name: '파주', lat: 37.8859, lng: 126.7665 },
  { id: '201', name: '강화', lat: 37.7074, lng: 126.4463 },
  { id: '202', name: '양평', lat: 37.4886, lng: 127.4945 },
  { id: '203', name: '이천', lat: 37.264, lng: 127.4842 },
  { id: '101', name: '춘천', lat: 37.9026, lng: 127.7357 },
  { id: '114', name: '원주', lat: 37.3375, lng: 127.9466 },
  { id: '105', name: '강릉', lat: 37.7515, lng: 128.891 },
  { id: '90', name: '속초', lat: 38.2509, lng: 128.5647 },
  { id: '131', name: '청주', lat: 36.6392, lng: 127.4407 },
  { id: '127', name: '충주', lat: 36.9705, lng: 127.9525 },
  { id: '232', name: '천안', lat: 36.7622, lng: 127.2928 },
  { id: '133', name: '대전', lat: 36.372, lng: 127.3721 },
  { id: '129', name: '서산', lat: 36.7766, lng: 126.4939 },
  { id: '146', name: '전주', lat: 35.8409, lng: 127.1172 },
  { id: '140', name: '군산', lat: 36.0053, lng: 126.7613 },
  { id: '156', name: '광주', lat: 35.1729, lng: 126.8916 },
  { id: '165', name: '목포', lat: 34.8173, lng: 126.3815 },
  { id: '168', name: '여수', lat: 34.7393, lng: 127.7406 },
  { id: '143', name: '대구', lat: 35.878, lng: 128.653 },
  { id: '136', name: '안동', lat: 36.5729, lng: 128.7073 },
  { id: '138', name: '포항', lat: 36.032, lng: 129.38 },
  { id: '152', name: '울산', lat: 35.5824, lng: 129.3347 },
  { id: '159', name: '부산', lat: 35.1047, lng: 129.032 },
  { id: '155', name: '창원', lat: 35.1702, lng: 128.5728 },
  { id: '192', name: '진주', lat: 35.1638, lng: 128.04 },
  { id: '184', name: '제주', lat: 33.5141, lng: 126.5297 },
  { id: '189', name: '서귀포', lat: 33.2462, lng: 126.5653 },
];

function findNearestAsosStation(lat: number, lng: number) {
  let best = KMA_ASOS_STATIONS[0];
  let bestDistSq = Infinity;
  for (const stn of KMA_ASOS_STATIONS) {
    const dLat = stn.lat - lat;
    const dLng = (stn.lng - lng) * Math.cos((lat * Math.PI) / 180);
    const distSq = dLat * dLat + dLng * dLng;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      best = stn;
    }
  }
  return best;
}

async function fetchKmaApiHubDailyPrecip(
  lat: number,
  lng: number,
  authKey: string,
): Promise<{ dailyPrecipitationMm: number; stationName: string } | null> {
  const station = findNearestAsosStation(lat, lng);
  const kstNow = new Date(Date.now() + 9 * 60 * 60 * 1000);
  const todayYmD = `${kstNow.getUTCFullYear()}${String(kstNow.getUTCMonth() + 1).padStart(2, '0')}${String(
    kstNow.getUTCDate(),
  ).padStart(2, '0')}`;

  const cacheKey = `kma-sfcdd:${todayYmD}:${station.id}`;
  const cached = getCached<{ dailyPrecipitationMm: number; stationName: string }>(cacheKey);
  if (cached) return cached;

  const url = `https://apihub.kma.go.kr/api/typ01/url/kma_sfcdd.php?tm=${encodeURIComponent(
    todayYmD,
  )}&stn=${encodeURIComponent(station.id)}&help=0&authKey=${encodeURIComponent(authKey)}`;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) continue;
      const text = await res.text();
      const row = text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find((l) => l.length > 0 && !l.startsWith('#'));
      if (!row) continue;
      const parts = row.split(',');
      if (parts.length <= 38) continue;
      const rawRnDay = Number(parts[38]);
      if (!Number.isFinite(rawRnDay)) continue;
      const dailyPrecipitationMm = rawRnDay >= 0 ? Number(rawRnDay.toFixed(1)) : 0;
      const result = { dailyPrecipitationMm, stationName: station.name };
      setCached(cacheKey, result, 5 * 60 * 1000);
      return result;
    } catch {
      clearTimeout(timer);
    }
  }
  return null;
}

// 1. Point Policy Endpoint
app.get('/api/points/policy', (_req: Request, res: Response) => {
  res.json({
    policy: POINT_POLICY,
    updatedAt: new Date().toISOString(),
  });
});

// 2. Gemini AI Drain Photo Analysis Endpoint
app.post('/api/ai/analyze-drain', async (req: Request, res: Response) => {
  try {
    const { imageBase64, mimeType, description, address, category } = req.body as {
      imageBase64?: string;
      mimeType?: string;
      description?: string;
      address?: string;
      category?: 'drain' | 'flood';
    };

    const isFloodCategory = category === 'flood';

    if (!imageBase64 || typeof imageBase64 !== 'string') {
      res.status(400).json({
        error: isFloodCategory
          ? '분석할 침수 현장 사진 데이터가 필요합니다.'
          : '분석할 빗물받이 사진 데이터가 필요합니다.',
      });
      return;
    }

    const allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];
    const safeMime = mimeType && allowedMimes.includes(mimeType) ? mimeType : 'image/jpeg';

    const cleanBase64 = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
    if (cleanBase64.length > 5_500_000) {
      res.status(413).json({ error: '이미지 용량이 너무 큽니다. 4MB 이하 사진을 업로드해 주세요.' });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error: 'GEMINI_API_KEY가 서버 환경 변수에 설정되어 있지 않습니다. Settings > Secrets에서 키를 등록해 주세요.',
        code: 'MISSING_API_KEY',
      });
      return;
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });

    const promptText = (
      isFloodCategory
        ? [
            '당신은 도시 침수 예방 및 재난 대응 서비스 "수호대(SuhoDae)"의 현장 침수 사진 AI 판독 전문가입니다.',
            '첨부된 사진을 분석해 ① 실제 도로·보도·지하차도·상가·주택 등의 침수, 물고임, 하수 역류, 폭우 피해 현장인지 엄격히 판별하고, ② 유효한 침수/물고임 현장인 경우에만 침수 위험도와 심각도를 분석하세요.',
            '판별 및 허위 사진 차단 원칙:',
            '1) 사진에 물고임, 도로·보도 침수, 배수구·하수 역류, 침수 피해 시설 등 야외 또는 침수 피해 현장 정황이 보이지 않으면 반드시 isValidDrainPhoto를 false로 반환하세요.',
            '2) 인물·셀카, 동물, 음식, 평온한 실내 공간, 화면 캡처, 로고·일러스트, 문서 등 침수와 무관하거나 허위로 보이는 사진은 무조건 isValidDrainPhoto=false로 차단하세요.',
            '3) isValidDrainPhoto=false인 경우 clogPercent=0, detectedObjects=[], riskLevel="안전", blockageLevel="낮음"으로 설정하고, analysis에 사진에 무엇이 보이는지와 왜 침수 현장 사진으로 인정할 수 없는지 한국어로 명확히 설명하세요.',
            '4) 유효한 침수/물고임 사진이라면 riskLevel("위험" | "주의" | "안전"), blockageLevel("높음" | "보통" | "낮음" — 침수 심각도), clogPercent(0~100 침수 심각도 지수), detectedObjects(최대 5개: 예 "도로 물고임", "하수 역류", "보도 침수", "지하 공간 유입", "차량 서행·통제"), analysis(관찰 요약 1~2문장), recommendation(우회·안전 조치 권고 1~2문장)을 반환하세요.',
            '5) 모든 문장은 한국어로 작성하고, confidence는 0.0~1.0 사이의 수치로 반환하세요.',
            address ? `참고 위치: ${address.slice(0, 120)}` : '',
            description ? `사용자 메모: ${description.slice(0, 300)}` : '',
          ]
        : [
            '당신은 도시 침수 예방 서비스 "수호대(SuhoDae)"의 빗물받이·우수배수구 AI 현장 판독 전문가입니다.',
            '첨부된 사진을 분석해 ① 실제 도로·보도의 빗물받이(우수관/배수구 격자)가 촬영되었는지 엄격히 판별하고, ② 실제 빗물받이인 경우에만 막힘 정도·이물질·배수 위험도를 객관적으로 분석하세요.',
            '판별 및 허위 사진 차단 원칙:',
            '1) 사진에 실제 야외 빗물받이(철제 그레이팅, 도로 측구 배수구, 보도 배수구 등)가 명확히 보이지 않으면 반드시 isValidDrainPhoto를 false로 반환하세요.',
            '2) 인물·셀카, 동물, 음식, 실내 공간, 화면 캡처, 로고·일러스트, 문서, 배수구가 없는 일반 도로·하늘·풍경 등 무관하거나 허위로 보이는 사진은 무조건 isValidDrainPhoto=false로 차단하세요.',
            '3) isValidDrainPhoto=false인 경우 clogPercent=0, detectedObjects=[], riskLevel="안전", blockageLevel="낮음"으로 설정하고, analysis에 사진에 무엇이 보이는지와 왜 빗물받이로 인정할 수 없는지 한국어로 명확히 설명하세요.',
            '4) 사진에서 직접 보이지 않는 배수관 내부 상태나 실제 침수 발생 여부를 단정하지 마세요.',
            '5) 모든 분석 문장은 한국어로 1~2문장 이내로 간결하고 명확하게 작성하고, detectedObjects는 최대 5개, confidence는 0.0~1.0 사이의 수치로 반환하세요.',
            address ? `참고 위치: ${address.slice(0, 120)}` : '',
            description ? `사용자 메모: ${description.slice(0, 300)}` : '',
          ]
    )
      .filter(Boolean)
      .join('\n');

    const responseSchema = {
      type: Type.OBJECT,
      properties: {
        isValidDrainPhoto: {
          type: Type.BOOLEAN,
          description: isFloodCategory
            ? '사진이 실제 침수·물고임·하수 역류·폭우 현장인지 여부 (무관하거나 허위 사진이면 반드시 false)'
            : '사진에 실제 야외 빗물받이/우수관/도로 배수구가 명확히 보이는지 여부 (무관하거나 허위 사진이면 반드시 false)',
        },
        riskLevel: {
          type: Type.STRING,
          description: '위험, 주의, 안전 중 하나',
        },
        blockageLevel: {
          type: Type.STRING,
          description: '높음, 보통, 낮음 중 하나',
        },
        clogPercent: {
          type: Type.INTEGER,
          description: isFloodCategory
            ? '0에서 100 사이의 예상 침수 심각도 지수(%)'
            : '0에서 100 사이의 예상 표면 막힘 비율(%)',
        },
        detectedObjects: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: isFloodCategory
            ? '사진에서 관찰된 침수/위험 요인 목록 (예: 도로 물고임, 하수 역류, 보도 침수, 토사 유입)'
            : '사진에서 관찰된 이물질 목록 (예: 낙엽, 담배꽁초, 토사, 비닐, 불법덮개)',
        },
        analysis: {
          type: Type.STRING,
          description: isFloodCategory
            ? '사진에서 관찰된 침수 상황 요약 설명 또는 침수 현장 아님 사유'
            : '사진에서 관찰된 빗물받이 상태 요약 설명 또는 빗물받이 아님 사유',
        },
        recommendation: {
          type: Type.STRING,
          description: '권장 조치 사항',
        },
        confidence: {
          type: Type.NUMBER,
          description: '판독 신뢰도 (0~1)',
        },
        limitations: {
          type: Type.STRING,
          description: '사진 범위 기반 판독의 한계 고지 문구',
        },
      },
      required: [
        'isValidDrainPhoto',
        'riskLevel',
        'blockageLevel',
        'clogPercent',
        'detectedObjects',
        'analysis',
        'recommendation',
        'confidence',
        'limitations',
      ],
    };

    const contents = {
      parts: [
        {
          inlineData: {
            mimeType: safeMime,
            data: cleanBase64,
          },
        },
        { text: promptText },
      ],
    };

    const requestStartedAt = Date.now();
    const TOTAL_DEADLINE_MS = 11500;
    const attempts: Array<{ model: string; delayMs: number; maxTimeoutMs: number }> = [
      { model: 'gemini-3.5-flash-lite', delayMs: 0, maxTimeoutMs: 7500 },
      { model: 'gemini-3.5-flash-lite', delayMs: 250, maxTimeoutMs: 5500 },
    ];

    let responseText: string | undefined;
    let usedModel = 'gemini-3.5-flash-lite';
    let lastError: unknown = null;

    for (const attempt of attempts) {
      const elapsed = Date.now() - requestStartedAt;
      const remainingBeforeDelay = TOTAL_DEADLINE_MS - elapsed;
      if (remainingBeforeDelay < 2200) {
        break;
      }
      if (attempt.delayMs > 0) {
        await new Promise((r) => setTimeout(r, Math.min(attempt.delayMs, remainingBeforeDelay - 2000)));
      }
      const attemptTimeoutMs = Math.min(
        attempt.maxTimeoutMs,
        Math.max(2000, TOTAL_DEADLINE_MS - (Date.now() - requestStartedAt)),
      );
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), attemptTimeoutMs);
        let response;
        try {
          response = await ai.models.generateContent({
            model: attempt.model,
            contents,
            config: {
              abortSignal: controller.signal,
              systemInstruction: isFloodCategory
                ? '당신은 도시 침수 예방 및 재난 대응 현장 침수 판독 AI입니다. 모든 설명 필드는 반드시 한국어로만 작성하세요.'
                : '당신은 도시 침수 예방 빗물받이 점검 AI입니다. 모든 설명 필드는 반드시 한국어로만 작성하세요.',
              responseMimeType: 'application/json',
              responseSchema,
            },
          });
        } finally {
          clearTimeout(timer);
        }
        responseText = response.text;
        usedModel = attempt.model;
        if (responseText && responseText.trim()) {
          break;
        }
      } catch (err: unknown) {
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err);
        const isTransient =
          msg.includes('503') ||
          msg.includes('UNAVAILABLE') ||
          msg.includes('high demand') ||
          msg.includes('429') ||
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('500') ||
          msg.includes('INTERNAL') ||
          msg.includes('abort') ||
          msg.includes('Abort') ||
          msg.includes('fetch');
        if (!isTransient) {
          throw err;
        }
        console.warn(`[Gemini AI] ${attempt.model} 일시 오류로 재시도/대체 모델 전환:`, msg.slice(0, 160));
      }
    }

    if (!responseText || !responseText.trim()) {
      throw lastError ?? new Error('AI 응답을 받지 못했습니다.');
    }

    const rawText = responseText.trim();
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    const normalized = {
      ...parsed,
      isValidDrainPhoto: parsed.isValidDrainPhoto === true,
    };

    res.json({
      source: 'gemini-ai',
      model: usedModel,
      analyzedAt: new Date().toISOString(),
      result: normalized,
    });
  } catch (err: unknown) {
    const rawMsg = err instanceof Error ? err.message : 'AI 사진 분석 중 오류가 발생했습니다.';
    const isBillingError =
      rawMsg.includes('402') ||
      rawMsg.includes('prepayment credits') ||
      rawMsg.includes('credits are depleted') ||
      rawMsg.includes('BILLING');
    const isQuota = rawMsg.includes('429') || rawMsg.includes('RESOURCE_EXHAUSTED');
    const isUnavailable =
      rawMsg.includes('503') ||
      rawMsg.includes('UNAVAILABLE') ||
      rawMsg.includes('high demand') ||
      rawMsg.includes('abort') ||
      rawMsg.includes('Abort') ||
      rawMsg.includes('ETIMEDOUT');
    const isAuthError =
      rawMsg.includes('403') || rawMsg.includes('PERMISSION_DENIED') || rawMsg.includes('API_KEY_INVALID');

    const status = isBillingError ? 402 : isQuota ? 429 : isUnavailable ? 503 : isAuthError ? 403 : 500;
    const friendlyError = isBillingError
      ? 'AI 프로젝트 크레딧이 모두 소진되었습니다. AI Studio 프로젝트 결제·크레딧을 충전한 후 다시 이용해 주세요.'
      : isQuota
        ? 'AI 분석 요청 한도를 초과했습니다. 잠시 후 다시 시도해 주세요.'
        : isUnavailable
          ? '현재 AI 분석 서버 요청이 일시적으로 몰려 있습니다. 몇 초 후 "다시 분석"을 눌러 주세요.'
          : isAuthError
            ? 'Gemini API 키 설정 확인이 필요합니다. Settings > Secrets에서 API 키를 확인해 주세요.'
            : 'AI 사진 분석 중 일시적인 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.';

    res.status(status).json({
      error: friendlyError,
      code: isBillingError
        ? 'BILLING_CREDITS_DEPLETED'
        : isQuota
          ? 'QUOTA_EXCEEDED'
          : isUnavailable
            ? 'SERVICE_UNAVAILABLE'
            : isAuthError
              ? 'API_KEY_ERROR'
              : 'AI_ANALYZE_FAILED',
    });
  }
});

// 2-1. Gemini AI Strict Before/After Cleanup Verification Endpoint (Anti-Fraud Gate)
app.post('/api/ai/verify-cleanup', async (req: Request, res: Response) => {
  try {
    const verifiedUser = await verifyFirebaseBearerToken(req.headers.authorization);
    if (!verifiedUser || !verifiedUser.emailVerified) {
      res.status(401).json({
        error: '로그인 및 이메일 인증이 확인된 계정만 청소 사진 AI 검증을 진행할 수 있습니다.',
        code: 'UNAUTHORIZED',
      });
      return;
    }

    const {
      beforeImageBase64,
      afterImageBase64,
      beforeMimeType,
      afterMimeType,
      address,
      description,
    } = req.body as {
      beforeImageBase64?: string;
      afterImageBase64?: string;
      beforeMimeType?: string;
      afterMimeType?: string;
      address?: string;
      description?: string;
    };

    if (
      !beforeImageBase64 ||
      typeof beforeImageBase64 !== 'string' ||
      !afterImageBase64 ||
      typeof afterImageBase64 !== 'string'
    ) {
      res.status(400).json({ error: '청소 전·후 사진 데이터가 모두 필요합니다.' });
      return;
    }

    const allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];
    const extractImagePart = (raw: string, fallbackMime?: string) => {
      const dataUrlMatch = raw.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
      const mime = dataUrlMatch
        ? dataUrlMatch[1]
        : fallbackMime && allowedMimes.includes(fallbackMime)
          ? fallbackMime
          : 'image/jpeg';
      const clean = (dataUrlMatch ? dataUrlMatch[2] : raw).replace(/\s+/g, '');
      return {
        mimeType: allowedMimes.includes(mime) ? mime : 'image/jpeg',
        cleanBase64: clean,
      };
    };

    const beforePart = extractImagePart(beforeImageBase64, beforeMimeType);
    const afterPart = extractImagePart(afterImageBase64, afterMimeType);

    if (
      beforePart.cleanBase64.length > 5_500_000 ||
      afterPart.cleanBase64.length > 5_500_000
    ) {
      res.status(413).json({
        error: '이미지 용량이 너무 큽니다. 4MB 이하 사진을 업로드해 주세요.',
      });
      return;
    }

    const beforeBytes = Buffer.from(beforePart.cleanBase64, 'base64');
    const afterBytes = Buffer.from(afterPart.cleanBase64, 'base64');
    if (beforeBytes.length < 1024 || afterBytes.length < 1024) {
      res.status(400).json({
        error: '유효하지 않거나 손상된 이미지 파일입니다. 실제 촬영 사진을 올려 주세요.',
      });
      return;
    }

    const beforeHash = crypto.createHash('sha256').update(beforeBytes).digest('hex');
    const afterHash = crypto.createHash('sha256').update(afterBytes).digest('hex');

    if (beforeHash === afterHash) {
      res.json({
        verified: false,
        source: 'hash-guard',
        verifiedAt: new Date().toISOString(),
        result: {
          approved: false,
          bothAreRealOutdoorDrains: false,
          isAuthenticLivePhoto: false,
          isSameDrainLocation: false,
          isDifferentPhotoNotDuplicate: false,
          showsActualCleanupImprovement: false,
          tamperingRisk: 'high',
          rejectionCode: 'DUPLICATE_OR_SIMILAR_PHOTO',
          confidence: 1.0,
          beforeStateSummary: '청소 전 사진과 청소 후 사진이 동일한 파일입니다.',
          afterStateSummary: '청소 후 사진이 청소 전 사진과 동일합니다.',
          reason:
            '청소 전과 청소 후 사진이 완전히 동일한 이미지입니다. 청소하기 전과 청소를 마친 후를 각각 새로 촬영해 주세요.',
          model: 'hash-guard',
        },
      });
      return;
    }

    const cacheKey = `verify-cleanup:${beforeHash}:${afterHash}`;
    const cached = getCached<{
      verified: boolean;
      source: string;
      model: string;
      verifiedAt: string;
      result: Record<string, unknown>;
    }>(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error: 'GEMINI_API_KEY가 서버 환경 변수에 설정되어 있지 않습니다. Settings > Secrets에서 키를 등록해 주세요.',
        code: 'MISSING_API_KEY',
      });
      return;
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });

    const promptText = [
      '당신은 도시 침수 예방 시민 참여 서비스 "수호대(SuhoDae)"의 100P 포인트 부정수급 방지 및 청소 인증 정밀 심사관입니다.',
      '첨부된 두 장의 사진([사진 1: 청소 전], [사진 2: 청소 후])을 극도로 엄격하게 비교·검증하여 실제로 야외 빗물받이를 청소한 정직한 인증인지 판별하세요.',
      '',
      '필수 5대 검증 기준 (하나라도 위반 시 무조건 approved=false):',
      '1) bothAreRealOutdoorDrains: 사진 1과 사진 2 각각 모두 실제 야외 도로·보도·골목에 설치된 빗물받이(철제 그레이팅, 도로 측구 배수구 등)가 직접 촬영되어 있어야 합니다. 둘 중 어느 하나라도 PC·모바일 화면 캡처(UI 스크린샷), 웹페이지, 인물·셀카, 동물, 음식, 실내 바닥/화장실/싱크대, 일반 아스팔트/잔디/하늘, 영수증·문서, 배수구 없는 풍경 사진이면 무조건 false 처리하세요.',
      '2) isAuthenticLivePhoto: 두 사진 모두 현장에서 직접 촬영한 실제 카메라 사진이어야 합니다. 스마트폰/PC 모니터 화면을 재촬영한 사진(픽셀 격자, 모아레 무늬, 화면 베젤·UI 아이콘 노출), 앱·웹 UI 스크린샷 캡처, 인터넷/뉴스/공공기관 이미지, 워터마크가 있는 사진, AI 생성 합성 이미지, 인위적인 포토샵 편집·스티커 합성 사진은 false로 차단하고 tamperingRisk를 "high" 또는 "medium"으로 지정하세요.',
      '3) isSameDrainLocation: 사진 1과 사진 2가 물리적으로 동일한 위치의 같은 빗물받이인지 검증하세요. 철제 격자 살의 개수·방향·간격, 배수구 테두리 콘크리트/아스팔트 균열·얼룩, 주변 보도블록 패턴·연석·배경 지형지물이 일치해야 합니다. 전혀 다른 장소나 다른 빗물받이 사진 두 장을 조합한 경우 반드시 isSameDrainLocation=false로 차단하세요.',
      '4) isDifferentPhotoNotDuplicate: 같은 사진 1장을 잘라내기(crop), 회전, 좌우 반전, 밝기/필터 보정, 확대만 하여 전·후 사진처럼 중복 제출한 경우 반드시 isDifferentPhotoNotDuplicate=false로 차단하세요.',
      '5) showsActualCleanupImprovement: 사진 1(청소 전)에는 낙엽·담배꽁초·비닐·쓰레기·토사·덮개 등 실제 청소 대상 이물질이나 막힘이 관찰되어야 하며, 사진 2(청소 후)에서는 해당 이물질이 실제로 제거되어 격자 구멍과 배수구 주변이 뚜렷하게 깨끗해졌음이 입증되어야 합니다. 청소 전부터 이미 완전히 깨끗한 사진, 청소 후에도 여전히 막혀 있거나 개선이 불분명한 사진, 청소 전·후 순서가 거꾸로 된 사진은 모두 showsActualCleanupImprovement=false로 차단하세요.',
      '',
      '판정 규칙:',
      '- 사진이 너무 어둡거나 초점이 심하게 흐려 동일 장소 여부나 청소 개선 여부를 확신할 수 없는 경우에도 approved=false로 보수적으로 판정하세요.',
      '- approved=true는 위 5가지가 모두 true이고 tamperingRisk="low"이며 confidence >= 0.80일 때만 허용됩니다.',
      '- 모든 설명 문장(beforeStateSummary, afterStateSummary, reason)은 반드시 한국어로만 명확하고 구체적으로 작성하세요(영어 금지).',
      address ? `참고 신고 위치: ${address.slice(0, 120)}` : '',
      description ? `사용자 활동 설명: ${description.slice(0, 300)}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const responseSchema = {
      type: Type.OBJECT,
      properties: {
        approved: {
          type: Type.BOOLEAN,
          description: '5가지 기준을 모두 통과하고 부정/허위 의심이 없을 때만 true',
        },
        bothAreRealOutdoorDrains: {
          type: Type.BOOLEAN,
          description: '전·후 두 사진 모두 실제 야외 빗물받이/우수배수구 사진인지 여부',
        },
        isAuthenticLivePhoto: {
          type: Type.BOOLEAN,
          description: '화면 재촬영·캡처·AI합성·웹이미지가 아닌 실제 현장 촬영 사진인지 여부',
        },
        isSameDrainLocation: {
          type: Type.BOOLEAN,
          description: '청소 전과 청소 후 사진이 물리적으로 동일한 빗물받이·장소인지 여부',
        },
        isDifferentPhotoNotDuplicate: {
          type: Type.BOOLEAN,
          description: '동일 사진을 자르기·회전·보정한 중복 이미지가 아닌 서로 다른 시점 촬영인지 여부',
        },
        showsActualCleanupImprovement: {
          type: Type.BOOLEAN,
          description: '청소 전 이물질/막힘이 청소 후 실제로 제거되어 배수구가 깨끗해졌는지 여부',
        },
        tamperingRisk: {
          type: Type.STRING,
          description: '허위/위변조/재촬영 의심 수준: low, medium, high 중 하나',
        },
        rejectionCode: {
          type: Type.STRING,
          description:
            'NONE, NOT_A_DRAIN, FAKE_OR_SCREEN_PHOTO, AI_GENERATED_OR_EDITED, DUPLICATE_OR_SIMILAR_PHOTO, DIFFERENT_LOCATION, NO_CLEANUP_IMPROVEMENT, REVERSED_BEFORE_AFTER, LOW_CONFIDENCE 중 하나',
        },
        confidence: {
          type: Type.NUMBER,
          description: '검증 판정 신뢰도 (0.0 ~ 1.0)',
        },
        beforeStateSummary: {
          type: Type.STRING,
          description: '사진 1(청소 전)에서 관찰된 실제 상태 1문장 요약',
        },
        afterStateSummary: {
          type: Type.STRING,
          description: '사진 2(청소 후)에서 관찰된 실제 상태 1문장 요약',
        },
        reason: {
          type: Type.STRING,
          description: '승인 근거 또는 거절된 구체적 사유와 재촬영 안내',
        },
      },
      required: [
        'approved',
        'bothAreRealOutdoorDrains',
        'isAuthenticLivePhoto',
        'isSameDrainLocation',
        'isDifferentPhotoNotDuplicate',
        'showsActualCleanupImprovement',
        'tamperingRisk',
        'rejectionCode',
        'confidence',
        'beforeStateSummary',
        'afterStateSummary',
        'reason',
      ],
    };

    const contents = {
      parts: [
        { text: '[사진 1: 청소 전(Before) 사진]' },
        {
          inlineData: {
            mimeType: beforePart.mimeType,
            data: beforePart.cleanBase64,
          },
        },
        { text: '[사진 2: 청소 후(After) 사진]' },
        {
          inlineData: {
            mimeType: afterPart.mimeType,
            data: afterPart.cleanBase64,
          },
        },
        { text: promptText },
      ],
    };

    const requestStartedAt = Date.now();
    const TOTAL_DEADLINE_MS = 12500;
    const attempts: Array<{
      model: string;
      delayMs: number;
      maxTimeoutMs: number;
    }> = [
      {
        model: 'gemini-3.5-flash-lite',
        delayMs: 0,
        maxTimeoutMs: 8000,
      },
      {
        model: 'gemini-3.5-flash-lite',
        delayMs: 250,
        maxTimeoutMs: 6000,
      },
    ];

    let responseText: string | undefined;
    let usedModel = 'gemini-3.5-flash-lite';
    let lastError: unknown = null;

    for (const attempt of attempts) {
      const elapsed = Date.now() - requestStartedAt;
      const remainingBeforeDelay = TOTAL_DEADLINE_MS - elapsed;
      if (remainingBeforeDelay < 2200) {
        break;
      }
      if (attempt.delayMs > 0) {
        await new Promise((r) =>
          setTimeout(r, Math.min(attempt.delayMs, remainingBeforeDelay - 2000)),
        );
      }
      const attemptTimeoutMs = Math.min(
        attempt.maxTimeoutMs,
        Math.max(2000, TOTAL_DEADLINE_MS - (Date.now() - requestStartedAt)),
      );
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), attemptTimeoutMs);
        let response;
        try {
          response = await ai.models.generateContent({
            model: attempt.model,
            contents,
            config: {
              abortSignal: controller.signal,
              systemInstruction:
                '당신은 도시 침수 예방 서비스 수호대의 청소 인증 정밀 심사관입니다. 모든 설명(beforeStateSummary, afterStateSummary, reason)은 반드시 자연스러운 한국어로만 작성하세요. 영어를 출력하지 마세요.',
              responseMimeType: 'application/json',
              responseSchema,
            },
          });
        } finally {
          clearTimeout(timer);
        }
        responseText = response.text;
        usedModel = attempt.model;
        if (responseText && responseText.trim()) {
          break;
        }
      } catch (err: unknown) {
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err);
        const isTransient =
          msg.includes('503') ||
          msg.includes('UNAVAILABLE') ||
          msg.includes('high demand') ||
          msg.includes('429') ||
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('500') ||
          msg.includes('INTERNAL') ||
          msg.includes('abort') ||
          msg.includes('Abort') ||
          msg.includes('fetch');
        if (!isTransient) {
          throw err;
        }
        console.warn(
          `[Gemini Cleanup Verify] ${attempt.model} 일시 오류로 재시도:`,
          msg.slice(0, 160),
        );
      }
    }

    if (!responseText || !responseText.trim()) {
      throw lastError ?? new Error('AI 청소 인증 응답을 받지 못했습니다.');
    }

    const parsed = JSON.parse(responseText.trim()) as Record<string, unknown>;
    const bothAreRealOutdoorDrains = parsed.bothAreRealOutdoorDrains === true;
    const isAuthenticLivePhoto = parsed.isAuthenticLivePhoto === true;
    const isSameDrainLocation = parsed.isSameDrainLocation === true;
    const isDifferentPhotoNotDuplicate = parsed.isDifferentPhotoNotDuplicate === true;
    const showsActualCleanupImprovement = parsed.showsActualCleanupImprovement === true;
    const tamperingRisk =
      parsed.tamperingRisk === 'low' ||
      parsed.tamperingRisk === 'medium' ||
      parsed.tamperingRisk === 'high'
        ? parsed.tamperingRisk
        : 'high';
    const confidence = Math.max(0, Math.min(1, Number(parsed.confidence) || 0));

    // Deterministic server-side approval gate (never rely solely on model boolean)
    const verified =
      parsed.approved === true &&
      bothAreRealOutdoorDrains &&
      isAuthenticLivePhoto &&
      isSameDrainLocation &&
      isDifferentPhotoNotDuplicate &&
      showsActualCleanupImprovement &&
      tamperingRisk === 'low' &&
      confidence >= 0.78;

    const inferredRejectionCode = verified
      ? 'NONE'
      : parsed.rejectionCode && parsed.rejectionCode !== 'NONE'
        ? String(parsed.rejectionCode)
        : !bothAreRealOutdoorDrains
          ? 'NOT_A_DRAIN'
          : !isAuthenticLivePhoto || tamperingRisk !== 'low'
            ? 'FAKE_OR_SCREEN_PHOTO'
            : !isDifferentPhotoNotDuplicate
              ? 'DUPLICATE_OR_SIMILAR_PHOTO'
              : !isSameDrainLocation
                ? 'DIFFERENT_LOCATION'
                : !showsActualCleanupImprovement
                  ? 'NO_CLEANUP_IMPROVEMENT'
                  : 'LOW_CONFIDENCE';

    const verifiedAt = new Date().toISOString();
    const payload = {
      verified,
      source: 'gemini-ai',
      model: usedModel,
      verifiedAt,
      result: {
        approved: verified,
        bothAreRealOutdoorDrains,
        isAuthenticLivePhoto,
        isSameDrainLocation,
        isDifferentPhotoNotDuplicate,
        showsActualCleanupImprovement,
        tamperingRisk,
        rejectionCode: inferredRejectionCode,
        confidence,
        beforeStateSummary: String(parsed.beforeStateSummary || ''),
        afterStateSummary: String(parsed.afterStateSummary || ''),
        reason:
          String(parsed.reason || '').trim() ||
          (verified
            ? '동일 빗물받이의 실제 청소 전·후 개선이 확인되었습니다.'
            : '실제 청소 전·후 빗물받이 인증 기준을 충족하지 않아 승인되지 않았습니다.'),
        model: usedModel,
        verifiedAt,
      },
    };

    setCached(cacheKey, payload, 3 * 60 * 1000);
    res.json(payload);
  } catch (err: unknown) {
    const rawMsg = err instanceof Error ? err.message : 'AI 청소 인증 검증 중 오류가 발생했습니다.';
    const isBillingError =
      rawMsg.includes('402') ||
      rawMsg.includes('prepayment credits') ||
      rawMsg.includes('credits are depleted') ||
      rawMsg.includes('BILLING');
    const isQuota = rawMsg.includes('429') || rawMsg.includes('RESOURCE_EXHAUSTED');
    const isUnavailable =
      rawMsg.includes('503') ||
      rawMsg.includes('UNAVAILABLE') ||
      rawMsg.includes('high demand') ||
      rawMsg.includes('abort') ||
      rawMsg.includes('Abort') ||
      rawMsg.includes('ETIMEDOUT');
    const isAuthError =
      rawMsg.includes('403') ||
      rawMsg.includes('PERMISSION_DENIED') ||
      rawMsg.includes('API_KEY_INVALID');

    const status = isBillingError ? 402 : isQuota ? 429 : isUnavailable ? 503 : isAuthError ? 403 : 500;
    const friendlyError = isBillingError
      ? 'AI 프로젝트 크레딧이 모두 소진되었습니다. AI Studio 프로젝트 결제·크레딧을 충전한 후 다시 이용해 주세요.'
      : isQuota
        ? 'AI 검증 요청 한도를 초과했습니다. 잠시 후 다시 시도해 주세요.'
        : isUnavailable
          ? 'AI 사진 검증 서버 응답이 일시적으로 지연되고 있습니다. 잠시 후 다시 시도해 주세요.'
          : isAuthError
            ? 'Gemini API 키 설정 확인이 필요합니다. Settings > Secrets에서 API 키를 확인해 주세요.'
            : '청소 사진 AI 검증 중 일시적인 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.';

    res.status(status).json({
      error: friendlyError,
      code: isBillingError
        ? 'BILLING_CREDITS_DEPLETED'
        : isQuota
          ? 'QUOTA_EXCEEDED'
          : isUnavailable
            ? 'SERVICE_UNAVAILABLE'
            : isAuthError
              ? 'API_KEY_ERROR'
              : 'AI_VERIFY_FAILED',
    });
  }
});

// 2-2. Suho-dae Smart AI Agent Endpoint (Gemini Function Calling)
app.post('/api/ai/chat', async (req: Request, res: Response) => {
  try {
    const body = req.body as {
      messages?: Array<{ role?: string; text?: string }>;
      context?: {
        district?: string;
        dong?: string;
        address?: string;
        weatherLabel?: string;
        precipitationMm?: number;
        dailyPrecipitationMm?: number | null;
        todayReports?: number;
        cleaningInProgress?: number;
        resolvedCount?: number;
        pointsBalance?: number;
        isEmergencyRecommended?: boolean;
        nearestShelter?: {
          id?: string;
          name?: string;
          category?: string;
          address?: string;
          distanceMeters?: number;
          capacityStatus?: string;
          lat?: number;
          lng?: number;
        } | null;
        nearbyDrainSummary?: {
          totalCount?: number;
          dangerCount?: number;
          cautionCount?: number;
          normalCount?: number;
          inspectingCount?: number;
          needsCleaningCount?: number;
          closestProblemDrain?: {
            id?: string;
            name?: string;
            status?: string;
            address?: string;
            distanceMeters?: number;
          } | null;
        } | null;
        nearbyFloodZones?: Array<{
          id?: string;
          name?: string;
          level?: 'danger' | 'caution';
          levelLabel?: string;
          expectedDepth?: string;
          distanceMeters?: number;
          summary?: string;
        }>;
      };
    };

    const rawMessages = Array.isArray(body?.messages) ? body.messages : [];
    const sanitizedMessages = rawMessages
      .filter(
        (m) =>
          m &&
          (m.role === 'user' || m.role === 'assistant') &&
          typeof m.text === 'string' &&
          m.text.trim().length > 0,
      )
      .slice(-12)
      .map((m) => ({
        role: m.role === 'assistant' ? ('model' as const) : ('user' as const),
        parts: [{ text: m.text!.trim().slice(0, 1000) }],
      }));

    if (
      sanitizedMessages.length === 0 ||
      sanitizedMessages[sanitizedMessages.length - 1].role !== 'user'
    ) {
      res.status(400).json({ error: '질문 내용을 입력해 주세요.' });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error: 'GEMINI_API_KEY가 서버 환경 변수에 설정되어 있지 않습니다.',
        code: 'MISSING_API_KEY',
      });
      return;
    }

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });

    const ctx = body?.context || {};
    const districtName =
      typeof ctx.district === 'string' && ctx.district.trim()
        ? ctx.district.trim().slice(0, 60)
        : '서울특별시';
    const dongName =
      typeof ctx.dong === 'string' && ctx.dong.trim() ? ctx.dong.trim().slice(0, 60) : '';
    const weatherLabel =
      typeof ctx.weatherLabel === 'string' && ctx.weatherLabel.trim()
        ? ctx.weatherLabel.trim().slice(0, 80)
        : '맑음';
    const precipitationMm = Number.isFinite(Number(ctx.precipitationMm))
      ? Number(ctx.precipitationMm)
      : 0;
    const dailyPrecipitationMm =
      ctx.dailyPrecipitationMm !== null &&
      ctx.dailyPrecipitationMm !== undefined &&
      Number.isFinite(Number(ctx.dailyPrecipitationMm))
        ? Number(ctx.dailyPrecipitationMm)
        : null;
    const todayReports = Number.isFinite(Number(ctx.todayReports)) ? Number(ctx.todayReports) : 0;
    const cleaningInProgress = Number.isFinite(Number(ctx.cleaningInProgress))
      ? Number(ctx.cleaningInProgress)
      : 0;
    const resolvedCount = Number.isFinite(Number(ctx.resolvedCount))
      ? Number(ctx.resolvedCount)
      : 0;
    const pointsBalance = Number.isFinite(Number(ctx.pointsBalance))
      ? Number(ctx.pointsBalance)
      : 0;
    const isEmergency = Boolean(ctx.isEmergencyRecommended) || precipitationMm >= 15;
    const nearestShelter = ctx.nearestShelter ?? null;
    const drainSummary = ctx.nearbyDrainSummary ?? null;
    const nearbyFloodZones = Array.isArray(ctx.nearbyFloodZones) ? ctx.nearbyFloodZones.slice(0, 3) : [];

    const areaDisplay =
      dongName && dongName !== '위치 확인 중...' && dongName !== districtName
        ? `${districtName} ${dongName}`
        : districtName;

    const navigateToShelterDeclaration: FunctionDeclaration = {
      name: 'navigate_to_shelter',
      description:
        '사용자가 "대피소 알려줘", "어디로 피해?", "가장 가까운 대피소로 안내해 줘", "길안내 해줘" 등 대피 또는 대피소 길안내를 요청할 때 즉시 호출하여 최단 거리 대피소로 지도 이동 및 길안내 모드를 실행합니다.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          shelterCategory: {
            type: Type.STRING,
            description: '선호 대피소 구분 (전체, 학교, 관공서, 경로당, 공공시설, 기타시설 중 하나)',
          },
          startNavigation: {
            type: Type.BOOLEAN,
            description: '즉시 길안내 모드를 실행할지 여부 (기본 true)',
          },
        },
        required: ['startNavigation'],
      },
    };

    const findNearbyDrainsDeclaration: FunctionDeclaration = {
      name: 'find_nearby_drains',
      description:
        '사용자가 "주변 빗물받이 어디 있어?", "근처에 막힌 빗물받이 찾아줘", "청소할 곳 찾아줘", "청소가 필요한 곳 보여줘" 등 빗물받이 탐색 및 상태 필터링을 요청할 때 즉시 호출합니다.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          statusFilter: {
            type: Type.STRING,
            description:
              '필터링할 빗물받이 상태: needs_cleaning(막힘·청소필요), danger(위험), caution(주의), normal(양호·정상), inspecting(점검중), all(전체)',
          },
          openList: {
            type: Type.BOOLEAN,
            description: '필터링된 빗물받이 목록 드로어도 함께 열지 여부',
          },
        },
        required: ['statusFilter'],
      },
    };

    const openDrainReportDeclaration: FunctionDeclaration = {
      name: 'open_drain_report',
      description:
        '사용자가 "여기 빗물받이 막혔다고 신고할래", "제보하기 열어줘", "사진 찍어서 신고", "청소 인증할래" 등 빗물받이 상태 제보 또는 청소 인증 화면 실행을 요청할 때 즉시 호출합니다.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          reportMode: {
            type: Type.STRING,
            description: 'report(빗물받이 상태 신고·사진 제보) 또는 cleanup_cert(청소 전·후 인증)',
          },
        },
        required: ['reportMode'],
      },
    };

    const checkFloodRiskDeclaration: FunctionDeclaration = {
      name: 'check_flood_risk',
      description:
        '사용자가 "지금 여기 위험해?", "현재 동네 침수 위험도 알려줘", "비 많이 와?" 등 현재 위치의 실시간 침수 위험도와 기상 정보를 확인할 때 호출합니다.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          showRiskLayerOnMap: {
            type: Type.BOOLEAN,
            description:
              '사용자가 지도에서 위험 구역 레이어를 보길 원하거나 침수 위험이 높을 때 true, 단순 현황 브리핑이면 false',
          },
        },
        required: ['showRiskLayerOnMap'],
      },
    };

    const navigateAppScreenDeclaration: FunctionDeclaration = {
      name: 'navigate_app_screen',
      description:
        '사용자가 "내 활동 내역 보여줘", "마이페이지로 가자", "포인트 내역", "기프티콘 상점", "커뮤니티", "알림함", "수호 코스" 등 앱 내 특정 화면이나 탭으로 이동하길 원할 때 즉시 호출합니다.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          targetScreen: {
            type: Type.STRING,
            description:
              'profile_activities(마이페이지/내 활동 내역), profile_ledger(포인트 내역), profile_gifticons(기프티콘 상점), community(커뮤니티), notifications(알림 센터), map_course(수호 코스 GPS 드로잉), map_normal(일상 지도), map_emergency(재난 대응 지도), home(홈)',
          },
        },
        required: ['targetScreen'],
      },
    };

    const toolDeclarations: FunctionDeclaration[] = [
      navigateToShelterDeclaration,
      findNearbyDrainsDeclaration,
      openDrainReportDeclaration,
      checkFloodRiskDeclaration,
      navigateAppScreenDeclaration,
    ];

    const systemInstruction = [
      '당신은 도시 침수 예방 및 재난 대응 앱 "수호대(Suho-dae)"의 스마트 AI 에이전트 "수호봇"입니다.',
      '사용자의 요청을 파악해 단순 안내에 그치지 말고, 앱의 실제 기능을 실행할 수 있는 도구를 즉시 호출하세요.',
      '',
      '[행동 규칙 - 반드시 준수]',
      '1) 사용자가 "대피소 알려줘", "어디로 피해?", "길안내 해줘", "가장 가까운 대피소로 안내해 줘" 등 대피 관련 요청을 하면 텍스트로 길게 설명하지 말고 즉시 navigate_to_shelter 함수를 호출하세요.',
      '2) 사용자가 "주변 빗물받이 어디 있어?", "청소할 곳 찾아줘", "근처에 막힌 빗물받이 찾아줘", "양호한 빗물받이 보여줘"라고 하면 즉시 find_nearby_drains 함수를 호출하세요.',
      '3) 사용자가 "여기 빗물받이 막혔다고 신고할래", "제보하기 열어줘", "청소 인증할래"라고 하면 즉시 open_drain_report 함수를 호출하세요.',
      '4) 사용자가 "지금 여기 위험해?", "현재 동네 침수 위험도 알려줘"라고 물으면 즉시 check_flood_risk 함수를 호출하세요.',
      '5) 사용자가 "내 활동 내역 보여줘", "마이페이지로 가자", "기프티콘 바꾸고 싶어", "커뮤니티 가자", "수호 코스 열어줘" 등 특정 메뉴 이동을 말하면 즉시 navigate_app_screen 함수를 호출하세요.',
      '6) 위 기능 실행 요청과 무관한 일반 질문(침수 예방법, 행동요령, 수호대 앱 소개, 포인트 적립 기준 설명 등)일 때만 함수를 호출하지 말고 친절한 한국어 존댓말(2~4문장, 마크다운 기호 없이)로 답변하세요.',
      '7) 함수 실행 후 답변할 때는 텍스트로 장황하게 설명하지 말고, "가장 가까운 OO대피소로 길안내를 시작할게요!"처럼 1~2문장으로 짧고 명확하게 말하세요. (check_flood_risk는 2~3문장 핵심 요약 브리핑)',
      '',
      '[현재 사용자 실시간 컨텍스트]',
      `- 위치: ${areaDisplay}`,
      `- 기상 상태: ${weatherLabel} (시간당 강수량 ${precipitationMm.toFixed(1)}mm/h${dailyPrecipitationMm !== null ? `, 일 누적 ${dailyPrecipitationMm.toFixed(1)}mm` : ''}${isEmergency ? ' · 재난 대응 권장' : ''})`,
      `- 동네 현황: 오늘 제보 ${todayReports}건, 청소 진행중 ${cleaningInProgress}건, 해결 완료 ${resolvedCount}건`,
      `- 보유 포인트: ${pointsBalance.toLocaleString()}P`,
      nearestShelter
        ? `- 최단거리 대피소: ${nearestShelter.name} (${nearestShelter.category || '대피소'}, 약 ${nearestShelter.distanceMeters ?? 0}m)`
        : '- 최단거리 대피소: 지도 조회 가능',
      drainSummary
        ? `- 주변 빗물받이 요약: 총 ${drainSummary.totalCount ?? 0}개 (위험 ${drainSummary.dangerCount ?? 0}, 주의 ${drainSummary.cautionCount ?? 0}, 정상 ${drainSummary.normalCount ?? 0})`
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    const tools = [{ functionDeclarations: toolDeclarations }];
    const requestStartedAt = Date.now();
    const TOTAL_DEADLINE_MS = 13500;
    const attempts: Array<{ model: string; thinkingLevel?: ThinkingLevel; maxTimeoutMs: number }> = [
      { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW, maxTimeoutMs: 7500 },
      { model: 'gemini-3.5-flash-lite', maxTimeoutMs: 6500 },
    ];

    let firstResponse: Awaited<ReturnType<typeof ai.models.generateContent>> | null = null;
    let usedModel = attempts[0].model;
    let lastError: unknown = null;

    for (const attempt of attempts) {
      const remaining = TOTAL_DEADLINE_MS - (Date.now() - requestStartedAt);
      if (remaining < 2200) break;

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), Math.min(attempt.maxTimeoutMs, remaining));
      try {
        const resp = await ai.models.generateContent({
          model: attempt.model,
          contents: sanitizedMessages,
          config: {
            abortSignal: controller.signal,
            systemInstruction,
            tools,
            ...(attempt.thinkingLevel
              ? { thinkingConfig: { thinkingLevel: attempt.thinkingLevel } }
              : {}),
          },
        });
        firstResponse = resp;
        usedModel = attempt.model;
        break;
      } catch (err: unknown) {
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err);
        const isTransient =
          msg.includes('503') ||
          msg.includes('UNAVAILABLE') ||
          msg.includes('429') ||
          msg.includes('RESOURCE_EXHAUSTED') ||
          msg.includes('500') ||
          msg.includes('abort') ||
          msg.includes('Abort') ||
          msg.includes('fetch');
        if (!isTransient) {
          throw err;
        }
        console.warn(`[Gemini Agent] ${attempt.model} fallback retry:`, msg.slice(0, 140));
      } finally {
        clearTimeout(timer);
      }
    }

    if (!firstResponse) {
      throw lastError ?? new Error('수호봇 응답을 생성하지 못했습니다.');
    }

    const functionCalls = firstResponse.functionCalls;
    let reply = '';
    let clientAction: Record<string, unknown> | null = null;

    if (functionCalls && functionCalls.length > 0) {
      const fc = functionCalls[0];
      const fnName = fc.name || '';
      const fnArgs = (fc.args || {}) as Record<string, unknown>;

      let toolResponsePayload: Record<string, unknown> = { ok: true };
      let fallbackReply = '요청하신 기능을 바로 실행해 드릴게요!';

      if (fnName === 'navigate_to_shelter') {
        const startNavigation = fnArgs.startNavigation !== false;
        const shelterCategory =
          typeof fnArgs.shelterCategory === 'string' && fnArgs.shelterCategory.trim()
            ? fnArgs.shelterCategory.trim()
            : '전체';
        const shelterName = nearestShelter?.name || '가까운 안전 대피소';
        const distanceMeters = Number(nearestShelter?.distanceMeters ?? 0);

        toolResponsePayload = {
          executed: true,
          shelterId: nearestShelter?.id || '',
          shelterName,
          shelterCategory: nearestShelter?.category || shelterCategory,
          distanceMeters,
          address: nearestShelter?.address || areaDisplay,
          capacityStatus: nearestShelter?.capacityStatus || '여유',
          startNavigation,
        };
        clientAction = {
          type: 'navigate_to_shelter',
          badge: '대피소 길안내 실행',
          shelterId: nearestShelter?.id || '',
          shelterName,
          shelterCategory,
          distanceMeters,
          startNavigation,
        };
        fallbackReply =
          distanceMeters > 0
            ? `가장 가까운 ${shelterName}(약 ${distanceMeters}m)로 길안내를 시작할게요!`
            : `가장 가까운 ${shelterName}로 길안내를 시작할게요!`;
      } else if (fnName === 'find_nearby_drains') {
        const rawFilter = typeof fnArgs.statusFilter === 'string' ? fnArgs.statusFilter : 'needs_cleaning';
        const allowedFilters = ['needs_cleaning', 'danger', 'caution', 'normal', 'inspecting', 'all'];
        const statusFilter = allowedFilters.includes(rawFilter) ? rawFilter : 'needs_cleaning';
        const openList = fnArgs.openList === true;

        const matchingCount =
          statusFilter === 'needs_cleaning'
            ? Number(drainSummary?.needsCleaningCount ?? (Number(drainSummary?.dangerCount ?? 0) + Number(drainSummary?.cautionCount ?? 0)))
            : statusFilter === 'danger'
              ? Number(drainSummary?.dangerCount ?? 0)
              : statusFilter === 'caution'
                ? Number(drainSummary?.cautionCount ?? 0)
                : statusFilter === 'normal'
                  ? Number(drainSummary?.normalCount ?? 0)
                  : statusFilter === 'inspecting'
                    ? Number(drainSummary?.inspectingCount ?? 0)
                    : Number(drainSummary?.totalCount ?? 0);

        const filterLabelMap: Record<string, string> = {
          needs_cleaning: '청소가 필요한(막힘·주의) 빗물받이',
          danger: '막힘 위험 빗물받이',
          caution: '주의 상태 빗물받이',
          normal: '정상(양호) 빗물받이',
          inspecting: '점검 중인 빗물받이',
          all: '전체 빗물받이',
        };

        toolResponsePayload = {
          executed: true,
          statusFilter,
          filterLabel: filterLabelMap[statusFilter],
          matchingCount,
          closestProblemDrain: drainSummary?.closestProblemDrain || null,
          openList,
        };
        clientAction = {
          type: 'find_nearby_drains',
          badge: `${filterLabelMap[statusFilter]} 표시`,
          statusFilter,
          matchingCount,
          openList,
        };
        fallbackReply = `주변 ${filterLabelMap[statusFilter]} ${matchingCount}곳을 지도에 띄워드릴게요!`;
      } else if (fnName === 'open_drain_report') {
        const reportMode = fnArgs.reportMode === 'cleanup_cert' ? 'cleanup_cert' : 'report';
        toolResponsePayload = {
          executed: true,
          reportMode,
        };
        clientAction = {
          type: 'open_drain_report',
          badge: reportMode === 'cleanup_cert' ? '청소 인증 열기' : '제보·신고 화면 열기',
          reportMode,
        };
        fallbackReply =
          reportMode === 'cleanup_cert'
            ? '청소 전·후 사진 인증(+100P) 화면을 바로 열어드릴게요!'
            : '빗물받이 사진 촬영 및 상태 제보 화면을 바로 열어드릴게요!';
      } else if (fnName === 'check_flood_risk') {
        const dangerZoneCount = nearbyFloodZones.filter((z) => z.level === 'danger').length;
        const cautionZoneCount = nearbyFloodZones.filter((z) => z.level === 'caution').length;
        const closestZone = nearbyFloodZones[0] ?? null;
        const isElevated =
          precipitationMm >= 15 ||
          Boolean(closestZone && closestZone.level === 'danger' && Number(closestZone.distanceMeters ?? 9999) <= 700);
        const showRiskLayerOnMap = Boolean(fnArgs.showRiskLayerOnMap) || isElevated;
        const riskLevelLabel =
          precipitationMm >= 30
            ? '매우 위험 (호우 경보)'
            : precipitationMm >= 15
              ? '위험 (집중 호우)'
              : isElevated
                ? '주의 (인근 침수 위험 구역)'
                : '보통 · 안전';

        toolResponsePayload = {
          executed: true,
          area: areaDisplay,
          weatherLabel,
          precipitationMm,
          dailyPrecipitationMm,
          riskLevelLabel,
          isElevated,
          showRiskLayerOnMap,
          dangerZoneCount,
          cautionZoneCount,
          closestZone,
          needsCleaningDrains: Number(drainSummary?.needsCleaningCount ?? 0),
        };
        clientAction = {
          type: 'check_flood_risk',
          badge: showRiskLayerOnMap ? '위험 구역 지도 실행' : '실시간 위험도 브리핑',
          showRiskLayerOnMap,
          isElevated,
          riskLevelLabel,
          weatherLabel,
          precipitationMm,
          closestZoneName: closestZone?.name || null,
          closestZoneDistance: closestZone?.distanceMeters ?? null,
          needsCleaningCount: Number(drainSummary?.needsCleaningCount ?? 0),
        };
        fallbackReply = showRiskLayerOnMap
          ? `${areaDisplay} 현재 기상은 '${weatherLabel}'(${precipitationMm.toFixed(1)}mm/h), 위험도 '${riskLevelLabel}' 상태예요. 지도에 침수 위험 구역 레이어를 바로 켜드릴게요!`
          : `${areaDisplay} 현재 기상은 '${weatherLabel}'(${precipitationMm.toFixed(1)}mm/h)이며 침수 위험도는 '${riskLevelLabel}' 수준이에요.${closestZone ? ` 가장 가까운 주의 구역은 ${closestZone.name}(약 ${closestZone.distanceMeters ?? 0}m)입니다.` : ''}`;
      } else if (fnName === 'navigate_app_screen') {
        const rawTarget = typeof fnArgs.targetScreen === 'string' ? fnArgs.targetScreen : 'home';
        const screenLabels: Record<string, string> = {
          home: '홈',
          map_normal: '빗물받이 일상 지도',
          map_emergency: '재난 대응 지도',
          map_course: '수호 코스(GPS 드로잉)',
          report: '빗물받이 제보하기',
          community: '커뮤니티',
          profile_activities: '마이페이지(내 활동 내역)',
          profile_ledger: '포인트 내역',
          profile_gifticons: '기프티콘 상점',
          notifications: '알림 센터',
        };
        const targetScreen = screenLabels[rawTarget] ? rawTarget : 'profile_activities';
        const screenLabel = screenLabels[targetScreen];

        toolResponsePayload = {
          executed: true,
          targetScreen,
          screenLabel,
        };
        clientAction = {
          type: 'navigate_app_screen',
          badge: `${screenLabel} 이동`,
          targetScreen,
          screenLabel,
        };
        fallbackReply = `${screenLabel} 화면으로 바로 이동할게요!`;
      }

      // Send Turn 2 functionResponse back to Gemini for a grounded, concise confirmation reply
      const previousContent = firstResponse.candidates?.[0]?.content;
      const remainingMs = TOTAL_DEADLINE_MS - (Date.now() - requestStartedAt);

      if (previousContent && remainingMs >= 2000) {
        const controller2 = new AbortController();
        const timer2 = setTimeout(() => controller2.abort(), Math.min(4800, remainingMs));
        try {
          const secondResponse = await ai.models.generateContent({
            model: usedModel,
            contents: [
              ...sanitizedMessages,
              previousContent,
              {
                role: 'user',
                parts: [
                  {
                    functionResponse: {
                      id: fc.id,
                      name: fnName,
                      response: toolResponsePayload,
                    },
                  },
                ],
              },
            ],
            config: {
              abortSignal: controller2.signal,
              systemInstruction,
              tools,
              ...(usedModel === 'gemini-4-hydrogen'
                ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                : {}),
            },
          });
          reply = (secondResponse.text || '').trim() || fallbackReply;
        } catch {
          reply = fallbackReply;
        } finally {
          clearTimeout(timer2);
        }
      } else {
        reply = fallbackReply;
      }
    } else {
      reply = (firstResponse.text || '').trim();
    }

    if (!reply) {
      reply = '질문을 다시 한 번 말씀해 주시면 바로 도와드릴게요!';
    }

    res.json({
      reply,
      clientAction,
      model: usedModel,
      answeredAt: new Date().toISOString(),
    });
  } catch (err: unknown) {
    const rawMsg = err instanceof Error ? err.message : '챗봇 응답 중 오류가 발생했습니다.';
    const isBillingError =
      rawMsg.includes('402') ||
      rawMsg.includes('prepayment credits') ||
      rawMsg.includes('credits are depleted') ||
      rawMsg.includes('BILLING');
    const isQuota = rawMsg.includes('429') || rawMsg.includes('RESOURCE_EXHAUSTED');
    const isUnavailable =
      rawMsg.includes('503') ||
      rawMsg.includes('UNAVAILABLE') ||
      rawMsg.includes('abort') ||
      rawMsg.includes('Abort') ||
      rawMsg.includes('ETIMEDOUT');
    const isAuthError =
      rawMsg.includes('403') ||
      rawMsg.includes('PERMISSION_DENIED') ||
      rawMsg.includes('API_KEY_INVALID');

    const status = isBillingError ? 402 : isQuota ? 429 : isUnavailable ? 503 : isAuthError ? 403 : 500;
    const friendlyError = isBillingError
      ? 'AI 프로젝트 크레딧이 모두 소진되었습니다. AI Studio 프로젝트 결제·크레딧을 충전한 후 다시 이용해 주세요.'
      : isQuota
        ? '요청이 많아 잠시 대기 중이에요. 10초 뒤 다시 질문해 주세요.'
        : isUnavailable
          ? '수호봇 응답이 일시적으로 지연되고 있어요. 잠시 후 다시 시도해 주세요.'
          : isAuthError
            ? '서버 AI 키 확인이 필요합니다.'
            : '답변을 불러오는 중 문제가 발생했어요. 다시 시도해 주세요.';

    res.status(status).json({
      error: friendlyError,
      code: isBillingError
        ? 'BILLING_CREDITS_DEPLETED'
        : isQuota
          ? 'QUOTA_EXCEEDED'
          : isUnavailable
            ? 'SERVICE_UNAVAILABLE'
            : isAuthError
              ? 'API_KEY_ERROR'
              : 'AI_CHAT_FAILED',
    });
  }
});

// 3. KMA Ultra Short-Term Forecast (API Hub nph-dfs_vsrt_grd + data.go.kr fallback) & Mode Recommendation
app.get('/api/weather-mode', async (req: Request, res: Response) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    res.status(400).json({ error: '유효한 위도·경도 좌표가 필요합니다.' });
    return;
  }
  const district = typeof req.query.district === 'string' && req.query.district.trim() ? req.query.district : '현재 위치';

  res.setHeader('Cache-Control', 'no-store');
  const { nx, ny } = toKmaGrid(lat, lng);
  const kmaHubKey = process.env.KMA_API_HUB_KEY?.trim();
  const kmaKey = process.env.KMA_API_KEY?.trim();
  const cacheKey = `kma:${nx}:${ny}`;
  const cached = getCached<Record<string, unknown>>(cacheKey);
  if (cached) {
    if (cached.dailyPrecipitationMm == null && kmaHubKey) {
      const dailyInfo = await fetchKmaApiHubDailyPrecip(lat, lng, kmaHubKey);
      if (dailyInfo) {
        const updated = {
          ...cached,
          dailyPrecipitationMm: dailyInfo.dailyPrecipitationMm,
          dailyStationName: dailyInfo.stationName,
        };
        setCached(cacheKey, updated, 5 * 60 * 1000);
        res.json({ ...updated, district });
        return;
      }
    }
    res.json({ ...cached, district });
    return;
  }

  if (kmaHubKey) {
    try {
      const clampedX = Math.max(1, Math.min(KMA_GRID_NX, nx));
      const clampedY = Math.max(1, Math.min(KMA_GRID_NY, ny));
      const gridIdx = (clampedY - 1) * KMA_GRID_NX + (clampedX - 1);

      const candidates = getKmaVsrtCandidates();
      let selected: { tmfc: string; tmef: string } | null = null;
      let t1hGrid: number[] | null = null;

      const firstBatch = candidates.slice(0, 3);
      const firstGrids = await Promise.all(
        firstBatch.map((c) => fetchKmaApiHubGridVar(c.tmfc, c.tmef, 'T1H', kmaHubKey)),
      );
      for (let i = 0; i < firstBatch.length; i += 1) {
        const grid = firstGrids[i];
        if (grid && grid.length >= KMA_GRID_TOTAL) {
          selected = firstBatch[i];
          t1hGrid = grid;
          break;
        }
      }

      if (!selected) {
        for (const candidate of candidates.slice(3)) {
          const grid = await fetchKmaApiHubGridVar(candidate.tmfc, candidate.tmef, 'T1H', kmaHubKey);
          if (grid && grid.length >= KMA_GRID_TOTAL) {
            selected = candidate;
            t1hGrid = grid;
            break;
          }
        }
      }

      if (selected && t1hGrid) {
        const [rn1Grid, ptyGrid, skyGrid, dailyInfo] = await Promise.all([
          fetchKmaApiHubGridVar(selected.tmfc, selected.tmef, 'RN1', kmaHubKey),
          fetchKmaApiHubGridVar(selected.tmfc, selected.tmef, 'PTY', kmaHubKey),
          fetchKmaApiHubGridVar(selected.tmfc, selected.tmef, 'SKY', kmaHubKey),
          fetchKmaApiHubDailyPrecip(lat, lng, kmaHubKey),
        ]);

        const rawTemp = t1hGrid[gridIdx];
        const rawRn1 = rn1Grid ? rn1Grid[gridIdx] : 0;
        const rawPty = ptyGrid ? ptyGrid[gridIdx] : 0;
        const rawSky = skyGrid ? skyGrid[gridIdx] : 1;

        const temperatureC = rawTemp !== undefined && rawTemp > -50 ? Number(rawTemp.toFixed(1)) : null;
        const precipitationMm = rawRn1 !== undefined && rawRn1 >= 0 ? Number(rawRn1.toFixed(1)) : 0;
        const dailyPrecipitationMm = dailyInfo ? dailyInfo.dailyPrecipitationMm : null;
        const ptyCode = rawPty !== undefined && rawPty >= 0 ? Math.round(rawPty) : 0;
        const skyCode = rawSky !== undefined && rawSky >= 1 ? Math.round(rawSky) : 1;
        const recommendedMode = precipitationMm >= 15 ? 'emergency' : 'normal';

        const payload = {
          source: 'kma-apihub',
          isTestData: false,
          district,
          nx: clampedX,
          ny: clampedY,
          tmfc: selected.tmfc,
          tmef: selected.tmef,
          temperatureC,
          precipitationMm,
          dailyPrecipitationMm,
          dailyStationName: dailyInfo?.stationName ?? null,
          ptyCode,
          skyCode,
          recommendedMode,
          updatedAt: new Date().toISOString(),
          notice: '기상청 API 허브 초단기예보·일강수량 실시간 연동',
        };
        setCached(cacheKey, payload, 5 * 60 * 1000);
        res.json(payload);
        return;
      }
    } catch (err) {
      console.warn('[KMA API Hub] 초단기예보 조회 실패:', err);
    }
  }

  if (!kmaKey) {
    const fallbackPayload = {
      source: 'test-seed',
      isTestData: true,
      district,
      nx,
      ny,
      precipitationMm: 0,
      ptyCode: 0,
      recommendedMode: 'normal',
      updatedAt: new Date().toISOString(),
      notice: '기상청 API 연동 대기 또는 응답 지연으로 기준 데이터를 표시 중입니다.',
    };
    res.json(fallbackPayload);
    return;
  }

  try {
    const { baseDate, baseTime } = getLatestKmaBaseDateTime();
    const url = `https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/getUltraSrtNcst?serviceKey=${encodeURIComponent(
      kmaKey,
    )}&numOfRows=20&pageNo=1&dataType=XML&base_date=${baseDate}&base_time=${baseTime}&nx=${nx}&ny=${ny}`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const upstream = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);

    const text = await upstream.text();
    const parsed = xmlParser.parse(text) as {
      response?: { body?: { items?: { item?: Array<{ category: string; obsrValue: string | number }> } } };
    };

    const items = parsed?.response?.body?.items?.item ?? [];
    const list = Array.isArray(items) ? items : [items];
    const rn1Item = list.find((i) => i?.category === 'RN1');
    const ptyItem = list.find((i) => i?.category === 'PTY');

    const precipitationMm = Number(rn1Item?.obsrValue ?? 0) || 0;
    const ptyCode = Number(ptyItem?.obsrValue ?? 0) || 0;
    const recommendedMode = precipitationMm >= 15 ? 'emergency' : 'normal';

    const payload = {
      source: 'kma-live',
      isTestData: false,
      district,
      nx,
      ny,
      baseDate,
      baseTime,
      precipitationMm,
      ptyCode,
      recommendedMode,
      updatedAt: new Date().toISOString(),
      notice: '기상청 초단기실황 공공 API 실시간 연동 데이터',
    };
    setCached(cacheKey, payload, 5 * 60 * 1000);
    res.json(payload);
  } catch (err: unknown) {
    res.status(502).json({
      source: 'error',
      isTestData: true,
      district,
      nx,
      ny,
      precipitationMm: 0,
      ptyCode: 0,
      recommendedMode: 'normal',
      updatedAt: new Date().toISOString(),
      error: err instanceof Error ? err.message : '기상청 API 조회 실패',
    });
  }
});

// 4. Public Facilities / Flood Risk / Shelters Endpoints
app.get('/api/facilities', async (req: Request, res: Response) => {
  const district = typeof req.query.district === 'string' && req.query.district.trim() ? req.query.district : '전체';
  const publicKey = process.env.PUBLIC_DATA_API_KEY;
  res.json({
    source: publicKey ? 'public-api-ready' : 'test-seed',
    isTestData: !publicKey,
    district,
    updatedAt: new Date().toISOString(),
    notice: publicKey
      ? '공공데이터포털 API 키가 설정되었습니다.'
      : '공공데이터포털 API 키 미연동 상태로 테스트 기준 시설 데이터를 표시합니다.',
  });
});

app.get('/api/flood-risk', (req: Request, res: Response) => {
  const district = typeof req.query.district === 'string' && req.query.district.trim() ? req.query.district : '전체';
  const publicKey = process.env.PUBLIC_DATA_API_KEY;
  res.json({
    source: publicKey ? 'public-api-ready' : 'test-seed',
    isTestData: !publicKey,
    district,
    updatedAt: new Date().toISOString(),
    notice: '상습 침수위험지구 테스트 기준 데이터 (실시간 침수 수위 경보가 아님)',
  });
});

app.get('/api/shelters', (req: Request, res: Response) => {
  const district = typeof req.query.district === 'string' && req.query.district.trim() ? req.query.district : '전체';
  const publicKey = process.env.PUBLIC_DATA_API_KEY;
  res.json({
    source: publicKey ? 'public-api-ready' : 'test-seed',
    isTestData: !publicKey,
    district,
    updatedAt: new Date().toISOString(),
    notice: '행정안전부 수해 대피소 테스트 기준 데이터',
  });
});

// 5. Place Search Proxy (Kakao Local -> OSM Nominatim Korea)
app.get('/api/search-place', async (req: Request, res: Response) => {
  const query = typeof req.query.query === 'string' ? req.query.query.trim() : '';
  if (!query || query.length > 80) {
    res.status(400).json({ error: '유효한 검색어를 입력해 주세요.' });
    return;
  }

  const biasLat = Number(req.query.lat);
  const biasLng = Number(req.query.lng);
  const hasBias =
    Number.isFinite(biasLat) &&
    Number.isFinite(biasLng) &&
    biasLat > 32 &&
    biasLat < 40 &&
    biasLng > 123 &&
    biasLng < 133;

  const kakaoRestKey = process.env.KAKAO_REST_API_KEY;
  if (kakaoRestKey) {
    try {
      const biasParams = hasBias ? `&y=${biasLat}&x=${biasLng}&sort=accuracy` : '';
      const upstream = await fetch(
        `https://dapi.kakao.com/v2/local/search/keyword.json?query=${encodeURIComponent(query)}&size=8${biasParams}`,
        {
          headers: { Authorization: `KakaoAK ${kakaoRestKey}` },
        },
      );
      if (upstream.ok) {
        const data = (await upstream.json()) as {
          documents?: Array<{
            place_name: string;
            road_address_name?: string;
            address_name?: string;
            y: string;
            x: string;
          }>;
        };
        res.json({
          source: 'kakao-local',
          isTestData: false,
          documents: (data.documents ?? []).map((doc) => ({
            placeName: doc.place_name,
            addressName: doc.road_address_name || doc.address_name || '',
            lat: Number(doc.y),
            lng: Number(doc.x),
          })),
        });
        return;
      }
    } catch {
      // Fall through to OSM Nominatim
    }
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const viewboxParam = hasBias
      ? `&viewbox=${(biasLng - 0.15).toFixed(4)},${(biasLat + 0.15).toFixed(4)},${(biasLng + 0.15).toFixed(4)},${(biasLat - 0.15).toFixed(4)}`
      : '';
    const osmRes = await fetch(
      `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(query)}&countrycodes=kr&accept-language=ko&addressdetails=1&limit=8${viewboxParam}`,
      {
        signal: controller.signal,
        headers: {
          'User-Agent': 'SuhoDae-App/1.0 (https://suhodae.kr)',
        },
      },
    );
    clearTimeout(timer);

    if (osmRes.ok) {
      const list = (await osmRes.json()) as Array<{
        name?: string;
        display_name?: string;
        lat: string;
        lon: string;
        address?: Record<string, string>;
      }>;
      const documents = list
        .map((item) => {
          const a = item.address || {};
          const city = a.city || a.province || a.state || '';
          const gu = a.borough || a.city_district || a.county || '';
          const dong =
            a.quarter ||
            a.neighbourhood ||
            (a.suburb && a.suburb !== gu ? a.suburb : '') ||
            a.town ||
            a.village ||
            '';
          const road = [a.road, a.house_number].filter(Boolean).join(' ');
          const cleanAddr = [city, gu, dong, road]
            .filter((v, idx, arr) => Boolean(v) && arr.indexOf(v) === idx)
            .join(' ')
            .trim();
          const placeName =
            item.name ||
            road ||
            dong ||
            (item.display_name ? item.display_name.split(',')[0].trim() : query);
          return {
            placeName,
            addressName: cleanAddr || item.display_name || placeName,
            lat: Number(item.lat),
            lng: Number(item.lon),
          };
        })
        .filter((d) => Number.isFinite(d.lat) && Number.isFinite(d.lng));

      res.json({
        source: 'osm-nominatim',
        isTestData: false,
        documents,
      });
      return;
    }
  } catch {
    // Fall through to empty result
  }

  res.json({
    source: 'unavailable',
    isTestData: false,
    documents: [],
  });
});

function expandKoreanSidoName(sido: string): string {
  const s = sido.trim();
  const map: Record<string, string> = {
    서울: '서울특별시',
    부산: '부산광역시',
    대구: '대구광역시',
    인천: '인천광역시',
    광주: '광주광역시',
    대전: '대전광역시',
    울산: '울산광역시',
    세종: '세종특별자치시',
    경기: '경기도',
    강원: '강원특별자치도',
    충북: '충청북도',
    충남: '충청남도',
    전북: '전북특별자치도',
    전남: '전라남도',
    경북: '경상북도',
    경남: '경상남도',
    제주: '제주특별자치도',
  };
  return map[s] || s;
}

// 5-1. Geocode selected Kakao Postcode address -> exact lat/lng
app.get('/api/geocode-address', async (req: Request, res: Response) => {
  const address = typeof req.query.address === 'string' ? req.query.address.trim() : '';
  const roadAddress = typeof req.query.roadAddress === 'string' ? req.query.roadAddress.trim() : '';
  const jibunAddress = typeof req.query.jibunAddress === 'string' ? req.query.jibunAddress.trim() : '';
  const sidoRaw = typeof req.query.sido === 'string' ? req.query.sido.trim() : '';
  const sigungu = typeof req.query.sigungu === 'string' ? req.query.sigungu.trim() : '';
  const bname = typeof req.query.bname === 'string' ? req.query.bname.trim() : '';
  const buildingName = typeof req.query.buildingName === 'string' ? req.query.buildingName.trim() : '';

  const primaryQuery = roadAddress || jibunAddress || address;
  if (!primaryQuery || primaryQuery.length > 160) {
    res.status(400).json({ error: '유효한 주소를 입력해 주세요.' });
    return;
  }

  const kakaoRestKey = process.env.KAKAO_REST_API_KEY;
  if (kakaoRestKey) {
    const kakaoQueries = [roadAddress, jibunAddress, address].filter(
      (q, i, arr) => Boolean(q) && arr.indexOf(q) === i,
    );
    for (const q of kakaoQueries) {
      try {
        const upstream = await fetch(
          `https://dapi.kakao.com/v2/local/search/address.json?query=${encodeURIComponent(q)}&size=1`,
          { headers: { Authorization: `KakaoAK ${kakaoRestKey}` } },
        );
        if (upstream.ok) {
          const data = (await upstream.json()) as {
            documents?: Array<{
              address_name?: string;
              road_address?: { address_name?: string };
              address?: { address_name?: string };
              y: string;
              x: string;
            }>;
          };
          const doc = data.documents?.[0];
          if (doc && Number.isFinite(Number(doc.y)) && Number.isFinite(Number(doc.x))) {
            res.json({
              source: 'kakao-address',
              lat: Number(doc.y),
              lng: Number(doc.x),
              addressName: doc.road_address?.address_name || doc.address?.address_name || doc.address_name || q,
            });
            return;
          }
        }
      } catch {
        // Try next candidate
      }
    }

    if (buildingName || primaryQuery) {
      try {
        const kwQuery = buildingName ? `${sigungu} ${buildingName}`.trim() : primaryQuery;
        const upstream = await fetch(
          `https://dapi.kakao.com/v2/local/search/keyword.json?query=${encodeURIComponent(kwQuery)}&size=1`,
          { headers: { Authorization: `KakaoAK ${kakaoRestKey}` } },
        );
        if (upstream.ok) {
          const data = (await upstream.json()) as {
            documents?: Array<{
              road_address_name?: string;
              address_name?: string;
              y: string;
              x: string;
            }>;
          };
          const doc = data.documents?.[0];
          if (doc && Number.isFinite(Number(doc.y)) && Number.isFinite(Number(doc.x))) {
            res.json({
              source: 'kakao-keyword',
              lat: Number(doc.y),
              lng: Number(doc.x),
              addressName: doc.road_address_name || doc.address_name || primaryQuery,
            });
            return;
          }
        }
      } catch {
        // Fall through to OSM Nominatim
      }
    }
  }

  const expandedSido = expandKoreanSidoName(sidoRaw);
  const expandPrefix = (raw: string) => {
    if (!raw || !sidoRaw || expandedSido === sidoRaw) return raw;
    return raw.startsWith(`${sidoRaw} `) ? `${expandedSido} ${raw.slice(sidoRaw.length + 1)}` : raw;
  };

  const roadWithoutNumber = roadAddress
    ? expandPrefix(roadAddress).replace(/\s+\d+(?:-\d+)?$/, '').trim()
    : '';
  const dongCandidate = [expandedSido, sigungu, bname].filter(Boolean).join(' ').trim();
  const guCandidate = [expandedSido, sigungu].filter(Boolean).join(' ').trim();

  const osmCandidates = [
    expandPrefix(roadAddress),
    expandPrefix(jibunAddress),
    expandPrefix(address),
    roadWithoutNumber,
    dongCandidate,
    guCandidate,
  ].filter((q, idx, arr) => Boolean(q) && arr.indexOf(q) === idx);

  for (const candidate of osmCandidates) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      const osmRes = await fetch(
        `https://nominatim.openstreetmap.org/search?format=jsonv2&q=${encodeURIComponent(candidate)}&countrycodes=kr&accept-language=ko&limit=1`,
        {
          signal: controller.signal,
          headers: { 'User-Agent': 'SuhoDae-App/1.0 (https://suhodae.kr)' },
        },
      );
      clearTimeout(timer);
      if (osmRes.ok) {
        const list = (await osmRes.json()) as Array<{ lat: string; lon: string; display_name?: string }>;
        const top = list[0];
        if (top && Number.isFinite(Number(top.lat)) && Number.isFinite(Number(top.lon))) {
          res.json({
            source: 'osm-nominatim',
            lat: Number(top.lat),
            lng: Number(top.lon),
            addressName: primaryQuery,
          });
          return;
        }
      }
    } catch {
      // Try next candidate
    }
  }

  res.json({
    source: 'unavailable',
    lat: null,
    lng: null,
    addressName: primaryQuery,
  });
});

// 6. Map Share URL Parser
app.get('/api/parse-map-url', (req: Request, res: Response) => {
  const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  if (!rawUrl) {
    res.status(400).json({ error: 'URL을 입력해 주세요.' });
    return;
  }
  try {
    const parsed = new URL(rawUrl);
    if (!['http:', 'https:'].includes(parsed.protocol) || isPrivateOrLocalHostname(parsed.hostname)) {
      res.status(400).json({ error: '허용되지 않는 URL 형식입니다.' });
      return;
    }
    const latParam = Number(parsed.searchParams.get('lat') || parsed.searchParams.get('y'));
    const lngParam = Number(parsed.searchParams.get('lng') || parsed.searchParams.get('x'));
    const qParam = parsed.searchParams.get('q') || parsed.searchParams.get('name') || '';

    res.json({
      placeName: qParam || '지도 공유 위치',
      lat: Number.isFinite(latParam) && latParam > 33 && latParam < 39 ? latParam : null,
      lng: Number.isFinite(lngParam) && lngParam > 124 && lngParam < 132 ? lngParam : null,
    });
  } catch {
    res.status(400).json({ error: '올바른 지도 URL이 아닙니다.' });
  }
});

// 7. Safe Image Proxy with SSRF allowlist
app.get('/api/image-proxy', async (req: Request, res: Response) => {
  const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  try {
    const parsed = new URL(rawUrl);
    const allowedHosts = ['firebasestorage.googleapis.com', 'kakaocdn.net', 'pstatic.net'];
    if (
      parsed.protocol !== 'https:' ||
      isPrivateOrLocalHostname(parsed.hostname) ||
      !allowedHosts.some((h) => parsed.hostname === h || parsed.hostname.endsWith(`.${h}`))
    ) {
      res.status(403).json({ error: '허용되지 않은 이미지 출처입니다.' });
      return;
    }
    const upstream = await fetch(parsed.toString());
    if (!upstream.ok) {
      res.status(upstream.status).end();
      return;
    }
    const contentType = upstream.headers.get('content-type') || 'image/jpeg';
    const buffer = Buffer.from(await upstream.arrayBuffer());
    res.setHeader('Content-Type', contentType);
    res.send(buffer);
  } catch {
    res.status(400).json({ error: '유효한 이미지 URL이 아닙니다.' });
  }
});

// 8. Reverse Geocode Coordinates to Korean Neighborhood / Address (Kakao Local -> OSM Nominatim)
app.get('/api/reverse-geocode', async (req: Request, res: Response) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    res.status(400).json({ error: '유효한 위도·경도 좌표가 필요합니다.' });
    return;
  }

  const cacheKey = `revgeo:${lat.toFixed(4)}:${lng.toFixed(4)}`;
  const cached = getCached<Record<string, unknown>>(cacheKey);
  if (cached) {
    res.json(cached);
    return;
  }

  const kakaoRestKey = process.env.KAKAO_REST_API_KEY;
  if (kakaoRestKey) {
    try {
      const [regionRes, addrRes] = await Promise.all([
        fetch(
          `https://dapi.kakao.com/v2/local/geo/coord2regioncode.json?x=${lng}&y=${lat}`,
          { headers: { Authorization: `KakaoAK ${kakaoRestKey}` } },
        ),
        fetch(
          `https://dapi.kakao.com/v2/local/geo/coord2address.json?x=${lng}&y=${lat}`,
          { headers: { Authorization: `KakaoAK ${kakaoRestKey}` } },
        ),
      ]);

      const regionData = (await regionRes.json()) as {
        documents?: Array<{
          region_type: string;
          region_1depth_name: string;
          region_2depth_name: string;
          region_3depth_name: string;
        }>;
      };
      const addrData = (await addrRes.json()) as {
        documents?: Array<{
          road_address?: { address_name?: string };
          address?: { address_name?: string };
        }>;
      };

      const hDoc =
        regionData.documents?.find((d) => d.region_type === 'H') ?? regionData.documents?.[0];
      const addrDoc = addrData.documents?.[0];
      if (hDoc) {
        const districtName = `${hDoc.region_1depth_name} ${hDoc.region_2depth_name}`.trim();
        const dongName = hDoc.region_3depth_name || hDoc.region_2depth_name || '현재 위치';
        const fullAddress =
          addrDoc?.road_address?.address_name ||
          addrDoc?.address?.address_name ||
          `${districtName} ${dongName}`.trim();
        const payload = {
          source: 'kakao-local',
          lat,
          lng,
          districtName,
          dongName,
          fullAddress,
        };
        setCached(cacheKey, payload, 10 * 60 * 1000);
        res.json(payload);
        return;
      }
    } catch {
      // Fall through to OSM Nominatim
    }
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const osmRes = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&accept-language=ko&addressdetails=1`,
      {
        signal: controller.signal,
        headers: {
          'User-Agent': 'SuhoDae-App/1.0 (https://suhodae.kr)',
        },
      },
    );
    clearTimeout(timer);

    if (osmRes.ok) {
      const osm = (await osmRes.json()) as {
        display_name?: string;
        address?: Record<string, string>;
      };
      const a = osm.address || {};
      const city = a.city || a.province || a.state || '';
      const suburbLooksLikeGu =
        Boolean(a.suburb) && (a.suburb.endsWith('구') || a.suburb.endsWith('군'));
      const gu = a.borough || a.city_district || a.county || (suburbLooksLikeGu ? a.suburb : '') || '';
      const rawSuburb =
        a.suburb && a.suburb !== gu && a.suburb !== city && !suburbLooksLikeGu ? a.suburb : '';
      const dong =
        rawSuburb ||
        a.quarter ||
        a.town ||
        a.village ||
        a.neighbourhood ||
        gu ||
        city ||
        '현재 위치';
      const road = [a.road, a.house_number].filter(Boolean).join(' ');
      const districtParts = [city, gu].filter(
        (v, idx, arr) => Boolean(v) && arr.indexOf(v) === idx,
      );
      const districtName = districtParts.join(' ').trim() || dong;
      const fullAddress =
        [city, gu, dong, road]
          .filter((v, idx, arr) => Boolean(v) && arr.indexOf(v) === idx)
          .join(' ')
          .trim() ||
        osm.display_name ||
        `${lat.toFixed(5)}, ${lng.toFixed(5)}`;

      const payload = {
        source: 'osm-nominatim',
        lat,
        lng,
        districtName,
        dongName: dong,
        fullAddress,
      };
      setCached(cacheKey, payload, 10 * 60 * 1000);
      res.json(payload);
      return;
    }
    console.warn(`[ReverseGeocode] Nominatim HTTP ${osmRes.status} for (${lat}, ${lng})`);
  } catch (err) {
    console.warn('[ReverseGeocode] Nominatim error:', err);
  }

  res.json({
    source: 'coordinates',
    lat,
    lng,
    districtName: '주소 변환 실패',
    dongName: `${lat.toFixed(4)}, ${lng.toFixed(4)}`,
    fullAddress: `위도 ${lat.toFixed(5)}, 경도 ${lng.toFixed(5)}`,
  });
});

// Vite dev middleware or production static build serving
async function startServer() {
  const distDir = path.join(__dirname, 'dist');
  const isProd =
    process.env.NODE_ENV !== 'development' && fs.existsSync(path.join(distDir, 'index.html'));
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SuhoDae server running at http://0.0.0.0:${PORT}`);
  });
}

startServer();
