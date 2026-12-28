import React, { useEffect, useState } from 'react';
import {
  Archive,
  BellRing,
  CalendarClock,
  CheckCircle2,
  Database,
  ImagePlus,
  MessageCircle,
  Moon,
  RotateCcw,
  Save,
  Send,
  ShieldAlert,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import type {
  BrowserNotificationCategory,
  BrowserNotificationPermission,
  BrowserNotificationPreferences,
} from '../lib/browserNotifications';
import {
  DEFAULT_EXCHANGE_RATES,
  SUPPORTED_CURRENCIES,
  computeStrictMinUnitPrice,
  round4,
} from '../lib/ledgerEngine';
import {
  ALL_ERP_MODULES,
  BUSINESS_MODULE_PRESETS,
} from '../lib/erpEngine';
import {
  buildCatalogGuardrailsPdfReport,
  type PdfReportSpec,
} from '../lib/reportBuilders';
import { DEFAULT_ORG_LOGOS } from '../lib/seedData';
import type { ThemeMode } from '../lib/themePreferences';
import type { ErpModuleKey } from '../types/erp';
import type {
  ActivityType,
  ExchangeRatesToSar,
  ExpenseBudgetCategory,
  ExpenseBudgetSourceType,
  LedgerSnapshot,
  SupportedCurrency,
  UserRole,
  WhatsAppReportSchedule,
} from '../types/ledger';
import { formatSar, getCurrencyLabel } from '../utils/formatters';
import { ArchiveExplorerModal } from './ArchiveExplorerModal';
import type { AuthRolesStatus } from './AuthLoginScreen';
import { ExportPdfButton } from './ExportPdfButton';
import { PasswordSettingsCard } from './PasswordSettingsCard';
import { WhatsAppReportScheduleTab } from './WhatsAppReportScheduleTab';

interface SettingsViewProps {
  snapshot: LedgerSnapshot;
  userRole?: UserRole;
  themeMode: ThemeMode;
  enabledModules?: ErpModuleKey[];
  onUpdateModules?: (modules: ErpModuleKey[]) => Promise<void>;
  authRolesStatus?: AuthRolesStatus;
  onChangePassword?: (payload: {
    targetRole: 'owner' | 'accountant';
    currentPassword?: string;
    newPassword: string;
  }) => Promise<void>;
  initialSubTab?: 'general' | 'whatsapp_reports' | 'modules';
  onToggleThemeMode: () => void;
  notificationPermission: BrowserNotificationPermission;
  notificationPreferences: BrowserNotificationPreferences;
  onRequestNotificationPermission: () => Promise<void>;
  onUpdateNotificationPreferences: (
    next: BrowserNotificationPreferences
  ) => void;
  onSendTestNotification: (category?: BrowserNotificationCategory) => void;
  onSaveSettings: (payload: {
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
  }) => Promise<void>;
  onResetSeed: (activityType: ActivityType) => Promise<void>;
  onTestWhatsAppWebhook: () => Promise<string>;
  onSaveWhatsAppReportSchedule: (
    schedule: WhatsAppReportSchedule
  ) => Promise<void>;
  onSendWhatsAppReportNow: (
    scheduleOverride?: Partial<WhatsAppReportSchedule>
  ) => Promise<void>;
  onRunAutoArchive: () => Promise<{
    archivedInvoicesCount: number;
    archivedReconciliationsCount: number;
  }>;
  onRestoreArchivedRecord: (
    entityType: 'invoice' | 'reconciliation',
    id: string
  ) => Promise<void>;
  onExportPdf: (spec: PdfReportSpec) => Promise<void>;
}

const FUTURE_MODULES = [
  { num: '04', title: 'جاهزية التمويل والتقييم الائتماني', tables: 'invoices · bank_transactions' },
  { num: '05', title: 'اقتصاديات الوحدة وهوامش الأصناف', tables: 'items · invoice_items' },
  { num: '06', title: 'حساب عمولات المبيعات والموظفين', tables: 'conversations · payments' },
  { num: '07', title: 'إدارة الاشتراكات والعقود الدورية', tables: 'parties · invoices' },
  { num: '08', title: 'تصفية المخزون الراكد تلقائياً', tables: 'items · alerts' },
  { num: '09', title: 'تدقيق ومقارنة تعدد الفروع', tables: 'organizations · reconciliations' },
  { num: '10', title: 'توزيع تكاليف الاستيراد والجمارك', tables: 'invoices · items' },
];

export function SettingsView({
  snapshot,
  userRole = 'owner',
  themeMode,
  enabledModules,
  onUpdateModules,
  authRolesStatus,
  onChangePassword,
  initialSubTab = 'general',
  onToggleThemeMode,
  notificationPermission,
  notificationPreferences,
  onRequestNotificationPermission,
  onUpdateNotificationPreferences,
  onSendTestNotification,
  onSaveSettings,
  onResetSeed,
  onTestWhatsAppWebhook,
  onSaveWhatsAppReportSchedule,
  onSendWhatsAppReportNow,
  onRunAutoArchive,
  onRestoreArchivedRecord,
  onExportPdf,
}: SettingsViewProps) {
  const isOwner = userRole === 'owner';
  const { organization, items } = snapshot;
  const [activeSettingsTab, setActiveSettingsTab] = useState<
    'general' | 'whatsapp_reports' | 'modules'
  >(initialSubTab);
  const [savingModules, setSavingModules] = useState(false);
  const currentModules =
    enabledModules && enabledModules.length > 0
      ? enabledModules
      : ALL_ERP_MODULES.map((m) => m.key);
  const [showArchiveModal, setShowArchiveModal] = useState(false);

  const [name, setName] = useState(organization.name);
  const [activityLabel, setActivityLabel] = useState(organization.activityLabel);
  const [vatNumber, setVatNumber] = useState(organization.vatNumber);
  const [maxDiscountPct, setMaxDiscountPct] = useState(
    String(organization.maxDiscountPct)
  );
  const [defaultCurrency, setDefaultCurrency] = useState<SupportedCurrency>(
    organization.currency || 'SAR'
  );
  const [usdRate, setUsdRate] = useState(
    String(organization.exchangeRates?.USD ?? DEFAULT_EXCHANGE_RATES.USD)
  );
  const [eurRate, setEurRate] = useState(
    String(organization.exchangeRates?.EUR ?? DEFAULT_EXCHANGE_RATES.EUR)
  );
  const [phone, setPhone] = useState(organization.phone || '');
  const [email, setEmail] = useState(organization.email || '');
  const [address, setAddress] = useState(organization.address || '');
  const [website, setWebsite] = useState(organization.website || '');
  const [logoDataUrl, setLogoDataUrl] = useState(organization.logoDataUrl || '');
  const [logoError, setLogoError] = useState<string | null>(null);
  const [itemEdits, setItemEdits] = useState<
    Record<string, { sellingPrice: string; minAllowedPrice: string }>
  >({});
  const [budgetEdits, setBudgetEdits] = useState<ExpenseBudgetCategory[]>(
    organization.expenseBudgets || []
  );
  const [isSaving, setIsSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [isTestingWebhook, setIsTestingWebhook] = useState(false);
  const [webhookReply, setWebhookReply] = useState<string | null>(null);
  const [webhookError, setWebhookError] = useState<string | null>(null);

  useEffect(() => {
    setName(organization.name);
    setActivityLabel(organization.activityLabel);
    setVatNumber(organization.vatNumber);
    setMaxDiscountPct(String(organization.maxDiscountPct));
    setDefaultCurrency(organization.currency || 'SAR');
    setUsdRate(
      String(organization.exchangeRates?.USD ?? DEFAULT_EXCHANGE_RATES.USD)
    );
    setEurRate(
      String(organization.exchangeRates?.EUR ?? DEFAULT_EXCHANGE_RATES.EUR)
    );
    setPhone(organization.phone || '');
    setEmail(organization.email || '');
    setAddress(organization.address || '');
    setWebsite(organization.website || '');
    setLogoDataUrl(organization.logoDataUrl || '');
    setLogoError(null);
    setBudgetEdits(organization.expenseBudgets || []);

    const map: Record<
      string,
      { sellingPrice: string; minAllowedPrice: string }
    > = {};
    for (const item of items) {
      map[item.id] = {
        sellingPrice: String(item.sellingPrice),
        minAllowedPrice: String(item.minAllowedPrice),
      };
    }
    setItemEdits(map);
  }, [
    organization.id,
    organization.maxDiscountPct,
    organization.currency,
    organization.exchangeRates,
    organization.phone,
    organization.email,
    organization.address,
    organization.website,
    organization.logoDataUrl,
    organization.expenseBudgets,
    items,
  ]);

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setLogoError('يرجى اختيار ملف صورة صالح للشعار (PNG أو JPG أو SVG).');
      return;
    }
    if (file.size > 1.5 * 1024 * 1024) {
      setLogoError('حجم الشعار كبير جداً؛ يرجى اختيار صورة أقل من 1.5 ميجابايت.');
      return;
    }
    setLogoError(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setLogoDataUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setSavedNotice(false);
    try {
      const updates = items.map((item) => {
        const edit = itemEdits[item.id];
        return {
          id: item.id,
          sellingPrice: Number(edit?.sellingPrice ?? item.sellingPrice),
          minAllowedPrice: Number(edit?.minAllowedPrice ?? item.minAllowedPrice),
        };
      });
      await onSaveSettings({
        name,
        activityLabel,
        vatNumber,
        maxDiscountPct: Number(maxDiscountPct) || 0,
        currency: defaultCurrency,
        exchangeRates: {
          SAR: 1,
          USD:
            Number(usdRate) > 0
              ? round4(Number(usdRate))
              : DEFAULT_EXCHANGE_RATES.USD,
          EUR:
            Number(eurRate) > 0
              ? round4(Number(eurRate))
              : DEFAULT_EXCHANGE_RATES.EUR,
        },
        phone,
        email,
        address,
        website,
        logoDataUrl,
        expenseBudgets: budgetEdits,
        itemUpdates: updates,
      });
      setSavedNotice(true);
    } finally {
      setIsSaving(false);
    }
  };

  const handleTestWebhookClick = async () => {
    setWebhookError(null);
    setWebhookReply(null);
    setIsTestingWebhook(true);
    try {
      const reply = await onTestWhatsAppWebhook();
      setWebhookReply(reply);
    } catch (err) {
      setWebhookError((err as Error).message);
    } finally {
      setIsTestingWebhook(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            إعدادات المنشأة وضوابط التسعير والتقارير
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            تحكم موحد في ضوابط التسعير والميزانيات، والوضع المظلم، والأرشفة التلقائية، وجدولة تقارير واتساب للمدير المالي.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="أقسام الإعدادات"
          className="flex flex-wrap gap-1 p-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 self-start max-w-full"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeSettingsTab === 'general'}
            onClick={() => setActiveSettingsTab('general')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              activeSettingsTab === 'general'
                ? 'bg-emerald-700 text-white'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>ضوابط المنشأة والميزانيات</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSettingsTab === 'whatsapp_reports'}
            onClick={() => setActiveSettingsTab('whatsapp_reports')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              activeSettingsTab === 'whatsapp_reports'
                ? 'bg-emerald-700 text-white'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <CalendarClock className="w-3.5 h-3.5" />
            <span>جدولة تقارير واتساب</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeSettingsTab === 'modules'}
            onClick={() => setActiveSettingsTab('modules')}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              activeSettingsTab === 'modules'
                ? 'bg-emerald-700 text-white'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Database className="w-3.5 h-3.5" />
            <span>تخصيص الوحدات ({currentModules.length})</span>
          </button>
        </div>
      </div>

      {activeSettingsTab === 'modules' ? (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                تخصيص وحدات النظام حسب نشاط المنشأة (Modules)
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                فعّل ما يحتاجه نشاطك التجاري فقط وأخفِ الوحدات غير المستخدمة لتبسيط القائمة الجانبية فوراً.
              </p>
            </div>
            {savingModules && (
              <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                جارٍ حفظ التخصيص...
              </span>
            )}
          </div>

          {/* Business Presets */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              قوالب جاهزة حسب نوع النشاط:
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {BUSINESS_MODULE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  disabled={!isOwner || !onUpdateModules}
                  onClick={async () => {
                    if (!onUpdateModules) return;
                    setSavingModules(true);
                    try {
                      await onUpdateModules(preset.modules);
                    } finally {
                      setSavingModules(false);
                    }
                  }}
                  className="text-right p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 hover:border-emerald-500 disabled:opacity-50 transition-colors"
                >
                  <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    {preset.label}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    {preset.modules.length} وحدات مفعلة
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Individual Toggles */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {ALL_ERP_MODULES.map((mod) => {
              const checked = currentModules.includes(mod.key);
              return (
                <label
                  key={mod.key}
                  className={`flex items-start justify-between gap-3 p-3.5 rounded-xl border cursor-pointer transition-colors ${
                    checked
                      ? 'bg-emerald-50/60 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800'
                      : 'bg-slate-50/40 dark:bg-slate-800/30 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      {mod.label}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {mod.description}
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    disabled={!isOwner || !onUpdateModules}
                    checked={checked}
                    onChange={async (e) => {
                      if (!onUpdateModules) return;
                      const next = e.target.checked
                        ? [...currentModules, mod.key]
                        : currentModules.filter((k) => k !== mod.key);
                      setSavingModules(true);
                      try {
                        await onUpdateModules(next);
                      } finally {
                        setSavingModules(false);
                      }
                    }}
                    className="mt-0.5 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                  />
                </label>
              );
            })}
          </div>
        </section>
      ) : activeSettingsTab === 'whatsapp_reports' ? (
        <WhatsAppReportScheduleTab
          snapshot={snapshot}
          userRole={userRole}
          onSaveSchedule={onSaveWhatsAppReportSchedule}
          onSendNow={onSendWhatsAppReportNow}
        />
      ) : (
        <>
          {!isOwner && (
            <div
              role="status"
              className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-300 flex items-start gap-2.5"
            >
              <ShieldAlert className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold">صلاحية المالك مطلوبة للتعديل: </span>
                <span>
                  الدور الحالي يتيح استعراض الضوابط فقط. لتعديل سقف الخصم أو حدود أسعار الأصناف أو إعادة ضبط البيانات التجريبية، بدّل إلى دور "المالك".
                </span>
              </div>
            </div>
          )}

          {authRolesStatus && onChangePassword && (
            <PasswordSettingsCard
              userRole={userRole}
              rolesStatus={authRolesStatus}
              onChangePassword={onChangePassword}
            />
          )}

          {/* Appearance (Dark Mode) & Archive Management Row */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section
              aria-label="المظهر والوضع المظلم"
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                  {themeMode === 'dark' ? (
                    <Moon className="w-4 h-4" />
                  ) : (
                    <Sun className="w-4 h-4" />
                  )}
                </div>
                <div>
                  <h3 className="text-sm lg:text-base font-semibold text-slate-900 dark:text-slate-100">
                    المظهر والوضع المظلم (Dark Mode)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    تفعيل ألوان هادئة ومريحة للعين في بيئات الإضاءة المنخفضة عبر الواجهة والرسوم البيانية.
                  </p>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={themeMode === 'dark'}
                data-testid="dark-mode-toggle"
                onClick={onToggleThemeMode}
                className={`px-4 py-2 text-xs font-semibold rounded-lg inline-flex items-center gap-2 border transition-colors whitespace-nowrap self-start sm:self-auto ${
                  themeMode === 'dark'
                    ? 'bg-slate-800 text-amber-300 border-slate-700 hover:bg-slate-700'
                    : 'bg-slate-900 text-white border-slate-900 hover:bg-slate-800'
                }`}
              >
                {themeMode === 'dark' ? (
                  <>
                    <Sun className="w-3.5 h-3.5" />
                    <span>الوضع الفاتح (مفعّل المظلم)</span>
                  </>
                ) : (
                  <>
                    <Moon className="w-3.5 h-3.5" />
                    <span>تفعيل الوضع المظلم</span>
                  </>
                )}
              </button>
            </section>

            <section
              aria-label="الأرشفة التلقائية واسترجاع السجلات"
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <Archive className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm lg:text-base font-semibold text-slate-900 dark:text-slate-100">
                    الأرشفة التلقائية (أكثر من سنة)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                    المؤرشف حالياً:{' '}
                    <strong className="text-slate-800 dark:text-slate-200">
                      {snapshot.archivedInvoices?.length || 0} فواتير
                    </strong>{' '}
                    ·{' '}
                    <strong className="text-slate-800 dark:text-slate-200">
                      {snapshot.archivedReconciliations?.length || 0} مطابقات بنكية
                    </strong>
                  </p>
                </div>
              </div>

              <button
                type="button"
                data-testid="open-archive-explorer-btn"
                onClick={() => setShowArchiveModal(true)}
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg inline-flex items-center gap-2 whitespace-nowrap self-start sm:self-auto"
              >
                <Archive className="w-3.5 h-3.5" />
                <span>استعراض الأرشيف</span>
              </button>
            </section>
          </div>

          <form onSubmit={handleSubmit} className="space-y-6">
        {/* Org Guardrails */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            هوية المنشأة وسقف الخصم العام
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label
                htmlFor="org-name"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                اسم المنشأة
              </label>
              <input
                id="org-name"
                type="text"
                disabled={!isOwner}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg disabled:bg-slate-50 dark:disabled:bg-slate-800/50"
              />
            </div>

            <div>
              <label
                htmlFor="org-activity"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                النشاط التجاري
              </label>
              <input
                id="org-activity"
                type="text"
                disabled={!isOwner}
                value={activityLabel}
                onChange={(e) => setActivityLabel(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg disabled:bg-slate-50 dark:disabled:bg-slate-800/50"
              />
            </div>

            <div>
              <label
                htmlFor="org-vat"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                الرقم الضريبي
              </label>
              <input
                id="org-vat"
                type="text"
                dir="ltr"
                disabled={!isOwner}
                value={vatNumber}
                onChange={(e) => setVatNumber(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg disabled:bg-slate-50 dark:disabled:bg-slate-800/50"
              />
            </div>

            <div>
              <label
                htmlFor="org-max-discount"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                سقف الخصم الأقصى لوكيل المبيعات (%)
              </label>
              <input
                id="org-max-discount"
                type="number"
                min="0"
                max="50"
                step="0.5"
                disabled={!isOwner}
                value={maxDiscountPct}
                onChange={(e) => setMaxDiscountPct(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg disabled:bg-slate-50 dark:disabled:bg-slate-800/50"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="org-default-currency"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                العملة الافتراضية للفوترة والاستيراد
              </label>
              <select
                id="org-default-currency"
                disabled={!isOwner}
                value={defaultCurrency}
                onChange={(e) =>
                  setDefaultCurrency(e.target.value as SupportedCurrency)
                }
                className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg disabled:bg-slate-50 dark:disabled:bg-slate-800/50"
              >
                {SUPPORTED_CURRENCIES.map((code) => (
                  <option key={code} value={code}>
                    {getCurrencyLabel(code)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="org-rate-usd"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                سعر صرف الدولار المرجعي (1 USD مقابل SAR)
              </label>
              <input
                id="org-rate-usd"
                type="number"
                min="0.01"
                step="0.0001"
                disabled={!isOwner}
                value={usdRate}
                onChange={(e) => setUsdRate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg disabled:bg-slate-50 dark:disabled:bg-slate-800/50"
              />
            </div>

            <div>
              <label
                htmlFor="org-rate-eur"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                سعر صرف اليورو المرجعي (1 EUR مقابل SAR)
              </label>
              <input
                id="org-rate-eur"
                type="number"
                min="0.01"
                step="0.0001"
                disabled={!isOwner}
                value={eurRate}
                onChange={(e) => setEurRate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg disabled:bg-slate-50 dark:disabled:bg-slate-800/50"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-4 flex items-center gap-3.5">
              <div className="w-16 h-16 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 flex items-center justify-center overflow-hidden shrink-0">
                {logoDataUrl ? (
                  <img
                    src={logoDataUrl}
                    alt={`شعار ${name}`}
                    className="w-full h-full object-contain p-1"
                  />
                ) : (
                  <span className="text-lg font-bold text-emerald-700 dark:text-emerald-400">
                    {name.slice(0, 1) || 'م'}
                  </span>
                )}
              </div>
              <div className="space-y-1.5 min-w-0">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  شعار المنشأة لترويسة تقارير PDF
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 ${
                      isOwner
                        ? 'cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-700'
                        : 'opacity-50 cursor-not-allowed'
                    }`}
                  >
                    <ImagePlus className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                    <span>تغيير الشعار</span>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={!isOwner}
                      onChange={handleLogoUpload}
                      className="sr-only"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={!isOwner}
                    onClick={() => {
                      setLogoError(null);
                      setLogoDataUrl(
                        organization.activityType === 'electronics_retail'
                          ? DEFAULT_ORG_LOGOS.rekaz
                          : DEFAULT_ORG_LOGOS.najd
                      );
                    }}
                    className="px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 disabled:opacity-50"
                  >
                    استعادة الافتراضي
                  </button>
                </div>
                {logoError && (
                  <p className="text-xs text-red-700 dark:text-red-400">{logoError}</p>
                )}
              </div>
            </div>

            <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label
                  htmlFor="org-phone"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  رقم الهاتف
                </label>
                <input
                  id="org-phone"
                  type="text"
                  dir="ltr"
                  disabled={!isOwner}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+966 11 456 7890"
                  className="w-full px-3 py-2 text-xs lg:text-sm font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg disabled:bg-slate-50 dark:disabled:bg-slate-800/50"
                />
              </div>

              <div>
                <label
                  htmlFor="org-email"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  البريد الإلكتروني
                </label>
                <input
                  id="org-email"
                  type="email"
                  dir="ltr"
                  disabled={!isOwner}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="finance@company.sa"
                  className="w-full px-3 py-2 text-xs lg:text-sm font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg disabled:bg-slate-50 dark:disabled:bg-slate-800/50"
                />
              </div>

              <div>
                <label
                  htmlFor="org-website"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  الموقع الإلكتروني
                </label>
                <input
                  id="org-website"
                  type="text"
                  dir="ltr"
                  disabled={!isOwner}
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  placeholder="company.sa"
                  className="w-full px-3 py-2 text-xs lg:text-sm font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg disabled:bg-slate-50 dark:disabled:bg-slate-800/50"
                />
              </div>

              <div>
                <label
                  htmlFor="org-address"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  العنوان الوطني / المقر
                </label>
                <input
                  id="org-address"
                  type="text"
                  disabled={!isOwner}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="الرياض، حي العليا"
                  className="w-full px-3 py-2 text-xs lg:text-sm border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg disabled:bg-slate-50 dark:disabled:bg-slate-800/50"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Item Price Floors */}
        <section
          aria-label="جدول حدود أسعار الأصناف والكتالوج"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
        >
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                حدود أسعار الأصناف والكتالوج الموحد
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                يطبق النظام السعر الأعلى أماناً بين "الحد الأدنى للصنف" و"سقف الخصم العام للمنشأة".
              </p>
            </div>
            <ExportPdfButton
              label="تصدير PDF"
              getSpec={() => buildCatalogGuardrailsPdfReport(snapshot)}
              onExportPdf={onExportPdf}
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 min-w-[200px]">SKU · الصنف</th>
                  <th className="py-3 px-3 whitespace-nowrap">سعر البيع (ر.س)</th>
                  <th className="py-3 px-3 whitespace-nowrap">الحد الأدنى للصنف (ر.س)</th>
                  <th className="py-3 px-3 whitespace-nowrap">الحد الفعلي لوكيل المبيعات</th>
                  <th className="py-3 px-3 whitespace-nowrap">آخر تكلفة شراء</th>
                  <th className="py-3 px-4 whitespace-nowrap">المخزون</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs lg:text-sm">
                {items.map((item) => {
                  const edit = itemEdits[item.id] || {
                    sellingPrice: String(item.sellingPrice),
                    minAllowedPrice: String(item.minAllowedPrice),
                  };
                  const liveFloor = computeStrictMinUnitPrice(
                    {
                      sellingPrice: Number(edit.sellingPrice) || item.sellingPrice,
                      minAllowedPrice:
                        Number(edit.minAllowedPrice) || item.minAllowedPrice,
                    },
                    Number(maxDiscountPct) || 0
                  );

                  return (
                    <tr key={item.id}>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {item.name}
                        </div>
                        <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                          {item.sku} · {item.unit}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <input
                          type="number"
                          min="1"
                          step="0.5"
                          disabled={!isOwner}
                          aria-label={`سعر البيع لصنف ${item.name}`}
                          value={edit.sellingPrice}
                          onChange={(e) =>
                            setItemEdits((prev) => ({
                              ...prev,
                              [item.id]: {
                                ...prev[item.id],
                                sellingPrice: e.target.value,
                              },
                            }))
                          }
                          className="w-24 px-2.5 py-1.5 text-xs font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg disabled:bg-slate-50 dark:disabled:bg-slate-800/50"
                        />
                      </td>
                      <td className="py-3 px-3">
                        <input
                          type="number"
                          min="1"
                          step="0.5"
                          disabled={!isOwner}
                          aria-label={`الحد الأدنى لصنف ${item.name}`}
                          value={edit.minAllowedPrice}
                          onChange={(e) =>
                            setItemEdits((prev) => ({
                              ...prev,
                              [item.id]: {
                                ...prev[item.id],
                                minAllowedPrice: e.target.value,
                              },
                            }))
                          }
                          className="w-24 px-2.5 py-1.5 text-xs font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg disabled:bg-slate-50 dark:disabled:bg-slate-800/50"
                        />
                      </td>
                      <td className="py-3 px-3 tabular-nums font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                        {formatSar(liveFloor)}
                      </td>
                      <td className="py-3 px-3 tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {formatSar(item.lastPurchaseCost)}
                      </td>
                      <td className="py-3 px-4 tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {item.stockQty} {item.unit}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="px-5 py-4 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              يُطبّق التعديل على التسعير وسقوف الميزانية عند الضغط على زر الحفظ أدناه.
            </span>
          </div>
        </section>

        {/* Monthly Expense Budget Caps */}
        <section
          aria-label="سقوف الميزانية الشهرية لبنود المصروفات"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
        >
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                سقوف الميزانية الشهرية لبنود المصروفات
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                حدد السقف الشهري الأقصى لكل بند لمراقبة مؤشر استهلاك الميزانية (Budget Burn Rate) في صفحة التحليلات.
              </p>
            </div>
            <button
              type="button"
              disabled={!isOwner}
              onClick={() =>
                setBudgetEdits((prev) => [
                  ...prev,
                  {
                    id: `bgt_custom_${Date.now()}`,
                    name: 'بند مصروفات جديد',
                    monthlyLimitSar: 1500,
                    sourceType: 'operating',
                    keywords: [],
                    manualActualSar: 0,
                  },
                ])
              }
              className="px-3 py-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800 rounded-lg disabled:opacity-50"
            >
              + إضافة بند مصروفات
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">بند المصروفات</th>
                  <th className="py-3 px-3">التصنيف</th>
                  <th className="py-3 px-3">السقف الشهري (ر.س)</th>
                  <th className="py-3 px-3">مصروف تشغيلي يدوي (ر.س)</th>
                  <th className="py-3 px-4">كلمات المطابقة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs lg:text-sm">
                {budgetEdits.map((b) => (
                  <tr key={b.id}>
                    <td className="py-3 px-4">
                      <input
                        type="text"
                        disabled={!isOwner}
                        aria-label={`اسم بند الميزانية ${b.name}`}
                        value={b.name}
                        onChange={(e) =>
                          setBudgetEdits((prev) =>
                            prev.map((row) =>
                              row.id === b.id
                                ? { ...row, name: e.target.value }
                                : row
                            )
                          )
                        }
                        className="w-full min-w-[160px] px-2.5 py-1.5 text-xs border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg disabled:bg-slate-50 dark:disabled:bg-slate-800/50"
                      />
                    </td>
                    <td className="py-3 px-3">
                      <select
                        disabled={!isOwner}
                        aria-label={`تصنيف بند الميزانية ${b.name}`}
                        value={b.sourceType}
                        onChange={(e) =>
                          setBudgetEdits((prev) =>
                            prev.map((row) =>
                              row.id === b.id
                                ? {
                                    ...row,
                                    sourceType: e.target
                                      .value as ExpenseBudgetSourceType,
                                  }
                                : row
                            )
                          )
                        }
                        className="px-2.5 py-1.5 text-xs border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg disabled:bg-slate-50 dark:disabled:bg-slate-800/50"
                      >
                        <option value="purchases">مشتريات وموردون</option>
                        <option value="gateway_fees">عمولات الدفع</option>
                        <option value="operating">مصاريف تشغيلية</option>
                      </select>
                    </td>
                    <td className="py-3 px-3">
                      <input
                        type="number"
                        min="0"
                        step="50"
                        disabled={!isOwner}
                        aria-label={`السقف الشهري لبند ${b.name}`}
                        value={b.monthlyLimitSar}
                        onChange={(e) =>
                          setBudgetEdits((prev) =>
                            prev.map((row) =>
                              row.id === b.id
                                ? {
                                    ...row,
                                    monthlyLimitSar: Math.max(
                                      0,
                                      Number(e.target.value) || 0
                                    ),
                                  }
                                : row
                            )
                          )
                        }
                        className="w-28 px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg disabled:bg-slate-50 dark:disabled:bg-slate-800/50"
                      />
                    </td>
                    <td className="py-3 px-3">
                      <input
                        type="number"
                        min="0"
                        step="50"
                        disabled={!isOwner || b.sourceType !== 'operating'}
                        aria-label={`مصروف فعلي يدوي لبند ${b.name}`}
                        value={
                          b.sourceType === 'operating'
                            ? b.manualActualSar ?? 0
                            : 0
                        }
                        onChange={(e) =>
                          setBudgetEdits((prev) =>
                            prev.map((row) =>
                              row.id === b.id
                                ? {
                                    ...row,
                                    manualActualSar: Math.max(
                                      0,
                                      Number(e.target.value) || 0
                                    ),
                                  }
                                : row
                            )
                          )
                        }
                        className="w-28 px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg disabled:bg-slate-50 dark:disabled:bg-slate-800/50 disabled:text-slate-400"
                      />
                    </td>
                    <td className="py-3 px-4">
                      <input
                        type="text"
                        disabled={!isOwner}
                        aria-label={`كلمات مطابقة بند ${b.name}`}
                        value={(b.keywords || []).join('، ')}
                        onChange={(e) =>
                          setBudgetEdits((prev) =>
                            prev.map((row) =>
                              row.id === b.id
                                ? {
                                    ...row,
                                    keywords: e.target.value
                                      .split(/[،,]+/)
                                      .map((k) => k.trim())
                                      .filter((k) => k.length > 0),
                                  }
                                : row
                            )
                          )
                        }
                        className="w-full min-w-[140px] px-2.5 py-1.5 text-xs border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg disabled:bg-slate-50 dark:disabled:bg-slate-800/50"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="px-5 py-4 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              {savedNotice && (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>تم حفظ الإعدادات وحدود التسعير وسقوف الميزانية وتفعيلها فوراً.</span>
                </span>
              )}
            </div>
            <button
              type="submit"
              disabled={isSaving || !isOwner}
              className="px-4 py-2 text-xs lg:text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg inline-flex items-center gap-2"
            >
              <Save className="w-4 h-4" />
              <span>{isSaving ? 'جارٍ الحفظ...' : 'حفظ الضوابط والأسعار والميزانيات'}</span>
            </button>
          </div>
        </section>
      </form>

      {/* WhatsApp Business Cloud API Webhook Integration */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <MessageCircle className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                تكامل WhatsApp Business Cloud API (Webhook)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                نقطة ربط جاهزة لاستقبال رسائل العملاء الفعلية من Meta Cloud API وتوجيهها مباشرة إلى وكيل المبيعات.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isTestingWebhook || !isOwner}
            onClick={handleTestWebhookClick}
            className="px-3.5 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg self-start sm:self-auto whitespace-nowrap"
          >
            {isTestingWebhook
              ? 'جارٍ إرسال حدث Webhook...'
              : 'محاكاة رسالة واردة عبر Webhook'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="p-3 bg-slate-50 dark:bg-slate-800/70 rounded-lg border border-slate-200/80 dark:border-slate-700 space-y-1">
            <div className="text-slate-500 dark:text-slate-400">مسار Webhook (GET للتحقق · POST للرسائل)</div>
            <div dir="ltr" className="font-mono text-slate-900 dark:text-slate-100 font-semibold">
              /api/webhooks/whatsapp
            </div>
          </div>
          <div className="p-3 bg-slate-50 dark:bg-slate-800/70 rounded-lg border border-slate-200/80 dark:border-slate-700 space-y-1">
            <div className="text-slate-500 dark:text-slate-400">متغير التحقق البيئي</div>
            <div dir="ltr" className="font-mono text-slate-900 dark:text-slate-100 font-semibold">
              WHATSAPP_VERIFY_TOKEN
            </div>
          </div>
        </div>

        {webhookError && (
          <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-300">
            {webhookError}
          </div>
        )}

        {webhookReply && (
          <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-200 space-y-1">
            <div className="font-semibold">تم استلام حدث Webhook ومعالجته عبر وكيل المبيعات:</div>
            <p className="text-slate-800 dark:text-slate-200">{webhookReply}</p>
          </div>
        )}
      </section>

      {/* Browser Notifications Configuration */}
      <section
        aria-label="إعدادات إشعارات المتصفح"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <BellRing className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                خدمة إشعارات المتصفح والاستباقية للمدير المالي
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                تنبيهات فورية عند استلام فواتير واتساب، تأخر قرارات المشتريات لأكثر من 7 أيام، اقتراب الميزانية (90%+)، أو رصد أنماط تدقيق شاذة.
              </p>
            </div>
          </div>
          {notificationPermission === 'default' && (
            <button
              type="button"
              onClick={() => void onRequestNotificationPermission()}
              className="px-3.5 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg self-start sm:self-auto whitespace-nowrap"
            >
              تفعيل إذن إشعارات المتصفح
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          <label
            htmlFor="settings-notif-enabled"
            className="flex items-center justify-between gap-3 p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 cursor-pointer"
          >
            <span className="font-medium text-slate-800 dark:text-slate-200">
              تفعيل خدمة الإشعارات
            </span>
            <input
              id="settings-notif-enabled"
              type="checkbox"
              checked={notificationPreferences.enabled}
              onChange={(e) =>
                onUpdateNotificationPreferences({
                  ...notificationPreferences,
                  enabled: e.target.checked,
                })
              }
              className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
            />
          </label>

          <label
            htmlFor="settings-notif-purchases"
            className="flex items-center justify-between gap-3 p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 cursor-pointer"
          >
            <span className="font-medium text-slate-800 dark:text-slate-200">
              فواتير المشتريات (واتساب)
            </span>
            <input
              id="settings-notif-purchases"
              type="checkbox"
              disabled={!notificationPreferences.enabled}
              checked={notificationPreferences.whatsappPurchaseInvoices}
              onChange={(e) =>
                onUpdateNotificationPreferences({
                  ...notificationPreferences,
                  whatsappPurchaseInvoices: e.target.checked,
                })
              }
              className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600 disabled:opacity-50"
            />
          </label>

          <label
            htmlFor="settings-notif-reconciliation"
            className="flex items-center justify-between gap-3 p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 cursor-pointer"
          >
            <span className="font-medium text-slate-800 dark:text-slate-200">
              تحديثات المطابقة البنكية
            </span>
            <input
              id="settings-notif-reconciliation"
              type="checkbox"
              disabled={!notificationPreferences.enabled}
              checked={notificationPreferences.bankReconciliationUpdates}
              onChange={(e) =>
                onUpdateNotificationPreferences({
                  ...notificationPreferences,
                  bankReconciliationUpdates: e.target.checked,
                })
              }
              className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600 disabled:opacity-50"
            />
          </label>

          <label
            htmlFor="settings-notif-budget"
            className="flex items-center justify-between gap-3 p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 cursor-pointer"
          >
            <span className="font-medium text-slate-800 dark:text-slate-200">
              اقتراب الميزانية (90%+)
            </span>
            <input
              id="settings-notif-budget"
              type="checkbox"
              disabled={!notificationPreferences.enabled}
              checked={notificationPreferences.budgetThresholdAlerts}
              onChange={(e) =>
                onUpdateNotificationPreferences({
                  ...notificationPreferences,
                  budgetThresholdAlerts: e.target.checked,
                })
              }
              className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600 disabled:opacity-50"
            />
          </label>

          <label
            htmlFor="settings-notif-budget-exceeded"
            className="flex items-center justify-between gap-3 p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/50 dark:bg-red-950/30 cursor-pointer"
          >
            <span className="font-medium text-red-900 dark:text-red-200">
              تصعيد عاجل للمدير المالي عند تجاوز السقف (100%+)
            </span>
            <input
              id="settings-notif-budget-exceeded"
              type="checkbox"
              disabled={!notificationPreferences.enabled}
              checked={notificationPreferences.budgetExceededAlerts}
              onChange={(e) =>
                onUpdateNotificationPreferences({
                  ...notificationPreferences,
                  budgetExceededAlerts: e.target.checked,
                })
              }
              className="rounded border-red-300 text-red-700 focus:ring-red-600 disabled:opacity-50"
            />
          </label>

          <label
            htmlFor="settings-notif-stale"
            className="flex items-center justify-between gap-3 p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 cursor-pointer"
          >
            <span className="font-medium text-slate-800 dark:text-slate-200">
              فواتير مشتريات معلقة أكثر من 7 أيام
            </span>
            <input
              id="settings-notif-stale"
              type="checkbox"
              disabled={!notificationPreferences.enabled}
              checked={notificationPreferences.stalePendingInvoicesAlerts}
              onChange={(e) =>
                onUpdateNotificationPreferences({
                  ...notificationPreferences,
                  stalePendingInvoicesAlerts: e.target.checked,
                })
              }
              className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600 disabled:opacity-50"
            />
          </label>

          <label
            htmlFor="settings-notif-audit"
            className="flex items-center justify-between gap-3 p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 cursor-pointer"
          >
            <span className="font-medium text-slate-800 dark:text-slate-200">
              تنبيهات مساعد التدقيق المالي
            </span>
            <input
              id="settings-notif-audit"
              type="checkbox"
              disabled={!notificationPreferences.enabled}
              checked={notificationPreferences.auditAnomalyAlerts}
              onChange={(e) =>
                onUpdateNotificationPreferences({
                  ...notificationPreferences,
                  auditAnomalyAlerts: e.target.checked,
                })
              }
              className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600 disabled:opacity-50"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
          <div className="text-slate-600 dark:text-slate-400">
            حالة إذن المتصفح:{' '}
            <strong
              className={
                notificationPermission === 'granted'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : notificationPermission === 'denied'
                  ? 'text-red-700 dark:text-red-400'
                  : 'text-amber-700 dark:text-amber-400'
              }
            >
              {notificationPermission === 'granted'
                ? 'مفعّلة ومصرّح لها'
                : notificationPermission === 'denied'
                ? 'محظورة في إعدادات المتصفح'
                : notificationPermission === 'default'
                ? 'بانتظار موافقة المستخدم'
                : 'غير مدعومة في هذا المتصفح'}
            </strong>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onSendTestNotification('whatsapp_purchase')}
              className="px-3 py-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              <span>تجربة إشعار فاتورة واتساب</span>
            </button>
            <button
              type="button"
              onClick={() => onSendTestNotification('reconciliation')}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              <span>تجربة إشعار مطابقة بنكية</span>
            </button>
            <button
              type="button"
              onClick={() => onSendTestNotification('budget_threshold')}
              className="px-3 py-1.5 text-xs font-medium text-amber-900 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-900/60 border border-amber-200 dark:border-amber-800 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              <span>تجربة تنبيه الميزانية (90%)</span>
            </button>
            <button
              type="button"
              onClick={() => onSendTestNotification('budget_exceeded')}
              className="px-3 py-1.5 text-xs font-semibold text-red-800 dark:text-red-200 bg-red-50 dark:bg-red-950/60 hover:bg-red-100 dark:hover:bg-red-900/60 border border-red-300 dark:border-red-800 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              <span>تجربة تصعيد تجاوز السقف (100%)</span>
            </button>
            <button
              type="button"
              onClick={() => onSendTestNotification('stale_purchase')}
              className="px-3 py-1.5 text-xs font-medium text-amber-900 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-900/60 border border-amber-200 dark:border-amber-800 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              <span>تجربة تنبيه فاتورة أكثر من 7 أيام</span>
            </button>
            <button
              type="button"
              onClick={() => onSendTestNotification('audit_anomaly')}
              className="px-3 py-1.5 text-xs font-medium text-red-800 dark:text-red-300 bg-red-50 dark:bg-red-950/50 hover:bg-red-100 dark:hover:bg-red-900/60 border border-red-200 dark:border-red-800 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              <span>تجربة تنبيه مساعد التدقيق</span>
            </button>
          </div>
        </div>
      </section>

      {/* Sample Data Generator & Multi-Module Architecture */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <RotateCcw className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              مولّد البيانات التجريبية للاختبار الفوري
            </h3>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            أعد ضبط قاعدة البيانات الموحدة إلى سيناريو متكامل من الفواتير، الموردين، محادثات واتساب، والحركات البنكية.
          </p>
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={!isOwner}
              onClick={() => onResetSeed('specialty_coffee')}
              className="px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 rounded-lg"
            >
              إعادة ضبط: محمصة نجد المختصة
            </button>
            <button
              type="button"
              disabled={!isOwner}
              onClick={() => onResetSeed('electronics_retail')}
              className="px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 rounded-lg"
            >
              تفعيل منشأة: متجر ركاز للإلكترونيات
            </button>
          </div>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              جاهزية التوسع على السجل الموحد
            </h3>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            بنية البيانات تدعم التوسع المباشر إلى الوحدات السبع القادمة دون تغيير الجداول الأساسية:
          </p>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {FUTURE_MODULES.map((mod) => (
              <div
                key={mod.num}
                className="py-2 flex items-center justify-between gap-2"
              >
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  {mod.num}. {mod.title}
                </span>
                <span dir="ltr" className="font-mono text-slate-500 dark:text-slate-400">
                  {mod.tables}
                </span>
              </div>
            ))}
          </div>
        </section>
      </div>
        </>
      )}

      <ArchiveExplorerModal
        isOpen={showArchiveModal}
        snapshot={snapshot}
        userRole={userRole}
        onClose={() => setShowArchiveModal(false)}
        onRunAutoArchive={onRunAutoArchive}
        onRestoreRecord={onRestoreArchivedRecord}
      />
    </div>
  );
}
