// FILE: src/pages/coach/portfolio/coach-portfolio-columns.tsx
import { AlertTriangle, ExternalLink, UserCheck, Wallet } from 'lucide-react';
import { Badge, Button, type ColumnDef } from '@/components/ui';
import type { CoachPortfolioItem } from '@/lib/services/coach-portfolio.service';
import { LINK_ACCESS_STATUSES } from '@/lib/types/constants';
import { formatStudentGradeLabel } from '@/lib/utils/active-student-context';

export interface BuildCoachPortfolioColumnsParams {
  t: (key: string, params?: Record<string, string | number>) => string;
  onOpenOverview: (studentId: string) => void;
  onOpenProfile: (studentId: string) => void;
  onOpenWallet: (studentId: string) => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Ö';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

function getStatusTone(
  status: string
): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  switch (status) {
    case LINK_ACCESS_STATUSES.ACTIVE:
      return 'success';
    case LINK_ACCESS_STATUSES.GRACE_PERIOD:
      return 'warning';
    case LINK_ACCESS_STATUSES.FROZEN_LOCKED:
      return 'danger';
    case LINK_ACCESS_STATUSES.PENDING_APPROVAL:
      return 'info';
    default:
      return 'neutral';
  }
}

export function buildCoachPortfolioColumns({
  t,
  onOpenOverview,
  onOpenProfile,
  onOpenWallet,
}: BuildCoachPortfolioColumnsParams): ColumnDef<CoachPortfolioItem>[] {
  return [
    {
      key: 'studentName',
      label: t('coachPortfolio.colStudent'),
      sortable: true,
      sortValue: (row) => row.studentName,
      render: (row) => (
        <div className="flex items-center gap-3 min-w-0">
          {row.avatarUrl ? (
            <img
              src={row.avatarUrl}
              alt={row.studentName}
              className="h-9 w-9 rounded-full object-cover border border-[var(--border-subtle)] shrink-0"
            />
          ) : (
            <div className="h-9 w-9 rounded-full bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] font-semibold text-[length:var(--text-xs)] flex items-center justify-center shrink-0">
              {getInitials(row.studentName)}
            </div>
          )}
          <div className="min-w-0">
            <p className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)] truncate">
              {row.studentName}
            </p>
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] truncate">
              {[row.studentCity, formatStudentGradeLabel(row.studentGradeId)]
                .filter(Boolean)
                .join(' · ') || '—'}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'contextType',
      label: t('coachPortfolio.colContext'),
      sortable: true,
      sortValue: (row) =>
        row.link.contextType === 'organization'
          ? `${row.link.contextType}_${row.membershipScope ?? 'full_course'}`
          : row.link.contextType,
      render: (row) => {
        if (row.link.contextType !== 'organization') {
          return (
            <Badge tone="neutral" size="sm">
              {t('relationModel.coachBadgeIndependent')}
            </Badge>
          );
        }
        const orgName =
          row.link.providerSnapshot?.orgName ??
          t('coachPortfolio.contextOrganization');
        if (row.membershipScope === 'coaching_only') {
          return (
            <Badge tone="info" size="sm">
              {t('relationModel.coachBadgeExternalOrg', { orgName })}
            </Badge>
          );
        }
        return (
          <Badge tone="success" size="sm">
            {t('relationModel.coachBadgeInternalOrg', { orgName })}
          </Badge>
        );
      },
    },
    {
      key: 'accessStatus',
      label: t('coachPortfolio.colStatus'),
      sortable: true,
      sortValue: (row) =>
        row.awaitingSubscription ? 'awaiting_subscription' : row.link.accessStatus,
      render: (row) => (
        <Badge
          tone={
            row.awaitingSubscription
              ? 'warning'
              : getStatusTone(row.link.accessStatus)
          }
          size="sm"
          dot
        >
          {row.awaitingSubscription
            ? t('coachPortfolio.status_awaiting_subscription')
            : t(`coachPortfolio.status_${row.link.accessStatus}`)}
        </Badge>
      ),
    },
    {
      key: 'remainingDays',
      label: t('coachPortfolio.colRemainingDays'),
      align: 'right',
      sortable: true,
      sortValue: (row) =>
        row.link.accessStatus === LINK_ACCESS_STATUSES.GRACE_PERIOD
          ? row.graceRemainingDays
          : row.remainingDays,
      render: (row) => {
        if (row.awaitingSubscription) {
          return (
            <span className="text-[length:var(--text-xs)] font-semibold text-[var(--status-warning)]">
              {t('coachPortfolio.awaitingSubscriptionDaysLabel')}
            </span>
          );
        }
        if (row.link.accessStatus === LINK_ACCESS_STATUSES.FROZEN_LOCKED) {
          return (
            <span className="text-[length:var(--text-xs)] font-semibold text-[var(--status-danger)]">
              {t('coachPortfolio.frozenDaysLabel')}
            </span>
          );
        }
        if (row.link.accessStatus === LINK_ACCESS_STATUSES.GRACE_PERIOD) {
          return (
            <span className="text-[length:var(--text-xs)] font-mono tabular-nums font-semibold text-[var(--status-warning)]">
              {t('coachPortfolio.graceDaysShort', {
                days: row.graceRemainingDays,
              })}
            </span>
          );
        }
        if (row.link.accessStatus === LINK_ACCESS_STATUSES.ACTIVE) {
          return (
            <span
              className={`text-[length:var(--text-xs)] font-mono tabular-nums ${
                row.isExpiringSoon
                  ? 'font-semibold text-[var(--status-warning)]'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              {t('coachPortfolio.remainingDaysShort', {
                days: row.remainingDays,
              })}
            </span>
          );
        }
        return (
          <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
            —
          </span>
        );
      },
    },
    {
      key: 'openRiskCount',
      label: t('coachPortfolio.colRisk'),
      align: 'center',
      sortable: true,
      sortValue: (row) => row.openRiskCount,
      render: (row) =>
        row.openRiskCount > 0 ? (
          <Badge tone="danger" size="sm">
            <AlertTriangle className="h-3 w-3 mr-1 inline" aria-hidden="true" />
            {row.openRiskCount}
          </Badge>
        ) : (
          <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
            —
          </span>
        ),
    },
    {
      key: 'actions',
      label: t('common.actions'),
      align: 'right',
      render: (row) => (
        <div
          className="inline-flex items-center justify-end gap-1.5"
          onClick={(e) => e.stopPropagation()}
        >
          <Button
            variant="ghost"
            size="sm"
            className="whitespace-nowrap shrink-0"
            leftIcon={<ExternalLink className="h-3.5 w-3.5" />}
            onClick={() => onOpenOverview(row.link.studentId)}
          >
            {t('coachPortfolio.actionOverview')}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="whitespace-nowrap shrink-0"
            leftIcon={<UserCheck className="h-3.5 w-3.5" />}
            onClick={() => onOpenProfile(row.link.studentId)}
          >
            {t('coachPortfolio.actionProfile')}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="whitespace-nowrap shrink-0"
            leftIcon={<Wallet className="h-3.5 w-3.5" />}
            onClick={() => onOpenWallet(row.link.studentId)}
          >
            {t('coachPortfolio.actionWallet')}
          </Button>
        </div>
      ),
    },
  ];
}
