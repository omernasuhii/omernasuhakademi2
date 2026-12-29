// FILE: src/lib/types/domains/system.ts
import type {
  AuditActionType,
  RiskAlertCategory,
  RiskSeverity,
  RollupScopeType,
  SystemSettingId,
} from '../constants';
import type {
  AuditableTimestamps,
  FirestoreTimestamp,
  PeriodKey,
  SoftDeletableFlagOnly,
  TTLExpirable,
} from '../primitives';

export interface RollupAcademicMetrics {
  activeStudents?: number;
  completedTasks?: number;
  taskCompletionRate?: number;
  totalStudyMinutes?: number;
  solvedQuestions?: number;
  examsTaken?: number;
  averageNet?: number;
}

export interface RollupFinanceMetrics {
  grossRevenue?: number;
  netRevenue?: number;
  prepaidDeductionsCount?: number;
  prepaidDeductionsTotal?: number;
  storeOrdersCount?: number;
  activeSubscriptionsCount?: number;
  overdueLedgerCount?: number;
}

export interface RollupOperationsMetrics {
  appointmentsScheduled?: number;
  appointmentsCompleted?: number;
  libraryReservationsCount?: number;
  turnstileCheckinsCount?: number;
  openRiskAlertsCount?: number;
  aiTokensConsumed?: number;
}

export interface AnalyticsRollupDoc {
  id: string;
  scopeType: RollupScopeType;
  scopeId: string;
  orgId: string | null;
  periodType: string;
  periodKey: PeriodKey;
  academic: RollupAcademicMetrics;
  finance: RollupFinanceMetrics;
  operations: RollupOperationsMetrics;
  lastCalculatedAt: FirestoreTimestamp;
  schemaVersion: number;
}

export interface RiskAlertDoc extends SoftDeletableFlagOnly, TTLExpirable {
  id: string;
  orgId: string | null;
  branchId: string | null;
  classId: string | null;
  targetType: string;
  targetId: string;
  targetName: string;
  assignedCoachId: string | null;
  category: RiskAlertCategory | string;
  severity: RiskSeverity;
  title: string;
  summary: string;
  metricsSnapshot: Record<string, number | string | boolean | null>;
  aiRecommendation: string | null;
  status: string;
  handledBy: string | null;
  resolutionNote: string | null;
  detectedAt: FirestoreTimestamp;
  updatedAt: FirestoreTimestamp;
  resolvedAt: FirestoreTimestamp | null;
}

export interface SystemSettingDoc {
  id: SystemSettingId;
  config: Record<string, unknown>;
  updatedAt: FirestoreTimestamp;
  updatedBy: string | null;
}

export interface SystemSiteBlueprintDoc {
  id: string;
  panelKey: string;
  pageKey: string;
  routePath: string;
  connectedCollections: string[];
  dataBindings: Record<string, unknown>;
  requiredPermissions: string[];
  ragSummary: string | null;
  updatedAt: FirestoreTimestamp;
  updatedBy: string | null;
}

export interface AdminDevNoteDoc extends AuditableTimestamps {
  id: string;
  authorId: string;
  routePath: string | null;
  title: string;
  noteBody: string;
  priority: string;
  status: string;
}

export interface NotificationDoc extends TTLExpirable {
  id: string;
  userId: string;
  orgId: string | null;
  notifType: string;
  title: string;
  message: string;
  actionLink: string | null;
  isRead: boolean;
  createdAt: FirestoreTimestamp;
}

export interface CommunicationLogDoc extends TTLExpirable {
  id: string;
  orgId: string | null;
  userId: string | null;
  channel: string;
  direction: string;
  recipient: string;
  templateName: string | null;
  providerMessageId: string | null;
  deliveryStatus: string;
  payloadSummary: Record<string, unknown>;
  createdAt: FirestoreTimestamp;
}

export interface AuditFieldChange {
  from: unknown;
  to: unknown;
  before?: unknown;
  after?: unknown;
}

export interface AuditLogDoc extends TTLExpirable {
  id: string;
  orgId: string | null;
  performedBy: string;
  actionType: AuditActionType | string;
  targetCollection: string;
  targetDocId: string;
  changesDiff: Record<string, AuditFieldChange> | null;
  createdAt: FirestoreTimestamp;
}

export interface ErrorLogDoc extends TTLExpirable {
  id: string;
  userId: string | null;
  source: string;
  severity: string;
  errorCode: string | null;
  errorMessage: string;
  errorStack: string | null;
  routePath: string | null;
  metadata: Record<string, unknown>;
  status: string;
  fingerprint?: string;
  componentStack?: string | null;
  userRoleId?: string | null;
  userAgent?: string | null;
  appVersion?: string | null;
  occurrenceCount?: number;
  firstOccurredAt?: FirestoreTimestamp;
  lastOccurredAt?: FirestoreTimestamp;
  resolutionNote?: string | null;
  resolvedByUid?: string | null;
  resolvedAt?: FirestoreTimestamp | null;
  isDeleted?: boolean;
  updatedAt?: FirestoreTimestamp;
  createdAt: FirestoreTimestamp;
}

