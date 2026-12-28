import { useState } from 'react';
import {
  CheckCircle2,
  CheckSquare,
  Clock,
  History,
  Plus,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import type { ApprovalRequestItem, ApprovalRequestKind } from '../types/erp';
import type { UserRole } from '../types/ledger';
import { formatSar } from '../utils/formatters';
import { AuditLogPanel } from './AuditLogPanel';

interface ApprovalWorkflowPanelProps {
  requests: ApprovalRequestItem[];
  userRole: UserRole;
  onCreateRequest: (payload: {
    kind: ApprovalRequestKind;
    title: string;
    partyName: string;
    amountSar: number;
    reason?: string;
  }) => Promise<void>;
  onAct: (
    requestId: string,
    decision: 'approve' | 'reject',
    note?: string
  ) => Promise<void>;
  modalMode?: boolean;
  open?: boolean;
  onClose?: () => void;
  orgId?: string;
  authHeaders?: () => Record<string, string>;
}

const KIND_LABELS: Record<ApprovalRequestKind, string> = {
  purchase_order: 'أمر شراء',
  purchase_invoice: 'فاتورة مشتريات',
  expense: 'مصروف تشغيلي',
  journal_entry: 'قيد يومية',
};

const STATUS_BADGES: Record<
  ApprovalRequestItem['status'],
  { label: string; cls: string }
> = {
  pending_accountant: {
    label: 'خطوة 1: مراجعة المحاسب',
    cls: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
  },
  pending_owner: {
    label: 'خطوة 2: اعتماد المدير المالي',
    cls: 'bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800',
  },
  approved: {
    label: 'معتمد نهائياً',
    cls: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
  },
  rejected: {
    label: 'مرفوض',
    cls: 'bg-red-50 text-red-800 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800',
  },
};

export function ApprovalWorkflowPanel({
  requests,
  userRole,
  onCreateRequest,
  onAct,
  modalMode = false,
  open = true,
  onClose,
  orgId,
  authHeaders,
}: ApprovalWorkflowPanelProps) {
  const [subView, setSubView] = useState<'approvals' | 'audit'>('approvals');
  const [showForm, setShowForm] = useState(false);
  const [kind, setKind] = useState<ApprovalRequestKind>('purchase_order');
  const [title, setTitle] = useState('');
  const [partyName, setPartyName] = useState('');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [noteById, setNoteById] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const canViewAudit =
    Boolean(authHeaders) && (userRole === 'owner' || userRole === 'accountant');

  if (modalMode && !open) return null;

  const canCreate = userRole === 'owner' || userRole === 'accountant';
  const pendingCount = requests.filter(
    (r) => r.status === 'pending_accountant' || r.status === 'pending_owner'
  ).length;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setBusyId('new');
    try {
      await onCreateRequest({
        kind,
        title,
        partyName,
        amountSar: Number(amount),
        reason,
      });
      setTitle('');
      setPartyName('');
      setAmount('');
      setReason('');
      setShowForm(false);
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const handleDecision = async (id: string, decision: 'approve' | 'reject') => {
    setErrorMsg(null);
    setBusyId(id);
    try {
      await onAct(id, decision, noteById[id]);
      setNoteById((prev) => ({ ...prev, [id]: '' }));
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setBusyId(null);
    }
  };

  const content = (
    <section
      data-testid="approval-workflow-panel"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
    >
      <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <CheckSquare className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              سير عمل الاعتمادات متعددة الخطوات ({pendingCount} معلق)
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              مراجعة المحاسب ثم الاعتماد النهائي للمدير المالي مع سجل قرارات كامل.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {canViewAudit && (
            <div className="flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px]">
              <button
                type="button"
                onClick={() => setSubView('approvals')}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors whitespace-nowrap ${
                  subView === 'approvals'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                الاعتمادات
              </button>
              <button
                type="button"
                data-testid="audit-log-tab-btn"
                onClick={() => setSubView('audit')}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors inline-flex items-center gap-1 whitespace-nowrap ${
                  subView === 'audit'
                    ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <History className="w-3 h-3" />
                <span>سجل التدقيق</span>
              </button>
            </div>
          )}
          {canCreate && subView === 'approvals' && (
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>طلب اعتماد جديد</span>
            </button>
          )}
          {modalMode && onClose && (
            <button
              type="button"
              aria-label="إغلاق الاعتمادات"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <div className="p-4 sm:p-5 space-y-4">
        {subView === 'audit' && canViewAudit && authHeaders ? (
          <AuditLogPanel orgId={orgId} authHeaders={authHeaders} />
        ) : (
        <>
        {errorMsg && (
          <div
            role="alert"
            className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-200"
          >
            {errorMsg}
          </div>
        )}

        {showForm && canCreate && (
          <form
            onSubmit={handleSubmit}
            className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-3 text-xs"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as ApprovalRequestKind)}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                {(Object.keys(KIND_LABELS) as ApprovalRequestKind[]).map((k) => (
                  <option key={k} value={k}>
                    {KIND_LABELS[k]}
                  </option>
                ))}
              </select>
              <input
                type="text"
                required
                placeholder="اسم المورد أو الجهة"
                value={partyName}
                onChange={(e) => setPartyName(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              <input
                type="number"
                min="1"
                step="0.01"
                required
                placeholder="المبلغ (ر.س)"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="px-3 py-2 font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
            </div>
            <input
              type="text"
              required
              placeholder="عنوان الطلب (مثال: شراء مواد تعبئة إضافية)"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
            <input
              type="text"
              placeholder="مبرر الطلب أو ملاحظة للمعتمد (اختياري)"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={busyId === 'new'}
                className="px-4 py-1.5 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg"
              >
                {busyId === 'new' ? 'جارٍ الإرسال...' : 'إرسال للمراجعة'}
              </button>
            </div>
          </form>
        )}

        {requests.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
            لا توجد طلبات اعتماد حالياً.
          </div>
        ) : (
          <div className="space-y-3">
            {requests.map((reqItem) => {
              const badge = STATUS_BADGES[reqItem.status];
              const canActStep1 =
                reqItem.status === 'pending_accountant' &&
                (userRole === 'accountant' || userRole === 'owner');
              const canActStep2 =
                reqItem.status === 'pending_owner' && userRole === 'owner';
              const canAct = canActStep1 || canActStep2;

              return (
                <div
                  key={reqItem.id}
                  data-testid="approval-request-card"
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/40 dark:bg-slate-800/30 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className={`px-2 py-0.5 rounded border font-semibold ${badge.cls}`}>
                          {badge.label}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          {KIND_LABELS[reqItem.kind]}
                        </span>
                        <span className="font-mono text-slate-500">
                          {reqItem.referenceCode}
                        </span>
                      </div>
                      <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-slate-100 break-words">
                        {reqItem.title}
                      </h4>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 break-words">
                        الجهة: {reqItem.partyName}
                        {reqItem.reason ? ` · ${reqItem.reason}` : ''}
                      </p>
                    </div>
                    <div className="text-right sm:text-left shrink-0 font-mono font-bold text-sm text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
                      {formatSar(reqItem.amountSar)}
                    </div>
                  </div>

                  {/* Stepper */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                    {reqItem.steps.map((step) => (
                      <div
                        key={step.stepNumber}
                        className={`p-2 rounded-lg border flex items-start gap-2 ${
                          step.status === 'approved'
                            ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                            : step.status === 'rejected'
                            ? 'bg-red-50/70 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-900 dark:text-red-200'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        {step.status === 'approved' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        ) : step.status === 'rejected' ? (
                          <XCircle className="w-3.5 h-3.5 text-red-600 shrink-0 mt-0.5" />
                        ) : (
                          <Clock className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0">
                          <div className="font-semibold">
                            {step.stepNumber}. {step.label}
                          </div>
                          {step.note && (
                            <div className="text-[10px] opacity-80 mt-0.5 break-words">
                              ملاحظة: {step.note}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  {canAct && (
                    <div className="pt-2 border-t border-slate-200/70 dark:border-slate-700 flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        placeholder="أضف ملاحظة للقرار (اختياري)..."
                        value={noteById[reqItem.id] || ''}
                        onChange={(e) =>
                          setNoteById((prev) => ({
                            ...prev,
                            [reqItem.id]: e.target.value,
                          }))
                        }
                        className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={busyId === reqItem.id}
                          onClick={() => void handleDecision(reqItem.id, 'approve')}
                          className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg inline-flex items-center gap-1"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          <span>
                            {reqItem.status === 'pending_owner'
                              ? 'اعتماد نهائي'
                              : 'موافقة وإحالة للمدير'}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={busyId === reqItem.id}
                          onClick={() => void handleDecision(reqItem.id, 'reject')}
                          className="px-3 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 hover:bg-red-100 rounded-lg"
                        >
                          رفض
                        </button>
                      </div>
                    </div>
                  )}

                  {reqItem.status === 'pending_owner' && userRole !== 'owner' && (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      بانتظار الاعتماد النهائي من المدير المالي / المالك فقط.
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
        </>
        )}
      </div>
    </section>
  );

  if (!modalMode) return content;

  return (
    <div
      className="fixed inset-0 z-[72] flex items-center justify-center p-3 sm:p-6 bg-slate-950/55 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="سير عمل الاعتمادات"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[86dvh] overflow-y-auto overscroll-contain rounded-2xl shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {content}
      </div>
    </div>
  );
}
