export type ActivityType =
  | 'specialty_coffee'
  | 'electronics_retail'
  | 'restaurant_cafe'
  | 'general_trading';

export type PaymentMethod =
  | 'mada'
  | 'apple_pay'
  | 'tabby'
  | 'tamara'
  | 'payment_link'
  | 'bank_transfer';

export type SupportedCurrency = 'SAR' | 'USD' | 'EUR';

export type ExchangeRatesToSar = Record<SupportedCurrency, number>;

export interface Organization {
  id: string;
  name: string;
  activityType: ActivityType;
  activityLabel: string;
  vatNumber: string;
  maxDiscountPct: number;
  vatRate: number;
  currency: SupportedCurrency;
  exchangeRates?: ExchangeRatesToSar;
  city: string;
  phone?: string;
  email?: string;
  address?: string;
  website?: string;
  logoDataUrl?: string;
  historicalMonthlyBenchmarks?: HistoricalMonthBenchmark[];
  expenseBudgets?: ExpenseBudgetCategory[];
  whatsappReportSchedule?: WhatsAppReportSchedule;
}

export type ReportScheduleFrequency = 'daily' | 'weekly';
export type ReportWeekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export interface WhatsAppReportSections {
  includeSalesSummary: boolean;
  includePurchasesAndAlerts: boolean;
  includeReconciliationStatus: boolean;
  includeBudgetBurnRate: boolean;
}

export interface WhatsAppReportSchedule {
  enabled: boolean;
  cfoName: string;
  cfoPhone: string;
  frequency: ReportScheduleFrequency;
  dayOfWeek: ReportWeekday;
  sendTime: string;
  timezone: string;
  sections: WhatsAppReportSections;
  lastSentAt?: string;
  lastStatus?: 'sent_cloud_api' | 'recorded_preview' | 'failed';
  lastError?: string;
}

export interface WhatsAppReportDispatch {
  id: string;
  orgId: string;
  triggeredBy: 'auto_scheduler' | 'manual_test';
  frequency: ReportScheduleFrequency;
  recipientName: string;
  recipientPhone: string;
  scheduledSlotKey: string;
  sentAt: string;
  deliveryChannel: 'whatsapp_cloud_api' | 'simulated_preview';
  status: 'delivered' | 'failed';
  messageText: string;
  errorDetail?: string;
}

export type ExpenseBudgetSourceType = 'purchases' | 'gateway_fees' | 'operating';

export interface ExpenseBudgetCategory {
  id: string;
  name: string;
  monthlyLimitSar: number;
  sourceType: ExpenseBudgetSourceType;
  keywords: string[];
  manualActualSar?: number;
}

export type ExpenseBudgetBurnStatus =
  | 'healthy'
  | 'warning'
  | 'exceeded'
  | 'unbudgeted';

export interface ExpenseBudgetBurnItem {
  budgetId: string;
  name: string;
  sourceType: ExpenseBudgetSourceType;
  keywords: string[];
  monthlyLimitSar: number;
  actualSpentSar: number;
  remainingSar: number;
  burnRatePct: number;
  dailyBurnRateSar: number;
  projectedMonthEndSar: number;
  projectedBurnRatePct: number | null;
  matchedEntriesCount: number;
  status: ExpenseBudgetBurnStatus;
  isUnallocatedFallback?: boolean;
}

export interface ExpenseBudgetBurnSummary {
  monthKey: string;
  monthLabelAr: string;
  availableMonths: Array<{ monthKey: string; monthLabelAr: string }>;
  elapsedDays: number;
  totalDaysInMonth: number;
  monthProgressPct: number;
  totalMonthlyBudgetSar: number;
  totalActualExpensesSar: number;
  remainingBudgetSar: number;
  overallBurnRatePct: number;
  dailyOverallBurnRateSar: number;
  projectedMonthEndTotalSar: number;
  projectedOverallBurnRatePct: number | null;
  overallStatus: ExpenseBudgetBurnStatus;
  healthyCount: number;
  warningCount: number;
  exceededCount: number;
  unbudgetedCount: number;
  items: ExpenseBudgetBurnItem[];
}

export type BudgetMoMTrend =
  | 'decreased'
  | 'increased'
  | 'unchanged'
  | 'new_spend';

export interface ExpenseBudgetMoMCategoryItem {
  budgetId: string;
  name: string;
  sourceType: ExpenseBudgetSourceType;
  monthlyLimitSar: number;
  currentActualSar: number;
  previousActualSar: number;
  deltaSar: number;
  deltaPct: number | null;
  currentBurnRatePct: number;
  previousBurnRatePct: number;
  burnRateDeltaPctPts: number;
  currentStatus: ExpenseBudgetBurnStatus;
  previousStatus: ExpenseBudgetBurnStatus;
  trend: BudgetMoMTrend;
  isUnallocatedFallback?: boolean;
}

export interface ExpenseBudgetMoMComparison {
  currentMonthKey: string;
  currentMonthLabelAr: string;
  previousMonthKey: string;
  previousMonthLabelAr: string;
  previousDataSource: 'live_ledger' | 'historical_benchmark' | 'none';
  totalMonthlyBudgetSar: number;
  currentTotalActualSar: number;
  previousTotalActualSar: number;
  totalDeltaSar: number;
  totalDeltaPct: number | null;
  currentBurnRatePct: number;
  previousBurnRatePct: number;
  burnRateDeltaPctPts: number;
  currentRemainingSar: number;
  previousRemainingSar: number;
  headroomDeltaSar: number;
  currentExceededCount: number;
  previousExceededCount: number;
  improvedCategoriesCount: number;
  worsenedCategoriesCount: number;
  categories: ExpenseBudgetMoMCategoryItem[];
}

export interface ExpenseBudgetQoQCategoryItem {
  budgetId: string;
  name: string;
  sourceType: ExpenseBudgetSourceType;
  quarterlyLimitSar: number;
  currentActualSar: number;
  previousActualSar: number;
  deltaSar: number;
  deltaPct: number | null;
  currentBurnRatePct: number;
  previousBurnRatePct: number;
  burnRateDeltaPctPts: number;
  currentStatus: ExpenseBudgetBurnStatus;
  previousStatus: ExpenseBudgetBurnStatus;
  trend: BudgetMoMTrend;
  isUnallocatedFallback?: boolean;
}

export interface ExpenseBudgetQoQComparison {
  currentQuarterKey: string;
  currentQuarterLabelAr: string;
  previousQuarterKey: string;
  previousQuarterLabelAr: string;
  availableQuarters: Array<{ quarterKey: string; quarterLabelAr: string }>;
  currentMonthKeys: [string, string, string];
  previousMonthKeys: [string, string, string];
  previousDataSource: 'live_ledger' | 'historical_benchmark' | 'mixed' | 'none';
  totalQuarterlyBudgetSar: number;
  currentTotalActualSar: number;
  previousTotalActualSar: number;
  totalDeltaSar: number;
  totalDeltaPct: number | null;
  currentBurnRatePct: number;
  previousBurnRatePct: number;
  burnRateDeltaPctPts: number;
  currentRemainingSar: number;
  previousRemainingSar: number;
  headroomDeltaSar: number;
  currentExceededCount: number;
  previousExceededCount: number;
  improvedCategoriesCount: number;
  worsenedCategoriesCount: number;
  monthlyBreakdown: Array<{
    offsetLabelAr: string;
    currentMonthKey: string;
    currentMonthLabelAr: string;
    currentActualSar: number;
    previousMonthKey: string;
    previousMonthLabelAr: string;
    previousActualSar: number;
  }>;
  categories: ExpenseBudgetQoQCategoryItem[];
}

export interface HistoricalMonthBenchmark {
  monthKey: string; // YYYY-MM
  salesSar: number;
  purchasesSar: number;
  gatewayFeesSar?: number;
}

export interface Party {
  id: string;
  orgId: string;
  type: 'supplier' | 'customer';
  name: string;
  phone: string;
  vatNumber?: string;
  notes?: string;
}

export interface Item {
  id: string;
  orgId: string;
  sku: string;
  name: string;
  unit: string;
  sellingPrice: number;
  minAllowedPrice: number;
  lastPurchaseCost: number;
  lastPurchaseQty?: number;
  stockQty: number;
}

export interface InvoiceItem {
  id: string;
  invoiceId: string;
  orgId: string;
  itemId?: string;
  description: string;
  quantity: number | null;
  unitPrice: number | null;
  currency?: SupportedCurrency;
  originalUnitPrice?: number | null;
  previousUnitPrice?: number;
  previousQty?: number;
  priceVariancePct?: number;
  qtyVariancePct?: number;
  lineTotal: number | null;
  originalLineTotal?: number | null;
  unclearField?: string;
}

export type InvoiceStatus =
  | 'pending_review'
  | 'approved'
  | 'disputed'
  | 'awaiting_payment'
  | 'paid';

export type InvoiceSource =
  | 'whatsapp_image'
  | 'whatsapp_pdf'
  | 'zatca_qr'
  | 'sales_agent'
  | 'manual';

export type CollectionStage =
  | 'none'
  | 'pre_due_gentle'
  | 'due_day_link'
  | 'overdue_followup'
  | 'promised'
  | 'settled';

export interface Invoice {
  id: string;
  orgId: string;
  direction: 'purchase' | 'sales';
  invoiceNumber: string;
  partyId: string;
  partyName: string;
  issueDate: string;
  dueDate?: string;
  collectionStage?: CollectionStage;
  nextReminderDate?: string;
  promisedPayDate?: string;
  lastReminderAt?: string;
  collectionNotes?: string;
  currency?: SupportedCurrency;
  exchangeRateToSar?: number;
  subtotal: number | null;
  vatAmount: number | null;
  totalAmount: number | null;
  originalSubtotal?: number | null;
  originalVatAmount?: number | null;
  originalTotalAmount?: number | null;
  status: InvoiceStatus;
  source: InvoiceSource;
  hasVariance: boolean;
  needsHumanReview: boolean;
  reviewReason?: string;
  paymentLinkUrl?: string;
  qrPayload?: string;
  createdAt: string;
  archivedAt?: string;
  archiveReason?: string;
  excludeFromAutoArchive?: boolean;
}

export interface Conversation {
  id: string;
  orgId: string;
  channel: 'whatsapp_sales' | 'whatsapp_purchases';
  partyId: string;
  partyName: string;
  partyPhone: string;
  status: 'active' | 'handover' | 'closed';
  lastMessageAt: string;
  unreadCount: number;
}

export interface Message {
  id: string;
  conversationId: string;
  orgId: string;
  sender: 'customer' | 'supplier' | 'agent' | 'owner';
  text: string;
  timestamp: string;
  attachmentName?: string;
  attachmentType?: 'image' | 'pdf' | 'qr_xml';
  aiExtractionJson?: Record<string, unknown>;
  linkedInvoiceId?: string;
  linkedPaymentId?: string;
  guardrailNote?: string;
}

export interface Payment {
  id: string;
  orgId: string;
  invoiceId: string;
  invoiceNumber: string;
  partyName: string;
  method: PaymentMethod;
  currency?: SupportedCurrency;
  exchangeRateToSar?: number;
  originalGrossAmount?: number;
  grossAmount: number;
  gatewayFee: number;
  feeVat: number;
  netExpected: number;
  status: 'pending' | 'paid_unsettled' | 'settled';
  paidAt?: string;
  settlementBatchRef?: string;
}

export interface BankTransaction {
  id: string;
  orgId: string;
  bankName: string;
  reference: string;
  valueDate: string;
  description: string;
  currency?: SupportedCurrency;
  exchangeRateToSar?: number;
  originalCreditAmount?: number;
  creditAmount: number;
  status: 'unmatched' | 'matched' | 'exception';
}

export interface Reconciliation {
  id: string;
  orgId: string;
  paymentId?: string;
  bankTransactionId: string;
  currency?: SupportedCurrency;
  exchangeRateToSar?: number;
  originalBankCredit?: number;
  grossAmount: number;
  gatewayFee: number;
  feeVat: number;
  netExpected: number;
  bankCredit: number;
  variance: number;
  status: 'matched' | 'fee_variance' | 'unmatched' | 'resolved';
  resolutionNote?: string;
  resolvedAt?: string;
  archivedAt?: string;
  archiveReason?: string;
  excludeFromAutoArchive?: boolean;
}

export type AlertType =
  | 'price_hike'
  | 'quantity_mismatch'
  | 'unclear_invoice'
  | 'unmatched_deposit'
  | 'fee_variance'
  | 'human_handover';

export interface Alert {
  id: string;
  orgId: string;
  type: AlertType;
  severity: 'high' | 'medium';
  title: string;
  description: string;
  entityType: 'invoice' | 'reconciliation' | 'conversation';
  entityId: string;
  status: 'open' | 'approved' | 'disputed' | 'resolved';
  amountImpact?: number;
  createdAt: string;
}

export interface DashboardKPIs {
  unreconciledAmount: number;
  unreconciledCount: number;
  priceHikeAlertsCount: number;
  pendingReviewInvoicesCount: number;
  whatsappOrdersCount: number;
  whatsappPaidOrdersCount: number;
  whatsappLinksTotal: number;
  estimatedNetMarginPct: number;
  totalSalesSar: number;
  totalPurchasesSar: number;
}

export type CollectionLogEventType =
  | 'reminder_sent'
  | 'promise_scheduled'
  | 'invoice_resent'
  | 'receipt_matched'
  | 'receipt_mismatch';

export interface CollectionLogEntry {
  id: string;
  orgId: string;
  invoiceId: string;
  invoiceNumber: string;
  customerName: string;
  customerPhone: string;
  eventType: CollectionLogEventType;
  stage: CollectionStage;
  channel: 'whatsapp';
  messageText: string;
  scheduledNextDate?: string;
  bankReference?: string;
  amountSar?: number;
  createdAt: string;
}

export interface LedgerSnapshot {
  organization: Organization;
  organizations: Organization[];
  parties: Party[];
  items: Item[];
  conversations: Conversation[];
  messages: Message[];
  invoices: Invoice[];
  invoiceItems: InvoiceItem[];
  payments: Payment[];
  bankTransactions: BankTransaction[];
  reconciliations: Reconciliation[];
  alerts: Alert[];
  kpis: DashboardKPIs;
  whatsappReportDispatches: WhatsAppReportDispatch[];
  collectionLogs?: CollectionLogEntry[];
  archivedInvoices: Invoice[];
  archivedReconciliations: Reconciliation[];
}

export interface ExtractedLineInput {
  description: string;
  quantity: number | null;
  unitPrice: number | null;
  lineTotal: number | null;
  unclearField?: string;
}

export interface ExtractedInvoicePayload {
  supplierName: string;
  supplierVatNumber?: string;
  invoiceNumber: string;
  issueDate: string;
  subtotal: number | null;
  vatAmount: number | null;
  totalAmount: number | null;
  lineItems: ExtractedLineInput[];
  confidenceNotes?: string;
}

export type UserRole = 'owner' | 'accountant' | 'sales_rep';

export interface ZatcaQrDecoded {
  sellerName: string;
  vatNumber: string;
  timestamp: string;
  totalWithVat: number;
  vatAmount: number;
  subtotal: number;
}

export interface UnitEconomicsRow {
  itemId: string;
  sku: string;
  name: string;
  unit: string;
  sellingPrice: number;
  minAllowedPrice: number;
  currentCost: number;
  pendingPurchaseCost?: number;
  grossMarginPct: number;
  minMarginPct: number;
  erodedMarginPct?: number;
  marginErosionAlert: boolean;
  suggestedSellingPrice?: number;
  unitsSold: number;
}

export interface DeadStockCandidate {
  itemId: string;
  sku: string;
  name: string;
  unit: string;
  stockQty: number;
  unitsSold: number;
  tiedUpCapitalSar: number;
  recommendedPromoFloor: number;
  reason: string;
}

export interface FinancingReadinessSummary {
  verifiedSalesSar: number;
  bankDepositedSar: number;
  reconciliationRatePct: number;
  invoiceComplianceRatePct: number;
  netOperatingMarginPct: number;
  eligibleMonthlyCapacitySar: number;
  readinessChecklist: Array<{
    label: string;
    passed: boolean;
    detail: string;
  }>;
}

export type CashFlowScenarioPreset =
  | 'conservative'
  | 'baseline'
  | 'optimistic'
  | 'custom';

export interface CashFlowAssumptions {
  horizonMonths: 3 | 6 | 12;
  openingCashSar: number;
  monthlySalesGrowthPct: number;
  monthlyExpenseGrowthPct: number;
  receivablesCollectionPct: number;
  monthlyFixedOpexSar: number;
  preset?: CashFlowScenarioPreset;
}

export interface CashFlowBaseline {
  historicalSalesTotalSar: number;
  historicalPurchasesTotalSar: number;
  pendingReceivablesSar: number;
  pendingPayablesSar: number;
  bankCashOpeningSar: number;
  estimatedMonthlySalesSar: number;
  estimatedMonthlyPurchasesSar: number;
  effectiveGatewayFeeRatePct: number;
  salesInvoiceCount: number;
  purchaseInvoiceCount: number;
}

export interface CashFlowMonthProjection {
  monthIndex: number;
  monthKey: string;
  monthLabelAr: string;
  projectedSalesInflowSar: number;
  receivablesCollectedSar: number;
  totalInflowsSar: number;
  projectedPurchasesOutflowSar: number;
  gatewayFeesOutflowSar: number;
  fixedOpexOutflowSar: number;
  totalOutflowsSar: number;
  netCashFlowSar: number;
  endingCashBalanceSar: number;
  isDeficit: boolean;
}

export interface CashFlowForecastResult {
  baseline: CashFlowBaseline;
  assumptions: CashFlowAssumptions;
  months: CashFlowMonthProjection[];
  totalProjectedInflowsSar: number;
  totalProjectedOutflowsSar: number;
  netPeriodCashFlowSar: number;
  endingCashBalanceSar: number;
  lowestCashBalanceSar: number;
  lowestCashMonthLabel: string;
  deficitMonthsCount: number;
  cashRunwayMonths: number | null;
}

export interface YoYMetricDelta {
  currentSar: number;
  previousYearSar: number;
  varianceSar: number;
  growthPct: number | null;
}

export interface YoYMonthPoint {
  monthIndex: number;
  monthNum: number;
  monthLabelAr: string;
  monthShortAr: string;
  currentMonthKey: string;
  previousMonthKey: string;
  currentSalesSar: number;
  previousSalesSar: number;
  currentExpensesSar: number;
  previousExpensesSar: number;
  currentNetProfitSar: number;
  previousNetProfitSar: number;
  salesGrowthPct: number | null;
  expensesGrowthPct: number | null;
  profitGrowthPct: number | null;
  isLiveLedger: boolean;
}

export interface YoYComparisonResult {
  referenceMonthKey: string;
  referenceMonthLabelAr: string;
  previousYearMonthKey: string;
  previousYearMonthLabelAr: string;
  currentMonthSummary: {
    sales: YoYMetricDelta;
    expenses: YoYMetricDelta;
    netProfit: YoYMetricDelta;
    currentMarginPct: number;
    previousMarginPct: number;
    marginDeltaPctPoints: number;
  };
  periodSummary: {
    monthsCount: number;
    totalCurrentSalesSar: number;
    totalPreviousSalesSar: number;
    salesGrowthPct: number | null;
    totalCurrentExpensesSar: number;
    totalPreviousExpensesSar: number;
    expensesGrowthPct: number | null;
    totalCurrentNetProfitSar: number;
    totalPreviousNetProfitSar: number;
    profitGrowthPct: number | null;
  };
  monthlySeries: YoYMonthPoint[];
}

export type CsvDelimiter = ',' | ';' | '\t';

export type CsvColumnField =
  | 'valueDate'
  | 'reference'
  | 'description'
  | 'creditAmount'
  | 'bankName'
  | 'currency'
  | 'exchangeRate';

export type CsvColumnMapping = Record<CsvColumnField, number | null>;

export interface CsvColumnInspection {
  delimiter: CsvDelimiter;
  hasHeaderRow: boolean;
  headers: string[];
  sampleRows: string[][];
  totalDataRows: number;
  suggestedMapping: CsvColumnMapping;
  missingRequiredFields: Array<'description' | 'creditAmount'>;
  isDefaultTemplateCompatible: boolean;
}

export interface StalePendingInvoiceSummary {
  invoiceId: string;
  invoiceNumber: string;
  partyName: string;
  issueDate: string;
  ageDays: number;
  totalAmountSar: number | null;
  hasVariance: boolean;
  needsHumanReview: boolean;
}

export type AuditAnomalySeverity = 'high' | 'medium';

export type AuditAnomalyType =
  | 'high_value_spike'
  | 'repeated_large_spend'
  | 'historical_surge'
  | 'unit_cost_creep';

export interface AuditAnomalyFinding {
  id: string;
  type: AuditAnomalyType;
  severity: AuditAnomalySeverity;
  title: string;
  description: string;
  recommendation: string;
  detectedAmountSar: number;
  baselineAmountSar: number;
  variancePct: number;
  supplierName?: string;
  relatedInvoiceIds: string[];
  targetTab: 'purchases' | 'suppliers' | 'analytics';
}

export interface FinancialAuditReport {
  analyzedInvoicesCount: number;
  averagePurchaseSar: number;
  riskScore: number;
  highSeverityCount: number;
  mediumSeverityCount: number;
  proactiveCfoRecommendations: string[];
  findings: AuditAnomalyFinding[];
}

export interface SupplierPerformanceSummary {
  supplierId: string;
  name: string;
  phone: string;
  vatNumber?: string;
  notes?: string;
  totalPurchasesSar: number;
  approvedPurchasesSar: number;
  pendingPurchasesSar: number;
  disputedPurchasesSar: number;
  invoiceCount: number;
  approvedCount: number;
  pendingCount: number;
  disputedCount: number;
  varianceAlertsCount: number;
  shareOfPurchasesPct: number;
  averageInvoiceSar: number;
  lastInvoiceDate: string;
  complianceStatus: 'compliant' | 'price_variance' | 'pending_review';
  invoices: Invoice[];
}

export interface QuarterlySupplierShare {
  supplierId: string;
  name: string;
  totalSpendSar: number;
  sharePct: number;
  budgetConsumptionPct: number;
  invoiceCount: number;
  varianceCount: number;
  rank: number;
  colorLight: string;
  colorDark: string;
}

export interface AnalyticsDepartmentOption {
  id: string;
  name: string;
  sourceType: ExpenseBudgetSourceType | 'unallocated';
  invoiceCount: number;
  quarterlyLimitSar: number;
}

export interface AnalyticsSupplierOption {
  supplierId: string;
  name: string;
  invoiceCount: number;
  departmentIds: string[];
}

export interface QuarterlySupplierAnalysis {
  quarterKey: string;
  quarterLabelAr: string;
  totalQuarterPurchasesSar: number;
  totalQuarterlyBudgetSar: number;
  totalBudgetConsumptionPct: number;
  supplierCount: number;
  distribution: QuarterlySupplierShare[];
  top5Suppliers: QuarterlySupplierShare[];
  appliedFilter?: {
    departmentId: string;
    departmentName: string;
    supplierId: string;
    supplierName: string;
  };
}

export interface DailyCashFlowDayPoint {
  dayIndex: number;
  dateKey: string;
  shortDateLabel: string;
  dayNameAr: string;
  inflowSar: number;
  outflowSar: number;
  netCashFlowSar: number;
  prevWeekDateKey: string;
  prevWeekInflowSar: number;
  prevWeekOutflowSar: number;
  prevWeekNetCashFlowSar: number;
  deltaSar: number;
  deltaPct: number | null;
}

export interface DailyCashFlowWeekComparison {
  referenceDateKey: string;
  weekRangeLabelAr: string;
  prevWeekRangeLabelAr: string;
  previousWeekDataSource: 'live_ledger' | 'historical_benchmark';
  latestDay: DailyCashFlowDayPoint;
  currentWeekInflowSar: number;
  currentWeekOutflowSar: number;
  currentWeekTotalNetSar: number;
  previousWeekTotalNetSar: number;
  weekDeltaSar: number;
  weekDeltaPct: number | null;
  days: DailyCashFlowDayPoint[];
}

export interface CollectionQueueItem {
  invoiceId: string;
  invoiceNumber: string;
  partyId: string;
  customerName: string;
  customerPhone: string;
  conversationId?: string;
  paymentId?: string;
  issueDate: string;
  dueDate: string;
  daysToDue: number;
  amountSar: number;
  stage: CollectionStage;
  stageLabelAr: string;
  nextReminderDate: string;
  promisedPayDate?: string;
  lastReminderAt?: string;
  paymentLinkUrl: string;
  recommendedMessage: string;
  urgencyRank: number;
}

export type CollectionReplyIntent =
  | 'promise_to_pay'
  | 'resend_invoice'
  | 'receipt_info'
  | 'dispute_or_help';

export interface CollectionReplyParsed {
  intent: CollectionReplyIntent;
  promisedDate: string | null;
  weekdayHint?: string | null;
  replyText: string;
  notes?: string;
}

export interface ExtractedBankReceiptPayload {
  amountSar: number | null;
  transferDate: string | null;
  bankReference: string | null;
  bankName?: string | null;
  senderName?: string | null;
  confidenceNote?: string | null;
}

export interface BankReceiptMatchResult {
  matched: boolean;
  matchScore: number;
  bankTransaction: BankTransaction | null;
  invoice: Invoice | null;
  payment: Payment | null;
  officialReceiptText: string;
  discrepancyReason?: string;
}

export interface PredictiveCashflowDayPoint {
  dayOffset: number;
  dateKey: string;
  shortDateLabel: string;
  expectedCollectionsSar: number;
  committedPayrollSar: number;
  committedRentSar: number;
  committedSuppliersSar: number;
  totalOutflowsSar: number;
  netChangeSar: number;
  projectedCashSar: number;
  isDeficit: boolean;
  commitmentLabels: string[];
}

export interface PredictiveCashflowGuardResult {
  referenceDate: string;
  horizonDays: number;
  openingCashSar: number;
  expectedReceivablesTotalSar: number;
  totalPayrollCommitmentsSar: number;
  totalRentCommitmentsSar: number;
  totalSupplierCommitmentsSar: number;
  totalCommitmentsSar: number;
  hasDeficitAlert: boolean;
  deficitWithin15To30Window: boolean;
  firstDeficitDate: string | null;
  daysUntilFirstDeficit: number | null;
  deficitAmountSar: number;
  projectedLowestCashSar: number;
  projectedLowestCashDate: string;
  postCollectionLowestCashSar: number;
  recoverableByCollectionsSar: number;
  targetInvoiceIdsToCollect: string[];
  singleOwnerAlertMessage: string;
  recommendedActionLabel: string;
  days: PredictiveCashflowDayPoint[];
}
