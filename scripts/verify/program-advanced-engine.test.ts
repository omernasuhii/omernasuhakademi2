// FILE: scripts/verify/program-advanced-engine.test.ts
import assert from 'node:assert/strict';
import {
  computeSingleTaskCompletionRatio,
  computeWeightedDayCompletion,
  computeWeightedWeeklyProgramMetrics,
  DEFAULT_PROGRAM_TASK_TYPES,
  NIGHTLY_STREAK_COMPLETION_THRESHOLD,
  resolveTaskTypeConfig,
  type DynamicProgramTaskTypeConfig,
  type ExtendedWeeklyProgramBlock,
} from '../../src/lib/utils/program-calculations';
import {
  buildCopiedWeekBlocks,
  buildSpacedRepetitionSchedule,
  shiftSingleBlockToDate,
  SPACED_REPETITION_OFFSETS_DAYS,
} from '../../src/lib/utils/program-spaced-repetition';
import { normalizeProgramBlock } from '../../src/lib/utils/weekly-program-engine';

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
  };
}

// ============================================================================
// Grup 1 — Dinamik taskTypes Çözümleme (resolveTaskTypeConfig)
// ============================================================================

registerTest(
  '1. Dinamik taskTypes Çözümleme',
  'özel dinamik taskTypeId (pomodoro_sprint) önceliğini ve tanımsız ID için blockType geri dönüşünü doğrular',
  () => {
    const customTypes: DynamicProgramTaskTypeConfig[] = [
      {
        id: 'pomodoro_sprint',
        labelTr: 'Pomodoro Sprint',
        measurementMode: 'numeric',
        numericUnit: 'minutes',
        defaultWeight: 1.8,
        requiresExamResultOnComplete: false,
        countsTowardStreak: true,
      },
    ];

    const sprintBlock = makeExtendedBlock({
      id: 'blk-sprint',
      title: 'Türev Pomodoro Sprint',
      dayOfWeek: 1,
      blockType: 'study',
      taskTypeId: 'pomodoro_sprint',
    });

    const resolvedCustom = resolveTaskTypeConfig(sprintBlock, customTypes);
    assert.equal(resolvedCustom.id, 'pomodoro_sprint');
    assert.equal(resolvedCustom.measurementMode, 'numeric');
    assert.equal(resolvedCustom.defaultWeight, 1.8);
    assert.equal(resolvedCustom.countsTowardStreak, true);

    const unknownTypeBlock = makeExtendedBlock({
      id: 'blk-unknown',
      title: 'Bilinmeyen Tür Bloğu',
      dayOfWeek: 2,
      blockType: 'question_practice',
      taskTypeId: 'non_existent_custom_type',
    });

    const resolvedFallback = resolveTaskTypeConfig(unknownTypeBlock, customTypes);
    assert.equal(resolvedFallback.id, DEFAULT_PROGRAM_TASK_TYPES.question_practice.id);
    assert.equal(resolvedFallback.measurementMode, 'numeric');
    assert.equal(resolvedFallback.numericUnit, 'questions');
    assert.equal(resolvedFallback.defaultWeight, 1.5);

    const overriddenBlock = makeExtendedBlock({
      id: 'blk-override',
      title: 'Özel Ağırlıklı Tekrar',
      dayOfWeek: 3,
      blockType: 'revision',
      measurementMode: 'numeric',
      weight: 2.2,
    });
    const resolvedOverride = resolveTaskTypeConfig(overriddenBlock, customTypes);
    assert.equal(resolvedOverride.measurementMode, 'numeric');
    assert.equal(resolvedOverride.defaultWeight, 2.2);
  }
);

// ============================================================================
// Grup 2 — Ağırlıklı Günlük Tamamlama & %85 Seri Sınır Testi
// ============================================================================

registerTest(
  '2. Ağırlıklı Günlük Tamamlama & %85 Seri Sınır Testi',
  'awaiting_result 0.5 kuralı, tam %85 / %84 sınırları ve boş/sadece mola gününü doğrular',
  () => {
    assert.equal(NIGHTLY_STREAK_COMPLETION_THRESHOLD, 85);

    // Test A — Sınır Altı (77.8%)
    const examBlock = makeExtendedBlock({
      id: 'blk-exam-a',
      title: 'TYT Genel Deneme',
      dayOfWeek: 1,
      blockType: 'mock_exam',
      status: 'awaiting_result',
      plannedMinutes: 165,
      actualMinutes: 165,
      awaitingResultSinceIso: '2026-12-21',
    });
    const practiceBlock = makeExtendedBlock({
      id: 'blk-qp-a',
      title: 'Paragraf 40 Soru',
      dayOfWeek: 1,
      blockType: 'question_practice',
      status: 'completed',
      plannedMinutes: 50,
      actualMinutes: 48,
      targetQuestions: 40,
      completedQuestions: 40,
    });
    const revisionBlock = makeExtendedBlock({
      id: 'blk-rev-a',
      title: 'Fizik Optikler Tekrar',
      dayOfWeek: 1,
      blockType: 'revision',
      status: 'completed',
      plannedMinutes: 30,
      actualMinutes: 30,
    });
    const breakBlock = makeExtendedBlock({
      id: 'blk-brk-a',
      title: 'Öğle Molası',
      dayOfWeek: 1,
      blockType: 'break',
      status: 'planned',
      plannedMinutes: 45,
    });

    assert.equal(
      computeSingleTaskCompletionRatio(examBlock, DEFAULT_PROGRAM_TASK_TYPES.mock_exam),
      0.5
    );
    assert.equal(
      computeSingleTaskCompletionRatio(breakBlock, DEFAULT_PROGRAM_TASK_TYPES.break),
      0
    );

    const dayA = computeWeightedDayCompletion({
      dayOfWeek: 1,
      dateIso: '2026-12-21',
      blocks: [examBlock, practiceBlock, revisionBlock, breakBlock],
    });
    assert.equal(dayA.totalWeight, 4.5);
    assert.equal(dayA.earnedWeight, 3.5);
    assert.equal(dayA.weightedCompletionPercent, 77.8);
    assert.equal(dayA.meetsStreakThreshold, false);
    assert.equal(dayA.awaitingResultCount, 1);
    assert.equal(dayA.activeTaskCount, 3);
    assert.equal(dayA.completedTaskCount, 2);

    // Test B — Tam %85 Sınırı vs %84
    const at85Block = makeExtendedBlock({
      id: 'blk-85',
      title: 'Matematik 100 Soru',
      dayOfWeek: 2,
      blockType: 'question_practice',
      status: 'partial',
      weight: 1.0,
      plannedMinutes: 90,
      actualMinutes: 80,
      targetQuestions: 100,
      completedQuestions: 85,
    });
    const day85 = computeWeightedDayCompletion({
      dayOfWeek: 2,
      dateIso: '2026-12-22',
      blocks: [at85Block],
    });
    assert.equal(day85.weightedCompletionPercent, 85);
    assert.equal(day85.meetsStreakThreshold, true);

    const at84Block = makeExtendedBlock({
      ...at85Block,
      id: 'blk-84',
      completedQuestions: 84,
    });
    const day84 = computeWeightedDayCompletion({
      dayOfWeek: 2,
      dateIso: '2026-12-22',
      blocks: [at84Block],
    });
    assert.equal(day84.weightedCompletionPercent, 84);
    assert.equal(day84.meetsStreakThreshold, false);

    // Test C — Sadece Mola veya Boş Gün
    const breakOnlyDay = computeWeightedDayCompletion({
      dayOfWeek: 7,
      dateIso: '2026-12-27',
      blocks: [breakBlock],
    });
    assert.equal(breakOnlyDay.hasActiveTasks, false);
    assert.equal(breakOnlyDay.meetsStreakThreshold, false);
    assert.equal(breakOnlyDay.weightedCompletionPercent, 0);

    const emptyDay = computeWeightedDayCompletion({
      dayOfWeek: 7,
      dateIso: '2026-12-27',
      blocks: [],
    });
    assert.equal(emptyDay.hasActiveTasks, false);
    assert.equal(emptyDay.meetsStreakThreshold, false);
  }
);

// ============================================================================
// Grup 3 — Haftalık Ağırlıklı Metrikler & Görev Türü Toplamları
// ============================================================================

registerTest(
  '3. Haftalık Ağırlıklı Metrikler & Görev Türü Toplamları',
  '7 günlük kırılım, totalsByTaskType dağılımı ve targetsGap değerlerini kesin sayılarla doğrular',
  () => {
    const blocks: ExtendedWeeklyProgramBlock[] = [
      makeExtendedBlock({
        id: 'w-study-1',
        title: 'AYT Türev Konu',
        dayOfWeek: 1,
        blockType: 'study',
        status: 'completed',
        plannedMinutes: 90,
        actualMinutes: 90,
      }),
      makeExtendedBlock({
        id: 'w-qp-1',
        title: 'AYT Türev Testleri',
        dayOfWeek: 2,
        blockType: 'question_practice',
        status: 'partial',
        plannedMinutes: 60,
        actualMinutes: 40,
        targetQuestions: 50,
        completedQuestions: 30,
      }),
      makeExtendedBlock({
        id: 'w-exam-1',
        title: 'TYT Branş Denemesi',
        dayOfWeek: 5,
        blockType: 'mock_exam',
        status: 'completed',
        plannedMinutes: 120,
        actualMinutes: 115,
        targetQuestions: 40,
        completedQuestions: 40,
      }),
    ];

    const metrics = computeWeightedWeeklyProgramMetrics({
      weekStartIso: '2026-12-21',
      blocks,
    });

    assert.equal(metrics.weekStartIso, '2026-12-21');
    assert.equal(metrics.weekEndIso, '2026-12-27');
    assert.equal(metrics.byDay.length, 7);
    assert.equal(metrics.totalActiveDaysCount, 3);
    assert.equal(metrics.streakQualifiedDaysCount, 2); // Pazartesi %100, Cuma %100; Salı %60

    // totalWeight = 1.2 + 1.5 + 2.0 = 4.7; earnedWeight = 1.2 + (1.5 * 0.6) + 2.0 = 4.1
    assert.equal(metrics.totalWeight, 4.7);
    assert.equal(metrics.earnedWeight, 4.1);
    assert.equal(metrics.weeklyWeightedCompletionPercent, 87.2);

    assert.equal(metrics.plannedMinutes, 270);
    assert.equal(metrics.actualMinutes, 245);
    assert.equal(metrics.targetQuestions, 90);
    assert.equal(metrics.completedQuestions, 70);
    assert.equal(metrics.targetsGap.remainingMinutes, 25);
    assert.equal(metrics.targetsGap.remainingQuestions, 20);

    assert.equal(metrics.totalsByTaskType.length, 3);
    // plannedMinutes azalan: mock_exam (120) -> study (90) -> question_practice (60)
    assert.equal(metrics.totalsByTaskType[0].taskTypeId, 'mock_exam');
    assert.equal(metrics.totalsByTaskType[0].weightedCompletionPercent, 100);
    assert.equal(metrics.totalsByTaskType[1].taskTypeId, 'study');
    assert.equal(metrics.totalsByTaskType[1].weightedCompletionPercent, 100);
    assert.equal(metrics.totalsByTaskType[2].taskTypeId, 'question_practice');
    assert.equal(metrics.totalsByTaskType[2].weightedCompletionPercent, 60);
  }
);

// ============================================================================
// Grup 4 — Aralıklı Tekrar (1-3-7-14-30 Gün) Yıl Geçişi & İdempotans
// ============================================================================

registerTest(
  '4. Aralıklı Tekrar (1-3-7-14-30 Gün) Yıl Geçişi & İdempotans',
  '2026-12-26 kaynağından 5 tekrar tarihini 4 haftaya doğru dağıtır, 2. çağrıda tam idempotans sağlar ve molayı atlar',
  () => {
    assert.deepEqual([...SPACED_REPETITION_OFFSETS_DAYS], [1, 3, 7, 14, 30]);

    const sourceBlock = makeExtendedBlock({
      id: 'blk-limit-1',
      title: 'Limit ve Süreklilik',
      dayOfWeek: 6, // 2026-12-26 Cumartesi
      blockType: 'study',
      subjectId: 'ayt-mat',
      subjectTitle: 'AYT Matematik',
      topicId: 'limit',
      topicTitle: 'Limit ve Süreklilik',
      bookId: 'book-3d-mat',
      bookTitle: '3D AYT Matematik',
      plannedMinutes: 60,
      lockedByCoach: true,
    });

    const firstRun = buildSpacedRepetitionSchedule({
      sourceWeekStartIso: '2026-12-21',
      sourceBlock,
      actorUid: 'coach-1',
    });

    assert.equal(firstRun.sourceDateIso, '2026-12-26');
    assert.equal(firstRun.skippedOffsets.length, 0);
    assert.equal(firstRun.items.length, 5);

    assert.deepEqual(
      firstRun.items.map((item) => item.targetDateIso),
      ['2026-12-27', '2026-12-29', '2027-01-02', '2027-01-09', '2027-01-25']
    );

    assert.deepEqual(
      Object.keys(firstRun.blocksByWeekStartIso).sort(),
      ['2026-12-21', '2026-12-28', '2027-01-04', '2027-01-25']
    );
    assert.equal(firstRun.blocksByWeekStartIso['2026-12-28'].length, 2);

    // Katalog & kitap bağları, esnek saat ve tekrar özellikleri korunmalı
    const day7Item = firstRun.items[2];
    assert.equal(day7Item.offsetDays, 7);
    assert.equal(day7Item.block.blockType, 'revision');
    assert.equal(day7Item.block.taskTypeId, 'revision');
    assert.equal(day7Item.block.startTime, null);
    assert.equal(day7Item.block.endTime, null);
    assert.equal(day7Item.block.plannedMinutes, 24); // round(60 * 0.4) = 24
    assert.equal(day7Item.block.bookId, 'book-3d-mat');
    assert.equal(day7Item.block.bookTitle, '3D AYT Matematik');
    assert.equal(day7Item.block.spacedRepetitionSourceBlockId, 'blk-limit-1');
    assert.equal(day7Item.block.spacedRepetitionOffsetDays, 7);
    assert.equal(day7Item.block.lockedByCoach, true);

    // 2. çağrı — tam idempotans
    const secondRun = buildSpacedRepetitionSchedule({
      sourceWeekStartIso: '2026-12-21',
      sourceBlock,
      actorUid: 'coach-1',
      existingBlocksByWeekStartIso: firstRun.blocksByWeekStartIso,
    });
    assert.equal(secondRun.items.length, 0);
    assert.deepEqual(secondRun.skippedOffsets, [1, 3, 7, 14, 30]);

    // Mola bloğu için aralıklı tekrar üretilmez
    const breakRun = buildSpacedRepetitionSchedule({
      sourceWeekStartIso: '2026-12-21',
      sourceBlock: makeExtendedBlock({
        id: 'blk-break-sr',
        title: 'Dinlenme Molası',
        dayOfWeek: 6,
        blockType: 'break',
      }),
      actorUid: 'coach-1',
    });
    assert.equal(breakRun.items.length, 0);
    assert.deepEqual(breakRun.blocksByWeekStartIso, {});
  }
);

// ============================================================================
// Grup 5 — Kayıpsız Hafta Kopyalama (buildCopiedWeekBlocks)
// ============================================================================

registerTest(
  '5. Kayıpsız Hafta Kopyalama',
  'replace_planned modunda completed ve awaiting_result bloklarını korur, aralıklı tekrarı hariç tutar ve kendini kopyalamayı engeller',
  () => {
    const sourceBlocks: ExtendedWeeklyProgramBlock[] = [
      makeExtendedBlock({
        id: 'src-1',
        title: 'TYT Türkçe Paragraf',
        dayOfWeek: 1,
        blockType: 'question_practice',
        status: 'planned',
        plannedMinutes: 45,
        targetQuestions: 30,
      }),
      makeExtendedBlock({
        id: 'src-2',
        title: 'AYT Kimya Organik',
        dayOfWeek: 2,
        blockType: 'study',
        status: 'planned',
        plannedMinutes: 60,
      }),
      makeExtendedBlock({
        id: 'src-3-done',
        title: 'AYT Fizik Elektrik',
        dayOfWeek: 3,
        blockType: 'study',
        status: 'completed',
        plannedMinutes: 75,
        actualMinutes: 75,
        completedQuestions: 25,
        studentReflection: 'Çok verimli geçti',
      }),
      makeExtendedBlock({
        id: 'src-4-sr',
        title: 'Limit — 7. Gün Tekrarı',
        dayOfWeek: 4,
        blockType: 'revision',
        status: 'planned',
        plannedMinutes: 25,
        spacedRepetitionSourceBlockId: 'blk-limit-1',
        spacedRepetitionOffsetDays: 7,
      }),
    ];

    const targetExisting: ExtendedWeeklyProgramBlock[] = [
      makeExtendedBlock({
        id: 'tgt-done',
        title: 'Mevcut Tamamlanan Blok',
        dayOfWeek: 1,
        blockType: 'study',
        status: 'completed',
        plannedMinutes: 50,
        actualMinutes: 50,
      }),
      makeExtendedBlock({
        id: 'tgt-awaiting',
        title: 'Sonuç Bekleyen Deneme',
        dayOfWeek: 2,
        blockType: 'mock_exam',
        status: 'awaiting_result',
        plannedMinutes: 165,
        actualMinutes: 165,
        awaitingResultSinceIso: '2026-12-29',
      }),
      makeExtendedBlock({
        id: 'tgt-planned',
        title: 'Silinecek Eski Planlı Blok',
        dayOfWeek: 3,
        blockType: 'study',
        status: 'planned',
        plannedMinutes: 40,
      }),
    ];

    const copied = buildCopiedWeekBlocks({
      sourceWeekStartIso: '2026-12-21',
      targetWeekStartIso: '2026-12-28',
      sourceBlocks,
      targetExistingBlocks: targetExisting,
      mode: 'replace_planned',
      actorUid: 'coach-1',
      includeSpacedRepetitionBlocks: false,
    });

    assert.equal(copied.targetWeekStartIso, '2026-12-28');
    assert.equal(copied.preservedCompletedCount, 2);
    assert.equal(copied.replacedCount, 1);
    assert.equal(copied.copiedCount, 3);
    assert.equal(copied.mergedBlocks.length, 5);

    assert.ok(copied.mergedBlocks.some((b) => b.id === 'tgt-done'));
    assert.ok(copied.mergedBlocks.some((b) => b.id === 'tgt-awaiting'));
    assert.ok(!copied.mergedBlocks.some((b) => b.id === 'tgt-planned'));
    assert.ok(!copied.mergedBlocks.some((b) => b.title.includes('7. Gün Tekrarı')));

    const copiedPhysics = copied.mergedBlocks.find(
      (b) => b.title === 'AYT Fizik Elektrik'
    );
    assert.ok(copiedPhysics);
    assert.equal(copiedPhysics.status, 'planned');
    assert.equal(copiedPhysics.actualMinutes, 0);
    assert.equal(copiedPhysics.completedQuestions, 0);
    assert.equal(copiedPhysics.studentReflection, null);

    // Kendine kopyalama koruması
    const selfCopy = buildCopiedWeekBlocks({
      sourceWeekStartIso: '2026-12-21',
      targetWeekStartIso: '2026-12-21',
      sourceBlocks,
      targetExistingBlocks: sourceBlocks,
      mode: 'merge_append',
      actorUid: 'coach-1',
    });
    assert.equal(selfCopy.copiedCount, 0);
    assert.equal(selfCopy.mergedBlocks.length, sourceBlocks.length);
  }
);

// ============================================================================
// Grup 6 — Tarihler Arası Blok Taşıma (shiftSingleBlockToDate)
// ============================================================================

registerTest(
  '6. Tarihler Arası Blok Taşıma',
  '2026-12-21 haftasındaki bloğu 2027-01-06 Çarşamba tarihine mutasyonsuz taşır',
  () => {
    const original = makeExtendedBlock({
      id: 'blk-move-1',
      title: 'İntegral Konu Tekrarı',
      dayOfWeek: 1,
      blockType: 'study',
      startTime: '14:00',
      endTime: '15:00',
      subtopicIds: ['sub-1', 'sub-2'],
    });

    const moved = shiftSingleBlockToDate({
      block: original,
      targetDateIso: '2027-01-06',
      targetStartTime: '16:30',
      targetEndTime: '17:30',
    });

    assert.equal(moved.targetWeekStartIso, '2027-01-04');
    assert.equal(moved.targetDayOfWeek, 3);
    assert.equal(moved.movedBlock.dayOfWeek, 3);
    assert.equal(moved.movedBlock.startTime, '16:30');
    assert.equal(moved.movedBlock.endTime, '17:30');
    assert.notEqual(moved.movedBlock, original);
    assert.notEqual(moved.movedBlock.subtopicIds, original.subtopicIds);

    // Orijinal nesne mutasyona uğramamış olmalı
    assert.equal(original.dayOfWeek, 1);
    assert.equal(original.startTime, '14:00');
    assert.equal(original.endTime, '15:00');
  }
);

// ============================================================================
// Test Runner
// ============================================================================

function main(): void {
  let passed = 0;
  let failed = 0;

  for (const test of tests) {
    try {
      test.fn();
      passed += 1;
      console.log(`PASS [${test.group}] ${test.name}`);
    } catch (error) {
      failed += 1;
      console.error(`FAIL [${test.group}] ${test.name}`);
      console.error(error);
    }
  }

  console.log(
    `program-advanced-engine.test.ts özeti: ${passed}/${tests.length} başarılı, ${failed} başarısız.`
  );
  if (failed > 0) {
    process.exit(1);
  }
}

main();
