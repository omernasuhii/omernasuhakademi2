// FILE: functions/src/program/nightly-streak.cron.ts
import type { DocumentData, DocumentReference, DocumentSnapshot, QueryDocumentSnapshot } from 'firebase-admin/firestore';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { db, FieldValue } from '../infra/firebase-admin.js';
import { buildTtlTimestamp } from '../utils/link-guards.js';
import {
  evaluateStudentNightlyStreak, findOverdueUnpenalizedExamBlocks, normalizeStudentStreakState,
  type ExamAwaitingCandidate, type NightlyStreakEvaluationResult, type OverdueExamPenaltyCandidate,
} from './nightly-streak-rules.js';
import {
  AUDIT_LOGS_COLLECTION, buildServerWeeklyProgramDocId, cleanTextField,
  computeServerProgramContentHash, computeServerSingleDayWeightedMetrics, computeServerWeeklySummary,
  getServerDayOfWeekFromIsoDate, getServerIstanbulTodayIso, isPlainRecord, resolveServerIstanbulWeek,
  sanitizeServerProgramBlock, shiftServerIstanbulWeek, sortServerProgramBlocks, stripUndefinedDeepServer,
  USERS_COLLECTION, WEEKLY_PROGRAMS_COLLECTION, type ServerWeeklyProgramBlock,
} from './weekly-program-server-helpers.js';

const NOTIFICATIONS_COLLECTION = 'notifications' as const;
const PAGE_SIZE = 200;
const MAX_PAGES = 25;

interface WeekProgramSnapshotContext {
  programId: string; weekStartIso: string; ref: DocumentReference;
  isPublishedActive: boolean; blocks: ServerWeeklyProgramBlock[]; authorizedCoachUids: string[];
}
interface StudentTransactionOutcome {
  evaluated: boolean; evaluation: NightlyStreakEvaluationResult | null;
  authorizedCoachUids: string[]; studentDisplayName: string;
}
interface CronRunSummary {
  todayIso: string; evaluatedStudents: number; alreadyEvaluated: number; restDays: number;
  incremented: number; freezesEarned: number; freezesConsumed: number; broken: number;
  examPenaltiesApplied: number; failedStudents: number; durationMs: number;
}

function parsePublishedWeekContext(
  snap: DocumentSnapshot, programId: string, weekStartIso: string, studentUid: string
): WeekProgramSnapshotContext {
  const data = snap.exists ? snap.data() : undefined;
  if (!snap.exists || !data || data.isDeleted === true || data.publishState === 'draft') {
    return { programId, weekStartIso, ref: snap.ref, isPublishedActive: false, blocks: [], authorizedCoachUids: [] };
  }
  const rawBlocks = Array.isArray(data.blocks) ? data.blocks : [];
  const blocks: ServerWeeklyProgramBlock[] = [];
  for (let i = 0; i < rawBlocks.length; i += 1) {
    try { blocks.push(sanitizeServerProgramBlock(rawBlocks[i], studentUid, i)); } catch { /* skip malformed legacy row */ }
  }
  const coaches = Array.isArray(data.authorizedCoachUids)
    ? Array.from(new Set(data.authorizedCoachUids.map((u: unknown) => cleanTextField(u, 128)).filter((u): u is string => u !== null))).sort()
    : [];
  return { programId, weekStartIso, ref: snap.ref, isPublishedActive: true, blocks, authorizedCoachUids: coaches };
}

function toExamCandidates(ctx: WeekProgramSnapshotContext): ExamAwaitingCandidate[] {
  if (!ctx.isPublishedActive) return [];
  return ctx.blocks
    .filter((b) => b.status === 'awaiting_result')
    .map((b) => ({
      programId: ctx.programId, weekStartIso: ctx.weekStartIso, blockId: b.id, title: b.title,
      status: b.status, awaitingResultSinceIso: b.awaitingResultSinceIso,
      linkedExamResultId: b.linkedExamResultId, examPenaltyAppliedAtIso: b.examPenaltyAppliedAtIso,
    }));
}

function resolveStudentDisplayName(userData: DocumentData | undefined): string {
  const fullName = cleanTextField(userData?.fullName, 120) ?? cleanTextField(userData?.displayName, 120);
  if (fullName) return fullName;
  const combined = `${cleanTextField(userData?.firstName, 60) ?? ''} ${cleanTextField(userData?.lastName, 60) ?? ''}`.trim();
  return combined || 'Öğrenci';
}

async function writeInAppNotification(p: {
  id: string; userId: string; title: string; body: string; category: 'reminder' | 'exam'; actionUrl: string;
}): Promise<void> {
  await db.collection(NOTIFICATIONS_COLLECTION).doc(p.id).set(stripUndefinedDeepServer({
    id: p.id, userId: p.userId, title: p.title, body: p.body, category: p.category,
    read: false, urgent: false, actionUrl: p.actionUrl, isDeleted: false,
    createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), expiresAt: buildTtlTimestamp(60),
  }), { merge: true });
}

async function writeQuietHoursNotifications(params: {
  studentUid: string; todayIso: string; studentDisplayName: string;
  evaluation: NightlyStreakEvaluationResult; authorizedCoachUids: readonly string[];
}): Promise<void> {
  const { studentUid, todayIso, studentDisplayName, evaluation, authorizedCoachUids } = params;
  if (evaluation.outcome === 'freeze_consumed') {
    await writeInAppNotification({
      id: `notif_streak_${studentUid}_${todayIso}`, userId: studentUid, category: 'reminder', actionUrl: '/ogrenci/program',
      title: 'Serin Dondurma Hakkıyla Korundu',
      body: `${evaluation.streakAfter} günlük serin otomatik dondurma hakkınla korundu. Kalan dondurma hakkın: ${evaluation.nextState.streakFreezeCount}.`,
    });
    return;
  }
  if (evaluation.outcome === 'streak_broken') {
    await writeInAppNotification({
      id: `notif_streak_${studentUid}_${todayIso}`, userId: studentUid, category: 'reminder', actionUrl: '/ogrenci/program',
      title: 'Günlük Seri Sıfırlandı',
      body: `Bugün %85 ağırlıklı tamamlama eşiğine ulaşılamadığı için ${evaluation.streakBefore} günlük serin sıfırlandı. Yarın yeniden başlayabilirsin.`,
    });
    return;
  }
  if (evaluation.outcome === 'exam_penalty_applied') {
    const examTitles = evaluation.penalizedExams.map((e: OverdueExamPenaltyCandidate) => e.title).slice(0, 3).join(', ');
    await writeInAppNotification({
      id: `notif_streak_penalty_${studentUid}_${todayIso}`, userId: studentUid, category: 'exam', actionUrl: '/ogrenci/denemeler',
      title: '5 Gündür Sonuçsuz Deneme Nedeniyle Seri Cezası Uygulandı',
      body: `Sonucu girilmeyen deneme görevi (${examTitles}) nedeniyle serin sıfırlandı. Sonucunu girdiğinde görevin kilidi açılacaktır.`,
    });
    for (const coachUid of authorizedCoachUids) {
      await writeInAppNotification({
        id: `notif_coach_exam_penalty_${coachUid}_${studentUid}_${todayIso}`, userId: coachUid, category: 'exam', actionUrl: '/koc/ogrenciler',
        title: 'Öğrenci Deneme Sonucu 5 Günü Aştı',
        body: `${studentDisplayName} için sonucu girilmeyen deneme (${examTitles}) nedeniyle otomatik seri cezası uygulandı.`,
      });
    }
  }
}

async function evaluateSingleStudentNightly(params: {
  studentUid: string; todayIso: string; todayDayOfWeek: number;
  currentWeekStartIso: string; previousWeekStartIso: string;
}): Promise<StudentTransactionOutcome> {
  const { studentUid, todayIso, todayDayOfWeek, currentWeekStartIso, previousWeekStartIso } = params;
  const userRef = db.collection(USERS_COLLECTION).doc(studentUid);
  const currentProgramId = buildServerWeeklyProgramDocId(studentUid, currentWeekStartIso);
  const previousProgramId = buildServerWeeklyProgramDocId(studentUid, previousWeekStartIso);
  const currentProgRef = db.collection(WEEKLY_PROGRAMS_COLLECTION).doc(currentProgramId);
  const previousProgRef = db.collection(WEEKLY_PROGRAMS_COLLECTION).doc(previousProgramId);

  return db.runTransaction(async (tx) => {
    const [userSnap, currentProgSnap, previousProgSnap] = await Promise.all([
      tx.get(userRef), tx.get(currentProgRef), tx.get(previousProgRef),
    ]);
    const userData = userSnap.exists ? userSnap.data() : undefined;
    if (!userSnap.exists || !userData || userData.isDeleted === true) {
      return { evaluated: false, evaluation: null, authorizedCoachUids: [], studentDisplayName: 'Öğrenci' };
    }
    const studentDisplayName = resolveStudentDisplayName(userData);
    const previousState = normalizeStudentStreakState(userData.streak);
    if (previousState.lastEvaluatedDateIso === todayIso) {
      return { evaluated: false, evaluation: null, authorizedCoachUids: [], studentDisplayName };
    }

    const currentCtx = parsePublishedWeekContext(currentProgSnap, currentProgramId, currentWeekStartIso, studentUid);
    const previousCtx = parsePublishedWeekContext(previousProgSnap, previousProgramId, previousWeekStartIso, studentUid);
    const todayMetrics = computeServerSingleDayWeightedMetrics({ dayOfWeek: todayDayOfWeek, blocks: currentCtx.blocks });
    const overdueExams = findOverdueUnpenalizedExamBlocks({
      candidates: [...toExamCandidates(currentCtx), ...toExamCandidates(previousCtx)],
      todayIstanbulIso: todayIso,
    });
    const evaluation = evaluateStudentNightlyStreak({
      todayIstanbulIso: todayIso, previousState,
      hasActiveTasksToday: todayMetrics.hasActiveTasks,
      weightedCompletionPercentToday: todayMetrics.weightedCompletionPercent,
      overdueUnpenalizedExams: overdueExams,
    });
    if (!evaluation.shouldPersist) {
      return { evaluated: false, evaluation, authorizedCoachUids: [], studentDisplayName };
    }

    tx.set(userRef, stripUndefinedDeepServer({
      streak: { ...evaluation.nextState, updatedAt: FieldValue.serverTimestamp() },
      currentStreak: evaluation.nextState.currentStreak,
      longestStreak: evaluation.nextState.longestStreak,
      streakFreezeCount: evaluation.nextState.streakFreezeCount,
      updatedAt: FieldValue.serverTimestamp(),
    }), { merge: true });

    const coachUidSet = new Set<string>([...currentCtx.authorizedCoachUids, ...previousCtx.authorizedCoachUids]);
    if (evaluation.penalizedExams.length > 0) {
      const penalizedByProgram = new Map<string, Set<string>>();
      for (const item of evaluation.penalizedExams) {
        const set = penalizedByProgram.get(item.programId) ?? new Set<string>();
        set.add(item.blockId);
        penalizedByProgram.set(item.programId, set);
      }
      for (const ctx of [currentCtx, previousCtx]) {
        const blockIds = penalizedByProgram.get(ctx.programId);
        if (!ctx.isPublishedActive || !blockIds || blockIds.size === 0) continue;
        const stampedBlocks = sortServerProgramBlocks(
          ctx.blocks.map((blk) => (blockIds.has(blk.id) ? { ...blk, examPenaltyAppliedAtIso: todayIso } : blk))
        );
        tx.update(ctx.ref, stripUndefinedDeepServer({
          blocks: stampedBlocks,
          summary: computeServerWeeklySummary(ctx.weekStartIso, stampedBlocks),
          contentHash: computeServerProgramContentHash(ctx.weekStartIso, stampedBlocks),
          updatedAt: FieldValue.serverTimestamp(),
        }));
      }
    }
    return { evaluated: true, evaluation, authorizedCoachUids: Array.from(coachUidSet).sort(), studentDisplayName };
  });
}

/** Her gece İstanbul 23:00'te aktif öğrencilerin günlük %85 seri, dondurma ve 5-gün deneme cezası durumunu senkronize eder. */
export const nightlyStreakSyncCron = onSchedule(
  {
    schedule: '0 23 * * *', timeZone: 'Europe/Istanbul', region: 'europe-west1',
    maxInstances: 1, memory: '512MiB', timeoutSeconds: 540,
  },
  async () => {
    const startedMs = Date.now();
    const todayIso = getServerIstanbulTodayIso(new Date());
    const todayDayOfWeek = getServerDayOfWeekFromIsoDate(todayIso);
    const currentWeek = resolveServerIstanbulWeek(todayIso);
    const previousWeek = shiftServerIstanbulWeek(currentWeek.weekStartIso, -1);

    const summary: CronRunSummary = {
      todayIso, evaluatedStudents: 0, alreadyEvaluated: 0, restDays: 0, incremented: 0,
      freezesEarned: 0, freezesConsumed: 0, broken: 0, examPenaltiesApplied: 0, failedStudents: 0, durationMs: 0,
    };

    let lastDoc: QueryDocumentSnapshot | null = null;
    for (let page = 0; page < MAX_PAGES; page += 1) {
      let query = db.collection(USERS_COLLECTION).where('roleId', '==', 'student').limit(PAGE_SIZE);
      if (lastDoc) query = query.startAfter(lastDoc);
      const snap = await query.get();
      if (snap.empty) break;

      for (const userDoc of snap.docs) {
        const uData = userDoc.data();
        if (uData.isDeleted === true || uData.status === 'archived' || uData.status === 'suspended') continue;
        if (isPlainRecord(uData.streak) && uData.streak.lastEvaluatedDateIso === todayIso) {
          summary.alreadyEvaluated += 1;
          continue;
        }
        try {
          const outcome = await evaluateSingleStudentNightly({
            studentUid: userDoc.id, todayIso, todayDayOfWeek,
            currentWeekStartIso: currentWeek.weekStartIso, previousWeekStartIso: previousWeek.weekStartIso,
          });
          if (!outcome.evaluated || !outcome.evaluation) { summary.alreadyEvaluated += 1; continue; }
          summary.evaluatedStudents += 1;
          const ev = outcome.evaluation;
          if (ev.outcome === 'rest_day') summary.restDays += 1;
          else if (ev.outcome === 'streak_incremented') summary.incremented += 1;
          else if (ev.outcome === 'freeze_consumed') summary.freezesConsumed += 1;
          else if (ev.outcome === 'streak_broken') summary.broken += 1;
          else if (ev.outcome === 'exam_penalty_applied') summary.examPenaltiesApplied += 1;
          if (ev.earnedFreezeToday) summary.freezesEarned += 1;

          if (ev.outcome === 'freeze_consumed' || ev.outcome === 'streak_broken' || ev.outcome === 'exam_penalty_applied') {
            try {
              await writeQuietHoursNotifications({
                studentUid: userDoc.id, todayIso, studentDisplayName: outcome.studentDisplayName,
                evaluation: ev, authorizedCoachUids: outcome.authorizedCoachUids,
              });
            } catch { /* bildirim hatası seri güncellemesini geri almaz */ }
          }
        } catch (err: unknown) {
          summary.failedStudents += 1;
          console.error('[nightlyStreakSyncCron] student evaluation failed', { studentUid: userDoc.id, todayIso, error: err instanceof Error ? err.message : 'UNKNOWN_ERROR' });
        }
      }
      lastDoc = snap.docs[snap.docs.length - 1];
      if (snap.size < PAGE_SIZE) break;
    }

    summary.durationMs = Date.now() - startedMs;
    try {
      const auditRef = db.collection(AUDIT_LOGS_COLLECTION).doc();
      await auditRef.set(stripUndefinedDeepServer({
        id: auditRef.id, action: 'nightly_streak_cron_completed', actorUid: 'system_cron', actorRoleId: 'system',
        targetCollection: USERS_COLLECTION, targetId: `nightly_streak_${todayIso}`, details: summary,
        createdAt: FieldValue.serverTimestamp(), expiresAt: buildTtlTimestamp(180),
      }));
    } catch (err: unknown) {
      console.error('[nightlyStreakSyncCron] audit log write failed', { todayIso, error: err instanceof Error ? err.message : 'UNKNOWN_ERROR' });
    }
    console.info('[nightlyStreakSyncCron] completed', summary);
  }
);
