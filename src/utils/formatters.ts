import type {
  AlertType,
  InvoiceSource,
  InvoiceStatus,
  PaymentMethod,
  SupportedCurrency,
} from '../types/ledger';

export function getCurrencyShortSymbol(currency: SupportedCurrency = 'SAR'): string {
  switch (currency) {
    case 'USD':
      return 'USD';
    case 'EUR':
      return 'EUR';
    default:
      return 'ر.س';
  }
}

export function getCurrencyLabel(currency: SupportedCurrency = 'SAR'): string {
  switch (currency) {
    case 'USD':
      return 'دولار أمريكي (USD)';
    case 'EUR':
      return 'يورو (EUR)';
    default:
      return 'ريال سعودي (SAR)';
  }
}

export function formatCurrency(
  amount: number | null | undefined,
  currency: SupportedCurrency = 'SAR'
): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) {
    return 'غير محدد';
  }
  const num = amount.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${num} ${getCurrencyShortSymbol(currency)}`;
}

export function formatSar(amount: number | null | undefined): string {
  return formatCurrency(amount, 'SAR');
}

export function formatAmountWithSarEquivalent(
  originalAmount: number | null | undefined,
  currency: SupportedCurrency | undefined,
  sarEquivalent: number | null | undefined
): string {
  const effectiveCurrency = currency || 'SAR';
  if (effectiveCurrency === 'SAR') {
    return formatSar(sarEquivalent ?? originalAmount);
  }
  const origStr = formatCurrency(originalAmount ?? sarEquivalent, effectiveCurrency);
  if (sarEquivalent === null || sarEquivalent === undefined || Number.isNaN(sarEquivalent)) {
    return origStr;
  }
  return `${origStr} · ${formatSar(sarEquivalent)}`;
}

export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return '—';
  }
  return value.toLocaleString('en-US', {
    maximumFractionDigits: 2,
  });
}

export function formatShortDate(iso: string): string {
  if (!iso) return '—';
  return iso.slice(0, 10);
}

export function getInvoiceStatusLabel(status: InvoiceStatus): string {
  switch (status) {
    case 'pending_review':
      return 'بانتظار المراجعة';
    case 'approved':
      return 'معتمدة';
    case 'disputed':
      return 'متنازع عليها';
    case 'awaiting_payment':
      return 'بانتظار السداد';
    case 'paid':
      return 'مدفوعة';
  }
}

export function getInvoiceSourceLabel(source: InvoiceSource): string {
  switch (source) {
    case 'whatsapp_image':
      return 'صورة واتساب';
    case 'whatsapp_pdf':
      return 'ملف PDF واتساب';
    case 'zatca_qr':
      return 'رمز زاتكا QR';
    case 'sales_agent':
      return 'وكيل المبيعات';
    case 'manual':
      return 'إدخال يدوي';
  }
}

export function getPaymentMethodLabel(method: PaymentMethod): string {
  switch (method) {
    case 'mada':
      return 'مدى';
    case 'apple_pay':
      return 'Apple Pay';
    case 'tabby':
      return 'تابي';
    case 'tamara':
      return 'تمارا';
    case 'payment_link':
      return 'رابط دفع';
    case 'bank_transfer':
      return 'تحويل بنكي';
  }
}

export function getAlertTypeLabel(type: AlertType): string {
  switch (type) {
    case 'price_hike':
      return 'ارتفاع سعر';
    case 'quantity_mismatch':
      return 'تباين كمية';
    case 'unclear_invoice':
      return 'حقل غير واضح';
    case 'unmatched_deposit':
      return 'إيداع غير مطابق';
    case 'fee_variance':
      return 'فرق رسوم بوابة';
    case 'human_handover':
      return 'تحويل لمشرف';
  }
}
