import { useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  Minus,
} from 'lucide-react';
import { computeYoYFinancialComparison, round2 } from '../lib/ledgerEngine';
import {
  buildYoYComparisonPdfReport,
  type PdfReportSpec,
} from '../lib/reportBuilders';
import type { LedgerSnapshot, YoYMonthPoint } from '../types/ledger';
import { formatSar } from '../utils/formatters';
import { ExportPdfButton } from './ExportPdfButton';

interface YoYComparisonSectionProps {
  snapshot: LedgerSnapshot;
  isDark?: boolean;
  onExportPdf: (spec: PdfReportSpec) => Promise<void>;
}

type TrendMetricKey = 'sales' | 'expenses' | 'netProfit';
type PillarKey = 'sales' | 'expenses' | 'netProfit';

export function YoYComparisonSection({
  snapshot,
  isDark = false,
  onExportPdf,
}: YoYComparisonSectionProps) {
  const [monthsCount, setMonthsCount] = useState<3 | 6 | 12>(6);
  const [trendMetric, setTrendMetric] = useState<TrendMetricKey>('sales');
  const [hoveredMonthIdx, setHoveredMonthIdx] = useState<number | null>(null);
  const [hoveredPillar, setHoveredPillar] = useState<PillarKey | null>(null);

  const comparison = useMemo(
    () =>
      computeYoYFinancialComparison({
        org: snapshot.organization,
        invoices: snapshot.invoices,
        payments: snapshot.payments,
        monthsCount,
      }),
    [snapshot.organization, snapshot.invoices, snapshot.payments, monthsCount]
  );

  const { currentMonthSummary, periodSummary, monthlySeries } = comparison;
  const currentYearNum = comparison.referenceMonthKey.slice(0, 4);
  const previousYearNum = comparison.previousYearMonthKey.slice(0, 4);

  const hasAnyData = monthlySeries.some(
    (m) =>
      m.currentSalesSar !== 0 ||
      m.previousSalesSar !== 0 ||
      m.currentExpensesSar !== 0 ||
      m.previousExpensesSar !== 0
  );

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

  const renderGrowthInline = (
    pct: number | null,
    invertPolarity = false
  ) => {
    if (pct === null) {
      return (
        <span className="text-slate-400 dark:text-slate-500">
          جديد مقارنة بالعام السابق
        </span>
      );
    }
    const isPositive = pct > 0;
    const isZero = Math.abs(pct) < 0.05;
    const isGood = invertPolarity ? !isPositive : isPositive;
    const toneClass = isZero
      ? 'text-slate-500 dark:text-slate-400'
      : isGood
      ? 'text-emerald-700 dark:text-emerald-400'
      : 'text-red-700 dark:text-red-400';

    return (
      <span className={`inline-flex items-center gap-0.5 font-semibold ${toneClass}`}>
        {isZero ? (
          <Minus className="w-3 h-3" />
        ) : isPositive ? (
          <ArrowUpRight className="w-3.5 h-3.5" />
        ) : (
          <ArrowDownRight className="w-3.5 h-3.5" />
        )}
        <bdi dir="ltr">{`${pct > 0 ? '+' : ''}${pct.toFixed(1)}%`}</bdi>
      </span>
    );
  };

  // --- Chart 1: Current Month vs Same Month Prior Year (Grouped Pillars) ---
  const pillars: Array<{
    key: PillarKey;
    label: string;
    shortLabel: string;
    currentVal: number;
    previousVal: number;
    growthPct: number | null;
    invertColor?: boolean;
  }> = [
    {
      key: 'sales',
      label: 'المبيعات والإيرادات',
      shortLabel: 'المبيعات',
      currentVal: currentMonthSummary.sales.currentSar,
      previousVal: currentMonthSummary.sales.previousYearSar,
      growthPct: currentMonthSummary.sales.growthPct,
    },
    {
      key: 'expenses',
      label: 'المصروفات والمشتريات',
      shortLabel: 'المصروفات',
      currentVal: currentMonthSummary.expenses.currentSar,
      previousVal: currentMonthSummary.expenses.previousYearSar,
      growthPct: currentMonthSummary.expenses.growthPct,
      invertColor: true,
    },
    {
      key: 'netProfit',
      label: 'صافي الربح التشغيلي',
      shortLabel: 'صافي الربح',
      currentVal: currentMonthSummary.netProfit.currentSar,
      previousVal: currentMonthSummary.netProfit.previousYearSar,
      growthPct: currentMonthSummary.netProfit.growthPct,
    },
  ];

  const c1W = 460;
  const c1H = 240;
  const c1PadTop = 26;
  const c1PadBottom = 36;
  const c1PadLeft = 14;
  const c1PadRight = 64;
  const c1PlotW = c1W - c1PadLeft - c1PadRight;
  const c1PlotH = c1H - c1PadTop - c1PadBottom;

  const c1Values = [
    0,
    ...pillars.flatMap((p) => [p.currentVal, p.previousVal]),
  ];
  const c1Max = Math.max(...c1Values, 500) * 1.18;
  const c1Min = Math.min(...c1Values, 0) < 0 ? Math.min(...c1Values, 0) * 1.2 : 0;
  const c1Range = Math.max(1, c1Max - c1Min);
  const c1ValToY = (v: number) =>
    round2(c1PadTop + ((c1Max - v) / c1Range) * c1PlotH);
  const c1ZeroY = c1ValToY(0);
  const c1SlotW = c1PlotW / pillars.length;
  const c1BarW = 28;

  // RTL pillar positioning: Sales on right, Expenses center, Net Profit left
  const pillarGeometry = pillars.map((pillar, idx) => {
    const rtlIdx = pillars.length - 1 - idx;
    const cx = round2(c1PadLeft + rtlIdx * c1SlotW + c1SlotW / 2);
    const currY = c1ValToY(pillar.currentVal);
    const prevY = c1ValToY(pillar.previousVal);
    return {
      ...pillar,
      cx,
      currTopY: Math.min(currY, c1ZeroY),
      currH: Math.max(3, Math.abs(c1ZeroY - currY)),
      prevTopY: Math.min(prevY, c1ZeroY),
      prevH: Math.max(3, Math.abs(c1ZeroY - prevY)),
    };
  });

  const inspectedPillar =
    (hoveredPillar && pillars.find((p) => p.key === hoveredPillar)) ||
    pillars[0];

  // --- Chart 2: Multi-Month YoY Comparison (3 / 6 / 12 months) ---
  const getMetricPair = (pt: YoYMonthPoint) => {
    if (trendMetric === 'expenses') {
      return {
        currentVal: pt.currentExpensesSar,
        previousVal: pt.previousExpensesSar,
        growthPct: pt.expensesGrowthPct,
      };
    }
    if (trendMetric === 'netProfit') {
      return {
        currentVal: pt.currentNetProfitSar,
        previousVal: pt.previousNetProfitSar,
        growthPct: pt.profitGrowthPct,
      };
    }
    return {
      currentVal: pt.currentSalesSar,
      previousVal: pt.previousSalesSar,
      growthPct: pt.salesGrowthPct,
    };
  };

  const c2W = 620;
  const c2H = 240;
  const c2PadTop = 26;
  const c2PadBottom = 36;
  const c2PadLeft = 14;
  const c2PadRight = 68;
  const c2PlotW = c2W - c2PadLeft - c2PadRight;
  const c2PlotH = c2H - c2PadTop - c2PadBottom;

  const c2Values = [
    0,
    ...monthlySeries.flatMap((m) => {
      const pair = getMetricPair(m);
      return [pair.currentVal, pair.previousVal];
    }),
  ];
  const c2Max = Math.max(...c2Values, 500) * 1.15;
  const c2Min = Math.min(...c2Values, 0) < 0 ? Math.min(...c2Values, 0) * 1.18 : 0;
  const c2Range = Math.max(1, c2Max - c2Min);
  const c2ValToY = (v: number) =>
    round2(c2PadTop + ((c2Max - v) / c2Range) * c2PlotH);
  const c2ZeroY = c2ValToY(0);
  const c2SlotW = c2PlotW / Math.max(1, monthlySeries.length);
  const c2BarW = Math.min(18, Math.max(7, c2SlotW * 0.25));

  const seriesPoints = monthlySeries.map((pt, idx) => {
    const rtlIdx = monthlySeries.length - 1 - idx;
    const cx = round2(c2PadLeft + rtlIdx * c2SlotW + c2SlotW / 2);
    const pair = getMetricPair(pt);
    const currY = c2ValToY(pair.currentVal);
    const prevY = c2ValToY(pair.previousVal);
    return {
      pt,
      idx,
      cx,
      ...pair,
      currY,
      prevY,
      currTopY: Math.min(currY, c2ZeroY),
      currH: Math.max(3, Math.abs(c2ZeroY - currY)),
      prevTopY: Math.min(prevY, c2ZeroY),
      prevH: Math.max(3, Math.abs(c2ZeroY - prevY)),
    };
  });

  const inspectedMonth =
    hoveredMonthIdx !== null
      ? seriesPoints[hoveredMonthIdx]
      : seriesPoints[seriesPoints.length - 1];

  const trendMetricLabel =
    trendMetric === 'sales'
      ? 'المبيعات والإيرادات'
      : trendMetric === 'expenses'
      ? 'المصروفات والمشتريات'
      : 'صافي الربح التشغيلي';

  const currentBarFill = (val: number) => {
    if (val < 0) return isDark ? '#f87171' : '#dc2626';
    if (trendMetric === 'expenses') return isDark ? '#cbd5e1' : '#0f172a';
    return isDark ? '#10b981' : '#047857';
  };

  return (
    <section
      aria-label="مقارنة الأداء المالي بالعام السابق"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
    >
      {/* Header */}
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-2.5">
          <BarChart3 className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              02. مقارنة الأداء المالي بالعام السابق (Year-over-Year)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              مقارنة أداء {comparison.referenceMonthLabelAr} مع{' '}
              {comparison.previousYearMonthLabelAr} واتجاه آخر{' '}
              {periodSummary.monthsCount === 12
                ? '12 شهراً'
                : `${periodSummary.monthsCount} أشهر`}{' '}
              على أساس سنوي (بدون ضريبة القيمة المضافة).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto">
          <div
            role="group"
            aria-label="نطاق المقارنة السنوية بالأشهر"
            className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg"
          >
            {([3, 6, 12] as const).map((cnt) => (
              <button
                key={cnt}
                type="button"
                onClick={() => {
                  setMonthsCount(cnt);
                  setHoveredMonthIdx(null);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  monthsCount === cnt
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {cnt === 12 ? '12 شهراً' : `${cnt} أشهر`}
              </button>
            ))}
          </div>

          <ExportPdfButton
            label="تصدير PDF"
            variant="soft"
            getSpec={() => buildYoYComparisonPdfReport(snapshot, comparison)}
            onExportPdf={onExportPdf}
          />
        </div>
      </div>

      {!hasAnyData ? (
        <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
          لا توجد فواتير مبيعات أو مصروفات مسجلة للمقارنة السنوية بعد؛ ستظهر الرسوم
          البيانية تلقائياً بمجرد تسجيل أول فاتورة.
        </div>
      ) : (
        <div className="p-5 space-y-5">
          {/* 4-Card YoY Summary KPI Strip */}
          <div
            aria-label="ملخص مؤشرات الشهر الحالي مقابل العام السابق"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
          >
            <div className="p-3.5 bg-slate-50 dark:bg-slate-800/50 rounded-lg border border-slate-200/80 dark:border-slate-700">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                مبيعات {comparison.referenceMonthLabelAr}
              </div>
              <div className="text-lg font-bold text-emerald-700 dark:text-emerald-400 tabular-nums mt-1 whitespace-nowrap">
                {formatSar(currentMonthSummary.sales.currentSar)}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap items-center gap-1.5 tabular-nums">
                <span>
                  {previousYearNum}: {formatSar(currentMonthSummary.sales.previousYearSar)}
                </span>
                <span aria-hidden="true">·</span>
                {renderGrowthInline(currentMonthSummary.sales.growthPct)}
              </div>
            </div>

            <div className="p-3.5 bg-slate-50 dark:bg-slate-800/50 rounded-lg border border-slate-200/80 dark:border-slate-700">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                المصروفات والمشتريات ({comparison.referenceMonthLabelAr})
              </div>
              <div className="text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1 whitespace-nowrap">
                {formatSar(currentMonthSummary.expenses.currentSar)}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap items-center gap-1.5 tabular-nums">
                <span>
                  {previousYearNum}: {formatSar(currentMonthSummary.expenses.previousYearSar)}
                </span>
                <span aria-hidden="true">·</span>
                {renderGrowthInline(
                  currentMonthSummary.expenses.growthPct,
                  true
                )}
              </div>
            </div>

            <div className="p-3.5 bg-slate-50 dark:bg-slate-800/50 rounded-lg border border-slate-200/80 dark:border-slate-700">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                صافي الربح التشغيلي
              </div>
              <div
                className={`text-lg font-bold tabular-nums mt-1 whitespace-nowrap ${
                  currentMonthSummary.netProfit.currentSar >= 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-red-700 dark:text-red-400'
                }`}
              >
                {renderSignedSar(currentMonthSummary.netProfit.currentSar, true)}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap items-center gap-1.5 tabular-nums">
                <span>
                  {previousYearNum}:{' '}
                  {renderSignedSar(currentMonthSummary.netProfit.previousYearSar)}
                </span>
                <span aria-hidden="true">·</span>
                {renderGrowthInline(currentMonthSummary.netProfit.growthPct)}
              </div>
            </div>

            <div className="p-3.5 bg-slate-50 dark:bg-slate-800/50 rounded-lg border border-slate-200/80 dark:border-slate-700">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                هامش الربح الصافي
              </div>
              <div
                className={`text-lg font-bold tabular-nums mt-1 whitespace-nowrap ${
                  currentMonthSummary.currentMarginPct >= 0
                    ? 'text-slate-900 dark:text-slate-100'
                    : 'text-red-700 dark:text-red-400'
                }`}
              >
                <bdi dir="ltr">
                  {currentMonthSummary.currentMarginPct.toFixed(1)}%
                </bdi>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap items-center gap-1.5 tabular-nums">
                <span>
                  {previousYearNum}:{' '}
                  <bdi dir="ltr">
                    {currentMonthSummary.previousMarginPct.toFixed(1)}%
                  </bdi>
                </span>
                <span aria-hidden="true">·</span>
                <span
                  className={
                    currentMonthSummary.marginDeltaPctPoints >= 0
                      ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                      : 'text-red-700 dark:text-red-400 font-semibold'
                  }
                >
                  <bdi dir="ltr">
                    {currentMonthSummary.marginDeltaPctPoints > 0 ? '+' : ''}
                    {currentMonthSummary.marginDeltaPctPoints.toFixed(1)}
                  </bdi>{' '}
                  نقطة
                </span>
              </div>
            </div>
          </div>

          {/* Two Interactive YoY Charts */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            {/* Chart 1: Current Month vs Same Month Prior Year */}
            <div className="xl:col-span-5 border border-slate-200 dark:border-slate-800 rounded-xl p-4 bg-slate-50/40 dark:bg-slate-800/30 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    الشهر الحالي مقابل نفس الشهر ({previousYearNum})
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                    {inspectedPillar.label}:{' '}
                    {renderSignedSar(inspectedPillar.currentVal)} مقابل{' '}
                    {renderSignedSar(inspectedPillar.previousVal)}
                  </p>
                </div>

                <div className="flex items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-emerald-700 dark:bg-emerald-500 inline-block" />
                    <span>{currentYearNum}</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-slate-300 dark:bg-slate-600 inline-block" />
                    <span>{previousYearNum}</span>
                  </span>
                </div>
              </div>

              <div className="overflow-x-auto">
                <svg
                  viewBox={`0 0 ${c1W} ${c1H}`}
                  className="w-full min-w-[360px] h-60 select-none"
                  role="img"
                  aria-label={`مخطط مقارنة ${comparison.referenceMonthLabelAr} مع ${comparison.previousYearMonthLabelAr}`}
                >
                  {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                    const val = c1Min + (c1Max - c1Min) * t;
                    const y = c1ValToY(val);
                    const isZero = Math.abs(val) < 1;
                    return (
                      <g key={t}>
                        <line
                          x1={c1PadLeft}
                          x2={c1W - c1PadRight}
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
                          x={c1W - 8}
                          y={y + 4}
                          fontSize="10"
                          fill={isDark ? '#94a3b8' : '#64748b'}
                          textAnchor="end"
                          direction="ltr"
                          style={{ unicodeBidi: 'bidi-override' }}
                          className="font-mono"
                        >
                          {Math.round(val).toLocaleString('en-US')}
                        </text>
                      </g>
                    );
                  })}

                  {c1Min < 0 && (
                    <line
                      x1={c1PadLeft}
                      x2={c1W - c1PadRight}
                      y1={c1ZeroY}
                      y2={c1ZeroY}
                      stroke={isDark ? '#94a3b8' : '#64748b'}
                      strokeWidth="1.2"
                    />
                  )}

                  {pillarGeometry.map((p) => {
                    const isActive = hoveredPillar === p.key;
                    const currColor =
                      p.currentVal < 0
                        ? isDark
                          ? '#f87171'
                          : '#dc2626'
                        : p.key === 'expenses'
                        ? isDark
                          ? '#cbd5e1'
                          : '#0f172a'
                        : isDark
                        ? '#10b981'
                        : '#047857';
                    const growthLabel =
                      p.growthPct === null
                        ? 'جديد'
                        : `${p.growthPct > 0 ? '+' : ''}${p.growthPct.toFixed(0)}%`;
                    const growthFill =
                      p.growthPct === null
                        ? isDark
                          ? '#94a3b8'
                          : '#64748b'
                        : p.invertColor
                        ? p.growthPct <= 0
                          ? isDark
                            ? '#34d399'
                            : '#047857'
                          : isDark
                          ? '#fbbf24'
                          : '#b45309'
                        : p.growthPct >= 0
                        ? isDark
                          ? '#34d399'
                          : '#047857'
                        : isDark
                        ? '#f87171'
                        : '#dc2626';

                    return (
                      <g
                        key={p.key}
                        onMouseEnter={() => setHoveredPillar(p.key)}
                        onMouseLeave={() => setHoveredPillar(null)}
                        className="cursor-pointer"
                      >
                        {isActive && (
                          <rect
                            x={p.cx - c1SlotW * 0.42}
                            y={c1PadTop}
                            width={c1SlotW * 0.84}
                            height={c1PlotH}
                            rx="6"
                            fill={isDark ? '#334155' : '#e2e8f0'}
                            fillOpacity="0.45"
                          />
                        )}
                        {/* Prior Year Bar (left of slot) */}
                        <rect
                          x={p.cx - c1BarW - 3}
                          y={p.prevTopY}
                          width={c1BarW}
                          height={p.prevH}
                          rx="4"
                          fill={isDark ? '#475569' : '#cbd5e1'}
                        />
                        {/* Current Year Bar (right of slot) */}
                        <rect
                          x={p.cx + 3}
                          y={p.currTopY}
                          width={c1BarW}
                          height={p.currH}
                          rx="4"
                          fill={currColor}
                        />
                        {/* YoY Delta Annotation above bar pair */}
                        <text
                          x={p.cx}
                          y={
                            Math.min(p.currTopY, p.prevTopY) - 7 > c1PadTop - 10
                              ? Math.min(p.currTopY, p.prevTopY) - 7
                              : c1PadTop - 6
                          }
                          fontSize="10"
                          fontWeight="600"
                          fill={growthFill}
                          textAnchor="middle"
                          direction="ltr"
                          style={{ unicodeBidi: 'bidi-override' }}
                          className="font-mono"
                        >
                          {growthLabel}
                        </text>
                        {/* X-axis label */}
                        <text
                          x={p.cx}
                          y={c1H - 12}
                          fontSize="11"
                          fill={isDark ? '#cbd5e1' : '#334155'}
                          textAnchor="middle"
                        >
                          {p.shortLabel}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            </div>

            {/* Chart 2: Trailing Multi-Month YoY Comparison */}
            <div className="xl:col-span-7 border border-slate-200 dark:border-slate-800 rounded-xl p-4 bg-slate-50/40 dark:bg-slate-800/30 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-3">
                  <div
                    role="group"
                    aria-label="اختيار مؤشر المقارنة الشهرية"
                    className="inline-flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg self-start"
                  >
                    {(
                      [
                        ['sales', 'المبيعات'],
                        ['expenses', 'المصروفات'],
                        ['netProfit', 'صافي الربح'],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setTrendMetric(key)}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                          trendMetric === key
                            ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2.5 text-[11px] text-slate-600 dark:text-slate-300">
                    <span className="inline-flex items-center gap-1">
                      <span
                        className="w-2.5 h-2.5 rounded-xs inline-block"
                        style={{
                          backgroundColor:
                            trendMetric === 'expenses'
                              ? isDark
                                ? '#cbd5e1'
                                : '#0f172a'
                              : isDark
                              ? '#10b981'
                              : '#047857',
                        }}
                      />
                      <span>{currentYearNum}</span>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2.5 h-2.5 rounded-xs bg-slate-300 dark:bg-slate-600 inline-block" />
                      <span>{previousYearNum}</span>
                    </span>
                  </div>
                </div>

                {inspectedMonth && (
                  <div className="text-[11px] text-slate-700 dark:text-slate-300 tabular-nums flex flex-wrap items-center gap-1.5">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {inspectedMonth.pt.monthShortAr} ({trendMetricLabel})
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {currentYearNum}:{' '}
                      {renderSignedSar(inspectedMonth.currentVal)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {previousYearNum}:{' '}
                      {renderSignedSar(inspectedMonth.previousVal)}
                    </span>
                    <span aria-hidden="true">·</span>
                    {renderGrowthInline(
                      inspectedMonth.growthPct,
                      trendMetric === 'expenses'
                    )}
                  </div>
                )}
              </div>

              <div className="overflow-x-auto">
                <svg
                  viewBox={`0 0 ${c2W} ${c2H}`}
                  className="w-full min-w-[480px] h-60 select-none"
                  role="img"
                  aria-label={`مخطط الاتجاه السنوي لمؤشر ${trendMetricLabel} خلال ${monthsCount} أشهر`}
                >
                  {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                    const val = c2Min + (c2Max - c2Min) * t;
                    const y = c2ValToY(val);
                    const isZero = Math.abs(val) < 1;
                    return (
                      <g key={t}>
                        <line
                          x1={c2PadLeft}
                          x2={c2W - c2PadRight}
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
                          x={c2W - 8}
                          y={y + 4}
                          fontSize="10"
                          fill={isDark ? '#94a3b8' : '#64748b'}
                          textAnchor="end"
                          direction="ltr"
                          style={{ unicodeBidi: 'bidi-override' }}
                          className="font-mono"
                        >
                          {Math.round(val).toLocaleString('en-US')}
                        </text>
                      </g>
                    );
                  })}

                  {c2Min < 0 && (
                    <line
                      x1={c2PadLeft}
                      x2={c2W - c2PadRight}
                      y1={c2ZeroY}
                      y2={c2ZeroY}
                      stroke={isDark ? '#94a3b8' : '#64748b'}
                      strokeWidth="1.2"
                    />
                  )}

                  {seriesPoints.map((sp) => {
                    const isHovered = hoveredMonthIdx === sp.idx;
                    return (
                      <g
                        key={sp.pt.currentMonthKey}
                        onMouseEnter={() => setHoveredMonthIdx(sp.idx)}
                        onMouseLeave={() => setHoveredMonthIdx(null)}
                        className="cursor-pointer"
                      >
                        {isHovered && (
                          <rect
                            x={sp.cx - c2SlotW * 0.42}
                            y={c2PadTop}
                            width={c2SlotW * 0.84}
                            height={c2PlotH}
                            rx="6"
                            fill={isDark ? '#334155' : '#e2e8f0'}
                            fillOpacity="0.45"
                          />
                        )}
                        {/* Prior Year Bar (left of slot) */}
                        <rect
                          x={sp.cx - c2BarW - 2}
                          y={sp.prevTopY}
                          width={c2BarW}
                          height={sp.prevH}
                          rx="3"
                          fill={isDark ? '#475569' : '#cbd5e1'}
                        />
                        {/* Current Year Bar (right of slot) */}
                        <rect
                          x={sp.cx + 2}
                          y={sp.currTopY}
                          width={c2BarW}
                          height={sp.currH}
                          rx="3"
                          fill={currentBarFill(sp.currentVal)}
                        />
                        <text
                          x={sp.cx}
                          y={c2H - 12}
                          fontSize="10"
                          fill={
                            sp.idx === seriesPoints.length - 1
                              ? isDark
                                ? '#f8fafc'
                                : '#0f172a'
                              : isDark
                              ? '#94a3b8'
                              : '#475569'
                          }
                          fontWeight={
                            sp.idx === seriesPoints.length - 1 ? '700' : '400'
                          }
                          textAnchor="middle"
                        >
                          {sp.pt.monthShortAr}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            </div>
          </div>

          {/* Monthly YoY Comparison Table */}
          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
            <table className="w-full min-w-[760px] text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">الشهر</th>
                  <th className="py-3 px-3 whitespace-nowrap">
                    مبيعات {currentYearNum}
                  </th>
                  <th className="py-3 px-3 whitespace-nowrap">
                    مبيعات {previousYearNum}
                  </th>
                  <th className="py-3 px-3 whitespace-nowrap">نمو المبيعات</th>
                  <th className="py-3 px-3 whitespace-nowrap">
                    مصروفات {currentYearNum}
                  </th>
                  <th className="py-3 px-3 whitespace-nowrap">
                    مصروفات {previousYearNum}
                  </th>
                  <th className="py-3 px-3 whitespace-nowrap">
                    صافي الربح ({currentYearNum})
                  </th>
                  <th className="py-3 px-4 whitespace-nowrap">
                    صافي الربح ({previousYearNum})
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs lg:text-sm">
                {[...monthlySeries].reverse().map((m, revIdx) => {
                  const origIdx = monthlySeries.length - 1 - revIdx;
                  const isCurrentRef =
                    m.currentMonthKey === comparison.referenceMonthKey;
                  return (
                    <tr
                      key={m.currentMonthKey}
                      onMouseEnter={() => setHoveredMonthIdx(origIdx)}
                      onMouseLeave={() => setHoveredMonthIdx(null)}
                      className={
                        isCurrentRef
                          ? 'bg-emerald-50/40 dark:bg-emerald-950/25 font-medium'
                          : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                      }
                    >
                      <td className="py-3 px-4 text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        <span>{m.monthLabelAr}</span>
                        {isCurrentRef && (
                          <span className="text-[11px] text-emerald-700 dark:text-emerald-400 mr-1.5">
                            (الشهر الحالي)
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 tabular-nums whitespace-nowrap text-slate-900 dark:text-slate-100">
                        {formatSar(m.currentSalesSar)}
                      </td>
                      <td className="py-3 px-3 tabular-nums whitespace-nowrap text-slate-500 dark:text-slate-400">
                        {formatSar(m.previousSalesSar)}
                      </td>
                      <td className="py-3 px-3 tabular-nums whitespace-nowrap">
                        {renderGrowthInline(m.salesGrowthPct)}
                      </td>
                      <td className="py-3 px-3 tabular-nums whitespace-nowrap text-slate-900 dark:text-slate-100">
                        {formatSar(m.currentExpensesSar)}
                      </td>
                      <td className="py-3 px-3 tabular-nums whitespace-nowrap text-slate-500 dark:text-slate-400">
                        {formatSar(m.previousExpensesSar)}
                      </td>
                      <td
                        className={`py-3 px-3 tabular-nums font-semibold whitespace-nowrap ${
                          m.currentNetProfitSar >= 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {renderSignedSar(m.currentNetProfitSar, true)}
                      </td>
                      <td className="py-3 px-4 tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-400">
                        {renderSignedSar(m.previousNetProfitSar)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
