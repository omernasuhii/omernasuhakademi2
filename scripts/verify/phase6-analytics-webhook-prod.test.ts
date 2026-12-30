// FILE: scripts/verify/phase6-analytics-webhook-prod.test.ts
import assert from 'node:assert/strict';
import {
  buildAnalyticsRollupDocId,
  evaluateStudentRiskSignals,
} from '../../functions/src/analytics/rollups-and-risk.cron';
import {
  classifyInboundWhatsAppCommand,
  parseInboundWhatsAppPayload,
  verifyMetaWebhookChallengeToken,
} from '../../functions/src/comms/whatsapp-inbound.functions';
import { isClientFallbackAllowed } from '../../src/lib/services/functions-client.service';

let passed = 0;

function test(name: string, fn: () => void): void {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log('Phase 6 — Analytics Rollups, Risk Alerts, Two-Way WhatsApp & Production Fallback Guard');

test('buildAnalyticsRollupDocId matches locked deterministic pattern {scopeType}_{scopeId}_{periodKey}', () => {
  assert.equal(buildAnalyticsRollupDocId('global', 'platform', '2026-12-29'), 'global_platform_2026-12-29');
  assert.equal(buildAnalyticsRollupDocId('org', 'org_ankara_1', '2026-12-29'), 'org_org_ankara_1_2026-12-29');
});

test('evaluateStudentRiskSignals detects low adherence, 4-day inactivity, and overdue exams cleanly', () => {
  const healthy = evaluateStudentRiskSignals({
    totalTasks7d: 14,
    completedTasks7d: 12,
    completedTasksLast4d: 6,
    studySecondsLast4d: 14_400,
    overdueAwaitingExamCount: 0,
  });
  assert.equal(healthy.length, 0);

  const highRisk = evaluateStudentRiskSignals({
    totalTasks7d: 10,
    completedTasks7d: 2,
    completedTasksLast4d: 0,
    studySecondsLast4d: 0,
    overdueAwaitingExamCount: 2,
  });
  assert.equal(highRisk.length, 3);
  assert.deepEqual(
    highRisk.map((s) => s.ruleCode),
    ['low_program_adherence', 'inactivity_streak_break', 'overdue_exam_result']
  );
  assert.equal(highRisk[0].severity, 'high');
});

test('verifyMetaWebhookChallengeToken uses constant-time comparison and rejects mismatches', () => {
  assert.equal(verifyMetaWebhookChallengeToken('my_secret_verify_token', 'my_secret_verify_token'), true);
  assert.equal(verifyMetaWebhookChallengeToken('wrong_token', 'my_secret_verify_token'), false);
  assert.equal(verifyMetaWebhookChallengeToken('', 'my_secret_verify_token'), false);
  assert.equal(verifyMetaWebhookChallengeToken(null, 'my_secret_verify_token'), false);
});

test('classifyInboundWhatsAppCommand parses Turkish two-way commands', () => {
  assert.equal(classifyInboundWhatsAppCommand('durum'), 'STATUS');
  assert.equal(classifyInboundWhatsAppCommand('  ÖZET  '), 'STATUS');
  assert.equal(classifyInboundWhatsAppCommand('onay'), 'CONFIRM_APPOINTMENT');
  assert.equal(classifyInboundWhatsAppCommand('Hocam yarın 17:00 uygun mu?'), 'FREE_TEXT');
});

test('parseInboundWhatsAppPayload parses both Twilio and Meta payloads into normalized E.164', () => {
  const twilio = parseInboundWhatsAppPayload('twilio', {
    From: 'whatsapp:+905321112233',
    Body: 'DURUM',
    MessageSid: 'SM123456',
  });
  assert.ok(twilio !== null);
  assert.equal(twilio.fromPhoneE164, '+905321112233');
  assert.equal(twilio.body, 'DURUM');

  const meta = parseInboundWhatsAppPayload('meta', {
    entry: [
      {
        changes: [
          {
            value: {
              messages: [
                {
                  id: 'wamid.123',
                  from: '905339998877',
                  text: { body: 'ONAY' },
                },
              ],
            },
          },
        ],
      },
    ],
  });
  assert.ok(meta !== null);
  assert.equal(meta.fromPhoneE164, '+905339998877');
  assert.equal(meta.body, 'ONAY');
});

test('isClientFallbackAllowed disables client fallbacks in PROD by default while allowing dev', () => {
  assert.equal(isClientFallbackAllowed({ PROD: true }), false);
  assert.equal(isClientFallbackAllowed({ PROD: true, VITE_ALLOW_CLIENT_FALLBACK: 'false' }), false);
  assert.equal(isClientFallbackAllowed({ PROD: true, VITE_ALLOW_CLIENT_FALLBACK: 'true' }), true);
  assert.equal(isClientFallbackAllowed({ PROD: false }), true);
  assert.equal(isClientFallbackAllowed({ PROD: false, VITE_ALLOW_CLIENT_FALLBACK: 'false' }), false);
});

console.log(`All ${passed} Phase 6 assertions passed.`);
