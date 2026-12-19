// FILE: src/lib/utils/exam-analytics.ts
import { EXAM_TYPES } from '@/lib/types/constants';
import type {
  CurriculumLevelDoc,
  ExamAnalysisDoc,
  ExamResultDoc,
  ExamSubjectScore,
} from '@/lib/types/domains/academic';
import {
  calculateDynamicNetScore,
  resolveExamRulesForLevel,
} from './taxonomy-resolver';

export {
  computeTopicMasteryHeatmap,
  type TopicMasteryCell,
  type TopicMasteryHeatmapResult,
  type TopicMasteryTier,
} from './exam-mastery';

export const ERROR_REASON_KEYS = [
  'bilgi_eksigi',
  'dikkat_hatasi',
  'islem_hatasi',
  'yorum_hatasi',
  'zaman_yetmedi',
  'okuma_hatasi',
] as const;

export type ErrorReasonKey = (typeof ERROR_REASON_KEYS)[number];

export const EXAM_TYPE_KEYS = [
  EXAM_TYPES.TYT_GENEL,
  EXAM_TYPES.AYT_GENEL,
  EXAM_TYPES.TYT_BRANS,
  EXAM_TYPES.LGS,
  EXAM_TYPES.YDT,
  'kpss',
] as const;

export type ExamTypeOption = (typeof EXAM_TYPE_KEYS)[number];

export interface SubjectScoreInputRow {
  subjectId: string;
  correct: number;
  wrong: number;
  empty: number;
}

export interface ComputedExamTotals {
  scores: Record<string, ExamSubjectScore>;
  totalCorrect: number;
  totalWrong: number;
  totalEmpty: number;
  totalNet: number;
}

export interface ErrorReasonAggregate {
  reason: ErrorReasonKey | string;
  count: number;
  percentage: number;
  estimatedNetLoss: number;
}

export interface RecurringErrorTopicAggregate {
  subjectId: string;
  topicId: string;
  totalWrong: number;
  dominantReason: string;
  affectedExamCount: number;
  questionVaultCount: number;
  reasonCounts: Record<string, number>;
}

export interface ErrorAnalysisAggregateResult {
  totalErrors: number;
  questionVaultCount: number;
  reasonBreakdown: ErrorReasonAggregate[];
  recurringErrorTopics: RecurringErrorTopicAggregate[];
}

export interface NetTrendPoint {
  examId: string;
  examName: string;
  examDate: string;
  examType: string;
  net: number;
  deltaFromPrev: number | null;
  movingAvg3: number;
}

function clampNonNegativeInt(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.round(value));
}

function roundTwoDecimals(value: number): number {
  return Math.round(value * 100) / 100;
}

export function examTypeToLevelId(examType: string): string {
  const normalized = examType.trim().toLowerCase();
  if (!normalized) return 'tyt';
  if (normalized.endsWith('_genel') || normalized.endsWith('_brans')) {
    return normalized.replace(/_(genel|brans)$/, '');
  }
  return normalized;
}

export function resolvePenaltyDivisorInput(
  levelDocOrDivisor?: Pick<CurriculumLevelDoc, 'examRules'> | number | null
): number {
  if (typeof levelDocOrDivisor === 'number') {
    return Number.isFinite(levelDocOrDivisor) ? levelDocOrDivisor : 4;
  }
  return resolveExamRulesForLevel(levelDocOrDivisor ?? null).wrongToCorrectDivisor;
}

export function calculateSubjectNet(
  _levelOrExamType: string,
  correct: number,
  wrong: number,
  levelDocOrDivisor?: Pick<CurriculumLevelDoc, 'examRules'> | number | null
): number {
  const safeCorrect = clampNonNegativeInt(correct);
  const safeWrong = clampNonNegativeInt(wrong);
  const penaltyDivisor = resolvePenaltyDivisorInput(levelDocOrDivisor);
  return calculateDynamicNetScore(safeCorrect, safeWrong, penaltyDivisor);
}

export function computeExamTotals(
  levelOrExamType: string,
  rows: readonly SubjectScoreInputRow[],
  levelDocOrDivisor?: Pick<CurriculumLevelDoc, 'examRules'> | number | null
): ComputedExamTotals {
  const scores: Record<string, ExamSubjectScore> = {};
  let totalCorrect = 0;
  let totalWrong = 0;
  let totalEmpty = 0;
  let totalNetRaw = 0;

  for (const row of rows) {
    const subjectId = row.subjectId.trim();
    if (!subjectId) continue;

    const correct = clampNonNegativeInt(row.correct);
    const wrong = clampNonNegativeInt(row.wrong);
    const empty = clampNonNegativeInt(row.empty);
    if (correct === 0 && wrong === 0 && empty === 0) {
      continue;
    }

    const net = calculateSubjectNet(
      levelOrExamType,
      correct,
      wrong,
      levelDocOrDivisor
    );
    scores[subjectId] = { correct, wrong, empty, net };
    totalCorrect += correct;
    totalWrong += wrong;
    totalEmpty += empty;
    totalNetRaw += net;
  }

  return {
    scores,
    totalCorrect,
    totalWrong,
    totalEmpty,
    totalNet: roundTwoDecimals(totalNetRaw),
  };
}

export function summarizeExamScores(
  scores: Record<string, ExamSubjectScore> | undefined | null
): {
  totalCorrect: number;
  totalWrong: number;
  totalEmpty: number;
  totalNet: number;
} {
  if (!scores) {
    return { totalCorrect: 0, totalWrong: 0, totalEmpty: 0, totalNet: 0 };
  }
  let totalCorrect = 0;
  let totalWrong = 0;
  let totalEmpty = 0;
  let totalNet = 0;

  for (const score of Object.values(scores)) {
    totalCorrect += clampNonNegativeInt(score.correct);
    totalWrong += clampNonNegativeInt(score.wrong);
    totalEmpty += clampNonNegativeInt(score.empty);
    totalNet += Number.isFinite(score.net) ? score.net : 0;
  }

  return {
    totalCorrect,
    totalWrong,
    totalEmpty,
    totalNet: roundTwoDecimals(totalNet),
  };
}

export function aggregateErrorReasons(
  analyses: readonly ExamAnalysisDoc[],
  examTypesByResultId?: ReadonlyMap<string, string>,
  levelsById?: ReadonlyMap<string, Pick<CurriculumLevelDoc, 'examRules'>>
): ErrorAnalysisAggregateResult {
  const reasonCounts = new Map<string, number>();
  const reasonNetLosses = new Map<string, number>();

  for (const key of ERROR_REASON_KEYS) {
    reasonCounts.set(key, 0);
    reasonNetLosses.set(key, 0);
  }

  interface TopicBucket {
    subjectId: string;
    topicId: string;
    totalWrong: number;
    examResultIds: Set<string>;
    questionVaultCount: number;
    reasonCounts: Record<string, number>;
  }

  const topicMap = new Map<string, TopicBucket>();
  let totalErrors = 0;
  let questionVaultCount = 0;

  for (const analysis of analyses) {
    const examType = examTypesByResultId?.get(analysis.examResultId) ?? '';
    const levelId = examTypeToLevelId(examType);
    const levelDoc = levelsById?.get(levelId) ?? levelsById?.get(examType) ?? null;
    const divisor = resolveExamRulesForLevel(levelDoc).wrongToCorrectDivisor;
    const netLossPerWrong = divisor <= 0 ? 1 : 1 + 1 / divisor;

    const items = Object.values(analysis.errorItems ?? {});
    for (const item of items) {
      if (!item || !item.subjectId || !item.topicId) continue;
      totalErrors += 1;
      if (item.questionVaultId) {
        questionVaultCount += 1;
      }

      const reason = item.errorReason || 'bilgi_eksigi';
      reasonCounts.set(reason, (reasonCounts.get(reason) ?? 0) + 1);
      reasonNetLosses.set(
        reason,
        (reasonNetLosses.get(reason) ?? 0) + netLossPerWrong
      );

      const topicKey = `${item.subjectId}::${item.topicId}`;
      const existing = topicMap.get(topicKey) ?? {
        subjectId: item.subjectId,
        topicId: item.topicId,
        totalWrong: 0,
        examResultIds: new Set<string>(),
        questionVaultCount: 0,
        reasonCounts: {},
      };

      existing.totalWrong += 1;
      existing.examResultIds.add(analysis.examResultId);
      if (item.questionVaultId) {
        existing.questionVaultCount += 1;
      }
      existing.reasonCounts[reason] = (existing.reasonCounts[reason] ?? 0) + 1;
      topicMap.set(topicKey, existing);
    }
  }

  const reasonBreakdown: ErrorReasonAggregate[] = Array.from(
    reasonCounts.entries()
  )
    .map(([reason, count]) => ({
      reason,
      count,
      percentage: totalErrors > 0 ? Math.round((count / totalErrors) * 100) : 0,
      estimatedNetLoss: roundTwoDecimals(reasonNetLosses.get(reason) ?? 0),
    }))
    .sort((a, b) => b.count - a.count);

  const recurringErrorTopics: RecurringErrorTopicAggregate[] = Array.from(
    topicMap.values()
  )
    .map((bucket) => {
      let dominantReason = 'bilgi_eksigi';
      let maxReasonCount = -1;
      for (const [reason, count] of Object.entries(bucket.reasonCounts)) {
        if (count > maxReasonCount) {
          maxReasonCount = count;
          dominantReason = reason;
        }
      }
      return {
        subjectId: bucket.subjectId,
        topicId: bucket.topicId,
        totalWrong: bucket.totalWrong,
        dominantReason,
        affectedExamCount: bucket.examResultIds.size,
        questionVaultCount: bucket.questionVaultCount,
        reasonCounts: bucket.reasonCounts,
      };
    })
    .sort((a, b) => b.totalWrong - a.totalWrong);

  return {
    totalErrors,
    questionVaultCount,
    reasonBreakdown,
    recurringErrorTopics,
  };
}

export function buildNetTrendSeries(
  examResults: readonly ExamResultDoc[],
  subjectId?: string
): NetTrendPoint[] {
  const sortedAsc = [...examResults].sort((a, b) =>
    a.examDate.localeCompare(b.examDate)
  );
  const useSubject = Boolean(subjectId && subjectId !== 'all');
  const points: NetTrendPoint[] = [];

  for (const exam of sortedAsc) {
    let netValue: number;
    if (useSubject && subjectId) {
      const subjectScore = exam.scores?.[subjectId];
      if (!subjectScore) continue;
      netValue = subjectScore.net;
    } else {
      netValue = exam.totalNet;
    }

    const prev = points[points.length - 1];
    const deltaFromPrev = prev
      ? roundTwoDecimals(netValue - prev.net)
      : null;

    const windowStart = Math.max(0, points.length - 2);
    const windowNets = [...points.slice(windowStart).map((p) => p.net), netValue];
    const movingAvg3 = roundTwoDecimals(
      windowNets.reduce((sum, n) => sum + n, 0) / windowNets.length
    );

    points.push({
      examId: exam.id,
      examName: exam.examName,
      examDate: exam.examDate,
      examType: exam.examType,
      net: roundTwoDecimals(netValue),
      deltaFromPrev,
      movingAvg3,
    });
  }

  return points;
}
