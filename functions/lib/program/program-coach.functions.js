"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.copyWeekProgram = exports.publishWeeklyProgram = exports.saveWeeklyProgramDraft = void 0;
exports.preserveLiveStudentExecutionOnPublish = preserveLiveStudentExecutionOnPublish;
const https_1 = require("firebase-functions/v2/https");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const link_guards_js_1 = require("../utils/link-guards.js");
const weekly_program_server_helpers_js_1 = require("./weekly-program-server-helpers.js");
const CALLABLE_OPTIONS = { region: 'europe-west1', maxInstances: 20 };
const COACH_DRAFTS_SUBCOLLECTION = 'coach_drafts';
const CURRENT_DRAFT_DOC_ID = 'current';
const NOTIFICATIONS_COLLECTION = 'notifications';
const SPACED_REPETITION_OFFSETS_DAYS = [1, 3, 7, 14, 30];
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
    const programId = (0, weekly_program_server_helpers_js_1.buildServerWeeklyProgramDocId)(studentUid, weekStartIso);
    const programRef = firebase_admin_js_1.db.collection(weekly_program_server_helpers_js_1.WEEKLY_PROGRAMS_COLLECTION).doc(programId);
    return { programId, programRef, draftRef: programRef.collection(COACH_DRAFTS_SUBCOLLECTION).doc(CURRENT_DRAFT_DOC_ID), authLists: { ...raw, authorizedCoachUids: Array.from(coachSet).sort() } };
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
function writeCoachProgramAuditLog(tx, action, access, targetId, details) {
    const ref = firebase_admin_js_1.db.collection(weekly_program_server_helpers_js_1.AUDIT_LOGS_COLLECTION).doc();
    tx.set(ref, (0, weekly_program_server_helpers_js_1.stripUndefinedDeepServer)({
        id: ref.id, action, actorUid: access.actorUid, actorRoleId: access.actorRoleId,
        targetCollection: weekly_program_server_helpers_js_1.WEEKLY_PROGRAMS_COLLECTION, targetId, details,
        createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(), expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(180),
    }));
}
function writeCoachDraftDoc(tx, draftRef, exists, p) {
    tx.set(draftRef, (0, weekly_program_server_helpers_js_1.stripUndefinedDeepServer)({
        id: CURRENT_DRAFT_DOC_ID, programId: p.programId, studentUid: p.studentUid,
        weekStartIso: p.week.weekStartIso, weekEndIso: p.week.weekEndIso, isoWeekKey: p.week.isoWeekKey,
        blocks: p.blocks, summary: p.summary, contentHash: p.contentHash, coachWeeklyGoalNote: p.coachWeeklyGoalNote,
        authorizedCoachUids: p.authorizedCoachUids, isActiveDraft: p.isActiveDraft, isDeleted: false,
        updatedByUid: p.actorUid, updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
        ...(p.isActiveDraft ? {} : { lastPublishedAt: firebase_admin_js_1.FieldValue.serverTimestamp() }),
        ...(exists ? {} : { createdAt: firebase_admin_js_1.FieldValue.serverTimestamp() }),
    }), { merge: true });
}
function writeMainDraftIsolationMeta(tx, programRef, progExists, progData, p) {
    const isDraftOnlyMain = !progExists || progData?.publishState === 'draft';
    const common = {
        hasPendingDraftRevision: true, draftBlockCount: p.draftBlockCount,
        draftUpdatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(), draftUpdatedByUid: p.actorUid,
        authorizedViewerUids: p.authLists.authorizedViewerUids, authorizedCoachUids: p.authLists.authorizedCoachUids, orgIds: p.authLists.orgIds,
        updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
    };
    if (isDraftOnlyMain) {
        tx.set(programRef, (0, weekly_program_server_helpers_js_1.stripUndefinedDeepServer)({
            id: p.programId, studentUid: p.studentUid, weekStartIso: p.week.weekStartIso, weekEndIso: p.week.weekEndIso, isoWeekKey: p.week.isoWeekKey,
            publishState: 'draft', blocks: [], isDeleted: false, ...common, ...(progExists ? {} : { createdAt: firebase_admin_js_1.FieldValue.serverTimestamp() }),
        }), { merge: true });
        return 'draft';
    }
    tx.set(programRef, (0, weekly_program_server_helpers_js_1.stripUndefinedDeepServer)({ publishState: 'published', ...common }), { merge: true });
    return 'published';
}
function writePublishedProgramDoc(tx, programRef, progExists, p) {
    tx.set(programRef, (0, weekly_program_server_helpers_js_1.stripUndefinedDeepServer)({
        id: p.programId, studentUid: p.studentUid, weekStartIso: p.week.weekStartIso, weekEndIso: p.week.weekEndIso, isoWeekKey: p.week.isoWeekKey,
        publishState: 'published', hasPendingDraftRevision: false, draftBlockCount: p.blocks.length,
        blocks: p.blocks, summary: p.summary, contentHash: p.contentHash, coachWeeklyGoalNote: p.coachWeeklyGoalNote,
        authorizedViewerUids: p.authLists.authorizedViewerUids, authorizedCoachUids: p.authLists.authorizedCoachUids, orgIds: p.authLists.orgIds,
        isDeleted: false, publishedAt: firebase_admin_js_1.FieldValue.serverTimestamp(), publishedByUid: p.access.actorUid,
        publishVersion: firebase_admin_js_1.FieldValue.increment(1), lastUpdatedByUid: p.access.actorUid, lastUpdatedByRoleId: p.access.actorRoleId,
        updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(), ...(progExists ? {} : { createdAt: firebase_admin_js_1.FieldValue.serverTimestamp() }),
    }), { merge: true });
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
function buildSpacedRepetitionBucketsForPublish(weekStartIso, blocks, actorUid) {
    const sameWeekBlocks = [];
    const futureWeekBuckets = new Map();
    for (const src of blocks) {
        if (!src.spacedRepetitionEnabled || src.blockType === 'break')
            continue;
        const sourceDateIso = (0, weekly_program_server_helpers_js_1.addDaysIsoServer)(weekStartIso, src.dayOfWeek - 1);
        const reviewMinutes = Math.max(15, Math.min(45, Math.round(src.plannedMinutes * 0.4)));
        const baseTitle = src.topicTitle ?? src.title;
        for (const offset of SPACED_REPETITION_OFFSETS_DAYS) {
            const targetDateIso = (0, weekly_program_server_helpers_js_1.addDaysIsoServer)(sourceDateIso, offset);
            const targetWeek = (0, weekly_program_server_helpers_js_1.resolveServerIstanbulWeek)(targetDateIso);
            const reviewBlock = (0, weekly_program_server_helpers_js_1.sanitizeServerProgramBlock)({
                id: (0, weekly_program_server_helpers_js_1.buildDeterministicServerId)('blk_sr', [src.id, `d${offset}`]),
                dayOfWeek: (0, weekly_program_server_helpers_js_1.getServerDayOfWeekFromIsoDate)(targetDateIso), orderIndex: 100 + offset,
                blockType: 'revision', taskTypeId: 'revision', measurementMode: 'boolean', weight: 1.0,
                title: `${baseTitle} — ${offset}. Gün Tekrarı`,
                levelId: src.levelId, subjectId: src.subjectId, subjectTitle: src.subjectTitle,
                topicId: src.topicId, topicTitle: src.topicTitle, subtopicIds: [...src.subtopicIds],
                bookId: src.bookId, bookTitle: src.bookTitle, resourceId: src.resourceId, resourceTitle: src.resourceTitle,
                startTime: null, endTime: null, plannedMinutes: reviewMinutes, actualMinutes: 0, targetQuestions: 0, completedQuestions: 0,
                correctCount: null, wrongCount: null, blankCount: null, status: 'planned', origin: 'coach',
                lockedByCoach: src.lockedByCoach, coachNote: src.coachNote, studentReflection: null, createdByUid: actorUid,
                carriedFromWeekStartIso: null, carriedFromBlockId: null, spacedRepetitionEnabled: false,
                spacedRepetitionSourceBlockId: src.id, spacedRepetitionOffsetDays: offset, awaitingResultSinceIso: null, linkedExamResultId: null,
            }, actorUid, 100 + offset);
            if (targetWeek.weekStartIso === weekStartIso)
                sameWeekBlocks.push(reviewBlock);
            else
                futureWeekBuckets.set(targetWeek.weekStartIso, [...(futureWeekBuckets.get(targetWeek.weekStartIso) ?? []), reviewBlock]);
        }
    }
    return { sameWeekBlocks, futureWeekBuckets };
}
function mergeIdempotentSrBlocks(existing, candidates) {
    const result = [...existing];
    let createdCount = 0;
    for (const cand of candidates) {
        if (result.length >= weekly_program_server_helpers_js_1.MAX_BLOCKS_PER_WEEK)
            break;
        const dup = result.some((b) => b.id === cand.id || (b.spacedRepetitionSourceBlockId !== null && b.spacedRepetitionSourceBlockId === cand.spacedRepetitionSourceBlockId && b.spacedRepetitionOffsetDays === cand.spacedRepetitionOffsetDays));
        if (!dup) {
            result.push(cand);
            createdCount += 1;
        }
    }
    return { merged: (0, weekly_program_server_helpers_js_1.sortServerProgramBlocks)(result), createdCount };
}
/** 1) Koç taslağını `coach_drafts/current` altına izole ederek kaydeder (öğrenciye sızdırmaz). */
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
    const week = (0, weekly_program_server_helpers_js_1.resolveServerIstanbulWeek)(data.weekStartIso);
    const access = await assertCoachOrSuperAdminProgramAccess(request.auth, studentUid);
    const blocks = (0, weekly_program_server_helpers_js_1.sortServerProgramBlocks)(data.blocks.map((item, idx) => (0, weekly_program_server_helpers_js_1.sanitizeServerProgramBlock)(item, access.actorUid, idx)));
    const draftSummary = (0, weekly_program_server_helpers_js_1.computeServerWeeklySummary)(week.weekStartIso, blocks);
    const draftContentHash = (0, weekly_program_server_helpers_js_1.computeServerProgramContentHash)(week.weekStartIso, blocks);
    const expectedHash = (0, weekly_program_server_helpers_js_1.cleanTextField)(data.expectedDraftContentHash, 128);
    const hasGoalField = Object.prototype.hasOwnProperty.call(data, 'coachWeeklyGoalNote');
    const incomingGoalNote = (0, weekly_program_server_helpers_js_1.cleanTextField)(data.coachWeeklyGoalNote, 600);
    const target = await resolveProgramWriteTarget(studentUid, week.weekStartIso, access);
    return firebase_admin_js_1.db.runTransaction(async (tx) => {
        const [progSnap, draftSnap] = await Promise.all([tx.get(target.programRef), tx.get(target.draftRef)]);
        const [progData, draftData] = [progSnap.exists ? progSnap.data() : undefined, draftSnap.exists ? draftSnap.data() : undefined];
        if (expectedHash && draftData && typeof draftData.contentHash === 'string' && draftData.contentHash !== expectedHash) {
            throw new https_1.HttpsError('aborted', 'WEEKLY_DRAFT_CONCURRENT_MODIFICATION');
        }
        const coachWeeklyGoalNote = hasGoalField ? incomingGoalNote : ((0, weekly_program_server_helpers_js_1.cleanTextField)(draftData?.coachWeeklyGoalNote ?? progData?.coachWeeklyGoalNote, 600) ?? null);
        writeCoachDraftDoc(tx, target.draftRef, draftSnap.exists, {
            programId: target.programId, studentUid, week, blocks, summary: draftSummary, contentHash: draftContentHash,
            coachWeeklyGoalNote, authorizedCoachUids: target.authLists.authorizedCoachUids, actorUid: access.actorUid, isActiveDraft: true,
        });
        const publishState = writeMainDraftIsolationMeta(tx, target.programRef, progSnap.exists, progData, {
            programId: target.programId, studentUid, week, draftBlockCount: blocks.length, authLists: target.authLists, actorUid: access.actorUid,
        });
        writeCoachProgramAuditLog(tx, 'weekly_program_draft_saved', access, target.programId, {
            studentUid, weekStartIso: week.weekStartIso, publishState, blockCount: blocks.length,
        });
        return {
            saved: true, programId: target.programId, weekStartIso: week.weekStartIso, isoWeekKey: week.isoWeekKey,
            publishState, hasPendingDraftRevision: true, draftContentHash, draftSummary, blockCount: blocks.length,
        };
    });
});
/** 2) Koç taslağını yayına alır, öğrenci yürütme verisini korur ve 1-3-7-14-30 Aralıklı Tekrar dağıtır. */
exports.publishWeeklyProgram = (0, https_1.onCall)(CALLABLE_OPTIONS, async (request) => {
    const data = request.data;
    if (!(0, weekly_program_server_helpers_js_1.isPlainRecord)(data))
        throw new https_1.HttpsError('invalid-argument', 'INVALID_PAYLOAD');
    const studentUid = (0, weekly_program_server_helpers_js_1.cleanTextField)(data.studentUid, 128);
    if (!studentUid)
        throw new https_1.HttpsError('invalid-argument', 'INVALID_STUDENT_UID');
    const week = (0, weekly_program_server_helpers_js_1.resolveServerIstanbulWeek)(data.weekStartIso);
    const access = await assertCoachOrSuperAdminProgramAccess(request.auth, studentUid);
    const hasExplicitBlocks = Array.isArray(data.blocks);
    if (hasExplicitBlocks && data.blocks.length > weekly_program_server_helpers_js_1.MAX_BLOCKS_PER_WEEK)
        throw new https_1.HttpsError('invalid-argument', 'MAX_BLOCKS_PER_WEEK_EXCEEDED');
    const explicitBlocks = hasExplicitBlocks ? data.blocks.map((item, idx) => (0, weekly_program_server_helpers_js_1.sanitizeServerProgramBlock)(item, access.actorUid, idx)) : null;
    const [applySr, notifyStudent] = [data.applySpacedRepetition !== false, data.notifyStudent !== false];
    const hasGoalField = Object.prototype.hasOwnProperty.call(data, 'coachWeeklyGoalNote');
    const incomingGoalNote = (0, weekly_program_server_helpers_js_1.cleanTextField)(data.coachWeeklyGoalNote, 600);
    const target = await resolveProgramWriteTarget(studentUid, week.weekStartIso, access);
    let futureWeekBuckets = new Map();
    const mainResult = await firebase_admin_js_1.db.runTransaction(async (tx) => {
        const [progSnap, draftSnap] = await Promise.all([tx.get(target.programRef), tx.get(target.draftRef)]);
        const [progData, draftData] = [progSnap.exists ? progSnap.data() : undefined, draftSnap.exists ? draftSnap.data() : undefined];
        const sourceBlocks = explicitBlocks ?? (draftSnap.exists ? parseBlocksSafe(draftData, access.actorUid) : null);
        if (sourceBlocks === null)
            throw new https_1.HttpsError('failed-precondition', 'NO_DRAFT_TO_PUBLISH');
        const isAlreadyPublished = progSnap.exists && progData?.publishState !== 'draft';
        const { blocks: guardedBlocks, preservedStudentExecutionCount } = isAlreadyPublished
            ? preserveLiveStudentExecutionOnPublish(parseBlocksSafe(progData, access.actorUid), sourceBlocks)
            : { blocks: (0, weekly_program_server_helpers_js_1.sortServerProgramBlocks)(sourceBlocks), preservedStudentExecutionCount: 0 };
        let publishedBlocks = guardedBlocks;
        let sameWeekSrCreated = 0;
        if (applySr) {
            const buckets = buildSpacedRepetitionBucketsForPublish(week.weekStartIso, guardedBlocks, access.actorUid);
            futureWeekBuckets = buckets.futureWeekBuckets;
            const mergedSame = mergeIdempotentSrBlocks(guardedBlocks, buckets.sameWeekBlocks);
            publishedBlocks = mergedSame.merged;
            sameWeekSrCreated = mergedSame.createdCount;
        }
        const summary = (0, weekly_program_server_helpers_js_1.computeServerWeeklySummary)(week.weekStartIso, publishedBlocks);
        const contentHash = (0, weekly_program_server_helpers_js_1.computeServerProgramContentHash)(week.weekStartIso, publishedBlocks);
        const coachWeeklyGoalNote = hasGoalField ? incomingGoalNote : ((0, weekly_program_server_helpers_js_1.cleanTextField)(draftData?.coachWeeklyGoalNote ?? progData?.coachWeeklyGoalNote, 600) ?? null);
        writePublishedProgramDoc(tx, target.programRef, progSnap.exists, { programId: target.programId, studentUid, week, blocks: publishedBlocks, summary, contentHash, coachWeeklyGoalNote, authLists: target.authLists, access });
        writeCoachDraftDoc(tx, target.draftRef, draftSnap.exists, { programId: target.programId, studentUid, week, blocks: publishedBlocks, summary, contentHash, coachWeeklyGoalNote, authorizedCoachUids: target.authLists.authorizedCoachUids, actorUid: access.actorUid, isActiveDraft: false });
        writeCoachProgramAuditLog(tx, 'weekly_program_published', access, target.programId, {
            studentUid, weekStartIso: week.weekStartIso, blockCount: publishedBlocks.length, preservedStudentExecutionCount, sameWeekSrCreated,
        });
        return { summary, contentHash, blockCount: publishedBlocks.length, preservedStudentExecutionCount, sameWeekSrCreated };
    });
    let spacedRepetitionCreatedCount = mainResult.sameWeekSrCreated;
    const affectedWeeksSet = new Set(mainResult.sameWeekSrCreated > 0 ? [week.weekStartIso] : []);
    for (const [futureWeekStartIso, candidates] of Array.from(futureWeekBuckets.entries()).slice(0, 5)) {
        const fWeek = (0, weekly_program_server_helpers_js_1.resolveServerIstanbulWeek)(futureWeekStartIso);
        const fDocId = (0, weekly_program_server_helpers_js_1.buildServerWeeklyProgramDocId)(studentUid, fWeek.weekStartIso);
        const fRef = firebase_admin_js_1.db.collection(weekly_program_server_helpers_js_1.WEEKLY_PROGRAMS_COLLECTION).doc(fDocId);
        const createdInWeek = await firebase_admin_js_1.db.runTransaction(async (tx) => {
            const fSnap = await tx.get(fRef);
            const fData = fSnap.exists ? fSnap.data() : undefined;
            const { merged, createdCount } = mergeIdempotentSrBlocks(parseBlocksSafe(fData, access.actorUid), candidates);
            if (createdCount === 0)
                return 0;
            tx.set(fRef, (0, weekly_program_server_helpers_js_1.stripUndefinedDeepServer)({
                id: fDocId, studentUid, weekStartIso: fWeek.weekStartIso, weekEndIso: fWeek.weekEndIso, isoWeekKey: fWeek.isoWeekKey,
                publishState: fSnap.exists && fData?.publishState === 'draft' ? 'draft' : 'published',
                ...(fSnap.exists ? {} : { hasPendingDraftRevision: false, createdAt: firebase_admin_js_1.FieldValue.serverTimestamp() }),
                blocks: merged, summary: (0, weekly_program_server_helpers_js_1.computeServerWeeklySummary)(fWeek.weekStartIso, merged), contentHash: (0, weekly_program_server_helpers_js_1.computeServerProgramContentHash)(fWeek.weekStartIso, merged),
                authorizedViewerUids: target.authLists.authorizedViewerUids, authorizedCoachUids: target.authLists.authorizedCoachUids, orgIds: target.authLists.orgIds,
                isDeleted: false, lastUpdatedByUid: access.actorUid, lastUpdatedByRoleId: access.actorRoleId, updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
            }), { merge: true });
            return createdCount;
        });
        if (createdInWeek > 0) {
            spacedRepetitionCreatedCount += createdInWeek;
            affectedWeeksSet.add(fWeek.weekStartIso);
        }
    }
    if (notifyStudent) {
        try {
            const notifId = (0, weekly_program_server_helpers_js_1.buildDeterministicServerId)('notif_wp', [studentUid, week.weekStartIso]);
            await firebase_admin_js_1.db.collection(NOTIFICATIONS_COLLECTION).doc(notifId).set((0, weekly_program_server_helpers_js_1.stripUndefinedDeepServer)({
                id: notifId, userId: studentUid, title: 'Haftalık Programın Yayınlandı',
                body: `${week.weekStartIso} haftasının çalışma planı koçun tarafından güncellendi.`,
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
    const sourceWeek = (0, weekly_program_server_helpers_js_1.resolveServerIstanbulWeek)(data.sourceWeekStartIso);
    const targetWeek = (0, weekly_program_server_helpers_js_1.resolveServerIstanbulWeek)(data.targetWeekStartIso);
    if (sourceStudentUid === targetStudentUid && sourceWeek.weekStartIso === targetWeek.weekStartIso) {
        throw new https_1.HttpsError('invalid-argument', 'CANNOT_COPY_SAME_WEEK');
    }
    const targetDestination = data.targetDestination === 'published' ? 'published' : 'draft';
    const [preferSourceDraft, includeSr, lockCopiedBlocks] = [data.preferSourceDraft !== false, data.includeSpacedRepetitionBlocks === true, data.lockCopiedBlocks !== false];
    const [sourceAccess, targetAccess] = await Promise.all([
        assertCoachOrSuperAdminProgramAccess(request.auth, sourceStudentUid),
        sourceStudentUid === targetStudentUid ? assertCoachOrSuperAdminProgramAccess(request.auth, sourceStudentUid) : assertCoachOrSuperAdminProgramAccess(request.auth, targetStudentUid),
    ]);
    const sourceProgramId = (0, weekly_program_server_helpers_js_1.buildServerWeeklyProgramDocId)(sourceStudentUid, sourceWeek.weekStartIso);
    const sourceProgRef = firebase_admin_js_1.db.collection(weekly_program_server_helpers_js_1.WEEKLY_PROGRAMS_COLLECTION).doc(sourceProgramId);
    const [srcProgSnap, srcDraftSnap] = await Promise.all([sourceProgRef.get(), sourceProgRef.collection(COACH_DRAFTS_SUBCOLLECTION).doc(CURRENT_DRAFT_DOC_ID).get()]);
    const srcDraftBlocks = preferSourceDraft && srcDraftSnap.exists ? parseBlocksSafe(srcDraftSnap.data(), sourceAccess.actorUid) : [];
    const rawSourceBlocks = srcDraftBlocks.length > 0 ? srcDraftBlocks : (srcProgSnap.exists ? parseBlocksSafe(srcProgSnap.data(), sourceAccess.actorUid) : []);
    const eligibleSource = rawSourceBlocks.filter((b) => (includeSr ? true : b.spacedRepetitionSourceBlockId === null));
    if (eligibleSource.length === 0)
        throw new https_1.HttpsError('failed-precondition', 'SOURCE_WEEK_EMPTY');
    const target = await resolveProgramWriteTarget(targetStudentUid, targetWeek.weekStartIso, targetAccess);
    return firebase_admin_js_1.db.runTransaction(async (tx) => {
        const [tgtProgSnap, tgtDraftSnap] = await Promise.all([tx.get(target.programRef), tx.get(target.draftRef)]);
        const [tgtProgData, tgtDraftData] = [tgtProgSnap.exists ? tgtProgSnap.data() : undefined, tgtDraftSnap.exists ? tgtDraftSnap.data() : undefined];
        const existingDestBlocks = targetDestination === 'draft' && tgtDraftSnap.exists ? parseBlocksSafe(tgtDraftData, targetAccess.actorUid) : parseBlocksSafe(tgtProgData, targetAccess.actorUid);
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
        const coachWeeklyGoalNote = (0, weekly_program_server_helpers_js_1.cleanTextField)(tgtDraftData?.coachWeeklyGoalNote ?? tgtProgData?.coachWeeklyGoalNote, 600) ?? null;
        if (targetDestination === 'draft') {
            writeCoachDraftDoc(tx, target.draftRef, tgtDraftSnap.exists, { programId: target.programId, studentUid: targetStudentUid, week: targetWeek, blocks: mergedBlocks, summary, contentHash, coachWeeklyGoalNote, authorizedCoachUids: target.authLists.authorizedCoachUids, actorUid: targetAccess.actorUid, isActiveDraft: true });
            writeMainDraftIsolationMeta(tx, target.programRef, tgtProgSnap.exists, tgtProgData, { programId: target.programId, studentUid: targetStudentUid, week: targetWeek, draftBlockCount: mergedBlocks.length, authLists: target.authLists, actorUid: targetAccess.actorUid });
        }
        else {
            writePublishedProgramDoc(tx, target.programRef, tgtProgSnap.exists, { programId: target.programId, studentUid: targetStudentUid, week: targetWeek, blocks: mergedBlocks, summary, contentHash, coachWeeklyGoalNote, authLists: target.authLists, access: targetAccess });
        }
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