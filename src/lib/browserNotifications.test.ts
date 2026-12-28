import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  NOTIFICATION_PREFS_STORAGE_KEY,
  detectAuditAnomalyToastAlerts,
  detectBudgetExceededCfoAlerts,
  detectBudgetThresholdAlerts,
  detectLedgerNotificationEvents,
  detectStaleInvoiceToastAlerts,
  dispatchBrowserNotification,
  isCfoBudgetRole,
  loadNotificationPreferences,
  requestBrowserNotificationPermission,
  saveNotificationPreferences,
  toAuditAnomalyBrowserNotificationEvent,
  toBudgetBrowserNotificationEvent,
  toBudgetExceededBrowserNotificationEvent,
  toStaleInvoiceBrowserNotificationEvent,
  type NotificationConstructorLike,
} from './browserNotifications';
import { createInitialSeedState } from './seedData';
import type { LedgerSnapshot } from '../types/ledger';

function makeSnapshot(): LedgerSnapshot {
  const seed = createInitialSeedState('specialty_coffee');
  const org = seed.organizations[0];
  return {
    organization: org,
    organizations: seed.organizations,
    parties: seed.parties.filter((p) => p.orgId === org.id),
    items: seed.items.filter((i) => i.orgId === org.id),
    conversations: seed.conversations.filter((c) => c.orgId === org.id),
    messages: seed.messages.filter((m) => m.orgId === org.id),
    invoices: seed.invoices.filter((i) => i.orgId === org.id),
    invoiceItems: seed.invoiceItems.filter((ii) => ii.orgId === org.id),
    payments: seed.payments.filter((p) => p.orgId === org.id),
    bankTransactions: seed.bankTransactions.filter((b) => b.orgId === org.id),
    reconciliations: seed.reconciliations.filter((r) => r.orgId === org.id),
    archivedInvoices: [],
    archivedReconciliations: [],
    alerts: seed.alerts.filter((a) => a.orgId === org.id),
    whatsappReportDispatches: seed.whatsappReportDispatches.filter((d) => d.orgId === org.id),
    kpis: {
      unreconciledAmount: 0,
      unreconciledCount: 0,
      priceHikeAlertsCount: 0,
      pendingReviewInvoicesCount: 0,
      whatsappOrdersCount: 0,
      whatsappPaidOrdersCount: 0,
      whatsappLinksTotal: 0,
      estimatedNetMarginPct: 25,
      totalSalesSar: 0,
      totalPurchasesSar: 0,
    },
  };
}

test('detectLedgerNotificationEvents alerts on new WhatsApp purchase invoices with review severity', () => {
  const prev = makeSnapshot();
  const next: LedgerSnapshot = {
    ...prev,
    invoices: [
      {
        id: 'inv_pur_new_wa',
        orgId: prev.organization.id,
        direction: 'purchase',
        invoiceNumber: 'RWD-2026-999',
        partyId: 'sup_rawad',
        partyName: 'شركة الرواد للبن الأخضر',
        issueDate: '2026-12-06',
        subtotal: 1620,
        vatAmount: 243,
        totalAmount: 1863,
        status: 'pending_review',
        source: 'whatsapp_pdf',
        hasVariance: true,
        needsHumanReview: true,
        reviewReason: 'ارتفاع السعر +18%',
        createdAt: '2026-12-06T12:00:00Z',
      },
      ...prev.invoices,
    ],
  };

  const events = detectLedgerNotificationEvents(
    prev,
    next,
    DEFAULT_NOTIFICATION_PREFERENCES
  );
  assert.equal(events.length, 1);
  assert.equal(events[0].category, 'whatsapp_purchase');
  assert.equal(events[0].severity, 'high');
  assert.equal(events[0].targetTab, 'purchases');
  assert.equal(events[0].targetEntityId, 'inv_pur_new_wa');
  assert.ok(events[0].title.includes('تحتاج مراجعة'));
  assert.ok(events[0].body.includes('RWD-2026-999'));

  // Respect preference opt-out
  const suppressed = detectLedgerNotificationEvents(prev, next, {
    ...DEFAULT_NOTIFICATION_PREFERENCES,
    whatsappPurchaseInvoices: false,
  });
  assert.equal(suppressed.length, 0);
});

test('detectLedgerNotificationEvents ignores org switch and alerts on new/resolved bank reconciliations', () => {
  const prev = makeSnapshot();
  const otherOrgSnapshot: LedgerSnapshot = {
    ...prev,
    organization: prev.organizations[1],
  };
  assert.equal(
    detectLedgerNotificationEvents(
      prev,
      otherOrgSnapshot,
      DEFAULT_NOTIFICATION_PREFERENCES
    ).length,
    0
  );

  // Batch bank import with 2 rows (1 unmatched + 1 matched)
  const nextWithBank: LedgerSnapshot = {
    ...prev,
    bankTransactions: [
      {
        id: 'bank_new_1',
        orgId: prev.organization.id,
        bankName: 'مصرف الراجحي',
        reference: 'EXT-901',
        valueDate: '2026-12-06',
        description: 'تسوية مدى جديدة',
        creditAmount: 1456.03,
        status: 'matched',
      },
      {
        id: 'bank_new_2',
        orgId: prev.organization.id,
        bankName: 'مصرف الراجحي',
        reference: 'EXT-902',
        valueDate: '2026-12-06',
        description: 'حوالة غير معروفة',
        creditAmount: 900,
        status: 'unmatched',
      },
      ...prev.bankTransactions,
    ],
    reconciliations: [
      {
        id: 'rec_new_1',
        orgId: prev.organization.id,
        bankTransactionId: 'bank_new_1',
        grossAmount: 1495,
        gatewayFee: 33.89,
        feeVat: 5.08,
        netExpected: 1456.03,
        bankCredit: 1456.03,
        variance: 0,
        status: 'matched',
      },
      {
        id: 'rec_new_2',
        orgId: prev.organization.id,
        bankTransactionId: 'bank_new_2',
        grossAmount: 0,
        gatewayFee: 0,
        feeVat: 0,
        netExpected: 0,
        bankCredit: 900,
        variance: 900,
        status: 'unmatched',
      },
      ...prev.reconciliations,
    ],
  };

  const recEvents = detectLedgerNotificationEvents(
    prev,
    nextWithBank,
    DEFAULT_NOTIFICATION_PREFERENCES
  );
  assert.equal(recEvents.length, 1);
  assert.equal(recEvents[0].category, 'reconciliation');
  assert.equal(recEvents[0].severity, 'high');
  assert.equal(recEvents[0].targetTab, 'reconciliation');
  assert.ok(recEvents[0].body.includes('1 غير مطابق'));
  assert.ok(recEvents[0].body.includes('1 مطابق تلقائياً'));

  // Resolving an existing exception triggers status-change notification
  const existingException = prev.reconciliations.find(
    (r) => r.status === 'fee_variance' || r.status === 'unmatched'
  );
  assert.ok(existingException);

  const nextResolved: LedgerSnapshot = {
    ...prev,
    reconciliations: prev.reconciliations.map((r) =>
      r.id === existingException.id ? { ...r, status: 'resolved' } : r
    ),
  };

  const resolvedEvents = detectLedgerNotificationEvents(
    prev,
    nextResolved,
    DEFAULT_NOTIFICATION_PREFERENCES
  );
  assert.equal(resolvedEvents.length, 1);
  assert.equal(resolvedEvents[0].category, 'reconciliation');
  assert.ok(resolvedEvents[0].title.includes('تمت التسوية'));
});

test('dispatchBrowserNotification invokes native Notification constructor when permission is granted and handles clicks', async () => {
  const created: Array<{
    title: string;
    options?: NotificationOptions;
    closed: boolean;
    triggerClick: () => void;
  }> = [];

  class FakeNotification {
    static permission: NotificationPermission = 'default';
    static async requestPermission(): Promise<NotificationPermission> {
      FakeNotification.permission = 'granted';
      return 'granted';
    }
    onclick: ((ev: unknown) => void) | null = null;
    closed = false;

    constructor(title: string, options?: NotificationOptions) {
      const record = {
        title,
        options,
        closed: false,
        triggerClick: () => {
          this.onclick?.({});
        },
      };
      created.push(record);
      this.close = () => {
        this.closed = true;
        record.closed = true;
      };
    }

    close() {
      this.closed = true;
    }
  }

  const perm = await requestBrowserNotificationPermission(
    FakeNotification as unknown as NotificationConstructorLike
  );
  assert.equal(perm, 'granted');

  let clickedTarget = '';
  let focused = false;
  const result = dispatchBrowserNotification(
    {
      id: 'n1',
      category: 'whatsapp_purchase',
      title: 'فاتورة مشتريات جديدة',
      body: 'شركة الرواد · 1,863.00 ر.س',
      tag: 'test-1',
      severity: 'high',
      targetTab: 'purchases',
      targetEntityId: 'inv_1',
      createdAt: '2026-12-06T12:00:00Z',
    },
    {
      notifCtor: FakeNotification as unknown as NotificationConstructorLike,
      focusWindow: () => {
        focused = true;
      },
      onSelect: (ev) => {
        clickedTarget = `${ev.targetTab}:${ev.targetEntityId}`;
      },
    }
  );

  assert.equal(result.deliveredNatively, true);
  assert.equal(created.length, 1);
  assert.equal(created[0].options?.dir, 'rtl');
  assert.equal(created[0].options?.lang, 'ar');

  created[0].triggerClick();
  assert.equal(focused, true);
  assert.equal(clickedTarget, 'purchases:inv_1');
  assert.equal(created[0].closed, true);
});

test('loadNotificationPreferences and saveNotificationPreferences round-trip safely', () => {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
  };

  saveNotificationPreferences(
    {
      enabled: true,
      whatsappPurchaseInvoices: true,
      bankReconciliationUpdates: false,
      budgetThresholdAlerts: false,
      budgetExceededAlerts: true,
      stalePendingInvoicesAlerts: false,
      auditAnomalyAlerts: true,
    },
    mockStorage
  );

  const loaded = loadNotificationPreferences(mockStorage);
  assert.equal(loaded.enabled, true);
  assert.equal(loaded.whatsappPurchaseInvoices, true);
  assert.equal(loaded.bankReconciliationUpdates, false);
  assert.equal(loaded.budgetThresholdAlerts, false);
  assert.equal(loaded.budgetExceededAlerts, true);
  assert.equal(loaded.stalePendingInvoicesAlerts, false);
  assert.equal(loaded.auditAnomalyAlerts, true);

  // Backwards compatibility when older stored JSON lacks newer alert flags
  store.set(
    NOTIFICATION_PREFS_STORAGE_KEY,
    JSON.stringify({
      enabled: true,
      whatsappPurchaseInvoices: true,
      bankReconciliationUpdates: true,
    })
  );
  const legacyLoaded = loadNotificationPreferences(mockStorage);
  assert.equal(legacyLoaded.budgetThresholdAlerts, true);
  assert.equal(legacyLoaded.stalePendingInvoicesAlerts, true);
  assert.equal(legacyLoaded.auditAnomalyAlerts, true);
});

test('detectBudgetThresholdAlerts flags 90%+ approaching and 100%+ exceeded categories and deduplicates tiers', () => {
  const base = makeSnapshot();
  // Lower packaging budget from 1800 to 1600 so actual 1495 becomes 93.44% (approaching_90)
  const modifiedSnapshot: LedgerSnapshot = {
    ...base,
    organization: {
      ...base.organization,
      expenseBudgets: (base.organization.expenseBudgets || []).map((b) =>
        b.id === 'bgt_najd_pack' ? { ...b, monthlyLimitSar: 1600 } : b
      ),
    },
  };

  const alerts = detectBudgetThresholdAlerts(modifiedSnapshot);
  const coffee = alerts.find((a) => a.budgetId === 'bgt_najd_coffee');
  const pack = alerts.find((a) => a.budgetId === 'bgt_najd_pack');
  const dairy = alerts.find((a) => a.budgetId === 'bgt_najd_dairy');

  assert.ok(coffee, 'Expected exceeded coffee budget alert');
  assert.equal(coffee.tier, 'exceeded_100');
  assert.ok(coffee.burnRatePct >= 100);

  assert.ok(pack, 'Expected approaching 90% packaging budget alert');
  assert.equal(pack.tier, 'approaching_90');
  assert.ok(pack.burnRatePct >= 90 && pack.burnRatePct < 100);
  assert.match(pack.title, /اقتراب من سقف الميزانية/);

  assert.equal(dairy, undefined, 'Budget under 90% should not emit a toast');

  // Deduplication prevents re-emitting identical tier
  const seen = new Set(alerts.map((a) => a.dedupeKey));
  const secondPass = detectBudgetThresholdAlerts(modifiedSnapshot, {
    seenKeys: seen,
  });
  assert.equal(secondPass.length, 0);

  // Escalation from approaching_90 to exceeded_100 emits a new alert
  const escalatedSnapshot: LedgerSnapshot = {
    ...modifiedSnapshot,
    organization: {
      ...modifiedSnapshot.organization,
      expenseBudgets: (modifiedSnapshot.organization.expenseBudgets || []).map(
        (b) => (b.id === 'bgt_najd_pack' ? { ...b, monthlyLimitSar: 1400 } : b)
      ),
    },
  };
  const escalatedAlerts = detectBudgetThresholdAlerts(escalatedSnapshot, {
    seenKeys: seen,
  });
  assert.equal(escalatedAlerts.length, 1);
  assert.equal(escalatedAlerts[0].budgetId, 'bgt_najd_pack');
  assert.equal(escalatedAlerts[0].tier, 'exceeded_100');

  // Notification Center event conversion & RBAC role helper
  const notifEv = toBudgetBrowserNotificationEvent(pack);
  assert.equal(notifEv.category, 'budget_threshold');
  assert.equal(notifEv.targetTab, 'analytics');
  assert.equal(notifEv.targetEntityId, 'bgt_najd_pack');
  assert.equal(isCfoBudgetRole('owner'), true);
  assert.equal(isCfoBudgetRole('accountant'), true);
  assert.equal(isCfoBudgetRole('sales_rep'), false);
});

test('detectStaleInvoiceToastAlerts & detectAuditAnomalyToastAlerts emit deduplicated CFO alerts and Notification Center events', () => {
  const snapshot = makeSnapshot();
  const staleAlerts = detectStaleInvoiceToastAlerts(snapshot, {
    now: new Date('2026-12-10T12:00:00Z'),
  });
  assert.ok(staleAlerts.length >= 1, 'Expected at least 1 stale pending invoice > 7 days in seed');
  const firstStale = staleAlerts[0];
  assert.equal(firstStale.toastKind, 'stale_purchase');
  assert.ok(firstStale.ageDays > 7);

  const staleEvent = toStaleInvoiceBrowserNotificationEvent(firstStale);
  assert.equal(staleEvent.category, 'stale_purchase');
  assert.equal(staleEvent.targetTab, 'purchases');
  assert.equal(staleEvent.targetEntityId, firstStale.invoiceId);

  const staleDeduped = detectStaleInvoiceToastAlerts(snapshot, {
    now: new Date('2026-12-10T12:00:00Z'),
    seenKeys: new Set(staleAlerts.map((s) => s.dedupeKey)),
  });
  assert.equal(staleDeduped.length, 0);

  const auditAlerts = detectAuditAnomalyToastAlerts(snapshot, {
    includeMedium: true,
  });
  assert.ok(auditAlerts.length >= 1, 'Expected financial audit anomaly alerts on seed data');
  const firstAudit = auditAlerts[0];
  assert.equal(firstAudit.toastKind, 'audit_anomaly');
  const auditEvent = toAuditAnomalyBrowserNotificationEvent(firstAudit);
  assert.equal(auditEvent.category, 'audit_anomaly');
  assert.equal(auditEvent.targetEntityId, firstAudit.findingId);
});

test('detectBudgetExceededCfoAlerts emits urgent 100%+ CFO escalation notifications, calculates overage, deduplicates, and respects legacy preferences', () => {
  assert.equal(DEFAULT_NOTIFICATION_PREFERENCES.budgetExceededAlerts, true);

  const mem = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
  };
  mem.set(
    NOTIFICATION_PREFS_STORAGE_KEY,
    JSON.stringify({
      enabled: true,
      whatsappPurchaseInvoices: true,
      bankReconciliationUpdates: true,
    })
  );
  const loadedLegacy = loadNotificationPreferences(mockStorage);
  assert.equal(loadedLegacy.budgetExceededAlerts, true);

  const snapshot = makeSnapshot();
  const exceededAlerts = detectBudgetExceededCfoAlerts(snapshot);
  assert.ok(
    exceededAlerts.length >= 1,
    'Expected at least one >=100% budget exceeded CFO escalation alert in seed'
  );

  const coffeeEsc = exceededAlerts.find(
    (a) => a.budgetId === 'bgt_najd_coffee'
  );
  assert.ok(coffeeEsc, 'Expected coffee beans category to exceed 100%');
  assert.equal(coffeeEsc.toastKind, 'budget_exceeded');
  assert.ok(coffeeEsc.burnRatePct >= 100);
  assert.ok(coffeeEsc.overageSar > 0);
  assert.ok(coffeeEsc.projectedMonthEndSar >= coffeeEsc.actualSpentSar);
  assert.match(coffeeEsc.title, /تصعيد عاجل للمدير المالي/);

  // Deduplication prevents re-emitting the same exceeded category
  const seen = new Set(exceededAlerts.map((a) => a.dedupeKey));
  const secondPass = detectBudgetExceededCfoAlerts(snapshot, { seenKeys: seen });
  assert.equal(secondPass.length, 0);

  // Notification Center event maps to budget_exceeded + analytics
  const notifEv = toBudgetExceededBrowserNotificationEvent(coffeeEsc);
  assert.equal(notifEv.category, 'budget_exceeded');
  assert.equal(notifEv.severity, 'high');
  assert.equal(notifEv.targetTab, 'analytics');
  assert.equal(notifEv.targetEntityId, 'bgt_najd_coffee');
});

