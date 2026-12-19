// FILE: src/pages/admin/media/MarketingStudioTab.tsx
import { useCallback, useEffect, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { Clapperboard, Edit3, Plus } from 'lucide-react';
import {
  Badge,
  Button,
  DataStateBoundary,
  DataTable,
  Input,
  Select,
  type ColumnDef,
} from '@/components/ui';
import {
  mediaI18nMarketingService,
  type MarketingAssetType,
} from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { MarketingAssetDoc } from '@/lib/types/domains/ai-crm-media';
import { MarketingAssetModal } from './MarketingAssetModal';

interface MarketingStudioTabProps {
  onDataChanged: () => Promise<void>;
}

export function MarketingStudioTab({ onDataChanged }: MarketingStudioTabProps) {
  const { t } = useI18nStore();
  const [items, setItems] = useState<MarketingAssetDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<unknown | null>(null);
  const [cursor, setCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(
    null
  );
  const [hasMore, setHasMore] = useState(false);
  const [assetType, setAssetType] = useState<MarketingAssetType | 'all'>('all');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState<MarketingAssetDoc | null>(
    null
  );

  const loadAssets = useCallback(
    async (nextCursor: QueryDocumentSnapshot<DocumentData> | null, append: boolean) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await mediaI18nMarketingService.listMarketingAssets({
          assetType,
          search,
          cursor: nextCursor,
          limit: 20,
        });
        setItems((prev) => (append ? [...prev, ...res.items] : res.items));
        setCursor(res.lastCursor);
        setHasMore(res.hasMore);
      } catch (err) {
        setError(err);
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [assetType, search]
  );

  useEffect(() => {
    void loadAssets(null, false);
  }, [loadAssets]);

  const columns: ColumnDef<MarketingAssetDoc>[] = [
    {
      key: 'title',
      label: t('adminMedia.colCampaignTitle'),
      render: (row) => (
        <div>
          <div className="text-[length:var(--text-sm)] font-semibold text-[var(--text-primary)]">
            {row.title}
          </div>
          {row.copyPack.headline && (
            <div className="text-[length:var(--text-xs)] text-[var(--text-secondary)] truncate max-w-md">
              {row.copyPack.headline}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'assetType',
      label: t('adminMedia.colAssetType'),
      render: (row) => (
        <Badge tone="accent" size="sm">
          {row.assetType}
        </Badge>
      ),
    },
    {
      key: 'metrics',
      label: t('adminMedia.colRecipesScenes'),
      render: (row) => (
        <div className="flex items-center gap-2 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
          <span>
            {t('adminMedia.recipesCount', { count: row.imageRecipes.length })}
          </span>
          <span>·</span>
          <span>
            {t('adminMedia.scenesCount', { count: row.storyboardScenes.length })}
          </span>
        </div>
      ),
    },
    {
      key: 'actions',
      label: t('common.actions'),
      align: 'right',
      render: (row) => (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setEditingAsset(row);
            setModalOpen(true);
          }}
          leftIcon={<Edit3 className="h-3.5 w-3.5" aria-hidden="true" />}
        >
          {t('common.edit')}
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1">
          <Input
            label={t('common.search')}
            placeholder={t('adminMedia.searchMarketingPlaceholder')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Select
            label={t('adminMedia.fieldAssetType')}
            value={assetType}
            onChange={(e) =>
              setAssetType(e.target.value as MarketingAssetType | 'all')
            }
            options={[
              { value: 'all', label: t('adminMedia.typeAll') },
              {
                value: 'instagram_post',
                label: t('adminMedia.typeInstagramPost'),
              },
              { value: 'reels_script', label: t('adminMedia.typeReelsScript') },
              { value: 'story_pack', label: t('adminMedia.typeStoryPack') },
              {
                value: 'campaign_brief',
                label: t('adminMedia.typeCampaignBrief'),
              },
              { value: 'ad_banner', label: t('adminMedia.typeAdBanner') },
            ]}
          />
        </div>
        <Button
          variant="primary"
          onClick={() => {
            setEditingAsset(null);
            setModalOpen(true);
          }}
          leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
        >
          {t('adminMedia.newMarketingCta')}
        </Button>
      </div>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={items.length === 0}
        emptyIcon={<Clapperboard className="h-8 w-8" aria-hidden="true" />}
        emptyTitle={t('adminMedia.marketingEmptyTitle')}
        emptyDescription={t('adminMedia.marketingEmptyDesc')}
        emptyActionLabel={t('adminMedia.newMarketingCta')}
        onEmptyAction={() => {
          setEditingAsset(null);
          setModalOpen(true);
        }}
        onRetry={() => void loadAssets(null, false)}
      >
        <DataTable<MarketingAssetDoc>
          columns={columns}
          data={items}
          getRowKey={(row) => row.id}
          hasMore={hasMore}
          isLoadingMore={loadingMore}
          onLoadMore={() => {
            if (cursor) {
              void loadAssets(cursor, true);
            }
          }}
        />
      </DataStateBoundary>

      <MarketingAssetModal
        open={modalOpen}
        editingAsset={editingAsset}
        onClose={() => setModalOpen(false)}
        onSaved={async () => {
          await loadAssets(null, false);
          await onDataChanged();
        }}
      />
    </div>
  );
}
