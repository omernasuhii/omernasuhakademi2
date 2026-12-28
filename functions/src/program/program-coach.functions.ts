// FILE: functions/src/program/program-coach.functions.ts
import type { DocumentData, DocumentReference, Transaction } from 'firebase-admin/firestore';
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { db, FieldValue } from '../infra/firebase-admin.js';
import { buildTtlTimestamp } from '../utils/link-guards.js';
import {
  addDaysIsoServer, AUDIT_LOGS_COLLECTION, buildDeterministicServerId, buildServerWeeklyProgramDocId,
  cleanTextField, collectAuthorizedViewerUidsAndOrgIds, computeServerProgramContentHash,
  computeServerWeeklySummary, getServerDayOfWeekFromIsoDate, isPlainRecord, MAX_BLOCKS_PER_WEEK,
  resolveActorProgramAccess, resolveServerIstanbulWeek, sanitizeServerProgramBlock,
  sortServerProgramBlocks, stripUndefinedDeepServer, WEEKLY_PROGRAMS_COLLECTION,
  type ServerIstanbulWeekDescriptor, type ServerProgramAccessContext, type ServerProgramBlockStatus,
  type ServerWeeklyProgramBlock, type ServerWeeklyProgramSummary,
} from './weekly-program-server-helpers.js';

const CALLABLE_OPTIONS = { region: 'europe-west1' as const, maxInstances: 20 } as const;
const COACH_DRAFTS_SUBCOLLECTION = 'coach_drafts' as const;
const CURRENT_DRAFT_DOC_ID = 'current' as const;
const NOTIFICATIONS_COLLECTION = 'notifications' as const;
const SPACED_REPETITION_OFFSETS_DAYS = [1, 3, 7, 14, 30] as const;
const ACTIVE_EXECUTION_STATUSES = new Set<ServerProgramBlockStatus>(['completed', 'partial', 'in_progress', 'awaiting_result']);

interface AuthLists { authorizedViewerUids: string[]; authorizedCoachUids: string[]; orgIds: string[]; }
interface ProgramWriteTarget { programId: string; programRef: DocumentReference; draftRef: DocumentReference; authLists: AuthLists; }

async function assertCoachOrSuperAdminProgramAccess(auth: CallableRequest<unknown>['auth'], targetStudentUid: string): Promise<ServerProgramAccessContext> {
  const access = await resolveActorProgramAccess(db, auth, targetStudentUid);
  if ((access.roleKind !== 'coach' && access.roleKind !== 'super_admin') || !access.canManagePlan || !access.canLockBlocks) throw new HttpsError('permission-denied', 'COACH_PROGRAM_AUTHORITY_REQUIRED');
  return access;
}

async function resolveProgramWriteTarget(studentUid: string, weekStartIso: string, access: ServerProgramAccessContext): Promise<ProgramWriteTarget> {
  const raw = await collectAuthorizedViewerUidsAndOrgIds(db, studentUid);
  const coachSet = new Set(raw.authorizedCoachUids);
  if (access.roleKind === 'coach') coachSet.add(access.actorUid);
  const programId = buildServerWeeklyProgramDocId(studentUid, weekStartIso);
  const programRef = db.collection(WEEKLY_PROGRAMS_COLLECTION).doc(programId);
  return { programId, programRef, draftRef: programRef.collection(COACH_DRAFTS_SUBCOLLECTION).doc(CURRENT_DRAFT_DOC_ID), authLists: { ...raw, authorizedCoachUids: Array.from(coachSet).sort() } };
}

function parseBlocksSafe(docData: DocumentData | undefined, fallbackUid: string): ServerWeeklyProgramBlock[] {
  if (!docData || !Array.isArray(docData.blocks)) return [];
  const out: ServerWeeklyProgramBlock[] = [];
  for (let i = 0; i < docData.blocks.length; i += 1) { try { out.push(sanitizeServerProgramBlock(docData.blocks[i], fallbackUid, i)); } catch { /* skip malformed legacy row */ } }
  return out;
}

function writeCoachProgramAuditLog(
  tx: Transaction, action: string, access: ServerProgramAccessContext, targetId: string, details: Record<string, unknown>
): void {
  const ref = db.collection(AUDIT_LOGS_COLLECTION).doc();
  tx.set(ref, stripUndefinedDeepServer({
    id: ref.id, action, actorUid: access.actorUid, actorRoleId: access.actorRoleId,
    targetCollection: WEEKLY_PROGRAMS_COLLECTION, targetId, details,
    createdAt: FieldValue.serverTimestamp(), expiresAt: buildTtlTimestamp(180),
  }));
}

function writeCoachDraftDoc(
  tx: Transaction, draftRef: DocumentReference, exists: boolean,
  p: { programId: string; studentUid: string; week: ServerIstanbulWeekDescriptor; blocks: ServerWeeklyProgramBlock[]; summary: ServerWeeklyProgramSummary; contentHash: string; coachWeeklyGoalNote: string | null; authorizedCoachUids: string[]; actorUid: string; isActiveDraft: boolean }
): void {
  tx.set(draftRef, stripUndefinedDeepServer({
    id: CURRENT_DRAFT_DOC_ID, programId: p.programId, studentUid: p.studentUid,
    weekStartIso: p.week.weekStartIso, weekEndIso: p.week.weekEndIso, isoWeekKey: p.week.isoWeekKey,
    blocks: p.blocks, summary: p.summary, contentHash: p.contentHash, coachWeeklyGoalNote: p.coachWeeklyGoalNote,
    authorizedCoachUids: p.authorizedCoachUids, isActiveDraft: p.isActiveDraft, isDeleted: false,
    updatedByUid: p.actorUid, updatedAt: FieldValue.serverTimestamp(),
    ...(p.isActiveDraft ? {} : { lastPublishedAt: FieldValue.serverTimestamp() }),
    ...(exists ? {} : { createdAt: FieldValue.serverTimestamp() }),
  }), { merge: true });
}

function writeMainDraftIsolationMeta(
  tx: Transaction, programRef: DocumentReference, progExists: boolean, progData: DocumentData | undefined,
  p: { programId: string; studentUid: string; week: ServerIstanbulWeekDescriptor; draftBlockCount: number; authLists: AuthLists; actorUid: string }
): 'draft' | 'published' {
  const isDraftOnlyMain = !progExists || progData?.publishState === 'draft';
  const common = {
    hasPendingDraftRevision: true, draftBlockCount: p.draftBlockCount,
    draftUpdatedAt: FieldValue.serverTimestamp(), draftUpdatedByUid: p.actorUid,
    authorizedViewerUids: p.authLists.authorizedViewerUids, authorizedCoachUids: p.authLists.authorizedCoachUids, orgIds: p.authLists.orgIds,
    updatedAt: FieldValue.serverTimestamp(),
  };
  if (isDraftOnlyMain) {
    tx.set(programRef, stripUndefinedDeepServer({
      id: p.programId, studentUid: p.studentUid, weekStartIso: p.week.weekStartIso, weekEndIso: p.week.weekEndIso, isoWeekKey: p.week.isoWeekKey,
      publishState: 'draft', blocks: [], isDeleted: false, ...common, ...(progExists ? {} : { createdAt: FieldValue.serverTimestamp() }),
    }), { merge: true });
    return 'draft';
  }
  tx.set(programRef, stripUndefinedDeepServer({ publishState: 'published', ...common }), { merge: true });
  return 'published';
}

function writePublishedProgramDoc(
  tx: Transaction, programRef: DocumentReference, progExists: boolean,
  p: { programId: string; studentUid: string; week: ServerIstanbulWeekDescriptor; blocks: ServerWeeklyProgramBlock[]; summary: ServerWeeklyProgramSummary; contentHash: string; coachWeeklyGoalNote: string | null; authLists: AuthLists; access: ServerProgramAccessContext }
): void {
  tx.set(programRef, stripUndefinedDeepServer({
    id: p.programId, studentUid: p.studentUid, weekStartIso: p.week.weekStartIso, weekEndIso: p.week.weekEndIso, isoWeekKey: p.week.isoWeekKey,
    publishState: 'published', hasPendingDraftRevision: false, draftBlockCount: p.blocks.length,
    blocks: p.blocks, summary: p.summary, contentHash: p.contentHash, coachWeeklyGoalNote: p.coachWeeklyGoalNote,
    authorizedViewerUids: p.authLists.authorizedViewerUids, authorizedCoachUids: p.authLists.authorizedCoachUids, orgIds: p.authLists.orgIds,
    isDeleted: false, publishedAt: FieldValue.serverTimestamp(), publishedByUid: p.access.actorUid,
    publishVersion: FieldValue.increment(1), lastUpdatedByUid: p.access.actorUid, lastUpdatedByRoleId: p.access.actorRoleId,
    updatedAt: FieldValue.serverTimestamp(), ...(progExists ? {} : { createdAt: FieldValue.serverTimestamp() }),
  }), { merge: true });
}

/** Yeniden yayınlamada öğrencinin canlı yürütme verilerini %100 koruyarak plan alanlarını günceller. */
export function preserveLiveStudentExecutionOnPublish(
  liveBlocks: readonly ServerWeeklyProgramBlock[], incomingBlocks: readonly ServerWeeklyProgramBlock[]
): { blocks: ServerWeeklyProgramBlock[]; preservedStudentExecutionCount: number } {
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
  return { blocks: sortServerProgramBlocks(merged), preservedStudentExecutionCount: preservedCount };
}

function buildSpacedRepetitionBucketsForPublish(
  weekStartIso: string, blocks: readonly ServerWeeklyProgramBlock[], actorUid: string
): { sameWeekBlocks: ServerWeeklyProgramBlock[]; futureWeekBuckets: Map<string, ServerWeeklyProgramBlock[]> } {
  const sameWeekBlocks: ServerWeeklyProgramBlock[] = [];
  const futureWeekBuckets = new Map<string, ServerWeeklyProgramBlock[]>();
  for (const src of blocks) {
    if (!src.spacedRepetitionEnabled || src.blockType === 'break') continue;
    const sourceDateIso = addDaysIsoServer(weekStartIso, src.dayOfWeek - 1);
    const reviewMinutes = Math.max(15, Math.min(45, Math.round(src.plannedMinutes * 0.4)));
    const baseTitle = src.topicTitle ?? src.title;
    for (const offset of SPACED_REPETITION_OFFSETS_DAYS) {
      const targetDateIso = addDaysIsoServer(sourceDateIso, offset);
      const targetWeek = resolveServerIstanbulWeek(targetDateIso);
      const reviewBlock = sanitizeServerProgramBlock({
        id: buildDeterministicServerId('blk_sr', [src.id, `d${offset}`]),
        dayOfWeek: getServerDayOfWeekFromIsoDate(targetDateIso), orderIndex: 100 + offset,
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
      if (targetWeek.weekStartIso === weekStartIso) sameWeekBlocks.push(reviewBlock);
      else futureWeekBuckets.set(targetWeek.weekStartIso, [...(futureWeekBuckets.get(targetWeek.weekStartIso) ?? []), reviewBlock]);
    }
  }
  return { sameWeekBlocks, futureWeekBuckets };
}

function mergeIdempotentSrBlocks(existing: readonly ServerWeeklyProgramBlock[], candidates: readonly ServerWeeklyProgramBlock[]): { merged: ServerWeeklyProgramBlock[]; createdCount: number } {
  const result = [...existing];
  let createdCount = 0;
  for (const cand of candidates) {
    if (result.length >= MAX_BLOCKS_PER_WEEK) break;
    const dup = result.some((b) => b.id === cand.id || (b.spacedRepetitionSourceBlockId !== null && b.spacedRepetitionSourceBlockId === cand.spacedRepetitionSourceBlockId && b.spacedRepetitionOffsetDays === cand.spacedRepetitionOffsetDays));
    if (!dup) { result.push(cand); createdCount += 1; }
  }
  return { merged: sortServerProgramBlocks(result), createdCount };
}

/** 1) Koç taslağını `coach_drafts/current` altına izole ederek kaydeder (öğrenciye sızdırmaz). */
export const saveWeeklyProgramDraft = onCall(CALLABLE_OPTIONS, async (request: CallableRequest<unknown>) => {
  const data = request.data;
  if (!isPlainRecord(data)) throw new HttpsError('invalid-argument', 'INVALID_PAYLOAD');
  const studentUid = cleanTextField(data.studentUid, 128);
  if (!studentUid) throw new HttpsError('invalid-argument', 'INVALID_STUDENT_UID');
  if (!Array.isArray(data.blocks)) throw new HttpsError('invalid-argument', 'INVALID_BLOCKS');
  if (data.blocks.length > MAX_BLOCKS_PER_WEEK) throw new HttpsError('invalid-argument', 'MAX_BLOCKS_PER_WEEK_EXCEEDED');

  const week = resolveServerIstanbulWeek(data.weekStartIso);
  const access = await assertCoachOrSuperAdminProgramAccess(request.auth, studentUid);
  const blocks = sortServerProgramBlocks(data.blocks.map((item, idx) => sanitizeServerProgramBlock(item, access.actorUid, idx)));
  const draftSummary = computeServerWeeklySummary(week.weekStartIso, blocks);
  const draftContentHash = computeServerProgramContentHash(week.weekStartIso, blocks);
  const expectedHash = cleanTextField(data.expectedDraftContentHash, 128);
  const hasGoalField = Object.prototype.hasOwnProperty.call(data, 'coachWeeklyGoalNote');
  const incomingGoalNote = cleanTextField(data.coachWeeklyGoalNote, 600);
  const target = await resolveProgramWriteTarget(studentUid, week.weekStartIso, access);

  return db.runTransaction(async (tx) => {
    const [progSnap, draftSnap] = await Promise.all([tx.get(target.programRef), tx.get(target.draftRef)]);
    const [progData, draftData] = [progSnap.exists ? progSnap.data() : undefined, draftSnap.exists ? draftSnap.data() : undefined];
    if (expectedHash && draftData && typeof draftData.contentHash === 'string' && draftData.contentHash !== expectedHash) {
      throw new HttpsError('aborted', 'WEEKLY_DRAFT_CONCURRENT_MODIFICATION');
    }
    const coachWeeklyGoalNote = hasGoalField ? incomingGoalNote : (cleanTextField(draftData?.coachWeeklyGoalNote ?? progData?.coachWeeklyGoalNote, 600) ?? null);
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
      saved: true as const, programId: target.programId, weekStartIso: week.weekStartIso, isoWeekKey: week.isoWeekKey,
      publishState, hasPendingDraftRevision: true as const, draftContentHash, draftSummary, blockCount: blocks.length,
    };
  });
});

/** 2) Koç taslağını yayına alır, öğrenci yürütme verisini korur ve 1-3-7-14-30 Aralıklı Tekrar dağıtır. */
export const publishWeeklyProgram = onCall(CALLABLE_OPTIONS, async (request: CallableRequest<unknown>) => {
  const data = request.data;
  if (!isPlainRecord(data)) throw new HttpsError('invalid-argument', 'INVALID_PAYLOAD');
  const studentUid = cleanTextField(data.studentUid, 128);
  if (!studentUid) throw new HttpsError('invalid-argument', 'INVALID_STUDENT_UID');
  const week = resolveServerIstanbulWeek(data.weekStartIso);
  const access = await assertCoachOrSuperAdminProgramAccess(request.auth, studentUid);

  const hasExplicitBlocks = Array.isArray(data.blocks);
  if (hasExplicitBlocks && (data.blocks as unknown[]).length > MAX_BLOCKS_PER_WEEK) throw new HttpsError('invalid-argument', 'MAX_BLOCKS_PER_WEEK_EXCEEDED');
  const explicitBlocks = hasExplicitBlocks ? (data.blocks as unknown[]).map((item, idx) => sanitizeServerProgramBlock(item, access.actorUid, idx)) : null;
  const [applySr, notifyStudent] = [data.applySpacedRepetition !== false, data.notifyStudent !== false];
  const hasGoalField = Object.prototype.hasOwnProperty.call(data, 'coachWeeklyGoalNote');
  const incomingGoalNote = cleanTextField(data.coachWeeklyGoalNote, 600);
  const target = await resolveProgramWriteTarget(studentUid, week.weekStartIso, access);

  let futureWeekBuckets = new Map<string, ServerWeeklyProgramBlock[]>();
  const mainResult = await db.runTransaction(async (tx) => {
    const [progSnap, draftSnap] = await Promise.all([tx.get(target.programRef), tx.get(target.draftRef)]);
    const [progData, draftData] = [progSnap.exists ? progSnap.data() : undefined, draftSnap.exists ? draftSnap.data() : undefined];
    const sourceBlocks = explicitBlocks ?? (draftSnap.exists ? parseBlocksSafe(draftData, access.actorUid) : null);
    if (sourceBlocks === null) throw new HttpsError('failed-precondition', 'NO_DRAFT_TO_PUBLISH');

    const isAlreadyPublished = progSnap.exists && progData?.publishState !== 'draft';
    const { blocks: guardedBlocks, preservedStudentExecutionCount } = isAlreadyPublished
      ? preserveLiveStudentExecutionOnPublish(parseBlocksSafe(progData, access.actorUid), sourceBlocks)
      : { blocks: sortServerProgramBlocks(sourceBlocks), preservedStudentExecutionCount: 0 };

    let publishedBlocks = guardedBlocks;
    let sameWeekSrCreated = 0;
    if (applySr) {
      const buckets = buildSpacedRepetitionBucketsForPublish(week.weekStartIso, guardedBlocks, access.actorUid);
      futureWeekBuckets = buckets.futureWeekBuckets;
      const mergedSame = mergeIdempotentSrBlocks(guardedBlocks, buckets.sameWeekBlocks);
      publishedBlocks = mergedSame.merged;
      sameWeekSrCreated = mergedSame.createdCount;
    }

    const summary = computeServerWeeklySummary(week.weekStartIso, publishedBlocks);
    const contentHash = computeServerProgramContentHash(week.weekStartIso, publishedBlocks);
    const coachWeeklyGoalNote = hasGoalField ? incomingGoalNote : (cleanTextField(draftData?.coachWeeklyGoalNote ?? progData?.coachWeeklyGoalNote, 600) ?? null);
    writePublishedProgramDoc(tx, target.programRef, progSnap.exists, { programId: target.programId, studentUid, week, blocks: publishedBlocks, summary, contentHash, coachWeeklyGoalNote, authLists: target.authLists, access });
    writeCoachDraftDoc(tx, target.draftRef, draftSnap.exists, { programId: target.programId, studentUid, week, blocks: publishedBlocks, summary, contentHash, coachWeeklyGoalNote, authorizedCoachUids: target.authLists.authorizedCoachUids, actorUid: access.actorUid, isActiveDraft: false });
    writeCoachProgramAuditLog(tx, 'weekly_program_published', access, target.programId, {
      studentUid, weekStartIso: week.weekStartIso, blockCount: publishedBlocks.length, preservedStudentExecutionCount, sameWeekSrCreated,
    });
    return { summary, contentHash, blockCount: publishedBlocks.length, preservedStudentExecutionCount, sameWeekSrCreated };
  });

  let spacedRepetitionCreatedCount = mainResult.sameWeekSrCreated;
  const affectedWeeksSet = new Set<string>(mainResult.sameWeekSrCreated > 0 ? [week.weekStartIso] : []);
  for (const [futureWeekStartIso, candidates] of Array.from(futureWeekBuckets.entries()).slice(0, 5)) {
    const fWeek = resolveServerIstanbulWeek(futureWeekStartIso);
    const fDocId = buildServerWeeklyProgramDocId(studentUid, fWeek.weekStartIso);
    const fRef = db.collection(WEEKLY_PROGRAMS_COLLECTION).doc(fDocId);
    const createdInWeek = await db.runTransaction(async (tx) => {
      const fSnap = await tx.get(fRef);
      const fData = fSnap.exists ? fSnap.data() : undefined;
      const { merged, createdCount } = mergeIdempotentSrBlocks(parseBlocksSafe(fData, access.actorUid), candidates);
      if (createdCount === 0) return 0;
      tx.set(fRef, stripUndefinedDeepServer({
        id: fDocId, studentUid, weekStartIso: fWeek.weekStartIso, weekEndIso: fWeek.weekEndIso, isoWeekKey: fWeek.isoWeekKey,
        publishState: fSnap.exists && fData?.publishState === 'draft' ? 'draft' : 'published',
        ...(fSnap.exists ? {} : { hasPendingDraftRevision: false, createdAt: FieldValue.serverTimestamp() }),
        blocks: merged, summary: computeServerWeeklySummary(fWeek.weekStartIso, merged), contentHash: computeServerProgramContentHash(fWeek.weekStartIso, merged),
        authorizedViewerUids: target.authLists.authorizedViewerUids, authorizedCoachUids: target.authLists.authorizedCoachUids, orgIds: target.authLists.orgIds,
        isDeleted: false, lastUpdatedByUid: access.actorUid, lastUpdatedByRoleId: access.actorRoleId, updatedAt: FieldValue.serverTimestamp(),
      }), { merge: true });
      return createdCount;
    });
    if (createdInWeek > 0) { spacedRepetitionCreatedCount += createdInWeek; affectedWeeksSet.add(fWeek.weekStartIso); }
  }

  if (notifyStudent) {
    try {
      const notifId = buildDeterministicServerId('notif_wp', [studentUid, week.weekStartIso]);
      await db.collection(NOTIFICATIONS_COLLECTION).doc(notifId).set(stripUndefinedDeepServer({
        id: notifId, userId: studentUid, title: 'Haftalık Programın Yayınlandı',
        body: `${week.weekStartIso} haftasının çalışma planı koçun tarafından güncellendi.`,
        category: 'program', read: false, urgent: false, actionUrl: '/ogrenci/program',
        isDeleted: false, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), expiresAt: buildTtlTimestamp(60),
      }), { merge: true });
    } catch { /* bildirim hatası yayını geri almaz */ }
  }

  return {
    published: true as const, programId: target.programId, weekStartIso: week.weekStartIso, isoWeekKey: week.isoWeekKey,
    contentHash: mainResult.contentHash, summary: mainResult.summary, blockCount: mainResult.blockCount,
    preservedStudentExecutionCount: mainResult.preservedStudentExecutionCount,
    spacedRepetitionCreatedCount, spacedRepetitionAffectedWeeks: Array.from(affectedWeeksSet).sort(),
  };
});

/** 3) Bir haftanın programını aynı veya başka yetkili öğrencinin hedef haftasına kayıpsız kopyalar. */
export const copyWeekProgram = onCall(CALLABLE_OPTIONS, async (request: CallableRequest<unknown>) => {
  const data = request.data;
  if (!isPlainRecord(data)) throw new HttpsError('invalid-argument', 'INVALID_PAYLOAD');
  const sourceStudentUid = cleanTextField(data.sourceStudentUid, 128);
  if (!sourceStudentUid) throw new HttpsError('invalid-argument', 'INVALID_SOURCE_STUDENT_UID');
  const targetStudentUid = cleanTextField(data.targetStudentUid, 128) ?? sourceStudentUid;
  const mode = data.mode === 'replace_planned' || data.mode === 'merge_append' ? data.mode : null;
  if (!mode) throw new HttpsError('invalid-argument', 'INVALID_COPY_MODE');

  const sourceWeek = resolveServerIstanbulWeek(data.sourceWeekStartIso);
  const targetWeek = resolveServerIstanbulWeek(data.targetWeekStartIso);
  if (sourceStudentUid === targetStudentUid && sourceWeek.weekStartIso === targetWeek.weekStartIso) {
    throw new HttpsError('invalid-argument', 'CANNOT_COPY_SAME_WEEK');
  }

  const targetDestination: 'draft' | 'published' = data.targetDestination === 'published' ? 'published' : 'draft';
  const [preferSourceDraft, includeSr, lockCopiedBlocks] = [data.preferSourceDraft !== false, data.includeSpacedRepetitionBlocks === true, data.lockCopiedBlocks !== false];
  const [sourceAccess, targetAccess] = await Promise.all([
    assertCoachOrSuperAdminProgramAccess(request.auth, sourceStudentUid),
    sourceStudentUid === targetStudentUid ? assertCoachOrSuperAdminProgramAccess(request.auth, sourceStudentUid) : assertCoachOrSuperAdminProgramAccess(request.auth, targetStudentUid),
  ]);

  const sourceProgramId = buildServerWeeklyProgramDocId(sourceStudentUid, sourceWeek.weekStartIso);
  const sourceProgRef = db.collection(WEEKLY_PROGRAMS_COLLECTION).doc(sourceProgramId);
  const [srcProgSnap, srcDraftSnap] = await Promise.all([sourceProgRef.get(), sourceProgRef.collection(COACH_DRAFTS_SUBCOLLECTION).doc(CURRENT_DRAFT_DOC_ID).get()]);
  const srcDraftBlocks = preferSourceDraft && srcDraftSnap.exists ? parseBlocksSafe(srcDraftSnap.data(), sourceAccess.actorUid) : [];
  const rawSourceBlocks = srcDraftBlocks.length > 0 ? srcDraftBlocks : (srcProgSnap.exists ? parseBlocksSafe(srcProgSnap.data(), sourceAccess.actorUid) : []);
  const eligibleSource = rawSourceBlocks.filter((b) => (includeSr ? true : b.spacedRepetitionSourceBlockId === null));
  if (eligibleSource.length === 0) throw new HttpsError('failed-precondition', 'SOURCE_WEEK_EMPTY');

  const target = await resolveProgramWriteTarget(targetStudentUid, targetWeek.weekStartIso, targetAccess);
  return db.runTransaction(async (tx) => {
    const [tgtProgSnap, tgtDraftSnap] = await Promise.all([tx.get(target.programRef), tx.get(target.draftRef)]);
    const [tgtProgData, tgtDraftData] = [tgtProgSnap.exists ? tgtProgSnap.data() : undefined, tgtDraftSnap.exists ? tgtDraftSnap.data() : undefined];
    const existingDestBlocks = targetDestination === 'draft' && tgtDraftSnap.exists ? parseBlocksSafe(tgtDraftData, targetAccess.actorUid) : parseBlocksSafe(tgtProgData, targetAccess.actorUid);
    const protectedExisting = existingDestBlocks.filter((b) => ACTIVE_EXECUTION_STATUSES.has(b.status));
    const keptExisting = mode === 'replace_planned' ? protectedExisting : existingDestBlocks;
    const [preservedCompletedCount, replacedCount] = [protectedExisting.length, mode === 'replace_planned' ? existingDestBlocks.length - keptExisting.length : 0];

    const copiedBlocks = eligibleSource.map((src, idx) => sanitizeServerProgramBlock({
      ...src, id: buildDeterministicServerId('blk_cp', [targetWeek.weekStartIso, src.id, String(idx)]),
      subtopicIds: [...src.subtopicIds], status: 'planned', actualMinutes: 0, completedQuestions: 0,
      correctCount: null, wrongCount: null, blankCount: null, studentReflection: null,
      awaitingResultSinceIso: null, linkedExamResultId: null, carriedFromWeekStartIso: null, carriedFromBlockId: null,
      lockedByCoach: lockCopiedBlocks, createdByUid: targetAccess.actorUid,
    }, targetAccess.actorUid, idx));

    const mergedBlocks = sortServerProgramBlocks([...keptExisting, ...copiedBlocks]);
    if (mergedBlocks.length > MAX_BLOCKS_PER_WEEK) throw new HttpsError('invalid-argument', 'MAX_BLOCKS_PER_WEEK_EXCEEDED');
    const summary = computeServerWeeklySummary(targetWeek.weekStartIso, mergedBlocks);
    const contentHash = computeServerProgramContentHash(targetWeek.weekStartIso, mergedBlocks);
    const coachWeeklyGoalNote = cleanTextField(tgtDraftData?.coachWeeklyGoalNote ?? tgtProgData?.coachWeeklyGoalNote, 600) ?? null;

    if (targetDestination === 'draft') {
      writeCoachDraftDoc(tx, target.draftRef, tgtDraftSnap.exists, { programId: target.programId, studentUid: targetStudentUid, week: targetWeek, blocks: mergedBlocks, summary, contentHash, coachWeeklyGoalNote, authorizedCoachUids: target.authLists.authorizedCoachUids, actorUid: targetAccess.actorUid, isActiveDraft: true });
      writeMainDraftIsolationMeta(tx, target.programRef, tgtProgSnap.exists, tgtProgData, { programId: target.programId, studentUid: targetStudentUid, week: targetWeek, draftBlockCount: mergedBlocks.length, authLists: target.authLists, actorUid: targetAccess.actorUid });
    } else {
      writePublishedProgramDoc(tx, target.programRef, tgtProgSnap.exists, { programId: target.programId, studentUid: targetStudentUid, week: targetWeek, blocks: mergedBlocks, summary, contentHash, coachWeeklyGoalNote, authLists: target.authLists, access: targetAccess });
    }
    writeCoachProgramAuditLog(tx, 'weekly_program_copied', targetAccess, target.programId, {
      sourceProgramId, targetProgramId: target.programId, targetDestination, copiedCount: copiedBlocks.length, replacedCount, preservedCompletedCount,
    });
    return {
      copied: true as const, sourceProgramId, targetProgramId: target.programId, targetWeekStartIso: targetWeek.weekStartIso,
      targetDestination, copiedCount: copiedBlocks.length, replacedCount, preservedCompletedCount, summary, contentHash,
    };
  });
});
