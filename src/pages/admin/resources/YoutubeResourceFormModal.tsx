// FILE: src/pages/admin/resources/YoutubeResourceFormModal.tsx
import { useEffect, useMemo, useState } from 'react';
import { DownloadCloud, ListVideo, Youtube } from 'lucide-react';
import {
  Button,
  Input,
  Modal,
  Select,
  type SelectOption,
  Switch,
  Tabs,
  type TabItem,
  toast,
} from '@/components/ui';
import {
  AppError,
  callFetchYoutubePlaylist,
  type CatalogVerificationStatus,
  resourcesCatalogService,
  type YoutubeResourceKind,
} from '@/lib/services';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { RESOURCE_TYPES } from '@/lib/types/constants';
import type {
  CurriculumLevelDoc,
  CurriculumSubjectDoc,
} from '@/lib/types/domains/academic';
import type {
  CatalogVideoItem,
  ResourceCatalogDoc,
} from '@/lib/types/domains/library';
import {
  extractYoutubeChannelIdentity,
  extractYoutubePlaylistId,
} from '@/lib/utils/legacy-youtube-tercih-normalizer';
import { getVerificationStatusOptions } from '../curriculum/catalog/catalog-ui-helpers';
import { VideoPlaylistEditor } from '../curriculum/catalog/VideoPlaylistEditor';

type YoutubeFormStep = 'general' | 'videos';

export interface YoutubeResourceFormModalProps {
  open: boolean;
  onClose: () => void;
  kind: YoutubeResourceKind;
  resource: ResourceCatalogDoc | null;
  prefilledChannel?: ResourceCatalogDoc | null;
  channels: readonly ResourceCatalogDoc[];
  levels: readonly CurriculumLevelDoc[];
  subjects: readonly CurriculumSubjectDoc[];
  onSaved: () => Promise<void>;
}

export function YoutubeResourceFormModal({
  open,
  onClose,
  kind,
  resource,
  prefilledChannel,
  channels,
  levels,
  subjects,
  onSaved,
}: YoutubeResourceFormModalProps) {
  const { t } = useI18nStore();
  const isEditing = Boolean(resource);
  const effectiveKind: YoutubeResourceKind =
    resource?.resourceType === RESOURCE_TYPES.YOUTUBE_CHANNEL
      ? RESOURCE_TYPES.YOUTUBE_CHANNEL
      : resource?.resourceType === RESOURCE_TYPES.YOUTUBE_PLAYLIST ||
          resource?.resourceType === RESOURCE_TYPES.VIDEO_PLAYLIST
        ? RESOURCE_TYPES.YOUTUBE_PLAYLIST
        : kind;
  const isPlaylist = effectiveKind === RESOURCE_TYPES.YOUTUBE_PLAYLIST;

  const [step, setStep] = useState<YoutubeFormStep>('general');
  const [title, setTitle] = useState('');
  const [linkedChannelDocId, setLinkedChannelDocId] = useState('');
  const [channelName, setChannelName] = useState('');
  const [channelHandle, setChannelHandle] = useState('');
  const [channelId, setChannelId] = useState('');
  const [playlistId, setPlaylistId] = useState('');
  const [url, setUrl] = useState('');
  const [selectedLevelIds, setSelectedLevelIds] = useState<string[]>([]);
  const [subjectId, setSubjectId] = useState('');
  const [videoCountStr, setVideoCountStr] = useState('');
  const [durationMinutesStr, setDurationMinutesStr] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [description, setDescription] = useState('');
  const [videos, setVideos] = useState<CatalogVideoItem[]>([]);
  const [verificationStatus, setVerificationStatus] =
    useState<CatalogVerificationStatus>('verified');
  const [isDefault, setIsDefault] = useState(false);
  const [isActive, setIsActive] = useState(true);
  const [isFetchingPlaylist, setIsFetchingPlaylist] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setStep('general');
    if (resource) {
      setTitle(resource.title);
      setChannelName(resource.channelName ?? '');
      setChannelHandle(resource.channelHandle ?? '');
      setChannelId(resource.channelId ?? '');
      setPlaylistId(resource.playlistId ?? '');
      setUrl(resource.url ?? '');
      const initLevels = Array.from(
        new Set([
          ...(resource.levelIds ?? []),
          ...(resource.levelId ? [resource.levelId] : []),
        ])
      );
      setSelectedLevelIds(initLevels);
      setSubjectId(resource.subjectId ?? '');
      setVideoCountStr(
        resource.videoCount !== null && resource.videoCount !== undefined
          ? String(resource.videoCount)
          : resource.videos.length > 0
            ? String(resource.videos.length)
            : ''
      );
      setDurationMinutesStr(
        resource.totalDurationMinutes !== null &&
          resource.totalDurationMinutes !== undefined
          ? String(resource.totalDurationMinutes)
          : ''
      );
      setTagsText((resource.tags ?? []).join(', '));
      setDescription(resource.description ?? '');
      setVideos(resource.videos ?? []);
      setVerificationStatus(
        resource.verificationStatus === 'pending' ||
          resource.verificationStatus === 'rejected'
          ? resource.verificationStatus
          : 'verified'
      );
      setIsDefault(resource.isDefault);
      setIsActive(resource.isActive !== false);

      const matchedChannel = channels.find(
        (c) =>
          (resource.channelId && c.channelId === resource.channelId) ||
          (resource.channelHandle && c.channelHandle === resource.channelHandle) ||
          (resource.channelName &&
            (c.channelName ?? c.title).toLowerCase() ===
              resource.channelName.toLowerCase())
      );
      setLinkedChannelDocId(matchedChannel?.id ?? '');
    } else if (prefilledChannel && isPlaylist) {
      setTitle('');
      setLinkedChannelDocId(prefilledChannel.id);
      setChannelName(prefilledChannel.channelName ?? prefilledChannel.title);
      setChannelHandle(prefilledChannel.channelHandle ?? '');
      setChannelId(prefilledChannel.channelId ?? '');
      setPlaylistId('');
      setUrl('');
      setSelectedLevelIds(
        Array.from(
          new Set([
            ...(prefilledChannel.levelIds ?? []),
            ...(prefilledChannel.levelId ? [prefilledChannel.levelId] : []),
          ])
        )
      );
      setSubjectId(prefilledChannel.subjectId ?? '');
      setVideoCountStr('');
      setDurationMinutesStr('');
      setTagsText((prefilledChannel.tags ?? []).join(', '));
      setDescription('');
      setVideos([]);
      setVerificationStatus('verified');
      setIsDefault(false);
      setIsActive(true);
    } else {
      setTitle('');
      setLinkedChannelDocId('');
      setChannelName('');
      setChannelHandle('');
      setChannelId('');
      setPlaylistId('');
      setUrl('');
      setSelectedLevelIds([]);
      setSubjectId('');
      setVideoCountStr('');
      setDurationMinutesStr('');
      setTagsText('');
      setDescription('');
      setVideos([]);
      setVerificationStatus('verified');
      setIsDefault(false);
      setIsActive(true);
    }
  }, [open, resource, prefilledChannel, isPlaylist, channels]);

  const handleLinkedChannelChange = (docId: string) => {
    setLinkedChannelDocId(docId);
    const chosen = channels.find((c) => c.id === docId);
    if (!chosen) return;
    setChannelName(chosen.channelName ?? chosen.title);
    setChannelHandle(chosen.channelHandle ?? '');
    setChannelId(chosen.channelId ?? '');
    if (!subjectId && chosen.subjectId) {
      setSubjectId(chosen.subjectId);
    }
    if (selectedLevelIds.length === 0) {
      const chLevels = Array.from(
        new Set([
          ...(chosen.levelIds ?? []),
          ...(chosen.levelId ? [chosen.levelId] : []),
        ])
      );
      if (chLevels.length > 0) setSelectedLevelIds(chLevels);
    }
  };

  const handleUrlChange = (nextUrl: string) => {
    setUrl(nextUrl);
    if (isPlaylist) {
      const extracted = extractYoutubePlaylistId(nextUrl);
      if (extracted) setPlaylistId(extracted);
    } else {
      const identity = extractYoutubeChannelIdentity(nextUrl);
      if (identity.channelHandle && !channelHandle) {
        setChannelHandle(identity.channelHandle);
      }
      if (identity.channelId && !channelId) {
        setChannelId(identity.channelId);
      }
    }
  };

  const handleFetchFromYoutube = async () => {
    const target = playlistId.trim() || url.trim();
    if (!target || isFetchingPlaylist) {
      toast.error(t('adminCatalog.ytFetchUrlRequired'));
      return;
    }
    setIsFetchingPlaylist(true);
    try {
      const res = await callFetchYoutubePlaylist({
        playlistUrlOrId: target,
        maxVideos: 100,
      });
      if (res.playlistId) setPlaylistId(res.playlistId);
      if (res.playlistUrl) setUrl(res.playlistUrl);
      if (!title.trim() && res.title) setTitle(res.title);
      if (!channelName.trim() && res.channelTitle) {
        setChannelName(res.channelTitle);
      }
      setVideoCountStr(String(res.totalVideoCount));
      setDurationMinutesStr(String(res.totalDurationMinutes));
      const mappedVideos: CatalogVideoItem[] = res.videos.map((v, idx) => ({
        id: v.videoId || `yt_${idx + 1}`,
        title: v.title,
        videoUrl: v.url,
        topicId: null,
        durationSeconds: v.durationSeconds,
        sortOrder: (v.position || idx + 1) * 10,
      }));
      setVideos(mappedVideos);
      toast.success(
        t('adminCatalog.ytFetchSuccess', {
          count: String(res.videos.length),
        })
      );
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('adminCatalog.ytFetchError')
      );
    } finally {
      setIsFetchingPlaylist(false);
    }
  };

  const toggleLevel = (lvlId: string) => {
    setSelectedLevelIds((prev) =>
      prev.includes(lvlId) ? prev.filter((id) => id !== lvlId) : [...prev, lvlId]
    );
  };

  const primaryLevelId = selectedLevelIds[0] ?? '';

  const channelOptions = useMemo<SelectOption[]>(
    () => [
      { value: '', label: t('adminCatalog.ytManualChannelOption') },
      ...channels.map((ch) => ({
        value: ch.id,
        label: ch.channelHandle
          ? `${ch.channelName ?? ch.title} (${ch.channelHandle})`
          : ch.channelName ?? ch.title,
      })),
    ],
    [channels, t]
  );

  const subjectOptions = useMemo<SelectOption[]>(() => {
    const filtered =
      selectedLevelIds.length > 0
        ? subjects.filter((s) =>
            s.levelIds.some((lid) => selectedLevelIds.includes(lid))
          )
        : subjects;
    return [
      { value: '', label: '—' },
      ...filtered.map((s) => ({ value: s.id, label: s.name })),
    ];
  }, [subjects, selectedLevelIds]);

  const verificationOptions = useMemo(
    () => getVerificationStatusOptions(t),
    [t]
  );

  const stepTabs = useMemo<TabItem<YoutubeFormStep>[]>(
    () => [
      { key: 'general', label: t('adminCatalog.ytStepGeneral') },
      {
        key: 'videos',
        label: t('adminCatalog.ytStepVideos'),
        badgeCount: videos.length,
      },
    ],
    [t, videos.length]
  );

  const handleSave = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      const selectedSubject = subjects.find((s) => s.id === subjectId) ?? null;
      const levelCodes = selectedLevelIds
        .map((lid) => levels.find((l) => l.id === lid)?.shortName ?? '')
        .filter(Boolean);
      const parsedTags = tagsText
        .split(/[,;]+/)
        .map((item) => item.trim())
        .filter(Boolean);
      const parsedVideoCount =
        videoCountStr.trim() !== '' ? Number(videoCountStr.trim()) : null;
      const parsedDuration =
        durationMinutesStr.trim() !== ''
          ? Number(durationMinutesStr.trim())
          : null;

      await resourcesCatalogService.upsertYoutubeResource({
        id: resource?.id,
        resourceType: effectiveKind,
        title: title.trim(),
        channelName: isPlaylist
          ? channelName.trim() || title.trim()
          : title.trim(),
        channelHandle: channelHandle.trim() || null,
        channelId: channelId.trim() || null,
        playlistId: isPlaylist ? playlistId.trim() || null : null,
        url: url.trim(),
        levelId: primaryLevelId || null,
        levelIds: selectedLevelIds,
        levelCodes,
        subjectId: subjectId || null,
        subjectTitle: selectedSubject?.name ?? null,
        videoCount:
          isPlaylist && parsedVideoCount !== null && Number.isFinite(parsedVideoCount)
            ? parsedVideoCount
            : null,
        totalDurationMinutes:
          isPlaylist && parsedDuration !== null && Number.isFinite(parsedDuration)
            ? parsedDuration
            : null,
        videos: isPlaylist ? videos : [],
        tags: parsedTags,
        description: description.trim() || null,
        verificationStatus,
        isDefault,
        isActive,
      });

      toast.success(
        isPlaylist
          ? t('adminCatalog.ytPlaylistSavedToast')
          : t('adminCatalog.ytChannelSavedToast')
      );
      await onSaved();
      onClose();
    } catch (err) {
      toast.error(
        err instanceof AppError ? err.message : t('errors.unknown_error')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!isSubmitting) onClose();
      }}
      title={
        isEditing
          ? isPlaylist
            ? t('adminCatalog.ytEditPlaylistTitle')
            : t('adminCatalog.ytEditChannelTitle')
          : isPlaylist
            ? t('adminCatalog.ytCreatePlaylistTitle')
            : t('adminCatalog.ytCreateChannelTitle')
      }
      description={
        isPlaylist
          ? t('adminCatalog.ytPlaylistModalDesc')
          : t('adminCatalog.ytChannelModalDesc')
      }
      size={isPlaylist ? 'xl' : 'lg'}
      footer={
        <>
          <Button variant="outline" disabled={isSubmitting} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            isSubmitting={isSubmitting}
            onClick={() => void handleSave()}
          >
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-2 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
          {isPlaylist ? (
            <ListVideo className="h-4 w-4 text-[var(--status-info)] shrink-0" aria-hidden="true" />
          ) : (
            <Youtube className="h-4 w-4 text-[var(--status-danger)] shrink-0" aria-hidden="true" />
          )}
          <span>
            {isPlaylist
              ? t('adminCatalog.ytKindPlaylistBanner')
              : t('adminCatalog.ytKindChannelBanner')}
          </span>
        </div>

        {isPlaylist && (
          <Tabs items={stepTabs} activeKey={step} onChange={setStep} />
        )}

        {(!isPlaylist || step === 'general') && (
          <div className="space-y-4">
            {isPlaylist && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Select
                  label={t('adminCatalog.ytLinkedChannelLabel')}
                  options={channelOptions}
                  value={linkedChannelDocId}
                  onChange={(e) => handleLinkedChannelChange(e.target.value)}
                />
                <Input
                  label={t('adminCatalog.ytChannelNameLabel')}
                  placeholder={t('adminCatalog.ytChannelNamePlaceholder')}
                  value={channelName}
                  onChange={(e) => setChannelName(e.target.value)}
                />
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Input
                label={
                  isPlaylist
                    ? t('adminCatalog.ytPlaylistTitleLabel')
                    : t('adminCatalog.ytChannelNameLabel')
                }
                placeholder={
                  isPlaylist
                    ? t('adminCatalog.ytPlaylistTitlePlaceholder')
                    : t('adminCatalog.ytChannelNamePlaceholder')
                }
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
              <div className="flex items-end gap-2">
                <Input
                  label={
                    isPlaylist
                      ? t('adminCatalog.ytPlaylistUrlLabel')
                      : t('adminCatalog.ytChannelUrlLabel')
                  }
                  placeholder={
                    isPlaylist
                      ? 'https://www.youtube.com/playlist?list=PL...'
                      : 'https://www.youtube.com/@kanaladi'
                  }
                  value={url}
                  onChange={(e) => handleUrlChange(e.target.value)}
                  containerClassName="flex-1"
                  required
                />
                {isPlaylist && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="md"
                    isSubmitting={isFetchingPlaylist}
                    leftIcon={
                      <DownloadCloud className="h-4 w-4" aria-hidden="true" />
                    }
                    onClick={() => void handleFetchFromYoutube()}
                  >
                    {t('adminCatalog.ytFetchCta')}
                  </Button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Input
                label={t('adminCatalog.ytHandleLabel')}
                placeholder="@kanaladi"
                value={channelHandle}
                onChange={(e) => setChannelHandle(e.target.value)}
              />
              <Input
                label={t('adminCatalog.ytChannelIdLabel')}
                placeholder="UC..."
                value={channelId}
                onChange={(e) => setChannelId(e.target.value)}
              />
              {isPlaylist ? (
                <Input
                  label={t('adminCatalog.ytPlaylistIdLabel')}
                  placeholder="PL..."
                  value={playlistId}
                  onChange={(e) => setPlaylistId(e.target.value)}
                />
              ) : (
                <Select
                  label={t('adminCatalog.fieldVerificationStatusLabel')}
                  options={verificationOptions}
                  value={verificationStatus}
                  onChange={(e) =>
                    setVerificationStatus(
                      e.target.value as CatalogVerificationStatus
                    )
                  }
                />
              )}
            </div>

            <div className="space-y-1.5">
              <span className="block text-[length:var(--text-xs)] font-semibold text-[var(--text-secondary)]">
                {t('adminCatalog.ytLevelsLabel')}
              </span>
              <div className="flex flex-wrap gap-2">
                {levels.map((lvl) => {
                  const active = selectedLevelIds.includes(lvl.id);
                  return (
                    <button
                      key={lvl.id}
                      type="button"
                      onClick={() => toggleLevel(lvl.id)}
                      className={`px-3 py-1.5 rounded-[var(--radius-md)] text-[length:var(--text-xs)] font-medium border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--accent-primary-soft)] border-[var(--accent-primary)] text-[var(--accent-primary)]'
                          : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {lvl.shortName}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Select
                label={t('adminCatalog.fieldSubjectLabel')}
                options={subjectOptions}
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
              />
              {isPlaylist ? (
                <>
                  <Input
                    label={t('adminCatalog.ytVideoCountLabel')}
                    type="number"
                    min={0}
                    placeholder="Örn: 48"
                    value={videoCountStr}
                    onChange={(e) => setVideoCountStr(e.target.value)}
                  />
                  <Input
                    label={t('adminCatalog.ytDurationMinutesLabel')}
                    type="number"
                    min={0}
                    placeholder="Örn: 960"
                    value={durationMinutesStr}
                    onChange={(e) => setDurationMinutesStr(e.target.value)}
                  />
                </>
              ) : (
                <Input
                  label={t('adminCatalog.ytTagsLabel')}
                  placeholder={t('adminCatalog.ytTagsPlaceholder')}
                  value={tagsText}
                  onChange={(e) => setTagsText(e.target.value)}
                  containerClassName="md:col-span-2"
                />
              )}
            </div>

            {isPlaylist && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <Input
                  label={t('adminCatalog.ytTagsLabel')}
                  placeholder={t('adminCatalog.ytTagsPlaceholder')}
                  value={tagsText}
                  onChange={(e) => setTagsText(e.target.value)}
                  containerClassName="md:col-span-2"
                />
                <Select
                  label={t('adminCatalog.fieldVerificationStatusLabel')}
                  options={verificationOptions}
                  value={verificationStatus}
                  onChange={(e) =>
                    setVerificationStatus(
                      e.target.value as CatalogVerificationStatus
                    )
                  }
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="yt-resource-desc"
                className="block text-[length:var(--text-xs)] font-semibold text-[var(--text-secondary)]"
              >
                {t('adminCatalog.ytDescriptionLabel')}
              </label>
              <textarea
                id="yt-resource-desc"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={t('adminCatalog.ytDescriptionPlaceholder')}
                className="w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-[length:var(--text-sm)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-visible:outline-2 focus-visible:outline-[var(--border-focus)]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
                <Switch
                  checked={isActive}
                  onChange={setIsActive}
                  label={t('adminCatalog.ytIsActiveLabel')}
                  description={t('adminCatalog.ytIsActiveDesc')}
                />
              </div>
              <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
                <Switch
                  checked={isDefault}
                  onChange={setIsDefault}
                  label={t('adminCatalog.fieldIsDefaultLabel')}
                  description={t('adminCatalog.fieldIsDefaultDesc')}
                />
              </div>
            </div>
          </div>
        )}

        {isPlaylist && step === 'videos' && (
          <VideoPlaylistEditor
            levelId={primaryLevelId}
            subjectId={subjectId}
            videos={videos}
            onChange={setVideos}
          />
        )}
      </div>
    </Modal>
  );
}
