// FILE: src/pages/admin/resources/YoutubeResourcesTab.tsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  CheckCircle2,
  Edit2,
  ExternalLink,
  ListPlus,
  ListVideo,
  Power,
  Search,
  Trash2,
  Youtube,
} from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  type ColumnDef,
  ConfirmModal,
  DataTable,
  Input,
  Select,
  type SelectOption,
  SkeletonLoader,
  Tabs,
  type TabItem,
  toast,
} from '@/components/ui';
import {
  AppError,
  resourcesCatalogService,
  type YoutubeResourceKind,
} from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { RESOURCE_TYPES } from '@/lib/types/constants';
import type {
  CurriculumLevelDoc,
  CurriculumSubjectDoc,
} from '@/lib/types/domains/academic';
import type { ResourceCatalogDoc } from '@/lib/types/domains/library';
import {
  getResourceTypeLabel,
  getResourceTypeTone,
  getVerificationBadgeProps,
  YOUTUBE_RESOURCE_TYPES,
} from '../curriculum/catalog/catalog-ui-helpers';
import { YoutubeResourceFormModal } from './YoutubeResourceFormModal';

type YoutubeSubtabKey = 'all' | 'channels' | 'playlists' | 'pending';

export interface YoutubeResourcesTabProps {
  levels: readonly CurriculumLevelDoc[];
  subjects: readonly CurriculumSubjectDoc[];
  channelCount: number;
  playlistCount: number;
  pendingCount: number;
  canManage: boolean;
  onCatalogMutated: () => Promise<void>;
}

function formatDurationLabel(minutes: number | null | undefined): string {
  if (!minutes || minutes <= 0) return '';
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hours > 0 && mins > 0) return `${hours} sa ${mins} dk`;
  if (hours > 0) return `${hours} sa`;
  return `${mins} dk`;
}

export function YoutubeResourcesTab({
  levels,
  subjects,
  channelCount,
  playlistCount,
  pendingCount,
  canManage,
  onCatalogMutated,
}: YoutubeResourcesTabProps) {
  const { t, formatNumber } = useI18nStore();

  const [subtab, setSubtab] = useState<YoutubeSubtabKey>('all');
  const [searchText, setSearchText] = useState('');
  const [levelFilter, setLevelFilter] = useState<string>('all');
  const [subjectFilter, setSubjectFilter] = useState<string>('all');
  const [channelFilter, setChannelFilter] = useState<string>('all');
  const [activeFilter, setActiveFilter] = useState<'all' | 'active' | 'inactive'>('all');

  const [items, setItems] = useState<ResourceCatalogDoc[]>([]);
  const [channels, setChannels] = useState<ResourceCatalogDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [cursor, setCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalKind, setModalKind] = useState<YoutubeResourceKind>(
    RESOURCE_TYPES.YOUTUBE_CHANNEL
  );
  const [editingItem, setEditingItem] = useState<ResourceCatalogDoc | null>(
    null
  );
  const [prefilledChannel, setPrefilledChannel] =
    useState<ResourceCatalogDoc | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ResourceCatalogDoc | null>(
    null
  );
  const [isDeleting, setIsDeleting] = useState(false);
  const [busyRowId, setBusyRowId] = useState<string | null>(null);

  const levelMap = useMemo(
    () => new Map(levels.map((l) => [l.id, l])),
    [levels]
  );
  const subjectMap = useMemo(
    () => new Map(subjects.map((s) => [s.id, s])),
    [subjects]
  );

  const loadChannels = useCallback(async () => {
    try {
      const list = await resourcesCatalogService.listYoutubeChannels(100);
      setChannels(list);
    } catch {
      setChannels([]);
    }
  }, []);

  useEffect(() => {
    void loadChannels();
  }, [loadChannels]);

  const fetchItems = useCallback(
    async (
      nextCursor: QueryDocumentSnapshot<DocumentData> | null,
      append: boolean
    ) => {
      if (append) {
        setIsLoadingMore(true);
      } else {
        setLoading(true);
      }

      try {
        const includeTypes =
          subtab === 'channels'
            ? [RESOURCE_TYPES.YOUTUBE_CHANNEL]
            : subtab === 'playlists'
              ? [RESOURCE_TYPES.YOUTUBE_PLAYLIST, RESOURCE_TYPES.VIDEO_PLAYLIST]
              : YOUTUBE_RESOURCE_TYPES;

        const res = await resourcesCatalogService.listResourcesPaginated({
          includeResourceTypes: includeTypes,
          levelId: levelFilter,
          subjectId: subjectFilter,
          channelFilter,
          verificationStatus: subtab === 'pending' ? 'pending' : 'all',
          isActive:
            activeFilter === 'all' ? 'all' : activeFilter === 'active',
          search: searchText,
          cursor: nextCursor,
          limit: 30,
        });

        setItems((prev) => (append ? [...prev, ...res.items] : res.items));
        setCursor(res.lastCursor);
        setHasMore(res.hasMore);
      } catch (err) {
        toast.error(
          err instanceof AppError ? err.message : t('errors.unknown_error')
        );
      } finally {
        setLoading(false);
        setIsLoadingMore(false);
      }
    },
    [
      subtab,
      levelFilter,
      subjectFilter,
      channelFilter,
      activeFilter,
      searchText,
      t,
    ]
  );

  useEffect(() => {
    void fetchItems(null, false);
  }, [fetchItems]);

  const handleAfterMutation = useCallback(async () => {
    await Promise.all([
      fetchItems(null, false),
      loadChannels(),
      onCatalogMutated(),
    ]);
  }, [fetchItems, loadChannels, onCatalogMutated]);

  const handleToggleActive = useCallback(
    async (row: ResourceCatalogDoc) => {
      if (busyRowId) return;
      setBusyRowId(row.id);
      try {
        const nextActive = row.isActive === false;
        await resourcesCatalogService.setActiveStatus(row.id, nextActive);
        toast.success(
          nextActive
            ? t('adminCatalog.ytActivatedToast')
            : t('adminCatalog.ytDeactivatedToast')
        );
        await handleAfterMutation();
      } catch (err) {
        toast.error(
          err instanceof AppError ? err.message : t('errors.unknown_error')
        );
      } finally {
        setBusyRowId(null);
      }
    },
    [busyRowId, handleAfterMutation, t]
  );

  const handleQuickApprove = useCallback(
    async (row: ResourceCatalogDoc) => {
      if (busyRowId) return;
      setBusyRowId(row.id);
      try {
        await resourcesCatalogService.setVerificationStatus(row.id, 'verified');
        toast.success(t('adminCatalog.approvedToast'));
        await handleAfterMutation();
      } catch (err) {
        toast.error(
          err instanceof AppError ? err.message : t('errors.unknown_error')
        );
      } finally {
        setBusyRowId(null);
      }
    },
    [busyRowId, handleAfterMutation, t]
  );

  const handleSoftDelete = async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    try {
      await resourcesCatalogService.softDeleteResource(deleteTarget.id);
      toast.success(t('adminCatalog.deletedToast'));
      setDeleteTarget(null);
      await handleAfterMutation();
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const openCreateModal = (
    kind: YoutubeResourceKind,
    channel?: ResourceCatalogDoc
  ) => {
    setEditingItem(null);
    setModalKind(kind);
    setPrefilledChannel(channel ?? null);
    setModalOpen(true);
  };

  const subtabItems = useMemo<TabItem<YoutubeSubtabKey>[]>(
    () => [
      { key: 'all', label: t('adminCatalog.ytSubtabAll') },
      {
        key: 'channels',
        label: t('adminCatalog.ytSubtabChannels'),
        badgeCount: channelCount,
      },
      {
        key: 'playlists',
        label: t('adminCatalog.ytSubtabPlaylists'),
        badgeCount: playlistCount,
      },
      {
        key: 'pending',
        label: t('adminCatalog.subtabPending'),
        badgeCount: pendingCount,
      },
    ],
    [t, channelCount, playlistCount, pendingCount]
  );

  const levelOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'all', label: t('adminCatalog.filterAllLevels') },
      ...levels.map((l) => ({ value: l.id, label: `${l.shortName} — ${l.name}` })),
    ],
    [levels, t]
  );

  const subjectOptions = useMemo<SelectOption[]>(() => {
    const filtered =
      levelFilter !== 'all'
        ? subjects.filter((s) => s.levelIds.includes(levelFilter))
        : subjects;
    return [
      { value: 'all', label: t('adminCatalog.filterAllSubjects') },
      ...filtered.map((s) => ({ value: s.id, label: s.name })),
    ];
  }, [subjects, levelFilter, t]);

  const channelFilterOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'all', label: t('adminCatalog.ytFilterAllChannels') },
      ...channels.map((c) => ({
        value: c.channelName ?? c.title,
        label: c.channelHandle
          ? `${c.channelName ?? c.title} (${c.channelHandle})`
          : c.channelName ?? c.title,
      })),
    ],
    [channels, t]
  );

  const activeFilterOptions = useMemo<SelectOption[]>(
    () => [
      { value: 'all', label: t('adminCatalog.filterAllStatuses') },
      { value: 'active', label: t('common.active') },
      { value: 'inactive', label: t('common.inactive') },
    ],
    [t]
  );

  const columns = useMemo<ColumnDef<ResourceCatalogDoc>[]>(
    () => [
      {
        key: 'title',
        label: t('adminCatalog.ytColResource'),
        sortable: true,
        render: (row) => {
          const isChannel = row.resourceType === RESOURCE_TYPES.YOUTUBE_CHANNEL;
          return (
            <div className="flex items-start gap-3 min-w-0">
              <span
                className={`h-9 w-9 shrink-0 rounded-[var(--radius-md)] flex items-center justify-center ${
                  isChannel
                    ? 'bg-[var(--status-danger-soft)] text-[var(--status-danger)]'
                    : 'bg-[var(--status-info-soft)] text-[var(--status-info)]'
                }`}
              >
                {isChannel ? (
                  <Youtube className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <ListVideo className="h-4 w-4" aria-hidden="true" />
                )}
              </span>
              <div className="min-w-0">
                <div className="font-semibold text-[var(--text-primary)] truncate">
                  {row.title}
                </div>
                <div className="text-[length:var(--text-xs)] text-[var(--text-muted)] truncate">
                  {isChannel
                    ? row.channelHandle || row.channelId || row.url || '—'
                    : [
                        row.channelName,
                        row.channelHandle,
                        row.verificationStatus === 'pending' && row.parentChannelVerified
                          ? 'Onaylı kanaldan'
                          : null,
                      ]
                        .filter(Boolean)
                        .join(' · ') || '—'}
                </div>
              </div>
            </div>
          );
        },
      },
      {
        key: 'resourceType',
        label: t('adminCatalog.colType'),
        render: (row) => (
          <Badge tone={getResourceTypeTone(row.resourceType)} size="sm">
            {getResourceTypeLabel(row.resourceType, t)}
          </Badge>
        ),
      },
      {
        key: 'levelSubject',
        label: t('adminCatalog.colLevelSubject'),
        render: (row) => {
          const lvlLabels =
            row.levelCodes && row.levelCodes.length > 0
              ? row.levelCodes.join(', ')
              : row.levelIds && row.levelIds.length > 0
                ? row.levelIds
                    .map((id) => levelMap.get(id)?.shortName ?? id)
                    .join(', ')
                : row.levelId
                  ? (levelMap.get(row.levelId)?.shortName ?? row.levelId)
                  : '—';
          const subjLabel =
            row.subjectTitle ||
            (row.subjectId
              ? (subjectMap.get(row.subjectId)?.name ?? row.subjectId)
              : '—');
          return (
            <div className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
              <div className="font-medium text-[var(--text-primary)]">
                {subjLabel}
              </div>
              <div className="text-[var(--text-muted)]">{lvlLabels}</div>
            </div>
          );
        },
      },
      {
        key: 'metrics',
        label: t('adminCatalog.ytColContent'),
        render: (row) => {
          const isChannel = row.resourceType === RESOURCE_TYPES.YOUTUBE_CHANNEL;
          if (isChannel) {
            return (
              <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                {row.tags && row.tags.length > 0
                  ? row.tags.slice(0, 3).join(', ')
                  : t('adminCatalog.ytChannelBadgeText')}
              </span>
            );
          }
          const count = row.videoCount ?? row.videos.length;
          const dur = formatDurationLabel(row.totalDurationMinutes);
          return (
            <div className="text-[length:var(--text-xs)] tabular-nums text-[var(--text-secondary)]">
              {t('adminCatalog.videosCountLabel', {
                count: formatNumber(count),
              })}
              {dur ? ` · ${dur}` : ''}
            </div>
          );
        },
      },
      {
        key: 'status',
        label: t('adminCatalog.colVerification'),
        render: (row) => {
          const badge = getVerificationBadgeProps(row.verificationStatus, t);
          const inactive = row.isActive === false;
          return (
            <div className="flex flex-col items-start gap-1">
              <Badge tone={badge.tone} size="sm">
                {badge.label}
              </Badge>
              {inactive && (
                <span className="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                  {t('common.inactive')}
                </span>
              )}
            </div>
          );
        },
      },
      {
        key: 'actions',
        label: t('common.actions'),
        align: 'right',
        render: (row) => {
          const isChannel = row.resourceType === RESOURCE_TYPES.YOUTUBE_CHANNEL;
          const isRowBusy = busyRowId === row.id;
          return (
            <div className="inline-flex items-center gap-1">
              {row.url && (
                <a
                  href={row.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t('adminCatalog.ytOpenExternal')}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)] transition-colors"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              )}
              {canManage && isChannel && (
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={t('adminCatalog.ytAddPlaylistToChannel')}
                  title={t('adminCatalog.ytAddPlaylistToChannel')}
                  onClick={() =>
                    openCreateModal(RESOURCE_TYPES.YOUTUBE_PLAYLIST, row)
                  }
                >
                  <ListPlus className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              )}
              {canManage && row.verificationStatus === 'pending' && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={isRowBusy}
                  aria-label={t('adminCatalog.approveCta')}
                  title={t('adminCatalog.approveCta')}
                  onClick={() => void handleQuickApprove(row)}
                >
                  <CheckCircle2
                    className="h-3.5 w-3.5 text-[var(--status-success)]"
                    aria-hidden="true"
                  />
                </Button>
              )}
              {canManage && (
                <>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={isRowBusy}
                    aria-label={
                      row.isActive === false
                        ? t('common.activate')
                        : t('common.deactivate')
                    }
                    title={
                      row.isActive === false
                        ? t('common.activate')
                        : t('common.deactivate')
                    }
                    onClick={() => void handleToggleActive(row)}
                  >
                    <Power
                      className={`h-3.5 w-3.5 ${
                        row.isActive === false
                          ? 'text-[var(--text-muted)]'
                          : 'text-[var(--status-success)]'
                      }`}
                      aria-hidden="true"
                    />
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={t('common.edit')}
                    onClick={() => {
                      setEditingItem(row);
                      setPrefilledChannel(null);
                      setModalKind(
                        row.resourceType === RESOURCE_TYPES.YOUTUBE_CHANNEL
                          ? RESOURCE_TYPES.YOUTUBE_CHANNEL
                          : RESOURCE_TYPES.YOUTUBE_PLAYLIST
                      );
                      setModalOpen(true);
                    }}
                  >
                    <Edit2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={t('common.delete')}
                    onClick={() => setDeleteTarget(row)}
                  >
                    <Trash2
                      className="h-3.5 w-3.5 text-[var(--status-danger)]"
                      aria-hidden="true"
                    />
                  </Button>
                </>
              )}
            </div>
          );
        },
      },
    ],
    [
      t,
      formatNumber,
      levelMap,
      subjectMap,
      canManage,
      busyRowId,
      handleQuickApprove,
      handleToggleActive,
    ]
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs items={subtabItems} activeKey={subtab} onChange={setSubtab} />
        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              leftIcon={<Youtube className="h-4 w-4" aria-hidden="true" />}
              onClick={() => openCreateModal(RESOURCE_TYPES.YOUTUBE_CHANNEL)}
            >
              {t('adminCatalog.ytNewChannelCta')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              leftIcon={<ListVideo className="h-4 w-4" aria-hidden="true" />}
              onClick={() => openCreateModal(RESOURCE_TYPES.YOUTUBE_PLAYLIST)}
            >
              {t('adminCatalog.ytNewPlaylistCta')}
            </Button>
          </div>
        )}
      </div>

      <Card padding="md">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <Input
            placeholder={t('adminCatalog.ytSearchPlaceholder')}
            leftAddon={<Search className="h-4 w-4" aria-hidden="true" />}
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            containerClassName="lg:col-span-2"
          />
          <Select
            options={channelFilterOptions}
            value={channelFilter}
            onChange={(e) => setChannelFilter(e.target.value)}
          />
          <Select
            options={levelOptions}
            value={levelFilter}
            onChange={(e) => {
              setLevelFilter(e.target.value);
              setSubjectFilter('all');
            }}
          />
          <Select
            options={subjectOptions}
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
          />
          <Select
            options={activeFilterOptions}
            value={activeFilter}
            onChange={(e) =>
              setActiveFilter(e.target.value as 'all' | 'active' | 'inactive')
            }
          />
        </div>
      </Card>

      {loading ? (
        <SkeletonLoader variant="table" count={5} />
      ) : (
        <DataTable
          columns={columns}
          data={items}
          getRowKey={(row) => row.id}
          hasMore={hasMore}
          isLoadingMore={isLoadingMore}
          onLoadMore={() => void fetchItems(cursor, true)}
          emptyTitle={t('adminCatalog.ytEmptyTitle')}
          emptyDescription={t('adminCatalog.ytEmptyDesc')}
          emptyActionLabel={
            canManage ? t('adminCatalog.ytNewChannelCta') : undefined
          }
          onEmptyAction={
            canManage
              ? () => openCreateModal(RESOURCE_TYPES.YOUTUBE_CHANNEL)
              : undefined
          }
        />
      )}

      <YoutubeResourceFormModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        kind={modalKind}
        resource={editingItem}
        prefilledChannel={prefilledChannel}
        channels={channels}
        levels={levels}
        subjects={subjects}
        onSaved={handleAfterMutation}
      />

      <ConfirmModal
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!isDeleting) setDeleteTarget(null);
        }}
        onConfirm={handleSoftDelete}
        tone="danger"
        isSubmitting={isDeleting}
        title={t('adminCatalog.confirmDeleteTitle')}
        description={t('adminCatalog.confirmDeleteDesc', {
          title: deleteTarget?.title ?? '',
        })}
      />
    </div>
  );
}
