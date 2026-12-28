import React, { useEffect, useState } from 'react';
import { ArrowLeftRight, Calculator, RotateCcw } from 'lucide-react';
import {
  DEFAULT_EXCHANGE_RATES,
  SUPPORTED_CURRENCIES,
  convertFromSar,
  convertToSar,
  normalizeExchangeRate,
  round2,
  round4,
} from '../lib/ledgerEngine';
import type { ExchangeRatesToSar, SupportedCurrency } from '../types/ledger';
import {
  formatCurrency,
  formatSar,
  getCurrencyLabel,
  getCurrencyShortSymbol,
} from '../utils/formatters';

interface ExchangeRateCalculatorProps {
  mode?: 'invoice' | 'bank' | 'standalone';
  currency: SupportedCurrency;
  onCurrencyChange: (currency: SupportedCurrency) => void;
  exchangeRateToSar: number;
  onExchangeRateChange: (rate: number) => void;
  referenceRates?: Partial<ExchangeRatesToSar>;
  /** Controlled amount in `currency` (e.g., invoice unit price or bank deposit amount). */
  amountInCurrency?: number;
  onAmountInCurrencyChange?: (nextAmount: number) => void;
  amountLabel?: string;
  compact?: boolean;
}

export function ExchangeRateCalculator({
  mode = 'standalone',
  currency,
  onCurrencyChange,
  exchangeRateToSar,
  onExchangeRateChange,
  referenceRates,
  amountInCurrency,
  onAmountInCurrencyChange,
  amountLabel,
  compact = false,
}: ExchangeRateCalculatorProps) {
  const isControlled =
    typeof amountInCurrency === 'number' &&
    typeof onAmountInCurrencyChange === 'function';

  const defaultRateForCurrency = normalizeExchangeRate(
    currency,
    undefined,
    referenceRates ?? DEFAULT_EXCHANGE_RATES
  );
  const activeRate =
    currency === 'SAR'
      ? 1
      : exchangeRateToSar > 0
      ? round4(exchangeRateToSar)
      : defaultRateForCurrency;

  const [scratchForeign, setScratchForeign] = useState<string>('100');
  const [sarInput, setSarInput] = useState<string>(() => {
    const base = isControlled ? amountInCurrency || 0 : 100;
    return String(convertToSar(base, currency, activeRate, referenceRates));
  });
  const [editingSar, setEditingSar] = useState(false);

  const effectiveForeignAmount = isControlled
    ? Number.isFinite(amountInCurrency)
      ? amountInCurrency!
      : 0
    : Number(scratchForeign) || 0;

  useEffect(() => {
    if (!editingSar) {
      setSarInput(
        String(
          convertToSar(effectiveForeignAmount, currency, activeRate, referenceRates)
        )
      );
    }
  }, [effectiveForeignAmount, currency, activeRate, editingSar]);

  const sarEquivalent = convertToSar(
    effectiveForeignAmount,
    currency,
    activeRate,
    referenceRates
  );

  const handleCurrencySelect = (nextCurrency: SupportedCurrency) => {
    const nextRefRate = normalizeExchangeRate(
      nextCurrency,
      undefined,
      referenceRates ?? DEFAULT_EXCHANGE_RATES
    );
    const currentSar = convertToSar(
      effectiveForeignAmount,
      currency,
      activeRate,
      referenceRates
    );
    onCurrencyChange(nextCurrency);
    onExchangeRateChange(nextRefRate);

    const convertedAmount = convertFromSar(
      currentSar,
      nextCurrency,
      nextRefRate,
      referenceRates
    );
    if (isControlled && onAmountInCurrencyChange) {
      onAmountInCurrencyChange(convertedAmount);
    } else {
      setScratchForeign(String(convertedAmount));
    }
  };

  const handleForeignAmountInput = (raw: string) => {
    setEditingSar(false);
    const parsed = Number(raw);
    const safe = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    if (isControlled && onAmountInCurrencyChange) {
      onAmountInCurrencyChange(safe);
    } else {
      setScratchForeign(raw);
    }
  };

  const handleSarInput = (raw: string) => {
    setEditingSar(true);
    setSarInput(raw);
    const parsedSar = Number(raw);
    if (!Number.isFinite(parsedSar) || parsedSar < 0) return;
    const nextForeign = convertFromSar(
      parsedSar,
      currency,
      activeRate,
      referenceRates
    );
    if (isControlled && onAmountInCurrencyChange) {
      onAmountInCurrencyChange(nextForeign);
    } else {
      setScratchForeign(String(round2(nextForeign)));
    }
  };

  const handleRateInput = (raw: string) => {
    setEditingSar(false);
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      onExchangeRateChange(round4(parsed));
    }
  };

  const title =
    mode === 'invoice'
      ? 'العملة وحاسبة سعر الصرف الفورية للفاتورة'
      : mode === 'bank'
      ? 'العملة وحاسبة التحويل لكشف الحساب البنكي'
      : 'حاسبة أسعار الصرف الفورية (SAR / USD / EUR)';

  const resolvedForeignLabel =
    amountLabel ||
    `المبلغ بعملة (${getCurrencyShortSymbol(currency)})`;

  const reverseFor100Sar = convertFromSar(
    100,
    currency,
    activeRate,
    referenceRates
  );

  return (
    <div
      aria-label={title}
      className={`rounded-xl border border-emerald-200/80 dark:border-emerald-900/70 bg-emerald-50/40 dark:bg-emerald-950/20 ${
        compact ? 'p-3 space-y-2.5' : 'p-3.5 space-y-3'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-900 dark:text-emerald-300">
          <Calculator className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
          <span>{title}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 dark:text-slate-400 tabular-nums">
          <span dir="ltr" className="font-mono font-semibold text-emerald-800 dark:text-emerald-400">
            1 {currency} = {activeRate.toFixed(currency === 'SAR' ? 2 : 4)} SAR
          </span>
          {currency !== 'SAR' &&
            Math.abs(activeRate - defaultRateForCurrency) > 0.0005 && (
              <button
                type="button"
                onClick={() => onExchangeRateChange(defaultRateForCurrency)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <RotateCcw className="w-3 h-3" />
                <span>المعتمد ({defaultRateForCurrency})</span>
              </button>
            )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
        <div className="sm:col-span-3">
          <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
            عملة العملية
          </label>
          <select
            aria-label="عملة العملية"
            value={currency}
            onChange={(e) =>
              handleCurrencySelect(e.target.value as SupportedCurrency)
            }
            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
          >
            {SUPPORTED_CURRENCIES.map((code) => (
              <option key={code} value={code}>
                {getCurrencyLabel(code)}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-3">
          <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
            سعر الصرف إلى SAR
          </label>
          <input
            type="number"
            aria-label="سعر الصرف مقابل الريال السعودي"
            step="0.0001"
            min="0.01"
            disabled={currency === 'SAR'}
            value={currency === 'SAR' ? '1' : String(activeRate)}
            onChange={(e) => handleRateInput(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 disabled:bg-slate-100 dark:disabled:bg-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
          />
        </div>

        <div className="sm:col-span-3">
          <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
            {resolvedForeignLabel}
          </label>
          <input
            type="number"
            aria-label={resolvedForeignLabel}
            step="0.01"
            min="0"
            value={
              isControlled
                ? String(effectiveForeignAmount)
                : scratchForeign
            }
            onChange={(e) => handleForeignAmountInput(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
          />
        </div>

        <div className="sm:col-span-3">
          <label className="block text-[11px] font-medium text-slate-700 dark:text-slate-300 mb-1">
            المكافئ بالريال (ر.س)
          </label>
          <input
            type="number"
            aria-label="المكافئ بالريال السعودي"
            step="0.01"
            min="0"
            value={editingSar ? sarInput : String(sarEquivalent)}
            onFocus={() => {
              setEditingSar(true);
              setSarInput(String(sarEquivalent));
            }}
            onBlur={() => setEditingSar(false)}
            onChange={(e) => handleSarInput(e.target.value)}
            className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-600 dark:text-slate-400 tabular-nums border-t border-emerald-200/60 dark:border-emerald-900/60">
        <div className="inline-flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
          <ArrowLeftRight className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
          <span>
            <bdi dir="ltr">{formatCurrency(effectiveForeignAmount, currency)}</bdi>{' '}
            ={' '}
            <strong className="text-emerald-800 dark:text-emerald-400">
              <bdi>{formatSar(sarEquivalent)}</bdi>
            </strong>
          </span>
        </div>
        {currency !== 'SAR' && (
          <span className="text-slate-500 dark:text-slate-400">
            كل <bdi>100.00 ر.س</bdi> ={' '}
            <bdi dir="ltr">{formatCurrency(reverseFor100Sar, currency)}</bdi>
          </span>
        )}
      </div>
    </div>
  );
}
