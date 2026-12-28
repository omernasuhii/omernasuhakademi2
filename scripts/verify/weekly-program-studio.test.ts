// FILE: scripts/verify/weekly-program-studio.test.ts
import assert from 'node:assert/strict';
import {
  applyDraftBlockMutation,
  applyOptimisticBlockExecution,
  classifyWeeklyProgramError,
  createEmptyWeeklyProgramDocument,
  dedupeAndSortTemplates,
  normalizeLiveWeeklyProgramSnapshot,
  reconcileServerProgramWithDraft,
  type WeeklyProgramTemplateItem,
} from '../../src/lib/services/weekly-program.service';
import { normalizeProgramBlock, type WeeklyProgramBlock } from '../../src/lib/utils/weekly-program-engine';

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
  overrides: Partial<WeeklyProgramBlock> & { id: string; title: string; dayOfWeek: 1 | 2 | 3 | 4 | 5 | 6 | 7 }
): WeeklyProgramBlock {
  return normalizeProgramBlock({
    createdByUid: 'coach-1',
    blockType: 'study',
    plannedMinutes: 45,
    targetQuestions: 20,
    ...overrides,
  });
}

// ============================================================================
// Grup 1: Boş Hafta & Snapshot Normalizasyonu
// ============================================================================
registerTest(
  '1. Boş Hafta & Snapshot Normalizasyonu',
  'createEmptyWeeklyProgramDocument deterministik ID ve 7 günlük özet üretir; normalizeLiveWeeklyProgramSnapshot isDeleted ve sıralamayı doğru işler',
  () => {
    const empty = createEmptyWeeklyProgramDocument('stu-1', '2026-12-25');
    assert.equal(empty.id, 'wp_stu-1_2026-12-21');
    assert.equal(empty.exists, false);
    assert.equal(empty.blocks.length, 0);
    assert.equal(empty.summary.byDay.length, 7);
    assert.equal(empty.contentHash, null);

    const deletedDoc = normalizeLiveWeeklyProgramSnapshot({
      studentUid: 'stu-1',
      weekStartIso: '2026-12-21',
      rawData: {
        isDeleted: true,
        blocks: [{ id: 'b1', title: 'Silinmiş', dayOfWeek: 1, createdByUid: 'coach-1' }],
      },
    });
    assert.equal(deletedDoc.exists, false);
    assert.equal(deletedDoc.blocks.length, 0);

    const validDoc = normalizeLiveWeeklyProgramSnapshot({
      studentUid: 'stu-1',
      weekStartIso: '2026-12-21',
      rawData: {
        isDeleted: false,
        weekStartIso: '2026-12-21',
        coachWeeklyGoalNote: '  Haftalık deneme hedefi  ',
        lastUpdatedByUid: 'coach-1',
        lastUpdatedByRoleId: 'coach',
        updatedAt: 1_766_500_000_000,
        blocks: [
          { id: 'b-late', title: 'Geometri', dayOfWeek: 1, startTime: '14:00', endTime: '15:00', createdByUid: 'coach-1' },
          { id: 'b-early', title: 'Paragraf', dayOfWeek: 1, startTime: '09:00', endTime: '09:45', createdByUid: 'coach-1' },
        ],
      },
    });
    assert.equal(validDoc.exists, true);
    assert.equal(validDoc.blocks.length, 2);
    assert.equal(validDoc.blocks[0].id, 'b-early');
    assert.equal(validDoc.blocks[1].id, 'b-late');
    assert.equal(validDoc.summary.totalBlocks, 2);
    assert.equal(validDoc.summary.plannedMinutes, 105);
    assert.equal(validDoc.coachWeeklyGoalNote, 'Haftalık deneme hedefi');
    assert.ok(validDoc.contentHash && validDoc.contentHash.length === 64);
  }
);

// ============================================================================
// Grup 2: applyDraftBlockMutation (Add / Update / Delete / Move Day / Reorder Day)
// ============================================================================
registerTest(
  '2. Taslak Mutasyonları & Immutability',
  'add, update, move_day, reorder_day ve delete işlemleri orderIndex 1..N sıkıştırmasını ve immutability garantisini korur',
  () => {
    const initial: WeeklyProgramBlock[] = [];
    const afterAdd1 = applyDraftBlockMutation(initial, {
      type: 'add',
      block: { id: 'blk-a', title: 'TYT Matematik', dayOfWeek: 1, createdByUid: 'coach-1', plannedMinutes: 50 },
    });
    const afterAdd2 = applyDraftBlockMutation(afterAdd1, {
      type: 'add',
      block: { id: 'blk-b', title: 'TYT Türkçe', dayOfWeek: 1, createdByUid: 'coach-1', plannedMinutes: 40 },
    });
    assert.equal(initial.length, 0);
    assert.equal(afterAdd1.length, 1);
    assert.equal(afterAdd2.length, 2);
    assert.deepEqual(afterAdd2.map((b) => [b.id, b.orderIndex]), [['blk-a', 1], ['blk-b', 2]]);

    // Update
    const afterUpdate = applyDraftBlockMutation(afterAdd2, {
      type: 'update',
      blockId: 'blk-a',
      patch: { title: 'TYT Mat Problemler', plannedMinutes: 60 },
    });
    assert.equal(afterAdd2[0].title, 'TYT Matematik');
    assert.equal(afterUpdate.find((b) => b.id === 'blk-a')?.title, 'TYT Mat Problemler');
    assert.equal(afterUpdate.find((b) => b.id === 'blk-a')?.plannedMinutes, 60);

    // Move blk-a Pazartesi -> Çarşamba (day 3)
    const afterMove = applyDraftBlockMutation(afterUpdate, {
      type: 'move_day',
      blockId: 'blk-a',
      targetDayOfWeek: 3,
      targetStartTime: null,
    });
    const monBlocks = afterMove.filter((b) => b.dayOfWeek === 1);
    const wedBlocks = afterMove.filter((b) => b.dayOfWeek === 3);
    assert.deepEqual(monBlocks.map((b) => [b.id, b.orderIndex]), [['blk-b', 1]]);
    assert.deepEqual(wedBlocks.map((b) => [b.id, b.orderIndex]), [['blk-a', 1]]);

    // Çarşambaya 2. blok ekle ve ters sırala
    const withSecondWed = applyDraftBlockMutation(afterMove, {
      type: 'add',
      block: { id: 'blk-c', title: 'AYT Fizik', dayOfWeek: 3, createdByUid: 'coach-1', plannedMinutes: 45 },
    });
    const afterReorder = applyDraftBlockMutation(withSecondWed, {
      type: 'reorder_day',
      dayOfWeek: 3,
      orderedBlockIds: ['blk-c', 'blk-a'],
    });
    const wedReordered = afterReorder.filter((b) => b.dayOfWeek === 3);
    assert.deepEqual(wedReordered.map((b) => [b.id, b.orderIndex]), [['blk-c', 1], ['blk-a', 2]]);

    // Silme + orderIndex sıkıştırma
    const afterDelete = applyDraftBlockMutation(afterReorder, { type: 'delete', blockId: 'blk-c' });
    const wedAfterDelete = afterDelete.filter((b) => b.dayOfWeek === 3);
    assert.deepEqual(wedAfterDelete.map((b) => [b.id, b.orderIndex]), [['blk-a', 1]]);
    assert.equal(afterReorder.length, 3);
    assert.equal(afterDelete.length, 2);
  }
);

// ============================================================================
// Grup 3: applyOptimisticBlockExecution Plan Koruma Testi
// ============================================================================
registerTest(
  '3. İyimser Yürütme Plan Koruması',
  'yalnızca yürütme alanlarını günceller; lockedByCoach, coachNote, plannedMinutes, targetQuestions, title ve dayOfWeek alanlarını birebir korur',
  () => {
    const lockedBlock = makeBlock({
      id: 'blk-locked',
      title: 'AYT Türev Soru Çözümü',
      dayOfWeek: 2,
      startTime: '16:00',
      endTime: '17:00',
      plannedMinutes: 60,
      targetQuestions: 40,
      lockedByCoach: true,
      coachNote: 'Mutlaka çöz',
      status: 'planned',
    });
    const untouchedBlock = makeBlock({
      id: 'blk-other',
      title: 'Kimya Tekrar',
      dayOfWeek: 4,
      plannedMinutes: 30,
      targetQuestions: 15,
    });
    const original = [lockedBlock, untouchedBlock];

    const updated = applyOptimisticBlockExecution(original, {
      blockId: 'blk-locked',
      status: 'partial',
      actualMinutes: 30,
      completedQuestions: 20,
      correctCount: 17,
      wrongCount: 2,
      blankCount: 1,
      studentReflection: 'İyi gitti',
    });

    const target = updated.find((b) => b.id === 'blk-locked')!;
    assert.equal(target.status, 'partial');
    assert.equal(target.actualMinutes, 30);
    assert.equal(target.completedQuestions, 20);
    assert.equal(target.correctCount, 17);
    assert.equal(target.wrongCount, 2);
    assert.equal(target.blankCount, 1);
    assert.equal(target.studentReflection, 'İyi gitti');

    // Plan ve kilit alanları birebir korunmalı
    assert.equal(target.lockedByCoach, true);
    assert.equal(target.coachNote, 'Mutlaka çöz');
    assert.equal(target.plannedMinutes, 60);
    assert.equal(target.targetQuestions, 40);
    assert.equal(target.title, 'AYT Türev Soru Çözümü');
    assert.equal(target.dayOfWeek, 2);
    assert.equal(target.startTime, '16:00');
    assert.equal(target.endTime, '17:00');

    // Orijinal dizi değişmemiş olmalı
    assert.equal(original[0].status, 'planned');
    assert.equal(original[0].actualMinutes, 0);
    assert.deepEqual(updated[1], untouchedBlock);
  }
);

// ============================================================================
// Grup 4: reconcileServerProgramWithDraft Eşzamanlı Düzenleme Koruması
// ============================================================================
registerTest(
  '4. Eşzamanlı Düzenleme Uzlaştırması',
  'taslak yokken sync_live, aynı hash varken noop, farklı hash varken mark_external_conflict döndürür',
  () => {
    assert.equal(
      reconcileServerProgramWithDraft({
        hasUnsavedChanges: false,
        baseContentHash: 'hash-v1',
        incomingServerHash: 'hash-v2',
      }),
      'sync_live'
    );
    assert.equal(
      reconcileServerProgramWithDraft({
        hasUnsavedChanges: true,
        baseContentHash: 'hash-v1',
        incomingServerHash: 'hash-v1',
      }),
      'noop'
    );
    assert.equal(
      reconcileServerProgramWithDraft({
        hasUnsavedChanges: true,
        baseContentHash: 'hash-v1',
        incomingServerHash: 'hash-v2',
      }),
      'mark_external_conflict'
    );
  }
);

// ============================================================================
// Grup 5: dedupeAndSortTemplates & classifyWeeklyProgramError
// ============================================================================
registerTest(
  '5. Şablon Tekilleştirme & Hata Sınıflandırma',
  '3 kovadan gelen mükerrer şablonları tekilleştirip updatedAtMs azalan sıralar ve hata kodlarını doğru eşler',
  () => {
    const mkTpl = (id: string, title: string, updatedAtMs: number): WeeklyProgramTemplateItem => ({
      id, title, description: null, scope: 'personal', ownerUid: 'coach-1', orgId: null,
      examCategory: 'YKS', trackId: 'SAY', tags: [], blocks: [],
      totalPlannedMinutes: 0, totalTargetQuestions: 0, updatedAtMs,
    });

    const sorted = dedupeAndSortTemplates([
      [mkTpl('t1', 'Eski Şablon', 1000), mkTpl('t2', 'Çalışma B', 3000)],
      [mkTpl('t1', 'Güncel Şablon', 5000), mkTpl('t3', 'Çalışma A', 3000)],
      [mkTpl('t2', 'Çalışma B', 2000)],
    ]);
    assert.equal(sorted.length, 3);
    assert.deepEqual(sorted.map((t) => [t.id, t.title, t.updatedAtMs]), [
      ['t1', 'Güncel Şablon', 5000],
      ['t3', 'Çalışma A', 3000],
      ['t2', 'Çalışma B', 3000],
    ]);

    assert.equal(classifyWeeklyProgramError(new Error('WEEKLY_PROGRAM_CONCURRENT_MODIFICATION')).code, 'CONCURRENT_MODIFICATION');
    assert.equal(classifyWeeklyProgramError(new Error('COACH_LOCKED_BLOCK_MODIFICATION_FORBIDDEN')).code, 'COACH_LOCKED_FORBIDDEN');
    assert.equal(classifyWeeklyProgramError(new Error('PARENT_READ_ONLY')).code, 'PARENT_READ_ONLY');
    assert.equal(classifyWeeklyProgramError(new Error('TUTOR_PRIVATE_LESSON_ONLY')).code, 'TUTOR_PRIVATE_LESSON_ONLY');
    assert.equal(classifyWeeklyProgramError({ code: 'permission-denied', message: 'Denied' }).code, 'ACCESS_DENIED');
    assert.equal(classifyWeeklyProgramError({ code: 'not-found', message: 'Missing' }).code, 'NOT_FOUND');
    assert.equal(classifyWeeklyProgramError(new Error('UNEXPECTED_NET_ERR')).code, 'UNKNOWN');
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
    } catch (err) {
      failed += 1;
      console.error(`FAIL [${tc.group}] ${tc.name}:`, err);
    }
  }
  console.log(`\nweekly-program-studio.test.ts özeti: ${passed}/${tests.length} başarılı, ${failed} başarısız.`);
  process.exit(failed > 0 ? 1 : 0);
}

runAll();

