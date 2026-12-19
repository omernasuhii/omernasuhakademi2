// FILE: src/pages/admin/AdminBlueprintNotesPage.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Cpu,
  Database,
  Eye,
  FileCode2,
  Map as MapIcon,
  MessageSquareCode,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react';
import {
  Badge,
  type BadgeTone,
  Button,
  Card,
  type ColumnDef,
  ConfirmModal,
  DataStateBoundary,
  DataTable,
  Drawer,
  Input,
  Modal,
  Select,
  type SelectOption,
  Tabs,
  type TabItem,
  Textarea,
  toast,
} from '@/components/ui';
import {
  BLUEPRINT_PAGES,
  type BlueprintPageEntry,
  PANEL_DEFINITIONS,
  type PanelKey,
  resolveParametricRoute,
} from '@/lib/config/blueprint';
import {
  hasImplementedPage,
  type PageComponentProps,
} from '@/lib/config/page-registry';
import {
  type AiSyncQueueStatus,
  AppError,
  blueprintOpsService,
  type DevNotePriority,
  type DevNoteStatus,
} from '@/lib/services';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { useRbacStore } from '@/lib/stores/rbac.store';
import type { AiSyncQueueDoc } from '@/lib/types/domains/ai-crm-media';
import type { AdminDevNoteDoc } from '@/lib/types/domains/system';

type BlueprintTabId = 'blueprint' | 'dev_notes' | 'rag_queue';

function getNotePriorityTone(priority: string): BadgeTone {
  if (priority === 'high') {
    return 'danger';
  }
  if (priority === 'normal') {
    return 'accent';
  }
  return 'neutral';
}

function getNoteStatusTone(status: string): BadgeTone {
  if (status === 'done') {
    return 'success';
  }
  if (status === 'in_progress') {
    return 'warning';
  }
  return 'info';
}

function getQueueStatusTone(status: string): BadgeTone {
  if (status === 'completed') {
    return 'success';
  }
  if (status === 'failed') {
    return 'danger';
  }
  if (status === 'processing') {
    return 'warning';
  }
  return 'info';
}

function resolveNavigableRoute(routePath: string): string {
  if (!routePath.includes(':')) {
    return routePath;
  }
  return resolveParametricRoute(routePath, {
    studentId: 'demo_student_01',
    courseId: 'demo_course_01',
    examId: 'demo_exam_01',
    templateId: 'demo_template_01',
    bookId: 'demo_book_01',
    branchId: 'demo_branch_01',
    classId: 'demo_class_01',
    orderId: 'demo_order_01',
    pipelineId: 'demo_pipeline_01',
    applicationId: 'demo_app_01',
    id: 'demo_01',
  });
}

export default function AdminBlueprintNotesPage({
  page,
  onNavigate,
}: PageComponentProps) {
  const { t, formatNumber, formatDateTime } = useI18nStore();
  const { checkAccess, can } = useRbacStore();
  const { firebaseUser } = useAuthStore();

  const accessDecision = useMemo(
    () =>
      checkAccess({
        routePath: page.routePath,
        panelKey: page.panelKey,
        requiredPermissions: page.requiredPermissions,
      }),
    [checkAccess, page.panelKey, page.requiredPermissions, page.routePath]
  );

  const canSyncBlueprint = can('admin.blueprint.manage') || can('*');

  const [activeTab, setActiveTab] = useState<BlueprintTabId>('blueprint');
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<AppError | unknown | null>(null);

  // Sekme 1: Site Planı (126 sayfa) state
  const [selectedPanelFilter, setSelectedPanelFilter] = useState<
    PanelKey | 'all'
  >('all');
  const [blueprintSearchQuery, setBlueprintSearchQuery] = useState<string>('');
  const [inspectedPage, setInspectedPage] =
    useState<BlueprintPageEntry | null>(null);
  const [isSyncConfirmOpen, setIsSyncConfirmOpen] = useState<boolean>(false);
  const [isSyncingFirestore, setIsSyncingFirestore] = useState<boolean>(false);

  // Sekme 2: Geliştirici Not Panosu (admin_dev_notes) state
  const [devNotes, setDevNotes] = useState<AdminDevNoteDoc[]>([]);
  const [devNotesSearchQuery, setDevNotesSearchQuery] = useState<string>('');
  const [noteStatusFilter, setNoteStatusFilter] = useState<
    DevNoteStatus | 'all'
  >('all');
  const [notePriorityFilter, setNotePriorityFilter] = useState<
    DevNotePriority | 'all'
  >('all');
  const [updatingNoteId, setUpdatingNoteId] = useState<string | null>(null);

  // Yeni Geliştirici Notu Modal state
  const [isNewNoteModalOpen, setIsNewNoteModalOpen] = useState<boolean>(false);
  const [isCreatingNote, setIsCreatingNote] = useState<boolean>(false);
  const [newNoteRoute, setNewNoteRoute] = useState<string>('/yonetici/ozet');
  const [newNoteTitle, setNewNoteTitle] = useState<string>('');
  const [newNoteBody, setNewNoteBody] = useState<string>('');
  const [newNotePriority, setNewNotePriority] =
    useState<DevNotePriority>('normal');

  // Sekme 3: RAG Senkronizasyon Kuyruğu (ai_sync_queue) state
  const [ragQueueItems, setRagQueueItems] = useState<AiSyncQueueDoc[]>([]);
  const [ragSearchQuery, setRagSearchQuery] = useState<string>('');
  const [ragStatusFilter, setRagStatusFilter] = useState<
    AiSyncQueueStatus | 'all'
  >('all');
  const [pendingRagCount, setPendingRagCount] = useState<number>(0);

  const loadOperationalData = useCallback(
    async (
      statusNoteFilter: DevNoteStatus | 'all',
      priorityNoteFilter: DevNotePriority | 'all',
      queueStatus: AiSyncQueueStatus | 'all'
    ) => {
      setLoading(true);
      setError(null);
      try {
        const [notesResult, queueResult] = await Promise.all([
          blueprintOpsService.listAllDevNotes({
            status: statusNoteFilter,
            priority: priorityNoteFilter,
            limit: 40,
          }),
          blueprintOpsService.listAiSyncQueue({
            status: queueStatus,
            limit: 30,
          }),
        ]);

        setDevNotes(notesResult.items);
        setRagQueueItems(queueResult.page.items);
        setPendingRagCount(queueResult.pendingCount);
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
    void loadOperationalData(
      noteStatusFilter,
      notePriorityFilter,
      ragStatusFilter
    );
  }, [
    accessDecision.allowed,
    loadOperationalData,
    notePriorityFilter,
    noteStatusFilter,
    ragStatusFilter,
  ]);

  const implementedRoutesCount = useMemo(
    () =>
      BLUEPRINT_PAGES.filter((bp) => hasImplementedPage(bp.routePath)).length,
    []
  );

  const openDevNotesCount = useMemo(
    () => devNotes.filter((n) => n.status !== 'done').length,
    [devNotes]
  );

  const filteredBlueprintPages = useMemo(() => {
    const cleanQ = blueprintSearchQuery.trim().toLowerCase();
    return BLUEPRINT_PAGES.filter((bp) => {
      if (
        selectedPanelFilter !== 'all' &&
        bp.panelKey !== selectedPanelFilter
      ) {
        return false;
      }
      if (!cleanQ) {
        return true;
      }
      return (
        bp.title.toLowerCase().includes(cleanQ) ||
        bp.routePath.toLowerCase().includes(cleanQ) ||
        bp.section.toLowerCase().includes(cleanQ) ||
        bp.connectedCollections.some((col) =>
          col.toLowerCase().includes(cleanQ)
        )
      );
    });
  }, [blueprintSearchQuery, selectedPanelFilter]);

  const filteredDevNotes = useMemo(() => {
    const cleanQ = devNotesSearchQuery.trim().toLowerCase();
    if (!cleanQ) {
      return devNotes;
    }
    return devNotes.filter(
      (n) =>
        n.title.toLowerCase().includes(cleanQ) ||
        n.noteBody.toLowerCase().includes(cleanQ) ||
        (n.routePath?.toLowerCase().includes(cleanQ) ?? false)
    );
  }, [devNotes, devNotesSearchQuery]);

  const filteredRagQueueItems = useMemo(() => {
    const cleanQ = ragSearchQuery.trim().toLowerCase();
    if (!cleanQ) {
      return ragQueueItems;
    }
    return ragQueueItems.filter(
      (item) =>
        item.sourceCollection.toLowerCase().includes(cleanQ) ||
        item.sourceDocId.toLowerCase().includes(cleanQ) ||
        item.eventType.toLowerCase().includes(cleanQ)
    );
  }, [ragQueueItems, ragSearchQuery]);

  const handleSyncBlueprintToFirestore = async (): Promise<void> => {
    setIsSyncingFirestore(true);
    try {
      const summary = await blueprintOpsService.syncCodeBlueprintToFirestore();
      toast.success(
        t('adminBlueprint.syncSuccessToast', {
          count: summary.totalCodeRoutes,
        })
      );
      setIsSyncConfirmOpen(false);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('errors.UNKNOWN_ERROR')
      );
    } finally {
      setIsSyncingFirestore(false);
    }
  };

  const handleCycleNoteStatus = async (
    note: AdminDevNoteDoc
  ): Promise<void> => {
    const nextStatus: DevNoteStatus =
      note.status === 'open'
        ? 'in_progress'
        : note.status === 'in_progress'
          ? 'done'
          : 'open';

    setUpdatingNoteId(note.id);
    try {
      const updated = await blueprintOpsService.updateDevNoteStatus(
        note.id,
        nextStatus
      );
      setDevNotes((prev) =>
        prev.map((item) =>
          item.id === note.id
            ? (updated ?? { ...item, status: nextStatus })
            : item
        )
      );
      toast.success(t('devNotes.noteUpdatedToast'));
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('errors.UNKNOWN_ERROR')
      );
    } finally {
      setUpdatingNoteId(null);
    }
  };

  const handleCreateDevNote = async (): Promise<void> => {
    if (!newNoteTitle.trim() || !newNoteBody.trim()) {
      toast.warning(t('devNotes.validationErrorToast'));
      return;
    }

    setIsCreatingNote(true);
    try {
      const created = await blueprintOpsService.createDevNote({
        authorId: firebaseUser?.uid ?? 'super_admin',
        routePath: newNoteRoute,
        title: newNoteTitle,
        noteBody: newNoteBody,
        priority: newNotePriority,
        status: 'open',
      });

      setDevNotes((prev) => [created, ...prev]);
      toast.success(t('devNotes.noteCreatedToast'));
      setIsNewNoteModalOpen(false);
      setNewNoteTitle('');
      setNewNoteBody('');
      setNewNotePriority('normal');
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t('errors.UNKNOWN_ERROR')
      );
    } finally {
      setIsCreatingNote(false);
    }
  };

  const panelFilterOptions: ReadonlyArray<SelectOption> = useMemo(
    () => [
      { value: 'all', label: t('adminBlueprint.filterAllPanels') },
      ...PANEL_DEFINITIONS.map((p) => ({
        value: p.key,
        label: t(p.titleKey),
      })),
    ],
    [t]
  );

  const blueprintRouteSelectOptions: ReadonlyArray<SelectOption> = useMemo(
    () =>
      BLUEPRINT_PAGES.map((bp) => ({
        value: bp.routePath,
        label: `[${t(`panels.${bp.panelKey}`)}] ${bp.title} (${bp.routePath})`,
      })),
    [t]
  );

  const noteStatusFilterOptions: ReadonlyArray<SelectOption> = useMemo(
    () => [
      { value: 'all', label: t('adminBlueprint.notesFilterAllStatuses') },
      { value: 'open', label: t('devNotes.statusOpen') },
      { value: 'in_progress', label: t('devNotes.statusInProgress') },
      { value: 'done', label: t('devNotes.statusDone') },
    ],
    [t]
  );

  const notePriorityFilterOptions: ReadonlyArray<SelectOption> = useMemo(
    () => [
      { value: 'all', label: t('adminBlueprint.notesFilterAllPriorities') },
      { value: 'low', label: t('devNotes.priorityLow') },
      { value: 'normal', label: t('devNotes.priorityNormal') },
      { value: 'high', label: t('devNotes.priorityHigh') },
    ],
    [t]
  );

  const notePriorityModalOptions: ReadonlyArray<SelectOption> = useMemo(
    () => [
      { value: 'low', label: t('devNotes.priorityLow') },
      { value: 'normal', label: t('devNotes.priorityNormal') },
      { value: 'high', label: t('devNotes.priorityHigh') },
    ],
    [t]
  );

  const ragStatusFilterOptions: ReadonlyArray<SelectOption> = useMemo(
    () => [
      { value: 'all', label: t('adminBlueprint.ragFilterAllStatuses') },
      { value: 'pending', label: t('adminBlueprint.ragStatusPending') },
      { value: 'processing', label: t('adminBlueprint.ragStatusProcessing') },
      { value: 'completed', label: t('adminBlueprint.ragStatusCompleted') },
      { value: 'failed', label: t('adminBlueprint.ragStatusFailed') },
    ],
    [t]
  );

  const tabItems: ReadonlyArray<TabItem<BlueprintTabId>> = useMemo(
    () => [
      {
        key: 'blueprint',
        label: t('adminBlueprint.tabBlueprint'),
        icon: <MapIcon className="h-4 w-4" />,
        badgeCount: BLUEPRINT_PAGES.length,
      },
      {
        key: 'dev_notes',
        label: t('adminBlueprint.tabDevNotes'),
        icon: <MessageSquareCode className="h-4 w-4" />,
        badgeCount: openDevNotesCount,
      },
      {
        key: 'rag_queue',
        label: t('adminBlueprint.tabRagQueue'),
        icon: <Cpu className="h-4 w-4" />,
        badgeCount: pendingRagCount,
      },
    ],
    [openDevNotesCount, pendingRagCount, t]
  );

  const blueprintColumns: ReadonlyArray<ColumnDef<BlueprintPageEntry>> =
    useMemo(
      () => [
        {
          key: 'panelKey',
          label: t('adminBlueprint.colPanel'),
          sortable: true,
          sortValue: (row: BlueprintPageEntry) => row.panelKey,
          render: (row: BlueprintPageEntry) => (
            <Badge tone="accent" size="sm">
              {t(`panels.${row.panelKey}`)}
            </Badge>
          ),
        },
        {
          key: 'title',
          label: t('adminBlueprint.colPageTitle'),
          sortable: true,
          sortValue: (row: BlueprintPageEntry) => row.title,
          render: (row: BlueprintPageEntry) => (
            <div className="space-y-0.5 max-w-xs">
              <p className="font-semibold text-[var(--text-primary)]">
                {row.title}
              </p>
              <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {row.section}
              </span>
            </div>
          ),
        },
        {
          key: 'routePath',
          label: t('adminBlueprint.colRoutePath'),
          sortable: true,
          sortValue: (row: BlueprintPageEntry) => row.routePath,
          render: (row: BlueprintPageEntry) => (
            <code className="text-[length:var(--text-xs)] font-mono text-[var(--text-primary)] bg-[var(--bg-surface-elevated)] px-2 py-0.5 rounded-[var(--radius-xs)] border border-[var(--border-subtle)]">
              {row.routePath}
            </code>
          ),
        },
        {
          key: 'implementationStatus',
          label: t('adminBlueprint.colImplementationStatus'),
          sortable: true,
          sortValue: (row: BlueprintPageEntry) =>
            hasImplementedPage(row.routePath) ? 1 : 0,
          render: (row: BlueprintPageEntry) => {
            const isLive = hasImplementedPage(row.routePath);
            return (
              <Badge tone={isLive ? 'success' : 'warning'} dot>
                {isLive
                  ? t('adminBlueprint.statusLiveBadge')
                  : t('adminBlueprint.statusSkeletonBadge')}
              </Badge>
            );
          },
        },
        {
          key: 'connectedCollections',
          label: t('adminBlueprint.colCollections'),
          render: (row: BlueprintPageEntry) => (
            <div className="flex flex-wrap gap-1 max-w-xs">
              {row.connectedCollections.slice(0, 3).map((col) => (
                <Badge key={col} tone="neutral" size="sm">
                  {col}
                </Badge>
              ))}
              {row.connectedCollections.length > 3 && (
                <Badge tone="neutral" size="sm">
                  +{row.connectedCollections.length - 3}
                </Badge>
              )}
            </div>
          ),
        },
        {
          key: 'actions',
          label: t('adminBlueprint.colActions'),
          align: 'right',
          render: (row: BlueprintPageEntry) => (
            <div className="inline-flex items-center justify-end gap-1.5">
              <Button
                size="sm"
                variant="outline"
                leftIcon={<Eye className="h-3.5 w-3.5" />}
                onClick={() => setInspectedPage(row)}
              >
                {t('adminBlueprint.inspectDrawerCta')}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                rightIcon={<ArrowUpRight className="h-3.5 w-3.5" />}
                onClick={() =>
                  onNavigate(resolveNavigableRoute(row.routePath))
                }
              >
                {t('adminBlueprint.navigatePageCta')}
              </Button>
            </div>
          ),
        },
      ],
      [onNavigate, t]
    );

  const devNoteColumns: ReadonlyArray<ColumnDef<AdminDevNoteDoc>> = useMemo(
    () => [
      {
        key: 'routePath',
        label: t('adminBlueprint.colNoteRoute'),
        sortable: true,
        sortValue: (row: AdminDevNoteDoc) => row.routePath ?? '',
        render: (row: AdminDevNoteDoc) => (
          <code className="text-[length:var(--text-xs)] font-mono text-[var(--text-primary)]">
            {row.routePath ?? '—'}
          </code>
        ),
      },
      {
        key: 'title',
        label: t('adminBlueprint.colNoteTitle'),
        sortable: true,
        sortValue: (row: AdminDevNoteDoc) => row.title,
        render: (row: AdminDevNoteDoc) => (
          <div className="space-y-1 max-w-md">
            <p className="font-semibold text-[var(--text-primary)]">
              {row.title}
            </p>
            <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] line-clamp-2">
              {row.noteBody}
            </p>
          </div>
        ),
      },
      {
        key: 'priority',
        label: t('adminBlueprint.colNotePriority'),
        render: (row: AdminDevNoteDoc) => (
          <Badge tone={getNotePriorityTone(row.priority)}>
            {row.priority === 'high'
              ? t('devNotes.priorityHigh')
              : row.priority === 'low'
                ? t('devNotes.priorityLow')
                : t('devNotes.priorityNormal')}
          </Badge>
        ),
      },
      {
        key: 'status',
        label: t('adminBlueprint.colNoteStatus'),
        render: (row: AdminDevNoteDoc) => (
          <Badge tone={getNoteStatusTone(row.status)} dot>
            {row.status === 'done'
              ? t('devNotes.statusDone')
              : row.status === 'in_progress'
                ? t('devNotes.statusInProgress')
                : t('devNotes.statusOpen')}
          </Badge>
        ),
      },
      {
        key: 'updatedAt',
        label: t('adminBlueprint.colNoteUpdated'),
        render: (row: AdminDevNoteDoc) => (
          <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
            {formatDateTime(row.updatedAt)}
          </span>
        ),
      },
      {
        key: 'actions',
        label: t('adminBlueprint.colActions'),
        align: 'right',
        render: (row: AdminDevNoteDoc) => (
          <div className="inline-flex items-center justify-end gap-1.5">
            <Button
              size="sm"
              variant="secondary"
              isSubmitting={updatingNoteId === row.id}
              onClick={() => void handleCycleNoteStatus(row)}
            >
              {row.status === 'open'
                ? t('devNotes.markInProgress')
                : row.status === 'in_progress'
                  ? t('devNotes.markDone')
                  : t('devNotes.reopen')}
            </Button>
            {row.routePath && (
              <Button
                size="sm"
                variant="ghost"
                rightIcon={<ArrowUpRight className="h-3.5 w-3.5" />}
                onClick={() =>
                  onNavigate(resolveNavigableRoute(row.routePath ?? '/'))
                }
              >
                {t('adminBlueprint.navigatePageCta')}
              </Button>
            )}
          </div>
        ),
      },
    ],
    [formatDateTime, onNavigate, t, updatingNoteId]
  );

  const ragQueueColumns: ReadonlyArray<ColumnDef<AiSyncQueueDoc>> = useMemo(
    () => [
      {
        key: 'eventType',
        label: t('adminBlueprint.colEventType'),
        render: (row: AiSyncQueueDoc) => (
          <Badge tone="accent" size="sm">
            {row.eventType}
          </Badge>
        ),
      },
      {
        key: 'sourceCollection',
        label: t('adminBlueprint.colSourceCollection'),
        render: (row: AiSyncQueueDoc) => (
          <code className="text-[length:var(--text-xs)] font-mono text-[var(--text-primary)]">
            {row.sourceCollection}
          </code>
        ),
      },
      {
        key: 'sourceDocId',
        label: t('adminBlueprint.colSourceDocId'),
        render: (row: AiSyncQueueDoc) => (
          <code className="text-[length:var(--text-xs)] font-mono text-[var(--text-secondary)]">
            {row.sourceDocId}
          </code>
        ),
      },
      {
        key: 'retryCount',
        label: t('adminBlueprint.colRetryCount'),
        align: 'right',
        render: (row: AiSyncQueueDoc) => (
          <span className="font-mono text-[length:var(--text-xs)] text-[var(--text-secondary)]">
            {formatNumber(row.retryCount)}
          </span>
        ),
      },
      {
        key: 'status',
        label: t('adminBlueprint.colQueueStatus'),
        render: (row: AiSyncQueueDoc) => (
          <Badge tone={getQueueStatusTone(row.status)} dot>
            {row.status}
          </Badge>
        ),
      },
      {
        key: 'createdAt',
        label: t('adminBlueprint.colCreatedAt'),
        render: (row: AiSyncQueueDoc) => (
          <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
            {formatDateTime(row.createdAt)}
          </span>
        ),
      },
      {
        key: 'processedAt',
        label: t('adminBlueprint.colProcessedAt'),
        render: (row: AiSyncQueueDoc) => (
          <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
            {formatDateTime(row.processedAt)}
          </span>
        ),
      },
    ],
    [formatDateTime, formatNumber, t]
  );

  return (
    <DataStateBoundary
      loading={loading}
      error={error}
      accessDecision={accessDecision}
      isEmpty={false}
      skeletonVariant="table"
      onRetry={() =>
        void loadOperationalData(
          noteStatusFilter,
          notePriorityFilter,
          ragStatusFilter
        )
      }
    >
      <div className="space-y-[var(--space-6)]">
        {/* Başlık ve Üst Eylemler */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)] tracking-tight">
              {t('adminBlueprint.pageTitle')}
            </h1>
            <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
              {t('adminBlueprint.pageSubtitle')}
            </p>
          </div>
          <div className="flex items-center flex-wrap gap-2.5">
            <Button
              variant="outline"
              size="sm"
              leftIcon={<RefreshCw className="h-4 w-4" />}
              onClick={() =>
                void loadOperationalData(
                  noteStatusFilter,
                  notePriorityFilter,
                  ragStatusFilter
                )
              }
            >
              {t('common.refresh')}
            </Button>
            {canSyncBlueprint && (
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Database className="h-4 w-4" />}
                onClick={() => setIsSyncConfirmOpen(true)}
              >
                {t('adminBlueprint.syncFirestoreCta')}
              </Button>
            )}
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={() => setIsNewNoteModalOpen(true)}
            >
              {t('adminBlueprint.newDevNoteCta')}
            </Button>
          </div>
        </div>

        {/* Üst 3 KPI Kartı */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-[var(--space-4)]">
          <Card variant="glass" padding="md">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1.5">
                <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-secondary)]">
                  {t('adminBlueprint.kpiMappedRoutesLabel')}
                </span>
                <p className="text-[length:var(--text-xl)] font-bold text-[var(--text-primary)]">
                  {t('adminBlueprint.kpiImplementedCount', {
                    implemented: implementedRoutesCount,
                    total: BLUEPRINT_PAGES.length,
                  })}
                </p>
              </div>
              <div className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] flex items-center justify-center shrink-0">
                <FileCode2 className="h-5 w-5" aria-hidden="true" />
              </div>
            </div>
          </Card>

          <Card variant="glass" padding="md">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1.5">
                <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-secondary)]">
                  {t('adminBlueprint.kpiOpenDevNotesLabel')}
                </span>
                <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
                  {formatNumber(openDevNotesCount)}
                </p>
              </div>
              <div className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--status-warning-soft)] text-[var(--status-warning)] flex items-center justify-center shrink-0">
                <MessageSquareCode className="h-5 w-5" aria-hidden="true" />
              </div>
            </div>
          </Card>

          <Card variant="glass" padding="md">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1.5">
                <span className="text-[length:var(--text-xs)] font-medium text-[var(--text-secondary)]">
                  {t('adminBlueprint.kpiPendingRagSyncLabel')}
                </span>
                <p className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
                  {formatNumber(pendingRagCount)}
                </p>
              </div>
              <div className="h-10 w-10 rounded-[var(--radius-md)] bg-[var(--status-info-soft)] text-[var(--status-info)] flex items-center justify-center shrink-0">
                <Cpu className="h-5 w-5" aria-hidden="true" />
              </div>
            </div>
          </Card>
        </div>

        {/* 3 Sekmeli Çalışma Alanı */}
        <Tabs
          items={tabItems}
          activeKey={activeTab}
          onChange={setActiveTab}
        />

        {activeTab === 'blueprint' && (
          <DataTable
            columns={blueprintColumns}
            data={filteredBlueprintPages}
            getRowKey={(row) => row.id}
            toolbar={
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="w-full sm:max-w-sm">
                  <Input
                    value={blueprintSearchQuery}
                    onChange={(e) => setBlueprintSearchQuery(e.target.value)}
                    placeholder={t(
                      'adminBlueprint.searchBlueprintPlaceholder'
                    )}
                    leftAddon={<Search className="h-4 w-4" />}
                  />
                </div>
                <div className="w-full sm:w-64">
                  <Select
                    options={panelFilterOptions}
                    value={selectedPanelFilter}
                    onChange={(e) =>
                      setSelectedPanelFilter(
                        e.target.value as PanelKey | 'all'
                      )
                    }
                    aria-label={t('adminBlueprint.colPanel')}
                  />
                </div>
              </div>
            }
          />
        )}

        {activeTab === 'dev_notes' && (
          <DataTable
            columns={devNoteColumns}
            data={filteredDevNotes}
            getRowKey={(row) => row.id}
            toolbar={
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                <div className="w-full lg:max-w-xs">
                  <Input
                    value={devNotesSearchQuery}
                    onChange={(e) => setDevNotesSearchQuery(e.target.value)}
                    placeholder={t('ui.tableSearchPlaceholder')}
                    leftAddon={<Search className="h-4 w-4" />}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="w-44">
                    <Select
                      options={noteStatusFilterOptions}
                      value={noteStatusFilter}
                      onChange={(e) =>
                        setNoteStatusFilter(
                          e.target.value as DevNoteStatus | 'all'
                        )
                      }
                      aria-label={t('adminBlueprint.colNoteStatus')}
                    />
                  </div>
                  <div className="w-44">
                    <Select
                      options={notePriorityFilterOptions}
                      value={notePriorityFilter}
                      onChange={(e) =>
                        setNotePriorityFilter(
                          e.target.value as DevNotePriority | 'all'
                        )
                      }
                      aria-label={t('adminBlueprint.colNotePriority')}
                    />
                  </div>
                  <Button
                    size="sm"
                    variant="primary"
                    leftIcon={<Plus className="h-4 w-4" />}
                    onClick={() => setIsNewNoteModalOpen(true)}
                  >
                    {t('adminBlueprint.newDevNoteCta')}
                  </Button>
                </div>
              </div>
            }
            emptyTitle={t('devNotes.emptyTitle')}
            emptyDescription={t('devNotes.emptyDescription')}
            emptyActionLabel={t('adminBlueprint.newDevNoteCta')}
            onEmptyAction={() => setIsNewNoteModalOpen(true)}
          />
        )}

        {activeTab === 'rag_queue' && (
          <DataTable
            columns={ragQueueColumns}
            data={filteredRagQueueItems}
            getRowKey={(row) => row.id}
            toolbar={
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="w-full sm:max-w-xs">
                  <Input
                    value={ragSearchQuery}
                    onChange={(e) => setRagSearchQuery(e.target.value)}
                    placeholder={t('ui.tableSearchPlaceholder')}
                    leftAddon={<Search className="h-4 w-4" />}
                  />
                </div>
                <div className="w-full sm:w-56">
                  <Select
                    options={ragStatusFilterOptions}
                    value={ragStatusFilter}
                    onChange={(e) =>
                      setRagStatusFilter(
                        e.target.value as AiSyncQueueStatus | 'all'
                      )
                    }
                    aria-label={t('adminBlueprint.colQueueStatus')}
                  />
                </div>
              </div>
            }
            emptyTitle={t('adminBlueprint.ragQueueEmptyTitle')}
            emptyDescription={t('adminBlueprint.ragQueueEmptyDescription')}
          />
        )}

        {/* Mimari Sözleşme İnceleme Çekmecesi (Drawer) */}
        <Drawer
          open={Boolean(inspectedPage)}
          onClose={() => setInspectedPage(null)}
          title={inspectedPage?.title ?? t('adminBlueprint.drawerTitle')}
          description={inspectedPage?.routePath}
          widthClassName="max-w-lg"
          footer={
            inspectedPage ? (
              <div className="flex items-center justify-between w-full">
                <Button
                  variant="outline"
                  onClick={() => setInspectedPage(null)}
                >
                  {t('common.close')}
                </Button>
                <Button
                  variant="primary"
                  rightIcon={<ArrowUpRight className="h-4 w-4" />}
                  onClick={() => {
                    const targetRoute = resolveNavigableRoute(
                      inspectedPage.routePath
                    );
                    setInspectedPage(null);
                    onNavigate(targetRoute);
                  }}
                >
                  {t('adminBlueprint.navigatePageCta')}
                </Button>
              </div>
            ) : undefined
          }
        >
          {inspectedPage && (
            <div className="space-y-5">
              <div className="flex items-center gap-2 flex-wrap">
                <Badge tone="accent">
                  {t(`panels.${inspectedPage.panelKey}`)}
                </Badge>
                <Badge
                  tone={
                    hasImplementedPage(inspectedPage.routePath)
                      ? 'success'
                      : 'warning'
                  }
                  dot
                >
                  {hasImplementedPage(inspectedPage.routePath)
                    ? t('adminBlueprint.statusLiveBadge')
                    : t('adminBlueprint.statusSkeletonBadge')}
                </Badge>
              </div>

              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3.5 space-y-1.5">
                <h4 className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  {t('adminBlueprint.drawerRagSummaryLabel')}
                </h4>
                <p className="text-[length:var(--text-sm)] text-[var(--text-primary)] leading-relaxed">
                  {inspectedPage.ragSummary}
                </p>
              </div>

              <div className="space-y-2">
                <h4 className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  {t('adminBlueprint.drawerCollectionsLabel')}
                </h4>
                <div className="flex flex-wrap gap-1.5">
                  {inspectedPage.connectedCollections.map((col) => (
                    <Badge key={col} tone="info">
                      {col}
                    </Badge>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  {t('adminBlueprint.drawerPermissionsLabel')}
                </h4>
                <div className="flex flex-wrap gap-1.5">
                  {inspectedPage.requiredPermissions.length > 0 ? (
                    inspectedPage.requiredPermissions.map((perm) => (
                      <Badge key={perm} tone="warning">
                        {perm}
                      </Badge>
                    ))
                  ) : (
                    <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                      {t('placeholder.noPermissionRequired')}
                    </span>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  {t('adminBlueprint.drawerDirectFieldsLabel')}
                </h4>
                <div className="flex flex-wrap gap-1.5">
                  {inspectedPage.directFields.map((field) => (
                    <code
                      key={field}
                      className="text-[length:var(--text-xs)] font-mono px-2 py-0.5 rounded-[var(--radius-xs)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] text-[var(--text-primary)]"
                    >
                      {field}
                    </code>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <h4 className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  {t('adminBlueprint.drawerComputedValuesLabel')}
                </h4>
                <ul className="space-y-1 text-[length:var(--text-xs)] text-[var(--text-secondary)] list-disc pl-4">
                  {inspectedPage.computedValues.map((val) => (
                    <li key={val}>{val}</li>
                  ))}
                </ul>
              </div>

              <div className="space-y-2">
                <h4 className="text-[length:var(--text-xs)] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  {t('adminBlueprint.drawerConditionalRulesLabel')}
                </h4>
                <ul className="space-y-1 text-[length:var(--text-xs)] text-[var(--text-secondary)] list-disc pl-4">
                  {inspectedPage.conditionalRules.map((rule) => (
                    <li key={rule}>{rule}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </Drawer>

        {/* Yeni Geliştirici Notu Ekle Modal */}
        <Modal
          open={isNewNoteModalOpen}
          onClose={() => {
            if (!isCreatingNote) {
              setIsNewNoteModalOpen(false);
            }
          }}
          title={t('adminBlueprint.modalNewNoteTitle')}
          description={t('adminBlueprint.modalNewNoteDescription')}
          size="md"
          footer={
            <>
              <Button
                variant="outline"
                disabled={isCreatingNote}
                onClick={() => setIsNewNoteModalOpen(false)}
              >
                {t('common.cancel')}
              </Button>
              <Button
                variant="primary"
                isSubmitting={isCreatingNote}
                onClick={() => void handleCreateDevNote()}
              >
                {t('devNotes.saveCta')}
              </Button>
            </>
          }
        >
          <div className="space-y-4">
            <Select
              label={t('adminBlueprint.fieldRouteSelectLabel')}
              options={blueprintRouteSelectOptions}
              value={newNoteRoute}
              onChange={(e) => setNewNoteRoute(e.target.value)}
            />

            <Input
              label={t('devNotes.noteTitleLabel')}
              required
              value={newNoteTitle}
              onChange={(e) => setNewNoteTitle(e.target.value)}
              placeholder={t('devNotes.noteTitlePlaceholder')}
            />

            <Textarea
              label={t('devNotes.noteBodyLabel')}
              required
              rows={4}
              maxLength={1500}
              value={newNoteBody}
              onChange={(e) => setNewNoteBody(e.target.value)}
              placeholder={t('devNotes.noteBodyPlaceholder')}
            />

            <Select
              label={t('devNotes.priorityLabel')}
              options={notePriorityModalOptions}
              value={newNotePriority}
              onChange={(e) =>
                setNewNotePriority(e.target.value as DevNotePriority)
              }
            />
          </div>
        </Modal>

        {/* Kod ↔ Firestore Eşitleme Onay Modalı */}
        <ConfirmModal
          open={isSyncConfirmOpen}
          onClose={() => setIsSyncConfirmOpen(false)}
          onConfirm={handleSyncBlueprintToFirestore}
          title={t('adminBlueprint.syncConfirmTitle')}
          description={t('adminBlueprint.syncConfirmDescription')}
          confirmLabel={t('adminBlueprint.syncFirestoreCta')}
          tone="primary"
          isSubmitting={isSyncingFirestore}
        />
      </div>
    </DataStateBoundary>
  );
}
