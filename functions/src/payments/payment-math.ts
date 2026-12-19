// FILE: functions/src/payments/payment-math.ts
import { createHmac, timingSafeEqual } from 'node:crypto';

export type FirstPartyCheckoutPaymentType =
  | 'wallet_topup'
  | 'b2b_subscription_invoice'
  | 'platform_online_course'
  | 'platform_event';

export const FIRST_PARTY_PAYMENT_TYPES: readonly FirstPartyCheckoutPaymentType[] = [
  'wallet_topup',
  'b2b_subscription_invoice',
  'platform_online_course',
  'platform_event',
] as const;

export const ZERO_THIRD_PARTY_COMMISSION_RATE = 0;

export function isFirstPartyCheckoutPaymentType(
  value: string
): value is FirstPartyCheckoutPaymentType {
  return (FIRST_PARTY_PAYMENT_TYPES as readonly string[]).includes(value);
}

export function roundCurrency(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export interface PaytrHashParams {
  merchantOid: string;
  status: string;
  totalAmount: string;
  merchantKey: string;
  merchantSalt: string;
}

export function buildPaytrCallbackHash(params: PaytrHashParams): string {
  const payload = `${params.merchantOid}${params.merchantSalt}${params.status}${params.totalAmount}`;
  return createHmac('sha256', params.merchantKey)
    .update(payload, 'utf8')
    .digest('base64');
}

export interface VerifyPaytrWebhookHashParams extends PaytrHashParams {
  hash: string;
}

export function verifyPaytrWebhookHash(
  params: VerifyPaytrWebhookHashParams
): boolean {
  if (
    !params.merchantOid ||
    !params.status ||
    !params.totalAmount ||
    !params.hash ||
    !params.merchantKey ||
    !params.merchantSalt
  ) {
    return false;
  }

  const expected = buildPaytrCallbackHash({
    merchantOid: params.merchantOid,
    status: params.status,
    totalAmount: params.totalAmount,
    merchantKey: params.merchantKey,
    merchantSalt: params.merchantSalt,
  });

  const expectedBuf = Buffer.from(expected, 'utf8');
  const receivedBuf = Buffer.from(params.hash.trim(), 'utf8');
  if (expectedBuf.length !== receivedBuf.length) {
    return false;
  }
  return timingSafeEqual(expectedBuf, receivedBuf);
}

export interface VerifyIyzicoWebhookSignatureParams {
  rawPayload: string;
  signatureHeader: string;
  secretKey: string;
}

export function buildIyzicoSignatureBase64(
  rawPayload: string,
  secretKey: string
): string {
  return createHmac('sha256', secretKey)
    .update(rawPayload, 'utf8')
    .digest('base64');
}

export interface BuildIyzicoAuthHeaderParams {
  apiKey: string;
  secretKey: string;
  randomKey: string;
  uriPath: string;
  requestBody: string;
}

export function buildIyzicoAuthorizationHeader(
  params: BuildIyzicoAuthHeaderParams
): string {
  const payload = `${params.randomKey}${params.uriPath}${params.requestBody}`;
  const signature = createHmac('sha256', params.secretKey)
    .update(payload, 'utf8')
    .digest('hex');
  const authString = `apiKey:${params.apiKey}&randomKey:${params.randomKey}&signature:${signature}`;
  return `IYZWSv2 ${Buffer.from(authString, 'utf8').toString('base64')}`;
}

export function verifyIyzicoWebhookSignature(
  params: VerifyIyzicoWebhookSignatureParams
): boolean {
  const cleanHeader = params.signatureHeader.trim();
  if (!params.rawPayload || !cleanHeader || !params.secretKey) {
    return false;
  }

  const expectedBase64 = createHmac('sha256', params.secretKey)
    .update(params.rawPayload, 'utf8')
    .digest('base64');
  const expectedHex = createHmac('sha256', params.secretKey)
    .update(params.rawPayload, 'utf8')
    .digest('hex');

  const receivedBuf = Buffer.from(cleanHeader, 'utf8');

  const base64Buf = Buffer.from(expectedBase64, 'utf8');
  if (
    receivedBuf.length === base64Buf.length &&
    timingSafeEqual(receivedBuf, base64Buf)
  ) {
    return true;
  }

  const hexBuf = Buffer.from(expectedHex, 'utf8');
  if (
    receivedBuf.length === hexBuf.length &&
    timingSafeEqual(receivedBuf, hexBuf)
  ) {
    return true;
  }

  return false;
}

export interface CalculateCouponDiscountInput {
  grossAmount: number;
  discountType: string;
  discountValue: number;
  maxDiscountAmount?: number | null;
  minOrderAmount?: number | null;
}

export interface CalculateCouponDiscountResult {
  eligible: boolean;
  discountAmount: number;
  finalAmount: number;
  reasonCode?: string;
}

export function calculateCouponDiscount(
  input: CalculateCouponDiscountInput
): CalculateCouponDiscountResult {
  const safeGross = Math.max(0, roundCurrency(input.grossAmount));
  const safeValue = Math.max(0, Number(input.discountValue) || 0);

  if (
    typeof input.minOrderAmount === 'number' &&
    input.minOrderAmount > 0 &&
    safeGross < input.minOrderAmount
  ) {
    return {
      eligible: false,
      discountAmount: 0,
      finalAmount: safeGross,
      reasonCode: 'MIN_ORDER_AMOUNT_NOT_MET',
    };
  }

  if (safeGross <= 0 || safeValue <= 0) {
    return {
      eligible: true,
      discountAmount: 0,
      finalAmount: safeGross,
    };
  }

  let discountAmount = 0;
  const normalizedType = input.discountType.trim().toLowerCase();
  if (normalizedType === 'percentage' || normalizedType === 'percent') {
    const pct = Math.min(100, safeValue);
    discountAmount = roundCurrency(safeGross * (pct / 100));
  } else {
    discountAmount = roundCurrency(Math.min(safeGross, safeValue));
  }

  if (
    typeof input.maxDiscountAmount === 'number' &&
    input.maxDiscountAmount > 0 &&
    discountAmount > input.maxDiscountAmount
  ) {
    discountAmount = roundCurrency(Math.min(safeGross, input.maxDiscountAmount));
  }

  discountAmount = roundCurrency(Math.min(safeGross, discountAmount));
  const finalAmount = roundCurrency(Math.max(0, safeGross - discountAmount));

  return {
    eligible: true,
    discountAmount,
    finalAmount,
  };
}

export interface CalculateCommissionInput {
  grossAmount: number;
  commissionRatePercent: number;
  isWalletTopup?: boolean;
}

export interface CalculateCommissionResult {
  grossAmount: number;
  commissionRatePercent: number;
  platformCommission: number;
  netPayableAmount: number;
}

export function calculatePlatformCommissionAndNetPayout(
  input: CalculateCommissionInput
): CalculateCommissionResult {
  const grossAmount = Math.max(0, roundCurrency(input.grossAmount));

  if (input.isWalletTopup) {
    return {
      grossAmount,
      commissionRatePercent: 0,
      platformCommission: 0,
      netPayableAmount: grossAmount,
    };
  }

  const clampedRate = Math.max(
    0,
    Math.min(50, Number(input.commissionRatePercent) || 0)
  );
  const platformCommission = roundCurrency(grossAmount * (clampedRate / 100));
  const netPayableAmount = roundCurrency(
    Math.max(0, grossAmount - platformCommission)
  );

  return {
    grossAmount,
    commissionRatePercent: clampedRate,
    platformCommission,
    netPayableAmount,
  };
}
