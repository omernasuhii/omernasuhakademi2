// FILE: src/lib/types/domains/institution-publisher.ts
import type {
  TurnstileAccessMethod,
  TurnstileDirection,
  TurnstileEntryCategory,
  TurnstileReferenceType,
} from '../constants';
import type {
  AuditableTimestamps,
  FirestoreTimestamp,
  SoftDeletableFlagOnly,
  TTLExpirable,
} from '../primitives';

// ============================================================================
// Kategori 7: Kurumsal Şube, Sınıf & Evrensel Turnike / Bilet Geçiş Motoru (4 Tablo)
// ============================================================================

export interface BranchRoom {
  id: string;
  name: string;
  capacity?: number;
  roomType?: string;
}

export interface OrganizationBranchDoc extends AuditableTimestamps {
  id: string;
  orgId: string;
  name: string;
  city: string;
  district: string | null;
  address: string | null;
  phone: string | null;
  rooms: BranchRoom[];
  managerUserId: string | null;
  isActive: boolean;
}

export interface OrganizationClassDoc extends SoftDeletableFlagOnly {
  id: string;
  orgId: string;
  branchId: string;
  name: string;
  gradeId: string | null;
  branchCode: string | null;
  advisorCoachId: string | null;
  studentCount: number;
  academicYear: string;
  isActive: boolean;
  updatedAt: FirestoreTimestamp;
}

export interface OrganizationFeedbackDoc {
  id: string;
  orgId: string;
  branchId: string | null;
  submittedByUserId: string;
  submitterRole: string;
  targetCoachId: string | null;
  rating: number | null;
  category: string | null;
  comment: string | null;
  status: string;
  createdAt: FirestoreTimestamp;
}

export interface TurnstileLogDoc extends TTLExpirable {
  id: string;
  orgId: string | null;
  branchId: string | null;
  gateId: string;
  entryCategory: TurnstileEntryCategory;
  referenceType: TurnstileReferenceType;
  referenceId: string | null;
  qrTokenUsed: string | null;
  userId: string | null;
  visitorName: string | null;
  direction: TurnstileDirection;
  accessMethod: TurnstileAccessMethod;
  scannedByUserId: string | null;
  isLate: boolean;
  parentNotified: boolean;
  occurredAt: FirestoreTimestamp;
}

// ============================================================================
// Kategori 8: Yayıncı & Soru Bankası Üretimi (2 Tablo)
// ============================================================================

export interface QuestionOption {
  key: 'A' | 'B' | 'C' | 'D' | 'E' | string;
  text: string;
  imageUrl?: string | null;
}

export interface PublisherQuestionDoc extends AuditableTimestamps {
  id: string;
  publisherOrgId: string;
  authorUserId: string;
  draftId: string | null;
  levelId: string;
  subjectId: string;
  topicId: string;
  difficulty: string;
  questionText: string | null;
  questionImageUrl: string | null;
  options: QuestionOption[];
  correctAnswer: string;
  solutionText: string | null;
  solutionVideoUrl: string | null;
  royaltyAmount: number;
  reviewStatus: string;
  reviewedBy: string | null;
}

export interface PublisherDraftDoc extends AuditableTimestamps {
  id: string;
  publisherOrgId: string;
  title: string;
  draftType: string;
  levelId: string | null;
  subjectId: string | null;
  questionIds: string[];
  targetResourceId: string | null;
  status: string;
  createdBy: string;
}
