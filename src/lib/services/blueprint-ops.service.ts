// FILE: src/lib/services/blueprint-ops.service.ts
import {
  doc,
  type DocumentData,
  type QueryDocumentSnapshot,
  serverTimestamp,
} from 'firebase/firestore';
import {
  BLUEPRINT_PAGES,
  type BlueprintPageEntry,
  type PanelKey,
} from '@/lib/config/blueprint';
import { db } from '@/lib/infra/firebase';
import type { AiSyncQueueDoc } from '@/lib/types/domains/ai-crm-media';
import type {
  AdminDevNoteDoc,
  SystemSiteBlueprintDoc,
} from '@/lib/types/domains/system';
import type { PaginatedResult } from '@/lib/types/primitives';
import { auditService } from './audit.service';
import {
  type CreateDevNoteInput,
  type DevNotePriority,
  type DevNoteStatus,
  devNotesService,
} from './dev-notes.service';
import { AppError } from './error.service';
import {
  firestoreService,
  getActiveActorContext,
  type WhereClause,
} from './firestore.service';

export interface BlueprintSyncSummary {
  totalCodeRoutes: number;
  upsertedCount: number;
  unchangedCount: number;
}

export interface ListAllDevNotesFilters {
  status?: DevNoteStatus | 'all';
  priority?: DevNotePriority | 'all';
  panelPrefix?: string | 'all';
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  limit?: number;
}

export type AiSyncQueueStatus =
  | 'pending'
  | 'processing'
  | 'completed'
  | 'failed';

export interface ListAiSyncQueueFilters {
  status?: AiSyncQueueStatus | 'all';
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  limit?: number;
}

export interface AiSyncQueueListResponse {
  page: PaginatedResult<AiSyncQueueDoc, QueryDocumentSnapshot<DocumentData>>;
  pendingCount: number;
  failedCount: number;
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

function buildDataBindingsRecord(
  page: BlueprintPageEntry
): Record<string, unknown> {
  return {
    title: page.title,
    category: page.category,
    section: page.section,
    isParametric: page.isParametric,
    parentRoutePath: page.parentRoutePath ?? null,
    directFields: [...page.directFields],
    computedValues: [...page.computedValues],
    conditionalRules: [...page.conditionalRules],
    requiredModule: page.requiredModule ?? null,
    lockableFeatureKey: page.lockableFeatureKey ?? null,
  };
}

function isBlueprintDocInSync(
  existing: SystemSiteBlueprintDoc | undefined,
  page: BlueprintPageEntry
): boolean {
  if (!existing) {
    return false;
  }
  if (
    existing.panelKey !== page.panelKey ||
    existing.pageKey !== page.pageKey ||
    existing.routePath !== page.routePath ||
    existing.ragSummary !== page.ragSummary
  ) {
    return false;
  }
  if (
    existing.connectedCollections.join(',') !==
    page.connectedCollections.join(',')
  ) {
    return false;
  }
  if (
    existing.requiredPermissions.join(',') !==
    page.requiredPermissions.join(',')
  ) {
    return false;
  }
  return true;
}

class BlueprintOpsService {
  /**
   * Firestore'daki `system_site_blueprint` dokümanlarını listeler.
   */
  async listBlueprintDocs(
    panelKey?: PanelKey | 'all',
    cursor?: QueryDocumentSnapshot<DocumentData> | null,
    limit = 50
  ): Promise<
    PaginatedResult<
      SystemSiteBlueprintDoc,
      QueryDocumentSnapshot<DocumentData>
    >
  > {
    const whereClauses: WhereClause[] = [];
    if (panelKey && panelKey !== 'all') {
      whereClauses.push({
        field: 'panelKey',
        op: '==',
        value: panelKey,
      });
    }

    return firestoreService.getPaginated('system_site_blueprint', {
      where: whereClauses,
      limit,
      cursor: cursor ?? null,
    });
  }

  /**
   * Kodda kilitli `BLUEPRINT_PAGES` (126 sayfa) ile Firestore `system_site_blueprint`
   * koleksiyonunu karşılaştırır; eksik veya güncel olmayan kayıtları idempotent
   * `WriteBatch` ile yazar ve `audit_logs` kaydı düşer.
   */
  async syncCodeBlueprintToFirestore(): Promise<BlueprintSyncSummary> {
    const actor = getActiveActorContext();
    const existingMap = new Map<string, SystemSiteBlueprintDoc>();

    let cursor: QueryDocumentSnapshot<DocumentData> | null = null;
    let keepFetching = true;

    while (keepFetching) {
      const pageResult: PaginatedResult<
        SystemSiteBlueprintDoc,
        QueryDocumentSnapshot<DocumentData>
      > = await firestoreService.getPaginated(
        'system_site_blueprint',
        {
          limit: 100,
          cursor,
        }
      );
      for (const docItem of pageResult.items) {
        existingMap.set(docItem.id, docItem);
      }
      if (pageResult.hasMore && pageResult.lastCursor) {
        cursor = pageResult.lastCursor;
      } else {
        keepFetching = false;
      }
    }

    const pagesToUpsert: BlueprintPageEntry[] = [];
    let unchangedCount = 0;

    for (const page of BLUEPRINT_PAGES) {
      const existing = existingMap.get(page.id);
      if (isBlueprintDocInSync(existing, page)) {
        unchangedCount += 1;
      } else {
        pagesToUpsert.push(page);
      }
    }

    if (pagesToUpsert.length > 0) {
      const { batch, commit } = firestoreService.createWriteBatch();
      for (const page of pagesToUpsert) {
        const ref = doc(db, 'system_site_blueprint', page.id);
        batch.set(
          ref,
          {
            id: page.id,
            panelKey: page.panelKey,
            pageKey: page.pageKey,
            routePath: page.routePath,
            connectedCollections: [...page.connectedCollections],
            dataBindings: buildDataBindingsRecord(page),
            requiredPermissions: [...page.requiredPermissions],
            ragSummary: page.ragSummary,
            updatedAt: serverTimestamp(),
            updatedBy: actor?.uid ?? null,
          },
          { merge: true }
        );
      }
      await commit('blueprintOpsService.syncCodeBlueprintToFirestore');
    }

    await auditService.record({
      orgId: null,
      performedBy: actor?.uid ?? null,
      actionType: 'update',
      targetCollection: 'system_site_blueprint',
      targetDocId: 'global_blueprint_sync_126',
      changesDiff: {
        upsertedCount: {
          from: 0,
          to: pagesToUpsert.length,
          before: 0,
          after: pagesToUpsert.length,
        },
        totalCodeRoutes: {
          from: existingMap.size,
          to: BLUEPRINT_PAGES.length,
          before: existingMap.size,
          after: BLUEPRINT_PAGES.length,
        },
      },
    });

    return {
      totalCodeRoutes: BLUEPRINT_PAGES.length,
      upsertedCount: pagesToUpsert.length,
      unchangedCount,
    };
  }

  /**
   * Tüm rotalardaki geliştirici notlarını (`admin_dev_notes`) durum, öncelik ve panel
   * filtreleriyle sayfalı listeler.
   */
  async listAllDevNotes(
    filters: ListAllDevNotesFilters = {}
  ): Promise<
    PaginatedResult<AdminDevNoteDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    const safeLimit = filters.limit ?? 30;
    const whereClauses: WhereClause[] = [];

    if (filters.status && filters.status !== 'all') {
      whereClauses.push({
        field: 'status',
        op: '==',
        value: filters.status,
      });
    }
    if (filters.priority && filters.priority !== 'all') {
      whereClauses.push({
        field: 'priority',
        op: '==',
        value: filters.priority,
      });
    }

    let rawResult: PaginatedResult<
      AdminDevNoteDoc,
      QueryDocumentSnapshot<DocumentData>
    >;

    try {
      rawResult = await firestoreService.getPaginated('admin_dev_notes', {
        where: whereClauses,
        orderBy: [{ field: 'createdAt', direction: 'desc' }],
        limit: safeLimit,
        cursor: filters.cursor ?? null,
      });
    } catch (error) {
      if (isMissingIndexError(error)) {
        rawResult = await firestoreService.getPaginated('admin_dev_notes', {
          orderBy: [{ field: 'createdAt', direction: 'desc' }],
          limit: Math.min(safeLimit * 3, 90),
          cursor: filters.cursor ?? null,
        });
      } else {
        throw error;
      }
    }

    const filteredItems = rawResult.items.filter((note) => {
      if (
        filters.status &&
        filters.status !== 'all' &&
        note.status !== filters.status
      ) {
        return false;
      }
      if (
        filters.priority &&
        filters.priority !== 'all' &&
        note.priority !== filters.priority
      ) {
        return false;
      }
      if (
        filters.panelPrefix &&
        filters.panelPrefix !== 'all' &&
        (!note.routePath || !note.routePath.startsWith(filters.panelPrefix))
      ) {
        return false;
      }
      return true;
    });

    return {
      items: filteredItems.slice(0, safeLimit),
      nextCursor: rawResult.nextCursor,
      lastCursor: rawResult.lastCursor,
      hasMore: rawResult.hasMore,
    };
  }

  /**
   * `devNotesService` ile uyumlu yeni geliştirici notu oluşturma.
   */
  async createDevNote(input: CreateDevNoteInput): Promise<AdminDevNoteDoc> {
    return devNotesService.createNote(input);
  }

  /**
   * `devNotesService` ile uyumlu geliştirici notu durumu güncelleme (`open` | `in_progress` | `done`).
   */
  async updateDevNoteStatus(
    id: string,
    status: DevNoteStatus
  ): Promise<AdminDevNoteDoc | null> {
    return devNotesService.updateNoteStatus(id, status);
  }

  /**
   * `ai_sync_queue` koleksiyonunu (`pending | processing | completed | failed`)
   * `createdAt DESC` ile salt okunur listeler; bekleyen ve hatalı iş sayısını özetler.
   */
  async listAiSyncQueue(
    filters: ListAiSyncQueueFilters = {}
  ): Promise<AiSyncQueueListResponse> {
    const safeLimit = filters.limit ?? 25;
    const whereClauses: WhereClause[] = [];

    if (filters.status && filters.status !== 'all') {
      whereClauses.push({
        field: 'status',
        op: '==',
        value: filters.status,
      });
    }

    let pageResult: PaginatedResult<
      AiSyncQueueDoc,
      QueryDocumentSnapshot<DocumentData>
    >;

    try {
      pageResult = await firestoreService.getPaginated('ai_sync_queue', {
        where: whereClauses,
        orderBy: [{ field: 'createdAt', direction: 'desc' }],
        limit: safeLimit,
        cursor: filters.cursor ?? null,
      });
    } catch (error) {
      if (isMissingIndexError(error)) {
        const fallback = await firestoreService.getPaginated('ai_sync_queue', {
          orderBy: [{ field: 'createdAt', direction: 'desc' }],
          limit: Math.min(safeLimit * 3, 75),
          cursor: filters.cursor ?? null,
        });
        const filtered =
          filters.status && filters.status !== 'all'
            ? fallback.items.filter((item) => item.status === filters.status)
            : fallback.items;
        pageResult = {
          items: filtered.slice(0, safeLimit),
          nextCursor: fallback.nextCursor,
          lastCursor: fallback.lastCursor,
          hasMore: fallback.hasMore,
        };
      } else {
        throw error;
      }
    }

    const pendingCount = pageResult.items.filter(
      (item) => item.status === 'pending' || item.status === 'processing'
    ).length;
    const failedCount = pageResult.items.filter(
      (item) => item.status === 'failed'
    ).length;

    return {
      page: pageResult,
      pendingCount,
      failedCount,
    };
  }
}

export const blueprintOpsService = new BlueprintOpsService();
