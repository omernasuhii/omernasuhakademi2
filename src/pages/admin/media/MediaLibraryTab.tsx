// FILE: src/pages/admin/media/MediaLibraryTab.tsx
import { useCallback, useEffect, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  Copy,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Plus,
} from 'lucide-react';
import {
  Badge,
  Button,
  DataStateBoundary,
  DataTable,
  Input,
  Select,
  toast,
  type ColumnDef,
} from '@/components/ui';
import {
  formatBytes,
  mediaI18nMarketingService,
  type MediaLibraryFolderFilter,
} from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { MediaAssetDoc } from '@/lib/types/domains/ai-crm-media';
import { MediaUploadModal } from './MediaUploadModal';

interface MediaLibraryTabProps {
  onDataChanged: () => Promise<void>;
}

function formatDateTime(ts: MediaAssetDoc['createdAt'] | null | undefined): string {
  if (!ts || typeof ts.toDate !== 'function') return '—';
  return ts.toDate().toLocaleString('tr-TR', {
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

export function MediaLibraryTab({ onDataChanged }: MediaLibraryTabProps) {
  const { t } = useI18nStore();
  const [items, setItems] = useState<MediaAssetDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<unknown | null>(null);
  const [cursor, setCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(
    null
  );
  const [hasMore, setHasMore] = useState(false);
  const [folder, setFolder] = useState<MediaLibraryFolderFilter>('all');
  const [search, setSearch] = useState('');
  const [uploadOpen, setUploadOpen] = useState(false);

  const loadAssets = useCallback(
    async (nextCursor: QueryDocumentSnapshot<DocumentData> | null, append: boolean) => {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await mediaI18nMarketingService.listMediaAssets({
          folder,
          search,
          cursor: nextCursor,
          limit: 25,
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
    [folder, search]
  );

  useEffect(() => {
    void loadAssets(null, false);
  }, [loadAssets]);

  const handleCopyUrl = async (url: string | null) => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      toast.success(t('adminMedia.urlCopiedToast'));
    } catch {
      toast.warning(t('adminMedia.urlCopyFallbackToast'));
    }
  };

  const columns: ColumnDef<MediaAssetDoc>[] = [
    {
      key: 'fileName',
      label: t('adminMedia.colFileName'),
      render: (row) => {
        const isImage = row.mimeType.startsWith('image/');
        return (
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-9 w-9 rounded-[var(--radius-sm)] bg-[var(--bg-surface-elevated)] border border-[var(--border-subtle)] flex items-center justify-center shrink-0 overflow-hidden">
              {isImage && row.publicUrl ? (
                <img
                  src={row.publicUrl}
                  alt={row.fileName}
                  className="h-full w-full object-cover"
                  loading="lazy"
                />
              ) : isImage ? (
                <ImageIcon
                  className="h-4 w-4 text-[var(--accent-primary)]"
                  aria-hidden="true"
                />
              ) : (
                <FileText
                  className="h-4 w-4 text-[var(--status-info)]"
                  aria-hidden="true"
                />
              )}
            </div>
            <div className="min-w-0">
              <div className="text-[length:var(--text-sm)] font-medium text-[var(--text-primary)] truncate">
                {row.fileName}
              </div>
              <div className="text-[length:var(--text-xs)] text-[var(--text-muted)] font-mono truncate">
                {row.storagePath}
              </div>
            </div>
          </div>
        );
      },
    },
    {
      key: 'folder',
      label: t('adminMedia.colFolder'),
      render: (row) => (
        <Badge tone={row.folder === 'marketing' ? 'accent' : 'neutral'} size="sm">
          {row.folder ?? 'general'}
        </Badge>
      ),
    },
    {
      key: 'mimeType',
      label: t('adminMedia.colMimeAndSize'),
      render: (row) => (
        <div className="text-[length:var(--text-xs)]">
          <div className="text-[var(--text-primary)]">{row.mimeType}</div>
          <div className="text-[var(--text-muted)]">{formatBytes(row.sizeBytes)}</div>
        </div>
      ),
    },
    {
      key: 'createdAt',
      label: t('adminMedia.colCreatedAt'),
      render: (row) => (
        <span className="text-[length:var(--text-xs)] text-[var(--text-secondary)]">
          {formatDateTime(row.createdAt)}
        </span>
      ),
    },
    {
      key: 'actions',
      label: t('common.actions'),
      align: 'right',
      render: (row) => (
        <div className="flex items-center justify-end gap-1.5">
          {row.publicUrl && (
            <>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => void handleCopyUrl(row.publicUrl)}
                leftIcon={<Copy className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                {t('adminMedia.copyUrlCta')}
              </Button>
              <a
                href={row.publicUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[var(--radius-sm)] text-[length:var(--text-xs)] font-medium text-[var(--accent-primary)] hover:bg-[var(--accent-primary-soft)] transition-colors"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                {t('adminMedia.openFileCta')}
              </a>
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1">
          <Input
            label={t('common.search')}
            placeholder={t('adminMedia.searchMediaPlaceholder')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Select
            label={t('adminMedia.colFolder')}
            value={folder}
            onChange={(e) =>
              setFolder(e.target.value as MediaLibraryFolderFilter)
            }
            options={[
              { value: 'all', label: t('adminMedia.folderAll') },
              { value: 'general', label: t('adminMedia.folderGeneral') },
              { value: 'marketing', label: t('adminMedia.folderMarketing') },
              {
                value: 'catalog_covers',
                label: t('adminMedia.folderCatalogCovers'),
              },
              {
                value: 'catalog_pdfs',
                label: t('adminMedia.folderCatalogPdfs'),
              },
            ]}
          />
        </div>
        <Button
          variant="primary"
          onClick={() => setUploadOpen(true)}
          leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
        >
          {t('adminMedia.uploadNewCta')}
        </Button>
      </div>

      <DataStateBoundary
        loading={loading}
        error={error}
        isEmpty={items.length === 0}
        emptyTitle={t('adminMedia.mediaEmptyTitle')}
        emptyDescription={t('adminMedia.mediaEmptyDesc')}
        emptyActionLabel={t('adminMedia.uploadNewCta')}
        onEmptyAction={() => setUploadOpen(true)}
        onRetry={() => void loadAssets(null, false)}
      >
        <DataTable<MediaAssetDoc>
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

      <MediaUploadModal
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onUploaded={async () => {
          await loadAssets(null, false);
          await onDataChanged();
        }}
      />
    </div>
  );
}
