"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.generateAssessmentAiInsight = exports.generateExamAnalysisAiSummary = void 0;
// FILE: functions/src/ai/academic-insights.functions.ts
const https_1 = require("firebase-functions/v2/https");
const server_secrets_js_1 = require("../config/server-secrets.js");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const link_guards_js_1 = require("../utils/link-guards.js");
const ai_quota_service_js_1 = require("./ai-quota.service.js");
const gemini_client_js_1 = require("./gemini-client.js");
const insights_helpers_js_1 = require("./insights-helpers.js");
const prompt_registry_service_js_1 = require("./prompt-registry.service.js");
const taxonomy_context_helper_js_1 = require("./taxonomy-context.helper.js");
const REGION = 'europe-west1';
async function resolveNameMapByIds(collectionName, ids) {
    const uniqueIds = Array.from(new Set(ids.map((id) => id.trim()).filter((id) => id.length > 0))).slice(0, 20);
    if (uniqueIds.length === 0)
        return {};
    const refs = uniqueIds.map((id) => firebase_admin_js_1.db.collection(collectionName).doc(id));
    const snaps = await firebase_admin_js_1.db.getAll(...refs);
    const map = {};
    for (const snap of snaps) {
        if (!snap.exists)
            continue;
        const name = snap.data()?.name;
        if (typeof name === 'string' && name.trim().length > 0) {
            map[snap.id] = name.trim();
        }
    }
    return map;
}
/**
 * Generates and persists `exam_analyses.aiSummary` using Gemini deep_analysis routing.
 * Zero-Trust: Only target student, active/grace_period coach, or SuperAdmin may invoke.
 * Parents are strictly denied. Enforces 5-minute cooldown without adding non-schema fields.
 */
exports.generateExamAnalysisAiSummary = (0, https_1.onCall)({
    region: REGION,
    maxInstances: 20,
    timeoutSeconds: 60,
    secrets: server_secrets_js_1.GEMINI_SECRETS,
}, async (request) => {
    const actorUid = request.auth?.uid;
    if (!actorUid) {
        throw new https_1.HttpsError('unauthenticated', 'Bu işlem için oturum açmanız zorunludur.');
    }
    const examResultId = typeof request.data?.examResultId === 'string'
        ? request.data.examResultId.trim()
        : '';
    const forceRegenerate = request.data?.forceRegenerate === true;
    if (!examResultId || examResultId.length > 160) {
        throw new https_1.HttpsError('invalid-argument', 'Geçerli bir deneme sınavı kimliği (examResultId) gereklidir.');
    }
    const examSnap = await firebase_admin_js_1.db.collection('exam_results').doc(examResultId).get();
    if (!examSnap.exists) {
        throw new https_1.HttpsError('not-found', 'Deneme sınavı kaydı bulunamadı.');
    }
    const examData = examSnap.data() ?? {};
    const examResult = {
        id: examSnap.id,
        studentId: typeof examData.studentId === 'string' ? examData.studentId : '',
        orgId: typeof examData.orgId === 'string' ? examData.orgId : null,
        examName: typeof examData.examName === 'string' ? examData.examName : '',
        examType: typeof examData.examType === 'string' ? examData.examType : '',
        examDate: typeof examData.examDate === 'string' ? examData.examDate : '',
        totalNet: typeof examData.totalNet === 'number' ? examData.totalNet : 0,
        rankPosition: typeof examData.rankPosition === 'number'
            ? examData.rankPosition
            : null,
        percentile: typeof examData.percentile === 'number' ? examData.percentile : null,
        scores: examData.scores && typeof examData.scores === 'object'
            ? examData.scores
            : {},
    };
    const authCtx = await (0, insights_helpers_js_1.assertCanGenerateStudentInsight)(firebase_admin_js_1.db, actorUid, (request.auth?.token ?? {}), examResult.studentId);
    // Deterministic ID (`analysis_{examResultId}`) with query fallback
    const deterministicId = `analysis_${examResultId}`;
    let analysisSnap = await firebase_admin_js_1.db
        .collection('exam_analyses')
        .doc(deterministicId)
        .get();
    if (!analysisSnap.exists) {
        const querySnap = await firebase_admin_js_1.db
            .collection('exam_analyses')
            .where('examResultId', '==', examResultId)
            .limit(1)
            .get();
        if (!querySnap.empty) {
            analysisSnap = querySnap.docs[0];
        }
    }
    if (!analysisSnap.exists) {
        throw new https_1.HttpsError('failed-precondition', 'EXAM_ANALYSIS_ITEMS_REQUIRED: Önce en az 1 konu hatası ekleyip analizi kaydetmelisiniz.');
    }
    const rawAnalysis = analysisSnap.data() ?? {};
    const errorItems = rawAnalysis.errorItems && typeof rawAnalysis.errorItems === 'object'
        ? rawAnalysis.errorItems
        : {};
    if (Object.keys(errorItems).length === 0) {
        throw new https_1.HttpsError('failed-precondition', 'EXAM_ANALYSIS_ITEMS_REQUIRED: Boş hata analizi için yapay zeka yorumu üretilemez. Önce en az 1 hata maddesi kaydedin.');
    }
    const existingSummary = typeof rawAnalysis.aiSummary === 'string'
        ? rawAnalysis.aiSummary.trim()
        : '';
    if (existingSummary && !forceRegenerate) {
        return {
            aiSummary: existingSummary,
            cached: true,
            remainingQuota: null,
            providerMode: 'cached',
            modelUsed: null,
        };
    }
    await (0, insights_helpers_js_1.assertNotInCooldown)(firebase_admin_js_1.db, {
        targetCollection: 'exam_analyses',
        targetDocId: analysisSnap.id,
        aiHook: 'exam_ai_summary',
        cooldownSeconds: 300,
    });
    const examAnalysis = {
        id: analysisSnap.id,
        examResultId,
        studentId: examResult.studentId,
        orgId: examResult.orgId ?? null,
        errorItems,
        aiSummary: existingSummary || null,
    };
    const subjectIds = [
        ...Object.keys(examResult.scores ?? {}),
        ...Object.values(errorItems)
            .map((it) => it.subjectId ?? '')
            .filter(Boolean),
    ];
    const topicIds = Object.values(errorItems)
        .map((it) => it.topicId ?? '')
        .filter(Boolean);
    const [recentSnap, studentSnap, subjectNameMap, topicNameMap] = await Promise.all([
        firebase_admin_js_1.db
            .collection('exam_results')
            .where('studentId', '==', examResult.studentId)
            .orderBy('examDate', 'desc')
            .limit(6)
            .get(),
        firebase_admin_js_1.db.collection('users').doc(examResult.studentId).get(),
        resolveNameMapByIds('curriculum_subjects', subjectIds),
        resolveNameMapByIds('curriculum_topics', topicIds),
    ]);
    const recentExams = recentSnap.docs
        .map((d) => {
        const rd = d.data();
        return {
            id: d.id,
            studentId: examResult.studentId,
            examName: typeof rd.examName === 'string' ? rd.examName : d.id,
            examType: typeof rd.examType === 'string' ? rd.examType : '',
            examDate: typeof rd.examDate === 'string' ? rd.examDate : '',
            totalNet: typeof rd.totalNet === 'number' ? rd.totalNet : 0,
        };
    })
        .filter((item) => !examResult.examType ||
        !item.examType ||
        item.examType === examResult.examType)
        .slice(0, 3);
    const ragSearchTokens = [
        ...Object.values(subjectNameMap),
        ...Object.values(topicNameMap),
        ...topicIds,
    ];
    const ragSnippets = await (0, insights_helpers_js_1.fetchExamRagSnippets)(firebase_admin_js_1.db, ragSearchTokens);
    const studentProfile = studentSnap.exists &&
        studentSnap.data()?.studentProfile &&
        typeof studentSnap.data()?.studentProfile === 'object'
        ? studentSnap.data()?.studentProfile
        : null;
    const serverTaxonomy = await (0, taxonomy_context_helper_js_1.loadServerAcademicTaxonomy)(firebase_admin_js_1.db);
    const resolvedTax = (0, taxonomy_context_helper_js_1.resolveStudentTaxonomyLabels)(serverTaxonomy, studentProfile);
    const { systemInstruction, userPrompt } = (0, insights_helpers_js_1.buildExamDeepReadingPrompt)({
        examResult,
        examAnalysis,
        recentExams,
        ragSnippets,
        studentProfile,
        subjectNameMap,
        topicNameMap,
        taxonomyContext: {
            gradeLabel: resolvedTax.gradeLabel,
            trackLabel: resolvedTax.trackLabel,
            curriculumVersion: resolvedTax.curriculumVersion,
        },
    });
    const quotaOrgId = authCtx.activeOrgId ?? examResult.orgId ?? null;
    let reservation = null;
    reservation = await (0, ai_quota_service_js_1.reserveAndConsumeAiQuota)(firebase_admin_js_1.db, {
        userId: authCtx.quotaTargetUid,
        orgId: quotaOrgId,
        featureKey: 'exam_ai_summary',
        units: 1,
        allowSuperAdminBypass: authCtx.isSuperAdmin,
    });
    const examPromptCfg = await (0, prompt_registry_service_js_1.resolveServerAiPromptConfig)(firebase_admin_js_1.db, 'exam_deep_reading');
    let geminiResult;
    try {
        geminiResult = await (0, gemini_client_js_1.callGeminiStructured)({
            taskKind: 'deep_analysis',
            modelOverride: examPromptCfg.primaryModel,
            fallbackModelOverride: examPromptCfg.fallbackModel,
            systemInstruction: examPromptCfg.systemPrompt || systemInstruction,
            userPrompt,
            maxOutputTokens: examPromptCfg.maxOutputTokens,
            temperature: examPromptCfg.temperature,
            responseMimeType: 'text/plain',
            actorUserId: actorUid,
            routeContext: 'functions/ai/generateExamAnalysisAiSummary',
        });
    }
    catch (err) {
        await (0, ai_quota_service_js_1.refundAiQuotaOnFailure)(firebase_admin_js_1.db, reservation);
        await (0, ai_quota_service_js_1.recordAiUsageLog)(firebase_admin_js_1.db, {
            userId: actorUid,
            orgId: quotaOrgId,
            featureKey: 'exam_ai_summary',
            modelUsed: examPromptCfg.primaryModel,
            promptTokens: 0,
            completionTokens: 0,
            totalTokens: 0,
            latencyMs: 0,
            status: 'error',
            providerMode: 'live',
            errorCode: err instanceof https_1.HttpsError ? err.code : 'internal',
        });
        throw err;
    }
    const aiSummary = geminiResult.text.trim();
    if (!aiSummary) {
        await (0, ai_quota_service_js_1.refundAiQuotaOnFailure)(firebase_admin_js_1.db, reservation);
        throw new https_1.HttpsError('internal', 'Yapay zeka servisinden geçerli bir deneme yorumu alınamadı.');
    }
    const batch = firebase_admin_js_1.db.batch();
    batch.update(analysisSnap.ref, {
        aiSummary,
        updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
    });
    const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
    batch.set(auditRef, {
        id: auditRef.id,
        orgId: examResult.orgId ?? null,
        performedBy: actorUid,
        actionType: 'update',
        targetCollection: 'exam_analyses',
        targetDocId: analysisSnap.id,
        changesDiff: {
            aiHook: { from: null, to: 'exam_ai_summary' },
            aiSummaryLength: {
                from: existingSummary.length,
                to: aiSummary.length,
            },
            actorRole: { from: null, to: authCtx.actorRole },
        },
        createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
        expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
    });
    await batch.commit();
    await (0, ai_quota_service_js_1.recordAiUsageLog)(firebase_admin_js_1.db, {
        userId: actorUid,
        orgId: quotaOrgId,
        featureKey: 'exam_ai_summary',
        modelUsed: geminiResult.modelUsed,
        promptTokens: geminiResult.tokenUsage.promptTokens,
        completionTokens: geminiResult.tokenUsage.completionTokens,
        totalTokens: geminiResult.tokenUsage.totalTokens,
        latencyMs: geminiResult.latencyMs,
        status: 'success',
        providerMode: geminiResult.providerMode,
        summaryText: `Deneme derin okuma üretildi (${examResultId})`,
    });
    return {
        aiSummary,
        cached: false,
        remainingQuota: reservation.remainingQuota,
        providerMode: geminiResult.providerMode === 'live' ? 'live_gemini' : 'emulator_stub',
        modelUsed: geminiResult.modelUsed,
    };
});
/**
 * Generates and persists `assessment_responses.aiInsight` using the template's
 * `aiPromptTemplate` and strict non-clinical PDR educational guidance guardrails.
 * Zero-Trust: Only target student, active/grace_period coach, or SuperAdmin may invoke.
 * Writes ONLY `aiInsight` to `assessment_responses` (no `updatedAt` field in schema).
 */
exports.generateAssessmentAiInsight = (0, https_1.onCall)({
    region: REGION,
    maxInstances: 20,
    timeoutSeconds: 60,
    secrets: server_secrets_js_1.GEMINI_SECRETS,
}, async (request) => {
    const actorUid = request.auth?.uid;
    if (!actorUid) {
        throw new https_1.HttpsError('unauthenticated', 'Bu işlem için oturum açmanız zorunludur.');
    }
    const responseId = typeof request.data?.responseId === 'string'
        ? request.data.responseId.trim()
        : '';
    const forceRegenerate = request.data?.forceRegenerate === true;
    if (!responseId || responseId.length > 160) {
        throw new https_1.HttpsError('invalid-argument', 'Geçerli bir envanter yanıt kimliği (responseId) gereklidir.');
    }
    const responseSnap = await firebase_admin_js_1.db
        .collection('assessment_responses')
        .doc(responseId)
        .get();
    if (!responseSnap.exists) {
        throw new https_1.HttpsError('not-found', 'Envanter yanıt kaydı bulunamadı.');
    }
    const rawResponse = responseSnap.data() ?? {};
    const responseDoc = {
        id: responseSnap.id,
        templateId: typeof rawResponse.templateId === 'string'
            ? rawResponse.templateId
            : '',
        templateVersion: typeof rawResponse.templateVersion === 'number'
            ? rawResponse.templateVersion
            : 1,
        studentId: typeof rawResponse.studentId === 'string' ? rawResponse.studentId : '',
        orgId: typeof rawResponse.orgId === 'string' ? rawResponse.orgId : null,
        answers: rawResponse.answers && typeof rawResponse.answers === 'object'
            ? rawResponse.answers
            : {},
        dimensionScores: rawResponse.dimensionScores &&
            typeof rawResponse.dimensionScores === 'object'
            ? rawResponse.dimensionScores
            : {},
        totalScore: typeof rawResponse.totalScore === 'number'
            ? rawResponse.totalScore
            : null,
        resultLabel: typeof rawResponse.resultLabel === 'string'
            ? rawResponse.resultLabel
            : null,
        aiInsight: typeof rawResponse.aiInsight === 'string'
            ? rawResponse.aiInsight
            : null,
    };
    const authCtx = await (0, insights_helpers_js_1.assertCanGenerateStudentInsight)(firebase_admin_js_1.db, actorUid, (request.auth?.token ?? {}), responseDoc.studentId);
    const existingInsight = responseDoc.aiInsight?.trim() ?? '';
    if (existingInsight && !forceRegenerate) {
        return {
            aiInsight: existingInsight,
            cached: true,
            remainingQuota: null,
            providerMode: 'cached',
            modelUsed: null,
        };
    }
    await (0, insights_helpers_js_1.assertNotInCooldown)(firebase_admin_js_1.db, {
        targetCollection: 'assessment_responses',
        targetDocId: responseSnap.id,
        aiHook: 'assessment_ai_insight',
        cooldownSeconds: 300,
    });
    const templateSnap = responseDoc.templateId
        ? await firebase_admin_js_1.db
            .collection('assessment_templates')
            .doc(responseDoc.templateId)
            .get()
        : null;
    const rawTemplate = templateSnap?.exists ? (templateSnap.data() ?? {}) : {};
    const templateDoc = {
        id: responseDoc.templateId || 'unknown_template',
        title: typeof rawTemplate.title === 'string'
            ? rawTemplate.title
            : responseDoc.templateId,
        category: typeof rawTemplate.category === 'string'
            ? rawTemplate.category
            : 'personality',
        scoringMode: typeof rawTemplate.scoringMode === 'string'
            ? rawTemplate.scoringMode
            : 'weighted_dimensions',
        questions: Array.isArray(rawTemplate.questions)
            ? rawTemplate.questions
            : [],
        aiPromptTemplate: typeof rawTemplate.aiPromptTemplate === 'string'
            ? rawTemplate.aiPromptTemplate
            : null,
    };
    const { systemInstruction, userPrompt } = (0, insights_helpers_js_1.compileAssessmentPromptServer)(templateDoc, responseDoc);
    const quotaOrgId = authCtx.activeOrgId ?? responseDoc.orgId ?? null;
    const reservation = await (0, ai_quota_service_js_1.reserveAndConsumeAiQuota)(firebase_admin_js_1.db, {
        userId: authCtx.quotaTargetUid,
        orgId: quotaOrgId,
        featureKey: 'assessment_ai_insight',
        units: 1,
        allowSuperAdminBypass: authCtx.isSuperAdmin,
    });
    const assessmentPromptCfg = await (0, prompt_registry_service_js_1.resolveServerAiPromptConfig)(firebase_admin_js_1.db, 'assessment_insight');
    let geminiResult;
    try {
        geminiResult = await (0, gemini_client_js_1.callGeminiStructured)({
            taskKind: 'deep_analysis',
            modelOverride: assessmentPromptCfg.primaryModel,
            fallbackModelOverride: assessmentPromptCfg.fallbackModel,
            systemInstruction: assessmentPromptCfg.systemPrompt || systemInstruction,
            userPrompt,
            maxOutputTokens: assessmentPromptCfg.maxOutputTokens,
            temperature: assessmentPromptCfg.temperature,
            responseMimeType: 'text/plain',
            actorUserId: actorUid,
            routeContext: 'functions/ai/generateAssessmentAiInsight',
        });
    }
    catch (err) {
        await (0, ai_quota_service_js_1.refundAiQuotaOnFailure)(firebase_admin_js_1.db, reservation);
        await (0, ai_quota_service_js_1.recordAiUsageLog)(firebase_admin_js_1.db, {
            userId: actorUid,
            orgId: quotaOrgId,
            featureKey: 'assessment_ai_insight',
            modelUsed: assessmentPromptCfg.primaryModel,
            promptTokens: 0,
            completionTokens: 0,
            totalTokens: 0,
            latencyMs: 0,
            status: 'error',
            providerMode: 'live',
            errorCode: err instanceof https_1.HttpsError ? err.code : 'internal',
        });
        throw err;
    }
    const aiInsight = geminiResult.text.trim();
    if (!aiInsight) {
        await (0, ai_quota_service_js_1.refundAiQuotaOnFailure)(firebase_admin_js_1.db, reservation);
        throw new https_1.HttpsError('internal', 'Yapay zeka servisinden geçerli bir envanter rehberlik yorumu alınamadı.');
    }
    // Strict Schema Lock: `assessment_responses` does NOT contain `updatedAt`.
    const batch = firebase_admin_js_1.db.batch();
    batch.update(responseSnap.ref, {
        aiInsight,
    });
    const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
    batch.set(auditRef, {
        id: auditRef.id,
        orgId: responseDoc.orgId ?? null,
        performedBy: actorUid,
        actionType: 'update',
        targetCollection: 'assessment_responses',
        targetDocId: responseSnap.id,
        changesDiff: {
            aiHook: { from: null, to: 'assessment_ai_insight' },
            aiInsightLength: {
                from: existingInsight.length,
                to: aiInsight.length,
            },
            actorRole: { from: null, to: authCtx.actorRole },
        },
        createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
        expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
    });
    await batch.commit();
    await (0, ai_quota_service_js_1.recordAiUsageLog)(firebase_admin_js_1.db, {
        userId: actorUid,
        orgId: quotaOrgId,
        featureKey: 'assessment_ai_insight',
        modelUsed: geminiResult.modelUsed,
        promptTokens: geminiResult.tokenUsage.promptTokens,
        completionTokens: geminiResult.tokenUsage.completionTokens,
        totalTokens: geminiResult.tokenUsage.totalTokens,
        latencyMs: geminiResult.latencyMs,
        status: 'success',
        providerMode: geminiResult.providerMode,
        summaryText: `Envanter PDR rehberlik yorumu üretildi (${responseId})`,
    });
    return {
        aiInsight,
        cached: false,
        remainingQuota: reservation.remainingQuota,
        providerMode: geminiResult.providerMode === 'live' ? 'live_gemini' : 'emulator_stub',
        modelUsed: geminiResult.modelUsed,
    };
});
//# sourceMappingURL=academic-insights.functions.js.map