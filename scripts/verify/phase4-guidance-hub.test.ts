// FILE: scripts/verify/phase4-guidance-hub.test.ts
import assert from 'node:assert/strict';
import {
  addDepartmentToBasket,
  calculateLgsScore,
  calculateYksScores,
  CAREER_GUIDE_CATALOG,
  classifyDepartmentRiskBand,
  computeSubjectNet,
  filterCareerGuide,
  MAX_TERCIH_BASKET_ITEMS,
  reorderBasketItem,
} from '../../src/lib/utils/guidance-engines';
import type { NormalizedGuidanceDepartment } from '../../src/lib/utils/legacy-youtube-tercih-normalizer';

let passed = 0;

function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

function makeDept(id: string, minRank: number): NormalizedGuidanceDepartment {
  return {
    id,
    programCode: `1000${id}`,
    universityName: `Üniversite ${id}`,
    universityType: 'devlet',
    city: 'İstanbul',
    citySlug: 'istanbul',
    facultyName: 'Mühendislik Fakültesi',
    departmentName: 'Bilgisayar Mühendisliği',
    departmentSlug: 'bilgisayar-muhendisligi',
    scoreType: 'SAY',
    scholarshipType: null,
    educationType: 'Örgün',
    durationYears: 4,
    year: 2025,
    quota: 60,
    minScore: 480,
    minRank,
    searchTokens: [],
    isActive: true,
    isDeleted: false,
    contentHash: 'hash',
  };
}

console.log('Phase 4 — Guidance Hub (Tercih Robotu, YKS/LGS, Basket, Career Guide) Verification');

test('computeSubjectNet enforces 4-wrong-1-right (YKS) and 3-wrong-1-right (LGS) with clamping', () => {
  assert.equal(computeSubjectNet({ correct: 32, wrong: 8 }, 40, 4), 30);
  assert.equal(computeSubjectNet({ correct: 17, wrong: 3 }, 20, 3), 16);
  // Clamping: 35 correct + 10 wrong out of 40 -> wrong clamped to 5 -> 35 - 1.25 = 33.75
  assert.equal(computeSubjectNet({ correct: 35, wrong: 10 }, 40, 4), 33.75);
});

test('calculateYksScores computes OBP, broken OBP, and SAY/EA/TYT placement scores & ranks', () => {
  const baseInput = {
    diplomaScore: 90,
    isBrokenObp: false,
    tyt: {
      turkce: { correct: 34, wrong: 4 },
      sosyal: { correct: 16, wrong: 4 },
      matematik: { correct: 32, wrong: 4 },
      fen: { correct: 16, wrong: 4 },
    },
    ayt: {
      matematik: { correct: 34, wrong: 4 },
      fizik: { correct: 12, wrong: 0 },
      kimya: { correct: 12, wrong: 0 },
      biyoloji: { correct: 12, wrong: 0 },
      edebiyat: { correct: 0, wrong: 0 },
      tarih1: { correct: 0, wrong: 0 },
      cografya1: { correct: 0, wrong: 0 },
      tarih2: { correct: 0, wrong: 0 },
      cografya2: { correct: 0, wrong: 0 },
      felsefe: { correct: 0, wrong: 0 },
      din: { correct: 0, wrong: 0 },
      ydt: { correct: 0, wrong: 0 },
    },
  };
  const normal = calculateYksScores(baseInput);
  const broken = calculateYksScores({ ...baseInput, isBrokenObp: true });

  assert.equal(normal.obpContribution, 54);
  assert.equal(broken.obpContribution, 27);
  assert.equal(normal.tytNet, 94);
  assert.ok(normal.rows.SAY.placementScore > normal.rows.SAY.rawScore);
  assert.ok(normal.rows.SAY.placementScore > broken.rows.SAY.placementScore);
  assert.ok(normal.rows.SAY.estimatedRank > 0 && normal.rows.SAY.estimatedRank < 50_000);
});

test('calculateLgsScore computes 3-wrong-1-right total net, 100..500 score and percentile', () => {
  const perfect = calculateLgsScore({
    turkce: { correct: 20, wrong: 0 },
    matematik: { correct: 20, wrong: 0 },
    fen: { correct: 20, wrong: 0 },
    inkilap: { correct: 10, wrong: 0 },
    din: { correct: 10, wrong: 0 },
    ingilizce: { correct: 10, wrong: 0 },
  });
  assert.equal(perfect.totalNet, 90);
  assert.equal(perfect.score, 500);
  assert.equal(perfect.estimatedPercentile, 0.25);
});

test('classifyDepartmentRiskBand accurately splits reach / target / safe', () => {
  assert.equal(classifyDepartmentRiskBand(20_000, 40_000), 'reach');
  assert.equal(classifyDepartmentRiskBand(40_000, 40_000), 'target');
  assert.equal(classifyDepartmentRiskBand(65_000, 40_000), 'safe');
  assert.equal(classifyDepartmentRiskBand(null, 40_000), 'unknown');
});

test('Tercih basket enforces 24-item ÖSYM cap, deduplication, and reordering', () => {
  let basket: NormalizedGuidanceDepartment[] = [];
  for (let i = 1; i <= MAX_TERCIH_BASKET_ITEMS; i += 1) {
    const res = addDepartmentToBasket(basket, makeDept(`d${i}`, i * 1000));
    assert.equal(res.status, 'added');
    basket = res.next;
  }
  assert.equal(basket.length, 24);
  assert.equal(addDepartmentToBasket(basket, makeDept('d1', 1000)).status, 'duplicate');
  assert.equal(addDepartmentToBasket(basket, makeDept('d25', 25000)).status, 'full');

  const reordered = reorderBasketItem(basket, 1, -1);
  assert.equal(reordered[0].id, 'd2');
  assert.equal(reordered[1].id, 'd1');
});

test('filterCareerGuide filters Turkish keywords and score types', () => {
  assert.ok(CAREER_GUIDE_CATALOG.length >= 8);
  const sayResults = filterCareerGuide({ scoreType: 'SAY', queryText: 'mühendis' });
  assert.ok(sayResults.length >= 2);
  assert.ok(sayResults.every((c) => c.scoreType === 'SAY'));
});

console.log(`All ${passed} Phase 4 assertions passed.`);
