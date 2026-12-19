// FILE: src/pages/admin/assessments/AssessmentTemplateModal.tsx
import { useEffect, useMemo, useState } from 'react';
import { Info, Sparkles } from 'lucide-react';
import { DynamicAssessmentRunner } from '@/components/assessments';
import {
  Button,
  Input,
  Modal,
  Select,
  Switch,
  Tabs,
  type TabItem,
  Textarea,
  toast,
} from '@/components/ui';
import { AppError, assessmentAdminService } from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  AssessmentQuestion,
  AssessmentResultRule,
  AssessmentTemplateDoc,
} from '@/lib/types/domains/academic';
import { ASSESSMENT_CODE_REGEX } from '@/lib/utils/assessment-scoring';
import { QuestionsBuilder } from './QuestionsBuilder';
import { ResultRulesBuilder } from './ResultRulesBuilder';
import { buildVarkSampleDraft } from './assessment-sample-presets';
import {
  extractUniqueDimensions,
  getAssessmentCategoryOptions,
  getScoringModeOptions,
} from './assessment-ui-helpers';

type EditorTabKey = 'general' | 'questions' | 'rules' | 'preview';

export interface AssessmentTemplateModalProps {
  open: boolean;
  onClose: () => void;
  template: AssessmentTemplateDoc | null;
  onSaved: () => Promise<void>;
}

export function AssessmentTemplateModal({
  open,
  onClose,
  template,
  onSaved,
}: AssessmentTemplateModalProps) {
  const { t } = useI18nStore();
  const [tab, setTab] = useState<EditorTabKey>('general');
  const [code, setCode] = useState('');
  const [codeStatusMsg, setCodeStatusMsg] = useState<string | null>(null);
  const [codeHasError, setCodeHasError] = useState(false);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('learning_style');
  const [scoringMode, setScoringMode] = useState('likert_sum');
  const [isActive, setIsActive] = useState(true);
  const [questions, setQuestions] = useState<AssessmentQuestion[]>([]);
  const [resultRules, setResultRules] = useState<AssessmentResultRule[]>([]);
  const [dimensions, setDimensions] = useState<string[]>([]);
  const [aiPromptTemplate, setAiPromptTemplate] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isEditing = Boolean(template);

  useEffect(() => {
    if (!open) return;
    setTab('general');
    setCodeStatusMsg(null);
    setCodeHasError(false);

    if (template) {
      setCode(template.code);
      setTitle(template.title);
      setDescription(template.description ?? '');
      setCategory(template.category);
      setScoringMode(template.scoringMode);
      setIsActive(template.isActive);
      setQuestions(
        template.questions.map((q) => ({
          ...q,
          options: q.options?.map((o) => ({ ...o })),
        }))
      );
      setResultRules(template.resultRules.map((r) => ({ ...r })));
      setDimensions(
        extractUniqueDimensions(template.questions, template.resultRules)
      );
      setAiPromptTemplate(template.aiPromptTemplate ?? '');
    } else {
      setCode('');
      setTitle('');
      setDescription('');
      setCategory('learning_style');
      setScoringMode('likert_sum');
      setIsActive(false);
      setQuestions([]);
      setResultRules([]);
      setDimensions([]);
      setAiPromptTemplate('');
    }
  }, [open, template]);

  useEffect(() => {
    if (!open) return;
    const clean = code.trim().toLowerCase();
    if (!clean) {
      setCodeStatusMsg(null);
      setCodeHasError(false);
      return;
    }
    if (!ASSESSMENT_CODE_REGEX.test(clean)) {
      setCodeStatusMsg(t('adminAssessments.validationInvalidCode'));
      setCodeHasError(true);
      return;
    }

    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const check = await assessmentAdminService.checkTemplateCodeUnique(
            clean,
            template?.id
          );
          if (!check.available && check.conflictingTemplate) {
            setCodeStatusMsg(
              t('adminAssessments.codeDuplicateWarning', {
                title: check.conflictingTemplate.title,
              })
            );
            setCodeHasError(true);
          } else {
            setCodeStatusMsg(t('adminAssessments.codeAvailableHint'));
            setCodeHasError(false);
          }
        } catch {
          setCodeStatusMsg(null);
          setCodeHasError(false);
        }
      })();
    }, 400);

    return () => window.clearTimeout(timer);
  }, [code, open, template?.id, t]);

  const willIncrementVersion = useMemo(() => {
    if (!template) return false;
    if (template.scoringMode !== scoringMode) return true;
    if (JSON.stringify(template.questions) !== JSON.stringify(questions)) {
      return true;
    }
    return JSON.stringify(template.resultRules) !== JSON.stringify(resultRules);
  }, [template, scoringMode, questions, resultRules]);

  const tabItems = useMemo<TabItem<EditorTabKey>[]>(
    () => [
      { key: 'general', label: t('adminAssessments.tabGeneral') },
      {
        key: 'questions',
        label: t('adminAssessments.tabQuestions'),
        badgeCount: questions.length,
      },
      {
        key: 'rules',
        label: t('adminAssessments.tabRules'),
        badgeCount: resultRules.length,
      },
      { key: 'preview', label: t('adminAssessments.tabPreview') },
    ],
    [t, questions.length, resultRules.length]
  );

  const categoryOptions = useMemo(() => getAssessmentCategoryOptions(t), [t]);
  const scoringModeOptions = useMemo(() => getScoringModeOptions(t), [t]);

  const handleLoadVarkPreset = () => {
    const preset = buildVarkSampleDraft();
    setCode(preset.code);
    setTitle(preset.title);
    setDescription(preset.description ?? '');
    setCategory(preset.category);
    setScoringMode(preset.scoringMode);
    setIsActive(preset.isActive);
    setQuestions(preset.questions);
    setResultRules(preset.resultRules);
    setDimensions(
      extractUniqueDimensions(preset.questions, preset.resultRules)
    );
    setAiPromptTemplate(preset.aiPromptTemplate ?? '');
    toast.success(t('adminAssessments.presetLoadedToast'));
  };

  const handleSave = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      if (template) {
        const res = await assessmentAdminService.updateTemplate(template.id, {
          code,
          title,
          description: description || null,
          category,
          scoringMode,
          questions,
          resultRules,
          aiPromptTemplate: aiPromptTemplate || null,
          isActive,
        });
        toast.success(
          res.versionIncremented
            ? t('adminAssessments.updatedWithVersionToast', {
                version: String(res.version),
              })
            : t('adminAssessments.updatedToast')
        );
      } else {
        await assessmentAdminService.createTemplate({
          code,
          title,
          description: description || null,
          category,
          scoringMode,
          questions,
          resultRules,
          aiPromptTemplate: aiPromptTemplate || null,
          isActive,
        });
        toast.success(t('adminAssessments.createdToast'));
      }
      onClose();
      await onSaved();
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      title={
        isEditing
          ? t('adminAssessments.editModalTitle', {
              version: String(template?.version ?? 1),
            })
          : t('adminAssessments.createModalTitle')
      }
      description={t('adminAssessments.modalDescription')}
      size="xl"
      footer={
        <>
          <Button variant="outline" disabled={isSubmitting} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            isSubmitting={isSubmitting}
            onClick={() => void handleSave()}
          >
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {willIncrementVersion && template && (
          <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-[var(--radius-md)] border border-[var(--status-info)] bg-[var(--status-info-soft)] text-[var(--status-info)] text-[length:var(--text-xs)] font-medium">
            <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {t('adminAssessments.versionIncrementBanner', {
                from: String(template.version),
                to: String(template.version + 1),
              })}
            </span>
          </div>
        )}

        <Tabs items={tabItems} activeKey={tab} onChange={setTab} />

        {tab === 'general' && (
          <div className="space-y-4">
            {!isEditing && (
              <div className="flex items-center justify-between gap-3 p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)]">
                <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                  {t('adminAssessments.presetHelperText')}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  }
                  onClick={handleLoadVarkPreset}
                >
                  {t('adminAssessments.loadVarkPresetCta')}
                </Button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label={t('adminAssessments.fieldCodeLabel')}
                placeholder="vark_learning_style_v1"
                required
                value={code}
                error={codeHasError ? codeStatusMsg : null}
                hint={!codeHasError ? codeStatusMsg ?? undefined : undefined}
                onChange={(e) => setCode(e.target.value)}
              />
              <Input
                label={t('adminAssessments.fieldTitleLabel')}
                placeholder={t('adminAssessments.fieldTitlePlaceholder')}
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Select
                label={t('adminAssessments.fieldCategoryLabel')}
                options={categoryOptions}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              />
              <Select
                label={t('adminAssessments.fieldScoringModeLabel')}
                options={scoringModeOptions}
                value={scoringMode}
                onChange={(e) => setScoringMode(e.target.value)}
              />
            </div>

            <Textarea
              rows={2}
              label={t('adminAssessments.fieldDescriptionLabel')}
              placeholder={t('adminAssessments.fieldDescriptionPlaceholder')}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />

            <Switch
              label={t('adminAssessments.fieldIsActiveLabel')}
              description={t('adminAssessments.fieldIsActiveDesc')}
              checked={isActive}
              onChange={setIsActive}
            />
          </div>
        )}

        {tab === 'questions' && (
          <QuestionsBuilder
            questions={questions}
            dimensions={dimensions}
            scoringMode={scoringMode}
            onQuestionsChange={setQuestions}
            onDimensionsChange={setDimensions}
          />
        )}

        {tab === 'rules' && (
          <ResultRulesBuilder
            rules={resultRules}
            dimensions={dimensions}
            aiPromptTemplate={aiPromptTemplate}
            onRulesChange={setResultRules}
            onAiPromptTemplateChange={setAiPromptTemplate}
          />
        )}

        {tab === 'preview' && (
          <DynamicAssessmentRunner
            mode="preview"
            template={{
              title,
              description: description || null,
              scoringMode,
              questions,
              resultRules,
              aiPromptTemplate: aiPromptTemplate || null,
            }}
          />
        )}
      </div>
    </Modal>
  );
}
