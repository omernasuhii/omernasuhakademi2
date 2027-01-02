// FILE: scripts/verify/weekly-program-engine.test.ts
import assert from 'node:assert/strict';
import {
  buildWeeklyProgramDocId,
  detectDayTimeConflicts,
  formatMinutesToClockTime,
  getDayOfWeekFromIsoDate,
  isValidIsoDateString,
  parseClockTimeToMinutes,
  resolveBlockTimeRange,
  resolveIstanbulWeekDescriptor,
  shiftIstanbulWeek,
} from '../../src/lib/utils/weekly-program-calendar';
import {
  applyTemplateToWeek,
  buildCarryOverBlocksForNextWeek,
  canActorEditOrDeleteBlock,
  computeWeeklyProgramContentHash,
  computeWeeklyProgramSummary,
  normalizeProgramBlock,
  resolveWeeklyProgramPermissions,
  sortDayProgramBlocks,
  type WeeklyProgramBlock,
  type WeeklyProgramTemplateBlock,
} from '../../src/lib/utils/weekly-program-engine';

interface TestCase {
  group: string;
  name: string;
  fn: () => void;
}

const tests: TestCase[] = [];

function registerTest(group: string, name: string, fn: () => void): void {
  tests.push({ group, name, fn });
}

function makeBlock(
  overrides: Partial<WeeklyProgramBlock> & Pick<WeeklyProgramBlock, 'title' | 'dayOfWeek'>
): WeeklyProgramBlock {
  return normalizeProgramBlock({
    createdByUid: 'coach-1',
    ...overrides,
  });
}

// ============================================================================
// Grup 1 — İstanbul Pazartesi Haftası & Yıl Geçişi
// ============================================================================

registerTest(
  '1. İstanbul Pazartesi Haftası & Yıl Geçişi',
  'Pazar gününü doğru Pazartesiye hizalar, ISO-8601 W52/W53/W01 yıl geçişini ve doküman ID üretimini doğrular',
  () => {
    assert.equal(isValidIsoDateString('2026-02-28'), true);
    assert.equal(isValidIsoDateString('2026-02-30'), false);
    assert.equal(getDayOfWeekFromIsoDate('2026-12-27'), 7);
    assert.equal(getDayOfWeekFromIsoDate('2026-12-21'), 1);

    const w52 = resolveIstanbulWeekDescriptor('2026-12-27');
    assert.equal(w52.weekStartIso, '2026-12-21');
    assert.equal(w52.weekEndIso, '2026-12-27');
    assert.equal(w52.isoWeekKey, '2026-W52');
    assert.equal(w52.days.length, 7);
    assert.equal(w52.days[0].dayOfWeek, 1);
    assert.equal(w52.days[0].dateIso, '2026-12-21');
    assert.equal(w52.days[6].dayOfWeek, 7);
    assert.equal(w52.days[6].dateIso, '2026-12-27');

    const w53 = shiftIstanbulWeek('2026-12-21', 1);
    assert.equal(w53.weekStartIso, '2026-12-28');
    assert.equal(w53.weekEndIso, '2027-01-03');
    assert.equal(w53.isoWeekKey, '2026-W53');

    const w01 = shiftIstanbulWeek('2026-12-28', 1);
    assert.equal(w01.weekStartIso, '2027-01-04');
    assert.equal(w01.weekEndIso, '2027-01-10');
    assert.equal(w01.isoWeekKey, '2027-W01');

    assert.equal(buildWeeklyProgramDocId('stu-1', '2026-12-25'), 'stu-1_2026-12-25');
  }
);

// ============================================================================
// Grup 2 — Saat Ayrıştırma & Çakışma Tespiti
// ============================================================================

registerTest(
  '2. Saat Ayrıştırma & Çakışma Tespiti',
  'bitişik blokları çakışma saymaz, örtüşen dakikayı hesaplar, farklı gün/esnek blokları dışlar ve geçersiz saati reddeder',
  () => {
    assert.equal(parseClockTimeToMinutes('09:30'), 570);
    assert.equal(parseClockTimeToMinutes('25:99'), null);
    assert.equal(parseClockTimeToMinutes('9:30'), null);
    assert.equal(formatMinutesToClockTime(570), '09:30');
    assert.equal(formatMinutesToClockTime(2000), '23:59');
    assert.equal(formatMinutesToClockTime(-10), '00:00');

    const derived = resolveBlockTimeRange({ startTime: '09:00', endTime: null, durationMinutes: 75 });
    assert.deepEqual(derived, { startMinute: 540, endMinute: 615, durationMinutes: 75 });
    assert.equal(resolveBlockTimeRange({ startTime: null, endTime: '11:00', durationMinutes: 60 }), null);

    // Bitişik bloklar (09:00–10:00 ve 10:00–11:00) → 0 çakışma
    const adjacent = detectDayTimeConflicts([
      { id: 'a', dayOfWeek: 1, startTime: '09:00', endTime: '10:00' },
      { id: 'b', dayOfWeek: 1, startTime: '10:00', endTime: '11:00' },
    ]);
    assert.equal(adjacent.length, 0);

    // Örtüşen bloklar (09:30–11:00 ve 10:15–11:30) → 1 çakışma (45 dk)
    const overlapping = detectDayTimeConflicts([
      { id: 'b1', dayOfWeek: 2, startTime: '09:30', endTime: '11:00' },
      { id: 'b2', dayOfWeek: 2, startTime: '10:15', endTime: '11:30' },
      { id: 'other-day', dayOfWeek: 3, startTime: '10:00', endTime: '11:00' },
      { id: 'flex', dayOfWeek: 2, startTime: null, endTime: null, durationMinutes: 60 },
    ]);
    assert.equal(overlapping.length, 1);
    assert.equal(overlapping[0].dayOfWeek, 2);
    assert.equal(overlapping[0].blockIdA, 'b1');
    assert.equal(overlapping[0].blockIdB, 'b2');
    assert.equal(overlapping[0].overlapStartMinute, 615);
    assert.equal(overlapping[0].overlapEndMinute, 660);
    assert.equal(overlapping[0].overlapMinutes, 45);
  }
);

// ============================================================================
// Grup 3 — Haftalık & Ders Bazlı KPI Özeti
// ============================================================================

registerTest(
  '3. Haftalık & Ders Bazlı KPI Özeti',
  'mola bloğunu KPI dışında tutar, blok tamamlama yüzdesini, gecikmiş blokları ve ders dağılımını doğru hesaplar',
  () => {
    const blocks: WeeklyProgramBlock[] = [
      makeBlock({
        id: 'm1',
        dayOfWeek: 1, // 2026-12-21
        subjectId: 'sub_mat',
        subjectTitle: 'Matematik',
        title: 'TYT Problem Tekrarı',
        startTime: '09:00',
        endTime: '10:30',
        plannedMinutes: 90,
        actualMinutes: 90,
        targetQuestions: 40,
        completedQuestions: 40,
        status: 'completed',
      }),
      makeBlock({
        id: 'm2',
        dayOfWeek: 2, // 2026-12-22
        subjectId: 'sub_mat',
        subjectTitle: 'Matematik',
        title: 'Fonksiyonlar Soru Çözümü',
        startTime: '14:00',
        endTime: '15:00',
        plannedMinutes: 60,
        actualMinutes: 60,
        targetQuestions: 30,
        completedQuestions: 30,
        status: 'completed',
      }),
      makeBlock({
        id: 'f1',
        dayOfWeek: 3, // 2026-12-23 (< today 2026-12-24 → overdue)
        subjectId: 'sub_fiz',
        subjectTitle: 'Fizik',
        title: 'Vektörler',
        startTime: '11:00',
        endTime: '12:00',
        plannedMinutes: 60,
        actualMinutes: 30,
        targetQuestions: 20,
        completedQuestions: 10,
        status: 'partial',
      }),
      makeBlock({
        id: 't1',
        dayOfWeek: 2, // 2026-12-22 (< today 2026-12-24 → overdue)
        subjectId: 'sub_tur',
        subjectTitle: 'Türkçe',
        title: 'Paragraf Denemesi',
        startTime: null,
        endTime: null,
        plannedMinutes: 45,
        actualMinutes: 0,
        targetQuestions: 40,
        completedQuestions: 0,
        status: 'planned',
      }),
      makeBlock({
        id: 'brk1',
        dayOfWeek: 1,
        blockType: 'break',
        title: 'Öğle Molası',
        startTime: '12:00',
        endTime: '12:30',
        plannedMinutes: 30,
        status: 'planned',
      }),
    ];

    const summary = computeWeeklyProgramSummary({
      weekStartIso: '2026-12-21',
      blocks,
      todayIstanbulIso: '2026-12-24',
    });

    assert.equal(summary.totalBlocks, 4);
    assert.equal(summary.breakBlocksCount, 1);
    assert.equal(summary.completedBlocks, 2);
    assert.equal(summary.partialBlocks, 1);
    assert.equal(summary.plannedBlocks, 1);
    assert.equal(summary.blockCompletionPercent, 63); // (2 + 0.5) / 4 = 62.5 → 63
    assert.equal(summary.plannedMinutes, 255);
    assert.equal(summary.actualMinutes, 180);
    assert.equal(summary.overdueUnfinishedBlocks, 2); // f1 (Dec 23) + t1 (Dec 22)
    assert.equal(summary.byDay.length, 7);
    assert.equal(summary.bySubject.length, 3);
    // plannedMinutes azalan: Matematik (150), Fizik (60), Türkçe (45)
    assert.equal(summary.bySubject[0].subjectKey, 'sub_mat');
    assert.equal(summary.bySubject[0].plannedMinutes, 150);
    assert.equal(summary.bySubject[1].subjectKey, 'sub_fiz');
    assert.equal(summary.bySubject[2].subjectKey, 'sub_tur');

    // Sıralama ve SHA-256 içerik hash kararlılığı
    const sorted = sortDayProgramBlocks(blocks);
    assert.equal(sorted[0].id, 'm1');
    const hashA = computeWeeklyProgramContentHash('2026-12-21', blocks);
    const hashB = computeWeeklyProgramContentHash('2026-12-21', [...blocks].reverse());
    const hashOtherWindow = computeWeeklyProgramContentHash('2026-12-25', blocks);
    assert.equal(hashA, hashB);
    assert.notEqual(hashA, hashOtherWindow);
    assert.equal(hashA.length, 64);
  }
);

// ============================================================================
// Grup 4 — İdempotent Hafta Devretme
// ============================================================================

registerTest(
  '4. İdempotent Hafta Devretme',
  'completed ve break bloklarını atlar, partial bloğun kalan hedefini hesaplar ve 2. çağrıda mükerrer oluşturmaz',
  () => {
    const sourceBlocks: WeeklyProgramBlock[] = [
      makeBlock({
        id: 'src_done',
        dayOfWeek: 1,
        title: 'Tamamlanan Ders',
        plannedMinutes: 60,
        actualMinutes: 60,
        targetQuestions: 30,
        completedQuestions: 30,
        status: 'completed',
      }),
      makeBlock({
        id: 'src_partial',
        dayOfWeek: 3,
        title: 'AYT Türev Soru Çözümü',
        startTime: '15:00',
        endTime: '16:00',
        plannedMinutes: 60,
        actualMinutes: 25,
        targetQuestions: 40,
        completedQuestions: 15,
        status: 'partial',
      }),
      makeBlock({
        id: 'src_missed',
        dayOfWeek: 5,
        title: 'Kimya Tekrarı',
        plannedMinutes: 50,
        actualMinutes: 0,
        targetQuestions: 25,
        completedQuestions: 0,
        status: 'missed',
      }),
      makeBlock({
        id: 'src_break',
        dayOfWeek: 5,
        blockType: 'break',
        title: 'Dinlenme',
        plannedMinutes: 20,
        status: 'planned',
      }),
    ];

    const firstRun = buildCarryOverBlocksForNextWeek({
      sourceWeekStartIso: '2026-12-21',
      sourceBlocks,
      actorUid: 'coach-1',
    });

    assert.equal(firstRun.targetWeekStartIso, '2026-12-28');
    assert.equal(firstRun.createdBlocks.length, 2);
    assert.deepEqual(firstRun.skippedAlreadyCarriedIds, []);
    assert.deepEqual(firstRun.markedSourceBlockIds, ['src_partial', 'src_missed']);

    const carriedPartial = firstRun.createdBlocks.find((b) => b.carriedFromBlockId === 'src_partial');
    assert.ok(carriedPartial);
    assert.equal(carriedPartial.targetQuestions, 25); // 40 - 15
    assert.equal(carriedPartial.plannedMinutes, 35); // 60 - 25
    assert.equal(carriedPartial.actualMinutes, 0);
    assert.equal(carriedPartial.completedQuestions, 0);
    assert.equal(carriedPartial.status, 'planned');
    assert.equal(carriedPartial.origin, 'carry_over');
    assert.equal(carriedPartial.carriedFromWeekStartIso, '2026-12-21');

    // Aynı işlem 2. kez çağrıldığında tam idempotans
    const secondRun = buildCarryOverBlocksForNextWeek({
      sourceWeekStartIso: '2026-12-21',
      sourceBlocks,
      targetWeekExistingBlocks: firstRun.createdBlocks,
      actorUid: 'coach-1',
    });

    assert.equal(secondRun.createdBlocks.length, 0);
    assert.equal(secondRun.skippedAlreadyCarriedIds.length, 2);
    assert.deepEqual(secondRun.markedSourceBlockIds, []);
  }
);

// ============================================================================
// Grup 5 — Kayıpsız Şablon Uygulama
// ============================================================================

registerTest(
  '5. Kayıpsız Şablon Uygulama',
  'replace_planned modunda tamamlanan öğrenci bloğunu korur, yalnızca planlı blokları değiştirir',
  () => {
    const existingBlocks: WeeklyProgramBlock[] = [
      makeBlock({ id: 'ex_done', dayOfWeek: 1, title: 'Bitmiş Blok', status: 'completed', plannedMinutes: 60, actualMinutes: 60 }),
      makeBlock({ id: 'ex_plan1', dayOfWeek: 2, title: 'Eski Plan 1', status: 'planned', plannedMinutes: 45 }),
      makeBlock({ id: 'ex_plan2', dayOfWeek: 3, title: 'Eski Plan 2', status: 'planned', plannedMinutes: 45 }),
    ];

    const templateBlocks: WeeklyProgramTemplateBlock[] = [
      {
        id: 'tpl_1', dayOfWeek: 1, orderIndex: 0, blockType: 'study', title: 'Şablon Matematik',
        levelId: 'lvl_tyt', subjectId: 'sub_mat', subjectTitle: 'Matematik', topicId: null, topicTitle: null,
        subtopicIds: [], resourceId: null, resourceTitle: null, startTime: '09:00', endTime: '10:00',
        plannedMinutes: 60, targetQuestions: 30, lockedByCoach: true, coachNote: 'Öncelikli',
      },
      {
        id: 'tpl_2', dayOfWeek: 2, orderIndex: 0, blockType: 'question_practice', title: 'Şablon Fizik',
        levelId: 'lvl_ayt', subjectId: 'sub_fiz', subjectTitle: 'Fizik', topicId: null, topicTitle: null,
        subtopicIds: [], resourceId: null, resourceTitle: null, startTime: '14:00', endTime: '15:00',
        plannedMinutes: 60, targetQuestions: 25, lockedByCoach: false, coachNote: null,
      },
      {
        id: 'tpl_3', dayOfWeek: 4, orderIndex: 0, blockType: 'revision', title: 'Şablon Genel Tekrar',
        levelId: null, subjectId: null, subjectTitle: null, topicId: null, topicTitle: null,
        subtopicIds: [], resourceId: null, resourceTitle: null, startTime: null, endTime: null,
        plannedMinutes: 45, targetQuestions: 0, lockedByCoach: false, coachNote: null,
      },
    ];

    const applied = applyTemplateToWeek({
      targetWeekStartIso: '2026-12-21',
      templateBlocks,
      existingBlocks,
      mode: 'replace_planned',
      actorUid: 'coach-1',
    });

    assert.equal(applied.preservedCompletedCount, 1);
    assert.equal(applied.replacedCount, 2);
    assert.equal(applied.addedCount, 3);
    assert.equal(applied.mergedBlocks.length, 4);
    assert.ok(applied.mergedBlocks.some((b) => b.id === 'ex_done' && b.status === 'completed'));
    assert.ok(!applied.mergedBlocks.some((b) => b.id === 'ex_plan1' || b.id === 'ex_plan2'));
  }
);

// ============================================================================
// Grup 6 — 5-Rol Yetki Matrisi & lockedByCoach Koruması
// ============================================================================

registerTest(
  '6. 5-Rol Yetki Matrisi & lockedByCoach Koruması',
  'veli salt-okunur, öğrenci kilitli blok koruması, bağlı/bağsız koç ve özel ders hocası sınırlarını doğrular',
  () => {
    const parentPerms = resolveWeeklyProgramPermissions({
      actorRoleId: 'parent',
      actorUid: 'parent-1',
      targetStudentUid: 'stu-1',
      hasApprovedParentLink: true,
    });
    assert.equal(parentPerms.canView, true);
    assert.equal(parentPerms.isReadOnly, true);
    assert.equal(parentPerms.canManagePlan, false);
    assert.equal(parentPerms.canLogExecution, false);

    const studentPerms = resolveWeeklyProgramPermissions({
      actorRoleId: 'student',
      actorUid: 'stu-1',
      targetStudentUid: 'stu-1',
    });
    assert.equal(studentPerms.canView, true);
    assert.equal(studentPerms.canLogExecution, true);
    assert.equal(studentPerms.canManagePlan, true);
    assert.equal(studentPerms.canLockBlocks, false);
    assert.equal(
      canActorEditOrDeleteBlock({
        permissions: studentPerms,
        actorRoleId: 'student',
        actorUid: 'stu-1',
        block: { blockType: 'study', lockedByCoach: true, createdByUid: 'coach-1' },
      }),
      false
    );
    assert.equal(
      canActorEditOrDeleteBlock({
        permissions: studentPerms,
        actorRoleId: 'student',
        actorUid: 'stu-1',
        block: { blockType: 'study', lockedByCoach: false, createdByUid: 'stu-1' },
      }),
      true
    );

    const linkedCoachPerms = resolveWeeklyProgramPermissions({
      actorRoleId: 'coach',
      actorUid: 'coach-1',
      targetStudentUid: 'stu-1',
      hasActiveCoachLink: true,
    });
    assert.equal(linkedCoachPerms.canView, true);
    assert.equal(linkedCoachPerms.canLockBlocks, true);
    assert.equal(linkedCoachPerms.canManagePlan, true);
    assert.equal(linkedCoachPerms.canWriteCoachNotes, true);

    const unlinkedCoachPerms = resolveWeeklyProgramPermissions({
      actorRoleId: 'coach',
      actorUid: 'coach-2',
      targetStudentUid: 'stu-1',
      hasActiveCoachLink: false,
    });
    assert.equal(unlinkedCoachPerms.canView, false);
    assert.equal(unlinkedCoachPerms.isReadOnly, true);

    const tutorPerms = resolveWeeklyProgramPermissions({
      actorRoleId: 'private_tutor',
      actorUid: 'tutor-1',
      targetStudentUid: 'stu-1',
      hasActiveTutorLink: true,
    });
    assert.equal(tutorPerms.canView, true);
    assert.equal(tutorPerms.canManagePlan, false);
    assert.equal(tutorPerms.canManageOwnPrivateLessonsOnly, true);
    assert.equal(
      canActorEditOrDeleteBlock({
        permissions: tutorPerms,
        actorRoleId: 'private_tutor',
        actorUid: 'tutor-1',
        block: { blockType: 'private_lesson', lockedByCoach: false, createdByUid: 'tutor-1' },
      }),
      true
    );
    assert.equal(
      canActorEditOrDeleteBlock({
        permissions: tutorPerms,
        actorRoleId: 'private_tutor',
        actorUid: 'tutor-1',
        block: { blockType: 'study', lockedByCoach: false, createdByUid: 'coach-1' },
      }),
      false
    );
  }
);

function runAll(): void {
  let passed = 0;
  let failed = 0;
  for (const tc of tests) {
    try {
      tc.fn();
      passed += 1;
      console.log(`PASS [${tc.group}] ${tc.name}`);
    } catch (error) {
      failed += 1;
      console.error(`FAIL [${tc.group}] ${tc.name}`);
      console.error(error);
    }
  }
  console.log(`\nweekly-program-engine.test.ts özeti: ${passed}/${tests.length} başarılı, ${failed} başarısız.`);
  if (failed > 0) process.exit(1);
}

runAll();
