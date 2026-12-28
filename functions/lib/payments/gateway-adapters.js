"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.EmulatorMockGatewayAdapter = exports.PaytrGatewayAdapter = void 0;
exports.isFunctionsEmulatorRuntime = isFunctionsEmulatorRuntime;
exports.getConfiguredPaytrCredentials = getConfiguredPaytrCredentials;
exports.resolveGatewayAdapter = resolveGatewayAdapter;
// FILE: functions/src/payments/gateway-adapters.ts
const node_crypto_1 = require("node:crypto");
const https_1 = require("firebase-functions/v2/https");
const server_secrets_js_1 = require("../config/server-secrets.js");
function isFunctionsEmulatorRuntime() {
    return (process.env.FUNCTIONS_EMULATOR === 'true' ||
        Boolean(process.env.FIREBASE_EMULATOR_HUB));
}
function getConfiguredPaytrCredentials() {
    const merchantId = (0, server_secrets_js_1.getServerSecret)('PAYTR_MERCHANT_ID') ?? '';
    const merchantKey = (0, server_secrets_js_1.getServerSecret)('PAYTR_MERCHANT_KEY') ?? '';
    const merchantSalt = (0, server_secrets_js_1.getServerSecret)('PAYTR_MERCHANT_SALT') ?? '';
    if (!merchantId || !merchantKey || !merchantSalt) {
        throw new https_1.HttpsError('failed-precondition', 'PAYMENT_GATEWAY_NOT_CONFIGURED: PayTR ödeme gizli anahtarları tanımlı değil.');
    }
    return { merchantId, merchantKey, merchantSalt };
}
class PaytrGatewayAdapter {
    provider = 'paytr';
    async createSession(input) {
        const { merchantId, merchantKey, merchantSalt } = getConfiguredPaytrCredentials();
        const paymentAmountKurus = String(Math.round(input.amountTry * 100));
        const userBasket = Buffer.from(JSON.stringify([[input.title.slice(0, 64), input.amountTry.toFixed(2), 1]]), 'utf8').toString('base64');
        const noInstallment = '0';
        const maxInstallment = '12';
        const currency = 'TL';
        const testMode = isFunctionsEmulatorRuntime() ? '1' : '0';
        const hashStr = `${merchantId}${input.userIp}${input.merchantOid}${input.userEmail}` +
            `${paymentAmountKurus}${userBasket}${noInstallment}${maxInstallment}${currency}${testMode}`;
        const paytrToken = (0, node_crypto_1.createHmac)('sha256', merchantKey)
            .update(`${hashStr}${merchantSalt}`, 'utf8')
            .digest('base64');
        const form = new URLSearchParams({
            merchant_id: merchantId,
            user_ip: input.userIp,
            merchant_oid: input.merchantOid,
            email: input.userEmail,
            payment_amount: paymentAmountKurus,
            paytr_token: paytrToken,
            user_basket: userBasket,
            debug_on: testMode,
            no_installment: noInstallment,
            max_installment: maxInstallment,
            user_name: input.userName,
            user_address: 'Türkiye',
            user_phone: input.userPhone || '05000000000',
            merchant_ok_url: input.successUrl,
            merchant_fail_url: input.failUrl,
            timeout_limit: '30',
            currency,
            test_mode: testMode,
        });
        const response = await fetch('https://www.paytr.com/odeme/api/get-token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: form.toString(),
            signal: AbortSignal.timeout(10_000),
        });
        const payload = (await response.json().catch(() => ({})));
        if (!response.ok || payload.status !== 'success' || !payload.token) {
            throw new https_1.HttpsError('unavailable', `PAYTR_INIT_FAILED: ${payload.reason || 'PayTR ödeme oturumu başlatılamadı.'}`);
        }
        return {
            provider: 'paytr',
            gatewayMode: 'live',
            token: payload.token,
            iframeUrl: `https://www.paytr.com/odeme/guvenli/${payload.token}`,
            redirectUrl: null,
        };
    }
}
exports.PaytrGatewayAdapter = PaytrGatewayAdapter;
class EmulatorMockGatewayAdapter {
    provider = 'emulator_mock';
    async createSession(input) {
        if (!isFunctionsEmulatorRuntime()) {
            throw new https_1.HttpsError('failed-precondition', 'PAYMENT_GATEWAY_NOT_CONFIGURED: Canlı ortamda emülatör ödeme adaptörü kullanılamaz.');
        }
        return {
            provider: 'emulator_mock',
            gatewayMode: 'emulator_mock',
            token: `mock_tok_${input.merchantOid}`,
            iframeUrl: null,
            redirectUrl: null,
        };
    }
}
exports.EmulatorMockGatewayAdapter = EmulatorMockGatewayAdapter;
function resolveGatewayAdapter(requestedProvider) {
    const isEmulator = isFunctionsEmulatorRuntime();
    if (requestedProvider === 'emulator_mock') {
        if (!isEmulator) {
            throw new https_1.HttpsError('failed-precondition', 'PAYMENT_GATEWAY_NOT_CONFIGURED: Canlı ortamda PayTR ödeme sağlayıcısı seçilmelidir.');
        }
        return new EmulatorMockGatewayAdapter();
    }
    if (isEmulator) {
        const hasPaytr = Boolean((0, server_secrets_js_1.getServerSecret)('PAYTR_MERCHANT_ID')) &&
            Boolean((0, server_secrets_js_1.getServerSecret)('PAYTR_MERCHANT_KEY')) &&
            Boolean((0, server_secrets_js_1.getServerSecret)('PAYTR_MERCHANT_SALT'));
        if (!hasPaytr) {
            return new EmulatorMockGatewayAdapter();
        }
    }
    return new PaytrGatewayAdapter();
}
//# sourceMappingURL=gateway-adapters.js.map