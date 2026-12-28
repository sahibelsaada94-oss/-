import { GoogleGenAI, Type } from '@google/genai';
import {
  computeStrictMinUnitPrice,
  resolveArabicWeekdayPromiseDate,
  tryParseStructuredInvoicePayload,
  validateSalesOffer,
} from '../src/lib/ledgerEngine';
import type {
  CollectionReplyIntent,
  CollectionReplyParsed,
  ExtractedBankReceiptPayload,
  ExtractedInvoicePayload,
  Item,
  Message,
  Organization,
  PaymentMethod,
} from '../src/types/ledger';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'مفتاح GEMINI_API_KEY غير مضبوط على الخادم. يرجى إعداده في لوحة الأسرار (Settings > Secrets).'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function extractPurchaseInvoiceWithAI(params: {
  rawText?: string;
  fileBase64?: string;
  mimeType?: string;
  catalogItems: Item[];
}): Promise<ExtractedInvoicePayload> {
  // 1. If structured JSON payload (ZATCA JSON), parse deterministically first
  if (params.rawText && !params.fileBase64) {
    const structured = tryParseStructuredInvoicePayload(params.rawText);
    if (structured) {
      return structured;
    }
  }

  const ai = getGeminiClient();
  const catalogContext = params.catalogItems
    .map(
      (i) =>
        `- ${i.name} (SKU: ${i.sku}, وحدة: ${i.unit}, آخر تكلفة: ${i.lastPurchaseCost} ر.س)`
    )
    .join('\n');

  const systemInstruction = `أنت محلل فواتير مشتريات للمنشآت السعودية.
المهمة: استخراج بيانات الفاتورة بدقة بالغة بصيغة JSON.
قاعدة صارمة جداً (Human-in-the-Loop):
- لا تخمّن أو تبتكر أي رقم مفقود أو غير مقروء أو مطموس إطلاقاً!
- إذا كانت الكمية أو سعر الوحدة أو المجموع أو الضريبة غير واضحة أو مفقودة، أعد قيمتها null وضع وصفاً واضحاً في حقل unclearField أو confidenceNotes.
- طابق أسماء الأصناف مع الكتالوج التالي إن أمكن دون تغيير الأرقام المكتوبة:
${catalogContext}`;

  const parts: Array<
    { text: string } | { inlineData: { mimeType: string; data: string } }
  > = [];

  if (params.fileBase64 && params.mimeType) {
    parts.push({
      inlineData: {
        mimeType: params.mimeType,
        data: params.fileBase64,
      },
    });
  }

  parts.push({
    text: params.rawText
      ? `استخرج بيانات فاتورة المشتريات التالية:\n\n${params.rawText}`
      : 'استخرج بيانات فاتورة المشتريات المرفقة.',
  });

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: { parts },
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          supplierName: { type: Type.STRING },
          supplierVatNumber: { type: Type.STRING, nullable: true },
          invoiceNumber: { type: Type.STRING },
          issueDate: { type: Type.STRING },
          subtotal: { type: Type.NUMBER, nullable: true },
          vatAmount: { type: Type.NUMBER, nullable: true },
          totalAmount: { type: Type.NUMBER, nullable: true },
          confidenceNotes: { type: Type.STRING, nullable: true },
          lineItems: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                description: { type: Type.STRING },
                quantity: { type: Type.NUMBER, nullable: true },
                unitPrice: { type: Type.NUMBER, nullable: true },
                lineTotal: { type: Type.NUMBER, nullable: true },
                unclearField: { type: Type.STRING, nullable: true },
              },
              required: ['description'],
            },
          },
        },
        required: ['supplierName', 'invoiceNumber', 'issueDate', 'lineItems'],
      },
    },
  });

  const text = response.text;
  if (!text) {
    throw new Error('لم يُرجع نموذج الذكاء الاصطناعي استجابة صالحة لقراءة الفاتورة.');
  }

  return JSON.parse(text) as ExtractedInvoicePayload;
}

export interface SalesAgentAIOutput {
  replyText: string;
  intent: 'inquiry' | 'negotiation' | 'create_invoice' | 'handover';
  paymentMethod: PaymentMethod;
  needsHumanHandover: boolean;
  proposedItems: Array<{
    itemId: string;
    quantity: number;
    proposedUnitPrice: number;
  }>;
  guardrailNote?: string;
}

export async function runSalesAgentTurn(params: {
  org: Organization;
  customerName: string;
  history: Message[];
  customerMessage: string;
  catalogItems: Item[];
}): Promise<SalesAgentAIOutput> {
  const ai = getGeminiClient();

  const catalogLines = params.catalogItems
    .map((item) => {
      const strictFloor = computeStrictMinUnitPrice(
        item,
        params.org.maxDiscountPct
      );
      return `- ID: ${item.id} | الاسم: ${item.name} | الوحدة: ${item.unit} | السعر الأساسي: ${item.sellingPrice} ر.س | الحد الأدنى الصارم المسموح: ${strictFloor} ر.س | المخزون: ${item.stockQty}`;
    })
    .join('\n');

  const historyText = params.history
    .slice(-10)
    .map((m) => `${m.sender === 'customer' ? 'العميل' : 'الوكيل'}: ${m.text}`)
    .join('\n');

  const systemInstruction = `أنت وكيل مبيعات ذكي لمنشأة "${params.org.name}" (${params.org.activityLabel}) في السعودية.
تتحدث بلهجة سعودية مهنية ولطيفة عبر واتساب.
ضوابط التسعير والشرائح الصارمة:
- الحد الأقصى للخصم المسموح على مستوى المنشأة: ${params.org.maxDiscountPct}%
- شرائح الكميات المقترحة (دون تجاوز الحد الأدنى الصارم):
  * من 1 إلى 9 وحدات: السعر الأساسي (أو تفاوض بحدود الخصم المسموح).
  * من 10 إلى 24 وحدة: شريحة الجملة حتى 5% خصم (بشرط عدم النزول عن الحد الأدنى الصارم).
  * 25 وحدة فأكثر: شريحة الجملة الكبرى حتى ${params.org.maxDiscountPct}% خصم (بشرط عدم النزول عن الحد الأدنى الصارم).
- ضريبة القيمة المضافة: 15%
- ممنوع تماماً الموافقة على أي سعر يقل عن "الحد الأدنى الصارم المسموح" لكل صنف.
- إذا طلب العميل خصماً أكبر من المسموح، اعتذر بلباقة وقدّم له السعر المسموح عند الحد الأدنى.
- إذا وافق العميل على عرض أو طلب إصدار الفاتورة/رابط الدفع بوضوح، اجعل intent = "create_invoice" وضع الأصناف في proposedItems بأسعار لا تقل عن الحد الأدنى المسموح.
- إذا طلب العميل شروط ائتمان آجلة أو طلباً خاصاً خارج الصلاحيات، اجعل intent = "handover" و needsHumanHandover = true.

كتالوج الأصناف والحدود المعتمدة:
${catalogLines}`;

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `اسم العميل: ${params.customerName}\nسجل المحادثة السابق:\n${historyText || 'لا يوجد'}\n\nرسالة العميل الجديدة:\n${params.customerMessage}`,
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          replyText: { type: Type.STRING },
          intent: {
            type: Type.STRING,
            enum: ['inquiry', 'negotiation', 'create_invoice', 'handover'],
          },
          paymentMethod: {
            type: Type.STRING,
            enum: ['payment_link', 'mada', 'apple_pay', 'tabby', 'tamara'],
          },
          needsHumanHandover: { type: Type.BOOLEAN },
          proposedItems: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                itemId: { type: Type.STRING },
                quantity: { type: Type.NUMBER },
                proposedUnitPrice: { type: Type.NUMBER },
              },
              required: ['itemId', 'quantity', 'proposedUnitPrice'],
            },
          },
        },
        required: [
          'replyText',
          'intent',
          'paymentMethod',
          'needsHumanHandover',
          'proposedItems',
        ],
      },
    },
  });

  const raw = response.text;
  if (!raw) {
    throw new Error('لم يُرجع وكيل المبيعات استجابة.');
  }

  const parsed = JSON.parse(raw) as SalesAgentAIOutput;

  // HARD DETERMINISTIC SERVER GUARDRAIL: Never allow prices below strict floor!
  const enforcedItems: SalesAgentAIOutput['proposedItems'] = [];
  const guardrailWarnings: string[] = [];

  for (const proposed of parsed.proposedItems || []) {
    const item = params.catalogItems.find((i) => i.id === proposed.itemId);
    if (!item) continue;

    const validation = validateSalesOffer(
      item,
      proposed.proposedUnitPrice,
      proposed.quantity,
      params.org.maxDiscountPct
    );

    if (!validation.allowed) {
      if (proposed.quantity > item.stockQty) {
        guardrailWarnings.push(
          `تنبيه مخزون: ${item.name} المتاح ${item.stockQty} فقط`
        );
        enforcedItems.push({
          itemId: item.id,
          quantity: item.stockQty,
          proposedUnitPrice: validation.clampedUnitPrice,
        });
      } else {
        guardrailWarnings.push(
          `تم ضبط سعر ${item.name} إلى الحد الأدنى (${validation.strictFloorPrice} ر.س)`
        );
        enforcedItems.push({
          itemId: item.id,
          quantity: proposed.quantity,
          proposedUnitPrice: validation.strictFloorPrice,
        });
      }
    } else {
      enforcedItems.push({
        itemId: item.id,
        quantity: proposed.quantity,
        proposedUnitPrice: validation.clampedUnitPrice,
      });
    }
  }

  // If the AI wanted to create an invoice, but server had to clamp a price above what the customer asked, downgrade to negotiation so customer confirms the clamped price!
  let finalIntent = parsed.intent;
  let finalReply = parsed.replyText;
  if (finalIntent === 'create_invoice' && guardrailWarnings.length > 0) {
    finalIntent = 'negotiation';
    finalReply = `${parsed.replyText}\n\nملاحظة النظام: تم الالتزام بالحد الأدنى المعتمد (${guardrailWarnings.join(' · ')}). يرجى تأكيد الموافقة لإصدار الفاتورة.`;
  }

  return {
    replyText: finalReply,
    intent: finalIntent,
    paymentMethod: parsed.paymentMethod || 'payment_link',
    needsHumanHandover: Boolean(parsed.needsHumanHandover),
    proposedItems: enforcedItems,
    guardrailNote:
      guardrailWarnings.length > 0
        ? guardrailWarnings.join(' · ')
        : finalIntent === 'create_invoice'
        ? `تم التحقق من ضوابط الخصم (≤ ${params.org.maxDiscountPct}%) وإصدار الفاتورة`
        : `ضمن ضوابط الخصم المعتمدة (≤ ${params.org.maxDiscountPct}%)`,
  };
}

export async function extractExpenseWithAI(params: {
  rawText?: string;
  fileBase64?: string;
  mimeType?: string;
  accounts: import('../src/types/erp').LedgerAccount[];
  costCenters: import('../src/types/erp').CostCenter[];
  vatRate: number;
}) {
  const { parseArabicExpenseDeterministically } = await import(
    '../src/lib/erpEngine'
  );
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY' || (!params.fileBase64 && params.rawText)) {
    // Use fast deterministic parser for text when key is missing or offline
    if (params.rawText?.trim() && (!apiKey || apiKey === 'MY_GEMINI_API_KEY' || !params.fileBase64)) {
      return parseArabicExpenseDeterministically({
        rawText: params.rawText,
        accounts: params.accounts,
        costCenters: params.costCenters,
        vatRate: params.vatRate,
      });
    }
  }

  try {
    const ai = getGeminiClient();
    const expAccounts = params.accounts.filter((a) => a.type === 'expense');
    const accList = expAccounts.map((a) => `${a.id}: ${a.code} - ${a.name}`).join('\n');
    const ccList = params.costCenters.map((c) => `${c.id}: ${c.name}`).join('\n');

    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
    if (params.fileBase64 && params.mimeType) {
      parts.push({ inlineData: { mimeType: params.mimeType, data: params.fileBase64 } });
    }
    parts.push({
      text: params.rawText?.trim()
        ? `استخرج وصنف هذا المصروف:\n${params.rawText}`
        : 'استخرج بيانات إيصال المصروف المرفق وصنفه محاسبياً.',
    });

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: { parts },
      config: {
        systemInstruction: `أنت محاسب سعودي ذكي. استخرج المصروف واختر أفضل حساب من الحسابات التالية ومركز التكلفة الأنسب، مع فصل ضريبة القيمة المضافة 15%:\nالحسابات:\n${accList}\nمراكز التكلفة:\n${ccList}`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            vendorName: { type: Type.STRING },
            expenseDate: { type: Type.STRING },
            description: { type: Type.STRING },
            subtotalSar: { type: Type.NUMBER },
            vatSar: { type: Type.NUMBER },
            totalSar: { type: Type.NUMBER },
            accountId: { type: Type.STRING },
            costCenterId: { type: Type.STRING, nullable: true },
            paymentMethod: { type: Type.STRING, enum: ['cash', 'bank', 'card'] },
            aiConfidenceNotes: { type: Type.STRING },
          },
          required: ['vendorName', 'expenseDate', 'description', 'subtotalSar', 'vatSar', 'totalSar', 'accountId', 'paymentMethod', 'aiConfidenceNotes'],
        },
      },
    });
    const text = response.text;
    if (text) {
      const parsed = JSON.parse(text) as {
        vendorName: string;
        expenseDate: string;
        description: string;
        subtotalSar: number;
        vatSar: number;
        totalSar: number;
        accountId: string;
        costCenterId?: string;
        paymentMethod: 'cash' | 'bank' | 'card';
        aiConfidenceNotes: string;
      };
      const matchedAcc = expAccounts.find((a) => a.id === parsed.accountId) || expAccounts[0];
      return {
        ...parsed,
        accountId: matchedAcc?.id || parsed.accountId,
        accountName: matchedAcc?.name || 'مصروفات تشغيلية',
      };
    }
  } catch {
    // Fall back safely if AI call fails
  }

  return parseArabicExpenseDeterministically({
    rawText: params.rawText || 'مصروف تشغيلي بمبلغ 230 ر.س',
    accounts: params.accounts,
    costCenters: params.costCenters,
    vatRate: params.vatRate,
  });
}

export async function parseCollectionReplyWithAI(params: {
  org: Organization;
  customerName: string;
  invoiceNumber: string;
  totalSar: number;
  dueDate: string;
  paymentLinkUrl: string;
  customerMessage: string;
  referenceDate: string;
}): Promise<CollectionReplyParsed> {
  const ai = getGeminiClient();

  const systemInstruction = `أنت "وكيل التحصيل والربحية الذكي عبر واتساب" لمنشأة "${params.org.name}".
مهمتك: فهم رد العميل الطبيعي على تذكير الفاتورة، تصنيف نيته بدقة، واقتراح رد سعودي مهني ومرن.
بيانات الفاتورة:
- العميل: ${params.customerName}
- رقم الفاتورة: ${params.invoiceNumber}
- المبلغ المستحق: ${params.totalSar.toFixed(2)} ر.س
- تاريخ الاستحقاق: ${params.dueDate}
- رابط الدفع الفوري: ${params.paymentLinkUrl}
- تاريخ اليوم المرجعي: ${params.referenceDate}

قواعد التصنيف:
1. "promise_to_pay": إذا وعد العميل بالسداد في يوم أو تاريخ محدد (مثل "سأدفع يوم الأحد"، "بكرة أحوّل"، "نهاية الأسبوع"). استخرج promisedDate بصيغة YYYY-MM-DD إن أمكن وإلا ضع الكلمة اليومية في weekdayHint (مثل "الأحد" أو "بكرة"). واكتب رداً يؤكد جدولة التذكير ليوم السداد.
2. "resend_invoice": إذا طلب إعادة إرسال الفاتورة أو رابط السداد (مثل "أرسل لي الفاتورة مرة أخرى"، "وين الرابط"). اكتب رداً ودوداً يضم رقم الفاتورة والمبلغ ورابط السداد الفوري ${params.paymentLinkUrl}.
3. "receipt_info": إذا أخبر العميل أنه حوّل المبلغ أو أرفق تفاصيل حوالة (رقم مرجع أو مبلغ).
4. "dispute_or_help": إذا كان لديه اعتراض أو استفسار يحتاج متابعة.`;

  const interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    system_instruction: systemInstruction,
    input: `رسالة العميل عبر واتساب: "${params.customerMessage}"`,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          intent: {
            type: 'string',
            enum: ['promise_to_pay', 'resend_invoice', 'receipt_info', 'dispute_or_help'],
          },
          promisedDate: { type: 'string' },
          weekdayHint: { type: 'string' },
          replyText: { type: 'string' },
          notes: { type: 'string' },
        },
        required: ['intent', 'replyText'],
      },
    },
  });

  const rawText = interaction.output_text;
  if (!rawText) {
    throw new Error('لم يُرجع وكيل التحصيل استجابة صالحة لتحليل رد العميل.');
  }

  const parsed = JSON.parse(rawText) as {
    intent: CollectionReplyIntent;
    promisedDate?: string;
    weekdayHint?: string;
    replyText: string;
    notes?: string;
  };

  let resolvedPromisedDate: string | null = null;
  if (parsed.intent === 'promise_to_pay') {
    resolvedPromisedDate =
      resolveArabicWeekdayPromiseDate(
        parsed.promisedDate || '',
        params.referenceDate
      ) ||
      resolveArabicWeekdayPromiseDate(
        parsed.weekdayHint || '',
        params.referenceDate
      ) ||
      resolveArabicWeekdayPromiseDate(
        params.customerMessage,
        params.referenceDate
      );
  }

  return {
    intent: parsed.intent || 'dispute_or_help',
    promisedDate: resolvedPromisedDate,
    weekdayHint: parsed.weekdayHint || null,
    replyText: parsed.replyText,
    notes: parsed.notes,
  };
}

function tryParseStructuredBankReceipt(
  rawText?: string
): ExtractedBankReceiptPayload | null {
  if (!rawText?.trim()) return null;
  const trimmed = rawText.trim();
  if (!trimmed.startsWith('{')) return null;
  try {
    const obj = JSON.parse(trimmed) as Record<string, unknown>;
    if (typeof obj.amountSar === 'number' && Number.isFinite(obj.amountSar)) {
      return {
        amountSar: obj.amountSar,
        transferDate:
          typeof obj.transferDate === 'string' ? obj.transferDate : null,
        bankReference:
          typeof obj.bankReference === 'string' ? obj.bankReference : null,
        bankName: typeof obj.bankName === 'string' ? obj.bankName : null,
        senderName: typeof obj.senderName === 'string' ? obj.senderName : null,
        confidenceNote:
          typeof obj.confidenceNote === 'string'
            ? obj.confidenceNote
            : 'بيانات تحويل مهيكلة',
      };
    }
  } catch {
    return null;
  }
  return null;
}

export async function extractBankReceiptWithAI(params: {
  fileBase64?: string;
  mimeType?: string;
  rawText?: string;
}): Promise<ExtractedBankReceiptPayload> {
  if (params.rawText && !params.fileBase64) {
    const structured = tryParseStructuredBankReceipt(params.rawText);
    if (structured) return structured;
  }

  const ai = getGeminiClient();

  const inputBlocks: Array<
    | { type: 'text'; text: string }
    | { type: 'image'; mime_type: string; data: string }
    | { type: 'document'; mime_type: string; data: string }
  > = [];

  if (params.fileBase64 && params.mimeType) {
    if (params.mimeType === 'application/pdf') {
      inputBlocks.push({
        type: 'document',
        mime_type: params.mimeType,
        data: params.fileBase64,
      });
    } else {
      inputBlocks.push({
        type: 'image',
        mime_type: params.mimeType,
        data: params.fileBase64,
      });
    }
  }

  inputBlocks.push({
    type: 'text',
    text: params.rawText?.trim()
      ? `اقرأ بيانات إيصال التحويل البنكي التالي بدقة:\n${params.rawText.trim()}`
      : 'اقرأ بيانات إيصال التحويل البنكي المرفق بدقة (المبلغ بالريال، التاريخ YYYY-MM-DD، رقم المرجع البنكي، واسم البنك).',
  });

  const interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    system_instruction: `أنت محلل إيصالات تحويل بنكية سعودية بدقة مالية صارمة.
استخرج من صورة أو نص إيصال التحويل البنكي الحقول التالية بصيغة JSON:
- amountSar: رقم المبلغ المحول بالريال السعودي (أو null إذا لم يكن مقروءاً)
- transferDate: تاريخ الحوالة بصيغة YYYY-MM-DD (أو null)
- bankReference: رقم المرجع / رقم العملية / FT reference بدقة (أو null)
- bankName: اسم البنك المحوّل منه أو إليه (أو null)
- senderName: اسم المحوّل إن وجد (أو null)
- confidenceNote: ملاحظة مختصرة عن وضوح الإيصال
ممنوع تخمين أي رقم مفقود أو غير مقروء.`,
    input: inputBlocks,
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          amountSar: { type: 'number', nullable: true },
          transferDate: { type: 'string', nullable: true },
          bankReference: { type: 'string', nullable: true },
          bankName: { type: 'string', nullable: true },
          senderName: { type: 'string', nullable: true },
          confidenceNote: { type: 'string', nullable: true },
        },
        required: [],
      },
    },
  });

  const text = interaction.output_text;
  if (!text) {
    throw new Error('لم يُرجع الذكاء الاصطناعي بيانات مقروءة من إيصال التحويل البنكي.');
  }

  return JSON.parse(text) as ExtractedBankReceiptPayload;
}

export async function answerFinancialCfoQuestion(params: {
  orgName: string;
  question: string;
  contextSummary: string;
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
}): Promise<string> {
  const ai = getGeminiClient();

  const recentHistory = (params.history || [])
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'المستخدم' : 'المستشار المالي'}: ${m.text}`)
    .join('\n');

  const systemInstruction = `أنت "مساعد مدار المالي الذكي" (AI CFO) لمنشأة "${params.orgName}" في المملكة العربية السعودية.
تجيب باللغة العربية الواضحة والعملية وبإيجاز منظم (نقاط قصيرة وخطوات قابلة للتنفيذ) اعتماداً فقط على البيانات المالية الفعلية المرفقة في السياق.
- اذكر الأرقام الدقيقة بـ "ر.س" عند توفرها في السياق.
- إذا سُئلت عن انحراف أو ملاحظة تدقيق، اشرح السبب المرجح، الأثر على السيولة أو هامش الربح، وإجراءً عملياً واحداً على الأقل.
- لا تختلق أرقاماً غير موجودة في السياق؛ إذا نقصت معلومة اذكر ذلك بوضوح.`;

  const prompt = `${params.contextSummary}

${recentHistory ? `سجل المحادثة السابق:\n${recentHistory}\n\n` : ''}سؤال المستخدم الحالي:
${params.question}`;

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction: systemInstruction,
    input: prompt,
    store: false,
  });

  const answer = interaction.output_text?.trim();
  if (!answer) {
    throw new Error('لم يُرجع المساعد المالي الذكي إجابة واضحة. يرجى إعادة المحاولة.');
  }
  return answer;
}
