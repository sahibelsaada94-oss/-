import React, { useEffect, useMemo, useState } from 'react';
import {
  Barcode,
  CheckCircle2,
  ClipboardList,
  Clock,
  Printer,
  RefreshCw,
  RotateCcw,
  ShoppingCart,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  buildOfflinePosOrder,
  calculatePosTotals,
  getPriceForPriceList,
} from '../lib/erpEngine';
import {
  readPosOfflineQueueIdb,
  resolvePosOrderNumberConflicts,
  writePosOfflineQueueIdb,
} from '../lib/posOfflineDb';
import type {
  OrgErpState,
  PosOrder,
  PosPaymentGateway,
  PriceListKey,
} from '../types/erp';
import type { Item, LedgerSnapshot } from '../types/ledger';
import { formatSar } from '../utils/formatters';

interface PosViewProps {
  snapshot: LedgerSnapshot;
  erp: OrgErpState;
  onSyncPosOrders: (orders: PosOrder[]) => Promise<void>;
  onManageShift?: (payload: {
    action: 'open' | 'close';
    cashierName?: string;
    openingFloatSar?: number;
    countedCashSar?: number;
  }) => Promise<void>;
  onReturnOrder?: (payload: { orderId: string; reason?: string }) => Promise<void>;
  onManageQuotation?: (payload: {
    action: 'add' | 'convert';
    quotationId?: string;
    customerName?: string;
    priceList?: PriceListKey;
    itemId?: string;
    quantity?: number;
  }) => Promise<void>;
}

const OFFLINE_QUEUE_KEY = 'madar_pos_offline_queue_v1';

function loadOfflineQueue(orgId: string): PosOrder[] {
  try {
    const raw = window.localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as PosOrder[];
    return Array.isArray(parsed) ? parsed.filter((o) => o.orgId === orgId) : [];
  } catch {
    return [];
  }
}

function saveOfflineQueue(orgId: string, ordersForOrg: PosOrder[]) {
  try {
    const raw = window.localStorage.getItem(OFFLINE_QUEUE_KEY);
    const parsed: PosOrder[] = raw ? JSON.parse(raw) : [];
    const otherOrgs = Array.isArray(parsed)
      ? parsed.filter((o) => o.orgId !== orgId)
      : [];
    window.localStorage.setItem(
      OFFLINE_QUEUE_KEY,
      JSON.stringify([...ordersForOrg, ...otherOrgs])
    );
  } catch {
    // Ignore storage failures
  }
}

const PRICE_LIST_LABELS: Record<PriceListKey, string> = {
  retail: 'تجزئة (أساسي)',
  wholesale: 'جملة (-10%)',
  vip: 'VIP (-6%)',
};

const GATEWAY_LABELS: Record<PosPaymentGateway, string> = {
  mada: 'شبكة مدى',
  apple_pay: 'Apple Pay',
  cash: 'نقدي (كاش)',
  tabby: 'تابي (تقسيط)',
  tamara: 'تمارا (تقسيط)',
};

export function PosView({
  snapshot,
  erp,
  onSyncPosOrders,
  onManageShift,
  onReturnOrder,
  onManageQuotation,
}: PosViewProps) {
  const { organization, items } = snapshot;
  const [isOfflineMode, setIsOfflineMode] = useState<boolean>(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [offlineQueue, setOfflineQueue] = useState<PosOrder[]>(() =>
    loadOfflineQueue(organization.id)
  );
  const [leftTab, setLeftTab] = useState<'catalog' | 'quotations'>('catalog');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [barcodeFeedback, setBarcodeFeedback] = useState<string | null>(null);
  const [priceList, setPriceList] = useState<PriceListKey>('retail');
  const [paymentGateway, setPaymentGateway] = useState<PosPaymentGateway>('mada');
  const [installmentMonths, setInstallmentMonths] = useState(4);
  const [customerName, setCustomerName] = useState('عميل نقطة البيع');
  const [salesRepName, setSalesRepName] = useState(
    erp.employees[0]?.name || 'تركي العتيبي'
  );
  const [commissionPct, setCommissionPct] = useState('2.5');
  const [cart, setCart] = useState<
    Array<{ item: Item; quantity: number; discountPct: number }>
  >(() => (items[0] ? [{ item: items[0], quantity: 1, discountPct: 0 }] : []));
  const [thermalReceipt, setThermalReceipt] = useState<PosOrder | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [offlineStoreEngine, setOfflineStoreEngine] = useState<'IndexedDB' | 'localStorage'>(
    'IndexedDB'
  );

  // Cashier Shift & Quotation state
  const [shiftFloat, setShiftFloat] = useState('500');
  const [countedCash, setCountedCash] = useState('500');
  const [qtCust, setQtCust] = useState('عميل جملة جديد');
  const [qtItemId, setQtItemId] = useState(items[0]?.id || '');
  const [qtQty, setQtQty] = useState('8');

  const openShift = (erp.posShifts || []).find((s) => s.status === 'open');

  const persistOfflineQueue = (ordersForOrg: PosOrder[]) => {
    saveOfflineQueue(organization.id, ordersForOrg);
    void writePosOfflineQueueIdb(organization.id, ordersForOrg).then((ok) => {
      setOfflineStoreEngine(ok ? 'IndexedDB' : 'localStorage');
    });
  };

  useEffect(() => {
    let active = true;
    const fallbackQueue = loadOfflineQueue(organization.id);
    setOfflineQueue(fallbackQueue);
    void readPosOfflineQueueIdb(organization.id).then((idbQueue) => {
      if (!active) return;
      if (idbQueue.length > 0) {
        setOfflineQueue(idbQueue);
        setOfflineStoreEngine('IndexedDB');
      } else if (fallbackQueue.length > 0) {
        void writePosOfflineQueueIdb(organization.id, fallbackQueue).then((ok) => {
          if (active) setOfflineStoreEngine(ok ? 'IndexedDB' : 'localStorage');
        });
      } else if (typeof window === 'undefined' || !('indexedDB' in window)) {
        setOfflineStoreEngine('localStorage');
      }
    });
    return () => {
      active = false;
    };
  }, [organization.id]);

  useEffect(() => {
    const goOnline = () => setIsOfflineMode(false);
    const goOffline = () => setIsOfflineMode(true);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  const syncQueueNow = async (queueToSync: PosOrder[] = offlineQueue) => {
    if (queueToSync.length === 0 || isOfflineMode) return;
    setIsSyncing(true);
    setSyncNotice(null);
    try {
      const { resolved, conflictResolvedCount } = resolvePosOrderNumberConflicts(
        queueToSync,
        erp.posOrders
      );
      await onSyncPosOrders(resolved);
      setOfflineQueue([]);
      persistOfflineQueue([]);
      setSyncNotice(
        conflictResolvedCount > 0
          ? `تمت مزامنة ${resolved.length} طلب بنجاح مع معالجة ${conflictResolvedCount} تعارض رقم تسلسلي تلقائياً.`
          : `تمت مزامنة ${resolved.length} طلب من طابور ${offlineStoreEngine} إلى السحابة بنجاح.`
      );
    } finally {
      setIsSyncing(false);
    }
  };

  // Auto-sync when returning online
  useEffect(() => {
    if (!isOfflineMode && offlineQueue.length > 0) {
      void syncQueueNow(offlineQueue);
    }
  }, [isOfflineMode]); // eslint-disable-line react-hooks/exhaustive-deps

  const addItemToCart = (item: Item) => {
    setCart((prev) => {
      const existing = prev.find((c) => c.item.id === item.id);
      if (existing) {
        return prev.map((c) =>
          c.item.id === item.id ? { ...c, quantity: c.quantity + 1 } : c
        );
      }
      return [...prev, { item, quantity: 1, discountPct: 0 }];
    });
  };

  const handleBarcodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const query = barcodeInput.trim().toLowerCase();
    if (!query) return;
    const matchedMeta = erp.itemMeta.find(
      (m) => m.barcode.toLowerCase() === query
    );
    const matchedItem =
      items.find((i) => i.id === matchedMeta?.itemId) ||
      items.find(
        (i) =>
          i.sku.toLowerCase() === query ||
          i.name.toLowerCase().includes(query)
      );
    if (!matchedItem) {
      setBarcodeFeedback(`لم يُعثر على صنف مطابق للباركود "${barcodeInput}".`);
      return;
    }
    addItemToCart(matchedItem);
    setBarcodeFeedback(`تمت إضافة: ${matchedItem.name}`);
    setBarcodeInput('');
  };

  const totals = useMemo(
    () =>
      calculatePosTotals({
        cartLines: cart,
        priceList,
        maxDiscountPct: organization.maxDiscountPct,
        vatRate: organization.vatRate,
        commissionPct: Number(commissionPct) || 0,
        paymentGateway,
        installmentMonths,
      }),
    [cart, priceList, organization, commissionPct, paymentGateway, installmentMonths]
  );

  const handleCheckout = async () => {
    if (cart.length === 0) return;
    const localId = `${organization.id}_pos_${Date.now()}`;
    const orderNumber = `POS-2026-${1002 + erp.posOrders.length + offlineQueue.length}`;
    const order = buildOfflinePosOrder({
      org: organization,
      localId,
      orderNumber,
      customerName,
      priceList,
      salesRepName,
      commissionPct: Number(commissionPct) || 0,
      paymentGateway,
      installmentMonths:
        paymentGateway === 'tabby' || paymentGateway === 'tamara'
          ? installmentMonths
          : undefined,
      cartLines: cart,
      offlineCreated: isOfflineMode,
    });

    if (isOfflineMode) {
      const nextQueue = [order, ...offlineQueue];
      setOfflineQueue(nextQueue);
      persistOfflineQueue(nextQueue);
      setThermalReceipt(order);
      setCart([]);
      setSyncNotice(`تم حفظ الطلب ${order.orderNumber} في طابور ${offlineStoreEngine} المحلي لحين عودة الاتصال.`);
      return;
    }

    setIsSyncing(true);
    try {
      await onSyncPosOrders([order]);
      setThermalReceipt({ ...order, status: 'synced' });
      setCart([]);
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header + Offline Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            نقاط البيع POS (يدعم العمل بدون إنترنت Offline)
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            قارئ باركود، قوائم أسعار متعددة، عروض بضوابط الخصم، أقساط وعمولات مناديب، وإيصالات حرارية بـ QR زاتكا.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="pos-offline-toggle"
            onClick={() => setIsOfflineMode((prev) => !prev)}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg border inline-flex items-center gap-2 whitespace-nowrap transition-colors ${
              isOfflineMode
                ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-300 border-amber-300 dark:border-amber-700'
                : 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
            }`}
          >
            {isOfflineMode ? (
              <>
                <WifiOff className="w-4 h-4" />
                <span>وضع عدم الاتصال (Offline Active)</span>
              </>
            ) : (
              <>
                <Wifi className="w-4 h-4" />
                <span>متصل بالسحابة (تبديل لوضع Offline)</span>
              </>
            )}
          </button>

          {offlineQueue.length > 0 && (
            <button
              type="button"
              disabled={isOfflineMode || isSyncing}
              onClick={() => void syncQueueNow()}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
              <span>مزامنة الآن ({offlineQueue.length})</span>
            </button>
          )}
        </div>
      </div>

      {/* Header + Offline Switcher */}
      {syncNotice && (
        <div
          role="status"
          className="px-4 py-2.5 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-xs font-medium text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-3"
        >
          <span>{syncNotice}</span>
          <button
            type="button"
            onClick={() => setSyncNotice(null)}
            className="text-[11px] font-semibold underline shrink-0"
          >
            إخفاء
          </button>
        </div>
      )}

      {/* Cashier Shift Control Strip */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2.5">
          <Clock className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
          {openShift ? (
            <div>
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                وردية مفتوحة: {openShift.cashierName}
              </span>
              <span className="text-slate-500 dark:text-slate-400 mx-2">·</span>
              <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-semibold">
                عهدة افتتاحية {formatSar(openShift.openingFloatSar)}
              </span>
            </div>
          ) : (
            <span className="text-amber-700 dark:text-amber-400 font-semibold">
              لا توجد وردية كاشير مفتوحة حالياً
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {openShift ? (
            <>
              <label className="text-slate-500">النقد الفعلي بالدرج:</label>
              <input
                type="number"
                value={countedCash}
                onChange={(e) => setCountedCash(e.target.value)}
                className="w-24 px-2.5 py-1.5 font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
              <button
                type="button"
                onClick={() =>
                  onManageShift &&
                  void onManageShift({
                    action: 'close',
                    countedCashSar: Number(countedCash) || 0,
                  })
                }
                className="px-3 py-1.5 font-semibold text-white bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 rounded-lg whitespace-nowrap"
              >
                إغلاق الوردية وجرد الصندوق
              </button>
            </>
          ) : (
            <>
              <label className="text-slate-500">العهدة الافتتاحية:</label>
              <input
                type="number"
                value={shiftFloat}
                onChange={(e) => setShiftFloat(e.target.value)}
                className="w-24 px-2.5 py-1.5 font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
              <button
                type="button"
                onClick={() =>
                  onManageShift &&
                  void onManageShift({
                    action: 'open',
                    cashierName: salesRepName,
                    openingFloatSar: Number(shiftFloat) || 500,
                  })
                }
                className="px-3 py-1.5 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap"
              >
                فتح وردية كاشير جديدة
              </button>
            </>
          )}
        </div>
      </section>

      {/* Offline Queue Alert */}
      {offlineQueue.length > 0 && (
        <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
          <span>
            يوجد <strong>{offlineQueue.length}</strong> فواتير POS محفوظة محلياً بانتظار عودة الاتصال للمزامنة التلقائية مع السجل والمحاسبة.
          </span>
          <span className="font-mono font-semibold tabular-nums">
            إجمالي المعلق: {formatSar(offlineQueue.reduce((s, o) => s + o.totalSar, 0))}
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Catalog + Barcode Scanner OR Sales Quotations */}
        <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setLeftTab('catalog')}
                className={`px-3 py-1 text-xs font-medium rounded-md ${
                  leftTab === 'catalog'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                الكتالوج والباركود
              </button>
              <button
                type="button"
                onClick={() => setLeftTab('quotations')}
                className={`px-3 py-1 text-xs font-medium rounded-md inline-flex items-center gap-1.5 ${
                  leftTab === 'quotations'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <ClipboardList className="w-3.5 h-3.5" />
                <span>عروض الأسعار ({(erp.posQuotations || []).length})</span>
              </button>
            </div>
          </div>

          {leftTab === 'quotations' ? (
            <div className="space-y-4 text-xs">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!onManageQuotation) return;
                  await onManageQuotation({
                    action: 'add',
                    customerName: qtCust,
                    priceList,
                    itemId: qtItemId,
                    quantity: Number(qtQty) || 1,
                  });
                }}
                className="grid grid-cols-1 sm:grid-cols-4 gap-2"
              >
                <input
                  type="text"
                  required
                  value={qtCust}
                  onChange={(e) => setQtCust(e.target.value)}
                  placeholder="اسم العميل"
                  className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
                <select
                  value={qtItemId}
                  onChange={(e) => setQtItemId(e.target.value)}
                  className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  {items.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min="1"
                  value={qtQty}
                  onChange={(e) => setQtQty(e.target.value)}
                  className="px-2.5 py-2 font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
                <button
                  type="submit"
                  className="px-3 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                >
                  إصدار عرض سعر
                </button>
              </form>

              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {(erp.posQuotations || []).map((qt) => (
                  <div
                    key={qt.id}
                    className="py-3 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        <span className="font-mono">{qt.quoteNumber}</span> · {qt.customerName}
                      </div>
                      <div className="text-slate-500 mt-0.5">
                        سارٍ حتى {qt.validUntil} · الإجمالي {formatSar(qt.totalSar)}
                      </div>
                    </div>
                    {qt.status === 'converted' ? (
                      <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                        تم التحويل ({qt.convertedOrderNumber})
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          onManageQuotation &&
                          void onManageQuotation({ action: 'convert', quotationId: qt.id })
                        }
                        className="px-3 py-1.5 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                      >
                        تحويل لفاتورة بيع
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <>
          <form onSubmit={handleBarcodeSubmit} className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Barcode className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={barcodeInput}
                onChange={(e) => setBarcodeInput(e.target.value)}
                placeholder="امسح الباركود أو اكتب SKU (مثال: 6281000100 أو ETH-1KG)..."
                className="w-full pr-9 pl-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 rounded-lg whitespace-nowrap"
            >
              مسح وإضافة
            </button>
          </form>

          {barcodeFeedback && (
            <div className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
              {barcodeFeedback}
            </div>
          )}

          {/* Price List Selector */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
              قائمة الأسعار النشطة:
            </span>
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {(Object.keys(PRICE_LIST_LABELS) as PriceListKey[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setPriceList(key)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                    priceList === key
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {PRICE_LIST_LABELS[key]}
                </button>
              ))}
            </div>
          </div>

          {/* Product Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {items.map((item) => {
              const meta = erp.itemMeta.find((m) => m.itemId === item.id);
              const listPrice = getPriceForPriceList(item, priceList);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => addItemToCart(item)}
                  className="text-right p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/40 hover:border-emerald-500 transition-colors flex flex-col justify-between gap-2"
                >
                  <div>
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {item.name}
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1">
                      {item.sku} · باركود {meta?.barcode || '—'} · مخزون {item.stockQty}
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-sm font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatSar(listPrice)}
                    </span>
                    <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      + إضافة للسلة
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
            </>
          )}
        </section>

        {/* Cart, Installments, Rep Commission & Checkout */}
        <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShoppingCart className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                سلة الكاشير ({cart.length})
              </h3>
            </div>
            {cart.length > 0 && (
              <button
                type="button"
                onClick={() => setCart([])}
                className="text-xs text-red-600 hover:underline"
              >
                تفريغ السلة
              </button>
            )}
          </div>

          {cart.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 dark:border-slate-700 rounded-lg">
              أضف أصنافاً من القائمة أو امسح الباركود لبدء الفاتورة.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {cart.map((line, idx) => {
                const calcLine = totals.lines[idx];
                return (
                  <div key={line.item.id} className="py-2.5 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {line.item.name}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setCart((prev) =>
                            prev.filter((c) => c.item.id !== line.item.id)
                          )
                        }
                        className="text-slate-400 hover:text-red-600"
                        aria-label="حذف الصنف"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <label className="text-[11px] text-slate-500">كمية:</label>
                        <input
                          type="number"
                          min="1"
                          value={line.quantity}
                          onChange={(e) => {
                            const qty = Math.max(1, Number(e.target.value) || 1);
                            setCart((prev) =>
                              prev.map((c) =>
                                c.item.id === line.item.id
                                  ? { ...c, quantity: qty }
                                  : c
                              )
                            );
                          }}
                          className="w-14 px-2 py-1 text-xs font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                        />
                        <label className="text-[11px] text-slate-500">
                          خصم% (≤{organization.maxDiscountPct}%):
                        </label>
                        <input
                          type="number"
                          min="0"
                          max={organization.maxDiscountPct}
                          value={line.discountPct}
                          onChange={(e) => {
                            const disc = Math.max(
                              0,
                              Math.min(
                                organization.maxDiscountPct,
                                Number(e.target.value) || 0
                              )
                            );
                            setCart((prev) =>
                              prev.map((c) =>
                                c.item.id === line.item.id
                                  ? { ...c, discountPct: disc }
                                  : c
                              )
                            );
                          }}
                          className="w-14 px-2 py-1 text-xs font-mono rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                        />
                      </div>
                      <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                        {formatSar(calcLine?.lineTotal || 0)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Customer, Rep Commission & Payment Gateway */}
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">اسم العميل</label>
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">
                المندوب / عمولة ({commissionPct}%)
              </label>
              <div className="flex gap-1">
                <input
                  type="text"
                  value={salesRepName}
                  onChange={(e) => setSalesRepName(e.target.value)}
                  className="flex-1 min-w-0 px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
                <input
                  type="number"
                  min="0"
                  max="20"
                  step="0.5"
                  value={commissionPct}
                  onChange={(e) => setCommissionPct(e.target.value)}
                  className="w-14 px-1.5 py-1.5 font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              بوابة الدفع / الأقساط:
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {(Object.keys(GATEWAY_LABELS) as PosPaymentGateway[]).map((gw) => (
                <button
                  key={gw}
                  type="button"
                  onClick={() => setPaymentGateway(gw)}
                  className={`px-2 py-1.5 text-[11px] font-medium rounded-lg border whitespace-nowrap ${
                    paymentGateway === gw
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {GATEWAY_LABELS[gw]}
                </button>
              ))}
            </div>
            {(paymentGateway === 'tabby' || paymentGateway === 'tamara') && (
              <div className="flex items-center justify-between text-xs pt-1 text-emerald-700 dark:text-emerald-400">
                <span>خطة التقسيط ({installmentMonths} دفعات شهرية):</span>
                <select
                  value={installmentMonths}
                  onChange={(e) => setInstallmentMonths(Number(e.target.value))}
                  className="px-2 py-1 rounded border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-slate-800 font-mono"
                >
                  <option value={3}>3 دفعات</option>
                  <option value={4}>4 دفعات</option>
                  <option value={6}>6 دفعات</option>
                </select>
              </div>
            )}
          </div>

          {/* Totals Box */}
          <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 space-y-1.5 text-xs">
            <div className="flex justify-between text-slate-600 dark:text-slate-400">
              <span>المجموع قبل الضريبة</span>
              <span className="font-mono tabular-nums">{formatSar(totals.subtotalSar)}</span>
            </div>
            <div className="flex justify-between text-slate-600 dark:text-slate-400">
              <span>ضريبة القيمة المضافة (15%)</span>
              <span className="font-mono tabular-nums">{formatSar(totals.vatSar)}</span>
            </div>
            <div className="flex justify-between text-slate-600 dark:text-slate-400">
              <span>عمولة المندوب ({salesRepName})</span>
              <span className="font-mono tabular-nums">{formatSar(totals.commissionSar)}</span>
            </div>
            {totals.monthlyInstallmentSar && (
              <div className="flex justify-between text-emerald-700 dark:text-emerald-400 font-medium">
                <span>القسط الشهري ({installmentMonths} أشهر)</span>
                <span className="font-mono tabular-nums">
                  {formatSar(totals.monthlyInstallmentSar)}
                </span>
              </div>
            )}
            <div className="pt-1.5 border-t border-slate-200 dark:border-slate-700 flex justify-between text-sm font-bold text-slate-900 dark:text-slate-100">
              <span>الإجمالي المطلوب</span>
              <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                {formatSar(totals.totalSar)}
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={cart.length === 0 || isSyncing}
            onClick={() => void handleCheckout()}
            className="w-full py-2.5 px-4 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg inline-flex items-center justify-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>
              {isOfflineMode
                ? 'إصدار وحفظ الفاتورة (وضع Offline)'
                : 'إتمام البيع وإصدار الإيصال الحراري'}
            </span>
          </button>
        </section>
      </div>

      {/* Synced & Offline Orders History */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          سجل مبيعات نقاط البيع ({offlineQueue.length + erp.posOrders.length})
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] text-right text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2 px-3">رقم الطلب</th>
                <th className="py-2 px-3">العميل والمندوب</th>
                <th className="py-2 px-3">بوابة الدفع</th>
                <th className="py-2 px-3">العمولة</th>
                <th className="py-2 px-3">الإجمالي</th>
                <th className="py-2 px-3">الحالة</th>
                <th className="py-2 px-3">إيصال</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {[...offlineQueue, ...erp.posOrders].map((ord) => (
                <tr key={ord.localId}>
                  <td className="py-2.5 px-3 font-mono font-semibold">
                    {ord.orderNumber}
                    {ord.isReturn && (
                      <span className="block text-[11px] font-sans text-red-600 dark:text-red-400">
                        إشعار مرتجع ({ord.returnOfOrderNumber})
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-3">
                    {ord.customerName} · {ord.salesRepName}
                  </td>
                  <td className="py-2.5 px-3">{GATEWAY_LABELS[ord.paymentGateway]}</td>
                  <td className="py-2.5 px-3 font-mono tabular-nums">
                    {formatSar(ord.commissionSar)}
                  </td>
                  <td
                    className={`py-2.5 px-3 font-mono font-bold tabular-nums ${
                      ord.isReturn ? 'text-red-700 dark:text-red-400' : ''
                    }`}
                  >
                    {ord.isReturn ? `(${formatSar(ord.totalSar)})` : formatSar(ord.totalSar)}
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    {ord.status === 'pending_sync' ? (
                      erp.posOrders.some((s) => s.orderNumber === ord.orderNumber) ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-[11px] font-semibold">
                          تعارض رقم تسلسلي (سيُعالج تلقائياً عند المزامنة)
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-[11px] font-semibold">
                          بانتظار المزامنة ({offlineStoreEngine})
                        </span>
                      )
                    ) : (
                      <span className="inline-flex items-center px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-[11px] font-medium">
                        تمت المزامنة سحابياً
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 space-x-2 space-x-reverse whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => setThermalReceipt(ord)}
                      className="text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>إيصال</span>
                    </button>
                    {ord.status === 'synced' && !ord.isReturn && onReturnOrder && (
                      <button
                        type="button"
                        onClick={() =>
                          void onReturnOrder({ orderId: ord.id, reason: 'مرتجع عميل POS' })
                        }
                        className="text-red-700 dark:text-red-400 hover:underline inline-flex items-center gap-1"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>إرجاع</span>
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {(erp.posShifts || []).some((s) => s.status === 'closed') && (
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2 text-xs">
            <h4 className="font-semibold text-slate-700 dark:text-slate-300">
              سجل إغلاق الورديات وفروقات الصندوق
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {(erp.posShifts || [])
                .filter((s) => s.status === 'closed')
                .slice(0, 4)
                .map((sh) => (
                  <div
                    key={sh.id}
                    className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 flex items-center justify-between"
                  >
                    <span>
                      {sh.cashierName} · {sh.ordersCount} طلبات
                    </span>
                    <span className="font-mono font-bold tabular-nums">
                      متوقع {formatSar(sh.expectedCashSar)} · فرق{' '}
                      {sh.varianceSar && sh.varianceSar < 0
                        ? `(${formatSar(Math.abs(sh.varianceSar))})`
                        : formatSar(sh.varianceSar || 0)}
                    </span>
                  </div>
                ))}
            </div>
          </div>
        )}
      </section>

      {/* 80mm Thermal Receipt Preview Modal */}
      {thermalReceipt && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="معاينة الإيصال الحراري 80mm"
        >
          <div className="bg-white text-slate-900 rounded-xl w-full max-w-[340px] p-5 space-y-3 font-mono text-xs border border-slate-200 shadow-xl">
            <div className="text-center border-b border-dashed border-slate-300 pb-3 space-y-1">
              <div className="text-sm font-bold font-sans">{organization.name}</div>
              <div className="text-[11px] text-slate-600">
                الرقم الضريبي: {organization.vatNumber}
              </div>
              <div className="text-[11px] text-slate-600">
                فاتورة ضريبية مبسطة · {thermalReceipt.orderNumber}
              </div>
            </div>
            <div className="space-y-1 border-b border-dashed border-slate-300 pb-2">
              {thermalReceipt.lines.map((l) => (
                <div key={l.itemId} className="flex justify-between gap-2">
                  <span className="font-sans truncate">
                    {l.name} × {l.quantity}
                  </span>
                  <span className="shrink-0">{l.lineTotal.toFixed(2)}</span>
                </div>
              ))}
            </div>
            <div className="space-y-1 border-b border-dashed border-slate-300 pb-2">
              <div className="flex justify-between">
                <span>قبل الضريبة</span>
                <span>{thermalReceipt.subtotalSar.toFixed(2)} SAR</span>
              </div>
              <div className="flex justify-between">
                <span>ضريبة 15%</span>
                <span>{thermalReceipt.vatSar.toFixed(2)} SAR</span>
              </div>
              <div className="flex justify-between font-bold text-sm">
                <span>الإجمالي</span>
                <span>{thermalReceipt.totalSar.toFixed(2)} SAR</span>
              </div>
            </div>
            <div className="bg-slate-100 p-2 rounded text-[10px] break-all text-slate-600">
              ZATCA QR TLV: {thermalReceipt.tlvQrBase64.slice(0, 64)}...
            </div>
            <div className="flex gap-2 pt-1 font-sans">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex-1 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg inline-flex items-center justify-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>طباعة حرارية</span>
              </button>
              <button
                type="button"
                onClick={() => setThermalReceipt(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
