import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpLeft,
  Building2,
  Calculator,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  Phone,
  Search,
  Truck,
} from 'lucide-react';
import { computeCogsSummary } from '../lib/erpEngine';
import { computeSuppliersDirectoryStats } from '../lib/ledgerEngine';
import {
  buildSuppliersPdfReport,
  type PdfReportSpec,
} from '../lib/reportBuilders';
import type { OrgErpState, PurchaseOrder } from '../types/erp';
import type {
  LedgerSnapshot,
  SupplierPerformanceSummary,
} from '../types/ledger';
import {
  formatSar,
  getInvoiceSourceLabel,
  getInvoiceStatusLabel,
} from '../utils/formatters';
import { ExportPdfButton } from './ExportPdfButton';

interface SuppliersViewProps {
  snapshot: LedgerSnapshot;
  selectedSupplierId?: string;
  erp?: OrgErpState;
  onCreatePurchaseOrder?: (payload: {
    supplierId: string;
    supplierName: string;
    expectedDate: string;
    itemId?: string;
    description: string;
    qty: number;
    unitCostSar: number;
  }) => Promise<void>;
  onUpdatePoStatus?: (poId: string, status: PurchaseOrder['status']) => Promise<void>;
  onInspectPurchaseInvoice: (invoiceId: string) => void;
  onExportPdf: (spec: PdfReportSpec) => Promise<void>;
}

const COMPLIANCE_META: Record<
  SupplierPerformanceSummary['complianceStatus'],
  { label: string; badgeClass: string }
> = {
  compliant: {
    label: 'متوافق ومستقر',
    badgeClass:
      'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  },
  price_variance: {
    label: 'تباين أسعار / اعتراض',
    badgeClass:
      'bg-red-50 text-red-800 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800',
  },
  pending_review: {
    label: 'فواتير قيد المراجعة',
    badgeClass:
      'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
  },
};

export function SuppliersView({
  snapshot,
  selectedSupplierId,
  erp,
  onCreatePurchaseOrder,
  onUpdatePoStatus,
  onInspectPurchaseInvoice,
  onExportPdf,
}: SuppliersViewProps) {
  const suppliers = useMemo(
    () =>
      computeSuppliersDirectoryStats({
        parties: snapshot.parties,
        invoices: snapshot.invoices,
      }),
    [snapshot.parties, snapshot.invoices]
  );

  const [searchQuery, setSearchQuery] = useState('');
  const [detailTab, setDetailTab] = useState<'invoices' | 'po' | 'statement'>('invoices');
  const [poItemId, setPoItemId] = useState(snapshot.items[0]?.id || '');
  const [poQty, setPoQty] = useState('15');
  const [poExpectedDate, setPoExpectedDate] = useState('2026-12-10');
  const [complianceFilter, setComplianceFilter] = useState<
    'all' | SupplierPerformanceSummary['complianceStatus']
  >('all');
  const [activeSupplierId, setActiveSupplierId] = useState<string>(() => {
    if (
      selectedSupplierId &&
      suppliers.some((s) => s.supplierId === selectedSupplierId)
    ) {
      return selectedSupplierId;
    }
    return suppliers[0]?.supplierId || '';
  });

  useEffect(() => {
    if (
      selectedSupplierId &&
      suppliers.some((s) => s.supplierId === selectedSupplierId)
    ) {
      setActiveSupplierId(selectedSupplierId);
    } else if (
      !suppliers.some((s) => s.supplierId === activeSupplierId) &&
      suppliers[0]
    ) {
      setActiveSupplierId(suppliers[0].supplierId);
    }
  }, [selectedSupplierId, suppliers, activeSupplierId]);

  const filteredSuppliers = useMemo(() => {
    return suppliers.filter((s) => {
      if (complianceFilter !== 'all' && s.complianceStatus !== complianceFilter) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        return (
          s.name.toLowerCase().includes(q) ||
          (s.vatNumber || '').toLowerCase().includes(q) ||
          s.phone.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [suppliers, complianceFilter, searchQuery]);

  const activeSupplier =
    filteredSuppliers.find((s) => s.supplierId === activeSupplierId) ||
    filteredSuppliers[0] ||
    suppliers[0];

  const totalSpendAllSuppliers = useMemo(
    () =>
      suppliers.reduce((sum, s) => sum + s.totalPurchasesSar, 0),
    [suppliers]
  );
  const suppliersWithVariance = suppliers.filter(
    (s) => s.complianceStatus === 'price_variance'
  ).length;
  const topSupplier = suppliers[0];

  const cogsSummary = useMemo(
    () =>
      computeCogsSummary({
        items: snapshot.items,
        invoices: snapshot.invoices,
        invoiceItems: snapshot.invoiceItems,
        posOrders: erp?.posOrders,
        journalEntries: erp?.journalEntries,
        warehouseStock: erp?.warehouseStock,
        stockMovements: erp?.stockMovements,
      }),
    [
      snapshot.items,
      snapshot.invoices,
      snapshot.invoiceItems,
      erp?.posOrders,
      erp?.journalEntries,
      erp?.warehouseStock,
      erp?.stockMovements,
    ]
  );

  const formatSignedSar = (val: number) =>
    val < 0 ? `(${formatSar(Math.abs(val))})` : formatSar(val);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            دليل الموردين وتقييم الأداء المالي
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            متابعة إجمالي مشتريات كل مورد، حالات الالتزام السعري، وسجل الفواتير المرتبطة لتقييم الموردين مالياً.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <ExportPdfButton
            label="تصدير تقرير الموردين PDF"
            variant="primary"
            disabled={suppliers.length === 0}
            getSpec={() => buildSuppliersPdfReport(snapshot)}
            onExportPdf={onExportPdf}
            className="py-2.5"
          />
        </div>
      </div>

      {/* 4 Summary KPIs */}
      <div
        aria-label="ملخص مؤشرات الموردين"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4"
      >
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            إجمالي الموردين النشطين
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1.5">
            {suppliers.length} موردين
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            إجمالي مشتريات الموردين
          </div>
          <div className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums mt-1.5 whitespace-nowrap">
            {formatSar(totalSpendAllSuppliers)}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            موردون لديهم تنبيهات أسعار
          </div>
          <div className="text-2xl font-bold text-red-700 dark:text-red-400 tabular-nums mt-1.5">
            {suppliersWithVariance} موردين
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            أعلى مورد استهلاكاً للميزانية
          </div>
          <div className="text-sm font-bold text-slate-900 dark:text-slate-100 mt-1.5 truncate">
            {topSupplier ? topSupplier.name : '—'}
          </div>
          {topSupplier && (
            <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5 whitespace-nowrap">
              {formatSar(topSupplier.totalPurchasesSar)} ({topSupplier.shareOfPurchasesPct.toFixed(1)}%)
            </div>
          )}
        </div>
      </div>

      {/* Cost of Goods Sold (COGS) & Gross Margin Summary */}
      <section
        aria-label="ملخص تكلفة البضاعة المباعة"
        data-testid="cogs-summary-card"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calculator className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              ملخص تكلفة البضاعة المباعة (COGS) وهامش الربح الإجمالي
            </h3>
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {cogsSummary.basis === 'item_cost'
              ? `محتسبة من تكلفة الأصناف المباعة (${cogsSummary.soldUnitsCount} وحدة${cogsSummary.returnedUnitsCount > 0 ? ` · مرتجع ${cogsSummary.returnedUnitsCount}` : ''})`
              : 'محتسبة من رصيد حساب التكلفة 5101'}
            {cogsSummary.account5101NetSar > 0 && cogsSummary.basis === 'item_cost'
              ? ` · حساب 5101: ${formatSar(cogsSummary.account5101NetSar)}`
              : ''}
          </span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">صافي المبيعات (قبل الضريبة)</div>
            <div className="text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1 whitespace-nowrap">
              {formatSar(cogsSummary.salesRevenueSar)}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">تكلفة البضاعة المباعة (COGS)</div>
            <div className="text-sm font-bold text-amber-700 dark:text-amber-400 tabular-nums mt-1 whitespace-nowrap">
              {formatSar(cogsSummary.effectiveCogsSar)}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">مجمل الربح (Gross Profit)</div>
            <div
              className={`text-sm font-bold tabular-nums mt-1 whitespace-nowrap ${
                cogsSummary.grossProfitSar >= 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-red-700 dark:text-red-400'
              }`}
            >
              {formatSignedSar(cogsSummary.grossProfitSar)}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">هامش الربح الإجمالي</div>
            <div
              className={`text-sm font-bold tabular-nums mt-1 whitespace-nowrap ${
                cogsSummary.grossMarginPct >= 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-red-700 dark:text-red-400'
              }`}
            >
              {cogsSummary.grossMarginPct.toFixed(1)}%
            </div>
          </div>
          <div className="col-span-2 lg:col-span-1 p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">قيمة المخزون الحالي بالتكلفة</div>
            <div className="text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1 whitespace-nowrap">
              {formatSar(cogsSummary.inventoryValuationSar)}
            </div>
          </div>
        </div>
      </section>

      {/* Main Split View: Supplier Directory + Linked Invoices Detail */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Directory List */}
        <section
          aria-label="قائمة الموردين"
          className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
        >
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                aria-label="بحث في الموردين"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث باسم المورد أو الرقم الضريبي..."
                className="w-full pr-9 pl-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg overflow-x-auto">
              {(
                [
                  ['all', 'الكل'],
                  ['compliant', 'متوافق'],
                  ['price_variance', 'تباين أسعار'],
                  ['pending_review', 'قيد المراجعة'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setComplianceFilter(key)}
                  className={`flex-1 px-2 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                    complianceFilter === key
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {filteredSuppliers.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              لا يوجد موردون مطابقون لمعايير البحث الحالية.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredSuppliers.map((sup) => {
                const isSelected = activeSupplier?.supplierId === sup.supplierId;
                const meta = COMPLIANCE_META[sup.complianceStatus];
                return (
                  <button
                    key={sup.supplierId}
                    type="button"
                    data-testid="supplier-list-item"
                    onClick={() => setActiveSupplierId(sup.supplierId)}
                    className={`w-full text-right p-4 transition-colors block ${
                      isSelected
                        ? 'bg-emerald-50/70 dark:bg-emerald-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {sup.name}
                      </span>
                      <span className="text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100 shrink-0 whitespace-nowrap">
                        {formatSar(sup.totalPurchasesSar)}
                      </span>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400 tabular-nums">
                        <span>{sup.invoiceCount} فواتير</span>
                        <span aria-hidden="true">·</span>
                        <span>حصة {sup.shareOfPurchasesPct.toFixed(1)}%</span>
                      </div>
                      <span
                        className={`px-2 py-0.5 text-[11px] font-medium rounded-md border ${meta.badgeClass}`}
                      >
                        {meta.label}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Supplier Financial Profile & Linked Invoices */}
        <section
          aria-label="تفاصيل المورد وسجل الفواتير"
          className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
        >
          {!activeSupplier ? (
            <div className="p-10 text-center space-y-2">
              <Truck className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="text-sm text-slate-600 dark:text-slate-400">
                اختر مورداً من القائمة لعرض إحصائيات المشتريات وسجل الفواتير.
              </p>
            </div>
          ) : (
            <div>
              {/* Profile Header */}
              <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Building2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                    <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                      {activeSupplier.name}
                    </h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <Phone className="w-3.5 h-3.5" />
                      <span dir="ltr" className="font-mono">
                        {activeSupplier.phone}
                      </span>
                    </span>
                    {activeSupplier.vatNumber && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          الرقم الضريبي:{' '}
                          <span dir="ltr" className="font-mono text-slate-700 dark:text-slate-300">
                            {activeSupplier.vatNumber}
                          </span>
                        </span>
                      </>
                    )}
                  </div>

                  {activeSupplier.notes && (
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      {activeSupplier.notes}
                    </p>
                  )}
                </div>

                <span
                  className={`px-2.5 py-1 text-xs font-medium rounded-md border self-start ${
                    COMPLIANCE_META[activeSupplier.complianceStatus].badgeClass
                  }`}
                >
                  {COMPLIANCE_META[activeSupplier.complianceStatus].label}
                </span>
              </div>

              {/* Financial Breakdown Strip */}
              <div className="p-5 grid grid-cols-2 sm:grid-cols-4 gap-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
                <div className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    إجمالي المشتريات
                  </div>
                  <div className="text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1 whitespace-nowrap">
                    {formatSar(activeSupplier.totalPurchasesSar)}
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    فواتير معتمدة
                  </div>
                  <div className="text-sm font-bold text-emerald-700 dark:text-emerald-400 tabular-nums mt-1 whitespace-nowrap">
                    {formatSar(activeSupplier.approvedPurchasesSar)}
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    قيد المراجعة
                  </div>
                  <div className="text-sm font-bold text-amber-700 dark:text-amber-400 tabular-nums mt-1 whitespace-nowrap">
                    {formatSar(activeSupplier.pendingPurchasesSar)}
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    متوسط الفاتورة
                  </div>
                  <div className="text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1 whitespace-nowrap">
                    {formatSar(activeSupplier.averageInvoiceSar)}
                  </div>
                </div>
              </div>

              {/* Detail Sub-Tabs: Invoices | Purchase Orders | Statement */}
              <div className="px-5 pt-4 flex items-center gap-1 border-b border-slate-200 dark:border-slate-800">
                {(
                  [
                    ['invoices', `سجل الفواتير (${activeSupplier.invoices.length})`],
                    ['po', `أوامر الشراء (${(erp?.purchaseOrders || []).filter((p) => p.supplierId === activeSupplier.supplierId || p.supplierName === activeSupplier.name).length})`],
                    ['statement', 'كشف حساب المورد'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setDetailTab(key)}
                    className={`px-3 py-2 text-xs font-medium border-b-2 -mb-px transition-colors whitespace-nowrap ${
                      detailTab === key
                        ? 'border-emerald-700 text-emerald-700 dark:text-emerald-400'
                        : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {detailTab === 'invoices' && (
              <div className="p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FileSpreadsheet className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      سجل الفواتير المرتبطة ({activeSupplier.invoices.length})
                    </h4>
                  </div>
                  <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    آخر فاتورة: {activeSupplier.lastInvoiceDate}
                  </span>
                </div>

                {activeSupplier.invoices.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-700 rounded-lg">
                    لا توجد فواتير مشتريات مسجلة لهذا المورد حتى الآن.
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                    <table className="w-full min-w-[540px] text-right border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-xs font-medium text-slate-500 dark:text-slate-400">
                          <th className="py-2.5 px-3">رقم الفاتورة</th>
                          <th className="py-2.5 px-3">التاريخ</th>
                          <th className="py-2.5 px-3">القناة</th>
                          <th className="py-2.5 px-3">الحالة</th>
                          <th className="py-2.5 px-3">الإجمالي</th>
                          <th className="py-2.5 px-3">إجراء</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                        {activeSupplier.invoices.map((inv) => (
                          <tr
                            key={inv.id}
                            className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                          >
                            <td className="py-2.5 px-3 font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                              {inv.invoiceNumber}
                            </td>
                            <td className="py-2.5 px-3 tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                              {inv.issueDate}
                            </td>
                            <td className="py-2.5 px-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                              {getInvoiceSourceLabel(inv.source)}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <span
                                className={`inline-flex items-center gap-1 font-medium ${
                                  inv.status === 'approved'
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : inv.status === 'pending_review'
                                    ? 'text-amber-700 dark:text-amber-400'
                                    : 'text-red-700 dark:text-red-400'
                                }`}
                              >
                                {inv.status === 'approved' ? (
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                ) : inv.status === 'pending_review' ? (
                                  <Clock className="w-3.5 h-3.5" />
                                ) : (
                                  <AlertTriangle className="w-3.5 h-3.5" />
                                )}
                                <span>{getInvoiceStatusLabel(inv.status)}</span>
                              </span>
                            </td>
                            <td className="py-2.5 px-3 tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                              {formatSar(inv.totalAmount ?? inv.subtotal)}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => onInspectPurchaseInvoice(inv.id)}
                                className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:underline font-medium"
                              >
                                <span>فتح الفاتورة</span>
                                <ArrowUpLeft className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
              )}

              {detailTab === 'po' && (
                <div className="p-5 space-y-4">
                  {onCreatePurchaseOrder && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        const item =
                          snapshot.items.find((i) => i.id === poItemId) ||
                          snapshot.items[0];
                        if (!item) return;
                        await onCreatePurchaseOrder({
                          supplierId: activeSupplier.supplierId,
                          supplierName: activeSupplier.name,
                          expectedDate: poExpectedDate,
                          itemId: item.id,
                          description: item.name,
                          qty: Number(poQty) || 1,
                          unitCostSar: item.lastPurchaseCost,
                        });
                      }}
                      className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700"
                    >
                      <select
                        value={poItemId}
                        onChange={(e) => setPoItemId(e.target.value)}
                        className="sm:col-span-2 px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                      >
                        {snapshot.items.map((it) => (
                          <option key={it.id} value={it.id}>
                            {it.name} ({formatSar(it.lastPurchaseCost)})
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min="1"
                        value={poQty}
                        onChange={(e) => setPoQty(e.target.value)}
                        placeholder="الكمية"
                        className="px-2.5 py-2 font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                      <button
                        type="submit"
                        className="px-3 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap"
                      >
                        إصدار أمر شراء PO
                      </button>
                    </form>
                  )}

                  <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {(erp?.purchaseOrders || [])
                      .filter(
                        (p) =>
                          p.supplierId === activeSupplier.supplierId ||
                          p.supplierName === activeSupplier.name
                      )
                      .map((po) => (
                        <div
                          key={po.id}
                          className="py-3 flex flex-wrap items-center justify-between gap-2"
                        >
                          <div>
                            <div className="font-semibold">
                              <span className="font-mono text-emerald-700 dark:text-emerald-400">
                                {po.poNumber}
                              </span>{' '}
                              · {po.items.map((i) => `${i.description} ×${i.qty}`).join('، ')}
                            </div>
                            <div className="text-slate-500 mt-0.5">
                              الإصدار: {po.issueDate} · المتوقع: {po.expectedDate}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold tabular-nums">
                              {formatSar(po.totalSar)}
                            </span>
                            {onUpdatePoStatus && (
                              <select
                                value={po.status}
                                onChange={(e) =>
                                  void onUpdatePoStatus(
                                    po.id,
                                    e.target.value as PurchaseOrder['status']
                                  )
                                }
                                className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                              >
                                <option value="sent">مُرسل للمورد</option>
                                <option value="received">تم الاستلام</option>
                                <option value="invoiced">تمت الفوترة</option>
                              </select>
                            )}
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              )}

              {detailTab === 'statement' && (
                <div className="p-5 space-y-3 text-xs">
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 flex flex-wrap items-center justify-between gap-2">
                    <span>رصيد كشف حساب المورد ({activeSupplier.name}):</span>
                    <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                      {formatSar(activeSupplier.approvedPurchasesSar + activeSupplier.pendingPurchasesSar)}
                    </span>
                  </div>
                  <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                    <table className="w-full text-right border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-500">
                          <th className="py-2 px-3">التاريخ</th>
                          <th className="py-2 px-3">المستند</th>
                          <th className="py-2 px-3">دائن (مستحق للمورد)</th>
                          <th className="py-2 px-3">الرصيد التراكمي</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {activeSupplier.invoices.map((inv, idx) => {
                          const running = activeSupplier.invoices
                            .slice(0, idx + 1)
                            .reduce((s, x) => s + (x.totalAmount ?? x.subtotal ?? 0), 0);
                          return (
                            <tr key={inv.id}>
                              <td className="py-2 px-3 font-mono">{inv.issueDate}</td>
                              <td className="py-2 px-3 font-mono">{inv.invoiceNumber}</td>
                              <td className="py-2 px-3 font-mono tabular-nums">
                                {formatSar(inv.totalAmount ?? inv.subtotal)}
                              </td>
                              <td className="py-2 px-3 font-mono font-bold tabular-nums">
                                {formatSar(running)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
