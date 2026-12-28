import { useState } from 'react';
import {
  AlertTriangle,
  ArrowUpLeft,
  BellRing,
  ChevronDown,
  ChevronUp,
  Clock,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import type { CfoProactiveToastItem } from '../lib/browserNotifications';
import { formatSar } from '../utils/formatters';

interface BudgetThresholdToastStackProps {
  toasts: CfoProactiveToastItem[];
  onInspectToast: (toast: CfoProactiveToastItem) => void;
  onDismiss: (toastId: string) => void;
  onDismissAll: () => void;
  onPauseTimer: (toastId: string) => void;
  onResumeTimer: (toastId: string) => void;
}

function getBarWidthClass(pct: number): string {
  if (pct >= 100) return 'w-full';
  if (pct >= 96) return 'w-[96%]';
  if (pct >= 93) return 'w-[93%]';
  if (pct >= 90) return 'w-[90%]';
  if (pct >= 80) return 'w-4/5';
  return 'w-3/4';
}

export function BudgetThresholdToastStack({
  toasts,
  onInspectToast,
  onDismiss,
  onDismissAll,
  onPauseTimer,
  onResumeTimer,
}: BudgetThresholdToastStackProps) {
  const [mobileExpanded, setMobileExpanded] = useState(false);
  const [desktopExpanded, setDesktopExpanded] = useState(false);

  if (toasts.length === 0) return null;

  // Prioritize urgent 100%+ CFO budget exceeded alerts first, then one per alert category
  const priorityOrder: Record<CfoProactiveToastItem['toastKind'], number> = {
    budget_exceeded: 0,
    budget: 1,
    audit_anomaly: 2,
    stale_purchase: 3,
  };
  const ordered = [...toasts].sort(
    (a, b) => priorityOrder[a.toastKind] - priorityOrder[b.toastKind]
  );

  const seenKinds = new Set<string>();
  const primaryByKind: CfoProactiveToastItem[] = [];
  const remaining: CfoProactiveToastItem[] = [];
  for (const t of ordered) {
    if (!seenKinds.has(t.toastKind)) {
      seenKinds.add(t.toastKind);
      primaryByKind.push(t);
    } else {
      remaining.push(t);
    }
  }
  const sortedAll = [...primaryByKind, ...remaining];

  const topToast = sortedAll[0];
  const hasUrgent = sortedAll.some((t) => t.toastKind === 'budget_exceeded');

  const topTitle =
    topToast.toastKind === 'budget_exceeded'
      ? `${topToast.categoryName} (${topToast.burnRatePct.toFixed(1)}%)`
      : topToast.toastKind === 'stale_purchase'
      ? `${topToast.partyName} · ${topToast.invoiceNumber}`
      : topToast.toastKind === 'audit_anomaly'
      ? topToast.title.replace('مساعد التدقيق المالي: ', '')
      : `${topToast.categoryName} (${topToast.burnRatePct.toFixed(1)}%)`;

  const renderToastCard = (toast: CfoProactiveToastItem) => {
    if (toast.toastKind === 'budget_exceeded') {
      return (
        <div
          key={toast.id}
          role="alert"
          data-testid="budget-exceeded-cfo-toast"
          data-budget-id={toast.budgetId}
          onMouseEnter={() => onPauseTimer(toast.id)}
          onMouseLeave={() => onResumeTimer(toast.id)}
          onFocus={() => onPauseTimer(toast.id)}
          onBlur={() => onResumeTimer(toast.id)}
          className="shrink-0 pointer-events-auto bg-white dark:bg-slate-900 rounded-xl shadow-lg sm:shadow-2xl border border-red-300 dark:border-red-700 border-r-4 border-r-red-600 overflow-hidden transition-all"
        >
          <div className="p-2.5 sm:p-3 space-y-2 bg-red-50/40 dark:bg-red-950/20">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2 min-w-0">
                <div className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 bg-red-600 text-white shadow-xs mt-0.5">
                  <ShieldAlert className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-bold text-red-800 dark:text-red-300">
                      تصعيد عاجل للمدير المالي · {toast.cfoName}
                    </span>
                    <span className="px-1.5 py-0.5 text-[10px] font-bold rounded border bg-red-600 text-white border-red-700 tabular-nums whitespace-nowrap">
                      تجاوز 100%+ ({toast.burnRatePct.toFixed(1)}%)
                    </span>
                  </div>
                  <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 mt-0.5 break-words">
                    {toast.categoryName} · {toast.monthLabelAr}
                  </h4>
                </div>
              </div>
              <button
                type="button"
                aria-label={`إغلاق تصعيد تجاوز الميزانية ${toast.categoryName}`}
                onClick={() => onDismiss(toast.id)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed tabular-nums break-words">
              {toast.message}
            </p>

            <div className="grid grid-cols-3 gap-1.5 p-2 rounded-lg bg-white/90 dark:bg-slate-900/90 border border-red-200/80 dark:border-red-900/70 text-[11px] tabular-nums">
              <div className="min-w-0">
                <div className="text-slate-500 dark:text-slate-400 truncate">
                  فائض التجاوز
                </div>
                <div className="font-bold text-red-700 dark:text-red-400 break-words">
                  {formatSar(toast.overageSar)}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-slate-500 dark:text-slate-400 truncate">
                  الفعلي / السقف
                </div>
                <div className="font-semibold text-slate-900 dark:text-slate-100 break-words">
                  {formatSar(toast.actualSpentSar)}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-slate-500 dark:text-slate-400 truncate">
                  متوقع بنهاية الشهر
                </div>
                <div className="font-semibold text-red-700 dark:text-red-400 break-words">
                  {formatSar(toast.projectedMonthEndSar)}
                </div>
              </div>
            </div>

            <div className="text-[11px] text-red-900 dark:text-red-200 bg-red-100/70 dark:bg-red-950/50 px-2.5 py-1.5 rounded-lg border border-red-200/70 dark:border-red-900/60 break-words">
              {toast.recommendedAction}
            </div>

            <div className="pt-1.5 flex items-center justify-between gap-2 border-t border-red-200/70 dark:border-red-900/60">
              <button
                type="button"
                onClick={() => {
                  setMobileExpanded(false);
                  onInspectToast(toast);
                }}
                className="px-3 py-1.5 sm:py-1 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 bg-red-700 hover:bg-red-800 text-white transition-colors"
              >
                <span>معالجة تجاوز الميزانية</span>
                <ArrowUpLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onDismiss(toast.id)}
                className="text-xs text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 px-2 py-1"
              >
                تجاهل
              </button>
            </div>
          </div>
        </div>
      );
    }

    if (toast.toastKind === 'stale_purchase') {
      return (
        <div
          key={toast.id}
          role="alert"
          data-testid="stale-purchase-toast"
          data-invoice-id={toast.invoiceId}
          onMouseEnter={() => onPauseTimer(toast.id)}
          onMouseLeave={() => onResumeTimer(toast.id)}
          onFocus={() => onPauseTimer(toast.id)}
          onBlur={() => onResumeTimer(toast.id)}
          className="shrink-0 pointer-events-auto bg-white dark:bg-slate-900 rounded-xl shadow-lg sm:shadow-xl border border-amber-200 dark:border-amber-800 border-r-4 border-r-amber-500 overflow-hidden transition-all"
        >
          <div className="p-2.5 sm:p-3 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2 min-w-0">
                <div className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0 bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 mt-0.5">
                  <Clock className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      تأخر قرار · {toast.cfoName}
                    </span>
                    <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded border bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800 tabular-nums whitespace-nowrap">
                      متأخرة {toast.ageDays} يوماً · أكثر من 7 أيام
                    </span>
                  </div>
                  <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 mt-0.5 break-words">
                    {toast.partyName} · {toast.invoiceNumber}
                  </h4>
                </div>
              </div>
              <button
                type="button"
                aria-label={`إغلاق تنبيه فاتورة ${toast.invoiceNumber}`}
                onClick={() => onDismiss(toast.id)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed tabular-nums break-words">
              {toast.message}
            </p>

            <div className="pt-1.5 flex items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setMobileExpanded(false);
                  onInspectToast(toast);
                }}
                className="px-3 py-1.5 sm:py-1 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 bg-amber-600 hover:bg-amber-700 text-white transition-colors"
              >
                <span>اتخاذ قرار بالفاتورة</span>
                <ArrowUpLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onDismiss(toast.id)}
                className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 px-2 py-1"
              >
                تجاهل
              </button>
            </div>
          </div>
        </div>
      );
    }

    if (toast.toastKind === 'audit_anomaly') {
      const isHigh = toast.severity === 'high';
      return (
        <div
          key={toast.id}
          role="alert"
          data-testid="audit-anomaly-toast"
          data-finding-id={toast.findingId}
          onMouseEnter={() => onPauseTimer(toast.id)}
          onMouseLeave={() => onResumeTimer(toast.id)}
          onFocus={() => onPauseTimer(toast.id)}
          onBlur={() => onResumeTimer(toast.id)}
          className={`shrink-0 pointer-events-auto bg-white dark:bg-slate-900 rounded-xl shadow-lg sm:shadow-xl border overflow-hidden transition-all ${
            isHigh
              ? 'border-red-200 dark:border-red-800 border-r-4 border-r-red-600'
              : 'border-amber-200 dark:border-amber-800 border-r-4 border-r-amber-500'
          }`}
        >
          <div className="p-2.5 sm:p-3 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2 min-w-0">
                <div
                  className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                    isHigh
                      ? 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                      : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                  }`}
                >
                  <Sparkles className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                      مساعد التدقيق · {toast.cfoName}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 text-[10px] font-semibold rounded border tabular-nums whitespace-nowrap ${
                        isHigh
                          ? 'bg-red-50 dark:bg-red-950/60 text-red-800 dark:text-red-300 border-red-200 dark:border-red-800'
                          : 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                      }`}
                    >
                      انحراف +{toast.variancePct.toFixed(1)}%
                    </span>
                  </div>
                  <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 mt-0.5 break-words">
                    {toast.title.replace('مساعد التدقيق المالي: ', '')}
                  </h4>
                </div>
              </div>
              <button
                type="button"
                aria-label={`إغلاق تنبيه ${toast.title}`}
                onClick={() => onDismiss(toast.id)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed tabular-nums break-words">
              {toast.message}
            </p>

            <div className="pt-1.5 flex items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setMobileExpanded(false);
                  onInspectToast(toast);
                }}
                className={`px-3 py-1.5 sm:py-1 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 text-white transition-colors ${
                  isHigh
                    ? 'bg-red-700 hover:bg-red-800'
                    : 'bg-amber-600 hover:bg-amber-700'
                }`}
              >
                <span>فتح مساعد التدقيق</span>
                <ArrowUpLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onDismiss(toast.id)}
                className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 px-2 py-1"
              >
                تجاهل
              </button>
            </div>
          </div>
        </div>
      );
    }

    const isExceeded = toast.tier === 'exceeded_100';
    const Icon = isExceeded ? ShieldAlert : AlertTriangle;

    return (
      <div
        key={toast.id}
        role="alert"
        data-testid="budget-threshold-toast"
        data-budget-id={toast.budgetId}
        data-tier={toast.tier}
        onMouseEnter={() => onPauseTimer(toast.id)}
        onMouseLeave={() => onResumeTimer(toast.id)}
        onFocus={() => onPauseTimer(toast.id)}
        onBlur={() => onResumeTimer(toast.id)}
        className={`shrink-0 pointer-events-auto bg-white dark:bg-slate-900 rounded-xl shadow-lg sm:shadow-xl border overflow-hidden transition-all ${
          isExceeded
            ? 'border-red-200 dark:border-red-800 border-r-4 border-r-red-600'
            : 'border-amber-200 dark:border-amber-800 border-r-4 border-r-amber-500'
        }`}
      >
        <div className="p-2.5 sm:p-3 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2 min-w-0">
              <div
                className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                  isExceeded
                    ? 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                    : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                }`}
              >
                <Icon className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    تنبيه استباقي · {toast.cfoName}
                  </span>
                  <span
                    className={`px-1.5 py-0.5 text-[10px] font-semibold rounded border tabular-nums whitespace-nowrap ${
                      isExceeded
                        ? 'bg-red-50 dark:bg-red-950/60 text-red-800 dark:text-red-300 border-red-200 dark:border-red-800'
                        : 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                    }`}
                  >
                    {isExceeded
                      ? `تجاوز السقف (${toast.burnRatePct.toFixed(1)}%)`
                      : `اقترب من السقف (${toast.burnRatePct.toFixed(1)}%)`}
                  </span>
                </div>
                <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 mt-0.5 break-words">
                  {toast.categoryName}
                </h4>
              </div>
            </div>

            <button
              type="button"
              aria-label={`إغلاق تنبيه ${toast.categoryName}`}
              onClick={() => onDismiss(toast.id)}
              className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed tabular-nums break-words">
            {toast.message}
          </p>

          <div className="space-y-1">
            <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  isExceeded ? 'bg-red-600' : 'bg-amber-500'
                } ${getBarWidthClass(toast.burnRatePct)}`}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              <span>
                الفعلي:{' '}
                <strong className="text-slate-800 dark:text-slate-200">
                  {formatSar(toast.actualSpentSar)}
                </strong>
              </span>
              <span>
                السقف:{' '}
                <strong className="text-slate-800 dark:text-slate-200">
                  {formatSar(toast.monthlyLimitSar)}
                </strong>
              </span>
            </div>
          </div>

          <div className="pt-1.5 flex items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                setMobileExpanded(false);
                onInspectToast(toast);
              }}
              className={`px-3 py-1.5 sm:py-1 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 transition-colors ${
                isExceeded
                  ? 'bg-red-700 hover:bg-red-800 text-white'
                  : 'bg-amber-600 hover:bg-amber-700 text-white'
              }`}
            >
              <span>مراجعة مؤشر الميزانية</span>
              <ArrowUpLeft className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 px-2 py-1"
            >
              تجاهل
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Mobile (< sm): Compact collapsible bar or full scrollable bottom sheet showing ALL alerts */}
      <div className="sm:hidden">
        {mobileExpanded && (
          <div
            className="fixed inset-0 z-40 bg-slate-950/50 backdrop-blur-[1px]"
            onClick={() => setMobileExpanded(false)}
          />
        )}

        <div
          role="region"
          aria-label="إشعارات استباقية للمدير المالي للجوال"
          aria-live="polite"
          data-testid="mobile-toast-tray"
          className="fixed inset-x-3 bottom-[74px] z-40 flex flex-col max-h-[72dvh]"
        >
          {mobileExpanded ? (
            <div className="bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl flex flex-col max-h-[78dvh] overflow-hidden">
              <div className="px-3.5 py-2.5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <BellRing
                    className={`w-4 h-4 shrink-0 ${
                      hasUrgent
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  />
                  <span className="text-xs font-bold text-slate-900 dark:text-slate-100 tabular-nums truncate">
                    جميع الإشعارات الاستباقية ({sortedAll.length})
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0 text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileExpanded(false);
                      onDismissAll();
                    }}
                    className="text-slate-500 dark:text-slate-400 hover:text-red-700 dark:hover:text-red-400 underline"
                  >
                    إغلاق الكل
                  </button>
                  <button
                    type="button"
                    aria-label="طي الإشعارات"
                    onClick={() => setMobileExpanded(false)}
                    className="p-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                  >
                    <ChevronDown className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div
                data-testid="mobile-toast-list"
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2.5 space-y-2.5"
              >
                {sortedAll.map(renderToastCard)}
              </div>
            </div>
          ) : (
            <div
              className={`rounded-xl shadow-xl border px-3 py-2.5 flex items-center justify-between gap-2 ${
                hasUrgent
                  ? 'bg-red-950 text-white border-red-700'
                  : 'bg-slate-900 text-white border-slate-700'
              }`}
            >
              <button
                type="button"
                data-testid="mobile-toast-expand-btn"
                onClick={() => setMobileExpanded(true)}
                className="flex items-center gap-2.5 min-w-0 flex-1 text-right"
              >
                <span
                  className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                    hasUrgent ? 'bg-red-600' : 'bg-amber-500'
                  }`}
                >
                  {hasUrgent ? (
                    <ShieldAlert className="w-4 h-4 text-white" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-white" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold tabular-nums flex items-center gap-1.5">
                    <span>{sortedAll.length} إشعارات استباقية</span>
                    <ChevronUp className="w-3.5 h-3.5 opacity-80" />
                  </div>
                  <div className="text-[11px] text-slate-200 truncate">
                    {topTitle}
                  </div>
                </div>
              </button>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setMobileExpanded(true)}
                  className="px-2.5 py-1.5 text-[11px] font-semibold bg-white/15 hover:bg-white/25 rounded-lg whitespace-nowrap"
                >
                  عرض الكل
                </button>
                <button
                  type="button"
                  aria-label="إغلاق جميع الإشعارات"
                  onClick={onDismissAll}
                  className="p-1.5 text-slate-300 hover:text-white rounded-lg"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Desktop (>= sm): Sleek collapsible bottom-left tray (default collapsed so cards stay unobstructed) */}
      <div
        role="region"
        aria-label="إشعارات استباقية للمدير المالي"
        aria-live="polite"
        data-testid="budget-threshold-toast-stack"
        className="hidden sm:flex fixed bottom-4 left-5 w-[405px] max-h-[calc(100dvh-2.5rem)] z-40 flex-col gap-2 pointer-events-none"
      >
        {desktopExpanded ? (
          <div className="pointer-events-auto bg-slate-50/95 dark:bg-slate-950/95 backdrop-blur-sm border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl flex flex-col max-h-[76dvh] overflow-hidden">
            <div className="px-3.5 py-2.5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <BellRing
                  className={`w-4 h-4 shrink-0 ${
                    hasUrgent
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                />
                <span className="text-xs font-bold text-slate-900 dark:text-slate-100 tabular-nums truncate">
                  الإشعارات الاستباقية للمدير المالي ({sortedAll.length})
                </span>
              </div>
              <div className="flex items-center gap-2.5 shrink-0 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setDesktopExpanded(false);
                    onDismissAll();
                  }}
                  className="text-slate-500 dark:text-slate-400 hover:text-red-700 dark:hover:text-red-400 underline"
                >
                  إغلاق الكل
                </button>
                <button
                  type="button"
                  aria-label="طي الإشعارات الاستباقية"
                  onClick={() => setDesktopExpanded(false)}
                  className="p-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700"
                >
                  <ChevronDown className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2.5 space-y-2">
              {sortedAll.map(renderToastCard)}
            </div>
          </div>
        ) : (
          <div
            className={`pointer-events-auto rounded-xl shadow-xl border px-3 py-2.5 flex items-center justify-between gap-2 transition-all ${
              hasUrgent
                ? 'bg-red-950/95 text-white border-red-700'
                : 'bg-slate-900/95 text-white border-slate-700'
            }`}
          >
            <button
              type="button"
              data-testid="desktop-toast-expand-btn"
              onClick={() => setDesktopExpanded(true)}
              className="flex items-center gap-2.5 min-w-0 flex-1 text-right"
            >
              <span
                className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                  hasUrgent ? 'bg-red-600' : 'bg-amber-500'
                }`}
              >
                {hasUrgent ? (
                  <ShieldAlert className="w-4 h-4 text-white" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-white" />
                )}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-bold tabular-nums flex items-center gap-1.5">
                  <span>{sortedAll.length} إشعارات استباقية</span>
                  <ChevronUp className="w-3.5 h-3.5 opacity-80" />
                </div>
                <div className="text-[11px] text-slate-200 truncate">
                  {topTitle}
                </div>
              </div>
            </button>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setDesktopExpanded(true)}
                className="px-2.5 py-1.5 text-[11px] font-semibold bg-white/15 hover:bg-white/25 rounded-lg whitespace-nowrap"
              >
                عرض الكل
              </button>
              <button
                type="button"
                aria-label="إغلاق جميع الإشعارات"
                onClick={onDismissAll}
                className="p-1.5 text-slate-300 hover:text-white rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
