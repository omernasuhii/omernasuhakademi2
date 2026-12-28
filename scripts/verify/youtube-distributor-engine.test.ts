// FILE: scripts/verify/youtube-distributor-engine.test.ts
import assert from 'node:assert/strict';
import {
  distributeYoutubeVideosAcrossDays,
  extractValidatedYoutubePlaylistId,
  parseIso8601YoutubeDurationToSeconds,
  type YoutubePlaylistVideoItem,
} from '../../functions/src/program/youtube-distributor-engine';

interface TestCase {
  group: string;
  name: string;
  fn: () => void;
}

const tests: TestCase[] = [];

function registerTest(group: string, name: string, fn: () => void): void {
  tests.push({ group, name, fn });
}

function makeVideos(durations: readonly number[], playlistId = 'PL1234567890ABCD'): YoutubePlaylistVideoItem[] {
  return durations.map((mins, idx) => ({
    videoId: `vid_${idx + 1}`,
    position: idx + 1,
    title: `Ders Videosu ${idx + 1}`,
    durationSeconds: mins * 60,
    durationMinutes: mins,
    url: `https://www.youtube.com/watch?v=vid_${idx + 1}&list=${playlistId}`,
    thumbnailUrl: null,
  }));
}

registerTest('1. Playlist ID & SSRF Koruması', 'geçerli URL, watch?v=&list= ve yalın ID kabul edilir; enjeksiyon ve geçersiz dizeler null döner', () => {
  assert.equal(
    extractValidatedYoutubePlaylistId('https://www.youtube.com/playlist?list=PL1234567890abcdef'),
    'PL1234567890abcdef'
  );
  assert.equal(
    extractValidatedYoutubePlaylistId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL_Valid_List-2026'),
    'PL_Valid_List-2026'
  );
  assert.equal(
    extractValidatedYoutubePlaylistId('PL9876543210XYZ'),
    'PL9876543210XYZ'
  );
  assert.equal(extractValidatedYoutubePlaylistId('javascript:alert(1)'), null);
  assert.equal(extractValidatedYoutubePlaylistId('../secret'), null);
  assert.equal(extractValidatedYoutubePlaylistId('https://evil.example.com/playlist?list=PL1234567890abcdef'), null);
  assert.equal(extractValidatedYoutubePlaylistId(''), null);
  assert.equal(extractValidatedYoutubePlaylistId('PL123'), null);
});

registerTest('2. ISO-8601 Süre Ayrıştırıcı', 'PT45S, PT18M20S, PT1H05M10S, P1DT2H ve geçersiz değerleri kesin saniyeye çevirir', () => {
  assert.equal(parseIso8601YoutubeDurationToSeconds('PT45S'), 45);
  assert.equal(parseIso8601YoutubeDurationToSeconds('PT18M20S'), 1100);
  assert.equal(parseIso8601YoutubeDurationToSeconds('PT1H05M10S'), 3910);
  assert.equal(parseIso8601YoutubeDurationToSeconds('P1DT2H'), 93600);
  assert.equal(parseIso8601YoutubeDurationToSeconds('P0D'), 0);
  assert.equal(parseIso8601YoutubeDurationToSeconds('INVALID'), 0);
  assert.equal(parseIso8601YoutubeDurationToSeconds(''), 0);
});

registerTest('3. by_video_count Sıralı Dağıtım & Overflow', '7 videoyu 2 güne 2şer dağıtıp 3 video taşma bilgisini doğru hesaplar', () => {
  const res = distributeYoutubeVideosAcrossDays({
    sourceTitle: 'AYT Matematik Kampı',
    videos: makeVideos([20, 25, 30, 15, 20, 25, 30]),
    mode: 'by_video_count',
    selectedDays: [1, 3],
    maxMinutesPerDay: 90,
    maxVideosPerDay: 2,
  });

  assert.equal(res.blocks.length, 2);
  assert.equal(res.blocks[0].dayOfWeek, 1);
  assert.deepEqual(res.blocks[0].videoIds, ['vid_1', 'vid_2']);
  assert.equal(res.blocks[1].dayOfWeek, 3);
  assert.deepEqual(res.blocks[1].videoIds, ['vid_3', 'vid_4']);
  assert.equal(res.assignedVideoCount, 4);
  assert.equal(res.overflowVideoCount, 3);
  assert.equal(res.overflowStartPosition, 5);
  assert.equal(res.estimatedWeeksNeeded, 2);
});

registerTest('4. by_duration Kapasite & Sıra Koruma', '[30,35,25,40,20] dk videoları 65 dk sınırıyla 3 güne sırayı bozmadan böler', () => {
  const res = distributeYoutubeVideosAcrossDays({
    sourceTitle: 'TYT Fizik',
    videos: makeVideos([30, 35, 25, 40, 20]),
    mode: 'by_duration',
    selectedDays: [1, 2, 3],
    maxMinutesPerDay: 65,
    maxVideosPerDay: 10,
  });

  assert.equal(res.blocks.length, 3);
  assert.deepEqual(res.blocks[0].videoIds, ['vid_1', 'vid_2']);
  assert.equal(res.blocks[0].plannedMinutes, 65);
  assert.deepEqual(res.blocks[1].videoIds, ['vid_3', 'vid_4']);
  assert.equal(res.blocks[1].plannedMinutes, 65);
  assert.deepEqual(res.blocks[2].videoIds, ['vid_5']);
  assert.equal(res.blocks[2].plannedMinutes, 20);
  assert.equal(res.overflowVideoCount, 0);

  let prevEnd = 0;
  for (const blk of res.blocks) {
    assert.ok(blk.videoStartPosition <= blk.videoEndPosition);
    assert.ok(blk.videoStartPosition > prevEnd);
    prevEnd = blk.videoEndPosition;
  }
});

registerTest('5. Tek Uzun Video Sonsuz Döngü Koruması', '150 dk tek video 60 dk günlük sınırda sonsuz döngüye girmeden 1. güne yerleşir', () => {
  const res = distributeYoutubeVideosAcrossDays({
    sourceTitle: 'Genel Tekrar Maratonu',
    videos: makeVideos([150]),
    mode: 'by_duration',
    selectedDays: [1, 2],
    maxMinutesPerDay: 60,
    maxVideosPerDay: 3,
  });

  assert.equal(res.blocks.length, 1);
  assert.equal(res.assignedVideoCount, 1);
  assert.equal(res.blocks[0].dayOfWeek, 1);
  assert.equal(res.blocks[0].plannedMinutes, 150);
  assert.equal(res.overflowVideoCount, 0);
});

registerTest('6. balanced_ai Mevcut Gün Yükü Dengeleme', 'daha boş olan Salı gününe daha fazla video yerleştirir ve 1->4 sırasını korur', () => {
  const res = distributeYoutubeVideosAcrossDays({
    sourceTitle: 'AYT Kimya',
    videos: makeVideos([30, 30, 30, 30]),
    mode: 'balanced_ai',
    selectedDays: [1, 2],
    maxMinutesPerDay: 120,
    maxVideosPerDay: 5,
    existingDayLoadMinutes: { 1: 100, 2: 0 },
  });

  assert.equal(res.blocks.length, 2);
  assert.equal(res.blocks[0].dayOfWeek, 1);
  assert.equal(res.blocks[1].dayOfWeek, 2);
  assert.ok(res.blocks[1].videoCount > res.blocks[0].videoCount);
  assert.equal(res.assignedVideoCount, 4);
  assert.equal(res.overflowVideoCount, 0);
  assert.deepEqual(
    [...res.blocks[0].videoIds, ...res.blocks[1].videoIds],
    ['vid_1', 'vid_2', 'vid_3', 'vid_4']
  );
});

let passed = 0;
let failed = 0;
for (const tc of tests) {
  try {
    tc.fn();
    passed += 1;
    console.log(`PASS [${tc.group}] ${tc.name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL [${tc.group}] ${tc.name}`);
    console.error(err);
  }
}

console.log(`youtube-distributor-engine.test.ts özeti: ${passed}/${tests.length} başarılı, ${failed} başarısız.`);
if (failed > 0) {
  process.exit(1);
}
