"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ZERO_THIRD_PARTY_COMMISSION_RATE = exports.FIRST_PARTY_PAYMENT_TYPES = void 0;
exports.isFirstPartyCheckoutPaymentType = isFirstPartyCheckoutPaymentType;
exports.roundCurrency = roundCurrency;
exports.buildPaytrCallbackHash = buildPaytrCallbackHash;
exports.verifyPaytrWebhookHash = verifyPaytrWebhookHash;
exports.buildIyzicoSignatureBase64 = buildIyzicoSignatureBase64;
exports.buildIyzicoAuthorizationHeader = buildIyzicoAuthorizationHeader;
exports.verifyIyzicoWebhookSignature = verifyIyzicoWebhookSignature;
exports.calculateCouponDiscount = calculateCouponDiscount;
exports.calculatePlatformCommissionAndNetPayout = calculatePlatformCommissionAndNetPayout;
// FILE: functions/src/payments/payment-math.ts
const node_crypto_1 = require("node:crypto");
exports.FIRST_PARTY_PAYMENT_TYPES = [
    'wallet_topup',
    'b2b_subscription_invoice',
    'platform_online_course',
    'platform_event',
];
exports.ZERO_THIRD_PARTY_COMMISSION_RATE = 0;
function isFirstPartyCheckoutPaymentType(value) {
    return exports.FIRST_PARTY_PAYMENT_TYPES.includes(value);
}
function roundCurrency(value) {
    if (!Number.isFinite(value)) {
        return 0;
    }
    return Math.round((value + Number.EPSILON) * 100) / 100;
}
function buildPaytrCallbackHash(params) {
    const payload = `${params.merchantOid}${params.merchantSalt}${params.status}${params.totalAmount}`;
    return (0, node_crypto_1.createHmac)('sha256', params.merchantKey)
        .update(payload, 'utf8')
        .digest('base64');
}
function verifyPaytrWebhookHash(params) {
    if (!params.merchantOid ||
        !params.status ||
        !params.totalAmount ||
        !params.hash ||
        !params.merchantKey ||
        !params.merchantSalt) {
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
    return (0, node_crypto_1.timingSafeEqual)(expectedBuf, receivedBuf);
}
function buildIyzicoSignatureBase64(rawPayload, secretKey) {
    return (0, node_crypto_1.createHmac)('sha256', secretKey)
        .update(rawPayload, 'utf8')
        .digest('base64');
}
function buildIyzicoAuthorizationHeader(params) {
    const payload = `${params.randomKey}${params.uriPath}${params.requestBody}`;
    const signature = (0, node_crypto_1.createHmac)('sha256', params.secretKey)
        .update(payload, 'utf8')
        .digest('hex');
    const authString = `apiKey:${params.apiKey}&randomKey:${params.randomKey}&signature:${signature}`;
    return `IYZWSv2 ${Buffer.from(authString, 'utf8').toString('base64')}`;
}
function verifyIyzicoWebhookSignature(params) {
    const cleanHeader = params.signatureHeader.trim();
    if (!params.rawPayload || !cleanHeader || !params.secretKey) {
        return false;
    }
    const expectedBase64 = (0, node_crypto_1.createHmac)('sha256', params.secretKey)
        .update(params.rawPayload, 'utf8')
        .digest('base64');
    const expectedHex = (0, node_crypto_1.createHmac)('sha256', params.secretKey)
        .update(params.rawPayload, 'utf8')
        .digest('hex');
    const receivedBuf = Buffer.from(cleanHeader, 'utf8');
    const base64Buf = Buffer.from(expectedBase64, 'utf8');
    if (receivedBuf.length === base64Buf.length &&
        (0, node_crypto_1.timingSafeEqual)(receivedBuf, base64Buf)) {
        return true;
    }
    const hexBuf = Buffer.from(expectedHex, 'utf8');
    if (receivedBuf.length === hexBuf.length &&
        (0, node_crypto_1.timingSafeEqual)(receivedBuf, hexBuf)) {
        return true;
    }
    return false;
}
function calculateCouponDiscount(input) {
    const safeGross = Math.max(0, roundCurrency(input.grossAmount));
    const safeValue = Math.max(0, Number(input.discountValue) || 0);
    if (typeof input.minOrderAmount === 'number' &&
        input.minOrderAmount > 0 &&
        safeGross < input.minOrderAmount) {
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
    }
    else {
        discountAmount = roundCurrency(Math.min(safeGross, safeValue));
    }
    if (typeof input.maxDiscountAmount === 'number' &&
        input.maxDiscountAmount > 0 &&
        discountAmount > input.maxDiscountAmount) {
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
function calculatePlatformCommissionAndNetPayout(input) {
    const grossAmount = Math.max(0, roundCurrency(input.grossAmount));
    if (input.isWalletTopup) {
        return {
            grossAmount,
            commissionRatePercent: 0,
            platformCommission: 0,
            netPayableAmount: grossAmount,
        };
    }
    const clampedRate = Math.max(0, Math.min(50, Number(input.commissionRatePercent) || 0));
    const platformCommission = roundCurrency(grossAmount * (clampedRate / 100));
    const netPayableAmount = roundCurrency(Math.max(0, grossAmount - platformCommission));
    return {
        grossAmount,
        commissionRatePercent: clampedRate,
        platformCommission,
        netPayableAmount,
    };
}
//# sourceMappingURL=payment-math.js.map