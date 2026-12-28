import { useMemo, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  RotateCcw,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { LedgerSnapshot, UserRole } from '../types/ledger';
import { formatSar, getInvoiceStatusLabel } from '../utils/formatters';

interface ArchiveExplorerModalProps {
  isOpen: boolean;
  snapshot: LedgerSnapshot;
  userRole: UserRole;
  onClose: () => void;
  onRunAutoArchive: () => Promise<{
    archivedInvoicesCount: number;
    archivedReconciliationsCount: number;
  }>;
  onRestoreRecord: (
    entityType: 'invoice' | 'reconciliation',
    id: string
  ) => Promise<void>;
}

export function ArchiveExplorerModal({
  isOpen,
  snapshot,
  userRole,
  onClose,
  onRunAutoArchive,
  onRestoreRecord,
}: ArchiveExplorerModalProps) {
  const canRestore = userRole === 'owner' || userRole === 'accountant';
  const [tab, setTab] = useState<'invoices' | 'reconciliations'>('invoices');
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [isRunningArchive, setIsRunningArchive] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const archivedInvoices = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (snapshot.archivedInvoices || []).filter((inv) => {
      if (!q) return true;
      return (
        inv.invoiceNumber.toLowerCase().includes(q) ||
        inv.partyName.toLowerCase().includes(q) ||
        inv.issueDate.includes(q)
      );
    });
  }, [snapshot.archivedInvoices, query]);

  const archivedReconciliations = useMemo(() => {
    const q = query.trim().toLowerCase();
    const txMap = new Map(
      snapshot.bankTransactions.map((tx) => [tx.id, tx])
    );
    return (snapshot.archivedReconciliations || []).filter((rec) => {
      if (!q) return true;
      const tx = txMap.get(rec.bankTransactionId);
      return (
        rec.id.toLowerCase().includes(q) ||
        (tx?.reference || '').toLowerCase().includes(q) ||
        (tx?.description || '').toLowerCase().includes(q) ||
        (tx?.bankName || '').toLowerCase().includes(q)
      );
    });
  }, [snapshot.archivedReconciliations, snapshot.bankTransactions, query]);

  if (!isOpen) return null;

  const bankTxMap = new Map(
    snapshot.bankTransactions.map((tx) => [tx.id, tx])
  );

  const handleRunArchiveClick = async () => {
    setErrorMsg(null);
    setFeedback(null);
    setIsRunningArchive(true);
    try {
      const res = await onRunAutoArchive();
      setFeedback(
        `تم فحص الأرشفة التلقائية (> سنة): أُرشفت ${res.archivedInvoicesCount} فاتورة و ${res.archivedReconciliationsCount} مطابقة بنكية.`
      );
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setIsRunningArchive(false);
    }
  };

  const handleRestoreClick = async (
    entityType: 'invoice' | 'reconciliation',
    id: string,
    label: string
  ) => {
    setErrorMsg(null);
    setFeedback(null);
    setBusyId(id);
    try {
      await onRestoreRecord(entityType, id);
      setFeedback(`تم استرجاع "${label}" بنجاح إلى السجل النشط.`);
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="archive-explorer-title"
      data-testid="archive-explorer-modal"
      className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Archive className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <div>
              <h3
                id="archive-explorer-title"
                className="text-base font-bold text-slate-900 dark:text-slate-100"
              >
                استعراض الأرشيف واسترجاع السجلات (أكثر من سنة)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                الفواتير والمطابقات البنكية المؤرشفة تلقائياً بعد مرور أكثر من 365 يوماً على تاريخها.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!canRestore || isRunningArchive}
              onClick={handleRunArchiveClick}
              className="px-3 py-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 border border-emerald-200 dark:border-emerald-800 disabled:opacity-50 rounded-lg whitespace-nowrap"
            >
              {isRunningArchive
                ? 'جارٍ الفحص...'
                : 'تشغيل الأرشفة التلقائية الآن'}
            </button>
            <button
              type="button"
              aria-label="إغلاق نافذة الأرشيف"
              onClick={onClose}
              className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg self-start">
            <button
              type="button"
              onClick={() => setTab('invoices')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                tab === 'invoices'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              الفواتير المؤرشفة ({snapshot.archivedInvoices?.length || 0})
            </button>
            <button
              type="button"
              onClick={() => setTab('reconciliations')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                tab === 'reconciliations'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              المطابقات البنكية المؤرشفة (
              {snapshot.archivedReconciliations?.length || 0})
            </button>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              aria-label="بحث في الأرشيف"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="بحث برقم الفاتورة أو المورد..."
              className="w-full pr-8 pl-3 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        {/* Feedback / Role Notice */}
        <div className="px-5 pt-3 space-y-2">
          {!canRestore && (
            <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-300 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>
                استرجاع السجلات المؤرشفة متاح لدور المالك أو المحاسب فقط.
              </span>
            </div>
          )}

          {feedback && (
            <div
              role="status"
              className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{feedback}</span>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-300"
            >
              {errorMsg}
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {tab === 'invoices' ? (
            archivedInvoices.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
                لا توجد فواتير مؤرشفة حالياً.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                {archivedInvoices.map((inv) => (
                  <div
                    key={inv.id}
                    data-testid="archived-invoice-row"
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-900"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {inv.invoiceNumber}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {inv.direction === 'purchase'
                            ? 'فاتورة مشتريات'
                            : 'فاتورة مبيعات'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>تاريخ الإصدار: {inv.issueDate}</span>
                        <span aria-hidden="true">·</span>
                        <span>{getInvoiceStatusLabel(inv.status)}</span>
                      </div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {inv.partyName} —{' '}
                        <span className="tabular-nums">
                          {formatSar(inv.totalAmount ?? inv.subtotal)}
                        </span>
                      </div>
                      {inv.archiveReason && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {inv.archiveReason}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={!canRestore || busyId === inv.id}
                      onClick={() =>
                        handleRestoreClick(
                          'invoice',
                          inv.id,
                          `فاتورة ${inv.invoiceNumber}`
                        )
                      }
                      className="px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap self-start sm:self-auto"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>
                        {busyId === inv.id
                          ? 'جارٍ الاسترجاع...'
                          : 'استرجاع للسجل النشط'}
                      </span>
                    </button>
                  </div>
                ))}
              </div>
            )
          ) : archivedReconciliations.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500 dark:text-slate-400">
              لا توجد مطابقات بنكية مؤرشفة حالياً.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              {archivedReconciliations.map((rec) => {
                const tx = bankTxMap.get(rec.bankTransactionId);
                return (
                  <div
                    key={rec.id}
                    data-testid="archived-reconciliation-row"
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-900"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {tx?.reference || rec.id}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{tx?.bankName || 'البنك'}</span>
                        <span aria-hidden="true">·</span>
                        <span>تاريخ القيد: {tx?.valueDate || '—'}</span>
                      </div>
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {tx?.description || 'مطابقة بنكية'} —{' '}
                        <span className="tabular-nums">
                          {formatSar(rec.bankCredit)}
                        </span>
                      </div>
                      {rec.archiveReason && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {rec.archiveReason}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={!canRestore || busyId === rec.id}
                      onClick={() =>
                        handleRestoreClick(
                          'reconciliation',
                          rec.id,
                          `مطابقة ${tx?.reference || rec.id}`
                        )
                      }
                      className="px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap self-start sm:self-auto"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>
                        {busyId === rec.id
                          ? 'جارٍ الاسترجاع...'
                          : 'استرجاع للسجل النشط'}
                      </span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
