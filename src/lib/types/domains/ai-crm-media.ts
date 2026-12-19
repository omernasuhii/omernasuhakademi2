// FILE: src/lib/types/domains/ai-crm-media.ts
import type {
  AiAssistantType,
  RagEntityType,
  RagVisibilityScope,
  RoleId,
} from '../constants';
import type {
  AuditableTimestamps,
  FirestoreTimestamp,
  SoftDeletable,
  SoftDeletableFlagOnly,
  TTLExpirable,
} from '../primitives';

// ============================================================================
// Kategori 10: Yapay Zekâ & Rol Bazlı Ön Filtreli RAG (5 Tablo)
// ============================================================================

export interface AiChatDoc extends AuditableTimestamps {
  id: string;
  orgId: string | null;
  userId: string;
  userRoleId: RoleId | string;
  targetStudentId: string | null;
  assistantType: AiAssistantType;
  title: string | null;
  messageCount: number;
  lastCoachViewedCount: number;
  lastMessageAt: FirestoreTimestamp | null;
}

export interface AiTokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  model?: string;
}

export interface AiToolCallSummary {
  name: string;
  status: 'success' | 'error' | string;
  summaryText?: string;
}

export interface AiChatMessageDoc {
  id: string;
  chatId: string;
  senderRole: string;
  content: string | null;
  retrievedChunkIds: string[];
  toolCallsSummary: AiToolCallSummary[] | null;
  tokenUsage: AiTokenUsage | null;
  isError: boolean;
  createdAt: FirestoreTimestamp;
}

export interface QuestionVaultDoc extends AuditableTimestamps {
  id: string;
  orgId: string | null;
  studentId: string;
  assignedTutorId: string | null;
  linkId: string | null;
  sourceType: string;
  examResultId: string | null;
  subjectId: string | null;
  topicId: string | null;
  questionText: string | null;
  questionImageUrl: string | null;
  learningStyleUsed: string | null;
  aiSolutionText: string | null;
  aiDiagramSvg: string | null;
  aiAudioUrl: string | null;
  tutorNotes: string | null;
  status: string;
}

export interface AiKnowledgeIndexDoc extends TTLExpirable {
  id: string;
  sourceCollection: string;
  sourceDocId: string;
  entityType: RagEntityType;
  entityId: string;
  visibilityScope: RagVisibilityScope;
  allowedRoles: RoleId[];
  allowedUserIds: string[];
  orgId: string | null;
  studentId: string | null;
  subjectId: string | null;
  city: string | null;
  chunkIndex: number;
  structuredSummary: string;
  tokenCount: number;
  contentHash: string;
  embeddingModel: string | null;
  vectorRefId: string | null;
  lastIndexedAt: FirestoreTimestamp;
}

export interface AiSyncQueueDoc extends TTLExpirable {
  id: string;
  eventType: string;
  sourceCollection: string;
  sourceDocId: string;
  payload: Record<string, unknown>;
  status: string;
  retryCount: number;
  createdAt: FirestoreTimestamp;
  processedAt: FirestoreTimestamp | null;
}

// ============================================================================
// Kategori 11: Panel Medya, Çoklu Dil (i18n) & Pazarlama Stüdyosu (3 Tablo)
// ============================================================================

export interface MediaAssetDoc {
  id: string;
  orgId: string | null;
  uploadedBy: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  storagePath: string;
  publicUrl: string | null;
  folder: string | null;
  createdAt: FirestoreTimestamp;
}

export interface I18nTranslationDoc {
  id: string;
  locale: string;
  namespace: string;
  entries: Record<string, string>;
  version: number;
  updatedAt: FirestoreTimestamp;
}

export interface MarketingCopyPack {
  headline?: string;
  subheadline?: string;
  primaryText?: string;
  callToAction?: string;
  hashtags?: string[];
}

export interface MarketingImageRecipe {
  id: string;
  aspectRatio: string;
  prompt: string;
  generatedAssetUrl?: string | null;
}

export interface StoryboardScene {
  sceneOrder: number;
  durationSeconds: number;
  visualDescription: string;
  voiceoverText: string;
  onScreenCaption?: string;
}

export interface MarketingAssetDoc extends AuditableTimestamps {
  id: string;
  orgId: string | null;
  assetType: string;
  title: string;
  copyPack: MarketingCopyPack;
  imageRecipes: MarketingImageRecipe[];
  storyboardScenes: StoryboardScene[];
  createdBy: string;
}

// ============================================================================
// Kategori 12: Panel İçi CRM & İK Başvuru Yönetimi (5 Tablo)
// ============================================================================

export interface PipelineStage {
  id: string;
  name: string;
  color: string;
  sortOrder: number;
  probabilityPercent?: number;
}

export interface PipelineAutomationRule {
  id: string;
  triggerStageId: string;
  actionType: string;
  targetTemplateOrUser?: string;
  isActive: boolean;
}

export interface CrmPipelineDoc extends AuditableTimestamps, SoftDeletable {
  id: string;
  orgId: string | null;
  name: string;
  pipelineType: string;
  stages: PipelineStage[];
  automationRules: PipelineAutomationRule[];
  isDefault: boolean;
  isActive: boolean;
  createdBy: string;
}

export interface CrmFormField {
  id: string;
  key: string;
  label: string;
  fieldType: 'text' | 'email' | 'phone' | 'select' | 'textarea' | 'checkbox' | string;
  required: boolean;
  placeholder?: string;
  options?: string[];
}

export interface CrmFormDoc extends AuditableTimestamps, SoftDeletableFlagOnly {
  id: string;
  orgId: string | null;
  title: string;
  description: string | null;
  formType: string;
  targetPipelineId: string | null;
  defaultStageId: string | null;
  fields: CrmFormField[];
  successMessage: string | null;
  autoAssignUserId: string | null;
  submissionCount: number;
  isActive: boolean;
  createdBy: string;
}

export interface CrmFormSubmissionDoc {
  id: string;
  formId: string;
  leadId: string | null;
  submittedByUserId: string | null;
  answers: Record<string, unknown>;
  submittedAt: FirestoreTimestamp;
}

export interface CrmLeadMeeting {
  id: string;
  scheduledAt: string;
  meetingType: 'phone' | 'online' | 'in_person' | string;
  notes?: string;
  outcome?: string;
}

export interface CrmLeadDoc extends AuditableTimestamps, SoftDeletable {
  id: string;
  orgId: string | null;
  pipelineId: string | null;
  stageId: string | null;
  sourceFormId: string | null;
  convertedUserId: string | null;
  assignedToUserId: string | null;
  leadType: string;
  firstName: string;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  city: string | null;
  gradeOrOrgInfo: string | null;
  sourceChannel: string;
  estimatedValue: number;
  leadScore: number;
  tags: string[];
  customFields: Record<string, unknown>;
  nextFollowUpAt: FirestoreTimestamp | null;
  lastContactedAt: FirestoreTimestamp | null;
  meetings: CrmLeadMeeting[];
  status: string;
  lostReason: string | null;
}

export interface HrApplicationDoc extends AuditableTimestamps, SoftDeletableFlagOnly {
  id: string;
  orgId: string | null;
  applicantUserId: string | null;
  applicationType: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  city: string | null;
  university: string | null;
  department: string | null;
  graduationYear: number | null;
  experienceYears: number;
  subjects: string[];
  cvStorageUrl: string | null;
  certificateUrls: string[];
  introVideoUrl: string | null;
  coverLetter: string | null;
  interviewScore: number | null;
  reviewerNotes: string | null;
  reviewedBy: string | null;
  reviewedAt: FirestoreTimestamp | null;
  status: string;
}
