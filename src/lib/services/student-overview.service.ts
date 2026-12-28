// FILE: src/lib/services/student-overview.service.ts
import { auth } from '@/lib/infra/firebase';
import { taxonomyStore } from '@/lib/stores/taxonomyStore';
import type {
  AssessmentResponseDoc,
  AssessmentTemplateDoc,
  CurriculumLevelDoc,
  CurriculumSubjectDoc,
  CurriculumTopicDoc,
  DailyProgramDoc,
  ExamResultDoc,
} from '@/lib/types/domains/academic';
import type {
  MembershipDoc,
  OrganizationDoc,
  UserDoc,
} from '@/lib/types/domains/identity';
import type {
  ResourceCatalogDoc,
  StudentBookDoc,
} from '@/lib/types/domains/library';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import type {
  FirestoreTimestamp,
  PaginatedResult,
} from '@/lib/types/primitives';
import {
  resolveStudentUiPolicy,
  type StudentCoachingRelationMode,
} from '@/lib/utils/access-gate-rules';
import { buildDailyProgramId } from '@/lib/utils/ids';
import {
  addDaysIso,
  buildAcademicContributionGrid,
  computeTodayTaskSummary,
  DEFAULT_XP_RULES,
  evaluatePendingExamTasks,
  evaluateSecretStreak,
  evaluateStreakProgression,
  getAcademicYearBounds,
  getIstanbulDateParts,
  normalizeStreakInfo,
  type AcademicContributionGrid,
  type DailyActivitySummary,
  type EnteredExamLookup,
  type PendingExamTaskItem,
  type TodayTaskSummary,
  type XpRuleItem,
} from '@/lib/utils/student-streak-heatmap';
import {
  resolveStudentAcademicScope,
  resolveTaskTypeMeta,
} from '@/lib/utils/taxonomy-resolver';
import { firestoreService } from './firestore.service';
import type { SyncStudentOverviewStateResult } from './functions-client.service';

export interface ExamChartBarPoint {
  id: string;
  examName: string;
  examDate: string;
  net: number;
}

export interface ExamLevelChartTab {
  levelId: string;
  label: string;
  shortLabel: string;
  trackLabel: string | null;
  averageNet: number | null;
  totalExamsCount: number;
  points: ExamChartBarPoint[];
}

export interface StudentBookPreviewItem {
  id: string;
  resourceId: string;
  title: string;
  subjectName: string;
  completionPercentage: number;
}

export interface StudentSubscriptionOverview {
  hasPackage: boolean;
  packageName: string;
  status: 'active' | 'trial' | 'expired' | 'none';
  isTrial: boolean;
  remainingDays: number;
  totalDays: number;
  elapsedPercent: number;
  autoRenew: boolean;
  endDateIso: string | null;
}

export interface StudentOverviewViewData {
  student: UserDoc | null;
  hasCoachOrOrg: boolean;
  hideBillingAndSubscriptions: boolean;
  sponsoredByOrgName: string | null;
  activeCourseOrg: OrganizationDoc | null;
  activeCoachOrg: OrganizationDoc | null;
  coachingRelationMode: StudentCoachingRelationMode;
  awaitingOrgCoachAssignment: boolean;
  hasCompletedCabaTest: boolean;
  cabaTemplateId: string | null;
  todayProgram: DailyProgramDoc | null;
  todayTaskSummary: TodayTaskSummary;
  subjectNamesById: Record<string, string>;
  topicNamesById: Record<string, string>;
  taskTypeUnitsByCode: Record<string, string>;
  contributionGrid: AcademicContributionGrid;
  examChartTabs: ExamLevelChartTab[];
  bookTracking: {
    finishedBooksCount: number;
    totalTrackedBooksCount: number;
    previewBooks: StudentBookPreviewItem[];
    hasMoreBooks: boolean;
  };
  generalStats: {
    finishedBooksCount: number;
    solvedExamsCount: number;
    completedTasksCount: number;
    totalTasksCount: number;
    todaySuccessRatePercent: number;
  };
  subscriptionSummary: StudentSubscriptionOverview;
  xpRules: XpRuleItem[];
  pendingExamWarnings: PendingExamTaskItem[];
  overdueExamPenalties: PendingExamTaskItem[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

function tsToMillis(ts: FirestoreTimestamp | null | undefined): number | null {
  if (!ts) return null;
  if (typeof ts.toMillis === 'function') {
    return ts.toMillis();
  }
  return null;
}

function normalizeToken(value: string | null | undefined): string {
  return (value ?? '')
    .trim()
    .toLowerCase()
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9]+/g, '_');
}

function computeTrackFilteredNet(
  exam: ExamResultDoc,
  levelId: string,
  trackCode: string | null,
  subjectsById: Map<string, CurriculumSubjectDoc>
): number {
  const levelNorm = normalizeToken(levelId);
  if (levelNorm !== 'ayt' || !trackCode || !exam.scores || typeof exam.scores !== 'object') {
    return Number((Number(exam.totalNet) || 0).toFixed(2));
  }

  const normalizedTrack = trackCode.trim().toUpperCase();
  const entries = Object.entries(exam.scores);
  if (entries.length === 0) {
    return Number((Number(exam.totalNet) || 0).toFixed(2));
  }

  const matchedNets: number[] = [];
  for (const [subjectKey, scoreObj] of entries) {
    const netVal = Number(scoreObj?.net);
    if (!Number.isFinite(netVal)) continue;
    const subjDoc = subjectsById.get(subjectKey);
    const subjBranches = subjDoc?.branchCodesByLevel?.[levelId] ?? [];
    const subjTracks = subjDoc?.applicableTrackIds ?? [];
    const keyNorm = normalizeToken(subjectKey);

    const matchesBranch =
      subjBranches.some((b) => b.toUpperCase() === normalizedTrack) ||
      subjTracks.some((tr) => normalizeToken(tr).includes(normalizeToken(normalizedTrack)));

    if (matchesBranch) {
      matchedNets.push(netVal);
      continue;
    }

    // Dinamik subject metadata eksikse skor anahtarı üzerinden güvenli eşleştirme
    const isMath = keyNorm.includes('mat') || keyNorm.includes('geom');
    const isFen =
      keyNorm.includes('fiz') || keyNorm.includes('kim') || keyNorm.includes('biyo');
    const isEdbSos1 =
      keyNorm.includes('edeb') ||
      keyNorm.includes('tarih_1') ||
      keyNorm.includes('tar1') ||
      keyNorm.includes('cog_1') ||
      keyNorm.includes('cog1');
    const isSos2 =
      keyNorm.includes('tarih_2') ||
      keyNorm.includes('tar2') ||
      keyNorm.includes('cog_2') ||
      keyNorm.includes('cog2') ||
      keyNorm.includes('fels') ||
      keyNorm.includes('din');
    const isDil =
      keyNorm.includes('dil') ||
      keyNorm.includes('ing') ||
      keyNorm.includes('ydt');

    if (
      (normalizedTrack === 'SAY' && (isMath || isFen)) ||
      (normalizedTrack === 'EA' && (isMath || isEdbSos1)) ||
      ((normalizedTrack === 'SOZ' || normalizedTrack === 'SÖZ') && (isEdbSos1 || isSos2)) ||
      ((normalizedTrack === 'DIL' || normalizedTrack === 'DİL') && isDil)
    ) {
      matchedNets.push(netVal);
    }
  }

  if (matchedNets.length === 0) {
    return Number((Number(exam.totalNet) || 0).toFixed(2));
  }
  const sum = matchedNets.reduce((acc, v) => acc + v, 0);
  return Number(sum.toFixed(2));
}

function examMatchesLevel(exam: ExamResultDoc, level: CurriculumLevelDoc): boolean {
  const examTypeNorm = normalizeToken(exam.examType);
  const examNameNorm = normalizeToken(exam.examName);
  const idNorm = normalizeToken(level.id);
  const shortNorm = normalizeToken(level.shortName);
  const nameNorm = normalizeToken(level.name);

  if (!examTypeNorm && !examNameNorm) return false;

  return (
    examTypeNorm === idNorm ||
    examTypeNorm === shortNorm ||
    examTypeNorm === nameNorm ||
    examTypeNorm.includes(idNorm) ||
    examNameNorm.includes(shortNorm)
  );
}

function parseXpRulesFromSetting(settingDoc: Record<string, unknown> | null): XpRuleItem[] {
  if (!settingDoc) return [...DEFAULT_XP_RULES];
  const cfg = (settingDoc.config ?? settingDoc) as Record<string, unknown>;
  const rawRules = cfg.xpRules;
  if (!Array.isArray(rawRules) || rawRules.length === 0) {
    return [...DEFAULT_XP_RULES];
  }

  const parsed: XpRuleItem[] = [];
  for (const item of rawRules) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const key = typeof rec.key === 'string' && rec.key.trim() ? rec.key.trim() : '';
    const label = typeof rec.label === 'string' && rec.label.trim() ? rec.label.trim() : '';
    const xpText =
      typeof rec.xpText === 'string' && rec.xpText.trim()
        ? rec.xpText.trim()
        : typeof rec.points === 'number'
          ? `+${rec.points} XP`
          : '';
    const description =
      typeof rec.description === 'string' ? rec.description.trim() : '';
    if (key && label && xpText) {
      parsed.push({ key, label, xpText, description });
    }
  }

  return parsed.length > 0 ? parsed : [...DEFAULT_XP_RULES];
}

function buildSubscriptionSummary(student: UserDoc | null): StudentSubscriptionOverview {
  if (!student) {
    return {
      hasPackage: false,
      packageName: '',
      status: 'none',
      isTrial: false,
      remainingDays: 0,
      totalDays: 28,
      elapsedPercent: 0,
      autoRenew: false,
      endDateIso: null,
    };
  }

  const snap = (student.entitlementSnapshot ?? null) as Record<string, unknown> | null;
  const packageName =
    (typeof snap?.packageName === 'string' && snap.packageName.trim()) ||
    (typeof student.subscriptionPlan === 'string' && student.subscriptionPlan.trim()) ||
    '';

  const rawStatus = String(student.subscriptionStatus ?? 'none');
  const isTrial = Boolean(student.isTrial || rawStatus === 'trial');
  const startMs = tsToMillis(student.subscriptionStartDate);
  const endMs = tsToMillis(student.subscriptionEndDate);
  const nowMs = Date.now();

  const totalDaysFromSnap =
    typeof snap?.durationDays === 'number' && snap.durationDays > 0
      ? Math.round(snap.durationDays)
      : isTrial
        ? 7
        : 28;
  const computedTotalDays =
    startMs !== null && endMs !== null && endMs > startMs
      ? Math.max(1, Math.round((endMs - startMs) / DAY_MS))
      : totalDaysFromSnap;

  let status: 'active' | 'trial' | 'expired' | 'none' = 'none';
  if (rawStatus === 'active' || rawStatus === 'trial') {
    if (endMs !== null && endMs <= nowMs) {
      status = 'expired';
    } else {
      status = rawStatus === 'trial' ? 'trial' : 'active';
    }
  } else if (rawStatus === 'expired' || packageName) {
    status = 'expired';
  }

  const hasPackage = status !== 'none' && Boolean(packageName || endMs !== null);
  const remainingDays =
    endMs !== null && endMs > nowMs ? Math.ceil((endMs - nowMs) / DAY_MS) : 0;
  const elapsedDays = Math.max(0, computedTotalDays - remainingDays);
  const elapsedPercent =
    status === 'expired'
      ? 100
      : computedTotalDays > 0
        ? Math.max(0, Math.min(100, Math.round((elapsedDays / computedTotalDays) * 100)))
        : 0;

  return {
    hasPackage,
    packageName: packageName || (isTrial ? '7 Günlük Deneme Paketi' : 'Koçluk Paketi'),
    status,
    isTrial,
    remainingDays,
    totalDays: computedTotalDays,
    elapsedPercent,
    autoRenew: Boolean(student.autoRenew),
    endDateIso: endMs !== null ? new Date(endMs).toISOString().slice(0, 10) : null,
  };
}

function buildEnteredExamLookup(exams: readonly ExamResultDoc[]): EnteredExamLookup {
  const examResultIds = new Set<string>();
  const examDates = new Set<string>();
  const resourceDateKeys = new Set<string>();

  for (const e of exams) {
    examResultIds.add(e.id);
    if (e.examDate) {
      const iso = e.examDate.slice(0, 10);
      examDates.add(iso);
      if (e.resourceId) {
        resourceDateKeys.add(`${e.resourceId}_${iso}`);
      }
    }
  }

  return { examResultIds, examDates, resourceDateKeys };
}

class StudentOverviewService {
  async getStudentOverviewBundle(
    uid: string,
    memberships: readonly MembershipDoc[] = []
  ): Promise<StudentOverviewViewData> {
    const { todayIso } = getIstanbulDateParts();
    const bounds = getAcademicYearBounds();
    const todayProgramId = buildDailyProgramId(uid, todayIso);

    const [
      student,
      todayProgram,
      yearPrograms,
      recentExams,
      studentBooksRes,
      templatesRes,
      responsesRes,
      levelsRes,
      subjectsRes,
      topicsRes,
      systemSettingsDoc,
      taxonomy,
    ] = await Promise.all([
      firestoreService.getById('users', uid).catch(() => null),
      firestoreService.getById('daily_programs', todayProgramId).catch(() => null),
      this.fetchAcademicYearProgramsSafe(uid, bounds.startIso, bounds.endIso),
      this.fetchRecentExamsSafe(uid),
      firestoreService
        .getPaginated('student_books', {
          where: [{ field: 'studentId', op: '==', value: uid }],
          limit: 50,
        })
        .catch(() => ({ items: [] as StudentBookDoc[] })),
      firestoreService
        .getPaginated('assessment_templates', {
          where: [
            { field: 'isActive', op: '==', value: true },
            { field: 'orgId', op: '==', value: null },
          ],
          limit: 30,
        })
        .catch(() => ({ items: [] as AssessmentTemplateDoc[] })),
      firestoreService
        .getPaginated('assessment_responses', {
          where: [{ field: 'studentId', op: '==', value: uid }],
          limit: 30,
        })
        .catch(() => ({ items: [] as AssessmentResponseDoc[] })),
      firestoreService
        .getPaginated('curriculum_levels', {
          where: [{ field: 'isActive', op: '==', value: true }],
          limit: 30,
        })
        .catch(() => ({ items: [] as CurriculumLevelDoc[] })),
      this.fetchBoundedCollectionSafe('curriculum_subjects', 2)
        .then((items) => ({ items }))
        .catch(() => ({ items: [] as CurriculumSubjectDoc[] })),
      this.fetchBoundedCollectionSafe('curriculum_topics', 3)
        .then((items) => ({ items }))
        .catch(() => ({ items: [] as CurriculumTopicDoc[] })),
      firestoreService.getById('system_settings', 'system').catch(() => null),
      taxonomyStore.loadTaxonomyOnce(),
    ]);

    const courseOrgIdToLoad = student?.activeCourseOrgId?.trim() || null;
    const coachOrgIdToLoad = student?.activeCoachOrgId?.trim() || null;

    const [activeCourseOrg, fetchedCoachOrg] = await Promise.all([
      courseOrgIdToLoad
        ? firestoreService.getById('organizations', courseOrgIdToLoad).catch(() => null)
        : Promise.resolve(null),
      coachOrgIdToLoad && coachOrgIdToLoad !== courseOrgIdToLoad
        ? firestoreService.getById('organizations', coachOrgIdToLoad).catch(() => null)
        : Promise.resolve(null),
    ]);
    const activeCoachOrg =
      coachOrgIdToLoad && coachOrgIdToLoad === courseOrgIdToLoad
        ? activeCourseOrg
        : fetchedCoachOrg;

    const uiPolicy = resolveStudentUiPolicy(student, activeCourseOrg, activeCoachOrg);
    const hideBillingAndSubscriptions = uiPolicy.hideBillingAndPricing;
    const awaitingOrgCoachAssignment = Boolean(
      coachOrgIdToLoad && !(student?.activeCoachId && student.activeCoachId.trim())
    );

    const hasCoachOrOrg = Boolean(
      (student?.activeCoachId && student.activeCoachId.trim()) ||
        coachOrgIdToLoad ||
        courseOrgIdToLoad ||
        memberships.some((m) => m.status === 'active' && !m.isDeleted)
    );

    // ÇABA testi tamamlanma durumu
    const cabaTemplate = templatesRes.items.find((tpl) => {
      const codeUpper = (tpl.code ?? '').trim().toUpperCase();
      const titleUpper = (tpl.title ?? '').trim().toUpperCase();
      return (
        codeUpper === 'CABA' ||
        codeUpper.includes('CABA') ||
        titleUpper.includes('ÇABA') ||
        titleUpper.includes('CABA')
      );
    });
    const cabaTemplateId = cabaTemplate?.id ?? 'caba';
    const hasCompletedCabaTest = responsesRes.items.some((resp) => {
      if (cabaTemplate && resp.templateId === cabaTemplate.id) return true;
      const tid = (resp.templateId ?? '').toLowerCase();
      return tid.includes('caba');
    });

    // Sözlük haritaları
    const subjectsById = new Map<string, CurriculumSubjectDoc>();
    const subjectNamesById: Record<string, string> = {};
    for (const s of subjectsRes.items) {
      subjectsById.set(s.id, s);
      subjectNamesById[s.id] = s.name;
    }

    const topicNamesById: Record<string, string> = {};
    for (const tp of topicsRes.items) {
      topicNamesById[tp.id] = tp.name;
    }

    const taskTypeUnitsByCode: Record<string, string> = {};
    for (const tt of taxonomy.taskTypes) {
      taskTypeUnitsByCode[tt.code] = tt.unitLabel;
    }

    // 1 Temmuz – 30 Haziran katkı haritası + genel görev sayacı
    const normalizedStreak = normalizeStreakInfo(student?.streakInfo);
    const frozenDateSet = new Set(normalizedStreak.frozenDates);
    const dailyActivityMap: Record<string, DailyActivitySummary> = {};
    let totalTasksCount = 0;
    let completedTasksCount = 0;

    const programMapByDate = new Map<string, DailyProgramDoc>();
    for (const p of yearPrograms) {
      if (p.programDate) {
        programMapByDate.set(p.programDate.slice(0, 10), p);
      }
    }
    if (todayProgram?.programDate) {
      programMapByDate.set(todayProgram.programDate.slice(0, 10), todayProgram);
    }

    for (const [dateIso, prog] of programMapByDate.entries()) {
      if (!prog.isPublished) continue;
      const tasks = Array.isArray(prog.tasks) ? prog.tasks : [];
      const dayTotal = tasks.length;
      const dayCompleted = tasks.filter(
        (t) => t.isDone && t.status !== 'missed_no_result'
      ).length;
      totalTasksCount += dayTotal;
      completedTasksCount += dayCompleted;

      const pct = dayTotal > 0 ? Math.round((dayCompleted / dayTotal) * 100) : 0;
      const isFrozen = frozenDateSet.has(dateIso);
      dailyActivityMap[dateIso] = {
        completionPercent: pct,
        completedTasks: dayCompleted,
        totalTasks: dayTotal,
        status: isFrozen
          ? 'frozen'
          : dayTotal === 0
            ? 'rest'
            : pct >= 85
              ? 'completed'
              : 'missed',
      };
    }

    for (const fDate of frozenDateSet) {
      if (!dailyActivityMap[fDate]) {
        dailyActivityMap[fDate] = {
          completionPercent: 0,
          completedTasks: 0,
          totalTasks: 0,
          status: 'frozen',
        };
      }
    }

    const contributionGrid = buildAcademicContributionGrid(
      dailyActivityMap,
      bounds,
      todayIso
    );

    const enteredLookup = buildEnteredExamLookup(recentExams);
    const todayTaskSummary = computeTodayTaskSummary(todayProgram, enteredLookup);

    // Görev türü birim yedeklerini bugünkü görevler için tamamla
    for (const item of todayTaskSummary.items) {
      const code = item.task.taskTypeCode || item.task.type;
      if (code && !taskTypeUnitsByCode[code]) {
        const meta = resolveTaskTypeMeta(taxonomy.taskTypes, code);
        taskTypeUnitsByCode[code] = item.task.unitLabel || meta.unitLabel;
      }
    }

    // Son 30 günlük deneme görevlerinden uyarı/ceza hesabı
    const cutoff30 = addDaysIso(todayIso, -30);
    const recentProgramsForExams = Array.from(programMapByDate.values()).filter(
      (p) => p.programDate >= cutoff30 && p.programDate <= todayIso
    );
    const pendingEval = evaluatePendingExamTasks(
      recentProgramsForExams,
      enteredLookup,
      todayIso
    );

    // Dinamik sınav kademesi sekmeleri (sıfır hardcode "TYT / AYT")
    const academicScope = resolveStudentAcademicScope(
      taxonomy,
      levelsRes.items,
      subjectsRes.items,
      [],
      {
        gradeId: student?.studentProfile?.gradeId,
        trackId: student?.studentProfile?.trackId,
        branchCode: student?.studentProfile?.branchCode,
        targetExamLevelIds: student?.studentProfile?.targetExamLevelIds,
        curriculumVersion: student?.studentProfile?.curriculumVersion,
      }
    );

    const activeTrackCode =
      academicScope.selectedTrack?.code ??
      student?.studentProfile?.branchCode ??
      student?.studentProfile?.trackId ??
      null;
    const activeTrackShortLabel =
      academicScope.selectedTrack?.shortLabel ?? activeTrackCode ?? null;

    const scopedLevels: CurriculumLevelDoc[] =
      academicScope.examLevels.length > 0
        ? academicScope.examLevels
        : levelsRes.items
            .filter((l) => l.isActive)
            .sort((a, b) => a.sortOrder - b.sortOrder);

    const examChartTabs: ExamLevelChartTab[] = scopedLevels.map((lvl) => {
      const matchingExams = recentExams.filter((ex) => examMatchesLevel(ex, lvl));
      const isAytLevel = normalizeToken(lvl.id) === 'ayt' || normalizeToken(lvl.shortName) === 'ayt';
      const showTrack =
        isAytLevel &&
        activeTrackShortLabel &&
        normalizeToken(activeTrackShortLabel) !== 'genel';

      const computedPoints: ExamChartBarPoint[] = matchingExams
        .slice(0, 8)
        .reverse()
        .map((ex) => ({
          id: ex.id,
          examName: ex.examName,
          examDate: ex.examDate,
          net: computeTrackFilteredNet(ex, lvl.id, activeTrackCode, subjectsById),
        }));

      const allNets = matchingExams.map((ex) =>
        computeTrackFilteredNet(ex, lvl.id, activeTrackCode, subjectsById)
      );
      const averageNet =
        allNets.length > 0
          ? Number(
              (allNets.reduce((acc, v) => acc + v, 0) / allNets.length).toFixed(2)
            )
          : null;

      return {
        levelId: lvl.id,
        label: showTrack ? `${lvl.shortName} (${activeTrackShortLabel})` : lvl.shortName || lvl.name,
        shortLabel: lvl.shortName || lvl.name,
        trackLabel: showTrack ? activeTrackShortLabel : null,
        averageNet,
        totalExamsCount: matchingExams.length,
        points: computedPoints,
      };
    });

    // Eğer hiç tanımlı kademe yoksa, çözülmüş denemelerin türlerinden dinamik sekme üret
    if (examChartTabs.length === 0 && recentExams.length > 0) {
      const byType = new Map<string, ExamResultDoc[]>();
      for (const ex of recentExams) {
        const key = (ex.examType || 'genel').toUpperCase();
        const list = byType.get(key) ?? [];
        list.push(ex);
        byType.set(key, list);
      }
      for (const [typeKey, list] of byType.entries()) {
        const points = list
          .slice(0, 8)
          .reverse()
          .map((ex) => ({
            id: ex.id,
            examName: ex.examName,
            examDate: ex.examDate,
            net: Number((Number(ex.totalNet) || 0).toFixed(2)),
          }));
        const avg =
          list.length > 0
            ? Number(
                (
                  list.reduce((acc, ex) => acc + (Number(ex.totalNet) || 0), 0) /
                  list.length
                ).toFixed(2)
              )
            : null;
        examChartTabs.push({
          levelId: typeKey.toLowerCase(),
          label: typeKey,
          shortLabel: typeKey,
          trackLabel: null,
          averageNet: avg,
          totalExamsCount: list.length,
          points,
        });
      }
    }

    // Kitap takibi (ilk 4 kitap için kaynak kataloğu çözümü)
    const sortedBooks = [...studentBooksRes.items].sort(
      (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)
    );
    const finishedBooksCount = sortedBooks.filter(
      (b) => (Number(b.completionPercentage) || 0) >= 100
    ).length;

    const topBooks = sortedBooks.slice(0, 4);
    const catalogDocs = await Promise.all(
      topBooks.map((b) =>
        b.resourceId
          ? firestoreService
              .getById('resources_catalog', b.resourceId)
              .catch(() => null)
          : Promise.resolve<ResourceCatalogDoc | null>(null)
      )
    );

    const previewBooks: StudentBookPreviewItem[] = topBooks.map((book, idx) => {
      const catalog = catalogDocs[idx];
      const subjectName =
        (catalog?.subjectId && subjectNamesById[catalog.subjectId]) ||
        'Genel Kaynak';
      return {
        id: book.id,
        resourceId: book.resourceId,
        title: catalog?.title || 'Takip Edilen Kaynak',
        subjectName,
        completionPercentage: Math.max(
          0,
          Math.min(100, Math.round(Number(book.completionPercentage) || 0))
        ),
      };
    });

    const subscriptionSummary = buildSubscriptionSummary(student);
    const xpRules = parseXpRulesFromSetting(
      systemSettingsDoc as unknown as Record<string, unknown> | null
    );

    return {
      student,
      hasCoachOrOrg,
      hideBillingAndSubscriptions,
      sponsoredByOrgName:
        uiPolicy.coachingSponsorOrgName ?? activeCoachOrg?.name ?? null,
      activeCourseOrg,
      activeCoachOrg,
      coachingRelationMode: uiPolicy.coachingRelationMode,
      awaitingOrgCoachAssignment,
      hasCompletedCabaTest,
      cabaTemplateId,
      todayProgram,
      todayTaskSummary,
      subjectNamesById,
      topicNamesById,
      taskTypeUnitsByCode,
      contributionGrid,
      examChartTabs,
      bookTracking: {
        finishedBooksCount,
        totalTrackedBooksCount: sortedBooks.length,
        previewBooks,
        hasMoreBooks: sortedBooks.length > 4,
      },
      generalStats: {
        finishedBooksCount,
        solvedExamsCount: recentExams.length,
        completedTasksCount,
        totalTasksCount,
        todaySuccessRatePercent: todayTaskSummary.successRatePercent,
      },
      subscriptionSummary,
      xpRules,
      pendingExamWarnings: pendingEval.warningPendingExams,
      overdueExamPenalties: pendingEval.overduePenaltyExams,
    };
  }

  async requestBrowserNotificationPermissionAndRegister(
    uid: string
  ): Promise<'granted' | 'denied' | 'default' | 'unsupported'> {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return 'unsupported';
    }
    const permission = await window.Notification.requestPermission();
    if (permission === 'granted') {
      const deviceId = `${uid}_web_browser`;
      const deviceName =
        typeof navigator !== 'undefined' && navigator.userAgent
          ? navigator.userAgent.slice(0, 80)
          : 'Web Browser';
      await firestoreService.setWithId('user_devices', deviceId, {
        userId: uid,
        fcmToken: `web_notification_enabled_${uid}`,
        platform: 'web',
        deviceName,
        isActive: true,
      });
    }
    return permission;
  }

  private async fetchBoundedCollectionSafe<
    K extends 'curriculum_subjects' | 'curriculum_topics',
  >(
    collectionName: K,
    maxPages: number
  ): Promise<
    K extends 'curriculum_subjects'
      ? CurriculumSubjectDoc[]
      : CurriculumTopicDoc[]
  > {
    const items: Array<CurriculumSubjectDoc | CurriculumTopicDoc> = [];
    let cursor: QueryDocumentSnapshot<DocumentData> | null = null;

    for (let page = 0; page < maxPages; page += 1) {
      const res: PaginatedResult<
        CurriculumSubjectDoc | CurriculumTopicDoc,
        QueryDocumentSnapshot<DocumentData>
      > = await firestoreService.getPaginated(collectionName, {
        where: [{ field: 'isActive', op: '==', value: true }],
        limit: 100,
        cursor,
      });
      items.push(...res.items);
      if (!res.hasMore || !res.lastCursor) {
        break;
      }
      cursor = res.lastCursor;
    }

    return items as K extends 'curriculum_subjects'
      ? CurriculumSubjectDoc[]
      : CurriculumTopicDoc[];
  }

  private async fetchAcademicYearProgramsSafe(
    uid: string,
    startIso: string,
    endIso: string
  ): Promise<DailyProgramDoc[]> {
    const PAGE_SIZE = 100;
    const MAX_PAGES = 4;

    try {
      const collected: DailyProgramDoc[] = [];
      let cursor: QueryDocumentSnapshot<DocumentData> | null = null;

      for (let page = 0; page < MAX_PAGES; page += 1) {
        const res: PaginatedResult<
          DailyProgramDoc,
          QueryDocumentSnapshot<DocumentData>
        > = await firestoreService.getPaginated('daily_programs', {
          where: [
            { field: 'studentId', op: '==', value: uid },
            { field: 'programDate', op: '>=', value: startIso },
            { field: 'programDate', op: '<=', value: endIso },
          ],
          orderBy: [{ field: 'programDate', direction: 'desc' }],
          limit: PAGE_SIZE,
          cursor,
        });
        collected.push(...res.items);
        if (!res.hasMore || !res.lastCursor) {
          break;
        }
        cursor = res.lastCursor;
      }
      return collected;
    } catch {
      const collected: DailyProgramDoc[] = [];
      let cursor: QueryDocumentSnapshot<DocumentData> | null = null;

      for (let page = 0; page < MAX_PAGES; page += 1) {
        const res: PaginatedResult<
          DailyProgramDoc,
          QueryDocumentSnapshot<DocumentData>
        > | null = await firestoreService
          .getPaginated('daily_programs', {
            where: [{ field: 'studentId', op: '==', value: uid }],
            limit: PAGE_SIZE,
            cursor,
          })
          .catch(() => null);
        if (!res) break;
        collected.push(...res.items);
        if (!res.hasMore || !res.lastCursor) {
          break;
        }
        cursor = res.lastCursor;
      }

      return collected.filter(
        (p) => p.programDate >= startIso && p.programDate <= endIso
      );
    }
  }

  private async fetchRecentExamsSafe(uid: string): Promise<ExamResultDoc[]> {
    try {
      const res = await firestoreService.getPaginated('exam_results', {
        where: [{ field: 'studentId', op: '==', value: uid }],
        orderBy: [{ field: 'examDate', direction: 'desc' }],
        limit: 40,
      });
      return res.items;
    } catch {
      const fallback = await firestoreService
        .getPaginated('exam_results', {
          where: [{ field: 'studentId', op: '==', value: uid }],
          limit: 40,
        })
        .catch(() => ({ items: [] as ExamResultDoc[] }));
      return [...fallback.items].sort((a, b) =>
        b.examDate.localeCompare(a.examDate)
      );
    }
  }
}

export const studentOverviewService = new StudentOverviewService();

/**
 * Cloud Functions yayında olmadığında (ör. AI Studio önizleme) istemciden
 * users.streakInfo/xp yazmadan salt-okur hesaplama yapan güvenli yedek motor.
 */
export async function computeReadOnlyStudentOverviewSyncFallback(): Promise<SyncStudentOverviewStateResult> {
  const uid = auth.currentUser?.uid;
  const { todayIso, yesterdayIso, weekStartIso, weekEndIso } =
    getIstanbulDateParts();

  if (!uid) {
    const emptySecret = evaluateSecretStreak(0, 0, weekStartIso);
    return {
      streakInfo: {
        count: 0,
        currentStreak: 0,
        longestStreak: 0,
        freezeRights: 0,
        freezeCount: 0,
        lastActivityDate: null,
        lastStreakCalculatedDate: yesterdayIso,
        frozenDates: [],
        secretStreak: { ...emptySecret, weekStartIso },
      },
      secretStreak: { ...emptySecret, weekStartIso },
      pendingExamWarningsCount: 0,
      overdueExamPenaltyCount: 0,
      xpTotal: 0,
      generatedRemindersCount: 0,
    };
  }

  const [student, programsRes, examsRes, aiChatsRes] = await Promise.all([
    firestoreService.getById('users', uid).catch(() => null),
    firestoreService
      .getPaginated('daily_programs', {
        where: [{ field: 'studentId', op: '==', value: uid }],
        limit: 35,
      })
      .catch(() => ({ items: [] as DailyProgramDoc[] })),
    firestoreService
      .getPaginated('exam_results', {
        where: [{ field: 'studentId', op: '==', value: uid }],
        limit: 40,
      })
      .catch(() => ({ items: [] as ExamResultDoc[] })),
    firestoreService
      .getPaginated('ai_chats', {
        where: [{ field: 'userId', op: '==', value: uid }],
        limit: 10,
      })
      .catch(() => ({ items: [] })),
  ]);

  const normalized = normalizeStreakInfo(student?.streakInfo);
  const cutoff14 = addDaysIso(todayIso, -14);
  const enteredLookup = buildEnteredExamLookup(examsRes.items);
  const recent14 = programsRes.items.filter(
    (p) => p.programDate >= cutoff14 && p.programDate < todayIso
  );
  const examEval = evaluatePendingExamTasks(recent14, enteredLookup, todayIso);

  const lastCalc = normalized.lastStreakCalculatedDate;
  const daysToProcess = programsRes.items
    .filter(
      (p) =>
        p.isPublished &&
        p.programDate <= yesterdayIso &&
        (!lastCalc || p.programDate > lastCalc)
    )
    .map((p) => {
      const tasks = Array.isArray(p.tasks) ? p.tasks : [];
      const totalTasks = tasks.length;
      const completedTasks = tasks.filter(
        (t) => t.isDone && t.status !== 'missed_no_result'
      ).length;
      return {
        dateIso: p.programDate.slice(0, 10),
        totalTasks,
        completedTasks,
        completionPercent:
          totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0,
      };
    });

  const progression = evaluateStreakProgression({
    initialStreak: normalized.currentStreak,
    initialLongestStreak: normalized.longestStreak,
    initialFreezeCount: normalized.freezeCount,
    initialFrozenDates: normalized.frozenDates,
    days: daysToProcess,
    hasOverdueExamPenalty: examEval.overduePenaltyExams.length > 0,
  });

  const weeklyExamCount = examsRes.items.filter(
    (e) => e.examDate >= weekStartIso && e.examDate <= weekEndIso
  ).length;
  const weekStartMs = Date.parse(`${weekStartIso}T00:00:00+03:00`);
  const weeklyAiChatsCount = aiChatsRes.items.filter((chat) => {
    const upd = tsToMillis(chat.updatedAt);
    return upd !== null && upd >= weekStartMs;
  }).length;
  const secretStreak = evaluateSecretStreak(
    weeklyExamCount,
    weeklyAiChatsCount,
    weekStartIso
  );

  return {
    streakInfo: {
      count: progression.currentStreak,
      currentStreak: progression.currentStreak,
      longestStreak: progression.longestStreak,
      freezeRights: progression.freezeCount,
      freezeCount: progression.freezeCount,
      lastActivityDate:
        student?.streakInfo?.lastActivityDate ?? yesterdayIso,
      lastStreakCalculatedDate: yesterdayIso,
      frozenDates: progression.frozenDates,
      secretStreak: { ...secretStreak, weekStartIso },
    },
    secretStreak: { ...secretStreak, weekStartIso },
    pendingExamWarningsCount: examEval.warningPendingExams.length,
    overdueExamPenaltyCount: examEval.overduePenaltyExams.length,
    xpTotal: Math.max(0, Math.floor(Number(student?.xp ?? 0) || 0)),
    generatedRemindersCount: 0,
  };
}
