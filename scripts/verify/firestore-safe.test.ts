// FILE: scripts/verify/firestore-safe.test.ts
import assert from 'node:assert/strict';
import {
  addDaysToIsoDate,
  diffIsoDays,
  formatIstanbulDateIso,
  getIstanbulTimeParts,
  ISTANBUL_TIME_ZONE,
  isPlainObject,
  isValidIsoDateString,
  safeNumericAverage,
  safePercentage,
  safeSortByDateAsc,
  safeSortByDateDesc,
  safeSortByNumber,
  safeTimestampToMs,
  stripUndefinedDeep,
  toFiniteNumber,
} from '../../src/lib/utils/firestore-safe';
import { sanitizeFirestoreWritePayload } from '../../src/lib/services/firestore.service';

interface TestCase {
  group: string;
  name: string;
  fn: () => void;
}

const tests: TestCase[] = [];

function registerTest(group: string, name: string, fn: () => void): void {
  tests.push({ group, name, fn });
}

class CustomContainer {
  readonly label: string;
  constructor(label: string) {
    this.label = label;
  }
}

// ============================================================================
// Grup 1: isPlainObject & Özel Nesne Koruması
// ============================================================================

registerTest(
  '1. isPlainObject',
  'düz nesneleri ({} ve Object.create(null)) doğru tanır',
  () => {
    assert.equal(isPlainObject({}), true);
    assert.equal(isPlainObject({ a: 1, nested: { b: 2 } }), true);
    assert.equal(isPlainObject(Object.create(null)), true);
  }
);

registerTest(
  '1. isPlainObject',
  'ilkel tipler, diziler, yerleşik sınıflar ve özel sınıf örneklerini reddeder',
  () => {
    assert.equal(isPlainObject(null), false);
    assert.equal(isPlainObject(undefined), false);
    assert.equal(isPlainObject('text'), false);
    assert.equal(isPlainObject(42), false);
    assert.equal(isPlainObject(true), false);
    assert.equal(isPlainObject([]), false);
    assert.equal(isPlainObject(new Date()), false);
    assert.equal(isPlainObject(/focuson/i), false);
    assert.equal(isPlainObject(new Map()), false);
    assert.equal(isPlainObject(new Set()), false);
    assert.equal(isPlainObject(new Uint8Array([1, 2, 3])), false);
    assert.equal(isPlainObject(new CustomContainer('box')), false);
  }
);

registerTest(
  '1. isPlainObject',
  'yapısal Firestore Timestamp ve FieldValue benzeri nesneleri korur (false döner)',
  () => {
    const mockTimestamp = {
      seconds: 1_766_826_000,
      nanoseconds: 0,
      toMillis: () => 1_766_826_000_000,
    };
    const mockFieldValue = {
      _methodName: 'serverTimestamp',
    };

    assert.equal(isPlainObject(mockTimestamp), false);
    assert.equal(isPlainObject(mockFieldValue), false);
  }
);

// ============================================================================
// Grup 2: stripUndefinedDeep — Derin Temizlik, Immutability, Seçenekler, Döngü
// ============================================================================

registerTest(
  '2. stripUndefinedDeep',
  'iç içe nesne ve dizilerdeki undefined değerleri temizler, girdiyi mutasyona uğratmaz',
  () => {
    const input: {
      title: string;
      dropped?: string;
      nested: { keep: number; missing?: boolean };
      items: Array<number | undefined | { ok: string; gone?: number }>;
    } = {
      title: 'Deneme Programı',
      dropped: undefined,
      nested: { keep: 7, missing: undefined },
      items: [1, undefined, 2, { ok: 'evet', gone: undefined }],
    };

    const cleaned = stripUndefinedDeep(input);

    assert.deepEqual(cleaned, {
      title: 'Deneme Programı',
      nested: { keep: 7 },
      items: [1, 2, { ok: 'evet' }],
    });
    assert.equal('dropped' in cleaned, false);
    assert.equal('missing' in cleaned.nested, false);

    // Orijinal girdi bozulmamış olmalı (immutability)
    assert.equal('dropped' in input, true);
    assert.equal(input.items.length, 4);
    assert.equal(input.items[1], undefined);
  }
);

registerTest(
  '2. stripUndefinedDeep',
  'null, 0, false, boş metin ve özel nesne referanslarını (Date, Timestamp, FieldValue) korur',
  () => {
    const createdDate = new Date('2026-12-27T09:00:00.000Z');
    const mockTimestamp = {
      seconds: 1_766_826_000,
      nanoseconds: 0,
      toMillis: () => 1_766_826_000_000,
    };
    const mockFieldValue = {
      _methodName: 'increment',
      operand: 1,
    };
    const binary = new Uint8Array([9, 8, 7]);

    const input = {
      nullable: null,
      zero: 0,
      flag: false,
      empty: '',
      createdDate,
      mockTimestamp,
      mockFieldValue,
      binary,
      ignored: undefined,
    };

    const cleaned = stripUndefinedDeep(input);

    assert.equal(cleaned.nullable, null);
    assert.equal(cleaned.zero, 0);
    assert.equal(cleaned.flag, false);
    assert.equal(cleaned.empty, '');
    assert.equal(cleaned.createdDate, createdDate);
    assert.equal(cleaned.mockTimestamp, mockTimestamp);
    assert.equal(cleaned.mockFieldValue, mockFieldValue);
    assert.equal(cleaned.binary, binary);
    assert.equal('ignored' in cleaned, false);
  }
);

registerTest(
  '2. stripUndefinedDeep',
  'replaceNonFiniteNumbersWithNull ve trimStrings seçeneklerini doğru uygular',
  () => {
    const input = {
      name: '  FocusON  ',
      score: Number.NaN,
      upper: Number.POSITIVE_INFINITY,
      lower: Number.NEGATIVE_INFINITY,
      valid: -12.5,
      tags: ['  TYT ', undefined, ' AYT  '],
      nested: {
        ratio: Number.NaN,
        label: '  Koçluk  ',
      },
    };

    const cleanedDefault = stripUndefinedDeep(input);
    assert.equal(Number.isNaN(cleanedDefault.score), true);
    assert.equal(cleanedDefault.name, '  FocusON  ');

    const cleanedStrict = stripUndefinedDeep(input, {
      replaceNonFiniteNumbersWithNull: true,
      trimStrings: true,
    });

    assert.deepEqual(cleanedStrict, {
      name: 'FocusON',
      score: null,
      upper: null,
      lower: null,
      valid: -12.5,
      tags: ['TYT', 'AYT'],
      nested: {
        ratio: null,
        label: 'Koçluk',
      },
    });
  }
);

registerTest(
  '2. stripUndefinedDeep',
  'döngüsel referanslarda (a.self = a) sonsuz döngüye girmeden güvenli tamamlanır',
  () => {
    const circular: Record<string, unknown> = {
      id: 'node-1',
      omitMe: undefined,
    };
    circular['self'] = circular;

    const cleaned = stripUndefinedDeep(circular);
    assert.equal(cleaned['id'], 'node-1');
    assert.equal('omitMe' in cleaned, false);
    assert.equal(cleaned['self'], circular);
  }
);

// ============================================================================
// Grup 3: safeTimestampToMs — Çoklu Biçim Ayrıştırma
// ============================================================================

registerTest(
  '3. safeTimestampToMs',
  'geçersiz girdilerde özel fallbackMs (-1) döndürür, asla NaN veya hata üretmez',
  () => {
    assert.equal(safeTimestampToMs(null, -1), -1);
    assert.equal(safeTimestampToMs(undefined, -1), -1);
    assert.equal(safeTimestampToMs(Number.NaN, -1), -1);
    assert.equal(safeTimestampToMs(Number.POSITIVE_INFINITY, -1), -1);
    assert.equal(safeTimestampToMs(Number.NEGATIVE_INFINITY, -1), -1);
    assert.equal(safeTimestampToMs('', -1), -1);
    assert.equal(safeTimestampToMs('   ', -1), -1);
    assert.equal(safeTimestampToMs('gecersiz-tarih', -1), -1);
    assert.equal(safeTimestampToMs('2026-02-30', -1), -1);
    assert.equal(safeTimestampToMs(new Date('not-a-date'), -1), -1);
    assert.equal(safeTimestampToMs(undefined), 0);
  }
);

registerTest(
  '3. safeTimestampToMs',
  'number, Date, ISO string, YYYY-MM-DD, toMillis, toDate ve serileştirilmiş Timestamp biçimlerini çözer',
  () => {
    const expectedIsoMs = Date.parse('2026-12-27T09:00:00Z');
    const expectedIstanbulMidnightMs = Date.parse('2026-12-27T00:00:00+03:00');

    assert.equal(safeTimestampToMs(expectedIsoMs, -1), expectedIsoMs);
    assert.equal(safeTimestampToMs(new Date(expectedIsoMs), -1), expectedIsoMs);
    assert.equal(safeTimestampToMs('2026-12-27T09:00:00Z', -1), expectedIsoMs);
    assert.equal(
      safeTimestampToMs('2026-12-27', -1),
      expectedIstanbulMidnightMs
    );

    assert.equal(
      safeTimestampToMs({ toMillis: () => expectedIsoMs }, -1),
      expectedIsoMs
    );
    assert.equal(
      safeTimestampToMs({ toDate: () => new Date(expectedIsoMs) }, -1),
      expectedIsoMs
    );
    assert.equal(
      safeTimestampToMs({ seconds: 1_766_826_000, nanoseconds: 500_000_000 }, -1),
      1_766_826_000_500
    );
    assert.equal(
      safeTimestampToMs(
        { _seconds: 1_766_826_000, _nanoseconds: 250_000_000 },
        -1
      ),
      1_766_826_000_250
    );

    const throwingTimestamp = {
      toMillis: () => {
        throw new Error('corrupted timestamp');
      },
    };
    assert.equal(safeTimestampToMs(throwingTimestamp, -1), -1);
  }
);

// ============================================================================
// Grup 4: safeSortByDateDesc, safeSortByDateAsc, safeSortByNumber
// ============================================================================

registerTest(
  '4. safeSortByDate',
  'karma tarih biçimlerini artan/azalan sıralar, eksik/geçersiz tarihleri her iki yönde en sona atar',
  () => {
    interface Entry {
      id: string;
      createdAt: unknown;
    }

    const items: readonly Entry[] = [
      { id: 'invalid', createdAt: 'gecersiz' },
      { id: 'mid', createdAt: new Date('2026-12-20T12:00:00Z') },
      { id: 'missing', createdAt: null },
      { id: 'newest', createdAt: { toMillis: () => Date.parse('2026-12-27T09:00:00Z') } },
      { id: 'oldest', createdAt: '2026-12-10T08:00:00Z' },
    ];

    const desc = safeSortByDateDesc(items, (item) => item.createdAt);
    const asc = safeSortByDateAsc(items, (item) => item.createdAt);

    assert.deepEqual(
      desc.map((item) => item.id),
      ['newest', 'mid', 'oldest', 'invalid', 'missing']
    );
    assert.deepEqual(
      asc.map((item) => item.id),
      ['oldest', 'mid', 'newest', 'invalid', 'missing']
    );

    // Orijinal dizi değişmemiş olmalı
    assert.deepEqual(
      items.map((item) => item.id),
      ['invalid', 'mid', 'missing', 'newest', 'oldest']
    );
  }
);

registerTest(
  '4. safeSortByNumber',
  'sayısal sıralamada NaN/Infinity/null/undefined değerleri her iki yönde de en sona iter',
  () => {
    interface ScoreItem {
      id: string;
      score: unknown;
    }

    const rows: readonly ScoreItem[] = [
      { id: 'nan', score: Number.NaN },
      { id: 'mid', score: 50 },
      { id: 'nullish', score: null },
      { id: 'high', score: 95 },
      { id: 'undef', score: undefined },
      { id: 'low', score: 12 },
      { id: 'inf', score: Number.POSITIVE_INFINITY },
    ];

    const asc = safeSortByNumber(rows, (r) => r.score, 'asc');
    const desc = safeSortByNumber(rows, (r) => r.score, 'desc');

    assert.deepEqual(
      asc.slice(0, 3).map((r) => r.id),
      ['low', 'mid', 'high']
    );
    assert.deepEqual(
      desc.slice(0, 3).map((r) => r.id),
      ['high', 'mid', 'low']
    );

    const ascTail = new Set(asc.slice(3).map((r) => r.id));
    const descTail = new Set(desc.slice(3).map((r) => r.id));
    assert.deepEqual(ascTail, new Set(['nan', 'nullish', 'undef', 'inf']));
    assert.deepEqual(descTail, new Set(['nan', 'nullish', 'undef', 'inf']));

    // Orijinal dizi bozulmamış olmalı
    assert.equal(rows[0]?.id, 'nan');
  }
);

// ============================================================================
// Grup 5: toFiniteNumber, safeNumericAverage, safePercentage
// ============================================================================

registerTest(
  '5. MathGuards',
  'toFiniteNumber geçerli/geçersiz girdileri ve -0 normalizasyonunu güvenle işler',
  () => {
    assert.equal(toFiniteNumber(42), 42);
    assert.equal(toFiniteNumber(' 18.75 '), 18.75);
    assert.equal(toFiniteNumber(Number.NaN, 5), 5);
    assert.equal(toFiniteNumber(Number.POSITIVE_INFINITY, 5), 5);
    assert.equal(toFiniteNumber('abc', 9), 9);
    assert.equal(toFiniteNumber('', 9), 9);
    assert.equal(toFiniteNumber(null, 9), 9);

    const normalizedZero = toFiniteNumber(-0);
    assert.equal(normalizedZero, 0);
    assert.equal(Object.is(normalizedZero, -0), false);
  }
);

registerTest(
  '5. MathGuards',
  'safeNumericAverage boş/geçersiz dizide 0 döner, geçerli sayılarda doğru yuvarlar',
  () => {
    assert.equal(safeNumericAverage([]), 0);
    assert.equal(
      safeNumericAverage([Number.NaN, null, undefined, '40', Number.POSITIVE_INFINITY]),
      0
    );
    assert.equal(safeNumericAverage([10, 20, Number.NaN, 30]), 20);
    assert.equal(safeNumericAverage([1, 2, 2], 2), 1.67);

    const negZeroAvg = safeNumericAverage([-0, -0]);
    assert.equal(negZeroAvg, 0);
    assert.equal(Object.is(negZeroAvg, -0), false);
  }
);

registerTest(
  '5. MathGuards',
  'safePercentage sıfıra bölme, clamping, clamp:false ve -0 normalizasyonunu doğru uygular',
  () => {
    assert.equal(safePercentage(0, 0), 0);
    assert.equal(safePercentage(5, 0), 0);
    assert.equal(safePercentage(5, -20), 0);
    assert.equal(safePercentage(Number.NaN, 10), 0);
    assert.equal(safePercentage(17, 20), 85);
    assert.equal(safePercentage(120, 100), 100);
    assert.equal(safePercentage(120, 100, { clamp: false }), 120);
    assert.equal(safePercentage(-15, 100), 0);
    assert.equal(safePercentage(1, 3, { precision: 2 }), 33.33);

    const zeroPercent = safePercentage(-0, 100);
    assert.equal(zeroPercent, 0);
    assert.equal(Object.is(zeroPercent, -0), false);
  }
);

// ============================================================================
// Grup 6: Europe/Istanbul Saat Dilimi ve Takvim Aritmetiği
// ============================================================================

registerTest(
  '6. IstanbulTime',
  'Europe/Istanbul sabitini ve gece yarısı sınırlarını (hour: 0, gün atlaması) doğru hesaplar',
  () => {
    assert.equal(ISTANBUL_TIME_ZONE, 'Europe/Istanbul');

    const afterMidnight = getIstanbulTimeParts('2026-12-26T22:30:00.000Z');
    assert.equal(afterMidnight.year, 2026);
    assert.equal(afterMidnight.month, 12);
    assert.equal(afterMidnight.day, 27);
    assert.equal(afterMidnight.hour, 1);
    assert.equal(afterMidnight.minute, 30);
    assert.equal(afterMidnight.second, 0);
    assert.equal(afterMidnight.isoDate, '2026-12-27');
    assert.equal(afterMidnight.dayOfWeekIso, 7);

    const exactMidnight = getIstanbulTimeParts('2026-12-26T21:00:00.000Z');
    assert.equal(exactMidnight.hour, 0);
    assert.equal(exactMidnight.minute, 0);
    assert.equal(exactMidnight.isoDate, '2026-12-27');
    assert.equal(exactMidnight.dayOfWeekIso, 7);

    assert.equal(
      formatIstanbulDateIso('2026-12-26T21:00:00.000Z'),
      '2026-12-27'
    );
  }
);

registerTest(
  '6. IstanbulTime',
  'isValidIsoDateString artık yıl ve takvim sınırlarını doğrular',
  () => {
    assert.equal(isValidIsoDateString('2024-02-29'), true);
    assert.equal(isValidIsoDateString('2026-12-27'), true);
    assert.equal(isValidIsoDateString('2026-02-29'), false);
    assert.equal(isValidIsoDateString('2026-02-30'), false);
    assert.equal(isValidIsoDateString('2026-13-01'), false);
    assert.equal(isValidIsoDateString('2026-1-5'), false);
    assert.equal(isValidIsoDateString(null), false);
    assert.equal(isValidIsoDateString(20261227), false);
  }
);

registerTest(
  '6. IstanbulTime',
  'addDaysToIsoDate ve diffIsoDays DST kayması olmadan çalışır, geçersiz tarihte RangeError fırlatır',
  () => {
    assert.equal(addDaysToIsoDate('2026-12-31', 1), '2027-01-01');
    assert.equal(addDaysToIsoDate('2024-02-28', 1), '2024-02-29');
    assert.equal(addDaysToIsoDate('2026-01-01', -1), '2025-12-31');

    assert.throws(() => addDaysToIsoDate('2026-02-30', 1), RangeError);
    assert.throws(() => addDaysToIsoDate('2026-12-27', Number.NaN), RangeError);

    assert.equal(diffIsoDays('2026-12-27', '2026-12-22'), 5);
    assert.equal(diffIsoDays('2026-12-22', '2026-12-27'), -5);
    assert.equal(diffIsoDays('2026-12-27', '2026-12-27'), 0);

    assert.throws(() => diffIsoDays('2026-02-30', '2026-02-28'), RangeError);
  }
);

// ============================================================================
// Grup 7: sanitizeFirestoreWritePayload Entegrasyon Testi
// ============================================================================

registerTest(
  '7. sanitizeFirestoreWritePayload',
  'undefined alanları temizler, NaN/Infinity değerleri null yapar, FieldValue ve normal alanları korur',
  () => {
    const mockServerTimestamp = { _methodName: 'serverTimestamp' };
    const mockTimestamp = {
      seconds: 1_766_826_000,
      nanoseconds: 0,
      toMillis: () => 1_766_826_000_000,
    };
    const exactDate = new Date('2026-12-27T09:00:00.000Z');

    const rawPayload: Record<string, unknown> = {
      title: '  Haftalık Plan  ',
      optionalNote: undefined,
      netScore: Number.NaN,
      maxLimit: Number.POSITIVE_INFINITY,
      completedCount: 0,
      isPublished: false,
      description: '',
      nullableField: null,
      updatedAt: mockServerTimestamp,
      scheduledAt: mockTimestamp,
      createdAtDate: exactDate,
      nested: {
        keep: true,
        remove: undefined,
        brokenMetric: Number.NEGATIVE_INFINITY,
      },
      steps: ['mat', undefined, Number.NaN, 'fizik'],
    };

    const sanitized = sanitizeFirestoreWritePayload(rawPayload);

    assert.equal('optionalNote' in sanitized, false);
    assert.equal(sanitized['netScore'], null);
    assert.equal(sanitized['maxLimit'], null);
    assert.equal(sanitized['completedCount'], 0);
    assert.equal(sanitized['isPublished'], false);
    assert.equal(sanitized['description'], '');
    assert.equal(sanitized['nullableField'], null);
    assert.equal(sanitized['updatedAt'], mockServerTimestamp);
    assert.equal(sanitized['scheduledAt'], mockTimestamp);
    assert.equal(sanitized['createdAtDate'], exactDate);
    assert.deepEqual(sanitized['nested'], {
      keep: true,
      brokenMetric: null,
    });
    assert.deepEqual(sanitized['steps'], ['mat', null, 'fizik']);

    // Orijinal nesne mutasyona uğramamış olmalı
    assert.equal('optionalNote' in rawPayload, true);

    // Opsiyonel trimStrings geçersiz kılınmadan çalışabilmeli
    const trimmed = sanitizeFirestoreWritePayload(rawPayload, {
      trimStrings: true,
    });
    assert.equal(trimmed['title'], 'Haftalık Plan');
  }
);

// ============================================================================
// Test Çalıştırıcı
// ============================================================================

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

console.log(
  `\nfirestore-safe.test.ts özeti: ${passed}/${tests.length} başarılı, ${failed} başarısız.`
);

if (failed > 0) {
  process.exit(1);
}
