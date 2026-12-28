import fs from 'fs';
import path from 'path';
import {
  autoArchiveOldRecords,
  buildCollectionQueue,
  calculateGatewaySettlement,
  computeDashboardKpis,
  convertToSar,
  DEFAULT_EXCHANGE_RATES,
  DEFAULT_WHATSAPP_REPORT_SCHEDULE,
  isValidWhatsAppPhone,
  normalizeExchangeRate,
  normalizeWhatsAppReportSchedule,
  reconcileBankWithPayments,
  resolveArabicWeekdayPromiseDate,
  resolveCollectionStageForInvoice,
  round2,
} from '../src/lib/ledgerEngine';
import {
  createInitialSeedState,
  type DatabaseState,
} from '../src/lib/seedData';
import type {
  ActivityType,
  Alert,
  BankReceiptMatchResult,
  BankTransaction,
  CollectionLogEntry,
  CollectionReplyParsed,
  Conversation,
  ExchangeRatesToSar,
  ExpenseBudgetCategory,
  ExpenseBudgetSourceType,
  ExtractedBankReceiptPayload,
  Invoice,
  InvoiceItem,
  LedgerSnapshot,
  Message,
  Payment,
  PaymentMethod,
  Reconciliation,
  SupportedCurrency,
  WhatsAppReportDispatch,
  WhatsAppReportSchedule,
} from '../src/types/ledger';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const DB_FILE = path.join(DATA_DIR, 'madar-ledger.json');

class LedgerStore {
  private state: DatabaseState;

  constructor() {
    this.state = this.loadFromDisk();
  }

  private loadFromDisk(): DatabaseState {
    try {
      if (fs.existsSync(DB_FILE)) {
        const raw = fs.readFileSync(DB_FILE, 'utf-8');
        const parsed = JSON.parse(raw) as DatabaseState;
        if (parsed && Array.isArray(parsed.organizations) && parsed.organizations.length > 0) {
          const seedState = createInitialSeedState('specialty_coffee');
          const seedDefaults = seedState.organizations;
          parsed.organizations = parsed.organizations.map((org) => {
            const def = seedDefaults.find((d) => d.id === org.id) || seedDefaults[0];
            return {
              ...org,
              currency: org.currency || 'SAR',
              exchangeRates: {
                ...DEFAULT_EXCHANGE_RATES,
                ...(org.exchangeRates || {}),
                SAR: 1,
              },
              phone: org.phone || def?.phone,
              email: org.email || def?.email,
              address: org.address || def?.address,
              website: org.website || def?.website,
              logoDataUrl: org.logoDataUrl || def?.logoDataUrl,
              historicalMonthlyBenchmarks:
                org.historicalMonthlyBenchmarks &&
                org.historicalMonthlyBenchmarks.length > 0
                  ? org.historicalMonthlyBenchmarks
                  : def?.historicalMonthlyBenchmarks,
              expenseBudgets:
                org.expenseBudgets && org.expenseBudgets.length > 0
                  ? org.expenseBudgets
                  : def?.expenseBudgets,
              whatsappReportSchedule:
                org.whatsappReportSchedule
                  ? normalizeWhatsAppReportSchedule(
                      org.whatsappReportSchedule,
                      def?.whatsappReportSchedule || DEFAULT_WHATSAPP_REPORT_SCHEDULE
                    )
                  : def?.whatsappReportSchedule || DEFAULT_WHATSAPP_REPORT_SCHEDULE,
            };
          });
          if (!Array.isArray(parsed.whatsappReportDispatches)) {
            parsed.whatsappReportDispatches = seedState.whatsappReportDispatches;
          }
          if (!Array.isArray(parsed.collectionLogs)) {
            parsed.collectionLogs = seedState.collectionLogs || [];
          }

          // Backfill collection due dates and newly added open receivable / bank seed entries if missing
          let didBackfillCollections = false;
          const seedInvById = new Map(seedState.invoices.map((i) => [i.id, i]));
          parsed.invoices = parsed.invoices.map((inv) => {
            const defInv = seedInvById.get(inv.id);
            if (defInv && !inv.dueDate && defInv.dueDate) {
              didBackfillCollections = true;
              return {
                ...inv,
                dueDate: defInv.dueDate,
                collectionStage: inv.collectionStage || defInv.collectionStage,
                nextReminderDate: inv.nextReminderDate || defInv.nextReminderDate,
              };
            }
            return inv;
          });
          for (const seedInvId of ['inv_sal_105', 'inv_sal_106', 'inv_rkz_sal_101']) {
            if (!parsed.invoices.some((i) => i.id === seedInvId)) {
              const seedInv = seedInvById.get(seedInvId);
              if (seedInv) {
                parsed.invoices.push(seedInv);
                didBackfillCollections = true;
              }
            }
          }
          for (const seedPayId of ['pay_105', 'pay_106', 'pay_rkz_101']) {
            if (!parsed.payments.some((p) => p.id === seedPayId)) {
              const sp = seedState.payments.find((p) => p.id === seedPayId);
              if (sp) {
                parsed.payments.push(sp);
                didBackfillCollections = true;
              }
            }
          }
          for (const seedBankId of ['bank_104', 'bank_rkz_1']) {
            if (!parsed.bankTransactions.some((b) => b.id === seedBankId)) {
              const sb = seedState.bankTransactions.find((b) => b.id === seedBankId);
              if (sb) {
                parsed.bankTransactions.push(sb);
                didBackfillCollections = true;
              }
            }
          }

          const archived = autoArchiveOldRecords({
            invoices: parsed.invoices,
            reconciliations: parsed.reconciliations,
            bankTransactions: parsed.bankTransactions,
          });
          const migratedState: DatabaseState = {
            ...parsed,
            invoices: archived.invoices,
            reconciliations: archived.reconciliations,
          };
          if (
            didBackfillCollections ||
            archived.archivedInvoicesCount > 0 ||
            archived.archivedReconciliationsCount > 0
          ) {
            this.persist(migratedState);
          }
          return migratedState;
        }
      }
    } catch (err) {
      console.error('Failed to read .data/madar-ledger.json, initializing fresh seed:', err);
    }
    const fresh = createInitialSeedState('specialty_coffee');
    const archivedFresh = autoArchiveOldRecords({
      invoices: fresh.invoices,
      reconciliations: fresh.reconciliations,
      bankTransactions: fresh.bankTransactions,
    });
    const seededWithArchive: DatabaseState = {
      ...fresh,
      invoices: archivedFresh.invoices,
      reconciliations: archivedFresh.reconciliations,
    };
    this.persist(seededWithArchive);
    return seededWithArchive;
  }

  private persist(nextState: DatabaseState) {
    this.state = nextState;
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      fs.writeFileSync(DB_FILE, JSON.stringify(nextState, null, 2), 'utf-8');
    } catch (err) {
      console.error('Failed to persist ledger database:', err);
    }
  }

  getActiveOrg() {
    return (
      this.state.organizations.find((o) => o.id === this.state.activeOrgId) ||
      this.state.organizations[0]
    );
  }

  getSnapshot(orgId?: string): LedgerSnapshot {
    const activeOrg =
      (orgId && this.state.organizations.find((o) => o.id === orgId)) ||
      this.getActiveOrg();

    const id = activeOrg.id;
    const parties = this.state.parties.filter((p) => p.orgId === id);
    const items = this.state.items.filter((i) => i.orgId === id);
    const conversations = this.state.conversations
      .filter((c) => c.orgId === id)
      .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
    const messages = this.state.messages.filter((m) => m.orgId === id);
    const allOrgInvoices = this.state.invoices
      .filter((i) => i.orgId === id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const invoices = allOrgInvoices.filter((i) => !i.archivedAt);
    const archivedInvoices = allOrgInvoices.filter((i) => Boolean(i.archivedAt));

    const invoiceItems = this.state.invoiceItems.filter((ii) => ii.orgId === id);
    const payments = this.state.payments.filter((p) => p.orgId === id);
    const bankTransactions = this.state.bankTransactions.filter(
      (b) => b.orgId === id
    );
    const allOrgRecs = this.state.reconciliations.filter(
      (r) => r.orgId === id
    );
    const reconciliations = allOrgRecs.filter((r) => !r.archivedAt);
    const archivedReconciliations = allOrgRecs.filter((r) =>
      Boolean(r.archivedAt)
    );
    const alerts = this.state.alerts
      .filter((a) => a.orgId === id)
      .sort((a, b) => {
        if (a.status === 'open' && b.status !== 'open') return -1;
        if (a.status !== 'open' && b.status === 'open') return 1;
        return b.createdAt.localeCompare(a.createdAt);
      });

    const kpis = computeDashboardKpis({
      org: activeOrg,
      invoices,
      payments,
      reconciliations,
      alerts,
    });

    const whatsappReportDispatches = (this.state.whatsappReportDispatches || [])
      .filter((d) => d.orgId === id)
      .sort((a, b) => b.sentAt.localeCompare(a.sentAt));

    const collectionLogs = (this.state.collectionLogs || [])
      .filter((c) => c.orgId === id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    return {
      organization: activeOrg,
      organizations: this.state.organizations,
      parties,
      items,
      conversations,
      messages,
      invoices,
      invoiceItems,
      payments,
      bankTransactions,
      reconciliations,
      alerts,
      kpis,
      whatsappReportDispatches,
      collectionLogs,
      archivedInvoices,
      archivedReconciliations,
    };
  }

  getOrganizationIds(): string[] {
    return this.state.organizations.map((o) => o.id);
  }

  switchOrg(orgId: string) {
    const exists = this.state.organizations.some((o) => o.id === orgId);
    if (!exists) {
      throw new Error('المنشأة المطلوبة غير موجودة.');
    }
    this.persist({ ...this.state, activeOrgId: orgId });
    return this.getSnapshot();
  }

  resetSeed(activity: ActivityType = 'specialty_coffee') {
    const fresh = createInitialSeedState(activity);
    const archivedFresh = autoArchiveOldRecords({
      invoices: fresh.invoices,
      reconciliations: fresh.reconciliations,
      bankTransactions: fresh.bankTransactions,
    });
    this.persist({
      ...fresh,
      invoices: archivedFresh.invoices,
      reconciliations: archivedFresh.reconciliations,
    });
    return this.getSnapshot();
  }

  runAutoArchiveNow(now: Date = new Date()) {
    const result = autoArchiveOldRecords({
      invoices: this.state.invoices,
      reconciliations: this.state.reconciliations,
      bankTransactions: this.state.bankTransactions,
      now,
    });

    if (
      result.archivedInvoicesCount > 0 ||
      result.archivedReconciliationsCount > 0
    ) {
      this.persist({
        ...this.state,
        invoices: result.invoices,
        reconciliations: result.reconciliations,
      });
    }

    return {
      snapshot: this.getSnapshot(),
      archivedInvoicesCount: result.archivedInvoicesCount,
      archivedReconciliationsCount: result.archivedReconciliationsCount,
    };
  }

  restoreArchivedRecord(
    entityType: 'invoice' | 'reconciliation',
    id: string
  ): LedgerSnapshot {
    const next = { ...this.state };
    if (entityType === 'invoice') {
      const target = next.invoices.find((inv) => inv.id === id);
      if (!target) {
        throw new Error('الفاتورة المؤرشفة غير موجودة.');
      }
      next.invoices = next.invoices.map((inv) =>
        inv.id === id
          ? {
              ...inv,
              archivedAt: undefined,
              archiveReason: undefined,
              excludeFromAutoArchive: true,
            }
          : inv
      );
      this.persist(next);
      return this.getSnapshot(target.orgId);
    }

    const targetRec = next.reconciliations.find((rec) => rec.id === id);
    if (!targetRec) {
      throw new Error('سجل المطابقة المؤرشف غير موجود.');
    }
    next.reconciliations = next.reconciliations.map((rec) =>
      rec.id === id
        ? {
            ...rec,
            archivedAt: undefined,
            archiveReason: undefined,
            excludeFromAutoArchive: true,
          }
        : rec
    );
    this.persist(next);
    return this.getSnapshot(targetRec.orgId);
  }

  addPurchaseInvoice(params: {
    orgId: string;
    invoice: Invoice;
    items: Omit<InvoiceItem, 'id' | 'invoiceId' | 'orgId'>[];
    newAlerts: Omit<Alert, 'id' | 'orgId' | 'createdAt'>[];
  }) {
    const { orgId, invoice, items, newAlerts } = params;
    const next = { ...this.state };

    // Ensure supplier party exists
    const existingSupplier = next.parties.find(
      (p) =>
        p.orgId === orgId &&
        p.type === 'supplier' &&
        p.name.trim() === invoice.partyName.trim()
    );
    if (!existingSupplier && invoice.partyName.trim()) {
      next.parties = [
        ...next.parties,
        {
          id: invoice.partyId,
          orgId,
          type: 'supplier',
          name: invoice.partyName.trim(),
          phone: '+966500000000',
        },
      ];
    }

    const createdInvoiceItems: InvoiceItem[] = items.map((item, idx) => ({
      ...item,
      id: `ii_${Date.now()}_${idx}`,
      invoiceId: invoice.id,
      orgId,
    }));

    const createdAlerts: Alert[] = newAlerts.map((alt, idx) => ({
      ...alt,
      id: `alt_${Date.now()}_${idx}`,
      orgId,
      createdAt: new Date().toISOString(),
    }));

    next.invoices = [invoice, ...next.invoices];
    next.invoiceItems = [...next.invoiceItems, ...createdInvoiceItems];
    next.alerts = [...createdAlerts, ...next.alerts];

    this.persist(next);
    return { invoice, invoiceItems: createdInvoiceItems, alerts: createdAlerts };
  }

  decideInvoice(params: {
    invoiceId: string;
    decision: 'approved' | 'disputed';
    editedItems?: Array<{
      id: string;
      quantity: number | null;
      unitPrice: number | null;
      lineTotal: number | null;
    }>;
  }) {
    const next = { ...this.state };
    const inv = next.invoices.find((i) => i.id === params.invoiceId);
    if (!inv) {
      throw new Error('الفاتورة غير موجودة.');
    }

    if (params.editedItems && params.editedItems.length > 0) {
      next.invoiceItems = next.invoiceItems.map((ii) => {
        const edit = params.editedItems?.find((e) => e.id === ii.id);
        if (!edit) return ii;
        const computedLine =
          edit.quantity !== null && edit.unitPrice !== null
            ? round2(edit.quantity * edit.unitPrice)
            : edit.lineTotal;
        return {
          ...ii,
          quantity: edit.quantity,
          unitPrice: edit.unitPrice,
          lineTotal: computedLine,
          unclearField: undefined,
        };
      });

      const invLines = next.invoiceItems.filter((ii) => ii.invoiceId === inv.id);
      const allLinesHaveTotals = invLines.every((l) => l.lineTotal !== null);
      if (allLinesHaveTotals) {
        const subtotal = round2(
          invLines.reduce((sum, l) => sum + (l.lineTotal ?? 0), 0)
        );
        const vatAmount = round2(subtotal * 0.15);
        inv.subtotal = subtotal;
        inv.vatAmount = vatAmount;
        inv.totalAmount = round2(subtotal + vatAmount);
      }
    }

    inv.status = params.decision;
    inv.needsHumanReview = false;

    // Update catalog lastPurchaseCost when owner approves a purchase invoice
    if (inv.direction === 'purchase' && params.decision === 'approved') {
      const invLines = next.invoiceItems.filter((ii) => ii.invoiceId === inv.id);
      next.items = next.items.map((catalogItem) => {
        const line = invLines.find((l) => l.itemId === catalogItem.id);
        if (!line || line.unitPrice === null) return catalogItem;
        return {
          ...catalogItem,
          lastPurchaseCost: line.unitPrice,
          stockQty:
            line.quantity !== null
              ? catalogItem.stockQty + line.quantity
              : catalogItem.stockQty,
        };
      });
    }

    // Close related alerts
    next.alerts = next.alerts.map((a) =>
      a.entityType === 'invoice' && a.entityId === inv.id && a.status === 'open'
        ? { ...a, status: params.decision }
        : a
    );

    this.persist(next);
    return this.getSnapshot(inv.orgId);
  }

  actOnAlert(alertId: string, action: 'approve' | 'dispute' | 'resolve', note?: string) {
    const next = { ...this.state };
    const alert = next.alerts.find((a) => a.id === alertId);
    if (!alert) {
      throw new Error('التنبيه غير موجود.');
    }

    if (alert.entityType === 'invoice') {
      const decision = action === 'dispute' ? 'disputed' : 'approved';
      this.persist(next);
      return this.decideInvoice({ invoiceId: alert.entityId, decision });
    }

    if (alert.entityType === 'reconciliation') {
      const rec = next.reconciliations.find((r) => r.id === alert.entityId);
      if (rec) {
        rec.status = 'resolved';
        rec.resolutionNote =
          note ||
          (action === 'dispute'
            ? 'تم رفع اعتراض لبوابة الدفع / البنك للمراجعة'
            : 'تمت التسوية والاعتماد يدوياً');
        rec.resolvedAt = new Date().toISOString();
        next.bankTransactions = next.bankTransactions.map((tx) =>
          tx.id === rec.bankTransactionId ? { ...tx, status: 'matched' } : tx
        );
      }
    }

    alert.status =
      action === 'dispute'
        ? 'disputed'
        : action === 'approve'
        ? 'approved'
        : 'resolved';

    this.persist(next);
    return this.getSnapshot(alert.orgId);
  }

  createConversation(orgId: string, customerName: string, customerPhone: string) {
    const next = { ...this.state };
    const partyId = `cus_${Date.now()}`;
    next.parties = [
      ...next.parties,
      {
        id: partyId,
        orgId,
        type: 'customer',
        name: customerName.trim(),
        phone: customerPhone.trim() || '+966500000111',
      },
    ];
    const conv: Conversation = {
      id: `conv_${Date.now()}`,
      orgId,
      channel: 'whatsapp_sales',
      partyId,
      partyName: customerName.trim(),
      partyPhone: customerPhone.trim() || '+966500000111',
      status: 'active',
      lastMessageAt: new Date().toISOString(),
      unreadCount: 0,
    };
    next.conversations = [conv, ...next.conversations];
    this.persist(next);
    return conv;
  }

  appendSalesExchange(params: {
    conversationId: string;
    customerText: string;
    agentReplyText: string;
    guardrailNote?: string;
    needsHumanHandover?: boolean;
    invoiceToCreate?: {
      partyId: string;
      partyName: string;
      currency?: SupportedCurrency;
      exchangeRateToSar?: number;
      lines: Array<{
        itemId: string;
        description: string;
        quantity: number;
        unitPrice: number;
        originalUnitPrice?: number;
      }>;
      paymentMethod: PaymentMethod;
    };
  }) {
    const next = { ...this.state };
    const conv = next.conversations.find((c) => c.id === params.conversationId);
    if (!conv) {
      throw new Error('المحادثة غير موجودة.');
    }

    const now = Date.now();
    const customerMsg: Message = {
      id: `msg_${now}_c`,
      conversationId: conv.id,
      orgId: conv.orgId,
      sender: 'customer',
      text: params.customerText,
      timestamp: new Date(now).toISOString(),
    };

    let createdInvoice: Invoice | undefined;
    let createdPayment: Payment | undefined;

    if (params.invoiceToCreate && params.invoiceToCreate.lines.length > 0) {
      const org =
        next.organizations.find((o) => o.id === conv.orgId) || this.getActiveOrg();
      const invId = `inv_sal_${now}`;
      const invNumber = `SAL-2026-${Math.floor(200 + (now % 799))}`;
      const invCurrency: SupportedCurrency =
        params.invoiceToCreate.currency || 'SAR';
      const rateToSar = normalizeExchangeRate(
        invCurrency,
        params.invoiceToCreate.exchangeRateToSar,
        org.exchangeRates
      );

      const invoiceItems: InvoiceItem[] = params.invoiceToCreate.lines.map(
        (line, idx) => {
          const unitPriceSar = round2(line.unitPrice);
          const lineTotalSar = round2(line.quantity * unitPriceSar);
          const origUnit =
            invCurrency === 'SAR'
              ? unitPriceSar
              : round2(line.originalUnitPrice ?? unitPriceSar / rateToSar);
          const origLineTotal =
            invCurrency === 'SAR'
              ? lineTotalSar
              : round2(line.quantity * origUnit);

          return {
            id: `ii_${now}_${idx}`,
            invoiceId: invId,
            orgId: conv.orgId,
            itemId: line.itemId,
            description: line.description,
            quantity: line.quantity,
            unitPrice: unitPriceSar,
            currency: invCurrency,
            originalUnitPrice: origUnit,
            lineTotal: lineTotalSar,
            originalLineTotal: origLineTotal,
          };
        }
      );

      const subtotal = round2(
        invoiceItems.reduce((sum, li) => sum + (li.lineTotal ?? 0), 0)
      );
      const vatAmount = round2(subtotal * org.vatRate);
      const totalAmount = round2(subtotal + vatAmount);

      const originalSubtotal =
        invCurrency === 'SAR'
          ? subtotal
          : round2(
              invoiceItems.reduce(
                (sum, li) => sum + (li.originalLineTotal ?? 0),
                0
              )
            );
      const originalVatAmount =
        invCurrency === 'SAR'
          ? vatAmount
          : round2(originalSubtotal * org.vatRate);
      const originalTotalAmount =
        invCurrency === 'SAR'
          ? totalAmount
          : round2(originalSubtotal + originalVatAmount);

      createdInvoice = {
        id: invId,
        orgId: conv.orgId,
        direction: 'sales',
        invoiceNumber: invNumber,
        partyId: params.invoiceToCreate.partyId,
        partyName: params.invoiceToCreate.partyName,
        issueDate: new Date().toISOString().slice(0, 10),
        currency: invCurrency,
        exchangeRateToSar: rateToSar,
        subtotal,
        vatAmount,
        totalAmount,
        originalSubtotal,
        originalVatAmount,
        originalTotalAmount,
        status: 'awaiting_payment',
        source: 'sales_agent',
        hasVariance: false,
        needsHumanReview: false,
        paymentLinkUrl: `https://pay.madar.sa/inv/${invNumber}`,
        createdAt: new Date(now).toISOString(),
      };

      const settlement = calculateGatewaySettlement(
        totalAmount,
        params.invoiceToCreate.paymentMethod,
        org.vatRate
      );

      createdPayment = {
        id: `pay_${now}`,
        orgId: conv.orgId,
        invoiceId: invId,
        invoiceNumber: invNumber,
        partyName: params.invoiceToCreate.partyName,
        method: params.invoiceToCreate.paymentMethod,
        currency: invCurrency,
        exchangeRateToSar: rateToSar,
        originalGrossAmount: originalTotalAmount,
        grossAmount: totalAmount,
        ...settlement,
        status: 'pending',
        settlementBatchRef: `BATCH-${invNumber}`,
      };

      next.invoices = [createdInvoice, ...next.invoices];
      next.invoiceItems = [...next.invoiceItems, ...invoiceItems];
      next.payments = [createdPayment, ...next.payments];
    }

    const agentMsg: Message = {
      id: `msg_${now}_a`,
      conversationId: conv.id,
      orgId: conv.orgId,
      sender: 'agent',
      text: params.agentReplyText,
      timestamp: new Date(now + 1000).toISOString(),
      linkedInvoiceId: createdInvoice?.id,
      linkedPaymentId: createdPayment?.id,
      guardrailNote: params.guardrailNote,
    };

    if (params.needsHumanHandover) {
      conv.status = 'handover';
      const handoverAlert: Alert = {
        id: `alt_${now}_ho`,
        orgId: conv.orgId,
        type: 'human_handover',
        severity: 'medium',
        title: `طلب تدخل بشري في محادثة ${conv.partyName}`,
        description: `العميل طلب استثناءً يتجاوز صلاحية وكيل المبيعات: "${params.customerText.slice(0, 90)}"`,
        entityType: 'conversation',
        entityId: conv.id,
        status: 'open',
        createdAt: new Date(now).toISOString(),
      };
      next.alerts = [handoverAlert, ...next.alerts];
    }

    conv.lastMessageAt = agentMsg.timestamp;
    conv.unreadCount = 0;

    next.messages = [...next.messages, customerMsg, agentMsg];
    this.persist(next);
    return {
      snapshot: this.getSnapshot(conv.orgId),
      createdInvoice,
      createdPayment,
    };
  }

  simulatePaymentPaid(paymentId: string, method?: PaymentMethod) {
    const next = { ...this.state };
    const pay = next.payments.find((p) => p.id === paymentId);
    if (!pay) {
      throw new Error('سجل الدفع غير موجود.');
    }
    const org =
      next.organizations.find((o) => o.id === pay.orgId) || this.getActiveOrg();
    if (method && method !== pay.method) {
      const recalc = calculateGatewaySettlement(
        pay.grossAmount,
        method,
        org.vatRate
      );
      pay.method = method;
      pay.gatewayFee = recalc.gatewayFee;
      pay.feeVat = recalc.feeVat;
      pay.netExpected = recalc.netExpected;
    }

    pay.status = 'paid_unsettled';
    pay.paidAt = new Date().toISOString();

    next.invoices = next.invoices.map((inv) =>
      inv.id === pay.invoiceId ? { ...inv, status: 'paid' } : inv
    );

    // Deduct stock on paid sales invoice
    const soldLines = next.invoiceItems.filter(
      (ii) => ii.invoiceId === pay.invoiceId
    );
    next.items = next.items.map((item) => {
      const line = soldLines.find((l) => l.itemId === item.id);
      if (!line || !line.quantity) return item;
      return { ...item, stockQty: Math.max(0, item.stockQty - line.quantity) };
    });

    // Append confirmation message to conversation if linked
    const linkedMsg = next.messages.find((m) => m.linkedPaymentId === pay.id);
    if (linkedMsg) {
      const confirmMsg: Message = {
        id: `msg_${Date.now()}_paid`,
        conversationId: linkedMsg.conversationId,
        orgId: pay.orgId,
        sender: 'agent',
        text: `تم استلام السداد بنجاح للفاتورة ${pay.invoiceNumber} بمبلغ ${pay.grossAmount.toFixed(2)} ر.س. شكراً لتعاملكم معنا، وجارٍ تجهيز الطلب.`,
        timestamp: new Date().toISOString(),
        guardrailNote: 'تم تحديث حالة الفاتورة والدفعة تلقائياً إلى مدفوعة',
      };
      next.messages = [...next.messages, confirmMsg];
    }

    this.persist(next);
    return this.getSnapshot(pay.orgId);
  }

  importBankTransactions(
    orgId: string,
    rows: Array<{
      bankName: string;
      reference: string;
      valueDate: string;
      description: string;
      creditAmount: number;
      currency?: SupportedCurrency;
      exchangeRateToSar?: number;
      originalCreditAmount?: number;
    }>
  ) {
    const next = { ...this.state };
    const org =
      next.organizations.find((o) => o.id === orgId) || this.getActiveOrg();

    const createdTxs: BankTransaction[] = rows.map((row, idx) => {
      const txCurrency: SupportedCurrency = row.currency || 'SAR';
      const rateToSar = normalizeExchangeRate(
        txCurrency,
        row.exchangeRateToSar,
        org.exchangeRates
      );
      const originalAmount = round2(
        Number(row.originalCreditAmount ?? row.creditAmount) || 0
      );
      const creditSar =
        row.originalCreditAmount !== undefined || txCurrency !== 'SAR'
          ? convertToSar(originalAmount, txCurrency, rateToSar, org.exchangeRates)
          : round2(Number(row.creditAmount) || 0);

      return {
        id: `bank_${Date.now()}_${idx}`,
        orgId,
        bankName: row.bankName || 'مصرف الراجحي',
        reference: row.reference || `REF-${Date.now()}-${idx}`,
        valueDate: row.valueDate || new Date().toISOString().slice(0, 10),
        description: row.description,
        currency: txCurrency,
        exchangeRateToSar: rateToSar,
        originalCreditAmount: originalAmount,
        creditAmount: creditSar,
        status: 'unmatched',
      };
    });

    const allBankTxs = [...createdTxs, ...next.bankTransactions];
    const { newReconciliations, updatedBankTransactions } =
      reconcileBankWithPayments(
        orgId,
        allBankTxs,
        next.payments,
        next.reconciliations
      );

    // Mark matched payments as settled
    const newlyMatchedPaymentIds = new Set(
      newReconciliations
        .filter((r) => r.status === 'matched' && r.paymentId)
        .map((r) => r.paymentId as string)
    );
    next.payments = next.payments.map((p) =>
      newlyMatchedPaymentIds.has(p.id) ? { ...p, status: 'settled' } : p
    );

    // Create alerts for unmatched or fee variance
    const newAlerts: Alert[] = newReconciliations
      .filter((r) => r.status === 'unmatched' || r.status === 'fee_variance')
      .map((r, idx) => ({
        id: `alt_rec_${Date.now()}_${idx}`,
        orgId,
        type: r.status === 'fee_variance' ? 'fee_variance' : 'unmatched_deposit',
        severity: r.status === 'unmatched' ? 'high' : 'medium',
        title:
          r.status === 'fee_variance'
            ? `فرق رسوم تسوية بنكية بمقدار ${Math.abs(r.variance).toFixed(2)} ر.س`
            : `إيداع بنكي غير مطابق بمبلغ ${r.bankCredit.toFixed(2)} ر.س`,
        description:
          r.status === 'fee_variance'
            ? `الإيداع (${r.bankCredit.toFixed(2)} ر.س) يختلف عن الصافي المتوقع (${r.netExpected.toFixed(2)} ر.س).`
            : `لم يتم العثور على فاتورة مبيعات أو دفعة مطابقة للإيداع البنكي.`,
        entityType: 'reconciliation',
        entityId: r.id,
        status: 'open',
        amountImpact: Math.abs(r.variance),
        createdAt: new Date().toISOString(),
      }));

    next.bankTransactions = updatedBankTransactions;
    next.reconciliations = [...newReconciliations, ...next.reconciliations];
    next.alerts = [...newAlerts, ...next.alerts];

    this.persist(next);
    return this.getSnapshot(orgId);
  }

  resolveReconciliation(recId: string, resolutionNote: string) {
    const next = { ...this.state };
    const rec = next.reconciliations.find((r) => r.id === recId);
    if (!rec) {
      throw new Error('سجل المطابقة غير موجود.');
    }
    rec.status = 'resolved';
    rec.resolutionNote = resolutionNote || 'تمت التسوية يدوياً من لوحة المطابقة';
    rec.resolvedAt = new Date().toISOString();

    next.bankTransactions = next.bankTransactions.map((tx) =>
      tx.id === rec.bankTransactionId ? { ...tx, status: 'matched' } : tx
    );

    if (rec.paymentId) {
      next.payments = next.payments.map((p) =>
        p.id === rec.paymentId ? { ...p, status: 'settled' } : p
      );
    }

    next.alerts = next.alerts.map((a) =>
      a.entityType === 'reconciliation' &&
      a.entityId === rec.id &&
      a.status === 'open'
        ? { ...a, status: 'resolved' }
        : a
    );

    this.persist(next);
    return this.getSnapshot(rec.orgId);
  }

  private normalizeExpenseBudgets(
    rawBudgets: ExpenseBudgetCategory[]
  ): ExpenseBudgetCategory[] {
    const validTypes: ExpenseBudgetSourceType[] = [
      'purchases',
      'gateway_fees',
      'operating',
    ];
    return rawBudgets
      .map((b, idx) => {
        const name = (b.name || '').trim();
        if (!name) return null;
        const sourceType: ExpenseBudgetSourceType = validTypes.includes(
          b.sourceType
        )
          ? b.sourceType
          : 'purchases';
        const monthlyLimitSar =
          typeof b.monthlyLimitSar === 'number' &&
          Number.isFinite(b.monthlyLimitSar)
            ? Math.max(0, round2(b.monthlyLimitSar))
            : 0;
        const keywords = Array.isArray(b.keywords)
          ? b.keywords
              .map((k) => String(k).trim())
              .filter((k) => k.length > 0)
          : [];
        const manualActualSar =
          sourceType === 'operating' &&
          typeof b.manualActualSar === 'number' &&
          Number.isFinite(b.manualActualSar)
            ? Math.max(0, round2(b.manualActualSar))
            : undefined;
        const id =
          (b.id || '').trim() || `bgt_custom_${Date.now()}_${idx + 1}`;
        return {
          id,
          name,
          monthlyLimitSar,
          sourceType,
          keywords,
          ...(manualActualSar !== undefined ? { manualActualSar } : {}),
        };
      })
      .filter((x): x is ExpenseBudgetCategory => x !== null);
  }

  updateExpenseBudgets(
    orgId: string,
    expenseBudgets: ExpenseBudgetCategory[]
  ): LedgerSnapshot {
    const normalized = this.normalizeExpenseBudgets(expenseBudgets);
    const next = { ...this.state };
    next.organizations = next.organizations.map((org) =>
      org.id === orgId ? { ...org, expenseBudgets: normalized } : org
    );
    this.persist(next);
    return this.getSnapshot(orgId);
  }

  updateWhatsAppReportSchedule(
    orgId: string,
    rawSchedule: Partial<WhatsAppReportSchedule>
  ): LedgerSnapshot {
    const existingOrg = this.state.organizations.find((o) => o.id === orgId);
    if (!existingOrg) {
      throw new Error('المنشأة المطلوبة غير موجودة.');
    }
    const normalized = normalizeWhatsAppReportSchedule(
      rawSchedule,
      existingOrg.whatsappReportSchedule || DEFAULT_WHATSAPP_REPORT_SCHEDULE
    );
    if (!isValidWhatsAppPhone(normalized.cfoPhone)) {
      throw new Error(
        'يرجى إدخال رقم واتساب صالح للمدير المالي بصيغة دولية (مثل +966501234567).'
      );
    }

    const next = { ...this.state };
    next.organizations = next.organizations.map((org) =>
      org.id === orgId ? { ...org, whatsappReportSchedule: normalized } : org
    );
    this.persist(next);
    return this.getSnapshot(orgId);
  }

  recordWhatsAppReportDispatch(dispatch: WhatsAppReportDispatch): LedgerSnapshot {
    const nextList = [
      dispatch,
      ...(this.state.whatsappReportDispatches || []),
    ].slice(0, 60);

    const lastStatus: WhatsAppReportSchedule['lastStatus'] =
      dispatch.status === 'failed'
        ? 'failed'
        : dispatch.deliveryChannel === 'whatsapp_cloud_api'
        ? 'sent_cloud_api'
        : 'recorded_preview';

    const next = {
      ...this.state,
      whatsappReportDispatches: nextList,
      organizations: this.state.organizations.map((org) => {
        if (org.id !== dispatch.orgId) return org;
        const base =
          org.whatsappReportSchedule || DEFAULT_WHATSAPP_REPORT_SCHEDULE;
        return {
          ...org,
          whatsappReportSchedule: {
            ...base,
            lastSentAt: dispatch.sentAt,
            lastStatus,
            lastError: dispatch.errorDetail,
          },
        };
      }),
    };

    this.persist(next);
    return this.getSnapshot(dispatch.orgId);
  }

  updateSettings(params: {
    orgId: string;
    name?: string;
    activityLabel?: string;
    vatNumber?: string;
    maxDiscountPct?: number;
    currency?: SupportedCurrency;
    exchangeRates?: Partial<ExchangeRatesToSar>;
    phone?: string;
    email?: string;
    address?: string;
    website?: string;
    logoDataUrl?: string;
    expenseBudgets?: ExpenseBudgetCategory[];
    itemUpdates?: Array<{
      id: string;
      sellingPrice: number;
      minAllowedPrice: number;
    }>;
  }) {
    const next = { ...this.state };
    next.organizations = next.organizations.map((org) => {
      if (org.id !== params.orgId) return org;
      const mergedRates: ExchangeRatesToSar = {
        ...DEFAULT_EXCHANGE_RATES,
        ...(org.exchangeRates || {}),
        ...(params.exchangeRates || {}),
        SAR: 1,
      };
      mergedRates.USD = normalizeExchangeRate('USD', mergedRates.USD);
      mergedRates.EUR = normalizeExchangeRate('EUR', mergedRates.EUR);

      return {
        ...org,
        name: params.name?.trim() || org.name,
        activityLabel: params.activityLabel?.trim() || org.activityLabel,
        vatNumber: params.vatNumber?.trim() || org.vatNumber,
        currency: params.currency || org.currency || 'SAR',
        exchangeRates: mergedRates,
        phone:
          params.phone !== undefined ? params.phone.trim() || undefined : org.phone,
        email:
          params.email !== undefined ? params.email.trim() || undefined : org.email,
        address:
          params.address !== undefined
            ? params.address.trim() || undefined
            : org.address,
        website:
          params.website !== undefined
            ? params.website.trim() || undefined
            : org.website,
        logoDataUrl:
          params.logoDataUrl !== undefined
            ? params.logoDataUrl || undefined
            : org.logoDataUrl,
        expenseBudgets:
          params.expenseBudgets !== undefined
            ? this.normalizeExpenseBudgets(params.expenseBudgets)
            : org.expenseBudgets,
        maxDiscountPct:
          typeof params.maxDiscountPct === 'number'
            ? Math.max(0, Math.min(50, params.maxDiscountPct))
            : org.maxDiscountPct,
      };
    });

    if (params.itemUpdates && params.itemUpdates.length > 0) {
      next.items = next.items.map((item) => {
        const upd = params.itemUpdates?.find((u) => u.id === item.id);
        if (!upd) return item;
        const safeSelling = Math.max(1, round2(upd.sellingPrice));
        const safeMin = Math.min(safeSelling, Math.max(1, round2(upd.minAllowedPrice)));
        return {
          ...item,
          sellingPrice: safeSelling,
          minAllowedPrice: safeMin,
        };
      });
    }

    this.persist(next);
    return this.getSnapshot(params.orgId);
  }

  private ensureCustomerConversation(
    next: DatabaseState,
    orgId: string,
    partyId: string,
    partyName: string,
    partyPhone: string
  ): Conversation {
    const existing = next.conversations.find(
      (c) => c.orgId === orgId && (c.partyId === partyId || c.partyName === partyName)
    );
    if (existing) return existing;

    const created: Conversation = {
      id: `conv_col_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      orgId,
      channel: 'whatsapp_sales',
      partyId,
      partyName,
      partyPhone: partyPhone || '+966500000111',
      status: 'active',
      lastMessageAt: new Date().toISOString(),
      unreadCount: 0,
    };
    next.conversations = [created, ...next.conversations];
    return created;
  }

  dispatchCollectionReminders(params: {
    orgId: string;
    invoiceIds?: string[];
    referenceDate?: string;
  }) {
    const refDate = params.referenceDate || '2026-12-22';
    const snapshot = this.getSnapshot(params.orgId);
    const queue = buildCollectionQueue(snapshot, refDate);
    const targets =
      params.invoiceIds && params.invoiceIds.length > 0
        ? queue.filter((q) => params.invoiceIds!.includes(q.invoiceId))
        : queue;

    if (targets.length === 0) {
      return { snapshot, dispatchedCount: 0 };
    }

    const next = { ...this.state };
    const nowIso = new Date().toISOString();
    const newLogs: CollectionLogEntry[] = [];
    const newMessages: Message[] = [];

    for (const item of targets) {
      const conv = this.ensureCustomerConversation(
        next,
        snapshot.organization.id,
        item.partyId,
        item.customerName,
        item.customerPhone
      );

      const msg: Message = {
        id: `msg_col_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
        conversationId: conv.id,
        orgId: snapshot.organization.id,
        sender: 'agent',
        text: item.recommendedMessage,
        timestamp: nowIso,
        linkedInvoiceId: item.invoiceId,
        linkedPaymentId: item.paymentId,
        guardrailNote: `وكيل التحصيل الاستباقي · ${item.stageLabelAr}`,
      };
      newMessages.push(msg);
      conv.lastMessageAt = nowIso;

      next.invoices = next.invoices.map((inv) => {
        if (inv.id !== item.invoiceId) return inv;
        const stageInfo = resolveCollectionStageForInvoice(
          inv,
          refDate,
          snapshot.organization.name
        );
        return {
          ...inv,
          dueDate: stageInfo.dueDate,
          collectionStage: stageInfo.stage,
          lastReminderAt: nowIso,
          nextReminderDate: stageInfo.nextReminderDate,
        };
      });

      newLogs.push({
        id: `clog_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
        orgId: snapshot.organization.id,
        invoiceId: item.invoiceId,
        invoiceNumber: item.invoiceNumber,
        customerName: item.customerName,
        customerPhone: item.customerPhone,
        eventType: 'reminder_sent',
        stage: item.stage,
        channel: 'whatsapp',
        messageText: item.recommendedMessage,
        scheduledNextDate: item.nextReminderDate,
        amountSar: item.amountSar,
        createdAt: nowIso,
      });
    }

    next.messages = [...next.messages, ...newMessages];
    next.collectionLogs = [...newLogs, ...(next.collectionLogs || [])].slice(0, 120);
    this.persist(next);

    return {
      snapshot: this.getSnapshot(snapshot.organization.id),
      dispatchedCount: targets.length,
    };
  }

  applyCollectionReplyAction(params: {
    orgId: string;
    invoiceId: string;
    customerText: string;
    parsedReply: CollectionReplyParsed;
    referenceDate?: string;
  }) {
    const refDate = params.referenceDate || '2026-12-22';
    const next = { ...this.state };
    const inv = next.invoices.find(
      (i) => i.id === params.invoiceId && i.orgId === params.orgId
    );
    if (!inv) {
      throw new Error('الفاتورة المطلوبة غير موجودة.');
    }

    const party = next.parties.find((p) => p.id === inv.partyId);
    const phone = party?.phone || '+966500000111';
    const conv = this.ensureCustomerConversation(
      next,
      inv.orgId,
      inv.partyId,
      inv.partyName,
      phone
    );
    const payment = next.payments.find((p) => p.invoiceId === inv.id);

    const nowMs = Date.now();
    const customerMsg: Message = {
      id: `msg_col_c_${nowMs}`,
      conversationId: conv.id,
      orgId: inv.orgId,
      sender: 'customer',
      text: params.customerText.trim(),
      timestamp: new Date(nowMs).toISOString(),
      linkedInvoiceId: inv.id,
    };

    const paymentLink =
      inv.paymentLinkUrl || `https://pay.madar.sa/inv/${inv.invoiceNumber}`;
    let effectiveReply = params.parsedReply.replyText;
    let eventType: CollectionLogEntry['eventType'] = 'reminder_sent';
    let nextStage = inv.collectionStage || 'due_day_link';
    let scheduledNextDate = inv.nextReminderDate;

    if (params.parsedReply.intent === 'promise_to_pay') {
      const promisedDate =
        params.parsedReply.promisedDate ||
        resolveArabicWeekdayPromiseDate(params.customerText, refDate);
      if (promisedDate) {
        inv.promisedPayDate = promisedDate;
        inv.nextReminderDate = promisedDate;
        inv.collectionStage = 'promised';
        inv.collectionNotes = `وعد بالسداد بتاريخ ${promisedDate} (${params.customerText.slice(0, 80)})`;
        nextStage = 'promised';
        scheduledNextDate = promisedDate;
        eventType = 'promise_scheduled';
        if (!effectiveReply.includes(promisedDate)) {
          effectiveReply = `${effectiveReply}\n📅 تم جدولة التذكير القادم تلقائياً بتاريخ ${promisedDate}.`;
        }
      }
    } else if (params.parsedReply.intent === 'resend_invoice') {
      eventType = 'invoice_resent';
      if (!effectiveReply.includes(paymentLink)) {
        effectiveReply = `${effectiveReply}\n📄 الفاتورة: ${inv.invoiceNumber} · المبلغ: ${round2(inv.totalAmount ?? 0).toFixed(2)} ر.س\n🔗 رابط السداد الفوري: ${paymentLink}`;
      }
    }

    const agentMsg: Message = {
      id: `msg_col_a_${nowMs}`,
      conversationId: conv.id,
      orgId: inv.orgId,
      sender: 'agent',
      text: effectiveReply,
      timestamp: new Date(nowMs + 500).toISOString(),
      linkedInvoiceId: inv.id,
      linkedPaymentId: payment?.id,
      guardrailNote:
        eventType === 'promise_scheduled'
          ? `جدولة تلقائية ليوم ${scheduledNextDate}`
          : eventType === 'invoice_resent'
          ? 'إعادة إرسال آلية للفاتورة ورابط السداد'
          : 'رد آلي من وكيل التحصيل',
    };

    conv.lastMessageAt = agentMsg.timestamp;
    next.messages = [...next.messages, customerMsg, agentMsg];

    const logEntry: CollectionLogEntry = {
      id: `clog_rep_${nowMs}`,
      orgId: inv.orgId,
      invoiceId: inv.id,
      invoiceNumber: inv.invoiceNumber,
      customerName: inv.partyName,
      customerPhone: phone,
      eventType,
      stage: nextStage,
      channel: 'whatsapp',
      messageText: effectiveReply,
      scheduledNextDate,
      amountSar: round2(inv.totalAmount ?? inv.subtotal ?? 0),
      createdAt: agentMsg.timestamp,
    };

    next.collectionLogs = [logEntry, ...(next.collectionLogs || [])].slice(0, 120);
    this.persist(next);

    return {
      snapshot: this.getSnapshot(inv.orgId),
      eventType,
      promisedPayDate: inv.promisedPayDate || null,
      agentReplyText: effectiveReply,
    };
  }

  settleInvoiceFromVerifiedBankReceipt(params: {
    orgId: string;
    extractedReceipt: ExtractedBankReceiptPayload;
    matchResult: BankReceiptMatchResult;
    attachmentName?: string;
    targetInvoiceId?: string;
  }) {
    const next = { ...this.state };
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    const refInvoice =
      params.matchResult.invoice ||
      next.invoices.find(
        (i) => i.id === params.targetInvoiceId && i.orgId === params.orgId
      ) ||
      next.invoices.find(
        (i) =>
          i.orgId === params.orgId &&
          i.direction === 'sales' &&
          i.status === 'awaiting_payment'
      );

    const party = refInvoice
      ? next.parties.find((p) => p.id === refInvoice.partyId)
      : undefined;
    const customerName =
      refInvoice?.partyName ||
      params.extractedReceipt.senderName ||
      'عميل واتساب';
    const customerPhone = party?.phone || '+966500000111';
    const conv = this.ensureCustomerConversation(
      next,
      params.orgId,
      refInvoice?.partyId || `cus_rcpt_${nowMs}`,
      customerName,
      customerPhone
    );

    const customerAttachmentMsg: Message = {
      id: `msg_rcpt_c_${nowMs}`,
      conversationId: conv.id,
      orgId: params.orgId,
      sender: 'customer',
      text: `تم التحويل البنكي بمبلغ ${params.extractedReceipt.amountSar ?? 'غير محدد'} ر.س (مرجع: ${params.extractedReceipt.bankReference || 'مرفق بالصورة'}).`,
      attachmentName: params.attachmentName || 'bank_transfer_receipt.png',
      attachmentType: 'image',
      timestamp: nowIso,
      linkedInvoiceId: refInvoice?.id,
    };

    if (
      params.matchResult.matched &&
      params.matchResult.invoice &&
      params.matchResult.bankTransaction
    ) {
      const matchedInv = params.matchResult.invoice;
      const matchedBank = params.matchResult.bankTransaction;
      const org =
        next.organizations.find((o) => o.id === params.orgId) ||
        this.getActiveOrg();

      next.invoices = next.invoices.map((inv) =>
        inv.id === matchedInv.id
          ? {
              ...inv,
              status: 'paid',
              collectionStage: 'settled',
              collectionNotes: `مطابقة فورية عبر إيصال واتساب (${matchedBank.reference})`,
            }
          : inv
      );

      let settledPaymentId = params.matchResult.payment?.id;
      if (settledPaymentId) {
        next.payments = next.payments.map((p) =>
          p.id === settledPaymentId
            ? {
                ...p,
                status: 'settled',
                paidAt: nowIso,
                settlementBatchRef: matchedBank.reference,
              }
            : p
        );
      } else {
        const calc = calculateGatewaySettlement(
          matchedBank.creditAmount,
          'bank_transfer',
          org.vatRate
        );
        const createdPay: Payment = {
          id: `pay_rcpt_${nowMs}`,
          orgId: params.orgId,
          invoiceId: matchedInv.id,
          invoiceNumber: matchedInv.invoiceNumber,
          partyName: matchedInv.partyName,
          method: 'bank_transfer',
          grossAmount: matchedBank.creditAmount,
          ...calc,
          status: 'settled',
          paidAt: nowIso,
          settlementBatchRef: matchedBank.reference,
        };
        settledPaymentId = createdPay.id;
        next.payments = [createdPay, ...next.payments];
      }

      next.bankTransactions = next.bankTransactions.map((tx) =>
        tx.id === matchedBank.id ? { ...tx, status: 'matched' } : tx
      );

      let existingRec = next.reconciliations.find(
        (r) => r.orgId === params.orgId && r.bankTransactionId === matchedBank.id
      );
      if (existingRec) {
        existingRec.status = 'matched';
        existingRec.paymentId = settledPaymentId;
        existingRec.grossAmount = matchedBank.creditAmount;
        existingRec.netExpected = matchedBank.creditAmount;
        existingRec.variance = 0;
        existingRec.resolutionNote =
          'مطابقة فورية عبر وكيل التحصيل الذكي من صورة الإيصال';
        existingRec.resolvedAt = nowIso;
      } else {
        const newRec: Reconciliation = {
          id: `rec_rcpt_${nowMs}`,
          orgId: params.orgId,
          paymentId: settledPaymentId,
          bankTransactionId: matchedBank.id,
          grossAmount: matchedBank.creditAmount,
          gatewayFee: 0,
          feeVat: 0,
          netExpected: matchedBank.creditAmount,
          bankCredit: matchedBank.creditAmount,
          variance: 0,
          status: 'matched',
          resolutionNote: 'مطابقة فورية من إيصال واتساب',
          resolvedAt: nowIso,
        };
        existingRec = newRec;
        next.reconciliations = [newRec, ...next.reconciliations];
      }

      if (existingRec) {
        next.alerts = next.alerts.map((a) =>
          a.entityType === 'reconciliation' &&
          a.entityId === existingRec!.id &&
          a.status === 'open'
            ? { ...a, status: 'resolved' }
            : a
        );
      }

      const agentReceiptMsg: Message = {
        id: `msg_rcpt_a_${nowMs}`,
        conversationId: conv.id,
        orgId: params.orgId,
        sender: 'agent',
        text: params.matchResult.officialReceiptText,
        timestamp: new Date(nowMs + 500).toISOString(),
        linkedInvoiceId: matchedInv.id,
        linkedPaymentId: settledPaymentId,
        guardrailNote: `تم التحقق وإغلاق الفاتورة ${matchedInv.invoiceNumber} تلقائياً`,
      };

      conv.lastMessageAt = agentReceiptMsg.timestamp;
      next.messages = [...next.messages, customerAttachmentMsg, agentReceiptMsg];

      const logEntry: CollectionLogEntry = {
        id: `clog_match_${nowMs}`,
        orgId: params.orgId,
        invoiceId: matchedInv.id,
        invoiceNumber: matchedInv.invoiceNumber,
        customerName: matchedInv.partyName,
        customerPhone,
        eventType: 'receipt_matched',
        stage: 'settled',
        channel: 'whatsapp',
        messageText: params.matchResult.officialReceiptText,
        bankReference: matchedBank.reference,
        amountSar: matchedBank.creditAmount,
        createdAt: agentReceiptMsg.timestamp,
      };
      next.collectionLogs = [logEntry, ...(next.collectionLogs || [])].slice(
        0,
        120
      );

      this.persist(next);
      return this.getSnapshot(params.orgId);
    }

    const mismatchMsgText =
      params.matchResult.discrepancyReason ||
      'تعذر مطابقة إيصال التحويل مع كشف الحساب البنكي حتى الآن.';
    const agentMismatchMsg: Message = {
      id: `msg_rcpt_m_${nowMs}`,
      conversationId: conv.id,
      orgId: params.orgId,
      sender: 'agent',
      text: mismatchMsgText,
      timestamp: new Date(nowMs + 500).toISOString(),
      linkedInvoiceId: refInvoice?.id,
      guardrailNote: 'بانتظار انعكاس الحوالة في البنك',
    };
    conv.lastMessageAt = agentMismatchMsg.timestamp;
    next.messages = [...next.messages, customerAttachmentMsg, agentMismatchMsg];

    const mismatchLog: CollectionLogEntry = {
      id: `clog_mm_${nowMs}`,
      orgId: params.orgId,
      invoiceId: refInvoice?.id || 'unmatched',
      invoiceNumber: refInvoice?.invoiceNumber || 'غير محدد',
      customerName,
      customerPhone,
      eventType: 'receipt_mismatch',
      stage: refInvoice?.collectionStage || 'due_day_link',
      channel: 'whatsapp',
      messageText: mismatchMsgText,
      bankReference: params.extractedReceipt.bankReference || undefined,
      amountSar: params.extractedReceipt.amountSar ?? undefined,
      createdAt: agentMismatchMsg.timestamp,
    };
    next.collectionLogs = [mismatchLog, ...(next.collectionLogs || [])].slice(
      0,
      120
    );

    this.persist(next);
    return this.getSnapshot(params.orgId);
  }
}

export const ledgerStore = new LedgerStore();
