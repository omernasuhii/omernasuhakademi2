// FILE: src/lib/services/audit-error-trash.service.ts
import {
  collection,
  type DocumentData,
  getCountFromServer,
  query,
  type QueryDocumentSnapshot,
  Timestamp,
  where,
} from 'firebase/firestore';
import { db } from '@/lib/infra/firebase';
import type {
  AuditLogDoc,
  CommunicationLogDoc,
  ErrorLogDoc,
} from '@/lib/types/domains/system';
import type {
  FirestoreTimestamp,
  PaginatedResult,
} from '@/lib/types/primitives';
import type { RootCollectionName } from '@/lib/types/schema';
import {
  isFullSoftDeletableCollection,
  SOFT_DELETABLE_COLLECTIONS,
} from './collection-meta';
import { AppError } from './error.service';
import { firestoreService, type WhereClause } from './firestore.service';

export type ErrorLogStatus = 'open' | 'resolved' | 'ignored';

export interface LogsAndTrashMetrics {
  criticalErrorsLast24h: number;
  openErrorsCount: number;
  softDeletedDocsRecoverableCount: number;
}

export interface ListAuditLogsFilters {
  targetCollection?: string | 'all';
  actionType?: string | 'all';
  performedBy?: string;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  limit?: number;
}

export interface ListErrorLogsFilters {
  status?: ErrorLogStatus | 'all';
  severity?: 'warning' | 'error' | 'critical' | 'all';
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  limit?: number;
}

export interface ListCommLogsFilters {
  channel?: string | 'all';
  deliveryStatus?: string | 'all';
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  limit?: number;
}

export interface TrashRecordSummary {
  id: string;
  collectionName: RootCollectionName;
  displayName: string;
  subtitle: string;
  deletedAt: FirestoreTimestamp | null;
  deletedBy: string | null;
  updatedAt: FirestoreTimestamp | null;
  hasFullAuditFields: boolean;
}

export interface TrashCollectionMeta {
  collectionName: RootCollectionName;
  labelKey: string;
  hasFullDeletedAt: boolean;
}

/**
 * Çöp Kutusu / Geri Yükleme Merkezi için kök Soft Deletable koleksiyon listesi.
 * `community_posts__comments` alt koleksiyon olduğu için hariç tutulur.
 */
export const TRASH_RESTORABLE_COLLECTIONS: ReadonlyArray<TrashCollectionMeta> = [
  {
    collectionName: 'users',
    labelKey: 'adminLogs.colUsers',
    hasFullDeletedAt: true,
  },
  {
    collectionName: 'organizations',
    labelKey: 'adminLogs.colOrganizations',
    hasFullDeletedAt: true,
  },
  {
    collectionName: 'memberships',
    labelKey: 'adminLogs.colMemberships',
    hasFullDeletedAt: true,
  },
  {
    collectionName: 'provider_profiles',
    labelKey: 'adminLogs.colProviderProfiles',
    hasFullDeletedAt: false,
  },
  {
    collectionName: 'student_provider_links',
    labelKey: 'adminLogs.colStudentProviderLinks',
    hasFullDeletedAt: true,
  },
  {
    collectionName: 'family_links',
    labelKey: 'adminLogs.colFamilyLinks',
    hasFullDeletedAt: true,
  },
  {
    collectionName: 'resources_catalog',
    labelKey: 'adminLogs.colResourcesCatalog',
    hasFullDeletedAt: false,
  },
  {
    collectionName: 'assessment_templates',
    labelKey: 'adminLogs.colAssessmentTemplates',
    hasFullDeletedAt: false,
  },
  {
    collectionName: 'courses',
    labelKey: 'adminLogs.colCourses',
    hasFullDeletedAt: false,
  },
  {
    collectionName: 'organization_classes',
    labelKey: 'adminLogs.colOrganizationClasses',
    hasFullDeletedAt: false,
  },
  {
    collectionName: 'store_products',
    labelKey: 'adminLogs.colStoreProducts',
    hasFullDeletedAt: false,
  },
  {
    collectionName: 'crm_leads',
    labelKey: 'adminLogs.colCrmLeads',
    hasFullDeletedAt: true,
  },
  {
    collectionName: 'hr_applications',
    labelKey: 'adminLogs.colHrApplications',
    hasFullDeletedAt: false,
  },
];

const CORE_TRASH_COUNT_COLLECTIONS: ReadonlyArray<RootCollectionName> = [
  'users',
  'organizations',
  'memberships',
  'provider_profiles',
  'student_provider_links',
  'family_links',
  'resources_catalog',
  'assessment_templates',
];

const ROOT_SOFT_DELETABLE_SET = new Set<string>(
  SOFT_DELETABLE_COLLECTIONS.filter((c) => c !== 'community_posts__comments')
);

function isMissingIndexError(err: unknown): boolean {
  if (err instanceof AppError) {
    return (
      err.code === 'FAILED_PRECONDITION' ||
      err.message.toLowerCase().includes('index')
    );
  }
  if (err instanceof Error) {
    return err.message.toLowerCase().includes('index');
  }
  return false;
}

function extractTrashDisplay(
  collectionName: RootCollectionName,
  raw: Record<string, unknown>,
  docId: string
): { displayName: string; subtitle: string } {
  const fullName =
    typeof raw.firstName === 'string'
      ? `${raw.firstName} ${typeof raw.lastName === 'string' ? raw.lastName : ''}`.trim()
      : '';
  const titleOrName =
    (typeof raw.title === 'string' && raw.title.trim()) ||
    (typeof raw.name === 'string' && raw.name.trim()) ||
    (typeof raw.displayName === 'string' && raw.displayName.trim()) ||
    fullName ||
    docId;

  const secondary =
    (typeof raw.email === 'string' && raw.email) ||
    (typeof raw.code === 'string' && raw.code) ||
    (typeof raw.slug === 'string' && raw.slug) ||
    (typeof raw.roleId === 'string' && raw.roleId) ||
    (typeof raw.providerRole === 'string' && raw.providerRole) ||
    (typeof raw.orgId === 'string' && `org: ${raw.orgId}`) ||
    collectionName;

  return {
    displayName: titleOrName,
    subtitle: secondary,
  };
}

class AuditErrorTrashService {
  async getMetrics(): Promise<LogsAndTrashMetrics> {
    const safeCount = async (q: ReturnType<typeof query>): Promise<number> => {
      try {
        const snap = await getCountFromServer(q);
        return snap.data().count;
      } catch {
        return 0;
      }
    };

    const cutoff24h = Timestamp.fromMillis(Date.now() - 24 * 3_600_000);

    const [criticalErrorsLast24h, openErrorsCount, ...trashCounts] =
      await Promise.all([
        safeCount(
          query(
            collection(db, 'error_logs'),
            where('severity', '==', 'critical'),
            where('createdAt', '>=', cutoff24h)
          )
        ),
        safeCount(
          query(collection(db, 'error_logs'), where('status', '==', 'open'))
        ),
        ...CORE_TRASH_COUNT_COLLECTIONS.map((col) =>
          safeCount(query(collection(db, col), where('isDeleted', '==', true)))
        ),
      ]);

    const softDeletedDocsRecoverableCount = trashCounts.reduce(
      (sum, c) => sum + c,
      0
    );

    return {
      criticalErrorsLast24h,
      openErrorsCount,
      softDeletedDocsRecoverableCount,
    };
  }

  // =========================================================================
  // 1. DENETİM İZLERİ (audit_logs — immutable)
  // =========================================================================

  async listAuditLogs(
    filters: ListAuditLogsFilters = {}
  ): Promise<
    PaginatedResult<AuditLogDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const safeLimit = filters.limit ?? 25;
    const whereClauses: WhereClause[] = [];

    if (filters.targetCollection && filters.targetCollection !== 'all') {
      whereClauses.push({
        field: 'targetCollection',
        op: '==',
        value: filters.targetCollection,
      });
    }
    if (filters.actionType && filters.actionType !== 'all') {
      whereClauses.push({
        field: 'actionType',
        op: '==',
        value: filters.actionType,
      });
    }
    if (filters.performedBy && filters.performedBy.trim()) {
      whereClauses.push({
        field: 'performedBy',
        op: '==',
        value: filters.performedBy.trim(),
      });
    }

    try {
      return await firestoreService.getPaginated('audit_logs', {
        where: whereClauses,
        orderBy: [{ field: 'createdAt', direction: 'desc' }],
        limit: safeLimit,
        cursor: filters.cursor ?? null,
      });
    } catch (error) {
      if (isMissingIndexError(error)) {
        const fallback = await firestoreService.getPaginated('audit_logs', {
          orderBy: [{ field: 'createdAt', direction: 'desc' }],
          limit: Math.min(safeLimit * 3, 100),
          cursor: filters.cursor ?? null,
        });
        const filtered = fallback.items.filter((item) => {
          if (
            filters.targetCollection &&
            filters.targetCollection !== 'all' &&
            item.targetCollection !== filters.targetCollection
          ) {
            return false;
          }
          if (
            filters.actionType &&
            filters.actionType !== 'all' &&
            item.actionType !== filters.actionType
          ) {
            return false;
          }
          if (
            filters.performedBy &&
            filters.performedBy.trim() &&
            item.performedBy !== filters.performedBy.trim()
          ) {
            return false;
          }
          return true;
        });
        return {
          items: filtered.slice(0, safeLimit),
          nextCursor: fallback.nextCursor,
          lastCursor: fallback.lastCursor,
          hasMore: fallback.hasMore,
        };
      }
      throw error;
    }
  }

  // =========================================================================
  // 2. HATA YÖNETİMİ (error_logs — yalnızca status güncellenebilir)
  // =========================================================================

  async listErrorLogs(
    filters: ListErrorLogsFilters = {}
  ): Promise<
    PaginatedResult<ErrorLogDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const safeLimit = filters.limit ?? 25;
    const whereClauses: WhereClause[] = [];

    if (filters.status && filters.status !== 'all') {
      whereClauses.push({
        field: 'status',
        op: '==',
        value: filters.status,
      });
    }
    if (filters.severity && filters.severity !== 'all') {
      whereClauses.push({
        field: 'severity',
        op: '==',
        value: filters.severity,
      });
    }

    try {
      return await firestoreService.getPaginated('error_logs', {
        where: whereClauses,
        orderBy: [{ field: 'createdAt', direction: 'desc' }],
        limit: safeLimit,
        cursor: filters.cursor ?? null,
      });
    } catch (error) {
      if (isMissingIndexError(error)) {
        const fallback = await firestoreService.getPaginated('error_logs', {
          orderBy: [{ field: 'createdAt', direction: 'desc' }],
          limit: Math.min(safeLimit * 3, 100),
          cursor: filters.cursor ?? null,
        });
        const filtered = fallback.items.filter((item) => {
          if (
            filters.status &&
            filters.status !== 'all' &&
            item.status !== filters.status
          ) {
            return false;
          }
          if (
            filters.severity &&
            filters.severity !== 'all' &&
            item.severity !== filters.severity
          ) {
            return false;
          }
          return true;
        });
        return {
          items: filtered.slice(0, safeLimit),
          nextCursor: fallback.nextCursor,
          lastCursor: fallback.lastCursor,
          hasMore: fallback.hasMore,
        };
      }
      throw error;
    }
  }

  async updateErrorLogStatus(
    errorId: string,
    status: ErrorLogStatus
  ): Promise<void> {
    await firestoreService.update(
      'error_logs',
      errorId,
      { status },
      { audit: false }
    );
  }

  // =========================================================================
  // 3. İLETİŞİM LOGLARI (communication_logs)
  // =========================================================================

  async listCommunicationLogs(
    filters: ListCommLogsFilters = {}
  ): Promise<
    PaginatedResult<CommunicationLogDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const safeLimit = filters.limit ?? 25;
    const whereClauses: WhereClause[] = [];

    if (filters.channel && filters.channel !== 'all') {
      whereClauses.push({
        field: 'channel',
        op: '==',
        value: filters.channel,
      });
    }
    if (filters.deliveryStatus && filters.deliveryStatus !== 'all') {
      whereClauses.push({
        field: 'deliveryStatus',
        op: '==',
        value: filters.deliveryStatus,
      });
    }

    try {
      return await firestoreService.getPaginated('communication_logs', {
        where: whereClauses,
        orderBy: [{ field: 'createdAt', direction: 'desc' }],
        limit: safeLimit,
        cursor: filters.cursor ?? null,
      });
    } catch (error) {
      if (isMissingIndexError(error)) {
        const fallback = await firestoreService.getPaginated(
          'communication_logs',
          {
            orderBy: [{ field: 'createdAt', direction: 'desc' }],
            limit: Math.min(safeLimit * 3, 100),
            cursor: filters.cursor ?? null,
          }
        );
        const filtered = fallback.items.filter((item) => {
          if (
            filters.channel &&
            filters.channel !== 'all' &&
            item.channel !== filters.channel
          ) {
            return false;
          }
          if (
            filters.deliveryStatus &&
            filters.deliveryStatus !== 'all' &&
            item.deliveryStatus !== filters.deliveryStatus
          ) {
            return false;
          }
          return true;
        });
        return {
          items: filtered.slice(0, safeLimit),
          nextCursor: fallback.nextCursor,
          lastCursor: fallback.lastCursor,
          hasMore: fallback.hasMore,
        };
      }
      throw error;
    }
  }

  // =========================================================================
  // 4. SOFT DELETE ÇÖP KUTUSU & GERİ YÜKLEME MERKEZİ
  // =========================================================================

  async listSoftDeletedDocs(
    collectionName: RootCollectionName,
    options: {
      cursor?: QueryDocumentSnapshot<DocumentData> | null;
      limit?: number;
    } = {}
  ): Promise<
    PaginatedResult<TrashRecordSummary, QueryDocumentSnapshot<DocumentData>>
  > {
    if (!ROOT_SOFT_DELETABLE_SET.has(collectionName)) {
      throw new AppError(
        'SOFT_DELETE_NOT_SUPPORTED',
        `"${collectionName}" koleksiyonu Soft Delete desteklemiyor.`
      );
    }

    const safeLimit = options.limit ?? 25;
    const hasFullFields = isFullSoftDeletableCollection(collectionName);
    const preferredOrderField = hasFullFields ? 'deletedAt' : 'updatedAt';

    let page: PaginatedResult<unknown, QueryDocumentSnapshot<DocumentData>>;
    try {
      page = await firestoreService.getPaginated(collectionName, {
        includeDeleted: true,
        where: [{ field: 'isDeleted', op: '==', value: true }],
        orderBy: [{ field: preferredOrderField, direction: 'desc' }],
        limit: safeLimit,
        cursor: options.cursor ?? null,
      });
    } catch (error) {
      if (isMissingIndexError(error)) {
        page = await firestoreService.getPaginated(collectionName, {
          includeDeleted: true,
          where: [{ field: 'isDeleted', op: '==', value: true }],
          limit: safeLimit,
          cursor: options.cursor ?? null,
        });
      } else {
        throw error;
      }
    }

    const items: TrashRecordSummary[] = page.items.map((item) => {
      const raw = item as Record<string, unknown>;
      const docId =
        typeof raw.uid === 'string'
          ? raw.uid
          : typeof raw.id === 'string'
            ? raw.id
            : '';
      const { displayName, subtitle } = extractTrashDisplay(
        collectionName,
        raw,
        docId
      );

      return {
        id: docId,
        collectionName,
        displayName,
        subtitle,
        deletedAt: (raw.deletedAt as FirestoreTimestamp | null) ?? null,
        deletedBy: typeof raw.deletedBy === 'string' ? raw.deletedBy : null,
        updatedAt: (raw.updatedAt as FirestoreTimestamp | null) ?? null,
        hasFullAuditFields: hasFullFields,
      };
    });

    return {
      items,
      nextCursor: page.nextCursor,
      lastCursor: page.lastCursor,
      hasMore: page.hasMore,
    };
  }

  async restoreSoftDeletedDoc(
    collectionName: RootCollectionName,
    docId: string
  ): Promise<void> {
    if (!ROOT_SOFT_DELETABLE_SET.has(collectionName)) {
      throw new AppError(
        'SOFT_DELETE_NOT_SUPPORTED',
        `"${collectionName}" koleksiyonu geri yükleme desteklemiyor.`
      );
    }
    await firestoreService.restore(collectionName, docId);
  }
}

export const auditErrorTrashService = new AuditErrorTrashService();
