// FILE: src/components/program/guided/YoutubeChannelPlaylistPicker.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronRight,
  Clock,
  Link2,
  ListVideo,
  Loader2,
  PlayCircle,
  Plus,
  Search,
  Youtube,
} from 'lucide-react';
import {
  groupYoutubeCatalogByChannel,
  listYoutubeChannelsAndPlaylistsForUser,
  resolvePlaylistVideos,
  submitCommunityYoutubeResource,
  type GroupedYoutubeChannel,
  type GuidedYoutubeCatalogEntry,
  type GuidedYoutubeVideoItem,
} from '@/lib/services/program-guided-resources.service';

export interface SelectedYoutubeVideoPayload {
  entry: GuidedYoutubeCatalogEntry;
  video: GuidedYoutubeVideoItem;
}

export interface YoutubeChannelPlaylistPickerProps {
  actorUid: string | null;
  levelId?: string | null;
  levelCode?: string | null;
  subjectId?: string | null;
  subjectTitle?: string | null;
  allowMultiSelect?: boolean;
  compact?: boolean;
  selectedVideoIds: readonly string[];
  onChangeSelection: (selected: SelectedYoutubeVideoPayload[]) => void;
  /** Havuz gibi çoklu playlist üzerinden ekle-çıkar yapan bağlamlar için tekil video geçiş kancası */
  onToggleVideo?: (payload: SelectedYoutubeVideoPayload) => void;
  /** Tekil veya toplu hızlı ekleme (ör. Koç sağ yan menüsünden doğrudan güne ekle) */
  onQuickAddVideo?: (payload: SelectedYoutubeVideoPayload) => void;
  quickAddLabel?: string;
}

const INPUT_CLS =
  'w-full min-w-0 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-focus)] focus:outline-none';

export const YoutubeChannelPlaylistPicker: React.FC<YoutubeChannelPlaylistPickerProps> = ({
  actorUid,
  levelId,
  levelCode,
  subjectId,
  subjectTitle,
  allowMultiSelect = true,
  compact = false,
  selectedVideoIds,
  onChangeSelection,
  onToggleVideo,
  onQuickAddVideo,
  quickAddLabel,
}) => {
  const [entries, setEntries] = useState<GuidedYoutubeCatalogEntry[]>([]);
  const [isLoadingCatalog, setIsLoadingCatalog] = useState(false);
  const [channelQuery, setChannelQuery] = useState('');
  const [videoQuery, setVideoQuery] = useState('');
  const [selectedChannelKey, setSelectedChannelKey] = useState<string>('');
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string>('');

  const [videos, setVideos] = useState<GuidedYoutubeVideoItem[]>([]);
  const [isLoadingVideos, setIsLoadingVideos] = useState(false);
  const [videoError, setVideoError] = useState<string | null>(null);

  const [isSubmitOpen, setIsSubmitOpen] = useState(false);
  const [submitKind, setSubmitKind] = useState<'youtube_playlist' | 'youtube_channel'>('youtube_playlist');
  const [submitUrl, setSubmitUrl] = useState('');
  const [submitTitle, setSubmitTitle] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  const loadCatalog = useCallback(
    async (bypassCache = false) => {
      setIsLoadingCatalog(true);
      try {
        const list = await listYoutubeChannelsAndPlaylistsForUser({
          actorUid,
          levelId: levelId || null,
          levelCode: levelCode || null,
          subjectId: subjectId || null,
          subjectTitle: subjectTitle || null,
          bypassCache,
        });
        setEntries(list);
      } catch {
        setEntries([]);
      } finally {
        setIsLoadingCatalog(false);
      }
    },
    [actorUid, levelId, levelCode, subjectId, subjectTitle]
  );

  useEffect(() => {
    setSelectedChannelKey('');
    setSelectedPlaylistId('');
    setVideos([]);
    setVideoError(null);
    void loadCatalog(false);
  }, [loadCatalog]);

  const groupedChannels = useMemo<GroupedYoutubeChannel[]>(() => {
    const all = groupYoutubeCatalogByChannel(entries);
    const q = channelQuery.trim().toLocaleLowerCase('tr-TR');
    if (!q) return all;
    return all.filter(
      (ch) =>
        ch.channelName.toLocaleLowerCase('tr-TR').includes(q) ||
        (ch.channelHandle?.toLocaleLowerCase('tr-TR').includes(q) ?? false) ||
        ch.playlists.some((p) => p.title.toLocaleLowerCase('tr-TR').includes(q))
    );
  }, [entries, channelQuery]);

  const activeChannel = useMemo(
    () => groupedChannels.find((c) => c.key === selectedChannelKey) ?? null,
    [groupedChannels, selectedChannelKey]
  );

  const activePlaylist = useMemo(
    () => activeChannel?.playlists.find((p) => p.id === selectedPlaylistId) ?? null,
    [activeChannel, selectedPlaylistId]
  );

  // Kanal seçildiğinde tek playlist varsa otomatik seç
  useEffect(() => {
    if (!activeChannel) {
      setSelectedPlaylistId('');
      setVideos([]);
      return;
    }
    if (
      selectedPlaylistId &&
      activeChannel.playlists.some((p) => p.id === selectedPlaylistId)
    ) {
      return;
    }
    if (activeChannel.playlists.length === 1) {
      setSelectedPlaylistId(activeChannel.playlists[0].id);
    } else {
      setSelectedPlaylistId('');
      setVideos([]);
    }
  }, [activeChannel, selectedPlaylistId]);

  // Seçilen oynatma listesinin videolarını getir (önbellek veya YouTube API)
  useEffect(() => {
    if (!activePlaylist) {
      setVideos([]);
      setVideoError(null);
      return;
    }
    let cancelled = false;
    setIsLoadingVideos(true);
    setVideoError(null);
    resolvePlaylistVideos(activePlaylist)
      .then((list) => {
        if (!cancelled) setVideos(list);
      })
      .catch((err) => {
        if (!cancelled) {
          setVideos([]);
          setVideoError(
            err instanceof Error
              ? err.message
              : 'Oynatma listesi videoları yüklenemedi. Tekrar deneyin.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingVideos(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activePlaylist]);

  const filteredVideos = useMemo(() => {
    const q = videoQuery.trim().toLocaleLowerCase('tr-TR');
    if (!q) return videos;
    return videos.filter((v) => v.title.toLocaleLowerCase('tr-TR').includes(q));
  }, [videos, videoQuery]);

  const selectedIdSet = useMemo(() => new Set(selectedVideoIds), [selectedVideoIds]);

  const handleToggleVideo = (video: GuidedYoutubeVideoItem) => {
    if (!activePlaylist) return;
    if (onToggleVideo) {
      onToggleVideo({ entry: activePlaylist, video });
      return;
    }
    if (!allowMultiSelect) {
      onChangeSelection([{ entry: activePlaylist, video }]);
      return;
    }
    const nextIds = new Set(selectedVideoIds);
    if (nextIds.has(video.id)) {
      nextIds.delete(video.id);
    } else {
      nextIds.add(video.id);
    }
    const nextPayloads = videos
      .filter((v) => nextIds.has(v.id))
      .map((v) => ({ entry: activePlaylist, video: v }));
    onChangeSelection(nextPayloads);
  };

  const handleCommunitySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actorUid || !submitUrl.trim() || isSubmitting) return;
    setIsSubmitting(true);
    setSubmitError(null);
    setSubmitSuccess(null);
    try {
      const verifiedChannels = entries.filter(
        (item) => item.resourceType === 'youtube_channel' && item.verificationStatus === 'verified'
      );
      const created = await submitCommunityYoutubeResource({
        actorUid,
        resourceType: submitKind,
        urlOrId: submitUrl.trim(),
        customTitle: submitTitle.trim() || null,
        customChannelName:
          submitKind === 'youtube_playlist' && activeChannel ? activeChannel.channelName : null,
        levelId: levelId || null,
        levelCode: levelCode || null,
        subjectId: subjectId || null,
        subjectTitle: subjectTitle || null,
        existingVerifiedChannels: verifiedChannels,
      });

      setEntries((prev) => [created, ...prev.filter((item) => item.id !== created.id)]);
      const nextGroups = groupYoutubeCatalogByChannel([
        created,
        ...entries.filter((item) => item.id !== created.id),
      ]);
      const matchedGroup =
        nextGroups.find(
          (g) =>
            g.playlists.some((p) => p.id === created.id) || g.channelEntry?.id === created.id
        ) ?? null;

      if (matchedGroup) {
        setSelectedChannelKey(matchedGroup.key);
        if (created.resourceType === 'youtube_playlist') {
          setSelectedPlaylistId(created.id);
          setVideos(created.videos);
        }
      }

      setSubmitUrl('');
      setSubmitTitle('');
      setIsSubmitOpen(false);
      setSubmitSuccess(
        created.resourceType === 'youtube_playlist'
          ? created.parentChannelVerified
            ? 'Oynatma listesi anında kullanıma açıldı (onaylı kanal eşleşti, genel katalog onayı bekliyor).'
            : 'Oynatma listesi kendi programın için hemen açıldı; genel katalog için yönetici onayına gönderildi.'
          : 'YouTube kanalı kendi listen için eklendi; genel katalog için yönetici onayına gönderildi.'
      );
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'YouTube kaynağı eklenirken bir hata oluştu.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col gap-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/45 p-3 min-w-0">
      {/* Üst Başlık + Satır İçi Önerme Tetikleyicisi */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Youtube className="h-4 w-4 shrink-0 text-[var(--status-danger)]" aria-hidden="true" />
          <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
            YouTube Kanal → Oynatma Listesi → Video
          </span>
        </div>
        {actorUid && (
          <button
            type="button"
            onClick={() => {
              setIsSubmitOpen((prev) => !prev);
              setSubmitError(null);
            }}
            className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 text-[11px] font-medium text-[var(--text-primary)] whitespace-nowrap shrink-0 transition-colors hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
          >
            <Link2 className="h-3 w-3" aria-hidden="true" />
            <span>{isSubmitOpen ? 'Kapat' : 'Playlist / Kanal Ekle'}</span>
          </button>
        )}
      </div>

      {submitSuccess && (
        <p
          role="status"
          className="rounded-[var(--radius-sm)] border border-[var(--status-success)]/40 bg-[var(--status-success-soft)] px-2.5 py-1.5 text-[11px] text-[var(--status-success)]"
        >
          {submitSuccess}
        </p>
      )}

      {/* Satır İçi Playlist / Kanal Ekleme Formu */}
      {isSubmitOpen && (
        <form
          onSubmit={(e) => void handleCommunitySubmit(e)}
          className="flex flex-col gap-2 rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface)] p-2.5"
        >
          <div className="grid grid-cols-2 gap-1">
            <button
              type="button"
              onClick={() => setSubmitKind('youtube_playlist')}
              className={`h-7 rounded-[var(--radius-sm)] border text-[11px] font-medium transition-colors ${
                submitKind === 'youtube_playlist'
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                  : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
              }`}
            >
              Oynatma Listesi (Playlist)
            </button>
            <button
              type="button"
              onClick={() => setSubmitKind('youtube_channel')}
              className={`h-7 rounded-[var(--radius-sm)] border text-[11px] font-medium transition-colors ${
                submitKind === 'youtube_channel'
                  ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                  : 'border-[var(--border-subtle)] text-[var(--text-secondary)]'
              }`}
            >
              YouTube Kanalı Öner
            </button>
          </div>

          <input
            type="text"
            required
            value={submitUrl}
            onChange={(e) => setSubmitUrl(e.target.value)}
            placeholder={
              submitKind === 'youtube_playlist'
                ? 'YouTube playlist linki veya list=PL... ID yapıştırın'
                : 'YouTube kanal linki (https://www.youtube.com/@kanal)'
            }
            className={INPUT_CLS}
          />

          <input
            type="text"
            value={submitTitle}
            onChange={(e) => setSubmitTitle(e.target.value)}
            placeholder={
              submitKind === 'youtube_playlist'
                ? 'Liste başlığı (boş bırakılırsa YouTube’dan otomatik alınır)'
                : 'Kanal adı (ör. Mert Hoca)'
            }
            className={INPUT_CLS}
          />

          {submitError && (
            <p role="alert" className="text-[11px] text-[var(--status-danger)]">
              {submitError}
            </p>
          )}

          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] text-[var(--text-muted)]">
              Sen hemen kullanırsın, genel havuz için onay kuyruğuna düşer.
            </span>
            <button
              type="submit"
              disabled={isSubmitting || !submitUrl.trim()}
              className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-2.5 text-[11px] font-semibold text-[var(--text-on-accent)] whitespace-nowrap shrink-0 hover:bg-[var(--accent-primary-hover)] disabled:opacity-50"
            >
              {isSubmitting ? (
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
              ) : (
                <Plus className="h-3 w-3" aria-hidden="true" />
              )}
              <span>{isSubmitting ? 'Çekiliyor...' : 'Ekle ve Kullan'}</span>
            </button>
          </div>
        </form>
      )}

      {/* 1) Kanal Seçimi */}
      <div className="flex flex-col gap-1.5 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-[var(--text-secondary)]">
            1. YouTube Kanalı
          </span>
          <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
            {groupedChannels.length} kanal
          </span>
        </div>

        <div className="relative min-w-0">
          <Search
            className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--text-muted)]"
            aria-hidden="true"
          />
          <input
            type="text"
            value={channelQuery}
            onChange={(e) => setChannelQuery(e.target.value)}
            placeholder="Kanal veya oynatma listesi ara..."
            className={`${INPUT_CLS} pl-8`}
          />
        </div>

        {isLoadingCatalog ? (
          <div className="flex items-center justify-center gap-2 py-4 text-xs text-[var(--text-muted)]">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>Kanallar yükleniyor...</span>
          </div>
        ) : groupedChannels.length === 0 ? (
          <div className="rounded-[var(--radius-sm)] border border-dashed border-[var(--border-subtle)] px-3 py-4 text-center text-[11px] text-[var(--text-muted)]">
            Bu ders için kayıtlı YouTube kanalı bulunamadı. Yukarıdan playlist linki yapıştırarak hemen ekleyebilirsiniz.
          </div>
        ) : (
          <div
            className={`grid gap-1 max-h-32 overflow-y-auto pr-0.5 ${
              compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'
            }`}
          >
            {groupedChannels.map((ch) => {
              const isSelected = ch.key === selectedChannelKey;
              return (
                <button
                  key={ch.key}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    setSelectedChannelKey(ch.key);
                    setVideoQuery('');
                    onChangeSelection([]);
                  }}
                  className={`flex items-center justify-between gap-2 rounded-[var(--radius-sm)] border px-2.5 py-1.5 text-left transition-colors ${
                    isSelected
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium">{ch.channelName}</p>
                    <p className="truncate text-[10px] text-[var(--text-muted)] tabular-nums">
                      {ch.playlists.length} oynatma listesi
                      {ch.isOwnPending ? ' · Kişisel · Onay bekliyor' : ''}
                    </p>
                  </div>
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 opacity-60" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 2) Oynatma Listesi (Playlist) Seçimi */}
      {activeChannel && (
        <div className="flex flex-col gap-1.5 border-t border-[var(--border-subtle)] pt-2 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">
              2. Oynatma Listesi ({activeChannel.channelName})
            </span>
            <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
              {activeChannel.playlists.length} liste
            </span>
          </div>

          {activeChannel.playlists.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-dashed border-[var(--border-subtle)] px-3 py-2.5 text-[11px] text-[var(--text-muted)]">
              <span>Bu kanalda henüz kayıtlı oynatma listesi yok.</span>
              {actorUid && (
                <button
                  type="button"
                  onClick={() => {
                    setSubmitKind('youtube_playlist');
                    setIsSubmitOpen(true);
                  }}
                  className="font-semibold text-[var(--accent-primary)] hover:underline"
                >
                  + Playlist ekle
                </button>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-1 max-h-28 overflow-y-auto pr-0.5">
              {activeChannel.playlists.map((pl) => {
                const isSelected = pl.id === selectedPlaylistId;
                return (
                  <button
                    key={pl.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      setSelectedPlaylistId(pl.id);
                      setVideoQuery('');
                      onChangeSelection([]);
                    }}
                    className={`flex items-center justify-between gap-2 rounded-[var(--radius-sm)] border px-2.5 py-1.5 text-left transition-colors ${
                      isSelected
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <ListVideo className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium text-[var(--text-primary)]">{pl.title}</p>
                        <p className="truncate text-[10px] text-[var(--text-muted)] tabular-nums">
                          {[
                            pl.videoCount ? `${pl.videoCount} video` : null,
                            pl.totalDurationMinutes ? `${pl.totalDurationMinutes} dk` : null,
                            pl.isOwnPending ? 'Kişisel · Onay bekliyor' : null,
                          ]
                            .filter(Boolean)
                            .join(' · ') || 'Videoları açmak için seçin'}
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 3) Videolar (Gerçek Süreleriyle) */}
      {activePlaylist && (
        <div className="flex flex-col gap-1.5 border-t border-[var(--border-subtle)] pt-2 min-w-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[var(--text-secondary)]">
              3. Videolar ({videos.length})
            </span>
            {selectedVideoIds.length > 0 && (
              <span className="text-[11px] font-semibold text-[var(--accent-primary)] tabular-nums">
                {selectedVideoIds.length} seçili
              </span>
            )}
          </div>

          {videos.length > 6 && (
            <div className="relative min-w-0">
              <Search
                className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <input
                type="text"
                value={videoQuery}
                onChange={(e) => setVideoQuery(e.target.value)}
                placeholder="Video başlığı içinde ara..."
                className={`${INPUT_CLS} pl-8`}
              />
            </div>
          )}

          {isLoadingVideos ? (
            <div className="flex items-center justify-center gap-2 py-4 text-xs text-[var(--text-muted)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Videolar ve süreler çekiliyor...</span>
            </div>
          ) : videoError ? (
            <div className="flex items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--status-danger)]/40 bg-[var(--status-danger-soft)] px-2.5 py-2 text-[11px] text-[var(--status-danger)]">
              <span className="min-w-0">{videoError}</span>
              <button
                type="button"
                onClick={() => {
                  setVideoError(null);
                  setIsLoadingVideos(true);
                  resolvePlaylistVideos(activePlaylist)
                    .then((list) => setVideos(list))
                    .catch((err) =>
                      setVideoError(err instanceof Error ? err.message : 'Yüklenemedi.')
                    )
                    .finally(() => setIsLoadingVideos(false));
                }}
                className="shrink-0 font-semibold underline"
              >
                Tekrar Dene
              </button>
            </div>
          ) : filteredVideos.length === 0 ? (
            <p className="py-3 text-center text-[11px] text-[var(--text-muted)]">
              Gösterilecek video bulunamadı.
            </p>
          ) : (
            <div className="flex flex-col gap-1 max-h-48 overflow-y-auto pr-0.5">
              {filteredVideos.map((vid) => {
                const checked = selectedIdSet.has(vid.id);
                return (
                  <div
                    key={vid.id}
                    className={`flex items-stretch gap-1 rounded-[var(--radius-sm)] border transition-colors ${
                      checked
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <button
                      type="button"
                      aria-pressed={checked}
                      onClick={() => handleToggleVideo(vid)}
                      className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left"
                    >
                      <span
                        className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border ${
                          checked
                            ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--text-on-accent)]'
                            : 'border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] text-transparent'
                        }`}
                      >
                        <Check className="h-2.5 w-2.5" aria-hidden="true" />
                      </span>
                      <PlayCircle className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium text-[var(--text-primary)]">
                          {vid.position}. {vid.title}
                        </p>
                        <p className="inline-flex items-center gap-1 text-[10px] text-[var(--text-muted)] tabular-nums">
                          <Clock className="h-2.5 w-2.5" aria-hidden="true" />
                          <span>{vid.durationMinutes} dk</span>
                        </p>
                      </div>
                    </button>

                    {onQuickAddVideo && (
                      <button
                        type="button"
                        onClick={() => onQuickAddVideo({ entry: activePlaylist, video: vid })}
                        title={
                          quickAddLabel
                            ? `${vid.title} — ${quickAddLabel} gününe doğrudan ekle`
                            : 'Doğrudan programa ekle'
                        }
                        aria-label={`${vid.title} doğrudan ekle`}
                        className="inline-flex w-8 shrink-0 items-center justify-center border-l border-[var(--border-subtle)] text-[var(--text-muted)] transition-colors hover:bg-[var(--accent-primary)] hover:text-[var(--text-on-accent)] rounded-r-[calc(var(--radius-sm)-1px)]"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
