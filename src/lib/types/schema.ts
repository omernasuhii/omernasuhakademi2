// FILE: src/lib/types/schema.ts
export * from './primitives';
export * from './constants';
export * from './domains/identity';
export * from './domains/academic';
export * from './domains/library';
export * from './domains/engagement';
export * from './domains/institution-publisher';
export * from './domains/commerce';
export * from './domains/ai-crm-media';
export * from './domains/system';

import type {
  FamilyLinkDoc,
  MembershipDoc,
  OrganizationDoc,
  ProviderProfileDoc,
  RbacRoleDoc,
  StudentProviderLinkDoc,
  UserDeviceDoc,
  UserDoc,
} from './domains/identity';
import type {
  AssessmentResponseDoc,
  AssessmentTemplateDoc,
  CourseDoc,
  CourseEnrollmentDoc,
  CourseLessonDoc,
  CurriculumLevelDoc,
  CurriculumSubjectDoc,
  CurriculumTaskTypeDoc,
  CurriculumTopicDoc,
  DailyProgramDoc,
  ExamAnalysisDoc,
  ExamResultDoc,
  GuidanceDepartmentDoc,
  MonthlyGoalDoc,
  PeriodicReportDoc,
  ProgramTemplateDoc,
  StudySessionDoc,
} from './domains/academic';
import type {
  LibraryBorrowDoc,
  LibraryReservationDoc,
  LibrarySeatDoc,
  ResourceCatalogDoc,
  StudentBookDoc,
} from './domains/library';
import type {
  AcademicCalendarDoc,
  AcademyEventDoc,
  AnnouncementDoc,
  AppointmentDoc,
  CommunityPostCommentDoc,
  CommunityPostDoc,
  ConversationDoc,
  ConversationMessageDoc,
  EventRegistrationDoc,
  ProviderScheduleDoc,
  ServiceDoc,
} from './domains/engagement';
import type {
  OrganizationBranchDoc,
  OrganizationClassDoc,
  OrganizationFeedbackDoc,
  PublisherDraftDoc,
  PublisherQuestionDoc,
  TurnstileLogDoc,
} from './domains/institution-publisher';
import type {
  AbandonedCartDoc,
  CouponDoc,
  OrderReturnDoc,
  PayoutAccrualDoc,
  ProviderClientLedgerDoc,
  ReferralDoc,
  StoreOrderDoc,
  StoreProductDoc,
  SubscriptionDoc,
  WalletDoc,
  WalletTransactionDoc,
} from './domains/commerce';
import type {
  AiChatDoc,
  AiChatMessageDoc,
  AiKnowledgeIndexDoc,
  AiSyncQueueDoc,
  CrmFormDoc,
  CrmFormSubmissionDoc,
  CrmLeadDoc,
  CrmPipelineDoc,
  HrApplicationDoc,
  I18nTranslationDoc,
  MarketingAssetDoc,
  MediaAssetDoc,
  QuestionVaultDoc,
} from './domains/ai-crm-media';
import type {
  AdminDevNoteDoc,
  AnalyticsRollupDoc,
  AuditLogDoc,
  CommunicationLogDoc,
  ErrorLogDoc,
  NotificationDoc,
  RiskAlertDoc,
  SystemSettingDoc,
  SystemSiteBlueprintDoc,
} from './domains/system';

export const ROOT_COLLECTIONS = [
  // Kategori 1: Kimlik, Kurum, Eğitimci Keşif & Bağlar, Yetki (8)
  'users',
  'organizations',
  'rbac_roles',
  'memberships',
  'provider_profiles',
  'student_provider_links',
  'family_links',
  'user_devices',
  // Kategori 2: Merkezi Müfredat Ağacı (4)
  'curriculum_levels',
  'curriculum_subjects',
  'curriculum_topics',
  'curriculum_task_types',
  // Kategori 3: Planlama, Görev, Kurs & Zaman Takibi (6 kök)
  'daily_programs',
  'program_templates',
  'monthly_goals',
  'study_sessions',
  'courses',
  'course_enrollments',
  // Kategori 4: Deneme, Psikometri (PDR), Rehberlik & Raporlar (6)
  'exam_results',
  'exam_analyses',
  'assessment_templates',
  'assessment_responses',
  'periodic_reports',
  'guidance_departments',
  // Kategori 5: Kaynak Katalog, Kütüphane & Salon (5)
  'resources_catalog',
  'student_books',
  'library_seats',
  'library_reservations',
  'library_borrows',
  // Kategori 6: Randevu, İletişim, Etkinlik & Topluluk (9 kök)
  'services',
  'provider_schedules',
  'appointments',
  'conversations',
  'academy_events',
  'event_registrations',
  'academic_calendar',
  'announcements',
  'community_posts',
  // Kategori 7: Kurumsal Şube, Sınıf & Evrensel Turnike (4)
  'organization_branches',
  'organization_classes',
  'organization_feedbacks',
  'turnstile_logs',
  // Kategori 8: Yayıncı & Soru Bankası Üretimi (2)
  'publisher_questions',
  'publisher_drafts',
  // Kategori 9: Mağaza, Kota SaaS Finans, Ön Ödemeli Cüzdan & Cari Defter (11)
  'store_products',
  'store_orders',
  'order_returns',
  'subscriptions',
  'wallets',
  'wallet_transactions',
  'payout_accruals',
  'provider_client_ledgers',
  'coupons',
  'referrals',
  'abandoned_carts',
  // Kategori 10: Yapay Zekâ & Rol Bazlı Ön Filtreli RAG (4 kök)
  'ai_chats',
  'question_vault',
  'ai_knowledge_index',
  'ai_sync_queue',
  // Kategori 11: Panel Medya, Çoklu Dil (i18n) & Pazarlama Stüdyosu (3)
  'media_assets',
  'i18n_translations',
  'marketing_assets',
  // Kategori 12: Panel İçi CRM & İK Başvuru Yönetimi (4 kök)
  'crm_pipelines',
  'crm_forms',
  'crm_leads',
  'hr_applications',
  // Kategori 13: Durum Değerlendirmesi, Sistem & DevOps (9)
  'analytics_rollups',
  'risk_alerts',
  'system_settings',
  'system_site_blueprint',
  'admin_dev_notes',
  'notifications',
  'communication_logs',
  'audit_logs',
  'error_logs',
] as const;

export const SUBCOLLECTIONS = [
  'courses__lessons',
  'conversations__messages',
  'community_posts__comments',
  'ai_chats__messages',
  'crm_forms__submissions',
] as const;

export interface RootCollectionMap {
  // Kategori 1
  users: UserDoc;
  organizations: OrganizationDoc;
  rbac_roles: RbacRoleDoc;
  memberships: MembershipDoc;
  provider_profiles: ProviderProfileDoc;
  student_provider_links: StudentProviderLinkDoc;
  family_links: FamilyLinkDoc;
  user_devices: UserDeviceDoc;
  // Kategori 2
  curriculum_levels: CurriculumLevelDoc;
  curriculum_subjects: CurriculumSubjectDoc;
  curriculum_topics: CurriculumTopicDoc;
  curriculum_task_types: CurriculumTaskTypeDoc;
  // Kategori 3
  daily_programs: DailyProgramDoc;
  program_templates: ProgramTemplateDoc;
  monthly_goals: MonthlyGoalDoc;
  study_sessions: StudySessionDoc;
  courses: CourseDoc;
  course_enrollments: CourseEnrollmentDoc;
  // Kategori 4
  exam_results: ExamResultDoc;
  exam_analyses: ExamAnalysisDoc;
  assessment_templates: AssessmentTemplateDoc;
  assessment_responses: AssessmentResponseDoc;
  periodic_reports: PeriodicReportDoc;
  guidance_departments: GuidanceDepartmentDoc;
  // Kategori 5
  resources_catalog: ResourceCatalogDoc;
  student_books: StudentBookDoc;
  library_seats: LibrarySeatDoc;
  library_reservations: LibraryReservationDoc;
  library_borrows: LibraryBorrowDoc;
  // Kategori 6
  services: ServiceDoc;
  provider_schedules: ProviderScheduleDoc;
  appointments: AppointmentDoc;
  conversations: ConversationDoc;
  academy_events: AcademyEventDoc;
  event_registrations: EventRegistrationDoc;
  academic_calendar: AcademicCalendarDoc;
  announcements: AnnouncementDoc;
  community_posts: CommunityPostDoc;
  // Kategori 7
  organization_branches: OrganizationBranchDoc;
  organization_classes: OrganizationClassDoc;
  organization_feedbacks: OrganizationFeedbackDoc;
  turnstile_logs: TurnstileLogDoc;
  // Kategori 8
  publisher_questions: PublisherQuestionDoc;
  publisher_drafts: PublisherDraftDoc;
  // Kategori 9
  store_products: StoreProductDoc;
  store_orders: StoreOrderDoc;
  order_returns: OrderReturnDoc;
  subscriptions: SubscriptionDoc;
  wallets: WalletDoc;
  wallet_transactions: WalletTransactionDoc;
  payout_accruals: PayoutAccrualDoc;
  provider_client_ledgers: ProviderClientLedgerDoc;
  coupons: CouponDoc;
  referrals: ReferralDoc;
  abandoned_carts: AbandonedCartDoc;
  // Kategori 10
  ai_chats: AiChatDoc;
  question_vault: QuestionVaultDoc;
  ai_knowledge_index: AiKnowledgeIndexDoc;
  ai_sync_queue: AiSyncQueueDoc;
  // Kategori 11
  media_assets: MediaAssetDoc;
  i18n_translations: I18nTranslationDoc;
  marketing_assets: MarketingAssetDoc;
  // Kategori 12
  crm_pipelines: CrmPipelineDoc;
  crm_forms: CrmFormDoc;
  crm_leads: CrmLeadDoc;
  hr_applications: HrApplicationDoc;
  // Kategori 13
  analytics_rollups: AnalyticsRollupDoc;
  risk_alerts: RiskAlertDoc;
  system_settings: SystemSettingDoc;
  system_site_blueprint: SystemSiteBlueprintDoc;
  admin_dev_notes: AdminDevNoteDoc;
  notifications: NotificationDoc;
  communication_logs: CommunicationLogDoc;
  audit_logs: AuditLogDoc;
  error_logs: ErrorLogDoc;
}

export interface SubcollectionMap {
  courses__lessons: CourseLessonDoc;
  conversations__messages: ConversationMessageDoc;
  community_posts__comments: CommunityPostCommentDoc;
  ai_chats__messages: AiChatMessageDoc;
  crm_forms__submissions: CrmFormSubmissionDoc;
}

export type AllCollectionsMap = RootCollectionMap & SubcollectionMap;
export type RootCollectionName = keyof RootCollectionMap;
export type SubcollectionName = keyof SubcollectionMap;
export type AnyCollectionName = keyof AllCollectionsMap;
export type CollectionDoc<K extends AnyCollectionName> = AllCollectionsMap[K];
