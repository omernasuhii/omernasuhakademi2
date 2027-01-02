// FILE: src/lib/utils/program-routines.ts
import type { LiveWeeklyProgramBlock } from '@/lib/services/weekly-program.service';
import {
  DEFAULT_PROGRAM_TASK_TYPES,
  resolveBlockSubjectMultiplier,
  type DynamicProgramTaskTypeConfig,
  type TaskNumericUnit,
} from '@/lib/utils/program-calculations';
import { PROGRAM_DAYS_OF_WEEK, type ProgramDayOfWeek } from '@/lib/utils/weekly-program-calendar';
import type { ProgramBlockType } from '@/lib/utils/weekly-program-engine';

export interface DynamicDailyRoutineItem {
  id: string;
  title: string;
  taskTypeId: string;
  blockType: ProgramBlockType;
  subjectTitle: string | null;
  targetCount: number;
  plannedMinutes: number;
  unit: TaskNumericUnit;
  enabled: boolean;
}

export interface TaskTypeWorkloadCell {
  taskTypeId: string;
  label: string;
  blockCount: number;
  plannedMinutes: number;
  targetQuestions: number;
}

export interface DayTaskTypeWorkloadSummary {
  dayOfWeek: ProgramDayOfWeek;
  totalBlocks: number;
  totalMinutes: number;
  totalQuestions: number;
  byTaskType: TaskTypeWorkloadCell[];
}

export interface WeeklyTaskTypeWorkloadResult {
  taskTypesPresent: Array<{ taskTypeId: string; label: string; totalBlocks: number; totalMinutes: number; totalQuestions: number }>;
  byDay: Record<ProgramDayOfWeek, DayTaskTypeWorkloadSummary>;
}

export interface SubjectMatrixCellEntry {
  blockId: string;
  blockType: ProgramBlockType;
  title: string;
  topicTitle: string | null;
  bookTitle: string | null;
  plannedMinutes: number;
  targetQuestions: number;
}

export interface SubjectMatrixCell {
  blockCount: number;
  plannedMinutes: number;
  targetQuestions: number;
  entries: SubjectMatrixCellEntry[];
}

export type ExamMatrixTier = 'general' | 'area' | 'branch';

export interface SubjectMatrixRow {
  rowKey: string;
  label: string;
  subjectId: string | null;
  isExamRow: boolean;
  examTier: ExamMatrixTier | null;
  multiplier: number | null;
  byDay: Record<ProgramDayOfWeek, SubjectMatrixCell>;
  totalBlocks: number;
  totalMinutes: number;
  totalQuestions: number;
}

export interface WeeklySubjectMatrixResult {
  subjectRows: SubjectMatrixRow[];
  examRows: SubjectMatrixRow[];
  dayTotals: Record<ProgramDayOfWeek, SubjectMatrixCell>;
  grandTotal: SubjectMatrixCell;
}

const VALID_BLOCK_TYPES = new Set<string>([
  'study', 'question_practice', 'mock_exam', 'video_lesson', 'book_reading', 'revision', 'private_lesson', 'break',
]);

function normalizeGradeBucket(gradeId?: string | null, trackId?: string | null): 'middle' | 'lgs' | 'high_lower' | 'yks_dil' | 'yks' | 'kpss' {
  const g = (gradeId ?? '').trim().toLowerCase();
  const tr = (trackId ?? '').trim().toUpperCase();
  if (g.includes('kpss')) return 'kpss';
  if (g.includes('lgs') || g.includes('grade_8') || g === '8' || g.includes('8.')) return 'lgs';
  if (g.includes('grade_5') || g.includes('grade_6') || g.includes('grade_7') || /^[567]$/.test(g)) return 'middle';
  if (g.includes('grade_9') || g.includes('grade_10') || g === '9' || g === '10') return 'high_lower';
  if (tr === 'DIL' || tr === 'YDT' || g.includes('ydt')) return 'yks_dil';
  return 'yks';
}

function resolveTaskTypeMatch(
  availableTaskTypes: readonly DynamicProgramTaskTypeConfig[],
  preferredId: string,
  fallbackBlockType: ProgramBlockType
): { taskTypeId: string; blockType: ProgramBlockType } {
  const found = availableTaskTypes.find((c) => c.id === preferredId);
  if (found) {
    return {
      taskTypeId: found.id,
      blockType: VALID_BLOCK_TYPES.has(found.id) ? (found.id as ProgramBlockType) : fallbackBlockType,
    };
  }
  const fallback = DEFAULT_PROGRAM_TASK_TYPES[fallbackBlockType] ?? DEFAULT_PROGRAM_TASK_TYPES.question_practice;
  return { taskTypeId: fallback.id, blockType: fallbackBlockType };
}

/**
 * Öğrencinin sınıf seviyesi, alanı ve sistemdeki dinamik görev türlerine göre
 * başlangıç günlük rutin listesini dinamik üretir.
 */
export function buildDefaultDailyRoutinesForLevel(params: {
  gradeId?: string | null;
  trackId?: string | null;
  availableTaskTypes: readonly DynamicProgramTaskTypeConfig[];
  systemRoutineOverrides?: Readonly<Record<string, DynamicDailyRoutineItem[]>> | null;
}): DynamicDailyRoutineItem[] {
  const bucket = normalizeGradeBucket(params.gradeId, params.trackId);
  const overrideList =
    (params.gradeId && params.systemRoutineOverrides?.[params.gradeId]) ??
    params.systemRoutineOverrides?.[bucket];
  if (Array.isArray(overrideList) && overrideList.length > 0) {
    return overrideList.map((item) => ({ ...item }));
  }

  const qType = resolveTaskTypeMatch(params.availableTaskTypes, 'question_practice', 'question_practice');
  const readType = resolveTaskTypeMatch(params.availableTaskTypes, 'book_reading', 'book_reading');
  const revType = resolveTaskTypeMatch(params.availableTaskTypes, 'revision', 'revision');

  if (bucket === 'middle') {
    return [
      { id: 'rt_kitap_okuma', title: 'Kitap Okuma Rutini', ...readType, subjectTitle: 'Türkçe', targetCount: 25, plannedMinutes: 25, unit: 'pages', enabled: true },
      { id: 'rt_paragraf', title: 'Günlük Paragraf', ...qType, subjectTitle: 'Türkçe', targetCount: 15, plannedMinutes: 20, unit: 'questions', enabled: true },
      { id: 'rt_gunluk_tekrar', title: 'Günlük Ders Tekrarı', ...revType, subjectTitle: 'Genel', targetCount: 0, plannedMinutes: 30, unit: 'minutes', enabled: true },
    ];
  }
  if (bucket === 'lgs') {
    return [
      { id: 'rt_lgs_paragraf', title: 'LGS Paragraf Rutini', ...qType, subjectTitle: 'Türkçe', targetCount: 20, plannedMinutes: 25, unit: 'questions', enabled: true },
      { id: 'rt_lgs_mat', title: 'Yeni Nesil Matematik', ...qType, subjectTitle: 'Matematik', targetCount: 15, plannedMinutes: 35, unit: 'questions', enabled: true },
      { id: 'rt_lgs_okuma', title: 'Kitap Okuma', ...readType, subjectTitle: 'Türkçe', targetCount: 20, plannedMinutes: 20, unit: 'pages', enabled: true },
    ];
  }
  if (bucket === 'high_lower') {
    return [
      { id: 'rt_lise_tekrar', title: 'Günlük Konu Tekrarı', ...revType, subjectTitle: 'Genel', targetCount: 0, plannedMinutes: 35, unit: 'minutes', enabled: true },
      { id: 'rt_lise_paragraf', title: 'Paragraf Rutini', ...qType, subjectTitle: 'Türkçe', targetCount: 20, plannedMinutes: 25, unit: 'questions', enabled: true },
      { id: 'rt_lise_okuma', title: 'Kitap Okuma', ...readType, subjectTitle: 'Edebiyat', targetCount: 25, plannedMinutes: 25, unit: 'pages', enabled: false },
    ];
  }
  if (bucket === 'yks_dil') {
    return [
      { id: 'rt_ydt_reading', title: 'YDT Reading & Paragraf', ...qType, subjectTitle: 'İngilizce', targetCount: 20, plannedMinutes: 35, unit: 'questions', enabled: true },
      { id: 'rt_ydt_vocab', title: 'Kelime & Phrasal Verb Tekrarı', ...revType, subjectTitle: 'İngilizce', targetCount: 30, plannedMinutes: 25, unit: 'minutes', enabled: true },
      { id: 'rt_tyt_paragraf', title: 'TYT Paragraf Rutini', ...qType, subjectTitle: 'Türkçe', targetCount: 20, plannedMinutes: 25, unit: 'questions', enabled: true },
    ];
  }
  if (bucket === 'kpss') {
    return [
      { id: 'rt_kpss_paragraf', title: 'KPSS Paragraf', ...qType, subjectTitle: 'Türkçe', targetCount: 25, plannedMinutes: 30, unit: 'questions', enabled: true },
      { id: 'rt_kpss_problem', title: 'Genel Yetenek Problem', ...qType, subjectTitle: 'Matematik', targetCount: 20, plannedMinutes: 30, unit: 'questions', enabled: true },
      { id: 'rt_kpss_guncel', title: 'Güncel & Vatandaşlık Tekrarı', ...revType, subjectTitle: 'Genel Kültür', targetCount: 0, plannedMinutes: 20, unit: 'minutes', enabled: true },
    ];
  }
  return [
    { id: 'rt_yks_paragraf', title: 'TYT Paragraf Rutini', ...qType, subjectTitle: 'Türkçe', targetCount: 25, plannedMinutes: 30, unit: 'questions', enabled: true },
    { id: 'rt_yks_problem', title: 'TYT Problem Rutini', ...qType, subjectTitle: 'Matematik', targetCount: 20, plannedMinutes: 30, unit: 'questions', enabled: true },
    { id: 'rt_yks_geometri', title: 'Geometri Pratiği', ...qType, subjectTitle: 'Geometri', targetCount: 15, plannedMinutes: 25, unit: 'questions', enabled: false },
  ];
}

export function normalizeRoutineUnitLabel(unit: TaskNumericUnit): string {
  if (unit === 'questions') return 'soru';
  if (unit === 'pages') return 'sayfa';
  if (unit === 'videos') return 'video';
  return 'dk';
}

/**
 * 7 günlük program yükünü dinamik görev türlerine göre gün bazlı ve haftalık kırılımla hesaplar.
 */
export function computeDailyTaskTypeWorkload(
  blocks: readonly LiveWeeklyProgramBlock[],
  availableTaskTypes: readonly DynamicProgramTaskTypeConfig[]
): WeeklyTaskTypeWorkloadResult {
  const labelMap = new Map<string, string>();
  for (const cfg of availableTaskTypes) labelMap.set(cfg.id, cfg.labelTr);
  for (const cfg of Object.values(DEFAULT_PROGRAM_TASK_TYPES)) {
    if (!labelMap.has(cfg.id)) labelMap.set(cfg.id, cfg.labelTr);
  }

  const weeklyTotals = new Map<string, { taskTypeId: string; label: string; totalBlocks: number; totalMinutes: number; totalQuestions: number }>();
  const byDay = {} as Record<ProgramDayOfWeek, DayTaskTypeWorkloadSummary>;

  for (const dow of PROGRAM_DAYS_OF_WEEK) {
    const dayBlocks = blocks.filter(
      (b) => b.dayOfWeek === dow && b.blockType !== 'break' && b.status !== 'carried_over'
    );
    const dayTypeMap = new Map<string, TaskTypeWorkloadCell>();
    let totalMinutes = 0;
    let totalQuestions = 0;

    for (const blk of dayBlocks) {
      const typeId = blk.taskTypeId?.trim() || blk.blockType;
      const label = labelMap.get(typeId) ?? labelMap.get(blk.blockType) ?? typeId;
      const mins = Math.max(0, blk.plannedMinutes || 0);
      const qs = Math.max(0, blk.targetQuestions || 0);
      totalMinutes += mins;
      totalQuestions += qs;

      const cur = dayTypeMap.get(typeId) ?? {
        taskTypeId: typeId,
        label,
        blockCount: 0,
        plannedMinutes: 0,
        targetQuestions: 0,
      };
      cur.blockCount += 1;
      cur.plannedMinutes += mins;
      cur.targetQuestions += qs;
      dayTypeMap.set(typeId, cur);

      const wk = weeklyTotals.get(typeId) ?? {
        taskTypeId: typeId,
        label,
        totalBlocks: 0,
        totalMinutes: 0,
        totalQuestions: 0,
      };
      wk.totalBlocks += 1;
      wk.totalMinutes += mins;
      wk.totalQuestions += qs;
      weeklyTotals.set(typeId, wk);
    }

    byDay[dow] = {
      dayOfWeek: dow,
      totalBlocks: dayBlocks.length,
      totalMinutes,
      totalQuestions,
      byTaskType: Array.from(dayTypeMap.values()).sort((a, b) => b.blockCount - a.blockCount || b.plannedMinutes - a.plannedMinutes),
    };
  }

  return {
    taskTypesPresent: Array.from(weeklyTotals.values()).sort((a, b) => b.totalBlocks - a.totalBlocks || b.totalMinutes - a.totalMinutes),
    byDay,
  };
}

function emptyCell(): SubjectMatrixCell {
  return { blockCount: 0, plannedMinutes: 0, targetQuestions: 0, entries: [] };
}

function emptyDayRecord(): Record<ProgramDayOfWeek, SubjectMatrixCell> {
  return {
    1: emptyCell(),
    2: emptyCell(),
    3: emptyCell(),
    4: emptyCell(),
    5: emptyCell(),
    6: emptyCell(),
    7: emptyCell(),
  };
}

export function classifyExamMatrixTier(
  block: Pick<LiveWeeklyProgramBlock, 'title' | 'subjectTitle' | 'topicTitle'>
): ExamMatrixTier {
  const combined = `${block.subjectTitle ?? ''} ${block.title ?? ''} ${block.topicTitle ?? ''}`.toLocaleLowerCase('tr-TR');
  if (
    combined.includes('fen bilimleri') ||
    combined.includes('sosyal bilimler') ||
    combined.includes('sosyal-1') ||
    combined.includes('sosyal-2') ||
    combined.includes('alan deneme') ||
    combined.includes('sayısal bölüm') ||
    combined.includes('sözel bölüm')
  ) {
    return 'area';
  }
  if (
    !block.subjectTitle?.trim() ||
    combined.includes('genel deneme') ||
    combined.includes('tüm dersler') ||
    combined.includes('kurumsal deneme')
  ) {
    return 'general';
  }
  return 'branch';
}

const EXAM_TIER_SORT_ORDER: Readonly<Record<ExamMatrixTier, number>> = {
  general: 0,
  area: 1,
  branch: 2,
};

export interface ComputeSubjectDayMatrixOptions {
  /** Öğrencinin sınıf/alanına ait dinamik müfredat dersleri; 0 görevli satırların isteğe bağlı gösterimi için. */
  expectedSubjects?: readonly { id: string; title: string }[];
  /** Deneme netlerinden hesaplanan dinamik ders çarpanları. */
  subjectMultipliers?: Readonly<Record<string, number>> | null;
}

/**
 * Haftalık Ders × 7 Gün Dağılım Matrisini hesaplar; Deneme Sınavlarını Genel/Alan/Branş
 * kademeleriyle ayrı grupta ayırır ve hücre içi blok detaylarını üretir.
 */
export function computeSubjectDayMatrix(
  blocks: readonly LiveWeeklyProgramBlock[],
  taskTypeFilterId?: string | null,
  options?: ComputeSubjectDayMatrixOptions
): WeeklySubjectMatrixResult {
  const rowsMap = new Map<string, SubjectMatrixRow>();
  const dayTotals = emptyDayRecord();
  const grandTotal = emptyCell();

  const resolveMult = (subjectId: string | null, subjectTitle: string): number | null => {
    if (!options?.subjectMultipliers || Object.keys(options.subjectMultipliers).length === 0) return null;
    const mult = resolveBlockSubjectMultiplier({ subjectId, subjectTitle }, options.subjectMultipliers);
    return Number.isFinite(mult) ? mult : null;
  };

  if (options?.expectedSubjects && !taskTypeFilterId) {
    for (const exp of options.expectedSubjects) {
      const label = exp.title.trim();
      if (!label) continue;
      const rowKey = `subj:${label.toLocaleLowerCase('tr-TR')}`;
      if (!rowsMap.has(rowKey)) {
        rowsMap.set(rowKey, {
          rowKey,
          label,
          subjectId: exp.id || null,
          isExamRow: false,
          examTier: null,
          multiplier: resolveMult(exp.id || null, label),
          byDay: emptyDayRecord(),
          totalBlocks: 0,
          totalMinutes: 0,
          totalQuestions: 0,
        });
      }
    }
  }

  for (const blk of blocks) {
    if (blk.blockType === 'break' || blk.status === 'carried_over') continue;
    const effectiveTypeId = blk.taskTypeId?.trim() || blk.blockType;
    if (taskTypeFilterId && effectiveTypeId !== taskTypeFilterId && blk.blockType !== taskTypeFilterId) {
      continue;
    }

    const isExamRow = blk.blockType === 'mock_exam' || effectiveTypeId === 'mock_exam' || blk.requiresExamResultOnComplete === true;
    const examTier: ExamMatrixTier | null = isExamRow ? classifyExamMatrixTier(blk) : null;
    const label = isExamRow
      ? (blk.subjectTitle?.trim() ? `${blk.subjectTitle.trim()} Deneme` : blk.title.trim())
      : (blk.subjectTitle?.trim() || 'Genel Çalışma');
    const rowKey = `${isExamRow ? 'exam' : 'subj'}:${label.toLocaleLowerCase('tr-TR')}`;

    let row = rowsMap.get(rowKey);
    if (!row) {
      row = {
        rowKey,
        label,
        subjectId: blk.subjectId ?? null,
        isExamRow,
        examTier,
        multiplier: isExamRow ? null : resolveMult(blk.subjectId ?? null, label),
        byDay: emptyDayRecord(),
        totalBlocks: 0,
        totalMinutes: 0,
        totalQuestions: 0,
      };
      rowsMap.set(rowKey, row);
    }

    const mins = Math.max(0, blk.plannedMinutes || 0);
    const qs = Math.max(0, blk.targetQuestions || 0);
    const entry: SubjectMatrixCellEntry = {
      blockId: blk.id,
      blockType: blk.blockType,
      title: blk.title,
      topicTitle: blk.topicTitle ?? null,
      bookTitle: blk.bookTitle ?? null,
      plannedMinutes: mins,
      targetQuestions: qs,
    };

    const cell = row.byDay[blk.dayOfWeek];
    cell.blockCount += 1;
    cell.plannedMinutes += mins;
    cell.targetQuestions += qs;
    cell.entries.push(entry);

    row.totalBlocks += 1;
    row.totalMinutes += mins;
    row.totalQuestions += qs;

    const dt = dayTotals[blk.dayOfWeek];
    dt.blockCount += 1;
    dt.plannedMinutes += mins;
    dt.targetQuestions += qs;

    grandTotal.blockCount += 1;
    grandTotal.plannedMinutes += mins;
    grandTotal.targetQuestions += qs;
  }

  const allRows = Array.from(rowsMap.values());
  const sortSubjectRows = (a: SubjectMatrixRow, b: SubjectMatrixRow) =>
    b.totalBlocks - a.totalBlocks ||
    b.totalQuestions - a.totalQuestions ||
    b.totalMinutes - a.totalMinutes ||
    (b.multiplier ?? 1) - (a.multiplier ?? 1) ||
    a.label.localeCompare(b.label, 'tr');

  const sortExamRows = (a: SubjectMatrixRow, b: SubjectMatrixRow) =>
    (EXAM_TIER_SORT_ORDER[a.examTier ?? 'branch'] - EXAM_TIER_SORT_ORDER[b.examTier ?? 'branch']) ||
    b.totalQuestions - a.totalQuestions ||
    b.totalMinutes - a.totalMinutes ||
    a.label.localeCompare(b.label, 'tr');

  return {
    subjectRows: allRows.filter((r) => !r.isExamRow).sort(sortSubjectRows),
    examRows: allRows.filter((r) => r.isExamRow).sort(sortExamRows),
    dayTotals,
    grandTotal,
  };
}

/**
 * Bir çalışma bloğunu seçilen günlere eşit parçalara böler (kalan soru/dakikayı ilk günlere dağıtır).
 */
export function computeSplitBlockParts(params: {
  sourceBlock: LiveWeeklyProgramBlock;
  targetDays: readonly ProgramDayOfWeek[];
}): Array<{
  dayOfWeek: ProgramDayOfWeek;
  title: string;
  plannedMinutes: number;
  targetQuestions: number;
  partIndex: number;
  totalParts: number;
}> {
  const uniqueDays = Array.from(new Set(params.targetDays)).sort((a, b) => a - b);
  if (uniqueDays.length <= 1) return [];

  const count = uniqueDays.length;
  const totalQ = Math.max(0, Math.trunc(params.sourceBlock.targetQuestions || 0));
  const totalM = Math.max(count * 10, Math.trunc(params.sourceBlock.plannedMinutes || count * 20));
  const baseQ = Math.floor(totalQ / count);
  const remQ = totalQ % count;
  const baseM = Math.max(10, Math.floor(totalM / count));
  const remM = totalM - baseM * count;

  const cleanTitle = params.sourceBlock.title.replace(/\s*\(\d+\/\d+\)\s*$/, '').trim();

  return uniqueDays.map((dayOfWeek, idx) => ({
    dayOfWeek,
    title: `${cleanTitle} (${idx + 1}/${count})`,
    plannedMinutes: baseM + (idx < remM ? 1 : 0),
    targetQuestions: totalQ > 0 ? baseQ + (idx < remQ ? 1 : 0) : 0,
    partIndex: idx + 1,
    totalParts: count,
  }));
}
