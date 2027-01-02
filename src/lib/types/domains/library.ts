// FILE: src/lib/types/domains/library.ts
import type {
  TopicQuestionMetaMap,
  TopicQuestionProposalsMap,
} from '@/lib/utils/book-question-consensus';
import type { ResourceType } from '../constants';
import type {
  AuditableTimestamps,
  FirestoreTimestamp,
  ISODateString,
  SoftDeletableFlagOnly,
  TimeHHMM,
} from '../primitives';

export interface CatalogVideoItem {
  id: string;
  title: string;
  videoUrl: string;
  topicId?: string | null;
  durationSeconds?: number;
  sortOrder?: number;
}

export interface ResourceCatalogDoc extends SoftDeletableFlagOnly {
  id: string;
  publisherOrgId: string | null;
  publisher?: string | null;
  isbn: string | null;
  title: string;
  resourceType: ResourceType;
  levelId: string | null;
  subjectId: string | null;
  difficulty: string | null;
  coveredTopicIds: string[];
  topicQuestionCounts: Record<string, number>;
  topicQuestionProposals?: TopicQuestionProposalsMap;
  topicQuestionMeta?: TopicQuestionMetaMap;
  videos: CatalogVideoItem[];
  digitalFileUrl: string | null;
  coverImageUrl: string | null;
  verificationStatus: string;
  isDefault: boolean;
  channelName?: string | null;
  channelHandle?: string | null;
  channelId?: string | null;
  playlistId?: string | null;
  url?: string | null;
  subjectTitle?: string | null;
  levelIds?: string[];
  levelCodes?: string[];
  videoCount?: number | null;
  totalDurationMinutes?: number | null;
  tags?: string[];
  description?: string | null;
  searchTokens?: string[];
  orderIndex?: number;
  isActive?: boolean;
  submittedByUid?: string | null;
  parentChannelVerified?: boolean;
  contentHash?: string;
  updatedAt: FirestoreTimestamp;
}

export interface StudentBookDoc {
  id: string;
  orgId: string | null;
  studentId: string;
  assignedByProviderId: string | null;
  resourceId: string;
  completedTopicIds: string[];
  solvedCountsByTopic: Record<string, number>;
  watchedVideoIds: string[];
  completionPercentage: number;
  sortOrder: number;
  updatedAt: FirestoreTimestamp;
}

export interface LibrarySeatDoc {
  id: string;
  orgId: string;
  branchId: string | null;
  city: string;
  district: string | null;
  zoneName: string;
  seatCode: string;
  features: string[];
  hourlyPrice: number;
  dailyPrice: number;
  currentStatus: string;
  isActive: boolean;
  updatedAt: FirestoreTimestamp;
}

export interface LibraryReservationDoc extends AuditableTimestamps {
  id: string;
  orgId: string;
  seatId: string;
  studentId: string;
  reservationDate: ISODateString;
  startTime: TimeHHMM;
  endTime: TimeHHMM;
  qrToken: string;
  status: string;
  paymentStatus: string;
  totalAmount: number;
}

export interface LibraryBorrowDoc {
  id: string;
  orgId: string;
  resourceId: string;
  barcode: string;
  studentId: string;
  issuedByUserId: string;
  borrowedAt: FirestoreTimestamp;
  dueDate: ISODateString;
  returnedAt: FirestoreTimestamp | null;
  lateFeeAmount: number;
  status: string;
  updatedAt: FirestoreTimestamp;
}
