// FILE: functions/src/ai/general-ai-proxy.functions.ts
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { GEMINI_SECRETS } from '../config/server-secrets.js';
import { db } from '../infra/firebase-admin.js';
import { recordAiUsageLog } from './ai-quota.service.js';
import {
  callGeminiStructured,
  type GeminiMediaPart,
  type GeminiModelName,
} from './gemini-client.js';
import {
  resolveServerAiPromptConfig,
  sanitizeServerModelKey,
} from './prompt-registry.service.js';

const CALLABLE_OPTIONS = {
  region: 'europe-west1' as const,
  cors: true,
  timeoutSeconds: 60,
  memory: '256MiB' as const,
  maxInstances: 20,
  secrets: GEMINI_SECRETS,
};

const MAX_PROMPT_LENGTH = 24_000;
const MAX_SYSTEM_INSTRUCTION_LENGTH = 8_000;
const MAX_IMAGE_BASE64_LENGTH = 8_000_000; // ~6MB binary limit
const ALLOWED_IMAGE_MIME_RE = /^image\/(jpeg|png|webp)$/;

export interface GenerateAiTextProxyResult {
  text: string;
  modelUsed: GeminiModelName;
  tokenUsage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  latencyMs: number;
}

/**
 * Oturumlu kullanıcılar için genel amaçlı sunucu tarafı Gemini metin/görsel proxy fonksiyonu.
 * Prompt enjeksiyon filtresi, PII maskeleme ve zaman aşımı korumasıyla `callGeminiStructured` üzerinden çalışır.
 * Tüm çağrıların girdi/çıktı token tüketimini merkezi AI kullanım defterine yazar.
 */
export const generateAiTextProxy = onCall(
  CALLABLE_OPTIONS,
  async (request: CallableRequest<unknown>): Promise<GenerateAiTextProxyResult> => {
    if (!request.auth?.uid) {
      throw new HttpsError(
        'unauthenticated',
        'Yapay zekâ servisi için aktif oturum gereklidir.'
      );
    }

    const body =
      request.data && typeof request.data === 'object' && !Array.isArray(request.data)
        ? (request.data as Record<string, unknown>)
        : {};

    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt || prompt.length > MAX_PROMPT_LENGTH) {
      throw new HttpsError(
        'invalid-argument',
        'Geçerli bir istem metni gönderilmelidir.'
      );
    }

    const proxyCfg = await resolveServerAiPromptConfig(db, 'general_ai_proxy');

    const systemInstruction =
      typeof body.systemInstruction === 'string' &&
      body.systemInstruction.trim().length > 0
        ? body.systemInstruction.trim().slice(0, MAX_SYSTEM_INSTRUCTION_LENGTH)
        : proxyCfg.systemPrompt;

    const modelOverride: GeminiModelName = sanitizeServerModelKey(
      body.model,
      proxyCfg.primaryModel
    );

    const maxOutputTokens =
      typeof body.maxOutputTokens === 'number' &&
      Number.isFinite(body.maxOutputTokens) &&
      body.maxOutputTokens >= 64 &&
      body.maxOutputTokens <= 8192
        ? Math.round(body.maxOutputTokens)
        : proxyCfg.maxOutputTokens;

    const temperature =
      typeof body.temperature === 'number' &&
      Number.isFinite(body.temperature) &&
      body.temperature >= 0 &&
      body.temperature <= 1.5
        ? body.temperature
        : proxyCfg.temperature;

    const mediaParts: GeminiMediaPart[] = [];
    if (typeof body.imageBase64 === 'string' && body.imageBase64.length > 0) {
      if (body.imageBase64.length > MAX_IMAGE_BASE64_LENGTH) {
        throw new HttpsError(
          'invalid-argument',
          'Yüklenen görsel boyutu izin verilen sınırı aşıyor.'
        );
      }
      const imageMimeType =
        typeof body.imageMimeType === 'string' &&
        ALLOWED_IMAGE_MIME_RE.test(body.imageMimeType)
          ? body.imageMimeType
          : 'image/jpeg';
      mediaParts.push({
        mimeType: imageMimeType,
        bytes: Buffer.from(body.imageBase64, 'base64'),
      });
    }

    const startedAtMs = Date.now();
    const featureKey =
      typeof body.featureKey === 'string' && body.featureKey.trim()
        ? body.featureKey.trim().slice(0, 64)
        : mediaParts.length > 0
          ? 'general_ai_vision_proxy'
          : 'general_ai_text_proxy';

    try {
      const result = await callGeminiStructured({
        taskKind: mediaParts.length > 0 ? 'vision_solve' : 'fast_chat',
        userPrompt: prompt,
        systemInstruction,
        modelOverride,
        fallbackModelOverride: proxyCfg.fallbackModel,
        maxOutputTokens,
        temperature,
        mediaParts: mediaParts.length > 0 ? mediaParts : undefined,
        actorUserId: request.auth.uid,
        routeContext: 'functions/ai/generateAiTextProxy',
      });

      await recordAiUsageLog(db, {
        featureKey,
        modelUsed: result.modelUsed,
        providerMode: result.providerMode,
        status: 'success',
        promptTokens: result.tokenUsage.promptTokens,
        completionTokens: result.tokenUsage.completionTokens,
        totalTokens: result.tokenUsage.totalTokens,
        latencyMs: result.latencyMs,
        userId: request.auth.uid,
      }).catch(() => undefined);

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
    } catch (error) {
      await recordAiUsageLog(db, {
        featureKey,
        modelUsed: modelOverride,
        providerMode: 'live',
        status: 'error',
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        latencyMs: Math.max(1, Date.now() - startedAtMs),
        userId: request.auth.uid,
        errorCode:
          error instanceof HttpsError ? error.code : 'GENERAL_AI_PROXY_ERROR',
      }).catch(() => undefined);
      throw error;
    }
  }
);
