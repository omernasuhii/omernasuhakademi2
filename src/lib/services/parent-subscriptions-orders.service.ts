// FILE: src/lib/services/parent-subscriptions-orders.service.ts
import { FAMILY_LINK_STATUSES } from '@/lib/types/constants';
import type {
  StoreOrderDoc,
  SubscriptionDoc,
} from '@/lib/types/domains/commerce';
import type {
  FamilyLinkDoc,
  StudentProviderLinkDoc,
} from '@/lib/types/domains/identity';
import { extractTimestampMs } from '@/lib/utils/attendance-stats';
import { buildFamilyLinkId } from '@/lib/utils/ids';
import { AppError } from './error.service';
import { firestoreService } from './firestore.service';
import { isFamilyLinkKvkkApproved } from './parent-family.service';

export interface ParentChildSubscriptionsSummary {
  providerLinks: StudentProviderLinkDoc[];
  studentSubscriptions: SubscriptionDoc[];
}

export interface ParentOrdersPaymentsSummary {
  orders: StoreOrderDoc[];
  totalSpentAmount: number;
  activeOrderCount: number;
  deliveredOrderCount: number;
}

async function assertVerifiedLink(
  parentUid: string,
  studentId: string,
  requiredPermission?: keyof FamilyLinkDoc['permissions']
): Promise<FamilyLinkDoc> {
  const cleanParent = parentUid.trim();
  const cleanStudent = studentId.trim();
  if (!cleanParent || !cleanStudent) {
    throw new AppError(
      'INVALID_ARGUMENT',
      'Veli ve öğrenci kimliği doğrulanamadı.'
    );
  }

  const link = await firestoreService.getById(
    'family_links',
    buildFamilyLinkId(cleanParent, cleanStudent)
  );
  if (
    !link ||
    link.isDeleted ||
    link.status !== FAMILY_LINK_STATUSES.ACTIVE ||
    link.parentUserId !== cleanParent ||
    link.studentUserId !== cleanStudent
  ) {
    throw new AppError(
      'PERMISSION_DENIED',
      'Bu öğrenci için aktif veli bağlantısı bulunmuyor.'
    );
  }
  if (!isFamilyLinkKvkkApproved(link)) {
    throw new AppError(
      'PERMISSION_DENIED',
      'KVKK açık rızası onaylanmadan bu veriye erişilemez.'
    );
  }
  if (requiredPermission && link.permissions?.[requiredPermission] !== true) {
    throw new AppError(
      'PERMISSION_DENIED',
      'Bu alan için öğrenci gizlilik izni bulunmuyor.'
    );
  }
  return link;
}

/**
 * Veli Abonelikler & Eğitim Bağlantıları + Sipariş & Harcama Gözlemi Servisi.
 * KESİN FİNANSAL İZOLASYON: `wallets` ve `provider_client_ledgers` koleksiyonlarına ASLA dokunmaz.
 */
class ParentSubscriptionsOrdersService {
  async getChildSubscriptionsAndLinks(
    parentUid: string,
    studentId: string
  ): Promise<ParentChildSubscriptionsSummary> {
    await assertVerifiedLink(parentUid, studentId);

    const [linksPage, subsPage] = await Promise.all([
      firestoreService
        .getPaginated('student_provider_links', {
          where: [{ field: 'studentId', op: '==', value: studentId.trim() }],
          limit: 30,
        })
        .catch(() => ({ items: [] as StudentProviderLinkDoc[] })),
      firestoreService
        .getPaginated('subscriptions', {
          where: [{ field: 'userId', op: '==', value: studentId.trim() }],
          limit: 15,
        })
        .catch(() => ({ items: [] as SubscriptionDoc[] })),
    ]);

    return {
      providerLinks: linksPage.items.filter((l) => !l.isDeleted),
      studentSubscriptions: subsPage.items,
    };
  }

  async getParentOrdersForChild(
    parentUid: string,
    studentId: string
  ): Promise<ParentOrdersPaymentsSummary> {
    await assertVerifiedLink(parentUid, studentId, 'canManagePayments');

    const [buyerOrdersPage, beneficiaryOrdersPage] = await Promise.all([
      firestoreService
        .getPaginated('store_orders', {
          where: [{ field: 'buyerUserId', op: '==', value: parentUid.trim() }],
          limit: 30,
        })
        .catch(() => ({ items: [] as StoreOrderDoc[] })),
      firestoreService
        .getPaginated('store_orders', {
          where: [
            {
              field: 'beneficiaryStudentId',
              op: '==',
              value: studentId.trim(),
            },
          ],
          limit: 30,
        })
        .catch(() => ({ items: [] as StoreOrderDoc[] })),
    ]);

    const mergedMap = new Map<string, StoreOrderDoc>();
    for (const order of buyerOrdersPage.items) {
      if (
        order.beneficiaryStudentId === null ||
        order.beneficiaryStudentId === studentId.trim()
      ) {
        mergedMap.set(order.id, order);
      }
    }
    for (const order of beneficiaryOrdersPage.items) {
      mergedMap.set(order.id, order);
    }

    const orders = Array.from(mergedMap.values()).sort(
      (a, b) =>
        (extractTimestampMs(b.createdAt) ?? 0) -
        (extractTimestampMs(a.createdAt) ?? 0)
    );

    const totalSpentAmount = orders
      .filter((o) => o.paymentStatus === 'paid')
      .reduce((sum, o) => sum + (Number(o.totalAmount) || 0), 0);

    const activeOrderCount = orders.filter(
      (o) =>
        o.orderStatus !== 'delivered' &&
        o.orderStatus !== 'cancelled' &&
        o.orderStatus !== 'refunded'
    ).length;

    const deliveredOrderCount = orders.filter(
      (o) => o.orderStatus === 'delivered'
    ).length;

    return {
      orders,
      totalSpentAmount,
      activeOrderCount,
      deliveredOrderCount,
    };
  }
}

export const parentSubscriptionsOrdersService =
  new ParentSubscriptionsOrdersService();
