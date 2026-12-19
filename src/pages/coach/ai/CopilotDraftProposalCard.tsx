// FILE: src/pages/coach/ai/CopilotDraftProposalCard.tsx
import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarPlus,
  Check,
  Copy,
  FileText,
  Sparkles,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  ConfirmModal,
  Input,
  toast,
} from '@/components/ui';
import { coachAiService } from '@/lib/services/coach-ai.service';
import {
  getMondayOfWeek,
  shiftWeekMonday,
} from '@/lib/services/daily-program.service';
import type {
  CoachCopilotStructuredProposal,
  ProposedDraftTaskItem,
} from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';

export interface CopilotDraftProposalCardProps {
  proposal: NonNullable<CoachCopilotStructuredProposal>;
  coachId: string;
  studentId: string | null;
  orgId: string | null;
  defaultWeekStartIso?: string;
  onNavigate: (path: string) => void;
}

const DAY_INDEX_KEYS = [0, 1, 2, 3, 4, 5, 6] as const;

export const CopilotDraftProposalCard: React.FC<
  CopilotDraftProposalCardProps
> = ({
  proposal,
  coachId,
  studentId,
  orgId,
  defaultWeekStartIso,
  onNavigate,
}) => {
  const { t } = useI18nStore();

  const initialNextMonday = useMemo(
    () =>
      defaultWeekStartIso ||
      shiftWeekMonday(getMondayOfWeek(new Date()), 1),
    [defaultWeekStartIso]
  );

  const [weekStartIso, setWeekStartIso] = useState(initialNextMonday);
  const [selectedMap, setSelectedMap] = useState<Record<number, boolean>>({});
  const [targetMap, setTargetMap] = useState<Record<number, number>>({});
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [appliedSuccess, setAppliedSuccess] = useState(false);

  useEffect(() => {
    if (proposal.kind !== 'weekly_plan_draft') return;
    const nextSel: Record<number, boolean> = {};
    const nextTargets: Record<number, number> = {};
    proposal.proposedDraftTasks.forEach((task, idx) => {
      nextSel[idx] = true;
      nextTargets[idx] = task.targetValue;
    });
    setSelectedMap(nextSel);
    setTargetMap(nextTargets);
    setAppliedSuccess(false);
  }, [proposal]);

  const handleCopyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t('coachAiCopilot.copiedToast'));
    } catch {
      toast.info(t('coachAiCopilot.copiedToast'));
    }
  };

  if (proposal.kind === 'weekly_plan_draft') {
    const selectedTasks: ProposedDraftTaskItem[] =
      proposal.proposedDraftTasks
        .map((task, idx) => ({
          ...task,
          targetValue: Math.max(1, Math.round(targetMap[idx] ?? task.targetValue)),
          _selected: Boolean(selectedMap[idx]),
        }))
        .filter((item) => item._selected);

    const handleConfirmTransfer = async () => {
      if (!studentId || isApplying || selectedTasks.length === 0) return;
      setIsApplying(true);
      try {
        const normalizedMonday = getMondayOfWeek(weekStartIso);
        const res = await coachAiService.applyApprovedCopilotTasksToDrafts({
          coachId,
          studentId,
          orgId,
          weekStartIso: normalizedMonday,
          selectedTasks,
        });
        setAppliedSuccess(true);
        setConfirmOpen(false);
        toast.success(
          t('coachAiCopilot.draftTransferSuccess', {
            count: res.addedTasksCount,
            days: res.updatedDaysCount,
          })
        );
      } catch (err) {
        toast.error(
          err instanceof Error
            ? err.message
            : t('coachAiCopilot.draftTransferError')
        );
      } finally {
        setIsApplying(false);
      }
    };

    return (
      <Card
        padding="md"
        className="space-y-4 border-[var(--accent-primary)] bg-[var(--bg-surface)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarPlus className="h-4 w-4 text-[var(--accent-primary)]" />
            <h4 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
              {t('coachAiCopilot.weeklyProposalTitle')}
            </h4>
          </div>
          <Badge tone="accent" size="sm">
            {selectedTasks.length} / {proposal.proposedDraftTasks.length}{' '}
            {t('coachAiCopilot.selectedTasksUnit')}
          </Badge>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
          <Input
            label={t('coachAiCopilot.targetWeekMondayLabel')}
            type="date"
            value={weekStartIso}
            onChange={(e) =>
              setWeekStartIso(
                e.target.value ? getMondayOfWeek(e.target.value) : initialNextMonday
              )
            }
          />
          <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] pb-1">
            {t('coachAiCopilot.humanInLoopDraftNotice')}
          </p>
        </div>

        <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
          {DAY_INDEX_KEYS.map((dayIdx) => {
            const dayTasks = proposal.proposedDraftTasks
              .map((task, index) => ({ task, index }))
              .filter(({ task }) => task.dayOffset === dayIdx);
            if (dayTasks.length === 0) return null;

            return (
              <div
                key={dayIdx}
                className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-3 space-y-2"
              >
                <p className="text-[length:var(--text-xs)] font-bold uppercase tracking-wide text-[var(--accent-primary)]">
                  {t(`coachAiCopilot.day_${dayIdx}`)}
                </p>
                {dayTasks.map(({ task, index }) => {
                  const checked = Boolean(selectedMap[index]);
                  return (
                    <div
                      key={index}
                      className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-[var(--border-subtle)] first:border-t-0 first:pt-0"
                    >
                      <label className="flex items-start gap-2.5 cursor-pointer min-w-0 flex-1">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            setSelectedMap((prev) => ({
                              ...prev,
                              [index]: e.target.checked,
                            }))
                          }
                          className="mt-1 h-4 w-4 rounded border-[var(--border-subtle)] accent-[var(--accent-primary)]"
                        />
                        <div className="min-w-0">
                          <p className="text-[length:var(--text-xs)] font-semibold text-[var(--text-primary)]">
                            {task.title}
                          </p>
                          {task.note && (
                            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                              {task.note}
                            </p>
                          )}
                        </div>
                      </label>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <input
                          type="number"
                          min={1}
                          max={500}
                          aria-label={task.title}
                          value={targetMap[index] ?? task.targetValue}
                          onChange={(e) =>
                            setTargetMap((prev) => ({
                              ...prev,
                              [index]: Math.max(1, Number(e.target.value) || 1),
                            }))
                          }
                          className="w-16 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-right font-mono text-[length:var(--text-xs)] text-[var(--text-primary)]"
                        />
                        <Badge tone="neutral" size="sm">
                          {t(`coachAiCopilot.metric_${task.metricType}`)}
                        </Badge>
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
          <Button
            size="sm"
            variant="primary"
            leftIcon={<Sparkles className="h-3.5 w-3.5" />}
            disabled={!studentId || selectedTasks.length === 0 || isApplying}
            loading={isApplying}
            onClick={() => setConfirmOpen(true)}
          >
            {t('coachAiCopilot.applyToDraftTasksBtn')}
          </Button>

          {studentId && (
            <Button
              size="sm"
              variant={appliedSuccess ? 'secondary' : 'ghost'}
              rightIcon={<ArrowUpRight className="h-3.5 w-3.5" />}
              onClick={() =>
                onNavigate(`/koc/ogrenciler/${studentId}/haftalik-program`)
              }
            >
              {t('coachAiCopilot.openWeeklyProgramLink')}
            </Button>
          )}
        </div>

        <ConfirmModal
          open={confirmOpen}
          onClose={() => {
            if (!isApplying) setConfirmOpen(false);
          }}
          onConfirm={() => void handleConfirmTransfer()}
          title={t('coachAiCopilot.confirmDraftTransferTitle')}
          description={t('coachAiCopilot.confirmDraftTransferDesc', {
            count: selectedTasks.length,
          })}
          confirmLabel={t('coachAiCopilot.confirmDraftTransferCta')}
          cancelLabel={t('common.cancel')}
          isSubmitting={isApplying}
          tone="primary"
        />
      </Card>
    );
  }

  if (proposal.kind === 'report_comment_draft') {
    const combinedCopy = [
      proposal.proposedGeneralComment,
      '',
      ...proposal.proposedNextPeriodTargets.map((item, i) => `${i + 1}. ${item}`),
    ].join('\n');

    return (
      <Card
        padding="md"
        className="space-y-3 border-[var(--accent-primary)] bg-[var(--bg-surface)]"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-[var(--accent-primary)]" />
            <h4 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
              {t('coachAiCopilot.reportProposalTitle')}
            </h4>
          </div>
          <Badge tone="info" size="sm">
            {t('coachAiCopilot.draftBadge')}
          </Badge>
        </div>

        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-3 text-[length:var(--text-sm)] text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed">
          {proposal.proposedGeneralComment}
        </div>

        <div className="space-y-1.5">
          <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
            {t('coachAiCopilot.nextPeriodTargetsTitle')}
          </p>
          <ul className="space-y-1">
            {proposal.proposedNextPeriodTargets.map((target, idx) => (
              <li
                key={idx}
                className="flex items-start gap-2 text-[length:var(--text-xs)] text-[var(--text-secondary)]"
              >
                <Check className="h-3.5 w-3.5 text-[var(--status-success)] shrink-0 mt-0.5" />
                <span>{target}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
          <Button
            size="sm"
            variant="secondary"
            leftIcon={<Copy className="h-3.5 w-3.5" />}
            onClick={() => void handleCopyText(combinedCopy)}
          >
            {t('coachAiCopilot.copyEvaluationBtn')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            rightIcon={<ArrowUpRight className="h-3.5 w-3.5" />}
            onClick={() => onNavigate('/koc/genel-degerlendirme')}
          >
            {t('coachAiCopilot.openPeriodicReportsLink')}
          </Button>
        </div>
      </Card>
    );
  }

  // risk_intervention
  const riskCopyText = [
    `${t('coachAiCopilot.riskSummaryLabel')}: ${proposal.riskSummary}`,
    '',
    ...proposal.actionSteps.map((s, idx) => `${idx + 1}. ${s}`),
    '',
    `${t('coachAiCopilot.parentDraftLabel')}: ${proposal.parentCommunicationDraft}`,
  ].join('\n');

  return (
    <Card
      padding="md"
      className="space-y-3 border-[var(--status-warning)] bg-[var(--bg-surface)]"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-[var(--status-warning)]" />
          <h4 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
            {t('coachAiCopilot.riskProposalTitle')}
          </h4>
        </div>
        <Badge tone="warning" size="sm">
          {t('coachAiCopilot.draftBadge')}
        </Badge>
      </div>

      <p className="text-[length:var(--text-sm)] text-[var(--text-primary)] leading-relaxed">
        {proposal.riskSummary}
      </p>

      <div className="space-y-1.5">
        <p className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
          {t('coachAiCopilot.actionStepsTitle')}
        </p>
        <ul className="space-y-1">
          {proposal.actionSteps.map((step, idx) => (
            <li
              key={idx}
              className="flex items-start gap-2 text-[length:var(--text-xs)] text-[var(--text-secondary)]"
            >
              <Check className="h-3.5 w-3.5 text-[var(--accent-primary)] shrink-0 mt-0.5" />
              <span>{step}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-3 space-y-1">
        <p className="text-[length:var(--text-xs)] font-semibold text-[var(--text-muted)]">
          {t('coachAiCopilot.parentDraftLabel')}
        </p>
        <p className="text-[length:var(--text-xs)] text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed">
          {proposal.parentCommunicationDraft}
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
        <Button
          size="sm"
          variant="secondary"
          leftIcon={<Copy className="h-3.5 w-3.5" />}
          onClick={() => void handleCopyText(riskCopyText)}
        >
          {t('coachAiCopilot.copyRiskPlanBtn')}
        </Button>
      </div>
    </Card>
  );
};
