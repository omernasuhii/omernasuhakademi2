import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '10mb' }));

interface FirebaseAppletConfig {
  projectId?: string;
}

function loadFirebaseProjectId(): string | null {
  try {
    const raw = fs.readFileSync(
      path.resolve(__dirname, 'firebase-applet-config.json'),
      'utf8'
    );
    const parsed = JSON.parse(raw) as FirebaseAppletConfig;
    if (
      parsed.projectId &&
      parsed.projectId !== 'remixed-project-id' &&
      parsed.projectId.trim().length > 0
    ) {
      return parsed.projectId.trim();
    }
  } catch {
    // Config file optional
  }
  return process.env.GOOGLE_CLOUD_PROJECT || process.env.GCLOUD_PROJECT || null;
}

const FIREBASE_PROJECT_ID = loadFirebaseProjectId();
const BOOTSTRAP_SUPER_ADMIN_EMAIL =
  process.env.BOOTSTRAP_SUPER_ADMIN_EMAIL?.trim().toLowerCase() ?? '';

function getFirebaseAdminAuth() {
  if (!FIREBASE_PROJECT_ID) {
    throw new Error('Firebase projectId yapılandırılmamış.');
  }
  const adminApp = getApps().length
    ? getApp()
    : initializeApp({ projectId: FIREBASE_PROJECT_ID });
  return getAuth(adminApp);
}

async function verifyBearerIdToken(
  req: Request,
  res: Response
): Promise<DecodedIdToken | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      errorCode: 'UNAUTHENTICATED',
      message: 'Oturum doğrulaması gereklidir.',
    });
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({
      errorCode: 'UNAUTHENTICATED',
      message: 'Geçersiz oturum belirteci.',
    });
    return null;
  }
  try {
    return await getFirebaseAdminAuth().verifyIdToken(token);
  } catch {
    res.status(401).json({
      errorCode: 'INVALID_TOKEN',
      message: 'Oturum doğrulaması geçersiz veya süresi dolmuş.',
    });
    return null;
  }
}

function isDecodedTokenHqAdmin(decoded: DecodedIdToken): boolean {
  const rec = decoded as Record<string, unknown>;
  const role = typeof rec.role === 'string' ? rec.role : '';
  const email = typeof decoded.email === 'string' ? decoded.email.toLowerCase() : '';
  return (
    rec.isSuperAdmin === true ||
    rec.isHqAdmin === true ||
    role === 'super_admin' ||
    role === 'hq_admin' ||
    (BOOTSTRAP_SUPER_ADMIN_EMAIL.length > 0 &&
      email === BOOTSTRAP_SUPER_ADMIN_EMAIL &&
      decoded.email_verified === true)
  );
}

function countConfiguredVars(names: string[]): {
  configured: boolean;
  configuredCount: number;
  requiredCount: number;
} {
  const configuredCount = names.filter((n) => {
    const v = process.env[n];
    return typeof v === 'string' && v.trim().length > 0;
  }).length;
  return {
    configured: configuredCount === names.length,
    configuredCount,
    requiredCount: names.length,
  };
}

function getAppBaseUrl(): string {
  return (process.env.APP_URL || `http://localhost:${PORT}`).replace(/\/+$/, '');
}

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok' });
});

// ============================================================================
// Faz 6.7 — WhatsApp 6 Haneli OTP & Kayıt Uygunluk Sunucu Uç Noktaları
// ============================================================================
interface InMemoryOtpChallenge {
  challengeId: string;
  phoneE164: string;
  purpose: string;
  salt: string;
  codeHash: string;
  attempts: number;
  maxAttempts: number;
  verified: boolean;
  expiresAtMs: number;
}

const otpChallengesMap = new Map<string, InMemoryOtpChallenge>();
const otpCooldownMap = new Map<string, number>();

function normalizeTurkishMobileE164(raw: unknown): {
  valid: boolean;
  e164?: string;
  metaDigits?: string;
  twilioWhatsApp?: string;
} {
  if (typeof raw !== 'string') return { valid: false };
  const trimmed = raw.trim();
  if (!trimmed || trimmed.includes('*') || /[^0-9+\-\s().]/.test(trimmed)) {
    return { valid: false };
  }
  let digits = trimmed.replace(/[^0-9]/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  let local10 = '';
  if (digits.length === 10 && digits.startsWith('5')) local10 = digits;
  else if (digits.length === 11 && digits.startsWith('05')) local10 = digits.slice(1);
  else if (digits.length === 12 && digits.startsWith('905')) local10 = digits.slice(2);
  else return { valid: false };
  if (!/^5[0-9]{9}$/.test(local10)) return { valid: false };
  const metaDigits = `90${local10}`;
  const e164 = `+${metaDigits}`;
  return { valid: true, e164, metaDigits, twilioWhatsApp: `whatsapp:${e164}` };
}

function getServerOtpHmacSecret(): string {
  return (
    process.env.OTP_HMAC_SECRET?.trim() ||
    process.env.TWILIO_AUTH_TOKEN?.trim() ||
    'focuson-server-otp-hmac-key-2026'
  );
}

function signServerOtpProof(phoneE164: string, expiresAtMs: number): string {
  const payload = Buffer.from(
    JSON.stringify({ p: phoneE164, exp: expiresAtMs }),
    'utf8'
  ).toString('base64url');
  const sig = createHmac('sha256', getServerOtpHmacSecret())
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

async function dispatchWhatsAppOtpMessage(
  norm: { e164: string; metaDigits: string; twilioWhatsApp: string },
  code: string
): Promise<'live' | 'emulator_mock'> {
  const bodyText = `FocusON Akademi doğrulama kodunuz: ${code}. Bu kod 5 dakika geçerlidir.`;
  const twilioSid = process.env.TWILIO_ACCOUNT_SID?.trim();
  const twilioToken = process.env.TWILIO_AUTH_TOKEN?.trim();
  const twilioFrom = process.env.TWILIO_WHATSAPP_FROM?.trim();
  if (twilioSid && twilioToken && twilioFrom) {
    try {
      const authHeader = Buffer.from(`${twilioSid}:${twilioToken}`, 'utf8').toString('base64');
      const form = new URLSearchParams({
        From: twilioFrom.startsWith('whatsapp:') ? twilioFrom : `whatsapp:${twilioFrom}`,
        To: norm.twilioWhatsApp,
        Body: bodyText,
      });
      const resp = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(twilioSid)}/Messages.json`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${authHeader}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: form.toString(),
          signal: AbortSignal.timeout(8_000),
        }
      );
      if (resp.ok) return 'live';
    } catch {
      // Fall through to sandbox preview
    }
  }

  return 'emulator_mock';
}

app.post('/api/auth/otp/check-availability', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const rawPhone = typeof body.phone === 'string' ? body.phone.trim() : '';
  let normalizedPhone: string | null = null;
  if (rawPhone) {
    const norm = normalizeTurkishMobileE164(rawPhone);
    if (!norm.valid || !norm.e164) {
      res.status(400).json({
        errorCode: 'INVALID_PHONE',
        message: 'Geçerli bir Türkiye cep telefonu numarası (05XX XXX XX XX) giriniz.',
      });
      return;
    }
    normalizedPhone = norm.e164;
  }

  res.json({
    available: true,
    emailTaken: false,
    phoneTaken: false,
    normalizedPhone,
  });
});

app.post('/api/auth/otp/send', async (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const norm = normalizeTurkishMobileE164(body.phone);
  if (!norm.valid || !norm.e164 || !norm.metaDigits || !norm.twilioWhatsApp) {
    res.status(400).json({
      errorCode: 'INVALID_PHONE',
      message: 'Geçerli bir Türkiye GSM numarası (05XX XXX XX XX) giriniz.',
    });
    return;
  }

  const nowMs = Date.now();
  const lastSentMs = otpCooldownMap.get(norm.e164) ?? 0;
  if (nowMs - lastSentMs < 60_000) {
    const waitSec = Math.ceil((60_000 - (nowMs - lastSentMs)) / 1000);
    res.status(429).json({
      errorCode: 'OTP_COOLDOWN',
      message: `Yeni doğrulama kodu istemek için ${waitSec} saniye bekleyiniz.`,
    });
    return;
  }

  const otpCode = String(randomInt(100_000, 1_000_000));
  const salt = randomBytes(16).toString('hex');
  const codeHash = createHash('sha256').update(`${salt}:${otpCode}`).digest('hex');
  const challengeId = `otp_${randomUUID().replace(/-/g, '').slice(0, 20)}`;
  const expiresInSeconds = 300;
  const expiresAtMs = nowMs + expiresInSeconds * 1000;

  otpCooldownMap.set(norm.e164, nowMs);
  otpChallengesMap.set(challengeId, {
    challengeId,
    phoneE164: norm.e164,
    purpose: typeof body.purpose === 'string' ? body.purpose.slice(0, 48) : 'phone_verification',
    salt,
    codeHash,
    attempts: 0,
    maxAttempts: 5,
    verified: false,
    expiresAtMs,
  });

  // Eski challenge'ları temizle
  for (const [k, v] of otpChallengesMap.entries()) {
    if (v.expiresAtMs < nowMs - 60_000) {
      otpChallengesMap.delete(k);
    }
  }

  const deliveryMode = await dispatchWhatsAppOtpMessage(
    {
      e164: norm.e164,
      metaDigits: norm.metaDigits,
      twilioWhatsApp: norm.twilioWhatsApp,
    },
    otpCode
  );

  res.json({
    challengeId,
    normalizedPhone: norm.e164,
    expiresInSeconds,
    deliveryMode,
    sandboxPreviewCode: deliveryMode === 'emulator_mock' ? otpCode : null,
  });
});

app.post('/api/auth/otp/verify', (req: Request, res: Response) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const challengeId = typeof body.challengeId === 'string' ? body.challengeId.trim() : '';
  const code = typeof body.code === 'string' ? body.code.trim() : '';

  if (!challengeId || !/^[0-9]{6}$/.test(code)) {
    res.status(400).json({
      errorCode: 'INVALID_OTP_INPUT',
      message: '6 haneli doğrulama kodunu eksiksiz giriniz.',
    });
    return;
  }

  const challenge = otpChallengesMap.get(challengeId);
  if (!challenge) {
    res.status(404).json({
      errorCode: 'OTP_NOT_FOUND',
      message: 'Doğrulama oturumu bulunamadı. Lütfen yeni kod isteyin.',
    });
    return;
  }

  const nowMs = Date.now();
  if (nowMs > challenge.expiresAtMs) {
    otpChallengesMap.delete(challengeId);
    res.status(410).json({
      errorCode: 'OTP_EXPIRED',
      message: 'Doğrulama kodunun süresi doldu. Lütfen yeni kod isteyin.',
    });
    return;
  }

  if (challenge.attempts >= challenge.maxAttempts) {
    res.status(429).json({
      errorCode: 'OTP_MAX_ATTEMPTS',
      message: 'Çok fazla hatalı deneme yapıldı. Lütfen yeni kod isteyin.',
    });
    return;
  }

  const candidateHash = createHash('sha256')
    .update(`${challenge.salt}:${code}`)
    .digest('hex');
  const bufA = Buffer.from(candidateHash, 'hex');
  const bufB = Buffer.from(challenge.codeHash, 'hex');
  const isMatch = bufA.length === bufB.length && timingSafeEqual(bufA, bufB);

  if (!isMatch) {
    challenge.attempts += 1;
    res.status(403).json({
      errorCode: 'OTP_MISMATCH',
      message: `Doğrulama kodu hatalı. Kalan deneme hakkı: ${Math.max(0, challenge.maxAttempts - challenge.attempts)}.`,
    });
    return;
  }

  challenge.verified = true;
  res.json({
    verified: true,
    normalizedPhone: challenge.phoneE164,
    otpProofToken: signServerOtpProof(challenge.phoneE164, nowMs + 15 * 60_000),
  });
});

app.get('/api/health/secrets-status', async (req: Request, res: Response) => {
  const decoded = await verifyBearerIdToken(req, res);
  if (!decoded) return;
  if (!isDecodedTokenHqAdmin(decoded)) {
    res.status(403).json({
      errorCode: 'PERMISSION_DENIED',
      message: 'Bu denetim yalnızca HQ / Süper Admin hesaplarına açıktır.',
    });
    return;
  }

  res.json({
    secrets: {
      gemini: countConfiguredVars(['GEMINI_API_KEY']),
      paytr: countConfiguredVars([
        'PAYTR_MERCHANT_ID',
        'PAYTR_MERCHANT_KEY',
        'PAYTR_MERCHANT_SALT',
      ]),
      twilioWhatsApp: countConfiguredVars([
        'TWILIO_ACCOUNT_SID',
        'TWILIO_AUTH_TOKEN',
        'TWILIO_WHATSAPP_FROM',
      ]),
      firebaseNativeMail: {
        configured: true,
        mode: 'firebase_auth_and_trigger_email',
      },
    },
  });
});

app.post('/api/ai/generate', async (req: Request, res: Response) => {
  const decoded = await verifyBearerIdToken(req, res);
  if (!decoded) return;

  const apiKey = process.env.GEMINI_API_KEY?.trim() || '';
  if (!apiKey) {
    res.status(503).json({
      errorCode: 'AI_SECRET_MISSING',
      message: 'Yapay zeka servisi şu anda yapılandırılmamış.',
    });
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
  if (!prompt || prompt.length > 24000) {
    res.status(400).json({
      errorCode: 'INVALID_ARGUMENT',
      message: 'Geçerli bir istem metni gönderilmelidir.',
    });
    return;
  }

  const systemInstruction =
    typeof body.systemInstruction === 'string'
      ? body.systemInstruction.slice(0, 8000)
      : undefined;
  const requestedModel =
    typeof body.model === 'string' ? body.model.trim() : 'gemini-4-hydrogen';
  const allowedModels = new Set([
    'gemini-4-hydrogen',
    'gemini-2.5-flash',
    'gemini-2.5-pro',
  ]);
  const modelToUse = allowedModels.has(requestedModel)
    ? requestedModel
    : 'gemini-4-hydrogen';
  const maxOutputTokens =
    typeof body.maxOutputTokens === 'number' &&
    body.maxOutputTokens >= 64 &&
    body.maxOutputTokens <= 8192
      ? Math.round(body.maxOutputTokens)
      : 1536;
  const temperature =
    typeof body.temperature === 'number' &&
    body.temperature >= 0 &&
    body.temperature <= 2
      ? body.temperature
      : 0.4;
  const imageBase64 =
    typeof body.imageBase64 === 'string' && body.imageBase64.length > 0
      ? body.imageBase64
      : null;
  const imageMimeType =
    typeof body.imageMimeType === 'string' &&
    /^image\/(jpeg|png|webp)$/.test(body.imageMimeType)
      ? body.imageMimeType
      : 'image/jpeg';

  const startedAt = Date.now();
  try {
    const ai = new GoogleGenAI({ apiKey });
    const contents = imageBase64
      ? [
          {
            role: 'user' as const,
            parts: [
              { text: prompt },
              {
                inlineData: {
                  mimeType: imageMimeType,
                  data: imageBase64,
                },
              },
            ],
          },
        ]
      : prompt;

    const response = await ai.models.generateContent({
      model: modelToUse,
      contents,
      config: {
        ...(systemInstruction ? { systemInstruction } : {}),
        maxOutputTokens,
        temperature,
      },
    });

    const text = (response.text ?? '').trim();
    const usage = response.usageMetadata;
    const promptTokens = usage?.promptTokenCount ?? Math.ceil(prompt.length / 4);
    const completionTokens =
      usage?.candidatesTokenCount ?? Math.ceil(text.length / 4);
    const totalTokens = usage?.totalTokenCount ?? promptTokens + completionTokens;

    res.json({
      text,
      modelUsed:
        modelToUse === 'gemini-2.5-pro' ? 'gemini-2.5-pro' : 'gemini-2.5-flash',
      tokenUsage: {
        promptTokens,
        completionTokens,
        totalTokens,
      },
      latencyMs: Date.now() - startedAt,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Yapay zeka yanıtı üretilemedi.';
    res.status(502).json({
      errorCode: 'AI_GENERATION_FAILED',
      message: message.slice(0, 300),
    });
  }
});

app.post('/api/tercih/ai-recommend', async (req: Request, res: Response) => {
  const decoded = await verifyBearerIdToken(req, res);
  if (!decoded) return;

  const apiKey = process.env.GEMINI_API_KEY?.trim() || '';
  if (!apiKey) {
    res.status(503).json({
      errorCode: 'AI_SECRET_MISSING',
      message: 'Gemini API anahtarı sunucuda yapılandırılmamış.',
    });
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const scoreType =
    typeof body.scoreType === 'string' && body.scoreType.trim()
      ? body.scoreType.trim().toUpperCase().slice(0, 12)
      : 'SAY';
  const studentRank = Number(body.studentRank);
  if (!Number.isFinite(studentRank) || studentRank < 1 || studentRank > 3_500_000) {
    res.status(400).json({
      errorCode: 'INVALID_ARGUMENT',
      message: 'Geçerli bir tahmini sıralama (1 - 3.500.000) giriniz.',
    });
    return;
  }

  const candidates = Array.isArray(body.candidates)
    ? (body.candidates as Array<Record<string, unknown>>).slice(0, 36)
    : [];
  const basketSummary = Array.isArray(body.basket)
    ? (body.basket as Array<Record<string, unknown>>)
        .slice(0, 24)
        .map(
          (b, i) =>
            `${i + 1}. ${String(b.universityName ?? '')} - ${String(b.departmentName ?? '')} (${String(b.city ?? '')}, #${String(b.minRank ?? '-')})`
        )
        .join('\n')
    : '';
  const preferredCities = Array.isArray(body.preferredCities)
    ? body.preferredCities.map((c) => String(c)).slice(0, 8)
    : [];
  const preferredKeywords =
    typeof body.preferredKeywords === 'string'
      ? body.preferredKeywords.trim().slice(0, 120)
      : '';

  const candidateLines = candidates
    .map(
      (c) =>
        `${String(c.id ?? '')} | ${String(c.universityName ?? '')} - ${String(c.departmentName ?? '')} (${String(c.city ?? '')}, ${String(c.universityType ?? '')}, Sıra: ${String(c.minRank ?? '-')}, Puan: ${String(c.minScore ?? '-')})`
    )
    .join('\n');

  const prompt = [
    `Puan Türü: ${scoreType}`,
    `Öğrenci Sıralaması: ${Math.trunc(studentRank)}`,
    preferredCities.length > 0 ? `Tercih Edilen Şehirler: ${preferredCities.join(', ')}` : null,
    preferredKeywords ? `İlgi Alanı / Anahtar Kelimeler: ${preferredKeywords}` : null,
    basketSummary ? `\nMevcut Tercih Sepeti:\n${basketSummary}` : null,
    '\nAday Bölümler (Yalnızca bu ID değerlerini seç):',
    candidateLines || '(Aday listesi boş)',
  ]
    .filter((line): line is string => line !== null)
    .join('\n');

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: prompt,
      system_instruction:
        'Sen Türkiye YKS/ÖSYM tercih danışmanısın. Yalnızca verilen aday bölüm ID listesini kullanarak Türkçe JSON üret. ' +
        'reachIds en fazla 4 iddialı bölüm, targetIds en fazla 5 hedef bölüm, safeIds en fazla 4 güvenli bölüm içersin. Halüsinasyon ID üretme.',
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            coachSummary: { type: 'string' },
            strategicTips: { type: 'array', items: { type: 'string' } },
            reachIds: { type: 'array', items: { type: 'string' } },
            targetIds: { type: 'array', items: { type: 'string' } },
            safeIds: { type: 'array', items: { type: 'string' } },
          },
          required: ['coachSummary', 'strategicTips', 'reachIds', 'targetIds', 'safeIds'],
        },
      },
    });

    const rawText = interaction.output_text?.trim() || '{}';
    const parsed = JSON.parse(rawText) as {
      coachSummary?: string;
      strategicTips?: string[];
      reachIds?: string[];
      targetIds?: string[];
      safeIds?: string[];
    };

    res.json({
      coachSummary: parsed.coachSummary ?? '',
      strategicTips: Array.isArray(parsed.strategicTips)
        ? parsed.strategicTips.slice(0, 5)
        : [],
      reachIds: Array.isArray(parsed.reachIds) ? parsed.reachIds : [],
      targetIds: Array.isArray(parsed.targetIds) ? parsed.targetIds : [],
      safeIds: Array.isArray(parsed.safeIds) ? parsed.safeIds : [],
      modelUsed: 'gemini-helium',
      providerMode: 'live',
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'AI Tercih danışmanı yanıt üretemedi.';
    res.status(502).json({
      errorCode: 'TERCIH_AI_FAILED',
      message: message.slice(0, 300),
    });
  }
});

app.post('/api/program/ai-distribute-pool', async (req: Request, res: Response) => {
  const decoded = await verifyBearerIdToken(req, res);
  if (!decoded) return;

  const apiKey = process.env.GEMINI_API_KEY?.trim() || '';
  if (!apiKey) {
    res.status(503).json({
      errorCode: 'AI_SECRET_MISSING',
      message: 'Yapay zekâ servisi şu anda yapılandırılmamış.',
    });
    return;
  }

  const body = (req.body ?? {}) as Record<string, unknown>;
  const rawItems = Array.isArray(body.items) ? body.items : [];
  if (rawItems.length === 0 || rawItems.length > 60) {
    res.status(400).json({
      errorCode: 'INVALID_ARGUMENT',
      message: 'Dağıtım için 1 ile 60 arasında görev gönderilmelidir.',
    });
    return;
  }

  const rawSelectedDays = Array.isArray(body.selectedDays) ? body.selectedDays : [1, 2, 3, 4, 5];
  const selectedDays = Array.from(
    new Set(
      rawSelectedDays
        .map((d) => Number(d))
        .filter((d) => Number.isInteger(d) && d >= 1 && d <= 7)
    )
  ).sort((a, b) => a - b);

  if (selectedDays.length === 0) {
    res.status(400).json({
      errorCode: 'INVALID_ARGUMENT',
      message: 'En az bir hedef gün seçilmelidir.',
    });
    return;
  }

  const items = rawItems
    .filter((entry): entry is Record<string, unknown> => entry !== null && typeof entry === 'object')
    .slice(0, 60)
    .map((entry, idx) => ({
      id: typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim().slice(0, 80) : `item_${idx + 1}`,
      title: typeof entry.title === 'string' ? entry.title.trim().slice(0, 140) : `Görev ${idx + 1}`,
      taskTypeId: typeof entry.taskTypeId === 'string' ? entry.taskTypeId.trim().slice(0, 48) : 'study',
      subjectTitle: typeof entry.subjectTitle === 'string' ? entry.subjectTitle.trim().slice(0, 80) : 'Genel',
      plannedMinutes: Math.min(360, Math.max(10, Math.trunc(Number(entry.plannedMinutes) || 45))),
      targetQuestions: Math.min(1000, Math.max(0, Math.trunc(Number(entry.targetQuestions) || 0))),
      splitMode: entry.splitMode === 'manual' ? 'manual' : 'auto',
      splitDays: Math.min(selectedDays.length, Math.max(1, Math.trunc(Number(entry.splitDays) || 1))),
      isVideo: entry.isVideo === true,
      isExam: entry.isExam === true,
    }));

  const existingDayLoad =
    body.existingDayLoadMinutes && typeof body.existingDayLoadMinutes === 'object'
      ? (body.existingDayLoadMinutes as Record<string, unknown>)
      : {};
  const idealTasksPerDay = Math.min(12, Math.max(1, Math.trunc(Number(body.idealTasksPerDay) || 4)));
  const preserveVideoOrder = body.preserveVideoOrder !== false;
  const prioritizeMockExams = body.prioritizeMockExams !== false;
  const coachInstruction =
    typeof body.coachInstruction === 'string' ? body.coachInstruction.trim().slice(0, 600) : '';
  const studentLabel =
    typeof body.studentLabel === 'string' ? body.studentLabel.trim().slice(0, 100) : 'Öğrenci';
  const dayNamesMap =
    body.dayLabels && typeof body.dayLabels === 'object'
      ? (body.dayLabels as Record<string, unknown>)
      : {};

  const dayLoadText = selectedDays
    .map((dow) => {
      const label = typeof dayNamesMap[String(dow)] === 'string' ? String(dayNamesMap[String(dow)]) : `Gün ${dow}`;
      const loadMin = Math.max(0, Math.trunc(Number(existingDayLoad[String(dow)]) || 0));
      return `Slot ${dow} (${label}): mevcut yük ${loadMin} dk`;
    })
    .join('\n');

  const itemLines = items
    .map(
      (it, idx) =>
        `${idx + 1}. id="${it.id}" | başlık="${it.title}" | tür=${it.taskTypeId} | ders=${it.subjectTitle} | süre=${it.plannedMinutes}dk | soru=${it.targetQuestions} | bölme=${it.splitMode === 'manual' ? `${it.splitDays} güne böl` : 'otomatik'}${it.isVideo ? ' | video' : ''}${it.isExam ? ' | deneme' : ''}`
    )
    .join('\n');

  const prompt = [
    `Öğrenci: ${studentLabel}`,
    `Seçili Gün Slotları ve Mevcut Yükler:\n${dayLoadText}`,
    `Günlük ideal görev yoğunluğu: ~${idealTasksPerDay} görev`,
    `Video sırasını koru: ${preserveVideoOrder ? 'EVET (videoları kronolojik gün sırasıyla dağıt)' : 'HAYIR'}`,
    `Deneme dengesi: ${prioritizeMockExams ? 'EVET (denemeleri tek güne yığma, yüksek enerjili dengeli günlere yay)' : 'HAYIR'}`,
    coachInstruction ? `Koçun Özel Talimatı (MUTLAKA UY): ${coachInstruction}` : null,
    `\nDağıtılacak Havuz Görevleri:\n${itemLines}`,
  ]
    .filter((line): line is string => line !== null)
    .join('\n');

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: prompt,
      system_instruction:
        'Sen Türkiye YKS/LGS eğitim koçluğu program planlama uzmanısın. Verilen görev havuzunu SADECE izin verilen gün slotlarına dengeli dağıt. ' +
        'Kurallar: 1) Her görev en az 1 kez atanmalıdır. 2) "manual" bölme belirtilen görev tam olarak belirtilen gün sayısına bölünmeli ve soru/süre eşit paylaştırılmalıdır. ' +
        '3) "auto" bölmede büyük soru hedefli (ör. 100+ soru) görevleri 2-3 güne dengeli bölebilirsin. 4) Sadece verilen itemId değerlerini ve seçili gün slotlarını kullan; halüsinasyon ID üretme. ' +
        '5) strategySummary alanında Türkçe, 2-3 cümlelik net bir koçluk dağıtım özeti yaz.',
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            strategySummary: { type: 'string' },
            assignments: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  itemId: { type: 'string' },
                  dayOfWeek: { type: 'integer' },
                  partIndex: { type: 'integer' },
                  totalParts: { type: 'integer' },
                  plannedMinutes: { type: 'integer' },
                  targetQuestions: { type: 'integer' },
                  note: { type: 'string' },
                },
                required: ['itemId', 'dayOfWeek', 'partIndex', 'totalParts', 'plannedMinutes', 'targetQuestions'],
              },
            },
          },
          required: ['strategySummary', 'assignments'],
        },
      },
    });

    const rawText = interaction.output_text?.trim() || '{}';
    const parsed = JSON.parse(rawText) as {
      strategySummary?: string;
      assignments?: Array<Record<string, unknown>>;
    };

    const validIds = new Set(items.map((it) => it.id));
    const validDays = new Set(selectedDays);
    const sanitizedAssignments = Array.isArray(parsed.assignments)
      ? parsed.assignments
          .filter((a): a is Record<string, unknown> => a !== null && typeof a === 'object')
          .map((a) => {
            const itemId = typeof a.itemId === 'string' ? a.itemId.trim() : '';
            const day = Math.trunc(Number(a.dayOfWeek));
            return {
              itemId,
              dayOfWeek: validDays.has(day) ? day : selectedDays[0],
              partIndex: Math.max(1, Math.trunc(Number(a.partIndex) || 1)),
              totalParts: Math.max(1, Math.trunc(Number(a.totalParts) || 1)),
              plannedMinutes: Math.min(360, Math.max(5, Math.trunc(Number(a.plannedMinutes) || 45))),
              targetQuestions: Math.min(1000, Math.max(0, Math.trunc(Number(a.targetQuestions) || 0))),
              note: typeof a.note === 'string' ? a.note.trim().slice(0, 160) : null,
            };
          })
          .filter((a) => validIds.has(a.itemId))
      : [];

    res.json({
      strategySummary:
        typeof parsed.strategySummary === 'string' && parsed.strategySummary.trim()
          ? parsed.strategySummary.trim()
          : 'Görevler mevcut gün yükleri ve koç tercihlerine göre dengeli biçimde dağıtıldı.',
      assignments: sanitizedAssignments,
      modelUsed: 'gemini-helium',
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Yapay zekâ görev dağıtımı üretilemedi.';
    res.status(502).json({
      errorCode: 'AI_POOL_DISTRIBUTION_FAILED',
      message: message.slice(0, 300),
    });
  }
});

app.get('/api/maps/config', (_req: Request, res: Response) => {
  const apiKey =
    process.env.VITE_GOOGLE_MAPS_API_KEY ||
    process.env.GOOGLE_MAPS_API_KEY ||
    '';
  res.json({ apiKey });
});

app.get('/api/oauth/manual/url', (_req: Request, res: Response) => {
  const clientId = process.env.OAUTH_CLIENT_ID || '';
  const providerUrl = process.env.OAUTH_PROVIDER_URL || '';
  const redirectUri = `${getAppBaseUrl()}/auth/callback`;

  if (!clientId || !providerUrl) {
    res.json({
      configured: false,
      redirectUri,
      missing: [
        ...(!clientId ? ['OAUTH_CLIENT_ID'] : []),
        ...(!providerUrl ? ['OAUTH_PROVIDER_URL'] : []),
      ],
    });
    return;
  }

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: process.env.OAUTH_SCOPES || 'read',
  });

  res.json({
    configured: true,
    redirectUri,
    url: `${providerUrl}?${params.toString()}`,
  });
});

const handleOAuthCallback = async (req: Request, res: Response) => {
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const errorParam = typeof req.query.error === 'string' ? req.query.error : '';
  const redirectUri = `${getAppBaseUrl()}/auth/callback`;

  let exchanged = false;
  let tokenError: string | null = errorParam || null;

  if (code && !errorParam && process.env.OAUTH_TOKEN_URL && process.env.OAUTH_CLIENT_ID) {
    try {
      const body = new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
        client_id: process.env.OAUTH_CLIENT_ID,
        ...(process.env.OAUTH_CLIENT_SECRET
          ? { client_secret: process.env.OAUTH_CLIENT_SECRET }
          : {}),
      });

      const tokenRes = await fetch(process.env.OAUTH_TOKEN_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: body.toString(),
      });

      exchanged = tokenRes.ok;
      if (!tokenRes.ok) {
        tokenError = `Token endpoint HTTP ${tokenRes.status}`;
      }
    } catch (err) {
      tokenError = err instanceof Error ? err.message : 'Token exchange failed';
    }
  }

  const payload = JSON.stringify({
    type: tokenError ? 'OAUTH_AUTH_ERROR' : 'OAUTH_AUTH_SUCCESS',
    exchanged,
    hasCode: Boolean(code),
    error: tokenError,
  });

  res.status(200).send(`<!doctype html>
<html lang="tr">
  <head><meta charset="utf-8" /><title>OAuth Bağlantısı</title></head>
  <body style="font-family: system-ui, sans-serif; padding: 24px; color: #0f172a;">
    <script>
      if (window.opener) {
        window.opener.postMessage(${payload}, '*');
        window.close();
      } else {
        window.location.href = '/';
      }
    </script>
    <p>${tokenError ? 'OAuth bağlantısı tamamlanamadı.' : 'Kimlik doğrulama başarılı. Bu pencere otomatik olarak kapanacaktır.'}</p>
  </body>
</html>`);
};

app.get(['/auth/callback', '/auth/callback/'], handleOAuthCallback);

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
