import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  ShieldAlert,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import {
  computeDailyCashFlowComparison,
  computePredictiveCashflowGuard,
} from '../lib/ledgerEngine';
import {
  buildDashboardPdfReport,
  buildExecutiveFinancialOperationalPdfReport,
  type PdfReportSpec,
} from '../lib/reportBuilders';
import type { OrgErpState } from '../types/erp';
import type { Alert, LedgerSnapshot } from '../types/ledger';
import {
  formatSar,
  formatShortDate,
  getAlertTypeLabel,
} from '../utils/formatters';
import { ExportPdfButton } from './ExportPdfButton';
import type { ActiveTab } from './LayoutShell';

interface DashboardFeedProps {
  snapshot: LedgerSnapshot;
  erp?: OrgErpState | null;
  busyAlertId: string | null;
  onAlertAction: (
    alertId: string,
    action: 'approve' | 'dispute' | 'resolve'
  ) => void;
  onInspectEntity: (tab: ActiveTab, entityId: string) => void;
  onExportPdf: (spec: PdfReportSpec) => Promise<void>;
  onTriggerCollectionWave?: (invoiceIds?: string[]) => Promise<unknown>;
}

export function DashboardFeed({
  snapshot,
  erp,
  busyAlertId,
  onAlertAction,
  onInspectEntity,
  onExportPdf,
  onTriggerCollectionWave,
}: DashboardFeedProps) {
  const [filter, setFilter] = useState<'all' | 'open' | 'done'>('open');
  const [selectedDayIndex, setSelectedDayIndex] = useState<number>(6);
  const [guardWaveNotice, setGuardWaveNotice] = useState<string | null>(null);
  const [guardBusy, setGuardBusy] = useState(false);

  const { kpis, alerts, organization } = snapshot;

  const dailyCashFlow = useMemo(() => {
    const extraInflowsByDate: Record<string, number> = {};
    const extraOutflowsByDate: Record<string, number> = {};
    if (erp) {
      for (const pos of erp.posOrders) {
        const dateKey = (pos.createdAt || '').slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) continue;
        if (pos.isReturn) {
          extraOutflowsByDate[dateKey] =
            (extraOutflowsByDate[dateKey] || 0) + pos.totalSar;
        } else {
          extraInflowsByDate[dateKey] =
            (extraInflowsByDate[dateKey] || 0) + pos.totalSar;
        }
      }
      for (const exp of erp.aiExpenses) {
        const dateKey = (exp.expenseDate || '').slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) continue;
        extraOutflowsByDate[dateKey] =
          (extraOutflowsByDate[dateKey] || 0) + exp.totalSar;
      }
    }
    return computeDailyCashFlowComparison(snapshot, {
      extraInflowsByDate,
      extraOutflowsByDate,
    });
  }, [snapshot, erp]);

  const activeCashDay =
    dailyCashFlow.days[selectedDayIndex] || dailyCashFlow.latestDay;
  const maxAbsDayValue = useMemo(() => {
    const vals = dailyCashFlow.days.flatMap((d) => [
      Math.abs(d.netCashFlowSar),
      Math.abs(d.prevWeekNetCashFlowSar),
    ]);
    return Math.max(100, ...vals);
  }, [dailyCashFlow]);

  const cashflowGuard = useMemo(
    () =>
      computePredictiveCashflowGuard({
        snapshot,
        erp,
        referenceDate: '2026-12-22',
        horizonDays: 30,
      }),
    [snapshot, erp]
  );

  const handleQuickCollectionWave = async () => {
    if (!onTriggerCollectionWave) {
      onInspectEntity('collections', '');
      return;
    }
    setGuardBusy(true);
    try {
      await onTriggerCollectionWave(cashflowGuard.targetInvoiceIdsToCollect);
      setGuardWaveNotice(
        `تم إطلاق حملة التحصيل عبر واتساب لـ ${cashflowGuard.targetInvoiceIdsToCollect.length} فواتير مفتوحة الآن.`
      );
    } finally {
      setGuardBusy(false);
    }
  };

  const formatSignedSar = (val: number) =>
    val < 0 ? `(${formatSar(Math.abs(val))})` : formatSar(val);

  const filteredAlerts = alerts.filter((a) => {
    if (filter === 'open') return a.status === 'open';
    if (filter === 'done') return a.status !== 'open';
    return true;
  });

  const openCount = alerts.filter((a) => a.status === 'open').length;
  const doneCount = alerts.length - openCount;

  const routeTargetTab = (alert: Alert): ActiveTab => {
    if (alert.entityType === 'invoice') return 'purchases';
    if (alert.entityType === 'reconciliation') return 'reconciliation';
    return 'sales';
  };

  return (
    <div className="space-y-8">
      {/* Header Summary */}
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="text-xl lg:text-2xl font-bold text-slate-900 dark:text-slate-100">
            ملخص القرارات اليومية — {organization.name}
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            متابعة فروقات المشتريات، طلبات وكيل المبيعات، والتسويات البنكية في سجل مالي واحد.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 whitespace-nowrap">
            <span>العملة: {organization.currency}</span>
            <span aria-hidden="true">·</span>
            <span>ضريبة القيمة المضافة 15%</span>
          </div>
          <ExportPdfButton
            label="تصدير ملخص الأداء PDF"
            variant="primary"
            getSpec={() =>
              buildExecutiveFinancialOperationalPdfReport(snapshot, erp, {
                cashflowGuard,
                dailyCashFlow,
              })
            }
            onExportPdf={onExportPdf}
          />
        </div>
      </section>

      {/* 4-Column KPI Grid */}
      <section
        aria-label="المؤشرات المالية اليومية"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
      >
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>ودائع غير مطابقة</span>
            <span className="tabular-nums text-amber-700 dark:text-amber-400 whitespace-nowrap">
              {kpis.unreconciledCount} حركات
            </span>
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
            {formatSar(kpis.unreconciledAmount)}
          </div>
          <button
            type="button"
            onClick={() => onInspectEntity('reconciliation', '')}
            className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 inline-flex items-center gap-1 self-start"
          >
            <span>مراجعة المطابقة البنكية</span>
            <ArrowUpLeft className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>تنبيهات فواتير المشتريات</span>
            <span className="tabular-nums text-red-700 dark:text-red-400 whitespace-nowrap">
              {kpis.pendingReviewInvoicesCount} للمراجعة
            </span>
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
            {kpis.priceHikeAlertsCount} تنبيهات
          </div>
          <button
            type="button"
            onClick={() => onInspectEntity('purchases', '')}
            className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 inline-flex items-center gap-1 self-start"
          >
            <span>فتح مراقبة الأسعار</span>
            <ArrowUpLeft className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>طلبات وروابط واتساب</span>
            <span className="tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
              {kpis.whatsappPaidOrdersCount} / {kpis.whatsappOrdersCount} مدفوعة
            </span>
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
            {formatSar(kpis.whatsappLinksTotal)}
          </div>
          <button
            type="button"
            onClick={() => onInspectEntity('sales', '')}
            className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 inline-flex items-center gap-1 self-start"
          >
            <span>محادثات وكيل المبيعات</span>
            <ArrowUpLeft className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>صافي الهامش التقديري</span>
            <span className="tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
              بعد الرسوم
            </span>
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
            {kpis.estimatedNetMarginPct.toFixed(1)}%
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            مبيعات {formatSar(kpis.totalSalesSar)} · مشتريات{' '}
            {formatSar(kpis.totalPurchasesSar)}
          </div>
        </div>
      </section>

      {/* Predictive Cashflow Guard Executive Banner (15-30d) */}
      <section
        aria-label="مراقب نزيف السيولة الاستباقي"
        data-testid="predictive-cashflow-guard-banner"
        className={`rounded-xl border p-4 lg:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${
          cashflowGuard.hasDeficitAlert
            ? 'bg-red-50/70 dark:bg-red-950/30 border-red-200 dark:border-red-800/80 text-red-950 dark:text-red-100'
            : 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/80 text-emerald-950 dark:text-emerald-100'
        }`}
      >
        <div className="flex items-start gap-3 min-w-0">
          {cashflowGuard.hasDeficitAlert ? (
            <ShieldAlert className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
          )}
          <div className="space-y-1 min-w-0">
            <div className="text-xs font-semibold flex flex-wrap items-center gap-2">
              <span>مراقب السيولة الاستباقي (15–30 يوماً)</span>
              {cashflowGuard.daysUntilFirstDeficit !== null && (
                <span className="px-2 py-0.5 rounded-md border border-red-300 dark:border-red-700 bg-white/80 dark:bg-slate-900/70 text-red-700 dark:text-red-300 tabular-nums">
                  عجز متوقع بعد {cashflowGuard.daysUntilFirstDeficit} يوماً
                </span>
              )}
            </div>
            <p className="text-xs lg:text-sm leading-relaxed">
              {guardWaveNotice || cashflowGuard.singleOwnerAlertMessage}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onTriggerCollectionWave && cashflowGuard.targetInvoiceIdsToCollect.length > 0 && (
            <button
              type="button"
              disabled={guardBusy}
              onClick={() => void handleQuickCollectionWave()}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-700 hover:bg-slate-800 dark:hover:bg-emerald-600 disabled:opacity-50 rounded-lg whitespace-nowrap"
            >
              {guardBusy ? 'جارٍ الإرسال...' : cashflowGuard.recommendedActionLabel}
            </button>
          )}
          <button
            type="button"
            onClick={() => onInspectEntity('collections', '')}
            className="px-3 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 rounded-lg inline-flex items-center gap-1 whitespace-nowrap"
          >
            <span>فتح وكيل التحصيل</span>
            <ArrowUpLeft className="w-3.5 h-3.5" />
          </button>
        </div>
      </section>

      {/* Daily Net Cash Flow vs Previous Week Analytical Card */}
      <section
        aria-label="تحليل صافي التدفق النقدي اليومي"
        data-testid="daily-cash-flow-card"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                صافي التدفق النقدي اليومي ومقارنته بالأسبوع السابق
              </h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap items-center gap-2">
              <span className="tabular-nums">
                الأسبوع الحالي ({dailyCashFlow.weekRangeLabelAr})
              </span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                الأسبوع السابق ({dailyCashFlow.prevWeekRangeLabelAr})
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {dailyCashFlow.previousWeekDataSource === 'live_ledger'
                  ? 'مقارنة بسجلات الدفتر الفعلية'
                  : 'استناداً إلى خط الأساس التاريخي'}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 dark:bg-emerald-500 inline-block" />
              <span className="text-slate-600 dark:text-slate-300">الأسبوع الحالي</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-xs bg-slate-300 dark:bg-slate-600 inline-block" />
              <span className="text-slate-600 dark:text-slate-300">الأسبوع السابق</span>
            </div>
            <button
              type="button"
              onClick={() => onInspectEntity('analytics', '')}
              className="font-medium text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
            >
              <span>التوقعات النقدية الكاملة</span>
              <ArrowUpLeft className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* 3 Summary Metrics Row */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1 border-t border-slate-100 dark:border-slate-800">
          <div className="pt-3 space-y-1">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              صافي التدفق النقدي — {dailyCashFlow.latestDay.dayNameAr} ({dailyCashFlow.latestDay.shortDateLabel})
            </div>
            <div
              className={`text-xl font-bold font-mono tabular-nums whitespace-nowrap ${
                dailyCashFlow.latestDay.netCashFlowSar >= 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-red-700 dark:text-red-400'
              }`}
            >
              {formatSignedSar(dailyCashFlow.latestDay.netCashFlowSar)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              وارد {formatSar(dailyCashFlow.latestDay.inflowSar)} · صادر{' '}
              {formatSar(dailyCashFlow.latestDay.outflowSar)}
            </div>
          </div>

          <div className="pt-3 space-y-1 md:border-r md:border-slate-100 dark:md:border-slate-800 md:pr-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              صافي تدفق الأسبوع الحالي (7 أيام)
            </div>
            <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
              {formatSignedSar(dailyCashFlow.currentWeekTotalNetSar)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              مقابل {formatSignedSar(dailyCashFlow.previousWeekTotalNetSar)} في الأسبوع السابق
            </div>
          </div>

          <div className="pt-3 space-y-1 md:border-r md:border-slate-100 dark:md:border-slate-800 md:pr-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              الفارق الأسبوعي عن الأسبوع السابق
            </div>
            <div
              className={`text-xl font-bold font-mono tabular-nums inline-flex items-center gap-1.5 whitespace-nowrap ${
                dailyCashFlow.weekDeltaSar >= 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-red-700 dark:text-red-400'
              }`}
            >
              {dailyCashFlow.weekDeltaSar >= 0 ? (
                <ArrowUpRight className="w-4 h-4 shrink-0" />
              ) : (
                <ArrowDownLeft className="w-4 h-4 shrink-0" />
              )}
              <span>{formatSignedSar(dailyCashFlow.weekDeltaSar)}</span>
              {dailyCashFlow.weekDeltaPct !== null && (
                <span className="text-xs font-semibold">
                  ({dailyCashFlow.weekDeltaPct >= 0 ? '+' : ''}
                  {dailyCashFlow.weekDeltaPct.toFixed(1)}%)
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              تغيّر اليوم الأخير:{' '}
              <span
                className={
                  dailyCashFlow.latestDay.deltaSar >= 0
                    ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                    : 'text-red-700 dark:text-red-400 font-semibold'
                }
              >
                {dailyCashFlow.latestDay.deltaSar >= 0 ? '+' : ''}
                {formatSignedSar(dailyCashFlow.latestDay.deltaSar)}
              </span>
            </div>
          </div>
        </div>

        {/* 7-Day Grouped Comparison Bars */}
        <div className="grid grid-cols-7 gap-2 sm:gap-3 pt-2 items-end">
          {dailyCashFlow.days.map((day) => {
            const curHeightPct = Math.max(
              8,
              Math.round((Math.abs(day.netCashFlowSar) / maxAbsDayValue) * 100)
            );
            const prevHeightPct = Math.max(
              8,
              Math.round((Math.abs(day.prevWeekNetCashFlowSar) / maxAbsDayValue) * 100)
            );
            const isSelected = activeCashDay.dayIndex === day.dayIndex;
            const isNegative = day.netCashFlowSar < 0;

            return (
              <button
                key={day.dateKey}
                type="button"
                onClick={() => setSelectedDayIndex(day.dayIndex)}
                className={`group flex flex-col items-center gap-2 p-2 rounded-lg border transition-colors ${
                  isSelected
                    ? 'border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/30'
                    : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/50'
                }`}
              >
                <div className="h-28 w-full flex items-end justify-center gap-1.5">
                  <div
                    title={`الأسبوع السابق: ${formatSignedSar(day.prevWeekNetCashFlowSar)}`}
                    style={{ height: `${prevHeightPct}%` }}
                    className="w-2.5 sm:w-3.5 rounded-t-sm bg-slate-300 dark:bg-slate-600 transition-all"
                  />
                  <div
                    title={`الأسبوع الحالي: ${formatSignedSar(day.netCashFlowSar)}`}
                    style={{ height: `${curHeightPct}%` }}
                    className={`w-2.5 sm:w-3.5 rounded-t-sm transition-all ${
                      isNegative
                        ? 'bg-red-600 dark:bg-red-500'
                        : 'bg-emerald-600 dark:bg-emerald-500'
                    }`}
                  />
                </div>
                <div className="text-center leading-tight">
                  <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-200 truncate">
                    {day.dayNameAr}
                  </div>
                  <div className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {day.shortDateLabel}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Selected Day Micro-Breakdown Strip */}
        <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="font-medium text-slate-800 dark:text-slate-200">
            تفاصيل {activeCashDay.dayNameAr} ({activeCashDay.dateKey}):
          </div>
          <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums">
            <span className="text-emerald-700 dark:text-emerald-400">
              تدفق داخل: {formatSar(activeCashDay.inflowSar)}
            </span>
            <span className="text-red-700 dark:text-red-400">
              تدفق خارج: {formatSar(activeCashDay.outflowSar)}
            </span>
            <span className="font-bold text-slate-900 dark:text-slate-100">
              الصافي: {formatSignedSar(activeCashDay.netCashFlowSar)}
            </span>
            <span className="text-slate-500 dark:text-slate-400">
              الأسبوع السابق: {formatSignedSar(activeCashDay.prevWeekNetCashFlowSar)}
            </span>
          </div>
        </div>
      </section>

      {/* Actionable Decision Queue */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              قائمة القرارات والإجراءات المطلوبة
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              كل بطاقة مرتبطة مباشرة بالسجل المالي وتُحدّث حالة الفاتورة أو التسوية فور التنفيذ.
            </p>
          </div>

          {/* Interactive Segmented Filter + Table PDF Export */}
          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            <div
              role="tablist"
              aria-label="تصفية التنبيهات"
              className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg"
            >
              <button
                type="button"
                role="tab"
                aria-selected={filter === 'open'}
                onClick={() => setFilter('open')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  filter === 'open'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                تحتاج إجراء ({openCount})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={filter === 'done'}
                onClick={() => setFilter('done')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  filter === 'done'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                مكتملة ({doneCount})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={filter === 'all'}
                onClick={() => setFilter('all')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  filter === 'all'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                الكل ({alerts.length})
              </button>
            </div>
            <ExportPdfButton
              label="تصدير PDF"
              getSpec={() => buildDashboardPdfReport(snapshot, filter)}
              onExportPdf={onExportPdf}
            />
          </div>
        </div>

        {filteredAlerts.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <CheckCircle2 className="w-8 h-8 text-emerald-700 dark:text-emerald-400 mx-auto" />
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              لا توجد قرارات معلّقة في هذا التصنيف
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              يمكنك رفع فاتورة مشتريات جديدة أو استيراد كشف بنكي لاختبار التدفقات التلقائية.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredAlerts.map((alert) => {
              const isBusy = busyAlertId === alert.id;
              const targetTab = routeTargetTab(alert);
              const isOpen = alert.status === 'open';

              return (
                <div
                  key={alert.id}
                  data-testid="decision-card"
                  className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="space-y-1.5 min-w-0">
                    {/* Unboxed typographic metadata line */}
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span
                        className={`inline-flex items-center gap-1 font-medium ${
                          alert.severity === 'high'
                            ? 'text-red-700 dark:text-red-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {alert.severity === 'high' ? (
                          <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>{getAlertTypeLabel(alert.type)}</span>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {formatShortDate(alert.createdAt)}
                      </span>
                      {typeof alert.amountImpact === 'number' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums text-slate-700 dark:text-slate-300 font-medium whitespace-nowrap">
                            الأثر المالي: {formatSar(alert.amountImpact)}
                          </span>
                        </>
                      )}
                      {!isOpen && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>
                              {alert.status === 'approved'
                                ? 'تم الاعتماد'
                                : alert.status === 'disputed'
                                ? 'تم الاعتراض'
                                : 'تمت المعالجة'}
                            </span>
                          </span>
                        </>
                      )}
                    </div>

                    <h4 className="text-sm lg:text-base font-semibold text-slate-900 dark:text-slate-100">
                      {alert.title}
                    </h4>
                    <p className="text-xs lg:text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-3xl">
                      {alert.description}
                    </p>
                  </div>

                  {/* Action Controls */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onInspectEntity(targetTab, alert.entityId)}
                      className="px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap"
                    >
                      عرض التفاصيل
                    </button>

                    {isOpen && alert.entityType === 'invoice' && (
                      <>
                        {alert.type !== 'unclear_invoice' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onAlertAction(alert.id, 'approve')}
                            className="px-3 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap inline-flex items-center gap-1.5"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>اعتماد الفاتورة</span>
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onAlertAction(alert.id, 'dispute')}
                          className="px-3 py-2 text-xs font-medium text-red-700 dark:text-red-300 bg-white dark:bg-slate-800 border border-red-200 dark:border-red-800 hover:bg-red-50 dark:hover:bg-red-950/50 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap inline-flex items-center gap-1.5"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>اعتراض للمورد</span>
                        </button>
                      </>
                    )}

                    {isOpen && alert.entityType === 'reconciliation' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onAlertAction(alert.id, 'resolve')}
                        className="px-3 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap inline-flex items-center gap-1.5"
                      >
                        <Clock className="w-3.5 h-3.5" />
                        <span>تسوية ومعالجة</span>
                      </button>
                    )}

                    {isOpen && alert.entityType === 'conversation' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onAlertAction(alert.id, 'resolve')}
                        className="px-3 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
                      >
                        تأكيد المتابعة
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
