// FILE: src/components/exams/ExamSubjectScoresTable.tsx
import React from 'react';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  CurriculumLevelDoc,
  CurriculumSubjectDoc,
} from '@/lib/types/domains/academic';
import { calculateSubjectNet } from '@/lib/utils/exam-analytics';
import { resolveExamRulesForLevel } from '@/lib/utils/taxonomy-resolver';

export interface SubjectCountMap {
  [subjectId: string]: { correct: number; wrong: number; empty: number };
}

export interface ExamSubjectScoresTableProps {
  examType: string;
  targetLevelId: string;
  levelDoc?: CurriculumLevelDoc | null;
  subjects: readonly CurriculumSubjectDoc[];
  scoreMap: SubjectCountMap;
  onChangeCount: (
    subjectId: string,
    field: 'correct' | 'wrong' | 'empty',
    rawValue: string
  ) => void;
}

export const ExamSubjectScoresTable: React.FC<ExamSubjectScoresTableProps> = ({
  examType,
  targetLevelId: _targetLevelId,
  levelDoc = null,
  subjects,
  scoreMap,
  onChangeCount,
}) => {
  const { t } = useI18nStore();
  const examRules = resolveExamRulesForLevel(levelDoc ?? null);
  const penaltyRuleLabel =
    examRules.wrongToCorrectDivisor <= 0
      ? t('taxonomyAdmin.penaltyRuleZero')
      : t('taxonomyAdmin.penaltyRuleDynamic', {
          divisor: examRules.wrongToCorrectDivisor,
        });

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
          {t('exams.subjectScoresSectionTitle')}
        </p>
        <span className="text-xs text-[var(--text-muted)]">
          {penaltyRuleLabel}
        </span>
      </div>

      <div className="overflow-x-auto rounded-[var(--radius-md)] border border-[var(--border-subtle)]">
        <table className="w-full text-sm">
          <thead className="bg-[var(--bg-surface-muted)] text-xs text-[var(--text-muted)]">
            <tr>
              <th className="px-3 py-2 text-left font-medium">
                {t('exams.subjectColumn')}
              </th>
              <th className="px-2 py-2 text-center font-medium w-20">
                {t('exams.correctShort')}
              </th>
              <th className="px-2 py-2 text-center font-medium w-20">
                {t('exams.wrongShort')}
              </th>
              <th className="px-2 py-2 text-center font-medium w-20">
                {t('exams.emptyShort')}
              </th>
              <th className="px-3 py-2 text-right font-medium w-24">
                {t('exams.netUnit')}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {subjects.map((sub) => {
              const row = scoreMap[sub.id] ?? { correct: 0, wrong: 0, empty: 0 };
              const net = calculateSubjectNet(
                examType,
                row.correct,
                row.wrong,
                levelDoc
              );
              return (
                <tr key={sub.id}>
                  <td className="px-3 py-2 font-medium text-[var(--text-primary)]">
                    {sub.name}
                  </td>
                  {(['correct', 'wrong', 'empty'] as const).map((field) => (
                    <td key={field} className="px-2 py-1.5">
                      <input
                        type="number"
                        min={0}
                        max={200}
                        value={row[field] || ''}
                        placeholder="0"
                        onChange={(e) => onChangeCount(sub.id, field, e.target.value)}
                        aria-label={`${sub.name} ${field}`}
                        className="w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-center font-mono tabular-nums text-[var(--text-primary)]"
                      />
                    </td>
                  ))}
                  <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-[var(--text-primary)]">
                    {net.toFixed(2)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
