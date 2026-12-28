import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialSeedState } from './seedData';
import {
  computeCashFlowBaseline,
  computeDashboardKpis,
  computeExpenseBudgetBurnRate,
  computeExpenseBudgetQoQComparison,
  computeYoYFinancialComparison,
  simulateCashFlowForecast,
} from './ledgerEngine';
import {
  buildAnalyticsPdfReport,
  buildCashFlowForecastPdfReport,
  buildCatalogGuardrailsPdfReport,
  buildDashboardPdfReport,
  buildDeadStockPdfReport,
  buildExpenseBudgetPdfReport,
  buildFinancingReadinessPdfReport,
  buildPurchasesPdfReport,
  buildQuarterlyBudgetPdfReport,
  buildReconciliationPdfReport,
  buildSalesSummaryPdfReport,
  buildSinglePurchaseInvoicePdfReport,
  buildSuppliersPdfReport,
  buildTaxInvoicePdfReport,
  buildUnitEconomicsPdfReport,
  buildUnsettledPaymentsPdfReport,
  buildYoYComparisonPdfReport,
} from './reportBuilders';
import {
  getTableRowBackgroundColor,
  isMonetaryColumn,
  isNumericCellColumn,
  resolveTableColumnAlignment,
} from './pdfRenderer';
import type { LedgerSnapshot } from '../types/ledger';

function makeSnapshot(): LedgerSnapshot {
  const db = createInitialSeedState('specialty_coffee');
  const org = db.organizations.find((o) => o.id === db.activeOrgId)!;
  const orgInvoices = db.invoices.filter((i) => i.orgId === org.id);
  const orgPayments = db.payments.filter((p) => p.orgId === org.id);
  const orgRecs = db.reconciliations.filter((r) => r.orgId === org.id);
  const orgAlerts = db.alerts.filter((a) => a.orgId === org.id);

  return {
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
    whatsappReportDispatches: db.whatsappReportDispatches.filter(
      (d) => d.orgId === org.id
    ),
  };
}

function assertValidSpec(spec: ReturnType<typeof buildDashboardPdfReport>) {
  assert.ok(spec.filename.endsWith('.pdf'), `${spec.filename} must end with .pdf`);
  assert.ok(spec.title.length > 0);
  assert.ok(spec.kpis.length >= 3);
  assert.ok(spec.orgPhone && spec.orgPhone.length > 5, 'orgPhone must be populated');
  assert.ok(spec.orgEmail && spec.orgEmail.includes('@'), 'orgEmail must be populated');
  assert.ok(spec.orgAddress && spec.orgAddress.length > 3, 'orgAddress must be populated');
  assert.ok(
    spec.orgLogoDataUrl && spec.orgLogoDataUrl.startsWith('data:image/'),
    'orgLogoDataUrl must be a valid image data URI'
  );

  for (const section of spec.sections) {
    const ratioSum = section.columns.reduce((s, c) => s + c.widthRatio, 0);
    assert.ok(Math.abs(ratioSum - 1) <= 0.02, `Column ratios must sum to ~1 (${ratioSum})`);
    for (const row of section.rows) {
      assert.equal(row.length, section.columns.length);
      for (const cell of row) {
        assert.equal(cell.includes('NaN'), false, `Unexpected NaN in cell: ${cell}`);
      }
    }
  }
}

test('all module and table PDF report specs have valid .pdf filenames, columns, and values', () => {
  const snapshot = makeSnapshot();

  const specs = [
    buildDashboardPdfReport(snapshot, 'all'),
    buildDashboardPdfReport(snapshot, 'open'),
    buildPurchasesPdfReport(snapshot, 'all'),
    buildSuppliersPdfReport(snapshot),
    buildSinglePurchaseInvoicePdfReport(snapshot, 'inv_pur_1')!,
    buildSalesSummaryPdfReport(snapshot),
    buildTaxInvoicePdfReport(snapshot, 'inv_sal_103')!,
    buildReconciliationPdfReport(snapshot, 'all'),
    buildUnsettledPaymentsPdfReport(snapshot),
    buildAnalyticsPdfReport(snapshot),
    buildFinancingReadinessPdfReport(snapshot),
    buildUnitEconomicsPdfReport(snapshot),
    buildDeadStockPdfReport(snapshot),
    buildCatalogGuardrailsPdfReport(snapshot),
  ];

  for (const spec of specs) {
    assert.ok(spec);
    assertValidSpec(spec);
  }
});

test('dashboard alert filter scopes exported rows accurately', () => {
  const snapshot = makeSnapshot();
  const openReport = buildDashboardPdfReport(snapshot, 'open');
  const doneReport = buildDashboardPdfReport(snapshot, 'done');

  assert.equal(openReport.sections[0].rows.length, 4);
  assert.equal(doneReport.sections[0].rows.length, 0);
});

test('tax invoice PDF report includes valid ZATCA TLV Base64 QR block', () => {
  const snapshot = makeSnapshot();
  const spec = buildTaxInvoicePdfReport(snapshot, 'inv_sal_103');
  assert.ok(spec);
  assert.ok(spec.qrBlock);
  assert.ok(spec.qrBlock.payload.length > 20);
  assert.equal(spec.filename, 'madar-invoice-SAL-2026-103.pdf');
});

test('pdfRenderer table helpers apply light gray to even rows and center monetary numeric columns', () => {
  assert.equal(getTableRowBackgroundColor(0), null);
  assert.equal(getTableRowBackgroundColor(1), '#f1f5f9');
  assert.equal(getTableRowBackgroundColor(2), null);
  assert.equal(getTableRowBackgroundColor(3), '#f1f5f9');

  const snapshot = makeSnapshot();
  const dashboardSpec = buildDashboardPdfReport(snapshot, 'all');
  const dashCols = dashboardSpec.sections[0].columns;
  const dashRows = dashboardSpec.sections[0].rows;

  // "الأثر المالي" must be detected as monetary/numeric and centered
  assert.equal(isMonetaryColumn(dashCols[3], dashRows, 3), true);
  assert.equal(isNumericCellColumn(dashCols[3], dashRows, 3), true);
  assert.equal(resolveTableColumnAlignment(dashCols[3], dashRows, 3), 'center');

  // Text description column remains right-aligned
  assert.equal(isMonetaryColumn(dashCols[2], dashRows, 2), false);
  assert.equal(resolveTableColumnAlignment(dashCols[2], dashRows, 2), 'right');

  // Reconciliation monetary columns ("الإجمالي", "العمولة+ضريبة", "الصافي المتوقع", "المودع بالبنك") are centered
  const recSpec = buildReconciliationPdfReport(snapshot, 'all');
  const recCols = recSpec.sections[0].columns;
  const recRows = recSpec.sections[0].rows;
  for (const idx of [2, 3, 4, 5]) {
    assert.equal(resolveTableColumnAlignment(recCols[idx], recRows, idx), 'center');
    assert.equal(isNumericCellColumn(recCols[idx], recRows, idx), true);
  }
});

test('multi-currency invoices and bank rows render both original USD/EUR and SAR equivalent cleanly in PDFs', () => {
  const snapshot = makeSnapshot();
  snapshot.invoices[0] = {
    ...snapshot.invoices.find((i) => i.direction === 'sales')!,
    id: 'inv_fx_test',
    invoiceNumber: 'SAL-FX-2026',
    currency: 'USD',
    exchangeRateToSar: 3.75,
    originalSubtotal: 100,
    originalVatAmount: 15,
    originalTotalAmount: 115,
    subtotal: 375,
    vatAmount: 56.25,
    totalAmount: 431.25,
  };
  snapshot.invoiceItems.push({
    id: 'ii_fx_test',
    invoiceId: 'inv_fx_test',
    orgId: snapshot.organization.id,
    description: 'قهوة مختصة تصدير',
    quantity: 1,
    unitPrice: 375,
    originalUnitPrice: 100,
    lineTotal: 375,
    originalLineTotal: 100,
  });

  const taxSpec = buildTaxInvoicePdfReport(snapshot, 'inv_fx_test');
  assert.ok(taxSpec);
  assert.ok(taxSpec.kpis[0].value.includes('USD'));
  assert.ok(taxSpec.kpis[0].sublabel?.includes('ر.س'));
  assert.ok(taxSpec.kpis[2].sublabel?.includes('431.25 ر.س'));
  const salesSpec = buildSalesSummaryPdfReport(snapshot);
  assert.ok(
    salesSpec.sections[0].rows.some(
      (r) => r[4].includes('USD') && r[4].includes('ر.س')
    )
  );
  assert.equal(
    isNumericCellColumn(
      taxSpec.sections[0].columns[2],
      taxSpec.sections[0].rows,
      2
    ),
    true
  );
  assert.equal(
    resolveTableColumnAlignment(
      taxSpec.sections[0].columns[2],
      taxSpec.sections[0].rows,
      2
    ),
    'center'
  );
});

test('cash flow forecasting PDF report builds valid 6-month scenario table and KPIs', () => {
  const snapshot = makeSnapshot();
  const baseline = computeCashFlowBaseline({
    invoices: snapshot.invoices,
    payments: snapshot.payments,
    bankTransactions: snapshot.bankTransactions,
  });
  const forecast = simulateCashFlowForecast({
    baseline,
    assumptions: {
      horizonMonths: 6,
      openingCashSar: baseline.bankCashOpeningSar,
      monthlySalesGrowthPct: 5,
      monthlyExpenseGrowthPct: 2,
      receivablesCollectionPct: 90,
      monthlyFixedOpexSar: 1000,
    },
  });

  const spec = buildCashFlowForecastPdfReport(snapshot, forecast);
  assertValidSpec(spec);
  assert.equal(spec.sections[0].rows.length, 6);
  assert.ok(spec.filename.includes('cashflow-forecast'));
});

test('YoY comparison PDF report builds valid 6-month YoY comparison table and KPIs', () => {
  const snapshot = makeSnapshot();
  const comparison = computeYoYFinancialComparison({
    org: snapshot.organization,
    invoices: snapshot.invoices,
    payments: snapshot.payments,
    monthsCount: 6,
  });

  const spec = buildYoYComparisonPdfReport(snapshot, comparison);
  assertValidSpec(spec);
  assert.equal(spec.sections[0].rows.length, 6);
  assert.ok(spec.filename.includes('yoy-comparison'));
  assert.equal(comparison.referenceMonthKey, '2026-12');
  assert.equal(comparison.previousYearMonthKey, '2025-12');
  assert.ok(comparison.currentMonthSummary.sales.previousYearSar > 0);
});

test('expense budget burn rate PDF report builds valid KPIs and category table', () => {
  const snapshot = makeSnapshot();
  const burnSummary = computeExpenseBudgetBurnRate({
    org: snapshot.organization,
    invoices: snapshot.invoices,
    invoiceItems: snapshot.invoiceItems,
    payments: snapshot.payments,
    monthKey: '2026-12',
  });

  const spec = buildExpenseBudgetPdfReport(snapshot, burnSummary);
  assertValidSpec(spec);
  assert.ok(spec.filename.includes('budget-burn'));
  assert.equal(spec.sections.length, 2);
  assert.ok(spec.sections[0].rows.length >= 5);
  assert.ok(spec.sections[1].rows.length >= 5);
  assert.ok(spec.sections[1].title.includes('الشهر السابق'));
  assert.ok(burnSummary.totalMonthlyBudgetSar > 0);
  assert.ok(burnSummary.totalActualExpensesSar > 0);
});

test('comprehensive suppliers PDF report includes per-supplier total purchases, payment status, and invoice ledger', () => {
  const snapshot = makeSnapshot();
  const spec = buildSuppliersPdfReport(snapshot);

  assertValidSpec(spec);
  assert.equal(spec.filename, `madar-suppliers-report-${snapshot.organization.id}.pdf`);
  assert.equal(spec.sections.length, 2);

  const summarySection = spec.sections[0];
  assert.equal(summarySection.rows.length, 5);
  // Top supplier: شركة الشرق لمعدات التحميص والصيانة (11,600.00 ر.س approved -> معتمد للسداد)
  assert.ok(summarySection.rows[0][0].includes('شركة الشرق لمعدات التحميص والصيانة'));
  assert.ok(summarySection.rows[0][2].includes('11,600.00'));
  assert.ok(summarySection.rows[0][3].includes('11,600.00'));
  assert.equal(summarySection.rows[0][5], 'معتمد للسداد');

  // Pending supplier: مصنع الخليج للتغليف
  const khaleejRow = summarySection.rows.find((r) => r[0].includes('مصنع الخليج للتغليف'));
  assert.ok(khaleejRow);
  assert.ok(khaleejRow[2].includes('1,495.00'));
  assert.equal(khaleejRow[5], 'بانتظار الاعتماد');

  // Detail section contains linked purchase invoices
  const detailSection = spec.sections[1];
  assert.ok(detailSection.rows.length >= 6);
});

test('quarterly budget QoQ comparison PDF report builds valid KPIs, categories, and 3-month rhythm table', () => {
  const snapshot = makeSnapshot();
  const qoq = computeExpenseBudgetQoQComparison({
    org: snapshot.organization,
    invoices: snapshot.invoices,
    invoiceItems: snapshot.invoiceItems,
    payments: snapshot.payments,
    quarterKey: '2026-Q4',
  });

  const spec = buildQuarterlyBudgetPdfReport(snapshot, qoq);
  assertValidSpec(spec);
  assert.ok(spec.filename.includes('budget-qoq'));
  assert.equal(spec.sections.length, 2);
  assert.ok(spec.sections[0].rows.length >= 5);
  assert.equal(spec.sections[1].rows.length, 3);
  assert.ok(spec.title.includes(qoq.currentQuarterLabelAr));
});

