// FILE: src/pages/admin/AdminOverviewPage.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  Archive,
  ArrowUpRight,
  BellRing,
  CheckCircle2,
  EyeOff,
  Megaphone,
  Pin,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  TrendingUp,
  Users,
} from 'lucide-react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  Badge,
  type BadgeTone,
  Button,
  Card,
  type ColumnDef,
  ConfirmModal,
  DataStateBoundary,
  DataTable,
  EmptyState,
  Input,
  Modal,
  Select,
  type SelectOption,
  Switch,
  Textarea,
  toast,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import {
  adminOverviewService,
  type AnnouncementPriority,
  type AnnouncementStatus,
  AppError,
} from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { useRbacStore } from '@/lib/stores/rbac.store';
import { ROLE_IDS, type RoleId } from '@/lib/types/constants';
import type { AnnouncementDoc } from '@/lib/types/domains/engagement';
import type {
  AnalyticsRollupDoc,
  ErrorLogDoc,
  RiskAlertDoc,
} from '@/lib/types/domains/system';

const ROLE_ID_LIST: ReadonlyArray<RoleId> = Object.values(ROLE_IDS);

function getSeverityTone(severity: string): BadgeTone {
  const normalized = severity.toLowerCase();
  if (
    normalized === 'critical' ||
    normalized === 'error' ||
    normalized === 'high'
  ) {
    return 'danger';
  }
  if (normalized === 'warning' || normalized === 'medium') {
    return 'warning';
  }
  return 'info';
}

function getPriorityTone(priority: string): BadgeTone {
  if (priority === 'urgent' || priority === 'high') {
    return 'danger';
  }
  if (priority === 'normal') {
    return 'accent';
  }
  return 'neutral';
}

function getAnnouncementStatusTone(status: string): BadgeTone {
  if (status === 'published') {
    return 'success';
  }
  if (status === 'draft') {
    return 'warning';
  }
  return 'neutral';
}

export default function AdminOverviewPage({
  page,
  onNavigate,
}: PageComponentProps) {
  const { t, formatNumber, formatCurrency, formatDateTime } = useI18nStore();
  const { checkAccess, can } = useRbacStore();

  const accessDecision = useMemo(
    () =>
      checkAccess({
        routePath: page.routePath,
        panelKey: page.panelKey,
        requiredPermissions: page.requiredPermissions,
      }),
    [checkAccess, page.panelKey, page.requiredPermissions, page.routePath]
  );

  const canManageAnnouncements = can('admin.system.manage') || can('*');

  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<AppError | unknown | null>(null);

  const [rollup, setRollup] = useState<AnalyticsRollupDoc | null>(null);
  const [openErrors, setOpenErrors] = useState<ErrorLogDoc[]>([]);
  const [openRisks, setOpenRisks] = useState<RiskAlertDoc[]>([]);

  const [announcementStatusFilter, setAnnouncementStatusFilter] = useState<
    AnnouncementStatus | 'all'
  >('all');
  const [announcementSearchQuery, setAnnouncementSearchQuery] =
    useState<string>('');
  const [announcements, setAnnouncements] = useState<AnnouncementDoc[]>([]);
  const [announcementsCursor, setAnnouncementsCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMoreAnnouncements, setHasMoreAnnouncements] =
    useState<boolean>(false);
  const [isLoadingMoreAnnouncements, setIsLoadingMoreAnnouncements] =
    useState<boolean>(false);

  const [updatingErrorId, setUpdatingErrorId] = useState<string | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<AnnouncementDoc | null>(
    null
  );
  const [isArchiving, setIsArchiving] = useState<boolean>(false);

  // Yeni Duyuru Modal state
  const [isCreateModalOpen, setIsCreateModalOpen] = useState<boolean>(false);
  const [isCreatingAnnouncement, setIsCreatingAnnouncement] =
    useState<boolean>(false);
  const [formTitle, setFormTitle] = useState<string>('');
  const [formSummary, setFormSummary] = useState<string>('');
  const [formContent, setFormContent] = useState<string>('');
  const [formCategory, setFormCategory] = useState<string>('Sistem');
  const [formPriority, setFormPriority] =
    useState<AnnouncementPriority>('normal');
  const [formStatus, setFormStatus] = useState<'published' | 'draft'>(
    'published'
  );
  const [formActionUrl, setFormActionUrl] = useState<string>('');
  const [formIsPinned, setFormIsPinned] = useState<boolean>(false);
  const [formTargetAudience, setFormTargetAudience] = useState<string[]>([
    ROLE_IDS.STUDENT,
    ROLE_IDS.COACH,
    ROLE_IDS.INSTITUTION_ADMIN,
  ]);

  const loadDashboardData = useCallback(
    async (statusFilter: AnnouncementStatus | 'all') => {
      setLoading(true);
      setError(null);
      try {
        const [rollupRes, errorsRes, risksRes, announcementsRes] =
          await Promise.all([
            adminOverviewService.getGlobalLatestRollup(),
            adminOverviewService.listRecentCriticalErrors(10),
            adminOverviewService.listOpenSystemRisks(10),
            adminOverviewService.listAnnouncements({
              status: statusFilter,
              limit: 15,
            }),
          ]);

        setRollup(rollupRes);
        setOpenErrors(errorsRes);
        setOpenRisks(risksRes);
        setAnnouncements(announcementsRes.items);
        setAnnouncementsCursor(announcementsRes.lastCursor);
        setHasMoreAnnouncements(announcementsRes.hasMore);
      } catch (err) {
        setError(err);
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!accessDecision.allowed) {
      setLoading(false);
      return;
    }
    void loadDashboardData(announcementStatusFilter);
  }, [accessDecision.allowed, announcementStatusFilter, loadDashboardData]);

  const handleLoadMoreAnnouncements = async (): Promise<void> => {
    if (!hasMoreAnnouncements || isLoadingMoreAnnouncements) {
      return;
    }
    setIsLoadingMoreAnnouncements(true);
    try {
      const nextRes = await adminOverviewService.listAnnouncements({
        status: announcementStatusFilter,
        cursor: announcementsCursor,
        limit: 15,
      });
      setAnnouncements((prev) => [...prev, ...nextRes.items]);
      setAnnouncementsCursor(nextRes.lastCursor);
      setHasMoreAnnouncements(nextRes.hasMore);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('errors.UNKNOWN_ERROR')
      );
    } finally {
      setIsLoadingMoreAnnouncements(false);
    }
  };

  const handleMarkErrorStatus = async (
    errorId: string,
    nextStatus: 'resolved' | 'ignored'
  ): Promise<void> => {
    setUpdatingErrorId(errorId);
    try {
      await adminOverviewService.markErrorStatus(errorId, nextStatus);
      setOpenErrors((prev) => prev.filter((item) => item.id !== errorId));
      toast.success(t('adminOverview.errorStatusUpdatedToast'));
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('errors.UNKNOWN_ERROR')
      );
    } finally {
      setUpdatingErrorId(null);
    }
  };

  const handleConfirmArchive = async (): Promise<void> => {
    if (!archiveTarget) {
      return;
    }
    setIsArchiving(true);
    try {
      await adminOverviewService.archiveAnnouncement(archiveTarget.id);
      setAnnouncements((prev) =>
        prev.map((item) =>
          item.id === archiveTarget.id
            ? { ...item, status: 'archived' }
            : item
        )
      );
      toast.success(t('adminOverview.announcementArchivedToast'));
      setArchiveTarget(null);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('errors.UNKNOWN_ERROR')
      );
    } finally {
      setIsArchiving(false);
    }
  };

  const toggleAudienceRole = (roleId: string): void => {
    setFormTargetAudience((prev) =>
      prev.includes(roleId)
        ? prev.filter((r) => r !== roleId)
        : [...prev, roleId]
    );
  };

  const resetCreateForm = (): void => {
    setFormTitle('');
    setFormSummary('');
    setFormContent('');
    setFormCategory('Sistem');
    setFormPriority('normal');
    setFormStatus('published');
    setFormActionUrl('');
    setFormIsPinned(false);
    setFormTargetAudience([
      ROLE_IDS.STUDENT,
      ROLE_IDS.COACH,
      ROLE_IDS.INSTITUTION_ADMIN,
    ]);
  };

  const handleCreateAnnouncement = async (): Promise<void> => {
    if (
      !formTitle.trim() ||
      !formContent.trim() ||
      formTargetAudience.length === 0
    ) {
      toast.warning(t('adminOverview.validationRequiredError'));
      return;
    }

    setIsCreatingAnnouncement(true);
    try {
      const created = await adminOverviewService.createAnnouncement({
        title: formTitle,
        summary: formSummary || null,
        content: formContent,
        category: formCategory || null,
        priority: formPriority,
        targetAudience: formTargetAudience,
        isPinned: formIsPinned,
        actionUrl: formActionUrl || null,
        status: formStatus,
      });

      setAnnouncements((prev) => [created, ...prev]);
      toast.success(t('adminOverview.announcementCreatedToast'));
      setIsCreateModalOpen(false);
      resetCreateForm();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('errors.UNKNOWN_ERROR')
      );
    } finally {
      setIsCreatingAnnouncement(false);
    }
  };

  const publishedAnnouncementsCount = useMemo(
    () => announcements.filter((a) => a.status === 'published').length,
    [announcements]
  );

  const filteredAnnouncements = useMemo(() => {
    const cleanQuery = announcementSearchQuery.trim().toLowerCase();
    if (!cleanQuery) {
      return announcements;
    }
    return announcements.filter(
      (row) =>
        row.title.toLowerCase().includes(cleanQuery) ||
        (row.summary?.toLowerCase().includes(cleanQuery) ?? false) ||
        (row.category?.toLowerCase().includes(cleanQuery) ?? false)
    );
  }, [announcementSearchQuery, announcements]);

  const statusFilterOptions: ReadonlyArray<SelectOption> = useMemo(
    () => [
      { value: 'all', label: t('adminOverview.filterAllStatuses') },
      { value: 'published', label: t('adminOverview.statusPublished') },
      { value: 'draft', label: t('adminOverview.statusDraft') },
      { value: 'archived', label: t('adminOverview.statusArchived') },
    ],
    [t]
  );

  const priorityOptions: ReadonlyArray<SelectOption> = useMemo(
    () => [
      { value: 'low', label: t('adminOverview.priorityLow') },
      { value: 'normal', label: t('adminOverview.priorityNormal') },
      { value: 'high', label: t('adminOverview.priorityHigh') },
      { value: 'urgent', label: t('adminOverview.priorityUrgent') },
    ],
    [t]
  );

  const publishStatusOptions: ReadonlyArray<SelectOption> = useMemo(
    () => [
      { value: 'published', label: t('adminOverview.statusPublished') },
      { value: 'draft', label: t('adminOverview.statusDraft') },
    ],
    [t]
  );

  const errorColumns: ReadonlyArray<ColumnDef<ErrorLogDoc>> = useMemo(
    () => [
      {
        key: 'severity',
        label: t('adminOverview.colSeverity'),
        render: (row: ErrorLogDoc) => (
          <Badge tone={getSeverityTone(row.severity)} dot>
            {row.severity}
          </Badge>
        ),
      },
      {
        key: 'errorCode',
        label: t('adminOverview.colErrorCode'),
        render: (row: ErrorLogDoc) => (
          <code className="text-[length:var(--text-xs)] font-mono text-[var(--text-primary)]">
            {row.errorCode ?? row.source}
          </code>
        ),
      },
      {
        key: 'routePath',
        label: t('adminOverview.colRoutePath'),
        render: (row: ErrorLogDoc) => (
          <span className="text-[length:var(--text-xs)] font-mono text-[var(--text-secondary)]">
            {row.routePath ?? '—'}
          </span>
        ),
      },
      {
        key: 'errorMessage',
        label: t('adminOverview.colMessage'),
        render: (row: ErrorLogDoc) => (
          <div className="max-w-xs">
            <p className="text-[length:var(--text-xs)] text-[var(--text-primary)] line-clamp-2">
              {row.errorMessage}
            </p>
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {formatDateTime(row.createdAt)}
            </span>
          </div>
        ),
      },
      {
        key: 'actions',
        label: t('adminOverview.colActions'),
        align: 'right',
        render: (row: ErrorLogDoc) => (
          <div className="inline-flex items-center justify-end gap-1.5">
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
              isSubmitting={updatingErrorId === row.id}
              onClick={() => void handleMarkErrorStatus(row.id, 'resolved')}
            >
              {t('adminOverview.markResolvedCta')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              leftIcon={<EyeOff className="h-3.5 w-3.5" />}
              disabled={updatingErrorId === row.id}
              onClick={() => void handleMarkErrorStatus(row.id, 'ignored')}
            >
              {t('adminOverview.markIgnoredCta')}
            </Button>
          </div>
        ),
      },
    ],
    [formatDateTime, t, updatingErrorId]
  );

  const riskColumns: ReadonlyArray<ColumnDef<RiskAlertDoc>> = useMemo(
    () => [
      {
        key: 'targetName',
        label: t('adminOverview.colTargetName'),
        render: (row: RiskAlertDoc) => (
          <div className="space-y-0.5">
            <p className="font-medium text-[var(--text-primary)]">
              {row.targetName}
            </p>
            <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
              {row.targetType} • {formatDateTime(row.detectedAt)}
            </span>
          </div>
        ),
      },
      {
        key: 'category',
        label: t('adminOverview.colCategory'),
        render: (row: RiskAlertDoc) => (
          <Badge tone="neutral">{String(row.category)}</Badge>
        ),
      },
      {
        key: 'severity',
        label: t('adminOverview.colSeverity'),
        render: (row: RiskAlertDoc) => (
          <Badge tone={getSeverityTone(row.severity)} dot>
            {row.severity}
          </Badge>
        ),
      },
      {
        key: 'summary',
        label: t('adminOverview.colSummary'),
        render: (row: RiskAlertDoc) => (
          <div className="max-w-xs">
            <p className="text-[length:var(--text-xs)] font-medium text-[var(--text-primary)]">
              {row.title}
            </p>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] line-clamp-2">
              {row.summary}
            </p>
          </div>
        ),
      },
    ],
    [formatDateTime, t]
  );

  const announcementColumns: ReadonlyArray<ColumnDef<AnnouncementDoc>> =
    useMemo(
      () => [
        {
          key: 'title',
          label: t('adminOverview.colTitle'),
          sortable: true,
          sortValue: (row: AnnouncementDoc) => row.title,
          render: (row: AnnouncementDoc) => (
            <div className="space-y-1 max-w-md">
              <div className="flex items-center gap-2 flex-wrap">
                {row.isPinned && (
                  <Badge tone="accent" size="sm">
                    <Pin className="h-3 w-3 mr-1 inline" />
                    {t('adminOverview.pinnedBadge')}
                  </Badge>
                )}
                <span className="font-semibold text-[var(--text-primary)]">
                  {row.title}
                </span>
                {row.category && (
                  <Badge tone="neutral" size="sm">
                    {row.category}
                  </Badge>
                )}
              </div>
              {row.summary && (
                <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] line-clamp-2">
                  {row.summary}
                </p>
              )}
              <span className="text-[length:var(--text-xs)] text-[var(--text-muted)] block">
                {formatDateTime(row.createdAt)}
              </span>
            </div>
          ),
        },
        {
          key: 'priority',
          label: t('adminOverview.colPriority'),
          sortable: true,
          sortValue: (row: AnnouncementDoc) => row.priority,
          render: (row: AnnouncementDoc) => (
            <Badge tone={getPriorityTone(row.priority)}>
              {row.priority === 'urgent'
                ? t('adminOverview.priorityUrgent')
                : row.priority === 'high'
                  ? t('adminOverview.priorityHigh')
                  : row.priority === 'low'
                    ? t('adminOverview.priorityLow')
                    : t('adminOverview.priorityNormal')}
            </Badge>
          ),
        },
        {
          key: 'targetAudience',
          label: t('adminOverview.colAudience'),
          render: (row: AnnouncementDoc) => (
            <div className="flex flex-wrap gap-1 max-w-xs">
              {row.targetAudience.map((roleKey: string) => (
                <Badge key={roleKey} tone="neutral" size="sm">
                  {t(`roles.${roleKey}`)}
                </Badge>
              ))}
            </div>
          ),
        },
        {
          key: 'viewsCount',
          label: t('adminOverview.colViews'),
          align: 'right',
          sortable: true,
          sortValue: (row: AnnouncementDoc) => row.viewsCount,
          render: (row: AnnouncementDoc) => (
            <span className="font-mono text-[length:var(--text-xs)] text-[var(--text-secondary)]">
              {formatNumber(row.viewsCount)}
            </span>
          ),
        },
        {
          key: 'status',
          label: t('adminOverview.colStatus'),
          render: (row: AnnouncementDoc) => (
            <Badge tone={getAnnouncementStatusTone(row.status)} dot>
              {row.status === 'published'
                ? t('adminOverview.statusPublished')
                : row.status === 'draft'
                  ? t('adminOverview.statusDraft')
                  : t('adminOverview.statusArchived')}
            </Badge>
          ),
        },
        {
          key: 'actions',
          label: t('adminOverview.colActions'),
          align: 'right',
          render: (row: AnnouncementDoc) => (
            <div className="inline-flex items-center justify-end gap-1.5">
              {row.status !== 'archived' && canManageAnnouncements && (
                <Button
                  size="sm"
                  variant="outline"
                  leftIcon={<Archive className="h-3.5 w-3.5" />}
                  onClick={() => setArchiveTarget(row)}
                >
                  {t('adminOverview.archiveCta')}
                </Button>
              )}
            </div>
          ),
        },
      ],
      [canManageAnnouncements, formatDateTime, formatNumber, t]
    );

  return (
    <DataStateBoundary
      loading={loading}
      error={error}
      accessDecision={accessDecision}
      isEmpty={false}
      skeletonVariant="kpi"
      onRetry={() => void loadDashboardData(announcementStatusFilter)}
    >
      <div className="space-y-[var(--space-6)]">
        {/* Sayfa Başlığı ve Yenile Aksiyonu */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)] tracking-tight">
              {t('adminOverview.pageTitle')}
            </h1>
            <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
              {t('adminOverview.pageSubtitle')}
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <Button
              variant="outline"
              size="sm"
              leftIcon={<RefreshCw className="h-4 w-4" />}
              onClick={() => void loadDashboardData(announcementStatusFilter)}
            >
              {t('common.refresh')}
            </Button>
            {canManageAnnouncements && (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Plus className="h-4 w-4" />}
                onClick={() => setIsCreateModalOpen(true)}
              >
                {t('adminOverview.newAnnouncementCta')}
              </Button>
            )}
          </div>
        </div>

        {/* Üst KPI Şeridi (4 Glassmorphism Card) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-[var(--space-4)]">
          <Card variant="glass" padding="md">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1.5">
                <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-secondary)]">
                  {t('adminOverview.kpiActiveUsersLabel')}
                </span>
                {rollup ? (
                  <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
                    {formatNumber(rollup.academic.activeStudents ?? 0)}
                  </p>
                ) : (
                  <div className="pt-1">
                    <Badge tone="warning" dot>
                      {t('adminOverview.kpiNoRollupYet')}
                    </Badge>
                  </div>
                )}
              </div>
              <div className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
                <Users className="h-5 w-5" aria-hidden="true" />
              </div>
            </div>
          </Card>

          <Card variant="glass" padding="md">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1.5">
                <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-secondary)]">
                  {t('adminOverview.kpiCriticalErrorsLabel')}
                </span>
                <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
                  {formatNumber(openErrors.length)}
                </p>
              </div>
              <div className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--status-danger-soft)] text-[var(--status-danger)] flex items-center justify-center shrink-0">
                <AlertOctagon className="h-5 w-5" aria-hidden="true" />
              </div>
            </div>
          </Card>

          <Card variant="glass" padding="md">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1.5">
                <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-secondary)]">
                  {t('adminOverview.kpiOpenRisksLabel')}
                </span>
                <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
                  {formatNumber(openRisks.length)}
                </p>
              </div>
              <div className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--status-warning-soft)] text-[var(--status-warning)] flex items-center justify-center shrink-0">
                <ShieldAlert className="h-5 w-5" aria-hidden="true" />
              </div>
            </div>
          </Card>

          <Card variant="glass" padding="md">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1.5">
                <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-secondary)]">
                  {t('adminOverview.kpiPublishedAnnouncementsLabel')}
                </span>
                <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
                  {formatNumber(publishedAnnouncementsCount)}
                </p>
              </div>
              <div className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--status-success-soft)] text-[var(--status-success)] flex items-center justify-center shrink-0">
                <Megaphone className="h-5 w-5" aria-hidden="true" />
              </div>
            </div>
          </Card>
        </div>

        {/* Ekosistem Sağlık & Özet Bölümü (analytics_rollups) */}
        <Card
          variant="elevated"
          header={
            <div className="space-y-0.5">
              <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                {t('adminOverview.healthSectionTitle')}
              </h2>
              <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                {t('adminOverview.healthSectionSubtitle')}
              </p>
            </div>
          }
        >
          {rollup ? (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-[var(--space-4)]">
              {/* Akademik Metrikler */}
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-[var(--space-4)] space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                    {t('adminOverview.academicGroupTitle')}
                  </h4>
                  <TrendingUp className="h-4 w-4 text-[var(--accent-primary)]" />
                </div>
                <dl className="grid grid-cols-2 gap-3 text-[length:var(--text-xs)]">
                  <div>
                    <dt className="text-[var(--text-muted)]">
                      {t('adminOverview.metricActiveStudents')}
                    </dt>
                    <dd className="font-semibold text-[length:var(--text-base)] text-[var(--text-primary)]">
                      {formatNumber(rollup.academic.activeStudents ?? 0)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-muted)]">
                      {t('adminOverview.metricCompletedTasks')}
                    </dt>
                    <dd className="font-semibold text-[length:var(--text-base)] text-[var(--text-primary)]">
                      {formatNumber(rollup.academic.completedTasks ?? 0)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-muted)]">
                      {t('adminOverview.metricTaskRate')}
                    </dt>
                    <dd className="font-semibold text-[length:var(--text-base)] text-[var(--text-primary)]">
                      %{formatNumber(rollup.academic.taskCompletionRate ?? 0)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-muted)]">
                      {t('adminOverview.metricStudyMinutes')}
                    </dt>
                    <dd className="font-semibold text-[length:var(--text-base)] text-[var(--text-primary)]">
                      {formatNumber(rollup.academic.totalStudyMinutes ?? 0)}
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Finansal Metrikler */}
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-[var(--space-4)] space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                    {t('adminOverview.financeGroupTitle')}
                  </h4>
                  <Activity className="h-4 w-4 text-[var(--status-success)]" />
                </div>
                <dl className="grid grid-cols-2 gap-3 text-[length:var(--text-xs)]">
                  <div>
                    <dt className="text-[var(--text-muted)]">
                      {t('adminOverview.metricGrossRevenue')}
                    </dt>
                    <dd className="font-semibold text-[length:var(--text-base)] text-[var(--text-primary)]">
                      {formatCurrency(rollup.finance.grossRevenue ?? 0)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-muted)]">
                      {t('adminOverview.metricNetRevenue')}
                    </dt>
                    <dd className="font-semibold text-[length:var(--text-base)] text-[var(--text-primary)]">
                      {formatCurrency(rollup.finance.netRevenue ?? 0)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-muted)]">
                      {t('adminOverview.metricPrepaidDeductions')}
                    </dt>
                    <dd className="font-semibold text-[length:var(--text-base)] text-[var(--text-primary)]">
                      {formatCurrency(
                        rollup.finance.prepaidDeductionsTotal ?? 0
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-muted)]">
                      {t('adminOverview.metricActiveSubs')}
                    </dt>
                    <dd className="font-semibold text-[length:var(--text-base)] text-[var(--text-primary)]">
                      {formatNumber(
                        rollup.finance.activeSubscriptionsCount ?? 0
                      )}
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Operasyon & AI Metrikleri */}
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-[var(--space-4)] space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
                    {t('adminOverview.operationsGroupTitle')}
                  </h4>
                  <BellRing className="h-4 w-4 text-[var(--status-warning)]" />
                </div>
                <dl className="grid grid-cols-2 gap-3 text-[length:var(--text-xs)]">
                  <div>
                    <dt className="text-[var(--text-muted)]">
                      {t('adminOverview.metricAppointments')}
                    </dt>
                    <dd className="font-semibold text-[length:var(--text-base)] text-[var(--text-primary)]">
                      {formatNumber(
                        rollup.operations.appointmentsCompleted ?? 0
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-muted)]">
                      {t('adminOverview.metricTurnstileCheckins')}
                    </dt>
                    <dd className="font-semibold text-[length:var(--text-base)] text-[var(--text-primary)]">
                      {formatNumber(
                        rollup.operations.turnstileCheckinsCount ?? 0
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-muted)]">
                      {t('adminOverview.metricOpenRisks')}
                    </dt>
                    <dd className="font-semibold text-[length:var(--text-base)] text-[var(--text-primary)]">
                      {formatNumber(
                        rollup.operations.openRiskAlertsCount ?? 0
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--text-muted)]">
                      {t('adminOverview.metricAiTokens')}
                    </dt>
                    <dd className="font-semibold text-[length:var(--text-base)] text-[var(--text-primary)]">
                      {formatNumber(rollup.operations.aiTokensConsumed ?? 0)}
                    </dd>
                  </div>
                </dl>
              </div>
            </div>
          ) : (
            <EmptyState
              icon={<Activity className="h-6 w-6" />}
              title={t('adminOverview.healthEmptyTitle')}
              description={t('adminOverview.healthEmptyDescription')}
            />
          )}
        </Card>

        {/* İki Sütunlu Operasyon Izgarası (error_logs + risk_alerts) */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-[var(--space-6)]">
          <Card
            variant="default"
            padding="none"
            header={
              <div className="flex items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                    {t('adminOverview.errorsCardTitle')}
                  </h2>
                  <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                    {t('adminOverview.errorsCardSubtitle')}
                  </p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  rightIcon={<ArrowUpRight className="h-3.5 w-3.5" />}
                  onClick={() => onNavigate('/yonetici/denetim-hata-loglari')}
                >
                  {t('adminOverview.viewAllLogsCta')}
                </Button>
              </div>
            }
          >
            <DataTable
              columns={errorColumns}
              data={openErrors}
              getRowKey={(row) => row.id}
              emptyTitle={t('adminOverview.errorsEmptyTitle')}
              emptyDescription={t('adminOverview.errorsEmptyDescription')}
              className="border-0 shadow-none rounded-none"
            />
          </Card>

          <Card
            variant="default"
            padding="none"
            header={
              <div className="space-y-0.5">
                <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                  {t('adminOverview.risksCardTitle')}
                </h2>
                <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                  {t('adminOverview.risksCardSubtitle')}
                </p>
              </div>
            }
          >
            <DataTable
              columns={riskColumns}
              data={openRisks}
              getRowKey={(row) => row.id}
              emptyTitle={t('adminOverview.risksEmptyTitle')}
              emptyDescription={t('adminOverview.risksEmptyDescription')}
              className="border-0 shadow-none rounded-none"
            />
          </Card>
        </div>

        {/* Sistem Duyuruları Yönetimi (announcements) */}
        <Card
          variant="default"
          padding="none"
          header={
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="space-y-0.5">
                <h2 className="text-[length:var(--text-base)] font-semibold text-[var(--text-primary)]">
                  {t('adminOverview.announcementsTitle')}
                </h2>
                <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                  {t('adminOverview.announcementsSubtitle')}
                </p>
              </div>
              {canManageAnnouncements && (
                <Button
                  variant="primary"
                  size="sm"
                  leftIcon={<Plus className="h-4 w-4" />}
                  onClick={() => setIsCreateModalOpen(true)}
                >
                  {t('adminOverview.newAnnouncementCta')}
                </Button>
              )}
            </div>
          }
        >
          <DataTable
            columns={announcementColumns}
            data={filteredAnnouncements}
            getRowKey={(row) => row.id}
            toolbar={
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="w-full sm:max-w-xs">
                  <Input
                    value={announcementSearchQuery}
                    onChange={(e) => setAnnouncementSearchQuery(e.target.value)}
                    placeholder={t('ui.tableSearchPlaceholder')}
                    leftAddon={<Search className="h-4 w-4" />}
                  />
                </div>
                <div className="w-full sm:w-52">
                  <Select
                    options={statusFilterOptions}
                    value={announcementStatusFilter}
                    onChange={(e) =>
                      setAnnouncementStatusFilter(
                        e.target.value as AnnouncementStatus | 'all'
                      )
                    }
                    aria-label={t('adminOverview.colStatus')}
                  />
                </div>
              </div>
            }
            emptyTitle={t('adminOverview.announcementsEmptyTitle')}
            emptyDescription={t('adminOverview.announcementsEmptyDescription')}
            emptyActionLabel={
              canManageAnnouncements
                ? t('adminOverview.newAnnouncementCta')
                : undefined
            }
            onEmptyAction={
              canManageAnnouncements
                ? () => setIsCreateModalOpen(true)
                : undefined
            }
            hasMore={hasMoreAnnouncements}
            isLoadingMore={isLoadingMoreAnnouncements}
            onLoadMore={() => void handleLoadMoreAnnouncements()}
            className="border-0 shadow-none rounded-none"
          />
        </Card>

        {/* Yeni Duyuru Oluştur Modal */}
        <Modal
          open={isCreateModalOpen}
          onClose={() => {
            if (!isCreatingAnnouncement) {
              setIsCreateModalOpen(false);
            }
          }}
          title={t('adminOverview.modalCreateTitle')}
          description={t('adminOverview.modalCreateDescription')}
          size="lg"
          footer={
            <>
              <Button
                variant="outline"
                disabled={isCreatingAnnouncement}
                onClick={() => setIsCreateModalOpen(false)}
              >
                {t('common.cancel')}
              </Button>
              <Button
                variant="primary"
                isSubmitting={isCreatingAnnouncement}
                onClick={() => void handleCreateAnnouncement()}
              >
                {t('common.save')}
              </Button>
            </>
          }
        >
          <div className="space-y-4">
            <Input
              label={t('adminOverview.fieldTitleLabel')}
              required
              value={formTitle}
              onChange={(e) => setFormTitle(e.target.value)}
              placeholder={t('adminOverview.fieldTitlePlaceholder')}
            />

            <Input
              label={t('adminOverview.fieldSummaryLabel')}
              value={formSummary}
              onChange={(e) => setFormSummary(e.target.value)}
              placeholder={t('adminOverview.fieldSummaryPlaceholder')}
            />

            <Textarea
              label={t('adminOverview.fieldContentLabel')}
              required
              rows={4}
              maxLength={2000}
              value={formContent}
              onChange={(e) => setFormContent(e.target.value)}
              placeholder={t('adminOverview.fieldContentPlaceholder')}
            />

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Input
                label={t('adminOverview.fieldCategoryLabel')}
                value={formCategory}
                onChange={(e) => setFormCategory(e.target.value)}
                placeholder={t('adminOverview.fieldCategoryPlaceholder')}
              />

              <Select
                label={t('adminOverview.fieldPriorityLabel')}
                options={priorityOptions}
                value={formPriority}
                onChange={(e) =>
                  setFormPriority(e.target.value as AnnouncementPriority)
                }
              />

              <Select
                label={t('adminOverview.fieldStatusLabel')}
                options={publishStatusOptions}
                value={formStatus}
                onChange={(e) =>
                  setFormStatus(e.target.value as 'published' | 'draft')
                }
              />
            </div>

            <Input
              label={t('adminOverview.fieldActionUrlLabel')}
              value={formActionUrl}
              onChange={(e) => setFormActionUrl(e.target.value)}
              placeholder={t('adminOverview.fieldActionUrlPlaceholder')}
            />

            <Switch
              checked={formIsPinned}
              onChange={setFormIsPinned}
              label={t('adminOverview.fieldIsPinnedLabel')}
              description={t('adminOverview.fieldIsPinnedDescription')}
            />

            <div className="space-y-2">
              <span className="block text-[length:var(--text-sm)] font-medium text-[var(--text-primary)]">
                {t('adminOverview.fieldTargetAudienceLabel')}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {ROLE_ID_LIST.map((roleKey: RoleId) => {
                  const selected = formTargetAudience.includes(roleKey);
                  return (
                    <button
                      key={roleKey}
                      type="button"
                      onClick={() => toggleAudienceRole(roleKey)}
                      className={`px-2.5 py-1.5 rounded-[var(--radius-sm)] text-[length:var(--text-xs)] font-medium border transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] border-[var(--accent-primary)]'
                          : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:bg-[var(--bg-surface-hover)]'
                      }`}
                    >
                      {t(`roles.${roleKey}`)}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </Modal>

        {/* Duyuru Arşivleme Onay Modalı */}
        <ConfirmModal
          open={Boolean(archiveTarget)}
          onClose={() => setArchiveTarget(null)}
          onConfirm={handleConfirmArchive}
          title={t('adminOverview.archiveConfirmTitle')}
          description={t('adminOverview.archiveConfirmDescription')}
          confirmLabel={t('adminOverview.archiveCta')}
          tone="danger"
          isSubmitting={isArchiving}
        />
      </div>
    </DataStateBoundary>
  );
}
