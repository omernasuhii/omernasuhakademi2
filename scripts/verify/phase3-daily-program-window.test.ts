// FILE: scripts/verify/phase3-daily-program-window.test.ts
import assert from 'node:assert/strict';
import {
  buildDailyProgramDocId,
  getDayOfWeekFromIsoDate,
  resolveRollingWindowDescriptor,
  shiftRollingWindow,
} from '../../src/lib/utils/weekly-program-calendar';
import {
  buildCarryOverBlocksForNextWeek,
  computeWeeklyProgramSummary,
  normalizeProgramBlock,
} from '../../src/lib/utils/weekly-program-engine';
import { normalizeIsbn } from '../../src/lib/services/resources-catalog.service';

let passed = 0;

function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log('Phase 3 — Rolling daily_programs & ISBN Verification');

test('resolveRollingWindowDescriptor starts on any weekday without snapping to Monday (year boundary)', () => {
  // 2026-12-30 is Wednesday (ISO day 3)
  const win = resolveRollingWindowDescriptor('2026-12-30');
  assert.equal(win.weekStartIso, '2026-12-30');
  assert.equal(win.weekEndIso, '2027-01-05');
  assert.equal(win.days.length, 7);
  assert.equal(win.days[0].dayOfWeek, 1);
  assert.equal(win.days[0].dateIso, '2026-12-30');
  assert.equal(getDayOfWeekFromIsoDate(win.days[0].dateIso), 3); // Çarşamba
  assert.equal(win.days[2].dateIso, '2027-01-01');
  assert.equal(getDayOfWeekFromIsoDate(win.days[2].dateIso), 5); // Cuma
  assert.equal(win.days[6].dayOfWeek, 7);
  assert.equal(win.days[6].dateIso, '2027-01-05');
  assert.equal(getDayOfWeekFromIsoDate(win.days[6].dateIso), 2); // Salı
});

test('shiftRollingWindow shifts by ±1 and ±7 days without snapping to Monday', () => {
  const prev1 = shiftRollingWindow('2026-12-30', -1);
  assert.equal(prev1.weekStartIso, '2026-12-29');
  assert.equal(prev1.weekEndIso, '2027-01-04');

  const next1 = shiftRollingWindow('2026-12-30', 1);
  assert.equal(next1.weekStartIso, '2026-12-31');
  assert.equal(next1.weekEndIso, '2027-01-06');

  const next7 = shiftRollingWindow('2026-12-30', 7);
  assert.equal(next7.weekStartIso, '2027-01-06');
  assert.equal(next7.weekEndIso, '2027-01-12');
});

test('buildDailyProgramDocId produces deterministic {studentId}_{YYYY-MM-DD}', () => {
  assert.equal(buildDailyProgramDocId('stu_abc123', '2026-12-30'), 'stu_abc123_2026-12-30');
  assert.equal(buildDailyProgramDocId('  stu_abc123  ', '2027-01-02'), 'stu_abc123_2027-01-02');
});

test('computeWeeklyProgramSummary preserves rolling window start and computes slot dates accurately', () => {
  const block1 = normalizeProgramBlock({
    id: 'blk_1',
    title: 'TYT Matematik Deneme',
    dayOfWeek: 1,
    blockType: 'mock_exam',
    plannedMinutes: 120,
    actualMinutes: 120,
    status: 'completed',
    createdByUid: 'coach_1',
  });
  const block2 = normalizeProgramBlock({
    id: 'blk_2',
    title: 'Paragraf Soru Çözümü',
    dayOfWeek: 3,
    blockType: 'question_practice',
    plannedMinutes: 45,
    targetQuestions: 40,
    completedQuestions: 20,
    status: 'partial',
    createdByUid: 'coach_1',
  });

  const summary = computeWeeklyProgramSummary({
    weekStartIso: '2026-12-30',
    blocks: [block1, block2],
    todayIstanbulIso: '2027-01-02',
  });

  assert.equal(summary.weekStartIso, '2026-12-30');
  assert.equal(summary.weekEndIso, '2027-01-05');
  assert.equal(summary.byDay[0].dateIso, '2026-12-30');
  assert.equal(summary.byDay[2].dateIso, '2027-01-01');
  assert.equal(summary.completedBlocks, 1);
  assert.equal(summary.partialBlocks, 1);
  assert.equal(summary.overdueUnfinishedBlocks, 1); // 2027-01-01 < 2027-01-02
});

test('buildCarryOverBlocksForNextWeek shifts rolling window by +7 days (not Monday-snapped)', () => {
  const pending = normalizeProgramBlock({
    id: 'blk_pending',
    title: 'Türev Tekrarı',
    dayOfWeek: 2,
    blockType: 'revision',
    plannedMinutes: 60,
    status: 'planned',
    createdByUid: 'coach_1',
  });

  const res = buildCarryOverBlocksForNextWeek({
    sourceWeekStartIso: '2026-12-30',
    sourceBlocks: [pending],
    actorUid: 'coach_1',
  });

  assert.equal(res.targetWeekStartIso, '2027-01-06');
  assert.equal(res.createdBlocks.length, 1);
  assert.equal(res.createdBlocks[0].carriedFromWeekStartIso, '2026-12-30');
  assert.equal(res.createdBlocks[0].dayOfWeek, 2);
});

test('normalizeIsbn strips hyphens and spaces cleanly for ISBN-10 and ISBN-13', () => {
  assert.equal(normalizeIsbn('978-605-123-456-7'), '9786051234567');
  assert.equal(normalizeIsbn('0-306-40615-2'), '0306406152');
  assert.equal(normalizeIsbn('  978 605 000 111 2 '), '9786050001112');
});

console.log(`All ${passed} Phase 3 assertions passed.`);
