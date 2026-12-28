// FILE: src/components/exams/ExamSubjectScoresTable.tsx
import React from 'react';
import { AlertCircle } from 'lucide-react';
import { Badge } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  CurriculumLevelDoc,
  CurriculumSubjectDoc,
} from '@/lib/types/domains/academic';
import { calculateSubjectNet } from '@/lib/utils/exam-analytics';
import type {
  ResolvedLevelSubject,
  SubjectRowValidationErrorCode,
} from '@/lib/utils/exam-blueprint';
import { resolveExamRulesForLevel } from '@/lib/utils/taxonomy-resolver';

export interface SubjectCountMap {
  [subjectId: string]: { correct: number; wrong: number; empty: number };
}

export interface ExamSubjectScoresTableProps {
  examType: string;
  targetLevelId: string;
  levelDoc?: CurriculumLevelDoc | null;
  subjects?: readonly CurriculumSubjectDoc[];
  resolvedSubjects?: readonly ResolvedLevelSubject[];
  rowErrors?: Readonly<Record<string, SubjectRowValidationErrorCode>>;
  effectiveTotalQuestions?: number;
  studentTrackLabel?: string | null;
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
  subjects = [],
  resolvedSubjects,
  rowErrors = {},
  effectiveTotalQuestions = 0,
  studentTrackLabel = null,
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

  const displayRows: readonly ResolvedLevelSubject[] =
    resolvedSubjects && resolvedSubjects.length > 0
      ? resolvedSubjects
      : subjects.map((sub, idx) => ({
          subjectId: sub.id,
          subjectName: sub.name,
          maxQuestions: examRules.subjectQuestionLimits?.[sub.id] ?? 0,
          orderIndex: sub.sortOrder ?? (idx + 1) * 10,
          applicableTrackIds: [...(sub.applicableTrackIds ?? [])],
          isOptional: false,
        }));

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
          {t('exams.subjectScoresSectionTitle')}
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          {effectiveTotalQuestions > 0 && (
            <Badge tone="accent" size="sm">
              {t('examBlueprint.examEntryTotalQuestionsBadge', {
                count: effectiveTotalQuestions,
              })}
            </Badge>
          )}
          {studentTrackLabel && (
            <Badge tone="info" size="sm">
              {studentTrackLabel}
            </Badge>
          )}
          <Badge tone="neutral" size="sm">
            {penaltyRuleLabel}
          </Badge>
        </div>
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
            {displayRows.map((sub) => {
              const row = scoreMap[sub.subjectId] ?? {
                correct: 0,
                wrong: 0,
                empty: 0,
              };
              const hasLimit = sub.maxQuestions > 0;
              const errorCode = rowErrors[sub.subjectId];
              const net = calculateSubjectNet(
                examType,
                row.correct,
                row.wrong,
                levelDoc
              );
              const isAutoBlank = hasLimit;

              return (
                <tr
                  key={sub.subjectId}
                  className={
                    errorCode ? 'bg-[var(--status-danger-soft)]' : undefined
                  }
                >
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-medium text-[var(--text-primary)]">
                        {sub.subjectName}
                      </span>
                      {hasLimit && (
                        <span className="text-[length:var(--text-xs)] font-mono tabular-nums text-[var(--text-muted)]">
                          ({t('examBlueprint.questionLimitParen', {
                            count: sub.maxQuestions,
                          })})
                        </span>
                      )}
                    </div>
                    {errorCode && (
                      <p className="mt-1 inline-flex items-center gap-1 text-[length:var(--text-xs)] font-medium text-[var(--status-danger)]">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          {errorCode === 'EXCEEDS_MAX_QUESTIONS'
                            ? t('examBlueprint.rowExceedsLimitError', {
                                max: sub.maxQuestions,
                              })
                            : t('examBlueprint.rowNegativeValueError')}
                        </span>
                      </p>
                    )}
                  </td>

                  {(['correct', 'wrong'] as const).map((field) => (
                    <td key={field} className="px-2 py-1.5">
                      <input
                        type="number"
                        min={0}
                        max={hasLimit ? sub.maxQuestions : 300}
                        value={row[field] || ''}
                        placeholder="0"
                        onChange={(e) =>
                          onChangeCount(sub.subjectId, field, e.target.value)
                        }
                        aria-label={`${sub.subjectName} ${field}`}
                        className={`w-full rounded-[var(--radius-sm)] border px-2 py-1 text-center font-mono tabular-nums text-[var(--text-primary)] bg-[var(--bg-surface)] ${
                          errorCode
                            ? 'border-[var(--status-danger)]'
                            : 'border-[var(--border-subtle)]'
                        }`}
                      />
                    </td>
                  ))}

                  <td className="px-2 py-1.5">
                    <input
                      type="number"
                      min={0}
                      max={hasLimit ? sub.maxQuestions : 300}
                      readOnly={isAutoBlank}
                      value={
                        isAutoBlank
                          ? row.correct > 0 || row.wrong > 0
                            ? row.empty
                            : ''
                          : row.empty || ''
                      }
                      placeholder={isAutoBlank ? String(sub.maxQuestions) : '0'}
                      onChange={(e) => {
                        if (!isAutoBlank) {
                          onChangeCount(sub.subjectId, 'empty', e.target.value);
                        }
                      }}
                      aria-label={`${sub.subjectName} empty`}
                      title={
                        isAutoBlank
                          ? t('examBlueprint.autoBlankTooltip')
                          : undefined
                      }
                      className={`w-full rounded-[var(--radius-sm)] border border-[var(--border-subtle)] px-2 py-1 text-center font-mono tabular-nums ${
                        isAutoBlank
                          ? 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] cursor-default'
                          : 'bg-[var(--bg-surface)] text-[var(--text-primary)]'
                      }`}
                    />
                  </td>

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
