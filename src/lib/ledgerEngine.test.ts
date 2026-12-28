import test from 'node:test';
import assert from 'node:assert/strict';
import {
  UNALLOCATED_DEPARTMENT_ID,
  analyzeFinancialAuditAnomalies,
  autoArchiveOldRecords,
  buildAnalyticsFilterOptions,
  buildCollectionQueue,
  calculateGatewaySettlement,
  composeCfoWhatsAppPerformanceReport,
  computeCashFlowBaseline,
  computeDailyCashFlowComparison,
  computeDashboardKpis,
  computeExpenseBudgetBurnRate,
  computeExpenseBudgetMoMComparison,
  computeExpenseBudgetQoQComparison,
  computeFinancingReadiness,
  computeNextScheduledRun,
  computePredictiveCashflowGuard,
  computeQuarterlySupplierAnalysis,
  computeStrictMinUnitPrice,
  computeSuppliersDirectoryStats,
  computeTieredVolumeQuote,
  computeUnitEconomics,
  computeYoYFinancialComparison,
  convertBetweenCurrencies,
  convertFromSar,
  convertToSar,
  decodeZatcaTlvBase64,
  detectCsvDelimiter,
  detectStalePendingPurchaseInvoices,
  encodeZatcaTlvBase64,
  evaluatePurchaseVariance,
  formatArabicQuarterLabel,
  generateSupplierDisputeMessage,
  getPreviousCalendarMonthKey,
  getPreviousQuarterKey,
  getQuarterKeyFromMonthKey,
  getQuarterMonths,
  identifyDeadStock,
  inspectBankCsvColumns,
  isOlderThanOneYear,
  isValidWhatsAppPhone,
  matchBankTransferReceiptToLedger,
  normalizeExchangeRate,
  parseSaudiBankCsv,
  reconcileBankWithPayments,
  resolveArabicWeekdayPromiseDate,
  resolveCollectionStageForInvoice,
  resolvePurchaseInvoiceDepartmentIds,
  shouldDispatchScheduledReport,
  simulateCashFlowForecast,
  tryParseStructuredInvoicePayload,
  validateSalesOffer,
} from './ledgerEngine';
import { mergeVoiceTranscript } from '../hooks/useVoiceToText';
import { loadThemeMode, saveThemeMode } from './themePreferences';
import { createInitialSeedState } from './seedData';
import { buildSeedErpStateForOrg } from './erpSeedData';
import type {
  Alert,
  BankTransaction,
  Invoice,
  InvoiceItem,
  Item,
  LedgerSnapshot,
  Organization,
  Payment,
  Reconciliation,
  WhatsAppReportDispatch,
  WhatsAppReportSchedule,
} from '../types/ledger';

const sampleOrg: Organization = {
  id: 'org_test',
  name: 'محمصة نجد المختصة',
  activityType: 'specialty_coffee',
  activityLabel: 'تحميص وتجارة القهوة المختصة',
  vatNumber: '310456789000003',
  maxDiscountPct: 10,
  vatRate: 0.15,
  currency: 'SAR',
  city: 'الرياض',
};

const sampleItems: Item[] = [
  {
    id: 'item_1',
    orgId: 'org_test',
    sku: 'COF-ETH-1KG',
    name: 'حبوب قهوة إثيوبية يرغاتشيف 1 كجم',
    unit: 'كيس',
    sellingPrice: 120,
    minAllowedPrice: 105,
    lastPurchaseCost: 68,
    lastPurchaseQty: 20,
    stockQty: 45,
  },
  {
    id: 'item_2',
    orgId: 'org_test',
    sku: 'CUP-12OZ-500',
    name: 'أكواب ورقية مزدوجة 12 أونص (500 حبة)',
    unit: 'كرتون',
    sellingPrice: 160,
    minAllowedPrice: 148,
    lastPurchaseCost: 110,
    lastPurchaseQty: 10,
    stockQty: 12,
  },
];

test('computeStrictMinUnitPrice enforces whichever is stricter between item floor and org max discount', () => {
  // 120 with 10% max discount => 108, which is higher than minAllowedPrice 105 -> strict floor = 108
  assert.equal(computeStrictMinUnitPrice(sampleItems[0], 10), 108);
  // 160 with 10% max discount => 144, which is lower than minAllowedPrice 148 -> strict floor = 148
  assert.equal(computeStrictMinUnitPrice(sampleItems[1], 10), 148);
});

test('validateSalesOffer rejects discounts below threshold and clamps safely', () => {
  const rejected = validateSalesOffer(sampleItems[0], 100, 5, 10);
  assert.equal(rejected.allowed, false);
  assert.equal(rejected.strictFloorPrice, 108);
  assert.equal(rejected.clampedUnitPrice, 108);

  const accepted = validateSalesOffer(sampleItems[0], 110, 5, 10);
  assert.equal(accepted.allowed, true);
  assert.equal(accepted.clampedUnitPrice, 110);

  const overStock = validateSalesOffer(sampleItems[1], 155, 25, 10);
  assert.equal(overStock.allowed, false);
});

test('evaluatePurchaseVariance flags price hikes and never guesses missing numbers', () => {
  const result = evaluatePurchaseVariance(
    {
      supplierName: 'شركة الرواد للبن الأخضر',
      invoiceNumber: 'INV-9921',
      issueDate: '2026-12-01',
      subtotal: 1580,
      vatAmount: 237,
      totalAmount: 1817,
      lineItems: [
        {
          description: 'حبوب قهوة إثيوبية يرغاتشيف 1 كجم',
          quantity: 20,
          unitPrice: 79, // up from 68 (+16.18%)
          lineTotal: 1580,
        },
      ],
    },
    sampleItems
  );

  assert.equal(result.hasVariance, true);
  assert.equal(result.totalPriceImpactSar, 220);
  assert.equal(result.evaluatedItems[0].priceVariancePct, 16.18);

  const unclear = evaluatePurchaseVariance(
    {
      supplierName: 'مؤسسة التغليف الحديث',
      invoiceNumber: 'INV-4402',
      issueDate: '2026-12-02',
      subtotal: null,
      vatAmount: null,
      totalAmount: 1265,
      lineItems: [
        {
          description: 'أكواب ورقية مزدوجة 12 أونص (500 حبة)',
          quantity: null,
          unitPrice: 110,
          lineTotal: null,
          unclearField: 'الكمية مطموسة في الصورة',
        },
      ],
    },
    sampleItems
  );

  assert.equal(unclear.needsHumanReview, true);
  assert.equal(unclear.evaluatedItems[0].quantity, null);
});

test('calculateGatewaySettlement computes Mada & Tabby fees plus 15% VAT on fees accurately', () => {
  const mada = calculateGatewaySettlement(1000, 'mada', 0.15);
  assert.equal(mada.gatewayFee, 10);
  assert.equal(mada.feeVat, 1.5);
  assert.equal(mada.netExpected, 988.5);

  const link = calculateGatewaySettlement(500, 'payment_link', 0.15);
  // 500 * 2.2% + 1 = 12.00; VAT = 1.80; net = 486.20
  assert.equal(link.gatewayFee, 12);
  assert.equal(link.feeVat, 1.8);
  assert.equal(link.netExpected, 486.2);
});

test('reconcileBankWithPayments matches clean deposits, flags fee discrepancies, and surfaces unmatched credits', () => {
  const payments: Payment[] = [
    {
      id: 'pay_1',
      orgId: 'org_test',
      invoiceId: 'inv_1',
      invoiceNumber: 'SAL-101',
      partyName: 'مقهى السحاب',
      method: 'mada',
      grossAmount: 1000,
      gatewayFee: 10,
      feeVat: 1.5,
      netExpected: 988.5,
      status: 'settled',
      settlementBatchRef: 'BATCH-701',
    },
    {
      id: 'pay_2',
      orgId: 'org_test',
      invoiceId: 'inv_2',
      invoiceNumber: 'SAL-102',
      partyName: 'عميل تمارا',
      method: 'tamara',
      grossAmount: 1000,
      gatewayFee: 60,
      feeVat: 9,
      netExpected: 931,
      status: 'settled',
      settlementBatchRef: 'BATCH-702',
    },
  ];

  const bankTxs: BankTransaction[] = [
    {
      id: 'bank_1',
      orgId: 'org_test',
      bankName: 'مصرف الراجحي',
      reference: 'FT-1001',
      valueDate: '2026-12-01',
      description: 'تسوية مدى BATCH-701',
      creditAmount: 988.5,
      status: 'unmatched',
    },
    {
      id: 'bank_2',
      orgId: 'org_test',
      bankName: 'مصرف الراجحي',
      reference: 'FT-1002',
      valueDate: '2026-12-01',
      description: 'تسوية تمارا BATCH-702',
      creditAmount: 916, // 15 SAR discrepancy
      status: 'unmatched',
    },
    {
      id: 'bank_3',
      orgId: 'org_test',
      bankName: 'مصرف الراجحي',
      reference: 'FT-9999',
      valueDate: '2026-12-02',
      description: 'حوالة عميل غير معروف',
      creditAmount: 2450,
      status: 'unmatched',
    },
  ];

  const { newReconciliations } = reconcileBankWithPayments(
    'org_test',
    bankTxs,
    payments,
    []
  );

  assert.equal(newReconciliations.length, 3);
  assert.equal(newReconciliations[0].status, 'matched');
  assert.equal(newReconciliations[0].variance, 0);
  assert.equal(newReconciliations[1].status, 'fee_variance');
  assert.equal(newReconciliations[1].variance, -15);
  assert.equal(newReconciliations[2].status, 'unmatched');
});

test('tryParseStructuredInvoicePayload parses valid ZATCA JSON safely', () => {
  const payload = tryParseStructuredInvoicePayload(
    JSON.stringify({
      supplierName: 'مورد تجريبي',
      invoiceNumber: 'ZATCA-55',
      issueDate: '2026-12-02',
      subtotal: 200,
      vatAmount: 30,
      totalAmount: 230,
      lineItems: [
        { description: 'صنف', quantity: 2, unitPrice: 100, lineTotal: 200 },
      ],
    })
  );
  assert.ok(payload);
  assert.equal(payload.invoiceNumber, 'ZATCA-55');
});

test('computeDashboardKpis aggregates ledger state accurately', () => {
  const invoices: Invoice[] = [
    {
      id: 'inv_s1',
      orgId: 'org_test',
      direction: 'sales',
      invoiceNumber: 'SAL-1',
      partyId: 'p1',
      partyName: 'عميل 1',
      issueDate: '2026-12-01',
      subtotal: 1000,
      vatAmount: 150,
      totalAmount: 1150,
      status: 'paid',
      source: 'sales_agent',
      hasVariance: false,
      needsHumanReview: false,
      createdAt: '2026-12-01T10:00:00Z',
    },
  ];
  const reconciliations: Reconciliation[] = [
    {
      id: 'r1',
      orgId: 'org_test',
      bankTransactionId: 'b1',
      grossAmount: 500,
      gatewayFee: 0,
      feeVat: 0,
      netExpected: 500,
      bankCredit: 500,
      variance: 500,
      status: 'unmatched',
    },
  ];
  const alerts: Alert[] = [
    {
      id: 'a1',
      orgId: 'org_test',
      type: 'price_hike',
      severity: 'high',
      title: 'ارتفاع سعر',
      description: 'تفاصيل',
      entityType: 'invoice',
      entityId: 'inv_p1',
      status: 'open',
      createdAt: '2026-12-01T10:00:00Z',
    },
  ];

  const kpis = computeDashboardKpis({
    org: sampleOrg,
    invoices,
    payments: [],
    reconciliations,
    alerts,
  });

  assert.equal(kpis.unreconciledAmount, 500);
  assert.equal(kpis.priceHikeAlertsCount, 1);
  assert.equal(kpis.whatsappOrdersCount, 1);
  assert.equal(kpis.whatsappPaidOrdersCount, 1);
});

test('encodeZatcaTlvBase64 and decodeZatcaTlvBase64 round-trip Arabic seller & VAT accurately', () => {
  const qr = encodeZatcaTlvBase64({
    sellerName: 'شركة الرواد للبن الأخضر',
    vatNumber: '300112233400003',
    timestamp: '2026-12-02T10:30:00Z',
    totalWithVat: 1150.0,
    vatAmount: 150.0,
  });

  const decoded = decodeZatcaTlvBase64(qr);
  assert.ok(decoded);
  assert.equal(decoded.sellerName, 'شركة الرواد للبن الأخضر');
  assert.equal(decoded.vatNumber, '300112233400003');
  assert.equal(decoded.totalWithVat, 1150);
  assert.equal(decoded.vatAmount, 150);
  assert.equal(decoded.subtotal, 1000);

  const parsedPayload = tryParseStructuredInvoicePayload(qr);
  assert.ok(parsedPayload);
  assert.equal(parsedPayload.supplierName, 'شركة الرواد للبن الأخضر');
  assert.equal(decodeZatcaTlvBase64('not-valid-tlv'), null);
});

test('parseSaudiBankCsv parses Arabic and English bank CSV rows cleanly', () => {
  const csv = `التاريخ,المرجع,الوصف,دائن,البنك
2026-12-02,FT-8801,"تسوية مدى - دفعة صباحية",988.50,مصرف الراجحي
2026-12-02,FT-8802,حوالة عميل رقم 105,1500.00,البنك الأهلي`;

  const rows = parseSaudiBankCsv(csv);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].reference, 'FT-8801');
  assert.equal(rows[0].creditAmount, 988.5);
  assert.equal(rows[1].bankName, 'البنك الأهلي');
  assert.equal(rows[1].creditAmount, 1500);
});

test('generateSupplierDisputeMessage builds accurate Arabic WhatsApp dispute draft', () => {
  const msg = generateSupplierDisputeMessage(
    {
      id: 'inv_p1',
      orgId: 'org_test',
      direction: 'purchase',
      invoiceNumber: 'RWD-900',
      partyId: 'sup_1',
      partyName: 'شركة الرواد',
      issueDate: '2026-12-01',
      subtotal: 1580,
      vatAmount: 237,
      totalAmount: 1817,
      status: 'pending_review',
      source: 'whatsapp_pdf',
      hasVariance: true,
      needsHumanReview: true,
      createdAt: '2026-12-01T10:00:00Z',
    },
    [
      {
        id: 'ii_1',
        invoiceId: 'inv_p1',
        orgId: 'org_test',
        description: 'بن إثيوبي',
        quantity: 20,
        unitPrice: 79,
        previousUnitPrice: 68,
        priceVariancePct: 16.18,
        lineTotal: 1580,
      },
    ]
  );

  assert.ok(msg.includes('RWD-900'));
  assert.ok(msg.includes('بن إثيوبي'));
  assert.ok(msg.includes('+16.2%'));
});

test('computeTieredVolumeQuote applies volume discount without breaching strict floor', () => {
  const tier10 = computeTieredVolumeQuote(sampleItems[0], 10, 10);
  assert.equal(tier10.tierDiscountPct, 5);
  assert.equal(tier10.unitPrice, 114); // 120 * 0.95 = 114 >= 108

  const tier25 = computeTieredVolumeQuote(sampleItems[1], 30, 10);
  // 160 * 0.90 = 144, but minAllowedPrice is 148 -> clamped at 148!
  assert.equal(tier25.unitPrice, 148);
  assert.equal(tier25.strictFloorPrice, 148);
});

test('computeUnitEconomics, identifyDeadStock, and computeFinancingReadiness evaluate ledger modules cleanly', () => {
  const invoices: Invoice[] = [
    {
      id: 'inv_p_pending',
      orgId: 'org_test',
      direction: 'purchase',
      invoiceNumber: 'P-1',
      partyId: 'sup_1',
      partyName: 'مورد',
      issueDate: '2026-12-01',
      subtotal: 1580,
      vatAmount: 237,
      totalAmount: 1817,
      status: 'pending_review',
      source: 'whatsapp_pdf',
      hasVariance: true,
      needsHumanReview: true,
      createdAt: '2026-12-01T10:00:00Z',
    },
  ];
  const econ = computeUnitEconomics(sampleItems, invoices, [
    {
      id: 'ii_p1',
      invoiceId: 'inv_p_pending',
      orgId: 'org_test',
      itemId: 'item_1',
      description: sampleItems[0].name,
      quantity: 20,
      unitPrice: 82,
      lineTotal: 1640,
    },
  ]);

  assert.equal(econ[0].marginErosionAlert, true);
  assert.ok((econ[0].suggestedSellingPrice ?? 0) > sampleItems[0].sellingPrice);

  const dead = identifyDeadStock(sampleItems, invoices, []);
  assert.equal(dead.length, 1);
  assert.equal(dead[0].itemId, 'item_1');

  const readiness = computeFinancingReadiness({
    invoices,
    reconciliations: [],
    kpis: {
      unreconciledAmount: 0,
      unreconciledCount: 0,
      priceHikeAlertsCount: 1,
      pendingReviewInvoicesCount: 1,
      whatsappOrdersCount: 0,
      whatsappPaidOrdersCount: 0,
      whatsappLinksTotal: 0,
      estimatedNetMarginPct: 28,
      totalSalesSar: 5000,
      totalPurchasesSar: 3000,
    },
  });
  assert.equal(readiness.netOperatingMarginPct, 28);
  assert.equal(readiness.readinessChecklist.length, 3);
});

test('multi-currency conversion helpers normalize rates and convert accurately between SAR, USD, and EUR', () => {
  assert.equal(normalizeExchangeRate('SAR', 99), 1);
  assert.equal(normalizeExchangeRate('USD'), 3.75);
  assert.equal(normalizeExchangeRate('EUR', 4.12), 4.12);

  assert.equal(convertToSar(100, 'USD'), 375);
  assert.equal(convertFromSar(375, 'USD'), 100);
  assert.equal(convertToSar(200, 'EUR', 4.1), 820);

  const usdToEur = convertBetweenCurrencies(100, 'USD', 'EUR', {
    USD: 3.75,
    EUR: 4.05,
  });
  assert.equal(usdToEur.amountInSar, 375);
  assert.equal(usdToEur.convertedAmount, 92.59);
});

test('parseSaudiBankCsv and reconcileBankWithPayments convert USD/EUR bank rows to SAR accurately', () => {
  const multiCsv = `التاريخ,المرجع,الوصف,دائن,العملة,سعر الصرف,البنك
2026-12-02,FX-USD-1,تسوية مدى BATCH-USD,263.60,USD,3.75,مصرف الراجحي
2026-12-02,FX-EUR-2,حوالة دولية عميل أوروبا,500.00,EUR,4.05,البنك الأهلي`;

  const parsed = parseSaudiBankCsv(multiCsv);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].currency, 'USD');
  assert.equal(parsed[0].originalCreditAmount, 263.6);
  assert.equal(parsed[0].creditAmount, 988.5);
  assert.equal(parsed[1].currency, 'EUR');
  assert.equal(parsed[1].creditAmount, 2025);

  const payments: Payment[] = [
    {
      id: 'pay_usd',
      orgId: 'org_test',
      invoiceId: 'inv_usd',
      invoiceNumber: 'SAL-USD-1',
      partyName: 'عميل دولي',
      method: 'mada',
      currency: 'USD',
      exchangeRateToSar: 3.75,
      originalGrossAmount: 266.67,
      grossAmount: 1000,
      gatewayFee: 10,
      feeVat: 1.5,
      netExpected: 988.5,
      status: 'paid_unsettled',
      settlementBatchRef: 'BATCH-USD',
    },
  ];

  const { newReconciliations } = reconcileBankWithPayments(
    'org_test',
    parsed.map((row, idx) => ({
      ...row,
      id: `b_${idx}`,
      orgId: 'org_test',
      status: 'unmatched' as const,
    })),
    payments,
    []
  );

  assert.equal(newReconciliations[0].status, 'matched');
  assert.equal(newReconciliations[0].currency, 'USD');
  assert.equal(newReconciliations[0].originalBankCredit, 263.6);
  assert.equal(newReconciliations[1].status, 'unmatched');
  assert.equal(newReconciliations[1].currency, 'EUR');
  assert.equal(newReconciliations[1].bankCredit, 2025);
});

test('computeCashFlowBaseline and simulateCashFlowForecast project inflows, outflows, receivables, and cash deficit runway', () => {
  const invoices: Invoice[] = [
    {
      id: 's1',
      orgId: 'org_test',
      direction: 'sales',
      invoiceNumber: 'SAL-1',
      partyId: 'c1',
      partyName: 'عميل 1',
      issueDate: '2026-12-01',
      subtotal: 4000,
      vatAmount: 600,
      totalAmount: 4600,
      status: 'paid',
      source: 'sales_agent',
      hasVariance: false,
      needsHumanReview: false,
      createdAt: '2026-12-01T10:00:00Z',
    },
    {
      id: 's2',
      orgId: 'org_test',
      direction: 'sales',
      invoiceNumber: 'SAL-2',
      partyId: 'c1',
      partyName: 'عميل 1',
      issueDate: '2026-12-02',
      subtotal: 1000,
      vatAmount: 150,
      totalAmount: 1150,
      status: 'awaiting_payment',
      source: 'sales_agent',
      hasVariance: false,
      needsHumanReview: false,
      createdAt: '2026-12-02T10:00:00Z',
    },
    {
      id: 'p1',
      orgId: 'org_test',
      direction: 'purchase',
      invoiceNumber: 'PUR-1',
      partyId: 'sup1',
      partyName: 'مورد 1',
      issueDate: '2026-12-01',
      subtotal: 2000,
      vatAmount: 300,
      totalAmount: 2300,
      status: 'approved',
      source: 'whatsapp_pdf',
      hasVariance: false,
      needsHumanReview: false,
      createdAt: '2026-12-01T10:00:00Z',
    },
  ];
  const payments: Payment[] = [
    {
      id: 'pay_1',
      orgId: 'org_test',
      invoiceId: 's1',
      invoiceNumber: 'SAL-1',
      partyName: 'عميل 1',
      method: 'mada',
      grossAmount: 4600,
      gatewayFee: 46,
      feeVat: 6.9,
      netExpected: 4547.1,
      status: 'settled',
    },
  ];
  const bankTxs: BankTransaction[] = [
    {
      id: 'b_1',
      orgId: 'org_test',
      bankName: 'مصرف الراجحي',
      reference: 'FT-1',
      valueDate: '2026-12-02',
      description: 'تسوية مدى',
      creditAmount: 4547.1,
      status: 'matched',
    },
  ];

  const baseline = computeCashFlowBaseline({
    invoices,
    payments,
    bankTransactions: bankTxs,
  });

  assert.equal(baseline.historicalSalesTotalSar, 5750);
  assert.equal(baseline.pendingReceivablesSar, 1150);
  assert.equal(baseline.historicalPurchasesTotalSar, 2300);
  assert.equal(baseline.bankCashOpeningSar, 4547.1);
  assert.equal(baseline.estimatedMonthlySalesSar, 4600);
  assert.equal(baseline.estimatedMonthlyPurchasesSar, 2300);

  const positiveForecast = simulateCashFlowForecast({
    baseline,
    startDateIso: '2026-12-01T00:00:00Z',
    assumptions: {
      horizonMonths: 6,
      openingCashSar: baseline.bankCashOpeningSar,
      monthlySalesGrowthPct: 10,
      monthlyExpenseGrowthPct: 2,
      receivablesCollectionPct: 100,
      monthlyFixedOpexSar: 500,
    },
  });

  assert.equal(positiveForecast.months.length, 6);
  assert.equal(positiveForecast.months[0].receivablesCollectedSar, 1150);
  assert.equal(positiveForecast.months[1].receivablesCollectedSar, 0);
  assert.equal(positiveForecast.deficitMonthsCount, 0);
  assert.equal(positiveForecast.cashRunwayMonths, null);
  assert.ok(positiveForecast.endingCashBalanceSar > baseline.bankCashOpeningSar);

  const stressForecast = simulateCashFlowForecast({
    baseline,
    startDateIso: '2026-12-01T00:00:00Z',
    assumptions: {
      horizonMonths: 3,
      openingCashSar: 1000,
      monthlySalesGrowthPct: -10,
      monthlyExpenseGrowthPct: 15,
      receivablesCollectionPct: 60,
      monthlyFixedOpexSar: 4000,
    },
  });

  assert.equal(stressForecast.months.length, 3);
  assert.ok(stressForecast.deficitMonthsCount > 0);
  assert.ok(stressForecast.cashRunwayMonths !== null);
  assert.ok(stressForecast.endingCashBalanceSar < 0);
});

test('computeYoYFinancialComparison compares live current-year month against prior-year invoices and benchmarks', () => {
  const orgWithBenchmarks: Organization = {
    ...sampleOrg,
    historicalMonthlyBenchmarks: [
      { monthKey: '2025-11', salesSar: 3000, purchasesSar: 1800, gatewayFeesSar: 100 },
      { monthKey: '2026-11', salesSar: 3600, purchasesSar: 2000, gatewayFeesSar: 120 },
    ],
  };

  const invoices: Invoice[] = [
    // Prior year Dec 2025
    {
      id: 'inv_25_s1',
      orgId: 'org_test',
      direction: 'sales',
      invoiceNumber: 'SAL-2025-1201',
      partyId: 'c1',
      partyName: 'عميل 2025',
      issueDate: '2025-12-05',
      subtotal: 4000,
      vatAmount: 600,
      totalAmount: 4600,
      status: 'paid',
      source: 'sales_agent',
      hasVariance: false,
      needsHumanReview: false,
      createdAt: '2025-12-05T10:00:00Z',
    },
    {
      id: 'inv_25_p1',
      orgId: 'org_test',
      direction: 'purchase',
      invoiceNumber: 'PUR-2025-1201',
      partyId: 's1',
      partyName: 'مورد 2025',
      issueDate: '2025-12-03',
      subtotal: 2500,
      vatAmount: 375,
      totalAmount: 2875,
      status: 'approved',
      source: 'whatsapp_pdf',
      hasVariance: false,
      needsHumanReview: false,
      createdAt: '2025-12-03T10:00:00Z',
    },
    // Current year Dec 2026
    {
      id: 'inv_26_s1',
      orgId: 'org_test',
      direction: 'sales',
      invoiceNumber: 'SAL-2026-1201',
      partyId: 'c1',
      partyName: 'عميل 2026',
      issueDate: '2026-12-04',
      subtotal: 5000,
      vatAmount: 750,
      totalAmount: 5750,
      status: 'paid',
      source: 'sales_agent',
      hasVariance: false,
      needsHumanReview: false,
      createdAt: '2026-12-04T10:00:00Z',
    },
    {
      id: 'inv_26_p1',
      orgId: 'org_test',
      direction: 'purchase',
      invoiceNumber: 'PUR-2026-1201',
      partyId: 's1',
      partyName: 'مورد 2026',
      issueDate: '2026-12-02',
      subtotal: 2700,
      vatAmount: 405,
      totalAmount: 3105,
      status: 'approved',
      source: 'whatsapp_pdf',
      hasVariance: false,
      needsHumanReview: false,
      createdAt: '2026-12-02T10:00:00Z',
    },
  ];

  const payments: Payment[] = [
    {
      id: 'pay_25',
      orgId: 'org_test',
      invoiceId: 'inv_25_s1',
      invoiceNumber: 'SAL-2025-1201',
      partyName: 'عميل 2025',
      method: 'mada',
      grossAmount: 4600,
      gatewayFee: 80,
      feeVat: 20,
      netExpected: 4500,
      status: 'settled',
    },
    {
      id: 'pay_26',
      orgId: 'org_test',
      invoiceId: 'inv_26_s1',
      invoiceNumber: 'SAL-2026-1201',
      partyName: 'عميل 2026',
      method: 'mada',
      grossAmount: 5750,
      gatewayFee: 80,
      feeVat: 20,
      netExpected: 5650,
      status: 'settled',
    },
  ];

  const yoy = computeYoYFinancialComparison({
    org: orgWithBenchmarks,
    invoices,
    payments,
    referenceMonthKey: '2026-12',
    monthsCount: 3,
  });

  assert.equal(yoy.referenceMonthKey, '2026-12');
  assert.equal(yoy.previousYearMonthKey, '2025-12');
  assert.equal(yoy.monthlySeries.length, 3);

  // Dec 2026 vs Dec 2025
  assert.equal(yoy.currentMonthSummary.sales.currentSar, 5000);
  assert.equal(yoy.currentMonthSummary.sales.previousYearSar, 4000);
  assert.equal(yoy.currentMonthSummary.sales.growthPct, 25);

  assert.equal(yoy.currentMonthSummary.expenses.currentSar, 2800);
  assert.equal(yoy.currentMonthSummary.expenses.previousYearSar, 2600);

  // Net profit: 5000 - 2800 = 2200 vs 4000 - 2600 = 1400 (+57.14%)
  assert.equal(yoy.currentMonthSummary.netProfit.currentSar, 2200);
  assert.equal(yoy.currentMonthSummary.netProfit.previousYearSar, 1400);
  assert.equal(yoy.currentMonthSummary.netProfit.growthPct, 57.14);
  assert.equal(yoy.currentMonthSummary.currentMarginPct, 44);
  assert.equal(yoy.currentMonthSummary.previousMarginPct, 35);
  assert.equal(yoy.currentMonthSummary.marginDeltaPctPoints, 9);

  // Nov 2026 vs Nov 2025 falls back to historicalMonthlyBenchmarks
  const novPoint = yoy.monthlySeries.find((m) => m.currentMonthKey === '2026-11');
  assert.ok(novPoint);
  assert.equal(novPoint.currentSalesSar, 3600);
  assert.equal(novPoint.previousSalesSar, 3000);
  assert.equal(novPoint.salesGrowthPct, 20);
});

test('inspectBankCsvColumns detects delimiters, flags incompatible templates, and parses via custom columnMapping', () => {
  const bomSemicolonCsv = `\uFEFFPosting_DT;Seq_No;Narration_AR;Deposit_Val;Ccy_Code;Branch_Bank
2026-12-03;EXT-8812;"تسوية شبكة مدى - دفعة BATCH-DEC02-A";1471.43;SAR;مصرف الراجحي
2026-12-03;EXT-8813;"حوالة دولية عميل - مشروع الرياض";420,00;USD;البنك الأهلي السعودي`;

  assert.equal(detectCsvDelimiter(bomSemicolonCsv), ';');

  const inspection = inspectBankCsvColumns(bomSemicolonCsv);
  assert.equal(inspection.delimiter, ';');
  assert.equal(inspection.isDefaultTemplateCompatible, false);
  assert.deepEqual(inspection.headers, [
    'Posting_DT',
    'Seq_No',
    'Narration_AR',
    'Deposit_Val',
    'Ccy_Code',
    'Branch_Bank',
  ]);
  assert.ok(inspection.missingRequiredFields.includes('description'));
  assert.ok(inspection.missingRequiredFields.includes('creditAmount'));

  // Without custom mapping, incompatible template returns empty array safely
  assert.equal(parseSaudiBankCsv(bomSemicolonCsv).length, 0);

  // With user-assigned custom columnMapping, all rows parse & convert to SAR accurately
  const mappedRows = parseSaudiBankCsv(bomSemicolonCsv, 'بنك افتراضي', {
    delimiter: ';',
    hasHeaderRow: true,
    columnMapping: {
      valueDate: 0,
      reference: 1,
      description: 2,
      creditAmount: 3,
      currency: 4,
      bankName: 5,
      exchangeRate: null,
    },
  });

  assert.equal(mappedRows.length, 2);
  assert.equal(mappedRows[0].valueDate, '2026-12-03');
  assert.equal(mappedRows[0].reference, 'EXT-8812');
  assert.equal(mappedRows[0].description, 'تسوية شبكة مدى - دفعة BATCH-DEC02-A');
  assert.equal(mappedRows[0].creditAmount, 1471.43);
  assert.equal(mappedRows[0].bankName, 'مصرف الراجحي');
  assert.equal(mappedRows[1].currency, 'USD');
  assert.equal(mappedRows[1].originalCreditAmount, 420);
  assert.equal(mappedRows[1].creditAmount, 1575);

  // Headerless tab-delimited CSV support
  const headerlessTabCsv = `2026-12-04\tTAB-01\tإيداع عميل بدون ترويسة\t950.50`;
  const headerlessInspection = inspectBankCsvColumns(headerlessTabCsv, {
    hasHeaderRow: false,
  });
  assert.equal(headerlessInspection.delimiter, '\t');
  assert.equal(headerlessInspection.hasHeaderRow, false);
  assert.equal(headerlessInspection.isDefaultTemplateCompatible, false);

  const headerlessRows = parseSaudiBankCsv(headerlessTabCsv, 'مصرف الإنماء', {
    hasHeaderRow: false,
    columnMapping: {
      valueDate: 0,
      reference: 1,
      description: 2,
      creditAmount: 3,
    },
  });
  assert.equal(headerlessRows.length, 1);
  assert.equal(headerlessRows[0].bankName, 'مصرف الإنماء');
  assert.equal(headerlessRows[0].reference, 'TAB-01');
  assert.equal(headerlessRows[0].creditAmount, 950.5);
});

test('computeExpenseBudgetBurnRate classifies healthy, warning, exceeded, gateway fees, and unallocated expenses accurately', () => {
  const budgetedOrg: Organization = {
    ...sampleOrg,
    expenseBudgets: [
      {
        id: 'b_coffee',
        name: 'البن الأخضر',
        monthlyLimitSar: 1750,
        sourceType: 'purchases',
        keywords: ['بن', 'قهوة', 'الرواد'],
      },
      {
        id: 'b_pack',
        name: 'التغليف والأكواب',
        monthlyLimitSar: 1800,
        sourceType: 'purchases',
        keywords: ['أكواب', 'أغطية', 'الخليج'],
      },
      {
        id: 'b_fees',
        name: 'عمولات الدفع',
        monthlyLimitSar: 450,
        sourceType: 'gateway_fees',
        keywords: ['مدى', 'تابي'],
      },
      {
        id: 'b_opex',
        name: 'تشغيلية ثابتة',
        monthlyLimitSar: 3000,
        sourceType: 'operating',
        keywords: ['إيجار'],
        manualActualSar: 1800,
      },
    ],
  };

  const invoices: Invoice[] = [
    {
      id: 'p1',
      orgId: 'org_test',
      direction: 'purchase',
      invoiceNumber: 'RWD-1',
      partyId: 's1',
      partyName: 'شركة الرواد للبن الأخضر',
      issueDate: '2026-12-01',
      subtotal: 1580,
      vatAmount: 237,
      totalAmount: 1817,
      status: 'pending_review',
      source: 'whatsapp_pdf',
      hasVariance: true,
      needsHumanReview: true,
      createdAt: '2026-12-01T10:00:00Z',
    },
    {
      id: 'p2',
      orgId: 'org_test',
      direction: 'purchase',
      invoiceNumber: 'KLF-2',
      partyId: 's2',
      partyName: 'مصنع الخليج للتغليف',
      issueDate: '2026-12-02',
      subtotal: null,
      vatAmount: null,
      totalAmount: 1495,
      status: 'approved',
      source: 'whatsapp_image',
      hasVariance: false,
      needsHumanReview: true,
      createdAt: '2026-12-02T11:00:00Z',
    },
    {
      id: 'p_unmatched',
      orgId: 'org_test',
      direction: 'purchase',
      invoiceNumber: 'OTH-3',
      partyId: 's3',
      partyName: 'مورد متفرقات عامة',
      issueDate: '2026-12-02',
      subtotal: 100,
      vatAmount: 15,
      totalAmount: 115,
      status: 'approved',
      source: 'manual',
      hasVariance: false,
      needsHumanReview: false,
      createdAt: '2026-12-02T12:00:00Z',
    },
  ];

  const invoiceItems: InvoiceItem[] = [
    {
      id: 'ii1',
      invoiceId: 'p1',
      orgId: 'org_test',
      description: 'حبوب قهوة إثيوبية',
      quantity: 20,
      unitPrice: 79,
      lineTotal: 1580,
    },
    {
      id: 'ii2',
      invoiceId: 'p2',
      orgId: 'org_test',
      description: 'أكواب ورقية مزدوجة',
      quantity: null,
      unitPrice: 110,
      lineTotal: null,
    },
    {
      id: 'ii3',
      invoiceId: 'p2',
      orgId: 'org_test',
      description: 'أغطية أكواب سوداء',
      quantity: 5,
      unitPrice: 52,
      lineTotal: 260,
    },
  ];

  const payments: Payment[] = [
    {
      id: 'pay1',
      orgId: 'org_test',
      invoiceId: 'sal1',
      invoiceNumber: 'SAL-1',
      partyName: 'عميل',
      method: 'mada',
      grossAmount: 1000,
      gatewayFee: 100,
      feeVat: 15,
      netExpected: 885,
      status: 'settled',
      paidAt: '2026-12-02T10:00:00Z',
    },
  ];

  const summary = computeExpenseBudgetBurnRate({
    org: budgetedOrg,
    invoices,
    invoiceItems,
    payments,
    monthKey: '2026-12',
    includePendingPurchases: true,
  });

  assert.equal(summary.monthKey, '2026-12');
  assert.equal(summary.elapsedDays, 2);
  assert.equal(summary.totalDaysInMonth, 31);
  assert.equal(summary.totalMonthlyBudgetSar, 7000);
  // 1817 + 1495 + 115 + 115 (fees) + 1800 (manual opex) = 5342
  assert.equal(summary.totalActualExpensesSar, 5342);
  assert.equal(summary.exceededCount, 1);
  assert.equal(summary.warningCount, 1);
  assert.equal(summary.unbudgetedCount, 1);

  const coffee = summary.items.find((i) => i.budgetId === 'b_coffee')!;
  assert.equal(coffee.actualSpentSar, 1817);
  assert.equal(coffee.status, 'exceeded');
  assert.equal(coffee.remainingSar, -67);

  const pack = summary.items.find((i) => i.budgetId === 'b_pack')!;
  assert.equal(pack.actualSpentSar, 1495);
  assert.equal(pack.status, 'warning');

  const fees = summary.items.find((i) => i.budgetId === 'b_fees')!;
  assert.equal(fees.actualSpentSar, 115);
  assert.equal(fees.status, 'healthy');

  // Excluding pending purchases drops p1 (1817)
  const approvedOnly = computeExpenseBudgetBurnRate({
    org: budgetedOrg,
    invoices,
    invoiceItems,
    payments,
    monthKey: '2026-12',
    includePendingPurchases: false,
  });
  const coffeeApproved = approvedOnly.items.find((i) => i.budgetId === 'b_coffee')!;
  assert.equal(coffeeApproved.actualSpentSar, 0);
  assert.equal(coffeeApproved.status, 'healthy');
});

test('shouldDispatchScheduledReport and computeNextScheduledRun respect Riyadh timezone, weekly weekday, and idempotency', () => {
  const dailySchedule: WhatsAppReportSchedule = {
    enabled: true,
    cfoName: 'خالد السبيعي',
    cfoPhone: '+966501234567',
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

  // 2026-12-07T05:35:00Z = 08:35 in Asia/Riyadh (Monday) -> due within 30m window
  const riyadh0835 = new Date('2026-12-07T05:35:00Z');
  const dueCheck = shouldDispatchScheduledReport(dailySchedule, riyadh0835, []);
  assert.equal(dueCheck.due, true);
  assert.equal(dueCheck.scheduledSlotKey, 'daily:2026-12-07@08:30');

  // Idempotency: once recorded for same slotKey, should not double-fire
  const existingDispatch: WhatsAppReportDispatch = {
    id: 'wrd_1',
    orgId: 'org_test',
    triggeredBy: 'auto_scheduler',
    frequency: 'daily',
    recipientName: 'خالد السبيعي',
    recipientPhone: '+966501234567',
    scheduledSlotKey: 'daily:2026-12-07@08:30',
    sentAt: riyadh0835.toISOString(),
    deliveryChannel: 'simulated_preview',
    status: 'delivered',
    messageText: 'test',
  };
  const repeatCheck = shouldDispatchScheduledReport(
    dailySchedule,
    riyadh0835,
    [existingDispatch]
  );
  assert.equal(repeatCheck.due, false);
  assert.equal(repeatCheck.reason, 'already_dispatched');

  // Before scheduled time (08:25 Riyadh = 05:25 UTC)
  const riyadh0825 = new Date('2026-12-07T05:25:00Z');
  assert.equal(
    shouldDispatchScheduledReport(dailySchedule, riyadh0825, []).due,
    false
  );
  const nextSameDay = computeNextScheduledRun(dailySchedule, riyadh0825);
  assert.equal(nextSameDay.daysUntil, 0);
  assert.equal(nextSameDay.slotKey, 'daily:2026-12-07@08:30');

  // Weekly Thursday (dayOfWeek = 4) schedule on Monday -> not due; next run is in 3 days (2026-12-10)
  const weeklyThursday: WhatsAppReportSchedule = {
    ...dailySchedule,
    frequency: 'weekly',
    dayOfWeek: 4,
    sendTime: '09:00',
  };
  assert.equal(
    shouldDispatchScheduledReport(weeklyThursday, new Date('2026-12-07T06:05:00Z'), []).due,
    false
  );
  const nextThu = computeNextScheduledRun(
    weeklyThursday,
    new Date('2026-12-07T06:05:00Z')
  );
  assert.equal(nextThu.daysUntil, 3);
  assert.equal(nextThu.slotKey, 'weekly:2026-12-10@09:00');

  // On Thursday 09:05 Riyadh (2026-12-10T06:05:00Z) -> due!
  const thuDue = shouldDispatchScheduledReport(
    weeklyThursday,
    new Date('2026-12-10T06:05:00Z'),
    []
  );
  assert.equal(thuDue.due, true);
  assert.equal(thuDue.scheduledSlotKey, 'weekly:2026-12-10@09:00');

  // Phone validation
  assert.equal(isValidWhatsAppPhone('+966501234567'), true);
  assert.equal(isValidWhatsAppPhone('1234'), false);
});

test('composeCfoWhatsAppPerformanceReport builds executive daily & weekly summaries reflecting selected sections', () => {
  const db = createInitialSeedState('specialty_coffee');
  const org = db.organizations.find((o) => o.id === db.activeOrgId)!;
  const orgInvoices = db.invoices.filter((i) => i.orgId === org.id);
  const orgPayments = db.payments.filter((p) => p.orgId === org.id);
  const orgRecs = db.reconciliations.filter((r) => r.orgId === org.id);
  const orgAlerts = db.alerts.filter((a) => a.orgId === org.id);

  const snapshot: LedgerSnapshot = {
    organization: org,
    organizations: db.organizations,
    parties: db.parties.filter((p) => p.orgId === org.id),
    items: db.items.filter((i) => i.orgId === org.id),
    conversations: db.conversations.filter((c) => c.orgId === org.id),
    messages: db.messages.filter((m) => m.orgId === org.id),
    invoices: orgInvoices,
    invoiceItems: db.invoiceItems.filter((ii) => ii.orgId === org.id),
    payments: orgPayments,
    bankTransactions: db.bankTransactions.filter((b) => b.orgId === org.id),
    reconciliations: orgRecs,
    archivedInvoices: [],
    archivedReconciliations: [],
    alerts: orgAlerts,
    kpis: computeDashboardKpis({
      org,
      invoices: orgInvoices,
      payments: orgPayments,
      reconciliations: orgRecs,
      alerts: orgAlerts,
    }),
    whatsappReportDispatches: db.whatsappReportDispatches,
  };

  const fullWeekly = composeCfoWhatsAppPerformanceReport(snapshot, 'weekly', {
    includeSalesSummary: true,
    includePurchasesAndAlerts: true,
    includeReconciliationStatus: true,
    includeBudgetBurnRate: true,
  });

  assert.ok(fullWeekly.includes('تقرير الأداء المالي الأسبوعي'));
  assert.ok(fullWeekly.includes('المبيعات والطلبات'));
  assert.ok(fullWeekly.includes('المشتريات والتنبيهات'));
  assert.ok(fullWeekly.includes('المطابقة البنكية'));
  assert.ok(fullWeekly.includes('مؤشر استهلاك الميزانية'));

  const minimalDaily = composeCfoWhatsAppPerformanceReport(snapshot, 'daily', {
    includeSalesSummary: true,
    includePurchasesAndAlerts: false,
    includeReconciliationStatus: false,
    includeBudgetBurnRate: false,
  });

  assert.ok(minimalDaily.includes('تقرير الأداء المالي اليومي'));
  assert.ok(minimalDaily.includes('المبيعات والطلبات'));
  assert.equal(minimalDaily.includes('المطابقة البنكية'), false);
  assert.equal(minimalDaily.includes('مؤشر استهلاك الميزانية'), false);
});

test('detectStalePendingPurchaseInvoices flags only pending_review purchase invoices strictly older than 7 days', () => {
  const now = new Date('2026-12-10T12:00:00Z');
  const invoices: Invoice[] = [
    {
      id: 'inv_stale_10d',
      orgId: 'org_test',
      direction: 'purchase',
      invoiceNumber: 'PUR-OLD-10',
      partyId: 's1',
      partyName: 'مورد أ',
      issueDate: '2026-11-30', // 10 days old
      subtotal: 1000,
      vatAmount: 150,
      totalAmount: 1150,
      status: 'pending_review',
      source: 'whatsapp_pdf',
      hasVariance: true,
      needsHumanReview: true,
      createdAt: '2026-11-30T10:00:00Z',
    },
    {
      id: 'inv_fresh_5d',
      orgId: 'org_test',
      direction: 'purchase',
      invoiceNumber: 'PUR-FRESH-5',
      partyId: 's1',
      partyName: 'مورد أ',
      issueDate: '2026-12-05', // 5 days old -> <= 7 days
      subtotal: 500,
      vatAmount: 75,
      totalAmount: 575,
      status: 'pending_review',
      source: 'whatsapp_pdf',
      hasVariance: false,
      needsHumanReview: true,
      createdAt: '2026-12-05T10:00:00Z',
    },
    {
      id: 'inv_old_approved',
      orgId: 'org_test',
      direction: 'purchase',
      invoiceNumber: 'PUR-APP-20',
      partyId: 's1',
      partyName: 'مورد أ',
      issueDate: '2026-11-15',
      subtotal: 900,
      vatAmount: 135,
      totalAmount: 1035,
      status: 'approved',
      source: 'manual',
      hasVariance: false,
      needsHumanReview: false,
      createdAt: '2026-11-15T10:00:00Z',
    },
  ];

  const stale = detectStalePendingPurchaseInvoices(invoices, { now });
  assert.equal(stale.length, 1);
  assert.equal(stale[0].invoiceId, 'inv_stale_10d');
  assert.equal(stale[0].ageDays, 10);
});

test('autoArchiveOldRecords archives records older than 365 days and respects excludeFromAutoArchive on restored items', () => {
  const now = new Date('2026-12-10T12:00:00Z');
  assert.equal(isOlderThanOneYear('2025-11-01', now), true);
  assert.equal(isOlderThanOneYear('2026-06-01', now), false);

  const bankTransactions: BankTransaction[] = [
    {
      id: 'b_old',
      orgId: 'org_test',
      bankName: 'مصرف الراجحي',
      reference: 'OLD-1',
      valueDate: '2025-10-15',
      description: 'تسوية قديمة',
      creditAmount: 500,
      status: 'matched',
    },
    {
      id: 'b_new',
      orgId: 'org_test',
      bankName: 'مصرف الراجحي',
      reference: 'NEW-1',
      valueDate: '2026-11-15',
      description: 'تسوية حديثة',
      creditAmount: 500,
      status: 'matched',
    },
  ];

  const invoices: Invoice[] = [
    {
      id: 'i_old_archivable',
      orgId: 'org_test',
      direction: 'purchase',
      invoiceNumber: 'OLD-INV-1',
      partyId: 's1',
      partyName: 'مورد',
      issueDate: '2025-09-10',
      subtotal: 400,
      vatAmount: 60,
      totalAmount: 460,
      status: 'approved',
      source: 'manual',
      hasVariance: false,
      needsHumanReview: false,
      createdAt: '2025-09-10T10:00:00Z',
    },
    {
      id: 'i_old_restored',
      orgId: 'org_test',
      direction: 'purchase',
      invoiceNumber: 'REST-INV-2',
      partyId: 's1',
      partyName: 'مورد',
      issueDate: '2025-08-01',
      subtotal: 400,
      vatAmount: 60,
      totalAmount: 460,
      status: 'approved',
      source: 'manual',
      hasVariance: false,
      needsHumanReview: false,
      excludeFromAutoArchive: true,
      createdAt: '2025-08-01T10:00:00Z',
    },
  ];

  const reconciliations: Reconciliation[] = [
    {
      id: 'rec_old',
      orgId: 'org_test',
      bankTransactionId: 'b_old',
      grossAmount: 500,
      gatewayFee: 0,
      feeVat: 0,
      netExpected: 500,
      bankCredit: 500,
      variance: 0,
      status: 'matched',
    },
    {
      id: 'rec_new',
      orgId: 'org_test',
      bankTransactionId: 'b_new',
      grossAmount: 500,
      gatewayFee: 0,
      feeVat: 0,
      netExpected: 500,
      bankCredit: 500,
      variance: 0,
      status: 'matched',
    },
  ];

  const result = autoArchiveOldRecords({
    invoices,
    reconciliations,
    bankTransactions,
    now,
  });

  assert.equal(result.archivedInvoicesCount, 1);
  assert.equal(result.archivedReconciliationsCount, 1);
  assert.ok(result.invoices.find((i) => i.id === 'i_old_archivable')?.archivedAt);
  assert.equal(result.invoices.find((i) => i.id === 'i_old_restored')?.archivedAt, undefined);
  assert.ok(result.reconciliations.find((r) => r.id === 'rec_old')?.archivedAt);
  assert.equal(result.reconciliations.find((r) => r.id === 'rec_new')?.archivedAt, undefined);
});

test('analyzeFinancialAuditAnomalies, computeSuppliersDirectoryStats, and computeQuarterlySupplierAnalysis derive accurate insights from seed data', () => {
  const db = createInitialSeedState('specialty_coffee');
  const org = db.organizations.find((o) => o.id === db.activeOrgId)!;
  const orgParties = db.parties.filter((p) => p.orgId === org.id);
  const orgInvoices = db.invoices.filter((i) => i.orgId === org.id && !i.archivedAt);
  const orgItems = db.invoiceItems.filter((ii) => ii.orgId === org.id);

  const auditReport = analyzeFinancialAuditAnomalies({
    org,
    invoices: orgInvoices,
    invoiceItems: orgItems,
  });
  assert.ok(auditReport.findings.length >= 2);
  assert.ok(auditReport.highSeverityCount >= 1);
  assert.ok(auditReport.analyzedInvoicesCount > 0);

  const directory = computeSuppliersDirectoryStats({
    parties: orgParties,
    invoices: orgInvoices,
  });
  assert.ok(directory.length >= 5);
  assert.ok(directory[0].totalPurchasesSar >= directory[1].totalPurchasesSar);
  assert.ok(directory.every((s) => s.invoices.length >= 1));

  const quarterly = computeQuarterlySupplierAnalysis({
    org,
    invoices: orgInvoices,
    parties: orgParties,
    referenceDate: '2026-12-06',
  });
  assert.equal(quarterly.quarterKey, '2026-Q4');
  assert.equal(quarterly.top5Suppliers.length, 5);
  const shareSum = quarterly.distribution.reduce((s, d) => s + d.sharePct, 0);
  assert.ok(Math.abs(shareSum - 100) <= 0.5);
});

test('mergeVoiceTranscript and themePreferences helpers handle voice concatenation and dark mode storage', () => {
  assert.equal(mergeVoiceTranscript('', 'فاتورة جديدة'), 'فاتورة جديدة');
  assert.equal(
    mergeVoiceTranscript('ملاحظة أولى', 'مراجعة السعر'),
    'ملاحظة أولى مراجعة السعر'
  );
  assert.equal(
    mergeVoiceTranscript('السطر الأول\nالسطر الثاني', 'إضافة سطر ثالث'),
    'السطر الأول\nالسطر الثاني\nإضافة سطر ثالث'
  );

  const mem = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
  };
  assert.equal(loadThemeMode(mockStorage), 'light');
  saveThemeMode('dark', mockStorage);
  assert.equal(loadThemeMode(mockStorage), 'dark');
});

test('getPreviousCalendarMonthKey and computeExpenseBudgetMoMComparison compare live and benchmark prior months accurately', () => {
  assert.equal(getPreviousCalendarMonthKey('2026-12'), '2026-11');
  assert.equal(getPreviousCalendarMonthKey('2026-01'), '2025-12');

  // 1. Live prior-month ledger comparison (Najd Coffee: 2026-12 vs 2026-11)
  const db = createInitialSeedState('specialty_coffee');
  const orgNajd = db.organizations.find((o) => o.id === 'org_najd_coffee')!;
  const najdMom = computeExpenseBudgetMoMComparison({
    org: orgNajd,
    invoices: db.invoices.filter((i) => i.orgId === orgNajd.id),
    invoiceItems: db.invoiceItems.filter((ii) => ii.orgId === orgNajd.id),
    payments: db.payments.filter((p) => p.orgId === orgNajd.id),
    monthKey: '2026-12',
  });

  assert.equal(najdMom.currentMonthKey, '2026-12');
  assert.equal(najdMom.previousMonthKey, '2026-11');
  assert.equal(najdMom.previousDataSource, 'live_ledger');
  assert.ok(najdMom.previousTotalActualSar > 0);
  assert.ok(najdMom.currentTotalActualSar > 0);
  assert.equal(
    najdMom.totalDeltaSar,
    Number((najdMom.currentTotalActualSar - najdMom.previousTotalActualSar).toFixed(2))
  );
  assert.ok(najdMom.categories.length >= 5);

  const dairyCat = najdMom.categories.find(
    (c) => c.budgetId === 'bgt_najd_dairy'
  );
  assert.ok(dairyCat);
  assert.equal(dairyCat.previousActualSar, 1380);
  assert.equal(dairyCat.currentActualSar, 0);
  assert.equal(dairyCat.deltaSar, -1380);
  assert.equal(dairyCat.deltaPct, -100);
  assert.equal(dairyCat.trend, 'decreased');

  const coffeeCat = najdMom.categories.find(
    (c) => c.budgetId === 'bgt_najd_coffee'
  );
  assert.ok(coffeeCat);
  assert.equal(coffeeCat.previousActualSar, 0);
  assert.equal(coffeeCat.currentActualSar, 1817);
  assert.equal(coffeeCat.deltaPct, null);
  assert.equal(coffeeCat.trend, 'new_spend');

  // 2. Historical benchmark fallback when prior month has no live invoices (Rekaz Tech: 2026-12 vs 2026-11)
  const dbRekaz = createInitialSeedState('electronics_retail');
  const orgRekaz = dbRekaz.organizations.find(
    (o) => o.id === 'org_rekaz_tech'
  )!;
  const rekazMom = computeExpenseBudgetMoMComparison({
    org: orgRekaz,
    invoices: dbRekaz.invoices.filter((i) => i.orgId === orgRekaz.id),
    invoiceItems: dbRekaz.invoiceItems.filter((ii) => ii.orgId === orgRekaz.id),
    payments: dbRekaz.payments.filter((p) => p.orgId === orgRekaz.id),
    monthKey: '2026-12',
  });

  assert.equal(rekazMom.previousMonthKey, '2026-11');
  assert.equal(rekazMom.previousDataSource, 'historical_benchmark');
  assert.ok(rekazMom.previousTotalActualSar > 5000);
});

test('quarter helpers and computeExpenseBudgetQoQComparison compare current quarter against preceding quarter accurately', () => {
  assert.equal(getQuarterKeyFromMonthKey('2026-12'), '2026-Q4');
  assert.equal(getQuarterKeyFromMonthKey('2026-01'), '2026-Q1');
  assert.equal(getPreviousQuarterKey('2026-Q4'), '2026-Q3');
  assert.equal(getPreviousQuarterKey('2026-Q1'), '2025-Q4');
  assert.deepEqual(getQuarterMonths('2026-Q4'), ['2026-10', '2026-11', '2026-12']);
  assert.equal(
    formatArabicQuarterLabel('2026-Q4'),
    'الربع الرابع 2026 (أكتوبر - ديسمبر)'
  );

  const db = createInitialSeedState('specialty_coffee');
  const orgNajd = db.organizations.find((o) => o.id === 'org_najd_coffee')!;
  const qoq = computeExpenseBudgetQoQComparison({
    org: orgNajd,
    invoices: db.invoices.filter((i) => i.orgId === orgNajd.id),
    invoiceItems: db.invoiceItems.filter((ii) => ii.orgId === orgNajd.id),
    payments: db.payments.filter((p) => p.orgId === orgNajd.id),
    quarterKey: '2026-Q4',
  });

  assert.equal(qoq.currentQuarterKey, '2026-Q4');
  assert.equal(qoq.previousQuarterKey, '2026-Q3');
  assert.deepEqual(qoq.currentMonthKeys, ['2026-10', '2026-11', '2026-12']);
  assert.deepEqual(qoq.previousMonthKeys, ['2026-07', '2026-08', '2026-09']);
  assert.equal(qoq.monthlyBreakdown.length, 3);
  assert.ok(qoq.totalQuarterlyBudgetSar > 0);
  assert.ok(qoq.currentTotalActualSar > 0);
  assert.ok(qoq.previousTotalActualSar > 0);
  assert.equal(
    qoq.totalDeltaSar,
    Number((qoq.currentTotalActualSar - qoq.previousTotalActualSar).toFixed(2))
  );
  assert.equal(qoq.previousDataSource, 'historical_benchmark');
  assert.ok(qoq.categories.length >= 5);
  assert.ok(qoq.availableQuarters.some((q) => q.quarterKey === '2026-Q4'));
  assert.ok(qoq.availableQuarters.some((q) => q.quarterKey === '2026-Q3'));
});

test('resolvePurchaseInvoiceDepartmentIds, buildAnalyticsFilterOptions, and filtered computeQuarterlySupplierAnalysis scope accurately', () => {
  const db = createInitialSeedState('specialty_coffee');
  const orgNajd = db.organizations.find((o) => o.id === 'org_najd_coffee')!;
  const orgInvoices = db.invoices.filter((i) => i.orgId === orgNajd.id && !i.archivedAt);
  const orgItems = db.invoiceItems.filter((ii) => ii.orgId === orgNajd.id);
  const orgParties = db.parties.filter((p) => p.orgId === orgNajd.id);

  const options = buildAnalyticsFilterOptions({
    org: orgNajd,
    invoices: orgInvoices,
    invoiceItems: orgItems,
    parties: orgParties,
  });

  // Should contain defined departments + unallocated bucket for logistics supplier
  assert.ok(options.departments.some((d) => d.id === 'bgt_najd_coffee'));
  assert.ok(options.departments.some((d) => d.id === 'bgt_najd_opex'));
  assert.ok(options.departments.some((d) => d.id === UNALLOCATED_DEPARTMENT_ID));
  assert.ok(options.suppliers.length >= 5);

  const sharqSupplier = options.suppliers.find((s) =>
    s.name.includes('شركة الشرق')
  )!;
  assert.ok(sharqSupplier);
  assert.ok(sharqSupplier.departmentIds.includes('bgt_najd_opex'));

  // Resolve department IDs on specific purchase invoice
  const roasterInv = orgInvoices.find(
    (i) => i.direction === 'purchase' && i.partyName.includes('شركة الشرق')
  )!;
  assert.ok(roasterInv);
  assert.deepEqual(
    resolvePurchaseInvoiceDepartmentIds(orgNajd, roasterInv, orgItems),
    ['bgt_najd_opex']
  );

  // Filter quarterly analysis by department (bgt_najd_coffee)
  const coffeeOnly = computeQuarterlySupplierAnalysis({
    org: orgNajd,
    invoices: orgInvoices,
    invoiceItems: orgItems,
    parties: orgParties,
    referenceDate: '2026-12-06',
    departmentId: 'bgt_najd_coffee',
  });
  assert.equal(coffeeOnly.distribution.length, 1);
  assert.ok(coffeeOnly.distribution[0].name.includes('الرواد'));
  assert.equal(coffeeOnly.appliedFilter?.departmentId, 'bgt_najd_coffee');
  const coffeeBudget = orgNajd.expenseBudgets!.find((b) => b.id === 'bgt_najd_coffee')!;
  assert.equal(coffeeOnly.totalQuarterlyBudgetSar, coffeeBudget.monthlyLimitSar * 3);

  // Filter quarterly analysis by unallocated department
  const unallocatedOnly = computeQuarterlySupplierAnalysis({
    org: orgNajd,
    invoices: orgInvoices,
    invoiceItems: orgItems,
    parties: orgParties,
    referenceDate: '2026-12-06',
    departmentId: UNALLOCATED_DEPARTMENT_ID,
  });
  assert.ok(unallocatedOnly.distribution.length >= 1);
  assert.ok(
    unallocatedOnly.distribution.some((d) => d.name.includes('النخيل'))
  );
  assert.equal(unallocatedOnly.totalQuarterlyBudgetSar, 0);

  // Filter quarterly analysis by supplier ID directly
  const packSupplier = options.suppliers.find((s) =>
    s.name.includes('مصنع الخليج')
  )!;
  const packOnly = computeQuarterlySupplierAnalysis({
    org: orgNajd,
    invoices: orgInvoices,
    invoiceItems: orgItems,
    parties: orgParties,
    referenceDate: '2026-12-06',
    supplierId: packSupplier.supplierId,
  });
  assert.equal(packOnly.distribution.length, 1);
  assert.equal(packOnly.distribution[0].supplierId, packSupplier.supplierId);
  assert.equal(packOnly.top5Suppliers.length, 1);
  assert.equal(packOnly.appliedFilter?.supplierId, packSupplier.supplierId);

  // Conflicting department + supplier combination returns clean empty distribution
  const mismatch = computeQuarterlySupplierAnalysis({
    org: orgNajd,
    invoices: orgInvoices,
    invoiceItems: orgItems,
    parties: orgParties,
    referenceDate: '2026-12-06',
    departmentId: 'bgt_najd_coffee',
    supplierId: packSupplier.supplierId,
  });
  assert.equal(mismatch.distribution.length, 0);
  assert.equal(mismatch.totalQuarterPurchasesSar, 0);
});

test('computeDailyCashFlowComparison computes 7-day inflows, outflows, net cash flow, and week-over-week deltas accurately', () => {
  const db = createInitialSeedState('specialty_coffee');
  const org = db.organizations.find((o) => o.id === db.activeOrgId)!;

  const baseSnapshot: LedgerSnapshot = {
    organization: org,
    organizations: db.organizations,
    parties: [],
    items: [],
    conversations: [],
    messages: [],
    invoices: [
      {
        id: 'cf_s1',
        orgId: org.id,
        direction: 'sales',
        invoiceNumber: 'SAL-CF-1',
        partyId: 'c1',
        partyName: 'عميل 1',
        issueDate: '2026-12-10',
        subtotal: 2000,
        vatAmount: 300,
        totalAmount: 2300,
        status: 'paid',
        source: 'sales_agent',
        hasVariance: false,
        needsHumanReview: false,
        createdAt: '2026-12-10T10:00:00Z',
      },
      {
        id: 'cf_p1',
        orgId: org.id,
        direction: 'purchase',
        invoiceNumber: 'PUR-CF-1',
        partyId: 's1',
        partyName: 'مورد 1',
        issueDate: '2026-12-10',
        subtotal: 500,
        vatAmount: 75,
        totalAmount: 575,
        status: 'approved',
        source: 'whatsapp_pdf',
        hasVariance: false,
        needsHumanReview: false,
        createdAt: '2026-12-10T10:00:00Z',
      },
      // Previous week matching day (2026-12-03 = -7 days)
      {
        id: 'cf_prev_s1',
        orgId: org.id,
        direction: 'sales',
        invoiceNumber: 'SAL-CF-PREV',
        partyId: 'c1',
        partyName: 'عميل 1',
        issueDate: '2026-12-03',
        subtotal: 1000,
        vatAmount: 150,
        totalAmount: 1150,
        status: 'paid',
        source: 'sales_agent',
        hasVariance: false,
        needsHumanReview: false,
        createdAt: '2026-12-03T10:00:00Z',
      },
    ],
    invoiceItems: [],
    payments: [],
    bankTransactions: [],
    reconciliations: [],
    archivedInvoices: [],
    archivedReconciliations: [],
    alerts: [],
    kpis: computeDashboardKpis({
      org,
      invoices: [],
      payments: [],
      reconciliations: [],
      alerts: [],
    }),
    whatsappReportDispatches: [],
  };

  const liveRes = computeDailyCashFlowComparison(baseSnapshot, {
    referenceDateKey: '2026-12-10',
    extraInflowsByDate: { '2026-12-09': 400 },
    extraOutflowsByDate: { '2026-12-09': 100 },
  });

  assert.equal(liveRes.days.length, 7);
  assert.equal(liveRes.previousWeekDataSource, 'live_ledger');
  assert.equal(liveRes.latestDay.dateKey, '2026-12-10');
  assert.equal(liveRes.latestDay.inflowSar, 2300);
  assert.equal(liveRes.latestDay.outflowSar, 575);
  assert.equal(liveRes.latestDay.netCashFlowSar, 1725);
  assert.equal(liveRes.latestDay.prevWeekDateKey, '2026-12-03');
  assert.equal(liveRes.latestDay.prevWeekNetCashFlowSar, 1150);
  assert.equal(liveRes.latestDay.deltaSar, 575);
  assert.equal(liveRes.latestDay.deltaPct, 50);

  const dayMinus1 = liveRes.days[5];
  assert.equal(dayMinus1.dateKey, '2026-12-09');
  assert.equal(dayMinus1.netCashFlowSar, 300);

  // When previous week has no live transactions, falls back cleanly to historical benchmarks
  const benchmarkRes = computeDailyCashFlowComparison({
    ...baseSnapshot,
    invoices: baseSnapshot.invoices.filter((i) => i.issueDate === '2026-12-10'),
  }, { referenceDateKey: '2026-12-10' });
  assert.equal(benchmarkRes.previousWeekDataSource, 'historical_benchmark');
  assert.ok(benchmarkRes.previousWeekTotalNetSar !== 0);
});

test('Autonomous Collections Engine: tiered stages, Arabic promise date resolution, bank transfer receipt matching, and 15-30d predictive cashflow guard', () => {
  const db = createInitialSeedState('specialty_coffee');
  const org = db.organizations.find((o) => o.id === db.activeOrgId)!;
  const orgInvoices = db.invoices.filter((i) => i.orgId === org.id && !i.archivedAt);
  const orgPayments = db.payments.filter((p) => p.orgId === org.id);
  const orgBankTxs = db.bankTransactions.filter((b) => b.orgId === org.id);
  const orgRecs = db.reconciliations.filter((r) => r.orgId === org.id && !r.archivedAt);
  const orgAlerts = db.alerts.filter((a) => a.orgId === org.id);

  const snapshot: LedgerSnapshot = {
    organization: org,
    organizations: db.organizations,
    parties: db.parties.filter((p) => p.orgId === org.id),
    items: db.items.filter((i) => i.orgId === org.id),
    conversations: db.conversations.filter((c) => c.orgId === org.id),
    messages: db.messages.filter((m) => m.orgId === org.id),
    invoices: orgInvoices,
    invoiceItems: db.invoiceItems.filter((ii) => ii.orgId === org.id),
    payments: orgPayments,
    bankTransactions: orgBankTxs,
    reconciliations: orgRecs,
    archivedInvoices: [],
    archivedReconciliations: [],
    alerts: orgAlerts,
    kpis: computeDashboardKpis({
      org,
      invoices: orgInvoices,
      payments: orgPayments,
      reconciliations: orgRecs,
      alerts: orgAlerts,
    }),
    whatsappReportDispatches: db.whatsappReportDispatches,
    collectionLogs: db.collectionLogs || [],
  };

  // 1. Tiered WhatsApp collection queue as of Tuesday 2026-12-22
  const queue = buildCollectionQueue(snapshot, '2026-12-22');
  assert.equal(queue.length, 3);
  assert.equal(queue[0].invoiceNumber, 'SAL-2026-103');
  assert.equal(queue[0].stage, 'overdue_followup');
  assert.equal(queue[1].invoiceNumber, 'SAL-2026-105');
  assert.equal(queue[1].stage, 'due_day_link');
  assert.equal(queue[2].invoiceNumber, 'SAL-2026-106');
  assert.equal(queue[2].stage, 'pre_due_gentle');

  // 2. Arabic weekday promise date resolution: Tuesday 2026-12-22 + "سأدفع يوم الأحد" -> Sunday 2026-12-27
  const nextSunday = resolveArabicWeekdayPromiseDate('سأدفع يوم الأحد إن شاء الله', '2026-12-22');
  assert.equal(nextSunday, '2026-12-27');
  assert.equal(resolveArabicWeekdayPromiseDate('بكرة إن شاء الله', '2026-12-22'), '2026-12-23');

  const promisedStage = resolveCollectionStageForInvoice(
    { ...orgInvoices.find((i) => i.id === 'inv_sal_103')!, promisedPayDate: nextSunday! },
    '2026-12-22',
    org.name
  );
  assert.equal(promisedStage.stage, 'promised');
  assert.equal(promisedStage.nextReminderDate, '2026-12-27');

  // 3. Bank transfer receipt matching against live bank transactions
  const exactMatch = matchBankTransferReceiptToLedger({
    extractedReceipt: {
      amountSar: 8625,
      transferDate: '2026-12-22',
      bankReference: 'FT-261222-7741',
      bankName: 'مصرف الراجحي',
    },
    invoices: orgInvoices,
    payments: orgPayments,
    bankTransactions: orgBankTxs,
    orgId: org.id,
  });
  assert.equal(exactMatch.matched, true);
  assert.equal(exactMatch.invoice?.id, 'inv_sal_105');
  assert.equal(exactMatch.bankTransaction?.id, 'bank_104');
  assert.equal(exactMatch.payment?.id, 'pay_105');
  assert.ok(exactMatch.officialReceiptText.includes('SAL-2026-105'));

  const mismatch = matchBankTransferReceiptToLedger({
    extractedReceipt: {
      amountSar: 9999,
      transferDate: '2026-12-22',
      bankReference: 'FT-UNKNOWN-999',
    },
    invoices: orgInvoices,
    payments: orgPayments,
    bankTransactions: orgBankTxs,
    orgId: org.id,
  });
  assert.equal(mismatch.matched, false);
  assert.ok(mismatch.discrepancyReason && mismatch.discrepancyReason.length > 10);

  // 4. Predictive Cashflow Guard (15-30 days ahead) against live ERP commitments
  const seedErp = buildSeedErpStateForOrg({
    org,
    parties: snapshot.parties,
    items: snapshot.items,
    invoices: orgInvoices,
  });
  const guard = computePredictiveCashflowGuard({
    snapshot,
    erp: seedErp,
    referenceDate: '2026-12-22',
    horizonDays: 30,
  });
  assert.equal(guard.hasDeficitAlert, true);
  assert.equal(guard.deficitWithin15To30Window, true);
  assert.ok(guard.daysUntilFirstDeficit !== null && guard.daysUntilFirstDeficit >= 15 && guard.daysUntilFirstDeficit <= 30);
  assert.ok(guard.deficitAmountSar > 0);
  assert.ok(guard.postCollectionLowestCashSar > guard.projectedLowestCashSar);
  assert.ok(guard.singleOwnerAlertMessage.includes('تنبيه نزيف السيولة'));
});



