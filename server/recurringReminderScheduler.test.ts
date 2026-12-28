import assert from 'node:assert/strict';
import test from 'node:test';
import type { RecurringInvoiceTemplate } from '../src/types/erp';
import {
  daysBetweenDateKeys,
  findDueRecurringReminders,
  getRiyadhDateKey,
} from './recurringReminderScheduler';

function makeTemplate(
  overrides: Partial<RecurringInvoiceTemplate> = {}
): RecurringInvoiceTemplate {
  return {
    id: 'rec_1',
    orgId: 'org_test',
    title: 'اشتراك صيانة شهري',
    partyName: 'مقهى الساحل',
    invoiceType: 'standard',
    frequency: 'monthly',
    subtotalSar: 2000,
    nextRunDate: '2026-12-28',
    active: true,
    generatedCount: 2,
    customerPhone: '+966501234567',
    autoRemindWhatsApp: true,
    reminderDaysBefore: 3,
    ...overrides,
  };
}

test('daysBetweenDateKeys calculates signed whole calendar days', () => {
  assert.equal(daysBetweenDateKeys('2026-12-26', '2026-12-28'), 2);
  assert.equal(daysBetweenDateKeys('2026-12-26', '2026-12-26'), 0);
  assert.equal(daysBetweenDateKeys('2026-12-26', '2026-12-24'), -2);
  assert.equal(daysBetweenDateKeys('bad', '2026-12-24'), null);
});

test('getRiyadhDateKey uses Asia/Riyadh offset (+03:00)', () => {
  // 2026-12-26 22:30 UTC is already 2026-12-27 01:30 in Riyadh
  const key = getRiyadhDateKey(new Date('2026-12-26T22:30:00Z'));
  assert.equal(key, '2026-12-27');
});

test('findDueRecurringReminders enforces lead window, active/opt-in, phone, and daily dedupe', () => {
  const now = new Date('2026-12-26T09:00:00Z'); // 2026-12-26 12:00 Riyadh
  const results = findDueRecurringReminders(
    [
      makeTemplate({ id: 'due_ok', nextRunDate: '2026-12-28', reminderDaysBefore: 3 }),
      makeTemplate({ id: 'too_early', nextRunDate: '2027-01-10', reminderDaysBefore: 3 }),
      makeTemplate({ id: 'inactive', active: false, nextRunDate: '2026-12-26' }),
      makeTemplate({ id: 'opt_out', autoRemindWhatsApp: false, nextRunDate: '2026-12-26' }),
      makeTemplate({ id: 'no_phone', customerPhone: '', nextRunDate: '2026-12-26' }),
      makeTemplate({
        id: 'already_sent_today',
        nextRunDate: '2026-12-26',
        lastReminderAt: '2026-12-26T06:00:00Z',
      }),
      makeTemplate({
        id: 'overdue_2_days',
        nextRunDate: '2026-12-24',
        lastReminderAt: '2026-12-25T06:00:00Z',
      }),
    ],
    now
  );

  assert.deepEqual(
    results.map((r) => r.template.id),
    ['due_ok', 'overdue_2_days']
  );
  assert.equal(results[0].daysUntilDue, 2);
  assert.equal(results[1].daysUntilDue, -2);
});
