import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildReminderIdempotencyKey,
  evaluateAutomatedWhatsAppSend,
  getRiyadhHour,
  isWithinAllowedSendHours,
} from './whatsappGuardrails';

test('getRiyadhHour and isWithinAllowedSendHours respect Asia/Riyadh business hours', () => {
  const noonRiyadh = new Date('2026-12-26T09:00:00Z'); // 12:00 Riyadh
  const lateNightRiyadh = new Date('2026-12-26T20:00:00Z'); // 23:00 Riyadh
  const earlyMorningRiyadh = new Date('2026-12-26T03:00:00Z'); // 06:00 Riyadh

  assert.equal(getRiyadhHour(noonRiyadh), 12);
  assert.equal(isWithinAllowedSendHours(noonRiyadh), true);
  assert.equal(isWithinAllowedSendHours(lateNightRiyadh), false);
  assert.equal(isWithinAllowedSendHours(earlyMorningRiyadh), false);
});

test('evaluateAutomatedWhatsAppSend enforces idempotency key, hours, and daily phone cap', () => {
  const now = new Date('2026-12-26T09:00:00Z');
  const seen = new Set<string>();

  const ok = evaluateAutomatedWhatsAppSend({
    orgId: 'org_1',
    templateId: 'tpl_1',
    phone: '+966501234567',
    now,
    sentCountTodayForPhone: 0,
    seenIdempotencyKeys: seen,
  });
  assert.equal(ok.allowed, true);
  assert.equal(ok.idempotencyKey, buildReminderIdempotencyKey('org_1', 'tpl_1', now));

  seen.add(ok.idempotencyKey);
  const dup = evaluateAutomatedWhatsAppSend({
    orgId: 'org_1',
    templateId: 'tpl_1',
    phone: '+966501234567',
    now,
    sentCountTodayForPhone: 0,
    seenIdempotencyKeys: seen,
  });
  assert.equal(dup.allowed, false);
  assert.equal(dup.reason, 'duplicate_idempotency_key');

  const capped = evaluateAutomatedWhatsAppSend({
    orgId: 'org_1',
    templateId: 'tpl_2',
    phone: '+966501234567',
    now,
    sentCountTodayForPhone: 2,
    seenIdempotencyKeys: seen,
  });
  assert.equal(capped.allowed, false);
  assert.equal(capped.reason, 'daily_phone_cap');

  const outsideHours = evaluateAutomatedWhatsAppSend({
    orgId: 'org_1',
    templateId: 'tpl_3',
    phone: '+966501234567',
    now: new Date('2026-12-26T22:00:00Z'), // 01:00 Riyadh
    sentCountTodayForPhone: 0,
    seenIdempotencyKeys: seen,
  });
  assert.equal(outsideHours.allowed, false);
  assert.equal(outsideHours.reason, 'outside_send_hours');
});
