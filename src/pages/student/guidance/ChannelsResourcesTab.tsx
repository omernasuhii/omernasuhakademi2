// FILE: src/pages/student/guidance/ChannelsResourcesTab.tsx
import React, { useMemo, useState } from 'react';
import { ExternalLink, PlayCircle, Search, Youtube } from 'lucide-react';
import { Badge, Card, EmptyState, Input, Select } from '@/components/ui';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { NormalizedCuratedYoutubeResource } from '@/lib/utils/legacy-youtube-tercih-normalizer';

export interface ChannelsResourcesTabProps {
  items: readonly NormalizedCuratedYoutubeResource[];
}

export const ChannelsResourcesTab: React.FC<ChannelsResourcesTabProps> = ({ items }) => {
  const { t, formatNumber } = useI18nStore();
  const [query, setQuery] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'youtube_channel' | 'youtube_playlist'>('ALL');

  const subjects = useMemo(() => {
    const set = new Set<string>();
    for (const item of items) {
      if (item.subjectTitle) set.add(item.subjectTitle);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'tr'));
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('tr-TR');
    return items.filter((yt) => {
      if (typeFilter !== 'ALL' && yt.resourceType !== typeFilter) return false;
      if (subjectFilter !== 'ALL' && yt.subjectTitle !== subjectFilter) return false;
      if (q) {
        const hay = `${yt.title} ${yt.channelName} ${yt.subjectTitle ?? ''} ${yt.tags.join(' ')}`.toLocaleLowerCase('tr-TR');
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, query, subjectFilter, typeFilter]);

  return (
    <section className="space-y-4">
      <Card padding="md">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-6">
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('studentGuidance.channels.searchPlaceholder')}
              leftAddon={<Search className="h-4 w-4" />}
            />
          </div>
          <div className="md:col-span-3">
            <Select
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              options={[
                { value: 'ALL', label: t('studentGuidance.channels.allSubjects') },
                ...subjects.map((s) => ({ value: s, label: s })),
              ]}
            />
          </div>
          <div className="md:col-span-3">
            <Select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'ALL' | 'youtube_channel' | 'youtube_playlist')}
              options={[
                { value: 'ALL', label: t('studentGuidance.channels.allTypes') },
                { value: 'youtube_channel', label: t('studentGuidance.channels.typeChannel') },
                { value: 'youtube_playlist', label: t('studentGuidance.channels.typePlaylist') },
              ]}
            />
          </div>
        </div>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState
          title={t('studentGuidance.emptyChannelsTitle')}
          description={t('studentGuidance.emptyChannelsDesc')}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {filtered.map((yt) => (
            <Card key={yt.id} padding="md" className="flex flex-col justify-between gap-3">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2 min-w-0">
                    {yt.resourceType === 'youtube_playlist' ? (
                      <PlayCircle className="h-4 w-4 mt-0.5 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
                    ) : (
                      <Youtube className="h-4 w-4 mt-0.5 shrink-0 text-[var(--status-danger)]" aria-hidden="true" />
                    )}
                    <div className="min-w-0">
                      <p className="text-[length:var(--text-sm)] font-bold text-[var(--text-primary)] line-clamp-2">
                        {yt.title}
                      </p>
                      <p className="text-[length:var(--text-xs)] text-[var(--text-secondary)] truncate mt-0.5">
                        {yt.channelName}
                      </p>
                    </div>
                  </div>
                  <Badge tone="neutral" size="sm">
                    {yt.subjectTitle ?? (yt.resourceType === 'youtube_playlist' ? t('studentGuidance.channels.typePlaylist') : t('studentGuidance.channels.typeChannel'))}
                  </Badge>
                </div>

                {yt.description && (
                  <p className="mt-2 text-xs text-[var(--text-muted)] line-clamp-2">
                    {yt.description}
                  </p>
                )}

                <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-muted)] tabular-nums">
                  {yt.videoCount !== null && yt.videoCount > 0 && (
                    <Badge tone="neutral" size="sm">{formatNumber(yt.videoCount)} video</Badge>
                  )}
                  {yt.totalDurationMinutes !== null && yt.totalDurationMinutes > 0 && (
                    <Badge tone="neutral" size="sm">{formatNumber(yt.totalDurationMinutes)} dk</Badge>
                  )}
                  {yt.levelCodes.slice(0, 3).map((code) => (
                    <Badge key={code} tone="accent" size="sm">{code}</Badge>
                  ))}
                </div>
              </div>

              <div className="flex justify-end border-t border-[var(--border-subtle)] pt-2.5">
                <a
                  href={yt.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-[length:var(--text-xs)] font-semibold text-[var(--accent-primary)] hover:underline"
                >
                  {t('studentGuidance.openResourceLink')}
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </div>
            </Card>
          ))}
        </div>
      )}
    </section>
  );
};

export default ChannelsResourcesTab;
