// FILE: src/lib/types/constants.ts

export const ROLE_IDS = {
  SUPER_ADMIN: 'super_admin',
  HQ_ADMIN: 'hq_admin',
  INSTITUTION_ADMIN: 'institution_admin',
  LIBRARY_ADMIN: 'library_admin',
  STORE_ADMIN: 'store_admin',
  PUBLISHER: 'publisher',
  TURNSTILE_DESK: 'turnstile_desk',
  COACH: 'coach',
  PRIVATE_TUTOR: 'private_tutor',
  PARENT: 'parent',
  STUDENT: 'student',
  DEMO_USER: 'demo_user',
} as const;
export type RoleId = (typeof ROLE_IDS)[keyof typeof ROLE_IDS];

export const ORG_TYPES = {
  HQ: 'hq',
  INSTITUTION: 'institution',
  COACHING_OFFICE: 'coaching_office',
  LIBRARY: 'library',
  BOOKSTORE: 'bookstore',
  PUBLISHER: 'publisher',
} as const;
export type OrgType = (typeof ORG_TYPES)[keyof typeof ORG_TYPES];

export const ORG_STATUSES = {
  ACTIVE: 'active',
  TRIAL: 'trial',
  SUSPENDED: 'suspended',
  PENDING: 'pending',
} as const;
export type OrgStatus = (typeof ORG_STATUSES)[keyof typeof ORG_STATUSES];

export const USER_STATUSES = {
  ACTIVE: 'active',
  PENDING_APPROVAL: 'pending_approval',
  SUSPENDED: 'suspended',
} as const;
export type UserStatus = (typeof USER_STATUSES)[keyof typeof USER_STATUSES];

export const USER_APPROVAL_STATUSES = {
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
} as const;
export type UserApprovalStatus =
  (typeof USER_APPROVAL_STATUSES)[keyof typeof USER_APPROVAL_STATUSES];

export const COACH_SCHEDULING_MODES = {
  FLEXIBLE: 'flexible',
  SLOTS: 'slots',
} as const;
export type CoachSchedulingMode =
  (typeof COACH_SCHEDULING_MODES)[keyof typeof COACH_SCHEDULING_MODES];

export const MEMBERSHIP_STATUSES = {
  ACTIVE: 'active',
  INVITED: 'invited',
  SUSPENDED: 'suspended',
  EXPIRED: 'expired',
} as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[keyof typeof MEMBERSHIP_STATUSES];

export const CONTEXT_TYPES = {
  INDEPENDENT: 'independent',
  ORGANIZATION: 'organization',
} as const;
export type ContextType = (typeof CONTEXT_TYPES)[keyof typeof CONTEXT_TYPES];

export const RBAC_SCOPES = {
  GLOBAL: 'global',
  ORGANIZATION: 'organization',
  INDEPENDENT: 'independent',
} as const;
export type RbacScope = (typeof RBAC_SCOPES)[keyof typeof RBAC_SCOPES];

export const PROVIDER_ROLES = {
  COACH: 'coach',
  PRIVATE_TUTOR: 'private_tutor',
  COUNSELOR: 'counselor',
} as const;
export type ProviderRole = (typeof PROVIDER_ROLES)[keyof typeof PROVIDER_ROLES];

export const LINK_REQUEST_SOURCES = {
  STUDENT_DISCOVERY_CTA: 'student_discovery_cta',
  PROVIDER_INVITE: 'provider_invite',
  ORG_ASSIGNMENT: 'org_assignment',
} as const;
export type LinkRequestSource =
  (typeof LINK_REQUEST_SOURCES)[keyof typeof LINK_REQUEST_SOURCES];

export const LINK_ACCESS_STATUSES = {
  PENDING_APPROVAL: 'pending_approval',
  ACTIVE: 'active',
  GRACE_PERIOD: 'grace_period',
  FROZEN_LOCKED: 'frozen_locked',
  ENDED_BY_STUDENT: 'ended_by_student',
  ENDED_BY_PROVIDER: 'ended_by_provider',
  REJECTED: 'rejected',
} as const;
export type LinkAccessStatus =
  (typeof LINK_ACCESS_STATUSES)[keyof typeof LINK_ACCESS_STATUSES];

export const BILLING_MODELS = {
  PREPAID_28D_PER_STUDENT: 'prepaid_28d_per_student',
  PROVIDER_QUOTA_SLOT: 'provider_quota_slot',
  ORG_SEAT_LICENSE: 'org_seat_license',
} as const;
export type BillingModel = (typeof BILLING_MODELS)[keyof typeof BILLING_MODELS];

export const PREPAID_TIER_CODES = {
  BRONZE: 'bronze',
  SILVER: 'silver',
  GOLD: 'gold',
} as const;
export type PrepaidTierCode = (typeof PREPAID_TIER_CODES)[keyof typeof PREPAID_TIER_CODES];

export const FAMILY_RELATION_TYPES = {
  MOTHER: 'mother',
  FATHER: 'father',
  GUARDIAN: 'guardian',
} as const;
export type FamilyRelationType =
  (typeof FAMILY_RELATION_TYPES)[keyof typeof FAMILY_RELATION_TYPES];

export const FAMILY_LINK_STATUSES = {
  PENDING: 'pending',
  ACTIVE: 'active',
  REVOKED: 'revoked',
} as const;
export type FamilyLinkStatus =
  (typeof FAMILY_LINK_STATUSES)[keyof typeof FAMILY_LINK_STATUSES];

export const DEVICE_PLATFORMS = {
  WEB: 'web',
  ANDROID: 'android',
  IOS: 'ios',
} as const;
export type DevicePlatform = (typeof DEVICE_PLATFORMS)[keyof typeof DEVICE_PLATFORMS];

export const DELIVERY_MODES = {
  IN_PERSON: 'in_person',
  ONLINE: 'online',
} as const;
export type DeliveryMode = (typeof DELIVERY_MODES)[keyof typeof DELIVERY_MODES];

export const CURRICULUM_METRIC_TYPES = {
  QUESTION: 'question',
  MINUTE: 'minute',
  PAGE: 'page',
  VIDEO: 'video',
  EXAM: 'exam',
} as const;
export type CurriculumMetricType =
  (typeof CURRICULUM_METRIC_TYPES)[keyof typeof CURRICULUM_METRIC_TYPES];

export const STUDY_TOOL_TYPES = {
  POMODORO: 'pomodoro',
  STOPWATCH: 'stopwatch',
  EXAM_METRONOME: 'exam_metronome',
} as const;
export type StudyToolType = (typeof STUDY_TOOL_TYPES)[keyof typeof STUDY_TOOL_TYPES];

export const COURSE_TYPES = {
  RECORDED: 'recorded',
  LIVE: 'live',
  HYBRID: 'hybrid',
} as const;
export type CourseType = (typeof COURSE_TYPES)[keyof typeof COURSE_TYPES];

export const EXAM_TYPES = {
  TYT_GENEL: 'tyt_genel',
  AYT_GENEL: 'ayt_genel',
  TYT_BRANS: 'tyt_brans',
  LGS: 'lgs',
  YDT: 'ydt',
} as const;
export type ExamType = (typeof EXAM_TYPES)[keyof typeof EXAM_TYPES];

export const RESOURCE_TYPES = {
  QUESTION_BANK: 'question_bank',
  TOPIC_BOOK: 'topic_book',
  MOCK_EXAM: 'mock_exam',
  VIDEO_PLAYLIST: 'video_playlist',
  YOUTUBE_CHANNEL: 'youtube_channel',
  YOUTUBE_PLAYLIST: 'youtube_playlist',
  EBOOK_PDF: 'ebook_pdf',
  PAST_EXAM: 'past_exam',
} as const;
export type ResourceType = (typeof RESOURCE_TYPES)[keyof typeof RESOURCE_TYPES];

export const CONVERSATION_TYPES = {
  DIRECT: 'direct',
  DISCOVERY_PRE_LINK: 'discovery_pre_link',
  PARENT_TEACHER: 'parent_teacher',
} as const;
export type ConversationType =
  (typeof CONVERSATION_TYPES)[keyof typeof CONVERSATION_TYPES];

export const EVENT_RSVP_STATUSES = {
  REGISTERED: 'registered',
  CHECKED_IN: 'checked_in',
  ATTENDED: 'attended',
  CANCELLED: 'cancelled',
} as const;
export type EventRsvpStatus =
  (typeof EVENT_RSVP_STATUSES)[keyof typeof EVENT_RSVP_STATUSES];

export const TURNSTILE_ENTRY_CATEGORIES = {
  INSTITUTION_ATTENDANCE: 'institution_attendance',
  LIBRARY_SEAT_CHECKIN: 'library_seat_checkin',
  EVENT_TICKET_CHECKIN: 'event_ticket_checkin',
  VISITOR_PASS: 'visitor_pass',
} as const;
export type TurnstileEntryCategory =
  (typeof TURNSTILE_ENTRY_CATEGORIES)[keyof typeof TURNSTILE_ENTRY_CATEGORIES];

export const TURNSTILE_REFERENCE_TYPES = {
  NONE: 'none',
  MEMBERSHIP: 'membership',
  LIBRARY_RESERVATION: 'library_reservation',
  EVENT_REGISTRATION: 'event_registration',
} as const;
export type TurnstileReferenceType =
  (typeof TURNSTILE_REFERENCE_TYPES)[keyof typeof TURNSTILE_REFERENCE_TYPES];

export const TURNSTILE_DIRECTIONS = {
  IN: 'in',
  OUT: 'out',
} as const;
export type TurnstileDirection =
  (typeof TURNSTILE_DIRECTIONS)[keyof typeof TURNSTILE_DIRECTIONS];

export const TURNSTILE_ACCESS_METHODS = {
  QR: 'qr',
  CARD: 'card',
  MANUAL: 'manual',
} as const;
export type TurnstileAccessMethod =
  (typeof TURNSTILE_ACCESS_METHODS)[keyof typeof TURNSTILE_ACCESS_METHODS];

export const STORE_PRODUCT_CATEGORIES = {
  BOOK: 'book',
  STATIONERY: 'stationery',
  DIGITAL_PRODUCT: 'digital_product',
  COACHING_PACKAGE: 'coaching_package',
} as const;
export type StoreProductCategory =
  (typeof STORE_PRODUCT_CATEGORIES)[keyof typeof STORE_PRODUCT_CATEGORIES];

export const ORDER_DELIVERY_METHODS = {
  STORE_PICKUP: 'store_pickup',
  CARGO: 'cargo',
  DIGITAL: 'digital',
} as const;
export type OrderDeliveryMethod =
  (typeof ORDER_DELIVERY_METHODS)[keyof typeof ORDER_DELIVERY_METHODS];

export const SUBSCRIBER_TYPES = {
  PRIVATE_TUTOR: 'private_tutor',
  ORGANIZATION: 'organization',
  COACH: 'coach',
  STUDENT_ENTITLEMENT: 'student_entitlement',
} as const;
export type SubscriberType = (typeof SUBSCRIBER_TYPES)[keyof typeof SUBSCRIBER_TYPES];

export const SUBSCRIPTION_BILLING_TYPES = {
  MONTHLY_QUOTA: 'monthly_quota',
  PREPAID_PER_STUDENT_28D: 'prepaid_per_student_28d',
  SPONSORED_FREE: 'sponsored_free',
} as const;
export type SubscriptionBillingType =
  (typeof SUBSCRIPTION_BILLING_TYPES)[keyof typeof SUBSCRIPTION_BILLING_TYPES];

export const SUBSCRIPTION_PLAN_CODES = {
  TUTOR_10: 'tutor_10',
  TUTOR_25: 'tutor_25',
  STORE_STANDARD: 'store_standard',
  LIBRARY_PRO: 'library_pro',
  INSTITUTION_100: 'institution_100',
  STUDENT_FREE: 'student_free',
} as const;
export type SubscriptionPlanCode =
  (typeof SUBSCRIPTION_PLAN_CODES)[keyof typeof SUBSCRIPTION_PLAN_CODES];

export const WALLET_OWNER_TYPES = {
  USER: 'user',
  ORGANIZATION: 'organization',
} as const;
export type WalletOwnerType = (typeof WALLET_OWNER_TYPES)[keyof typeof WALLET_OWNER_TYPES];

export const WALLET_TRANSACTION_TYPES = {
  DEPOSIT: 'deposit',
  COACH_28D_ACTIVATION: 'coach_28d_activation',
  QUOTA_PLAN_PAYMENT: 'quota_plan_payment',
  REFERRAL_REWARD: 'referral_reward',
  WELCOME_BONUS_1500: 'welcome_bonus_1500',
  CHOCOLATE_REWARD: 'chocolate_reward',
  REFUND: 'refund',
} as const;
export type WalletTransactionType =
  (typeof WALLET_TRANSACTION_TYPES)[keyof typeof WALLET_TRANSACTION_TYPES];

export const WALLET_BALANCE_BUCKETS = {
  CASH: 'cash',
  BONUS: 'bonus',
} as const;
export type WalletBalanceBucket =
  (typeof WALLET_BALANCE_BUCKETS)[keyof typeof WALLET_BALANCE_BUCKETS];

export const WALLET_REFERENCE_TYPES = {
  STUDENT_PROVIDER_LINK: 'student_provider_link',
  SUBSCRIPTION: 'subscription',
  ORDER: 'order',
  REFERRAL: 'referral',
} as const;
export type WalletReferenceType =
  (typeof WALLET_REFERENCE_TYPES)[keyof typeof WALLET_REFERENCE_TYPES];

export const PAYEE_TYPES = {
  COACH: 'coach',
  PRIVATE_TUTOR: 'private_tutor',
  BOOKSTORE: 'bookstore',
  PUBLISHER_AUTHOR: 'publisher_author',
} as const;
export type PayeeType = (typeof PAYEE_TYPES)[keyof typeof PAYEE_TYPES];

export const LEDGER_PAYMENT_METHODS = {
  IBAN: 'iban',
  CASH: 'cash',
  CARD_EXTERNAL: 'card_external',
  OTHER: 'other',
} as const;
export type LedgerPaymentMethod =
  (typeof LEDGER_PAYMENT_METHODS)[keyof typeof LEDGER_PAYMENT_METHODS];

export const LEDGER_STATUSES = {
  UPCOMING: 'upcoming',
  PARTIAL: 'partial',
  PAID: 'paid',
  OVERDUE: 'overdue',
  CANCELLED: 'cancelled',
} as const;
export type LedgerStatus = (typeof LEDGER_STATUSES)[keyof typeof LEDGER_STATUSES];

export const AI_ASSISTANT_TYPES = {
  STUDENT_ASSISTANT: 'student_assistant',
  PARENT_ASSISTANT: 'parent_assistant',
  COACH_ON_ASSISTANT: 'coach_on_assistant',
  ORG_ASSISTANT: 'org_assistant',
  ADMIN_ASSISTANT: 'admin_assistant',
} as const;
export type AiAssistantType =
  (typeof AI_ASSISTANT_TYPES)[keyof typeof AI_ASSISTANT_TYPES];

export const RAG_ENTITY_TYPES = {
  STUDENT_SUMMARY: 'student_summary',
  EXAM_INSIGHT: 'exam_insight',
  ASSESSMENT_INSIGHT: 'assessment_insight',
  ORG_SUMMARY: 'org_summary',
  LOCAL_DIRECTORY: 'local_directory',
  BLUEPRINT_DOC: 'blueprint_doc',
  SOLVED_QUESTION: 'solved_question',
} as const;
export type RagEntityType = (typeof RAG_ENTITY_TYPES)[keyof typeof RAG_ENTITY_TYPES];

export const RAG_VISIBILITY_SCOPES = {
  SYSTEM_SHARED: 'system_shared',
  CITY_LOCAL: 'city_local',
  ORG_SCOPED: 'org_scoped',
  PROVIDER_STUDENT: 'provider_student',
  FAMILY_SHARED: 'family_shared',
  PRIVATE_USER: 'private_user',
} as const;
export type RagVisibilityScope =
  (typeof RAG_VISIBILITY_SCOPES)[keyof typeof RAG_VISIBILITY_SCOPES];

export const ROLLUP_SCOPE_TYPES = {
  GLOBAL: 'global',
  ORG: 'org',
  BRANCH: 'branch',
  CLASS: 'class',
  COACH: 'coach',
  PRIVATE_TUTOR: 'private_tutor',
} as const;
export type RollupScopeType =
  (typeof ROLLUP_SCOPE_TYPES)[keyof typeof ROLLUP_SCOPE_TYPES];

export const RISK_ALERT_CATEGORIES = {
  ACADEMIC_DROP: 'academic_drop',
  ATTENDANCE_ABSENCE: 'attendance_absence',
  PROGRAM_INACTIVITY: 'program_inactivity',
  PSYCHOMETRIC_SIGNAL: 'psychometric_signal',
  CHURN_RISK: 'churn_risk',
  PAYMENT_OVERDUE: 'payment_overdue',
} as const;
export type RiskAlertCategory =
  (typeof RISK_ALERT_CATEGORIES)[keyof typeof RISK_ALERT_CATEGORIES];

export const RISK_SEVERITIES = {
  LOW: 'low',
  MEDIUM: 'medium',
  HIGH: 'high',
  CRITICAL: 'critical',
} as const;
export type RiskSeverity = (typeof RISK_SEVERITIES)[keyof typeof RISK_SEVERITIES];

export const SYSTEM_SETTING_IDS = {
  SYSTEM: 'system',
  FINANCIAL: 'financial',
  REFERRAL: 'referral',
  NOTIFICATIONS: 'notifications',
  SECURITY: 'security',
  CURRICULUM_RULES: 'curriculum_rules',
} as const;
export type SystemSettingId =
  (typeof SYSTEM_SETTING_IDS)[keyof typeof SYSTEM_SETTING_IDS];

export const ACADEMIC_TAXONOMY_SETTING_ID = 'academic_taxonomy' as const;

export const ACADEMIC_GRADE_CATEGORIES = {
  MIDDLE_SCHOOL: 'middle_school',
  HIGH_SCHOOL: 'high_school',
  GRADUATE: 'graduate',
  ADULT_EXAM: 'adult_exam',
  CUSTOM: 'custom',
} as const;
export type AcademicGradeCategory =
  (typeof ACADEMIC_GRADE_CATEGORIES)[keyof typeof ACADEMIC_GRADE_CATEGORIES];

export const AUDIT_ACTION_TYPES = {
  CREATE: 'create',
  UPDATE: 'update',
  SOFT_DELETE: 'soft_delete',
  RESTORE: 'restore',
  ROLE_CHANGE: 'role_change',
  PERMISSION_OVERRIDE: 'permission_override',
  WALLET_TRANSACTION: 'wallet_transaction',
  SETTINGS_UPDATE: 'settings_update',
  LINK_STATUS_CHANGE: 'link_status_change',
  KVKK_CONSENT_CHANGE: 'kvkk_consent_change',
} as const;
export type AuditActionType =
  (typeof AUDIT_ACTION_TYPES)[keyof typeof AUDIT_ACTION_TYPES];

export const BUSINESS_DEFAULTS = {
  COACH_PREPAID_CYCLE_DAYS: 28,
  GRACE_PERIOD_DAYS: 7,
  MAX_ACTIVE_COURSE_ORGS: 1,
  MAX_ACTIVE_COACHES: 1,
  FREE_STUDENT_DEFAULT_AI_QUOTA: 20,
} as const;

export const TTL_DAYS = {
  notifications: 90,
  communication_logs: 60,
  audit_logs: 365,
  error_logs: 90,
  turnstile_logs: 180,
  ai_sync_queue: 14,
  abandoned_carts: 90,
  resolved_risk_alerts: 180,
} as const;
