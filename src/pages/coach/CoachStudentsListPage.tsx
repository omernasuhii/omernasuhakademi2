// FILE: src/pages/coach/CoachStudentsListPage.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { Search, UserPlus } from 'lucide-react';
import {
  Button,
  DataStateBoundary,
  DataTable,
  Input,
  Select,
} from '@/components/ui';
import { resolveParametricRoute } from '@/lib/config/blueprint';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  coachPortfolioService,
  type CoachPortfolioContextFilter,
  type CoachPortfolioItem,
} from '@/lib/services/coach-portfolio.service';
import { selectActiveStudent } from '@/lib/stores/activeStudentStore';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { CONTEXT_TYPES, LINK_ACCESS_STATUSES, type LinkAccessStatus } from '@/lib/types/constants';
import type { SelectableStudentItem } from '@/lib/utils/active-student-context';
import { safeTimestampToMs } from '@/lib/utils/firestore-safe';
import { buildCoachPortfolioColumns } from './portfolio/coach-portfolio-columns';

function toSelectableStudent(item: CoachPortfolioItem): SelectableStudentItem {
  const orgId = item.link.orgId ?? item.link.providerSnapshot?.orgId ?? null;
  const isOrgContext = item.link.contextType === CONTEXT_TYPES.ORGANIZATION && Boolean(orgId);
  const relationKind: SelectableStudentItem['relationKind'] = !isOrgContext
    ? 'independent_coaching'
    : item.membershipScope === 'coaching_only'
      ? 'external_coaching'
      : 'institutional_coaching';
  const membershipMode: SelectableStudentItem['membershipMode'] = !isOrgContext
    ? null
    : item.membershipScope === 'coaching_only'
      ? 'coaching_only'
      : 'full_course';

  return {
    studentUid: item.link.studentId,
    displayName: item.studentName,
    avatarUrl: item.avatarUrl,
    email: item.link.studentSnapshot?.email ?? null,
    gradeLabel: item.studentGradeId,
    trackLabel: null,
    relationKind,
    linkId: item.link.id,
    orgId,
    orgName: item.link.providerSnapshot?.orgName ?? null,
    activeCoachOrgId: isOrgContext ? orgId : null,
    membershipMode,
    accessStatus: item.link.accessStatus,
    creditSummary: null,
    lastActivityAtMs: safeTimestampToMs(item.link.updatedAt ?? item.link.startedAt, 0) || null,
  };
}

export function CoachStudentsListPage({ onNavigate }: PageComponentProps) {
  const { firebaseUser } = useAuthStore();
  const { t } = useI18nStore();
  const coachId = firebaseUser?.uid ?? null;

  const [contextFilter, setContextFilter] =
    useState<CoachPortfolioContextFilter>('all');
  const [statusFilter, setStatusFilter] = useState<LinkAccessStatus | 'all'>(
    'all'
  );
  const [searchText, setSearchText] = useState('');
  const [items, setItems] = useState<CoachPortfolioItem[]>([]);
  const [cursor, setCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadPortfolio = useCallback(
    async (
      nextCursor: QueryDocumentSnapshot<DocumentData> | null = null,
      append = false
    ): Promise<void> => {
      if (!coachId) {
        return;
      }
      if (append) {
        setIsLoadingMore(true);
      } else {
        setIsLoading(true);
      }
      setErrorMessage(null);

      try {
        const res = await coachPortfolioService.listCoachPortfolioPaginated({
          coachId,
          contextFilter,
          statusFilter,
          searchText,
          limit: 12,
          cursor: nextCursor,
        });
        setItems((prev) => (append ? [...prev, ...res.items] : res.items));
        setCursor(res.lastCursor);
        setHasMore(res.hasMore);
      } catch (err) {
        setErrorMessage(
          err instanceof Error ? err.message : t('coachPortfolio.loadError')
        );
      } finally {
        setIsLoading(false);
        setIsLoadingMore(false);
      }
    },
    [coachId, contextFilter, statusFilter, searchText, t]
  );

  useEffect(() => {
    void loadPortfolio(null, false);
  }, [loadPortfolio]);

  const openStudentRoute = useCallback(
    (
      studentId: string,
      routePattern:
        | '/koc/ogrenciler/:studentId/ozet'
        | '/koc/ogrenciler/:studentId/profil'
        | '/koc/ogrenciler/:studentId/cuzdan',
      portfolioRow?: CoachPortfolioItem
    ) => {
      const matched =
        portfolioRow ?? items.find((item) => item.link.studentId === studentId);
      if (matched) {
        selectActiveStudent(toSelectableStudent(matched));
      }
      onNavigate(resolveParametricRoute(routePattern, { studentId }));
    },
    [items, onNavigate]
  );

  const columns = useMemo(
    () =>
      buildCoachPortfolioColumns({
        t,
        onOpenOverview: (studentId) =>
          openStudentRoute(studentId, '/koc/ogrenciler/:studentId/ozet'),
        onOpenProfile: (studentId) =>
          openStudentRoute(studentId, '/koc/ogrenciler/:studentId/profil'),
        onOpenWallet: (studentId) =>
          openStudentRoute(studentId, '/koc/ogrenciler/:studentId/cuzdan'),
      }),
    [t, openStudentRoute]
  );

  const filterChips: Array<{
    key: CoachPortfolioContextFilter;
    label: string;
  }> = [
    { key: 'all', label: t('coachOverview.filterAll') },
    { key: 'independent', label: t('coachOverview.filterIndependent') },
    { key: 'organization', label: t('coachOverview.filterOrganization') },
  ];

  const toolbar = (
    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
      <div className="flex items-center gap-2.5 flex-wrap">
        <div
          role="group"
          aria-label={t('coachOverview.contextFilterAria')}
          className="inline-flex items-center rounded-[var(--radius-md)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] p-1 gap-1"
        >
          {filterChips.map((chip) => {
            const active = contextFilter === chip.key;
            return (
              <button
                key={chip.key}
                type="button"
                onClick={() => setContextFilter(chip.key)}
                className={`px-3 py-1.5 rounded-[var(--radius-sm)] text-[length:var(--text-xs)] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] font-semibold'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>

        <div className="w-48">
          <Select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as LinkAccessStatus | 'all')
            }
            options={[
              { value: 'all', label: t('coachPortfolio.statusFilterAll') },
              {
                value: LINK_ACCESS_STATUSES.ACTIVE,
                label: t('coachPortfolio.status_active'),
              },
              {
                value: LINK_ACCESS_STATUSES.GRACE_PERIOD,
                label: t('coachPortfolio.status_grace_period'),
              },
              {
                value: LINK_ACCESS_STATUSES.FROZEN_LOCKED,
                label: t('coachPortfolio.status_frozen_locked'),
              },
              {
                value: LINK_ACCESS_STATUSES.PENDING_APPROVAL,
                label: t('coachPortfolio.status_pending_approval'),
              },
              {
                value: LINK_ACCESS_STATUSES.ENDED_BY_STUDENT,
                label: t('coachPortfolio.status_ended_by_student'),
              },
              {
                value: LINK_ACCESS_STATUSES.ENDED_BY_PROVIDER,
                label: t('coachPortfolio.status_ended_by_provider'),
              },
            ]}
          />
        </div>
      </div>

      <div className="w-full lg:w-72">
        <Input
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          placeholder={t('coachPortfolio.searchPlaceholder')}
          leftAddon={<Search className="h-4 w-4" aria-hidden="true" />}
        />
      </div>
    </div>
  );

  return (
    <div className="max-w-[var(--container-max)] mx-auto space-y-[var(--space-5)]">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-[var(--space-4)]">
        <div className="space-y-1 min-w-0">
          <h1 className="text-[length:var(--text-2xl)] font-semibold tracking-tight text-[var(--text-primary)]">
            {t('coachPortfolio.title')}
          </h1>
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
            {t('coachPortfolio.subtitle')}
          </p>
        </div>

        <Button
          variant="primary"
          size="md"
          className="whitespace-nowrap shrink-0"
          leftIcon={<UserPlus className="h-4 w-4" />}
          onClick={() => onNavigate('/koc/talepler')}
        >
          {t('coachPortfolio.requestsCta')}
        </Button>
      </header>

      <DataStateBoundary
        loading={isLoading}
        error={errorMessage}
        isEmpty={false}
        onRetry={() => void loadPortfolio(null, false)}
      >
        <DataTable
          columns={columns}
          data={items}
          getRowKey={(row) => row.link.id}
          toolbar={toolbar}
          onRowClick={(row) =>
            openStudentRoute(
              row.link.studentId,
              '/koc/ogrenciler/:studentId/ozet',
              row
            )
          }
          emptyTitle={t('coachPortfolio.emptyTitle')}
          emptyDescription={t('coachPortfolio.emptyDesc')}
          emptyActionLabel={t('coachPortfolio.requestsCta')}
          onEmptyAction={() => onNavigate('/koc/talepler')}
          hasMore={hasMore}
          isLoadingMore={isLoadingMore}
          onLoadMore={() => void loadPortfolio(cursor, true)}
          ariaLabel={t('coachPortfolio.tableAria')}
        />
      </DataStateBoundary>
    </div>
  );
}

export default CoachStudentsListPage;
