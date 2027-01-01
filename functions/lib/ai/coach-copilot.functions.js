"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.generateCoachCopilotResponse = void 0;
// FILE: functions/src/ai/coach-copilot.functions.ts
const https_1 = require("firebase-functions/v2/https");
const firestore_1 = require("firebase-admin/firestore");
const staff_permissions_js_1 = require("../auth/staff-permissions.js");
const server_secrets_js_1 = require("../config/server-secrets.js");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const link_guards_js_1 = require("../utils/link-guards.js");
const ai_quota_service_js_1 = require("./ai-quota.service.js");
const gemini_client_js_1 = require("./gemini-client.js");
const insights_helpers_js_1 = require("./insights-helpers.js");
const pii_rag_sanitizer_js_1 = require("./pii-rag-sanitizer.js");
const prompt_registry_service_js_1 = require("./prompt-registry.service.js");
const taxonomy_context_helper_js_1 = require("./taxonomy-context.helper.js");
const REGION = 'europe-west1';
const MAX_PROMPT_LENGTH = 2000;
const AUDIT_LOG_TTL_DAYS = 365;
const ALLOWED_MODES = new Set([
    'weekly_plan_draft',
    'report_comment_draft',
    'risk_intervention',
    'general_coaching',
]);
const ALLOWED_METRICS = new Set([
    'question',
    'minute',
    'page',
    'video',
    'exam',
]);
function readOptionalId(value) {
    if (typeof value !== 'string')
        return null;
    const trimmed = value.trim();
    if (!trimmed || trimmed.length > 140 || trimmed.includes('/')) {
        return null;
    }
    return trimmed;
}
function getLast7DateKeys() {
    const keys = [];
    const now = new Date();
    for (let i = 6; i >= 0; i -= 1) {
        const d = new Date(now.getTime());
        d.setDate(now.getDate() - i);
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        keys.push(`${y}-${m}-${day}`);
    }
    return keys;
}
async function ensureCoachAiSubscriptionExists(firestore, coachUid, orgId) {
    const subQuery = await firestore
        .collection('subscriptions')
        .where('userId', '==', coachUid)
        .where('status', '==', 'active')
        .limit(1)
        .get();
    if (!subQuery.empty) {
        return;
    }
    const subId = `sub_coach_${coachUid}`;
    const subRef = firestore.collection('subscriptions').doc(subId);
    const existingSnap = await subRef.get();
    if (existingSnap.exists && existingSnap.data()?.status === 'active') {
        return;
    }
    const now = firestore_1.Timestamp.now();
    await subRef.set({
        id: subId,
        subscriberType: 'coach',
        billingType: 'prepaid_per_student_28d',
        userId: coachUid,
        orgId: orgId ?? null,
        planCode: 'tutor_25',
        status: 'active',
        activeStudentQuota: 25,
        productQuota: 0,
        seatQuota: 0,
        aiQuestionQuota: 150,
        aiQuestionUsed: 0,
        autoRenew: true,
        startsAt: now,
        endsAt: firestore_1.Timestamp.fromMillis(now.toMillis() + 365 * 86_400_000),
        createdAt: now,
        updatedAt: now,
    }, { merge: true });
}
async function assertCallerIsCoachOrAdmin(firestore, uid, claims) {
    if (await (0, staff_permissions_js_1.isSuperAdminActor)(firestore, uid, claims)) {
        return { isSuperAdmin: true, defaultOrgId: null };
    }
    const userSnap = await firestore.collection('users').doc(uid).get();
    if (!userSnap.exists) {
        throw new https_1.HttpsError('permission-denied', 'Koç ON Asistan kullanımı için aktif bir koç profili zorunludur.');
    }
    const userData = userSnap.data() ?? {};
    const primaryRole = typeof userData.primaryRoleId === 'string'
        ? userData.primaryRoleId
        : typeof userData.primaryRole === 'string'
            ? userData.primaryRole
            : '';
    const activeOrgId = typeof userData.activeCoachOrgId === 'string'
        ? userData.activeCoachOrgId
        : typeof userData.activeCourseOrgId === 'string'
            ? userData.activeCourseOrgId
            : null;
    if (primaryRole === 'coach' ||
        primaryRole === 'private_tutor' ||
        primaryRole === 'super_admin' ||
        primaryRole === 'hq_admin') {
        return { isSuperAdmin: primaryRole === 'super_admin', defaultOrgId: activeOrgId };
    }
    const providerSnap = await firestore
        .collection('provider_profiles')
        .doc(uid)
        .get();
    if (providerSnap.exists && providerSnap.data()?.isDeleted !== true) {
        return { isSuperAdmin: false, defaultOrgId: activeOrgId };
    }
    throw new https_1.HttpsError('permission-denied', 'Bu özellik yalnızca yetkili eğitim koçları ve yöneticiler tarafından kullanılabilir.');
}
/**
 * Aggregates a strictly educational 360° student summary for the Coach Copilot.
 * Zero financial/wallet/ledger data is included.
 */
async function buildCoachStudentCopilotContext(firestore, params) {
    const authCtx = await (0, insights_helpers_js_1.assertCanGenerateStudentInsight)(firestore, params.coachUid, params.actorClaims, params.studentId);
    const last7Keys = getLast7DateKeys();
    const programRefs = last7Keys.map((dateKey) => firestore
        .collection('daily_programs')
        .doc(`${params.studentId}_${dateKey}`));
    const [studentSnap, programSnaps, booksSnap, examsSnap, analysesSnap, sessionsSnap, risksSnap, subjectsSnap, topicsSnap, ragSnap,] = await Promise.all([
        firestore.collection('users').doc(params.studentId).get(),
        firestore.getAll(...programRefs).catch(() => []),
        firestore
            .collection('student_books')
            .where('studentId', '==', params.studentId)
            .where('isDeleted', '==', false)
            .limit(8)
            .get()
            .catch(() => null),
        firestore
            .collection('exam_results')
            .where('studentId', '==', params.studentId)
            .orderBy('examDate', 'desc')
            .limit(3)
            .get()
            .catch(() => null),
        firestore
            .collection('exam_analyses')
            .where('studentId', '==', params.studentId)
            .orderBy('updatedAt', 'desc')
            .limit(3)
            .get()
            .catch(() => null),
        firestore
            .collection('study_sessions')
            .where('studentId', '==', params.studentId)
            .orderBy('startedAt', 'desc')
            .limit(15)
            .get()
            .catch(() => null),
        firestore
            .collection('risk_alerts')
            .where('targetId', '==', params.studentId)
            .where('status', '==', 'open')
            .where('isDeleted', '==', false)
            .limit(5)
            .get()
            .catch(() => null),
        firestore
            .collection('curriculum_subjects')
            .where('isActive', '==', true)
            .limit(16)
            .get()
            .catch(() => null),
        firestore
            .collection('curriculum_topics')
            .where('isActive', '==', true)
            .limit(24)
            .get()
            .catch(() => null),
        firestore
            .collection('ai_knowledge_index')
            .where('allowedRoles', 'array-contains', 'coach')
            .limit(12)
            .get()
            .catch(() => null),
    ]);
    const studentData = studentSnap.data() ?? {};
    const studentProfile = studentData.studentProfile && typeof studentData.studentProfile === 'object'
        ? studentData.studentProfile
        : {};
    const streakInfo = studentData.streakInfo && typeof studentData.streakInfo === 'object'
        ? studentData.streakInfo
        : {};
    let totalTasks7d = 0;
    let completedTasks7d = 0;
    for (const snap of programSnaps) {
        if (!snap.exists)
            continue;
        const tasks = Array.isArray(snap.data()?.tasks)
            ? snap.data()?.tasks
            : [];
        totalTasks7d += tasks.length;
        completedTasks7d += tasks.filter((t) => t.isDone === true).length;
    }
    const compliancePct = totalTasks7d > 0 ? Math.round((completedTasks7d / totalTasks7d) * 100) : 0;
    const bookSummaries = [];
    if (booksSnap && !booksSnap.empty) {
        for (const bDoc of booksSnap.docs) {
            const b = bDoc.data();
            const title = (0, pii_rag_sanitizer_js_1.sanitizeForRagAndPrompt)(String(b.title ?? bDoc.id)).slice(0, 60);
            const pct = typeof b.completionPercent === 'number'
                ? Math.round(b.completionPercent)
                : 0;
            bookSummaries.push(`${title} (%${pct})`);
        }
    }
    const examTrendLines = [];
    if (examsSnap && !examsSnap.empty) {
        for (const eDoc of examsSnap.docs) {
            const e = eDoc.data();
            const net = typeof e.totalNet === 'number' ? e.totalNet.toFixed(2) : '0.00';
            examTrendLines.push(`${String(e.examDate ?? '')} ${(0, pii_rag_sanitizer_js_1.sanitizeForRagAndPrompt)(String(e.examName ?? eDoc.id)).slice(0, 50)}: ${net} Net`);
        }
    }
    const subjectMap = new Map();
    let defaultSubjectId = null;
    if (subjectsSnap && !subjectsSnap.empty) {
        for (const sDoc of subjectsSnap.docs) {
            const name = String(sDoc.data().name ?? sDoc.id);
            subjectMap.set(sDoc.id, name);
            if (!defaultSubjectId)
                defaultSubjectId = sDoc.id;
        }
    }
    const topicMap = new Map();
    let defaultTopicId = null;
    if (topicsSnap && !topicsSnap.empty) {
        for (const tDoc of topicsSnap.docs) {
            const tData = tDoc.data();
            topicMap.set(tDoc.id, {
                name: String(tData.name ?? tDoc.id),
                subjectId: typeof tData.subjectId === 'string' ? tData.subjectId : null,
            });
            if (!defaultTopicId)
                defaultTopicId = tDoc.id;
        }
    }
    const errorTopicCounts = new Map();
    if (analysesSnap && !analysesSnap.empty) {
        for (const aDoc of analysesSnap.docs) {
            const items = aDoc.data().errorItems;
            if (!items || typeof items !== 'object')
                continue;
            for (const item of Object.values(items)) {
                const sid = typeof item.subjectId === 'string' ? item.subjectId : '';
                const tid = typeof item.topicId === 'string' ? item.topicId : '';
                const reason = typeof item.errorReason === 'string'
                    ? item.errorReason
                    : 'bilgi_eksigi';
                const sLabel = subjectMap.get(sid) ?? sid;
                const tLabel = topicMap.get(tid)?.name ?? tid;
                const key = `${sLabel}/${tLabel} (${reason})`;
                errorTopicCounts.set(key, (errorTopicCounts.get(key) ?? 0) + 1);
            }
        }
    }
    let totalStudyMinutes = 0;
    let focusScoreSum = 0;
    let focusScoreCount = 0;
    if (sessionsSnap && !sessionsSnap.empty) {
        for (const sDoc of sessionsSnap.docs) {
            const s = sDoc.data();
            const sec = typeof s.durationSeconds === 'number' ? s.durationSeconds : 0;
            totalStudyMinutes += Math.round(sec / 60);
            if (typeof s.focusScore === 'number') {
                focusScoreSum += s.focusScore;
                focusScoreCount += 1;
            }
        }
    }
    const avgFocusScore = focusScoreCount > 0 ? Math.round(focusScoreSum / focusScoreCount) : 0;
    const openRiskLines = [];
    if (risksSnap && !risksSnap.empty) {
        for (const rDoc of risksSnap.docs) {
            const r = rDoc.data();
            openRiskLines.push(`[${String(r.severity ?? 'warning')}] ${(0, pii_rag_sanitizer_js_1.sanitizeForRagAndPrompt)(String(r.title ?? r.riskType ?? rDoc.id)).slice(0, 90)}`);
        }
    }
    const catalogRefLines = [];
    for (const [sid, sName] of Array.from(subjectMap.entries()).slice(0, 8)) {
        catalogRefLines.push(`subjectId="${sid}" (${sName})`);
    }
    const ragSources = [];
    if (ragSnap && !ragSnap.empty) {
        for (const rDoc of ragSnap.docs.slice(0, 4)) {
            const rd = rDoc.data();
            const snippet = (0, pii_rag_sanitizer_js_1.sanitizeForRagAndPrompt)(String(rd.contentSummary ?? '')).slice(0, 220);
            if (!snippet)
                continue;
            ragSources.push({
                chunkId: rDoc.id,
                sourceCollection: String(rd.sourceCollection ?? 'curriculum_topics'),
                entityType: String(rd.entityType ?? 'blueprint_doc'),
                snippet,
            });
        }
    }
    const topErrors = Array.from(errorTopicCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([label, cnt]) => `${label} x${cnt}`);
    const serverTaxonomy = await (0, taxonomy_context_helper_js_1.loadServerAcademicTaxonomy)(firestore);
    const resolvedTax = (0, taxonomy_context_helper_js_1.resolveStudentTaxonomyLabels)(serverTaxonomy, studentProfile);
    const contextLines = [
        `Öğrenci Akademik Seviye: Sınıf=${resolvedTax.gradeLabel}, Alan=${resolvedTax.trackLabel}, Müfredat=${resolvedTax.curriculumVersion}, Hedef=${(0, pii_rag_sanitizer_js_1.sanitizeForRagAndPrompt)(String(studentProfile.targetUniversity ?? 'Belirtilmedi')).slice(0, 60)}`,
        resolvedTax.targetExamLevelIds.length > 0
            ? `Hedef Sınav Kademeleri: ${resolvedTax.targetExamLevelIds.join(', ')}`
            : '',
        `Seri & Son 7 Gün Görev Uyumu: Aktif Seri=${Number(streakInfo.currentStreak ?? 0)} gün, Tamamlanan Görev=${completedTasks7d}/${totalTasks7d} (%${compliancePct})`,
        `Son 15 Odak Oturumu: Toplam ${totalStudyMinutes} dk, Ortalama Odak Skoru=${avgFocusScore}/100`,
        `Takip Edilen Kitaplar: ${bookSummaries.length > 0 ? bookSummaries.join(', ') : 'Kayıtlı aktif kitap yok'}`,
        `Son 3 Deneme Trendi: ${examTrendLines.length > 0 ? examTrendLines.join(' | ') : 'Deneme kaydı yok'}`,
        `Tekrarlayan Hata Konuları: ${topErrors.length > 0 ? topErrors.join(', ') : 'Hata analizi kaydı yok'}`,
        `Açık Risk Sinyalleri: ${openRiskLines.length > 0 ? openRiskLines.join(' | ') : 'Açık risk uyarısı yok'}`,
        `Mevcut Müfredat Ders ID Referansları: ${catalogRefLines.join(', ') || 'Genel'}`,
        params.weekStartIso ? `Hedef Hafta Başlangıcı: ${params.weekStartIso}` : '',
        params.periodStart || params.periodEnd
            ? `Değerlendirme Dönemi: ${params.periodStart ?? ''} - ${params.periodEnd ?? ''}`
            : '',
    ].filter(Boolean);
    return {
        orgId: authCtx.activeOrgId,
        contextSummaryText: contextLines.join('\n'),
        ragSources,
        defaultSubjectId,
        defaultTopicId,
    };
}
function buildModeSystemInstruction(mode, activeTaskTypesSpec) {
    const base = 'Sen FocusON Akademi bünyesinde eğitim koçlarına destek olan İnsan-Onaylı (Human-in-the-Loop) Koç ON Asistan Copilotusun. Tıbbi veya klinik teşhis koyma; cüzdan/finans tahmini yapma. Ürettiğin tüm öneriler koç onayından sonra taslaklara aktarılır.';
    if (mode === 'weekly_plan_draft') {
        const taskTypesLine = activeTaskTypesSpec && activeTaskTypesSpec.length > 0
            ? `Aktif sistem görev türleri (metricType için bunlardan birini seç): ${activeTaskTypesSpec}.`
            : 'metricType için "question" | "minute" | "page" | "video" | "exam" değerlerinden birini seç.';
        return [
            base,
            'Yanıtını KESİNLİKLE geçerli bir JSON nesnesi olarak döndür:',
            '{ "assistantReply": "Koça hitaben kısa pedagojik açıklama", "proposedDraftTasks": [ { "dayOffset": 0, "title": "Görev başlığı", "subjectId": null, "topicId": null, "metricType": "soru_cozumu", "targetValue": 30, "note": "Kısa koç notu" } ] }',
            `dayOffset 0 (Pazartesi) ile 6 (Pazar) arasında tam sayı olmalıdır. ${taskTypesLine} En fazla 14 görev üret.`,
        ].join('\n');
    }
    if (mode === 'report_comment_draft') {
        return [
            base,
            'Yanıtını KESİNLİKLE geçerli bir JSON nesnesi olarak döndür:',
            '{ "assistantReply": "Koça kısa açıklama", "proposedGeneralComment": "Veli ve öğrenciyle paylaşılabilecek 1 paragraflık yapıcı değerlendirme metni", "proposedNextPeriodTargets": ["Hedef 1", "Hedef 2", "Hedef 3"] }',
        ].join('\n');
    }
    if (mode === 'risk_intervention') {
        return [
            base,
            'Yanıtını KESİNLİKLE geçerli bir JSON nesnesi olarak döndür:',
            '{ "assistantReply": "Koça kısa açıklama", "riskSummary": "Riskin kök neden özeti", "actionSteps": ["Adım 1", "Adım 2", "Adım 3"], "parentCommunicationDraft": "Veliye gönderilebilecek sakin ve yapıcı mesaj taslağı" }',
        ].join('\n');
    }
    return [
        base,
        'Genel koçluk danışmanı modundasın. Koçun sorusuna doğrudan, uygulanabilir, yapılandırılmış Türkçe koçluk stratejileriyle yanıt ver.',
    ].join('\n');
}
function parseCopilotOutputSafe(mode, rawText, fallbackIds, allowedMetricCodes = ALLOWED_METRICS) {
    const cleaned = rawText
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
    if (mode === 'general_coaching') {
        return {
            assistantReply: cleaned || 'Koçluk stratejisi önerisi hazırlandı.',
            structuredProposal: null,
        };
    }
    let parsed = null;
    try {
        const candidate = JSON.parse(cleaned);
        if (candidate && typeof candidate === 'object') {
            parsed = candidate;
        }
    }
    catch {
        parsed = null;
    }
    const assistantReply = parsed &&
        typeof parsed.assistantReply === 'string' &&
        parsed.assistantReply.trim().length > 0
        ? parsed.assistantReply.trim()
        : 'Öğrenci verileri analiz edilerek koç onayına hazır taslak öneri oluşturuldu.';
    if (mode === 'weekly_plan_draft') {
        const rawList = parsed && Array.isArray(parsed.proposedDraftTasks)
            ? parsed.proposedDraftTasks
            : [];
        const sanitizedTasks = [];
        for (const item of rawList.slice(0, 21)) {
            if (!item || typeof item !== 'object')
                continue;
            const rec = item;
            const rawDay = typeof rec.dayOffset === 'number' ? Math.round(rec.dayOffset) : 0;
            const dayOffset = Math.max(0, Math.min(6, rawDay));
            const title = (0, pii_rag_sanitizer_js_1.sanitizeForRagAndPrompt)(typeof rec.title === 'string' ? rec.title : 'Telafi Çalışma Görevi').slice(0, 140);
            if (!title)
                continue;
            const rawMetric = typeof rec.metricType === 'string' ? rec.metricType.trim() : 'question';
            const metricType = allowedMetricCodes.has(rawMetric)
                ? rawMetric
                : 'question';
            const rawTarget = typeof rec.targetValue === 'number' && Number.isFinite(rec.targetValue)
                ? Math.round(rec.targetValue)
                : 30;
            const targetValue = Math.max(1, Math.min(500, rawTarget));
            const subjectId = readOptionalId(rec.subjectId) ?? fallbackIds.defaultSubjectId;
            const topicId = readOptionalId(rec.topicId) ?? fallbackIds.defaultTopicId;
            const note = (0, pii_rag_sanitizer_js_1.sanitizeForRagAndPrompt)(typeof rec.note === 'string' ? rec.note : '').slice(0, 240);
            sanitizedTasks.push({
                dayOffset,
                title,
                subjectId,
                topicId,
                metricType,
                targetValue,
                note,
            });
        }
        if (sanitizedTasks.length === 0) {
            sanitizedTasks.push({
                dayOffset: 0,
                title: 'Öncelikli Konu Kök Neden Telafi Soru Çözümü',
                subjectId: fallbackIds.defaultSubjectId,
                topicId: fallbackIds.defaultTopicId,
                metricType: 'question',
                targetValue: 35,
                note: 'Son deneme hata analizindeki öncelikli konuya odaklan.',
            }, {
                dayOffset: 2,
                title: 'Takip Edilen Kaynaktan İlerleme Bloğu',
                subjectId: fallbackIds.defaultSubjectId,
                topicId: fallbackIds.defaultTopicId,
                metricType: 'page',
                targetValue: 15,
                note: 'Çözülemeyen soruları Soru Kasasına ekle.',
            }, {
                dayOffset: 4,
                title: 'Odak Disiplini Etüdü (Pomodoro)',
                subjectId: fallbackIds.defaultSubjectId,
                topicId: fallbackIds.defaultTopicId,
                metricType: 'minute',
                targetValue: 60,
                note: 'Kesintisiz odak bloğu.',
            });
        }
        return {
            assistantReply,
            structuredProposal: {
                kind: 'weekly_plan_draft',
                proposedDraftTasks: sanitizedTasks,
            },
        };
    }
    if (mode === 'report_comment_draft') {
        const proposedGeneralComment = parsed &&
            typeof parsed.proposedGeneralComment === 'string' &&
            parsed.proposedGeneralComment.trim().length > 0
            ? (0, pii_rag_sanitizer_js_1.sanitizeForRagAndPrompt)(parsed.proposedGeneralComment).slice(0, 2400)
            : (0, pii_rag_sanitizer_js_1.sanitizeForRagAndPrompt)(cleaned).slice(0, 2000) ||
                'Öğrencimizin bu dönemdeki çalışma disiplini ve görev takibi olumlu ilerlemektedir. Tespit edilen eksik kazanımlara yönelik telafi soru çözümleriyle bir sonraki periyotta net istikrarının artmasını hedefliyoruz.';
        const rawTargets = parsed && Array.isArray(parsed.proposedNextPeriodTargets)
            ? parsed.proposedNextPeriodTargets
            : [];
        const proposedNextPeriodTargets = rawTargets
            .filter((t) => typeof t === 'string' && t.trim().length > 0)
            .map((t) => (0, pii_rag_sanitizer_js_1.sanitizeForRagAndPrompt)(t).slice(0, 240))
            .slice(0, 6);
        if (proposedNextPeriodTargets.length === 0) {
            proposedNextPeriodTargets.push('Haftalık program tamamlama oranını %85 ve üzerinde tutmak.', 'Öncelikli telafi konularından haftalık en az 90 soru çözmek.');
        }
        return {
            assistantReply,
            structuredProposal: {
                kind: 'report_comment_draft',
                proposedGeneralComment,
                proposedNextPeriodTargets,
            },
        };
    }
    // risk_intervention
    const riskSummary = parsed &&
        typeof parsed.riskSummary === 'string' &&
        parsed.riskSummary.trim().length > 0
        ? (0, pii_rag_sanitizer_js_1.sanitizeForRagAndPrompt)(parsed.riskSummary).slice(0, 1200)
        : 'Öğrencinin son haftaki görev tamamlama ve odak verilerinde tempo kaybı sinyali tespit edildi.';
    const rawSteps = parsed && Array.isArray(parsed.actionSteps)
        ? parsed.actionSteps
        : [];
    const actionSteps = rawSteps
        .filter((s) => typeof s === 'string' && s.trim().length > 0)
        .map((s) => (0, pii_rag_sanitizer_js_1.sanitizeForRagAndPrompt)(s).slice(0, 240))
        .slice(0, 6);
    if (actionSteps.length === 0) {
        actionSteps.push('Günlük görev sayısını geçici olarak sadeleştirip kazanım odaklı kısa bloklara geç.', 'Öğrenciyle 15 dakikalık birebir plan kalibrasyon görüşmesi gerçekleştir.');
    }
    const parentCommunicationDraft = parsed &&
        typeof parsed.parentCommunicationDraft === 'string' &&
        parsed.parentCommunicationDraft.trim().length > 0
        ? (0, pii_rag_sanitizer_js_1.sanitizeForRagAndPrompt)(parsed.parentCommunicationDraft).slice(0, 1500)
        : 'Merhaba, öğrencimizin çalışma temposunu desteklemek adına bu haftaki çalışma planında odak artırıcı bir düzenleme yaptık. Süreci birlikte takip etmeye devam edeceğiz.';
    return {
        assistantReply,
        structuredProposal: {
            kind: 'risk_intervention',
            riskSummary,
            actionSteps,
            parentCommunicationDraft,
        },
    };
}
exports.generateCoachCopilotResponse = (0, https_1.onCall)({
    region: REGION,
    maxInstances: 20,
    timeoutSeconds: 60,
    secrets: server_secrets_js_1.GEMINI_SECRETS,
}, async (request) => {
    const coachUid = request.auth?.uid?.trim();
    if (!coachUid) {
        throw new https_1.HttpsError('unauthenticated', 'Koç ON Asistan için oturum açmanız zorunludur.');
    }
    const actorClaims = (request.auth?.token ?? {});
    const callerMeta = await assertCallerIsCoachOrAdmin(firebase_admin_js_1.db, coachUid, actorClaims);
    const rawMode = typeof request.data?.mode === 'string' ? request.data.mode : '';
    const mode = ALLOWED_MODES.has(rawMode)
        ? rawMode
        : 'general_coaching';
    const rawPrompt = typeof request.data?.prompt === 'string'
        ? request.data.prompt.trim()
        : '';
    if (!rawPrompt || rawPrompt.length > MAX_PROMPT_LENGTH) {
        throw new https_1.HttpsError('invalid-argument', `İstem metni 1 ile ${MAX_PROMPT_LENGTH} karakter arasında olmalıdır.`);
    }
    const studentId = readOptionalId(request.data?.studentId);
    if (mode !== 'general_coaching' && !studentId) {
        throw new https_1.HttpsError('invalid-argument', 'STUDENT_CONTEXT_REQUIRED: Taslak program, rapor yorumu veya risk müdahale modları için portföyünüzden bir öğrenci seçmelisiniz.');
    }
    const injectionCheck = (0, pii_rag_sanitizer_js_1.detectPromptInjectionRisk)(rawPrompt);
    if (injectionCheck.isHighRisk) {
        await firebase_admin_js_1.db.collection('audit_logs').add({
            orgId: callerMeta.defaultOrgId,
            performedBy: coachUid,
            actionType: 'update',
            targetCollection: 'ai_chats',
            targetDocId: `coach_prompt_guard_${coachUid}`,
            changesDiff: {
                featureKey: { from: null, to: 'coach_copilot' },
                blockedPatterns: {
                    from: null,
                    to: injectionCheck.matchedPatterns.join(','),
                },
            },
            createdAt: firestore_1.FieldValue.serverTimestamp(),
            expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(AUDIT_LOG_TTL_DAYS),
        });
        throw new https_1.HttpsError('invalid-argument', 'PROMPT_INJECTION_BLOCKED: Güvenlik politikası gereği sistem talimatlarını değiştirmeye yönelik ifadeler işlenemez.');
    }
    const sanitizedPrompt = (0, pii_rag_sanitizer_js_1.sanitizeForRagAndPrompt)(rawPrompt);
    if (!sanitizedPrompt) {
        throw new https_1.HttpsError('invalid-argument', 'Geçerli bir koçluk istemi girmelisiniz.');
    }
    const requestedSessionId = readOptionalId(request.data?.sessionId);
    let chatRef = requestedSessionId
        ? firebase_admin_js_1.db.collection('ai_chats').doc(requestedSessionId)
        : null;
    let historyLines = [];
    if (chatRef) {
        const chatSnap = await chatRef.get();
        if (!chatSnap.exists) {
            throw new https_1.HttpsError('not-found', 'Seçili Koç Copilot oturumu bulunamadı.');
        }
        if (chatSnap.data()?.userId !== coachUid && !callerMeta.isSuperAdmin) {
            throw new https_1.HttpsError('permission-denied', 'Yalnızca kendi Koç Copilot oturumlarınıza mesaj gönderebilirsiniz.');
        }
        const recentMsgs = await chatRef
            .collection('messages')
            .orderBy('createdAt', 'desc')
            .limit(6)
            .get();
        historyLines = recentMsgs.docs
            .reverse()
            .map((mDoc) => {
            const m = mDoc.data();
            const label = m.senderRole === 'user' ? 'Koç' : 'ON Asistan Copilot';
            return `${label}: ${String(m.content ?? '').slice(0, 360)}`;
        });
    }
    else {
        chatRef = firebase_admin_js_1.db.collection('ai_chats').doc();
    }
    const studentCtx = studentId
        ? await buildCoachStudentCopilotContext(firebase_admin_js_1.db, {
            coachUid,
            actorClaims,
            studentId,
            weekStartIso: readOptionalId(request.data?.weekStartIso),
            periodStart: readOptionalId(request.data?.periodStart),
            periodEnd: readOptionalId(request.data?.periodEnd),
        })
        : {
            orgId: callerMeta.defaultOrgId,
            contextSummaryText: 'Genel Koçluk Modu (Belirli bir öğrenci seçilmedi).',
            ragSources: [],
            defaultSubjectId: null,
            defaultTopicId: null,
        };
    await ensureCoachAiSubscriptionExists(firebase_admin_js_1.db, coachUid, studentCtx.orgId ?? callerMeta.defaultOrgId);
    const reservation = await (0, ai_quota_service_js_1.reserveAndConsumeAiQuota)(firebase_admin_js_1.db, {
        userId: coachUid,
        orgId: studentCtx.orgId ?? callerMeta.defaultOrgId,
        featureKey: 'coach_copilot',
        units: 1,
        allowSuperAdminBypass: callerMeta.isSuperAdmin,
    });
    const isStructuredMode = mode !== 'general_coaching';
    const taskKind = mode === 'weekly_plan_draft' || mode === 'report_comment_draft'
        ? 'deep_analysis'
        : 'fast_chat';
    const userPromptBlocks = [
        `Çalışma Modu: ${mode}`,
        `Öğrenci 360° Eğitsel Bağlam:\n${studentCtx.contextSummaryText}`,
        studentCtx.ragSources.length > 0
            ? `İlgili RAG Kaynakları:\n${studentCtx.ragSources
                .map((r, i) => `${i + 1}. ${r.snippet}`)
                .join('\n')}`
            : '',
        historyLines.length > 0
            ? `Son Oturum Geçmişi:\n${historyLines.join('\n')}`
            : '',
        `Koçun İstemi:\n${sanitizedPrompt}`,
    ].filter(Boolean);
    const serverTaxonomy = await (0, taxonomy_context_helper_js_1.loadServerAcademicTaxonomy)(firebase_admin_js_1.db);
    const copilotTaskMeta = (0, taxonomy_context_helper_js_1.getActiveCopilotTaskTypes)(serverTaxonomy);
    const promptKeyByMode = {
        general_coaching: 'coach_copilot_general',
        weekly_plan_draft: 'coach_copilot_weekly_plan',
        report_comment_draft: 'coach_copilot_report_comment',
        risk_intervention: 'coach_copilot_risk_intervention',
    };
    const promptCfg = await (0, prompt_registry_service_js_1.resolveServerAiPromptConfig)(firebase_admin_js_1.db, promptKeyByMode[mode]);
    const systemInstruction = mode === 'weekly_plan_draft' && copilotTaskMeta.promptSpecLine
        ? `${promptCfg.systemPrompt}\nAktif sistem görev türleri (metricType için bunlardan birini seç): ${copilotTaskMeta.promptSpecLine}.`
        : promptCfg.systemPrompt ||
            buildModeSystemInstruction(mode, copilotTaskMeta.promptSpecLine);
    let geminiResult;
    try {
        geminiResult = await (0, gemini_client_js_1.callGeminiStructured)({
            taskKind,
            modelOverride: promptCfg.primaryModel,
            fallbackModelOverride: promptCfg.fallbackModel,
            systemInstruction,
            userPrompt: userPromptBlocks.join('\n\n'),
            maxOutputTokens: promptCfg.maxOutputTokens,
            temperature: promptCfg.temperature,
            responseMimeType: isStructuredMode ? 'application/json' : 'text/plain',
            actorUserId: coachUid,
            routeContext: `functions/ai/generateCoachCopilotResponse:${mode}`,
        });
    }
    catch (err) {
        await (0, ai_quota_service_js_1.refundAiQuotaOnFailure)(firebase_admin_js_1.db, reservation);
        await (0, ai_quota_service_js_1.recordAiUsageLog)(firebase_admin_js_1.db, {
            userId: coachUid,
            orgId: studentCtx.orgId ?? callerMeta.defaultOrgId,
            featureKey: 'coach_copilot',
            modelUsed: promptCfg.primaryModel,
            promptTokens: 0,
            completionTokens: 0,
            totalTokens: 0,
            latencyMs: 0,
            status: 'error',
            providerMode: 'live',
            errorCode: err instanceof https_1.HttpsError ? err.code : 'internal',
            summaryText: `Koç Copilot hatası (${mode}) — kota iade edildi.`,
        });
        throw err;
    }
    const parsedOutput = parseCopilotOutputSafe(mode, geminiResult.text, {
        defaultSubjectId: studentCtx.defaultSubjectId,
        defaultTopicId: studentCtx.defaultTopicId,
    }, copilotTaskMeta.allowedMetricCodes);
    const sessionId = chatRef.id;
    const userMsgRef = chatRef.collection('messages').doc();
    const assistantMsgRef = chatRef.collection('messages').doc();
    const auditRef = firebase_admin_js_1.db.collection('audit_logs').doc();
    const nowTs = firestore_1.FieldValue.serverTimestamp();
    const retrievedChunkIds = studentCtx.ragSources.map((r) => r.chunkId);
    const toolCallsSummary = parsedOutput.structuredProposal
        ? [
            {
                name: `copilot_proposal:${mode}`,
                status: 'success',
                summaryText: JSON.stringify(parsedOutput.structuredProposal).slice(0, 3500),
            },
        ]
        : null;
    const batch = firebase_admin_js_1.db.batch();
    if (!requestedSessionId) {
        batch.set(chatRef, {
            id: sessionId,
            orgId: studentCtx.orgId ?? callerMeta.defaultOrgId,
            userId: coachUid,
            userRoleId: 'coach',
            targetStudentId: studentId ?? null,
            assistantType: 'coach_on_assistant',
            title: sanitizedPrompt.slice(0, 72),
            messageCount: 2,
            lastCoachViewedCount: 2,
            lastMessageAt: nowTs,
            createdAt: nowTs,
            updatedAt: nowTs,
        });
    }
    else {
        batch.update(chatRef, {
            targetStudentId: studentId ?? null,
            messageCount: firestore_1.FieldValue.increment(2),
            lastCoachViewedCount: firestore_1.FieldValue.increment(2),
            lastMessageAt: nowTs,
            updatedAt: nowTs,
        });
    }
    batch.set(userMsgRef, {
        id: userMsgRef.id,
        chatId: sessionId,
        senderRole: 'user',
        content: sanitizedPrompt,
        retrievedChunkIds: [],
        toolCallsSummary: [
            {
                name: `copilot_mode:${mode}`,
                status: 'success',
                summaryText: JSON.stringify({
                    mode,
                    studentId: studentId ?? null,
                }),
            },
        ],
        tokenUsage: null,
        isError: false,
        createdAt: nowTs,
    });
    batch.set(assistantMsgRef, {
        id: assistantMsgRef.id,
        chatId: sessionId,
        senderRole: 'assistant',
        content: parsedOutput.assistantReply,
        retrievedChunkIds,
        toolCallsSummary,
        tokenUsage: geminiResult.tokenUsage,
        isError: false,
        createdAt: nowTs,
    });
    batch.set(auditRef, {
        id: auditRef.id,
        orgId: studentCtx.orgId ?? callerMeta.defaultOrgId,
        performedBy: coachUid,
        actionType: requestedSessionId ? 'update' : 'create',
        targetCollection: 'ai_chats',
        targetDocId: sessionId,
        changesDiff: {
            copilotMode: { from: null, to: mode },
            targetStudentId: { from: null, to: studentId ?? 'general' },
        },
        createdAt: nowTs,
        expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(AUDIT_LOG_TTL_DAYS),
    });
    await batch.commit();
    await (0, ai_quota_service_js_1.recordAiUsageLog)(firebase_admin_js_1.db, {
        userId: coachUid,
        orgId: studentCtx.orgId ?? callerMeta.defaultOrgId,
        featureKey: `coach_copilot_${mode}`,
        modelUsed: geminiResult.modelUsed,
        promptTokens: geminiResult.tokenUsage.promptTokens,
        completionTokens: geminiResult.tokenUsage.completionTokens,
        totalTokens: geminiResult.tokenUsage.totalTokens,
        latencyMs: geminiResult.latencyMs,
        status: 'success',
        providerMode: geminiResult.providerMode,
        summaryText: `Koç ON Asistan Copilot (${mode}) yanıtı üretildi.`,
    });
    return {
        sessionId,
        assistantMessage: {
            id: assistantMsgRef.id,
            content: parsedOutput.assistantReply,
            retrievedChunkIds,
            tokenUsage: geminiResult.tokenUsage,
        },
        structuredProposal: parsedOutput.structuredProposal,
        ragSources: studentCtx.ragSources,
        remainingQuota: reservation.remainingQuota,
        providerMode: geminiResult.providerMode,
        modelUsed: geminiResult.modelUsed,
    };
});
//# sourceMappingURL=coach-copilot.functions.js.map