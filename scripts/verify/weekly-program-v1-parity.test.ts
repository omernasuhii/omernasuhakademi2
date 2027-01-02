// FILE: scripts/verify/weekly-program-v1-parity.test.ts
import assert from 'node:assert/strict';
import {
  computeDynamicSubjectMultipliersFromExams,
  computeWeightedDayCompletion,
  computeWeightedWeeklyProgramMetrics,
  isGeneralExamResult,
  resolveBlockSubjectMultiplier,
  WEAK_SUBJECT_MULTIPLIER_THRESHOLD,
  type ExtendedWeeklyProgramBlock,
} from '../../src/lib/utils/program-calculations';
import {
  classifyExamMatrixTier,
  computeSubjectDayMatrix,
} from '../../src/lib/utils/program-routines';
import {
  buildMilestoneRepetitionSchedule,
} from '../../src/lib/utils/program-spaced-repetition';
import {
  computeWeeklyProgramContentHash,
  normalizeProgramBlock,
} from '../../src/lib/utils/weekly-program-engine';
import {
  computeServerProgramContentHash,
  computeServerSingleDayWeightedMetrics,
  sanitizeServerProgramBlock,
} from '../../functions/src/program/weekly-program-server-helpers';

interface TestCase {
  group: string;
  name: string;
  fn: () => void;
}

const tests: TestCase[] = [];

function registerTest(group: string, name: string, fn: () => void): void {
  tests.push({ group, name, fn });
}

function makeExtendedBlock(
  overrides: Partial<ExtendedWeeklyProgramBlock> &
    Pick<ExtendedWeeklyProgramBlock, 'title' | 'dayOfWeek'>
): ExtendedWeeklyProgramBlock {
  const {
    status,
    taskTypeId,
    measurementMode,
    weight,
    bookId,
    bookTitle,
    spacedRepetitionEnabled,
    spacedRepetitionSourceBlockId,
    spacedRepetitionOffsetDays,
    awaitingResultSinceIso,
    linkedExamResultId,
    isExtra,
    videoId,
    videoUrl,
    channelTitle,
    splitIndex,
    totalSplits,
    ...baseFields
  } = overrides;

  const base = normalizeProgramBlock({
    createdByUid: 'coach-1',
    ...baseFields,
    status: status === 'awaiting_result' ? 'in_progress' : status,
  });

  return {
    ...base,
    status: status ?? base.status,
    taskTypeId: taskTypeId ?? null,
    measurementMode: measurementMode ?? null,
    weight: weight ?? null,
    bookId: bookId ?? null,
    bookTitle: bookTitle ?? null,
    spacedRepetitionEnabled,
    spacedRepetitionSourceBlockId: spacedRepetitionSourceBlockId ?? null,
    spacedRepetitionOffsetDays: spacedRepetitionOffsetDays ?? null,
    awaitingResultSinceIso: awaitingResultSinceIso ?? null,
    linkedExamResultId: linkedExamResultId ?? null,
    isExtra,
    videoId: videoId ?? null,
    videoUrl: videoUrl ?? null,
    channelTitle: channelTitle ?? null,
    splitIndex: splitIndex ?? null,
    totalSplits: totalSplits ?? null,
  };
}

// ============================================================================
// Grup 1 — Dinamik Sınav Bazlı Ders Zorluk Çarpanı Motoru (Zero-Hardcode)
// ============================================================================

registerTest(
  '1. Dinamik Ders Çarpanı Motoru',
  'branş denemelerini dışlar, son 4 genel deneme ve dinamik examRules üzerinden 1.00..2.50 çarpanlarını ve 0-net cezasını hesaplar',
  () => {
    assert.equal(isGeneralExamResult({ examType: 'TYT', examName: 'TYT Genel Deneme #1' }), true);
    assert.equal(isGeneralExamResult({ examType: 'BRANŞ', examName: 'Matematik Branş #1' }), false);
    assert.equal(isGeneralExamResult({ examType: 'TYT', examName: 'Türkçe Branş Denemesi' }), false);
    assert.equal(isGeneralExamResult({ examType: 'AYT', examName: 'AYT Genel', isBranch: true }), false);

    const levels = [
      {
        id: 'lvl_tyt',
        name: 'TYT',
        shortName: 'TYT',
        examRules: {
          wrongToCorrectDivisor: 4,
          defaultDurationMinutes: 165,
          blockAlertMinutes: 25,
          rhythmTickSeconds: 60,
          subjectQuestionLimits: {
            sub_mat: 40,
            sub_tur: 40,
            sub_fiz: 7,
          },
        },
      },
    ];
    const subjects = [
      { id: 'sub_mat', name: 'TYT Matematik', applicableTrackIds: ['SAY', 'EA'] },
      { id: 'sub_tur', name: 'TYT Türkçe', applicableTrackIds: ['SAY', 'EA', 'SOZ'] },
      { id: 'sub_fiz', name: 'TYT Fizik', applicableTrackIds: ['SAY'] },
    ];

    const exams = [
      // En eski 5. genel deneme — maxRecentGeneralExams = 4 nedeniyle dışarıda kalmalı
      {
        examType: 'TYT',
        examName: 'TYT Genel #0 (Eski)',
        examDate: '2026-09-01',
        scores: { sub_mat: { correct: 40, wrong: 0, blank: 0, net: 40 } },
      },
      // Branş denemesi — tamamen dışlanmalı
      {
        examType: 'BRANŞ',
        examName: 'TYT Fizik Branş Denemesi',
        examDate: '2026-12-20',
        scores: { sub_fiz: { correct: 7, wrong: 0, blank: 0, net: 7 } },
      },
      // Son 4 genel deneme
      {
        examType: 'TYT',
        examName: 'TYT Genel #1',
        examDate: '2026-12-01',
        scores: {
          sub_mat: { correct: 10, wrong: 0, blank: 30, net: 10 }, // 10/40 = 0.25 -> mult ~ 2.13
          sub_tur: { correct: 40, wrong: 0, blank: 0, net: 40 },  // 40/40 = 1.00 -> mult = 1.00
          // sub_fiz yok -> 0 net -> mult = 2.50
        },
      },
      {
        examType: 'TYT',
        examName: 'TYT Genel #2',
        examDate: '2026-12-05',
        scores: {
          sub_mat: { correct: 10, wrong: 0, blank: 30, net: 10 },
          sub_tur: { correct: 40, wrong: 0, blank: 0, net: 40 },
        },
      },
      {
        examType: 'TYT',
        examName: 'TYT Genel #3',
        examDate: '2026-12-10',
        scores: {
          sub_mat: { correct: 10, wrong: 0, blank: 30, net: 10 },
          sub_tur: { correct: 40, wrong: 0, blank: 0, net: 40 },
        },
      },
      {
        examType: 'TYT',
        examName: 'TYT Genel #4',
        examDate: '2026-12-15',
        scores: {
          sub_mat: { correct: 10, wrong: 0, blank: 30, net: 10 },
          sub_tur: { correct: 40, wrong: 0, blank: 0, net: 40 },
        },
      },
    ];

    const summary = computeDynamicSubjectMultipliersFromExams({
      exams,
      levels,
      subjects,
      studentTrackId: 'SAY',
      maxRecentGeneralExams: 4,
    });

    assert.equal(summary.evaluatedExamCount, 4);
    const matMult = resolveBlockSubjectMultiplier(
      { subjectId: 'sub_mat', subjectTitle: 'TYT Matematik' },
      summary.flatMultipliers
    );
    const turMult = resolveBlockSubjectMultiplier(
      { subjectId: 'sub_tur', subjectTitle: 'TYT Türkçe' },
      summary.flatMultipliers
    );
    const fizMult = resolveBlockSubjectMultiplier(
      { subjectId: 'sub_fiz', subjectTitle: 'TYT Fizik' },
      summary.flatMultipliers
    );

    assert.ok(matMult > WEAK_SUBJECT_MULTIPLIER_THRESHOLD && matMult <= 2.5, `Expected matMult ~2.13, got ${matMult}`);
    assert.equal(turMult, 1);
    assert.equal(fizMult, 2.5);
  }
);

// ============================================================================
// Grup 2 — isExtra Bonus Skoru, Çarpanlı Ağırlık & Bugüne Kadar (To-Date) KPI
// ============================================================================

registerTest(
  '2. isExtra Bonus & To-Date Uyum',
  'isExtra görevler paydayı artırmaz (tamamlanmazsa düşürmez, tamamlanırsa %100 tavanlı bonus verir) ve toDate gelecek günleri dışlar',
  () => {
    const coachTask = makeExtendedBlock({
      id: 'blk-coach-1',
      title: 'Matematik Problemler',
      dayOfWeek: 1,
      blockType: 'study',
      weight: 1.0,
      status: 'partial',
      measurementMode: 'numeric',
      plannedMinutes: 60,
      actualMinutes: 30,
      targetQuestions: 20,
      completedQuestions: 10, // 0.5 ratio
    });

    const extraUnfinished = makeExtendedBlock({
      id: 'blk-extra-unfinished',
      title: 'Öğrenci Ekstra Kitap',
      dayOfWeek: 1,
      blockType: 'study',
      weight: 1.0,
      status: 'planned',
      isExtra: true,
    });

    const dayWithUnfinishedExtra = computeWeightedDayCompletion({
      dayOfWeek: 1,
      dateIso: '2026-12-21',
      blocks: [coachTask, extraUnfinished],
    });
    // Payda sadece coachTask (1.0), pay 0.5 => tam %50 (ekstra görev yüzdeliği düşürmedi!)
    assert.equal(dayWithUnfinishedExtra.totalWeight, 1);
    assert.equal(dayWithUnfinishedExtra.earnedWeight, 0.5);
    assert.equal(dayWithUnfinishedExtra.weightedCompletionPercent, 50);

    const extraCompleted = makeExtendedBlock({
      ...extraUnfinished,
      id: 'blk-extra-done',
      status: 'completed',
    });

    const dayWithCompletedExtra = computeWeightedDayCompletion({
      dayOfWeek: 1,
      dateIso: '2026-12-21',
      blocks: [coachTask, extraCompleted],
    });
    // Payda 1.0, pay 0.5 + 1.0 = 1.5 -> %100 tavan!
    assert.equal(dayWithCompletedExtra.totalWeight, 1);
    assert.equal(dayWithCompletedExtra.weightedCompletionPercent, 100);
    assert.equal(dayWithCompletedExtra.meetsStreakThreshold, true);

    // Server helper isExtra paritesi
    const serverDay = computeServerSingleDayWeightedMetrics({
      dayOfWeek: 1,
      blocks: [
        sanitizeServerProgramBlock(coachTask, 'coach-1', 1),
        sanitizeServerProgramBlock(extraUnfinished, 'student-1', 2),
      ],
    });
    assert.equal(serverDay.totalWeight, 1);
    assert.equal(serverDay.weightedCompletionPercent, 50);

    // Zayıf ders çarpanı (x2.0) ağırlıklı tamamlamayı yükseltir
    const weakMatDone = makeExtendedBlock({
      id: 'blk-weak-mat',
      title: 'Zayıf Ders Tamam',
      dayOfWeek: 2,
      blockType: 'study',
      subjectId: 'sub_mat',
      subjectTitle: 'TYT Matematik',
      weight: 1.0,
      status: 'completed',
    });
    const strongTurPlanned = makeExtendedBlock({
      id: 'blk-strong-tur',
      title: 'Güçlü Ders Planlı',
      dayOfWeek: 2,
      blockType: 'study',
      subjectId: 'sub_tur',
      subjectTitle: 'TYT Türkçe',
      weight: 1.0,
      status: 'planned',
    });
    const dayWithMultipliers = computeWeightedDayCompletion({
      dayOfWeek: 2,
      dateIso: '2026-12-22',
      blocks: [weakMatDone, strongTurPlanned],
      subjectMultipliers: { sub_mat: 2.0, sub_tur: 1.0 },
    });
    // 2.0 / (2.0 + 1.0) = 66.7% (çarpansız 50% olurdu)
    assert.equal(dayWithMultipliers.weightedCompletionPercent, 66.7);

    // To-Date KPI: Pazartesi (2026-12-21) %100 tamamlanmış, Cuma (2026-12-25) gelecekte planned (%0)
    const futureTask = makeExtendedBlock({
      id: 'blk-future',
      title: 'Gelecek Gün Görevi',
      dayOfWeek: 5,
      blockType: 'study',
      status: 'planned',
    });
    const doneDay1 = makeExtendedBlock({
      id: 'blk-day1-done',
      title: 'Pazartesi Tamam',
      dayOfWeek: 1,
      blockType: 'study',
      status: 'completed',
    });
    const weekly = computeWeightedWeeklyProgramMetrics({
      weekStartIso: '2026-12-21',
      blocks: [doneDay1, futureTask],
      todayIstanbulIso: '2026-12-22',
    });
    assert.equal(weekly.weeklyWeightedCompletionPercent, 50);
    assert.equal(weekly.toDateActiveDaysCount, 1);
    assert.equal(weekly.toDateWeightedCompletionPercent, 100);
  }
);

// ============================================================================
// Grup 3 — Ders Matrisi 3 Kademe Deneme Etiketi, Hücre Detayı & Çarpanlar
// ============================================================================

registerTest(
  '3. Ders Matrisi Zenginleştirme',
  'Genel/Alan/Branş denemelerini sınıflandırır, hücre tooltip entries dizisini doldurur ve expectedSubjects satırlarını ekler',
  () => {
    const genExam = makeExtendedBlock({
      id: 'e1',
      title: 'TYT Genel Deneme #4',
      dayOfWeek: 1,
      blockType: 'mock_exam',
      plannedMinutes: 165,
    });
    const areaExam = makeExtendedBlock({
      id: 'e2',
      title: 'AYT Sayısal Alan Denemesi',
      dayOfWeek: 2,
      blockType: 'mock_exam',
      plannedMinutes: 180,
    });
    const branchExam = makeExtendedBlock({
      id: 'e3',
      title: 'TYT Matematik Branş Denemesi',
      dayOfWeek: 3,
      blockType: 'mock_exam',
      subjectId: 'sub_mat',
      subjectTitle: 'TYT Matematik',
      plannedMinutes: 60,
    });
    const normalTask = makeExtendedBlock({
      id: 't1',
      title: 'Türev Test 3',
      dayOfWeek: 1,
      blockType: 'question_practice',
      subjectId: 'sub_mat',
      subjectTitle: 'TYT Matematik',
      bookTitle: '3D AYT Mat',
      topicTitle: 'Türev',
      plannedMinutes: 50,
      targetQuestions: 40,
    });

    assert.equal(classifyExamMatrixTier(genExam), 'general');
    assert.equal(classifyExamMatrixTier(areaExam), 'area');
    assert.equal(classifyExamMatrixTier(branchExam), 'branch');

    const matrix = computeSubjectDayMatrix([genExam, areaExam, branchExam, normalTask], null, {
      expectedSubjects: [{ id: 'sub_kim', title: 'TYT Kimya' }],
      subjectMultipliers: { sub_mat: 1.85, sub_kim: 2.1 },
    });

    const matRow = matrix.subjectRows.find((r) => r.subjectId === 'sub_mat' && r.examTier === null);
    assert.ok(matRow, 'TYT Matematik satırı bulunmalı ve examTier === null olmalı');
    assert.equal(matRow.multiplier, 1.85);
    assert.equal(matRow.byDay[1].entries.length, 1);
    assert.equal(matRow.byDay[1].entries[0].bookTitle, '3D AYT Mat');

    const kimRow = matrix.subjectRows.find((r) => r.subjectId === 'sub_kim');
    assert.ok(kimRow, 'Planlanmamış expectedSubject satırı bulunmalı');
    assert.equal(kimRow.totalBlocks, 0);
    assert.equal(kimRow.multiplier, 2.1);

    assert.ok(matrix.examRows.some((r) => r.examTier === 'general'));
    assert.ok(matrix.examRows.some((r) => r.examTier === 'area'));
    assert.ok(matrix.examRows.some((r) => r.examTier === 'branch'));
  }
);

// ============================================================================
// Grup 4 — Non-Monday Rolling Window Paritesi (Hash & Milestone Tekrarı)
// ============================================================================

registerTest(
  '4. Non-Monday Rolling Window Paritesi',
  'Çarşamba başlangıçlı pencerede buildMilestoneRepetitionSchedule, server sanitizer ve rolling-window contentHash kararlıdır',
  () => {
    const wedStartIso = '2026-12-23'; // Çarşamba
    const monStartIso = '2026-12-21'; // Pazartesi
    const blockA = makeExtendedBlock({
      id: 'blk-roll-1',
      title: 'İntegral Giriş',
      dayOfWeek: 1, // 2026-12-23 (Pencerenin 1. günü = Çarşamba)
      blockType: 'study',
      subjectId: 'sub_mat',
      subjectTitle: 'AYT Matematik',
      plannedMinutes: 60,
      targetQuestions: 30,
      videoId: 'dQw4w9WgXcQ',
      videoUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      channelTitle: 'Mert Hoca',
      splitIndex: 1,
      totalSplits: 2,
    });
    const blockB = makeExtendedBlock({
      id: 'blk-roll-2',
      title: 'İntegral Tekrar',
      dayOfWeek: 3,
      blockType: 'revision',
      plannedMinutes: 30,
    });

    const milestone = buildMilestoneRepetitionSchedule({
      sourceWeekStartIso: wedStartIso,
      sourceBlock: blockA,
      actorUid: 'coach-1',
    });
    assert.equal(milestone.sourceDateIso, '2026-12-23');
    assert.equal(milestone.items.length, 2);
    assert.equal(milestone.items[0].targetDateIso, '2027-01-20'); // +28 gün
    assert.equal(milestone.items[1].targetDateIso, '2027-03-17'); // +84 gün

    // Rolling-window contentHash: sıra bağımsız ama Pazartesi vs Çarşamba pencerelerini ayırt eder
    const clientWedA = computeWeeklyProgramContentHash(wedStartIso, [blockA, blockB]);
    const clientWedB = computeWeeklyProgramContentHash(wedStartIso, [blockB, blockA]);
    const clientMon = computeWeeklyProgramContentHash(monStartIso, [blockA, blockB]);
    assert.equal(clientWedA, clientWedB);
    assert.notEqual(clientWedA, clientMon);

    const sA = sanitizeServerProgramBlock(blockA, 'coach-1', 1);
    const sB = sanitizeServerProgramBlock(blockB, 'coach-1', 2);
    const serverWedA = computeServerProgramContentHash(wedStartIso, [sA, sB]);
    const serverWedB = computeServerProgramContentHash(wedStartIso, [sB, sA]);
    const serverMon = computeServerProgramContentHash(monStartIso, [sA, sB]);
    assert.equal(serverWedA, serverWedB);
    assert.notEqual(serverWedA, serverMon);

    // Server sanitizer yeni opsiyonel alanları korur
    assert.equal(sA.videoId, 'dQw4w9WgXcQ');
    assert.equal(sA.videoUrl, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    assert.equal(sA.channelTitle, 'Mert Hoca');
    assert.equal(sA.splitIndex, 1);
    assert.equal(sA.totalSplits, 2);
  }
);

// ============================================================================
// Koşucu
// ============================================================================

let passed = 0;
let failed = 0;

for (const tc of tests) {
  try {
    tc.fn();
    passed += 1;
    console.log(`✅ [PASS] ${tc.group} — ${tc.name}`);
  } catch (err) {
    failed += 1;
    console.error(`❌ [FAIL] ${tc.group} — ${tc.name}`);
    console.error(err);
  }
}

console.log(`\nToplam: ${passed} başarılı, ${failed} başarısız (${tests.length} test)`);
if (failed > 0) {
  process.exit(1);
}
