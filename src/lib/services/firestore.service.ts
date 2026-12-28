// FILE: src/lib/services/firestore.service.ts
import {
  collection,
  doc,
  type DocumentData,
  getDoc,
  getDocs,
  limit as firestoreLimit,
  onSnapshot,
  orderBy as firestoreOrderBy,
  type OrderByDirection,
  query,
  type QueryConstraint,
  type QueryDocumentSnapshot,
  runTransaction,
  serverTimestamp,
  setDoc,
  startAfter,
  type Transaction,
  type Unsubscribe,
  updateDoc,
  where,
  type WhereFilterOp,
  writeBatch,
  type WriteBatch,
} from 'firebase/firestore';
import { auth, db } from '@/lib/infra/firebase';
import type { RoleId } from '@/lib/types/constants';
import type {
  CreateDocInput,
  PaginatedResult,
  UpdateDocInput,
} from '@/lib/types/primitives';
import type {
  AnyCollectionName,
  RootCollectionMap,
  RootCollectionName,
  SubcollectionMap,
  SubcollectionName,
} from '@/lib/types/schema';
import {
  stripUndefinedDeep,
  type StripUndefinedOptions,
} from '@/lib/utils/firestore-safe';
import {
  assertNoBase64Media,
  computeChangesDiff,
  computeExpiresAt,
} from '@/lib/utils/service-guards';
import { auditService } from './audit.service';
import {
  AUDITABLE_TIMESTAMP_COLLECTIONS,
  getCollectionTtlDays,
  isClientReadonlyCollection,
  isDefaultAuditedCollection,
  isFullSoftDeletableCollection,
  isSoftDeletableCollection,
  isTenantScopedCollection,
  SUBCOLLECTION_METADATA,
} from './collection-meta';
import { AppError, errorService } from './error.service';

export interface ServiceActorContext {
  uid: string;
  orgId?: string | null;
  roleId?: RoleId | string | null;
  isDemo?: boolean;
  routePath?: string | null;
}

export type ActorContextProvider = () => ServiceActorContext | null;

let actorContextProvider: ActorContextProvider = () => {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    return null;
  }
  return {
    uid: currentUser.uid,
    orgId: null,
    roleId: null,
    isDemo: false,
    routePath:
      typeof window !== 'undefined' ? window.location.pathname : null,
  };
};

export function setActorContextProvider(provider: ActorContextProvider): void {
  actorContextProvider = provider;
}

export function getActiveActorContext(): ServiceActorContext | null {
  return actorContextProvider();
}

export const DEFAULT_PAGE_LIMIT = 25;
export const MAX_PAGE_LIMIT = 100;

export interface WhereClause {
  field: string;
  op: WhereFilterOp;
  value: unknown;
}

export interface OrderByClause {
  field: string;
  direction?: OrderByDirection;
}

export interface GetDocOptions {
  includeDeleted?: boolean;
  silentOnPermissionDenied?: boolean;
}

export interface PaginatedQueryOptions {
  limit?: number;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  orgId?: string | null;
  enforceActiveOrg?: boolean;
  includeDeleted?: boolean;
  silentOnPermissionDenied?: boolean;
  where?: WhereClause[];
  orderBy?: OrderByClause[];
}

export interface MutationOptions {
  audit?: boolean;
  orgId?: string | null;
}

const AUDITABLE_TIMESTAMPS_SET = new Set<string>(AUDITABLE_TIMESTAMP_COLLECTIONS);

const CREATED_AT_ONLY_COLLECTIONS = new Set<string>([
  'study_sessions',
  'periodic_reports',
  'conversations__messages',
  'academic_calendar',
  'community_posts__comments',
  'organization_feedbacks',
  'wallet_transactions',
  'payout_accruals',
  'coupons',
  'referrals',
  'ai_chats__messages',
  'ai_sync_queue',
  'media_assets',
  'notifications',
  'communication_logs',
  'audit_logs',
  'error_logs',
]);

const UPDATED_AT_ONLY_COLLECTIONS = new Set<string>([
  'rbac_roles',
  'memberships',
  'user_devices',
  'curriculum_levels',
  'curriculum_subjects',
  'curriculum_topics',
  'curriculum_task_types',
  'daily_programs',
  'monthly_goals',
  'courses__lessons',
  'course_enrollments',
  'exam_results',
  'exam_analyses',
  'resources_catalog',
  'student_books',
  'library_seats',
  'library_borrows',
  'provider_schedules',
  'organization_classes',
  'wallets',
  'abandoned_carts',
  'i18n_translations',
  'risk_alerts',
  'system_settings',
  'system_site_blueprint',
]);

function resolveSafePageLimit(requestedLimit?: number): number {
  const limitValue = requestedLimit ?? DEFAULT_PAGE_LIMIT;
  if (
    !Number.isInteger(limitValue) ||
    limitValue < 1 ||
    limitValue > MAX_PAGE_LIMIT
  ) {
    throw new AppError(
      'PAGINATION_LIMIT_INVALID',
      `Sayfa limiti 1 ile ${MAX_PAGE_LIMIT} arasında bir tam sayı olmalıdır (verilen: ${String(requestedLimit)}).`
    );
  }
  return limitValue;
}

function assertWritableByClient(collectionName: AnyCollectionName): void {
  if (isClientReadonlyCollection(collectionName)) {
    throw new AppError(
      'SERVER_ONLY_COLLECTION',
      `"${collectionName}" koleksiyonu yalnızca sunucu tarafından yazılabilir.`,
      'critical',
      { collectionName }
    );
  }
}

function resolveSubcollectionFirestorePath(
  subcollectionName: SubcollectionName,
  parentId: string
): string {
  const cleanParentId = parentId.trim();
  if (!cleanParentId || cleanParentId.includes('/')) {
    throw new AppError(
      'INVALID_ARGUMENT',
      `Alt koleksiyon (${subcollectionName}) için geçerli bir üst kayıt ID'si zorunludur.`
    );
  }
  const meta = SUBCOLLECTION_METADATA[subcollectionName];
  return `${meta.parentCollection}/${cleanParentId}/${meta.subcollectionSegment}`;
}

function getDocIdField(collectionName: AnyCollectionName): 'uid' | 'id' {
  return collectionName === 'users' ? 'uid' : 'id';
}

export function sanitizeFirestoreWritePayload<T extends Record<string, unknown>>(
  payload: T,
  options?: StripUndefinedOptions
): T {
  return stripUndefinedDeep(payload, {
    replaceNonFiniteNumbersWithNull: true,
    ...options,
  });
}

function enrichCreatePayload(
  collectionName: AnyCollectionName,
  docId: string,
  rawData: Record<string, unknown>
): Record<string, unknown> {
  const idField = getDocIdField(collectionName);
  const nowTs = serverTimestamp();
  const payload: Record<string, unknown> = {
    ...rawData,
    [idField]: docId,
  };

  if (AUDITABLE_TIMESTAMPS_SET.has(collectionName)) {
    if (payload.createdAt === undefined) payload.createdAt = nowTs;
    if (payload.updatedAt === undefined) payload.updatedAt = nowTs;
  } else if (CREATED_AT_ONLY_COLLECTIONS.has(collectionName)) {
    if (payload.createdAt === undefined) payload.createdAt = nowTs;
  } else if (UPDATED_AT_ONLY_COLLECTIONS.has(collectionName)) {
    if (payload.updatedAt === undefined) payload.updatedAt = nowTs;
  }

  if (collectionName === 'memberships' && payload.joinedAt === undefined) {
    payload.joinedAt = nowTs;
  }
  if (collectionName === 'course_enrollments' && payload.enrolledAt === undefined) {
    payload.enrolledAt = nowTs;
  }
  if (collectionName === 'assessment_responses' && payload.completedAt === undefined) {
    payload.completedAt = nowTs;
  }
  if (collectionName === 'event_registrations' && payload.registeredAt === undefined) {
    payload.registeredAt = nowTs;
  }
  if (collectionName === 'crm_forms__submissions' && payload.submittedAt === undefined) {
    payload.submittedAt = nowTs;
  }
  if (collectionName === 'risk_alerts' && payload.detectedAt === undefined) {
    payload.detectedAt = nowTs;
  }

  if (isSoftDeletableCollection(collectionName)) {
    payload.isDeleted = false;
    if (isFullSoftDeletableCollection(collectionName)) {
      payload.deletedAt = null;
      payload.deletedBy = null;
    }
  }

  const ttlDays = getCollectionTtlDays(collectionName);
  if (
    ttlDays !== undefined &&
    collectionName !== 'risk_alerts' &&
    payload.expiresAt === undefined
  ) {
    payload.expiresAt = computeExpiresAt(ttlDays);
  }

  return sanitizeFirestoreWritePayload(payload);
}

function enrichUpdatePayload(
  collectionName: AnyCollectionName,
  rawPatch: Record<string, unknown>
): Record<string, unknown> | null {
  const patch: Record<string, unknown> = sanitizeFirestoreWritePayload({
    ...rawPatch,
  });
  delete patch.id;
  delete patch.uid;
  delete patch.createdAt;

  if (Object.keys(patch).length === 0) {
    return null;
  }

  if (
    AUDITABLE_TIMESTAMPS_SET.has(collectionName) ||
    UPDATED_AT_ONLY_COLLECTIONS.has(collectionName)
  ) {
    patch.updatedAt = serverTimestamp();
  }

  if (
    collectionName === 'risk_alerts' &&
    patch.status === 'resolved' &&
    patch.expiresAt === undefined
  ) {
    const ttlDays = getCollectionTtlDays('risk_alerts');
    if (ttlDays !== undefined) {
      patch.expiresAt = computeExpiresAt(ttlDays);
    }
  }

  return sanitizeFirestoreWritePayload(patch);
}

function assertValidDocId(docId: string, label: string): string {
  const clean = typeof docId === 'string' ? docId.trim() : '';
  if (!clean || clean.includes('/')) {
    throw new AppError(
      'INVALID_ARGUMENT',
      `${label} için geçerli bir kayıt kimliği zorunludur.`
    );
  }
  return clean;
}

function buildQueryConstraints(
  collectionName: AnyCollectionName,
  options: PaginatedQueryOptions
): { constraints: QueryConstraint[]; safeLimit: number } {
  const safeLimit = resolveSafePageLimit(options.limit);
  const constraints: QueryConstraint[] = [];

  if (isSoftDeletableCollection(collectionName) && !options.includeDeleted) {
    constraints.push(where('isDeleted', '==', false));
  }

  const actor = getActiveActorContext();
  const effectiveOrgId =
    options.orgId !== undefined
      ? options.orgId
      : options.enforceActiveOrg
        ? (actor?.orgId ?? undefined)
        : undefined;

  if (
    effectiveOrgId !== undefined &&
    effectiveOrgId !== null &&
    isTenantScopedCollection(collectionName)
  ) {
    constraints.push(where('orgId', '==', effectiveOrgId));
  }

  if (options.where) {
    for (const clause of options.where) {
      if (clause.value === undefined) {
        throw new AppError(
          'INVALID_ARGUMENT',
          `Sorgu filtresi (${collectionName}.${clause.field}) tanımsız (undefined) olamaz.`
        );
      }
      if (
        (clause.op === 'in' ||
          clause.op === 'not-in' ||
          clause.op === 'array-contains-any') &&
        (!Array.isArray(clause.value) || clause.value.length === 0)
      ) {
        throw new AppError(
          'INVALID_ARGUMENT',
          `Liste sorgu filtresi (${collectionName}.${clause.field}) boş dizi olamaz.`
        );
      }
      constraints.push(where(clause.field, clause.op, clause.value));
    }
  }

  if (options.orderBy && options.orderBy.length > 0) {
    for (const sort of options.orderBy) {
      constraints.push(firestoreOrderBy(sort.field, sort.direction ?? 'asc'));
    }
  }

  if (options.cursor) {
    constraints.push(startAfter(options.cursor));
  }

  constraints.push(firestoreLimit(safeLimit + 1));

  return { constraints, safeLimit };
}

function mapSnapshotToDoc<T>(
  collectionName: AnyCollectionName,
  snap: QueryDocumentSnapshot<DocumentData>
): T {
  const data = snap.data();
  const idField = getDocIdField(collectionName);
  return {
    ...data,
    [idField]: snap.id,
  } as T;
}

export const firestoreService = {
  setActorContextProvider,
  getActiveActorContext,
  sanitizeFirestoreWritePayload,

  async getById<K extends RootCollectionName>(
    collectionName: K,
    id: string,
    options: GetDocOptions = {}
  ): Promise<RootCollectionMap[K] | null> {
    try {
      const cleanId = assertValidDocId(id, `${collectionName}.getById`);
      const ref = doc(db, collectionName, cleanId);
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        return null;
      }
      const data = snap.data();
      if (
        isSoftDeletableCollection(collectionName) &&
        !options.includeDeleted &&
        data.isDeleted === true
      ) {
        return null;
      }
      const idField = getDocIdField(collectionName);
      return {
        ...data,
        [idField]: snap.id,
      } as RootCollectionMap[K];
    } catch (error) {
      if (options.silentOnPermissionDenied) {
        const errObj = error as { code?: unknown; message?: unknown } | null;
        const code = typeof errObj?.code === 'string' ? errObj.code : '';
        const msg =
          error instanceof Error
            ? error.message
            : typeof errObj?.message === 'string'
              ? errObj.message
              : String(error);
        if (
          code === 'permission-denied' ||
          code === 'firestore/permission-denied' ||
          msg.includes('Missing or insufficient permissions')
        ) {
          return null;
        }
      }
      const actor = getActiveActorContext();
      throw await errorService.capture(error, {
        userId: actor?.uid ?? null,
        routePath: actor?.routePath ?? null,
        collection: collectionName,
        docId: id,
        operation: 'getById',
      });
    }
  },

  async getPaginated<K extends RootCollectionName>(
    collectionName: K,
    options: PaginatedQueryOptions = {}
  ): Promise<
    PaginatedResult<RootCollectionMap[K], QueryDocumentSnapshot<DocumentData>>
  > {
    try {
      const { constraints, safeLimit } = buildQueryConstraints(
        collectionName,
        options
      );
      const colRef = collection(db, collectionName);
      const q = query(colRef, ...constraints);
      const snapshot = await getDocs(q);

      const hasMore = snapshot.docs.length > safeLimit;
      const pageDocs = hasMore
        ? snapshot.docs.slice(0, safeLimit)
        : snapshot.docs;
      const lastDoc =
        pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null;

      const items = pageDocs.map((d) =>
        mapSnapshotToDoc<RootCollectionMap[K]>(collectionName, d)
      );

      return {
        items,
        nextCursor: lastDoc ? lastDoc.id : null,
        lastCursor: lastDoc,
        hasMore,
      };
    } catch (error) {
      if (options.silentOnPermissionDenied) {
        const errObj = error as { code?: unknown; message?: unknown } | null;
        const code = typeof errObj?.code === 'string' ? errObj.code : '';
        const msg =
          error instanceof Error
            ? error.message
            : typeof errObj?.message === 'string'
              ? errObj.message
              : String(error);
        if (
          code === 'permission-denied' ||
          code === 'firestore/permission-denied' ||
          msg.includes('Missing or insufficient permissions')
        ) {
          return {
            items: [],
            nextCursor: null,
            lastCursor: null,
            hasMore: false,
          };
        }
      }
      const actor = getActiveActorContext();
      throw await errorService.capture(error, {
        userId: actor?.uid ?? null,
        routePath: actor?.routePath ?? null,
        collection: collectionName,
        operation: 'getPaginated',
      });
    }
  },

  async create<K extends RootCollectionName>(
    collectionName: K,
    data: Omit<CreateDocInput<RootCollectionMap[K]>, 'id' | 'uid'> & {
      id?: string;
      uid?: string;
    },
    options: MutationOptions = {}
  ): Promise<string> {
    try {
      assertWritableByClient(collectionName);
      assertNoBase64Media(data);

      const colRef = collection(db, collectionName);
      const providedId =
        typeof data.id === 'string' && data.id.trim()
          ? data.id.trim()
          : typeof data.uid === 'string' && data.uid.trim()
            ? data.uid.trim()
            : null;
      const docRef = providedId ? doc(colRef, providedId) : doc(colRef);

      const payload = enrichCreatePayload(
        collectionName,
        docRef.id,
        data as Record<string, unknown>
      );

      await setDoc(docRef, payload);

      const shouldAudit =
        options.audit ?? isDefaultAuditedCollection(collectionName);
      if (shouldAudit) {
        const actor = getActiveActorContext();
        const orgId =
          options.orgId ??
          (typeof payload.orgId === 'string' ? payload.orgId : null) ??
          actor?.orgId ??
          null;
        await auditService.record({
          orgId,
          performedBy: actor?.uid ?? null,
          actionType: 'create',
          targetCollection: collectionName,
          targetDocId: docRef.id,
          changesDiff: computeChangesDiff(null, payload),
        });
      }

      return docRef.id;
    } catch (error) {
      const actor = getActiveActorContext();
      throw await errorService.capture(error, {
        userId: actor?.uid ?? null,
        routePath: actor?.routePath ?? null,
        collection: collectionName,
        operation: 'create',
      });
    }
  },

  async setWithId<K extends RootCollectionName>(
    collectionName: K,
    deterministicId: string,
    data: Omit<CreateDocInput<RootCollectionMap[K]>, 'id' | 'uid'>,
    options: MutationOptions = {}
  ): Promise<string> {
    const cleanId = deterministicId.trim();
    if (!cleanId) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'setWithId için geçerli bir deterministik ID zorunludur.'
      );
    }
    return this.create(
      collectionName,
      {
        ...data,
        ...(collectionName === 'users' ? { uid: cleanId } : { id: cleanId }),
      },
      options
    );
  },

  async update<K extends RootCollectionName>(
    collectionName: K,
    id: string,
    patch: UpdateDocInput<RootCollectionMap[K]>,
    options: MutationOptions = {}
  ): Promise<void> {
    try {
      assertWritableByClient(collectionName);
      assertNoBase64Media(patch);
      const cleanId = assertValidDocId(id, `${collectionName}.update`);

      const rawPatch = patch as Record<string, unknown>;
      const enrichedPatch = enrichUpdatePayload(collectionName, rawPatch);
      if (!enrichedPatch) {
        return;
      }

      const docRef = doc(db, collectionName, cleanId);
      const shouldAudit =
        options.audit ?? isDefaultAuditedCollection(collectionName);

      let beforeData: Record<string, unknown> | null = null;
      if (shouldAudit) {
        const prevSnap = await getDoc(docRef);
        if (prevSnap.exists()) {
          beforeData = prevSnap.data() as Record<string, unknown>;
        }
      }

      await updateDoc(docRef, enrichedPatch);

      if (shouldAudit) {
        const diff = computeChangesDiff(beforeData, rawPatch);
        if (diff) {
          const actor = getActiveActorContext();
          const orgId =
            options.orgId ??
            (typeof beforeData?.orgId === 'string'
              ? beforeData.orgId
              : null) ??
            actor?.orgId ??
            null;
          await auditService.record({
            orgId,
            performedBy: actor?.uid ?? null,
            actionType: 'update',
            targetCollection: collectionName,
            targetDocId: id,
            changesDiff: diff,
          });
        }
      }
    } catch (error) {
      const actor = getActiveActorContext();
      throw await errorService.capture(error, {
        userId: actor?.uid ?? null,
        routePath: actor?.routePath ?? null,
        collection: collectionName,
        docId: id,
        operation: 'update',
      });
    }
  },

  async softDelete<K extends RootCollectionName>(
    collectionName: K,
    id: string,
    options: MutationOptions = {}
  ): Promise<void> {
    try {
      assertWritableByClient(collectionName);
      if (!isSoftDeletableCollection(collectionName)) {
        throw new AppError(
          'SOFT_DELETE_NOT_SUPPORTED',
          `"${collectionName}" koleksiyonunda isDeleted alanı bulunmadığı için softDelete uygulanamaz.`,
          'error',
          { collectionName, id }
        );
      }

      const actor = getActiveActorContext();
      const docRef = doc(db, collectionName, id);
      const patch: Record<string, unknown> = {
        isDeleted: true,
      };

      if (isFullSoftDeletableCollection(collectionName)) {
        patch.deletedAt = serverTimestamp();
        patch.deletedBy = actor?.uid ?? auth.currentUser?.uid ?? null;
      }

      if (
        AUDITABLE_TIMESTAMPS_SET.has(collectionName) ||
        UPDATED_AT_ONLY_COLLECTIONS.has(collectionName)
      ) {
        patch.updatedAt = serverTimestamp();
      }

      await updateDoc(docRef, sanitizeFirestoreWritePayload(patch));

      if (options.audit !== false) {
        await auditService.record({
          orgId: options.orgId ?? actor?.orgId ?? null,
          performedBy: actor?.uid ?? null,
          actionType: 'soft_delete',
          targetCollection: collectionName,
          targetDocId: id,
          changesDiff: {
            isDeleted: { from: false, to: true, before: false, after: true },
          },
        });
      }
    } catch (error) {
      const actor = getActiveActorContext();
      throw await errorService.capture(error, {
        userId: actor?.uid ?? null,
        routePath: actor?.routePath ?? null,
        collection: collectionName,
        docId: id,
        operation: 'softDelete',
      });
    }
  },

  async restore<K extends RootCollectionName>(
    collectionName: K,
    id: string,
    options: MutationOptions = {}
  ): Promise<void> {
    try {
      assertWritableByClient(collectionName);
      if (!isSoftDeletableCollection(collectionName)) {
        throw new AppError(
          'SOFT_DELETE_NOT_SUPPORTED',
          `"${collectionName}" koleksiyonunda isDeleted alanı bulunmadığı için restore uygulanamaz.`,
          'error',
          { collectionName, id }
        );
      }

      const actor = getActiveActorContext();
      const docRef = doc(db, collectionName, id);
      const patch: Record<string, unknown> = {
        isDeleted: false,
      };

      if (isFullSoftDeletableCollection(collectionName)) {
        patch.deletedAt = null;
        patch.deletedBy = null;
      }

      if (
        AUDITABLE_TIMESTAMPS_SET.has(collectionName) ||
        UPDATED_AT_ONLY_COLLECTIONS.has(collectionName)
      ) {
        patch.updatedAt = serverTimestamp();
      }

      await updateDoc(docRef, sanitizeFirestoreWritePayload(patch));

      if (options.audit !== false) {
        await auditService.record({
          orgId: options.orgId ?? actor?.orgId ?? null,
          performedBy: actor?.uid ?? null,
          actionType: 'restore',
          targetCollection: collectionName,
          targetDocId: id,
          changesDiff: {
            isDeleted: { from: true, to: false, before: true, after: false },
          },
        });
      }
    } catch (error) {
      const actor = getActiveActorContext();
      throw await errorService.capture(error, {
        userId: actor?.uid ?? null,
        routePath: actor?.routePath ?? null,
        collection: collectionName,
        docId: id,
        operation: 'restore',
      });
    }
  },

  // ==========================================================================
  // 5 Zorunlu Alt Koleksiyon Metotları
  // ==========================================================================

  async getSubcollectionPaginated<S extends SubcollectionName>(
    subcollectionName: S,
    parentId: string,
    options: PaginatedQueryOptions = {}
  ): Promise<
    PaginatedResult<SubcollectionMap[S], QueryDocumentSnapshot<DocumentData>>
  > {
    try {
      const path = resolveSubcollectionFirestorePath(
        subcollectionName,
        parentId
      );
      const { constraints, safeLimit } = buildQueryConstraints(
        subcollectionName,
        options
      );
      const colRef = collection(db, path);
      const q = query(colRef, ...constraints);
      const snapshot = await getDocs(q);

      const hasMore = snapshot.docs.length > safeLimit;
      const pageDocs = hasMore
        ? snapshot.docs.slice(0, safeLimit)
        : snapshot.docs;
      const lastDoc =
        pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null;

      const items = pageDocs.map((d) =>
        mapSnapshotToDoc<SubcollectionMap[S]>(subcollectionName, d)
      );

      return {
        items,
        nextCursor: lastDoc ? lastDoc.id : null,
        lastCursor: lastDoc,
        hasMore,
      };
    } catch (error) {
      const actor = getActiveActorContext();
      throw await errorService.capture(error, {
        userId: actor?.uid ?? null,
        routePath: actor?.routePath ?? null,
        collection: subcollectionName,
        docId: parentId,
        operation: 'getSubcollectionPaginated',
      });
    }
  },

  async createInSubcollection<S extends SubcollectionName>(
    subcollectionName: S,
    parentId: string,
    data: Omit<CreateDocInput<SubcollectionMap[S]>, 'id'> & { id?: string },
    options: MutationOptions = {}
  ): Promise<string> {
    try {
      assertNoBase64Media(data);
      const path = resolveSubcollectionFirestorePath(
        subcollectionName,
        parentId
      );
      const meta = SUBCOLLECTION_METADATA[subcollectionName];
      const colRef = collection(db, path);
      const providedId =
        typeof data.id === 'string' && data.id.trim() ? data.id.trim() : null;
      const docRef = providedId ? doc(colRef, providedId) : doc(colRef);

      const payload = enrichCreatePayload(subcollectionName, docRef.id, {
        ...(data as Record<string, unknown>),
        [meta.parentForeignKey]: parentId,
      });

      await setDoc(docRef, payload);

      if (options.audit) {
        const actor = getActiveActorContext();
        await auditService.record({
          orgId: options.orgId ?? actor?.orgId ?? null,
          performedBy: actor?.uid ?? null,
          actionType: 'create',
          targetCollection: subcollectionName,
          targetDocId: `${parentId}/${docRef.id}`,
          changesDiff: computeChangesDiff(null, payload),
        });
      }

      return docRef.id;
    } catch (error) {
      const actor = getActiveActorContext();
      throw await errorService.capture(error, {
        userId: actor?.uid ?? null,
        routePath: actor?.routePath ?? null,
        collection: subcollectionName,
        docId: parentId,
        operation: 'createInSubcollection',
      });
    }
  },

  async updateInSubcollection<S extends SubcollectionName>(
    subcollectionName: S,
    parentId: string,
    docId: string,
    patch: UpdateDocInput<SubcollectionMap[S]>,
    options: MutationOptions = {}
  ): Promise<void> {
    try {
      assertNoBase64Media(patch);
      const path = resolveSubcollectionFirestorePath(
        subcollectionName,
        parentId
      );
      const cleanDocId = assertValidDocId(docId, `${subcollectionName}.updateInSubcollection`);
      const docRef = doc(db, path, cleanDocId);
      const rawPatch = patch as Record<string, unknown>;
      const enrichedPatch = enrichUpdatePayload(subcollectionName, rawPatch);
      if (!enrichedPatch) {
        return;
      }

      await updateDoc(docRef, enrichedPatch);

      if (options.audit) {
        const actor = getActiveActorContext();
        await auditService.record({
          orgId: options.orgId ?? actor?.orgId ?? null,
          performedBy: actor?.uid ?? null,
          actionType: 'update',
          targetCollection: subcollectionName,
          targetDocId: `${parentId}/${docId}`,
          changesDiff: computeChangesDiff(null, rawPatch),
        });
      }
    } catch (error) {
      const actor = getActiveActorContext();
      throw await errorService.capture(error, {
        userId: actor?.uid ?? null,
        routePath: actor?.routePath ?? null,
        collection: subcollectionName,
        docId: `${parentId}/${docId}`,
        operation: 'updateInSubcollection',
      });
    }
  },

  async softDeleteInSubcollection<S extends SubcollectionName>(
    subcollectionName: S,
    parentId: string,
    docId: string,
    options: MutationOptions = {}
  ): Promise<void> {
    try {
      if (!isSoftDeletableCollection(subcollectionName)) {
        throw new AppError(
          'SOFT_DELETE_NOT_SUPPORTED',
          `"${subcollectionName}" alt koleksiyonunda isDeleted alanı bulunmadığı için softDelete uygulanamaz.`,
          'error',
          { subcollectionName, parentId, docId }
        );
      }

      const path = resolveSubcollectionFirestorePath(
        subcollectionName,
        parentId
      );
      const docRef = doc(db, path, docId);
      await updateDoc(
        docRef,
        sanitizeFirestoreWritePayload({
          isDeleted: true,
        })
      );

      if (options.audit !== false) {
        const actor = getActiveActorContext();
        await auditService.record({
          orgId: options.orgId ?? actor?.orgId ?? null,
          performedBy: actor?.uid ?? null,
          actionType: 'soft_delete',
          targetCollection: subcollectionName,
          targetDocId: `${parentId}/${docId}`,
          changesDiff: {
            isDeleted: { from: false, to: true, before: false, after: true },
          },
        });
      }
    } catch (error) {
      const actor = getActiveActorContext();
      throw await errorService.capture(error, {
        userId: actor?.uid ?? null,
        routePath: actor?.routePath ?? null,
        collection: subcollectionName,
        docId: `${parentId}/${docId}`,
        operation: 'softDeleteInSubcollection',
      });
    }
  },

  // ==========================================================================
  // Gerçek Zamanlı Dinleyiciler (Sızıntısız Unsubscribe + Otomatik Hata Yakalama)
  // ==========================================================================

  subscribeDoc<K extends RootCollectionName>(
    collectionName: K,
    id: string,
    onData: (docData: RootCollectionMap[K] | null) => void,
    onError?: (err: AppError) => void,
    options: GetDocOptions = {}
  ): Unsubscribe {
    const ref = doc(db, collectionName, id);
    return onSnapshot(
      ref,
      (snap) => {
        if (!snap.exists()) {
          onData(null);
          return;
        }
        const data = snap.data();
        if (
          isSoftDeletableCollection(collectionName) &&
          !options.includeDeleted &&
          data.isDeleted === true
        ) {
          onData(null);
          return;
        }
        const idField = getDocIdField(collectionName);
        onData({
          ...data,
          [idField]: snap.id,
        } as RootCollectionMap[K]);
      },
      (error) => {
        const actor = getActiveActorContext();
        void errorService
          .capture(error, {
            userId: actor?.uid ?? null,
            routePath: actor?.routePath ?? null,
            collection: collectionName,
            docId: id,
            operation: 'subscribeDoc',
          })
          .then((appErr) => {
            if (onError) onError(appErr);
          });
      }
    );
  },

  subscribePaginated<K extends RootCollectionName>(
    collectionName: K,
    options: PaginatedQueryOptions,
    onData: (
      result: PaginatedResult<
        RootCollectionMap[K],
        QueryDocumentSnapshot<DocumentData>
      >
    ) => void,
    onError?: (err: AppError) => void
  ): Unsubscribe {
    const { constraints, safeLimit } = buildQueryConstraints(
      collectionName,
      options
    );
    const colRef = collection(db, collectionName);
    const q = query(colRef, ...constraints);

    return onSnapshot(
      q,
      (snapshot) => {
        const hasMore = snapshot.docs.length > safeLimit;
        const pageDocs = hasMore
          ? snapshot.docs.slice(0, safeLimit)
          : snapshot.docs;
        const lastDoc =
          pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null;
        const items = pageDocs.map((d) =>
          mapSnapshotToDoc<RootCollectionMap[K]>(collectionName, d)
        );
        onData({
          items,
          nextCursor: lastDoc ? lastDoc.id : null,
          lastCursor: lastDoc,
          hasMore,
        });
      },
      (error) => {
        const actor = getActiveActorContext();
        void errorService
          .capture(error, {
            userId: actor?.uid ?? null,
            routePath: actor?.routePath ?? null,
            collection: collectionName,
            operation: 'subscribePaginated',
          })
          .then((appErr) => {
            if (onError) onError(appErr);
          });
      }
    );
  },

  subscribeSubcollectionPaginated<S extends SubcollectionName>(
    subcollectionName: S,
    parentId: string,
    options: PaginatedQueryOptions,
    onData: (
      result: PaginatedResult<
        SubcollectionMap[S],
        QueryDocumentSnapshot<DocumentData>
      >
    ) => void,
    onError?: (err: AppError) => void
  ): Unsubscribe {
    const path = resolveSubcollectionFirestorePath(subcollectionName, parentId);
    const { constraints, safeLimit } = buildQueryConstraints(
      subcollectionName,
      options
    );
    const colRef = collection(db, path);
    const q = query(colRef, ...constraints);

    return onSnapshot(
      q,
      (snapshot) => {
        const hasMore = snapshot.docs.length > safeLimit;
        const pageDocs = hasMore
          ? snapshot.docs.slice(0, safeLimit)
          : snapshot.docs;
        const lastDoc =
          pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null;
        const items = pageDocs.map((d) =>
          mapSnapshotToDoc<SubcollectionMap[S]>(subcollectionName, d)
        );
        onData({
          items,
          nextCursor: lastDoc ? lastDoc.id : null,
          lastCursor: lastDoc,
          hasMore,
        });
      },
      (error) => {
        const actor = getActiveActorContext();
        void errorService
          .capture(error, {
            userId: actor?.uid ?? null,
            routePath: actor?.routePath ?? null,
            collection: subcollectionName,
            docId: parentId,
            operation: 'subscribeSubcollectionPaginated',
          })
          .then((appErr) => {
            if (onError) onError(appErr);
          });
      }
    );
  },

  // ==========================================================================
  // Atomik İşlemler (Transaction & WriteBatch)
  // ==========================================================================

  async runAtomicTransaction<T>(
    updateFunction: (transaction: Transaction) => Promise<T>,
    operationLabel = 'runAtomicTransaction'
  ): Promise<T> {
    try {
      return await runTransaction(db, updateFunction);
    } catch (error) {
      const actor = getActiveActorContext();
      throw await errorService.capture(error, {
        userId: actor?.uid ?? null,
        routePath: actor?.routePath ?? null,
        operation: operationLabel,
      });
    }
  },

  createWriteBatch(): {
    batch: WriteBatch;
    commit: (operationLabel?: string) => Promise<void>;
  } {
    const batch = writeBatch(db);
    return {
      batch,
      async commit(operationLabel = 'writeBatch.commit'): Promise<void> {
        try {
          await batch.commit();
        } catch (error) {
          const actor = getActiveActorContext();
          throw await errorService.capture(error, {
            userId: actor?.uid ?? null,
            routePath: actor?.routePath ?? null,
            operation: operationLabel,
          });
        }
      },
    };
  },
};
