// FILE: functions/src/program/program-coach.functions.ts
import type { Transaction } from 'firebase-admin/firestore';
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { db, FieldValue } from '../infra/firebase-admin.js';
import { buildTtlTimestamp } from '../utils/link-guards.js';
import {
  addDaysIsoServer, AUDIT_LOGS_COLLECTION, buildDeterministicServerId,
  cleanTextField, collectAuthorizedViewerUidsAndOrgIds, computeServerProgramContentHash,
  computeServerWeeklySummary, isPlainRecord, MAX_BLOCKS_PER_WEEK,
  resolveActorProgramAccess, resolveServerRollingWindow, sanitizeServerProgramBlock,
  sortServerProgramBlocks, stripUndefinedDeepServer,
  type ServerProgramAccessContext, type ServerProgramBlockStatus,
  type ServerWeeklyProgramBlock,
} from './weekly-program-server-helpers.js';
import {
  buildDailyProgramDocId, DAILY_PROGRAMS_COLLECTION, readWindow, txReadDayTasks, txReadWindow,
  txWriteDayTasks, txWriteWindow,
} from './daily-program-window-store.js';

const CALLABLE_OPTIONS = { region: 'europe-west1' as const, maxInstances: 20 } as const;
const NOTIFICATIONS_COLLECTION = 'notifications' as const;
const SPACED_REPETITION_OFFSETS_DAYS = [1, 3, 7, 14, 30] as const;
const MAX_SR_FUTURE_DAYS = 60;
const ACTIVE_EXECUTION_STATUSES = new Set<ServerProgramBlockStatus>(['completed', 'partial', 'in_progress', 'awaiting_result']);

interface AuthLists { authorizedViewerUids: string[]; authorizedCoachUids: string[]; orgIds: string[]; }
interface ProgramWriteTarget { programId: string; authLists: AuthLists; providerIds: string[]; }

async function assertCoachOrSuperAdminProgramAccess(auth: CallableRequest<unknown>['auth'], targetStudentUid: string): Promise<ServerProgramAccessContext> {
  const access = await resolveActorProgramAccess(db, auth, targetStudentUid);
  if ((access.roleKind !== 'coach' && access.roleKind !== 'super_admin') || !access.canManagePlan || !access.canLockBlocks) throw new HttpsError('permission-denied', 'COACH_PROGRAM_AUTHORITY_REQUIRED');
  return access;
}

async function resolveProgramWriteTarget(studentUid: string, weekStartIso: string, access: ServerProgramAccessContext): Promise<ProgramWriteTarget> {
  const raw = await collectAuthorizedViewerUidsAndOrgIds(db, studentUid);
  const coachSet = new Set(raw.authorizedCoachUids);
  if (access.roleKind === 'coach') coachSet.add(access.actorUid);
  const authLists = { ...raw, authorizedCoachUids: Array.from(coachSet).sort() };
  return { programId: buildDailyProgramDocId(studentUid, weekStartIso), authLists, providerIds: [...authLists.authorizedCoachUids, access.actorUid] };
}

function writeCoachProgramAuditLog(
  tx: Transaction, action: string, access: ServerProgramAccessContext, targetId: string, details: Record<string, unknown>
): void {
  const ref = db.collection(AUDIT_LOGS_COLLECTION).doc();
  tx.set(ref, stripUndefinedDeepServer({
    id: ref.id, action, actorUid: access.actorUid, actorRoleId: access.actorRoleId,
    targetCollection: DAILY_PROGRAMS_COLLECTION, targetId, details,
    createdAt: FieldValue.serverTimestamp(), expiresAt: buildTtlTimestamp(180),
  }));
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

function diffDaysIso(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(`${toIso}T12:00:00Z`) - Date.parse(`${fromIso}T12:00:00Z`)) / 86_400_000);
}

function buildSpacedRepetitionBucketsForPublish(
  weekStartIso: string, blocks: readonly ServerWeeklyProgramBlock[], actorUid: string
): { sameWeekBlocks: ServerWeeklyProgramBlock[]; futureDayBuckets: Map<string, ServerWeeklyProgramBlock[]> } {
  const sameWeekBlocks: ServerWeeklyProgramBlock[] = [];
  const futureDayBuckets = new Map<string, ServerWeeklyProgramBlock[]>();
  for (const src of blocks) {
    if (!src.spacedRepetitionEnabled || src.blockType === 'break') continue;
    const sourceDateIso = addDaysIsoServer(weekStartIso, src.dayOfWeek - 1);
    const reviewMinutes = Math.max(15, Math.min(45, Math.round(src.plannedMinutes * 0.4)));
    const baseTitle = src.topicTitle ?? src.title;
    for (const offset of SPACED_REPETITION_OFFSETS_DAYS) {
      const targetDateIso = addDaysIsoServer(sourceDateIso, offset);
      const slotIndex = diffDaysIso(weekStartIso, targetDateIso);
      const inWindow = slotIndex >= 0 && slotIndex < 7;
      const reviewBlock = sanitizeServerProgramBlock({
        id: buildDeterministicServerId('blk_sr', [src.id, `d${offset}`]),
        dayOfWeek: inWindow ? slotIndex + 1 : 1, orderIndex: 100 + offset,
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
      if (inWindow) sameWeekBlocks.push(reviewBlock);
      else futureDayBuckets.set(targetDateIso, [...(futureDayBuckets.get(targetDateIso) ?? []), reviewBlock]);
    }
  }
  return { sameWeekBlocks, futureDayBuckets };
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

/** 1) Koç taslağını `daily_programs.draftTasks` altına izole ederek kaydeder (öğrenciye sızdırmaz). */
export const saveWeeklyProgramDraft = onCall(CALLABLE_OPTIONS, async (request: CallableRequest<unknown>) => {
  const data = request.data;
  if (!isPlainRecord(data)) throw new HttpsError('invalid-argument', 'INVALID_PAYLOAD');
  const studentUid = cleanTextField(data.studentUid, 128);
  if (!studentUid) throw new HttpsError('invalid-argument', 'INVALID_STUDENT_UID');
  if (!Array.isArray(data.blocks)) throw new HttpsError('invalid-argument', 'INVALID_BLOCKS');
  if (data.blocks.length > MAX_BLOCKS_PER_WEEK) throw new HttpsError('invalid-argument', 'MAX_BLOCKS_PER_WEEK_EXCEEDED');

  const week = resolveServerRollingWindow(data.weekStartIso);
  const access = await assertCoachOrSuperAdminProgramAccess(request.auth, studentUid);
  const blocks = sortServerProgramBlocks(data.blocks.map((item, idx) => sanitizeServerProgramBlock(item, access.actorUid, idx)));
  const draftSummary = computeServerWeeklySummary(week.weekStartIso, blocks);
  const draftContentHash = computeServerProgramContentHash(week.weekStartIso, blocks);
  const expectedHash = cleanTextField(data.expectedDraftContentHash, 128);
  const hasGoalField = Object.prototype.hasOwnProperty.call(data, 'coachWeeklyGoalNote');
  const incomingGoalNote = cleanTextField(data.coachWeeklyGoalNote, 600);
  const target = await resolveProgramWriteTarget(studentUid, week.weekStartIso, access);

  return db.runTransaction(async (tx) => {
    const state = await txReadWindow(tx, studentUid, week.weekStartIso, access.actorUid);
    if (expectedHash && state.hasDraft && state.draftContentHash !== expectedHash) {
      throw new HttpsError('aborted', 'WEEKLY_DRAFT_CONCURRENT_MODIFICATION');
    }
    txWriteWindow(tx, state, {
      target: 'draft', blocks, actorUid: access.actorUid, goalNote: hasGoalField ? incomingGoalNote : undefined,
      participantProviderIds: target.providerIds, participantOrgIds: target.authLists.orgIds,
    });
    const publishState: 'draft' | 'published' = state.isPublished ? 'published' : 'draft';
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
  const week = resolveServerRollingWindow(data.weekStartIso);
  const access = await assertCoachOrSuperAdminProgramAccess(request.auth, studentUid);

  const hasExplicitBlocks = Array.isArray(data.blocks);
  if (hasExplicitBlocks && (data.blocks as unknown[]).length > MAX_BLOCKS_PER_WEEK) throw new HttpsError('invalid-argument', 'MAX_BLOCKS_PER_WEEK_EXCEEDED');
  const explicitBlocks = hasExplicitBlocks ? (data.blocks as unknown[]).map((item, idx) => sanitizeServerProgramBlock(item, access.actorUid, idx)) : null;
  const [applySr, notifyStudent] = [data.applySpacedRepetition !== false, data.notifyStudent !== false];
  const hasGoalField = Object.prototype.hasOwnProperty.call(data, 'coachWeeklyGoalNote');
  const incomingGoalNote = cleanTextField(data.coachWeeklyGoalNote, 600);
  const target = await resolveProgramWriteTarget(studentUid, week.weekStartIso, access);

  let futureDayBuckets = new Map<string, ServerWeeklyProgramBlock[]>();
  const mainResult = await db.runTransaction(async (tx) => {
    const state = await txReadWindow(tx, studentUid, week.weekStartIso, access.actorUid);
    const sourceBlocks = explicitBlocks ?? (state.hasDraft ? state.draftBlocks : null);
    if (sourceBlocks === null) throw new HttpsError('failed-precondition', 'NO_DRAFT_TO_PUBLISH');

    const { blocks: guardedBlocks, preservedStudentExecutionCount } = state.isPublished
      ? preserveLiveStudentExecutionOnPublish(state.mainBlocks, sourceBlocks)
      : { blocks: sortServerProgramBlocks(sourceBlocks), preservedStudentExecutionCount: 0 };

    let publishedBlocks = guardedBlocks;
    let sameWeekSrCreated = 0;
    if (applySr) {
      const buckets = buildSpacedRepetitionBucketsForPublish(week.weekStartIso, guardedBlocks, access.actorUid);
      futureDayBuckets = buckets.futureDayBuckets;
      const mergedSame = mergeIdempotentSrBlocks(guardedBlocks, buckets.sameWeekBlocks);
      publishedBlocks = mergedSame.merged;
      sameWeekSrCreated = mergedSame.createdCount;
    }

    const summary = computeServerWeeklySummary(week.weekStartIso, publishedBlocks);
    const contentHash = computeServerProgramContentHash(week.weekStartIso, publishedBlocks);
    const goalNote = hasGoalField ? incomingGoalNote : (state.draftGoalNote ?? state.goalNote);
    txWriteWindow(tx, state, {
      target: 'publish', blocks: publishedBlocks, actorUid: access.actorUid, goalNote,
      participantProviderIds: target.providerIds, participantOrgIds: target.authLists.orgIds,
    });
    writeCoachProgramAuditLog(tx, 'weekly_program_published', access, target.programId, {
      studentUid, weekStartIso: week.weekStartIso, blockCount: publishedBlocks.length, preservedStudentExecutionCount, sameWeekSrCreated,
    });
    return { summary, contentHash, blockCount: publishedBlocks.length, preservedStudentExecutionCount, sameWeekSrCreated };
  });

  let spacedRepetitionCreatedCount = mainResult.sameWeekSrCreated;
  const affectedWeeksSet = new Set<string>(mainResult.sameWeekSrCreated > 0 ? [week.weekStartIso] : []);
  for (const [dateIso, candidates] of Array.from(futureDayBuckets.entries()).sort(([a], [b]) => a.localeCompare(b)).slice(0, MAX_SR_FUTURE_DAYS)) {
    const createdInDay = await db.runTransaction(async (tx) => {
      const day = await txReadDayTasks(tx, studentUid, dateIso, access.actorUid);
      const { merged, createdCount } = mergeIdempotentSrBlocks(day.blocks, candidates);
      if (createdCount === 0) return 0;
      txWriteDayTasks(tx, day, studentUid, dateIso, merged, target.providerIds, target.authLists.orgIds);
      return createdCount;
    });
    if (createdInDay > 0) { spacedRepetitionCreatedCount += createdInDay; affectedWeeksSet.add(dateIso); }
  }

  if (notifyStudent) {
    try {
      const notifId = buildDeterministicServerId('notif_wp', [studentUid, week.weekStartIso]);
      await db.collection(NOTIFICATIONS_COLLECTION).doc(notifId).set(stripUndefinedDeepServer({
        id: notifId, userId: studentUid, title: 'Programın Yayınlandı',
        body: `${week.weekStartIso} tarihinden başlayan çalışma planı koçun tarafından güncellendi.`,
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

  const sourceWeek = resolveServerRollingWindow(data.sourceWeekStartIso);
  const targetWeek = resolveServerRollingWindow(data.targetWeekStartIso);
  if (sourceStudentUid === targetStudentUid && sourceWeek.weekStartIso === targetWeek.weekStartIso) {
    throw new HttpsError('invalid-argument', 'CANNOT_COPY_SAME_WEEK');
  }

  const targetDestination: 'draft' | 'published' = data.targetDestination === 'published' ? 'published' : 'draft';
  const [preferSourceDraft, includeSr, lockCopiedBlocks] = [data.preferSourceDraft !== false, data.includeSpacedRepetitionBlocks === true, data.lockCopiedBlocks !== false];
  const [sourceAccess, targetAccess] = await Promise.all([
    assertCoachOrSuperAdminProgramAccess(request.auth, sourceStudentUid),
    sourceStudentUid === targetStudentUid ? assertCoachOrSuperAdminProgramAccess(request.auth, sourceStudentUid) : assertCoachOrSuperAdminProgramAccess(request.auth, targetStudentUid),
  ]);

  const sourceProgramId = buildDailyProgramDocId(sourceStudentUid, sourceWeek.weekStartIso);
  const srcState = await readWindow(sourceStudentUid, sourceWeek.weekStartIso, sourceAccess.actorUid);
  const rawSourceBlocks = preferSourceDraft && srcState.hasDraft && srcState.draftBlocks.length > 0 ? srcState.draftBlocks : srcState.mainBlocks;
  const eligibleSource = rawSourceBlocks.filter((b) => (includeSr ? true : b.spacedRepetitionSourceBlockId === null));
  if (eligibleSource.length === 0) throw new HttpsError('failed-precondition', 'SOURCE_WEEK_EMPTY');

  const target = await resolveProgramWriteTarget(targetStudentUid, targetWeek.weekStartIso, targetAccess);
  return db.runTransaction(async (tx) => {
    const tgtState = await txReadWindow(tx, targetStudentUid, targetWeek.weekStartIso, targetAccess.actorUid);
    const existingDestBlocks = targetDestination === 'draft' && tgtState.hasDraft ? tgtState.draftBlocks : tgtState.mainBlocks;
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
    txWriteWindow(tx, tgtState, {
      target: targetDestination === 'draft' ? 'draft' : 'main', blocks: mergedBlocks, actorUid: targetAccess.actorUid,
      participantProviderIds: target.providerIds, participantOrgIds: target.authLists.orgIds,
    });
    writeCoachProgramAuditLog(tx, 'weekly_program_copied', targetAccess, target.programId, {
      sourceProgramId, targetProgramId: target.programId, targetDestination, copiedCount: copiedBlocks.length, replacedCount, preservedCompletedCount,
    });
    return {
      copied: true as const, sourceProgramId, targetProgramId: target.programId, targetWeekStartIso: targetWeek.weekStartIso,
      targetDestination, copiedCount: copiedBlocks.length, replacedCount, preservedCompletedCount, summary, contentHash,
    };
  });
});
