// FILE: functions/src/payments/gateway-adapters.ts
import { createHmac } from 'node:crypto';
import { HttpsError } from 'firebase-functions/v2/https';
import { getServerSecret } from '../config/server-secrets.js';

export type PaymentGatewayProvider = 'paytr' | 'iyzico' | 'emulator_mock';

export interface GatewaySessionInitInput {
  merchantOid: string;
  amountTry: number;
  userEmail: string;
  userName: string;
  userPhone: string;
  userIp: string;
  title: string;
  callbackUrl: string;
  successUrl: string;
  failUrl: string;
}

export interface GatewaySessionInitResult {
  provider: PaymentGatewayProvider;
  gatewayMode: 'live' | 'emulator_mock';
  token: string;
  iframeUrl: string | null;
  redirectUrl: string | null;
}

export interface PaymentGatewayAdapter {
  readonly provider: PaymentGatewayProvider;
  createSession(
    input: GatewaySessionInitInput
  ): Promise<GatewaySessionInitResult>;
}

export function isFunctionsEmulatorRuntime(): boolean {
  return (
    process.env.FUNCTIONS_EMULATOR === 'true' ||
    Boolean(process.env.FIREBASE_EMULATOR_HUB)
  );
}

export function getConfiguredPaytrCredentials(): {
  merchantId: string;
  merchantKey: string;
  merchantSalt: string;
} {
  const merchantId = getServerSecret('PAYTR_MERCHANT_ID') ?? '';
  const merchantKey = getServerSecret('PAYTR_MERCHANT_KEY') ?? '';
  const merchantSalt = getServerSecret('PAYTR_MERCHANT_SALT') ?? '';
  if (!merchantId || !merchantKey || !merchantSalt) {
    throw new HttpsError(
      'failed-precondition',
      'PAYMENT_GATEWAY_NOT_CONFIGURED: PayTR ödeme gizli anahtarları tanımlı değil.'
    );
  }
  return { merchantId, merchantKey, merchantSalt };
}

export function getConfiguredIyzicoCredentials(): {
  apiKey: string;
  secretKey: string;
} {
  const apiKey = getServerSecret('IYZICO_API_KEY') ?? '';
  const secretKey = getServerSecret('IYZICO_SECRET_KEY') ?? '';
  if (!apiKey || !secretKey) {
    throw new HttpsError(
      'failed-precondition',
      'PAYMENT_GATEWAY_NOT_CONFIGURED: iyzico ödeme gizli anahtarları tanımlı değil.'
    );
  }
  return { apiKey, secretKey };
}

export class PaytrGatewayAdapter implements PaymentGatewayAdapter {
  readonly provider = 'paytr' as const;

  async createSession(
    input: GatewaySessionInitInput
  ): Promise<GatewaySessionInitResult> {
    const { merchantId, merchantKey, merchantSalt } =
      getConfiguredPaytrCredentials();
    const paymentAmountKurus = String(Math.round(input.amountTry * 100));
    const userBasket = Buffer.from(
      JSON.stringify([[input.title.slice(0, 64), input.amountTry.toFixed(2), 1]]),
      'utf8'
    ).toString('base64');

    const noInstallment = '0';
    const maxInstallment = '12';
    const currency = 'TL';
    const testMode = isFunctionsEmulatorRuntime() ? '1' : '0';

    const hashStr =
      `${merchantId}${input.userIp}${input.merchantOid}${input.userEmail}` +
      `${paymentAmountKurus}${userBasket}${noInstallment}${maxInstallment}${currency}${testMode}`;
    const paytrToken = createHmac('sha256', merchantKey)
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

    const payload = (await response.json().catch(() => ({}))) as {
      status?: string;
      token?: string;
      reason?: string;
    };

    if (!response.ok || payload.status !== 'success' || !payload.token) {
      throw new HttpsError(
        'unavailable',
        `PAYTR_INIT_FAILED: ${payload.reason || 'PayTR ödeme oturumu başlatılamadı.'}`
      );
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

export class IyzicoGatewayAdapter implements PaymentGatewayAdapter {
  readonly provider = 'iyzico' as const;

  async createSession(
    input: GatewaySessionInitInput
  ): Promise<GatewaySessionInitResult> {
    const { apiKey, secretKey } = getConfiguredIyzicoCredentials();
    const baseUrl =
      process.env.IYZICO_BASE_URL?.trim() || 'https://api.iyzipay.com';
    const uriPath = '/payment/iyzipos/checkoutform/initialize/auth/ecom';
    const randomKey = `${Date.now()}${Math.random().toString(36).slice(2, 8)}`;

    const bodyObj = {
      locale: 'tr',
      conversationId: input.merchantOid,
      price: input.amountTry.toFixed(2),
      paidPrice: input.amountTry.toFixed(2),
      currency: 'TRY',
      basketId: input.merchantOid,
      paymentGroup: 'PRODUCT',
      callbackUrl: input.callbackUrl,
      buyer: {
        id: input.merchantOid.slice(0, 32),
        name: input.userName.split(' ')[0] || 'Üye',
        surname: input.userName.split(' ').slice(1).join(' ') || 'Akademi',
        email: input.userEmail,
        identityNumber: '11111111111',
        registrationAddress: 'Türkiye',
        ip: input.userIp,
        city: 'Aksaray',
        country: 'Turkey',
      },
      shippingAddress: {
        contactName: input.userName,
        city: 'Aksaray',
        country: 'Turkey',
        address: 'Türkiye',
      },
      billingAddress: {
        contactName: input.userName,
        city: 'Aksaray',
        country: 'Turkey',
        address: 'Türkiye',
      },
      basketItems: [
        {
          id: input.merchantOid,
          name: input.title.slice(0, 80),
          category1: 'Egitim',
          itemType: 'VIRTUAL',
          price: input.amountTry.toFixed(2),
        },
      ],
    };

    const bodyJson = JSON.stringify(bodyObj);
    const signature = createHmac('sha256', secretKey)
      .update(`${randomKey}${uriPath}${bodyJson}`, 'utf8')
      .digest('hex');
    const authToken = Buffer.from(
      `apiKey:${apiKey}&randomKey:${randomKey}&signature:${signature}`,
      'utf8'
    ).toString('base64');

    const response = await fetch(`${baseUrl}${uriPath}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `IYZWSv2 ${authToken}`,
        'x-iyzi-rnd': randomKey,
      },
      body: bodyJson,
      signal: AbortSignal.timeout(10_000),
    });

    const payload = (await response.json().catch(() => ({}))) as {
      status?: string;
      token?: string;
      paymentPageUrl?: string;
      errorMessage?: string;
    };

    if (!response.ok || payload.status !== 'success' || !payload.token) {
      throw new HttpsError(
        'unavailable',
        `IYZICO_INIT_FAILED: ${payload.errorMessage || 'iyzico ödeme oturumu başlatılamadı.'}`
      );
    }

    return {
      provider: 'iyzico',
      gatewayMode: 'live',
      token: payload.token,
      iframeUrl: null,
      redirectUrl: payload.paymentPageUrl ?? null,
    };
  }
}

export class EmulatorMockGatewayAdapter implements PaymentGatewayAdapter {
  readonly provider = 'emulator_mock' as const;

  async createSession(
    input: GatewaySessionInitInput
  ): Promise<GatewaySessionInitResult> {
    if (!isFunctionsEmulatorRuntime()) {
      throw new HttpsError(
        'failed-precondition',
        'PAYMENT_GATEWAY_NOT_CONFIGURED: Canlı ortamda emülatör ödeme adaptörü kullanılamaz.'
      );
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

export function resolveGatewayAdapter(
  requestedProvider: PaymentGatewayProvider
): PaymentGatewayAdapter {
  const isEmulator = isFunctionsEmulatorRuntime();

  if (requestedProvider === 'emulator_mock') {
    if (!isEmulator) {
      throw new HttpsError(
        'failed-precondition',
        'PAYMENT_GATEWAY_NOT_CONFIGURED: Canlı ortamda geçerli ödeme sağlayıcısı (PayTR veya iyzico) seçilmelidir.'
      );
    }
    return new EmulatorMockGatewayAdapter();
  }

  if (requestedProvider === 'paytr') {
    if (isEmulator) {
      const hasPaytr =
        Boolean(getServerSecret('PAYTR_MERCHANT_ID')) &&
        Boolean(getServerSecret('PAYTR_MERCHANT_KEY')) &&
        Boolean(getServerSecret('PAYTR_MERCHANT_SALT'));
      if (!hasPaytr) {
        return new EmulatorMockGatewayAdapter();
      }
    }
    return new PaytrGatewayAdapter();
  }

  if (isEmulator) {
    const hasIyzico =
      Boolean(getServerSecret('IYZICO_API_KEY')) &&
      Boolean(getServerSecret('IYZICO_SECRET_KEY'));
    if (!hasIyzico) {
      return new EmulatorMockGatewayAdapter();
    }
  }
  return new IyzicoGatewayAdapter();
}
