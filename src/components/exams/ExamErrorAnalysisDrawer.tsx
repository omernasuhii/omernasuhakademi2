// FILE: src/components/exams/ExamErrorAnalysisDrawer.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { AiInsightCard } from '@/components/ai/AiInsightCard';
import {
  Button,
  Drawer,
  Input,
  Select,
  Switch,
  toast,
} from '@/components/ui';
import {
  aiInsightsService,
  type InsightProviderMode,
} from '@/lib/services/ai-insights.service';
import { curriculumService } from '@/lib/services/curriculum.service';
import { examsService } from '@/lib/services/exams.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  CurriculumSubjectDoc,
  CurriculumTopicDoc,
  ExamErrorItem,
  ExamResultDoc,
} from '@/lib/types/domains/academic';
import {
  ERROR_REASON_KEYS,
  examTypeToLevelId,
  type ErrorReasonKey,
} from '@/lib/utils/exam-analytics';
import { ExamErrorItemsList } from './ExamErrorItemsList';

export interface ExamErrorAnalysisDrawerProps {
  open: boolean;
  onClose: () => void;
  exam: ExamResultDoc | null;
  actorId: string;
  actorRole: 'student' | 'coach' | 'admin';
  readOnly?: boolean;
  subjects: readonly CurriculumSubjectDoc[];
  onSaved?: () => void;
}

export const ExamErrorAnalysisDrawer: React.FC<ExamErrorAnalysisDrawerProps> = ({
  open,
  onClose,
  exam,
  actorId,
  actorRole,
  readOnly = false,
  subjects,
  onSaved,
}) => {
  const { t } = useI18nStore();

  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isGeneratingAi, setIsGeneratingAi] = useState(false);
  const [errorItems, setErrorItems] = useState<Record<string, ExamErrorItem>>({});
  const [savedErrorItemCount, setSavedErrorItemCount] = useState(0);
  const [aiSummary, setAiSummary] = useState('');
  const [aiProviderMode, setAiProviderMode] =
    useState<InsightProviderMode | null>(null);

  const [selectedSubjectId, setSelectedSubjectId] = useState('');
  const [selectedTopicId, setSelectedTopicId] = useState('');
  const [selectedReason, setSelectedReason] =
    useState<ErrorReasonKey>('bilgi_eksigi');
  const [questionNoStr, setQuestionNoStr] = useState('');
  const [itemNote, setItemNote] = useState('');
  const [markForVault, setMarkForVault] = useState(false);
  const [topicsBySubject, setTopicsBySubject] = useState<
    Record<string, CurriculumTopicDoc[]>
  >({});

  const examLevelId = useMemo(
    () => (exam ? examTypeToLevelId(exam.examType) : 'tyt'),
    [exam]
  );

  const subjectNameMap = useMemo(
    () => new Map(subjects.map((s) => [s.id, s.name])),
    [subjects]
  );

  const availableSubjects = useMemo(() => {
    const scoreKeys = exam ? Object.keys(exam.scores ?? {}) : [];
    const matches = subjects.filter(
      (s) => s.levelIds.includes(examLevelId) || scoreKeys.includes(s.id)
    );
    return matches.length > 0 ? matches : [...subjects];
  }, [exam, examLevelId, subjects]);

  const loadTopics = useCallback(
    async (subjectId: string) => {
      if (!subjectId || topicsBySubject[subjectId]) return;
      const page = await curriculumService.listTopicsPaginated({
        levelId: examLevelId,
        subjectId,
        activeOnly: true,
        limit: 100,
      });
      setTopicsBySubject((prev) => ({ ...prev, [subjectId]: page.items }));
      if (page.items[0]) {
        setSelectedTopicId((cur) => cur || page.items[0].id);
      }
    },
    [examLevelId, topicsBySubject]
  );

  useEffect(() => {
    if (!open || !exam) return;
    let active = true;
    setIsLoading(true);
    setQuestionNoStr('');
    setItemNote('');
    setMarkForVault(false);

    const defaultSubId =
      Object.keys(exam.scores ?? {})[0] ?? availableSubjects[0]?.id ?? '';
    setSelectedSubjectId(defaultSubId);

    void Promise.all([
      examsService.getExamDetailWithAnalysis(exam.id),
      defaultSubId ? loadTopics(defaultSubId) : Promise.resolve(),
    ])
      .then(([detail]) => {
        if (!active) return;
        const loadedItems = detail?.analysis?.errorItems ?? {};
        setErrorItems(loadedItems);
        setSavedErrorItemCount(Object.keys(loadedItems).length);
        setAiSummary(detail?.analysis?.aiSummary ?? '');
        setAiProviderMode(null);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, exam, availableSubjects, loadTopics]);

  const currentTopics = topicsBySubject[selectedSubjectId] ?? [];

  const topicNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const list of Object.values(topicsBySubject)) {
      for (const topic of list) map.set(topic.id, topic.name);
    }
    return map;
  }, [topicsBySubject]);

  const handleAddErrorItem = () => {
    if (!selectedSubjectId || !selectedTopicId) {
      toast.warning(t('exams.selectSubjectTopicWarning'));
      return;
    }
    const key = `err_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const parsedQ = Number(questionNoStr);
    const nextItem: ExamErrorItem = {
      subjectId: selectedSubjectId,
      topicId: selectedTopicId,
      errorReason: selectedReason,
      questionVaultId: markForVault ? 'vault_pending' : null,
      ...(Number.isFinite(parsedQ) && parsedQ > 0
        ? { questionNo: Math.round(parsedQ) }
        : {}),
      ...(itemNote.trim() ? { note: itemNote.trim() } : {}),
    };
    setErrorItems((prev) => ({ ...prev, [key]: nextItem }));
    setQuestionNoStr('');
    setItemNote('');
    setMarkForVault(false);
  };

  const handleRemoveItem = (itemKey: string) => {
    setErrorItems((prev) => {
      const next = { ...prev };
      delete next[itemKey];
      return next;
    });
  };

  const handleSave = async () => {
    if (!exam || isSaving || readOnly) return;
    setIsSaving(true);
    try {
      await examsService.upsertExamAnalysis(exam.id, {
        studentId: exam.studentId,
        orgId: exam.orgId,
        errorItems,
        actorId,
        actorRole,
      });
      setSavedErrorItemCount(Object.keys(errorItems).length);
      toast.success(t('exams.analysisSavedSuccess'));
      onSaved?.();
      onClose();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('exams.analysisSaveFailed')
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleGenerateAiSummary = async (forceRegenerate: boolean) => {
    if (!exam || readOnly || isGeneratingAi) return;
    setIsGeneratingAi(true);
    try {
      const result = await aiInsightsService.requestExamAiSummary(exam.id, {
        forceRegenerate,
      });
      setAiSummary(result.aiSummary);
      setAiProviderMode(result.providerMode);
      toast.success(
        result.cached
          ? t('aiInsights.loadedCachedSuccess')
          : t('aiInsights.examGeneratedSuccess')
      );
      onSaved?.();
    } finally {
      setIsGeneratingAi(false);
    }
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      widthClassName="max-w-xl"
      title={exam ? `${exam.examName} — ${t('exams.errorAnalysisTitle')}` : t('exams.errorAnalysisTitle')}
      description={exam ? `${exam.examDate} · ${t('exams.totalNetLabel')}: ${exam.totalNet.toFixed(2)}` : undefined}
      footer={
        <div className="flex items-center justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={isSaving}>
            {t('common.close')}
          </Button>
          {!readOnly && (
            <Button onClick={handleSave} loading={isSaving} disabled={isSaving || isLoading}>
              {t('exams.saveAnalysisBtn')}
            </Button>
          )}
        </div>
      }
    >
      {isLoading ? (
        <div className="space-y-3 py-4">
          <div className="h-16 rounded-[var(--radius-md)] bg-[var(--bg-surface-muted)] animate-pulse" />
          <div className="h-32 rounded-[var(--radius-md)] bg-[var(--bg-surface-muted)] animate-pulse" />
        </div>
      ) : (
        <div className="space-y-5">
          {exam && Object.keys(exam.scores ?? {}).length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {Object.entries(exam.scores).map(([sid, sc]) => (
                <div
                  key={sid}
                  className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-3 py-2"
                >
                  <p className="text-xs text-[var(--text-muted)] truncate">
                    {subjectNameMap.get(sid) ?? sid}
                  </p>
                  <p className="text-sm font-semibold font-mono tabular-nums text-[var(--text-primary)]">
                    {sc.net.toFixed(2)} {t('exams.netUnit')}
                  </p>
                </div>
              ))}
            </div>
          )}

          {!readOnly && (
            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] p-3.5 space-y-3 bg-[var(--bg-surface)]">
              <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                {t('exams.addErrorItemTitle')}
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Select
                  label={t('exams.subjectColumn')}
                  value={selectedSubjectId}
                  onChange={(e) => {
                    setSelectedSubjectId(e.target.value);
                    setSelectedTopicId('');
                    void loadTopics(e.target.value);
                  }}
                  options={availableSubjects.map((s) => ({
                    value: s.id,
                    label: s.name,
                  }))}
                />
                <Select
                  label={t('exams.topicColumn')}
                  value={selectedTopicId}
                  onChange={(e) => setSelectedTopicId(e.target.value)}
                  placeholder={t('exams.selectTopicPlaceholder')}
                  options={currentTopics.map((tp) => ({
                    value: tp.id,
                    label: tp.name,
                  }))}
                />
              </div>

              <div>
                <p className="text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  {t('exams.errorReasonLabel')}
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                  {ERROR_REASON_KEYS.map((reasonKey) => {
                    const active = selectedReason === reasonKey;
                    return (
                      <button
                        key={reasonKey}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setSelectedReason(reasonKey)}
                        className={`px-2.5 py-1.5 rounded-[var(--radius-sm)] text-xs font-medium border text-left transition-colors ${
                          active
                            ? 'border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-primary)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {t(`exams.reason_${reasonKey}`)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Input
                  label={t('exams.questionNoLabel')}
                  type="number"
                  min={1}
                  value={questionNoStr}
                  onChange={(e) => setQuestionNoStr(e.target.value)}
                  placeholder="Örn: 14"
                />
                <div className="sm:col-span-2">
                  <Input
                    label={t('exams.itemNoteLabel')}
                    value={itemNote}
                    onChange={(e) => setItemNote(e.target.value)}
                    placeholder={t('exams.itemNotePlaceholder')}
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-2">
                  <Switch checked={markForVault} onChange={setMarkForVault} />
                  <span className="text-xs text-[var(--text-secondary)]">
                    {t('exams.markForQuestionVaultLabel')}
                  </span>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<Plus className="h-3.5 w-3.5" />}
                  onClick={handleAddErrorItem}
                >
                  {t('exams.addErrorItemBtn')}
                </Button>
              </div>
            </div>
          )}

          <ExamErrorItemsList
            items={errorItems}
            subjectNameMap={subjectNameMap}
            topicNameMap={topicNameMap}
            readOnly={readOnly}
            onRemoveItem={handleRemoveItem}
          />

          <div className="pt-2 border-t border-[var(--border-subtle)]">
            <AiInsightCard
              title={t('aiInsights.examCardTitle')}
              content={aiSummary.trim() ? aiSummary : null}
              canGenerate={!readOnly}
              disabledReason={
                savedErrorItemCount === 0
                  ? t('aiInsights.examDisabledNoSavedItems')
                  : null
              }
              isGenerating={isGeneratingAi}
              providerMode={aiProviderMode}
              onGenerate={handleGenerateAiSummary}
              quotaLinkPath={
                actorRole === 'student'
                  ? '/ogrenci/abonelikler'
                  : '/koc/cuzdan-kazanc'
              }
              emptyDescription={t('aiInsights.examEmptyDescription')}
            />
          </div>
        </div>
      )}
    </Drawer>
  );
};
