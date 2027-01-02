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
  resolvePrimaryRepetitionCoachNote,
} from '../../src/lib/utils/program-spaced-repetition';
import {
  computeWeeklyProgramContentHash,
  normalizeProgramBlock,
} from '../../src/lib/utils/weekly-program-engine';
import {
  buildServerSpacedRepetitionBuckets,
  computeServerProgramContentHash,
  computeServerSingleDayWeightedMetrics,
  mergeIdempotentServerSrBlocks,
  sanitizeServerProgramBlock,
} from '../../functions/src/program/weekly-program-server-helpers';
import {
  buildDraftFromLibraryPayload,
  buildPoolItemFromLibraryPayload,
  parseLibraryDragPayload,
  serializeLibraryDragPayload,
  type DraggableLibraryTaskPayload,
} from '../../src/components/program/task-library/task-library-drag';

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
// Grup 5 — Tekrar Planlayıcı (1./2./3. ADIM + Sanal Kitap Desteği) İstemci & Sunucu Paritesi
// ============================================================================

registerTest(
  '5. Tekrar Planlayıcı (1./2./3. ADIM & Sanal Kitap)',
  'level1/level2/level3 ve allowVirtualBooks istemci + sunucu üreticilerinde birebir aynı takvimi üretir ve idempotent birleşir',
  () => {
    const sourceBlock = makeExtendedBlock({
      id: 'blk-sr-main',
      title: 'Türev Alma Kuralları',
      topicId: 'top_turev',
      topicTitle: 'Türev',
      subjectId: 'sub_mat',
      subjectTitle: 'AYT Matematik',
      bookId: 'book_1',
      bookTitle: 'Orijinal AYT Mat',
      dayOfWeek: 1, // 2027-01-04
      blockType: 'question_practice',
      plannedMinutes: 60,
      targetQuestions: 40,
      spacedRepetitionEnabled: true,
    });

    // 5A. level1 + allowVirtualBooks=true (gerçek ekstra kitap yok) → +28g (virtual_book_2) ve +84g (virtual_book_3)
    const clientL1Virtual = buildMilestoneRepetitionSchedule({
      sourceWeekStartIso: '2027-01-04',
      sourceBlock,
      actorUid: 'coach-1',
      studentBooksForSubject: [],
      startingRepeatLevel: 'level1',
      allowVirtualBooks: true,
    });
    assert.equal(clientL1Virtual.items.length, 2);
    assert.equal(clientL1Virtual.items[0].targetDateIso, '2027-02-01');
    assert.equal(clientL1Virtual.items[0].offsetDays, 28);
    assert.ok(clientL1Virtual.items[0].block.bookId?.startsWith('virtual_book_2_'));
    assert.equal(clientL1Virtual.items[1].targetDateIso, '2027-03-29');
    assert.equal(clientL1Virtual.items[1].offsetDays, 84);
    assert.ok(clientL1Virtual.items[1].block.bookId?.startsWith('virtual_book_3_'));

    const serverSource = sanitizeServerProgramBlock(
      {
        ...sourceBlock,
        repetitionModel: 'milestone_4w_12w',
        repetitionStartStep: 'level1',
        allowVirtualBooks: true,
      },
      'coach-1',
      1
    );
    assert.equal(serverSource.repetitionModel, 'milestone_4w_12w');
    assert.equal(serverSource.repetitionStartStep, 'level1');
    assert.equal(serverSource.allowVirtualBooks, true);

    const serverL1Virtual = buildServerSpacedRepetitionBuckets({
      weekStartIso: '2027-01-04',
      blocks: [serverSource],
      actorUid: 'coach-1',
      defaultRepetitionModel: 'milestone_4w_12w',
      defaultStartingRepeatLevel: 'level1',
      defaultAllowVirtualBooks: true,
      studentBooks: [],
    });
    assert.equal(serverL1Virtual.sameWeekBlocks.length, 0);
    assert.deepEqual([...serverL1Virtual.futureDayBuckets.keys()].sort(), ['2027-02-01', '2027-03-29']);
    const srvDay28 = serverL1Virtual.futureDayBuckets.get('2027-02-01') ?? [];
    const srvDay84 = serverL1Virtual.futureDayBuckets.get('2027-03-29') ?? [];
    assert.equal(srvDay28.length, 1);
    assert.equal(srvDay84.length, 1);
    assert.equal(srvDay28[0].bookId, 'virtual_book_2_sub_mat');
    assert.equal(srvDay84[0].bookId, 'virtual_book_3_sub_mat');

    // İdempotans: Aynı tekrar bloğu ikinci kez eklendiğinde mükerrer oluşmamalı
    const firstMerge = mergeIdempotentServerSrBlocks([], srvDay28);
    assert.equal(firstMerge.createdCount, 1);
    const secondMerge = mergeIdempotentServerSrBlocks(firstMerge.merged, srvDay28);
    assert.equal(secondMerge.createdCount, 0);
    assert.equal(secondMerge.merged.length, 1);

    // 5B. level1 + allowVirtualBooks=false (1 gerçek ekstra kitap var) → +28g gerçek kitap, +84g atlanır
    const extraBooks = [
      {
        id: 'book_1',
        title: 'Orijinal AYT Mat',
        subjectId: 'sub_mat',
        subjectTitle: 'AYT Matematik',
        resourceType: 'book',
      },
      {
        id: 'book_2',
        title: '3D AYT Matematik',
        subjectId: 'sub_mat',
        subjectTitle: 'AYT Matematik',
        resourceType: 'book',
      },
    ];
    const clientL1NoVirtual = buildMilestoneRepetitionSchedule({
      sourceWeekStartIso: '2027-01-04',
      sourceBlock,
      actorUid: 'coach-1',
      studentBooksForSubject: extraBooks,
      startingRepeatLevel: 'level1',
      allowVirtualBooks: false,
    });
    assert.equal(clientL1NoVirtual.items.length, 1);
    assert.equal(clientL1NoVirtual.items[0].offsetDays, 28);
    assert.equal(clientL1NoVirtual.items[0].block.bookId, 'book_2');

    const serverL1NoVirtual = buildServerSpacedRepetitionBuckets({
      weekStartIso: '2027-01-04',
      blocks: [
        sanitizeServerProgramBlock(
          {
            ...sourceBlock,
            repetitionModel: 'milestone_4w_12w',
            repetitionStartStep: 'level1',
            allowVirtualBooks: false,
          },
          'coach-1',
          1
        ),
      ],
      actorUid: 'coach-1',
      defaultRepetitionModel: 'milestone_4w_12w',
      defaultStartingRepeatLevel: 'level1',
      defaultAllowVirtualBooks: false,
      studentBooks: extraBooks,
    });
    assert.deepEqual([...serverL1NoVirtual.futureDayBuckets.keys()], ['2027-02-01']);
    assert.equal(serverL1NoVirtual.futureDayBuckets.get('2027-02-01')?.[0]?.bookId, 'book_2');

    // 5C. level2 + allowVirtualBooks=true → yalnızca +56g (12. Hafta Tekrarı, virtual_book_3)
    const clientL2 = buildMilestoneRepetitionSchedule({
      sourceWeekStartIso: '2027-01-04',
      sourceBlock,
      actorUid: 'coach-1',
      studentBooksForSubject: [],
      startingRepeatLevel: 'level2',
      allowVirtualBooks: true,
    });
    assert.equal(clientL2.items.length, 1);
    assert.equal(clientL2.items[0].offsetDays, 56);
    assert.equal(clientL2.items[0].targetDateIso, '2027-03-01');
    assert.equal(clientL2.items[0].block.bookId, 'virtual_book_3_sub_mat');

    const serverL2 = buildServerSpacedRepetitionBuckets({
      weekStartIso: '2027-01-04',
      blocks: [
        sanitizeServerProgramBlock(
          {
            ...sourceBlock,
            repetitionModel: 'milestone_4w_12w',
            repetitionStartStep: 'level2',
            allowVirtualBooks: true,
          },
          'coach-1',
          1
        ),
      ],
      actorUid: 'coach-1',
      studentBooks: [],
    });
    assert.deepEqual([...serverL2.futureDayBuckets.keys()], ['2027-03-01']);
    assert.equal(serverL2.futureDayBuckets.get('2027-03-01')?.[0]?.bookId, 'virtual_book_3_sub_mat');

    // 5D. level3 → 0 gelecek tekrar bloğu
    const clientL3 = buildMilestoneRepetitionSchedule({
      sourceWeekStartIso: '2027-01-04',
      sourceBlock,
      actorUid: 'coach-1',
      startingRepeatLevel: 'level3',
      allowVirtualBooks: true,
    });
    assert.equal(clientL3.items.length, 0);

    const serverL3 = buildServerSpacedRepetitionBuckets({
      weekStartIso: '2027-01-04',
      blocks: [
        sanitizeServerProgramBlock(
          {
            ...sourceBlock,
            repetitionModel: 'milestone_4w_12w',
            repetitionStartStep: 'level3',
            allowVirtualBooks: true,
          },
          'coach-1',
          1
        ),
      ],
      actorUid: 'coach-1',
    });
    assert.equal(serverL3.sameWeekBlocks.length, 0);
    assert.equal(serverL3.futureDayBuckets.size, 0);

    // Birincil blok koç notu etiketi
    assert.equal(resolvePrimaryRepetitionCoachNote('level1'), null);
    assert.equal(resolvePrimaryRepetitionCoachNote('level2'), 'Aralıklı Tekrar: 1. Ay (4. Hafta)');
    assert.equal(resolvePrimaryRepetitionCoachNote('level3'), 'Aralıklı Tekrar: 3. Ay (12. Hafta)');
  }
);

// ============================================================================
// Grup 6 — Görev Kütüphanesi Sürükle-Bırak Payload & Draft/Havuz Dönüşümü
// ============================================================================

registerTest(
  '6. Görev Kütüphanesi Sürükle-Bırak Dönüşümü',
  'serialize/parse kayıpsızdır; buildDraftFromLibraryPayload tekrar meta verisini ve deneme kuralını işler; Havuz ögesi üretir',
  () => {
    const samplePayload: DraggableLibraryTaskPayload = {
      key: 'lib:soru:sub_mat:top_limit:book_1',
      title: 'Limit ve Süreklilik',
      blockType: 'question_practice',
      taskTypeId: 'question_practice',
      levelId: 'lvl_ayt',
      subjectId: 'sub_mat',
      subjectTitle: 'AYT Matematik',
      topicId: 'top_limit',
      topicTitle: 'Limit ve Süreklilik',
      subtopicIds: ['st_1', 'st_2'],
      bookId: 'book_1',
      bookTitle: '3D AYT Matematik',
      resourceId: 'book_1',
      resourceTitle: '3D AYT Matematik',
      plannedMinutes: 50,
      targetQuestions: 35,
    };

    const raw = serializeLibraryDragPayload(samplePayload);
    const parsed = parseLibraryDragPayload(raw);
    assert.ok(parsed);
    assert.equal(parsed.title, 'Limit ve Süreklilik');
    assert.deepEqual(parsed.subtopicIds, ['st_1', 'st_2']);
    assert.equal(parsed.targetQuestions, 35);
    assert.equal(parseLibraryDragPayload('not-valid-json'), null);

    // Tekrar Planlayıcı aktif (level2 + sanal kitap kapalı) → draft tekrar alanları ve birincil not işlenir
    const studyDraft = buildDraftFromLibraryPayload({
      payload: parsed,
      targetDayOfWeek: 3,
      availableTaskTypes: [],
      repetitionConfig: {
        enabled: true,
        startingRepeatLevel: 'level2',
        allowVirtualBooks: false,
      },
      canLockBlocks: true,
    });
    assert.equal(studyDraft.dayOfWeek, 3);
    assert.equal(studyDraft.spacedRepetitionEnabled, true);
    assert.equal(studyDraft.repetitionModel, 'milestone_4w_12w');
    assert.equal(studyDraft.repetitionStartStep, 'level2');
    assert.equal(studyDraft.allowVirtualBooks, false);
    assert.equal(studyDraft.coachNote, 'Aralıklı Tekrar: 1. Ay (4. Hafta)');

    // Deneme görevlerinde tekrar planlayıcı kapalı kalır ve requiresExamResultOnComplete=true olur
    const examDraft = buildDraftFromLibraryPayload({
      payload: {
        ...samplePayload,
        blockType: 'mock_exam',
        taskTypeId: 'mock_exam',
        title: 'TYT Genel Deneme #5',
      },
      targetDayOfWeek: 6,
      availableTaskTypes: [],
      repetitionConfig: {
        enabled: true,
        startingRepeatLevel: 'level1',
        allowVirtualBooks: true,
      },
      canLockBlocks: true,
    });
    assert.equal(examDraft.spacedRepetitionEnabled, false);
    assert.equal(examDraft.repetitionModel, null);
    assert.equal(examDraft.requiresExamResultOnComplete, true);

    // Video görevlerinde de tekrar planlayıcı kapalı kalır
    const videoDraft = buildDraftFromLibraryPayload({
      payload: {
        ...samplePayload,
        blockType: 'video_lesson',
        taskTypeId: 'video_lesson',
        videoId: 'abc12345678',
      },
      targetDayOfWeek: 2,
      availableTaskTypes: [],
      repetitionConfig: {
        enabled: true,
        startingRepeatLevel: 'level1',
        allowVirtualBooks: true,
      },
      canLockBlocks: true,
    });
    assert.equal(videoDraft.spacedRepetitionEnabled, false);
    assert.equal(videoDraft.videoId, 'abc12345678');

    // Havuza sürükle-bırak için PersistentTaskPoolItem dönüşümü
    const poolItem = buildPoolItemFromLibraryPayload(parsed);
    assert.equal(poolItem.key, samplePayload.key);
    assert.equal(poolItem.title, 'Limit ve Süreklilik');
    assert.equal(poolItem.suggestedQuestions, 35);
    assert.equal(poolItem.suggestedMinutes, 50);
    assert.equal(poolItem.bookId, 'book_1');
    assert.equal(poolItem.splitMode, 'auto');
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
