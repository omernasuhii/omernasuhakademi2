// FILE: src/lib/utils/exam-mastery.ts
import type { EnrichedStudentBook } from '@/lib/services/student-books.service';
import type {
  CurriculumSubjectDoc,
  CurriculumTopicDoc,
  ExamAnalysisDoc,
  ExamErrorItem,
} from '@/lib/types/domains/academic';

export type TopicMasteryTier =
  | 'critical_gap'
  | 'attention_speed'
  | 'developing'
  | 'mastered'
  | 'untested';

export interface TopicMasteryCell {
  topicId: string;
  topicName: string;
  subjectId: string;
  subjectName: string;
  importanceWeight: number;
  solvedQuestions: number;
  isBookCompleted: boolean;
  examErrorCount: number;
  dominantErrorReason: string | null;
  masteryTier: TopicMasteryTier;
}

export interface TopicMasteryHeatmapResult {
  cells: TopicMasteryCell[];
  summary: {
    totalTopics: number;
    criticalGapCount: number;
    attentionSpeedCount: number;
    masteredCount: number;
    developingCount: number;
    untestedCount: number;
    bookToNetAlignmentPct: number;
  };
}

const ATTENTION_SPEED_REASONS = new Set<string>([
  'dikkat_hatasi',
  'zaman_yetmedi',
  'okuma_hatasi',
  'islem_hatasi',
]);

export function computeTopicMasteryHeatmap(params: {
  levelId: string;
  subjects: readonly CurriculumSubjectDoc[];
  topics: readonly CurriculumTopicDoc[];
  analyses: readonly ExamAnalysisDoc[];
  studentBooks: readonly EnrichedStudentBook[];
}): TopicMasteryHeatmapResult {
  const subjectNameById = new Map<string, string>();
  for (const subject of params.subjects) {
    if (subject.levelIds.includes(params.levelId)) {
      subjectNameById.set(subject.id, subject.name);
    }
  }

  const bookSolvedByTopic = new Map<string, number>();
  const bookCompletedTopics = new Set<string>();

  for (const entry of params.studentBooks) {
    for (const [topicId, count] of Object.entries(
      entry.book.solvedCountsByTopic ?? {}
    )) {
      if (typeof count === 'number' && count > 0) {
        bookSolvedByTopic.set(
          topicId,
          (bookSolvedByTopic.get(topicId) ?? 0) + Math.round(count)
        );
      }
    }
    for (const completedId of entry.book.completedTopicIds ?? []) {
      bookCompletedTopics.add(completedId);
    }
  }

  const errorsByTopic = new Map<string, ExamErrorItem[]>();
  for (const analysis of params.analyses) {
    for (const item of Object.values(analysis.errorItems ?? {})) {
      if (!item?.topicId) continue;
      const list = errorsByTopic.get(item.topicId) ?? [];
      list.push(item);
      errorsByTopic.set(item.topicId, list);
    }
  }

  const cells: TopicMasteryCell[] = [];
  let criticalGapCount = 0;
  let attentionSpeedCount = 0;
  let masteredCount = 0;
  let developingCount = 0;
  let untestedCount = 0;
  let alignedTopics = 0;
  let activeStudiedTopics = 0;

  for (const topic of params.topics) {
    if (topic.levelId !== params.levelId) continue;
    const subjectName = subjectNameById.get(topic.subjectId) ?? topic.subjectId;
    const importanceWeight = topic.importanceWeight ?? 1;
    const solvedQuestions = bookSolvedByTopic.get(topic.id) ?? 0;
    const isBookCompleted = bookCompletedTopics.has(topic.id);
    const topicErrors = errorsByTopic.get(topic.id) ?? [];
    const examErrorCount = topicErrors.length;

    let dominantErrorReason: string | null = null;
    if (examErrorCount > 0) {
      const freq = new Map<string, number>();
      for (const err of topicErrors) {
        const key = err.errorReason || 'bilgi_eksigi';
        freq.set(key, (freq.get(key) ?? 0) + 1);
      }
      let bestCount = -1;
      for (const [reason, count] of freq.entries()) {
        if (count > bestCount) {
          bestCount = count;
          dominantErrorReason = reason;
        }
      }
    }

    let masteryTier: TopicMasteryTier;
    if (
      examErrorCount >= 3 ||
      (importanceWeight >= 4 && examErrorCount >= 2 && solvedQuestions < 60)
    ) {
      masteryTier = 'critical_gap';
      criticalGapCount += 1;
    } else if (
      examErrorCount >= 1 &&
      dominantErrorReason !== null &&
      ATTENTION_SPEED_REASONS.has(dominantErrorReason)
    ) {
      masteryTier = 'attention_speed';
      attentionSpeedCount += 1;
    } else if (
      examErrorCount === 0 &&
      (solvedQuestions >= 50 || isBookCompleted)
    ) {
      masteryTier = 'mastered';
      masteredCount += 1;
    } else if (solvedQuestions > 0 || examErrorCount > 0) {
      masteryTier = 'developing';
      developingCount += 1;
    } else {
      masteryTier = 'untested';
      untestedCount += 1;
    }

    if (solvedQuestions >= 30 || isBookCompleted) {
      activeStudiedTopics += 1;
      if (examErrorCount <= 1) {
        alignedTopics += 1;
      }
    }

    cells.push({
      topicId: topic.id,
      topicName: topic.name,
      subjectId: topic.subjectId,
      subjectName,
      importanceWeight,
      solvedQuestions,
      isBookCompleted,
      examErrorCount,
      dominantErrorReason,
      masteryTier,
    });
  }

  const bookToNetAlignmentPct =
    activeStudiedTopics > 0
      ? Math.round((alignedTopics / activeStudiedTopics) * 100)
      : 0;

  return {
    cells,
    summary: {
      totalTopics: cells.length,
      criticalGapCount,
      attentionSpeedCount,
      masteredCount,
      developingCount,
      untestedCount,
      bookToNetAlignmentPct,
    },
  };
}
