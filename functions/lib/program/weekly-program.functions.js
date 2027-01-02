"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.applyWeeklyProgramTemplate = exports.saveWeeklyProgramTemplate = exports.carryOverWeeklyProgramBlocks = exports.logProgramBlockExecution = exports.saveWeeklyProgram = void 0;
const https_1 = require("firebase-functions/v2/https");
const staff_permissions_js_1 = require("../auth/staff-permissions.js");
const firebase_admin_js_1 = require("../infra/firebase-admin.js");
const link_guards_js_1 = require("../utils/link-guards.js");
const weekly_program_server_helpers_js_1 = require("./weekly-program-server-helpers.js");
const daily_program_window_store_js_1 = require("./daily-program-window-store.js");
const PROGRAM_TEMPLATES_COLLECTION = 'program_templates';
const CALLABLE_OPTIONS = { region: 'europe-west1', maxInstances: 20 };
const MAX_SR_FUTURE_DAYS = 95;
const ALLOWED_EXECUTION_STATUSES = new Set(['planned', 'in_progress', 'completed', 'partial', 'missed']);
const DEFAULT_CARRY_STATUSES = new Set(['planned', 'partial', 'missed']);
const PROTECTED_TEMPLATE_STATUSES = new Set(['completed', 'partial', 'in_progress']);
const TEMPLATE_MANAGER_ROLES = new Set(['coach', 'institution_admin', 'exam_coordinator', 'hq_admin', 'super_admin']);
const TEMPLATE_SCOPES = new Set(['personal', 'institution', 'system']);
function writeProgramAuditLog(tx, payload) {
    const ref = firebase_admin_js_1.db.collection(weekly_program_server_helpers_js_1.AUDIT_LOGS_COLLECTION).doc();
    tx.set(ref, (0, weekly_program_server_helpers_js_1.stripUndefinedDeepServer)({
        id: ref.id, action: payload.action, actorUid: payload.actorUid, actorRoleId: payload.actorRoleId,
        targetCollection: daily_program_window_store_js_1.DAILY_PROGRAMS_COLLECTION, targetId: payload.targetId, details: payload.details,
        createdAt: firebase_admin_js_1.FieldValue.serverTimestamp(), expiresAt: (0, link_guards_js_1.buildTtlTimestamp)(180),
    }));
}
/** 1) Haftalık programı Zero-Trust rol/kilit korumasıyla kaydeder (koç isterse aralıklı tekrar bloklarını da sunucuda oluşturur). */
exports.saveWeeklyProgram = (0, https_1.onCall)(CALLABLE_OPTIONS, async (request) => {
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
    const access = await (0, weekly_program_server_helpers_js_1.resolveActorProgramAccess)(firebase_admin_js_1.db, request.auth, studentUid);
    if (!access.canManagePlan && !access.canManageOwnPrivateLessonsOnly) {
        throw new https_1.HttpsError('permission-denied', access.roleKind === 'parent' ? 'PARENT_READ_ONLY' : 'WEEKLY_PROGRAM_WRITE_DENIED');
    }
    const incomingBlocks = data.blocks.map((item, idx) => (0, weekly_program_server_helpers_js_1.sanitizeServerProgramBlock)(item, access.actorUid, idx));
    const expectedContentHash = (0, weekly_program_server_helpers_js_1.cleanTextField)(data.expectedContentHash, 128);
    const hasGoalNoteField = Object.prototype.hasOwnProperty.call(data, 'coachWeeklyGoalNote');
    const incomingGoalNote = (0, weekly_program_server_helpers_js_1.cleanTextField)(data.coachWeeklyGoalNote, 600);
    const applySr = access.canLockBlocks && data.applySpacedRepetition === true;
    const defaultRepetitionModel = data.repetitionModel === 'milestone_4w_12w' ? 'milestone_4w_12w' : 'daily_1_3_7_14_30';
    const defaultStartingRepeatLevel = data.startingRepeatLevel === 'level2' || data.startingRepeatLevel === 'level3'
        ? data.startingRepeatLevel
        : 'level1';
    const defaultAllowVirtualBooks = data.allowVirtualBooks !== false;
    const { authorizedCoachUids, orgIds } = await (0, weekly_program_server_helpers_js_1.collectAuthorizedViewerUidsAndOrgIds)(firebase_admin_js_1.db, studentUid);
    const docId = (0, daily_program_window_store_js_1.buildDailyProgramDocId)(studentUid, week.weekStartIso);
    const participantProviderIds = [...authorizedCoachUids, access.actorUid];
    const studentBooks = applySr &&
        (defaultRepetitionModel === 'milestone_4w_12w' ||
            incomingBlocks.some((b) => b.spacedRepetitionEnabled && b.repetitionModel === 'milestone_4w_12w'))
        ? await (0, weekly_program_server_helpers_js_1.loadStudentBooksBySubjectServer)(firebase_admin_js_1.db, studentUid)
        : [];
    let futureDayBuckets = new Map();
    const mainResult = await firebase_admin_js_1.db.runTransaction(async (tx) => {
        const state = await (0, daily_program_window_store_js_1.txReadWindow)(tx, studentUid, week.weekStartIso, access.actorUid);
        if (expectedContentHash && state.exists && state.mainContentHash !== expectedContentHash) {
            throw new https_1.HttpsError('aborted', 'WEEKLY_PROGRAM_CONCURRENT_MODIFICATION');
        }
        let guardedBlocks = (0, weekly_program_server_helpers_js_1.enforceBlockMutationGuard)({ access, existingBlocks: state.mainBlocks, incomingBlocks, actorUid: access.actorUid });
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
            guardedBlocks = mergedSame.merged;
            sameWeekSrCreated = mergedSame.createdCount;
        }
        const summary = (0, weekly_program_server_helpers_js_1.computeServerWeeklySummary)(week.weekStartIso, guardedBlocks);
        const contentHash = (0, weekly_program_server_helpers_js_1.computeServerProgramContentHash)(week.weekStartIso, guardedBlocks);
        (0, daily_program_window_store_js_1.txWriteWindow)(tx, state, {
            target: 'main', blocks: guardedBlocks, actorUid: access.actorUid,
            goalNote: access.canWriteCoachNotes && hasGoalNoteField ? incomingGoalNote : undefined,
            participantProviderIds, participantOrgIds: orgIds,
        });
        writeProgramAuditLog(tx, { action: 'weekly_program_saved', actorUid: access.actorUid, actorRoleId: access.actorRoleId, targetId: docId, details: { studentUid, weekStartIso: week.weekStartIso, blockCount: guardedBlocks.length, conflictCount: summary.conflictCount, sameWeekSrCreated } });
        return { contentHash, summary, blockCount: guardedBlocks.length, sameWeekSrCreated };
    });
    let spacedRepetitionCreatedCount = mainResult.sameWeekSrCreated;
    if (applySr && futureDayBuckets.size > 0) {
        for (const [dateIso, candidates] of Array.from(futureDayBuckets.entries()).sort(([a], [b]) => a.localeCompare(b)).slice(0, MAX_SR_FUTURE_DAYS)) {
            const createdInDay = await firebase_admin_js_1.db.runTransaction(async (tx) => {
                const day = await (0, daily_program_window_store_js_1.txReadDayTasks)(tx, studentUid, dateIso, access.actorUid);
                const { merged, createdCount } = (0, weekly_program_server_helpers_js_1.mergeIdempotentServerSrBlocks)(day.blocks, candidates);
                if (createdCount === 0)
                    return 0;
                (0, daily_program_window_store_js_1.txWriteDayTasks)(tx, day, studentUid, dateIso, merged, participantProviderIds, orgIds);
                return createdCount;
            });
            spacedRepetitionCreatedCount += createdInDay;
        }
    }
    return {
        saved: true, programId: docId, weekStartIso: week.weekStartIso, isoWeekKey: week.isoWeekKey,
        contentHash: mainResult.contentHash, summary: mainResult.summary, blockCount: mainResult.blockCount,
        spacedRepetitionCreatedCount,
    };
});
/** 2) Tek bloğun yalnızca yürütme (tamamlanma, süre, soru, yansıma) alanlarını atomik günceller. */
exports.logProgramBlockExecution = (0, https_1.onCall)(CALLABLE_OPTIONS, async (request) => {
    const data = request.data;
    if (!(0, weekly_program_server_helpers_js_1.isPlainRecord)(data))
        throw new https_1.HttpsError('invalid-argument', 'INVALID_PAYLOAD');
    const [studentUid, blockId] = [(0, weekly_program_server_helpers_js_1.cleanTextField)(data.studentUid, 128), (0, weekly_program_server_helpers_js_1.cleanTextField)(data.blockId, 120)];
    if (!studentUid || !blockId)
        throw new https_1.HttpsError('invalid-argument', 'INVALID_EXECUTION_INPUT');
    const status = typeof data.status === 'string' && ALLOWED_EXECUTION_STATUSES.has(data.status) ? data.status : null;
    if (!status)
        throw new https_1.HttpsError('invalid-argument', 'INVALID_BLOCK_STATUS');
    const week = (0, weekly_program_server_helpers_js_1.resolveServerRollingWindow)(data.weekStartIso);
    const access = await (0, weekly_program_server_helpers_js_1.resolveActorProgramAccess)(firebase_admin_js_1.db, request.auth, studentUid);
    if (!access.canLogExecution)
        throw new https_1.HttpsError('permission-denied', 'EXECUTION_LOG_FORBIDDEN');
    const docId = (0, daily_program_window_store_js_1.buildDailyProgramDocId)(studentUid, week.weekStartIso);
    return firebase_admin_js_1.db.runTransaction(async (tx) => {
        const state = await (0, daily_program_window_store_js_1.txReadWindow)(tx, studentUid, week.weekStartIso, access.actorUid);
        if (!state.exists)
            throw new https_1.HttpsError('not-found', 'WEEKLY_PROGRAM_NOT_FOUND');
        const blocks = state.mainBlocks;
        const targetIdx = blocks.findIndex((b) => b.id === blockId);
        if (targetIdx < 0)
            throw new https_1.HttpsError('not-found', 'PROGRAM_BLOCK_NOT_FOUND');
        const prev = blocks[targetIdx];
        const updatedBlock = {
            ...prev, status,
            actualMinutes: data.actualMinutes !== undefined ? (0, weekly_program_server_helpers_js_1.clampInt)(data.actualMinutes, 0, 1440, prev.actualMinutes) : prev.actualMinutes,
            completedQuestions: data.completedQuestions !== undefined ? (0, weekly_program_server_helpers_js_1.clampInt)(data.completedQuestions, 0, 1000, prev.completedQuestions) : prev.completedQuestions,
            correctCount: data.correctCount === undefined ? prev.correctCount : (0, weekly_program_server_helpers_js_1.nullableClampInt)(data.correctCount, 1000),
            wrongCount: data.wrongCount === undefined ? prev.wrongCount : (0, weekly_program_server_helpers_js_1.nullableClampInt)(data.wrongCount, 1000),
            blankCount: data.blankCount === undefined ? prev.blankCount : (0, weekly_program_server_helpers_js_1.nullableClampInt)(data.blankCount, 1000),
            studentReflection: data.studentReflection !== undefined ? (0, weekly_program_server_helpers_js_1.cleanTextField)(data.studentReflection, 600) : prev.studentReflection,
        };
        const nextBlocks = (0, weekly_program_server_helpers_js_1.sortServerProgramBlocks)(blocks.map((b, i) => (i === targetIdx ? updatedBlock : b)));
        const summary = (0, weekly_program_server_helpers_js_1.computeServerWeeklySummary)(week.weekStartIso, nextBlocks);
        const contentHash = (0, weekly_program_server_helpers_js_1.computeServerProgramContentHash)(week.weekStartIso, nextBlocks);
        (0, daily_program_window_store_js_1.txWriteWindow)(tx, state, { target: 'main', blocks: nextBlocks, actorUid: access.actorUid, participantProviderIds: [access.actorUid], participantOrgIds: [] });
        return { updated: true, programId: docId, blockId, block: updatedBlock, contentHash, summary };
    });
});
/** 3) Tamamlanmamış blokları sonraki haftaya idempotent ve atomik olarak devreder. */
exports.carryOverWeeklyProgramBlocks = (0, https_1.onCall)(CALLABLE_OPTIONS, async (request) => {
    const data = request.data;
    if (!(0, weekly_program_server_helpers_js_1.isPlainRecord)(data))
        throw new https_1.HttpsError('invalid-argument', 'INVALID_PAYLOAD');
    const studentUid = (0, weekly_program_server_helpers_js_1.cleanTextField)(data.studentUid, 128);
    if (!studentUid)
        throw new https_1.HttpsError('invalid-argument', 'INVALID_STUDENT_UID');
    const sourceWeek = (0, weekly_program_server_helpers_js_1.resolveServerRollingWindow)(data.sourceWeekStartIso);
    const targetWeek = (0, weekly_program_server_helpers_js_1.resolveServerRollingWindow)((0, weekly_program_server_helpers_js_1.addDaysIsoServer)(sourceWeek.weekStartIso, 7));
    const access = await (0, weekly_program_server_helpers_js_1.resolveActorProgramAccess)(firebase_admin_js_1.db, request.auth, studentUid);
    if (!access.canManagePlan)
        throw new https_1.HttpsError('permission-denied', 'CARRY_OVER_FORBIDDEN');
    const requestedIds = Array.isArray(data.blockIds) ? new Set(data.blockIds.map((x) => (0, weekly_program_server_helpers_js_1.cleanTextField)(x, 120)).filter((x) => x !== null)) : null;
    const targetDayStrategy = data.targetDayStrategy === 'start_of_week' ? 'start_of_week' : 'preserve_day';
    const markSource = data.markSourceAsCarriedOver !== false;
    const { authorizedCoachUids, orgIds } = await (0, weekly_program_server_helpers_js_1.collectAuthorizedViewerUidsAndOrgIds)(firebase_admin_js_1.db, studentUid);
    const targetDocId = (0, daily_program_window_store_js_1.buildDailyProgramDocId)(studentUid, targetWeek.weekStartIso);
    const participantProviderIds = [...authorizedCoachUids, access.actorUid];
    return firebase_admin_js_1.db.runTransaction(async (tx) => {
        const sourceState = await (0, daily_program_window_store_js_1.txReadWindow)(tx, studentUid, sourceWeek.weekStartIso, access.actorUid);
        const targetState = await (0, daily_program_window_store_js_1.txReadWindow)(tx, studentUid, targetWeek.weekStartIso, access.actorUid);
        if (!sourceState.exists)
            throw new https_1.HttpsError('not-found', 'SOURCE_WEEKLY_PROGRAM_NOT_FOUND');
        const sourceBlocks = sourceState.mainBlocks;
        const targetExisting = targetState.mainBlocks;
        const alreadyCarriedIds = new Set(targetExisting.filter((b) => b.carriedFromWeekStartIso === sourceWeek.weekStartIso && b.carriedFromBlockId).map((b) => b.carriedFromBlockId));
        const created = [];
        const carriedSourceIds = new Set();
        const skippedLockedIds = [];
        let skippedAlreadyCarriedCount = 0;
        for (const src of (0, weekly_program_server_helpers_js_1.sortServerProgramBlocks)(sourceBlocks)) {
            if (src.blockType === 'break' || !DEFAULT_CARRY_STATUSES.has(src.status))
                continue;
            if (requestedIds && !requestedIds.has(src.id))
                continue;
            if (!access.canLockBlocks && (src.lockedByCoach || src.blockType === 'private_lesson')) {
                skippedLockedIds.push(src.id);
                continue;
            }
            if (alreadyCarriedIds.has(src.id)) {
                skippedAlreadyCarriedCount += 1;
                continue;
            }
            const isPartial = src.status === 'partial';
            const nextMinutes = isPartial ? Math.max(15, Math.min(720, src.plannedMinutes - src.actualMinutes)) : src.plannedMinutes;
            const nextQuestions = isPartial ? Math.max(0, src.targetQuestions - src.completedQuestions) : src.targetQuestions;
            const startMin = (0, weekly_program_server_helpers_js_1.parseClockTimeToMinutes)(src.startTime);
            const nextEnd = isPartial && startMin !== null && startMin + nextMinutes <= 1439 ? (0, weekly_program_server_helpers_js_1.formatMinutesToClockTime)(startMin + nextMinutes) : isPartial ? null : src.endTime;
            created.push((0, weekly_program_server_helpers_js_1.sanitizeServerProgramBlock)({
                ...src, id: (0, weekly_program_server_helpers_js_1.buildDeterministicServerId)('blk_co', [targetWeek.weekStartIso, src.id]),
                dayOfWeek: targetDayStrategy === 'start_of_week' ? 1 : src.dayOfWeek,
                endTime: nextEnd, plannedMinutes: nextMinutes, targetQuestions: nextQuestions,
                actualMinutes: 0, completedQuestions: 0, correctCount: null, wrongCount: null, blankCount: null,
                status: 'planned', origin: 'carry_over', studentReflection: null,
                lockedByCoach: access.canLockBlocks ? src.lockedByCoach : false, createdByUid: access.actorUid,
                carriedFromWeekStartIso: sourceWeek.weekStartIso, carriedFromBlockId: src.id,
            }, access.actorUid, created.length));
            carriedSourceIds.add(src.id);
        }
        const mergedTarget = (0, weekly_program_server_helpers_js_1.sortServerProgramBlocks)([...targetExisting, ...created]);
        if (mergedTarget.length > weekly_program_server_helpers_js_1.MAX_BLOCKS_PER_WEEK)
            throw new https_1.HttpsError('invalid-argument', 'MAX_BLOCKS_PER_WEEK_EXCEEDED');
        const targetSummary = (0, weekly_program_server_helpers_js_1.computeServerWeeklySummary)(targetWeek.weekStartIso, mergedTarget);
        if (created.length > 0) {
            (0, daily_program_window_store_js_1.txWriteWindow)(tx, targetState, { target: 'main', blocks: mergedTarget, actorUid: access.actorUid, participantProviderIds, participantOrgIds: orgIds });
            if (markSource) {
                const nextSourceBlocks = sourceBlocks.map((b) => (carriedSourceIds.has(b.id) ? { ...b, status: 'carried_over' } : b));
                (0, daily_program_window_store_js_1.txWriteWindow)(tx, sourceState, { target: 'main', blocks: nextSourceBlocks, actorUid: access.actorUid, participantProviderIds, participantOrgIds: orgIds });
            }
            writeProgramAuditLog(tx, { action: 'weekly_program_carried_over', actorUid: access.actorUid, actorRoleId: access.actorRoleId, targetId: targetDocId, details: { studentUid, sourceWeekStartIso: sourceWeek.weekStartIso, targetWeekStartIso: targetWeek.weekStartIso, carriedCount: created.length, skippedAlreadyCarriedCount } });
        }
        return { carried: created.length > 0, sourceWeekStartIso: sourceWeek.weekStartIso, targetWeekStartIso: targetWeek.weekStartIso, targetProgramId: targetDocId, carriedCount: created.length, skippedAlreadyCarriedCount, skippedLockedIds, targetSummary };
    });
});
/** 4) Koç/kurum/sistem haftalık program şablonunu kaydeder veya soft-delete ile arşivler. */
exports.saveWeeklyProgramTemplate = (0, https_1.onCall)(CALLABLE_OPTIONS, async (request) => {
    if (!request.auth?.uid)
        throw new https_1.HttpsError('unauthenticated', 'AUTH_REQUIRED');
    const data = request.data;
    if (!(0, weekly_program_server_helpers_js_1.isPlainRecord)(data))
        throw new https_1.HttpsError('invalid-argument', 'INVALID_PAYLOAD');
    const actorUid = request.auth.uid;
    const claims = (request.auth.token ?? {});
    const isSuper = await (0, staff_permissions_js_1.isSuperAdminActor)(firebase_admin_js_1.db, actorUid, claims);
    const [userSnap, memSnap] = await Promise.all([
        firebase_admin_js_1.db.collection(weekly_program_server_helpers_js_1.USERS_COLLECTION).doc(actorUid).get(),
        firebase_admin_js_1.db.collection(weekly_program_server_helpers_js_1.MEMBERSHIPS_COLLECTION).where('userId', '==', actorUid).limit(20).get(),
    ]);
    const userData = userSnap.data() ?? {};
    const baseRole = (0, weekly_program_server_helpers_js_1.cleanTextField)(claims.roleId ?? claims.role ?? userData.roleId ?? userData.role, 40) ?? '';
    const activeOrgRoles = new Map();
    for (const doc of memSnap.docs) {
        const md = doc.data();
        if (md.isDeleted !== true && md.status === 'active') {
            const [o, r] = [(0, weekly_program_server_helpers_js_1.cleanTextField)(md.orgId, 128), (0, weekly_program_server_helpers_js_1.cleanTextField)(md.roleId, 40)];
            if (o && r)
                activeOrgRoles.set(o, r);
        }
    }
    const hasOrgAdminRole = Array.from(activeOrgRoles.values()).some((r) => r === 'institution_admin' || r === 'exam_coordinator');
    const effectiveRole = isSuper ? 'super_admin' : TEMPLATE_MANAGER_ROLES.has(baseRole) ? baseRole : hasOrgAdminRole ? 'institution_admin' : '';
    if (!effectiveRole)
        throw new https_1.HttpsError('permission-denied', 'TEMPLATE_MANAGE_FORBIDDEN');
    const scope = typeof data.scope === 'string' && TEMPLATE_SCOPES.has(data.scope) ? data.scope : 'personal';
    if (scope === 'system' && !isSuper && effectiveRole !== 'hq_admin')
        throw new https_1.HttpsError('permission-denied', 'SYSTEM_TEMPLATE_FORBIDDEN');
    const claimOrgId = (0, weekly_program_server_helpers_js_1.cleanTextField)(claims.orgId ?? userData.activeOrgId ?? userData.orgId, 128) ?? Array.from(activeOrgRoles.keys())[0] ?? null;
    if (scope === 'institution' && !isSuper && (!claimOrgId || !['institution_admin', 'exam_coordinator'].includes(activeOrgRoles.get(claimOrgId) ?? ''))) {
        throw new https_1.HttpsError('permission-denied', 'INSTITUTION_TEMPLATE_FORBIDDEN');
    }
    const archive = data.archive === true;
    const rawBlocks = Array.isArray(data.blocks) ? data.blocks : [];
    if (!archive && rawBlocks.length > weekly_program_server_helpers_js_1.MAX_TEMPLATE_BLOCKS)
        throw new https_1.HttpsError('invalid-argument', 'MAX_TEMPLATE_BLOCKS_EXCEEDED');
    const title = (0, weekly_program_server_helpers_js_1.cleanTextField)(data.title, 140);
    if (!archive && !title)
        throw new https_1.HttpsError('invalid-argument', 'INVALID_TEMPLATE_TITLE');
    const requestedId = (0, weekly_program_server_helpers_js_1.cleanTextField)(data.templateId, 120);
    const templateRef = requestedId ? firebase_admin_js_1.db.collection(PROGRAM_TEMPLATES_COLLECTION).doc(requestedId) : firebase_admin_js_1.db.collection(PROGRAM_TEMPLATES_COLLECTION).doc();
    const existingSnap = requestedId ? await templateRef.get() : null;
    if (existingSnap?.exists) {
        const prev = existingSnap.data();
        const prevOrg = (0, weekly_program_server_helpers_js_1.cleanTextField)(prev.orgId, 128);
        if (!isSuper && prev.ownerUserId !== actorUid && !(prev.isSharedInOrg === true && prevOrg !== null && ['institution_admin', 'exam_coordinator'].includes(activeOrgRoles.get(prevOrg) ?? ''))) {
            throw new https_1.HttpsError('permission-denied', 'TEMPLATE_OWNER_REQUIRED');
        }
    }
    else if (archive) {
        throw new https_1.HttpsError('not-found', 'TEMPLATE_NOT_FOUND');
    }
    if (archive) {
        await templateRef.update({ isDeleted: true, updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp() });
        return { saved: true, templateId: templateRef.id, archived: true, blockCount: 0 };
    }
    const blocks = (0, weekly_program_server_helpers_js_1.sortServerProgramBlocks)(rawBlocks.map((b, i) => (0, weekly_program_server_helpers_js_1.sanitizeServerProgramBlock)(b, actorUid, i))).map((b) => ({
        id: b.id, dayOfWeek: b.dayOfWeek, orderIndex: b.orderIndex, blockType: b.blockType, title: b.title,
        levelId: b.levelId, subjectId: b.subjectId, subjectTitle: b.subjectTitle, topicId: b.topicId, topicTitle: b.topicTitle,
        subtopicIds: b.subtopicIds, resourceId: b.resourceId, resourceTitle: b.resourceTitle,
        startTime: b.startTime, endTime: b.endTime, plannedMinutes: b.plannedMinutes, targetQuestions: b.targetQuestions,
        lockedByCoach: b.lockedByCoach, coachNote: b.coachNote,
    }));
    const dayOffsetBlocks = Array.from({ length: 7 }, (_, dayOffset) => ({ dayOffset, tasks: blocks.filter((b) => b.dayOfWeek === dayOffset + 1) })).filter((d) => d.tasks.length > 0);
    await templateRef.set((0, weekly_program_server_helpers_js_1.stripUndefinedDeepServer)({
        id: templateRef.id,
        ownerUserId: existingSnap?.exists ? existingSnap.data().ownerUserId : actorUid,
        ownerRoleId: existingSnap?.exists ? existingSnap.data().ownerRoleId : effectiveRole,
        orgId: scope === 'institution' ? claimOrgId : null, title: title, description: (0, weekly_program_server_helpers_js_1.cleanTextField)(data.description, 500),
        levelId: (0, weekly_program_server_helpers_js_1.cleanTextField)(data.levelId, 128), trackId: (0, weekly_program_server_helpers_js_1.cleanTextField)(data.trackId, 40), dayOffsetBlocks,
        isSharedInOrg: scope === 'institution' || scope === 'system',
        isDeleted: false, updatedAt: firebase_admin_js_1.FieldValue.serverTimestamp(),
        ...(existingSnap?.exists ? {} : { createdAt: firebase_admin_js_1.FieldValue.serverTimestamp() }),
    }), { merge: true });
    return { saved: true, templateId: templateRef.id, archived: false, blockCount: blocks.length };
});
/** 5) Şablonu hedef öğrencinin haftasına kayıpsız (`replace_planned` veya `merge_append`) uygular. */
exports.applyWeeklyProgramTemplate = (0, https_1.onCall)(CALLABLE_OPTIONS, async (request) => {
    const data = request.data;
    if (!(0, weekly_program_server_helpers_js_1.isPlainRecord)(data))
        throw new https_1.HttpsError('invalid-argument', 'INVALID_PAYLOAD');
    const [templateId, studentUid] = [(0, weekly_program_server_helpers_js_1.cleanTextField)(data.templateId, 120), (0, weekly_program_server_helpers_js_1.cleanTextField)(data.studentUid, 128)];
    const mode = data.mode === 'replace_planned' || data.mode === 'merge_append' ? data.mode : null;
    if (!templateId || !studentUid || !mode)
        throw new https_1.HttpsError('invalid-argument', 'INVALID_TEMPLATE_APPLY_INPUT');
    const week = (0, weekly_program_server_helpers_js_1.resolveServerRollingWindow)(data.targetWeekStartIso);
    const access = await (0, weekly_program_server_helpers_js_1.resolveActorProgramAccess)(firebase_admin_js_1.db, request.auth, studentUid);
    if (!access.canManagePlan || !access.canLockBlocks)
        throw new https_1.HttpsError('permission-denied', 'TEMPLATE_APPLY_COACH_ONLY');
    const templateSnap = await firebase_admin_js_1.db.collection(PROGRAM_TEMPLATES_COLLECTION).doc(templateId).get();
    if (!templateSnap.exists || templateSnap.data()?.isDeleted === true)
        throw new https_1.HttpsError('not-found', 'TEMPLATE_NOT_FOUND');
    const tpl = templateSnap.data();
    const tplOrg = (0, weekly_program_server_helpers_js_1.cleanTextField)(tpl.orgId, 128);
    const isSystemTpl = tplOrg === null && tpl.isSharedInOrg === true;
    if (!access.isSuperAdmin && !isSystemTpl && tpl.ownerUserId !== access.actorUid && !(tpl.isSharedInOrg === true && tplOrg !== null && access.actorOrgIds.includes(tplOrg))) {
        throw new https_1.HttpsError('permission-denied', 'TEMPLATE_ACCESS_DENIED');
    }
    const tplRawBlocks = [];
    if (Array.isArray(tpl.dayOffsetBlocks)) {
        for (const day of tpl.dayOffsetBlocks) {
            if (!(0, weekly_program_server_helpers_js_1.isPlainRecord)(day) || !Array.isArray(day.tasks))
                continue;
            const offset = (0, weekly_program_server_helpers_js_1.clampInt)(day.dayOffset, 0, 6, 0);
            for (const task of day.tasks)
                if ((0, weekly_program_server_helpers_js_1.isPlainRecord)(task))
                    tplRawBlocks.push({ ...task, dayOfWeek: offset + 1 });
        }
    }
    const lockOverride = typeof data.lockAppliedBlocks === 'boolean' ? data.lockAppliedBlocks : undefined;
    const { authorizedCoachUids, orgIds } = await (0, weekly_program_server_helpers_js_1.collectAuthorizedViewerUidsAndOrgIds)(firebase_admin_js_1.db, studentUid);
    const docId = (0, daily_program_window_store_js_1.buildDailyProgramDocId)(studentUid, week.weekStartIso);
    return firebase_admin_js_1.db.runTransaction(async (tx) => {
        const state = await (0, daily_program_window_store_js_1.txReadWindow)(tx, studentUid, week.weekStartIso, access.actorUid);
        const existing = state.mainBlocks;
        const protectedBlocks = existing.filter((b) => PROTECTED_TEMPLATE_STATUSES.has(b.status));
        const kept = mode === 'replace_planned' ? protectedBlocks : existing;
        const replacedCount = mode === 'replace_planned' ? existing.length - kept.length : 0;
        const added = tplRawBlocks.map((raw, idx) => {
            const cleaned = (0, weekly_program_server_helpers_js_1.sanitizeServerProgramBlock)(raw, access.actorUid, idx);
            return (0, weekly_program_server_helpers_js_1.sanitizeServerProgramBlock)({
                ...cleaned, id: (0, weekly_program_server_helpers_js_1.buildDeterministicServerId)('blk_tpl', [week.weekStartIso, cleaned.id, String(idx)]),
                status: 'planned', origin: 'template', actualMinutes: 0, completedQuestions: 0,
                correctCount: null, wrongCount: null, blankCount: null, studentReflection: null,
                lockedByCoach: lockOverride ?? cleaned.lockedByCoach, createdByUid: access.actorUid,
                carriedFromWeekStartIso: null, carriedFromBlockId: null,
            }, access.actorUid, idx);
        });
        const merged = (0, weekly_program_server_helpers_js_1.sortServerProgramBlocks)([...kept, ...added]);
        if (merged.length > weekly_program_server_helpers_js_1.MAX_BLOCKS_PER_WEEK)
            throw new https_1.HttpsError('invalid-argument', 'MAX_BLOCKS_PER_WEEK_EXCEEDED');
        const summary = (0, weekly_program_server_helpers_js_1.computeServerWeeklySummary)(week.weekStartIso, merged);
        const contentHash = (0, weekly_program_server_helpers_js_1.computeServerProgramContentHash)(week.weekStartIso, merged);
        (0, daily_program_window_store_js_1.txWriteWindow)(tx, state, { target: 'main', blocks: merged, actorUid: access.actorUid, participantProviderIds: [...authorizedCoachUids, access.actorUid], participantOrgIds: orgIds });
        writeProgramAuditLog(tx, { action: 'weekly_program_template_applied', actorUid: access.actorUid, actorRoleId: access.actorRoleId, targetId: docId, details: { studentUid, templateId, weekStartIso: week.weekStartIso, mode, addedCount: added.length, replacedCount, preservedCompletedCount: protectedBlocks.length } });
        return { applied: true, programId: docId, weekStartIso: week.weekStartIso, addedCount: added.length, replacedCount, preservedCompletedCount: protectedBlocks.length, contentHash, summary };
    });
});
//# sourceMappingURL=weekly-program.functions.js.map