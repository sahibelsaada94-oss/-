import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  LineChart,
  RotateCcw,
} from 'lucide-react';
import {
  CASH_FLOW_SCENARIO_PRESETS,
  computeCashFlowBaseline,
  round2,
  simulateCashFlowForecast,
} from '../lib/ledgerEngine';
import {
  buildCashFlowForecastPdfReport,
  type PdfReportSpec,
} from '../lib/reportBuilders';
import type {
  CashFlowScenarioPreset,
  LedgerSnapshot,
} from '../types/ledger';
import { formatSar } from '../utils/formatters';
import { ExportPdfButton } from './ExportPdfButton';

interface CashFlowSimulatorProps {
  snapshot: LedgerSnapshot;
  isDark?: boolean;
  onExportPdf: (spec: PdfReportSpec) => Promise<void>;
}

export function CashFlowSimulator({
  snapshot,
  isDark = false,
  onExportPdf,
}: CashFlowSimulatorProps) {
  const baseline = useMemo(
    () =>
      computeCashFlowBaseline({
        invoices: snapshot.invoices,
        payments: snapshot.payments,
        bankTransactions: snapshot.bankTransactions,
      }),
    [snapshot.invoices, snapshot.payments, snapshot.bankTransactions]
  );

  const [horizonMonths, setHorizonMonths] = useState<3 | 6 | 12>(6);
  const [preset, setPreset] = useState<CashFlowScenarioPreset>('baseline');
  const [openingCashSar, setOpeningCashSar] = useState<string>(() =>
    String(baseline.bankCashOpeningSar)
  );
  const [monthlySalesGrowthPct, setMonthlySalesGrowthPct] = useState<number>(
    CASH_FLOW_SCENARIO_PRESETS.baseline.monthlySalesGrowthPct
  );
  const [monthlyExpenseGrowthPct, setMonthlyExpenseGrowthPct] =
    useState<number>(
      CASH_FLOW_SCENARIO_PRESETS.baseline.monthlyExpenseGrowthPct
    );
  const [receivablesCollectionPct, setReceivablesCollectionPct] =
    useState<number>(
      CASH_FLOW_SCENARIO_PRESETS.baseline.receivablesCollectionPct
    );
  const [monthlyFixedOpexSar, setMonthlyFixedOpexSar] = useState<string>('0');
  const [activeMonthIdx, setActiveMonthIdx] = useState<number | null>(null);

  useEffect(() => {
    setOpeningCashSar(String(baseline.bankCashOpeningSar));
  }, [snapshot.organization.id, baseline.bankCashOpeningSar]);

  const parsedOpeningCash = Number(openingCashSar);
  const parsedFixedOpex = Number(monthlyFixedOpexSar);

  const forecast = useMemo(
    () =>
      simulateCashFlowForecast({
        baseline,
        assumptions: {
          horizonMonths,
          openingCashSar: Number.isFinite(parsedOpeningCash)
            ? parsedOpeningCash
            : baseline.bankCashOpeningSar,
          monthlySalesGrowthPct,
          monthlyExpenseGrowthPct,
          receivablesCollectionPct,
          monthlyFixedOpexSar:
            Number.isFinite(parsedFixedOpex) && parsedFixedOpex >= 0
              ? parsedFixedOpex
              : 0,
          preset,
        },
      }),
    [
      baseline,
      horizonMonths,
      parsedOpeningCash,
      monthlySalesGrowthPct,
      monthlyExpenseGrowthPct,
      receivablesCollectionPct,
      parsedFixedOpex,
      preset,
    ]
  );

  const applyPreset = (nextPreset: Exclude<CashFlowScenarioPreset, 'custom'>) => {
    const cfg = CASH_FLOW_SCENARIO_PRESETS[nextPreset];
    setPreset(nextPreset);
    setMonthlySalesGrowthPct(cfg.monthlySalesGrowthPct);
    setMonthlyExpenseGrowthPct(cfg.monthlyExpenseGrowthPct);
    setReceivablesCollectionPct(cfg.receivablesCollectionPct);
  };

  const handleReset = () => {
    setHorizonMonths(6);
    setOpeningCashSar(String(baseline.bankCashOpeningSar));
    setMonthlyFixedOpexSar('0');
    applyPreset('baseline');
    setActiveMonthIdx(null);
  };

  // SVG Chart Geometry
  const chartW = 840;
  const chartH = 240;
  const padTop = 20;
  const padBottom = 34;
  const padLeft = 18;
  const padRight = 78;
  const plotW = chartW - padLeft - padRight;
  const plotH = chartH - padTop - padBottom;

  const allSeriesValues = [
    0,
    ...forecast.months.flatMap((m) => [
      m.totalInflowsSar,
      m.totalOutflowsSar,
      m.endingCashBalanceSar,
    ]),
  ];
  const rawMax = Math.max(...allSeriesValues, 1000);
  const rawMin = Math.min(...allSeriesValues, 0);
  const paddedMax = rawMax * 1.12;
  const paddedMin = rawMin < 0 ? rawMin * 1.15 : 0;
  const valueRange = Math.max(1, paddedMax - paddedMin);

  const valueToY = (val: number) =>
    round2(padTop + ((paddedMax - val) / valueRange) * plotH);

  const zeroY = valueToY(0);
  const slotW = plotW / Math.max(1, forecast.months.length);
  const barW = Math.min(20, Math.max(8, slotW * 0.24));

  // Reverse month order horizontally so Month 1 starts on the right (natural RTL reading)
  const monthPoints = forecast.months.map((m, idx) => {
    const rtlIndex = forecast.months.length - 1 - idx;
    const cx = round2(padLeft + rtlIndex * slotW + slotW / 2);
    const inflowTopY = valueToY(m.totalInflowsSar);
    const outflowTopY = valueToY(m.totalOutflowsSar);
    const balY = valueToY(m.endingCashBalanceSar);
    return {
      month: m,
      idx,
      cx,
      inflowTopY,
      inflowH: Math.max(2, zeroY - inflowTopY),
      outflowTopY,
      outflowH: Math.max(2, zeroY - outflowTopY),
      balY,
    };
  });

  const balancePolyline = [...monthPoints]
    .sort((a, b) => a.cx - b.cx)
    .map((p) => `${p.cx},${p.balY}`)
    .join(' ');

  const inspectedMonth =
    activeMonthIdx !== null
      ? forecast.months[activeMonthIdx]
      : forecast.months[forecast.months.length - 1];

  const renderSignedSar = (amount: number, showPlus = false) => {
    const sign = amount > 0 && showPlus ? '+' : amount < 0 ? '-' : '';
    const absFormatted = Math.abs(amount).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    return (
      <span className="inline-flex items-baseline gap-1">
        <bdi dir="ltr">{`${sign}${absFormatted}`}</bdi>
        <span>ر.س</span>
      </span>
    );
  };

  return (
    <section
      aria-label="محاكاة التنبؤات والتدفقات النقدية"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
    >
      {/* Header */}
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-2.5">
          <LineChart className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              محاكاة التنبؤات والتدفقات النقدية المستقبلية
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              مبني على {baseline.salesInvoiceCount} فواتير مبيعات (
              {formatSar(baseline.historicalSalesTotalSar)}) ·{' '}
              {baseline.purchaseInvoiceCount} فواتير مصروفات ومشتريات (
              {formatSar(baseline.historicalPurchasesTotalSar)}) · عمولة بوابات
              تقديرية {baseline.effectiveGatewayFeeRatePct.toFixed(1)}%
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto">
          <button
            type="button"
            onClick={handleReset}
            className="px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>إعادة ضبط للأساس</span>
          </button>
          <ExportPdfButton
            label="تصدير PDF"
            variant="soft"
            getSpec={() => buildCashFlowForecastPdfReport(snapshot, forecast)}
            onExportPdf={onExportPdf}
          />
        </div>
      </div>

      <div className="p-5 space-y-5">
        {baseline.salesInvoiceCount === 0 && (
          <div
            role="status"
            className="p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-300 flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
            <span>
              لا توجد فواتير مبيعات مسجلة لهذه المنشأة بعد؛ تعتمد المحاكاة حالياً
              على فواتير المشتريات والرصيد النقدي الافتتاحي المدخل حتى إصدار أول
              فاتورة مبيعات.
            </span>
          </div>
        )}

        {/* Scenario Presets & Horizon Selector */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-400 ml-1">
              السيناريو:
            </span>
            <div
              role="group"
              aria-label="اختيار سيناريو المحاكاة"
              className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg"
            >
              {(
                [
                  ['conservative', 'تحوط متحفظ'],
                  ['baseline', 'أساسي واقعي'],
                  ['optimistic', 'توسع متفائل'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => applyPreset(key)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    preset === key
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
              {preset === 'custom' && (
                <span className="px-2.5 py-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-400 whitespace-nowrap">
                  مخصص
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-400 ml-1">
              أفق التنبؤ:
            </span>
            <div
              role="group"
              aria-label="أفق المحاكاة بالأشهر"
              className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg"
            >
              {([3, 6, 12] as const).map((monthsCount) => (
                <button
                  key={monthsCount}
                  type="button"
                  onClick={() => {
                    setHorizonMonths(monthsCount);
                    setActiveMonthIdx(null);
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
                    horizonMonths === monthsCount
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {monthsCount === 12 ? '12 شهراً' : `${monthsCount} أشهر`}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Interactive Assumptions Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div>
            <label
              htmlFor="cf-opening-cash"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              النقد الافتتاحي (ر.س)
            </label>
            <input
              id="cf-opening-cash"
              type="number"
              step="100"
              value={openingCashSar}
              onChange={(e) => {
                setOpeningCashSar(e.target.value);
                setPreset('custom');
              }}
              className="w-full px-3 py-2 text-xs lg:text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <label
                htmlFor="cf-sales-growth"
                className="font-medium text-slate-700 dark:text-slate-300"
              >
                نمو المبيعات شهرياً
              </label>
              <span
                dir="ltr"
                className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums"
              >
                {monthlySalesGrowthPct > 0 ? '+' : ''}
                {monthlySalesGrowthPct}%
              </span>
            </div>
            <input
              id="cf-sales-growth"
              type="range"
              min="-25"
              max="50"
              step="1"
              value={monthlySalesGrowthPct}
              onChange={(e) => {
                setMonthlySalesGrowthPct(Number(e.target.value));
                setPreset('custom');
              }}
              className="w-full accent-emerald-700 dark:accent-emerald-500 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <label
                htmlFor="cf-expense-growth"
                className="font-medium text-slate-700 dark:text-slate-300"
              >
                تغيّر المشتريات شهرياً
              </label>
              <span
                dir="ltr"
                className="font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums"
              >
                {monthlyExpenseGrowthPct > 0 ? '+' : ''}
                {monthlyExpenseGrowthPct}%
              </span>
            </div>
            <input
              id="cf-expense-growth"
              type="range"
              min="-20"
              max="40"
              step="1"
              value={monthlyExpenseGrowthPct}
              onChange={(e) => {
                setMonthlyExpenseGrowthPct(Number(e.target.value));
                setPreset('custom');
              }}
              className="w-full accent-emerald-700 dark:accent-emerald-500 cursor-pointer"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <label
                htmlFor="cf-collection-rate"
                className="font-medium text-slate-700 dark:text-slate-300"
              >
                معدل التحصيل النقدي
              </label>
              <span
                dir="ltr"
                className="font-mono font-semibold text-slate-800 dark:text-slate-200 tabular-nums"
              >
                {receivablesCollectionPct}%
              </span>
            </div>
            <input
              id="cf-collection-rate"
              type="range"
              min="40"
              max="100"
              step="5"
              value={receivablesCollectionPct}
              onChange={(e) => {
                setReceivablesCollectionPct(Number(e.target.value));
                setPreset('custom');
              }}
              className="w-full accent-emerald-700 dark:accent-emerald-500 cursor-pointer"
            />
          </div>

          <div>
            <label
              htmlFor="cf-fixed-opex"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              مصاريف ثابتة شهرية (ر.س)
            </label>
            <input
              id="cf-fixed-opex"
              type="number"
              min="0"
              step="250"
              value={monthlyFixedOpexSar}
              onChange={(e) => {
                setMonthlyFixedOpexSar(e.target.value);
                setPreset('custom');
              }}
              className="w-full px-3 py-2 text-xs lg:text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div
          aria-label="ملخص نتائج محاكاة التدفقات النقدية"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
        >
          <div className="p-3.5 bg-slate-50 dark:bg-slate-800/50 rounded-lg border border-slate-200/80 dark:border-slate-700">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              إجمالي التدفقات الداخلة ({horizonMonths} أشهر)
            </div>
            <div className="text-lg font-bold text-emerald-700 dark:text-emerald-400 tabular-nums mt-1 whitespace-nowrap">
              {formatSar(forecast.totalProjectedInflowsSar)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              أساس مبيعات شهري: {formatSar(baseline.estimatedMonthlySalesSar)}
            </div>
          </div>

          <div className="p-3.5 bg-slate-50 dark:bg-slate-800/50 rounded-lg border border-slate-200/80 dark:border-slate-700">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              إجمالي المصروفات والمشتريات ({horizonMonths} أشهر)
            </div>
            <div className="text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1 whitespace-nowrap">
              {formatSar(forecast.totalProjectedOutflowsSar)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              أساس مشتريات شهري: {formatSar(baseline.estimatedMonthlyPurchasesSar)}
            </div>
          </div>

          <div className="p-3.5 bg-slate-50 dark:bg-slate-800/50 rounded-lg border border-slate-200/80 dark:border-slate-700">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              صافي التدفق المتوقع
            </div>
            <div
              className={`text-lg font-bold tabular-nums mt-1 whitespace-nowrap ${
                forecast.netPeriodCashFlowSar >= 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-red-700 dark:text-red-400'
              }`}
            >
              {renderSignedSar(forecast.netPeriodCashFlowSar, true)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {forecast.netPeriodCashFlowSar >= 0
                ? 'فائض تشغيلي متوقع'
                : 'انكشاف نقدي يتطلب ضبط المصروفات'}
            </div>
          </div>

          <div className="p-3.5 bg-slate-50 dark:bg-slate-800/50 rounded-lg border border-slate-200/80 dark:border-slate-700">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              الرصيد النقدي بنهاية الفترة
            </div>
            <div
              className={`text-lg font-bold tabular-nums mt-1 whitespace-nowrap ${
                forecast.endingCashBalanceSar >= 0
                  ? 'text-slate-900 dark:text-slate-100'
                  : 'text-red-700 dark:text-red-400'
              }`}
            >
              {renderSignedSar(forecast.endingCashBalanceSar)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {forecast.cashRunwayMonths !== null ? (
                `تنبيه: عجز متوقع بعد ${forecast.cashRunwayMonths} أشهر`
              ) : (
                <>
                  <span>أدنى رصيد: </span>
                  {renderSignedSar(forecast.lowestCashBalanceSar)}
                </>
              )}
            </div>
          </div>
        </div>

        {/* SVG Cash Flow Chart */}
        <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 bg-slate-50/40 dark:bg-slate-800/30 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-4 text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-700 dark:bg-emerald-500 inline-block" />
                <span>تدفقات داخلة</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-slate-400 dark:bg-slate-500 inline-block" />
                <span>مصروفات ومشتريات</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-slate-900 dark:bg-sky-400 inline-block" />
                <span>الرصيد النقدي التراكمي</span>
              </span>
            </div>

            {inspectedMonth && (
              <div className="text-slate-700 dark:text-slate-300 tabular-nums">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {inspectedMonth.monthLabelAr}
                </span>
                <span aria-hidden="true"> · </span>
                <span>داخل: {formatSar(inspectedMonth.totalInflowsSar)}</span>
                <span aria-hidden="true"> · </span>
                <span>خارج: {formatSar(inspectedMonth.totalOutflowsSar)}</span>
                <span aria-hidden="true"> · </span>
                <span
                  className={
                    inspectedMonth.isDeficit
                      ? 'text-red-700 dark:text-red-400 font-semibold'
                      : 'text-emerald-700 dark:text-emerald-400 font-semibold'
                  }
                >
                  الرصيد: {renderSignedSar(inspectedMonth.endingCashBalanceSar)}
                </span>
              </div>
            )}
          </div>

          <div className="overflow-x-auto">
            <svg
              viewBox={`0 0 ${chartW} ${chartH}`}
              className="w-full min-w-[620px] h-60 select-none"
              role="img"
              aria-label="مخطط التدفقات النقدية المستقبلية والرصيد التراكمي"
            >
              {/* Horizontal reference gridlines */}
              {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                const val = paddedMin + (paddedMax - paddedMin) * t;
                const y = valueToY(val);
                const isZero = Math.abs(val) < 1;
                const roundedVal = Math.round(val);
                return (
                  <g key={t}>
                    <line
                      x1={padLeft}
                      x2={chartW - padRight}
                      y1={y}
                      y2={y}
                      stroke={
                        isZero
                          ? isDark
                            ? '#94a3b8'
                            : '#64748b'
                          : isDark
                          ? '#1e293b'
                          : '#e2e8f0'
                      }
                      strokeWidth={isZero ? 1.2 : 1}
                      strokeDasharray={isZero ? undefined : '4 4'}
                    />
                    <text
                      x={chartW - 10}
                      y={y + 4}
                      fontSize="10"
                      fill={isDark ? '#94a3b8' : '#64748b'}
                      textAnchor="end"
                      direction="ltr"
                      style={{ unicodeBidi: 'bidi-override' }}
                      className="font-mono"
                    >
                      {roundedVal.toLocaleString('en-US')}
                    </text>
                  </g>
                );
              })}

              {/* Monthly Inflow / Outflow Bars */}
              {monthPoints.map((pt) => {
                const isHovered = activeMonthIdx === pt.idx;
                return (
                  <g
                    key={pt.month.monthKey}
                    onMouseEnter={() => setActiveMonthIdx(pt.idx)}
                    onMouseLeave={() => setActiveMonthIdx(null)}
                    className="cursor-pointer"
                  >
                    {isHovered && (
                      <rect
                        x={pt.cx - slotW * 0.42}
                        y={padTop}
                        width={slotW * 0.84}
                        height={plotH}
                        rx="6"
                        fill={isDark ? '#334155' : '#e2e8f0'}
                        fillOpacity="0.45"
                      />
                    )}
                    {/* Outflow Bar (left inside slot) */}
                    <rect
                      x={pt.cx - barW - 2}
                      y={Math.min(pt.outflowTopY, zeroY)}
                      width={barW}
                      height={pt.outflowH}
                      rx="3"
                      fill={
                        pt.month.isDeficit
                          ? isDark
                            ? '#fb7185'
                            : '#f43f5e'
                          : isDark
                          ? '#64748b'
                          : '#94a3b8'
                      }
                    />
                    {/* Inflow Bar (right inside slot) */}
                    <rect
                      x={pt.cx + 2}
                      y={Math.min(pt.inflowTopY, zeroY)}
                      width={barW}
                      height={pt.inflowH}
                      rx="3"
                      fill={isDark ? '#10b981' : '#047857'}
                    />
                    {/* Month X-axis Label */}
                    <text
                      x={pt.cx}
                      y={chartH - 10}
                      fontSize="10"
                      fill={isDark ? '#cbd5e1' : '#475569'}
                      textAnchor="middle"
                    >
                      {pt.month.monthLabelAr.split(' ')[0]}
                    </text>
                  </g>
                );
              })}

              {/* Cumulative Ending Cash Balance Trend Line */}
              <polyline
                fill="none"
                stroke={isDark ? '#38bdf8' : '#0f172a'}
                strokeWidth="2.2"
                points={balancePolyline}
              />
              {monthPoints.map((pt) => (
                <circle
                  key={`dot-${pt.month.monthKey}`}
                  cx={pt.cx}
                  cy={pt.balY}
                  r={activeMonthIdx === pt.idx ? 5.5 : 4}
                  fill={
                    pt.month.isDeficit
                      ? isDark
                        ? '#f87171'
                        : '#dc2626'
                      : isDark
                      ? '#34d399'
                      : '#047857'
                  }
                  stroke={isDark ? '#0f172a' : '#ffffff'}
                  strokeWidth="1.5"
                />
              ))}
            </svg>
          </div>
        </div>

        {/* Monthly Forecast Table */}
        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
          <table className="w-full min-w-[760px] text-right border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4">الشهر</th>
                <th className="py-3 px-3 whitespace-nowrap">المبيعات المحصّلة</th>
                <th className="py-3 px-3 whitespace-nowrap">تحصيل الذمم</th>
                <th className="py-3 px-3 whitespace-nowrap">المشتريات والرسوم</th>
                <th className="py-3 px-3 whitespace-nowrap">مصاريف ثابتة</th>
                <th className="py-3 px-3 whitespace-nowrap">صافي التدفق</th>
                <th className="py-3 px-3 whitespace-nowrap">الرصيد الختامي</th>
                <th className="py-3 px-4 whitespace-nowrap">الحالة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs lg:text-sm">
              {forecast.months.map((m, idx) => (
                <tr
                  key={m.monthKey}
                  onMouseEnter={() => setActiveMonthIdx(idx)}
                  onMouseLeave={() => setActiveMonthIdx(null)}
                  className={
                    m.isDeficit
                      ? 'bg-red-50/40 dark:bg-red-950/20'
                      : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                  }
                >
                  <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    {m.monthLabelAr}
                  </td>
                  <td className="py-3 px-3 tabular-nums whitespace-nowrap text-slate-800 dark:text-slate-200">
                    {formatSar(m.projectedSalesInflowSar)}
                  </td>
                  <td className="py-3 px-3 tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-400">
                    {m.receivablesCollectedSar > 0
                      ? formatSar(m.receivablesCollectedSar)
                      : '—'}
                  </td>
                  <td className="py-3 px-3 tabular-nums whitespace-nowrap text-slate-800 dark:text-slate-200">
                    {formatSar(
                      round2(
                        m.projectedPurchasesOutflowSar + m.gatewayFeesOutflowSar
                      )
                    )}
                  </td>
                  <td className="py-3 px-3 tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-400">
                    {m.fixedOpexOutflowSar > 0
                      ? formatSar(m.fixedOpexOutflowSar)
                      : '—'}
                  </td>
                  <td
                    className={`py-3 px-3 tabular-nums font-semibold whitespace-nowrap ${
                      m.netCashFlowSar >= 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-red-700 dark:text-red-400'
                    }`}
                  >
                    {renderSignedSar(m.netCashFlowSar, true)}
                  </td>
                  <td
                    className={`py-3 px-3 tabular-nums font-bold whitespace-nowrap ${
                      m.isDeficit
                        ? 'text-red-700 dark:text-red-400'
                        : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {renderSignedSar(m.endingCashBalanceSar)}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    {m.isDeficit ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-red-700 dark:text-red-400">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span>عجز نقدي متوقع</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>فائض نقدي</span>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
