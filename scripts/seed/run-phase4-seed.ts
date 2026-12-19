// FILE: scripts/seed/run-phase4-seed.ts
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import {
  AI_ASSISTANT_TYPES,
  RAG_ENTITY_TYPES,
  RAG_VISIBILITY_SCOPES,
  ROLE_IDS,
  SUBSCRIBER_TYPES,
  SUBSCRIPTION_BILLING_TYPES,
  SUBSCRIPTION_PLAN_CODES,
} from '../../src/lib/types/constants';

const LIVE_PRODUCTION_PROJECT_IDS = new Set<string>([
  'gen-lang-client-0140076974',
  'omernasuhakademi-prod',
]);

export interface Phase4SeedCliOptions {
  target: 'emulator' | 'staging' | null;
  dryRun: boolean;
  projectId: string;
  databaseId: string;
}

export interface Phase4SeedBundle {
  systemSettings: Array<Record<string, unknown> & { key: string }>;
  subscriptions: Array<Record<string, unknown> & { id: string }>;
  aiKnowledgeIndex: Array<Record<string, unknown> & { id: string }>;
  aiSyncQueue: Array<Record<string, unknown> & { id: string }>;
  aiChats: Array<Record<string, unknown> & { id: string }>;
  aiChatMessages: Array<
    Record<string, unknown> & { id: string; chatId: string }
  >;
  questionVault: Array<Record<string, unknown> & { id: string }>;
  examAnalysesPatches: Array<Record<string, unknown> & { id: string }>;
  assessmentResponsesPatches: Array<Record<string, unknown> & { id: string }>;
}

function addDays(base: Date, days: number): Date {
  const d = new Date(base.getTime());
  d.setDate(d.getDate() + days);
  return d;
}

export function parsePhase4CliArgs(argv: string[]): Phase4SeedCliOptions {
  let target: 'emulator' | 'staging' | null = null;
  let dryRun = false;
  let projectId = process.env.FIREBASE_PROJECT_ID ?? 'demo-egitim-staging';
  let databaseId = process.env.FIRESTORE_DATABASE_ID ?? '(default)';

  for (const arg of argv) {
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg.startsWith('--target=')) {
      const val = arg.split('=')[1]?.trim();
      if (val === 'emulator' || val === 'staging') {
        target = val;
      }
    } else if (arg.startsWith('--project=')) {
      projectId = arg.split('=')[1]?.trim() || projectId;
    } else if (arg.startsWith('--database=')) {
      databaseId = arg.split('=')[1]?.trim() || databaseId;
    }
  }

  return { target, dryRun, projectId, databaseId };
}

export function enforcePhase4ProductionGuard(
  options: Phase4SeedCliOptions
): void {
  if (!options.target) {
    console.error(
      '[ÜRETİM KORUMA KİLİDİ] "--target=emulator" veya "--target=staging" parametresi zorunludur. İşlem durduruldu.'
    );
    process.exit(1);
  }

  if (
    options.target === 'staging' &&
    LIVE_PRODUCTION_PROJECT_IDS.has(options.projectId)
  ) {
    console.error(
      `[ÜRETİM KORUMA KİLİDİ] Hedef proje ("${options.projectId}") canlı üretim veritabanıdır! Canlı ortama Faz 4 seed yazılması kesinlikle yasaktır.`
    );
    process.exit(1);
  }

  if (options.target === 'emulator' && !options.dryRun) {
    if (!process.env.FIRESTORE_EMULATOR_HOST) {
      process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
    }
  }
}

export function buildPhase4SeedBundle(
  baseDate = new Date()
): Phase4SeedBundle {
  const nowTs = Timestamp.fromDate(baseDate);
  const nextMonthTs = Timestamp.fromDate(addDays(baseDate, 30));
  const ttl30DaysTs = Timestamp.fromDate(addDays(baseDate, 30));
  const ttl180DaysTs = Timestamp.fromDate(addDays(baseDate, 180));

  const studentUid = 'demo-student-01';
  const coachUid = 'demo-coach-01';
  const orgId = 'org-demo-inst-01';

  // 1. system_settings — AI/RAG policy (zero secret keys stored in DB)
  const systemSettings = [
    {
      key: 'ai_rag_policy',
      fast_chat: 'gemini-2.5-flash',
      rag_summary: 'gemini-2.5-flash',
      vision_solve: 'gemini-2.5-flash',
      deep_analysis: 'gemini-2.5-pro',
      promptGuardLevel: 'strict',
      piiMaskingEnabled: true,
      maxRetrievedChunks: 5,
      defaultFreeStudentAiQuota: 20,
      updatedBy: 'system_phase4_seed',
      updatedAt: nowTs,
    },
  ];

  // 2. subscriptions — Multi-tier waterfall quota pools (Institution 500/12 + Student Free 20/2 + Coach 150/8)
  const subscriptions = [
    {
      id: `sub_org_${orgId}`,
      subscriberType: SUBSCRIBER_TYPES.ORGANIZATION,
      billingType: SUBSCRIPTION_BILLING_TYPES.PAID_RECURRING,
      userId: null,
      orgId,
      planCode: SUBSCRIPTION_PLAN_CODES.INSTITUTION,
      status: 'active',
      activeStudentQuota: 250,
      productQuota: 100,
      seatQuota: 100,
      aiQuestionQuota: 500,
      aiQuestionUsed: 12,
      autoRenew: true,
      startsAt: nowTs,
      endsAt: nextMonthTs,
    },
    {
      id: `free_entitlement_${studentUid}`,
      subscriberType: SUBSCRIBER_TYPES.STUDENT_ENTITLEMENT,
      billingType: SUBSCRIPTION_BILLING_TYPES.SPONSORED_FREE,
      userId: studentUid,
      orgId: null,
      planCode: SUBSCRIPTION_PLAN_CODES.STUDENT_FREE,
      status: 'active',
      activeStudentQuota: 0,
      productQuota: 0,
      seatQuota: 0,
      aiQuestionQuota: 20,
      aiQuestionUsed: 2,
      autoRenew: true,
      startsAt: nowTs,
      endsAt: nextMonthTs,
    },
    {
      id: `sub_coach_${coachUid}`,
      subscriberType: SUBSCRIBER_TYPES.INDIVIDUAL_PROVIDER,
      billingType: SUBSCRIPTION_BILLING_TYPES.PAID_RECURRING,
      userId: coachUid,
      orgId: null,
      planCode: SUBSCRIPTION_PLAN_CODES.TUTOR_25,
      status: 'active',
      activeStudentQuota: 25,
      productQuota: 0,
      seatQuota: 0,
      aiQuestionQuota: 150,
      aiQuestionUsed: 8,
      autoRenew: true,
      startsAt: nowTs,
      endsAt: nextMonthTs,
    },
  ];

  // 3. 5 PII-sanitized sample RAG knowledge documents + 2 ai_sync_queue items
  const aiKnowledgeIndex = [
    {
      id: 'rag_curriculum_topics_tyt_mat_uslu_0',
      entityType: RAG_ENTITY_TYPES.CURRICULUM_TOPIC,
      sourceCollection: 'curriculum_topics',
      sourceId: 'topic-tyt-mat-uslu',
      orgId: null,
      studentId: null,
      levelId: 'level-yks-tyt',
      subjectId: 'subj-tyt-mat',
      topicId: 'topic-tyt-mat-uslu',
      visibilityScope: RAG_VISIBILITY_SCOPES.PUBLIC_CATALOG,
      allowedRoles: [
        ROLE_IDS.SUPER_ADMIN,
        ROLE_IDS.COACH,
        ROLE_IDS.TEACHER,
        ROLE_IDS.STUDENT,
      ],
      allowedUserIds: [],
      requiresParentKvkkConsent: false,
      structuredSummary:
        'TYT Matematik — Üslü Sayılar: Tabanları aynı olan üslü ifadeler çarpılırken üsler toplanır, bölünürken üsler çıkarılır. Negatif üs sayıyı ters çevirir, işaretini değiştirmez.',
      keywords: ['tyt', 'matematik', 'üslü', 'sayılar', 'taban', 'kuvvet'],
      contentHash: 'sha256_phase4_seed_uslu_01',
      embeddingVector: null,
      tokenCount: 42,
      lastIndexedAt: nowTs,
      expiresAt: ttl180DaysTs,
    },
    {
      id: 'rag_curriculum_topics_tyt_mat_koklu_0',
      entityType: RAG_ENTITY_TYPES.CURRICULUM_TOPIC,
      sourceCollection: 'curriculum_topics',
      sourceId: 'topic-tyt-mat-koklu',
      orgId: null,
      studentId: null,
      levelId: 'level-yks-tyt',
      subjectId: 'subj-tyt-mat',
      topicId: 'topic-tyt-mat-koklu',
      visibilityScope: RAG_VISIBILITY_SCOPES.PUBLIC_CATALOG,
      allowedRoles: [
        ROLE_IDS.SUPER_ADMIN,
        ROLE_IDS.COACH,
        ROLE_IDS.TEACHER,
        ROLE_IDS.STUDENT,
      ],
      allowedUserIds: [],
      requiresParentKvkkConsent: false,
      structuredSummary:
        'TYT Matematik — Köklü Sayılar: Çift dereceli kök içindeki tam kare ifadeler kök dışına mutlak değer içinde çıkar (√(x²) = |x|). Paydada köklü ifade varsa eşleniği ile genişletilir.',
      keywords: ['tyt', 'matematik', 'köklü', 'mutlak', 'eşlenik'],
      contentHash: 'sha256_phase4_seed_koklu_02',
      embeddingVector: null,
      tokenCount: 46,
      lastIndexedAt: nowTs,
      expiresAt: ttl180DaysTs,
    },
    {
      id: 'rag_curriculum_topics_tyt_mat_problemler_0',
      entityType: RAG_ENTITY_TYPES.CURRICULUM_TOPIC,
      sourceCollection: 'curriculum_topics',
      sourceId: 'topic-tyt-mat-problemler',
      orgId: null,
      studentId: null,
      levelId: 'level-yks-tyt',
      subjectId: 'subj-tyt-mat',
      topicId: 'topic-tyt-mat-problemler',
      visibilityScope: RAG_VISIBILITY_SCOPES.PUBLIC_CATALOG,
      allowedRoles: [
        ROLE_IDS.SUPER_ADMIN,
        ROLE_IDS.COACH,
        ROLE_IDS.TEACHER,
        ROLE_IDS.STUDENT,
      ],
      allowedUserIds: [],
      requiresParentKvkkConsent: false,
      structuredSummary:
        'TYT Matematik — Oran-Orantı ve Denklem Kurma Problemleri: Verilen sözel ifadeyi tek değişkene indirgeyerek denklem kurmak işlem hatası riskini azaltır.',
      keywords: ['tyt', 'matematik', 'problem', 'denklem', 'oran'],
      contentHash: 'sha256_phase4_seed_prob_03',
      embeddingVector: null,
      tokenCount: 38,
      lastIndexedAt: nowTs,
      expiresAt: ttl180DaysTs,
    },
    {
      id: 'rag_curriculum_topics_tyt_tur_paragraf_0',
      entityType: RAG_ENTITY_TYPES.CURRICULUM_TOPIC,
      sourceCollection: 'curriculum_topics',
      sourceId: 'topic-tyt-tur-paragraf',
      orgId: null,
      studentId: null,
      levelId: 'level-yks-tyt',
      subjectId: 'subj-tyt-tur',
      topicId: 'topic-tyt-tur-paragraf',
      visibilityScope: RAG_VISIBILITY_SCOPES.PUBLIC_CATALOG,
      allowedRoles: [
        ROLE_IDS.SUPER_ADMIN,
        ROLE_IDS.COACH,
        ROLE_IDS.TEACHER,
        ROLE_IDS.STUDENT,
      ],
      allowedUserIds: [],
      requiresParentKvkkConsent: false,
      structuredSummary:
        'TYT Türkçe — Paragrafta Ana Düşünce ve Yardımcı Düşünce: Önce soru kökü okunmalı, olumsuz soru köklerinde seçeneklerden metne eleme yöntemi uygulanmalıdır.',
      keywords: ['tyt', 'türkçe', 'paragraf', 'ana', 'düşünce'],
      contentHash: 'sha256_phase4_seed_paragraf_04',
      embeddingVector: null,
      tokenCount: 40,
      lastIndexedAt: nowTs,
      expiresAt: ttl180DaysTs,
    },
    {
      id: 'rag_resource_catalog_tyt_mat_soru_bankasi_0',
      entityType: RAG_ENTITY_TYPES.RESOURCE_CATALOG,
      sourceCollection: 'resource_catalog',
      sourceId: 'res-tyt-mat-sb-01',
      orgId: null,
      studentId: null,
      levelId: 'level-yks-tyt',
      subjectId: 'subj-tyt-mat',
      topicId: null,
      visibilityScope: RAG_VISIBILITY_SCOPES.PUBLIC_CATALOG,
      allowedRoles: [
        ROLE_IDS.SUPER_ADMIN,
        ROLE_IDS.COACH,
        ROLE_IDS.TEACHER,
        ROLE_IDS.STUDENT,
      ],
      allowedUserIds: [],
      requiresParentKvkkConsent: false,
      structuredSummary:
        'Kaynak Katalog Özeti — TYT Matematik Yeni Nesil Soru Bankası (Orta-İleri): Toplam 1420 soru, 68 test. Kavram yanılgısı ve işlem dikkati odaklı kademeli test yapısı.',
      keywords: ['kaynak', 'tyt', 'matematik', 'soru', 'bankası'],
      contentHash: 'sha256_phase4_seed_resource_05',
      embeddingVector: null,
      tokenCount: 44,
      lastIndexedAt: nowTs,
      expiresAt: ttl180DaysTs,
    },
  ];

  const aiSyncQueue = [
    {
      id: 'sync_curriculum_topics_topic-tyt-mat-uslu',
      sourceCollection: 'curriculum_topics',
      sourceId: 'topic-tyt-mat-uslu',
      operation: 'upsert',
      status: 'completed',
      attempts: 1,
      errorMessage: null,
      createdAt: nowTs,
      processedAt: nowTs,
      expiresAt: ttl30DaysTs,
    },
    {
      id: 'sync_curriculum_topics_topic-tyt-tur-paragraf',
      sourceCollection: 'curriculum_topics',
      sourceId: 'topic-tyt-tur-paragraf',
      operation: 'upsert',
      status: 'pending',
      attempts: 0,
      errorMessage: null,
      createdAt: nowTs,
      processedAt: null,
      expiresAt: ttl30DaysTs,
    },
  ];

  // 4. Student ON Assistant chat session + Coach Copilot session + Global AI Usage Ledger
  const studentChatId = `aichat_student_${studentUid}_01`;
  const coachChatId = `aichat_copilot_${coachUid}_01`;
  const ledgerChatId = 'ai_usage_ledger_global';

  const aiChats = [
    {
      id: studentChatId,
      orgId,
      userId: studentUid,
      userRoleId: ROLE_IDS.STUDENT,
      targetStudentId: studentUid,
      assistantType: AI_ASSISTANT_TYPES.STUDENT_ASSISTANT,
      title: 'TYT Matematik — Köklü Sayılarda Mutlak Değer İpucu',
      messageCount: 2,
      lastCoachViewedCount: 2,
      lastMessageAt: nowTs,
    },
    {
      id: coachChatId,
      orgId,
      userId: coachUid,
      userRoleId: ROLE_IDS.COACH,
      targetStudentId: studentUid,
      assistantType: AI_ASSISTANT_TYPES.COACH_ON_ASSISTANT,
      title: '[Haftalık Taslak] Öğrenci 360° Deneme Telafi Programı',
      messageCount: 2,
      lastCoachViewedCount: 2,
      lastMessageAt: nowTs,
    },
    {
      id: ledgerChatId,
      orgId: null,
      userId: 'system_ai_ledger',
      userRoleId: ROLE_IDS.SUPER_ADMIN,
      targetStudentId: null,
      assistantType: AI_ASSISTANT_TYPES.ADMIN_ASSISTANT,
      title: 'Sistem AI Kullanım & Token Defteri',
      messageCount: 3,
      lastCoachViewedCount: 0,
      lastMessageAt: nowTs,
    },
  ];

  const aiChatMessages = [
    {
      id: 'msg_stu_01_user',
      chatId: studentChatId,
      senderRole: 'user',
      content:
        'Çift dereceli kök dışına çıkarırken neden mutlak değer kullanıyoruz?',
      retrievedChunkIds: [],
      toolCallsSummary: [],
      tokenUsage: {
        promptTokens: 24,
        completionTokens: 0,
        totalTokens: 24,
        model: 'gemini-2.5-flash',
      },
      isError: false,
      createdAt: nowTs,
    },
    {
      id: 'msg_stu_01_assistant',
      chatId: studentChatId,
      senderRole: 'assistant',
      content:
        'Harika bir soru! Çift dereceli bir kökün sonucu reel sayılarda asla negatif olamaz. Bu yüzden x negatif bir sayı olduğunda √(x²) ifadesinin pozitif kalmasını garantilemek için |x| olarak dışarı çıkarırız. Örneğin x = -4 için √((-4)²) = |-4| = 4 olur.',
      retrievedChunkIds: ['rag_curriculum_topics_tyt_mat_koklu_0'],
      toolCallsSummary: [
        {
          name: 'socratic_tutor',
          status: 'success',
          summaryText: JSON.stringify({
            providerMode: 'emulator_stub',
            ragSources: [
              {
                chunkId: 'rag_curriculum_topics_tyt_mat_koklu_0',
                sourceCollection: 'curriculum_topics',
                entityType: 'curriculum_topic',
                snippet:
                  'TYT Matematik — Köklü Sayılar: Çift dereceli kök içindeki tam kare ifadeler kök dışına mutlak değer içinde çıkar.',
              },
            ],
          }),
        },
      ],
      tokenUsage: {
        promptTokens: 160,
        completionTokens: 82,
        totalTokens: 242,
        model: 'gemini-2.5-flash',
      },
      isError: false,
      createdAt: nowTs,
    },
    {
      id: 'msg_coach_01_user',
      chatId: coachChatId,
      senderRole: 'user',
      content:
        'Son denemedeki köklü sayılar ve paragraf hatalarını telafi edecek haftalık taslak görev önerisi hazırla.',
      retrievedChunkIds: [],
      toolCallsSummary: [
        {
          name: 'copilot_mode:weekly_plan_draft',
          status: 'success',
          summaryText: `mode=weekly_plan_draft, studentId=${studentUid}`,
        },
      ],
      tokenUsage: {
        promptTokens: 28,
        completionTokens: 0,
        totalTokens: 28,
        model: 'gemini-2.5-flash',
      },
      isError: false,
      createdAt: nowTs,
    },
    {
      id: 'msg_coach_01_assistant',
      chatId: coachChatId,
      senderRole: 'assistant',
      content:
        'Öğrencinin 360° verisine göre Köklü Sayılar kavram yanılgısını ve Paragraf odak kaybını dengeleyen taslak görevler aşağıda koç onayınıza sunulmuştur.',
      retrievedChunkIds: [
        'rag_curriculum_topics_tyt_mat_koklu_0',
        'rag_curriculum_topics_tyt_tur_paragraf_0',
      ],
      toolCallsSummary: [
        {
          name: 'copilot_proposal:weekly_plan_draft',
          status: 'success',
          summaryText: JSON.stringify({
            kind: 'weekly_plan_draft',
            proposedDraftTasks: [
              {
                dayOffset: 0,
                title: 'TYT Matematik — Köklü Sayılar Kavram Telafisi',
                subjectId: 'subj-tyt-mat',
                topicId: 'topic-tyt-mat-koklu',
                metricType: 'question',
                targetValue: 30,
                note: 'Çift dereceli kök ve mutlak değer özelliklerine odaklan.',
              },
              {
                dayOffset: 2,
                title: 'TYT Türkçe — Süreli Paragraf Ana Düşünce Pratiği',
                subjectId: 'subj-tyt-tur',
                topicId: 'topic-tyt-tur-paragraf',
                metricType: 'question',
                targetValue: 25,
                note: 'Soru kökünü önce okuyarak 25 dk süre tut.',
              },
            ],
          }),
        },
      ],
      tokenUsage: {
        promptTokens: 310,
        completionTokens: 145,
        totalTokens: 455,
        model: 'gemini-2.5-flash',
      },
      isError: false,
      createdAt: nowTs,
    },
    // 3 AI Usage Ledger entries
    {
      id: 'ledger_msg_phase4_01',
      chatId: ledgerChatId,
      senderRole: 'assistant',
      content: 'student_ai_chat (gemini-2.5-flash) — success',
      retrievedChunkIds: [],
      toolCallsSummary: [
        {
          name: 'student_ai_chat',
          status: 'success',
          summaryText: JSON.stringify({
            latencyMs: 340,
            providerMode: 'emulator_stub',
            userId: studentUid,
            orgId,
            poolType: 'organization_sponsored',
            subscriptionDocId: `sub_org_${orgId}`,
            errorCode: null,
          }),
        },
      ],
      tokenUsage: {
        promptTokens: 160,
        completionTokens: 82,
        totalTokens: 242,
        model: 'gemini-2.5-flash',
      },
      isError: false,
      createdAt: nowTs,
    },
    {
      id: 'ledger_msg_phase4_02',
      chatId: ledgerChatId,
      senderRole: 'assistant',
      content: 'exam_ai_summary (gemini-2.5-pro) — success',
      retrievedChunkIds: [],
      toolCallsSummary: [
        {
          name: 'exam_ai_summary',
          status: 'success',
          summaryText: JSON.stringify({
            latencyMs: 620,
            providerMode: 'emulator_stub',
            userId: studentUid,
            orgId,
            poolType: 'organization_sponsored',
            subscriptionDocId: `sub_org_${orgId}`,
            errorCode: null,
          }),
        },
      ],
      tokenUsage: {
        promptTokens: 420,
        completionTokens: 210,
        totalTokens: 630,
        model: 'gemini-2.5-pro',
      },
      isError: false,
      createdAt: nowTs,
    },
    {
      id: 'ledger_msg_phase4_03',
      chatId: ledgerChatId,
      senderRole: 'assistant',
      content: 'coach_copilot:weekly_plan_draft (gemini-2.5-flash) — success',
      retrievedChunkIds: [],
      toolCallsSummary: [
        {
          name: 'coach_copilot:weekly_plan_draft',
          status: 'success',
          summaryText: JSON.stringify({
            latencyMs: 410,
            providerMode: 'emulator_stub',
            userId: coachUid,
            orgId,
            poolType: 'organization_sponsored',
            subscriptionDocId: `sub_org_${orgId}`,
            errorCode: null,
          }),
        },
      ],
      tokenUsage: {
        promptTokens: 310,
        completionTokens: 145,
        totalTokens: 455,
        model: 'gemini-2.5-flash',
      },
      isError: false,
      createdAt: nowTs,
    },
  ];

  // 5. 2 Question Vault items for demo_student_aksaray (zero Base64, Storage URL)
  const questionVault = [
    {
      id: `vault_${studentUid}_koklu_01`,
      orgId,
      studentId: studentUid,
      sourceType: 'ai_solver',
      sourceExamResultId: null,
      subjectId: 'subj-tyt-mat',
      topicId: 'topic-tyt-mat-koklu',
      questionImageUrl: `https://storage.googleapis.com/demo-egitim-bucket/question_vault/${studentUid}/sample_koklu_01.webp`,
      questionText:
        'Çift dereceli kökten çıkarırken negatif işaret dağılımında takıldım.',
      aiSolutionText: JSON.stringify({
        summary: 'Çift dereceli köklü ifadelerde mutlak değer dönüşümü sorusu.',
        detectedSubjectTopic: 'TYT Matematik • Köklü Sayılar',
        hint: 'a < 0 < b eşitsizliğinde √(a²) ifadesinin dışarı nasıl çıkacağını düşün.',
        stepByStepSolution:
          '1. √(a²) = |a| = -a (çünkü a < 0).\n2. √(b²) = |b| = b (çünkü b > 0).\n3. İfadeleri yerine yazıp sadeleştirdiğimizde sonuç b - a bulunur.',
        keyConcept: 'Çift dereceli kök: √(x^(2n)) = |x^n|',
        commonMistakeWarning:
          'Negatif değişkeni mutlak değer kullanmadan doğrudan dışarı çıkarmak işaret hatasına yol açar.',
        finalAnswer: 'b - a',
        storagePath: `question_vault/${studentUid}/sample_koklu_01.webp`,
      }),
      status: 'needs_review',
    },
    {
      id: `vault_${studentUid}_uslu_02`,
      orgId,
      studentId: studentUid,
      sourceType: 'exam_error',
      sourceExamResultId: 'exam-res-01',
      subjectId: 'subj-tyt-mat',
      topicId: 'topic-tyt-mat-uslu',
      questionImageUrl: `https://storage.googleapis.com/demo-egitim-bucket/question_vault/${studentUid}/sample_uslu_02.webp`,
      questionText: 'Üslü denklemlerde ortak çarpan parantezine alma sorusu.',
      aiSolutionText: JSON.stringify({
        summary: 'En küçük üslü terim parantezine alarak sadeleştirme.',
        detectedSubjectTopic: 'TYT Matematik • Üslü Sayılar',
        hint: 'Pay ve paydadaki terimleri en küçük üs olan 2^x parantezine al.',
        stepByStepSolution:
          '1. Payı 2^x parantezine al: 2^x · (2² + 1) = 5 · 2^x.\n2. Paydayı 2^x parantezine al ve sadeleştir.',
        keyConcept: 'a^(x+y) = a^x · a^y',
        commonMistakeWarning: 'Toplama işleminde tabanları veya üsleri doğrudan toplamak.',
        finalAnswer: '5',
        storagePath: `question_vault/${studentUid}/sample_uslu_02.webp`,
      }),
      status: 'mastered',
    },
  ];

  // 6. Sample exam_analyses.aiSummary & assessment_responses.aiInsight patches
  const examAnalysesPatches = [
    {
      id: 'analysis_exam-res-01',
      examResultId: 'exam-res-01',
      studentId: studentUid,
      orgId,
      aiSummary: [
        '### 1. Genel Performans ve Net Trendi',
        'Son TYT denemesinde toplam net ivmesi yükseliş eğilimindedir; Matematik ve Türkçe branşlarında temel kazanımlar korunmaktadır.',
        '',
        '### 2. Kök Neden Hata Dağılımı',
        'Hataların ana ağırlığı **Kavram Yanılgısı** (Köklü Sayılarda mutlak değer) ve **Odak/Dikkat Kaybı** (Paragraf olumsuz soru kökleri) kaynaklıdır.',
        '',
        '### 3. Öncelikli 3 Telafi Konusu',
        '1. TYT Matematik — Köklü Sayılar (Mutlak Değer Geçişi)',
        '2. TYT Türkçe — Paragrafta Yardımcı Düşünce',
        '3. TYT Matematik — Denklem Kurma Problemleri',
        '',
        '### 4. Somut 7 Günlük Net Artırma Reçetesi',
        'Haftalık programa 2 adet 30 soruluk Köklü Sayılar kavram testi ve her sabah 20 soruluk süreli Paragraf rutini eklenmesi önerilir.',
      ].join('\n'),
    },
  ];

  const assessmentResponsesPatches = [
    {
      id: `resp_${studentUid}_learning`,
      studentId: studentUid,
      orgId,
      aiInsight: [
        '### 1. Güçlü Yönler ve Öğrenme Profili',
        'Görsel ve analitik yapılandırma becerisi yüksek; şema ve adım adım çözüm kartlarıyla çalışıldığında kalıcılık artmaktadır.',
        '',
        '### 2. Gelişime Açık Çalışma Alışkanlıkları',
        'Uzun süreli tek blok çalışmalarda 45. dakikadan sonra dikkat dağınıklığı gözlenmektedir.',
        '',
        '### 3. Öğrenci İçin 3 Somut Çalışma Stratejisi',
        '1. 40 dk odak + 10 dk aktif mola (Pomodoro) döngüsü kullanmak.',
        '2. Soru Kasasındaki `needs_review` soruları haftada 2 kez çözümü gizleyerek tekrar etmek.',
        '3. Deneme sonrası hata kök nedenlerini aynı gün işaretlemek.',
        '',
        '### 4. Koç ve Veli İçin Yapıcı Rehberlik Notu',
        'Bu değerlendirme yalnızca eğitsel rehberlik amaçlıdır; süreç odaklı geri bildirim öğrencinin özgüvenini destekleyecektir.',
      ].join('\n'),
    },
  ];

  return {
    systemSettings,
    subscriptions,
    aiKnowledgeIndex,
    aiSyncQueue,
    aiChats,
    aiChatMessages,
    questionVault,
    examAnalysesPatches,
    assessmentResponsesPatches,
  };
}

function summarizeBundleCounts(
  bundle: Phase4SeedBundle
): Record<string, number> {
  return {
    system_settings: bundle.systemSettings.length,
    subscriptions: bundle.subscriptions.length,
    ai_knowledge_index: bundle.aiKnowledgeIndex.length,
    ai_sync_queue: bundle.aiSyncQueue.length,
    ai_chats: bundle.aiChats.length,
    'ai_chats/messages': bundle.aiChatMessages.length,
    question_vault: bundle.questionVault.length,
    exam_analyses_patches: bundle.examAnalysesPatches.length,
    assessment_responses_patches: bundle.assessmentResponsesPatches.length,
  };
}

export async function runPhase4Seed(
  argv = process.argv.slice(2)
): Promise<void> {
  const options = parsePhase4CliArgs(argv);
  enforcePhase4ProductionGuard(options);

  const bundle = buildPhase4SeedBundle();
  const counts = summarizeBundleCounts(bundle);
  const totalDocs = Object.values(counts).reduce((sum, n) => sum + n, 0);

  if (options.dryRun) {
    console.log('==========================================================');
    console.log(' FAZ 4 KAPANIŞ AI & RAG SEED — DRY-RUN RAPORU (YAZMA YOK)');
    console.log('==========================================================');
    console.log(`Hedef Ortam : ${options.target}`);
    console.log(`Proje ID    : ${options.projectId}`);
    for (const [col, count] of Object.entries(counts)) {
      console.log(`  ${col.padEnd(28, ' ')}: ${count} doküman`);
    }
    console.log(`TOPLAM      : ${totalDocs} doküman`);
    console.log('==========================================================');
    return;
  }

  const app = getApps().length
    ? getApp()
    : initializeApp({ projectId: options.projectId });
  const db =
    options.databaseId && options.databaseId !== '(default)'
      ? getFirestore(app, options.databaseId)
      : getFirestore(app);

  const batch = db.batch();

  for (const setting of bundle.systemSettings) {
    batch.set(db.collection('system_settings').doc(setting.key), setting, {
      merge: true,
    });
  }

  for (const sub of bundle.subscriptions) {
    batch.set(
      db.collection('subscriptions').doc(sub.id),
      {
        ...sub,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }

  for (const rag of bundle.aiKnowledgeIndex) {
    batch.set(
      db.collection('ai_knowledge_index').doc(rag.id),
      {
        ...rag,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }

  for (const qItem of bundle.aiSyncQueue) {
    batch.set(db.collection('ai_sync_queue').doc(qItem.id), qItem, {
      merge: true,
    });
  }

  for (const chat of bundle.aiChats) {
    batch.set(
      db.collection('ai_chats').doc(chat.id),
      {
        ...chat,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }

  for (const msg of bundle.aiChatMessages) {
    batch.set(
      db
        .collection('ai_chats')
        .doc(msg.chatId)
        .collection('messages')
        .doc(msg.id),
      msg,
      { merge: true }
    );
  }

  for (const vItem of bundle.questionVault) {
    batch.set(
      db.collection('question_vault').doc(vItem.id),
      {
        ...vItem,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }

  for (const exPatch of bundle.examAnalysesPatches) {
    batch.set(
      db.collection('exam_analyses').doc(exPatch.id),
      {
        ...exPatch,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }

  for (const asPatch of bundle.assessmentResponsesPatches) {
    batch.set(
      db.collection('assessment_responses').doc(asPatch.id),
      {
        ...asPatch,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }

  await batch.commit();

  console.log('==========================================================');
  console.log(' FAZ 4 KAPANIŞ AI & RAG SEED BAŞARIYLA TAMAMLANDI');
  console.log('==========================================================');
  console.log(`Hedef Ortam : ${options.target}`);
  console.log(`Proje ID    : ${options.projectId}`);
  for (const [col, count] of Object.entries(counts)) {
    console.log(`  ${col.padEnd(28, ' ')}: ${count} doküman`);
  }
  console.log(`TOPLAM      : ${totalDocs} doküman`);
  console.log('==========================================================');
}

const isDirectCliExecution =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1]?.replace(/\\/g, '/').endsWith('run-phase4-seed.ts');

if (isDirectCliExecution) {
  runPhase4Seed().catch((err: unknown) => {
    console.error('[run-phase4-seed HATA]', err);
    process.exit(1);
  });
}
