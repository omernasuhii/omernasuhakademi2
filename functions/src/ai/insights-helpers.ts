// FILE: functions/src/ai/insights-helpers.ts
import { HttpsError } from 'firebase-functions/v2/https';
import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import {
  detectPromptInjectionRisk,
  sanitizeForRagAndPrompt,
} from './pii-rag-sanitizer.js';

export type InsightActorRole = 'student' | 'coach' | 'super_admin';

export interface InsightAuthorizationContext {
  actorRole: InsightActorRole;
  isSuperAdmin: boolean;
  quotaTargetUid: string;
  activeOrgId: string | null;
}

export interface CooldownCheckParams {
  targetCollection: 'exam_analyses' | 'assessment_responses';
  targetDocId: string;
  aiHook: 'exam_ai_summary' | 'assessment_ai_insight';
  cooldownSeconds?: number;
}

export interface ServerExamScoreEntry {
  correct?: number;
  wrong?: number;
  empty?: number;
  net?: number;
}

export interface ServerExamErrorItem {
  subjectId?: string;
  topicId?: string;
  errorReason?: string;
  questionNo?: number;
  note?: string;
}

export interface ServerExamResultData {
  id: string;
  studentId: string;
  orgId?: string | null;
  examName?: string;
  examType?: string;
  examDate?: string;
  totalNet?: number;
  rankPosition?: number | null;
  percentile?: number | null;
  scores?: Record<string, ServerExamScoreEntry>;
}

export interface ServerExamAnalysisData {
  id: string;
  examResultId: string;
  studentId: string;
  orgId?: string | null;
  errorItems?: Record<string, ServerExamErrorItem>;
  aiSummary?: string | null;
}

export interface ServerAssessmentQuestion {
  id: string;
  order?: number;
  text?: string;
  questionType?: string;
  options?: Array<{ value: string | number; label: string }>;
}

export interface ServerAssessmentTemplateData {
  id: string;
  title?: string;
  category?: string;
  scoringMode?: string;
  questions?: ServerAssessmentQuestion[];
  aiPromptTemplate?: string | null;
}

export interface ServerAssessmentResponseData {
  id: string;
  templateId: string;
  templateVersion?: number;
  studentId: string;
  orgId?: string | null;
  answers?: Record<string, unknown>;
  dimensionScores?: Record<string, number>;
  totalScore?: number | null;
  resultLabel?: string | null;
  aiInsight?: string | null;
}

export interface CompiledPromptPair {
  systemInstruction: string;
  userPrompt: string;
}

const DEFAULT_COOLDOWN_SECONDS = 300;

const ERROR_REASON_LABELS: Record<string, string> = {
  bilgi_eksigi: 'Bilgi Eksiği',
  dikkat_hatasi: 'Dikkat Hatası',
  zaman_yetmedi: 'Zaman Yetmedi',
  islem_hatasi: 'İşlem Hatası',
  okuma_anlama: 'Okuma / Anlama',
  stres_kaygi: 'Stres / Kaygı',
};

const PDR_CLINICAL_BOUNDARY_RULE =
  'KESİN PEDAGOJİK VE PDR GÜVENLİK SINIRI: Tıbbi, psikiyatrik veya klinik teşhis koyma; ilaç, tedavi veya psikopatolojik etiketleme önerme. Yalnızca eğitsel rehberlik, öğrenme stratejisi, motivasyon ve çalışma alışkanlığı önerileri sun. Yanıtı Türkçe, destekleyici, net başlıklarla ve 250-450 kelime aralığında yapılandır.';

function hasSuperAdminClaim(claims: Record<string, unknown>): boolean {
  const bootstrapEmail =
    process.env.BOOTSTRAP_SUPER_ADMIN_EMAIL?.trim().toLowerCase() ?? '';
  const email = typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : '';
  return (
    claims.isSuperAdmin === true ||
    claims.role === 'super_admin' ||
    claims.super_admin === true ||
    (bootstrapEmail.length > 0 &&
      email === bootstrapEmail &&
      claims.email_verified === true)
  );
}

function neutralizeUntrustedText(rawText: string, maxLen = 320): string {
  const sanitized = sanitizeForRagAndPrompt(rawText).slice(0, maxLen);
  if (!sanitized) return '';
  const risk = detectPromptInjectionRisk(sanitized);
  if (risk.isHighRisk) {
    return '[Güvenlik filtresi tarafından maskelenen kullanıcı metni]';
  }
  return sanitized;
}

/**
 * Zero-Trust authorization guard for generating AI insights on a student record.
 * Allowed ONLY for: the target student, their active/grace_period coach, or SuperAdmin.
 * Parents and unrelated users are strictly denied with INSIGHT_GENERATION_FORBIDDEN.
 */
export async function assertCanGenerateStudentInsight(
  db: Firestore,
  actorUid: string,
  actorClaims: Record<string, unknown>,
  studentId: string
): Promise<InsightAuthorizationContext> {
  const cleanActor = actorUid.trim();
  const cleanStudent = studentId.trim();

  if (!cleanActor || !cleanStudent) {
    throw new HttpsError(
      'permission-denied',
      'INSIGHT_GENERATION_FORBIDDEN: Geçerli bir kullanıcı veya öğrenci kimliği doğrulanamadı.'
    );
  }

  if (hasSuperAdminClaim(actorClaims)) {
    return {
      actorRole: 'super_admin',
      isSuperAdmin: true,
      quotaTargetUid: cleanActor,
      activeOrgId: null,
    };
  }

  if (cleanActor === cleanStudent) {
    return {
      actorRole: 'student',
      isSuperAdmin: false,
      quotaTargetUid: cleanStudent,
      activeOrgId: null,
    };
  }

  const studentSnap = await db.collection('users').doc(cleanStudent).get();
  if (!studentSnap.exists) {
    throw new HttpsError(
      'permission-denied',
      'INSIGHT_GENERATION_FORBIDDEN: Hedef öğrenci kaydı bulunamadı veya yetkiniz yok.'
    );
  }

  const studentData = studentSnap.data() ?? {};
  const activeCoachId =
    typeof studentData.activeCoachId === 'string'
      ? studentData.activeCoachId
      : null;
  const activeCoachLinkId =
    typeof studentData.activeCoachLinkId === 'string'
      ? studentData.activeCoachLinkId
      : null;

  if (activeCoachId === cleanActor && activeCoachLinkId) {
    const linkSnap = await db
      .collection('student_provider_links')
      .doc(activeCoachLinkId)
      .get();
    if (linkSnap.exists) {
      const linkData = linkSnap.data() ?? {};
      const status =
        typeof linkData.accessStatus === 'string' ? linkData.accessStatus : '';
      const isValidLink =
        linkData.isDeleted !== true &&
        linkData.studentId === cleanStudent &&
        linkData.providerId === cleanActor &&
        (status === 'active' || status === 'grace_period');

      if (isValidLink) {
        return {
          actorRole: 'coach',
          isSuperAdmin: false,
          quotaTargetUid: cleanActor,
          activeOrgId:
            typeof linkData.orgId === 'string' ? linkData.orgId : null,
        };
      }
    }
  }

  throw new HttpsError(
    'permission-denied',
    'INSIGHT_GENERATION_FORBIDDEN: Yalnızca ilgili öğrenci, aktif eğitim koçu veya Süper Admin yapay zeka yorumu üretebilir.'
  );
}

/**
 * Enforces a server-side 5-minute cooldown per document WITHOUT adding non-schema fields.
 * Reads the latest matching AI generation entry in `audit_logs`.
 */
export async function assertNotInCooldown(
  db: Firestore,
  params: CooldownCheckParams
): Promise<void> {
  const cooldownSeconds = Math.max(
    30,
    Math.min(3600, params.cooldownSeconds ?? DEFAULT_COOLDOWN_SECONDS)
  );

  const auditSnap = await db
    .collection('audit_logs')
    .where('targetCollection', '==', params.targetCollection)
    .where('targetDocId', '==', params.targetDocId)
    .orderBy('createdAt', 'desc')
    .limit(10)
    .get();

  for (const docSnap of auditSnap.docs) {
    const data = docSnap.data();
    const diff = data.changesDiff as
      | Record<string, { to?: unknown }>
      | null
      | undefined;
    const recordedHook = diff?.aiHook?.to;
    if (recordedHook !== params.aiHook) {
      continue;
    }

    const createdAt = data.createdAt;
    if (createdAt instanceof Timestamp) {
      const elapsedSeconds = (Date.now() - createdAt.toMillis()) / 1000;
      if (elapsedSeconds >= 0 && elapsedSeconds < cooldownSeconds) {
        const remainingSeconds = Math.max(
          1,
          Math.ceil(cooldownSeconds - elapsedSeconds)
        );
        throw new HttpsError(
          'failed-precondition',
          `AI_COOLDOWN_ACTIVE: Aynı kayıt için yeniden yapay zeka yorumu üretmeden önce ${remainingSeconds} saniye beklemelisiniz.`,
          { remainingSeconds }
        );
      }
    }
    break;
  }
}

/**
 * Compiles `assessment_templates.aiPromptTemplate` on the server with sanitized answers
 * and strict non-clinical PDR educational guidance guardrails.
 */
export function compileAssessmentPromptServer(
  templateDoc: ServerAssessmentTemplateData,
  responseDoc: ServerAssessmentResponseData
): CompiledPromptPair {
  const dimensionScores = responseDoc.dimensionScores ?? {};
  const sortedDimensions = Object.entries(dimensionScores)
    .filter(([, score]) => typeof score === 'number' && Number.isFinite(score))
    .sort((a, b) => b[1] - a[1]);

  const dominantDimension = sortedDimensions[0]?.[0] ?? 'Belirlenmedi';
  const dimensionScoresJson = JSON.stringify(
    Object.fromEntries(sortedDimensions),
    null,
    2
  );

  const rawAnswers = responseDoc.answers ?? {};
  const questions = Array.isArray(templateDoc.questions)
    ? [...templateDoc.questions].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    : [];

  const summaryLines: string[] = [];
  if (questions.length > 0) {
    for (const q of questions.slice(0, 40)) {
      const val = rawAnswers[q.id];
      if (val === undefined || val === null || val === '') continue;
      const opts = Array.isArray(q.options) ? q.options : [];
      let rawAnswerText: string;
      if (Array.isArray(val)) {
        rawAnswerText = val
          .map(
            (v) =>
              opts.find((o) => String(o.value) === String(v))?.label ??
              String(v)
          )
          .join(', ');
      } else {
        const matched = opts.find((o) => String(o.value) === String(val));
        rawAnswerText = matched ? matched.label : String(val);
      }

      const cleanQuestion = neutralizeUntrustedText(q.text ?? q.id, 140);
      const cleanAnswer = neutralizeUntrustedText(rawAnswerText, 240);
      summaryLines.push(`- ${cleanQuestion}: ${cleanAnswer}`);
    }
  } else {
    for (const [key, val] of Object.entries(rawAnswers).slice(0, 40)) {
      const rawVal = Array.isArray(val) ? val.join(', ') : String(val ?? '');
      const cleanVal = neutralizeUntrustedText(rawVal, 240);
      if (cleanVal) {
        summaryLines.push(`- ${neutralizeUntrustedText(key, 80)}: ${cleanVal}`);
      }
    }
  }

  const answersSummary =
    summaryLines.length > 0
      ? summaryLines.join('\n').slice(0, 3200)
      : 'Özetlenecek açık yanıt verisi bulunmuyor.';

  const rawTemplate = templateDoc.aiPromptTemplate?.trim() ?? '';
  const safeTemplateTitle = neutralizeUntrustedText(
    templateDoc.title ?? templateDoc.id,
    120
  );
  const safeResultLabel = neutralizeUntrustedText(
    responseDoc.resultLabel ?? 'Değerlendirildi',
    120
  );

  const defaultTemplate = [
    'Aşağıdaki eğitsel kişilik/öğrenme envanteri verilerini analiz ederek öğrenciye ve koçuna uygulanabilir rehberlik yorumu üret:',
    'Envanter: {{templateTitle}}',
    'Sonuç Etiketi: {{resultLabel}}',
    'Toplam Puan: {{totalScore}}',
    'Baskın Boyut: {{dominantDimension}}',
    'Boyut Puanları: {{dimensionScoresJson}}',
    'Yanıt Özeti:',
    '{{answersSummary}}',
    '',
    'Çıktıyı şu 3 net başlık altında yaz:',
    '1. Eğitsel Profil & Güçlü Yönler',
    '2. Çalışma Alışkanlığı ve Öğrenme Stratejisi Önerileri',
    '3. Koç Görüşmesi İçin Odak Soruları',
  ].join('\n');

  const sourceTemplate = rawTemplate.length > 0 ? rawTemplate : defaultTemplate;
  const replacements: Record<string, string> = {
    '{{templateTitle}}': safeTemplateTitle,
    '{{totalScore}}':
      typeof responseDoc.totalScore === 'number'
        ? String(responseDoc.totalScore)
        : 'N/A',
    '{{dominantDimension}}': neutralizeUntrustedText(dominantDimension, 80),
    '{{resultLabel}}': safeResultLabel,
    '{{dimensionScoresJson}}': dimensionScoresJson,
    '{{answersSummary}}': answersSummary,
    '{{studentName}}': 'Öğrenci',
    '{{locale}}': 'tr',
  };

  let compiled = sourceTemplate;
  for (const [token, value] of Object.entries(replacements)) {
    compiled = compiled.split(token).join(value);
  }

  const systemInstruction = [
    'Sen FocusON Akademi bünyesinde çalışan kıdemli bir Eğitsel Rehberlik & Öğrenme Stratejisi Danışmanısın.',
    PDR_CLINICAL_BOUNDARY_RULE,
    'Ham HTML etiketi veya markdown kod bloğu kullanma; düz, akıcı ve kolay okunur başlık + madde işaretleri kullan.',
  ].join('\n');

  return {
    systemInstruction,
    userPrompt: sanitizeForRagAndPrompt(compiled).slice(0, 6000),
  };
}

/**
 * Fetches up to 4 pre-filtered RAG snippets matching the exam's weak subjects/topics.
 */
export async function fetchExamRagSnippets(
  db: Firestore,
  weakTokens: readonly string[]
): Promise<string[]> {
  try {
    const snap = await db
      .collection('ai_knowledge_index')
      .where('allowedRoles', 'array-contains', 'student')
      .limit(24)
      .get();

    if (snap.empty) {
      return [];
    }

    const normalizedTokens = weakTokens
      .map((t) => t.trim().toLowerCase())
      .filter((t) => t.length >= 2);

    const scored = snap.docs
      .map((docSnap) => {
        const data = docSnap.data();
        const visibility =
          typeof data.visibility === 'string' ? data.visibility : 'restricted';
        if (visibility !== 'public' && visibility !== 'role_scoped') {
          return null;
        }
        const rawSummary =
          typeof data.contentSummary === 'string' ? data.contentSummary : '';
        if (!rawSummary.trim()) return null;

        const haystack = rawSummary.toLowerCase();
        let score = 0;
        for (const token of normalizedTokens) {
          if (haystack.includes(token)) {
            score += 3;
          }
        }
        const sourceCol =
          typeof data.sourceCollection === 'string'
            ? data.sourceCollection
            : '';
        if (
          sourceCol === 'curriculum_topics' ||
          sourceCol === 'resources_catalog'
        ) {
          score += 1;
        }

        return {
          score,
          text: sanitizeForRagAndPrompt(rawSummary).slice(0, 260),
        };
      })
      .filter((item): item is { score: number; text: string } => item !== null)
      .sort((a, b) => b.score - a.score)
      .slice(0, 4);

    return scored.map((item) => item.text);
  } catch {
    return [];
  }
}

/**
 * Builds the 4-section Turkish Deep Reading & Net Improvement prescription prompt for an exam.
 */
export function buildExamDeepReadingPrompt(params: {
  examResult: ServerExamResultData;
  examAnalysis: ServerExamAnalysisData;
  recentExams: readonly ServerExamResultData[];
  ragSnippets: readonly string[];
  studentProfile: Record<string, unknown> | null;
  subjectNameMap?: Record<string, string>;
  topicNameMap?: Record<string, string>;
  taxonomyContext?: {
    gradeLabel?: string;
    trackLabel?: string;
    curriculumVersion?: string;
  } | null;
}): CompiledPromptPair {
  const {
    examResult,
    examAnalysis,
    recentExams,
    ragSnippets,
    studentProfile,
    subjectNameMap = {},
    topicNameMap = {},
    taxonomyContext = null,
  } = params;

  const scoresLines = Object.entries(examResult.scores ?? {}).map(
    ([subjectId, sc]) => {
      const label = subjectNameMap[subjectId] ?? subjectId;
      const c = typeof sc.correct === 'number' ? sc.correct : 0;
      const w = typeof sc.wrong === 'number' ? sc.wrong : 0;
      const e = typeof sc.empty === 'number' ? sc.empty : 0;
      const net = typeof sc.net === 'number' ? sc.net.toFixed(2) : '0.00';
      return `- ${label}: ${c}D / ${w}Y / ${e}B -> ${net} Net`;
    }
  );

  const trendLines = recentExams.slice(0, 3).map((item) => {
    const net =
      typeof item.totalNet === 'number' ? item.totalNet.toFixed(2) : '0.00';
    return `- ${item.examDate ?? 'Tarihsiz'} (${neutralizeUntrustedText(item.examName ?? item.id, 60)}): ${net} Net`;
  });

  const errorEntries = Object.values(examAnalysis.errorItems ?? {});
  const reasonCounts: Record<string, number> = {};
  const topicCounts: Record<string, number> = {};
  const detailedErrors: string[] = [];

  for (const item of errorEntries) {
    const reasonKey = item.errorReason ?? 'bilgi_eksigi';
    reasonCounts[reasonKey] = (reasonCounts[reasonKey] ?? 0) + 1;

    const subjectLabel = item.subjectId
      ? (subjectNameMap[item.subjectId] ?? item.subjectId)
      : 'Genel';
    const topicLabel = item.topicId
      ? (topicNameMap[item.topicId] ?? item.topicId)
      : 'Genel Konu';
    const topicComposite = `${subjectLabel} / ${topicLabel}`;
    topicCounts[topicComposite] = (topicCounts[topicComposite] ?? 0) + 1;

    const reasonLabel = ERROR_REASON_LABELS[reasonKey] ?? reasonKey;
    const safeNote = item.note
      ? ` — Not: ${neutralizeUntrustedText(item.note, 140)}`
      : '';
    detailedErrors.push(
      `- ${topicComposite} [${reasonLabel}]${typeof item.questionNo === 'number' ? ` (Soru #${item.questionNo})` : ''}${safeNote}`
    );
  }

  const reasonSummaryLines = Object.entries(reasonCounts)
    .sort((a, b) => b[1] - a[1])
    .map(
      ([key, count]) =>
        `- ${ERROR_REASON_LABELS[key] ?? key}: ${count} madde`
    );

  const topTopicsLines = Object.entries(topicCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([topic, count]) => `- ${topic}: ${count} hata`);

  const gradeContext =
    taxonomyContext?.gradeLabel ??
    (typeof studentProfile?.gradeId === 'string'
      ? studentProfile.gradeId
      : 'Belirtilmedi');
  const branchContext =
    taxonomyContext?.trackLabel ??
    (typeof studentProfile?.trackId === 'string'
      ? studentProfile.trackId
      : typeof studentProfile?.branchCode === 'string'
        ? studentProfile.branchCode
        : 'Belirtilmedi');
  const curriculumVersionContext =
    taxonomyContext?.curriculumVersion ??
    (typeof studentProfile?.curriculumVersion === 'string'
      ? studentProfile.curriculumVersion
      : '2018_classic');

  const userPrompt = [
    `Sınav Adı: ${neutralizeUntrustedText(examResult.examName ?? examResult.id, 100)}`,
    `Sınav Türü: ${examResult.examType ?? 'Genel'} | Tarih: ${examResult.examDate ?? 'Belirtilmedi'} | Toplam Net: ${typeof examResult.totalNet === 'number' ? examResult.totalNet.toFixed(2) : '0.00'}`,
    `Öğrenci Profili Bağlamı: Sınıf/Seviye=${gradeContext}, Alan=${branchContext}, Müfredat=${curriculumVersionContext}`,
    '',
    'Ders Bazlı Net Dağılımı:',
    scoresLines.length > 0 ? scoresLines.join('\n') : '- Ders detayı girilmemiş.',
    '',
    'Son 3 Deneme Net Trendi:',
    trendLines.length > 0 ? trendLines.join('\n') : '- Önceki deneme verisi yok.',
    '',
    '6 Kök Neden Dağılımı:',
    reasonSummaryLines.join('\n'),
    '',
    'En Çok Hata Yapılan Konular:',
    topTopicsLines.join('\n'),
    '',
    'Kaydedilen Hata Kalemleri (İlk 20):',
    detailedErrors.slice(0, 20).join('\n'),
    ...(ragSnippets.length > 0
      ? [
          '',
          'İlgili Müfredat / Kaynak RAG Referansları:',
          ...ragSnippets.map((snippet, idx) => `${idx + 1}. ${snippet}`),
        ]
      : []),
    '',
    'Lütfen bu verilerden aşağıdaki 4 net başlıkla uygulanabilir Türkçe Derin Okuma & Net Artırma Reçetesi yaz:',
    '1. Net & Kök Neden Özeti',
    '2. Öncelikli 3 Telafi Konusu',
    '3. Hata Tipine Göre Çalışma Reçetesi',
    '4. Bir Sonraki Deneme Stratejisi',
  ].join('\n');

  const systemInstruction = [
    'Sen FocusON Akademi uzman sınav koçluğu analistisin.',
    'Bilgi eksiği ile dikkat/işlem/zaman/stres hatalarını net biçimde ayırarak somut, motive edici ve ölçülebilir haftalık çalışma reçetesi üret.',
    'Tıbbi veya klinik teşhis koyma. Ham HTML veya markdown kod bloğu kullanma; temiz başlıklar ve kısa maddelerle 250-450 kelime arası yaz.',
  ].join('\n');

  return {
    systemInstruction,
    userPrompt: sanitizeForRagAndPrompt(userPrompt).slice(0, 7000),
  };
}
