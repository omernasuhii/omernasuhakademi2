// FILE: functions/src/ai/taxonomy-context.helper.ts
import type { Firestore } from 'firebase-admin/firestore';

export interface ServerTaxonomyGrade {
  id: string;
  label: string;
  defaultCurriculumVersion?: string;
}

export interface ServerTaxonomyTrack {
  id: string;
  label: string;
  shortLabel?: string;
}

export interface ServerTaxonomyTaskType {
  code: string;
  label: string;
  unitLabel: string;
  inputMode: 'numeric' | 'boolean';
  isActive: boolean;
}

export interface ServerAcademicTaxonomy {
  gradeLevels: ServerTaxonomyGrade[];
  tracks: ServerTaxonomyTrack[];
  taskTypes: ServerTaxonomyTaskType[];
  defaultCurriculumVersion: string;
}

export interface ResolvedStudentTaxonomyContext {
  gradeId: string | null;
  gradeLabel: string;
  trackId: string | null;
  trackLabel: string;
  curriculumVersion: string;
  targetExamLevelIds: string[];
}

const DEFAULT_SERVER_TAXONOMY: ServerAcademicTaxonomy = {
  defaultCurriculumVersion: '2018_classic',
  gradeLevels: [
    { id: '5_sinif', label: '5. Sınıf', defaultCurriculumVersion: '2024_maarif' },
    { id: '6_sinif', label: '6. Sınıf', defaultCurriculumVersion: '2024_maarif' },
    { id: '7_sinif', label: '7. Sınıf', defaultCurriculumVersion: '2018_classic' },
    { id: '8_sinif', label: '8. Sınıf', defaultCurriculumVersion: '2018_classic' },
    { id: '9_sinif', label: '9. Sınıf', defaultCurriculumVersion: '2024_maarif' },
    { id: '10_sinif', label: '10. Sınıf', defaultCurriculumVersion: '2024_maarif' },
    { id: '11_sinif', label: '11. Sınıf', defaultCurriculumVersion: '2018_classic' },
    { id: '12_sinif', label: '12. Sınıf', defaultCurriculumVersion: '2018_classic' },
    { id: 'mezun', label: 'Mezun', defaultCurriculumVersion: '2018_classic' },
    { id: 'kpss_adayi', label: 'KPSS Adayı', defaultCurriculumVersion: 'custom_exam' },
    { id: 'dgs_ales_adayi', label: 'DGS / ALES / YDS Adayı', defaultCurriculumVersion: 'custom_exam' },
  ],
  tracks: [
    { id: 'genel', label: 'Genel / Ortak Program', shortLabel: 'GENEL' },
    { id: 'sayisal', label: 'Sayısal (MF)', shortLabel: 'SAY' },
    { id: 'esit_agirlik', label: 'Eşit Ağırlık (TM)', shortLabel: 'EA' },
    { id: 'sozel', label: 'Sözel (TS)', shortLabel: 'SÖZ' },
    { id: 'dil', label: 'Yabancı Dil (YDT)', shortLabel: 'DİL' },
    { id: 'kpss_ortaogretim', label: 'KPSS Ortaöğretim', shortLabel: 'KPSS-O' },
    { id: 'kpss_onlisans', label: 'KPSS Ön Lisans', shortLabel: 'KPSS-ÖL' },
    { id: 'kpss_lisans', label: 'KPSS Lisans', shortLabel: 'KPSS-L' },
    { id: 'meslek_teknik', label: 'Meslek / Proje', shortLabel: 'MESLEK' },
  ],
  taskTypes: [
    { code: 'soru_cozumu', label: 'Soru Çözümü', unitLabel: 'Soru', inputMode: 'numeric', isActive: true },
    { code: 'konu_tekrari', label: 'Konu Tekrarı', unitLabel: 'Dakika', inputMode: 'numeric', isActive: true },
    { code: 'video_izleme', label: 'Video Ders', unitLabel: 'Video', inputMode: 'numeric', isActive: true },
    { code: 'kitap_okuma', label: 'Kitap / Paragraf', unitLabel: 'Sayfa', inputMode: 'numeric', isActive: true },
    { code: 'deneme_sinavi', label: 'Deneme Sınavı', unitLabel: 'Deneme', inputMode: 'numeric', isActive: true },
    { code: 'yanlis_analizi', label: 'Yanlış / Soru Kasası Analizi', unitLabel: 'Soru', inputMode: 'numeric', isActive: true },
    { code: 'listening_pratik', label: 'Dil / Listening Pratiği', unitLabel: 'Dakika', inputMode: 'numeric', isActive: true },
    { code: 'rutin_onay', label: 'Günlük Rutin / Onay', unitLabel: 'Tamamlandı', inputMode: 'boolean', isActive: true },
  ],
};

const LEGACY_TRACK_ALIAS_MAP: Record<string, string> = {
  SAY: 'sayisal',
  EA: 'esit_agirlik',
  SOZ: 'sozel',
  DIL: 'dil',
  GENEL: 'genel',
};

const CACHE_TTL_MS = 5 * 60 * 1000;
let cachedTaxonomy: ServerAcademicTaxonomy | null = null;
let cacheExpiresAt = 0;

/**
 * Loads `system_settings/academic_taxonomy` with 5-minute in-memory TTL cache
 * and deterministic defaults so Cloud Functions never hardcode exam/grade/track/task dictionaries.
 */
export async function loadServerAcademicTaxonomy(
  firestore: Firestore
): Promise<ServerAcademicTaxonomy> {
  const now = Date.now();
  if (cachedTaxonomy && now < cacheExpiresAt) {
    return cachedTaxonomy;
  }

  try {
    const snap = await firestore
      .collection('system_settings')
      .doc('academic_taxonomy')
      .get();

    if (!snap.exists) {
      cachedTaxonomy = DEFAULT_SERVER_TAXONOMY;
      cacheExpiresAt = now + CACHE_TTL_MS;
      return cachedTaxonomy;
    }

    const rawDoc = snap.data() ?? {};
    const data =
      rawDoc.config && typeof rawDoc.config === 'object'
        ? (rawDoc.config as Record<string, unknown>)
        : (rawDoc as Record<string, unknown>);

    const rawGrades = Array.isArray(data.gradeLevels) ? data.gradeLevels : [];
    const gradeLevels: ServerTaxonomyGrade[] = rawGrades
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item) => ({
        id: typeof item.id === 'string' ? item.id.trim() : '',
        label: typeof item.label === 'string' ? item.label.trim() : '',
        defaultCurriculumVersion:
          typeof item.defaultCurriculumVersion === 'string'
            ? item.defaultCurriculumVersion.trim()
            : undefined,
      }))
      .filter((item) => item.id.length > 0 && item.label.length > 0);

    const rawTracks = Array.isArray(data.tracks) ? data.tracks : [];
    const tracks: ServerTaxonomyTrack[] = rawTracks
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item) => ({
        id: typeof item.id === 'string' ? item.id.trim() : '',
        label: typeof item.label === 'string' ? item.label.trim() : '',
        shortLabel:
          typeof item.shortLabel === 'string' ? item.shortLabel.trim() : undefined,
      }))
      .filter((item) => item.id.length > 0 && item.label.length > 0);

    const rawTaskTypes = Array.isArray(data.taskTypes) ? data.taskTypes : [];
    const taskTypes: ServerTaxonomyTaskType[] = rawTaskTypes
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item) => ({
        code: typeof item.code === 'string' ? item.code.trim() : '',
        label: typeof item.label === 'string' ? item.label.trim() : '',
        unitLabel:
          typeof item.unitLabel === 'string' && item.unitLabel.trim().length > 0
            ? item.unitLabel.trim()
            : 'Adet',
        inputMode: (item.inputMode === 'boolean' ? 'boolean' : 'numeric') as
          | 'numeric'
          | 'boolean',
        isActive: item.isActive !== false,
      }))
      .filter((item) => item.code.length > 0 && item.label.length > 0);

    cachedTaxonomy = {
      gradeLevels:
        gradeLevels.length > 0
          ? gradeLevels
          : DEFAULT_SERVER_TAXONOMY.gradeLevels,
      tracks: tracks.length > 0 ? tracks : DEFAULT_SERVER_TAXONOMY.tracks,
      taskTypes:
        taskTypes.length > 0 ? taskTypes : DEFAULT_SERVER_TAXONOMY.taskTypes,
      defaultCurriculumVersion:
        typeof data.defaultCurriculumVersion === 'string' &&
        data.defaultCurriculumVersion.trim().length > 0
          ? data.defaultCurriculumVersion.trim()
          : DEFAULT_SERVER_TAXONOMY.defaultCurriculumVersion,
    };
    cacheExpiresAt = now + CACHE_TTL_MS;
    return cachedTaxonomy;
  } catch {
    return cachedTaxonomy ?? DEFAULT_SERVER_TAXONOMY;
  }
}

/**
 * Resolves a student profile's gradeId, trackId/branchCode, curriculumVersion,
 * and targetExamLevelIds into clean, human-readable Turkish labels for AI prompts & RAG filtering.
 */
export function resolveStudentTaxonomyLabels(
  taxonomy: ServerAcademicTaxonomy,
  studentProfile: Record<string, unknown> | null | undefined
): ResolvedStudentTaxonomyContext {
  const profile = studentProfile ?? {};
  const rawGradeId =
    typeof profile.gradeId === 'string' && profile.gradeId.trim().length > 0
      ? profile.gradeId.trim()
      : null;

  const matchedGrade = rawGradeId
    ? taxonomy.gradeLevels.find(
        (g) => g.id === rawGradeId || g.id === `${rawGradeId}_sinif`
      )
    : undefined;

  const rawTrackId =
    typeof profile.trackId === 'string' && profile.trackId.trim().length > 0
      ? profile.trackId.trim()
      : typeof profile.branchCode === 'string' && profile.branchCode.trim().length > 0
        ? LEGACY_TRACK_ALIAS_MAP[profile.branchCode.trim().toUpperCase()] ??
          profile.branchCode.trim().toLowerCase()
        : null;

  const matchedTrack = rawTrackId
    ? taxonomy.tracks.find(
        (t) =>
          t.id === rawTrackId ||
          (t.shortLabel && t.shortLabel.toLowerCase() === rawTrackId.toLowerCase())
      )
    : undefined;

  const curriculumVersion =
    typeof profile.curriculumVersion === 'string' &&
    profile.curriculumVersion.trim().length > 0
      ? profile.curriculumVersion.trim()
      : matchedGrade?.defaultCurriculumVersion ?? taxonomy.defaultCurriculumVersion;

  const targetExamLevelIds = Array.isArray(profile.targetExamLevelIds)
    ? profile.targetExamLevelIds
        .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
        .map((v) => v.trim())
    : [];

  return {
    gradeId: matchedGrade?.id ?? rawGradeId,
    gradeLabel: matchedGrade?.label ?? rawGradeId ?? 'Belirtilmedi',
    trackId: matchedTrack?.id ?? rawTrackId,
    trackLabel: matchedTrack?.label ?? rawTrackId ?? 'Genel',
    curriculumVersion,
    targetExamLevelIds,
  };
}

/**
 * Returns active dynamic task types plus legacy metric aliases for Coach Copilot
 * prompt generation and safe output validation.
 */
export function getActiveCopilotTaskTypes(taxonomy: ServerAcademicTaxonomy): {
  activeTaskTypes: ServerTaxonomyTaskType[];
  allowedMetricCodes: ReadonlySet<string>;
  promptSpecLine: string;
} {
  const activeTaskTypes = taxonomy.taskTypes.filter((t) => t.isActive);
  const allowedMetricCodes = new Set<string>([
    'question',
    'minute',
    'page',
    'video',
    'exam',
    ...activeTaskTypes.map((t) => t.code),
  ]);

  const promptSpecLine = activeTaskTypes
    .map(
      (t) =>
        `"${t.code}" (${t.label}, birim: ${t.unitLabel}, mod: ${t.inputMode})`
    )
    .join(', ');

  return {
    activeTaskTypes,
    allowedMetricCodes,
    promptSpecLine,
  };
}
