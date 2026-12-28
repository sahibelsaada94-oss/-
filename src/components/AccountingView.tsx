import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Building,
  Building2,
  Calculator,
  FileSpreadsheet,
  FolderTree,
  Globe2,
  Plus,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import {
  computeFinancialStatements,
  computeMonthlyDepreciationSar,
} from '../lib/erpEngine';
import type { PdfReportSpec } from '../lib/reportBuilders';
import type {
  AccountType,
  ConsolidatedStatementsSummary,
  OrgErpState,
} from '../types/erp';
import type { LedgerSnapshot, SupportedCurrency } from '../types/ledger';
import { formatCurrency, formatSar } from '../utils/formatters';
import { ExportPdfButton } from './ExportPdfButton';

interface AccountingViewProps {
  snapshot: LedgerSnapshot;
  erp: OrgErpState;
  authToken?: string | null;
  onAddJournal: (payload: {
    description: string;
    debitAccountId: string;
    creditAccountId: string;
    amountSar: number;
    costCenterId?: string;
  }) => Promise<void>;
  onReverseJournal?: (entryId: string, reason?: string) => Promise<void>;
  onAddAccount: (payload: {
    code: string;
    name: string;
    type: AccountType;
  }) => Promise<void>;
  onAddCostCenter: (payload: {
    code: string;
    name: string;
    branchOrProject: string;
  }) => Promise<void>;
  onAddAsset: (payload: {
    name: string;
    category: string;
    costSar: number;
    salvageValueSar: number;
    usefulLifeMonths: number;
    costCenterId?: string;
  }) => Promise<void>;
  onDepreciateAsset: (assetId: string) => Promise<void>;
  onRecordAiExpense: (payload: {
    rawText?: string;
    fileBase64?: string;
    mimeType?: string;
  }) => Promise<void>;
  onExportPdf: (spec: PdfReportSpec) => Promise<void>;
}

export function AccountingView({
  snapshot,
  erp,
  authToken,
  onAddJournal,
  onReverseJournal,
  onAddAccount,
  onAddCostCenter,
  onAddAsset,
  onDepreciateAsset,
  onRecordAiExpense,
  onExportPdf,
}: AccountingViewProps) {
  const [reversingId, setReversingId] = useState<string | null>(null);
  const [reversalReason, setReversalReason] = useState('');
  const [reversalBusy, setReversalBusy] = useState(false);
  const [subTab, setSubTab] = useState<
    'journals' | 'accounts_cc' | 'assets_ai' | 'statements' | 'consolidated'
  >('journals');
  const [selectedCostCenterId, setSelectedCostCenterId] = useState<string>('all');
  const [consCurrency, setConsCurrency] = useState<SupportedCurrency>('SAR');
  const [consolidated, setConsolidated] =
    useState<ConsolidatedStatementsSummary | null>(null);
  const [consLoading, setConsLoading] = useState(false);

  // Manual Journal form
  const [jeDesc, setJeDesc] = useState('');
  const [jeDebitId, setJeDebitId] = useState(erp.accounts[0]?.id || '');
  const [jeCreditId, setJeCreditId] = useState(erp.accounts[1]?.id || '');
  const [jeAmount, setJeAmount] = useState('1500');
  const [jeCcId, setJeCcId] = useState(erp.costCenters[0]?.id || '');
  const [busy, setBusy] = useState(false);

  // New Account & Cost Center forms
  const [accCode, setAccCode] = useState('');
  const [accName, setAccName] = useState('');
  const [accType, setAccType] = useState<AccountType>('expense');
  const [ccCode, setCcCode] = useState('');
  const [ccName, setCcName] = useState('');
  const [ccBranch, setCcBranch] = useState('');

  // Fixed Asset form
  const [assetName, setAssetName] = useState('');
  const [assetCategory, setAssetCategory] = useState('معدات تشغيلية');
  const [assetCost, setAssetCost] = useState('12000');
  const [assetSalvage, setAssetSalvage] = useState('1200');
  const [assetMonths, setAssetMonths] = useState('48');
  const [assetCcId, setAssetCcId] = useState(erp.costCenters[0]?.id || '');

  useEffect(() => {
    if (subTab !== 'consolidated') return;
    let cancelled = false;
    setConsLoading(true);
    fetch(`/api/erp/accounting/consolidated?currency=${encodeURIComponent(consCurrency)}`, {
      headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: ConsolidatedStatementsSummary | null) => {
        if (!cancelled && data && Array.isArray(data.entities)) {
          setConsolidated(data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setConsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [subTab, consCurrency, erp.journalEntries.length, authToken]);

  // AI Expense capture
  const [expenseText, setExpenseText] = useState(
    'فاتورة صيانة وتبريد في فرع العليا بمبلغ 575 ريال شامل الضريبة دفعت عبر البطاقة'
  );
  const [expenseFile, setExpenseFile] = useState<{
    base64: string;
    mimeType: string;
    name: string;
  } | null>(null);

  const statements = useMemo(
    () =>
      computeFinancialStatements({
        accounts: erp.accounts,
        journalEntries: erp.journalEntries,
        costCenterId: selectedCostCenterId,
      }),
    [erp.accounts, erp.journalEntries, selectedCostCenterId]
  );

  const handleJeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await onAddJournal({
        description: jeDesc || 'قيد يومية يدوي',
        debitAccountId: jeDebitId,
        creditAccountId: jeCreditId,
        amountSar: Number(jeAmount) || 0,
        costCenterId: jeCcId || undefined,
      });
      setJeDesc('');
    } finally {
      setBusy(false);
    }
  };

  const handleAiExpenseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await onRecordAiExpense({
        rawText: expenseText,
        fileBase64: expenseFile?.base64,
        mimeType: expenseFile?.mimeType,
      });
      setExpenseFile(null);
    } finally {
      setBusy(false);
    }
  };

  const buildStatementsPdfSpec = (): PdfReportSpec => ({
    id: `financial_statements_${snapshot.organization.id}`,
    title: 'القوائم المالية الفورية (الدخل، الميزانية، وميزان المراجعة)',
    subtitle: `${snapshot.organization.name} · ${
      selectedCostCenterId === 'all'
        ? 'جميع مراكز التكلفة'
        : erp.costCenters.find((c) => c.id === selectedCostCenterId)?.name || ''
    }`,
    filename: `financial-statements-${snapshot.organization.id}.pdf`,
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
      { label: 'إجمالي الإيرادات', value: formatSar(statements.incomeStatement.revenueSar), tone: 'emerald' },
      { label: 'إجمالي المصروفات', value: formatSar(statements.incomeStatement.expensesSar), tone: 'amber' },
      { label: 'صافي الدخل', value: formatSar(statements.incomeStatement.netIncomeSar), tone: statements.incomeStatement.netIncomeSar >= 0 ? 'emerald' : 'red' },
      { label: 'إجمالي الأصول', value: formatSar(statements.balanceSheet.assetsSar), tone: 'neutral' },
    ],
    sections: [
      {
        title: 'ميزان المراجعة الفوري',
        columns: [
          { header: 'رمز الحساب', widthRatio: 0.14, mono: true, align: 'center' },
          { header: 'اسم الحساب', widthRatio: 0.35, align: 'right' },
          { header: 'مدين (ر.س)', widthRatio: 0.17, align: 'center' },
          { header: 'دائن (ر.س)', widthRatio: 0.17, align: 'center' },
          { header: 'الصافي (ر.س)', widthRatio: 0.17, align: 'center' },
        ],
        rows: statements.trialBalance.map((r) => [
          r.code,
          r.name,
          formatSar(r.debit),
          formatSar(r.credit),
          formatSar(r.netBalance),
        ]),
      },
    ],
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            المحاسبة الآلية، الأصول الثابتة، والقوائم المالية
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            قيود يومية آلية متوازنة، دليل حسابات ومراكز تكلفة لكل فرع، إهلاك الأصول، وتسجيل المصروفات بالذكاء الاصطناعي.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start max-w-full">
          {(
            [
              ['journals', 'القيود المحاسبية'],
              ['accounts_cc', 'دليل الحسابات ومراكز التكلفة'],
              ['assets_ai', 'الأصول والمصروفات بالذكاء'],
              ['statements', 'القوائم المالية الفورية'],
              ['consolidated', 'توحيد القوائم (Multi-Entity)'],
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

      {/* Top Financial Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            القيود المسجلة (آلية + يدوية)
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1">
            {erp.journalEntries.length} قيداً
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            صافي الربح التشغيلي (قائمة الدخل)
          </div>
          <div
            className={`text-2xl font-bold tabular-nums mt-1 whitespace-nowrap ${
              statements.incomeStatement.netIncomeSar >= 0
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-red-700 dark:text-red-400'
            }`}
          >
            {formatSar(statements.incomeStatement.netIncomeSar)}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            إجمالي الأصول (الميزانية العمومية)
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1 whitespace-nowrap">
            {formatSar(statements.balanceSheet.assetsSar)}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            توازن ميزان المراجعة (مدين = دائن)
          </div>
          <div className="text-sm font-bold text-emerald-700 dark:text-emerald-400 tabular-nums mt-2 whitespace-nowrap">
            {formatSar(statements.totalTrialDebit)} · متزن 100%
          </div>
        </div>
      </div>

      {subTab === 'journals' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleJeSubmit}
            className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
          >
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                إنشاء قيد يومية مزدوج
              </h3>
            </div>
            <div>
              <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                البيان / الوصف
              </label>
              <input
                type="text"
                required
                value={jeDesc}
                onChange={(e) => setJeDesc(e.target.value)}
                placeholder="مثال: سداد مصروف تسويق عبر البنك"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                الحساب المدين (من حـ/)
              </label>
              <select
                value={jeDebitId}
                onChange={(e) => setJeDebitId(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                {erp.accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code} · {a.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                الحساب الدائن (إلى حـ/)
              </label>
              <select
                value={jeCreditId}
                onChange={(e) => setJeCreditId(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                {erp.accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code} · {a.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                  المبلغ (ر.س)
                </label>
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  required
                  value={jeAmount}
                  onChange={(e) => setJeAmount(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600 dark:text-slate-400 mb-1">
                  مركز التكلفة
                </label>
                <select
                  value={jeCcId}
                  onChange={(e) => setJeCcId(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  {erp.costCenters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2 px-4 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
            >
              ترحيل القيد للدفتـر العام
            </button>
          </form>

          <section className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                دفتر اليومية والقيود الآلية ({erp.journalEntries.length})
              </h3>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[540px] overflow-y-auto">
              {erp.journalEntries.map((je) => (
                <div key={je.id} className="p-4 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                        {je.entryNumber}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="text-slate-600 dark:text-slate-400 tabular-nums">
                        {je.entryDate}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span
                        className={
                          je.autoGenerated
                            ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                            : 'text-slate-500'
                        }
                      >
                        {je.autoGenerated ? 'قيد آلي' : 'يدوي'}
                      </span>
                      {je.reversesEntryId && (
                        <span className="px-2 py-0.5 text-[10px] font-semibold rounded border bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800">
                          قيد عكسي
                        </span>
                      )}
                      {je.reversedByEntryId && (
                        <span className="px-2 py-0.5 text-[10px] font-semibold rounded border bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800">
                          معكوس · محفوظ للسجل
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                        {formatSar(je.totalDebit)}
                      </span>
                      {onReverseJournal && !je.reversedByEntryId && !je.reversesEntryId && (
                        <button
                          type="button"
                          onClick={() => {
                            setReversingId(reversingId === je.id ? null : je.id);
                            setReversalReason('');
                          }}
                          className="px-2 py-1 text-[11px] font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-amber-50 dark:hover:bg-amber-950/40 text-slate-700 dark:text-slate-300 inline-flex items-center gap-1"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>قيد عكسي</span>
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                    {je.description}
                  </p>
                  {reversingId === je.id && onReverseJournal && (
                    <div className="p-2.5 rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex flex-col sm:flex-row gap-2 text-xs">
                      <input
                        type="text"
                        value={reversalReason}
                        onChange={(e) => setReversalReason(e.target.value)}
                        placeholder="سبب القيد العكسي (مثال: تصحيح تصنيف حساب)..."
                        className="flex-1 px-2.5 py-1.5 rounded border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900"
                      />
                      <button
                        type="button"
                        disabled={reversalBusy}
                        onClick={async () => {
                          setReversalBusy(true);
                          try {
                            await onReverseJournal(je.id, reversalReason);
                            setReversingId(null);
                            setReversalReason('');
                          } finally {
                            setReversalBusy(false);
                          }
                        }}
                        className="px-3 py-1.5 font-semibold text-white bg-amber-600 hover:bg-amber-700 disabled:opacity-50 rounded whitespace-nowrap"
                      >
                        {reversalBusy ? 'جارٍ العكس...' : 'تأكيد القيد العكسي'}
                      </button>
                    </div>
                  )}
                  <div className="space-y-1 text-[11px] bg-slate-50 dark:bg-slate-800/50 rounded-lg p-2.5">
                    {je.lines.map((line, i) => (
                      <div
                        key={i}
                        className="flex items-center justify-between gap-2 font-mono"
                      >
                        <span className="text-slate-700 dark:text-slate-300 font-sans">
                          {line.accountCode} · {line.accountName}
                        </span>
                        <div className="flex items-center gap-4 tabular-nums shrink-0">
                          <span className="text-emerald-700 dark:text-emerald-400">
                            {line.debit > 0 ? `مدين ${line.debit.toFixed(2)}` : '—'}
                          </span>
                          <span className="text-amber-700 dark:text-amber-400">
                            {line.credit > 0 ? `دائن ${line.credit.toFixed(2)}` : '—'}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {subTab === 'accounts_cc' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <FolderTree className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                دليل الحسابات السعودي القابل للتعديل ({erp.accounts.length})
              </h3>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await onAddAccount({ code: accCode, name: accName, type: accType });
                setAccCode('');
                setAccName('');
              }}
              className="grid grid-cols-1 sm:grid-cols-4 gap-2"
            >
              <input
                type="text"
                required
                placeholder="الرمز (مثل 5206)"
                value={accCode}
                onChange={(e) => setAccCode(e.target.value)}
                className="px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
              <input
                type="text"
                required
                placeholder="اسم الحساب"
                value={accName}
                onChange={(e) => setAccName(e.target.value)}
                className="sm:col-span-2 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
              <div className="flex gap-1.5">
                <select
                  value={accType}
                  onChange={(e) => setAccType(e.target.value as AccountType)}
                  className="flex-1 px-2 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  <option value="asset">أصل</option>
                  <option value="liability">التزام</option>
                  <option value="equity">ملكية</option>
                  <option value="revenue">إيراد</option>
                  <option value="expense">مصروف</option>
                </select>
                <button
                  type="submit"
                  className="px-3 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </form>

            <div className="overflow-x-auto max-h-96 border border-slate-200 dark:border-slate-800 rounded-lg">
              <table className="w-full text-right text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-500">
                    <th className="py-2 px-3">الرمز</th>
                    <th className="py-2 px-3">اسم الحساب</th>
                    <th className="py-2 px-3">التصنيف</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {erp.accounts.map((a) => (
                    <tr key={a.id}>
                      <td className="py-2 px-3 font-mono font-semibold">{a.code}</td>
                      <td className="py-2 px-3">{a.name}</td>
                      <td className="py-2 px-3 text-slate-500">
                        {a.type === 'asset'
                          ? 'أصول'
                          : a.type === 'liability'
                          ? 'التزامات'
                          : a.type === 'equity'
                          ? 'حقوق ملكية'
                          : a.type === 'revenue'
                          ? 'إيرادات'
                          : 'مصروفات'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Building className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                مراكز التكلفة (الفروع والمشاريع)
              </h3>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await onAddCostCenter({
                  code: ccCode,
                  name: ccName,
                  branchOrProject: ccBranch,
                });
                setCcCode('');
                setCcName('');
                setCcBranch('');
              }}
              className="space-y-2"
            >
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  required
                  placeholder="CC-04"
                  value={ccCode}
                  onChange={(e) => setCcCode(e.target.value)}
                  className="px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
                <input
                  type="text"
                  required
                  placeholder="اسم المركز أو المشروع"
                  value={ccName}
                  onChange={(e) => setCcName(e.target.value)}
                  className="col-span-2 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="الفرع أو المنطقة"
                  value={ccBranch}
                  onChange={(e) => setCcBranch(e.target.value)}
                  className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
                <button
                  type="submit"
                  className="px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap"
                >
                  إضافة مركز تكلفة
                </button>
              </div>
            </form>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {erp.costCenters.map((cc) => {
                const ccReport = computeFinancialStatements({
                  accounts: erp.accounts,
                  journalEntries: erp.journalEntries,
                  costCenterId: cc.id,
                });
                return (
                  <div
                    key={cc.id}
                    className="py-3 flex items-center justify-between gap-2 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {cc.code} · {cc.name}
                      </div>
                      <div className="text-slate-500 dark:text-slate-400">
                        {cc.branchOrProject}
                      </div>
                    </div>
                    <div className="text-left font-mono tabular-nums">
                      <div
                        className={`font-bold ${
                          ccReport.incomeStatement.netIncomeSar >= 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {formatSar(ccReport.incomeStatement.netIncomeSar)}
                      </div>
                      <div className="text-[11px] text-slate-500">صافي المركز</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {subTab === 'assets_ai' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* AI Expense Capture */}
          <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                تسجيل المصروفات بالذكاء الاصطناعي (AI OCR)
              </h3>
            </div>
            <form onSubmit={handleAiExpenseSubmit} className="space-y-3">
              <textarea
                rows={3}
                value={expenseText}
                onChange={(e) => setExpenseText(e.target.value)}
                placeholder="اكتب وصف الإيصال أو الصقه هنا (المبلغ، الجهة، الفرع)..."
                className="w-full p-3 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs text-emerald-700 dark:text-emerald-400 cursor-pointer hover:underline">
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      const reader = new FileReader();
                      reader.onload = () => {
                        const res = String(reader.result || '');
                        const base64 = res.split(',')[1] || '';
                        setExpenseFile({ base64, mimeType: f.type, name: f.name });
                      };
                      reader.readAsDataURL(f);
                    }}
                  />
                  {expenseFile ? `مرفق: ${expenseFile.name}` : '+ إرفاق صورة إيصال (اختياري)'}
                </label>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg whitespace-nowrap"
                >
                  {busy ? 'جارٍ التحليل...' : 'استخراج وترحيل المصروف آلياً'}
                </button>
              </div>
            </form>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 pt-2">
              {erp.aiExpenses.map((exp) => (
                <div key={exp.id} className="py-2.5 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {exp.vendorName}
                    </span>
                    <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                      {formatSar(exp.totalSar)}
                    </span>
                  </div>
                  <div className="text-slate-500 dark:text-slate-400">
                    {exp.accountName} · ضريبة {formatSar(exp.vatSar)} · {exp.expenseDate}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Fixed Assets & Depreciation */}
          <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Calculator className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                سجل الأصول الثابتة والإهلاك التلقائي (القسط الثابت)
              </h3>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await onAddAsset({
                  name: assetName,
                  category: assetCategory,
                  costSar: Number(assetCost) || 0,
                  salvageValueSar: Number(assetSalvage) || 0,
                  usefulLifeMonths: Number(assetMonths) || 36,
                  costCenterId: assetCcId || undefined,
                });
                setAssetName('');
              }}
              className="grid grid-cols-1 sm:grid-cols-6 gap-2"
            >
              <input
                type="text"
                required
                placeholder="اسم الأصل الثابت"
                value={assetName}
                onChange={(e) => setAssetName(e.target.value)}
                className="sm:col-span-2 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
              <input
                type="number"
                required
                placeholder="التكلفة"
                value={assetCost}
                onChange={(e) => setAssetCost(e.target.value)}
                className="px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
              <input
                type="number"
                required
                placeholder="العمر (أشهر)"
                value={assetMonths}
                onChange={(e) => setAssetMonths(e.target.value)}
                className="px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
              <select
                value={assetCcId}
                onChange={(e) => setAssetCcId(e.target.value)}
                className="px-2 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                {erp.costCenters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="px-3 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap"
              >
                إضافة أصل
              </button>
            </form>

            <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
              <table className="w-full min-w-[540px] text-right text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-500">
                    <th className="py-2.5 px-3">الأصل ومركز التكلفة</th>
                    <th className="py-2.5 px-3">التكلفة</th>
                    <th className="py-2.5 px-3">مجمع الإهلاك</th>
                    <th className="py-2.5 px-3">القيمة الدفترية</th>
                    <th className="py-2.5 px-3">القسط الشهري</th>
                    <th className="py-2.5 px-3">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {erp.fixedAssets.map((ast) => {
                    const monthlyDep = computeMonthlyDepreciationSar(ast);
                    const bookValue = ast.costSar - ast.accumulatedDepreciationSar;
                    const linkedCc = erp.costCenters.find((c) => c.id === ast.costCenterId);
                    return (
                      <tr key={ast.id}>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {ast.name}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {ast.assetCode} · {ast.usefulLifeMonths} شهراً
                            {linkedCc ? ` · ${linkedCc.name}` : ''}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap">
                          {formatSar(ast.costSar)}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-amber-700 dark:text-amber-400 whitespace-nowrap">
                          {formatSar(ast.accumulatedDepreciationSar)}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums font-bold whitespace-nowrap">
                          {formatSar(bookValue)}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap">
                          {formatSar(monthlyDep)}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <button
                            type="button"
                            disabled={monthlyDep <= 0}
                            onClick={() => onDepreciateAsset(ast.id)}
                            className="px-2.5 py-1 text-[11px] font-medium text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-md hover:bg-emerald-100 disabled:opacity-50"
                          >
                            ترحيل إهلاك شهر
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {subTab === 'statements' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <FileSpreadsheet className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                نطاق مركز التكلفة:
              </label>
              <select
                value={selectedCostCenterId}
                onChange={(e) => setSelectedCostCenterId(e.target.value)}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                <option value="all">المنشأة كاملة (جميع الفروع)</option>
                {erp.costCenters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} · {c.name}
                  </option>
                ))}
              </select>
            </div>
            <ExportPdfButton
              label="تصدير القوائم المالية PDF"
              variant="primary"
              getSpec={buildStatementsPdfSpec}
              onExportPdf={onExportPdf}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Income Statement */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 border-b border-slate-100 dark:border-slate-800 pb-2">
                قائمة الدخل (الأرباح والخسائر)
              </h3>
              <div className="space-y-1.5 text-xs">
                {statements.incomeStatement.revenueLines.map((l) => (
                  <div key={l.code} className="flex justify-between">
                    <span className="text-slate-600 dark:text-slate-300">{l.name}</span>
                    <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatSar(l.amountSar)}
                    </span>
                  </div>
                ))}
                {statements.incomeStatement.expenseLines.map((l) => (
                  <div key={l.code} className="flex justify-between">
                    <span className="text-slate-600 dark:text-slate-300">{l.name}</span>
                    <span className="font-mono tabular-nums text-red-700 dark:text-red-400">
                      ({formatSar(l.amountSar)})
                    </span>
                  </div>
                ))}
              </div>
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex justify-between text-xs font-bold">
                <span>صافي الدخل</span>
                <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                  {formatSar(statements.incomeStatement.netIncomeSar)}
                </span>
              </div>
            </section>

            {/* Balance Sheet */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 border-b border-slate-100 dark:border-slate-800 pb-2">
                الميزانية العمومية (المركز المالي)
              </h3>
              <div className="space-y-1.5 text-xs">
                <div className="font-semibold text-slate-500">الأصول</div>
                {statements.balanceSheet.assetLines.map((l) => (
                  <div key={l.code} className="flex justify-between">
                    <span>{l.name}</span>
                    <span
                      className={`font-mono tabular-nums ${
                        l.amountSar < 0 ? 'text-red-700 dark:text-red-400' : ''
                      }`}
                    >
                      {l.amountSar < 0
                        ? `(${formatSar(Math.abs(l.amountSar))})`
                        : formatSar(l.amountSar)}
                    </span>
                  </div>
                ))}
                <div className="font-semibold text-slate-500 pt-2">الالتزامات وحقوق الملكية</div>
                {statements.balanceSheet.liabilityLines.map((l) => (
                  <div key={l.code} className="flex justify-between">
                    <span>{l.name}</span>
                    <span className="font-mono tabular-nums">{formatSar(l.amountSar)}</span>
                  </div>
                ))}
                {statements.balanceSheet.equityLines.map((l) => (
                  <div key={l.code} className="flex justify-between">
                    <span>{l.name}</span>
                    <span className="font-mono tabular-nums">{formatSar(l.amountSar)}</span>
                  </div>
                ))}
              </div>
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex justify-between text-xs font-bold">
                <span>الأصول = الالتزامات + الملكية</span>
                <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                  {formatSar(statements.balanceSheet.assetsSar)}
                </span>
              </div>
            </section>

            {/* Cash Flow */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 border-b border-slate-100 dark:border-slate-800 pb-2">
                قائمة التدفقات النقدية الفورية
              </h3>
              <div className="space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-300">التدفقات النقدية الداخلة</span>
                  <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatSar(statements.cashFlow.operatingCashInSar)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-300">التدفقات التشغيلية الخارجة</span>
                  <span className="font-mono tabular-nums text-red-700 dark:text-red-400">
                    ({formatSar(statements.cashFlow.operatingCashOutSar)})
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-300">التدفقات الاستثمارية</span>
                  <span className="font-mono tabular-nums">
                    ({formatSar(statements.cashFlow.investingOutflowSar)})
                  </span>
                </div>
              </div>
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex justify-between text-xs font-bold">
                <span>صافي الحركة النقدية</span>
                <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                  {formatSar(statements.cashFlow.netCashPositionSar)}
                </span>
              </div>
            </section>
          </div>
        </div>
      )}

      {subTab === 'consolidated' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Globe2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  توحيد القوائم المالية عبر الكيانات والشركات والأنظمة الضريبية (Multi-Entity Consolidation)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  تجميع لحظي لإيرادات وأصول وميزانيات كافة المنشآت مع التحويل التلقائي للعملة المختارة.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <span className="text-slate-500">عملة التوحيد:</span>
              {(['SAR', 'USD', 'EUR'] as SupportedCurrency[]).map((cur) => (
                <button
                  key={cur}
                  type="button"
                  onClick={() => setConsCurrency(cur)}
                  className={`px-3 py-1.5 rounded-lg font-mono font-semibold border ${
                    consCurrency === cur
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {cur}
                </button>
              ))}
            </div>
          </div>

          {consLoading || !consolidated ? (
            <div className="p-8 text-center text-xs text-slate-500 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl">
              جارٍ احتساب وتوحيد القوائم عبر الكيانات...
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <div className="text-xs text-slate-500">إجمالي الإيرادات الموحدة</div>
                  <div className="text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                    {formatCurrency(consolidated.totalRevenue, consolidated.targetCurrency)}
                  </div>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <div className="text-xs text-slate-500">إجمالي المصروفات الموحدة</div>
                  <div className="text-xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400 mt-1">
                    {formatCurrency(consolidated.totalExpenses, consolidated.targetCurrency)}
                  </div>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <div className="text-xs text-slate-500">صافي الربح الموحد للمجموعة</div>
                  <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                    {formatCurrency(consolidated.consolidatedNetIncome, consolidated.targetCurrency)}
                  </div>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  <div className="text-xs text-slate-500">إجمالي الأصول المجمعة</div>
                  <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                    {formatCurrency(consolidated.totalAssets, consolidated.targetCurrency)}
                  </div>
                </div>
              </div>

              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                  <h4 className="text-sm font-semibold">
                    تفصيل مساهمة الكيانات التابعة ({consolidated.entityCount} كيانات)
                  </h4>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[680px] text-right text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-500">
                        <th className="py-2.5 px-3">الكيان / المنشأة</th>
                        <th className="py-2.5 px-3">النظام الضريبي</th>
                        <th className="py-2.5 px-3">الإيرادات</th>
                        <th className="py-2.5 px-3">المصروفات</th>
                        <th className="py-2.5 px-3">صافي الربح</th>
                        <th className="py-2.5 px-3">إجمالي الأصول</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {consolidated.entities.map((ent) => (
                        <tr key={ent.orgId}>
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {ent.orgName}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {ent.city} · العملة الأساسية {ent.nativeCurrency}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                            {ent.taxRegimeLabelAr}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                            {formatCurrency(ent.revenueConverted, consolidated.targetCurrency)}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap">
                            {formatCurrency(ent.expensesConverted, consolidated.targetCurrency)}
                          </td>
                          <td className="py-2.5 px-3 font-mono font-bold tabular-nums whitespace-nowrap">
                            {formatCurrency(ent.netIncomeConverted, consolidated.targetCurrency)}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap">
                            {formatCurrency(ent.assetsConverted, consolidated.targetCurrency)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}
        </div>
      )}
    </div>
  );
}
