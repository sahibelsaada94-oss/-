import 'dotenv/config';
import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  composeCfoWhatsAppPerformanceReport,
  convertToSar,
  decodeZatcaTlvBase64,
  DEFAULT_WHATSAPP_REPORT_SCHEDULE,
  evaluatePurchaseVariance,
  matchBankTransferReceiptToLedger,
  normalizeExchangeRate,
  normalizeWhatsAppReportSchedule,
  parseCurrencyCode,
  parseSaudiBankCsv,
  resolveCollectionStageForInvoice,
  round2,
  shouldDispatchScheduledReport,
  validateSalesOffer,
} from './src/lib/ledgerEngine';
import { BANK_IMPORT_BATCH_SAMPLE } from './src/lib/seedData';
import type {
  ActivityType,
  Alert,
  CsvColumnMapping,
  CsvDelimiter,
  ExchangeRatesToSar,
  ExpenseBudgetCategory,
  Invoice,
  PaymentMethod,
  SupportedCurrency,
  UserRole,
  WhatsAppReportDispatch,
  WhatsAppReportSchedule,
} from './src/types/ledger';
import {
  answerFinancialCfoQuestion,
  extractBankReceiptWithAI,
  extractExpenseWithAI,
  extractPurchaseInvoiceWithAI,
  parseCollectionReplyWithAI,
  runSalesAgentTurn,
} from './server/ai';
import { auditLogStore, type AuditCategory } from './server/auditLog';
import { authStore, AuthStoreError, isProtectedRole } from './server/authStore';
import { erpStore } from './server/erpStore';
import { findDueRecurringReminders } from './server/recurringReminderScheduler';
import { ledgerStore } from './server/store';
import {
  deliverWhatsAppReportMessage,
  getWhatsAppCloudStatus,
} from './server/whatsapp';
import {
  evaluateAutomatedWhatsAppSend,
  normalizeWaPhone,
} from './server/whatsappGuardrails';

function extractBearerToken(req: express.Request): string | null {
  const authHeader = req.header('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice('Bearer '.length).trim();
  return token.length > 0 ? token : null;
}

function getAuthenticatedSession(req: express.Request) {
  const token = extractBearerToken(req);
  if (!token) return null;
  return authStore.verifyToken(token);
}

function requireRole(
  req: express.Request,
  res: express.Response,
  allowed: UserRole[]
): boolean {
  const session = getAuthenticatedSession(req);
  if (!session) {
    res.status(401).json({
      error: 'يرجى تسجيل الدخول للوصول إلى النظام وتنفيذ هذا الإجراء.',
    });
    return false;
  }
  if (!allowed.includes(session.role)) {
    res.status(403).json({
      error: 'صلاحية الدور الحالي لا تسمح بتنفيذ هذا الإجراء. يرجى تسجيل الدخول بدور مخوّل.',
    });
    return false;
  }
  return true;
}

function getClientIp(req: express.Request): string {
  const forwarded = req.header('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return req.ip || req.socket.remoteAddress || 'unknown';
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '12mb' }));

  // ============ Authentication & Role Password API (/api/auth/*) ============
  app.get('/api/auth/status', (req, res) => {
    const token = extractBearerToken(req);
    res.json(authStore.getPublicStatus(token));
  });

  app.post('/api/auth/setup', (req, res) => {
    try {
      const { role, password } = (req.body || {}) as {
        role?: string;
        password?: string;
      };
      if (!role || !isProtectedRole(role)) {
        return res.status(400).json({ error: 'يرجى تحديد دور صالح (المدير المالي أو المحاسب).' });
      }
      const result = authStore.setupInitialPassword(role, password, getClientIp(req));
      auditLogStore.record({
        category: 'password',
        action: 'password_setup',
        actorRole: role,
        targetLabel: role === 'owner' ? 'المدير المالي / المالك' : 'المحاسب',
        summary: 'تم إعداد كلمة السر الأولية للدور بنجاح.',
        status: 'ok',
        ip: getClientIp(req),
      });
      res.status(201).json(result);
    } catch (err) {
      const status = err instanceof AuthStoreError ? err.status : 400;
      res.status(status).json({ error: (err as Error).message });
    }
  });

  app.post('/api/auth/login', (req, res) => {
    const reqRole = (req.body as { role?: string } | undefined)?.role;
    const ip = getClientIp(req);
    try {
      const { role, password } = (req.body || {}) as {
        role?: string;
        password?: string;
      };
      if (role !== 'owner' && role !== 'accountant' && role !== 'sales_rep') {
        return res.status(400).json({ error: 'الدور المحدد غير صالح.' });
      }
      const result = authStore.login(role, password, ip);
      auditLogStore.record({
        category: 'auth',
        action: 'login_success',
        actorRole: role,
        targetLabel:
          role === 'owner'
            ? 'المدير المالي / المالك'
            : role === 'accountant'
            ? 'المحاسب'
            : 'موظف المبيعات',
        summary: 'تسجيل دخول ناجح إلى النظام.',
        status: 'ok',
        ip,
      });
      res.json(result);
    } catch (err) {
      const status = err instanceof AuthStoreError ? err.status : 400;
      if (reqRole === 'owner' || reqRole === 'accountant' || reqRole === 'sales_rep') {
        auditLogStore.record({
          category: 'auth',
          action: 'login_failed',
          actorRole: reqRole,
          targetLabel:
            reqRole === 'owner'
              ? 'المدير المالي / المالك'
              : reqRole === 'accountant'
              ? 'المحاسب'
              : 'موظف المبيعات',
          summary: (err as Error).message || 'فشل محاولة تسجيل الدخول.',
          status: status === 429 ? 'denied' : 'warning',
          ip,
        });
      }
      res.status(status).json({ error: (err as Error).message });
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    const session = getAuthenticatedSession(req);
    const token = extractBearerToken(req);
    authStore.logout(token);
    if (session) {
      auditLogStore.record({
        category: 'auth',
        action: 'logout',
        actorRole: session.role,
        targetLabel:
          session.role === 'owner'
            ? 'المدير المالي / المالك'
            : session.role === 'accountant'
            ? 'المحاسب'
            : 'موظف المبيعات',
        summary: 'تم تسجيل الخروج وإلغاء الجلسة.',
        status: 'ok',
        ip: getClientIp(req),
      });
    }
    res.json({ ok: true });
  });

  app.post('/api/auth/change-password', (req, res) => {
    const session = getAuthenticatedSession(req);
    if (!session) {
      return res.status(401).json({ error: 'يرجى تسجيل الدخول أولاً.' });
    }
    try {
      const { targetRole, currentPassword, newPassword } = (req.body || {}) as {
        targetRole?: string;
        currentPassword?: string;
        newPassword?: string;
      };
      if (!targetRole || !isProtectedRole(targetRole)) {
        return res.status(400).json({ error: 'يرجى تحديد دور صالح لتحديث كلمة السر.' });
      }
      const updated = authStore.changePassword({
        actorRole: session.role,
        targetRole,
        currentPassword,
        newPassword,
      });
      auditLogStore.record({
        category: 'password',
        action: 'password_change',
        actorRole: session.role,
        targetLabel: targetRole === 'owner' ? 'المدير المالي / المالك' : 'المحاسب',
        summary: 'تم تحديث كلمة السر بنجاح.',
        status: 'ok',
        ip: getClientIp(req),
      });
      res.json({ ok: true, role: targetRole, status: updated });
    } catch (err) {
      const status = err instanceof AuthStoreError ? err.status : 400;
      res.status(status).json({ error: (err as Error).message });
    }
  });

  app.get('/api/audit-log', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant'])) return;
    const rawCat = String(req.query.category || 'all');
    const allowedCats: Array<AuditCategory | 'all'> = [
      'all',
      'auth',
      'password',
      'approval',
      'accounting',
      'reminder',
    ];
    const category = allowedCats.includes(rawCat as AuditCategory | 'all')
      ? (rawCat as AuditCategory | 'all')
      : 'all';
    const query = String(req.query.q || '');
    const orgId = req.query.orgId ? String(req.query.orgId) : undefined;
    const limit = Number(req.query.limit) || 120;
    res.json({
      entries: auditLogStore.list({ category, query, orgId, limit }),
    });
  });

  // Unified ledger state
  app.get('/api/ledger', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant', 'sales_rep'])) return;
    const orgId =
      typeof req.query.orgId === 'string' ? req.query.orgId : undefined;
    res.json(ledgerStore.getSnapshot(orgId));
  });

  // Switch active organization (multi-tenant demo)
  app.post('/api/org/switch', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant', 'sales_rep'])) return;
    try {
      const { orgId } = req.body as { orgId?: string };
      if (!orgId) {
        return res.status(400).json({ error: 'يرجى تحديد المنشأة.' });
      }
      const snapshot = ledgerStore.switchOrg(orgId);
      res.json(snapshot);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Reset / Generate sample dataset (owner only)
  app.post('/api/seed/reset', (req, res) => {
    if (!requireRole(req, res, ['owner'])) return;
    const { activityType } = (req.body || {}) as { activityType?: ActivityType };
    const snapshot = ledgerStore.resetSeed(activityType || 'specialty_coffee');
    erpStore.resetAll();
    res.json(snapshot);
  });

  // Action on Daily Feed Alert
  app.post('/api/alerts/:id/action', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant'])) return;
    try {
      const { action, note } = req.body as {
        action?: 'approve' | 'dispute' | 'resolve';
        note?: string;
      };
      if (!action || !['approve', 'dispute', 'resolve'].includes(action)) {
        return res.status(400).json({ error: 'إجراء غير صالح.' });
      }
      const snapshot = ledgerStore.actOnAlert(req.params.id, action, note);
      res.json(snapshot);
    } catch (err) {
      res.status(404).json({ error: (err as Error).message });
    }
  });

  // Workflow #1: WhatsApp Purchase Invoice Ingestion (image/PDF/text/ZATCA JSON)
  app.post('/api/purchases/ingest', async (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant'])) return;
    try {
      const { orgId, source, rawText, fileBase64, mimeType, fileName } =
        req.body as {
          orgId?: string;
          source?: Invoice['source'];
          rawText?: string;
          fileBase64?: string;
          mimeType?: string;
          fileName?: string;
        };

      if (!rawText?.trim() && !fileBase64) {
        return res.status(400).json({
          error: 'يرجى إرفاق صورة/ملف الفاتورة أو لصق نصها أو بيانات QR.',
        });
      }

      const snapshot = ledgerStore.getSnapshot(orgId);
      const extracted = await extractPurchaseInvoiceWithAI({
        rawText: rawText?.trim(),
        fileBase64,
        mimeType,
        catalogItems: snapshot.items,
      });

      const evaluation = evaluatePurchaseVariance(
        extracted,
        snapshot.items,
        snapshot.organization.vatRate
      );

      const now = Date.now();
      const invId = `inv_pur_${now}`;
      const existingSupplier = snapshot.parties.find(
        (p) =>
          p.type === 'supplier' &&
          p.name.trim() === extracted.supplierName.trim()
      );

      const status: Invoice['status'] =
        evaluation.hasVariance || evaluation.needsHumanReview
          ? 'pending_review'
          : 'approved';

      const invoice: Invoice = {
        id: invId,
        orgId: snapshot.organization.id,
        direction: 'purchase',
        invoiceNumber:
          extracted.invoiceNumber?.trim() || `INV-TMP-${String(now).slice(-4)}`,
        partyId: existingSupplier?.id || `sup_${now}`,
        partyName: extracted.supplierName?.trim() || 'مورد غير محدد (للمراجعة)',
        issueDate:
          extracted.issueDate?.trim() || new Date().toISOString().slice(0, 10),
        subtotal: extracted.subtotal,
        vatAmount: extracted.vatAmount,
        totalAmount: extracted.totalAmount,
        status,
        source: source || (fileBase64 ? 'whatsapp_image' : 'whatsapp_pdf'),
        hasVariance: evaluation.hasVariance,
        needsHumanReview: evaluation.needsHumanReview,
        reviewReason:
          evaluation.reviewReasons.length > 0
            ? evaluation.reviewReasons.join(' | ')
            : fileName
            ? `تم الاستخراج من ${fileName}`
            : undefined,
        createdAt: new Date(now).toISOString(),
      };

      const newAlerts: Omit<Alert, 'id' | 'orgId' | 'createdAt'>[] = [];
      if (evaluation.hasVariance) {
        newAlerts.push({
          type: 'price_hike',
          severity: 'high',
          title: `تنبيه تباين سعر في فاتورة ${invoice.partyName}`,
          description: evaluation.reviewReasons[0] || 'تباين في سعر الشراء عن آخر توريد.',
          entityType: 'invoice',
          entityId: invId,
          status: 'open',
          amountImpact: Math.abs(evaluation.totalPriceImpactSar) || undefined,
        });
      } else if (evaluation.needsHumanReview) {
        newAlerts.push({
          type: 'unclear_invoice',
          severity: 'high',
          title: `حقول غير واضحة في فاتورة ${invoice.partyName}`,
          description:
            evaluation.reviewReasons[0] ||
            'بعض الأرقام غير مقروءة وتحتاج تأكيداً يدوياً.',
          entityType: 'invoice',
          entityId: invId,
          status: 'open',
          amountImpact: invoice.totalAmount ?? undefined,
        });
      }

      ledgerStore.addPurchaseInvoice({
        orgId: snapshot.organization.id,
        invoice,
        items: evaluation.evaluatedItems,
        newAlerts,
      });

      res.json({
        snapshot: ledgerStore.getSnapshot(snapshot.organization.id),
        createdInvoiceId: invId,
      });
    } catch (err) {
      res.status(500).json({
        error:
          (err as Error).message ||
          'تعذر تحليل فاتورة المشتريات عبر الذكاء الاصطناعي.',
      });
    }
  });

  // Human-in-the-Loop Invoice Review / Approval / Dispute
  app.post('/api/invoices/:id/decision', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant'])) return;
    try {
      const { decision, editedItems } = req.body as {
        decision?: 'approved' | 'disputed';
        editedItems?: Array<{
          id: string;
          quantity: number | null;
          unitPrice: number | null;
          lineTotal: number | null;
        }>;
      };
      if (!decision || !['approved', 'disputed'].includes(decision)) {
        return res.status(400).json({ error: 'قرار غير صالح.' });
      }
      const snapshot = ledgerStore.decideInvoice({
        invoiceId: req.params.id,
        decision,
        editedItems,
      });
      res.json(snapshot);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Workflow #3: Create a new WhatsApp sales conversation
  app.post('/api/sales/conversations', (req, res) => {
    if (!requireRole(req, res, ['owner', 'sales_rep'])) return;
    try {
      const { orgId, customerName, customerPhone } = req.body as {
        orgId?: string;
        customerName?: string;
        customerPhone?: string;
      };
      if (!customerName?.trim()) {
        return res.status(400).json({ error: 'يرجى إدخال اسم العميل.' });
      }
      const snapshot = ledgerStore.getSnapshot(orgId);
      const conv = ledgerStore.createConversation(
        snapshot.organization.id,
        customerName,
        customerPhone || '+966500000111'
      );
      res.json({
        conversation: conv,
        snapshot: ledgerStore.getSnapshot(snapshot.organization.id),
      });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Workflow #3: Send customer WhatsApp message -> AI Saudi Sales Agent
  app.post('/api/sales/conversations/:id/message', async (req, res) => {
    if (!requireRole(req, res, ['owner', 'sales_rep'])) return;
    try {
      const { text } = req.body as { text?: string };
      if (!text?.trim()) {
        return res.status(400).json({ error: 'نص الرسالة مطلوب.' });
      }

      const activeSnapshot = ledgerStore.getSnapshot();
      const conv = activeSnapshot.conversations.find(
        (c) => c.id === req.params.id
      );
      if (!conv) {
        return res.status(404).json({ error: 'المحادثة غير موجودة.' });
      }

      const history = activeSnapshot.messages.filter(
        (m) => m.conversationId === conv.id
      );

      const aiResult = await runSalesAgentTurn({
        org: activeSnapshot.organization,
        customerName: conv.partyName,
        history,
        customerMessage: text.trim(),
        catalogItems: activeSnapshot.items,
      });

      const invoiceToCreate =
        aiResult.intent === 'create_invoice' &&
        aiResult.proposedItems.length > 0
          ? {
              partyId: conv.partyId,
              partyName: conv.partyName,
              paymentMethod: aiResult.paymentMethod,
              lines: aiResult.proposedItems
                .map((pi) => {
                  const item = activeSnapshot.items.find(
                    (i) => i.id === pi.itemId
                  );
                  if (!item) return null;
                  return {
                    itemId: item.id,
                    description: item.name,
                    quantity: pi.quantity,
                    unitPrice: pi.proposedUnitPrice,
                  };
                })
                .filter((x): x is NonNullable<typeof x> => x !== null),
            }
          : undefined;

      const result = ledgerStore.appendSalesExchange({
        conversationId: conv.id,
        customerText: text.trim(),
        agentReplyText: aiResult.replyText,
        guardrailNote: aiResult.guardrailNote,
        needsHumanHandover: aiResult.needsHumanHandover,
        invoiceToCreate,
      });

      res.json(result);
    } catch (err) {
      res.status(500).json({
        error:
          (err as Error).message ||
          'تعذر معالجة رد وكيل المبيعات. تحقق من إعدادات Gemini API.',
      });
    }
  });

  // Workflow #3: Deterministic manual/quick invoice issue inside conversation (enforcing guardrails!)
  app.post('/api/sales/conversations/:id/issue-invoice', (req, res) => {
    if (!requireRole(req, res, ['owner', 'sales_rep'])) return;
    try {
      const {
        itemId,
        quantity,
        unitPrice,
        paymentMethod,
        currency,
        exchangeRateToSar,
      } = req.body as {
        itemId?: string;
        quantity?: number;
        unitPrice?: number;
        paymentMethod?: PaymentMethod;
        currency?: SupportedCurrency;
        exchangeRateToSar?: number;
      };
      const snapshot = ledgerStore.getSnapshot();
      const conv = snapshot.conversations.find((c) => c.id === req.params.id);
      if (!conv) {
        return res.status(404).json({ error: 'المحادثة غير موجودة.' });
      }
      const item = snapshot.items.find((i) => i.id === itemId);
      if (!item) {
        return res.status(404).json({ error: 'الصنف غير موجود.' });
      }

      const qty = Number(quantity) || 1;
      const safeCurrency: SupportedCurrency = parseCurrencyCode(currency);
      const rateToSar = normalizeExchangeRate(
        safeCurrency,
        typeof exchangeRateToSar === 'number'
          ? exchangeRateToSar
          : Number(exchangeRateToSar),
        snapshot.organization.exchangeRates
      );

      const rawUnitPrice = Number(unitPrice);
      const requestedOriginalPrice =
        Number.isFinite(rawUnitPrice) && rawUnitPrice > 0
          ? round2(rawUnitPrice)
          : safeCurrency === 'SAR'
          ? item.sellingPrice
          : round2(item.sellingPrice / rateToSar);

      const requestedPriceSar =
        safeCurrency === 'SAR'
          ? requestedOriginalPrice
          : convertToSar(
              requestedOriginalPrice,
              safeCurrency,
              rateToSar,
              snapshot.organization.exchangeRates
            );

      const validation = validateSalesOffer(
        item,
        requestedPriceSar,
        qty,
        snapshot.organization.maxDiscountPct
      );

      if (!validation.allowed) {
        return res.status(400).json({ error: validation.reason });
      }

      const lineTotalSar = round2(qty * validation.clampedUnitPrice);
      const totalWithVatSar = round2(
        lineTotalSar * (1 + snapshot.organization.vatRate)
      );
      const origSubtotal = round2(qty * requestedOriginalPrice);
      const origTotalWithVat = round2(
        origSubtotal * (1 + snapshot.organization.vatRate)
      );
      const currencyUnitStr =
        safeCurrency === 'SAR' ? 'ر.س' : safeCurrency;

      const customerText =
        safeCurrency === 'SAR'
          ? `أوافق على طلب ${qty} ${item.unit} من ${item.name} بسعر ${validation.clampedUnitPrice} ر.س للوحدة، أرسل لي الفاتورة ورابط السداد.`
          : `أوافق على طلب ${qty} ${item.unit} من ${item.name} بسعر ${requestedOriginalPrice.toFixed(2)} ${currencyUnitStr} للوحدة (بسعر صرف ${rateToSar})، أرسل لي الفاتورة ورابط السداد.`;

      const agentReplyText =
        safeCurrency === 'SAR'
          ? `تم اعتماد الطلب وإصدار الفاتورة الضريبية بمبلغ ${totalWithVatSar.toFixed(2)} ر.س (شامل 15% ضريبة). تفضل رابط السداد الإلكتروني أدناه:`
          : `تم اعتماد الطلب وإصدار الفاتورة الضريبية بمبلغ ${origTotalWithVat.toFixed(2)} ${currencyUnitStr} (المعادل ${totalWithVatSar.toFixed(2)} ر.س شامل 15% ضريبة وفق سعر صرف ${rateToSar}). تفضل رابط السداد الإلكتروني أدناه:`;

      const result = ledgerStore.appendSalesExchange({
        conversationId: conv.id,
        customerText,
        agentReplyText,
        guardrailNote: `تم التحقق من الحد الأدنى (${validation.strictFloorPrice} ر.س) وسقف الخصم (${snapshot.organization.maxDiscountPct}%)`,
        invoiceToCreate: {
          partyId: conv.partyId,
          partyName: conv.partyName,
          currency: safeCurrency,
          exchangeRateToSar: rateToSar,
          paymentMethod: paymentMethod || 'payment_link',
          lines: [
            {
              itemId: item.id,
              description: item.name,
              quantity: qty,
              unitPrice: validation.clampedUnitPrice,
              originalUnitPrice: requestedOriginalPrice,
            },
          ],
        },
      });

      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Simulate payment link paid by customer
  app.post('/api/payments/:id/simulate-pay', (req, res) => {
    if (!requireRole(req, res, ['owner', 'sales_rep'])) return;
    try {
      const { method } = (req.body || {}) as { method?: PaymentMethod };
      const snapshot = ledgerStore.simulatePaymentPaid(req.params.id, method);
      res.json(snapshot);
    } catch (err) {
      res.status(404).json({ error: (err as Error).message });
    }
  });

  // Workflow #2: Import bank statement rows & run auto-reconciliation
  app.post('/api/reconciliation/import', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant'])) return;
    try {
      const { orgId, useSample, rows } = req.body as {
        orgId?: string;
        useSample?: boolean;
        rows?: Array<{
          bankName: string;
          reference: string;
          valueDate: string;
          description: string;
          creditAmount: number;
          currency?: SupportedCurrency;
          exchangeRateToSar?: number;
          originalCreditAmount?: number;
        }>;
      };
      const snapshot = ledgerStore.getSnapshot(orgId);
      const payloadRows = useSample
        ? BANK_IMPORT_BATCH_SAMPLE
        : Array.isArray(rows)
        ? rows
        : [];

      if (payloadRows.length === 0) {
        return res.status(400).json({
          error: 'لا توجد حركات بنكية صالحة للاستيراد.',
        });
      }

      const normalizedRows = payloadRows.map((row) => {
        const cur: SupportedCurrency = parseCurrencyCode((row as { currency?: string }).currency);
        const rate = normalizeExchangeRate(
          cur,
          (row as { exchangeRateToSar?: number }).exchangeRateToSar,
          snapshot.organization.exchangeRates
        );
        const orig = Number(
          (row as { originalCreditAmount?: number }).originalCreditAmount ??
            row.creditAmount
        );
        return {
          ...row,
          currency: cur,
          exchangeRateToSar: rate,
          originalCreditAmount: round2(orig),
          creditAmount: convertToSar(
            orig,
            cur,
            rate,
            snapshot.organization.exchangeRates
          ),
        };
      });

      const nextSnapshot = ledgerStore.importBankTransactions(
        snapshot.organization.id,
        normalizedRows
      );
      res.json(nextSnapshot);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Workflow #2: Import bank statement CSV text
  app.post('/api/reconciliation/import-csv', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant'])) return;
    try {
      const {
        orgId,
        csvText,
        defaultBankName,
        defaultCurrency,
        exchangeRateToSar,
        delimiter,
        hasHeaderRow,
        columnMapping,
      } = req.body as {
        orgId?: string;
        csvText?: string;
        defaultBankName?: string;
        defaultCurrency?: SupportedCurrency;
        exchangeRateToSar?: number;
        delimiter?: CsvDelimiter | 'auto';
        hasHeaderRow?: boolean;
        columnMapping?: Partial<CsvColumnMapping>;
      };
      if (!csvText?.trim()) {
        return res.status(400).json({ error: 'يرجى رفع أو لصق ملف CSV صالح.' });
      }
      const safeDelimiter: CsvDelimiter | 'auto' | undefined =
        delimiter === ',' || delimiter === ';' || delimiter === '\t' || delimiter === 'auto'
          ? delimiter
          : undefined;
      let safeMapping: Partial<CsvColumnMapping> | undefined;
      if (columnMapping && typeof columnMapping === 'object') {
        safeMapping = {};
        const allowedFields: Array<keyof CsvColumnMapping> = [
          'valueDate',
          'reference',
          'description',
          'creditAmount',
          'bankName',
          'currency',
          'exchangeRate',
        ];
        for (const field of allowedFields) {
          const val = columnMapping[field];
          if (val === null) {
            safeMapping[field] = null;
          } else if (
            typeof val === 'number' &&
            Number.isInteger(val) &&
            val >= 0
          ) {
            safeMapping[field] = val;
          }
        }
      }

      const snapshot = ledgerStore.getSnapshot(orgId);
      const safeCurrency = parseCurrencyCode(defaultCurrency);
      const rows = parseSaudiBankCsv(csvText, defaultBankName || 'مصرف الراجحي', {
        defaultCurrency: safeCurrency,
        exchangeRates: snapshot.organization.exchangeRates,
        rateOverride:
          typeof exchangeRateToSar === 'number' && exchangeRateToSar > 0
            ? exchangeRateToSar
            : undefined,
        delimiter: safeDelimiter,
        hasHeaderRow: typeof hasHeaderRow === 'boolean' ? hasHeaderRow : undefined,
        columnMapping: safeMapping,
      });
      if (rows.length === 0) {
        return res.status(400).json({
          error:
            'تعذر قراءة صفوف من ملف CSV. يرجى تعيين عمود الوصف وعمود المبلغ الدائن من أداة مطابقة الأعمدة أو التأكد من صحة الأرقام.',
        });
      }
      const nextSnapshot = ledgerStore.importBankTransactions(
        snapshot.organization.id,
        rows
      );
      res.json({ importedCount: rows.length, snapshot: nextSnapshot });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Resolve unmatched or fee-variance reconciliation exception
  app.post('/api/reconciliation/:id/resolve', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant'])) return;
    try {
      const { resolutionNote } = (req.body || {}) as {
        resolutionNote?: string;
      };
      const snapshot = ledgerStore.resolveReconciliation(
        req.params.id,
        resolutionNote || ''
      );
      res.json(snapshot);
    } catch (err) {
      res.status(404).json({ error: (err as Error).message });
    }
  });

  // ZATCA TLV Base64 decoder endpoint
  app.post('/api/zatca/decode', (req, res) => {
    const { qrPayload } = (req.body || {}) as { qrPayload?: string };
    if (!qrPayload?.trim()) {
      return res.status(400).json({ error: 'يرجى إدخال نص رمز ZATCA QR.' });
    }
    const decoded = decodeZatcaTlvBase64(qrPayload.trim());
    if (!decoded) {
      return res.status(400).json({
        error: 'تعذر فك تشفير الرمز كصيغة ZATCA TLV Base64 صالحة.',
      });
    }
    res.json({ decoded });
  });

  // WhatsApp Cloud API Webhook verification (Meta handshake)
  app.get('/api/webhooks/whatsapp', (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    const expectedToken =
      process.env.WHATSAPP_VERIFY_TOKEN || 'madar-whatsapp-verify';

    if (mode === 'subscribe' && token === expectedToken && challenge) {
      return res.status(200).send(String(challenge));
    }
    return res.status(403).json({ error: 'فشل التحقق من رمز الـ Webhook.' });
  });

  // WhatsApp Cloud API Webhook receiver (inbound customer messages -> Sales Agent)
  app.post('/api/webhooks/whatsapp', async (req, res) => {
    try {
      const body = req.body as {
        entry?: Array<{
          changes?: Array<{
            value?: {
              contacts?: Array<{ profile?: { name?: string }; wa_id?: string }>;
              messages?: Array<{
                from?: string;
                type?: string;
                text?: { body?: string };
              }>;
            };
          }>;
        }>;
      };

      const value = body.entry?.[0]?.changes?.[0]?.value;
      const incoming = value?.messages?.[0];
      const textBody = incoming?.text?.body?.trim();

      if (!incoming || !textBody) {
        return res.status(200).json({ received: true, ignored: true });
      }

      const rawPhone = incoming.from ? `+${incoming.from.replace(/^\+/, '')}` : '+966500000999';
      const contactName =
        value?.contacts?.[0]?.profile?.name || `عميل واتساب (${rawPhone})`;

      const active = ledgerStore.getSnapshot();
      let conv = active.conversations.find(
        (c) => c.partyPhone.replace(/\D/g, '') === rawPhone.replace(/\D/g, '')
      );
      if (!conv) {
        conv = ledgerStore.createConversation(
          active.organization.id,
          contactName,
          rawPhone
        );
      }

      const history = ledgerStore
        .getSnapshot(active.organization.id)
        .messages.filter((m) => m.conversationId === conv!.id);

      const aiResult = await runSalesAgentTurn({
        org: active.organization,
        customerName: conv.partyName,
        history,
        customerMessage: textBody,
        catalogItems: active.items,
      });

      const invoiceToCreate =
        aiResult.intent === 'create_invoice' &&
        aiResult.proposedItems.length > 0
          ? {
              partyId: conv.partyId,
              partyName: conv.partyName,
              paymentMethod: aiResult.paymentMethod,
              lines: aiResult.proposedItems
                .map((pi) => {
                  const item = active.items.find((i) => i.id === pi.itemId);
                  if (!item) return null;
                  return {
                    itemId: item.id,
                    description: item.name,
                    quantity: pi.quantity,
                    unitPrice: pi.proposedUnitPrice,
                  };
                })
                .filter((x): x is NonNullable<typeof x> => x !== null),
            }
          : undefined;

      const result = ledgerStore.appendSalesExchange({
        conversationId: conv.id,
        customerText: textBody,
        agentReplyText: aiResult.replyText,
        guardrailNote: aiResult.guardrailNote,
        needsHumanHandover: aiResult.needsHumanHandover,
        invoiceToCreate,
      });

      res.json({
        received: true,
        conversationId: conv.id,
        agentReply: aiResult.replyText,
        snapshot: result.snapshot,
      });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // WhatsApp CFO Scheduled Reports configuration (owner only)
  app.put('/api/whatsapp-reports/schedule', (req, res) => {
    if (!requireRole(req, res, ['owner'])) return;
    try {
      const { orgId, schedule } = req.body as {
        orgId?: string;
        schedule?: Partial<WhatsAppReportSchedule>;
      };
      if (!schedule || typeof schedule !== 'object') {
        return res
          .status(400)
          .json({ error: 'يرجى إرسال إعدادات جدول تقارير واتساب بشكل صحيح.' });
      }
      const active = ledgerStore.getSnapshot(orgId);
      const next = ledgerStore.updateWhatsAppReportSchedule(
        active.organization.id,
        schedule
      );
      res.json(next);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Trigger an immediate CFO performance report delivery via WhatsApp (owner or accountant)
  app.post('/api/whatsapp-reports/send-now', async (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant'])) return;
    try {
      const { orgId, scheduleOverride } = (req.body || {}) as {
        orgId?: string;
        scheduleOverride?: Partial<WhatsAppReportSchedule>;
      };
      const snapshot = ledgerStore.getSnapshot(orgId);
      const effectiveSchedule = normalizeWhatsAppReportSchedule(
        scheduleOverride,
        snapshot.organization.whatsappReportSchedule ||
          DEFAULT_WHATSAPP_REPORT_SCHEDULE
      );

      const messageText = composeCfoWhatsAppPerformanceReport(
        snapshot,
        effectiveSchedule.frequency,
        effectiveSchedule.sections
      );

      const delivery = await deliverWhatsAppReportMessage({
        recipientPhone: effectiveSchedule.cfoPhone,
        messageText,
      });

      const nowIso = new Date().toISOString();
      const dispatch: WhatsAppReportDispatch = {
        id: `wrd_${Date.now()}`,
        orgId: snapshot.organization.id,
        triggeredBy: 'manual_test',
        frequency: effectiveSchedule.frequency,
        recipientName: effectiveSchedule.cfoName,
        recipientPhone: effectiveSchedule.cfoPhone,
        scheduledSlotKey: `manual:${nowIso}`,
        sentAt: nowIso,
        deliveryChannel: delivery.deliveryChannel,
        status: delivery.status,
        messageText,
        errorDetail: delivery.errorDetail,
      };

      const nextSnapshot = ledgerStore.recordWhatsAppReportDispatch(dispatch);
      res.json({ dispatch, snapshot: nextSnapshot });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // Monthly Expense Budgets update (owner or accountant)
  app.put('/api/budgets', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant'])) return;
    try {
      const { orgId, expenseBudgets } = req.body as {
        orgId?: string;
        expenseBudgets?: ExpenseBudgetCategory[];
      };
      if (!Array.isArray(expenseBudgets)) {
        return res
          .status(400)
          .json({ error: 'يرجى إرسال مصفوفة بنود الميزانية بشكل صحيح.' });
      }
      const active = ledgerStore.getSnapshot(orgId);
      const next = ledgerStore.updateExpenseBudgets(
        active.organization.id,
        expenseBudgets
      );
      res.json(next);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Auto-archive records older than 1 year (owner or accountant)
  app.post('/api/archive/run', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant'])) return;
    try {
      const result = ledgerStore.runAutoArchiveNow();
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    }
  });

  // Restore an archived invoice or bank reconciliation back to active ledger
  app.post('/api/archive/restore', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant'])) return;
    try {
      const { entityType, id } = (req.body || {}) as {
        entityType?: 'invoice' | 'reconciliation';
        id?: string;
      };
      if (
        (entityType !== 'invoice' && entityType !== 'reconciliation') ||
        !id?.trim()
      ) {
        return res.status(400).json({
          error: 'يرجى تحديد نوع السجل (invoice أو reconciliation) ومعرفه.',
        });
      }
      const snapshot = ledgerStore.restoreArchivedRecord(entityType, id.trim());
      res.json(snapshot);
    } catch (err) {
      res.status(404).json({ error: (err as Error).message });
    }
  });

  // Settings & Guardrails update (owner only)
  app.patch('/api/settings', (req, res) => {
    if (!requireRole(req, res, ['owner'])) return;
    try {
      const {
        orgId,
        name,
        activityLabel,
        vatNumber,
        maxDiscountPct,
        currency,
        exchangeRates,
        phone,
        email,
        address,
        website,
        logoDataUrl,
        expenseBudgets,
        itemUpdates,
      } = req.body as {
        orgId?: string;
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
      };
      const active = ledgerStore.getSnapshot(orgId);
      const next = ledgerStore.updateSettings({
        orgId: active.organization.id,
        name,
        activityLabel,
        vatNumber,
        maxDiscountPct,
        currency,
        exchangeRates,
        phone,
        email,
        address,
        website,
        logoDataUrl,
        expenseBudgets,
        itemUpdates,
      });
      res.json(next);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // ============ ERP MODULES API (/api/erp/*) ============
  app.get('/api/erp/state', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant', 'sales_rep'])) return;
    const orgId = typeof req.query.orgId === 'string' ? req.query.orgId : undefined;
    res.json(erpStore.ensureOrg(orgId));
  });

  app.put('/api/erp/modules', (req, res) => {
    if (!requireRole(req, res, ['owner'])) return;
    try {
      const { orgId, enabledModules } = req.body as {
        orgId?: string;
        enabledModules: import('./src/types/erp').ErpModuleKey[];
      };
      if (!Array.isArray(enabledModules)) {
        return res.status(400).json({ error: 'قائمة الوحدات غير صالحة.' });
      }
      res.json(erpStore.updateModules(orgId || '', enabledModules));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/zatca/submit', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant', 'sales_rep'])) return;
    try {
      const { orgId, ...payload } = req.body as {
        orgId?: string;
        invoiceNumber: string;
        documentKind?: import('./src/types/erp').ZatcaDocumentKind;
        originalInvoiceNumber?: string;
        adjustmentReason?: string;
        partyName: string;
        buyerVatNumber?: string;
        invoiceType: import('./src/types/erp').ZatcaInvoiceType;
        phase: import('./src/types/erp').ZatcaPhase;
        subtotalSar: number;
      };
      res.json(erpStore.submitZatcaInvoice(orgId || '', payload));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/zatca/recurring', async (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant', 'sales_rep'])) return;
    try {
      const { orgId, ...payload } = req.body as {
        orgId?: string;
        action: 'add' | 'toggle' | 'run_now' | 'send_reminder';
        templateId?: string;
        title?: string;
        partyName?: string;
        buyerVatNumber?: string;
        invoiceType?: import('./src/types/erp').ZatcaInvoiceType;
        frequency?: 'weekly' | 'monthly' | 'quarterly';
        subtotalSar?: number;
        customerPhone?: string;
        autoRemindWhatsApp?: boolean;
        reminderDaysBefore?: number;
      };
      if (payload.action === 'send_reminder') {
        const erp = erpStore.ensureOrg(orgId || '');
        const snap = ledgerStore.getSnapshot(orgId || '');
        const tmpl = erp.recurringInvoices.find((r) => r.id === payload.templateId);
        if (!tmpl) {
          res.status(404).json({ error: 'قالب الفاتورة الدورية غير موجود.' });
          return;
        }
        const phone = (payload.customerPhone || tmpl.customerPhone || '+966500000000').trim();
        const total = round2(tmpl.subtotalSar * (1 + snap.organization.vatRate));
        const messageText = `تذكير دفع ودي من ${snap.organization.name}\nالفاتورة الدورية: ${tmpl.title}\nالعميل: ${tmpl.partyName}\nالمبلغ شامل الضريبة: ${total.toFixed(2)} ر.س\nتاريخ الاستحقاق القادم: ${tmpl.nextRunDate}\nشكراً لتعاونكم معنا.`;
        const delivery = await deliverWhatsAppReportMessage({
          recipientPhone: phone,
          messageText,
        });
        const nextErp = erpStore.recordRecurringReminderSent(
          orgId || '',
          tmpl.id,
          phone
        );
        const session = getAuthenticatedSession(req);
        auditLogStore.record({
          category: 'reminder',
          action: 'recurring_reminder_manual',
          actorRole: session?.role || 'accountant',
          orgId: orgId || snap.organization.id,
          targetLabel: tmpl.title,
          summary: `إرسال تذكير دفع يدوي عبر واتساب إلى ${tmpl.partyName} (${total.toFixed(2)} ر.س) · ${delivery.status === 'delivered' ? 'تم الإرسال' : 'تعذر الإرسال'}`,
          status: delivery.status === 'delivered' ? 'ok' : 'warning',
          ip: getClientIp(req),
        });
        res.json({ ...nextErp, reminderDelivery: delivery });
        return;
      }
      res.json(
        erpStore.manageRecurringInvoice(orgId || '', {
          ...payload,
          action: payload.action,
        })
      );
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/approvals', (req, res) => {
    const session = getAuthenticatedSession(req);
    if (!requireRole(req, res, ['owner', 'accountant'])) return;
    try {
      const { orgId, kind, referenceCode, title, partyName, amountSar, reason } =
        req.body as {
          orgId?: string;
          kind: import('./src/types/erp').ApprovalRequestKind;
          referenceCode?: string;
          title: string;
          partyName: string;
          amountSar: number;
          reason?: string;
        };
      const updated = erpStore.createApprovalRequest(orgId || '', {
        kind,
        referenceCode,
        title,
        partyName,
        amountSar,
        reason,
        createdByRole: session?.role || 'accountant',
      });
      const created = updated.approvalRequests?.[0];
      auditLogStore.record({
        category: 'approval',
        action: 'approval_created',
        actorRole: session?.role || 'accountant',
        orgId: orgId || updated.orgId,
        targetLabel: created?.referenceCode || title,
        summary: `إنشاء طلب اعتماد جديد: ${title} (${Number(amountSar).toFixed(2)} ر.س) للجهة ${partyName}.`,
        status: 'ok',
        ip: getClientIp(req),
      });
      res.json(updated);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/approvals/:id/action', (req, res) => {
    const session = getAuthenticatedSession(req);
    if (!requireRole(req, res, ['owner', 'accountant'])) return;
    try {
      const { orgId, decision, note } = req.body as {
        orgId?: string;
        decision: 'approve' | 'reject';
        note?: string;
      };
      if (decision !== 'approve' && decision !== 'reject') {
        res.status(400).json({ error: 'قرار الاعتماد غير صالح.' });
        return;
      }
      const actorRole = (session?.role as 'owner' | 'accountant') || 'accountant';
      const updated = erpStore.actOnApprovalRequest(orgId || '', req.params.id, {
        actorRole,
        decision,
        note,
      });
      const item = updated.approvalRequests?.find((r) => r.id === req.params.id);
      auditLogStore.record({
        category: 'approval',
        action:
          decision === 'reject' ? 'approval_rejected' : 'approval_step_approved',
        actorRole,
        orgId: orgId || updated.orgId,
        targetLabel: item?.referenceCode || req.params.id,
        summary:
          decision === 'reject'
            ? `رفض طلب الاعتماد (${item?.title || req.params.id})${note ? ` · ${note}` : ''}`
            : item?.status === 'approved'
            ? `اعتماد نهائي لطلب (${item.title})${note ? ` · ${note}` : ''}`
            : `موافقة المحاسب وإحالة الطلب (${item?.title || req.params.id}) للمدير المالي`,
        status: decision === 'reject' ? 'warning' : 'ok',
        ip: getClientIp(req),
      });
      res.json(updated);
    } catch (err) {
      auditLogStore.record({
        category: 'approval',
        action: 'approval_rejected',
        actorRole: session?.role || 'accountant',
        orgId: (req.body as { orgId?: string } | undefined)?.orgId,
        targetLabel: req.params.id,
        summary: `محاولة اعتماد مرفوضة للصلاحية: ${(err as Error).message}`,
        status: 'denied',
        ip: getClientIp(req),
      });
      res.status(403).json({ error: (err as Error).message });
    }
  });

  app.get('/api/whatsapp/status', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant', 'sales_rep'])) return;
    res.json(getWhatsAppCloudStatus());
  });

  app.post('/api/whatsapp/test', async (req, res) => {
    if (!requireRole(req, res, ['owner'])) return;
    try {
      const { recipientPhone, messageText } = req.body as {
        recipientPhone?: string;
        messageText?: string;
      };
      const phone = (recipientPhone || '').trim();
      const text =
        (messageText || '').trim() ||
        'رسالة اختبار من منصة مدار — تم التحقق من إعدادات الربط مع واتساب السحابي بنجاح.';
      const result = await deliverWhatsAppReportMessage({
        recipientPhone: phone,
        messageText: text,
      });
      res.json({
        ...result,
        cloudStatus: getWhatsAppCloudStatus(),
      });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/ai/cfo-qa', async (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant'])) return;
    try {
      const { orgId, question, history } = req.body as {
        orgId?: string;
        question?: string;
        history?: Array<{ role: 'user' | 'assistant'; text: string }>;
      };
      if (!question || !question.trim()) {
        res.status(400).json({ error: 'يرجى كتابة السؤال المالي أولاً.' });
        return;
      }
      const snap = ledgerStore.getSnapshot(orgId || '');
      const erp = erpStore.ensureOrg(orgId || '');

      const salesTotal = snap.invoices
        .filter((i) => i.direction === 'sales')
        .reduce((s, i) => s + (i.totalAmount ?? 0), 0);
      const purchasesTotal = snap.invoices
        .filter((i) => i.direction === 'purchase')
        .reduce((s, i) => s + (i.totalAmount ?? 0), 0);
      const pendingPurchases = snap.invoices.filter(
        (i) => i.direction === 'purchase' && i.status === 'pending_review'
      );
      const bankTotal = (erp.bankConnections || []).reduce(
        (s, b) => s + b.liveBalanceSar,
        0
      );
      const unmatchedDeposits = snap.bankTransactions.filter(
        (t) => t.status === 'unmatched' && t.creditAmount > 0
      );
      const openAlerts = snap.alerts.filter((a) => a.status === 'open');
      const pendingApprovals = (erp.approvalRequests || []).filter(
        (a) => a.status === 'pending_accountant' || a.status === 'pending_owner'
      );

      const contextSummary = `ملخص مالي لحظي لمنشأة "${snap.organization.name}":
- إجمالي المبيعات المسجلة: ${salesTotal.toFixed(2)} ر.س
- إجمالي المشتريات المسجلة: ${purchasesTotal.toFixed(2)} ر.س
- فواتير المشتريات قيد المراجعة: ${pendingPurchases.length} فاتورة (${pendingPurchases.reduce((s, i) => s + (i.totalAmount ?? 0), 0).toFixed(2)} ر.س)
- أرصدة البنوك المتصلة: ${bankTotal.toFixed(2)} ر.س
- ودائع بنكية غير مطابقة: ${unmatchedDeposits.length} حركات (${unmatchedDeposits.reduce((s, t) => s + t.creditAmount, 0).toFixed(2)} ر.س)
- تنبيهات مالية مفتوحة: ${openAlerts.length} (${openAlerts.slice(0, 5).map((a) => a.title).join(' | ') || 'لا يوجد'})
- طلبات اعتماد معلقة: ${pendingApprovals.length} (${pendingApprovals.slice(0, 4).map((p) => `${p.title} - ${p.amountSar.toFixed(2)} ر.س`).join(' | ') || 'لا يوجد'})
- فواتير ZATCA المرفوعة: ${erp.zatcaSubmissions.length}
- قوالب الفواتير الدورية النشطة: ${erp.recurringInvoices.filter((r) => r.active).length}
- أوامر نقاط البيع POS: ${erp.posOrders.length}`;

      const answer = await answerFinancialCfoQuestion({
        orgName: snap.organization.name,
        question: question.trim(),
        contextSummary,
        history,
      });
      res.json({ answer });
    } catch (err) {
      res.status(502).json({ error: (err as Error).message });
    }
  });

  app.get('/api/erp/accounting/consolidated', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant'])) return;
    try {
      const rawCur =
        typeof req.query.currency === 'string' ? req.query.currency : 'SAR';
      const targetCurrency = parseCurrencyCode(rawCur);
      res.json(erpStore.getConsolidatedStatements(targetCurrency));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/accounting/journal', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant'])) return;
    try {
      const { orgId, ...payload } = req.body as {
        orgId?: string;
        description: string;
        entryDate?: string;
        debitAccountId: string;
        creditAccountId: string;
        amountSar: number;
        costCenterId?: string;
      };
      res.json(erpStore.addManualJournal(orgId || '', payload));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/accounting/journal/:id/reverse', (req, res) => {
    const session = getAuthenticatedSession(req);
    if (!requireRole(req, res, ['owner', 'accountant'])) return;
    try {
      const { orgId, reason } = (req.body || {}) as {
        orgId?: string;
        reason?: string;
      };
      const result = erpStore.reverseJournalEntry(
        orgId || '',
        req.params.id,
        reason
      );
      auditLogStore.record({
        category: 'accounting',
        action: 'journal_reversed',
        actorRole: session?.role || 'accountant',
        orgId: result.nextState.orgId,
        targetLabel: `${result.reversalEntry.entryNumber} ↩ ${result.originalEntry.entryNumber}`,
        summary: `إنشاء قيد عكسي متوازن (${result.reversalEntry.totalDebit.toFixed(2)} ر.س) للقيد ${result.originalEntry.entryNumber}${reason ? ` · ${reason}` : ''}`,
        status: 'ok',
        ip: getClientIp(req),
      });
      res.json(result.nextState);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/accounting/accounts', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant'])) return;
    try {
      const { orgId, code, name, type } = req.body as {
        orgId?: string;
        code: string;
        name: string;
        type: import('./src/types/erp').AccountType;
      };
      res.json(erpStore.addAccount(orgId || '', { code, name, type }));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/accounting/cost-centers', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant'])) return;
    try {
      const { orgId, code, name, branchOrProject } = req.body as {
        orgId?: string;
        code: string;
        name: string;
        branchOrProject: string;
      };
      res.json(erpStore.addCostCenter(orgId || '', { code, name, branchOrProject }));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/accounting/assets', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant'])) return;
    try {
      const { orgId, ...payload } = req.body as {
        orgId?: string;
        name: string;
        category: string;
        costSar: number;
        salvageValueSar: number;
        usefulLifeMonths: number;
        costCenterId?: string;
      };
      res.json(erpStore.addFixedAsset(orgId || '', payload));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/accounting/assets/:id/depreciate', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant'])) return;
    try {
      const { orgId } = (req.body || {}) as { orgId?: string };
      res.json(erpStore.depreciateAsset(orgId || '', req.params.id));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/accounting/expenses/ai', async (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant'])) return;
    try {
      const { orgId, rawText, fileBase64, mimeType } = req.body as {
        orgId?: string;
        rawText?: string;
        fileBase64?: string;
        mimeType?: string;
      };
      if (!rawText?.trim() && !fileBase64) {
        return res.status(400).json({ error: 'يرجى كتابة نص المصروف أو إرفاق الإيصال.' });
      }
      const snap = ledgerStore.getSnapshot(orgId);
      const erp = erpStore.ensureOrg(snap.organization.id);
      const parsed = await extractExpenseWithAI({
        rawText,
        fileBase64,
        mimeType,
        accounts: erp.accounts,
        costCenters: erp.costCenters,
        vatRate: snap.organization.vatRate,
      });
      res.json(erpStore.recordAiExpense(snap.organization.id, parsed));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/pos/sync', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant', 'sales_rep'])) return;
    try {
      const { orgId, orders } = req.body as {
        orgId?: string;
        orders: import('./src/types/erp').PosOrder[];
      };
      if (!Array.isArray(orders)) {
        return res.status(400).json({ error: 'قائمة طلبات POS غير صالحة.' });
      }
      res.json(erpStore.syncPosOrders(orgId || '', orders));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/inventory/movement', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant'])) return;
    try {
      const { orgId, ...payload } = req.body as {
        orgId?: string;
        type: import('./src/types/erp').StockMovement['type'];
        fromWarehouseId?: string;
        toWarehouseId?: string;
        itemId: string;
        quantity: number;
        note?: string;
      };
      res.json(erpStore.recordStockMovement(orgId || '', payload));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/inventory/stocktake', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant'])) return;
    try {
      const { orgId, warehouseId, countedBy, countedMap } = req.body as {
        orgId?: string;
        warehouseId: string;
        countedBy: string;
        countedMap: Record<string, number>;
      };
      res.json(
        erpStore.runStocktake(orgId || '', { warehouseId, countedBy, countedMap })
      );
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/inventory/item-meta', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant'])) return;
    try {
      const { orgId, ...meta } = req.body as {
        orgId?: string;
        itemId: string;
        barcode?: string;
        serialNumbers?: string[];
        batchNumber?: string;
        expiryDate?: string;
      };
      res.json(erpStore.updateItemMeta(orgId || '', meta));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/purchase-orders', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant'])) return;
    try {
      const { orgId, ...payload } = req.body as {
        orgId?: string;
        supplierId: string;
        supplierName: string;
        expectedDate: string;
        itemId?: string;
        description: string;
        qty: number;
        unitCostSar: number;
      };
      res.json(erpStore.createPurchaseOrder(orgId || '', payload));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/purchase-orders/:id/status', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant'])) return;
    try {
      const { orgId, status } = req.body as {
        orgId?: string;
        status: import('./src/types/erp').PurchaseOrder['status'];
      };
      res.json(
        erpStore.updatePurchaseOrderStatus(orgId || '', req.params.id, status)
      );
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/hr/attendance', (req, res) => {
    try {
      const { orgId, ...payload } = req.body as {
        orgId?: string;
        employeeId: string;
        action: 'check_in' | 'check_out';
        method: import('./src/types/erp').AttendanceMethod;
        overtimeHours?: number;
        locationNote?: string;
      };
      res.json(erpStore.recordAttendance(orgId || '', payload));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/hr/payroll', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant'])) return;
    try {
      const { orgId, monthKey, monthLabelAr } = req.body as {
        orgId?: string;
        monthKey: string;
        monthLabelAr: string;
      };
      res.json(erpStore.runPayroll(orgId || '', { monthKey, monthLabelAr }));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/hr/requests', (req, res) => {
    try {
      const { orgId, ...payload } = req.body as {
        orgId?: string;
        employeeId: string;
        type: import('./src/types/erp').HrRequest['type'];
        title: string;
        amountSar?: number;
        daysCount?: number;
        details: string;
      };
      res.json(erpStore.createHrRequest(orgId || '', payload));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/hr/requests/:id/decide', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant'])) return;
    try {
      const { orgId, decision, managerNote } = req.body as {
        orgId?: string;
        decision: 'approved' | 'rejected';
        managerNote?: string;
      };
      res.json(
        erpStore.decideHrRequest(orgId || '', req.params.id, decision, managerNote)
      );
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/crm/loyalty', (req, res) => {
    if (!requireRole(req, res, ['owner', 'sales_rep', 'accountant'])) return;
    try {
      const { orgId, customerId, actionType, amountOrPoints, note } = req.body as {
        orgId?: string;
        customerId: string;
        actionType: 'earn' | 'redeem' | 'wallet_topup';
        amountOrPoints: number;
        note?: string;
      };
      res.json(
        erpStore.adjustCustomerLoyalty(orgId || '', {
          customerId,
          actionType,
          amountOrPoints,
          note,
        })
      );
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/crm/subscription', (req, res) => {
    if (!requireRole(req, res, ['owner', 'sales_rep'])) return;
    try {
      const { orgId, customerId, plan, status } = req.body as {
        orgId?: string;
        customerId: string;
        plan: string;
        status: 'active' | 'paused' | 'none';
      };
      res.json(
        erpStore.updateCustomerSubscription(orgId || '', customerId, plan, status)
      );
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/operations/work-orders', (req, res) => {
    try {
      const { orgId, action, id, ...payload } = req.body as {
        orgId?: string;
        action?: 'add' | 'cycle';
        id?: string;
        title?: string;
        customerName?: string;
        assignedTo?: string;
        estimatedSar?: number;
      };
      if (action === 'cycle' && id) {
        return res.json(erpStore.cycleWorkOrderStatus(orgId || '', id));
      }
      res.json(
        erpStore.addWorkOrder(orgId || '', {
          title: payload.title || 'أمر شغل جديد',
          customerName: payload.customerName || 'عميل',
          assignedTo: payload.assignedTo || '',
          estimatedSar: payload.estimatedSar || 500,
        })
      );
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/operations/bookings', (req, res) => {
    try {
      const { orgId, action, id, ...payload } = req.body as {
        orgId?: string;
        action?: 'add' | 'complete';
        id?: string;
        customerName?: string;
        serviceName?: string;
        date?: string;
        timeSlot?: string;
        feeSar?: number;
      };
      if (action === 'complete' && id) {
        return res.json(erpStore.completeBooking(orgId || '', id));
      }
      res.json(
        erpStore.addBooking(orgId || '', {
          customerName: payload.customerName || 'عميل',
          serviceName: payload.serviceName || 'موعد خدمة',
          date: payload.date || new Date().toISOString().slice(0, 10),
          timeSlot: payload.timeSlot || '11:00 ص',
          feeSar: payload.feeSar || 250,
        })
      );
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/operations/time-logs', (req, res) => {
    try {
      const { orgId, projectName, staffName, hours, hourlyRateSar, costCenterId } =
        req.body as {
          orgId?: string;
          projectName: string;
          staffName: string;
          hours: number;
          hourlyRateSar: number;
          costCenterId?: string;
        };
      res.json(
        erpStore.addProjectTimeLog(orgId || '', {
          projectName,
          staffName,
          hours,
          hourlyRateSar,
          costCenterId,
        })
      );
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/operations/rentals', (req, res) => {
    try {
      const { orgId, action, unitId, unitCode, propertyName, tenantName, monthlyRentSar } =
        req.body as {
          orgId?: string;
          action?: 'add' | 'toggle_payment';
          unitId?: string;
          unitCode?: string;
          propertyName?: string;
          tenantName?: string;
          monthlyRentSar?: number;
        };
      if (action === 'toggle_payment' && unitId) {
        return res.json(erpStore.toggleRentalPayment(orgId || '', unitId));
      }
      res.json(
        erpStore.addRentalUnit(orgId || '', {
          unitCode: unitCode || 'UNIT-NEW',
          propertyName: propertyName || 'المجمع التجاري',
          tenantName: tenantName || '',
          monthlyRentSar: monthlyRentSar || 4500,
        })
      );
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/integrations/connectors/toggle', (req, res) => {
    if (!requireRole(req, res, ['owner'])) return;
    try {
      const { orgId, connectorId } = req.body as { orgId?: string; connectorId: string };
      res.json(erpStore.toggleStoreConnector(orgId || '', connectorId));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/integrations/connectors/sync', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant', 'sales_rep'])) return;
    try {
      const { orgId, platform } = req.body as {
        orgId?: string;
        platform: import('./src/types/erp').ECommercePlatform;
      };
      res.json(erpStore.syncStoreConnectorOrders(orgId || '', platform));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/integrations/api-keys', (req, res) => {
    if (!requireRole(req, res, ['owner'])) return;
    try {
      const { orgId, action, keyId, label, scopes } = req.body as {
        orgId?: string;
        action?: 'create' | 'toggle';
        keyId?: string;
        label?: string;
        scopes?: string[];
      };
      if (action === 'toggle' && keyId) {
        return res.json(erpStore.toggleApiKey(orgId || '', keyId));
      }
      res.json(erpStore.createApiKey(orgId || '', label || '', scopes || []));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/pos/shifts', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant', 'sales_rep'])) return;
    try {
      const { orgId, ...payload } = req.body as {
        orgId?: string;
        action: 'open' | 'close';
        cashierName?: string;
        openingFloatSar?: number;
        countedCashSar?: number;
      };
      res.json(erpStore.managePosShift(orgId || '', payload));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/pos/return', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant', 'sales_rep'])) return;
    try {
      const { orgId, orderId, reason } = req.body as {
        orgId?: string;
        orderId: string;
        reason?: string;
      };
      res.json(erpStore.returnPosOrder(orgId || '', { orderId, reason }));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/pos/quotations', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant', 'sales_rep'])) return;
    try {
      const { orgId, ...payload } = req.body as {
        orgId?: string;
        action: 'add' | 'convert';
        quotationId?: string;
        customerName?: string;
        priceList?: import('./src/types/erp').PriceListKey;
        itemId?: string;
        quantity?: number;
      };
      res.json(erpStore.managePosQuotation(orgId || '', payload));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/inventory/production', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant'])) return;
    try {
      const { orgId, ...payload } = req.body as {
        orgId?: string;
        action: 'create' | 'complete_qc';
        bomId?: string;
        plannedQty?: number;
        warehouseId?: string;
        orderId?: string;
        qcPassed?: boolean;
        qcNotes?: string;
      };
      res.json(erpStore.manageProductionOrder(orgId || '', payload));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/inventory/maintenance', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant'])) return;
    try {
      const { orgId, ...payload } = req.body as {
        orgId?: string;
        action: 'add' | 'complete';
        taskId?: string;
        assetName?: string;
        taskType?: 'preventive' | 'corrective';
        scheduledDate?: string;
        technician?: string;
        costSar?: number;
      };
      res.json(erpStore.manageMaintenanceTask(orgId || '', payload));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/inventory/mrp-po', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant'])) return;
    try {
      const { orgId, supplierId, supplierName, itemId, description, qty, unitCostSar } =
        req.body as {
          orgId?: string;
          supplierId?: string;
          supplierName?: string;
          itemId: string;
          description: string;
          qty: number;
          unitCostSar: number;
        };
      res.json(
        erpStore.createPurchaseOrder(orgId || '', {
          supplierId: supplierId || 'sup_mrp_auto',
          supplierName: supplierName || 'مورد مقترح من MRP',
          expectedDate: new Date(Date.now() + 4 * 86400_000).toISOString().slice(0, 10),
          itemId,
          description: `[MRP] ${description}`,
          qty,
          unitCostSar,
        })
      );
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/crm/campaigns', (req, res) => {
    if (!requireRole(req, res, ['owner', 'sales_rep', 'accountant'])) return;
    try {
      const { orgId, ...payload } = req.body as {
        orgId?: string;
        action: 'add' | 'toggle';
        campaignId?: string;
        title?: string;
        channel?: 'whatsapp' | 'storefront' | 'email_sms';
        promoCode?: string;
        discountPct?: number;
        targetSegment?: 'all' | 'vip' | 'inactive';
      };
      res.json(erpStore.manageMarketingCampaign(orgId || '', payload));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/operations/contracting', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant'])) return;
    try {
      const { orgId, ...payload } = req.body as {
        orgId?: string;
        action: 'add' | 'advance_status';
        claimId?: string;
        projectName?: string;
        clientName?: string;
        contractValueSar?: number;
        completionPct?: number;
        claimAmountSar?: number;
        retentionPct?: number;
      };
      res.json(erpStore.manageContractingClaim(orgId || '', payload));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/operations/fleet', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant', 'sales_rep'])) return;
    try {
      const { orgId, ...payload } = req.body as {
        orgId?: string;
        action: 'add' | 'rent' | 'return';
        vehicleId?: string;
        plateNumber?: string;
        vehicleModel?: string;
        dailyRateSar?: number;
        renterName?: string;
      };
      res.json(erpStore.manageFleetVehicle(orgId || '', payload));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/operations/factory', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant'])) return;
    try {
      const { orgId, ...payload } = req.body as {
        orgId?: string;
        action: 'toggle' | 'log_output';
        lineId: string;
        units?: number;
      };
      res.json(erpStore.manageFactoryLine(orgId || '', payload));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/integrations/hosting', (req, res) => {
    if (!requireRole(req, res, ['owner'])) return;
    try {
      const { orgId, ...config } = req.body as {
        orgId?: string;
        mode?: 'managed_cloud' | 'on_premise_docker';
        regionLabel?: string;
        backupSchedule?: string;
        highVolumeRpsLimit?: number;
      };
      res.json(erpStore.updateHostingConfig(orgId || '', config));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/erp/integrations/banks', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant'])) return;
    try {
      const { orgId, connectionId } = req.body as {
        orgId?: string;
        connectionId: string;
      };
      res.json(erpStore.syncBankConnection(orgId || '', connectionId));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // ============ AUTONOMOUS COLLECTIONS & CASHFLOW GUARD API (/api/collections/*) ============
  app.post('/api/collections/send-reminders', (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant', 'sales_rep'])) return;
    try {
      const { orgId, invoiceIds, referenceDate } = (req.body || {}) as {
        orgId?: string;
        invoiceIds?: string[];
        referenceDate?: string;
      };
      const result = ledgerStore.dispatchCollectionReminders({
        orgId: orgId || ledgerStore.getActiveOrg().id,
        invoiceIds,
        referenceDate,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/collections/reply', async (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant', 'sales_rep'])) return;
    try {
      const { orgId, invoiceId, customerMessage, referenceDate } = (req.body || {}) as {
        orgId?: string;
        invoiceId?: string;
        customerMessage?: string;
        referenceDate?: string;
      };
      if (!invoiceId || !customerMessage?.trim()) {
        return res.status(400).json({
          error: 'يرجى تحديد الفاتورة وكتابة رد العميل.',
        });
      }
      const refDate = referenceDate || '2026-12-22';
      const snapshot = ledgerStore.getSnapshot(orgId);
      const inv = snapshot.invoices.find((i) => i.id === invoiceId);
      if (!inv) {
        return res.status(404).json({ error: 'الفاتورة المطلوبة غير موجودة.' });
      }
      const stageInfo = resolveCollectionStageForInvoice(
        inv,
        refDate,
        snapshot.organization.name
      );
      const parsedReply = await parseCollectionReplyWithAI({
        org: snapshot.organization,
        customerName: inv.partyName,
        invoiceNumber: inv.invoiceNumber,
        totalSar: round2(inv.totalAmount ?? inv.subtotal ?? 0),
        dueDate: stageInfo.dueDate,
        paymentLinkUrl:
          inv.paymentLinkUrl || `https://pay.madar.sa/inv/${inv.invoiceNumber}`,
        customerMessage: customerMessage.trim(),
        referenceDate: refDate,
      });

      const applied = ledgerStore.applyCollectionReplyAction({
        orgId: snapshot.organization.id,
        invoiceId: inv.id,
        customerText: customerMessage.trim(),
        parsedReply,
        referenceDate: refDate,
      });

      res.json({
        ...applied,
        parsedReply,
      });
    } catch (err) {
      res.status(500).json({
        error:
          (err as Error).message ||
          'تعذر معالجة رد العميل عبر وكيل التحصيل الذكي.',
      });
    }
  });

  app.post('/api/collections/verify-receipt', async (req, res) => {
    if (!requireRole(req, res, ['owner', 'accountant', 'sales_rep'])) return;
    try {
      const { orgId, targetInvoiceId, fileBase64, mimeType, rawText, fileName } =
        (req.body || {}) as {
          orgId?: string;
          targetInvoiceId?: string;
          fileBase64?: string;
          mimeType?: string;
          rawText?: string;
          fileName?: string;
        };
      if (!fileBase64 && !rawText?.trim()) {
        return res.status(400).json({
          error: 'يرجى إرفاق صورة إيصال التحويل البنكي أو نص بيانات التحويل.',
        });
      }

      const snapshot = ledgerStore.getSnapshot(orgId);
      const extractedReceipt = await extractBankReceiptWithAI({
        fileBase64,
        mimeType,
        rawText,
      });

      const matchResult = matchBankTransferReceiptToLedger({
        extractedReceipt,
        invoices: snapshot.invoices,
        payments: snapshot.payments,
        bankTransactions: snapshot.bankTransactions,
        orgId: snapshot.organization.id,
        targetInvoiceId,
      });

      const updatedSnapshot = ledgerStore.settleInvoiceFromVerifiedBankReceipt({
        orgId: snapshot.organization.id,
        extractedReceipt,
        matchResult,
        attachmentName: fileName,
        targetInvoiceId,
      });

      res.json({
        snapshot: updatedSnapshot,
        extractedReceipt,
        matchResult,
      });
    } catch (err) {
      res.status(500).json({
        error:
          (err as Error).message ||
          'تعذر قراءة أو مطابقة إيصال التحويل البنكي.',
      });
    }
  });

  // Vite dev middleware or static dist serving
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      plugins: [
        {
          name: 'disable-vite-hmr-client-connect',
          enforce: 'post',
          transform(code, id) {
            if (id.replace(/\\/g, '/').includes('/vite/dist/client/client.mjs')) {
              return code
                .replace(
                  'await wsTransport.connect(handlers);',
                  'return; /* HMR WebSocket disabled in middleware mode */'
                )
                .replace('wsTransport.send(data);', '/* no-op when HMR WebSocket disabled */')
                .replace('await wsTransport.disconnect();', '/* no-op when HMR WebSocket disabled */');
            }
          },
        },
      ],
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const runScheduledWhatsAppReportsTick = async () => {
    const now = new Date();
    for (const orgId of ledgerStore.getOrganizationIds()) {
      try {
        const snapshot = ledgerStore.getSnapshot(orgId);
        const schedule = snapshot.organization.whatsappReportSchedule;
        const evalResult = shouldDispatchScheduledReport(
          schedule,
          now,
          snapshot.whatsappReportDispatches
        );
        if (!evalResult.due || !schedule) continue;

        const messageText = composeCfoWhatsAppPerformanceReport(
          snapshot,
          schedule.frequency,
          schedule.sections
        );
        const delivery = await deliverWhatsAppReportMessage({
          recipientPhone: schedule.cfoPhone,
          messageText,
        });
        ledgerStore.recordWhatsAppReportDispatch({
          id: `wrd_auto_${Date.now()}_${orgId}`,
          orgId,
          triggeredBy: 'auto_scheduler',
          frequency: schedule.frequency,
          recipientName: schedule.cfoName,
          recipientPhone: schedule.cfoPhone,
          scheduledSlotKey: evalResult.scheduledSlotKey,
          sentAt: now.toISOString(),
          deliveryChannel: delivery.deliveryChannel,
          status: delivery.status,
          messageText,
          errorDetail: delivery.errorDetail,
        });
      } catch (err) {
        console.error(`Scheduled WhatsApp report error for org ${orgId}:`, err);
      }
    }
  };

  let recurringTickBusy = false;
  const runScheduledRecurringRemindersTick = async () => {
    if (recurringTickBusy) return;
    recurringTickBusy = true;
    try {
      const now = new Date();
      const seenKeys = auditLogStore.getIdempotencyKeys();
      const sentTodayByPhone = new Map<string, number>();

      for (const orgId of ledgerStore.getOrganizationIds()) {
        try {
          const erp = erpStore.ensureOrg(orgId);
          const snap = ledgerStore.getSnapshot(orgId);
          const dueList = findDueRecurringReminders(erp.recurringInvoices || [], now);
          for (const { template, daysUntilDue } of dueList) {
            const phone = (template.customerPhone || '').trim();
            if (!phone) continue;
            const normPhone = normalizeWaPhone(phone);
            const guardCheck = evaluateAutomatedWhatsAppSend({
              orgId,
              templateId: template.id,
              phone,
              now,
              sentCountTodayForPhone: sentTodayByPhone.get(normPhone) || 0,
              seenIdempotencyKeys: seenKeys,
            });
            if (!guardCheck.allowed) continue;

            const total = round2(template.subtotalSar * (1 + snap.organization.vatRate));
            const timingLine =
              daysUntilDue > 0
                ? `موعد الاستحقاق خلال ${daysUntilDue} يوم (${template.nextRunDate})`
                : daysUntilDue === 0
                ? `تاريخ الاستحقاق اليوم (${template.nextRunDate})`
                : `متأخرة منذ ${Math.abs(daysUntilDue)} يوم (${template.nextRunDate})`;
            const messageText = `تذكير دفع تلقائي من ${snap.organization.name}\nالفاتورة الدورية: ${template.title}\nالعميل: ${template.partyName}\nالمبلغ شامل الضريبة: ${total.toFixed(2)} ر.س\n${timingLine}\nشكراً لتعاونكم معنا.`;
            const delivery = await deliverWhatsAppReportMessage({
              recipientPhone: phone,
              messageText,
            });
            erpStore.recordRecurringReminderSent(orgId, template.id, phone);
            seenKeys.add(guardCheck.idempotencyKey);
            sentTodayByPhone.set(
              normPhone,
              (sentTodayByPhone.get(normPhone) || 0) + 1
            );
            auditLogStore.record({
              category: 'reminder',
              action: 'recurring_reminder_auto',
              actorRole: 'system',
              orgId,
              targetLabel: template.title,
              summary: `تذكير دفع يومي تلقائي لـ ${template.partyName} (${total.toFixed(2)} ر.س · ${timingLine})`,
              status: delivery.status === 'delivered' ? 'ok' : 'warning',
              idempotencyKey: guardCheck.idempotencyKey,
            });
          }
        } catch (err) {
          console.error(`Scheduled recurring reminder error for org ${orgId}:`, err);
        }
      }
    } finally {
      recurringTickBusy = false;
    }
  };

  setInterval(() => {
    ledgerStore.runAutoArchiveNow();
    void runScheduledWhatsAppReportsTick();
    void runScheduledRecurringRemindersTick();
  }, 30_000);

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Madar server running on http://0.0.0.0:${PORT}`);
    ledgerStore.runAutoArchiveNow();
    void runScheduledWhatsAppReportsTick();
    void runScheduledRecurringRemindersTick();
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
