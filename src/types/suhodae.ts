export type AppMode = 'normal' | 'emergency';

export type NormalMapTab = 'drain' | 'reports' | 'course';
export type EmergencyMapTab = 'flood' | 'report' | 'shelter';

export type DrainStatus = 'normal' | 'caution' | 'danger' | 'inspecting';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface AIInspectionReport {
  clogPercent: number;
  debrisType: string;
  riskLevel: '안전' | '주의' | '위험';
  recommendation: string;
  verifiedAt: string;
}

export interface GeminiAnalysisResult {
  isValidDrainPhoto: boolean;
  riskLevel: '위험' | '주의' | '안전';
  blockageLevel: '높음' | '보통' | '낮음';
  clogPercent: number;
  detectedObjects: string[];
  analysis: string;
  recommendation: string;
  confidence: number;
  limitations: string;
}

export interface DrainFacility {
  id: string;
  manageNo: string;
  name: string;
  district: string;
  address: string;
  lat: number;
  lng: number;
  status: DrainStatus;
  photoUrl: string;
  aiReport: AIInspectionReport;
  roadviewHeading: number;
  roadviewDescription: string;
  updatedAt: string;
  isEmergencyFloodReport?: boolean;
  floodDepthLabel?: string;
  dataSource?: 'firestore' | 'official' | 'test-seed';
  userId?: string;
  authorName?: string;
  reportType?: string;
  complaintStatus?: string;
  assignedTeam?: string;
  intakeChannel?: string;
  situations?: string[];
  description?: string;
  extraImages?: string[];
  reportPhotoUrl?: string;
  resultPhotoUrl?: string;
  aiAnalysis?: GeminiAnalysisResult;
}

export interface FloodRiskZone {
  id: string;
  name: string;
  district: string;
  level: 'danger' | 'caution';
  levelLabel: string;
  center: LatLng;
  polygon: LatLng[];
  expectedDepth: string;
  summary: string;
  trafficNotice: string;
  reportCount: number;
  dataSource?: 'public-api' | 'test-seed';
}

export type ShelterCategory = '전체' | '학교' | '관공서' | '경로당' | '공공시설' | '기타시설';

export interface ShelterFacility {
  id: string;
  name: string;
  category: Exclude<ShelterCategory, '전체'>;
  rawCategory?: string;
  district: string;
  address: string;
  lat: number;
  lng: number;
  capacityStatus: '여유' | '보통' | '혼잡';
  capacityMax: number;
  areaSqm?: number;
  shelterGrade?: '안전' | '긴급';
  elevationNote: string;
  accessStatus?: 'accessible' | 'risk';
  dataSource?: 'public-api' | 'test-seed';
}

export interface DrainReview {
  id: string;
  facilityId: string;
  userId?: string;
  authorName: string;
  rating: number;
  content: string;
  checks: string[];
  createdAt: string;
  isMine: boolean;
}

export interface IncorrectInfoReport {
  id: string;
  facilityId: string;
  userId?: string;
  reportType: '위치 오류' | '이미 청소됨' | '시설물 철거' | '기타';
  reason: string;
  createdAt: string;
  isMine: boolean;
}

export interface RouteSegment {
  id: string;
  safety: 'safe' | 'caution' | 'danger';
  instruction: string;
  distanceMeters: number;
  points: LatLng[];
}

export interface SafeRoutePlan {
  originLabel: string;
  destinationLabel: string;
  totalDistanceMeters: number;
  estimatedMinutes: number;
  safetySummary: string;
  segments: RouteSegment[];
}

export interface DistrictOption {
  name: string;
  shortName: string;
  center: LatLng | null;
  precipitationMm: number;
  ptyCode: number;
  weatherLabel: string;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  region: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface CleanupEvent {
  eventId: string;
  userId: string;
  authorName: string;
  title: string;
  district: string;
  address: string;
  lat: number;
  lng: number;
  date: string;
  time: string;
  capacity: number;
  participantIds: string[];
  participantNames: string[];
  description: string;
  imageURL?: string;
  riskLevel: '위험' | '주의' | '안전';
  status: 'recruiting' | 'full' | 'completed';
  createdAt: string;
  updatedAt: string;
  isSeed?: boolean;
}

export interface CleanupVerificationResult {
  approved: boolean;
  bothAreRealOutdoorDrains: boolean;
  isAuthenticLivePhoto: boolean;
  isSameDrainLocation: boolean;
  isDifferentPhotoNotDuplicate: boolean;
  showsActualCleanupImprovement: boolean;
  tamperingRisk: 'low' | 'medium' | 'high';
  rejectionCode:
    | 'NONE'
    | 'NOT_A_DRAIN'
    | 'FAKE_OR_SCREEN_PHOTO'
    | 'AI_GENERATED_OR_EDITED'
    | 'DUPLICATE_OR_SIMILAR_PHOTO'
    | 'DIFFERENT_LOCATION'
    | 'NO_CLEANUP_IMPROVEMENT'
    | 'REVERSED_BEFORE_AFTER'
    | 'LOW_CONFIDENCE';
  confidence: number;
  beforeStateSummary: string;
  afterStateSummary: string;
  reason: string;
  model?: string;
  verifiedAt?: string;
}

export interface CleanupCertification {
  certificationId: string;
  userId: string;
  authorName: string;
  eventId?: string;
  address: string;
  lat: number;
  lng: number;
  beforeImage: string;
  afterImage: string;
  description: string;
  aiVerification?: CleanupVerificationResult;
  status: 'approved' | 'pending';
  createdAt: string;
  updatedAt: string;
}

export type CommunityCategory = '청소팀 모집' | '자유 소통';

export interface CommunityPost {
  postId: string;
  userId: string;
  authorName: string;
  category: CommunityCategory;
  title: string;
  content: string;
  location: string;
  imageURL?: string;
  linkedEventId?: string;
  likedBy: string[];
  likesCount: number;
  commentCount: number;
  pointsBadge?: number;
  createdAt: string;
  updatedAt: string;
  isSeed?: boolean;
}

export interface PostComment {
  commentId: string;
  postId: string;
  userId: string;
  authorName: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export type NotificationType =
  | '침수 위험'
  | '빗물받이 제보'
  | '청소팀 모집'
  | '청소 인증'
  | '커뮤니티'
  | '포인트';

export interface AppNotification {
  notificationId: string;
  userId: string;
  type: NotificationType;
  title: string;
  content: string;
  relatedId?: string;
  targetPath?: string;
  isRead: boolean;
  createdAt: string;
}

export interface PointTransaction {
  transactionId: string;
  userId: string;
  amount: number;
  transactionType: 'earn' | 'spend' | 'refund' | 'revoke';
  category: 'welcome' | 'report' | 'cleaning' | 'review' | 'gifticon' | 'other';
  relatedId: string;
  description: string;
  createdAt: string;
}

export interface PointBalance {
  userId: string;
  balance: number;
  totalEarned: number;
  totalSpent: number;
  totalRevoked: number;
  updatedAt: string;
}

export interface GifticonCatalogItem {
  id: string;
  brand: string;
  name: string;
  price: number;
  description: string;
}

export interface PurchasedGifticon {
  gifticonId: string;
  userId: string;
  itemId: string;
  itemName: string;
  brand: string;
  price: number;
  barcode: string;
  pin: string;
  expireDate: string;
  isUsed: boolean;
  usedAt?: string;
  createdAt: string;
}

export type SuhoCourseThemeId = 'droplet' | 'umbrella' | 'shield' | 'heart';

export interface SuhoCourseCheckpoint {
  order: number;
  pathIndex: number;
  progressAt: number;
  drain: DrainFacility;
  isRealDrain: boolean;
}

export interface SuhoCoursePlan {
  id: SuhoCourseThemeId;
  name: string;
  shapeLabel: string;
  tagline: string;
  color: string;
  accentBg: string;
  path: LatLng[];
  checkpoints: SuhoCourseCheckpoint[];
  totalDistanceMeters: number;
  estimatedMinutes: number;
  baseCleanPoints: number;
  bonusPoints: number;
  totalMaxPoints: number;
}

