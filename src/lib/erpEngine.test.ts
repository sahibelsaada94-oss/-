import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyWarehouseMovementToBalances,
  buildOfflinePosOrder,
  buildStocktakeResult,
  calculatePosTotals,
  computeCogsSummary,
  computeConsolidatedStatements,
  computeContractingClaimTotals,
  computeExpiringInventoryItems,
  computeFinancialStatements,
  computeLoyaltyAdjustment,
  computeMonthlyDepreciationSar,
  computeMrpDemandForecast,
  computeOmnichannelInventorySummary,
  computePayrollRunLines,
  computePosShiftCashVariance,
  computeSaudiVatReturn,
  generateZatcaPhase2Payload,
  isJournalEntryBalanced,
  isTabEnabledByModules,
  parseArabicExpenseDeterministically,
} from './erpEngine';
import { buildSeedErpStateForOrg } from './erpSeedData';
import { decodeZatcaTlvBase64 } from './ledgerEngine';
import { createInitialSeedState } from './seedData';

test('ZATCA Phase 2 payload generates valid TLV QR, UBL XML, UUID, and SHA-256 hash', () => {
  const seed = createInitialSeedState('specialty_coffee');
  const org = seed.organizations[0];

  const record = generateZatcaPhase2Payload({
    org,
    invoiceNumber: 'INV-ZATCA-901',
    partyName: 'شركة النخبة',
    buyerVatNumber: '310112233400003',
    issueDateTime: '2026-12-03T12:00:00Z',
    invoiceType: 'standard',
    phase: 'phase_2',
    subtotalSar: 1000,
    vatRate: 0.15,
    icv: 4,
    previousInvoiceHash: 'abc123',
  });

  assert.equal(record.vatSar, 150);
  assert.equal(record.totalSar, 1150);
  assert.equal(record.complianceStatus, 'cleared');
  assert.equal(record.invoiceHashSha256.length, 64);
  assert.ok(record.ublXml.includes('<cbc:ID>INV-ZATCA-901</cbc:ID>'));
  assert.ok(record.ublXml.includes('<cbc:UUID>'));

  const decoded = decodeZatcaTlvBase64(record.tlvQrBase64);
  assert.ok(decoded);
  assert.equal(decoded.sellerName, org.name);
  assert.equal(decoded.totalWithVat, 1150);
  assert.equal(decoded.vatAmount, 150);
});

test('computeSaudiVatReturn aggregates output and input VAT boxes accurately', () => {
  const seed = createInitialSeedState('specialty_coffee');
  const vat = computeSaudiVatReturn({
    invoices: seed.invoices,
    vatRate: 0.15,
  });
  assert.ok(vat.box1StandardSalesSar > 0);
  assert.ok(vat.box1OutputVatSar > 0);
  assert.ok(vat.box7InputVatSar >= 0);
  assert.equal(
    vat.netVatPayableSar,
    Number((vat.box1OutputVatSar - vat.box7InputVatSar).toFixed(2))
  );
});

test('Seeded accounting entries are strictly balanced and Balance Sheet equation holds', () => {
  const seed = createInitialSeedState('specialty_coffee');
  const org = seed.organizations[0];
  const orgParties = seed.parties.filter((p) => p.orgId === org.id);
  const orgItems = seed.items.filter((i) => i.orgId === org.id);
  const orgInvoices = seed.invoices.filter((i) => i.orgId === org.id);

  const erp = buildSeedErpStateForOrg({
    org,
    parties: orgParties,
    items: orgItems,
    invoices: orgInvoices,
  });

  for (const je of erp.journalEntries) {
    const chk = isJournalEntryBalanced(je.lines);
    assert.equal(chk.balanced, true, `JE ${je.entryNumber} must balance`);
  }

  const statements = computeFinancialStatements({
    accounts: erp.accounts,
    journalEntries: erp.journalEntries,
  });

  assert.equal(statements.totalTrialDebit, statements.totalTrialCredit);
  assert.equal(
    statements.balanceSheet.assetsSar,
    Number(
      (
        statements.balanceSheet.liabilitiesSar +
        statements.balanceSheet.equityAndRetainedSar
      ).toFixed(2)
    )
  );
  assert.ok(statements.incomeStatement.netIncomeSar > 0);
});

test('Fixed asset depreciation & Arabic AI expense parser calculate VAT and classification accurately', () => {
  const seed = createInitialSeedState('specialty_coffee');
  const org = seed.organizations[0];
  const erp = buildSeedErpStateForOrg({
    org,
    parties: seed.parties.filter((p) => p.orgId === org.id),
    items: seed.items.filter((i) => i.orgId === org.id),
    invoices: seed.invoices.filter((i) => i.orgId === org.id),
  });

  const monthlyDep = computeMonthlyDepreciationSar(erp.fixedAssets[0]);
  assert.equal(monthlyDep, 270); // (18000 - 1800) / 60 = 270

  const parsed = parseArabicExpenseDeterministically({
    rawText: 'فاتورة كهرباء فرع الشمال - الياسمين بمبلغ 1150 ريال بتاريخ 2026-12-03',
    accounts: erp.accounts,
    costCenters: erp.costCenters,
    vatRate: 0.15,
  });

  assert.equal(parsed.totalSar, 1150);
  assert.equal(parsed.subtotalSar, 1000);
  assert.equal(parsed.vatSar, 150);
  assert.equal(parsed.expenseDate, '2026-12-03');
  assert.ok(parsed.accountName.includes('منافع'));
});

test('POS totals respect price list, bounded discount floor, VAT, commission, and offline receipt QR', () => {
  const seed = createInitialSeedState('specialty_coffee');
  const org = seed.organizations[0];
  const item = seed.items.find((i) => i.orgId === org.id)!;

  const totals = calculatePosTotals({
    cartLines: [{ item, quantity: 2, discountPct: 40 }], // exceeds maxDiscountPct -> clamped
    priceList: 'retail',
    maxDiscountPct: org.maxDiscountPct,
    vatRate: org.vatRate,
    commissionPct: 5,
    paymentGateway: 'tabby',
    installmentMonths: 4,
  });

  assert.equal(totals.lines[0].discountPct, org.maxDiscountPct);
  assert.ok(totals.lines[0].unitPrice >= item.minAllowedPrice);
  assert.ok(totals.monthlyInstallmentSar && totals.monthlyInstallmentSar > 0);
  assert.ok(totals.commissionSar > 0);

  const offlineOrder = buildOfflinePosOrder({
    org,
    localId: 'loc_1',
    orderNumber: 'POS-OFF-1',
    customerName: 'عميل كاشير',
    priceList: 'wholesale',
    salesRepName: 'أحمد',
    commissionPct: 2,
    paymentGateway: 'cash',
    cartLines: [{ item, quantity: 1, discountPct: 0 }],
    offlineCreated: true,
  });

  assert.equal(offlineOrder.status, 'pending_sync');
  assert.equal(offlineOrder.offlineCreated, true);
  assert.ok(decodeZatcaTlvBase64(offlineOrder.tlvQrBase64));
});

test('Warehouse transfer updates balances cleanly and rejects insufficient source stock', () => {
  const seed = createInitialSeedState('specialty_coffee');
  const org = seed.organizations[0];
  const erp = buildSeedErpStateForOrg({
    org,
    parties: seed.parties.filter((p) => p.orgId === org.id),
    items: seed.items.filter((i) => i.orgId === org.id),
    invoices: seed.invoices.filter((i) => i.orgId === org.id),
  });

  const wh0 = erp.warehouses[0].id;
  const wh1 = erp.warehouses[1].id;
  const item = seed.items.find((i) => i.orgId === org.id)!;
  const before0 = erp.warehouseStock.find((b) => b.warehouseId === wh0 && b.itemId === item.id)!.qty;
  const before1 = erp.warehouseStock.find((b) => b.warehouseId === wh1 && b.itemId === item.id)!.qty;

  const updated = applyWarehouseMovementToBalances({
    balances: erp.warehouseStock,
    movement: {
      type: 'transfer',
      fromWarehouseId: wh0,
      toWarehouseId: wh1,
      itemId: item.id,
      quantity: 5,
    },
  });

  assert.equal(updated.find((b) => b.warehouseId === wh0 && b.itemId === item.id)!.qty, before0 - 5);
  assert.equal(updated.find((b) => b.warehouseId === wh1 && b.itemId === item.id)!.qty, before1 + 5);

  assert.throws(() => {
    applyWarehouseMovementToBalances({
      balances: erp.warehouseStock,
      movement: {
        type: 'transfer',
        fromWarehouseId: wh0,
        toWarehouseId: wh1,
        itemId: item.id,
        quantity: 99999,
      },
    });
  });

  const expiring = computeExpiringInventoryItems({
    items: seed.items.filter((i) => i.orgId === org.id),
    itemMeta: erp.itemMeta,
    referenceDate: '2026-12-03',
    withinDays: 60,
  });
  assert.ok(expiring.length >= 1);

  const stocktake = buildStocktakeResult({
    id: 'st_1',
    orgId: org.id,
    warehouseId: wh0,
    warehouseName: erp.warehouses[0].name,
    countedBy: 'خالد',
    items: [item],
    balances: erp.warehouseStock,
    countedMap: { [item.id]: before0 - 2 },
  });
  assert.equal(stocktake.totalVarianceUnits, 2);
  assert.equal(stocktake.lines[0].variance, -2);
});

test('Payroll run links attendance overtime & approved advances, and CRM loyalty + module filter behave properly', () => {
  const seed = createInitialSeedState('specialty_coffee');
  const org = seed.organizations[0];
  const erp = buildSeedErpStateForOrg({
    org,
    parties: seed.parties.filter((p) => p.orgId === org.id),
    items: seed.items.filter((i) => i.orgId === org.id),
    invoices: seed.invoices.filter((i) => i.orgId === org.id),
  });

  const payroll = computePayrollRunLines({
    employees: erp.employees,
    attendanceLogs: erp.attendanceLogs,
    hrRequests: erp.hrRequests,
    monthKey: '2026-12',
  });

  const emp1Line = payroll.lines.find((l) => l.employeeId === erp.employees[0].id)!;
  assert.ok(emp1Line.overtimeSar > 0);
  const emp3Line = payroll.lines.find((l) => l.employeeId === erp.employees[2].id)!;
  assert.equal(emp3Line.advanceDeductionSar, 1200);

  const loy = computeLoyaltyAdjustment({
    currentPoints: 500,
    currentWalletSar: 100,
    actionType: 'redeem',
    amountOrPoints: 200,
  });
  assert.equal(loy.nextPoints, 300);
  assert.equal(loy.nextWalletSar, 110);

  assert.equal(isTabEnabledByModules('hr', ['tax_zatca', 'accounting']), false);
  assert.equal(isTabEnabledByModules('zatca', ['tax_zatca', 'accounting']), true);
  assert.equal(isTabEnabledByModules('settings', ['tax_zatca']), true);
});

test('ZATCA credit/debit notes, Multi-Entity consolidation, POS shift variance, Omnichannel & MRP work accurately', () => {
  const seed = createInitialSeedState('specialty_coffee');
  const org1 = seed.organizations[0];
  const org2 = seed.organizations[1] || seed.organizations[0];
  const erp1 = buildSeedErpStateForOrg({
    org: org1,
    parties: seed.parties.filter((p) => p.orgId === org1.id),
    items: seed.items.filter((i) => i.orgId === org1.id),
    invoices: seed.invoices.filter((i) => i.orgId === org1.id),
  });
  const erp2 = buildSeedErpStateForOrg({
    org: org2,
    parties: seed.parties.filter((p) => p.orgId === org2.id),
    items: seed.items.filter((i) => i.orgId === org2.id),
    invoices: seed.invoices.filter((i) => i.orgId === org2.id),
  });

  // 1. ZATCA Credit Note (381) reduces net VAT payable via box13AdjustmentsSar
  const baseVat = computeSaudiVatReturn({
    invoices: seed.invoices.filter((i) => i.orgId === org1.id),
    vatRate: 0.15,
  });
  const creditNote = generateZatcaPhase2Payload({
    org: org1,
    invoiceNumber: 'CN-2026-01',
    documentKind: 'credit_note',
    originalInvoiceNumber: 'SAL-2026-101',
    partyName: 'عميل تجريبي',
    issueDateTime: '2026-12-03T12:00:00Z',
    invoiceType: 'standard',
    phase: 'phase_2',
    subtotalSar: 200,
    vatRate: 0.15,
    icv: 99,
    previousInvoiceHash: 'abc',
  });
  assert.ok(creditNote.ublXml.includes('>381</cbc:InvoiceTypeCode>'));
  assert.ok(creditNote.ublXml.includes('<cbc:ID>SAL-2026-101</cbc:ID>'));

  const adjustedVat = computeSaudiVatReturn({
    invoices: seed.invoices.filter((i) => i.orgId === org1.id),
    zatcaSubmissions: [
      { id: 'cn1', orgId: org1.id, submittedAt: '2026-12-03T12:00:00Z', ...creditNote },
    ],
    vatRate: 0.15,
  });
  assert.equal(adjustedVat.box13AdjustmentsSar, -30);
  assert.equal(adjustedVat.netVatPayableSar, Number((baseVat.netVatPayableSar - 30).toFixed(2)));

  // 2. Multi-Entity Consolidated Statements in USD
  const consolidated = computeConsolidatedStatements({
    entities: [
      { org: org1, erp: erp1, taxRegime: 'ksa_vat_15' },
      { org: org2, erp: erp2, taxRegime: 'uae_vat_5' },
    ],
    targetCurrency: 'USD',
    rates: { SAR: 1, USD: 3.75, EUR: 4.05 },
  });
  assert.equal(consolidated.entityCount, 2);
  assert.equal(consolidated.targetCurrency, 'USD');
  assert.ok(consolidated.totalRevenue > 0);
  assert.equal(
    consolidated.consolidatedNetIncome,
    Number((consolidated.totalRevenue - consolidated.totalExpenses).toFixed(2))
  );

  // 3. POS Shift Cash Variance
  const shiftCalc = computePosShiftCashVariance({
    shift: { openingFloatSar: 500 },
    cashOrdersInShift: [
      { ...erp1.posOrders[0], paymentGateway: 'cash', totalSar: 300, isReturn: false },
      { ...erp1.posOrders[0], paymentGateway: 'cash', totalSar: 50, isReturn: true },
      { ...erp1.posOrders[0], paymentGateway: 'mada', totalSar: 900, isReturn: false },
    ],
    countedCashSar: 740,
  });
  assert.equal(shiftCalc.expectedCashSar, 750);
  assert.equal(shiftCalc.varianceSar, -10);

  // 4. Omnichannel Stock Sync & MRP Demand Forecast
  const omni = computeOmnichannelInventorySummary({
    items: seed.items.filter((i) => i.orgId === org1.id),
    warehouseStock: erp1.warehouseStock,
    posOrders: erp1.posOrders,
    storeConnectors: erp1.storeConnectors,
  });
  assert.ok(omni.length > 0);
  assert.equal(omni[0].availableToSellQty, Number((omni[0].physicalQty - omni[0].reservedOnlineQty).toFixed(2)));

  const mrp = computeMrpDemandForecast({
    items: seed.items.filter((i) => i.orgId === org1.id),
    warehouseStock: erp1.warehouseStock,
    posOrders: erp1.posOrders,
    purchaseOrders: erp1.purchaseOrders,
    suppliers: seed.parties.filter((p) => p.orgId === org1.id),
  });
  assert.ok(mrp.length > 0);
  assert.ok(mrp[0].projected30DayDemandQty > 0);

  // 5. Contracting Progress Claim Retention Math
  const claim = computeContractingClaimTotals(50000, 10);
  assert.equal(claim.retentionSar, 5000);
  assert.equal(claim.netPayableSar, 45000);
});

test('Stock return movement updates supplier/customer warehouse balances and computeCogsSummary computes accurate gross margin', () => {
  const seed = createInitialSeedState('specialty_coffee');
  const org = seed.organizations[0];
  const orgItems = seed.items.filter((i) => i.orgId === org.id);
  const orgInvoices = seed.invoices.filter((i) => i.orgId === org.id);
  const orgInvoiceItems = seed.invoiceItems.filter((li) => li.orgId === org.id);
  const erp = buildSeedErpStateForOrg({
    org,
    parties: seed.parties.filter((p) => p.orgId === org.id),
    items: orgItems,
    invoices: orgInvoices,
  });

  const wh0 = erp.warehouses[0].id;
  const item = orgItems[0];
  const initialQty = erp.warehouseStock.find((b) => b.warehouseId === wh0 && b.itemId === item.id)!.qty;

  // Supplier return decreases warehouse balance
  const afterSupplierReturn = applyWarehouseMovementToBalances({
    balances: erp.warehouseStock,
    movement: {
      type: 'return',
      fromWarehouseId: wh0,
      toWarehouseId: undefined,
      itemId: item.id,
      quantity: 3,
    },
  });
  assert.equal(
    afterSupplierReturn.find((b) => b.warehouseId === wh0 && b.itemId === item.id)!.qty,
    initialQty - 3
  );

  // Customer return restores warehouse balance
  const afterCustomerReturn = applyWarehouseMovementToBalances({
    balances: afterSupplierReturn,
    movement: {
      type: 'return',
      fromWarehouseId: undefined,
      toWarehouseId: wh0,
      itemId: item.id,
      quantity: 2,
    },
  });
  assert.equal(
    afterCustomerReturn.find((b) => b.warehouseId === wh0 && b.itemId === item.id)!.qty,
    initialQty - 1
  );

  // Missing both warehouses rejects
  assert.throws(() => {
    applyWarehouseMovementToBalances({
      balances: erp.warehouseStock,
      movement: {
        type: 'return',
        fromWarehouseId: undefined,
        toWarehouseId: undefined,
        itemId: item.id,
        quantity: 1,
      },
    });
  });

  const cogs = computeCogsSummary({
    items: orgItems,
    invoices: orgInvoices,
    invoiceItems: orgInvoiceItems,
    posOrders: erp.posOrders,
    journalEntries: erp.journalEntries,
    warehouseStock: erp.warehouseStock,
    stockMovements: [
      {
        id: 'ret_test_1',
        orgId: org.id,
        voucherNumber: 'RET-2026-099',
        date: '2026-12-03',
        type: 'return',
        fromWarehouseId: wh0,
        itemId: item.id,
        itemName: item.name,
        quantity: 2,
        unitCostSar: item.lastPurchaseCost,
        totalCostSar: item.lastPurchaseCost * 2,
        note: 'مرتجع اختباري',
        createdAt: '2026-12-03T10:00:00Z',
      },
    ],
  });

  assert.ok(cogs.salesRevenueSar > 0);
  assert.ok(cogs.effectiveCogsSar > 0);
  assert.ok(cogs.inventoryValuationSar > 0);
  assert.equal(cogs.returnedUnitsCount >= 2, true);
  assert.equal(
    cogs.grossProfitSar,
    Number((cogs.salesRevenueSar - cogs.effectiveCogsSar).toFixed(2))
  );
  assert.equal(
    cogs.grossMarginPct,
    Number(((cogs.grossProfitSar / cogs.salesRevenueSar) * 100).toFixed(2))
  );
});


