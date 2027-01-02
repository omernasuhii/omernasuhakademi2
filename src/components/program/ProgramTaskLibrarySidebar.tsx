// FILE: src/components/program/ProgramTaskLibrarySidebar.tsx
import React, { useEffect, useMemo, useState } from 'react';
import {
  Book,
  BookOpen,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  FileText,
  Layers,
  Loader2,
  PanelRightClose,
  PanelRightOpen,
  PlaySquare,
  RotateCcw,
  Search,
  Sparkles,
  Target,
  X,
  Youtube,
} from 'lucide-react';
import {
  filterSubjectsForStudentTrack,
  getDynamicCurriculumLevels,
  getDynamicCurriculumSubjects,
  getDynamicCurriculumTopics,
} from '@/lib/services/dynamic-catalog.service';
import type { PersistentTaskPoolItem } from '@/lib/services/program-studio-extras.service';
import { listActiveCatalogResources } from '@/lib/services/student-books.service';
import type { StudentActiveBookOption } from '@/lib/services/weekly-program.service';
import { useI18nStore } from '@/lib/stores/i18n.store';
import type { ResourceCatalogDoc } from '@/lib/types/domains/library';
import { resolveBookTopicQuestionState } from '@/lib/utils/book-question-consensus';
import { slugifyTurkishKey } from '@/lib/utils/catalog-key-utils';
import type {
  NormalizedCurriculumLevel,
  NormalizedCurriculumSubject,
  NormalizedCurriculumTopic,
} from '@/lib/utils/legacy-curriculum-normalizer';
import {
  resolveBlockSubjectMultiplier,
  WEAK_SUBJECT_MULTIPLIER_THRESHOLD,
  type DynamicProgramTaskTypeConfig,
  type DynamicSubjectMultiplierSummary,
} from '@/lib/utils/program-calculations';
import {
  getDayOfWeekFromIsoDate,
  PROGRAM_DAYS_OF_WEEK,
  type IstanbulWeekDescriptor,
  type ProgramDayOfWeek,
} from '@/lib/utils/weekly-program-calendar';
import type { ProgramBlockEditorDraftValue } from './ProgramBlockEditorModal';
import {
  YoutubeChannelPlaylistPicker,
  type SelectedYoutubeVideoPayload,
} from './guided/YoutubeChannelPlaylistPicker';
import { RepetitionPlannerPanel } from './task-library/RepetitionPlannerPanel';
import {
  TaskLibraryTopicRow,
  type TaskLibrarySubtopicItem,
} from './task-library/TaskLibraryTopicRow';
import {
  buildDraftFromLibraryPayload,
  buildPoolItemFromLibraryPayload,
  type DraggableLibraryTaskPayload,
  type TaskLibraryRepetitionConfig,
} from './task-library/task-library-drag';

export type LibraryStudyKind = 'question_practice' | 'study' | 'video_lesson' | 'mock_exam';

export interface ProgramTaskLibrarySidebarProps {
  isOpen: boolean;
  onToggleOpen: () => void;
  onClose: () => void;
  coachUid: string | null;
  weekDescriptor: IstanbulWeekDescriptor;
  availableTaskTypes: readonly DynamicProgramTaskTypeConfig[];
  studentActiveBooks: readonly StudentActiveBookOption[];
  studentTrackId?: string | null;
  subjectMultipliers?: DynamicSubjectMultiplierSummary | null;
  canLockBlocks: boolean;
  stagedPoolItems: readonly PersistentTaskPoolItem[];
  repetitionConfig: TaskLibraryRepetitionConfig;
  onChangeRepetitionConfig: (next: TaskLibraryRepetitionConfig) => void;
  onQuickAddDraftBlock: (draft: ProgramBlockEditorDraftValue) => void;
  onAddPoolItem: (item: PersistentTaskPoolItem) => void;
  onOpenCarryOver: () => void;
  onOpenYoutubeDistributor: () => void;
}

const STUDY_KINDS: ReadonlyArray<{
  id: LibraryStudyKind;
  label: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'question_practice', label: 'Soru', icon: Book },
  { id: 'study', label: 'Konu', icon: FileText },
  { id: 'video_lesson', label: 'YouTube', icon: Youtube },
  { id: 'mock_exam', label: 'Denemeler', icon: Target },
];

function matchesBookStudyKind(book: StudentActiveBookOption, kind: LibraryStudyKind): boolean {
  const rt = (book.resourceType ?? '').toLowerCase();
  if (kind === 'video_lesson') {
    return rt.includes('youtube') || Boolean(book.playlistUrlOrId?.trim());
  }
  if (kind === 'mock_exam') {
    return rt.includes('exam') || rt.includes('deneme');
  }
  if (kind === 'study') {
    return rt.includes('konu') || rt.includes('notes') || rt.includes('subject') || rt.includes('lecture');
  }
  // question_practice (Soru): soru bankası, fasikül veya tip belirtilmemiş kitaplar
  return !rt.includes('youtube') && !rt.includes('exam') && !rt.includes('deneme');
}

function matchesBookSubject(
  book: StudentActiveBookOption,
  subject: NormalizedCurriculumSubject | null
): boolean {
  if (!subject) return true;
  if (book.subjectId && book.subjectId === subject.id) return true;
  if (book.subjectTitle) {
    return slugifyTurkishKey(book.subjectTitle) === slugifyTurkishKey(subject.title);
  }
  return false;
}

export const ProgramTaskLibrarySidebar: React.FC<ProgramTaskLibrarySidebarProps> = ({
  isOpen,
  onToggleOpen,
  onClose,
  coachUid,
  weekDescriptor,
  availableTaskTypes,
  studentActiveBooks,
  studentTrackId,
  subjectMultipliers,
  canLockBlocks,
  stagedPoolItems,
  repetitionConfig,
  onChangeRepetitionConfig,
  onQuickAddDraftBlock,
  onAddPoolItem,
  onOpenCarryOver,
  onOpenYoutubeDistributor,
}) => {
  const { t } = useI18nStore();
  const [showRepetitionPlanner, setShowRepetitionPlanner] = useState(true);
  const [studyKind, setStudyKind] = useState<LibraryStudyKind>('question_practice');
  const [searchQuery, setSearchQuery] = useState('');
  const [quickTargetDay, setQuickTargetDay] = useState<ProgramDayOfWeek>(1);

  const [levels, setLevels] = useState<NormalizedCurriculumLevel[]>([]);
  const [selectedLevelId, setSelectedLevelId] = useState('');
  const [subjects, setSubjects] = useState<NormalizedCurriculumSubject[]>([]);
  const [selectedSubjectId, setSelectedSubjectId] = useState('');
  const [topics, setTopics] = useState<NormalizedCurriculumTopic[]>([]);
  const [loadingTopics, setLoadingTopics] = useState(false);

  const [selectedResourceKey, setSelectedResourceKey] = useState<string>('none');
  const [showGlobalCatalog, setShowGlobalCatalog] = useState(false);
  const [globalCatalogBooks, setGlobalCatalogBooks] = useState<ResourceCatalogDoc[]>([]);

  const [hideCompletedTopics, setHideCompletedTopics] = useState(false);
  const [expandedTopicIds, setExpandedTopicIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    getDynamicCurriculumLevels()
      .then((list) => {
        if (cancelled) return;
        setLevels(list);
        setSelectedLevelId((prev) => (prev && list.some((l) => l.id === prev) ? prev : (list[0]?.id ?? '')));
      })
      .catch(() => !cancelled && setLevels([]));
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !selectedLevelId) {
      setSubjects([]);
      setSelectedSubjectId('');
      return;
    }
    let cancelled = false;
    getDynamicCurriculumSubjects(selectedLevelId)
      .then((list) => {
        if (cancelled) return;
        const filtered = studentTrackId
          ? filterSubjectsForStudentTrack(list, { trackId: studentTrackId })
          : list;
        const finalList = filtered.length > 0 ? filtered : list;
        setSubjects(finalList);
        setSelectedSubjectId((prev) =>
          prev && finalList.some((s) => s.id === prev) ? prev : (finalList[0]?.id ?? '')
        );
      })
      .catch(() => !cancelled && setSubjects([]));
    return () => {
      cancelled = true;
    };
  }, [isOpen, selectedLevelId, studentTrackId]);

  useEffect(() => {
    if (!isOpen || !selectedSubjectId) {
      setTopics([]);
      return;
    }
    let cancelled = false;
    setLoadingTopics(true);
    getDynamicCurriculumTopics(selectedSubjectId, { levelId: selectedLevelId || null })
      .then((list) => !cancelled && setTopics(list))
      .catch(() => !cancelled && setTopics([]))
      .finally(() => !cancelled && setLoadingTopics(false));
    return () => {
      cancelled = true;
    };
  }, [isOpen, selectedLevelId, selectedSubjectId]);

  useEffect(() => {
    if (!isOpen || !selectedSubjectId) {
      setGlobalCatalogBooks([]);
      return;
    }
    let cancelled = false;
    listActiveCatalogResources({
      levelId: selectedLevelId || undefined,
      subjectId: selectedSubjectId,
      limit: 30,
    })
      .then((list) => {
        if (cancelled) return;
        const ownedResIds = new Set(studentActiveBooks.map((b) => b.resourceId).filter(Boolean));
        setGlobalCatalogBooks(list.filter((item) => !ownedResIds.has(item.id)));
      })
      .catch(() => !cancelled && setGlobalCatalogBooks([]));
    return () => {
      cancelled = true;
    };
  }, [isOpen, selectedLevelId, selectedSubjectId, studentActiveBooks]);

  const selectedLevel = useMemo(
    () => levels.find((l) => l.id === selectedLevelId) ?? null,
    [levels, selectedLevelId]
  );
  const selectedSubject = useMemo(
    () => subjects.find((s) => s.id === selectedSubjectId) ?? null,
    [subjects, selectedSubjectId]
  );

  // Ders bazında öğrencinin ilgili çalışma türündeki kaynak sayısı
  const subjectResourceCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const subj of subjects) {
      const count = studentActiveBooks.filter(
        (bk) => matchesBookStudyKind(bk, studyKind) && matchesBookSubject(bk, subj)
      ).length;
      map.set(subj.id, count);
    }
    return map;
  }, [subjects, studentActiveBooks, studyKind]);

  const filteredStudentBooks = useMemo(
    () =>
      studentActiveBooks.filter(
        (bk) => matchesBookStudyKind(bk, studyKind) && matchesBookSubject(bk, selectedSubject)
      ),
    [studentActiveBooks, studyKind, selectedSubject]
  );

  // Ders veya çalışma türü değişince uygun ilk öğrenci kaynağını veya 'none' seç
  useEffect(() => {
    setShowGlobalCatalog(false);
    setSelectedResourceKey((prev) => {
      if (prev.startsWith('student:') && filteredStudentBooks.some((b) => `student:${b.id}` === prev)) {
        return prev;
      }
      return filteredStudentBooks[0] ? `student:${filteredStudentBooks[0].id}` : 'none';
    });
  }, [selectedSubjectId, studyKind, filteredStudentBooks]);

  const activeStudentBook = useMemo(() => {
    if (!selectedResourceKey.startsWith('student:')) return null;
    const id = selectedResourceKey.slice('student:'.length);
    return filteredStudentBooks.find((b) => b.id === id) ?? null;
  }, [selectedResourceKey, filteredStudentBooks]);

  const activeGlobalBook = useMemo(() => {
    if (!selectedResourceKey.startsWith('global:')) return null;
    const id = selectedResourceKey.slice('global:'.length);
    return globalCatalogBooks.find((b) => b.id === id) ?? null;
  }, [selectedResourceKey, globalCatalogBooks]);

  const completedTopicKeys = useMemo(() => {
    const set = new Set<string>();
    for (const idOrTitle of activeStudentBook?.completedTopicIds ?? []) {
      set.add(idOrTitle);
      set.add(slugifyTurkishKey(idOrTitle));
    }
    return set;
  }, [activeStudentBook]);

  const isTopicCompleted = (tp: Pick<NormalizedCurriculumTopic, 'id' | 'title'>): boolean =>
    completedTopicKeys.has(tp.id) || completedTopicKeys.has(slugifyTurkishKey(tp.title));

  const poolKeysSet = useMemo(() => new Set(stagedPoolItems.map((i) => i.key)), [stagedPoolItems]);

  const filteredTopics = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('tr-TR');
    return topics.filter((tp) => {
      if (hideCompletedTopics && isTopicCompleted(tp)) return false;
      if (!q) return true;
      return (
        tp.title.toLocaleLowerCase('tr-TR').includes(q) ||
        tp.subtopics.some((st) => st.title.toLocaleLowerCase('tr-TR').includes(q))
      );
    });
  }, [topics, searchQuery, hideCompletedTopics, completedTopicKeys]);

  const anySubtopicExpanded = useMemo(
    () => filteredTopics.some((tp) => Boolean(expandedTopicIds[tp.id])),
    [filteredTopics, expandedTopicIds]
  );

  const toggleAllSubtopics = () => {
    if (anySubtopicExpanded) {
      setExpandedTopicIds({});
      return;
    }
    const next: Record<string, boolean> = {};
    for (const tp of filteredTopics) {
      if (tp.subtopics.length > 0) next[tp.id] = true;
    }
    setExpandedTopicIds(next);
  };

  const quickTargetDayLabel = useMemo(() => {
    const dayEntry = weekDescriptor.days.find((d) => d.dayOfWeek === quickTargetDay);
    const realDow = dayEntry ? getDayOfWeekFromIsoDate(dayEntry.dateIso) : quickTargetDay;
    return t(`weeklyProgram.daysShort.${realDow}`);
  }, [weekDescriptor.days, quickTargetDay, t]);

  const handleQuickAddPayload = (payload: DraggableLibraryTaskPayload) => {
    const draft = buildDraftFromLibraryPayload({
      payload,
      targetDayOfWeek: quickTargetDay,
      availableTaskTypes,
      repetitionConfig,
      canLockBlocks,
    });
    onQuickAddDraftBlock(draft);
  };

  const handleAddPayloadToPool = (payload: DraggableLibraryTaskPayload) => {
    onAddPoolItem(buildPoolItemFromLibraryPayload(payload));
  };

  const buildTopicPayload = (
    topic: { id: string | null; title: string },
    targetValue: number,
    subtopic?: TaskLibrarySubtopicItem | null
  ): DraggableLibraryTaskPayload => {
    const isQuestions = studyKind === 'question_practice';
    const isExam = studyKind === 'mock_exam';
    const bookId = activeStudentBook?.id ?? null;
    const bookTitle = activeStudentBook?.title ?? activeGlobalBook?.title ?? null;
    const resourceId = activeStudentBook?.resourceId ?? activeGlobalBook?.id ?? null;
    const resourceTitle = activeGlobalBook?.title ?? activeStudentBook?.title ?? null;
    const baseTitle = subtopic ? `${topic.title} — ${subtopic.title}` : topic.title;
    const fullTitle = selectedSubject ? `${selectedSubject.title} • ${baseTitle}` : baseTitle;
    return {
      key: `lib:${studyKind}:${selectedSubject?.id ?? 'genel'}:${bookId ?? resourceId ?? 'none'}:${topic.id ?? slugifyTurkishKey(topic.title)}:${subtopic?.id ?? 'root'}`,
      title: fullTitle.slice(0, 150),
      blockType: studyKind,
      taskTypeId: studyKind,
      levelId: selectedLevelId || null,
      subjectId: selectedSubject?.id ?? null,
      subjectTitle: selectedSubject?.title ?? null,
      topicId: topic.id,
      topicTitle: topic.title,
      subtopicIds: subtopic ? [subtopic.id] : [],
      bookId,
      bookTitle,
      resourceId,
      resourceTitle,
      plannedMinutes: isQuestions
        ? Math.min(240, Math.max(20, Math.round(targetValue * 1.5)))
        : isExam
          ? Math.min(240, Math.max(30, targetValue))
          : Math.min(240, Math.max(10, targetValue)),
      targetQuestions: isQuestions ? targetValue : 0,
    };
  };

  const buildYoutubeVideoPayload = (p: SelectedYoutubeVideoPayload): DraggableLibraryTaskPayload => ({
    key: `ytvid:${p.video.id}`,
    title: `${p.entry.channelName} • ${p.video.title}`.slice(0, 150),
    blockType: 'video_lesson',
    taskTypeId: 'video_lesson',
    levelId: selectedLevelId || p.entry.levelIds[0] || null,
    subjectId: selectedSubject?.id ?? p.entry.subjectId ?? null,
    subjectTitle: selectedSubject?.title ?? p.entry.subjectTitle ?? null,
    topicId: null,
    topicTitle: null,
    subtopicIds: [],
    bookId: activeStudentBook?.id ?? null,
    bookTitle: activeStudentBook?.title ?? null,
    resourceId: p.entry.id,
    resourceTitle: `${p.entry.channelName} — ${p.entry.title} (${p.video.title})`,
    videoId: p.video.id,
    videoUrl: p.video.videoUrl,
    channelTitle: p.entry.channelName,
    plannedMinutes: Math.max(5, Math.min(360, p.video.durationMinutes || 30)),
    targetQuestions: 0,
  });

  // Dinamik deneme şablon kartları (hardcode ders adı olmadan aktif kademe ve dersten üretilir)
  const dynamicExamCards = useMemo(() => {
    const levelLabel = selectedLevel?.code || selectedLevel?.title || 'Genel';
    const subjLabel = selectedSubject?.title ?? null;
    const isLongExam = levelLabel.toUpperCase().includes('AYT') || levelLabel.toUpperCase().includes('TYT');
    const items: Array<{ id: string; title: string; minutes: number; questions: number; subtitle: string }> = [
      {
        id: `exam_gen_${selectedLevelId || 'all'}`,
        title: `${levelLabel} Genel Deneme`,
        minutes: isLongExam ? 165 : 120,
        questions: isLongExam ? 120 : 90,
        subtitle: 'Genel Deneme · Sonuç girişi zorunlu',
      },
    ];
    if (subjLabel) {
      items.push({
        id: `exam_branch_${selectedSubjectId}`,
        title: `${subjLabel} Branş Denemesi`,
        minutes: 45,
        questions: 40,
        subtitle: 'Branş Denemesi · Sonuç girişi zorunlu',
      });
    }
    const q = searchQuery.trim().toLocaleLowerCase('tr-TR');
    return q ? items.filter((i) => i.title.toLocaleLowerCase('tr-TR').includes(q)) : items;
  }, [selectedLevel, selectedLevelId, selectedSubject, selectedSubjectId, searchQuery]);

  const panelBody = (
    <div className="flex h-full flex-col overflow-hidden rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-[var(--shadow-sm)]">
      {/* Üst Başlık */}
      <header className="flex items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3.5 py-2.5 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Layers className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
          <div className="min-w-0">
            <h2 className="truncate text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
              GÖREV HAZIRLAMA
            </h2>
            <p className="truncate text-[10px] text-[var(--text-muted)]">
              Günlere veya Havuz&apos;a sürükle &amp; bırak
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Görev Hazırlama panelini kapat"
          title="Paneli gizle"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
        >
          <PanelRightClose className="h-4 w-4 hidden xl:block" aria-hidden="true" />
          <X className="h-4 w-4 xl:hidden" aria-hidden="true" />
        </button>
      </header>

      {/* Kaydırılabilir İçerik */}
      <div className="flex-1 overflow-y-auto px-3 py-3 flex flex-col gap-3 min-w-0">
        {/* 0) Üst Hızlı Aksiyonlar: EKSİK GÖREVLER & TEKRARLAYICI */}
        <div className="grid grid-cols-2 gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/60 p-1">
          <button
            type="button"
            onClick={onOpenCarryOver}
            title="Önceki haftadan tamamlanmayan görevleri devret"
            className="inline-flex items-center justify-center gap-1.5 rounded-[var(--radius-sm)] border border-[var(--status-warning)]/40 bg-[var(--status-warning-soft)]/70 px-2 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--status-warning)] transition-colors hover:bg-[var(--status-warning-soft)]"
          >
            <RotateCcw className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span className="truncate">EKSİK GÖREVLER</span>
          </button>
          <button
            type="button"
            onClick={() => setShowRepetitionPlanner((p) => !p)}
            aria-expanded={showRepetitionPlanner}
            title="Tekrar Planlayıcıyı göster veya gizle"
            className={`inline-flex items-center justify-center gap-1.5 rounded-[var(--radius-sm)] border px-2 py-1.5 text-[10px] font-bold uppercase tracking-wider transition-colors ${
              showRepetitionPlanner || repetitionConfig.enabled
                ? 'border-[var(--accent-primary)]/45 bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {showRepetitionPlanner ? (
              <EyeOff className="h-3 w-3 shrink-0" aria-hidden="true" />
            ) : (
              <Eye className="h-3 w-3 shrink-0" aria-hidden="true" />
            )}
            <span className="truncate">
              TEKRARLAYICI{repetitionConfig.enabled ? ' • Açık' : ''}
            </span>
          </button>
        </div>

        {/* Tekrar Planlayıcı Paneli */}
        {showRepetitionPlanner && (
          <RepetitionPlannerPanel
            config={repetitionConfig}
            onChange={onChangeRepetitionConfig}
            onHide={() => setShowRepetitionPlanner(false)}
          />
        )}

        {/* Görev Kütüphanesi Kapsayıcı */}
        <div className="flex flex-col gap-3 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/45 p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
              <Layers className="h-3 w-3 text-[var(--accent-primary)]" aria-hidden="true" />
              <span>Görev Kütüphanesi</span>
            </span>
            <span className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[9px] font-semibold text-[var(--text-muted)]">
              Sürükle &amp; Bırak
            </span>
          </div>

          {/* Anlık Arama */}
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Konu veya video ara..."
              aria-label="Konu veya video ara"
              className="w-full rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-1.5 pl-8 pr-7 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-focus)] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Aramayı temizle"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          {/* 1. Çalışma Türü */}
          <div className="flex flex-col gap-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              1. Çalışma Türü
            </span>
            <div className="grid grid-cols-2 gap-1 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1">
              {STUDY_KINDS.map((item) => {
                const Icon = item.icon;
                const active = studyKind === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setStudyKind(item.id)}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-[var(--radius-sm)] px-2 py-1.5 text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-[var(--accent-primary)] text-[var(--text-on-accent)] shadow-sm'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Sınav / Kademe */}
          <div className="flex flex-col gap-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              2. Sınav / Kademe
            </span>
            <div className="flex flex-wrap gap-1 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1">
              {levels.map((lvl) => {
                const active = selectedLevelId === lvl.id;
                return (
                  <button
                    key={lvl.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedLevelId(lvl.id)}
                    className={`flex-1 min-w-[54px] rounded-[var(--radius-sm)] border px-2 py-1 text-[11px] font-bold transition-colors ${
                      active
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                        : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {lvl.code || lvl.title}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Ders Seçimi (3 Sütunlu Grid + Dinamik Kaynak Rozeti) */}
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                3. Ders Seçimi
              </span>
              <span className="text-[10px] text-[var(--text-muted)] tabular-nums">
                {subjects.length} ders
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-1">
              {subjects.map((subj) => {
                const active = selectedSubjectId === subj.id;
                const resCount = subjectResourceCounts.get(subj.id) ?? 0;
                const mult = resolveBlockSubjectMultiplier(
                  { subjectId: subj.id, subjectTitle: subj.title },
                  subjectMultipliers?.flatMultipliers
                );
                const countUnit =
                  studyKind === 'video_lesson' ? 'video' : studyKind === 'mock_exam' ? 'deneme' : 'kaynak';
                return (
                  <button
                    key={subj.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedSubjectId(subj.id)}
                    title={subj.title}
                    className={`flex flex-col items-center justify-center rounded-[var(--radius-sm)] border px-1 py-1.5 text-center transition-colors ${
                      active
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-[var(--text-on-accent)] shadow-sm'
                        : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/60 text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <span className="w-full truncate text-[10px] font-semibold leading-tight">
                      {subj.title}
                    </span>
                    <div className="mt-0.5 flex flex-wrap items-center justify-center gap-0.5">
                      {resCount > 0 && (
                        <span
                          className={`rounded-full px-1 text-[8px] font-bold tabular-nums ${
                            active
                              ? 'bg-[var(--bg-surface)]/20 text-[var(--text-on-accent)]'
                              : 'bg-[var(--status-success-soft)] text-[var(--status-success)]'
                          }`}
                        >
                          {resCount} {countUnit}
                        </span>
                      )}
                      {mult >= WEAK_SUBJECT_MULTIPLIER_THRESHOLD && (
                        <span
                          className={`rounded px-1 text-[8px] font-bold tabular-nums ${
                            active
                              ? 'bg-[var(--bg-surface)]/20 text-[var(--text-on-accent)]'
                              : 'bg-[var(--status-warning-soft)] text-[var(--status-warning)]'
                          }`}
                        >
                          x{mult.toFixed(1)}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4. Kaynak Seçimi */}
          <div className="flex flex-col gap-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                4. Kaynak Seçimi
              </span>
              {studyKind === 'video_lesson' && (
                <button
                  type="button"
                  onClick={onOpenYoutubeDistributor}
                  className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--accent-primary)]/40 bg-[var(--accent-primary-soft)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--accent-primary)] hover:bg-[var(--accent-primary)] hover:text-[var(--text-on-accent)]"
                >
                  <Sparkles className="h-3 w-3" aria-hidden="true" />
                  <span>Kamp Dağıt</span>
                </button>
              )}
            </div>

            {filteredStudentBooks.length > 0 ? (
              <div className="flex flex-col gap-1">
                {filteredStudentBooks.map((bk) => {
                  const key = `student:${bk.id}`;
                  const active = selectedResourceKey === key;
                  const pct = Math.min(100, Math.max(0, Math.round(bk.progressPercent ?? 0)));
                  const isDone = pct >= 100;
                  return (
                    <button
                      key={bk.id}
                      type="button"
                      onClick={() => setSelectedResourceKey(key)}
                      className={`flex items-center justify-between gap-2 rounded-[var(--radius-sm)] border px-2 py-1.5 text-left transition-colors ${
                        active
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)]/70 text-[var(--text-primary)]'
                          : isDone
                            ? 'border-[var(--status-success)]/40 bg-[var(--status-success-soft)]/35 text-[var(--text-primary)]'
                            : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/50 text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 min-w-0 flex-1">
                        {isDone ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--status-success)]" aria-hidden="true" />
                        ) : studyKind === 'video_lesson' ? (
                          <PlaySquare className="h-3.5 w-3.5 shrink-0 text-[var(--status-danger)]" aria-hidden="true" />
                        ) : (
                          <BookOpen className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
                        )}
                        <span className="truncate text-[11px] font-semibold">{bk.title}</span>
                      </span>
                      <span
                        className={`inline-flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                          isDone
                            ? 'bg-[var(--status-success-soft)] text-[var(--status-success)]'
                            : pct > 0
                              ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                              : 'bg-[var(--bg-surface-elevated)] text-[var(--text-muted)]'
                        }`}
                      >
                        {isDone && <Check className="h-2.5 w-2.5" aria-hidden="true" />}
                        <span>%{pct}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="rounded-[var(--radius-sm)] border border-dashed border-[var(--border-subtle)] px-2 py-1.5 text-center text-[10px] text-[var(--text-muted)]">
                Bu derste öğrencinin kayıtlı kaynağı yok.
              </p>
            )}

            <div className="flex flex-wrap items-center gap-1 pt-0.5">
              <button
                type="button"
                onClick={() => setSelectedResourceKey('none')}
                className={`flex-1 inline-flex items-center justify-center gap-1 rounded-[var(--radius-sm)] border px-2 py-1 text-[10px] font-semibold transition-colors ${
                  selectedResourceKey === 'none'
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/60 text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <FileText className="h-3 w-3" aria-hidden="true" />
                <span>{studyKind === 'mock_exam' ? 'Şablon Denemeler' : 'Müfredat (Kaynaksız)'}</span>
              </button>
              {globalCatalogBooks.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowGlobalCatalog((p) => !p)}
                  className={`inline-flex items-center gap-1 rounded-[var(--radius-sm)] border px-2 py-1 text-[10px] font-semibold transition-colors ${
                    showGlobalCatalog
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/60 text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <span>{showGlobalCatalog ? 'Genel Gizle' : `+ Genel (${globalCatalogBooks.length})`}</span>
                </button>
              )}
            </div>

            {showGlobalCatalog && globalCatalogBooks.length > 0 && (
              <div className="flex max-h-28 flex-col gap-1 overflow-y-auto border-t border-[var(--border-subtle)] pt-1.5">
                {globalCatalogBooks.map((gb) => {
                  const key = `global:${gb.id}`;
                  const active = selectedResourceKey === key;
                  return (
                    <button
                      key={gb.id}
                      type="button"
                      onClick={() => setSelectedResourceKey(key)}
                      className={`flex items-center justify-between gap-2 rounded-[var(--radius-sm)] border px-2 py-1 text-left text-[10px] transition-colors ${
                        active
                          ? 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)] font-semibold'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)]/40 text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <span className="truncate">{gb.title}</span>
                      <span className="shrink-0 text-[9px] uppercase text-[var(--text-muted)]">Genel</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 5. Konu / Video / Deneme Başlıkları */}
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                {studyKind === 'mock_exam'
                  ? 'Deneme Başlıkları'
                  : studyKind === 'video_lesson'
                    ? 'YouTube Video Seçici'
                    : 'Konu Başlıkları'}
              </span>
              <div className="flex flex-wrap items-center gap-1">
                {studyKind !== 'mock_exam' && studyKind !== 'video_lesson' && (
                  <>
                    <button
                      type="button"
                      onClick={() => setHideCompletedTopics((p) => !p)}
                      className={`inline-flex items-center gap-1 rounded-[var(--radius-sm)] border px-1.5 py-0.5 text-[10px] font-semibold transition-colors ${
                        hideCompletedTopics
                          ? 'border-[var(--status-success)]/45 bg-[var(--status-success-soft)] text-[var(--status-success)]'
                          : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {hideCompletedTopics ? <EyeOff className="h-2.5 w-2.5" /> : <Eye className="h-2.5 w-2.5" />}
                      <span>{hideCompletedTopics ? 'Bitenler Gizli' : 'Bitenleri Gizle'}</span>
                    </button>
                    {filteredTopics.some((tp) => tp.subtopics.length > 0) && (
                      <button
                        type="button"
                        onClick={toggleAllSubtopics}
                        className="inline-flex items-center gap-1 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent-primary)] hover:border-[var(--accent-primary)]"
                      >
                        <Layers className="h-2.5 w-2.5" />
                        <span>{anySubtopicExpanded ? 'Alt Konuları Kapat' : 'Tüm Alt Konuları Aç'}</span>
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>

            {/* Hızlı '+' hedef günü seçici */}
            <div className="flex items-center justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-[10px]">
              <span className="text-[var(--text-muted)]">Hızlı &ldquo;+&rdquo; hedef günü:</span>
              <div className="flex items-center gap-0.5">
                {PROGRAM_DAYS_OF_WEEK.map((slot) => {
                  const dayEntry = weekDescriptor.days.find((d) => d.dayOfWeek === slot);
                  const realDow = dayEntry ? getDayOfWeekFromIsoDate(dayEntry.dateIso) : slot;
                  const active = quickTargetDay === slot;
                  return (
                    <button
                      key={slot}
                      type="button"
                      onClick={() => setQuickTargetDay(slot)}
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold transition-colors ${
                        active
                          ? 'bg-[var(--accent-primary)] text-[var(--text-on-accent)]'
                          : 'text-[var(--text-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {t(`weeklyProgram.daysShort.${realDow}`).slice(0, 2)}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* İçerik Listesi */}
            {studyKind === 'video_lesson' ? (
              <div className="flex flex-col gap-2">
                <YoutubeChannelPlaylistPicker
                  actorUid={coachUid}
                  levelId={selectedLevelId || null}
                  levelCode={selectedLevel?.code ?? null}
                  subjectId={selectedSubject?.id ?? null}
                  subjectTitle={selectedSubject?.title ?? null}
                  allowMultiSelect
                  compact
                  selectedVideoIds={stagedPoolItems
                    .filter((i) => i.key.startsWith('ytvid:'))
                    .map((i) => i.key.slice('ytvid:'.length))}
                  onChangeSelection={() => undefined}
                  onToggleVideo={(p) => handleAddPayloadToPool(buildYoutubeVideoPayload(p))}
                  onQuickAddVideo={(p) => handleQuickAddPayload(buildYoutubeVideoPayload(p))}
                  quickAddLabel={`${quickTargetDayLabel} gününe doğrudan ekle`}
                />
              </div>
            ) : studyKind === 'mock_exam' ? (
              <div className="flex flex-col gap-1.5">
                {dynamicExamCards.map((ex) => (
                  <TaskLibraryTopicRow
                    key={ex.id}
                    title={ex.title}
                    subtitle={ex.subtitle}
                    unitLabel="dk"
                    defaultTargetValue={ex.minutes}
                    quickTargetDayLabel={quickTargetDayLabel}
                    isInPool={poolKeysSet.has(`lib:mock_exam:${selectedSubject?.id ?? 'genel'}:${activeStudentBook?.id ?? 'none'}:${ex.id}:root`)}
                    buildPayload={(val) =>
                      buildTopicPayload({ id: ex.id, title: ex.title }, val, null)
                    }
                    onQuickAddToDay={handleQuickAddPayload}
                    onAddToPool={handleAddPayloadToPool}
                  />
                ))}
              </div>
            ) : loadingTopics ? (
              <div className="flex items-center justify-center gap-2 py-6 text-xs text-[var(--text-muted)]">
                <Loader2 className="h-4 w-4 animate-spin text-[var(--accent-primary)]" />
                <span>Konular yükleniyor...</span>
              </div>
            ) : filteredTopics.length === 0 ? (
              <p className="rounded-[var(--radius-md)] border border-dashed border-[var(--border-subtle)] px-3 py-5 text-center text-xs text-[var(--text-muted)]">
                {hideCompletedTopics
                  ? 'Bu filtrede tamamlanmamış konu kalmadı.'
                  : 'Eşleşen konu bulunamadı.'}
              </p>
            ) : (
              <div className="flex flex-col gap-1.5">
                {!searchQuery && (
                  <TaskLibraryTopicRow
                    title="Genel Tekrar / Çalışma"
                    subtitle={activeStudentBook?.title ?? selectedSubject?.title ?? null}
                    unitLabel={studyKind === 'question_practice' ? 'Soru' : 'dk'}
                    defaultTargetValue={studyKind === 'question_practice' ? 40 : 45}
                    quickTargetDayLabel={quickTargetDayLabel}
                    buildPayload={(val) =>
                      buildTopicPayload({ id: null, title: 'Genel Tekrar / Çalışma' }, val, null)
                    }
                    onQuickAddToDay={handleQuickAddPayload}
                    onAddToPool={handleAddPayloadToPool}
                  />
                )}
                {filteredTopics.map((tp) => {
                  const done = isTopicCompleted(tp);
                  // Barkod / konsensüs soru durumu (varsa kalan soru sayısını göster ve varsayılan hedef olarak öner)
                  const qState = activeStudentBook
                    ? resolveBookTopicQuestionState({
                        topicId: tp.id,
                        topicQuestionCounts: activeStudentBook.topicQuestionCounts,
                        topicQuestionProposals: activeStudentBook.topicQuestionProposals,
                        topicQuestionMeta: activeStudentBook.topicQuestionMeta,
                        solvedCountsByTopic: activeStudentBook.solvedCountsByTopic,
                        bookVerificationStatus: activeStudentBook.verificationStatus,
                        actorUid: coachUid,
                      })
                    : null;
                  const remainingHint =
                    qState && qState.totalQuestions > 0
                      ? `${qState.remainingQuestions}/${qState.totalQuestions} kalan soru`
                      : null;
                  const defaultVal =
                    studyKind === 'question_practice'
                      ? qState && qState.remainingQuestions > 0
                        ? Math.min(60, qState.remainingQuestions)
                        : 40
                      : 45;
                  const subItems: TaskLibrarySubtopicItem[] = tp.subtopics.map((st) => ({
                    id: st.id,
                    title: st.title,
                    isCompleted:
                      completedTopicKeys.has(st.id) || completedTopicKeys.has(slugifyTurkishKey(st.title)),
                  }));
                  const rowKey = `lib:${studyKind}:${selectedSubject?.id ?? 'genel'}:${activeStudentBook?.id ?? activeGlobalBook?.id ?? 'none'}:${tp.id}:root`;
                  return (
                    <TaskLibraryTopicRow
                      key={tp.id}
                      title={tp.title}
                      subtitle={activeStudentBook?.title ?? activeGlobalBook?.title ?? null}
                      unitLabel={studyKind === 'question_practice' ? 'Soru' : 'dk'}
                      defaultTargetValue={defaultVal}
                      isCompleted={done}
                      remainingQuestionsHint={remainingHint}
                      subtopics={subItems}
                      isExpanded={Boolean(expandedTopicIds[tp.id])}
                      onToggleExpand={
                        subItems.length > 0
                          ? () =>
                              setExpandedTopicIds((prev) => ({
                                ...prev,
                                [tp.id]: !prev[tp.id],
                              }))
                          : undefined
                      }
                      quickTargetDayLabel={quickTargetDayLabel}
                      isInPool={poolKeysSet.has(rowKey)}
                      buildPayload={(val, sub) => buildTopicPayload(tp, val, sub)}
                      onQuickAddToDay={handleQuickAddPayload}
                      onAddToPool={handleAddPayloadToPool}
                    />
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Masaüstü Sabit / Katlanabilir Sağ Stüdyo Paneli */}
      {isOpen ? (
        <aside
          aria-label="Görev Hazırlama Paneli"
          className="hidden xl:block w-[370px] shrink-0 sticky top-4 max-h-[calc(100dvh-2rem)] print:hidden"
        >
          {panelBody}
        </aside>
      ) : (
        <div className="hidden xl:flex shrink-0 sticky top-4 print:hidden">
          <button
            type="button"
            onClick={onToggleOpen}
            title="Görev Hazırlama panelini aç"
            aria-label="Görev Hazırlama panelini aç"
            className="flex flex-col items-center gap-2 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-3 text-[var(--text-secondary)] shadow-[var(--shadow-sm)] transition-colors hover:border-[var(--accent-primary)] hover:text-[var(--accent-primary)]"
          >
            <PanelRightOpen className="h-4 w-4" aria-hidden="true" />
            <span className="text-[10px] font-bold uppercase tracking-wider [writing-mode:vertical-rl]">
              GÖREV HAZIRLAMA
            </span>
          </button>
        </div>
      )}

      {/* Tablet / Mobil Katlanabilir Çekmece (< xl) */}
      {isOpen && (
        <div className="fixed inset-0 z-[var(--z-modal)] flex justify-end bg-[var(--bg-overlay)] backdrop-blur-[2px] xl:hidden print:hidden">
          <div className="h-full w-full max-w-[400px] p-2 sm:p-3">{panelBody}</div>
        </div>
      )}
    </>
  );
};
