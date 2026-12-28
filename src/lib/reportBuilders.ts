import {
  computeDailyCashFlowComparison,
  computeExpenseBudgetMoMComparison,
  computeFinancingReadiness,
  computeStrictMinUnitPrice,
  computeSuppliersDirectoryStats,
  computeUnitEconomics,
  encodeZatcaTlvBase64,
  identifyDeadStock,
  round2,
} from './ledgerEngine';
import type { OrgErpState } from '../types/erp';
import type {
  CashFlowForecastResult,
  ExpenseBudgetBurnSummary,
  ExpenseBudgetMoMComparison,
  ExpenseBudgetQoQComparison,
  LedgerSnapshot,
  PredictiveCashflowGuardResult,
  YoYComparisonResult,
} from '../types/ledger';
import {
  formatAmountWithSarEquivalent,
  formatCurrency,
  formatNumber,
  formatSar,
  formatShortDate,
  getAlertTypeLabel,
  getInvoiceSourceLabel,
  getInvoiceStatusLabel,
  getPaymentMethodLabel,
} from '../utils/formatters';

export interface PdfReportKpi {
  label: string;
  value: string;
  sublabel?: string;
  tone?: 'neutral' | 'emerald' | 'amber' | 'red';
}

export interface PdfReportColumn {
  header: string;
  widthRatio: number;
  align?: 'right' | 'left' | 'center';
  mono?: boolean;
}

export interface PdfReportSection {
  title: string;
  subtitle?: string;
  columns: PdfReportColumn[];
  rows: string[][];
  emptyMessage?: string;
}

export interface PdfReportSpec {
  id: string;
  filename: string;
  title: string;
  subtitle: string;
  generatedAtLabel: string;
  orgName: string;
  orgActivity: string;
  orgVatNumber: string;
  orgCity: string;
  orgPhone?: string;
  orgEmail?: string;
  orgAddress?: string;
  orgWebsite?: string;
  orgLogoDataUrl?: string;
  kpis: PdfReportKpi[];
  highlights?: Array<{
    label: string;
    value: string;
    tone?: 'emerald' | 'amber' | 'red' | 'neutral';
  }>;
  sections: PdfReportSection[];
  qrBlock?: {
    title: string;
    payload: string;
  };
  footerNote?: string;
}

function nowDateLabel(): string {
  return new Date().toISOString().slice(0, 10);
}

function baseMeta(snapshot: LedgerSnapshot) {
  const org = snapshot.organization;
  return {
    generatedAtLabel: nowDateLabel(),
    orgName: org.name,
    orgActivity: org.activityLabel,
    orgVatNumber: org.vatNumber,
    orgCity: org.city,
    orgPhone: org.phone,
    orgEmail: org.email,
    orgAddress: org.address,
    orgWebsite: org.website,
    orgLogoDataUrl: org.logoDataUrl,
  };
}

export function buildDashboardPdfReport(
  snapshot: LedgerSnapshot,
  alertFilter: 'all' | 'open' | 'done' = 'all'
): PdfReportSpec {
  const { kpis, alerts } = snapshot;
  const openAlerts = alerts.filter((a) => a.status === 'open');
  const filteredAlerts = alerts.filter((a) => {
    if (alertFilter === 'open') return a.status === 'open';
    if (alertFilter === 'done') return a.status !== 'open';
    return true;
  });

  const filterSubtitle =
    alertFilter === 'open'
      ? `عرض القرارات المفتوحة فقط (${filteredAlerts.length})`
      : alertFilter === 'done'
      ? `عرض القرارات المكتملة فقط (${filteredAlerts.length})`
      : `${openAlerts.length} قرارات مفتوحة تتطلب إجراء من أصل ${alerts.length}`;

  return {
    id: `dashboard_daily_report_${alertFilter}`,
    filename: `madar-daily-report-${snapshot.organization.id}.pdf`,
    title: 'التقرير التنفيذي اليومي للقرارات والمؤشرات',
    subtitle: 'ملخص التنبيهات المالية، فواتير المشتريات المعلقة، مبيعات واتساب، والمطابقة البنكية.',
    ...baseMeta(snapshot),
    kpis: [
      {
        label: 'ودائع غير مطابقة',
        value: formatSar(kpis.unreconciledAmount),
        sublabel: `${kpis.unreconciledCount} حركات مفتوحة`,
        tone: kpis.unreconciledCount > 0 ? 'amber' : 'emerald',
      },
      {
        label: 'تنبيهات المشتريات',
        value: `${kpis.priceHikeAlertsCount} تنبيهات`,
        sublabel: `${kpis.pendingReviewInvoicesCount} فواتير للمراجعة`,
        tone: kpis.priceHikeAlertsCount > 0 ? 'red' : 'emerald',
      },
      {
        label: 'طلبات وروابط واتساب',
        value: formatSar(kpis.whatsappLinksTotal),
        sublabel: `${kpis.whatsappPaidOrdersCount} / ${kpis.whatsappOrdersCount} مدفوعة`,
        tone: 'emerald',
      },
      {
        label: 'صافي الهامش التقديري',
        value: `${kpis.estimatedNetMarginPct.toFixed(1)}%`,
        sublabel: `مبيعات ${formatSar(kpis.totalSalesSar)}`,
        tone: 'neutral',
      },
    ],
    sections: [
      {
        title: `سجل القرارات والتنبيهات (${filteredAlerts.length})`,
        subtitle: filterSubtitle,
        columns: [
          { header: 'النوع', widthRatio: 0.16, align: 'right' },
          { header: 'التاريخ', widthRatio: 0.13, align: 'center', mono: true },
          { header: 'العنوان والتفاصيل', widthRatio: 0.43, align: 'right' },
          { header: 'الأثر المالي', widthRatio: 0.15, align: 'left' },
          { header: 'الحالة', widthRatio: 0.13, align: 'center' },
        ],
        rows: filteredAlerts.map((a) => [
          getAlertTypeLabel(a.type),
          formatShortDate(a.createdAt),
          `${a.title} — ${a.description}`,
          typeof a.amountImpact === 'number' ? formatSar(a.amountImpact) : '—',
          a.status === 'open'
            ? 'يحتاج إجراء'
            : a.status === 'approved'
            ? 'معتمد'
            : a.status === 'disputed'
            ? 'متنازع'
            : 'تمت التسوية',
        ]),
        emptyMessage: 'لا توجد تنبيهات مسجلة في هذا التصنيف.',
      },
    ],
    footerNote: 'تقرير دوري صادر من السجل المالي الموحد — منصة مدار',
  };
}

export function buildPurchasesPdfReport(
  snapshot: LedgerSnapshot,
  statusFilter: 'all' | 'pending_review' | 'approved' | 'disputed' = 'all'
): PdfReportSpec {
  const allPurchases = snapshot.invoices.filter((i) => i.direction === 'purchase');
  const filtered =
    statusFilter === 'all'
      ? allPurchases
      : allPurchases.filter((i) => i.status === statusFilter);

  const totalPurchases = round2(
    filtered.reduce((sum, i) => sum + (i.totalAmount ?? 0), 0)
  );
  const pendingCount = filtered.filter((i) => i.status === 'pending_review').length;
  const varianceCount = filtered.filter((i) => i.hasVariance).length;

  const flaggedLines = snapshot.invoiceItems.filter((line) => {
    const inv = filtered.find((i) => i.id === line.invoiceId);
    if (!inv) return false;
    return (
      (typeof line.priceVariancePct === 'number' && line.priceVariancePct > 3) ||
      typeof line.qtyVariancePct === 'number' ||
      line.quantity === null ||
      line.unitPrice === null ||
      Boolean(line.unclearField)
    );
  });

  return {
    id: 'purchases_variance_report',
    filename: `madar-purchases-report-${snapshot.organization.id}.pdf`,
    title: 'تقرير فواتير المشتريات ومراقبة تباين الأسعار',
    subtitle: 'حصر فواتير الموردين، مقارنة الأسعار بآخر تكلفة توريد، وتنبيهات الحقول غير الواضحة.',
    ...baseMeta(snapshot),
    kpis: [
      {
        label: 'عدد فواتير المشتريات',
        value: `${filtered.length} فواتير`,
        tone: 'neutral',
      },
      {
        label: 'إجمالي قيمة المشتريات',
        value: formatSar(totalPurchases),
        tone: 'neutral',
      },
      {
        label: 'بانتظار المراجعة',
        value: `${pendingCount} فواتير`,
        tone: pendingCount > 0 ? 'amber' : 'emerald',
      },
      {
        label: 'تباينات أسعار/كميات',
        value: `${varianceCount} فواتير`,
        tone: varianceCount > 0 ? 'red' : 'emerald',
      },
    ],
    sections: [
      {
        title: 'ملخص فواتير المشتريات',
        columns: [
          { header: 'رقم الفاتورة', widthRatio: 0.18, align: 'right', mono: true },
          { header: 'المورد', widthRatio: 0.25, align: 'right' },
          { header: 'القناة', widthRatio: 0.15, align: 'center' },
          { header: 'التاريخ', widthRatio: 0.12, align: 'center', mono: true },
          { header: 'الإجمالي', widthRatio: 0.15, align: 'left' },
          { header: 'الحالة', widthRatio: 0.15, align: 'center' },
        ],
        rows: filtered.map((inv) => [
          inv.invoiceNumber,
          inv.partyName,
          getInvoiceSourceLabel(inv.source),
          inv.issueDate,
          formatSar(inv.totalAmount),
          getInvoiceStatusLabel(inv.status),
        ]),
        emptyMessage: 'لا توجد فواتير مشتريات مطابقة.',
      },
      {
        title: 'تفاصيل البنود المتباينة أو غير الواضحة',
        columns: [
          { header: 'الفاتورة', widthRatio: 0.16, align: 'right', mono: true },
          { header: 'الصنف', widthRatio: 0.28, align: 'right' },
          { header: 'الكمية', widthRatio: 0.1, align: 'center' },
          { header: 'سعر الوحدة', widthRatio: 0.14, align: 'left' },
          { header: 'التكلفة السابقة', widthRatio: 0.14, align: 'left' },
          { header: 'الملاحظة / التباين', widthRatio: 0.18, align: 'right' },
        ],
        rows: flaggedLines.map((line) => {
          const inv = filtered.find((i) => i.id === line.invoiceId);
          const note =
            typeof line.priceVariancePct === 'number' && line.priceVariancePct > 3
              ? `ارتفاع +${line.priceVariancePct.toFixed(1)}%`
              : typeof line.qtyVariancePct === 'number'
              ? `تباين كمية ${line.qtyVariancePct.toFixed(0)}%`
              : line.unclearField || 'بيانات غير مقروءة';
          return [
            inv?.invoiceNumber || '—',
            line.description,
            formatNumber(line.quantity),
            formatSar(line.unitPrice),
            line.previousUnitPrice ? formatSar(line.previousUnitPrice) : '—',
            note,
          ];
        }),
        emptyMessage: 'جميع بنود الفواتير مطابقة ولا توجد تباينات مفتوحة.',
      },
    ],
    footerNote: 'تقرير تدقيق فواتير المشتريات — منصة مدار',
  };
}

export function buildSinglePurchaseInvoicePdfReport(
  snapshot: LedgerSnapshot,
  invoiceId: string
): PdfReportSpec | null {
  const inv = snapshot.invoices.find(
    (i) => i.id === invoiceId && i.direction === 'purchase'
  );
  if (!inv) return null;

  const lines = snapshot.invoiceItems.filter((ii) => ii.invoiceId === inv.id);

  return {
    id: `purchase_invoice_${inv.id}`,
    filename: `madar-purchase-${inv.invoiceNumber}.pdf`,
    title: `تقرير مراجعة فاتورة مشتريات — ${inv.invoiceNumber}`,
    subtitle: `${inv.partyName} · ${getInvoiceSourceLabel(inv.source)} · ${inv.issueDate}`,
    ...baseMeta(snapshot),
    kpis: [
      { label: 'المبلغ قبل الضريبة', value: formatSar(inv.subtotal), tone: 'neutral' },
      { label: 'ضريبة القيمة المضافة', value: formatSar(inv.vatAmount), tone: 'neutral' },
      { label: 'الإجمالي الشامل', value: formatSar(inv.totalAmount), tone: 'emerald' },
      {
        label: 'الحالة',
        value: getInvoiceStatusLabel(inv.status),
        tone: inv.status === 'approved' ? 'emerald' : inv.status === 'disputed' ? 'red' : 'amber',
      },
    ],
    highlights: inv.reviewReason
      ? [
          {
            label: 'ملاحظات المراجعة التلقائية',
            value: inv.reviewReason,
            tone: inv.hasVariance || inv.needsHumanReview ? 'amber' : 'neutral',
          },
        ]
      : undefined,
    sections: [
      {
        title: 'تفاصيل الأصناف ومقارنة التكلفة',
        columns: [
          { header: 'الصنف', widthRatio: 0.34, align: 'right' },
          { header: 'الكمية', widthRatio: 0.1, align: 'center' },
          { header: 'سعر الوحدة', widthRatio: 0.14, align: 'left' },
          { header: 'السعر السابق', widthRatio: 0.14, align: 'left' },
          { header: 'التباين', widthRatio: 0.13, align: 'center' },
          { header: 'المجموع', widthRatio: 0.15, align: 'left' },
        ],
        rows: lines.map((line) => {
          const varianceLabel =
            typeof line.priceVariancePct === 'number' && line.priceVariancePct > 3
              ? `+${line.priceVariancePct.toFixed(1)}%`
              : typeof line.qtyVariancePct === 'number'
              ? `كمية ${line.qtyVariancePct.toFixed(0)}%`
              : line.unclearField
              ? 'غير واضح'
              : 'مطابق';
          return [
            line.description,
            formatNumber(line.quantity),
            formatSar(line.unitPrice),
            line.previousUnitPrice ? formatSar(line.previousUnitPrice) : '—',
            varianceLabel,
            formatSar(line.lineTotal),
          ];
        }),
      },
    ],
    footerNote: `مستند تدقيق فاتورة مورد (${inv.invoiceNumber}) — منصة مدار`,
  };
}

export function buildSalesSummaryPdfReport(snapshot: LedgerSnapshot): PdfReportSpec {
  const salesInvoices = snapshot.invoices.filter((i) => i.direction === 'sales');
  const paidInvoices = salesInvoices.filter((i) => i.status === 'paid');
  const totalSales = round2(
    salesInvoices.reduce((sum, i) => sum + (i.totalAmount ?? 0), 0)
  );
  const collectedSales = round2(
    paidInvoices.reduce((sum, i) => sum + (i.totalAmount ?? 0), 0)
  );
  const pendingSales = round2(totalSales - collectedSales);

  return {
    id: 'sales_whatsapp_report',
    filename: `madar-sales-report-${snapshot.organization.id}.pdf`,
    title: 'تقرير مبيعات واتساب والفوترة وروابط السداد',
    subtitle: `ملخص الطلبات الصادرة عبر وكيل المبيعات تحت سقف الخصم (${snapshot.organization.maxDiscountPct}%).`,
    ...baseMeta(snapshot),
    kpis: [
      { label: 'إجمالي فواتير المبيعات', value: `${salesInvoices.length} فواتير`, tone: 'neutral' },
      { label: 'إجمالي قيمة المبيعات', value: formatSar(totalSales), tone: 'neutral' },
      { label: 'المبالغ المحصّلة', value: formatSar(collectedSales), tone: 'emerald' },
      {
        label: 'بانتظار السداد',
        value: formatSar(pendingSales),
        tone: pendingSales > 0 ? 'amber' : 'emerald',
      },
    ],
    sections: [
      {
        title: 'سجل فواتير المبيعات والمدفوعات',
        columns: [
          { header: 'رقم الفاتورة', widthRatio: 0.18, align: 'right', mono: true },
          { header: 'العميل', widthRatio: 0.24, align: 'right' },
          { header: 'التاريخ', widthRatio: 0.13, align: 'center', mono: true },
          { header: 'وسيلة الدفع', widthRatio: 0.15, align: 'center' },
          { header: 'الإجمالي', widthRatio: 0.15, align: 'left' },
          { header: 'الحالة', widthRatio: 0.15, align: 'center' },
        ],
        rows: salesInvoices.map((inv) => {
          const pay = snapshot.payments.find((p) => p.invoiceId === inv.id);
          return [
            inv.invoiceNumber,
            inv.partyName,
            inv.issueDate,
            pay ? getPaymentMethodLabel(pay.method) : '—',
            formatAmountWithSarEquivalent(
              inv.originalTotalAmount,
              inv.currency,
              inv.totalAmount
            ),
            getInvoiceStatusLabel(inv.status),
          ];
        }),
        emptyMessage: 'لا توجد فواتير مبيعات مسجلة.',
      },
    ],
    footerNote: 'تقرير مبيعات وكيل واتساب — منصة مدار',
  };
}

export function buildTaxInvoicePdfReport(
  snapshot: LedgerSnapshot,
  invoiceId: string
): PdfReportSpec | null {
  const inv = snapshot.invoices.find(
    (i) => i.id === invoiceId && i.direction === 'sales'
  );
  if (!inv) return null;

  const invCur = inv.currency || 'SAR';
  const lines = snapshot.invoiceItems.filter((ii) => ii.invoiceId === inv.id);
  const payment = snapshot.payments.find((p) => p.invoiceId === inv.id);
  const zatcaPayload = encodeZatcaTlvBase64({
    sellerName: snapshot.organization.name,
    vatNumber: snapshot.organization.vatNumber,
    timestamp: inv.createdAt || `${inv.issueDate}T12:00:00Z`,
    totalWithVat: inv.totalAmount ?? 0,
    vatAmount: inv.vatAmount ?? 0,
  });

  const fxSubtitle =
    invCur !== 'SAR'
      ? ` · العملة: ${invCur} (سعر الصرف: ${inv.exchangeRateToSar ?? 1} ر.س)`
      : '';

  return {
    id: `tax_invoice_${inv.id}`,
    filename: `madar-invoice-${inv.invoiceNumber}.pdf`,
    title: `فاتورة ضريبية مبسطة — ${inv.invoiceNumber}`,
    subtitle: `العميل: ${inv.partyName} · تاريخ الإصدار: ${inv.issueDate}${fxSubtitle}`,
    ...baseMeta(snapshot),
    kpis: [
      {
        label: 'المبلغ قبل الضريبة',
        value: formatCurrency(
          invCur !== 'SAR' ? inv.originalSubtotal ?? inv.subtotal : inv.subtotal,
          invCur
        ),
        sublabel: invCur !== 'SAR' ? `المعادل: ${formatSar(inv.subtotal)}` : undefined,
        tone: 'neutral',
      },
      {
        label: 'ضريبة القيمة المضافة (15%)',
        value: formatCurrency(
          invCur !== 'SAR' ? inv.originalVatAmount ?? inv.vatAmount : inv.vatAmount,
          invCur
        ),
        sublabel: invCur !== 'SAR' ? `المعادل: ${formatSar(inv.vatAmount)}` : undefined,
        tone: 'neutral',
      },
      {
        label: 'الإجمالي المستحق',
        value: formatCurrency(
          invCur !== 'SAR' ? inv.originalTotalAmount ?? inv.totalAmount : inv.totalAmount,
          invCur
        ),
        sublabel: invCur !== 'SAR' ? `المعادل: ${formatSar(inv.totalAmount)}` : undefined,
        tone: 'emerald',
      },
      {
        label: 'حالة السداد',
        value: getInvoiceStatusLabel(inv.status),
        sublabel: payment ? getPaymentMethodLabel(payment.method) : undefined,
        tone: inv.status === 'paid' ? 'emerald' : 'amber',
      },
    ],
    sections: [
      {
        title: 'بنود الفاتورة الضريبية',
        columns: [
          { header: 'الصنف والوصف', widthRatio: 0.46, align: 'right' },
          { header: 'الكمية', widthRatio: 0.14, align: 'center' },
          { header: 'سعر الوحدة', widthRatio: 0.2, align: 'left' },
          { header: 'المجموع الفرعي', widthRatio: 0.2, align: 'left' },
        ],
        rows: lines.map((line) => [
          line.description,
          formatNumber(line.quantity),
          invCur !== 'SAR'
            ? formatCurrency(line.originalUnitPrice ?? line.unitPrice, invCur)
            : formatSar(line.unitPrice),
          invCur !== 'SAR'
            ? formatCurrency(line.originalLineTotal ?? line.lineTotal, invCur)
            : formatSar(line.lineTotal),
        ]),
        emptyMessage: 'لا توجد بنود مسجلة في الفاتورة.',
      },
    ],
    qrBlock: {
      title: 'رمز الاستجابة السريعة (ZATCA Phase 1 TLV Base64)',
      payload: zatcaPayload,
    },
    footerNote: `فاتورة ضريبية صادرة من ${snapshot.organization.name} · الرقم الضريبي ${snapshot.organization.vatNumber}`,
  };
}

export function buildReconciliationPdfReport(
  snapshot: LedgerSnapshot,
  filter: 'all' | 'exceptions' | 'matched' = 'all'
): PdfReportSpec {
  const { bankTransactions, payments, reconciliations } = snapshot;

  const filtered = reconciliations.filter((rec) => {
    if (filter === 'exceptions') {
      return rec.status === 'unmatched' || rec.status === 'fee_variance';
    }
    if (filter === 'matched') {
      return rec.status === 'matched' || rec.status === 'resolved';
    }
    return true;
  });

  const totalBankCredits = round2(
    bankTransactions.reduce((sum, tx) => sum + tx.creditAmount, 0)
  );
  const totalGatewayFeesAndVat = round2(
    reconciliations.reduce((sum, r) => sum + r.gatewayFee + r.feeVat, 0)
  );
  const openExceptionsCount = reconciliations.filter(
    (r) => r.status === 'unmatched' || r.status === 'fee_variance'
  ).length;
  const unsettledCount = payments.filter((p) => p.status === 'paid_unsettled').length;

  return {
    id: 'bank_reconciliation_report',
    filename: `madar-reconciliation-report-${snapshot.organization.id}.pdf`,
    title: 'تقرير المطابقة البنكية وتسويات بوابات الدفع',
    subtitle: 'مطابقة إيداعات الحسابات البنكية مع دفعات مدى، Apple Pay، تابي، وتمارا واحتساب رسوم البوابات.',
    ...baseMeta(snapshot),
    kpis: [
      { label: 'إجمالي الإيداعات البنكية', value: formatSar(totalBankCredits), tone: 'neutral' },
      { label: 'عمولات البوابات وضريبتها', value: formatSar(totalGatewayFeesAndVat), tone: 'neutral' },
      {
        label: 'دفعات بانتظار التسوية',
        value: `${unsettledCount} دفعات`,
        tone: unsettledCount > 0 ? 'amber' : 'emerald',
      },
      {
        label: 'استثناءات وفروقات مفتوحة',
        value: `${openExceptionsCount} حالات`,
        tone: openExceptionsCount > 0 ? 'red' : 'emerald',
      },
    ],
    sections: [
      {
        title: `سجل المطابقة البنكية والاستثناءات (${filtered.length})`,
        columns: [
          { header: 'المرجع والبنك', widthRatio: 0.2, align: 'right' },
          { header: 'الفاتورة / البوابة', widthRatio: 0.18, align: 'right' },
          { header: 'الإجمالي', widthRatio: 0.12, align: 'left' },
          { header: 'العمولة+ضريبة', widthRatio: 0.12, align: 'left' },
          { header: 'الصافي المتوقع', widthRatio: 0.12, align: 'left' },
          { header: 'المودع بالبنك', widthRatio: 0.15, align: 'left' },
          { header: 'الحالة', widthRatio: 0.11, align: 'center' },
        ],
        rows: filtered.map((rec) => {
          const bankTx = bankTransactions.find((b) => b.id === rec.bankTransactionId);
          const pay = rec.paymentId
            ? payments.find((p) => p.id === rec.paymentId)
            : undefined;
          const statusLabel =
            rec.status === 'matched'
              ? 'مطابق'
              : rec.status === 'resolved'
              ? 'تمت التسوية'
              : rec.status === 'fee_variance'
              ? 'فرق رسوم'
              : 'غير مطابق';

          return [
            `${bankTx?.bankName || 'بنك'} · ${bankTx?.reference || '—'}`,
            pay
              ? `${pay.invoiceNumber} (${getPaymentMethodLabel(pay.method)})`
              : 'بدون فاتورة مطابقة',
            formatSar(rec.grossAmount),
            formatSar(rec.gatewayFee + rec.feeVat),
            formatSar(rec.netExpected),
            formatAmountWithSarEquivalent(
              bankTx?.originalCreditAmount ?? rec.originalBankCredit,
              bankTx?.currency ?? rec.currency,
              rec.bankCredit
            ),
            statusLabel,
          ];
        }),
        emptyMessage: 'لا توجد سجلات مطابقة في هذا التصنيف.',
      },
    ],
    footerNote: 'تقرير التسويات والمطابقة البنكية — منصة مدار',
  };
}

export function buildAnalyticsPdfReport(snapshot: LedgerSnapshot): PdfReportSpec {
  const unitEconomics = computeUnitEconomics(
    snapshot.items,
    snapshot.invoices,
    snapshot.invoiceItems
  );
  const deadStock = identifyDeadStock(
    snapshot.items,
    snapshot.invoices,
    snapshot.invoiceItems
  );
  const financing = computeFinancingReadiness({
    invoices: snapshot.invoices,
    reconciliations: snapshot.reconciliations,
    kpis: snapshot.kpis,
  });

  return {
    id: 'analytics_financing_report',
    filename: `madar-financing-analytics-report-${snapshot.organization.id}.pdf`,
    title: 'تقرير الجاهزية التمويلية واقتصاديات الوحدة',
    subtitle: 'ملف موثق لجهات التمويل (#4) وتحليل هوامش الأصناف (#5) والمخزون الراكد (#8).',
    ...baseMeta(snapshot),
    kpis: [
      {
        label: 'المبيعات المدفوعة الموثقة',
        value: formatSar(financing.verifiedSalesSar),
        tone: 'emerald',
      },
      {
        label: 'الإيداعات البنكية المطابقة',
        value: formatSar(financing.bankDepositedSar),
        tone: 'neutral',
      },
      {
        label: 'نسبة التطابق البنكي',
        value: `${financing.reconciliationRatePct.toFixed(0)}%`,
        tone: financing.reconciliationRatePct >= 60 ? 'emerald' : 'amber',
      },
      {
        label: 'السقف التمويلي الشهري التقديري',
        value: formatSar(financing.eligibleMonthlyCapacitySar),
        tone: 'emerald',
      },
    ],
    highlights: financing.readinessChecklist.map((c) => ({
      label: c.label,
      value: `${c.passed ? 'مستوفى' : 'يحتاج استكمال'} — ${c.detail}`,
      tone: c.passed ? 'emerald' : 'amber',
    })),
    sections: [
      {
        title: '05. اقتصاديات الوحدة وأثر تغيّر التكلفة على الهوامش',
        columns: [
          { header: 'الصنف', widthRatio: 0.28, align: 'right' },
          { header: 'التكلفة الحالية', widthRatio: 0.14, align: 'left' },
          { header: 'تكلفة معلّقة', widthRatio: 0.14, align: 'left' },
          { header: 'سعر البيع', widthRatio: 0.14, align: 'left' },
          { header: 'الهامش الحالي', widthRatio: 0.12, align: 'center' },
          { header: 'التوصية', widthRatio: 0.18, align: 'right' },
        ],
        rows: unitEconomics.map((row) => [
          `${row.name} (${row.sku})`,
          formatSar(row.currentCost),
          row.pendingPurchaseCost ? formatSar(row.pendingPurchaseCost) : '—',
          formatSar(row.sellingPrice),
          `${row.grossMarginPct.toFixed(1)}%`,
          row.marginErosionAlert && row.suggestedSellingPrice
            ? `رفع البيع إلى ${formatSar(row.suggestedSellingPrice)}`
            : 'هامش سليم',
        ]),
      },
      {
        title: '08. المخزون بطيء الحركة ومقترحات التصفية',
        columns: [
          { header: 'الصنف', widthRatio: 0.3, align: 'right' },
          { header: 'الرصيد', widthRatio: 0.12, align: 'center' },
          { header: 'المبيعات', widthRatio: 0.12, align: 'center' },
          { header: 'رأس المال المجمّد', widthRatio: 0.18, align: 'left' },
          { header: 'الحد الترويجي المقترح', widthRatio: 0.18, align: 'left' },
          { header: 'السبب', widthRatio: 0.1, align: 'right' },
        ],
        rows: deadStock.map((c) => [
          `${c.name} (${c.sku})`,
          `${c.stockQty} ${c.unit}`,
          `${c.unitsSold}`,
          formatSar(c.tiedUpCapitalSar),
          formatSar(c.recommendedPromoFloor),
          c.unitsSold === 0 ? 'صفر مبيعات' : 'دوران بطيء',
        ]),
        emptyMessage: 'لا توجد أصناف راكدة حالياً؛ دوران المخزون متوازن.',
      },
    ],
    footerNote: 'تقرير الجاهزية التمويلية والتحليلات المتقدمة — منصة مدار',
  };
}

export function buildUnsettledPaymentsPdfReport(
  snapshot: LedgerSnapshot
): PdfReportSpec {
  const unsettled = snapshot.payments.filter(
    (p) => p.status === 'paid_unsettled'
  );
  const totalGross = round2(unsettled.reduce((s, p) => s + p.grossAmount, 0));
  const totalFees = round2(
    unsettled.reduce((s, p) => s + p.gatewayFee + p.feeVat, 0)
  );
  const totalNet = round2(unsettled.reduce((s, p) => s + p.netExpected, 0));

  return {
    id: 'unsettled_payments_report',
    filename: `madar-unsettled-payments-${snapshot.organization.id}.pdf`,
    title: 'تقرير المبالغ المحصّلة بانتظار التسوية البنكية',
    subtitle:
      'تفاصيل دفعات نقاط البيع وروابط السداد التي لم ينزل إيداعها في كشف الحساب البنكي بعد.',
    ...baseMeta(snapshot),
    kpis: [
      {
        label: 'عدد الدفعات المعلقة',
        value: `${unsettled.length} دفعات`,
        tone: unsettled.length > 0 ? 'amber' : 'emerald',
      },
      { label: 'الإجمالي المحصّل', value: formatSar(totalGross), tone: 'neutral' },
      { label: 'رسوم البوابات + الضريبة', value: formatSar(totalFees), tone: 'neutral' },
      { label: 'الصافي المتوقع إيداعه', value: formatSar(totalNet), tone: 'emerald' },
    ],
    sections: [
      {
        title: `تفاصيل الدفعات بانتظار التسوية (${unsettled.length})`,
        columns: [
          { header: 'رقم الفاتورة', widthRatio: 0.18, align: 'right', mono: true },
          { header: 'العميل', widthRatio: 0.24, align: 'right' },
          { header: 'وسيلة الدفع', widthRatio: 0.16, align: 'center' },
          { header: 'الإجمالي', widthRatio: 0.14, align: 'left' },
          { header: 'رسوم+ضريبة', widthRatio: 0.14, align: 'left' },
          { header: 'الصافي المتوقع', widthRatio: 0.14, align: 'left' },
        ],
        rows: unsettled.map((p) => [
          p.invoiceNumber,
          p.partyName,
          getPaymentMethodLabel(p.method),
          formatSar(p.grossAmount),
          formatSar(p.gatewayFee + p.feeVat),
          formatSar(p.netExpected),
        ]),
        emptyMessage: 'جميع الدفعات المحصّلة تمت تسويتها بالكامل.',
      },
    ],
    footerNote: 'تقرير متابعة التسويات المعلقة — منصة مدار',
  };
}

export function buildFinancingReadinessPdfReport(
  snapshot: LedgerSnapshot
): PdfReportSpec {
  const financing = computeFinancingReadiness({
    invoices: snapshot.invoices,
    reconciliations: snapshot.reconciliations,
    kpis: snapshot.kpis,
  });

  return {
    id: 'financing_readiness_report',
    filename: `madar-financing-readiness-${snapshot.organization.id}.pdf`,
    title: '04. تقرير الجاهزية التمويلية للمنشأة',
    subtitle:
      'ملخص موثق من المبيعات المحصّلة والإيداعات البنكية المطابقة لتقديمه لجهات التمويل.',
    ...baseMeta(snapshot),
    kpis: [
      {
        label: 'المبيعات المدفوعة الموثقة',
        value: formatSar(financing.verifiedSalesSar),
        tone: 'emerald',
      },
      {
        label: 'الإيداعات البنكية المطابقة',
        value: formatSar(financing.bankDepositedSar),
        tone: 'neutral',
      },
      {
        label: 'نسبة التطابق البنكي',
        value: `${financing.reconciliationRatePct.toFixed(0)}%`,
        tone: financing.reconciliationRatePct >= 60 ? 'emerald' : 'amber',
      },
      {
        label: 'السقف التمويلي الشهري التقديري',
        value: formatSar(financing.eligibleMonthlyCapacitySar),
        tone: 'emerald',
      },
    ],
    sections: [
      {
        title: 'ضوابط واشتراطات الجاهزية التمويلية',
        columns: [
          { header: 'المعيار', widthRatio: 0.28, align: 'right' },
          { header: 'الحالة', widthRatio: 0.18, align: 'center' },
          { header: 'التفاصيل والمؤشر', widthRatio: 0.54, align: 'right' },
        ],
        rows: financing.readinessChecklist.map((c) => [
          c.label,
          c.passed ? 'مستوفى' : 'يحتاج استكمال',
          c.detail,
        ]),
      },
    ],
    footerNote: 'ملف الجاهزية التمويلية الموثق — منصة مدار',
  };
}

export function buildUnitEconomicsPdfReport(
  snapshot: LedgerSnapshot
): PdfReportSpec {
  const unitEconomics = computeUnitEconomics(
    snapshot.items,
    snapshot.invoices,
    snapshot.invoiceItems
  );
  const alertsCount = unitEconomics.filter((r) => r.marginErosionAlert).length;
  const avgMargin =
    unitEconomics.length > 0
      ? round2(
          unitEconomics.reduce((s, r) => s + r.grossMarginPct, 0) /
            unitEconomics.length
        )
      : 0;
  const totalSoldUnits = unitEconomics.reduce((s, r) => s + r.unitsSold, 0);

  return {
    id: 'unit_economics_report',
    filename: `madar-unit-economics-${snapshot.organization.id}.pdf`,
    title: '05. تقرير اقتصاديات الوحدة وهوامش الأصناف',
    subtitle:
      'ربط تكاليف فواتير الشراء الحالية والمعلّقة بأسعار البيع لاكتشاف تآكل الهوامش مبكراً.',
    ...baseMeta(snapshot),
    kpis: [
      {
        label: 'عدد الأصناف المحللة',
        value: `${unitEconomics.length} أصناف`,
        tone: 'neutral',
      },
      {
        label: 'متوسط الهامش الإجمالي',
        value: `${avgMargin.toFixed(1)}%`,
        tone: avgMargin >= 25 ? 'emerald' : 'amber',
      },
      {
        label: 'إجمالي الوحدات المباعة',
        value: `${totalSoldUnits} وحدة`,
        tone: 'neutral',
      },
      {
        label: 'أصناف تحتاج تعديل سعر',
        value: `${alertsCount} أصناف`,
        tone: alertsCount > 0 ? 'red' : 'emerald',
      },
    ],
    sections: [
      {
        title: 'جدول هوامش الأصناف وأثر تغيّر التكلفة',
        columns: [
          { header: 'الصنف', widthRatio: 0.25, align: 'right' },
          { header: 'التكلفة الحالية', widthRatio: 0.12, align: 'left' },
          { header: 'تكلفة معلّقة', widthRatio: 0.12, align: 'left' },
          { header: 'سعر البيع', widthRatio: 0.12, align: 'left' },
          { header: 'الهامش الحالي', widthRatio: 0.11, align: 'center' },
          { header: 'بعد الزيادة', widthRatio: 0.11, align: 'center' },
          { header: 'التوصية', widthRatio: 0.17, align: 'right' },
        ],
        rows: unitEconomics.map((row) => [
          `${row.name} (${row.sku})`,
          formatSar(row.currentCost),
          row.pendingPurchaseCost ? formatSar(row.pendingPurchaseCost) : '—',
          formatSar(row.sellingPrice),
          `${row.grossMarginPct.toFixed(1)}%`,
          typeof row.erodedMarginPct === 'number'
            ? `${row.erodedMarginPct.toFixed(1)}%`
            : 'مستقر',
          row.marginErosionAlert && row.suggestedSellingPrice
            ? `رفع البيع إلى ${formatSar(row.suggestedSellingPrice)}`
            : 'هامش سليم',
        ]),
        emptyMessage: 'لا توجد أصناف مسجلة في الكتالوج.',
      },
    ],
    footerNote: 'تقرير اقتصاديات الوحدة وتسعير الأصناف — منصة مدار',
  };
}

export function buildDeadStockPdfReport(
  snapshot: LedgerSnapshot
): PdfReportSpec {
  const deadStock = identifyDeadStock(
    snapshot.items,
    snapshot.invoices,
    snapshot.invoiceItems
  );
  const totalTiedCapital = round2(
    deadStock.reduce((s, c) => s + c.tiedUpCapitalSar, 0)
  );
  const totalUnits = deadStock.reduce((s, c) => s + c.stockQty, 0);

  return {
    id: 'dead_stock_report',
    filename: `madar-dead-stock-${snapshot.organization.id}.pdf`,
    title: '08. تقرير المخزون بطيء الحركة ومقترحات التصفية',
    subtitle:
      'رصد الأصناف ذات الدوران البطيء ورأس المال المجمّد مع الحد السعري المقترح للعروض الترويجية.',
    ...baseMeta(snapshot),
    kpis: [
      {
        label: 'أصناف بطيئة الحركة',
        value: `${deadStock.length} أصناف`,
        tone: deadStock.length > 0 ? 'amber' : 'emerald',
      },
      {
        label: 'رأس المال المجمّد',
        value: formatSar(totalTiedCapital),
        tone: totalTiedCapital > 0 ? 'amber' : 'emerald',
      },
      {
        label: 'إجمالي الرصيد الراكد',
        value: `${totalUnits} وحدة`,
        tone: 'neutral',
      },
    ],
    sections: [
      {
        title: 'تفاصيل الأصناف المقترحة للتنشيط والتصفية',
        columns: [
          { header: 'الصنف', widthRatio: 0.28, align: 'right' },
          { header: 'الرصيد', widthRatio: 0.12, align: 'center' },
          { header: 'المبيعات', widthRatio: 0.1, align: 'center' },
          { header: 'رأس المال المجمّد', widthRatio: 0.16, align: 'left' },
          { header: 'الحد الترويجي', widthRatio: 0.14, align: 'left' },
          { header: 'التشخيص', widthRatio: 0.2, align: 'right' },
        ],
        rows: deadStock.map((c) => [
          `${c.name} (${c.sku})`,
          `${c.stockQty} ${c.unit}`,
          `${c.unitsSold}`,
          formatSar(c.tiedUpCapitalSar),
          formatSar(c.recommendedPromoFloor),
          c.reason,
        ]),
        emptyMessage: 'لا توجد أصناف راكدة حالياً؛ دوران المخزون متوازن.',
      },
    ],
    footerNote: 'تقرير تحليل المخزون بطيء الحركة — منصة مدار',
  };
}

export function buildCatalogGuardrailsPdfReport(
  snapshot: LedgerSnapshot
): PdfReportSpec {
  const { items, organization } = snapshot;
  const totalInventoryCostValue = round2(
    items.reduce((s, item) => s + item.stockQty * item.lastPurchaseCost, 0)
  );
  const totalStockUnits = items.reduce((s, item) => s + item.stockQty, 0);

  return {
    id: 'catalog_guardrails_report',
    filename: `madar-catalog-guardrails-${organization.id}.pdf`,
    title: 'تقرير ضوابط التسعير وحدود أسعار الأصناف',
    subtitle: `الكتالوج الموحد والحد الأدنى الفعلي لوكيل المبيعات مع سقف خصم عام (${organization.maxDiscountPct}%).`,
    ...baseMeta(snapshot),
    kpis: [
      {
        label: 'عدد الأصناف المعتمدة',
        value: `${items.length} أصناف`,
        tone: 'neutral',
      },
      {
        label: 'سقف الخصم العام',
        value: `${organization.maxDiscountPct}%`,
        tone: 'emerald',
      },
      {
        label: 'إجمالي وحدات المخزون',
        value: `${totalStockUnits} وحدة`,
        tone: 'neutral',
      },
      {
        label: 'قيمة المخزون بالتكلفة',
        value: formatSar(totalInventoryCostValue),
        tone: 'emerald',
      },
    ],
    sections: [
      {
        title: 'جدول حدود أسعار الأصناف والكتالوج الموحد',
        columns: [
          { header: 'SKU · الصنف', widthRatio: 0.28, align: 'right' },
          { header: 'سعر البيع', widthRatio: 0.14, align: 'left' },
          { header: 'الحد الأدنى للصنف', widthRatio: 0.15, align: 'left' },
          { header: 'الحد الفعلي للوكيل', widthRatio: 0.16, align: 'left' },
          { header: 'آخر تكلفة شراء', widthRatio: 0.15, align: 'left' },
          { header: 'المخزون', widthRatio: 0.12, align: 'center' },
        ],
        rows: items.map((item) => {
          const strictFloor = computeStrictMinUnitPrice(
            item,
            organization.maxDiscountPct
          );
          return [
            `${item.name} (${item.sku})`,
            formatSar(item.sellingPrice),
            formatSar(item.minAllowedPrice),
            formatSar(strictFloor),
            formatSar(item.lastPurchaseCost),
            `${item.stockQty} ${item.unit}`,
          ];
        }),
        emptyMessage: 'لا توجد أصناف مسجلة في الكتالوج.',
      },
    ],
    footerNote: 'جدول ضوابط التسعير الموحدة — منصة مدار',
  };
}

export function buildCashFlowForecastPdfReport(
  snapshot: LedgerSnapshot,
  forecast: CashFlowForecastResult
): PdfReportSpec {
  const { assumptions, baseline, months } = forecast;

  return {
    id: 'cash_flow_forecast_report',
    filename: `madar-cashflow-forecast-${snapshot.organization.id}.pdf`,
    title: 'تقرير محاكاة التنبؤات والتدفقات النقدية المستقبلية',
    subtitle: `أفق المحاكاة: ${assumptions.horizonMonths} أشهر · نمو المبيعات ${assumptions.monthlySalesGrowthPct}% · نمو المصروفات ${assumptions.monthlyExpenseGrowthPct}% · نسبة التحصيل ${assumptions.receivablesCollectionPct}%`,
    ...baseMeta(snapshot),
    kpis: [
      {
        label: 'إجمالي التدفقات الداخلة',
        value: formatSar(forecast.totalProjectedInflowsSar),
        sublabel: `أساس المبيعات الشهري ${formatSar(baseline.estimatedMonthlySalesSar)}`,
        tone: 'emerald',
      },
      {
        label: 'إجمالي التدفقات الخارجة',
        value: formatSar(forecast.totalProjectedOutflowsSar),
        sublabel: `أساس المشتريات ${formatSar(baseline.estimatedMonthlyPurchasesSar)}`,
        tone: 'neutral',
      },
      {
        label: 'صافي التدفق المتوقع',
        value: formatSar(forecast.netPeriodCashFlowSar),
        tone: forecast.netPeriodCashFlowSar >= 0 ? 'emerald' : 'red',
      },
      {
        label: 'الرصيد النقدي بنهاية الفترة',
        value: formatSar(forecast.endingCashBalanceSar),
        sublabel: `أدنى رصيد: ${formatSar(forecast.lowestCashBalanceSar)}`,
        tone: forecast.endingCashBalanceSar >= 0 ? 'emerald' : 'red',
      },
    ],
    highlights: [
      {
        label: 'الرصيد النقدي الافتتاحي',
        value: formatSar(assumptions.openingCashSar),
        tone: 'neutral',
      },
      {
        label: 'الذمم المستحقة (الشهر 1)',
        value: formatSar(baseline.pendingReceivablesSar),
        tone: baseline.pendingReceivablesSar > 0 ? 'amber' : 'neutral',
      },
      {
        label: 'المصاريف الثابتة الشهرية',
        value: formatSar(assumptions.monthlyFixedOpexSar),
        tone: 'neutral',
      },
    ],
    sections: [
      {
        title: `تقدير التدفقات النقدية الشهرية (${months.length} أشهر)`,
        columns: [
          { header: 'الشهر', widthRatio: 0.16, align: 'right' },
          { header: 'المبيعات المحصّلة', widthRatio: 0.15, align: 'left' },
          { header: 'تحصيل الذمم', widthRatio: 0.13, align: 'left' },
          { header: 'المشتريات والرسوم', widthRatio: 0.16, align: 'left' },
          { header: 'مصاريف ثابتة', widthRatio: 0.13, align: 'left' },
          { header: 'صافي التدفق', widthRatio: 0.14, align: 'left' },
          { header: 'الرصيد الختامي', widthRatio: 0.13, align: 'left' },
        ],
        rows: months.map((m) => [
          m.monthLabelAr,
          formatSar(m.projectedSalesInflowSar),
          formatSar(m.receivablesCollectedSar),
          formatSar(round2(m.projectedPurchasesOutflowSar + m.gatewayFeesOutflowSar)),
          formatSar(m.fixedOpexOutflowSar),
          formatSar(m.netCashFlowSar),
          formatSar(m.endingCashBalanceSar),
        ]),
        emptyMessage: 'لا توجد أشهر محاكاة متاحة.',
      },
    ],
    footerNote:
      'تقرير محاكاة التدفقات النقدية بناءً على سجل الفواتير والمصروفات الفعلي — منصة مدار',
  };
}

export function buildYoYComparisonPdfReport(
  snapshot: LedgerSnapshot,
  comparison: YoYComparisonResult
): PdfReportSpec {
  const { currentMonthSummary, periodSummary, monthlySeries } = comparison;
  const formatPct = (pct: number | null) =>
    pct === null ? '—' : `${pct > 0 ? '+' : ''}${pct.toFixed(1)}%`;

  return {
    id: 'yoy_financial_comparison_report',
    filename: `madar-yoy-comparison-${snapshot.organization.id}.pdf`,
    title: 'تقرير المقارنة السنوية للأداء المالي (Year-over-Year)',
    subtitle: `مقارنة ${comparison.referenceMonthLabelAr} مع ${comparison.previousYearMonthLabelAr} واتجاه ${periodSummary.monthsCount} أشهر مقارنة بالعام السابق`,
    ...baseMeta(snapshot),
    kpis: [
      {
        label: `مبيعات ${comparison.referenceMonthLabelAr}`,
        value: formatSar(currentMonthSummary.sales.currentSar),
        sublabel: `العام السابق: ${formatSar(currentMonthSummary.sales.previousYearSar)} (${formatPct(currentMonthSummary.sales.growthPct)})`,
        tone:
          (currentMonthSummary.sales.growthPct ?? 0) >= 0 ? 'emerald' : 'red',
      },
      {
        label: `المصروفات والمشتريات`,
        value: formatSar(currentMonthSummary.expenses.currentSar),
        sublabel: `العام السابق: ${formatSar(currentMonthSummary.expenses.previousYearSar)} (${formatPct(currentMonthSummary.expenses.growthPct)})`,
        tone: 'neutral',
      },
      {
        label: `صافي الربح التشغيلي`,
        value: formatSar(currentMonthSummary.netProfit.currentSar),
        sublabel: `العام السابق: ${formatSar(currentMonthSummary.netProfit.previousYearSar)} (${formatPct(currentMonthSummary.netProfit.growthPct)})`,
        tone: currentMonthSummary.netProfit.currentSar >= 0 ? 'emerald' : 'red',
      },
      {
        label: `هامش الربح الصافي`,
        value: `${currentMonthSummary.currentMarginPct.toFixed(1)}%`,
        sublabel: `العام السابق: ${currentMonthSummary.previousMarginPct.toFixed(1)}% (${currentMonthSummary.marginDeltaPctPoints > 0 ? '+' : ''}${currentMonthSummary.marginDeltaPctPoints.toFixed(1)} نقطة)`,
        tone: currentMonthSummary.marginDeltaPctPoints >= 0 ? 'emerald' : 'amber',
      },
    ],
    highlights: [
      {
        label: `إجمالي مبيعات الفترة (${periodSummary.monthsCount} أشهر)`,
        value: `${formatSar(periodSummary.totalCurrentSalesSar)} مقابل ${formatSar(periodSummary.totalPreviousSalesSar)} (${formatPct(periodSummary.salesGrowthPct)})`,
        tone: (periodSummary.salesGrowthPct ?? 0) >= 0 ? 'emerald' : 'amber',
      },
      {
        label: `إجمالي صافي الربح (${periodSummary.monthsCount} أشهر)`,
        value: `${formatSar(periodSummary.totalCurrentNetProfitSar)} مقابل ${formatSar(periodSummary.totalPreviousNetProfitSar)} (${formatPct(periodSummary.profitGrowthPct)})`,
        tone: (periodSummary.profitGrowthPct ?? 0) >= 0 ? 'emerald' : 'red',
      },
    ],
    sections: [
      {
        title: `المقارنة الشهرية المفصلة (${periodSummary.monthsCount} أشهر مقابل العام السابق)`,
        columns: [
          { header: 'الشهر', widthRatio: 0.14, align: 'right' },
          { header: 'مبيعات الحالي', widthRatio: 0.14, align: 'left' },
          { header: 'مبيعات السابق', widthRatio: 0.14, align: 'left' },
          { header: 'نمو المبيعات', widthRatio: 0.11, align: 'center' },
          { header: 'مصروفات الحالي', widthRatio: 0.14, align: 'left' },
          { header: 'مصروفات السابق', widthRatio: 0.14, align: 'left' },
          { header: 'صافي الربح (حالي/سابق)', widthRatio: 0.19, align: 'center' },
        ],
        rows: monthlySeries.map((pt) => [
          pt.monthLabelAr,
          formatSar(pt.currentSalesSar),
          formatSar(pt.previousSalesSar),
          formatPct(pt.salesGrowthPct),
          formatSar(pt.currentExpensesSar),
          formatSar(pt.previousExpensesSar),
          `${formatSar(pt.currentNetProfitSar)} / ${formatSar(pt.previousNetProfitSar)}`,
        ]),
        emptyMessage: 'لا توجد بيانات شهرية متاحة للمقارنة.',
      },
    ],
    footerNote:
      'تقرير مقارنة الأداء المالي بالعام السابق (Year-over-Year) — منصة مدار',
  };
}

export function buildExpenseBudgetPdfReport(
  snapshot: LedgerSnapshot,
  summary: ExpenseBudgetBurnSummary,
  momComparison?: ExpenseBudgetMoMComparison
): PdfReportSpec {
  const mom =
    momComparison ||
    computeExpenseBudgetMoMComparison({
      org: snapshot.organization,
      invoices: snapshot.invoices,
      invoiceItems: snapshot.invoiceItems,
      payments: snapshot.payments,
      monthKey: summary.monthKey,
    });

  const statusLabel = (status: ExpenseBudgetBurnSummary['overallStatus']) => {
    if (status === 'exceeded') return 'تجاوز السقف';
    if (status === 'warning') return 'اقتراب من السقف';
    if (status === 'unbudgeted') return 'غير مدرج بميزانية';
    return 'ضمن المسار الآمن';
  };

  const sourceLabel = (sourceType: string) => {
    if (sourceType === 'gateway_fees') return 'عمولات الدفع';
    if (sourceType === 'operating') return 'مصاريف تشغيلية';
    return 'مشتريات وأصناف';
  };

  const formatSignedDelta = (val: number) =>
    val > 0
      ? `+${formatSar(val)}`
      : val < 0
      ? `-${formatSar(Math.abs(val))}`
      : formatSar(0);

  return {
    id: 'expense_budget_burn_report',
    filename: `madar-budget-burn-${snapshot.organization.id}-${summary.monthKey}.pdf`,
    title: 'تقرير سقوف الميزانية الشهرية ومقارنة الأداء مع الشهر السابق',
    subtitle: `الفترة: ${summary.monthLabelAr} (${summary.monthKey}) مقارنة بـ ${mom.previousMonthLabelAr} (${mom.previousMonthKey}) · التقدم الزمني: ${summary.elapsedDays} من ${summary.totalDaysInMonth} يوماً`,
    ...baseMeta(snapshot),
    kpis: [
      {
        label: 'إجمالي الميزانية الشهرية',
        value: formatSar(summary.totalMonthlyBudgetSar),
        tone: 'neutral',
      },
      {
        label: 'المصروفات الفعلية المسجلة',
        value: formatSar(summary.totalActualExpensesSar),
        sublabel: `مقابل ${formatSar(mom.previousTotalActualSar)} الشهر السابق`,
        tone:
          summary.overallStatus === 'exceeded'
            ? 'red'
            : summary.overallStatus === 'warning'
            ? 'amber'
            : 'emerald',
      },
      {
        label: 'مؤشر الاستهلاك الإجمالي',
        value: `${summary.overallBurnRatePct.toFixed(1)}%`,
        sublabel: `الشهر السابق: ${mom.previousBurnRatePct.toFixed(1)}%`,
        tone:
          summary.overallStatus === 'exceeded'
            ? 'red'
            : summary.overallStatus === 'warning'
            ? 'amber'
            : 'emerald',
      },
      {
        label: 'التغير الشهري (MoM)',
        value: formatSignedDelta(mom.totalDeltaSar),
        sublabel:
          mom.totalDeltaPct !== null
            ? `${mom.totalDeltaPct > 0 ? '+' : ''}${mom.totalDeltaPct.toFixed(1)}% عن ${mom.previousMonthLabelAr}`
            : 'أول شهر مسجل',
        tone: mom.totalDeltaSar <= 0 ? 'emerald' : 'red',
      },
    ],
    highlights: [
      {
        label: 'بنود متجاوزة للسقف',
        value: `${summary.exceededCount} بنود (السابق: ${mom.previousExceededCount})`,
        tone: summary.exceededCount > 0 ? 'red' : 'emerald',
      },
      {
        label: 'بنود انخفض فيها الإنفاق',
        value: `${mom.improvedCategoriesCount} بنود`,
        tone: 'emerald',
      },
      {
        label: 'بنود ارتفع فيها الإنفاق',
        value: `${mom.worsenedCategoriesCount} بنود`,
        tone: mom.worsenedCategoriesCount > 0 ? 'amber' : 'neutral',
      },
    ],
    sections: [
      {
        title: 'تفاصيل استهلاك الميزانية حسب بند المصروفات',
        columns: [
          { header: 'بند المصروفات', widthRatio: 0.25, align: 'right' },
          { header: 'التصنيف', widthRatio: 0.14, align: 'center' },
          { header: 'السقف الشهري', widthRatio: 0.14, align: 'left' },
          { header: 'المصروف الفعلي', widthRatio: 0.15, align: 'left' },
          { header: 'المتبقي / التجاوز', widthRatio: 0.14, align: 'left' },
          { header: 'الاستهلاك %', widthRatio: 0.09, align: 'center' },
          { header: 'الحالة', widthRatio: 0.09, align: 'center' },
        ],
        rows: summary.items.map((item) => [
          item.name,
          sourceLabel(item.sourceType),
          item.monthlyLimitSar > 0 ? formatSar(item.monthlyLimitSar) : '—',
          formatSar(item.actualSpentSar),
          item.remainingSar >= 0
            ? formatSar(item.remainingSar)
            : `-${formatSar(Math.abs(item.remainingSar))}`,
          `${item.burnRatePct.toFixed(1)}%`,
          statusLabel(item.status),
        ]),
        emptyMessage: 'لا توجد بنود ميزانية مسجلة لهذه المنشأة.',
      },
      {
        title: `مقارنة أداء الميزانية مع الشهر السابق (${mom.previousMonthLabelAr})`,
        columns: [
          { header: 'بند المصروفات', widthRatio: 0.25, align: 'right' },
          { header: 'السقف الشهري', widthRatio: 0.15, align: 'center' },
          { header: 'الشهر السابق', widthRatio: 0.16, align: 'center' },
          { header: 'الشهر الحالي', widthRatio: 0.16, align: 'center' },
          { header: 'التغير الشهري', widthRatio: 0.15, align: 'center' },
          { header: 'الاتجاه', widthRatio: 0.13, align: 'center' },
        ],
        rows: mom.categories.map((cat) => [
          cat.name,
          cat.monthlyLimitSar > 0 ? formatSar(cat.monthlyLimitSar) : '—',
          formatSar(cat.previousActualSar),
          formatSar(cat.currentActualSar),
          cat.deltaPct !== null
            ? `${formatSignedDelta(cat.deltaSar)} (${cat.deltaPct > 0 ? '+' : ''}${cat.deltaPct.toFixed(1)}%)`
            : formatSignedDelta(cat.deltaSar),
          cat.trend === 'decreased'
            ? 'تحسن / انخفاض'
            : cat.trend === 'new_spend'
            ? 'صرف جديد'
            : cat.trend === 'increased'
            ? 'ارتفاع صرف'
            : 'ثابت',
        ]),
        emptyMessage: 'لا توجد بيانات كافية للمقارنة مع الشهر السابق.',
      },
    ],
    footerNote:
      'تقرير متابعة سقوف الميزانية الشهرية ومقارنة الشهر السابق — منصة مدار',
  };
}

export function buildSuppliersPdfReport(snapshot: LedgerSnapshot): PdfReportSpec {
  const suppliers = computeSuppliersDirectoryStats({
    parties: snapshot.parties,
    invoices: snapshot.invoices,
  });

  const totalPurchasesSar = round2(
    suppliers.reduce((sum, s) => sum + s.totalPurchasesSar, 0)
  );
  const totalApprovedSar = round2(
    suppliers.reduce((sum, s) => sum + s.approvedPurchasesSar, 0)
  );
  const totalPendingSar = round2(
    suppliers.reduce((sum, s) => sum + s.pendingPurchasesSar, 0)
  );
  const totalDisputedSar = round2(
    suppliers.reduce((sum, s) => sum + s.disputedPurchasesSar, 0)
  );
  const totalUnsettledOrBlockedSar = round2(totalPendingSar + totalDisputedSar);
  const totalInvoicesCount = suppliers.reduce(
    (sum, s) => sum + s.invoiceCount,
    0
  );
  const suppliersWithVariance = suppliers.filter(
    (s) => s.complianceStatus === 'price_variance'
  ).length;
  const settledOrApprovedSuppliers = suppliers.filter(
    (s) => s.invoiceCount > 0 && s.pendingCount === 0 && s.disputedCount === 0
  ).length;
  const topSupplier = suppliers[0];
  const latestInvoiceDate =
    suppliers
      .map((s) => s.lastInvoiceDate)
      .filter((d) => d && d !== '—')
      .sort()
      .reverse()[0] || nowDateLabel();

  const resolveSupplierPaymentStatus = (
    sup: (typeof suppliers)[number]
  ): string => {
    if (sup.invoiceCount === 0) return 'لا توجد فواتير';
    const paidCount = sup.invoices.filter((i) => i.status === 'paid').length;
    const awaitingPaymentCount = sup.invoices.filter(
      (i) => i.status === 'awaiting_payment'
    ).length;

    if (paidCount === sup.invoiceCount) {
      return 'مسدد بالكامل';
    }
    if (sup.disputedCount > 0 && sup.approvedCount === 0 && sup.pendingCount === 0) {
      return 'موقوف (متنازع عليه)';
    }
    if (sup.disputedCount > 0) {
      return 'سداد جزئي / اعتراض';
    }
    if (sup.pendingCount === 0 && sup.approvedCount > 0) {
      return paidCount > 0 ? 'سداد جزئي ومعتمد' : 'معتمد للسداد';
    }
    if (sup.approvedCount > 0 && sup.pendingCount > 0) {
      return 'سداد جزئي (مراجعة)';
    }
    if (awaitingPaymentCount === sup.invoiceCount) {
      return 'بانتظار السداد';
    }
    return 'بانتظار الاعتماد';
  };

  const approvedRatioPct =
    totalPurchasesSar > 0
      ? ((totalApprovedSar / totalPurchasesSar) * 100).toFixed(0)
      : '0';

  const allSupplierInvoices = suppliers.flatMap((sup) =>
    sup.invoices.map((inv) => ({
      supplierName: sup.name,
      invoice: inv,
    }))
  );

  return {
    id: 'suppliers_comprehensive_report',
    filename: `madar-suppliers-report-${snapshot.organization.id}.pdf`,
    title: 'التقرير الشامل للموردين والمشتريات وحالة السداد',
    subtitle: `ملخص تعاملات ${suppliers.length} موردين وإجمالي ${totalInvoicesCount} فاتورة مشتريات نشطة مع تفصيل المعتمد والمعلّق وحالة السداد.`,
    ...baseMeta(snapshot),
    kpis: [
      {
        label: 'إجمالي الموردين النشطين',
        value: `${suppliers.length} موردين`,
        sublabel: `${settledOrApprovedSuppliers} مكتمل الاعتماد والسداد`,
        tone: 'neutral',
      },
      {
        label: 'إجمالي المشتريات',
        value: formatSar(totalPurchasesSar),
        sublabel: `${totalInvoicesCount} فاتورة مشتريات مرتبطة`,
        tone: 'neutral',
      },
      {
        label: 'المعتمد / المسدد',
        value: formatSar(totalApprovedSar),
        sublabel: `${approvedRatioPct}% من إجمالي المشتريات`,
        tone: 'emerald',
      },
      {
        label: 'المعلّق / الموقوف للسداد',
        value: formatSar(totalUnsettledOrBlockedSar),
        sublabel:
          totalDisputedSar > 0
            ? `يشمل ${formatSar(totalDisputedSar)} متنازع عليها`
            : 'فواتير بانتظار المراجعة أو السداد',
        tone: totalUnsettledOrBlockedSar > 0 ? 'amber' : 'emerald',
      },
    ],
    highlights: [
      {
        label: 'أعلى مورد استهلاكاً للميزانية',
        value: topSupplier
          ? `${topSupplier.name} (${formatSar(topSupplier.totalPurchasesSar)})`
          : '—',
        tone: 'neutral',
      },
      {
        label: 'موردون بتنبيهات أسعار / اعتراض',
        value: `${suppliersWithVariance} موردين`,
        tone: suppliersWithVariance > 0 ? 'red' : 'emerald',
      },
      {
        label: 'أحدث فاتورة مشتريات مسجلة',
        value: latestInvoiceDate,
        tone: 'neutral',
      },
    ],
    sections: [
      {
        title: 'ملخص الموردين وإجمالي المشتريات وحالة السداد',
        subtitle:
          'يعرض هذا الجدول إجمالي مشتريات كل مورد والحصة المعتمدة أو المسددة مقابل المبالغ المعلّقة أو الموقوفة.',
        columns: [
          { header: 'المورد', widthRatio: 0.24, align: 'right' },
          { header: 'الفواتير', widthRatio: 0.09, align: 'center' },
          { header: 'إجمالي المشتريات', widthRatio: 0.17, align: 'center' },
          { header: 'المعتمد / المسدد', widthRatio: 0.17, align: 'center' },
          { header: 'المعلّق / الموقوف', widthRatio: 0.15, align: 'center' },
          { header: 'حالة السداد', widthRatio: 0.18, align: 'center' },
        ],
        rows: suppliers.map((sup) => {
          const unsettledOrDisputed = round2(
            sup.pendingPurchasesSar + sup.disputedPurchasesSar
          );
          return [
            sup.vatNumber ? `${sup.name} (${sup.vatNumber})` : sup.name,
            `${sup.invoiceCount}`,
            formatSar(sup.totalPurchasesSar),
            formatSar(sup.approvedPurchasesSar),
            formatSar(unsettledOrDisputed),
            resolveSupplierPaymentStatus(sup),
          ];
        }),
        emptyMessage: 'لا يوجد موردون مسجلون لهذه المنشأة.',
      },
      {
        title: 'سجل فواتير المشتريات التفصيلي حسب المورد',
        subtitle:
          'تفصيل جميع الفواتير المرتبطة بالموردين مع القناة وتاريخ الإصدار وحالة الاعتماد والسداد.',
        columns: [
          { header: 'رقم الفاتورة', widthRatio: 0.16, align: 'right', mono: true },
          { header: 'المورد', widthRatio: 0.25, align: 'right' },
          { header: 'التاريخ', widthRatio: 0.13, align: 'center', mono: true },
          { header: 'القناة', widthRatio: 0.14, align: 'center' },
          { header: 'الإجمالي', widthRatio: 0.16, align: 'center' },
          { header: 'حالة السداد', widthRatio: 0.16, align: 'center' },
        ],
        rows: allSupplierInvoices.map(({ supplierName, invoice }) => [
          invoice.invoiceNumber,
          supplierName,
          formatShortDate(invoice.issueDate),
          getInvoiceSourceLabel(invoice.source),
          formatAmountWithSarEquivalent(
            invoice.originalTotalAmount,
            invoice.currency,
            invoice.totalAmount ?? invoice.subtotal
          ),
          getInvoiceStatusLabel(invoice.status),
        ]),
        emptyMessage: 'لا توجد فواتير مشتريات مرتبطة بالموردين حالياً.',
      },
    ],
    footerNote:
      'التقرير الشامل للموردين وإجمالي المشتريات وحالة السداد — منصة مدار',
  };
}

export function buildQuarterlyBudgetPdfReport(
  snapshot: LedgerSnapshot,
  qoq: ExpenseBudgetQoQComparison
): PdfReportSpec {
  const formatSignedDelta = (val: number): string => {
    const absText = formatSar(Math.abs(val));
    if (val > 0.005) return `+${absText}`;
    if (val < -0.005) return `-${absText}`;
    return absText;
  };

  return {
    id: 'quarterly_budget_qoq_report',
    filename: `madar-budget-qoq-${snapshot.organization.id}-${qoq.currentQuarterKey}.pdf`,
    title: `مقارنة أداء الميزانية ربع السنوية (${qoq.currentQuarterLabelAr} مقابل ${qoq.previousQuarterLabelAr})`,
    subtitle:
      'مقارنة ربع سنوية شاملة للإنفاق الفعلي، معدل استهلاك السقف الربع سنوي، والانحراف حسب كل بند مصروفات والشهر.',
    ...baseMeta(snapshot),
    kpis: [
      {
        label: `المصروف الفعلي (${qoq.currentQuarterLabelAr})`,
        value: formatSar(qoq.currentTotalActualSar),
        sublabel: `السقف الربع سنوي: ${formatSar(qoq.totalQuarterlyBudgetSar)}`,
        tone:
          qoq.currentBurnRatePct >= 100
            ? 'red'
            : qoq.currentBurnRatePct >= 90
            ? 'amber'
            : 'emerald',
      },
      {
        label: `المصروف الفعلي (${qoq.previousQuarterLabelAr})`,
        value: formatSar(qoq.previousTotalActualSar),
        sublabel: `استهلاك الربع السابق: ${qoq.previousBurnRatePct.toFixed(1)}%`,
        tone: 'neutral',
      },
      {
        label: 'التغير الربع سنوي (QoQ)',
        value: formatSignedDelta(qoq.totalDeltaSar),
        sublabel:
          qoq.totalDeltaPct !== null
            ? `${qoq.totalDeltaPct > 0 ? '+' : ''}${qoq.totalDeltaPct.toFixed(1)}% عن ${qoq.previousQuarterLabelAr}`
            : 'لا توجد مصروفات في الربع السابق',
        tone: qoq.totalDeltaSar <= 0 ? 'emerald' : 'red',
      },
      {
        label: 'تغير استهلاك السقف الربع سنوي',
        value: `${qoq.burnRateDeltaPctPts > 0 ? '+' : ''}${qoq.burnRateDeltaPctPts.toFixed(1)}% نقطة`,
        sublabel: `الحالي ${qoq.currentBurnRatePct.toFixed(1)}% مقابل ${qoq.previousBurnRatePct.toFixed(1)}%`,
        tone: qoq.burnRateDeltaPctPts <= 0 ? 'emerald' : 'red',
      },
    ],
    highlights: [
      {
        label: 'بنود متجاوزة للسقف الربع سنوي',
        value: `${qoq.currentExceededCount} بنود (السابق: ${qoq.previousExceededCount})`,
        tone: qoq.currentExceededCount > 0 ? 'red' : 'emerald',
      },
      {
        label: 'بنود انخفض فيها الإنفاق',
        value: `${qoq.improvedCategoriesCount} بنود`,
        tone: 'emerald',
      },
      {
        label: 'الفرق في هامش الميزانية المتاح',
        value: formatSignedDelta(qoq.headroomDeltaSar),
        tone: qoq.headroomDeltaSar >= 0 ? 'emerald' : 'amber',
      },
    ],
    sections: [
      {
        title: `مقارنة البنود الربع سنوية (${qoq.currentQuarterLabelAr} مقابل ${qoq.previousQuarterLabelAr})`,
        columns: [
          { header: 'بند المصروفات', widthRatio: 0.25, align: 'right' },
          { header: 'السقف الربع سنوي', widthRatio: 0.15, align: 'center' },
          { header: qoq.previousQuarterLabelAr, widthRatio: 0.15, align: 'center' },
          { header: qoq.currentQuarterLabelAr, widthRatio: 0.15, align: 'center' },
          { header: 'التغير (QoQ)', widthRatio: 0.17, align: 'center' },
          { header: 'الاتجاه', widthRatio: 0.13, align: 'center' },
        ],
        rows: qoq.categories.map((cat) => [
          cat.name,
          cat.quarterlyLimitSar > 0 ? formatSar(cat.quarterlyLimitSar) : '—',
          formatSar(cat.previousActualSar),
          formatSar(cat.currentActualSar),
          cat.deltaPct !== null
            ? `${formatSignedDelta(cat.deltaSar)} (${cat.deltaPct > 0 ? '+' : ''}${cat.deltaPct.toFixed(1)}%)`
            : formatSignedDelta(cat.deltaSar),
          cat.trend === 'decreased'
            ? 'تحسن / انخفاض'
            : cat.trend === 'new_spend'
            ? 'صرف جديد'
            : cat.trend === 'increased'
            ? 'ارتفاع صرف'
            : 'ثابت',
        ]),
        emptyMessage: 'لا توجد بنود ميزانية للمقارنة الربع سنوية.',
      },
      {
        title: 'الإيقاع الشهري داخل الربع (3 أشهر)',
        columns: [
          { header: 'ترتيب الشهر', widthRatio: 0.18, align: 'right' },
          { header: 'شهر الربع السابق', widthRatio: 0.22, align: 'center' },
          { header: 'مصروف السابق', widthRatio: 0.2, align: 'center' },
          { header: 'شهر الربع الحالي', widthRatio: 0.2, align: 'center' },
          { header: 'مصروف الحالي', widthRatio: 0.2, align: 'center' },
        ],
        rows: qoq.monthlyBreakdown.map((m) => [
          m.offsetLabelAr,
          m.previousMonthLabelAr,
          formatSar(m.previousActualSar),
          m.currentMonthLabelAr,
          formatSar(m.currentActualSar),
        ]),
        emptyMessage: 'لا تتوفر بيانات شهرية داخل الربع المحدد.',
      },
    ],
    footerNote:
      'تقرير مقارنة أداء الميزانية ربع السنوية مع الربع السابق — منصة مدار',
  };
}

export function buildExecutiveFinancialOperationalPdfReport(
  snapshot: LedgerSnapshot,
  erp?: OrgErpState | null,
  options?: {
    cashflowGuard?: PredictiveCashflowGuardResult | null;
    dailyCashFlow?: ReturnType<typeof computeDailyCashFlowComparison> | null;
  }
): PdfReportSpec {
  const { kpis, alerts, organization } = snapshot;
  const openAlerts = alerts.filter((a) => a.status === 'open');
  const guard = options?.cashflowGuard ?? null;
  const cashFlow = options?.dailyCashFlow ?? null;

  const posSalesOrders = (erp?.posOrders || []).filter((o) => !o.isReturn);
  const posReturnOrders = (erp?.posOrders || []).filter((o) => o.isReturn);
  const posNetSar =
    posSalesOrders.reduce((s, o) => s + o.totalSar, 0) -
    posReturnOrders.reduce((s, o) => s + o.totalSar, 0);

  const pendingApprovalsCount = (erp?.approvalRequests || []).filter(
    (r) => r.status === 'pending_accountant' || r.status === 'pending_owner'
  ).length;
  const activeRecurringCount = (erp?.recurringInvoices || []).filter(
    (r) => r.active
  ).length;
  const autoRemindRecurringCount = (erp?.recurringInvoices || []).filter(
    (r) => r.active && r.autoRemindWhatsApp && r.customerPhone
  ).length;
  const pendingHrCount = (erp?.hrRequests || []).filter(
    (r) => r.status === 'pending'
  ).length;
  const openPosCount = (erp?.purchaseOrders || []).filter(
    (po) => po.status !== 'invoiced'
  ).length;
  const activeWorkOrdersCount = (erp?.workOrders || []).filter(
    (w) => w.status !== 'completed'
  ).length;
  const totalStockUnits = (erp?.warehouseStock || []).reduce(
    (s, b) => s + b.qty,
    0
  );
  const aiExpensesTotalSar = (erp?.aiExpenses || []).reduce(
    (s, e) => s + e.totalSar,
    0
  );

  const financialRows: string[][] = [
    [
      'إجمالي المبيعات (الفواتير والطلبات)',
      formatSar(kpis.totalSalesSar),
      `${kpis.whatsappPaidOrdersCount} / ${kpis.whatsappOrdersCount} طلب واتساب مدفوع`,
    ],
    [
      'إجمالي المشتريات والمصروفات',
      formatSar(kpis.totalPurchasesSar),
      `${kpis.pendingReviewInvoicesCount} فواتير مشتريات قيد المراجعة`,
    ],
    [
      'صافي الهامش التقديري',
      `${kpis.estimatedNetMarginPct.toFixed(1)}%`,
      `المصروفات المسجلة بالذكاء الاصطناعي: ${formatSar(aiExpensesTotalSar)}`,
    ],
    [
      'ودائع بنكية غير مطابقة',
      formatSar(kpis.unreconciledAmount),
      `${kpis.unreconciledCount} حركات بانتظار المطابقة`,
    ],
    [
      'طلبات وروابط الدفع عبر واتساب',
      formatSar(kpis.whatsappLinksTotal),
      `${kpis.priceHikeAlertsCount} تنبيهات فروقات أسعار مشتريات`,
    ],
  ];

  if (cashFlow) {
    financialRows.push([
      `صافي التدفق النقدي (7 أيام · ${cashFlow.weekRangeLabelAr})`,
      formatSar(cashFlow.currentWeekTotalNetSar),
      `وارد ${formatSar(cashFlow.currentWeekInflowSar)} · صادر ${formatSar(cashFlow.currentWeekOutflowSar)} · مقارنة بالأسبوع السابق ${formatSar(cashFlow.previousWeekTotalNetSar)}`,
    ]);
  }

  if (guard) {
    financialRows.push([
      'السيولة النقدية الحالية (مراقب السيولة)',
      formatSar(guard.openingCashSar),
      `تحصيلات متوقعة: ${formatSar(guard.expectedReceivablesTotalSar)} · التزامات 30 يوماً: ${formatSar(guard.totalCommitmentsSar)}`,
    ]);
    financialRows.push([
      'توقع فجوة السيولة (15–30 يوماً)',
      guard.hasDeficitAlert
        ? `عجز متوقع ${formatSar(guard.deficitAmountSar)}`
        : 'لا يوجد عجز متوقع',
      guard.hasDeficitAlert && guard.firstDeficitDate
        ? `أول تاريخ عجز: ${guard.firstDeficitDate} · قابل للاسترداد بالتحصيل: ${formatSar(guard.recoverableByCollectionsSar)}`
        : `أدنى رصيد متوقع: ${formatSar(guard.projectedLowestCashSar)}`,
    ]);
  }

  const operationalRows: string[][] = erp
    ? [
        [
          'نقاط البيع السحابية (POS)',
          formatSar(posNetSar),
          `${posSalesOrders.length} طلب بيع · ${posReturnOrders.length} مرتجع`,
        ],
        [
          'الفوترة الإلكترونية وزاتكا',
          `${erp.zatcaSubmissions.length} فاتورة مرسلة`,
          `${activeRecurringCount} فاتورة دورية نشطة (${autoRemindRecurringCount} بتذكير واتساب تلقائي)`,
        ],
        [
          'المخزون والمستودعات والتصنيع',
          `${totalStockUnits} وحدة مخزون`,
          `${erp.productionOrders.length} أمر إنتاج مسجّل`,
        ],
        [
          'أوامر الشراء والموردون',
          `${erp.purchaseOrders.length} أمر شراء`,
          `${openPosCount} أوامر شراء غير مفوترة بعد`,
        ],
        [
          'الموارد البشرية (HR)',
          `${erp.employees.length} موظف`,
          `${pendingHrCount} طلبات إجازة/سلفة بانتظار القرار`,
        ],
        [
          'العملاء والعمليات والتشغيل',
          `${activeWorkOrdersCount} أمر عمل نشط`,
          `${erp.bookings.length} حجوزات مسجّلة`,
        ],
        [
          'الاعتمادات متعددة الخطوات',
          `${pendingApprovalsCount} طلب معلق`,
          `إجمالي الطلبات المسجلة: ${(erp.approvalRequests || []).length}`,
        ],
      ]
    : [];

  return {
    id: `executive_summary_${organization.id}`,
    filename: `madar-executive-summary-${organization.id}.pdf`,
    title: 'ملخص الأداء المالي والتشغيلي التنفيذي',
    subtitle: `نظرة موحدة على المؤشرات المالية، التدفقات النقدية، العمليات التشغيلية، والقرارات المفتوحة — ${organization.name}.`,
    ...baseMeta(snapshot),
    kpis: [
      {
        label: 'إجمالي المبيعات',
        value: formatSar(kpis.totalSalesSar),
        sublabel: `صافي الهامش ${kpis.estimatedNetMarginPct.toFixed(1)}%`,
        tone: 'emerald',
      },
      {
        label: 'إجمالي المشتريات',
        value: formatSar(kpis.totalPurchasesSar),
        sublabel: `${kpis.pendingReviewInvoicesCount} فواتير للمراجعة`,
        tone: kpis.priceHikeAlertsCount > 0 ? 'amber' : 'neutral',
      },
      {
        label: 'ودائع غير مطابقة',
        value: formatSar(kpis.unreconciledAmount),
        sublabel: `${kpis.unreconciledCount} حركات مفتوحة`,
        tone: kpis.unreconciledCount > 0 ? 'amber' : 'emerald',
      },
      {
        label: guard ? 'موقف السيولة (30 يوماً)' : 'القرارات المفتوحة',
        value: guard
          ? guard.hasDeficitAlert
            ? `عجز ${formatSar(guard.deficitAmountSar)}`
            : 'سيولة مستقرة'
          : `${openAlerts.length} قرارات`,
        sublabel: guard
          ? `الرصيد الحالي ${formatSar(guard.openingCashSar)}`
          : `من أصل ${alerts.length} تنبيه`,
        tone: guard?.hasDeficitAlert
          ? 'red'
          : openAlerts.length > 0
          ? 'amber'
          : 'emerald',
      },
    ],
    sections: [
      {
        title: 'أولاً: ملخص الأداء المالي والسيولة',
        subtitle: `العملة: ${organization.currency} · نسبة ضريبة القيمة المضافة: ${(organization.vatRate * 100).toFixed(0)}%`,
        columns: [
          { header: 'المؤشر المالي', widthRatio: 0.34, align: 'right' },
          { header: 'القيمة', widthRatio: 0.22, align: 'left', mono: true },
          { header: 'التفاصيل والملاحظات', widthRatio: 0.44, align: 'right' },
        ],
        rows: financialRows,
        emptyMessage: 'لا تتوفر بيانات مالية حالياً.',
      },
      ...(operationalRows.length > 0
        ? [
            {
              title: 'ثانياً: ملخص الأداء التشغيلي والامتثال',
              subtitle: 'بيانات حية من وحدات نقاط البيع، زاتكا، المخزون، الموارد البشرية، والاعتمادات.',
              columns: [
                { header: 'الوحدة التشغيلية', widthRatio: 0.32, align: 'right' as const },
                { header: 'الملخص', widthRatio: 0.24, align: 'left' as const, mono: true },
                { header: 'الحالة والتفاصيل', widthRatio: 0.44, align: 'right' as const },
              ],
              rows: operationalRows,
              emptyMessage: 'لا تتوفر بيانات تشغيلية حالياً.',
            },
          ]
        : []),
      {
        title: `ثالثاً: القرارات والتنبيهات المفتوحة (${openAlerts.length})`,
        subtitle: 'البنود التي تتطلب متابعة أو اعتماداً فورياً من الإدارة.',
        columns: [
          { header: 'النوع', widthRatio: 0.18, align: 'right' },
          { header: 'التاريخ', widthRatio: 0.14, align: 'center', mono: true },
          { header: 'الوصف والقرار المطلوب', widthRatio: 0.48, align: 'right' },
          { header: 'الأثر المالي', widthRatio: 0.2, align: 'left', mono: true },
        ],
        rows: openAlerts.slice(0, 12).map((a) => [
          getAlertTypeLabel(a.type),
          formatShortDate(a.createdAt),
          `${a.title} — ${a.description}`,
          typeof a.amountImpact === 'number' ? formatSar(a.amountImpact) : '—',
        ]),
        emptyMessage: 'لا توجد قرارات أو تنبيهات مفتوحة حالياً.',
      },
    ],
    footerNote: `ملخص الأداء المالي والتشغيلي التنفيذي — صادر فوراً من منصة مدار`,
  };
}


