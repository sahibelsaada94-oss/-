import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Code2,
  FileCheck2,
  Languages,
  Play,
  Printer,
  QrCode,
  ReceiptText,
  Repeat,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { computeSaudiVatReturn } from '../lib/erpEngine';
import { decodeZatcaTlvBase64 } from '../lib/ledgerEngine';
import type { PdfReportSpec } from '../lib/reportBuilders';
import type {
  OrgErpState,
  ZatcaDocumentKind,
  ZatcaInvoiceType,
  ZatcaPhase,
  ZatcaSubmissionRecord,
} from '../types/erp';
import type { LedgerSnapshot } from '../types/ledger';
import { formatSar } from '../utils/formatters';
import { ExportPdfButton } from './ExportPdfButton';

interface ZatcaTaxViewProps {
  snapshot: LedgerSnapshot;
  erp: OrgErpState;
  onSubmitZatca: (payload: {
    invoiceNumber: string;
    documentKind?: ZatcaDocumentKind;
    originalInvoiceNumber?: string;
    adjustmentReason?: string;
    partyName: string;
    buyerVatNumber?: string;
    invoiceType: ZatcaInvoiceType;
    phase: ZatcaPhase;
    subtotalSar: number;
  }) => Promise<void>;
  onManageRecurring?: (payload: {
    action: 'add' | 'toggle' | 'run_now' | 'send_reminder';
    templateId?: string;
    title?: string;
    partyName?: string;
    buyerVatNumber?: string;
    invoiceType?: ZatcaInvoiceType;
    frequency?: 'weekly' | 'monthly' | 'quarterly';
    subtotalSar?: number;
    customerPhone?: string;
    autoRemindWhatsApp?: boolean;
    reminderDaysBefore?: number;
  }) => Promise<void>;
  onExportPdf: (spec: PdfReportSpec) => Promise<void>;
}

const DOC_KIND_LABELS: Record<ZatcaDocumentKind, string> = {
  invoice: 'فاتورة ضريبية (388)',
  credit_note: 'إشعار دائن (381)',
  debit_note: 'إشعار مدين (383)',
};

export function ZatcaTaxView({
  snapshot,
  erp,
  onSubmitZatca,
  onManageRecurring,
  onExportPdf,
}: ZatcaTaxViewProps) {
  const [subTab, setSubTab] = useState<'fatoora' | 'recurring' | 'vat_return' | 'qr_reader'>('fatoora');
  const [documentKind, setDocumentKind] = useState<ZatcaDocumentKind>('invoice');
  const [originalInvoiceNumber, setOriginalInvoiceNumber] = useState(
    erp.zatcaSubmissions[0]?.invoiceNumber || 'ZAT-2026-101'
  );
  const [adjustmentReason, setAdjustmentReason] = useState('تسوية / مرتجع جزئي متفق عليه');
  const [invoiceNumber, setInvoiceNumber] = useState(
    `ZAT-2026-${100 + erp.zatcaSubmissions.length + 1}`
  );
  const [partyName, setPartyName] = useState('شركة آفاق التجارية');
  const [buyerVatNumber, setBuyerVatNumber] = useState('310445566700003');
  const [invoiceType, setInvoiceType] = useState<ZatcaInvoiceType>('standard');
  const [phase, setPhase] = useState<ZatcaPhase>('phase_2');
  const [subtotalSar, setSubtotalSar] = useState('2500');
  const [submitting, setSubmitting] = useState(false);
  const [selectedRecord, setSelectedRecord] =
    useState<ZatcaSubmissionRecord | null>(erp.zatcaSubmissions[0] || null);
  const [bilingualPreview, setBilingualPreview] =
    useState<ZatcaSubmissionRecord | null>(null);

  // Recurring Invoice state
  const [recTitle, setRecTitle] = useState('');
  const [recParty, setRecParty] = useState('شركة النخبة للتشغيل');
  const [recFreq, setRecFreq] = useState<'weekly' | 'monthly' | 'quarterly'>('monthly');
  const [recAmount, setRecAmount] = useState('3200');
  const [recPhone, setRecPhone] = useState('+966501234567');
  const [recAutoRemind, setRecAutoRemind] = useState(true);
  const [recRemindDays, setRecRemindDays] = useState('3');
  const [recFeedback, setRecFeedback] = useState<string | null>(null);

  const [qrInput, setQrInput] = useState(
    erp.zatcaSubmissions[0]?.tlvQrBase64 || ''
  );

  const vatReturn = useMemo(
    () =>
      computeSaudiVatReturn({
        invoices: snapshot.invoices,
        posOrders: erp.posOrders,
        aiExpenses: erp.aiExpenses,
        payments: snapshot.payments,
        zatcaSubmissions: erp.zatcaSubmissions,
        vatRate: snapshot.organization.vatRate,
      }),
    [snapshot, erp.posOrders, erp.aiExpenses, erp.zatcaSubmissions]
  );

  const decodedQr = useMemo(() => {
    if (!qrInput.trim()) return null;
    return decodeZatcaTlvBase64(qrInput.trim());
  }, [qrInput]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await onSubmitZatca({
        invoiceNumber,
        documentKind,
        originalInvoiceNumber:
          documentKind !== 'invoice' ? originalInvoiceNumber : undefined,
        adjustmentReason:
          documentKind !== 'invoice' ? adjustmentReason : undefined,
        partyName,
        buyerVatNumber: invoiceType === 'standard' ? buyerVatNumber : undefined,
        invoiceType,
        phase,
        subtotalSar: Number(subtotalSar) || 0,
      });
      setInvoiceNumber(`ZAT-2026-${100 + erp.zatcaSubmissions.length + 2}`);
    } finally {
      setSubmitting(false);
    }
  };

  const buildVatPdfSpec = (): PdfReportSpec => ({
    id: `zatca_vat_return_${snapshot.organization.id}`,
    title: 'إقرار ضريبة القيمة المضافة — هيئة الزكاة والضريبة والجمارك (ZATCA)',
    subtitle: `${snapshot.organization.name} · الرقم الضريبي ${snapshot.organization.vatNumber} · ${vatReturn.periodLabel}`,
    filename: `zatca-vat-return-${snapshot.organization.id}.pdf`,
    generatedAtLabel: new Date().toISOString().slice(0, 10),
    orgName: snapshot.organization.name,
    orgActivity: snapshot.organization.activityLabel,
    orgVatNumber: snapshot.organization.vatNumber,
    orgCity: snapshot.organization.city,
    orgPhone: snapshot.organization.phone,
    orgEmail: snapshot.organization.email,
    orgAddress: snapshot.organization.address,
    orgWebsite: snapshot.organization.website,
    orgLogoDataUrl: snapshot.organization.logoDataUrl,
    kpis: [
      { label: 'إجمالي المبيعات الخاضعة (15%)', value: formatSar(vatReturn.box1StandardSalesSar), tone: 'neutral' },
      { label: 'ضريبة المخرجات', value: formatSar(vatReturn.box1OutputVatSar), tone: 'emerald' },
      { label: 'ضريبة المدخلات القابلة للاسترداد', value: formatSar(vatReturn.box7InputVatSar), tone: 'amber' },
      { label: 'صافي الضريبة المستحقة', value: formatSar(vatReturn.netVatPayableSar), tone: vatReturn.netVatPayableSar >= 0 ? 'red' : 'emerald' },
    ],
    sections: [
      {
        title: 'ملخص بنود الإقرار الضريبي',
        columns: [
          { header: 'البند الضريبي', widthRatio: 0.36, align: 'right' },
          { header: 'المبلغ الأساسي', widthRatio: 0.22, align: 'center' },
          { header: 'ضريبة القيمة المضافة (15%)', widthRatio: 0.22, align: 'center' },
          { header: 'الملاحظة', widthRatio: 0.20, align: 'right' },
        ],
        rows: [
          ['1. المبيعات الخاضعة للنسبة الأساسية (15%)', formatSar(vatReturn.box1StandardSalesSar), formatSar(vatReturn.box1OutputVatSar), `${vatReturn.salesInvoiceCount} فاتورة`],
          ['6. المبيعات الصفرية والمعفاة', formatSar(vatReturn.box6ZeroExemptSalesSar), formatSar(0), 'لا يوجد'],
          ['7. المشتريات والمصروفات الخاضعة (15%)', formatSar(vatReturn.box7StandardPurchasesSar), formatSar(vatReturn.box7InputVatSar), `${vatReturn.purchaseInvoiceCount} مستند`],
          ['16. صافي الضريبة المستحقة للسداد / الاسترداد', '—', formatSar(vatReturn.netVatPayableSar), vatReturn.netVatPayableSar >= 0 ? 'مستحق الدفع لهيئة الزكاة' : 'رصيد دائن قابل للاسترداد'],
        ],
      },
    ],
  });

  return (
    <div className="space-y-6">
      {/* Header & Sub-tabs */}
      <div className="flex flex-col gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              التوافق الضريبي والفوترة الإلكترونية (ZATCA فاتورة)
            </h2>
            <span className="px-2.5 py-0.5 text-[11px] font-semibold rounded-full border bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-700 whitespace-nowrap">
              بيئة محاكاة · Sandbox
            </span>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            ربط المرحلة الأولى والثانية (UBL 2.1 XML، التوقيع التشفيري، ICV/PIH) وإقرار ضريبة القيمة المضافة الآلي.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start max-w-full">
          {(
            [
              ['fatoora', 'الفواتير والإشعارات الدائنة/المدينة'],
              ['recurring', 'الفواتير الدورية التلقائية'],
              ['vat_return', 'إقرار ضريبة القيمة المضافة'],
              ['qr_reader', 'قارئ رمز زاتكا QR'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSubTab(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                subTab === key
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            حالة الربط مع منصة فاتورة
          </div>
          <div className="mt-1.5 flex items-center gap-2 text-sm font-bold text-emerald-700 dark:text-emerald-400">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>معتمد (المرحلة الأولى + الثانية)</span>
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            فواتير زاتكا المرسلة والمعتمدة
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1">
            {erp.zatcaSubmissions.length} فاتورة
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            ضريبة المخرجات (المبيعات + POS)
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1 whitespace-nowrap">
            {formatSar(vatReturn.box1OutputVatSar)}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            صافي ضريبة القيمة المضافة المستحقة
          </div>
          <div className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums mt-1 whitespace-nowrap">
            {formatSar(vatReturn.netVatPayableSar)}
          </div>
        </div>
      </div>

      {subTab === 'fatoora' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Issue & Submit ZATCA Phase 1/2 Invoice */}
          <form
            onSubmit={handleSubmit}
            className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
          >
            <div className="flex items-center gap-2">
              <FileCheck2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                إصدار وإرسال فاتورة إلكترونية (ZATCA)
              </h3>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                نوع المستند الضريبي (UBL TypeCode)
              </label>
              <select
                value={documentKind}
                onChange={(e) => {
                  const nextKind = e.target.value as ZatcaDocumentKind;
                  setDocumentKind(nextKind);
                  setInvoiceNumber(
                    `${nextKind === 'credit_note' ? 'CRN' : nextKind === 'debit_note' ? 'DBN' : 'ZAT'}-2026-${100 + erp.zatcaSubmissions.length + 1}`
                  );
                }}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              >
                <option value="invoice">فاتورة ضريبية أصلية (Code 388)</option>
                <option value="credit_note">إشعار دائن / تخفيض ومرتجع (Code 381)</option>
                <option value="debit_note">إشعار مدين / تسوية إضافية (Code 383)</option>
              </select>
            </div>

            {documentKind !== 'invoice' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800">
                <div>
                  <label className="block text-[11px] font-medium text-amber-900 dark:text-amber-300 mb-1">
                    رقم الفاتورة المرجعية الأصلية *
                  </label>
                  <input
                    type="text"
                    required
                    value={originalInvoiceNumber}
                    onChange={(e) => setOriginalInvoiceNumber(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-amber-900 dark:text-amber-300 mb-1">
                    سبب الإشعار (مادة 54)
                  </label>
                  <input
                    type="text"
                    value={adjustmentReason}
                    onChange={(e) => setAdjustmentReason(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  تصنيف الفاتورة
                </label>
                <select
                  value={invoiceType}
                  onChange={(e) => setInvoiceType(e.target.value as ZatcaInvoiceType)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                >
                  <option value="standard">ضريبية (B2B — اعتماد فوري Clearance)</option>
                  <option value="simplified">مبسطة (B2C — تبليغ Reporting)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  مرحلة الامتثال
                </label>
                <select
                  value={phase}
                  onChange={(e) => setPhase(e.target.value as ZatcaPhase)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                >
                  <option value="phase_2">المرحلة الثانية (XML + PIH + UUID)</option>
                  <option value="phase_1">المرحلة الأولى (TLV QR Base64)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  رقم الفاتورة
                </label>
                <input
                  type="text"
                  required
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  المبلغ قبل الضريبة (ر.س)
                </label>
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  required
                  value={subtotalSar}
                  onChange={(e) => setSubtotalSar(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                اسم العميل / المنشأة
              </label>
              <input
                type="text"
                required
                value={partyName}
                onChange={(e) => setPartyName(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>

            {invoiceType === 'standard' && (
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  الرقم الضريبي للعميل (15 خانة)
                </label>
                <input
                  type="text"
                  value={buyerVatNumber}
                  onChange={(e) => setBuyerVatNumber(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>
            )}

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 text-xs flex items-center justify-between">
              <span className="text-slate-600 dark:text-slate-400">
                الإجمالي شامل 15% ضريبة:
              </span>
              <span className="font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                {formatSar((Number(subtotalSar) || 0) * (1 + snapshot.organization.vatRate))}
              </span>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg inline-flex items-center justify-center gap-2 whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{submitting ? 'جارٍ الإرسال لمنصة فاتورة...' : 'إصدار وربط مع منصة فاتورة'}</span>
            </button>
          </form>

          {/* Submissions Table & XML/Hash Inspector */}
          <div className="lg:col-span-7 space-y-4">
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  سجل الفواتير المرسلة لهيئة الزكاة ({erp.zatcaSubmissions.length})
                </h3>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  سلسلة ICV و PIH متصلة
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-right border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-xs font-medium text-slate-500 dark:text-slate-400">
                      <th className="py-2.5 px-3">الفاتورة</th>
                      <th className="py-2.5 px-3">العميل</th>
                      <th className="py-2.5 px-3">النوع</th>
                      <th className="py-2.5 px-3">الإجمالي</th>
                      <th className="py-2.5 px-3">الحالة</th>
                      <th className="py-2.5 px-3">معاينة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {erp.zatcaSubmissions.map((sub) => (
                      <tr
                        key={sub.id}
                        className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 ${
                          selectedRecord?.id === sub.id
                            ? 'bg-emerald-50/50 dark:bg-emerald-950/20'
                            : ''
                        }`}
                      >
                        <td className="py-2.5 px-3 font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {sub.invoiceNumber}
                          <span className="block text-[11px] font-sans font-normal text-slate-500">
                            {DOC_KIND_LABELS[sub.documentKind || 'invoice']} · ICV #{sub.icv}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">
                          {sub.partyName}
                          {sub.originalInvoiceNumber && (
                            <span className="block text-[11px] font-mono text-amber-700 dark:text-amber-400">
                              مرجع: {sub.originalInvoiceNumber}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {sub.invoiceType === 'standard' ? 'ضريبية (B2B)' : 'مبسطة (B2C)'}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {formatSar(sub.totalSar)}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>
                              {sub.complianceStatus === 'cleared'
                                ? 'معتمدة (Cleared)'
                                : 'مُبلّغة (Reported)'}
                            </span>
                          </span>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap space-x-2 space-x-reverse">
                          <button
                            type="button"
                            onClick={() => setSelectedRecord(sub)}
                            className="text-emerald-700 dark:text-emerald-400 hover:underline font-medium"
                          >
                            XML
                          </button>
                          <button
                            type="button"
                            onClick={() => setBilingualPreview(sub)}
                            className="text-slate-700 dark:text-slate-300 hover:underline font-medium inline-flex items-center gap-1"
                          >
                            <Languages className="w-3 h-3" />
                            <span>عربي/EN</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {selectedRecord && (
              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                    <Code2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                    <span>بيانات المرحلة الثانية للفاتورة {selectedRecord.invoiceNumber}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setQrInput(selectedRecord.tlvQrBase64);
                      setSubTab('qr_reader');
                    }}
                    className="text-xs text-emerald-700 dark:text-emerald-400 hover:underline font-medium"
                  >
                    فحص QR في القارئ
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] font-mono text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/60 p-3 rounded-lg">
                  <div className="truncate" dir="ltr">
                    UUID: {selectedRecord.uuid}
                  </div>
                  <div className="truncate" dir="ltr">
                    SHA-256: {selectedRecord.invoiceHashSha256}
                  </div>
                  <div className="truncate sm:col-span-2" dir="ltr">
                    TLV QR: {selectedRecord.tlvQrBase64}
                  </div>
                </div>
                <pre
                  dir="ltr"
                  className="text-[11px] font-mono bg-slate-950 text-emerald-300 p-3 rounded-lg overflow-x-auto max-h-48"
                >
                  {selectedRecord.ublXml}
                </pre>
              </section>
            )}
          </div>
        </div>
      )}

      {subTab === 'recurring' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!onManageRecurring) return;
              await onManageRecurring({
                action: 'add',
                title: recTitle,
                partyName: recParty,
                frequency: recFreq,
                subtotalSar: Number(recAmount) || 1000,
                customerPhone: recPhone,
                autoRemindWhatsApp: recAutoRemind,
                reminderDaysBefore: Number(recRemindDays) || 3,
              });
              setRecTitle('');
              setRecFeedback('تم حفظ جدول الفاتورة الدورية وإعدادات التذكير التلقائي.');
            }}
            className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs"
          >
            <div className="flex items-center gap-2">
              <Repeat className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                إنشاء جدول فاتورة دورية تلقائية
              </h3>
            </div>
            <input
              type="text"
              required
              placeholder="عنوان الاشتراك / الفاتورة الدورية"
              value={recTitle}
              onChange={(e) => setRecTitle(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
            <input
              type="text"
              required
              placeholder="اسم العميل"
              value={recParty}
              onChange={(e) => setRecParty(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={recFreq}
                onChange={(e) => setRecFreq(e.target.value as 'weekly' | 'monthly' | 'quarterly')}
                className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                <option value="weekly">أسبوعياً</option>
                <option value="monthly">شهرياً</option>
                <option value="quarterly">ربع سنوياً</option>
              </select>
              <input
                type="number"
                min="1"
                required
                value={recAmount}
                onChange={(e) => setRecAmount(e.target.value)}
                placeholder="قبل الضريبة ر.س"
                className="px-2.5 py-2 font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
            <input
              type="tel"
              dir="ltr"
              placeholder="+9665XXXXXXXX"
              value={recPhone}
              onChange={(e) => setRecPhone(e.target.value)}
              className="w-full px-3 py-2 font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
            <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={recAutoRemind}
                  onChange={(e) => setRecAutoRemind(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                />
                <span>تذكير دفع واتساب تلقائي</span>
              </label>
              <input
                type="number"
                min="0"
                max="30"
                disabled={!recAutoRemind}
                value={recRemindDays}
                onChange={(e) => setRecRemindDays(e.target.value)}
                title="أيام قبل الاستحقاق"
                className="w-14 px-2 py-1 text-center font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-50"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
            >
              حفظ جدول الفوترة والتذكير
            </button>
          </form>

          <section className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                قوالب الفواتير الدورية المجدولة ({(erp.recurringInvoices || []).length})
              </h3>
              {recFeedback && (
                <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                  {recFeedback}
                </span>
              )}
            </div>
            <div className="p-2.5 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-[11px] text-emerald-900 dark:text-emerald-200 flex flex-wrap items-center justify-between gap-2">
              <span>
                المجدول اليومي التلقائي نشط: يرسل تذكير دفع واتساب مرة واحدة يومياً (بتوقيت الرياض) قبل موعد الاستحقاق.
              </span>
              <span className="font-semibold tabular-nums whitespace-nowrap">
                {(erp.recurringInvoices || []).filter((r) => r.active && r.autoRemindWhatsApp && r.customerPhone).length} قالب مفعّل تلقائياً
              </span>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {(erp.recurringInvoices || []).map((rec) => (
                <div
                  key={rec.id}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-slate-100 break-words">
                      {rec.title} · {rec.partyName}
                    </div>
                    <div className="text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                      التكرار:{' '}
                      {rec.frequency === 'weekly'
                        ? 'أسبوعي'
                        : rec.frequency === 'monthly'
                        ? 'شهري'
                        : 'ربع سنوي'}{' '}
                      · التشغيل القادم {rec.nextRunDate} · أُصدرت {rec.generatedCount} مرات
                      {typeof rec.remindersSentCount === 'number' && rec.remindersSentCount > 0
                        ? ` · أُرسل ${rec.remindersSentCount} تذكير دفع`
                        : ''}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <span className="font-mono font-bold tabular-nums">
                      {formatSar(rec.subtotalSar * (1 + snapshot.organization.vatRate))}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onManageRecurring &&
                        void onManageRecurring({
                          action: 'toggle',
                          templateId: rec.id,
                        })
                      }
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    >
                      {rec.active ? 'نشط (إيقاف)' : 'متوقف (تفعيل)'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!onManageRecurring) return;
                        await onManageRecurring({
                          action: 'send_reminder',
                          templateId: rec.id,
                          customerPhone: rec.customerPhone || recPhone,
                        });
                        setRecFeedback(`تم إرسال تذكير دفع واتساب للعميل: ${rec.partyName}.`);
                      }}
                      className="px-2.5 py-1.5 font-medium text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 rounded-lg whitespace-nowrap"
                    >
                      تذكير دفع واتساب
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onManageRecurring &&
                        void onManageRecurring({ action: 'run_now', templateId: rec.id })
                      }
                      className="px-3 py-1.5 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <Play className="w-3 h-3" />
                      <span>إصدار الآن + قيد</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {subTab === 'vat_return' && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ReceiptText className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  مسودة إقرار ضريبة القيمة المضافة الآلية — {vatReturn.periodLabel}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  محتسبة تلقائياً من فواتير المبيعات والمشتريات، مبيعات نقاط البيع POS، ومصروفات الذكاء الاصطناعي.
                </p>
              </div>
            </div>
            <ExportPdfButton
              label="تصدير الإقرار الضريبي PDF"
              variant="primary"
              getSpec={buildVatPdfSpec}
              onExportPdf={onExportPdf}
            />
          </div>

          <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
            <table className="w-full min-w-[600px] text-right border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 font-medium">
                  <th className="py-3 px-4">رقم المربع والبند الضريبي</th>
                  <th className="py-3 px-4">المبلغ الخاضع (ر.س)</th>
                  <th className="py-3 px-4">التعديل (ر.س)</th>
                  <th className="py-3 px-4">مبلغ الضريبة (15%)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                <tr>
                  <td className="py-3 px-4 font-semibold text-slate-900 dark:text-slate-100">
                    1. المبيعات الخاضعة للنسبة الأساسية (15%)
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums">
                    {formatSar(vatReturn.box1StandardSalesSar)}
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-500">0.00 ر.س</td>
                  <td className="py-3 px-4 font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                    {formatSar(vatReturn.box1OutputVatSar)}
                  </td>
                </tr>
                <tr>
                  <td className="py-3 px-4 text-slate-700 dark:text-slate-300">
                    6. المبيعات المحلية الخاضعة للنسبة الصفرية / المعفاة
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums">0.00 ر.س</td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-500">0.00 ر.س</td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-500">0.00 ر.س</td>
                </tr>
                <tr>
                  <td className="py-3 px-4 font-semibold text-slate-900 dark:text-slate-100">
                    7. المشتريات المحلية الخاضعة للنسبة الأساسية (15%)
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums">
                    {formatSar(vatReturn.box7StandardPurchasesSar)}
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-500">0.00 ر.س</td>
                  <td className="py-3 px-4 font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                    {formatSar(vatReturn.box7InputVatSar)}
                  </td>
                </tr>
                <tr>
                  <td className="py-3 px-4 font-semibold text-slate-900 dark:text-slate-100">
                    13. تعديلات الإشعارات الدائنة والمدينة ومرتجعات POS
                  </td>
                  <td className="py-3 px-4">—</td>
                  <td
                    className={`py-3 px-4 font-mono tabular-nums font-semibold ${
                      vatReturn.box13AdjustmentsSar < 0
                        ? 'text-red-700 dark:text-red-400'
                        : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {vatReturn.box13AdjustmentsSar < 0
                      ? `(${formatSar(Math.abs(vatReturn.box13AdjustmentsSar))})`
                      : formatSar(vatReturn.box13AdjustmentsSar)}
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums">
                    {vatReturn.box13AdjustmentsSar < 0
                      ? `(${formatSar(Math.abs(vatReturn.box13AdjustmentsSar))})`
                      : formatSar(vatReturn.box13AdjustmentsSar)}
                  </td>
                </tr>
                <tr className="bg-emerald-50/60 dark:bg-emerald-950/30 font-bold">
                  <td className="py-3.5 px-4 text-slate-900 dark:text-slate-100">
                    16. صافي ضريبة القيمة المضافة المستحقة (المخرجات - المدخلات + التعديلات)
                  </td>
                  <td className="py-3.5 px-4">—</td>
                  <td className="py-3.5 px-4">—</td>
                  <td className="py-3.5 px-4 font-mono tabular-nums text-base text-emerald-800 dark:text-emerald-300">
                    {formatSar(vatReturn.netVatPayableSar)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      )}

      {subTab === 'qr_reader' && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <QrCode className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              قارئ وفاحص رمز الفاتورة الإلكترونية (ZATCA TLV Base64)
            </h3>
          </div>
          <textarea
            rows={3}
            dir="ltr"
            value={qrInput}
            onChange={(e) => setQrInput(e.target.value)}
            placeholder="الصق سلسلة Base64 الخاصة برمز QR..."
            className="w-full p-3 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
          />
          {decodedQr ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 p-4 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs">
              <div>
                <div className="text-slate-500 dark:text-slate-400">اسم البائع (Tag 1)</div>
                <div className="font-bold text-slate-900 dark:text-slate-100 mt-1">{decodedQr.sellerName}</div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">الرقم الضريبي (Tag 2)</div>
                <div className="font-mono font-bold text-slate-900 dark:text-slate-100 mt-1">{decodedQr.vatNumber}</div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">التاريخ والوقت (Tag 3)</div>
                <div className="font-mono text-slate-900 dark:text-slate-100 mt-1">{decodedQr.timestamp}</div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">إجمالي الفاتورة (Tag 4)</div>
                <div className="font-mono font-bold text-emerald-700 dark:text-emerald-400 mt-1">
                  {formatSar(decodedQr.totalWithVat)}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">الضريبة (Tag 5)</div>
                <div className="font-mono font-bold text-slate-900 dark:text-slate-100 mt-1">
                  {formatSar(decodedQr.vatAmount)}
                </div>
              </div>
            </div>
          ) : (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              أدخل رمز TLV Base64 صالحاً لفك التشفير الفوري والتحقق من الحقول الخمسة الإلزامية.
            </p>
          )}
        </section>
      )}

      {/* Bilingual Arabic / English Tax Invoice Printable Preview Modal */}
      {bilingualPreview && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="معاينة الفاتورة الضريبية ثنائية اللغة"
        >
          <div className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-2xl p-6 space-y-4 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
              <div>
                <h3 className="text-base font-bold">
                  {DOC_KIND_LABELS[bilingualPreview.documentKind || 'invoice']} ·{' '}
                  <span dir="ltr">
                    {bilingualPreview.documentKind === 'credit_note'
                      ? 'Tax Credit Note'
                      : bilingualPreview.documentKind === 'debit_note'
                      ? 'Tax Debit Note'
                      : 'Tax Invoice'}
                  </span>
                </h3>
                <p className="text-xs text-slate-500 mt-1">
                  {snapshot.organization.name} · VAT {snapshot.organization.vatNumber}
                </p>
              </div>
              <div className="text-left font-mono text-xs">
                <div className="font-bold">{bilingualPreview.invoiceNumber}</div>
                <div className="text-slate-500">{bilingualPreview.issueDateTime.slice(0, 10)}</div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-slate-50 dark:bg-slate-800/60 p-3.5 rounded-lg">
              <div>
                <div className="text-slate-500">العميل / Customer</div>
                <div className="font-bold mt-0.5">{bilingualPreview.partyName}</div>
              </div>
              <div>
                <div className="text-slate-500">الرقم الضريبي للعميل / Buyer VAT</div>
                <div className="font-mono font-bold mt-0.5">
                  {bilingualPreview.buyerVatNumber || 'N/A (Simplified B2C)'}
                </div>
              </div>
              {bilingualPreview.originalInvoiceNumber && (
                <div className="sm:col-span-2 text-amber-800 dark:text-amber-300">
                  مرجع الفاتورة الأصلية / Original Reference: {bilingualPreview.originalInvoiceNumber} —{' '}
                  {bilingualPreview.adjustmentReason}
                </div>
              )}
            </div>

            <table className="w-full text-xs border-collapse border border-slate-200 dark:border-slate-800">
              <thead>
                <tr className="bg-slate-100 dark:bg-slate-800">
                  <th className="p-2.5 text-right">البيان / Description</th>
                  <th className="p-2.5 text-center">قبل الضريبة / Subtotal</th>
                  <th className="p-2.5 text-center">الضريبة 15% / VAT</th>
                  <th className="p-2.5 text-center">الإجمالي / Total</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-t border-slate-200 dark:border-slate-800">
                  <td className="p-2.5">
                    توريد سلع وخدمات خاضعة للضريبة / Taxable Goods &amp; Services
                  </td>
                  <td className="p-2.5 text-center font-mono tabular-nums">
                    {formatSar(bilingualPreview.subtotalSar)}
                  </td>
                  <td className="p-2.5 text-center font-mono tabular-nums">
                    {formatSar(bilingualPreview.vatSar)}
                  </td>
                  <td className="p-2.5 text-center font-mono font-bold tabular-nums">
                    {formatSar(bilingualPreview.totalSar)}
                  </td>
                </tr>
              </tbody>
            </table>

            <div className="text-[11px] font-mono bg-slate-50 dark:bg-slate-800/60 p-2.5 rounded break-all text-slate-600 dark:text-slate-400">
              ZATCA Phase-2 UUID: {bilingualPreview.uuid} · TLV QR: {bilingualPreview.tlvQrBase64.slice(0, 72)}...
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg inline-flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>طباعة الفاتورة ثنائية اللغة</span>
              </button>
              <button
                type="button"
                onClick={() => setBilingualPreview(null)}
                className="px-4 py-2 text-xs font-medium bg-slate-100 dark:bg-slate-800 rounded-lg"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
