import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Columns3,
  Download,
  FileSpreadsheet,
  Plus,
  RefreshCw,
} from 'lucide-react';
import {
  DEFAULT_EXCHANGE_RATES,
  convertToSar,
  inspectBankCsvColumns,
  normalizeExchangeRate,
  parseSaudiBankCsv,
  round2,
} from '../lib/ledgerEngine';
import {
  buildReconciliationPdfReport,
  buildUnsettledPaymentsPdfReport,
  type PdfReportSpec,
} from '../lib/reportBuilders';
import {
  BANK_CSV_MULTICURRENCY_SAMPLE,
  BANK_CSV_NONSTANDARD_SAMPLE,
  BANK_CSV_SAMPLE,
} from '../lib/seedData';
import type {
  CsvColumnMapping,
  CsvDelimiter,
  LedgerSnapshot,
  SupportedCurrency,
  UserRole,
} from '../types/ledger';
import {
  formatCurrency,
  formatSar,
  getCurrencyShortSymbol,
  getPaymentMethodLabel,
} from '../utils/formatters';
import { CsvColumnMapper } from './CsvColumnMapper';
import { ExchangeRateCalculator } from './ExchangeRateCalculator';
import { ExportPdfButton } from './ExportPdfButton';

const EMPTY_CSV_MAPPING: CsvColumnMapping = {
  valueDate: null,
  reference: null,
  description: null,
  creditAmount: null,
  bankName: null,
  currency: null,
  exchangeRate: null,
};

interface ReconciliationViewProps {
  snapshot: LedgerSnapshot;
  userRole?: UserRole;
  onImportSampleBank: () => Promise<void>;
  onImportCustomBankRow: (row: {
    bankName: string;
    reference: string;
    valueDate: string;
    description: string;
    creditAmount: number;
    currency?: SupportedCurrency;
    exchangeRateToSar?: number;
    originalCreditAmount?: number;
  }) => Promise<void>;
  onImportCsv: (
    csvText: string,
    defaultBankName: string,
    options?: {
      defaultCurrency?: SupportedCurrency;
      exchangeRateToSar?: number;
      delimiter?: CsvDelimiter | 'auto';
      hasHeaderRow?: boolean;
      columnMapping?: Partial<CsvColumnMapping>;
    }
  ) => Promise<number>;
  onResolveException: (recId: string, note: string) => Promise<void>;
  onExportPdf: (spec: PdfReportSpec) => Promise<void>;
}

export function ReconciliationView({
  snapshot,
  userRole = 'owner',
  onImportSampleBank,
  onImportCustomBankRow,
  onImportCsv,
  onResolveException,
  onExportPdf,
}: ReconciliationViewProps) {
  const canReconcile = userRole === 'owner' || userRole === 'accountant';
  const { bankTransactions, payments, reconciliations, organization } = snapshot;

  const [filter, setFilter] = useState<'all' | 'exceptions' | 'matched'>('all');
  const [showAddForm, setShowAddForm] = useState(false);
  const [showCsvPanel, setShowCsvPanel] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [csvBankName, setCsvBankName] = useState('مصرف الراجحي');
  const [csvCurrency, setCsvCurrency] = useState<SupportedCurrency>(
    organization.currency || 'SAR'
  );
  const [csvExchangeRate, setCsvExchangeRate] = useState<number>(() =>
    normalizeExchangeRate(
      organization.currency || 'SAR',
      undefined,
      organization.exchangeRates ?? DEFAULT_EXCHANGE_RATES
    )
  );
  const [csvDelimiter, setCsvDelimiter] = useState<CsvDelimiter | 'auto'>('auto');
  const [csvHasHeader, setCsvHasHeader] = useState(true);
  const [csvMapping, setCsvMapping] = useState<CsvColumnMapping>(EMPTY_CSV_MAPPING);
  const [showMapper, setShowMapper] = useState(false);
  const [csvSuccessMsg, setCsvSuccessMsg] = useState<string | null>(null);
  const [bankName, setBankName] = useState('مصرف الراجحي');
  const [reference, setReference] = useState('');
  const [description, setDescription] = useState('');
  const [creditAmount, setCreditAmount] = useState('');
  const [manualCurrency, setManualCurrency] = useState<SupportedCurrency>(
    organization.currency || 'SAR'
  );
  const [manualExchangeRate, setManualExchangeRate] = useState<number>(() =>
    normalizeExchangeRate(
      organization.currency || 'SAR',
      undefined,
      organization.exchangeRates ?? DEFAULT_EXCHANGE_RATES
    )
  );
  const [isImporting, setIsImporting] = useState(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [resolveNote, setResolveNote] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const totalBankCredits = round2(
    bankTransactions.reduce((sum, tx) => sum + tx.creditAmount, 0)
  );
  const totalGatewayFeesAndVat = round2(
    reconciliations.reduce((sum, r) => sum + r.gatewayFee + r.feeVat, 0)
  );
  const openExceptions = reconciliations.filter(
    (r) => r.status === 'unmatched' || r.status === 'fee_variance'
  );
  const unsettledPayments = payments.filter(
    (p) => p.status === 'paid_unsettled'
  );

  const filteredReconciliations = reconciliations.filter((rec) => {
    if (filter === 'exceptions') {
      return rec.status === 'unmatched' || rec.status === 'fee_variance';
    }
    if (filter === 'matched') {
      return rec.status === 'matched' || rec.status === 'resolved';
    }
    return true;
  });

  const handleSampleImport = async () => {
    setErrorMsg(null);
    setIsImporting(true);
    try {
      await onImportSampleBank();
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setIsImporting(false);
    }
  };

  const handleCustomSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const amount = Number(creditAmount);
    if (!description.trim() || Number.isNaN(amount) || amount <= 0) {
      setErrorMsg('يرجى إدخال وصف الحركة والمبلغ المودع بشكل صحيح.');
      return;
    }
    const sarAmount = convertToSar(
      amount,
      manualCurrency,
      manualExchangeRate,
      organization.exchangeRates
    );
    setIsImporting(true);
    try {
      await onImportCustomBankRow({
        bankName,
        reference: reference.trim() || `FT-${Date.now().toString().slice(-6)}`,
        valueDate: new Date().toISOString().slice(0, 10),
        description: description.trim(),
        currency: manualCurrency,
        exchangeRateToSar: manualExchangeRate,
        originalCreditAmount: round2(amount),
        creditAmount: sarAmount,
      });
      setReference('');
      setDescription('');
      setCreditAmount('');
      setShowAddForm(false);
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setIsImporting(false);
    }
  };

  const csvInspection = useMemo(
    () =>
      inspectBankCsvColumns(csvText, {
        delimiter: csvDelimiter,
        hasHeaderRow: csvHasHeader,
      }),
    [csvText, csvDelimiter, csvHasHeader]
  );

  const csvPreviewRows = useMemo(() => {
    if (!csvText.trim()) return [];
    return parseSaudiBankCsv(csvText, csvBankName, {
      defaultCurrency: csvCurrency,
      exchangeRates: organization.exchangeRates,
      rateOverride: csvExchangeRate,
      delimiter: csvDelimiter,
      hasHeaderRow: csvHasHeader,
      columnMapping: csvMapping,
    });
  }, [
    csvText,
    csvBankName,
    csvCurrency,
    csvExchangeRate,
    csvDelimiter,
    csvHasHeader,
    csvMapping,
    organization.exchangeRates,
  ]);

  const applyCsvSource = (
    nextText: string,
    nextDelimiter: CsvDelimiter | 'auto' = csvDelimiter,
    nextHasHeader: boolean = csvHasHeader
  ) => {
    setErrorMsg(null);
    setCsvText(nextText);
    if (!nextText.trim()) {
      setCsvMapping(EMPTY_CSV_MAPPING);
      setShowMapper(false);
      return;
    }
    const nextInspection = inspectBankCsvColumns(nextText, {
      delimiter: nextDelimiter,
      hasHeaderRow: nextHasHeader,
    });
    setCsvMapping(nextInspection.suggestedMapping);
    setShowMapper(!nextInspection.isDefaultTemplateCompatible);
  };

  const handleCsvFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      applyCsvSource(String(reader.result || ''));
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleCsvSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setCsvSuccessMsg(null);
    if (!csvText.trim()) {
      setErrorMsg('يرجى رفع ملف CSV أو لصق صفوف كشف الحساب البنكي.');
      return;
    }
    if (csvMapping.creditAmount === null || csvMapping.description === null) {
      setShowMapper(true);
      setErrorMsg(
        'يرجى تعيين عمود الوصف وعمود المبلغ الدائن من مُعيّن الأعمدة المخصص قبل الاستيراد.'
      );
      return;
    }
    setIsImporting(true);
    try {
      const count = await onImportCsv(csvText, csvBankName, {
        defaultCurrency: csvCurrency,
        exchangeRateToSar: csvExchangeRate,
        delimiter: csvDelimiter,
        hasHeaderRow: csvHasHeader,
        columnMapping: csvMapping,
      });
      setCsvSuccessMsg(`تم استيراد ${count} حركة بنكية وتشغيل المطابقة التلقائية بنجاح.`);
      setCsvText('');
      setCsvMapping(EMPTY_CSV_MAPPING);
      setShowMapper(false);
      setShowCsvPanel(false);
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setIsImporting(false);
    }
  };

  const handleResolveSubmit = async (recId: string) => {
    await onResolveException(
      recId,
      resolveNote.trim() || 'تمت المطابقة والتسوية من قبل الإدارة المالية'
    );
    setResolvingId(null);
    setResolveNote('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            المطابقة البنكية الذكية وتسويات البوابات
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            مطابقة إيداعات البنك مع دفعات مدى، Apple Pay، تابي، وتمارا مع احتساب رسوم البوابة وضريبتها (15%).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <ExportPdfButton
            label="تصدير PDF"
            getSpec={() => buildReconciliationPdfReport(snapshot, 'all')}
            onExportPdf={onExportPdf}
          />
          <button
            type="button"
            disabled={!canReconcile}
            onClick={() => {
              setErrorMsg(null);
              setShowCsvPanel((v) => !v);
            }}
            className="px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 rounded-lg inline-flex items-center gap-1.5"
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>استيراد كشف بنكي (CSV)</span>
          </button>
          <button
            type="button"
            disabled={!canReconcile}
            onClick={() => setShowAddForm((v) => !v)}
            className="px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 rounded-lg inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة إيداع بنكي</span>
          </button>
          <button
            type="button"
            disabled={isImporting || !canReconcile}
            onClick={handleSampleImport}
            className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg inline-flex items-center gap-1.5"
          >
            <Download className="w-4 h-4" />
            <span>
              {isImporting ? 'جارٍ المطابقة...' : 'استيراد دفعة كشف الراجحي'}
            </span>
          </button>
        </div>
      </div>

      {!canReconcile && (
        <div className="p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-300">
          وضع العرض فقط: دور مندوب المبيعات يتيح متابعة سجل المطابقة دون استيراد كشوف بنكية أو إغلاق الاستثناءات (متاح للمالك أو المحاسب).
        </div>
      )}

      {csvSuccessMsg && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-2">
          <span>{csvSuccessMsg}</span>
          <button
            type="button"
            onClick={() => setCsvSuccessMsg(null)}
            className="text-emerald-800 dark:text-emerald-300 underline"
          >
            إغلاق
          </button>
        </div>
      )}

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">إجمالي الإيداعات البنكية</div>
          <div className="text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100 mt-1.5 whitespace-nowrap">
            {formatSar(totalBankCredits)}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            عمولات البوابات وضريبتها (15%)
          </div>
          <div className="text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100 mt-1.5 whitespace-nowrap">
            {formatSar(totalGatewayFeesAndVat)}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">دفعات بانتظار إيداع البنك</div>
          <div className="text-xl font-bold tabular-nums text-amber-700 dark:text-amber-400 mt-1.5 whitespace-nowrap">
            {unsettledPayments.length} دفعات
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">استثناءات وفروقات مفتوحة</div>
          <div className="text-xl font-bold tabular-nums text-red-700 dark:text-red-400 mt-1.5 whitespace-nowrap">
            {openExceptions.length} حالات
          </div>
        </div>
      </div>

      {showCsvPanel && canReconcile && (
        <form
          onSubmit={handleCsvSubmit}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                استيراد كشف الحساب البنكي بصيغة CSV (متعدد العملات: SAR / USD / EUR)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                يدعم ترويسات الأعمدة القياسية أو تعيين أعمدة مخصصة (Mapper) عند رفع ملفات بنكية غير متوافقة مع النموذج الافتراضي.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => {
                  setCsvDelimiter('auto');
                  setCsvHasHeader(true);
                  applyCsvSource(BANK_CSV_SAMPLE, 'auto', true);
                }}
                className="px-3 py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 rounded-lg whitespace-nowrap"
              >
                نموذج CSV سعودي (SAR)
              </button>
              <button
                type="button"
                onClick={() => {
                  setCsvDelimiter('auto');
                  setCsvHasHeader(true);
                  applyCsvSource(BANK_CSV_MULTICURRENCY_SAMPLE, 'auto', true);
                }}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg whitespace-nowrap"
              >
                نموذج CSV متعدد العملات (USD/EUR)
              </button>
              <button
                type="button"
                onClick={() => {
                  setCsvDelimiter('auto');
                  setCsvHasHeader(true);
                  applyCsvSource(BANK_CSV_NONSTANDARD_SAMPLE, 'auto', true);
                }}
                className="px-3 py-1.5 text-xs font-medium text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-900/60 border border-amber-200 dark:border-amber-800 rounded-lg whitespace-nowrap"
              >
                نموذج أعمدة غير قياسية
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="csv-bank-file"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                رفع ملف CSV (اختياري)
              </label>
              <input
                id="csv-bank-file"
                type="file"
                accept=".csv,text/csv"
                onChange={handleCsvFileChange}
                className="block w-full text-xs text-slate-600 dark:text-slate-300 file:ml-3 file:py-2 file:px-3 file:rounded-lg file:border file:border-slate-200 dark:file:border-slate-700 file:text-xs file:font-medium file:bg-slate-50 dark:file:bg-slate-800 file:text-slate-700 dark:file:text-slate-200 hover:file:bg-slate-100 dark:hover:file:bg-slate-700"
              />
            </div>

            <div>
              <label
                htmlFor="csv-default-bank"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                البنك الافتراضي (في حال عدم وجود عمود البنك)
              </label>
              <select
                id="csv-default-bank"
                value={csvBankName}
                onChange={(e) => setCsvBankName(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg"
              >
                <option value="مصرف الراجحي">مصرف الراجحي</option>
                <option value="البنك الأهلي السعودي">البنك الأهلي السعودي</option>
                <option value="مصرف الإنماء">مصرف الإنماء</option>
                <option value="بنك الرياض">بنك الرياض</option>
              </select>
            </div>
          </div>

          <ExchangeRateCalculator
            mode="bank"
            currency={csvCurrency}
            onCurrencyChange={setCsvCurrency}
            exchangeRateToSar={csvExchangeRate}
            onExchangeRateChange={setCsvExchangeRate}
            referenceRates={organization.exchangeRates}
            compact
          />

          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label
                htmlFor="csv-bank-text"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                محتوى ملف CSV
              </label>
              {csvText.trim().length > 0 && csvInspection.isDefaultTemplateCompatible && (
                <button
                  type="button"
                  onClick={() => setShowMapper((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 rounded-md whitespace-nowrap shrink-0"
                >
                  <Columns3 className="w-3.5 h-3.5" />
                  <span>
                    {showMapper
                      ? 'إخفاء مُعيّن الأعمدة'
                      : 'تعيين أعمدة مخصصة (Mapper)'}
                  </span>
                </button>
              )}
            </div>
            <textarea
              id="csv-bank-text"
              dir="auto"
              rows={4}
              value={csvText}
              onChange={(e) => applyCsvSource(e.target.value)}
              placeholder="التاريخ,المرجع,الوصف,دائن,العملة,سعر الصرف,البنك&#10;2026-12-02,ARB-FX-9042,تسوية شبكة مدى,392.38,USD,3.75,مصرف الراجحي"
              className="w-full p-3 text-xs font-sans border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          {csvText.trim().length > 0 &&
            (showMapper || !csvInspection.isDefaultTemplateCompatible) && (
              <CsvColumnMapper
                inspection={csvInspection}
                mapping={csvMapping}
                onMappingChange={setCsvMapping}
                onResetMapping={() => setCsvMapping(csvInspection.suggestedMapping)}
                delimiter={csvDelimiter}
                onDelimiterChange={(nextDelim) => {
                  setCsvDelimiter(nextDelim);
                  const nextInspection = inspectBankCsvColumns(csvText, {
                    delimiter: nextDelim,
                    hasHeaderRow: csvHasHeader,
                  });
                  setCsvMapping(nextInspection.suggestedMapping);
                }}
                hasHeaderRow={csvHasHeader}
                onHasHeaderRowChange={(nextHasHeader) => {
                  setCsvHasHeader(nextHasHeader);
                  const nextInspection = inspectBankCsvColumns(csvText, {
                    delimiter: csvDelimiter,
                    hasHeaderRow: nextHasHeader,
                  });
                  setCsvMapping(nextInspection.suggestedMapping);
                }}
                defaultBankName={csvBankName}
                defaultCurrency={csvCurrency}
                previewRows={csvPreviewRows}
              />
            )}

          {errorMsg && (
            <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCsvPanel(false)}
              className="px-3.5 py-2 text-xs text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={isImporting}
              className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg"
            >
              {isImporting ? 'جارٍ الاستيراد...' : 'استيراد ومطابقة ملف CSV'}
            </button>
          </div>
        </form>
      )}

      {showAddForm && canReconcile && (
        <form
          onSubmit={handleCustomSubmit}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
        >
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            إضافة حركة إيداع بنكية للمطابقة الفورية (متعددة العملات)
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label
                htmlFor="bank-name"
                className="block text-xs text-slate-600 dark:text-slate-400 mb-1"
              >
                البنك
              </label>
              <input
                id="bank-name"
                type="text"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg"
              />
            </div>
            <div>
              <label
                htmlFor="bank-ref"
                className="block text-xs text-slate-600 dark:text-slate-400 mb-1"
              >
                المرجع
              </label>
              <input
                id="bank-ref"
                type="text"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="FT-261202-99"
                className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg"
              />
            </div>
            <div>
              <label
                htmlFor="bank-desc"
                className="block text-xs text-slate-600 dark:text-slate-400 mb-1"
              >
                الوصف
              </label>
              <input
                id="bank-desc"
                type="text"
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="تسوية مدى أو حوالة عميل"
                className="w-full px-3 py-2 text-xs border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg"
              />
            </div>
            <div>
              <label
                htmlFor="bank-credit"
                className="block text-xs text-slate-600 dark:text-slate-400 mb-1"
              >
                المبلغ المودع ({getCurrencyShortSymbol(manualCurrency)})
              </label>
              <input
                id="bank-credit"
                type="number"
                step="0.01"
                required
                value={creditAmount}
                onChange={(e) => setCreditAmount(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg"
              />
            </div>
          </div>

          <ExchangeRateCalculator
            mode="bank"
            currency={manualCurrency}
            onCurrencyChange={setManualCurrency}
            exchangeRateToSar={manualExchangeRate}
            onExchangeRateChange={setManualExchangeRate}
            referenceRates={organization.exchangeRates}
            amountInCurrency={Number(creditAmount) || 0}
            onAmountInCurrencyChange={(nextAmt) =>
              setCreditAmount(nextAmt > 0 ? String(nextAmt) : '')
            }
            amountLabel={`المبلغ المودع (${getCurrencyShortSymbol(manualCurrency)})`}
            compact
          />

          {errorMsg && (
            <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-3.5 py-2 text-xs text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={isImporting}
              className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
            >
              حفظ وتشغيل المطابقة
            </button>
          </div>
        </form>
      )}

      {/* Unsettled Paid Links Banner (if any) */}
      {unsettledPayments.length > 0 && (
        <section
          aria-label="دفعات بانتظار التسوية البنكية"
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                مبالغ محصّلة بانتظار التسوية البنكية ({unsettledPayments.length})
              </h3>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                استخدم "استيراد دفعة كشف الراجحي" لمطابقتها تلقائياً
              </span>
            </div>
            <ExportPdfButton
              label="تصدير PDF"
              getSpec={() => buildUnsettledPaymentsPdfReport(snapshot)}
              onExportPdf={onExportPdf}
              className="self-start sm:self-auto"
            />
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {unsettledPayments.map((p) => (
              <div
                key={p.id}
                className="py-2.5 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                  <span className="font-mono font-semibold">{p.invoiceNumber}</span>
                  <span aria-hidden="true">·</span>
                  <span>{p.partyName}</span>
                  <span aria-hidden="true">·</span>
                  <span>{getPaymentMethodLabel(p.method)}</span>
                </div>
                <div className="flex items-center gap-4 tabular-nums whitespace-nowrap">
                  <span className="text-slate-500 dark:text-slate-400">
                    الإجمالي: {formatSar(p.grossAmount)}
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">
                    رسوم+ضريبة: {formatSar(p.gatewayFee + p.feeVat)}
                  </span>
                  <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                    الصافي المتوقع: {formatSar(p.netExpected)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Main Reconciliation Table */}
      <section
        aria-label="جدول المطابقة البنكية والاستثناءات"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            سجل المطابقة البنكية والاستثناءات
          </h3>

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {(
                [
                  ['all', 'الكل'],
                  ['exceptions', `الاستثناءات (${openExceptions.length})`],
                  ['matched', 'المطابقة'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    filter === key
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <ExportPdfButton
              label="تصدير PDF"
              getSpec={() => buildReconciliationPdfReport(snapshot, filter)}
              onExportPdf={onExportPdf}
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4">الحركة البنكية</th>
                <th className="py-3 px-3">الفاتورة / البوابة</th>
                <th className="py-3 px-3">الإجمالي</th>
                <th className="py-3 px-3">العمولة + ضريبة 15%</th>
                <th className="py-3 px-3">الصافي المتوقع</th>
                <th className="py-3 px-3">المودع بالبنك</th>
                <th className="py-3 px-3">الفرق</th>
                <th className="py-3 px-4">الحالة والإجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs lg:text-sm text-slate-700 dark:text-slate-300">
              {filteredReconciliations.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500 dark:text-slate-400">
                    لا توجد سجلات في هذا التصنيف.
                  </td>
                </tr>
              ) : (
                filteredReconciliations.map((rec) => {
                  const bankTx = bankTransactions.find(
                    (b) => b.id === rec.bankTransactionId
                  );
                  const payment = rec.paymentId
                    ? payments.find((p) => p.id === rec.paymentId)
                    : undefined;
                  const isException =
                    rec.status === 'unmatched' || rec.status === 'fee_variance';

                  return (
                    <React.Fragment key={rec.id}>
                      <tr className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-3.5 px-4">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {bankTx?.description || 'حركة بنكية'}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
                            {bankTx?.bankName} · {bankTx?.reference} ·{' '}
                            {bankTx?.valueDate}
                          </div>
                        </td>
                        <td className="py-3.5 px-3">
                          {payment ? (
                            <div>
                              <div className="font-mono font-medium text-slate-900 dark:text-slate-100">
                                {payment.invoiceNumber}
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400">
                                {getPaymentMethodLabel(payment.method)} ·{' '}
                                {payment.partyName}
                              </div>
                            </div>
                          ) : (
                            <span className="text-xs text-red-700 dark:text-red-400 font-medium">
                              بدون فاتورة مطابقة
                            </span>
                          )}
                        </td>
                        <td className="py-3.5 px-3 tabular-nums whitespace-nowrap">
                          {formatSar(rec.grossAmount)}
                        </td>
                        <td className="py-3.5 px-3 tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {formatSar(rec.gatewayFee + rec.feeVat)}
                        </td>
                        <td className="py-3.5 px-3 tabular-nums whitespace-nowrap">
                          {formatSar(rec.netExpected)}
                        </td>
                        <td className="py-3.5 px-3 tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {(() => {
                            const txCurrency =
                              bankTx?.currency || rec.currency || 'SAR';
                            const origCredit =
                              bankTx?.originalCreditAmount ??
                              rec.originalBankCredit;
                            return (
                              <div>
                                <div>{formatSar(rec.bankCredit)}</div>
                                {txCurrency !== 'SAR' && origCredit !== undefined && (
                                  <div className="text-[11px] font-normal text-slate-500 dark:text-slate-400">
                                    أصل العملية:{' '}
                                    {formatCurrency(origCredit, txCurrency)}
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                        </td>
                        <td className="py-3.5 px-3 tabular-nums whitespace-nowrap">
                          <span
                            className={
                              Math.abs(rec.variance) <= 0.5
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-red-700 dark:text-red-400 font-semibold'
                            }
                          >
                            {rec.variance > 0 ? '+' : ''}
                            {formatSar(rec.variance)}
                          </span>
                        </td>
                        <td className="py-3.5 px-4">
                          {rec.status === 'matched' || rec.status === 'resolved' ? (
                            <div className="space-y-0.5">
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>
                                  {rec.status === 'matched'
                                    ? 'مطابق تلقائياً'
                                    : 'تمت التسوية'}
                                </span>
                              </span>
                              {rec.resolutionNote && (
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {rec.resolutionNote}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                <span>
                                  {rec.status === 'fee_variance'
                                    ? 'فرق رسوم'
                                    : 'غير مطابق'}
                                </span>
                              </span>
                              <button
                                type="button"
                                disabled={!canReconcile}
                                onClick={() =>
                                  setResolvingId(
                                    resolvingId === rec.id ? null : rec.id
                                  )
                                }
                                className="px-2.5 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 disabled:opacity-50 rounded-md whitespace-nowrap"
                              >
                                تسوية
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>

                      {isException && resolvingId === rec.id && (
                        <tr className="bg-slate-50 dark:bg-slate-800/60">
                          <td colSpan={8} className="px-4 py-3">
                            <div className="flex flex-col sm:flex-row items-center gap-2">
                              <input
                                type="text"
                                aria-label="ملاحظة التسوية"
                                value={resolveNote}
                                onChange={(e) => setResolveNote(e.target.value)}
                                placeholder="مثال: تم ربط الإيداع بفاتورة مبيعات يدوية أو رفع مطالبة رسوم..."
                                className="flex-1 w-full px-3 py-1.5 text-xs border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                              />
                              <button
                                type="button"
                                onClick={() => handleResolveSubmit(rec.id)}
                                className="px-3.5 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
                              >
                                <RefreshCw className="w-3.5 h-3.5" />
                                <span>تأكيد وإغلاق الاستثناء</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
