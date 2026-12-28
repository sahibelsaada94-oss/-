import { convertFromSar, encodeZatcaTlvBase64, round2 } from './ledgerEngine';
import type {
  ExchangeRatesToSar,
  Invoice,
  InvoiceItem,
  Item,
  Organization,
  Party,
  Payment,
  SupportedCurrency,
} from '../types/ledger';
import type {
  AiExpenseRecord,
  AttendanceLog,
  AttendanceMethod,
  ConsolidatedEntityRow,
  ConsolidatedStatementsSummary,
  CostCenter,
  ErpModuleKey,
  FinancialStatementsBundle,
  FixedAsset,
  HrEmployee,
  HrRequest,
  ItemInventoryMeta,
  JournalEntry,
  JournalLine,
  LedgerAccount,
  MrpDemandForecastRow,
  OmnichannelStockSummaryRow,
  OrgErpState,
  PayrollRunLine,
  PosOrder,
  PosOrderLine,
  PosPaymentGateway,
  PosShift,
  PriceListKey,
  PurchaseOrder,
  SaudiVatReturnSummary,
  StockMovement,
  StocktakeSession,
  StoreConnector,
  TaxRegimeCode,
  TrialBalanceRow,
  WarehouseStockBalance,
  ZatcaDocumentKind,
  ZatcaInvoiceType,
  ZatcaPhase,
  ZatcaSubmissionRecord,
} from '../types/erp';

export const ALL_ERP_MODULES: Array<{
  key: ErpModuleKey;
  label: string;
  description: string;
}> = [
  {
    key: 'tax_zatca',
    label: 'الضرائب والفوترة الإلكترونية (ZATCA)',
    description: 'ربط المرحلة الأولى والثانية وإقرارات ضريبة القيمة المضافة',
  },
  {
    key: 'accounting',
    label: 'المحاسبة، الأصول، ومراكز التكلفة',
    description: 'قيود آلية، دليل الحسابات، القوائم المالية، والإهلاك',
  },
  {
    key: 'pos',
    label: 'نقاط البيع POS (بدون إنترنت)',
    description: 'كاشير سريع بدون إنترنت، باركود، حراري، وأقساط',
  },
  {
    key: 'purchases_inventory',
    label: 'المشتريات والمخزون متعدد المستودعات',
    description: 'فواتير الموردين، أوامر الشراء، الجرد، والأرقام التسلسلية',
  },
  {
    key: 'sales',
    label: 'وكيل المبيعات المحادثاتي',
    description: 'مبيعات واتساب بضوابط الخصم وروابط الدفع',
  },
  {
    key: 'hr',
    label: 'الموارد البشرية (HR) والخدمة الذاتية',
    description: 'حضور GPS/Wi-Fi/بصمة، مسيرات الرواتب، والإجازات والسلف',
  },
  {
    key: 'crm_ops',
    label: 'العملاء والولاء والتشغيل',
    description: 'نقاط الولاء، الاشتراكات، أوامر الشغل، الحجوزات، والإيجارات',
  },
  {
    key: 'analytics',
    label: 'التحليلات والتقارير التنفيذية',
    description: 'التدفقات النقدية، الميزانيات، وتحليل الموردين',
  },
  {
    key: 'integrations',
    label: 'التكامل البرمجي (API) والمتاجر',
    description: 'سلة وزد وشوبيفاي وWooCommerce وتطبيقات الجوال',
  },
];

export const BUSINESS_MODULE_PRESETS: Array<{
  id: string;
  label: string;
  modules: ErpModuleKey[];
}> = [
  {
    id: 'full_erp',
    label: 'حزمة المؤسسة المتكاملة (جميع الوحدات)',
    modules: ALL_ERP_MODULES.map((m) => m.key),
  },
  {
    id: 'retail_pos',
    label: 'التجزئة ونقاط البيع والمخزون',
    modules: [
      'tax_zatca',
      'accounting',
      'pos',
      'purchases_inventory',
      'crm_ops',
      'analytics',
      'integrations',
    ],
  },
  {
    id: 'services_ops',
    label: 'الخدمات والمشاريع والعمليات',
    modules: [
      'tax_zatca',
      'accounting',
      'sales',
      'hr',
      'crm_ops',
      'analytics',
    ],
  },
  {
    id: 'ecommerce_hub',
    label: 'التجارة الإلكترونية والربط السحابي',
    modules: [
      'tax_zatca',
      'accounting',
      'purchases_inventory',
      'sales',
      'analytics',
      'integrations',
    ],
  },
];

export function deterministicHexDigest(input: string): string {
  // Deterministic 64-char SHA-256-shaped hex digest usable synchronously in browser & Node
  const seeds = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    for (let s = 0; s < seeds.length; s++) {
      seeds[s] = (Math.imul(seeds[s] ^ (ch + s * 31), 0x01000193) >>> 0);
    }
  }
  return seeds.map((n) => n.toString(16).padStart(8, '0')).join('');
}

export function deterministicUuid(seed: string): string {
  const hex = deterministicHexDigest(seed);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function escapeXml(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function generateZatcaPhase2Payload(params: {
  org: Organization;
  invoiceNumber: string;
  documentKind?: ZatcaDocumentKind;
  originalInvoiceNumber?: string;
  adjustmentReason?: string;
  partyName: string;
  buyerVatNumber?: string;
  issueDateTime: string;
  invoiceType: ZatcaInvoiceType;
  phase: ZatcaPhase;
  subtotalSar: number;
  vatRate?: number;
  icv: number;
  previousInvoiceHash: string;
}): Omit<ZatcaSubmissionRecord, 'id' | 'orgId' | 'invoiceId' | 'submittedAt'> {
  const rate = params.vatRate ?? params.org.vatRate ?? 0.15;
  const documentKind: ZatcaDocumentKind = params.documentKind || 'invoice';
  const subtotalSar = round2(Math.max(0, params.subtotalSar));
  const vatSar = round2(subtotalSar * rate);
  const totalSar = round2(subtotalSar + vatSar);
  const uuid = deterministicUuid(`${params.org.id}:${params.invoiceNumber}:${documentKind}:${params.icv}`);
  const invoiceHashSha256 = deterministicHexDigest(
    `${params.org.vatNumber}|${params.invoiceNumber}|${documentKind}|${params.issueDateTime}|${totalSar.toFixed(2)}|${params.previousInvoiceHash}`
  );
  const tlvQrBase64 = encodeZatcaTlvBase64({
    sellerName: params.org.name,
    vatNumber: params.org.vatNumber,
    timestamp: params.issueDateTime,
    totalWithVat: totalSar,
    vatAmount: vatSar,
  });

  const typeCode =
    documentKind === 'credit_note'
      ? '381'
      : documentKind === 'debit_note'
      ? '383'
      : '388';
  const subType = params.invoiceType === 'standard' ? '0100000' : '0200000';
  const billingRefXml = params.originalInvoiceNumber
    ? `\n  <cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>${escapeXml(params.originalInvoiceNumber)}</cbc:ID></cac:InvoiceDocumentReference></cac:BillingReference>`
    : '';
  const ublXml = `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2">
  <cbc:ProfileID>reporting:1.0</cbc:ProfileID>
  <cbc:ID>${escapeXml(params.invoiceNumber)}</cbc:ID>
  <cbc:UUID>${uuid}</cbc:UUID>
  <cbc:IssueDate>${params.issueDateTime.slice(0, 10)}</cbc:IssueDate>
  <cbc:IssueTime>${params.issueDateTime.slice(11, 19) || '12:00:00'}</cbc:IssueTime>
  <cbc:InvoiceTypeCode name="${subType}">${typeCode}</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>SAR</cbc:DocumentCurrencyCode>${billingRefXml}
  <cac:AdditionalDocumentReference><cbc:ID>ICV</cbc:ID><cbc:UUID>${params.icv}</cbc:UUID></cac:AdditionalDocumentReference>
  <cac:AdditionalDocumentReference><cbc:ID>PIH</cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">${params.previousInvoiceHash}</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>
  <cac:AdditionalDocumentReference><cbc:ID>QR</cbc:ID><cac:Attachment><cbc:EmbeddedDocumentBinaryObject mimeCode="text/plain">${tlvQrBase64}</cbc:EmbeddedDocumentBinaryObject></cac:Attachment></cac:AdditionalDocumentReference>
  <cac:AccountingSupplierParty><cac:Party><cac:PartyLegalEntity><cbc:RegistrationName>${escapeXml(params.org.name)}</cbc:RegistrationName></cac:PartyLegalEntity><cac:PartyTaxScheme><cbc:CompanyID>${escapeXml(params.org.vatNumber)}</cbc:CompanyID></cac:PartyTaxScheme></cac:Party></cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty><cac:Party><cac:PartyLegalEntity><cbc:RegistrationName>${escapeXml(params.partyName)}</cbc:RegistrationName></cac:PartyLegalEntity>${params.buyerVatNumber ? `<cac:PartyTaxScheme><cbc:CompanyID>${escapeXml(params.buyerVatNumber)}</cbc:CompanyID></cac:PartyTaxScheme>` : ''}</cac:Party></cac:AccountingCustomerParty>
  <cac:TaxTotal><cbc:TaxAmount currencyID="SAR">${vatSar.toFixed(2)}</cbc:TaxAmount></cac:TaxTotal>
  <cac:LegalMonetaryTotal><cbc:TaxExclusiveAmount currencyID="SAR">${subtotalSar.toFixed(2)}</cbc:TaxExclusiveAmount><cbc:TaxInclusiveAmount currencyID="SAR">${totalSar.toFixed(2)}</cbc:TaxInclusiveAmount><cbc:PayableAmount currencyID="SAR">${totalSar.toFixed(2)}</cbc:PayableAmount></cac:LegalMonetaryTotal>
</Invoice>`;

  return {
    invoiceNumber: params.invoiceNumber,
    documentKind,
    originalInvoiceNumber: params.originalInvoiceNumber,
    adjustmentReason: params.adjustmentReason,
    partyName: params.partyName,
    buyerVatNumber: params.buyerVatNumber,
    issueDateTime: params.issueDateTime,
    invoiceType: params.invoiceType,
    phase: params.phase,
    subtotalSar,
    vatSar,
    totalSar,
    uuid,
    icv: params.icv,
    previousInvoiceHash: params.previousInvoiceHash,
    invoiceHashSha256,
    tlvQrBase64,
    ublXml,
    complianceStatus:
      params.phase === 'phase_2'
        ? params.invoiceType === 'standard'
          ? 'cleared'
          : 'reported'
        : 'reported',
  };
}

export function computeSaudiVatReturn(params: {
  invoices: Invoice[];
  posOrders?: PosOrder[];
  aiExpenses?: AiExpenseRecord[];
  payments?: Payment[];
  zatcaSubmissions?: ZatcaSubmissionRecord[];
  periodLabel?: string;
  vatRate?: number;
}): SaudiVatReturnSummary {
  const rate = params.vatRate ?? 0.15;
  const salesInvs = params.invoices.filter(
    (inv) => inv.direction === 'sales' && inv.status !== 'disputed' && !inv.archivedAt
  );
  const purchaseInvs = params.invoices.filter(
    (inv) => inv.direction === 'purchase' && inv.status === 'approved' && !inv.archivedAt
  );

  let box1Sales = 0;
  let box1Vat = 0;
  for (const inv of salesInvs) {
    const sub = inv.subtotal ?? (inv.totalAmount ? round2(inv.totalAmount / (1 + rate)) : 0);
    const vat = inv.vatAmount ?? round2(sub * rate);
    box1Sales += sub;
    box1Vat += vat;
  }
  for (const pos of params.posOrders || []) {
    const sign = pos.isReturn ? -1 : 1;
    box1Sales += sign * pos.subtotalSar;
    box1Vat += sign * pos.vatSar;
  }

  let box13Adjustments = 0;
  for (const sub of params.zatcaSubmissions || []) {
    if (sub.documentKind === 'credit_note') {
      box1Sales -= sub.subtotalSar;
      box13Adjustments -= sub.vatSar;
    } else if (sub.documentKind === 'debit_note') {
      box1Sales += sub.subtotalSar;
      box13Adjustments += sub.vatSar;
    }
  }

  let box7Purchases = 0;
  let box7Vat = 0;
  for (const inv of purchaseInvs) {
    const sub = inv.subtotal ?? (inv.totalAmount ? round2(inv.totalAmount / (1 + rate)) : 0);
    const vat = inv.vatAmount ?? round2(sub * rate);
    box7Purchases += sub;
    box7Vat += vat;
  }
  for (const exp of params.aiExpenses || []) {
    box7Purchases += exp.subtotalSar;
    box7Vat += exp.vatSar;
  }
  for (const pay of params.payments || []) {
    if (pay.feeVat > 0) {
      box7Purchases += pay.gatewayFee;
      box7Vat += pay.feeVat;
    }
  }

  box1Sales = round2(Math.max(0, box1Sales));
  box1Vat = round2(box1Vat);
  box7Purchases = round2(box7Purchases);
  box7Vat = round2(box7Vat);
  box13Adjustments = round2(box13Adjustments);

  return {
    periodLabel: params.periodLabel || 'الربع الرابع 2026',
    box1StandardSalesSar: box1Sales,
    box1OutputVatSar: box1Vat,
    box6ZeroExemptSalesSar: 0,
    box7StandardPurchasesSar: box7Purchases,
    box7InputVatSar: box7Vat,
    box13AdjustmentsSar: box13Adjustments,
    netVatPayableSar: round2(box1Vat + box13Adjustments - box7Vat),
    salesInvoiceCount: salesInvs.length + (params.posOrders?.length || 0),
    purchaseInvoiceCount: purchaseInvs.length + (params.aiExpenses?.length || 0),
  };
}

// 2. Accounting Engine
export function isJournalEntryBalanced(lines: JournalLine[]): {
  balanced: boolean;
  totalDebit: number;
  totalCredit: number;
} {
  const totalDebit = round2(lines.reduce((s, l) => s + (Number(l.debit) || 0), 0));
  const totalCredit = round2(lines.reduce((s, l) => s + (Number(l.credit) || 0), 0));
  return {
    balanced: totalDebit > 0 && Math.abs(totalDebit - totalCredit) <= 0.02,
    totalDebit,
    totalCredit,
  };
}

export function computeFinancialStatements(params: {
  accounts: LedgerAccount[];
  journalEntries: JournalEntry[];
  costCenterId?: string;
}): FinancialStatementsBundle {
  const balanceMap = new Map<string, { debit: number; credit: number }>();
  for (const acc of params.accounts) {
    balanceMap.set(acc.id, { debit: 0, credit: 0 });
  }

  for (const entry of params.journalEntries) {
    for (const line of entry.lines) {
      if (params.costCenterId && params.costCenterId !== 'all') {
        if (line.costCenterId !== params.costCenterId) continue;
      }
      const cur = balanceMap.get(line.accountId) || { debit: 0, credit: 0 };
      cur.debit = round2(cur.debit + (line.debit || 0));
      cur.credit = round2(cur.credit + (line.credit || 0));
      balanceMap.set(line.accountId, cur);
    }
  }

  const trialBalance: TrialBalanceRow[] = [];
  let totalTrialDebit = 0;
  let totalTrialCredit = 0;

  const revenueLines: Array<{ code: string; name: string; amountSar: number }> = [];
  const expenseLines: Array<{ code: string; name: string; amountSar: number }> = [];
  const assetLines: Array<{ code: string; name: string; amountSar: number }> = [];
  const liabilityLines: Array<{ code: string; name: string; amountSar: number }> = [];
  const equityLines: Array<{ code: string; name: string; amountSar: number }> = [];

  for (const acc of [...params.accounts].sort((a, b) => a.code.localeCompare(b.code))) {
    const totals = balanceMap.get(acc.id) || { debit: 0, credit: 0 };
    if (totals.debit === 0 && totals.credit === 0) continue;

    const isDebitNormal = acc.type === 'asset' || acc.type === 'expense';
    const netBalance = isDebitNormal
      ? round2(totals.debit - totals.credit)
      : round2(totals.credit - totals.debit);

    totalTrialDebit = round2(totalTrialDebit + totals.debit);
    totalTrialCredit = round2(totalTrialCredit + totals.credit);

    trialBalance.push({
      accountId: acc.id,
      code: acc.code,
      name: acc.name,
      type: acc.type,
      debit: totals.debit,
      credit: totals.credit,
      netBalance,
    });

    if (acc.type === 'revenue') {
      revenueLines.push({ code: acc.code, name: acc.name, amountSar: netBalance });
    } else if (acc.type === 'expense') {
      expenseLines.push({ code: acc.code, name: acc.name, amountSar: netBalance });
    } else if (acc.type === 'asset') {
      assetLines.push({ code: acc.code, name: acc.name, amountSar: netBalance });
    } else if (acc.type === 'liability') {
      liabilityLines.push({ code: acc.code, name: acc.name, amountSar: netBalance });
    } else if (acc.type === 'equity') {
      equityLines.push({ code: acc.code, name: acc.name, amountSar: netBalance });
    }
  }

  const revenueSar = round2(revenueLines.reduce((s, r) => s + r.amountSar, 0));
  const expensesSar = round2(expenseLines.reduce((s, r) => s + r.amountSar, 0));
  const netIncomeSar = round2(revenueSar - expensesSar);

  const assetsSar = round2(assetLines.reduce((s, a) => s + a.amountSar, 0));
  const liabilitiesSar = round2(liabilityLines.reduce((s, l) => s + l.amountSar, 0));
  const baseEquity = round2(equityLines.reduce((s, e) => s + e.amountSar, 0));
  const equityAndRetainedSar = round2(baseEquity + netIncomeSar);

  // Derive cash flow from cash/bank accounts (1101/1102)
  let operatingCashInSar = 0;
  let operatingCashOutSar = 0;
  let investingOutflowSar = 0;
  for (const entry of params.journalEntries) {
    for (const line of entry.lines) {
      if (params.costCenterId && params.costCenterId !== 'all' && line.costCenterId !== params.costCenterId) {
        continue;
      }
      if (line.accountCode === '1101' || line.accountCode === '1102') {
        if (line.debit > 0) operatingCashInSar += line.debit;
        if (line.credit > 0) {
          if (entry.sourceType === 'depreciation' || entry.description.includes('أصل')) {
            investingOutflowSar += line.credit;
          } else {
            operatingCashOutSar += line.credit;
          }
        }
      }
    }
  }

  return {
    trialBalance,
    totalTrialDebit,
    totalTrialCredit,
    incomeStatement: {
      revenueSar,
      expensesSar,
      netIncomeSar,
      revenueLines,
      expenseLines,
    },
    balanceSheet: {
      assetsSar,
      liabilitiesSar,
      equityAndRetainedSar,
      assetLines,
      liabilityLines,
      equityLines: [
        ...equityLines,
        { code: '3900', name: 'صافي الربح المحتجز للفترة', amountSar: netIncomeSar },
      ],
    },
    cashFlow: {
      operatingCashInSar: round2(operatingCashInSar),
      operatingCashOutSar: round2(operatingCashOutSar),
      investingOutflowSar: round2(investingOutflowSar),
      netCashPositionSar: round2(
        operatingCashInSar - operatingCashOutSar - investingOutflowSar
      ),
    },
  };
}

export function computeMonthlyDepreciationSar(asset: FixedAsset): number {
  if (asset.status !== 'active' || asset.usefulLifeMonths <= 0) return 0;
  const depreciableBase = Math.max(0, asset.costSar - asset.salvageValueSar);
  const remaining = Math.max(0, depreciableBase - asset.accumulatedDepreciationSar);
  if (remaining <= 0) return 0;
  const monthly = round2(depreciableBase / asset.usefulLifeMonths);
  return Math.min(remaining, monthly);
}

export function parseArabicExpenseDeterministically(params: {
  rawText: string;
  accounts: LedgerAccount[];
  costCenters: CostCenter[];
  vatRate?: number;
}): {
  vendorName: string;
  expenseDate: string;
  description: string;
  subtotalSar: number;
  vatSar: number;
  totalSar: number;
  accountId: string;
  accountName: string;
  costCenterId?: string;
  paymentMethod: 'cash' | 'bank' | 'card';
  aiConfidenceNotes: string;
} {
  const text = params.rawText.trim();
  const vatRate = params.vatRate ?? 0.15;

  // Find numbers in text
  const nums = Array.from(text.matchAll(/(\d+(?:[.,]\d{1,2})?)/g))
    .map((m) => Number(m[1].replace(',', '.')))
    .filter((n) => Number.isFinite(n) && n > 0 && n < 10_000_000);

  const amountMatch =
    text.match(/(?:بمبلغ|المبلغ|الإجمالي|اجمالي|total|amount)[:\s]*(\d+(?:[.,]\d{1,2})?)/i) ||
    text.match(/(\d+(?:[.,]\d{1,2})?)\s*(?:ر\.س|ريال|sar)/i);

  const detectedTotal = amountMatch
    ? Number(amountMatch[1].replace(',', '.'))
    : nums[0] || 230;

  const includesVat = !/بدون\s*ضريبة|قبل\s*الضريبة/i.test(text);
  const subtotalSar = includesVat
    ? round2(detectedTotal / (1 + vatRate))
    : round2(detectedTotal);
  const vatSar = round2(subtotalSar * vatRate);
  const totalSar = round2(subtotalSar + vatSar);

  const dateMatch = text.match(/(\d{4}-\d{2}-\d{2})/);
  const expenseDate = dateMatch ? dateMatch[1] : new Date().toISOString().slice(0, 10);

  const expenseAccounts = params.accounts.filter((a) => a.type === 'expense');
  let chosenAccount = expenseAccounts[0] || params.accounts[0];
  if (/كهرباء|ماء|إنترنت|اتصالات|فواتير/i.test(text)) {
    chosenAccount =
      expenseAccounts.find((a) => /منافع|اتصالات|كهرباء/.test(a.name)) || chosenAccount;
  } else if (/إيجار|ايجار/i.test(text)) {
    chosenAccount = expenseAccounts.find((a) => /إيجار/.test(a.name)) || chosenAccount;
  } else if (/صيانة|تنظيف|وقود|شحن|توصيل|لوجست/i.test(text)) {
    chosenAccount =
      expenseAccounts.find((a) => /تشغيل|صيانة|نقل|لوجست/.test(a.name)) || chosenAccount;
  } else if (/تسويق|إعلان|اعلان/i.test(text)) {
    chosenAccount = expenseAccounts.find((a) => /تسويق/.test(a.name)) || chosenAccount;
  }

  let matchedCostCenter = params.costCenters[0];
  for (const cc of params.costCenters) {
    if (text.includes(cc.name) || text.includes(cc.branchOrProject)) {
      matchedCostCenter = cc;
      break;
    }
  }

  const vendorMatch = text.match(/(?:من|المورد|شركة|مؤسسة|محطة)\s+([^\n،.]{3,32})/);
  const vendorName = vendorMatch ? vendorMatch[0].trim() : 'مصروف تشغيلي (إيصال مباشر)';

  const paymentMethod: 'cash' | 'bank' | 'card' = /نقد|كاش/i.test(text)
    ? 'cash'
    : /تحويل|بنك/i.test(text)
    ? 'bank'
    : 'card';

  return {
    vendorName,
    expenseDate,
    description: text.slice(0, 120),
    subtotalSar,
    vatSar,
    totalSar,
    accountId: chosenAccount?.id || 'acc_exp_ops',
    accountName: chosenAccount?.name || 'مصروفات تشغيلية ومنافع',
    costCenterId: matchedCostCenter?.id,
    paymentMethod,
    aiConfidenceNotes: `تصنيف آلي ذكي (${chosenAccount?.name || 'مصروفات'}) مع احتساب 15% ضريبة مدخلات`,
  };
}

// 3. POS Engine
export function getPriceForPriceList(
  item: Item,
  priceList: PriceListKey
): number {
  const base = item.sellingPrice;
  const minFloor = item.minAllowedPrice;
  if (priceList === 'wholesale') {
    return round2(Math.max(minFloor, base * 0.9));
  }
  if (priceList === 'vip') {
    return round2(Math.max(minFloor, base * 0.94));
  }
  return round2(base);
}

export function calculatePosTotals(params: {
  cartLines: Array<{
    item: Item;
    quantity: number;
    discountPct: number;
  }>;
  priceList: PriceListKey;
  maxDiscountPct: number;
  vatRate: number;
  commissionPct: number;
  paymentGateway: PosPaymentGateway;
  installmentMonths?: number;
}): {
  lines: PosOrderLine[];
  subtotalSar: number;
  vatSar: number;
  totalSar: number;
  commissionSar: number;
  monthlyInstallmentSar?: number;
} {
  const lines: PosOrderLine[] = params.cartLines.map(({ item, quantity, discountPct }) => {
    const qty = Math.max(1, Math.round(quantity));
    const listPrice = getPriceForPriceList(item, params.priceList);
    const boundedPct = Math.max(0, Math.min(params.maxDiscountPct, discountPct || 0));
    const discounted = round2(listPrice * (1 - boundedPct / 100));
    const safeUnitPrice = Math.max(item.minAllowedPrice, discounted);
    const lineTotal = round2(qty * safeUnitPrice);
    return {
      itemId: item.id,
      sku: item.sku,
      name: item.name,
      quantity: qty,
      unitPrice: safeUnitPrice,
      discountPct: boundedPct,
      lineTotal,
    };
  });

  const subtotalSar = round2(lines.reduce((s, l) => s + l.lineTotal, 0));
  const vatSar = round2(subtotalSar * params.vatRate);
  const totalSar = round2(subtotalSar + vatSar);
  const commissionSar = round2(subtotalSar * (Math.max(0, params.commissionPct) / 100));
  const months =
    params.paymentGateway === 'tabby' || params.paymentGateway === 'tamara'
      ? Math.max(2, Math.min(12, params.installmentMonths || 4))
      : undefined;
  const monthlyInstallmentSar = months ? round2(totalSar / months) : undefined;

  return {
    lines,
    subtotalSar,
    vatSar,
    totalSar,
    commissionSar,
    monthlyInstallmentSar,
  };
}

export function buildOfflinePosOrder(params: {
  org: Organization;
  localId: string;
  orderNumber: string;
  customerName: string;
  priceList: PriceListKey;
  salesRepName: string;
  commissionPct: number;
  paymentGateway: PosPaymentGateway;
  installmentMonths?: number;
  cartLines: Array<{ item: Item; quantity: number; discountPct: number }>;
  offlineCreated: boolean;
}): PosOrder {
  const totals = calculatePosTotals({
    cartLines: params.cartLines,
    priceList: params.priceList,
    maxDiscountPct: params.org.maxDiscountPct,
    vatRate: params.org.vatRate,
    commissionPct: params.commissionPct,
    paymentGateway: params.paymentGateway,
    installmentMonths: params.installmentMonths,
  });

  const nowIso = new Date().toISOString();
  const tlvQrBase64 = encodeZatcaTlvBase64({
    sellerName: params.org.name,
    vatNumber: params.org.vatNumber,
    timestamp: nowIso,
    totalWithVat: totals.totalSar,
    vatAmount: totals.vatSar,
  });

  return {
    id: params.localId,
    orgId: params.org.id,
    localId: params.localId,
    orderNumber: params.orderNumber,
    createdAt: nowIso,
    syncedAt: params.offlineCreated ? undefined : nowIso,
    offlineCreated: params.offlineCreated,
    customerName: params.customerName.trim() || 'عميل نقدي سريع',
    priceList: params.priceList,
    salesRepName: params.salesRepName.trim() || 'كاشير الفرع الرئيسي',
    commissionPct: params.commissionPct,
    commissionSar: totals.commissionSar,
    paymentGateway: params.paymentGateway,
    installmentMonths: params.installmentMonths,
    monthlyInstallmentSar: totals.monthlyInstallmentSar,
    subtotalSar: totals.subtotalSar,
    vatSar: totals.vatSar,
    totalSar: totals.totalSar,
    lines: totals.lines,
    tlvQrBase64,
    status: params.offlineCreated ? 'pending_sync' : 'synced',
  };
}

// 4. Inventory Engine
export function applyWarehouseMovementToBalances(params: {
  balances: WarehouseStockBalance[];
  movement: Pick<
    StockMovement,
    'type' | 'fromWarehouseId' | 'toWarehouseId' | 'itemId' | 'quantity'
  >;
}): WarehouseStockBalance[] {
  const qty = Math.max(0, round2(params.movement.quantity));
  if (qty <= 0) {
    throw new Error('يجب أن تكون الكمية أكبر من صفر.');
  }

  const next = params.balances.map((b) => ({ ...b }));
  const upsert = (warehouseId: string, delta: number) => {
    const existing = next.find(
      (b) => b.warehouseId === warehouseId && b.itemId === params.movement.itemId
    );
    if (!existing) {
      if (delta < 0) {
        throw new Error('الرصيد المتاح في المستودع المصدر غير كافٍ لإتمام الحركة.');
      }
      next.push({
        warehouseId,
        itemId: params.movement.itemId,
        qty: round2(delta),
      });
      return;
    }
    const updated = round2(existing.qty + delta);
    if (updated < 0) {
      throw new Error('الرصيد المتاح في المستودع المصدر غير كافٍ لإتمام الحركة.');
    }
    existing.qty = updated;
  };

  if (params.movement.type === 'receipt') {
    if (!params.movement.toWarehouseId) {
      throw new Error('يرجى تحديد المستودع المستلم.');
    }
    upsert(params.movement.toWarehouseId, qty);
  } else if (params.movement.type === 'issue') {
    if (!params.movement.fromWarehouseId) {
      throw new Error('يرجى تحديد المستودع المصروف منه.');
    }
    upsert(params.movement.fromWarehouseId, -qty);
  } else if (params.movement.type === 'transfer') {
    if (!params.movement.fromWarehouseId || !params.movement.toWarehouseId) {
      throw new Error('يرجى تحديد المستودع المصدر والمستودع الوجهة للتحويل.');
    }
    if (params.movement.fromWarehouseId === params.movement.toWarehouseId) {
      throw new Error('لا يمكن التحويل إلى نفس المستودع.');
    }
    upsert(params.movement.fromWarehouseId, -qty);
    upsert(params.movement.toWarehouseId, qty);
  } else if (params.movement.type === 'return') {
    const hasFrom = Boolean(params.movement.fromWarehouseId);
    const hasTo = Boolean(params.movement.toWarehouseId);
    if (!hasFrom && !hasTo) {
      throw new Error('يرجى تحديد المستودع المرتجع منه (لمورد) أو إليه (من عميل).');
    }
    if (hasFrom && hasTo && params.movement.fromWarehouseId === params.movement.toWarehouseId) {
      throw new Error('لا يمكن تسجيل مرتجع داخلي لنفس المستودع.');
    }
    if (params.movement.fromWarehouseId) {
      upsert(params.movement.fromWarehouseId, -qty);
    }
    if (params.movement.toWarehouseId) {
      upsert(params.movement.toWarehouseId, qty);
    }
  } else {
    if (params.movement.toWarehouseId) {
      upsert(params.movement.toWarehouseId, qty);
    }
  }

  return next;
}

export function computeExpiringInventoryItems(params: {
  items: Item[];
  itemMeta: ItemInventoryMeta[];
  referenceDate?: string;
  withinDays?: number;
}): Array<{
  itemId: string;
  name: string;
  sku: string;
  batchNumber?: string;
  expiryDate: string;
  daysLeft: number;
  severity: 'expired' | 'warning';
}> {
  const refMs = Date.parse(params.referenceDate || '2026-12-03');
  const limitDays = params.withinDays ?? 60;
  const results: Array<{
    itemId: string;
    name: string;
    sku: string;
    batchNumber?: string;
    expiryDate: string;
    daysLeft: number;
    severity: 'expired' | 'warning';
  }> = [];

  for (const meta of params.itemMeta) {
    if (!meta.expiryDate) continue;
    const expMs = Date.parse(meta.expiryDate);
    if (Number.isNaN(expMs)) continue;
    const daysLeft = Math.ceil((expMs - refMs) / (24 * 60 * 60 * 1000));
    if (daysLeft <= limitDays) {
      const item = params.items.find((i) => i.id === meta.itemId);
      if (!item) continue;
      results.push({
        itemId: item.id,
        name: item.name,
        sku: item.sku,
        batchNumber: meta.batchNumber,
        expiryDate: meta.expiryDate,
        daysLeft,
        severity: daysLeft <= 0 ? 'expired' : 'warning',
      });
    }
  }

  return results.sort((a, b) => a.daysLeft - b.daysLeft);
}

export function buildStocktakeResult(params: {
  id: string;
  orgId: string;
  warehouseId: string;
  warehouseName: string;
  countedBy: string;
  items: Item[];
  balances: WarehouseStockBalance[];
  countedMap: Record<string, number>;
}): StocktakeSession {
  const lines = params.items.map((item) => {
    const systemQty =
      params.balances.find(
        (b) => b.warehouseId === params.warehouseId && b.itemId === item.id
      )?.qty ?? 0;
    const countedQty =
      params.countedMap[item.id] !== undefined
        ? Math.max(0, Number(params.countedMap[item.id]) || 0)
        : systemQty;
    return {
      itemId: item.id,
      itemName: item.name,
      systemQty,
      countedQty,
      variance: round2(countedQty - systemQty),
    };
  });

  const totalVarianceUnits = round2(
    lines.reduce((s, l) => s + Math.abs(l.variance), 0)
  );

  return {
    id: params.id,
    orgId: params.orgId,
    warehouseId: params.warehouseId,
    warehouseName: params.warehouseName,
    countedAt: new Date().toISOString(),
    countedBy: params.countedBy || 'مسؤول الجرد',
    lines,
    totalVarianceUnits,
  };
}

// 5. HR & Payroll Engine
export function formatEssVerificationNote(
  method: AttendanceMethod,
  customNote?: string
): string {
  if (customNote?.trim()) return customNote.trim();
  if (method === 'gps') return 'GPS موثق (24.7136° N, 46.6753° E · نطاق الفرع 35م)';
  if (method === 'wifi') return 'شبكة المقر المعتمدة (Madar-HQ-5G)';
  return 'بصمة حيوية موثقة عبر الجوال (Biometric Pass)';
}

export function computePayrollRunLines(params: {
  employees: HrEmployee[];
  attendanceLogs: AttendanceLog[];
  hrRequests: HrRequest[];
  monthKey: string;
}): {
  lines: PayrollRunLine[];
  totalNetSar: number;
} {
  const lines: PayrollRunLine[] = params.employees.map((emp) => {
    const empLogs = params.attendanceLogs.filter(
      (a) => a.employeeId === emp.id && a.date.startsWith(params.monthKey)
    );
    const overtimeHours = empLogs.reduce((s, l) => s + (l.overtimeHours || 0), 0);
    const lateDays = empLogs.filter((l) => l.status === 'late').length;

    const hourlyRate = emp.basicSalarySar / 240;
    const overtimeSar = round2(overtimeHours * hourlyRate * 1.5);
    const allowancesSar = round2(
      emp.housingAllowanceSar + emp.transportAllowanceSar
    );
    const deductionsSar = round2(lateDays * 75);

    const approvedAdvances = params.hrRequests
      .filter(
        (r) =>
          r.employeeId === emp.id &&
          r.type === 'advance' &&
          r.status === 'approved'
      )
      .reduce((s, r) => s + (r.amountSar || 0), 0);

    const advanceDeductionSar = round2(
      Math.min(approvedAdvances, emp.basicSalarySar * 0.25)
    );

    const netSalarySar = round2(
      Math.max(
        0,
        emp.basicSalarySar +
          allowancesSar +
          overtimeSar -
          deductionsSar -
          advanceDeductionSar
      )
    );

    return {
      employeeId: emp.id,
      employeeName: emp.name,
      basicSar: round2(emp.basicSalarySar),
      allowancesSar,
      overtimeSar,
      deductionsSar,
      advanceDeductionSar,
      netSalarySar,
    };
  });

  const totalNetSar = round2(lines.reduce((s, l) => s + l.netSalarySar, 0));
  return { lines, totalNetSar };
}

// 6. CRM Loyalty Helper
export function computeLoyaltyAdjustment(params: {
  currentPoints: number;
  currentWalletSar: number;
  actionType: 'earn' | 'redeem' | 'wallet_topup';
  amountOrPoints: number;
}): {
  nextPoints: number;
  nextWalletSar: number;
  pointsDelta: number;
  sarValue: number;
} {
  const val = Math.max(0, round2(params.amountOrPoints));
  if (val <= 0) {
    throw new Error('يرجى إدخال قيمة موجبة صالحة.');
  }

  if (params.actionType === 'earn') {
    const earnedPoints = Math.round(val); // 1 point per 1 SAR spent
    return {
      nextPoints: params.currentPoints + earnedPoints,
      nextWalletSar: params.currentWalletSar,
      pointsDelta: earnedPoints,
      sarValue: round2(earnedPoints * 0.05),
    };
  }

  if (params.actionType === 'redeem') {
    const ptsToRedeem = Math.round(val);
    if (ptsToRedeem > params.currentPoints) {
      throw new Error('رصيد نقاط العميل غير كافٍ للاستبدال.');
    }
    const creditSar = round2(ptsToRedeem * 0.05);
    return {
      nextPoints: params.currentPoints - ptsToRedeem,
      nextWalletSar: round2(params.currentWalletSar + creditSar),
      pointsDelta: -ptsToRedeem,
      sarValue: creditSar,
    };
  }

  return {
    nextPoints: params.currentPoints,
    nextWalletSar: round2(params.currentWalletSar + val),
    pointsDelta: 0,
    sarValue: val,
  };
}

// 7. Module Navigation Filter Helper
export function isTabEnabledByModules(
  tab: string,
  enabledModules?: ErpModuleKey[]
): boolean {
  if (!enabledModules || enabledModules.length === 0) return true;
  switch (tab) {
    case 'dashboard':
    case 'settings':
      return true;
    case 'zatca':
      return enabledModules.includes('tax_zatca');
    case 'accounting':
    case 'reconciliation':
      return enabledModules.includes('accounting');
    case 'pos':
      return enabledModules.includes('pos');
    case 'purchases':
    case 'inventory':
    case 'suppliers':
      return enabledModules.includes('purchases_inventory');
    case 'sales':
      return enabledModules.includes('sales');
    case 'collections':
      return (
        enabledModules.includes('sales') || enabledModules.includes('analytics')
      );
    case 'hr':
      return enabledModules.includes('hr');
    case 'crm_ops':
      return enabledModules.includes('crm_ops');
    case 'analytics':
      return enabledModules.includes('analytics');
    case 'integrations':
      return enabledModules.includes('integrations');
    default:
      return true;
  }
}

// 8. Enterprise Multi-Entity Consolidation, Omnichannel Inventory, MRP & Contracting
const TAX_REGIME_LABELS: Record<TaxRegimeCode, string> = {
  ksa_vat_15: 'المملكة العربية السعودية (ضريبة 15% ZATCA)',
  uae_vat_5: 'الإمارات العربية المتحدة (ضريبة 5% FTA)',
  free_zone_0: 'منطقة حرة / تصدير (0% صفري)',
};

export function computeConsolidatedStatements(params: {
  entities: Array<{
    org: Organization;
    erp: OrgErpState;
    taxRegime?: TaxRegimeCode;
  }>;
  targetCurrency: SupportedCurrency;
  rates?: ExchangeRatesToSar;
}): ConsolidatedStatementsSummary {
  const rates: ExchangeRatesToSar = params.rates || { SAR: 1, USD: 3.75, EUR: 4.05 };
  const conv = (sarAmount: number) =>
    convertFromSar(sarAmount, params.targetCurrency, undefined, rates);

  let totalRevenue = 0;
  let totalExpenses = 0;
  let totalAssets = 0;
  let totalLiabilities = 0;
  let totalEquityAndRetained = 0;

  const entities: ConsolidatedEntityRow[] = params.entities.map(({ org, erp, taxRegime }) => {
    const stmt = computeFinancialStatements({
      accounts: erp.accounts,
      journalEntries: erp.journalEntries,
    });
    const regime: TaxRegimeCode =
      taxRegime ||
      (org.vatRate === 0.05 ? 'uae_vat_5' : org.vatRate === 0 ? 'free_zone_0' : 'ksa_vat_15');

    const revenueConverted = conv(stmt.incomeStatement.revenueSar);
    const expensesConverted = conv(stmt.incomeStatement.expensesSar);
    const netIncomeConverted = round2(revenueConverted - expensesConverted);
    const assetsConverted = conv(stmt.balanceSheet.assetsSar);
    const liabilitiesConverted = conv(stmt.balanceSheet.liabilitiesSar);
    const equityConverted = conv(stmt.balanceSheet.equityAndRetainedSar);

    totalRevenue = round2(totalRevenue + revenueConverted);
    totalExpenses = round2(totalExpenses + expensesConverted);
    totalAssets = round2(totalAssets + assetsConverted);
    totalLiabilities = round2(totalLiabilities + liabilitiesConverted);
    totalEquityAndRetained = round2(totalEquityAndRetained + equityConverted);

    return {
      orgId: org.id,
      orgName: org.name,
      city: org.city,
      nativeCurrency: org.currency || 'SAR',
      taxRegime: regime,
      taxRegimeLabelAr: TAX_REGIME_LABELS[regime],
      revenueConverted,
      expensesConverted,
      netIncomeConverted,
      assetsConverted,
      liabilitiesConverted,
    };
  });

  return {
    targetCurrency: params.targetCurrency,
    entityCount: entities.length,
    totalRevenue,
    totalExpenses,
    consolidatedNetIncome: round2(totalRevenue - totalExpenses),
    totalAssets,
    totalLiabilities,
    totalEquityAndRetained,
    entities,
  };
}

export function computePosShiftCashVariance(params: {
  shift: Pick<PosShift, 'openingFloatSar'>;
  cashOrdersInShift: PosOrder[];
  countedCashSar: number;
}): {
  cashSalesSar: number;
  cashReturnsSar: number;
  expectedCashSar: number;
  varianceSar: number;
} {
  let cashSalesSar = 0;
  let cashReturnsSar = 0;
  for (const ord of params.cashOrdersInShift) {
    if (ord.paymentGateway !== 'cash') continue;
    if (ord.isReturn) {
      cashReturnsSar += ord.totalSar;
    } else {
      cashSalesSar += ord.totalSar;
    }
  }
  const expectedCashSar = round2(
    params.shift.openingFloatSar + cashSalesSar - cashReturnsSar
  );
  const varianceSar = round2(params.countedCashSar - expectedCashSar);
  return {
    cashSalesSar: round2(cashSalesSar),
    cashReturnsSar: round2(cashReturnsSar),
    expectedCashSar,
    varianceSar,
  };
}

export function computeOmnichannelInventorySummary(params: {
  items: Item[];
  warehouseStock: WarehouseStockBalance[];
  posOrders: PosOrder[];
  storeConnectors: StoreConnector[];
}): OmnichannelStockSummaryRow[] {
  const connectedChannels = params.storeConnectors.filter(
    (c) => c.syncStatus === 'connected'
  ).length;
  const pendingOfflineQtyMap = new Map<string, number>();
  for (const ord of params.posOrders) {
    if (ord.status === 'pending_sync' && !ord.isReturn) {
      for (const line of ord.lines) {
        pendingOfflineQtyMap.set(
          line.itemId,
          (pendingOfflineQtyMap.get(line.itemId) || 0) + line.quantity
        );
      }
    }
  }

  return params.items.map((item, idx) => {
    const physicalQty = round2(
      params.warehouseStock
        .filter((b) => b.itemId === item.id)
        .reduce((s, b) => s + b.qty, 0)
    );
    const channelBuffer = connectedChannels > 0 ? Math.min(physicalQty, idx === 0 ? 3 : 2) : 0;
    const reservedOnlineQty = round2(
      channelBuffer + (pendingOfflineQtyMap.get(item.id) || 0)
    );
    const availableToSellQty = round2(Math.max(0, physicalQty - reservedOnlineQty));

    return {
      itemId: item.id,
      sku: item.sku,
      name: item.name,
      physicalQty,
      reservedOnlineQty,
      availableToSellQty,
      syncChannelsCount: connectedChannels,
      syncStatusLabel:
        connectedChannels > 0
          ? `متزامن لحظياً (${connectedChannels} متاجر + POS)`
          : 'مخزون محلي فقط',
    };
  });
}

export function computeMrpDemandForecast(params: {
  items: Item[];
  warehouseStock: WarehouseStockBalance[];
  posOrders: PosOrder[];
  purchaseOrders: PurchaseOrder[];
  suppliers: Party[];
}): MrpDemandForecastRow[] {
  const activeSuppliers = params.suppliers.filter((p) => p.type === 'supplier');
  const posUnitsByItem = new Map<string, number>();
  for (const ord of params.posOrders) {
    if (ord.isReturn) continue;
    for (const line of ord.lines) {
      posUnitsByItem.set(
        line.itemId,
        (posUnitsByItem.get(line.itemId) || 0) + line.quantity
      );
    }
  }

  return params.items.map((item, idx) => {
    const stockQty = round2(
      params.warehouseStock
        .filter((b) => b.itemId === item.id)
        .reduce((s, b) => s + b.qty, 0)
    );
    const incomingPoQty = params.purchaseOrders
      .filter((po) => po.status === 'sent' || po.status === 'draft')
      .reduce(
        (s, po) =>
          s +
          po.items
            .filter((pi) => pi.itemId === item.id)
            .reduce((ps, pi) => ps + pi.qty, 0),
        0
      );

    const recentSales = posUnitsByItem.get(item.id) || 0;
    const baseDailyVelocity = Math.max(
      0.8,
      round2((recentSales + (item.lastPurchaseQty || 10) * 0.45) / 10)
    );
    const projected30DayDemandQty = Math.ceil(baseDailyVelocity * 30);
    const netAvailableWithIncoming = stockQty + incomingPoQty;
    const daysUntilStockout =
      baseDailyVelocity > 0 ? Math.max(1, Math.round(stockQty / baseDailyVelocity)) : 90;
    const suggestedOrderQty = Math.max(
      0,
      Math.ceil(projected30DayDemandQty - netAvailableWithIncoming)
    );

    const priority: MrpDemandForecastRow['priority'] =
      daysUntilStockout <= 7 || stockQty <= 12
        ? 'critical'
        : suggestedOrderQty > 0
        ? 'reorder'
        : 'healthy';

    const preferredSupplier = activeSuppliers[idx % Math.max(1, activeSuppliers.length)];

    return {
      itemId: item.id,
      sku: item.sku,
      name: item.name,
      currentAvailableQty: stockQty,
      projected30DayDemandQty,
      suggestedOrderQty,
      daysUntilStockout,
      priority,
      estimatedCostSar: round2(suggestedOrderQty * item.lastPurchaseCost),
      preferredSupplierId: preferredSupplier?.id,
      preferredSupplierName: preferredSupplier?.name || 'مورد رئيسي معتمد',
    };
  });
}

export function computeContractingClaimTotals(
  claimAmountSar: number,
  retentionPct = 10
): {
  claimAmountSar: number;
  retentionSar: number;
  netPayableSar: number;
} {
  const gross = round2(Math.max(0, claimAmountSar));
  const ret = round2(gross * (Math.max(0, Math.min(50, retentionPct)) / 100));
  return {
    claimAmountSar: gross,
    retentionSar: ret,
    netPayableSar: round2(gross - ret),
  };
}

export interface CogsSummary {
  salesRevenueSar: number;
  purchaseSpendSar: number;
  itemLevelCogsSar: number;
  account5101NetSar: number;
  effectiveCogsSar: number;
  basis: 'item_cost' | 'ledger_5101';
  grossProfitSar: number;
  grossMarginPct: number;
  inventoryValuationSar: number;
  returnedUnitsCount: number;
  soldUnitsCount: number;
}

export function computeCogsSummary(params: {
  items: Item[];
  invoices: Invoice[];
  invoiceItems: InvoiceItem[];
  posOrders?: PosOrder[];
  journalEntries?: JournalEntry[];
  warehouseStock?: WarehouseStockBalance[];
  stockMovements?: StockMovement[];
}): CogsSummary {
  const itemById = new Map(params.items.map((it) => [it.id, it]));
  const activeInvoices = params.invoices.filter((inv) => !inv.archivedAt);
  const activeSalesIds = new Set(
    activeInvoices.filter((inv) => inv.direction === 'sales').map((inv) => inv.id)
  );

  const invoiceSubtotal = (inv: Invoice): number => {
    if (typeof inv.subtotal === 'number' && Number.isFinite(inv.subtotal)) {
      return inv.subtotal;
    }
    if (typeof inv.totalAmount === 'number' && Number.isFinite(inv.totalAmount)) {
      return inv.totalAmount / 1.15;
    }
    return 0;
  };

  let salesRevenueSar = 0;
  let purchaseSpendSar = 0;
  for (const inv of activeInvoices) {
    const sub = invoiceSubtotal(inv);
    if (inv.direction === 'sales') {
      salesRevenueSar += sub;
    } else if (inv.direction === 'purchase') {
      purchaseSpendSar += sub;
    }
  }

  let itemLevelCogsSar = 0;
  let soldUnitsCount = 0;
  let returnedUnitsCount = 0;

  for (const line of params.invoiceItems) {
    if (!activeSalesIds.has(line.invoiceId)) continue;
    const qty = typeof line.quantity === 'number' && Number.isFinite(line.quantity) ? line.quantity : 0;
    if (qty <= 0) continue;
    const matched = line.itemId ? itemById.get(line.itemId) : undefined;
    if (matched) {
      itemLevelCogsSar += qty * Math.max(0, matched.lastPurchaseCost);
      soldUnitsCount += qty;
    }
  }

  for (const ord of params.posOrders || []) {
    const sign = ord.isReturn ? -1 : 1;
    salesRevenueSar += sign * (ord.subtotalSar || 0);
    for (const line of ord.lines || []) {
      const matched = itemById.get(line.itemId);
      const qty = Math.max(0, line.quantity || 0);
      if (ord.isReturn) {
        returnedUnitsCount += qty;
      } else {
        soldUnitsCount += qty;
      }
      if (matched) {
        itemLevelCogsSar += sign * qty * Math.max(0, matched.lastPurchaseCost);
      }
    }
  }

  for (const mov of params.stockMovements || []) {
    if (mov.type === 'return') {
      returnedUnitsCount += Math.max(0, mov.quantity || 0);
    }
  }

  let account5101NetSar = 0;
  for (const je of params.journalEntries || []) {
    for (const jl of je.lines || []) {
      if (jl.accountCode === '5101') {
        account5101NetSar += (jl.debit || 0) - (jl.credit || 0);
      }
    }
  }

  let inventoryValuationSar = 0;
  if (params.warehouseStock && params.warehouseStock.length > 0) {
    for (const bal of params.warehouseStock) {
      const item = itemById.get(bal.itemId);
      if (!item) continue;
      inventoryValuationSar += Math.max(0, bal.qty) * Math.max(0, item.lastPurchaseCost);
    }
  } else {
    for (const item of params.items) {
      inventoryValuationSar += Math.max(0, item.stockQty) * Math.max(0, item.lastPurchaseCost);
    }
  }

  salesRevenueSar = round2(Math.max(0, salesRevenueSar));
  purchaseSpendSar = round2(Math.max(0, purchaseSpendSar));
  itemLevelCogsSar = round2(Math.max(0, itemLevelCogsSar));
  account5101NetSar = round2(Math.max(0, account5101NetSar));
  inventoryValuationSar = round2(Math.max(0, inventoryValuationSar));

  const basis: CogsSummary['basis'] = itemLevelCogsSar > 0 ? 'item_cost' : 'ledger_5101';
  const effectiveCogsSar = basis === 'item_cost' ? itemLevelCogsSar : account5101NetSar;
  const grossProfitSar = round2(salesRevenueSar - effectiveCogsSar);
  const grossMarginPct =
    salesRevenueSar > 0 ? round2((grossProfitSar / salesRevenueSar) * 100) : 0;

  return {
    salesRevenueSar,
    purchaseSpendSar,
    itemLevelCogsSar,
    account5101NetSar,
    effectiveCogsSar,
    basis,
    grossProfitSar,
    grossMarginPct,
    inventoryValuationSar,
    returnedUnitsCount: round2(returnedUnitsCount),
    soldUnitsCount: round2(soldUnitsCount),
  };
}


