import type { RecurringInvoiceTemplate } from '../src/types/erp';

const RIYADH_DATE_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Riyadh',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * Returns a YYYY-MM-DD calendar date key in Asia/Riyadh timezone.
 */
export function getRiyadhDateKey(date: Date): string {
  const parts = RIYADH_DATE_FMT.formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value || '1970';
  const month = parts.find((p) => p.type === 'month')?.value || '01';
  const day = parts.find((p) => p.type === 'day')?.value || '01';
  return `${year}-${month}-${day}`;
}

/**
 * Returns whole calendar days from `fromKey` (YYYY-MM-DD) to `toKey` (YYYY-MM-DD).
 * Positive means `toKey` is in the future relative to `fromKey`.
 */
export function daysBetweenDateKeys(fromKey: string, toKey: string): number | null {
  const m1 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fromKey.trim());
  const m2 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(toKey.trim());
  if (!m1 || !m2) return null;
  const t1 = Date.UTC(Number(m1[1]), Number(m1[2]) - 1, Number(m1[3]));
  const t2 = Date.UTC(Number(m2[1]), Number(m2[2]) - 1, Number(m2[3]));
  return Math.round((t2 - t1) / 86_400_000);
}

export interface DueRecurringReminder {
  template: RecurringInvoiceTemplate;
  daysUntilDue: number;
  todayKey: string;
}

/**
 * Finds recurring invoice templates eligible for an automatic daily WhatsApp reminder.
 * Guards against duplicate sends on the same Asia/Riyadh calendar day.
 */
export function findDueRecurringReminders(
  templates: RecurringInvoiceTemplate[],
  now: Date
): DueRecurringReminder[] {
  const todayKey = getRiyadhDateKey(now);
  const due: DueRecurringReminder[] = [];

  for (const template of templates) {
    if (!template.active) continue;
    if (!template.autoRemindWhatsApp) continue;

    const phone = (template.customerPhone || '').trim();
    if (!phone || phone.length < 8) continue;

    // Prevent sending more than once per Riyadh calendar day
    if (template.lastReminderAt) {
      const lastDate = new Date(template.lastReminderAt);
      if (!Number.isNaN(lastDate.getTime())) {
        if (getRiyadhDateKey(lastDate) === todayKey) continue;
      }
    }

    const daysUntilDue = daysBetweenDateKeys(todayKey, template.nextRunDate);
    if (daysUntilDue === null) continue;

    const leadDays = Math.max(0, Math.min(30, template.reminderDaysBefore ?? 3));
    // Trigger inside lead window before due date or up to 7 days overdue
    if (daysUntilDue <= leadDays && daysUntilDue >= -7) {
      due.push({ template, daysUntilDue, todayKey });
    }
  }

  return due;
}
