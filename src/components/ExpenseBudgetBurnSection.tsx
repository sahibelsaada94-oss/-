import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  Flame,
  Gauge,
  Minus,
  Pencil,
  Plus,
  Save,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import {
  UNALLOCATED_DEPARTMENT_ID,
  computeExpenseBudgetBurnRate,
  computeExpenseBudgetMoMComparison,
  computeExpenseBudgetQoQComparison,
  round2,
} from '../lib/ledgerEngine';
import {
  buildExpenseBudgetPdfReport,
  buildQuarterlyBudgetPdfReport,
  type PdfReportSpec,
} from '../lib/reportBuilders';
import type {
  ExpenseBudgetBurnStatus,
  ExpenseBudgetCategory,
  ExpenseBudgetSourceType,
  LedgerSnapshot,
  UserRole,
} from '../types/ledger';
import { formatSar } from '../utils/formatters';
import { ExportPdfButton } from './ExportPdfButton';

interface ExpenseBudgetBurnSectionProps {
  snapshot: LedgerSnapshot;
  userRole: UserRole;
  isDark?: boolean;
  selectedDepartmentId?: string;
  selectedSupplierId?: string;
  activeFilterLabel?: string;
  onUpdateExpenseBudgets: (
    expenseBudgets: ExpenseBudgetCategory[]
  ) => Promise<void>;
  onExportPdf: (spec: PdfReportSpec) => Promise<void>;
}

interface BudgetDraftRow {
  id: string;
  name: string;
  monthlyLimitSar: string;
  sourceType: ExpenseBudgetSourceType;
  keywordsText: string;
  manualActualSar: string;
}

const SOURCE_TYPE_LABELS: Record<ExpenseBudgetSourceType, string> = {
  purchases: 'مشتريات وموردون',
  gateway_fees: 'عمولات بوابات الدفع',
  operating: 'مصاريف تشغيلية ثابتة',
};

const STATUS_BADGE_MAP: Record<
  ExpenseBudgetBurnStatus,
  { label: string; badgeClass: string; barClass: string; textClass: string }
> = {
  healthy: {
    label: 'ضمن المسار الآمن',
    badgeClass:
      'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
    barClass: 'bg-emerald-600 dark:bg-emerald-500',
    textClass: 'text-emerald-700 dark:text-emerald-400',
  },
  warning: {
    label: 'اقتراب من السقف',
    badgeClass:
      'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
    barClass: 'bg-amber-500',
    textClass: 'text-amber-700 dark:text-amber-400',
  },
  exceeded: {
    label: 'تجاوز السقف',
    badgeClass:
      'bg-red-50 text-red-800 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800',
    barClass: 'bg-red-600 dark:bg-red-500',
    textClass: 'text-red-700 dark:text-red-400',
  },
  unbudgeted: {
    label: 'خارج الميزانية',
    badgeClass:
      'bg-slate-100 text-slate-800 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    barClass: 'bg-slate-600 dark:bg-slate-400',
    textClass: 'text-slate-700 dark:text-slate-300',
  },
};

function toDraftRows(budgets: ExpenseBudgetCategory[]): BudgetDraftRow[] {
  return budgets.map((b) => ({
    id: b.id,
    name: b.name,
    monthlyLimitSar: String(b.monthlyLimitSar),
    sourceType: b.sourceType,
    keywordsText: (b.keywords || []).join('، '),
    manualActualSar:
      typeof b.manualActualSar === 'number' ? String(b.manualActualSar) : '0',
  }));
}

function classifyLocalBurnStatus(
  actual: number,
  limit: number
): ExpenseBudgetBurnStatus {
  if (limit <= 0) return actual > 0 ? 'unbudgeted' : 'healthy';
  const pct = (actual / limit) * 100;
  if (pct >= 100) return 'exceeded';
  if (pct >= 80) return 'warning';
  return 'healthy';
}

export function ExpenseBudgetBurnSection({
  snapshot,
  userRole,
  isDark = false,
  selectedDepartmentId = 'all',
  selectedSupplierId = 'all',
  activeFilterLabel,
  onUpdateExpenseBudgets,
  onExportPdf,
}: ExpenseBudgetBurnSectionProps) {
  const canEditBudgets = userRole === 'owner' || userRole === 'accountant';
  const [selectedMonthKey, setSelectedMonthKey] = useState<string | undefined>(
    undefined
  );
  const [selectedQuarterKey, setSelectedQuarterKey] = useState<
    string | undefined
  >(undefined);
  const [includePendingPurchases, setIncludePendingPurchases] = useState(true);
  const [isEditing, setIsEditing] = useState(false);
  const [draftRows, setDraftRows] = useState<BudgetDraftRow[]>(() =>
    toDraftRows(snapshot.organization.expenseBudgets || [])
  );
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  // New budget row form state
  const [newName, setNewName] = useState('');
  const [newLimitSar, setNewLimitSar] = useState('2000');
  const [newSourceType, setNewSourceType] =
    useState<ExpenseBudgetSourceType>('operating');
  const [newKeywords, setNewKeywords] = useState('');
  const [newManualActual, setNewManualActual] = useState('0');

  useEffect(() => {
    setDraftRows(toDraftRows(snapshot.organization.expenseBudgets || []));
  }, [snapshot.organization.id, snapshot.organization.expenseBudgets]);

  const isSupplierFiltered = selectedSupplierId !== 'all';
  const isDepartmentFiltered = selectedDepartmentId !== 'all';

  const scopedOrg = useMemo(() => {
    if (!isSupplierFiltered) return snapshot.organization;
    // Keep all budget definitions intact so non-matching purchases don't fall back to unallocated,
    // while zeroing out manual fixed opex and org-wide benchmarks when scoping to a single supplier.
    return {
      ...snapshot.organization,
      expenseBudgets: (snapshot.organization.expenseBudgets || []).map((b) =>
        b.sourceType === 'operating' ? { ...b, manualActualSar: 0 } : b
      ),
      historicalMonthlyBenchmarks: [],
    };
  }, [snapshot.organization, isSupplierFiltered]);

  const scopedInvoices = useMemo(() => {
    if (!isSupplierFiltered) return snapshot.invoices;
    return snapshot.invoices.filter((inv) => {
      if (inv.direction !== 'purchase') return true;
      return (
        inv.partyId === selectedSupplierId ||
        inv.partyName.trim() === selectedSupplierId
      );
    });
  }, [snapshot.invoices, isSupplierFiltered, selectedSupplierId]);

  const scopedPayments = useMemo(
    () => (isSupplierFiltered ? [] : snapshot.payments),
    [snapshot.payments, isSupplierFiltered]
  );

  const rawSummary = useMemo(
    () =>
      computeExpenseBudgetBurnRate({
        org: scopedOrg,
        invoices: scopedInvoices,
        invoiceItems: snapshot.invoiceItems,
        payments: scopedPayments,
        monthKey: selectedMonthKey,
        includePendingPurchases,
      }),
    [
      scopedOrg,
      scopedInvoices,
      snapshot.invoiceItems,
      scopedPayments,
      selectedMonthKey,
      includePendingPurchases,
    ]
  );

  const matchesDepartmentId = (item: {
    budgetId: string;
    isUnallocatedFallback?: boolean;
  }) => {
    if (!isDepartmentFiltered) return true;
    if (selectedDepartmentId === UNALLOCATED_DEPARTMENT_ID) {
      return Boolean(item.isUnallocatedFallback) || item.budgetId === 'unallocated';
    }
    return item.budgetId === selectedDepartmentId;
  };

  const summary = useMemo(() => {
    if (!isDepartmentFiltered) return rawSummary;
    const filteredItems = rawSummary.items.filter(matchesDepartmentId);
    const totalMonthlyBudgetSar = round2(
      filteredItems.reduce((s, i) => s + Math.max(0, i.monthlyLimitSar), 0)
    );
    const totalActualExpensesSar = round2(
      filteredItems.reduce((s, i) => s + i.actualSpentSar, 0)
    );
    const remainingBudgetSar = round2(
      totalMonthlyBudgetSar - totalActualExpensesSar
    );
    const overallBurnRatePct =
      totalMonthlyBudgetSar > 0
        ? round2((totalActualExpensesSar / totalMonthlyBudgetSar) * 100)
        : totalActualExpensesSar > 0
        ? 100
        : 0;
    const dailyOverallBurnRateSar = round2(
      totalActualExpensesSar / Math.max(1, rawSummary.elapsedDays)
    );
    const projectedMonthEndTotalSar = round2(
      dailyOverallBurnRateSar * rawSummary.totalDaysInMonth
    );
    const projectedOverallBurnRatePct =
      totalMonthlyBudgetSar > 0
        ? round2((projectedMonthEndTotalSar / totalMonthlyBudgetSar) * 100)
        : null;

    return {
      ...rawSummary,
      totalMonthlyBudgetSar,
      totalActualExpensesSar,
      remainingBudgetSar,
      overallBurnRatePct,
      dailyOverallBurnRateSar,
      projectedMonthEndTotalSar,
      projectedOverallBurnRatePct,
      overallStatus: classifyLocalBurnStatus(
        totalActualExpensesSar,
        totalMonthlyBudgetSar
      ),
      healthyCount: filteredItems.filter((i) => i.status === 'healthy').length,
      warningCount: filteredItems.filter((i) => i.status === 'warning').length,
      exceededCount: filteredItems.filter((i) => i.status === 'exceeded').length,
      unbudgetedCount: filteredItems.filter((i) => i.status === 'unbudgeted')
        .length,
      items: filteredItems,
    };
  }, [rawSummary, isDepartmentFiltered, selectedDepartmentId]);

  const rawMomComparison = useMemo(
    () =>
      computeExpenseBudgetMoMComparison({
        org: scopedOrg,
        invoices: scopedInvoices,
        invoiceItems: snapshot.invoiceItems,
        payments: scopedPayments,
        monthKey: rawSummary.monthKey,
        includePendingPurchases,
      }),
    [
      scopedOrg,
      scopedInvoices,
      snapshot.invoiceItems,
      scopedPayments,
      rawSummary.monthKey,
      includePendingPurchases,
    ]
  );

  const momComparison = useMemo(() => {
    if (!isDepartmentFiltered) return rawMomComparison;
    const categories = rawMomComparison.categories.filter(matchesDepartmentId);
    const totalMonthlyBudgetSar = round2(
      categories.reduce((s, c) => s + Math.max(0, c.monthlyLimitSar), 0)
    );
    const currentTotalActualSar = round2(
      categories.reduce((s, c) => s + c.currentActualSar, 0)
    );
    const previousTotalActualSar = round2(
      categories.reduce((s, c) => s + c.previousActualSar, 0)
    );
    const totalDeltaSar = round2(currentTotalActualSar - previousTotalActualSar);
    const totalDeltaPct =
      previousTotalActualSar > 0
        ? round2((totalDeltaSar / previousTotalActualSar) * 100)
        : null;
    const currentBurnRatePct =
      totalMonthlyBudgetSar > 0
        ? round2((currentTotalActualSar / totalMonthlyBudgetSar) * 100)
        : currentTotalActualSar > 0
        ? 100
        : 0;
    const previousBurnRatePct =
      totalMonthlyBudgetSar > 0
        ? round2((previousTotalActualSar / totalMonthlyBudgetSar) * 100)
        : previousTotalActualSar > 0
        ? 100
        : 0;
    const burnRateDeltaPctPts = round2(currentBurnRatePct - previousBurnRatePct);
    const currentRemainingSar = round2(
      totalMonthlyBudgetSar - currentTotalActualSar
    );
    const previousRemainingSar = round2(
      totalMonthlyBudgetSar - previousTotalActualSar
    );

    return {
      ...rawMomComparison,
      totalMonthlyBudgetSar,
      currentTotalActualSar,
      previousTotalActualSar,
      totalDeltaSar,
      totalDeltaPct,
      currentBurnRatePct,
      previousBurnRatePct,
      burnRateDeltaPctPts,
      currentRemainingSar,
      previousRemainingSar,
      headroomDeltaSar: round2(currentRemainingSar - previousRemainingSar),
      currentExceededCount: categories.filter(
        (c) => c.currentStatus === 'exceeded'
      ).length,
      previousExceededCount: categories.filter(
        (c) => c.previousStatus === 'exceeded'
      ).length,
      improvedCategoriesCount: categories.filter(
        (c) => c.trend === 'decreased'
      ).length,
      worsenedCategoriesCount: categories.filter(
        (c) => c.trend === 'increased' || c.trend === 'new_spend'
      ).length,
      categories,
    };
  }, [rawMomComparison, isDepartmentFiltered, selectedDepartmentId]);

  const rawQoqComparison = useMemo(
    () =>
      computeExpenseBudgetQoQComparison({
        org: scopedOrg,
        invoices: scopedInvoices,
        invoiceItems: snapshot.invoiceItems,
        payments: scopedPayments,
        quarterKey: selectedQuarterKey,
        includePendingPurchases,
      }),
    [
      scopedOrg,
      scopedInvoices,
      snapshot.invoiceItems,
      scopedPayments,
      selectedQuarterKey,
      includePendingPurchases,
    ]
  );

  const qoqComparison = useMemo(() => {
    if (!isDepartmentFiltered) return rawQoqComparison;
    const categories = rawQoqComparison.categories.filter(matchesDepartmentId);
    const totalQuarterlyBudgetSar = round2(
      categories.reduce((s, c) => s + Math.max(0, c.quarterlyLimitSar), 0)
    );
    const currentTotalActualSar = round2(
      categories.reduce((s, c) => s + c.currentActualSar, 0)
    );
    const previousTotalActualSar = round2(
      categories.reduce((s, c) => s + c.previousActualSar, 0)
    );
    const totalDeltaSar = round2(currentTotalActualSar - previousTotalActualSar);
    const totalDeltaPct =
      previousTotalActualSar > 0
        ? round2((totalDeltaSar / previousTotalActualSar) * 100)
        : null;
    const currentBurnRatePct =
      totalQuarterlyBudgetSar > 0
        ? round2((currentTotalActualSar / totalQuarterlyBudgetSar) * 100)
        : currentTotalActualSar > 0
        ? 100
        : 0;
    const previousBurnRatePct =
      totalQuarterlyBudgetSar > 0
        ? round2((previousTotalActualSar / totalQuarterlyBudgetSar) * 100)
        : previousTotalActualSar > 0
        ? 100
        : 0;
    const burnRateDeltaPctPts = round2(currentBurnRatePct - previousBurnRatePct);
    const currentRemainingSar = round2(
      totalQuarterlyBudgetSar - currentTotalActualSar
    );
    const previousRemainingSar = round2(
      totalQuarterlyBudgetSar - previousTotalActualSar
    );

    const monthDeptActual = (monthKey: string): number => {
      const mBurn = computeExpenseBudgetBurnRate({
        org: scopedOrg,
        invoices: scopedInvoices,
        invoiceItems: snapshot.invoiceItems,
        payments: scopedPayments,
        monthKey,
        includePendingPurchases,
      });
      return round2(
        mBurn.items
          .filter(matchesDepartmentId)
          .reduce((s, i) => s + i.actualSpentSar, 0)
      );
    };

    const monthlyBreakdown = rawQoqComparison.monthlyBreakdown.map((m) => ({
      ...m,
      currentActualSar: monthDeptActual(m.currentMonthKey),
      previousActualSar: monthDeptActual(m.previousMonthKey),
    }));

    return {
      ...rawQoqComparison,
      totalQuarterlyBudgetSar,
      currentTotalActualSar,
      previousTotalActualSar,
      totalDeltaSar,
      totalDeltaPct,
      currentBurnRatePct,
      previousBurnRatePct,
      burnRateDeltaPctPts,
      currentRemainingSar,
      previousRemainingSar,
      headroomDeltaSar: round2(currentRemainingSar - previousRemainingSar),
      currentExceededCount: categories.filter(
        (c) => c.currentStatus === 'exceeded'
      ).length,
      previousExceededCount: categories.filter(
        (c) => c.previousStatus === 'exceeded'
      ).length,
      improvedCategoriesCount: categories.filter(
        (c) => c.trend === 'decreased'
      ).length,
      worsenedCategoriesCount: categories.filter(
        (c) => c.trend === 'increased' || c.trend === 'new_spend'
      ).length,
      monthlyBreakdown,
      categories,
    };
  }, [
    rawQoqComparison,
    isDepartmentFiltered,
    selectedDepartmentId,
    scopedOrg,
    scopedInvoices,
    snapshot.invoiceItems,
    scopedPayments,
    includePendingPurchases,
  ]);

  useEffect(() => {
    if (
      selectedMonthKey &&
      !summary.availableMonths.some((m) => m.monthKey === selectedMonthKey)
    ) {
      setSelectedMonthKey(undefined);
    }
  }, [selectedMonthKey, summary.availableMonths]);

  useEffect(() => {
    if (
      selectedQuarterKey &&
      !qoqComparison.availableQuarters.some(
        (q) => q.quarterKey === selectedQuarterKey
      )
    ) {
      setSelectedQuarterKey(undefined);
    }
  }, [selectedQuarterKey, qoqComparison.availableQuarters]);

  const renderSignedSar = (amount: number, showPlus = false) => {
    const absText = Math.abs(amount).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    const sign = amount < 0 ? '-' : amount > 0 && showPlus ? '+' : '';
    return (
      <span className="inline-flex items-baseline gap-1 tabular-nums whitespace-nowrap">
        <bdi dir="ltr">{`${sign}${absText}`}</bdi>
        <span>ر.س</span>
      </span>
    );
  };

  const handleOpenEditor = () => {
    setDraftRows(toDraftRows(snapshot.organization.expenseBudgets || []));
    setSaveError(null);
    setSavedNotice(false);
    setIsEditing((prev) => !prev);
  };

  const handleAddDraftRow = () => {
    const trimmedName = newName.trim();
    if (!trimmedName) {
      setSaveError('يرجى إدخال اسم بند المصروفات قبل إضافته.');
      return;
    }
    setSaveError(null);
    const parsedLimit = Math.max(0, Number(newLimitSar) || 0);
    const parsedActual =
      newSourceType === 'operating'
        ? Math.max(0, Number(newManualActual) || 0)
        : 0;
    const row: BudgetDraftRow = {
      id: `bgt_custom_${Date.now()}`,
      name: trimmedName,
      monthlyLimitSar: String(round2(parsedLimit)),
      sourceType: newSourceType,
      keywordsText: newKeywords.trim(),
      manualActualSar: String(round2(parsedActual)),
    };
    setDraftRows((prev) => [...prev, row]);
    setNewName('');
    setNewLimitSar('2000');
    setNewKeywords('');
    setNewManualActual('0');
  };

  const handleSaveBudgets = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEditBudgets) return;
    setSaveError(null);
    setSavedNotice(false);

    const payload: ExpenseBudgetCategory[] = draftRows
      .map((row) => {
        const cleanName = row.name.trim();
        if (!cleanName) return null;
        const limitNum = Number(row.monthlyLimitSar);
        const manualNum = Number(row.manualActualSar);
        const keywords = row.keywordsText
          .split(/[،,]+/)
          .map((k) => k.trim())
          .filter((k) => k.length > 0);
        return {
          id: row.id,
          name: cleanName,
          monthlyLimitSar:
            Number.isFinite(limitNum) && limitNum >= 0 ? round2(limitNum) : 0,
          sourceType: row.sourceType,
          keywords,
          ...(row.sourceType === 'operating'
            ? {
                manualActualSar:
                  Number.isFinite(manualNum) && manualNum >= 0
                    ? round2(manualNum)
                    : 0,
              }
            : {}),
        };
      })
      .filter((x): x is ExpenseBudgetCategory => x !== null);

    if (payload.length === 0) {
      setSaveError('يجب الإبقاء على بند ميزانية واحد على الأقل.');
      return;
    }

    setIsSaving(true);
    try {
      await onUpdateExpenseBudgets(payload);
      setSavedNotice(true);
      setIsEditing(false);
    } catch (err) {
      setSaveError((err as Error).message);
    } finally {
      setIsSaving(false);
    }
  };

  const overallStyle = STATUS_BADGE_MAP[summary.overallStatus];
  const draftTotalLimitSar = round2(
    draftRows.reduce((s, r) => s + Math.max(0, Number(r.monthlyLimitSar) || 0), 0)
  );

  return (
    <section
      id="expense-budget-burn-section"
      aria-label="مؤشر استهلاك الميزانية الشهرية للمصروفات"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
    >
      {/* Header */}
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-2.5">
          <Gauge className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                سقوف الميزانية الشهرية ومؤشر الاستهلاك (Budget Burn Rate)
              </h3>
              <span
                className={`px-2 py-0.5 text-[11px] font-medium rounded-md border ${overallStyle.badgeClass}`}
              >
                {overallStyle.label}
              </span>
              {activeFilterLabel && (
                <span className="px-2 py-0.5 text-[11px] font-medium rounded-md border bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800">
                  مصفّى: {activeFilterLabel}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              مقارنة مباشرة بين السقف الشهري المعتمد لكل بند مصروفات والإنفاق الفعلي (شامل الضريبة ورسوم البوابات).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1.5">
            <label
              htmlFor="budget-month-select"
              className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap"
            >
              الشهر:
            </label>
            <select
              id="budget-month-select"
              value={summary.monthKey}
              onChange={(e) => setSelectedMonthKey(e.target.value)}
              className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-slate-800 dark:text-slate-100"
            >
              {summary.availableMonths.map((m) => (
                <option key={m.monthKey} value={m.monthKey}>
                  {m.monthLabelAr} ({m.monthKey})
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            disabled={!canEditBudgets}
            onClick={handleOpenEditor}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border inline-flex items-center gap-1.5 whitespace-nowrap ${
              isEditing
                ? 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200'
                : 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50'
            } disabled:opacity-50`}
          >
            {isEditing ? (
              <>
                <X className="w-3.5 h-3.5" />
                <span>إغلاق المحرر</span>
              </>
            ) : (
              <>
                <Pencil className="w-3.5 h-3.5" />
                <span>تعديل سقوف الميزانية</span>
              </>
            )}
          </button>

          <ExportPdfButton
            label="تصدير PDF"
            variant="soft"
            getSpec={() =>
              buildExpenseBudgetPdfReport(snapshot, summary, momComparison)
            }
            onExportPdf={onExportPdf}
          />
        </div>
      </div>

      <div className="p-5 space-y-5">
        {/* Pending purchases filter & role note */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={includePendingPurchases}
              onChange={(e) => setIncludePendingPurchases(e.target.checked)}
              className="rounded border-slate-300 dark:border-slate-600 text-emerald-700 focus:ring-emerald-600"
            />
            <span>احتساب فواتير المشتريات المعلقة قيد المراجعة ضمن المصروف الفعلي</span>
          </label>

          <div className="text-slate-500 dark:text-slate-400 tabular-nums">
            مؤشر التقدم الزمني للشهر: يوم {summary.elapsedDays} من{' '}
            {summary.totalDaysInMonth} ({summary.monthProgressPct.toFixed(0)}%)
          </div>
        </div>

        {!canEditBudgets && (
          <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-300 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
            <span>
              تعديل سقوف الميزانية متاح لدور المالك أو المحاسب فقط.
            </span>
          </div>
        )}

        {savedNotice && (
          <div
            role="status"
            className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <span>تم حفظ سقوف الميزانية الشهرية وتحديث مؤشرات الاستهلاك بنجاح.</span>
          </div>
        )}

        {(() => {
          const exceededItems = summary.items.filter(
            (i) => !i.isUnallocatedFallback && i.monthlyLimitSar > 0 && i.burnRatePct >= 100
          );
          if (exceededItems.length === 0) return null;
          const totalOverage = round2(
            exceededItems.reduce((s, i) => s + Math.abs(i.remainingSar), 0)
          );
          return (
            <div
              role="alert"
              data-testid="budget-exceeded-cfo-banner"
              className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
            >
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="w-4 h-4 text-red-700 dark:text-red-400 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-red-900 dark:text-red-200">
                    إشعار تصعيد للمدير المالي: تجاوز سقف الميزانية بنسبة 100%+ في{' '}
                    {exceededItems.length}{' '}
                    {exceededItems.length === 1 ? 'بند' : 'بنود'}
                  </div>
                  <div className="text-red-800 dark:text-red-300 mt-0.5 tabular-nums">
                    {exceededItems
                      .map(
                        (i) =>
                          `${i.name} (${i.burnRatePct.toFixed(1)}% · فائض ${formatSar(Math.abs(i.remainingSar))})`
                      )
                      .join(' — ')}{' '}
                    · إجمالي التجاوز: <strong>{formatSar(totalOverage)}</strong>
                  </div>
                </div>
              </div>
              {canEditBudgets && !isEditing && (
                <button
                  type="button"
                  onClick={handleOpenEditor}
                  className="px-3 py-1.5 text-xs font-semibold bg-red-700 hover:bg-red-800 text-white rounded-lg whitespace-nowrap shrink-0"
                >
                  تعديل السقوف الآن
                </button>
              )}
            </div>
          );
        })()}

        {/* Top Summary KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              إجمالي السقف الشهري المعتمد
            </div>
            <div className="text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1 whitespace-nowrap">
              {formatSar(summary.totalMonthlyBudgetSar)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              {isDepartmentFiltered
                ? 'نطاق القسم / البند المحدد'
                : `موزع على ${snapshot.organization.expenseBudgets?.length || 0} بنود مصروفات`}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              المصروفات الفعلية للشهر
            </div>
            <div className="text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1 whitespace-nowrap">
              {formatSar(summary.totalActualExpensesSar)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
              متوسط الصرف اليومي: {formatSar(summary.dailyOverallBurnRateSar)} / يوم
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs text-slate-500 dark:text-slate-400">
                مؤشر استهلاك الميزانية
              </span>
              <Flame className={`w-4 h-4 ${overallStyle.textClass}`} />
            </div>
            <div
              className={`text-lg font-bold tabular-nums mt-1 whitespace-nowrap ${overallStyle.textClass}`}
            >
              {summary.overallBurnRatePct.toFixed(1)}%
            </div>
            <div className="mt-2 h-1.5 w-full bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${overallStyle.barClass}`}
                style={{
                  width: `${Math.min(100, Math.max(0, summary.overallBurnRatePct))}%`,
                }}
              />
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {summary.remainingBudgetSar >= 0
                ? 'الرصيد المتبقي من الميزانية'
                : 'إجمالي التجاوز عن السقف'}
            </div>
            <div
              className={`text-lg font-bold mt-1 ${
                summary.remainingBudgetSar >= 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-red-700 dark:text-red-400'
              }`}
            >
              {renderSignedSar(summary.remainingBudgetSar)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              {summary.exceededCount > 0 ? (
                <span className="text-red-700 dark:text-red-400 font-medium">
                  {summary.exceededCount} بنود متجاوزة · {summary.warningCount} تحذير
                </span>
              ) : summary.warningCount > 0 ? (
                <span className="text-amber-700 dark:text-amber-400 font-medium">
                  {summary.warningCount} بنود تقترب من السقف
                </span>
              ) : (
                <span>جميع البنود ضمن الحدود الآمنة</span>
              )}
            </div>
          </div>
        </div>

        {/* Inline Budget Cap Editor */}
        {isEditing && (
          <form
            onSubmit={handleSaveBudgets}
            aria-label="محرر سقوف الميزانية الشهرية"
            className="p-4 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/40 dark:bg-emerald-950/20 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  تعيين وتعديل السقف الشهري لكل بند مصروفات
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                  تُطابق بنود المشتريات تلقائياً عبر الكلمات المفتاحية أو اسم الصنف/المورد، وتُحتسب عمولات الدفع مباشرة من المدفوعات.
                </p>
              </div>
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                مجموع السقوف المقترح: {formatSar(draftTotalLimitSar)}
              </div>
            </div>

            {saveError && (
              <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-300">
                {saveError}
              </div>
            )}

            <div className="overflow-x-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg">
              <table className="w-full min-w-[760px] text-right border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-3">اسم البند</th>
                    <th className="py-2.5 px-3">مصدر الاحتساب</th>
                    <th className="py-2.5 px-3">السقف الشهري (ر.س)</th>
                    <th className="py-2.5 px-3">مصروف فعلي يدوي (للتشغيلية)</th>
                    <th className="py-2.5 px-3">كلمات المطابقة المفتاحية</th>
                    <th className="py-2.5 px-3 text-center">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {draftRows.map((row) => (
                    <tr key={row.id}>
                      <td className="py-2.5 px-3">
                        <input
                          type="text"
                          aria-label={`اسم بند ${row.name}`}
                          value={row.name}
                          onChange={(e) =>
                            setDraftRows((prev) =>
                              prev.map((r) =>
                                r.id === row.id
                                  ? { ...r, name: e.target.value }
                                  : r
                              )
                            )
                          }
                          className="w-full min-w-[160px] px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs"
                        />
                      </td>
                      <td className="py-2.5 px-3">
                        <select
                          aria-label={`مصدر احتساب ${row.name}`}
                          value={row.sourceType}
                          onChange={(e) =>
                            setDraftRows((prev) =>
                              prev.map((r) =>
                                r.id === row.id
                                  ? {
                                      ...r,
                                      sourceType: e.target
                                        .value as ExpenseBudgetSourceType,
                                    }
                                  : r
                              )
                            )
                          }
                          className="px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs"
                        >
                          <option value="purchases">مشتريات وموردون</option>
                          <option value="gateway_fees">عمولات بوابات الدفع</option>
                          <option value="operating">مصاريف تشغيلية ثابتة</option>
                        </select>
                      </td>
                      <td className="py-2.5 px-3">
                        <input
                          type="number"
                          min="0"
                          step="50"
                          aria-label={`السقف الشهري لبند ${row.name}`}
                          value={row.monthlyLimitSar}
                          onChange={(e) =>
                            setDraftRows((prev) =>
                              prev.map((r) =>
                                r.id === row.id
                                  ? { ...r, monthlyLimitSar: e.target.value }
                                  : r
                              )
                            )
                          }
                          className="w-28 px-2.5 py-1.5 font-mono tabular-nums border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs"
                        />
                      </td>
                      <td className="py-2.5 px-3">
                        <input
                          type="number"
                          min="0"
                          step="50"
                          disabled={row.sourceType !== 'operating'}
                          aria-label={`المصروف التشغيلي الفعلي لبند ${row.name}`}
                          value={
                            row.sourceType === 'operating'
                              ? row.manualActualSar
                              : '0'
                          }
                          onChange={(e) =>
                            setDraftRows((prev) =>
                              prev.map((r) =>
                                r.id === row.id
                                  ? { ...r, manualActualSar: e.target.value }
                                  : r
                              )
                            )
                          }
                          className="w-28 px-2.5 py-1.5 font-mono tabular-nums border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs disabled:bg-slate-50 dark:disabled:bg-slate-900 disabled:text-slate-400"
                        />
                      </td>
                      <td className="py-2.5 px-3">
                        <input
                          type="text"
                          aria-label={`كلمات المطابقة لبند ${row.name}`}
                          value={row.keywordsText}
                          onChange={(e) =>
                            setDraftRows((prev) =>
                              prev.map((r) =>
                                r.id === row.id
                                  ? { ...r, keywordsText: e.target.value }
                                  : r
                              )
                            )
                          }
                          placeholder="مثال: بن، قهوة، إثيوبية"
                          className="w-full min-w-[160px] px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg text-xs"
                        />
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <button
                          type="button"
                          onClick={() =>
                            setDraftRows((prev) =>
                              prev.filter((r) => r.id !== row.id)
                            )
                          }
                          disabled={draftRows.length <= 1}
                          aria-label={`حذف بند ${row.name}`}
                          className="p-1.5 text-slate-400 hover:text-red-700 dark:hover:text-red-400 disabled:opacity-30"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Add New Expense Budget Category */}
            <div className="p-3 bg-white dark:bg-slate-900 border border-dashed border-slate-300 dark:border-slate-700 rounded-lg space-y-2.5">
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                إضافة بند ميزانية شهري جديد
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 items-end">
                <div className="lg:col-span-2">
                  <label
                    htmlFor="new-budget-name"
                    className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1"
                  >
                    اسم البند
                  </label>
                  <input
                    id="new-budget-name"
                    type="text"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="مثال: الصيانة والكهرباء"
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg"
                  />
                </div>

                <div>
                  <label
                    htmlFor="new-budget-type"
                    className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1"
                  >
                    التصنيف
                  </label>
                  <select
                    id="new-budget-type"
                    value={newSourceType}
                    onChange={(e) =>
                      setNewSourceType(
                        e.target.value as ExpenseBudgetSourceType
                      )
                    }
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg"
                  >
                    <option value="purchases">مشتريات وموردون</option>
                    <option value="operating">مصاريف تشغيلية ثابتة</option>
                    <option value="gateway_fees">عمولات بوابات الدفع</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="new-budget-limit"
                    className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1"
                  >
                    السقف الشهري (ر.س)
                  </label>
                  <input
                    id="new-budget-limit"
                    type="number"
                    min="0"
                    step="50"
                    value={newLimitSar}
                    onChange={(e) => setNewLimitSar(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg"
                  />
                </div>

                <div>
                  <label
                    htmlFor="new-budget-actual"
                    className="block text-[11px] text-slate-600 dark:text-slate-400 mb-1"
                  >
                    {newSourceType === 'operating'
                      ? 'مصروف مسجل (ر.س)'
                      : 'كلمات مفتاحية'}
                  </label>
                  {newSourceType === 'operating' ? (
                    <input
                      id="new-budget-actual"
                      type="number"
                      min="0"
                      step="50"
                      value={newManualActual}
                      onChange={(e) => setNewManualActual(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg"
                    />
                  ) : (
                    <input
                      id="new-budget-actual"
                      type="text"
                      value={newKeywords}
                      onChange={(e) => setNewKeywords(e.target.value)}
                      placeholder="قهوة، أكواب..."
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg"
                    />
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleAddDraftRow}
                  className="px-3 py-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 border border-emerald-200 dark:border-emerald-800 rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إضافة البند</span>
                </button>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setIsEditing(false)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg inline-flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{isSaving ? 'جارٍ الحفظ...' : 'حفظ سقوف الميزانية'}</span>
              </button>
            </div>
          </form>
        )}

        {/* Per-Category Burn Rate Progress Bars */}
        <div className="space-y-3">
          {summary.items.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-700 rounded-xl">
              لم يتم تعيين بنود ميزانية شهرية بعد. اضغط على «تعديل سقوف الميزانية» لإضافة بنود المصروفات.
            </div>
          ) : (
            summary.items.map((item) => {
              const style = STATUS_BADGE_MAP[item.status];
              const barWidthPct = Math.min(100, Math.max(0, item.burnRatePct));
              const paceDelta = round2(
                item.burnRatePct - summary.monthProgressPct
              );

              return (
                <div
                  key={item.budgetId}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80 hover:border-slate-300 dark:hover:border-slate-700 transition-colors space-y-2.5"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {item.name}
                      </span>
                      <span className="px-2 py-0.5 text-[11px] font-medium bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-md">
                        {SOURCE_TYPE_LABELS[item.sourceType]}
                      </span>
                      <span
                        className={`px-2 py-0.5 text-[11px] font-medium rounded-md border inline-flex items-center gap-1 ${style.badgeClass}`}
                      >
                        {item.status === 'exceeded' && (
                          <AlertTriangle className="w-3 h-3" />
                        )}
                        <span>{style.label}</span>
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
                      <div>
                        <span className="text-slate-500 dark:text-slate-400">
                          الفعلي:{' '}
                        </span>
                        <strong className="text-slate-900 dark:text-slate-100">
                          {formatSar(item.actualSpentSar)}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-500 dark:text-slate-400">
                          السقف:{' '}
                        </span>
                        <strong className="text-slate-800 dark:text-slate-200">
                          {item.monthlyLimitSar > 0
                            ? formatSar(item.monthlyLimitSar)
                            : 'غير محدد'}
                        </strong>
                      </div>
                      <div className={`font-bold text-sm ${style.textClass}`}>
                        {item.burnRatePct.toFixed(1)}%
                      </div>
                    </div>
                  </div>

                  {/* Progress Track with Calendar Benchmark Marker */}
                  <div
                    className="relative h-2.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden border border-slate-200/60 dark:border-slate-700"
                    role="progressbar"
                    aria-label={`نسبة استهلاك ميزانية ${item.name}`}
                    aria-valuenow={Math.round(item.burnRatePct)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${style.barClass}`}
                      style={{ width: `${barWidthPct}%` }}
                    />
                    {summary.monthProgressPct > 0 &&
                      summary.monthProgressPct < 100 && (
                        <div
                          title={`التقدم الزمني للشهر (${summary.monthProgressPct.toFixed(0)}%)`}
                          className="absolute top-0 bottom-0 w-0.5 bg-slate-700/70 dark:bg-slate-200/70"
                          style={{
                            insetInlineStart: `${summary.monthProgressPct}%`,
                          }}
                        />
                      )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    <div className="flex flex-wrap items-center gap-3">
                      <span>
                        {item.remainingSar >= 0 ? 'المتبقي: ' : 'تجاوز السقف بمقدار: '}
                        <strong
                          className={
                            item.remainingSar >= 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-red-700 dark:text-red-400'
                          }
                        >
                          {formatSar(Math.abs(item.remainingSar))}
                        </strong>
                      </span>
                      <span>
                        البنود المطابقة:{' '}
                        <strong className="text-slate-700 dark:text-slate-300">
                          {item.matchedEntriesCount}
                        </strong>
                      </span>
                      <span>
                        الصرف اليومي:{' '}
                        <strong className="text-slate-700 dark:text-slate-300">
                          {formatSar(item.dailyBurnRateSar)}
                        </strong>
                      </span>
                    </div>

                    {item.monthlyLimitSar > 0 && (
                      <div>
                        {item.burnRatePct > 0 && summary.monthProgressPct < 100 ? (
                          <span>
                            مقارنة بمرور الشهر:{' '}
                            <strong
                              className={
                                paceDelta > 15
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-slate-700 dark:text-slate-300'
                              }
                            >
                              <bdi dir="ltr">
                                {`${paceDelta >= 0 ? '+' : ''}${paceDelta.toFixed(1)}%`}
                              </bdi>
                            </strong>
                          </span>
                        ) : (
                          <span>
                            معدل الاستهلاك الشهري الكامل:{' '}
                            <strong className="text-slate-700 dark:text-slate-300">
                              {item.burnRatePct.toFixed(1)}%
                            </strong>
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Month-over-Month (MoM) Budget Performance Comparison */}
        <div
          aria-label="مقارنة أداء الميزانية مع الشهر السابق"
          className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-start gap-2">
              <CalendarClock className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    مقارنة أداء الميزانية مع الشهر السابق
                  </h4>
                  <span className="px-2 py-0.5 text-[11px] font-medium rounded-md border bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 tabular-nums">
                    {momComparison.currentMonthLabelAr} مقابل{' '}
                    {momComparison.previousMonthLabelAr}
                  </span>
                  {momComparison.previousDataSource === 'historical_benchmark' && (
                    <span className="px-2 py-0.5 text-[11px] font-medium rounded-md border bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300">
                      مبني على المرجع التاريخي للشهر السابق
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  قياس التغير الشهري في الإنفاق الفعلي، معدل استهلاك السقف، والوفورات المحققة لكل بند مصروفات.
                </p>
              </div>
            </div>
          </div>

          {/* 4 MoM Delta KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                تغير إجمالي الإنفاق الفعلي
              </div>
              <div
                className={`text-base font-bold mt-1 flex items-center gap-1 tabular-nums ${
                  Math.abs(momComparison.totalDeltaSar) < 0.01
                    ? 'text-slate-700 dark:text-slate-200'
                    : momComparison.totalDeltaSar < 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-red-700 dark:text-red-400'
                }`}
              >
                {Math.abs(momComparison.totalDeltaSar) < 0.01 ? (
                  <Minus className="w-4 h-4 shrink-0" />
                ) : momComparison.totalDeltaSar < 0 ? (
                  <ArrowDownRight className="w-4 h-4 shrink-0" />
                ) : (
                  <ArrowUpRight className="w-4 h-4 shrink-0" />
                )}
                <span>{renderSignedSar(momComparison.totalDeltaSar, true)}</span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                {momComparison.totalDeltaPct !== null ? (
                  <span>
                    <bdi dir="ltr">
                      {`${momComparison.totalDeltaPct > 0 ? '+' : ''}${momComparison.totalDeltaPct.toFixed(1)}%`}
                    </bdi>{' '}
                    عن {momComparison.previousMonthLabelAr} (
                    {formatSar(momComparison.previousTotalActualSar)})
                  </span>
                ) : (
                  <span>لا توجد مصروفات مسجلة في {momComparison.previousMonthLabelAr}</span>
                )}
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                تغير نسبة استهلاك الميزانية
              </div>
              <div
                className={`text-base font-bold mt-1 tabular-nums ${
                  Math.abs(momComparison.burnRateDeltaPctPts) < 0.05
                    ? 'text-slate-700 dark:text-slate-200'
                    : momComparison.burnRateDeltaPctPts < 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-red-700 dark:text-red-400'
                }`}
              >
                <bdi dir="ltr">
                  {`${momComparison.burnRateDeltaPctPts > 0 ? '+' : ''}${momComparison.burnRateDeltaPctPts.toFixed(1)}%`}
                </bdi>{' '}
                <span className="text-xs font-medium">نقطة</span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                الحالي {momComparison.currentBurnRatePct.toFixed(1)}% مقابل السابق{' '}
                {momComparison.previousBurnRatePct.toFixed(1)}%
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                الفرق في المتبقي من السقف
              </div>
              <div
                className={`text-base font-bold mt-1 tabular-nums ${
                  Math.abs(momComparison.headroomDeltaSar) < 0.01
                    ? 'text-slate-700 dark:text-slate-200'
                    : momComparison.headroomDeltaSar > 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-red-700 dark:text-red-400'
                }`}
              >
                {renderSignedSar(momComparison.headroomDeltaSar, true)}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                {momComparison.headroomDeltaSar >= 0
                  ? 'تحسن في هامش الميزانية المتاح'
                  : 'تراجع في هامش الميزانية المتاح'}
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                أداء البنود مقارنة بالشهر السابق
              </div>
              <div className="text-base font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
                <span className="text-emerald-700 dark:text-emerald-400">
                  {momComparison.improvedCategoriesCount} انخفاض
                </span>
                <span className="text-slate-400 mx-1.5">/</span>
                <span className="text-red-700 dark:text-red-400">
                  {momComparison.worsenedCategoriesCount} ارتفاع
                </span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                بنود متجاوزة للسقف: {momComparison.currentExceededCount} (السابق:{' '}
                {momComparison.previousExceededCount})
              </div>
            </div>
          </div>

          {/* Macro SVG Comparison Chart + Per-Category Visual Table */}
          {momComparison.categories.length > 0 && (() => {
            const maxVal = Math.max(
              1,
              momComparison.totalMonthlyBudgetSar,
              momComparison.currentTotalActualSar,
              momComparison.previousTotalActualSar
            );
            const chartW = 340;
            const chartH = 210;
            const padTop = 26;
            const padBottom = 38;
            const padLeft = 18;
            const padRight = 56;
            const plotW = chartW - padLeft - padRight;
            const plotH = chartH - padTop - padBottom;
            const baseY = padTop + plotH;

            const barItems = [
              {
                key: 'cap',
                label: 'السقف المعتمد',
                val: momComparison.totalMonthlyBudgetSar,
                fill: isDark ? '#60a5fa' : '#2563eb',
              },
              {
                key: 'prev',
                label: momComparison.previousMonthLabelAr,
                val: momComparison.previousTotalActualSar,
                fill: isDark ? '#94a3b8' : '#64748b',
              },
              {
                key: 'curr',
                label: momComparison.currentMonthLabelAr,
                val: momComparison.currentTotalActualSar,
                fill:
                  momComparison.currentBurnRatePct >= 100
                    ? isDark
                      ? '#f87171'
                      : '#dc2626'
                    : isDark
                    ? '#34d399'
                    : '#059669',
              },
            ];
            const slotW = plotW / barItems.length;
            const barW = Math.min(44, slotW * 0.48);

            const maxCatScale = Math.max(
              1,
              ...momComparison.categories.map((c) =>
                Math.max(
                  c.monthlyLimitSar,
                  c.currentActualSar,
                  c.previousActualSar
                )
              )
            );

            return (
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
                {/* Macro SVG Bar Chart */}
                <div className="xl:col-span-4 p-4 rounded-xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 flex flex-col justify-between">
                  <div>
                    <h5 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      مقارنة الإجمالي مقابل السقف الشهري
                    </h5>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      الإنفاق الفعلي للشهرين مقارنةً بسقف الميزانية
                    </p>
                  </div>

                  <svg
                    viewBox={`0 0 ${chartW} ${chartH}`}
                    className="w-full h-auto mt-3"
                    role="img"
                    aria-label="رسم بياني لمقارنة إجمالي الميزانية مع الشهر السابق"
                  >
                    {[0, 0.5, 1].map((ratio) => {
                      const y = round2(baseY - ratio * plotH);
                      const tickVal = Math.round(maxVal * ratio);
                      return (
                        <g key={ratio}>
                          <line
                            x1={padLeft}
                            y1={y}
                            x2={chartW - padRight}
                            y2={y}
                            stroke={isDark ? '#334155' : '#e2e8f0'}
                            strokeDasharray={ratio === 0 ? undefined : '3 3'}
                            strokeWidth="1"
                          />
                          <text
                            x={chartW - padRight + 6}
                            y={y + 4}
                            textAnchor="start"
                            fontSize="10"
                            fill={isDark ? '#94a3b8' : '#64748b'}
                          >
                            {tickVal >= 1000
                              ? `${(tickVal / 1000).toFixed(1)}k`
                              : tickVal}
                          </text>
                        </g>
                      );
                    })}

                    {barItems.map((item, idx) => {
                      const cx = padLeft + idx * slotW + slotW / 2;
                      const h = Math.max(4, round2((item.val / maxVal) * plotH));
                      const y = round2(baseY - h);
                      return (
                        <g key={item.key}>
                          <rect
                            x={cx - barW / 2}
                            y={y}
                            width={barW}
                            height={h}
                            rx={5}
                            fill={item.fill}
                          />
                          <text
                            x={cx}
                            y={Math.max(12, y - 6)}
                            textAnchor="middle"
                            fontSize="10"
                            fontWeight="600"
                            fill={isDark ? '#e2e8f0' : '#0f172a'}
                          >
                            {item.val.toLocaleString('en-US', {
                              maximumFractionDigits: 0,
                            })}
                          </text>
                          <text
                            x={cx}
                            y={baseY + 18}
                            textAnchor="middle"
                            fontSize="10"
                            fill={isDark ? '#cbd5e1' : '#334155'}
                          >
                            {item.label}
                          </text>
                        </g>
                      );
                    })}
                  </svg>

                  <div className="flex flex-wrap items-center justify-center gap-3 text-[11px] text-slate-600 dark:text-slate-300 pt-2 border-t border-slate-200/70 dark:border-slate-700/70">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className={`w-2.5 h-2.5 rounded-xs ${
                          momComparison.currentBurnRatePct >= 100
                            ? 'bg-red-600 dark:bg-red-400'
                            : 'bg-emerald-600 dark:bg-emerald-400'
                        }`}
                      />
                      <span>الشهر الحالي</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-xs bg-slate-500 dark:bg-slate-400" />
                      <span>الشهر السابق</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-xs bg-blue-600 dark:bg-blue-400" />
                      <span>السقف المعتمد</span>
                    </span>
                  </div>
                </div>

                {/* Per-Category MoM Visual Bars & Table */}
                <div className="xl:col-span-8 overflow-x-auto border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-900">
                  <table className="w-full min-w-[640px] text-right border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-xs font-medium text-slate-500 dark:text-slate-400">
                        <th className="py-2.5 px-3">بند المصروفات</th>
                        <th className="py-2.5 px-3">مقارنة مرئية</th>
                        <th className="py-2.5 px-3 whitespace-nowrap">
                          {momComparison.previousMonthLabelAr}
                        </th>
                        <th className="py-2.5 px-3 whitespace-nowrap">
                          {momComparison.currentMonthLabelAr}
                        </th>
                        <th className="py-2.5 px-3 whitespace-nowrap">
                          التغير الشهري
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                      {momComparison.categories.map((cat) => {
                        const currWidthPct = Math.min(
                          100,
                          round2((cat.currentActualSar / maxCatScale) * 100)
                        );
                        const prevWidthPct = Math.min(
                          100,
                          round2((cat.previousActualSar / maxCatScale) * 100)
                        );
                        const capPct =
                          cat.monthlyLimitSar > 0
                            ? Math.min(
                                100,
                                round2((cat.monthlyLimitSar / maxCatScale) * 100)
                              )
                            : null;
                        const isDecrease = cat.deltaSar < -0.01;
                        const isIncrease = cat.deltaSar > 0.01;
                        const currBarColor =
                          cat.currentStatus === 'exceeded'
                            ? 'bg-red-600 dark:bg-red-500'
                            : cat.currentStatus === 'warning'
                            ? 'bg-amber-500'
                            : 'bg-emerald-600 dark:bg-emerald-500';

                        return (
                          <tr
                            key={cat.budgetId}
                            data-testid="budget-mom-row"
                            className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                          >
                            <td className="py-3 px-3">
                              <div className="font-medium text-slate-900 dark:text-slate-100">
                                {cat.name}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                                السقف:{' '}
                                {cat.monthlyLimitSar > 0
                                  ? formatSar(cat.monthlyLimitSar)
                                  : 'غير محدد'}
                              </div>
                            </td>

                            <td className="py-3 px-3 min-w-[160px]">
                              <div className="relative space-y-1.5 py-0.5">
                                {capPct !== null && (
                                  <div
                                    title={`السقف الشهري: ${formatSar(cat.monthlyLimitSar)}`}
                                    className="absolute top-0 bottom-0 w-0.5 bg-blue-600/70 dark:bg-blue-400/70 z-10"
                                    style={{ insetInlineStart: `${capPct}%` }}
                                  />
                                )}
                                <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${currBarColor}`}
                                    style={{ width: `${currWidthPct}%` }}
                                  />
                                </div>
                                <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                                  <div
                                    className="h-full rounded-full bg-slate-400 dark:bg-slate-500"
                                    style={{ width: `${prevWidthPct}%` }}
                                  />
                                </div>
                              </div>
                            </td>

                            <td className="py-3 px-3 tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-300">
                              <div>{formatSar(cat.previousActualSar)}</div>
                              {cat.monthlyLimitSar > 0 && (
                                <div className="text-[11px] text-slate-400 dark:text-slate-500">
                                  {cat.previousBurnRatePct.toFixed(0)}% من السقف
                                </div>
                              )}
                            </td>

                            <td className="py-3 px-3 tabular-nums whitespace-nowrap font-semibold text-slate-900 dark:text-slate-100">
                              <div>{formatSar(cat.currentActualSar)}</div>
                              {cat.monthlyLimitSar > 0 && (
                                <div className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                                  {cat.currentBurnRatePct.toFixed(0)}% من السقف
                                </div>
                              )}
                            </td>

                            <td className="py-3 px-3 tabular-nums whitespace-nowrap">
                              <div
                                className={`inline-flex items-center gap-0.5 font-semibold ${
                                  isDecrease
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : isIncrease
                                    ? 'text-red-700 dark:text-red-400'
                                    : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {isDecrease ? (
                                  <ArrowDownRight className="w-3.5 h-3.5 shrink-0" />
                                ) : isIncrease ? (
                                  <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                                ) : (
                                  <Minus className="w-3 h-3 shrink-0" />
                                )}
                                <span>{renderSignedSar(cat.deltaSar, true)}</span>
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                {cat.deltaPct !== null ? (
                                  <bdi dir="ltr">
                                    {`${cat.deltaPct > 0 ? '+' : ''}${cat.deltaPct.toFixed(1)}%`}
                                  </bdi>
                                ) : cat.trend === 'new_spend' ? (
                                  'صرف جديد هذا الشهر'
                                ) : (
                                  'بدون تغيير'
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}
        </div>

        {/* Quarter-over-Quarter (QoQ) Budget Performance Comparison */}
        <div
          id="budget-qoq-comparison"
          data-testid="budget-qoq-section"
          aria-label="مقارنة أداء الميزانية ربع السنوية مع الربع السابق"
          className="pt-5 border-t border-slate-200 dark:border-slate-800 space-y-4"
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-start gap-2">
              <CalendarClock className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    مقارنة أداء الميزانية ربع السنوية مع الربع السابق
                  </h4>
                  <span className="px-2 py-0.5 text-[11px] font-medium rounded-md border bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 tabular-nums">
                    {qoqComparison.currentQuarterLabelAr} مقابل{' '}
                    {qoqComparison.previousQuarterLabelAr}
                  </span>
                  {(qoqComparison.previousDataSource === 'historical_benchmark' ||
                    qoqComparison.previousDataSource === 'mixed') && (
                    <span className="px-2 py-0.5 text-[11px] font-medium rounded-md border bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300">
                      مبني على المرجع التاريخي للربع السابق
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  مقارنة تجميعية لأداء 3 أشهر من الميزانية المعتمدة مقابل الربع السابق مباشرةً مع الإيقاع الشهري لكل ربع.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5">
                <label
                  htmlFor="budget-quarter-select"
                  className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap"
                >
                  الربع المالي:
                </label>
                <select
                  id="budget-quarter-select"
                  value={qoqComparison.currentQuarterKey}
                  onChange={(e) => setSelectedQuarterKey(e.target.value)}
                  className="px-2.5 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg text-slate-800 dark:text-slate-100"
                >
                  {qoqComparison.availableQuarters.map((q) => (
                    <option key={q.quarterKey} value={q.quarterKey}>
                      {q.quarterLabelAr}
                    </option>
                  ))}
                </select>
              </div>

              <ExportPdfButton
                label="تصدير مقارنة الربع PDF"
                variant="soft"
                getSpec={() =>
                  buildQuarterlyBudgetPdfReport(snapshot, qoqComparison)
                }
                onExportPdf={onExportPdf}
              />
            </div>
          </div>

          {/* 4 QoQ Delta KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                تغير الإنفاق الفعلي الربع سنوي
              </div>
              <div
                className={`text-base font-bold mt-1 flex items-center gap-1 tabular-nums ${
                  Math.abs(qoqComparison.totalDeltaSar) < 0.01
                    ? 'text-slate-700 dark:text-slate-200'
                    : qoqComparison.totalDeltaSar < 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-red-700 dark:text-red-400'
                }`}
              >
                {Math.abs(qoqComparison.totalDeltaSar) < 0.01 ? (
                  <Minus className="w-4 h-4 shrink-0" />
                ) : qoqComparison.totalDeltaSar < 0 ? (
                  <ArrowDownRight className="w-4 h-4 shrink-0" />
                ) : (
                  <ArrowUpRight className="w-4 h-4 shrink-0" />
                )}
                <span>{renderSignedSar(qoqComparison.totalDeltaSar, true)}</span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                {qoqComparison.totalDeltaPct !== null ? (
                  <span>
                    <bdi dir="ltr">
                      {`${qoqComparison.totalDeltaPct > 0 ? '+' : ''}${qoqComparison.totalDeltaPct.toFixed(1)}%`}
                    </bdi>{' '}
                    عن {qoqComparison.previousQuarterLabelAr} (
                    {formatSar(qoqComparison.previousTotalActualSar)})
                  </span>
                ) : (
                  <span>
                    لا توجد مصروفات مسجلة في{' '}
                    {qoqComparison.previousQuarterLabelAr}
                  </span>
                )}
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                تغير استهلاك السقف الربع سنوي
              </div>
              <div
                className={`text-base font-bold mt-1 tabular-nums ${
                  Math.abs(qoqComparison.burnRateDeltaPctPts) < 0.05
                    ? 'text-slate-700 dark:text-slate-200'
                    : qoqComparison.burnRateDeltaPctPts < 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-red-700 dark:text-red-400'
                }`}
              >
                <bdi dir="ltr">
                  {`${qoqComparison.burnRateDeltaPctPts > 0 ? '+' : ''}${qoqComparison.burnRateDeltaPctPts.toFixed(1)}%`}
                </bdi>{' '}
                <span className="text-xs font-medium">نقطة</span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                الحالي {qoqComparison.currentBurnRatePct.toFixed(1)}% مقابل السابق{' '}
                {qoqComparison.previousBurnRatePct.toFixed(1)}%
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                الفرق في الرصيد الربع سنوي المتاح
              </div>
              <div
                className={`text-base font-bold mt-1 tabular-nums ${
                  Math.abs(qoqComparison.headroomDeltaSar) < 0.01
                    ? 'text-slate-700 dark:text-slate-200'
                    : qoqComparison.headroomDeltaSar > 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-red-700 dark:text-red-400'
                }`}
              >
                {renderSignedSar(qoqComparison.headroomDeltaSar, true)}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                السقف الربع سنوي: {formatSar(qoqComparison.totalQuarterlyBudgetSar)}
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                أداء البنود مقارنة بالربع السابق
              </div>
              <div className="text-base font-bold text-slate-900 dark:text-slate-100 mt-1 tabular-nums">
                <span className="text-emerald-700 dark:text-emerald-400">
                  {qoqComparison.improvedCategoriesCount} انخفاض
                </span>
                <span className="text-slate-400 mx-1.5">/</span>
                <span className="text-red-700 dark:text-red-400">
                  {qoqComparison.worsenedCategoriesCount} ارتفاع
                </span>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                بنود متجاوزة ربعياً: {qoqComparison.currentExceededCount} (السابق:{' '}
                {qoqComparison.previousExceededCount})
              </div>
            </div>
          </div>

          {/* Macro QoQ SVG Chart + 3-Month Rhythm + Per-Category Table */}
          {qoqComparison.categories.length > 0 && (() => {
            const maxVal = Math.max(
              1,
              qoqComparison.totalQuarterlyBudgetSar,
              qoqComparison.currentTotalActualSar,
              qoqComparison.previousTotalActualSar
            );
            const chartW = 340;
            const chartH = 205;
            const padTop = 26;
            const padBottom = 38;
            const padLeft = 18;
            const padRight = 56;
            const plotW = chartW - padLeft - padRight;
            const plotH = chartH - padTop - padBottom;
            const baseY = padTop + plotH;

            const barItems = [
              {
                key: 'q_cap',
                label: 'السقف الفصلي',
                val: qoqComparison.totalQuarterlyBudgetSar,
                fill: isDark ? '#60a5fa' : '#2563eb',
              },
              {
                key: 'q_prev',
                label: qoqComparison.previousQuarterKey,
                val: qoqComparison.previousTotalActualSar,
                fill: isDark ? '#94a3b8' : '#64748b',
              },
              {
                key: 'q_curr',
                label: qoqComparison.currentQuarterKey,
                val: qoqComparison.currentTotalActualSar,
                fill:
                  qoqComparison.currentBurnRatePct >= 100
                    ? isDark
                      ? '#f87171'
                      : '#dc2626'
                    : isDark
                    ? '#34d399'
                    : '#059669',
              },
            ];
            const slotW = plotW / barItems.length;
            const barW = Math.min(44, slotW * 0.48);

            const maxCatScale = Math.max(
              1,
              ...qoqComparison.categories.map((c) =>
                Math.max(
                  c.quarterlyLimitSar,
                  c.currentActualSar,
                  c.previousActualSar
                )
              )
            );

            return (
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
                {/* Left Column: Macro Chart + 3-Month Quarterly Rhythm */}
                <div className="xl:col-span-4 flex flex-col gap-3">
                  <div className="p-4 rounded-xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 flex flex-col justify-between">
                    <div>
                      <h5 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        مقارنة الإجمالي مقابل السقف الربع سنوي
                      </h5>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        الإنفاق الفعلي للربعين مقارنةً بسقف 3 أشهر
                      </p>
                    </div>

                    <svg
                      viewBox={`0 0 ${chartW} ${chartH}`}
                      className="w-full h-auto mt-3"
                      role="img"
                      aria-label="رسم بياني لمقارنة إجمالي الميزانية الربع سنوية مع الربع السابق"
                    >
                      {[0, 0.5, 1].map((ratio) => {
                        const y = round2(baseY - ratio * plotH);
                        const tickVal = Math.round(maxVal * ratio);
                        return (
                          <g key={ratio}>
                            <line
                              x1={padLeft}
                              y1={y}
                              x2={chartW - padRight}
                              y2={y}
                              stroke={isDark ? '#334155' : '#e2e8f0'}
                              strokeDasharray={ratio === 0 ? undefined : '3 3'}
                              strokeWidth="1"
                            />
                            <text
                              x={chartW - padRight + 6}
                              y={y + 4}
                              textAnchor="start"
                              fontSize="10"
                              fill={isDark ? '#94a3b8' : '#64748b'}
                            >
                              {tickVal >= 1000
                                ? `${(tickVal / 1000).toFixed(1)}k`
                                : tickVal}
                            </text>
                          </g>
                        );
                      })}

                      {barItems.map((item, idx) => {
                        const cx = padLeft + idx * slotW + slotW / 2;
                        const h = Math.max(
                          4,
                          round2((item.val / maxVal) * plotH)
                        );
                        const y = round2(baseY - h);
                        return (
                          <g key={item.key}>
                            <rect
                              x={cx - barW / 2}
                              y={y}
                              width={barW}
                              height={h}
                              rx={5}
                              fill={item.fill}
                            />
                            <text
                              x={cx}
                              y={Math.max(12, y - 6)}
                              textAnchor="middle"
                              fontSize="10"
                              fontWeight="600"
                              fill={isDark ? '#e2e8f0' : '#0f172a'}
                            >
                              {item.val.toLocaleString('en-US', {
                                maximumFractionDigits: 0,
                              })}
                            </text>
                            <text
                              x={cx}
                              y={baseY + 18}
                              textAnchor="middle"
                              fontSize="10"
                              fill={isDark ? '#cbd5e1' : '#334155'}
                            >
                              {item.label}
                            </text>
                          </g>
                        );
                      })}
                    </svg>

                    <div className="flex flex-wrap items-center justify-center gap-3 text-[11px] text-slate-600 dark:text-slate-300 pt-2 border-t border-slate-200/70 dark:border-slate-700/70">
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          className={`w-2.5 h-2.5 rounded-xs ${
                            qoqComparison.currentBurnRatePct >= 100
                              ? 'bg-red-600 dark:bg-red-400'
                              : 'bg-emerald-600 dark:bg-emerald-400'
                          }`}
                        />
                        <span>الربع الحالي ({qoqComparison.currentQuarterKey})</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-xs bg-slate-500 dark:bg-slate-400" />
                        <span>الربع السابق ({qoqComparison.previousQuarterKey})</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-xs bg-blue-600 dark:bg-blue-400" />
                        <span>السقف الربع سنوي</span>
                      </span>
                    </div>
                  </div>

                  {/* 3-Month Quarterly Rhythm Breakdown */}
                  <div className="p-3.5 rounded-xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 space-y-2">
                    <h5 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      توزيع الأشهر الثلاثة داخل الربع
                    </h5>
                    <div className="divide-y divide-slate-200/70 dark:divide-slate-700/70 text-[11px] tabular-nums">
                      {qoqComparison.monthlyBreakdown.map((m) => {
                        const diff = round2(
                          m.currentActualSar - m.previousActualSar
                        );
                        return (
                          <div
                            key={m.currentMonthKey}
                            className="py-2 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="font-medium text-slate-800 dark:text-slate-200 truncate">
                                {m.currentMonthLabelAr}
                              </div>
                              <div className="text-slate-500 dark:text-slate-400">
                                مقابل {m.previousMonthLabelAr} (
                                {formatSar(m.previousActualSar)})
                              </div>
                            </div>
                            <div className="text-left shrink-0">
                              <div className="font-semibold text-slate-900 dark:text-slate-100">
                                {formatSar(m.currentActualSar)}
                              </div>
                              <div
                                className={
                                  diff < -0.01
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : diff > 0.01
                                    ? 'text-red-700 dark:text-red-400'
                                    : 'text-slate-400'
                                }
                              >
                                {renderSignedSar(diff, true)}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Right Column: Per-Category QoQ Table */}
                <div className="xl:col-span-8 overflow-x-auto border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-900">
                  <table className="w-full min-w-[560px] text-right border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-xs font-medium text-slate-500 dark:text-slate-400">
                        <th className="py-2.5 px-2.5">بند المصروفات</th>
                        <th className="py-2.5 px-2.5">مقارنة مرئية</th>
                        <th className="py-2.5 px-2.5 whitespace-nowrap">
                          {qoqComparison.previousQuarterLabelAr.replace(/\s*\(.*?\)/, '')}
                        </th>
                        <th className="py-2.5 px-2.5 whitespace-nowrap">
                          {qoqComparison.currentQuarterLabelAr.replace(/\s*\(.*?\)/, '')}
                        </th>
                        <th className="py-2.5 px-2.5 whitespace-nowrap">
                          التغير الربع سنوي
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                      {qoqComparison.categories.map((cat) => {
                        const currWidthPct = Math.min(
                          100,
                          round2((cat.currentActualSar / maxCatScale) * 100)
                        );
                        const prevWidthPct = Math.min(
                          100,
                          round2((cat.previousActualSar / maxCatScale) * 100)
                        );
                        const capPct =
                          cat.quarterlyLimitSar > 0
                            ? Math.min(
                                100,
                                round2(
                                  (cat.quarterlyLimitSar / maxCatScale) * 100
                                )
                              )
                            : null;
                        const isDecrease = cat.deltaSar < -0.01;
                        const isIncrease = cat.deltaSar > 0.01;
                        const currBarColor =
                          cat.currentStatus === 'exceeded'
                            ? 'bg-red-600 dark:bg-red-500'
                            : cat.currentStatus === 'warning'
                            ? 'bg-amber-500'
                            : 'bg-emerald-600 dark:bg-emerald-500';

                        return (
                          <tr
                            key={cat.budgetId}
                            data-testid="budget-qoq-row"
                            className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                          >
                            <td className="py-3 px-2.5">
                              <div className="font-medium text-slate-900 dark:text-slate-100">
                                {cat.name}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                                السقف الربع سنوي:{' '}
                                {cat.quarterlyLimitSar > 0
                                  ? formatSar(cat.quarterlyLimitSar)
                                  : 'غير محدد'}
                              </div>
                            </td>

                            <td className="py-3 px-2.5 min-w-[125px]">
                              <div className="relative space-y-1.5 py-0.5">
                                {capPct !== null && (
                                  <div
                                    title={`السقف الربع سنوي: ${formatSar(cat.quarterlyLimitSar)}`}
                                    className="absolute top-0 bottom-0 w-0.5 bg-blue-600/70 dark:bg-blue-400/70 z-10"
                                    style={{ insetInlineStart: `${capPct}%` }}
                                  />
                                )}
                                <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${currBarColor}`}
                                    style={{ width: `${currWidthPct}%` }}
                                  />
                                </div>
                                <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                                  <div
                                    className="h-full rounded-full bg-slate-400 dark:bg-slate-500"
                                    style={{ width: `${prevWidthPct}%` }}
                                  />
                                </div>
                              </div>
                            </td>

                            <td className="py-3 px-3 tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-300">
                              <div>{formatSar(cat.previousActualSar)}</div>
                              {cat.quarterlyLimitSar > 0 && (
                                <div className="text-[11px] text-slate-400 dark:text-slate-500">
                                  {cat.previousBurnRatePct.toFixed(0)}% من السقف
                                </div>
                              )}
                            </td>

                            <td className="py-3 px-3 tabular-nums whitespace-nowrap font-semibold text-slate-900 dark:text-slate-100">
                              <div>{formatSar(cat.currentActualSar)}</div>
                              {cat.quarterlyLimitSar > 0 && (
                                <div className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                                  {cat.currentBurnRatePct.toFixed(0)}% من السقف
                                </div>
                              )}
                            </td>

                            <td className="py-3 px-3 tabular-nums whitespace-nowrap">
                              <div
                                className={`inline-flex items-center gap-0.5 font-semibold ${
                                  isDecrease
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : isIncrease
                                    ? 'text-red-700 dark:text-red-400'
                                    : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {isDecrease ? (
                                  <ArrowDownRight className="w-3.5 h-3.5 shrink-0" />
                                ) : isIncrease ? (
                                  <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                                ) : (
                                  <Minus className="w-3 h-3 shrink-0" />
                                )}
                                <span>{renderSignedSar(cat.deltaSar, true)}</span>
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                {cat.deltaPct !== null ? (
                                  <bdi dir="ltr">
                                    {`${cat.deltaPct > 0 ? '+' : ''}${cat.deltaPct.toFixed(1)}%`}
                                  </bdi>
                                ) : cat.trend === 'new_spend' ? (
                                  'صرف جديد هذا الربع'
                                ) : (
                                  'بدون تغيير'
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}
        </div>
      </div>
    </section>
  );
}

