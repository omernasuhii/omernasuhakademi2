// FILE: functions/src/program/exam-program-autoclose.trigger.ts
import { logger } from 'firebase-functions/v2';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { db, FieldValue, FIRESTORE_DATABASE_ID } from '../infra/firebase-admin.js';
import {
  DAILY_PROGRAMS_COLLECTION,
  txReadDayTasks,
  txWriteDayTasks,
} from './daily-program-window-store.js';
import {
  addDaysIsoServer,
  AUDIT_LOGS_COLLECTION,
  type ServerWeeklyProgramBlock,
} from './weekly-program-server-helpers.js';

const LOOKBACK_DAYS_FOR_AWAITING_RESULT = 5;
const CLOSABLE_STATUSES = new Set<string>(['awaiting_result', 'planned', 'in_progress', 'partial']);
const AUDIT_TTL_DAYS = 90;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isExamTaskBlock(block: ServerWeeklyProgramBlock): boolean {
  return (
    block.blockType === 'mock_exam' ||
    block.taskTypeId === 'mock_exam' ||
    block.requiresExamResultOnComplete === true
  );
}

/**
 * Bir günün görev listesinde deneme sonucu ile otomatik kapatılabilecek en uygun bloğu seçer.
 * Öncelik: (1) `awaiting_result` durumundaki bağlı olmayan deneme bloğu,
 * (2) yalnızca aynı gün (`isSameDay === true`) için `planned`/`in_progress`/`partial` deneme bloğu.
 */
export function selectAutoClosableExamBlockIndex(
  blocks: readonly ServerWeeklyProgramBlock[],
  isSameDay: boolean
): number {
  const awaitingIdx = blocks.findIndex(
    (b) => isExamTaskBlock(b) && !b.linkedExamResultId && b.status === 'awaiting_result'
  );
  if (awaitingIdx >= 0) return awaitingIdx;
  if (!isSameDay) return -1;
  return blocks.findIndex(
    (b) => isExamTaskBlock(b) && !b.linkedExamResultId && CLOSABLE_STATUSES.has(b.status)
  );
}

/**
 * Yeni bir `exam_results/{examId}` kaydı oluşturulduğunda öğrencinin aynı gün (veya son 3 gün içinde
 * `awaiting_result` bekleyen) `daily_programs/{studentId}_{YYYY-MM-DD}` dokümanındaki eşleşen
 * deneme görevini atomik transaction ile `completed` + `linkedExamResultId` olarak kapatır.
 */
export const onExamResultCreatedAutoCloseTask = onDocumentCreated(
  {
    document: 'exam_results/{examId}',
    database: FIRESTORE_DATABASE_ID,
    region: 'europe-west1',
  },
  async (event) => {
    const snap = event.data;
    if (!snap) return;

    const examId = event.params.examId;
    const data = snap.data() as Record<string, unknown> | undefined;
    if (!data || data.isDeleted === true) return;

    const studentId = typeof data.studentId === 'string' ? data.studentId.trim() : '';
    const examDate = typeof data.examDate === 'string' ? data.examDate.trim() : '';
    const orgId = typeof data.orgId === 'string' && data.orgId.trim() ? data.orgId.trim() : null;

    if (!studentId || !ISO_DATE_RE.test(examDate)) return;

    const candidateDates: string[] = [examDate];
    for (let offset = 1; offset <= LOOKBACK_DAYS_FOR_AWAITING_RESULT; offset += 1) {
      candidateDates.push(addDaysIsoServer(examDate, -offset));
    }

    try {
      const closedResult = await db.runTransaction(async (tx) => {
        for (let i = 0; i < candidateDates.length; i += 1) {
          const targetDateIso = candidateDates[i];
          const day = await txReadDayTasks(tx, studentId, targetDateIso, studentId);
          if (!day.exists || day.blocks.length === 0) continue;

          // İdempotans: Bu examId zaten bağlıysa tekrar yazma
          if (day.blocks.some((b) => b.linkedExamResultId === examId)) {
            return { closed: false as const, docId: day.ref.id, blockId: null };
          }

          const matchIdx = selectAutoClosableExamBlockIndex(day.blocks, i === 0);
          if (matchIdx < 0) continue;

          const targetBlock = day.blocks[matchIdx];
          const updatedBlock: ServerWeeklyProgramBlock = {
            ...targetBlock,
            status: 'completed',
            linkedExamResultId: examId,
            awaitingResultSinceIso: null,
            actualMinutes: Math.max(targetBlock.actualMinutes, targetBlock.plannedMinutes),
          };
          const nextBlocks = day.blocks.map((b, idx) => (idx === matchIdx ? updatedBlock : b));
          const providerIds = Array.isArray(day.data?.participantProviderIds)
            ? (day.data.participantProviderIds as string[])
            : [];
          const orgIds = Array.isArray(day.data?.participantOrgIds)
            ? (day.data.participantOrgIds as string[])
            : [];

          txWriteDayTasks(tx, day, studentId, targetDateIso, nextBlocks, providerIds, orgIds);

          const expiresAt = new Date(Date.now() + AUDIT_TTL_DAYS * 86_400_000);
          tx.set(db.collection(AUDIT_LOGS_COLLECTION).doc(), {
            orgId,
            performedBy: studentId,
            actionType: 'AUTO_CLOSE_PROGRAM_EXAM_TASK',
            targetCollection: DAILY_PROGRAMS_COLLECTION,
            targetDocId: day.ref.id,
            changesDiff: {
              blockId: { before: targetBlock.id, after: targetBlock.id },
              status: { before: targetBlock.status, after: 'completed' },
              linkedExamResultId: { before: targetBlock.linkedExamResultId ?? null, after: examId },
            },
            createdAt: FieldValue.serverTimestamp(),
            expiresAt,
          });

          return { closed: true as const, docId: day.ref.id, blockId: targetBlock.id };
        }
        return { closed: false as const, docId: null, blockId: null };
      });

      if (closedResult.closed) {
        logger.info('onExamResultCreatedAutoCloseTask closed matching program exam task', {
          examId,
          studentId,
          docId: closedResult.docId,
          blockId: closedResult.blockId,
        });
      }
    } catch (err) {
      logger.error('onExamResultCreatedAutoCloseTask failed', {
        examId,
        studentId,
        examDate,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
);
