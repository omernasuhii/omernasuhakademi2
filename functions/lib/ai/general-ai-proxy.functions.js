"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.generateAiTextProxy = void 0;
// FILE: functions/src/ai/general-ai-proxy.functions.ts
const https_1 = require("firebase-functions/v2/https");
const gemini_client_js_1 = require("./gemini-client.js");
const CALLABLE_OPTIONS = {
    region: 'europe-west1',
    cors: true,
    timeoutSeconds: 60,
    memory: '256MiB',
    maxInstances: 20,
};
const MAX_PROMPT_LENGTH = 24_000;
const MAX_SYSTEM_INSTRUCTION_LENGTH = 8_000;
const MAX_IMAGE_BASE64_LENGTH = 8_000_000; // ~6MB binary limit
const ALLOWED_IMAGE_MIME_RE = /^image\/(jpeg|png|webp)$/;
/**
 * Oturumlu kullanıcılar için genel amaçlı sunucu tarafı Gemini metin/görsel proxy fonksiyonu.
 * Prompt enjeksiyon filtresi, PII maskeleme ve zaman aşımı korumasıyla `callGeminiStructured` üzerinden çalışır.
 */
exports.generateAiTextProxy = (0, https_1.onCall)(CALLABLE_OPTIONS, async (request) => {
    if (!request.auth?.uid) {
        throw new https_1.HttpsError('unauthenticated', 'Yapay zekâ servisi için aktif oturum gereklidir.');
    }
    const body = request.data && typeof request.data === 'object' && !Array.isArray(request.data)
        ? request.data
        : {};
    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt || prompt.length > MAX_PROMPT_LENGTH) {
        throw new https_1.HttpsError('invalid-argument', 'Geçerli bir istem metni gönderilmelidir.');
    }
    const systemInstruction = typeof body.systemInstruction === 'string'
        ? body.systemInstruction.trim().slice(0, MAX_SYSTEM_INSTRUCTION_LENGTH)
        : undefined;
    const requestedModel = typeof body.model === 'string' ? body.model.trim() : 'gemini-2.5-flash';
    const modelOverride = requestedModel === 'gemini-2.5-pro' ? 'gemini-2.5-pro' : 'gemini-2.5-flash';
    const maxOutputTokens = typeof body.maxOutputTokens === 'number' &&
        Number.isFinite(body.maxOutputTokens) &&
        body.maxOutputTokens >= 64 &&
        body.maxOutputTokens <= 8192
        ? Math.round(body.maxOutputTokens)
        : 1536;
    const temperature = typeof body.temperature === 'number' &&
        Number.isFinite(body.temperature) &&
        body.temperature >= 0 &&
        body.temperature <= 1.5
        ? body.temperature
        : 0.4;
    const mediaParts = [];
    if (typeof body.imageBase64 === 'string' && body.imageBase64.length > 0) {
        if (body.imageBase64.length > MAX_IMAGE_BASE64_LENGTH) {
            throw new https_1.HttpsError('invalid-argument', 'Yüklenen görsel boyutu izin verilen sınırı aşıyor.');
        }
        const imageMimeType = typeof body.imageMimeType === 'string' &&
            ALLOWED_IMAGE_MIME_RE.test(body.imageMimeType)
            ? body.imageMimeType
            : 'image/jpeg';
        mediaParts.push({
            mimeType: imageMimeType,
            bytes: Buffer.from(body.imageBase64, 'base64'),
        });
    }
    const result = await (0, gemini_client_js_1.callGeminiStructured)({
        taskKind: mediaParts.length > 0 ? 'vision_solve' : 'fast_chat',
        userPrompt: prompt,
        systemInstruction,
        modelOverride,
        maxOutputTokens,
        temperature,
        mediaParts: mediaParts.length > 0 ? mediaParts : undefined,
        actorUserId: request.auth.uid,
        routeContext: 'functions/ai/generateAiTextProxy',
    });
    return {
        text: result.text,
        modelUsed: result.modelUsed,
        tokenUsage: {
            promptTokens: result.tokenUsage.promptTokens,
            completionTokens: result.tokenUsage.completionTokens,
            totalTokens: result.tokenUsage.totalTokens,
        },
        latencyMs: result.latencyMs,
    };
});
//# sourceMappingURL=general-ai-proxy.functions.js.map