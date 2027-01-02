"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.aiDistributeTaskPool = void 0;
// FILE: functions/src/program/program-ai-pool.functions.ts
const https_1 = require("firebase-functions/v2/https");
const ai_quota_service_js_1 = require("../ai/ai-quota.service.js");
const gemini_client_js_1 = require("../ai/gemini-client.js");
const pii_rag_sanitizer_js_1 = require("../ai/pii-rag-sanitizer.js");
const prompt_registry_service_js_1 = require("../ai/prompt-registry.service.js");
const staff_permissions_js_1 = require("../auth/staff-permissions.js");
const server_secrets_js_1 = require("../config/server-secrets.js");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const link_guards_js_1 = require("../utils/link-guards.js");
const weekly_program_server_helpers_js_1 = require("./weekly-program-server-helpers.js");
const CALLABLE_OPTIONS = {
    region: 'europe-west1',
    cors: true,
    timeoutSeconds: 60,
    memory: '256MiB',
    maxInstances: 20,
    secrets: server_secrets_js_1.GEMINI_SECRETS,
};
function isFunctionsEmulatorMode() {
    return (process.env.FUNCTIONS_EMULATOR === 'true' ||
        Boolean(process.env.FIREBASE_EMULATOR_HUB));
}
async function assertAuthorizedPoolDistributor(auth) {
    if (!auth?.uid) {
        throw new https_1.HttpsError('unauthenticated', 'Yapay zekâ dağıtımı için aktif oturum gereklidir.');
    }
    const claims = (auth.token ?? {});
    if (await (0, staff_permissions_js_1.isSuperAdminActor)(firebase_admin_js_1.db, auth.uid, claims)) {
        return { uid: auth.uid, roleId: 'super_admin' };
    }
    if (claims.roleId === 'parent') {
        throw new https_1.HttpsError('permission-denied', 'Veli hesapları görev havuzu dağıtımı çalıştıramaz.');
    }
    const userSnap = await firebase_admin_js_1.db.collection(weekly_program_server_helpers_js_1.USERS_COLLECTION).doc(auth.uid).get();
    const userData = userSnap.data();
    const primaryRole = typeof userData?.primaryRoleId === 'string'
        ? userData.primaryRoleId
        : typeof userData?.roleId === 'string'
            ? userData.roleId
            : null;
    if (primaryRole === 'parent') {
        throw new https_1.HttpsError('permission-denied', 'Veli hesapları görev havuzu dağıtımı çalıştıramaz.');
    }
    return { uid: auth.uid, roleId: primaryRole };
}
function buildDeterministicPoolAssignments(items, selectedDays, existingDayLoad) {
    const dayLoads = new Map();
    for (const dow of selectedDays) {
        dayLoads.set(dow, Math.max(0, Math.trunc(Number(existingDayLoad[String(dow)]) || 0)));
    }
    const pickLightestDays = (count) => {
        const sorted = [...selectedDays].sort((a, b) => (dayLoads.get(a) ?? 0) - (dayLoads.get(b) ?? 0) || a - b);
        return sorted.slice(0, Math.max(1, Math.min(count, sorted.length)));
    };
    const assignments = [];
    for (const it of items) {
        const parts = it.splitMode === 'manual'
            ? Math.min(selectedDays.length, Math.max(1, it.splitDays))
            : it.targetQuestions >= 100 && selectedDays.length >= 2
                ? Math.min(selectedDays.length, 2)
                : 1;
        const chosenDays = it.isVideo
            ? selectedDays.slice(0, parts)
            : pickLightestDays(parts).sort((a, b) => a - b);
        const perPartMin = Math.max(5, Math.round(it.plannedMinutes / parts));
        const baseQ = Math.floor(it.targetQuestions / parts);
        let remQ = it.targetQuestions % parts;
        chosenDays.forEach((dow, idx) => {
            const q = baseQ + (remQ > 0 ? 1 : 0);
            if (remQ > 0)
                remQ -= 1;
            dayLoads.set(dow, (dayLoads.get(dow) ?? 0) + perPartMin);
            assignments.push({
                itemId: it.id,
                dayOfWeek: dow,
                partIndex: idx + 1,
                totalParts: parts,
                plannedMinutes: perPartMin,
                targetQuestions: q,
                note: parts > 1 ? `Bölüm ${idx + 1}/${parts}` : null,
            });
        });
    }
    return {
        strategySummary: 'Görev havuzu yerel öykünücü modunda günlerin mevcut dakika yüküne göre dengeli biçimde dağıtıldı.',
        assignments,
        modelUsed: 'emulator-deterministic-balancer',
    };
}
/**
 * Haftalık Program Stüdyosu kalıcı görev havuzunu Gemini AI ile
 * günlerin mevcut yüküne, bölme kurallarına ve koç talimatına göre dağıtır.
 */
exports.aiDistributeTaskPool = (0, https_1.onCall)(CALLABLE_OPTIONS, async (request) => {
    const actor = await assertAuthorizedPoolDistributor(request.auth);
    const body = request.data;
    if (!(0, weekly_program_server_helpers_js_1.isPlainRecord)(body)) {
        throw new https_1.HttpsError('invalid-argument', 'Geçersiz istek gövdesi.');
    }
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (rawItems.length === 0 || rawItems.length > 60) {
        throw new https_1.HttpsError('invalid-argument', 'Dağıtım için 1 ile 60 arasında görev gönderilmelidir.');
    }
    const rawSelectedDays = Array.isArray(body.selectedDays)
        ? body.selectedDays
        : [1, 2, 3, 4, 5];
    const selectedDays = Array.from(new Set(rawSelectedDays
        .map((d) => Number(d))
        .filter((d) => Number.isInteger(d) && d >= 1 && d <= 7))).sort((a, b) => a - b);
    if (selectedDays.length === 0) {
        throw new https_1.HttpsError('invalid-argument', 'En az bir hedef gün seçilmelidir.');
    }
    const items = rawItems
        .filter((entry) => (0, weekly_program_server_helpers_js_1.isPlainRecord)(entry))
        .slice(0, 60)
        .map((entry, idx) => ({
        id: (0, weekly_program_server_helpers_js_1.cleanTextField)(entry.id, 80) ?? `item_${idx + 1}`,
        title: (0, weekly_program_server_helpers_js_1.cleanTextField)(entry.title, 140) ?? `Görev ${idx + 1}`,
        taskTypeId: (0, weekly_program_server_helpers_js_1.cleanTextField)(entry.taskTypeId, 48) ?? 'study',
        subjectTitle: (0, weekly_program_server_helpers_js_1.cleanTextField)(entry.subjectTitle, 80) ?? 'Genel',
        plannedMinutes: (0, weekly_program_server_helpers_js_1.clampInt)(entry.plannedMinutes, 10, 360, 45),
        targetQuestions: (0, weekly_program_server_helpers_js_1.clampInt)(entry.targetQuestions, 0, 1000, 0),
        splitMode: entry.splitMode === 'manual' ? 'manual' : 'auto',
        splitDays: (0, weekly_program_server_helpers_js_1.clampInt)(entry.splitDays, 1, selectedDays.length, 1),
        isVideo: entry.isVideo === true,
        isExam: entry.isExam === true,
    }));
    if (items.length === 0) {
        throw new https_1.HttpsError('invalid-argument', 'Geçerli dağıtım görevi bulunamadı.');
    }
    const existingDayLoad = (0, weekly_program_server_helpers_js_1.isPlainRecord)(body.existingDayLoadMinutes)
        ? body.existingDayLoadMinutes
        : {};
    const idealTasksPerDay = (0, weekly_program_server_helpers_js_1.clampInt)(body.idealTasksPerDay, 1, 12, 4);
    const preserveVideoOrder = body.preserveVideoOrder !== false;
    const prioritizeMockExams = body.prioritizeMockExams !== false;
    const prioritizeWeakSubjects = body.prioritizeWeakSubjects !== false;
    const rawMultipliers = (0, weekly_program_server_helpers_js_1.isPlainRecord)(body.subjectMultipliers) ? body.subjectMultipliers : {};
    const subjectMultipliers = {};
    for (const [k, v] of Object.entries(rawMultipliers).slice(0, 40)) {
        const cleanKey = (0, weekly_program_server_helpers_js_1.cleanTextField)(k, 80);
        const num = typeof v === 'number' ? v : Number(v);
        if (cleanKey && Number.isFinite(num) && num >= 1 && num <= 3) {
            subjectMultipliers[cleanKey] = Math.round(num * 100) / 100;
        }
    }
    const rawCoachInstruction = (0, weekly_program_server_helpers_js_1.cleanTextField)(body.coachInstruction, 600) ?? '';
    if (rawCoachInstruction) {
        const injectionCheck = (0, pii_rag_sanitizer_js_1.detectPromptInjectionRisk)(rawCoachInstruction, 'strict');
        if (injectionCheck.severity === 'high') {
            throw new https_1.HttpsError('invalid-argument', 'PROMPT_INJECTION_BLOCKED: Güvenlik politikası nedeniyle sistem talimatlarını değiştiren komutlar engellendi.');
        }
    }
    const coachInstruction = rawCoachInstruction
        ? (0, pii_rag_sanitizer_js_1.sanitizeForRagAndPrompt)(rawCoachInstruction)
        : '';
    const studentLabel = (0, pii_rag_sanitizer_js_1.sanitizeForRagAndPrompt)((0, weekly_program_server_helpers_js_1.cleanTextField)(body.studentLabel, 100) ?? 'Öğrenci');
    const dayNamesMap = (0, weekly_program_server_helpers_js_1.isPlainRecord)(body.dayLabels) ? body.dayLabels : {};
    const resolveItemMultiplier = (subjectTitle) => {
        if (typeof subjectMultipliers[subjectTitle] === 'number')
            return subjectMultipliers[subjectTitle];
        const lower = subjectTitle.toLocaleLowerCase('tr-TR');
        for (const [k, val] of Object.entries(subjectMultipliers)) {
            const kLower = k.toLocaleLowerCase('tr-TR');
            if (kLower === lower || kLower.includes(lower) || lower.includes(kLower))
                return val;
        }
        return 1.0;
    };
    const orderedItems = prioritizeWeakSubjects
        ? [...items].sort((a, b) => {
            if (preserveVideoOrder && a.isVideo && b.isVideo)
                return 0;
            return resolveItemMultiplier(b.subjectTitle) - resolveItemMultiplier(a.subjectTitle);
        })
        : items;
    const apiKey = (0, server_secrets_js_1.getServerSecret)('GEMINI_API_KEY') ?? '';
    if (!apiKey) {
        if (isFunctionsEmulatorMode()) {
            return buildDeterministicPoolAssignments(orderedItems, selectedDays, existingDayLoad);
        }
        throw new https_1.HttpsError('failed-precondition', 'GEMINI_API_KEY_MISSING: Yapay zekâ servisi şu anda yapılandırılmamış.');
    }
    const dayLoadText = selectedDays
        .map((dow) => {
        const label = typeof dayNamesMap[String(dow)] === 'string'
            ? String(dayNamesMap[String(dow)]).slice(0, 40)
            : `Gün ${dow}`;
        const loadMin = Math.max(0, Math.trunc(Number(existingDayLoad[String(dow)]) || 0));
        return `Slot ${dow} (${label}): mevcut yük ${loadMin} dk`;
    })
        .join('\n');
    const multiplierSummaryText = Object.keys(subjectMultipliers).length > 0
        ? Object.entries(subjectMultipliers)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 15)
            .map(([k, v]) => `${(0, pii_rag_sanitizer_js_1.sanitizeForRagAndPrompt)(k)}: x${v.toFixed(2)}`)
            .join(', ')
        : null;
    const itemLines = orderedItems
        .map((it, idx) => {
        const mult = resolveItemMultiplier(it.subjectTitle);
        const multTag = mult > 1.05 ? ` | çarpan=x${mult.toFixed(2)}(zayıf/öncelikli)` : '';
        return `${idx + 1}. id="${it.id}" | başlık="${(0, pii_rag_sanitizer_js_1.sanitizeForRagAndPrompt)(it.title)}" | tür=${it.taskTypeId} | ders=${(0, pii_rag_sanitizer_js_1.sanitizeForRagAndPrompt)(it.subjectTitle)} | süre=${it.plannedMinutes}dk | soru=${it.targetQuestions} | bölme=${it.splitMode === 'manual' ? `${it.splitDays} güne böl` : 'otomatik'}${multTag}${it.isVideo ? ' | video' : ''}${it.isExam ? ' | deneme' : ''}`;
    })
        .join('\n');
    const prompt = [
        `Öğrenci: ${studentLabel}`,
        `Seçili Gün Slotları ve Mevcut Yükler:\n${dayLoadText}`,
        `Günlük ideal görev yoğunluğu: ~${idealTasksPerDay} görev`,
        `Video sırasını koru: ${preserveVideoOrder ? 'EVET (videoları kronolojik gün sırasıyla dağıt)' : 'HAYIR'}`,
        `Deneme dengesi: ${prioritizeMockExams ? 'EVET (denemeleri tek güne yığma, yüksek enerjili dengeli günlere yay)' : 'HAYIR'}`,
        `Ders çarpan önceliği (zayıf dersleri dengeli ve verimli günlere yay): ${prioritizeWeakSubjects ? 'EVET' : 'HAYIR'}`,
        multiplierSummaryText ? `Son Genel Deneme Ders Çarpanları: ${multiplierSummaryText}` : null,
        coachInstruction ? `Koçun Özel Talimatı (MUTLAKA UY): ${coachInstruction}` : null,
        `\nDağıtılacak Havuz Görevleri:\n${itemLines}`,
    ]
        .filter((line) => line !== null)
        .join('\n');
    const promptCfg = await (0, prompt_registry_service_js_1.resolveServerAiPromptConfig)(firebase_admin_js_1.db, 'weekly_program_pool_distributor');
    const jsonContractSuffix = '\nYanıtını SADECE geçerli bir JSON nesnesi olarak döndür: ' +
        '{"strategySummary":"...","assignments":[{"itemId":"...","dayOfWeek":1,"partIndex":1,"totalParts":1,"plannedMinutes":45,"targetQuestions":30,"note":null}]}.';
    try {
        const aiRes = await (0, gemini_client_js_1.callGeminiStructured)({
            taskKind: 'rag_summary',
            modelOverride: promptCfg.primaryModel,
            fallbackModelOverride: promptCfg.fallbackModel,
            systemInstruction: `${promptCfg.systemPrompt}${jsonContractSuffix}`,
            userPrompt: prompt,
            responseMimeType: 'application/json',
            temperature: promptCfg.temperature,
            maxOutputTokens: promptCfg.maxOutputTokens,
            actorUserId: actor.uid,
            routeContext: 'functions/program/aiDistributeTaskPool',
        });
        const cleanedRaw = aiRes.text
            .replace(/^```json\s*/i, '')
            .replace(/^```\s*/i, '')
            .replace(/\s*```$/i, '')
            .trim();
        const parsed = JSON.parse(cleanedRaw || '{}');
        const validIds = new Set(items.map((it) => it.id));
        const validDays = new Set(selectedDays);
        const sanitizedAssignments = Array.isArray(parsed.assignments)
            ? parsed.assignments
                .filter((a) => (0, weekly_program_server_helpers_js_1.isPlainRecord)(a))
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
        const strategySummary = typeof parsed.strategySummary === 'string' && parsed.strategySummary.trim()
            ? parsed.strategySummary.trim().slice(0, 600)
            : 'Görevler mevcut gün yükleri ve koç tercihlerine göre dengeli biçimde dağıtıldı.';
        await (0, ai_quota_service_js_1.recordAiUsageLog)(firebase_admin_js_1.db, {
            userId: actor.uid,
            orgId: null,
            featureKey: 'weekly_program_pool_distributor',
            modelUsed: aiRes.modelUsed,
            promptTokens: aiRes.tokenUsage.promptTokens,
            completionTokens: aiRes.tokenUsage.completionTokens,
            totalTokens: aiRes.tokenUsage.totalTokens,
            latencyMs: aiRes.latencyMs,
            status: 'success',
            providerMode: aiRes.providerMode,
            summaryText: `Haftalık görev havuzu AI dağıtımı (${items.length} görev)`,
        }).catch(() => undefined);
        try {
            const auditRef = firebase_admin_js_1.db.collection(weekly_program_server_helpers_js_1.AUDIT_LOGS_COLLECTION).doc();
            await auditRef.set((0, weekly_program_server_helpers_js_1.stripUndefinedDeepServer)({
                id: auditRef.id,
                action: 'program_task_pool_ai_distributed',
                actorUid: actor.uid,
                actorRoleId: actor.roleId,
                targetCollection: 'daily_programs',
                targetId: actor.uid,
                details: {
                    itemCount: items.length,
                    assignmentCount: sanitizedAssignments.length,
                    selectedDays,
                    modelUsed: aiRes.modelUsed,
                    usedFallback: aiRes.usedFallback === true,
                },
                createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
                expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(180),
            }));
        }
        catch {
            // Denetim yazımı dağıtım sonucunu bloke etmez
        }
        return {
            strategySummary,
            assignments: sanitizedAssignments,
            modelUsed: aiRes.modelUsed,
        };
    }
    catch (err) {
        await (0, ai_quota_service_js_1.recordAiUsageLog)(firebase_admin_js_1.db, {
            userId: actor.uid,
            orgId: null,
            featureKey: 'weekly_program_pool_distributor',
            modelUsed: promptCfg.primaryModel,
            promptTokens: 0,
            completionTokens: 0,
            totalTokens: 0,
            latencyMs: 0,
            status: 'error',
            providerMode: 'live',
            errorCode: err instanceof https_1.HttpsError ? err.code : 'internal',
            summaryText: 'Haftalık görev havuzu AI dağıtım hatası',
        }).catch(() => undefined);
        if (err instanceof https_1.HttpsError) {
            throw err;
        }
        const message = err instanceof Error ? err.message : 'Yapay zekâ görev dağıtımı üretilemedi.';
        throw new https_1.HttpsError('internal', message.slice(0, 300));
    }
});
//# sourceMappingURL=program-ai-pool.functions.js.map