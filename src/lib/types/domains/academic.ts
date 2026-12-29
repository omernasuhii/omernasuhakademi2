// FILE: src/lib/types/domains/academic.ts
import type {
  AcademicGradeCategory,
  ContextType,
  CourseType,
  CurriculumMetricType,
  ExamType,
  ProviderRole,
  StudyToolType,
} from '../constants';
import type {
  AuditableTimestamps,
  FirestoreTimestamp,
  ISODateString,
  MonthKey,
  SoftDeletableFlagOnly,
} from '../primitives';

// ============================================================================
// Kategori 2: Dinamik Akademik Taksonomi & Merkezi Müfredat Ağacı
// ============================================================================

export type { AcademicGradeCategory };
export type AcademicTaskTypeInputMode = 'numeric' | 'boolean';

export interface AcademicCurriculumVersion {
  code: string;
  label: string;
  isDefault: boolean;
  isActive: boolean;
}

export interface AcademicGradeLevel {
  id: string;
  code: string;
  label: string;
  category: AcademicGradeCategory;
  orderIndex: number;
  allowedTrackIds: string[];
  requiresTrackSelection: boolean;
  defaultExamLevelIds: string[];
  activeCurriculumVersion: string;
  isActive: boolean;
}

export interface AcademicTrack {
  id: string;
  code: string;
  label: string;
  shortLabel: string;
  description: string;
  orderIndex: number;
  isActive: boolean;
}

export interface AcademicTaskType {
  id: string;
  code: string;
  label: string;
  unitLabel: string;
  inputMode: AcademicTaskTypeInputMode;
  supportsFocusTimer: boolean;
  minTarget: number;
  maxTarget: number;
  defaultTarget: number;
  iconKey: string;
  orderIndex: number;
  isActive: boolean;
}

export interface AcademicTaxonomySettings {
  schemaVersion: number;
  curriculumVersions: AcademicCurriculumVersion[];
  gradeLevels: AcademicGradeLevel[];
  tracks: AcademicTrack[];
  taskTypes: AcademicTaskType[];
  updatedAt?: FirestoreTimestamp | string | null;
}

export type ExamRhythmMode = 'auto' | 'manual';

export interface ExamLevelSubjectBlueprint {
  subjectId: string;
  questionCount: number;
  orderIndex: number;
  applicableTrackIds?: string[];
  isOptional?: boolean;
}

export interface CurriculumLevelExamRules {
  wrongToCorrectDivisor: number;
  defaultDurationMinutes: number;
  blockAlertMinutes: number | number[];
  rhythmTickSeconds: number;
  startTimeHint?: string | null;
  subjectQuestionLimits?: Record<string, number>;
  subjectBlueprints?: ExamLevelSubjectBlueprint[];
  totalQuestionCount?: number;
  effectiveQuestionsPerStudent?: number;
  trackQuestionTotals?: Record<string, number>;
  bufferMinutes?: number;
  rhythmMode?: ExamRhythmMode;
}

export interface CurriculumLevelDoc {
  id: string;
  name: string;
  shortName: string;
  description: string | null;
  color: string | null;
  sortOrder: number;
  isActive: boolean;
  examRules?: CurriculumLevelExamRules;
  applicableGradeIds?: string[];
  applicableTrackIds?: string[];
  curriculumVersion?: string;
  updatedAt: FirestoreTimestamp;
}

export type CurriculumLevel = CurriculumLevelDoc;

export interface CurriculumSubjectDoc {
  id: string;
  name: string;
  color: string | null;
  sortOrder: number;
  levelIds: string[];
  taskTypeIds: string[];
  branchCodesByLevel: Record<string, string[]>;
  applicableGradeIds?: string[];
  applicableTrackIds?: string[];
  curriculumVersion?: string;
  isActive: boolean;
  updatedAt: FirestoreTimestamp;
}

export type CurriculumSubject = CurriculumSubjectDoc;

export interface CurriculumTopicDoc {
  id: string;
  levelId: string;
  subjectId: string;
  name: string;
  subtopics: string[];
  outcomes: string[];
  yearlyQuestionDistribution: Record<string, number>;
  importanceWeight: number | null;
  applicableGradeIds?: string[];
  applicableTrackIds?: string[];
  curriculumVersion?: string;
  examWeight?: number | null;
  learningOutcomeCode?: string | null;
  sortOrder: number;
  isActive: boolean;
  updatedAt: FirestoreTimestamp;
}

export type CurriculumTopic = CurriculumTopicDoc;

export interface CurriculumTaskTypeDoc {
  id: string;
  code: string;
  name: string;
  description: string | null;
  metricType: CurriculumMetricType | string;
  unitLabel?: string;
  inputMode?: AcademicTaskTypeInputMode;
  supportsFocusTimer?: boolean;
  minTarget?: number;
  maxTarget?: number;
  defaultTarget?: number;
  iconKey?: string;
  color: string | null;
  sortOrder: number;
  isActive: boolean;
  updatedAt: FirestoreTimestamp;
}

// ============================================================================
// Kategori 3: Planlama, Görev, Kurs & Zaman Takibi (6 Tablo)
// ============================================================================

export interface ProviderDayNote {
  role: ProviderRole | string;
  note?: string;
  draftNote?: string;
}

export interface DailyProgramTask {
  id: string;
  linkId?: string | null;
  orgId?: string | null;
  assignedById: string;
  assignedByRole: ProviderRole | string;
  type: string;
  metricType?: string;
  taskTypeCode?: string;
  inputMode?: AcademicTaskTypeInputMode;
  unitLabel?: string;
  subjectId?: string | null;
  topicId?: string | null;
  resourceId?: string | null;
  targetCount: number;
  completedCount: number;
  isDone: boolean;
  status?: 'pending' | 'completed' | 'missed_no_result' | string;
  title?: string | null;
  examResultId?: string | null;
}

export type DailyTask = DailyProgramTask;

export interface DailyProgramDoc {
  id: string;
  studentId: string;
  programDate: ISODateString;
  participantProviderIds: string[];
  participantOrgIds: string[];
  providerNotes: Record<string, ProviderDayNote>;
  studentNote: string | null;
  tasks: DailyProgramTask[];
  draftTasks: DailyProgramTask[];
  hasDraft: boolean;
  isPublished: boolean;
  publishedAt: FirestoreTimestamp | null;
  updatedAt: FirestoreTimestamp;
}

export interface BookGoal {
  resourceId: string;
  title?: string;
  targetCompletionPercent: number;
  currentCompletionPercent: number;
  isDone: boolean;
}

export interface TopicGoal {
  subjectId: string;
  topicId: string;
  topicName?: string;
  targetQuestions: number;
  solvedQuestions: number;
  isDone: boolean;
}

export interface MonthlyGoalDoc {
  id: string;
  orgId: string | null;
  studentId: string;
  createdByProviderId: string | null;
  monthKey: MonthKey;
  coachNote: string | null;
  bookGoals: BookGoal[];
  topicGoals: TopicGoal[];
  questionTarget: number | null;
  updatedAt: FirestoreTimestamp;
}

export interface StudySessionDoc {
  id: string;
  orgId: string | null;
  studentId: string;
  subjectId: string | null;
  topicId: string | null;
  toolType: StudyToolType;
  sessionDate: ISODateString;
  durationSeconds: number;
  focusScore: number | null;
  metadata: Record<string, unknown>;
  createdAt: FirestoreTimestamp;
}

export interface CourseDoc extends AuditableTimestamps, SoftDeletableFlagOnly {
  id: string;
  orgId: string | null;
  contextType: ContextType;
  instructorId: string;
  title: string;
  description: string | null;
  thumbnailUrl: string | null;
  levelId: string | null;
  subjectId: string | null;
  courseType: CourseType;
  price: number;
  totalLessons: number;
  totalDurationMinutes: number;
  status: string;
}

export interface CourseLessonAttachment {
  id: string;
  title: string;
  fileUrl: string;
  mimeType?: string;
}

export interface CourseLessonDoc {
  id: string;
  courseId: string;
  title: string;
  description: string | null;
  videoUrl: string | null;
  liveMeetingUrl: string | null;
  attachments: CourseLessonAttachment[];
  durationSeconds: number;
  sortOrder: number;
  isFreePreview: boolean;
  updatedAt: FirestoreTimestamp;
}

export interface CourseEnrollmentDoc {
  id: string;
  courseId: string;
  studentId: string;
  orgId: string | null;
  status?: 'active' | 'pending_instructor_approval' | 'rejected' | string;
  paymentStatus?: 'free' | 'paid' | 'direct_to_instructor' | string;
  pricePaid?: number;
  approvalNote?: string | null;
  completedLessonIds: string[];
  progressPercent: number;
  lastLessonId: string | null;
  enrolledAt: FirestoreTimestamp;
  completedAt: FirestoreTimestamp | null;
  updatedAt: FirestoreTimestamp;
}

// ============================================================================
// Kategori 4: Deneme, Psikometri (PDR) & Raporlar (5 Tablo)
// ============================================================================

export interface ExamSubjectScore {
  correct: number;
  wrong: number;
  empty: number;
  net: number;
}

export interface ExamResultDoc {
  id: string;
  orgId: string | null;
  studentId: string;
  resourceId: string | null;
  examName: string;
  examType: ExamType | string;
  examDate: ISODateString;
  scores: Record<string, ExamSubjectScore>;
  totalNet: number;
  rankPosition: number | null;
  percentile: number | null;
  participantCount: number | null;
  isAnalyzed: boolean;
  updatedAt: FirestoreTimestamp;
}

export interface ExamErrorItem {
  questionNo?: number;
  subjectId: string;
  topicId: string;
  errorReason: string;
  questionVaultId?: string | null;
  note?: string;
}

export interface ExamAnalysisDoc {
  id: string;
  examResultId: string;
  studentId: string;
  orgId: string | null;
  errorItems: Record<string, ExamErrorItem>;
  aiSummary: string | null;
  updatedAt: FirestoreTimestamp;
}

export interface AssessmentQuestionOption {
  value: string | number;
  label: string;
  scoreWeight?: number;
  dimensionKey?: string;
}

export interface AssessmentQuestion {
  id: string;
  order: number;
  text: string;
  questionType: 'likert' | 'multiple_choice' | 'open_ended' | string;
  dimensionKey?: string;
  reverseScored?: boolean;
  options?: AssessmentQuestionOption[];
}

export interface AssessmentResultRule {
  id: string;
  dimensionKey?: string;
  minScore: number;
  maxScore: number;
  label: string;
  interpretation: string;
  recommendedAction?: string;
}

export interface AssessmentTemplateDoc extends AuditableTimestamps, SoftDeletableFlagOnly {
  id: string;
  orgId: string | null;
  code: string;
  title: string;
  description: string | null;
  category: string;
  version: number;
  scoringMode: string;
  questions: AssessmentQuestion[];
  resultRules: AssessmentResultRule[];
  aiPromptTemplate: string | null;
  isActive: boolean;
  createdBy: string;
}

export interface AssessmentResponseDoc {
  id: string;
  templateId: string;
  templateVersion: number;
  studentId: string;
  orgId: string | null;
  answers: Record<string, unknown>;
  dimensionScores: Record<string, number>;
  totalScore: number | null;
  resultLabel: string | null;
  aiInsight: string | null;
  coachEvaluation: string | null;
  completedAt: FirestoreTimestamp;
}

export interface PeriodicReportMetricsSnapshot {
  completedTaskCount?: number;
  totalStudyMinutes?: number;
  solvedQuestionCount?: number;
  examCount?: number;
  averageNet?: number;
  attendanceRate?: number;
}

export interface PeriodicReportDoc {
  id: string;
  orgId: string | null;
  studentId: string;
  coachId: string | null;
  periodType: string;
  periodStart: ISODateString;
  periodEnd: ISODateString;
  metricsSnapshot: PeriodicReportMetricsSnapshot;
  coachEvaluation: string | null;
  aiAnalysisText: string | null;
  pdfStoragePath: string | null;
  pdfDownloadUrl: string | null;
  sentToParentAt: FirestoreTimestamp | null;
  createdAt: FirestoreTimestamp;
}

export interface ProgramTemplateDayBlock {
  dayOffset: number;
  tasks: DailyProgramTask[];
}

export interface ProgramTemplateDoc extends AuditableTimestamps, SoftDeletableFlagOnly {
  id: string;
  orgId: string | null;
  ownerUserId: string;
  ownerRoleId: string;
  title: string;
  description: string | null;
  levelId: string | null;
  trackId: string | null;
  dayOffsetBlocks: ProgramTemplateDayBlock[];
  blocks?: Record<string, unknown>[];
  isSharedInOrg: boolean;
}

export interface GuidanceDepartmentDoc extends SoftDeletableFlagOnly {
  id: string;
  programCode: string | null;
  universityName: string;
  universityType: 'devlet' | 'vakif' | 'kktc' | 'yurtdisi' | 'other' | string;
  city: string;
  citySlug: string;
  facultyName: string | null;
  departmentName: string;
  departmentSlug: string;
  scoreType: 'SAY' | 'EA' | 'SOZ' | 'DIL' | 'TYT' | 'OTHER' | string;
  scholarshipType: string | null;
  educationType: string | null;
  durationYears: number | null;
  year: number | null;
  quota: number | null;
  minScore: number | null;
  minRank: number | null;
  searchTokens: string[];
  isActive: boolean;
  contentHash: string;
  createdAt?: FirestoreTimestamp;
  updatedAt: FirestoreTimestamp;
}

