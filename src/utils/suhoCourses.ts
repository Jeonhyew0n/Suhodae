import { DRAIN_IMAGES } from '../data/seoulSeedData';
import {
  DrainFacility,
  LatLng,
  SuhoCourseCheckpoint,
  SuhoCoursePlan,
  SuhoCourseThemeId,
} from '../types/suhodae';
import { getHaversineDistanceMeters } from './geo';

interface CourseTemplate {
  id: SuhoCourseThemeId;
  name: string;
  shapeLabel: string;
  tagline: string;
  color: string;
  accentBg: string;
  radiusMeters: number;
  /** Normalized coordinates (nx: east-west -1..1, ny: north-south -1..1) */
  points: Array<{ nx: number; ny: number }>;
  /** Indices inside `points` that act as drain cleanup checkpoints */
  checkpointIndices: number[];
}

const COURSE_TEMPLATES: CourseTemplate[] = [
  {
    id: 'droplet',
    name: '물방울 코스',
    shapeLabel: '맑은 물방울 도안',
    tagline: '깨끗한 빗물이 순환하는 물방울 실루엣 정화 루트',
    color: '#0284C7',
    accentBg: '#E0F2FE',
    radiusMeters: 215,
    points: [
      { nx: 0.0, ny: 1.0 },
      { nx: 0.32, ny: 0.54 },
      { nx: 0.66, ny: 0.06 },
      { nx: 0.78, ny: -0.34 },
      { nx: 0.64, ny: -0.72 },
      { nx: 0.32, ny: -0.94 },
      { nx: 0.0, ny: -1.0 },
      { nx: -0.32, ny: -0.94 },
      { nx: -0.64, ny: -0.72 },
      { nx: -0.78, ny: -0.34 },
      { nx: -0.66, ny: 0.06 },
      { nx: -0.32, ny: 0.54 },
      { nx: 0.0, ny: 1.0 },
    ],
    checkpointIndices: [2, 5, 7, 10],
  },
  {
    id: 'umbrella',
    name: '우산 코스',
    shapeLabel: '호우 안심 우산 도안',
    tagline: '폭우로부터 동네 골목을 지켜주는 우산 실루엣 루트',
    color: '#2563EB',
    accentBg: '#DBEAFE',
    radiusMeters: 230,
    points: [
      { nx: 0.0, ny: 0.14 },
      { nx: -0.44, ny: 0.24 },
      { nx: -0.88, ny: 0.14 },
      { nx: -0.68, ny: 0.62 },
      { nx: -0.32, ny: 0.9 },
      { nx: 0.0, ny: 1.0 },
      { nx: 0.32, ny: 0.9 },
      { nx: 0.68, ny: 0.62 },
      { nx: 0.88, ny: 0.14 },
      { nx: 0.44, ny: 0.24 },
      { nx: 0.0, ny: 0.14 },
      { nx: 0.0, ny: -0.74 },
      { nx: -0.16, ny: -0.96 },
      { nx: -0.34, ny: -0.78 },
    ],
    checkpointIndices: [2, 5, 8, 11, 13],
  },
  {
    id: 'shield',
    name: '수호대 방패 코스',
    shapeLabel: '수호대 방패 도안',
    tagline: '침수 위험 배수구를 빈틈없이 방어하는 방패 루트',
    color: '#0F766E',
    accentBg: '#CCFBF1',
    radiusMeters: 225,
    points: [
      { nx: 0.0, ny: 0.98 },
      { nx: 0.78, ny: 0.72 },
      { nx: 0.74, ny: 0.04 },
      { nx: 0.48, ny: -0.56 },
      { nx: 0.0, ny: -0.98 },
      { nx: -0.48, ny: -0.56 },
      { nx: -0.74, ny: 0.04 },
      { nx: -0.78, ny: 0.72 },
      { nx: 0.0, ny: 0.98 },
    ],
    checkpointIndices: [1, 3, 4, 5, 7],
  },
  {
    id: 'heart',
    name: '우리동네 하트 코스',
    shapeLabel: '이웃 사랑 하트 도안',
    tagline: '동네 빗물받이에 따뜻한 손길을 전하는 하트 루트',
    color: '#E11D48',
    accentBg: '#FFE4E6',
    radiusMeters: 215,
    points: [
      { nx: 0.0, ny: 0.45 },
      { nx: 0.36, ny: 0.92 },
      { nx: 0.82, ny: 0.76 },
      { nx: 0.9, ny: 0.22 },
      { nx: 0.56, ny: -0.34 },
      { nx: 0.0, ny: -0.92 },
      { nx: -0.56, ny: -0.34 },
      { nx: -0.9, ny: 0.22 },
      { nx: -0.82, ny: 0.76 },
      { nx: -0.36, ny: 0.92 },
      { nx: 0.0, ny: 0.45 },
    ],
    checkpointIndices: [2, 4, 6, 8],
  },
];

function metersOffsetToLatLng(origin: LatLng, eastMeters: number, northMeters: number): LatLng {
  const lat = origin.lat + northMeters / 111320;
  const lng = origin.lng + eastMeters / (111320 * Math.cos((origin.lat * Math.PI) / 180));
  return { lat, lng };
}

export function computePolylineLengthMeters(path: LatLng[]): number {
  let total = 0;
  for (let i = 1; i < path.length; i += 1) {
    total += getHaversineDistanceMeters(path[i - 1], path[i]);
  }
  return total;
}

export function slicePolylineByProgress(
  path: LatLng[],
  progress01: number,
): {
  completedPoints: LatLng[];
  currentPoint: LatLng;
  totalMeters: number;
  coveredMeters: number;
} {
  if (path.length === 0) {
    return {
      completedPoints: [],
      currentPoint: { lat: 37.5665, lng: 126.978 },
      totalMeters: 0,
      coveredMeters: 0,
    };
  }
  if (path.length === 1) {
    return {
      completedPoints: [path[0]],
      currentPoint: path[0],
      totalMeters: 0,
      coveredMeters: 0,
    };
  }

  const clamped = Math.max(0, Math.min(1, progress01));
  const segLengths: number[] = [];
  let totalMeters = 0;
  for (let i = 1; i < path.length; i += 1) {
    const d = Math.max(1, getHaversineDistanceMeters(path[i - 1], path[i]));
    segLengths.push(d);
    totalMeters += d;
  }

  if (clamped <= 0) {
    return {
      completedPoints: [path[0]],
      currentPoint: path[0],
      totalMeters,
      coveredMeters: 0,
    };
  }
  if (clamped >= 1) {
    return {
      completedPoints: [...path],
      currentPoint: path[path.length - 1],
      totalMeters,
      coveredMeters: totalMeters,
    };
  }

  const targetDist = totalMeters * clamped;
  const completedPoints: LatLng[] = [path[0]];
  let accum = 0;
  for (let i = 0; i < segLengths.length; i += 1) {
    const segLen = segLengths[i];
    if (accum + segLen >= targetDist) {
      const ratio = (targetDist - accum) / segLen;
      const start = path[i];
      const end = path[i + 1];
      const interp: LatLng = {
        lat: start.lat + (end.lat - start.lat) * ratio,
        lng: start.lng + (end.lng - start.lng) * ratio,
      };
      completedPoints.push(interp);
      return {
        completedPoints,
        currentPoint: interp,
        totalMeters,
        coveredMeters: targetDist,
      };
    }
    accum += segLen;
    completedPoints.push(path[i + 1]);
  }

  return {
    completedPoints: [...path],
    currentPoint: path[path.length - 1],
    totalMeters,
    coveredMeters: totalMeters,
  };
}

export function generateSuhoCourses(
  anchor: LatLng,
  drains: DrainFacility[],
  districtLabel: string,
  dongLabel?: string,
): SuhoCoursePlan[] {
  const riskyDrains = drains
    .filter((d) => d.status === 'caution' || d.status === 'danger')
    .sort(
      (a, b) =>
        getHaversineDistanceMeters(anchor, { lat: a.lat, lng: a.lng }) -
        getHaversineDistanceMeters(anchor, { lat: b.lat, lng: b.lng }),
    );

  // If nearby risky drains exist within 1.5km, shift center gently toward their centroid
  const nearbyRisky = riskyDrains.filter(
    (d) => getHaversineDistanceMeters(anchor, { lat: d.lat, lng: d.lng }) <= 1500,
  );
  let courseCenter = anchor;
  if (nearbyRisky.length >= 2) {
    const sample = nearbyRisky.slice(0, 4);
    const avgLat = sample.reduce((s, d) => s + d.lat, 0) / sample.length;
    const avgLng = sample.reduce((s, d) => s + d.lng, 0) / sample.length;
    const distToCentroid = getHaversineDistanceMeters(anchor, { lat: avgLat, lng: avgLng });
    if (distToCentroid <= 500) {
      courseCenter = {
        lat: anchor.lat * 0.5 + avgLat * 0.5,
        lng: anchor.lng * 0.5 + avgLng * 0.5,
      };
    }
  }

  const areaPrefix =
    dongLabel && dongLabel !== '위치 확인 중...' && dongLabel !== '위치 확인 실패'
      ? dongLabel
      : districtLabel || '우리 동네';

  return COURSE_TEMPLATES.map((tpl) => {
    const rawPath = tpl.points.map((p) =>
      metersOffsetToLatLng(courseCenter, p.nx * tpl.radiusMeters, p.ny * tpl.radiusMeters),
    );

    const usedDrainIds = new Set<string>();
    const checkpoints: SuhoCourseCheckpoint[] = [];

    // Snap checkpoint vertices to nearby caution/danger drains when within 260m
    // (blended slightly so the artistic silhouette stays unmistakable)
    tpl.checkpointIndices.forEach((pathIndex, orderIdx) => {
      const vertex = rawPath[pathIndex];
      let matchedDrain: DrainFacility | null = null;
      let bestDist = 260;

      for (const candidate of nearbyRisky) {
        if (usedDrainIds.has(candidate.id)) continue;
        const dist = getHaversineDistanceMeters(vertex, {
          lat: candidate.lat,
          lng: candidate.lng,
        });
        if (dist < bestDist) {
          bestDist = dist;
          matchedDrain = candidate;
        }
      }

      if (matchedDrain) {
        usedDrainIds.add(matchedDrain.id);
        checkpoints.push({
          order: orderIdx + 1,
          pathIndex,
          progressAt: 0,
          drain: {
            ...matchedDrain,
            lat: vertex.lat,
            lng: vertex.lng,
          },
          isRealDrain: true,
        });
      } else {
        const isDanger = orderIdx % 2 === 0;
        const syntheticDrain: DrainFacility = {
          id: `course-${tpl.id}-cp-${orderIdx + 1}`,
          manageNo: `COURSE-${tpl.id.toUpperCase()}-0${orderIdx + 1}`,
          name: `${areaPrefix} ${tpl.name} ${orderIdx + 1}번 빗물받이`,
          district: districtLabel || '서울특별시',
          address: `${areaPrefix} 정화 코스 ${orderIdx + 1}구간 도로변`,
          lat: vertex.lat,
          lng: vertex.lng,
          status: isDanger ? 'danger' : 'caution',
          photoUrl: isDanger ? DRAIN_IMAGES.danger : DRAIN_IMAGES.caution,
          aiReport: {
            clogPercent: isDanger ? 72 : 45,
            debrisType: isDanger ? '낙엽·생활쓰레기 적재' : '토사·담배꽁초 주의',
            riskLevel: isDanger ? '위험' : '주의',
            recommendation: '코스 경유 중 이물질 제거 및 청소 인증을 진행해 주세요.',
            verifiedAt: '코스 경로 연동',
          },
          roadviewHeading: 40 + orderIdx * 35,
          roadviewDescription: `${areaPrefix} ${tpl.name} 경유 지점`,
          updatedAt: '오늘',
          dataSource: 'test-seed',
        };
        checkpoints.push({
          order: orderIdx + 1,
          pathIndex,
          progressAt: 0,
          drain: syntheticDrain,
          isRealDrain: false,
        });
      }
    });

    // Compute exact progressAt for every checkpoint along the final path
    const totalMeters = Math.max(120, Math.round(computePolylineLengthMeters(rawPath)));
    const cumMeters: number[] = [0];
    for (let i = 1; i < rawPath.length; i += 1) {
      cumMeters.push(cumMeters[i - 1] + getHaversineDistanceMeters(rawPath[i - 1], rawPath[i]));
    }
    const finalTotal = cumMeters[cumMeters.length - 1] || 1;
    checkpoints.forEach((cp) => {
      cp.progressAt = Math.min(0.98, Math.max(0.05, cumMeters[cp.pathIndex] / finalTotal));
    });

    const estimatedMinutes = Math.max(6, Math.round(totalMeters / 68));
    const baseCleanPoints = checkpoints.length * 100;
    const bonusPoints = 150;

    return {
      id: tpl.id,
      name: tpl.name,
      shapeLabel: tpl.shapeLabel,
      tagline: tpl.tagline,
      color: tpl.color,
      accentBg: tpl.accentBg,
      path: rawPath,
      checkpoints,
      totalDistanceMeters: totalMeters,
      estimatedMinutes,
      baseCleanPoints,
      bonusPoints,
      totalMaxPoints: baseCleanPoints + bonusPoints,
    };
  });
}

export function getNormalizedSvgPoints(
  path: LatLng[],
  width = 160,
  height = 140,
  padding = 18,
): Array<{ x: number; y: number }> {
  if (path.length === 0) return [];
  const lats = path.map((p) => p.lat);
  const lngs = path.map((p) => p.lng);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);

  const avgLatRad = (((minLat + maxLat) / 2) * Math.PI) / 180;
  const lngScale = Math.cos(avgLatRad);

  const spanX = Math.max(0.0001, (maxLng - minLng) * lngScale);
  const spanY = Math.max(0.0001, maxLat - minLat);
  const usableW = width - padding * 2;
  const usableH = height - padding * 2;
  const scale = Math.min(usableW / spanX, usableH / spanY);

  const drawW = spanX * scale;
  const drawH = spanY * scale;
  const offsetX = (width - drawW) / 2;
  const offsetY = (height - drawH) / 2;

  return path.map((p) => ({
    x: offsetX + (p.lng - minLng) * lngScale * scale,
    y: offsetY + (maxLat - p.lat) * scale,
  }));
}

/**
 * Generates a crisp JPEG data URL of the completed GPS art result card
 * for sharing to the Suho-dae Community feed.
 */
export function renderCourseArtCardImage(params: {
  course: SuhoCoursePlan;
  cleanedCount: number;
  totalPoints: number;
  areaName: string;
}): string {
  const canvas = document.createElement('canvas');
  canvas.width = 720;
  canvas.height = 520;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Background
  const bgGrad = ctx.createLinearGradient(0, 0, 720, 520);
  bgGrad.addColorStop(0, '#F0FDF9');
  bgGrad.addColorStop(1, '#E0F2FE');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, 720, 520);

  // Outer card frame
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(24, 24, 672, 472, 28);
  ctx.fill();
  ctx.stroke();

  // Left subtle grid map canvas
  ctx.fillStyle = '#F8FAFC';
  ctx.beginPath();
  ctx.roundRect(48, 48, 356, 424, 20);
  ctx.fill();
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Grid lines
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1;
  for (let gx = 92; gx < 390; gx += 44) {
    ctx.beginPath();
    ctx.moveTo(gx, 56);
    ctx.lineTo(gx, 464);
    ctx.stroke();
  }
  for (let gy = 92; gy < 460; gy += 44) {
    ctx.beginPath();
    ctx.moveTo(56, gy);
    ctx.lineTo(396, gy);
    ctx.stroke();
  }

  // GPS Drawing Path inside mini-map
  const pts = getNormalizedSvgPoints(params.course.path, 356, 424, 52);
  if (pts.length > 1) {
    // White halo
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    pts.forEach((pt, idx) => {
      if (idx === 0) ctx.moveTo(48 + pt.x, 48 + pt.y);
      else ctx.lineTo(48 + pt.x, 48 + pt.y);
    });
    ctx.stroke();

    // Colored GPS art line
    ctx.strokeStyle = params.course.color;
    ctx.lineWidth = 8;
    ctx.beginPath();
    pts.forEach((pt, idx) => {
      if (idx === 0) ctx.moveTo(48 + pt.x, 48 + pt.y);
      else ctx.lineTo(48 + pt.x, 48 + pt.y);
    });
    ctx.stroke();

    // Checkpoint stamps
    params.course.checkpoints.forEach((cp) => {
      const pt = pts[cp.pathIndex];
      if (!pt) return;
      ctx.fillStyle = '#059669';
      ctx.beginPath();
      ctx.arc(48 + pt.x, 48 + pt.y, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('✓', 48 + pt.x, 49 + pt.y);
    });
  }

  // Right Info Column
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#136F78';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillText('수호대 GPS 드로잉 정화 완주', 428, 66);

  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 30px sans-serif';
  ctx.fillText(params.course.name, 428, 100);

  ctx.fillStyle = '#475569';
  ctx.font = '16px sans-serif';
  ctx.fillText(`${params.areaName} · ${params.course.shapeLabel}`, 428, 146);

  const stats = [
    { label: '정화한 빗물받이', value: `${params.cleanedCount}개소 스탬프` },
    {
      label: '이동 거리 / 시간',
      value: `${(params.course.totalDistanceMeters / 1000).toFixed(2)}km · ${params.course.estimatedMinutes}분`,
    },
    { label: '총 획득 포인트', value: `+${params.totalPoints.toLocaleString()}P` },
  ];

  stats.forEach((st, idx) => {
    const y = 204 + idx * 82;
    ctx.fillStyle = '#F8FAFC';
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(428, y, 240, 68, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#64748B';
    ctx.font = '13px sans-serif';
    ctx.fillText(st.label, 444, y + 13);

    ctx.fillStyle = idx === 2 ? '#136F78' : '#0F172A';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText(st.value, 444, y + 36);
  });

  let quality = 0.85;
  let out = canvas.toDataURL('image/jpeg', quality);
  while (out.length > 310000 && quality > 0.35) {
    quality = Math.max(0.35, Number((quality - 0.1).toFixed(2)));
    out = canvas.toDataURL('image/jpeg', quality);
  }
  return out;
}
