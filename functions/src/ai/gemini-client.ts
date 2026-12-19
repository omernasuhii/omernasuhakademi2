// FILE: functions/src/ai/gemini-client.ts
import { GoogleGenAI } from '@google/genai';
import { HttpsError } from 'firebase-functions/v2/https';
import { getServerSecret } from '../config/server-secrets.js';
import { db, FieldValue } from '../infra/firebase-admin.js';
import { buildTtlTimestamp } from '../utils/link-guards.js';
import {
  detectPromptInjectionRisk,
  estimateTokenCount,
  sanitizeAiOutput,
  sanitizeForRagAndPrompt,
  type PromptGuardLevel,
} from './pii-rag-sanitizer.js';

export type GeminiTaskKind =
  | 'fast_chat'
  | 'rag_summary'
  | 'vision_solve'
  | 'deep_analysis';

export type GeminiModelName = 'gemini-2.5-flash' | 'gemini-2.5-pro';
export type GeminiProviderMode = 'live' | 'emulator_stub';

export interface GeminiMediaPart {
  mimeType: string;
  bytes: Uint8Array;
}

export interface GeminiCallInput {
  taskKind: GeminiTaskKind;
  userPrompt: string;
  systemInstruction?: string;
  modelOverride?: GeminiModelName | null;
  temperature?: number;
  maxOutputTokens?: number;
  responseMimeType?: 'text/plain' | 'application/json';
  mediaParts?: readonly GeminiMediaPart[];
  timeoutMs?: number;
  actorUserId?: string | null;
  routeContext?: string;
}

export interface GeminiTokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  model: GeminiModelName;
}

export interface GeminiCallResult {
  text: string;
  modelUsed: GeminiModelName;
  providerMode: GeminiProviderMode;
  tokenUsage: GeminiTokenUsage;
  latencyMs: number;
}

const ALLOWED_MODELS: ReadonlySet<GeminiModelName> = new Set([
  'gemini-2.5-flash',
  'gemini-2.5-pro',
]);

export function resolveGeminiModelForTask(
  taskKind: GeminiTaskKind,
  modelOverride?: GeminiModelName | null
): GeminiModelName {
  if (modelOverride && ALLOWED_MODELS.has(modelOverride)) {
    return modelOverride;
  }
  if (taskKind === 'deep_analysis') {
    return 'gemini-2.5-pro';
  }
  return 'gemini-2.5-flash';
}

function readServerGeminiApiKey(): string {
  return getServerSecret('GEMINI_API_KEY') ?? '';
}

function isFunctionsEmulatorMode(): boolean {
  return (
    process.env.FUNCTIONS_EMULATOR === 'true' ||
    Boolean(process.env.FIREBASE_EMULATOR_HUB)
  );
}

async function logSanitizedAiError(params: {
  errorCode: string;
  message: string;
  actorUserId?: string | null;
  routeContext?: string;
  taskKind: GeminiTaskKind;
  modelUsed: GeminiModelName;
}): Promise<void> {
  try {
    const safeMessage = sanitizeForRagAndPrompt(params.message).slice(0, 600);
    await db.collection('error_logs').add({
      source: 'cloud_function',
      severity: 'error',
      userId: params.actorUserId ?? null,
      routePath: params.routeContext ?? 'functions/ai/gemini-client',
      errorCode: params.errorCode,
      message: safeMessage,
      stackTrace: null,
      metadata: {
        taskKind: params.taskKind,
        modelUsed: params.modelUsed,
      },
      status: 'open',
      createdAt: FieldValue.serverTimestamp(),
      expiresAt: buildTtlTimestamp(30),
    });
  } catch {
    // Secondary error logging failure must never mask the primary caller error.
  }
}

function buildEmulatorStubOutput(
  input: GeminiCallInput,
  modelUsed: GeminiModelName,
  startedAtMs: number
): GeminiCallResult {
  const sanitizedPromptPreview = sanitizeForRagAndPrompt(input.userPrompt).slice(
    0,
    180
  );

  let text: string;
  if (
    input.taskKind === 'vision_solve' &&
    input.responseMimeType === 'application/json'
  ) {
    text = JSON.stringify({
      summary:
        'Görseldeki soru yerel Emulator Stub modunda analiz edildi ve adım adım pedagojik çözüm taslağı hazırlandı.',
      detectedSubjectTopic: 'Genel Sınav Sorusu (Emulator Stub)',
      hint: 'Sorudaki verilenleri tek tek listeleyip istenen nicelikle bağlantı kuran temel bağıntıyı yazarak ilk adımı atabilirsin.',
      stepByStepSolution:
        '1. Verilen bilgileri ve birimleri netleştir.\n2. İstenen ifadeyi temel formül veya denklem cinsinden yaz.\n3. Bilinen değerleri yerine koyup sadeleştir.\n4. Bulduğun sonucu sorunun koşullarıyla kontrol et.',
      keyConcept:
        'Problem çözmede verilen–istenen eşleştirmesi ve ara adımları kontrol etmek işlem hatalarını azaltır.',
      commonMistakeWarning:
        'Soru kökündeki olumsuz ifadeleri ("değildir", "olamaz") ve birim dönüşümlerini atlamamaya dikkat et.',
      finalAnswer: 'Emulator Stub Modu (Canlı çözüm için GEMINI_API_KEY tanımlayın)',
    });
  } else if (
    input.responseMimeType === 'application/json' &&
    input.routeContext?.includes('generateCoachCopilotResponse:')
  ) {
    const modeTag = input.routeContext.split(':')[1] ?? 'general_coaching';
    if (modeTag === 'weekly_plan_draft') {
      text = JSON.stringify({
        assistantReply:
          'Öğrencinin son deneme hata analizleri, kitap ilerlemesi ve odak verilerine göre 7 günlük dengeli taslak program önerisi hazırladım. Görevleri inceleyip hedef sayılarını düzenledikten sonra taslak programa (`draftTasks`) aktarabilirsiniz.',
        proposedDraftTasks: [
          {
            dayOffset: 0,
            title: 'TYT Matematik — Fonksiyonlar Kök Neden Telafi Testi',
            subjectId: null,
            topicId: null,
            metricType: 'question',
            targetValue: 40,
            note: 'Bilgi eksiği kaynaklı yanlışlar için kazanım odaklı soru çözümü.',
          },
          {
            dayOffset: 1,
            title: 'Paragraf & Anlam Bilgisi Süreli Rutin',
            subjectId: null,
            topicId: null,
            metricType: 'question',
            targetValue: 30,
            note: 'Okuma-anlama hızını korumak için 35 dk süre tutarak çöz.',
          },
          {
            dayOffset: 2,
            title: 'Aktif Soru Bankası İlerleme Bloğu',
            subjectId: null,
            topicId: null,
            metricType: 'page',
            targetValue: 16,
            note: 'Takip edilen kaynaktan işaretli yaprak testleri tamamla.',
          },
          {
            dayOffset: 3,
            title: 'Fen Bilimleri Konu Tekrarı & Özet Video',
            subjectId: null,
            topicId: null,
            metricType: 'video',
            targetValue: 2,
            note: 'Son denemede boş bırakılan alt kazanım videolarını izle.',
          },
          {
            dayOffset: 4,
            title: 'Pomodoro Odaklı Karma Soru Çözüm Etüdü',
            subjectId: null,
            topicId: null,
            metricType: 'minute',
            targetValue: 90,
            note: '2x45 dk odak bloğu; takıldığın soruları Soru Kasasına ekle.',
          },
          {
            dayOffset: 5,
            title: 'Branş Denemesi & Kök Neden Hata Analizi',
            subjectId: null,
            topicId: null,
            metricType: 'exam',
            targetValue: 1,
            note: 'Deneme sonrası yanlışları 6 kök nedene göre sınıflandır.',
          },
          {
            dayOffset: 6,
            title: 'Haftalık Soru Kasası Tekrarı',
            subjectId: null,
            topicId: null,
            metricType: 'question',
            targetValue: 25,
            note: 'Soru Kasasında tekrar bekleyen soruları çözümsüz yeniden çöz.',
          },
        ],
      });
    } else if (modeTag === 'report_comment_draft') {
      text = JSON.stringify({
        assistantReply:
          'Öğrencinin haftalık görev tamamlama oranı, odak disiplini ve deneme trendini sentezleyen yapıcı değerlendirme rapor taslağı oluşturuldu.',
        proposedGeneralComment:
          'Bu dönemde haftalık çalışma planına uyum ve odaklanma disiplini istikrarlı bir seyir izledi. Deneme analizlerinde dikkat kaynaklı kayıpların azaldığı görülüyor; bilgi eksiği tespit edilen konularda ise hedefli soru çözümüyle net artış potansiyeli oldukça yüksek. Düzenli tekrar temposunu koruduğumuzda önümüzdeki periyotta hedef net bandına rahatlıkla ulaşabiliriz.',
        proposedNextPeriodTargets: [
          'Haftalık yayınlanan görevlerde en az %85 tamamlama oranını korumak.',
          'Son denemede öne çıkan 2 öncelikli telafi konusundan toplam 120 soru çözmek.',
          'Soru Kasasında bekleyen yanlış soruları hafta sonu tekrar bloğunda eritmek.',
        ],
      });
    } else {
      text = JSON.stringify({
        assistantReply:
          'Açık risk sinyalleri ve son çalışma verileri doğrultusunda pedagojik müdahale adımları ile veli bilgilendirme taslağı hazırlandı.',
        riskSummary:
          'Son 7 günde odak süresinde ve günlük görev tamamlama ritminde yavaşlama gözleniyor; erken motivasyon ve plan sadeleştirmesi önerilir.',
        actionSteps: [
          'Önümüzdeki 3 gün için günlük görev yükünü %20 sadeleştirip yüksek başarı hissi veren kazanım testleriyle başla.',
          '15 dakikalık birebir koçluk kontrol görüşmesinde çalışma saat dilimini öğrenciyle birlikte yeniden kalibre et.',
          'Deneme yanlışlarını baskı unsuru olmadan Soru Kasası üzerinden birlikte incele.',
        ],
        parentCommunicationDraft:
          'Merhaba, bu hafta öğrencimizin çalışma temposunu daha verimli ve sürdürülebilir kılmak adına haftalık programında odak artırıcı küçük bir revizyon yaptık. Evdeki çalışma rutininde kısa mola dengesini desteklemeniz süreci olumlu güçlendirecektir. İyi günler dilerim.',
      });
    }
  } else if (input.responseMimeType === 'application/json') {
    text = JSON.stringify({
      mode: 'emulator_stub',
      taskKind: input.taskKind,
      model: modelUsed,
      summary: `Emulator Stub Yanıtı: "${sanitizedPromptPreview}" istemi yerel test modunda başarıyla simüle edildi.`,
      recommendations: [
        'Gerçek Gemini yanıtı için Secret Manager üzerinde GEMINI_API_KEY tanımlayın.',
        'Prompt enjeksiyonu ve PII temizliği katmanı aktif olarak doğrulandı.',
      ],
    });
  } else if (input.taskKind === 'deep_analysis') {
    const isExamAnalysis =
      input.routeContext?.includes('generateExamAnalysisAiSummary') ||
      sanitizedPromptPreview.includes('Deneme') ||
      input.userPrompt.includes('Kök Neden');
    if (isExamAnalysis) {
      text = [
        '1. Net & Kök Neden Özeti',
        'Yerel Emulator Stub analizine göre mevcut deneme netlerin ve kaydedilen hata maddeleri birlikte değerlendirildi. Bilgi eksiği kaynaklı yanlışlar ile dikkat/zaman kaynaklı kayıplar ayrıştırıldı.',
        '',
        '2. Öncelikli 3 Telafi Konusu',
        '- En sık hata işaretlenen ana konunun temel kavram özetini 25 dakikalık blokla gözden geçir.',
        '- Kök nedeni "bilgi eksiği" olan sorulardan 15 adet orta seviye pekiştirme sorusu çöz.',
        '- Yanlış yaptığın soruları 48 saat sonra çözümsüz olarak tekrar dene.',
        '',
        '3. Hata Tipine Göre Çalışma Reçetesi',
        '- Bilgi eksiği için kısa konu tekrarının hemen ardından kazanım testi uygula.',
        '- Dikkat ve işlem hataları için soru kökündeki olumsuz ifadelerin altını çizme ve son 3 dakika kontrol rutini ekle.',
        '',
        '4. Bir Sonraki Deneme Stratejisi',
        'İlk turda 90 saniyeyi aşan soruları işaretleyip geçerek zaman bütçeni koru; turlama tekniğiyle boş bıraktığın sorulara ikinci turda dön. (Emulator Stub — canlı Gemini için GEMINI_API_KEY tanımlayın.)',
      ].join('\n');
    } else {
      text = [
        '1. Eğitsel Profil & Baskın Güçlü Yönler',
        'Yerel Emulator Stub modunda envanter boyut puanların ve sonuç etiketin değerlendirildi. Öğrenme eğilimlerin düzenli çalışma rutinleri kurmaya elverişli görünüyor.',
        '',
        '2. Çalışma Alışkanlığı & Öğrenme Stratejisi Önerileri',
        '- Çalışma bloklarını 40–45 dakikalık odak periyotlarına bölüp her blok sonunda 3 maddelik kısa özet çıkar.',
        '- Zorlandığın dersleri günün zihinsel enerjisi en yüksek saatlerine yerleştir.',
        '- Haftalık hedeflerini ölçülebilir mikro görevlere ayırarak takip et.',
        '',
        '3. Koç & Öğrenci Görüşmesi İçin Odak Sorusu',
        'Bir sonraki görüşmede hangi çalışma ortamında odaklanmanın en yüksek olduğunu ve haftalık programda hangi saat diliminin verimli çalıştığını birlikte değerlendirebilirsiniz. (Emulator Stub — klinik teşhis niteliği taşımaz.)',
      ].join('\n');
    }
  } else {
    text = `[Emulator Stub | ${modelUsed} | ${input.taskKind}] Yerel test modunda pedagojik rehber yanıtı üretildi.\n\nİstem Özeti: "${sanitizedPromptPreview}"\n\nÖneri: Önce sorunun temel kavramını netleştir, ardından küçük bir örnek üzerinde kendi çözüm adımını dene. Takıldığın adımı yazarsan birlikte ilerleyebiliriz.`;
  }

  const promptTokens =
    estimateTokenCount(input.systemInstruction ?? '') +
    estimateTokenCount(input.userPrompt) +
    (input.mediaParts?.length ? input.mediaParts.length * 256 : 0);
  const completionTokens = estimateTokenCount(text);

  return {
    text,
    modelUsed,
    providerMode: 'emulator_stub',
    tokenUsage: {
      promptTokens,
      completionTokens,
      totalTokens: promptTokens + completionTokens,
      model: modelUsed,
    },
    latencyMs: Math.max(12, Date.now() - startedAtMs),
  };
}

/**
 * Server-only Gemini invocation wrapper with Secret Manager binding,
 * multimodal inlineData support, strict model routing, timeout protection,
 * and Emulator Stub fallback.
 */
export async function callGeminiStructured(
  input: GeminiCallInput
): Promise<GeminiCallResult> {
  const startedAtMs = Date.now();
  const modelUsed = resolveGeminiModelForTask(
    input.taskKind,
    input.modelOverride
  );
  const rawPrompt = input.userPrompt ?? '';
  if (!rawPrompt.trim()) {
    throw new HttpsError(
      'invalid-argument',
      'Yapay zeka istemi boş olamaz.'
    );
  }

  let guardLevel: PromptGuardLevel = 'strict';
  try {
    const policySnap = await db
      .collection('system_settings')
      .doc('ai_rag_policy')
      .get();
    const rawLevel = policySnap.data()?.promptGuardLevel;
    if (rawLevel === 'balanced' || rawLevel === 'strict') {
      guardLevel = rawLevel;
    }
  } catch {
    // Default to strict if settings read fails
  }

  const injectionCheck = detectPromptInjectionRisk(rawPrompt, guardLevel);
  if (injectionCheck.severity === 'high') {
    const maskedAttempt = sanitizeForRagAndPrompt(rawPrompt).slice(0, 240);
    await db
      .collection('audit_logs')
      .add({
        orgId: null,
        actorId: input.actorUserId ?? 'anonymous',
        actionType: 'SECURITY_PROMPT_INJECTION_BLOCKED',
        targetCollection: 'ai_security_guard',
        targetId: input.routeContext ?? 'functions/ai/gemini-client',
        changesDiff: {
          severity: {
            from: 'none',
            to: injectionCheck.severity,
            before: null,
            after: {
              reasons: injectionCheck.reasons,
              riskScore: injectionCheck.riskScore,
              maskedSnippet: maskedAttempt,
            },
          },
        },
        createdAt: FieldValue.serverTimestamp(),
        expiresAt: buildTtlTimestamp(90),
      })
      .catch(() => undefined);

    throw new HttpsError(
      'invalid-argument',
      'PROMPT_INJECTION_BLOCKED: Güvenlik politikası nedeniyle sistem talimatlarını değiştirme veya gizli veri sızdırma içerikli istemler reddedildi.'
    );
  }

  const cleanPrompt = sanitizeForRagAndPrompt(rawPrompt);

  if (!cleanPrompt) {
    throw new HttpsError(
      'invalid-argument',
      'Yapay zeka istemi boş olamaz.'
    );
  }

  const apiKey = readServerGeminiApiKey();

  if (!apiKey) {
    if (isFunctionsEmulatorMode()) {
      const stubResult = buildEmulatorStubOutput(
        { ...input, userPrompt: cleanPrompt },
        modelUsed,
        startedAtMs
      );
      return {
        ...stubResult,
        text:
          input.responseMimeType === 'application/json'
            ? stubResult.text
            : sanitizeAiOutput(stubResult.text),
      };
    }

    await logSanitizedAiError({
      errorCode: 'GEMINI_API_KEY_MISSING',
      message:
        'Sunucu ortamında GEMINI_API_KEY gizli anahtarı bulunamadı; çağrı durduruldu.',
      actorUserId: input.actorUserId,
      routeContext: input.routeContext,
      taskKind: input.taskKind,
      modelUsed,
    });

    throw new HttpsError(
      'failed-precondition',
      'GEMINI_API_KEY_MISSING: Sunucu Gemini API anahtarı yapılandırılmamış.'
    );
  }

  const timeoutMs = Math.max(5_000, Math.min(60_000, input.timeoutMs ?? 30_000));
  const maxOutputTokens = Math.max(
    128,
    Math.min(8192, input.maxOutputTokens ?? 1024)
  );
  const temperature =
    typeof input.temperature === 'number'
      ? Math.max(0, Math.min(1.5, input.temperature))
      : 0.4;

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const mediaParts = input.mediaParts ?? [];
  const contents =
    mediaParts.length > 0
      ? {
          parts: [
            ...mediaParts.map((part) => ({
              inlineData: {
                mimeType: part.mimeType,
                data: Buffer.from(part.bytes).toString('base64'),
              },
            })),
            { text: cleanPrompt },
          ],
        }
      : cleanPrompt;

  let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
  try {
    const generatePromise = ai.models.generateContent({
      model: modelUsed,
      contents,
      config: {
        systemInstruction: input.systemInstruction?.trim() || undefined,
        temperature,
        maxOutputTokens,
        responseMimeType: input.responseMimeType ?? 'text/plain',
      },
    });

    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      timeoutHandle = setTimeout(() => {
        reject(new Error('GEMINI_REQUEST_TIMEOUT'));
      }, timeoutMs);
    });

    const response = await Promise.race([generatePromise, timeoutPromise]);
    const rawResponseText = (response.text ?? '').trim();
    const text = sanitizeAiOutput(rawResponseText, [apiKey]);
    const usage = response.usageMetadata;

    const promptTokens =
      typeof usage?.promptTokenCount === 'number'
        ? usage.promptTokenCount
        : estimateTokenCount(input.systemInstruction ?? '') +
          estimateTokenCount(cleanPrompt);
    const completionTokens =
      typeof usage?.candidatesTokenCount === 'number'
        ? usage.candidatesTokenCount
        : estimateTokenCount(text);
    const totalTokens =
      typeof usage?.totalTokenCount === 'number'
        ? usage.totalTokenCount
        : promptTokens + completionTokens;

    return {
      text,
      modelUsed,
      providerMode: 'live',
      tokenUsage: {
        promptTokens,
        completionTokens,
        totalTokens,
        model: modelUsed,
      },
      latencyMs: Math.max(1, Date.now() - startedAtMs),
    };
  } catch (error) {
    const rawMsg =
      error instanceof Error ? error.message : 'Bilinmeyen Gemini API hatası';
    const isTimeout = rawMsg === 'GEMINI_REQUEST_TIMEOUT';

    await logSanitizedAiError({
      errorCode: isTimeout ? 'GEMINI_TIMEOUT' : 'GEMINI_INVOCATION_FAILED',
      message: rawMsg,
      actorUserId: input.actorUserId,
      routeContext: input.routeContext,
      taskKind: input.taskKind,
      modelUsed,
    });

    if (error instanceof HttpsError) {
      throw error;
    }

    throw new HttpsError(
      isTimeout ? 'deadline-exceeded' : 'internal',
      isTimeout
        ? 'Yapay zeka yanıt süresi zaman aşımına uğradı. Lütfen tekrar deneyin.'
        : 'Yapay zeka servisinden yanıt alınamadı. Lütfen daha sonra tekrar deneyin.'
    );
  } finally {
    if (timeoutHandle !== null) {
      clearTimeout(timeoutHandle);
    }
  }
}
