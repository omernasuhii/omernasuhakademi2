// FILE: functions/src/commerce/store-orders.functions.ts
import { randomBytes } from 'node:crypto';
import type { Firestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { isHqOrSuperAdminActor } from '../auth/staff-permissions.js';
import { db, Timestamp } from '../infra/firebase-admin.js';
import { assertValidSegment, buildTtlTimestamp } from '../utils/link-guards.js';

const FUNCTION_OPTIONS = {
  region: 'europe-west1' as const,
  cors: true,
};

const VALID_DELIVERY_METHODS = new Set(['store_pickup', 'cargo', 'digital']);
const ALLOWED_ORDER_TRANSITIONS: Record<string, readonly string[]> = {
  confirmed: ['preparing', 'cancelled'],
  pending_payment: ['cancelled'],
  paid: ['preparing', 'cancelled'],
  preparing: ['shipped', 'ready_for_pickup', 'delivered', 'cancelled'],
  ready_for_pickup: ['delivered', 'cancelled'],
  shipped: ['delivered'],
};

const TURKISH_LOWER_MAP: Record<string, string> = {
  İ: 'i',
  I: 'ı',
  Ş: 'ş',
  Ğ: 'ğ',
  Ü: 'ü',
  Ö: 'ö',
  Ç: 'ç',
};

function normalizeTr(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .trim()
    .split('')
    .map((ch) => TURKISH_LOWER_MAP[ch] ?? ch)
    .join('')
    .toLowerCase();
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function requireAuthUid(auth?: { uid?: string } | null): string {
  const uid = auth?.uid?.trim();
  if (!uid) {
    throw new HttpsError(
      'unauthenticated',
      'Bu işlem için oturum açmanız gerekmektedir.'
    );
  }
  return uid;
}

function buildOrderNumber(): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Istanbul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const datePart = formatter.format(new Date()).replace(/-/g, '');
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(4);
  let suffix = '';
  for (let i = 0; i < 4; i += 1) {
    suffix += alphabet[bytes[i] % alphabet.length];
  }
  return `ORD-${datePart}-${suffix}`;
}

function buildPickupCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(4);
  let code = '';
  for (let i = 0; i < 4; i += 1) {
    code += alphabet[bytes[i] % alphabet.length];
  }
  return `PKP-${code}`;
}

export interface VerifiedOrgStaffContext {
  orgId: string;
  orgData: Record<string, unknown>;
  isAdminBypass: boolean;
}

async function assertOrgRoleAccess(
  firestoreDb: Firestore,
  actorUid: string,
  actorClaims: Record<string, unknown> | undefined,
  orgId: string,
  expectedOrgType: 'bookstore' | 'publisher',
  expectedRole: 'store_admin' | 'publisher',
  errorPrefix: string
): Promise<VerifiedOrgStaffContext> {
  const cleanOrgId = assertValidSegment(orgId, 'orgId');
  const claims = actorClaims ?? {};
  const orgRef = firestoreDb.collection('organizations').doc(cleanOrgId);
  const memRef = firestoreDb
    .collection('memberships')
    .doc(`${cleanOrgId}_${actorUid}`);

  const [orgSnap, memSnap] = await Promise.all([orgRef.get(), memRef.get()]);

  if (!orgSnap.exists) {
    throw new HttpsError('not-found', 'Kurum kaydı bulunamadı.');
  }
  const orgData = orgSnap.data() ?? {};
  if (orgData.isDeleted === true) {
    throw new HttpsError('not-found', 'Kurum kaydı silinmiş.');
  }
  if (orgData.orgType !== expectedOrgType) {
    throw new HttpsError(
      'failed-precondition',
      `Seçili kurum türü bu işlem için uygun değil (${expectedOrgType} gerekli).`
    );
  }
  if (orgData.status !== 'active' && orgData.status !== 'trial') {
    throw new HttpsError(
      'failed-precondition',
      'ORG_SUSPENDED: Kurum hesabı askıda olduğu için işlem gerçekleştirilemez.'
    );
  }

  const actorAdmin = await isHqOrSuperAdminActor(firestoreDb, actorUid, claims);
  if (actorAdmin.isSuperAdmin || actorAdmin.isHqAdmin) {
    return { orgId: cleanOrgId, orgData, isAdminBypass: true };
  }

  if (!memSnap.exists) {
    throw new HttpsError(
      'permission-denied',
      `${errorPrefix}: Bu kurumda aktif üyeliğiniz bulunmuyor.`
    );
  }

  const memData = memSnap.data() ?? {};
  const secondary = Array.isArray(memData.secondaryRoleIds)
    ? memData.secondaryRoleIds.filter((r): r is string => typeof r === 'string')
    : [];
  const hasRole =
    memData.roleId === expectedRole || secondary.includes(expectedRole);

  if (
    memData.isDeleted === true ||
    memData.status !== 'active' ||
    !hasRole
  ) {
    throw new HttpsError(
      'permission-denied',
      `${errorPrefix}: Bu işlem için aktif yetkiniz bulunmuyor.`
    );
  }

  return { orgId: cleanOrgId, orgData, isAdminBypass: false };
}

export function assertStoreAdmin(
  firestoreDb: Firestore,
  actorUid: string,
  actorClaims: Record<string, unknown> | undefined,
  orgId: string
): Promise<VerifiedOrgStaffContext> {
  return assertOrgRoleAccess(
    firestoreDb,
    actorUid,
    actorClaims,
    orgId,
    'bookstore',
    'store_admin',
    'STORE_ADMIN_REQUIRED'
  );
}

export function assertPublisherMember(
  firestoreDb: Firestore,
  actorUid: string,
  actorClaims: Record<string, unknown> | undefined,
  orgId: string
): Promise<VerifiedOrgStaffContext> {
  return assertOrgRoleAccess(
    firestoreDb,
    actorUid,
    actorClaims,
    orgId,
    'publisher',
    'publisher',
    'PUBLISHER_ROLE_REQUIRED'
  );
}

interface OrderItemRequest {
  productId: string;
  quantity: number;
}

interface ShippingAddressRequest {
  recipientName: string;
  phone: string;
  city: string;
  district: string;
  addressLine: string;
  postalCode?: string | null;
  notes?: string | null;
}

interface CreateStoreOrderPayload {
  sellerOrgId: string;
  items: OrderItemRequest[];
  deliveryMethod: 'store_pickup' | 'cargo' | 'digital';
  offlinePaymentMethod?: 'pay_on_delivery' | 'pay_at_store' | null;
  shippingAddress?: ShippingAddressRequest | null;
  couponCode?: string | null;
  beneficiaryStudentId?: string | null;
  autoSyncToStudentBooks?: boolean;
}

export const createStoreOrder = onCall(FUNCTION_OPTIONS, async (request) => {
  const uid = requireAuthUid(request.auth);
  const claims = (request.auth?.token ?? {}) as Record<string, unknown>;
  const data = (request.data ?? {}) as Partial<CreateStoreOrderPayload>;

  const cleanSellerOrgId = assertValidSegment(data.sellerOrgId, 'sellerOrgId');
  const deliveryMethod =
    typeof data.deliveryMethod === 'string' &&
    VALID_DELIVERY_METHODS.has(data.deliveryMethod)
      ? data.deliveryMethod
      : null;

  if (!deliveryMethod) {
    throw new HttpsError(
      'invalid-argument',
      'Geçerli bir teslimat yöntemi (store_pickup | cargo | digital) seçilmelidir.'
    );
  }

  const rawItems = Array.isArray(data.items) ? data.items : [];
  if (rawItems.length === 0 || rawItems.length > 30) {
    throw new HttpsError(
      'invalid-argument',
      'Sipariş sepetinde 1 ile 30 arasında ürün kalemi bulunmalıdır.'
    );
  }

  const aggregatedQuantities = new Map<string, number>();
  for (const item of rawItems) {
    const cleanProductId = assertValidSegment(item?.productId, 'productId');
    const qty = Number(item?.quantity);
    if (!Number.isInteger(qty) || qty < 1 || qty > 50) {
      throw new HttpsError(
        'invalid-argument',
        'Ürün adedi 1 ile 50 arasında tam sayı olmalıdır.'
      );
    }
    const nextQty = (aggregatedQuantities.get(cleanProductId) ?? 0) + qty;
    if (nextQty > 50) {
      throw new HttpsError(
        'invalid-argument',
        'Tek bir üründen sipariş başına en fazla 50 adet eklenebilir.'
      );
    }
    aggregatedQuantities.set(cleanProductId, nextQty);
  }

  const cleanBeneficiaryId =
    typeof data.beneficiaryStudentId === 'string' &&
    data.beneficiaryStudentId.trim()
      ? assertValidSegment(data.beneficiaryStudentId, 'beneficiaryStudentId')
      : null;

  const autoSyncToStudentBooks = Boolean(data.autoSyncToStudentBooks);

  let cleanAddress: ShippingAddressRequest | null = null;
  if (deliveryMethod === 'cargo') {
    const addr = data.shippingAddress;
    if (
      !addr ||
      typeof addr.recipientName !== 'string' ||
      addr.recipientName.trim().length < 2 ||
      typeof addr.phone !== 'string' ||
      addr.phone.trim().length < 7 ||
      typeof addr.city !== 'string' ||
      addr.city.trim().length < 2 ||
      typeof addr.district !== 'string' ||
      addr.district.trim().length < 2 ||
      typeof addr.addressLine !== 'string' ||
      addr.addressLine.trim().length < 5
    ) {
      throw new HttpsError(
        'invalid-argument',
        'Kargo teslimatı için alıcı adı, telefon, şehir, ilçe ve açık adres zorunludur.'
      );
    }
    cleanAddress = {
      recipientName: addr.recipientName.trim().slice(0, 120),
      phone: addr.phone.trim().slice(0, 32),
      city: addr.city.trim().slice(0, 64),
      district: addr.district.trim().slice(0, 64),
      addressLine: addr.addressLine.trim().slice(0, 400),
      postalCode:
        typeof addr.postalCode === 'string' && addr.postalCode.trim()
          ? addr.postalCode.trim().slice(0, 16)
          : null,
      notes:
        typeof addr.notes === 'string' && addr.notes.trim()
          ? addr.notes.trim().slice(0, 300)
          : null,
    };
  } else if (data.shippingAddress?.notes) {
    cleanAddress = {
      recipientName: String(data.shippingAddress.recipientName ?? '').trim().slice(0, 120),
      phone: String(data.shippingAddress.phone ?? '').trim().slice(0, 32),
      city: String(data.shippingAddress.city ?? '').trim().slice(0, 64),
      district: String(data.shippingAddress.district ?? '').trim().slice(0, 64),
      addressLine: String(data.shippingAddress.addressLine ?? '').trim().slice(0, 400),
      postalCode: null,
      notes: String(data.shippingAddress.notes).trim().slice(0, 300),
    };
  }

  const cleanCouponCode =
    typeof data.couponCode === 'string' && data.couponCode.trim()
      ? data.couponCode.trim().toUpperCase().slice(0, 40)
      : null;

  let candidateCouponId: string | null = null;
  if (cleanCouponCode) {
    const couponSnap = await db
      .collection('coupons')
      .where('code', '==', cleanCouponCode)
      .where('isActive', '==', true)
      .limit(5)
      .get();

    const matched = couponSnap.docs.find((d) => {
      const cOrg = d.data()?.orgId;
      return cOrg === null || cOrg === undefined || cOrg === cleanSellerOrgId;
    });

    if (!matched) {
      throw new HttpsError(
        'failed-precondition',
        'INVALID_COUPON: Girilen indirim kuponu geçerli veya bu mağazada aktif değil.'
      );
    }
    candidateCouponId = matched.id;
  }

  // FocusON Akademi Dijital Vitrin modeli: 3. taraf mağaza siparişleri doğrudan
  // kapıda ödeme (pay_on_delivery) veya mağazada ödeme (pay_at_store) ile onaylanır.
  const offlinePaymentMethod: 'pay_on_delivery' | 'pay_at_store' =
    data.offlinePaymentMethod === 'pay_at_store' ||
    data.offlinePaymentMethod === 'pay_on_delivery'
      ? data.offlinePaymentMethod
      : deliveryMethod === 'store_pickup'
        ? 'pay_at_store'
        : 'pay_on_delivery';
  const orderId = db.collection('store_orders').doc().id;
  const orderNumber = buildOrderNumber();
  const targetStudentId = cleanBeneficiaryId ?? uid;
  const productIds = Array.from(aggregatedQuantities.keys());
  const callerAdmin = await isHqOrSuperAdminActor(db, uid, claims);
  const isCallerAdminBypass = callerAdmin.isSuperAdmin || callerAdmin.isHqAdmin;

  const result = await db.runTransaction(async (tx) => {
    const orgRef = db.collection('organizations').doc(cleanSellerOrgId);
    const buyerRef = db.collection('users').doc(uid);
    const financialRef = db.collection('system_settings').doc('financial');
    const familyRef =
      cleanBeneficiaryId && cleanBeneficiaryId !== uid
        ? db.collection('family_links').doc(`${uid}_${cleanBeneficiaryId}`)
        : null;
    const couponRef = candidateCouponId
      ? db.collection('coupons').doc(candidateCouponId)
      : null;
    const productRefs = productIds.map((pid) =>
      db.collection('store_products').doc(pid)
    );

    const [
      orgSnap,
      buyerSnap,
      financialSnap,
      familySnap,
      couponSnap,
      ...productSnaps
    ] = await Promise.all([
      tx.get(orgRef),
      tx.get(buyerRef),
      tx.get(financialRef),
      familyRef ? tx.get(familyRef) : Promise.resolve(null),
      couponRef ? tx.get(couponRef) : Promise.resolve(null),
      ...productRefs.map((ref) => tx.get(ref)),
    ]);

    if (!orgSnap.exists) {
      throw new HttpsError('not-found', 'Mağaza kaydı bulunamadı.');
    }
    const orgData = orgSnap.data() ?? {};
    if (
      orgData.isDeleted === true ||
      orgData.orgType !== 'bookstore' ||
      (orgData.status !== 'active' && orgData.status !== 'trial')
    ) {
      throw new HttpsError(
        'failed-precondition',
        'Seçili kırtasiye / mağaza şu anda aktif sipariş almıyor.'
      );
    }

    if (
      cleanBeneficiaryId &&
      cleanBeneficiaryId !== uid &&
      !isCallerAdminBypass
    ) {
      const fData = familySnap?.exists ? familySnap.data() ?? {} : {};
      const kvkk = (fData.kvkkConsent ?? {}) as Record<string, unknown>;
      if (
        !familySnap?.exists ||
        fData.isDeleted === true ||
        fData.status !== 'active' ||
        kvkk.accepted !== true
      ) {
        throw new HttpsError(
          'permission-denied',
          'KVKK_CONSENT_REQUIRED: Başka bir öğrenci adına sipariş vermek için onaylı veli bağlantısı gereklidir.'
        );
      }
    }

    const buyerData = buyerSnap.exists ? buyerSnap.data() ?? {} : {};
    const targetCity =
      cleanAddress?.city ??
      (typeof buyerData.city === 'string' ? buyerData.city : '');

    let subtotalAmount = 0;
    const orderItems: Array<{
      productId: string;
      resourceId: string | null;
      title: string;
      sku: string | null;
      quantity: number;
      unitPrice: number;
      lineTotal: number;
    }> = [];
    const resourceIdsToSync = new Set<string>();
    const stockUpdates: Array<{
      ref: FirebaseFirestore.DocumentReference;
      nextStock: number;
    }> = [];

    for (let i = 0; i < productSnaps.length; i += 1) {
      const pSnap = productSnaps[i];
      const pid = productIds[i];
      const qty = aggregatedQuantities.get(pid) ?? 0;

      if (!pSnap.exists) {
        throw new HttpsError('not-found', `Ürün bulunamadı (${pid}).`);
      }
      const pData = pSnap.data() ?? {};
      if (pData.isDeleted === true || pData.isActive !== true) {
        throw new HttpsError(
          'failed-precondition',
          `"${String(pData.title ?? pid)}" ürünü şu anda satışta değil.`
        );
      }
      if (pData.sellerOrgId !== cleanSellerOrgId) {
        throw new HttpsError(
          'invalid-argument',
          'Sepet tek mağaza siparişi olmalıdır.'
        );
      }

      const currentStock =
        typeof pData.stockQuantity === 'number' ? pData.stockQuantity : 0;
      if (currentStock < qty) {
        throw new HttpsError(
          'failed-precondition',
          `INSUFFICIENT_STOCK: "${String(pData.title ?? pid)}" için yeterli stok yok (Mevcut: ${currentStock}).`
        );
      }

      if (deliveryMethod === 'cargo') {
        const productShipsAll =
          pData.shipsNationwide === true || orgData.shipsNationwide === true;
        const sellerCity =
          typeof pData.sellerCity === 'string' && pData.sellerCity.trim()
            ? pData.sellerCity
            : typeof orgData.city === 'string'
              ? orgData.city
              : '';
        if (
          !productShipsAll &&
          normalizeTr(targetCity) !== normalizeTr(sellerCity)
        ) {
          throw new HttpsError(
            'failed-precondition',
            `STORE_DOES_NOT_SHIP_TO_CITY: "${String(pData.title ?? pid)}" yalnızca ${sellerCity} şehrine gönderilmektedir.`
          );
        }
      }

      const unitPrice = roundMoney(
        typeof pData.price === 'number' && pData.price >= 0 ? pData.price : 0
      );
      const lineTotal = roundMoney(unitPrice * qty);
      subtotalAmount = roundMoney(subtotalAmount + lineTotal);

      const resId =
        typeof pData.resourceId === 'string' && pData.resourceId.trim()
          ? pData.resourceId.trim()
          : null;
      if (resId) {
        resourceIdsToSync.add(resId);
      }

      orderItems.push({
        productId: pid,
        resourceId: resId,
        title: String(pData.title ?? 'Ürün').slice(0, 200),
        sku: typeof pData.sku === 'string' ? pData.sku : null,
        quantity: qty,
        unitPrice,
        lineTotal,
      });

      stockUpdates.push({
        ref: pSnap.ref,
        nextStock: currentStock - qty,
      });
    }

    let discountAmount = 0;
    let appliedCouponCode: string | null = null;
    let couponToIncrement: {
      ref: FirebaseFirestore.DocumentReference;
      nextUsage: number;
    } | null = null;

    if (couponSnap && couponSnap.exists) {
      const cData = couponSnap.data() ?? {};
      const nowMs = Date.now();
      const startsMs =
        cData.startsAt && typeof cData.startsAt.toMillis === 'function'
          ? cData.startsAt.toMillis()
          : null;
      const endsMs =
        cData.endsAt && typeof cData.endsAt.toMillis === 'function'
          ? cData.endsAt.toMillis()
          : null;
      const maxUsage =
        typeof cData.maxUsage === 'number' ? cData.maxUsage : null;
      const currentUsage =
        typeof cData.currentUsage === 'number' ? cData.currentUsage : 0;

      if (startsMs !== null && nowMs < startsMs) {
        throw new HttpsError(
          'failed-precondition',
          'INVALID_COUPON: Kupon henüz başlamamıştır.'
        );
      }
      if (endsMs !== null && nowMs > endsMs) {
        throw new HttpsError(
          'failed-precondition',
          'INVALID_COUPON: Kuponun kullanım süresi dolmuştur.'
        );
      }
      if (maxUsage !== null && currentUsage >= maxUsage) {
        throw new HttpsError(
          'failed-precondition',
          'INVALID_COUPON: Kuponun maksimum kullanım limiti dolmuştur.'
        );
      }

      const dVal =
        typeof cData.discountValue === 'number' && cData.discountValue > 0
          ? cData.discountValue
          : 0;
      const dType = String(cData.discountType ?? 'fixed');
      if (dType === 'percentage' || dType === 'percent') {
        discountAmount = roundMoney(
          subtotalAmount * (Math.min(100, dVal) / 100)
        );
      } else {
        discountAmount = roundMoney(Math.min(subtotalAmount, dVal));
      }
      appliedCouponCode = String(cData.code ?? cleanCouponCode);
      couponToIncrement = {
        ref: couponSnap.ref,
        nextUsage: currentUsage + 1,
      };
    }

    const finCfg = (
      financialSnap.exists ? financialSnap.data()?.config ?? {} : {}
    ) as Record<string, unknown>;
    const defaultShipFee =
      typeof finCfg.storeDefaultShippingFee === 'number' &&
      finCfg.storeDefaultShippingFee >= 0
        ? finCfg.storeDefaultShippingFee
        : 49;
    const freeShipThreshold =
      typeof finCfg.storeFreeShippingThreshold === 'number' &&
      finCfg.storeFreeShippingThreshold >= 0
        ? finCfg.storeFreeShippingThreshold
        : 500;

    const discountedSubtotal = Math.max(
      0,
      roundMoney(subtotalAmount - discountAmount)
    );
    const shippingAmount =
      deliveryMethod === 'cargo' && discountedSubtotal < freeShipThreshold
        ? roundMoney(defaultShipFee)
        : 0;
    const totalAmount = roundMoney(discountedSubtotal + shippingAmount);

    // Sıfır pazaryeri komisyonu (Dijital Vitrin modeli — mağaza tüm satışı kendi tahsil eder)
    const commissionAmount = 0;

    // Sipariş doğrudan onaylandığından kitaplık senkronizasyonu istendiyse mevcut student_books dokümanlarını oku
    const missingBookSyncs: Array<{
      bookId: string;
      resourceId: string;
    }> = [];
    if (autoSyncToStudentBooks && resourceIdsToSync.size > 0) {
      const resourceList = Array.from(resourceIdsToSync);
      const bookSnaps = await Promise.all(
        resourceList.map((rid) =>
          tx.get(db.collection('student_books').doc(`${targetStudentId}_${rid}`))
        )
      );
      for (let i = 0; i < resourceList.length; i += 1) {
        if (!bookSnaps[i].exists) {
          missingBookSyncs.push({
            bookId: `${targetStudentId}_${resourceList[i]}`,
            resourceId: resourceList[i],
          });
        }
      }
    }

    // YAZMA FAZI (Tüm okumalar tamamlandı)
    const nowTs = Timestamp.now();
    const pickupCode =
      deliveryMethod === 'store_pickup' ? buildPickupCode() : null;

    for (const upd of stockUpdates) {
      tx.update(upd.ref, {
        stockQuantity: upd.nextStock,
        updatedAt: nowTs,
      });
    }

    if (couponToIncrement) {
      tx.update(couponToIncrement.ref, {
        currentUsage: couponToIncrement.nextUsage,
      });
    }

    const orderStatus = 'confirmed';
    const paymentStatus = offlinePaymentMethod;
    const paymentProvider: string | null = null;

    const orderRef = db.collection('store_orders').doc(orderId);
    tx.set(orderRef, {
      id: orderId,
      orderNumber,
      buyerUserId: uid,
      beneficiaryStudentId: cleanBeneficiaryId ?? uid,
      autoSyncToStudentBooks,
      sellerOrgId: cleanSellerOrgId,
      items: orderItems,
      subtotalAmount,
      discountAmount,
      shippingAmount,
      totalAmount,
      commissionAmount,
      couponCode: appliedCouponCode,
      deliveryMethod,
      shippingAddress: cleanAddress,
      cargoCompany:
        deliveryMethod === 'store_pickup' ? 'Mağazadan Teslim' : null,
      cargoTrackingCode: pickupCode,
      paymentProvider,
      paymentStatus,
      orderStatus,
      createdAt: nowTs,
      updatedAt: nowTs,
    });

    for (const syncItem of missingBookSyncs) {
      tx.set(db.collection('student_books').doc(syncItem.bookId), {
        id: syncItem.bookId,
        orgId: null,
        studentId: targetStudentId,
        assignedByProviderId: null,
        resourceId: syncItem.resourceId,
        completedTopicIds: [],
        solvedCountsByTopic: {},
        watchedVideoIds: [],
        completionPercentage: 0,
        sortOrder: 99,
        updatedAt: nowTs,
      });
    }

    const auditRef = db.collection('audit_logs').doc();
    tx.set(auditRef, {
      id: auditRef.id,
      orgId: cleanSellerOrgId,
      performedBy: uid,
      actionType: 'create',
      targetCollection: 'store_orders',
      targetDocId: orderId,
      changesDiff: {
        orderNumber: { from: null, to: orderNumber },
        totalAmount: { from: null, to: totalAmount },
        orderStatus: { from: null, to: orderStatus },
      },
      createdAt: nowTs,
      expiresAt: buildTtlTimestamp(180),
    });

    const ownerUid =
      typeof orgData.ownerUserId === 'string' ? orgData.ownerUserId : null;
    if (ownerUid && ownerUid !== uid) {
      const notifRef = db.collection('notifications').doc();
      tx.set(notifRef, {
        id: notifRef.id,
        userId: ownerUid,
        orgId: cleanSellerOrgId,
        notifType: 'store_order_created',
        title: 'Yeni Mağaza Siparişi',
        message: `${orderNumber} numaralı sipariş (${totalAmount.toFixed(2)} TL) oluşturuldu.`,
        actionLink: '/magaza/siparisler',
        isRead: false,
        createdAt: nowTs,
        expiresAt: buildTtlTimestamp(30),
      });
    }

    return {
      orderId,
      orderNumber,
      orderStatus,
      paymentStatus,
      requiresCheckout: false,
      commissionAmount: 0,
      pickupCode,
      subtotalAmount,
      discountAmount,
      shippingAmount,
      totalAmount,
      syncedBooksCount: missingBookSyncs.length,
    };
  });

  return result;
});

interface UpdateStoreOrderStatusPayload {
  orderId: string;
  nextStatus:
    | 'preparing'
    | 'shipped'
    | 'ready_for_pickup'
    | 'delivered'
    | 'cancelled';
  cargoCompany?: string | null;
  cargoTrackingCode?: string | null;
  cancelReason?: string | null;
}

export const updateStoreOrderStatus = onCall(
  FUNCTION_OPTIONS,
  async (request) => {
    const uid = requireAuthUid(request.auth);
    const claims = (request.auth?.token ?? {}) as Record<string, unknown>;
    const data = (request.data ?? {}) as Partial<UpdateStoreOrderStatusPayload>;

    const cleanOrderId = assertValidSegment(data.orderId, 'orderId');
    const nextStatus =
      typeof data.nextStatus === 'string' ? data.nextStatus.trim() : '';

    if (
      ![
        'preparing',
        'shipped',
        'ready_for_pickup',
        'delivered',
        'cancelled',
      ].includes(nextStatus)
    ) {
      throw new HttpsError(
        'invalid-argument',
        'Geçersiz hedef sipariş durumu.'
      );
    }

    const orderSnapPre = await db
      .collection('store_orders')
      .doc(cleanOrderId)
      .get();
    if (!orderSnapPre.exists) {
      throw new HttpsError('not-found', 'Sipariş kaydı bulunamadı.');
    }
    const preData = orderSnapPre.data() ?? {};
    const sellerOrgId =
      typeof preData.sellerOrgId === 'string' ? preData.sellerOrgId : '';
    if (!sellerOrgId) {
      throw new HttpsError('failed-precondition', 'Sipariş mağaza bilgisi eksik.');
    }

    await assertStoreAdmin(db, uid, claims, sellerOrgId);

    const cargoCompanyInput =
      typeof data.cargoCompany === 'string' && data.cargoCompany.trim()
        ? data.cargoCompany.trim().slice(0, 80)
        : null;
    const cargoTrackingInput =
      typeof data.cargoTrackingCode === 'string' && data.cargoTrackingCode.trim()
        ? data.cargoTrackingCode.trim().slice(0, 80)
        : null;

    const txResult = await db.runTransaction(async (tx) => {
      const orderRef = db.collection('store_orders').doc(cleanOrderId);
      const orderSnap = await tx.get(orderRef);
      if (!orderSnap.exists) {
        throw new HttpsError('not-found', 'Sipariş kaydı bulunamadı.');
      }

      const orderData = orderSnap.data() ?? {};
      const currentStatus = String(orderData.orderStatus ?? '');
      const allowedNext = ALLOWED_ORDER_TRANSITIONS[currentStatus] ?? [];
      if (!allowedNext.includes(nextStatus)) {
        throw new HttpsError(
          'failed-precondition',
          `ORDER_STATUS_CONFLICT: "${currentStatus}" durumundaki sipariş "${nextStatus}" durumuna geçirilemez.`
        );
      }

      const deliveryMethod = String(orderData.deliveryMethod ?? 'cargo');
      const finalCargoCompany =
        cargoCompanyInput ??
        (typeof orderData.cargoCompany === 'string'
          ? orderData.cargoCompany
          : null);
      const finalCargoTracking =
        cargoTrackingInput ??
        (typeof orderData.cargoTrackingCode === 'string'
          ? orderData.cargoTrackingCode
          : null);

      if (
        nextStatus === 'shipped' &&
        deliveryMethod === 'cargo' &&
        (!finalCargoCompany || !finalCargoTracking)
      ) {
        throw new HttpsError(
          'invalid-argument',
          'Kargoya verilen siparişler için kargo firması ve takip kodu zorunludur.'
        );
      }

      const items = Array.isArray(orderData.items)
        ? (orderData.items as Array<Record<string, unknown>>)
        : [];

      const stockRestores: Array<{
        ref: FirebaseFirestore.DocumentReference;
        nextStock: number;
      }> = [];

      if (nextStatus === 'cancelled') {
        const itemQtyMap = new Map<string, number>();
        for (const it of items) {
          const pid = typeof it.productId === 'string' ? it.productId : '';
          const qty = typeof it.quantity === 'number' ? it.quantity : 0;
          if (pid && qty > 0) {
            itemQtyMap.set(pid, (itemQtyMap.get(pid) ?? 0) + qty);
          }
        }
        const pids = Array.from(itemQtyMap.keys());
        const pSnaps = await Promise.all(
          pids.map((pid) => tx.get(db.collection('store_products').doc(pid)))
        );
        for (let i = 0; i < pids.length; i += 1) {
          const snap = pSnaps[i];
          if (snap.exists) {
            const current =
              typeof snap.data()?.stockQuantity === 'number'
                ? (snap.data()?.stockQuantity as number)
                : 0;
            stockRestores.push({
              ref: snap.ref,
              nextStock: current + (itemQtyMap.get(pids[i]) ?? 0),
            });
          }
        }
      }

      const targetStudentId =
        typeof orderData.beneficiaryStudentId === 'string' &&
        orderData.beneficiaryStudentId.trim()
          ? orderData.beneficiaryStudentId.trim()
          : typeof orderData.buyerUserId === 'string'
            ? orderData.buyerUserId
            : '';

      const missingBooks: Array<{ bookId: string; resourceId: string }> = [];
      if (
        nextStatus === 'delivered' &&
        orderData.autoSyncToStudentBooks === true &&
        targetStudentId
      ) {
        const resIds = Array.from(
          new Set(
            items
              .map((it) =>
                typeof it.resourceId === 'string' ? it.resourceId.trim() : ''
              )
              .filter(Boolean)
          )
        );
        if (resIds.length > 0) {
          const bookSnaps = await Promise.all(
            resIds.map((rid) =>
              tx.get(
                db
                  .collection('student_books')
                  .doc(`${targetStudentId}_${rid}`)
              )
            )
          );
          for (let i = 0; i < resIds.length; i += 1) {
            if (!bookSnaps[i].exists) {
              missingBooks.push({
                bookId: `${targetStudentId}_${resIds[i]}`,
                resourceId: resIds[i],
              });
            }
          }
        }
      }

      const nowTs = Timestamp.now();
      for (const restore of stockRestores) {
        tx.update(restore.ref, {
          stockQuantity: restore.nextStock,
          updatedAt: nowTs,
        });
      }

      for (const book of missingBooks) {
        tx.set(db.collection('student_books').doc(book.bookId), {
          id: book.bookId,
          orgId: null,
          studentId: targetStudentId,
          assignedByProviderId: null,
          resourceId: book.resourceId,
          completedTopicIds: [],
          solvedCountsByTopic: {},
          watchedVideoIds: [],
          completionPercentage: 0,
          sortOrder: 99,
          updatedAt: nowTs,
        });
      }

      const currentPayStatus = String(orderData.paymentStatus ?? 'pending');
      const nextPaymentStatus =
        nextStatus === 'cancelled' &&
        (currentPayStatus === 'paid' || currentPayStatus === 'sandbox_paid')
          ? 'refund_pending'
          : currentPayStatus;

      tx.update(orderRef, {
        orderStatus: nextStatus,
        paymentStatus: nextPaymentStatus,
        cargoCompany: finalCargoCompany,
        cargoTrackingCode: finalCargoTracking,
        updatedAt: nowTs,
      });

      const auditRef = db.collection('audit_logs').doc();
      tx.set(auditRef, {
        id: auditRef.id,
        orgId: sellerOrgId,
        performedBy: uid,
        actionType: 'update',
        targetCollection: 'store_orders',
        targetDocId: cleanOrderId,
        changesDiff: {
          orderStatus: { from: currentStatus, to: nextStatus },
          cargoCompany: { from: orderData.cargoCompany ?? null, to: finalCargoCompany },
          cargoTrackingCode: {
            from: orderData.cargoTrackingCode ?? null,
            to: finalCargoTracking,
          },
        },
        createdAt: nowTs,
        expiresAt: buildTtlTimestamp(180),
      });

      const buyerUid =
        typeof orderData.buyerUserId === 'string' ? orderData.buyerUserId : '';
      if (buyerUid) {
        const notifRef = db.collection('notifications').doc();
        tx.set(notifRef, {
          id: notifRef.id,
          userId: buyerUid,
          orgId: sellerOrgId,
          notifType: 'store_order_status',
          title: 'Sipariş Durumu Güncellendi',
          message: `${String(orderData.orderNumber ?? cleanOrderId)} numaralı siparişiniz "${nextStatus}" durumuna geçti.`,
          actionLink: '/ogrenci/magaza',
          isRead: false,
          createdAt: nowTs,
          expiresAt: buildTtlTimestamp(30),
        });
      }

      return {
        orderId: cleanOrderId,
        previousStatus: currentStatus,
        orderStatus: nextStatus,
        paymentStatus: nextPaymentStatus,
        syncedBooksCount: missingBooks.length,
      };
    });

    return txResult;
  }
);

export const cancelStudentOrder = onCall(FUNCTION_OPTIONS, async (request) => {
  const uid = requireAuthUid(request.auth);
  const claims = (request.auth?.token ?? {}) as Record<string, unknown>;
  const data = (request.data ?? {}) as { orderId?: unknown; reason?: unknown };

  const cleanOrderId = assertValidSegment(data.orderId, 'orderId');
  const reason =
    typeof data.reason === 'string' && data.reason.trim()
      ? data.reason.trim().slice(0, 300)
      : 'Öğrenci tarafından iptal edildi';

  const callerAdmin = await isHqOrSuperAdminActor(db, uid, claims);
  const isCallerAdminBypass = callerAdmin.isSuperAdmin || callerAdmin.isHqAdmin;

  const result = await db.runTransaction(async (tx) => {
    const orderRef = db.collection('store_orders').doc(cleanOrderId);
    const orderSnap = await tx.get(orderRef);
    if (!orderSnap.exists) {
      throw new HttpsError('not-found', 'Sipariş kaydı bulunamadı.');
    }

    const orderData = orderSnap.data() ?? {};
    const buyerUid =
      typeof orderData.buyerUserId === 'string' ? orderData.buyerUserId : '';
    if (buyerUid !== uid && !isCallerAdminBypass) {
      throw new HttpsError(
        'permission-denied',
        'Yalnızca kendi siparişinizi iptal edebilirsiniz.'
      );
    }

    const currentStatus = String(orderData.orderStatus ?? '');
    if (!['confirmed', 'pending_payment', 'paid'].includes(currentStatus)) {
      throw new HttpsError(
        'failed-precondition',
        'ORDER_STATUS_CONFLICT: Hazırlanmaya başlanan veya kargoya verilen sipariş doğrudan iptal edilemez; iade talebi açabilirsiniz.'
      );
    }

    const items = Array.isArray(orderData.items)
      ? (orderData.items as Array<Record<string, unknown>>)
      : [];
    const qtyMap = new Map<string, number>();
    for (const it of items) {
      const pid = typeof it.productId === 'string' ? it.productId : '';
      const qty = typeof it.quantity === 'number' ? it.quantity : 0;
      if (pid && qty > 0) {
        qtyMap.set(pid, (qtyMap.get(pid) ?? 0) + qty);
      }
    }

    const pids = Array.from(qtyMap.keys());
    const pSnaps = await Promise.all(
      pids.map((pid) => tx.get(db.collection('store_products').doc(pid)))
    );

    const sellerOrgId =
      typeof orderData.sellerOrgId === 'string' ? orderData.sellerOrgId : '';
    const orgSnap = sellerOrgId
      ? await tx.get(db.collection('organizations').doc(sellerOrgId))
      : null;

    const nowTs = Timestamp.now();
    for (let i = 0; i < pids.length; i += 1) {
      const pSnap = pSnaps[i];
      if (pSnap.exists) {
        const curStock =
          typeof pSnap.data()?.stockQuantity === 'number'
            ? (pSnap.data()?.stockQuantity as number)
            : 0;
        tx.update(pSnap.ref, {
          stockQuantity: curStock + (qtyMap.get(pids[i]) ?? 0),
          updatedAt: nowTs,
        });
      }
    }

    const currentPayStatus = String(orderData.paymentStatus ?? 'pending');
    const nextPaymentStatus =
      currentPayStatus === 'paid' || currentPayStatus === 'sandbox_paid'
        ? 'refund_pending'
        : currentPayStatus;

    tx.update(orderRef, {
      orderStatus: 'cancelled',
      paymentStatus: nextPaymentStatus,
      updatedAt: nowTs,
    });

    const auditRef = db.collection('audit_logs').doc();
    tx.set(auditRef, {
      id: auditRef.id,
      orgId: sellerOrgId || null,
      performedBy: uid,
      actionType: 'update',
      targetCollection: 'store_orders',
      targetDocId: cleanOrderId,
      changesDiff: {
        orderStatus: { from: currentStatus, to: 'cancelled' },
        reason: { from: null, to: reason },
      },
      createdAt: nowTs,
      expiresAt: buildTtlTimestamp(180),
    });

    const ownerUid = orgSnap?.exists
      ? (orgSnap.data()?.ownerUserId as string | undefined)
      : undefined;
    if (ownerUid) {
      const notifRef = db.collection('notifications').doc();
      tx.set(notifRef, {
        id: notifRef.id,
        userId: ownerUid,
        orgId: sellerOrgId || null,
        notifType: 'store_order_cancelled',
        title: 'Sipariş İptal Edildi',
        message: `${String(orderData.orderNumber ?? cleanOrderId)} numaralı sipariş alıcı tarafından iptal edildi.`,
        actionLink: '/magaza/siparisler',
        isRead: false,
        createdAt: nowTs,
        expiresAt: buildTtlTimestamp(30),
      });
    }

    return {
      orderId: cleanOrderId,
      orderStatus: 'cancelled' as const,
      paymentStatus: nextPaymentStatus,
    };
  });

  return result;
});

export const getPublisherBookAnalytics = onCall(
  FUNCTION_OPTIONS,
  async (request) => {
    const uid = requireAuthUid(request.auth);
    const claims = (request.auth?.token ?? {}) as Record<string, unknown>;
    const data = (request.data ?? {}) as { orgId?: unknown };

    const ctx = await assertPublisherMember(
      db,
      uid,
      claims,
      typeof data.orgId === 'string' ? data.orgId : ''
    );

    const catalogSnap = await db
      .collection('resources_catalog')
      .where('publisherOrgId', '==', ctx.orgId)
      .where('isDeleted', '==', false)
      .limit(100)
      .get();

    let verifiedCount = 0;
    let pendingCount = 0;
    let rejectedCount = 0;

    const verifiedBooks: Array<{
      resourceId: string;
      title: string;
      resourceType: string;
    }> = [];

    for (const docSnap of catalogSnap.docs) {
      const item = docSnap.data() ?? {};
      const status = String(item.verificationStatus ?? 'pending');
      if (status === 'verified') {
        verifiedCount += 1;
        if (verifiedBooks.length < 25) {
          verifiedBooks.push({
            resourceId: docSnap.id,
            title: String(item.title ?? 'Kaynak'),
            resourceType: String(item.resourceType ?? 'question_bank'),
          });
        }
      } else if (status === 'rejected') {
        rejectedCount += 1;
      } else {
        pendingCount += 1;
      }
    }

    const adoptionEntries = await Promise.all(
      verifiedBooks.map(async (book) => {
        const aggSnap = await db
          .collection('student_books')
          .where('resourceId', '==', book.resourceId)
          .count()
          .get();
        return {
          resourceId: book.resourceId,
          title: book.title,
          resourceType: book.resourceType,
          activeStudentsCount: aggSnap.data().count,
        };
      })
    );

    adoptionEntries.sort(
      (a, b) => b.activeStudentsCount - a.activeStudentsCount
    );

    const totalStudentAdoptions = adoptionEntries.reduce(
      (sum, row) => sum + row.activeStudentsCount,
      0
    );

    return {
      orgId: ctx.orgId,
      verifiedCatalogCount: verifiedCount,
      pendingCatalogCount: pendingCount,
      rejectedCatalogCount: rejectedCount,
      totalStudentAdoptions,
      books: adoptionEntries,
    };
  }
);
