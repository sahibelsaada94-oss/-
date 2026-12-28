import React, { useEffect, useState } from 'react';
import {
  Calculator,
  CheckCircle2,
  CreditCard,
  FileCheck2,
  Mic,
  MicOff,
  Plus,
  Printer,
  QrCode,
  Send,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { mergeVoiceTranscript, useVoiceToText } from '../hooks/useVoiceToText';
import {
  DEFAULT_EXCHANGE_RATES,
  computeStrictMinUnitPrice,
  computeTieredVolumeQuote,
  convertFromSar,
  convertToSar,
  encodeZatcaTlvBase64,
  normalizeExchangeRate,
  round2,
} from '../lib/ledgerEngine';
import {
  buildSalesSummaryPdfReport,
  buildTaxInvoicePdfReport,
  type PdfReportSpec,
} from '../lib/reportBuilders';
import type {
  LedgerSnapshot,
  PaymentMethod,
  SupportedCurrency,
  UserRole,
} from '../types/ledger';
import {
  formatAmountWithSarEquivalent,
  formatCurrency,
  formatNumber,
  formatSar,
  getCurrencyShortSymbol,
  getInvoiceStatusLabel,
  getPaymentMethodLabel,
} from '../utils/formatters';
import { ExchangeRateCalculator } from './ExchangeRateCalculator';
import { ExportPdfButton } from './ExportPdfButton';

interface SalesAgentViewProps {
  snapshot: LedgerSnapshot;
  selectedConversationId?: string;
  userRole?: UserRole;
  prefillPrompt?: { itemName: string; promoFloor: number; nonce: number } | null;
  onCreateConversation: (name: string, phone: string) => Promise<string | null>;
  onSendMessage: (conversationId: string, text: string) => Promise<void>;
  onIssueDirectInvoice: (
    conversationId: string,
    payload: {
      itemId: string;
      quantity: number;
      unitPrice: number;
      paymentMethod: PaymentMethod;
      currency?: SupportedCurrency;
      exchangeRateToSar?: number;
    }
  ) => Promise<void>;
  onSimulatePay: (paymentId: string, method: PaymentMethod) => Promise<void>;
  onExportPdf: (spec: PdfReportSpec) => Promise<void>;
}

function ZatcaQrMatrixSvg({ payload }: { payload: string }) {
  const size = 21;
  const cells: boolean[] = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const inTopLeft = r < 7 && c < 7;
      const inTopRight = r < 7 && c >= size - 7;
      const inBottomLeft = r >= size - 7 && c < 7;
      if (inTopLeft || inTopRight || inBottomLeft) {
        const lr = r >= size - 7 ? r - (size - 7) : r;
        const lc = c >= size - 7 ? c - (size - 7) : c;
        const isBorder = lr === 0 || lr === 6 || lc === 0 || lc === 6;
        const isCenter = lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4;
        cells.push(isBorder || isCenter);
      } else {
        const idx = (r * size + c) % Math.max(1, payload.length);
        const code = payload.charCodeAt(idx);
        cells.push(((code + r * 3 + c * 5) % 2) === 0);
      }
    }
  }

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      className="w-24 h-24 shrink-0 border border-slate-200 bg-white p-1.5 rounded-lg"
      role="img"
      aria-label="رمز الاستجابة السريعة لفاتورة زاتكا"
    >
      {cells.map((filled, i) =>
        filled ? (
          <rect
            key={i}
            x={i % size}
            y={Math.floor(i / size)}
            width={1}
            height={1}
            fill="#0f172a"
          />
        ) : null
      )}
    </svg>
  );
}

export function SalesAgentView({
  snapshot,
  selectedConversationId,
  userRole = 'owner',
  prefillPrompt,
  onCreateConversation,
  onSendMessage,
  onIssueDirectInvoice,
  onSimulatePay,
  onExportPdf,
}: SalesAgentViewProps) {
  const canSell = userRole === 'owner' || userRole === 'sales_rep';
  const { conversations, messages, invoices, payments, items, organization } =
    snapshot;

  const [activeConvId, setActiveConvId] = useState<string>(
    selectedConversationId &&
      conversations.some((c) => c.id === selectedConversationId)
      ? selectedConversationId
      : conversations[0]?.id || ''
  );

  const [draftText, setDraftText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const voice = useVoiceToText({
    lang: 'ar-SA',
    onFinalTranscript: (transcript) => {
      setDraftText((prev) => mergeVoiceTranscript(prev, transcript));
    },
  });

  // New conversation form
  const [showNewConv, setShowNewConv] = useState(false);
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newCustomerPhone, setNewCustomerPhone] = useState('+9665');

  // Direct guarded quote-to-invoice panel
  const [showDirectQuote, setShowDirectQuote] = useState(false);
  const [quoteItemId, setQuoteItemId] = useState(items[0]?.id || '');
  const [quoteQty, setQuoteQty] = useState('5');
  const [quoteUnitPrice, setQuoteUnitPrice] = useState(
    items[0] ? String(items[0].sellingPrice) : ''
  );
  const [quoteCurrency, setQuoteCurrency] = useState<SupportedCurrency>(
    organization.currency || 'SAR'
  );
  const [quoteExchangeRate, setQuoteExchangeRate] = useState<number>(() =>
    normalizeExchangeRate(
      organization.currency || 'SAR',
      undefined,
      organization.exchangeRates ?? DEFAULT_EXCHANGE_RATES
    )
  );
  const [quoteMethod, setQuoteMethod] = useState<PaymentMethod>('payment_link');
  const [quoteError, setQuoteError] = useState<string | null>(null);

  // Quick standalone FX calculator toggle
  const [showQuickFxCalc, setShowQuickFxCalc] = useState(false);
  const [quickFxCurrency, setQuickFxCurrency] = useState<SupportedCurrency>('USD');
  const [quickFxRate, setQuickFxRate] = useState<number>(() =>
    normalizeExchangeRate(
      'USD',
      undefined,
      organization.exchangeRates ?? DEFAULT_EXCHANGE_RATES
    )
  );

  // Payment method selection per payment card when simulating payment
  const [payMethods, setPayMethods] = useState<Record<string, PaymentMethod>>({});
  const [busyPaymentId, setBusyPaymentId] = useState<string | null>(null);

  // Printable ZATCA tax invoice preview modal
  const [previewInvoiceId, setPreviewInvoiceId] = useState<string | null>(null);

  useEffect(() => {
    const orgCur = organization.currency || 'SAR';
    setQuoteCurrency(orgCur);
    setQuoteExchangeRate(
      normalizeExchangeRate(
        orgCur,
        undefined,
        organization.exchangeRates ?? DEFAULT_EXCHANGE_RATES
      )
    );
    setQuickFxRate(
      normalizeExchangeRate(
        quickFxCurrency,
        undefined,
        organization.exchangeRates ?? DEFAULT_EXCHANGE_RATES
      )
    );
  }, [organization.id, organization.currency, organization.exchangeRates]);

  useEffect(() => {
    if (prefillPrompt) {
      setDraftText(
        `أهلاً، أرغب بطلب كمية 15 وحدة من "${prefillPrompt.itemName}" ضمن عرض التصفية الترويجي بسعر قريب من ${prefillPrompt.promoFloor} ر.س، كم السعر المعتمد؟`
      );
    }
  }, [prefillPrompt?.nonce]);

  useEffect(() => {
    if (
      selectedConversationId &&
      conversations.some((c) => c.id === selectedConversationId)
    ) {
      setActiveConvId(selectedConversationId);
    } else if (
      !conversations.some((c) => c.id === activeConvId) &&
      conversations[0]
    ) {
      setActiveConvId(conversations[0].id);
    }
  }, [selectedConversationId, snapshot.conversations]);

  useEffect(() => {
    if (items[0] && !items.some((i) => i.id === quoteItemId)) {
      setQuoteItemId(items[0].id);
      const converted = convertFromSar(
        items[0].sellingPrice,
        quoteCurrency,
        quoteExchangeRate,
        organization.exchangeRates
      );
      setQuoteUnitPrice(String(converted));
    }
  }, [snapshot.items]);

  const activeConv =
    conversations.find((c) => c.id === activeConvId) || conversations[0];
  const threadMessages = activeConv
    ? messages
        .filter((m) => m.conversationId === activeConv.id)
        .sort((a, b) => a.timestamp.localeCompare(b.timestamp))
    : [];

  const selectedQuoteItem = items.find((i) => i.id === quoteItemId) || items[0];
  const strictFloorForSelected = selectedQuoteItem
    ? computeStrictMinUnitPrice(selectedQuoteItem, organization.maxDiscountPct)
    : 0;
  const parsedQuoteQty = Math.max(1, Number(quoteQty) || 1);
  const activeTierQuote = selectedQuoteItem
    ? computeTieredVolumeQuote(
        selectedQuoteItem,
        parsedQuoteQty,
        organization.maxDiscountPct
      )
    : null;

  const previewInvoice = previewInvoiceId
    ? invoices.find((i) => i.id === previewInvoiceId)
    : undefined;
  const previewInvoiceLines = previewInvoice
    ? snapshot.invoiceItems.filter((ii) => ii.invoiceId === previewInvoice.id)
    : [];
  const previewZatcaPayload = previewInvoice
    ? encodeZatcaTlvBase64({
        sellerName: organization.name,
        vatNumber: organization.vatNumber,
        timestamp:
          previewInvoice.createdAt || `${previewInvoice.issueDate}T12:00:00Z`,
        totalWithVat: previewInvoice.totalAmount ?? 0,
        vatAmount: previewInvoice.vatAmount ?? 0,
      })
    : '';

  const handleSend = async (textToSend: string) => {
    if (!activeConv || !textToSend.trim()) return;
    setChatError(null);
    setIsSending(true);
    try {
      await onSendMessage(activeConv.id, textToSend.trim());
      setDraftText('');
    } catch (err) {
      setChatError((err as Error).message);
    } finally {
      setIsSending(false);
    }
  };

  const handleCreateConv = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCustomerName.trim()) return;
    const id = await onCreateConversation(
      newCustomerName.trim(),
      newCustomerPhone.trim()
    );
    if (id) {
      setActiveConvId(id);
    }
    setNewCustomerName('');
    setNewCustomerPhone('+9665');
    setShowNewConv(false);
  };

  const handleDirectInvoiceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConv || !selectedQuoteItem) return;
    setQuoteError(null);
    setIsSending(true);
    try {
      await onIssueDirectInvoice(activeConv.id, {
        itemId: selectedQuoteItem.id,
        quantity: Number(quoteQty),
        unitPrice: Number(quoteUnitPrice),
        paymentMethod: quoteMethod,
        currency: quoteCurrency,
        exchangeRateToSar: quoteExchangeRate,
      });
      setShowDirectQuote(false);
    } catch (err) {
      setQuoteError((err as Error).message);
    } finally {
      setIsSending(false);
    }
  };

  const handlePayClick = async (paymentId: string, defaultMethod: PaymentMethod) => {
    setBusyPaymentId(paymentId);
    try {
      const chosen = payMethods[paymentId] || defaultMethod;
      await onSimulatePay(paymentId, chosen);
    } finally {
      setBusyPaymentId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            وكيل المبيعات والفوترة عبر واتساب
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            تفاوض طبيعي باللهجة السعودية مع التزام صارم بسقف الخصم ({organization.maxDiscountPct}%) وحدود أسعار الأصناف.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setShowQuickFxCalc((v) => !v)}
            className={`px-3.5 py-2 text-xs lg:text-sm font-medium border rounded-lg inline-flex items-center gap-2 transition-colors ${
              showQuickFxCalc
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300'
                : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
            }`}
          >
            <Calculator className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            <span>حاسبة الصرف (SAR/USD/EUR)</span>
          </button>
          <ExportPdfButton
            label="تصدير PDF"
            getSpec={() => buildSalesSummaryPdfReport(snapshot)}
            onExportPdf={onExportPdf}
            className="lg:text-sm"
          />
          <button
            type="button"
            disabled={!canSell}
            onClick={() => setShowNewConv((v) => !v)}
            className="px-3.5 py-2 text-xs lg:text-sm font-medium text-slate-800 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-50 rounded-lg inline-flex items-center gap-2"
          >
            <UserPlus className="w-4 h-4" />
            <span>محادثة عميل جديدة</span>
          </button>
        </div>
      </div>

      {showQuickFxCalc && (
        <ExchangeRateCalculator
          mode="standalone"
          currency={quickFxCurrency}
          onCurrencyChange={setQuickFxCurrency}
          exchangeRateToSar={quickFxRate}
          onExchangeRateChange={setQuickFxRate}
          referenceRates={organization.exchangeRates}
        />
      )}

      {!canSell && (
        <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
          وضع العرض فقط: دور المحاسب يتيح مراجعة محادثات وفواتير المبيعات دون التفاوض أو إصدار روابط دفع جديدة (متاح للمالك أو مندوب المبيعات).
        </div>
      )}

      {showNewConv && canSell && (
        <form
          onSubmit={handleCreateConv}
          className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row items-end gap-3"
        >
          <div className="w-full sm:flex-1">
            <label
              htmlFor="new-customer-name"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              اسم العميل
            </label>
            <input
              id="new-customer-name"
              type="text"
              required
              value={newCustomerName}
              onChange={(e) => setNewCustomerName(e.target.value)}
              placeholder="مثال: مقهى الواحة"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>
          <div className="w-full sm:w-52">
            <label
              htmlFor="new-customer-phone"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              رقم الجوال
            </label>
            <input
              id="new-customer-phone"
              type="text"
              dir="ltr"
              value={newCustomerPhone}
              onChange={(e) => setNewCustomerPhone(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>
          <button
            type="submit"
            className="w-full sm:w-auto px-4 py-2 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
          >
            بدء المحادثة
          </button>
        </form>
      )}

      {/* Main Chat Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Conversations Sidebar */}
        <section className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              المحادثات النشطة ({conversations.length})
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">واتساب للأعمال</span>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {conversations.map((conv) => {
              const isSelected = activeConv?.id === conv.id;
              const hasUnpaidInvoice = invoices.some(
                (inv) =>
                  inv.partyId === conv.partyId &&
                  inv.status === 'awaiting_payment'
              );
              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => setActiveConvId(conv.id)}
                  className={`w-full text-right p-4 transition-colors block ${
                    isSelected
                      ? 'bg-emerald-50/70 dark:bg-emerald-950/30'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {conv.partyName}
                    </span>
                    <span
                      className={`text-xs font-medium whitespace-nowrap ${
                        conv.status === 'handover'
                          ? 'text-amber-700 dark:text-amber-400'
                          : hasUnpaidInvoice
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {conv.status === 'handover'
                        ? 'تحويل لمشرف'
                        : hasUnpaidInvoice
                        ? 'فاتورة بانتظار السداد'
                        : 'الوكيل نشط'}
                    </span>
                  </div>
                  <div
                    dir="ltr"
                    className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-1 text-right"
                  >
                    {conv.partyPhone}
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Chat Thread & Invoice Card */}
        <section className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col min-h-[540px]">
          {!activeConv ? (
            <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              اختر محادثة أو أنشئ محادثة عميل جديدة للبدء.
            </div>
          ) : (
            <>
              {/* Chat Header */}
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    {activeConv.partyName}
                  </h3>
                  <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
                    <span dir="ltr" className="font-mono">
                      {activeConv.partyPhone}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>حد الخصم الأقصى: {organization.maxDiscountPct}%</span>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={!canSell}
                  onClick={() => {
                    setQuoteError(null);
                    setShowDirectQuote((v) => !v);
                  }}
                  className="px-3 py-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 rounded-lg inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إصدار فاتورة ورابط دفع</span>
                </button>
              </div>

              {/* Direct Guarded Invoice Builder Drawer */}
              {showDirectQuote && selectedQuoteItem && canSell && (() => {
                const parsedUnitPrice = Number(quoteUnitPrice) || 0;
                const unitPriceSar = convertToSar(
                  parsedUnitPrice,
                  quoteCurrency,
                  quoteExchangeRate,
                  organization.exchangeRates
                );
                const strictFloorInQuoteCurrency = convertFromSar(
                  strictFloorForSelected,
                  quoteCurrency,
                  quoteExchangeRate,
                  organization.exchangeRates
                );
                const previewSubtotal = round2(parsedQuoteQty * parsedUnitPrice);
                const previewVat = round2(previewSubtotal * organization.vatRate);
                const previewTotal = round2(previewSubtotal + previewVat);
                const previewTotalSar = convertToSar(
                  previewTotal,
                  quoteCurrency,
                  quoteExchangeRate,
                  organization.exchangeRates
                );
                const belowFloor =
                  parsedUnitPrice > 0 && unitPriceSar + 0.01 < strictFloorForSelected;

                return (
                  <form
                    onSubmit={handleDirectInvoiceSubmit}
                    className="p-4 bg-slate-50 border-b border-slate-200 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900">
                        إصدار فاتورة مبيعات مباشرة (شرائح الكمية + تعدد العملات + الحد الأدنى)
                      </span>
                      <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {activeTierQuote && (
                          <span className="text-emerald-700 font-medium">
                            {activeTierQuote.tierLabel}
                          </span>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>
                          الحد الأدنى الصارم: {formatSar(strictFloorForSelected)}
                          {quoteCurrency !== 'SAR'
                            ? ` (≈ ${formatCurrency(strictFloorInQuoteCurrency, quoteCurrency)})`
                            : ''}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                      <div className="sm:col-span-2">
                        <label
                          htmlFor="quote-item"
                          className="block text-xs text-slate-600 mb-1"
                        >
                          الصنف
                        </label>
                        <select
                          id="quote-item"
                          value={selectedQuoteItem.id}
                          onChange={(e) => {
                            const nextItem = items.find(
                              (i) => i.id === e.target.value
                            );
                            setQuoteItemId(e.target.value);
                            if (nextItem) {
                              const tier = computeTieredVolumeQuote(
                                nextItem,
                                parsedQuoteQty,
                                organization.maxDiscountPct
                              );
                              const converted = convertFromSar(
                                tier.unitPrice,
                                quoteCurrency,
                                quoteExchangeRate,
                                organization.exchangeRates
                              );
                              setQuoteUnitPrice(String(converted));
                            }
                          }}
                          className="w-full px-2.5 py-2 text-xs border border-slate-200 bg-white rounded-lg"
                        >
                          {items.map((it) => (
                            <option key={it.id} value={it.id}>
                              {it.name} (متاح {it.stockQty})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label
                          htmlFor="quote-qty"
                          className="block text-xs text-slate-600 mb-1"
                        >
                          الكمية
                        </label>
                        <input
                          id="quote-qty"
                          type="number"
                          min="1"
                          value={quoteQty}
                          onChange={(e) => {
                            const nextQtyStr = e.target.value;
                            setQuoteQty(nextQtyStr);
                            const nextQtyNum = Math.max(1, Number(nextQtyStr) || 1);
                            if (selectedQuoteItem) {
                              const tier = computeTieredVolumeQuote(
                                selectedQuoteItem,
                                nextQtyNum,
                                organization.maxDiscountPct
                              );
                              const converted = convertFromSar(
                                tier.unitPrice,
                                quoteCurrency,
                                quoteExchangeRate,
                                organization.exchangeRates
                              );
                              setQuoteUnitPrice(String(converted));
                            }
                          }}
                          className="w-full px-2.5 py-2 text-xs font-mono border border-slate-200 bg-white rounded-lg"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="quote-price"
                          className="block text-xs text-slate-600 mb-1"
                        >
                          سعر الوحدة ({getCurrencyShortSymbol(quoteCurrency)})
                        </label>
                        <input
                          id="quote-price"
                          type="number"
                          step="0.01"
                          value={quoteUnitPrice}
                          onChange={(e) => setQuoteUnitPrice(e.target.value)}
                          className="w-full px-2.5 py-2 text-xs font-mono border border-slate-200 bg-white rounded-lg"
                        />
                      </div>
                    </div>

                    <ExchangeRateCalculator
                      mode="invoice"
                      currency={quoteCurrency}
                      onCurrencyChange={setQuoteCurrency}
                      exchangeRateToSar={quoteExchangeRate}
                      onExchangeRateChange={setQuoteExchangeRate}
                      referenceRates={organization.exchangeRates}
                      amountInCurrency={parsedUnitPrice}
                      onAmountInCurrencyChange={(nextUnit) =>
                        setQuoteUnitPrice(String(nextUnit))
                      }
                      amountLabel={`سعر الوحدة (${getCurrencyShortSymbol(quoteCurrency)})`}
                      compact
                    />

                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-white rounded-lg border border-slate-200 text-xs tabular-nums">
                      <span className="text-slate-600">
                        المعاينة: صافي{' '}
                        <strong className="text-slate-900">
                          {formatCurrency(previewSubtotal, quoteCurrency)}
                        </strong>{' '}
                        + ضريبة 15%{' '}
                        <strong className="text-slate-900">
                          {formatCurrency(previewVat, quoteCurrency)}
                        </strong>
                      </span>
                      <span className="font-bold text-emerald-800">
                        الإجمالي:{' '}
                        {formatAmountWithSarEquivalent(
                          previewTotal,
                          quoteCurrency,
                          previewTotalSar
                        )}
                      </span>
                    </div>

                    {belowFloor && (
                      <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                        تنبيه ضوابط التسعير: سعر الوحدة المعادل ({formatSar(unitPriceSar)}) أقل من الحد الأدنى الصارم ({formatSar(strictFloorForSelected)}). سيرفض الخادم الخصم التزاماً بسقف المنشأة.
                      </div>
                    )}

                    {quoteError && (
                      <div
                        role="alert"
                        className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800"
                      >
                        {quoteError}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <label htmlFor="quote-method" className="text-xs text-slate-600">
                          وسيلة الدفع:
                        </label>
                        <select
                          id="quote-method"
                          value={quoteMethod}
                          onChange={(e) =>
                            setQuoteMethod(e.target.value as PaymentMethod)
                          }
                          className="px-2.5 py-1.5 text-xs border border-slate-200 bg-white rounded-lg"
                        >
                          <option value="payment_link">رابط دفع إلكتروني</option>
                          <option value="mada">مدى</option>
                          <option value="apple_pay">Apple Pay</option>
                          <option value="tabby">تابي</option>
                          <option value="tamara">تمارا</option>
                        </select>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setShowDirectQuote(false)}
                          className="px-3 py-1.5 text-xs text-slate-700 bg-white border border-slate-200 rounded-lg"
                        >
                          إلغاء
                        </button>
                        <button
                          type="submit"
                          disabled={isSending}
                          className="px-3.5 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                        >
                          إصدار وإرسال بالمحادثة
                        </button>
                      </div>
                    </div>
                  </form>
                );
              })()}

              {/* Messages Stream */}
              <div className="flex-1 p-5 space-y-4 overflow-y-auto max-h-[420px] bg-slate-50/60 dark:bg-slate-950/60">
                {threadMessages.length === 0 ? (
                  <div className="text-center py-10 text-xs text-slate-500 dark:text-slate-400">
                    لا توجد رسائل بعد. ابدأ بكتابة استفسار العميل أدناه لاختبار وكيل المبيعات.
                  </div>
                ) : (
                  threadMessages.map((msg) => {
                    const isCustomer = msg.sender === 'customer';
                    const linkedInvoice = msg.linkedInvoiceId
                      ? invoices.find((i) => i.id === msg.linkedInvoiceId)
                      : undefined;
                    const linkedPayment = msg.linkedPaymentId
                      ? payments.find((p) => p.id === msg.linkedPaymentId)
                      : undefined;

                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${
                          isCustomer ? 'items-start' : 'items-end'
                        }`}
                      >
                        <div
                          className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed ${
                            isCustomer
                              ? 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                              : 'bg-emerald-800 text-white'
                          }`}
                        >
                          <div className="text-[11px] opacity-75 mb-1">
                            {isCustomer ? activeConv.partyName : 'وكيل مدار للمبيعات'}
                          </div>
                          <p className="whitespace-pre-line">{msg.text}</p>

                          {msg.guardrailNote && (
                            <div className="mt-2 pt-2 border-t border-white/15 text-[11px] text-emerald-100 flex items-center gap-1.5">
                              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                              <span>{msg.guardrailNote}</span>
                            </div>
                          )}
                        </div>

                        {/* Embedded Invoice & Payment Link Card */}
                        {linkedInvoice && (
                          <div className="mt-2 w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-4 space-y-3">
                            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                                <FileCheck2 className="w-4 h-4 text-emerald-700" />
                                <span>فاتورة مبيعات {linkedInvoice.invoiceNumber}</span>
                              </div>
                              <span
                                className={`text-xs font-semibold ${
                                  linkedInvoice.status === 'paid'
                                    ? 'text-emerald-700'
                                    : 'text-amber-700'
                                }`}
                              >
                                {getInvoiceStatusLabel(linkedInvoice.status)}
                              </span>
                            </div>

                            <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
                              <span>الإجمالي شامل الضريبة (15%)</span>
                              <div className="text-left">
                                <span className="text-base font-bold text-slate-900 tabular-nums whitespace-nowrap block">
                                  {formatCurrency(
                                    linkedInvoice.originalTotalAmount ??
                                      linkedInvoice.totalAmount,
                                    linkedInvoice.currency || 'SAR'
                                  )}
                                </span>
                                {linkedInvoice.currency &&
                                  linkedInvoice.currency !== 'SAR' && (
                                    <span className="text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                                      المعادل المحاسبي: {formatSar(linkedInvoice.totalAmount)} (سعر الصرف{' '}
                                      {linkedInvoice.exchangeRateToSar})
                                    </span>
                                  )}
                              </div>
                            </div>

                            {linkedInvoice.paymentLinkUrl && (
                              <div
                                dir="ltr"
                                className="text-[11px] font-mono text-slate-500 bg-slate-50 px-2.5 py-1.5 rounded border border-slate-200 truncate"
                              >
                                {linkedInvoice.paymentLinkUrl}
                              </div>
                            )}

                            <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100">
                              <button
                                type="button"
                                onClick={() => setPreviewInvoiceId(linkedInvoice.id)}
                                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-lg inline-flex items-center gap-1.5"
                              >
                                <QrCode className="w-3.5 h-3.5 text-emerald-700" />
                                <span>معاينة الفاتورة الضريبية</span>
                              </button>
                            </div>

                            {linkedPayment &&
                              linkedInvoice.status === 'awaiting_payment' && (
                                <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
                                  <select
                                    aria-label="اختيار وسيلة الدفع لمحاكاة السداد"
                                    disabled={!canSell}
                                    value={
                                      payMethods[linkedPayment.id] ||
                                      linkedPayment.method
                                    }
                                    onChange={(e) =>
                                      setPayMethods((prev) => ({
                                        ...prev,
                                        [linkedPayment.id]: e.target
                                          .value as PaymentMethod,
                                      }))
                                    }
                                    className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white disabled:opacity-50"
                                  >
                                    <option value="payment_link">رابط دفع</option>
                                    <option value="mada">مدى</option>
                                    <option value="apple_pay">Apple Pay</option>
                                    <option value="tabby">تابي</option>
                                    <option value="tamara">تمارا</option>
                                  </select>
                                  <button
                                    type="button"
                                    disabled={busyPaymentId === linkedPayment.id || !canSell}
                                    onClick={() =>
                                      handlePayClick(
                                        linkedPayment.id,
                                        linkedPayment.method
                                      )
                                    }
                                    className="px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg inline-flex items-center gap-1.5"
                                  >
                                    <CreditCard className="w-3.5 h-3.5" />
                                    <span>
                                      {busyPaymentId === linkedPayment.id
                                        ? 'جارٍ التأكيد...'
                                        : 'محاكاة سداد الرابط'}
                                    </span>
                                  </button>
                                </div>
                              )}

                            {linkedPayment && linkedInvoice.status === 'paid' && (
                              <div className="pt-1 flex items-center justify-between text-xs text-emerald-700 font-medium">
                                <span className="inline-flex items-center gap-1">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>
                                    تم السداد عبر{' '}
                                    {getPaymentMethodLabel(linkedPayment.method)}
                                  </span>
                                </span>
                                <span className="tabular-nums whitespace-nowrap text-slate-500">
                                  الصافي المتوقع: {formatSar(linkedPayment.netExpected)}
                                </span>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              {/* Quick Customer Simulation Prompts & Input */}
              <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    رسائل اختبار سريعة (كعميل):
                  </span>
                  <button
                    type="button"
                    disabled={isSending || !canSell}
                    onClick={() =>
                      handleSend(
                        'ممكن تعطيني خصم 25% على 10 أكياس قهوة إثيوبية؟'
                      )
                    }
                    className="px-2.5 py-1 text-xs bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 text-slate-700 dark:text-slate-200 rounded-md transition-colors"
                  >
                    طلب خصم 25% (اختبار الضوابط)
                  </button>
                  <button
                    type="button"
                    disabled={isSending || !canSell}
                    onClick={() =>
                      handleSend(
                        'تمام موافق على السعر المسموح لعدد 10 أكياس قهوة إثيوبية، اعتمد الطلب وأصدر لي الفاتورة ورابط السداد.'
                      )
                    }
                    className="px-2.5 py-1 text-xs bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 text-slate-700 dark:text-slate-200 rounded-md transition-colors"
                  >
                    موافقة وإصدار فاتورة
                  </button>
                </div>

                {voice.isListening && (
                  <div
                    role="status"
                    className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-300"
                  >
                    جارٍ الاستماع (العربية)...{' '}
                    {voice.interimText || 'تحدث الآن لإملاء رسالة العميل'}
                  </div>
                )}

                {voice.voiceError && (
                  <div
                    role="alert"
                    className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-300"
                  >
                    {voice.voiceError}
                  </div>
                )}

                {chatError && (
                  <div
                    role="alert"
                    className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-300"
                  >
                    {chatError}
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSend(draftText);
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    disabled={!canSell}
                    aria-label="رسالة العميل عبر واتساب"
                    value={draftText}
                    onChange={(e) => setDraftText(e.target.value)}
                    placeholder="اكتب رسالة العميل أو اضغط على الميكروفون للإملاء الصوتي..."
                    className="flex-1 px-3.5 py-2.5 text-sm border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 disabled:bg-slate-50 dark:disabled:bg-slate-800/50"
                  />
                  <button
                    type="button"
                    disabled={!canSell}
                    data-testid="sales-voice-btn"
                    onClick={voice.toggleListening}
                    aria-pressed={voice.isListening}
                    aria-label={
                      voice.isListening
                        ? 'إيقاف الإملاء الصوتي'
                        : 'إملاء صوتي لرسالة العميل'
                    }
                    className={`px-3 py-2.5 text-xs font-medium border rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 transition-colors ${
                      voice.isListening
                        ? 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 border-red-300 dark:border-red-700'
                        : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                    }`}
                  >
                    {voice.isListening ? (
                      <>
                        <MicOff className="w-4 h-4" />
                        <span className="hidden sm:inline">إيقاف</span>
                      </>
                    ) : (
                      <>
                        <Mic className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                        <span className="hidden sm:inline">إملاء صوتي</span>
                      </>
                    )}
                  </button>
                  <button
                    type="submit"
                    disabled={isSending || !draftText.trim() || !canSell}
                    className="px-4 py-2.5 text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Send className="w-4 h-4" />
                    <span>{isSending ? 'يرد...' : 'إرسال'}</span>
                  </button>
                </form>
              </div>
            </>
          )}
        </section>
      </div>

      {/* Printable ZATCA Tax Invoice Preview Modal */}
      {previewInvoice && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="tax-invoice-modal-title"
          data-pdf-print-area="true"
          className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 print:static print:bg-white print:p-0"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto shadow-lg">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h3
                  id="tax-invoice-modal-title"
                  className="text-base font-bold text-slate-900"
                >
                  فاتورة ضريبية مبسطة (متوافقة مع ZATCA)
                </h3>
                <p className="text-xs text-slate-500 font-mono mt-0.5">
                  {previewInvoice.invoiceNumber} · {previewInvoice.issueDate}
                </p>
              </div>
              <button
                type="button"
                aria-label="إغلاق معاينة الفاتورة"
                onClick={() => setPreviewInvoiceId(null)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-5 text-xs lg:text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 p-4 rounded-lg border border-slate-200/80">
                <div className="space-y-1">
                  <div className="text-xs text-slate-500">المُصدر (البائع)</div>
                  <div className="font-semibold text-slate-900">
                    {organization.name}
                  </div>
                  <div className="text-xs text-slate-600">
                    الرقم الضريبي:{' '}
                    <span dir="ltr" className="font-mono">
                      {organization.vatNumber}
                    </span>
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="text-xs text-slate-500">العميل</div>
                  <div className="font-semibold text-slate-900">
                    {previewInvoice.partyName}
                  </div>
                  <div className="text-xs text-slate-600">
                    الحالة: {getInvoiceStatusLabel(previewInvoice.status)}
                  </div>
                </div>
              </div>

              {(() => {
                const invCurrency = previewInvoice.currency || 'SAR';
                const invSubtotal =
                  previewInvoice.originalSubtotal ?? previewInvoice.subtotal;
                const invVat =
                  previewInvoice.originalVatAmount ?? previewInvoice.vatAmount;
                const invTotal =
                  previewInvoice.originalTotalAmount ?? previewInvoice.totalAmount;

                return (
                  <>
                    <div className="overflow-x-auto">
                      <table className="w-full text-right border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                            <th className="py-2 pl-3">الصنف</th>
                            <th className="py-2 px-3">الكمية</th>
                            <th className="py-2 px-3">سعر الوحدة</th>
                            <th className="py-2 pr-3">المجموع</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-xs">
                          {previewInvoiceLines.map((line) => (
                            <tr key={line.id}>
                              <td className="py-2.5 pl-3 font-medium text-slate-900">
                                {line.description}
                              </td>
                              <td className="py-2.5 px-3 tabular-nums whitespace-nowrap">
                                {formatNumber(line.quantity)}
                              </td>
                              <td className="py-2.5 px-3 tabular-nums whitespace-nowrap">
                                {formatCurrency(
                                  line.originalUnitPrice ?? line.unitPrice,
                                  invCurrency
                                )}
                              </td>
                              <td className="py-2.5 pr-3 tabular-nums font-medium whitespace-nowrap">
                                {formatCurrency(
                                  line.originalLineTotal ?? line.lineTotal,
                                  invCurrency
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-3 border-t border-slate-200">
                      <div className="flex items-start gap-3">
                        <ZatcaQrMatrixSvg payload={previewZatcaPayload} />
                        <div className="space-y-1 max-w-xs">
                          <div className="text-xs font-semibold text-slate-900">
                            رمز الاستجابة السريعة (ZATCA TLV Base64)
                          </div>
                          <p
                            dir="ltr"
                            className="text-[10px] font-mono text-slate-500 break-all bg-slate-50 p-2 rounded border border-slate-200"
                          >
                            {previewZatcaPayload}
                          </p>
                        </div>
                      </div>

                      <div className="space-y-1.5 text-xs sm:text-left">
                        <div className="text-slate-600 tabular-nums whitespace-nowrap">
                          قبل الضريبة: {formatCurrency(invSubtotal, invCurrency)}
                        </div>
                        <div className="text-slate-600 tabular-nums whitespace-nowrap">
                          ضريبة القيمة المضافة (15%): {formatCurrency(invVat, invCurrency)}
                        </div>
                        <div className="text-base font-bold text-slate-900 tabular-nums whitespace-nowrap pt-1 border-t border-slate-100">
                          الإجمالي:{' '}
                          {formatAmountWithSarEquivalent(
                            invTotal,
                            invCurrency,
                            previewInvoice.totalAmount
                          )}
                        </div>
                        {invCurrency !== 'SAR' && (
                          <div className="text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                            سعر الصرف المعتمد: 1 {invCurrency} ={' '}
                            {previewInvoice.exchangeRateToSar ??
                              normalizeExchangeRate(invCurrency, undefined, organization.exchangeRates)}{' '}
                            ر.س
                          </div>
                        )}
                      </div>
                    </div>
                  </>
                );
              })()}
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2 print:hidden">
              <button
                type="button"
                onClick={() => setPreviewInvoiceId(null)}
                className="px-3.5 py-2 text-xs text-slate-700 bg-white border border-slate-200 rounded-lg"
              >
                إغلاق
              </button>
              <ExportPdfButton
                label="تصدير PDF"
                variant="primary"
                getSpec={() =>
                  buildTaxInvoicePdfReport(snapshot, previewInvoice.id)
                }
                onExportPdf={onExportPdf}
              />
              <button
                type="button"
                onClick={() => window.print()}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg inline-flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>طباعة</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
