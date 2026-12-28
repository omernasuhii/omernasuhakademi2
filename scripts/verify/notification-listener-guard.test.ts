// FILE: scripts/verify/notification-listener-guard.test.ts
import assert from 'node:assert/strict';
import {
  evaluateInitialLoadAndSelectToasts,
  formatNotificationBadgeCount,
  formatNotificationRelativeTime,
  isWithinQuietHours,
  sanitizeNotificationActionUrl,
  type UserNotificationItem,
} from '../../src/lib/utils/notification-listener-guard';

function makeNotification(
  overrides: Partial<UserNotificationItem> = {}
): UserNotificationItem {
  return {
    id: 'notif-1',
    userId: 'user-1',
    title: 'Deneme Sonucu Açıklandı',
    body: 'TYT deneme analizin hazırlandı.',
    category: 'exam',
    read: false,
    urgent: false,
    actionUrl: '/ogrenci/denemeler',
    createdAtMs: 1_700_000_000_000,
    ...overrides,
  };
}

const tests: Array<{ name: string; run: () => void }> = [];

function registerTest(name: string, run: () => void): void {
  tests.push({ name, run });
}

registerTest(
  'Test 1: Initial snapshot with unread notifications produces ZERO toasts and seeds seenIds',
  () => {
    const initialItems = [
      makeNotification({ id: 'n-1', read: false }),
      makeNotification({ id: 'n-2', read: false }),
      makeNotification({ id: 'n-3', read: true }),
    ];

    const res = evaluateInitialLoadAndSelectToasts({
      hasReceivedInitialSnapshot: false,
      previousSeenIds: new Set<string>(),
      items: initialItems,
      changes: initialItems.map((item) => ({ type: 'added', id: item.id, read: item.read })),
      isInQuietHours: false,
    });

    assert.equal(res.nextHasReceivedInitialSnapshot, true);
    assert.equal(res.toastsToTrigger.length, 0);
    assert.equal(res.nextSeenIds.has('n-1'), true);
    assert.equal(res.nextSeenIds.has('n-2'), true);
    assert.equal(res.nextSeenIds.has('n-3'), true);
  }
);

registerTest(
  'Test 2: Post-initial arrival triggers toast only for newly added unread items and skips modified items',
  () => {
    const seen = new Set<string>(['n-1', 'n-2']);
    const n1Modified = makeNotification({ id: 'n-1', read: true });
    const n2Modified = makeNotification({ id: 'n-2', read: false, title: 'Güncellendi' });
    const n4AlreadyRead = makeNotification({ id: 'n-4', read: true });
    const n5NewUnread = makeNotification({
      id: 'n-5',
      read: false,
      title: 'Yeni Randevu',
      createdAtMs: 1_700_000_100_000,
    });

    const res = evaluateInitialLoadAndSelectToasts({
      hasReceivedInitialSnapshot: true,
      previousSeenIds: seen,
      items: [n5NewUnread, n4AlreadyRead, n2Modified, n1Modified],
      changes: [
        { type: 'modified', id: 'n-1', read: true },
        { type: 'modified', id: 'n-2', read: false },
        { type: 'added', id: 'n-4', read: true },
        { type: 'added', id: 'n-5', read: false },
      ],
      isInQuietHours: false,
    });

    assert.equal(res.toastsToTrigger.length, 1);
    assert.equal(res.toastsToTrigger[0]?.id, 'n-5');
    assert.equal(res.nextSeenIds.has('n-4'), true);
    assert.equal(res.nextSeenIds.has('n-5'), true);
  }
);

registerTest(
  'Test 3: Batch flood cap (maxBatchToasts = 2) keeps only 2 newest toasts while recording all IDs',
  () => {
    const seen = new Set<string>(['old-1']);
    const incoming = [1, 2, 3, 4, 5].map((idx) =>
      makeNotification({
        id: `batch-${idx}`,
        read: false,
        createdAtMs: 1_700_000_000_000 + idx * 1_000,
      })
    );

    const res = evaluateInitialLoadAndSelectToasts({
      hasReceivedInitialSnapshot: true,
      previousSeenIds: seen,
      items: incoming,
      changes: incoming.map((item) => ({ type: 'added', id: item.id, read: false })),
      isInQuietHours: false,
      maxBatchToasts: 2,
    });

    assert.deepEqual(
      res.toastsToTrigger.map((item) => item.id),
      ['batch-5', 'batch-4']
    );
    for (const item of incoming) {
      assert.equal(res.nextSeenIds.has(item.id), true);
    }
  }
);

registerTest(
  'Test 4: Quiet hours (Europe/Istanbul 23:00-07:00) mute normal toasts but allow urgent toasts and record seenIds',
  () => {
    const istanbul0200Utc = Date.UTC(2026, 2, 10, 23, 30, 0); // 02:30 Europe/Istanbul
    const istanbul1400Utc = Date.UTC(2026, 2, 10, 11, 0, 0); // 14:00 Europe/Istanbul
    assert.equal(isWithinQuietHours(istanbul0200Utc), true);
    assert.equal(isWithinQuietHours(istanbul1400Utc), false);

    const normalItem = makeNotification({ id: 'q-normal', read: false, urgent: false });
    const urgentItem = makeNotification({
      id: 'q-urgent',
      read: false,
      urgent: true,
      createdAtMs: 1_700_000_500_000,
    });

    const quietRes = evaluateInitialLoadAndSelectToasts({
      hasReceivedInitialSnapshot: true,
      previousSeenIds: new Set<string>(),
      items: [urgentItem, normalItem],
      changes: [
        { type: 'added', id: 'q-urgent', read: false },
        { type: 'added', id: 'q-normal', read: false },
      ],
      nowMs: istanbul0200Utc,
    });

    assert.deepEqual(
      quietRes.toastsToTrigger.map((item) => item.id),
      ['q-urgent']
    );
    assert.equal(quietRes.nextSeenIds.has('q-normal'), true);

    const morningRes = evaluateInitialLoadAndSelectToasts({
      hasReceivedInitialSnapshot: true,
      previousSeenIds: quietRes.nextSeenIds,
      items: [urgentItem, normalItem],
      changes: [],
      nowMs: istanbul1400Utc,
    });
    assert.equal(morningRes.toastsToTrigger.length, 0);
  }
);

registerTest(
  'Test 5: sanitizeNotificationActionUrl rejects javascript/https/protocol-relative URLs and preserves internal routes',
  () => {
    assert.equal(sanitizeNotificationActionUrl('javascript:alert(1)'), null);
    assert.equal(sanitizeNotificationActionUrl('https://evil.example/phish'), null);
    assert.equal(sanitizeNotificationActionUrl('http://evil.example'), null);
    assert.equal(sanitizeNotificationActionUrl('//evil.example/steal'), null);
    assert.equal(sanitizeNotificationActionUrl('ogrenci/program'), null);
    assert.equal(sanitizeNotificationActionUrl('  /ogrenci/program  '), '/ogrenci/program');
    assert.equal(sanitizeNotificationActionUrl('/koc/talepler?tab=pending'), '/koc/talepler?tab=pending');
  }
);

registerTest(
  'Test 6: formatNotificationBadgeCount and formatNotificationRelativeTime return expected outputs',
  () => {
    assert.equal(formatNotificationBadgeCount(0), null);
    assert.equal(formatNotificationBadgeCount(-3), null);
    assert.equal(formatNotificationBadgeCount(4), '4');
    assert.equal(formatNotificationBadgeCount(9), '9');
    assert.equal(formatNotificationBadgeCount(10), '9+');
    assert.equal(formatNotificationBadgeCount(42), '9+');

    const now = 1_700_000_000_000;
    assert.equal(formatNotificationRelativeTime(now - 20_000, now), 'Az önce');
    assert.equal(formatNotificationRelativeTime(now - 15 * 60_000, now), '15 dk önce');
    assert.equal(formatNotificationRelativeTime(now - 3 * 3_600_000, now), '3 sa önce');
    assert.equal(formatNotificationRelativeTime(now - 25 * 3_600_000, now), 'Dün');
  }
);

let failedCount = 0;
for (const entry of tests) {
  try {
    entry.run();
    console.log(`PASS: ${entry.name}`);
  } catch (error) {
    failedCount += 1;
    console.error(`FAIL: ${entry.name}`);
    console.error(error);
  }
}

if (failedCount > 0) {
  console.error(`\n${failedCount} / ${tests.length} tests failed.`);
  process.exit(1);
}

console.log(`\nALL ${tests.length} NOTIFICATION-LISTENER-GUARD TESTS PASSED.`);
