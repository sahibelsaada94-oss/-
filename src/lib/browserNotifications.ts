import type {
  LedgerSnapshot,
  Reconciliation,
  UserRole,
} from '../types/ledger';
import {
  analyzeFinancialAuditAnomalies,
  computeExpenseBudgetBurnRate,
  detectStalePendingPurchaseInvoices,
  STALE_PENDING_INVOICE_DAYS,
} from './ledgerEngine';

export type BrowserNotificationPermission =
  | 'granted'
  | 'denied'
  | 'default'
  | 'unsupported';

export type BrowserNotificationCategory =
  | 'whatsapp_purchase'
  | 'reconciliation'
  | 'budget_threshold'
  | 'budget_exceeded'
  | 'stale_purchase'
  | 'audit_anomaly';

export interface BrowserNotificationPreferences {
  enabled: boolean;
  whatsappPurchaseInvoices: boolean;
  bankReconciliationUpdates: boolean;
  budgetThresholdAlerts: boolean;
  budgetExceededAlerts: boolean;
  stalePendingInvoicesAlerts: boolean;
  auditAnomalyAlerts: boolean;
}

export interface BrowserNotificationEvent {
  id: string;
  category: BrowserNotificationCategory;
  title: string;
  body: string;
  tag: string;
  severity: 'high' | 'medium' | 'info';
  targetTab: 'purchases' | 'reconciliation' | 'analytics' | 'suppliers';
  targetEntityId?: string;
  createdAt: string;
}

export interface BrowserNotificationRecord extends BrowserNotificationEvent {
  read: boolean;
  deliveredNatively: boolean;
}

export type BudgetAlertTier = 'approaching_90' | 'exceeded_100';

export interface BudgetThresholdToastItem {
  id: string;
  toastKind?: 'budget';
  dedupeKey: string;
  orgId: string;
  orgName: string;
  cfoName: string;
  monthKey: string;
  monthLabelAr: string;
  budgetId: string;
  categoryName: string;
  tier: BudgetAlertTier;
  burnRatePct: number;
  actualSpentSar: number;
  monthlyLimitSar: number;
  remainingSar: number;
  projectedBurnRatePct: number | null;
  title: string;
  message: string;
  createdAt: string;
}

export interface StalePendingToastItem {
  id: string;
  toastKind: 'stale_purchase';
  dedupeKey: string;
  orgId: string;
  orgName: string;
  cfoName: string;
  invoiceId: string;
  invoiceNumber: string;
  partyName: string;
  issueDate: string;
  ageDays: number;
  totalAmountSar: number | null;
  title: string;
  message: string;
  createdAt: string;
}

export interface AuditAnomalyToastItem {
  id: string;
  toastKind: 'audit_anomaly';
  dedupeKey: string;
  orgId: string;
  orgName: string;
  cfoName: string;
  findingId: string;
  severity: 'high' | 'medium';
  detectedAmountSar: number;
  variancePct: number;
  targetTab: 'purchases' | 'suppliers' | 'analytics';
  title: string;
  message: string;
  recommendation: string;
  createdAt: string;
}

export interface BudgetExceededCfoToastItem {
  id: string;
  toastKind: 'budget_exceeded';
  dedupeKey: string;
  orgId: string;
  orgName: string;
  cfoName: string;
  monthKey: string;
  monthLabelAr: string;
  budgetId: string;
  categoryName: string;
  burnRatePct: number;
  actualSpentSar: number;
  monthlyLimitSar: number;
  overageSar: number;
  matchedEntriesCount: number;
  projectedMonthEndSar: number;
  title: string;
  message: string;
  recommendedAction: string;
  createdAt: string;
}

export type CfoProactiveToastItem =
  | (BudgetThresholdToastItem & { toastKind: 'budget' })
  | BudgetExceededCfoToastItem
  | StalePendingToastItem
  | AuditAnomalyToastItem;

export const BUDGET_ALERT_THRESHOLD_PCT = 90;
export const BUDGET_EXCEEDED_THRESHOLD_PCT = 100;

export const NOTIFICATION_PREFS_STORAGE_KEY = 'madar_browser_notif_prefs_v1';

export const DEFAULT_NOTIFICATION_PREFERENCES: BrowserNotificationPreferences = {
  enabled: true,
  whatsappPurchaseInvoices: true,
  bankReconciliationUpdates: true,
  budgetThresholdAlerts: true,
  budgetExceededAlerts: true,
  stalePendingInvoicesAlerts: true,
  auditAnomalyAlerts: true,
};

function formatSarCompact(amount: number): string {
  return `${amount.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ر.س`;
}

function getReconciliationStatusAr(status: Reconciliation['status']): string {
  if (status === 'matched') return 'مطابق تلقائياً';
  if (status === 'fee_variance') return 'فرق رسوم';
  if (status === 'resolved') return 'تمت التسوية';
  return 'غير مطابق';
}

export function loadNotificationPreferences(
  storage?: Pick<Storage, 'getItem'> | null
): BrowserNotificationPreferences {
  try {
    const targetStorage =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
        ? window.localStorage
        : null;
    if (!targetStorage) return { ...DEFAULT_NOTIFICATION_PREFERENCES };
    const raw = targetStorage.getItem(NOTIFICATION_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_NOTIFICATION_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<BrowserNotificationPreferences>;
    return {
      enabled:
        typeof parsed.enabled === 'boolean'
          ? parsed.enabled
          : DEFAULT_NOTIFICATION_PREFERENCES.enabled,
      whatsappPurchaseInvoices:
        typeof parsed.whatsappPurchaseInvoices === 'boolean'
          ? parsed.whatsappPurchaseInvoices
          : DEFAULT_NOTIFICATION_PREFERENCES.whatsappPurchaseInvoices,
      bankReconciliationUpdates:
        typeof parsed.bankReconciliationUpdates === 'boolean'
          ? parsed.bankReconciliationUpdates
          : DEFAULT_NOTIFICATION_PREFERENCES.bankReconciliationUpdates,
      budgetThresholdAlerts:
        typeof parsed.budgetThresholdAlerts === 'boolean'
          ? parsed.budgetThresholdAlerts
          : DEFAULT_NOTIFICATION_PREFERENCES.budgetThresholdAlerts,
      budgetExceededAlerts:
        typeof parsed.budgetExceededAlerts === 'boolean'
          ? parsed.budgetExceededAlerts
          : DEFAULT_NOTIFICATION_PREFERENCES.budgetExceededAlerts,
      stalePendingInvoicesAlerts:
        typeof parsed.stalePendingInvoicesAlerts === 'boolean'
          ? parsed.stalePendingInvoicesAlerts
          : DEFAULT_NOTIFICATION_PREFERENCES.stalePendingInvoicesAlerts,
      auditAnomalyAlerts:
        typeof parsed.auditAnomalyAlerts === 'boolean'
          ? parsed.auditAnomalyAlerts
          : DEFAULT_NOTIFICATION_PREFERENCES.auditAnomalyAlerts,
    };
  } catch {
    return { ...DEFAULT_NOTIFICATION_PREFERENCES };
  }
}

export function saveNotificationPreferences(
  prefs: BrowserNotificationPreferences,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  try {
    const targetStorage =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
        ? window.localStorage
        : null;
    if (!targetStorage) return;
    targetStorage.setItem(
      NOTIFICATION_PREFS_STORAGE_KEY,
      JSON.stringify(prefs)
    );
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export interface NotificationConstructorLike {
  permission: NotificationPermission;
  requestPermission?: () => Promise<NotificationPermission>;
  new (
    title: string,
    options?: NotificationOptions
  ): {
    onclick: ((ev: unknown) => void) | null;
    close: () => void;
  };
}

export function getBrowserNotificationPermission(
  notifCtor?: NotificationConstructorLike | null
): BrowserNotificationPermission {
  const ctor =
    notifCtor !== undefined
      ? notifCtor
      : typeof window !== 'undefined' && 'Notification' in window
      ? (window.Notification as unknown as NotificationConstructorLike)
      : null;

  if (!ctor || !ctor.permission) return 'unsupported';
  return ctor.permission;
}

export async function requestBrowserNotificationPermission(
  notifCtor?: NotificationConstructorLike | null
): Promise<BrowserNotificationPermission> {
  const ctor =
    notifCtor !== undefined
      ? notifCtor
      : typeof window !== 'undefined' && 'Notification' in window
      ? (window.Notification as unknown as NotificationConstructorLike)
      : null;

  if (!ctor) return 'unsupported';
  if (ctor.permission === 'granted' || ctor.permission === 'denied') {
    return ctor.permission;
  }
  if (typeof ctor.requestPermission !== 'function') {
    return ctor.permission || 'unsupported';
  }
  try {
    const result = await ctor.requestPermission();
    return result;
  } catch {
    return ctor.permission || 'default';
  }
}

export function dispatchBrowserNotification(
  event: BrowserNotificationEvent,
  options?: {
    notifCtor?: NotificationConstructorLike | null;
    onSelect?: (event: BrowserNotificationEvent) => void;
    focusWindow?: () => void;
  }
): { deliveredNatively: boolean } {
  const ctor =
    options?.notifCtor !== undefined
      ? options.notifCtor
      : typeof window !== 'undefined' && 'Notification' in window
      ? (window.Notification as unknown as NotificationConstructorLike)
      : null;

  if (!ctor || ctor.permission !== 'granted') {
    return { deliveredNatively: false };
  }

  try {
    const instance = new ctor(event.title, {
      body: event.body,
      tag: event.tag,
      dir: 'rtl',
      lang: 'ar',
    });
    instance.onclick = () => {
      try {
        if (options?.focusWindow) {
          options.focusWindow();
        } else if (typeof window !== 'undefined') {
          window.focus();
        }
      } catch {
        // ignore focus errors
      }
      options?.onSelect?.(event);
      try {
        instance.close();
      } catch {
        // ignore close errors
      }
    };
    return { deliveredNatively: true };
  } catch {
    return { deliveredNatively: false };
  }
}

/**
 * Compares two ledger snapshots of the same organization and emits BrowserNotificationEvents
 * for newly received WhatsApp purchase invoices and important bank reconciliation updates.
 */
export function detectLedgerNotificationEvents(
  prevSnapshot: LedgerSnapshot | null,
  nextSnapshot: LedgerSnapshot,
  prefs: BrowserNotificationPreferences
): BrowserNotificationEvent[] {
  if (!prevSnapshot || !prefs.enabled) return [];
  if (prevSnapshot.organization.id !== nextSnapshot.organization.id) {
    return [];
  }

  const events: BrowserNotificationEvent[] = [];
  const nowIso = new Date().toISOString();

  // 1. New Purchase Invoices received via WhatsApp / ZATCA QR
  if (prefs.whatsappPurchaseInvoices) {
    const prevInvoiceIds = new Set(prevSnapshot.invoices.map((i) => i.id));
    const newWhatsAppPurchases = nextSnapshot.invoices.filter(
      (inv) =>
        !prevInvoiceIds.has(inv.id) &&
        inv.direction === 'purchase' &&
        (inv.source === 'whatsapp_image' ||
          inv.source === 'whatsapp_pdf' ||
          inv.source === 'zatca_qr')
    );

    for (const inv of newWhatsAppPurchases) {
      const needsAttention = inv.hasVariance || inv.needsHumanReview;
      const amountPart =
        typeof inv.totalAmount === 'number'
          ? ` (${formatSarCompact(inv.totalAmount)})`
          : '';
      const reasonPart = inv.reviewReason ? ` — ${inv.reviewReason}` : '';

      events.push({
        id: `notif_pur_${inv.id}`,
        category: 'whatsapp_purchase',
        title: needsAttention
          ? 'فاتورة مشتريات جديدة عبر واتساب تحتاج مراجعة'
          : 'تم استلام فاتورة مشتريات جديدة عبر واتساب',
        body: `${inv.partyName} · ${inv.invoiceNumber}${amountPart}${reasonPart}`,
        tag: `madar-purchase-${inv.id}`,
        severity: needsAttention ? 'high' : 'info',
        targetTab: 'purchases',
        targetEntityId: inv.id,
        createdAt: nowIso,
      });
    }
  }

  // 2. Important Bank Reconciliation Updates (new entries + status transitions)
  if (prefs.bankReconciliationUpdates) {
    const prevRecMap = new Map(
      prevSnapshot.reconciliations.map((r) => [r.id, r])
    );
    const bankTxMap = new Map(
      nextSnapshot.bankTransactions.map((tx) => [tx.id, tx])
    );

    const addedRecs = nextSnapshot.reconciliations.filter(
      (r) => !prevRecMap.has(r.id)
    );

    if (addedRecs.length === 1) {
      const rec = addedRecs[0];
      const tx = bankTxMap.get(rec.bankTransactionId);
      const txLabel = tx
        ? `${tx.description} (${formatSarCompact(rec.bankCredit)})`
        : formatSarCompact(rec.bankCredit);

      if (rec.status === 'unmatched') {
        events.push({
          id: `notif_rec_new_${rec.id}`,
          category: 'reconciliation',
          title: 'تحديث المطابقة البنكية: إيداع غير مطابق',
          body: `يتطلب مراجعة مالية: ${txLabel}`,
          tag: `madar-rec-${rec.id}`,
          severity: 'high',
          targetTab: 'reconciliation',
          targetEntityId: rec.id,
          createdAt: nowIso,
        });
      } else if (rec.status === 'fee_variance') {
        events.push({
          id: `notif_rec_new_${rec.id}`,
          category: 'reconciliation',
          title: 'تحديث المطابقة البنكية: فرق رسوم بوابة',
          body: `تم رصد فرق بقيمة ${formatSarCompact(
            Math.abs(rec.variance)
          )} في ${txLabel}`,
          tag: `madar-rec-${rec.id}`,
          severity: 'medium',
          targetTab: 'reconciliation',
          targetEntityId: rec.id,
          createdAt: nowIso,
        });
      } else {
        events.push({
          id: `notif_rec_new_${rec.id}`,
          category: 'reconciliation',
          title: 'تحديث المطابقة البنكية: تمت المطابقة بنجاح',
          body: `تمت مطابقة الإيداع تلقائياً: ${txLabel}`,
          tag: `madar-rec-${rec.id}`,
          severity: 'info',
          targetTab: 'reconciliation',
          targetEntityId: rec.id,
          createdAt: nowIso,
        });
      }
    } else if (addedRecs.length > 1) {
      const unmatchedCount = addedRecs.filter(
        (r) => r.status === 'unmatched'
      ).length;
      const varianceCount = addedRecs.filter(
        (r) => r.status === 'fee_variance'
      ).length;
      const matchedCount = addedRecs.filter(
        (r) => r.status === 'matched' || r.status === 'resolved'
      ).length;
      const summaryParts: string[] = [];
      if (unmatchedCount > 0) summaryParts.push(`${unmatchedCount} غير مطابق`);
      if (varianceCount > 0) summaryParts.push(`${varianceCount} فرق رسوم`);
      if (matchedCount > 0) summaryParts.push(`${matchedCount} مطابق تلقائياً`);

      const hasExceptions = unmatchedCount > 0 || varianceCount > 0;
      events.push({
        id: `notif_rec_batch_${addedRecs.map((r) => r.id).join('_')}`,
        category: 'reconciliation',
        title: `تحديثات هامة في المطابقة البنكية (${addedRecs.length} حركات)`,
        body: summaryParts.join(' · '),
        tag: `madar-rec-batch-${Date.now()}`,
        severity: unmatchedCount > 0 ? 'high' : hasExceptions ? 'medium' : 'info',
        targetTab: 'reconciliation',
        targetEntityId: addedRecs[0].id,
        createdAt: nowIso,
      });
    }

    // Status transitions on existing reconciliations (e.g. exception resolved)
    for (const nextRec of nextSnapshot.reconciliations) {
      const prevRec = prevRecMap.get(nextRec.id);
      if (!prevRec || prevRec.status === nextRec.status) continue;
      const tx = bankTxMap.get(nextRec.bankTransactionId);
      const refLabel = tx?.reference || nextRec.id;

      events.push({
        id: `notif_rec_status_${nextRec.id}_${nextRec.status}`,
        category: 'reconciliation',
        title: `تحديث حالة المطابقة البنكية (${getReconciliationStatusAr(
          nextRec.status
        )})`,
        body: `الحركة ${refLabel} (${formatSarCompact(
          nextRec.bankCredit
        )}) تحولت من "${getReconciliationStatusAr(
          prevRec.status
        )}" إلى "${getReconciliationStatusAr(nextRec.status)}"`,
        tag: `madar-rec-status-${nextRec.id}-${nextRec.status}`,
        severity:
          nextRec.status === 'unmatched'
            ? 'high'
            : nextRec.status === 'fee_variance'
            ? 'medium'
            : 'info',
        targetTab: 'reconciliation',
        targetEntityId: nextRec.id,
        createdAt: nowIso,
      });
    }
  }

  return events;
}

/**
 * Returns true when the active user role has CFO / financial oversight authority
 * (owner or accountant) to receive proactive 90%+ budget threshold toasts.
 */
export function isCfoBudgetRole(role: UserRole): boolean {
  return role === 'owner' || role === 'accountant';
}

/**
 * Detects expense budget categories reaching >= 90% (approaching cap) or >= 100% (exceeded)
 * in the active month of the organization's ledger snapshot, deduplicated by org+month+budget+tier.
 */
export function detectBudgetThresholdAlerts(
  snapshot: LedgerSnapshot,
  options?: {
    thresholdPct?: number;
    seenKeys?: ReadonlySet<string>;
    monthKey?: string;
  }
): BudgetThresholdToastItem[] {
  const thresholdPct = options?.thresholdPct ?? BUDGET_ALERT_THRESHOLD_PCT;
  const seenKeys = options?.seenKeys;
  const { organization, invoices, invoiceItems, payments } = snapshot;

  const summary = computeExpenseBudgetBurnRate({
    org: organization,
    invoices,
    invoiceItems,
    payments,
    monthKey: options?.monthKey,
    includePendingPurchases: true,
  });

  const cfoName =
    organization.whatsappReportSchedule?.cfoName?.trim() || 'المدير المالي';
  const nowIso = new Date().toISOString();

  const matching = summary.items
    .filter(
      (item) =>
        !item.isUnallocatedFallback &&
        item.monthlyLimitSar > 0 &&
        item.burnRatePct >= thresholdPct
    )
    .sort((a, b) => b.burnRatePct - a.burnRatePct);

  const alerts: BudgetThresholdToastItem[] = [];
  for (const item of matching) {
    const tier: BudgetAlertTier =
      item.burnRatePct >= 100 ? 'exceeded_100' : 'approaching_90';
    const dedupeKey = `${organization.id}:${summary.monthKey}:${item.budgetId}:${tier}`;
    if (seenKeys?.has(dedupeKey)) continue;

    const pctLabel = item.burnRatePct.toFixed(1);
    const isExceeded = tier === 'exceeded_100';
    const title = isExceeded
      ? `تجاوز سقف الميزانية: ${item.name} (${pctLabel}%)`
      : `اقتراب من سقف الميزانية: ${item.name} (${pctLabel}%)`;
    const message = isExceeded
      ? `بلغ الصرف الفعلي ${formatSarCompact(
          item.actualSpentSar
        )} من سقف ${formatSarCompact(item.monthlyLimitSar)} بتجاوز ${formatSarCompact(
          Math.abs(item.remainingSar)
        )} في ${summary.monthLabelAr}.`
      : `بلغ الصرف الفعلي ${formatSarCompact(
          item.actualSpentSar
        )} من أصل ${formatSarCompact(
          item.monthlyLimitSar
        )} — المتبقي ${formatSarCompact(Math.max(0, item.remainingSar))} فقط في ${
          summary.monthLabelAr
        }.`;

    alerts.push({
      id: `toast_bgt_${organization.id}_${summary.monthKey}_${item.budgetId}_${tier}`,
      dedupeKey,
      orgId: organization.id,
      orgName: organization.name,
      cfoName,
      monthKey: summary.monthKey,
      monthLabelAr: summary.monthLabelAr,
      budgetId: item.budgetId,
      categoryName: item.name,
      tier,
      burnRatePct: item.burnRatePct,
      actualSpentSar: item.actualSpentSar,
      monthlyLimitSar: item.monthlyLimitSar,
      remainingSar: item.remainingSar,
      projectedBurnRatePct: item.projectedBurnRatePct,
      title,
      message,
      createdAt: nowIso,
    });
  }

  return alerts;
}

export function toBudgetBrowserNotificationEvent(
  alert: BudgetThresholdToastItem
): BrowserNotificationEvent {
  return {
    id: `notif_${alert.id}`,
    category: 'budget_threshold',
    title: alert.title,
    body: alert.message,
    tag: `madar-budget-${alert.dedupeKey}`,
    severity: alert.tier === 'exceeded_100' ? 'high' : 'medium',
    targetTab: 'analytics',
    targetEntityId: alert.budgetId,
    createdAt: alert.createdAt,
  };
}

/**
 * Emits additional high-priority CFO escalation alerts whenever any expense category
 * reaches or exceeds 100% of its monthly budget cap, including overage SAR and projected impact.
 */
export function detectBudgetExceededCfoAlerts(
  snapshot: LedgerSnapshot,
  options?: {
    seenKeys?: ReadonlySet<string>;
    monthKey?: string;
  }
): BudgetExceededCfoToastItem[] {
  const seenKeys = options?.seenKeys;
  const { organization, invoices, invoiceItems, payments } = snapshot;

  const summary = computeExpenseBudgetBurnRate({
    org: organization,
    invoices,
    invoiceItems,
    payments,
    monthKey: options?.monthKey,
    includePendingPurchases: true,
  });

  const cfoName =
    organization.whatsappReportSchedule?.cfoName?.trim() || 'المدير المالي';
  const nowIso = new Date().toISOString();

  const exceededItems = summary.items
    .filter(
      (item) =>
        !item.isUnallocatedFallback &&
        item.monthlyLimitSar > 0 &&
        item.burnRatePct >= BUDGET_EXCEEDED_THRESHOLD_PCT
    )
    .sort((a, b) => b.burnRatePct - a.burnRatePct);

  const items: BudgetExceededCfoToastItem[] = [];
  for (const item of exceededItems) {
    const dedupeKey = `exceeded_cfo:${organization.id}:${summary.monthKey}:${item.budgetId}`;
    if (seenKeys?.has(dedupeKey)) continue;

    const overageSar = Math.max(0, Number(Math.abs(item.remainingSar).toFixed(2)));
    const pctLabel = item.burnRatePct.toFixed(1);

    items.push({
      id: `toast_bgt_exc_${organization.id}_${summary.monthKey}_${item.budgetId}`,
      toastKind: 'budget_exceeded',
      dedupeKey,
      orgId: organization.id,
      orgName: organization.name,
      cfoName,
      monthKey: summary.monthKey,
      monthLabelAr: summary.monthLabelAr,
      budgetId: item.budgetId,
      categoryName: item.name,
      burnRatePct: item.burnRatePct,
      actualSpentSar: item.actualSpentSar,
      monthlyLimitSar: item.monthlyLimitSar,
      overageSar,
      matchedEntriesCount: item.matchedEntriesCount,
      projectedMonthEndSar: item.projectedMonthEndSar,
      title: `تصعيد عاجل للمدير المالي: تجاوز 100% في بند ${item.name} (${pctLabel}%)`,
      message: `تجاوز بند "${item.name}" سقفه الشهري (${formatSarCompact(
        item.monthlyLimitSar
      )}) بصرف فعلي ${formatSarCompact(item.actualSpentSar)} وبفائض صرف قدره ${formatSarCompact(
        overageSar
      )} خلال ${summary.monthLabelAr} (${item.matchedEntriesCount} بنود مطابقة).`,
      recommendedAction:
        'مراجعة فواتير البند وتجميد الصرف الإضافي أو تعديل السقف المالي فوراً.',
      createdAt: nowIso,
    });
  }

  return items;
}

export function toBudgetExceededBrowserNotificationEvent(
  alert: BudgetExceededCfoToastItem
): BrowserNotificationEvent {
  return {
    id: `notif_${alert.id}`,
    category: 'budget_exceeded',
    title: alert.title,
    body: `${alert.message} ${alert.recommendedAction}`,
    tag: `madar-budget-exceeded-${alert.dedupeKey}`,
    severity: 'high',
    targetTab: 'analytics',
    targetEntityId: alert.budgetId,
    createdAt: alert.createdAt,
  };
}

/**
 * Detects purchase invoices stuck in `pending_review` strictly longer than 7 days
 * and emits proactive CFO Toast alerts to clear accounting backlogs.
 */
export function detectStaleInvoiceToastAlerts(
  snapshot: LedgerSnapshot,
  options?: {
    staleAfterDays?: number;
    seenKeys?: ReadonlySet<string>;
    now?: Date;
  }
): StalePendingToastItem[] {
  const staleList = detectStalePendingPurchaseInvoices(snapshot.invoices, {
    staleAfterDays: options?.staleAfterDays ?? STALE_PENDING_INVOICE_DAYS,
    now: options?.now,
  });
  const cfoName =
    snapshot.organization.whatsappReportSchedule?.cfoName?.trim() ||
    'المدير المالي';
  const nowIso = new Date().toISOString();
  const seenKeys = options?.seenKeys;
  const items: StalePendingToastItem[] = [];

  for (const stale of staleList) {
    const dedupeKey = `stale:${snapshot.organization.id}:${stale.invoiceId}`;
    if (seenKeys?.has(dedupeKey)) continue;

    const amountPart =
      typeof stale.totalAmountSar === 'number'
        ? ` بمبلغ ${formatSarCompact(stale.totalAmountSar)}`
        : '';
    items.push({
      id: `toast_stale_${snapshot.organization.id}_${stale.invoiceId}`,
      toastKind: 'stale_purchase',
      dedupeKey,
      orgId: snapshot.organization.id,
      orgName: snapshot.organization.name,
      cfoName,
      invoiceId: stale.invoiceId,
      invoiceNumber: stale.invoiceNumber,
      partyName: stale.partyName,
      issueDate: stale.issueDate,
      ageDays: stale.ageDays,
      totalAmountSar: stale.totalAmountSar,
      title: `فاتورة مشتريات متأخرة منذ ${stale.ageDays} يوماً (${stale.invoiceNumber})`,
      message: `فاتورة ${stale.partyName}${amountPart} الصادرة بتاريخ ${stale.issueDate} لم يُتخذ قرار بشأنها منذ أكثر من ${STALE_PENDING_INVOICE_DAYS} أيام.`,
      createdAt: nowIso,
    });
  }

  return items;
}

export function toStaleInvoiceBrowserNotificationEvent(
  alert: StalePendingToastItem
): BrowserNotificationEvent {
  return {
    id: `notif_${alert.id}`,
    category: 'stale_purchase',
    title: alert.title,
    body: alert.message,
    tag: `madar-stale-${alert.dedupeKey}`,
    severity: 'high',
    targetTab: 'purchases',
    targetEntityId: alert.invoiceId,
    createdAt: alert.createdAt,
  };
}

/**
 * Surfaces high-priority anomalies uncovered by the Financial Audit Assistant as proactive CFO alerts.
 */
export function detectAuditAnomalyToastAlerts(
  snapshot: LedgerSnapshot,
  options?: {
    seenKeys?: ReadonlySet<string>;
    includeMedium?: boolean;
  }
): AuditAnomalyToastItem[] {
  const report = analyzeFinancialAuditAnomalies({
    org: snapshot.organization,
    invoices: snapshot.invoices,
    invoiceItems: snapshot.invoiceItems,
    payments: snapshot.payments,
  });

  const cfoName =
    snapshot.organization.whatsappReportSchedule?.cfoName?.trim() ||
    'المدير المالي';
  const nowIso = new Date().toISOString();
  const seenKeys = options?.seenKeys;
  const items: AuditAnomalyToastItem[] = [];

  for (const finding of report.findings) {
    if (!options?.includeMedium && finding.severity !== 'high') continue;
    const dedupeKey = `audit:${snapshot.organization.id}:${finding.id}`;
    if (seenKeys?.has(dedupeKey)) continue;

    items.push({
      id: `toast_audit_${snapshot.organization.id}_${finding.id}`,
      toastKind: 'audit_anomaly',
      dedupeKey,
      orgId: snapshot.organization.id,
      orgName: snapshot.organization.name,
      cfoName,
      findingId: finding.id,
      severity: finding.severity,
      detectedAmountSar: finding.detectedAmountSar,
      variancePct: finding.variancePct,
      targetTab: finding.targetTab,
      title: `مساعد التدقيق المالي: ${finding.title}`,
      message: finding.description,
      recommendation: finding.recommendation,
      createdAt: nowIso,
    });
  }

  return items;
}

export function toAuditAnomalyBrowserNotificationEvent(
  alert: AuditAnomalyToastItem
): BrowserNotificationEvent {
  return {
    id: `notif_${alert.id}`,
    category: 'audit_anomaly',
    title: alert.title,
    body: alert.message,
    tag: `madar-audit-${alert.dedupeKey}`,
    severity: alert.severity,
    targetTab: alert.targetTab,
    targetEntityId: alert.findingId,
    createdAt: alert.createdAt,
  };
}

