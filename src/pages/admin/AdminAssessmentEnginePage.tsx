// FILE: src/pages/admin/AdminAssessmentEnginePage.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { Plus, RefreshCw, Search } from 'lucide-react';
import { DynamicAssessmentRunner } from '@/components/assessments';
import {
  Button,
  Card,
  ConfirmModal,
  DataStateBoundary,
  DataTable,
  Input,
  Modal,
  Select,
  Switch,
  toast,
} from '@/components/ui';
import type { PageComponentProps } from '@/lib/config/page-registry';
import { AppError, assessmentAdminService } from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { useRbacStore } from '@/lib/stores/rbac.store';
import type { AssessmentTemplateDoc } from '@/lib/types/domains/academic';
import type {
  AssessmentCategory,
  AssessmentScoringMode,
} from '@/lib/utils/assessment-scoring';
import { AssessmentKpiStrip } from './assessments/AssessmentKpiStrip';
import { AssessmentTemplateModal } from './assessments/AssessmentTemplateModal';
import { DuplicateTemplateModal } from './assessments/DuplicateTemplateModal';
import { TemplateResponsesDrawer } from './assessments/TemplateResponsesDrawer';
import { buildAssessmentColumns } from './assessments/assessment-columns';
import {
  getAssessmentCategoryOptions,
  getScoringModeOptions,
} from './assessments/assessment-ui-helpers';

export default function AdminAssessmentEnginePage({
  page,
}: PageComponentProps) {
  const { t, formatNumber } = useI18nStore();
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

  const canManage = can('admin.assessments.manage') || can('*');

  const [templates, setTemplates] = useState<AssessmentTemplateDoc[]>([]);
  const [responseCounts, setResponseCounts] = useState<Record<string, number>>(
    {}
  );
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [cursor, setCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [error, setError] = useState<AppError | unknown | null>(null);

  const [searchText, setSearchText] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<
    AssessmentCategory | 'all'
  >('all');
  const [modeFilter, setModeFilter] = useState<AssessmentScoringMode | 'all'>(
    'all'
  );
  const [activeOnly, setActiveOnly] = useState(false);

  const [editorOpen, setEditorOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] =
    useState<AssessmentTemplateDoc | null>(null);
  const [previewTemplate, setPreviewTemplate] =
    useState<AssessmentTemplateDoc | null>(null);
  const [duplicateTarget, setDuplicateTarget] =
    useState<AssessmentTemplateDoc | null>(null);
  const [responsesTemplate, setResponsesTemplate] =
    useState<AssessmentTemplateDoc | null>(null);
  const [deleteTarget, setDeleteTarget] =
    useState<AssessmentTemplateDoc | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);

  const fetchTemplates = useCallback(
    async (
      nextCursor: QueryDocumentSnapshot<DocumentData> | null,
      append: boolean
    ) => {
      if (append) {
        setIsLoadingMore(true);
      } else {
        setLoading(true);
        setError(null);
      }

      try {
        const res = await assessmentAdminService.listTemplatesPaginated({
          category: categoryFilter,
          scoringMode: modeFilter,
          activeOnly,
          search: searchText,
          cursor: nextCursor,
          limit: 25,
        });

        setTemplates((prev) => (append ? [...prev, ...res.items] : res.items));
        setCursor(res.lastCursor);
        setHasMore(res.hasMore);

        const counts =
          await assessmentAdminService.getResponseCountsByTemplates(
            res.items.map((item) => item.id)
          );
        setResponseCounts((prev) =>
          append ? { ...prev, ...counts } : counts
        );
      } catch (err) {
        if (append) {
          toast.error(
            err instanceof AppError ? err.message : t('errors.unknown_error')
          );
        } else {
          setError(err);
        }
      } finally {
        setLoading(false);
        setIsLoadingMore(false);
      }
    },
    [categoryFilter, modeFilter, activeOnly, searchText, t]
  );

  useEffect(() => {
    if (accessDecision.allowed) {
      void fetchTemplates(null, false);
    } else {
      setLoading(false);
    }
  }, [accessDecision.allowed, fetchTemplates]);

  const handleSyncFocuson = async () => {
    if (isSyncing) {
      return;
    }
    setIsSyncing(true);
    try {
      const summary = await assessmentAdminService.syncFocusonMasterTemplates();
      toast.success(
        t('adminAssessments.syncFocusonDone', {
          created: summary.created,
          skipped: summary.skipped,
        })
      );
      await handleRefresh();
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setIsSyncing(false);
    }
  };

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await fetchTemplates(null, false);
    } finally {
      setRefreshing(false);
    }
  };

  const handleToggleActive = useCallback(
    async (row: AssessmentTemplateDoc, nextActive: boolean) => {
      try {
        await assessmentAdminService.toggleTemplateActive(row.id, nextActive);
        setTemplates((prev) =>
          prev.map((item) =>
            item.id === row.id ? { ...item, isActive: nextActive } : item
          )
        );
        toast.success(t('adminAssessments.statusToggledToast'));
      } catch (err) {
        toast.error(
          err instanceof AppError ? err.message : t('errors.unknown_error')
        );
      }
    },
    [t]
  );

  const handleSoftDelete = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    try {
      await assessmentAdminService.softDeleteTemplate(deleteTarget.id);
      toast.success(t('adminAssessments.deletedToast'));
      setDeleteTarget(null);
      await fetchTemplates(null, false);
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const kpis = useMemo(() => {
    const totalCount = templates.length;
    const activeCount = templates.filter((item) => item.isActive).length;
    const totalResponses = templates.reduce(
      (acc, item) => acc + (responseCounts[item.id] ?? 0),
      0
    );
    let topTemplateTitle = '—';
    let topCount = -1;
    for (const item of templates) {
      const cnt = responseCounts[item.id] ?? 0;
      if (cnt > topCount && cnt > 0) {
        topCount = cnt;
        topTemplateTitle = item.title;
      }
    }
    return { totalCount, activeCount, totalResponses, topTemplateTitle, topCount };
  }, [templates, responseCounts]);

  const categoryOptions = useMemo(
    () => getAssessmentCategoryOptions(t, true),
    [t]
  );
  const scoringModeOptions = useMemo(
    () => getScoringModeOptions(t, true),
    [t]
  );

  const columns = useMemo(
    () =>
      buildAssessmentColumns({
        t,
        formatNumber,
        responseCounts,
        canManage,
        onToggleActive: (row, next) => void handleToggleActive(row, next),
        onPreview: setPreviewTemplate,
        onViewResponses: setResponsesTemplate,
        onEdit: (row) => {
          setEditingTemplate(row);
          setEditorOpen(true);
        },
        onDuplicate: setDuplicateTarget,
        onDelete: setDeleteTarget,
      }),
    [t, formatNumber, responseCounts, canManage, handleToggleActive]
  );

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-[length:var(--text-2xl)] font-bold text-[var(--text-primary)]">
            {page.title}
          </h1>
          <p className="text-[length:var(--text-sm)] text-[var(--text-secondary)]">
            {t('adminAssessments.pageSubtitle')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            isSubmitting={refreshing}
            leftIcon={<RefreshCw className="h-4 w-4" aria-hidden="true" />}
            onClick={() => void handleRefresh()}
          >
            {t('common.refresh')}
          </Button>
          {canManage && (
            <Button
              variant="outline"
              size="sm"
              isSubmitting={isSyncing}
              onClick={() => void handleSyncFocuson()}
            >
              {t('adminAssessments.syncFocusonCta')}
            </Button>
          )}
          {canManage && (
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
              onClick={() => {
                setEditingTemplate(null);
                setEditorOpen(true);
              }}
            >
              {t('adminAssessments.newTemplateCta')}
            </Button>
          )}
        </div>
      </header>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={false}
        accessDecision={accessDecision}
        onRetry={() => void fetchTemplates(null, false)}
      >
        <AssessmentKpiStrip {...kpis} />

        <Card padding="md">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-center">
            <Input
              placeholder={t('adminAssessments.searchPlaceholder')}
              leftAddon={<Search className="h-4 w-4" aria-hidden="true" />}
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              containerClassName="lg:col-span-2"
            />
            <Select
              options={categoryOptions}
              value={categoryFilter}
              onChange={(e) =>
                setCategoryFilter(e.target.value as AssessmentCategory | 'all')
              }
            />
            <Select
              options={scoringModeOptions}
              value={modeFilter}
              onChange={(e) =>
                setModeFilter(e.target.value as AssessmentScoringMode | 'all')
              }
            />
            <Switch
              label={t('adminAssessments.filterActiveOnly')}
              checked={activeOnly}
              onChange={setActiveOnly}
            />
          </div>
        </Card>

        <DataTable
          columns={columns}
          data={templates}
          getRowKey={(row) => row.id}
          hasMore={hasMore}
          isLoadingMore={isLoadingMore}
          onLoadMore={() => void fetchTemplates(cursor, true)}
          emptyTitle={t('adminAssessments.emptyTitle')}
          emptyDescription={t('adminAssessments.emptyDesc')}
          emptyActionLabel={
            canManage ? t('adminAssessments.newTemplateCta') : undefined
          }
          onEmptyAction={
            canManage
              ? () => {
                  setEditingTemplate(null);
                  setEditorOpen(true);
                }
              : undefined
          }
        />
      </DataStateBoundary>

      <AssessmentTemplateModal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        template={editingTemplate}
        onSaved={() => fetchTemplates(null, false)}
      />

      <Modal
        open={Boolean(previewTemplate)}
        onClose={() => setPreviewTemplate(null)}
        title={
          previewTemplate
            ? t('adminAssessments.previewModalTitle', {
                title: previewTemplate.title,
              })
            : ''
        }
        description={t('adminAssessments.previewModalDesc')}
        size="lg"
        footer={
          <Button variant="outline" onClick={() => setPreviewTemplate(null)}>
            {t('common.close')}
          </Button>
        }
      >
        {previewTemplate && (
          <DynamicAssessmentRunner mode="preview" template={previewTemplate} />
        )}
      </Modal>

      <DuplicateTemplateModal
        source={duplicateTarget}
        onClose={() => setDuplicateTarget(null)}
        onDuplicated={() => fetchTemplates(null, false)}
      />

      <TemplateResponsesDrawer
        template={responsesTemplate}
        onClose={() => setResponsesTemplate(null)}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!isDeleting) setDeleteTarget(null);
        }}
        onConfirm={handleSoftDelete}
        tone="danger"
        isSubmitting={isDeleting}
        title={t('adminAssessments.confirmDeleteTitle')}
        description={t('adminAssessments.confirmDeleteDesc', {
          title: deleteTarget?.title ?? '',
        })}
      />
    </div>
  );
}
