// FILE: src/lib/utils/commerce-calc.ts
import type { OrderDeliveryMethod } from '@/lib/types/constants';
import type {
  CouponDoc,
  OrderItem,
  PayoutAccrualDoc,
  StoreProductDoc,
} from '@/lib/types/domains/commerce';
import type { OrganizationDoc as IdentityOrgDoc } from '@/lib/types/domains/identity';

const TR_LOWER_MAP: Record<string, string> = {
  İ: 'i',
  I: 'ı',
  Ş: 'ş',
  Ğ: 'ğ',
  Ü: 'ü',
  Ö: 'ö',
  Ç: 'ç',
};

export function normalizeTurkishText(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .trim()
    .split('')
    .map((ch) => TR_LOWER_MAP[ch] ?? ch)
    .join('')
    .toLowerCase();
}

export function roundCommerceMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatOrderCurrency(
  amount: number | null | undefined,
  currency = 'TRY'
): string {
  const safe = typeof amount === 'number' && Number.isFinite(amount) ? amount : 0;
  try {
    return new Intl.NumberFormat('tr-TR', {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(safe);
  } catch {
    return `${safe.toFixed(2)} TL`;
  }
}

export function calculateDiscountPercent(
  price: number,
  compareAtPrice: number | null | undefined
): number {
  if (
    typeof compareAtPrice !== 'number' ||
    !Number.isFinite(compareAtPrice) ||
    compareAtPrice <= 0 ||
    compareAtPrice <= price ||
    price < 0
  ) {
    return 0;
  }
  return Math.min(
    95,
    Math.max(1, Math.round(((compareAtPrice - price) / compareAtPrice) * 100))
  );
}

export function canDeliverToCity(
  product: Pick<StoreProductDoc, 'sellerCity' | 'shipsNationwide' | 'category'>,
  org: Pick<IdentityOrgDoc, 'city' | 'shipsNationwide'> | null | undefined,
  buyerCity: string | null | undefined
): boolean {
  if (product.category === 'digital_product') return true;
  if (product.shipsNationwide || org?.shipsNationwide) return true;
  const cleanBuyer = normalizeTurkishText(buyerCity);
  if (!cleanBuyer) return true;
  const sellerCity = normalizeTurkishText(product.sellerCity || org?.city);
  if (!sellerCity) return true;
  return sellerCity === cleanBuyer;
}

export function isCriticalStock(
  stockQuantity: number,
  criticalThreshold: number
): boolean {
  return stockQuantity <= Math.max(0, criticalThreshold);
}

export interface OrderPricingPreviewInput {
  items: ReadonlyArray<Pick<OrderItem, 'unitPrice' | 'quantity'>>;
  coupon?: Pick<CouponDoc, 'discountType' | 'discountValue' | 'isActive'> | null;
  deliveryMethod: OrderDeliveryMethod;
  defaultShippingFee?: number;
  freeShippingThreshold?: number;
}

export interface OrderPricingPreviewResult {
  subtotalAmount: number;
  discountAmount: number;
  shippingAmount: number;
  totalAmount: number;
  freeShippingRemaining: number;
}

export function calculateOrderPricing(
  input: OrderPricingPreviewInput
): OrderPricingPreviewResult {
  const defaultShippingFee =
    typeof input.defaultShippingFee === 'number' &&
    input.defaultShippingFee >= 0
      ? input.defaultShippingFee
      : 49;
  const freeShippingThreshold =
    typeof input.freeShippingThreshold === 'number' &&
    input.freeShippingThreshold >= 0
      ? input.freeShippingThreshold
      : 500;

  let subtotalAmount = 0;
  for (const item of input.items) {
    const qty = Math.max(0, Math.round(item.quantity));
    const unit = Math.max(0, item.unitPrice);
    subtotalAmount = roundCommerceMoney(subtotalAmount + unit * qty);
  }

  let discountAmount = 0;
  if (input.coupon && input.coupon.isActive && input.coupon.discountValue > 0) {
    if (
      input.coupon.discountType === 'percentage' ||
      input.coupon.discountType === 'percent'
    ) {
      discountAmount = roundCommerceMoney(
        subtotalAmount * (Math.min(100, input.coupon.discountValue) / 100)
      );
    } else {
      discountAmount = roundCommerceMoney(
        Math.min(subtotalAmount, input.coupon.discountValue)
      );
    }
  }

  const discountedSubtotal = Math.max(
    0,
    roundCommerceMoney(subtotalAmount - discountAmount)
  );
  const shippingAmount =
    input.deliveryMethod === 'cargo' &&
    discountedSubtotal > 0 &&
    discountedSubtotal < freeShippingThreshold
      ? roundCommerceMoney(defaultShippingFee)
      : 0;
  const totalAmount = roundCommerceMoney(discountedSubtotal + shippingAmount);
  const freeShippingRemaining =
    input.deliveryMethod === 'cargo' && discountedSubtotal < freeShippingThreshold
      ? roundCommerceMoney(freeShippingThreshold - discountedSubtotal)
      : 0;

  return {
    subtotalAmount,
    discountAmount,
    shippingAmount,
    totalAmount,
    freeShippingRemaining,
  };
}

export type StoreOrderNextAction =
  | 'preparing'
  | 'shipped'
  | 'delivered'
  | 'cancelled';

export function getNextOrderStatuses(
  currentStatus: string,
  deliveryMethod: string
): StoreOrderNextAction[] {
  if (currentStatus === 'pending_payment') {
    return ['cancelled'];
  }
  if (currentStatus === 'paid') {
    return ['preparing', 'cancelled'];
  }
  if (currentStatus === 'preparing') {
    if (deliveryMethod === 'cargo') {
      return ['shipped', 'delivered', 'cancelled'];
    }
    return ['delivered', 'cancelled'];
  }
  if (currentStatus === 'shipped') {
    return ['delivered'];
  }
  return [];
}

export interface RoyaltyBreakdownSummary {
  totalGross: number;
  totalCommission: number;
  totalNet: number;
  paidNet: number;
  pendingNet: number;
}

export function calculateRoyaltyTotals(
  accruals: ReadonlyArray<
    Pick<
      PayoutAccrualDoc,
      'grossAmount' | 'platformCommission' | 'netPayableAmount' | 'payoutStatus'
    >
  >
): RoyaltyBreakdownSummary {
  let totalGross = 0;
  let totalCommission = 0;
  let totalNet = 0;
  let paidNet = 0;
  let pendingNet = 0;

  for (const row of accruals) {
    totalGross = roundCommerceMoney(totalGross + (row.grossAmount || 0));
    totalCommission = roundCommerceMoney(
      totalCommission + (row.platformCommission || 0)
    );
    const net = row.netPayableAmount || 0;
    totalNet = roundCommerceMoney(totalNet + net);
    if (row.payoutStatus === 'paid' || row.payoutStatus === 'settled') {
      paidNet = roundCommerceMoney(paidNet + net);
    } else {
      pendingNet = roundCommerceMoney(pendingNet + net);
    }
  }

  return {
    totalGross,
    totalCommission,
    totalNet,
    paidNet,
    pendingNet,
  };
}

function sanitizeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  const escaped = neutralized.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function buildCsvWithBom(
  headers: readonly string[],
  rows: ReadonlyArray<ReadonlyArray<unknown>>
): string {
  const lines = [
    headers.map((h) => sanitizeCsvCell(h)).join(','),
    ...rows.map((r) => r.map((cell) => sanitizeCsvCell(cell)).join(',')),
  ];
  return `\uFEFF${lines.join('\r\n')}`;
}
