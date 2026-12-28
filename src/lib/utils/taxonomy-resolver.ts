// FILE: src/lib/utils/taxonomy-resolver.ts
import { ACADEMIC_GRADE_CATEGORIES } from '@/lib/types/constants';
import type {
  AcademicCurriculumVersion,
  AcademicGradeLevel,
  AcademicTaskType,
  AcademicTaskTypeInputMode,
  AcademicTaxonomySettings,
  AcademicTrack,
  CurriculumLevelDoc,
  CurriculumLevelExamRules,
  CurriculumSubjectDoc,
  CurriculumTopicDoc,
} from '@/lib/types/domains/academic';

import {
  buildSyncedSubjectQuestionLimits,
  computeLevelQuestionSummary,
  resolveMetronomeMetricsForLevel,
  sanitizeSubjectBlueprints,
} from './exam-blueprint';

export const DEFAULT_EXAM_RULES: CurriculumLevelExamRules = {
  wrongToCorrectDivisor: 4,
  defaultDurationMinutes: 120,
  blockAlertMinutes: 20,
  rhythmTickSeconds: 75,
  startTimeHint: null,
  subjectQuestionLimits: {},
  subjectBlueprints: [],
  totalQuestionCount: 0,
  effectiveQuestionsPerStudent: 0,
  trackQuestionTotals: {},
  bufferMinutes: 0,
  rhythmMode: 'auto',
};

export const DEFAULT_CURRICULUM_VERSIONS: AcademicCurriculumVersion[] = [
  {
    code: '2024_maarif',
    label: 'Türkiye Yüzyılı Maarif Modeli (2024+)',
    isDefault: false,
    isActive: true,
  },
  {
    code: 'mevcut_mufredat',
    label: 'Geçiş / Mevcut Müfredat',
    isDefault: true,
    isActive: true,
  },
  {
    code: 'kpss_genel',
    label: 'KPSS & Yetişkin Sınavları Müfredatı',
    isDefault: false,
    isActive: true,
  },
];

export const DEFAULT_TRACKS: AcademicTrack[] = [
  {
    id: 'track_genel',
    code: 'GENEL',
    label: 'Genel',
    shortLabel: 'GENEL',
    description: 'Ortaokul, 9-10. sınıf ortak müfredat veya genel hazırlık alanı.',
    orderIndex: 10,
    isActive: true,
  },
  {
    id: 'track_say',
    code: 'SAY',
    label: 'Sayısal (SAY)',
    shortLabel: 'SAY',
    description: 'Matematik ve Fen Bilimleri ağırlıklı lise / YKS alanı.',
    orderIndex: 20,
    isActive: true,
  },
  {
    id: 'track_ea',
    code: 'EA',
    label: 'Eşit Ağırlık (EA)',
    shortLabel: 'EA',
    description: 'Matematik ve Türk Dili-Edebiyatı / Sosyal-1 ağırlıklı alan.',
    orderIndex: 30,
    isActive: true,
  },
  {
    id: 'track_soz',
    code: 'SOZ',
    label: 'Sözel (SÖZ)',
    shortLabel: 'SÖZ',
    description: 'Türk Dili-Edebiyatı ve Sosyal Bilimler ağırlıklı alan.',
    orderIndex: 40,
    isActive: true,
  },
  {
    id: 'track_dil',
    code: 'DIL',
    label: 'Yabancı Dil (DİL)',
    shortLabel: 'DİL',
    description: 'TYT ve Yabancı Dil Testi (YDT) odaklı alan.',
    orderIndex: 50,
    isActive: true,
  },
  {
    id: 'track_kpss_orta',
    code: 'KPSS_ORTA',
    label: 'KPSS Ortaöğretim',
    shortLabel: 'KPSS-O',
    description: 'Lise mezunu KPSS Genel Yetenek - Genel Kültür adayları.',
    orderIndex: 60,
    isActive: true,
  },
  {
    id: 'track_kpss_onlisans',
    code: 'KPSS_ONLISANS',
    label: 'KPSS Önlisans',
    shortLabel: 'KPSS-ÖL',
    description: 'Önlisans mezunu KPSS GY-GK adayları.',
    orderIndex: 70,
    isActive: true,
  },
  {
    id: 'track_kpss_lisans',
    code: 'KPSS_LISANS',
    label: 'KPSS Lisans (GY-GK)',
    shortLabel: 'KPSS-L',
    description: 'Lisans mezunu KPSS Genel Yetenek - Genel Kültür adayları.',
    orderIndex: 80,
    isActive: true,
  },
  {
    id: 'track_kpss_oabt',
    code: 'KPSS_OABT',
    label: 'KPSS ÖABT',
    shortLabel: 'ÖABT',
    description: 'Öğretmenlik Alan Bilgisi Testi ve Eğitim Bilimleri hazırlığı.',
    orderIndex: 90,
    isActive: true,
  },
];

export const DEFAULT_GRADE_LEVELS: AcademicGradeLevel[] = [
  {
    id: 'grade_5',
    code: '5',
    label: '5. Sınıf',
    category: ACADEMIC_GRADE_CATEGORIES.MIDDLE_SCHOOL,
    orderIndex: 10,
    allowedTrackIds: ['track_genel'],
    requiresTrackSelection: false,
    defaultExamLevelIds: ['okul_yazilisi'],
    activeCurriculumVersion: '2024_maarif',
    isActive: true,
  },
  {
    id: 'grade_6',
    code: '6',
    label: '6. Sınıf',
    category: ACADEMIC_GRADE_CATEGORIES.MIDDLE_SCHOOL,
    orderIndex: 20,
    allowedTrackIds: ['track_genel'],
    requiresTrackSelection: false,
    defaultExamLevelIds: ['okul_yazilisi'],
    activeCurriculumVersion: 'mevcut_mufredat',
    isActive: true,
  },
  {
    id: 'grade_7',
    code: '7',
    label: '7. Sınıf',
    category: ACADEMIC_GRADE_CATEGORIES.MIDDLE_SCHOOL,
    orderIndex: 30,
    allowedTrackIds: ['track_genel'],
    requiresTrackSelection: false,
    defaultExamLevelIds: ['okul_yazilisi', 'lgs'],
    activeCurriculumVersion: 'mevcut_mufredat',
    isActive: true,
  },
  {
    id: 'grade_8',
    code: '8',
    label: '8. Sınıf',
    category: ACADEMIC_GRADE_CATEGORIES.MIDDLE_SCHOOL,
    orderIndex: 40,
    allowedTrackIds: ['track_genel'],
    requiresTrackSelection: false,
    defaultExamLevelIds: ['lgs', 'okul_yazilisi'],
    activeCurriculumVersion: 'mevcut_mufredat',
    isActive: true,
  },
  {
    id: 'grade_9',
    code: '9',
    label: '9. Sınıf',
    category: ACADEMIC_GRADE_CATEGORIES.HIGH_SCHOOL,
    orderIndex: 50,
    allowedTrackIds: ['track_genel'],
    requiresTrackSelection: false,
    defaultExamLevelIds: ['okul_yazilisi', 'tyt'],
    activeCurriculumVersion: '2024_maarif',
    isActive: true,
  },
  {
    id: 'grade_10',
    code: '10',
    label: '10. Sınıf',
    category: ACADEMIC_GRADE_CATEGORIES.HIGH_SCHOOL,
    orderIndex: 60,
    allowedTrackIds: ['track_genel'],
    requiresTrackSelection: false,
    defaultExamLevelIds: ['okul_yazilisi', 'tyt'],
    activeCurriculumVersion: '2024_maarif',
    isActive: true,
  },
  {
    id: 'grade_11',
    code: '11',
    label: '11. Sınıf',
    category: ACADEMIC_GRADE_CATEGORIES.HIGH_SCHOOL,
    orderIndex: 70,
    allowedTrackIds: ['track_say', 'track_ea', 'track_soz', 'track_dil'],
    requiresTrackSelection: true,
    defaultExamLevelIds: ['tyt', 'ayt'],
    activeCurriculumVersion: 'mevcut_mufredat',
    isActive: true,
  },
  {
    id: 'grade_12',
    code: '12',
    label: '12. Sınıf',
    category: ACADEMIC_GRADE_CATEGORIES.HIGH_SCHOOL,
    orderIndex: 80,
    allowedTrackIds: ['track_say', 'track_ea', 'track_soz', 'track_dil'],
    requiresTrackSelection: true,
    defaultExamLevelIds: ['tyt', 'ayt'],
    activeCurriculumVersion: 'mevcut_mufredat',
    isActive: true,
  },
  {
    id: 'grade_mezun',
    code: 'MEZUN',
    label: 'Mezun',
    category: ACADEMIC_GRADE_CATEGORIES.GRADUATE,
    orderIndex: 90,
    allowedTrackIds: ['track_say', 'track_ea', 'track_soz', 'track_dil'],
    requiresTrackSelection: true,
    defaultExamLevelIds: ['tyt', 'ayt'],
    activeCurriculumVersion: 'mevcut_mufredat',
    isActive: true,
  },
  {
    id: 'grade_kpss',
    code: 'KPSS',
    label: 'KPSS Adayı',
    category: ACADEMIC_GRADE_CATEGORIES.ADULT_EXAM,
    orderIndex: 100,
    allowedTrackIds: [
      'track_kpss_orta',
      'track_kpss_onlisans',
      'track_kpss_lisans',
      'track_kpss_oabt',
    ],
    requiresTrackSelection: true,
    defaultExamLevelIds: ['kpss_gygk'],
    activeCurriculumVersion: 'kpss_genel',
    isActive: true,
  },
  {
    id: 'grade_dgs_ales_yds',
    code: 'DGS_ALES_YDS',
    label: 'DGS / ALES / YDS Adayı',
    category: ACADEMIC_GRADE_CATEGORIES.ADULT_EXAM,
    orderIndex: 110,
    allowedTrackIds: ['track_genel', 'track_say', 'track_ea', 'track_soz', 'track_dil'],
    requiresTrackSelection: false,
    defaultExamLevelIds: ['kpss_gygk', 'ydt'],
    activeCurriculumVersion: 'kpss_genel',
    isActive: true,
  },
];

export const DEFAULT_TASK_TYPES: AcademicTaskType[] = [
  {
    id: 'tt_question',
    code: 'question',
    label: 'Soru Çözümü',
    unitLabel: 'soru',
    inputMode: 'numeric',
    supportsFocusTimer: true,
    minTarget: 5,
    maxTarget: 500,
    defaultTarget: 40,
    iconKey: 'CheckSquare',
    orderIndex: 10,
    isActive: true,
  },
  {
    id: 'tt_minute',
    code: 'minute',
    label: 'Konu Çalışma',
    unitLabel: 'dk',
    inputMode: 'numeric',
    supportsFocusTimer: true,
    minTarget: 10,
    maxTarget: 360,
    defaultTarget: 45,
    iconKey: 'Clock',
    orderIndex: 20,
    isActive: true,
  },
  {
    id: 'tt_page',
    code: 'page',
    label: 'Kitap / Okuma',
    unitLabel: 'sayfa',
    inputMode: 'numeric',
    supportsFocusTimer: true,
    minTarget: 1,
    maxTarget: 200,
    defaultTarget: 20,
    iconKey: 'BookOpen',
    orderIndex: 30,
    isActive: true,
  },
  {
    id: 'tt_video',
    code: 'video',
    label: 'Video Ders',
    unitLabel: 'video',
    inputMode: 'numeric',
    supportsFocusTimer: true,
    minTarget: 1,
    maxTarget: 20,
    defaultTarget: 2,
    iconKey: 'PlayCircle',
    orderIndex: 40,
    isActive: true,
  },
  {
    id: 'tt_exam',
    code: 'exam',
    label: 'Deneme Sınavı',
    unitLabel: 'deneme',
    inputMode: 'numeric',
    supportsFocusTimer: true,
    minTarget: 1,
    maxTarget: 5,
    defaultTarget: 1,
    iconKey: 'FileCheck2',
    orderIndex: 50,
    isActive: true,
  },
  {
    id: 'tt_routine',
    code: 'paragraph_problem_routine',
    label: 'Paragraf / Problem Rutini',
    unitLabel: 'soru',
    inputMode: 'numeric',
    supportsFocusTimer: true,
    minTarget: 5,
    maxTarget: 100,
    defaultTarget: 20,
    iconKey: 'Repeat',
    orderIndex: 60,
    isActive: true,
  },
  {
    id: 'tt_active_review',
    code: 'active_review_summary',
    label: 'Aktif Tekrar / Özet',
    unitLabel: 'onay',
    inputMode: 'boolean',
    supportsFocusTimer: false,
    minTarget: 1,
    maxTarget: 1,
    defaultTarget: 1,
    iconKey: 'Sparkles',
    orderIndex: 70,
    isActive: true,
  },
  {
    id: 'tt_vocab',
    code: 'vocabulary_practice',
    label: 'Kelime / Dil Pratiği',
    unitLabel: 'kelime',
    inputMode: 'numeric',
    supportsFocusTimer: true,
    minTarget: 5,
    maxTarget: 200,
    defaultTarget: 25,
    iconKey: 'Languages',
    orderIndex: 80,
    isActive: true,
  },
];

export const DEFAULT_ACADEMIC_TAXONOMY: AcademicTaxonomySettings = {
  schemaVersion: 1,
  curriculumVersions: DEFAULT_CURRICULUM_VERSIONS,
  gradeLevels: DEFAULT_GRADE_LEVELS,
  tracks: DEFAULT_TRACKS,
  taskTypes: DEFAULT_TASK_TYPES,
  updatedAt: null,
};

export interface StudentAcademicScopeSelection {
  gradeId?: string | null;
  trackId?: string | null;
  branchCode?: string | null;
  curriculumVersion?: string | null;
  targetExamLevelIds?: readonly string[] | null;
}

export interface ResolvedStudentAcademicScope {
  gradeLevel: AcademicGradeLevel | null;
  allowedTracks: AcademicTrack[];
  selectedTrack: AcademicTrack | null;
  curriculumVersion: string;
  defaultExamLevelIds: string[];
  examLevels: CurriculumLevelDoc[];
  subjects: CurriculumSubjectDoc[];
  topics: CurriculumTopicDoc[];
}

export interface ResolvedTaskTypeMeta {
  code: string;
  label: string;
  unitLabel: string;
  inputMode: AcademicTaskTypeInputMode;
  supportsFocusTimer: boolean;
  minTarget: number;
  maxTarget: number;
  defaultTarget: number;
  iconKey: string;
  isActive: boolean;
  isFallback: boolean;
}

export interface DynamicExamMetronomePreset {
  key: string;
  levelId: string;
  label: string;
  shortName: string;
  totalMinutes: number;
  paceSeconds: number;
  blockMinutes: number;
  totalQuestions: number;
  startTimeHint: string | null;
  wrongToCorrectDivisor: number;
}

function normalizeToken(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

function matchesTrackAlias(track: AcademicTrack, queryToken: string): boolean {
  const norm = normalizeToken(queryToken);
  if (!norm) return false;
  return (
    normalizeToken(track.id) === norm ||
    normalizeToken(track.code) === norm ||
    normalizeToken(track.shortLabel) === norm ||
    normalizeToken(track.code.replace(/_/g, '')) === norm.replace(/_/g, '')
  );
}

function matchesGradeAlias(
  grade: AcademicGradeLevel,
  queryToken: string
): boolean {
  const norm = normalizeToken(queryToken);
  if (!norm) return false;
  return (
    normalizeToken(grade.id) === norm ||
    normalizeToken(grade.code) === norm ||
    normalizeToken(`grade_${grade.code}`) === norm
  );
}

export function resolveExamRulesForLevel(
  levelDoc?: Pick<CurriculumLevelDoc, 'examRules'> | null
): CurriculumLevelExamRules {
  const rules = levelDoc?.examRules;
  if (!rules) {
    return { ...DEFAULT_EXAM_RULES };
  }

  const rawDivisor = Number(rules.wrongToCorrectDivisor);
  const wrongToCorrectDivisor =
    Number.isFinite(rawDivisor) && rawDivisor >= 0
      ? rawDivisor
      : DEFAULT_EXAM_RULES.wrongToCorrectDivisor;

  const rawDuration = Number(rules.defaultDurationMinutes);
  const defaultDurationMinutes =
    Number.isFinite(rawDuration) && rawDuration > 0
      ? Math.round(rawDuration)
      : DEFAULT_EXAM_RULES.defaultDurationMinutes;

  let blockAlertMinutes: number | number[] = DEFAULT_EXAM_RULES.blockAlertMinutes;
  if (Array.isArray(rules.blockAlertMinutes)) {
    const cleaned = rules.blockAlertMinutes
      .map((n) => Math.round(Number(n)))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (cleaned.length > 0) {
      blockAlertMinutes = cleaned;
    }
  } else {
    const rawBlock = Number(rules.blockAlertMinutes);
    if (Number.isFinite(rawBlock) && rawBlock > 0) {
      blockAlertMinutes = Math.round(rawBlock);
    }
  }

  const rawRhythm = Number(rules.rhythmTickSeconds);
  const rhythmTickSeconds =
    Number.isFinite(rawRhythm) && rawRhythm >= 10
      ? Math.round(rawRhythm)
      : DEFAULT_EXAM_RULES.rhythmTickSeconds;

  const subjectBlueprints = sanitizeSubjectBlueprints(rules.subjectBlueprints);
  const blueprintSummary = computeLevelQuestionSummary(subjectBlueprints);

  const subjectQuestionLimits: Record<string, number> =
    subjectBlueprints.length > 0
      ? buildSyncedSubjectQuestionLimits(subjectBlueprints)
      : {};
  if (
    subjectBlueprints.length === 0 &&
    rules.subjectQuestionLimits &&
    typeof rules.subjectQuestionLimits === 'object'
  ) {
    for (const [k, v] of Object.entries(rules.subjectQuestionLimits)) {
      const parsed = Number(v);
      if (k.trim() && Number.isFinite(parsed) && parsed > 0) {
        subjectQuestionLimits[k.trim()] = Math.round(parsed);
      }
    }
  }

  const rawBuffer = Number(rules.bufferMinutes ?? 0);
  const bufferMinutes =
    Number.isFinite(rawBuffer) && rawBuffer > 0
      ? Math.min(Math.round(rawBuffer), Math.max(0, defaultDurationMinutes - 1))
      : 0;
  const rhythmMode = rules.rhythmMode === 'manual' ? 'manual' : 'auto';

  const legacyLimitsSum = Object.values(subjectQuestionLimits).reduce(
    (acc, n) => acc + n,
    0
  );
  const totalQuestionCount =
    blueprintSummary.catalogTotalQuestions > 0
      ? blueprintSummary.catalogTotalQuestions
      : typeof rules.totalQuestionCount === 'number' &&
          Number.isFinite(rules.totalQuestionCount) &&
          rules.totalQuestionCount > 0
        ? Math.round(rules.totalQuestionCount)
        : legacyLimitsSum;

  const trackQuestionTotals: Record<string, number> =
    Object.keys(blueprintSummary.trackQuestionTotals).length > 0
      ? blueprintSummary.trackQuestionTotals
      : rules.trackQuestionTotals && typeof rules.trackQuestionTotals === 'object'
        ? Object.fromEntries(
            Object.entries(rules.trackQuestionTotals)
              .filter(
                ([k, v]) =>
                  k.trim().length > 0 && Number.isFinite(Number(v)) && Number(v) > 0
              )
              .map(([k, v]) => [k.trim(), Math.round(Number(v))])
          )
        : {};

  const effectiveQuestionsPerStudent =
    blueprintSummary.effectiveQuestionsPerStudent > 0
      ? blueprintSummary.effectiveQuestionsPerStudent
      : typeof rules.effectiveQuestionsPerStudent === 'number' &&
          Number.isFinite(rules.effectiveQuestionsPerStudent) &&
          rules.effectiveQuestionsPerStudent > 0
        ? Math.round(rules.effectiveQuestionsPerStudent)
        : totalQuestionCount;

  return {
    wrongToCorrectDivisor,
    defaultDurationMinutes,
    blockAlertMinutes,
    rhythmTickSeconds,
    startTimeHint:
      typeof rules.startTimeHint === 'string' && rules.startTimeHint.trim()
        ? rules.startTimeHint.trim()
        : null,
    subjectQuestionLimits,
    subjectBlueprints,
    totalQuestionCount,
    effectiveQuestionsPerStudent,
    trackQuestionTotals,
    bufferMinutes,
    rhythmMode,
  };
}

/**
 * Dinamik net hesaplama:
 * - wrongToCorrectDivisor <= 0 => cezasız sınav (ör. okul yazılısı / IB / klasik), net = correct
 * - wrongToCorrectDivisor > 0  => correct - wrong / wrongToCorrectDivisor (2 ondalık)
 */
export function calculateDynamicNetScore(
  correct: number,
  wrong: number,
  wrongToCorrectDivisor: number
): number {
  const safeCorrect = Number.isFinite(correct) ? Math.max(0, Math.round(correct)) : 0;
  const safeWrong = Number.isFinite(wrong) ? Math.max(0, Math.round(wrong)) : 0;
  const divisor = Number.isFinite(wrongToCorrectDivisor)
    ? wrongToCorrectDivisor
    : DEFAULT_EXAM_RULES.wrongToCorrectDivisor;

  if (divisor <= 0) {
    return Number(safeCorrect.toFixed(2));
  }
  return Number((safeCorrect - safeWrong / divisor).toFixed(2));
}

const LEGACY_TASK_CODE_ALIASES: Record<string, string> = {
  question_solve: 'question',
  topic_study: 'minute',
  reading: 'page',
  video_watch: 'video',
  mock_exam: 'exam',
  soru: 'question',
  dakika: 'minute',
  sayfa: 'page',
};

export function resolveTaskTypeMeta(
  taskTypes: readonly AcademicTaskType[],
  code?: string | null
): ResolvedTaskTypeMeta {
  const raw = (code ?? '').trim();
  const normalized = raw.toLowerCase();
  const mappedAlias = LEGACY_TASK_CODE_ALIASES[normalized] ?? normalized;

  const exact = taskTypes.find(
    (tt) =>
      normalizeToken(tt.code) === normalized ||
      normalizeToken(tt.id) === normalized ||
      normalizeToken(tt.label) === normalized
  );
  const aliased =
    exact ??
    taskTypes.find(
      (tt) =>
        normalizeToken(tt.code) === mappedAlias ||
        normalizeToken(tt.id) === mappedAlias
    );

  if (aliased) {
    return {
      code: aliased.code,
      label: aliased.label,
      unitLabel: aliased.unitLabel,
      inputMode: aliased.inputMode,
      supportsFocusTimer: aliased.supportsFocusTimer,
      minTarget: aliased.minTarget,
      maxTarget: aliased.maxTarget,
      defaultTarget: aliased.defaultTarget,
      iconKey: aliased.iconKey,
      isActive: aliased.isActive,
      isFallback: false,
    };
  }

  return {
    code: raw || 'custom_task',
    label: raw || 'Genel Görev',
    unitLabel: 'birim',
    inputMode: 'numeric',
    supportsFocusTimer: true,
    minTarget: 1,
    maxTarget: 500,
    defaultTarget: 1,
    iconKey: 'CheckSquare',
    isActive: false,
    isFallback: true,
  };
}

function getDefaultCurriculumVersionCode(
  taxonomy: AcademicTaxonomySettings
): string {
  const activeDefault = taxonomy.curriculumVersions.find(
    (v) => v.isActive && v.isDefault
  );
  if (activeDefault) return activeDefault.code;
  const anyActive = taxonomy.curriculumVersions.find((v) => v.isActive);
  return anyActive?.code ?? 'mevcut_mufredat';
}

function matchesOptionalList(
  applicableList: readonly string[] | undefined,
  candidates: readonly string[]
): boolean {
  if (!applicableList || applicableList.length === 0) {
    return true;
  }
  const normalizedList = applicableList.map(normalizeToken).filter(Boolean);
  if (normalizedList.length === 0) return true;
  if (normalizedList.includes('all') || normalizedList.includes('*')) {
    return true;
  }
  const normalizedCandidates = candidates.map(normalizeToken).filter(Boolean);
  if (normalizedCandidates.length === 0) {
    return true;
  }
  return normalizedCandidates.some((c) => normalizedList.includes(c));
}

export function resolveStudentAcademicScope(
  taxonomy: AcademicTaxonomySettings,
  levels: readonly CurriculumLevelDoc[],
  subjects: readonly CurriculumSubjectDoc[],
  topics: readonly CurriculumTopicDoc[],
  selection: StudentAcademicScopeSelection
): ResolvedStudentAcademicScope {
  const activeGrades = taxonomy.gradeLevels
    .filter((g) => g.isActive)
    .sort((a, b) => a.orderIndex - b.orderIndex);
  const activeTracks = taxonomy.tracks
    .filter((t) => t.isActive)
    .sort((a, b) => a.orderIndex - b.orderIndex);

  const matchedGrade = selection.gradeId
    ? activeGrades.find((g) => matchesGradeAlias(g, selection.gradeId ?? '')) ??
      taxonomy.gradeLevels.find((g) =>
        matchesGradeAlias(g, selection.gradeId ?? '')
      ) ??
      null
    : null;

  const allowedTracks = matchedGrade
    ? activeTracks.filter((tr) =>
        matchedGrade.allowedTrackIds.length === 0
          ? true
          : matchedGrade.allowedTrackIds.some(
              (allowedId) =>
                matchesTrackAlias(tr, allowedId) || tr.id === allowedId
            )
      )
    : activeTracks;

  const trackQuery = selection.trackId || selection.branchCode || null;
  let selectedTrack: AcademicTrack | null = null;
  if (trackQuery) {
    selectedTrack =
      allowedTracks.find((tr) => matchesTrackAlias(tr, trackQuery)) ??
      taxonomy.tracks.find((tr) => matchesTrackAlias(tr, trackQuery)) ??
      null;
  }
  if (!selectedTrack && matchedGrade && !matchedGrade.requiresTrackSelection) {
    selectedTrack =
      allowedTracks[0] ??
      activeTracks.find((tr) => tr.code === 'GENEL') ??
      null;
  }

  const curriculumVersion =
    (selection.curriculumVersion && selection.curriculumVersion.trim()) ||
    matchedGrade?.activeCurriculumVersion ||
    getDefaultCurriculumVersionCode(taxonomy);

  const defaultExamLevelIds = matchedGrade
    ? [...matchedGrade.defaultExamLevelIds]
    : [];

  const gradeCandidates = matchedGrade
    ? [matchedGrade.id, matchedGrade.code]
    : selection.gradeId
      ? [selection.gradeId]
      : [];

  const trackCandidates = selectedTrack
    ? [selectedTrack.id, selectedTrack.code, selectedTrack.shortLabel]
    : trackQuery
      ? [trackQuery]
      : [];

  const activeLevels = levels
    .filter((l) => l.isActive)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const explicitTargetIds = (selection.targetExamLevelIds ?? [])
    .map((id) => id.trim())
    .filter(Boolean);

  const filteredLevels = activeLevels.filter((lvl) => {
    if (explicitTargetIds.length > 0 && explicitTargetIds.includes(lvl.id)) {
      return true;
    }
    const gradeHasExplicitLevels = defaultExamLevelIds.length > 0;
    const hasLevelScope =
      (lvl.applicableGradeIds && lvl.applicableGradeIds.length > 0) ||
      (lvl.applicableTrackIds && lvl.applicableTrackIds.length > 0);

    if (hasLevelScope) {
      const gradeOk = matchesOptionalList(lvl.applicableGradeIds, gradeCandidates);
      const trackOk = matchesOptionalList(lvl.applicableTrackIds, trackCandidates);
      const versionOk =
        !lvl.curriculumVersion ||
        normalizeToken(lvl.curriculumVersion) === normalizeToken(curriculumVersion);
      return gradeOk && trackOk && versionOk;
    }

    if (gradeHasExplicitLevels) {
      return defaultExamLevelIds.some(
        (id) => normalizeToken(id) === normalizeToken(lvl.id)
      );
    }

    return true;
  });

  const resolvedExamLevels =
    filteredLevels.length > 0 ? filteredLevels : activeLevels;
  const resolvedLevelIds = new Set(
    resolvedExamLevels.map((l) => normalizeToken(l.id))
  );

  const filteredSubjects = subjects
    .filter((subj) => {
      if (!subj.isActive) return false;

      if (
        subj.curriculumVersion &&
        normalizeToken(subj.curriculumVersion) !== normalizeToken(curriculumVersion)
      ) {
        return false;
      }

      const gradeOk = matchesOptionalList(subj.applicableGradeIds, gradeCandidates);
      if (!gradeOk) return false;

      const trackOk = matchesOptionalList(subj.applicableTrackIds, trackCandidates);
      if (!trackOk) return false;

      const hasMatchingLevel =
        subj.levelIds.length === 0 ||
        subj.levelIds.some((lid) => resolvedLevelIds.has(normalizeToken(lid)));
      if (!hasMatchingLevel) return false;

      if (
        (!subj.applicableTrackIds || subj.applicableTrackIds.length === 0) &&
        trackCandidates.length > 0 &&
        subj.branchCodesByLevel &&
        Object.keys(subj.branchCodesByLevel).length > 0
      ) {
        const relevantBranchLists = Object.entries(subj.branchCodesByLevel)
          .filter(([lid]) => resolvedLevelIds.has(normalizeToken(lid)))
          .map(([, codes]) => codes)
          .filter((codes) => Array.isArray(codes) && codes.length > 0);

        if (relevantBranchLists.length > 0) {
          const allCodes = relevantBranchLists.flat();
          if (!matchesOptionalList(allCodes, trackCandidates)) {
            return false;
          }
        }
      }

      return true;
    })
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const resolvedSubjectIds = new Set(filteredSubjects.map((s) => s.id));

  const filteredTopics = topics
    .filter((topic) => {
      if (!topic.isActive) return false;
      if (
        resolvedSubjectIds.size > 0 &&
        !resolvedSubjectIds.has(topic.subjectId)
      ) {
        return false;
      }
      if (
        resolvedLevelIds.size > 0 &&
        topic.levelId &&
        !resolvedLevelIds.has(normalizeToken(topic.levelId))
      ) {
        return false;
      }
      if (
        topic.curriculumVersion &&
        normalizeToken(topic.curriculumVersion) !== normalizeToken(curriculumVersion)
      ) {
        return false;
      }
      if (!matchesOptionalList(topic.applicableGradeIds, gradeCandidates)) {
        return false;
      }
      if (!matchesOptionalList(topic.applicableTrackIds, trackCandidates)) {
        return false;
      }
      return true;
    })
    .sort((a, b) => a.sortOrder - b.sortOrder);

  return {
    gradeLevel: matchedGrade,
    allowedTracks,
    selectedTrack,
    curriculumVersion,
    defaultExamLevelIds,
    examLevels: resolvedExamLevels,
    subjects: filteredSubjects,
    topics: filteredTopics,
  };
}

export function buildMetronomePresetsFromLevels(
  levels: readonly CurriculumLevelDoc[],
  studentTrackId?: string | null,
  tracks?: readonly AcademicTrack[]
): DynamicExamMetronomePreset[] {
  return levels
    .filter((lvl) => lvl.isActive)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((lvl) => {
      const rules = resolveExamRulesForLevel(lvl);
      const metrics = resolveMetronomeMetricsForLevel(
        rules,
        studentTrackId,
        tracks
      );
      const hintSuffix = rules.startTimeHint ? ` • ${rules.startTimeHint}` : '';
      return {
        key: lvl.id,
        levelId: lvl.id,
        label: `${lvl.shortName || lvl.name} (${metrics.effectiveQuestionCount} soru • ${metrics.durationMinutes} dk • ${metrics.paceSeconds} sn/soru${hintSuffix})`,
        shortName: lvl.shortName || lvl.name,
        totalMinutes: metrics.durationMinutes,
        paceSeconds: metrics.paceSeconds,
        blockMinutes: metrics.blockMinutes,
        totalQuestions: metrics.effectiveQuestionCount,
        startTimeHint: rules.startTimeHint ?? null,
        wrongToCorrectDivisor: rules.wrongToCorrectDivisor,
      };
    });
}

export function normalizeAcademicTaxonomySettings(
  raw: unknown
): AcademicTaxonomySettings {
  if (!raw || typeof raw !== 'object') {
    return {
      schemaVersion: DEFAULT_ACADEMIC_TAXONOMY.schemaVersion,
      curriculumVersions: [...DEFAULT_CURRICULUM_VERSIONS],
      gradeLevels: [...DEFAULT_GRADE_LEVELS],
      tracks: [...DEFAULT_TRACKS],
      taskTypes: [...DEFAULT_TASK_TYPES],
      updatedAt: null,
    };
  }

  const record = raw as Record<string, unknown>;
  const curriculumVersions = Array.isArray(record.curriculumVersions)
    ? (record.curriculumVersions as AcademicCurriculumVersion[])
    : [...DEFAULT_CURRICULUM_VERSIONS];
  const gradeLevels = Array.isArray(record.gradeLevels)
    ? (record.gradeLevels as AcademicGradeLevel[])
    : [...DEFAULT_GRADE_LEVELS];
  const tracks = Array.isArray(record.tracks)
    ? (record.tracks as AcademicTrack[])
    : [...DEFAULT_TRACKS];
  const taskTypes = Array.isArray(record.taskTypes)
    ? (record.taskTypes as AcademicTaskType[])
    : [...DEFAULT_TASK_TYPES];

  return {
    schemaVersion:
      typeof record.schemaVersion === 'number' && record.schemaVersion > 0
        ? record.schemaVersion
        : 1,
    curriculumVersions:
      curriculumVersions.length > 0
        ? curriculumVersions
        : [...DEFAULT_CURRICULUM_VERSIONS],
    gradeLevels:
      gradeLevels.length > 0 ? gradeLevels : [...DEFAULT_GRADE_LEVELS],
    tracks: tracks.length > 0 ? tracks : [...DEFAULT_TRACKS],
    taskTypes: taskTypes.length > 0 ? taskTypes : [...DEFAULT_TASK_TYPES],
    updatedAt: (record.updatedAt as AcademicTaxonomySettings['updatedAt']) ?? null,
  };
}
