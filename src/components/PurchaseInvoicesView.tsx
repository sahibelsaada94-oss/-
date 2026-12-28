import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  MessageSquareWarning,
  Mic,
  MicOff,
  QrCode,
  Search,
  Upload,
  XCircle,
} from 'lucide-react';
import { mergeVoiceTranscript, useVoiceToText } from '../hooks/useVoiceToText';
import {
  STALE_PENDING_INVOICE_DAYS,
  decodeZatcaTlvBase64,
  detectStalePendingPurchaseInvoices,
  generateSupplierDisputeMessage,
} from '../lib/ledgerEngine';
import {
  buildPurchasesPdfReport,
  buildSinglePurchaseInvoicePdfReport,
  type PdfReportSpec,
} from '../lib/reportBuilders';
import { PURCHASE_PRESETS } from '../lib/seedData';
import type {
  Invoice,
  InvoiceItem,
  LedgerSnapshot,
  StalePendingInvoiceSummary,
  UserRole,
} from '../types/ledger';
import {
  formatNumber,
  formatSar,
  getInvoiceSourceLabel,
  getInvoiceStatusLabel,
} from '../utils/formatters';
import { ExportPdfButton } from './ExportPdfButton';

interface PurchaseInvoicesViewProps {
  snapshot: LedgerSnapshot;
  selectedInvoiceId?: string;
  userRole?: UserRole;
  onIngestInvoice: (payload: {
    source: Invoice['source'];
    rawText?: string;
    fileBase64?: string;
    mimeType?: string;
    fileName?: string;
  }) => Promise<string | null>;
  onDecideInvoice: (
    invoiceId: string,
    decision: 'approved' | 'disputed',
    editedItems?: Array<{
      id: string;
      quantity: number | null;
      unitPrice: number | null;
      lineTotal: number | null;
    }>
  ) => Promise<void>;
  onExportPdf: (spec: PdfReportSpec) => Promise<void>;
}

export function PurchaseInvoicesView({
  snapshot,
  selectedInvoiceId,
  userRole = 'owner',
  onIngestInvoice,
  onDecideInvoice,
  onExportPdf,
}: PurchaseInvoicesViewProps) {
  const canEditPurchases = userRole === 'owner' || userRole === 'accountant';
  const purchaseInvoices = snapshot.invoices.filter(
    (i) => i.direction === 'purchase'
  );

  const staleInvoicesMap = useMemo(() => {
    const staleList = detectStalePendingPurchaseInvoices(purchaseInvoices);
    return new Map<string, StalePendingInvoiceSummary>(
      staleList.map((s) => [s.invoiceId, s])
    );
  }, [purchaseInvoices]);

  const [activeId, setActiveId] = useState<string>(
    selectedInvoiceId &&
      purchaseInvoices.some((i) => i.id === selectedInvoiceId)
      ? selectedInvoiceId
      : purchaseInvoices[0]?.id || ''
  );
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'pending_review' | 'approved' | 'disputed'
  >('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Ingestion form state
  const [showIngestPanel, setShowIngestPanel] = useState(false);
  const [rawText, setRawText] = useState('');
  const [source, setSource] = useState<Invoice['source']>('whatsapp_pdf');
  const [fileInfo, setFileInfo] = useState<{
    name: string;
    mimeType: string;
    base64: string;
  } | null>(null);
  const [isIngesting, setIsIngesting] = useState(false);
  const [ingestError, setIngestError] = useState<string | null>(null);

  const voice = useVoiceToText({
    lang: 'ar-SA',
    onFinalTranscript: (transcript) => {
      setRawText((prev) => mergeVoiceTranscript(prev, transcript));
    },
  });

  // Human-in-the-loop editing state for unclear/missing fields
  const [editedLines, setEditedLines] = useState<
    Record<string, { quantity: string; unitPrice: string }>
  >({});
  const [isSavingDecision, setIsSavingDecision] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);

  // Supplier WhatsApp dispute draft state
  const [disputeDraft, setDisputeDraft] = useState<string | null>(null);
  const [copiedDispute, setCopiedDispute] = useState(false);

  const liveZatcaDecoded = rawText.trim()
    ? decodeZatcaTlvBase64(rawText.trim())
    : null;

  useEffect(() => {
    if (
      selectedInvoiceId &&
      purchaseInvoices.some((i) => i.id === selectedInvoiceId)
    ) {
      setActiveId(selectedInvoiceId);
    } else if (
      !purchaseInvoices.some((i) => i.id === activeId) &&
      purchaseInvoices[0]
    ) {
      setActiveId(purchaseInvoices[0].id);
    }
  }, [selectedInvoiceId, snapshot.invoices]);

  const activeInvoice =
    purchaseInvoices.find((i) => i.id === activeId) || purchaseInvoices[0];
  const activeLines: InvoiceItem[] = activeInvoice
    ? snapshot.invoiceItems.filter((ii) => ii.invoiceId === activeInvoice.id)
    : [];
  const activeStaleInfo = activeInvoice
    ? staleInvoicesMap.get(activeInvoice.id)
    : undefined;

  useEffect(() => {
    const initialEdits: Record<string, { quantity: string; unitPrice: string }> =
      {};
    for (const line of activeLines) {
      initialEdits[line.id] = {
        quantity: line.quantity !== null ? String(line.quantity) : '',
        unitPrice: line.unitPrice !== null ? String(line.unitPrice) : '',
      };
    }
    setEditedLines(initialEdits);
    setDecisionError(null);
    setDisputeDraft(null);
    setCopiedDispute(false);
  }, [activeInvoice?.id]);

  const filteredInvoices = purchaseInvoices.filter((inv) => {
    if (statusFilter !== 'all' && inv.status !== statusFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      return (
        inv.partyName.toLowerCase().includes(q) ||
        inv.invoiceNumber.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      setFileInfo({
        name: file.name,
        mimeType: file.type || 'image/jpeg',
        base64,
      });
      setSource(file.type === 'application/pdf' ? 'whatsapp_pdf' : 'whatsapp_image');
    };
    reader.readAsDataURL(file);
  };

  const handleSubmitIngest = async (e: React.FormEvent) => {
    e.preventDefault();
    setIngestError(null);
    if (!rawText.trim() && !fileInfo) {
      setIngestError('يرجى لصق نص/بيانات الفاتورة أو رفع ملف صورة/PDF.');
      return;
    }
    setIsIngesting(true);
    try {
      const createdId = await onIngestInvoice({
        source,
        rawText: rawText.trim() || undefined,
        fileBase64: fileInfo?.base64,
        mimeType: fileInfo?.mimeType,
        fileName: fileInfo?.name,
      });
      if (createdId) {
        setActiveId(createdId);
      }
      setRawText('');
      setFileInfo(null);
      setShowIngestPanel(false);
    } catch (err) {
      setIngestError((err as Error).message);
    } finally {
      setIsIngesting(false);
    }
  };

  const handlePresetIngest = async (presetId: string) => {
    const preset = PURCHASE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setIngestError(null);
    setIsIngesting(true);
    try {
      const createdId = await onIngestInvoice({
        source: preset.source,
        rawText: preset.rawText,
      });
      if (createdId) {
        setActiveId(createdId);
      }
      setShowIngestPanel(false);
    } catch (err) {
      setIngestError((err as Error).message);
    } finally {
      setIsIngesting(false);
    }
  };

  const handleDecision = async (decision: 'approved' | 'disputed') => {
    if (!activeInvoice) return;
    setDecisionError(null);

    const parsedEdits = activeLines.map((line) => {
      const edit = editedLines[line.id];
      const q = edit?.quantity?.trim() ? Number(edit.quantity) : null;
      const p = edit?.unitPrice?.trim() ? Number(edit.unitPrice) : null;
      return {
        id: line.id,
        quantity: q !== null && !Number.isNaN(q) ? q : null,
        unitPrice: p !== null && !Number.isNaN(p) ? p : null,
        lineTotal:
          q !== null && p !== null && !Number.isNaN(q) && !Number.isNaN(p)
            ? Number((q * p).toFixed(2))
            : line.lineTotal,
      };
    });

    if (
      decision === 'approved' &&
      parsedEdits.some((l) => l.quantity === null || l.unitPrice === null)
    ) {
      setDecisionError(
        'تحتوي الفاتورة على حقول غير واضحة (مفقودة). يرجى إدخال الكمية وسعر الوحدة يدوياً قبل الاعتماد.'
      );
      return;
    }

    setIsSavingDecision(true);
    try {
      await onDecideInvoice(activeInvoice.id, decision, parsedEdits);
    } catch (err) {
      setDecisionError((err as Error).message);
    } finally {
      setIsSavingDecision(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Ingestion Trigger */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            استلام فواتير المشتريات ومراقبة الأسعار
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            استخلاص تلقائي من واتساب مع مقارنة فورية بآخر تكلفة شراء وكشف الحقول غير الواضحة.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <ExportPdfButton
            label="تصدير PDF"
            getSpec={() => buildPurchasesPdfReport(snapshot, statusFilter)}
            onExportPdf={onExportPdf}
            className="py-2.5"
          />
          <button
            type="button"
            disabled={!canEditPurchases}
            onClick={() => setShowIngestPanel((v) => !v)}
            className="px-4 py-2.5 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap inline-flex items-center gap-2"
          >
            <Upload className="w-4 h-4" />
            <span>
              {showIngestPanel
                ? 'إغلاق نموذج الاستلام'
                : 'استلام فاتورة مورد (واتساب)'}
            </span>
          </button>
        </div>
      </div>

      {!canEditPurchases && (
        <div className="p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-300">
          وضع العرض فقط: دور مندوب المبيعات يتيح استعراض فواتير المشتريات دون استلام فواتير جديدة أو اعتماد الأسعار (متاح للمالك أو المحاسب).
        </div>
      )}

      {canEditPurchases && staleInvoicesMap.size > 0 && (
        <div
          role="status"
          data-testid="stale-invoices-banner"
          className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
            <span>
              تنبيه المدير المالي: توجد{' '}
              <strong className="tabular-nums">{staleInvoicesMap.size}</strong>{' '}
              فواتير مشتريات مر عليها أكثر من {STALE_PENDING_INVOICE_DAYS} أيام
              دون اتخاذ قرار (موافقة أو رفض).
            </span>
          </div>
          <button
            type="button"
            onClick={() => setStatusFilter('pending_review')}
            className="px-2.5 py-1 text-[11px] font-semibold bg-amber-600 hover:bg-amber-700 text-white rounded-md whitespace-nowrap"
          >
            عرض الفواتير المعلقة
          </button>
        </div>
      )}

      {/* Ingestion Panel */}
      {showIngestPanel && canEditPurchases && (
        <section
          aria-label="استلام فاتورة مشتريات جديدة"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5"
        >
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                محاكاة استلام فاتورة عبر واتساب أو رفع ملف
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                يدعم الصور، ملفات PDF، النصوص، الإملاء الصوتي بالعربية، بيانات JSON، أو رموز ZATCA QR بصيغة TLV Base64.
              </p>
            </div>
          </div>

          {/* 4 Realistic One-Click Saudi Presets */}
          <div className="space-y-2">
            <span className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              نماذج تجريبية جاهزة (محاكاة رسالة واتساب واردة من المورد):
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {PURCHASE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  disabled={isIngesting}
                  onClick={() => handlePresetIngest(preset.id)}
                  className="text-right p-3.5 border border-slate-200 dark:border-slate-700 hover:border-emerald-600 hover:bg-emerald-50/40 dark:hover:bg-emerald-950/30 rounded-lg transition-colors disabled:opacity-50"
                >
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {preset.label}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    {preset.subtitle}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <form
            onSubmit={handleSubmitIngest}
            className="space-y-4 pt-2 border-t border-slate-100 dark:border-slate-800"
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="invoice-file-upload"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  رفع صورة أو ملف PDF للفاتورة (اختياري)
                </label>
                <input
                  id="invoice-file-upload"
                  type="file"
                  accept="image/*,application/pdf"
                  onChange={handleFileChange}
                  className="block w-full text-xs text-slate-600 dark:text-slate-300 file:ml-3 file:py-2 file:px-3 file:rounded-lg file:border file:border-slate-200 dark:file:border-slate-700 file:text-xs file:font-medium file:bg-slate-50 dark:file:bg-slate-800 file:text-slate-700 dark:file:text-slate-200 hover:file:bg-slate-100"
                />
                {fileInfo && (
                  <p className="mt-1.5 text-xs text-emerald-700 dark:text-emerald-400">
                    تم إرفاق: {fileInfo.name}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="invoice-source-select"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  قناة الاستلام
                </label>
                <select
                  id="invoice-source-select"
                  value={source}
                  onChange={(e) => setSource(e.target.value as Invoice['source'])}
                  className="w-full border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-sm bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                >
                  <option value="whatsapp_pdf">ملف PDF عبر واتساب</option>
                  <option value="whatsapp_image">صورة فاتورة عبر واتساب</option>
                  <option value="zatca_qr">بيانات زاتكا QR / JSON</option>
                </select>
              </div>
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <label
                  htmlFor="invoice-raw-text"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  نص الفاتورة أو الملاحظات الصوتية / رمز ZATCA TLV Base64
                </label>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    data-testid="purchase-voice-btn"
                    onClick={voice.toggleListening}
                    aria-pressed={voice.isListening}
                    className={`px-2.5 py-1 text-xs font-medium rounded-lg border inline-flex items-center gap-1.5 transition-colors ${
                      voice.isListening
                        ? 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 border-red-300 dark:border-red-700'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                    }`}
                  >
                    {voice.isListening ? (
                      <>
                        <MicOff className="w-3.5 h-3.5" />
                        <span>إيقاف التسجيل الصوتي</span>
                      </>
                    ) : (
                      <>
                        <Mic className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                        <span>إملاء صوتي</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const tlvPreset = PURCHASE_PRESETS.find(
                        (p) => p.id === 'preset_zatca_tlv'
                      );
                      if (tlvPreset) {
                        setRawText(tlvPreset.rawText);
                        setSource('zatca_qr');
                      }
                    }}
                    className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 inline-flex items-center gap-1"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>تعبئة وفك تشفير رمز ZATCA QR</span>
                  </button>
                </div>
              </div>

              {voice.isListening && (
                <div
                  role="status"
                  className="mb-2 px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-300"
                >
                  جارٍ الاستماع (العربية)... {voice.interimText || 'تحدث الآن لتسجيل تفاصيل الفاتورة أو الملاحظات'}
                </div>
              )}

              {voice.voiceError && (
                <div
                  role="alert"
                  className="mb-2 px-3 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-300"
                >
                  {voice.voiceError}
                </div>
              )}

              <textarea
                id="invoice-raw-text"
                dir="auto"
                rows={4}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder="الصق هنا نص الفاتورة الضريبية، أو سجّل ملاحظاتك بالصوت، أو الصق رمز ZATCA QR..."
                className="w-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg p-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            {liveZatcaDecoded && (
              <div className="p-3.5 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 space-y-2 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-emerald-900 dark:text-emerald-300">
                  <QrCode className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                  <span>تم فك تشفير رمز ZATCA TLV Base64 بنجاح:</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-slate-700 dark:text-slate-300">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">
                      المورد:{' '}
                    </span>
                    <strong className="text-slate-900 dark:text-slate-100">
                      {liveZatcaDecoded.sellerName}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">
                      الرقم الضريبي:{' '}
                    </span>
                    <span
                      dir="ltr"
                      className="font-mono text-slate-900 dark:text-slate-100"
                    >
                      {liveZatcaDecoded.vatNumber}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">
                      الإجمالي (شامل الضريبة):{' '}
                    </span>
                    <strong className="tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {formatSar(liveZatcaDecoded.totalWithVat)}
                    </strong>
                    <span className="text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {' '}
                      (ضريبة {formatSar(liveZatcaDecoded.vatAmount)})
                    </span>
                  </div>
                </div>
              </div>
            )}

            {ingestError && (
              <div
                role="alert"
                className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-300"
              >
                {ingestError}
              </div>
            )}

            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowIngestPanel(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={isIngesting}
                className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg"
              >
                {isIngesting
                  ? 'جارٍ القراءة والمقارنة...'
                  : 'استخلاص ومقارنة الأسعار'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Main Split: Invoices List + Line-by-Line Comparison & HITL Review */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* List Column */}
        <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                aria-label="بحث في فواتير المشتريات"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث باسم المورد أو رقم الفاتورة..."
                className="w-full pr-9 pl-3 py-2 text-xs border border-slate-200 dark:border-slate-700 rounded-lg bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:bg-white dark:focus:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg overflow-x-auto">
              {(
                [
                  ['all', 'الكل'],
                  ['pending_review', 'للمراجعة'],
                  ['approved', 'معتمدة'],
                  ['disputed', 'متنازع'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStatusFilter(key)}
                  className={`flex-1 px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                    statusFilter === key
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {filteredInvoices.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              لا توجد فواتير مشتريات مطابقة للتصفية الحالية.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredInvoices.map((inv) => {
                const isSelected = activeInvoice?.id === inv.id;
                const staleInfo = staleInvoicesMap.get(inv.id);
                return (
                  <button
                    key={inv.id}
                    type="button"
                    onClick={() => setActiveId(inv.id)}
                    className={`w-full text-right p-4 transition-colors block ${
                      isSelected
                        ? 'bg-emerald-50/70 dark:bg-emerald-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {inv.partyName}
                      </span>
                      <span className="text-sm tabular-nums font-semibold text-slate-900 dark:text-slate-100 shrink-0 whitespace-nowrap">
                        {formatSar(inv.totalAmount)}
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono">{inv.invoiceNumber}</span>
                      <span aria-hidden="true">·</span>
                      <span>{inv.issueDate}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`font-medium ${
                          inv.status === 'pending_review'
                            ? 'text-amber-700 dark:text-amber-400'
                            : inv.status === 'approved'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {getInvoiceStatusLabel(inv.status)}
                      </span>
                      {staleInfo && (
                        <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded border bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800 tabular-nums">
                          متأخرة {staleInfo.ageDays} يوم (أكثر من 7 أيام)
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Detailed Comparison & HITL Review Column */}
        <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {!activeInvoice ? (
            <div className="p-10 text-center space-y-2">
              <FileText className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="text-sm text-slate-600 dark:text-slate-400">
                اختر فاتورة من القائمة لعرض تفاصيل البنود ومقارنة الأسعار.
              </p>
            </div>
          ) : (
            <div>
              <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>{getInvoiceSourceLabel(activeInvoice.source)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{activeInvoice.invoiceNumber}</span>
                    <span aria-hidden="true">·</span>
                    <span>{activeInvoice.issueDate}</span>
                    {activeStaleInfo && (
                      <span className="px-2 py-0.5 text-[11px] font-semibold rounded border bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800">
                        معلقة منذ {activeStaleInfo.ageDays} يوماً
                      </span>
                    )}
                  </div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                    {activeInvoice.partyName}
                  </h3>
                </div>

                <div className="text-right sm:text-left">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    حالة الفاتورة
                  </div>
                  <div
                    className={`text-sm font-semibold mt-0.5 inline-flex items-center gap-1.5 ${
                      activeInvoice.status === 'pending_review'
                        ? 'text-amber-700 dark:text-amber-400'
                        : activeInvoice.status === 'approved'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-red-700 dark:text-red-400'
                    }`}
                  >
                    {activeInvoice.status === 'pending_review' ? (
                      <AlertTriangle className="w-4 h-4" />
                    ) : activeInvoice.status === 'approved' ? (
                      <CheckCircle2 className="w-4 h-4" />
                    ) : (
                      <XCircle className="w-4 h-4" />
                    )}
                    <span>{getInvoiceStatusLabel(activeInvoice.status)}</span>
                  </div>
                </div>
              </div>

              {/* Human-in-the-Loop Warning Banner */}
              {(activeInvoice.hasVariance || activeInvoice.needsHumanReview) &&
                activeInvoice.reviewReason && (
                  <div className="mx-5 mt-5 p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 leading-relaxed flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold">يتطلب تأكيد المالك: </span>
                      <span>{activeInvoice.reviewReason}</span>
                    </div>
                  </div>
                )}

              {/* Line Items Table */}
              <div className="p-5 overflow-x-auto">
                <table className="w-full text-right border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                      <th className="py-2.5 pl-3">الصنف</th>
                      <th className="py-2.5 px-3">الكمية</th>
                      <th className="py-2.5 px-3">سعر الوحدة</th>
                      <th className="py-2.5 px-3">التكلفة السابقة</th>
                      <th className="py-2.5 px-3">التباين</th>
                      <th className="py-2.5 pr-3">المجموع</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs lg:text-sm">
                    {activeLines.map((line) => {
                      const isUnclear =
                        line.quantity === null ||
                        line.unitPrice === null ||
                        Boolean(line.unclearField);
                      const isEditable =
                        activeInvoice.status === 'pending_review' && isUnclear;
                      const editVal = editedLines[line.id] || {
                        quantity: '',
                        unitPrice: '',
                      };

                      const computedLineTotal =
                        isEditable &&
                        editVal.quantity.trim() &&
                        editVal.unitPrice.trim()
                          ? Number(editVal.quantity) * Number(editVal.unitPrice)
                          : line.lineTotal;

                      return (
                        <tr
                          key={line.id}
                          className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                        >
                          <td className="py-3 pl-3">
                            <div className="font-medium text-slate-900 dark:text-slate-100">
                              {line.description}
                            </div>
                            {line.unclearField && (
                              <div className="text-xs text-amber-700 dark:text-amber-400 mt-0.5">
                                {line.unclearField}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 tabular-nums whitespace-nowrap">
                            {isEditable ? (
                              <input
                                type="number"
                                min="1"
                                step="any"
                                aria-label={`الكمية لصنف ${line.description}`}
                                value={editVal.quantity}
                                onChange={(e) =>
                                  setEditedLines((prev) => ({
                                    ...prev,
                                    [line.id]: {
                                      ...prev[line.id],
                                      quantity: e.target.value,
                                    },
                                  }))
                                }
                                placeholder="الكمية"
                                className="w-24 px-2.5 py-1 text-xs border border-amber-400 bg-amber-50 dark:bg-amber-950/50 dark:text-slate-100 rounded focus:outline-none focus:ring-2 focus:ring-emerald-600"
                              />
                            ) : (
                              formatNumber(line.quantity)
                            )}
                          </td>
                          <td className="py-3 px-3 tabular-nums whitespace-nowrap">
                            {isEditable && line.unitPrice === null ? (
                              <input
                                type="number"
                                min="0.01"
                                step="any"
                                aria-label={`سعر الوحدة لصنف ${line.description}`}
                                value={editVal.unitPrice}
                                onChange={(e) =>
                                  setEditedLines((prev) => ({
                                    ...prev,
                                    [line.id]: {
                                      ...prev[line.id],
                                      unitPrice: e.target.value,
                                    },
                                  }))
                                }
                                placeholder="السعر"
                                className="w-24 px-2.5 py-1 text-xs border border-amber-400 bg-amber-50 dark:bg-amber-950/50 dark:text-slate-100 rounded focus:outline-none focus:ring-2 focus:ring-emerald-600"
                              />
                            ) : (
                              formatSar(line.unitPrice)
                            )}
                          </td>
                          <td className="py-3 px-3 tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            {line.previousUnitPrice
                              ? formatSar(line.previousUnitPrice)
                              : '—'}
                          </td>
                          <td className="py-3 px-3 tabular-nums whitespace-nowrap">
                            {typeof line.priceVariancePct === 'number' &&
                            line.priceVariancePct > 3 ? (
                              <span className="text-red-700 dark:text-red-400 font-semibold">
                                +{line.priceVariancePct.toFixed(1)}%
                              </span>
                            ) : typeof line.qtyVariancePct === 'number' ? (
                              <span className="text-amber-700 dark:text-amber-400 font-semibold">
                                كمية {line.qtyVariancePct > 0 ? '+' : ''}
                                {line.qtyVariancePct.toFixed(0)}%
                              </span>
                            ) : (
                              <span className="text-emerald-700 dark:text-emerald-400">
                                مطابق
                              </span>
                            )}
                          </td>
                          <td className="py-3 pr-3 tabular-nums font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                            {formatSar(computedLineTotal)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Invoice Totals & Decision Buttons */}
              <div className="px-5 py-4 bg-slate-50 dark:bg-slate-800/40 border-t border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-4 text-xs lg:text-sm">
                  <div className="flex flex-wrap items-center gap-4 text-slate-600 dark:text-slate-300">
                    <span>
                      قبل الضريبة:{' '}
                      <strong className="tabular-nums text-slate-900 dark:text-slate-100">
                        {formatSar(activeInvoice.subtotal)}
                      </strong>
                    </span>
                    <span>
                      الضريبة (15%):{' '}
                      <strong className="tabular-nums text-slate-900 dark:text-slate-100">
                        {formatSar(activeInvoice.vatAmount)}
                      </strong>
                    </span>
                  </div>
                  <div className="text-base font-bold text-slate-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
                    الإجمالي: {formatSar(activeInvoice.totalAmount)}
                  </div>
                </div>

                {decisionError && (
                  <div
                    role="alert"
                    className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-300"
                  >
                    {decisionError}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <ExportPdfButton
                      label="تصدير PDF"
                      getSpec={() =>
                        buildSinglePurchaseInvoicePdfReport(
                          snapshot,
                          activeInvoice.id
                        )
                      }
                      onExportPdf={onExportPdf}
                    />

                    {(activeInvoice.hasVariance ||
                      activeInvoice.needsHumanReview ||
                      activeInvoice.status === 'disputed') && (
                      <button
                        type="button"
                        onClick={() => {
                          setCopiedDispute(false);
                          setDisputeDraft(
                            generateSupplierDisputeMessage(
                              activeInvoice,
                              activeLines
                            )
                          );
                        }}
                        className="px-3.5 py-2 text-xs font-medium text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 hover:bg-amber-100 dark:hover:bg-amber-900/50 rounded-lg inline-flex items-center gap-1.5 transition-colors"
                      >
                        <MessageSquareWarning className="w-3.5 h-3.5" />
                        <span>إنشاء مسودة اعتراض واتساب</span>
                      </button>
                    )}
                  </div>

                  {activeInvoice.status === 'pending_review' && (
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        disabled={isSavingDecision || !canEditPurchases}
                        onClick={() => handleDecision('disputed')}
                        className="px-4 py-2 text-xs font-medium text-red-700 dark:text-red-300 bg-white dark:bg-slate-800 border border-red-200 dark:border-red-800 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50 rounded-lg transition-colors"
                      >
                        رفض / اعتراض للمورد
                      </button>
                      <button
                        type="button"
                        disabled={isSavingDecision || !canEditPurchases}
                        onClick={() => handleDecision('approved')}
                        className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg transition-colors"
                      >
                        {isSavingDecision
                          ? 'جارٍ الحفظ...'
                          : 'تأكيد واعتماد وتحديث التكلفة'}
                      </button>
                    </div>
                  )}
                </div>

                {disputeDraft && (
                  <div className="p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        مسودة رسالة الاعتراض الجاهزة للإرسال للمورد عبر واتساب
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          if (navigator.clipboard) {
                            void navigator.clipboard.writeText(disputeDraft);
                          }
                          setCopiedDispute(true);
                          setTimeout(() => setCopiedDispute(false), 2500);
                        }}
                        className="px-2.5 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 rounded-md inline-flex items-center gap-1"
                      >
                        {copiedDispute ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>تم النسخ</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>نسخ نص الاعتراض</span>
                          </>
                        )}
                      </button>
                    </div>
                    <textarea
                      readOnly
                      rows={5}
                      aria-label="نص مسودة الاعتراض للمورد"
                      value={disputeDraft}
                      className="w-full p-2.5 text-xs text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md leading-relaxed"
                    />
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
