// FILE: src/components/program/TaskPoolModal.tsx
import React, { useEffect, useId, useMemo, useState } from 'react';
import { BookMarked, BookOpen, Check, Layers, Loader2, Minus, PlayCircle, Plus, Repeat, Search, Sparkles, X } from 'lucide-react';
import { ResponsiveTabs, type ResponsiveTabItem } from '@/components/ui/ResponsiveTabs';
import {
  filterSubjectsForStudentTrack, getDynamicCurriculumLevels, getDynamicCurriculumSubjects,
  getDynamicCurriculumTopics, listDynamicYoutubeResources,
} from '@/lib/services/dynamic-catalog.service';
import type { StudentActiveBookOption } from '@/lib/services/weekly-program.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { NormalizedCurriculumLevel, NormalizedCurriculumSubject, NormalizedCurriculumTopic } from '@/lib/utils/legacy-curriculum-normalizer';
import type { NormalizedCuratedYoutubeResource } from '@/lib/utils/legacy-youtube-tercih-normalizer';
import { DEFAULT_PROGRAM_TASK_TYPES, type DynamicProgramTaskTypeConfig, type ExtendedWeeklyProgramBlock } from '@/lib/utils/program-calculations';
import { PROGRAM_DAYS_OF_WEEK, type ProgramDayOfWeek } from '@/lib/utils/weekly-program-calendar';
import type { ProgramBlockType } from '@/lib/utils/weekly-program-engine';
import type { ProgramBlockEditorDraftValue } from './ProgramBlockEditorModal';

export interface TaskPoolModalProps {
  isOpen: boolean; defaultDayOfWeek: ProgramDayOfWeek;
  existingWeekBlocks: readonly ExtendedWeeklyProgramBlock[];
  availableTaskTypes: readonly DynamicProgramTaskTypeConfig[];
  studentActiveBooks: readonly StudentActiveBookOption[];
  studentTrackId?: string | null; canLockBlocks: boolean;
  onClose: () => void; onInsertBlocks: (blocks: readonly ProgramBlockEditorDraftValue[]) => void;
}

type PoolTabId = 'curriculum' | 'books_resources' | 'quick_routines';
interface StagedPoolItem {
  key: string; routineId?: string; title: string; blockType: ProgramBlockType; taskTypeId: string;
  levelId: string | null; subjectId: string | null; subjectTitle: string | null;
  topicId: string | null; topicTitle: string | null; subtopicIds: string[];
  bookId: string | null; bookTitle: string | null; resourceId: string | null; resourceTitle: string | null;
  suggestedMinutes: number | null; suggestedQuestions: number | null;
}

const VALID_TYPES = new Set<string>(['study', 'question_practice', 'mock_exam', 'video_lesson', 'book_reading', 'revision', 'private_lesson', 'break']);
const WEEKDAYS: readonly ProgramDayOfWeek[] = [1, 2, 3, 4, 5];
const INPUT_CLS = 'w-full min-w-0 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-focus)] focus:outline-none';
const CARD_ACTIVE = 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]';
const CARD_IDLE = 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/60 hover:border-[var(--border-strong)]';
const EMPTY_CLS = 'rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] py-6 text-center text-xs text-[var(--text-muted)]';

const toBlockType = (id: string): ProgramBlockType => (VALID_TYPES.has(id) ? (id as ProgramBlockType) : 'study');
const makeStaged = (partial: Pick<StagedPoolItem, 'key' | 'title' | 'blockType' | 'taskTypeId'> & Partial<StagedPoolItem>): StagedPoolItem => ({
  levelId: null, subjectId: null, subjectTitle: null, topicId: null, topicTitle: null, subtopicIds: [],
  bookId: null, bookTitle: null, resourceId: null, resourceTitle: null, suggestedMinutes: null, suggestedQuestions: null, ...partial,
});
function routineDefaults(cfg: DynamicProgramTaskTypeConfig): { minutes: number; questions: number } {
  if (cfg.id === 'mock_exam' || cfg.requiresExamResultOnComplete) return { minutes: 135, questions: 0 };
  if (cfg.id === 'question_practice' || cfg.numericUnit === 'questions') return { minutes: 60, questions: 40 };
  if (cfg.id === 'study') return { minutes: 50, questions: 0 };
  if (cfg.id === 'book_reading' || cfg.id === 'revision') return { minutes: 30, questions: 0 };
  return { minutes: 45, questions: cfg.measurementMode === 'numeric' ? 25 : 0 };
}

const PoolSelectableRow: React.FC<{ title: string; subtitle: string; checked: boolean; onToggle: () => void }> = ({
  title, subtitle, checked, onToggle,
}) => (
  <button type="button" aria-pressed={checked} onClick={onToggle} className={`flex items-center justify-between gap-2 rounded-[var(--radius-md)] border px-3 py-2 text-left transition-colors ${checked ? CARD_ACTIVE : CARD_IDLE}`}>
    <div className="min-w-0">
      <p className="truncate text-xs font-medium text-[var(--text-primary)]">{title}</p>
      <p className="truncate text-[11px] text-[var(--text-muted)] tabular-nums">{subtitle}</p>
    </div>
    <span className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border ${checked ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--text-on-accent)]' : 'border-[var(--border-strong)] text-transparent'}`}>
      <Check className="h-3 w-3" aria-hidden="true" />
    </span>
  </button>
);

export const TaskPoolModal: React.FC<TaskPoolModalProps> = ({
  isOpen, defaultDayOfWeek, existingWeekBlocks, availableTaskTypes, studentActiveBooks,
  studentTrackId, canLockBlocks, onClose, onInsertBlocks,
}) => {
  const { t } = useI18nStore();
  const headingId = useId();
  const [activeTab, setActiveTab] = useState<PoolTabId>('curriculum');
  const [levels, setLevels] = useState<NormalizedCurriculumLevel[]>([]);
  const [subjects, setSubjects] = useState<NormalizedCurriculumSubject[]>([]);
  const [topics, setTopics] = useState<NormalizedCurriculumTopic[]>([]);
  const [resources, setResources] = useState<NormalizedCuratedYoutubeResource[]>([]);
  const [selectedLevelId, setSelectedLevelId] = useState('');
  const [selectedSubjectId, setSelectedSubjectId] = useState('');
  const [showAllTrackSubjects, setShowAllTrackSubjects] = useState(false);
  const [topicQuery, setTopicQuery] = useState('');
  const [resourceQuery, setResourceQuery] = useState('');
  const [loading, setLoading] = useState({ topics: false, resources: false });
  const [stagedItems, setStagedItems] = useState<StagedPoolItem[]>([]);
  const [routineSeq, setRoutineSeq] = useState(1);
  const [taskTypeOverride, setTaskTypeOverride] = useState<string>('auto');
  const [defaultMinutes, setDefaultMinutes] = useState(45);
  const [defaultQuestions, setDefaultQuestions] = useState(30);
  const [lockBlocks, setLockBlocks] = useState(canLockBlocks);
  const [enableSpacedRep, setEnableSpacedRep] = useState(false);
  const [distributionMode, setDistributionMode] = useState<'single_day' | 'spread_balanced'>('single_day');
  const [singleDay, setSingleDay] = useState<ProgramDayOfWeek>(defaultDayOfWeek);
  const [selectedDays, setSelectedDays] = useState<ProgramDayOfWeek[]>([...WEEKDAYS]);

  const taskTypeList = useMemo(() => (availableTaskTypes.length > 0 ? availableTaskTypes : Object.values(DEFAULT_PROGRAM_TASK_TYPES)), [availableTaskTypes]);
  const taskTypeById = useMemo(() => new Map(taskTypeList.map((c) => [c.id, c])), [taskTypeList]);
  const routineTaskTypes = useMemo(() => taskTypeList.filter((c) => c.countsTowardStreak !== false), [taskTypeList]);

  useEffect(() => {
    if (!isOpen) return;
    setStagedItems([]); setTopicQuery(''); setResourceQuery(''); setTaskTypeOverride('auto');
    setDefaultMinutes(45); setDefaultQuestions(30); setLockBlocks(canLockBlocks); setEnableSpacedRep(false);
    setDistributionMode('single_day'); setSingleDay(defaultDayOfWeek); setSelectedDays([...WEEKDAYS]);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, defaultDayOfWeek, canLockBlocks, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    getDynamicCurriculumLevels().then((list) => {
      if (cancelled) return;
      setLevels(list);
      setSelectedLevelId((p) => (p && list.some((l) => l.id === p) ? p : (list[0]?.id ?? '')));
    }).catch(() => !cancelled && setLevels([]));
    return () => { cancelled = true; };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !selectedLevelId) { setSubjects([]); setSelectedSubjectId(''); return; }
    let cancelled = false;
    getDynamicCurriculumSubjects(selectedLevelId).then((list) => {
      if (cancelled) return;
      const visible = studentTrackId && !showAllTrackSubjects ? filterSubjectsForStudentTrack(list, { trackId: studentTrackId }) : list;
      const finalList = visible.length > 0 ? visible : list;
      setSubjects(finalList);
      setSelectedSubjectId((p) => (p && finalList.some((s) => s.id === p) ? p : (finalList[0]?.id ?? '')));
    }).catch(() => !cancelled && setSubjects([]));
    return () => { cancelled = true; };
  }, [isOpen, selectedLevelId, studentTrackId, showAllTrackSubjects]);

  useEffect(() => {
    if (!isOpen || !selectedSubjectId) { setTopics([]); return; }
    let cancelled = false;
    setLoading((p) => ({ ...p, topics: true }));
    getDynamicCurriculumTopics(selectedSubjectId, { levelId: selectedLevelId || null })
      .then((list) => !cancelled && setTopics(list)).catch(() => !cancelled && setTopics([]))
      .finally(() => !cancelled && setLoading((p) => ({ ...p, topics: false })));
    return () => { cancelled = true; };
  }, [isOpen, selectedLevelId, selectedSubjectId]);

  useEffect(() => {
    if (!isOpen || activeTab !== 'books_resources') return;
    let cancelled = false;
    setLoading((p) => ({ ...p, resources: true }));
    listDynamicYoutubeResources({ queryText: resourceQuery.trim() || null, limit: 40 })
      .then((list) => !cancelled && setResources(list)).catch(() => !cancelled && setResources([]))
      .finally(() => !cancelled && setLoading((p) => ({ ...p, resources: false })));
    return () => { cancelled = true; };
  }, [isOpen, activeTab, resourceQuery]);

  const stagedKeys = useMemo(() => new Set(stagedItems.map((i) => i.key)), [stagedItems]);
  const selectedSubject = useMemo(() => subjects.find((s) => s.id === selectedSubjectId) ?? null, [subjects, selectedSubjectId]);
  const filteredTopics = useMemo(() => {
    const q = topicQuery.trim().toLocaleLowerCase('tr-TR');
    return !q ? topics : topics.filter((tp) => tp.title.toLocaleLowerCase('tr-TR').includes(q) || tp.subtopics.some((st) => st.title.toLocaleLowerCase('tr-TR').includes(q)));
  }, [topics, topicQuery]);

  const tabs = useMemo<ResponsiveTabItem<PoolTabId>[]>(() => [
    { id: 'curriculum', label: t('weeklyProgram.taskPool.tabCurriculum') },
    { id: 'books_resources', label: t('weeklyProgram.taskPool.tabBooksResources'), badge: studentActiveBooks.length > 0 ? studentActiveBooks.length : undefined },
    { id: 'quick_routines', label: t('weeklyProgram.taskPool.tabQuickRoutines') },
  ], [t, studentActiveBooks.length]);

  const toggleUnique = (item: StagedPoolItem) => setStagedItems((prev) => (prev.some((x) => x.key === item.key) ? prev.filter((x) => x.key !== item.key) : [...prev, item]));
  const addRoutine = (cfg: DynamicProgramTaskTypeConfig) => {
    const d = routineDefaults(cfg);
    const seq = routineSeq;
    setRoutineSeq((n) => n + 1);
    setStagedItems((prev) => [...prev, makeStaged({ key: `routine:${cfg.id}:${seq}`, routineId: cfg.id, title: cfg.labelTr, blockType: toBlockType(cfg.id), taskTypeId: cfg.id, suggestedMinutes: d.minutes, suggestedQuestions: d.questions })]);
  };
  const removeLastRoutine = (cfgId: string) => setStagedItems((prev) => {
    const revIdx = [...prev].reverse().findIndex((i) => i.routineId === cfgId);
    return revIdx === -1 ? prev : prev.filter((_, i) => i !== prev.length - 1 - revIdx);
  });
  const toggleSpreadDay = (d: ProgramDayOfWeek) => setSelectedDays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort((a, b) => a - b)));

  const estimatedTotalMinutes = useMemo(() => stagedItems.reduce((sum, i) => sum + (i.suggestedMinutes ?? defaultMinutes), 0), [stagedItems, defaultMinutes]);
  if (!isOpen) return null;
  const canInsert = stagedItems.length > 0 && (distributionMode === 'single_day' || selectedDays.length > 0);

  const handleConfirmInsert = () => {
    if (!canInsert) return;
    const dayLoads = new Map<ProgramDayOfWeek, number>(PROGRAM_DAYS_OF_WEEK.map((d) => [d, 0]));
    for (const blk of existingWeekBlocks) {
      if (blk.blockType !== 'break' && blk.status !== 'carried_over') dayLoads.set(blk.dayOfWeek, (dayLoads.get(blk.dayOfWeek) ?? 0) + Math.max(0, blk.plannedMinutes));
    }
    const spreadPool = [...selectedDays].sort((a, b) => a - b);
    const drafts: ProgramBlockEditorDraftValue[] = stagedItems.map((item) => {
      const cfg = taskTypeById.get(taskTypeOverride === 'auto' ? item.taskTypeId : taskTypeOverride) ?? DEFAULT_PROGRAM_TASK_TYPES[item.blockType] ?? DEFAULT_PROGRAM_TASK_TYPES.study;
      const blockType = toBlockType(cfg.id);
      const isBreak = blockType === 'break';
      const plannedMinutes = Math.min(360, Math.max(5, Math.trunc(item.suggestedMinutes ?? defaultMinutes)));
      const targetQuestions = isBreak || cfg.measurementMode === 'boolean' ? 0 : Math.min(500, Math.max(0, Math.trunc(item.suggestedQuestions ?? defaultQuestions)));
      const targetDay = distributionMode === 'spread_balanced' && spreadPool.length > 0
        ? spreadPool.reduce((best, cand) => ((dayLoads.get(cand) ?? 0) < (dayLoads.get(best) ?? 0) ? cand : best), spreadPool[0])
        : singleDay;
      dayLoads.set(targetDay, (dayLoads.get(targetDay) ?? 0) + plannedMinutes);
      return {
        dayOfWeek: targetDay, blockType, taskTypeId: cfg.id, measurementMode: cfg.measurementMode, weight: isBreak ? 0 : cfg.defaultWeight,
        requiresExamResultOnComplete: !isBreak && cfg.requiresExamResultOnComplete, title: item.title, levelId: item.levelId,
        subjectId: item.subjectId, subjectTitle: item.subjectTitle, topicId: item.topicId, topicTitle: item.topicTitle,
        subtopicIds: item.subtopicIds, bookId: item.bookId, bookTitle: item.bookTitle, resourceId: item.resourceId, resourceTitle: item.resourceTitle,
        startTime: null, endTime: null, plannedMinutes, targetQuestions, lockedByCoach: canLockBlocks ? lockBlocks : false,
        spacedRepetitionEnabled: canLockBlocks && !isBreak ? enableSpacedRep : false, coachNote: null,
      };
    });
    onInsertBlocks(drafts);
  };

  return (
    <div className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-[var(--bg-overlay)] p-2.5 sm:p-4 backdrop-blur-[2px]">
      <div role="dialog" aria-modal="true" aria-labelledby={headingId} className="flex max-h-[92dvh] w-full max-w-4xl flex-col overflow-hidden rounded-[var(--radius-xl)] border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-[var(--shadow-md)]">
        <header className="flex items-center justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <Layers className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
            <h2 id={headingId} className="truncate text-base font-semibold text-[var(--text-primary)]">{t('weeklyProgram.taskPool.title')}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label={t('weeklyProgram.editor.closeAria')} className="inline-flex h-8 w-8 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"><X className="h-4 w-4" aria-hidden="true" /></button>
        </header>
        <div className="border-b border-[var(--border-subtle)] px-5 py-2.5">
          <ResponsiveTabs tabs={tabs} activeTab={activeTab} onChange={setActiveTab} ariaLabel={t('weeklyProgram.taskPool.title')} variant="pills" mobileMode="scroll" size="sm" idPrefix="wp-task-pool" />
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-3.5 min-w-0">
          {activeTab === 'curriculum' && (
            <div className="flex flex-col gap-3 min-w-0">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <select value={selectedLevelId} onChange={(e) => setSelectedLevelId(e.target.value)} className={INPUT_CLS}>{levels.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}</select>
                <select value={selectedSubjectId} onChange={(e) => setSelectedSubjectId(e.target.value)} className={INPUT_CLS}>{subjects.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}</select>
                <div className="relative min-w-0"><Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" /><input type="text" value={topicQuery} onChange={(e) => setTopicQuery(e.target.value)} placeholder={t('weeklyProgram.taskPool.searchPlaceholder')} className={`${INPUT_CLS} pl-8`} /></div>
              </div>
              {studentTrackId && <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer self-start"><input type="checkbox" checked={showAllTrackSubjects} onChange={(e) => setShowAllTrackSubjects(e.target.checked)} className="h-3.5 w-3.5 accent-[var(--accent-primary)]" /><span>{t('weeklyProgram.taskPool.allTrackSubjectsToggle')}</span></label>}
              {loading.topics ? <div className="flex items-center justify-center py-8 text-xs text-[var(--text-muted)] gap-2"><Loader2 className="h-4 w-4 animate-spin" /><span>{t('weeklyProgram.board.loadingAria')}</span></div> : filteredTopics.length === 0 ? <p className={EMPTY_CLS}>{t('weeklyProgram.taskPool.emptyTopics')}</p> : (
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {filteredTopics.map((tp) => <PoolSelectableRow key={tp.id} title={tp.title} subtitle={`${tp.estimatedMinutes ?? defaultMinutes} dk${tp.subtopics.length > 0 ? ` · ${tp.subtopics.length} alt konu` : ''}`} checked={stagedKeys.has(`topic:${tp.id}`)} onToggle={() => toggleUnique(makeStaged({ key: `topic:${tp.id}`, title: selectedSubject ? `${selectedSubject.title} • ${tp.title}` : tp.title, blockType: 'study', taskTypeId: 'study', levelId: selectedLevelId || null, subjectId: selectedSubject?.id ?? null, subjectTitle: selectedSubject?.title ?? null, topicId: tp.id, topicTitle: tp.title, suggestedMinutes: tp.estimatedMinutes }))} />)}
                </div>
              )}
            </div>
          )}
          {activeTab === 'books_resources' && (
            <div className="flex flex-col gap-4 min-w-0">
              <div>
                <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]"><BookMarked className="h-3.5 w-3.5 text-[var(--accent-warm)]" /><span>{t('weeklyProgram.taskPool.booksSectionTitle')}</span></h3>
                {studentActiveBooks.length === 0 ? <p className={EMPTY_CLS}>{t('weeklyProgram.taskPool.emptyBooks')}</p> : (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {studentActiveBooks.map((bk) => <PoolSelectableRow key={bk.id} title={bk.title} subtitle={[bk.subjectTitle, bk.publisher, typeof bk.progressPercent === 'number' ? `%${Math.round(bk.progressPercent)}` : null].filter(Boolean).join(' · ')} checked={stagedKeys.has(`book:${bk.id}`)} onToggle={() => toggleUnique(makeStaged({ key: `book:${bk.id}`, title: bk.subjectTitle ? `${bk.subjectTitle} • ${bk.title}` : bk.title, blockType: 'question_practice', taskTypeId: 'question_practice', subjectId: bk.subjectId, subjectTitle: bk.subjectTitle, bookId: bk.id, bookTitle: bk.title }))} />)}
                  </div>
                )}
              </div>
              <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]"><PlayCircle className="h-3.5 w-3.5 text-[var(--status-info)]" /><span>{t('weeklyProgram.taskPool.youtubeSectionTitle')}</span></h3>
                  <div className="relative w-full sm:w-64"><Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[var(--text-muted)]" /><input type="text" value={resourceQuery} onChange={(e) => setResourceQuery(e.target.value)} placeholder={t('weeklyProgram.taskPool.searchPlaceholder')} className={`${INPUT_CLS} pl-8`} /></div>
                </div>
                {loading.resources ? <div className="flex items-center justify-center py-6 text-xs text-[var(--text-muted)] gap-2"><Loader2 className="h-4 w-4 animate-spin" /><span>{t('weeklyProgram.board.loadingAria')}</span></div> : resources.length === 0 ? <p className={EMPTY_CLS}>{t('weeklyProgram.taskPool.emptyResources')}</p> : (
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {resources.map((res) => { const full = `${res.channelName} — ${res.title}`; return <PoolSelectableRow key={res.id} title={res.title} subtitle={[res.channelName, res.subjectTitle, res.videoCount ? `${res.videoCount} video` : null].filter(Boolean).join(' · ')} checked={stagedKeys.has(`yt:${res.id}`)} onToggle={() => toggleUnique(makeStaged({ key: `yt:${res.id}`, title: full, blockType: 'video_lesson', taskTypeId: 'video_lesson', subjectId: res.subjectId, subjectTitle: res.subjectTitle, resourceId: res.id, resourceTitle: full, suggestedMinutes: 45, suggestedQuestions: 0 }))} />; })}
                  </div>
                )}
              </div>
            </div>
          )}
          {activeTab === 'quick_routines' && (
            <div className="flex flex-col gap-3 min-w-0">
              <p className="text-xs text-[var(--text-muted)]">{t('weeklyProgram.taskPool.routinesHint')}</p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {routineTaskTypes.map((cfg) => {
                  const def = routineDefaults(cfg);
                  const count = stagedItems.filter((i) => i.routineId === cfg.id).length;
                  return (
                    <div key={cfg.id} className={`flex items-center justify-between gap-2 rounded-[var(--radius-md)] border px-3 py-2.5 ${count > 0 ? CARD_ACTIVE : CARD_IDLE}`}>
                      <div className="min-w-0">
                        <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">{cfg.requiresExamResultOnComplete ? <Sparkles className="h-3.5 w-3.5 text-[var(--accent-warm)] shrink-0" /> : <BookOpen className="h-3.5 w-3.5 text-[var(--accent-primary)] shrink-0" />}<span className="truncate">{cfg.labelTr}</span></p>
                        <p className="text-[11px] text-[var(--text-muted)] tabular-nums">{def.minutes} dk{def.questions > 0 ? ` · ${def.questions} soru` : ''} · {cfg.defaultWeight.toFixed(1)}x</p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {count > 0 && (<><button type="button" onClick={() => removeLastRoutine(cfg.id)} aria-label={t('weeklyProgram.taskPool.clearSelection')} className="inline-flex h-7 w-7 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"><Minus className="h-3.5 w-3.5" /></button><span className="w-6 text-center text-xs font-semibold text-[var(--accent-primary)] tabular-nums">{count}</span></>)}
                        <button type="button" onClick={() => addRoutine(cfg)} className="inline-flex h-7 items-center rounded-[var(--radius-sm)] bg-[var(--accent-primary)] px-2.5 text-xs font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)]"><Plus className="h-3.5 w-3.5" /></button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
        <section className="flex flex-col gap-3 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/55 px-5 py-3 min-w-0">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <div><label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">{t('weeklyProgram.taskPool.batchSettingsTitle')}</label><select value={taskTypeOverride} onChange={(e) => setTaskTypeOverride(e.target.value)} className={INPUT_CLS}><option value="auto">{t('weeklyProgram.taskPool.taskTypeAuto')}</option>{taskTypeList.map((c) => <option key={c.id} value={c.id}>{c.labelTr}</option>)}</select></div>
            <div className="grid grid-cols-2 gap-2">
              <div><label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">{t('weeklyProgram.taskPool.defaultMinutesLabel')}</label><input type="number" min={5} max={360} value={defaultMinutes} onChange={(e) => setDefaultMinutes(Math.min(360, Math.max(5, Number(e.target.value) || 45)))} className={`${INPUT_CLS} tabular-nums`} /></div>
              <div><label className="mb-1 block text-[11px] font-medium text-[var(--text-muted)]">{t('weeklyProgram.taskPool.defaultQuestionsLabel')}</label><input type="number" min={0} max={500} value={defaultQuestions} onChange={(e) => setDefaultQuestions(Math.min(500, Math.max(0, Number(e.target.value) || 0)))} className={`${INPUT_CLS} tabular-nums`} /></div>
            </div>
            {canLockBlocks && (
              <div className="flex flex-col justify-center gap-1.5 text-xs text-[var(--text-primary)]">
                <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={lockBlocks} onChange={(e) => setLockBlocks(e.target.checked)} className="h-3.5 w-3.5 accent-[var(--accent-primary)]" /><span>{t('weeklyProgram.editor.lockByCoachLabel')}</span></label>
                <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={enableSpacedRep} onChange={(e) => setEnableSpacedRep(e.target.checked)} className="h-3.5 w-3.5 accent-[var(--accent-primary)]" /><Repeat className="h-3 w-3 text-[var(--accent-primary)]" /><span>{t('weeklyProgram.block.spacedRepetitionEnabledBadge')}</span></label>
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-medium text-[var(--text-secondary)]">{t('weeklyProgram.taskPool.distributionLabel')}:</span>
              <button type="button" onClick={() => setDistributionMode('single_day')} className={`rounded-[var(--radius-sm)] border px-2.5 py-1 text-xs font-medium ${distributionMode === 'single_day' ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]' : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'}`}>{t('weeklyProgram.taskPool.modeSingleDay')}</button>
              <button type="button" onClick={() => setDistributionMode('spread_balanced')} className={`rounded-[var(--radius-sm)] border px-2.5 py-1 text-xs font-medium ${distributionMode === 'spread_balanced' ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]' : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)]'}`}>{t('weeklyProgram.taskPool.modeSpreadBalanced')}</button>
            </div>
            <div className="flex flex-wrap items-center gap-1" aria-label={t('weeklyProgram.taskPool.selectTargetDaysLabel')}>
              {PROGRAM_DAYS_OF_WEEK.map((dow) => {
                const active = distributionMode === 'single_day' ? singleDay === dow : selectedDays.includes(dow);
                return <button key={dow} type="button" aria-pressed={active} onClick={() => (distributionMode === 'single_day' ? setSingleDay(dow) : toggleSpreadDay(dow))} className={`h-7 rounded-[var(--radius-sm)] border px-2 text-[11px] font-medium transition-colors ${active ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--text-on-accent)]' : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'}`}>{t(`weeklyProgram.daysShort.${dow}`)}</button>;
              })}
            </div>
          </div>
        </section>
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] px-5 py-3">
          <div className="flex items-center gap-2.5 text-xs">
            <span className="font-medium text-[var(--text-primary)] tabular-nums">{t('weeklyProgram.taskPool.selectedCount', { count: stagedItems.length, minutes: estimatedTotalMinutes })}</span>
            {stagedItems.length > 0 && <button type="button" onClick={() => setStagedItems([])} className="text-xs font-medium text-[var(--text-muted)] underline-offset-2 hover:text-[var(--text-primary)] hover:underline">{t('weeklyProgram.taskPool.clearSelection')}</button>}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="inline-flex h-9 items-center rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]">{t('weeklyProgram.taskPool.cancelButton')}</button>
            <button type="button" disabled={!canInsert} onClick={handleConfirmInsert} className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-md)] bg-[var(--accent-primary)] px-4 text-xs font-semibold text-[var(--text-on-accent)] hover:bg-[var(--accent-primary-hover)] disabled:cursor-not-allowed disabled:opacity-55"><Plus className="h-3.5 w-3.5" aria-hidden="true" /><span>{t('weeklyProgram.taskPool.insertButton', { count: stagedItems.length })}</span></button>
          </div>
        </footer>
      </div>
    </div>
  );
};
