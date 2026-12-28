// FILE: src/components/program/YouTubeDistributorModal.tsx
import React, { useEffect, useId, useMemo, useState } from 'react';
import { AlertCircle, ArrowLeft, Check, Loader2, PlaySquare, Repeat, Sparkles, Video, X } from 'lucide-react';
import {
  filterSubjectsForStudentTrack, getDynamicCurriculumLevels, getDynamicCurriculumSubjects,
  getDynamicCurriculumTopics, listDynamicYoutubeResources,
} from '@/lib/services/dynamic-catalog.service';
import {
  callAiDistributeWeeklyTasks, callFetchYoutubePlaylist,
  type AiDistributeWeeklyTasksResult, type FetchYoutubePlaylistResult, type YoutubeDistributionMode,
} from '@/lib/services/functions-client.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { NormalizedCurriculumLevel, NormalizedCurriculumSubject, NormalizedCurriculumTopic } from '@/lib/utils/legacy-curriculum-normalizer';
import type { NormalizedCuratedYoutubeResource } from '@/lib/utils/legacy-youtube-tercih-normalizer';
import { PROGRAM_DAYS_OF_WEEK, type IstanbulWeekDescriptor, type ProgramDayOfWeek } from '@/lib/utils/weekly-program-calendar';
import type { ProgramBlockEditorDraftValue } from './ProgramBlockEditorModal';

export interface YouTubeDistributorModalProps {
  isOpen: boolean;
  studentUid: string;
  weekDescriptor: IstanbulWeekDescriptor;
  existingDayLoadMinutes: Readonly<Record<number, number>>;
  canLockBlocks: boolean;
  studentTrackId?: string | null;
  onClose: () => void;
  onInsertBlocks: (blocks: readonly ProgramBlockEditorDraftValue[]) => void;
}

const WEEKDAYS: readonly ProgramDayOfWeek[] = [1, 2, 3, 4, 5];
const INPUT_CLS = 'w-full min-w-0 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-focus)] focus:outline-none';
const MODES: readonly YoutubeDistributionMode[] = ['by_duration', 'by_video_count', 'balanced_ai'];

function mapDistributorErrorKey(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (msg.includes('YOUTUBE_API_KEY_MISSING')) return 'weeklyProgram.youtubeDistributor.errors.apiKeyMissing';
  if (msg.includes('PLAYLIST_NOT_FOUND')) return 'weeklyProgram.youtubeDistributor.errors.notFound';
  if (msg.includes('INVALID_YOUTUBE_PLAYLIST_URL')) return 'weeklyProgram.youtubeDistributor.errors.invalidUrl';
  if (msg.includes('PERMISSION_DENIED') || msg.includes('permission-denied')) return 'weeklyProgram.youtubeDistributor.errors.permissionDenied';
  return 'weeklyProgram.youtubeDistributor.errors.generic';
}

export const YouTubeDistributorModal: React.FC<YouTubeDistributorModalProps> = ({
  isOpen, studentUid, weekDescriptor, existingDayLoadMinutes, canLockBlocks, studentTrackId, onClose, onInsertBlocks,
}) => {
  const { t } = useI18nStore();
  const headingId = useId();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [playlistInput, setPlaylistInput] = useState('');
  const [curatedPlaylists, setCuratedPlaylists] = useState<NormalizedCuratedYoutubeResource[]>([]);
  const [playlistData, setPlaylistData] = useState<FetchYoutubePlaylistResult | null>(null);
  const [selectedVideoIds, setSelectedVideoIds] = useState<string[]>([]);
  const [range, setRange] = useState<{ start: number; end: number }>({ start: 1, end: 10 });
  const [catalog, setCatalog] = useState<{
    levels: NormalizedCurriculumLevel[]; subjects: NormalizedCurriculumSubject[]; topics: NormalizedCurriculumTopic[];
  }>({ levels: [], subjects: [], topics: [] });
  const [meta, setMeta] = useState({ levelId: '', subjectId: '', topicId: '' });
  const [cfg, setCfg] = useState<{
    mode: YoutubeDistributionMode; selectedDays: ProgramDayOfWeek[]; maxMinutesPerDay: number; maxVideosPerDay: number;
    lockBlocks: boolean; enableSpacedRep: boolean;
  }>({ mode: 'balanced_ai', selectedDays: [...WEEKDAYS], maxMinutesPerDay: 90, maxVideosPerDay: 3, lockBlocks: canLockBlocks, enableSpacedRep: false });
  const [previewResult, setPreviewResult] = useState<AiDistributeWeeklyTasksResult | null>(null);
  const [busy, setBusy] = useState<'idle' | 'fetching' | 'distributing'>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setStep(1); setPlaylistInput(''); setPlaylistData(null); setSelectedVideoIds([]); setPreviewResult(null);
    setMeta({ levelId: '', subjectId: '', topicId: '' }); setErrorMsg(null);
    setCfg({ mode: 'balanced_ai', selectedDays: [...WEEKDAYS], maxMinutesPerDay: 90, maxVideosPerDay: 3, lockBlocks: canLockBlocks, enableSpacedRep: false });
  }, [isOpen, canLockBlocks]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && busy === 'idle') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, busy, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    Promise.all([
      listDynamicYoutubeResources({ resourceType: 'youtube_playlist', limit: 24 }).catch(() => []),
      getDynamicCurriculumLevels().catch(() => []),
    ]).then(([ytList, levels]) => { if (!cancelled) { setCuratedPlaylists(ytList); setCatalog((p) => ({ ...p, levels })); } });
    return () => { cancelled = true; };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !meta.levelId) { setCatalog((p) => ({ ...p, subjects: [], topics: [] })); return; }
    let cancelled = false;
    getDynamicCurriculumSubjects(meta.levelId).then((list) => {
      if (cancelled) return;
      const filtered = studentTrackId ? filterSubjectsForStudentTrack(list, { trackId: studentTrackId }) : list;
      setCatalog((p) => ({ ...p, subjects: filtered.length > 0 ? filtered : list }));
    }).catch(() => !cancelled && setCatalog((p) => ({ ...p, subjects: [] })));
    return () => { cancelled = true; };
  }, [isOpen, meta.levelId, studentTrackId]);

  useEffect(() => {
    if (!isOpen || !meta.subjectId) { setCatalog((p) => ({ ...p, topics: [] })); return; }
    let cancelled = false;
    getDynamicCurriculumTopics(meta.subjectId, { levelId: meta.levelId || null })
      .then((topics) => !cancelled && setCatalog((p) => ({ ...p, topics })))
      .catch(() => !cancelled && setCatalog((p) => ({ ...p, topics: [] })));
    return () => { cancelled = true; };
  }, [isOpen, meta.levelId, meta.subjectId]);

  const selectedVideoSet = useMemo(() => new Set(selectedVideoIds), [selectedVideoIds]);
  const selectedSubject = useMemo(() => catalog.subjects.find((s) => s.id === meta.subjectId) ?? null, [catalog.subjects, meta.subjectId]);
  const selectedTopic = useMemo(() => catalog.topics.find((tp) => tp.id === meta.topicId) ?? null, [catalog.topics, meta.topicId]);
  const selectedVideos = useMemo(() => (playlistData?.videos ?? []).filter((v) => selectedVideoSet.has(v.videoId)), [playlistData, selectedVideoSet]);
  const selectedMinutesSum = useMemo(() => selectedVideos.reduce((s, v) => s + v.durationMinutes, 0), [selectedVideos]);

  const fetchPlaylistByInput = async (rawValue: string) => {
    const clean = rawValue.trim();
    if (!clean || busy !== 'idle') return;
    setErrorMsg(null); setBusy('fetching');
    try {
      const res = await callFetchYoutubePlaylist({ playlistUrlOrId: clean, maxVideos: 60 });
      setPlaylistData(res); setSelectedVideoIds(res.videos.map((v) => v.videoId));
      setRange({ start: 1, end: Math.max(1, res.videos.length) }); setPreviewResult(null); setStep(2);
    } catch (err) {
      setErrorMsg(t(mapDistributorErrorKey(err)));
    } finally {
      setBusy('idle');
    }
  };

  const applyRange = (start: number, end: number) => {
    if (!playlistData) return;
    setRange({ start, end });
    const [lo, hi] = [Math.min(start, end), Math.max(start, end)];
    setSelectedVideoIds(playlistData.videos.filter((v) => v.position >= lo && v.position <= hi).map((v) => v.videoId));
  };

  const toggleDay = (d: ProgramDayOfWeek) =>
    setCfg((p) => ({ ...p, selectedDays: p.selectedDays.includes(d) ? p.selectedDays.filter((x) => x !== d) : [...p.selectedDays, d].sort((a, b) => a - b) }));

  const handleRunDistribution = async () => {
    if (!playlistData || selectedVideos.length === 0 || cfg.selectedDays.length === 0 || busy !== 'idle') return;
    setErrorMsg(null); setBusy('distributing');
    try {
      const res = await callAiDistributeWeeklyTasks({
        studentUid, weekStartIso: weekDescriptor.weekStartIso, playlistId: playlistData.playlistId, playlistTitle: playlistData.title,
        videos: selectedVideos.map(({ videoId, position, title, durationSeconds, durationMinutes, url }) => ({ videoId, position, title, durationSeconds, durationMinutes, url })),
        mode: cfg.mode, selectedDays: cfg.selectedDays, maxMinutesPerDay: cfg.maxMinutesPerDay, maxVideosPerDay: cfg.maxVideosPerDay,
        existingDayLoadMinutes: { ...existingDayLoadMinutes }, subjectTitle: selectedSubject?.title ?? null, useAiEnrichment: cfg.mode === 'balanced_ai',
      });
      setPreviewResult(res); setStep(3);
    } catch (err) { setErrorMsg(t(mapDistributorErrorKey(err))); } finally { setBusy('idle'); }
  };

  const handleConfirmInsert = () => {
    if (!playlistData || !previewResult || previewResult.blocks.length === 0) return;
    onInsertBlocks(previewResult.blocks.map((blk): ProgramBlockEditorDraftValue => ({
      dayOfWeek: blk.dayOfWeek, blockType: 'video_lesson', taskTypeId: 'video_lesson', measurementMode: 'numeric', weight: 1.0,
      requiresExamResultOnComplete: false, title: blk.title, levelId: meta.levelId || null,
      subjectId: selectedSubject?.id ?? null, subjectTitle: selectedSubject?.title ?? null,
      topicId: selectedTopic?.id ?? null, topicTitle: selectedTopic?.title ?? null, subtopicIds: [],
      bookId: null, bookTitle: null, resourceId: playlistData.playlistId, resourceTitle: playlistData.title,
      startTime: null, endTime: null, plannedMinutes: blk.plannedMinutes, targetQuestions: 0,
      lockedByCoach: canLockBlocks ? cfg.lockBlocks : false, spacedRepetitionEnabled: canLockBlocks ? cfg.enableSpacedRep : false,
      coachNote: blk.coachNote,
    })));
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-[var(--bg-overlay)] p-2.5 sm:p-4 backdrop-blur-[2px]">
      <div role="dialog" aria-modal="true" aria-labelledby={headingId} className="flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-[var(--radius-xl)] border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-[var(--shadow-md)]">
        <header className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <PlaySquare className="h-4 w-4 shrink-0 text-[var(--status-danger)]" aria-hidden="true" />
            <h2 id={headingId} className="truncate text-base font-semibold text-[var(--text-primary)]">{t('weeklyProgram.youtubeDistributor.title')}</h2>
            <span className="rounded-[var(--radius-sm)] bg-[var(--bg-surface-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-muted)] tabular-nums">{step}/3</span>
          </div>
          <button type="button" onClick={onClose} disabled={busy !== 'idle'} aria-label={t('weeklyProgram.editor.closeAria')} className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"><X className="h-4 w-4" aria-hidden="true" /></button>
        </header>

        <div className="flex-1 overflow-y-auto px-5 py-4 min-w-0 flex flex-col gap-4">
          {errorMsg && (
            <div role="alert" className="flex items-center gap-2 rounded-[var(--radius-md)] border border-[var(--status-danger)]/40 bg-[var(--status-danger-soft)] px-3 py-2 text-xs text-[var(--status-danger)]">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" /><span>{errorMsg}</span>
            </div>
          )}

          {step === 1 && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <label className="text-xs font-medium text-[var(--text-secondary)]">{t('weeklyProgram.youtubeDistributor.urlLabel')}</label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input type="text" value={playlistInput} onChange={(e) => setPlaylistInput(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void fetchPlaylistByInput(playlistInput)} placeholder={t('weeklyProgram.youtubeDistributor.urlPlaceholder')} className={INPUT_CLS} />
                  <button type="button" disabled={busy !== 'idle' || !playlistInput.trim()} onClick={() => void fetchPlaylistByInput(playlistInput)} className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-55">
                    {busy === 'fetching' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Video className="h-3.5 w-3.5" />}
                    <span>{busy === 'fetching' ? t('weeklyProgram.youtubeDistributor.fetchingButton') : t('weeklyProgram.youtubeDistributor.fetchButton')}</span>
                  </button>
                </div>
              </div>
              {curatedPlaylists.length > 0 && (
                <div className="flex flex-col gap-2">
                  <p className="text-xs font-semibold text-[var(--text-primary)]">{t('weeklyProgram.youtubeDistributor.curatedTitle')}</p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {curatedPlaylists.map((res) => (
                      <button key={res.id} type="button" disabled={busy !== 'idle'} onClick={() => { const v = res.playlistId ?? res.url; setPlaylistInput(v); void fetchPlaylistByInput(v); }} className="flex items-center justify-between gap-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/60 px-3 py-2 text-left transition-colors hover:border-[var(--accent-primary)]">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-[var(--text-primary)]">{res.title}</p>
                          <p className="truncate text-[11px] text-[var(--text-muted)]">{[res.channelName, res.subjectTitle, res.videoCount ? `${res.videoCount} video` : null].filter(Boolean).join(' · ')}</p>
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
                  <p className="truncate text-sm font-semibold text-[var(--text-primary)]">{playlistData.title}</p>
                  <p className="text-xs text-[var(--text-muted)] tabular-nums">{playlistData.channelTitle} · {t('weeklyProgram.youtubeDistributor.playlistStats', { videos: playlistData.totalVideoCount, minutes: playlistData.totalDurationMinutes })}</p>
                </div>
                <button type="button" onClick={() => setStep(1)} className="inline-flex h-7 items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"><ArrowLeft className="h-3 w-3" /><span>{t('weeklyProgram.youtubeDistributor.changePlaylistButton')}</span></button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-1.5">
                  <span className="text-[var(--text-muted)]">{t('weeklyProgram.youtubeDistributor.rangeLabel')}:</span>
                  <input type="number" min={1} max={playlistData.videos.length} value={range.start} onChange={(e) => applyRange(Math.max(1, Number(e.target.value) || 1), range.end)} className="w-16 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2 py-1 text-xs tabular-nums" />
                  <span>–</span>
                  <input type="number" min={1} max={playlistData.videos.length} value={range.end} onChange={(e) => applyRange(range.start, Math.min(playlistData.videos.length, Number(e.target.value) || playlistData.videos.length))} className="w-16 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2 py-1 text-xs tabular-nums" />
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-[var(--text-muted)] tabular-nums">{t('weeklyProgram.youtubeDistributor.selectedSummary', { count: selectedVideos.length, minutes: selectedMinutesSum })}</span>
                  <button type="button" onClick={() => setSelectedVideoIds(selectedVideoIds.length === playlistData.videos.length ? [] : playlistData.videos.map((v) => v.videoId))} className="text-xs font-medium text-[var(--accent-primary)] hover:underline">{selectedVideoIds.length === playlistData.videos.length ? t('weeklyProgram.taskPool.clearSelection') : t('weeklyProgram.carryOver.selectAll')}</button>
                </div>
              </div>

              <div className="max-h-40 overflow-y-auto rounded-[var(--radius-md)] border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
                {playlistData.videos.map((v) => (
                  <label key={v.videoId} className="flex cursor-pointer items-center justify-between gap-2 px-3 py-1.5 text-xs hover:bg-[var(--bg-surface-hover)]">
                    <span className="flex items-center gap-2 min-w-0">
                      <input type="checkbox" checked={selectedVideoSet.has(v.videoId)} onChange={() => setSelectedVideoIds((p) => (p.includes(v.videoId) ? p.filter((id) => id !== v.videoId) : [...p, v.videoId]))} className="h-3.5 w-3.5 shrink-0 accent-[var(--accent-primary)]" />
                      <span className="truncate text-[var(--text-primary)]">{v.position}. {v.title}</span>
                    </span>
                    <span className="shrink-0 text-[11px] text-[var(--text-muted)] tabular-nums">{v.durationMinutes} dk</span>
                  </label>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <select value={meta.levelId} onChange={(e) => setMeta({ levelId: e.target.value, subjectId: '', topicId: '' })} className={INPUT_CLS}><option value="">{t('weeklyProgram.editor.levelPlaceholder')}</option>{catalog.levels.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}</select>
                <select value={meta.subjectId} onChange={(e) => setMeta((p) => ({ ...p, subjectId: e.target.value, topicId: '' }))} disabled={!meta.levelId} className={INPUT_CLS}><option value="">{t('weeklyProgram.editor.subjectPlaceholder')}</option>{catalog.subjects.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}</select>
                <select value={meta.topicId} onChange={(e) => setMeta((p) => ({ ...p, topicId: e.target.value }))} disabled={!meta.subjectId} className={INPUT_CLS}><option value="">{t('weeklyProgram.editor.topicPlaceholder')}</option>{catalog.topics.map((tp) => <option key={tp.id} value={tp.id}>{tp.title}</option>)}</select>
              </div>

              <div className="flex flex-col gap-2.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/45 p-3">
                <div className="flex flex-wrap gap-1.5">
                  {MODES.map((m) => (
                    <button key={m} type="button" onClick={() => setCfg((p) => ({ ...p, mode: m }))} className={`inline-flex items-center gap-1 rounded-[var(--radius-sm)] border px-2.5 py-1 text-xs font-medium ${cfg.mode === m ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]' : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'}`}>
                      {m === 'balanced_ai' && <Sparkles className="h-3 w-3" aria-hidden="true" />}<span>{t(`weeklyProgram.youtubeDistributor.mode.${m}`)}</span>
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-7 gap-1">
                  {PROGRAM_DAYS_OF_WEEK.map((dow) => {
                    const active = cfg.selectedDays.includes(dow);
                    return (
                      <button key={dow} type="button" aria-pressed={active} onClick={() => toggleDay(dow)} className={`flex flex-col items-center rounded-[var(--radius-sm)] border py-1.5 text-[11px] transition-colors ${active ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--text-on-accent)]' : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'}`}>
                        <span className="font-semibold">{t(`weeklyProgram.daysShort.${dow}`)}</span>
                        <span className="text-[10px] opacity-80 tabular-nums">{existingDayLoadMinutes[dow] ?? 0}dk</span>
                      </button>
                    );
                  })}
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <div><label className="mb-1 block text-[11px] text-[var(--text-muted)]">{t('weeklyProgram.youtubeDistributor.maxMinutesLabel')}</label><input type="number" min={15} max={480} value={cfg.maxMinutesPerDay} onChange={(e) => setCfg((p) => ({ ...p, maxMinutesPerDay: Math.min(480, Math.max(15, Number(e.target.value) || 90)) }))} className={`${INPUT_CLS} tabular-nums`} /></div>
                  <div><label className="mb-1 block text-[11px] text-[var(--text-muted)]">{t('weeklyProgram.youtubeDistributor.maxVideosLabel')}</label><input type="number" min={1} max={20} value={cfg.maxVideosPerDay} onChange={(e) => setCfg((p) => ({ ...p, maxVideosPerDay: Math.min(20, Math.max(1, Number(e.target.value) || 3)) }))} className={`${INPUT_CLS} tabular-nums`} /></div>
                  {canLockBlocks && (
                    <div className="flex flex-col justify-center gap-1 text-xs text-[var(--text-primary)]">
                      <label className="flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={cfg.lockBlocks} onChange={(e) => setCfg((p) => ({ ...p, lockBlocks: e.target.checked }))} className="h-3.5 w-3.5 accent-[var(--accent-primary)]" /><span>{t('weeklyProgram.editor.lockByCoachLabel')}</span></label>
                      <label className="flex items-center gap-1.5 cursor-pointer"><input type="checkbox" checked={cfg.enableSpacedRep} onChange={(e) => setCfg((p) => ({ ...p, enableSpacedRep: e.target.checked }))} className="h-3.5 w-3.5 accent-[var(--accent-primary)]" /><Repeat className="h-3 w-3 text-[var(--accent-primary)]" /><span>{t('weeklyProgram.block.spacedRepetitionEnabledBadge')}</span></label>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {step === 3 && previewResult && (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[var(--text-primary)] tabular-nums">{t('weeklyProgram.youtubeDistributor.previewSummary', { blocks: previewResult.blocks.length, videos: previewResult.assignedVideoCount, minutes: previewResult.assignedMinutesTotal })}</span>
                {previewResult.aiEnhanced && <span className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] bg-[var(--accent-primary-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent-primary)]"><Sparkles className="h-3 w-3" /><span>{t('weeklyProgram.youtubeDistributor.aiEnhancedBadge')}</span></span>}
              </div>
              {previewResult.overflowVideoCount > 0 && (
                <div className="rounded-[var(--radius-md)] border border-[var(--status-warning)]/40 bg-[var(--status-warning-soft)] px-3 py-2 text-xs text-[var(--text-primary)]">{t('weeklyProgram.youtubeDistributor.overflowBanner', { count: previewResult.overflowVideoCount, minutes: previewResult.overflowMinutesTotal, startPos: previewResult.overflowStartPosition ?? 1, weeks: previewResult.estimatedWeeksNeeded })}</div>
              )}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {previewResult.blocks.map((blk) => (
                  <div key={`${blk.dayOfWeek}_${blk.videoStartPosition}`} className="flex flex-col gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/60 p-3">
                    <div className="flex items-center justify-between gap-2 text-xs"><span className="font-semibold text-[var(--accent-primary)]">{t(`weeklyProgram.days.${blk.dayOfWeek}`)}</span><span className="text-[11px] text-[var(--text-muted)] tabular-nums">Video {blk.videoStartPosition}–{blk.videoEndPosition} · {blk.plannedMinutes} dk</span></div>
                    <p className="text-xs font-semibold text-[var(--text-primary)]">{blk.title}</p>
                    <p className="whitespace-pre-line text-[11px] text-[var(--text-secondary)]">{blk.coachNote}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] px-5 py-3">
          <button type="button" onClick={step === 3 ? () => setStep(2) : onClose} disabled={busy !== 'idle'} className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]">{step === 3 && <ArrowLeft className="h-3.5 w-3.5" />}<span>{step === 3 ? t('weeklyProgram.youtubeDistributor.backToSettingsButton') : t('weeklyProgram.taskPool.cancelButton')}</span></button>
          {step === 2 && <button type="button" disabled={busy !== 'idle' || selectedVideos.length === 0 || cfg.selectedDays.length === 0} onClick={() => void handleRunDistribution()} className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)] disabled:opacity-55">{busy === 'distributing' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}<span>{busy === 'distributing' ? t('weeklyProgram.youtubeDistributor.distributingButton') : t('weeklyProgram.youtubeDistributor.previewButton')}</span></button>}
          {step === 3 && previewResult && <button type="button" disabled={previewResult.blocks.length === 0} onClick={handleConfirmInsert} className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--status-success)] px-4 text-xs font-semibold text-[var(--text-on-accent)] hover:opacity-90 disabled:opacity-55"><Check className="h-3.5 w-3.5" aria-hidden="true" /><span>{t('weeklyProgram.youtubeDistributor.insertButton', { count: previewResult.blocks.length })}</span></button>}
        </footer>
      </div>
    </div>
  );
};
