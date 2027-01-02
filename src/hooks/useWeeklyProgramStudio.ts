// FILE: src/hooks/useWeeklyProgramStudio.ts
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { errorService } from '@/lib/services/error.service';
import {
  callApplyWeeklyProgramTemplate, callCarryOverWeeklyProgramBlocks, callCopyWeekProgram,
  callLogTaskStopwatchSession, callPublishWeeklyProgram, callSaveWeeklyProgram,
  callSaveWeeklyProgramDraft, callSaveWeeklyProgramTemplate, callUpdateStudentTaskProgress,
  type ApplyWeeklyProgramTemplateInput, type ApplyWeeklyProgramTemplateResult,
  type CarryOverWeeklyProgramBlocksResult, type CopyWeekProgramResult,
  type LogTaskStopwatchSessionInput, type LogTaskStopwatchSessionResult,
  type PublishWeeklyProgramResult, type SaveWeeklyProgramDraftResult, type SaveWeeklyProgramResult,
  type SaveWeeklyProgramTemplateInput, type SaveWeeklyProgramTemplateResult,
  type StudentTaskTargetStatus, type UpdateStudentTaskProgressResult,
} from '@/lib/services/functions-client.service';
import {
  applyMilestoneRepetitionsOnPublish,
  savePerDayCoachNotes,
  syncPublishedBlocksToStudentBooks,
} from '@/lib/services/program-studio-extras.service';
import { updateCoachStudentSelfProgramPermission } from '@/lib/services/program-guided-resources.service';
import {
  applyDraftBlockMutation, applyOptimisticBlockExecution, classifyWeeklyProgramError,
  createEmptyCoachDraftDocument, createEmptyWeeklyProgramDocument, listAccessibleWeeklyTemplates,
  listDynamicProgramTaskTypes, listRecentStudentWeeklySummaries, listStudentActiveBooks,
  loadStudentDynamicSubjectMultipliers,
  normalizeExtendedBlockFields, reconcileServerProgramWithDraft, subscribeCoachProgramDraft,
  subscribeWeeklyProgram, WEEKLY_PROGRAM_COLLECTIONS,
  type LiveCoachDraftDocument, type LiveWeeklyProgramBlock, type LiveWeeklyProgramDocument,
  type RecentWeeklyProgramMeta, type StudentActiveBookOption, type WeeklyProgramPublishState,
  type WeeklyProgramStudioErrorCode, type WeeklyProgramTemplateItem,
} from '@/lib/services/weekly-program.service';
import { useActiveStudentStore } from '@/lib/stores/activeStudentStore';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useContextStore } from '@/lib/stores/context.store';
import { LINK_ACCESS_STATUSES, PROVIDER_ROLES } from '@/lib/types/constants';
import { formatIstanbulDateIso } from '@/lib/utils/firestore-safe';
import {
  computeWeightedWeeklyProgramMetrics, DEFAULT_PROGRAM_TASK_TYPES,
  type DynamicProgramTaskTypeConfig, type DynamicSubjectMultiplierSummary, type WeightedWeeklyProgramMetrics,
} from '@/lib/utils/program-calculations';
import type { SpacedRepetitionModel } from '@/lib/utils/program-spaced-repetition';
import {
  resolveRollingWindowDescriptor, shiftRollingWindow, type IstanbulWeekDescriptor, type ProgramDayOfWeek,
} from '@/lib/utils/weekly-program-calendar';
import {
  canActorEditOrDeleteBlock, computeWeeklyProgramSummary, resolveWeeklyProgramPermissions,
  type WeeklyProgramBlock, type WeeklyProgramPermissionSet, type WeeklyProgramSummary,
} from '@/lib/utils/weekly-program-engine';

export type DraftAutoSaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'error';

export interface PublishWeeklyProgramStudioResult extends PublishWeeklyProgramResult {
  syncedBookCount?: number;
}

export interface UseWeeklyProgramStudioOptions {
  explicitStudentUid?: string | null;
  initialDateIso?: string | null;
  autoLoadTemplates?: boolean;
  loadRecentWeeks?: boolean;
}
export interface WeeklyProgramStudioError { code: WeeklyProgramStudioErrorCode; message: string; }
export interface LogBlockExecutionParams {
  blockId: string; status: StudentTaskTargetStatus; actualMinutes?: number; completedQuestions?: number;
  correctCount?: number | null; wrongCount?: number | null; blankCount?: number | null; studentReflection?: string | null;
}
export interface CopyWeekParams {
  targetWeekStartIso: string; targetStudentUid?: string | null; mode: 'replace_planned' | 'merge_append';
  targetDestination?: 'draft' | 'published'; includeSpacedRepetitionBlocks?: boolean;
  lockCopiedBlocks?: boolean; navigateAfter?: boolean;
}
export interface UseWeeklyProgramStudioReturn {
  actorUid: string | null; actorRoleId: string | null; targetStudentUid: string | null;
  weekDescriptor: IstanbulWeekDescriptor; permissions: WeeklyProgramPermissionSet;
  canEditBlock: (block: Pick<WeeklyProgramBlock, 'blockType' | 'lockedByCoach' | 'createdByUid'>) => boolean;
  serverProgram: LiveWeeklyProgramDocument; coachDraft: LiveCoachDraftDocument;
  publishState: WeeklyProgramPublishState; hasPendingDraftRevision: boolean;
  workingBlocks: LiveWeeklyProgramBlock[]; workingCoachGoalNote: string | null;
  workingDayCoachNotes: Partial<Record<ProgramDayOfWeek, string>>;
  dayStudentNotes: Partial<Record<ProgramDayOfWeek, string>>;
  workingSummary: WeeklyProgramSummary; weightedMetrics: WeightedWeeklyProgramMetrics;
  subjectMultipliers: DynamicSubjectMultiplierSummary;
  availableTaskTypes: DynamicProgramTaskTypeConfig[]; studentActiveBooks: StudentActiveBookOption[];
  hasActiveCoachLink: boolean; activeCoachLinkId: string | null;
  allowStudentSelfProgramTasks: boolean; isUpdatingStudentSelfPermission: boolean;
  hasUnsavedChanges: boolean; hasExternalServerUpdate: boolean;
  autoSaveStatus: DraftAutoSaveStatus; lastAutoSavedAtMs: number | null;
  isLoadingProgram: boolean; isSavingPlan: boolean; isSavingDraft: boolean; isPublishing: boolean;
  isCopyingWeek: boolean; isLoggingStopwatch: boolean; executingBlockIds: Record<string, boolean>; isCarryingOver: boolean;
  templates: WeeklyProgramTemplateItem[]; isLoadingTemplates: boolean; isSavingTemplate: boolean; isApplyingTemplate: boolean;
  recentWeeks: RecentWeeklyProgramMeta[]; isLoadingRecentWeeks: boolean; lastError: WeeklyProgramStudioError | null;
  appendStudentActiveBook: (book: StudentActiveBookOption) => void;
  toggleStudentSelfProgramTasks: (next: boolean) => Promise<boolean>;
  goToPreviousDay: () => void; goToNextDay: () => void;
  goToPreviousWeek: () => void; goToNextWeek: () => void; goToCurrentWeek: () => void; goToWeek: (dateIso: string) => void;
  addDraftBlock: (input: Partial<LiveWeeklyProgramBlock> & { title: string; dayOfWeek: ProgramDayOfWeek; createdByUid?: string }) => boolean;
  updateDraftBlock: (blockId: string, patch: Partial<LiveWeeklyProgramBlock>) => boolean;
  deleteDraftBlock: (blockId: string) => boolean;
  moveDraftBlock: (blockId: string, targetDayOfWeek: ProgramDayOfWeek, targetStartTime?: string | null, targetEndTime?: string | null, targetIndex?: number) => boolean;
  reorderDraftDayBlocks: (dayOfWeek: ProgramDayOfWeek, orderedBlockIds: readonly string[]) => boolean;
  setCoachGoalNoteDraft: (note: string | null) => void;
  setDayCoachNoteDraft: (dayOfWeek: ProgramDayOfWeek, note: string) => void;
  discardDraft: () => void; acceptLatestServerProgram: () => void;
  savePlanDraft: (options?: { forceOverwrite?: boolean }) => Promise<SaveWeeklyProgramResult | null>;
  saveCoachDraft: (options?: { forceOverwrite?: boolean; silent?: boolean }) => Promise<SaveWeeklyProgramDraftResult | null>;
  publishProgram: (options?: {
    applySpacedRepetition?: boolean;
    repetitionModel?: SpacedRepetitionModel;
    startingRepeatLevel?: 'level1' | 'level2' | 'level3';
    allowVirtualBooks?: boolean;
    syncBooksOnPublish?: boolean;
    notifyStudent?: boolean;
  }) => Promise<PublishWeeklyProgramStudioResult | null>;
  copyWeek: (input: CopyWeekParams) => Promise<CopyWeekProgramResult | null>;
  logBlockExecution: (input: LogBlockExecutionParams) => Promise<UpdateStudentTaskProgressResult | null>;
  logStopwatchSession: (input: Omit<LogTaskStopwatchSessionInput, 'studentUid' | 'weekStartIso'>) => Promise<LogTaskStopwatchSessionResult | null>;
  carryOverToNextWeek: (options?: {
    blockIds?: string[];
    targetDayStrategy?: 'preserve_day' | 'start_of_week';
    markSourceAsCarriedOver?: boolean;
    navigateAfter?: boolean;
  }) => Promise<CarryOverWeeklyProgramBlocksResult | null>;
  refreshTemplates: () => Promise<WeeklyProgramTemplateItem[]>;
  saveTemplate: (input: SaveWeeklyProgramTemplateInput) => Promise<SaveWeeklyProgramTemplateResult | null>;
  applyTemplate: (input: Omit<ApplyWeeklyProgramTemplateInput, 'studentUid' | 'targetWeekStartIso'> & { targetWeekStartIso?: string }) => Promise<ApplyWeeklyProgramTemplateResult | null>;
  refreshRecentWeeks: () => Promise<RecentWeeklyProgramMeta[]>; clearError: () => void;
}

const ERROR_MESSAGES: Readonly<Record<WeeklyProgramStudioErrorCode, string>> = {
  CONCURRENT_MODIFICATION: 'Program başka bir oturumda güncellendi. Son sürümü yükleyebilir veya üzerine yazabilirsiniz.',
  COACH_LOCKED_FORBIDDEN: 'Koç tarafından kilitlenmiş veya özel ders bloğu değiştirilemez.',
  PARENT_READ_ONLY: 'Veli hesabıyla haftalık program yalnızca görüntülenebilir.',
  TUTOR_PRIVATE_LESSON_ONLY: 'Özel ders öğretmeni yalnızca kendi özel ders bloklarını düzenleyebilir.',
  ACCESS_DENIED: 'Bu öğrencinin haftalık programında işlem yapma yetkiniz bulunmuyor.',
  NOT_FOUND: 'İstenen haftalık program veya şablon kaydı bulunamadı.',
  NOT_PUBLISHED: 'Bu haftanın programı henüz koç tarafından yayına alınmadı.',
  EMPTY_SOURCE: 'Yayınlanacak veya kopyalanacak aktif çalışma bloğu bulunamadı.',
  UNKNOWN: 'Haftalık program işlemi sırasında beklenmeyen bir hata oluştu.',
};
const toStudioError = (code: WeeklyProgramStudioErrorCode): WeeklyProgramStudioError => ({ code, message: ERROR_MESSAGES[code] });
const ACTIVE_LINK_STATUSES = new Set<string>([LINK_ACCESS_STATUSES.ACTIVE, LINK_ACCESS_STATUSES.GRACE_PERIOD]);
const DEFAULT_TASK_TYPE_LIST = Object.values(DEFAULT_PROGRAM_TASK_TYPES);

function toEngineBlocks(blocks: readonly LiveWeeklyProgramBlock[]): WeeklyProgramBlock[] {
  return blocks.map((b) =>
    b.status === 'awaiting_result' ? ({ ...b, status: 'in_progress' } as WeeklyProgramBlock) : (b as WeeklyProgramBlock)
  );
}

export function useWeeklyProgramStudio(options?: UseWeeklyProgramStudioOptions): UseWeeklyProgramStudioReturn {
  const authState = useAuthStore();
  const ctxState = useContextStore();
  const activeStudentState = useActiveStudentStore();
  const actorUid = authState.firebaseUser?.uid ?? null;
  const actorRoleId = ctxState.activeRoleId ?? null;
  const isSuperAdmin = authState.claims.isSuperAdmin === true;
  const actorOrgId = ctxState.activeOrgId ?? activeStudentState.actorOrgId ?? null;

  const targetStudentUid = useMemo(() => {
    const explicit = options?.explicitStudentUid?.trim();
    if (explicit) return explicit;
    return actorRoleId === 'student' ? actorUid : (activeStudentState.selectedStudent?.studentUid ?? null);
  }, [options?.explicitStudentUid, actorRoleId, actorUid, activeStudentState.selectedStudent?.studentUid]);

  const activeCoachLink = useMemo(() => {
    if (!targetStudentUid) return null;
    return (
      authState.providerLinks.find((l) => {
        if (l.studentId !== targetStudentUid) return false;
        if (l.providerRole !== PROVIDER_ROLES.COACH) return false;
        if (!ACTIVE_LINK_STATUSES.has(l.accessStatus)) return false;
        if (actorRoleId === 'coach' && actorUid) {
          return l.providerId === actorUid;
        }
        return true;
      }) ?? null
    );
  }, [authState.providerLinks, targetStudentUid, actorRoleId, actorUid]);

  const [studentSelfPermOverride, setStudentSelfPermOverride] = useState<{
    linkId: string;
    allowed: boolean;
  } | null>(null);
  const [isUpdatingStudentSelfPermission, setIsUpdatingStudentSelfPermission] = useState(false);

  const allowStudentSelfProgramTasks = useMemo(() => {
    if (!activeCoachLink) return true;
    if (studentSelfPermOverride && studentSelfPermOverride.linkId === activeCoachLink.id) {
      return studentSelfPermOverride.allowed;
    }
    return activeCoachLink.permissions?.allowStudentSelfProgramTasks !== false;
  }, [activeCoachLink, studentSelfPermOverride]);

  const hasActiveCoachLink = useMemo(() => {
    if (!targetStudentUid) return false;
    if (activeCoachLink) return true;
    const sel = activeStudentState.selectedStudent?.studentUid === targetStudentUid ? activeStudentState.selectedStudent : null;
    return Boolean(
      sel &&
      (sel.relationKind === 'independent_coaching' || sel.relationKind === 'institutional_coaching' || sel.relationKind === 'external_coaching') &&
      sel.accessStatus !== LINK_ACCESS_STATUSES.FROZEN_LOCKED
    );
  }, [targetStudentUid, activeCoachLink, activeStudentState.selectedStudent]);

  const permissions = useMemo<WeeklyProgramPermissionSet>(() => {
    if (!targetStudentUid) return resolveWeeklyProgramPermissions({ actorRoleId, actorUid, targetStudentUid: '', isSuperAdmin });
    const sel = activeStudentState.selectedStudent?.studentUid === targetStudentUid ? activeStudentState.selectedStudent : null;
    const hasTutorLink = (sel?.relationKind === 'private_tutoring' && sel.accessStatus !== LINK_ACCESS_STATUSES.FROZEN_LOCKED)
      || authState.providerLinks.some((l) => l.studentId === targetStudentUid && l.providerRole === PROVIDER_ROLES.PRIVATE_TUTOR && ACTIVE_LINK_STATUSES.has(l.accessStatus));
    const hasParentLink = sel?.relationKind === 'family_child'
      || authState.familyLinks.some((l) => l.studentUserId === targetStudentUid && l.status === 'active' && l.kvkkConsent?.accepted !== false);
    const sameInstitution = Boolean(actorOrgId && ((sel && (sel.orgId === actorOrgId || sel.activeCoachOrgId === actorOrgId))
      || activeStudentState.selectableStudents.some((s) => s.studentUid === targetStudentUid && (s.orgId === actorOrgId || s.activeCoachOrgId === actorOrgId))));
    return resolveWeeklyProgramPermissions({
      actorRoleId,
      actorUid,
      targetStudentUid,
      isSuperAdmin,
      hasActiveCoachLink,
      hasActiveTutorLink: hasTutorLink,
      hasApprovedParentLink: hasParentLink,
      sameInstitution,
      studentSelfProgramAllowed: allowStudentSelfProgramTasks,
    });
  }, [
    actorRoleId, actorUid, targetStudentUid, isSuperAdmin, actorOrgId,
    activeStudentState.selectedStudent, activeStudentState.selectableStudents,
    authState.providerLinks, authState.familyLinks, hasActiveCoachLink, allowStudentSelfProgramTasks,
  ]);

  const isCoachDraftCapable = permissions.canLockBlocks === true;
  const [weekStartIso, setWeekStartIso] = useState<string>(() => resolveRollingWindowDescriptor(options?.initialDateIso ?? undefined).weekStartIso);
  const weekDescriptor = useMemo(() => resolveRollingWindowDescriptor(weekStartIso), [weekStartIso]);
  const [serverProgram, setServerProgram] = useState<LiveWeeklyProgramDocument>(() => createEmptyWeeklyProgramDocument(targetStudentUid ?? '', weekStartIso));
  const [coachDraft, setCoachDraft] = useState<LiveCoachDraftDocument>(() => createEmptyCoachDraftDocument(targetStudentUid ?? '', weekStartIso));
  const [draftBlocks, setDraftBlocks] = useState<LiveWeeklyProgramBlock[] | null>(null);
  const [draftCoachGoalNote, setDraftCoachGoalNote] = useState<string | null | undefined>(undefined);
  const [draftDayCoachNotes, setDraftDayCoachNotes] = useState<Partial<Record<ProgramDayOfWeek, string>>>({});
  const [autoSaveStatus, setAutoSaveStatus] = useState<DraftAutoSaveStatus>('idle');
  const [lastAutoSavedAtMs, setLastAutoSavedAtMs] = useState<number | null>(null);
  const [hasExternalServerUpdate, setHasExternalServerUpdate] = useState(false);
  const [isLoadingProgram, setIsLoadingProgram] = useState(false);
  const [isSavingPlan, setIsSavingPlan] = useState(false);
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [isCopyingWeek, setIsCopyingWeek] = useState(false);
  const [isLoggingStopwatch, setIsLoggingStopwatch] = useState(false);
  const [executingBlockIds, setExecutingBlockIds] = useState<Record<string, boolean>>({});
  const [isCarryingOver, setIsCarryingOver] = useState(false);
  const [templates, setTemplates] = useState<WeeklyProgramTemplateItem[]>([]);
  const [isLoadingTemplates, setIsLoadingTemplates] = useState(false);
  const [isSavingTemplate, setIsSavingTemplate] = useState(false);
  const [isApplyingTemplate, setIsApplyingTemplate] = useState(false);
  const [recentWeeks, setRecentWeeks] = useState<RecentWeeklyProgramMeta[]>([]);
  const [isLoadingRecentWeeks, setIsLoadingRecentWeeks] = useState(false);
  const [availableTaskTypes, setAvailableTaskTypes] = useState<DynamicProgramTaskTypeConfig[]>(DEFAULT_TASK_TYPE_LIST);
  const [studentActiveBooks, setStudentActiveBooks] = useState<StudentActiveBookOption[]>([]);
  const [subjectMultipliers, setSubjectMultipliers] = useState<DynamicSubjectMultiplierSummary>({
    entries: [],
    byKey: {},
    flatMultipliers: {},
    evaluatedExamCount: 0,
  });
  const [lastError, setLastError] = useState<WeeklyProgramStudioError | null>(null);

  const useCoachDraftSource =
    isCoachDraftCapable &&
    (serverProgram.publishState === 'draft' || serverProgram.hasPendingDraftRevision) &&
    coachDraft.exists &&
    coachDraft.isActiveDraft;

  const baseSourceBlocks = useMemo<LiveWeeklyProgramBlock[]>(() => {
    if (useCoachDraftSource) return coachDraft.blocks;
    if (!isCoachDraftCapable && hasActiveCoachLink && serverProgram.exists && serverProgram.publishState === 'draft') {
      return [];
    }
    return serverProgram.blocks;
  }, [useCoachDraftSource, coachDraft.blocks, isCoachDraftCapable, hasActiveCoachLink, serverProgram.exists, serverProgram.publishState, serverProgram.blocks]);

  const baseSourceGoalNote = useCoachDraftSource ? coachDraft.coachWeeklyGoalNote : serverProgram.coachWeeklyGoalNote;
  const baseSourceDayCoachNotes = useMemo<Partial<Record<ProgramDayOfWeek, string>>>(
    () => (useCoachDraftSource ? (coachDraft.dayCoachNotesByDay ?? serverProgram.dayCoachNotesByDay ?? {}) : (serverProgram.dayCoachNotesByDay ?? {})),
    [useCoachDraftSource, coachDraft.dayCoachNotesByDay, serverProgram.dayCoachNotesByDay]
  );
  const workingDayCoachNotes = useMemo<Partial<Record<ProgramDayOfWeek, string>>>(
    () => ({ ...baseSourceDayCoachNotes, ...draftDayCoachNotes }),
    [baseSourceDayCoachNotes, draftDayCoachNotes]
  );
  const dayStudentNotes = useMemo<Partial<Record<ProgramDayOfWeek, string>>>(
    () => serverProgram.dayStudentNotesByDay ?? {},
    [serverProgram.dayStudentNotesByDay]
  );
  const hasDayNoteDraftChanges = useMemo(
    () =>
      Object.entries(draftDayCoachNotes).some(([dayKey, val]) => {
        const dow = Number(dayKey) as ProgramDayOfWeek;
        return (val ?? '').trim() !== (baseSourceDayCoachNotes[dow] ?? '').trim();
      }),
    [draftDayCoachNotes, baseSourceDayCoachNotes]
  );

  const workingBlocks = draftBlocks ?? baseSourceBlocks;
  const workingCoachGoalNote = draftCoachGoalNote !== undefined ? draftCoachGoalNote : baseSourceGoalNote;
  const workingSummary = useMemo(
    () => computeWeeklyProgramSummary({ weekStartIso: weekDescriptor.weekStartIso, blocks: toEngineBlocks(workingBlocks) }),
    [weekDescriptor.weekStartIso, workingBlocks]
  );
  const weightedMetrics = useMemo(
    () =>
      computeWeightedWeeklyProgramMetrics({
        weekStartIso: weekDescriptor.weekStartIso,
        blocks: workingBlocks,
        customTaskTypes: availableTaskTypes,
        subjectMultipliers: subjectMultipliers.flatMultipliers,
      }),
    [weekDescriptor.weekStartIso, workingBlocks, availableTaskTypes, subjectMultipliers.flatMultipliers]
  );
  const publishState: WeeklyProgramPublishState = serverProgram.exists ? serverProgram.publishState : 'draft';
  const hasPendingDraftRevision =
    serverProgram.hasPendingDraftRevision ||
    (isCoachDraftCapable && coachDraft.exists && coachDraft.isActiveDraft && publishState === 'published');
  const hasUnsavedChanges =
    draftBlocks !== null ||
    (draftCoachGoalNote !== undefined && draftCoachGoalNote !== baseSourceGoalNote) ||
    hasDayNoteDraftChanges;

  const hasUnsavedRef = useRef(hasUnsavedChanges);
  const baseHashRef = useRef<string | null>(serverProgram.contentHash);
  const latestServerRef = useRef<LiveWeeklyProgramDocument>(serverProgram);
  const lastAutoSavedFingerprintRef = useRef<string>('');
  hasUnsavedRef.current = hasUnsavedChanges;

  const canEditBlock = useCallback(
    (block: Pick<WeeklyProgramBlock, 'blockType' | 'lockedByCoach' | 'createdByUid'>) => canActorEditOrDeleteBlock({ permissions, actorRoleId, actorUid, block }),
    [permissions, actorRoleId, actorUid]
  );

  useEffect(() => {
    setDraftBlocks(null); setDraftCoachGoalNote(undefined); setDraftDayCoachNotes({});
    setAutoSaveStatus('idle'); setLastAutoSavedAtMs(null); lastAutoSavedFingerprintRef.current = '';
    setHasExternalServerUpdate(false); setLastError(null);
    const emptyDoc = createEmptyWeeklyProgramDocument(targetStudentUid ?? '', weekDescriptor.weekStartIso);
    const emptyDraft = createEmptyCoachDraftDocument(targetStudentUid ?? '', weekDescriptor.weekStartIso);
    setServerProgram(emptyDoc); setCoachDraft(emptyDraft); latestServerRef.current = emptyDoc; baseHashRef.current = null;
    if (!targetStudentUid || !actorUid) { setIsLoadingProgram(false); return; }
    setIsLoadingProgram(true);
    const unsubscribe = subscribeWeeklyProgram({
      studentUid: targetStudentUid, weekStartIso: weekDescriptor.weekStartIso,
      onData: (incoming) => {
        latestServerRef.current = incoming;
        const action = reconcileServerProgramWithDraft({ hasUnsavedChanges: hasUnsavedRef.current, baseContentHash: baseHashRef.current, incomingServerHash: incoming.contentHash });
        if (action === 'sync_live') { baseHashRef.current = incoming.contentHash; setServerProgram(incoming); setHasExternalServerUpdate(false); }
        else if (action === 'mark_external_conflict') setHasExternalServerUpdate(true);
        setIsLoadingProgram(false);
      },
      onError: (err) => { setIsLoadingProgram(false); setLastError(toStudioError(classifyWeeklyProgramError(err).code)); },
    });
    return () => unsubscribe();
  }, [targetStudentUid, actorUid, weekDescriptor.weekStartIso]);

  useEffect(() => {
    if (!isCoachDraftCapable || !targetStudentUid || !actorUid) {
      setCoachDraft(createEmptyCoachDraftDocument(targetStudentUid ?? '', weekDescriptor.weekStartIso));
      return;
    }
    const unsubDraft = subscribeCoachProgramDraft({
      studentUid: targetStudentUid, weekStartIso: weekDescriptor.weekStartIso,
      onData: (incomingDraft) => setCoachDraft(incomingDraft),
      onError: () => { /* taslak dokümanı henüz yoksa ana programı engelleme */ },
    });
    return () => unsubDraft();
  }, [isCoachDraftCapable, targetStudentUid, actorUid, weekDescriptor.weekStartIso]);

  useEffect(() => {
    let cancelled = false;
    listDynamicProgramTaskTypes().then((list) => { if (!cancelled && list.length > 0) setAvailableTaskTypes(list); }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!targetStudentUid || !actorUid) { setStudentActiveBooks([]); return; }
    let cancelled = false;
    listStudentActiveBooks(targetStudentUid).then((books) => { if (!cancelled) setStudentActiveBooks(books); }).catch(() => { if (!cancelled) setStudentActiveBooks([]); });
    return () => { cancelled = true; };
  }, [targetStudentUid, actorUid]);

  useEffect(() => {
    if (!targetStudentUid || !actorUid) {
      setSubjectMultipliers({ entries: [], byKey: {}, flatMultipliers: {}, evaluatedExamCount: 0 });
      return;
    }
    let cancelled = false;
    const sel = activeStudentState.selectedStudent?.studentUid === targetStudentUid ? activeStudentState.selectedStudent : null;
    const trackHint =
      sel?.trackLabel ??
      (actorRoleId === 'student' && targetStudentUid === actorUid
        ? (authState.profile?.studentProfile?.trackId ?? authState.profile?.studentProfile?.branchCode ?? null)
        : null);
    loadStudentDynamicSubjectMultipliers({
      studentUid: targetStudentUid,
      studentTrackId: trackHint,
      maxRecentGeneralExams: 4,
    })
      .then((res) => { if (!cancelled) setSubjectMultipliers(res); })
      .catch(() => {
        if (!cancelled) {
          setSubjectMultipliers({ entries: [], byKey: {}, flatMultipliers: {}, evaluatedExamCount: 0 });
        }
      });
    return () => { cancelled = true; };
  }, [
    targetStudentUid,
    actorUid,
    actorRoleId,
    activeStudentState.selectedStudent,
    authState.profile?.studentProfile?.trackId,
    authState.profile?.studentProfile?.branchCode,
  ]);

  const appendStudentActiveBook = useCallback((book: StudentActiveBookOption) => {
    setStudentActiveBooks((prev) => {
      if (prev.some((item) => item.id === book.id)) {
        return prev.map((item) => (item.id === book.id ? { ...item, ...book } : item));
      }
      return [book, ...prev];
    });
  }, []);

  const toggleStudentSelfProgramTasks = useCallback(async (next: boolean): Promise<boolean> => {
    if (!isCoachDraftCapable || !activeCoachLink || isUpdatingStudentSelfPermission) return false;
    setIsUpdatingStudentSelfPermission(true);
    setLastError(null);
    const previousOverride = studentSelfPermOverride;
    setStudentSelfPermOverride({ linkId: activeCoachLink.id, allowed: next });
    try {
      await updateCoachStudentSelfProgramPermission({
        linkId: activeCoachLink.id,
        currentPermissions: activeCoachLink.permissions,
        allowStudentSelfProgramTasks: next,
        orgId: activeCoachLink.orgId ?? actorOrgId,
      });
      return true;
    } catch (err) {
      setStudentSelfPermOverride(previousOverride);
      errorService.capture(err, {
        source: 'client',
        collection: 'student_provider_links',
        operation: 'toggleStudentSelfProgramTasks',
      });
      setLastError(toStudioError(classifyWeeklyProgramError(err).code));
      return false;
    } finally {
      setIsUpdatingStudentSelfPermission(false);
    }
  }, [isCoachDraftCapable, activeCoachLink, isUpdatingStudentSelfPermission, studentSelfPermOverride, actorOrgId]);

  const refreshRecentWeeks = useCallback(async (): Promise<RecentWeeklyProgramMeta[]> => {
    if (!targetStudentUid || !actorUid) { setRecentWeeks([]); return []; }
    setIsLoadingRecentWeeks(true);
    try { const list = await listRecentStudentWeeklySummaries(targetStudentUid, 8); setRecentWeeks(list); return list; }
    catch (err) { errorService.capture(err, { source: 'client', collection: WEEKLY_PROGRAM_COLLECTIONS.programs, operation: 'refreshRecentWeeks' }); return []; }
    finally { setIsLoadingRecentWeeks(false); }
  }, [targetStudentUid, actorUid]);

  const refreshTemplates = useCallback(async (): Promise<WeeklyProgramTemplateItem[]> => {
    if (!actorUid) { setTemplates([]); return []; }
    setIsLoadingTemplates(true);
    try { const list = await listAccessibleWeeklyTemplates({ actorUid, actorRoleId, orgId: actorOrgId, isSuperAdmin }); setTemplates(list); return list; }
    catch (err) { errorService.capture(err, { source: 'client', collection: WEEKLY_PROGRAM_COLLECTIONS.templates, operation: 'refreshTemplates' }); return []; }
    finally { setIsLoadingTemplates(false); }
  }, [actorUid, actorRoleId, actorOrgId, isSuperAdmin]);

  useEffect(() => { if (options?.loadRecentWeeks !== false) void refreshRecentWeeks(); }, [options?.loadRecentWeeks, refreshRecentWeeks]);
  const shouldAutoLoadTemplates = options?.autoLoadTemplates ?? (permissions.canManagePlan && permissions.canLockBlocks);
  useEffect(() => { if (shouldAutoLoadTemplates) void refreshTemplates(); }, [shouldAutoLoadTemplates, refreshTemplates]);

  const goToPreviousDay = useCallback(() => setWeekStartIso((p) => shiftRollingWindow(p, -1).weekStartIso), []);
  const goToNextDay = useCallback(() => setWeekStartIso((p) => shiftRollingWindow(p, 1).weekStartIso), []);
  const goToPreviousWeek = useCallback(() => setWeekStartIso((p) => shiftRollingWindow(p, -7).weekStartIso), []);
  const goToNextWeek = useCallback(() => setWeekStartIso((p) => shiftRollingWindow(p, 7).weekStartIso), []);
  const goToCurrentWeek = useCallback(() => setWeekStartIso(resolveRollingWindowDescriptor().weekStartIso), []);
  const goToWeek = useCallback((dateIso: string) => setWeekStartIso(resolveRollingWindowDescriptor(dateIso).weekStartIso), []);

  const guardPlanWrite = useCallback((): boolean => {
    if (permissions.canManagePlan || permissions.canManageOwnPrivateLessonsOnly) return true;
    setLastError(toStudioError(actorRoleId === 'parent' ? 'PARENT_READ_ONLY' : 'ACCESS_DENIED'));
    return false;
  }, [permissions.canManagePlan, permissions.canManageOwnPrivateLessonsOnly, actorRoleId]);

  const addDraftBlock = useCallback<UseWeeklyProgramStudioReturn['addDraftBlock']>((input) => {
    if (!guardPlanWrite() || !actorUid) return false;
    if (permissions.canManageOwnPrivateLessonsOnly && input.blockType && input.blockType !== 'private_lesson') { setLastError(toStudioError('TUTOR_PRIVATE_LESSON_ONLY')); return false; }
    const enforced = permissions.canManageOwnPrivateLessonsOnly
      ? { ...input, blockType: 'private_lesson' as const, origin: 'private_tutor' as const, lockedByCoach: false, createdByUid: actorUid }
      : { ...input, createdByUid: input.createdByUid ?? actorUid, lockedByCoach: permissions.canLockBlocks ? Boolean(input.lockedByCoach) : false };
    setDraftBlocks((prev) => applyDraftBlockMutation(prev ?? baseSourceBlocks, { type: 'add', block: enforced }));
    return true;
  }, [guardPlanWrite, actorUid, permissions.canManageOwnPrivateLessonsOnly, permissions.canLockBlocks, baseSourceBlocks]);

  const mutateExistingBlock = useCallback((blockId: string, mutate: (base: LiveWeeklyProgramBlock[]) => LiveWeeklyProgramBlock[]): boolean => {
    if (!guardPlanWrite()) return false;
    const base = draftBlocks ?? baseSourceBlocks;
    const target = base.find((b) => b.id === blockId);
    if (!target) { setLastError(toStudioError('NOT_FOUND')); return false; }
    if (!canEditBlock(target)) { setLastError(toStudioError(permissions.canManageOwnPrivateLessonsOnly ? 'TUTOR_PRIVATE_LESSON_ONLY' : 'COACH_LOCKED_FORBIDDEN')); return false; }
    setDraftBlocks(mutate(base));
    return true;
  }, [guardPlanWrite, draftBlocks, baseSourceBlocks, canEditBlock, permissions.canManageOwnPrivateLessonsOnly]);

  const updateDraftBlock = useCallback<UseWeeklyProgramStudioReturn['updateDraftBlock']>((blockId, patch) => mutateExistingBlock(blockId, (b) => applyDraftBlockMutation(b, { type: 'update', blockId, patch })), [mutateExistingBlock]);
  const deleteDraftBlock = useCallback<UseWeeklyProgramStudioReturn['deleteDraftBlock']>((blockId) => mutateExistingBlock(blockId, (b) => applyDraftBlockMutation(b, { type: 'delete', blockId })), [mutateExistingBlock]);
  const moveDraftBlock = useCallback<UseWeeklyProgramStudioReturn['moveDraftBlock']>(
    (blockId, targetDayOfWeek, targetStartTime, targetEndTime, targetIndex) =>
      mutateExistingBlock(blockId, (b) =>
        applyDraftBlockMutation(b, { type: 'move_day', blockId, targetDayOfWeek, targetStartTime, targetEndTime, targetIndex })
      ),
    [mutateExistingBlock]
  );
  const reorderDraftDayBlocks = useCallback<UseWeeklyProgramStudioReturn['reorderDraftDayBlocks']>((dayOfWeek, orderedBlockIds) => {
    if (!guardPlanWrite()) return false;
    setDraftBlocks((prev) => applyDraftBlockMutation(prev ?? baseSourceBlocks, { type: 'reorder_day', dayOfWeek, orderedBlockIds }));
    return true;
  }, [guardPlanWrite, baseSourceBlocks]);
  const setCoachGoalNoteDraft = useCallback((note: string | null) => {
    if (!permissions.canWriteCoachNotes) { setLastError(toStudioError('ACCESS_DENIED')); return; }
    setDraftCoachGoalNote(note);
  }, [permissions.canWriteCoachNotes]);
  const setDayCoachNoteDraft = useCallback((dayOfWeek: ProgramDayOfWeek, note: string) => {
    if (!permissions.canWriteCoachNotes) { setLastError(toStudioError('ACCESS_DENIED')); return; }
    setDraftDayCoachNotes((prev) => ({ ...prev, [dayOfWeek]: note }));
  }, [permissions.canWriteCoachNotes]);
  const discardDraft = useCallback(() => {
    setDraftBlocks(null); setDraftCoachGoalNote(undefined); setDraftDayCoachNotes({});
    setAutoSaveStatus('idle'); setHasExternalServerUpdate(false); setLastError(null);
  }, []);
  const acceptLatestServerProgram = useCallback(() => {
    const latest = latestServerRef.current;
    baseHashRef.current = latest.contentHash;
    setServerProgram(latest); setDraftBlocks(null); setDraftCoachGoalNote(undefined); setDraftDayCoachNotes({});
    setAutoSaveStatus('idle'); setHasExternalServerUpdate(false); setLastError(null);
  }, []);

  const savePlanDraft = useCallback<UseWeeklyProgramStudioReturn['savePlanDraft']>(async (saveOpts) => {
    if (!targetStudentUid || isSavingPlan || !guardPlanWrite()) return null;
    setIsSavingPlan(true); setLastError(null);
    try {
      const res = await callSaveWeeklyProgram({
        studentUid: targetStudentUid, weekStartIso: weekDescriptor.weekStartIso, blocks: toEngineBlocks(workingBlocks),
        coachWeeklyGoalNote: permissions.canWriteCoachNotes ? workingCoachGoalNote : undefined,
        expectedContentHash: saveOpts?.forceOverwrite ? null : serverProgram.contentHash,
      });
      baseHashRef.current = res.contentHash;
      setServerProgram((prev) => ({ ...prev, exists: true, blocks: workingBlocks, summary: res.summary, contentHash: res.contentHash, coachWeeklyGoalNote: permissions.canWriteCoachNotes ? workingCoachGoalNote : prev.coachWeeklyGoalNote, updatedAtMs: Date.now() }));
      setDraftBlocks(null); setDraftCoachGoalNote(undefined); setDraftDayCoachNotes({}); setHasExternalServerUpdate(false);
      void refreshRecentWeeks();
      return res;
    } catch (err) {
      const classified = classifyWeeklyProgramError(err);
      if (classified.code === 'CONCURRENT_MODIFICATION') setHasExternalServerUpdate(true);
      setLastError(toStudioError(classified.code));
      return null;
    } finally { setIsSavingPlan(false); }
  }, [targetStudentUid, isSavingPlan, guardPlanWrite, weekDescriptor.weekStartIso, workingBlocks, permissions.canWriteCoachNotes, workingCoachGoalNote, serverProgram.contentHash, refreshRecentWeeks]);

  const saveCoachDraft = useCallback<UseWeeklyProgramStudioReturn['saveCoachDraft']>(async (saveOpts) => {
    if (!targetStudentUid || isSavingDraft || !isCoachDraftCapable) {
      if (!isCoachDraftCapable) setLastError(toStudioError('ACCESS_DENIED'));
      return null;
    }
    setIsSavingDraft(true);
    setAutoSaveStatus('saving');
    if (!saveOpts?.silent) setLastError(null);
    try {
      const res = await callSaveWeeklyProgramDraft({
        studentUid: targetStudentUid, weekStartIso: weekDescriptor.weekStartIso, blocks: workingBlocks,
        coachWeeklyGoalNote: permissions.canWriteCoachNotes ? workingCoachGoalNote : undefined,
        expectedDraftContentHash: saveOpts?.forceOverwrite ? null : coachDraft.contentHash,
      });
      if (permissions.canWriteCoachNotes && actorUid && hasDayNoteDraftChanges) {
        await savePerDayCoachNotes({
          studentUid: targetStudentUid,
          coachUid: actorUid,
          orgId: actorOrgId,
          weekStartIso: weekDescriptor.weekStartIso,
          mode: 'draft',
          notesByDay: workingDayCoachNotes,
          previousNotesByDay: baseSourceDayCoachNotes,
        });
      }
      const savedAt = Date.now();
      setCoachDraft({
        exists: true, programId: res.programId, weekStartIso: res.weekStartIso, blocks: workingBlocks,
        contentHash: res.draftContentHash, coachWeeklyGoalNote: workingCoachGoalNote,
        dayCoachNotesByDay: workingDayCoachNotes, isActiveDraft: true, updatedAtMs: savedAt,
      });
      setServerProgram((prev) => ({
        ...prev, exists: true, publishState: res.publishState, hasPendingDraftRevision: true,
        dayCoachNotesByDay: workingDayCoachNotes, updatedAtMs: savedAt,
      }));
      setDraftBlocks(null); setDraftCoachGoalNote(undefined); setDraftDayCoachNotes({});
      setHasExternalServerUpdate(false);
      setAutoSaveStatus('saved');
      setLastAutoSavedAtMs(savedAt);
      return res;
    } catch (err) {
      const classified = classifyWeeklyProgramError(err);
      if (classified.code === 'CONCURRENT_MODIFICATION') setHasExternalServerUpdate(true);
      setAutoSaveStatus('error');
      setLastError(toStudioError(classified.code));
      return null;
    } finally { setIsSavingDraft(false); }
  }, [
    targetStudentUid, isSavingDraft, isCoachDraftCapable, weekDescriptor.weekStartIso, workingBlocks,
    permissions.canWriteCoachNotes, workingCoachGoalNote, coachDraft.contentHash, actorUid, actorOrgId,
    hasDayNoteDraftChanges, workingDayCoachNotes, baseSourceDayCoachNotes,
  ]);

  // Koç taslak değişiklikleri için 1.8 sn gecikmeli (debounced) otomatik taslak kaydı
  const draftFingerprint = useMemo(() => {
    if (!hasUnsavedChanges) return '';
    return JSON.stringify({
      w: weekDescriptor.weekStartIso,
      g: workingCoachGoalNote ?? '',
      n: workingDayCoachNotes,
      b: workingBlocks.map((x) => [x.id, x.dayOfWeek, x.orderIndex, x.title, x.plannedMinutes, x.targetQuestions, x.bookId, x.topicId, x.spacedRepetitionEnabled, x.coachNote]),
    });
  }, [hasUnsavedChanges, weekDescriptor.weekStartIso, workingCoachGoalNote, workingDayCoachNotes, workingBlocks]);

  useEffect(() => {
    if (!isCoachDraftCapable || !targetStudentUid || !hasUnsavedChanges || hasExternalServerUpdate || isPublishing) {
      return;
    }
    if (!draftFingerprint || draftFingerprint === lastAutoSavedFingerprintRef.current) return;
    setAutoSaveStatus('pending');
    const timer = window.setTimeout(() => {
      if (isSavingDraft || isPublishing) return;
      lastAutoSavedFingerprintRef.current = draftFingerprint;
      void saveCoachDraft({ silent: true });
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [
    isCoachDraftCapable, targetStudentUid, hasUnsavedChanges, hasExternalServerUpdate,
    isPublishing, isSavingDraft, draftFingerprint, saveCoachDraft,
  ]);

  const publishProgram = useCallback<UseWeeklyProgramStudioReturn['publishProgram']>(async (pubOpts) => {
    if (!targetStudentUid || isPublishing || !isCoachDraftCapable) {
      if (!isCoachDraftCapable) setLastError(toStudioError('ACCESS_DENIED'));
      return null;
    }
    setIsPublishing(true); setLastError(null);
    try {
      const repetitionModel: SpacedRepetitionModel = pubOpts?.repetitionModel ?? 'daily_1_3_7_14_30';
      const startingRepeatLevel = pubOpts?.startingRepeatLevel ?? 'level1';
      const allowVirtualBooks = pubOpts?.allowVirtualBooks ?? true;
      const wantSpacedRep = pubOpts?.applySpacedRepetition ?? true;
      const res = await callPublishWeeklyProgram({
        studentUid: targetStudentUid,
        weekStartIso: weekDescriptor.weekStartIso,
        blocks: workingBlocks,
        coachWeeklyGoalNote: permissions.canWriteCoachNotes ? workingCoachGoalNote : undefined,
        applySpacedRepetition: wantSpacedRep,
        repetitionModel,
        startingRepeatLevel,
        allowVirtualBooks,
        notifyStudent: pubOpts?.notifyStudent ?? true,
      });

      let milestoneCreated = 0;
      const hasMilestoneCandidates = workingBlocks.some(
        (b) =>
          b.spacedRepetitionEnabled &&
          b.blockType !== 'break' &&
          !b.spacedRepetitionSourceBlockId &&
          (b.repetitionModel ?? repetitionModel) === 'milestone_4w_12w'
      );
      if (wantSpacedRep && hasMilestoneCandidates && res.spacedRepetitionCreatedCount === 0 && actorUid) {
        milestoneCreated = await applyMilestoneRepetitionsOnPublish({
          studentUid: targetStudentUid,
          coachUid: actorUid,
          orgId: actorOrgId,
          weekStartIso: weekDescriptor.weekStartIso,
          blocks: workingBlocks,
          studentActiveBooks,
          startingRepeatLevel,
          allowVirtualBooks,
        });
      }

      if (permissions.canWriteCoachNotes && actorUid) {
        await savePerDayCoachNotes({
          studentUid: targetStudentUid,
          coachUid: actorUid,
          orgId: actorOrgId,
          weekStartIso: weekDescriptor.weekStartIso,
          mode: 'publish',
          notesByDay: workingDayCoachNotes,
          previousNotesByDay: baseSourceDayCoachNotes,
        });
      }

      let syncedBookCount = 0;
      if (pubOpts?.syncBooksOnPublish !== false) {
        syncedBookCount = await syncPublishedBlocksToStudentBooks({
          studentUid: targetStudentUid,
          blocks: workingBlocks,
        });
      }

      baseHashRef.current = res.contentHash;
      setDraftBlocks(null); setDraftCoachGoalNote(undefined); setDraftDayCoachNotes({});
      setAutoSaveStatus('idle'); setHasExternalServerUpdate(false);
      setServerProgram((prev) => ({
        ...prev, exists: true, publishState: 'published', hasPendingDraftRevision: false,
        contentHash: res.contentHash, summary: res.summary, dayCoachNotesByDay: workingDayCoachNotes, updatedAtMs: Date.now(),
      }));
      void refreshRecentWeeks();
      return {
        ...res,
        spacedRepetitionCreatedCount: res.spacedRepetitionCreatedCount + milestoneCreated,
        syncedBookCount,
      };
    } catch (err) { setLastError(toStudioError(classifyWeeklyProgramError(err).code)); return null; }
    finally { setIsPublishing(false); }
  }, [
    targetStudentUid, isPublishing, isCoachDraftCapable, weekDescriptor.weekStartIso, workingBlocks,
    permissions.canWriteCoachNotes, workingCoachGoalNote, actorUid, actorOrgId, studentActiveBooks,
    workingDayCoachNotes, baseSourceDayCoachNotes, refreshRecentWeeks,
  ]);

  const copyWeek = useCallback<UseWeeklyProgramStudioReturn['copyWeek']>(async (input) => {
    if (!targetStudentUid || isCopyingWeek || !isCoachDraftCapable) {
      if (!isCoachDraftCapable) setLastError(toStudioError('ACCESS_DENIED'));
      return null;
    }
    setIsCopyingWeek(true); setLastError(null);
    try {
      const res = await callCopyWeekProgram({
        sourceStudentUid: targetStudentUid, sourceWeekStartIso: weekDescriptor.weekStartIso,
        targetStudentUid: input.targetStudentUid ?? targetStudentUid, targetWeekStartIso: input.targetWeekStartIso,
        mode: input.mode, targetDestination: input.targetDestination ?? 'draft', preferSourceDraft: true,
        includeSpacedRepetitionBlocks: input.includeSpacedRepetitionBlocks ?? false,
        lockCopiedBlocks: input.lockCopiedBlocks ?? true,
      });
      void refreshRecentWeeks();
      if (input.navigateAfter && (!input.targetStudentUid || input.targetStudentUid === targetStudentUid)) goToWeek(input.targetWeekStartIso);
      return res;
    } catch (err) { setLastError(toStudioError(classifyWeeklyProgramError(err).code)); return null; }
    finally { setIsCopyingWeek(false); }
  }, [targetStudentUid, isCopyingWeek, isCoachDraftCapable, weekDescriptor.weekStartIso, refreshRecentWeeks, goToWeek]);

  const logBlockExecution = useCallback<UseWeeklyProgramStudioReturn['logBlockExecution']>(async (input) => {
    if (!targetStudentUid || executingBlockIds[input.blockId]) return null;
    if (!permissions.canLogExecution) { setLastError(toStudioError(actorRoleId === 'parent' ? 'PARENT_READ_ONLY' : 'ACCESS_DENIED')); return null; }
    const [prevServer, prevDraft] = [serverProgram, draftBlocks];
    const targetBlk = (prevDraft ?? baseSourceBlocks).find((b) => b.id === input.blockId);
    const willLockExam = Boolean(
      targetBlk &&
      (targetBlk.blockType === 'mock_exam' || targetBlk.taskTypeId === 'mock_exam' || targetBlk.requiresExamResultOnComplete) &&
      !targetBlk.linkedExamResultId &&
      input.status === 'completed'
    );
    const optimisticPayload = {
      ...input,
      status: willLockExam ? ('awaiting_result' as const) : input.status,
      awaitingResultSinceIso: willLockExam ? (targetBlk?.awaitingResultSinceIso ?? formatIstanbulDateIso(Date.now())) : undefined,
    };
    setExecutingBlockIds((prev) => ({ ...prev, [input.blockId]: true })); setLastError(null);
    if (prevDraft !== null) setDraftBlocks(applyOptimisticBlockExecution(prevDraft, optimisticPayload));
    else {
      const optBlocks = applyOptimisticBlockExecution(prevServer.blocks, optimisticPayload);
      setServerProgram({ ...prevServer, blocks: optBlocks, summary: computeWeeklyProgramSummary({ weekStartIso: weekDescriptor.weekStartIso, blocks: toEngineBlocks(optBlocks) }) });
    }
    try {
      const res = await callUpdateStudentTaskProgress({ studentUid: targetStudentUid, weekStartIso: weekDescriptor.weekStartIso, ...input });
      baseHashRef.current = res.contentHash;
      const syncedBlock = normalizeExtendedBlockFields(res.block as unknown as Record<string, unknown>, actorUid ?? targetStudentUid);
      setServerProgram((cur) => ({ ...cur, exists: true, blocks: cur.blocks.map((b) => (b.id === res.blockId ? syncedBlock : b)), summary: res.summary, contentHash: res.contentHash, updatedAtMs: Date.now() }));
      void refreshRecentWeeks();
      return res;
    } catch (err) {
      if (prevDraft !== null) setDraftBlocks(prevDraft); else setServerProgram(prevServer);
      setLastError(toStudioError(classifyWeeklyProgramError(err).code));
      return null;
    } finally { setExecutingBlockIds((prev) => { const next = { ...prev }; delete next[input.blockId]; return next; }); }
  }, [targetStudentUid, executingBlockIds, permissions.canLogExecution, actorRoleId, serverProgram, draftBlocks, baseSourceBlocks, weekDescriptor.weekStartIso, actorUid, refreshRecentWeeks]);

  const logStopwatchSession = useCallback<UseWeeklyProgramStudioReturn['logStopwatchSession']>(async (input) => {
    if (!targetStudentUid || isLoggingStopwatch) return null;
    if (!permissions.canLogExecution) { setLastError(toStudioError(actorRoleId === 'parent' ? 'PARENT_READ_ONLY' : 'ACCESS_DENIED')); return null; }
    setIsLoggingStopwatch(true); setLastError(null);
    try {
      const res = await callLogTaskStopwatchSession({ studentUid: targetStudentUid, weekStartIso: weekDescriptor.weekStartIso, ...input });
      baseHashRef.current = res.contentHash;
      void refreshRecentWeeks();
      return res;
    } catch (err) { setLastError(toStudioError(classifyWeeklyProgramError(err).code)); return null; }
    finally { setIsLoggingStopwatch(false); }
  }, [targetStudentUid, isLoggingStopwatch, permissions.canLogExecution, actorRoleId, weekDescriptor.weekStartIso, refreshRecentWeeks]);

  const carryOverToNextWeek = useCallback<UseWeeklyProgramStudioReturn['carryOverToNextWeek']>(async (carryOpts) => {
    if (!targetStudentUid || isCarryingOver) return null;
    if (!permissions.canManagePlan) { setLastError(toStudioError(actorRoleId === 'parent' ? 'PARENT_READ_ONLY' : 'ACCESS_DENIED')); return null; }
    setIsCarryingOver(true); setLastError(null);
    try {
      const res = await callCarryOverWeeklyProgramBlocks({
        studentUid: targetStudentUid,
        sourceWeekStartIso: weekDescriptor.weekStartIso,
        blockIds: carryOpts?.blockIds,
        targetDayStrategy: carryOpts?.targetDayStrategy,
        markSourceAsCarriedOver: carryOpts?.markSourceAsCarriedOver,
      });
      void refreshRecentWeeks();
      if (carryOpts?.navigateAfter) goToNextWeek();
      return res;
    } catch (err) { setLastError(toStudioError(classifyWeeklyProgramError(err).code)); return null; }
    finally { setIsCarryingOver(false); }
  }, [targetStudentUid, isCarryingOver, permissions.canManagePlan, actorRoleId, weekDescriptor.weekStartIso, refreshRecentWeeks, goToNextWeek]);

  const saveTemplate = useCallback<UseWeeklyProgramStudioReturn['saveTemplate']>(async (input) => {
    if (isSavingTemplate) return null;
    setIsSavingTemplate(true); setLastError(null);
    try { const res = await callSaveWeeklyProgramTemplate(input); await refreshTemplates(); return res; }
    catch (err) { setLastError(toStudioError(classifyWeeklyProgramError(err).code)); return null; }
    finally { setIsSavingTemplate(false); }
  }, [isSavingTemplate, refreshTemplates]);

  const applyTemplate = useCallback<UseWeeklyProgramStudioReturn['applyTemplate']>(async (input) => {
    if (!targetStudentUid || isApplyingTemplate) return null;
    setIsApplyingTemplate(true); setLastError(null);
    try {
      const res = await callApplyWeeklyProgramTemplate({ ...input, studentUid: targetStudentUid, targetWeekStartIso: input.targetWeekStartIso ?? weekDescriptor.weekStartIso });
      setDraftBlocks(null); setHasExternalServerUpdate(false); void refreshRecentWeeks();
      return res;
    } catch (err) { setLastError(toStudioError(classifyWeeklyProgramError(err).code)); return null; }
    finally { setIsApplyingTemplate(false); }
  }, [targetStudentUid, isApplyingTemplate, weekDescriptor.weekStartIso, refreshRecentWeeks]);

  const clearError = useCallback(() => setLastError(null), []);
  return {
    actorUid, actorRoleId, targetStudentUid, weekDescriptor, permissions, canEditBlock, serverProgram, coachDraft,
    publishState, hasPendingDraftRevision, workingBlocks, workingCoachGoalNote,
    workingDayCoachNotes, dayStudentNotes, workingSummary, weightedMetrics, subjectMultipliers,
    availableTaskTypes, studentActiveBooks,
    hasActiveCoachLink, activeCoachLinkId: activeCoachLink?.id ?? null,
    allowStudentSelfProgramTasks, isUpdatingStudentSelfPermission,
    hasUnsavedChanges, hasExternalServerUpdate,
    autoSaveStatus, lastAutoSavedAtMs, isLoadingProgram,
    isSavingPlan, isSavingDraft, isPublishing, isCopyingWeek, isLoggingStopwatch, executingBlockIds, isCarryingOver,
    templates, isLoadingTemplates, isSavingTemplate, isApplyingTemplate, recentWeeks, isLoadingRecentWeeks, lastError,
    appendStudentActiveBook, toggleStudentSelfProgramTasks,
    goToPreviousDay, goToNextDay, goToPreviousWeek, goToNextWeek, goToCurrentWeek, goToWeek, addDraftBlock, updateDraftBlock, deleteDraftBlock,
    moveDraftBlock, reorderDraftDayBlocks, setCoachGoalNoteDraft, setDayCoachNoteDraft, discardDraft, acceptLatestServerProgram,
    savePlanDraft, saveCoachDraft, publishProgram, copyWeek, logBlockExecution, logStopwatchSession,
    carryOverToNextWeek, refreshTemplates, saveTemplate, applyTemplate, refreshRecentWeeks, clearError,
  };
}
