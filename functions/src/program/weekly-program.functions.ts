// FILE: functions/src/program/weekly-program.functions.ts
import type { DocumentData, DocumentReference, Transaction } from 'firebase-admin/firestore';
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { isSuperAdminClaims } from '../auth/staff-permissions.js';
import { db, FieldValue } from '../infra/firebase-admin.js';
import { buildTtlTimestamp } from '../utils/link-guards.js';
import {
  AUDIT_LOGS_COLLECTION, buildDeterministicServerId, buildServerWeeklyProgramDocId, clampInt, cleanTextField,
  collectAuthorizedViewerUidsAndOrgIds, computeServerProgramContentHash, computeServerWeeklySummary,
  enforceBlockMutationGuard, formatMinutesToClockTime, isPlainRecord, MAX_BLOCKS_PER_WEEK, MAX_TEMPLATE_BLOCKS,
  MEMBERSHIPS_COLLECTION, nullableClampInt, parseClockTimeToMinutes, resolveActorProgramAccess,
  resolveServerIstanbulWeek, sanitizeServerProgramBlock, shiftServerIstanbulWeek, sortServerProgramBlocks,
  stripUndefinedDeepServer, USERS_COLLECTION, WEEKLY_PROGRAM_TEMPLATES_COLLECTION, WEEKLY_PROGRAMS_COLLECTION,
  type ServerIstanbulWeekDescriptor, type ServerProgramAccessContext, type ServerProgramBlockStatus,
  type ServerWeeklyProgramBlock, type ServerWeeklyProgramSummary,
} from './weekly-program-server-helpers.js';

const CALLABLE_OPTIONS = { region: 'europe-west1' as const, maxInstances: 20 } as const;
const ALLOWED_EXECUTION_STATUSES = new Set<ServerProgramBlockStatus>(['planned', 'in_progress', 'completed', 'partial', 'missed']);
const DEFAULT_CARRY_STATUSES = new Set<ServerProgramBlockStatus>(['planned', 'partial', 'missed']);
const PROTECTED_TEMPLATE_STATUSES = new Set<ServerProgramBlockStatus>(['completed', 'partial', 'in_progress']);
const TEMPLATE_MANAGER_ROLES = new Set(['coach', 'institution_admin', 'exam_coordinator', 'hq_admin', 'super_admin']);
const EXAM_CATEGORIES = new Set(['YKS', 'LGS', 'KPSS', 'SCHOOL', 'OTHER']);
const TEMPLATE_SCOPES = new Set(['personal', 'institution', 'system']);

function parseExistingBlocks(docData: DocumentData | undefined, fallbackUid: string): ServerWeeklyProgramBlock[] {
  if (!docData || !Array.isArray(docData.blocks)) return [];
  const out: ServerWeeklyProgramBlock[] = [];
  for (let i = 0; i < docData.blocks.length; i += 1) {
    try { out.push(sanitizeServerProgramBlock(docData.blocks[i], fallbackUid, i)); } catch { /* skip malformed legacy row */ }
  }
  return out;
}

function writeProgramDoc(
  tx: Transaction, docRef: DocumentReference, exists: boolean,
  p: { docId: string; studentUid: string; week: ServerIstanbulWeekDescriptor; blocks: ServerWeeklyProgramBlock[]; summary: ServerWeeklyProgramSummary; contentHash: string; coachWeeklyGoalNote: string | null; authorizedViewerUids: string[]; orgIds: string[]; access: ServerProgramAccessContext }
): void {
  tx.set(docRef, stripUndefinedDeepServer({
    id: p.docId, studentUid: p.studentUid, weekStartIso: p.week.weekStartIso, weekEndIso: p.week.weekEndIso, isoWeekKey: p.week.isoWeekKey,
    blocks: p.blocks, summary: p.summary, contentHash: p.contentHash, coachWeeklyGoalNote: p.coachWeeklyGoalNote,
    authorizedViewerUids: p.authorizedViewerUids, orgIds: p.orgIds, isDeleted: false,
    lastUpdatedByUid: p.access.actorUid, lastUpdatedByRoleId: p.access.actorRoleId,
    updatedAt: FieldValue.serverTimestamp(), ...(exists ? {} : { createdAt: FieldValue.serverTimestamp() }),
  }), { merge: true });
}

function writeProgramAuditLog(
  tx: Transaction,
  payload: { action: string; actorUid: string; actorRoleId: string; targetId: string; details: Record<string, unknown> }
): void {
  const ref = db.collection(AUDIT_LOGS_COLLECTION).doc();
  tx.set(ref, stripUndefinedDeepServer({
    id: ref.id, action: payload.action, actorUid: payload.actorUid, actorRoleId: payload.actorRoleId,
    targetCollection: WEEKLY_PROGRAMS_COLLECTION, targetId: payload.targetId, details: payload.details,
    createdAt: FieldValue.serverTimestamp(), expiresAt: buildTtlTimestamp(180),
  }));
}

/** 1) Haftalık programı Zero-Trust rol/kilit korumasıyla kaydeder. */
export const saveWeeklyProgram = onCall(CALLABLE_OPTIONS, async (request: CallableRequest<unknown>) => {
  const data = request.data;
  if (!isPlainRecord(data)) throw new HttpsError('invalid-argument', 'INVALID_PAYLOAD');
  const studentUid = cleanTextField(data.studentUid, 128);
  if (!studentUid) throw new HttpsError('invalid-argument', 'INVALID_STUDENT_UID');
  if (!Array.isArray(data.blocks)) throw new HttpsError('invalid-argument', 'INVALID_BLOCKS');
  if (data.blocks.length > MAX_BLOCKS_PER_WEEK) throw new HttpsError('invalid-argument', 'MAX_BLOCKS_PER_WEEK_EXCEEDED');
  const week = resolveServerIstanbulWeek(data.weekStartIso);
  const access = await resolveActorProgramAccess(db, request.auth, studentUid);
  if (!access.canManagePlan && !access.canManageOwnPrivateLessonsOnly) {
    throw new HttpsError('permission-denied', access.roleKind === 'parent' ? 'PARENT_READ_ONLY' : 'WEEKLY_PROGRAM_WRITE_DENIED');
  }
  const incomingBlocks = data.blocks.map((item, idx) => sanitizeServerProgramBlock(item, access.actorUid, idx));
  const expectedContentHash = cleanTextField(data.expectedContentHash, 128);
  const hasGoalNoteField = Object.prototype.hasOwnProperty.call(data, 'coachWeeklyGoalNote');
  const incomingGoalNote = cleanTextField(data.coachWeeklyGoalNote, 600);
  const { authorizedViewerUids, orgIds } = await collectAuthorizedViewerUidsAndOrgIds(db, studentUid);
  const docId = buildServerWeeklyProgramDocId(studentUid, week.weekStartIso);
  const docRef = db.collection(WEEKLY_PROGRAMS_COLLECTION).doc(docId);

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(docRef);
    const existingData = snap.exists ? snap.data() : undefined;
    if (expectedContentHash && existingData && typeof existingData.contentHash === 'string' && existingData.contentHash !== expectedContentHash) {
      throw new HttpsError('aborted', 'WEEKLY_PROGRAM_CONCURRENT_MODIFICATION');
    }
    const guardedBlocks = enforceBlockMutationGuard({ access, existingBlocks: parseExistingBlocks(existingData, access.actorUid), incomingBlocks, actorUid: access.actorUid });
    const summary = computeServerWeeklySummary(week.weekStartIso, guardedBlocks);
    const contentHash = computeServerProgramContentHash(week.weekStartIso, guardedBlocks);
    const coachWeeklyGoalNote = access.canWriteCoachNotes && hasGoalNoteField ? incomingGoalNote : (cleanTextField(existingData?.coachWeeklyGoalNote, 600) ?? null);
    writeProgramDoc(tx, docRef, snap.exists, { docId, studentUid, week, blocks: guardedBlocks, summary, contentHash, coachWeeklyGoalNote, authorizedViewerUids, orgIds, access });
    writeProgramAuditLog(tx, { action: 'weekly_program_saved', actorUid: access.actorUid, actorRoleId: access.actorRoleId, targetId: docId, details: { studentUid, weekStartIso: week.weekStartIso, blockCount: guardedBlocks.length, conflictCount: summary.conflictCount } });
    return { saved: true as const, programId: docId, weekStartIso: week.weekStartIso, isoWeekKey: week.isoWeekKey, contentHash, summary, blockCount: guardedBlocks.length };
  });
});

/** 2) Tek bloğun yalnızca yürütme (tamamlanma, süre, soru, yansıma) alanlarını atomik günceller. */
export const logProgramBlockExecution = onCall(CALLABLE_OPTIONS, async (request: CallableRequest<unknown>) => {
  const data = request.data;
  if (!isPlainRecord(data)) throw new HttpsError('invalid-argument', 'INVALID_PAYLOAD');
  const [studentUid, blockId] = [cleanTextField(data.studentUid, 128), cleanTextField(data.blockId, 120)];
  if (!studentUid || !blockId) throw new HttpsError('invalid-argument', 'INVALID_EXECUTION_INPUT');
  const status = typeof data.status === 'string' && ALLOWED_EXECUTION_STATUSES.has(data.status as ServerProgramBlockStatus) ? (data.status as ServerProgramBlockStatus) : null;
  if (!status) throw new HttpsError('invalid-argument', 'INVALID_BLOCK_STATUS');
  const week = resolveServerIstanbulWeek(data.weekStartIso);
  const access = await resolveActorProgramAccess(db, request.auth, studentUid);
  if (!access.canLogExecution) throw new HttpsError('permission-denied', 'EXECUTION_LOG_FORBIDDEN');
  const docId = buildServerWeeklyProgramDocId(studentUid, week.weekStartIso);
  const docRef = db.collection(WEEKLY_PROGRAMS_COLLECTION).doc(docId);

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(docRef);
    if (!snap.exists || snap.data()?.isDeleted === true) throw new HttpsError('not-found', 'WEEKLY_PROGRAM_NOT_FOUND');
    const blocks = parseExistingBlocks(snap.data(), access.actorUid);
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
    tx.update(docRef, stripUndefinedDeepServer({
      blocks: nextBlocks, summary, contentHash, lastUpdatedByUid: access.actorUid, lastUpdatedByRoleId: access.actorRoleId,
      lastExecutionLoggedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
    }));
    return { updated: true as const, programId: docId, blockId, block: updatedBlock, contentHash, summary };
  });
});

/** 3) Tamamlanmamış blokları sonraki haftaya idempotent ve atomik olarak devreder. */
export const carryOverWeeklyProgramBlocks = onCall(CALLABLE_OPTIONS, async (request: CallableRequest<unknown>) => {
  const data = request.data;
  if (!isPlainRecord(data)) throw new HttpsError('invalid-argument', 'INVALID_PAYLOAD');
  const studentUid = cleanTextField(data.studentUid, 128);
  if (!studentUid) throw new HttpsError('invalid-argument', 'INVALID_STUDENT_UID');
  const sourceWeek = resolveServerIstanbulWeek(data.sourceWeekStartIso);
  const targetWeek = shiftServerIstanbulWeek(sourceWeek.weekStartIso, 1);
  const access = await resolveActorProgramAccess(db, request.auth, studentUid);
  if (!access.canManagePlan) throw new HttpsError('permission-denied', 'CARRY_OVER_FORBIDDEN');
  const requestedIds = Array.isArray(data.blockIds) ? new Set(data.blockIds.map((x) => cleanTextField(x, 120)).filter((x): x is string => x !== null)) : null;
  const targetDayStrategy = data.targetDayStrategy === 'start_of_week' ? 'start_of_week' : 'preserve_day';
  const markSource = data.markSourceAsCarriedOver !== false;
  const { authorizedViewerUids, orgIds } = await collectAuthorizedViewerUidsAndOrgIds(db, studentUid);
  const [sourceDocId, targetDocId] = [buildServerWeeklyProgramDocId(studentUid, sourceWeek.weekStartIso), buildServerWeeklyProgramDocId(studentUid, targetWeek.weekStartIso)];
  const [sourceRef, targetRef] = [db.collection(WEEKLY_PROGRAMS_COLLECTION).doc(sourceDocId), db.collection(WEEKLY_PROGRAMS_COLLECTION).doc(targetDocId)];

  return db.runTransaction(async (tx) => {
    const [sourceSnap, targetSnap] = await Promise.all([tx.get(sourceRef), tx.get(targetRef)]);
    if (!sourceSnap.exists || sourceSnap.data()?.isDeleted === true) throw new HttpsError('not-found', 'SOURCE_WEEKLY_PROGRAM_NOT_FOUND');
    const sourceBlocks = parseExistingBlocks(sourceSnap.data(), access.actorUid);
    const targetExisting = parseExistingBlocks(targetSnap.exists ? targetSnap.data() : undefined, access.actorUid);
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
      writeProgramDoc(tx, targetRef, targetSnap.exists, {
        docId: targetDocId, studentUid, week: targetWeek, blocks: mergedTarget, summary: targetSummary,
        contentHash: computeServerProgramContentHash(targetWeek.weekStartIso, mergedTarget),
        coachWeeklyGoalNote: cleanTextField(targetSnap.data()?.coachWeeklyGoalNote, 600) ?? null, authorizedViewerUids, orgIds, access,
      });
      if (markSource) {
        const nextSourceBlocks = sourceBlocks.map((b) => (carriedSourceIds.has(b.id) ? { ...b, status: 'carried_over' as const } : b));
        tx.update(sourceRef, stripUndefinedDeepServer({
          blocks: nextSourceBlocks, summary: computeServerWeeklySummary(sourceWeek.weekStartIso, nextSourceBlocks),
          contentHash: computeServerProgramContentHash(sourceWeek.weekStartIso, nextSourceBlocks),
          authorizedViewerUids, orgIds, lastUpdatedByUid: access.actorUid, lastUpdatedByRoleId: access.actorRoleId, updatedAt: FieldValue.serverTimestamp(),
        }));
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
  const isSuper = claims.isSuperAdmin === true || claims.roleId === 'super_admin' || isSuperAdminClaims(claims);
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
  const templateRef = requestedId ? db.collection(WEEKLY_PROGRAM_TEMPLATES_COLLECTION).doc(requestedId) : db.collection(WEEKLY_PROGRAM_TEMPLATES_COLLECTION).doc();
  const existingSnap = requestedId ? await templateRef.get() : null;
  if (existingSnap?.exists) {
    const prev = existingSnap.data()!;
    const prevOrg = cleanTextField(prev.orgId, 128);
    if (!isSuper && prev.ownerUid !== actorUid && !(prev.scope === 'institution' && prevOrg !== null && ['institution_admin', 'exam_coordinator'].includes(activeOrgRoles.get(prevOrg) ?? ''))) {
      throw new HttpsError('permission-denied', 'TEMPLATE_OWNER_REQUIRED');
    }
  } else if (archive) {
    throw new HttpsError('not-found', 'TEMPLATE_NOT_FOUND');
  }
  if (archive) {
    await templateRef.update({ isDeleted: true, archivedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), updatedByUid: actorUid });
    return { saved: true as const, templateId: templateRef.id, archived: true, blockCount: 0 };
  }
  const blocks = sortServerProgramBlocks(rawBlocks.map((b, i) => sanitizeServerProgramBlock(b, actorUid, i))).map((b) => ({
    id: b.id, dayOfWeek: b.dayOfWeek, orderIndex: b.orderIndex, blockType: b.blockType, title: b.title,
    levelId: b.levelId, subjectId: b.subjectId, subjectTitle: b.subjectTitle, topicId: b.topicId, topicTitle: b.topicTitle,
    subtopicIds: b.subtopicIds, resourceId: b.resourceId, resourceTitle: b.resourceTitle,
    startTime: b.startTime, endTime: b.endTime, plannedMinutes: b.plannedMinutes, targetQuestions: b.targetQuestions,
    lockedByCoach: b.lockedByCoach, coachNote: b.coachNote,
  }));
  const nonBreak = blocks.filter((b) => b.blockType !== 'break');
  const examCategory = typeof data.examCategory === 'string' && EXAM_CATEGORIES.has(data.examCategory) ? data.examCategory : 'YKS';
  const tags = Array.isArray(data.tags) ? Array.from(new Set(data.tags.map((x) => cleanTextField(x, 40)).filter((x): x is string => x !== null))).slice(0, 15) : [];
  await templateRef.set(stripUndefinedDeepServer({
    id: templateRef.id, ownerUid: existingSnap?.exists ? (existingSnap.data()!.ownerUid as string) : actorUid,
    orgId: scope === 'institution' ? claimOrgId : null, scope, title: title!, description: cleanTextField(data.description, 500),
    examCategory, trackId: cleanTextField(data.trackId, 40), tags, blocks, blockCount: blocks.length,
    totalPlannedMinutes: nonBreak.reduce((a, b) => a + b.plannedMinutes, 0),
    totalTargetQuestions: nonBreak.reduce((a, b) => a + b.targetQuestions, 0),
    isDeleted: false, updatedByUid: actorUid, updatedAt: FieldValue.serverTimestamp(),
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
  const week = resolveServerIstanbulWeek(data.targetWeekStartIso);
  const access = await resolveActorProgramAccess(db, request.auth, studentUid);
  if (!access.canManagePlan || !access.canLockBlocks) throw new HttpsError('permission-denied', 'TEMPLATE_APPLY_COACH_ONLY');

  const templateSnap = await db.collection(WEEKLY_PROGRAM_TEMPLATES_COLLECTION).doc(templateId).get();
  if (!templateSnap.exists || templateSnap.data()?.isDeleted === true) throw new HttpsError('not-found', 'TEMPLATE_NOT_FOUND');
  const tpl = templateSnap.data()!;
  const tplOrg = cleanTextField(tpl.orgId, 128);
  if (!access.isSuperAdmin && tpl.scope !== 'system' && tpl.ownerUid !== access.actorUid && !(tpl.scope === 'institution' && tplOrg !== null && access.actorOrgIds.includes(tplOrg))) {
    throw new HttpsError('permission-denied', 'TEMPLATE_ACCESS_DENIED');
  }
  const tplRawBlocks = Array.isArray(tpl.blocks) ? tpl.blocks : [];
  const lockOverride = typeof data.lockAppliedBlocks === 'boolean' ? data.lockAppliedBlocks : undefined;
  const { authorizedViewerUids, orgIds } = await collectAuthorizedViewerUidsAndOrgIds(db, studentUid);
  const docId = buildServerWeeklyProgramDocId(studentUid, week.weekStartIso);
  const docRef = db.collection(WEEKLY_PROGRAMS_COLLECTION).doc(docId);

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(docRef);
    const existing = parseExistingBlocks(snap.exists ? snap.data() : undefined, access.actorUid);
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
    writeProgramDoc(tx, docRef, snap.exists, {
      docId, studentUid, week, blocks: merged, summary, contentHash,
      coachWeeklyGoalNote: cleanTextField(snap.data()?.coachWeeklyGoalNote, 600) ?? null, authorizedViewerUids, orgIds, access,
    });
    writeProgramAuditLog(tx, { action: 'weekly_program_template_applied', actorUid: access.actorUid, actorRoleId: access.actorRoleId, targetId: docId, details: { studentUid, templateId, weekStartIso: week.weekStartIso, mode, addedCount: added.length, replacedCount, preservedCompletedCount: protectedBlocks.length } });
    return { applied: true as const, programId: docId, weekStartIso: week.weekStartIso, addedCount: added.length, replacedCount, preservedCompletedCount: protectedBlocks.length, contentHash, summary };
  });
});
