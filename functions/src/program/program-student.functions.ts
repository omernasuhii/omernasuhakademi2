// FILE: functions/src/program/program-student.functions.ts
import type { DocumentData, DocumentSnapshot } from 'firebase-admin/firestore';
import { HttpsError, onCall, type CallableRequest } from 'firebase-functions/v2/https';
import { db, FieldValue } from '../infra/firebase-admin.js';
import { buildTtlTimestamp } from '../utils/link-guards.js';
import {
  AUDIT_LOGS_COLLECTION, buildServerWeeklyProgramDocId, cleanTextField,
  computeServerProgramContentHash, computeServerSingleDayWeightedMetrics,
  computeServerWeeklySummary, getServerIstanbulTodayIso, isExamResultLockedBlock,
  isPlainRecord, resolveActorProgramAccess, resolveServerIstanbulWeek,
  sanitizeServerProgramBlock, sortServerProgramBlocks, stripUndefinedDeepServer,
  WEEKLY_PROGRAMS_COLLECTION,
  type ServerProgramAccessContext, type ServerProgramBlockStatus,
  type ServerWeeklyProgramBlock,
} from './weekly-program-server-helpers.js';

const CALLABLE_OPTIONS = { region: 'europe-west1' as const, maxInstances: 30 } as const;
const STOPWATCH_SESSIONS_SUBCOLLECTION = 'stopwatch_sessions' as const;
const MIN_STOPWATCH_SESSION_SECONDS = 10;
const MAX_STOPWATCH_SESSION_SECONDS = 6 * 60 * 60;
const MAX_STOPWATCH_BACKDATE_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;
const SESSION_ID_REGEX = /^[a-zA-Z0-9_-]{8,96}$/;
const STUDENT_ALLOWED_TARGET_STATUSES = new Set<ServerProgramBlockStatus>([
  'planned', 'in_progress', 'completed', 'partial', 'missed', 'awaiting_result',
]);

async function assertCanExecutePublishedProgram(auth: CallableRequest<unknown>['auth'], studentUid: string): Promise<ServerProgramAccessContext> {
  const access = await resolveActorProgramAccess(db, auth, studentUid);
  if (access.roleKind === 'parent') throw new HttpsError('permission-denied', 'PARENT_READ_ONLY');
  if (!access.canLogExecution) throw new HttpsError('permission-denied', 'STUDENT_EXECUTION_FORBIDDEN');
  return access;
}

function parseBlocksSafe(docData: DocumentData | undefined, fallbackUid: string): ServerWeeklyProgramBlock[] {
  if (!docData || !Array.isArray(docData.blocks)) return [];
  const out: ServerWeeklyProgramBlock[] = [];
  for (let i = 0; i < docData.blocks.length; i += 1) {
    try { out.push(sanitizeServerProgramBlock(docData.blocks[i], fallbackUid, i)); } catch { /* skip malformed legacy row */ }
  }
  return out;
}

function assertPublishedProgramAndFindBlock(
  progSnap: DocumentSnapshot,
  blockId: string,
  fallbackUid: string
): { progData: DocumentData; blocks: ServerWeeklyProgramBlock[]; targetIndex: number; existingBlock: ServerWeeklyProgramBlock } {
  if (!progSnap.exists) throw new HttpsError('not-found', 'WEEKLY_PROGRAM_NOT_FOUND');
  const progData = progSnap.data();
  if (!progData || progData.isDeleted === true) throw new HttpsError('not-found', 'WEEKLY_PROGRAM_NOT_FOUND');
  if (progData.publishState === 'draft') throw new HttpsError('failed-precondition', 'PROGRAM_NOT_PUBLISHED');
  const blocks = parseBlocksSafe(progData, fallbackUid);
  const targetIndex = blocks.findIndex((b) => b.id === blockId);
  if (targetIndex < 0) throw new HttpsError('not-found', 'PROGRAM_BLOCK_NOT_FOUND');
  const existingBlock = blocks[targetIndex];
  if (existingBlock.blockType === 'break') throw new HttpsError('failed-precondition', 'BREAK_BLOCK_NOT_EXECUTABLE');
  return { progData, blocks, targetIndex, existingBlock };
}

function parseOptionalBoundedInt(raw: unknown, min: number, max: number, errorCode: string): number | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'number' || !Number.isFinite(raw) || !Number.isInteger(raw) || raw < min || raw > max) {
    throw new HttpsError('invalid-argument', errorCode);
  }
  return raw;
}

function parseOptionalNullableBoundedInt(raw: unknown, max: number, errorCode: string): number | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  if (typeof raw !== 'number' || !Number.isFinite(raw) || !Number.isInteger(raw) || raw < 0 || raw > max) {
    throw new HttpsError('invalid-argument', errorCode);
  }
  return raw;
}

function extractAuthorizedCoachUids(progData: DocumentData): string[] {
  if (!Array.isArray(progData.authorizedCoachUids)) return [];
  return Array.from(new Set(progData.authorizedCoachUids.map((u: unknown) => cleanTextField(u, 128)).filter((u): u is string => u !== null))).sort();
}

/** 1) Öğrenci görev yürütmesini günceller; deneme görevlerinde sonuç girilmeden `completed` olmasını `awaiting_result` ile kilitler. */
export const updateStudentTaskProgress = onCall(CALLABLE_OPTIONS, async (request: CallableRequest<unknown>) => {
  const data = request.data;
  if (!isPlainRecord(data)) throw new HttpsError('invalid-argument', 'INVALID_PAYLOAD');

  const studentUid = cleanTextField(data.studentUid, 128);
  const blockId = cleanTextField(data.blockId, 120);
  if (!studentUid) throw new HttpsError('invalid-argument', 'INVALID_STUDENT_UID');
  if (!blockId) throw new HttpsError('invalid-argument', 'INVALID_BLOCK_ID');

  const requestedStatus =
    typeof data.status === 'string' && STUDENT_ALLOWED_TARGET_STATUSES.has(data.status as ServerProgramBlockStatus)
      ? (data.status as ServerProgramBlockStatus)
      : null;
  if (!requestedStatus) throw new HttpsError('invalid-argument', 'INVALID_TASK_STATUS');

  const actualMinutesInput = parseOptionalBoundedInt(data.actualMinutes, 0, 1440, 'INVALID_ACTUAL_MINUTES');
  const completedQuestionsInput = parseOptionalBoundedInt(data.completedQuestions, 0, 1000, 'INVALID_COMPLETED_QUESTIONS');
  const correctCountInput = parseOptionalNullableBoundedInt(data.correctCount, 1000, 'INVALID_CORRECT_COUNT');
  const wrongCountInput = parseOptionalNullableBoundedInt(data.wrongCount, 1000, 'INVALID_WRONG_COUNT');
  const blankCountInput = parseOptionalNullableBoundedInt(data.blankCount, 1000, 'INVALID_BLANK_COUNT');
  const hasReflection = Object.prototype.hasOwnProperty.call(data, 'studentReflection');
  let reflectionInput: string | null | undefined = undefined;
  if (hasReflection) {
    if (data.studentReflection === null) reflectionInput = null;
    else if (typeof data.studentReflection === 'string') reflectionInput = cleanTextField(data.studentReflection, 600);
    else throw new HttpsError('invalid-argument', 'INVALID_STUDENT_REFLECTION');
  }

  const week = resolveServerIstanbulWeek(data.weekStartIso);
  const access = await assertCanExecutePublishedProgram(request.auth, studentUid);
  const programId = buildServerWeeklyProgramDocId(studentUid, week.weekStartIso);
  const programRef = db.collection(WEEKLY_PROGRAMS_COLLECTION).doc(programId);

  return db.runTransaction(async (tx) => {
    const progSnap = await tx.get(programRef);
    const { blocks, targetIndex, existingBlock } = assertPublishedProgramAndFindBlock(progSnap, blockId, access.actorUid);

    const examLocked = isExamResultLockedBlock(existingBlock);
    const hasLinkedExamResult =
      typeof existingBlock.linkedExamResultId === 'string' && existingBlock.linkedExamResultId.trim().length > 0;

    if (!examLocked && requestedStatus === 'awaiting_result') {
      throw new HttpsError('invalid-argument', 'AWAITING_RESULT_ONLY_FOR_EXAMS');
    }

    let resolvedStatus: ServerProgramBlockStatus = requestedStatus;
    let lockedToAwaitingResult = false;
    let awaitingResultSinceIso: string | null = existingBlock.awaitingResultSinceIso ?? null;

    if (examLocked && !hasLinkedExamResult && (requestedStatus === 'completed' || requestedStatus === 'awaiting_result')) {
      resolvedStatus = 'awaiting_result';
      lockedToAwaitingResult = requestedStatus === 'completed';
      awaitingResultSinceIso = awaitingResultSinceIso ?? getServerIstanbulTodayIso();
    } else if (
      examLocked &&
      !hasLinkedExamResult &&
      (resolvedStatus === 'planned' || resolvedStatus === 'in_progress' || resolvedStatus === 'missed')
    ) {
      awaitingResultSinceIso = null;
    }

    const updatedBlock: ServerWeeklyProgramBlock = {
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

    const nextBlocks = sortServerProgramBlocks(blocks.map((b, i) => (i === targetIndex ? updatedBlock : b)));
    const summary = computeServerWeeklySummary(week.weekStartIso, nextBlocks);
    const contentHash = computeServerProgramContentHash(week.weekStartIso, nextBlocks);
    const dayMetrics = computeServerSingleDayWeightedMetrics({ dayOfWeek: updatedBlock.dayOfWeek, blocks: nextBlocks });

    tx.update(programRef, stripUndefinedDeepServer({
      blocks: nextBlocks, summary, contentHash,
      lastExecutionLoggedAt: FieldValue.serverTimestamp(), lastExecutionByUid: access.actorUid, updatedAt: FieldValue.serverTimestamp(),
    }));

    if (existingBlock.status !== 'awaiting_result' && resolvedStatus === 'awaiting_result') {
      const auditRef = db.collection(AUDIT_LOGS_COLLECTION).doc();
      tx.set(auditRef, stripUndefinedDeepServer({
        id: auditRef.id, action: 'student_exam_task_awaiting_result', actorUid: access.actorUid, actorRoleId: access.actorRoleId,
        targetCollection: WEEKLY_PROGRAMS_COLLECTION, targetId: programId,
        details: { studentUid, programId, blockId, awaitingResultSinceIso },
        createdAt: FieldValue.serverTimestamp(), expiresAt: buildTtlTimestamp(180),
      }));
    }

    return {
      updated: true as const, programId, weekStartIso: week.weekStartIso, blockId, block: updatedBlock,
      requiresExamResultEntry: examLocked && !hasLinkedExamResult && resolvedStatus === 'awaiting_result',
      lockedToAwaitingResult, awaitingResultSinceIso,
      dayWeightedCompletionPercent: dayMetrics.weightedCompletionPercent, dayMeetsStreakThreshold: dayMetrics.meetsStreakThreshold,
      contentHash, summary,
    };
  });
});

/** 2) Görev canlı kronometre oturumunu O(1) idempotans ve duvar saati doğrulamasıyla atomik kaydeder. */
export const logTaskStopwatchSession = onCall(CALLABLE_OPTIONS, async (request: CallableRequest<unknown>) => {
  const data = request.data;
  if (!isPlainRecord(data)) throw new HttpsError('invalid-argument', 'INVALID_PAYLOAD');

  const studentUid = cleanTextField(data.studentUid, 128);
  const blockId = cleanTextField(data.blockId, 120);
  const sessionId = typeof data.sessionId === 'string' ? data.sessionId.trim() : '';
  if (!studentUid) throw new HttpsError('invalid-argument', 'INVALID_STUDENT_UID');
  if (!blockId) throw new HttpsError('invalid-argument', 'INVALID_BLOCK_ID');
  if (!SESSION_ID_REGEX.test(sessionId)) throw new HttpsError('invalid-argument', 'INVALID_STOPWATCH_SESSION_ID');

  const elapsedSeconds = data.elapsedSeconds;
  if (
    typeof elapsedSeconds !== 'number' ||
    !Number.isFinite(elapsedSeconds) ||
    !Number.isInteger(elapsedSeconds) ||
    elapsedSeconds < MIN_STOPWATCH_SESSION_SECONDS ||
    elapsedSeconds > MAX_STOPWATCH_SESSION_SECONDS
  ) {
    throw new HttpsError('invalid-argument', 'INVALID_STOPWATCH_DURATION');
  }

  const startedAtMs = data.startedAtMs;
  const endedAtMs = data.endedAtMs;
  const nowMs = Date.now();
  if (
    typeof startedAtMs !== 'number' ||
    !Number.isFinite(startedAtMs) ||
    startedAtMs <= 0 ||
    typeof endedAtMs !== 'number' ||
    !Number.isFinite(endedAtMs) ||
    endedAtMs <= 0 ||
    endedAtMs < startedAtMs ||
    endedAtMs > nowMs + MAX_CLOCK_SKEW_MS ||
    startedAtMs < nowMs - MAX_STOPWATCH_BACKDATE_MS
  ) {
    throw new HttpsError('invalid-argument', 'INVALID_STOPWATCH_TIMESTAMPS');
  }

  const wallClockSeconds = Math.ceil((endedAtMs - startedAtMs) / 1000);
  if (elapsedSeconds > wallClockSeconds + 60) {
    throw new HttpsError('invalid-argument', 'STOPWATCH_WALL_CLOCK_MISMATCH');
  }

  const autoMarkInProgress = data.autoMarkInProgress !== false;
  const sanitizedNote = cleanTextField(data.studentNote, 400);
  const week = resolveServerIstanbulWeek(data.weekStartIso);
  const access = await assertCanExecutePublishedProgram(request.auth, studentUid);
  const programId = buildServerWeeklyProgramDocId(studentUid, week.weekStartIso);
  const programRef = db.collection(WEEKLY_PROGRAMS_COLLECTION).doc(programId);
  const sessionRef = programRef.collection(STOPWATCH_SESSIONS_SUBCOLLECTION).doc(sessionId);

  return db.runTransaction(async (tx) => {
    const [progSnap, existingSessionSnap] = await Promise.all([tx.get(programRef), tx.get(sessionRef)]);
    const { progData, blocks, targetIndex, existingBlock } = assertPublishedProgramAndFindBlock(progSnap, blockId, access.actorUid);

    if (existingSessionSnap.exists) {
      const existingSummary = computeServerWeeklySummary(week.weekStartIso, blocks);
      const existingContentHash = typeof progData.contentHash === 'string' ? progData.contentHash : computeServerProgramContentHash(week.weekStartIso, blocks);
      const existingDayMetrics = computeServerSingleDayWeightedMetrics({ dayOfWeek: existingBlock.dayOfWeek, blocks });
      return {
        logged: true as const, deduplicated: true as const, programId, blockId, sessionId, addedMinutes: 0,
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
    const nextStatus: ServerProgramBlockStatus = autoMarkInProgress && existingBlock.status === 'planned' ? 'in_progress' : existingBlock.status;

    const updatedBlock: ServerWeeklyProgramBlock = {
      ...existingBlock, stopwatchSecondsTotal: nextSeconds, stopwatchSessionCount: nextSessionCount,
      lastStopwatchAtMs: Math.trunc(endedAtMs), actualMinutes: nextActualMinutes, status: nextStatus,
    };

    const nextBlocks = sortServerProgramBlocks(blocks.map((b, i) => (i === targetIndex ? updatedBlock : b)));
    const summary = computeServerWeeklySummary(week.weekStartIso, nextBlocks);
    const contentHash = computeServerProgramContentHash(week.weekStartIso, nextBlocks);
    const dayMetrics = computeServerSingleDayWeightedMetrics({ dayOfWeek: updatedBlock.dayOfWeek, blocks: nextBlocks });

    tx.set(sessionRef, stripUndefinedDeepServer({
      sessionId, programId, studentUid, weekStartIso: week.weekStartIso, blockId, actorUid: access.actorUid,
      startedAtMs: Math.trunc(startedAtMs), endedAtMs: Math.trunc(endedAtMs), elapsedSeconds, deltaMinutes,
      studentNote: sanitizedNote ?? null, authorizedCoachUids: extractAuthorizedCoachUids(progData),
      createdAt: FieldValue.serverTimestamp(), expiresAt: buildTtlTimestamp(365),
    }));

    tx.update(programRef, stripUndefinedDeepServer({
      blocks: nextBlocks, summary, contentHash,
      lastExecutionLoggedAt: FieldValue.serverTimestamp(), lastExecutionByUid: access.actorUid, updatedAt: FieldValue.serverTimestamp(),
    }));

    return {
      logged: true as const, deduplicated: false as const, programId, blockId, sessionId, addedMinutes: deltaMinutes,
      stopwatchSecondsTotal: nextSeconds, stopwatchSessionCount: nextSessionCount, actualMinutes: nextActualMinutes, status: nextStatus,
      dayWeightedCompletionPercent: dayMetrics.weightedCompletionPercent, dayMeetsStreakThreshold: dayMetrics.meetsStreakThreshold,
      contentHash, summary,
    };
  });
});
