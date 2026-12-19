// FILE: src/lib/services/fallback-commerce-payments.service.ts
import {
  Timestamp,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '@/lib/infra/firebase';
import { AppError } from './error.service';
import {
  assertValidSegment,
  generateRandomCode,
  hasOrgAdminRole,
  isHqAdminActor,
  requireCurrentUid,
} from './fallback-helpers';
import type {
  CancelStudentOrderInput,
  CancelStudentOrderResult,
  CreatePaymentCheckoutSessionInput,
  CreatePaymentCheckoutSessionResult,
  CreateStoreOrderInput,
  CreateStoreOrderResult,
  GetPublisherBookAnalyticsResult,
  PublisherBookAdoptionRow,
  SimulateMockPaymentWebhookInput,
  SimulateMockPaymentWebhookResult,
  UpdatePayoutAccrualStatusInput,
  UpdatePayoutAccrualStatusResult,
  UpdateStoreOrderStatusInput,
  UpdateStoreOrderStatusResult,
  ValidateCouponCodeInput,
  ValidateCouponCodeResult,
} from './functions-client.service';

export async function fallbackValidateCouponCode(
  input: ValidateCouponCodeInput
): Promise<ValidateCouponCodeResult> {
  requireCurrentUid();
  const code = input.code.trim().toUpperCase();
  const grossAmount = Math.max(0, Number(input.grossAmount ?? 0));

  if (!code) {
    return {
      valid: false,
      couponId: null,
      code: '',
      name: null,
      discountType: null,
      discountValue: 0,
      applicableTo: null,
      discountAmount: 0,
      finalAmount: grossAmount,
      reasonCode: 'INVALID_COUPON',
      message: 'Kupon kodu boş bırakılamaz.',
    };
  }

  const snap = await getDocs(
    query(
      collection(db, 'coupons'),
      where('code', '==', code),
      where('isActive', '==', true),
      limit(1)
    )
  );

  if (snap.empty) {
    return {
      valid: false,
      couponId: null,
      code,
      name: null,
      discountType: null,
      discountValue: 0,
      applicableTo: null,
      discountAmount: 0,
      finalAmount: grossAmount,
      reasonCode: 'INVALID_COUPON',
      message: 'Girilen kupon kodu geçersiz veya aktif değil.',
    };
  }

  const cDoc = snap.docs[0];
  const c = cDoc.data() as Record<string, unknown>;
  const nowMs = Date.now();
  const validUntil =
    c.validUntil instanceof Timestamp ? c.validUntil.toMillis() : null;
  if (validUntil && validUntil < nowMs) {
    return {
      valid: false,
      couponId: cDoc.id,
      code,
      name: String(c.name ?? code),
      discountType: String(c.discountType ?? 'percentage'),
      discountValue: Number(c.discountValue ?? 0),
      applicableTo: typeof c.applicableTo === 'string' ? c.applicableTo : null,
      discountAmount: 0,
      finalAmount: grossAmount,
      reasonCode: 'COUPON_EXPIRED',
      message: 'Bu kupon kodunun geçerlilik süresi dolmuştur.',
    };
  }

  const minAmount = Number(c.minCartAmount ?? 0);
  if (grossAmount > 0 && grossAmount < minAmount) {
    return {
      valid: false,
      couponId: cDoc.id,
      code,
      name: String(c.name ?? code),
      discountType: String(c.discountType ?? 'percentage'),
      discountValue: Number(c.discountValue ?? 0),
      applicableTo: typeof c.applicableTo === 'string' ? c.applicableTo : null,
      discountAmount: 0,
      finalAmount: grossAmount,
      reasonCode: 'MIN_CART_NOT_MET',
      message: `Bu kupon en az ${minAmount} TL tutarındaki işlemlerde geçerlidir.`,
    };
  }

  const discountType = String(c.discountType ?? 'percentage');
  const discountValue = Number(c.discountValue ?? 0);
  const discountAmount =
    discountType === 'fixed_amount'
      ? Math.min(grossAmount, Math.max(0, discountValue))
      : Math.min(grossAmount, Math.round((grossAmount * discountValue) / 100));

  return {
    valid: true,
    couponId: cDoc.id,
    code,
    name: String(c.name ?? code),
    discountType,
    discountValue,
    applicableTo: typeof c.applicableTo === 'string' ? c.applicableTo : null,
    discountAmount,
    finalAmount: Math.max(0, grossAmount - discountAmount),
    reasonCode: null,
    message: 'Kupon başarıyla doğrulandı.',
  };
}

export async function fallbackCreateStoreOrder(
  input: CreateStoreOrderInput
): Promise<CreateStoreOrderResult> {
  const buyerUserId = requireCurrentUid();
  const sellerOrgId = assertValidSegment(input.sellerOrgId, 'sellerOrgId');

  if (!input.items || input.items.length === 0) {
    throw new AppError(
      'INVALID_ARGUMENT',
      'Sipariş oluşturmak için sepetinizde en az 1 ürün bulunmalıdır.',
      'warning'
    );
  }

  let subtotalAmount = 0;
  const orderItems: Array<{
    productId: string;
    title: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
    resourceId: string | null;
  }> = [];
  const stockUpdates: Array<{
    productId: string;
    nextStock: number;
  }> = [];

  for (const item of input.items) {
    const productId = assertValidSegment(item.productId, 'productId');
    const qty = Math.max(1, Math.floor(Number(item.quantity ?? 1)));
    const prodSnap = await getDoc(doc(db, 'store_products', productId));
    if (!prodSnap.exists()) {
      throw new AppError('NOT_FOUND', 'Sepetteki ürünlerden biri bulunamadı.', 'warning');
    }
    const p = prodSnap.data() as Record<string, unknown>;
    const currentStock = Number(p.stockQuantity ?? 0);
    if (currentStock < qty) {
      throw new AppError(
        'INSUFFICIENT_STOCK',
        `${String(p.title ?? 'Ürün')} için yeterli stok bulunmamaktadır.`,
        'warning'
      );
    }
    const unitPrice = Number(p.salePrice ?? p.price ?? 0);
    const lineTotal = unitPrice * qty;
    subtotalAmount += lineTotal;
    orderItems.push({
      productId,
      title: String(p.title ?? 'Ürün'),
      quantity: qty,
      unitPrice,
      lineTotal,
      resourceId: typeof p.resourceId === 'string' ? p.resourceId : null,
    });
    stockUpdates.push({
      productId,
      nextStock: Math.max(0, currentStock - qty),
    });
  }

  let discountAmount = 0;
  if (input.couponCode?.trim()) {
    const couponCheck = await fallbackValidateCouponCode({
      code: input.couponCode,
      applicableTo: 'store',
      orgId: sellerOrgId,
      grossAmount: subtotalAmount,
    });
    if (couponCheck.valid) {
      discountAmount = couponCheck.discountAmount;
    }
  }

  const shippingAmount = input.deliveryMethod === 'cargo' ? 0 : 0;
  const totalAmount = Math.max(0, subtotalAmount - discountAmount + shippingAmount);
  const paymentStatus =
    input.offlinePaymentMethod ??
    (input.deliveryMethod === 'store_pickup' ? 'pay_at_store' : 'pay_on_delivery');
  const pickupCode =
    input.deliveryMethod === 'store_pickup' ? generateRandomCode('PKP-', 6) : null;
  const orderNumber = generateRandomCode('ORD-', 8);
  const now = Timestamp.now();

  const orderRef = doc(collection(db, 'store_orders'));
  await setDoc(orderRef, {
    id: orderRef.id,
    orderNumber,
    sellerOrgId,
    buyerUserId,
    beneficiaryStudentId: input.beneficiaryStudentId ?? buyerUserId,
    items: orderItems,
    deliveryMethod: input.deliveryMethod,
    shippingAddress: input.shippingAddress ?? null,
    pickupCode,
    subtotalAmount,
    discountAmount,
    shippingAmount,
    totalAmount,
    commissionAmount: 0,
    couponCode: input.couponCode?.trim().toUpperCase() || null,
    paymentStatus,
    status: 'pending',
    cargoCompany: null,
    cargoTrackingCode: null,
    createdAt: now,
    updatedAt: now,
  });

  for (const upd of stockUpdates) {
    await updateDoc(doc(db, 'store_products', upd.productId), {
      stockQuantity: upd.nextStock,
      updatedAt: now,
    }).catch(() => undefined);
  }

  return {
    orderId: orderRef.id,
    orderNumber,
    orderStatus: 'pending',
    paymentStatus,
    requiresCheckout: false,
    commissionAmount: 0,
    pickupCode,
    subtotalAmount,
    discountAmount,
    shippingAmount,
    totalAmount,
    syncedBooksCount: 0,
  };
}

export async function fallbackUpdateStoreOrderStatus(
  input: UpdateStoreOrderStatusInput
): Promise<UpdateStoreOrderStatusResult> {
  const actorUid = requireCurrentUid();
  const orderId = assertValidSegment(input.orderId, 'orderId');
  const orderRef = doc(db, 'store_orders', orderId);
  const snap = await getDoc(orderRef);
  if (!snap.exists()) {
    throw new AppError('NOT_FOUND', 'Sipariş kaydı bulunamadı.', 'warning');
  }
  const data = snap.data() as Record<string, unknown>;
  const sellerOrgId = String(data.sellerOrgId ?? '');
  const allowed = await hasOrgAdminRole(actorUid, sellerOrgId, [
    'store_admin',
    'institution_admin',
  ]);
  if (!allowed) {
    throw new AppError(
      'STORE_ADMIN_REQUIRED',
      'Bu işlem için aktif Mağaza Yöneticisi yetkisi gereklidir.',
      'warning'
    );
  }

  const previousStatus = String(data.status ?? 'pending');
  const paymentStatus = String(data.paymentStatus ?? 'pay_on_delivery');

  await updateDoc(orderRef, {
    status: input.nextStatus,
    ...(input.cargoCompany !== undefined
      ? { cargoCompany: input.cargoCompany }
      : {}),
    ...(input.cargoTrackingCode !== undefined
      ? { cargoTrackingCode: input.cargoTrackingCode }
      : {}),
    ...(input.cancelReason !== undefined
      ? { cancelReason: input.cancelReason }
      : {}),
    updatedAt: Timestamp.now(),
  });

  return {
    orderId,
    previousStatus,
    orderStatus: input.nextStatus,
    paymentStatus,
    syncedBooksCount: 0,
  };
}

export async function fallbackCancelStudentOrder(
  input: CancelStudentOrderInput
): Promise<CancelStudentOrderResult> {
  const actorUid = requireCurrentUid();
  const orderId = assertValidSegment(input.orderId, 'orderId');
  const orderRef = doc(db, 'store_orders', orderId);
  const snap = await getDoc(orderRef);
  if (!snap.exists()) {
    throw new AppError('NOT_FOUND', 'Sipariş bulunamadı.', 'warning');
  }
  const data = snap.data() as Record<string, unknown>;
  if (data.buyerUserId !== actorUid && !(await isHqAdminActor(actorUid))) {
    throw new AppError(
      'PERMISSION_DENIED',
      'Yalnızca kendi siparişinizi iptal edebilirsiniz.',
      'warning'
    );
  }
  const status = String(data.status ?? 'pending');
  if (status !== 'pending' && status !== 'confirmed') {
    throw new AppError(
      'ORDER_STATUS_CONFLICT',
      'Kargoya verilmiş veya tamamlanmış siparişler iptal edilemez.',
      'warning'
    );
  }

  await updateDoc(orderRef, {
    status: 'cancelled',
    updatedAt: Timestamp.now(),
  });

  return {
    orderId,
    orderStatus: 'cancelled',
    paymentStatus: String(data.paymentStatus ?? 'pay_on_delivery'),
  };
}

export async function fallbackGetPublisherBookAnalytics(
  orgId: string
): Promise<GetPublisherBookAnalyticsResult> {
  const actorUid = requireCurrentUid();
  const cleanOrgId = assertValidSegment(orgId, 'orgId');
  const allowed = await hasOrgAdminRole(actorUid, cleanOrgId, [
    'publisher',
    'institution_admin',
  ]);
  if (!allowed) {
    throw new AppError(
      'PUBLISHER_ROLE_REQUIRED',
      'Bu analitik ekranı için aktif Yayıncı (Publisher) yetkisi gereklidir.',
      'warning'
    );
  }

  const snap = await getDocs(
    query(
      collection(db, 'resources_catalog'),
      where('publisherOrgId', '==', cleanOrgId),
      limit(150)
    )
  );

  let verifiedCatalogCount = 0;
  let pendingCatalogCount = 0;
  let rejectedCatalogCount = 0;
  let totalStudentAdoptions = 0;
  const books: PublisherBookAdoptionRow[] = [];

  for (const d of snap.docs) {
    const r = d.data() as Record<string, unknown>;
    const approval = String(r.approvalStatus ?? 'pending');
    if (approval === 'approved' || approval === 'verified') {
      verifiedCatalogCount += 1;
    } else if (approval === 'rejected') {
      rejectedCatalogCount += 1;
    } else {
      pendingCatalogCount += 1;
    }
    const activeStudentsCount = Number(r.activeStudentsCount ?? 0);
    totalStudentAdoptions += activeStudentsCount;
    books.push({
      resourceId: d.id,
      title: String(r.title ?? 'Kaynak'),
      resourceType: String(r.resourceType ?? 'book'),
      activeStudentsCount,
    });
  }

  return {
    orgId: cleanOrgId,
    verifiedCatalogCount,
    pendingCatalogCount,
    rejectedCatalogCount,
    totalStudentAdoptions,
    books,
  };
}

export async function fallbackCreatePaymentCheckoutSession(
  input: CreatePaymentCheckoutSessionInput
): Promise<CreatePaymentCheckoutSessionResult> {
  requireCurrentUid();
  const grossAmount = Math.max(0, Number(input.amount ?? 0));
  let discountAmount = 0;
  let appliedCouponCode: string | null = null;

  if (input.couponCode?.trim()) {
    const check = await fallbackValidateCouponCode({
      code: input.couponCode,
      applicableTo: input.paymentType,
      grossAmount,
    });
    if (check.valid) {
      discountAmount = check.discountAmount;
      appliedCouponCode = check.code;
    }
  }

  const finalAmount = Math.max(0, grossAmount - discountAmount);
  const merchantOid = generateRandomCode('FOCPAY', 10);

  return {
    merchantOid,
    paymentType: input.paymentType,
    provider: input.provider ?? 'emulator_mock',
    gatewayMode: 'emulator_mock',
    token: `mock_tok_${merchantOid}`,
    iframeUrl: null,
    redirectUrl: null,
    grossAmount,
    discountAmount,
    finalAmount,
    appliedCouponCode,
    currency: 'TRY',
  };
}

export async function fallbackSimulateMockPaymentWebhook(
  input: SimulateMockPaymentWebhookInput
): Promise<SimulateMockPaymentWebhookResult> {
  requireCurrentUid();
  return {
    merchantOid: input.merchantOid,
    paymentType: 'wallet_topup',
    status: input.outcome,
    alreadyProcessed: false,
    fulfillment: {
      mode: 'client_sandbox_preview',
      message:
        input.outcome === 'paid'
          ? 'Test ödeme onayı kaydedildi. Canlı tahsilat için PayTR/iyzico sunucu webhook entegrasyonu gereklidir.'
          : 'Test ödeme başarısız olarak işaretlendi.',
    },
  };
}

export async function fallbackUpdatePayoutAccrualStatus(
  input: UpdatePayoutAccrualStatusInput
): Promise<UpdatePayoutAccrualStatusResult> {
  const actorUid = requireCurrentUid();
  if (!(await isHqAdminActor(actorUid))) {
    throw new AppError(
      'PERMISSION_DENIED',
      'Bu işlem yalnızca HQ / Süper Admin tarafından yapılabilir.',
      'warning'
    );
  }

  const accrualId = assertValidSegment(input.accrualId, 'accrualId');
  const accrualRef = doc(db, 'payout_accruals', accrualId);
  const snap = await getDoc(accrualRef);
  if (!snap.exists()) {
    throw new AppError('NOT_FOUND', 'Kayıt bulunamadı.', 'warning');
  }

  const previousStatus = String(
    (snap.data() as Record<string, unknown>).payoutStatus ?? 'pending'
  );
  const now = Timestamp.now();
  const paidAtIso =
    input.nextStatus === 'paid' ? now.toDate().toISOString() : null;

  await updateDoc(accrualRef, {
    payoutStatus: input.nextStatus,
    bankReferenceNo: input.bankReferenceNo?.trim() || null,
    adminNote: input.adminNote?.trim() || null,
    ...(input.nextStatus === 'paid' ? { paidAt: now } : {}),
    updatedAt: now,
  });

  return {
    accrualId,
    previousStatus,
    payoutStatus: input.nextStatus,
    paidAtIso,
  };
}
