// FILE: src/pages/coach/overview/RiskInterventionModal.tsx
import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import {
  Badge,
  Button,
  FormField,
  Modal,
  Select,
  Textarea,
  toast,
} from '@/components/ui';
import { coachPortfolioService } from '@/lib/services/coach-portfolio.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { RiskAlertDoc } from '@/lib/types/domains/system';

export interface RiskInterventionModalProps {
  alert: RiskAlertDoc | null;
  actorUid: string | null;
  onClose: () => void;
  onSuccess: () => void | Promise<void>;
}

export function RiskInterventionModal({
  alert,
  actorUid,
  onClose,
  onSuccess,
}: RiskInterventionModalProps) {
  const { t } = useI18nStore();
  const [status, setStatus] = useState<'in_progress' | 'resolved'>('resolved');
  const [resolutionNote, setResolutionNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (alert) {
      setStatus(alert.status === 'in_progress' ? 'in_progress' : 'resolved');
      setResolutionNote(alert.resolutionNote ?? '');
    }
  }, [alert]);

  const handleSubmit = async (): Promise<void> => {
    if (!alert || !actorUid) {
      return;
    }
    setIsSubmitting(true);
    try {
      await coachPortfolioService.updateRiskAlertIntervention(alert.id, {
        status,
        resolutionNote,
        actorUid,
      });
      toast.success(t('coachOverview.interventionSavedToast'));
      await onSuccess();
      onClose();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : t('coachOverview.interventionSaveError');
      toast.error(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      open={Boolean(alert)}
      onClose={() => {
        if (!isSubmitting) {
          onClose();
        }
      }}
      title={t('coachOverview.interventionModalTitle')}
      description={
        alert ? `${alert.targetName} · ${alert.title}` : undefined
      }
      size="md"
      footer={
        <>
          <Button
            variant="outline"
            disabled={isSubmitting}
            onClick={onClose}
          >
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            isSubmitting={isSubmitting}
            onClick={() => void handleSubmit()}
          >
            {t('common.save')}
          </Button>
        </>
      }
    >
      {alert && (
        <div className="space-y-[var(--space-4)]">
          <div className="rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] p-[var(--space-3)] space-y-1.5">
            <div className="flex items-center gap-2 flex-wrap">
              <Badge
                tone={
                  alert.severity === 'critical' || alert.severity === 'high'
                    ? 'danger'
                    : 'warning'
                }
                size="sm"
              >
                {alert.severity}
              </Badge>
              <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {alert.category}
              </span>
            </div>
            <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
              {alert.summary}
            </p>
          </div>

          {alert.aiRecommendation && (
            <div className="rounded-[var(--radius-md)] bg-[var(--accent-primary-soft)]/40 border border-[var(--accent-primary)]/25 p-[var(--space-3)] space-y-1">
              <p className="text-[length:var(--text-xs)] font-semibold text-[var(--accent-primary)] flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                {t('coachOverview.aiRecommendationLabel')}
              </p>
              <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                {alert.aiRecommendation}
              </p>
            </div>
          )}

          <FormField label={t('coachOverview.interventionStatusLabel')} required>
            <Select
              value={status}
              onChange={(e) =>
                setStatus(
                  e.target.value === 'in_progress' ? 'in_progress' : 'resolved'
                )
              }
              options={[
                {
                  value: 'in_progress',
                  label: t('coachOverview.statusInProgress'),
                },
                {
                  value: 'resolved',
                  label: t('coachOverview.statusResolved'),
                },
              ]}
            />
          </FormField>

          <FormField label={t('coachOverview.interventionNoteLabel')}>
            <Textarea
              rows={4}
              value={resolutionNote}
              onChange={(e) => setResolutionNote(e.target.value)}
              placeholder={t('coachOverview.interventionNotePlaceholder')}
            />
          </FormField>
        </div>
      )}
    </Modal>
  );
}
