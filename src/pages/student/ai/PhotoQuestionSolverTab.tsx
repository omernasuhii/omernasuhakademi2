// FILE: src/pages/student/ai/PhotoQuestionSolverTab.tsx
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Eye,
  Lightbulb,
  MessageSquare,
  Sparkles,
  Upload,
} from 'lucide-react';
import { SvgDiagramAndTtsPlayer } from '@/components/ai/SvgDiagramAndTtsPlayer';
import {
  Badge,
  Button,
  Card,
  Select,
  Switch,
  Textarea,
  toast,
} from '@/components/ui';
import {
  callSolveQuestionPhotoAi,
  type QuestionSolutionStyle,
  type SolveQuestionPhotoAiResult,
} from '@/lib/services/functions-client.service';
import {
  formatBytes,
  QUESTION_VAULT_ALLOWED_MIMES,
  QUESTION_VAULT_MAX_BYTES,
} from '@/lib/services/media-upload.service';
import {
  studentAiVaultService,
  type StudentAiQuotaSnapshot,
  type StudentCurriculumOptions,
} from '@/lib/services/student-ai-vault.service';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface SolverPrefillContext {
  id: number;
  subjectId?: string | null;
  topicId?: string | null;
  studentNote?: string;
}

interface PhotoQuestionSolverTabProps {
  studentId: string;
  quota: StudentAiQuotaSnapshot | null;
  curriculum: StudentCurriculumOptions;
  prefillContext: SolverPrefillContext | null;
  onSolved: () => void;
  onContinueInChat: (payload: {
    message: string;
    subjectId: string | null;
    topicId: string | null;
  }) => void;
  onNavigate: (routePath: string) => void;
}

export function PhotoQuestionSolverTab({
  studentId,
  quota,
  curriculum,
  prefillContext,
  onSolved,
  onContinueInChat,
  onNavigate,
}: PhotoQuestionSolverTabProps) {
  const { t } = useI18nStore();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [uploadPercent, setUploadPercent] = useState<number>(0);
  const [isUploading, setIsUploading] = useState(false);

  const [subjectId, setSubjectId] = useState<string>('');
  const [topicId, setTopicId] = useState<string>('');
  const [studentNote, setStudentNote] = useState('');
  const [solutionStyle, setSolutionStyle] =
    useState<QuestionSolutionStyle>('hint_first');
  const [saveToVault, setSaveToVault] = useState(true);

  const [isSolving, setIsSolving] = useState(false);
  const [solveResult, setSolveResult] =
    useState<SolveQuestionPhotoAiResult | null>(null);
  const [showFullSteps, setShowFullSteps] = useState(false);

  const isQuotaExhausted = Boolean(quota?.isExhausted);

  useEffect(() => {
    if (!prefillContext) return;
    setSubjectId(prefillContext.subjectId ?? '');
    setTopicId(prefillContext.topicId ?? '');
    if (prefillContext.studentNote) {
      setStudentNote(prefillContext.studentNote);
    }
  }, [prefillContext]);

  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  const filteredTopics = useMemo(() => {
    if (!subjectId) return curriculum.topics;
    return curriculum.topics.filter((topic) => topic.subjectId === subjectId);
  }, [curriculum.topics, subjectId]);

  const acceptFile = (file: File | null) => {
    if (!file) return;
    if (
      !(QUESTION_VAULT_ALLOWED_MIMES as readonly string[]).includes(file.type)
    ) {
      toast.warning(t('photoSolver.invalidMimeWarning'));
      return;
    }
    if (file.size > QUESTION_VAULT_MAX_BYTES) {
      toast.warning(t('photoSolver.fileTooLargeWarning'));
      return;
    }
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setSolveResult(null);
    setUploadPercent(0);
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    acceptFile(event.target.files?.[0] ?? null);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    acceptFile(event.dataTransfer.files?.[0] ?? null);
  };

  const handleSolve = async () => {
    if (!selectedFile || !studentId || isSolving || isQuotaExhausted) return;

    setIsSolving(true);
    setIsUploading(true);
    setUploadPercent(0);

    try {
      const uploaded = await studentAiVaultService.uploadQuestionPhotoForVault(
        studentId,
        selectedFile,
        (pct) => setUploadPercent(pct)
      );
      setIsUploading(false);

      const response = await callSolveQuestionPhotoAi({
        storagePath: uploaded.storagePath,
        publicUrl: uploaded.publicUrl,
        subjectId: subjectId || null,
        topicId: topicId || null,
        studentNote: studentNote.trim() || null,
        solutionStyle,
        saveToVault,
      });

      setSolveResult(response);
      setShowFullSteps(solutionStyle === 'step_by_step');
      toast.success(
        response.vaultItemId
          ? t('photoSolver.solvedAndSavedSuccess')
          : t('photoSolver.solvedSuccess')
      );
      onSolved();
    } catch (err) {
      setIsUploading(false);
      toast.error(
        err instanceof Error ? err.message : t('photoSolver.solveError')
      );
      onSolved();
    } finally {
      setIsSolving(false);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
      <Card
        className="xl:col-span-5"
        header={
          <div className="flex items-center gap-2">
            <Camera className="h-4 w-4 text-[var(--accent-primary)]" />
            <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
              {t('photoSolver.uploadCardTitle')}
            </h2>
          </div>
        }
      >
        <div className="space-y-4">
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            className="border-2 border-dashed border-[var(--border-strong)] hover:border-[var(--accent-primary)] rounded-[var(--radius-lg)] p-5 text-center transition-colors cursor-pointer bg-[var(--bg-surface-muted)]"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              capture="environment"
              className="hidden"
              onChange={handleFileChange}
            />

            {previewUrl && selectedFile ? (
              <div className="space-y-2.5">
                <img
                  src={previewUrl}
                  alt={selectedFile.name}
                  className="mx-auto max-h-56 rounded-[var(--radius-md)] object-contain border border-[var(--border-subtle)]"
                />
                <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] truncate">
                  {selectedFile.name} ({formatBytes(selectedFile.size)})
                </p>
              </div>
            ) : (
              <div className="space-y-2 py-4">
                <Upload className="h-8 w-8 mx-auto text-[var(--accent-primary)]" />
                <p className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
                  {t('photoSolver.dropzoneTitle')}
                </p>
                <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('photoSolver.dropzoneHint')}
                </p>
              </div>
            )}
          </div>

          {isUploading && (
            <div className="space-y-1">
              <div className="flex justify-between text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                <span>{t('photoSolver.uploadingLabel')}</span>
                <span>%{uploadPercent}</span>
              </div>
              <progress
                value={uploadPercent}
                max={100}
                className="w-full h-2 rounded-full overflow-hidden accent-[var(--accent-primary)]"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label={t('studentAi.contextSubjectLabel')}
              options={[
                { value: '', label: t('studentAi.optionalNone') },
                ...curriculum.subjects.map((s) => ({ value: s.id, label: s.name })),
              ]}
              value={subjectId}
              onChange={(e) => {
                setSubjectId(e.target.value);
                setTopicId('');
              }}
            />
            <Select
              label={t('studentAi.contextTopicLabel')}
              options={[
                { value: '', label: t('studentAi.optionalNone') },
                ...filteredTopics.map((topic) => ({
                  value: topic.id,
                  label: topic.name,
                })),
              ]}
              value={topicId}
              onChange={(e) => setTopicId(e.target.value)}
            />
          </div>

          <Textarea
            label={t('photoSolver.studentNoteLabel')}
            placeholder={t('photoSolver.studentNotePlaceholder')}
            rows={2}
            maxLength={600}
            value={studentNote}
            onChange={(e) => setStudentNote(e.target.value)}
          />

          <Select
            label={t('photoSolver.solutionStyleLabel')}
            options={[
              { value: 'hint_first', label: t('photoSolver.styleHintFirst') },
              {
                value: 'step_by_step',
                label: t('photoSolver.styleStepByStep'),
              },
            ]}
            value={solutionStyle}
            onChange={(e) =>
              setSolutionStyle(e.target.value as QuestionSolutionStyle)
            }
          />

          <Switch
            checked={saveToVault}
            onChange={setSaveToVault}
            label={t('photoSolver.autoSaveVaultLabel')}
            description={t('photoSolver.autoSaveVaultDesc')}
          />

          {isQuotaExhausted ? (
            <div className="p-3.5 rounded-[var(--radius-md)] bg-[var(--status-warning-soft)] border border-[var(--status-warning)]/30 space-y-2">
              <p className="text-[length:var(--text-xs)] text-[var(--text-primary)]">
                {t('studentAi.quotaExhaustedMessage')}
              </p>
              <Button
                size="sm"
                variant="primary"
                onClick={() => onNavigate('/ogrenci/abonelikler')}
              >
                {t('studentAi.upgradeQuotaCta')}
              </Button>
            </div>
          ) : (
            <Button
              variant="primary"
              className="w-full"
              leftIcon={<Sparkles className="h-4 w-4" />}
              loading={isSolving}
              disabled={!selectedFile || isSolving}
              onClick={() => void handleSolve()}
            >
              {t('photoSolver.solveCta')}
            </Button>
          )}
        </div>
      </Card>

      <Card
        className="xl:col-span-7"
        header={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
              {t('photoSolver.resultCardTitle')}
            </h2>
            {solveResult && (
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge tone="accent">{solveResult.modelUsed}</Badge>
                {solveResult.providerMode === 'emulator_stub' && (
                  <Badge tone="warning">Emulator Stub</Badge>
                )}
                {solveResult.vaultItemId && (
                  <Badge
                    tone="success"
                    icon={<CheckCircle2 className="h-3.5 w-3.5" />}
                  >
                    {t('photoSolver.savedToVaultBadge')}
                  </Badge>
                )}
              </div>
            )}
          </div>
        }
      >
        {!solveResult ? (
          <div className="py-12 text-center space-y-2 text-[var(--text-muted)]">
            <Sparkles className="h-8 w-8 mx-auto opacity-60" />
            <p className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
              {t('photoSolver.emptyResultTitle')}
            </p>
            <p className="text-[length:var(--text-xs)] max-w-md mx-auto">
              {t('photoSolver.emptyResultDesc')}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-1">
              <Badge tone="info">
                {solveResult.solution.detectedSubjectTopic}
              </Badge>
              <p className="text-[length:var(--text-sm)] text-[var(--text-primary)] leading-relaxed pt-1">
                {solveResult.solution.summary}
              </p>
            </div>

            <div className="p-4 rounded-[var(--radius-md)] bg-[var(--accent-primary-soft)] border border-[var(--accent-primary)]/30 space-y-1.5">
              <div className="flex items-center gap-2 font-semibold text-[length:var(--text-sm)] text-[var(--text-primary)]">
                <Lightbulb className="h-4 w-4 text-[var(--accent-primary)]" />
                <span>{t('photoSolver.hintSectionTitle')}</span>
              </div>
              <p className="text-[length:var(--text-sm)] text-[var(--text-primary)] leading-relaxed">
                {solveResult.solution.hint}
              </p>
            </div>

            <SvgDiagramAndTtsPlayer
              diagramSvg={solveResult.solution.diagramSvg}
              ttsScript={solveResult.solution.ttsScript}
              fallbackText={
                showFullSteps
                  ? `${solveResult.solution.summary} ${solveResult.solution.stepByStepSolution}`
                  : `${solveResult.solution.summary} ${solveResult.solution.hint}`
              }
            />

            {!showFullSteps ? (
              <Button
                variant="secondary"
                leftIcon={<Eye className="h-4 w-4" />}
                onClick={() => setShowFullSteps(true)}
              >
                {t('photoSolver.revealFullStepsCta')}
              </Button>
            ) : (
              <div className="space-y-3">
                <div className="p-4 rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] space-y-2">
                  <h3 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                    {t('photoSolver.stepsSectionTitle')}
                  </h3>
                  <p className="text-[length:var(--text-sm)] text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed">
                    {solveResult.solution.stepByStepSolution}
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="p-3.5 rounded-[var(--radius-md)] bg-[var(--status-info-soft)] border border-[var(--status-info)]/30 space-y-1">
                    <p className="text-[length:var(--text-xs)] font-semibold text-[var(--status-info)]">
                      {t('photoSolver.keyConceptTitle')}
                    </p>
                    <p className="text-[length:var(--text-xs)] text-[var(--text-primary)] leading-relaxed">
                      {solveResult.solution.keyConcept}
                    </p>
                  </div>

                  <div className="p-3.5 rounded-[var(--radius-md)] bg-[var(--status-warning-soft)] border border-[var(--status-warning)]/30 space-y-1">
                    <p className="text-[length:var(--text-xs)] font-semibold text-[var(--status-warning)] flex items-center gap-1">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      <span>{t('photoSolver.commonMistakeTitle')}</span>
                    </p>
                    <p className="text-[length:var(--text-xs)] text-[var(--text-primary)] leading-relaxed">
                      {solveResult.solution.commonMistakeWarning}
                    </p>
                  </div>
                </div>

                <div className="p-3.5 rounded-[var(--radius-md)] bg-[var(--status-success-soft)] border border-[var(--status-success)]/30 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[length:var(--text-xs)] font-semibold text-[var(--status-success)]">
                    {t('photoSolver.finalAnswerTitle')}
                  </span>
                  <span className="text-[length:var(--text-sm)] font-bold text-[var(--text-primary)]">
                    {solveResult.solution.finalAnswer}
                  </span>
                </div>
              </div>
            )}

            <div className="pt-2 border-t border-[var(--border-subtle)] flex justify-end">
              <Button
                variant="secondary"
                leftIcon={<MessageSquare className="h-4 w-4" />}
                onClick={() =>
                  onContinueInChat({
                    message: `Az önce çözdüğüm "${solveResult.solution.detectedSubjectTopic}" sorusu hakkında devam etmek istiyorum: ${solveResult.solution.summary}`,
                    subjectId: subjectId || null,
                    topicId: topicId || null,
                  })
                }
              >
                {t('photoSolver.continueInChatCta')}
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
