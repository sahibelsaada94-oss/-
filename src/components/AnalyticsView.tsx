import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Landmark,
  PackageX,
  RotateCcw,
  SlidersHorizontal,
  TrendingDown,
} from 'lucide-react';
import {
  buildAnalyticsFilterOptions,
  computeFinancingReadiness,
  computeUnitEconomics,
  identifyDeadStock,
  resolvePurchaseInvoiceDepartmentIds,
  round2,
} from '../lib/ledgerEngine';
import {
  buildAnalyticsPdfReport,
  buildDeadStockPdfReport,
  buildFinancingReadinessPdfReport,
  buildUnitEconomicsPdfReport,
  type PdfReportSpec,
} from '../lib/reportBuilders';
import type {
  AuditAnomalyFinding,
  ExpenseBudgetCategory,
  LedgerSnapshot,
  UserRole,
} from '../types/ledger';
import { formatSar } from '../utils/formatters';
import { CashFlowSimulator } from './CashFlowSimulator';
import { ExpenseBudgetBurnSection } from './ExpenseBudgetBurnSection';
import { ExportPdfButton } from './ExportPdfButton';
import { FinancialAuditAssistant } from './FinancialAuditAssistant';
import { SupplierAnalyticsSection } from './SupplierAnalyticsSection';
import { YoYComparisonSection } from './YoYComparisonSection';

interface AnalyticsViewProps {
  snapshot: LedgerSnapshot;
  userRole?: UserRole;
  isDark?: boolean;
  onStartLiquidationInSales: (itemName: string, promoFloor: number) => void;
  onUpdateExpenseBudgets: (
    expenseBudgets: ExpenseBudgetCategory[]
  ) => Promise<void>;
  onOpenSupplier?: (supplierId: string) => void;
  onInspectAuditFinding?: (finding: AuditAnomalyFinding) => void;
  onSendProactiveAuditAlert?: (finding: AuditAnomalyFinding) => void;
  onExplainAuditFinding?: (finding: AuditAnomalyFinding) => void;
  onExportPdf: (spec: PdfReportSpec) => Promise<void>;
}

export function AnalyticsView({
  snapshot,
  userRole = 'owner',
  isDark = false,
  onStartLiquidationInSales,
  onUpdateExpenseBudgets,
  onOpenSupplier,
  onInspectAuditFinding,
  onSendProactiveAuditAlert,
  onExplainAuditFinding,
  onExportPdf,
}: AnalyticsViewProps) {
  const [selectedDepartmentId, setSelectedDepartmentId] = useState<string>('all');
  const [selectedSupplierId, setSelectedSupplierId] = useState<string>('all');

  useEffect(() => {
    setSelectedDepartmentId('all');
    setSelectedSupplierId('all');
  }, [snapshot.organization.id]);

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
    if (selectedDepartmentId === 'all') return filterOptions.suppliers;
    return filterOptions.suppliers.filter((s) =>
      s.departmentIds.includes(selectedDepartmentId)
    );
  }, [filterOptions.suppliers, selectedDepartmentId]);

  const handleChangeDepartment = (nextDeptId: string) => {
    setSelectedDepartmentId(nextDeptId);
    if (nextDeptId !== 'all' && selectedSupplierId !== 'all') {
      const sup = filterOptions.suppliers.find(
        (s) => s.supplierId === selectedSupplierId
      );
      if (!sup || !sup.departmentIds.includes(nextDeptId)) {
        setSelectedSupplierId('all');
      }
    }
  };

  const handleResetFilters = () => {
    setSelectedDepartmentId('all');
    setSelectedSupplierId('all');
  };

  const isFilterActive =
    selectedDepartmentId !== 'all' || selectedSupplierId !== 'all';

  const activeDepartment = filterOptions.departments.find(
    (d) => d.id === selectedDepartmentId
  );
  const activeSupplier = filterOptions.suppliers.find(
    (s) => s.supplierId === selectedSupplierId
  );

  const activeFilterLabel = useMemo(() => {
    const parts: string[] = [];
    if (activeDepartment) parts.push(`القسم: ${activeDepartment.name}`);
    if (activeSupplier) parts.push(`المورد: ${activeSupplier.name}`);
    return parts.length > 0 ? parts.join(' · ') : undefined;
  }, [activeDepartment, activeSupplier]);

  const matchingPurchaseInvoices = useMemo(() => {
    return snapshot.invoices.filter((inv) => {
      if (
        inv.orgId !== snapshot.organization.id ||
        inv.archivedAt ||
        inv.direction !== 'purchase' ||
        inv.status === 'disputed'
      ) {
        return false;
      }
      if (selectedDepartmentId !== 'all') {
        const depts = resolvePurchaseInvoiceDepartmentIds(
          snapshot.organization,
          inv,
          snapshot.invoiceItems
        );
        if (!depts.includes(selectedDepartmentId)) return false;
      }
      if (selectedSupplierId !== 'all') {
        const matchesSup =
          inv.partyId === selectedSupplierId ||
          inv.partyName.trim() === selectedSupplierId;
        if (!matchesSup) return false;
      }
      return true;
    });
  }, [
    snapshot.invoices,
    snapshot.organization,
    snapshot.invoiceItems,
    selectedDepartmentId,
    selectedSupplierId,
  ]);

  const matchingPurchaseTotalSar = useMemo(
    () =>
      round2(
        matchingPurchaseInvoices.reduce(
          (s, inv) => s + (inv.totalAmount ?? inv.subtotal ?? 0),
          0
        )
      ),
    [matchingPurchaseInvoices]
  );

  const scopedItems = useMemo(() => {
    if (!isFilterActive) return snapshot.items;

    const matchingInvIds = new Set(matchingPurchaseInvoices.map((i) => i.id));
    const matchedLineItems = snapshot.invoiceItems.filter((ii) =>
      matchingInvIds.has(ii.invoiceId)
    );
    const matchedItemIds = new Set(
      matchedLineItems.map((ii) => ii.itemId).filter(Boolean) as string[]
    );
    const matchedDescriptions = matchedLineItems.map((ii) =>
      ii.description.trim().toLowerCase()
    );

    const activeBudget =
      selectedDepartmentId !== 'all'
        ? (snapshot.organization.expenseBudgets || []).find(
            (b) => b.id === selectedDepartmentId
          )
        : undefined;
    const deptKeywords = activeBudget
      ? Array.from(
          new Set(
            [...(activeBudget.keywords || []), activeBudget.name]
              .map((k) => k.trim().toLowerCase())
              .filter((k) => k.length >= 2)
          )
        )
      : [];

    return snapshot.items.filter((item) => {
      if (matchedItemIds.has(item.id)) return true;
      const itemNorm = `${item.name} ${item.sku}`.toLowerCase();
      if (
        matchedDescriptions.some(
          (desc) =>
            desc.length >= 3 &&
            (item.name.toLowerCase().includes(desc) ||
              desc.includes(item.name.toLowerCase()))
        )
      ) {
        return true;
      }
      if (
        selectedSupplierId === 'all' &&
        deptKeywords.length > 0 &&
        deptKeywords.some((kw) => itemNorm.includes(kw))
      ) {
        return true;
      }
      return false;
    });
  }, [
    isFilterActive,
    snapshot.items,
    snapshot.invoiceItems,
    snapshot.organization.expenseBudgets,
    matchingPurchaseInvoices,
    selectedDepartmentId,
    selectedSupplierId,
  ]);

  const scopedSnapshot = useMemo(() => {
    if (!isFilterActive) return snapshot;
    const matchingInvIds = new Set(matchingPurchaseInvoices.map((i) => i.id));
    return {
      ...snapshot,
      items: scopedItems,
      invoices: snapshot.invoices.filter(
        (inv) => inv.direction !== 'purchase' || matchingInvIds.has(inv.id)
      ),
    };
  }, [isFilterActive, snapshot, scopedItems, matchingPurchaseInvoices]);

  const unitEconomics = computeUnitEconomics(
    scopedSnapshot.items,
    scopedSnapshot.invoices,
    scopedSnapshot.invoiceItems
  );
  const deadStock = identifyDeadStock(
    scopedSnapshot.items,
    scopedSnapshot.invoices,
    scopedSnapshot.invoiceItems
  );
  const financing = computeFinancingReadiness({
    invoices: snapshot.invoices,
    reconciliations: snapshot.reconciliations,
    kpis: snapshot.kpis,
  });

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            وحدات التحليلات والتوسع المتقدمة
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            تحليلات مباشرة مبنية على السجل الموحد: تحليل الموردين، مساعد التدقيق المالي، محاكاة التدفقات النقدية، المقارنة السنوية (YoY)، اقتصاديات الوحدة، والجاهزية التمويلية.
          </p>
        </div>

        <ExportPdfButton
          label="تصدير PDF"
          variant="primary"
          getSpec={() => buildAnalyticsPdfReport(scopedSnapshot)}
          onExportPdf={onExportPdf}
          className="self-start sm:self-auto"
        />
      </div>

      {/* Synchronized Interactive Department & Supplier Filter Bar */}
      <section
        aria-label="تصفية التحليلات المالية وتحليل الموردين"
        data-testid="analytics-filter-bar"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <SlidersHorizontal className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                تصفية التحليلات المالية وتحليل الموردين حسب الأقسام والموردين
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                تنعكس التصفية فوراً على توزيع المشتريات، مساعد التدقيق، سقوف الميزانية الشهرية والربع سنوية، واقتصاديات الأصناف.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums">
            <div className="px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200">
              <span>فواتير مطابقة: </span>
              <strong className="text-slate-900 dark:text-slate-100">
                {matchingPurchaseInvoices.length}
              </strong>
              <span className="mx-2 text-slate-300 dark:text-slate-600">|</span>
              <span>إجمالي المشتريات: </span>
              <strong className="text-emerald-700 dark:text-emerald-400">
                {formatSar(matchingPurchaseTotalSar)}
              </strong>
            </div>

            {isFilterActive && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="px-3 py-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>مسح التصفية</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="analytics-department-filter"
              className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
            >
              تصفية حسب القسم / بند الميزانية
            </label>
            <select
              id="analytics-department-filter"
              value={selectedDepartmentId}
              onChange={(e) => handleChangeDepartment(e.target.value)}
              className="w-full px-3 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg"
            >
              <option value="all">
                جميع الأقسام وبنود الميزانية ({filterOptions.departments.length})
              </option>
              {filterOptions.departments.map((dept) => (
                <option key={dept.id} value={dept.id}>
                  {dept.name} ({dept.invoiceCount} فواتير)
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="analytics-supplier-filter"
              className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1"
            >
              تصفية حسب المورد
            </label>
            <select
              id="analytics-supplier-filter"
              value={selectedSupplierId}
              onChange={(e) => setSelectedSupplierId(e.target.value)}
              className="w-full px-3 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg"
            >
              <option value="all">
                {selectedDepartmentId === 'all'
                  ? `جميع الموردين (${visibleSuppliers.length})`
                  : `جميع موردين القسم (${visibleSuppliers.length})`}
              </option>
              {visibleSuppliers.map((sup) => (
                <option key={sup.supplierId} value={sup.supplierId}>
                  {sup.name} ({sup.invoiceCount} فواتير)
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* Supplier Analytics Tool: Quarter Distribution & Top 5 Budget Consumers */}
      <SupplierAnalyticsSection
        snapshot={snapshot}
        isDark={isDark}
        selectedDepartmentId={selectedDepartmentId}
        selectedSupplierId={selectedSupplierId}
        onChangeDepartment={handleChangeDepartment}
        onChangeSupplier={setSelectedSupplierId}
        onResetFilters={handleResetFilters}
        onOpenSupplier={onOpenSupplier}
      />

      {/* Financial Audit Assistant */}
      <FinancialAuditAssistant
        snapshot={snapshot}
        userRole={userRole}
        selectedDepartmentId={selectedDepartmentId}
        selectedSupplierId={selectedSupplierId}
        activeFilterLabel={activeFilterLabel}
        onInspectFinding={(finding) => onInspectAuditFinding?.(finding)}
        onSendProactiveAuditAlert={onSendProactiveAuditAlert}
        onExplainFindingWithAi={onExplainAuditFinding}
      />

      {/* Monthly Expense Budget Caps & Burn Rate Indicator */}
      <ExpenseBudgetBurnSection
        snapshot={snapshot}
        userRole={userRole}
        isDark={isDark}
        selectedDepartmentId={selectedDepartmentId}
        selectedSupplierId={selectedSupplierId}
        activeFilterLabel={activeFilterLabel}
        onUpdateExpenseBudgets={onUpdateExpenseBudgets}
        onExportPdf={onExportPdf}
      />

      {/* Interactive Cash Flow Forecasting Simulator */}
      <CashFlowSimulator
        snapshot={snapshot}
        isDark={isDark}
        onExportPdf={onExportPdf}
      />

      {/* Year-over-Year (YoY) Financial Comparison Charts */}
      <YoYComparisonSection
        snapshot={snapshot}
        isDark={isDark}
        onExportPdf={onExportPdf}
      />

      {/* Module #4: Financing Readiness */}
      <section
        aria-label="تقرير الجاهزية التمويلية"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div className="flex items-start gap-2.5">
            <Landmark className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                04. تقرير الجاهزية التمويلية للمنشأة
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                ملخص موثق من المبيعات المحصلة والإيداعات البنكية المطابقة لتقديمه لجهات التمويل بصيغة PDF.
              </p>
            </div>
          </div>

          <ExportPdfButton
            label="تصدير PDF"
            variant="soft"
            getSpec={() => buildFinancingReadinessPdfReport(snapshot)}
            onExportPdf={onExportPdf}
            className="self-start sm:self-auto"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-3.5 bg-slate-50 dark:bg-slate-800/50 rounded-lg border border-slate-200/80 dark:border-slate-700">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              المبيعات المدفوعة الموثقة
            </div>
            <div className="text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1 whitespace-nowrap">
              {formatSar(financing.verifiedSalesSar)}
            </div>
          </div>
          <div className="p-3.5 bg-slate-50 dark:bg-slate-800/50 rounded-lg border border-slate-200/80 dark:border-slate-700">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              الإيداعات البنكية المطابقة
            </div>
            <div className="text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1 whitespace-nowrap">
              {formatSar(financing.bankDepositedSar)}
            </div>
          </div>
          <div className="p-3.5 bg-slate-50 dark:bg-slate-800/50 rounded-lg border border-slate-200/80 dark:border-slate-700">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              نسبة التطابق البنكي
            </div>
            <div className="text-lg font-bold text-emerald-700 dark:text-emerald-400 tabular-nums mt-1 whitespace-nowrap">
              {financing.reconciliationRatePct.toFixed(0)}%
            </div>
          </div>
          <div className="p-3.5 bg-slate-50 dark:bg-slate-800/50 rounded-lg border border-slate-200/80 dark:border-slate-700">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              السقف التمويلي الشهري التقديري
            </div>
            <div className="text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1 whitespace-nowrap">
              {formatSar(financing.eligibleMonthlyCapacitySar)}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
          {financing.readinessChecklist.map((check) => (
            <div
              key={check.label}
              className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300"
            >
              {check.passed ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
              )}
              <div>
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  {check.label}
                </div>
                <div className="text-slate-500 dark:text-slate-400">
                  {check.detail}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Module #5: Unit Economics & Margin Erosion */}
      <section
        aria-label="جدول اقتصاديات الوحدة"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <TrendingDown className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  05. اقتصاديات الوحدة وأثر تغيّر تكلفة الشراء على الهوامش
                </h3>
                {activeFilterLabel && (
                  <span className="px-2 py-0.5 text-[11px] font-medium rounded-md border bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800">
                    مصفّى: {activeFilterLabel}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                يربط تلقائياً بين فواتير المشتريات المعلقة وأسعار البيع لتنبيهك قبل تآكل الربحية.
              </p>
            </div>
          </div>
          <ExportPdfButton
            label="تصدير PDF"
            getSpec={() => buildUnitEconomicsPdfReport(scopedSnapshot)}
            onExportPdf={onExportPdf}
            className="self-start sm:self-auto"
          />
        </div>

        {unitEconomics.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            لا توجد أصناف مخزون مرتبطة مباشرة بالقسم أو المورد المحدد في التصفية.
          </div>
        ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-right border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4">الصنف</th>
                <th className="py-3 px-3 whitespace-nowrap">التكلفة الحالية</th>
                <th className="py-3 px-3 whitespace-nowrap">تكلفة معلّقة</th>
                <th className="py-3 px-3 whitespace-nowrap">سعر البيع</th>
                <th className="py-3 px-3 whitespace-nowrap">الهامش الحالي</th>
                <th className="py-3 px-3 whitespace-nowrap">الهامش بعد الزيادة</th>
                <th className="py-3 px-4 whitespace-nowrap">توصية التسعير</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs lg:text-sm">
              {unitEconomics.map((row) => (
                <tr
                  key={row.itemId}
                  className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                >
                  <td className="py-3 px-4">
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      {row.name}
                    </div>
                    <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                      {row.sku} · مبيعات مسجلة: {row.unitsSold} {row.unit}
                    </div>
                  </td>
                  <td className="py-3 px-3 tabular-nums whitespace-nowrap text-slate-800 dark:text-slate-200">
                    {formatSar(row.currentCost)}
                  </td>
                  <td className="py-3 px-3 tabular-nums whitespace-nowrap">
                    {row.pendingPurchaseCost ? (
                      <span className="text-red-700 dark:text-red-400 font-semibold">
                        {formatSar(row.pendingPurchaseCost)}
                      </span>
                    ) : (
                      <span className="text-slate-400 dark:text-slate-500">—</span>
                    )}
                  </td>
                  <td className="py-3 px-3 tabular-nums whitespace-nowrap font-medium text-slate-900 dark:text-slate-100">
                    {formatSar(row.sellingPrice)}
                  </td>
                  <td className="py-3 px-3 tabular-nums whitespace-nowrap text-emerald-700 dark:text-emerald-400 font-semibold">
                    {row.grossMarginPct.toFixed(1)}%
                  </td>
                  <td className="py-3 px-3 tabular-nums whitespace-nowrap">
                    {typeof row.erodedMarginPct === 'number' ? (
                      <span className="text-amber-700 dark:text-amber-400 font-semibold">
                        {row.erodedMarginPct.toFixed(1)}%
                      </span>
                    ) : (
                      <span className="text-slate-400 dark:text-slate-500">
                        مستقر
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    {row.marginErosionAlert && row.suggestedSellingPrice ? (
                      <span className="text-xs font-medium text-red-700 dark:text-red-400">
                        رفع البيع إلى {formatSar(row.suggestedSellingPrice)}
                      </span>
                    ) : (
                      <span className="text-xs text-emerald-700 dark:text-emerald-400">
                        هامش سليم
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        )}
      </section>

      {/* Module #8: Dead Stock Liquidation */}
      <section
        aria-label="تقرير المخزون بطيء الحركة"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <PackageX className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  08. رصد المخزون بطيء الحركة واقتراحات التصفية
                </h3>
                {activeFilterLabel && (
                  <span className="px-2 py-0.5 text-[11px] font-medium rounded-md border bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800">
                    مصفّى: {activeFilterLabel}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                أصناف ذات رصيد مرتفع مقارنة بحجم المبيعات يمكن تنشيطها عبر عروض وكيل المبيعات.
              </p>
            </div>
          </div>
          <ExportPdfButton
            label="تصدير PDF"
            getSpec={() => buildDeadStockPdfReport(scopedSnapshot)}
            onExportPdf={onExportPdf}
            className="self-start sm:self-auto"
          />
        </div>

        {deadStock.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            لا توجد أصناف راكدة حالياً؛ دوران المخزون متوازن.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {deadStock.map((cand) => (
              <div
                key={cand.itemId}
                className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    <span className="font-mono">{cand.sku}</span>
                    <span aria-hidden="true"> · </span>
                    <span>رأس المال المجمّد: {formatSar(cand.tiedUpCapitalSar)}</span>
                    <span aria-hidden="true"> · </span>
                    <span>الحد الترويجي المقترح: {formatSar(cand.recommendedPromoFloor)}</span>
                  </div>
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {cand.name}
                  </h4>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {cand.reason}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    onStartLiquidationInSales(cand.name, cand.recommendedPromoFloor)
                  }
                  className="px-3.5 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-transparent dark:border-emerald-800 rounded-lg whitespace-nowrap self-start sm:self-auto"
                >
                  تنشيط بيع الصنف في الوكيل
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
