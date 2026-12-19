// FILE: src/lib/services/fallback-ai-reports.service.ts
import {
  Timestamp,
  collection,
  doc,
  getDoc,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db } from '@/lib/infra/firebase';
import { AppError } from './error.service';
import {
  assertValidSegment,
  buildPrintablePdfBlobUrl,
  callServerAiGenerate,
  consumeOneAiQuotaUnit,
  isHqAdminActor,
  readUserAiQuotaPools,
  requireCurrentUid,
  resolveFullName,
} from './fallback-helpers';
import type {
  CoachCopilotStructuredProposal,
  GenerateAssessmentAiInsightInput,
  GenerateAssessmentAiInsightResult,
  GenerateCoachCopilotInput,
  GenerateCoachCopilotResult,
  GenerateExamAnalysisAiSummaryInput,
  GenerateExamAnalysisAiSummaryResult,
  GeneratePeriodicReportPdfResult,
  GetMyAiQuotaPoolsResponse,
  SendStudentAiMessageInput,
  SendStudentAiMessageResult,
  SolveQuestionPhotoAiInput,
  SolveQuestionPhotoAiResult,
  StructuredPhotoSolution,
  TestGeminiPromptAdminInput,
  TestGeminiPromptAdminResult,
} from './functions-client.service';

function extractJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(cleaned.slice(start, end + 1)) as unknown;
    return parsed && typeof parsed === 'object'
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export async function fallbackGetMyAiQuotaPools(
  orgId?: string | null
): Promise<GetMyAiQuotaPoolsResponse> {
  const uid = requireCurrentUid();
  return readUserAiQuotaPools(uid, orgId ?? null);
}

export async function fallbackTestGeminiPromptAdmin(
  input: TestGeminiPromptAdminInput
): Promise<TestGeminiPromptAdminResult> {
  const uid = requireCurrentUid();
  if (!(await isHqAdminActor(uid))) {
    throw new AppError(
      'PERMISSION_DENIED',
      'Bu test aracı yalnızca HQ / Süper Admin tarafından kullanılabilir.',
      'warning'
    );
  }

  const injectionRegex =
    /(ignore\s+previous|system\s+prompt|reveal\s+secret|api_key)/i;
  const matched = input.userPrompt.match(injectionRegex);
  const res = await callServerAiGenerate({
    prompt: input.userPrompt,
    systemInstruction: input.systemInstruction,
    model: input.modelOverride ?? 'gemini-2.5-flash',
    maxOutputTokens: input.maxOutputTokens ?? 1024,
    temperature: input.temperature ?? 0.4,
  });

  return {
    text: res.text,
    modelUsed: res.modelUsed,
    providerMode: 'live',
    tokenUsage: { ...res.tokenUsage, model: res.modelUsed },
    latencyMs: res.latencyMs,
    injectionCheck: {
      isHighRisk: Boolean(matched),
      riskScore: matched ? 0.85 : 0.05,
      matchedPatterns: matched ? [matched[0]] : [],
    },
  };
}

export async function fallbackSendStudentAiMessage(
  input: SendStudentAiMessageInput
): Promise<SendStudentAiMessageResult> {
  const uid = requireCurrentUid();
  const userSnap = await getDoc(doc(db, 'users', uid));
  const orgId =
    userSnap.exists() &&
    typeof (userSnap.data() as Record<string, unknown>).activeCourseOrgId ===
      'string'
      ? String((userSnap.data() as Record<string, unknown>).activeCourseOrgId)
      : null;

  const remainingQuota = await consumeOneAiQuotaUnit(uid, orgId);
  const now = Timestamp.now();

  const chatRef = input.sessionId?.trim()
    ? doc(db, 'ai_chats', assertValidSegment(input.sessionId, 'sessionId'))
    : doc(collection(db, 'ai_chats'));

  const existingChat = await getDoc(chatRef).catch(() => null);
  const prevCount =
    existingChat && existingChat.exists()
      ? Number((existingChat.data() as Record<string, unknown>).messageCount ?? 0)
      : 0;

  if (!existingChat || !existingChat.exists()) {
    await setDoc(chatRef, {
      id: chatRef.id,
      orgId,
      userId: uid,
      userRoleId: 'student',
      targetStudentId: uid,
      assistantType: input.assistantMode,
      title: input.message.trim().slice(0, 60),
      messageCount: 0,
      lastCoachViewedCount: 0,
      lastMessageAt: now,
      createdAt: now,
      updatedAt: now,
    });
  }

  const userMsgRef = doc(collection(db, 'ai_chats', chatRef.id, 'messages'));
  await setDoc(userMsgRef, {
    id: userMsgRef.id,
    chatId: chatRef.id,
    senderRole: 'user',
    content: input.message.trim(),
    retrievedChunkIds: [],
    toolCallsSummary: null,
    tokenUsage: null,
    isError: false,
    createdAt: now,
  });

  const systemInstruction =
    input.assistantMode === 'socratic_tutor'
      ? 'Sen FocusON Akademi Sokratik Ders Koçusun. Öğrenciye doğrudan cevabı vermek yerine adım adım düşündüren ipuçlarıyla Türkçe rehberlik et.'
      : input.assistantMode === 'study_coach'
        ? 'Sen FocusON Akademi Çalışma Planlama Koçusun. Öğrenciye verimli, ölçülebilir çalışma stratejileri öner.'
        : 'Sen FocusON Akademi Konu Anlatım Uzmanısın. Kavramları sade, örnekli ve YKS/LGS müfredatına uygun Türkçe ile açıkla.';

  const aiRes = await callServerAiGenerate({
    prompt: input.message.trim(),
    systemInstruction,
    model: 'gemini-2.5-flash',
    maxOutputTokens: 1200,
    temperature: 0.45,
  });

  const assistantMsgRef = doc(collection(db, 'ai_chats', chatRef.id, 'messages'));
  const assistantNow = Timestamp.now();
  await setDoc(assistantMsgRef, {
    id: assistantMsgRef.id,
    chatId: chatRef.id,
    senderRole: 'assistant',
    content: aiRes.text,
    retrievedChunkIds: [],
    toolCallsSummary: null,
    tokenUsage: { ...aiRes.tokenUsage, model: aiRes.modelUsed },
    isError: false,
    createdAt: assistantNow,
  });

  await updateDoc(chatRef, {
    messageCount: prevCount + 2,
    lastMessageAt: assistantNow,
    updatedAt: assistantNow,
  }).catch(() => undefined);

  return {
    sessionId: chatRef.id,
    assistantMessage: {
      id: assistantMsgRef.id,
      content: aiRes.text,
      retrievedChunkIds: [],
      tokenUsage: { ...aiRes.tokenUsage, model: aiRes.modelUsed },
    },
    ragSources: [],
    remainingQuota,
    providerMode: 'live',
    modelUsed: aiRes.modelUsed,
  };
}

export async function fallbackSolveQuestionPhotoAi(
  input: SolveQuestionPhotoAiInput
): Promise<SolveQuestionPhotoAiResult> {
  const uid = requireCurrentUid();
  if (
    !input.storagePath.includes(`/${uid}/`) &&
    !input.storagePath.startsWith(`question_vault/${uid}/`) &&
    !input.storagePath.startsWith(`ai_questions/${uid}/`)
  ) {
    throw new AppError(
      'STORAGE_PATH_FORBIDDEN',
      'Yalnızca kendi soru görsellerinizi çözümleyebilirsiniz.',
      'warning'
    );
  }

  const remainingQuota = await consumeOneAiQuotaUnit(uid, null);
  let imageBase64: string | undefined;
  let imageMimeType: string | undefined;

  try {
    const imgRes = await fetch(input.publicUrl);
    if (imgRes.ok) {
      const contentType = imgRes.headers.get('content-type') || 'image/jpeg';
      if (
        ['image/jpeg', 'image/png', 'image/webp'].includes(
          contentType.split(';')[0].trim()
        )
      ) {
        imageMimeType = contentType.split(';')[0].trim();
        imageBase64 = arrayBufferToBase64(await imgRes.arrayBuffer());
      }
    }
  } catch {
    // Proceed with text/note prompt if CORS blocks direct blob download
  }

  const aiPrompt = `Gönderilen sınav sorusunu çöz. Yanıtı yalnızca şu JSON şemasında ver:
{"summary":"","detectedSubjectTopic":"","hint":"","stepByStepSolution":"","keyConcept":"","commonMistakeWarning":"","finalAnswer":""}
Çözüm tarzı: ${input.solutionStyle === 'hint_first' ? 'Önce ipucu vurgulu' : 'Adım adım açıklamalı'}.
Öğrenci notu: ${input.studentNote ?? 'Yok'}`;

  const aiRes = await callServerAiGenerate({
    prompt: aiPrompt,
    systemInstruction:
      'Sen Türkiye YKS/LGS uzman soru çözüm eğitmenisin. Yalnızca geçerli JSON döndür.',
    model: 'gemini-2.5-flash',
    maxOutputTokens: 1500,
    temperature: 0.25,
    imageBase64,
    imageMimeType,
  });

  const parsed = extractJsonObject(aiRes.text);
  const solution: StructuredPhotoSolution = {
    summary: String(parsed?.summary ?? 'Soru çözüm özeti oluşturuldu.'),
    detectedSubjectTopic: String(parsed?.detectedSubjectTopic ?? 'Genel'),
    hint: String(parsed?.hint ?? 'Sorudaki verilenleri adım adım listeleyerek başlayın.'),
    stepByStepSolution: String(
      parsed?.stepByStepSolution ?? (aiRes.text || 'Çözüm üretildi.')
    ),
    keyConcept: String(parsed?.keyConcept ?? 'Temel Kavram'),
    commonMistakeWarning: String(
      parsed?.commonMistakeWarning ?? 'İşlem işaretlerini ve birimleri kontrol edin.'
    ),
    finalAnswer: String(parsed?.finalAnswer ?? 'Adım adım çözümde belirtilmiştir.'),
  };

  let vaultItemId: string | null = null;
  if (input.saveToVault) {
    const vaultRef = doc(collection(db, 'question_vault'));
    const now = Timestamp.now();
    await setDoc(vaultRef, {
      id: vaultRef.id,
      orgId: null,
      studentId: uid,
      assignedTutorId: null,
      linkId: null,
      sourceType: 'photo_ai_solver',
      examResultId: null,
      subjectId: input.subjectId ?? null,
      topicId: input.topicId ?? null,
      questionText: input.studentNote ?? solution.summary,
      questionImageUrl: input.publicUrl,
      learningStyleUsed: input.solutionStyle,
      aiSolutionText: solution.stepByStepSolution,
      aiDiagramSvg: null,
      aiAudioUrl: null,
      tutorNotes: null,
      status: 'needs_review',
      createdAt: now,
      updatedAt: now,
    });
    vaultItemId = vaultRef.id;
  }

  return {
    solution,
    vaultItemId,
    remainingQuota,
    providerMode: 'live',
    modelUsed: aiRes.modelUsed,
  };
}

export async function fallbackGenerateExamAnalysisAiSummary(
  input: GenerateExamAnalysisAiSummaryInput
): Promise<GenerateExamAnalysisAiSummaryResult> {
  const uid = requireCurrentUid();
  const examResultId = assertValidSegment(input.examResultId, 'examResultId');
  const analysisRef = doc(db, 'exam_analyses', `analysis_${examResultId}`);

  const [analysisSnap, examSnap] = await Promise.all([
    getDoc(analysisRef),
    getDoc(doc(db, 'exam_results', examResultId)),
  ]);

  if (!analysisSnap.exists()) {
    throw new AppError(
      'EXAM_ANALYSIS_ITEMS_REQUIRED',
      'Önce en az 1 konu hatası ekleyip analizi kaydetmelisiniz.',
      'warning'
    );
  }

  const analysis = analysisSnap.data() as Record<string, unknown>;
  const errorItems = (analysis.errorItems ?? {}) as Record<string, unknown>;
  if (Object.keys(errorItems).length === 0) {
    throw new AppError(
      'EXAM_ANALYSIS_ITEMS_REQUIRED',
      'Önce en az 1 konu hatası ekleyip analizi kaydetmelisiniz.',
      'warning'
    );
  }

  if (
    !input.forceRegenerate &&
    typeof analysis.aiSummary === 'string' &&
    analysis.aiSummary.trim()
  ) {
    return {
      aiSummary: analysis.aiSummary,
      cached: true,
      remainingQuota: null,
      providerMode: 'cached',
      modelUsed: null,
    };
  }

  const remainingQuota = await consumeOneAiQuotaUnit(uid, null);
  const examData = examSnap.exists()
    ? (examSnap.data() as Record<string, unknown>)
    : {};

  const aiRes = await callServerAiGenerate({
    prompt: `Deneme: ${String(examData.examName ?? 'Deneme Sınavı')} (Toplam Net: ${String(examData.totalNet ?? '-')}). Hata kaydı: ${JSON.stringify(errorItems).slice(0, 3500)}. Kısa, motive edici ve aksiyon odaklı 3 maddelik Türkçe deneme hata analizi özeti üret.`,
    model: 'gemini-2.5-flash',
    maxOutputTokens: 900,
    temperature: 0.4,
  });

  await updateDoc(analysisRef, {
    aiSummary: aiRes.text,
    updatedAt: Timestamp.now(),
  });

  return {
    aiSummary: aiRes.text,
    cached: false,
    remainingQuota,
    providerMode: 'live_gemini',
    modelUsed: aiRes.modelUsed,
  };
}

export async function fallbackGenerateAssessmentAiInsight(
  input: GenerateAssessmentAiInsightInput
): Promise<GenerateAssessmentAiInsightResult> {
  const uid = requireCurrentUid();
  const responseId = assertValidSegment(input.responseId, 'responseId');
  const responseRef = doc(db, 'assessment_responses', responseId);
  const snap = await getDoc(responseRef);

  if (!snap.exists()) {
    throw new AppError('NOT_FOUND', 'Ölçek yanıtı bulunamadı.', 'warning');
  }
  const data = snap.data() as Record<string, unknown>;

  if (
    !input.forceRegenerate &&
    typeof data.aiInsight === 'string' &&
    data.aiInsight.trim()
  ) {
    return {
      aiInsight: data.aiInsight,
      cached: true,
      remainingQuota: null,
      providerMode: 'cached',
      modelUsed: null,
    };
  }

  const remainingQuota = await consumeOneAiQuotaUnit(uid, null);
  const aiRes = await callServerAiGenerate({
    prompt: `Öğrenci envanter/ölçek sonucu: ${String(data.resultLabel ?? '-')}, toplam puan: ${String(data.totalScore ?? '-')}, alt boyutlar: ${JSON.stringify(data.dimensionScores ?? {})}. Pedagojik, yapıcı ve somut 3 öneri içeren Türkçe değerlendirme özeti yaz.`,
    model: 'gemini-2.5-flash',
    maxOutputTokens: 900,
    temperature: 0.4,
  });

  await updateDoc(responseRef, {
    aiInsight: aiRes.text,
  });

  return {
    aiInsight: aiRes.text,
    cached: false,
    remainingQuota,
    providerMode: 'live_gemini',
    modelUsed: aiRes.modelUsed,
  };
}

export async function fallbackGenerateCoachCopilotResponse(
  input: GenerateCoachCopilotInput
): Promise<GenerateCoachCopilotResult> {
  const coachUid = requireCurrentUid();
  if (input.mode !== 'general_coaching' && !input.studentId?.trim()) {
    throw new AppError(
      'STUDENT_CONTEXT_REQUIRED',
      'Bu mod için portföyünüzden bir öğrenci seçmelisiniz.',
      'warning'
    );
  }

  const remainingQuota = await consumeOneAiQuotaUnit(coachUid, null);
  const now = Timestamp.now();
  const chatRef = input.sessionId?.trim()
    ? doc(db, 'ai_chats', assertValidSegment(input.sessionId, 'sessionId'))
    : doc(collection(db, 'ai_chats'));

  const existingChat = await getDoc(chatRef).catch(() => null);
  const prevCount =
    existingChat && existingChat.exists()
      ? Number((existingChat.data() as Record<string, unknown>).messageCount ?? 0)
      : 0;

  if (!existingChat || !existingChat.exists()) {
    await setDoc(chatRef, {
      id: chatRef.id,
      orgId: null,
      userId: coachUid,
      userRoleId: 'coach',
      targetStudentId: input.studentId ?? null,
      assistantType: 'coach_copilot',
      title: input.prompt.trim().slice(0, 60),
      messageCount: 0,
      lastCoachViewedCount: 0,
      lastMessageAt: now,
      createdAt: now,
      updatedAt: now,
    });
  }

  const promptWrapper =
    input.mode === 'weekly_plan_draft'
      ? `Mod: weekly_plan_draft. İstek: ${input.prompt}. Önce koça kısa bir açıklama yaz, ardından JSON bloğunda {"kind":"weekly_plan_draft","proposedDraftTasks":[{"dayOffset":0,"title":"","subjectId":null,"topicId":null,"metricType":"question","targetValue":40,"note":""}]} üret.`
      : input.mode === 'report_comment_draft'
        ? `Mod: report_comment_draft. İstek: ${input.prompt}. JSON olarak {"kind":"report_comment_draft","proposedGeneralComment":"","proposedNextPeriodTargets":[""]} ekle.`
        : input.mode === 'risk_intervention'
          ? `Mod: risk_intervention. İstek: ${input.prompt}. JSON olarak {"kind":"risk_intervention","riskSummary":"","actionSteps":[""],"parentCommunicationDraft":""} ekle.`
          : input.prompt;

  const aiRes = await callServerAiGenerate({
    prompt: promptWrapper,
    systemInstruction:
      'Sen FocusON Akademi Eğitim Koçu Copilot asistanısın. Pedagojik, ölçülebilir ve net Türkçe öneriler üret.',
    model: 'gemini-2.5-flash',
    maxOutputTokens: 1500,
    temperature: 0.4,
  });

  let structuredProposal: CoachCopilotStructuredProposal = null;
  const jsonObj = extractJsonObject(aiRes.text);
  if (jsonObj && jsonObj.kind === input.mode) {
    structuredProposal = jsonObj as unknown as CoachCopilotStructuredProposal;
  }

  const assistantMsgRef = doc(collection(db, 'ai_chats', chatRef.id, 'messages'));
  await setDoc(assistantMsgRef, {
    id: assistantMsgRef.id,
    chatId: chatRef.id,
    senderRole: 'assistant',
    content: aiRes.text,
    retrievedChunkIds: [],
    toolCallsSummary: null,
    tokenUsage: { ...aiRes.tokenUsage, model: aiRes.modelUsed },
    isError: false,
    createdAt: Timestamp.now(),
  });

  await updateDoc(chatRef, {
    messageCount: prevCount + 2,
    lastMessageAt: Timestamp.now(),
    updatedAt: Timestamp.now(),
  }).catch(() => undefined);

  return {
    sessionId: chatRef.id,
    assistantMessage: {
      id: assistantMsgRef.id,
      content: aiRes.text,
      retrievedChunkIds: [],
      tokenUsage: { ...aiRes.tokenUsage, model: aiRes.modelUsed },
    },
    structuredProposal,
    ragSources: [],
    remainingQuota,
    providerMode: 'live',
    modelUsed: aiRes.modelUsed,
  };
}

export async function fallbackGeneratePeriodicReportPdf(
  reportId: string
): Promise<GeneratePeriodicReportPdfResult> {
  requireCurrentUid();
  const cleanId = assertValidSegment(reportId, 'reportId');
  const reportSnap = await getDoc(doc(db, 'periodic_reports', cleanId));
  if (!reportSnap.exists()) {
    throw new AppError('NOT_FOUND', 'Dönemsel rapor bulunamadı.', 'warning');
  }
  const r = reportSnap.data() as Record<string, unknown>;
  const studentId = String(r.studentId ?? '');
  const studentSnap = studentId
    ? await getDoc(doc(db, 'users', studentId)).catch(() => null)
    : null;
  const studentName = resolveFullName(
    studentSnap && studentSnap.exists()
      ? (studentSnap.data() as Record<string, unknown>)
      : null,
    'Ogrenci'
  );
  const metrics = (r.metricsSnapshot ?? {}) as Record<string, unknown>;

  const pdfDownloadUrl = buildPrintablePdfBlobUrl(
    `FocusON Akademi Gelisim Raporu - ${studentName}`,
    [
      `Donem: ${String(r.periodStart ?? '')} / ${String(r.periodEnd ?? '')} (${String(r.periodType ?? 'weekly')})`,
      `Tamamlanan Gorev: ${String(metrics.completedTaskCount ?? 0)}`,
      `Toplam Calisma (dk): ${String(metrics.totalStudyMinutes ?? 0)}`,
      `Cozulen Soru: ${String(metrics.solvedQuestionCount ?? 0)}`,
      `Deneme Sayisi: ${String(metrics.examCount ?? 0)} | Ortalama Net: ${String(metrics.averageNet ?? '-')}`,
      '',
      'Koc Degerlendirmesi:',
      String(r.coachEvaluation ?? 'Henuz eklenmedi.'),
    ]
  );

  return {
    pdfStoragePath: `reports/${studentId}/${cleanId}.pdf`,
    pdfDownloadUrl,
  };
}
