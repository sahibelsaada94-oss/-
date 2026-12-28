import React, { useState } from 'react';
import {
  Boxes,
  Cloud,
  KeyRound,
  Landmark,
  Layers,
  Link2,
  QrCode,
  RefreshCw,
  Server,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Users,
  Webhook,
} from 'lucide-react';
import type {
  CompanionAppMode,
  ECommercePlatform,
  HostingDeploymentConfig,
  OrgErpState,
} from '../types/erp';
import { formatSar } from '../utils/formatters';
import type { ActiveTab } from './LayoutShell';
import { WhatsAppCloudStatusCard } from './WhatsAppCloudStatusCard';

interface IntegrationsAppsViewProps {
  erp: OrgErpState;
  companionMode: CompanionAppMode;
  onSelectCompanionMode: (mode: CompanionAppMode, jumpToTab?: ActiveTab) => void;
  onToggleConnector: (connectorId: string) => Promise<void>;
  onSyncStoreOrders: (platform: ECommercePlatform) => Promise<void>;
  onCreateApiKey: (label: string, scopes: string[]) => Promise<void>;
  onToggleApiKey: (keyId: string) => Promise<void>;
  onOpenModuleSettings: () => void;
  onUpdateHosting?: (config: Partial<HostingDeploymentConfig>) => Promise<void>;
  onSyncBank?: (connectionId: string) => Promise<void>;
  authHeaders?: () => Record<string, string>;
}

const PLATFORM_LABELS: Record<ECommercePlatform, string> = {
  salla: 'سلة (Salla)',
  zid: 'زد (Zid)',
  shopify: 'Shopify',
  woocommerce: 'WooCommerce',
};

export function IntegrationsAppsView({
  erp,
  companionMode,
  onSelectCompanionMode,
  onToggleConnector,
  onSyncStoreOrders,
  onCreateApiKey,
  onToggleApiKey,
  onOpenModuleSettings,
  onUpdateHosting,
  onSyncBank,
  authHeaders = () => ({}),
}: IntegrationsAppsViewProps) {
  const [newKeyLabel, setNewKeyLabel] = useState('');
  const [syncingPlatform, setSyncingPlatform] = useState<string | null>(null);
  const [hostingRegion, setHostingRegion] = useState(
    erp.hostingConfig?.regionLabel || 'الرياض — السحابة السعودية (KSA-Central)'
  );
  const [backupSchedule, setBackupSchedule] = useState(
    erp.hostingConfig?.backupSchedule || 'نسخ احتياطي مشفّر كل 6 ساعات'
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            التكامل السحابي، الربط البنكي المفتوح، الاستضافة وتطبيقات الجوال
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            ربط مباشر مع سلة وزد، Open Banking API، مفاتيح REST API، خيارات الاستضافة السحابية أو المحلية، وتطبيقات الجوال.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenModuleSettings}
          className="px-4 py-2 text-xs font-semibold text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 rounded-lg inline-flex items-center gap-2 self-start whitespace-nowrap"
        >
          <Layers className="w-4 h-4" />
          <span>تخصيص وحدات النشاط ({erp.enabledModules.length} مفعّلة)</span>
        </button>
      </div>

      {/* Live WhatsApp Cloud API Status & Setup Guide */}
      <WhatsAppCloudStatusCard authHeaders={authHeaders} />

      {/* Dedicated Companion Apps Launcher */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Smartphone className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            التطبيقات المصاحبة المتخصصة (تعمل سحابياً وعلى الجوال)
          </h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
          {(
            [
              {
                mode: 'full_erp' as CompanionAppMode,
                title: 'تطبيق الإدارة الشامل',
                desc: 'جميع الوحدات الإدارية والمالية والتقارير التنفيذية',
                tab: 'dashboard' as ActiveTab,
                Icon: Cloud,
              },
              {
                mode: 'pos_offline' as CompanionAppMode,
                title: 'تطبيق نقاط البيع (Offline)',
                desc: 'كاشير سريع بدون إنترنت ومزامنة فورية للطلبات',
                tab: 'pos' as ActiveTab,
                Icon: ShoppingBag,
              },
              {
                mode: 'ess_mobile' as CompanionAppMode,
                title: 'تطبيق الموظفين (ESS)',
                desc: 'حضور GPS/Wi-Fi/البصمة وطلبات الإجازات والسلف',
                tab: 'hr' as ActiveTab,
                Icon: Users,
              },
              {
                mode: 'zatca_scanner' as CompanionAppMode,
                title: 'تطبيق قارئ الفاتورة الإلكترونية',
                desc: 'فحص رموز ZATCA QR TLV وإقرارات ضريبة القيمة المضافة',
                tab: 'zatca' as ActiveTab,
                Icon: QrCode,
              },
              {
                mode: 'stocktake_mobile' as CompanionAppMode,
                title: 'تطبيق الجرد السريع للمستودعات',
                desc: 'عد المخزون عبر الجوال ومسح الباركود وتسوية الفروقات',
                tab: 'inventory' as ActiveTab,
                Icon: Boxes,
              },
            ] as const
          ).map(({ mode, title, desc, tab, Icon }) => {
            const active = companionMode === mode;
            return (
              <button
                key={mode}
                type="button"
                onClick={() => onSelectCompanionMode(mode, tab)}
                className={`text-right p-4 rounded-xl border transition-colors flex flex-col justify-between gap-2 ${
                  active
                    ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-500'
                    : 'bg-slate-50/50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                }`}
              >
                <div className="flex items-center justify-between">
                  <Icon className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
                  <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                    {active ? 'الوضع النشط' : 'تشغيل التطبيق'}
                  </span>
                </div>
                <div>
                  <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                    {title}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {desc}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* E-Commerce Connectors */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Link2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              ربط المتاجر الإلكترونية والمنصات (Salla · Zid · Shopify · WooCommerce)
            </h3>
          </div>
          <span className="px-2 py-0.5 text-[10px] font-semibold rounded-full border bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-700 whitespace-nowrap">
            محاكاة · Sandbox
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {erp.storeConnectors.map((conn) => (
            <div
              key={conn.id}
              className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/40 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    {PLATFORM_LABELS[conn.platform]}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {conn.storeName} · <span dir="ltr">{conn.storeUrl}</span>
                  </div>
                </div>
                <span
                  className={`text-[11px] font-semibold whitespace-nowrap ${
                    conn.syncStatus === 'connected'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-slate-500'
                  }`}
                >
                  {conn.syncStatus === 'connected'
                    ? 'متصل ونشط'
                    : conn.syncStatus === 'paused'
                    ? 'متوقف مؤقتاً'
                    : 'غير مربوط'}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1 border-t border-slate-200/70 dark:border-slate-700">
                <span className="font-mono text-slate-600 dark:text-slate-400">
                  طلبات متزامنة: {conn.ordersSyncedCount}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void onToggleConnector(conn.id)}
                    className="px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    {conn.syncStatus === 'connected' ? 'إيقاف مؤقت' : 'تفعيل الربط'}
                  </button>
                  <button
                    type="button"
                    disabled={syncingPlatform === conn.platform}
                    onClick={async () => {
                      setSyncingPlatform(conn.platform);
                      try {
                        await onSyncStoreOrders(conn.platform);
                      } finally {
                        setSyncingPlatform(null);
                      }
                    }}
                    className="px-2.5 py-1 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg inline-flex items-center gap-1"
                  >
                    <RefreshCw
                      className={`w-3 h-3 ${
                        syncingPlatform === conn.platform ? 'animate-spin' : ''
                      }`}
                    />
                    <span>مزامنة طلب</span>
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Cloud vs On-Premise Hosting + Open Banking API */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Server className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            <h3 className="text-sm font-semibold">
              خيارات الاستضافة والبنية التحتية (Cloud / On-Premise Docker)
            </h3>
          </div>
          {erp.hostingConfig && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ['managed_cloud', 'سحابة سعودية مدارة (KSA Cloud)'],
                    ['on_premise_docker', 'استضافة محلية (Docker On-Premise)'],
                  ] as const
                ).map(([modeKey, label]) => (
                  <button
                    key={modeKey}
                    type="button"
                    onClick={() =>
                      onUpdateHosting?.({
                        mode: modeKey,
                        regionLabel: hostingRegion,
                        backupSchedule,
                      })
                    }
                    className={`p-3 rounded-lg border text-right font-semibold ${
                      erp.hostingConfig.mode === modeKey
                        ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-500 text-emerald-800 dark:text-emerald-300'
                        : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  value={hostingRegion}
                  onChange={(e) => setHostingRegion(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
                <input
                  type="text"
                  value={backupSchedule}
                  onChange={(e) => setBackupSchedule(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 flex flex-wrap items-center justify-between gap-2">
                <span dir="ltr" className="font-mono text-slate-600 dark:text-slate-300">
                  {erp.hostingConfig.dockerImageTag}
                </span>
                <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                  السعة: {erp.hostingConfig.highVolumeRpsLimit.toLocaleString('en-US')} req/s · SSL نشط
                </span>
              </div>
              {onUpdateHosting && (
                <button
                  type="button"
                  onClick={() =>
                    void onUpdateHosting({
                      mode: erp.hostingConfig.mode,
                      regionLabel: hostingRegion,
                      backupSchedule,
                    })
                  }
                  className="px-4 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                >
                  حفظ إعدادات الاستضافة والنسخ الاحتياطي
                </button>
              )}
            </div>
          )}
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Landmark className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <h3 className="text-sm font-semibold">
                الربط البنكي المباشر (SAMA Open Banking · ISO 20022)
              </h3>
            </div>
            <span className="px-2 py-0.5 text-[10px] font-semibold rounded-full border bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-700 whitespace-nowrap">
              محاكاة · Sandbox
            </span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {(erp.bankConnections || []).map((bk) => (
              <div key={bk.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {bk.bankName}
                  </div>
                  <div className="text-slate-500 mt-0.5 font-mono">
                    {bk.ibanMasked} · {bk.protocol}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatSar(bk.liveBalanceSar)}
                  </span>
                  {onSyncBank && (
                    <button
                      type="button"
                      onClick={() => void onSyncBank(bk.id)}
                      className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-medium"
                    >
                      مزامنة الرصيد
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
              <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <span>ضوابط الأمان المؤسسي والصلاحيات (RBAC)</span>
            </div>
            <p className="text-slate-500 dark:text-slate-400">
              تشفير AES-256 لقواعد البيانات وسلسلة تجزئة SHA-256 لفواتير ZATCA، مع عزل الصلاحيات لـ 3 أدوار (المالك · المحاسب · مندوب المبيعات).
            </p>
          </div>
        </section>
      </div>

      {/* REST API Keys & Webhooks Log */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            <h3 className="text-sm font-semibold">مفاتيح الربط البرمجي (REST API Keys)</h3>
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!newKeyLabel.trim()) return;
              await onCreateApiKey(newKeyLabel, ['invoices:write', 'inventory:read', 'pos:sync']);
              setNewKeyLabel('');
            }}
            className="flex gap-2 text-xs"
          >
            <input
              type="text"
              required
              placeholder="اسم التطبيق أو النظام المرتبط..."
              value={newKeyLabel}
              onChange={(e) => setNewKeyLabel(e.target.value)}
              className="flex-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
            <button
              type="submit"
              className="px-3.5 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap"
            >
              إصدار مفتاح API
            </button>
          </form>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {erp.apiKeys.map((k) => (
              <div key={k.id} className="py-2.5 flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold">{k.label}</div>
                  <div dir="ltr" className="font-mono text-slate-500 mt-0.5">
                    {k.prefix}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void onToggleApiKey(k.id)}
                  className={`px-2.5 py-1 rounded-md font-medium ${
                    k.active
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                  }`}
                >
                  {k.active ? 'نشط (تعطيل)' : 'معطل (تفعيل)'}
                </button>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Webhook className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            <h3 className="text-sm font-semibold">سجل أحداث Webhooks المباشرة</h3>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs max-h-64 overflow-y-auto">
            {erp.webhookLogs.map((log) => (
              <div key={log.id} className="py-2.5 space-y-0.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {log.source} · <span className="font-mono">{log.eventName}</span>
                  </span>
                  <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                    تمت المعالجة
                  </span>
                </div>
                <div className="text-slate-500 dark:text-slate-400">
                  {log.payloadSummary}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
