// FILE: src/components/program/WeeklyProgramStudioView.tsx
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CalendarClock, CheckCircle2, Compass, Eye, Info, Lock, ShieldAlert, X } from 'lucide-react';
import { NoStudentSelectedState } from '@/components/context-bar/NoStudentSelectedState';
import { useWeeklyProgramStudio } from '@/hooks/useWeeklyProgramStudio';
import {
  loadStudentProfileDailyRoutines,
  readPersistedTaskPool,
  savePerDayStudentNote,
  saveStudentProfileDailyRoutines,
  writePersistedTaskPool,
  type PersistentTaskPoolItem,
} from '@/lib/services/program-studio-extras.service';
import {
  readStudentStreakSnapshot,
  type LiveWeeklyProgramBlock,
  type StudentStreakSnapshot,
} from '@/lib/services/weekly-program.service';
import { useActiveStudentStore } from '@/lib/stores/activeStudentStore';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useContextStore } from '@/lib/stores/context.store';
import { useI18nStore } from '@/lib/stores/i18n.store';
import { buildStudentSubtitle } from '@/lib/utils/active-student-context';
import { formatIstanbulDateIso } from '@/lib/utils/firestore-safe';
import {
  DEFAULT_PROGRAM_TASK_TYPES,
} from '@/lib/utils/program-calculations';
import {
  buildDefaultDailyRoutinesForLevel,
  computeSplitBlockParts,
  type DynamicDailyRoutineItem,
} from '@/lib/utils/program-routines';
import type { SpacedRepetitionModel } from '@/lib/utils/program-spaced-repetition';
import {
  getDayOfWeekFromIsoDate,
  PROGRAM_DAYS_OF_WEEK,
  type ProgramDayOfWeek,
} from '@/lib/utils/weekly-program-calendar';
import type { WeeklyProgramBlock } from '@/lib/utils/weekly-program-engine';
import { ExamResultPromptModal, type ExamResultPromptContext } from './ExamResultPromptModal';
import type { ProgramCardBlock } from './ProgramBlockCard';
import { ProgramBlockEditorModal, type ProgramBlockEditorDraftValue } from './ProgramBlockEditorModal';
import { ProgramCarryOverModal } from './ProgramCarryOverModal';
import { ProgramCopyWeekModal } from './ProgramCopyWeekModal';
import { ProgramExecutionLogModal, type ProgramExecutionLogSubmitValue } from './ProgramExecutionLogModal';
import { ProgramTemplatesDrawer } from './ProgramTemplatesDrawer';
import { StudentStreakBanner } from './StudentStreakBanner';
import { TaskPoolModal, type TaskPoolInsertOptions } from './TaskPoolModal';
import { ProgramTaskLibrarySidebar } from './ProgramTaskLibrarySidebar';
import {
  buildDraftFromLibraryPayload,
  buildPoolItemFromLibraryPayload,
  type DraggableLibraryTaskPayload,
  type TaskLibraryRepetitionConfig,
} from './task-library/task-library-drag';
import {
  createStagedTaskItem,
  toProgramBlockType,
} from './task-pool/useTaskPoolController';
import {
  createStopwatchSessionId,
  readPersistedStopwatchSession,
  TaskStopwatchWidget,
  writePersistedStopwatchSession,
  type ActiveStopwatchSessionState,
} from './TaskStopwatchWidget';
import { WeeklyProgramBoard } from './WeeklyProgramBoard';
import { WeeklyProgramHeader } from './WeeklyProgramHeader';
import { WeeklyProgramKpiBar } from './WeeklyProgramKpiBar';
import { WeeklyProgramPrintSheet } from './WeeklyProgramPrintSheet';
import { WeeklyProgramRecentHistoryStrip } from './WeeklyProgramRecentHistoryStrip';
import { WeeklyRoutinesAndWorkloadBar } from './WeeklyRoutinesAndWorkloadBar';
import { WeeklySubjectMatrixSection } from './WeeklySubjectMatrixSection';
import { YouTubeDistributorModal } from './YouTubeDistributorModal';

export interface WeeklyProgramStudioViewProps {
  explicitStudentUid?: string | null;
  initialDateIso?: string | null;
  className?: string;
  /** Adım 4.2 DenemeResultModal eklendiğinde doğrudan satır içi deneme sonucu girişi açmak için uzantı kancası */
  onOpenQuickExamResultModal?: (context: ExamResultPromptContext) => void;
  onNavigate?: (path: string) => void;
}

interface EditorModalState {
  isOpen: boolean;
  mode: 'create' | 'edit';
  initialDayOfWeek: ProgramDayOfWeek;
  editingBlock: LiveWeeklyProgramBlock | null;
}

interface FeedbackNotice {
  tone: 'success' | 'info';
  message: string;
}

function normalizeTrackId(trackLabel?: string | null): string | null {
  if (!trackLabel) return null;
  const upper = trackLabel.trim().toUpperCase();
  if (upper.includes('SAY')) return 'SAY';
  if (upper.includes('EA') || upper.includes('EŞİT') || upper.includes('ESIT')) return 'EA';
  if (upper.includes('SÖZ') || upper.includes('SOZ')) return 'SOZ';
  if (upper.includes('DİL') || upper.includes('DIL')) return 'DIL';
  return null;
}

function toLegacyExecutionBlock(b: ProgramCardBlock): WeeklyProgramBlock {
  return (b.status === 'awaiting_result' ? { ...b, status: 'in_progress' } : b) as WeeklyProgramBlock;
}

function resolveTargetExamsRoute(actorRoleId: string | null, studentUid: string): string {
  if (actorRoleId === 'coach') return `/koc/ogrenciler/${encodeURIComponent(studentUid)}/sinav-sonuclari`;
  if (actorRoleId === 'private_tutor') return '/ogretmen/deneme-sonuclari';
  if (actorRoleId === 'institution_admin' || actorRoleId === 'branch_manager') return '/kurum/toplu-deneme-karneleri';
  return '/ogrenci/denemeler';
}

export const WeeklyProgramStudioView: React.FC<WeeklyProgramStudioViewProps> = ({
  explicitStudentUid, initialDateIso, className, onOpenQuickExamResultModal, onNavigate,
}) => {
  const { t } = useI18nStore();
  const authState = useAuthStore();
  const contextState = useContextStore();
  const activeStudentState = useActiveStudentStore();

  const actorUid = authState.firebaseUser?.uid ?? null;
  const actorRoleId = contextState.activeRoleId ?? null;
  const isSuperAdmin = authState.claims.isSuperAdmin === true;
  const hasOrgScope = Boolean(contextState.activeOrgId ?? activeStudentState.actorOrgId);

  const effectiveStudentUid = useMemo(() => {
    const explicit = explicitStudentUid?.trim();
    if (explicit) return explicit;
    return actorRoleId === 'student' ? actorUid : (activeStudentState.selectedStudent?.studentUid ?? null);
  }, [explicitStudentUid, actorRoleId, actorUid, activeStudentState.selectedStudent?.studentUid]);

  const matchedStudent = useMemo(() => {
    if (!effectiveStudentUid) return null;
    if (activeStudentState.selectedStudent?.studentUid === effectiveStudentUid) return activeStudentState.selectedStudent;
    return activeStudentState.selectableStudents.find((item) => item.studentUid === effectiveStudentUid) ?? null;
  }, [effectiveStudentUid, activeStudentState.selectedStudent, activeStudentState.selectableStudents]);

  const studentDisplayName = useMemo(() => {
    if (matchedStudent?.displayName) return matchedStudent.displayName;
    if (actorRoleId === 'student' && effectiveStudentUid === actorUid) {
      const fullName = [authState.profile?.firstName, authState.profile?.lastName].filter(Boolean).join(' ').trim();
      if (fullName) return fullName;
      if (authState.firebaseUser?.displayName) return authState.firebaseUser.displayName;
    }
    return t('weeklyProgram.studio.studentFallbackName');
  }, [matchedStudent?.displayName, actorRoleId, effectiveStudentUid, actorUid, authState.profile?.firstName, authState.profile?.lastName, authState.firebaseUser?.displayName, t]);

  const studentSubtitle = useMemo(() => (matchedStudent ? buildStudentSubtitle(matchedStudent) : null), [matchedStudent]);
  const studentTrackId = useMemo(
    () =>
      normalizeTrackId(
        matchedStudent?.trackLabel ??
          (actorRoleId === 'student' && effectiveStudentUid === actorUid
            ? (authState.profile?.studentProfile?.trackId ?? authState.profile?.studentProfile?.branchCode ?? null)
            : null)
      ),
    [
      matchedStudent?.trackLabel,
      actorRoleId,
      effectiveStudentUid,
      actorUid,
      authState.profile?.studentProfile?.trackId,
      authState.profile?.studentProfile?.branchCode,
    ]
  );
  const studentGradeLabel =
    matchedStudent?.gradeLabel ??
    (actorRoleId === 'student' && effectiveStudentUid === actorUid
      ? (authState.profile?.studentProfile?.gradeId ?? null)
      : null);
  const studio = useWeeklyProgramStudio({ explicitStudentUid: effectiveStudentUid, initialDateIso });

  const isParentReadOnly = actorRoleId === 'parent' || studio.permissions.isReadOnly;
  const isCoachMode = !isParentReadOnly && studio.permissions.canLockBlocks === true;
  const canUseStopwatch = !isParentReadOnly && studio.permissions.canLogExecution && Boolean(actorUid);
  const canWriteStudentNotes = !isParentReadOnly && actorRoleId === 'student' && effectiveStudentUid === actorUid;

  const [activeSubjectFilter, setActiveSubjectFilter] = useState<string | null>(null);
  const [repetitionModel, setRepetitionModel] = useState<SpacedRepetitionModel>('daily_1_3_7_14_30');
  const [persistedTaskPool, setPersistedTaskPool] = useState<PersistentTaskPoolItem[]>([]);
  const [dailyRoutines, setDailyRoutines] = useState<DynamicDailyRoutineItem[]>([]);
  const [isSavingRoutines, setIsSavingRoutines] = useState(false);
  const [editorState, setEditorState] = useState<EditorModalState>({ isOpen: false, mode: 'create', initialDayOfWeek: 1, editingBlock: null });
  const [executionModalBlock, setExecutionModalBlock] = useState<WeeklyProgramBlock | null>(null);
  const [isTemplatesDrawerOpen, setIsTemplatesDrawerOpen] = useState(false);
  const [isCarryOverModalOpen, setIsCarryOverModalOpen] = useState(false);
  const [isCopyWeekModalOpen, setIsCopyWeekModalOpen] = useState(false);
  const [isTaskPoolModalOpen, setIsTaskPoolModalOpen] = useState(false);
  const [isTaskLibraryOpen, setIsTaskLibraryOpen] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    if (window.innerWidth < 1280) return false;
    try {
      const saved = window.localStorage.getItem('focuson_coach_task_library_dock_open');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  const [repetitionConfig, setRepetitionConfig] = useState<TaskLibraryRepetitionConfig>({
    enabled: false,
    startingRepeatLevel: 'level1',
    allowVirtualBooks: true,
  });
  const [isYoutubeDistributorOpen, setIsYoutubeDistributorOpen] = useState(false);
  const [pendingDeleteBlock, setPendingDeleteBlock] = useState<ProgramCardBlock | null>(null);
  const [feedbackNotice, setFeedbackNotice] = useState<FeedbackNotice | null>(null);
  const [studentStreak, setStudentStreak] = useState<StudentStreakSnapshot | null>(null);
  const [activeStopwatch, setActiveStopwatch] = useState<ActiveStopwatchSessionState | null>(null);
  const [stopwatchError, setStopwatchError] = useState<string | null>(null);
  const [examPromptContext, setExamPromptContext] = useState<ExamResultPromptContext | null>(null);

  const todayIstanbulIso = useMemo(() => formatIstanbulDateIso(Date.now()), []);
  const serverBlockIdSet = useMemo(() => new Set(studio.serverProgram.blocks.map((b) => b.id)), [studio.serverProgram.blocks]);
  const blockByIdMap = useMemo(() => new Map(studio.workingBlocks.map((b) => [b.id, b])), [studio.workingBlocks]);
  const legacyBlocks = useMemo<WeeklyProgramBlock[]>(() => studio.workingBlocks.map(toLegacyExecutionBlock), [studio.workingBlocks]);
  const existingDayLoadMinutes = useMemo<Record<number, number>>(() => {
    const loads: Record<number, number> = {};
    for (const day of studio.workingSummary.byDay) loads[day.dayOfWeek] = day.plannedMinutes;
    return loads;
  }, [studio.workingSummary.byDay]);
  const spacedRepetitionBlockCount = useMemo(
    () => studio.workingBlocks.filter((b) => b.spacedRepetitionEnabled && b.blockType !== 'break').length,
    [studio.workingBlocks]
  );
  const todayMetrics = useMemo(
    () => studio.weightedMetrics.byDay.find((d) => d.dateIso === todayIstanbulIso) ?? null,
    [studio.weightedMetrics.byDay, todayIstanbulIso]
  );
  const awaitingExamBlocks = useMemo(
    () => studio.workingBlocks.filter((b) => b.status === 'awaiting_result' && !b.linkedExamResultId),
    [studio.workingBlocks]
  );

  // Öğrenci seri verisini oku (kendi hesabındaysa Auth profilindeki streakInfo ile anında ön-doldur)
  useEffect(() => {
    if (!effectiveStudentUid) { setStudentStreak(null); return; }
    let cancelled = false;
    if (actorRoleId === 'student' && effectiveStudentUid === actorUid && authState.profile?.streakInfo) {
      const si = authState.profile.streakInfo;
      const cur = si.currentStreak ?? si.count ?? 0;
      setStudentStreak({
        currentStreak: cur,
        longestStreak: Math.max(cur, si.longestStreak ?? cur),
        streakFreezeCount: Math.min(3, Math.max(0, si.freezeRights ?? si.freezeCount ?? 0)),
        lastEvaluatedDateIso: si.lastStreakCalculatedDate ?? si.lastActivityDate ?? null,
        lastOutcome: null,
        totalExamPenalties: 0,
      });
    } else {
      setStudentStreak(null);
    }
    readStudentStreakSnapshot(effectiveStudentUid).then((snap) => {
      if (!cancelled && snap) setStudentStreak(snap);
    });
    return () => { cancelled = true; };
  }, [effectiveStudentUid, actorRoleId, actorUid, authState.profile?.streakInfo]);

  // Kalıcı kronometre oturumunu yalnızca yürütme yetkisi varken geri yükle
  useEffect(() => {
    if (!canUseStopwatch || !actorUid) { setActiveStopwatch(null); return; }
    const saved = readPersistedStopwatchSession(actorUid);
    setActiveStopwatch(saved && (!effectiveStudentUid || saved.studentUid === effectiveStudentUid) ? saved : null);
  }, [canUseStopwatch, actorUid, effectiveStudentUid]);

  const handleUpdateStopwatch = useCallback((next: ActiveStopwatchSessionState | null) => {
    setActiveStopwatch(next);
    setStopwatchError(null);
    if (actorUid) writePersistedStopwatchSession(actorUid, next);
  }, [actorUid]);

  // Kalıcı görev havuzunu öğrenci + koç bağlamına göre geri yükle
  useEffect(() => {
    if (isParentReadOnly || !actorUid || !effectiveStudentUid) {
      setPersistedTaskPool([]);
      return;
    }
    setPersistedTaskPool(readPersistedTaskPool(actorUid, effectiveStudentUid));
  }, [isParentReadOnly, actorUid, effectiveStudentUid]);

  const handleChangeTaskPool = useCallback(
    (next: PersistentTaskPoolItem[]) => {
      setPersistedTaskPool(next);
      writePersistedTaskPool(actorUid, effectiveStudentUid, next);
    },
    [actorUid, effectiveStudentUid]
  );

  // Öğrencinin sınıf seviyesine ve profiline göre dinamik günlük rutinleri yükle
  useEffect(() => {
    if (!effectiveStudentUid) {
      setDailyRoutines([]);
      return;
    }
    let cancelled = false;
    loadStudentProfileDailyRoutines(effectiveStudentUid).then((res) => {
      if (cancelled) return;
      if (res.dailyRoutines && res.dailyRoutines.length > 0) {
        setDailyRoutines(res.dailyRoutines);
      } else {
        setDailyRoutines(
          buildDefaultDailyRoutinesForLevel({
            gradeId: res.gradeId ?? matchedStudent?.gradeLabel ?? null,
            trackId: res.branchCode ?? studentTrackId,
            availableTaskTypes: studio.availableTaskTypes,
          })
        );
      }
    });
    return () => { cancelled = true; };
  }, [effectiveStudentUid, matchedStudent?.gradeLabel, studentTrackId, studio.availableTaskTypes]);

  useEffect(() => { setActiveSubjectFilter(null); setPendingDeleteBlock(null); }, [effectiveStudentUid, studio.weekDescriptor.weekStartIso]);
  useEffect(() => {
    if (!feedbackNotice) return;
    const timer = window.setTimeout(() => setFeedbackNotice(null), 4600);
    return () => window.clearTimeout(timer);
  }, [feedbackNotice]);
  useEffect(() => {
    if (!studio.hasUnsavedChanges) return;
    const onUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [studio.hasUnsavedChanges]);

  const showNotice = useCallback((tone: 'success' | 'info', message: string) => setFeedbackNotice({ tone, message }), []);
  const handleOpenCreateBlock = useCallback((dayOfWeek: ProgramDayOfWeek) => {
    if (isParentReadOnly) return;
    setEditorState({ isOpen: true, mode: 'create', initialDayOfWeek: dayOfWeek, editingBlock: null });
  }, [isParentReadOnly]);
  const handleOpenEditBlock = useCallback((block: ProgramCardBlock) => {
    if (isParentReadOnly) return;
    const fullBlock = blockByIdMap.get(block.id) ?? (block as LiveWeeklyProgramBlock);
    setEditorState({ isOpen: true, mode: 'edit', initialDayOfWeek: fullBlock.dayOfWeek, editingBlock: fullBlock });
  }, [isParentReadOnly, blockByIdMap]);

  const handleSubmitBlockEditor = useCallback((value: ProgramBlockEditorDraftValue) => {
    const isStudentExtraTask =
      editorState.mode === 'create' &&
      actorRoleId === 'student' &&
      studio.hasActiveCoachLink;
    const payload = isStudentExtraTask ? { ...value, isExtra: true } : value;
    const ok = editorState.mode === 'edit' && editorState.editingBlock
      ? studio.updateDraftBlock(editorState.editingBlock.id, payload)
      : studio.addDraftBlock(payload);
    if (ok) setEditorState((prev) => ({ ...prev, isOpen: false, editingBlock: null }));
  }, [editorState.mode, editorState.editingBlock, actorRoleId, studio]);

  const handleSubmitMultipleBlocks = useCallback((values: readonly ProgramBlockEditorDraftValue[]) => {
    let addedCount = 0;
    for (const draft of values) {
      if (studio.addDraftBlock(draft)) addedCount += 1;
    }
    if (addedCount > 0) {
      setEditorState((prev) => ({ ...prev, isOpen: false, editingBlock: null }));
      showNotice('success', `${addedCount} video görevi haftalık programa eklendi.`);
    }
  }, [studio, showNotice]);

  const handleToggleStudentSelfProgramTasks = useCallback(async (next: boolean) => {
    const ok = await studio.toggleStudentSelfProgramTasks(next);
    if (ok) {
      showNotice(
        'info',
        next
          ? 'Öğrencinin kendi ekstra görevlerini ekleme izni açıldı.'
          : 'Öğrencinin kendi ekstra görevlerini ekleme izni kapatıldı.'
      );
    }
  }, [studio, showNotice]);

  const navigateInternal = useCallback((url: string) => {
    if (onNavigate) {
      onNavigate(url);
    } else if (typeof window !== 'undefined') {
      window.history.pushState(null, '', url);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }
  }, [onNavigate]);

  const useCoachRightTaskPool = isCoachMode && !isParentReadOnly && studio.permissions.canManagePlan;

  const setTaskLibraryDocked = useCallback((next: boolean | ((prev: boolean) => boolean)) => {
    setIsTaskLibraryOpen((prev) => {
      const resolved = typeof next === 'function' ? next(prev) : next;
      if (typeof window !== 'undefined' && window.innerWidth >= 1280) {
        try {
          window.localStorage.setItem('focuson_coach_task_library_dock_open', resolved ? '1' : '0');
        } catch {
          // Depolama erişilemiyorsa yalnızca bellek içi durum kullanılır.
        }
      }
      return resolved;
    });
  }, []);

  const resolveSlotWeekdayLabel = useCallback(
    (slotDow: ProgramDayOfWeek): string => {
      const dayEntry = studio.weekDescriptor.days.find((d) => d.dayOfWeek === slotDow);
      const realDow = dayEntry ? getDayOfWeekFromIsoDate(dayEntry.dateIso) : slotDow;
      return t(`weeklyProgram.days.${realDow}`);
    },
    [studio.weekDescriptor.days, t]
  );

  const handleAssignPoolItemToDay = useCallback(
    (item: PersistentTaskPoolItem, targetDayOfWeek: ProgramDayOfWeek) => {
      if (isParentReadOnly) return;
      const cfg =
        studio.availableTaskTypes.find((c) => c.id === item.taskTypeId) ??
        DEFAULT_PROGRAM_TASK_TYPES[item.blockType] ??
        DEFAULT_PROGRAM_TASK_TYPES.study;
      const blockType = toProgramBlockType(cfg.id);
      const isBreak = blockType === 'break';
      const plannedMinutes = Math.min(360, Math.max(5, Math.trunc(item.suggestedMinutes ?? 45)));
      const targetQuestions =
        isBreak || cfg.measurementMode === 'boolean'
          ? 0
          : Math.min(500, Math.max(0, Math.trunc(item.suggestedQuestions ?? 0)));

      const ok = studio.addDraftBlock({
        dayOfWeek: targetDayOfWeek,
        blockType,
        taskTypeId: cfg.id,
        measurementMode: cfg.measurementMode,
        weight: isBreak ? 0 : cfg.defaultWeight,
        requiresExamResultOnComplete: !isBreak && cfg.requiresExamResultOnComplete,
        title: item.title,
        levelId: item.levelId,
        subjectId: item.subjectId,
        subjectTitle: item.subjectTitle,
        topicId: item.topicId,
        topicTitle: item.topicTitle,
        subtopicIds: [...item.subtopicIds],
        bookId: item.bookId,
        bookTitle: item.bookTitle,
        resourceId: item.resourceId,
        resourceTitle: item.resourceTitle,
        videoId: item.videoId ?? null,
        videoUrl: item.videoUrl ?? null,
        channelTitle: item.channelTitle ?? null,
        startTime: null,
        endTime: null,
        plannedMinutes,
        targetQuestions,
        lockedByCoach: isCoachMode,
        spacedRepetitionEnabled: repetitionConfig.enabled && !isBreak && blockType !== 'mock_exam' && blockType !== 'video_lesson',
        repetitionModel: repetitionConfig.enabled ? 'milestone_4w_12w' : null,
        repetitionStartStep: repetitionConfig.enabled ? repetitionConfig.startingRepeatLevel : null,
        allowVirtualBooks: repetitionConfig.enabled ? repetitionConfig.allowVirtualBooks : undefined,
        coachNote: null,
      });
      if (ok) {
        handleChangeTaskPool(persistedTaskPool.filter((p) => p.key !== item.key));
        showNotice('success', `"${item.title}" ${resolveSlotWeekdayLabel(targetDayOfWeek)} gününe taşındı.`);
      }
    },
    [isParentReadOnly, studio, isCoachMode, repetitionConfig, handleChangeTaskPool, persistedTaskPool, showNotice, resolveSlotWeekdayLabel]
  );

  const handleMoveBlockToPool = useCallback(
    (block: ProgramCardBlock) => {
      if (isParentReadOnly || !useCoachRightTaskPool) return;
      const src = blockByIdMap.get(block.id) ?? (block as LiveWeeklyProgramBlock);
      if (!studio.canEditBlock(src)) return;
      const poolItem = createStagedTaskItem({
        key: `fromblk:${src.id}:${Date.now()}`,
        title: src.title,
        blockType: src.blockType,
        taskTypeId: src.taskTypeId ?? src.blockType,
        levelId: src.levelId ?? null,
        subjectId: src.subjectId ?? null,
        subjectTitle: src.subjectTitle ?? null,
        topicId: src.topicId ?? null,
        topicTitle: src.topicTitle ?? null,
        subtopicIds: [...src.subtopicIds],
        bookId: src.bookId ?? null,
        bookTitle: src.bookTitle ?? null,
        resourceId: src.resourceId ?? null,
        resourceTitle: src.resourceTitle ?? null,
        videoId: src.videoId ?? null,
        videoUrl: src.videoUrl ?? null,
        channelTitle: src.channelTitle ?? null,
        suggestedMinutes: src.plannedMinutes,
        suggestedQuestions: src.targetQuestions,
      });
      studio.deleteDraftBlock(src.id);
      handleChangeTaskPool([poolItem, ...persistedTaskPool]);
      showNotice('info', `"${src.title}" Havuz'a geri alındı.`);
    },
    [isParentReadOnly, useCoachRightTaskPool, blockByIdMap, studio, handleChangeTaskPool, persistedTaskPool, showNotice]
  );

  const handleAddPoolItem = useCallback(
    (item: PersistentTaskPoolItem) => {
      if (persistedTaskPool.some((p) => p.key === item.key)) {
        showNotice('info', `"${item.title}" zaten Havuz'da bulunuyor.`);
        return;
      }
      handleChangeTaskPool([item, ...persistedTaskPool]);
      showNotice('success', `"${item.title}" Havuz'a eklendi.`);
    },
    [persistedTaskPool, handleChangeTaskPool, showNotice]
  );

  const handleDropLibraryItemToPool = useCallback(
    (payload: DraggableLibraryTaskPayload) => {
      if (isParentReadOnly || !useCoachRightTaskPool) return;
      handleAddPoolItem(buildPoolItemFromLibraryPayload(payload));
    },
    [isParentReadOnly, useCoachRightTaskPool, handleAddPoolItem]
  );

  const handleDropLibraryItemToDay = useCallback(
    (payload: DraggableLibraryTaskPayload, targetDayOfWeek: ProgramDayOfWeek) => {
      if (isParentReadOnly) return;
      const draft = buildDraftFromLibraryPayload({
        payload,
        targetDayOfWeek,
        availableTaskTypes: studio.availableTaskTypes,
        repetitionConfig,
        canLockBlocks: isCoachMode,
      });
      if (studio.addDraftBlock(draft)) {
        const repSuffix = draft.spacedRepetitionEnabled ? ' (Tekrar planı aktif)' : '';
        showNotice('success', `"${draft.title}" ${resolveSlotWeekdayLabel(targetDayOfWeek)} gününe eklendi${repSuffix}.`);
      }
    },
    [isParentReadOnly, studio, repetitionConfig, isCoachMode, showNotice, resolveSlotWeekdayLabel]
  );

  const handleQuickAddLibraryDraft = useCallback(
    (draft: ProgramBlockEditorDraftValue) => {
      if (isParentReadOnly) return;
      if (studio.addDraftBlock(draft)) {
        const repSuffix = draft.spacedRepetitionEnabled ? ' (Tekrar planı aktif)' : '';
        showNotice('success', `"${draft.title}" ${resolveSlotWeekdayLabel(draft.dayOfWeek)} gününe eklendi${repSuffix}.`);
      }
    },
    [isParentReadOnly, studio, showNotice, resolveSlotWeekdayLabel]
  );

  const handleRemovePoolItem = useCallback(
    (key: string) => {
      handleChangeTaskPool(persistedTaskPool.filter((p) => p.key !== key));
    },
    [handleChangeTaskPool, persistedTaskPool]
  );

  const handleClearPool = useCallback(() => {
    handleChangeTaskPool([]);
  }, [handleChangeTaskPool]);

  const handleInsertTaskPoolBlocks = useCallback((draftBlocks: readonly ProgramBlockEditorDraftValue[], options?: TaskPoolInsertOptions) => {
    if (options?.replaceSelectedDays && options.replaceSelectedDays.length > 0) {
      const targetSet = new Set<ProgramDayOfWeek>(options.replaceSelectedDays);
      for (const blk of studio.workingBlocks) {
        if (
          targetSet.has(blk.dayOfWeek) &&
          blk.status === 'planned' &&
          studio.canEditBlock(blk)
        ) {
          studio.deleteDraftBlock(blk.id);
        }
      }
    }
    if (options?.replaceResourceIdOnDays && options.replaceResourceIdOnDays.days.length > 0) {
      const targetSet = new Set<ProgramDayOfWeek>(options.replaceResourceIdOnDays.days);
      const targetResId = options.replaceResourceIdOnDays.resourceId;
      for (const blk of studio.workingBlocks) {
        if (
          targetSet.has(blk.dayOfWeek) &&
          blk.status === 'planned' &&
          blk.resourceId === targetResId &&
          studio.canEditBlock(blk)
        ) {
          studio.deleteDraftBlock(blk.id);
        }
      }
    }
    let addedCount = 0;
    for (const draft of draftBlocks) if (studio.addDraftBlock(draft)) addedCount += 1;
    if (options?.clearPoolAfterInsert) {
      handleChangeTaskPool([]);
    }
    if (!options?.keepPanelOpen) {
      setIsTaskPoolModalOpen(false);
    }
    if (addedCount > 0) showNotice('success', t('weeklyProgram.taskPool.insertedNotice', { count: addedCount }));
  }, [studio, handleChangeTaskPool, showNotice, t]);

  const handleMoveBlockToDay = useCallback(
    (blockId: string, targetDayOfWeek: ProgramDayOfWeek, targetIndex?: number) => {
      if (isParentReadOnly) return;
      studio.moveDraftBlock(blockId, targetDayOfWeek, undefined, undefined, targetIndex);
    },
    [isParentReadOnly, studio]
  );

  const handleQuickUpdateTarget = useCallback(
    (block: ProgramCardBlock, patch: { targetQuestions?: number; plannedMinutes?: number }) => {
      if (isParentReadOnly) return;
      studio.updateDraftBlock(block.id, patch);
    },
    [isParentReadOnly, studio]
  );

  const handleSplitAcrossDays = useCallback(
    (block: ProgramCardBlock, targetDays: readonly ProgramDayOfWeek[]) => {
      if (isParentReadOnly) return;
      const src = blockByIdMap.get(block.id) ?? (block as LiveWeeklyProgramBlock);
      const parts = computeSplitBlockParts({ sourceBlock: src, targetDays });
      if (parts.length <= 1) return;
      const [first, ...rest] = parts;
      studio.updateDraftBlock(src.id, {
        dayOfWeek: first.dayOfWeek,
        title: first.title,
        plannedMinutes: first.plannedMinutes,
        targetQuestions: first.targetQuestions,
        splitIndex: 1,
        totalSplits: parts.length,
      });
      rest.forEach((part, idx) => {
        studio.addDraftBlock({
          dayOfWeek: part.dayOfWeek,
          blockType: src.blockType,
          taskTypeId: src.taskTypeId ?? null,
          measurementMode: src.measurementMode ?? null,
          weight: src.weight ?? null,
          requiresExamResultOnComplete: src.requiresExamResultOnComplete ?? false,
          title: part.title,
          levelId: src.levelId,
          subjectId: src.subjectId,
          subjectTitle: src.subjectTitle,
          topicId: src.topicId,
          topicTitle: src.topicTitle,
          subtopicIds: [...src.subtopicIds],
          bookId: src.bookId ?? null,
          bookTitle: src.bookTitle ?? null,
          resourceId: src.resourceId,
          resourceTitle: src.resourceTitle,
          videoId: src.videoId ?? null,
          videoUrl: src.videoUrl ?? null,
          channelTitle: src.channelTitle ?? null,
          splitIndex: idx + 2,
          totalSplits: parts.length,
          startTime: src.startTime,
          endTime: src.endTime,
          plannedMinutes: part.plannedMinutes,
          targetQuestions: part.targetQuestions,
          lockedByCoach: studio.permissions.canLockBlocks ? src.lockedByCoach : false,
          spacedRepetitionEnabled: false,
          coachNote: studio.permissions.canWriteCoachNotes ? src.coachNote : null,
        });
      });
      showNotice('info', `Görev ${parts.length} güne bölündü.`);
    },
    [isParentReadOnly, blockByIdMap, studio, showNotice]
  );

  const handleSaveDailyRoutines = useCallback(async () => {
    if (isParentReadOnly || !effectiveStudentUid || isSavingRoutines) return;
    setIsSavingRoutines(true);
    try {
      const ok = await saveStudentProfileDailyRoutines(effectiveStudentUid, dailyRoutines);
      showNotice(ok ? 'success' : 'info', ok ? 'Günlük rutinler öğrenci profiline kaydedildi.' : 'Rutinler kaydedilemedi.');
    } finally {
      setIsSavingRoutines(false);
    }
  }, [isParentReadOnly, effectiveStudentUid, isSavingRoutines, dailyRoutines, showNotice]);

  const handleApplyDailyRoutinesToWeek = useCallback(
    (selected: readonly DynamicDailyRoutineItem[]) => {
      if (isParentReadOnly || selected.length === 0) return;
      let addedCount = 0;
      for (const dow of PROGRAM_DAYS_OF_WEEK) {
        const dayExistingTitles = new Set(
          studio.workingBlocks
            .filter((b) => b.dayOfWeek === dow && b.status !== 'carried_over')
            .map((b) => b.title.trim().toLocaleLowerCase('tr-TR'))
        );
        for (const rt of selected) {
          const normTitle = rt.title.trim().toLocaleLowerCase('tr-TR');
          if (dayExistingTitles.has(normTitle)) continue;
          const ok = studio.addDraftBlock({
            dayOfWeek: dow,
            blockType: rt.blockType,
            taskTypeId: rt.taskTypeId,
            title: rt.title,
            subjectTitle: rt.subjectTitle,
            plannedMinutes: rt.plannedMinutes,
            targetQuestions: rt.unit === 'questions' ? rt.targetCount : 0,
            lockedByCoach: isCoachMode,
          });
          if (ok) {
            dayExistingTitles.add(normTitle);
            addedCount += 1;
          }
        }
      }
      showNotice(
        addedCount > 0 ? 'success' : 'info',
        addedCount > 0
          ? `${addedCount} rutin bloğu 7 güne eklendi.`
          : 'Seçili rutinler tüm günlerde zaten mevcut.'
      );
    },
    [isParentReadOnly, studio, isCoachMode, showNotice]
  );

  const handleSaveDayStudentNote = useCallback(
    async (_dayOfWeek: ProgramDayOfWeek, dateIso: string, value: string) => {
      if (!canWriteStudentNotes || !effectiveStudentUid) return;
      const ok = await savePerDayStudentNote({
        studentUid: effectiveStudentUid,
        orgId: contextState.activeOrgId ?? activeStudentState.actorOrgId ?? null,
        dateIso,
        note: value,
      });
      if (ok) showNotice('success', 'Günlük notunuz kaydedildi.');
    },
    [canWriteStudentNotes, effectiveStudentUid, contextState.activeOrgId, activeStudentState.actorOrgId, showNotice]
  );

  const handleDuplicateBlock = useCallback((block: ProgramCardBlock, targetDayOfWeek: ProgramDayOfWeek) => {
    if (isParentReadOnly) return;
    const src = blockByIdMap.get(block.id) ?? (block as LiveWeeklyProgramBlock);
    const ok = studio.addDraftBlock({
      dayOfWeek: targetDayOfWeek, blockType: src.blockType, taskTypeId: src.taskTypeId ?? null,
      measurementMode: src.measurementMode ?? null, weight: src.weight ?? null,
      requiresExamResultOnComplete: src.requiresExamResultOnComplete ?? false, title: src.title,
      levelId: src.levelId, subjectId: src.subjectId, subjectTitle: src.subjectTitle,
      topicId: src.topicId, topicTitle: src.topicTitle, subtopicIds: [...src.subtopicIds],
      bookId: src.bookId ?? null, bookTitle: src.bookTitle ?? null,
      resourceId: src.resourceId, resourceTitle: src.resourceTitle,
      videoId: src.videoId ?? null, videoUrl: src.videoUrl ?? null, channelTitle: src.channelTitle ?? null,
      startTime: src.startTime, endTime: src.endTime, plannedMinutes: src.plannedMinutes, targetQuestions: src.targetQuestions,
      lockedByCoach: studio.permissions.canLockBlocks ? src.lockedByCoach : false,
      spacedRepetitionEnabled: studio.permissions.canLockBlocks ? Boolean(src.spacedRepetitionEnabled) : false,
      spacedRepetitionSourceBlockId: null, spacedRepetitionOffsetDays: null,
      coachNote: studio.permissions.canWriteCoachNotes ? src.coachNote : null,
      status: 'planned', actualMinutes: 0, completedQuestions: 0, correctCount: null, wrongCount: null, blankCount: null,
      studentReflection: null, awaitingResultSinceIso: null, linkedExamResultId: null, examPenaltyAppliedAtIso: null,
      stopwatchSecondsTotal: 0, stopwatchSessionCount: 0, lastStopwatchAtMs: null, carriedFromWeekStartIso: null, carriedFromBlockId: null,
    });
    if (ok) showNotice('info', t('weeklyProgram.block.duplicatedNotice', { day: resolveSlotWeekdayLabel(targetDayOfWeek) }));
  }, [isParentReadOnly, blockByIdMap, studio, showNotice, t, resolveSlotWeekdayLabel]);

  const handleRequestDeleteBlock = useCallback((block: ProgramCardBlock) => {
    if (isParentReadOnly) return;
    if (block.status === 'completed' || block.status === 'partial' || block.status === 'awaiting_result') {
      setPendingDeleteBlock(block);
      return;
    }
    studio.deleteDraftBlock(block.id);
  }, [isParentReadOnly, studio]);

  const handleConfirmDeleteBlock = useCallback(() => {
    if (!pendingDeleteBlock) return;
    studio.deleteDraftBlock(pendingDeleteBlock.id);
    setPendingDeleteBlock(null);
  }, [pendingDeleteBlock, studio]);

  const openExamPromptForBlock = useCallback((block: ProgramCardBlock, triggeredByCompletionLock: boolean) => {
    if (isParentReadOnly || !effectiveStudentUid) return;
    const fullBlock = blockByIdMap.get(block.id) ?? (block as LiveWeeklyProgramBlock);
    setExamPromptContext({
      programId: studio.serverProgram.id,
      studentUid: effectiveStudentUid,
      weekStartIso: studio.weekDescriptor.weekStartIso,
      block: fullBlock,
      triggeredByCompletionLock,
    });
  }, [isParentReadOnly, effectiveStudentUid, blockByIdMap, studio.serverProgram.id, studio.weekDescriptor.weekStartIso]);

  const handleToggleComplete = useCallback(async (block: ProgramCardBlock) => {
    if (isParentReadOnly) return;
    const nextStatus = block.status === 'completed' ? 'planned' : 'completed';
    const actualMinutes = nextStatus === 'completed' ? Math.max(block.actualMinutes, block.plannedMinutes) : 0;
    const completedQuestions = nextStatus === 'completed' ? Math.max(block.completedQuestions, block.targetQuestions) : 0;
    if (!serverBlockIdSet.has(block.id)) {
      studio.updateDraftBlock(block.id, { status: nextStatus, actualMinutes, completedQuestions });
      showNotice('info', t('weeklyProgram.studio.draftExecutionNotice'));
      return;
    }
    const res = await studio.logBlockExecution({ blockId: block.id, status: nextStatus, actualMinutes, completedQuestions });
    if (res?.requiresExamResultEntry === true && effectiveStudentUid) {
      const merged = { ...(blockByIdMap.get(res.blockId) ?? (block as LiveWeeklyProgramBlock)), ...(res.block as Partial<LiveWeeklyProgramBlock>) };
      setExamPromptContext({
        programId: res.programId, studentUid: effectiveStudentUid, weekStartIso: res.weekStartIso,
        block: merged, triggeredByCompletionLock: Boolean(res.lockedToAwaitingResult),
      });
    }
  }, [isParentReadOnly, serverBlockIdSet, studio, showNotice, t, effectiveStudentUid, blockByIdMap]);

  const handleSubmitExecution = useCallback(async (value: ProgramExecutionLogSubmitValue) => {
    if (isParentReadOnly) return;
    if (!serverBlockIdSet.has(value.blockId)) {
      studio.updateDraftBlock(value.blockId, {
        status: value.status, actualMinutes: value.actualMinutes, completedQuestions: value.completedQuestions,
        correctCount: value.correctCount, wrongCount: value.wrongCount, blankCount: value.blankCount,
        studentReflection: value.studentReflection,
      });
      setExecutionModalBlock(null);
      showNotice('info', t('weeklyProgram.studio.draftExecutionNotice'));
      return;
    }
    const res = await studio.logBlockExecution(value);
    if (res) {
      setExecutionModalBlock(null);
      if (res.requiresExamResultEntry === true && effectiveStudentUid) {
        const merged = { ...(blockByIdMap.get(res.blockId) ?? (res.block as unknown as LiveWeeklyProgramBlock)), ...(res.block as Partial<LiveWeeklyProgramBlock>) };
        setExamPromptContext({
          programId: res.programId, studentUid: effectiveStudentUid, weekStartIso: res.weekStartIso,
          block: merged, triggeredByCompletionLock: Boolean(res.lockedToAwaitingResult),
        });
      }
    }
  }, [isParentReadOnly, serverBlockIdSet, studio, showNotice, t, effectiveStudentUid, blockByIdMap]);

  const handleStartStopwatch = useCallback((block: ProgramCardBlock) => {
    if (!canUseStopwatch || !effectiveStudentUid) return;
    if (!serverBlockIdSet.has(block.id)) {
      showNotice('info', t('weeklyProgram.stopwatch.draftBlockCannotStart'));
      return;
    }
    if (activeStopwatch && activeStopwatch.blockId !== block.id) {
      showNotice('info', t('weeklyProgram.stopwatch.alreadyRunningNotice'));
      return;
    }
    if (activeStopwatch && activeStopwatch.blockId === block.id) return;
    const now = Date.now();
    handleUpdateStopwatch({
      sessionId: createStopwatchSessionId(),
      studentUid: effectiveStudentUid,
      weekStartIso: studio.weekDescriptor.weekStartIso,
      blockId: block.id,
      blockTitle: block.title,
      subjectTitle: block.subjectTitle ?? null,
      plannedMinutes: block.plannedMinutes,
      existingStopwatchSeconds: block.stopwatchSecondsTotal ?? 0,
      startedAtMs: now,
      accumulatedSeconds: 0,
      runningSinceMs: now,
    });
  }, [canUseStopwatch, effectiveStudentUid, serverBlockIdSet, activeStopwatch, studio.weekDescriptor.weekStartIso, handleUpdateStopwatch, showNotice, t]);

  const handleCommitStopwatchSession = useCallback(async (payload: {
    studentUid: string; weekStartIso: string; blockId: string; sessionId: string;
    startedAtMs: number; endedAtMs: number; elapsedSeconds: number; studentNote: string | null;
  }): Promise<boolean> => {
    if (!canUseStopwatch) return false;
    setStopwatchError(null);
    const res = await studio.logStopwatchSession({
      blockId: payload.blockId, sessionId: payload.sessionId, startedAtMs: payload.startedAtMs,
      endedAtMs: payload.endedAtMs, elapsedSeconds: payload.elapsedSeconds,
      studentNote: payload.studentNote, autoMarkInProgress: true,
    });
    if (!res) {
      setStopwatchError(t('weeklyProgram.errors.UNKNOWN'));
      return false;
    }
    showNotice('success', t('weeklyProgram.stopwatch.loggedSuccessNotice', { minutes: Math.max(1, res.addedMinutes) }));
    return true;
  }, [canUseStopwatch, studio, showNotice, t]);

  const handleSavePlan = useCallback(async (forceOverwrite = false) => {
    const res = await studio.savePlanDraft({ forceOverwrite });
    if (res) showNotice('success', t('weeklyProgram.studio.savedSuccess'));
  }, [studio, showNotice, t]);

  const handleSaveCoachDraft = useCallback(async (forceOverwrite = false) => {
    const res = await studio.saveCoachDraft({ forceOverwrite });
    if (res) showNotice('success', t('weeklyProgram.studio.draftSavedSuccess'));
  }, [studio, showNotice, t]);

  const handlePublishProgram = useCallback(async (options: {
    applySpacedRepetition: boolean;
    repetitionModel: SpacedRepetitionModel;
    syncBooksOnPublish: boolean;
    notifyStudent: boolean;
  }) => {
    const effectiveModel: SpacedRepetitionModel = repetitionConfig.enabled
      ? 'milestone_4w_12w'
      : options.repetitionModel;
    const res = await studio.publishProgram({
      ...options,
      repetitionModel: effectiveModel,
      startingRepeatLevel: repetitionConfig.startingRepeatLevel,
      allowVirtualBooks: repetitionConfig.allowVirtualBooks,
    });
    if (!res) return;
    const baseMsg =
      res.spacedRepetitionCreatedCount > 0
        ? t('weeklyProgram.studio.publishedWithSpacedRepSuccess', { count: res.spacedRepetitionCreatedCount })
        : t('weeklyProgram.studio.publishedSuccess');
    const bookSuffix =
      typeof res.syncedBookCount === 'number' && res.syncedBookCount > 0
        ? ` (${res.syncedBookCount} kitap takibine işlendi)`
        : '';
    showNotice('success', `${baseMsg}${bookSuffix}`);
  }, [studio, repetitionConfig, showNotice, t]);

  const handleConfirmCopyWeek = useCallback(async (input: {
    targetWeekStartIso: string; mode: 'replace_planned' | 'merge_append';
    targetDestination: 'draft' | 'published'; includeSpacedRepetitionBlocks: boolean;
    lockCopiedBlocks: boolean; navigateAfter: boolean;
  }) => {
    const res = await studio.copyWeek(input);
    if (!res) return;
    setIsCopyWeekModalOpen(false);
    showNotice('success', t('weeklyProgram.studio.copiedSuccess', { count: res.copiedCount }));
  }, [studio, showNotice, t]);

  const handleConfirmCarryOver = useCallback(async (input: {
    blockIds: string[]; targetDayStrategy: 'preserve_day' | 'start_of_week';
    markSourceAsCarriedOver: boolean; navigateAfter: boolean;
  }) => {
    const res = await studio.carryOverToNextWeek({
      blockIds: input.blockIds,
      targetDayStrategy: input.targetDayStrategy,
      markSourceAsCarriedOver: input.markSourceAsCarriedOver,
      navigateAfter: input.navigateAfter,
    });
    if (!res) return;
    setIsCarryOverModalOpen(false);
    showNotice(
      res.carriedCount > 0 ? 'success' : 'info',
      res.carriedCount > 0
        ? t('weeklyProgram.studio.carryOverSuccess', { count: res.carriedCount })
        : t('weeklyProgram.studio.carryOverNothingNew')
    );
  }, [studio, showNotice, t]);

  const handleApplyTemplate = useCallback(async (input: {
    templateId: string; mode: 'replace_planned' | 'merge_append'; lockAppliedBlocks: boolean;
  }) => {
    const res = await studio.applyTemplate(input);
    if (!res) return;
    setIsTemplatesDrawerOpen(false);
    showNotice('success', t('weeklyProgram.studio.templateAppliedSuccess', { count: res.addedCount }));
  }, [studio, showNotice, t]);

  if (!effectiveStudentUid) return <NoStudentSelectedState />;

  if (!studio.isLoadingProgram && !studio.permissions.canView) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-12 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--status-danger-soft)] text-[var(--status-danger)]">
          <ShieldAlert className="h-6 w-6" aria-hidden="true" />
        </div>
        <h2 className="text-base font-semibold text-[var(--text-primary)]">{t('weeklyProgram.studio.unauthorizedTitle')}</h2>
        <p className="max-w-md text-xs text-[var(--text-muted)]">{t('weeklyProgram.studio.unauthorizedDesc')}</p>
      </div>
    );
  }

  const localizedError = studio.lastError ? t(`weeklyProgram.errors.${studio.lastError.code}`) : null;
  const isSoloStudentMode =
    !isParentReadOnly && actorRoleId === 'student' && effectiveStudentUid === actorUid && !studio.hasActiveCoachLink;
  const isCoachLinkedStudentLocked =
    !isParentReadOnly &&
    actorRoleId === 'student' &&
    effectiveStudentUid === actorUid &&
    studio.hasActiveCoachLink &&
    !studio.permissions.canManagePlan;
  const showUnpublishedEmptyState =
    !isCoachMode &&
    studio.hasActiveCoachLink &&
    !studio.isLoadingProgram &&
    studio.publishState === 'draft' &&
    studio.workingBlocks.length === 0 &&
    !studio.permissions.canManagePlan;
  const targetExamsRoute = resolveTargetExamsRoute(actorRoleId, effectiveStudentUid);

  return (
    <div className={`min-w-0 ${className ?? ''}`}>
      <div className="focuson-weekly-studio-screen flex flex-col gap-4 min-w-0">
        {feedbackNotice && (
          <div role="status" className={`flex items-center justify-between gap-2 rounded-[var(--radius-md)] border px-3.5 py-2.5 text-xs font-medium ${feedbackNotice.tone === 'success' ? 'border-[var(--status-success)] bg-[var(--status-success-soft)] text-[var(--status-success)]' : 'border-[var(--accent-primary)] bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]'}`}>
            <div className="flex items-center gap-2 min-w-0">
              {feedbackNotice.tone === 'success' ? <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" /> : <Info className="h-4 w-4 shrink-0" aria-hidden="true" />}
              <span>{feedbackNotice.message}</span>
            </div>
            <button type="button" onClick={() => setFeedbackNotice(null)} aria-label={t('weeklyProgram.header.dismissError')} className="rounded p-1 hover:opacity-75">
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {pendingDeleteBlock && !isParentReadOnly && (
          <div role="alertdialog" className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-md)] border border-[var(--status-warning)] bg-[var(--status-warning-soft)] px-3.5 py-2.5 text-xs">
            <div className="flex items-start gap-2 min-w-0">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--status-warning)]" aria-hidden="true" />
              <div className="min-w-0">
                <p className="font-semibold text-[var(--text-primary)]">{t('weeklyProgram.studio.deleteCompletedTitle')}</p>
                <p className="text-[var(--text-secondary)]">{t('weeklyProgram.studio.deleteCompletedDesc', { title: pendingDeleteBlock.title })}</p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button type="button" onClick={() => setPendingDeleteBlock(null)} className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)]">{t('weeklyProgram.studio.cancelDeleteButton')}</button>
              <button type="button" onClick={handleConfirmDeleteBlock} className="rounded-[var(--radius-sm)] bg-[var(--status-danger)] px-2.5 py-1.5 text-xs font-semibold text-white">{t('weeklyProgram.studio.confirmDeleteButton')}</button>
            </div>
          </div>
        )}

        {/* 1) Rol Bilgilendirme Şeritleri */}
        {actorRoleId === 'parent' && (
          <div role="note" className="flex items-center gap-2.5 rounded-[var(--radius-lg)] border border-[var(--status-info)]/35 bg-[var(--status-info-soft)] px-4 py-2.5 text-xs text-[var(--text-primary)] print:hidden">
            <Eye className="h-4 w-4 shrink-0 text-[var(--status-info)]" aria-hidden="true" />
            <span>{t('weeklyProgram.parentReadOnly.bannerText')}</span>
          </div>
        )}

        {isSoloStudentMode && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5 text-xs print:hidden">
            <div className="flex items-center gap-2.5 min-w-0">
              <Compass className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" aria-hidden="true" />
              <p className="text-[var(--text-secondary)] leading-snug">
                <span className="font-semibold text-[var(--text-primary)]">Kendi çalışma programını manuel düzenliyorsun.</span>{' '}
                Görev havuzu, yapay zekâ dağıtımı ve düzenli takip için bir koçla daha sistemli ilerleyebilirsin.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigateInternal('/ogrenci/kesfet')}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-md)] border border-[var(--accent-primary)]/45 bg-[var(--accent-primary-soft)] px-3 text-xs font-semibold text-[var(--accent-primary)] transition-colors hover:bg-[var(--accent-primary)] hover:text-[var(--text-on-accent)]"
            >
              <span>Koçları Keşfet</span>
            </button>
          </div>
        )}

        {isCoachLinkedStudentLocked && (
          <div role="note" className="flex items-center gap-2.5 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-4 py-2.5 text-xs text-[var(--text-secondary)] print:hidden">
            <Lock className="h-4 w-4 shrink-0 text-[var(--text-muted)]" aria-hidden="true" />
            <span>
              Koçun şu an bu haftada manuel ek görev eklemeyi kapattı. Atanmış görevlerini tamamlayabilir, süre/soru kaydı girebilir ve günlük not ekleyebilirsin.
            </span>
          </div>
        )}

        {/* A) Üst Başlık ve Kontrol Çubuğu */}
        <WeeklyProgramHeader
          weekDescriptor={studio.weekDescriptor} studentDisplayName={studentDisplayName}
          permissions={studio.permissions} coachGoalNote={studio.workingCoachGoalNote}
          hasUnsavedChanges={studio.hasUnsavedChanges} hasExternalServerUpdate={studio.hasExternalServerUpdate}
          isSavingPlan={studio.isSavingPlan} isCarryingOver={studio.isCarryingOver}
          conflictCount={studio.workingSummary.conflictCount} errorMessage={localizedError}
          publishState={studio.publishState} hasPendingDraftRevision={studio.hasPendingDraftRevision}
          autoSaveStatus={studio.autoSaveStatus} lastAutoSavedAtMs={studio.lastAutoSavedAtMs}
          taskPoolCount={persistedTaskPool.length}
          isTaskPoolOpen={isTaskPoolModalOpen}
          repetitionModel={repetitionConfig.enabled ? 'milestone_4w_12w' : repetitionModel}
          isSavingDraft={studio.isSavingDraft} isPublishing={studio.isPublishing} isCopyingWeek={studio.isCopyingWeek}
          weightedWeeklyPercent={studio.weightedMetrics.weeklyWeightedCompletionPercent}
          streakQualifiedDaysCount={studio.weightedMetrics.streakQualifiedDaysCount}
          spacedRepetitionBlockCount={spacedRepetitionBlockCount}
          allowStudentSelfProgramTasks={studio.allowStudentSelfProgramTasks}
          isUpdatingStudentSelfPermission={studio.isUpdatingStudentSelfPermission}
          onToggleStudentSelfProgramTasks={
            isCoachMode && studio.activeCoachLinkId
              ? (next) => void handleToggleStudentSelfProgramTasks(next)
              : undefined
          }
          onPrevDay={studio.goToPreviousDay} onNextDay={studio.goToNextDay}
          onPrevWeek={studio.goToPreviousWeek} onNextWeek={studio.goToNextWeek} onCurrentWeek={studio.goToCurrentWeek}
          onSelectStartDate={studio.goToWeek}
          onCoachGoalNoteChange={studio.setCoachGoalNoteDraft}
          onChangeRepetitionModel={setRepetitionModel}
          onOpenAddBlock={() => handleOpenCreateBlock(1)}
          onOpenTaskPool={
            useCoachRightTaskPool ? () => setIsTaskPoolModalOpen(true) : undefined
          }
          onOpenYoutubeDistributor={isCoachMode && !isParentReadOnly ? () => setIsYoutubeDistributorOpen(true) : undefined}
          onOpenTemplates={isCoachMode && !isParentReadOnly ? () => setIsTemplatesDrawerOpen(true) : undefined}
          onOpenCarryOver={isCoachMode && !isParentReadOnly ? () => setIsCarryOverModalOpen(true) : undefined}
          onOpenCopyWeek={isCoachMode ? () => setIsCopyWeekModalOpen(true) : undefined}
          onPrint={() => window.print()}
          onSaveDraft={() => void (isCoachMode ? handleSaveCoachDraft(false) : handleSavePlan(false))}
          onSaveCoachDraft={isCoachMode ? () => void handleSaveCoachDraft(false) : undefined}
          onPublishProgram={isCoachMode ? (opts) => void handlePublishProgram(opts) : undefined}
          onDiscardDraft={studio.discardDraft} onAcceptLatestServer={studio.acceptLatestServerProgram}
          onForceSaveDraft={() => void (isCoachMode ? handleSaveCoachDraft(true) : handleSavePlan(true))}
          onClearError={studio.clearError}
        />

        {/* B) Haftalık Genel Bakış, Günlük Rutinler & KPI Şeridi */}
        <WeeklyRoutinesAndWorkloadBar
          weekDescriptor={studio.weekDescriptor}
          blocks={studio.workingBlocks}
          availableTaskTypes={studio.availableTaskTypes}
          gradeLabel={studentGradeLabel}
          trackLabel={matchedStudent?.trackLabel ?? null}
          totalQuestions={studio.workingSummary.targetQuestions}
          totalBlocks={studio.workingSummary.totalBlocks}
          completionPercent={studio.weightedMetrics.weeklyWeightedCompletionPercent}
          routines={dailyRoutines}
          canEditRoutines={isCoachMode && !isParentReadOnly && studio.permissions.canManagePlan}
          isSavingRoutines={isSavingRoutines}
          onChangeRoutines={setDailyRoutines}
          onSaveRoutines={isCoachMode && !isParentReadOnly && studio.permissions.canManagePlan ? handleSaveDailyRoutines : undefined}
          onApplyRoutinesToWeek={isCoachMode && !isParentReadOnly && studio.permissions.canManagePlan ? handleApplyDailyRoutinesToWeek : undefined}
        />

        <WeeklyProgramKpiBar
          summary={studio.workingSummary}
          weightedMetrics={studio.weightedMetrics}
          subjectMultipliers={studio.subjectMultipliers}
          activeSubjectFilter={activeSubjectFilter}
          onSelectSubjectFilter={setActiveSubjectFilter}
        />

        {/* v2 Ekstraları: Canlı Seri & Son 8 Hafta Trend Şeridi */}
        <StudentStreakBanner
          streak={studentStreak}
          todayMetrics={todayMetrics}
          awaitingExamBlocks={awaitingExamBlocks}
          isReadOnly={isParentReadOnly}
          onSelectAwaitingExam={!isParentReadOnly ? (b) => openExamPromptForBlock(b, false) : undefined}
        />

        <WeeklyProgramRecentHistoryStrip
          recentWeeks={studio.recentWeeks} activeWeekStartIso={studio.weekDescriptor.weekStartIso}
          isLoading={studio.isLoadingRecentWeeks} onSelectWeek={studio.goToWeek}
        />

        {/* C & D) Orta Çalışma Alanı (4×2 Havuz + 7 Gün Panosu) & Sağ Sabit/Katlanabilir "GÖREV HAZIRLAMA" Paneli */}
        {showUnpublishedEmptyState ? (
          <div className="flex flex-col items-center justify-center gap-2.5 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-12 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--accent-primary-soft)] text-[var(--accent-primary)]">
              <CalendarClock className="h-5 w-5" aria-hidden="true" />
            </div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">{t('weeklyProgram.studio.notPublishedTitle')}</h3>
            <p className="max-w-md text-xs text-[var(--text-muted)]">{t('weeklyProgram.studio.notPublishedDesc')}</p>
          </div>
        ) : (
          <div className={useCoachRightTaskPool ? 'flex flex-col xl:flex-row xl:items-start gap-4 min-w-0' : 'flex flex-col gap-4 min-w-0'}>
            <div className="flex flex-col gap-4 min-w-0 flex-1">
              <WeeklyProgramBoard
                weekDescriptor={studio.weekDescriptor}
                blocks={studio.workingBlocks}
                summary={studio.workingSummary}
                weightedByDay={studio.weightedMetrics.byDay}
                subjectMultipliers={studio.subjectMultipliers.flatMultipliers}
                todayIstanbulIso={todayIstanbulIso}
                activeSubjectFilter={activeSubjectFilter}
                isLoading={studio.isLoadingProgram}
                executingBlockIds={studio.executingBlockIds}
                canAddBlock={!isParentReadOnly && (studio.permissions.canManagePlan || studio.permissions.canManageOwnPrivateLessonsOnly)}
                canLogExecution={!isParentReadOnly && studio.permissions.canLogExecution}
                canWriteCoachNotes={!isParentReadOnly && studio.permissions.canWriteCoachNotes}
                canWriteStudentNotes={canWriteStudentNotes}
                dayCoachNotesByDay={studio.workingDayCoachNotes}
                dayStudentNotesByDay={studio.dayStudentNotes}
                onDayCoachNoteChange={!isParentReadOnly && studio.permissions.canWriteCoachNotes ? studio.setDayCoachNoteDraft : undefined}
                onSaveDayStudentNote={canWriteStudentNotes ? handleSaveDayStudentNote : undefined}
                canEditBlock={isParentReadOnly ? () => false : studio.canEditBlock}
                onQuickAddDay={handleOpenCreateBlock}
                onToggleComplete={(b) => void handleToggleComplete(b)}
                onOpenExecutionModal={(b) => !isParentReadOnly && setExecutionModalBlock(toLegacyExecutionBlock(b))}
                onEditBlock={handleOpenEditBlock}
                onDeleteBlock={handleRequestDeleteBlock}
                onReorderDayBlocks={studio.reorderDraftDayBlocks}
                onMoveBlockToDay={!isParentReadOnly ? handleMoveBlockToDay : undefined}
                onDuplicateBlock={!isParentReadOnly ? handleDuplicateBlock : undefined}
                onQuickUpdateTarget={!isParentReadOnly ? handleQuickUpdateTarget : undefined}
                onSplitAcrossDays={!isParentReadOnly && studio.permissions.canManagePlan ? handleSplitAcrossDays : undefined}
                activeStopwatchBlockId={activeStopwatch?.blockId ?? null}
                onStartStopwatch={canUseStopwatch ? handleStartStopwatch : undefined}
                onOpenExamResultPrompt={!isParentReadOnly ? (b) => openExamPromptForBlock(b, false) : undefined}
                showPoolColumn={useCoachRightTaskPool}
                poolItems={persistedTaskPool}
                onAssignPoolItemToDay={useCoachRightTaskPool ? handleAssignPoolItemToDay : undefined}
                onRemovePoolItem={useCoachRightTaskPool ? handleRemovePoolItem : undefined}
                onClearPool={useCoachRightTaskPool ? handleClearPool : undefined}
                onMoveBlockToPool={useCoachRightTaskPool ? handleMoveBlockToPool : undefined}
                onOpenPoolAi={useCoachRightTaskPool ? () => setIsTaskPoolModalOpen(true) : undefined}
                onOpenPoolPicker={useCoachRightTaskPool ? () => setTaskLibraryDocked(true) : undefined}
                onDropLibraryItemToDay={useCoachRightTaskPool ? handleDropLibraryItemToDay : undefined}
                onDropLibraryItemToPool={useCoachRightTaskPool ? handleDropLibraryItemToPool : undefined}
              />

              {/* Katlanabilir Haftalık Ders × 7 Gün Dağılım Matrisi */}
              <WeeklySubjectMatrixSection
                weekDescriptor={studio.weekDescriptor}
                blocks={studio.workingBlocks}
                availableTaskTypes={studio.availableTaskTypes}
                subjectMultipliers={studio.subjectMultipliers.flatMultipliers}
              />
            </div>

            {useCoachRightTaskPool && (
              <ProgramTaskLibrarySidebar
                isOpen={isTaskLibraryOpen}
                onToggleOpen={() => setTaskLibraryDocked((prev) => !prev)}
                onClose={() => setTaskLibraryDocked(false)}
                coachUid={actorUid}
                weekDescriptor={studio.weekDescriptor}
                availableTaskTypes={studio.availableTaskTypes}
                studentActiveBooks={studio.studentActiveBooks}
                studentTrackId={studentTrackId}
                subjectMultipliers={studio.subjectMultipliers}
                canLockBlocks={isCoachMode}
                stagedPoolItems={persistedTaskPool}
                repetitionConfig={repetitionConfig}
                onChangeRepetitionConfig={setRepetitionConfig}
                onQuickAddDraftBlock={handleQuickAddLibraryDraft}
                onAddPoolItem={handleAddPoolItem}
                onOpenCarryOver={() => setIsCarryOverModalOpen(true)}
                onOpenYoutubeDistributor={() => setIsYoutubeDistributorOpen(true)}
              />
            )}
          </div>
        )}

        {/* 7) Yetkili Modallar, Deneme Sonuç Tetikleyici & Canlı Kronometre (Veli salt-okunurda sıfır montaj) */}
        {!isParentReadOnly && (
          <>
            <ProgramBlockEditorModal
              isOpen={editorState.isOpen} mode={editorState.mode} initialDayOfWeek={editorState.initialDayOfWeek}
              editingBlock={editorState.editingBlock} existingWeekBlocks={studio.workingBlocks}
              permissions={studio.permissions} actorRoleId={studio.actorRoleId}
              actorUid={actorUid} studentUid={effectiveStudentUid}
              orgId={contextState.activeOrgId ?? activeStudentState.actorOrgId ?? null}
              studentTrackId={studentTrackId}
              studentGradeLabel={studentGradeLabel}
              weekStartIso={studio.weekDescriptor.weekStartIso}
              availableTaskTypes={studio.availableTaskTypes} studentActiveBooks={studio.studentActiveBooks}
              repetitionModel={repetitionConfig.enabled ? 'milestone_4w_12w' : repetitionModel}
              onBookAdded={studio.appendStudentActiveBook}
              onClose={() => setEditorState((prev) => ({ ...prev, isOpen: false, editingBlock: null }))}
              onSubmit={handleSubmitBlockEditor}
              onSubmitMultiple={handleSubmitMultipleBlocks}
            />

            {isCoachMode && (
              <>
                <TaskPoolModal
                  isOpen={isTaskPoolModalOpen}
                  defaultDayOfWeek={1}
                  weekDescriptor={studio.weekDescriptor}
                  coachUid={actorUid}
                  studentDisplayName={studentDisplayName}
                  existingWeekBlocks={studio.workingBlocks}
                  existingDayLoadMinutes={existingDayLoadMinutes}
                  subjectMultipliers={studio.subjectMultipliers}
                  availableTaskTypes={studio.availableTaskTypes}
                  studentActiveBooks={studio.studentActiveBooks}
                  studentTrackId={studentTrackId}
                  canLockBlocks={isCoachMode}
                  repetitionModel={repetitionConfig.enabled ? 'milestone_4w_12w' : repetitionModel}
                  stagedItems={persistedTaskPool}
                  onChangeStagedItems={handleChangeTaskPool}
                  onClose={() => setIsTaskPoolModalOpen(false)}
                  onInsertBlocks={handleInsertTaskPoolBlocks}
                />

                <YouTubeDistributorModal
                  isOpen={isYoutubeDistributorOpen}
                  studentUid={effectiveStudentUid}
                  weekDescriptor={studio.weekDescriptor}
                  existingDayLoadMinutes={existingDayLoadMinutes}
                  canLockBlocks={isCoachMode}
                  studentTrackId={studentTrackId}
                  studentActiveBooks={studio.studentActiveBooks}
                  existingBlocks={studio.workingBlocks}
                  onClose={() => setIsYoutubeDistributorOpen(false)}
                  onInsertBlocks={handleInsertTaskPoolBlocks}
                />

                <ProgramTemplatesDrawer
                  isOpen={isTemplatesDrawerOpen} actorUid={studio.actorUid} actorRoleId={studio.actorRoleId}
                  isSuperAdmin={isSuperAdmin} hasOrgScope={hasOrgScope} weekDescriptor={studio.weekDescriptor}
                  currentWeekBlocks={studio.workingBlocks} templates={studio.templates}
                  isLoadingTemplates={studio.isLoadingTemplates} isSavingTemplate={studio.isSavingTemplate}
                  isApplyingTemplate={studio.isApplyingTemplate} onClose={() => setIsTemplatesDrawerOpen(false)}
                  onRefreshTemplates={() => void studio.refreshTemplates()}
                  onSaveTemplate={(input) => studio.saveTemplate({ ...input, templateId: input.templateId ?? undefined })}
                  onApplyTemplate={handleApplyTemplate}
                />

                <ProgramCarryOverModal
                  isOpen={isCarryOverModalOpen} sourceWeekDescriptor={studio.weekDescriptor}
                  sourceBlocks={legacyBlocks} permissions={studio.permissions}
                  isCarryingOver={studio.isCarryingOver} onClose={() => setIsCarryOverModalOpen(false)}
                  onConfirmCarryOver={handleConfirmCarryOver}
                />

                <ProgramCopyWeekModal
                  isOpen={isCopyWeekModalOpen} sourceWeekDescriptor={studio.weekDescriptor}
                  sourceBlockCount={studio.workingBlocks.length} hasUnsavedLocalChanges={studio.hasUnsavedChanges}
                  isCopying={studio.isCopyingWeek} onClose={() => setIsCopyWeekModalOpen(false)}
                  onConfirmCopy={handleConfirmCopyWeek}
                />
              </>
            )}

            <ProgramExecutionLogModal
              isOpen={executionModalBlock !== null} block={executionModalBlock}
              isSubmitting={executionModalBlock ? Boolean(studio.executingBlockIds[executionModalBlock.id]) : false}
              onClose={() => setExecutionModalBlock(null)} onSubmit={handleSubmitExecution}
            />

            <ExamResultPromptModal
              isOpen={examPromptContext !== null}
              context={examPromptContext}
              todayIstanbulIso={todayIstanbulIso}
              targetExamsRoute={targetExamsRoute}
              onOpenQuickExamResultModal={onOpenQuickExamResultModal}
              onNavigateToExams={navigateInternal}
              onClose={() => setExamPromptContext(null)}
            />

            {canUseStopwatch && actorUid && (
              <TaskStopwatchWidget
                actorUid={actorUid}
                activeSession={activeStopwatch}
                isSubmitting={studio.isLoggingStopwatch}
                errorMessage={stopwatchError}
                onUpdateSession={handleUpdateStopwatch}
                onCommitSession={handleCommitStopwatchSession}
              />
            )}
          </>
        )}
      </div>

      {/* 8) A4 Yatay Yazdırılabilir PDF Program */}
      <WeeklyProgramPrintSheet
        weekDescriptor={studio.weekDescriptor}
        studentDisplayName={studentDisplayName}
        studentSubtitle={studentSubtitle}
        coachGoalNote={studio.workingCoachGoalNote}
        dayCoachNotesByDay={studio.workingDayCoachNotes}
        dayStudentNotesByDay={studio.dayStudentNotes}
        blocks={studio.workingBlocks}
        summary={studio.workingSummary}
        weightedWeeklyPercent={studio.weightedMetrics.weeklyWeightedCompletionPercent}
        streak={studentStreak}
        isParentView={actorRoleId === 'parent'}
      />
    </div>
  );
};
