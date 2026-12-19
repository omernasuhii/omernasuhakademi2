// FILE: src/pages/admin/crm-hr/CareerApplicationDetailDrawer.tsx
import { useEffect, useState } from 'react';
import {
  Download,
  ExternalLink,
  GraduationCap,
  Mail,
  MapPin,
  Phone,
} from 'lucide-react';
import {
  Badge,
  Button,
  Drawer,
  Input,
  Textarea,
  toast,
  type BadgeTone,
} from '@/components/ui';
import { crmHrService } from '@/lib/services/crm-hr.service';
import {
  callUpdateCareerApplicationStatus,
  type CareerNextStatus,
} from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { HrApplicationDoc } from '@/lib/types/domains/ai-crm-media';

export interface CareerApplicationDetailDrawerProps {
  application: HrApplicationDoc | null;
  open: boolean;
  onClose: () => void;
  onStatusUpdated: () => void;
}

function hrStatusTone(status: string): BadgeTone {
  switch (status) {
    case 'approved':
      return 'success';
    case 'rejected':
      return 'danger';
    case 'interview':
      return 'info';
    case 'reviewing':
      return 'warning';
    default:
      return 'neutral';
  }
}

const NEXT_STATUS_BY_CURRENT: Record<string, CareerNextStatus[]> = {
  new: ['reviewing', 'interview', 'approved', 'rejected', 'archived'],
  submitted: ['reviewing', 'interview', 'approved', 'rejected', 'archived'],
  reviewing: ['interview', 'approved', 'rejected', 'archived'],
  interview: ['approved', 'rejected', 'archived'],
  approved: ['archived'],
  rejected: ['reviewing', 'archived'],
  archived: ['reviewing'],
};

export function CareerApplicationDetailDrawer({
  application,
  open,
  onClose,
  onStatusUpdated,
}: CareerApplicationDetailDrawerProps) {
  const { t, formatDateTime } = useI18nStore();

  const [interviewScore, setInterviewScore] = useState('');
  const [reviewerNotes, setReviewerNotes] = useState('');
  const [updatingStatus, setUpdatingStatus] =
    useState<CareerNextStatus | null>(null);
  const [downloadingCv, setDownloadingCv] = useState(false);

  useEffect(() => {
    if (!application) return;
    setInterviewScore(
      typeof application.interviewScore === 'number'
        ? String(application.interviewScore)
        : ''
    );
    setReviewerNotes(application.reviewerNotes ?? '');
  }, [application]);

  if (!application) return null;

  const fullName = `${application.firstName} ${application.lastName}`.trim();
  const availableTransitions =
    NEXT_STATUS_BY_CURRENT[application.status] ?? ['reviewing', 'archived'];
  const portfolioUrl = application.certificateUrls?.[0] ?? null;

  const handleCvDownload = async () => {
    if (!application.cvStorageUrl) return;
    setDownloadingCv(true);
    try {
      const url = await crmHrService.getCareerCvDownloadUrl(
        application.cvStorageUrl
      );
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.download = `${application.firstName}_${application.lastName}_CV.pdf`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setDownloadingCv(false);
    }
  };

  const handleTransition = async (nextStatus: CareerNextStatus) => {
    setUpdatingStatus(nextStatus);
    try {
      const parsedScore = interviewScore.trim()
        ? Math.max(0, Math.min(100, Math.round(Number(interviewScore))))
        : null;
      await callUpdateCareerApplicationStatus({
        applicationId: application.id,
        nextStatus,
        reviewerNotes: reviewerNotes.trim() || null,
        interviewScore:
          parsedScore !== null && Number.isFinite(parsedScore)
            ? parsedScore
            : null,
      });
      toast.success(t('adminHr.statusUpdatedToast'));
      onStatusUpdated();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('common.error'));
    } finally {
      setUpdatingStatus(null);
    }
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={fullName}
      description={`${t(`adminHr.role.${application.applicationType}`)} • ${formatDateTime(application.createdAt)}`}
      widthClassName="max-w-xl"
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2 w-full">
          {availableTransitions.map((nextStatus) => {
            const variant =
              nextStatus === 'approved'
                ? 'primary'
                : nextStatus === 'rejected'
                  ? 'danger'
                  : 'secondary';
            return (
              <Button
                key={nextStatus}
                type="button"
                size="sm"
                variant={variant}
                loading={updatingStatus === nextStatus}
                disabled={updatingStatus !== null}
                onClick={() => void handleTransition(nextStatus)}
              >
                {t(`adminHr.action.${nextStatus}`)}
              </Button>
            );
          })}
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={hrStatusTone(application.status)}>
            {t(`adminHr.status.${application.status}`)}
          </Badge>
          <Badge tone="info">
            {t(`adminHr.role.${application.applicationType}`)}
          </Badge>
          <Badge tone="neutral">
            {t('adminHr.experienceBadge', {
              years: application.experienceYears ?? 0,
            })}
          </Badge>
        </div>

        <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-[length:var(--text-sm)]">
          <div className="flex items-center gap-2 text-[var(--text-primary)]">
            <Mail className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
            <span className="truncate">{application.email}</span>
          </div>
          <div className="flex items-center gap-2 text-[var(--text-primary)]">
            <Phone className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
            <span className="tabular-nums">{application.phone}</span>
          </div>
          <div className="flex items-center gap-2 text-[var(--text-secondary)]">
            <MapPin className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
            <span>{application.city ?? '-'}</span>
          </div>
          {(application.university || application.department) && (
            <div className="flex items-center gap-2 text-[var(--text-secondary)]">
              <GraduationCap className="h-4 w-4 text-[var(--text-muted)] shrink-0" />
              <span className="truncate">
                {[application.university, application.department]
                  .filter(Boolean)
                  .join(' — ')}
              </span>
            </div>
          )}
        </div>

        {application.subjects && application.subjects.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <p className="text-[length:var(--text-xs)] font-semibold text-[var(--text-muted)]">
              {t('adminHr.subjectsLabel')}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {application.subjects.map((sub) => (
                <Badge key={sub} tone="neutral">
                  {sub}
                </Badge>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          {application.cvStorageUrl ? (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              loading={downloadingCv}
              leftIcon={<Download className="h-4 w-4" />}
              onClick={() => void handleCvDownload()}
            >
              {t('adminHr.downloadCvCta')}
            </Button>
          ) : (
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {t('adminHr.noCvUploaded')}
            </span>
          )}

          {portfolioUrl && portfolioUrl.startsWith('https://') && (
            <a
              href={portfolioUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-[length:var(--text-xs)] font-semibold text-[var(--accent-primary)] hover:underline"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>{t('adminHr.openLinkedinCta')}</span>
            </a>
          )}
        </div>

        {application.coverLetter && (
          <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] p-3.5">
            <p className="text-[length:var(--text-xs)] font-semibold text-[var(--text-muted)] mb-1">
              {t('publicIntake.coverLetterLabel')}
            </p>
            <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)] whitespace-pre-wrap">
              {application.coverLetter}
            </p>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 pt-2 border-t border-[var(--border-subtle)]">
          <Input
            id="hr-drawer-score"
            type="number"
            min={0}
            max={100}
            label={t('adminHr.interviewScoreLabel')}
            placeholder="0 - 100"
            value={interviewScore}
            onChange={(e) => setInterviewScore(e.target.value)}
            disabled={updatingStatus !== null}
          />

          <Textarea
            id="hr-drawer-notes"
            label={t('adminHr.reviewerNotesLabel')}
            rows={4}
            value={reviewerNotes}
            onChange={(e) => setReviewerNotes(e.target.value)}
            disabled={updatingStatus !== null}
          />
        </div>
      </div>
    </Drawer>
  );
}
