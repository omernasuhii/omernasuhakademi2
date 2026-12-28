// FILE: scripts/verify/nightly-streak-rules.test.ts
import assert from 'node:assert/strict';
import {
  computeCalendarDaysBetweenIso,
  evaluateStudentNightlyStreak,
  findOverdueUnpenalizedExamBlocks,
  MAX_STREAK_FREEZE_COUNT,
  NIGHTLY_STREAK_THRESHOLD_PERCENT,
  normalizeStudentStreakState,
  OVERDUE_EXAM_PENALTY_DAYS,
  STREAK_FREEZE_EARN_INTERVAL_DAYS,
  type ExamAwaitingCandidate,
  type StudentStreakState,
} from '../../functions/src/program/nightly-streak-rules';

interface TestCase {
  group: string;
  name: string;
  fn: () => void;
}

const tests: TestCase[] = [];

function registerTest(group: string, name: string, fn: () => void): void {
  tests.push({ group, name, fn });
}

function makeState(overrides: Partial<StudentStreakState> = {}): StudentStreakState {
  return {
    currentStreak: 0,
    longestStreak: 0,
    streakFreezeCount: 0,
    lastEvaluatedDateIso: null,
    lastOutcome: null,
    lastWeightedPercent: 0,
    totalExamPenalties: 0,
    ...overrides,
  };
}

// ============================================================================
// Test 1 — Günlük İdempotans
// ============================================================================
registerTest(
  '1. Günlük İdempotans',
  'aynı gün ikinci kez değerlendirildiğinde shouldPersist false, already_evaluated döner ve seri değişmez',
  () => {
    const prev = makeState({
      currentStreak: 6,
      longestStreak: 10,
      streakFreezeCount: 1,
      lastEvaluatedDateIso: '2026-12-28',
      lastOutcome: 'streak_incremented',
      lastWeightedPercent: 92,
    });

    const result = evaluateStudentNightlyStreak({
      todayIstanbulIso: '2026-12-28',
      previousState: prev,
      hasActiveTasksToday: true,
      weightedCompletionPercentToday: 100,
      overdueUnpenalizedExams: [],
    });

    assert.equal(result.shouldPersist, false);
    assert.equal(result.outcome, 'already_evaluated');
    assert.equal(result.nextState.currentStreak, 6);
    assert.equal(result.streakBefore, 6);
    assert.equal(result.streakAfter, 6);
    assert.equal(result.earnedFreezeToday, false);
    assert.equal(result.consumedFreezeToday, false);
    assert.deepEqual(result.penalizedExams, []);
  }
);

// ============================================================================
// Test 2 — Dinlenme Günü / Aktif Görev Yok
// ============================================================================
registerTest(
  '2. Dinlenme Günü',
  'aktif görev olmayan günde currentStreak ve streakFreezeCount birebir korunur, dondurma tüketilmez',
  () => {
    const prev = makeState({
      currentStreak: 5,
      longestStreak: 8,
      streakFreezeCount: 2,
      lastEvaluatedDateIso: '2026-12-27',
    });

    const result = evaluateStudentNightlyStreak({
      todayIstanbulIso: '2026-12-28',
      previousState: prev,
      hasActiveTasksToday: false,
      weightedCompletionPercentToday: 0,
      overdueUnpenalizedExams: [],
    });

    assert.equal(result.shouldPersist, true);
    assert.equal(result.outcome, 'rest_day');
    assert.equal(result.nextState.currentStreak, 5);
    assert.equal(result.nextState.longestStreak, 8);
    assert.equal(result.nextState.streakFreezeCount, 2);
    assert.equal(result.nextState.lastEvaluatedDateIso, '2026-12-28');
    assert.equal(result.consumedFreezeToday, false);
    assert.equal(result.earnedFreezeToday, false);
  }
);

// ============================================================================
// Test 3 — %85 Eşiği & 7. Gün Dondurma Hakkı Kazanımı + Tavan Koruması
// ============================================================================
registerTest(
  '3. %85 Eşiği & Dondurma Kazanımı',
  'tam %85 ile 7. ardışık günde +1 dondurma hakkı kazanılır; tavan 3 iken 14. günde aşılmaz',
  () => {
    assert.equal(NIGHTLY_STREAK_THRESHOLD_PERCENT, 85);
    assert.equal(STREAK_FREEZE_EARN_INTERVAL_DAYS, 7);
    assert.equal(MAX_STREAK_FREEZE_COUNT, 3);

    const day7 = evaluateStudentNightlyStreak({
      todayIstanbulIso: '2026-12-28',
      previousState: makeState({
        currentStreak: 6,
        longestStreak: 6,
        streakFreezeCount: 1,
        lastEvaluatedDateIso: '2026-12-27',
      }),
      hasActiveTasksToday: true,
      weightedCompletionPercentToday: 85,
      overdueUnpenalizedExams: [],
    });

    assert.equal(day7.shouldPersist, true);
    assert.equal(day7.outcome, 'streak_incremented');
    assert.equal(day7.nextState.currentStreak, 7);
    assert.equal(day7.nextState.longestStreak, 7);
    assert.equal(day7.earnedFreezeToday, true);
    assert.equal(day7.nextState.streakFreezeCount, 2);

    const day14Capped = evaluateStudentNightlyStreak({
      todayIstanbulIso: '2027-01-04',
      previousState: makeState({
        currentStreak: 13,
        longestStreak: 13,
        streakFreezeCount: 3,
        lastEvaluatedDateIso: '2027-01-03',
      }),
      hasActiveTasksToday: true,
      weightedCompletionPercentToday: 96,
      overdueUnpenalizedExams: [],
    });

    assert.equal(day14Capped.shouldPersist, true);
    assert.equal(day14Capped.outcome, 'streak_incremented');
    assert.equal(day14Capped.nextState.currentStreak, 14);
    assert.equal(day14Capped.nextState.longestStreak, 14);
    assert.equal(day14Capped.earnedFreezeToday, false);
    assert.equal(day14Capped.nextState.streakFreezeCount, 3);
  }
);

// ============================================================================
// Test 4 — %85 Altı & Otomatik Dondurma Tüketimi
// ============================================================================
registerTest(
  '4. Otomatik Dondurma Tüketimi',
  '%84.9 tamamlama ile dondurma hakkı tüketilerek mevcut seri korunur',
  () => {
    const result = evaluateStudentNightlyStreak({
      todayIstanbulIso: '2026-12-28',
      previousState: makeState({
        currentStreak: 9,
        longestStreak: 12,
        streakFreezeCount: 2,
        lastEvaluatedDateIso: '2026-12-27',
      }),
      hasActiveTasksToday: true,
      weightedCompletionPercentToday: 84.9,
      overdueUnpenalizedExams: [],
    });

    assert.equal(result.shouldPersist, true);
    assert.equal(result.outcome, 'freeze_consumed');
    assert.equal(result.nextState.currentStreak, 9);
    assert.equal(result.nextState.streakFreezeCount, 1);
    assert.equal(result.consumedFreezeToday, true);
    assert.equal(result.earnedFreezeToday, false);
    assert.equal(result.streakBefore, 9);
    assert.equal(result.streakAfter, 9);
  }
);

// ============================================================================
// Test 5 — %85 Altı & Dondurma Hakkı Yok (Seri Kırılması / No Streak)
// ============================================================================
registerTest(
  '5. Seri Kırılması ve No Streak',
  'dondurma yokken aktif seri sıfırlanır (streak_broken); sıfır seri no_streak olarak kalır',
  () => {
    const broken = evaluateStudentNightlyStreak({
      todayIstanbulIso: '2026-12-28',
      previousState: makeState({
        currentStreak: 4,
        longestStreak: 4,
        streakFreezeCount: 0,
        lastEvaluatedDateIso: '2026-12-27',
      }),
      hasActiveTasksToday: true,
      weightedCompletionPercentToday: 60,
      overdueUnpenalizedExams: [],
    });

    assert.equal(broken.shouldPersist, true);
    assert.equal(broken.outcome, 'streak_broken');
    assert.equal(broken.nextState.currentStreak, 0);
    assert.equal(broken.nextState.longestStreak, 4);
    assert.equal(broken.consumedFreezeToday, false);

    const noStreak = evaluateStudentNightlyStreak({
      todayIstanbulIso: '2026-12-28',
      previousState: makeState({
        currentStreak: 0,
        longestStreak: 4,
        streakFreezeCount: 0,
        lastEvaluatedDateIso: '2026-12-27',
      }),
      hasActiveTasksToday: true,
      weightedCompletionPercentToday: 20,
      overdueUnpenalizedExams: [],
    });

    assert.equal(noStreak.shouldPersist, true);
    assert.equal(noStreak.outcome, 'no_streak');
    assert.equal(noStreak.nextState.currentStreak, 0);
    assert.equal(noStreak.nextState.longestStreak, 4);
  }
);

// ============================================================================
// Test 6 — 5-Gün Sonuçsuz Deneme Tespiti & Yıl Geçişi
// ============================================================================
registerTest(
  '6. 5-Gün Sonuçsuz Deneme Tespiti & Yıl Geçişi',
  'yıl geçişinde tam 5 gün bekleyen sonuçsuz ve cezasız denemeyi yakalar; 4 günlük, sonuçlu veya önceden cezalıları eler',
  () => {
    assert.equal(OVERDUE_EXAM_PENALTY_DAYS, 5);
    assert.equal(computeCalendarDaysBetweenIso('2026-12-28', '2027-01-02'), 5);
    assert.equal(computeCalendarDaysBetweenIso('2026-02-30', '2027-01-02'), null);

    const candidates: ExamAwaitingCandidate[] = [
      {
        programId: 'wp_stu1_2026-12-28',
        weekStartIso: '2026-12-28',
        blockId: 'blk_overdue_5d',
        title: 'TYT Genel Deneme #4',
        status: 'awaiting_result',
        awaitingResultSinceIso: '2026-12-28',
        linkedExamResultId: null,
        examPenaltyAppliedAtIso: null,
      },
      {
        programId: 'wp_stu1_2026-12-28',
        weekStartIso: '2026-12-28',
        blockId: 'blk_only_4d',
        title: 'AYT Sayısal Deneme #2',
        status: 'awaiting_result',
        awaitingResultSinceIso: '2026-12-29',
        linkedExamResultId: null,
        examPenaltyAppliedAtIso: null,
      },
      {
        programId: 'wp_stu1_2026-12-14',
        weekStartIso: '2026-12-14',
        blockId: 'blk_already_linked',
        title: 'TYT Deneme #1',
        status: 'awaiting_result',
        awaitingResultSinceIso: '2026-12-20',
        linkedExamResultId: 'exam_1',
        examPenaltyAppliedAtIso: null,
      },
      {
        programId: 'wp_stu1_2026-12-14',
        weekStartIso: '2026-12-14',
        blockId: 'blk_already_penalized',
        title: 'TYT Deneme #2',
        status: 'awaiting_result',
        awaitingResultSinceIso: '2026-12-20',
        linkedExamResultId: null,
        examPenaltyAppliedAtIso: '2026-12-25',
      },
    ];

    const found = findOverdueUnpenalizedExamBlocks({
      candidates,
      todayIstanbulIso: '2027-01-02',
    });

    assert.equal(found.length, 1);
    assert.equal(found[0].blockId, 'blk_overdue_5d');
    assert.equal(found[0].daysWaiting, 5);
    assert.equal(found[0].awaitingResultSinceIso, '2026-12-28');
  }
);

// ============================================================================
// Test 7 — 5-Gün Deneme Cezası Önceliği (+ Normalize Güvenliği)
// ============================================================================
registerTest(
  '7. 5-Gün Deneme Cezası Önceliği',
  '%100 tamamlama ve 3 dondurma hakkı olsa dahi 5+ gün sonuçsuz denemede seri sıfırlanır ve dondurma harcanmaz',
  () => {
    const normalizedBroken = normalizeStudentStreakState({
      currentStreak: 12,
      longestStreak: 5,
      streakFreezeCount: 99,
      totalExamPenalties: -3,
    });
    assert.equal(normalizedBroken.longestStreak, 12);
    assert.equal(normalizedBroken.streakFreezeCount, MAX_STREAK_FREEZE_COUNT);
    assert.equal(normalizedBroken.totalExamPenalties, 0);

    const result = evaluateStudentNightlyStreak({
      todayIstanbulIso: '2027-01-02',
      previousState: makeState({
        currentStreak: 12,
        longestStreak: 15,
        streakFreezeCount: 3,
        lastEvaluatedDateIso: '2027-01-01',
        totalExamPenalties: 0,
      }),
      hasActiveTasksToday: true,
      weightedCompletionPercentToday: 100,
      overdueUnpenalizedExams: [
        {
          programId: 'wp_stu1_2026-12-28',
          weekStartIso: '2026-12-28',
          blockId: 'blk_overdue_5d',
          title: 'TYT Genel Deneme #4',
          awaitingResultSinceIso: '2026-12-28',
          daysWaiting: 5,
        },
      ],
    });

    assert.equal(result.shouldPersist, true);
    assert.equal(result.outcome, 'exam_penalty_applied');
    assert.equal(result.nextState.currentStreak, 0);
    assert.equal(result.nextState.longestStreak, 15);
    assert.equal(result.nextState.streakFreezeCount, 3);
    assert.equal(result.nextState.totalExamPenalties, 1);
    assert.equal(result.consumedFreezeToday, false);
    assert.equal(result.earnedFreezeToday, false);
    assert.equal(result.penalizedExams.length, 1);
    assert.equal(result.streakBefore, 12);
    assert.equal(result.streakAfter, 0);
  }
);

function runAll(): void {
  let passed = 0;
  for (const t of tests) {
    try {
      t.fn();
      passed += 1;
      console.log(`PASS [${t.group}] ${t.name}`);
    } catch (err) {
      console.error(`FAIL [${t.group}] ${t.name}`);
      throw err;
    }
  }
  console.log(`\nALL ${passed}/${tests.length} NIGHTLY STREAK RULE TESTS PASSED.`);
}

runAll();
