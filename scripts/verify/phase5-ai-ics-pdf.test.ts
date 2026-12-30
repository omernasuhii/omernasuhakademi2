// FILE: scripts/verify/phase5-ai-ics-pdf.test.ts
import assert from 'node:assert/strict';
import { sanitizeClientDiagramSvg } from '../../src/components/ai/SvgDiagramAndTtsPlayer';
import {
  buildIcsCalendarContent,
  createCalendarFeedToken,
  verifyCalendarFeedToken,
} from '../../functions/src/appointments/calendar-ics.functions';
import { buildTurkishPeriodicReportPdfBuffer } from '../../functions/src/utils/turkish-ttf-pdf-builder';

let passed = 0;

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  await fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

async function run(): Promise<void> {
  console.log('Phase 5 — SVG+TTS Sanitizer, Token .ics Calendar & Turkish TTF PDF Verification');

  await test('sanitizeClientDiagramSvg keeps valid SVG and strips XSS vectors (<script>, on*, javascript:)', () => {
    const dirty =
      '<svg viewBox="0 0 200 100" onload="alert(1)"><script>evil()</script>' +
      '<circle cx="50" cy="50" r="30" onclick="steal()" />' +
      '<a href="javascript:alert(2)"><text x="10" y="20">ABC</text></a></svg>';
    const clean = sanitizeClientDiagramSvg(dirty);
    assert.ok(clean !== null);
    assert.ok(clean.startsWith('<svg'));
    assert.ok(clean.endsWith('</svg>'));
    assert.ok(!clean.toLowerCase().includes('<script'));
    assert.ok(!clean.toLowerCase().includes('onload='));
    assert.ok(!clean.toLowerCase().includes('onclick='));
    assert.ok(!clean.toLowerCase().includes('javascript:'));
    assert.equal(sanitizeClientDiagramSvg('<div>not svg</div>'), null);
  });

  await test('createCalendarFeedToken and verifyCalendarFeedToken enforce user binding and expiry', () => {
    const token = createCalendarFeedToken('stu_user_1', Date.now() + 60_000);
    assert.deepEqual(verifyCalendarFeedToken(token, 'stu_user_1'), {
      valid: true,
      userId: 'stu_user_1',
    });
    assert.equal(verifyCalendarFeedToken(token, 'stu_other').valid, false);
    assert.equal(verifyCalendarFeedToken(`${token}tamper`, 'stu_user_1').valid, false);

    const expired = createCalendarFeedToken('stu_user_1', Date.now() - 1000);
    assert.equal(verifyCalendarFeedToken(expired, 'stu_user_1').valid, false);
  });

  await test('buildIcsCalendarContent produces valid RFC 5545 VCALENDAR with CRLF and escaping', () => {
    const ics = buildIcsCalendarContent('FocusON Takvim', [
      {
        uid: 'appt_1',
        summary: 'Koçluk Görüşmesi, Haftalık; Plan',
        description: 'Hedef kontrolü\nDeneme analizi',
        location: 'https://meet.google.com/abc-defg-hij',
        startUtc: new Date('2026-12-30T10:00:00.000Z'),
        endUtc: new Date('2026-12-30T10:45:00.000Z'),
        categories: 'Randevu',
      },
    ]);
    assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
    assert.ok(ics.includes('X-WR-TIMEZONE:Europe/Istanbul\r\n'));
    assert.ok(ics.includes('SUMMARY:Koçluk Görüşmesi\\, Haftalık\\; Plan\r\n'));
    assert.ok(ics.includes('DESCRIPTION:Hedef kontrolü\\nDeneme analizi\r\n'));
    assert.ok(ics.includes('DTSTART:20261230T100000Z\r\n'));
    assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  });

  await test('buildTurkishPeriodicReportPdfBuffer embeds TrueType Turkish font and generates valid PDF binary', async () => {
    const buf = await buildTurkishPeriodicReportPdfBuffer({
      reportId: 'weekly_stu1_2026-12-23',
      studentName: 'Çağrı Şahin Öğütçü',
      coachName: 'İbrahim Gökhan Işık',
      periodType: 'weekly',
      periodStart: '2026-12-23',
      periodEnd: '2026-12-29',
      metrics: [
        { label: 'Program Tamamlama Oranı', value: '%92 (23/25)' },
        { label: 'Çözülen Soru Sayısı', value: '640 soru' },
      ],
      coachEvaluation: 'Öğrencinin haftalık çalışma düzeni ve deneme analizi çok güçlü ilerledi.',
      nextPeriodTargets: ['Üçgenler ve Türev tekrarlarını eksiksiz tamamla', 'En az 2 TYT denemesi çöz'],
      generatedAtIso: '2026-12-30',
    });

    assert.ok(Buffer.isBuffer(buf));
    assert.equal(buf.subarray(0, 5).toString('ascii'), '%PDF-');
    // Gömülü TrueType subset font içeren PDF en az ~15KB olmalıdır
    assert.ok(buf.length > 10_000, `Expected embedded TTF PDF > 10KB, got ${buf.length} bytes`);
  });

  console.log(`All ${passed} Phase 5 assertions passed.`);
}

void run();
