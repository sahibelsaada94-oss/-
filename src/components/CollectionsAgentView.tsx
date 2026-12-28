import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  CalendarClock,
  CheckCircle2,
  FileImage,
  Loader2,
  MessageSquareText,
  Receipt,
  Send,
  ShieldAlert,
  Sparkles,
  Upload,
} from 'lucide-react';
import {
  buildCollectionQueue,
  computePredictiveCashflowGuard,
} from '../lib/ledgerEngine';
import type { OrgErpState } from '../types/erp';
import type {
  BankReceiptMatchResult,
  CollectionLogEntry,
  CollectionQueueItem,
  CollectionReplyParsed,
  ExtractedBankReceiptPayload,
  LedgerSnapshot,
  UserRole,
} from '../types/ledger';
import { formatSar, formatShortDate } from '../utils/formatters';

interface CollectionsAgentViewProps {
  snapshot: LedgerSnapshot;
  erp?: OrgErpState | null;
  userRole: UserRole;
  onDispatchReminders: (invoiceIds?: string[]) => Promise<{
    dispatchedCount: number;
  }>;
  onSendCustomerReply: (params: {
    invoiceId: string;
    customerMessage: string;
    referenceDate?: string;
  }) => Promise<{
    eventType: CollectionLogEntry['eventType'];
    promisedPayDate: string | null;
    agentReplyText: string;
    parsedReply: CollectionReplyParsed;
  }>;
  onVerifyBankReceipt: (params: {
    targetInvoiceId?: string;
    fileBase64?: string;
    mimeType?: string;
    rawText?: string;
    fileName?: string;
  }) => Promise<{
    extractedReceipt: ExtractedBankReceiptPayload;
    matchResult: BankReceiptMatchResult;
  }>;
}

const REFERENCE_DATE = '2026-12-22';

function renderSampleReceiptCanvasToBase64(params: {
  bankName: string;
  reference: string;
  valueDate: string;
  amountSar: number;
  invoiceNumber: string;
  customerName: string;
}): string {
  const canvas = document.createElement('canvas');
  canvas.width = 760;
  canvas.height = 460;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = '#065f46';
  ctx.fillRect(0, 0, canvas.width, 76);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText('BANK TRANSFER RECEIPT - إيصال تحويل بنكي', 36, 48);

  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 96, canvas.width - 48, 336);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText(`Amount / المبلغ: ${params.amountSar.toFixed(2)} SAR`, 48, 148);

  ctx.font = '19px sans-serif';
  ctx.fillStyle = '#334155';
  ctx.fillText(`Bank / البنك: ${params.bankName}`, 48, 196);
  ctx.fillText(`Reference / رقم المرجع: ${params.reference}`, 48, 240);
  ctx.fillText(`Transfer Date / تاريخ الحوالة: ${params.valueDate}`, 48, 284);
  ctx.fillText(`From / المحوّل: ${params.customerName}`, 48, 328);
  ctx.fillText(`Purpose / البيان: سداد فاتورة ${params.invoiceNumber}`, 48, 372);

  ctx.fillStyle = '#047857';
  ctx.font = 'bold 18px sans-serif';
  ctx.fillText('STATUS: EXECUTED / تم تنفيذ الحوالة بنجاح', 48, 412);

  const dataUrl = canvas.toDataURL('image/png');
  return dataUrl.split(',')[1] || '';
}

function getStageBadgeClasses(stage: CollectionQueueItem['stage']): string {
  switch (stage) {
    case 'overdue_followup':
      return 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800';
    case 'due_day_link':
      return 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800';
    case 'promised':
      return 'bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-300 border-sky-200 dark:border-sky-800';
    case 'settled':
      return 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
    default:
      return 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700';
  }
}

function formatSignedSar(val: number): string {
  return val < 0 ? `(${formatSar(Math.abs(val))})` : formatSar(val);
}

export function CollectionsAgentView({
  snapshot,
  erp,
  userRole: _userRole,
  onDispatchReminders,
  onSendCustomerReply,
  onVerifyBankReceipt,
}: CollectionsAgentViewProps) {
  const queue = useMemo(
    () => buildCollectionQueue(snapshot, REFERENCE_DATE),
    [snapshot]
  );
  const cashflowGuard = useMemo(
    () =>
      computePredictiveCashflowGuard({
        snapshot,
        erp,
        referenceDate: REFERENCE_DATE,
        horizonDays: 30,
      }),
    [snapshot, erp]
  );

  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string>(
    () => queue[0]?.invoiceId || ''
  );
  const [selectedDayOffset, setSelectedDayOffset] = useState<number>(() => {
    const firstDeficit = cashflowGuard.days.find((d) => d.isDeficit);
    return firstDeficit ? firstDeficit.dayOffset : 20;
  });
  const [replyInput, setReplyInput] = useState('');
  const [busyAction, setBusyAction] = useState<
    null | 'wave' | 'single' | 'reply' | 'receipt'
  >(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [lastReceiptResult, setLastReceiptResult] = useState<{
    extractedReceipt: ExtractedBankReceiptPayload;
    matchResult: BankReceiptMatchResult;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeQueueItem =
    queue.find((q) => q.invoiceId === selectedInvoiceId) || queue[0] || null;

  const activeConversationMessages = useMemo(() => {
    if (!activeQueueItem) {
      return snapshot.messages.filter((m) => Boolean(m.linkedInvoiceId)).slice(-12);
    }
    const conv = snapshot.conversations.find(
      (c) =>
        c.id === activeQueueItem.conversationId ||
        c.partyId === activeQueueItem.partyId ||
        c.partyName === activeQueueItem.customerName
    );
    if (!conv) {
      return snapshot.messages
        .filter((m) => m.linkedInvoiceId === activeQueueItem.invoiceId)
        .slice(-14);
    }
    return snapshot.messages
      .filter((m) => m.conversationId === conv.id)
      .slice(-14);
  }, [activeQueueItem, snapshot.conversations, snapshot.messages]);

  const maxAbsProjectedCash = useMemo(() => {
    const vals = cashflowGuard.days.map((d) => Math.abs(d.projectedCashSar));
    return Math.max(1000, ...vals);
  }, [cashflowGuard.days]);

  const inspectedGuardDay =
    cashflowGuard.days.find((d) => d.dayOffset === selectedDayOffset) ||
    cashflowGuard.days[cashflowGuard.days.length - 1];

  const matchingSampleBankTx = useMemo(() => {
    const orgTxs = snapshot.bankTransactions.filter(
      (b) => b.orgId === snapshot.organization.id
    );
    const unmatchedMatchingOpenTx = orgTxs.find(
      (tx) =>
        tx.status === 'unmatched' &&
        queue.some((q) => Math.abs(q.amountSar - tx.creditAmount) <= 1)
    );
    if (unmatchedMatchingOpenTx) return unmatchedMatchingOpenTx;

    const anyMatchingOpenTx = orgTxs.find((tx) =>
      queue.some((q) => Math.abs(q.amountSar - tx.creditAmount) <= 1)
    );
    if (anyMatchingOpenTx) return anyMatchingOpenTx;

    return orgTxs.find((tx) => tx.status === 'unmatched') || null;
  }, [snapshot.bankTransactions, snapshot.organization.id, queue]);

  const handleTriggerWave = async (invoiceIds?: string[]) => {
    setLocalError(null);
    setStatusNotice(null);
    setBusyAction(invoiceIds ? 'single' : 'wave');
    try {
      const res = await onDispatchReminders(invoiceIds);
      setStatusNotice(
        invoiceIds
          ? `تم إرسال تذكير واتساب مخصص ورابط السداد الفوري بنجاح.`
          : `تم إطلاق حملة التحصيل الاستباقي عبر واتساب لـ ${res.dispatchedCount} فواتير مفتوحة وتحديث جدول المتابعة.`
      );
    } catch (err) {
      setLocalError((err as Error).message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleReplySubmit = async (customText?: string) => {
    const msg = (customText ?? replyInput).trim();
    if (!activeQueueItem || !msg) return;
    setLocalError(null);
    setStatusNotice(null);
    setBusyAction('reply');
    try {
      const res = await onSendCustomerReply({
        invoiceId: activeQueueItem.invoiceId,
        customerMessage: msg,
        referenceDate: REFERENCE_DATE,
      });
      if (!customText) setReplyInput('');
      if (res.eventType === 'promise_scheduled' && res.promisedPayDate) {
        setStatusNotice(
          `فهم الوكيل وعد العميل بالسداد وجدول التذكير القادم تلقائياً ليوم ${res.promisedPayDate}.`
        );
      } else if (res.eventType === 'invoice_resent') {
        setStatusNotice(
          `أعاد الوكيل إرسال تفاصيل الفاتورة ${activeQueueItem.invoiceNumber} ورابط السداد عبر واتساب تلقائياً.`
        );
      } else {
        setStatusNotice(`تم تحليل رد العميل وإرسال رد وكيل التحصيل بنجاح.`);
      }
    } catch (err) {
      setLocalError((err as Error).message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleFileUpload = async (file: File) => {
    setLocalError(null);
    setStatusNotice(null);
    setBusyAction('receipt');
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result || '');
          resolve(result.includes(',') ? result.split(',')[1] : result);
        };
        reader.onerror = () => reject(new Error('تعذر قراءة ملف الإيصال المرفق.'));
        reader.readAsDataURL(file);
      });
      const res = await onVerifyBankReceipt({
        targetInvoiceId: activeQueueItem?.invoiceId,
        fileBase64: base64,
        mimeType: file.type || 'image/png',
        fileName: file.name,
      });
      setLastReceiptResult(res);
      if (res.matchResult.matched) {
        setStatusNotice(
          `تمت مطابقة الإيصال وإغلاق الفاتورة ${res.matchResult.invoice?.invoiceNumber} وإرسال إيصال الاستلام الرسمي للعميل.`
        );
      } else {
        setStatusNotice(
          res.matchResult.discrepancyReason ||
            'تمت قراءة الإيصال ولم تتطابق الحركة مع كشف الحساب البنكي بعد.'
        );
      }
    } catch (err) {
      setLocalError((err as Error).message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleSendSampleReceiptImage = async () => {
    if (!matchingSampleBankTx) {
      setLocalError('لا توجد حوالة بنكية مفتوحة مطابقة في المنشأة الحالية للتجربة.');
      return;
    }
    const targetInv =
      queue.find(
        (q) => Math.abs(q.amountSar - matchingSampleBankTx.creditAmount) <= 1
      ) || activeQueueItem;
    const base64 = renderSampleReceiptCanvasToBase64({
      bankName: matchingSampleBankTx.bankName,
      reference: matchingSampleBankTx.reference,
      valueDate: matchingSampleBankTx.valueDate,
      amountSar: matchingSampleBankTx.creditAmount,
      invoiceNumber: targetInv?.invoiceNumber || 'SAL-2026-105',
      customerName: targetInv?.customerName || 'مقهى السحاب',
    });
    if (!base64) {
      setLocalError('تعذر توليد صورة الإيصال البنكي.');
      return;
    }
    setLocalError(null);
    setStatusNotice(null);
    setBusyAction('receipt');
    try {
      const res = await onVerifyBankReceipt({
        targetInvoiceId: targetInv?.invoiceId,
        fileBase64: base64,
        mimeType: 'image/png',
        fileName: `receipt_${matchingSampleBankTx.reference}.png`,
      });
      setLastReceiptResult(res);
      if (res.matchResult.matched) {
        setStatusNotice(
          `تمت قراءة صورة الإيصال آلياً ومطابقتها مع ${matchingSampleBankTx.reference} وإغلاق الفاتورة ${res.matchResult.invoice?.invoiceNumber} فوراً.`
        );
      } else {
        setStatusNotice(
          res.matchResult.discrepancyReason ||
            'تم استخراج البيانات ولم تتطابق مع البنك.'
        );
      }
    } catch (err) {
      setLocalError((err as Error).message);
    } finally {
      setBusyAction(null);
    }
  };

  const collectionLogs = snapshot.collectionLogs || [];

  return (
    <div className="space-y-8" data-testid="collections-agent-view">
      {/* Header */}
      <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400 mb-1.5">
            <Sparkles className="w-4 h-4" />
            <span>الوكيل المالي المستقل عبر واتساب</span>
          </div>
          <h2 className="text-xl lg:text-2xl font-bold text-slate-900 dark:text-slate-100">
            وكيل التحصيل والربحية الذكي عبر واتساب — {snapshot.organization.name}
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            تحصيل استباقي متدرج، فهم ردود العملاء وجدولة المواعيد آلياً، مطابقة إيصالات التحويل البنكي من المحادثة، وحماية السيولة قبل العجز بـ 15–30 يوماً.
          </p>
        </div>
        <button
          type="button"
          disabled={busyAction !== null || queue.length === 0}
          onClick={() => handleTriggerWave()}
          data-testid="dispatch-collection-wave-btn"
          className="px-4 py-2.5 text-xs lg:text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-xl inline-flex items-center gap-2 self-start lg:self-auto whitespace-nowrap"
        >
          {busyAction === 'wave' ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Send className="w-4 h-4" />
          )}
          <span>{cashflowGuard.recommendedActionLabel}</span>
        </button>
      </section>

      {localError && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 flex items-center justify-between gap-3 text-xs lg:text-sm text-red-800 dark:text-red-300"
        >
          <span>{localError}</span>
          <button
            type="button"
            onClick={() => setLocalError(null)}
            className="text-xs font-semibold underline shrink-0"
          >
            إغلاق
          </button>
        </div>
      )}

      {statusNotice && (
        <div
          role="status"
          className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex items-center justify-between gap-3 text-xs lg:text-sm text-emerald-900 dark:text-emerald-200"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <span>{statusNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusNotice(null)}
            className="text-xs font-semibold underline shrink-0"
          >
            إغلاق
          </button>
        </div>
      )}

      {/* Pillar 3: Predictive Cashflow Guard (15-30 days ahead) */}
      <section
        aria-label="مراقب نزيف السيولة الاستباقي"
        data-testid="predictive-cashflow-guard-section"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <ShieldAlert
                className={`w-4 h-4 shrink-0 ${
                  cashflowGuard.hasDeficitAlert
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-emerald-700 dark:text-emerald-400'
                }`}
              />
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                مراقبة نزيف السيولة واقتراح القرار (توقع 15–30 يوماً قادماً)
              </h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              مقارنة الرصيد البنكي والتحصيلات المجدولة مع التزامات الرواتب والإيجار وفواتير الموردين وأوامر الشراء.
            </p>
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            التاريخ المرجعي: {cashflowGuard.referenceDate} · الأفق: {cashflowGuard.horizonDays} يوماً
          </div>
        </div>

        {/* 4 Summary Metrics */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              السيولة النقدية الحالية
            </div>
            <div className="mt-1.5 text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums">
              {formatSar(cashflowGuard.openingCashSar)}
            </div>
            <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              + تحصيلات متاحة للتحصيل السريع: {formatSar(cashflowGuard.recoverableByCollectionsSar)}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              إجمالي الالتزامات (30 يوماً)
            </div>
            <div className="mt-1.5 text-lg font-bold text-slate-900 dark:text-slate-100 tabular-nums">
              {formatSar(cashflowGuard.totalCommitmentsSar)}
            </div>
            <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              رواتب {formatSar(cashflowGuard.totalPayrollCommitmentsSar)} · إيجار وموردين{' '}
              {formatSar(
                cashflowGuard.totalRentCommitmentsSar +
                  cashflowGuard.totalSupplierCommitmentsSar
              )}
            </div>
          </div>

          <div
            className={`p-4 rounded-xl border ${
              cashflowGuard.hasDeficitAlert
                ? 'bg-red-50/70 dark:bg-red-950/30 border-red-200 dark:border-red-800/80'
                : 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/80'
            }`}
          >
            <div className="text-xs text-slate-600 dark:text-slate-300">
              أدنى رصيد نقدي متوقع
            </div>
            <div
              className={`mt-1.5 text-lg font-bold tabular-nums ${
                cashflowGuard.projectedLowestCashSar < 0
                  ? 'text-red-700 dark:text-red-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {formatSignedSar(cashflowGuard.projectedLowestCashSar)}
            </div>
            <div className="mt-1 text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
              {cashflowGuard.daysUntilFirstDeficit !== null
                ? `يبدأ العجز بعد ${cashflowGuard.daysUntilFirstDeficit} يوماً (${cashflowGuard.firstDeficitDate})`
                : `بتاريخ ${cashflowGuard.projectedLowestCashDate}`}
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              الأثر المتوقع بعد التحصيل الفوري
            </div>
            <div
              className={`mt-1.5 text-lg font-bold tabular-nums ${
                cashflowGuard.postCollectionLowestCashSar >= 0
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-amber-700 dark:text-amber-400'
              }`}
            >
              {formatSignedSar(cashflowGuard.postCollectionLowestCashSar)}
            </div>
            <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {cashflowGuard.postCollectionLowestCashSar >
              cashflowGuard.projectedLowestCashSar
                ? `تحسّن بمقدار +${formatSar(
                    cashflowGuard.postCollectionLowestCashSar -
                      cashflowGuard.projectedLowestCashSar
                  )} عن أدنى رصيد متوقع`
                : 'تحسن متوقع في أدنى نقطة سيولة عند استجابة العملاء'}
            </div>
          </div>
        </div>

        {/* Single Actionable Owner Decision Banner */}
        <div
          className={`p-4 rounded-xl border flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${
            cashflowGuard.hasDeficitAlert
              ? 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800/80 text-red-950 dark:text-red-100'
              : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/80 text-emerald-950 dark:text-emerald-100'
          }`}
        >
          <div className="flex items-start gap-3">
            {cashflowGuard.hasDeficitAlert ? (
              <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
            )}
            <div className="text-xs lg:text-sm leading-relaxed">
              {cashflowGuard.singleOwnerAlertMessage}
            </div>
          </div>
          <button
            type="button"
            disabled={busyAction !== null || queue.length === 0}
            onClick={() => handleTriggerWave(cashflowGuard.targetInvoiceIdsToCollect)}
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-700 hover:bg-slate-800 dark:hover:bg-emerald-600 disabled:opacity-50 rounded-lg shrink-0 whitespace-nowrap"
          >
            تنفيذ القرار الفوري عبر واتساب
          </button>
        </div>

        {/* 30-Day Cashflow Forecast Bars */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-slate-700 dark:text-slate-300">
              مسار السيولة اليومي المتوقع (اضغط على أي يوم لمعاينة التزاماته)
            </span>
            {inspectedGuardDay && (
              <span className="text-slate-600 dark:text-slate-300 tabular-nums">
                يوم +{inspectedGuardDay.dayOffset} ({inspectedGuardDay.dateKey}): الرصيد{' '}
                <strong
                  className={
                    inspectedGuardDay.projectedCashSar < 0
                      ? 'text-red-700 dark:text-red-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }
                >
                  {formatSignedSar(inspectedGuardDay.projectedCashSar)}
                </strong>
                {inspectedGuardDay.commitmentLabels.length > 0 &&
                  ` · التزامات: ${inspectedGuardDay.commitmentLabels.join('، ')}`}
              </span>
            )}
          </div>

          <div className="overflow-x-auto pb-1">
            <div className="min-w-[640px] grid grid-cols-[repeat(31,minmax(0,1fr))] gap-1 items-end h-28 pt-2 px-2 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800">
              {cashflowGuard.days.map((d) => {
                const heightPct = Math.max(
                  10,
                  Math.min(100, (Math.abs(d.projectedCashSar) / maxAbsProjectedCash) * 100)
                );
                const selected = d.dayOffset === inspectedGuardDay?.dayOffset;
                return (
                  <button
                    key={d.dateKey}
                    type="button"
                    onClick={() => setSelectedDayOffset(d.dayOffset)}
                    title={`${d.dateKey}: ${formatSignedSar(d.projectedCashSar)}`}
                    className={`group flex flex-col items-center justify-end h-full pb-1 rounded-xs transition-colors ${
                      selected ? 'bg-slate-200/70 dark:bg-slate-700/70' : 'hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <div
                      className={`w-full max-w-[12px] rounded-t-xs transition-all ${
                        d.isDeficit
                          ? 'bg-red-500 dark:bg-red-500'
                          : d.expectedCollectionsSar > 0
                          ? 'bg-emerald-600 dark:bg-emerald-500'
                          : 'bg-slate-400 dark:bg-slate-500'
                      }`}
                      style={{ height: `${heightPct}%` }}
                    />
                    <span className="mt-1 text-[9px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {d.dayOffset % 5 === 0 ? d.dayOffset : ''}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Pillar 1 & 2: Proactive Collections Queue + Live WhatsApp Chat + Bank Receipt Matching */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Queue: Open Receivables */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                جدول التحصيل الاستباقي المتدرج
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {queue.length} فواتير آجلة قيد المتابعة الآلية عبر واتساب
              </p>
            </div>
          </div>

          {queue.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              جميع فواتير المبيعات في هذه المنشأة مسددة ومغلقة بالكامل.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {queue.map((item) => {
                const isSelected = activeQueueItem?.invoiceId === item.invoiceId;
                return (
                  <div
                    key={item.invoiceId}
                    onClick={() => setSelectedInvoiceId(item.invoiceId)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedInvoiceId(item.invoiceId);
                      }
                    }}
                    className={`p-4 cursor-pointer transition-colors space-y-2.5 ${
                      isSelected
                        ? 'bg-emerald-50/60 dark:bg-emerald-950/25'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {item.customerName}
                          </span>
                          <span
                            className={`text-[11px] font-medium px-2 py-0.5 rounded-md border ${getStageBadgeClasses(
                              item.stage
                            )}`}
                          >
                            {item.stageLabelAr}
                          </span>
                        </div>
                        <div className="mt-1 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2 tabular-nums">
                          <span dir="ltr" className="font-mono">
                            {item.invoiceNumber}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>الاستحقاق: {item.dueDate}</span>
                        </div>
                      </div>
                      <div className="text-sm font-bold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
                        {formatSar(item.amountSar)}
                      </div>
                    </div>

                    {item.promisedPayDate && (
                      <div className="text-xs text-sky-800 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 rounded-lg px-2.5 py-1.5 inline-flex items-center gap-1.5 tabular-nums">
                        <CalendarClock className="w-3.5 h-3.5 shrink-0" />
                        <span>وعد سداد مجدول تلقائياً: {item.promisedPayDate}</span>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span
                        dir="ltr"
                        className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate max-w-[210px]"
                      >
                        {item.paymentLinkUrl}
                      </span>
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedInvoiceId(item.invoiceId);
                          handleTriggerWave([item.invoiceId]);
                        }}
                        className="px-2.5 py-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-300 bg-white dark:bg-slate-800 border border-emerald-200 dark:border-emerald-700 hover:bg-emerald-50 dark:hover:bg-slate-700 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Send className="w-3 h-3" />
                        <span>إرسال تذكير واتساب</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Panel: Live WhatsApp Conversation + Receipt Matcher */}
        <div className="lg:col-span-7 space-y-6">
          {/* WhatsApp Conversational Collections Simulator */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <MessageSquareText className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    {activeQueueItem
                      ? `محادثة التحصيل — ${activeQueueItem.customerName} (${activeQueueItem.invoiceNumber})`
                      : 'محادثة التحصيل عبر واتساب'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    فهم ذكي لردود العملاء وجدولة المواعيد وإعادة إرسال الفاتورة تلقائياً
                  </p>
                </div>
              </div>
              {activeQueueItem && (
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                  {formatSar(activeQueueItem.amountSar)}
                </span>
              )}
            </div>

            {/* Messages Thread */}
            <div className="p-4 space-y-3 max-h-72 overflow-y-auto bg-slate-50/70 dark:bg-slate-950/50">
              {activeConversationMessages.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-6">
                  اضغط «إرسال تذكير واتساب» أو أرسل رد عميل لاختبار التحصيل الذكي.
                </p>
              ) : (
                activeConversationMessages.map((msg) => {
                  const isCustomer = msg.sender === 'customer';
                  return (
                    <div
                      key={msg.id}
                      className={`flex ${isCustomer ? 'justify-start' : 'justify-end'}`}
                    >
                      <div
                        className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-xs lg:text-sm space-y-1 border ${
                          isCustomer
                            ? 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                            : 'bg-emerald-700 dark:bg-emerald-800 border-emerald-700 dark:border-emerald-700 text-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3 text-[11px] opacity-80">
                          <span>{isCustomer ? 'العميل' : 'وكيل التحصيل الذكي'}</span>
                          <span className="tabular-nums">
                            {formatShortDate(msg.timestamp)}
                          </span>
                        </div>
                        {msg.attachmentName && (
                          <div className="text-[11px] inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                            <FileImage className="w-3 h-3" />
                            <span dir="ltr">{msg.attachmentName}</span>
                          </div>
                        )}
                        <p className="whitespace-pre-line leading-relaxed">{msg.text}</p>
                        {msg.guardrailNote && (
                          <div
                            className={`text-[10px] pt-1 ${
                              isCustomer
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-emerald-100'
                            }`}
                          >
                            {msg.guardrailNote}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Reply Form & Quick Test Chips */}
            <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  تجربة رد عميل فوري:
                </span>
                <button
                  type="button"
                  disabled={busyAction !== null || !activeQueueItem}
                  onClick={() => handleReplySubmit('سأدفع يوم الأحد')}
                  data-testid="quick-reply-sunday-btn"
                  className="px-2.5 py-1 text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-50"
                >
                  «سأدفع يوم الأحد»
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null || !activeQueueItem}
                  onClick={() => handleReplySubmit('أرسل لي الفاتورة مرة أخرى')}
                  data-testid="quick-reply-resend-btn"
                  className="px-2.5 py-1 text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-50"
                >
                  «أرسل لي الفاتورة مرة أخرى»
                </button>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleReplySubmit();
                }}
                className="flex flex-col sm:flex-row gap-2"
              >
                <input
                  type="text"
                  value={replyInput}
                  onChange={(e) => setReplyInput(e.target.value)}
                  disabled={!activeQueueItem || busyAction !== null}
                  placeholder="اكتب رد العميل على واتساب (مثال: سأحوّل لك المبلغ يوم الخميس)..."
                  className="flex-1 px-3 py-2 text-xs lg:text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={busyAction !== null || !activeQueueItem || !replyInput.trim()}
                  className="px-4 py-2 text-xs lg:text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                >
                  {busyAction === 'reply' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Send className="w-4 h-4" />
                  )}
                  <span>معالجة رد العميل بالذكاء الاصطناعي</span>
                </button>
              </form>
            </div>
          </div>

          {/* Pillar 2: Instant Bank Transfer Receipt Verification */}
          <div
            data-testid="bank-receipt-matcher-card"
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Banknote className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    مطابقة إيصالات التحويل البنكي الفورية من المحادثة
                  </h3>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  ارفع صورة إيصال تحويل العميل لقراءة المبلغ والتاريخ والمرجع ومطابقتها مع الحساب البنكي وإغلاق الفاتورة وإصدار إيصال استلام رسمي فوراً.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,application/pdf"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleFileUpload(file);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => fileInputRef.current?.click()}
                className="px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg inline-flex items-center gap-2"
              >
                <Upload className="w-4 h-4" />
                <span>رفع صورة إيصال تحويل بنكي</span>
              </button>

              <button
                type="button"
                disabled={busyAction !== null || !matchingSampleBankTx}
                onClick={() => void handleSendSampleReceiptImage()}
                data-testid="sample-bank-receipt-btn"
                className="px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-emerald-700 hover:bg-slate-800 dark:hover:bg-emerald-600 disabled:opacity-50 rounded-lg inline-flex items-center gap-2"
              >
                {busyAction === 'receipt' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Receipt className="w-4 h-4" />
                )}
                <span>
                  {matchingSampleBankTx
                    ? `محاكاة إرسال صورة إيصال (${matchingSampleBankTx.reference} · ${formatSar(matchingSampleBankTx.creditAmount)})`
                    : 'لا توجد حوالة بنكية معلقة للمطابقة'}
                </span>
              </button>
            </div>

            {lastReceiptResult && (
              <div
                className={`p-4 rounded-xl border text-xs space-y-2 ${
                  lastReceiptResult.matchResult.matched
                    ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-950 dark:text-emerald-100'
                    : 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-950 dark:text-amber-100'
                }`}
              >
                <div className="font-semibold flex flex-wrap items-center gap-3 tabular-nums">
                  <span>
                    المبلغ المستخرج:{' '}
                    {lastReceiptResult.extractedReceipt.amountSar !== null
                      ? formatSar(lastReceiptResult.extractedReceipt.amountSar)
                      : 'غير مقروء'}
                  </span>
                  <span>
                    المرجع: {lastReceiptResult.extractedReceipt.bankReference || '—'}
                  </span>
                  <span>
                    التاريخ: {lastReceiptResult.extractedReceipt.transferDate || '—'}
                  </span>
                </div>
                <p className="whitespace-pre-line leading-relaxed">
                  {lastReceiptResult.matchResult.matched
                    ? lastReceiptResult.matchResult.officialReceiptText
                    : lastReceiptResult.matchResult.discrepancyReason}
                </p>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Audit Log of Autonomous Collections Actions */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            سجل عمليات التحصيل والمطابقة التلقائية ({collectionLogs.length})
          </h3>
        </div>
        {collectionLogs.length === 0 ? (
          <div className="p-6 text-xs text-slate-500 dark:text-slate-400">
            لا توجد عمليات تحصيل مسجلة بعد.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-right">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-3 px-4 font-semibold">الفاتورة</th>
                  <th className="py-3 px-4 font-semibold">العميل</th>
                  <th className="py-3 px-4 font-semibold">الإجراء الآلي</th>
                  <th className="py-3 px-4 font-semibold">المبلغ</th>
                  <th className="py-3 px-4 font-semibold">التفاصيل / الموعد المجدول</th>
                  <th className="py-3 px-4 font-semibold">التوقيت</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {collectionLogs.slice(0, 12).map((log) => (
                  <tr
                    key={log.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                  >
                    <td className="py-3 px-4 font-mono whitespace-nowrap" dir="ltr">
                      {log.invoiceNumber}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {log.customerName}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {log.eventType === 'receipt_matched'
                        ? 'مطابقة إيصال وإغلاق الفاتورة'
                        : log.eventType === 'promise_scheduled'
                        ? 'جدولة وعد سداد تلقائية'
                        : log.eventType === 'invoice_resent'
                        ? 'إعادة إرسال الفاتورة والرابط'
                        : log.eventType === 'receipt_mismatch'
                        ? 'عدم تطابق الحوالة بعد'
                        : 'إرسال تذكير واتساب'}
                    </td>
                    <td className="py-3 px-4 tabular-nums whitespace-nowrap">
                      {typeof log.amountSar === 'number'
                        ? formatSar(log.amountSar)
                        : '—'}
                    </td>
                    <td className="py-3 px-4 max-w-md truncate text-slate-600 dark:text-slate-300">
                      {log.scheduledNextDate
                        ? `الموعد القادم: ${log.scheduledNextDate} · `
                        : ''}
                      {log.bankReference ? `مرجع ${log.bankReference} · ` : ''}
                      {log.messageText}
                    </td>
                    <td className="py-3 px-4 tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {formatShortDate(log.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
