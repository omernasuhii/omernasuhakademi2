// FILE: src/lib/services/study-sessions.service.ts
import {
  collection,
  doc,
  type DocumentData,
  increment,
  type QueryDocumentSnapshot,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from '@/lib/infra/firebase';
import { auditService } from '@/lib/services/audit.service';
import { formatIsoDateKey } from '@/lib/services/daily-program.service';
import { AppError, errorService } from '@/lib/services/error.service';
import {
  firestoreService,
  type WhereClause,
} from '@/lib/services/firestore.service';
import { authStore } from '@/lib/stores/auth.store';
import { AUDIT_ACTION_TYPES, type StudyToolType } from '@/lib/types/constants';
import type {
  DailyProgramTask,
  StudySessionDoc,
} from '@/lib/types/domains/academic';
import type { StreakInfo } from '@/lib/types/domains/identity';
import type { ISODateString, PaginatedResult } from '@/lib/types/primitives';
import { buildDailyProgramId } from '@/lib/utils/ids';
import {
  aggregateStudyStats,
  computeEarnedXp,
  computeFocusScore,
  computeNextStreakInfo,
  type ExamMetronomePresetKey,
  type StudyStatsAggregate,
} from '@/lib/utils/study-time';

export interface ListStudySessionsFilters {
  toolType?: StudyToolType | 'all';
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
  limit?: number;
}

export interface StudySessionLapEntry {
  lapNumber: number;
  lapSeconds: number;
  totalSeconds: number;
  recordedAtIso: string;
}

export interface RecordStudySessionInput {
  studentId: string;
  orgId: string | null;
  toolType: StudyToolType;
  plannedMinutes: number;
  actualSeconds: number;
  distractionCount: number;
  subjectId?: string | null;
  topicId?: string | null;
  dailyTaskId?: string | null;
  startedAtIso: string;
  endedAtIso: string;
  laps?: readonly StudySessionLapEntry[];
  presetCode?: ExamMetronomePresetKey | string | null;
}

export interface RecordStudySessionResult {
  sessionId: string;
  focusScore: number;
  earnedXp: number;
  nextStreak: StreakInfo;
  sessionDate: ISODateString;
}

export interface RecentStudyStatsResult {
  sessions: StudySessionDoc[];
  stats: StudyStatsAggregate;
}

function isMissingIndexError(err: unknown): boolean {
  if (err instanceof AppError) {
    return (
      err.code === 'FAILED_PRECONDITION' ||
      err.message.toLowerCase().includes('index')
    );
  }
  return err instanceof Error && err.message.toLowerCase().includes('index');
}

function getCreatedAtMillis(session: StudySessionDoc): number {
  const ts = session.createdAt;
  if (ts && typeof ts.toMillis === 'function') {
    return ts.toMillis();
  }
  return 0;
}

export const studySessionsService = {
  async listStudentStudySessionsPaginated(
    studentId: string,
    filters: ListStudySessionsFilters = {}
  ): Promise<
    PaginatedResult<StudySessionDoc, QueryDocumentSnapshot<DocumentData>>
  > {
    if (!studentId.trim()) {
      return {
        items: [],
        nextCursor: null,
        lastCursor: null,
        hasMore: false,
      };
    }

    const safeLimit = Math.min(50, Math.max(1, filters.limit ?? 25));
    const whereClauses: WhereClause[] = [
      { field: 'studentId', op: '==', value: studentId },
    ];
    if (filters.toolType && filters.toolType !== 'all') {
      whereClauses.push({
        field: 'toolType',
        op: '==',
        value: filters.toolType,
      });
    }

    try {
      return await firestoreService.getPaginated('study_sessions', {
        where: whereClauses,
        orderBy: [{ field: 'createdAt', direction: 'desc' }],
        limit: safeLimit,
        cursor: filters.cursor ?? null,
      });
    } catch (error) {
      if (!isMissingIndexError(error)) {
        throw error;
      }

      const fallback = await firestoreService.getPaginated('study_sessions', {
        where: [{ field: 'studentId', op: '==', value: studentId }],
        limit: 50,
      });

      const filtered = fallback.items
        .filter((item) =>
          filters.toolType && filters.toolType !== 'all'
            ? item.toolType === filters.toolType
            : true
        )
        .sort((a, b) => getCreatedAtMillis(b) - getCreatedAtMillis(a))
        .slice(0, safeLimit);

      return {
        items: filtered,
        nextCursor: null,
        lastCursor: null,
        hasMore: false,
      };
    }
  },

  async getRecentSessionsSummary(
    studentId: string,
    todayIsoDate: ISODateString = formatIsoDateKey(new Date()),
    limit = 50
  ): Promise<RecentStudyStatsResult> {
    if (!studentId.trim()) {
      return {
        sessions: [],
        stats: aggregateStudyStats([], todayIsoDate),
      };
    }

    const safeLimit = Math.min(50, Math.max(1, limit));
    let sessions: StudySessionDoc[] = [];

    try {
      const res = await firestoreService.getPaginated('study_sessions', {
        where: [{ field: 'studentId', op: '==', value: studentId }],
        orderBy: [{ field: 'createdAt', direction: 'desc' }],
        limit: safeLimit,
      });
      sessions = res.items;
    } catch (error) {
      if (!isMissingIndexError(error)) {
        throw error;
      }
      const fallback = await firestoreService.getPaginated('study_sessions', {
        where: [{ field: 'studentId', op: '==', value: studentId }],
        limit: safeLimit,
      });
      sessions = [...fallback.items].sort(
        (a, b) => getCreatedAtMillis(b) - getCreatedAtMillis(a)
      );
    }

    return {
      sessions,
      stats: aggregateStudyStats(sessions, todayIsoDate),
    };
  },

  async getTodayPublishedTasks(
    studentId: string,
    todayIsoDate: ISODateString = formatIsoDateKey(new Date())
  ): Promise<DailyProgramTask[]> {
    if (!studentId.trim()) return [];
    const programId = buildDailyProgramId(studentId, todayIsoDate);
    try {
      const program = await firestoreService.getById(
        'daily_programs',
        programId
      );
      if (!program || !program.isPublished) {
        return [];
      }
      return program.tasks ?? [];
    } catch (error) {
      void errorService.capture(error, {
        userId: studentId,
        collection: 'daily_programs',
        docId: programId,
        operation: 'studySessionsService.getTodayPublishedTasks',
      });
      return [];
    }
  },

  async recordCompletedStudySession(
    input: RecordStudySessionInput
  ): Promise<RecordStudySessionResult> {
    if (!input.studentId.trim()) {
      throw new AppError(
        'UNAUTHENTICATED',
        'Çalışma oturumu kaydetmek için oturum açmanız gerekir.'
      );
    }

    const roundedSeconds = Math.round(input.actualSeconds);
    if (!Number.isFinite(roundedSeconds) || roundedSeconds < 60) {
      throw new AppError(
        'INVALID_ARGUMENT',
        'En az 1 dakikalık (60 saniye) odaklanma oturumları kaydedilebilir.'
      );
    }

    const todayIsoDate = formatIsoDateKey(new Date());
    const safePlannedMinutes = Math.max(0, Math.round(input.plannedMinutes));
    const safeDistractions = Math.max(0, Math.round(input.distractionCount));

    const focusScore = computeFocusScore({
      toolType: input.toolType,
      plannedMinutes: safePlannedMinutes,
      actualSeconds: roundedSeconds,
      distractionCount: safeDistractions,
    });
    const earnedXp = computeEarnedXp(roundedSeconds, focusScore);

    const existingUser = await firestoreService
      .getById('users', input.studentId)
      .catch(() => null);
    const nextStreak = computeNextStreakInfo(
      existingUser?.streakInfo,
      todayIsoDate
    );

    const metadata: Record<string, unknown> = {
      plannedMinutes: safePlannedMinutes,
      distractionCount: safeDistractions,
      dailyTaskId: input.dailyTaskId?.trim() || null,
      startedAtIso: input.startedAtIso,
      endedAtIso: input.endedAtIso,
    };

    if (input.laps && input.laps.length > 0) {
      metadata.laps = input.laps.slice(0, 50);
    }
    if (input.presetCode?.trim()) {
      metadata.presetCode = input.presetCode.trim();
    }

    const sessionRef = doc(collection(db, 'study_sessions'));
    const { batch, commit } = firestoreService.createWriteBatch();

    batch.set(sessionRef, {
      id: sessionRef.id,
      orgId: input.orgId ?? null,
      studentId: input.studentId,
      subjectId: input.subjectId?.trim() || null,
      topicId: input.topicId?.trim() || null,
      toolType: input.toolType,
      sessionDate: todayIsoDate,
      durationSeconds: roundedSeconds,
      focusScore,
      metadata,
      createdAt: serverTimestamp(),
    });

    if (existingUser) {
      const userRef = doc(db, 'users', input.studentId);
      const userPatch: Record<string, unknown> = {
        streakInfo: {
          count: nextStreak.count,
          freezeRights: nextStreak.freezeRights ?? 1,
          lastActivityDate: nextStreak.lastActivityDate ?? todayIsoDate,
        },
        updatedAt: serverTimestamp(),
      };
      if (earnedXp > 0) {
        userPatch.xp = increment(earnedXp);
      }
      batch.update(userRef, userPatch);
    }

    await commit('studySessionsService.recordCompletedStudySession');

    await auditService.record({
      orgId: input.orgId ?? null,
      performedBy: input.studentId,
      actionType: AUDIT_ACTION_TYPES.CREATE,
      targetCollection: 'study_sessions',
      targetDocId: sessionRef.id,
      changesDiff: {
        toolType: {
          from: null,
          to: input.toolType,
          before: null,
          after: input.toolType,
        },
        durationSeconds: {
          from: null,
          to: roundedSeconds,
          before: null,
          after: roundedSeconds,
        },
        focusScore: {
          from: null,
          to: focusScore,
          before: null,
          after: focusScore,
        },
      },
    });

    await authStore.refreshIdentity();

    return {
      sessionId: sessionRef.id,
      focusScore,
      earnedXp,
      nextStreak,
      sessionDate: todayIsoDate,
    };
  },
};
