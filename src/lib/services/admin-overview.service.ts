// FILE: src/lib/services/admin-overview.service.ts
import type {
  DocumentData,
  QueryDocumentSnapshot,
} from 'firebase/firestore';
import type { AnnouncementDoc } from '@/lib/types/domains/engagement';
import type {
  AnalyticsRollupDoc,
  ErrorLogDoc,
  RiskAlertDoc,
} from '@/lib/types/domains/system';
import type { PaginatedResult } from '@/lib/types/primitives';
import { AppError } from './error.service';
import {
  firestoreService,
  getActiveActorContext,
  type WhereClause,
} from './firestore.service';

export const ANNOUNCEMENT_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export type AnnouncementPriority = (typeof ANNOUNCEMENT_PRIORITIES)[number];

export const ANNOUNCEMENT_STATUSES = ['published', 'draft', 'archived'] as const;
export type AnnouncementStatus = (typeof ANNOUNCEMENT_STATUSES)[number];

export interface CreateAnnouncementInput {
  title: string;
  summary?: string | null;
  content: string;
  category?: string | null;
  priority: AnnouncementPriority;
  targetAudience: string[];
  isPinned: boolean;
  actionUrl?: string | null;
  status: 'published' | 'draft';
  bannerUrl?: string | null;
  orgId?: string | null;
  authorId?: string;
}

export interface ListAnnouncementsOptions {
  status?: AnnouncementStatus | 'all';
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  limit?: number;
}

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

function toTimestampMillis(value: unknown): number {
  if (
    value &&
    typeof value === 'object' &&
    'toMillis' in value &&
    typeof (value as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (value as { toMillis: () => number }).toMillis();
  }
  return 0;
}

class AdminOverviewService {
  /**
   * `analytics_rollups` koleksiyonundan `scopeType == 'global'` olan en güncel
   * özet kaydını tekil okuma / limitli sorgu ile çeker (kayıt yoksa `null` döner).
   */
  async getGlobalLatestRollup(): Promise<AnalyticsRollupDoc | null> {
    try {
      const result = await firestoreService.getPaginated('analytics_rollups', {
        where: [{ field: 'scopeType', op: '==', value: 'global' }],
        orderBy: [{ field: 'lastCalculatedAt', direction: 'desc' }],
        limit: 1,
      });
      return result.items[0] ?? null;
    } catch (error) {
      if (isMissingIndexError(error)) {
        const fallback = await firestoreService.getPaginated('analytics_rollups', {
          where: [{ field: 'scopeType', op: '==', value: 'global' }],
          limit: 20,
        });
        const sorted = [...fallback.items].sort(
          (a, b) =>
            toTimestampMillis(b.lastCalculatedAt) -
            toTimestampMillis(a.lastCalculatedAt)
        );
        return sorted[0] ?? null;
      }
      throw error;
    }
  }

  /**
   * `error_logs` içinden `status == 'open'` olan son kritik/hata kayıtlarını
   * `createdAt DESC` sırasıyla sayfalı getirir.
   */
  async listRecentCriticalErrors(limit = 10): Promise<ErrorLogDoc[]> {
    try {
      const result = await firestoreService.getPaginated('error_logs', {
        where: [{ field: 'status', op: '==', value: 'open' }],
        orderBy: [{ field: 'createdAt', direction: 'desc' }],
        limit,
      });
      return result.items;
    } catch (error) {
      if (isMissingIndexError(error)) {
        const fallback = await firestoreService.getPaginated('error_logs', {
          orderBy: [{ field: 'createdAt', direction: 'desc' }],
          limit: Math.min(limit * 3, 50),
        });
        return fallback.items
          .filter((item) => item.status === 'open')
          .slice(0, limit);
      }
      throw error;
    }
  }

  /**
   * Hata kaydının durumunu (`resolved` | `ignored`) günceller.
   */
  async markErrorStatus(
    id: string,
    status: 'resolved' | 'ignored'
  ): Promise<void> {
    await firestoreService.update(
      'error_logs',
      id,
      { status },
      { audit: true }
    );
  }

  /**
   * `risk_alerts` içinden `status == 'open'` (ve `isDeleted == false`) olan
   * son risk uyarılarını `detectedAt DESC` sırasıyla getirir.
   */
  async listOpenSystemRisks(limit = 10): Promise<RiskAlertDoc[]> {
    try {
      const result = await firestoreService.getPaginated('risk_alerts', {
        where: [{ field: 'status', op: '==', value: 'open' }],
        orderBy: [{ field: 'detectedAt', direction: 'desc' }],
        limit,
      });
      return result.items;
    } catch (error) {
      if (isMissingIndexError(error)) {
        const fallback = await firestoreService.getPaginated('risk_alerts', {
          includeDeleted: false,
          limit: Math.min(limit * 3, 50),
        });
        return fallback.items
          .filter((item) => item.status === 'open' && !item.isDeleted)
          .sort(
            (a, b) =>
              toTimestampMillis(b.detectedAt) - toTimestampMillis(a.detectedAt)
          )
          .slice(0, limit);
      }
      throw error;
    }
  }

  /**
   * `announcements` koleksiyonunu imleç tabanlı sayfalı listeler.
   */
  async listAnnouncements(
    options: ListAnnouncementsOptions = {}
  ): Promise<
    PaginatedResult<AnnouncementDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const safeLimit = options.limit ?? 20;
    const whereClauses: WhereClause[] = [];
    if (options.status && options.status !== 'all') {
      whereClauses.push({
        field: 'status',
        op: '==',
        value: options.status,
      });
    }

    try {
      return await firestoreService.getPaginated('announcements', {
        where: whereClauses,
        orderBy: [{ field: 'createdAt', direction: 'desc' }],
        limit: safeLimit,
        cursor: options.cursor ?? null,
      });
    } catch (error) {
      if (isMissingIndexError(error)) {
        const fallback = await firestoreService.getPaginated('announcements', {
          orderBy: [{ field: 'createdAt', direction: 'desc' }],
          limit: Math.min(safeLimit * 3, 60),
          cursor: options.cursor ?? null,
        });
        const filtered =
          options.status && options.status !== 'all'
            ? fallback.items.filter((item) => item.status === options.status)
            : fallback.items;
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

  /**
   * Yeni duyuru oluşturur (`orgId: null`, `authorId: actor.uid`, `viewsCount: 0`)
   * ve `audit_logs` kaydını tetikler (`audit: true`).
   */
  async createAnnouncement(
    input: CreateAnnouncementInput
  ): Promise<AnnouncementDoc> {
    const actor = getActiveActorContext();
    const authorId = input.authorId ?? actor?.uid ?? 'system_admin';
    const cleanTitle = input.title.trim();
    const cleanContent = input.content.trim();
    const cleanSummary = input.summary?.trim() || null;
    const cleanCategory = input.category?.trim() || null;
    const cleanActionUrl = input.actionUrl?.trim() || null;

    if (!cleanTitle || !cleanContent) {
      throw new AppError(
        'VALIDATION_FAILED',
        'Duyuru başlığı ve içeriği zorunludur.'
      );
    }

    const docId = await firestoreService.create(
      'announcements',
      {
        orgId: input.orgId ?? null,
        authorId,
        title: cleanTitle,
        summary: cleanSummary,
        content: cleanContent,
        category: cleanCategory,
        priority: input.priority,
        targetAudience:
          input.targetAudience.length > 0 ? input.targetAudience : ['student'],
        isPinned: Boolean(input.isPinned),
        bannerUrl: input.bannerUrl ?? null,
        actionUrl: cleanActionUrl,
        status: input.status,
        viewsCount: 0,
      },
      { audit: true }
    );

    const created = await firestoreService.getById('announcements', docId);
    if (!created) {
      throw new AppError(
        'ANNOUNCEMENT_CREATE_FAILED',
        'Oluşturulan duyuru kaydı doğrulanamadı.'
      );
    }
    return created;
  }

  /**
   * `announcements` tablosunda şema gereği `isDeleted` bulunmadığı için
   * arşivleme işlemi `status: 'archived'` güncellemesiyle ve `audit: true` ile yapılır.
   */
  async archiveAnnouncement(id: string): Promise<void> {
    await firestoreService.update(
      'announcements',
      id,
      { status: 'archived' },
      { audit: true }
    );
  }
}

export const adminOverviewService = new AdminOverviewService();
