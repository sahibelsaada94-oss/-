import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { BellRing, CheckCircle2, CheckSquare, Eye, Sparkles } from 'lucide-react';
import {
  AuthLoginScreen,
  type AuthRolesStatus,
} from './components/AuthLoginScreen';
import { BudgetThresholdToastStack } from './components/BudgetThresholdToastStack';
import { DashboardFeed } from './components/DashboardFeed';
import { type ActiveTab, LayoutShell } from './components/LayoutShell';

const AccountingView = lazy(() =>
  import('./components/AccountingView').then((m) => ({ default: m.AccountingView }))
);
const AiCfoCopilotDrawer = lazy(() =>
  import('./components/AiCfoCopilotDrawer').then((m) => ({
    default: m.AiCfoCopilotDrawer,
  }))
);
const AnalyticsView = lazy(() =>
  import('./components/AnalyticsView').then((m) => ({ default: m.AnalyticsView }))
);
const ApprovalWorkflowPanel = lazy(() =>
  import('./components/ApprovalWorkflowPanel').then((m) => ({
    default: m.ApprovalWorkflowPanel,
  }))
);
const CollectionsAgentView = lazy(() =>
  import('./components/CollectionsAgentView').then((m) => ({
    default: m.CollectionsAgentView,
  }))
);
const CrmOperationsView = lazy(() =>
  import('./components/CrmOperationsView').then((m) => ({
    default: m.CrmOperationsView,
  }))
);
const HrView = lazy(() =>
  import('./components/HrView').then((m) => ({ default: m.HrView }))
);
const IntegrationsAppsView = lazy(() =>
  import('./components/IntegrationsAppsView').then((m) => ({
    default: m.IntegrationsAppsView,
  }))
);
const InventoryView = lazy(() =>
  import('./components/InventoryView').then((m) => ({ default: m.InventoryView }))
);
const PdfPreviewModal = lazy(() =>
  import('./components/PdfPreviewModal').then((m) => ({ default: m.PdfPreviewModal }))
);
const PosView = lazy(() =>
  import('./components/PosView').then((m) => ({ default: m.PosView }))
);
const PurchaseInvoicesView = lazy(() =>
  import('./components/PurchaseInvoicesView').then((m) => ({
    default: m.PurchaseInvoicesView,
  }))
);
const ReconciliationView = lazy(() =>
  import('./components/ReconciliationView').then((m) => ({
    default: m.ReconciliationView,
  }))
);
const SalesAgentView = lazy(() =>
  import('./components/SalesAgentView').then((m) => ({ default: m.SalesAgentView }))
);
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView }))
);
const SuppliersView = lazy(() =>
  import('./components/SuppliersView').then((m) => ({ default: m.SuppliersView }))
);
const ZatcaTaxView = lazy(() =>
  import('./components/ZatcaTaxView').then((m) => ({ default: m.ZatcaTaxView }))
);

function TabLoadingFallback() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3 animate-pulse"
    >
      <div className="h-5 w-48 bg-slate-200 dark:bg-slate-800 rounded" />
      <div className="h-3 w-72 max-w-full bg-slate-100 dark:bg-slate-800/70 rounded" />
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
        <div className="h-24 bg-slate-100 dark:bg-slate-800/60 rounded-xl" />
        <div className="h-24 bg-slate-100 dark:bg-slate-800/60 rounded-xl" />
        <div className="h-24 bg-slate-100 dark:bg-slate-800/60 rounded-xl" />
      </div>
      <div className="text-[11px] text-slate-400 pt-1">جارٍ تحميل الوحدة...</div>
    </div>
  );
}
import {
  type AuditAnomalyToastItem,
  type BrowserNotificationCategory,
  type BrowserNotificationEvent,
  type BrowserNotificationPermission,
  type BrowserNotificationPreferences,
  type BrowserNotificationRecord,
  type CfoProactiveToastItem,
  detectAuditAnomalyToastAlerts,
  detectBudgetExceededCfoAlerts,
  detectBudgetThresholdAlerts,
  detectLedgerNotificationEvents,
  detectStaleInvoiceToastAlerts,
  dispatchBrowserNotification,
  getBrowserNotificationPermission,
  isCfoBudgetRole,
  loadNotificationPreferences,
  requestBrowserNotificationPermission,
  saveNotificationPreferences,
  toAuditAnomalyBrowserNotificationEvent,
  toBudgetBrowserNotificationEvent,
  toBudgetExceededBrowserNotificationEvent,
  toStaleInvoiceBrowserNotificationEvent,
} from './lib/browserNotifications';
import { downloadPdfReport } from './lib/pdfRenderer';
import type { PdfReportSpec } from './lib/reportBuilders';
import {
  applyThemeModeToDocument,
  loadThemeMode,
  saveThemeMode,
  type ThemeMode,
} from './lib/themePreferences';
import type {
  CompanionAppMode,
  ErpModuleKey,
  OrgErpState,
} from './types/erp';
import type {
  ActivityType,
  AuditAnomalyFinding,
  BankReceiptMatchResult,
  CollectionLogEntry,
  CollectionReplyParsed,
  CsvColumnMapping,
  CsvDelimiter,
  ExchangeRatesToSar,
  ExpenseBudgetCategory,
  ExtractedBankReceiptPayload,
  Invoice,
  LedgerSnapshot,
  PaymentMethod,
  SupportedCurrency,
  UserRole,
  WhatsAppReportSchedule,
} from './types/ledger';

async function apiJson<T>(
  url: string,
  options?: RequestInit,
  authToken?: string | null,
  onUnauthorized?: () => void
): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      ...(options?.headers || {}),
    },
  });
  const data = (await res.json()) as T & { error?: string };
  if (res.status === 401 && onUnauthorized) {
    onUnauthorized();
  }
  if (!res.ok) {
    throw new Error(data.error || 'حدث خطأ أثناء الاتصال بالخادم.');
  }
  return data;
}

export default function App() {
  const [snapshot, setSnapshot] = useState<LedgerSnapshot | null>(null);
  const [erpState, setErpState] = useState<OrgErpState | null>(null);
  const [companionMode, setCompanionMode] =
    useState<CompanionAppMode>('full_erp');
  const [settingsInitialSubTab, setSettingsInitialSubTab] = useState<
    'general' | 'whatsapp_reports' | 'modules'
  >('general');
  const [loading, setLoading] = useState(true);
  const [authReady, setAuthReady] = useState(false);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const authTokenRef = useRef<string | null>(null);
  authTokenRef.current = authToken;
  const [aiCfoOpen, setAiCfoOpen] = useState(false);
  const [aiCfoInitialPrompt, setAiCfoInitialPrompt] = useState<string | null>(null);
  const [approvalsOpen, setApprovalsOpen] = useState(false);
  const getAuthHeaders = useCallback((): Record<string, string> => {
    return authTokenRef.current
      ? { Authorization: `Bearer ${authTokenRef.current}` }
      : {};
  }, []);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [authRolesStatus, setAuthRolesStatus] = useState<AuthRolesStatus>({
    owner: { configured: false, source: 'unset' },
    accountant: { configured: false, source: 'unset' },
  });
  const [pendingRoleModal, setPendingRoleModal] = useState<'owner' | 'accountant' | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [userRole, setUserRole] = useState<UserRole>('owner');
  const roleRef = useRef<UserRole>('owner');
  roleRef.current = userRole;
  const [selectedEntityId, setSelectedEntityId] = useState<string | undefined>(
    undefined
  );
  const [salesPrefill, setSalesPrefill] = useState<{
    itemName: string;
    promoFloor: number;
    nonce: number;
  } | null>(null);
  const [busyAlertId, setBusyAlertId] = useState<string | null>(null);
  const [activePdfReport, setActivePdfReport] = useState<PdfReportSpec | null>(
    null
  );
  const [exportedPdfNotice, setExportedPdfNotice] =
    useState<PdfReportSpec | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notifToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const snapshotRef = useRef<LedgerSnapshot | null>(null);
  snapshotRef.current = snapshot;

  const [themeMode, setThemeMode] = useState<ThemeMode>(() => loadThemeMode());
  useEffect(() => {
    applyThemeModeToDocument(themeMode);
    saveThemeMode(themeMode);
  }, [themeMode]);
  const handleToggleThemeMode = useCallback(() => {
    setThemeMode((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const [notificationPermission, setNotificationPermission] =
    useState<BrowserNotificationPermission>(() =>
      getBrowserNotificationPermission()
    );
  const [notificationPreferences, setNotificationPreferences] =
    useState<BrowserNotificationPreferences>(() =>
      loadNotificationPreferences()
    );
  const notifPrefsRef = useRef<BrowserNotificationPreferences>(
    notificationPreferences
  );
  notifPrefsRef.current = notificationPreferences;

  const [notificationRecords, setNotificationRecords] = useState<
    BrowserNotificationRecord[]
  >([]);
  const [liveNotifToast, setLiveNotifToast] =
    useState<BrowserNotificationRecord | null>(null);
  const [cfoToasts, setCfoToasts] = useState<CfoProactiveToastItem[]>([]);
  const seenNotifIdsRef = useRef<Set<string>>(new Set());
  const seenBudgetToastKeysRef = useRef<Set<string>>(new Set());
  const budgetToastTimersRef = useRef<
    Map<string, ReturnType<typeof setTimeout>>
  >(new Map());

  const clearBudgetToastTimer = useCallback((toastId: string) => {
    const existing = budgetToastTimersRef.current.get(toastId);
    if (existing) {
      clearTimeout(existing);
      budgetToastTimersRef.current.delete(toastId);
    }
  }, []);

  const dismissCfoToast = useCallback(
    (toastId: string) => {
      clearBudgetToastTimer(toastId);
      setCfoToasts((prev) => prev.filter((t) => t.id !== toastId));
    },
    [clearBudgetToastTimer]
  );

  const dismissAllCfoToasts = useCallback(() => {
    for (const timer of budgetToastTimersRef.current.values()) {
      clearTimeout(timer);
    }
    budgetToastTimersRef.current.clear();
    setCfoToasts([]);
  }, []);

  const scheduleCfoToastTimer = useCallback(
    (toastId: string) => {
      clearBudgetToastTimer(toastId);
      const timer = setTimeout(() => {
        budgetToastTimersRef.current.delete(toastId);
        setCfoToasts((prev) => prev.filter((t) => t.id !== toastId));
      }, 15000);
      budgetToastTimersRef.current.set(toastId, timer);
    },
    [clearBudgetToastTimer]
  );

  useEffect(() => {
    return () => {
      for (const timer of budgetToastTimersRef.current.values()) {
        clearTimeout(timer);
      }
      budgetToastTimersRef.current.clear();
    };
  }, []);

  const handleNavigateFromNotification = useCallback(
    (
      event: Pick<BrowserNotificationEvent, 'targetTab' | 'targetEntityId'> & {
        id?: string;
      }
    ) => {
      if (event.id) {
        setNotificationRecords((prev) =>
          prev.map((r) => (r.id === event.id ? { ...r, read: true } : r))
        );
      }
      setSelectedEntityId(event.targetEntityId || undefined);
      setActiveTab(event.targetTab);
      setLiveNotifToast(null);
      if (event.targetTab === 'analytics') {
        const isAuditTarget =
          typeof event.targetEntityId === 'string' &&
          event.targetEntityId.startsWith('audit_');
        setTimeout(() => {
          const targetEl = isAuditTarget
            ? document.querySelector('[data-testid="financial-audit-assistant"]')
            : document.getElementById('expense-budget-burn-section');
          targetEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 80);
      }
    },
    []
  );

  const emitNotificationEvents = useCallback(
    (
      events: BrowserNotificationEvent[],
      options?: { skipLiveBanner?: boolean }
    ) => {
      const fresh = events.filter((ev) => !seenNotifIdsRef.current.has(ev.id));
      if (fresh.length === 0) return;

      const createdRecords: BrowserNotificationRecord[] = fresh.map((ev) => {
        seenNotifIdsRef.current.add(ev.id);
        const { deliveredNatively } = dispatchBrowserNotification(ev, {
          onSelect: (clicked) => handleNavigateFromNotification(clicked),
        });
        return {
          ...ev,
          read: false,
          deliveredNatively,
        };
      });

      setNotificationRecords((prev) => [...createdRecords, ...prev].slice(0, 25));
      if (!options?.skipLiveBanner) {
        setLiveNotifToast(createdRecords[0]);
        if (notifToastTimerRef.current) {
          clearTimeout(notifToastTimerRef.current);
        }
        notifToastTimerRef.current = setTimeout(() => {
          setLiveNotifToast(null);
        }, 9000);
      }
    },
    [handleNavigateFromNotification]
  );

  const pushCfoToasts = useCallback(
    (alerts: CfoProactiveToastItem[]) => {
      if (alerts.length === 0) return;
      setCfoToasts((prev) => {
        const existingIds = new Set(prev.map((t) => t.id));
        const additions = alerts.filter((a) => !existingIds.has(a.id));
        if (additions.length === 0) return prev;
        for (const item of additions) {
          scheduleCfoToastTimer(item.id);
        }
        return [...additions, ...prev].slice(0, 8);
      });

      const exceededEvents = alerts
        .filter(
          (item): item is Extract<CfoProactiveToastItem, { toastKind: 'budget_exceeded' }> =>
            item.toastKind === 'budget_exceeded'
        )
        .map((item) => toBudgetExceededBrowserNotificationEvent(item));

      const standardEvents = alerts
        .filter((item) => item.toastKind !== 'budget_exceeded')
        .map((item) => {
          if (item.toastKind === 'stale_purchase') {
            return toStaleInvoiceBrowserNotificationEvent(item);
          }
          if (item.toastKind === 'audit_anomaly') {
            return toAuditAnomalyBrowserNotificationEvent(item);
          }
          return toBudgetBrowserNotificationEvent(item);
        });

      if (standardEvents.length > 0) {
        emitNotificationEvents(standardEvents, {
          skipLiveBanner: true,
        });
      }
      if (exceededEvents.length > 0) {
        emitNotificationEvents(exceededEvents, {
          skipLiveBanner: false,
        });
      }
    },
    [emitNotificationEvents, scheduleCfoToastTimer]
  );

  const evaluateCfoProactiveAlerts = useCallback(
    (nextSnapshot: LedgerSnapshot, role: UserRole) => {
      if (!isCfoBudgetRole(role)) {
        dismissAllCfoToasts();
        return;
      }
      if (!notifPrefsRef.current.enabled) {
        return;
      }

      const toAdd: CfoProactiveToastItem[] = [];

      const exceededBudgetIds = new Set<string>();
      if (notifPrefsRef.current.budgetExceededAlerts) {
        const exceededAlerts = detectBudgetExceededCfoAlerts(nextSnapshot, {
          seenKeys: seenBudgetToastKeysRef.current,
        });
        for (const exc of exceededAlerts) {
          seenBudgetToastKeysRef.current.add(exc.dedupeKey);
          exceededBudgetIds.add(exc.budgetId);
          toAdd.push(exc);
        }
      }

      if (notifPrefsRef.current.budgetThresholdAlerts) {
        const budgetAlerts = detectBudgetThresholdAlerts(nextSnapshot, {
          seenKeys: seenBudgetToastKeysRef.current,
        });
        for (const a of budgetAlerts) {
          seenBudgetToastKeysRef.current.add(a.dedupeKey);
          if (a.tier === 'exceeded_100' && exceededBudgetIds.has(a.budgetId)) {
            continue;
          }
          toAdd.push({ ...a, toastKind: 'budget' as const });
        }
      }

      if (notifPrefsRef.current.stalePendingInvoicesAlerts) {
        const staleAlerts = detectStaleInvoiceToastAlerts(nextSnapshot, {
          seenKeys: seenBudgetToastKeysRef.current,
        });
        for (const s of staleAlerts) {
          seenBudgetToastKeysRef.current.add(s.dedupeKey);
          toAdd.push(s);
        }
      }

      if (notifPrefsRef.current.auditAnomalyAlerts) {
        const auditAlerts = detectAuditAnomalyToastAlerts(nextSnapshot, {
          seenKeys: seenBudgetToastKeysRef.current,
        });
        for (const audit of auditAlerts) {
          seenBudgetToastKeysRef.current.add(audit.dedupeKey);
          toAdd.push(audit);
        }
      }

      if (toAdd.length > 0) {
        pushCfoToasts(toAdd);
      }
    },
    [dismissAllCfoToasts, pushCfoToasts]
  );

  useEffect(() => {
    if (!isCfoBudgetRole(userRole)) {
      dismissAllCfoToasts();
      return;
    }
    if (snapshotRef.current) {
      evaluateCfoProactiveAlerts(snapshotRef.current, userRole);
    }
  }, [userRole, dismissAllCfoToasts, evaluateCfoProactiveAlerts]);

  const applySnapshotUpdate = useCallback(
    (
      nextSnapshot: LedgerSnapshot,
      options?: { suppressNotifications?: boolean }
    ) => {
      const prevSnapshot = snapshotRef.current;
      snapshotRef.current = nextSnapshot;
      setSnapshot(nextSnapshot);

      if (!options?.suppressNotifications && prevSnapshot) {
        const events = detectLedgerNotificationEvents(
          prevSnapshot,
          nextSnapshot,
          notifPrefsRef.current
        );
        if (events.length > 0) {
          emitNotificationEvents(events);
        }
      }

      evaluateCfoProactiveAlerts(nextSnapshot, roleRef.current);
    },
    [emitNotificationEvents, evaluateCfoProactiveAlerts]
  );

  const handleRequestNotificationPermission = useCallback(async () => {
    const nextPerm = await requestBrowserNotificationPermission();
    setNotificationPermission(nextPerm);
  }, []);

  const handleUpdateNotificationPreferences = useCallback(
    (next: BrowserNotificationPreferences) => {
      notifPrefsRef.current = next;
      setNotificationPreferences(next);
      saveNotificationPreferences(next);
    },
    []
  );

  const handleSendTestNotification = useCallback(
    (category: BrowserNotificationCategory = 'whatsapp_purchase') => {
      const now = Date.now();
      const activeOrg = snapshotRef.current?.organization;
      const cfoName =
        activeOrg?.whatsappReportSchedule?.cfoName || 'المدير المالي';

      if (category === 'budget_exceeded') {
        pushCfoToasts([
          {
            id: `toast_test_bgt_exc_${now}`,
            toastKind: 'budget_exceeded',
            dedupeKey: `test-exceeded:${now}`,
            orgId: activeOrg?.id || 'org_test',
            orgName: activeOrg?.name || 'المنشأة',
            cfoName,
            monthKey: '2026-12',
            monthLabelAr: 'ديسمبر 2026',
            budgetId: 'bgt_test_exceeded',
            categoryName: 'التغليف والأكواب والأغطية',
            burnRatePct: 118.4,
            actualSpentSar: 2132,
            monthlyLimitSar: 1800,
            overageSar: 332,
            matchedEntriesCount: 4,
            projectedMonthEndSar: 2840,
            title: 'تصعيد عاجل للمدير المالي: تجاوز 100% في بند التغليف والأكواب والأغطية (118.4%)',
            message:
              'تجاوز بند "التغليف والأكواب والأغطية" سقفه الشهري (1,800 ر.س) بصرف فعلي 2,132 ر.س وبفائض صرف قدره 332 ر.س خلال ديسمبر 2026 (4 بنود مطابقة).',
            recommendedAction:
              'مراجعة فواتير البند وتجميد الصرف الإضافي أو تعديل السقف المالي فوراً.',
            createdAt: new Date(now).toISOString(),
          },
        ]);
        return;
      }

      if (category === 'budget_threshold') {
        pushCfoToasts([
          {
            id: `toast_test_bgt_${now}`,
            toastKind: 'budget',
            dedupeKey: `test:${now}`,
            orgId: activeOrg?.id || 'org_test',
            orgName: activeOrg?.name || 'المنشأة',
            cfoName,
            monthKey: '2026-12',
            monthLabelAr: 'ديسمبر 2026',
            budgetId: 'bgt_test',
            categoryName: 'التغليف والأكواب والأغطية',
            tier: 'approaching_90',
            burnRatePct: 92.5,
            actualSpentSar: 1665,
            monthlyLimitSar: 1800,
            remainingSar: 135,
            projectedBurnRatePct: 108.4,
            title: 'تنبيه تجريبي: اقتراب من سقف الميزانية (92.5%)',
            message:
              'بلغ الصرف الفعلي 1,665.00 ر.س من أصل 1,800.00 ر.س — المتبقي 135.00 ر.س فقط في ديسمبر 2026.',
            createdAt: new Date(now).toISOString(),
          },
        ]);
        return;
      }

      if (category === 'stale_purchase') {
        pushCfoToasts([
          {
            id: `toast_test_stale_${now}`,
            toastKind: 'stale_purchase',
            dedupeKey: `test-stale:${now}`,
            orgId: activeOrg?.id || 'org_test',
            orgName: activeOrg?.name || 'المنشأة',
            cfoName,
            invoiceId: 'inv_pur_1',
            invoiceNumber: 'RWD-2026-8841',
            partyName: 'شركة الرواد للبن الأخضر',
            issueDate: '2026-12-01',
            ageDays: 10,
            totalAmountSar: 1817,
            title: 'تنبيه تجريبي: فاتورة مشتريات متأخرة منذ 10 يوماً',
            message:
              'فاتورة شركة الرواد للبن الأخضر بمبلغ 1,817.00 ر.س لم يُتخذ قرار بشأنها منذ أكثر من 7 أيام.',
            createdAt: new Date(now).toISOString(),
          },
        ]);
        return;
      }

      if (category === 'audit_anomaly') {
        pushCfoToasts([
          {
            id: `toast_test_audit_${now}`,
            toastKind: 'audit_anomaly',
            dedupeKey: `test-audit:${now}`,
            orgId: activeOrg?.id || 'org_test',
            orgName: activeOrg?.name || 'المنشأة',
            cfoName,
            findingId: `audit_test_${now}`,
            severity: 'high',
            detectedAmountSar: 4850,
            variancePct: 48.2,
            targetTab: 'analytics',
            title: 'مساعد التدقيق المالي: ارتفاع إنفاق غير طبيعي لدى مورد',
            message:
              'رصد مساعد التدقيق المالي قفزة بنسبة 48.2% في إجمالي فواتير أحد الموردين مقارنة بمتوسط الأشهر السابقة.',
            recommendation:
              'مراجعة أوامر الشراء وعروض الأسعار البديلة قبل اعتماد الدفعات القادمة.',
            createdAt: new Date(now).toISOString(),
          },
        ]);
        return;
      }

      const event: BrowserNotificationEvent =
        category === 'reconciliation'
          ? {
              id: `notif_test_rec_${now}`,
              category: 'reconciliation',
              title: 'تنبيه تجريبي: تحديث حالة المطابقة البنكية',
              body: 'تمت مطابقة دفعة مدى بقيمة 1,471.43 ر.س في كشف مصرف الراجحي.',
              tag: `madar-test-rec-${now}`,
              severity: 'medium',
              targetTab: 'reconciliation',
              createdAt: new Date(now).toISOString(),
            }
          : {
              id: `notif_test_wa_${now}`,
              category: 'whatsapp_purchase',
              title: 'تنبيه تجريبي: فاتورة مشتريات جديدة عبر واتساب',
              body: 'شركة الرواد للبن الأخضر · فاتورة رقم RWD-TEST (1,817.00 ر.س) جاهزة للمراجعة.',
              tag: `madar-test-wa-${now}`,
              severity: 'high',
              targetTab: 'purchases',
              createdAt: new Date(now).toISOString(),
            };
      emitNotificationEvents([event]);
    },
    [emitNotificationEvents, pushCfoToasts]
  );

  useEffect(() => {
    const syncPermission = () => {
      setNotificationPermission(getBrowserNotificationPermission());
    };
    window.addEventListener('focus', syncPermission);
    document.addEventListener('visibilitychange', syncPermission);
    return () => {
      window.removeEventListener('focus', syncPermission);
      document.removeEventListener('visibilitychange', syncPermission);
    };
  }, []);

  const handleExportPdf = useCallback(async (spec: PdfReportSpec) => {
    try {
      setErrorBanner(null);
      await downloadPdfReport(spec, snapshotRef.current?.organization);
      setExportedPdfNotice(spec);
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = setTimeout(() => {
        setExportedPdfNotice(null);
      }, 9000);
    } catch (err) {
      setErrorBanner(
        (err as Error).message || 'تعذر تصدير التقرير بصيغة PDF.'
      );
    }
  }, []);

  const handleSessionExpired = useCallback(() => {
    authTokenRef.current = null;
    setAuthToken(null);
    setSnapshot(null);
    setErpState(null);
    setPendingRoleModal(null);
    setAuthNotice('انتهت الجلسة. يرجى تسجيل الدخول مرة أخرى.');
  }, []);

  const fetchAuthStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/status', {
        headers: authTokenRef.current
          ? { Authorization: `Bearer ${authTokenRef.current}` }
          : undefined,
      });
      if (res.ok) {
        const data = (await res.json()) as { roles?: AuthRolesStatus };
        if (data.roles) {
          setAuthRolesStatus(data.roles);
        }
      }
    } catch {
      // Keep current status
    } finally {
      setAuthReady(true);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchAuthStatus();
  }, [fetchAuthStatus]);

  const loadLedger = useCallback(
    async (orgId?: string, suppressNotifications = true, tokenOverride?: string | null) => {
      const tokenToUse = tokenOverride !== undefined ? tokenOverride : authTokenRef.current;
      if (!tokenToUse) {
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        setErrorBanner(null);
        const query = orgId ? `?orgId=${encodeURIComponent(orgId)}` : '';
        const [data, erp] = await Promise.all([
          apiJson<LedgerSnapshot>(`/api/ledger${query}`, undefined, tokenToUse, handleSessionExpired),
          apiJson<OrgErpState>(`/api/erp/state${query}`, undefined, tokenToUse, handleSessionExpired),
        ]);
        applySnapshotUpdate(data, { suppressNotifications });
        setErpState(erp);
      } catch (err) {
        setErrorBanner((err as Error).message);
      } finally {
        setLoading(false);
      }
    },
    [applySnapshotUpdate, handleSessionExpired]
  );

  // Background polling to catch external WhatsApp purchase invoices or bank reconciliation updates
  useEffect(() => {
    const timer = setInterval(() => {
      const currentOrgId = snapshotRef.current?.organization.id;
      const tokenToUse = authTokenRef.current;
      if (!currentOrgId || !tokenToUse) return;
      void apiJson<LedgerSnapshot>(
        `/api/ledger?orgId=${encodeURIComponent(currentOrgId)}`,
        undefined,
        tokenToUse,
        handleSessionExpired
      )
        .then((data) => {
          applySnapshotUpdate(data, { suppressNotifications: false });
        })
        .catch(() => {
          // Silent background poll failure
        });
    }, 15000);
    return () => clearInterval(timer);
  }, [applySnapshotUpdate, handleSessionExpired]);

  const handleAuthenticated = useCallback(
    async (payload: {
      token: string;
      role: UserRole;
      updatedStatus?: AuthRolesStatus;
    }) => {
      const prevToken = authTokenRef.current;
      if (prevToken && prevToken !== payload.token) {
        void fetch('/api/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${prevToken}` },
        }).catch(() => {});
      }
      authTokenRef.current = payload.token;
      roleRef.current = payload.role;
      setAuthToken(payload.token);
      setUserRole(payload.role);
      setAuthNotice(null);
      setPendingRoleModal(null);
      if (payload.updatedStatus) {
        setAuthRolesStatus(payload.updatedStatus);
      }
      setErrorBanner(null);
      await loadLedger(snapshotRef.current?.organization.id, true, payload.token);
    },
    [loadLedger]
  );

  const handleSignOut = useCallback(async () => {
    const tokenToRevoke = authTokenRef.current;
    if (tokenToRevoke) {
      void fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenToRevoke}` },
      }).catch(() => {});
    }
    authTokenRef.current = null;
    setAuthToken(null);
    setSnapshot(null);
    setErpState(null);
    setPendingRoleModal(null);
    setAuthNotice(null);
    setErrorBanner(null);
    void fetchAuthStatus();
  }, [fetchAuthStatus]);

  const handleRequestRoleSwitch = useCallback(
    async (nextRole: UserRole) => {
      if (nextRole === userRole) return;
      if (nextRole === 'owner' || nextRole === 'accountant') {
        await fetchAuthStatus();
        setPendingRoleModal(nextRole);
        return;
      }
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ role: 'sales_rep' }),
        });
        const data = (await res.json()) as {
          token?: string;
          role?: UserRole;
          error?: string;
        };
        if (!res.ok || !data.token || !data.role) {
          throw new Error(data.error || 'تعذر تبديل الدور.');
        }
        await handleAuthenticated({ token: data.token, role: data.role });
      } catch (err) {
        setErrorBanner((err as Error).message);
      }
    },
    [fetchAuthStatus, handleAuthenticated, userRole]
  );

  const handleChangePassword = useCallback(
    async (payload: {
      targetRole: 'owner' | 'accountant';
      currentPassword?: string;
      newPassword: string;
    }) => {
      const data = await apiJson<{
        ok: boolean;
        role: 'owner' | 'accountant';
        status: { configured: boolean; source: 'env' | 'claimed' | 'unset' };
      }>(
        '/api/auth/change-password',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
        authTokenRef.current,
        handleSessionExpired
      );
      if (data.status) {
        setAuthRolesStatus((prev) => ({
          ...prev,
          [data.role]: data.status,
        }));
      }
    },
    [handleSessionExpired]
  );

  const callApi = <T,>(url: string, options?: RequestInit) =>
    apiJson<T>(url, options, authTokenRef.current, handleSessionExpired);

  const postErp = async (url: string, body: Record<string, unknown>) => {
    try {
      setErrorBanner(null);
      const nextErp = await callApi<OrgErpState>(url, {
        method: 'POST',
        body: JSON.stringify({
          orgId: snapshot?.organization.id,
          ...body,
        }),
      });
      setErpState(nextErp);
    } catch (err) {
      setErrorBanner((err as Error).message);
      throw err;
    }
  };

  const handleUpdateModules = async (enabledModules: ErpModuleKey[]) => {
    if (!snapshot) return;
    try {
      setErrorBanner(null);
      const nextErp = await callApi<OrgErpState>('/api/erp/modules', {
        method: 'PUT',
        body: JSON.stringify({
          orgId: snapshot.organization.id,
          enabledModules,
        }),
      });
      setErpState(nextErp);
    } catch (err) {
      setErrorBanner((err as Error).message);
    }
  };

  const handleSwitchOrg = async (orgId: string) => {
    try {
      setErrorBanner(null);
      const [data, erp] = await Promise.all([
        callApi<LedgerSnapshot>('/api/org/switch', {
          method: 'POST',
          body: JSON.stringify({ orgId }),
        }),
        callApi<OrgErpState>(`/api/erp/state?orgId=${encodeURIComponent(orgId)}`),
      ]);
      applySnapshotUpdate(data, { suppressNotifications: true });
      setErpState(erp);
      setSelectedEntityId(undefined);
    } catch (err) {
      setErrorBanner((err as Error).message);
    }
  };

  const handleAlertAction = async (
    alertId: string,
    action: 'approve' | 'dispute' | 'resolve'
  ) => {
    setBusyAlertId(alertId);
    try {
      setErrorBanner(null);
      const data = await callApi<LedgerSnapshot>(
        `/api/alerts/${encodeURIComponent(alertId)}/action`,
        {
          method: 'POST',
          body: JSON.stringify({ action }),
        }
      );
      applySnapshotUpdate(data);
    } catch (err) {
      setErrorBanner((err as Error).message);
    } finally {
      setBusyAlertId(null);
    }
  };

  const handleInspectEntity = (tab: ActiveTab, entityId: string) => {
    setSelectedEntityId(entityId || undefined);
    setActiveTab(tab);
  };

  const handleIngestInvoice = async (payload: {
    source: Invoice['source'];
    rawText?: string;
    fileBase64?: string;
    mimeType?: string;
    fileName?: string;
  }): Promise<string | null> => {
    if (!snapshot) return null;
    const result = await callApi<{
      snapshot: LedgerSnapshot;
      createdInvoiceId: string;
    }>('/api/purchases/ingest', {
      method: 'POST',
      body: JSON.stringify({
        orgId: snapshot.organization.id,
        ...payload,
      }),
    });
    applySnapshotUpdate(result.snapshot);
    return result.createdInvoiceId;
  };

  const handleDecideInvoice = async (
    invoiceId: string,
    decision: 'approved' | 'disputed',
    editedItems?: Array<{
      id: string;
      quantity: number | null;
      unitPrice: number | null;
      lineTotal: number | null;
    }>
  ) => {
    const data = await callApi<LedgerSnapshot>(
      `/api/invoices/${encodeURIComponent(invoiceId)}/decision`,
      {
        method: 'POST',
        body: JSON.stringify({ decision, editedItems }),
      }
    );
    applySnapshotUpdate(data);
  };

  const handleCreateConversation = async (
    name: string,
    phone: string
  ): Promise<string | null> => {
    if (!snapshot) return null;
    const data = await callApi<{
      conversation: { id: string };
      snapshot: LedgerSnapshot;
    }>('/api/sales/conversations', {
      method: 'POST',
      body: JSON.stringify({
        orgId: snapshot.organization.id,
        customerName: name,
        customerPhone: phone,
      }),
    });
    applySnapshotUpdate(data.snapshot);
    return data.conversation.id;
  };

  const handleSendMessage = async (conversationId: string, text: string) => {
    const data = await callApi<{ snapshot: LedgerSnapshot }>(
      `/api/sales/conversations/${encodeURIComponent(conversationId)}/message`,
      {
        method: 'POST',
        body: JSON.stringify({ text }),
      }
    );
    applySnapshotUpdate(data.snapshot);
  };

  const handleIssueDirectInvoice = async (
    conversationId: string,
    payload: {
      itemId: string;
      quantity: number;
      unitPrice: number;
      paymentMethod: PaymentMethod;
      currency?: SupportedCurrency;
      exchangeRateToSar?: number;
    }
  ) => {
    const data = await callApi<{ snapshot: LedgerSnapshot }>(
      `/api/sales/conversations/${encodeURIComponent(
        conversationId
      )}/issue-invoice`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
    applySnapshotUpdate(data.snapshot);
  };

  const handleSimulatePay = async (
    paymentId: string,
    method: PaymentMethod
  ) => {
    try {
      setErrorBanner(null);
      const data = await callApi<LedgerSnapshot>(
        `/api/payments/${encodeURIComponent(paymentId)}/simulate-pay`,
        {
          method: 'POST',
          body: JSON.stringify({ method }),
        }
      );
      applySnapshotUpdate(data);
    } catch (err) {
      setErrorBanner((err as Error).message);
    }
  };

  const handleDispatchCollectionReminders = async (invoiceIds?: string[]) => {
    if (!snapshot) return { dispatchedCount: 0 };
    const result = await callApi<{
      snapshot: LedgerSnapshot;
      dispatchedCount: number;
    }>('/api/collections/send-reminders', {
      method: 'POST',
      body: JSON.stringify({
        orgId: snapshot.organization.id,
        invoiceIds,
        referenceDate: '2026-12-22',
      }),
    });
    applySnapshotUpdate(result.snapshot);
    return { dispatchedCount: result.dispatchedCount };
  };

  const handleCollectionCustomerReply = async (params: {
    invoiceId: string;
    customerMessage: string;
    referenceDate?: string;
  }) => {
    if (!snapshot) {
      throw new Error('لم يتم تحميل البيانات بعد.');
    }
    const result = await callApi<{
      snapshot: LedgerSnapshot;
      eventType: CollectionLogEntry['eventType'];
      promisedPayDate: string | null;
      agentReplyText: string;
      parsedReply: CollectionReplyParsed;
    }>('/api/collections/reply', {
      method: 'POST',
      body: JSON.stringify({
        orgId: snapshot.organization.id,
        invoiceId: params.invoiceId,
        customerMessage: params.customerMessage,
        referenceDate: params.referenceDate || '2026-12-22',
      }),
    });
    applySnapshotUpdate(result.snapshot);
    return {
      eventType: result.eventType,
      promisedPayDate: result.promisedPayDate,
      agentReplyText: result.agentReplyText,
      parsedReply: result.parsedReply,
    };
  };

  const handleVerifyBankReceipt = async (params: {
    targetInvoiceId?: string;
    fileBase64?: string;
    mimeType?: string;
    rawText?: string;
    fileName?: string;
  }) => {
    if (!snapshot) {
      throw new Error('لم يتم تحميل البيانات بعد.');
    }
    const result = await callApi<{
      snapshot: LedgerSnapshot;
      extractedReceipt: ExtractedBankReceiptPayload;
      matchResult: BankReceiptMatchResult;
    }>('/api/collections/verify-receipt', {
      method: 'POST',
      body: JSON.stringify({
        orgId: snapshot.organization.id,
        targetInvoiceId: params.targetInvoiceId,
        fileBase64: params.fileBase64,
        mimeType: params.mimeType,
        rawText: params.rawText,
        fileName: params.fileName,
      }),
    });
    applySnapshotUpdate(result.snapshot);
    return {
      extractedReceipt: result.extractedReceipt,
      matchResult: result.matchResult,
    };
  };

  const handleImportSampleBank = async () => {
    if (!snapshot) return;
    const data = await callApi<LedgerSnapshot>('/api/reconciliation/import', {
      method: 'POST',
      body: JSON.stringify({
        orgId: snapshot.organization.id,
        useSample: true,
      }),
    });
    applySnapshotUpdate(data);
  };

  const handleImportCustomBankRow = async (row: {
    bankName: string;
    reference: string;
    valueDate: string;
    description: string;
    creditAmount: number;
    currency?: SupportedCurrency;
    exchangeRateToSar?: number;
    originalCreditAmount?: number;
  }) => {
    if (!snapshot) return;
    const data = await callApi<LedgerSnapshot>('/api/reconciliation/import', {
      method: 'POST',
      body: JSON.stringify({
        orgId: snapshot.organization.id,
        rows: [row],
      }),
    });
    applySnapshotUpdate(data);
  };

  const handleImportCsv = async (
    csvText: string,
    defaultBankName: string,
    options?: {
      defaultCurrency?: SupportedCurrency;
      exchangeRateToSar?: number;
      delimiter?: CsvDelimiter | 'auto';
      hasHeaderRow?: boolean;
      columnMapping?: Partial<CsvColumnMapping>;
    }
  ): Promise<number> => {
    if (!snapshot) return 0;
    const result = await callApi<{
      importedCount: number;
      snapshot: LedgerSnapshot;
    }>('/api/reconciliation/import-csv', {
      method: 'POST',
      body: JSON.stringify({
        orgId: snapshot.organization.id,
        csvText,
        defaultBankName,
        defaultCurrency: options?.defaultCurrency,
        exchangeRateToSar: options?.exchangeRateToSar,
        delimiter: options?.delimiter,
        hasHeaderRow: options?.hasHeaderRow,
        columnMapping: options?.columnMapping,
      }),
    });
    applySnapshotUpdate(result.snapshot);
    return result.importedCount;
  };

  const handleResolveException = async (recId: string, note: string) => {
    const data = await callApi<LedgerSnapshot>(
      `/api/reconciliation/${encodeURIComponent(recId)}/resolve`,
      {
        method: 'POST',
        body: JSON.stringify({ resolutionNote: note }),
      }
    );
    applySnapshotUpdate(data);
  };

  const handleSaveSettings = async (payload: {
    name: string;
    activityLabel: string;
    vatNumber: string;
    maxDiscountPct: number;
    currency?: SupportedCurrency;
    exchangeRates?: ExchangeRatesToSar;
    phone?: string;
    email?: string;
    address?: string;
    website?: string;
    logoDataUrl?: string;
    expenseBudgets?: ExpenseBudgetCategory[];
    itemUpdates: Array<{
      id: string;
      sellingPrice: number;
      minAllowedPrice: number;
    }>;
  }) => {
    if (!snapshot) return;
    const data = await callApi<LedgerSnapshot>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify({
        orgId: snapshot.organization.id,
        ...payload,
      }),
    });
    applySnapshotUpdate(data);
  };

  const handleUpdateExpenseBudgets = async (
    expenseBudgets: ExpenseBudgetCategory[]
  ) => {
    if (!snapshot) return;
    const data = await callApi<LedgerSnapshot>('/api/budgets', {
      method: 'PUT',
      body: JSON.stringify({
        orgId: snapshot.organization.id,
        expenseBudgets,
      }),
    });
    applySnapshotUpdate(data);
  };

  const handleSaveWhatsAppReportSchedule = async (
    schedule: WhatsAppReportSchedule
  ) => {
    if (!snapshot) return;
    const data = await callApi<LedgerSnapshot>('/api/whatsapp-reports/schedule', {
      method: 'PUT',
      body: JSON.stringify({
        orgId: snapshot.organization.id,
        schedule,
      }),
    });
    applySnapshotUpdate(data);
  };

  const handleSendWhatsAppReportNow = async (
    scheduleOverride?: Partial<WhatsAppReportSchedule>
  ) => {
    if (!snapshot) return;
    const data = await callApi<{ snapshot: LedgerSnapshot }>(
      '/api/whatsapp-reports/send-now',
      {
        method: 'POST',
        body: JSON.stringify({
          orgId: snapshot.organization.id,
          scheduleOverride,
        }),
      }
    );
    applySnapshotUpdate(data.snapshot);
  };

  const handleRunAutoArchive = async (): Promise<{
    archivedInvoicesCount: number;
    archivedReconciliationsCount: number;
  }> => {
    const res = await callApi<{
      snapshot: LedgerSnapshot;
      archivedInvoicesCount: number;
      archivedReconciliationsCount: number;
    }>('/api/archive/run', {
      method: 'POST',
      body: JSON.stringify({ orgId: snapshot?.organization.id }),
    });
    applySnapshotUpdate(res.snapshot, { suppressNotifications: true });
    return {
      archivedInvoicesCount: res.archivedInvoicesCount,
      archivedReconciliationsCount: res.archivedReconciliationsCount,
    };
  };

  const handleRestoreArchivedRecord = async (
    entityType: 'invoice' | 'reconciliation',
    id: string
  ): Promise<void> => {
    const nextSnapshot = await callApi<LedgerSnapshot>('/api/archive/restore', {
      method: 'POST',
      body: JSON.stringify({
        orgId: snapshot?.organization.id,
        entityType,
        id,
      }),
    });
    applySnapshotUpdate(nextSnapshot, { suppressNotifications: true });
  };

  const handleResetSeed = async (activityType: ActivityType) => {
    const data = await callApi<LedgerSnapshot>('/api/seed/reset', {
      method: 'POST',
      body: JSON.stringify({ activityType }),
    });
    const erp = await callApi<OrgErpState>(
      `/api/erp/state?orgId=${encodeURIComponent(data.organization.id)}`
    );
    seenNotifIdsRef.current.clear();
    seenBudgetToastKeysRef.current.clear();
    dismissAllCfoToasts();
    applySnapshotUpdate(data, { suppressNotifications: true });
    setErpState(erp);
    setSelectedEntityId(undefined);
    setActiveTab('dashboard');
  };

  const handleTestWhatsAppWebhook = async (): Promise<string> => {
    const data = await callApi<{
      agentReply: string;
      snapshot: LedgerSnapshot;
    }>('/api/webhooks/whatsapp', {
      method: 'POST',
      body: JSON.stringify({
        entry: [
          {
            changes: [
              {
                value: {
                  contacts: [
                    {
                      profile: { name: 'مقهى السراة (واتساب سحابي)' },
                      wa_id: '966558899001',
                    },
                  ],
                  messages: [
                    {
                      from: '966558899001',
                      type: 'text',
                      text: {
                        body: 'السلام عليكم، بكم كيس القهوة الإثيوبية لو باخذ 12 كيس؟',
                      },
                    },
                  ],
                },
              },
            ],
          },
        ],
      }),
    });
    applySnapshotUpdate(data.snapshot);
    return data.agentReply;
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="h-40 w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl animate-pulse" />
      </div>
    );
  }

  if (!authToken) {
    return (
      <AuthLoginScreen
        variant="screen"
        initialRole="owner"
        rolesStatus={authRolesStatus}
        themeMode={themeMode}
        onToggleThemeMode={handleToggleThemeMode}
        notice={authNotice}
        onAuthenticated={(payload) => void handleAuthenticated(payload)}
      />
    );
  }

  if (loading && !snapshot) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 p-8 max-w-7xl mx-auto space-y-6">
        <div className="h-12 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-32 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl animate-pulse"
            />
          ))}
        </div>
        <div className="h-72 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl animate-pulse" />
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 max-w-md w-full text-center space-y-4">
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            تعذر تحميل سجل مدار
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {errorBanner || 'حدث خطأ غير متوقع أثناء تحميل البيانات.'}
          </p>
          <button
            type="button"
            onClick={() => void loadLedger()}
            className="px-4 py-2 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
          >
            إعادة المحاولة
          </button>
        </div>
      </div>
    );
  }

  const openAlertsCount = snapshot.alerts.filter(
    (a) => a.status === 'open'
  ).length;

  const primaryActionLabel =
    activeTab === 'dashboard'
      ? 'فواتير المشتريات'
      : activeTab === 'purchases'
      ? 'الموردون'
      : activeTab === 'suppliers'
      ? 'وكيل المبيعات'
      : activeTab === 'sales'
      ? 'المطابقة البنكية'
      : activeTab === 'reconciliation'
      ? 'التحليلات والتوسع'
      : 'لوحة القرارات';

  const handlePrimaryAction = () => {
    if (activeTab === 'dashboard') setActiveTab('purchases');
    else if (activeTab === 'purchases') setActiveTab('suppliers');
    else if (activeTab === 'suppliers') setActiveTab('sales');
    else if (activeTab === 'sales') setActiveTab('reconciliation');
    else if (activeTab === 'reconciliation') setActiveTab('analytics');
    else setActiveTab('dashboard');
  };

  return (
    <LayoutShell
      activeTab={activeTab}
      onSelectTab={(tab) => {
        setSelectedEntityId(undefined);
        if (tab === 'settings') {
          setSettingsInitialSubTab('general');
        }
        setActiveTab(tab);
      }}
      organization={snapshot.organization}
      organizations={snapshot.organizations}
      onSwitchOrg={handleSwitchOrg}
      userRole={userRole}
      onSwitchRole={(role) => void handleRequestRoleSwitch(role)}
      onSignOut={() => void handleSignOut()}
      openAlertsCount={openAlertsCount}
      pendingApprovalsCount={
        (erpState?.approvalRequests || []).filter(
          (a) => a.status === 'pending_accountant' || a.status === 'pending_owner'
        ).length
      }
      primaryActionLabel={primaryActionLabel}
      onPrimaryAction={handlePrimaryAction}
      themeMode={themeMode}
      onToggleThemeMode={handleToggleThemeMode}
      notificationPermission={notificationPermission}
      notificationPreferences={notificationPreferences}
      notificationRecords={notificationRecords}
      onRequestNotificationPermission={handleRequestNotificationPermission}
      onUpdateNotificationPreferences={handleUpdateNotificationPreferences}
      onSendTestNotification={handleSendTestNotification}
      onSelectNotificationRecord={handleNavigateFromNotification}
      onMarkAllNotificationsRead={() =>
        setNotificationRecords((prev) => prev.map((r) => ({ ...r, read: true })))
      }
      onClearNotifications={() => setNotificationRecords([])}
      enabledModules={erpState?.enabledModules}
      companionMode={companionMode}
      onExitCompanionMode={() => {
        setCompanionMode('full_erp');
        setActiveTab('dashboard');
      }}
      onOpenAiCfo={
        userRole === 'owner' || userRole === 'accountant'
          ? () => setAiCfoOpen(true)
          : undefined
      }
      onOpenApprovals={
        userRole === 'owner' || userRole === 'accountant'
          ? () => setApprovalsOpen(true)
          : undefined
      }
    >
      {errorBanner && (
        <div
          role="alert"
          className="mb-6 p-4 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 flex items-center justify-between gap-4 text-sm text-red-800 dark:text-red-300"
        >
          <span>{errorBanner}</span>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            className="text-xs font-semibold text-red-900 dark:text-red-200 underline shrink-0"
          >
            إغلاق
          </button>
        </div>
      )}

      {liveNotifToast && (
        <div
          role="status"
          aria-live="polite"
          data-testid="live-notif-toast"
          className="mb-6 p-3.5 rounded-xl bg-slate-900 dark:bg-slate-800 text-white border border-slate-800 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3 text-xs lg:text-sm"
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <BellRing className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="font-semibold leading-snug break-words">{liveNotifToast.title}</div>
              <div className="text-xs text-slate-300 leading-relaxed break-words mt-0.5">
                {liveNotifToast.body}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleNavigateFromNotification(liveNotifToast)}
              className="px-3 py-1.5 text-xs font-medium text-slate-900 bg-white hover:bg-slate-100 rounded-lg whitespace-nowrap"
            >
              عرض التفاصيل
            </button>
            <button
              type="button"
              onClick={() => setLiveNotifToast(null)}
              className="text-xs text-slate-300 hover:text-white underline px-1.5"
            >
              إغلاق
            </button>
          </div>
        </div>
      )}

      {exportedPdfNotice && (
        <div
          role="status"
          aria-live="polite"
          className="mb-6 p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex flex-wrap items-center justify-between gap-3 text-xs lg:text-sm text-emerald-950 dark:text-emerald-200"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <span>
              تم تصدير التقرير تلقائياً بصيغة PDF:{' '}
              <strong dir="ltr" className="font-mono">
                {exportedPdfNotice.filename}
              </strong>
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActivePdfReport(exportedPdfNotice)}
              className="px-3 py-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-300 bg-white dark:bg-slate-800 border border-emerald-200 dark:border-emerald-700 hover:bg-emerald-100 dark:hover:bg-slate-700 rounded-lg inline-flex items-center gap-1.5"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>معاينة</span>
            </button>
            <button
              type="button"
              onClick={() => setExportedPdfNotice(null)}
              className="text-xs font-semibold text-emerald-900 dark:text-emerald-300 underline px-1.5"
            >
              إغلاق
            </button>
          </div>
        </div>
      )}

      {activeTab === 'dashboard' && (
        <div className="space-y-5">
          {(userRole === 'owner' || userRole === 'accountant') && (
            <div className="flex flex-wrap items-center gap-2.5 p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                data-testid="dashboard-open-ai-cfo-btn"
                onClick={() => setAiCfoOpen(true)}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg inline-flex items-center gap-2 whitespace-nowrap transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>اسأل المساعد المالي الذكي (AI CFO)</span>
              </button>
              <button
                type="button"
                data-testid="dashboard-open-approvals-btn"
                onClick={() => setApprovalsOpen(true)}
                className="px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg inline-flex items-center gap-2 whitespace-nowrap transition-colors"
              >
                <CheckSquare className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>
                  الاعتمادات متعددة الخطوات (
                  {(erpState?.approvalRequests || []).filter(
                    (a) =>
                      a.status === 'pending_accountant' ||
                      a.status === 'pending_owner'
                  ).length}{' '}
                  معلق)
                </span>
              </button>
            </div>
          )}
          <DashboardFeed
            snapshot={snapshot}
            erp={erpState}
            busyAlertId={busyAlertId}
            onAlertAction={handleAlertAction}
            onInspectEntity={handleInspectEntity}
            onExportPdf={handleExportPdf}
            onTriggerCollectionWave={handleDispatchCollectionReminders}
          />
        </div>
      )}

      <Suspense fallback={<TabLoadingFallback />}>
      {activeTab === 'zatca' && erpState && (
        <ZatcaTaxView
          snapshot={snapshot}
          erp={erpState}
          onSubmitZatca={(payload) => postErp('/api/erp/zatca/submit', payload)}
          onManageRecurring={(payload) => postErp('/api/erp/zatca/recurring', payload)}
          onExportPdf={handleExportPdf}
        />
      )}

      {activeTab === 'accounting' && erpState && (
        <AccountingView
          snapshot={snapshot}
          erp={erpState}
          authToken={authToken}
          onAddJournal={(payload) => postErp('/api/erp/accounting/journal', payload)}
          onReverseJournal={(entryId, reason) =>
            postErp(
              `/api/erp/accounting/journal/${encodeURIComponent(entryId)}/reverse`,
              { reason }
            )
          }
          onAddAccount={(payload) => postErp('/api/erp/accounting/accounts', payload)}
          onAddCostCenter={(payload) =>
            postErp('/api/erp/accounting/cost-centers', payload)
          }
          onAddAsset={(payload) => postErp('/api/erp/accounting/assets', payload)}
          onDepreciateAsset={(assetId) =>
            postErp(`/api/erp/accounting/assets/${encodeURIComponent(assetId)}/depreciate`, {})
          }
          onRecordAiExpense={(payload) =>
            postErp('/api/erp/accounting/expenses/ai', payload)
          }
          onExportPdf={handleExportPdf}
        />
      )}

      {activeTab === 'pos' && erpState && (
        <PosView
          snapshot={snapshot}
          erp={erpState}
          onSyncPosOrders={(orders) => postErp('/api/erp/pos/sync', { orders })}
          onManageShift={(payload) => postErp('/api/erp/pos/shifts', payload)}
          onReturnOrder={(payload) => postErp('/api/erp/pos/return', payload)}
          onManageQuotation={(payload) => postErp('/api/erp/pos/quotations', payload)}
        />
      )}

      {activeTab === 'purchases' && (
        <PurchaseInvoicesView
          snapshot={snapshot}
          selectedInvoiceId={selectedEntityId}
          userRole={userRole}
          onIngestInvoice={handleIngestInvoice}
          onDecideInvoice={handleDecideInvoice}
          onExportPdf={handleExportPdf}
        />
      )}

      {activeTab === 'inventory' && erpState && (
        <InventoryView
          snapshot={snapshot}
          erp={erpState}
          onRecordMovement={(payload) =>
            postErp('/api/erp/inventory/movement', payload)
          }
          onRunStocktake={(payload) =>
            postErp('/api/erp/inventory/stocktake', payload)
          }
          onManageProduction={(payload) =>
            postErp('/api/erp/inventory/production', payload)
          }
          onManageMaintenance={(payload) =>
            postErp('/api/erp/inventory/maintenance', payload)
          }
          onCreateMrpPo={(payload) =>
            postErp('/api/erp/inventory/mrp-po', payload)
          }
        />
      )}

      {activeTab === 'suppliers' && (
        <SuppliersView
          snapshot={snapshot}
          selectedSupplierId={selectedEntityId}
          erp={erpState || undefined}
          onCreatePurchaseOrder={(payload) =>
            postErp('/api/erp/purchase-orders', payload)
          }
          onUpdatePoStatus={(poId, status) =>
            postErp(`/api/erp/purchase-orders/${encodeURIComponent(poId)}/status`, {
              status,
            })
          }
          onInspectPurchaseInvoice={(invoiceId) => {
            setSelectedEntityId(invoiceId);
            setActiveTab('purchases');
          }}
          onExportPdf={handleExportPdf}
        />
      )}

      {activeTab === 'sales' && (
        <SalesAgentView
          snapshot={snapshot}
          selectedConversationId={selectedEntityId}
          userRole={userRole}
          prefillPrompt={salesPrefill}
          onCreateConversation={handleCreateConversation}
          onSendMessage={handleSendMessage}
          onIssueDirectInvoice={handleIssueDirectInvoice}
          onSimulatePay={handleSimulatePay}
          onExportPdf={handleExportPdf}
        />
      )}

      {activeTab === 'collections' && (
        <CollectionsAgentView
          snapshot={snapshot}
          erp={erpState}
          userRole={userRole}
          onDispatchReminders={handleDispatchCollectionReminders}
          onSendCustomerReply={handleCollectionCustomerReply}
          onVerifyBankReceipt={handleVerifyBankReceipt}
        />
      )}

      {activeTab === 'reconciliation' && (
        <ReconciliationView
          snapshot={snapshot}
          userRole={userRole}
          onImportSampleBank={handleImportSampleBank}
          onImportCustomBankRow={handleImportCustomBankRow}
          onImportCsv={handleImportCsv}
          onResolveException={handleResolveException}
          onExportPdf={handleExportPdf}
        />
      )}

      {activeTab === 'analytics' && (
        <AnalyticsView
          snapshot={snapshot}
          userRole={userRole}
          isDark={themeMode === 'dark'}
          onStartLiquidationInSales={(itemName, promoFloor) => {
            setSalesPrefill({
              itemName,
              promoFloor,
              nonce: Date.now(),
            });
            setActiveTab('sales');
          }}
          onUpdateExpenseBudgets={handleUpdateExpenseBudgets}
          onOpenSupplier={(supplierId) => {
            setSelectedEntityId(supplierId);
            setActiveTab('suppliers');
          }}
          onExplainAuditFinding={(finding: AuditAnomalyFinding) => {
            setAiCfoInitialPrompt(
              `اشرح لي ملاحظة التدقيق التالية بالتفصيل واقترح إجراءً عملياً فورياً:\n- العنوان: ${finding.title}\n- الوصف: ${finding.description}\n- المبلغ المرصود: ${finding.detectedAmountSar.toFixed(2)} ر.س مقابل المعيار: ${finding.baselineAmountSar.toFixed(2)} ر.س (انحراف +${finding.variancePct.toFixed(1)}%)`
            );
            setAiCfoOpen(true);
          }}
          onInspectAuditFinding={(finding: AuditAnomalyFinding) => {
            if (finding.targetTab === 'suppliers') {
              const matchedSupplier = snapshot.parties.find(
                (p) => p.type === 'supplier' && p.name === finding.supplierName
              );
              setSelectedEntityId(matchedSupplier?.id);
              setActiveTab('suppliers');
            } else if (finding.targetTab === 'purchases') {
              setSelectedEntityId(finding.relatedInvoiceIds[0]);
              setActiveTab('purchases');
            }
          }}
          onSendProactiveAuditAlert={(finding: AuditAnomalyFinding) => {
            const toastItem: AuditAnomalyToastItem = {
              id: `toast_audit_manual_${Date.now()}_${finding.id}`,
              toastKind: 'audit_anomaly',
              dedupeKey: `manual:${finding.id}:${Date.now()}`,
              orgId: snapshot.organization.id,
              orgName: snapshot.organization.name,
              cfoName:
                snapshot.organization.whatsappReportSchedule?.cfoName ||
                'المدير المالي',
              findingId: finding.id,
              severity: finding.severity,
              detectedAmountSar: finding.detectedAmountSar,
              variancePct: finding.variancePct,
              targetTab: finding.targetTab,
              title: `مساعد التدقيق المالي: ${finding.title}`,
              message: finding.description,
              recommendation: finding.recommendation,
              createdAt: new Date().toISOString(),
            };
            pushCfoToasts([toastItem]);
          }}
          onExportPdf={handleExportPdf}
        />
      )}

      {activeTab === 'hr' && erpState && (
        <HrView
          erp={erpState}
          onRecordAttendance={(payload) => postErp('/api/erp/hr/attendance', payload)}
          onRunPayroll={(payload) => postErp('/api/erp/hr/payroll', payload)}
          onCreateRequest={(payload) => postErp('/api/erp/hr/requests', payload)}
          onDecideRequest={(reqId, decision) =>
            postErp(`/api/erp/hr/requests/${encodeURIComponent(reqId)}/decide`, {
              decision,
            })
          }
        />
      )}

      {activeTab === 'crm_ops' && erpState && (
        <CrmOperationsView
          erp={erpState}
          onAdjustLoyalty={(payload) => postErp('/api/erp/crm/loyalty', payload)}
          onAddWorkOrder={(payload) =>
            postErp('/api/erp/operations/work-orders', { action: 'add', ...payload })
          }
          onCycleWorkOrder={(id) =>
            postErp('/api/erp/operations/work-orders', { action: 'cycle', id })
          }
          onAddBooking={(payload) =>
            postErp('/api/erp/operations/bookings', { action: 'add', ...payload })
          }
          onCompleteBooking={(id) =>
            postErp('/api/erp/operations/bookings', { action: 'complete', id })
          }
          onAddTimeLog={(payload) =>
            postErp('/api/erp/operations/time-logs', payload)
          }
          onToggleRentalPayment={(unitId) =>
            postErp('/api/erp/operations/rentals', {
              action: 'toggle_payment',
              unitId,
            })
          }
          onAddRentalUnit={(payload) =>
            postErp('/api/erp/operations/rentals', { action: 'add', ...payload })
          }
          onManageCampaign={(payload) =>
            postErp('/api/erp/crm/campaigns', payload)
          }
          onManageContracting={(payload) =>
            postErp('/api/erp/operations/contracting', payload)
          }
          onManageFleet={(payload) =>
            postErp('/api/erp/operations/fleet', payload)
          }
          onManageFactory={(payload) =>
            postErp('/api/erp/operations/factory', payload)
          }
        />
      )}

      {activeTab === 'integrations' && erpState && (
        <IntegrationsAppsView
          erp={erpState}
          companionMode={companionMode}
          onSelectCompanionMode={(mode, jumpToTab) => {
            setCompanionMode(mode);
            if (jumpToTab) setActiveTab(jumpToTab);
          }}
          onToggleConnector={(connectorId) =>
            postErp('/api/erp/integrations/connectors/toggle', { connectorId })
          }
          onSyncStoreOrders={(platform) =>
            postErp('/api/erp/integrations/connectors/sync', { platform })
          }
          onCreateApiKey={(label, scopes) =>
            postErp('/api/erp/integrations/api-keys', {
              action: 'create',
              label,
              scopes,
            })
          }
          onToggleApiKey={(keyId) =>
            postErp('/api/erp/integrations/api-keys', { action: 'toggle', keyId })
          }
          onOpenModuleSettings={() => {
            setSettingsInitialSubTab('modules');
            setActiveTab('settings');
          }}
          onUpdateHosting={(config) =>
            postErp('/api/erp/integrations/hosting', config as Record<string, unknown>)
          }
          onSyncBank={(connectionId) =>
            postErp('/api/erp/integrations/banks', { connectionId })
          }
          authHeaders={getAuthHeaders}
        />
      )}

      {activeTab === 'settings' && (
        <SettingsView
          snapshot={snapshot}
          userRole={userRole}
          themeMode={themeMode}
          enabledModules={erpState?.enabledModules}
          onUpdateModules={handleUpdateModules}
          authRolesStatus={authRolesStatus}
          onChangePassword={handleChangePassword}
          initialSubTab={settingsInitialSubTab}
          onToggleThemeMode={handleToggleThemeMode}
          notificationPermission={notificationPermission}
          notificationPreferences={notificationPreferences}
          onRequestNotificationPermission={handleRequestNotificationPermission}
          onUpdateNotificationPreferences={handleUpdateNotificationPreferences}
          onSendTestNotification={handleSendTestNotification}
          onSaveSettings={handleSaveSettings}
          onResetSeed={handleResetSeed}
          onTestWhatsAppWebhook={handleTestWhatsAppWebhook}
          onSaveWhatsAppReportSchedule={handleSaveWhatsAppReportSchedule}
          onSendWhatsAppReportNow={handleSendWhatsAppReportNow}
          onRunAutoArchive={handleRunAutoArchive}
          onRestoreArchivedRecord={handleRestoreArchivedRecord}
          onExportPdf={handleExportPdf}
        />
      )}
      </Suspense>

      <BudgetThresholdToastStack
        toasts={cfoToasts}
        onInspectToast={(toast) => {
          dismissCfoToast(toast.id);
          if (toast.toastKind === 'stale_purchase') {
            handleNavigateFromNotification({
              id: `notif_${toast.id}`,
              targetTab: 'purchases',
              targetEntityId: toast.invoiceId,
            });
            return;
          }
          if (toast.toastKind === 'audit_anomaly') {
            handleNavigateFromNotification({
              id: `notif_${toast.id}`,
              targetTab: toast.targetTab,
              targetEntityId: toast.findingId,
            });
            return;
          }
          handleNavigateFromNotification({
            id: `notif_${toast.id}`,
            targetTab: 'analytics',
            targetEntityId: toast.budgetId,
          });
        }}
        onDismiss={dismissCfoToast}
        onDismissAll={dismissAllCfoToasts}
        onPauseTimer={clearBudgetToastTimer}
        onResumeTimer={scheduleCfoToastTimer}
      />

      {activePdfReport && (
        <Suspense fallback={null}>
          <PdfPreviewModal
            spec={activePdfReport}
            organization={snapshot.organization}
            onClose={() => setActivePdfReport(null)}
          />
        </Suspense>
      )}

      {pendingRoleModal && (
        <AuthLoginScreen
          variant="modal"
          initialRole={pendingRoleModal}
          rolesStatus={authRolesStatus}
          themeMode={themeMode}
          onCancel={() => setPendingRoleModal(null)}
          onAuthenticated={(payload) => void handleAuthenticated(payload)}
        />
      )}

      {aiCfoOpen && (
        <Suspense fallback={null}>
          <AiCfoCopilotDrawer
            open={aiCfoOpen}
            onClose={() => setAiCfoOpen(false)}
            orgId={snapshot.organization.id}
            orgName={snapshot.organization.name}
            initialPrompt={aiCfoInitialPrompt}
            onClearInitialPrompt={() => setAiCfoInitialPrompt(null)}
            authHeaders={getAuthHeaders}
          />
        </Suspense>
      )}

      {approvalsOpen && (
        <Suspense fallback={null}>
          <ApprovalWorkflowPanel
            modalMode
            open={approvalsOpen}
            onClose={() => setApprovalsOpen(false)}
            requests={erpState?.approvalRequests || []}
            userRole={userRole}
            orgId={snapshot.organization.id}
            authHeaders={getAuthHeaders}
            onCreateRequest={(payload) =>
              postErp('/api/erp/approvals', payload as unknown as Record<string, unknown>)
            }
            onAct={(requestId, decision, note) =>
              postErp(`/api/erp/approvals/${encodeURIComponent(requestId)}/action`, {
                decision,
                note,
              })
            }
          />
        </Suspense>
      )}
    </LayoutShell>
  );
}
