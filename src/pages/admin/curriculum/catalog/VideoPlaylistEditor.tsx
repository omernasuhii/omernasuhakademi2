// FILE: src/pages/admin/curriculum/catalog/VideoPlaylistEditor.tsx
import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import {
  Button,
  EmptyState,
  Input,
  Select,
  type SelectOption,
} from '@/components/ui';
import { curriculumService } from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { CurriculumTopicDoc } from '@/lib/types/domains/academic';
import type { CatalogVideoItem } from '@/lib/types/domains/library';

export interface VideoPlaylistEditorProps {
  levelId: string;
  subjectId: string;
  videos: readonly CatalogVideoItem[];
  onChange: (nextVideos: CatalogVideoItem[]) => void;
}

export function VideoPlaylistEditor({
  levelId,
  subjectId,
  videos,
  onChange,
}: VideoPlaylistEditorProps) {
  const { t } = useI18nStore();
  const [topics, setTopics] = useState<CurriculumTopicDoc[]>([]);

  useEffect(() => {
    let cancelled = false;
    if (!levelId || !subjectId) {
      setTopics([]);
      return;
    }

    const loadTopics = async () => {
      try {
        const res = await curriculumService.listTopicsPaginated({
          levelId,
          subjectId,
          activeOnly: true,
          limit: 100,
        });
        if (!cancelled) {
          setTopics(res.items);
        }
      } catch {
        if (!cancelled) {
          setTopics([]);
        }
      }
    };

    void loadTopics();
    return () => {
      cancelled = true;
    };
  }, [levelId, subjectId]);

  const topicOptions = useMemo<SelectOption[]>(
    () => [
      { value: '', label: '—' },
      ...topics.map((item) => ({
        value: item.id,
        label: item.name,
      })),
    ],
    [topics]
  );

  const handleAddRow = () => {
    const nextItem: CatalogVideoItem = {
      id: `vid_${Date.now().toString(36)}_${videos.length + 1}`,
      title: '',
      videoUrl: '',
      topicId: null,
      durationSeconds: 0,
      sortOrder: (videos.length + 1) * 10,
    };
    onChange([...videos, nextItem]);
  };

  const handleUpdateRow = (
    index: number,
    patch: Partial<CatalogVideoItem>
  ) => {
    const next = videos.map((item, idx) =>
      idx === index ? { ...item, ...patch } : item
    );
    onChange(next);
  };

  const handleRemoveRow = (index: number) => {
    const next = videos
      .filter((_, idx) => idx !== index)
      .map((item, idx) => ({ ...item, sortOrder: (idx + 1) * 10 }));
    onChange(next);
  };

  const handleMoveRow = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= videos.length) return;
    const copy = [...videos];
    const currentItem = copy[index];
    const targetItem = copy[target];
    if (!currentItem || !targetItem) return;
    copy[index] = targetItem;
    copy[target] = currentItem;
    onChange(
      copy.map((item, idx) => ({
        ...item,
        sortOrder: (idx + 1) * 10,
      }))
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button
          type="button"
          variant="outline"
          size="sm"
          leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
          onClick={handleAddRow}
        >
          {t('adminCatalog.videosAddCta')}
        </Button>
      </div>

      {videos.length === 0 ? (
        <EmptyState
          title={t('adminCatalog.videosEmptyTitle')}
          description={t('adminCatalog.videosEmptyDesc')}
          actionLabel={t('adminCatalog.videosAddCta')}
          onAction={handleAddRow}
        />
      ) : (
        <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
          {videos.map((video, idx) => (
            <div
              key={video.id}
              className="p-3.5 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[length:var(--text-xs)] font-semibold tabular-nums text-[var(--text-secondary)]">
                  #{idx + 1}
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={idx === 0}
                    aria-label={t('adminCurriculum.moveUp')}
                    onClick={() => handleMoveRow(idx, -1)}
                  >
                    <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={idx === videos.length - 1}
                    aria-label={t('adminCurriculum.moveDown')}
                    onClick={() => handleMoveRow(idx, 1)}
                  >
                    <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={t('common.delete')}
                    onClick={() => handleRemoveRow(idx)}
                  >
                    <Trash2
                      className="h-3.5 w-3.5 text-[var(--status-danger)]"
                      aria-hidden="true"
                    />
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input
                  label={t('adminCatalog.videoTitleLabel')}
                  placeholder={t('adminCatalog.videoTitlePlaceholder')}
                  value={video.title}
                  onChange={(e) =>
                    handleUpdateRow(idx, { title: e.target.value })
                  }
                />
                <Input
                  label={t('adminCatalog.videoUrlLabel')}
                  placeholder="https://..."
                  value={video.videoUrl}
                  onChange={(e) =>
                    handleUpdateRow(idx, { videoUrl: e.target.value })
                  }
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Select
                  label={t('adminCatalog.videoTopicLabel')}
                  options={topicOptions}
                  value={video.topicId ?? ''}
                  onChange={(e) =>
                    handleUpdateRow(idx, {
                      topicId: e.target.value || null,
                    })
                  }
                />
                <Input
                  type="number"
                  min={0}
                  label={t('adminCatalog.videoDurationLabel')}
                  value={String(video.durationSeconds ?? 0)}
                  onChange={(e) =>
                    handleUpdateRow(idx, {
                      durationSeconds: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
