import type {
  Alert,
  AnalyticsDepartmentOption,
  AnalyticsSupplierOption,
  AuditAnomalyFinding,
  BankReceiptMatchResult,
  BankTransaction,
  CashFlowAssumptions,
  CashFlowBaseline,
  CashFlowForecastResult,
  CashFlowMonthProjection,
  CashFlowScenarioPreset,
  CollectionQueueItem,
  CollectionStage,
  CsvColumnField,
  CsvColumnInspection,
  CsvColumnMapping,
  CsvDelimiter,
  DashboardKPIs,
  DeadStockCandidate,
  ExchangeRatesToSar,
  ExpenseBudgetBurnItem,
  ExpenseBudgetBurnStatus,
  ExpenseBudgetBurnSummary,
  ExpenseBudgetCategory,
  ExpenseBudgetMoMCategoryItem,
  ExpenseBudgetMoMComparison,
  ExpenseBudgetQoQCategoryItem,
  ExpenseBudgetQoQComparison,
  ExtractedBankReceiptPayload,
  ExtractedInvoicePayload,
  FinancialAuditReport,
  FinancingReadinessSummary,
  Invoice,
  InvoiceItem,
  Item,
  LedgerSnapshot,
  Organization,
  Party,
  Payment,
  PaymentMethod,
  PredictiveCashflowDayPoint,
  PredictiveCashflowGuardResult,
  QuarterlySupplierAnalysis,
  QuarterlySupplierShare,
  Reconciliation,
  ReportScheduleFrequency,
  ReportWeekday,
  StalePendingInvoiceSummary,
  SupplierPerformanceSummary,
  SupportedCurrency,
  UnitEconomicsRow,
  WhatsAppReportDispatch,
  WhatsAppReportSchedule,
  WhatsAppReportSections,
  YoYComparisonResult,
  YoYMetricDelta,
  YoYMonthPoint,
  ZatcaQrDecoded,
} from '../types/ledger';
import type { OrgErpState } from '../types/erp';

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function round4(value: number): number {
  return Math.round((value + Number.EPSILON) * 10000) / 10000;
}

export const SUPPORTED_CURRENCIES: SupportedCurrency[] = ['SAR', 'USD', 'EUR'];

export const DEFAULT_EXCHANGE_RATES: ExchangeRatesToSar = {
  SAR: 1,
  USD: 3.75,
  EUR: 4.05,
};

export function parseCurrencyCode(raw?: string | null): SupportedCurrency {
  const norm = (raw || '').trim().toUpperCase();
  if (!norm) return 'SAR';
  if (norm === 'USD' || norm === '$' || norm.includes('USD') || norm.includes('دولار')) {
    return 'USD';
  }
  if (norm === 'EUR' || norm === '€' || norm.includes('EUR') || norm.includes('يورو')) {
    return 'EUR';
  }
  return 'SAR';
}

export function normalizeExchangeRate(
  currency: SupportedCurrency,
  customRate?: number,
  orgRates?: Partial<ExchangeRatesToSar>
): number {
  if (currency === 'SAR') return 1;
  if (typeof customRate === 'number' && Number.isFinite(customRate) && customRate > 0) {
    return round4(customRate);
  }
  const orgRate = orgRates?.[currency];
  if (typeof orgRate === 'number' && Number.isFinite(orgRate) && orgRate > 0) {
    return round4(orgRate);
  }
  return DEFAULT_EXCHANGE_RATES[currency];
}

export function convertToSar(
  amount: number,
  currency: SupportedCurrency,
  rateToSar?: number,
  orgRates?: Partial<ExchangeRatesToSar>
): number {
  if (!Number.isFinite(amount)) return 0;
  const rate = normalizeExchangeRate(currency, rateToSar, orgRates);
  return round2(amount * rate);
}

export function convertFromSar(
  amountSar: number,
  targetCurrency: SupportedCurrency,
  rateToSar?: number,
  orgRates?: Partial<ExchangeRatesToSar>
): number {
  if (!Number.isFinite(amountSar)) return 0;
  const rate = normalizeExchangeRate(targetCurrency, rateToSar, orgRates);
  return round2(amountSar / rate);
}

export function convertBetweenCurrencies(
  amount: number,
  from: SupportedCurrency,
  to: SupportedCurrency,
  rates?: Partial<ExchangeRatesToSar>
): { convertedAmount: number; effectiveRate: number; amountInSar: number } {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const fromRate = normalizeExchangeRate(from, undefined, rates);
  const toRate = normalizeExchangeRate(to, undefined, rates);
  const amountInSar = round2(safeAmount * fromRate);
  const convertedAmount = round2(amountInSar / toRate);
  const effectiveRate = round4(fromRate / toRate);
  return { convertedAmount, effectiveRate, amountInSar };
}

export const GATEWAY_FEE_RATES: Record<
  PaymentMethod,
  { pct: number; fixedSar: number; labelAr: string }
> = {
  mada: { pct: 0.01, fixedSar: 0, labelAr: 'مدى' },
  apple_pay: { pct: 0.015, fixedSar: 0, labelAr: 'Apple Pay' },
  tabby: { pct: 0.065, fixedSar: 0, labelAr: 'تابي' },
  tamara: { pct: 0.06, fixedSar: 0, labelAr: 'تمارا' },
  payment_link: { pct: 0.022, fixedSar: 1, labelAr: 'رابط دفع' },
  bank_transfer: { pct: 0, fixedSar: 0, labelAr: 'تحويل بنكي' },
};

export function calculateGatewaySettlement(
  grossAmount: number,
  method: PaymentMethod,
  vatRate = 0.15
): { gatewayFee: number; feeVat: number; netExpected: number } {
  const rate = GATEWAY_FEE_RATES[method];
  const gatewayFee = round2(grossAmount * rate.pct + rate.fixedSar);
  const feeVat = round2(gatewayFee * vatRate);
  const netExpected = round2(grossAmount - gatewayFee - feeVat);
  return { gatewayFee, feeVat, netExpected };
}

export function computeStrictMinUnitPrice(
  item: Pick<Item, 'sellingPrice' | 'minAllowedPrice'>,
  orgMaxDiscountPct: number
): number {
  const clampedPct = Math.max(0, Math.min(100, orgMaxDiscountPct));
  const orgFloor = round2(item.sellingPrice * (1 - clampedPct / 100));
  return round2(Math.max(item.minAllowedPrice, orgFloor));
}

export interface SalesOfferValidationResult {
  allowed: boolean;
  strictFloorPrice: number;
  requestedUnitPrice: number;
  clampedUnitPrice: number;
  effectiveDiscountPct: number;
  reason?: string;
}

export function validateSalesOffer(
  item: Pick<Item, 'name' | 'sellingPrice' | 'minAllowedPrice' | 'stockQty'>,
  requestedUnitPrice: number,
  quantity: number,
  orgMaxDiscountPct: number
): SalesOfferValidationResult {
  const strictFloorPrice = computeStrictMinUnitPrice(item, orgMaxDiscountPct);
  if (quantity <= 0) {
    return {
      allowed: false,
      strictFloorPrice,
      requestedUnitPrice,
      clampedUnitPrice: item.sellingPrice,
      effectiveDiscountPct: 0,
      reason: 'الكمية المطلوبة يجب أن تكون أكبر من صفر.',
    };
  }
  if (quantity > item.stockQty) {
    return {
      allowed: false,
      strictFloorPrice,
      requestedUnitPrice,
      clampedUnitPrice: Math.max(requestedUnitPrice, strictFloorPrice),
      effectiveDiscountPct: 0,
      reason: `الكمية المطلوبة (${quantity}) تتجاوز المخزون المتاح (${item.stockQty}) لصنف ${item.name}.`,
    };
  }

  const normalizedPrice = round2(requestedUnitPrice);
  const discountPct =
    item.sellingPrice > 0
      ? round2(((item.sellingPrice - normalizedPrice) / item.sellingPrice) * 100)
      : 0;

  if (normalizedPrice < strictFloorPrice) {
    return {
      allowed: false,
      strictFloorPrice,
      requestedUnitPrice: normalizedPrice,
      clampedUnitPrice: strictFloorPrice,
      effectiveDiscountPct: discountPct,
      reason: `السعر المقترح (${normalizedPrice} ر.س) أقل من الحد الأدنى المعتمد (${strictFloorPrice} ر.س) لصنف ${item.name}.`,
    };
  }

  return {
    allowed: true,
    strictFloorPrice,
    requestedUnitPrice: normalizedPrice,
    clampedUnitPrice: normalizedPrice,
    effectiveDiscountPct: Math.max(0, discountPct),
  };
}

export function matchCatalogItemByDescription(
  description: string,
  catalogItems: Item[]
): Item | undefined {
  const norm = description.trim().toLowerCase();
  if (!norm) return undefined;

  const exact = catalogItems.find(
    (item) =>
      item.name.trim().toLowerCase() === norm ||
      item.sku.trim().toLowerCase() === norm
  );
  if (exact) return exact;

  // Token overlap matching for Arabic item descriptions
  const tokens = norm
    .split(/\s+/)
    .filter((t) => t.length >= 3);

  let bestItem: Item | undefined;
  let bestScore = 0;

  for (const item of catalogItems) {
    const itemText = `${item.name} ${item.sku}`.toLowerCase();
    if (itemText.includes(norm) || norm.includes(item.name.toLowerCase())) {
      return item;
    }
    let score = 0;
    for (const token of tokens) {
      if (itemText.includes(token)) {
        score += 1;
      }
    }
    if (score > bestScore && score >= Math.min(2, tokens.length)) {
      bestScore = score;
      bestItem = item;
    }
  }

  return bestItem;
}

export interface PurchaseVarianceEvaluation {
  evaluatedItems: Omit<InvoiceItem, 'id' | 'invoiceId' | 'orgId'>[];
  hasVariance: boolean;
  needsHumanReview: boolean;
  reviewReasons: string[];
  totalPriceImpactSar: number;
}

export function evaluatePurchaseVariance(
  extracted: ExtractedInvoicePayload,
  catalogItems: Item[],
  vatRate = 0.15
): PurchaseVarianceEvaluation {
  const reviewReasons: string[] = [];
  let hasVariance = false;
  let needsHumanReview = false;
  let totalPriceImpactSar = 0;

  if (!extracted.supplierName || extracted.supplierName.trim() === '') {
    needsHumanReview = true;
    reviewReasons.push('اسم المورد غير واضح أو مفقود في الفاتورة.');
  }
  if (!extracted.invoiceNumber || extracted.invoiceNumber.trim() === '') {
    needsHumanReview = true;
    reviewReasons.push('رقم الفاتورة غير مقروء ويتطلب مراجعة يدوية.');
  }

  const evaluatedItems: Omit<InvoiceItem, 'id' | 'invoiceId' | 'orgId'>[] = [];

  for (const rawLine of extracted.lineItems) {
    const matched = matchCatalogItemByDescription(
      rawLine.description,
      catalogItems
    );

    const hasUnclearNumber =
      rawLine.quantity === null ||
      rawLine.unitPrice === null ||
      rawLine.lineTotal === null ||
      Boolean(rawLine.unclearField);

    if (hasUnclearNumber) {
      needsHumanReview = true;
      const missingParts: string[] = [];
      if (rawLine.quantity === null) missingParts.push('الكمية');
      if (rawLine.unitPrice === null) missingParts.push('سعر الوحدة');
      if (rawLine.lineTotal === null) missingParts.push('الإجمالي');
      const detail =
        rawLine.unclearField ||
        `حقل غير واضح (${missingParts.join('، ')}) في الصنف "${rawLine.description}"`;
      reviewReasons.push(detail);
    }

    let priceVariancePct: number | undefined;
    let qtyVariancePct: number | undefined;

    if (matched && rawLine.unitPrice !== null && matched.lastPurchaseCost > 0) {
      const diff = rawLine.unitPrice - matched.lastPurchaseCost;
      priceVariancePct = round2((diff / matched.lastPurchaseCost) * 100);
      if (priceVariancePct > 3) {
        hasVariance = true;
        const qty = rawLine.quantity ?? 1;
        totalPriceImpactSar = round2(totalPriceImpactSar + diff * qty);
        reviewReasons.push(
          `ارتفاع سعر "${rawLine.description}" بنسبة ${priceVariancePct}% (${rawLine.unitPrice} بدلاً من ${matched.lastPurchaseCost} ر.س).`
        );
      }
    }

    if (
      matched &&
      matched.lastPurchaseQty &&
      rawLine.quantity !== null &&
      matched.lastPurchaseQty > 0
    ) {
      const qDiffPct = round2(
        ((rawLine.quantity - matched.lastPurchaseQty) / matched.lastPurchaseQty) * 100
      );
      if (Math.abs(qDiffPct) >= 25) {
        qtyVariancePct = qDiffPct;
        hasVariance = true;
        reviewReasons.push(
          `اختلاف كمية "${rawLine.description}" (${rawLine.quantity} مقابل المعتاد ${matched.lastPurchaseQty}).`
        );
      }
    }

    if (
      rawLine.quantity !== null &&
      rawLine.unitPrice !== null &&
      rawLine.lineTotal !== null
    ) {
      const expectedLine = round2(rawLine.quantity * rawLine.unitPrice);
      if (Math.abs(expectedLine - rawLine.lineTotal) > 0.5) {
        needsHumanReview = true;
        reviewReasons.push(
          `عدم تطابق مجموع السطر "${rawLine.description}" (${rawLine.lineTotal} ر.س مقابل ${expectedLine} ر.س).`
        );
      }
    }

    evaluatedItems.push({
      itemId: matched?.id,
      description: rawLine.description,
      quantity: rawLine.quantity,
      unitPrice: rawLine.unitPrice,
      previousUnitPrice: matched?.lastPurchaseCost,
      previousQty: matched?.lastPurchaseQty,
      priceVariancePct,
      qtyVariancePct,
      lineTotal: rawLine.lineTotal,
      unclearField: rawLine.unclearField,
    });
  }

  // Verify header totals if all numbers exist
  if (
    extracted.subtotal !== null &&
    extracted.vatAmount !== null &&
    extracted.totalAmount !== null
  ) {
    const expectedTotal = round2(extracted.subtotal + extracted.vatAmount);
    if (Math.abs(expectedTotal - extracted.totalAmount) > 1.0) {
      needsHumanReview = true;
      reviewReasons.push(
        `إجمالي الفاتورة (${extracted.totalAmount} ر.س) لا يطابق المجموع الفرعي والضريبة (${expectedTotal} ر.س).`
      );
    }
    const expectedVat = round2(extracted.subtotal * vatRate);
    if (Math.abs(expectedVat - extracted.vatAmount) > 1.5) {
      needsHumanReview = true;
      reviewReasons.push(
        `قيمة الضريبة (${extracted.vatAmount} ر.س) تختلف عن نسبة 15% المتوقعة (${expectedVat} ر.س).`
      );
    }
  } else {
    needsHumanReview = true;
    reviewReasons.push('بعض مجاميع الفاتورة أو الضريبة مفقودة وتحتاج تأكيداً يدوياً.');
  }

  if (extracted.confidenceNotes && extracted.confidenceNotes.trim()) {
    needsHumanReview = true;
    reviewReasons.push(extracted.confidenceNotes.trim());
  }

  return {
    evaluatedItems,
    hasVariance,
    needsHumanReview,
    reviewReasons,
    totalPriceImpactSar,
  };
}

export function reconcileBankWithPayments(
  orgId: string,
  bankTransactions: BankTransaction[],
  payments: Payment[],
  existingReconciliations: Reconciliation[]
): {
  newReconciliations: Reconciliation[];
  updatedBankTransactions: BankTransaction[];
} {
  const reconciledBankIds = new Set(
    existingReconciliations.map((r) => r.bankTransactionId)
  );
  const matchedPaymentIds = new Set(
    existingReconciliations
      .map((r) => r.paymentId)
      .filter((id): id is string => Boolean(id))
  );

  const newReconciliations: Reconciliation[] = [];
  const updatedBankTransactions = bankTransactions.map((tx) => ({ ...tx }));

  for (const tx of updatedBankTransactions) {
    if (tx.orgId !== orgId || reconciledBankIds.has(tx.id)) {
      continue;
    }

    // Try exact netExpected match first among settled / paid_unsettled payments
    const candidatePayments = payments.filter(
      (p) =>
        p.orgId === orgId &&
        p.status !== 'pending' &&
        !matchedPaymentIds.has(p.id)
    );

    let matchedPayment = candidatePayments.find(
      (p) => Math.abs(p.netExpected - tx.creditAmount) <= 0.5
    );

    if (!matchedPayment) {
      // Try matching by settlement batch reference inside description/reference
      matchedPayment = candidatePayments.find(
        (p) =>
          p.settlementBatchRef &&
          (tx.description.includes(p.settlementBatchRef) ||
            tx.reference.includes(p.settlementBatchRef))
      );
    }

    if (!matchedPayment) {
      // Try close tolerance (within 25 SAR, likely hidden gateway fee discrepancy)
      matchedPayment = candidatePayments.find(
        (p) => Math.abs(p.netExpected - tx.creditAmount) <= 25
      );
    }

    if (matchedPayment) {
      matchedPaymentIds.add(matchedPayment.id);
      const variance = round2(tx.creditAmount - matchedPayment.netExpected);
      const isCleanMatch = Math.abs(variance) <= 0.5;
      tx.status = isCleanMatch ? 'matched' : 'exception';

      newReconciliations.push({
        id: `rec_${tx.id}`,
        orgId,
        paymentId: matchedPayment.id,
        bankTransactionId: tx.id,
        currency: tx.currency || matchedPayment.currency || 'SAR',
        exchangeRateToSar: tx.exchangeRateToSar ?? 1,
        originalBankCredit: tx.originalCreditAmount ?? tx.creditAmount,
        grossAmount: matchedPayment.grossAmount,
        gatewayFee: matchedPayment.gatewayFee,
        feeVat: matchedPayment.feeVat,
        netExpected: matchedPayment.netExpected,
        bankCredit: tx.creditAmount,
        variance,
        status: isCleanMatch ? 'matched' : 'fee_variance',
      });
    } else {
      tx.status = 'exception';
      newReconciliations.push({
        id: `rec_${tx.id}`,
        orgId,
        bankTransactionId: tx.id,
        currency: tx.currency || 'SAR',
        exchangeRateToSar: tx.exchangeRateToSar ?? 1,
        originalBankCredit: tx.originalCreditAmount ?? tx.creditAmount,
        grossAmount: tx.creditAmount,
        gatewayFee: 0,
        feeVat: 0,
        netExpected: tx.creditAmount,
        bankCredit: tx.creditAmount,
        variance: tx.creditAmount,
        status: 'unmatched',
      });
    }
  }

  return { newReconciliations, updatedBankTransactions };
}

export function computeDashboardKpis(params: {
  org: Organization;
  invoices: Invoice[];
  payments: Payment[];
  reconciliations: Reconciliation[];
  alerts: Alert[];
}): DashboardKPIs {
  const { org, invoices, payments, reconciliations, alerts } = params;
  const orgInvoices = invoices.filter((i) => i.orgId === org.id);
  const orgPayments = payments.filter((p) => p.orgId === org.id);
  const orgReconciliations = reconciliations.filter((r) => r.orgId === org.id);
  const orgAlerts = alerts.filter((a) => a.orgId === org.id);

  const openRecExceptions = orgReconciliations.filter(
    (r) => r.status === 'unmatched' || r.status === 'fee_variance'
  );
  const unreconciledAmount = round2(
    openRecExceptions.reduce((sum, r) => sum + Math.abs(r.variance), 0)
  );
  const unreconciledCount = openRecExceptions.length;

  const priceHikeAlertsCount = orgAlerts.filter(
    (a) =>
      a.status === 'open' &&
      (a.type === 'price_hike' ||
        a.type === 'quantity_mismatch' ||
        a.type === 'unclear_invoice')
  ).length;

  const pendingReviewInvoicesCount = orgInvoices.filter(
    (i) => i.direction === 'purchase' && i.status === 'pending_review'
  ).length;

  const whatsappSalesInvoices = orgInvoices.filter(
    (i) => i.direction === 'sales' && i.source === 'sales_agent'
  );
  const whatsappOrdersCount = whatsappSalesInvoices.length;
  const whatsappPaidOrdersCount = whatsappSalesInvoices.filter(
    (i) => i.status === 'paid'
  ).length;
  const whatsappLinksTotal = round2(
    whatsappSalesInvoices.reduce((sum, i) => sum + (i.totalAmount ?? 0), 0)
  );

  const totalSalesSar = round2(
    orgInvoices
      .filter((i) => i.direction === 'sales' && i.status !== 'disputed')
      .reduce((sum, i) => sum + (i.subtotal ?? 0), 0)
  );
  const totalPurchasesSar = round2(
    orgInvoices
      .filter((i) => i.direction === 'purchase' && i.status !== 'disputed')
      .reduce((sum, i) => sum + (i.subtotal ?? 0), 0)
  );
  const totalFees = round2(
    orgPayments.reduce((sum, p) => sum + p.gatewayFee + p.feeVat, 0)
  );

  const estimatedNetMarginPct =
    totalSalesSar > 0
      ? round2(
          ((totalSalesSar - totalPurchasesSar - totalFees) / totalSalesSar) *
            100
        )
      : 0;

  return {
    unreconciledAmount,
    unreconciledCount,
    priceHikeAlertsCount,
    pendingReviewInvoicesCount,
    whatsappOrdersCount,
    whatsappPaidOrdersCount,
    whatsappLinksTotal,
    estimatedNetMarginPct,
    totalSalesSar,
    totalPurchasesSar,
  };
}

/**
 * Deterministic parser for structured ZATCA JSON or simple XML invoice payloads
 * so structured payloads don't fail even without an external OCR step.
 */
export function tryParseStructuredInvoicePayload(
  rawText: string
): ExtractedInvoicePayload | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as Partial<ExtractedInvoicePayload>;
      if (parsed.supplierName && Array.isArray(parsed.lineItems)) {
        return {
          supplierName: String(parsed.supplierName),
          supplierVatNumber: parsed.supplierVatNumber
            ? String(parsed.supplierVatNumber)
            : undefined,
          invoiceNumber: String(parsed.invoiceNumber ?? ''),
          issueDate: String(
            parsed.issueDate ?? new Date().toISOString().slice(0, 10)
          ),
          subtotal:
            typeof parsed.subtotal === 'number' ? parsed.subtotal : null,
          vatAmount:
            typeof parsed.vatAmount === 'number' ? parsed.vatAmount : null,
          totalAmount:
            typeof parsed.totalAmount === 'number' ? parsed.totalAmount : null,
          lineItems: parsed.lineItems.map((li) => ({
            description: String(li.description ?? 'صنف غير مسمى'),
            quantity: typeof li.quantity === 'number' ? li.quantity : null,
            unitPrice: typeof li.unitPrice === 'number' ? li.unitPrice : null,
            lineTotal: typeof li.lineTotal === 'number' ? li.lineTotal : null,
            unclearField: li.unclearField ? String(li.unclearField) : undefined,
          })),
          confidenceNotes: parsed.confidenceNotes
            ? String(parsed.confidenceNotes)
            : undefined,
        };
      }
    } catch {
      return null;
    }
  }

  // Also attempt ZATCA Phase 1 Base64 TLV QR decode
  const zatca = decodeZatcaTlvBase64(trimmed);
  if (zatca) {
    return {
      supplierName: zatca.sellerName,
      supplierVatNumber: zatca.vatNumber,
      invoiceNumber: `ZATCA-${zatca.timestamp.replace(/\D/g, '').slice(0, 10) || 'QR'}`,
      issueDate: zatca.timestamp.slice(0, 10),
      subtotal: zatca.subtotal,
      vatAmount: zatca.vatAmount,
      totalAmount: zatca.totalWithVat,
      lineItems: [
        {
          description: `بند فاتورة زاتكا (${zatca.sellerName})`,
          quantity: 1,
          unitPrice: zatca.subtotal,
          lineTotal: zatca.subtotal,
        },
      ],
      confidenceNotes:
        'تم فك تشفير رمز ZATCA TLV QR بنجاح. يُنصح بتأكيد تفاصيل البنود الفردية إذا كانت الفاتورة متعددة الأصناف.',
    };
  }

  return null;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array | null {
  try {
    const clean = base64.replace(/\s+/g, '');
    if (!/^[A-Za-z0-9+/=]+$/.test(clean) || clean.length < 12) {
      return null;
    }
    if (typeof Buffer !== 'undefined') {
      return new Uint8Array(Buffer.from(clean, 'base64'));
    }
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

/**
 * Encodes ZATCA Phase 1 TLV tags (1: Seller, 2: VAT No, 3: Timestamp, 4: Total, 5: VAT) into Base64.
 */
export function encodeZatcaTlvBase64(input: {
  sellerName: string;
  vatNumber: string;
  timestamp: string;
  totalWithVat: number;
  vatAmount: number;
}): string {
  const encoder = new TextEncoder();
  const entries: Array<[number, string]> = [
    [1, input.sellerName],
    [2, input.vatNumber],
    [3, input.timestamp],
    [4, input.totalWithVat.toFixed(2)],
    [5, input.vatAmount.toFixed(2)],
  ];
  const chunks: Uint8Array[] = [];
  let totalLen = 0;

  for (const [tag, val] of entries) {
    const valBytes = encoder.encode(val);
    if (valBytes.length > 255) continue;
    const tlv = new Uint8Array(2 + valBytes.length);
    tlv[0] = tag;
    tlv[1] = valBytes.length;
    tlv.set(valBytes, 2);
    chunks.push(tlv);
    totalLen += tlv.length;
  }

  const combined = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    combined.set(c, offset);
    offset += c.length;
  }
  return bytesToBase64(combined);
}

/**
 * Decodes a Saudi ZATCA Phase 1 Base64 TLV QR code payload.
 */
export function decodeZatcaTlvBase64(base64: string): ZatcaQrDecoded | null {
  const bytes = base64ToBytes(base64);
  if (!bytes || bytes.length < 10) return null;

  const decoder = new TextDecoder('utf-8', { fatal: false });
  const tags = new Map<number, string>();
  let idx = 0;

  while (idx + 2 <= bytes.length) {
    const tag = bytes[idx];
    const len = bytes[idx + 1];
    idx += 2;
    if (tag < 1 || tag > 9 || idx + len > bytes.length) {
      return null;
    }
    const slice = bytes.slice(idx, idx + len);
    tags.set(tag, decoder.decode(slice));
    idx += len;
  }

  if (idx !== bytes.length) return null;

  const sellerName = tags.get(1)?.trim();
  const vatNumber = tags.get(2)?.trim();
  const timestamp = tags.get(3)?.trim() || new Date().toISOString();
  const totalRaw = tags.get(4);
  const vatRaw = tags.get(5);

  if (!sellerName || !vatNumber || !totalRaw || !vatRaw) {
    return null;
  }

  const totalWithVat = Number(totalRaw);
  const vatAmount = Number(vatRaw);
  if (Number.isNaN(totalWithVat) || Number.isNaN(vatAmount)) {
    return null;
  }

  return {
    sellerName,
    vatNumber,
    timestamp,
    totalWithVat: round2(totalWithVat),
    vatAmount: round2(vatAmount),
    subtotal: round2(totalWithVat - vatAmount),
  };
}

/**
 * Generates a ready-to-send Saudi Arabic WhatsApp dispute draft for suppliers.
 */
export function generateSupplierDisputeMessage(
  invoice: Invoice,
  lines: InvoiceItem[]
): string {
  const varianceLines = lines.filter(
    (l) =>
      (typeof l.priceVariancePct === 'number' && l.priceVariancePct > 3) ||
      typeof l.qtyVariancePct === 'number' ||
      l.quantity === null ||
      l.unitPrice === null ||
      Boolean(l.unclearField)
  );

  const bulletDetails = varianceLines.map((l) => {
    if (typeof l.priceVariancePct === 'number' && l.priceVariancePct > 3) {
      return `- صنف "${l.description}": السعر المفوتر (${l.unitPrice} ر.س) أعلى من السعر المتفق عليه سابقاً (${l.previousUnitPrice} ر.س) بزيادة +${l.priceVariancePct.toFixed(1)}%.`;
    }
    if (typeof l.qtyVariancePct === 'number') {
      return `- صنف "${l.description}": الكمية المفوترة (${l.quantity}) تختلف عن التوريد المعتاد (${l.previousQty}).`;
    }
    return `- صنف "${l.description}": توجد بيانات غير واضحة (${l.unclearField || 'الكمية أو السعر مفقود'}) يرجى تأكيدها.`;
  });

  const detailsBlock =
    bulletDetails.length > 0
      ? bulletDetails.join('\n')
      : `- مراجعة الإجمالي المفوتر (${invoice.totalAmount ?? 'غير محدد'} ر.س).`;

  return `السلام عليكم ورحمة الله وبركاته، الإخوة في ${invoice.partyName}،
بخصوص الفاتورة رقم ${invoice.invoiceNumber} بتاريخ ${invoice.issueDate}، نرجو التكرم بمراجعة الملاحظات التالية قبل اعتماد السداد:
${detailsBlock}

نأمل تزويدنا بفاتورة معدّلة أو توضيح رسمي لاعتمادها في النظام. شاكرين تعاونكم.`;
}

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function normalizeArabicDigits(text: string): string {
  return text.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

export function splitCsvLine(
  line: string,
  delimiter: CsvDelimiter = ','
): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function detectCsvDelimiter(csvText: string): CsvDelimiter {
  const cleaned = stripBom(csvText)
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .slice(0, 5);

  if (cleaned.length === 0) return ',';

  const candidates: CsvDelimiter[] = [',', ';', '\t'];
  let bestDelimiter: CsvDelimiter = ',';
  let bestScore = -1;

  for (const delim of candidates) {
    const counts = cleaned.map((line) => splitCsvLine(line, delim).length);
    const firstCols = counts[0];
    if (firstCols < 2) continue;
    const consistentRows = counts.filter((c) => c === firstCols).length;
    const score = consistentRows * 100 + firstCols;
    if (score > bestScore) {
      bestScore = score;
      bestDelimiter = delim;
    }
  }

  return bestDelimiter;
}

function emptyCsvColumnMapping(): CsvColumnMapping {
  return {
    valueDate: null,
    reference: null,
    description: null,
    creditAmount: null,
    bankName: null,
    currency: null,
    exchangeRate: null,
  };
}

/**
 * Inspects uploaded or pasted bank CSV text to detect delimiter, headers, sample rows,
 * and whether the file matches the default Saudi/multi-currency column naming template.
 */
export function inspectBankCsvColumns(
  csvText: string,
  options?: {
    delimiter?: CsvDelimiter | 'auto';
    hasHeaderRow?: boolean;
  }
): CsvColumnInspection {
  const lines = stripBom(csvText)
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const delimiter: CsvDelimiter =
    options?.delimiter && options.delimiter !== 'auto'
      ? options.delimiter
      : detectCsvDelimiter(csvText);
  const hasHeaderRow = options?.hasHeaderRow !== false;

  if (lines.length === 0) {
    return {
      delimiter,
      hasHeaderRow,
      headers: [],
      sampleRows: [],
      totalDataRows: 0,
      suggestedMapping: emptyCsvColumnMapping(),
      missingRequiredFields: ['description', 'creditAmount'],
      isDefaultTemplateCompatible: false,
    };
  }

  const parsedRows = lines.map((line) => splitCsvLine(line, delimiter));
  const dataRows = hasHeaderRow ? parsedRows.slice(1) : parsedRows;
  const maxColumns = Math.max(...parsedRows.map((r) => r.length), 0);

  const headers: string[] = hasHeaderRow
    ? Array.from(
        { length: maxColumns },
        (_, idx) => parsedRows[0][idx] || `عمود ${idx + 1}`
      )
    : Array.from({ length: maxColumns }, (_, idx) => `عمود ${idx + 1}`);

  const suggestedMapping = emptyCsvColumnMapping();

  if (hasHeaderRow) {
    const lowerHeaders = headers.map((h) => h.toLowerCase());
    const findCol = (keywords: string[]): number | null => {
      const idx = lowerHeaders.findIndex((h) =>
        keywords.some((k) => h.includes(k))
      );
      return idx >= 0 ? idx : null;
    };

    suggestedMapping.bankName = findCol(['البنك', 'bank']);
    suggestedMapping.reference = findCol([
      'المرجع',
      'مرجع',
      'reference',
      'ref',
    ]);
    suggestedMapping.valueDate = findCol(['التاريخ', 'تاريخ', 'date']);
    suggestedMapping.description = findCol([
      'الوصف',
      'البيان',
      'description',
      'details',
    ]);
    suggestedMapping.creditAmount = findCol([
      'دائن',
      'المبلغ',
      'إيداع',
      'credit',
      'amount',
    ]);
    suggestedMapping.currency = findCol([
      'العملة',
      'عملة',
      'currency',
      'curr',
    ]);
    suggestedMapping.exchangeRate = findCol([
      'سعر الصرف',
      'الصرف',
      'rate',
      'fx',
    ]);
  }

  const missingRequiredFields: Array<'description' | 'creditAmount'> = [];
  if (suggestedMapping.description === null) {
    missingRequiredFields.push('description');
  }
  if (suggestedMapping.creditAmount === null) {
    missingRequiredFields.push('creditAmount');
  }

  return {
    delimiter,
    hasHeaderRow,
    headers,
    sampleRows: dataRows.slice(0, 3),
    totalDataRows: dataRows.length,
    suggestedMapping,
    missingRequiredFields,
    isDefaultTemplateCompatible:
      hasHeaderRow && missingRequiredFields.length === 0,
  };
}

function parseCsvAmountCell(rawCell: string, delimiter: CsvDelimiter): number {
  const normalized = normalizeArabicDigits(rawCell || '').trim();
  if (!normalized) return NaN;

  // Handle European/semicolon decimal comma format like "1471,43" or "1.471,43"
  if (delimiter === ';' && /^\s*-?\d[\d.]*,\d{1,2}\s*$/.test(normalized)) {
    const stripped = normalized.replace(/\./g, '').replace(',', '.');
    return Number(stripped.replace(/[^\d.-]/g, ''));
  }

  return Number(normalized.replace(/[^\d.-]/g, ''));
}

/**
 * Parses Saudi/multi-currency bank statement CSV exports (Arabic, English, or user-mapped columns).
 */
export function parseSaudiBankCsv(
  csvText: string,
  defaultBankName = 'مصرف الراجحي',
  options?: {
    defaultCurrency?: SupportedCurrency;
    exchangeRates?: Partial<ExchangeRatesToSar>;
    rateOverride?: number;
    delimiter?: CsvDelimiter | 'auto';
    hasHeaderRow?: boolean;
    columnMapping?: Partial<CsvColumnMapping>;
  }
): Array<{
  bankName: string;
  reference: string;
  valueDate: string;
  description: string;
  currency: SupportedCurrency;
  exchangeRateToSar: number;
  originalCreditAmount: number;
  creditAmount: number;
}> {
  const inspection = inspectBankCsvColumns(csvText, {
    delimiter: options?.delimiter,
    hasHeaderRow: options?.hasHeaderRow,
  });

  const lines = stripBom(csvText)
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const startIndex = inspection.hasHeaderRow ? 1 : 0;
  if (lines.length <= startIndex) {
    return [];
  }

  const resolveIndex = (field: CsvColumnField): number => {
    if (options?.columnMapping && field in options.columnMapping) {
      const explicit = options.columnMapping[field];
      return typeof explicit === 'number' && explicit >= 0 ? explicit : -1;
    }
    const suggested = inspection.suggestedMapping[field];
    return typeof suggested === 'number' && suggested >= 0 ? suggested : -1;
  };

  const idxBank = resolveIndex('bankName');
  const idxRef = resolveIndex('reference');
  const idxDate = resolveIndex('valueDate');
  const idxDesc = resolveIndex('description');
  const idxCredit = resolveIndex('creditAmount');
  const idxCurrency = resolveIndex('currency');
  const idxRate = resolveIndex('exchangeRate');

  if (idxCredit === -1 || idxDesc === -1) {
    return [];
  }

  const fallbackCurrency = options?.defaultCurrency || 'SAR';
  const rows: Array<{
    bankName: string;
    reference: string;
    valueDate: string;
    description: string;
    currency: SupportedCurrency;
    exchangeRateToSar: number;
    originalCreditAmount: number;
    creditAmount: number;
  }> = [];

  for (let i = startIndex; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i], inspection.delimiter);
    const rawCreditCell = cols[idxCredit] || '';
    const originalAmount = parseCsvAmountCell(
      rawCreditCell,
      inspection.delimiter
    );
    if (!Number.isFinite(originalAmount) || originalAmount <= 0) continue;

    const detectedCurrency =
      idxCurrency >= 0 && cols[idxCurrency]
        ? parseCurrencyCode(cols[idxCurrency])
        : /USD|\$/i.test(rawCreditCell)
        ? 'USD'
        : /EUR|€/i.test(rawCreditCell)
        ? 'EUR'
        : fallbackCurrency;

    const csvRateRaw =
      idxRate >= 0
        ? Number(
            normalizeArabicDigits(cols[idxRate] || '').replace(/[^\d.]/g, '')
          )
        : NaN;
    const customRate =
      Number.isFinite(csvRateRaw) && csvRateRaw > 0
        ? csvRateRaw
        : detectedCurrency === fallbackCurrency && options?.rateOverride
        ? options.rateOverride
        : undefined;

    const rateToSar = normalizeExchangeRate(
      detectedCurrency,
      customRate,
      options?.exchangeRates
    );
    const creditSar = convertToSar(
      originalAmount,
      detectedCurrency,
      rateToSar,
      options?.exchangeRates
    );

    rows.push({
      bankName: (idxBank >= 0 && cols[idxBank]) || defaultBankName,
      reference:
        (idxRef >= 0 && cols[idxRef]) ||
        `CSV-${Date.now().toString().slice(-5)}-${i}`,
      valueDate:
        (idxDate >= 0 && cols[idxDate]) ||
        new Date().toISOString().slice(0, 10),
      description: cols[idxDesc] || 'إيداع بنكي مستورد',
      currency: detectedCurrency,
      exchangeRateToSar: rateToSar,
      originalCreditAmount: round2(originalAmount),
      creditAmount: creditSar,
    });
  }

  return rows;
}

/**
 * Computes tiered volume discount pricing while strictly enforcing the item & org floor.
 */
export function computeTieredVolumeQuote(
  item: Pick<Item, 'name' | 'sellingPrice' | 'minAllowedPrice' | 'stockQty'>,
  quantity: number,
  orgMaxDiscountPct: number
): {
  tierLabel: string;
  tierDiscountPct: number;
  unitPrice: number;
  strictFloorPrice: number;
  lineTotal: number;
} {
  const strictFloorPrice = computeStrictMinUnitPrice(item, orgMaxDiscountPct);
  let tierDiscountPct = 0;
  let tierLabel = 'السعر الأساسي';

  if (quantity >= 25) {
    tierDiscountPct = orgMaxDiscountPct;
    tierLabel = `شريحة الجملة الكبرى (25+ · خصم حتى ${orgMaxDiscountPct}%)`;
  } else if (quantity >= 10) {
    tierDiscountPct = Math.min(orgMaxDiscountPct, 5);
    tierLabel = `شريحة الجملة (10+ · خصم ${tierDiscountPct}%)`;
  }

  const discounted = round2(item.sellingPrice * (1 - tierDiscountPct / 100));
  const safeUnitPrice = round2(Math.max(strictFloorPrice, discounted));

  return {
    tierLabel,
    tierDiscountPct,
    unitPrice: safeUnitPrice,
    strictFloorPrice,
    lineTotal: round2(safeUnitPrice * Math.max(0, quantity)),
  };
}

/**
 * Module #5: Unit Economics & Margin Erosion Analysis
 */
export function computeUnitEconomics(
  items: Item[],
  invoices: Invoice[],
  invoiceItems: InvoiceItem[]
): UnitEconomicsRow[] {
  const pendingPurchaseIds = new Set(
    invoices
      .filter((i) => i.direction === 'purchase' && i.status === 'pending_review')
      .map((i) => i.id)
  );
  const validSalesIds = new Set(
    invoices
      .filter((i) => i.direction === 'sales' && i.status !== 'disputed')
      .map((i) => i.id)
  );

  return items.map((item) => {
    const grossMarginPct =
      item.sellingPrice > 0
        ? round2(
            ((item.sellingPrice - item.lastPurchaseCost) / item.sellingPrice) *
              100
          )
        : 0;
    const minMarginPct =
      item.minAllowedPrice > 0
        ? round2(
            ((item.minAllowedPrice - item.lastPurchaseCost) /
              item.minAllowedPrice) *
              100
          )
        : 0;

    // Check if there is a pending purchase invoice with higher cost for this item
    const pendingLine = invoiceItems.find(
      (ii) =>
        ii.itemId === item.id &&
        pendingPurchaseIds.has(ii.invoiceId) &&
        ii.unitPrice !== null &&
        ii.unitPrice > item.lastPurchaseCost
    );

    const pendingPurchaseCost = pendingLine?.unitPrice ?? undefined;
    const erodedMarginPct =
      pendingPurchaseCost && item.sellingPrice > 0
        ? round2(
            ((item.sellingPrice - pendingPurchaseCost) / item.sellingPrice) * 100
          )
        : undefined;

    const marginErosionAlert =
      typeof erodedMarginPct === 'number' && erodedMarginPct < grossMarginPct - 3;

    const targetRatio =
      item.sellingPrice > 0 ? 1 - grossMarginPct / 100 : 0.65;
    const suggestedSellingPrice =
      marginErosionAlert && pendingPurchaseCost && targetRatio > 0.1
        ? round2(pendingPurchaseCost / targetRatio)
        : undefined;

    const unitsSold = invoiceItems
      .filter((ii) => ii.itemId === item.id && validSalesIds.has(ii.invoiceId))
      .reduce((sum, ii) => sum + (ii.quantity ?? 0), 0);

    return {
      itemId: item.id,
      sku: item.sku,
      name: item.name,
      unit: item.unit,
      sellingPrice: item.sellingPrice,
      minAllowedPrice: item.minAllowedPrice,
      currentCost: item.lastPurchaseCost,
      pendingPurchaseCost,
      grossMarginPct,
      minMarginPct,
      erodedMarginPct,
      marginErosionAlert,
      suggestedSellingPrice,
      unitsSold,
    };
  });
}

/**
 * Module #8: Dead / Slow-Moving Stock Identification
 */
export function identifyDeadStock(
  items: Item[],
  invoices: Invoice[],
  invoiceItems: InvoiceItem[]
): DeadStockCandidate[] {
  const validSalesIds = new Set(
    invoices
      .filter((i) => i.direction === 'sales' && i.status !== 'disputed')
      .map((i) => i.id)
  );

  const candidates: DeadStockCandidate[] = [];

  for (const item of items) {
    const unitsSold = invoiceItems
      .filter((ii) => ii.itemId === item.id && validSalesIds.has(ii.invoiceId))
      .reduce((sum, ii) => sum + (ii.quantity ?? 0), 0);

    if (item.stockQty >= 15 && unitsSold <= 5) {
      const tiedUpCapitalSar = round2(item.stockQty * item.lastPurchaseCost);
      const recommendedPromoFloor = round2(
        Math.max(item.lastPurchaseCost * 1.15, item.minAllowedPrice * 0.94)
      );
      candidates.push({
        itemId: item.id,
        sku: item.sku,
        name: item.name,
        unit: item.unit,
        stockQty: item.stockQty,
        unitsSold,
        tiedUpCapitalSar,
        recommendedPromoFloor,
        reason:
          unitsSold === 0
            ? `مخزون مرتفع (${item.stockQty} ${item.unit}) مع صفر مبيعات مسجلة`
            : `دوران بطيء (${unitsSold} مبيعات مقابل ${item.stockQty} بالمخزون)`,
      });
    }
  }

  return candidates.sort((a, b) => b.tiedUpCapitalSar - a.tiedUpCapitalSar);
}

/**
 * Module #4: Financing Readiness Summary from Verified Ledger Records
 */
export function computeFinancingReadiness(params: {
  invoices: Invoice[];
  reconciliations: Reconciliation[];
  kpis: DashboardKPIs;
}): FinancingReadinessSummary {
  const { invoices, reconciliations, kpis } = params;

  const paidSales = invoices.filter(
    (i) => i.direction === 'sales' && i.status === 'paid'
  );
  const verifiedSalesSar = round2(
    paidSales.reduce((sum, i) => sum + (i.totalAmount ?? 0), 0)
  );

  const matchedRecs = reconciliations.filter(
    (r) => r.status === 'matched' || r.status === 'resolved'
  );
  const bankDepositedSar = round2(
    matchedRecs.reduce((sum, r) => sum + r.bankCredit, 0)
  );

  const reconciliationRatePct =
    reconciliations.length > 0
      ? round2((matchedRecs.length / reconciliations.length) * 100)
      : 0;

  const purchaseInvoices = invoices.filter((i) => i.direction === 'purchase');
  const approvedPurchases = purchaseInvoices.filter(
    (i) => i.status === 'approved'
  );
  const invoiceComplianceRatePct =
    purchaseInvoices.length > 0
      ? round2((approvedPurchases.length / purchaseInvoices.length) * 100)
      : 100;

  const eligibleMonthlyCapacitySar = round2(verifiedSalesSar * 0.35);

  return {
    verifiedSalesSar,
    bankDepositedSar,
    reconciliationRatePct,
    invoiceComplianceRatePct,
    netOperatingMarginPct: kpis.estimatedNetMarginPct,
    eligibleMonthlyCapacitySar,
    readinessChecklist: [
      {
        label: 'تطابق الإيداعات البنكية',
        passed: reconciliationRatePct >= 60,
        detail: `${reconciliationRatePct.toFixed(0)}% من الحركات البنكية مطابقة`,
      },
      {
        label: 'هامش تشغيلي إيجابي',
        passed: kpis.estimatedNetMarginPct >= 15,
        detail: `صافي الهامش المقدر ${kpis.estimatedNetMarginPct.toFixed(1)}%`,
      },
      {
        label: 'اعتماد فواتير الموردين',
        passed: invoiceComplianceRatePct >= 50,
        detail: `${approvedPurchases.length} من ${purchaseInvoices.length} فواتير مشتريات معتمدة`,
      },
    ],
  };
}

const ARABIC_MONTH_NAMES = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

export const CASH_FLOW_SCENARIO_PRESETS: Record<
  Exclude<CashFlowScenarioPreset, 'custom'>,
  {
    labelAr: string;
    monthlySalesGrowthPct: number;
    monthlyExpenseGrowthPct: number;
    receivablesCollectionPct: number;
  }
> = {
  conservative: {
    labelAr: 'تحوط متحفظ',
    monthlySalesGrowthPct: -5,
    monthlyExpenseGrowthPct: 8,
    receivablesCollectionPct: 75,
  },
  baseline: {
    labelAr: 'أساسي واقعي',
    monthlySalesGrowthPct: 5,
    monthlyExpenseGrowthPct: 2,
    receivablesCollectionPct: 90,
  },
  optimistic: {
    labelAr: 'توسع متفائل',
    monthlySalesGrowthPct: 15,
    monthlyExpenseGrowthPct: 4,
    receivablesCollectionPct: 95,
  },
};

/**
 * Derives baseline monthly inflows, outflows, receivables, and cash opening balance
 * directly from the organization's current invoices, payments, and bank deposits.
 */
export function computeCashFlowBaseline(params: {
  invoices: Invoice[];
  payments: Payment[];
  bankTransactions: BankTransaction[];
}): CashFlowBaseline {
  const { invoices, payments, bankTransactions } = params;

  const validSales = invoices.filter(
    (i) => i.direction === 'sales' && i.status !== 'disputed'
  );
  const validPurchases = invoices.filter(
    (i) => i.direction === 'purchase' && i.status !== 'disputed'
  );

  const paidSales = validSales.filter((i) => i.status === 'paid');
  const awaitingSales = validSales.filter((i) => i.status === 'awaiting_payment');

  const invGrossSar = (inv: Invoice): number =>
    round2(inv.totalAmount ?? inv.subtotal ?? 0);

  const paidSalesSar = round2(
    paidSales.reduce((sum, i) => sum + invGrossSar(i), 0)
  );
  const pendingReceivablesSar = round2(
    awaitingSales.reduce((sum, i) => sum + invGrossSar(i), 0)
  );
  const historicalSalesTotalSar = round2(paidSalesSar + pendingReceivablesSar);

  const pendingPayablesSar = round2(
    validPurchases
      .filter((i) => i.status === 'pending_review')
      .reduce((sum, i) => sum + invGrossSar(i), 0)
  );
  const historicalPurchasesTotalSar = round2(
    validPurchases.reduce((sum, i) => sum + invGrossSar(i), 0)
  );

  const allDates = [...validSales, ...validPurchases]
    .map((i) => Date.parse(i.issueDate))
    .filter((ts) => Number.isFinite(ts));
  const spanDays =
    allDates.length >= 2
      ? Math.max(
          1,
          Math.round((Math.max(...allDates) - Math.min(...allDates)) / 86400000) + 1
        )
      : 1;
  const normalizationFactor = spanDays >= 25 ? 30 / spanDays : 1;

  const estimatedMonthlySalesSar = round2(
    (paidSalesSar > 0 ? paidSalesSar : pendingReceivablesSar * 0.5) *
      normalizationFactor
  );
  const estimatedMonthlyPurchasesSar = round2(
    historicalPurchasesTotalSar * normalizationFactor
  );

  const grossPaymentsTotal = payments.reduce((sum, p) => sum + p.grossAmount, 0);
  const feesPaymentsTotal = payments.reduce(
    (sum, p) => sum + p.gatewayFee + p.feeVat,
    0
  );
  const effectiveGatewayFeeRatePct =
    grossPaymentsTotal > 0
      ? round2((feesPaymentsTotal / grossPaymentsTotal) * 100)
      : 2.2;

  const totalBankCredits = round2(
    bankTransactions.reduce((sum, b) => sum + b.creditAmount, 0)
  );
  const settledNetFallback = round2(
    payments
      .filter((p) => p.status !== 'pending')
      .reduce((sum, p) => sum + p.netExpected, 0)
  );
  const bankCashOpeningSar =
    totalBankCredits > 0 ? totalBankCredits : settledNetFallback;

  return {
    historicalSalesTotalSar,
    historicalPurchasesTotalSar,
    pendingReceivablesSar,
    pendingPayablesSar,
    bankCashOpeningSar,
    estimatedMonthlySalesSar,
    estimatedMonthlyPurchasesSar,
    effectiveGatewayFeeRatePct,
    salesInvoiceCount: validSales.length,
    purchaseInvoiceCount: validPurchases.length,
  };
}

/**
 * Projects monthly cash inflows, outflows, net cash flow, and ending cash balance
 * across a 3, 6, or 12 month horizon using baseline history and user assumptions.
 */
export function simulateCashFlowForecast(params: {
  baseline: CashFlowBaseline;
  assumptions: CashFlowAssumptions;
  startDateIso?: string;
}): CashFlowForecastResult {
  const { baseline, assumptions, startDateIso } = params;

  const horizonMonths: 3 | 6 | 12 =
    assumptions.horizonMonths === 12
      ? 12
      : assumptions.horizonMonths === 6
      ? 6
      : 3;

  const openingCashSar = Number.isFinite(assumptions.openingCashSar)
    ? round2(assumptions.openingCashSar)
    : baseline.bankCashOpeningSar;
  const salesGrowth = Number.isFinite(assumptions.monthlySalesGrowthPct)
    ? Math.max(-50, Math.min(100, assumptions.monthlySalesGrowthPct))
    : 0;
  const expenseGrowth = Number.isFinite(assumptions.monthlyExpenseGrowthPct)
    ? Math.max(-50, Math.min(100, assumptions.monthlyExpenseGrowthPct))
    : 0;
  const collectionPct = Number.isFinite(assumptions.receivablesCollectionPct)
    ? Math.max(10, Math.min(100, assumptions.receivablesCollectionPct))
    : 90;
  const fixedOpex = Number.isFinite(assumptions.monthlyFixedOpexSar)
    ? Math.max(0, round2(assumptions.monthlyFixedOpexSar))
    : 0;

  const baseDate = startDateIso ? new Date(startDateIso) : new Date();
  const startYear = Number.isNaN(baseDate.getTime())
    ? 2026
    : baseDate.getUTCFullYear();
  const startMonth = Number.isNaN(baseDate.getTime())
    ? 11
    : baseDate.getUTCMonth();

  const months: CashFlowMonthProjection[] = [];
  let runningBalance = openingCashSar;
  let totalProjectedInflowsSar = 0;
  let totalProjectedOutflowsSar = 0;
  let lowestCashBalanceSar = openingCashSar;
  let lowestCashMonthLabel = 'الرصيد الافتتاحي';
  let deficitMonthsCount = 0;
  let cashRunwayMonths: number | null = null;

  for (let m = 1; m <= horizonMonths; m++) {
    const dt = new Date(Date.UTC(startYear, startMonth + m, 1));
    const y = dt.getUTCFullYear();
    const mo = dt.getUTCMonth();
    const monthKey = `${y}-${String(mo + 1).padStart(2, '0')}`;
    const monthLabelAr = `${ARABIC_MONTH_NAMES[mo]} ${y}`;

    const salesFactor = Math.pow(1 + salesGrowth / 100, m - 1);
    const expenseFactor = Math.pow(1 + expenseGrowth / 100, m - 1);

    const grossMonthlySales = round2(
      baseline.estimatedMonthlySalesSar * salesFactor
    );
    const projectedSalesInflowSar = round2(
      grossMonthlySales * (collectionPct / 100)
    );
    const receivablesCollectedSar =
      m === 1
        ? round2(baseline.pendingReceivablesSar * (collectionPct / 100))
        : 0;
    const totalInflowsSar = round2(
      projectedSalesInflowSar + receivablesCollectedSar
    );

    const projectedPurchasesOutflowSar = round2(
      baseline.estimatedMonthlyPurchasesSar * expenseFactor
    );
    const gatewayFeesOutflowSar = round2(
      totalInflowsSar * (baseline.effectiveGatewayFeeRatePct / 100)
    );
    const fixedOpexOutflowSar = fixedOpex;
    const totalOutflowsSar = round2(
      projectedPurchasesOutflowSar + gatewayFeesOutflowSar + fixedOpexOutflowSar
    );

    const netCashFlowSar = round2(totalInflowsSar - totalOutflowsSar);
    runningBalance = round2(runningBalance + netCashFlowSar);
    const isDeficit = runningBalance < 0;

    if (isDeficit) {
      deficitMonthsCount += 1;
      if (cashRunwayMonths === null) {
        cashRunwayMonths = m - 1;
      }
    }

    if (m === 1 || runningBalance < lowestCashBalanceSar) {
      lowestCashBalanceSar = runningBalance;
      lowestCashMonthLabel = monthLabelAr;
    }

    totalProjectedInflowsSar = round2(
      totalProjectedInflowsSar + totalInflowsSar
    );
    totalProjectedOutflowsSar = round2(
      totalProjectedOutflowsSar + totalOutflowsSar
    );

    months.push({
      monthIndex: m,
      monthKey,
      monthLabelAr,
      projectedSalesInflowSar,
      receivablesCollectedSar,
      totalInflowsSar,
      projectedPurchasesOutflowSar,
      gatewayFeesOutflowSar,
      fixedOpexOutflowSar,
      totalOutflowsSar,
      netCashFlowSar,
      endingCashBalanceSar: runningBalance,
      isDeficit,
    });
  }

  const netPeriodCashFlowSar = round2(
    totalProjectedInflowsSar - totalProjectedOutflowsSar
  );

  return {
    baseline,
    assumptions: {
      ...assumptions,
      horizonMonths,
      openingCashSar,
      monthlySalesGrowthPct: salesGrowth,
      monthlyExpenseGrowthPct: expenseGrowth,
      receivablesCollectionPct: collectionPct,
      monthlyFixedOpexSar: fixedOpex,
    },
    months,
    totalProjectedInflowsSar,
    totalProjectedOutflowsSar,
    netPeriodCashFlowSar,
    endingCashBalanceSar: runningBalance,
    lowestCashBalanceSar,
    lowestCashMonthLabel,
    deficitMonthsCount,
    cashRunwayMonths,
  };
}

function computeYoYGrowthPct(current: number, previous: number): number | null {
  if (!Number.isFinite(previous) || Math.abs(previous) < 0.01) {
    return null;
  }
  return round2(((current - previous) / Math.abs(previous)) * 100);
}

function formatArabicMonthYear(monthKey: string): {
  full: string;
  short: string;
  year: number;
  monthNum: number;
} {
  const [yStr, mStr] = monthKey.split('-');
  const year = Number(yStr) || 2026;
  const monthNum = Math.max(1, Math.min(12, Number(mStr) || 12));
  const short = ARABIC_MONTH_NAMES[monthNum - 1];
  return {
    full: `${short} ${year}`,
    short,
    year,
    monthNum,
  };
}

/**
 * Computes Year-over-Year (YoY) financial performance comparing the active/reference month
 * and trailing multi-month window against the exact same period in the prior year.
 * Live ledger invoices & payments take precedence for any active/recorded month.
 */
export function computeYoYFinancialComparison(params: {
  org: Organization;
  invoices: Invoice[];
  payments: Payment[];
  referenceMonthKey?: string;
  monthsCount?: 3 | 6 | 12;
}): YoYComparisonResult {
  const { org, invoices, payments, referenceMonthKey, monthsCount = 6 } = params;
  const safeMonthsCount: 3 | 6 | 12 =
    monthsCount === 12 ? 12 : monthsCount === 3 ? 3 : 6;
  const vatRate = org.vatRate > 0 ? org.vatRate : 0.15;

  const orgInvoices = invoices.filter(
    (i) => i.orgId === org.id && i.status !== 'disputed'
  );
  const orgPayments = payments.filter((p) => p.orgId === org.id);

  let resolvedRefMonthKey =
    referenceMonthKey && /^\d{4}-\d{2}$/.test(referenceMonthKey)
      ? referenceMonthKey
      : '';

  if (!resolvedRefMonthKey) {
    const monthKeys = orgInvoices
      .map((i) => (i.issueDate || i.createdAt || '').slice(0, 7))
      .filter((mk) => /^\d{4}-\d{2}$/.test(mk))
      .sort();
    resolvedRefMonthKey =
      monthKeys.length > 0
        ? monthKeys[monthKeys.length - 1]
        : new Date().toISOString().slice(0, 7);
  }

  const refMeta = formatArabicMonthYear(resolvedRefMonthKey);
  const benchmarksByMonth = new Map(
    (org.historicalMonthlyBenchmarks || []).map((b) => [b.monthKey, b])
  );

  const invoiceExVatSar = (inv: Invoice): number => {
    if (typeof inv.subtotal === 'number' && Number.isFinite(inv.subtotal)) {
      return round2(inv.subtotal);
    }
    if (typeof inv.totalAmount === 'number' && Number.isFinite(inv.totalAmount)) {
      return round2(inv.totalAmount / (1 + vatRate));
    }
    return 0;
  };

  const invoiceMonthMap = new Map<string, string>();
  for (const inv of orgInvoices) {
    const mk = (inv.issueDate || inv.createdAt || '').slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(mk)) {
      invoiceMonthMap.set(inv.id, mk);
    }
  }

  const summarizeMonth = (
    monthKey: string
  ): {
    salesSar: number;
    expensesSar: number;
    netProfitSar: number;
    isLiveLedger: boolean;
  } => {
    const monthInvs = orgInvoices.filter(
      (i) => (i.issueDate || i.createdAt || '').slice(0, 7) === monthKey
    );
    const salesInvs = monthInvs.filter((i) => i.direction === 'sales');
    const purchaseInvs = monthInvs.filter((i) => i.direction === 'purchase');

    const ledgerSales = round2(
      salesInvs.reduce((s, i) => s + invoiceExVatSar(i), 0)
    );
    const ledgerPurchases = round2(
      purchaseInvs.reduce((s, i) => s + invoiceExVatSar(i), 0)
    );

    const ledgerFees = round2(
      orgPayments
        .filter((p) => {
          const invMk = invoiceMonthMap.get(p.invoiceId);
          const paidMk = p.paidAt ? p.paidAt.slice(0, 7) : undefined;
          return (invMk || paidMk) === monthKey;
        })
        .reduce((s, p) => s + p.gatewayFee + p.feeVat, 0)
    );

    const benchmark = benchmarksByMonth.get(monthKey);
    const isRefMonth = monthKey === resolvedRefMonthKey;

    // Active reference month or any month with live sales/multi-side ledger records uses live data
    if (
      isRefMonth ||
      salesInvs.length > 0 ||
      (monthInvs.length > 0 && !benchmark)
    ) {
      const expensesSar = round2(ledgerPurchases + ledgerFees);
      return {
        salesSar: ledgerSales,
        expensesSar,
        netProfitSar: round2(ledgerSales - expensesSar),
        isLiveLedger: monthInvs.length > 0 || isRefMonth,
      };
    }

    if (benchmark) {
      const purchasesSar = Math.max(benchmark.purchasesSar, ledgerPurchases);
      const feesSar = benchmark.gatewayFeesSar ?? ledgerFees;
      const expensesSar = round2(purchasesSar + feesSar);
      return {
        salesSar: round2(benchmark.salesSar),
        expensesSar,
        netProfitSar: round2(benchmark.salesSar - expensesSar),
        isLiveLedger: false,
      };
    }

    return {
      salesSar: 0,
      expensesSar: 0,
      netProfitSar: 0,
      isLiveLedger: false,
    };
  };

  const monthlySeries: YoYMonthPoint[] = [];
  for (let offset = safeMonthsCount - 1; offset >= 0; offset--) {
    const dt = new Date(
      Date.UTC(refMeta.year, refMeta.monthNum - 1 - offset, 1)
    );
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth() + 1;
    const currentMonthKey = `${y}-${String(m).padStart(2, '0')}`;
    const previousMonthKey = `${y - 1}-${String(m).padStart(2, '0')}`;
    const mMeta = formatArabicMonthYear(currentMonthKey);

    const curr = summarizeMonth(currentMonthKey);
    const prev = summarizeMonth(previousMonthKey);

    monthlySeries.push({
      monthIndex: safeMonthsCount - offset,
      monthNum: m,
      monthLabelAr: mMeta.full,
      monthShortAr: mMeta.short,
      currentMonthKey,
      previousMonthKey,
      currentSalesSar: curr.salesSar,
      previousSalesSar: prev.salesSar,
      currentExpensesSar: curr.expensesSar,
      previousExpensesSar: prev.expensesSar,
      currentNetProfitSar: curr.netProfitSar,
      previousNetProfitSar: prev.netProfitSar,
      salesGrowthPct: computeYoYGrowthPct(curr.salesSar, prev.salesSar),
      expensesGrowthPct: computeYoYGrowthPct(curr.expensesSar, prev.expensesSar),
      profitGrowthPct: computeYoYGrowthPct(curr.netProfitSar, prev.netProfitSar),
      isLiveLedger: curr.isLiveLedger,
    });
  }

  const latest = monthlySeries[monthlySeries.length - 1];
  const makeDelta = (curr: number, prev: number): YoYMetricDelta => ({
    currentSar: round2(curr),
    previousYearSar: round2(prev),
    varianceSar: round2(curr - prev),
    growthPct: computeYoYGrowthPct(curr, prev),
  });

  const currentMarginPct =
    latest.currentSalesSar > 0
      ? round2((latest.currentNetProfitSar / latest.currentSalesSar) * 100)
      : 0;
  const previousMarginPct =
    latest.previousSalesSar > 0
      ? round2((latest.previousNetProfitSar / latest.previousSalesSar) * 100)
      : 0;

  const totalCurrentSalesSar = round2(
    monthlySeries.reduce((s, p) => s + p.currentSalesSar, 0)
  );
  const totalPreviousSalesSar = round2(
    monthlySeries.reduce((s, p) => s + p.previousSalesSar, 0)
  );
  const totalCurrentExpensesSar = round2(
    monthlySeries.reduce((s, p) => s + p.currentExpensesSar, 0)
  );
  const totalPreviousExpensesSar = round2(
    monthlySeries.reduce((s, p) => s + p.previousExpensesSar, 0)
  );
  const totalCurrentNetProfitSar = round2(
    monthlySeries.reduce((s, p) => s + p.currentNetProfitSar, 0)
  );
  const totalPreviousNetProfitSar = round2(
    monthlySeries.reduce((s, p) => s + p.previousNetProfitSar, 0)
  );

  const prevRefMeta = formatArabicMonthYear(latest.previousMonthKey);

  return {
    referenceMonthKey: latest.currentMonthKey,
    referenceMonthLabelAr: latest.monthLabelAr,
    previousYearMonthKey: latest.previousMonthKey,
    previousYearMonthLabelAr: prevRefMeta.full,
    currentMonthSummary: {
      sales: makeDelta(latest.currentSalesSar, latest.previousSalesSar),
      expenses: makeDelta(latest.currentExpensesSar, latest.previousExpensesSar),
      netProfit: makeDelta(
        latest.currentNetProfitSar,
        latest.previousNetProfitSar
      ),
      currentMarginPct,
      previousMarginPct,
      marginDeltaPctPoints: round2(currentMarginPct - previousMarginPct),
    },
    periodSummary: {
      monthsCount: safeMonthsCount,
      totalCurrentSalesSar,
      totalPreviousSalesSar,
      salesGrowthPct: computeYoYGrowthPct(
        totalCurrentSalesSar,
        totalPreviousSalesSar
      ),
      totalCurrentExpensesSar,
      totalPreviousExpensesSar,
      expensesGrowthPct: computeYoYGrowthPct(
        totalCurrentExpensesSar,
        totalPreviousExpensesSar
      ),
      totalCurrentNetProfitSar,
      totalPreviousNetProfitSar,
      profitGrowthPct: computeYoYGrowthPct(
        totalCurrentNetProfitSar,
        totalPreviousNetProfitSar
      ),
    },
    monthlySeries,
  };
}

function classifyBurnStatus(
  actualSpentSar: number,
  monthlyLimitSar: number
): ExpenseBudgetBurnStatus {
  if (monthlyLimitSar <= 0) {
    return actualSpentSar > 0 ? 'unbudgeted' : 'healthy';
  }
  const pct = (actualSpentSar / monthlyLimitSar) * 100;
  if (pct >= 100) return 'exceeded';
  if (pct >= 75) return 'warning';
  return 'healthy';
}

function normalizeMatchTokens(category: ExpenseBudgetCategory): string[] {
  const explicit = (category.keywords || [])
    .map((k) => k.trim().toLowerCase())
    .filter((k) => k.length > 0);
  if (explicit.length > 0) return explicit;
  return category.name
    .split(/[\s،,/-]+/)
    .map((t) => t.trim().toLowerCase())
    .filter((t) => t.length >= 2);
}

/**
 * Computes monthly budget burn rate per expense category against actual expenses
 * (purchase invoices & line items, payment gateway fees + VAT, and operating actuals).
 */
export function computeExpenseBudgetBurnRate(params: {
  org: Organization;
  invoices: Invoice[];
  invoiceItems: InvoiceItem[];
  payments: Payment[];
  monthKey?: string;
  includePendingPurchases?: boolean;
}): ExpenseBudgetBurnSummary {
  const {
    org,
    invoices,
    invoiceItems,
    payments,
    monthKey,
    includePendingPurchases = true,
  } = params;
  const vatRate = org.vatRate > 0 ? org.vatRate : 0.15;

  const orgInvoices = invoices.filter(
    (i) => i.orgId === org.id && i.status !== 'disputed'
  );
  const orgPayments = payments.filter((p) => p.orgId === org.id);

  const invoiceMonthMap = new Map<string, string>();
  const monthSet = new Set<string>();
  const maxDayByMonth = new Map<string, number>();

  const trackDate = (rawDate?: string) => {
    if (!rawDate) return;
    const mk = rawDate.slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(mk)) return;
    monthSet.add(mk);
    const day = Number(rawDate.slice(8, 10));
    if (Number.isFinite(day) && day >= 1 && day <= 31) {
      maxDayByMonth.set(mk, Math.max(maxDayByMonth.get(mk) || 0, day));
    }
  };

  for (const inv of orgInvoices) {
    const raw = inv.issueDate || inv.createdAt || '';
    const mk = raw.slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(mk)) {
      invoiceMonthMap.set(inv.id, mk);
    }
    trackDate(raw);
  }
  for (const p of orgPayments) {
    trackDate(p.paidAt);
  }

  const sortedMonthKeys = Array.from(monthSet).sort((a, b) =>
    b.localeCompare(a)
  );
  if (sortedMonthKeys.length === 0) {
    sortedMonthKeys.push(new Date().toISOString().slice(0, 7));
  }

  const activeMonthKey =
    monthKey && /^\d{4}-\d{2}$/.test(monthKey)
      ? monthKey
      : sortedMonthKeys[0];

  if (!sortedMonthKeys.includes(activeMonthKey)) {
    sortedMonthKeys.unshift(activeMonthKey);
    sortedMonthKeys.sort((a, b) => b.localeCompare(a));
  }

  const availableMonths = sortedMonthKeys.map((mk) => ({
    monthKey: mk,
    monthLabelAr: formatArabicMonthYear(mk).full,
  }));

  const monthMeta = formatArabicMonthYear(activeMonthKey);
  const totalDaysInMonth = new Date(
    Date.UTC(monthMeta.year, monthMeta.monthNum, 0)
  ).getUTCDate();

  const latestOverallMonth = sortedMonthKeys[0];
  const recordedMaxDay = maxDayByMonth.get(activeMonthKey);
  const elapsedDays =
    activeMonthKey < latestOverallMonth
      ? totalDaysInMonth
      : recordedMaxDay && recordedMaxDay >= 1
      ? Math.min(totalDaysInMonth, recordedMaxDay)
      : totalDaysInMonth;
  const monthProgressPct = round2((elapsedDays / totalDaysInMonth) * 100);

  const budgets: ExpenseBudgetCategory[] = org.expenseBudgets || [];
  const purchaseBudgets = budgets.filter((b) => b.sourceType === 'purchases');
  const gatewayBudgets = budgets.filter((b) => b.sourceType === 'gateway_fees');
  const operatingBudgets = budgets.filter((b) => b.sourceType === 'operating');

  const actualByBudgetId = new Map<string, number>();
  const countByBudgetId = new Map<string, number>();
  for (const b of budgets) {
    actualByBudgetId.set(
      b.id,
      b.sourceType === 'operating' && typeof b.manualActualSar === 'number'
        ? Math.max(0, round2(b.manualActualSar))
        : 0
    );
    countByBudgetId.set(
      b.id,
      b.sourceType === 'operating' && (b.manualActualSar || 0) > 0 ? 1 : 0
    );
  }

  let unallocatedPurchasesSar = 0;
  let unallocatedEntriesCount = 0;

  // 1. Allocate purchase invoices (in SAR, VAT-inclusive gross spend)
  const monthPurchases = orgInvoices.filter((inv) => {
    if (inv.direction !== 'purchase') return false;
    if (!includePendingPurchases && inv.status === 'pending_review') {
      return false;
    }
    return (inv.issueDate || inv.createdAt || '').slice(0, 7) === activeMonthKey;
  });

  const matchCategoryForText = (haystack: string): ExpenseBudgetCategory | null => {
    const norm = haystack.toLowerCase();
    for (const b of purchaseBudgets) {
      const tokens = normalizeMatchTokens(b);
      if (tokens.some((tok) => norm.includes(tok))) {
        return b;
      }
    }
    for (const b of operatingBudgets) {
      const tokens = normalizeMatchTokens(b);
      if (tokens.some((tok) => norm.includes(tok))) {
        return b;
      }
    }
    return null;
  };

  for (const inv of monthPurchases) {
    const invGross = Math.max(
      0,
      round2(
        inv.totalAmount ??
          (typeof inv.subtotal === 'number'
            ? inv.subtotal + (inv.vatAmount ?? round2(inv.subtotal * vatRate))
            : 0)
      )
    );
    if (invGross <= 0) continue;

    const lines = invoiceItems.filter((ii) => ii.invoiceId === inv.id);
    if (lines.length === 0) {
      const matched = matchCategoryForText(
        `${inv.partyName} ${inv.invoiceNumber} ${inv.reviewReason || ''}`
      );
      if (matched) {
        actualByBudgetId.set(
          matched.id,
          round2((actualByBudgetId.get(matched.id) || 0) + invGross)
        );
        countByBudgetId.set(
          matched.id,
          (countByBudgetId.get(matched.id) || 0) + 1
        );
      } else {
        unallocatedPurchasesSar = round2(unallocatedPurchasesSar + invGross);
        unallocatedEntriesCount += 1;
      }
      continue;
    }

    const lineAmounts: number[] = new Array(lines.length).fill(0);
    const knownIndices: number[] = [];
    const nullIndices: number[] = [];
    let knownLinesSum = 0;

    lines.forEach((line, idx) => {
      if (
        typeof line.lineTotal === 'number' &&
        Number.isFinite(line.lineTotal) &&
        line.lineTotal > 0
      ) {
        knownIndices.push(idx);
        knownLinesSum += line.lineTotal;
      } else {
        nullIndices.push(idx);
      }
    });

    if (nullIndices.length === 0 && knownLinesSum > 0) {
      let running = 0;
      knownIndices.forEach((idx, pos) => {
        if (pos === knownIndices.length - 1) {
          lineAmounts[idx] = Math.max(0, round2(invGross - running));
        } else {
          const share = round2(
            invGross * ((lines[idx].lineTotal || 0) / knownLinesSum)
          );
          lineAmounts[idx] = share;
          running = round2(running + share);
        }
      });
    } else if (knownIndices.length > 0 && nullIndices.length > 0) {
      let allocatedKnown = 0;
      const vatMult =
        knownLinesSum * (1 + vatRate) <= invGross + 0.05 ? 1 + vatRate : 1;
      for (const idx of knownIndices) {
        const share = Math.min(
          round2(invGross - allocatedKnown),
          round2((lines[idx].lineTotal || 0) * vatMult)
        );
        lineAmounts[idx] = share;
        allocatedKnown = round2(allocatedKnown + share);
      }
      const remainingForNulls = Math.max(0, round2(invGross - allocatedKnown));
      const eachNull = round2(remainingForNulls / nullIndices.length);
      let nullRunning = 0;
      nullIndices.forEach((idx, pos) => {
        if (pos === nullIndices.length - 1) {
          lineAmounts[idx] = Math.max(
            0,
            round2(remainingForNulls - nullRunning)
          );
        } else {
          lineAmounts[idx] = eachNull;
          nullRunning = round2(nullRunning + eachNull);
        }
      });
    } else {
      const equalShare = round2(invGross / lines.length);
      let running = 0;
      lines.forEach((_, idx) => {
        if (idx === lines.length - 1) {
          lineAmounts[idx] = Math.max(0, round2(invGross - running));
        } else {
          lineAmounts[idx] = equalShare;
          running = round2(running + equalShare);
        }
      });
    }

    lines.forEach((line, idx) => {
      const amount = lineAmounts[idx];
      if (amount <= 0) return;
      const matched = matchCategoryForText(
        `${line.itemId || ''} ${line.description} ${inv.partyName}`
      );
      if (matched) {
        actualByBudgetId.set(
          matched.id,
          round2((actualByBudgetId.get(matched.id) || 0) + amount)
        );
        countByBudgetId.set(
          matched.id,
          (countByBudgetId.get(matched.id) || 0) + 1
        );
      } else {
        unallocatedPurchasesSar = round2(unallocatedPurchasesSar + amount);
        unallocatedEntriesCount += 1;
      }
    });
  }

  // 2. Allocate monthly gateway fees + fee VAT
  const monthPayments = orgPayments.filter((p) => {
    const invMk = invoiceMonthMap.get(p.invoiceId);
    const paidMk = p.paidAt ? p.paidAt.slice(0, 7) : undefined;
    return (invMk || paidMk) === activeMonthKey;
  });
  const totalGatewayFeesSar = round2(
    monthPayments.reduce((s, p) => s + p.gatewayFee + p.feeVat, 0)
  );
  if (totalGatewayFeesSar > 0) {
    if (gatewayBudgets.length > 0) {
      const target = gatewayBudgets[0];
      actualByBudgetId.set(
        target.id,
        round2((actualByBudgetId.get(target.id) || 0) + totalGatewayFeesSar)
      );
      countByBudgetId.set(
        target.id,
        (countByBudgetId.get(target.id) || 0) + monthPayments.length
      );
    } else {
      unallocatedPurchasesSar = round2(
        unallocatedPurchasesSar + totalGatewayFeesSar
      );
      unallocatedEntriesCount += monthPayments.length;
    }
  }

  const buildBurnItem = (
    b: ExpenseBudgetCategory,
    actualSpentSar: number,
    matchedEntriesCount: number,
    isUnallocatedFallback = false
  ): ExpenseBudgetBurnItem => {
    const monthlyLimitSar = Math.max(0, round2(b.monthlyLimitSar));
    const remainingSar = round2(monthlyLimitSar - actualSpentSar);
    const burnRatePct =
      monthlyLimitSar > 0
        ? round2((actualSpentSar / monthlyLimitSar) * 100)
        : actualSpentSar > 0
        ? 100
        : 0;
    const dailyBurnRateSar = round2(
      actualSpentSar / Math.max(1, elapsedDays)
    );
    const projectedMonthEndSar = round2(dailyBurnRateSar * totalDaysInMonth);
    const projectedBurnRatePct =
      monthlyLimitSar > 0
        ? round2((projectedMonthEndSar / monthlyLimitSar) * 100)
        : null;
    const status = classifyBurnStatus(actualSpentSar, monthlyLimitSar);

    return {
      budgetId: b.id,
      name: b.name,
      sourceType: b.sourceType,
      keywords: b.keywords,
      monthlyLimitSar,
      actualSpentSar: round2(actualSpentSar),
      remainingSar,
      burnRatePct,
      dailyBurnRateSar,
      projectedMonthEndSar,
      projectedBurnRatePct,
      matchedEntriesCount,
      status,
      isUnallocatedFallback,
    };
  };

  const items: ExpenseBudgetBurnItem[] = budgets.map((b) =>
    buildBurnItem(
      b,
      actualByBudgetId.get(b.id) || 0,
      countByBudgetId.get(b.id) || 0
    )
  );

  if (unallocatedPurchasesSar > 0) {
    items.push(
      buildBurnItem(
        {
          id: 'unallocated_expenses',
          name: 'مصروفات ومشتريات غير مصنفة ضمن ميزانية',
          monthlyLimitSar: 0,
          sourceType: 'purchases',
          keywords: [],
        },
        unallocatedPurchasesSar,
        unallocatedEntriesCount,
        true
      )
    );
  }

  const totalMonthlyBudgetSar = round2(
    budgets.reduce((s, b) => s + Math.max(0, b.monthlyLimitSar), 0)
  );
  const totalActualExpensesSar = round2(
    items.reduce((s, item) => s + item.actualSpentSar, 0)
  );
  const remainingBudgetSar = round2(
    totalMonthlyBudgetSar - totalActualExpensesSar
  );
  const overallBurnRatePct =
    totalMonthlyBudgetSar > 0
      ? round2((totalActualExpensesSar / totalMonthlyBudgetSar) * 100)
      : totalActualExpensesSar > 0
      ? 100
      : 0;
  const dailyOverallBurnRateSar = round2(
    totalActualExpensesSar / Math.max(1, elapsedDays)
  );
  const projectedMonthEndTotalSar = round2(
    dailyOverallBurnRateSar * totalDaysInMonth
  );
  const projectedOverallBurnRatePct =
    totalMonthlyBudgetSar > 0
      ? round2((projectedMonthEndTotalSar / totalMonthlyBudgetSar) * 100)
      : null;

  const overallStatus = classifyBurnStatus(
    totalActualExpensesSar,
    totalMonthlyBudgetSar
  );

  return {
    monthKey: activeMonthKey,
    monthLabelAr: monthMeta.full,
    availableMonths,
    elapsedDays,
    totalDaysInMonth,
    monthProgressPct,
    totalMonthlyBudgetSar,
    totalActualExpensesSar,
    remainingBudgetSar,
    overallBurnRatePct,
    dailyOverallBurnRateSar,
    projectedMonthEndTotalSar,
    projectedOverallBurnRatePct,
    overallStatus,
    healthyCount: items.filter((i) => i.status === 'healthy').length,
    warningCount: items.filter((i) => i.status === 'warning').length,
    exceededCount: items.filter((i) => i.status === 'exceeded').length,
    unbudgetedCount: items.filter((i) => i.status === 'unbudgeted').length,
    items,
  };
}

/**
 * Returns the immediately preceding calendar month key (YYYY-MM).
 */
export function getPreviousCalendarMonthKey(monthKey: string): string {
  const [yStr, mStr] = monthKey.split('-');
  const year = Number(yStr) || 2026;
  const month = Number(mStr) || 1;
  if (month <= 1) {
    return `${year - 1}-12`;
  }
  return `${year}-${String(month - 1).padStart(2, '0')}`;
}

/**
 * Computes a month-over-month (MoM) budget performance comparison for the active month
 * directly against its immediately preceding calendar month (per-category & overall).
 * Falls back to historical monthly benchmarks for the prior month only when no live
 * ledger purchases/payments exist in that prior month.
 */
export function computeExpenseBudgetMoMComparison(params: {
  org: Organization;
  invoices: Invoice[];
  invoiceItems: InvoiceItem[];
  payments: Payment[];
  monthKey?: string;
  includePendingPurchases?: boolean;
}): ExpenseBudgetMoMComparison {
  const {
    org,
    invoices,
    invoiceItems,
    payments,
    monthKey,
    includePendingPurchases = true,
  } = params;

  const current = computeExpenseBudgetBurnRate({
    org,
    invoices,
    invoiceItems,
    payments,
    monthKey,
    includePendingPurchases,
  });

  const previousMonthKey = getPreviousCalendarMonthKey(current.monthKey);
  const previousMonthLabelAr = formatArabicMonthYear(previousMonthKey).full;

  const orgInvoices = invoices.filter(
    (i) => i.orgId === org.id && i.status !== 'disputed'
  );
  const orgPayments = payments.filter((p) => p.orgId === org.id);

  const invoiceMonthMap = new Map<string, string>();
  for (const inv of orgInvoices) {
    const mk = (inv.issueDate || inv.createdAt || '').slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(mk)) {
      invoiceMonthMap.set(inv.id, mk);
    }
  }

  const hasLivePrevPurchases = orgInvoices.some((inv) => {
    if (inv.direction !== 'purchase') return false;
    if (!includePendingPurchases && inv.status === 'pending_review') {
      return false;
    }
    return (inv.issueDate || inv.createdAt || '').slice(0, 7) === previousMonthKey;
  });

  const hasLivePrevPayments = orgPayments.some((p) => {
    const invMk = invoiceMonthMap.get(p.invoiceId);
    const paidMk = p.paidAt ? p.paidAt.slice(0, 7) : undefined;
    return (invMk || paidMk) === previousMonthKey;
  });

  const basePrevious = computeExpenseBudgetBurnRate({
    org,
    invoices,
    invoiceItems,
    payments,
    monthKey: previousMonthKey,
    includePendingPurchases,
  });

  const benchmark = (org.historicalMonthlyBenchmarks || []).find(
    (b) => b.monthKey === previousMonthKey
  );

  let previousItems = basePrevious.items;
  let previousTotalActualSar = basePrevious.totalActualExpensesSar;
  let previousBurnRatePct = basePrevious.overallBurnRatePct;
  let previousRemainingSar = basePrevious.remainingBudgetSar;
  let previousExceededCount = basePrevious.exceededCount;
  let previousDataSource: ExpenseBudgetMoMComparison['previousDataSource'] =
    hasLivePrevPurchases || hasLivePrevPayments || basePrevious.totalActualExpensesSar > 0
      ? 'live_ledger'
      : 'none';

  if (!hasLivePrevPurchases && !hasLivePrevPayments && benchmark) {
    previousDataSource = 'historical_benchmark';
    const purchaseItems = basePrevious.items.filter(
      (i) => !i.isUnallocatedFallback && i.sourceType === 'purchases'
    );
    const totalPurchaseCaps = purchaseItems.reduce(
      (sum, i) => sum + Math.max(0, i.monthlyLimitSar),
      0
    );
    const gatewayItem = basePrevious.items.find(
      (i) => !i.isUnallocatedFallback && i.sourceType === 'gateway_fees'
    );

    const cloned = basePrevious.items.map((item) => ({ ...item }));
    const benchPurchases = Math.max(0, round2(benchmark.purchasesSar));
    const benchFees = Math.max(0, round2(benchmark.gatewayFeesSar || 0));

    if (benchPurchases > 0) {
      if (purchaseItems.length > 0 && totalPurchaseCaps > 0) {
        let allocated = 0;
        const purchaseTargets = cloned.filter(
          (i) => !i.isUnallocatedFallback && i.sourceType === 'purchases'
        );
        purchaseTargets.forEach((target, idx) => {
          const share =
            idx === purchaseTargets.length - 1
              ? Math.max(0, round2(benchPurchases - allocated))
              : round2(
                  benchPurchases *
                    (Math.max(0, target.monthlyLimitSar) / totalPurchaseCaps)
                );
          allocated = round2(allocated + share);
          target.actualSpentSar = share;
          target.remainingSar = round2(target.monthlyLimitSar - share);
          target.burnRatePct =
            target.monthlyLimitSar > 0
              ? round2((share / target.monthlyLimitSar) * 100)
              : 100;
          target.status = classifyBurnStatus(share, target.monthlyLimitSar);
        });
      } else {
        cloned.push({
          budgetId: 'unallocated_expenses',
          name: 'مصروفات ومشتريات غير مصنفة ضمن ميزانية',
          sourceType: 'purchases',
          keywords: [],
          monthlyLimitSar: 0,
          actualSpentSar: benchPurchases,
          remainingSar: round2(-benchPurchases),
          burnRatePct: 100,
          dailyBurnRateSar: round2(benchPurchases / 30),
          projectedMonthEndSar: benchPurchases,
          projectedBurnRatePct: null,
          matchedEntriesCount: 1,
          status: 'unbudgeted',
          isUnallocatedFallback: true,
        });
      }
    }

    if (benchFees > 0 && gatewayItem) {
      const target = cloned.find((i) => i.budgetId === gatewayItem.budgetId);
      if (target) {
        target.actualSpentSar = benchFees;
        target.remainingSar = round2(target.monthlyLimitSar - benchFees);
        target.burnRatePct =
          target.monthlyLimitSar > 0
            ? round2((benchFees / target.monthlyLimitSar) * 100)
            : 100;
        target.status = classifyBurnStatus(benchFees, target.monthlyLimitSar);
      }
    }

    previousItems = cloned;
    previousTotalActualSar = round2(
      cloned.reduce((s, i) => s + i.actualSpentSar, 0)
    );
    previousRemainingSar = round2(
      current.totalMonthlyBudgetSar - previousTotalActualSar
    );
    previousBurnRatePct =
      current.totalMonthlyBudgetSar > 0
        ? round2((previousTotalActualSar / current.totalMonthlyBudgetSar) * 100)
        : previousTotalActualSar > 0
        ? 100
        : 0;
    previousExceededCount = cloned.filter((i) => i.status === 'exceeded').length;
  }

  const currentById = new Map(current.items.map((i) => [i.budgetId, i]));
  const previousById = new Map(previousItems.map((i) => [i.budgetId, i]));

  const orderedIds: string[] = [];
  for (const item of current.items) {
    if (!orderedIds.includes(item.budgetId)) orderedIds.push(item.budgetId);
  }
  for (const item of previousItems) {
    if (!orderedIds.includes(item.budgetId)) orderedIds.push(item.budgetId);
  }

  const categories: ExpenseBudgetMoMCategoryItem[] = orderedIds.map((id) => {
    const cur = currentById.get(id);
    const prev = previousById.get(id);
    const ref = cur || prev!;

    const currentActualSar = cur ? cur.actualSpentSar : 0;
    const previousActualSar = prev ? prev.actualSpentSar : 0;
    const monthlyLimitSar = cur ? cur.monthlyLimitSar : prev!.monthlyLimitSar;
    const deltaSar = round2(currentActualSar - previousActualSar);
    const deltaPct =
      previousActualSar > 0
        ? round2((deltaSar / previousActualSar) * 100)
        : null;

    const currentBurnRatePct = cur ? cur.burnRatePct : 0;
    const previousBurnRatePct = prev ? prev.burnRatePct : 0;
    const burnRateDeltaPctPts = round2(currentBurnRatePct - previousBurnRatePct);

    let trend: ExpenseBudgetMoMCategoryItem['trend'];
    if (previousActualSar <= 0.01 && currentActualSar > 0.01) {
      trend = 'new_spend';
    } else if (Math.abs(deltaSar) < 0.01) {
      trend = 'unchanged';
    } else if (deltaSar < 0) {
      trend = 'decreased';
    } else {
      trend = 'increased';
    }

    return {
      budgetId: id,
      name: ref.name,
      sourceType: ref.sourceType,
      monthlyLimitSar,
      currentActualSar,
      previousActualSar,
      deltaSar,
      deltaPct,
      currentBurnRatePct,
      previousBurnRatePct,
      burnRateDeltaPctPts,
      currentStatus: cur ? cur.status : 'healthy',
      previousStatus: prev ? prev.status : 'healthy',
      trend,
      isUnallocatedFallback: ref.isUnallocatedFallback,
    };
  });

  const totalDeltaSar = round2(
    current.totalActualExpensesSar - previousTotalActualSar
  );
  const totalDeltaPct =
    previousTotalActualSar > 0
      ? round2((totalDeltaSar / previousTotalActualSar) * 100)
      : null;
  const burnRateDeltaPctPts = round2(
    current.overallBurnRatePct - previousBurnRatePct
  );
  const headroomDeltaSar = round2(
    current.remainingBudgetSar - previousRemainingSar
  );

  const improvedCategoriesCount = categories.filter(
    (c) => c.deltaSar < -0.01
  ).length;
  const worsenedCategoriesCount = categories.filter(
    (c) => c.deltaSar > 0.01
  ).length;

  return {
    currentMonthKey: current.monthKey,
    currentMonthLabelAr: current.monthLabelAr,
    previousMonthKey,
    previousMonthLabelAr,
    previousDataSource,
    totalMonthlyBudgetSar: current.totalMonthlyBudgetSar,
    currentTotalActualSar: current.totalActualExpensesSar,
    previousTotalActualSar,
    totalDeltaSar,
    totalDeltaPct,
    currentBurnRatePct: current.overallBurnRatePct,
    previousBurnRatePct,
    burnRateDeltaPctPts,
    currentRemainingSar: current.remainingBudgetSar,
    previousRemainingSar,
    headroomDeltaSar,
    currentExceededCount: current.exceededCount,
    previousExceededCount,
    improvedCategoriesCount,
    worsenedCategoriesCount,
    categories,
  };
}

const QUARTER_ORDINALS_AR: Record<number, { name: string; span: string }> = {
  1: { name: 'الربع الأول', span: 'يناير - مارس' },
  2: { name: 'الربع الثاني', span: 'أبريل - يونيو' },
  3: { name: 'الربع الثالث', span: 'يوليو - سبتمبر' },
  4: { name: 'الربع الرابع', span: 'أكتوبر - ديسمبر' },
};

export function getQuarterKeyFromMonthKey(monthKey: string): string {
  const [yStr, mStr] = monthKey.split('-');
  const year = Number(yStr) || 2026;
  const month = Math.max(1, Math.min(12, Number(mStr) || 12));
  const q = Math.ceil(month / 3);
  return `${year}-Q${q}`;
}

export function getPreviousQuarterKey(quarterKey: string): string {
  const match = /^(\d{4})-Q([1-4])$/.exec(quarterKey);
  const year = match ? Number(match[1]) : 2026;
  const q = match ? Number(match[2]) : 4;
  if (q <= 1) {
    return `${year - 1}-Q4`;
  }
  return `${year}-Q${q - 1}`;
}

export function getQuarterMonths(quarterKey: string): [string, string, string] {
  const match = /^(\d{4})-Q([1-4])$/.exec(quarterKey);
  const year = match ? Number(match[1]) : 2026;
  const q = match ? Number(match[2]) : 4;
  const startMonth = (q - 1) * 3 + 1;
  return [
    `${year}-${String(startMonth).padStart(2, '0')}`,
    `${year}-${String(startMonth + 1).padStart(2, '0')}`,
    `${year}-${String(startMonth + 2).padStart(2, '0')}`,
  ];
}

export function formatArabicQuarterLabel(quarterKey: string): string {
  const match = /^(\d{4})-Q([1-4])$/.exec(quarterKey);
  const year = match ? Number(match[1]) : 2026;
  const q = match ? Number(match[2]) : 4;
  const meta = QUARTER_ORDINALS_AR[q] || QUARTER_ORDINALS_AR[4];
  return `${meta.name} ${year} (${meta.span})`;
}

function resolveSingleMonthBurnWithBenchmark(params: {
  org: Organization;
  invoices: Invoice[];
  invoiceItems: InvoiceItem[];
  payments: Payment[];
  monthKey: string;
  includePendingPurchases: boolean;
}): {
  monthKey: string;
  monthLabelAr: string;
  totalMonthlyBudgetSar: number;
  totalActualSar: number;
  items: ExpenseBudgetBurnItem[];
  source: 'live_ledger' | 'historical_benchmark' | 'none';
} {
  const { org, invoices, invoiceItems, payments, monthKey, includePendingPurchases } =
    params;
  const base = computeExpenseBudgetBurnRate({
    org,
    invoices,
    invoiceItems,
    payments,
    monthKey,
    includePendingPurchases,
  });

  const orgInvoices = invoices.filter(
    (i) => i.orgId === org.id && i.status !== 'disputed'
  );
  const orgPayments = payments.filter((p) => p.orgId === org.id);
  const invoiceMonthMap = new Map<string, string>();
  for (const inv of orgInvoices) {
    const mk = (inv.issueDate || inv.createdAt || '').slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(mk)) {
      invoiceMonthMap.set(inv.id, mk);
    }
  }

  const hasLivePurchases = orgInvoices.some((inv) => {
    if (inv.direction !== 'purchase') return false;
    if (!includePendingPurchases && inv.status === 'pending_review') {
      return false;
    }
    return (inv.issueDate || inv.createdAt || '').slice(0, 7) === monthKey;
  });

  const hasLivePayments = orgPayments.some((p) => {
    const invMk = invoiceMonthMap.get(p.invoiceId);
    const paidMk = p.paidAt ? p.paidAt.slice(0, 7) : undefined;
    return (invMk || paidMk) === monthKey;
  });

  const benchmark = (org.historicalMonthlyBenchmarks || []).find(
    (b) => b.monthKey === monthKey
  );

  if (!hasLivePurchases && !hasLivePayments && benchmark) {
    const purchaseItems = base.items.filter(
      (i) => !i.isUnallocatedFallback && i.sourceType === 'purchases'
    );
    const totalPurchaseCaps = purchaseItems.reduce(
      (sum, i) => sum + Math.max(0, i.monthlyLimitSar),
      0
    );
    const gatewayItem = base.items.find(
      (i) => !i.isUnallocatedFallback && i.sourceType === 'gateway_fees'
    );

    const cloned = base.items.map((item) => ({ ...item }));
    const benchPurchases = Math.max(0, round2(benchmark.purchasesSar));
    const benchFees = Math.max(0, round2(benchmark.gatewayFeesSar || 0));

    if (benchPurchases > 0) {
      if (purchaseItems.length > 0 && totalPurchaseCaps > 0) {
        let allocated = 0;
        const purchaseTargets = cloned.filter(
          (i) => !i.isUnallocatedFallback && i.sourceType === 'purchases'
        );
        purchaseTargets.forEach((target, idx) => {
          const share =
            idx === purchaseTargets.length - 1
              ? Math.max(0, round2(benchPurchases - allocated))
              : round2(
                  benchPurchases *
                    (Math.max(0, target.monthlyLimitSar) / totalPurchaseCaps)
                );
          allocated = round2(allocated + share);
          target.actualSpentSar = share;
          target.remainingSar = round2(target.monthlyLimitSar - share);
          target.burnRatePct =
            target.monthlyLimitSar > 0
              ? round2((share / target.monthlyLimitSar) * 100)
              : 100;
          target.status = classifyBurnStatus(share, target.monthlyLimitSar);
        });
      } else {
        cloned.push({
          budgetId: 'unallocated_expenses',
          name: 'مصروفات ومشتريات غير مصنفة ضمن ميزانية',
          sourceType: 'purchases',
          keywords: [],
          monthlyLimitSar: 0,
          actualSpentSar: benchPurchases,
          remainingSar: round2(-benchPurchases),
          burnRatePct: 100,
          dailyBurnRateSar: round2(benchPurchases / 30),
          projectedMonthEndSar: benchPurchases,
          projectedBurnRatePct: null,
          matchedEntriesCount: 1,
          status: 'unbudgeted',
          isUnallocatedFallback: true,
        });
      }
    }

    if (benchFees > 0 && gatewayItem) {
      const target = cloned.find((i) => i.budgetId === gatewayItem.budgetId);
      if (target) {
        target.actualSpentSar = benchFees;
        target.remainingSar = round2(target.monthlyLimitSar - benchFees);
        target.burnRatePct =
          target.monthlyLimitSar > 0
            ? round2((benchFees / target.monthlyLimitSar) * 100)
            : 100;
        target.status = classifyBurnStatus(benchFees, target.monthlyLimitSar);
      }
    }

    const totalActualSar = round2(
      cloned.reduce((s, i) => s + i.actualSpentSar, 0)
    );
    return {
      monthKey: base.monthKey,
      monthLabelAr: base.monthLabelAr,
      totalMonthlyBudgetSar: base.totalMonthlyBudgetSar,
      totalActualSar,
      items: cloned,
      source: 'historical_benchmark',
    };
  }

  return {
    monthKey: base.monthKey,
    monthLabelAr: base.monthLabelAr,
    totalMonthlyBudgetSar: base.totalMonthlyBudgetSar,
    totalActualSar: base.totalActualExpensesSar,
    items: base.items,
    source:
      hasLivePurchases || hasLivePayments || base.totalActualExpensesSar > 0
        ? 'live_ledger'
        : 'none',
  };
}

/**
 * Computes a Quarter-over-Quarter (QoQ) budget performance comparison for the active/selected
 * quarter directly against its immediately preceding quarter (per-category, 3-month rhythm, & overall).
 */
export function computeExpenseBudgetQoQComparison(params: {
  org: Organization;
  invoices: Invoice[];
  invoiceItems: InvoiceItem[];
  payments: Payment[];
  quarterKey?: string;
  includePendingPurchases?: boolean;
}): ExpenseBudgetQoQComparison {
  const {
    org,
    invoices,
    invoiceItems,
    payments,
    quarterKey,
    includePendingPurchases = true,
  } = params;

  const orgInvoices = invoices.filter(
    (i) => i.orgId === org.id && i.status !== 'disputed'
  );
  const orgPayments = payments.filter((p) => p.orgId === org.id);

  const quarterSet = new Set<string>();
  for (const inv of orgInvoices) {
    const mk = (inv.issueDate || inv.createdAt || '').slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(mk)) {
      quarterSet.add(getQuarterKeyFromMonthKey(mk));
    }
  }
  for (const p of orgPayments) {
    const mk = (p.paidAt || '').slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(mk)) {
      quarterSet.add(getQuarterKeyFromMonthKey(mk));
    }
  }
  for (const b of org.historicalMonthlyBenchmarks || []) {
    if (/^\d{4}-\d{2}$/.test(b.monthKey)) {
      quarterSet.add(getQuarterKeyFromMonthKey(b.monthKey));
    }
  }

  const sortedQuarters = Array.from(quarterSet).sort((a, b) =>
    b.localeCompare(a)
  );
  if (sortedQuarters.length === 0) {
    sortedQuarters.push(
      getQuarterKeyFromMonthKey(new Date().toISOString().slice(0, 7))
    );
  }

  const activeQuarterKey =
    quarterKey && /^\d{4}-Q[1-4]$/.test(quarterKey)
      ? quarterKey
      : sortedQuarters[0];

  if (!sortedQuarters.includes(activeQuarterKey)) {
    sortedQuarters.unshift(activeQuarterKey);
    sortedQuarters.sort((a, b) => b.localeCompare(a));
  }

  const previousQuarterKey = getPreviousQuarterKey(activeQuarterKey);
  const currentMonthKeys = getQuarterMonths(activeQuarterKey);
  const previousMonthKeys = getQuarterMonths(previousQuarterKey);

  const currentMonths = currentMonthKeys.map((mk) =>
    resolveSingleMonthBurnWithBenchmark({
      org,
      invoices,
      invoiceItems,
      payments,
      monthKey: mk,
      includePendingPurchases,
    })
  );
  const previousMonths = previousMonthKeys.map((mk) =>
    resolveSingleMonthBurnWithBenchmark({
      org,
      invoices,
      invoiceItems,
      payments,
      monthKey: mk,
      includePendingPurchases,
    })
  );

  const prevSources = new Set(
    previousMonths.map((m) => m.source).filter((s) => s !== 'none')
  );
  const previousDataSource: ExpenseBudgetQoQComparison['previousDataSource'] =
    prevSources.size === 0
      ? 'none'
      : prevSources.size > 1
      ? 'mixed'
      : prevSources.has('live_ledger')
      ? 'live_ledger'
      : 'historical_benchmark';

  const budgets = org.expenseBudgets || [];
  const totalQuarterlyBudgetSar = round2(
    budgets.reduce((s, b) => s + Math.max(0, b.monthlyLimitSar), 0) * 3
  );

  const aggregateQuarterItems = (
    monthResults: typeof currentMonths
  ): Map<
    string,
    {
      budgetId: string;
      name: string;
      sourceType: ExpenseBudgetBurnItem['sourceType'];
      quarterlyLimitSar: number;
      actualSar: number;
      isUnallocatedFallback?: boolean;
    }
  > => {
    const map = new Map<
      string,
      {
        budgetId: string;
        name: string;
        sourceType: ExpenseBudgetBurnItem['sourceType'];
        quarterlyLimitSar: number;
        actualSar: number;
        isUnallocatedFallback?: boolean;
      }
    >();

    for (const b of budgets) {
      map.set(b.id, {
        budgetId: b.id,
        name: b.name,
        sourceType: b.sourceType,
        quarterlyLimitSar: round2(Math.max(0, b.monthlyLimitSar) * 3),
        actualSar: 0,
      });
    }

    for (const monthRes of monthResults) {
      for (const item of monthRes.items) {
        const existing = map.get(item.budgetId);
        if (existing) {
          existing.actualSar = round2(existing.actualSar + item.actualSpentSar);
        } else {
          map.set(item.budgetId, {
            budgetId: item.budgetId,
            name: item.name,
            sourceType: item.sourceType,
            quarterlyLimitSar: round2(Math.max(0, item.monthlyLimitSar) * 3),
            actualSar: round2(item.actualSpentSar),
            isUnallocatedFallback: item.isUnallocatedFallback,
          });
        }
      }
    }

    return map;
  };

  const currentMap = aggregateQuarterItems(currentMonths);
  const previousMap = aggregateQuarterItems(previousMonths);

  const orderedIds: string[] = [];
  for (const id of currentMap.keys()) orderedIds.push(id);
  for (const id of previousMap.keys()) {
    if (!orderedIds.includes(id)) orderedIds.push(id);
  }

  const categories: ExpenseBudgetQoQCategoryItem[] = orderedIds.map((id) => {
    const cur = currentMap.get(id);
    const prev = previousMap.get(id);
    const ref = cur || prev!;

    const quarterlyLimitSar = ref.quarterlyLimitSar;
    const currentActualSar = cur ? cur.actualSar : 0;
    const previousActualSar = prev ? prev.actualSar : 0;
    const deltaSar = round2(currentActualSar - previousActualSar);
    const deltaPct =
      previousActualSar > 0
        ? round2((deltaSar / previousActualSar) * 100)
        : null;

    const currentBurnRatePct =
      quarterlyLimitSar > 0
        ? round2((currentActualSar / quarterlyLimitSar) * 100)
        : currentActualSar > 0
        ? 100
        : 0;
    const previousBurnRatePct =
      quarterlyLimitSar > 0
        ? round2((previousActualSar / quarterlyLimitSar) * 100)
        : previousActualSar > 0
        ? 100
        : 0;
    const burnRateDeltaPctPts = round2(currentBurnRatePct - previousBurnRatePct);

    let trend: ExpenseBudgetQoQCategoryItem['trend'];
    if (previousActualSar <= 0.01 && currentActualSar > 0.01) {
      trend = 'new_spend';
    } else if (Math.abs(deltaSar) < 0.01) {
      trend = 'unchanged';
    } else if (deltaSar < 0) {
      trend = 'decreased';
    } else {
      trend = 'increased';
    }

    return {
      budgetId: id,
      name: ref.name,
      sourceType: ref.sourceType,
      quarterlyLimitSar,
      currentActualSar,
      previousActualSar,
      deltaSar,
      deltaPct,
      currentBurnRatePct,
      previousBurnRatePct,
      burnRateDeltaPctPts,
      currentStatus: classifyBurnStatus(currentActualSar, quarterlyLimitSar),
      previousStatus: classifyBurnStatus(previousActualSar, quarterlyLimitSar),
      trend,
      isUnallocatedFallback: ref.isUnallocatedFallback,
    };
  });

  const currentTotalActualSar = round2(
    categories.reduce((s, c) => s + c.currentActualSar, 0)
  );
  const previousTotalActualSar = round2(
    categories.reduce((s, c) => s + c.previousActualSar, 0)
  );
  const totalDeltaSar = round2(currentTotalActualSar - previousTotalActualSar);
  const totalDeltaPct =
    previousTotalActualSar > 0
      ? round2((totalDeltaSar / previousTotalActualSar) * 100)
      : null;

  const currentBurnRatePct =
    totalQuarterlyBudgetSar > 0
      ? round2((currentTotalActualSar / totalQuarterlyBudgetSar) * 100)
      : currentTotalActualSar > 0
      ? 100
      : 0;
  const previousBurnRatePct =
    totalQuarterlyBudgetSar > 0
      ? round2((previousTotalActualSar / totalQuarterlyBudgetSar) * 100)
      : previousTotalActualSar > 0
      ? 100
      : 0;
  const burnRateDeltaPctPts = round2(currentBurnRatePct - previousBurnRatePct);

  const currentRemainingSar = round2(
    totalQuarterlyBudgetSar - currentTotalActualSar
  );
  const previousRemainingSar = round2(
    totalQuarterlyBudgetSar - previousTotalActualSar
  );
  const headroomDeltaSar = round2(currentRemainingSar - previousRemainingSar);

  const offsetLabels = ['الشهر الأول', 'الشهر الثاني', 'الشهر الثالث'];
  const monthlyBreakdown = [0, 1, 2].map((idx) => ({
    offsetLabelAr: offsetLabels[idx],
    currentMonthKey: currentMonths[idx].monthKey,
    currentMonthLabelAr: currentMonths[idx].monthLabelAr,
    currentActualSar: currentMonths[idx].totalActualSar,
    previousMonthKey: previousMonths[idx].monthKey,
    previousMonthLabelAr: previousMonths[idx].monthLabelAr,
    previousActualSar: previousMonths[idx].totalActualSar,
  }));

  return {
    currentQuarterKey: activeQuarterKey,
    currentQuarterLabelAr: formatArabicQuarterLabel(activeQuarterKey),
    previousQuarterKey,
    previousQuarterLabelAr: formatArabicQuarterLabel(previousQuarterKey),
    availableQuarters: sortedQuarters.map((qk) => ({
      quarterKey: qk,
      quarterLabelAr: formatArabicQuarterLabel(qk),
    })),
    currentMonthKeys,
    previousMonthKeys,
    previousDataSource,
    totalQuarterlyBudgetSar,
    currentTotalActualSar,
    previousTotalActualSar,
    totalDeltaSar,
    totalDeltaPct,
    currentBurnRatePct,
    previousBurnRatePct,
    burnRateDeltaPctPts,
    currentRemainingSar,
    previousRemainingSar,
    headroomDeltaSar,
    currentExceededCount: categories.filter(
      (c) => c.currentStatus === 'exceeded'
    ).length,
    previousExceededCount: categories.filter(
      (c) => c.previousStatus === 'exceeded'
    ).length,
    improvedCategoriesCount: categories.filter((c) => c.deltaSar < -0.01).length,
    worsenedCategoriesCount: categories.filter((c) => c.deltaSar > 0.01).length,
    monthlyBreakdown,
    categories,
  };
}

export const ARABIC_WEEKDAY_LABELS: Record<ReportWeekday, string> = {
  0: 'الأحد',
  1: 'الإثنين',
  2: 'الثلاثاء',
  3: 'الأربعاء',
  4: 'الخميس',
  5: 'الجمعة',
  6: 'السبت',
};

export const SUPPORTED_REPORT_TIMEZONES: Array<{
  value: string;
  labelAr: string;
}> = [
  { value: 'Asia/Riyadh', labelAr: 'توقيت الرياض (AST · UTC+3)' },
  { value: 'Asia/Dubai', labelAr: 'توقيت دبي (GST · UTC+4)' },
  { value: 'UTC', labelAr: 'التوقيت العالمي (UTC)' },
];

export const DEFAULT_WHATSAPP_REPORT_SCHEDULE: WhatsAppReportSchedule = {
  enabled: false,
  cfoName: 'المدير المالي',
  cfoPhone: '+966500000000',
  frequency: 'daily',
  dayOfWeek: 0,
  sendTime: '08:30',
  timezone: 'Asia/Riyadh',
  sections: {
    includeSalesSummary: true,
    includePurchasesAndAlerts: true,
    includeReconciliationStatus: true,
    includeBudgetBurnRate: true,
  },
};

export function isValidWhatsAppPhone(raw: string): boolean {
  const digits = (raw || '').replace(/[\s()-]/g, '');
  return /^\+?\d{9,15}$/.test(digits);
}

export function normalizeSendTime(raw?: string): string {
  const trimmed = (raw || '').trim();
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(trimmed);
  if (!match) return '08:30';
  return `${match[1].padStart(2, '0')}:${match[2]}`;
}

export function normalizeReportTimezone(raw?: string): string {
  const candidate = (raw || '').trim() || 'Asia/Riyadh';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    return 'Asia/Riyadh';
  }
}

export function normalizeWhatsAppReportSchedule(
  raw?: Partial<WhatsAppReportSchedule>,
  fallback: WhatsAppReportSchedule = DEFAULT_WHATSAPP_REPORT_SCHEDULE
): WhatsAppReportSchedule {
  const frequency: ReportScheduleFrequency =
    raw?.frequency === 'weekly' ? 'weekly' : raw?.frequency === 'daily' ? 'daily' : fallback.frequency;
  const rawDay = typeof raw?.dayOfWeek === 'number' ? raw.dayOfWeek : fallback.dayOfWeek;
  const clampedDay = Math.max(0, Math.min(6, Math.trunc(rawDay))) as ReportWeekday;

  return {
    enabled: typeof raw?.enabled === 'boolean' ? raw.enabled : fallback.enabled,
    cfoName: (raw?.cfoName ?? fallback.cfoName).trim() || 'المدير المالي',
    cfoPhone: (raw?.cfoPhone ?? fallback.cfoPhone).replace(/\s+/g, '').trim(),
    frequency,
    dayOfWeek: clampedDay,
    sendTime: normalizeSendTime(raw?.sendTime ?? fallback.sendTime),
    timezone: normalizeReportTimezone(raw?.timezone ?? fallback.timezone),
    sections: {
      includeSalesSummary:
        raw?.sections?.includeSalesSummary ?? fallback.sections.includeSalesSummary,
      includePurchasesAndAlerts:
        raw?.sections?.includePurchasesAndAlerts ??
        fallback.sections.includePurchasesAndAlerts,
      includeReconciliationStatus:
        raw?.sections?.includeReconciliationStatus ??
        fallback.sections.includeReconciliationStatus,
      includeBudgetBurnRate:
        raw?.sections?.includeBudgetBurnRate ??
        fallback.sections.includeBudgetBurnRate,
    },
    lastSentAt: raw?.lastSentAt ?? fallback.lastSentAt,
    lastStatus: raw?.lastStatus ?? fallback.lastStatus,
    lastError: raw?.lastError ?? fallback.lastError,
  };
}

const SHORT_WEEKDAY_TO_NUM: Record<string, ReportWeekday> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function getZonedDateParts(
  now: Date,
  timeZone: string
): {
  dateKey: string;
  weekday: ReportWeekday;
  hour: number;
  minute: number;
  minutesOfDay: number;
} {
  const safeTz = normalizeReportTimezone(timeZone);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);

  const pick = (type: string) =>
    parts.find((p) => p.type === type)?.value || '';
  const year = pick('year');
  const month = pick('month');
  const day = pick('day');
  const weekday = SHORT_WEEKDAY_TO_NUM[pick('weekday')] ?? 0;
  const hour = Number(pick('hour')) || 0;
  const minute = Number(pick('minute')) || 0;

  return {
    dateKey: `${year}-${month}-${day}`,
    weekday,
    hour,
    minute,
    minutesOfDay: hour * 60 + minute,
  };
}

function addDaysToDateKey(dateKey: string, daysToAdd: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + daysToAdd));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function computeNextScheduledRun(
  schedule: WhatsAppReportSchedule,
  now: Date = new Date()
): { nextRunLabelAr: string; slotKey: string; daysUntil: number } {
  const normalized = normalizeWhatsAppReportSchedule(schedule);
  const zoned = getZonedDateParts(now, normalized.timezone);
  const [hh, mm] = normalized.sendTime.split(':').map(Number);
  const targetMinutes = (hh || 0) * 60 + (mm || 0);

  let daysUntil = 0;
  if (normalized.frequency === 'daily') {
    daysUntil = zoned.minutesOfDay < targetMinutes ? 0 : 1;
  } else {
    const diff = (normalized.dayOfWeek - zoned.weekday + 7) % 7;
    if (diff === 0 && zoned.minutesOfDay < targetMinutes) {
      daysUntil = 0;
    } else if (diff === 0) {
      daysUntil = 7;
    } else {
      daysUntil = diff;
    }
  }

  const nextDateKey = addDaysToDateKey(zoned.dateKey, daysUntil);
  const nextWeekday = ((zoned.weekday + daysUntil) % 7) as ReportWeekday;
  const dayLabel =
    daysUntil === 0
      ? 'اليوم'
      : daysUntil === 1
      ? 'غداً'
      : ARABIC_WEEKDAY_LABELS[nextWeekday];

  return {
    daysUntil,
    slotKey: `${normalized.frequency}:${nextDateKey}@${normalized.sendTime}`,
    nextRunLabelAr: `${dayLabel} (${nextDateKey}) الساعة ${normalized.sendTime}`,
  };
}

/**
 * Evaluates whether an automated scheduled report should fire at `now`.
 * Fires once within the 30-minute window starting at `sendTime` for the matching day,
 * preventing duplicate dispatches via `scheduledSlotKey` idempotency.
 */
export function shouldDispatchScheduledReport(
  schedule: WhatsAppReportSchedule | undefined,
  now: Date,
  existingDispatches: WhatsAppReportDispatch[]
): { due: boolean; scheduledSlotKey: string; reason: string } {
  if (!schedule || !schedule.enabled) {
    return { due: false, scheduledSlotKey: '', reason: 'disabled' };
  }
  if (!isValidWhatsAppPhone(schedule.cfoPhone)) {
    return { due: false, scheduledSlotKey: '', reason: 'invalid_phone' };
  }

  const normalized = normalizeWhatsAppReportSchedule(schedule);
  const zoned = getZonedDateParts(now, normalized.timezone);
  const [hh, mm] = normalized.sendTime.split(':').map(Number);
  const targetMinutes = (hh || 0) * 60 + (mm || 0);
  const scheduledSlotKey = `${normalized.frequency}:${zoned.dateKey}@${normalized.sendTime}`;

  if (
    normalized.frequency === 'weekly' &&
    zoned.weekday !== normalized.dayOfWeek
  ) {
    return {
      due: false,
      scheduledSlotKey,
      reason: 'weekday_mismatch',
    };
  }

  const deltaMinutes = zoned.minutesOfDay - targetMinutes;
  if (deltaMinutes < 0 || deltaMinutes > 30) {
    return {
      due: false,
      scheduledSlotKey,
      reason: 'outside_time_window',
    };
  }

  const alreadySent = existingDispatches.some(
    (d) =>
      d.scheduledSlotKey === scheduledSlotKey &&
      d.triggeredBy === 'auto_scheduler' &&
      d.status === 'delivered'
  );
  if (alreadySent) {
    return {
      due: false,
      scheduledSlotKey,
      reason: 'already_dispatched',
    };
  }

  return {
    due: true,
    scheduledSlotKey,
    reason: 'due_now',
  };
}

function formatSarPlain(amount: number): string {
  return `${round2(amount).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ر.س`;
}

export function composeCfoWhatsAppPerformanceReport(
  snapshot: LedgerSnapshot,
  frequency: ReportScheduleFrequency,
  sections: WhatsAppReportSections
): string {
  const { organization, kpis, alerts, invoices } = snapshot;
  const periodTitle = frequency === 'daily' ? 'اليومي' : 'الأسبوعي';
  const lines: string[] = [
    `📊 *تقرير الأداء المالي ${periodTitle} — ${organization.name}*`,
  ];

  if (sections.includeSalesSummary) {
    lines.push(
      `• المبيعات والطلبات: ${formatSarPlain(kpis.totalSalesSar)} (${kpis.whatsappPaidOrdersCount} من ${kpis.whatsappOrdersCount} طلبات واتساب مدفوعة)`
    );
  }

  if (sections.includePurchasesAndAlerts) {
    const openAlertsCount = alerts.filter((a) => a.status === 'open').length;
    const pendingPurchases = invoices.filter(
      (i) => i.direction === 'purchase' && i.status === 'pending_review'
    ).length;
    lines.push(
      `• المشتريات والتنبيهات: ${formatSarPlain(kpis.totalPurchasesSar)} · ${openAlertsCount} تنبيهات مفتوحة (${pendingPurchases} فواتير شراء قيد المراجعة)`
    );
  }

  if (sections.includeReconciliationStatus) {
    lines.push(
      `• المطابقة البنكية: ${formatSarPlain(kpis.unreconciledAmount)} غير مطابقة (${kpis.unreconciledCount} حركات تتطلب تسوية)`
    );
  }

  if (sections.includeBudgetBurnRate) {
    const burn = computeExpenseBudgetBurnRate({
      org: organization,
      invoices: snapshot.invoices,
      invoiceItems: snapshot.invoiceItems,
      payments: snapshot.payments,
      includePendingPurchases: true,
    });
    const exceededNames = burn.items
      .filter((i) => i.status === 'exceeded')
      .map((i) => i.name);
    const exceededNote =
      exceededNames.length > 0
        ? ` — تجاوز السقف في: ${exceededNames.join('، ')}`
        : ' — جميع البنود ضمن السقف';
    lines.push(
      `• مؤشر استهلاك الميزانية (${burn.monthLabelAr}): ${burn.overallBurnRatePct.toFixed(1)}% (${formatSarPlain(burn.totalActualExpensesSar)} / ${formatSarPlain(burn.totalMonthlyBudgetSar)})${exceededNote}`
    );
  }

  lines.push(
    `• صافي الهامش التقديري: ${kpis.estimatedNetMarginPct.toFixed(1)}%`
  );
  lines.push(`— مرسل آلياً عبر نظام مدار المالي`);

  return lines.join('\n');
}

export const STALE_PENDING_INVOICE_DAYS = 7;
export const ARCHIVE_AGE_DAYS = 365;
const MS_PER_DAY = 86_400_000;

function parseValidDateMs(raw?: string): number | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  const isoDateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoDateMatch) {
    const ms = Date.UTC(
      Number(isoDateMatch[1]),
      Number(isoDateMatch[2]) - 1,
      Number(isoDateMatch[3])
    );
    return Number.isFinite(ms) ? ms : null;
  }
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Detects purchase invoices sitting in `pending_review` strictly longer than `staleAfterDays`
 * (default 7 days) without an approval or dispute decision.
 */
export function detectStalePendingPurchaseInvoices(
  invoices: Invoice[],
  options?: { staleAfterDays?: number; now?: Date }
): StalePendingInvoiceSummary[] {
  const staleAfterDays = options?.staleAfterDays ?? STALE_PENDING_INVOICE_DAYS;
  const nowMs = (options?.now ?? new Date()).getTime();
  const results: StalePendingInvoiceSummary[] = [];

  for (const inv of invoices) {
    if (inv.archivedAt) continue;
    if (inv.direction !== 'purchase' || inv.status !== 'pending_review') continue;

    const refMs =
      parseValidDateMs(inv.issueDate) ?? parseValidDateMs(inv.createdAt);
    if (refMs === null) continue;

    const ageDays = Math.floor((nowMs - refMs) / MS_PER_DAY);
    if (ageDays > staleAfterDays) {
      results.push({
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        partyName: inv.partyName,
        issueDate: inv.issueDate,
        ageDays,
        totalAmountSar: inv.totalAmount ?? inv.subtotal ?? null,
        hasVariance: inv.hasVariance,
        needsHumanReview: inv.needsHumanReview,
      });
    }
  }

  return results.sort((a, b) => b.ageDays - a.ageDays);
}

/**
 * Returns true if the supplied ISO date/timestamp is strictly older than 365 days relative to `now`.
 */
export function isOlderThanOneYear(
  dateStr?: string,
  now: Date = new Date()
): boolean {
  const refMs = parseValidDateMs(dateStr);
  if (refMs === null) return false;
  const ageDays = (now.getTime() - refMs) / MS_PER_DAY;
  return ageDays > ARCHIVE_AGE_DAYS;
}

/**
 * Automatically archives invoices and bank reconciliations older than 1 year (365 days),
 * skipping already archived records and manually restored records (`excludeFromAutoArchive`).
 */
export function autoArchiveOldRecords(params: {
  invoices: Invoice[];
  reconciliations: Reconciliation[];
  bankTransactions: BankTransaction[];
  now?: Date;
}): {
  invoices: Invoice[];
  reconciliations: Reconciliation[];
  archivedInvoicesCount: number;
  archivedReconciliationsCount: number;
} {
  const now = params.now ?? new Date();
  const nowIso = now.toISOString();
  const bankTxMap = new Map(params.bankTransactions.map((tx) => [tx.id, tx]));

  let archivedInvoicesCount = 0;
  const invoices = params.invoices.map((inv) => {
    if (inv.archivedAt || inv.excludeFromAutoArchive) return inv;
    const refDate = inv.issueDate || inv.createdAt;
    if (!isOlderThanOneYear(refDate, now)) return inv;
    archivedInvoicesCount += 1;
    return {
      ...inv,
      archivedAt: nowIso,
      archiveReason: 'أرشفة تلقائية (مضى أكثر من عام على التاريخ)',
    };
  });

  let archivedReconciliationsCount = 0;
  const reconciliations = params.reconciliations.map((rec) => {
    if (rec.archivedAt || rec.excludeFromAutoArchive) return rec;
    const tx = bankTxMap.get(rec.bankTransactionId);
    const refDate = tx?.valueDate || rec.resolvedAt;
    if (!isOlderThanOneYear(refDate, now)) return rec;
    archivedReconciliationsCount += 1;
    return {
      ...rec,
      archivedAt: nowIso,
      archiveReason: 'أرشفة تلقائية (مطابقة بنكية أقدم من عام)',
    };
  });

  return {
    invoices,
    reconciliations,
    archivedInvoicesCount,
    archivedReconciliationsCount,
  };
}

/**
 * Financial Audit Assistant: analyzes historical purchases, line items, and monthly benchmarks
 * to uncover unusual spend spikes, repeated large amounts, historical surges, or unit-cost creep.
 */
export function analyzeFinancialAuditAnomalies(params: {
  org: Organization;
  invoices: Invoice[];
  invoiceItems: InvoiceItem[];
  payments?: Payment[];
}): FinancialAuditReport {
  const { org, invoices, invoiceItems } = params;
  const vatRate = org.vatRate > 0 ? org.vatRate : 0.15;

  const purchaseInvoices = invoices.filter(
    (i) =>
      i.orgId === org.id &&
      !i.archivedAt &&
      i.direction === 'purchase' &&
      i.status !== 'disputed'
  );

  const invoiceAmountSar = (inv: Invoice): number => {
    if (typeof inv.totalAmount === 'number' && Number.isFinite(inv.totalAmount)) {
      return round2(inv.totalAmount);
    }
    if (typeof inv.subtotal === 'number' && Number.isFinite(inv.subtotal)) {
      return round2(inv.subtotal * (1 + vatRate));
    }
    return 0;
  };

  const amounts = purchaseInvoices
    .map((i) => ({ inv: i, amount: invoiceAmountSar(i) }))
    .filter((x) => x.amount > 0);

  const averagePurchaseSar =
    amounts.length > 0
      ? round2(amounts.reduce((s, x) => s + x.amount, 0) / amounts.length)
      : 0;

  const sortedVals = [...amounts.map((x) => x.amount)].sort((a, b) => a - b);
  const medianSar =
    sortedVals.length === 0
      ? 0
      : sortedVals.length % 2 === 1
      ? sortedVals[(sortedVals.length - 1) / 2]
      : (sortedVals[sortedVals.length / 2 - 1] + sortedVals[sortedVals.length / 2]) / 2;

  const baselineRef = Math.max(medianSar || averagePurchaseSar, 800);
  const findings: AuditAnomalyFinding[] = [];

  // 1. High-value single invoice spikes (>= 1.85x baseline & >= 2,500 SAR)
  for (const { inv, amount } of amounts) {
    if (amount >= Math.max(baselineRef * 1.85, 2500)) {
      const variancePct =
        baselineRef > 0
          ? round2(((amount - baselineRef) / baselineRef) * 100)
          : 100;
      findings.push({
        id: `audit_spike_${inv.id}`,
        type: 'high_value_spike',
        severity: amount >= baselineRef * 2.5 ? 'high' : 'medium',
        title: `قفزة إنفاق غير معتادة لدى ${inv.partyName}`,
        description: `الفاتورة ${inv.invoiceNumber} بمبلغ ${formatSarPlain(
          amount
        )} تتجاوز الوسيط التاريخي للمشتريات (${formatSarPlain(
          baselineRef
        )}) بنسبة +${variancePct.toFixed(1)}%.`,
        recommendation:
          'مراجعة أمر الشراء واعتماد المدير المالي والتأكد من مطابقة الكميات المستلمة فعلياً بالمخزون.',
        detectedAmountSar: amount,
        baselineAmountSar: round2(baselineRef),
        variancePct,
        supplierName: inv.partyName,
        relatedInvoiceIds: [inv.id],
        targetTab: 'purchases',
      });
    }
  }

  // 2. Repeated large spend with same supplier in short window (>= 2 invoices >= 2,200 SAR each within 45 days)
  const bySupplier = new Map<string, Array<{ inv: Invoice; amount: number }>>();
  for (const entry of amounts) {
    const key = entry.inv.partyName.trim();
    const list = bySupplier.get(key) || [];
    list.push(entry);
    bySupplier.set(key, list);
  }

  for (const [supplierName, entries] of bySupplier.entries()) {
    const largeEntries = entries
      .filter((e) => e.amount >= Math.max(baselineRef * 1.35, 2200))
      .sort((a, b) => a.inv.issueDate.localeCompare(b.inv.issueDate));

    if (largeEntries.length >= 2) {
      const totalRepeated = round2(
        largeEntries.reduce((s, e) => s + e.amount, 0)
      );
      const firstMs = parseValidDateMs(largeEntries[0].inv.issueDate);
      const lastMs = parseValidDateMs(
        largeEntries[largeEntries.length - 1].inv.issueDate
      );
      const spanDays =
        firstMs !== null && lastMs !== null
          ? Math.max(1, Math.round((lastMs - firstMs) / MS_PER_DAY))
          : 30;
      if (spanDays <= 60) {
        findings.push({
          id: `audit_repeat_${supplierName}`,
          type: 'repeated_large_spend',
          severity: 'high',
          title: `تكرار مبالغ شراء مرتفعة للمورد: ${supplierName}`,
          description: `تم تسجيل ${largeEntries.length} فواتير بمبالغ مرتفعة متتالية بإجمالي ${formatSarPlain(
            totalRepeated
          )} خلال ${spanDays} يوماً فقط.`,
          recommendation:
            'التحقق من عدم وجود ازدواجية في الفوترة أو تجزئة أوامر شراء لتجاوز سقف الصلاحية، وإبرام اتفاقية خصم كميات.',
          detectedAmountSar: totalRepeated,
          baselineAmountSar: round2(baselineRef * largeEntries.length),
          variancePct: round2(
            ((totalRepeated - baselineRef * largeEntries.length) /
              Math.max(1, baselineRef * largeEntries.length)) *
              100
          ),
          supplierName,
          relatedInvoiceIds: largeEntries.map((e) => e.inv.id),
          targetTab: 'suppliers',
        });
      }
    }
  }

  // 3. Monthly historical benchmark surge (> 28% jump in latest month vs 3-month trailing avg)
  const benchmarks = [...(org.historicalMonthlyBenchmarks || [])].sort((a, b) =>
    a.monthKey.localeCompare(b.monthKey)
  );
  if (benchmarks.length >= 4) {
    const latest = benchmarks[benchmarks.length - 1];
    const prior3 = benchmarks.slice(-4, -1);
    const priorAvg = round2(
      prior3.reduce((s, b) => s + b.purchasesSar, 0) / prior3.length
    );
    if (priorAvg > 0) {
      const surgePct = round2(
        ((latest.purchasesSar - priorAvg) / priorAvg) * 100
      );
      if (surgePct >= 20) {
        findings.push({
          id: `audit_hist_${latest.monthKey}`,
          type: 'historical_surge',
          severity: surgePct >= 35 ? 'high' : 'medium',
          title: `تصاعد وتيرة المشتريات الشهرية (${latest.monthKey})`,
          description: `بلغت المشتريات في ${formatArabicMonthYear(latest.monthKey).full} ${formatSarPlain(
            latest.purchasesSar
          )} مقارنة بمتوسط الأشهر الثلاثة السابقة (${formatSarPlain(
            priorAvg
          )}) بزيادة +${surgePct.toFixed(1)}%.`,
          recommendation:
            'مراجعة سقف بنود الميزانية الشهرية وتفعيل طلبات الشراء المسبقة قبل اعتماد فواتير جديدة.',
          detectedAmountSar: latest.purchasesSar,
          baselineAmountSar: priorAvg,
          variancePct: surgePct,
          relatedInvoiceIds: [],
          targetTab: 'analytics',
        });
      }
    }
  }

  // 4. Unit cost creep on purchase line items (> 8% price hike)
  const orgInvMap = new Map(purchaseInvoices.map((i) => [i.id, i]));
  for (const line of invoiceItems) {
    if (line.orgId !== org.id) continue;
    const inv = orgInvMap.get(line.invoiceId);
    if (!inv) continue;
    if (
      typeof line.priceVariancePct === 'number' &&
      line.priceVariancePct >= 8 &&
      typeof line.unitPrice === 'number' &&
      typeof line.previousUnitPrice === 'number'
    ) {
      const qty = line.quantity ?? 1;
      const impact = round2((line.unitPrice - line.previousUnitPrice) * qty);
      findings.push({
        id: `audit_creep_${line.id}`,
        type: 'unit_cost_creep',
        severity: line.priceVariancePct >= 15 ? 'high' : 'medium',
        title: `تضخم تكلفة صنف "${line.description}" (+${line.priceVariancePct.toFixed(
          1
        )}%)`,
        description: `ارتفع سعر الوحدة لدى ${inv.partyName} من ${line.previousUnitPrice} ر.س إلى ${line.unitPrice} ر.س في الفاتورة ${inv.invoiceNumber}.`,
        recommendation:
          'التفاوض مع المورد على تثبيت الأسعار ربع السنوية أو توزيع الطلب على مورد بديل.',
        detectedAmountSar: round2(line.unitPrice * qty),
        baselineAmountSar: round2(line.previousUnitPrice * qty),
        variancePct: round2(line.priceVariancePct),
        supplierName: inv.partyName,
        relatedInvoiceIds: [inv.id],
        targetTab: 'purchases',
      });
    }
  }

  findings.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'high' ? -1 : 1;
    return b.detectedAmountSar - a.detectedAmountSar;
  });

  const highSeverityCount = findings.filter((f) => f.severity === 'high').length;
  const mediumSeverityCount = findings.filter(
    (f) => f.severity === 'medium'
  ).length;
  const riskScore = Math.min(
    100,
    highSeverityCount * 28 + mediumSeverityCount * 14
  );

  const proactiveCfoRecommendations = Array.from(
    new Set(findings.slice(0, 4).map((f) => f.recommendation))
  );
  if (proactiveCfoRecommendations.length === 0) {
    proactiveCfoRecommendations.push(
      'أنماط الإنفاق التاريخية مستقرة حالياً ولا توجد انحرافات جوهرية تستدعي تدخلاً فورياً.'
    );
  }

  return {
    analyzedInvoicesCount: purchaseInvoices.length,
    averagePurchaseSar,
    riskScore,
    highSeverityCount,
    mediumSeverityCount,
    proactiveCfoRecommendations,
    findings,
  };
}

/**
 * Aggregates supplier financials, compliance badges, and chronological invoice history
 * for the "الموردون" directory tab.
 */
export function computeSuppliersDirectoryStats(params: {
  parties: Party[];
  invoices: Invoice[];
}): SupplierPerformanceSummary[] {
  const { parties, invoices } = params;
  const supplierParties = parties.filter((p) => p.type === 'supplier');
  const activePurchases = invoices.filter(
    (i) => !i.archivedAt && i.direction === 'purchase'
  );

  const invoiceVal = (inv: Invoice): number =>
    round2(inv.totalAmount ?? inv.subtotal ?? 0);

  const validNonDisputedTotal = activePurchases
    .filter((i) => i.status !== 'disputed')
    .reduce((s, i) => s + invoiceVal(i), 0);

  const byKey = new Map<
    string,
    {
      supplierId: string;
      name: string;
      phone: string;
      vatNumber?: string;
      notes?: string;
      invoices: Invoice[];
    }
  >();

  for (const p of supplierParties) {
    byKey.set(p.id, {
      supplierId: p.id,
      name: p.name,
      phone: p.phone,
      vatNumber: p.vatNumber,
      notes: p.notes,
      invoices: [],
    });
  }

  for (const inv of activePurchases) {
    let target = byKey.get(inv.partyId);
    if (!target) {
      target = Array.from(byKey.values()).find(
        (entry) => entry.name.trim() === inv.partyName.trim()
      );
    }
    if (!target) {
      target = {
        supplierId: inv.partyId || `sup_name_${inv.partyName}`,
        name: inv.partyName,
        phone: '+966500000000',
        invoices: [],
      };
      byKey.set(target.supplierId, target);
    }
    target.invoices.push(inv);
  }

  const summaries: SupplierPerformanceSummary[] = [];

  for (const entry of byKey.values()) {
    const sortedInvoices = [...entry.invoices].sort((a, b) =>
      b.issueDate.localeCompare(a.issueDate)
    );
    const approvedInvs = sortedInvoices.filter(
      (i) => i.status === 'approved' || i.status === 'paid'
    );
    const pendingInvs = sortedInvoices.filter(
      (i) => i.status === 'pending_review' || i.status === 'awaiting_payment'
    );
    const disputedInvs = sortedInvoices.filter((i) => i.status === 'disputed');

    const approvedPurchasesSar = round2(
      approvedInvs.reduce((s, i) => s + invoiceVal(i), 0)
    );
    const pendingPurchasesSar = round2(
      pendingInvs.reduce((s, i) => s + invoiceVal(i), 0)
    );
    const disputedPurchasesSar = round2(
      disputedInvs.reduce((s, i) => s + invoiceVal(i), 0)
    );
    const totalPurchasesSar = round2(
      approvedPurchasesSar + pendingPurchasesSar
    );
    const nonDisputedCount = approvedInvs.length + pendingInvs.length;
    const averageInvoiceSar =
      nonDisputedCount > 0 ? round2(totalPurchasesSar / nonDisputedCount) : 0;

    const varianceAlertsCount = sortedInvoices.filter(
      (i) => i.hasVariance
    ).length;

    const shareOfPurchasesPct =
      validNonDisputedTotal > 0
        ? round2((totalPurchasesSar / validNonDisputedTotal) * 100)
        : 0;

    const complianceStatus: SupplierPerformanceSummary['complianceStatus'] =
      varianceAlertsCount > 0 || disputedInvs.length > 0
        ? 'price_variance'
        : pendingInvs.length > 0
        ? 'pending_review'
        : 'compliant';

    summaries.push({
      supplierId: entry.supplierId,
      name: entry.name,
      phone: entry.phone,
      vatNumber: entry.vatNumber,
      notes: entry.notes,
      totalPurchasesSar,
      approvedPurchasesSar,
      pendingPurchasesSar,
      disputedPurchasesSar,
      invoiceCount: sortedInvoices.length,
      approvedCount: approvedInvs.length,
      pendingCount: pendingInvs.length,
      disputedCount: disputedInvs.length,
      varianceAlertsCount,
      shareOfPurchasesPct,
      averageInvoiceSar,
      lastInvoiceDate: sortedInvoices[0]?.issueDate || '—',
      complianceStatus,
      invoices: sortedInvoices,
    });
  }

  return summaries.sort((a, b) => b.totalPurchasesSar - a.totalPurchasesSar);
}

const SUPPLIER_PALETTE: Array<{ light: string; dark: string }> = [
  { light: '#059669', dark: '#34d399' },
  { light: '#2563eb', dark: '#60a5fa' },
  { light: '#d97706', dark: '#fbbf24' },
  { light: '#7c3aed', dark: '#a78bfa' },
  { light: '#e11d48', dark: '#fb7185' },
  { light: '#0d9488', dark: '#2dd4bf' },
  { light: '#64748b', dark: '#94a3b8' },
];

export const UNALLOCATED_DEPARTMENT_ID = '__unallocated__';

/**
 * Resolves all matching department (budget category) IDs for a purchase invoice
 * using line items first and invoice header fallback, matching budget burn-rate attribution.
 */
export function resolvePurchaseInvoiceDepartmentIds(
  org: Organization,
  invoice: Invoice,
  invoiceItems: InvoiceItem[]
): string[] {
  const budgets = org.expenseBudgets || [];
  const purchaseBudgets = budgets.filter((b) => b.sourceType === 'purchases');
  const operatingBudgets = budgets.filter((b) => b.sourceType === 'operating');

  const matchCategoryForText = (haystack: string): ExpenseBudgetCategory | null => {
    const norm = haystack.toLowerCase();
    for (const b of purchaseBudgets) {
      if (normalizeMatchTokens(b).some((tok) => norm.includes(tok))) {
        return b;
      }
    }
    for (const b of operatingBudgets) {
      if (normalizeMatchTokens(b).some((tok) => norm.includes(tok))) {
        return b;
      }
    }
    return null;
  };

  const lines = invoiceItems.filter((ii) => ii.invoiceId === invoice.id);
  const matchedIds = new Set<string>();

  if (lines.length === 0) {
    const headerMatch = matchCategoryForText(
      `${invoice.partyName} ${invoice.invoiceNumber} ${invoice.reviewReason || ''}`
    );
    matchedIds.add(headerMatch ? headerMatch.id : UNALLOCATED_DEPARTMENT_ID);
    return Array.from(matchedIds);
  }

  for (const line of lines) {
    const lineMatch = matchCategoryForText(
      `${line.description} ${line.itemId || ''} ${invoice.partyName}`
    );
    matchedIds.add(lineMatch ? lineMatch.id : UNALLOCATED_DEPARTMENT_ID);
  }

  return Array.from(matchedIds);
}

/**
 * Builds interactive department (expense category) and supplier filter options
 * with invoice counts and cross-linked department memberships.
 */
export function buildAnalyticsFilterOptions(params: {
  org: Organization;
  invoices: Invoice[];
  invoiceItems: InvoiceItem[];
  parties: Party[];
}): {
  departments: AnalyticsDepartmentOption[];
  suppliers: AnalyticsSupplierOption[];
} {
  const { org, invoices, invoiceItems, parties } = params;
  const activePurchases = invoices.filter(
    (i) =>
      i.orgId === org.id &&
      !i.archivedAt &&
      i.direction === 'purchase' &&
      i.status !== 'disputed'
  );

  const deptInvoiceCount = new Map<string, number>();
  const supplierMap = new Map<
    string,
    {
      supplierId: string;
      name: string;
      invoiceCount: number;
      departmentIds: Set<string>;
    }
  >();

  for (const p of parties) {
    if (p.orgId !== org.id || p.type !== 'supplier') continue;
    supplierMap.set(p.id, {
      supplierId: p.id,
      name: p.name,
      invoiceCount: 0,
      departmentIds: new Set<string>(),
    });
  }

  for (const inv of activePurchases) {
    const deptIds = resolvePurchaseInvoiceDepartmentIds(org, inv, invoiceItems);
    for (const dId of deptIds) {
      deptInvoiceCount.set(dId, (deptInvoiceCount.get(dId) || 0) + 1);
    }

    const supKey = inv.partyId || inv.partyName.trim();
    const existing = supplierMap.get(supKey) || {
      supplierId: supKey,
      name: inv.partyName,
      invoiceCount: 0,
      departmentIds: new Set<string>(),
    };
    existing.invoiceCount += 1;
    for (const dId of deptIds) {
      existing.departmentIds.add(dId);
    }
    supplierMap.set(supKey, existing);
  }

  const budgets = org.expenseBudgets || [];
  const departments: AnalyticsDepartmentOption[] = budgets.map((b) => ({
    id: b.id,
    name: b.name,
    sourceType: b.sourceType,
    invoiceCount: deptInvoiceCount.get(b.id) || 0,
    quarterlyLimitSar: round2(Math.max(0, b.monthlyLimitSar) * 3),
  }));

  const unallocatedCount = deptInvoiceCount.get(UNALLOCATED_DEPARTMENT_ID) || 0;
  if (unallocatedCount > 0) {
    departments.push({
      id: UNALLOCATED_DEPARTMENT_ID,
      name: 'مشتريات وأقسام غير مصنفة',
      sourceType: 'unallocated',
      invoiceCount: unallocatedCount,
      quarterlyLimitSar: 0,
    });
  }

  const suppliers: AnalyticsSupplierOption[] = Array.from(supplierMap.values())
    .sort((a, b) => b.invoiceCount - a.invoiceCount || a.name.localeCompare(b.name, 'ar'))
    .map((s) => ({
      supplierId: s.supplierId,
      name: s.name,
      invoiceCount: s.invoiceCount,
      departmentIds: Array.from(s.departmentIds),
    }));

  return { departments, suppliers };
}

/**
 * Computes supplier purchase distribution and ranks the Top 5 budget-consuming suppliers
 * in the active/current quarter, optionally scoped by department and/or supplier.
 */
export function computeQuarterlySupplierAnalysis(params: {
  org: Organization;
  invoices: Invoice[];
  invoiceItems?: InvoiceItem[];
  parties?: Party[];
  referenceDate?: string;
  departmentId?: string;
  supplierId?: string;
}): QuarterlySupplierAnalysis {
  const {
    org,
    invoices,
    invoiceItems = [],
    parties = [],
    referenceDate,
    departmentId = 'all',
    supplierId = 'all',
  } = params;
  const activePurchases = invoices.filter(
    (i) =>
      i.orgId === org.id &&
      !i.archivedAt &&
      i.direction === 'purchase' &&
      i.status !== 'disputed'
  );

  // Determine active quarter from referenceDate or latest purchase invoice date
  const latestDate =
    referenceDate ||
    [...activePurchases]
      .map((i) => i.issueDate || i.createdAt.slice(0, 10))
      .sort()
      .pop() ||
    new Date().toISOString().slice(0, 10);

  const [yStr, mStr] = latestDate.slice(0, 7).split('-');
  const year = Number(yStr) || 2026;
  const monthNum = Math.max(1, Math.min(12, Number(mStr) || 12));
  const quarterNum = Math.floor((monthNum - 1) / 3) + 1;
  const qStartMonth = (quarterNum - 1) * 3 + 1;
  const qEndMonth = qStartMonth + 2;

  const quarterKey = `${year}-Q${quarterNum}`;
  const quarterLabelAr = `الربع ${
    quarterNum === 1
      ? 'الأول'
      : quarterNum === 2
      ? 'الثاني'
      : quarterNum === 3
      ? 'الثالث'
      : 'الرابع'
  } ${year} (${ARABIC_MONTH_NAMES[qStartMonth - 1]} - ${
    ARABIC_MONTH_NAMES[qEndMonth - 1]
  })`;

  const quarterInvoices = activePurchases.filter((inv) => {
    const raw = inv.issueDate || inv.createdAt.slice(0, 10);
    const invYear = Number(raw.slice(0, 4));
    const invMonth = Number(raw.slice(5, 7));
    if (invYear !== year || invMonth < qStartMonth || invMonth > qEndMonth) {
      return false;
    }
    if (departmentId && departmentId !== 'all') {
      const deptIds = resolvePurchaseInvoiceDepartmentIds(org, inv, invoiceItems);
      if (!deptIds.includes(departmentId)) {
        return false;
      }
    }
    if (supplierId && supplierId !== 'all') {
      const matchesSup =
        inv.partyId === supplierId || inv.partyName.trim() === supplierId;
      if (!matchesSup) {
        return false;
      }
    }
    return true;
  });

  const budgets = org.expenseBudgets || [];
  const selectedBudget =
    departmentId && departmentId !== 'all'
      ? budgets.find((b) => b.id === departmentId)
      : undefined;

  const monthlyBudgetSum =
    departmentId === UNALLOCATED_DEPARTMENT_ID
      ? 0
      : selectedBudget
      ? Math.max(0, selectedBudget.monthlyLimitSar)
      : budgets.reduce((s, b) => s + Math.max(0, b.monthlyLimitSar), 0);
  const totalQuarterlyBudgetSar = round2(monthlyBudgetSum * 3);

  const grouped = new Map<
    string,
    {
      supplierId: string;
      name: string;
      totalSpendSar: number;
      invoiceCount: number;
      varianceCount: number;
    }
  >();

  for (const inv of quarterInvoices) {
    const amount = round2(inv.totalAmount ?? inv.subtotal ?? 0);
    if (amount <= 0) continue;
    const key = inv.partyId || inv.partyName.trim();
    const existing = grouped.get(key) || {
      supplierId: inv.partyId,
      name: inv.partyName,
      totalSpendSar: 0,
      invoiceCount: 0,
      varianceCount: 0,
    };
    existing.totalSpendSar = round2(existing.totalSpendSar + amount);
    existing.invoiceCount += 1;
    if (inv.hasVariance) existing.varianceCount += 1;
    grouped.set(key, existing);
  }

  const totalQuarterPurchasesSar = round2(
    Array.from(grouped.values()).reduce((s, g) => s + g.totalSpendSar, 0)
  );

  const sorted = Array.from(grouped.values()).sort(
    (a, b) => b.totalSpendSar - a.totalSpendSar
  );

  const distribution: QuarterlySupplierShare[] = sorted.map((g, idx) => {
    const palette = SUPPLIER_PALETTE[idx % SUPPLIER_PALETTE.length];
    return {
      supplierId: g.supplierId,
      name: g.name,
      totalSpendSar: g.totalSpendSar,
      sharePct:
        totalQuarterPurchasesSar > 0
          ? round2((g.totalSpendSar / totalQuarterPurchasesSar) * 100)
          : 0,
      budgetConsumptionPct:
        totalQuarterlyBudgetSar > 0
          ? round2((g.totalSpendSar / totalQuarterlyBudgetSar) * 100)
          : 0,
      invoiceCount: g.invoiceCount,
      varianceCount: g.varianceCount,
      rank: idx + 1,
      colorLight: palette.light,
      colorDark: palette.dark,
    };
  });

  const totalBudgetConsumptionPct =
    totalQuarterlyBudgetSar > 0
      ? round2((totalQuarterPurchasesSar / totalQuarterlyBudgetSar) * 100)
      : 0;

  const matchedPartyName =
    supplierId && supplierId !== 'all'
      ? parties.find((p) => p.id === supplierId)?.name ||
        activePurchases.find(
          (i) => i.partyId === supplierId || i.partyName === supplierId
        )?.partyName ||
        supplierId
      : 'جميع الموردين';

  const departmentName =
    departmentId === UNALLOCATED_DEPARTMENT_ID
      ? 'مشتريات وأقسام غير مصنفة'
      : selectedBudget
      ? selectedBudget.name
      : 'جميع الأقسام';

  return {
    quarterKey,
    quarterLabelAr,
    totalQuarterPurchasesSar,
    totalQuarterlyBudgetSar,
    totalBudgetConsumptionPct,
    supplierCount: distribution.length,
    distribution,
    top5Suppliers: distribution.slice(0, 5),
    appliedFilter: {
      departmentId,
      departmentName,
      supplierId,
      supplierName: matchedPartyName,
    },
  };
}

const ARABIC_WEEKDAYS = [
  'الأحد',
  'الإثنين',
  'الثلاثاء',
  'الأربعاء',
  'الخميس',
  'الجمعة',
  'السبت',
];

function shiftIsoDateDays(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, (d || 1) + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function computeDailyCashFlowComparison(
  snapshot: LedgerSnapshot,
  options?: {
    referenceDateKey?: string;
    extraInflowsByDate?: Record<string, number>;
    extraOutflowsByDate?: Record<string, number>;
  }
): import('../types/ledger').DailyCashFlowWeekComparison {
  const activeInvoices = snapshot.invoices.filter(
    (inv) => !inv.archivedAt && inv.status !== 'disputed'
  );
  const activeBankTx = snapshot.bankTransactions;
  const activePayments = snapshot.payments;

  const candidateDates: string[] = [];
  for (const inv of activeInvoices) {
    if (/^\d{4}-\d{2}-\d{2}/.test(inv.issueDate)) {
      candidateDates.push(inv.issueDate.slice(0, 10));
    }
  }
  for (const pay of activePayments) {
    if (pay.paidAt && /^\d{4}-\d{2}-\d{2}/.test(pay.paidAt)) {
      candidateDates.push(pay.paidAt.slice(0, 10));
    }
  }
  for (const tx of activeBankTx) {
    if (/^\d{4}-\d{2}-\d{2}/.test(tx.valueDate)) {
      candidateDates.push(tx.valueDate.slice(0, 10));
    }
  }
  for (const d of Object.keys(options?.extraInflowsByDate || {})) {
    if (/^\d{4}-\d{2}-\d{2}/.test(d)) candidateDates.push(d.slice(0, 10));
  }
  for (const d of Object.keys(options?.extraOutflowsByDate || {})) {
    if (/^\d{4}-\d{2}-\d{2}/.test(d)) candidateDates.push(d.slice(0, 10));
  }

  candidateDates.sort();
  const referenceDateKey =
    options?.referenceDateKey ||
    candidateDates[candidateDates.length - 1] ||
    '2026-12-03';

  const matchedBankTxIds = new Set(
    snapshot.reconciliations
      .filter((r) => r.bankTransactionId && r.paymentId)
      .map((r) => r.bankTransactionId as string)
  );
  const paidInvoiceIdsWithPayment = new Set(
    activePayments.filter((p) => p.status !== 'pending').map((p) => p.invoiceId)
  );

  const dailyInflowMap = new Map<string, number>();
  const dailyOutflowMap = new Map<string, number>();
  const addInflow = (d: string, amt: number) => {
    const key = d.slice(0, 10);
    dailyInflowMap.set(key, round2((dailyInflowMap.get(key) || 0) + amt));
  };
  const addOutflow = (d: string, amt: number) => {
    const key = d.slice(0, 10);
    dailyOutflowMap.set(key, round2((dailyOutflowMap.get(key) || 0) + amt));
  };

  for (const pay of activePayments) {
    if (pay.status !== 'pending') {
      const dateStr = (pay.paidAt || referenceDateKey).slice(0, 10);
      addInflow(dateStr, pay.grossAmount);
      if (pay.gatewayFee + pay.feeVat > 0) {
        addOutflow(dateStr, round2(pay.gatewayFee + pay.feeVat));
      }
    }
  }

  for (const tx of activeBankTx) {
    if (!matchedBankTxIds.has(tx.id)) {
      addInflow(tx.valueDate.slice(0, 10), tx.creditAmount);
    }
  }

  for (const inv of activeInvoices) {
    const amt = round2(inv.totalAmount ?? inv.subtotal ?? 0);
    if (amt <= 0) continue;
    if (inv.direction === 'sales' && inv.status === 'paid' && !paidInvoiceIdsWithPayment.has(inv.id)) {
      addInflow(inv.issueDate.slice(0, 10), amt);
    } else if (inv.direction === 'purchase') {
      addOutflow(inv.issueDate.slice(0, 10), amt);
    }
  }

  for (const [d, amt] of Object.entries(options?.extraInflowsByDate || {})) {
    if (amt > 0) addInflow(d, amt);
  }
  for (const [d, amt] of Object.entries(options?.extraOutflowsByDate || {})) {
    if (amt > 0) addOutflow(d, amt);
  }

  const prevDates = Array.from({ length: 7 }, (_, idx) =>
    shiftIsoDateDays(referenceDateKey, -13 + idx)
  );
  const hasLivePrevWeek = prevDates.some(
    (d) => (dailyInflowMap.get(d) || 0) > 0 || (dailyOutflowMap.get(d) || 0) > 0
  );

  const benchmarks = snapshot.organization.historicalMonthlyBenchmarks || [];
  const latestBenchmark = benchmarks[benchmarks.length - 1];
  const weekdayWeights = [1.05, 0.92, 1.0, 1.08, 1.16, 0.84, 0.95];

  const days: import('../types/ledger').DailyCashFlowDayPoint[] = [];
  for (let i = 0; i < 7; i++) {
    const dateKey = shiftIsoDateDays(referenceDateKey, -6 + i);
    const prevWeekDateKey = shiftIsoDateDays(dateKey, -7);
    const dt = new Date(`${dateKey}T00:00:00Z`);
    const dayOfWeek = dt.getUTCDay();
    const dayNameAr = ARABIC_WEEKDAYS[dayOfWeek] || 'يوم';
    const shortDateLabel = `${dateKey.slice(5, 7)}/${dateKey.slice(8, 10)}`;

    const inflowSar = round2(dailyInflowMap.get(dateKey) || 0);
    const outflowSar = round2(dailyOutflowMap.get(dateKey) || 0);
    const netCashFlowSar = round2(inflowSar - outflowSar);

    let prevWeekInflowSar = 0;
    let prevWeekOutflowSar = 0;
    if (hasLivePrevWeek) {
      prevWeekInflowSar = round2(dailyInflowMap.get(prevWeekDateKey) || 0);
      prevWeekOutflowSar = round2(dailyOutflowMap.get(prevWeekDateKey) || 0);
    } else if (latestBenchmark) {
      const weight = weekdayWeights[dayOfWeek] || 1;
      prevWeekInflowSar = round2((latestBenchmark.salesSar / 30) * weight * 1.15);
      prevWeekOutflowSar = round2(
        ((latestBenchmark.purchasesSar + (latestBenchmark.gatewayFeesSar ?? 0)) / 30) * weight * 1.1
      );
    }
    const prevWeekNetCashFlowSar = round2(prevWeekInflowSar - prevWeekOutflowSar);
    const deltaSar = round2(netCashFlowSar - prevWeekNetCashFlowSar);
    const deltaPct =
      Math.abs(prevWeekNetCashFlowSar) > 0.01
        ? round2((deltaSar / Math.abs(prevWeekNetCashFlowSar)) * 100)
        : null;

    days.push({
      dayIndex: i,
      dateKey,
      shortDateLabel,
      dayNameAr,
      inflowSar,
      outflowSar,
      netCashFlowSar,
      prevWeekDateKey,
      prevWeekInflowSar,
      prevWeekOutflowSar,
      prevWeekNetCashFlowSar,
      deltaSar,
      deltaPct,
    });
  }

  const latestDay = days[days.length - 1];
  const currentWeekInflowSar = round2(days.reduce((s, d) => s + d.inflowSar, 0));
  const currentWeekOutflowSar = round2(days.reduce((s, d) => s + d.outflowSar, 0));
  const currentWeekTotalNetSar = round2(days.reduce((s, d) => s + d.netCashFlowSar, 0));
  const previousWeekTotalNetSar = round2(
    days.reduce((s, d) => s + d.prevWeekNetCashFlowSar, 0)
  );
  const weekDeltaSar = round2(currentWeekTotalNetSar - previousWeekTotalNetSar);
  const weekDeltaPct =
    Math.abs(previousWeekTotalNetSar) > 0.01
      ? round2((weekDeltaSar / Math.abs(previousWeekTotalNetSar)) * 100)
      : null;

  return {
    referenceDateKey,
    weekRangeLabelAr: `${days[0].dateKey.slice(5)} إلى ${referenceDateKey.slice(5)}`,
    prevWeekRangeLabelAr: `${days[0].prevWeekDateKey.slice(5)} إلى ${days[days.length - 1].prevWeekDateKey.slice(5)}`,
    previousWeekDataSource: hasLivePrevWeek ? 'live_ledger' : 'historical_benchmark',
    latestDay,
    currentWeekInflowSar,
    currentWeekOutflowSar,
    currentWeekTotalNetSar,
    previousWeekTotalNetSar,
    weekDeltaSar,
    weekDeltaPct,
    days,
  };
}

// 9. Autonomous Revenue & Cashflow Agent (Collections, Bank Receipt Match, 15-30d Guard)
function diffIsoDays(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${toIso.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86400_000);
}

const COLLECTION_STAGE_LABELS: Record<CollectionStage, string> = {
  none: 'غير مجدول',
  pre_due_gentle: 'تذكير لطيف قبل الاستحقاق',
  due_day_link: 'رابط دفع يوم الاستحقاق',
  overdue_followup: 'متابعة مهنية بعد التأخر',
  promised: 'موعود بالسداد (مجدول)',
  settled: 'تم التحصيل والإغلاق',
};

export function resolveCollectionStageForInvoice(
  invoice: Invoice,
  referenceDate: string = new Date().toISOString().slice(0, 10),
  orgName = 'مدار'
): {
  dueDate: string;
  daysToDue: number;
  stage: CollectionStage;
  stageLabelAr: string;
  nextReminderDate: string;
  recommendedMessage: string;
  urgencyRank: number;
} {
  const dueDate =
    (invoice.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(invoice.dueDate)
      ? invoice.dueDate
      : shiftIsoDateDays(invoice.issueDate.slice(0, 10), 14)) || referenceDate;
  const amount = round2(invoice.totalAmount ?? invoice.subtotal ?? 0);
  const link =
    invoice.paymentLinkUrl || `https://pay.madar.sa/inv/${invoice.invoiceNumber}`;
  const daysToDue = diffIsoDays(referenceDate, dueDate);

  if (invoice.status === 'paid') {
    return {
      dueDate,
      daysToDue,
      stage: 'settled',
      stageLabelAr: COLLECTION_STAGE_LABELS.settled,
      nextReminderDate: dueDate,
      recommendedMessage: `تم استلام سداد الفاتورة ${invoice.invoiceNumber} بالكامل. شكراً لتعاملكم مع ${orgName}.`,
      urgencyRank: 99,
    };
  }

  if (
    invoice.promisedPayDate &&
    /^\d{4}-\d{2}-\d{2}$/.test(invoice.promisedPayDate) &&
    invoice.promisedPayDate >= referenceDate
  ) {
    return {
      dueDate,
      daysToDue,
      stage: 'promised',
      stageLabelAr: COLLECTION_STAGE_LABELS.promised,
      nextReminderDate: invoice.promisedPayDate,
      recommendedMessage: `مرحباً ${invoice.partyName}، نذكركم بودّ بموعد السداد المجدول اليوم (${invoice.promisedPayDate}) للفاتورة ${invoice.invoiceNumber} بمبلغ ${amount.toFixed(2)} ر.س عبر الرابط الفوري: ${link}`,
      urgencyRank: 3,
    };
  }

  if (daysToDue > 0) {
    return {
      dueDate,
      daysToDue,
      stage: 'pre_due_gentle',
      stageLabelAr: COLLECTION_STAGE_LABELS.pre_due_gentle,
      nextReminderDate: dueDate,
      recommendedMessage: `السلام عليكم ${invoice.partyName}، تذكير لطيف من ${orgName} بقرب موعد استحقاق الفاتورة ${invoice.invoiceNumber} بتاريخ ${dueDate} (بعد ${daysToDue} أيام) بمبلغ ${amount.toFixed(2)} ر.س. يمكنكم السداد المبكر عبر: ${link}`,
      urgencyRank: 4,
    };
  }

  if (daysToDue === 0) {
    return {
      dueDate,
      daysToDue: 0,
      stage: 'due_day_link',
      stageLabelAr: COLLECTION_STAGE_LABELS.due_day_link,
      nextReminderDate: shiftIsoDateDays(referenceDate, 2),
      recommendedMessage: `أهلاً ${invoice.partyName}، تستحق اليوم (${dueDate}) الفاتورة رقم ${invoice.invoiceNumber} بمبلغ ${amount.toFixed(2)} ر.س لدى ${orgName}. تفضلوا رابط الدفع الفوري (مدى / Apple Pay / تحويل): ${link}`,
      urgencyRank: 2,
    };
  }

  const overdueDays = Math.abs(daysToDue);
  return {
    dueDate,
    daysToDue,
    stage: 'overdue_followup',
    stageLabelAr: COLLECTION_STAGE_LABELS.overdue_followup,
    nextReminderDate: shiftIsoDateDays(referenceDate, 3),
    recommendedMessage: `مرحباً ${invoice.partyName}، نأمل منكم مراجعة الفاتورة رقم ${invoice.invoiceNumber} المستحقة منذ ${overdueDays} أيام (بتاريخ ${dueDate}) بمبلغ ${amount.toFixed(2)} ر.س. يسعدنا خدمتكم بإتمام السداد عبر: ${link} أو إرسال صورة الحوالة هنا لتأكيدها فوراً.`,
    urgencyRank: 1,
  };
}

const ARABIC_WEEKDAY_REGEX_LIST: Array<{ day: number; patterns: RegExp[] }> = [
  { day: 0, patterns: [/الأحد|الاحد/i] },
  { day: 1, patterns: [/الإثنين|الاثنين/i] },
  { day: 2, patterns: [/الثلاثاء/i] },
  { day: 3, patterns: [/الأربعاء|الاربعاء/i] },
  { day: 4, patterns: [/الخميس/i] },
  { day: 5, patterns: [/الجمعة/i] },
  { day: 6, patterns: [/السبت/i] },
];

export function resolveArabicWeekdayPromiseDate(
  text: string,
  referenceDate: string = new Date().toISOString().slice(0, 10)
): string | null {
  const normalized = (text || '').trim();
  if (!normalized) return null;

  const isoMatch = normalized.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (isoMatch) {
    return isoMatch[1];
  }

  if (/بعد\s*(غد|غداً|بكرة|بكرا)/.test(normalized)) {
    return shiftIsoDateDays(referenceDate, 2);
  }
  if (/(غداً|غدا|بكرة|بكرا)/.test(normalized)) {
    return shiftIsoDateDays(referenceDate, 1);
  }
  if (/اليوم/.test(normalized)) {
    return referenceDate;
  }

  const refDt = new Date(`${referenceDate.slice(0, 10)}T00:00:00Z`);
  const refWeekday = refDt.getUTCDay();

  for (const entry of ARABIC_WEEKDAY_REGEX_LIST) {
    if (entry.patterns.some((rx) => rx.test(normalized))) {
      let delta = (entry.day - refWeekday + 7) % 7;
      if (delta === 0) delta = 7;
      return shiftIsoDateDays(referenceDate, delta);
    }
  }

  if (/الأسبوع\s*(القادم|الجاي)/.test(normalized)) {
    return shiftIsoDateDays(referenceDate, 7);
  }

  if (/نهاية\s*الشهر/.test(normalized)) {
    const [y, m] = referenceDate.split('-').map(Number);
    const lastDay = new Date(Date.UTC(y || 2026, m || 12, 0));
    return lastDay.toISOString().slice(0, 10);
  }

  return null;
}

export function buildCollectionQueue(
  snapshot: LedgerSnapshot,
  referenceDate: string = new Date().toISOString().slice(0, 10)
): CollectionQueueItem[] {
  const openSales = snapshot.invoices.filter(
    (inv) =>
      inv.orgId === snapshot.organization.id &&
      !inv.archivedAt &&
      inv.direction === 'sales' &&
      inv.status === 'awaiting_payment'
  );

  return openSales
    .map((inv) => {
      const party = snapshot.parties.find((p) => p.id === inv.partyId);
      const conv = snapshot.conversations.find(
        (c) => c.partyId === inv.partyId || c.partyName === inv.partyName
      );
      const payment = snapshot.payments.find((p) => p.invoiceId === inv.id);
      const stageInfo = resolveCollectionStageForInvoice(
        inv,
        referenceDate,
        snapshot.organization.name
      );
      return {
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        partyId: inv.partyId,
        customerName: inv.partyName,
        customerPhone: party?.phone || conv?.partyPhone || '+966500000111',
        conversationId: conv?.id,
        paymentId: payment?.id,
        issueDate: inv.issueDate,
        dueDate: stageInfo.dueDate,
        daysToDue: stageInfo.daysToDue,
        amountSar: round2(inv.totalAmount ?? inv.subtotal ?? 0),
        stage: stageInfo.stage,
        stageLabelAr: stageInfo.stageLabelAr,
        nextReminderDate: inv.nextReminderDate || stageInfo.nextReminderDate,
        promisedPayDate: inv.promisedPayDate,
        lastReminderAt: inv.lastReminderAt,
        paymentLinkUrl:
          inv.paymentLinkUrl ||
          `https://pay.madar.sa/inv/${inv.invoiceNumber}`,
        recommendedMessage: stageInfo.recommendedMessage,
        urgencyRank: stageInfo.urgencyRank,
      };
    })
    .sort((a, b) => {
      if (a.urgencyRank !== b.urgencyRank) return a.urgencyRank - b.urgencyRank;
      return a.daysToDue - b.daysToDue;
    });
}

function normalizeBankRefToken(val: string | null | undefined): string {
  return (val || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function matchBankTransferReceiptToLedger(params: {
  extractedReceipt: ExtractedBankReceiptPayload;
  invoices: Invoice[];
  payments: Payment[];
  bankTransactions: BankTransaction[];
  orgId: string;
  targetInvoiceId?: string;
}): BankReceiptMatchResult {
  const {
    extractedReceipt,
    invoices,
    payments,
    bankTransactions,
    orgId,
    targetInvoiceId,
  } = params;

  const receiptAmount =
    typeof extractedReceipt.amountSar === 'number' &&
    Number.isFinite(extractedReceipt.amountSar)
      ? round2(extractedReceipt.amountSar)
      : null;

  if (receiptAmount === null || receiptAmount <= 0) {
    return {
      matched: false,
      matchScore: 0,
      bankTransaction: null,
      invoice: null,
      payment: null,
      officialReceiptText: '',
      discrepancyReason:
        'تعذر قراءة مبلغ الحوالة من الإيصال المرسل. يرجى إرسال صورة أوضح لإيصال التحويل.',
    };
  }

  const refToken = normalizeBankRefToken(extractedReceipt.bankReference);
  const orgBankTxs = bankTransactions.filter((b) => b.orgId === orgId);

  let bestTx: BankTransaction | null = null;
  let bestTxScore = -1;

  for (const tx of orgBankTxs) {
    const amountDiff = Math.abs(tx.creditAmount - receiptAmount);
    if (amountDiff > 5) continue;

    let score = 0;
    const txRefToken = normalizeBankRefToken(tx.reference);
    const txDescToken = normalizeBankRefToken(tx.description);

    if (
      refToken &&
      refToken.length >= 4 &&
      (txRefToken.includes(refToken) ||
        refToken.includes(txRefToken) ||
        txDescToken.includes(refToken))
    ) {
      score += 70;
    }

    if (amountDiff <= 0.5) {
      score += 50;
    } else if (amountDiff <= 5) {
      score += 25;
    }

    if (
      extractedReceipt.transferDate &&
      /^\d{4}-\d{2}-\d{2}$/.test(extractedReceipt.transferDate)
    ) {
      const daysDiff = Math.abs(
        diffIsoDays(tx.valueDate.slice(0, 10), extractedReceipt.transferDate)
      );
      if (daysDiff <= 1) score += 20;
      else if (daysDiff <= 3) score += 10;
    }

    if (tx.status === 'unmatched') {
      score += 5;
    }

    if (score > bestTxScore) {
      bestTxScore = score;
      bestTx = tx;
    }
  }

  const openSalesInvoices = invoices.filter(
    (inv) =>
      inv.orgId === orgId &&
      !inv.archivedAt &&
      inv.direction === 'sales' &&
      inv.status === 'awaiting_payment'
  );

  let matchedInvoice: Invoice | null = null;
  if (targetInvoiceId) {
    const candidate = openSalesInvoices.find((i) => i.id === targetInvoiceId);
    if (candidate) {
      const invAmt = round2(candidate.totalAmount ?? candidate.subtotal ?? 0);
      if (Math.abs(invAmt - receiptAmount) <= 5) {
        matchedInvoice = candidate;
      }
    }
  }

  if (!matchedInvoice) {
    matchedInvoice =
      openSalesInvoices.find((i) => {
        const invAmt = round2(i.totalAmount ?? i.subtotal ?? 0);
        return Math.abs(invAmt - receiptAmount) <= 0.5;
      }) ||
      openSalesInvoices.find((i) => {
        const invAmt = round2(i.totalAmount ?? i.subtotal ?? 0);
        return Math.abs(invAmt - receiptAmount) <= 5;
      }) ||
      null;
  }

  const matchedPayment = matchedInvoice
    ? payments.find(
        (p) => p.orgId === orgId && p.invoiceId === matchedInvoice!.id
      ) || null
    : null;

  if (!bestTx || bestTxScore < 50) {
    return {
      matched: false,
      matchScore: Math.max(0, bestTxScore),
      bankTransaction: null,
      invoice: matchedInvoice,
      payment: matchedPayment,
      officialReceiptText: '',
      discrepancyReason: `تم استخلاص مبلغ ${receiptAmount.toFixed(2)} ر.س${
        extractedReceipt.bankReference
          ? ` (مرجع ${extractedReceipt.bankReference})`
          : ''
      } من الإيصال، لكن لم تنعكس حوالة مطابقة في كشف الحساب البنكي حتى الآن. سيتم التحقق فور نزول الحركة.`,
    };
  }

  if (!matchedInvoice) {
    return {
      matched: false,
      matchScore: bestTxScore,
      bankTransaction: bestTx,
      invoice: null,
      payment: null,
      officialReceiptText: '',
      discrepancyReason: `تم العثور على الحركة البنكية (${bestTx.reference}) بمبلغ ${bestTx.creditAmount.toFixed(2)} ر.س، لكن لم يتم العثور على فاتورة مبيعات مفتوحة مطابقة لنفس المبلغ.`,
    };
  }

  const confirmedRef =
    extractedReceipt.bankReference || bestTx.reference || 'حوالة بنكية';
  const confirmedDate =
    extractedReceipt.transferDate || bestTx.valueDate || '';
  const officialReceiptText = `✅ إيصال استلام سداد رسمي\nشكراً ${matchedInvoice.partyName}، تم التحقق الآلي من حوالتكم البنكية ومطابقتها مع الحساب البنكي.\n• رقم الفاتورة: ${matchedInvoice.invoiceNumber}\n• المبلغ المستلم: ${bestTx.creditAmount.toFixed(2)} ر.س\n• المرجع البنكي: ${confirmedRef} (${bestTx.bankName})\n• تاريخ التسوية: ${confirmedDate}\n• الحالة: مسددة ومغلقة بالكامل.`;

  return {
    matched: true,
    matchScore: bestTxScore,
    bankTransaction: bestTx,
    invoice: matchedInvoice,
    payment: matchedPayment,
    officialReceiptText,
  };
}

export function computePredictiveCashflowGuard(params: {
  snapshot: LedgerSnapshot;
  erp?: OrgErpState | null;
  referenceDate?: string;
  horizonDays?: number;
  openingCashOverrideSar?: number;
}): PredictiveCashflowGuardResult {
  const {
    snapshot,
    erp,
    referenceDate = new Date().toISOString().slice(0, 10),
    horizonDays = 30,
    openingCashOverrideSar,
  } = params;

  const baseline = computeCashFlowBaseline({
    invoices: snapshot.invoices,
    payments: snapshot.payments,
    bankTransactions: snapshot.bankTransactions,
  });

  const openingCashSar =
    typeof openingCashOverrideSar === 'number' &&
    Number.isFinite(openingCashOverrideSar)
      ? round2(openingCashOverrideSar)
      : round2(baseline.bankCashOpeningSar);

  const openReceivables = snapshot.invoices.filter(
    (i) =>
      i.orgId === snapshot.organization.id &&
      !i.archivedAt &&
      i.direction === 'sales' &&
      i.status === 'awaiting_payment'
  );

  // Sum upcoming obligations from live HR Payroll, Operating Rent budgets, and Open Supplier Invoices
  const activeEmployees = (erp?.employees || []).filter(
    (e) => e.status === 'active'
  );
  const totalPayrollCommitmentsSar =
    activeEmployees.length > 0
      ? round2(
          activeEmployees.reduce(
            (s, e) =>
              s +
              e.basicSalarySar +
              e.housingAllowanceSar +
              e.transportAllowanceSar,
            0
          )
        )
      : 24500;

  const operatingBudgets = (snapshot.organization.expenseBudgets || []).filter(
    (b) => b.sourceType === 'operating'
  );
  const totalRentCommitmentsSar =
    operatingBudgets.length > 0
      ? round2(
          operatingBudgets.reduce(
            (s, b) => s + Math.max(0, b.monthlyLimitSar),
            0
          )
        )
      : 4500;

  const unpaidSupplierInvoices = snapshot.invoices.filter(
    (i) =>
      i.orgId === snapshot.organization.id &&
      !i.archivedAt &&
      i.direction === 'purchase' &&
      i.status !== 'disputed' &&
      i.issueDate.slice(0, 7) === referenceDate.slice(0, 7)
  );
  const openPurchaseOrdersSar = round2(
    (erp?.purchaseOrders || [])
      .filter((po) => po.status === 'draft' || po.status === 'sent')
      .reduce((s, po) => s + (po.totalSar || 0), 0)
  );
  const totalSupplierCommitmentsSar = round2(
    unpaidSupplierInvoices.reduce(
      (s, i) => s + (i.totalAmount ?? i.subtotal ?? 0),
      0
    ) + openPurchaseOrdersSar
  );

  const payrollOffset = Math.min(horizonDays, 20);
  const rentOffset = Math.min(horizonDays, 16);
  const suppliersOffset = Math.min(horizonDays, 18);

  const receivableByDate = new Map<string, number>();
  let expectedReceivablesTotalSar = 0;
  let recoverableByCollectionsSar = 0;
  const targetInvoiceIdsToCollect: string[] = [];

  for (const inv of openReceivables) {
    const amt = round2(inv.totalAmount ?? inv.subtotal ?? 0);
    if (amt <= 0) continue;
    targetInvoiceIdsToCollect.push(inv.id);
    recoverableByCollectionsSar = round2(recoverableByCollectionsSar + amt);

    // Only count scheduled inflow inside horizon if it has a promisedPayDate or future dueDate
    const targetDate = inv.promisedPayDate || inv.dueDate;
    if (targetDate && /^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
      const offset = diffIsoDays(referenceDate, targetDate);
      if (offset >= 0 && offset <= horizonDays) {
        expectedReceivablesTotalSar = round2(expectedReceivablesTotalSar + amt);
        receivableByDate.set(
          targetDate,
          round2((receivableByDate.get(targetDate) || 0) + amt)
        );
      }
    }
  }

  let runningCash = openingCashSar;
  let firstDeficitDate: string | null = null;
  let daysUntilFirstDeficit: number | null = null;
  let projectedLowestCashSar = openingCashSar;
  let projectedLowestCashDate = referenceDate;

  const days: PredictiveCashflowDayPoint[] = [];

  for (let offset = 0; offset <= horizonDays; offset++) {
    const dateKey = shiftIsoDateDays(referenceDate, offset);
    const expectedCollectionsSar = round2(receivableByDate.get(dateKey) || 0);
    const committedPayrollSar =
      offset === payrollOffset ? totalPayrollCommitmentsSar : 0;
    const committedRentSar = offset === rentOffset ? totalRentCommitmentsSar : 0;
    const committedSuppliersSar =
      offset === suppliersOffset ? totalSupplierCommitmentsSar : 0;

    const totalOutflowsSar = round2(
      committedPayrollSar + committedRentSar + committedSuppliersSar
    );
    const netChangeSar = round2(expectedCollectionsSar - totalOutflowsSar);
    runningCash = round2(runningCash + netChangeSar);

    const commitmentLabels: string[] = [];
    if (committedRentSar > 0) commitmentLabels.push('إيجار وتشغيل');
    if (committedSuppliersSar > 0) commitmentLabels.push('فواتير موردين');
    if (committedPayrollSar > 0) commitmentLabels.push('مسير الرواتب');

    const isDeficit = runningCash < 0;
    if (isDeficit && firstDeficitDate === null) {
      firstDeficitDate = dateKey;
      daysUntilFirstDeficit = offset;
    }
    if (runningCash < projectedLowestCashSar) {
      projectedLowestCashSar = runningCash;
      projectedLowestCashDate = dateKey;
    }

    days.push({
      dayOffset: offset,
      dateKey,
      shortDateLabel: `${dateKey.slice(5, 7)}/${dateKey.slice(8, 10)}`,
      expectedCollectionsSar,
      committedPayrollSar,
      committedRentSar,
      committedSuppliersSar,
      totalOutflowsSar,
      netChangeSar,
      projectedCashSar: runningCash,
      isDeficit,
      commitmentLabels,
    });
  }

  const totalCommitmentsSar = round2(
    totalPayrollCommitmentsSar +
      totalRentCommitmentsSar +
      totalSupplierCommitmentsSar
  );
  const hasDeficitAlert = projectedLowestCashSar < 0;
  const deficitAmountSar = hasDeficitAlert
    ? round2(Math.abs(projectedLowestCashSar))
    : 0;
  const deficitWithin15To30Window =
    daysUntilFirstDeficit !== null &&
    daysUntilFirstDeficit >= 15 &&
    daysUntilFirstDeficit <= 30;

  // Immediate WhatsApp collection wave brings unscheduled/overdue receivables forward prior to payroll
  const unscheduledReceivablesSar = round2(
    Math.max(0, recoverableByCollectionsSar - expectedReceivablesTotalSar)
  );
  const postCollectionLowestCashSar = round2(
    projectedLowestCashSar +
      (unscheduledReceivablesSar > 0
        ? unscheduledReceivablesSar
        : recoverableByCollectionsSar * 0.5)
  );

  const singleOwnerAlertMessage = hasDeficitAlert
    ? `تنبيه نزيف السيولة (قبل ${daysUntilFirstDeficit} يوماً): من المتوقع حدوث عجز نقدي بقيمة ${deficitAmountSar.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ر.س بتاريخ ${projectedLowestCashDate} بسبب التزامات الرواتب (${totalPayrollCommitmentsSar.toLocaleString('en-US')} ر.س) والإيجار والموردين (${round2(totalRentCommitmentsSar + totalSupplierCommitmentsSar).toLocaleString('en-US')} ر.س) مقابل سيولة حالية ${openingCashSar.toLocaleString('en-US')} ر.س. القرار الفوري المقترح: إطلاق حملة تحصيل عبر واتساب لـ ${targetInvoiceIdsToCollect.length} فواتير مفتوحة بقيمة ${recoverableByCollectionsSar.toLocaleString('en-US')} ر.س الآن لتغطية الفجوة.`
    : `الوضع النقدي مستقر خلال الـ ${horizonDays} يوماً القادمة بأدنى رصيد متوقع ${projectedLowestCashSar.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ر.س. يمكنك تسريع تحصيل ${targetInvoiceIdsToCollect.length} فواتير مفتوحة بقيمة ${recoverableByCollectionsSar.toLocaleString('en-US')} ر.س لتعزيز الاحتياطي النقدي.`;

  const recommendedActionLabel =
    targetInvoiceIdsToCollect.length > 0
      ? `تنفيذ حملة التحصيل الاستباقي الآن (${targetInvoiceIdsToCollect.length} فواتير)`
      : 'مراجعة المصروفات والالتزامات القادمة';

  return {
    referenceDate,
    horizonDays,
    openingCashSar,
    expectedReceivablesTotalSar,
    totalPayrollCommitmentsSar,
    totalRentCommitmentsSar,
    totalSupplierCommitmentsSar,
    totalCommitmentsSar,
    hasDeficitAlert,
    deficitWithin15To30Window,
    firstDeficitDate,
    daysUntilFirstDeficit,
    deficitAmountSar,
    projectedLowestCashSar,
    projectedLowestCashDate,
    postCollectionLowestCashSar,
    recoverableByCollectionsSar,
    targetInvoiceIdsToCollect,
    singleOwnerAlertMessage,
    recommendedActionLabel,
    days,
  };
}


