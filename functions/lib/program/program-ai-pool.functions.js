"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.aiDistributeTaskPool = void 0;
// FILE: functions/src/program/program-ai-pool.functions.ts
const genai_1 = require("@google/genai");
const https_1 = require("firebase-functions/v2/https");
const pii_rag_sanitizer_js_1 = require("../ai/pii-rag-sanitizer.js");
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
const GEMINI_POOL_MODEL = 'gemini-helium';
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
    const apiKey = (0, server_secrets_js_1.getServerSecret)('GEMINI_API_KEY') ?? '';
    if (!apiKey) {
        if (isFunctionsEmulatorMode()) {
            return buildDeterministicPoolAssignments(items, selectedDays, existingDayLoad);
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
    const itemLines = items
        .map((it, idx) => `${idx + 1}. id="${it.id}" | başlık="${(0, pii_rag_sanitizer_js_1.sanitizeForRagAndPrompt)(it.title)}" | tür=${it.taskTypeId} | ders=${(0, pii_rag_sanitizer_js_1.sanitizeForRagAndPrompt)(it.subjectTitle)} | süre=${it.plannedMinutes}dk | soru=${it.targetQuestions} | bölme=${it.splitMode === 'manual' ? `${it.splitDays} güne böl` : 'otomatik'}${it.isVideo ? ' | video' : ''}${it.isExam ? ' | deneme' : ''}`)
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
        .filter((line) => line !== null)
        .join('\n');
    try {
        const ai = new genai_1.GoogleGenAI({
            apiKey,
            httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        });
        const interaction = await ai.interactions.create({
            model: GEMINI_POOL_MODEL,
            input: prompt,
            system_instruction: 'Sen Türkiye YKS/LGS eğitim koçluğu program planlama uzmanısın. Verilen görev havuzunu SADECE izin verilen gün slotlarına dengeli dağıt. ' +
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
                                required: [
                                    'itemId',
                                    'dayOfWeek',
                                    'partIndex',
                                    'totalParts',
                                    'plannedMinutes',
                                    'targetQuestions',
                                ],
                            },
                        },
                    },
                    required: ['strategySummary', 'assignments'],
                },
            },
        });
        const rawText = interaction.output_text?.trim() || '{}';
        const parsed = JSON.parse(rawText);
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
                    modelUsed: GEMINI_POOL_MODEL,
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
            modelUsed: GEMINI_POOL_MODEL,
        };
    }
    catch (err) {
        if (err instanceof https_1.HttpsError) {
            throw err;
        }
        const message = err instanceof Error ? err.message : 'Yapay zekâ görev dağıtımı üretilemedi.';
        throw new https_1.HttpsError('internal', message.slice(0, 300));
    }
});
//# sourceMappingURL=program-ai-pool.functions.js.map