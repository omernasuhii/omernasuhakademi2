// FILE: scripts/verify/legacy-data-normalizer.test.ts
import assert from 'node:assert/strict';
import {
  buildDeterministicCatalogId,
  buildTurkishSearchTokens,
  CATALOG_IMPORT_DOMAINS,
  chunkKnowledgeDocumentForRag,
  computeCanonicalSha256,
  computeDryRunDiff,
  computeLevelBlueprintSummary,
  extractYoutubeChannelIdentity,
  extractYoutubePlaylistId,
  inferDefaultTrackAndElective,
  isCatalogImportDomain,
  isPublicMarketingRagDocument,
  normalizeCurriculumImportPayload,
  normalizeRagKnowledgePayload,
  normalizeTercihDepartmentsPayload,
  normalizeTrackList,
  normalizeYoutubeResourcesPayload,
  parseCsvRows,
  sanitizeSafeHttpUrl,
  sha256HexSync,
  slugifyTurkishKey,
  type HashableCatalogRecord,
} from '../../src/lib/utils/legacy-data-normalizer';

interface TestCase {
  group: string;
  name: string;
  fn: () => void;
}

const tests: TestCase[] = [];

function registerTest(group: string, name: string, fn: () => void): void {
  tests.push({ group, name, fn });
}

// ============================================================================
// Grup 1: catalog-key-utils (SHA-256, Türkçe Slug, Deterministik ID, CSV)
// ============================================================================

registerTest(
  '1. catalog-key-utils',
  'FIPS 180-4 SHA-256 resmi vektörlerini ve Türkçe UTF-8 kararlılığını doğrular',
  () => {
    assert.equal(
      sha256HexSync(''),
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
    );
    assert.equal(
      sha256HexSync('abc'),
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    );

    const trHash1 = sha256HexSync('Çözünürlük Dengesi — İleri Düzey');
    const trHash2 = sha256HexSync('Çözünürlük Dengesi — İleri Düzey');
    assert.match(trHash1, /^[a-f0-9]{64}$/);
    assert.equal(trHash1, trHash2);
  }
);

registerTest(
  '1. catalog-key-utils',
  'computeCanonicalSha256 anahtar sırasından ve undefined alanlardan bağımsızdır, dizi sırasına duyarlıdır',
  () => {
    const h1 = computeCanonicalSha256({
      b: 2,
      a: 1,
      nested: { z: true, y: null },
      skip: undefined,
    });
    const h2 = computeCanonicalSha256({
      a: 1,
      nested: { y: null, z: true },
      b: 2,
    });
    assert.equal(h1, h2);

    const arrHash1 = computeCanonicalSha256({ arr: [1, 2] });
    const arrHash2 = computeCanonicalSha256({ arr: [2, 1] });
    assert.notEqual(arrHash1, arrHash2);
  }
);

registerTest(
  '1. catalog-key-utils',
  'Türkçe slug dönüşümünü ve uzun başlık çakışma korumalı deterministik ID üretimini doğrular',
  () => {
    assert.equal(
      slugifyTurkishKey('Çözünürlük Dengesi — İleri Düzey (11. Sınıf)'),
      'cozunurluk-dengesi-ileri-duzey-11-sinif'
    );
    assert.equal(
      slugifyTurkishKey('İSTANBUL IŞIK ÜNİVERSİTESİ'),
      'istanbul-isik-universitesi'
    );

    const longTitleA = `Çok Uzun Konu Başlığı ${'a'.repeat(110)}1`;
    const longTitleB = `Çok Uzun Konu Başlığı ${'a'.repeat(110)}2`;
    const idA = buildDeterministicCatalogId('top', ['AYT', 'Matematik', longTitleA], 64);
    const idB = buildDeterministicCatalogId('top', ['AYT', 'Matematik', longTitleB], 64);

    assert.equal(idA.length <= 64, true);
    assert.equal(idB.length <= 64, true);
    assert.match(idA, /^[a-z0-9_-]+$/);
    assert.match(idB, /^[a-z0-9_-]+$/);
    assert.notEqual(idA, idB);
  }
);

registerTest(
  '1. catalog-key-utils',
  'Türkçe Excel (;) BOM/çok-satırlı/kaçışlı CSV ve standart (,) CSV ayrıştırmasını doğrular',
  () => {
    const excelCsv = [
      '\uFEFFseviye;ders;konu;aciklama',
      'TYT;Matematik;"Fonksiyonlar; Temel";"Birinci satır ""vurgulu""\nikinci satır"',
      '',
      'AYT;Fizik;Atışlar;Kısa not',
    ].join('\r\n');

    const parsedSemi = parseCsvRows(excelCsv);
    assert.equal(parsedSemi.delimiter, ';');
    assert.deepEqual(parsedSemi.headers, ['seviye', 'ders', 'konu', 'aciklama']);
    assert.equal(parsedSemi.rows.length, 2);
    assert.equal(parsedSemi.rows[0]?.rowNumber, 2);
    assert.equal(parsedSemi.rows[0]?.values['konu'], 'Fonksiyonlar; Temel');
    assert.equal(
      parsedSemi.rows[0]?.values['aciklama'],
      'Birinci satır "vurgulu"\nikinci satır'
    );
    assert.equal(parsedSemi.rows[1]?.rowNumber, 5);

    const commaCsv = 'level,subject,topic\nLGS,Fen Bilimleri,Mevsimler ve İklim\n';
    const parsedComma = parseCsvRows(commaCsv);
    assert.equal(parsedComma.delimiter, ',');
    assert.equal(parsedComma.rows.length, 1);
    assert.equal(parsedComma.rows[0]?.values['topic'], 'Mevsimler ve İklim');
  }
);

// ============================================================================
// Grup 2: Müfredat & Alt Konu Normalizasyonu
// ============================================================================

registerTest(
  '2. curriculum-normalizer',
  'CSV girişinde tekrarlı konuyu kayıpsız birleştirir, mükerrer alt konuyu atlar ve eksik satırı raporlar',
  () => {
    const csv = [
      'seviye;ders;konu;alt_konu;alan;soru_sayisi;sinav_suresi_dk',
      'AYT;Matematik;Türev;Limit ve Süreklilik|Türev Alma Kuralları;SAY;40;180',
      'AYT;Matematik;Türev;Türev Alma Kuralları|Ekstremum Noktaları;EA;40;180',
      'AYT;;Eksik Ders Satırı;;SAY;40;180',
    ].join('\n');

    const res = normalizeCurriculumImportPayload({ format: 'csv', payloadText: csv });

    assert.equal(res.topics.length, 1);
    assert.equal(res.stats.mergedDuplicateTopics, 1);
    assert.equal(res.stats.skippedDuplicateSubtopics, 1);
    assert.equal(
      res.warnings.some((w) => w.code === 'DUPLICATE_TOPIC_MERGED'),
      true
    );

    const mergedTopic = res.topics[0];
    assert.ok(mergedTopic);
    assert.deepEqual(
      mergedTopic.subtopics.map((s) => s.title),
      ['Limit ve Süreklilik', 'Türev Alma Kuralları', 'Ekstremum Noktaları']
    );
    assert.deepEqual(mergedTopic.applicableTrackIds, ['EA', 'SAY']);

    assert.equal(res.invalidRows.length, 1);
    assert.equal(res.invalidRows[0]?.code, 'MISSING_SUBJECT');
    assert.equal(res.invalidRows[0]?.rowNumber, 4);
  }
);

registerTest(
  '2. curriculum-normalizer',
  'eski iç-içe ağaç JSON biçimini idempotent ID ve contentHash ile normalize eder',
  () => {
    const legacyTree = {
      TYT: {
        Türkçe: [
          {
            title: 'Paragraf',
            subtopics: ['Ana Düşünce', 'Yardımcı Düşünce'],
            estimatedMinutes: 90,
          },
        ],
      },
    };

    const run1 = normalizeCurriculumImportPayload({ format: 'json', rawData: legacyTree });
    const run2 = normalizeCurriculumImportPayload({ format: 'json', rawData: legacyTree });

    assert.equal(run1.levels.length, 1);
    assert.equal(run1.subjects.length, 1);
    assert.equal(run1.topics.length, 1);
    assert.equal(run1.topics[0]?.subtopics.length, 2);
    assert.deepEqual(
      run1.levels.map((l) => ({ id: l.id, contentHash: l.contentHash })),
      run2.levels.map((l) => ({ id: l.id, contentHash: l.contentHash }))
    );
    assert.deepEqual(
      run1.subjects.map((s) => ({ id: s.id, contentHash: s.contentHash })),
      run2.subjects.map((s) => ({ id: s.id, contentHash: s.contentHash }))
    );
    assert.deepEqual(
      run1.topics.map((t) => ({ id: t.id, contentHash: t.contentHash })),
      run2.topics.map((t) => ({ id: t.id, contentHash: t.contentHash }))
    );
  }
);

registerTest(
  '2. curriculum-normalizer',
  'bozuk JSON metninde hata fırlatmadan INVALID_JSON döner',
  () => {
    const res = normalizeCurriculumImportPayload({
      format: 'json',
      payloadText: '{ bozuk json',
    });

    assert.equal(res.levels.length, 0);
    assert.equal(res.subjects.length, 0);
    assert.equal(res.topics.length, 0);
    assert.equal(res.invalidRows.length, 1);
    assert.equal(res.invalidRows[0]?.code, 'INVALID_JSON');
  }
);

// ============================================================================
// Grup 3: AYT Alan & Seçmeli (din_kulturu / felsefe_grubu) Koruması
// ============================================================================

registerTest(
  '3. ayt-tracks-and-elective',
  'normalizeTrackList ve inferDefaultTrackAndElective alan ile seçmeli çıkarımını doğru yapar',
  () => {
    assert.deepEqual(
      normalizeTrackList('Sayısal, Eşit Ağırlık | TM / SAY'),
      ['EA', 'SAY']
    );

    const fizikRule = inferDefaultTrackAndElective('AYT', 'Fizik');
    assert.deepEqual(fizikRule.applicableTrackIds, ['SAY']);
    assert.equal(fizikRule.electiveGroup, null);

    const dinRule = inferDefaultTrackAndElective('AYT', 'Din Kültürü ve Ahlak Bilgisi');
    assert.equal(dinRule.electiveGroup, 'din_kulturu');
    assert.deepEqual(dinRule.applicableTrackIds, ['SOZ']);

    const felsefeRule = inferDefaultTrackAndElective('AYT', 'Seçmeli Felsefe Grubu');
    assert.equal(felsefeRule.electiveGroup, 'felsefe_grubu');

    const overridden = inferDefaultTrackAndElective('AYT', 'Fizik', ['EA']);
    assert.deepEqual(overridden.applicableTrackIds, ['EA']);
  }
);

registerTest(
  '3. ayt-tracks-and-elective',
  'computeLevelBlueprintSummary seçmeli ders çifte sayımını önler ve metronom ritmini hesaplar',
  () => {
    const summary = computeLevelBlueprintSummary({
      defaultDurationMinutes: 180,
      subjects: [
        {
          id: 'sub_ayt_mat',
          levelId: 'lvl_ayt',
          title: 'Matematik',
          normalizedTitle: 'matematik',
          orderIndex: 1,
          questionCount: 40,
          applicableTrackIds: ['EA', 'SAY'],
          electiveGroup: null,
          isActive: true,
          isDeleted: false,
          contentHash: 'h1',
        },
        {
          id: 'sub_ayt_din',
          levelId: 'lvl_ayt',
          title: 'Din Kültürü ve Ahlak Bilgisi',
          normalizedTitle: 'din-kulturu-ve-ahlak-bilgisi',
          orderIndex: 2,
          questionCount: 6,
          applicableTrackIds: ['SOZ'],
          electiveGroup: 'din_kulturu',
          isActive: true,
          isDeleted: false,
          contentHash: 'h2',
        },
        {
          id: 'sub_ayt_felsefe_ek',
          levelId: 'lvl_ayt',
          title: 'Ek Felsefe Grubu',
          normalizedTitle: 'ek-felsefe-grubu',
          orderIndex: 3,
          questionCount: 6,
          applicableTrackIds: ['SOZ'],
          electiveGroup: 'felsefe_grubu',
          isActive: true,
          isDeleted: false,
          contentHash: 'h3',
        },
      ],
    });

    assert.equal(summary.totalQuestionCount, 52);
    assert.equal(summary.effectiveQuestionsPerStudent, 46);
    assert.equal(summary.rhythmTickSeconds, 235);
  }
);

// ============================================================================
// Grup 4: YouTube Kanal & Oynatma Listesi Normalizasyonu
// ============================================================================

registerTest(
  '4. youtube-normalizer',
  'playlist ID, kanal kimliği ve XSS URL güvenlik filtresini doğru uygular',
  () => {
    assert.equal(
      extractYoutubePlaylistId('https://www.youtube.com/playlist?list=PL1234567890abcdef'),
      'PL1234567890abcdef'
    );
    assert.equal(
      extractYoutubePlaylistId(
        'https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL_xyz-987654321&index=2'
      ),
      'PL_xyz-987654321'
    );
    assert.equal(
      extractYoutubeChannelIdentity('https://www.youtube.com/@MertHoca').channelHandle,
      '@MertHoca'
    );
    assert.equal(
      extractYoutubeChannelIdentity('https://www.youtube.com/channel/UC1234567890abcdefghij')
        .channelId,
      'UC1234567890abcdefghij'
    );
    assert.equal(sanitizeSafeHttpUrl('javascript:alert(1)'), null);
    assert.equal(sanitizeSafeHttpUrl('data:text/html;base64,abc'), null);
  }
);

registerTest(
  '4. youtube-normalizer',
  'birleşik { channels, playlists } JSON içinde tekilleştirme yapar ve zararlı URL satırını reddeder',
  () => {
    const res = normalizeYoutubeResourcesPayload({
      format: 'json',
      rawData: {
        channels: [
          {
            title: 'Kanal A',
            url: 'https://www.youtube.com/@KanalA',
            subject: 'Matematik',
            levels: ['TYT'],
          },
          {
            title: 'Zararlı Kanal',
            url: 'javascript:alert(1)',
          },
        ],
        playlists: [
          {
            title: 'Matematik Kampı',
            channelName: 'Kanal A',
            url: 'https://www.youtube.com/playlist?list=PL1234567890abcdef',
            levels: ['TYT'],
            tags: ['temel'],
          },
          {
            title: 'Matematik Kampı Güncel',
            channelName: 'Kanal A',
            playlistId: 'PL1234567890abcdef',
            levels: ['AYT'],
            tags: ['kamp'],
          },
        ],
      },
    });

    assert.equal(res.stats.channelCount, 1);
    assert.equal(res.stats.playlistCount, 1);
    assert.equal(res.stats.mergedDuplicates, 1);
    assert.equal(res.invalidRows.length, 1);
    assert.equal(
      res.items.some((item) => item.url.startsWith('javascript:')),
      false
    );

    const playlist = res.items.find((item) => item.resourceType === 'youtube_playlist');
    assert.ok(playlist);
    assert.deepEqual(playlist.levelCodes, ['AYT', 'TYT']);
    assert.deepEqual(playlist.tags, ['kamp', 'temel']);
  }
);

// ============================================================================
// Grup 5: Tercih Robotu Normalizasyonu & Türkçe Arama Belirteçleri
// ============================================================================

registerTest(
  '5. tercih-normalizer',
  'buildTurkishSearchTokens durak kelimeleri eler ve ASCII arama belirteçleri üretir',
  () => {
    const tokens = buildTurkishSearchTokens([
      'İstanbul Teknik Üniversitesi',
      'Bilgisayar Mühendisliği',
      've',
      'SAY',
    ]);

    for (const expected of [
      'istanbul',
      'teknik',
      'universitesi',
      'bilgisayar',
      'muhendisligi',
      'say',
    ]) {
      assert.equal(tokens.includes(expected), true, `Token eksik: ${expected}`);
    }
    assert.equal(tokens.includes('ve'), false);
  }
);

registerTest(
  '5. tercih-normalizer',
  'Türkçe ondalık puan, binlik başarı sırası, ÖSYM kodu ve geçersiz satır raporlamasını doğrular',
  () => {
    const csv = [
      'program_kodu;universite;sehir;bolum;puan_turu;taban_puan;basari_sirasi;kontenjan',
      '105510123;İstanbul Teknik Üniversitesi;İstanbul;Bilgisayar Mühendisliği;SAY;"528,45";"1.450";110',
      ';Aksaray Üniversitesi;Aksaray;Psikolojik Danışmanlık ve Rehberlik;EA;Dolmadı;--;60',
      ';Ankara Üniversitesi;Ankara;;SAY;400;50000;50',
    ].join('\n');

    const res = normalizeTercihDepartmentsPayload({ format: 'csv', payloadText: csv });

    assert.equal(res.items.length, 2);
    assert.equal(res.invalidRows.length, 1);

    const itu = res.items[0];
    assert.ok(itu);
    assert.equal(itu.id, 'dep_105510123');
    assert.equal(itu.minScore, 528.45);
    assert.equal(itu.minRank, 1450);
    assert.equal(itu.quota, 110);
    assert.equal(itu.scoreType, 'SAY');
    assert.equal(itu.searchTokens.includes('istanbul'), true);
    assert.equal(itu.searchTokens.includes('bilgisayar'), true);

    const aksaray = res.items[1];
    assert.ok(aksaray);
    assert.equal(aksaray.minScore, null);
    assert.equal(aksaray.minRank, null);
    assert.equal(aksaray.scoreType, 'EA');
    assert.equal(aksaray.citySlug, 'aksaray');
    assert.equal(aksaray.id.startsWith('dep_'), true);
  }
);

// ============================================================================
// Grup 6: SHA-256 RAG Parçalayıcı & Pazarlama Metni Filtresi
// ============================================================================

registerTest(
  '6. rag-chunker',
  'isPublicMarketingRagDocument pazarlama metinlerini eler ve panel içi rehberliği kabul eder',
  () => {
    assert.equal(
      isPublicMarketingRagDocument({
        sourceKey: 'landing-hero',
        category: 'marketing',
        title: 'Ana Sayfa',
      }),
      true
    );
    assert.equal(
      isPublicMarketingRagDocument({
        sourceKey: 'vitrin-fiyatlar',
        isPublicMarketing: true,
      }),
      true
    );
    assert.equal(
      isPublicMarketingRagDocument({
        sourceKey: 'panel-program-rehberi',
        category: 'academic_guide',
        audienceRoles: ['student', 'coach'],
        title: 'Haftalık Program Kullanımı',
      }),
      false
    );
  }
);

registerTest(
  '6. rag-chunker',
  '2400+ karakterlik Türkçe metni örtüşmeli parçalara böler ve SHA-256 hash kararlılığını korur',
  () => {
    const paragraphs: string[] = [];
    for (let i = 1; i <= 18; i += 1) {
      paragraphs.push(
        `Bölüm ${i}: Öğrencinin haftalık deneme analizinde matematik, fen ve paragraf netlerinin zaman baskısı altındaki dağılımı düzenli olarak incelenir. Koçluk görüşmesinde eksik alt konular önceliklendirilir ve tekrar planına eklenir.`
      );
    }
    const longContent = paragraphs.join('\n\n');
    assert.equal(longContent.length >= 2400, true);

    const doc = {
      sourceKey: 'kocluk-analiz-rehberi',
      title: 'Koçluk Deneme Analiz Rehberi',
      category: 'coaching',
      audienceRoles: ['coach', 'student'],
      content: longContent,
    };

    const opts = { minChunkChars: 600, maxChunkChars: 900, overlapChars: 100 };
    const chunks1 = chunkKnowledgeDocumentForRag(doc, opts);
    const chunks2 = chunkKnowledgeDocumentForRag(doc, opts);

    assert.equal(chunks1.length >= 3, true);
    for (let i = 0; i < chunks1.length; i += 1) {
      const c = chunks1[i];
      assert.ok(c);
      assert.equal(c.charLength <= 900, true);
      assert.equal(c.chunkIndex, i);
      assert.equal(c.totalChunks, chunks1.length);
      assert.equal(c.id, chunks2[i]?.id);
      assert.equal(c.contentHash, chunks2[i]?.contentHash);
    }

    for (let i = 0; i < chunks1.length - 1; i += 1) {
      const curr = chunks1[i]?.content ?? '';
      const next = chunks1[i + 1]?.content ?? '';
      const tailProbe = curr.slice(-45).trim();
      const words = tailProbe.split(/\s+/).filter((w) => w.length >= 4);
      const hasOverlap = words.some((word) => next.slice(0, 180).includes(word));
      assert.equal(hasOverlap, true, `Parça ${i} ile ${i + 1} arasında örtüşme bulunamadı`);
    }

    const modified = chunkKnowledgeDocumentForRag(
      { ...doc, content: longContent.replace('Bölüm 1:', 'Bölüm 1 (Güncel):') },
      opts
    );
    assert.notEqual(modified[0]?.contentHash, chunks1[0]?.contentHash);
  }
);

registerTest(
  '6. rag-chunker',
  'normalizeRagKnowledgePayload pazarlama belgesini ve boş içerikli satırı ayıklar',
  () => {
    const res = normalizeRagKnowledgePayload({
      format: 'json',
      rawData: [
        {
          sourceKey: 'public-home-promo',
          title: 'Vitrin Kampanya',
          content: 'Hemen kayıt olun!',
        },
        {
          sourceKey: 'student-pomodoro-guide',
          title: 'Odaklanma Zamanlayıcı Kullanımı',
          category: 'study_guide',
          audienceRoles: ['student'],
          content: 'Günlük çalışma bloklarını 50 dakika odak ve 10 dakika mola olarak planlayın.',
        },
        {
          sourceKey: 'empty-row',
          title: 'İçeriksiz Başlık',
          content: '   ',
        },
      ],
    });

    assert.equal(res.stats.skippedMarketingDocs, 1);
    assert.equal(
      res.warnings.some((w) => w.code === 'SKIPPED_PUBLIC_MARKETING_DOC'),
      true
    );
    assert.equal(res.invalidRows.length, 1);
    assert.equal(res.chunks.length, 1);
    assert.equal(res.chunks[0]?.sourceKey, 'student-pomodoro-guide');
  }
);

// ============================================================================
// Grup 7: computeDryRunDiff ve CatalogImportDomain Koruması
// ============================================================================

registerTest(
  '7. dry-run-diff-and-domain',
  'computeDryRunDiff Map ve Record sözlükleriyle create/update/unchanged/invalid sayılarını doğru hesaplar',
  () => {
    const existingEntries: Array<[string, string]> = [
      ['id-1', 'h-1'],
      ['id-2', 'h-2'],
      ['id-3', 'h-3'],
      ['id-4', 'h-4'],
      ['id-5', 'h-5'],
      ['id-6', 'h-6-old'],
      ['id-old-1', 'h-old-1'],
      ['id-old-2', 'h-old-2'],
    ];
    const existingMap = new Map<string, string>(existingEntries);
    const existingRecord: Record<string, string> = Object.fromEntries(existingEntries);

    const incoming: HashableCatalogRecord[] = [
      { id: 'id-1', contentHash: 'h-1' },
      { id: 'id-2', contentHash: 'h-2' },
      { id: 'id-3', contentHash: 'h-3' },
      { id: 'id-4', contentHash: 'h-4' },
      { id: 'id-5', contentHash: 'h-5' },
      { id: 'id-6', contentHash: 'h-6-new' },
      { id: 'id-new-1', contentHash: 'h-new-1' },
      { id: 'id-new-2', contentHash: 'h-new-2' },
    ];

    for (const diff of [
      computeDryRunDiff(incoming, existingMap, 1),
      computeDryRunDiff(incoming, existingRecord, 1),
    ]) {
      assert.deepEqual(diff.summary, {
        toCreate: 2,
        toUpdate: 1,
        unchanged: 5,
        invalid: 1,
        totalIncoming: 8,
      });
      assert.equal(diff.createItems.length, 2);
      assert.equal(diff.updateItems.length, 1);
      assert.equal(diff.unchangedIds.length, 5);
    }
  }
);

registerTest(
  '7. dry-run-diff-and-domain',
  'gelen dizide aynı ID tekrarında son kaydı esas alır ve CatalogImportDomain tip koruyucusunu doğrular',
  () => {
    const existingMap = new Map<string, string>([['dup-1', 'hash-v2']]);
    const diff = computeDryRunDiff(
      [
        { id: 'dup-1', contentHash: 'hash-v1' },
        { id: 'dup-1', contentHash: 'hash-v2' },
        { id: 'new-1', contentHash: 'hash-n1' },
      ],
      existingMap
    );

    assert.equal(diff.summary.totalIncoming, 2);
    assert.equal(diff.summary.unchanged, 1);
    assert.equal(diff.summary.toCreate, 1);
    assert.equal(diff.summary.toUpdate, 0);

    assert.deepEqual(CATALOG_IMPORT_DOMAINS, ['curriculum', 'youtube', 'tercih', 'rag']);
    for (const domain of ['curriculum', 'youtube', 'tercih', 'rag']) {
      assert.equal(isCatalogImportDomain(domain), true);
    }
    for (const invalid of ['social_media', '', null, 123]) {
      assert.equal(isCatalogImportDomain(invalid), false);
    }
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
  `\nlegacy-data-normalizer.test.ts özeti: ${passed}/${tests.length} başarılı, ${failed} başarısız.`
);

if (failed > 0) {
  process.exit(1);
}
