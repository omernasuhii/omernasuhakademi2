// FILE: src/components/program/YouTubeDistributorModal.tsx
import React, { useEffect, useId, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BookMarked,
  Check,
  CheckCircle2,
  Loader2,
  PlaySquare,
  Repeat,
  Sparkles,
  Video,
  X,
} from 'lucide-react';
import {
  filterSubjectsForStudentTrack,
  getDynamicCurriculumLevels,
  getDynamicCurriculumSubjects,
  getDynamicCurriculumTopics,
  listDynamicYoutubeResources,
} from '@/lib/services/dynamic-catalog.service';
import {
  callAiDistributeWeeklyTasks,
  callFetchYoutubePlaylist,
  type AiDistributeWeeklyTasksResult,
  type FetchYoutubePlaylistResult,
  type YoutubeDistributionMode,
} from '@/lib/services/functions-client.service';
import type {
  LiveWeeklyProgramBlock,
  StudentActiveBookOption,
} from '@/lib/services/weekly-program.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type {
  NormalizedCurriculumLevel,
  NormalizedCurriculumSubject,
  NormalizedCurriculumTopic,
} from '@/lib/utils/legacy-curriculum-normalizer';
import type { NormalizedCuratedYoutubeResource } from '@/lib/utils/legacy-youtube-tercih-normalizer';
import {
  getDayOfWeekFromIsoDate,
  PROGRAM_DAYS_OF_WEEK,
  type IstanbulWeekDescriptor,
  type ProgramDayOfWeek,
} from '@/lib/utils/weekly-program-calendar';
import type { ProgramBlockEditorDraftValue } from './ProgramBlockEditorModal';
import type { TaskPoolInsertOptions } from './TaskPoolModal';

export type YoutubeCardBlockingMode = 'grouped' | 'per_video';

export interface YouTubeDistributorModalProps {
  isOpen: boolean;
  studentUid: string;
  weekDescriptor: IstanbulWeekDescriptor;
  existingDayLoadMinutes: Readonly<Record<number, number>>;
  canLockBlocks: boolean;
  studentTrackId?: string | null;
  studentActiveBooks?: readonly StudentActiveBookOption[];
  existingBlocks?: readonly LiveWeeklyProgramBlock[];
  onClose: () => void;
  onInsertBlocks: (
    blocks: readonly ProgramBlockEditorDraftValue[],
    options?: TaskPoolInsertOptions
  ) => void;
}

const WEEKDAYS: readonly ProgramDayOfWeek[] = [1, 2, 3, 4, 5];
const INPUT_CLS =
  'w-full min-w-0 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-focus)] focus:outline-none';
const MODES: readonly YoutubeDistributionMode[] = ['by_duration', 'by_video_count', 'balanced_ai'];

const DAY_PRESETS: readonly { id: string; label: string; realDays: readonly ProgramDayOfWeek[] }[] = [
  { id: 'weekdays', label: 'Hafta İçi', realDays: [1, 2, 3, 4, 5] },
  { id: 'mwf', label: 'Pzt-Çar-Cum', realDays: [1, 3, 5] },
  { id: 'tts', label: 'Sal-Per-Cmt', realDays: [2, 4, 6] },
  { id: 'all', label: 'Tümü', realDays: [1, 2, 3, 4, 5, 6, 7] },
];

function mapDistributorErrorKey(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (msg.includes('YOUTUBE_API_KEY_MISSING')) {
    return 'weeklyProgram.youtubeDistributor.errors.apiKeyMissing';
  }
  if (msg.includes('PLAYLIST_NOT_FOUND')) {
    return 'weeklyProgram.youtubeDistributor.errors.notFound';
  }
  if (msg.includes('INVALID_YOUTUBE_PLAYLIST_URL')) {
    return 'weeklyProgram.youtubeDistributor.errors.invalidUrl';
  }
  if (msg.includes('PERMISSION_DENIED') || msg.includes('permission-denied')) {
    return 'weeklyProgram.youtubeDistributor.errors.permissionDenied';
  }
  return 'weeklyProgram.youtubeDistributor.errors.generic';
}

function isStudentYoutubeResource(book: StudentActiveBookOption): boolean {
  const rt = (book.resourceType ?? '').toLowerCase();
  return rt.includes('youtube') || Boolean(book.playlistUrlOrId?.trim());
}

function normalizeTextKey(raw: string): string {
  return raw.trim().toLocaleLowerCase('tr-TR');
}

export const YouTubeDistributorModal: React.FC<YouTubeDistributorModalProps> = ({
  isOpen,
  studentUid,
  weekDescriptor,
  existingDayLoadMinutes,
  canLockBlocks,
  studentTrackId,
  studentActiveBooks = [],
  existingBlocks = [],
  onClose,
  onInsertBlocks,
}) => {
  const { t } = useI18nStore();
  const headingId = useId();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [playlistInput, setPlaylistInput] = useState('');
  const [activeStudentBookId, setActiveStudentBookId] = useState<string | null>(null);
  const [curatedPlaylists, setCuratedPlaylists] = useState<NormalizedCuratedYoutubeResource[]>([]);
  const [playlistData, setPlaylistData] = useState<FetchYoutubePlaylistResult | null>(null);
  const [selectedVideoIds, setSelectedVideoIds] = useState<string[]>([]);
  const [skipCompleted, setSkipCompleted] = useState(true);
  const [range, setRange] = useState<{ start: number; end: number }>({ start: 1, end: 10 });
  const [catalog, setCatalog] = useState<{
    levels: NormalizedCurriculumLevel[];
    subjects: NormalizedCurriculumSubject[];
    topics: NormalizedCurriculumTopic[];
  }>({ levels: [], subjects: [], topics: [] });
  const [meta, setMeta] = useState({ levelId: '', subjectId: '', topicId: '' });
  const [cfg, setCfg] = useState<{
    mode: YoutubeDistributionMode;
    cardMode: YoutubeCardBlockingMode;
    selectedDays: ProgramDayOfWeek[];
    maxMinutesPerDay: number;
    maxVideosPerDay: number;
    lockBlocks: boolean;
    enableSpacedRep: boolean;
    replaceExisting: boolean;
    customCoachNote: string;
  }>({
    mode: 'balanced_ai',
    cardMode: 'grouped',
    selectedDays: [...WEEKDAYS],
    maxMinutesPerDay: 90,
    maxVideosPerDay: 3,
    lockBlocks: canLockBlocks,
    enableSpacedRep: false,
    replaceExisting: false,
    customCoachNote: '',
  });
  const [previewResult, setPreviewResult] = useState<AiDistributeWeeklyTasksResult | null>(null);
  const [busy, setBusy] = useState<'idle' | 'fetching' | 'distributing'>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const studentYoutubeResources = useMemo(
    () => studentActiveBooks.filter(isStudentYoutubeResource),
    [studentActiveBooks]
  );

  const activeStudentBook = useMemo(
    () => studentYoutubeResources.find((b) => b.id === activeStudentBookId) ?? null,
    [studentYoutubeResources, activeStudentBookId]
  );

  // Rolling window slot -> gerçek haftanın günü (1..7)
  const slotToRealDow = useMemo(() => {
    const map = new Map<ProgramDayOfWeek, ProgramDayOfWeek>();
    for (const day of weekDescriptor.days) {
      map.set(day.dayOfWeek, getDayOfWeekFromIsoDate(day.dateIso));
    }
    return map;
  }, [weekDescriptor.days]);

  const getSlotShortLabel = (slotDow: ProgramDayOfWeek): string => {
    const realDow = slotToRealDow.get(slotDow) ?? slotDow;
    return t(`weeklyProgram.daysShort.${realDow}`);
  };

  const getSlotFullLabel = (slotDow: ProgramDayOfWeek): string => {
    const realDow = slotToRealDow.get(slotDow) ?? slotDow;
    return t(`weeklyProgram.days.${realDow}`);
  };

  // Öğrencinin kayıtlı kaynağından ve bu haftaki mevcut bloklardan tamamlanan/planlanan videoları tespit et
  const { completedVideoIds, plannedThisWeekVideoIds } = useMemo(() => {
    const completed = new Set<string>();
    const planned = new Set<string>();
    const videos = playlistData?.videos ?? [];
    if (videos.length === 0) {
      return { completedVideoIds: completed, plannedThisWeekVideoIds: planned };
    }

    const completedBookTokens = new Set<string>(
      (activeStudentBook?.completedTopicIds ?? []).map((x) => normalizeTextKey(x))
    );

    const completedBlockVideoIds = new Set<string>();
    const completedBlockTitles = new Set<string>();
    const plannedBlockVideoIds = new Set<string>();
    const plannedBlockTitles = new Set<string>();

    for (const blk of existingBlocks) {
      if (blk.status === 'carried_over') continue;
      const vid = blk.videoId?.trim();
      const normTitle = normalizeTextKey(blk.title);
      if (blk.status === 'completed') {
        if (vid) completedBlockVideoIds.add(vid);
        completedBlockTitles.add(normTitle);
      } else {
        if (vid) plannedBlockVideoIds.add(vid);
        plannedBlockTitles.add(normTitle);
      }
    }

    for (const v of videos) {
      const vIdNorm = normalizeTextKey(v.videoId);
      const vTitleNorm = normalizeTextKey(v.title);
      const isDone =
        completedBlockVideoIds.has(v.videoId) ||
        completedBookTokens.has(vIdNorm) ||
        completedBookTokens.has(vTitleNorm) ||
        Array.from(completedBlockTitles).some((bt) => bt.includes(vTitleNorm));
      if (isDone) {
        completed.add(v.videoId);
        continue;
      }
      const isPlanned =
        plannedBlockVideoIds.has(v.videoId) ||
        Array.from(plannedBlockTitles).some((pt) => pt.includes(vTitleNorm));
      if (isPlanned) {
        planned.add(v.videoId);
      }
    }

    return { completedVideoIds: completed, plannedThisWeekVideoIds: planned };
  }, [playlistData, activeStudentBook, existingBlocks]);

  useEffect(() => {
    if (!isOpen) return;
    setStep(1);
    setPlaylistInput('');
    setActiveStudentBookId(null);
    setPlaylistData(null);
    setSelectedVideoIds([]);
    setSkipCompleted(true);
    setPreviewResult(null);
    setMeta({ levelId: '', subjectId: '', topicId: '' });
    setErrorMsg(null);
    setCfg({
      mode: 'balanced_ai',
      cardMode: 'grouped',
      selectedDays: [...WEEKDAYS],
      maxMinutesPerDay: 90,
      maxVideosPerDay: 3,
      lockBlocks: canLockBlocks,
      enableSpacedRep: false,
      replaceExisting: false,
      customCoachNote: '',
    });
  }, [isOpen, canLockBlocks]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && busy === 'idle') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, busy, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    Promise.all([
      listDynamicYoutubeResources({ resourceType: 'youtube_playlist', limit: 24 }).catch(() => []),
      getDynamicCurriculumLevels().catch(() => []),
    ]).then(([ytList, levels]) => {
      if (!cancelled) {
        setCuratedPlaylists(ytList);
        setCatalog((p) => ({ ...p, levels }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !meta.levelId) {
      setCatalog((p) => ({ ...p, subjects: [], topics: [] }));
      return;
    }
    let cancelled = false;
    getDynamicCurriculumSubjects(meta.levelId)
      .then((list) => {
        if (cancelled) return;
        const filtered = studentTrackId
          ? filterSubjectsForStudentTrack(list, { trackId: studentTrackId })
          : list;
        setCatalog((p) => ({ ...p, subjects: filtered.length > 0 ? filtered : list }));
      })
      .catch(() => !cancelled && setCatalog((p) => ({ ...p, subjects: [] })));
    return () => {
      cancelled = true;
    };
  }, [isOpen, meta.levelId, studentTrackId]);

  useEffect(() => {
    if (!isOpen || !meta.subjectId) {
      setCatalog((p) => ({ ...p, topics: [] }));
      return;
    }
    let cancelled = false;
    getDynamicCurriculumTopics(meta.subjectId, { levelId: meta.levelId || null })
      .then((topics) => !cancelled && setCatalog((p) => ({ ...p, topics })))
      .catch(() => !cancelled && setCatalog((p) => ({ ...p, topics: [] })));
    return () => {
      cancelled = true;
    };
  }, [isOpen, meta.levelId, meta.subjectId]);

  const selectedVideoSet = useMemo(() => new Set(selectedVideoIds), [selectedVideoIds]);
  const selectedSubject = useMemo(
    () => catalog.subjects.find((s) => s.id === meta.subjectId) ?? null,
    [catalog.subjects, meta.subjectId]
  );
  const selectedTopic = useMemo(
    () => catalog.topics.find((tp) => tp.id === meta.topicId) ?? null,
    [catalog.topics, meta.topicId]
  );
  const selectedVideos = useMemo(
    () => (playlistData?.videos ?? []).filter((v) => selectedVideoSet.has(v.videoId)),
    [playlistData, selectedVideoSet]
  );
  const selectedMinutesSum = useMemo(
    () => selectedVideos.reduce((s, v) => s + v.durationMinutes, 0),
    [selectedVideos]
  );

  const fetchPlaylistByInput = async (
    rawValue: string,
    linkedBook: StudentActiveBookOption | null = null
  ) => {
    const clean = rawValue.trim();
    if (!clean || busy !== 'idle') return;
    setErrorMsg(null);
    setBusy('fetching');
    setActiveStudentBookId(linkedBook?.id ?? null);
    try {
      const res = await callFetchYoutubePlaylist({ playlistUrlOrId: clean, maxVideos: 60 });
      setPlaylistData(res);

      // Kaldığı yer tespiti (Auto-Resume): tamamlanan & bu hafta zaten planlanan videoları atlayarak ilk sırayı bul
      const doneTokens = new Set<string>(
        (linkedBook?.completedTopicIds ?? []).map((x) => normalizeTextKey(x))
      );
      const doneIds = new Set<string>();
      const doneTitles = new Set<string>();
      for (const blk of existingBlocks) {
        if (blk.status === 'completed') {
          if (blk.videoId) doneIds.add(blk.videoId);
          doneTitles.add(normalizeTextKey(blk.title));
        }
      }
      const isDoneVideo = (vid: string, title: string): boolean => {
        const tn = normalizeTextKey(title);
        return (
          doneIds.has(vid) ||
          doneTokens.has(normalizeTextKey(vid)) ||
          doneTokens.has(tn) ||
          Array.from(doneTitles).some((bt) => bt.includes(tn))
        );
      };

      const firstUncompleted = res.videos.find((v) => !isDoneVideo(v.videoId, v.title));
      const autoStartPos = firstUncompleted?.position ?? 1;
      const maxPos = Math.max(1, res.videos.length);
      setRange({ start: autoStartPos, end: maxPos });

      const initialSelection = res.videos
        .filter((v) => v.position >= autoStartPos && (!skipCompleted || !isDoneVideo(v.videoId, v.title)))
        .map((v) => v.videoId);
      setSelectedVideoIds(
        initialSelection.length > 0 ? initialSelection : res.videos.map((v) => v.videoId)
      );
      setPreviewResult(null);
      setStep(2);
    } catch (err) {
      setErrorMsg(t(mapDistributorErrorKey(err)));
    } finally {
      setBusy('idle');
    }
  };

  const applyRange = (start: number, end: number, respectSkip = skipCompleted) => {
    if (!playlistData) return;
    setRange({ start, end });
    const [lo, hi] = [Math.min(start, end), Math.max(start, end)];
    setSelectedVideoIds(
      playlistData.videos
        .filter(
          (v) =>
            v.position >= lo &&
            v.position <= hi &&
            (!respectSkip || !completedVideoIds.has(v.videoId))
        )
        .map((v) => v.videoId)
    );
  };

  const handleToggleSkipCompleted = (nextSkip: boolean) => {
    setSkipCompleted(nextSkip);
    if (!playlistData) return;
    if (nextSkip) {
      setSelectedVideoIds((prev) => prev.filter((id) => !completedVideoIds.has(id)));
    } else {
      applyRange(range.start, range.end, false);
    }
  };

  const toggleDay = (d: ProgramDayOfWeek) =>
    setCfg((p) => ({
      ...p,
      selectedDays: p.selectedDays.includes(d)
        ? p.selectedDays.filter((x) => x !== d)
        : [...p.selectedDays, d].sort((a, b) => a - b),
    }));

  const applyDayPreset = (realDays: readonly ProgramDayOfWeek[]) => {
    const realSet = new Set(realDays);
    const matchingSlots = PROGRAM_DAYS_OF_WEEK.filter((slot) =>
      realSet.has(slotToRealDow.get(slot) ?? slot)
    );
    setCfg((p) => ({
      ...p,
      selectedDays: matchingSlots.length > 0 ? matchingSlots : [...realDays],
    }));
  };

  const handleRunDistribution = async () => {
    if (!playlistData || selectedVideos.length === 0 || cfg.selectedDays.length === 0 || busy !== 'idle') {
      return;
    }
    setErrorMsg(null);
    setBusy('distributing');
    try {
      const res = await callAiDistributeWeeklyTasks({
        studentUid,
        weekStartIso: weekDescriptor.weekStartIso,
        playlistId: playlistData.playlistId,
        playlistTitle: playlistData.title,
        videos: selectedVideos.map(
          ({ videoId, position, title, durationSeconds, durationMinutes, url }) => ({
            videoId,
            position,
            title,
            durationSeconds,
            durationMinutes,
            url,
          })
        ),
        mode: cfg.mode,
        selectedDays: cfg.selectedDays,
        maxMinutesPerDay: cfg.maxMinutesPerDay,
        maxVideosPerDay: cfg.maxVideosPerDay,
        existingDayLoadMinutes: { ...existingDayLoadMinutes },
        subjectTitle: selectedSubject?.title ?? activeStudentBook?.subjectTitle ?? null,
        useAiEnrichment: cfg.mode === 'balanced_ai',
      });
      setPreviewResult(res);
      setStep(3);
    } catch (err) {
      setErrorMsg(t(mapDistributorErrorKey(err)));
    } finally {
      setBusy('idle');
    }
  };

  const previewDraftCount = useMemo(() => {
    if (!previewResult) return 0;
    if (cfg.cardMode === 'per_video') {
      return previewResult.blocks.reduce(
        (sum, blk) => sum + Math.max(1, blk.videoIds.length || blk.videoCount),
        0
      );
    }
    return previewResult.blocks.length;
  }, [previewResult, cfg.cardMode]);

  const handleConfirmInsert = () => {
    if (!playlistData || !previewResult || previewResult.blocks.length === 0) return;

    const customNote = cfg.customCoachNote.trim();
    const effectiveSubjectId = selectedSubject?.id ?? activeStudentBook?.subjectId ?? null;
    const effectiveSubjectTitle = selectedSubject?.title ?? activeStudentBook?.subjectTitle ?? null;
    const effectiveResourceId = activeStudentBook?.resourceId ?? playlistData.playlistId;
    const videoById = new Map(playlistData.videos.map((v) => [v.videoId, v]));

    const drafts: ProgramBlockEditorDraftValue[] = [];

    if (cfg.cardMode === 'per_video') {
      for (const blk of previewResult.blocks) {
        const ids = blk.videoIds.length > 0 ? blk.videoIds : [];
        if (ids.length === 0) {
          drafts.push({
            dayOfWeek: blk.dayOfWeek,
            blockType: 'video_lesson',
            taskTypeId: 'video_lesson',
            measurementMode: 'numeric',
            weight: 1.0,
            requiresExamResultOnComplete: false,
            title: blk.title,
            levelId: meta.levelId || null,
            subjectId: effectiveSubjectId,
            subjectTitle: effectiveSubjectTitle,
            topicId: selectedTopic?.id ?? null,
            topicTitle: selectedTopic?.title ?? null,
            subtopicIds: [],
            bookId: activeStudentBook?.id ?? null,
            bookTitle: activeStudentBook?.title ?? null,
            resourceId: effectiveResourceId,
            resourceTitle: playlistData.title,
            videoId: null,
            videoUrl: blk.firstVideoUrl || null,
            channelTitle: playlistData.channelTitle || null,
            startTime: null,
            endTime: null,
            plannedMinutes: blk.plannedMinutes,
            targetQuestions: 0,
            lockedByCoach: canLockBlocks ? cfg.lockBlocks : false,
            spacedRepetitionEnabled: canLockBlocks ? cfg.enableSpacedRep : false,
            coachNote: [blk.coachNote, customNote].filter(Boolean).join('\n') || null,
          });
          continue;
        }
        const fallbackMinutes = Math.max(5, Math.round(blk.plannedMinutes / ids.length));
        ids.forEach((vid, idx) => {
          const v = videoById.get(vid);
          const vTitle = v ? `${v.position}. ${v.title}` : (blk.videoTitles[idx] ?? blk.title);
          const vMinutes = Math.min(360, Math.max(5, v?.durationMinutes ?? fallbackMinutes));
          const vUrl = v?.url ?? (vid ? `https://www.youtube.com/watch?v=${vid}` : blk.firstVideoUrl || null);
          drafts.push({
            dayOfWeek: blk.dayOfWeek,
            blockType: 'video_lesson',
            taskTypeId: 'video_lesson',
            measurementMode: 'numeric',
            weight: 1.0,
            requiresExamResultOnComplete: false,
            title: `${playlistData.channelTitle ? `${playlistData.channelTitle} • ` : ''}${vTitle}`.slice(0, 140),
            levelId: meta.levelId || null,
            subjectId: effectiveSubjectId,
            subjectTitle: effectiveSubjectTitle,
            topicId: selectedTopic?.id ?? null,
            topicTitle: selectedTopic?.title ?? null,
            subtopicIds: [],
            bookId: activeStudentBook?.id ?? null,
            bookTitle: activeStudentBook?.title ?? null,
            resourceId: effectiveResourceId,
            resourceTitle: playlistData.title,
            videoId: vid,
            videoUrl: vUrl,
            channelTitle: playlistData.channelTitle || null,
            startTime: null,
            endTime: null,
            plannedMinutes: vMinutes,
            targetQuestions: 0,
            lockedByCoach: canLockBlocks ? cfg.lockBlocks : false,
            spacedRepetitionEnabled: canLockBlocks ? cfg.enableSpacedRep : false,
            coachNote: customNote || null,
          });
        });
      }
    } else {
      for (const blk of previewResult.blocks) {
        const mergedNote = [blk.coachNote, customNote].filter(Boolean).join('\n') || null;
        drafts.push({
          dayOfWeek: blk.dayOfWeek,
          blockType: 'video_lesson',
          taskTypeId: 'video_lesson',
          measurementMode: 'numeric',
          weight: 1.0,
          requiresExamResultOnComplete: false,
          title: blk.title,
          levelId: meta.levelId || null,
          subjectId: effectiveSubjectId,
          subjectTitle: effectiveSubjectTitle,
          topicId: selectedTopic?.id ?? null,
          topicTitle: selectedTopic?.title ?? null,
          subtopicIds: [],
          bookId: activeStudentBook?.id ?? null,
          bookTitle: activeStudentBook?.title ?? null,
          resourceId: effectiveResourceId,
          resourceTitle: playlistData.title,
          videoId: blk.videoIds[0] ?? null,
          videoUrl: blk.firstVideoUrl || null,
          channelTitle: playlistData.channelTitle || null,
          startTime: null,
          endTime: null,
          plannedMinutes: blk.plannedMinutes,
          targetQuestions: 0,
          lockedByCoach: canLockBlocks ? cfg.lockBlocks : false,
          spacedRepetitionEnabled: canLockBlocks ? cfg.enableSpacedRep : false,
          coachNote: mergedNote,
        });
      }
    }

    onInsertBlocks(
      drafts,
      cfg.replaceExisting
        ? {
            replaceResourceIdOnDays: {
              resourceId: effectiveResourceId,
              days: [...cfg.selectedDays],
            },
          }
        : undefined
    );
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-[var(--bg-overlay)] p-2.5 sm:p-4 backdrop-blur-[2px]">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        className="flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-[var(--radius-xl)] border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-[var(--shadow-md)]"
      >
        <header className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <PlaySquare className="h-4 w-4 shrink-0 text-[var(--status-danger)]" aria-hidden="true" />
            <h2 id={headingId} className="truncate text-base font-semibold text-[var(--text-primary)]">
              {t('weeklyProgram.youtubeDistributor.title')}
            </h2>
            <span className="rounded-[var(--radius-sm)] bg-[var(--bg-surface-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)] tabular-nums">
              {step}/3
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy !== 'idle'}
            aria-label={t('weeklyProgram.editor.closeAria')}
            className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-5 py-4 min-w-0 flex flex-col gap-4">
          {errorMsg && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--status-danger)]/40 bg-[var(--status-danger-soft)] px-3 py-2 text-xs text-[var(--status-danger)]"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}

          {step === 1 && (
            <div className="flex flex-col gap-4">
              {/* Öğrencinin Kayıtlı YouTube Kaynakları (Kaldığı yer takipli) */}
              {studentYoutubeResources.length > 0 && (
                <div className="flex flex-col gap-2">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
                    <BookMarked className="h-3.5 w-3.5 text-[var(--status-success)]" aria-hidden="true" />
                    <span>Öğrencinin Kayıtlı YouTube Oynatma Listeleri ({studentYoutubeResources.length})</span>
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {studentYoutubeResources.map((bk) => {
                      const targetUrl = bk.playlistUrlOrId?.trim() || '';
                      return (
                        <button
                          key={bk.id}
                          type="button"
                          disabled={busy !== 'idle' || !targetUrl}
                          onClick={() => {
                            if (!targetUrl) return;
                            setPlaylistInput(targetUrl);
                            void fetchPlaylistByInput(targetUrl, bk);
                          }}
                          className="flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--status-success)]/35 bg-[var(--status-success-soft)]/35 px-3 py-2 text-left transition-colors hover:border-[var(--accent-primary)] disabled:opacity-55"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                              {bk.title}
                            </p>
                            <p className="truncate text-[11px] text-[var(--text-muted)] tabular-nums">
                              {[
                                bk.subjectTitle,
                                bk.publisher,
                                `%${bk.progressPercent} tamamlandı`,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </p>
                          </div>
                          <PlaySquare className="h-4 w-4 shrink-0 text-[var(--status-success)]" aria-hidden="true" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex flex-col gap-2">
                <label className="text-xs font-medium text-[var(--text-secondary)]">
                  {t('weeklyProgram.youtubeDistributor.urlLabel')}
                </label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    value={playlistInput}
                    onChange={(e) => setPlaylistInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && void fetchPlaylistByInput(playlistInput, null)}
                    placeholder={t('weeklyProgram.youtubeDistributor.urlPlaceholder')}
                    className={INPUT_CLS}
                  />
                  <button
                    type="button"
                    disabled={busy !== 'idle' || !playlistInput.trim()}
                    onClick={() => void fetchPlaylistByInput(playlistInput, null)}
                    className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-55"
                  >
                    {busy === 'fetching' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Video className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {busy === 'fetching'
                        ? t('weeklyProgram.youtubeDistributor.fetchingButton')
                        : t('weeklyProgram.youtubeDistributor.fetchButton')}
                    </span>
                  </button>
                </div>
              </div>

              {curatedPlaylists.length > 0 && (
                <div className="flex flex-col gap-2">
                  <p className="text-xs font-semibold text-[var(--text-primary)]">
                    {t('weeklyProgram.youtubeDistributor.curatedTitle')}
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {curatedPlaylists.map((res) => (
                      <button
                        key={res.id}
                        type="button"
                        disabled={busy !== 'idle'}
                        onClick={() => {
                          const v = res.playlistId ?? res.url;
                          setPlaylistInput(v);
                          void fetchPlaylistByInput(v, null);
                        }}
                        className="flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/60 px-3 py-2 text-left transition-colors hover:border-[var(--accent-primary)]"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-[var(--text-primary)]">
                            {res.title}
                          </p>
                          <p className="truncate text-[11px] text-[var(--text-muted)]">
                            {[
                              res.channelName,
                              res.subjectTitle,
                              res.videoCount ? `${res.videoCount} video` : null,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        </div>
                        <PlaySquare className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {step === 2 && playlistData && (
            <div className="flex flex-col gap-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/60 px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-[var(--text-primary)]">
                    {playlistData.title}
                  </p>
                  <p className="text-xs text-[var(--text-muted)] tabular-nums">
                    {playlistData.channelTitle} ·{' '}
                    {t('weeklyProgram.youtubeDistributor.playlistStats', {
                      videos: playlistData.totalVideoCount,
                      minutes: playlistData.totalDurationMinutes,
                    })}
                  </p>
                  {completedVideoIds.size > 0 && (
                    <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-[var(--status-success)]">
                      <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>
                        Kaldığı yer tespit edildi: {completedVideoIds.size} video tamamlanmış · Başlangıç #{range.start}
                      </span>
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  <ArrowLeft className="h-3 w-3" />
                  <span>{t('weeklyProgram.youtubeDistributor.changePlaylistButton')}</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[var(--text-muted)]">
                      {t('weeklyProgram.youtubeDistributor.rangeLabel')}:
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={playlistData.videos.length}
                      value={range.start}
                      onChange={(e) => applyRange(Math.max(1, Number(e.target.value) || 1), range.end)}
                      className="w-16 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2 py-1 text-xs tabular-nums"
                    />
                    <span>–</span>
                    <input
                      type="number"
                      min={1}
                      max={playlistData.videos.length}
                      value={range.end}
                      onChange={(e) =>
                        applyRange(
                          range.start,
                          Math.min(playlistData.videos.length, Number(e.target.value) || playlistData.videos.length)
                        )
                      }
                      className="w-16 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2 py-1 text-xs tabular-nums"
                    />
                  </div>
                  {completedVideoIds.size > 0 && (
                    <label className="inline-flex items-center gap-1.5 cursor-pointer text-[11px] font-medium text-[var(--text-secondary)]">
                      <input
                        type="checkbox"
                        checked={skipCompleted}
                        onChange={(e) => handleToggleSkipCompleted(e.target.checked)}
                        className="h-3.5 w-3.5 accent-[var(--accent-primary)]"
                      />
                      <span>Bitenleri atla ({completedVideoIds.size})</span>
                    </label>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                    {t('weeklyProgram.youtubeDistributor.selectedSummary', {
                      count: selectedVideos.length,
                      minutes: selectedMinutesSum,
                    })}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedVideoIds(
                        selectedVideoIds.length === playlistData.videos.length
                          ? []
                          : playlistData.videos
                              .filter((v) => !skipCompleted || !completedVideoIds.has(v.videoId))
                              .map((v) => v.videoId)
                      )
                    }
                    className="text-xs font-medium text-[var(--accent-primary)] hover:underline"
                  >
                    {selectedVideoIds.length === playlistData.videos.length
                      ? t('weeklyProgram.taskPool.clearSelection')
                      : t('weeklyProgram.carryOver.selectAll')}
                  </button>
                </div>
              </div>

              <div className="max-h-40 overflow-y-auto rounded-[var(--radius-md)] border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
                {playlistData.videos.map((v) => {
                  const isDone = completedVideoIds.has(v.videoId);
                  const isPlanned = !isDone && plannedThisWeekVideoIds.has(v.videoId);
                  return (
                    <label
                      key={v.videoId}
                      className={`flex cursor-pointer items-center justify-between gap-2 px-3 py-1.5 text-xs hover:bg-[var(--bg-surface-hover)] ${
                        isDone ? 'opacity-65' : ''
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={selectedVideoSet.has(v.videoId)}
                          onChange={() =>
                            setSelectedVideoIds((p) =>
                              p.includes(v.videoId)
                                ? p.filter((id) => id !== v.videoId)
                                : [...p, v.videoId]
                            )
                          }
                          className="h-3.5 w-3.5 shrink-0 accent-[var(--accent-primary)]"
                        />
                        <span className={`truncate text-[var(--text-primary)] ${isDone ? 'line-through' : ''}`}>
                          {v.position}. {v.title}
                        </span>
                        {isDone && (
                          <span className="shrink-0 rounded-[var(--radius-sm)] bg-[var(--status-success-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--status-success)]">
                            İzlendi
                          </span>
                        )}
                        {isPlanned && (
                          <span className="shrink-0 rounded-[var(--radius-sm)] bg-[var(--status-info-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--status-info)]">
                            Bu hafta var
                          </span>
                        )}
                      </span>
                      <span className="shrink-0 text-[11px] text-[var(--text-muted)] tabular-nums">
                        {v.durationMinutes} dk
                      </span>
                    </label>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <select
                  value={meta.levelId}
                  onChange={(e) => setMeta({ levelId: e.target.value, subjectId: '', topicId: '' })}
                  className={INPUT_CLS}
                >
                  <option value="">{t('weeklyProgram.editor.levelPlaceholder')}</option>
                  {catalog.levels.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.title}
                    </option>
                  ))}
                </select>
                <select
                  value={meta.subjectId}
                  onChange={(e) => setMeta((p) => ({ ...p, subjectId: e.target.value, topicId: '' }))}
                  disabled={!meta.levelId}
                  className={INPUT_CLS}
                >
                  <option value="">{t('weeklyProgram.editor.subjectPlaceholder')}</option>
                  {catalog.subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.title}
                    </option>
                  ))}
                </select>
                <select
                  value={meta.topicId}
                  onChange={(e) => setMeta((p) => ({ ...p, topicId: e.target.value }))}
                  disabled={!meta.subjectId}
                  className={INPUT_CLS}
                >
                  <option value="">{t('weeklyProgram.editor.topicPlaceholder')}</option>
                  {catalog.topics.map((tp) => (
                    <option key={tp.id} value={tp.id}>
                      {tp.title}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/45 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1.5">
                    {MODES.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setCfg((p) => ({ ...p, mode: m }))}
                        className={`inline-flex items-center gap-1 rounded-[var(--radius-sm)] border px-2.5 py-1 text-xs font-medium ${
                          cfg.mode === m
                            ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {m === 'balanced_ai' && <Sparkles className="h-3 w-3" aria-hidden="true" />}
                        <span>{t(`weeklyProgram.youtubeDistributor.mode.${m}`)}</span>
                      </button>
                    ))}
                  </div>

                  {/* Kart Bloklama Modu: Günlük Gruplu vs Her Video Ayrı Kart */}
                  <div className="inline-flex rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setCfg((p) => ({ ...p, cardMode: 'grouped' }))}
                      className={`rounded-[var(--radius-sm)] px-2 py-0.5 font-medium transition-colors ${
                        cfg.cardMode === 'grouped'
                          ? 'bg-[var(--accent-primary)] text-[var(--text-on-accent)]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      Günlük Gruplu
                    </button>
                    <button
                      type="button"
                      onClick={() => setCfg((p) => ({ ...p, cardMode: 'per_video' }))}
                      className={`rounded-[var(--radius-sm)] px-2 py-0.5 font-medium transition-colors ${
                        cfg.cardMode === 'per_video'
                          ? 'bg-[var(--accent-primary)] text-[var(--text-on-accent)]'
                          : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      Her Video Ayrı Kart
                    </button>
                  </div>
                </div>

                {/* Hızlı Gün Presetleri */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-[var(--text-muted)]">Hızlı Gün Seçimi:</span>
                  {DAY_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyDayPreset(preset.realDays)}
                      className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)] hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-7 gap-1">
                  {PROGRAM_DAYS_OF_WEEK.map((dow) => {
                    const active = cfg.selectedDays.includes(dow);
                    return (
                      <button
                        key={dow}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleDay(dow)}
                        className={`flex flex-col items-center rounded-[var(--radius-sm)] border py-1.5 text-[11px] transition-colors ${
                          active
                            ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--text-on-accent)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'
                        }`}
                      >
                        <span className="font-semibold">{getSlotShortLabel(dow)}</span>
                        <span className="text-[10px] opacity-80 tabular-nums">
                          {existingDayLoadMinutes[dow] ?? 0}dk
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                      {t('weeklyProgram.youtubeDistributor.maxMinutesLabel')}
                    </label>
                    <input
                      type="number"
                      min={15}
                      max={480}
                      value={cfg.maxMinutesPerDay}
                      onChange={(e) =>
                        setCfg((p) => ({
                          ...p,
                          maxMinutesPerDay: Math.min(480, Math.max(15, Number(e.target.value) || 90)),
                        }))
                      }
                      className={`${INPUT_CLS} tabular-nums`}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                      {t('weeklyProgram.youtubeDistributor.maxVideosLabel')}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={cfg.maxVideosPerDay}
                      onChange={(e) =>
                        setCfg((p) => ({
                          ...p,
                          maxVideosPerDay: Math.min(20, Math.max(1, Number(e.target.value) || 3)),
                        }))
                      }
                      className={`${INPUT_CLS} tabular-nums`}
                    />
                  </div>
                  {canLockBlocks && (
                    <div className="flex flex-col justify-center gap-1 text-xs text-[var(--text-primary)]">
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={cfg.lockBlocks}
                          onChange={(e) => setCfg((p) => ({ ...p, lockBlocks: e.target.checked }))}
                          className="h-3.5 w-3.5 accent-[var(--accent-primary)]"
                        />
                        <span>{t('weeklyProgram.editor.lockByCoachLabel')}</span>
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={cfg.enableSpacedRep}
                          onChange={(e) => setCfg((p) => ({ ...p, enableSpacedRep: e.target.checked }))}
                          className="h-3.5 w-3.5 accent-[var(--accent-primary)]"
                        />
                        <Repeat className="h-3 w-3 text-[var(--accent-primary)]" />
                        <span>{t('weeklyProgram.block.spacedRepetitionEnabledBadge')}</span>
                      </label>
                    </div>
                  )}
                </div>

                {/* Ortak Koç Notu & Eski Kaynak Temizleme */}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 pt-1 border-t border-[var(--border-subtle)]/70">
                  <div>
                    <label className="mb-1 block text-[11px] text-[var(--text-muted)]">
                      Ortak Koç Notu (opsiyonel — tüm bloklara eklenir)
                    </label>
                    <input
                      type="text"
                      maxLength={240}
                      value={cfg.customCoachNote}
                      onChange={(e) => setCfg((p) => ({ ...p, customCoachNote: e.target.value }))}
                      placeholder="Örn: Videoları 1.5x hızda not alarak izle"
                      className={INPUT_CLS}
                    />
                  </div>
                  <div className="flex items-end pb-1">
                    <label className="flex items-center gap-1.5 cursor-pointer text-xs text-[var(--text-secondary)]">
                      <input
                        type="checkbox"
                        checked={cfg.replaceExisting}
                        onChange={(e) => setCfg((p) => ({ ...p, replaceExisting: e.target.checked }))}
                        className="h-3.5 w-3.5 accent-[var(--accent-primary)]"
                      />
                      <span>Seçili günlerdeki bu kaynağa ait eski planlı videoları temizle</span>
                    </label>
                  </div>
                </div>
              </div>
            </div>
          )}

          {step === 3 && previewResult && (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                  {t('weeklyProgram.youtubeDistributor.previewSummary', {
                    blocks: previewDraftCount,
                    videos: previewResult.assignedVideoCount,
                    minutes: previewResult.assignedMinutesTotal,
                  })}
                </span>
                <div className="flex items-center gap-1.5">
                  <span className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                    {cfg.cardMode === 'per_video' ? 'Her Video Ayrı Kart' : 'Günlük Gruplu'}
                  </span>
                  {previewResult.aiEnhanced && (
                    <span className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--accent-primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent-primary)]">
                      <Sparkles className="h-3 w-3" />
                      <span>{t('weeklyProgram.youtubeDistributor.aiEnhancedBadge')}</span>
                    </span>
                  )}
                </div>
              </div>
              {previewResult.overflowVideoCount > 0 && (
                <div className="rounded-[var(--radius-md)] border border-[var(--status-warning)]/40 bg-[var(--status-warning-soft)] px-3 py-2 text-xs text-[var(--text-primary)]">
                  {t('weeklyProgram.youtubeDistributor.overflowBanner', {
                    count: previewResult.overflowVideoCount,
                    minutes: previewResult.overflowMinutesTotal,
                    startPos: previewResult.overflowStartPosition ?? 1,
                    weeks: previewResult.estimatedWeeksNeeded,
                  })}
                </div>
              )}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {previewResult.blocks.map((blk) => (
                  <div
                    key={`${blk.dayOfWeek}_${blk.videoStartPosition}`}
                    className="flex flex-col gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/60 p-3"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[var(--accent-primary)]">
                        {getSlotFullLabel(blk.dayOfWeek)}
                      </span>
                      <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                        Video {blk.videoStartPosition}–{blk.videoEndPosition} · {blk.plannedMinutes} dk
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-[var(--text-primary)]">{blk.title}</p>
                    {cfg.cardMode === 'per_video' && blk.videoTitles.length > 0 ? (
                      <ul className="flex flex-col gap-0.5 pl-3 list-disc text-[11px] text-[var(--text-secondary)]">
                        {blk.videoTitles.map((vt, i) => (
                          <li key={`${blk.dayOfWeek}_${i}`} className="truncate">
                            {vt}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="whitespace-pre-line text-[11px] text-[var(--text-secondary)]">
                        {blk.coachNote}
                      </p>
                    )}
                    {cfg.customCoachNote.trim() && (
                      <p className="text-[11px] italic text-[var(--accent-primary)]">
                        Not: {cfg.customCoachNote.trim()}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] px-5 py-3">
          <button
            type="button"
            onClick={step === 3 ? () => setStep(2) : onClose}
            disabled={busy !== 'idle'}
            className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            {step === 3 && <ArrowLeft className="h-3.5 w-3.5" />}
            <span>
              {step === 3
                ? t('weeklyProgram.youtubeDistributor.backToSettingsButton')
                : t('weeklyProgram.taskPool.cancelButton')}
            </span>
          </button>
          {step === 2 && (
            <button
              type="button"
              disabled={busy !== 'idle' || selectedVideos.length === 0 || cfg.selectedDays.length === 0}
              onClick={() => void handleRunDistribution()}
              className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-55"
            >
              {busy === 'distributing' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              <span>
                {busy === 'distributing'
                  ? t('weeklyProgram.youtubeDistributor.distributingButton')
                  : t('weeklyProgram.youtubeDistributor.previewButton')}
              </span>
            </button>
          )}
          {step === 3 && previewResult && (
            <button
              type="button"
              disabled={previewDraftCount === 0}
              onClick={handleConfirmInsert}
              className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--status-success)] px-4 text-xs font-semibold text-[var(--text-on-accent)] hover:opacity-90 disabled:opacity-55"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {t('weeklyProgram.youtubeDistributor.insertButton', { count: previewDraftCount })}
              </span>
            </button>
          )}
        </footer>
      </div>
    </div>
  );
};
