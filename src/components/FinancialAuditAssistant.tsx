import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpLeft,
  BellRing,
  CheckCircle2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  analyzeFinancialAuditAnomalies,
  resolvePurchaseInvoiceDepartmentIds,
} from '../lib/ledgerEngine';
import type {
  AuditAnomalyFinding,
  LedgerSnapshot,
  UserRole,
} from '../types/ledger';
import { formatSar } from '../utils/formatters';

interface FinancialAuditAssistantProps {
  snapshot: LedgerSnapshot;
  userRole?: UserRole;
  selectedDepartmentId?: string;
  selectedSupplierId?: string;
  activeFilterLabel?: string;
  onInspectFinding: (finding: AuditAnomalyFinding) => void;
  onSendProactiveAuditAlert?: (finding: AuditAnomalyFinding) => void;
  onExplainFindingWithAi?: (finding: AuditAnomalyFinding) => void;
}

const TYPE_LABELS: Record<AuditAnomalyFinding['type'], string> = {
  high_value_spike: 'قفزة مبلغ غير معتادة',
  repeated_large_spend: 'تكرار مبالغ كبيرة',
  historical_surge: 'تصاعد إنفاق شهري',
  unit_cost_creep: 'تضخم تكلفة الوحدة',
};

export function FinancialAuditAssistant({
  snapshot,
  userRole = 'owner',
  selectedDepartmentId = 'all',
  selectedSupplierId = 'all',
  activeFilterLabel,
  onInspectFinding,
  onSendProactiveAuditAlert,
  onExplainFindingWithAi,
}: FinancialAuditAssistantProps) {
  const canBroadcastAlert = userRole === 'owner' || userRole === 'accountant';
  const [severityFilter, setSeverityFilter] = useState<'all' | 'high' | 'medium'>(
    'all'
  );
  const [lastScannedAt, setLastScannedAt] = useState<string | null>(null);
  const [broadcastFeedback, setBroadcastFeedback] = useState<string | null>(null);

  const report = useMemo(
    () =>
      analyzeFinancialAuditAnomalies({
        org: snapshot.organization,
        invoices: snapshot.invoices,
        invoiceItems: snapshot.invoiceItems,
        payments: snapshot.payments,
      }),
    [
      snapshot.organization,
      snapshot.invoices,
      snapshot.invoiceItems,
      snapshot.payments,
    ]
  );

  const scopeMatchedFindings = useMemo(() => {
    if (selectedDepartmentId === 'all' && selectedSupplierId === 'all') {
      return report.findings;
    }
    const supplierPartyName =
      selectedSupplierId !== 'all'
        ? snapshot.parties.find((p) => p.id === selectedSupplierId)?.name ||
          snapshot.invoices.find((i) => i.partyId === selectedSupplierId)
            ?.partyName ||
          selectedSupplierId
        : null;

    const invoiceDeptMap = new Map<string, string[]>();
    for (const inv of snapshot.invoices) {
      if (inv.direction !== 'purchase') continue;
      invoiceDeptMap.set(
        inv.id,
        resolvePurchaseInvoiceDepartmentIds(
          snapshot.organization,
          inv,
          snapshot.invoiceItems
        )
      );
    }

    return report.findings.filter((f) => {
      if (supplierPartyName) {
        const matchesDirectName = f.supplierName === supplierPartyName;
        const matchesInvoiceParty = f.relatedInvoiceIds.some((id) => {
          const inv = snapshot.invoices.find((i) => i.id === id);
          return (
            inv?.partyId === selectedSupplierId ||
            inv?.partyName === supplierPartyName
          );
        });
        if (!matchesDirectName && !matchesInvoiceParty) return false;
      }

      if (selectedDepartmentId !== 'all') {
        const matchesByRelated = f.relatedInvoiceIds.some((id) =>
          (invoiceDeptMap.get(id) || []).includes(selectedDepartmentId)
        );
        if (matchesByRelated) return true;

        if (f.supplierName) {
          const matchesSupplierDept = snapshot.invoices.some(
            (inv) =>
              inv.direction === 'purchase' &&
              inv.partyName === f.supplierName &&
              (invoiceDeptMap.get(inv.id) || []).includes(selectedDepartmentId)
          );
          if (matchesSupplierDept) return true;
        }
        return false;
      }

      return true;
    });
  }, [
    report.findings,
    selectedDepartmentId,
    selectedSupplierId,
    snapshot.parties,
    snapshot.invoices,
    snapshot.organization,
    snapshot.invoiceItems,
  ]);

  const scopeHighCount = scopeMatchedFindings.filter(
    (f) => f.severity === 'high'
  ).length;
  const scopeMediumCount = scopeMatchedFindings.filter(
    (f) => f.severity === 'medium'
  ).length;

  const filteredFindings = scopeMatchedFindings.filter((f) => {
    if (severityFilter === 'all') return true;
    return f.severity === severityFilter;
  });

  const handleRescan = () => {
    setLastScannedAt(
      new Date().toLocaleTimeString('ar-SA', {
        hour: '2-digit',
        minute: '2-digit',
      })
    );
    setBroadcastFeedback(null);
  };

  return (
    <section
      aria-label="مساعد التدقيق المالي واكتشاف أنماط الإنفاق غير الطبيعية"
      data-testid="financial-audit-assistant"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
    >
      {/* Header */}
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-2.5">
          <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                مساعد التدقيق المالي الاستباقي
              </h3>
              <span
                className={`px-2 py-0.5 text-[11px] font-medium rounded-md border tabular-nums ${
                  report.riskScore >= 60
                    ? 'bg-red-50 text-red-800 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800'
                    : report.riskScore >= 25
                    ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
                    : 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
                }`}
              >
                مؤشر مخاطر الإنفاق: {report.riskScore} / 100
              </span>
              {activeFilterLabel && (
                <span className="px-2 py-0.5 text-[11px] font-medium rounded-md border bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800">
                  مصفّى: {activeFilterLabel}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              تحليل البيانات التاريخية واقتراح تنبيهات فورية للمدير المالي عند اكتشاف أنماط إنفاق غير طبيعية أو متكررة بمبالغ كبيرة.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {(
              [
                ['all', `الكل (${scopeMatchedFindings.length})`],
                ['high', `عالي (${scopeHighCount})`],
                ['medium', `متوسط (${scopeMediumCount})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setSeverityFilter(key)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  severityFilter === key
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleRescan}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>تحديث الفحص</span>
          </button>
        </div>
      </div>

      <div className="p-5 space-y-5">
        {lastScannedAt && (
          <div
            role="status"
            className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              تم إعادة فحص {report.analyzedInvoicesCount} فواتير مشتريات تاريخية الساعة {lastScannedAt}.
            </span>
          </div>
        )}

        {broadcastFeedback && (
          <div
            role="status"
            className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-300 flex items-center gap-2"
          >
            <BellRing className="w-4 h-4 shrink-0" />
            <span>{broadcastFeedback}</span>
          </div>
        )}

        {/* Audit Summary Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              الفواتير الخاضعة للتدقيق
            </div>
            <div className="text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1">
              {report.analyzedInvoicesCount} فواتير
            </div>
          </div>

          <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              متوسط قيمة فاتورة الشراء
            </div>
            <div className="text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1 whitespace-nowrap">
              {formatSar(report.averagePurchaseSar)}
            </div>
          </div>

          <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              تنبيهات التدقيق المرصودة
            </div>
            <div className="text-lg font-bold text-amber-700 dark:text-amber-400 tabular-nums mt-1">
              {scopeMatchedFindings.length} ملاحظات ({scopeHighCount} عالية)
            </div>
          </div>
        </div>

        {/* Findings Feed */}
        {filteredFindings.length === 0 ? (
          <div className="p-8 text-center border border-dashed border-slate-200 dark:border-slate-700 rounded-xl space-y-2">
            <ShieldCheck className="w-8 h-8 text-emerald-700 dark:text-emerald-400 mx-auto" />
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              لم يكتشف مساعد التدقيق أنماط إنفاق شاذة في هذا التصنيف
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              تتوافق فواتير المشتريات الحالية مع المتوسط التاريخي للمنشأة.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredFindings.map((finding) => {
              const isHigh = finding.severity === 'high';
              return (
                <div
                  key={finding.id}
                  data-testid="audit-finding-card"
                  className={`p-4 rounded-xl border transition-colors space-y-3 ${
                    isHigh
                      ? 'border-red-200 dark:border-red-900/70 bg-red-50/30 dark:bg-red-950/20'
                      : 'border-amber-200 dark:border-amber-900/70 bg-amber-50/30 dark:bg-amber-950/20'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className={`px-2 py-0.5 text-[11px] font-semibold rounded border ${
                            isHigh
                              ? 'bg-red-50 text-red-800 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800'
                              : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800'
                          }`}
                        >
                          {isHigh ? 'أولوية عالية' : 'أولوية متوسطة'}
                        </span>
                        <span className="px-2 py-0.5 text-[11px] rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                          {TYPE_LABELS[finding.type]}
                        </span>
                        <span className="text-xs font-mono tabular-nums text-red-700 dark:text-red-400 font-semibold">
                          +{finding.variancePct.toFixed(1)}%
                        </span>
                      </div>

                      <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {finding.title}
                      </h4>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {finding.description}
                      </p>
                    </div>

                    <div className="text-right sm:text-left shrink-0 tabular-nums text-xs">
                      <div className="text-slate-500 dark:text-slate-400">
                        المرصود مقابل المعيار
                      </div>
                      <div className="font-bold text-slate-900 dark:text-slate-100 mt-0.5 whitespace-nowrap">
                        {formatSar(finding.detectedAmountSar)}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        المعيار: {formatSar(finding.baselineAmountSar)}
                      </div>
                    </div>
                  </div>

                  <div className="p-3 rounded-lg bg-white/80 dark:bg-slate-900/80 border border-slate-200/70 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        توصية للمدير المالي:{' '}
                      </span>
                      <span>{finding.recommendation}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2">
                    {onExplainFindingWithAi && (
                      <button
                        type="button"
                        onClick={() => onExplainFindingWithAi(finding)}
                        className="px-3 py-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 rounded-lg inline-flex items-center gap-1.5"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>اشرح بالذكاء الاصطناعي</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onInspectFinding(finding)}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg inline-flex items-center gap-1"
                    >
                      <span>فحص المصدر</span>
                      <ArrowUpLeft className="w-3.5 h-3.5" />
                    </button>
                    {canBroadcastAlert && onSendProactiveAuditAlert && (
                      <button
                        type="button"
                        onClick={() => {
                          onSendProactiveAuditAlert(finding);
                          setBroadcastFeedback(
                            `تم إرسال تنبيه استباقي للمدير المالي حول: "${finding.title}".`
                          );
                        }}
                        className="px-3 py-1.5 text-xs font-medium text-white bg-amber-600 hover:bg-amber-700 rounded-lg inline-flex items-center gap-1.5"
                      >
                        <BellRing className="w-3.5 h-3.5" />
                        <span>إرسال تنبيه استباقي للمدير المالي</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
