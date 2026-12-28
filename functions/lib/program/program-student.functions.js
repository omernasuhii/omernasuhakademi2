"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.logTaskStopwatchSession = exports.updateStudentTaskProgress = void 0;
const https_1 = require("firebase-functions/v2/https");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const link_guards_js_1 = require("../utils/link-guards.js");
const weekly_program_server_helpers_js_1 = require("./weekly-program-server-helpers.js");
const CALLABLE_OPTIONS = { region: 'europe-west1', maxInstances: 30 };
const STOPWATCH_SESSIONS_SUBCOLLECTION = 'stopwatch_sessions';
const MIN_STOPWATCH_SESSION_SECONDS = 10;
const MAX_STOPWATCH_SESSION_SECONDS = 6 * 60 * 60;
const MAX_STOPWATCH_BACKDATE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;
const SESSION_ID_REGEX = /^[a-zA-Z0-9_-]{8,96}$/;
const STUDENT_ALLOWED_TARGET_STATUSES = new Set([
    'planned', 'in_progress', 'completed', 'partial', 'missed', 'awaiting_result',
]);
async function assertCanExecutePublishedProgram(auth, studentUid) {
    const access = await (0, weekly_program_server_helpers_js_1.resolveActorProgramAccess)(firebase_admin_js_1.db, auth, studentUid);
    if (access.roleKind === 'parent')
        throw new https_1.HttpsError('permission-denied', 'PARENT_READ_ONLY');
    if (!access.canLogExecution)
        throw new https_1.HttpsError('permission-denied', 'STUDENT_EXECUTION_FORBIDDEN');
    return access;
}
function parseBlocksSafe(docData, fallbackUid) {
    if (!docData || !Array.isArray(docData.blocks))
        return [];
    const out = [];
    for (let i = 0; i < docData.blocks.length; i += 1) {
        try {
            out.push((0, weekly_program_server_helpers_js_1.sanitizeServerProgramBlock)(docData.blocks[i], fallbackUid, i));
        }
        catch { /* skip malformed legacy row */ }
    }
    return out;
}
function assertPublishedProgramAndFindBlock(progSnap, blockId, fallbackUid) {
    if (!progSnap.exists)
        throw new https_1.HttpsError('not-found', 'WEEKLY_PROGRAM_NOT_FOUND');
    const progData = progSnap.data();
    if (!progData || progData.isDeleted === true)
        throw new https_1.HttpsError('not-found', 'WEEKLY_PROGRAM_NOT_FOUND');
    if (progData.publishState === 'draft')
        throw new https_1.HttpsError('failed-precondition', 'PROGRAM_NOT_PUBLISHED');
    const blocks = parseBlocksSafe(progData, fallbackUid);
    const targetIndex = blocks.findIndex((b) => b.id === blockId);
    if (targetIndex < 0)
        throw new https_1.HttpsError('not-found', 'PROGRAM_BLOCK_NOT_FOUND');
    const existingBlock = blocks[targetIndex];
    if (existingBlock.blockType === 'break')
        throw new https_1.HttpsError('failed-precondition', 'BREAK_BLOCK_NOT_EXECUTABLE');
    return { progData, blocks, targetIndex, existingBlock };
}
function parseOptionalBoundedInt(raw, min, max, errorCode) {
    if (raw === undefined)
        return undefined;
    if (typeof raw !== 'number' || !Number.isFinite(raw) || !Number.isInteger(raw) || raw < min || raw > max) {
        throw new https_1.HttpsError('invalid-argument', errorCode);
    }
    return raw;
}
function parseOptionalNullableBoundedInt(raw, max, errorCode) {
    if (raw === undefined)
        return undefined;
    if (raw === null)
        return null;
    if (typeof raw !== 'number' || !Number.isFinite(raw) || !Number.isInteger(raw) || raw < 0 || raw > max) {
        throw new https_1.HttpsError('invalid-argument', errorCode);
    }
    return raw;
}
function extractAuthorizedCoachUids(progData) {
    if (!Array.isArray(progData.authorizedCoachUids))
        return [];
    return Array.from(new Set(progData.authorizedCoachUids.map((u) => (0, weekly_program_server_helpers_js_1.cleanTextField)(u, 128)).filter((u) => u !== null))).sort();
}
/** 1) Öğrenci görev yürütmesini günceller; deneme görevlerinde sonuç girilmeden `completed` olmasını `awaiting_result` ile kilitler. */
exports.updateStudentTaskProgress = (0, https_1.onCall)(CALLABLE_OPTIONS, async (request) => {
    const data = request.data;
    if (!(0, weekly_program_server_helpers_js_1.isPlainRecord)(data))
        throw new https_1.HttpsError('invalid-argument', 'INVALID_PAYLOAD');
    const studentUid = (0, weekly_program_server_helpers_js_1.cleanTextField)(data.studentUid, 128);
    const blockId = (0, weekly_program_server_helpers_js_1.cleanTextField)(data.blockId, 120);
    if (!studentUid)
        throw new https_1.HttpsError('invalid-argument', 'INVALID_STUDENT_UID');
    if (!blockId)
        throw new https_1.HttpsError('invalid-argument', 'INVALID_BLOCK_ID');
    const requestedStatus = typeof data.status === 'string' && STUDENT_ALLOWED_TARGET_STATUSES.has(data.status)
        ? data.status
        : null;
    if (!requestedStatus)
        throw new https_1.HttpsError('invalid-argument', 'INVALID_TASK_STATUS');
    const actualMinutesInput = parseOptionalBoundedInt(data.actualMinutes, 0, 1440, 'INVALID_ACTUAL_MINUTES');
    const completedQuestionsInput = parseOptionalBoundedInt(data.completedQuestions, 0, 1000, 'INVALID_COMPLETED_QUESTIONS');
    const correctCountInput = parseOptionalNullableBoundedInt(data.correctCount, 1000, 'INVALID_CORRECT_COUNT');
    const wrongCountInput = parseOptionalNullableBoundedInt(data.wrongCount, 1000, 'INVALID_WRONG_COUNT');
    const blankCountInput = parseOptionalNullableBoundedInt(data.blankCount, 1000, 'INVALID_BLANK_COUNT');
    const hasReflection = Object.prototype.hasOwnProperty.call(data, 'studentReflection');
    let reflectionInput = undefined;
    if (hasReflection) {
        if (data.studentReflection === null)
            reflectionInput = null;
        else if (typeof data.studentReflection === 'string')
            reflectionInput = (0, weekly_program_server_helpers_js_1.cleanTextField)(data.studentReflection, 600);
        else
            throw new https_1.HttpsError('invalid-argument', 'INVALID_STUDENT_REFLECTION');
    }
    const week = (0, weekly_program_server_helpers_js_1.resolveServerIstanbulWeek)(data.weekStartIso);
    const access = await assertCanExecutePublishedProgram(request.auth, studentUid);
    const programId = (0, weekly_program_server_helpers_js_1.buildServerWeeklyProgramDocId)(studentUid, week.weekStartIso);
    const programRef = firebase_admin_js_1.db.collection(weekly_program_server_helpers_js_1.WEEKLY_PROGRAMS_COLLECTION).doc(programId);
    return firebase_admin_js_1.db.runTransaction(async (tx) => {
        const progSnap = await tx.get(programRef);
        const { blocks, targetIndex, existingBlock } = assertPublishedProgramAndFindBlock(progSnap, blockId, access.actorUid);
        const examLocked = (0, weekly_program_server_helpers_js_1.isExamResultLockedBlock)(existingBlock);
        const hasLinkedExamResult = typeof existingBlock.linkedExamResultId === 'string' && existingBlock.linkedExamResultId.trim().length > 0;
        if (!examLocked && requestedStatus === 'awaiting_result') {
            throw new https_1.HttpsError('invalid-argument', 'AWAITING_RESULT_ONLY_FOR_EXAMS');
        }
        let resolvedStatus = requestedStatus;
        let lockedToAwaitingResult = false;
        let awaitingResultSinceIso = existingBlock.awaitingResultSinceIso ?? null;
        if (examLocked && !hasLinkedExamResult && (requestedStatus === 'completed' || requestedStatus === 'awaiting_result')) {
            resolvedStatus = 'awaiting_result';
            lockedToAwaitingResult = requestedStatus === 'completed';
            awaitingResultSinceIso = awaitingResultSinceIso ?? (0, weekly_program_server_helpers_js_1.getServerIstanbulTodayIso)();
        }
        else if (examLocked &&
            !hasLinkedExamResult &&
            (resolvedStatus === 'planned' || resolvedStatus === 'in_progress' || resolvedStatus === 'missed')) {
            awaitingResultSinceIso = null;
        }
        const updatedBlock = {
            ...existingBlock,
            status: resolvedStatus,
            awaitingResultSinceIso,
            actualMinutes: actualMinutesInput !== undefined ? actualMinutesInput : existingBlock.actualMinutes,
            completedQuestions: completedQuestionsInput !== undefined ? completedQuestionsInput : existingBlock.completedQuestions,
            correctCount: correctCountInput !== undefined ? correctCountInput : existingBlock.correctCount,
            wrongCount: wrongCountInput !== undefined ? wrongCountInput : existingBlock.wrongCount,
            blankCount: blankCountInput !== undefined ? blankCountInput : existingBlock.blankCount,
            studentReflection: hasReflection ? (reflectionInput ?? null) : existingBlock.studentReflection,
        };
        const nextBlocks = (0, weekly_program_server_helpers_js_1.sortServerProgramBlocks)(blocks.map((b, i) => (i === targetIndex ? updatedBlock : b)));
        const summary = (0, weekly_program_server_helpers_js_1.computeServerWeeklySummary)(week.weekStartIso, nextBlocks);
        const contentHash = (0, weekly_program_server_helpers_js_1.computeServerProgramContentHash)(week.weekStartIso, nextBlocks);
        const dayMetrics = (0, weekly_program_server_helpers_js_1.computeServerSingleDayWeightedMetrics)({ dayOfWeek: updatedBlock.dayOfWeek, blocks: nextBlocks });
        tx.update(programRef, (0, weekly_program_server_helpers_js_1.stripUndefinedDeepServer)({
            blocks: nextBlocks, summary, contentHash,
            lastExecutionLoggedAt: firebase_admin_js_1.FieldValue.serverTimestamp(), lastExecutionByUid: access.actorUid, updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
        }));
        if (existingBlock.status !== 'awaiting_result' && resolvedStatus === 'awaiting_result') {
            const auditRef = firebase_admin_js_1.db.collection(weekly_program_server_helpers_js_1.AUDIT_LOGS_COLLECTION).doc();
            tx.set(auditRef, (0, weekly_program_server_helpers_js_1.stripUndefinedDeepServer)({
                id: auditRef.id, action: 'student_exam_task_awaiting_result', actorUid: access.actorUid, actorRoleId: access.actorRoleId,
                targetCollection: weekly_program_server_helpers_js_1.WEEKLY_PROGRAMS_COLLECTION, targetId: programId,
                details: { studentUid, programId, blockId, awaitingResultSinceIso },
                createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(), expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(180),
            }));
        }
        return {
            updated: true, programId, weekStartIso: week.weekStartIso, blockId, block: updatedBlock,
            requiresExamResultEntry: examLocked && !hasLinkedExamResult && resolvedStatus === 'awaiting_result',
            lockedToAwaitingResult, awaitingResultSinceIso,
            dayWeightedCompletionPercent: dayMetrics.weightedCompletionPercent, dayMeetsStreakThreshold: dayMetrics.meetsStreakThreshold,
            contentHash, summary,
        };
    });
});
/** 2) Görev canlı kronometre oturumunu O(1) idempotans ve duvar saati doğrulamasıyla atomik kaydeder. */
exports.logTaskStopwatchSession = (0, https_1.onCall)(CALLABLE_OPTIONS, async (request) => {
    const data = request.data;
    if (!(0, weekly_program_server_helpers_js_1.isPlainRecord)(data))
        throw new https_1.HttpsError('invalid-argument', 'INVALID_PAYLOAD');
    const studentUid = (0, weekly_program_server_helpers_js_1.cleanTextField)(data.studentUid, 128);
    const blockId = (0, weekly_program_server_helpers_js_1.cleanTextField)(data.blockId, 120);
    const sessionId = typeof data.sessionId === 'string' ? data.sessionId.trim() : '';
    if (!studentUid)
        throw new https_1.HttpsError('invalid-argument', 'INVALID_STUDENT_UID');
    if (!blockId)
        throw new https_1.HttpsError('invalid-argument', 'INVALID_BLOCK_ID');
    if (!SESSION_ID_REGEX.test(sessionId))
        throw new https_1.HttpsError('invalid-argument', 'INVALID_STOPWATCH_SESSION_ID');
    const elapsedSeconds = data.elapsedSeconds;
    if (typeof elapsedSeconds !== 'number' ||
        !Number.isFinite(elapsedSeconds) ||
        !Number.isInteger(elapsedSeconds) ||
        elapsedSeconds < MIN_STOPWATCH_SESSION_SECONDS ||
        elapsedSeconds > MAX_STOPWATCH_SESSION_SECONDS) {
        throw new https_1.HttpsError('invalid-argument', 'INVALID_STOPWATCH_DURATION');
    }
    const startedAtMs = data.startedAtMs;
    const endedAtMs = data.endedAtMs;
    const nowMs = Date.now();
    if (typeof startedAtMs !== 'number' ||
        !Number.isFinite(startedAtMs) ||
        startedAtMs <= 0 ||
        typeof endedAtMs !== 'number' ||
        !Number.isFinite(endedAtMs) ||
        endedAtMs <= 0 ||
        endedAtMs < startedAtMs ||
        endedAtMs > nowMs + MAX_CLOCK_SKEW_MS ||
        startedAtMs < nowMs - MAX_STOPWATCH_BACKDATE_MS) {
        throw new https_1.HttpsError('invalid-argument', 'INVALID_STOPWATCH_TIMESTAMPS');
    }
    const wallClockSeconds = Math.ceil((endedAtMs - startedAtMs) / 1000);
    if (elapsedSeconds > wallClockSeconds + 60) {
        throw new https_1.HttpsError('invalid-argument', 'STOPWATCH_WALL_CLOCK_MISMATCH');
    }
    const autoMarkInProgress = data.autoMarkInProgress !== false;
    const sanitizedNote = (0, weekly_program_server_helpers_js_1.cleanTextField)(data.studentNote, 400);
    const week = (0, weekly_program_server_helpers_js_1.resolveServerIstanbulWeek)(data.weekStartIso);
    const access = await assertCanExecutePublishedProgram(request.auth, studentUid);
    const programId = (0, weekly_program_server_helpers_js_1.buildServerWeeklyProgramDocId)(studentUid, week.weekStartIso);
    const programRef = firebase_admin_js_1.db.collection(weekly_program_server_helpers_js_1.WEEKLY_PROGRAMS_COLLECTION).doc(programId);
    const sessionRef = programRef.collection(STOPWATCH_SESSIONS_SUBCOLLECTION).doc(sessionId);
    return firebase_admin_js_1.db.runTransaction(async (tx) => {
        const [progSnap, existingSessionSnap] = await Promise.all([tx.get(programRef), tx.get(sessionRef)]);
        const { progData, blocks, targetIndex, existingBlock } = assertPublishedProgramAndFindBlock(progSnap, blockId, access.actorUid);
        if (existingSessionSnap.exists) {
            const existingSummary = (0, weekly_program_server_helpers_js_1.computeServerWeeklySummary)(week.weekStartIso, blocks);
            const existingContentHash = typeof progData.contentHash === 'string' ? progData.contentHash : (0, weekly_program_server_helpers_js_1.computeServerProgramContentHash)(week.weekStartIso, blocks);
            const existingDayMetrics = (0, weekly_program_server_helpers_js_1.computeServerSingleDayWeightedMetrics)({ dayOfWeek: existingBlock.dayOfWeek, blocks });
            return {
                logged: true, deduplicated: true, programId, blockId, sessionId, addedMinutes: 0,
                stopwatchSecondsTotal: existingBlock.stopwatchSecondsTotal, stopwatchSessionCount: existingBlock.stopwatchSessionCount,
                actualMinutes: existingBlock.actualMinutes, status: existingBlock.status,
                dayWeightedCompletionPercent: existingDayMetrics.weightedCompletionPercent, dayMeetsStreakThreshold: existingDayMetrics.meetsStreakThreshold,
                contentHash: existingContentHash, summary: existingSummary,
            };
        }
        const prevSeconds = existingBlock.stopwatchSecondsTotal ?? 0;
        const nextSeconds = prevSeconds + elapsedSeconds;
        const deltaMinutes = Math.max(0, Math.round(nextSeconds / 60) - Math.round(prevSeconds / 60));
        const nextActualMinutes = Math.min(1440, (existingBlock.actualMinutes ?? 0) + deltaMinutes);
        const nextSessionCount = (existingBlock.stopwatchSessionCount ?? 0) + 1;
        const nextStatus = autoMarkInProgress && existingBlock.status === 'planned' ? 'in_progress' : existingBlock.status;
        const updatedBlock = {
            ...existingBlock, stopwatchSecondsTotal: nextSeconds, stopwatchSessionCount: nextSessionCount,
            lastStopwatchAtMs: Math.trunc(endedAtMs), actualMinutes: nextActualMinutes, status: nextStatus,
        };
        const nextBlocks = (0, weekly_program_server_helpers_js_1.sortServerProgramBlocks)(blocks.map((b, i) => (i === targetIndex ? updatedBlock : b)));
        const summary = (0, weekly_program_server_helpers_js_1.computeServerWeeklySummary)(week.weekStartIso, nextBlocks);
        const contentHash = (0, weekly_program_server_helpers_js_1.computeServerProgramContentHash)(week.weekStartIso, nextBlocks);
        const dayMetrics = (0, weekly_program_server_helpers_js_1.computeServerSingleDayWeightedMetrics)({ dayOfWeek: updatedBlock.dayOfWeek, blocks: nextBlocks });
        tx.set(sessionRef, (0, weekly_program_server_helpers_js_1.stripUndefinedDeepServer)({
            sessionId, programId, studentUid, weekStartIso: week.weekStartIso, blockId, actorUid: access.actorUid,
            startedAtMs: Math.trunc(startedAtMs), endedAtMs: Math.trunc(endedAtMs), elapsedSeconds, deltaMinutes,
            studentNote: sanitizedNote ?? null, authorizedCoachUids: extractAuthorizedCoachUids(progData),
            createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(), expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(365),
        }));
        tx.update(programRef, (0, weekly_program_server_helpers_js_1.stripUndefinedDeepServer)({
            blocks: nextBlocks, summary, contentHash,
            lastExecutionLoggedAt: firebase_admin_js_1.FieldValue.serverTimestamp(), lastExecutionByUid: access.actorUid, updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
        }));
        return {
            logged: true, deduplicated: false, programId, blockId, sessionId, addedMinutes: deltaMinutes,
            stopwatchSecondsTotal: nextSeconds, stopwatchSessionCount: nextSessionCount, actualMinutes: nextActualMinutes, status: nextStatus,
            dayWeightedCompletionPercent: dayMetrics.weightedCompletionPercent, dayMeetsStreakThreshold: dayMetrics.meetsStreakThreshold,
            contentHash, summary,
        };
    });
});
//# sourceMappingURL=program-student.functions.js.map