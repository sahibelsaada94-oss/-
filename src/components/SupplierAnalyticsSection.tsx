import { useEffect, useMemo, useState } from 'react';
import { ArrowUpLeft, Award, Filter, PieChart, RotateCcw } from 'lucide-react';
import {
  buildAnalyticsFilterOptions,
  computeQuarterlySupplierAnalysis,
} from '../lib/ledgerEngine';
import type { LedgerSnapshot } from '../types/ledger';
import { formatSar } from '../utils/formatters';

interface SupplierAnalyticsSectionProps {
  snapshot: LedgerSnapshot;
  isDark?: boolean;
  selectedDepartmentId?: string;
  selectedSupplierId?: string;
  onChangeDepartment?: (departmentId: string) => void;
  onChangeSupplier?: (supplierId: string) => void;
  onResetFilters?: () => void;
  onOpenSupplier?: (supplierId: string) => void;
}

export function SupplierAnalyticsSection({
  snapshot,
  isDark = false,
  selectedDepartmentId,
  selectedSupplierId,
  onChangeDepartment,
  onChangeSupplier,
  onResetFilters,
  onOpenSupplier,
}: SupplierAnalyticsSectionProps) {
  const [internalDeptId, setInternalDeptId] = useState<string>('all');
  const [internalSupplierId, setInternalSupplierId] = useState<string>('all');

  useEffect(() => {
    setInternalDeptId('all');
    setInternalSupplierId('all');
  }, [snapshot.organization.id]);

  const activeDepartmentId = selectedDepartmentId ?? internalDeptId;
  const activeSupplierId = selectedSupplierId ?? internalSupplierId;

  const filterOptions = useMemo(
    () =>
      buildAnalyticsFilterOptions({
        org: snapshot.organization,
        invoices: snapshot.invoices,
        invoiceItems: snapshot.invoiceItems,
        parties: snapshot.parties,
      }),
    [
      snapshot.organization,
      snapshot.invoices,
      snapshot.invoiceItems,
      snapshot.parties,
    ]
  );

  const visibleSuppliers = useMemo(() => {
    if (activeDepartmentId === 'all') return filterOptions.suppliers;
    return filterOptions.suppliers.filter((s) =>
      s.departmentIds.includes(activeDepartmentId)
    );
  }, [filterOptions.suppliers, activeDepartmentId]);

  const handleDepartmentSelect = (nextDeptId: string) => {
    if (onChangeDepartment) {
      onChangeDepartment(nextDeptId);
    } else {
      setInternalDeptId(nextDeptId);
      if (
        nextDeptId !== 'all' &&
        internalSupplierId !== 'all' &&
        !filterOptions.suppliers.some(
          (s) =>
            s.supplierId === internalSupplierId &&
            s.departmentIds.includes(nextDeptId)
        )
      ) {
        setInternalSupplierId('all');
      }
    }
  };

  const handleSupplierSelect = (nextSupId: string) => {
    if (onChangeSupplier) {
      onChangeSupplier(nextSupId);
    } else {
      setInternalSupplierId(nextSupId);
    }
  };

  const handleReset = () => {
    if (onResetFilters) {
      onResetFilters();
    } else {
      setInternalDeptId('all');
      setInternalSupplierId('all');
    }
  };

  const analysis = useMemo(
    () =>
      computeQuarterlySupplierAnalysis({
        org: snapshot.organization,
        invoices: snapshot.invoices,
        invoiceItems: snapshot.invoiceItems,
        parties: snapshot.parties,
        departmentId: activeDepartmentId,
        supplierId: activeSupplierId,
      }),
    [
      snapshot.organization,
      snapshot.invoices,
      snapshot.invoiceItems,
      snapshot.parties,
      activeDepartmentId,
      activeSupplierId,
    ]
  );

  const [hoveredSupplierId, setHoveredSupplierId] = useState<string | null>(null);

  const inspected =
    (hoveredSupplierId &&
      analysis.distribution.find((s) => s.supplierId === hoveredSupplierId)) ||
    analysis.top5Suppliers[0] ||
    null;

  // Donut Ring SVG geometry (circumference = 2 * pi * r)
  const radius = 64;
  const circumference = 2 * Math.PI * radius;

  const segments = useMemo(() => {
    let offsetPct = 0;
    return analysis.distribution.map((item) => {
      const length = (item.sharePct / 100) * circumference;
      const dashOffset = -((offsetPct / 100) * circumference);
      offsetPct += item.sharePct;
      return {
        ...item,
        strokeColor: isDark ? item.colorDark : item.colorLight,
        strokeDasharray: `${Math.max(1.5, length)} ${circumference}`,
        strokeDashoffset: dashOffset,
      };
    });
  }, [analysis.distribution, circumference, isDark]);

  const hasActiveFilter =
    activeDepartmentId !== 'all' || activeSupplierId !== 'all';

  return (
    <section
      aria-label="تحليل الموردين وأعلى 5 موردين استهلاكاً للميزانية"
      data-testid="supplier-analytics-section"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
    >
      {/* Header */}
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <PieChart className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              تحليل الموردين وتوزيع المشتريات ({analysis.quarterLabelAr})
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              توزيع المشتريات بين موردي المنشأة وتحديد أكثر 5 موردين استهلاكاً للميزانية خلال الربع الحالي.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
          <div className="px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">
            إجمالي مشتريات الربع:{' '}
            <strong className="text-slate-900 dark:text-slate-100">
              {formatSar(analysis.totalQuarterPurchasesSar)}
            </strong>
          </div>
          {analysis.totalQuarterlyBudgetSar > 0 && (
            <div className="px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300">
              استهلاك ميزانية الربع:{' '}
              <strong>{analysis.totalBudgetConsumptionPct.toFixed(1)}%</strong>
            </div>
          )}
        </div>
      </div>

      {/* Interactive Filter Strip inside Supplier Analysis */}
      <div
        data-testid="supplier-analytics-filter-bar"
        className="px-5 py-3 bg-slate-50/70 dark:bg-slate-800/40 border-b border-slate-200 dark:border-slate-800 space-y-2.5"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
              <Filter className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
              <span>تصفية تحليل الموردين:</span>
            </span>

            <div className="flex items-center gap-1.5">
              <label
                htmlFor="supplier-analytics-department-select"
                className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap"
              >
                القسم:
              </label>
              <select
                id="supplier-analytics-department-select"
                value={activeDepartmentId}
                onChange={(e) => handleDepartmentSelect(e.target.value)}
                className="max-w-[210px] truncate px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg text-slate-800 dark:text-slate-100"
              >
                <option value="all">جميع الأقسام</option>
                {filterOptions.departments.map((dept) => (
                  <option key={dept.id} value={dept.id}>
                    {dept.name} ({dept.invoiceCount})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <label
                htmlFor="supplier-analytics-supplier-select"
                className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap"
              >
                المورد:
              </label>
              <select
                id="supplier-analytics-supplier-select"
                value={activeSupplierId}
                onChange={(e) => handleSupplierSelect(e.target.value)}
                className="max-w-[210px] truncate px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg text-slate-800 dark:text-slate-100"
              >
                <option value="all">
                  جميع الموردين ({visibleSuppliers.length})
                </option>
                {visibleSuppliers.map((sup) => (
                  <option key={sup.supplierId} value={sup.supplierId}>
                    {sup.name} ({sup.invoiceCount})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {hasActiveFilter && (
              <>
                <span className="px-2 py-0.5 text-[11px] font-medium rounded-md bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                  النطاق: {analysis.appliedFilter?.departmentName} ·{' '}
                  {analysis.appliedFilter?.supplierName}
                </span>
                <button
                  type="button"
                  onClick={handleReset}
                  className="px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg inline-flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>إعادة ضبط</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Quick Interactive Department Filter Menu */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => handleDepartmentSelect('all')}
            className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors ${
              activeDepartmentId === 'all'
                ? 'bg-emerald-700 text-white border-emerald-700 dark:bg-emerald-600 dark:border-emerald-600'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            كل الأقسام
          </button>
          {filterOptions.departments
            .filter((d) => d.sourceType !== 'gateway_fees')
            .map((dept) => {
              const selected = activeDepartmentId === dept.id;
              return (
                <button
                  key={dept.id}
                  type="button"
                  onClick={() =>
                    handleDepartmentSelect(selected ? 'all' : dept.id)
                  }
                  className={`px-2.5 py-1 text-[11px] font-medium rounded-md border transition-colors ${
                    selected
                      ? 'bg-emerald-700 text-white border-emerald-700 dark:bg-emerald-600 dark:border-emerald-600'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {dept.name}
                </button>
              );
            })}
        </div>
      </div>

      {analysis.distribution.length === 0 ? (
        <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400 space-y-2">
          <div>
            {hasActiveFilter
              ? 'لا توجد مشتريات مطابقة للقسم أو المورد المحدد خلال الربع الحالي.'
              : 'لا توجد مشتريات مسجلة خلال الربع الحالي لعرض توزيع الموردين.'}
          </div>
          {hasActiveFilter && (
            <button
              type="button"
              onClick={handleReset}
              className="px-3 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-lg"
            >
              عرض جميع الأقسام والموردين
            </button>
          )}
        </div>
      ) : (
        <div className="p-5 grid grid-cols-1 xl:grid-cols-12 gap-6 items-center">
          {/* Interactive SVG Donut Distribution Chart */}
          <div className="xl:col-span-5 border border-slate-200 dark:border-slate-800 rounded-xl p-4 bg-slate-50/40 dark:bg-slate-800/30 flex flex-col sm:flex-row xl:flex-col items-center gap-5">
            <div className="relative w-48 h-48 shrink-0">
              <svg
                viewBox="0 0 180 180"
                className="w-full h-full -rotate-90"
                role="img"
                aria-label="رسم بياني لتوزيع المشتريات بين الموردين"
              >
                <circle
                  cx="90"
                  cy="90"
                  r={radius}
                  fill="none"
                  stroke={isDark ? '#1e293b' : '#e2e8f0'}
                  strokeWidth="24"
                />
                {segments.map((seg) => {
                  const isActive =
                    hoveredSupplierId === seg.supplierId ||
                    (!hoveredSupplierId && inspected?.supplierId === seg.supplierId);
                  return (
                    <circle
                      key={seg.supplierId}
                      cx="90"
                      cy="90"
                      r={radius}
                      fill="none"
                      stroke={seg.strokeColor}
                      strokeWidth={isActive ? 28 : 24}
                      strokeDasharray={seg.strokeDasharray}
                      strokeDashoffset={seg.strokeDashoffset}
                      onMouseEnter={() => setHoveredSupplierId(seg.supplierId)}
                      onMouseLeave={() => setHoveredSupplierId(null)}
                      className="cursor-pointer transition-all duration-200"
                    />
                  );
                })}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-12 pointer-events-none">
                <span className="text-[10px] leading-tight text-slate-500 dark:text-slate-400 truncate max-w-[92px]">
                  {inspected ? inspected.name : 'إجمالي الربع'}
                </span>
                <span className="text-base font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5 leading-none">
                  {inspected
                    ? `${inspected.sharePct.toFixed(1)}%`
                    : `${analysis.supplierCount} موردين`}
                </span>
                {inspected && (
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5 truncate max-w-[92px]">
                    {formatSar(inspected.totalSpendSar)}
                  </span>
                )}
              </div>
            </div>

            <div className="w-full space-y-2">
              {segments.map((seg) => (
                <button
                  key={seg.supplierId}
                  type="button"
                  onMouseEnter={() => setHoveredSupplierId(seg.supplierId)}
                  onMouseLeave={() => setHoveredSupplierId(null)}
                  onClick={() => onOpenSupplier?.(seg.supplierId)}
                  className="w-full flex items-center justify-between gap-2 text-xs px-2.5 py-1.5 rounded-lg hover:bg-white dark:hover:bg-slate-800 transition-colors text-right"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-xs shrink-0"
                      style={{ backgroundColor: seg.strokeColor }}
                    />
                    <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                      {seg.name}
                    </span>
                  </span>
                  <span className="tabular-nums text-slate-600 dark:text-slate-300 shrink-0">
                    {seg.sharePct.toFixed(1)}%
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Top 5 Budget-Consuming Suppliers in Current Quarter */}
          <div className="xl:col-span-7 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Award className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  أكثر 5 موردين استهلاكاً للميزانية خلال الربع الحالي
                </h4>
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                عرض أعلى {analysis.top5Suppliers.length} من {analysis.supplierCount} موردين
              </span>
            </div>

            <div className="space-y-3">
              {analysis.top5Suppliers.map((sup) => {
                const barColor = isDark ? sup.colorDark : sup.colorLight;
                return (
                  <div
                    key={sup.supplierId}
                    data-testid="top-supplier-rank-card"
                    onMouseEnter={() => setHoveredSupplierId(sup.supplierId)}
                    onMouseLeave={() => setHoveredSupplierId(null)}
                    className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 hover:border-slate-300 dark:hover:border-slate-700 transition-colors space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-6 h-6 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-bold tabular-nums flex items-center justify-center shrink-0">
                          #{sup.rank}
                        </span>
                        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {sup.name}
                        </span>
                        {sup.varianceCount > 0 && (
                          <span className="px-2 py-0.5 text-[10px] font-medium rounded border bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800">
                            {sup.varianceCount} تباين أسعار
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-3 text-xs tabular-nums">
                        <strong className="text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {formatSar(sup.totalSpendSar)}
                        </strong>
                        {onOpenSupplier && (
                          <button
                            type="button"
                            onClick={() => onOpenSupplier(sup.supplierId)}
                            aria-label={`عرض سجل المورد ${sup.name}`}
                            className="text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-0.5 whitespace-nowrap"
                          >
                            <span>التفاصيل</span>
                            <ArrowUpLeft className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.min(100, Math.max(4, sup.sharePct))}%`,
                          backgroundColor: barColor,
                        }}
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      <span>
                        الحصة من مشتريات الربع:{' '}
                        <strong className="text-slate-800 dark:text-slate-200">
                          {sup.sharePct.toFixed(1)}%
                        </strong>{' '}
                        ({sup.invoiceCount} فواتير)
                      </span>
                      {analysis.totalQuarterlyBudgetSar > 0 && (
                        <span>
                          استهلاك الميزانية الربع سنوية:{' '}
                          <strong className="text-emerald-700 dark:text-emerald-400">
                            {sup.budgetConsumptionPct.toFixed(1)}%
                          </strong>
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
