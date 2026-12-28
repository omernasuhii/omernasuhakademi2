// FILE: scripts/verify/dynamic-catalog.test.ts
import assert from 'node:assert/strict';
import {
  DEFAULT_IMPORT_CHUNK_SIZE,
  prepareCatalogImportPlan,
} from '../../src/lib/services/catalog-import-orchestrator.service';
import {
  filterAndSortGuidanceDepartments,
  filterSubjectsForStudentTrack,
  filterYoutubeResourcesInMemory,
  TimedAsyncCache,
} from '../../src/lib/services/dynamic-catalog.service';
import type { NormalizedCurriculumSubject } from '../../src/lib/utils/legacy-curriculum-normalizer';
import type {
  NormalizedCuratedYoutubeResource,
  NormalizedGuidanceDepartment,
} from '../../src/lib/utils/legacy-youtube-tercih-normalizer';

interface AsyncTestCase {
  group: string;
  name: string;
  fn: () => void | Promise<void>;
}

const tests: AsyncTestCase[] = [];

function registerTest(group: string, name: string, fn: () => void | Promise<void>): void {
  tests.push({ group, name, fn });
}

// ============================================================================
// Grup 1: TimedAsyncCache (TTL, In-Flight Tekilleştirme, Hata Koruması)
// ============================================================================

registerTest(
  '1. TimedAsyncCache',
  'TTL süresi içinde önbellekten döner, süre dolunca yeniler ve prefix invalidation uygular',
  async () => {
    let now = 1_000_000;
    const cache = new TimedAsyncCache(5_000, () => now);
    let loadCount = 0;

    const v1 = await cache.getOrLoad('curriculum:levels', async () => {
      loadCount += 1;
      return ['TYT', 'AYT'];
    });
    assert.deepEqual(v1, ['TYT', 'AYT']);
    assert.equal(loadCount, 1);

    now += 3_000;
    const v2 = await cache.getOrLoad('curriculum:levels', async () => {
      loadCount += 1;
      return ['TYT', 'AYT', 'LGS'];
    });
    assert.deepEqual(v2, ['TYT', 'AYT']);
    assert.equal(loadCount, 1);

    now += 2_500;
    const v3 = await cache.getOrLoad('curriculum:levels', async () => {
      loadCount += 1;
      return ['TYT', 'AYT', 'LGS'];
    });
    assert.deepEqual(v3, ['TYT', 'AYT', 'LGS']);
    assert.equal(loadCount, 2);

    let ytLoads = 0;
    await cache.getOrLoad('youtube:active', async () => {
      ytLoads += 1;
      return ['ch1'];
    });
    cache.invalidate('curriculum:');
    assert.equal(cache.getStats().cachedKeys, 1);

    await cache.getOrLoad('youtube:active', async () => {
      ytLoads += 1;
      return ['ch2'];
    });
    assert.equal(ytLoads, 1);

    const v4 = await cache.getOrLoad(
      'youtube:active',
      async () => {
        ytLoads += 1;
        return ['ch3'];
      },
      { bypassCache: true }
    );
    assert.deepEqual(v4, ['ch3']);
    assert.equal(ytLoads, 2);
  }
);

registerTest(
  '1. TimedAsyncCache',
  'Eşzamanlı in-flight çağrıları tekilleştirir ve hata durumunda önbelleği kirletmez',
  async () => {
    const cache = new TimedAsyncCache(60_000);
    let calls = 0;
    let release!: () => void;
    const barrier = new Promise<void>((resolve) => {
      release = resolve;
    });

    const slowLoader = async () => {
      calls += 1;
      await barrier;
      return { ok: true, count: calls };
    };

    const p1 = cache.getOrLoad('tercih:all', slowLoader);
    const p2 = cache.getOrLoad('tercih:all', slowLoader);
    const p3 = cache.getOrLoad('tercih:all', slowLoader);
    assert.equal(cache.getStats().inFlightKeys, 1);

    release();
    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
    assert.equal(calls, 1);
    assert.equal(r1.count, 1);
    assert.equal(r2.count, 1);
    assert.equal(r3.count, 1);
    assert.equal(cache.getStats().inFlightKeys, 0);

    let failAttempt = 0;
    await assert.rejects(
      () =>
        cache.getOrLoad('curriculum:fail', async () => {
          failAttempt += 1;
          throw new Error('transient network error');
        }),
      /transient network error/
    );
    assert.equal(cache.getStats().inFlightKeys, 0);

    const recovered = await cache.getOrLoad('curriculum:fail', async () => {
      failAttempt += 1;
      return 'recovered';
    });
    assert.equal(recovered, 'recovered');
    assert.equal(failAttempt, 2);
  }
);

// ============================================================================
// Grup 2: filterSubjectsForStudentTrack (AYT Alan & Seçmeli Kuralı)
// ============================================================================

registerTest(
  '2. filterSubjectsForStudentTrack',
  'SAY/EA/SOZ alanlarına, Din Kültürü / Felsefe Grubu seçmeli kuralına ve aktiflik filtresine uyar',
  () => {
    const mkSubject = (
      id: string,
      title: string,
      applicableTrackIds: string[],
      electiveGroup: NormalizedCurriculumSubject['electiveGroup'] = null,
      overrides: Partial<NormalizedCurriculumSubject> = {}
    ): NormalizedCurriculumSubject => ({
      id,
      levelId: 'lvl_ayt',
      title,
      normalizedTitle: id,
      orderIndex: 1,
      questionCount: 10,
      applicableTrackIds,
      electiveGroup,
      isActive: true,
      isDeleted: false,
      contentHash: 'hash',
      ...overrides,
    });

    const subjects: NormalizedCurriculumSubject[] = [
      mkSubject('mat', 'Matematik', ['EA', 'SAY']),
      mkSubject('fizik', 'Fizik', ['SAY']),
      mkSubject('edebiyat', 'Türk Dili ve Edebiyatı', ['EA', 'SOZ']),
      mkSubject('din', 'Din Kültürü', ['COMMON'], 'din_kulturu'),
      mkSubject('felsefe_ek', 'Felsefe Grubu (Seçmeli)', ['COMMON'], 'felsefe_grubu'),
      mkSubject('ortak', 'Rehberlik', ['COMMON']),
      mkSubject('pasif', 'Pasif Ders', ['SAY'], null, { isActive: false }),
      mkSubject('silinmis', 'Silinmiş Ders', ['SAY'], null, { isDeleted: true as false }),
    ];

    const sayDin = filterSubjectsForStudentTrack(subjects, {
      trackId: 'SAY',
      electiveChoice: 'din_kulturu',
    });
    assert.deepEqual(
      sayDin.map((s) => s.id),
      ['mat', 'fizik', 'din', 'ortak']
    );

    const eaFelsefe = filterSubjectsForStudentTrack(subjects, {
      trackId: 'esit-agirlik',
      electiveChoice: 'felsefe_grubu',
    });
    assert.deepEqual(
      eaFelsefe.map((s) => s.id),
      ['mat', 'edebiyat', 'felsefe_ek', 'ortak']
    );

    const sozAll = filterSubjectsForStudentTrack(subjects, {
      trackId: 'SOZ',
      electiveChoice: 'all',
    });
    assert.deepEqual(
      sozAll.map((s) => s.id),
      ['edebiyat', 'din', 'felsefe_ek', 'ortak']
    );
  }
);

// ============================================================================
// Grup 3: filterAndSortGuidanceDepartments (Tercih Robotu Filtre & Sıralama)
// ============================================================================

registerTest(
  '3. filterAndSortGuidanceDepartments',
  'Türkçe sorgu, şehir/puan türü filtresi uygular ve null sıralama/puan değerlerini sona iter',
  () => {
    const mkDep = (
      id: string,
      uni: string,
      dept: string,
      city: string,
      citySlug: string,
      scoreType: NormalizedGuidanceDepartment['scoreType'],
      universityType: NormalizedGuidanceDepartment['universityType'],
      minScore: number | null,
      minRank: number | null,
      searchTokens: string[],
      extra: Partial<NormalizedGuidanceDepartment> = {}
    ): NormalizedGuidanceDepartment => ({
      id,
      programCode: id,
      universityName: uni,
      universityType,
      city,
      citySlug,
      facultyName: null,
      departmentName: dept,
      departmentSlug: id,
      scoreType,
      scholarshipType: 'Ücretsiz',
      educationType: 'Örgün',
      durationYears: 4,
      year: 2025,
      quota: 60,
      minScore,
      minRank,
      searchTokens,
      isActive: true,
      isDeleted: false,
      contentHash: 'hash',
      ...extra,
    });

    const items: NormalizedGuidanceDepartment[] = [
      mkDep('101', 'İstanbul Üniversitesi', 'Tıp', 'İstanbul', 'istanbul', 'SAY', 'devlet', 530.4, 2400, [
        'istanbul',
        'universitesi',
        'tip',
      ]),
      mkDep('102', 'İstanbul Medipol Üniversitesi', 'Tıp (Burslu)', 'İstanbul', 'istanbul', 'SAY', 'vakif', 540.1, 1200, [
        'istanbul',
        'medipol',
        'tip',
      ]),
      mkDep('103', 'Ege Üniversitesi', 'Bilgisayar Mühendisliği', 'İzmir', 'izmir', 'SAY', 'devlet', null, null, [
        'ege',
        'izmir',
        'bilgisayar',
      ]),
      mkDep('104', 'Galatasaray Üniversitesi', 'Hukuk', 'İstanbul', 'istanbul', 'EA', 'devlet', 515.0, 1800, [
        'galatasaray',
        'hukuk',
      ]),
      mkDep('105', 'Pasif Bölüm', 'Tıp', 'İstanbul', 'istanbul', 'SAY', 'devlet', 500, 5000, ['tip'], {
        isActive: false,
      }),
    ];

    const tipInIstanbul = filterAndSortGuidanceDepartments(items, {
      scoreType: 'SAY',
      city: 'İstanbul',
      queryText: 'İstanbul Tıp',
      sortBy: 'minRank_asc',
    });
    assert.deepEqual(
      tipInIstanbul.map((d) => d.id),
      ['102', '101']
    );

    const sayByRank = filterAndSortGuidanceDepartments(items, {
      scoreType: 'SAY',
      sortBy: 'minRank_asc',
    });
    assert.deepEqual(
      sayByRank.map((d) => d.id),
      ['102', '101', '103']
    );

    const sayByScore = filterAndSortGuidanceDepartments(items, {
      scoreType: 'SAY',
      sortBy: 'minScore_desc',
    });
    assert.deepEqual(
      sayByScore.map((d) => d.id),
      ['102', '101', '103']
    );

    const boundedRank = filterAndSortGuidanceDepartments(items, {
      minRankFloor: 1500,
      minRankCeiling: 3000,
    });
    assert.deepEqual(
      boundedRank.map((d) => d.id),
      ['104', '101']
    );
  }
);

// ============================================================================
// Grup 4: filterYoutubeResourcesInMemory (YouTube Kanal & Playlist Filtresi)
// ============================================================================

registerTest(
  '4. filterYoutubeResourcesInMemory',
  'Tür, ders slug, kademe ve Türkçe anahtar kelimeye göre sıralı sonuç döner',
  () => {
    const mkRes = (
      id: string,
      resourceType: NormalizedCuratedYoutubeResource['resourceType'],
      title: string,
      subjectId: string | null,
      levelCodes: string[],
      orderIndex: number,
      searchTokens: string[],
      extra: Partial<NormalizedCuratedYoutubeResource> = {}
    ): NormalizedCuratedYoutubeResource => ({
      id,
      resourceType,
      title,
      channelName: 'Eğitim Kanalı',
      channelHandle: '@egitim',
      channelId: null,
      playlistId: resourceType === 'youtube_playlist' ? 'PL1234567890' : null,
      url: 'https://www.youtube.com/@egitim',
      subjectId,
      subjectTitle: subjectId,
      levelIds: [],
      levelCodes,
      videoCount: 40,
      totalDurationMinutes: 600,
      tags: ['konu-anlatimi'],
      description: null,
      searchTokens,
      orderIndex,
      isActive: true,
      isDeleted: false,
      contentHash: 'hash',
      ...extra,
    });

    const resources: NormalizedCuratedYoutubeResource[] = [
      mkRes('r2', 'youtube_playlist', 'AYT Fizik Soru Çözümleri', 'fizik', ['AYT'], 2, ['ayt', 'fizik', 'soru', 'cozumleri']),
      mkRes('r1', 'youtube_playlist', 'AYT Fizik Tam Tekrar', 'fizik', ['AYT'], 1, ['ayt', 'fizik', 'tam', 'tekrar']),
      mkRes('r3', 'youtube_channel', 'TYT Türkçe Kanalı', 'turkce', ['TYT'], 1, ['tyt', 'turkce']),
      mkRes('r4', 'youtube_playlist', 'Pasif Liste', 'fizik', ['AYT'], 3, ['fizik'], { isActive: false }),
    ];

    const aytFizik = filterYoutubeResourcesInMemory(resources, {
      resourceType: 'youtube_playlist',
      subjectId: 'Fizik',
      levelCode: 'ayt',
    });
    assert.deepEqual(
      aytFizik.map((r) => r.id),
      ['r1', 'r2']
    );

    const searchCozum = filterYoutubeResourcesInMemory(resources, {
      queryText: 'çözümleri',
    });
    assert.deepEqual(
      searchCozum.map((r) => r.id),
      ['r2']
    );
  }
);

// ============================================================================
// Grup 5: prepareCatalogImportPlan (Bağımlılık Sıralı Akıllı Dilimleme)
// ============================================================================

registerTest(
  '5. prepareCatalogImportPlan',
  '1000 sınırını aşan müfredatta levels ve subjects ilk dilimde korunur, kalan konular bölünür',
  () => {
    assert.equal(DEFAULT_IMPORT_CHUNK_SIZE, 1000);

    const rows = Array.from({ length: 1250 }, (_, idx) => ({
      level: idx % 2 === 0 ? 'TYT' : 'AYT',
      subject: idx % 2 === 0 ? 'TYT Matematik' : 'AYT Fizik',
      topic: `Konu Başlığı ${idx + 1}`,
      subtopics: [`Alt Konu ${idx + 1}`],
    }));

    const plan = prepareCatalogImportPlan({
      domain: 'curriculum',
      format: 'json',
      rawData: rows,
      sourceLabel: 'buyuk-mufredat.json',
      chunkSize: 1000,
    });

    assert.equal(plan.totalNormalizedRecords, 1254); // 2 levels + 2 subjects + 1250 topics
    assert.equal(plan.chunks.length, 2);
    assert.equal(plan.chunks[0].chunkIndex, 0);
    assert.equal(plan.chunks[0].totalChunks, 2);
    assert.equal(plan.chunks[0].recordCount, 1000);
    assert.equal(plan.chunks[0].input.curriculum?.levels?.length, 2);
    assert.equal(plan.chunks[0].input.curriculum?.subjects?.length, 2);
    assert.equal(plan.chunks[0].input.curriculum?.topics?.length, 996);

    assert.equal(plan.chunks[1].chunkIndex, 1);
    assert.equal(plan.chunks[1].recordCount, 254);
    assert.equal(plan.chunks[1].input.curriculum?.levels?.length, 0);
    assert.equal(plan.chunks[1].input.curriculum?.subjects?.length, 0);
    assert.equal(plan.chunks[1].input.curriculum?.topics?.length, 254);

    // Tercih & clamp sınırları (min 100, max 1200)
    const tercihRows = Array.from({ length: 250 }, (_, idx) => ({
      program_kodu: `2025${String(idx + 1).padStart(4, '0')}`,
      universite: `Üniversite ${idx + 1}`,
      bolum: 'Bilgisayar Mühendisliği',
      puan_turu: 'SAY',
      sehir: 'Ankara',
      taban_puan: '450,5',
      basari_sirasi: String((idx + 1) * 100),
    }));
    const clampedMinPlan = prepareCatalogImportPlan({
      domain: 'tercih',
      format: 'json',
      rawData: tercihRows,
      chunkSize: 10, // 100'e sabitlenmeli
    });
    assert.equal(clampedMinPlan.chunkSize, 100);
    assert.equal(clampedMinPlan.chunks.length, 3);
    assert.equal(clampedMinPlan.chunks[0].recordCount, 100);
    assert.equal(clampedMinPlan.chunks[1].recordCount, 100);
    assert.equal(clampedMinPlan.chunks[2].recordCount, 50);

    // Boş veri güvenli biçimde 0 chunk üretir
    const emptyPlan = prepareCatalogImportPlan({
      domain: 'youtube',
      format: 'json',
      rawData: [],
    });
    assert.equal(emptyPlan.chunks.length, 0);
    assert.equal(emptyPlan.totalNormalizedRecords, 0);
  }
);

async function run(): Promise<void> {
  let passed = 0;
  let failed = 0;
  let currentGroup = '';

  for (const tc of tests) {
    if (tc.group !== currentGroup) {
      currentGroup = tc.group;
      console.log(`\n[${currentGroup}]`);
    }
    try {
      await tc.fn();
      passed += 1;
      console.log(`  PASS: ${tc.name}`);
    } catch (err) {
      failed += 1;
      console.error(`  FAIL: ${tc.name}`);
      console.error(err);
    }
  }

  console.log(`\nToplam: ${passed} geçti, ${failed} başarısız (${tests.length} test).`);
  process.exit(failed > 0 ? 1 : 0);
}

void run();
