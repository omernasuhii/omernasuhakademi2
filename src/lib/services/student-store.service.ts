// FILE: src/lib/services/student-store.service.ts
import type {
  CouponDoc,
  OrderItem,
  OrderReturnDoc,
  StoreOrderDoc,
  StoreProductDoc,
} from '@/lib/types/domains/commerce';
import type {
  FamilyLinkDoc,
  OrganizationDoc,
} from '@/lib/types/domains/identity';
import type {
  ResourceCatalogDoc,
  StudentBookDoc,
} from '@/lib/types/domains/library';
import {
  FAMILY_LINK_STATUSES,
  ORG_TYPES,
} from '@/lib/types/constants';
import { AppError } from './error.service';
import {
  firestoreService,
  getActiveActorContext,
} from './firestore.service';

export interface StorefrontCatalogPayload {
  products: StoreProductDoc[];
  storesById: Record<string, OrganizationDoc>;
  resourcesById: Record<string, ResourceCatalogDoc>;
}

export interface StudentStoreContextPayload {
  buyerCity: string;
  assignedResourceIds: string[];
  activeFamilyLinks: FamilyLinkDoc[];
}

export interface CreateOrderReturnInput {
  orderId: string;
  sellerOrgId: string;
  returnType: 'return' | 'exchange';
  items: OrderItem[];
  reason: string;
  refundAmount: number;
}

function getTimestampMillis(ts: unknown): number {
  if (!ts || typeof ts !== 'object') return 0;
  if ('toMillis' in ts && typeof (ts as { toMillis?: unknown }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  if ('seconds' in ts && typeof (ts as { seconds?: unknown }).seconds === 'number') {
    return (ts as { seconds: number }).seconds * 1000;
  }
  return 0;
}

class StudentStoreService {
  async loadStorefrontCatalog(): Promise<StorefrontCatalogPayload> {
    const [productsRes, orgsRes, catalogRes] = await Promise.all([
      firestoreService.getPaginated('store_products', {
        where: [{ field: 'isActive', op: '==', value: true }],
        orderBy: [{ field: 'updatedAt', direction: 'desc' }],
        limit: 80,
        enforceActiveOrg: false,
      }),
      firestoreService
        .getPaginated('organizations', {
          where: [
            { field: 'orgType', op: '==', value: ORG_TYPES.BOOKSTORE },
            { field: 'isDiscoverable', op: '==', value: true },
          ],
          limit: 50,
          enforceActiveOrg: false,
        })
        .catch(async () =>
          firestoreService.getPaginated('organizations', {
            where: [{ field: 'orgType', op: '==', value: ORG_TYPES.BOOKSTORE }],
            limit: 50,
            enforceActiveOrg: false,
          })
        ),
      firestoreService
        .getPaginated('resources_catalog', {
          where: [{ field: 'verificationStatus', op: '==', value: 'verified' }],
          limit: 100,
          enforceActiveOrg: false,
        })
        .catch(() => ({ items: [] as ResourceCatalogDoc[] })),
    ]);

    const storesById: Record<string, OrganizationDoc> = {};
    for (const org of orgsRes.items) {
      if (
        !org.isDeleted &&
        (org.status === 'active' || org.status === 'trial')
      ) {
        storesById[org.id] = org;
      }
    }

    const resourcesById: Record<string, ResourceCatalogDoc> = {};
    for (const res of catalogRes.items) {
      if (!res.isDeleted) {
        resourcesById[res.id] = res;
      }
    }

    const activeProducts = productsRes.items.filter(
      (p) => !p.isDeleted && p.isActive && Boolean(storesById[p.sellerOrgId])
    );

    return {
      products: activeProducts,
      storesById,
      resourcesById,
    };
  }

  async loadStudentStoreContext(
    uid: string,
    defaultCity?: string | null
  ): Promise<StudentStoreContextPayload> {
    const [booksRes, familyRes] = await Promise.all([
      firestoreService
        .getPaginated('student_books', {
          where: [{ field: 'studentId', op: '==', value: uid }],
          limit: 60,
          enforceActiveOrg: false,
        })
        .catch(() => ({ items: [] as StudentBookDoc[] })),
      firestoreService
        .getPaginated('family_links', {
          where: [
            { field: 'parentUserId', op: '==', value: uid },
            { field: 'status', op: '==', value: FAMILY_LINK_STATUSES.ACTIVE },
          ],
          limit: 10,
          enforceActiveOrg: false,
        })
        .catch(() => ({ items: [] as FamilyLinkDoc[] })),
    ]);

    const assignedResourceIds = Array.from(
      new Set(booksRes.items.map((b) => b.resourceId).filter(Boolean))
    );
    const activeFamilyLinks = familyRes.items.filter(
      (l) => !l.isDeleted && l.kvkkConsent?.accepted === true
    );

    return {
      buyerCity: defaultCity?.trim() || '',
      assignedResourceIds,
      activeFamilyLinks,
    };
  }

  async validateCouponPreview(
    rawCode: string,
    sellerOrgId: string
  ): Promise<CouponDoc | null> {
    const cleanCode = rawCode.trim().toUpperCase();
    if (!cleanCode) return null;

    const res = await firestoreService.getPaginated('coupons', {
      where: [
        { field: 'code', op: '==', value: cleanCode },
        { field: 'isActive', op: '==', value: true },
      ],
      limit: 5,
      enforceActiveOrg: false,
    });

    const matched = res.items.find(
      (c) => c.orgId === null || c.orgId === sellerOrgId
    );
    if (!matched) {
      throw new AppError(
        'INVALID_COUPON',
        'Kupon kodu bu mağaza için geçerli veya aktif değil.'
      );
    }

    const nowMs = Date.now();
    const startsMs = getTimestampMillis(matched.startsAt);
    const endsMs = getTimestampMillis(matched.endsAt);
    if (startsMs > 0 && nowMs < startsMs) {
      throw new AppError('INVALID_COUPON', 'Bu kupon henüz başlamamıştır.');
    }
    if (endsMs > 0 && nowMs > endsMs) {
      throw new AppError('INVALID_COUPON', 'Bu kuponun kullanım süresi dolmuştur.');
    }
    if (
      matched.maxUsage !== null &&
      matched.currentUsage >= matched.maxUsage
    ) {
      throw new AppError(
        'INVALID_COUPON',
        'Bu kuponun maksimum kullanım limiti dolmuştur.'
      );
    }

    return matched;
  }

  async listStudentOrders(uid: string): Promise<StoreOrderDoc[]> {
    const [buyerRes, beneficiaryRes] = await Promise.all([
      firestoreService.getPaginated('store_orders', {
        where: [{ field: 'buyerUserId', op: '==', value: uid }],
        orderBy: [{ field: 'createdAt', direction: 'desc' }],
        limit: 40,
        enforceActiveOrg: false,
      }),
      firestoreService
        .getPaginated('store_orders', {
          where: [{ field: 'beneficiaryStudentId', op: '==', value: uid }],
          orderBy: [{ field: 'createdAt', direction: 'desc' }],
          limit: 40,
          enforceActiveOrg: false,
        })
        .catch(() => ({ items: [] as StoreOrderDoc[] })),
    ]);

    const byId = new Map<string, StoreOrderDoc>();
    for (const row of [...buyerRes.items, ...beneficiaryRes.items]) {
      byId.set(row.id, row);
    }
    return Array.from(byId.values()).sort(
      (a, b) =>
        getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt)
    );
  }

  async listStudentReturns(uid: string): Promise<OrderReturnDoc[]> {
    const res = await firestoreService.getPaginated('order_returns', {
      where: [{ field: 'buyerUserId', op: '==', value: uid }],
      orderBy: [{ field: 'createdAt', direction: 'desc' }],
      limit: 30,
      enforceActiveOrg: false,
    });
    return res.items;
  }

  async createOrderReturnRequest(
    input: CreateOrderReturnInput
  ): Promise<OrderReturnDoc> {
    const actor = getActiveActorContext();
    if (!actor?.uid) {
      throw new AppError('UNAUTHENTICATED', 'Oturum açmanız gerekmektedir.');
    }
    const cleanReason = input.reason.trim();
    if (cleanReason.length < 5) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'İade / değişim gerekçesi en az 5 karakter olmalıdır.'
      );
    }
    if (input.items.length === 0) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'İade talebi için en az 1 ürün kalemi bulunmalıdır.'
      );
    }

    const newId = await firestoreService.create(
      'order_returns',
      {
        orderId: input.orderId,
        buyerUserId: actor.uid,
        sellerOrgId: input.sellerOrgId,
        returnType: input.returnType,
        items: input.items,
        reason: cleanReason,
        refundAmount: Math.max(0, Number(input.refundAmount) || 0),
        status: 'requested',
      },
      { audit: true, orgId: input.sellerOrgId }
    );

    const created = await firestoreService.getById('order_returns', newId);
    if (!created) {
      throw new AppError('NOT_FOUND', 'İade talebi doğrulanamadı.');
    }
    return created;
  }
}

export const studentStoreService = new StudentStoreService();
