// FILE: functions/src/program/weekly-program.functions.ts
import type { Transaction } from 'firebase-admin/firestore';
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { isSuperAdminActor } from '../auth/staff-permissions.js';
import { db, FieldValue } from '../infra/firebase-admin.js';
import { buildTtlTimestamp } from '../utils/link-guards.js';
import {
  AUDIT_LOGS_COLLECTION, buildDeterministicServerId, buildServerSpacedRepetitionBuckets, clampInt, cleanTextField,
  collectAuthorizedViewerUidsAndOrgIds, computeServerWeeklySummary, computeServerProgramContentHash,
  enforceBlockMutationGuard, formatMinutesToClockTime, isPlainRecord, loadStudentBooksBySubjectServer,
  MAX_BLOCKS_PER_WEEK, MAX_TEMPLATE_BLOCKS, MEMBERSHIPS_COLLECTION, mergeIdempotentServerSrBlocks,
  nullableClampInt, parseClockTimeToMinutes, resolveActorProgramAccess,
  resolveServerRollingWindow, sanitizeServerProgramBlock, sortServerProgramBlocks,
  stripUndefinedDeepServer, USERS_COLLECTION, addDaysIsoServer,
  type ServerProgramBlockStatus, type ServerRepetitionModel, type ServerRepetitionStartStep,
  type ServerWeeklyProgramBlock,
} from './weekly-program-server-helpers.js';
import {
  buildDailyProgramDocId, DAILY_PROGRAMS_COLLECTION, txReadDayTasks, txReadWindow, txWriteDayTasks, txWriteWindow,
} from './daily-program-window-store.js';

const PROGRAM_TEMPLATES_COLLECTION = 'program_templates' as const;

const CALLABLE_OPTIONS = { region: 'europe-west1' as const, maxInstances: 20 } as const;
const MAX_SR_FUTURE_DAYS = 95;
const ALLOWED_EXECUTION_STATUSES = new Set<ServerProgramBlockStatus>(['planned', 'in_progress', 'completed', 'partial', 'missed']);
const DEFAULT_CARRY_STATUSES = new Set<ServerProgramBlockStatus>(['planned', 'partial', 'missed']);
const PROTECTED_TEMPLATE_STATUSES = new Set<ServerProgramBlockStatus>(['completed', 'partial', 'in_progress']);
const TEMPLATE_MANAGER_ROLES = new Set(['coach', 'institution_admin', 'exam_coordinator', 'hq_admin', 'super_admin']);
const TEMPLATE_SCOPES = new Set(['personal', 'institution', 'system']);

function writeProgramAuditLog(
  tx: Transaction,
  payload: { action: string; actorUid: string; actorRoleId: string; targetId: string; details: Record<string, unknown> }
): void {
  const ref = db.collection(AUDIT_LOGS_COLLECTION).doc();
  tx.set(ref, stripUndefinedDeepServer({
    id: ref.id, action: payload.action, actorUid: payload.actorUid, actorRoleId: payload.actorRoleId,
    targetCollection: DAILY_PROGRAMS_COLLECTION, targetId: payload.targetId, details: payload.details,
    createdAt: FieldValue.serverTimestamp(), expiresAt: buildTtlTimestamp(180),
  }));
}

/** 1) Haftalık programı Zero-Trust rol/kilit korumasıyla kaydeder (koç isterse aralıklı tekrar bloklarını da sunucuda oluşturur). */
export const saveWeeklyProgram = onCall(CALLABLE_OPTIONS, async (request: CallableRequest<unknown>) => {
  const data = request.data;
  if (!isPlainRecord(data)) throw new HttpsError('invalid-argument', 'INVALID_PAYLOAD');
  const studentUid = cleanTextField(data.studentUid, 128);
  if (!studentUid) throw new HttpsError('invalid-argument', 'INVALID_STUDENT_UID');
  if (!Array.isArray(data.blocks)) throw new HttpsError('invalid-argument', 'INVALID_BLOCKS');
  if (data.blocks.length > MAX_BLOCKS_PER_WEEK) throw new HttpsError('invalid-argument', 'MAX_BLOCKS_PER_WEEK_EXCEEDED');
  const week = resolveServerRollingWindow(data.weekStartIso);
  const access = await resolveActorProgramAccess(db, request.auth, studentUid);
  if (!access.canManagePlan && !access.canManageOwnPrivateLessonsOnly) {
    throw new HttpsError('permission-denied', access.roleKind === 'parent' ? 'PARENT_READ_ONLY' : 'WEEKLY_PROGRAM_WRITE_DENIED');
  }
  const incomingBlocks = data.blocks.map((item, idx) => sanitizeServerProgramBlock(item, access.actorUid, idx));
  const expectedContentHash = cleanTextField(data.expectedContentHash, 128);
  const hasGoalNoteField = Object.prototype.hasOwnProperty.call(data, 'coachWeeklyGoalNote');
  const incomingGoalNote = cleanTextField(data.coachWeeklyGoalNote, 600);
  const applySr = access.canLockBlocks && data.applySpacedRepetition === true;
  const defaultRepetitionModel: ServerRepetitionModel =
    data.repetitionModel === 'milestone_4w_12w' ? 'milestone_4w_12w' : 'daily_1_3_7_14_30';
  const defaultStartingRepeatLevel: ServerRepetitionStartStep =
    data.startingRepeatLevel === 'level2' || data.startingRepeatLevel === 'level3'
      ? data.startingRepeatLevel
      : 'level1';
  const defaultAllowVirtualBooks = data.allowVirtualBooks !== false;

  const { authorizedCoachUids, orgIds } = await collectAuthorizedViewerUidsAndOrgIds(db, studentUid);
  const docId = buildDailyProgramDocId(studentUid, week.weekStartIso);
  const participantProviderIds = [...authorizedCoachUids, access.actorUid];
  const studentBooks =
    applySr &&
    (defaultRepetitionModel === 'milestone_4w_12w' ||
      incomingBlocks.some((b) => b.spacedRepetitionEnabled && b.repetitionModel === 'milestone_4w_12w'))
      ? await loadStudentBooksBySubjectServer(db, studentUid)
      : [];

  let futureDayBuckets = new Map<string, ServerWeeklyProgramBlock[]>();
  const mainResult = await db.runTransaction(async (tx) => {
    const state = await txReadWindow(tx, studentUid, week.weekStartIso, access.actorUid);
    if (expectedContentHash && state.exists && state.mainContentHash !== expectedContentHash) {
      throw new HttpsError('aborted', 'WEEKLY_PROGRAM_CONCURRENT_MODIFICATION');
    }
    let guardedBlocks = enforceBlockMutationGuard({ access, existingBlocks: state.mainBlocks, incomingBlocks, actorUid: access.actorUid });
    let sameWeekSrCreated = 0;
    if (applySr) {
      const buckets = buildServerSpacedRepetitionBuckets({
        weekStartIso: week.weekStartIso,
        blocks: guardedBlocks,
        actorUid: access.actorUid,
        defaultRepetitionModel,
        defaultStartingRepeatLevel,
        defaultAllowVirtualBooks,
        studentBooks,
      });
      futureDayBuckets = buckets.futureDayBuckets;
      const mergedSame = mergeIdempotentServerSrBlocks(guardedBlocks, buckets.sameWeekBlocks);
      guardedBlocks = mergedSame.merged;
      sameWeekSrCreated = mergedSame.createdCount;
    }
    const summary = computeServerWeeklySummary(week.weekStartIso, guardedBlocks);
    const contentHash = computeServerProgramContentHash(week.weekStartIso, guardedBlocks);
    txWriteWindow(tx, state, {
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
      const createdInDay = await db.runTransaction(async (tx) => {
        const day = await txReadDayTasks(tx, studentUid, dateIso, access.actorUid);
        const { merged, createdCount } = mergeIdempotentServerSrBlocks(day.blocks, candidates);
        if (createdCount === 0) return 0;
        txWriteDayTasks(tx, day, studentUid, dateIso, merged, participantProviderIds, orgIds);
        return createdCount;
      });
      spacedRepetitionCreatedCount += createdInDay;
    }
  }

  return {
    saved: true as const, programId: docId, weekStartIso: week.weekStartIso, isoWeekKey: week.isoWeekKey,
    contentHash: mainResult.contentHash, summary: mainResult.summary, blockCount: mainResult.blockCount,
    spacedRepetitionCreatedCount,
  };
});

/** 2) Tek bloğun yalnızca yürütme (tamamlanma, süre, soru, yansıma) alanlarını atomik günceller. */
export const logProgramBlockExecution = onCall(CALLABLE_OPTIONS, async (request: CallableRequest<unknown>) => {
  const data = request.data;
  if (!isPlainRecord(data)) throw new HttpsError('invalid-argument', 'INVALID_PAYLOAD');
  const [studentUid, blockId] = [cleanTextField(data.studentUid, 128), cleanTextField(data.blockId, 120)];
  if (!studentUid || !blockId) throw new HttpsError('invalid-argument', 'INVALID_EXECUTION_INPUT');
  const status = typeof data.status === 'string' && ALLOWED_EXECUTION_STATUSES.has(data.status as ServerProgramBlockStatus) ? (data.status as ServerProgramBlockStatus) : null;
  if (!status) throw new HttpsError('invalid-argument', 'INVALID_BLOCK_STATUS');
  const week = resolveServerRollingWindow(data.weekStartIso);
  const access = await resolveActorProgramAccess(db, request.auth, studentUid);
  if (!access.canLogExecution) throw new HttpsError('permission-denied', 'EXECUTION_LOG_FORBIDDEN');
  const docId = buildDailyProgramDocId(studentUid, week.weekStartIso);

  return db.runTransaction(async (tx) => {
    const state = await txReadWindow(tx, studentUid, week.weekStartIso, access.actorUid);
    if (!state.exists) throw new HttpsError('not-found', 'WEEKLY_PROGRAM_NOT_FOUND');
    const blocks = state.mainBlocks;
    const targetIdx = blocks.findIndex((b) => b.id === blockId);
    if (targetIdx < 0) throw new HttpsError('not-found', 'PROGRAM_BLOCK_NOT_FOUND');
    const prev = blocks[targetIdx];
    const updatedBlock: ServerWeeklyProgramBlock = {
      ...prev, status,
      actualMinutes: data.actualMinutes !== undefined ? clampInt(data.actualMinutes, 0, 1440, prev.actualMinutes) : prev.actualMinutes,
      completedQuestions: data.completedQuestions !== undefined ? clampInt(data.completedQuestions, 0, 1000, prev.completedQuestions) : prev.completedQuestions,
      correctCount: data.correctCount === undefined ? prev.correctCount : nullableClampInt(data.correctCount, 1000),
      wrongCount: data.wrongCount === undefined ? prev.wrongCount : nullableClampInt(data.wrongCount, 1000),
      blankCount: data.blankCount === undefined ? prev.blankCount : nullableClampInt(data.blankCount, 1000),
      studentReflection: data.studentReflection !== undefined ? cleanTextField(data.studentReflection, 600) : prev.studentReflection,
    };
    const nextBlocks = sortServerProgramBlocks(blocks.map((b, i) => (i === targetIdx ? updatedBlock : b)));
    const summary = computeServerWeeklySummary(week.weekStartIso, nextBlocks);
    const contentHash = computeServerProgramContentHash(week.weekStartIso, nextBlocks);
    txWriteWindow(tx, state, { target: 'main', blocks: nextBlocks, actorUid: access.actorUid, participantProviderIds: [access.actorUid], participantOrgIds: [] });
    return { updated: true as const, programId: docId, blockId, block: updatedBlock, contentHash, summary };
  });
});

/** 3) Tamamlanmamış blokları sonraki haftaya idempotent ve atomik olarak devreder. */
export const carryOverWeeklyProgramBlocks = onCall(CALLABLE_OPTIONS, async (request: CallableRequest<unknown>) => {
  const data = request.data;
  if (!isPlainRecord(data)) throw new HttpsError('invalid-argument', 'INVALID_PAYLOAD');
  const studentUid = cleanTextField(data.studentUid, 128);
  if (!studentUid) throw new HttpsError('invalid-argument', 'INVALID_STUDENT_UID');
  const sourceWeek = resolveServerRollingWindow(data.sourceWeekStartIso);
  const targetWeek = resolveServerRollingWindow(addDaysIsoServer(sourceWeek.weekStartIso, 7));
  const access = await resolveActorProgramAccess(db, request.auth, studentUid);
  if (!access.canManagePlan) throw new HttpsError('permission-denied', 'CARRY_OVER_FORBIDDEN');
  const requestedIds = Array.isArray(data.blockIds) ? new Set(data.blockIds.map((x) => cleanTextField(x, 120)).filter((x): x is string => x !== null)) : null;
  const targetDayStrategy = data.targetDayStrategy === 'start_of_week' ? 'start_of_week' : 'preserve_day';
  const markSource = data.markSourceAsCarriedOver !== false;
  const { authorizedCoachUids, orgIds } = await collectAuthorizedViewerUidsAndOrgIds(db, studentUid);
  const targetDocId = buildDailyProgramDocId(studentUid, targetWeek.weekStartIso);
  const participantProviderIds = [...authorizedCoachUids, access.actorUid];

  return db.runTransaction(async (tx) => {
    const sourceState = await txReadWindow(tx, studentUid, sourceWeek.weekStartIso, access.actorUid);
    const targetState = await txReadWindow(tx, studentUid, targetWeek.weekStartIso, access.actorUid);
    if (!sourceState.exists) throw new HttpsError('not-found', 'SOURCE_WEEKLY_PROGRAM_NOT_FOUND');
    const sourceBlocks = sourceState.mainBlocks;
    const targetExisting = targetState.mainBlocks;
    const alreadyCarriedIds = new Set(targetExisting.filter((b) => b.carriedFromWeekStartIso === sourceWeek.weekStartIso && b.carriedFromBlockId).map((b) => b.carriedFromBlockId!));
    const created: ServerWeeklyProgramBlock[] = [];
    const carriedSourceIds = new Set<string>();
    const skippedLockedIds: string[] = [];
    let skippedAlreadyCarriedCount = 0;

    for (const src of sortServerProgramBlocks(sourceBlocks)) {
      if (src.blockType === 'break' || !DEFAULT_CARRY_STATUSES.has(src.status)) continue;
      if (requestedIds && !requestedIds.has(src.id)) continue;
      if (!access.canLockBlocks && (src.lockedByCoach || src.blockType === 'private_lesson')) { skippedLockedIds.push(src.id); continue; }
      if (alreadyCarriedIds.has(src.id)) { skippedAlreadyCarriedCount += 1; continue; }
      const isPartial = src.status === 'partial';
      const nextMinutes = isPartial ? Math.max(15, Math.min(720, src.plannedMinutes - src.actualMinutes)) : src.plannedMinutes;
      const nextQuestions = isPartial ? Math.max(0, src.targetQuestions - src.completedQuestions) : src.targetQuestions;
      const startMin = parseClockTimeToMinutes(src.startTime);
      const nextEnd = isPartial && startMin !== null && startMin + nextMinutes <= 1439 ? formatMinutesToClockTime(startMin + nextMinutes) : isPartial ? null : src.endTime;
      created.push(sanitizeServerProgramBlock({
        ...src, id: buildDeterministicServerId('blk_co', [targetWeek.weekStartIso, src.id]),
        dayOfWeek: targetDayStrategy === 'start_of_week' ? 1 : src.dayOfWeek,
        endTime: nextEnd, plannedMinutes: nextMinutes, targetQuestions: nextQuestions,
        actualMinutes: 0, completedQuestions: 0, correctCount: null, wrongCount: null, blankCount: null,
        status: 'planned', origin: 'carry_over', studentReflection: null,
        lockedByCoach: access.canLockBlocks ? src.lockedByCoach : false, createdByUid: access.actorUid,
        carriedFromWeekStartIso: sourceWeek.weekStartIso, carriedFromBlockId: src.id,
      }, access.actorUid, created.length));
      carriedSourceIds.add(src.id);
    }

    const mergedTarget = sortServerProgramBlocks([...targetExisting, ...created]);
    if (mergedTarget.length > MAX_BLOCKS_PER_WEEK) throw new HttpsError('invalid-argument', 'MAX_BLOCKS_PER_WEEK_EXCEEDED');
    const targetSummary = computeServerWeeklySummary(targetWeek.weekStartIso, mergedTarget);
    if (created.length > 0) {
      txWriteWindow(tx, targetState, { target: 'main', blocks: mergedTarget, actorUid: access.actorUid, participantProviderIds, participantOrgIds: orgIds });
      if (markSource) {
        const nextSourceBlocks = sourceBlocks.map((b) => (carriedSourceIds.has(b.id) ? { ...b, status: 'carried_over' as const } : b));
        txWriteWindow(tx, sourceState, { target: 'main', blocks: nextSourceBlocks, actorUid: access.actorUid, participantProviderIds, participantOrgIds: orgIds });
      }
      writeProgramAuditLog(tx, { action: 'weekly_program_carried_over', actorUid: access.actorUid, actorRoleId: access.actorRoleId, targetId: targetDocId, details: { studentUid, sourceWeekStartIso: sourceWeek.weekStartIso, targetWeekStartIso: targetWeek.weekStartIso, carriedCount: created.length, skippedAlreadyCarriedCount } });
    }
    return { carried: created.length > 0, sourceWeekStartIso: sourceWeek.weekStartIso, targetWeekStartIso: targetWeek.weekStartIso, targetProgramId: targetDocId, carriedCount: created.length, skippedAlreadyCarriedCount, skippedLockedIds, targetSummary };
  });
});

/** 4) Koç/kurum/sistem haftalık program şablonunu kaydeder veya soft-delete ile arşivler. */
export const saveWeeklyProgramTemplate = onCall(CALLABLE_OPTIONS, async (request: CallableRequest<unknown>) => {
  if (!request.auth?.uid) throw new HttpsError('unauthenticated', 'AUTH_REQUIRED');
  const data = request.data;
  if (!isPlainRecord(data)) throw new HttpsError('invalid-argument', 'INVALID_PAYLOAD');
  const actorUid = request.auth.uid;
  const claims = (request.auth.token ?? {}) as Record<string, unknown>;
  const isSuper = await isSuperAdminActor(db, actorUid, claims);
  const [userSnap, memSnap] = await Promise.all([
    db.collection(USERS_COLLECTION).doc(actorUid).get(),
    db.collection(MEMBERSHIPS_COLLECTION).where('userId', '==', actorUid).limit(20).get(),
  ]);
  const userData = userSnap.data() ?? {};
  const baseRole = cleanTextField(claims.roleId ?? claims.role ?? userData.roleId ?? userData.role, 40) ?? '';
  const activeOrgRoles = new Map<string, string>();
  for (const doc of memSnap.docs) {
    const md = doc.data();
    if (md.isDeleted !== true && md.status === 'active') {
      const [o, r] = [cleanTextField(md.orgId, 128), cleanTextField(md.roleId, 40)];
      if (o && r) activeOrgRoles.set(o, r);
    }
  }
  const hasOrgAdminRole = Array.from(activeOrgRoles.values()).some((r) => r === 'institution_admin' || r === 'exam_coordinator');
  const effectiveRole = isSuper ? 'super_admin' : TEMPLATE_MANAGER_ROLES.has(baseRole) ? baseRole : hasOrgAdminRole ? 'institution_admin' : '';
  if (!effectiveRole) throw new HttpsError('permission-denied', 'TEMPLATE_MANAGE_FORBIDDEN');
  const scope = typeof data.scope === 'string' && TEMPLATE_SCOPES.has(data.scope) ? data.scope : 'personal';
  if (scope === 'system' && !isSuper && effectiveRole !== 'hq_admin') throw new HttpsError('permission-denied', 'SYSTEM_TEMPLATE_FORBIDDEN');
  const claimOrgId = cleanTextField(claims.orgId ?? userData.activeOrgId ?? userData.orgId, 128) ?? Array.from(activeOrgRoles.keys())[0] ?? null;
  if (scope === 'institution' && !isSuper && (!claimOrgId || !['institution_admin', 'exam_coordinator'].includes(activeOrgRoles.get(claimOrgId) ?? ''))) {
    throw new HttpsError('permission-denied', 'INSTITUTION_TEMPLATE_FORBIDDEN');
  }
  const archive = data.archive === true;
  const rawBlocks = Array.isArray(data.blocks) ? data.blocks : [];
  if (!archive && rawBlocks.length > MAX_TEMPLATE_BLOCKS) throw new HttpsError('invalid-argument', 'MAX_TEMPLATE_BLOCKS_EXCEEDED');
  const title = cleanTextField(data.title, 140);
  if (!archive && !title) throw new HttpsError('invalid-argument', 'INVALID_TEMPLATE_TITLE');
  const requestedId = cleanTextField(data.templateId, 120);
  const templateRef = requestedId ? db.collection(PROGRAM_TEMPLATES_COLLECTION).doc(requestedId) : db.collection(PROGRAM_TEMPLATES_COLLECTION).doc();
  const existingSnap = requestedId ? await templateRef.get() : null;
  if (existingSnap?.exists) {
    const prev = existingSnap.data()!;
    const prevOrg = cleanTextField(prev.orgId, 128);
    if (!isSuper && prev.ownerUserId !== actorUid && !(prev.isSharedInOrg === true && prevOrg !== null && ['institution_admin', 'exam_coordinator'].includes(activeOrgRoles.get(prevOrg) ?? ''))) {
      throw new HttpsError('permission-denied', 'TEMPLATE_OWNER_REQUIRED');
    }
  } else if (archive) {
    throw new HttpsError('not-found', 'TEMPLATE_NOT_FOUND');
  }
  if (archive) {
    await templateRef.update({ isDeleted: true, updatedAt: FieldValue.serverTimestamp() });
    return { saved: true as const, templateId: templateRef.id, archived: true, blockCount: 0 };
  }
  const blocks = sortServerProgramBlocks(rawBlocks.map((b, i) => sanitizeServerProgramBlock(b, actorUid, i))).map((b) => ({
    id: b.id, dayOfWeek: b.dayOfWeek, orderIndex: b.orderIndex, blockType: b.blockType, title: b.title,
    levelId: b.levelId, subjectId: b.subjectId, subjectTitle: b.subjectTitle, topicId: b.topicId, topicTitle: b.topicTitle,
    subtopicIds: b.subtopicIds, resourceId: b.resourceId, resourceTitle: b.resourceTitle,
    startTime: b.startTime, endTime: b.endTime, plannedMinutes: b.plannedMinutes, targetQuestions: b.targetQuestions,
    lockedByCoach: b.lockedByCoach, coachNote: b.coachNote,
  }));
  const dayOffsetBlocks = Array.from({ length: 7 }, (_, dayOffset) => ({ dayOffset, tasks: blocks.filter((b) => b.dayOfWeek === dayOffset + 1) })).filter((d) => d.tasks.length > 0);
  await templateRef.set(stripUndefinedDeepServer({
    id: templateRef.id,
    ownerUserId: existingSnap?.exists ? (existingSnap.data()!.ownerUserId as string) : actorUid,
    ownerRoleId: existingSnap?.exists ? (existingSnap.data()!.ownerRoleId as string) : effectiveRole,
    orgId: scope === 'institution' ? claimOrgId : null, title: title!, description: cleanTextField(data.description, 500),
    levelId: cleanTextField(data.levelId, 128), trackId: cleanTextField(data.trackId, 40), dayOffsetBlocks,
    isSharedInOrg: scope === 'institution' || scope === 'system',
    isDeleted: false, updatedAt: FieldValue.serverTimestamp(),
    ...(existingSnap?.exists ? {} : { createdAt: FieldValue.serverTimestamp() }),
  }), { merge: true });
  return { saved: true as const, templateId: templateRef.id, archived: false, blockCount: blocks.length };
});

/** 5) Şablonu hedef öğrencinin haftasına kayıpsız (`replace_planned` veya `merge_append`) uygular. */
export const applyWeeklyProgramTemplate = onCall(CALLABLE_OPTIONS, async (request: CallableRequest<unknown>) => {
  const data = request.data;
  if (!isPlainRecord(data)) throw new HttpsError('invalid-argument', 'INVALID_PAYLOAD');
  const [templateId, studentUid] = [cleanTextField(data.templateId, 120), cleanTextField(data.studentUid, 128)];
  const mode = data.mode === 'replace_planned' || data.mode === 'merge_append' ? data.mode : null;
  if (!templateId || !studentUid || !mode) throw new HttpsError('invalid-argument', 'INVALID_TEMPLATE_APPLY_INPUT');
  const week = resolveServerRollingWindow(data.targetWeekStartIso);
  const access = await resolveActorProgramAccess(db, request.auth, studentUid);
  if (!access.canManagePlan || !access.canLockBlocks) throw new HttpsError('permission-denied', 'TEMPLATE_APPLY_COACH_ONLY');

  const templateSnap = await db.collection(PROGRAM_TEMPLATES_COLLECTION).doc(templateId).get();
  if (!templateSnap.exists || templateSnap.data()?.isDeleted === true) throw new HttpsError('not-found', 'TEMPLATE_NOT_FOUND');
  const tpl = templateSnap.data()!;
  const tplOrg = cleanTextField(tpl.orgId, 128);
  const isSystemTpl = tplOrg === null && tpl.isSharedInOrg === true;
  if (!access.isSuperAdmin && !isSystemTpl && tpl.ownerUserId !== access.actorUid && !(tpl.isSharedInOrg === true && tplOrg !== null && access.actorOrgIds.includes(tplOrg))) {
    throw new HttpsError('permission-denied', 'TEMPLATE_ACCESS_DENIED');
  }
  const tplRawBlocks: unknown[] = [];
  if (Array.isArray(tpl.dayOffsetBlocks)) {
    for (const day of tpl.dayOffsetBlocks) {
      if (!isPlainRecord(day) || !Array.isArray(day.tasks)) continue;
      const offset = clampInt(day.dayOffset, 0, 6, 0);
      for (const task of day.tasks) if (isPlainRecord(task)) tplRawBlocks.push({ ...task, dayOfWeek: offset + 1 });
    }
  }
  const lockOverride = typeof data.lockAppliedBlocks === 'boolean' ? data.lockAppliedBlocks : undefined;
  const { authorizedCoachUids, orgIds } = await collectAuthorizedViewerUidsAndOrgIds(db, studentUid);
  const docId = buildDailyProgramDocId(studentUid, week.weekStartIso);

  return db.runTransaction(async (tx) => {
    const state = await txReadWindow(tx, studentUid, week.weekStartIso, access.actorUid);
    const existing = state.mainBlocks;
    const protectedBlocks = existing.filter((b) => PROTECTED_TEMPLATE_STATUSES.has(b.status));
    const kept = mode === 'replace_planned' ? protectedBlocks : existing;
    const replacedCount = mode === 'replace_planned' ? existing.length - kept.length : 0;
    const added = tplRawBlocks.map((raw, idx) => {
      const cleaned = sanitizeServerProgramBlock(raw, access.actorUid, idx);
      return sanitizeServerProgramBlock({
        ...cleaned, id: buildDeterministicServerId('blk_tpl', [week.weekStartIso, cleaned.id, String(idx)]),
        status: 'planned', origin: 'template', actualMinutes: 0, completedQuestions: 0,
        correctCount: null, wrongCount: null, blankCount: null, studentReflection: null,
        lockedByCoach: lockOverride ?? cleaned.lockedByCoach, createdByUid: access.actorUid,
        carriedFromWeekStartIso: null, carriedFromBlockId: null,
      }, access.actorUid, idx);
    });
    const merged = sortServerProgramBlocks([...kept, ...added]);
    if (merged.length > MAX_BLOCKS_PER_WEEK) throw new HttpsError('invalid-argument', 'MAX_BLOCKS_PER_WEEK_EXCEEDED');
    const summary = computeServerWeeklySummary(week.weekStartIso, merged);
    const contentHash = computeServerProgramContentHash(week.weekStartIso, merged);
    txWriteWindow(tx, state, { target: 'main', blocks: merged, actorUid: access.actorUid, participantProviderIds: [...authorizedCoachUids, access.actorUid], participantOrgIds: orgIds });
    writeProgramAuditLog(tx, { action: 'weekly_program_template_applied', actorUid: access.actorUid, actorRoleId: access.actorRoleId, targetId: docId, details: { studentUid, templateId, weekStartIso: week.weekStartIso, mode, addedCount: added.length, replacedCount, preservedCompletedCount: protectedBlocks.length } });
    return { applied: true as const, programId: docId, weekStartIso: week.weekStartIso, addedCount: added.length, replacedCount, preservedCompletedCount: protectedBlocks.length, contentHash, summary };
  });
});
