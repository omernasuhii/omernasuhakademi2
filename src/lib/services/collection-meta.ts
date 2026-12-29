// FILE: src/lib/services/collection-meta.ts
import { TTL_DAYS } from '@/lib/types/constants';
import type {
  AnyCollectionName,
  RootCollectionName,
  SubcollectionName,
} from '@/lib/types/schema';

/**
 * Şemada `isDeleted` alanı bulunan 19 koleksiyonun kesin listesi (18 kök + 1 alt koleksiyon).
 * Bu liste dışındaki koleksiyonlara `where('isDeleted', '==', false)` EKLENMEZ.
 */
export const SOFT_DELETABLE_COLLECTIONS = [
  'users',
  'organizations',
  'memberships',
  'provider_profiles',
  'student_provider_links',
  'family_links',
  'program_templates',
  'courses',
  'assessment_templates',
  'guidance_departments',
  'resources_catalog',
  'community_posts',
  'community_posts__comments',
  'organization_classes',
  'store_products',
  'provider_client_ledgers',
  'crm_pipelines',
  'crm_forms',
  'crm_leads',
  'hr_applications',
  'risk_alerts',
] as const satisfies ReadonlyArray<AnyCollectionName>;

export type SoftDeletableCollectionName = (typeof SOFT_DELETABLE_COLLECTIONS)[number];

const SOFT_DELETABLE_SET = new Set<string>(SOFT_DELETABLE_COLLECTIONS);

/**
 * `deletedAt` ve `deletedBy` alanlarını da barındıran tam SoftDeletable koleksiyonlar
 * (diğerleri şemada yalnızca `isDeleted` boolean kolonu taşır).
 */
export const FULL_SOFT_DELETABLE_COLLECTIONS = [
  'users',
  'organizations',
  'memberships',
  'student_provider_links',
  'family_links',
  'crm_pipelines',
  'crm_leads',
] as const satisfies ReadonlyArray<SoftDeletableCollectionName>;

const FULL_SOFT_DELETABLE_SET = new Set<string>(FULL_SOFT_DELETABLE_COLLECTIONS);

/**
 * `createdAt` + `updatedAt` alanlarının her ikisini de taşıyan koleksiyonlar.
 */
export const AUDITABLE_TIMESTAMP_COLLECTIONS = [
  'users',
  'organizations',
  'provider_profiles',
  'student_provider_links',
  'family_links',
  'program_templates',
  'courses',
  'assessment_templates',
  'library_reservations',
  'services',
  'appointments',
  'conversations',
  'academy_events',
  'announcements',
  'community_posts',
  'organization_branches',
  'publisher_questions',
  'publisher_drafts',
  'store_products',
  'store_orders',
  'order_returns',
  'subscriptions',
  'provider_client_ledgers',
  'ai_chats',
  'question_vault',
  'marketing_assets',
  'crm_pipelines',
  'crm_forms',
  'crm_leads',
  'hr_applications',
  'admin_dev_notes',
] as const satisfies ReadonlyArray<AnyCollectionName>;

/**
 * `expiresAt` alanına sahip koleksiyonlar için TTL gün eşleştirmesi.
 */
export const TTL_COLLECTION_DAYS: Partial<Record<AnyCollectionName, number>> = {
  notifications: TTL_DAYS.notifications,
  communication_logs: TTL_DAYS.communication_logs,
  audit_logs: TTL_DAYS.audit_logs,
  error_logs: TTL_DAYS.error_logs,
  turnstile_logs: TTL_DAYS.turnstile_logs,
  ai_sync_queue: TTL_DAYS.ai_sync_queue,
  abandoned_carts: TTL_DAYS.abandoned_carts,
  ai_knowledge_index: TTL_DAYS.audit_logs,
  risk_alerts: TTL_DAYS.resolved_risk_alerts,
};

/**
 * İstemci tarafında yazılması yasak olan sunucu-özel koleksiyonlar.
 */
export const CLIENT_READONLY_COLLECTIONS = [
  'analytics_rollups',
  'wallets',
  'wallet_transactions',
  'payout_accruals',
] as const satisfies ReadonlyArray<RootCollectionName>;

const CLIENT_READONLY_SET = new Set<string>(CLIENT_READONLY_COLLECTIONS);

/**
 * Çok kiracılı izolasyon (`orgId` alanı) barındıran koleksiyonlar.
 */
export const TENANT_SCOPED_COLLECTIONS = [
  'memberships',
  'student_provider_links',
  'family_links',
  'program_templates',
  'monthly_goals',
  'study_sessions',
  'courses',
  'course_enrollments',
  'exam_results',
  'exam_analyses',
  'assessment_templates',
  'assessment_responses',
  'periodic_reports',
  'student_books',
  'library_seats',
  'library_reservations',
  'library_borrows',
  'services',
  'provider_schedules',
  'appointments',
  'conversations',
  'academy_events',
  'event_registrations',
  'academic_calendar',
  'announcements',
  'community_posts',
  'organization_branches',
  'organization_classes',
  'organization_feedbacks',
  'turnstile_logs',
  'provider_client_ledgers',
  'coupons',
  'abandoned_carts',
  'ai_chats',
  'question_vault',
  'ai_knowledge_index',
  'media_assets',
  'marketing_assets',
  'crm_pipelines',
  'crm_forms',
  'crm_leads',
  'hr_applications',
  'analytics_rollups',
  'risk_alerts',
  'notifications',
  'communication_logs',
  'audit_logs',
] as const satisfies ReadonlyArray<RootCollectionName>;

const TENANT_SCOPED_SET = new Set<string>(TENANT_SCOPED_COLLECTIONS);

/**
 * Kritik mutasyonlarda varsayılan olarak `audit_logs` kaydı açılacak koleksiyonlar.
 */
export const DEFAULT_AUDITED_COLLECTIONS = [
  'users',
  'organizations',
  'rbac_roles',
  'memberships',
  'provider_profiles',
  'student_provider_links',
  'family_links',
  'program_templates',
  'courses',
  'assessment_templates',
  'guidance_departments',
  'resources_catalog',
  'library_seats',
  'library_reservations',
  'library_borrows',
  'services',
  'appointments',
  'organization_branches',
  'organization_classes',
  'publisher_questions',
  'publisher_drafts',
  'store_products',
  'store_orders',
  'order_returns',
  'subscriptions',
  'provider_client_ledgers',
  'coupons',
  'crm_pipelines',
  'crm_forms',
  'crm_leads',
  'hr_applications',
  'risk_alerts',
  'system_settings',
  'system_site_blueprint',
] as const satisfies ReadonlyArray<AnyCollectionName>;

const DEFAULT_AUDITED_SET = new Set<string>(DEFAULT_AUDITED_COLLECTIONS);

export function isSoftDeletableCollection(collectionName: AnyCollectionName): boolean {
  return SOFT_DELETABLE_SET.has(collectionName);
}

export function isFullSoftDeletableCollection(
  collectionName: AnyCollectionName
): boolean {
  return FULL_SOFT_DELETABLE_SET.has(collectionName);
}

export function isClientReadonlyCollection(collectionName: AnyCollectionName): boolean {
  return CLIENT_READONLY_SET.has(collectionName);
}

export function isTenantScopedCollection(collectionName: AnyCollectionName): boolean {
  return TENANT_SCOPED_SET.has(collectionName);
}

export function isDefaultAuditedCollection(collectionName: AnyCollectionName): boolean {
  return DEFAULT_AUDITED_SET.has(collectionName);
}

export function getCollectionTtlDays(
  collectionName: AnyCollectionName
): number | undefined {
  return TTL_COLLECTION_DAYS[collectionName];
}

export const SUBCOLLECTION_METADATA: Record<
  SubcollectionName,
  {
    parentCollection: RootCollectionName;
    subcollectionSegment: string;
    parentForeignKey: string;
  }
> = {
  courses__lessons: {
    parentCollection: 'courses',
    subcollectionSegment: 'lessons',
    parentForeignKey: 'courseId',
  },
  conversations__messages: {
    parentCollection: 'conversations',
    subcollectionSegment: 'messages',
    parentForeignKey: 'conversationId',
  },
  community_posts__comments: {
    parentCollection: 'community_posts',
    subcollectionSegment: 'comments',
    parentForeignKey: 'postId',
  },
  ai_chats__messages: {
    parentCollection: 'ai_chats',
    subcollectionSegment: 'messages',
    parentForeignKey: 'chatId',
  },
  crm_forms__submissions: {
    parentCollection: 'crm_forms',
    subcollectionSegment: 'submissions',
    parentForeignKey: 'formId',
  },
};

export const COLLECTION_META = {
  SOFT_DELETABLE_COLLECTIONS,
  FULL_SOFT_DELETABLE_COLLECTIONS,
  AUDITABLE_TIMESTAMP_COLLECTIONS,
  TTL_COLLECTION_DAYS,
  CLIENT_READONLY_COLLECTIONS,
  TENANT_SCOPED_COLLECTIONS,
  DEFAULT_AUDITED_COLLECTIONS,
  SUBCOLLECTION_METADATA,
  isSoftDeletableCollection,
  isFullSoftDeletableCollection,
  isClientReadonlyCollection,
  isTenantScopedCollection,
  isDefaultAuditedCollection,
  getCollectionTtlDays,
} as const;
