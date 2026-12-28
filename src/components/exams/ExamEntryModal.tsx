// FILE: src/components/exams/ExamEntryModal.tsx
import React, { useEffect, useMemo, useState } from 'react';
import {
  Button,
  Input,
  Modal,
  Select,
  Switch,
  toast,
} from '@/components/ui';
import { curriculumService } from '@/lib/services/curriculum.service';
import { formatIsoDateKey } from '@/lib/services/daily-program.service';
import { examsService } from '@/lib/services/exams.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { useTaxonomyStore } from '@/lib/stores/taxonomyStore';
import type {
  CurriculumLevelDoc,
  CurriculumSubjectDoc,
  ExamResultDoc,
} from '@/lib/types/domains/academic';
import {
  computeExamTotals,
  EXAM_TYPE_KEYS,
  examTypeToLevelId,
  type SubjectScoreInputRow,
} from '@/lib/utils/exam-analytics';
import {
  normalizeTrackToken,
  resolveLevelSubjectsForStudent,
  validateAndCompleteSubjectRow,
  type ResolvedLevelSubject,
  type SubjectRowValidationErrorCode,
} from '@/lib/utils/exam-blueprint';
import {
  ExamSubjectScoresTable,
  type SubjectCountMap,
} from './ExamSubjectScoresTable';

export interface ExamEntryModalProps {
  open: boolean;
  onClose: () => void;
  studentId: string;
  actorId: string;
  mode: 'student' | 'coach';
  activeOrgId?: string | null;
  studentTrackId?: string | null;
  subjects: readonly CurriculumSubjectDoc[];
  levels?: readonly CurriculumLevelDoc[];
  initialExam?: ExamResultDoc | null;
  onSaved: (saved: ExamResultDoc) => void;
}

export const ExamEntryModal: React.FC<ExamEntryModalProps> = ({
  open,
  onClose,
  studentId,
  actorId,
  mode,
  activeOrgId = null,
  studentTrackId = null,
  subjects,
  levels: propLevels,
  initialExam = null,
  onSaved,
}) => {
  const { t } = useI18nStore();
  const { taxonomy } = useTaxonomyStore();

  const [fetchedLevels, setFetchedLevels] = useState<CurriculumLevelDoc[]>([]);
  const [examType, setExamType] = useState<string>('tyt_genel');
  const [examName, setExamName] = useState('');
  const [examDate, setExamDate] = useState(() => formatIsoDateKey(new Date()));
  const [isOrgMock, setIsOrgMock] = useState(false);
  const [rankPositionStr, setRankPositionStr] = useState('');
  const [percentileStr, setPercentileStr] = useState('');
  const [participantCountStr, setParticipantCountStr] = useState('');
  const [scoreMap, setScoreMap] = useState<SubjectCountMap>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  const levels = useMemo(
    () => (propLevels && propLevels.length > 0 ? propLevels : fetchedLevels),
    [propLevels, fetchedLevels]
  );

  useEffect(() => {
    if (!open || (propLevels && propLevels.length > 0) || fetchedLevels.length > 0) {
      return;
    }
    let cancelled = false;
    void curriculumService
      .listLevels({ activeOnly: true })
      .then((items) => {
        if (!cancelled) setFetchedLevels(items);
      })
      .catch(() => {
        // Fallback to standard exam type options when offline
      });
    return () => {
      cancelled = true;
    };
  }, [open, propLevels, fetchedLevels.length]);

  useEffect(() => {
    if (!open) return;
    if (initialExam) {
      setExamType(initialExam.examType);
      setExamName(initialExam.examName);
      setExamDate(initialExam.examDate);
      setIsOrgMock(Boolean(initialExam.orgId));
      setRankPositionStr(
        initialExam.rankPosition ? String(initialExam.rankPosition) : ''
      );
      setPercentileStr(
        initialExam.percentile !== null && initialExam.percentile !== undefined
          ? String(initialExam.percentile)
          : ''
      );
      setParticipantCountStr(
        initialExam.participantCount ? String(initialExam.participantCount) : ''
      );
      const nextMap: SubjectCountMap = {};
      for (const [sid, sc] of Object.entries(initialExam.scores ?? {})) {
        nextMap[sid] = { correct: sc.correct, wrong: sc.wrong, empty: sc.empty };
      }
      setScoreMap(nextMap);
    } else {
      setExamType('tyt_genel');
      setExamName('');
      setExamDate(formatIsoDateKey(new Date()));
      setIsOrgMock(mode === 'coach' && Boolean(activeOrgId));
      setRankPositionStr('');
      setPercentileStr('');
      setParticipantCountStr('');
      setScoreMap({});
    }
  }, [open, initialExam, mode, activeOrgId]);

  const targetLevelId = useMemo(() => examTypeToLevelId(examType), [examType]);

  const matchedLevelDoc = useMemo<CurriculumLevelDoc | null>(() => {
    const normalized = targetLevelId.trim().toLowerCase();
    return (
      levels.find(
        (lvl) =>
          lvl.id.toLowerCase() === normalized ||
          lvl.shortName.toLowerCase() === normalized
      ) ?? null
    );
  }, [levels, targetLevelId]);

  const resolvedSubjects = useMemo<ResolvedLevelSubject[]>(() => {
    const base = resolveLevelSubjectsForStudent(
      matchedLevelDoc ?? { id: targetLevelId },
      subjects,
      studentTrackId,
      taxonomy.tracks
    );
    const seen = new Set(base.map((row) => row.subjectId));
    const extras: ResolvedLevelSubject[] = [];
    for (const sid of Object.keys(initialExam?.scores ?? {})) {
      if (!seen.has(sid)) {
        const matched = subjects.find((s) => s.id === sid);
        extras.push({
          subjectId: sid,
          subjectName: matched?.name ?? sid,
          maxQuestions: 0,
          orderIndex: 9999,
          applicableTrackIds: [],
          isOptional: false,
        });
      }
    }
    return [...base, ...extras];
  }, [
    matchedLevelDoc,
    targetLevelId,
    subjects,
    studentTrackId,
    taxonomy.tracks,
    initialExam,
  ]);

  const maxQuestionsBySubject = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of resolvedSubjects) {
      map.set(row.subjectId, row.maxQuestions);
    }
    return map;
  }, [resolvedSubjects]);

  const effectiveTotalQuestions = useMemo(
    () => resolvedSubjects.reduce((acc, row) => acc + row.maxQuestions, 0),
    [resolvedSubjects]
  );

  const studentTrackLabel = useMemo(() => {
    const token = normalizeTrackToken(studentTrackId, taxonomy.tracks);
    if (!token) return null;
    const matched = taxonomy.tracks.find(
      (tr) => normalizeTrackToken(tr.code, taxonomy.tracks) === token
    );
    return matched?.shortLabel || matched?.code || token;
  }, [studentTrackId, taxonomy.tracks]);

  const rowErrors = useMemo<Record<string, SubjectRowValidationErrorCode>>(() => {
    const errs: Record<string, SubjectRowValidationErrorCode> = {};
    for (const sub of resolvedSubjects) {
      const entry = scoreMap[sub.subjectId];
      if (!entry) continue;
      if (entry.correct === 0 && entry.wrong === 0 && entry.empty === 0) continue;
      const check = validateAndCompleteSubjectRow({
        correct: entry.correct,
        wrong: entry.wrong,
        maxQuestions: sub.maxQuestions,
      });
      if (!check.valid && check.errorCode) {
        errs[sub.subjectId] = check.errorCode;
      }
    }
    return errs;
  }, [resolvedSubjects, scoreMap]);

  const hasRowErrors = Object.keys(rowErrors).length > 0;

  const rowsForComputation = useMemo<SubjectScoreInputRow[]>(
    () =>
      resolvedSubjects.map((sub) => {
        const entry = scoreMap[sub.subjectId];
        const c = entry?.correct ?? 0;
        const w = entry?.wrong ?? 0;
        const e =
          sub.maxQuestions > 0
            ? c > 0 || w > 0
              ? Math.max(0, sub.maxQuestions - c - w)
              : 0
            : (entry?.empty ?? 0);
        return {
          subjectId: sub.subjectId,
          correct: c,
          wrong: w,
          empty: e,
        };
      }),
    [resolvedSubjects, scoreMap]
  );

  const liveTotals = useMemo(
    () => computeExamTotals(examType, rowsForComputation, matchedLevelDoc),
    [examType, rowsForComputation, matchedLevelDoc]
  );

  const examTypeOptions = useMemo(() => {
    const baseOptions = EXAM_TYPE_KEYS.map((key) => ({
      value: key as string,
      label: t(`exams.type_${key}`),
    }));
    const existingLevelIds = new Set(
      baseOptions.map((o) => examTypeToLevelId(o.value))
    );
    for (const lvl of levels) {
      const normalizedId = lvl.id.trim().toLowerCase();
      if (!existingLevelIds.has(normalizedId)) {
        baseOptions.push({
          value: lvl.id,
          label: `${lvl.shortName || lvl.name} (${lvl.name})`,
        });
        existingLevelIds.add(normalizedId);
      }
    }
    if (
      examType &&
      !baseOptions.some((o) => o.value === examType)
    ) {
      baseOptions.push({ value: examType, label: examType });
    }
    return baseOptions;
  }, [levels, examType, t]);

  const handleFieldChange = (
    subjectId: string,
    field: 'correct' | 'wrong' | 'empty',
    rawValue: string
  ) => {
    const num = Math.max(0, Math.round(Number(rawValue) || 0));
    const maxQuestions = maxQuestionsBySubject.get(subjectId) ?? 0;

    setScoreMap((prev) => {
      const current = prev[subjectId] ?? { correct: 0, wrong: 0, empty: 0 };
      const nextCorrect = field === 'correct' ? num : current.correct;
      const nextWrong = field === 'wrong' ? num : current.wrong;

      if (maxQuestions > 0 && field !== 'empty') {
        if (nextCorrect === 0 && nextWrong === 0) {
          return {
            ...prev,
            [subjectId]: { correct: 0, wrong: 0, empty: 0 },
          };
        }
        const validated = validateAndCompleteSubjectRow({
          correct: nextCorrect,
          wrong: nextWrong,
          maxQuestions,
        });
        return {
          ...prev,
          [subjectId]: {
            correct: nextCorrect,
            wrong: nextWrong,
            empty: validated.valid ? validated.blank : 0,
          },
        };
      }

      return {
        ...prev,
        [subjectId]: {
          ...current,
          [field]: num,
        },
      };
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (hasRowErrors) {
      toast.error(t('examBlueprint.fixRowErrorsToast'));
      return;
    }
    setIsSubmitting(true);
    try {
      const resolvedOrgId =
        mode === 'coach' && isOrgMock && activeOrgId ? activeOrgId : null;
      const payload = {
        studentId,
        orgId: resolvedOrgId,
        examName,
        examType,
        examDate,
        rows: rowsForComputation,
        levelDoc: matchedLevelDoc,
        rankPosition: rankPositionStr ? Number(rankPositionStr) : null,
        percentile: percentileStr ? Number(percentileStr) : null,
        participantCount: participantCountStr
          ? Number(participantCountStr)
          : null,
        actorId,
      };
      const saved = initialExam
        ? await examsService.updateExamResult(initialExam.id, payload)
        : await examsService.createExamResult(payload);
      toast.success(
        initialExam
          ? t('exams.examUpdatedSuccess')
          : t('exams.examCreatedSuccess')
      );
      onSaved(saved);
      onClose();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('exams.examSaveFailed')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={
        initialExam ? t('exams.editExamModalTitle') : t('exams.newExamModalTitle')
      }
      description={t('exams.examModalDesc')}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3 w-full">
          <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-[var(--text-muted)]">
            <span>D: {liveTotals.totalCorrect}</span>
            <span>Y: {liveTotals.totalWrong}</span>
            <span>B: {liveTotals.totalEmpty}</span>
            <span className="font-semibold text-[var(--text-primary)]">
              {t('exams.totalNetLabel')}: {liveTotals.totalNet.toFixed(2)}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={onClose} disabled={isSubmitting}>
              {t('common.cancel')}
            </Button>
            <Button
              type="submit"
              form="exam-entry-form"
              loading={isSubmitting}
              disabled={isSubmitting || hasRowErrors}
            >
              {t('common.save')}
            </Button>
          </div>
        </div>
      }
    >
      <form id="exam-entry-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Select
            label={t('exams.examTypeLabel')}
            value={examType}
            onChange={(e) => setExamType(e.target.value)}
            options={examTypeOptions}
          />
          <Input
            label={t('exams.examNameLabel')}
            value={examName}
            onChange={(e) => setExamName(e.target.value)}
            placeholder={t('exams.examNamePlaceholder')}
            required
          />
          <Input
            label={t('exams.examDateLabel')}
            type="date"
            value={examDate}
            onChange={(e) => setExamDate(e.target.value)}
            required
          />
        </div>

        {mode === 'coach' && activeOrgId && (
          <div className="flex items-center justify-between rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-3 py-2.5">
            <div>
              <p className="text-sm font-medium text-[var(--text-primary)]">
                {t('exams.orgMockToggleTitle')}
              </p>
              <p className="text-xs text-[var(--text-muted)]">
                {t('exams.orgMockToggleHint')}
              </p>
            </div>
            <Switch checked={isOrgMock} onChange={setIsOrgMock} />
          </div>
        )}

        <ExamSubjectScoresTable
          examType={examType}
          targetLevelId={targetLevelId}
          levelDoc={matchedLevelDoc}
          resolvedSubjects={resolvedSubjects}
          rowErrors={rowErrors}
          effectiveTotalQuestions={effectiveTotalQuestions}
          studentTrackLabel={studentTrackLabel}
          scoreMap={scoreMap}
          onChangeCount={handleFieldChange}
        />

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Input
            label={t('exams.rankPositionLabel')}
            type="number"
            min={1}
            value={rankPositionStr}
            onChange={(e) => setRankPositionStr(e.target.value)}
            placeholder="Örn: 1240"
          />
          <Input
            label={t('exams.percentileLabel')}
            type="number"
            step="0.01"
            min={0}
            max={100}
            value={percentileStr}
            onChange={(e) => setPercentileStr(e.target.value)}
            placeholder="Örn: 94.5"
          />
          <Input
            label={t('exams.participantCountLabel')}
            type="number"
            min={1}
            value={participantCountStr}
            onChange={(e) => setParticipantCountStr(e.target.value)}
            placeholder="Örn: 25000"
          />
        </div>
      </form>
    </Modal>
  );
};
