"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.handleManualOAuthCallback = exports.getManualOAuthUrl = exports.getGoogleMapsConfig = void 0;
// FILE: functions/src/system/integrations-config.functions.ts
const https_1 = require("firebase-functions/v2/https");
const REGION = 'europe-west1';
const OAUTH_TOKEN_TIMEOUT_MS = 15_000;
function resolveProjectId() {
    const fromEnv = process.env.GCLOUD_PROJECT?.trim() ||
        process.env.GCP_PROJECT?.trim() ||
        '';
    if (fromEnv)
        return fromEnv;
    if (process.env.FIREBASE_CONFIG) {
        try {
            const parsed = JSON.parse(process.env.FIREBASE_CONFIG);
            if (parsed.projectId)
                return parsed.projectId;
        }
        catch {
            // Fallback below
        }
    }
    return 'gen-lang-client-0140076974';
}
function resolveManualOAuthCallbackUrl() {
    const explicit = process.env.OAUTH_CALLBACK_URL?.trim();
    if (explicit && /^https?:\/\//i.test(explicit)) {
        return explicit.replace(/\/+$/, '');
    }
    const projectId = resolveProjectId();
    if (process.env.FUNCTIONS_EMULATOR === 'true') {
        const port = process.env.FUNCTIONS_EMULATOR_PORT?.trim() || '5001';
        return `http://127.0.0.1:${port}/${projectId}/${REGION}/handleManualOAuthCallback`;
    }
    return `https://${REGION}-${projectId}.cloudfunctions.net/handleManualOAuthCallback`;
}
function serializeForInlineScript(value) {
    return JSON.stringify(value)
        .replace(/</g, '\\u003c')
        .replace(/>/g, '\\u003e')
        .replace(/&/g, '\\u0026')
        .replace(/\u2028/g, '\\u2028')
        .replace(/\u2029/g, '\\u2029');
}
function resolveAllowedPostMessageOrigin() {
    const raw = process.env.PUBLIC_APP_ORIGIN?.trim() || '';
    if (/^https?:\/\/[a-zA-Z0-9.-]+(?::\d+)?$/.test(raw)) {
        return raw;
    }
    return '*';
}
/**
 * İstemcinin Google Maps JavaScript SDK'sını yükleyebilmesi için genel (browser-scoped)
 * Maps API anahtarını döndürür.
 */
exports.getGoogleMapsConfig = (0, https_1.onCall)({
    region: REGION,
    cors: true,
    timeoutSeconds: 15,
    memory: '256MiB',
}, async () => {
    const apiKey = (process.env.VITE_GOOGLE_MAPS_API_KEY ||
        process.env.GOOGLE_MAPS_API_KEY ||
        '').trim();
    return { apiKey };
});
/**
 * Manuel 3. parti OAuth 2.0 yetkilendirme URL'sini sunucu ortam değişkenlerinden oluşturur.
 */
exports.getManualOAuthUrl = (0, https_1.onCall)({
    region: REGION,
    cors: true,
    timeoutSeconds: 15,
    memory: '256MiB',
}, async (request) => {
    if (!request.auth?.uid) {
        throw new https_1.HttpsError('unauthenticated', 'OAuth bağlantısı başlatmak için oturum açmanız gerekiyor.');
    }
    const clientId = (process.env.OAUTH_CLIENT_ID || '').trim();
    const providerUrl = (process.env.OAUTH_PROVIDER_URL || '').trim();
    const redirectUri = resolveManualOAuthCallbackUrl();
    if (!clientId || !providerUrl) {
        return {
            configured: false,
            redirectUri,
            missing: [
                ...(!clientId ? ['OAUTH_CLIENT_ID'] : []),
                ...(!providerUrl ? ['OAUTH_PROVIDER_URL'] : []),
            ],
        };
    }
    const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: (process.env.OAUTH_SCOPES || 'read').trim(),
    });
    return {
        configured: true,
        redirectUri,
        url: `${providerUrl}?${params.toString()}`,
    };
});
/**
 * Manuel 3. parti OAuth 2.0 callback HTTP ucu.
 * Yetkilendirme kodunu yalnızca sunucu tarafında tanımlı `OAUTH_TOKEN_URL` üzerinden
 * takas eder ve güvenli biçimde açılır pencereye sonucu iletir.
 */
exports.handleManualOAuthCallback = (0, https_1.onRequest)({
    region: REGION,
    timeoutSeconds: 30,
    memory: '256MiB',
}, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    if (req.method !== 'GET') {
        res.status(405).send('Method Not Allowed');
        return;
    }
    const code = typeof req.query.code === 'string' ? req.query.code.trim() : '';
    const errorParam = typeof req.query.error === 'string' ? req.query.error.trim().slice(0, 160) : '';
    const redirectUri = resolveManualOAuthCallbackUrl();
    let exchanged = false;
    let tokenError = errorParam || null;
    const tokenUrl = (process.env.OAUTH_TOKEN_URL || '').trim();
    const clientId = (process.env.OAUTH_CLIENT_ID || '').trim();
    const clientSecret = (process.env.OAUTH_CLIENT_SECRET || '').trim();
    if (code && !errorParam && tokenUrl && clientId && /^https:\/\//i.test(tokenUrl)) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), OAUTH_TOKEN_TIMEOUT_MS);
        try {
            const body = new URLSearchParams({
                grant_type: 'authorization_code',
                code,
                redirect_uri: redirectUri,
                client_id: clientId,
                ...(clientSecret ? { client_secret: clientSecret } : {}),
            });
            const tokenRes = await fetch(tokenUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                    Accept: 'application/json',
                },
                body: body.toString(),
                signal: controller.signal,
            });
            exchanged = tokenRes.ok;
            if (!tokenRes.ok) {
                tokenError = `Token endpoint HTTP ${tokenRes.status}`;
            }
        }
        catch (err) {
            tokenError = err instanceof Error ? err.message.slice(0, 160) : 'Token exchange failed';
        }
        finally {
            clearTimeout(timer);
        }
    }
    const safePayloadJson = serializeForInlineScript({
        type: tokenError ? 'OAUTH_AUTH_ERROR' : 'OAUTH_AUTH_SUCCESS',
        exchanged,
        hasCode: Boolean(code),
        error: tokenError,
    });
    const safeTargetOrigin = serializeForInlineScript(resolveAllowedPostMessageOrigin());
    const statusText = tokenError
        ? 'OAuth bağlantısı tamamlanamadı.'
        : 'Kimlik doğrulama başarılı. Bu pencere otomatik olarak kapanacaktır.';
    res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8').send(`<!doctype html>
<html lang="tr">
  <head><meta charset="utf-8" /><title>OAuth Bağlantısı</title></head>
  <body style="font-family: system-ui, sans-serif; padding: 24px; color: #0f172a;">
    <script>
      if (window.opener) {
        window.opener.postMessage(${safePayloadJson}, ${safeTargetOrigin});
        window.close();
      } else {
        window.location.href = '/';
      }
    </script>
    <p>${statusText}</p>
  </body>
</html>`);
});
//# sourceMappingURL=integrations-config.functions.js.map