"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.copyWeekProgram = exports.publishWeeklyProgram = exports.saveWeeklyProgramDraft = void 0;
exports.preserveLiveStudentExecutionOnPublish = preserveLiveStudentExecutionOnPublish;
const https_1 = require("firebase-functions/v2/https");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const link_guards_js_1 = require("../utils/link-guards.js");
const weekly_program_server_helpers_js_1 = require("./weekly-program-server-helpers.js");
const daily_program_window_store_js_1 = require("./daily-program-window-store.js");
const CALLABLE_OPTIONS = { region: 'europe-west1', maxInstances: 20 };
const NOTIFICATIONS_COLLECTION = 'notifications';
const MAX_SR_FUTURE_DAYS = 95;
const ACTIVE_EXECUTION_STATUSES = new Set(['completed', 'partial', 'in_progress', 'awaiting_result']);
async function assertCoachOrSuperAdminProgramAccess(auth, targetStudentUid) {
    const access = await (0, weekly_program_server_helpers_js_1.resolveActorProgramAccess)(firebase_admin_js_1.db, auth, targetStudentUid);
    if ((access.roleKind !== 'coach' && access.roleKind !== 'super_admin') || !access.canManagePlan || !access.canLockBlocks)
        throw new https_1.HttpsError('permission-denied', 'COACH_PROGRAM_AUTHORITY_REQUIRED');
    return access;
}
async function resolveProgramWriteTarget(studentUid, weekStartIso, access) {
    const raw = await (0, weekly_program_server_helpers_js_1.collectAuthorizedViewerUidsAndOrgIds)(firebase_admin_js_1.db, studentUid);
    const coachSet = new Set(raw.authorizedCoachUids);
    if (access.roleKind === 'coach')
        coachSet.add(access.actorUid);
    const authLists = { ...raw, authorizedCoachUids: Array.from(coachSet).sort() };
    return { programId: (0, daily_program_window_store_js_1.buildDailyProgramDocId)(studentUid, weekStartIso), authLists, providerIds: [...authLists.authorizedCoachUids, access.actorUid] };
}
function writeCoachProgramAuditLog(tx, action, access, targetId, details) {
    const ref = firebase_admin_js_1.db.collection(weekly_program_server_helpers_js_1.AUDIT_LOGS_COLLECTION).doc();
    tx.set(ref, (0, weekly_program_server_helpers_js_1.stripUndefinedDeepServer)({
        id: ref.id, action, actorUid: access.actorUid, actorRoleId: access.actorRoleId,
        targetCollection: daily_program_window_store_js_1.DAILY_PROGRAMS_COLLECTION, targetId, details,
        createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(), expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(180),
    }));
}
/** Yeniden yayınlamada öğrencinin canlı yürütme verilerini %100 koruyarak plan alanlarını günceller. */
function preserveLiveStudentExecutionOnPublish(liveBlocks, incomingBlocks) {
    const liveById = new Map(liveBlocks.map((b) => [b.id, b]));
    let preservedCount = 0;
    const merged = incomingBlocks.map((next) => {
        const live = liveById.get(next.id);
        if (!live || !(ACTIVE_EXECUTION_STATUSES.has(live.status) || live.actualMinutes > 0 || live.completedQuestions > 0 || live.linkedExamResultId !== null)) {
            return next;
        }
        preservedCount += 1;
        return {
            ...next, status: live.status, actualMinutes: live.actualMinutes, completedQuestions: live.completedQuestions,
            correctCount: live.correctCount, wrongCount: live.wrongCount, blankCount: live.blankCount,
            studentReflection: live.studentReflection, awaitingResultSinceIso: live.awaitingResultSinceIso, linkedExamResultId: live.linkedExamResultId,
        };
    });
    return { blocks: (0, weekly_program_server_helpers_js_1.sortServerProgramBlocks)(merged), preservedStudentExecutionCount: preservedCount };
}
/** 1) Koç taslağını `daily_programs.draftTasks` altına izole ederek kaydeder (öğrenciye sızdırmaz). */
exports.saveWeeklyProgramDraft = (0, https_1.onCall)(CALLABLE_OPTIONS, async (request) => {
    const data = request.data;
    if (!(0, weekly_program_server_helpers_js_1.isPlainRecord)(data))
        throw new https_1.HttpsError('invalid-argument', 'INVALID_PAYLOAD');
    const studentUid = (0, weekly_program_server_helpers_js_1.cleanTextField)(data.studentUid, 128);
    if (!studentUid)
        throw new https_1.HttpsError('invalid-argument', 'INVALID_STUDENT_UID');
    if (!Array.isArray(data.blocks))
        throw new https_1.HttpsError('invalid-argument', 'INVALID_BLOCKS');
    if (data.blocks.length > weekly_program_server_helpers_js_1.MAX_BLOCKS_PER_WEEK)
        throw new https_1.HttpsError('invalid-argument', 'MAX_BLOCKS_PER_WEEK_EXCEEDED');
    const week = (0, weekly_program_server_helpers_js_1.resolveServerRollingWindow)(data.weekStartIso);
    const access = await assertCoachOrSuperAdminProgramAccess(request.auth, studentUid);
    const blocks = (0, weekly_program_server_helpers_js_1.sortServerProgramBlocks)(data.blocks.map((item, idx) => (0, weekly_program_server_helpers_js_1.sanitizeServerProgramBlock)(item, access.actorUid, idx)));
    const draftSummary = (0, weekly_program_server_helpers_js_1.computeServerWeeklySummary)(week.weekStartIso, blocks);
    const draftContentHash = (0, weekly_program_server_helpers_js_1.computeServerProgramContentHash)(week.weekStartIso, blocks);
    const expectedHash = (0, weekly_program_server_helpers_js_1.cleanTextField)(data.expectedDraftContentHash, 128);
    const hasGoalField = Object.prototype.hasOwnProperty.call(data, 'coachWeeklyGoalNote');
    const incomingGoalNote = (0, weekly_program_server_helpers_js_1.cleanTextField)(data.coachWeeklyGoalNote, 600);
    const target = await resolveProgramWriteTarget(studentUid, week.weekStartIso, access);
    return firebase_admin_js_1.db.runTransaction(async (tx) => {
        const state = await (0, daily_program_window_store_js_1.txReadWindow)(tx, studentUid, week.weekStartIso, access.actorUid);
        if (expectedHash && state.hasDraft && state.draftContentHash !== expectedHash) {
            throw new https_1.HttpsError('aborted', 'WEEKLY_DRAFT_CONCURRENT_MODIFICATION');
        }
        (0, daily_program_window_store_js_1.txWriteWindow)(tx, state, {
            target: 'draft', blocks, actorUid: access.actorUid, goalNote: hasGoalField ? incomingGoalNote : undefined,
            participantProviderIds: target.providerIds, participantOrgIds: target.authLists.orgIds,
        });
        const publishState = state.isPublished ? 'published' : 'draft';
        writeCoachProgramAuditLog(tx, 'weekly_program_draft_saved', access, target.programId, {
            studentUid, weekStartIso: week.weekStartIso, publishState, blockCount: blocks.length,
        });
        return {
            saved: true, programId: target.programId, weekStartIso: week.weekStartIso, isoWeekKey: week.isoWeekKey,
            publishState, hasPendingDraftRevision: true, draftContentHash, draftSummary, blockCount: blocks.length,
        };
    });
});
/** 2) Koç taslağını yayına alır, öğrenci yürütme verisini korur ve 1-3-7-14-30 veya 4./12. Hafta Aralıklı Tekrar dağıtır. */
exports.publishWeeklyProgram = (0, https_1.onCall)(CALLABLE_OPTIONS, async (request) => {
    const data = request.data;
    if (!(0, weekly_program_server_helpers_js_1.isPlainRecord)(data))
        throw new https_1.HttpsError('invalid-argument', 'INVALID_PAYLOAD');
    const studentUid = (0, weekly_program_server_helpers_js_1.cleanTextField)(data.studentUid, 128);
    if (!studentUid)
        throw new https_1.HttpsError('invalid-argument', 'INVALID_STUDENT_UID');
    const week = (0, weekly_program_server_helpers_js_1.resolveServerRollingWindow)(data.weekStartIso);
    const access = await assertCoachOrSuperAdminProgramAccess(request.auth, studentUid);
    const hasExplicitBlocks = Array.isArray(data.blocks);
    if (hasExplicitBlocks && data.blocks.length > weekly_program_server_helpers_js_1.MAX_BLOCKS_PER_WEEK)
        throw new https_1.HttpsError('invalid-argument', 'MAX_BLOCKS_PER_WEEK_EXCEEDED');
    const explicitBlocks = hasExplicitBlocks ? data.blocks.map((item, idx) => (0, weekly_program_server_helpers_js_1.sanitizeServerProgramBlock)(item, access.actorUid, idx)) : null;
    const [applySr, notifyStudent] = [data.applySpacedRepetition !== false, data.notifyStudent !== false];
    const defaultRepetitionModel = data.repetitionModel === 'milestone_4w_12w' ? 'milestone_4w_12w' : 'daily_1_3_7_14_30';
    const defaultStartingRepeatLevel = data.startingRepeatLevel === 'level2' || data.startingRepeatLevel === 'level3'
        ? data.startingRepeatLevel
        : 'level1';
    const defaultAllowVirtualBooks = data.allowVirtualBooks !== false;
    const hasGoalField = Object.prototype.hasOwnProperty.call(data, 'coachWeeklyGoalNote');
    const incomingGoalNote = (0, weekly_program_server_helpers_js_1.cleanTextField)(data.coachWeeklyGoalNote, 600);
    const target = await resolveProgramWriteTarget(studentUid, week.weekStartIso, access);
    const needsStudentBooks = applySr &&
        (defaultRepetitionModel === 'milestone_4w_12w' ||
            Boolean(explicitBlocks?.some((b) => b.spacedRepetitionEnabled && b.repetitionModel === 'milestone_4w_12w')));
    const studentBooks = needsStudentBooks
        ? await (0, weekly_program_server_helpers_js_1.loadStudentBooksBySubjectServer)(firebase_admin_js_1.db, studentUid)
        : [];
    let futureDayBuckets = new Map();
    const mainResult = await firebase_admin_js_1.db.runTransaction(async (tx) => {
        const state = await (0, daily_program_window_store_js_1.txReadWindow)(tx, studentUid, week.weekStartIso, access.actorUid);
        const sourceBlocks = explicitBlocks ?? (state.hasDraft ? state.draftBlocks : null);
        if (sourceBlocks === null)
            throw new https_1.HttpsError('failed-precondition', 'NO_DRAFT_TO_PUBLISH');
        const { blocks: guardedBlocks, preservedStudentExecutionCount } = state.isPublished
            ? preserveLiveStudentExecutionOnPublish(state.mainBlocks, sourceBlocks)
            : { blocks: (0, weekly_program_server_helpers_js_1.sortServerProgramBlocks)(sourceBlocks), preservedStudentExecutionCount: 0 };
        let publishedBlocks = guardedBlocks;
        let sameWeekSrCreated = 0;
        if (applySr) {
            const buckets = (0, weekly_program_server_helpers_js_1.buildServerSpacedRepetitionBuckets)({
                weekStartIso: week.weekStartIso,
                blocks: guardedBlocks,
                actorUid: access.actorUid,
                defaultRepetitionModel,
                defaultStartingRepeatLevel,
                defaultAllowVirtualBooks,
                studentBooks,
            });
            futureDayBuckets = buckets.futureDayBuckets;
            const mergedSame = (0, weekly_program_server_helpers_js_1.mergeIdempotentServerSrBlocks)(guardedBlocks, buckets.sameWeekBlocks);
            publishedBlocks = mergedSame.merged;
            sameWeekSrCreated = mergedSame.createdCount;
        }
        const summary = (0, weekly_program_server_helpers_js_1.computeServerWeeklySummary)(week.weekStartIso, publishedBlocks);
        const contentHash = (0, weekly_program_server_helpers_js_1.computeServerProgramContentHash)(week.weekStartIso, publishedBlocks);
        const goalNote = hasGoalField ? incomingGoalNote : (state.draftGoalNote ?? state.goalNote);
        (0, daily_program_window_store_js_1.txWriteWindow)(tx, state, {
            target: 'publish', blocks: publishedBlocks, actorUid: access.actorUid, goalNote,
            participantProviderIds: target.providerIds, participantOrgIds: target.authLists.orgIds,
        });
        writeCoachProgramAuditLog(tx, 'weekly_program_published', access, target.programId, {
            studentUid, weekStartIso: week.weekStartIso, blockCount: publishedBlocks.length,
            preservedStudentExecutionCount, sameWeekSrCreated, repetitionModel: defaultRepetitionModel,
            startingRepeatLevel: defaultStartingRepeatLevel, allowVirtualBooks: defaultAllowVirtualBooks,
        });
        return { summary, contentHash, blockCount: publishedBlocks.length, preservedStudentExecutionCount, sameWeekSrCreated };
    });
    let spacedRepetitionCreatedCount = mainResult.sameWeekSrCreated;
    const affectedWeeksSet = new Set(mainResult.sameWeekSrCreated > 0 ? [week.weekStartIso] : []);
    for (const [dateIso, candidates] of Array.from(futureDayBuckets.entries()).sort(([a], [b]) => a.localeCompare(b)).slice(0, MAX_SR_FUTURE_DAYS)) {
        const createdInDay = await firebase_admin_js_1.db.runTransaction(async (tx) => {
            const day = await (0, daily_program_window_store_js_1.txReadDayTasks)(tx, studentUid, dateIso, access.actorUid);
            const { merged, createdCount } = (0, weekly_program_server_helpers_js_1.mergeIdempotentServerSrBlocks)(day.blocks, candidates);
            if (createdCount === 0)
                return 0;
            (0, daily_program_window_store_js_1.txWriteDayTasks)(tx, day, studentUid, dateIso, merged, target.providerIds, target.authLists.orgIds);
            return createdCount;
        });
        if (createdInDay > 0) {
            spacedRepetitionCreatedCount += createdInDay;
            affectedWeeksSet.add(dateIso);
        }
    }
    if (notifyStudent) {
        try {
            const notifId = (0, weekly_program_server_helpers_js_1.buildDeterministicServerId)('notif_wp', [studentUid, week.weekStartIso]);
            await firebase_admin_js_1.db.collection(NOTIFICATIONS_COLLECTION).doc(notifId).set((0, weekly_program_server_helpers_js_1.stripUndefinedDeepServer)({
                id: notifId, userId: studentUid, title: 'Programın Yayınlandı',
                body: `${week.weekStartIso} tarihinden başlayan çalışma planı koçun tarafından güncellendi.`,
                category: 'program', read: false, urgent: false, actionUrl: '/ogrenci/program',
                isDeleted: false, createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(), updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(), expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(60),
            }), { merge: true });
        }
        catch { /* bildirim hatası yayını geri almaz */ }
    }
    return {
        published: true, programId: target.programId, weekStartIso: week.weekStartIso, isoWeekKey: week.isoWeekKey,
        contentHash: mainResult.contentHash, summary: mainResult.summary, blockCount: mainResult.blockCount,
        preservedStudentExecutionCount: mainResult.preservedStudentExecutionCount,
        spacedRepetitionCreatedCount, spacedRepetitionAffectedWeeks: Array.from(affectedWeeksSet).sort(),
    };
});
/** 3) Bir haftanın programını aynı veya başka yetkili öğrencinin hedef haftasına kayıpsız kopyalar. */
exports.copyWeekProgram = (0, https_1.onCall)(CALLABLE_OPTIONS, async (request) => {
    const data = request.data;
    if (!(0, weekly_program_server_helpers_js_1.isPlainRecord)(data))
        throw new https_1.HttpsError('invalid-argument', 'INVALID_PAYLOAD');
    const sourceStudentUid = (0, weekly_program_server_helpers_js_1.cleanTextField)(data.sourceStudentUid, 128);
    if (!sourceStudentUid)
        throw new https_1.HttpsError('invalid-argument', 'INVALID_SOURCE_STUDENT_UID');
    const targetStudentUid = (0, weekly_program_server_helpers_js_1.cleanTextField)(data.targetStudentUid, 128) ?? sourceStudentUid;
    const mode = data.mode === 'replace_planned' || data.mode === 'merge_append' ? data.mode : null;
    if (!mode)
        throw new https_1.HttpsError('invalid-argument', 'INVALID_COPY_MODE');
    const sourceWeek = (0, weekly_program_server_helpers_js_1.resolveServerRollingWindow)(data.sourceWeekStartIso);
    const targetWeek = (0, weekly_program_server_helpers_js_1.resolveServerRollingWindow)(data.targetWeekStartIso);
    if (sourceStudentUid === targetStudentUid && sourceWeek.weekStartIso === targetWeek.weekStartIso) {
        throw new https_1.HttpsError('invalid-argument', 'CANNOT_COPY_SAME_WEEK');
    }
    const targetDestination = data.targetDestination === 'published' ? 'published' : 'draft';
    const [preferSourceDraft, includeSr, lockCopiedBlocks] = [data.preferSourceDraft !== false, data.includeSpacedRepetitionBlocks === true, data.lockCopiedBlocks !== false];
    const [sourceAccess, targetAccess] = await Promise.all([
        assertCoachOrSuperAdminProgramAccess(request.auth, sourceStudentUid),
        sourceStudentUid === targetStudentUid ? assertCoachOrSuperAdminProgramAccess(request.auth, sourceStudentUid) : assertCoachOrSuperAdminProgramAccess(request.auth, targetStudentUid),
    ]);
    const sourceProgramId = (0, daily_program_window_store_js_1.buildDailyProgramDocId)(sourceStudentUid, sourceWeek.weekStartIso);
    const srcState = await (0, daily_program_window_store_js_1.readWindow)(sourceStudentUid, sourceWeek.weekStartIso, sourceAccess.actorUid);
    const rawSourceBlocks = preferSourceDraft && srcState.hasDraft && srcState.draftBlocks.length > 0 ? srcState.draftBlocks : srcState.mainBlocks;
    const eligibleSource = rawSourceBlocks.filter((b) => (includeSr ? true : b.spacedRepetitionSourceBlockId === null));
    if (eligibleSource.length === 0)
        throw new https_1.HttpsError('failed-precondition', 'SOURCE_WEEK_EMPTY');
    const target = await resolveProgramWriteTarget(targetStudentUid, targetWeek.weekStartIso, targetAccess);
    return firebase_admin_js_1.db.runTransaction(async (tx) => {
        const tgtState = await (0, daily_program_window_store_js_1.txReadWindow)(tx, targetStudentUid, targetWeek.weekStartIso, targetAccess.actorUid);
        const existingDestBlocks = targetDestination === 'draft' && tgtState.hasDraft ? tgtState.draftBlocks : tgtState.mainBlocks;
        const protectedExisting = existingDestBlocks.filter((b) => ACTIVE_EXECUTION_STATUSES.has(b.status));
        const keptExisting = mode === 'replace_planned' ? protectedExisting : existingDestBlocks;
        const [preservedCompletedCount, replacedCount] = [protectedExisting.length, mode === 'replace_planned' ? existingDestBlocks.length - keptExisting.length : 0];
        const copiedBlocks = eligibleSource.map((src, idx) => (0, weekly_program_server_helpers_js_1.sanitizeServerProgramBlock)({
            ...src, id: (0, weekly_program_server_helpers_js_1.buildDeterministicServerId)('blk_cp', [targetWeek.weekStartIso, src.id, String(idx)]),
            subtopicIds: [...src.subtopicIds], status: 'planned', actualMinutes: 0, completedQuestions: 0,
            correctCount: null, wrongCount: null, blankCount: null, studentReflection: null,
            awaitingResultSinceIso: null, linkedExamResultId: null, carriedFromWeekStartIso: null, carriedFromBlockId: null,
            lockedByCoach: lockCopiedBlocks, createdByUid: targetAccess.actorUid,
        }, targetAccess.actorUid, idx));
        const mergedBlocks = (0, weekly_program_server_helpers_js_1.sortServerProgramBlocks)([...keptExisting, ...copiedBlocks]);
        if (mergedBlocks.length > weekly_program_server_helpers_js_1.MAX_BLOCKS_PER_WEEK)
            throw new https_1.HttpsError('invalid-argument', 'MAX_BLOCKS_PER_WEEK_EXCEEDED');
        const summary = (0, weekly_program_server_helpers_js_1.computeServerWeeklySummary)(targetWeek.weekStartIso, mergedBlocks);
        const contentHash = (0, weekly_program_server_helpers_js_1.computeServerProgramContentHash)(targetWeek.weekStartIso, mergedBlocks);
        (0, daily_program_window_store_js_1.txWriteWindow)(tx, tgtState, {
            target: targetDestination === 'draft' ? 'draft' : 'main', blocks: mergedBlocks, actorUid: targetAccess.actorUid,
            participantProviderIds: target.providerIds, participantOrgIds: target.authLists.orgIds,
        });
        writeCoachProgramAuditLog(tx, 'weekly_program_copied', targetAccess, target.programId, {
            sourceProgramId, targetProgramId: target.programId, targetDestination, copiedCount: copiedBlocks.length, replacedCount, preservedCompletedCount,
        });
        return {
            copied: true, sourceProgramId, targetProgramId: target.programId, targetWeekStartIso: targetWeek.weekStartIso,
            targetDestination, copiedCount: copiedBlocks.length, replacedCount, preservedCompletedCount, summary, contentHash,
        };
    });
});
//# sourceMappingURL=program-coach.functions.js.map