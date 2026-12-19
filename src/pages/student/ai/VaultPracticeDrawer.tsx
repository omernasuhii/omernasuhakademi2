// FILE: src/pages/student/ai/VaultPracticeDrawer.tsx
import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  Lightbulb,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { Badge, Button, Drawer, Textarea, toast } from '@/components/ui';
import {
  parseVaultSolution,
  studentAiVaultService,
  type VaultReviewStatus,
} from '@/lib/services/student-ai-vault.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { QuestionVaultDoc } from '@/lib/types/domains/ai-crm-media';

interface VaultPracticeDrawerProps {
  item: QuestionVaultDoc | null;
  subjectName: string;
  topicName: string;
  onClose: () => void;
  onUpdated: () => void;
}

export function VaultPracticeDrawer({
  item,
  subjectName,
  topicName,
  onClose,
  onUpdated,
}: VaultPracticeDrawerProps) {
  const { t } = useI18nStore();

  const [showHint, setShowHint] = useState(false);
  const [showSolution, setShowSolution] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [savingStatus, setSavingStatus] = useState<VaultReviewStatus | null>(
    null
  );

  useEffect(() => {
    setShowHint(false);
    setShowSolution(false);
    setNoteDraft(item?.questionText ?? '');
  }, [item]);

  const parsed = item ? parseVaultSolution(item.aiSolutionText) : null;

  const handleMarkStatus = async (nextStatus: VaultReviewStatus) => {
    if (!item || savingStatus) return;
    setSavingStatus(nextStatus);
    try {
      await studentAiVaultService.updateVaultItemReview(item.id, {
        reviewStatus: nextStatus,
        studentNote: noteDraft,
      });
      toast.success(t('questionVault.reviewUpdatedSuccess'));
      onUpdated();
      onClose();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('questionVault.reviewUpdateError')
      );
    } finally {
      setSavingStatus(null);
    }
  };

  return (
    <Drawer
      open={Boolean(item)}
      onClose={onClose}
      widthClassName="max-w-xl"
      title={t('questionVault.practiceDrawerTitle')}
      description={
        item ? `${subjectName}${topicName ? ` · ${topicName}` : ''}` : undefined
      }
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button
            size="sm"
            variant="secondary"
            leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
            loading={savingStatus === 'needs_review'}
            disabled={Boolean(savingStatus)}
            onClick={() => void handleMarkStatus('needs_review')}
          >
            {t('questionVault.status_needs_review')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            loading={savingStatus === 'practiced'}
            disabled={Boolean(savingStatus)}
            onClick={() => void handleMarkStatus('practiced')}
          >
            {t('questionVault.status_practiced')}
          </Button>
          <Button
            size="sm"
            variant="primary"
            leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
            loading={savingStatus === 'mastered'}
            disabled={Boolean(savingStatus)}
            onClick={() => void handleMarkStatus('mastered')}
          >
            {t('questionVault.status_mastered')}
          </Button>
        </div>
      }
    >
      {item && parsed && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="info">{subjectName}</Badge>
            {topicName && <Badge tone="neutral">{topicName}</Badge>}
            <Badge tone="accent">
              {t(`questionVault.status_${item.status}`)}
            </Badge>
          </div>

          {item.questionImageUrl && (
            <div className="rounded-[var(--radius-md)] overflow-hidden border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-2">
              <img
                src={item.questionImageUrl}
                alt={t('questionVault.questionPhotoAlt')}
                className="w-full max-h-80 object-contain rounded-[var(--radius-sm)]"
              />
            </div>
          )}

          <Textarea
            label={t('questionVault.personalReminderLabel')}
            rows={2}
            maxLength={600}
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
          />

          <div className="p-3.5 rounded-[var(--radius-md)] bg-[var(--bg-surface-muted)] border border-[var(--border-subtle)] space-y-3">
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
              {t('questionVault.practiceHiddenNotice')}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                leftIcon={<Lightbulb className="h-3.5 w-3.5" />}
                onClick={() => setShowHint((prev) => !prev)}
              >
                {showHint
                  ? t('questionVault.hideHintCta')
                  : t('questionVault.showHintCta')}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                leftIcon={<Eye className="h-3.5 w-3.5" />}
                onClick={() => setShowSolution((prev) => !prev)}
              >
                {showSolution
                  ? t('questionVault.hideSolutionCta')
                  : t('questionVault.showSolutionCta')}
              </Button>
            </div>
          </div>

          {showHint && parsed.hint && (
            <div className="p-3.5 rounded-[var(--radius-md)] bg-[var(--accent-primary-soft)] border border-[var(--accent-primary)]/30 space-y-1">
              <p className="text-[length:var(--text-xs)] font-semibold text-[var(--accent-primary)]">
                {t('photoSolver.hintSectionTitle')}
              </p>
              <p className="text-[length:var(--text-sm)] text-[var(--text-primary)] leading-relaxed">
                {parsed.hint}
              </p>
            </div>
          )}

          {showSolution && (
            <div className="space-y-3">
              <div className="p-3.5 rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] space-y-1.5">
                <p className="text-[length:var(--text-xs)] font-semibold text-[var(--text-muted)]">
                  {t('photoSolver.stepsSectionTitle')}
                </p>
                <p className="text-[length:var(--text-sm)] text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed">
                  {parsed.stepByStepSolution}
                </p>
              </div>
              {parsed.finalAnswer && (
                <div className="p-3 rounded-[var(--radius-md)] bg-[var(--status-success-soft)] border border-[var(--status-success)]/30 flex items-center justify-between gap-2">
                  <span className="text-[length:var(--text-xs)] font-semibold text-[var(--status-success)]">
                    {t('photoSolver.finalAnswerTitle')}
                  </span>
                  <span className="text-[length:var(--text-sm)] font-bold text-[var(--text-primary)]">
                    {parsed.finalAnswer}
                  </span>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </Drawer>
  );
}
