// FILE: src/lib/utils/exam-blueprint.ts
import type {
  AcademicTrack,
  CurriculumLevelDoc,
  CurriculumLevelExamRules,
  CurriculumSubjectDoc,
  ExamLevelSubjectBlueprint,
  ExamRhythmMode,
} from '@/lib/types/domains/academic';

export interface LevelQuestionSummary {
  catalogTotalQuestions: number;
  effectiveQuestionsPerStudent: number;
  trackQuestionTotals: Record<string, number>;
  activeSubjectCount: number;
}

export interface AutoRhythmParams {
  durationMinutes: number;
  effectiveQuestionCount: number;
  bufferMinutes?: number;
}

export interface AutoRhythmResult {
  exactPaceSeconds: number;
  effectivePaceSeconds: number;
  netExamMinutes: number;
}

export interface ResolvedLevelSubject {
  subjectId: string;
  subjectName: string;
  maxQuestions: number;
  orderIndex: number;
  applicableTrackIds: string[];
  isOptional: boolean;
}

export type SubjectRowValidationErrorCode =
  | 'NEGATIVE_VALUE'
  | 'EXCEEDS_MAX_QUESTIONS';

export interface ValidateSubjectRowInput {
  correct: number;
  wrong: number;
  maxQuestions: number;
}

export interface ValidatedSubjectRowResult {
  valid: boolean;
  correct: number;
  wrong: number;
  blank: number;
  errorCode?: SubjectRowValidationErrorCode;
}

export interface ResolvedMetronomeLevelMetrics {
  effectiveQuestionCount: number;
  catalogTotalQuestions: number;
  durationMinutes: number;
  bufferMinutes: number;
  rhythmMode: ExamRhythmMode;
  paceSeconds: number;
  exactPaceSeconds: number;
  blockMinutes: number;
}

const DEFAULT_FALLBACK_PACE_SECONDS = 60;
const MIN_PACE_SECONDS = 10;

const SUBJECT_FALLBACK_LABELS: Record<string, string> = {
  turkce: 'Türkçe',
  sosyal: 'Sosyal Bilimler',
  matematik: 'Matematik',
  fen: 'Fen Bilimleri',
  fizik: 'Fizik',
  kimya: 'Kimya',
  biyoloji: 'Biyoloji',
  edebiyat: 'Türk Dili ve Edebiyatı',
  edebiyat_sos1: 'Edebiyat - Sosyal 1',
  sosyal_2: 'Sosyal Bilimler 2',
  tarih: 'Tarih',
  tarih_1: 'Tarih-1',
  cografya: 'Coğrafya',
  cografya_1: 'Coğrafya-1',
  inkilap: 'T.C. İnkılap Tarihi',
  din: 'Din Kültürü',
  ingilizce: 'Yabancı Dil (İngilizce)',
  vatandaslik: 'Vatandaşlık',
};

function foldTurkishUpper(raw: string): string {
  return raw
    .trim()
    .replace(/ı/g, 'I')
    .replace(/İ/g, 'I')
    .replace(/ş/g, 'S')
    .replace(/Ş/g, 'S')
    .replace(/ğ/g, 'G')
    .replace(/Ğ/g, 'G')
    .replace(/ü/g, 'U')
    .replace(/Ü/g, 'U')
    .replace(/ö/g, 'O')
    .replace(/Ö/g, 'O')
    .replace(/ç/g, 'C')
    .replace(/Ç/g, 'C')
    .toUpperCase();
}

export function normalizeTrackToken(
  raw: string | null | undefined,
  tracks?: readonly AcademicTrack[]
): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const folded = foldTurkishUpper(trimmed);
  const stripped = folded.startsWith('TRACK_') ? folded.slice('TRACK_'.length) : folded;

  if (tracks && tracks.length > 0) {
    const matched = tracks.find((tr) => {
      const idFolded = foldTurkishUpper(tr.id);
      const idStripped = idFolded.startsWith('TRACK_')
        ? idFolded.slice('TRACK_'.length)
        : idFolded;
      const codeFolded = foldTurkishUpper(tr.code);
      const shortFolded = foldTurkishUpper(tr.shortLabel);
      return (
        idFolded === folded ||
        idStripped === stripped ||
        codeFolded === folded ||
        codeFolded === stripped ||
        shortFolded === folded ||
        shortFolded === stripped
      );
    });
    if (matched) {
      return foldTurkishUpper(matched.code);
    }
  }

  return stripped;
}

export function sanitizeSubjectBlueprints(
  rawBlueprints?: readonly ExamLevelSubjectBlueprint[] | null
): ExamLevelSubjectBlueprint[] {
  if (!rawBlueprints || !Array.isArray(rawBlueprints)) return [];
  const rows: readonly ExamLevelSubjectBlueprint[] = rawBlueprints;
  const seen = new Set<string>();
  const cleaned: ExamLevelSubjectBlueprint[] = [];

  for (let idx = 0; idx < rows.length; idx += 1) {
    const item = rows[idx];
    if (!item || typeof item !== 'object') continue;
    const subjectId: string =
      typeof item.subjectId === 'string' ? item.subjectId.trim() : '';
    const qCount = Math.round(Number(item.questionCount));
    if (!subjectId || !Number.isFinite(qCount) || qCount <= 0 || seen.has(subjectId)) {
      continue;
    }
    seen.add(subjectId);

    const orderIndex = Number.isFinite(Number(item.orderIndex))
      ? Math.max(0, Math.round(Number(item.orderIndex)))
      : (cleaned.length + 1) * 10;

    const cleanTracks: string[] = Array.isArray(item.applicableTrackIds)
      ? Array.from(
          new Set(
            item.applicableTrackIds
              .map((tr: string) => (typeof tr === 'string' ? tr.trim() : ''))
              .filter((tr: string): tr is string => tr.length > 0)
          )
        )
      : [];

    cleaned.push({
      subjectId,
      questionCount: Math.min(300, qCount),
      orderIndex,
      ...(cleanTracks.length > 0 ? { applicableTrackIds: cleanTracks } : {}),
      ...(item.isOptional ? { isOptional: true } : {}),
    });
  }

  return cleaned.sort((a, b) => a.orderIndex - b.orderIndex);
}

/**
 * Bir sınav kademesinin ders-soru matrisinden:
 * - Katalog toplam sorusunu (`catalogTotalQuestions`),
 * - Alan bazlı toplamları (`trackQuestionTotals`, ör. `{ SAY: 80, EA: 80, SOZ: 80 }`),
 * - Öğrenci başına etkin soru sayısını (`effectiveQuestionsPerStudent`)
 * saf olarak hesaplar.
 */
export function computeLevelQuestionSummary(
  subjectBlueprints: readonly ExamLevelSubjectBlueprint[] | null | undefined,
  tracks?: readonly AcademicTrack[]
): LevelQuestionSummary {
  const validRows = sanitizeSubjectBlueprints(subjectBlueprints);

  if (validRows.length === 0) {
    return {
      catalogTotalQuestions: 0,
      effectiveQuestionsPerStudent: 0,
      trackQuestionTotals: {},
      activeSubjectCount: 0,
    };
  }

  const catalogTotalQuestions = validRows.reduce(
    (acc, row) => acc + row.questionCount,
    0
  );

  // Alan kısıtı olan satırlardan tüm benzersiz alan anahtarlarını topla
  const orderedTrackKeys: string[] = [];
  const seenTrackKeys = new Set<string>();

  for (const row of validRows) {
    if (!row.applicableTrackIds || row.applicableTrackIds.length === 0) continue;
    for (const rawTrack of row.applicableTrackIds) {
      const canonical = normalizeTrackToken(rawTrack, tracks);
      if (canonical && !seenTrackKeys.has(canonical)) {
        seenTrackKeys.add(canonical);
        orderedTrackKeys.push(canonical);
      }
    }
  }

  if (orderedTrackKeys.length === 0) {
    return {
      catalogTotalQuestions,
      effectiveQuestionsPerStudent: catalogTotalQuestions,
      trackQuestionTotals: {},
      activeSubjectCount: validRows.length,
    };
  }

  const trackQuestionTotals: Record<string, number> = {};
  for (const trackKey of orderedTrackKeys) {
    let total = 0;
    for (const row of validRows) {
      const rowTracks = row.applicableTrackIds;
      if (!rowTracks || rowTracks.length === 0) {
        total += row.questionCount;
      } else {
        const matches = rowTracks.some(
          (rt) => normalizeTrackToken(rt, tracks) === trackKey
        );
        if (matches) {
          total += row.questionCount;
        }
      }
    }
    trackQuestionTotals[trackKey] = total;
  }

  const totalsList = Object.values(trackQuestionTotals)
    .filter((n) => n > 0)
    .sort((a, b) => a - b);

  const effectiveQuestionsPerStudent =
    totalsList.length > 0
      ? totalsList[Math.floor((totalsList.length - 1) / 2)] ?? catalogTotalQuestions
      : catalogTotalQuestions;

  return {
    catalogTotalQuestions,
    effectiveQuestionsPerStudent,
    trackQuestionTotals,
    activeSubjectCount: validRows.length,
  };
}

/**
 * Sınav süresi, etkin soru sayısı ve opsiyonel optik/kontrol payına göre
 * soru başı ritim saniyesini deterministik hesaplar.
 */
export function computeAutoRhythmSeconds(
  params: AutoRhythmParams
): AutoRhythmResult {
  const durationMinutes = Number(params.durationMinutes);
  const effectiveQuestionCount = Number(params.effectiveQuestionCount);
  const rawBuffer = Number(params.bufferMinutes ?? 0);

  if (
    !Number.isFinite(durationMinutes) ||
    durationMinutes <= 0 ||
    !Number.isFinite(effectiveQuestionCount) ||
    effectiveQuestionCount <= 0
  ) {
    const safeDur =
      Number.isFinite(durationMinutes) && durationMinutes > 0
        ? Math.round(durationMinutes)
        : 0;
    return {
      exactPaceSeconds: DEFAULT_FALLBACK_PACE_SECONDS,
      effectivePaceSeconds: DEFAULT_FALLBACK_PACE_SECONDS,
      netExamMinutes: safeDur,
    };
  }

  const clampedBuffer = Number.isFinite(rawBuffer)
    ? Math.max(0, Math.min(rawBuffer, Math.max(0, durationMinutes - 1)))
    : 0;
  const netExamMinutes = Math.max(1, durationMinutes - clampedBuffer);

  const exactPaceSeconds = Math.max(
    MIN_PACE_SECONDS,
    Math.round((durationMinutes * 60) / effectiveQuestionCount)
  );
  const effectivePaceSeconds = Math.max(
    MIN_PACE_SECONDS,
    Math.round((netExamMinutes * 60) / effectiveQuestionCount)
  );

  return {
    exactPaceSeconds,
    effectivePaceSeconds,
    netExamMinutes: Math.round(netExamMinutes),
  };
}

/**
 * Geriye dönük uyumluluk için `subjectQuestionLimits` sözlüğünü
 * `subjectBlueprints` dizisinden deterministik üretir.
 */
export function buildSyncedSubjectQuestionLimits(
  subjectBlueprints: readonly ExamLevelSubjectBlueprint[] | null | undefined
): Record<string, number> {
  const validRows = sanitizeSubjectBlueprints(subjectBlueprints);
  const limits: Record<string, number> = {};
  for (const row of validRows) {
    limits[row.subjectId] = row.questionCount;
  }
  return limits;
}

function formatFallbackSubjectLabel(subjectId: string): string {
  const lower = subjectId.trim().toLowerCase();
  if (SUBJECT_FALLBACK_LABELS[lower]) {
    return SUBJECT_FALLBACK_LABELS[lower];
  }
  return subjectId
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

/**
 * Seçilen sınav kademesi ve öğrencinin alanına (`trackId` / `branchCode`) göre
 * deneme girişinde ve CSV doğrulamada kullanılacak ders sırasını ve soru limitlerini çözer.
 */
export function resolveLevelSubjectsForStudent(
  levelDoc: Pick<CurriculumLevelDoc, 'id' | 'examRules'> | null | undefined,
  allSubjects: readonly CurriculumSubjectDoc[],
  studentTrackId?: string | null,
  tracks?: readonly AcademicTrack[]
): ResolvedLevelSubject[] {
  const subjectById = new Map<string, CurriculumSubjectDoc>();
  for (const sub of allSubjects) {
    subjectById.set(sub.id, sub);
  }

  const resolveName = (subjectId: string): string =>
    subjectById.get(subjectId)?.name ?? formatFallbackSubjectLabel(subjectId);

  const normalizedStudentTrack = normalizeTrackToken(studentTrackId, tracks);
  const blueprints = sanitizeSubjectBlueprints(
    levelDoc?.examRules?.subjectBlueprints
  );

  // Öncelik 1: subjectBlueprints (orderIndex sırası + alan eşleştirmesi)
  if (blueprints.length > 0) {
    const mapRow = (row: ExamLevelSubjectBlueprint): ResolvedLevelSubject => ({
      subjectId: row.subjectId,
      subjectName: resolveName(row.subjectId),
      maxQuestions: row.questionCount,
      orderIndex: row.orderIndex,
      applicableTrackIds: [...(row.applicableTrackIds ?? [])],
      isOptional: Boolean(row.isOptional),
    });

    if (normalizedStudentTrack) {
      const trackMatched = blueprints.filter((row) => {
        if (!row.applicableTrackIds || row.applicableTrackIds.length === 0) {
          return true;
        }
        return row.applicableTrackIds.some(
          (tr) => normalizeTrackToken(tr, tracks) === normalizedStudentTrack
        );
      });
      if (trackMatched.length > 0) {
        return trackMatched.map(mapRow);
      }
    }

    return blueprints.map(mapRow);
  }

  // Öncelik 2A: Eski kayıtlardaki `subjectQuestionLimits` haritası
  const legacyLimits = levelDoc?.examRules?.subjectQuestionLimits;
  if (legacyLimits && typeof legacyLimits === 'object') {
    const entries = Object.entries(legacyLimits)
      .map(([sid, rawMax]) => ({
        subjectId: sid.trim(),
        maxQuestions: Math.round(Number(rawMax)),
      }))
      .filter((item) => item.subjectId && Number.isFinite(item.maxQuestions) && item.maxQuestions > 0);

    if (entries.length > 0) {
      return entries
        .map((entry, idx) => {
          const matchedSub = subjectById.get(entry.subjectId);
          return {
            subjectId: entry.subjectId,
            subjectName: matchedSub?.name ?? formatFallbackSubjectLabel(entry.subjectId),
            maxQuestions: entry.maxQuestions,
            orderIndex: matchedSub ? matchedSub.sortOrder : (idx + 1) * 10,
            applicableTrackIds: [...(matchedSub?.applicableTrackIds ?? [])],
            isOptional: false,
          };
        })
        .sort((a, b) => a.orderIndex - b.orderIndex);
    }
  }

  // Öncelik 2B: `curriculum_subjects.levelIds` eşleşmesi (eski davranış)
  const levelId = levelDoc?.id?.trim();
  const levelMatches = levelId
    ? allSubjects
        .filter((s) => s.isActive && s.levelIds.includes(levelId))
        .sort((a, b) => a.sortOrder - b.sortOrder)
    : [];

  const fallbackSource =
    levelMatches.length > 0
      ? levelMatches
      : allSubjects
          .filter((s) => s.isActive)
          .sort((a, b) => a.sortOrder - b.sortOrder);

  return fallbackSource.map((sub, idx) => ({
    subjectId: sub.id,
    subjectName: sub.name,
    maxQuestions: 0,
    orderIndex: Number.isFinite(sub.sortOrder) ? sub.sortOrder : (idx + 1) * 10,
    applicableTrackIds: [...(sub.applicableTrackIds ?? [])],
    isOptional: false,
  }));
}

/**
 * Tek bir ders satırı için Doğru + Yanlış üst sınır kontrolünü yapar
 * ve geçerliyse `blank = maxQuestions - (correct + wrong)` değerini hesaplar.
 */
export function validateAndCompleteSubjectRow(
  input: ValidateSubjectRowInput
): ValidatedSubjectRowResult {
  const rawCorrect = Number(input.correct);
  const rawWrong = Number(input.wrong);
  const rawMax = Number(input.maxQuestions);

  if (
    !Number.isFinite(rawCorrect) ||
    !Number.isFinite(rawWrong) ||
    rawCorrect < 0 ||
    rawWrong < 0
  ) {
    return {
      valid: false,
      correct: Number.isFinite(rawCorrect) ? Math.max(0, Math.round(rawCorrect)) : 0,
      wrong: Number.isFinite(rawWrong) ? Math.max(0, Math.round(rawWrong)) : 0,
      blank: 0,
      errorCode: 'NEGATIVE_VALUE',
    };
  }

  const correct = Math.round(rawCorrect);
  const wrong = Math.round(rawWrong);
  const maxQuestions = Number.isFinite(rawMax) && rawMax > 0 ? Math.round(rawMax) : 0;

  if (maxQuestions > 0 && correct + wrong > maxQuestions) {
    return {
      valid: false,
      correct,
      wrong,
      blank: 0,
      errorCode: 'EXCEEDS_MAX_QUESTIONS',
    };
  }

  const blank = maxQuestions > 0 ? Math.max(0, maxQuestions - correct - wrong) : 0;

  return {
    valid: true,
    correct,
    wrong,
    blank,
  };
}

/**
 * Bir seviyenin `examRules` verisinden (ve varsa öğrencinin alanından)
 * Sınav Metronomu için etkin soru sayısı, süre, pay ve ritim saniyesini çözer.
 */
export function resolveMetronomeMetricsForLevel(
  rules: CurriculumLevelExamRules,
  studentTrackId?: string | null,
  tracks?: readonly AcademicTrack[]
): ResolvedMetronomeLevelMetrics {
  const durationMinutes =
    Number.isFinite(rules.defaultDurationMinutes) && rules.defaultDurationMinutes > 0
      ? Math.round(rules.defaultDurationMinutes)
      : 120;
  const bufferMinutes =
    typeof rules.bufferMinutes === 'number' &&
    Number.isFinite(rules.bufferMinutes) &&
    rules.bufferMinutes > 0
      ? Math.min(Math.round(rules.bufferMinutes), Math.max(0, durationMinutes - 1))
      : 0;
  const rhythmMode: ExamRhythmMode =
    rules.rhythmMode === 'manual' ? 'manual' : 'auto';

  const summary = computeLevelQuestionSummary(rules.subjectBlueprints, tracks);
  const trackTotals =
    Object.keys(summary.trackQuestionTotals).length > 0
      ? summary.trackQuestionTotals
      : (rules.trackQuestionTotals ?? {});

  const normalizedTrack = normalizeTrackToken(studentTrackId, tracks);
  let trackSpecificCount = 0;
  if (normalizedTrack) {
    for (const [key, val] of Object.entries(trackTotals)) {
      if (
        normalizeTrackToken(key, tracks) === normalizedTrack &&
        Number.isFinite(val) &&
        val > 0
      ) {
        trackSpecificCount = Math.round(val);
        break;
      }
    }
  }

  const limitsTotal = Object.values(rules.subjectQuestionLimits ?? {}).reduce(
    (acc, n) => acc + (Number.isFinite(n) && n > 0 ? Math.round(n) : 0),
    0
  );

  const catalogTotalQuestions =
    summary.catalogTotalQuestions > 0
      ? summary.catalogTotalQuestions
      : typeof rules.totalQuestionCount === 'number' && rules.totalQuestionCount > 0
        ? Math.round(rules.totalQuestionCount)
        : limitsTotal;

  const baseEffectiveQuestions =
    trackSpecificCount > 0
      ? trackSpecificCount
      : summary.effectiveQuestionsPerStudent > 0
        ? summary.effectiveQuestionsPerStudent
        : typeof rules.effectiveQuestionsPerStudent === 'number' &&
            rules.effectiveQuestionsPerStudent > 0
          ? Math.round(rules.effectiveQuestionsPerStudent)
          : catalogTotalQuestions;

  const fallbackQuestions = Math.max(
    1,
    Math.floor(
      (durationMinutes * 60) /
        Math.max(15, Number(rules.rhythmTickSeconds) || DEFAULT_FALLBACK_PACE_SECONDS)
    )
  );

  const effectiveQuestionCount =
    baseEffectiveQuestions > 0 ? baseEffectiveQuestions : fallbackQuestions;

  const autoRhythm = computeAutoRhythmSeconds({
    durationMinutes,
    effectiveQuestionCount,
    bufferMinutes,
  });

  const savedRhythm =
    Number.isFinite(rules.rhythmTickSeconds) && rules.rhythmTickSeconds >= MIN_PACE_SECONDS
      ? Math.round(rules.rhythmTickSeconds)
      : autoRhythm.effectivePaceSeconds;

  const paceSeconds =
    rhythmMode === 'manual'
      ? savedRhythm
      : baseEffectiveQuestions > 0
        ? autoRhythm.effectivePaceSeconds
        : savedRhythm;

  const blockMinutes = Array.isArray(rules.blockAlertMinutes)
    ? (rules.blockAlertMinutes[0] ?? 20)
    : Number.isFinite(rules.blockAlertMinutes) && rules.blockAlertMinutes > 0
      ? Math.round(rules.blockAlertMinutes)
      : 20;

  return {
    effectiveQuestionCount,
    catalogTotalQuestions,
    durationMinutes,
    bufferMinutes,
    rhythmMode,
    paceSeconds,
    exactPaceSeconds: autoRhythm.exactPaceSeconds,
    blockMinutes,
  };
}
