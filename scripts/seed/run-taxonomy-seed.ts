// FILE: scripts/seed/run-taxonomy-seed.ts
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { ACADEMIC_TAXONOMY_SETTING_ID } from '../../src/lib/types/constants';
import type {
  AcademicTaxonomySettings,
  CurriculumLevelExamRules,
  ExamLevelSubjectBlueprint,
  ExamRhythmMode,
} from '../../src/lib/types/domains/academic';
import {
  buildSyncedSubjectQuestionLimits,
  computeAutoRhythmSeconds,
  computeLevelQuestionSummary,
} from '../../src/lib/utils/exam-blueprint';
import { DEFAULT_ACADEMIC_TAXONOMY } from '../../src/lib/utils/taxonomy-resolver';

const LIVE_PRODUCTION_PROJECT_IDS = new Set<string>([
  'gen-lang-client-0140076974',
  'omernasuhakademi-prod',
  'focuson-akademi-prod',
  'omernasuhakademi',
]);

export interface TaxonomySeedCliOptions {
  target: 'emulator' | 'staging' | 'production' | null;
  dryRun: boolean;
  allowMasterProd: boolean;
  projectId: string;
  databaseId: string;
}

export interface TaxonomyCurriculumLevelSeed {
  id: string;
  name: string;
  shortName: string;
  description: string | null;
  color: string | null;
  sortOrder: number;
  isActive: boolean;
  curriculumVersion: string;
  applicableGradeIds: string[];
  applicableTrackIds: string[];
  examRules: CurriculumLevelExamRules;
}

export interface TaxonomySeedBundle {
  taxonomyDocId: string;
  taxonomyPayload: AcademicTaxonomySettings;
  curriculumLevels: TaxonomyCurriculumLevelSeed[];
}

export function parseTaxonomyCliArgs(argv: string[]): TaxonomySeedCliOptions {
  let target: 'emulator' | 'staging' | 'production' | null = null;
  let dryRun = false;
  let allowMasterProd = false;
  let projectId = process.env.FIREBASE_PROJECT_ID ?? 'demo-egitim-staging';
  let databaseId = process.env.FIRESTORE_DATABASE_ID ?? 'omernasuhakademi2';

  for (const arg of argv) {
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--allow-master-prod') {
      allowMasterProd = true;
    } else if (arg.startsWith('--target=')) {
      const val = arg.split('=')[1]?.trim();
      if (val === 'emulator' || val === 'staging' || val === 'production') {
        target = val;
      }
    } else if (arg.startsWith('--project=')) {
      projectId = arg.split('=')[1]?.trim() || projectId;
    } else if (arg.startsWith('--database=')) {
      databaseId = arg.split('=')[1]?.trim() || databaseId;
    }
  }

  return { target, dryRun, allowMasterProd, projectId, databaseId };
}

export function isLiveProdProject(projectId: string): boolean {
  const normalized = projectId.trim().toLowerCase();
  if (!normalized) return true;
  if (LIVE_PRODUCTION_PROJECT_IDS.has(normalized)) return true;
  return normalized.endsWith('-prod') || normalized === 'production';
}

export function enforceTaxonomySeedGuard(
  options: TaxonomySeedCliOptions
): void {
  if (!options.target) {
    console.error(
      '[TAKSONOMİ SEED KORUMASI] "--target=emulator", "--target=staging" veya "--target=production --allow-master-prod" parametresi zorunludur.'
    );
    process.exit(1);
  }

  const isProdTarget =
    options.target === 'production' || isLiveProdProject(options.projectId);

  if (isProdTarget && !options.allowMasterProd && !options.dryRun) {
    console.error(
      `[TAKSONOMİ SEED KORUMASI] Hedef proje ("${options.projectId}") canlı üretim ortamıdır! Master sözlük yazımı için "--allow-master-prod" bayrağı açıkça verilmelidir.`
    );
    process.exit(1);
  }

  if (options.target === 'emulator' && !options.dryRun) {
    if (!process.env.FIRESTORE_EMULATOR_HOST) {
      process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
    }
  }
}

function buildSeedExamRules(params: {
  wrongToCorrectDivisor: number;
  defaultDurationMinutes: number;
  bufferMinutes?: number;
  rhythmMode?: ExamRhythmMode;
  fallbackRhythmTickSeconds?: number;
  blockAlertMinutes: number[];
  startTimeHint: string;
  subjectBlueprints: ExamLevelSubjectBlueprint[];
}): CurriculumLevelExamRules {
  const summary = computeLevelQuestionSummary(
    params.subjectBlueprints,
    DEFAULT_ACADEMIC_TAXONOMY.tracks
  );
  const bufferMinutes = params.bufferMinutes ?? 0;
  const rhythmMode: ExamRhythmMode = params.rhythmMode ?? 'auto';
  const autoRhythm = computeAutoRhythmSeconds({
    durationMinutes: params.defaultDurationMinutes,
    effectiveQuestionCount: summary.effectiveQuestionsPerStudent,
    bufferMinutes,
  });
  const rhythmTickSeconds =
    rhythmMode === 'manual' || summary.effectiveQuestionsPerStudent <= 0
      ? (params.fallbackRhythmTickSeconds ?? autoRhythm.effectivePaceSeconds)
      : autoRhythm.effectivePaceSeconds;

  return {
    wrongToCorrectDivisor: params.wrongToCorrectDivisor,
    defaultDurationMinutes: params.defaultDurationMinutes,
    bufferMinutes,
    rhythmMode,
    blockAlertMinutes: params.blockAlertMinutes,
    rhythmTickSeconds,
    startTimeHint: params.startTimeHint,
    subjectBlueprints: params.subjectBlueprints,
    subjectQuestionLimits: buildSyncedSubjectQuestionLimits(
      params.subjectBlueprints
    ),
    totalQuestionCount: summary.catalogTotalQuestions,
    effectiveQuestionsPerStudent: summary.effectiveQuestionsPerStudent,
    trackQuestionTotals: summary.trackQuestionTotals,
  };
}

export function buildTaxonomySeedBundle(): TaxonomySeedBundle {
  const curriculumLevels: TaxonomyCurriculumLevelSeed[] = [
    {
      id: 'lgs',
      name: 'Liselere Geçiş Sistemi (LGS)',
      shortName: 'LGS',
      description: '8. sınıf ortaokul merkezi sınavı (3 yanlış 1 doğruyu götürür).',
      color: 'accent-primary',
      sortOrder: 10,
      isActive: true,
      curriculumVersion: 'mevcut_mufredat',
      applicableGradeIds: ['grade_7', 'grade_8'],
      applicableTrackIds: ['track_genel'],
      examRules: buildSeedExamRules({
        wrongToCorrectDivisor: 3,
        defaultDurationMinutes: 155,
        bufferMinutes: 0,
        rhythmMode: 'auto',
        blockAlertMinutes: [75, 135],
        startTimeHint: '09:30',
        subjectBlueprints: [
          { subjectId: 'turkce', questionCount: 20, orderIndex: 10 },
          { subjectId: 'inkilap', questionCount: 10, orderIndex: 20 },
          { subjectId: 'din', questionCount: 10, orderIndex: 30 },
          { subjectId: 'ingilizce', questionCount: 10, orderIndex: 40 },
          { subjectId: 'matematik', questionCount: 20, orderIndex: 50 },
          { subjectId: 'fen', questionCount: 20, orderIndex: 60 },
        ],
      }),
    },
    {
      id: 'tyt',
      name: 'Temel Yeterlilik Testi (TYT)',
      shortName: 'TYT',
      description: 'YKS 1. oturum ortak temel yeterlilik testi (4 yanlış 1 doğruyu götürür).',
      color: 'accent-primary',
      sortOrder: 20,
      isActive: true,
      curriculumVersion: 'mevcut_mufredat',
      applicableGradeIds: ['grade_9', 'grade_10', 'grade_11', 'grade_12', 'grade_mezun'],
      applicableTrackIds: ['track_genel', 'track_say', 'track_ea', 'track_soz', 'track_dil'],
      examRules: buildSeedExamRules({
        wrongToCorrectDivisor: 4,
        defaultDurationMinutes: 165,
        bufferMinutes: 15,
        rhythmMode: 'auto',
        blockAlertMinutes: [60, 120, 150],
        startTimeHint: '10:15',
        subjectBlueprints: [
          { subjectId: 'turkce', questionCount: 40, orderIndex: 10 },
          { subjectId: 'sosyal', questionCount: 20, orderIndex: 20 },
          { subjectId: 'matematik', questionCount: 40, orderIndex: 30 },
          { subjectId: 'fen', questionCount: 20, orderIndex: 40 },
        ],
      }),
    },
    {
      id: 'ayt',
      name: 'Alan Yeterlilik Testleri (AYT)',
      shortName: 'AYT',
      description: 'YKS 2. oturum alan yeterlilik testleri (4 yanlış 1 doğruyu götürür).',
      color: 'accent-secondary',
      sortOrder: 30,
      isActive: true,
      curriculumVersion: 'mevcut_mufredat',
      applicableGradeIds: ['grade_11', 'grade_12', 'grade_mezun'],
      applicableTrackIds: ['track_say', 'track_ea', 'track_soz'],
      examRules: buildSeedExamRules({
        wrongToCorrectDivisor: 4,
        defaultDurationMinutes: 180,
        bufferMinutes: 0,
        rhythmMode: 'auto',
        blockAlertMinutes: [60, 120, 165],
        startTimeHint: '10:15',
        subjectBlueprints: [
          {
            subjectId: 'matematik',
            questionCount: 40,
            orderIndex: 10,
            applicableTrackIds: ['SAY', 'EA'],
          },
          {
            subjectId: 'fen',
            questionCount: 40,
            orderIndex: 20,
            applicableTrackIds: ['SAY'],
          },
          {
            subjectId: 'edebiyat_sos1',
            questionCount: 40,
            orderIndex: 30,
            applicableTrackIds: ['EA', 'SOZ'],
          },
          {
            subjectId: 'sosyal_2',
            questionCount: 40,
            orderIndex: 40,
            applicableTrackIds: ['SOZ'],
          },
        ],
      }),
    },
    {
      id: 'ydt',
      name: 'Yabancı Dil Testi (YDT)',
      shortName: 'YDT',
      description: 'YKS 3. oturum yabancı dil testi (4 yanlış 1 doğruyu götürür).',
      color: 'status-info',
      sortOrder: 40,
      isActive: true,
      curriculumVersion: 'mevcut_mufredat',
      applicableGradeIds: ['grade_11', 'grade_12', 'grade_mezun'],
      applicableTrackIds: ['track_dil'],
      examRules: buildSeedExamRules({
        wrongToCorrectDivisor: 4,
        defaultDurationMinutes: 120,
        bufferMinutes: 0,
        rhythmMode: 'auto',
        blockAlertMinutes: [60, 105],
        startTimeHint: '15:45',
        subjectBlueprints: [
          {
            subjectId: 'ingilizce',
            questionCount: 80,
            orderIndex: 10,
            applicableTrackIds: ['DIL'],
          },
        ],
      }),
    },
    {
      id: 'kpss_gygk',
      name: 'KPSS (Genel Yetenek - Genel Kültür)',
      shortName: 'KPSS',
      description: 'Ortaöğretim, Ön Lisans ve Lisans KPSS GY-GK oturumu.',
      color: 'status-warning',
      sortOrder: 50,
      isActive: true,
      curriculumVersion: 'kpss_genel',
      applicableGradeIds: ['grade_kpss'],
      applicableTrackIds: [
        'track_kpss_orta',
        'track_kpss_onlisans',
        'track_kpss_lisans',
        'track_kpss_oabt',
      ],
      examRules: buildSeedExamRules({
        wrongToCorrectDivisor: 4,
        defaultDurationMinutes: 130,
        bufferMinutes: 0,
        rhythmMode: 'auto',
        blockAlertMinutes: [60, 115],
        startTimeHint: '10:15',
        subjectBlueprints: [
          { subjectId: 'turkce', questionCount: 30, orderIndex: 10 },
          { subjectId: 'matematik', questionCount: 30, orderIndex: 20 },
          { subjectId: 'tarih', questionCount: 27, orderIndex: 30 },
          { subjectId: 'cografya', questionCount: 18, orderIndex: 40 },
          { subjectId: 'vatandaslik', questionCount: 15, orderIndex: 50 },
        ],
      }),
    },
    {
      id: 'okul_yazilisi',
      name: 'Okul Yazılısı / Dönem Sınavı',
      shortName: 'Yazılı',
      description: 'Yanlışın doğruyu götürmediği dönem içi okul yazılısı ve klasik sınav kuralı.',
      color: 'status-success',
      sortOrder: 60,
      isActive: true,
      curriculumVersion: '2024_maarif',
      applicableGradeIds: [
        'grade_5',
        'grade_6',
        'grade_7',
        'grade_8',
        'grade_9',
        'grade_10',
        'grade_11',
        'grade_12',
      ],
      applicableTrackIds: [
        'track_genel',
        'track_say',
        'track_ea',
        'track_soz',
        'track_dil',
      ],
      examRules: buildSeedExamRules({
        wrongToCorrectDivisor: 0,
        defaultDurationMinutes: 40,
        bufferMinutes: 0,
        rhythmMode: 'manual',
        fallbackRhythmTickSeconds: 60,
        blockAlertMinutes: [20, 35],
        startTimeHint: '09:00',
        subjectBlueprints: [],
      }),
    },
  ];

  return {
    taxonomyDocId: ACADEMIC_TAXONOMY_SETTING_ID,
    taxonomyPayload: {
      schemaVersion: DEFAULT_ACADEMIC_TAXONOMY.schemaVersion,
      gradeLevels: [...DEFAULT_ACADEMIC_TAXONOMY.gradeLevels],
      tracks: [...DEFAULT_ACADEMIC_TAXONOMY.tracks],
      taskTypes: [...DEFAULT_ACADEMIC_TAXONOMY.taskTypes],
      curriculumVersions: [...DEFAULT_ACADEMIC_TAXONOMY.curriculumVersions],
    },
    curriculumLevels,
  };
}

async function run(): Promise<void> {
  const options = parseTaxonomyCliArgs(process.argv.slice(2));
  enforceTaxonomySeedGuard(options);

  const bundle = buildTaxonomySeedBundle();

  console.log('=== FocusON Akademi — Faz 6.6 Dinamik Akademik Taksonomi Seed ===');
  console.log(
    `Hedef: ${options.target} | Proje: ${options.projectId} | DB: ${options.databaseId} | Dry-Run: ${options.dryRun}`
  );
  console.log(
    `Özet: ${bundle.taxonomyPayload.gradeLevels.length} sınıf, ${bundle.taxonomyPayload.tracks.length} alan/branş, ${bundle.taxonomyPayload.taskTypes.length} görev türü, ${bundle.taxonomyPayload.curriculumVersions.length} müfredat versiyonu, ${bundle.curriculumLevels.length} sınav kademesi.`
  );

  if (options.dryRun) {
    console.log('\n[DRY-RUN] Yazılacak system_settings/academic_taxonomy özeti:');
    console.log(
      '  - Sınıf Seviyeleri:',
      bundle.taxonomyPayload.gradeLevels.map((g) => g.id).join(', ')
    );
    console.log(
      '  - Alanlar/Branşlar:',
      bundle.taxonomyPayload.tracks.map((t) => t.id).join(', ')
    );
    console.log(
      '  - Görev Türleri:',
      bundle.taxonomyPayload.taskTypes
        .map((tt) => `${tt.code}(${tt.inputMode})`)
        .join(', ')
    );
    console.log(
      '  - Sınav Kademeleri:',
      bundle.curriculumLevels
        .map(
          (lv) =>
            `${lv.id}[${lv.examRules.wrongToCorrectDivisor === 0 ? 'cezasız' : `${lv.examRules.wrongToCorrectDivisor}:1`}, ${lv.examRules.defaultDurationMinutes}dk]`
        )
        .join(', ')
    );
    console.log('[DRY-RUN] Veritabanına hiçbir yazma yapılmadı. Başarılı.');
    return;
  }

  const app =
    getApps().length > 0
      ? getApp()
      : initializeApp({ projectId: options.projectId });

  const firestore =
    options.target === 'emulator'
      ? getFirestore(app)
      : getFirestore(app, options.databaseId);

  const batch = firestore.batch();

  const taxonomyRef = firestore
    .collection('system_settings')
    .doc(bundle.taxonomyDocId);
  batch.set(
    taxonomyRef,
    {
      id: bundle.taxonomyDocId,
      config: bundle.taxonomyPayload,
      updatedBy: 'taxonomy_seed_script',
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  for (const level of bundle.curriculumLevels) {
    const levelRef = firestore.collection('curriculum_levels').doc(level.id);
    batch.set(
      levelRef,
      {
        name: level.name,
        shortName: level.shortName,
        description: level.description,
        color: level.color,
        sortOrder: level.sortOrder,
        isActive: level.isActive,
        curriculumVersion: level.curriculumVersion,
        applicableGradeIds: level.applicableGradeIds,
        applicableTrackIds: level.applicableTrackIds,
        examRules: level.examRules,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }

  await batch.commit();
  console.log(
    `[OK] system_settings/${bundle.taxonomyDocId} ve ${bundle.curriculumLevels.length} curriculum_levels kaydı idempotent (merge: true) olarak yazıldı.`
  );
}

const isDirectExecution =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1]?.includes('run-taxonomy-seed');

if (isDirectExecution) {
  run().catch((err) => {
    console.error('[TAKSONOMİ SEED HATASI]', err);
    process.exit(1);
  });
}
