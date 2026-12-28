import { getRiyadhDateKey } from './recurringReminderScheduler';

const RIYADH_HOUR_FMT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Riyadh',
  hour: '2-digit',
  hour12: false,
});

export interface WhatsAppGuardrailConfig {
  /** Inclusive Riyadh start hour (0-23). Default: 8 (08:00) */
  startHour: number;
  /** Exclusive Riyadh end hour (1-24). Default: 21 (21:00) */
  endHour: number;
  /** Maximum automated messages allowed per normalized phone per Riyadh day. Default: 2 */
  maxDailyPerPhone: number;
}

export const DEFAULT_WA_GUARDRAILS: WhatsAppGuardrailConfig = {
  startHour: Number(process.env.WA_SEND_WINDOW_START_HOUR) || 8,
  endHour: Number(process.env.WA_SEND_WINDOW_END_HOUR) || 21,
  maxDailyPerPhone: Number(process.env.WA_MAX_DAILY_PER_PHONE) || 2,
};

export function normalizeWaPhone(raw: string): string {
  return raw.replace(/[^\d]/g, '');
}

export function getRiyadhHour(date: Date): number {
  const raw = RIYADH_HOUR_FMT.format(date);
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed % 24 : 12;
}

export function isWithinAllowedSendHours(
  now: Date,
  config: WhatsAppGuardrailConfig = DEFAULT_WA_GUARDRAILS
): boolean {
  const hour = getRiyadhHour(now);
  return hour >= config.startHour && hour < config.endHour;
}

export function buildReminderIdempotencyKey(
  orgId: string,
  templateId: string,
  now: Date
): string {
  return `wa_rec:${orgId}:${templateId}:${getRiyadhDateKey(now)}`;
}

export interface GuardrailEvaluation {
  allowed: boolean;
  reason?: 'outside_send_hours' | 'daily_phone_cap' | 'duplicate_idempotency_key';
  idempotencyKey: string;
}

export function evaluateAutomatedWhatsAppSend(params: {
  orgId: string;
  templateId: string;
  phone: string;
  now: Date;
  sentCountTodayForPhone: number;
  seenIdempotencyKeys: Set<string>;
  config?: WhatsAppGuardrailConfig;
}): GuardrailEvaluation {
  const config = params.config || DEFAULT_WA_GUARDRAILS;
  const idempotencyKey = buildReminderIdempotencyKey(
    params.orgId,
    params.templateId,
    params.now
  );

  if (params.seenIdempotencyKeys.has(idempotencyKey)) {
    return { allowed: false, reason: 'duplicate_idempotency_key', idempotencyKey };
  }

  if (!isWithinAllowedSendHours(params.now, config)) {
    return { allowed: false, reason: 'outside_send_hours', idempotencyKey };
  }

  if (params.sentCountTodayForPhone >= config.maxDailyPerPhone) {
    return { allowed: false, reason: 'daily_phone_cap', idempotencyKey };
  }

  return { allowed: true, idempotencyKey };
}
