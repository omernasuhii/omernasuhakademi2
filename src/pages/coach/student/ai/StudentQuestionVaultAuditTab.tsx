// FILE: src/pages/coach/student/ai/StudentQuestionVaultAuditTab.tsx
import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarPlus,
  CheckCircle2,
  Eye,
  Filter,
  HelpCircle,
  Image as ImageIcon,
  Lightbulb,
  Sparkles,
} from 'lucide-react';
import {
  Badge,
  Button,
  DataTable,
  Drawer,
  Input,
  Modal,
  Select,
  Textarea,
  toast,
  type ColumnDef,
} from '@/components/ui';
import { formatIsoDateKey } from '@/lib/services/daily-program.service';
import { examsService } from '@/lib/services/exams.service';
import {
  parseVaultSolution,
  type VaultReviewStatus,
} from '@/lib/services/student-ai-vault.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  CurriculumSubjectDoc,
  CurriculumTopicDoc,
} from '@/lib/types/domains/academic';
import type { QuestionVaultDoc } from '@/lib/types/domains/ai-crm-media';
import type { FirestoreTimestamp } from '@/lib/types/primitives';

export interface StudentQuestionVaultAuditTabProps {
  studentId: string;
  coachId: string;
  orgId: string | null;
  vaultItems: readonly QuestionVaultDoc[];
  subjects: readonly CurriculumSubjectDoc[];
  topics: readonly CurriculumTopicDoc[];
  subjectNameMap: Record<string, string>;
  topicNameMap: Record<string, string>;
  selectedSubjectFilter: string;
  selectedStatusFilter: VaultReviewStatus | 'all';
  onSubjectFilterChange: (subjectId: string) => void;
  onStatusFilterChange: (status: VaultReviewStatus | 'all') => void;
  hasMore: boolean;
  isLoadingMore: boolean;
  onLoadMore: () => void;
}

function formatTs(ts: FirestoreTimestamp | null | undefined): string {
  if (!ts) return '—';
  const date =
    typeof (ts as { toDate?: () => Date }).toDate === 'function'
      ? (ts as { toDate: () => Date }).toDate()
      : new Date(String(ts));
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('tr-TR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(date);
}

export function StudentQuestionVaultAuditTab({
  studentId,
  coachId,
  orgId,
  vaultItems,
  subjects,
  topics,
  subjectNameMap,
  topicNameMap,
  selectedSubjectFilter,
  selectedStatusFilter,
  onSubjectFilterChange,
  onStatusFilterChange,
  hasMore,
  isLoadingMore,
  onLoadMore,
}: StudentQuestionVaultAuditTabProps) {
  const { t } = useI18nStore();

  const [selectedItem, setSelectedItem] = useState<QuestionVaultDoc | null>(
    null
  );
  const [remediationTarget, setRemediationTarget] =
    useState<QuestionVaultDoc | null>(null);
  const [remediationSubjectId, setRemediationSubjectId] = useState('');
  const [remediationTopicId, setRemediationTopicId] = useState('');
  const [remediationDate, setRemediationDate] = useState(() =>
    formatIsoDateKey(new Date())
  );
  const [remediationQuestions, setRemediationQuestions] = useState('25');
  const [remediationNote, setRemediationNote] = useState('');
  const [isSubmittingRemediation, setIsSubmittingRemediation] = useState(false);

  const openRemediationModal = (item: QuestionVaultDoc): void => {
    const parsed = parseVaultSolution(item.aiSolutionText);
    const defaultSubj = item.subjectId ?? subjects[0]?.id ?? 'genel';
    const matchingTopics = topics.filter((tp) => tp.subjectId === defaultSubj);
    const defaultTopic =
      item.topicId ?? matchingTopics[0]?.id ?? topics[0]?.id ?? 'genel';

    setRemediationTarget(item);
    setRemediationSubjectId(defaultSubj);
    setRemediationTopicId(defaultTopic);
    setRemediationDate(formatIsoDateKey(new Date()));
    setRemediationQuestions('25');
    setRemediationNote(
      [
        t('coachStudentAiAudit.remediationDefaultNotePrefix'),
        parsed.detectedSubjectTopic ||
          parsed.summary ||
          item.questionText ||
          '',
      ]
        .filter(Boolean)
        .join(': ')
        .slice(0, 280)
    );
  };

  const filteredTopicsForRemediation = useMemo(() => {
    if (!remediationSubjectId) return topics;
    const list = topics.filter((tp) => tp.subjectId === remediationSubjectId);
    return list.length > 0 ? list : topics;
  }, [topics, remediationSubjectId]);

  const handleCreateRemediationTask = async (): Promise<void> => {
    if (!remediationTarget || isSubmittingRemediation) return;
    setIsSubmittingRemediation(true);
    try {
      const safeQuestions = Math.max(
        10,
        Math.min(200, Number(remediationQuestions) || 25)
      );
      await examsService.createDraftRemediationTaskFromTopic(
        studentId,
        coachId,
        orgId,
        {
          subjectId: remediationSubjectId || 'genel',
          topicId: remediationTopicId || 'genel',
          targetQuestions: safeQuestions,
          programDate: remediationDate || formatIsoDateKey(new Date()),
          coachNote:
            remediationNote.trim() ||
            t('coachStudentAiAudit.remediationDefaultNotePrefix'),
        }
      );

      toast.success(t('coachStudentAiAudit.remediationSuccessDesc'));
      setRemediationTarget(null);
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('coachStudentAiAudit.remediationErrorTitle')
      );
    } finally {
      setIsSubmittingRemediation(false);
    }
  };

  const renderStatusBadge = (status: string) => {
    if (status === 'mastered') {
      return (
        <Badge tone="success">
          <CheckCircle2 className="h-3 w-3 mr-1 inline" aria-hidden="true" />
          {t('coachStudentAiAudit.statusMastered')}
        </Badge>
      );
    }
    if (status === 'practiced') {
      return (
        <Badge tone="info">
          <Sparkles className="h-3 w-3 mr-1 inline" aria-hidden="true" />
          {t('coachStudentAiAudit.statusPracticed')}
        </Badge>
      );
    }
    return (
      <Badge tone="warning">
        <AlertTriangle className="h-3 w-3 mr-1 inline" aria-hidden="true" />
        {t('coachStudentAiAudit.statusNeedsReview')}
      </Badge>
    );
  };

  const columns: ColumnDef<QuestionVaultDoc>[] = [
    {
      key: 'subjectTopic',
      label: t('coachStudentAiAudit.colSubjectTopic'),
      render: (row) => {
        const parsed = parseVaultSolution(row.aiSolutionText);
        const subjName = row.subjectId
          ? (subjectNameMap[row.subjectId] ?? row.subjectId)
          : '';
        const topicName = row.topicId
          ? (topicNameMap[row.topicId] ?? row.topicId)
          : '';
        const label =
          [subjName, topicName].filter(Boolean).join(' • ') ||
          parsed.detectedSubjectTopic ||
          t('coachStudentAiAudit.generalSubjectTopic');

        return (
          <div className="space-y-0.5 max-w-xs">
            <p className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)] line-clamp-1">
              {label}
            </p>
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] line-clamp-1">
              {row.questionText ||
                parsed.summary ||
                t('coachStudentAiAudit.noStudentNote')}
            </p>
          </div>
        );
      },
    },
    {
      key: 'sourceType',
      label: t('coachStudentAiAudit.colSourceType'),
      render: (row) => (
        <Badge tone="neutral">
          {row.sourceType === 'exam_error'
            ? t('coachStudentAiAudit.sourceExamError')
            : row.sourceType === 'ai_solver'
              ? t('coachStudentAiAudit.sourcePhotoSolver')
              : t('coachStudentAiAudit.sourceManual')}
        </Badge>
      ),
    },
    {
      key: 'status',
      label: t('coachStudentAiAudit.colReviewStatus'),
      render: (row) => renderStatusBadge(row.status),
    },
    {
      key: 'createdAt',
      label: t('coachStudentAiAudit.colCreatedAt'),
      render: (row) => (
        <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
          {formatTs(row.createdAt)}
        </span>
      ),
    },
    {
      key: 'actions',
      label: t('coachStudentAiAudit.colActions'),
      align: 'right',
      render: (row) => (
        <div className="flex items-center justify-end gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setSelectedItem(row)}
          >
            <Eye className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
            {t('coachStudentAiAudit.inspectVaultBtn')}
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => openRemediationModal(row)}
          >
            <CalendarPlus className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
            {t('coachStudentAiAudit.addRemediationBtn')}
          </Button>
        </div>
      ),
    },
  ];

  const selectedParsed = useMemo(
    () =>
      selectedItem ? parseVaultSolution(selectedItem.aiSolutionText) : null,
    [selectedItem]
  );

  return (
    <div className="space-y-[var(--space-4)]">
      {/* Filter Bar */}
      <div className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1 max-w-xl">
          <Select
            label={t('coachStudentAiAudit.filterSubjectLabel')}
            value={selectedSubjectFilter}
            onChange={(e) => onSubjectFilterChange(e.target.value)}
            options={[
              {
                value: 'all',
                label: t('coachStudentAiAudit.filterAllSubjects'),
              },
              ...subjects.map((s) => ({
                value: s.id,
                label: s.name,
              })),
            ]}
          />
          <Select
            label={t('coachStudentAiAudit.filterStatusLabel')}
            value={selectedStatusFilter}
            onChange={(e) =>
              onStatusFilterChange(
                e.target.value as VaultReviewStatus | 'all'
              )
            }
            options={[
              {
                value: 'all',
                label: t('coachStudentAiAudit.filterAllStatuses'),
              },
              {
                value: 'needs_review',
                label: t('coachStudentAiAudit.statusNeedsReview'),
              },
              {
                value: 'practiced',
                label: t('coachStudentAiAudit.statusPracticed'),
              },
              {
                value: 'mastered',
                label: t('coachStudentAiAudit.statusMastered'),
              },
            ]}
          />
        </div>

        <div className="flex items-center gap-2 text-[length:var(--text-xs)] text-[var(--text-muted)]">
          <Filter className="h-3.5 w-3.5" aria-hidden="true" />
          <span>
            {vaultItems.length} {t('coachStudentAiAudit.vaultRecordSuffix')}
          </span>
        </div>
      </div>

      <DataTable
        columns={columns}
        data={vaultItems}
        getRowKey={(row) => row.id}
        hasMore={hasMore}
        isLoadingMore={isLoadingMore}
        onLoadMore={onLoadMore}
        emptyTitle={t('coachStudentAiAudit.vaultEmptyTitle')}
        emptyDescription={t('coachStudentAiAudit.vaultEmptyDesc')}
      />

      {/* Read-Only Question Vault Detail Drawer */}
      <Drawer
        open={Boolean(selectedItem)}
        onClose={() => setSelectedItem(null)}
        widthClassName="max-w-xl"
        title={t('coachStudentAiAudit.vaultDrawerTitle')}
        description={t('coachStudentAiAudit.vaultDrawerSub')}
      >
        {selectedItem && selectedParsed && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[var(--border-subtle)]">
              <div className="flex items-center gap-2">
                {renderStatusBadge(selectedItem.status)}
              </div>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  const item = selectedItem;
                  setSelectedItem(null);
                  openRemediationModal(item);
                }}
              >
                <CalendarPlus className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
                {t('coachStudentAiAudit.addRemediationFromDrawerBtn')}
              </Button>
            </div>

            {selectedItem.questionImageUrl && (
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 space-y-2">
                <div className="flex items-center gap-1.5 text-[length:var(--text-xs)] font-medium text-[var(--text-secondary)]">
                  <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('coachStudentAiAudit.questionImageTitle')}
                </div>
                <img
                  src={selectedItem.questionImageUrl}
                  alt={t('coachStudentAiAudit.questionImageTitle')}
                  className="max-h-72 w-auto rounded-[var(--radius-sm)] border border-[var(--border-subtle)] object-contain mx-auto"
                />
              </div>
            )}

            {selectedItem.questionText && (
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 space-y-1">
                <p className="text-[length:var(--text-xs)] font-semibold text-[var(--text-secondary)]">
                  {t('coachStudentAiAudit.studentNoteLabel')}
                </p>
                <p className="text-[length:var(--text-sm)] text-[var(--text-primary)] whitespace-pre-wrap">
                  {selectedItem.questionText}
                </p>
              </div>
            )}

            {selectedParsed.summary && (
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 space-y-1">
                <p className="text-[length:var(--text-xs)] font-semibold text-[var(--accent-primary)] flex items-center gap-1.5">
                  <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('coachStudentAiAudit.solutionSummaryLabel')}
                </p>
                <p className="text-[length:var(--text-sm)] text-[var(--text-primary)]">
                  {selectedParsed.summary}
                </p>
              </div>
            )}

            {selectedParsed.hint && (
              <div className="rounded-[var(--radius-md)] border border-[var(--status-warning)]/30 bg-[var(--status-warning-soft)]/30 p-3.5 space-y-1">
                <p className="text-[length:var(--text-xs)] font-semibold text-[var(--status-warning)] flex items-center gap-1.5">
                  <Lightbulb className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('coachStudentAiAudit.pedagogicalHintLabel')}
                </p>
                <p className="text-[length:var(--text-sm)] text-[var(--text-primary)]">
                  {selectedParsed.hint}
                </p>
              </div>
            )}

            {selectedParsed.stepByStepSolution && (
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5 space-y-1.5">
                <p className="text-[length:var(--text-xs)] font-semibold text-[var(--text-secondary)]">
                  {t('coachStudentAiAudit.stepByStepSolutionLabel')}
                </p>
                <p className="text-[length:var(--text-sm)] text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed">
                  {selectedParsed.stepByStepSolution}
                </p>
              </div>
            )}

            {selectedParsed.commonMistakeWarning && (
              <div className="rounded-[var(--radius-md)] border border-[var(--status-danger)]/30 bg-[var(--status-danger-soft)]/25 p-3.5 space-y-1">
                <p className="text-[length:var(--text-xs)] font-semibold text-[var(--status-danger)] flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('coachStudentAiAudit.commonMistakeLabel')}
                </p>
                <p className="text-[length:var(--text-sm)] text-[var(--text-primary)]">
                  {selectedParsed.commonMistakeWarning}
                </p>
              </div>
            )}

            {selectedParsed.finalAnswer && (
              <div className="rounded-[var(--radius-md)] border border-[var(--status-success)]/30 bg-[var(--status-success-soft)]/30 p-3 flex items-center justify-between">
                <span className="text-[length:var(--text-xs)] font-semibold text-[var(--status-success)]">
                  {t('coachStudentAiAudit.finalAnswerLabel')}
                </span>
                <span className="text-[length:var(--text-sm)] font-bold text-[var(--text-primary)]">
                  {selectedParsed.finalAnswer}
                </span>
              </div>
            )}
          </div>
        )}
      </Drawer>

      {/* "+ Taslak Programa Telafi Görevi Ekle" Modal (Human-in-the-Loop draftTasks only) */}
      <Modal
        open={Boolean(remediationTarget)}
        onClose={() => {
          if (!isSubmittingRemediation) {
            setRemediationTarget(null);
          }
        }}
        title={t('coachStudentAiAudit.remediationModalTitle')}
        description={t('coachStudentAiAudit.remediationModalDesc')}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Select
              label={t('coachStudentAiAudit.remediationSubjectLabel')}
              value={remediationSubjectId}
              onChange={(e) => {
                const nextSubj = e.target.value;
                setRemediationSubjectId(nextSubj);
                const firstTopic = topics.find(
                  (tp) => tp.subjectId === nextSubj
                );
                if (firstTopic) {
                  setRemediationTopicId(firstTopic.id);
                }
              }}
              options={[
                {
                  value: 'genel',
                  label: t('coachStudentAiAudit.generalSubjectTopic'),
                },
                ...subjects.map((s) => ({
                  value: s.id,
                  label: s.name,
                })),
              ]}
            />
            <Select
              label={t('coachStudentAiAudit.remediationTopicLabel')}
              value={remediationTopicId}
              onChange={(e) => setRemediationTopicId(e.target.value)}
              options={[
                {
                  value: 'genel',
                  label: t('coachStudentAiAudit.generalSubjectTopic'),
                },
                ...filteredTopicsForRemediation.map((tp) => ({
                  value: tp.id,
                  label: tp.name,
                })),
              ]}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Input
              type="date"
              label={t('coachStudentAiAudit.remediationDateLabel')}
              value={remediationDate}
              onChange={(e) => setRemediationDate(e.target.value)}
            />
            <Input
              type="number"
              min={10}
              max={200}
              label={t('coachStudentAiAudit.remediationQuestionCountLabel')}
              value={remediationQuestions}
              onChange={(e) => setRemediationQuestions(e.target.value)}
            />
          </div>

          <Textarea
            label={t('coachStudentAiAudit.remediationNoteLabel')}
            rows={3}
            value={remediationNote}
            onChange={(e) => setRemediationNote(e.target.value)}
          />

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
            <Button
              variant="secondary"
              size="sm"
              disabled={isSubmittingRemediation}
              onClick={() => setRemediationTarget(null)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={isSubmittingRemediation}
              onClick={() => void handleCreateRemediationTask()}
            >
              <CalendarPlus className="h-4 w-4 mr-1.5" aria-hidden="true" />
              {t('coachStudentAiAudit.remediationConfirmBtn')}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
