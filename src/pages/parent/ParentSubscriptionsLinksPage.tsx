// FILE: src/pages/parent/ParentSubscriptionsLinksPage.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Award, ShieldCheck, Sparkles, Users } from 'lucide-react';
import { ParentObservationGuard } from '@/components/parent/ParentObservationGuard';
import {
  Badge,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  SkeletonLoader,
  type ColumnDef,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  parentSubscriptionsOrdersService,
  type ParentChildSubscriptionsSummary,
} from '@/lib/services/parent-subscriptions-orders.service';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import {
  formatPlanCodeLabel,
  formatStatusLabel,
} from '@/lib/utils/display-labels';
import { LINK_ACCESS_STATUSES } from '@/lib/types/constants';
import type { StudentProviderLinkDoc } from '@/lib/types/domains/identity';
import { extractTimestampMs } from '@/lib/utils/attendance-stats';

interface SubscriptionsContentProps {
  parentUid: string;
  studentId: string;
  studentName: string;
}

function SubscriptionsContent({
  parentUid,
  studentId,
  studentName,
}: SubscriptionsContentProps) {
  const { t, locale } = useI18nStore();
  const [data, setData] = useState<ParentChildSubscriptionsSummary | null>(
    null
  );
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const dateFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'tr-TR', {
        dateStyle: 'medium',
      }),
    [locale]
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res =
        await parentSubscriptionsOrdersService.getChildSubscriptionsAndLinks(
          parentUid,
          studentId
        );
      setData(res);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : t('parentRemaining.subsLoadError')
      );
    } finally {
      setLoading(false);
    }
  }, [parentUid, studentId, t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const linkColumns = useMemo<ColumnDef<StudentProviderLinkDoc>[]>(() => {
    const resolveStatusTone = (
      status: string
    ): 'success' | 'warning' | 'danger' | 'neutral' => {
      if (status === LINK_ACCESS_STATUSES.ACTIVE) return 'success';
      if (
        status === LINK_ACCESS_STATUSES.GRACE_PERIOD ||
        status === LINK_ACCESS_STATUSES.PENDING_APPROVAL
      ) {
        return 'warning';
      }
      if (status === LINK_ACCESS_STATUSES.FROZEN_LOCKED) return 'danger';
      return 'neutral';
    };

    return [
      {
        key: 'provider',
        label: t('parentRemaining.colProvider'),
        render: (row) => {
          const snap = row.providerSnapshot;
          const fullName =
            snap?.fullName ||
            `${snap?.firstName ?? ''} ${snap?.lastName ?? ''}`.trim() ||
            'Eğitimci';
          return (
            <div className="space-y-0.5">
              <p className="font-semibold text-[var(--text-primary)]">
                {fullName}
              </p>
              <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {snap?.orgName ??
                  (row.contextType === 'organization'
                    ? t('parentRemaining.contextOrg')
                    : t('parentRemaining.contextIndependent'))}
              </p>
            </div>
          );
        },
      },
      {
        key: 'role',
        label: t('parentRemaining.colRole'),
        render: (row) => (
          <Badge tone="info">
            {row.providerRole === 'coach'
              ? t('parentRemaining.roleCoach')
              : t('parentRemaining.roleTutor')}
          </Badge>
        ),
      },
      {
        key: 'periodEnd',
        label: t('parentRemaining.colPeriodEnd'),
        render: (row) => {
          const ms = extractTimestampMs(row.currentPeriodEnd);
          return ms !== null ? dateFormatter.format(new Date(ms)) : '—';
        },
      },
      {
        key: 'status',
        label: t('parentRemaining.colStatus'),
        render: (row) => (
          <Badge tone={resolveStatusTone(row.accessStatus)} dot>
            {t(`coachPortfolio.status_${row.accessStatus}`)}
          </Badge>
        ),
      },
    ];
  }, [t, dateFormatter]);

  if (loading) {
    return <SkeletonLoader variant="card" count={2} />;
  }

  if (errorMsg) {
    return (
      <ErrorState
        title={t('parentRemaining.subsLoadErrorTitle')}
        error={errorMsg}
        onRetry={() => void loadData()}
      />
    );
  }

  const links = data?.providerLinks ?? [];
  const subs = data?.studentSubscriptions ?? [];
  const activeCount = links.filter(
    (l) => l.accessStatus === LINK_ACCESS_STATUSES.ACTIVE
  ).length;

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-4 py-3 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
        <ShieldCheck
          className="h-4 w-4 text-[var(--status-success)] shrink-0"
          aria-hidden="true"
        />
        <span>{t('parentRemaining.subsReadOnlyNotice', { studentName })}</span>
      </div>

      <section
        aria-label={t('parentRemaining.subsKpiAria')}
        className="grid grid-cols-1 gap-4 sm:grid-cols-2"
      >
        <Card className="p-4 space-y-1">
          <div className="flex items-center justify-between text-[var(--text-muted)]">
            <span className="text-[length:var(--text-xs)] font-medium">
              {t('parentRemaining.kpiActiveLinks')}
            </span>
            <Users className="h-4 w-4" aria-hidden="true" />
          </div>
          <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
            {activeCount}
          </p>
        </Card>

        <Card className="p-4 space-y-1">
          <div className="flex items-center justify-between text-[var(--text-muted)]">
            <span className="text-[length:var(--text-xs)] font-medium">
              {t('parentRemaining.kpiStudentPlans')}
            </span>
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          </div>
          <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
            {subs.length}
          </p>
        </Card>
      </section>

      <Card className="p-5 space-y-4">
        <div>
          <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
            {t('parentRemaining.linksSectionTitle')}
          </h2>
          <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
            {t('parentRemaining.linksSectionSubtitle')}
          </p>
        </div>

        {links.length === 0 ? (
          <EmptyState
            icon={<Users className="h-8 w-8" />}
            title={t('parentRemaining.linksEmptyTitle')}
            description={t('parentRemaining.linksEmptyDesc')}
          />
        ) : (
          <DataTable
            columns={linkColumns}
            data={links}
            getRowKey={(row) => row.id}
            ariaLabel={t('parentRemaining.linksTableAria')}
          />
        )}
      </Card>

      <Card className="p-5 space-y-4">
        <div>
          <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
            {t('parentRemaining.entitlementsTitle')}
          </h2>
          <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
            {t('parentRemaining.entitlementsSubtitle')}
          </p>
        </div>

        {subs.length === 0 ? (
          <EmptyState
            icon={<Award className="h-8 w-8" />}
            title={t('parentRemaining.entitlementsEmptyTitle')}
            description={t('parentRemaining.entitlementsEmptyDesc')}
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {subs.map((sub) => {
              const endMs = extractTimestampMs(sub.endsAt);
              return (
                <div
                  key={sub.id}
                  className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-4 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--text-primary)]">
                      {formatPlanCodeLabel(sub.planCode)}
                    </span>
                    <Badge
                      tone={sub.status === 'active' ? 'success' : 'neutral'}
                      dot
                    >
                      {formatStatusLabel(sub.status)}
                    </Badge>
                  </div>
                  <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                    {t('parentRemaining.aiQuotaUsage', {
                      used: sub.aiQuestionUsed,
                      quota: sub.aiQuestionQuota,
                    })}
                  </p>
                  <p className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                    {t('parentRemaining.validUntil', {
                      date:
                        endMs !== null
                          ? dateFormatter.format(new Date(endMs))
                          : '—',
                    })}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}

export default function ParentSubscriptionsLinksPage({
  page,
  onNavigate,
}: PageComponentProps) {
  const { t } = useI18nStore();
  const { firebaseUser, profile } = useAuthStore();
  const parentUid = firebaseUser?.uid ?? profile?.uid ?? '';

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-[length:var(--text-2xl)] font-bold tracking-tight text-[var(--text-primary)]">
          {t(page.titleKey)}
        </h1>
        <p className="mt-1 text-[length:var(--text-sm)] text-[var(--text-muted)]">
          {t('parentRemaining.subsPageSubtitle')}
        </p>
      </header>

      <ParentObservationGuard onNavigate={onNavigate}>
        {({ studentId, studentName }) => (
          <SubscriptionsContent
            parentUid={parentUid}
            studentId={studentId}
            studentName={studentName}
          />
        )}
      </ParentObservationGuard>
    </div>
  );
}
