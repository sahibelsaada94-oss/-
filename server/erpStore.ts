import fs from 'fs';
import path from 'path';
import {
  applyWarehouseMovementToBalances,
  buildOfflinePosOrder,
  buildStocktakeResult,
  computeConsolidatedStatements,
  computeContractingClaimTotals,
  computeMonthlyDepreciationSar,
  computePayrollRunLines,
  computePosShiftCashVariance,
  computeLoyaltyAdjustment,
  deterministicHexDigest,
  formatEssVerificationNote,
  generateZatcaPhase2Payload,
  isJournalEntryBalanced,
} from '../src/lib/erpEngine';
import { buildSeedErpStateForOrg } from '../src/lib/erpSeedData';
import { round2 } from '../src/lib/ledgerEngine';
import type {
  AccountType,
  AiExpenseRecord,
  ApprovalRequestItem,
  ApprovalRequestKind,
  AttendanceLog,
  AttendanceMethod,
  BookingAppointment,
  ConsolidatedStatementsSummary,
  ContractingClaim,
  CostCenter,
  ECommercePlatform,
  ErpModuleKey,
  FixedAsset,
  FleetRentalVehicle,
  HostingDeploymentConfig,
  HrRequest,
  ItemInventoryMeta,
  JournalEntry,
  JournalLine,
  LedgerAccount,
  MaintenanceTask,
  MarketingCampaign,
  OrgErpState,
  PosOrder,
  PosQuotation,
  PosShift,
  PriceListKey,
  ProductionOrder,
  ProjectTimeLog,
  PurchaseOrder,
  RecurringInvoiceTemplate,
  RentalUnit,
  StockMovement,
  WorkOrder,
  ZatcaDocumentKind,
  ZatcaInvoiceType,
  ZatcaPhase,
} from '../src/types/erp';
import type { SupportedCurrency } from '../src/types/ledger';
import { ledgerStore } from './store';

const DATA_DIR = path.resolve(process.cwd(), '.data');
const ERP_DB_FILE = path.join(DATA_DIR, 'madar-erp.json');

interface ErpDatabase {
  byOrg: Record<string, OrgErpState>;
}

class ErpStore {
  private db: ErpDatabase;

  constructor() {
    this.db = this.loadFromDisk();
  }

  private loadFromDisk(): ErpDatabase {
    try {
      if (fs.existsSync(ERP_DB_FILE)) {
        const raw = fs.readFileSync(ERP_DB_FILE, 'utf-8');
        const parsed = JSON.parse(raw) as ErpDatabase;
        if (parsed && parsed.byOrg && typeof parsed.byOrg === 'object') {
          return parsed;
        }
      }
    } catch (err) {
      console.error('Failed to read .data/madar-erp.json, initializing fresh ERP seed:', err);
    }
    return { byOrg: {} };
  }

  private persist(next: ErpDatabase) {
    this.db = next;
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      fs.writeFileSync(ERP_DB_FILE, JSON.stringify(next, null, 2), 'utf-8');
    } catch (err) {
      console.error('Failed to persist ERP database:', err);
    }
  }

  ensureOrg(orgId?: string): OrgErpState {
    const snap = ledgerStore.getSnapshot(orgId);
    const id = snap.organization.id;
    const existing = this.db.byOrg[id];
    if (existing) {
      const needsBackfill =
        !Array.isArray(existing.recurringInvoices) ||
        !Array.isArray(existing.posShifts) ||
        !Array.isArray(existing.posQuotations) ||
        !Array.isArray(existing.bomRecipes) ||
        !Array.isArray(existing.productionOrders) ||
        !Array.isArray(existing.maintenanceTasks) ||
        !Array.isArray(existing.marketingCampaigns) ||
        !Array.isArray(existing.contractingClaims) ||
        !Array.isArray(existing.fleetVehicles) ||
        !Array.isArray(existing.factoryLines) ||
        !Array.isArray(existing.hostingConfig ? [existing.hostingConfig] : []) ||
        !existing.hostingConfig ||
        !Array.isArray(existing.bankConnections) ||
        !Array.isArray(existing.approvalRequests);

      if (!needsBackfill) {
        return existing;
      }

      const seededDefaults = buildSeedErpStateForOrg({
        org: snap.organization,
        parties: snap.parties,
        items: snap.items,
        invoices: snap.invoices,
      });

      const patched: OrgErpState = {
        ...seededDefaults,
        ...existing,
        recurringInvoices: Array.isArray(existing.recurringInvoices)
          ? existing.recurringInvoices
          : seededDefaults.recurringInvoices,
        posShifts: Array.isArray(existing.posShifts)
          ? existing.posShifts
          : seededDefaults.posShifts,
        posQuotations: Array.isArray(existing.posQuotations)
          ? existing.posQuotations
          : seededDefaults.posQuotations,
        bomRecipes: Array.isArray(existing.bomRecipes)
          ? existing.bomRecipes
          : seededDefaults.bomRecipes,
        productionOrders: Array.isArray(existing.productionOrders)
          ? existing.productionOrders
          : seededDefaults.productionOrders,
        maintenanceTasks: Array.isArray(existing.maintenanceTasks)
          ? existing.maintenanceTasks
          : seededDefaults.maintenanceTasks,
        marketingCampaigns: Array.isArray(existing.marketingCampaigns)
          ? existing.marketingCampaigns
          : seededDefaults.marketingCampaigns,
        contractingClaims: Array.isArray(existing.contractingClaims)
          ? existing.contractingClaims
          : seededDefaults.contractingClaims,
        fleetVehicles: Array.isArray(existing.fleetVehicles)
          ? existing.fleetVehicles
          : seededDefaults.fleetVehicles,
        factoryLines: Array.isArray(existing.factoryLines)
          ? existing.factoryLines
          : seededDefaults.factoryLines,
        hostingConfig: existing.hostingConfig || seededDefaults.hostingConfig,
        bankConnections: Array.isArray(existing.bankConnections)
          ? existing.bankConnections
          : seededDefaults.bankConnections,
        approvalRequests: Array.isArray(existing.approvalRequests)
          ? existing.approvalRequests
          : seededDefaults.approvalRequests,
      };
      return this.saveOrg(id, patched);
    }
    const seeded = buildSeedErpStateForOrg({
      org: snap.organization,
      parties: snap.parties,
      items: snap.items,
      invoices: snap.invoices,
    });
    this.persist({
      byOrg: {
        ...this.db.byOrg,
        [id]: seeded,
      },
    });
    return seeded;
  }

  resetAll() {
    this.persist({ byOrg: {} });
    return this.ensureOrg();
  }

  private saveOrg(orgId: string, state: OrgErpState): OrgErpState {
    this.persist({
      byOrg: {
        ...this.db.byOrg,
        [orgId]: state,
      },
    });
    return state;
  }

  private findAccount(state: OrgErpState, code: string): LedgerAccount {
    return (
      state.accounts.find((a) => a.code === code) ||
      state.accounts[0]
    );
  }

  private appendAutoJournal(
    state: OrgErpState,
    params: {
      sourceType: JournalEntry['sourceType'];
      sourceRef?: string;
      description: string;
      entryDate?: string;
      lines: JournalLine[];
    }
  ): { nextState: OrgErpState; entry: JournalEntry } {
    const check = isJournalEntryBalanced(params.lines);
    if (!check.balanced) {
      throw new Error('القيد المحاسبي غير متوازن: يجب تساوي إجمالي المدين مع الدائن.');
    }
    const now = Date.now();
    const num = `JE-2026-${String(state.journalEntries.length + 1).padStart(4, '0')}`;
    const entry: JournalEntry = {
      id: `${state.orgId}_je_${now}`,
      orgId: state.orgId,
      entryNumber: num,
      entryDate: params.entryDate || new Date().toISOString().slice(0, 10),
      sourceType: params.sourceType,
      sourceRef: params.sourceRef,
      description: params.description,
      lines: params.lines,
      totalDebit: check.totalDebit,
      totalCredit: check.totalCredit,
      autoGenerated: params.sourceType !== 'manual',
      createdAt: new Date(now).toISOString(),
    };
    return {
      entry,
      nextState: {
        ...state,
        journalEntries: [entry, ...state.journalEntries],
      },
    };
  }

  reverseJournalEntry(
    orgId: string,
    entryId: string,
    reason?: string
  ): { nextState: OrgErpState; reversalEntry: JournalEntry; originalEntry: JournalEntry } {
    const cur = this.ensureOrg(orgId);
    const original = cur.journalEntries.find((je) => je.id === entryId);
    if (!original) {
      throw new Error('القيد المحاسبي المطلوب عكسه غير موجود.');
    }
    if (original.reversedByEntryId) {
      throw new Error('تم عكس هذا القيد مسبقاً ولا يمكن عكسه مرتين.');
    }
    if (original.reversesEntryId) {
      throw new Error('لا يمكن عكس قيد عكسي مباشرةً.');
    }
    const cleanReason = (reason || 'تصحيح محاسبي عبر قيد عكسي').trim().slice(0, 180);
    const now = Date.now();
    const reversedLines: JournalLine[] = original.lines.map((line) => ({
      ...line,
      debit: line.credit,
      credit: line.debit,
    }));
    const revNum = `REV-${original.entryNumber}`;
    const reversalEntry: JournalEntry = {
      id: `${cur.orgId}_je_rev_${now}`,
      orgId: cur.orgId,
      entryNumber: revNum,
      entryDate: new Date(now).toISOString().slice(0, 10),
      sourceType: 'manual',
      sourceRef: original.entryNumber,
      description: `قيد عكسي للقيد ${original.entryNumber} — ${cleanReason}`,
      lines: reversedLines,
      totalDebit: original.totalCredit,
      totalCredit: original.totalDebit,
      autoGenerated: false,
      createdAt: new Date(now).toISOString(),
      reversesEntryId: original.id,
      reversalReason: cleanReason,
    };
    const updatedOriginal: JournalEntry = {
      ...original,
      reversedByEntryId: reversalEntry.id,
      reversedAt: reversalEntry.createdAt,
      reversalReason: cleanReason,
    };
    const nextState = this.saveOrg(cur.orgId, {
      ...cur,
      journalEntries: [
        reversalEntry,
        ...cur.journalEntries.map((je) => (je.id === original.id ? updatedOriginal : je)),
      ],
    });
    return { nextState, reversalEntry, originalEntry: updatedOriginal };
  }

  // 7. Modules
  updateModules(orgId: string, enabledModules: ErpModuleKey[]): OrgErpState {
    const cur = this.ensureOrg(orgId);
    const cleaned = Array.from(new Set(enabledModules));
    return this.saveOrg(cur.orgId, {
      ...cur,
      enabledModules: cleaned,
    });
  }

  // 1. ZATCA Phase 1 & 2 (Invoices, Credit Notes 381, Debit Notes 383)
  submitZatcaInvoice(
    orgId: string,
    params: {
      invoiceNumber: string;
      documentKind?: ZatcaDocumentKind;
      originalInvoiceNumber?: string;
      adjustmentReason?: string;
      partyName: string;
      buyerVatNumber?: string;
      invoiceType: ZatcaInvoiceType;
      phase: ZatcaPhase;
      subtotalSar: number;
    }
  ): OrgErpState {
    const snap = ledgerStore.getSnapshot(orgId);
    const cur = this.ensureOrg(snap.organization.id);
    const icv = cur.zatcaSubmissions.length + 1;
    const prevHash =
      cur.zatcaSubmissions[0]?.invoiceHashSha256 ||
      deterministicHexDigest(`${cur.orgId}:GENESIS`);

    const docKind: ZatcaDocumentKind = params.documentKind || 'invoice';
    if (
      (docKind === 'credit_note' || docKind === 'debit_note') &&
      !params.originalInvoiceNumber?.trim()
    ) {
      throw new Error('يرجى تحديد رقم الفاتورة الأصلية المرتبطة بالإشعار الدائن أو المدين.');
    }

    const payload = generateZatcaPhase2Payload({
      org: snap.organization,
      invoiceNumber:
        params.invoiceNumber.trim() ||
        `${docKind === 'credit_note' ? 'CRN' : docKind === 'debit_note' ? 'DBN' : 'INV'}-ZATCA-${1000 + icv}`,
      documentKind: docKind,
      originalInvoiceNumber: params.originalInvoiceNumber?.trim() || undefined,
      adjustmentReason: params.adjustmentReason?.trim() || undefined,
      partyName: params.partyName.trim() || 'عميل نقدي مبسط',
      buyerVatNumber: params.buyerVatNumber?.trim() || undefined,
      issueDateTime: new Date().toISOString(),
      invoiceType: params.invoiceType,
      phase: params.phase,
      subtotalSar: Number(params.subtotalSar) || 0,
      vatRate: snap.organization.vatRate,
      icv,
      previousInvoiceHash: prevHash,
    });

    const record = {
      id: `${cur.orgId}_zatca_${Date.now()}`,
      orgId: cur.orgId,
      ...payload,
      submittedAt: new Date().toISOString(),
    };

    return this.saveOrg(cur.orgId, {
      ...cur,
      zatcaSubmissions: [record, ...cur.zatcaSubmissions],
    });
  }

  manageRecurringInvoice(
    orgId: string,
    params: {
      action: 'add' | 'toggle' | 'run_now';
      templateId?: string;
      title?: string;
      partyName?: string;
      buyerVatNumber?: string;
      invoiceType?: ZatcaInvoiceType;
      frequency?: RecurringInvoiceTemplate['frequency'];
      subtotalSar?: number;
      customerPhone?: string;
      autoRemindWhatsApp?: boolean;
      reminderDaysBefore?: number;
    }
  ): OrgErpState {
    const snap = ledgerStore.getSnapshot(orgId);
    let cur = this.ensureOrg(snap.organization.id);

    if (params.action === 'add') {
      const subtotal = round2(Number(params.subtotalSar) || 0);
      if (!params.title?.trim() || subtotal <= 0) {
        throw new Error('يرجى إدخال عنوان الفاتورة الدورية والمبلغ الأساسي.');
      }
      const tmpl: RecurringInvoiceTemplate = {
        id: `${cur.orgId}_rec_${Date.now()}`,
        orgId: cur.orgId,
        title: params.title.trim(),
        partyName: params.partyName?.trim() || 'عميل دوري',
        buyerVatNumber: params.buyerVatNumber?.trim() || undefined,
        invoiceType: params.invoiceType || 'standard',
        frequency: params.frequency || 'monthly',
        subtotalSar: subtotal,
        nextRunDate: new Date().toISOString().slice(0, 10),
        active: true,
        generatedCount: 0,
        customerPhone: params.customerPhone?.trim() || undefined,
        autoRemindWhatsApp: Boolean(params.autoRemindWhatsApp),
        reminderDaysBefore: Math.max(0, Math.min(30, Number(params.reminderDaysBefore) || 3)),
        remindersSentCount: 0,
      };
      return this.saveOrg(cur.orgId, {
        ...cur,
        recurringInvoices: [tmpl, ...cur.recurringInvoices],
      });
    }

    const target = cur.recurringInvoices.find((r) => r.id === params.templateId);
    if (!target) throw new Error('قالب الفاتورة الدورية غير موجود.');

    if (params.action === 'toggle') {
      return this.saveOrg(cur.orgId, {
        ...cur,
        recurringInvoices: cur.recurringInvoices.map((r) =>
          r.id === target.id ? { ...r, active: !r.active } : r
        ),
      });
    }

    // run_now: issue ZATCA submission + auto sales journal
    const icv = cur.zatcaSubmissions.length + 1;
    const prevHash =
      cur.zatcaSubmissions[0]?.invoiceHashSha256 ||
      deterministicHexDigest(`${cur.orgId}:GENESIS`);
    const invNumber = `REC-2026-${100 + icv}`;
    const payload = generateZatcaPhase2Payload({
      org: snap.organization,
      invoiceNumber: invNumber,
      documentKind: 'invoice',
      partyName: target.partyName,
      buyerVatNumber: target.buyerVatNumber,
      issueDateTime: new Date().toISOString(),
      invoiceType: target.invoiceType,
      phase: 'phase_2',
      subtotalSar: target.subtotalSar,
      vatRate: snap.organization.vatRate,
      icv,
      previousInvoiceHash: prevHash,
    });
    const zatcaRec = {
      id: `${cur.orgId}_zatca_${Date.now()}`,
      orgId: cur.orgId,
      ...payload,
      submittedAt: new Date().toISOString(),
    };

    const arAcc = this.findAccount(cur, '1103');
    const salesAcc = this.findAccount(cur, '4101');
    const vatAcc = this.findAccount(cur, '2102');
    const res = this.appendAutoJournal(cur, {
      sourceType: 'sale',
      sourceRef: invNumber,
      description: `إصدار فاتورة دورية تلقائية (${target.title}): ${invNumber}`,
      lines: [
        {
          accountId: arAcc.id,
          accountCode: arAcc.code,
          accountName: arAcc.name,
          costCenterId: cur.costCenters[0]?.id,
          debit: payload.totalSar,
          credit: 0,
        },
        {
          accountId: salesAcc.id,
          accountCode: salesAcc.code,
          accountName: salesAcc.name,
          costCenterId: cur.costCenters[0]?.id,
          debit: 0,
          credit: payload.subtotalSar,
        },
        ...(payload.vatSar > 0
          ? [
              {
                accountId: vatAcc.id,
                accountCode: vatAcc.code,
                accountName: vatAcc.name,
                costCenterId: cur.costCenters[0]?.id,
                debit: 0,
                credit: payload.vatSar,
              },
            ]
          : []),
      ],
    });
    cur = res.nextState;

    const today = new Date().toISOString().slice(0, 10);
    const nextDate = new Date(
      Date.now() +
        (target.frequency === 'weekly'
          ? 7
          : target.frequency === 'quarterly'
          ? 90
          : 30) *
          86400_000
    )
      .toISOString()
      .slice(0, 10);

    return this.saveOrg(cur.orgId, {
      ...cur,
      zatcaSubmissions: [zatcaRec, ...cur.zatcaSubmissions],
      recurringInvoices: cur.recurringInvoices.map((r) =>
        r.id === target.id
          ? {
              ...r,
              lastRunDate: today,
              nextRunDate: nextDate,
              generatedCount: r.generatedCount + 1,
            }
          : r
      ),
    });
  }

  getConsolidatedStatements(
    targetCurrency: SupportedCurrency
  ): ConsolidatedStatementsSummary {
    const orgIds = ledgerStore.getOrganizationIds();
    const entities = orgIds.map((id, idx) => {
      const snap = ledgerStore.getSnapshot(id);
      const erp = this.ensureOrg(id);
      const regime =
        idx === 1 ? 'uae_vat_5' : idx === 2 ? 'free_zone_0' : 'ksa_vat_15';
      return {
        org: snap.organization,
        erp,
        taxRegime: regime as 'ksa_vat_15' | 'uae_vat_5' | 'free_zone_0',
      };
    });
    const activeSnap = ledgerStore.getSnapshot();
    return computeConsolidatedStatements({
      entities,
      targetCurrency,
      rates: activeSnap.organization.exchangeRates,
    });
  }

  // 2. Accounting, Assets & AI Expenses
  addManualJournal(
    orgId: string,
    params: {
      description: string;
      entryDate?: string;
      debitAccountId: string;
      creditAccountId: string;
      amountSar: number;
      costCenterId?: string;
    }
  ): OrgErpState {
    const cur = this.ensureOrg(orgId);
    const amount = round2(Number(params.amountSar) || 0);
    if (amount <= 0) {
      throw new Error('يجب أن يكون مبلغ القيد أكبر من صفر.');
    }
    if (params.debitAccountId === params.creditAccountId) {
      throw new Error('يجب اختيار حساب مدين مختلف عن الحساب الدائن.');
    }
    const debitAcc = cur.accounts.find((a) => a.id === params.debitAccountId);
    const creditAcc = cur.accounts.find((a) => a.id === params.creditAccountId);
    if (!debitAcc || !creditAcc) {
      throw new Error('الحساب المحدد غير موجود في دليل الحسابات.');
    }
    const { nextState } = this.appendAutoJournal(cur, {
      sourceType: 'manual',
      description: params.description.trim() || 'قيد يومية يدوي',
      entryDate: params.entryDate,
      lines: [
        {
          accountId: debitAcc.id,
          accountCode: debitAcc.code,
          accountName: debitAcc.name,
          costCenterId: params.costCenterId || undefined,
          debit: amount,
          credit: 0,
        },
        {
          accountId: creditAcc.id,
          accountCode: creditAcc.code,
          accountName: creditAcc.name,
          costCenterId: params.costCenterId || undefined,
          debit: 0,
          credit: amount,
        },
      ],
    });
    return this.saveOrg(cur.orgId, nextState);
  }

  addAccount(
    orgId: string,
    params: { code: string; name: string; type: AccountType }
  ): OrgErpState {
    const cur = this.ensureOrg(orgId);
    const code = params.code.trim();
    const name = params.name.trim();
    if (!code || !name) {
      throw new Error('يرجى إدخال رمز الحساب واسمه.');
    }
    if (cur.accounts.some((a) => a.code === code)) {
      throw new Error('رمز الحساب موجود مسبقاً في الدليل.');
    }
    const acc: LedgerAccount = {
      id: `${cur.orgId}_acc_${Date.now()}`,
      orgId: cur.orgId,
      code,
      name,
      type: params.type,
      isSystem: false,
    };
    return this.saveOrg(cur.orgId, {
      ...cur,
      accounts: [...cur.accounts, acc],
    });
  }

  addCostCenter(
    orgId: string,
    params: { code: string; name: string; branchOrProject: string }
  ): OrgErpState {
    const cur = this.ensureOrg(orgId);
    if (!params.code.trim() || !params.name.trim()) {
      throw new Error('يرجى إدخال رمز واسم مركز التكلفة.');
    }
    const cc: CostCenter = {
      id: `${cur.orgId}_cc_${Date.now()}`,
      orgId: cur.orgId,
      code: params.code.trim(),
      name: params.name.trim(),
      branchOrProject: params.branchOrProject.trim() || 'مشروع عام',
      active: true,
    };
    return this.saveOrg(cur.orgId, {
      ...cur,
      costCenters: [...cur.costCenters, cc],
    });
  }

  addFixedAsset(
    orgId: string,
    params: {
      name: string;
      category: string;
      costSar: number;
      salvageValueSar: number;
      usefulLifeMonths: number;
      costCenterId?: string;
    }
  ): OrgErpState {
    const cur = this.ensureOrg(orgId);
    const costSar = round2(Number(params.costSar) || 0);
    if (!params.name.trim() || costSar <= 0) {
      throw new Error('يرجى إدخال اسم الأصل وتكلفته بشكل صحيح.');
    }
    const asset: FixedAsset = {
      id: `${cur.orgId}_ast_${Date.now()}`,
      orgId: cur.orgId,
      assetCode: `FA-${100 + cur.fixedAssets.length + 1}`,
      name: params.name.trim(),
      category: params.category.trim() || 'معدات تشغيلية',
      acquisitionDate: new Date().toISOString().slice(0, 10),
      costSar,
      salvageValueSar: round2(Math.max(0, Number(params.salvageValueSar) || 0)),
      usefulLifeMonths: Math.max(1, Math.round(Number(params.usefulLifeMonths) || 36)),
      accumulatedDepreciationSar: 0,
      costCenterId: params.costCenterId || cur.costCenters[0]?.id,
      status: 'active',
    };

    const assetAcc = this.findAccount(cur, '1201');
    const bankAcc = this.findAccount(cur, '1102');
    const { nextState } = this.appendAutoJournal(
      { ...cur, fixedAssets: [asset, ...cur.fixedAssets] },
      {
        sourceType: 'manual',
        sourceRef: asset.assetCode,
        description: `إثبات شراء أصل ثابت: ${asset.name}`,
        lines: [
          {
            accountId: assetAcc.id,
            accountCode: assetAcc.code,
            accountName: assetAcc.name,
            costCenterId: asset.costCenterId,
            debit: costSar,
            credit: 0,
          },
          {
            accountId: bankAcc.id,
            accountCode: bankAcc.code,
            accountName: bankAcc.name,
            costCenterId: asset.costCenterId,
            debit: 0,
            credit: costSar,
          },
        ],
      }
    );

    return this.saveOrg(cur.orgId, nextState);
  }

  depreciateAsset(orgId: string, assetId: string): OrgErpState {
    const cur = this.ensureOrg(orgId);
    const asset = cur.fixedAssets.find((a) => a.id === assetId);
    if (!asset) {
      throw new Error('الأصل الثابت غير موجود.');
    }
    const depSar = computeMonthlyDepreciationSar(asset);
    if (depSar <= 0) {
      throw new Error('تم استهلاك كامل القيمة القابلة للإهلاك لهذا الأصل.');
    }

    const depExpAcc = this.findAccount(cur, '5203');
    const accumAcc = this.findAccount(cur, '1202');
    const currentMonth = new Date().toISOString().slice(0, 7);

    const updatedAssets = cur.fixedAssets.map((a) =>
      a.id === assetId
        ? {
            ...a,
            accumulatedDepreciationSar: round2(
              a.accumulatedDepreciationSar + depSar
            ),
            lastDepreciatedMonth: currentMonth,
          }
        : a
    );

    const { nextState } = this.appendAutoJournal(
      { ...cur, fixedAssets: updatedAssets },
      {
        sourceType: 'depreciation',
        sourceRef: asset.assetCode,
        description: `قيد إهلاك شهري آلي للأصل: ${asset.name}`,
        lines: [
          {
            accountId: depExpAcc.id,
            accountCode: depExpAcc.code,
            accountName: depExpAcc.name,
            costCenterId: asset.costCenterId,
            debit: depSar,
            credit: 0,
          },
          {
            accountId: accumAcc.id,
            accountCode: accumAcc.code,
            accountName: accumAcc.name,
            costCenterId: asset.costCenterId,
            debit: 0,
            credit: depSar,
          },
        ],
      }
    );

    return this.saveOrg(cur.orgId, nextState);
  }

  recordAiExpense(
    orgId: string,
    parsed: Omit<AiExpenseRecord, 'id' | 'orgId' | 'createdAt' | 'journalEntryId'>
  ): OrgErpState {
    const cur = this.ensureOrg(orgId);
    const expAcc =
      cur.accounts.find((a) => a.id === parsed.accountId) ||
      this.findAccount(cur, '5202');
    const vatInAcc = this.findAccount(cur, '1105');
    const creditAcc = this.findAccount(
      cur,
      parsed.paymentMethod === 'cash' ? '1101' : '1102'
    );

    const lines: JournalLine[] = [
      {
        accountId: expAcc.id,
        accountCode: expAcc.code,
        accountName: expAcc.name,
        costCenterId: parsed.costCenterId,
        debit: parsed.subtotalSar,
        credit: 0,
      },
    ];
    if (parsed.vatSar > 0) {
      lines.push({
        accountId: vatInAcc.id,
        accountCode: vatInAcc.code,
        accountName: vatInAcc.name,
        costCenterId: parsed.costCenterId,
        debit: parsed.vatSar,
        credit: 0,
      });
    }
    lines.push({
      accountId: creditAcc.id,
      accountCode: creditAcc.code,
      accountName: creditAcc.name,
      costCenterId: parsed.costCenterId,
      debit: 0,
      credit: parsed.totalSar,
    });

    const expId = `${cur.orgId}_exp_${Date.now()}`;
    const { nextState, entry } = this.appendAutoJournal(cur, {
      sourceType: 'expense_ai',
      sourceRef: parsed.vendorName,
      entryDate: parsed.expenseDate,
      description: `قيد مصروف ذكي: ${parsed.vendorName} — ${parsed.description.slice(0, 60)}`,
      lines,
    });

    const expense: AiExpenseRecord = {
      ...parsed,
      id: expId,
      orgId: cur.orgId,
      accountId: expAcc.id,
      accountName: expAcc.name,
      journalEntryId: entry.id,
      createdAt: new Date().toISOString(),
    };

    return this.saveOrg(cur.orgId, {
      ...nextState,
      aiExpenses: [expense, ...nextState.aiExpenses],
    });
  }

  // 3. POS & Offline Sync
  syncPosOrders(orgId: string, incomingOrders: PosOrder[]): OrgErpState {
    let cur = this.ensureOrg(orgId);
    const existingLocalIds = new Set(cur.posOrders.map((o) => o.localId));
    const freshOrders = incomingOrders.filter((o) => !existingLocalIds.has(o.localId));
    if (freshOrders.length === 0) return cur;

    const nowIso = new Date().toISOString();
    const syncedBatch: PosOrder[] = freshOrders.map((o) => ({
      ...o,
      orgId: cur.orgId,
      status: 'synced',
      syncedAt: nowIso,
    }));

    // Deduct stock from main warehouse & post auto revenue journal for each order
    let nextBalances = cur.warehouseStock.map((b) => ({ ...b }));
    const mainWhId = cur.warehouses[0]?.id;
    const cashOrBankAcc = this.findAccount(cur, '1102');
    const cashAcc = this.findAccount(cur, '1101');
    const salesAcc = this.findAccount(cur, '4101');
    const vatOutAcc = this.findAccount(cur, '2102');
    const defaultCc = cur.costCenters[0]?.id;

    for (const order of syncedBatch) {
      if (mainWhId) {
        for (const line of order.lines) {
          const bal = nextBalances.find(
            (b) => b.warehouseId === mainWhId && b.itemId === line.itemId
          );
          if (bal) {
            bal.qty = Math.max(0, round2(bal.qty - line.quantity));
          }
        }
      }

      const debitAcc = order.paymentGateway === 'cash' ? cashAcc : cashOrBankAcc;
      const lines: JournalLine[] = [
        {
          accountId: debitAcc.id,
          accountCode: debitAcc.code,
          accountName: debitAcc.name,
          costCenterId: defaultCc,
          debit: order.totalSar,
          credit: 0,
        },
        {
          accountId: salesAcc.id,
          accountCode: salesAcc.code,
          accountName: salesAcc.name,
          costCenterId: defaultCc,
          debit: 0,
          credit: order.subtotalSar,
        },
      ];
      if (order.vatSar > 0) {
        lines.push({
          accountId: vatOutAcc.id,
          accountCode: vatOutAcc.code,
          accountName: vatOutAcc.name,
          costCenterId: defaultCc,
          debit: 0,
          credit: order.vatSar,
        });
      }

      const res = this.appendAutoJournal(cur, {
        sourceType: 'pos',
        sourceRef: order.orderNumber,
        description: `قيد مبيعات POS (${order.offlineCreated ? 'متزامن بعد انقطاع' : 'مباشر'}): ${order.orderNumber}`,
        lines,
      });
      cur = res.nextState;
    }

    return this.saveOrg(cur.orgId, {
      ...cur,
      warehouseStock: nextBalances,
      posOrders: [...syncedBatch, ...cur.posOrders],
    });
  }

  // 4. Inventory, Warehouses & Purchase Orders
  recordStockMovement(
    orgId: string,
    params: {
      type: StockMovement['type'];
      fromWarehouseId?: string;
      toWarehouseId?: string;
      itemId: string;
      quantity: number;
      note?: string;
    }
  ): OrgErpState {
    const snap = ledgerStore.getSnapshot(orgId);
    let cur = this.ensureOrg(snap.organization.id);
    const item = snap.items.find((i) => i.id === params.itemId);
    if (!item) {
      throw new Error('الصنف المحدد غير موجود.');
    }

    const updatedBalances = applyWarehouseMovementToBalances({
      balances: cur.warehouseStock,
      movement: params,
    });

    const qty = round2(Number(params.quantity) || 0);
    const totalCostSar = round2(qty * item.lastPurchaseCost);
    const movement: StockMovement = {
      id: `${cur.orgId}_mov_${Date.now()}`,
      orgId: cur.orgId,
      voucherNumber: `${
        params.type === 'receipt'
          ? 'RCV'
          : params.type === 'issue'
          ? 'ISS'
          : params.type === 'return'
          ? 'RET'
          : 'TRN'
      }-2026-${String(cur.stockMovements.length + 1).padStart(3, '0')}`,
      date: new Date().toISOString().slice(0, 10),
      type: params.type,
      fromWarehouseId: params.fromWarehouseId,
      toWarehouseId: params.toWarehouseId,
      itemId: item.id,
      itemName: item.name,
      quantity: qty,
      unitCostSar: item.lastPurchaseCost,
      totalCostSar,
      note:
        params.note?.trim() ||
        (params.type === 'return' ? 'إذن مرتجع مخزني معتمد' : 'حركة مخزنية معتمدة'),
      createdAt: new Date().toISOString(),
    };

    const isExternalReturn =
      params.type === 'return' &&
      Boolean(params.fromWarehouseId) !== Boolean(params.toWarehouseId);

    if (
      (params.type === 'receipt' || params.type === 'issue' || isExternalReturn) &&
      totalCostSar > 0
    ) {
      const invAcc = this.findAccount(cur, '1104');
      const isSupplierReturn = params.type === 'return' && Boolean(params.fromWarehouseId);
      const isCustomerReturn = params.type === 'return' && Boolean(params.toWarehouseId);
      const contraCode =
        params.type === 'receipt' || isSupplierReturn ? '2101' : '5101';
      const contraAcc = this.findAccount(cur, contraCode);
      const debitInv = params.type === 'receipt' || isCustomerReturn;
      const res = this.appendAutoJournal(cur, {
        sourceType: 'stock',
        sourceRef: movement.voucherNumber,
        description: isSupplierReturn
          ? `قيد مرتجع لمورد (${movement.voucherNumber}): ${item.name}`
          : isCustomerReturn
          ? `قيد مرتجع من عميل (${movement.voucherNumber}): ${item.name}`
          : `قيد حركة مخزون (${movement.voucherNumber}): ${item.name}`,
        lines: [
          {
            accountId: (debitInv ? invAcc : contraAcc).id,
            accountCode: (debitInv ? invAcc : contraAcc).code,
            accountName: (debitInv ? invAcc : contraAcc).name,
            costCenterId: cur.costCenters[0]?.id,
            debit: totalCostSar,
            credit: 0,
          },
          {
            accountId: (debitInv ? contraAcc : invAcc).id,
            accountCode: (debitInv ? contraAcc : invAcc).code,
            accountName: (debitInv ? contraAcc : invAcc).name,
            costCenterId: cur.costCenters[0]?.id,
            debit: 0,
            credit: totalCostSar,
          },
        ],
      });
      cur = res.nextState;
    }

    return this.saveOrg(cur.orgId, {
      ...cur,
      warehouseStock: updatedBalances,
      stockMovements: [movement, ...cur.stockMovements],
    });
  }

  runStocktake(
    orgId: string,
    params: {
      warehouseId: string;
      countedBy: string;
      countedMap: Record<string, number>;
    }
  ): OrgErpState {
    const snap = ledgerStore.getSnapshot(orgId);
    const cur = this.ensureOrg(snap.organization.id);
    const wh = cur.warehouses.find((w) => w.id === params.warehouseId);
    if (!wh) {
      throw new Error('المستودع غير موجود.');
    }

    const session = buildStocktakeResult({
      id: `${cur.orgId}_st_${Date.now()}`,
      orgId: cur.orgId,
      warehouseId: wh.id,
      warehouseName: wh.name,
      countedBy: params.countedBy,
      items: snap.items,
      balances: cur.warehouseStock,
      countedMap: params.countedMap,
    });

    // Apply counted quantities to that warehouse
    const nextBalances = cur.warehouseStock.map((b) => {
      if (b.warehouseId !== wh.id) return b;
      const line = session.lines.find((l) => l.itemId === b.itemId);
      return line ? { ...b, qty: line.countedQty } : b;
    });

    return this.saveOrg(cur.orgId, {
      ...cur,
      warehouseStock: nextBalances,
      stocktakes: [session, ...cur.stocktakes],
    });
  }

  updateItemMeta(
    orgId: string,
    meta: Partial<ItemInventoryMeta> & { itemId: string }
  ): OrgErpState {
    const cur = this.ensureOrg(orgId);
    const exists = cur.itemMeta.some((m) => m.itemId === meta.itemId);
    const nextMeta = exists
      ? cur.itemMeta.map((m) =>
          m.itemId === meta.itemId ? { ...m, ...meta } : m
        )
      : [
          ...cur.itemMeta,
          {
            orgId: cur.orgId,
            barcode: meta.barcode || `6281${Date.now().toString().slice(-6)}`,
            ...meta,
          },
        ];
    return this.saveOrg(cur.orgId, { ...cur, itemMeta: nextMeta });
  }

  createPurchaseOrder(
    orgId: string,
    params: {
      supplierId: string;
      supplierName: string;
      expectedDate: string;
      itemId?: string;
      description: string;
      qty: number;
      unitCostSar: number;
    }
  ): OrgErpState {
    const cur = this.ensureOrg(orgId);
    const qty = Math.max(1, Number(params.qty) || 1);
    const unitCost = Math.max(1, round2(Number(params.unitCostSar) || 0));
    const totalSar = round2(qty * unitCost * 1.15);
    const po: PurchaseOrder = {
      id: `${cur.orgId}_po_${Date.now()}`,
      orgId: cur.orgId,
      poNumber: `PO-2026-${305 + cur.purchaseOrders.length}`,
      supplierId: params.supplierId,
      supplierName: params.supplierName,
      issueDate: new Date().toISOString().slice(0, 10),
      expectedDate: params.expectedDate || new Date().toISOString().slice(0, 10),
      status: 'sent',
      totalSar,
      items: [
        {
          itemId: params.itemId,
          description: params.description,
          qty,
          unitCostSar: unitCost,
        },
      ],
    };
    return this.saveOrg(cur.orgId, {
      ...cur,
      purchaseOrders: [po, ...cur.purchaseOrders],
    });
  }

  updatePurchaseOrderStatus(
    orgId: string,
    poId: string,
    status: PurchaseOrder['status']
  ): OrgErpState {
    const cur = this.ensureOrg(orgId);
    return this.saveOrg(cur.orgId, {
      ...cur,
      purchaseOrders: cur.purchaseOrders.map((po) =>
        po.id === poId ? { ...po, status } : po
      ),
    });
  }

  // 5. HR & ESS
  recordAttendance(
    orgId: string,
    params: {
      employeeId: string;
      action: 'check_in' | 'check_out';
      method: AttendanceMethod;
      overtimeHours?: number;
      locationNote?: string;
    }
  ): OrgErpState {
    const cur = this.ensureOrg(orgId);
    const emp = cur.employees.find((e) => e.id === params.employeeId);
    if (!emp) {
      throw new Error('الموظف غير موجود.');
    }
    const today = new Date().toISOString().slice(0, 10);
    const timeStr = new Date().toTimeString().slice(0, 5);

    if (params.action === 'check_out') {
      const openIdx = cur.attendanceLogs.findIndex(
        (l) => l.employeeId === emp.id && !l.checkOutTime
      );
      if (openIdx >= 0) {
        const updated = [...cur.attendanceLogs];
        updated[openIdx] = {
          ...updated[openIdx],
          checkOutTime: timeStr,
          overtimeHours: round2(
            updated[openIdx].overtimeHours + (Number(params.overtimeHours) || 0)
          ),
          status: 'checked_out',
        };
        return this.saveOrg(cur.orgId, { ...cur, attendanceLogs: updated });
      }
    }

    const log: AttendanceLog = {
      id: `${cur.orgId}_att_${Date.now()}`,
      orgId: cur.orgId,
      employeeId: emp.id,
      employeeName: emp.name,
      date: today,
      checkInTime: timeStr,
      method: params.method,
      locationNote: formatEssVerificationNote(params.method, params.locationNote),
      overtimeHours: Number(params.overtimeHours) || 0,
      status: 'present',
    };
    return this.saveOrg(cur.orgId, {
      ...cur,
      attendanceLogs: [log, ...cur.attendanceLogs],
    });
  }

  runPayroll(
    orgId: string,
    params: { monthKey: string; monthLabelAr: string }
  ): OrgErpState {
    let cur = this.ensureOrg(orgId);
    const calc = computePayrollRunLines({
      employees: cur.employees,
      attendanceLogs: cur.attendanceLogs,
      hrRequests: cur.hrRequests,
      monthKey: params.monthKey,
    });

    const salaryExpAcc = this.findAccount(cur, '5204');
    const bankAcc = this.findAccount(cur, '1102');
    const runId = `${cur.orgId}_payrun_${Date.now()}`;

    const res = this.appendAutoJournal(cur, {
      sourceType: 'payroll',
      sourceRef: params.monthKey,
      description: `قيد مسير رواتب ${params.monthLabelAr} (${calc.lines.length} موظفين)`,
      lines: [
        {
          accountId: salaryExpAcc.id,
          accountCode: salaryExpAcc.code,
          accountName: salaryExpAcc.name,
          costCenterId: cur.costCenters[0]?.id,
          debit: calc.totalNetSar,
          credit: 0,
        },
        {
          accountId: bankAcc.id,
          accountCode: bankAcc.code,
          accountName: bankAcc.name,
          costCenterId: cur.costCenters[0]?.id,
          debit: 0,
          credit: calc.totalNetSar,
        },
      ],
    });
    cur = res.nextState;

    const run = {
      id: runId,
      orgId: cur.orgId,
      monthKey: params.monthKey,
      monthLabelAr: params.monthLabelAr,
      runDate: new Date().toISOString().slice(0, 10),
      status: 'approved' as const,
      totalNetSar: calc.totalNetSar,
      lines: calc.lines,
      journalEntryId: res.entry.id,
    };

    return this.saveOrg(cur.orgId, {
      ...cur,
      payrollRuns: [run, ...cur.payrollRuns],
    });
  }

  createHrRequest(
    orgId: string,
    params: {
      employeeId: string;
      type: HrRequest['type'];
      title: string;
      amountSar?: number;
      daysCount?: number;
      details: string;
    }
  ): OrgErpState {
    const cur = this.ensureOrg(orgId);
    const emp = cur.employees.find((e) => e.id === params.employeeId);
    if (!emp) throw new Error('الموظف غير موجود.');
    const req: HrRequest = {
      id: `${cur.orgId}_req_${Date.now()}`,
      orgId: cur.orgId,
      employeeId: emp.id,
      employeeName: emp.name,
      type: params.type,
      title: params.title.trim() || 'طلب خدمة ذاتية',
      requestDate: new Date().toISOString().slice(0, 10),
      amountSar: params.amountSar ? round2(Number(params.amountSar)) : undefined,
      daysCount: params.daysCount ? Math.round(Number(params.daysCount)) : undefined,
      details: params.details.trim() || '—',
      status: 'pending',
    };
    return this.saveOrg(cur.orgId, {
      ...cur,
      hrRequests: [req, ...cur.hrRequests],
    });
  }

  decideHrRequest(
    orgId: string,
    reqId: string,
    decision: 'approved' | 'rejected',
    managerNote?: string
  ): OrgErpState {
    const cur = this.ensureOrg(orgId);
    return this.saveOrg(cur.orgId, {
      ...cur,
      hrRequests: cur.hrRequests.map((r) =>
        r.id === reqId
          ? {
              ...r,
              status: decision,
              managerNote:
                managerNote?.trim() ||
                (decision === 'approved' ? 'معتمد من الإدارة' : 'مرفوض'),
            }
          : r
      ),
    });
  }

  // 6. CRM & Operations
  adjustCustomerLoyalty(
    orgId: string,
    params: {
      customerId: string;
      actionType: 'earn' | 'redeem' | 'wallet_topup';
      amountOrPoints: number;
      note?: string;
    }
  ): OrgErpState {
    const cur = this.ensureOrg(orgId);
    const cust = cur.crmCustomers.find((c) => c.id === params.customerId);
    if (!cust) throw new Error('العميل غير موجود.');

    const adj = computeLoyaltyAdjustment({
      currentPoints: cust.loyaltyPoints,
      currentWalletSar: cust.walletBalanceSar,
      actionType: params.actionType,
      amountOrPoints: params.amountOrPoints,
    });

    const tx = {
      id: `${cur.orgId}_loy_${Date.now()}`,
      orgId: cur.orgId,
      customerId: cust.id,
      customerName: cust.name,
      type: params.actionType,
      pointsDelta: adj.pointsDelta,
      sarValue: adj.sarValue,
      note:
        params.note?.trim() ||
        (params.actionType === 'earn'
          ? 'إضافة نقاط ولاء'
          : params.actionType === 'redeem'
          ? 'استبدال نقاط إلى رصيد محفظة'
          : 'شحن رصيد محفظة العميل'),
      createdAt: new Date().toISOString(),
    };

    return this.saveOrg(cur.orgId, {
      ...cur,
      crmCustomers: cur.crmCustomers.map((c) =>
        c.id === cust.id
          ? {
              ...c,
              loyaltyPoints: adj.nextPoints,
              walletBalanceSar: adj.nextWalletSar,
            }
          : c
      ),
      loyaltyTransactions: [tx, ...cur.loyaltyTransactions],
    });
  }

  updateCustomerSubscription(
    orgId: string,
    customerId: string,
    plan: string,
    status: 'active' | 'paused' | 'none'
  ): OrgErpState {
    const cur = this.ensureOrg(orgId);
    return this.saveOrg(cur.orgId, {
      ...cur,
      crmCustomers: cur.crmCustomers.map((c) =>
        c.id === customerId
          ? { ...c, subscriptionPlan: plan, subscriptionStatus: status }
          : c
      ),
    });
  }

  addWorkOrder(
    orgId: string,
    params: { title: string; customerName: string; assignedTo: string; estimatedSar: number }
  ): OrgErpState {
    const cur = this.ensureOrg(orgId);
    const wo: WorkOrder = {
      id: `${cur.orgId}_wo_${Date.now()}`,
      orgId: cur.orgId,
      orderNumber: `WO-2026-${502 + cur.workOrders.length}`,
      title: params.title.trim(),
      customerName: params.customerName.trim() || 'عميل عام',
      assignedTo: params.assignedTo.trim() || cur.employees[0]?.name || 'فريق التشغيل',
      dueDate: new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10),
      status: 'open',
      estimatedSar: round2(Number(params.estimatedSar) || 0),
    };
    return this.saveOrg(cur.orgId, { ...cur, workOrders: [wo, ...cur.workOrders] });
  }

  cycleWorkOrderStatus(orgId: string, id: string): OrgErpState {
    const cur = this.ensureOrg(orgId);
    return this.saveOrg(cur.orgId, {
      ...cur,
      workOrders: cur.workOrders.map((w) =>
        w.id === id
          ? {
              ...w,
              status:
                w.status === 'open'
                  ? 'in_progress'
                  : w.status === 'in_progress'
                  ? 'completed'
                  : 'open',
            }
          : w
      ),
    });
  }

  addBooking(
    orgId: string,
    params: { customerName: string; serviceName: string; date: string; timeSlot: string; feeSar: number }
  ): OrgErpState {
    const cur = this.ensureOrg(orgId);
    const bk: BookingAppointment = {
      id: `${cur.orgId}_bk_${Date.now()}`,
      orgId: cur.orgId,
      customerName: params.customerName.trim(),
      serviceName: params.serviceName.trim(),
      date: params.date || new Date().toISOString().slice(0, 10),
      timeSlot: params.timeSlot || '11:00 ص',
      staffName: cur.employees[0]?.name || 'المشرف المناوب',
      status: 'confirmed',
      feeSar: round2(Number(params.feeSar) || 0),
    };
    return this.saveOrg(cur.orgId, { ...cur, bookings: [bk, ...cur.bookings] });
  }

  completeBooking(orgId: string, id: string): OrgErpState {
    const cur = this.ensureOrg(orgId);
    return this.saveOrg(cur.orgId, {
      ...cur,
      bookings: cur.bookings.map((b) =>
        b.id === id ? { ...b, status: b.status === 'confirmed' ? 'completed' : 'confirmed' } : b
      ),
    });
  }

  addProjectTimeLog(
    orgId: string,
    params: { projectName: string; staffName: string; hours: number; hourlyRateSar: number; costCenterId?: string }
  ): OrgErpState {
    const cur = this.ensureOrg(orgId);
    const hours = round2(Number(params.hours) || 1);
    const rate = round2(Number(params.hourlyRateSar) || 150);
    const log: ProjectTimeLog = {
      id: `${cur.orgId}_pt_${Date.now()}`,
      orgId: cur.orgId,
      projectName: params.projectName.trim(),
      costCenterId: params.costCenterId || cur.costCenters[0]?.id,
      staffName: params.staffName.trim() || cur.employees[0]?.name || 'استشاري',
      date: new Date().toISOString().slice(0, 10),
      hours,
      hourlyRateSar: rate,
      billableSar: round2(hours * rate),
      note: 'ساعات عمل مسجلة على المشروع',
    };
    return this.saveOrg(cur.orgId, { ...cur, projectTimeLogs: [log, ...cur.projectTimeLogs] });
  }

  toggleRentalPayment(orgId: string, unitId: string): OrgErpState {
    const cur = this.ensureOrg(orgId);
    return this.saveOrg(cur.orgId, {
      ...cur,
      rentalUnits: cur.rentalUnits.map((u) =>
        u.id === unitId
          ? { ...u, paymentStatus: u.paymentStatus === 'paid' ? 'due' : 'paid' }
          : u
      ),
    });
  }

  addRentalUnit(
    orgId: string,
    params: { unitCode: string; propertyName: string; tenantName: string; monthlyRentSar: number }
  ): OrgErpState {
    const cur = this.ensureOrg(orgId);
    const unit: RentalUnit = {
      id: `${cur.orgId}_rent_${Date.now()}`,
      orgId: cur.orgId,
      unitCode: params.unitCode.trim(),
      propertyName: params.propertyName.trim(),
      tenantName: params.tenantName.trim() || 'شاغرة حالياً',
      monthlyRentSar: round2(Number(params.monthlyRentSar) || 0),
      leaseStart: new Date().toISOString().slice(0, 10),
      leaseEnd: '2027-12-31',
      occupancyStatus: params.tenantName.trim() ? 'occupied' : 'vacant',
      paymentStatus: params.tenantName.trim() ? 'due' : 'paid',
    };
    return this.saveOrg(cur.orgId, { ...cur, rentalUnits: [unit, ...cur.rentalUnits] });
  }

  // 7. Store Connectors, API Keys & Webhooks
  toggleStoreConnector(orgId: string, connectorId: string): OrgErpState {
    const cur = this.ensureOrg(orgId);
    return this.saveOrg(cur.orgId, {
      ...cur,
      storeConnectors: cur.storeConnectors.map((c) =>
        c.id === connectorId
          ? {
              ...c,
              syncStatus:
                c.syncStatus === 'connected' ? 'paused' : 'connected',
            }
          : c
      ),
    });
  }

  syncStoreConnectorOrders(orgId: string, platform: ECommercePlatform): OrgErpState {
    let cur = this.ensureOrg(orgId);
    const conn = cur.storeConnectors.find((c) => c.platform === platform);
    if (!conn) throw new Error('المتجر غير موجود.');
    const nowIso = new Date().toISOString();
    const orderValSar = 460;
    const subSar = 400;
    const vatSar = 60;

    const bankAcc = this.findAccount(cur, '1102');
    const salesAcc = this.findAccount(cur, '4101');
    const vatAcc = this.findAccount(cur, '2102');
    const ccEcom = cur.costCenters[2]?.id || cur.costCenters[0]?.id;

    const res = this.appendAutoJournal(cur, {
      sourceType: 'sale',
      sourceRef: `${platform.toUpperCase()}-SYNC`,
      description: `مزامنة طلب إلكتروني من ${conn.storeName}`,
      lines: [
        { accountId: bankAcc.id, accountCode: bankAcc.code, accountName: bankAcc.name, costCenterId: ccEcom, debit: orderValSar, credit: 0 },
        { accountId: salesAcc.id, accountCode: salesAcc.code, accountName: salesAcc.name, costCenterId: ccEcom, debit: 0, credit: subSar },
        { accountId: vatAcc.id, accountCode: vatAcc.code, accountName: vatAcc.name, costCenterId: ccEcom, debit: 0, credit: vatSar },
      ],
    });
    cur = res.nextState;

    const log = {
      id: `${cur.orgId}_wh_${Date.now()}`,
      orgId: cur.orgId,
      source: conn.storeName,
      eventName: 'order.paid.synced',
      receivedAt: nowIso,
      status: 'processed' as const,
      payloadSummary: `تمت مزامنة طلب جديد (${orderValSar.toFixed(2)} ر.س) وإنشاء القيد المحاسبي آلياً`,
    };

    return this.saveOrg(cur.orgId, {
      ...cur,
      storeConnectors: cur.storeConnectors.map((c) =>
        c.id === conn.id
          ? {
              ...c,
              syncStatus: 'connected',
              lastSyncAt: nowIso,
              ordersSyncedCount: c.ordersSyncedCount + 1,
            }
          : c
      ),
      webhookLogs: [log, ...cur.webhookLogs].slice(0, 20),
    });
  }

  createApiKey(orgId: string, label: string, scopes: string[]): OrgErpState {
    const cur = this.ensureOrg(orgId);
    const rand = Math.random().toString(16).slice(2, 6);
    const key = {
      id: `${cur.orgId}_key_${Date.now()}`,
      orgId: cur.orgId,
      label: label.trim() || 'مفتاح تكامل جديد',
      prefix: `mdr_live_${rand}•••••••f91e`,
      scopes: scopes.length > 0 ? scopes : ['invoices:read', 'orders:write'],
      createdAt: new Date().toISOString(),
      active: true,
    };
    return this.saveOrg(cur.orgId, { ...cur, apiKeys: [key, ...cur.apiKeys] });
  }

  toggleApiKey(orgId: string, keyId: string): OrgErpState {
    const cur = this.ensureOrg(orgId);
    return this.saveOrg(cur.orgId, {
      ...cur,
      apiKeys: cur.apiKeys.map((k) =>
        k.id === keyId ? { ...k, active: !k.active } : k
      ),
    });
  }

  // 3B. POS Shifts, Returns & Quotations
  managePosShift(
    orgId: string,
    params: {
      action: 'open' | 'close';
      cashierName?: string;
      openingFloatSar?: number;
      countedCashSar?: number;
    }
  ): OrgErpState {
    const cur = this.ensureOrg(orgId);
    if (params.action === 'open') {
      const hasOpen = cur.posShifts.some((s) => s.status === 'open');
      if (hasOpen) {
        throw new Error('توجد وردية كاشير مفتوحة حالياً؛ أغلقها قبل فتح وردية جديدة.');
      }
      const floatSar = round2(Math.max(0, Number(params.openingFloatSar) || 0));
      const shift: PosShift = {
        id: `${cur.orgId}_shift_${Date.now()}`,
        orgId: cur.orgId,
        cashierName: params.cashierName?.trim() || cur.employees[0]?.name || 'كاشير الفرع',
        openedAt: new Date().toISOString(),
        openingFloatSar: floatSar,
        expectedCashSar: floatSar,
        ordersCount: 0,
        status: 'open',
      };
      return this.saveOrg(cur.orgId, { ...cur, posShifts: [shift, ...cur.posShifts] });
    }

    const openShift = cur.posShifts.find((s) => s.status === 'open');
    if (!openShift) {
      throw new Error('لا توجد وردية كاشير مفتوحة لإغلاقها.');
    }
    const shiftOrders = cur.posOrders.filter(
      (o) => o.shiftId === openShift.id || o.createdAt >= openShift.openedAt
    );
    const counted = round2(Math.max(0, Number(params.countedCashSar) || 0));
    const calc = computePosShiftCashVariance({
      shift: openShift,
      cashOrdersInShift: shiftOrders,
      countedCashSar: counted,
    });

    return this.saveOrg(cur.orgId, {
      ...cur,
      posShifts: cur.posShifts.map((s) =>
        s.id === openShift.id
          ? {
              ...s,
              closedAt: new Date().toISOString(),
              expectedCashSar: calc.expectedCashSar,
              countedCashSar: counted,
              varianceSar: calc.varianceSar,
              ordersCount: shiftOrders.length,
              status: 'closed',
            }
          : s
      ),
    });
  }

  returnPosOrder(
    orgId: string,
    params: { orderId: string; reason?: string }
  ): OrgErpState {
    const snap = ledgerStore.getSnapshot(orgId);
    let cur = this.ensureOrg(snap.organization.id);
    const original = cur.posOrders.find(
      (o) => o.id === params.orderId || o.localId === params.orderId
    );
    if (!original) throw new Error('فاتورة نقطة البيع المطلوبة غير موجودة.');
    if (original.isReturn) throw new Error('هذا المستند هو إشعار مرتجع مسبقاً.');

    const nowIso = new Date().toISOString();
    const retNum = `RET-${original.orderNumber}`;
    if (cur.posOrders.some((o) => o.orderNumber === retNum)) {
      throw new Error('تم تسجيل مرتجع لهذه الفاتورة مسبقاً.');
    }

    const returnOrder: PosOrder = {
      ...original,
      id: `${cur.orgId}_pos_ret_${Date.now()}`,
      localId: `${cur.orgId}_pos_ret_${Date.now()}`,
      orderNumber: retNum,
      createdAt: nowIso,
      syncedAt: nowIso,
      status: 'synced',
      isReturn: true,
      returnOfOrderNumber: original.orderNumber,
      commissionSar: round2(-Math.abs(original.commissionSar)),
    };

    // Restore stock to main warehouse
    const mainWhId = cur.warehouses[0]?.id;
    const nextBalances = cur.warehouseStock.map((b) => ({ ...b }));
    if (mainWhId) {
      for (const line of original.lines) {
        const bal = nextBalances.find(
          (b) => b.warehouseId === mainWhId && b.itemId === line.itemId
        );
        if (bal) {
          bal.qty = round2(bal.qty + line.quantity);
        }
      }
    }

    // Reversal journal entry
    const cashOrBank = this.findAccount(
      cur,
      original.paymentGateway === 'cash' ? '1101' : '1102'
    );
    const salesAcc = this.findAccount(cur, '4101');
    const vatAcc = this.findAccount(cur, '2102');
    const cc = cur.costCenters[0]?.id;
    const lines: JournalLine[] = [
      {
        accountId: salesAcc.id,
        accountCode: salesAcc.code,
        accountName: salesAcc.name,
        costCenterId: cc,
        debit: original.subtotalSar,
        credit: 0,
      },
      ...(original.vatSar > 0
        ? [
            {
              accountId: vatAcc.id,
              accountCode: vatAcc.code,
              accountName: vatAcc.name,
              costCenterId: cc,
              debit: original.vatSar,
              credit: 0,
            },
          ]
        : []),
      {
        accountId: cashOrBank.id,
        accountCode: cashOrBank.code,
        accountName: cashOrBank.name,
        costCenterId: cc,
        debit: 0,
        credit: original.totalSar,
      },
    ];
    const jeRes = this.appendAutoJournal(cur, {
      sourceType: 'pos',
      sourceRef: retNum,
      description: `قيد مرتجع POS (${original.orderNumber}): ${params.reason?.trim() || 'مرتجع عميل'}`,
      lines,
    });
    cur = jeRes.nextState;

    // Issue ZATCA Credit Note (381)
    const icv = cur.zatcaSubmissions.length + 1;
    const prevHash =
      cur.zatcaSubmissions[0]?.invoiceHashSha256 ||
      deterministicHexDigest(`${cur.orgId}:GENESIS`);
    const zatcaCredit = generateZatcaPhase2Payload({
      org: snap.organization,
      invoiceNumber: retNum,
      documentKind: 'credit_note',
      originalInvoiceNumber: original.orderNumber,
      adjustmentReason: params.reason?.trim() || 'مرتجع مبيعات نقطة البيع',
      partyName: original.customerName,
      issueDateTime: nowIso,
      invoiceType: 'simplified',
      phase: 'phase_2',
      subtotalSar: original.subtotalSar,
      vatRate: snap.organization.vatRate,
      icv,
      previousInvoiceHash: prevHash,
    });
    const creditRecord = {
      id: `${cur.orgId}_zatca_${Date.now()}`,
      orgId: cur.orgId,
      ...zatcaCredit,
      submittedAt: nowIso,
    };

    return this.saveOrg(cur.orgId, {
      ...cur,
      warehouseStock: nextBalances,
      posOrders: [returnOrder, ...cur.posOrders],
      zatcaSubmissions: [creditRecord, ...cur.zatcaSubmissions],
    });
  }

  managePosQuotation(
    orgId: string,
    params: {
      action: 'add' | 'convert';
      quotationId?: string;
      customerName?: string;
      priceList?: PriceListKey;
      itemId?: string;
      quantity?: number;
    }
  ): OrgErpState {
    const snap = ledgerStore.getSnapshot(orgId);
    const cur = this.ensureOrg(snap.organization.id);

    if (params.action === 'add') {
      const item =
        snap.items.find((i) => i.id === params.itemId) || snap.items[0];
      if (!item) throw new Error('لا توجد أصناف لإصدار عرض السعر.');
      const qty = Math.max(1, Math.round(Number(params.quantity) || 1));
      const pList: PriceListKey = params.priceList || 'wholesale';
      const unitPrice =
        pList === 'wholesale'
          ? round2(Math.max(item.minAllowedPrice, item.sellingPrice * 0.9))
          : pList === 'vip'
          ? round2(Math.max(item.minAllowedPrice, item.sellingPrice * 0.94))
          : item.sellingPrice;
      const lineTotal = round2(qty * unitPrice);
      const vatSar = round2(lineTotal * snap.organization.vatRate);
      const qt: PosQuotation = {
        id: `${cur.orgId}_qt_${Date.now()}`,
        orgId: cur.orgId,
        quoteNumber: `QT-2026-${202 + cur.posQuotations.length}`,
        customerName: params.customerName?.trim() || 'عميل عرض سعر',
        priceList: pList,
        createdAt: new Date().toISOString(),
        validUntil: new Date(Date.now() + 14 * 86400_000)
          .toISOString()
          .slice(0, 10),
        subtotalSar: lineTotal,
        vatSar,
        totalSar: round2(lineTotal + vatSar),
        lines: [
          {
            itemId: item.id,
            sku: item.sku,
            name: item.name,
            quantity: qty,
            unitPrice,
            discountPct: 0,
            lineTotal,
          },
        ],
        status: 'open',
      };
      return this.saveOrg(cur.orgId, {
        ...cur,
        posQuotations: [qt, ...cur.posQuotations],
      });
    }

    const qt = cur.posQuotations.find((q) => q.id === params.quotationId);
    if (!qt) throw new Error('عرض السعر غير موجود.');
    if (qt.status === 'converted') throw new Error('تم تحويل عرض السعر مسبقاً.');

    const line = qt.lines[0];
    const item = snap.items.find((i) => i.id === line?.itemId) || snap.items[0];
    if (!item) throw new Error('الصنف غير متاح للتحويل.');

    const orderNumber = `POS-2026-${1005 + cur.posOrders.length}`;
    const order = buildOfflinePosOrder({
      org: snap.organization,
      localId: `${cur.orgId}_pos_qt_${Date.now()}`,
      orderNumber,
      customerName: qt.customerName,
      priceList: qt.priceList,
      salesRepName: cur.employees[0]?.name || 'كاشير المبيعات',
      commissionPct: 2,
      paymentGateway: 'mada',
      cartLines: [{ item, quantity: line?.quantity || 1, discountPct: 0 }],
      offlineCreated: false,
    });

    const syncedState = this.syncPosOrders(cur.orgId, [order]);
    return this.saveOrg(cur.orgId, {
      ...syncedState,
      posQuotations: syncedState.posQuotations.map((q) =>
        q.id === qt.id
          ? { ...q, status: 'converted', convertedOrderNumber: order.orderNumber }
          : q
      ),
    });
  }

  // 4B. Manufacturing (BOM + Production + QC + Maintenance + MRP PO)
  manageProductionOrder(
    orgId: string,
    params: {
      action: 'create' | 'complete_qc';
      bomId?: string;
      plannedQty?: number;
      warehouseId?: string;
      orderId?: string;
      qcPassed?: boolean;
      qcNotes?: string;
    }
  ): OrgErpState {
    const snap = ledgerStore.getSnapshot(orgId);
    let cur = this.ensureOrg(snap.organization.id);

    if (params.action === 'create') {
      const bom = cur.bomRecipes.find((b) => b.id === params.bomId) || cur.bomRecipes[0];
      if (!bom) throw new Error('يرجى تعريف قائمة مواد (BOM) أولاً.');
      const qty = Math.max(1, Math.round(Number(params.plannedQty) || 1));
      const order: ProductionOrder = {
        id: `${cur.orgId}_prod_${Date.now()}`,
        orgId: cur.orgId,
        orderNumber: `MO-2026-${402 + cur.productionOrders.length}`,
        bomId: bom.id,
        finishedItemId: bom.finishedItemId,
        finishedItemName: bom.finishedItemName,
        plannedQty: qty,
        warehouseId: params.warehouseId || cur.warehouses[0]?.id || '',
        status: 'qc_pending',
        qcStatus: 'pending',
        qcNotes: 'قيد الفحص التشغيلي والجودة قبل الإدخال للمستودع',
        createdAt: new Date().toISOString(),
      };
      return this.saveOrg(cur.orgId, {
        ...cur,
        productionOrders: [order, ...cur.productionOrders],
      });
    }

    const order = cur.productionOrders.find((o) => o.id === params.orderId);
    if (!order) throw new Error('أمر الإنتاج غير موجود.');
    if (order.status === 'completed') throw new Error('تم إغلاق أمر الإنتاج مسبقاً.');

    if (params.qcPassed === false) {
      return this.saveOrg(cur.orgId, {
        ...cur,
        productionOrders: cur.productionOrders.map((o) =>
          o.id === order.id
            ? {
                ...o,
                qcStatus: 'rework',
                qcNotes: params.qcNotes?.trim() || 'مطلوب إعادة ضبط الجودة قبل الإدخال',
              }
            : o
        ),
      });
    }

    const bom = cur.bomRecipes.find((b) => b.id === order.bomId);
    const nextBalances = cur.warehouseStock.map((b) => ({ ...b }));
    const whId = order.warehouseId || cur.warehouses[0]?.id;

    if (whId && bom) {
      for (const comp of bom.components) {
        const bal = nextBalances.find(
          (b) => b.warehouseId === whId && b.itemId === comp.itemId
        );
        const deduct = round2(comp.qtyPerBatch * order.plannedQty);
        if (bal) {
          bal.qty = Math.max(0, round2(bal.qty - deduct));
        }
      }
      const finBal = nextBalances.find(
        (b) => b.warehouseId === whId && b.itemId === order.finishedItemId
      );
      if (finBal) {
        finBal.qty = round2(finBal.qty + order.plannedQty);
      } else {
        nextBalances.push({
          warehouseId: whId,
          itemId: order.finishedItemId,
          qty: order.plannedQty,
        });
      }
    }

    const finItem = snap.items.find((i) => i.id === order.finishedItemId);
    const mfgCostSar = round2(
      Math.max(100, (finItem?.lastPurchaseCost || 50) * order.plannedQty)
    );
    const invAcc = this.findAccount(cur, '1104');
    const cogsAcc = this.findAccount(cur, '5101');
    const res = this.appendAutoJournal(cur, {
      sourceType: 'stock',
      sourceRef: order.orderNumber,
      description: `قيد إنتاج واجتياز جودة (${order.orderNumber}): ${order.finishedItemName} × ${order.plannedQty}`,
      lines: [
        {
          accountId: invAcc.id,
          accountCode: invAcc.code,
          accountName: invAcc.name,
          costCenterId: cur.costCenters[0]?.id,
          debit: mfgCostSar,
          credit: 0,
        },
        {
          accountId: cogsAcc.id,
          accountCode: cogsAcc.code,
          accountName: cogsAcc.name,
          costCenterId: cur.costCenters[0]?.id,
          debit: 0,
          credit: mfgCostSar,
        },
      ],
    });
    cur = res.nextState;

    return this.saveOrg(cur.orgId, {
      ...cur,
      warehouseStock: nextBalances,
      productionOrders: cur.productionOrders.map((o) =>
        o.id === order.id
          ? {
              ...o,
              status: 'completed',
              qcStatus: 'passed',
              qcNotes: params.qcNotes?.trim() || 'مطابق للمواصفات وتمت إضافة الكمية للمستودع',
              completedAt: new Date().toISOString(),
            }
          : o
      ),
    });
  }

  manageMaintenanceTask(
    orgId: string,
    params: {
      action: 'add' | 'complete';
      taskId?: string;
      assetName?: string;
      taskType?: MaintenanceTask['taskType'];
      scheduledDate?: string;
      technician?: string;
      costSar?: number;
    }
  ): OrgErpState {
    const cur = this.ensureOrg(orgId);
    if (params.action === 'complete' && params.taskId) {
      return this.saveOrg(cur.orgId, {
        ...cur,
        maintenanceTasks: cur.maintenanceTasks.map((t) =>
          t.id === params.taskId ? { ...t, status: 'completed' } : t
        ),
      });
    }
    const task: MaintenanceTask = {
      id: `${cur.orgId}_mnt_${Date.now()}`,
      orgId: cur.orgId,
      assetName: params.assetName?.trim() || cur.fixedAssets[0]?.name || 'معدات تشغيل',
      taskType: params.taskType || 'preventive',
      scheduledDate: params.scheduledDate || new Date().toISOString().slice(0, 10),
      technician: params.technician?.trim() || 'فريق الصيانة',
      costSar: round2(Math.max(0, Number(params.costSar) || 350)),
      status: 'scheduled',
    };
    return this.saveOrg(cur.orgId, {
      ...cur,
      maintenanceTasks: [task, ...cur.maintenanceTasks],
    });
  }

  // 6B. Marketing Campaigns, Contracting, Fleet & Factory Lines
  manageMarketingCampaign(
    orgId: string,
    params: {
      action: 'add' | 'toggle';
      campaignId?: string;
      title?: string;
      channel?: MarketingCampaign['channel'];
      promoCode?: string;
      discountPct?: number;
      targetSegment?: MarketingCampaign['targetSegment'];
    }
  ): OrgErpState {
    const cur = this.ensureOrg(orgId);
    if (params.action === 'toggle' && params.campaignId) {
      return this.saveOrg(cur.orgId, {
        ...cur,
        marketingCampaigns: cur.marketingCampaigns.map((c) =>
          c.id === params.campaignId
            ? {
                ...c,
                status: c.status === 'active' ? 'completed' : 'active',
                sentCount: c.status !== 'active' ? c.sentCount + 40 : c.sentCount,
              }
            : c
        ),
      });
    }
    const camp: MarketingCampaign = {
      id: `${cur.orgId}_camp_${Date.now()}`,
      orgId: cur.orgId,
      title: params.title?.trim() || 'حملة ترويجية جديدة',
      channel: params.channel || 'whatsapp',
      promoCode: (params.promoCode || 'MADAR15').trim().toUpperCase(),
      discountPct: Math.max(1, Math.min(25, Number(params.discountPct) || 5)),
      targetSegment: params.targetSegment || 'all',
      status: 'active',
      sentCount: 85,
      conversionsCount: 12,
      revenueSar: 3450,
    };
    return this.saveOrg(cur.orgId, {
      ...cur,
      marketingCampaigns: [camp, ...cur.marketingCampaigns],
    });
  }

  manageContractingClaim(
    orgId: string,
    params: {
      action: 'add' | 'advance_status';
      claimId?: string;
      projectName?: string;
      clientName?: string;
      contractValueSar?: number;
      completionPct?: number;
      claimAmountSar?: number;
      retentionPct?: number;
    }
  ): OrgErpState {
    const cur = this.ensureOrg(orgId);
    if (params.action === 'advance_status' && params.claimId) {
      return this.saveOrg(cur.orgId, {
        ...cur,
        contractingClaims: cur.contractingClaims.map((cl) =>
          cl.id === params.claimId
            ? {
                ...cl,
                status:
                  cl.status === 'submitted'
                    ? 'certified'
                    : cl.status === 'certified'
                    ? 'paid'
                    : 'submitted',
              }
            : cl
        ),
      });
    }
    const totals = computeContractingClaimTotals(
      Number(params.claimAmountSar) || 25000,
      Number(params.retentionPct) || 10
    );
    const claim: ContractingClaim = {
      id: `${cur.orgId}_claim_${Date.now()}`,
      orgId: cur.orgId,
      claimNumber: `IPC-2026-${String(cur.contractingClaims.length + 1).padStart(2, '0')}`,
      projectName: params.projectName?.trim() || 'مشروع مقاولات وتجهيز',
      clientName: params.clientName?.trim() || cur.crmCustomers[0]?.name || 'عميل مشاريع',
      contractValueSar: round2(Number(params.contractValueSar) || 150000),
      completionPct: Math.min(100, Math.max(5, Number(params.completionPct) || 35)),
      claimAmountSar: totals.claimAmountSar,
      retentionSar: totals.retentionSar,
      netPayableSar: totals.netPayableSar,
      status: 'submitted',
      costCenterId: cur.costCenters[0]?.id,
    };
    return this.saveOrg(cur.orgId, {
      ...cur,
      contractingClaims: [claim, ...cur.contractingClaims],
    });
  }

  manageFleetVehicle(
    orgId: string,
    params: {
      action: 'add' | 'rent' | 'return';
      vehicleId?: string;
      plateNumber?: string;
      vehicleModel?: string;
      dailyRateSar?: number;
      renterName?: string;
    }
  ): OrgErpState {
    const cur = this.ensureOrg(orgId);
    if (params.action === 'add') {
      const veh: FleetRentalVehicle = {
        id: `${cur.orgId}_flt_${Date.now()}`,
        orgId: cur.orgId,
        plateNumber: params.plateNumber?.trim() || 'ر ي ض 2026',
        vehicleModel: params.vehicleModel?.trim() || 'فان توصيل مبرد 2026',
        dailyRateSar: round2(Number(params.dailyRateSar) || 220),
        status: 'available',
        odometerKm: 4500,
      };
      return this.saveOrg(cur.orgId, { ...cur, fleetVehicles: [veh, ...cur.fleetVehicles] });
    }
    return this.saveOrg(cur.orgId, {
      ...cur,
      fleetVehicles: cur.fleetVehicles.map((v) => {
        if (v.id !== params.vehicleId) return v;
        if (params.action === 'rent') {
          return {
            ...v,
            status: 'rented',
            currentRenterName: params.renterName?.trim() || cur.crmCustomers[0]?.name || 'عميل تأجير',
            returnDueDate: new Date(Date.now() + 5 * 86400_000).toISOString().slice(0, 10),
          };
        }
        return {
          ...v,
          status: 'available',
          currentRenterName: undefined,
          returnDueDate: undefined,
          odometerKm: v.odometerKm + 260,
        };
      }),
    });
  }

  manageFactoryLine(
    orgId: string,
    params: { action: 'toggle' | 'log_output'; lineId: string; units?: number }
  ): OrgErpState {
    const cur = this.ensureOrg(orgId);
    return this.saveOrg(cur.orgId, {
      ...cur,
      factoryLines: cur.factoryLines.map((line) => {
        if (line.id !== params.lineId) return line;
        if (params.action === 'toggle') {
          const nextStatus = line.status === 'running' ? 'idle' : 'running';
          return {
            ...line,
            status: nextStatus,
            oeePct:
              nextStatus === 'running'
                ? round2(Math.min(99, (line.actualOutputUnits / Math.max(1, line.shiftCapacityUnits)) * 100 || 82))
                : 0,
          };
        }
        const added = Math.max(1, Math.round(Number(params.units) || 25));
        const nextOut = line.actualOutputUnits + added;
        return {
          ...line,
          status: 'running',
          actualOutputUnits: nextOut,
          oeePct: round2(Math.min(99.5, (nextOut / Math.max(1, line.shiftCapacityUnits)) * 100)),
        };
      }),
    });
  }

  updateHostingConfig(
    orgId: string,
    config: Partial<HostingDeploymentConfig>
  ): OrgErpState {
    const cur = this.ensureOrg(orgId);
    return this.saveOrg(cur.orgId, {
      ...cur,
      hostingConfig: {
        ...cur.hostingConfig,
        ...config,
      },
    });
  }

  syncBankConnection(orgId: string, connectionId: string): OrgErpState {
    const cur = this.ensureOrg(orgId);
    const nowIso = new Date().toISOString();
    return this.saveOrg(cur.orgId, {
      ...cur,
      bankConnections: cur.bankConnections.map((b) =>
        b.id === connectionId
          ? {
              ...b,
              status: 'connected',
              lastSyncedAt: nowIso,
            }
          : b
      ),
    });
  }

  recordRecurringReminderSent(
    orgId: string,
    templateId: string,
    customerPhone?: string
  ): OrgErpState {
    const cur = this.ensureOrg(orgId);
    const nowIso = new Date().toISOString();
    return this.saveOrg(cur.orgId, {
      ...cur,
      recurringInvoices: cur.recurringInvoices.map((r) =>
        r.id === templateId
          ? {
              ...r,
              customerPhone: customerPhone?.trim() || r.customerPhone,
              lastReminderAt: nowIso,
              remindersSentCount: (r.remindersSentCount || 0) + 1,
            }
          : r
      ),
    });
  }

  createApprovalRequest(
    orgId: string,
    params: {
      kind: ApprovalRequestKind;
      referenceCode?: string;
      title: string;
      partyName: string;
      amountSar: number;
      reason?: string;
      createdByRole: 'accountant' | 'owner' | 'sales_rep';
    }
  ): OrgErpState {
    const cur = this.ensureOrg(orgId);
    const amount = round2(Number(params.amountSar) || 0);
    if (!params.title?.trim() || !params.partyName?.trim() || amount <= 0) {
      throw new Error('يرجى إدخال عنوان الطلب واسم الجهة والمبلغ.');
    }
    const existing = cur.approvalRequests || [];
    const reqItem: ApprovalRequestItem = {
      id: `${cur.orgId}_apr_${Date.now()}`,
      orgId: cur.orgId,
      kind: params.kind,
      referenceCode:
        params.referenceCode?.trim() ||
        `APR-2026-${100 + existing.length + 1}`,
      title: params.title.trim(),
      partyName: params.partyName.trim(),
      amountSar: amount,
      reason: params.reason?.trim() || undefined,
      createdByRole: params.createdByRole,
      createdAt: new Date().toISOString(),
      status: 'pending_accountant',
      steps: [
        {
          stepNumber: 1,
          roleRequired: 'accountant',
          label: 'مراجعة المحاسب والمطابقة المالية',
          status: 'pending',
        },
        {
          stepNumber: 2,
          roleRequired: 'owner',
          label: 'الاعتماد النهائي من المدير المالي / المالك',
          status: 'pending',
        },
      ],
    };
    return this.saveOrg(cur.orgId, {
      ...cur,
      approvalRequests: [reqItem, ...existing],
    });
  }

  actOnApprovalRequest(
    orgId: string,
    requestId: string,
    params: {
      actorRole: 'accountant' | 'owner';
      decision: 'approve' | 'reject';
      note?: string;
    }
  ): OrgErpState {
    const cur = this.ensureOrg(orgId);
    const list = cur.approvalRequests || [];
    const target = list.find((a) => a.id === requestId);
    if (!target) {
      throw new Error('طلب الاعتماد غير موجود.');
    }
    if (target.status === 'approved' || target.status === 'rejected') {
      throw new Error('تم البت في هذا الطلب مسبقاً.');
    }

    const nowIso = new Date().toISOString();
    const note = params.note?.trim() || undefined;

    if (target.status === 'pending_accountant') {
      if (params.actorRole !== 'accountant' && params.actorRole !== 'owner') {
        throw new Error('الخطوة الأولى تتطلب صلاحية المحاسب أو المدير المالي.');
      }
      const nextStatus =
        params.decision === 'approve' ? 'pending_owner' : 'rejected';
      const updated: ApprovalRequestItem = {
        ...target,
        status: nextStatus,
        steps: target.steps.map((s) =>
          s.stepNumber === 1
            ? {
                ...s,
                status: params.decision === 'approve' ? 'approved' : 'rejected',
                decidedByRole: params.actorRole,
                decidedAt: nowIso,
                note,
              }
            : s
        ),
      };
      return this.saveOrg(cur.orgId, {
        ...cur,
        approvalRequests: list.map((a) => (a.id === requestId ? updated : a)),
      });
    }

    // Step 2: strictly owner / CFO only
    if (params.actorRole !== 'owner') {
      throw new Error('الاعتماد النهائي يتطلب صلاحية المدير المالي / المالك فقط.');
    }
    const updated: ApprovalRequestItem = {
      ...target,
      status: params.decision === 'approve' ? 'approved' : 'rejected',
      steps: target.steps.map((s) =>
        s.stepNumber === 2
          ? {
              ...s,
              status: params.decision === 'approve' ? 'approved' : 'rejected',
              decidedByRole: params.actorRole,
              decidedAt: nowIso,
              note,
            }
          : s
      ),
    };
    return this.saveOrg(cur.orgId, {
      ...cur,
      approvalRequests: list.map((a) => (a.id === requestId ? updated : a)),
    });
  }
}

export const erpStore = new ErpStore();
