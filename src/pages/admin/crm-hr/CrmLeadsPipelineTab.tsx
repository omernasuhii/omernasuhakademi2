// FILE: src/pages/admin/crm-hr/CrmLeadsPipelineTab.tsx
import { useCallback, useEffect, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  Building2,
  Download,
  Kanban,
  RefreshCw,
  Table2,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataStateBoundary,
  DataTable,
  Input,
  Select,
  toast,
  type BadgeTone,
  type ColumnDef,
} from '@/components/ui';
import { crmHrService } from '@/lib/services/crm-hr.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { CrmLeadDoc } from '@/lib/types/domains/ai-crm-media';
import {
  CRM_STAGE_ORDER,
  normalizeCrmStage,
  type CrmStageKey,
} from '@/lib/utils/crm-pipeline';
import { ConvertLeadOrgModal } from './ConvertLeadOrgModal';
import { CrmLeadDetailDrawer } from './CrmLeadDetailDrawer';

export interface CrmLeadsPipelineTabProps {
  onLeadsLoaded?: (leads: CrmLeadDoc[]) => void;
  onNavigate?: (path: string) => void;
}

function stageTone(stage: CrmStageKey): BadgeTone {
  switch (stage) {
    case 'won':
      return 'success';
    case 'lost':
      return 'danger';
    case 'proposal_sent':
      return 'warning';
    case 'demo_scheduled':
    case 'contacted':
      return 'info';
    case 'new':
    default:
      return 'neutral';
  }
}

export function CrmLeadsPipelineTab({
  onLeadsLoaded,
  onNavigate,
}: CrmLeadsPipelineTabProps) {
  const { t, formatDateTime } = useI18nStore();

  const [viewMode, setViewMode] = useState<'kanban' | 'table'>('kanban');
  const [stageFilter, setStageFilter] = useState<string>('all');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [search, setSearch] = useState('');

  const [leads, setLeads] = useState<CrmLeadDoc[]>([]);
  const [cursor, setCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const [selectedLead, setSelectedLead] = useState<CrmLeadDoc | null>(null);
  const [convertTarget, setConvertTarget] = useState<CrmLeadDoc | null>(null);

  const loadLeads = useCallback(
    async (
      append = false,
      nextCursor: QueryDocumentSnapshot<DocumentData> | null = null
    ) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
        setError(null);
      }
      try {
        const res = await crmHrService.listCrmLeadsPaginated({
          stageId: stageFilter as CrmStageKey | 'all',
          sourceChannel: sourceFilter,
          search,
          limit: 50,
          cursor: nextCursor,
        });
        setLeads((prev) => {
          const nextList = append ? [...prev, ...res.items] : res.items;
          onLeadsLoaded?.(nextList);
          return nextList;
        });
        setCursor(res.lastCursor);
        setHasMore(res.hasMore);
      } catch (err) {
        if (append) {
          toast.error(err instanceof Error ? err.message : t('common.error'));
        } else {
          setError(err);
        }
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [onLeadsLoaded, search, sourceFilter, stageFilter, t]
  );

  useEffect(() => {
    void loadLeads(false, null);
  }, [loadLeads]);

  const stageOptions = [
    { value: 'all', label: t('common.all') },
    ...CRM_STAGE_ORDER.map((s) => ({
      value: s,
      label: t(`adminCrm.stage.${s}`),
    })),
  ];

  const sourceOptions = [
    { value: 'all', label: t('common.all') },
    { value: 'web_form', label: t('adminCrm.sourceWebForm') },
    { value: 'demo_conversion', label: t('adminCrm.sourceDemoConversion') },
  ];

  const columns: ColumnDef<CrmLeadDoc>[] = [
    {
      key: 'org',
      label: t('adminCrm.colOrganization'),
      render: (row) => {
        const custom = row.customFields ?? {};
        const orgName =
          typeof custom.organizationName === 'string'
            ? custom.organizationName
            : row.gradeOrOrgInfo ?? '-';
        return (
          <div className="min-w-0">
            <p className="font-medium text-[var(--text-primary)] truncate">
              {orgName}
            </p>
            <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] truncate">
              {`${row.firstName} ${row.lastName ?? ''}`.trim()}
            </p>
          </div>
        );
      },
    },
    {
      key: 'city',
      label: t('adminCrm.colContactCity'),
      render: (row) => (
        <div className="min-w-0">
          <p className="text-[length:var(--text-sm)] text-[var(--text-primary)]">
            {row.city ?? '-'}
          </p>
          <p className="text-[length:var(--text-xs)] text-[var(--text-muted)] truncate">
            {row.email ?? row.phone ?? '-'}
          </p>
        </div>
      ),
    },
    {
      key: 'stage',
      label: t('adminCrm.colStage'),
      render: (row) => {
        const s = normalizeCrmStage(row.stageId, row.status);
        return <Badge tone={stageTone(s)}>{t(`adminCrm.stage.${s}`)}</Badge>;
      },
    },
    {
      key: 'score',
      label: t('adminCrm.colScore'),
      align: 'right',
      render: (row) => (
        <span className="font-semibold tabular-nums text-[var(--text-primary)]">
          {row.leadScore ?? 0}
        </span>
      ),
    },
    {
      key: 'createdAt',
      label: t('adminCrm.colDate'),
      render: (row) => (
        <span className="text-[length:var(--text-xs)] text-[var(--text-muted)] whitespace-nowrap">
          {formatDateTime(row.createdAt)}
        </span>
      ),
    },
    {
      key: 'actions',
      label: t('common.actions'),
      align: 'right',
      render: (row) => (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={(e) => {
            e.stopPropagation();
            setSelectedLead(row);
          }}
        >
          {t('common.inspect')}
        </Button>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <Card padding="md">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1 min-w-[260px]">
            <Input
              id="crm-search"
              label={t('common.search')}
              placeholder={t('adminCrm.searchPlaceholder')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <Select
              id="crm-stage-filter"
              label={t('adminCrm.stageLabel')}
              options={stageOptions}
              value={stageFilter}
              onChange={(e) => setStageFilter(e.target.value)}
            />
            <Select
              id="crm-source-filter"
              label={t('adminCrm.sourceLabel')}
              options={sourceOptions}
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              type="button"
              size="sm"
              variant={viewMode === 'kanban' ? 'primary' : 'secondary'}
              leftIcon={<Kanban className="h-4 w-4" />}
              onClick={() => setViewMode('kanban')}
            >
              {t('adminCrm.viewKanban')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant={viewMode === 'table' ? 'primary' : 'secondary'}
              leftIcon={<Table2 className="h-4 w-4" />}
              onClick={() => setViewMode('table')}
            >
              {t('adminCrm.viewTable')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              leftIcon={<Download className="h-4 w-4" />}
              disabled={leads.length === 0}
              onClick={() => crmHrService.exportLeadsCsv(leads)}
            >
              {t('adminCrm.exportCsvCta')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              leftIcon={<RefreshCw className="h-4 w-4" />}
              onClick={() => void loadLeads(false, null)}
            >
              {t('common.refresh')}
            </Button>
          </div>
        </div>
      </Card>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={!loading && !error && leads.length === 0}
        onRetry={() => void loadLeads(false, null)}
        emptyTitle={t('adminCrm.emptyLeadsTitle')}
        emptyDescription={t('adminCrm.emptyLeadsDesc')}
      >
        {viewMode === 'table' ? (
          <DataTable
            columns={columns}
            data={leads}
            getRowKey={(row) => row.id}
            onRowClick={(row) => setSelectedLead(row)}
            hasMore={hasMore}
            isLoadingMore={loadingMore}
            onLoadMore={() => void loadLeads(true, cursor)}
            ariaLabel={t('adminCrm.pageTitle')}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6 gap-3">
            {CRM_STAGE_ORDER.map((stage) => {
              const stageLeads = leads.filter(
                (item) => normalizeCrmStage(item.stageId, item.status) === stage
              );
              return (
                <div
                  key={stage}
                  className="rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-3 flex flex-col gap-2.5 min-h-[240px]"
                >
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-subtle)]">
                    <Badge tone={stageTone(stage)}>
                      {t(`adminCrm.stage.${stage}`)}
                    </Badge>
                    <span className="text-[length:var(--text-xs)] font-semibold text-[var(--text-muted)] tabular-nums">
                      {stageLeads.length}
                    </span>
                  </div>

                  <div className="flex flex-col gap-2">
                    {stageLeads.map((item) => {
                      const custom = item.customFields ?? {};
                      const title =
                        typeof custom.organizationName === 'string'
                          ? custom.organizationName
                          : item.gradeOrOrgInfo ??
                            `${item.firstName} ${item.lastName ?? ''}`.trim();
                      const converted = Boolean(
                        item.orgId || custom.convertedOrgId
                      );
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setSelectedLead(item)}
                          className="text-left rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 hover:border-[var(--accent-primary)] transition-colors cursor-pointer flex flex-col gap-1.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)] line-clamp-2">
                              {title}
                            </span>
                            <span className="text-[length:var(--text-xs)] font-semibold text-[var(--accent-primary)] tabular-nums shrink-0">
                              {item.leadScore ?? 0}
                            </span>
                          </div>
                          <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] truncate">
                            {`${item.firstName} ${item.lastName ?? ''}`.trim()} •{' '}
                            {item.city ?? '-'}
                          </p>
                          {converted && (
                            <span className="inline-flex items-center gap-1 text-[length:var(--text-xs)] text-[var(--status-success)] font-medium">
                              <Building2 className="h-3 w-3" />
                              {t('adminCrm.convertedShort')}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </DataStateBoundary>

      <CrmLeadDetailDrawer
        lead={selectedLead}
        open={Boolean(selectedLead)}
        onClose={() => setSelectedLead(null)}
        onUpdated={() => void loadLeads(false, null)}
        onOpenConvertModal={(lead) => setConvertTarget(lead)}
        onNavigate={onNavigate}
      />

      <ConvertLeadOrgModal
        lead={convertTarget}
        open={Boolean(convertTarget)}
        onClose={() => setConvertTarget(null)}
        onConverted={() => {
          setSelectedLead(null);
          void loadLeads(false, null);
        }}
        onNavigate={onNavigate}
      />
    </div>
  );
}
