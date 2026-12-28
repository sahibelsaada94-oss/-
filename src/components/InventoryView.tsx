import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Boxes,
  CheckCircle2,
  ClipboardCheck,
  Factory,
  PackageCheck,
  RefreshCw,
  ShoppingCart,
  TrendingUp,
  Warehouse,
  Wrench,
} from 'lucide-react';
import {
  computeExpiringInventoryItems,
  computeMrpDemandForecast,
  computeOmnichannelInventorySummary,
} from '../lib/erpEngine';
import type { OrgErpState, StockMovement } from '../types/erp';
import type { LedgerSnapshot } from '../types/ledger';
import { formatSar } from '../utils/formatters';

interface InventoryViewProps {
  snapshot: LedgerSnapshot;
  erp: OrgErpState;
  onRecordMovement: (payload: {
    type: StockMovement['type'];
    fromWarehouseId?: string;
    toWarehouseId?: string;
    itemId: string;
    quantity: number;
    note?: string;
  }) => Promise<void>;
  onRunStocktake: (payload: {
    warehouseId: string;
    countedBy: string;
    countedMap: Record<string, number>;
  }) => Promise<void>;
  onManageProduction?: (payload: {
    action: 'create' | 'complete_qc';
    bomId?: string;
    plannedQty?: number;
    warehouseId?: string;
    orderId?: string;
    qcPassed?: boolean;
    qcNotes?: string;
  }) => Promise<void>;
  onManageMaintenance?: (payload: {
    action: 'add' | 'complete';
    taskId?: string;
    assetName?: string;
    taskType?: 'preventive' | 'corrective';
    scheduledDate?: string;
    technician?: string;
    costSar?: number;
  }) => Promise<void>;
  onCreateMrpPo?: (payload: {
    supplierId?: string;
    supplierName?: string;
    itemId: string;
    description: string;
    qty: number;
    unitCostSar: number;
  }) => Promise<void>;
}

export function InventoryView({
  snapshot,
  erp,
  onRecordMovement,
  onRunStocktake,
  onManageProduction,
  onManageMaintenance,
  onCreateMrpPo,
}: InventoryViewProps) {
  const { items, parties } = snapshot;
  const [subTab, setSubTab] = useState<
    'warehouses' | 'tracking' | 'stocktake' | 'manufacturing' | 'mrp'
  >('warehouses');

  // Movement voucher state
  const [movType, setMovType] = useState<'transfer' | 'receipt' | 'issue' | 'return'>('transfer');
  const [returnDirection, setReturnDirection] = useState<'supplier' | 'customer'>('supplier');
  const [fromWhId, setFromWhId] = useState(erp.warehouses[0]?.id || '');
  const [toWhId, setToWhId] = useState(erp.warehouses[1]?.id || erp.warehouses[0]?.id || '');
  const [movItemId, setMovItemId] = useState(items[0]?.id || '');
  const [movQty, setMovQty] = useState('4');
  const [movNote, setMovNote] = useState('تحويل تشغيلي بين الفروع');
  const [busy, setBusy] = useState(false);

  // Quick Mobile Stocktake state
  const [stWhId, setStWhId] = useState(erp.warehouses[0]?.id || '');
  const [countedBy, setCountedBy] = useState(erp.employees[2]?.name || 'خالد الدوسري');
  const [countedMap, setCountedMap] = useState<Record<string, number>>({});

  // Manufacturing & Maintenance state
  const [prodBomId, setProdBomId] = useState(erp.bomRecipes[0]?.id || '');
  const [prodQty, setProdQty] = useState('6');
  const [prodWhId, setProdWhId] = useState(erp.warehouses[0]?.id || '');
  const [mntAsset, setMntAsset] = useState(erp.fixedAssets[0]?.name || 'خط التجهيز الرئيسي');
  const [mntType, setMntType] = useState<'preventive' | 'corrective'>('preventive');
  const [mntTech, setMntTech] = useState('فريق الصيانة الهندسية');
  const [mntCost, setMntCost] = useState('480');
  const [mrpCreatedItemId, setMrpCreatedItemId] = useState<string | null>(null);

  const expiringItems = useMemo(
    () =>
      computeExpiringInventoryItems({
        items,
        itemMeta: erp.itemMeta,
        referenceDate: '2026-12-03',
        withinDays: 90,
      }),
    [items, erp.itemMeta]
  );

  const omnichannelRows = useMemo(
    () =>
      computeOmnichannelInventorySummary({
        items,
        warehouseStock: erp.warehouseStock,
        posOrders: erp.posOrders,
        storeConnectors: erp.storeConnectors,
      }),
    [items, erp.warehouseStock, erp.posOrders, erp.storeConnectors]
  );

  const mrpRows = useMemo(
    () =>
      computeMrpDemandForecast({
        items,
        warehouseStock: erp.warehouseStock,
        posOrders: erp.posOrders,
        purchaseOrders: erp.purchaseOrders,
        suppliers: parties,
      }),
    [items, erp.warehouseStock, erp.posOrders, erp.purchaseOrders, parties]
  );

  const getStockQty = (whId: string, itemId: string) =>
    erp.warehouseStock.find((b) => b.warehouseId === whId && b.itemId === itemId)
      ?.qty ?? 0;

  const handleMovementSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await onRecordMovement({
        type: movType,
        fromWarehouseId:
          movType === 'receipt' || (movType === 'return' && returnDirection === 'customer')
            ? undefined
            : fromWhId,
        toWarehouseId:
          movType === 'issue' || (movType === 'return' && returnDirection === 'supplier')
            ? undefined
            : toWhId,
        itemId: movItemId,
        quantity: Number(movQty) || 0,
        note:
          movNote.trim() ||
          (movType === 'return'
            ? returnDirection === 'supplier'
              ? 'إذن مرتجع بضاعة لمورد'
              : 'إذن مرتجع بضاعة من عميل'
            : 'حركة مخزنية معتمدة'),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            إدارة المخزون، المزامنة اللحظية، التصنيع والجرد السريع
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            أذون المستودعات، توحيد الأرصدة مع المتاجر الإلكترونية، التصنيع (BOM) وفحص الجودة، وتخطيط الطلب MRP.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start max-w-full">
          {(
            [
              ['warehouses', 'المستودعات والأرصدة اللحظية'],
              ['tracking', 'المجمعة والتسلسلية والصلاحية'],
              ['stocktake', 'الجرد السريع للجوال'],
              ['manufacturing', 'التصنيع و BOM والجودة والصيانة'],
              ['mrp', 'MRP وتوقعات الطلب AI'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setSubTab(key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
                subTab === key
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            المستودعات والفروع النشطة
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1">
            {erp.warehouses.length} مستودعات
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            إجمالي أذون الحركة المسجلة
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums mt-1">
            {erp.stockMovements.length} إذن
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            أصناف قريبة الانتهاء (≤ 90 يوماً)
          </div>
          <div className="text-2xl font-bold text-amber-700 dark:text-amber-400 tabular-nums mt-1">
            {expiringItems.length} أصناف
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            أوامر الإنتاج وجلسات الجرد
          </div>
          <div className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums mt-1">
            {erp.productionOrders.length} إنتاج · {erp.stocktakes.length} جرد
          </div>
        </div>
      </div>

      {subTab === 'warehouses' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Voucher Form */}
            <form
              onSubmit={handleMovementSubmit}
              className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
            >
              <div className="flex items-center gap-2">
                <ArrowLeftRight className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  إنشاء إذن مخزني (إضافة / صرف / تحويل / مرتجع)
                </h3>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">نوع الإذن</label>
                <select
                  value={movType}
                  onChange={(e) => {
                    const nextType = e.target.value as 'transfer' | 'receipt' | 'issue' | 'return';
                    setMovType(nextType);
                    if (nextType === 'return') {
                      setMovNote('إذن مرتجع بضاعة لمورد');
                    } else if (nextType === 'receipt') {
                      setMovNote('إذن إضافة وتوريد للمستودع');
                    } else if (nextType === 'issue') {
                      setMovNote('إذن صرف تشغيلي من المستودع');
                    } else {
                      setMovNote('تحويل تشغيلي بين الفروع');
                    }
                  }}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  <option value="transfer">تحويل بين مستودعين</option>
                  <option value="receipt">إذن إضافة (توريد لمستودع)</option>
                  <option value="issue">إذن صرف (إخراج من مستودع)</option>
                  <option value="return">إذن مرتجع مخزني (مورد / عميل)</option>
                </select>
              </div>
              {movType === 'return' && (
                <div>
                  <label className="block text-xs text-slate-500 mb-1">اتجاه المرتجع</label>
                  <select
                    value={returnDirection}
                    onChange={(e) => {
                      const dir = e.target.value as 'supplier' | 'customer';
                      setReturnDirection(dir);
                      setMovNote(
                        dir === 'supplier'
                          ? 'إذن مرتجع بضاعة لمورد'
                          : 'إذن مرتجع بضاعة من عميل'
                      );
                    }}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    <option value="supplier">مرتجع لمورد (إخراج من المستودع)</option>
                    <option value="customer">مرتجع من عميل (إعادة للمستودع)</option>
                  </select>
                </div>
              )}
              {movType !== 'receipt' &&
                !(movType === 'return' && returnDirection === 'customer') && (
                <div>
                  <label className="block text-xs text-slate-500 mb-1">من مستودع</label>
                  <select
                    value={fromWhId}
                    onChange={(e) => setFromWhId(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    {erp.warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {movType !== 'issue' &&
                !(movType === 'return' && returnDirection === 'supplier') && (
                <div>
                  <label className="block text-xs text-slate-500 mb-1">إلى مستودع</label>
                  <select
                    value={toWhId}
                    onChange={(e) => setToWhId(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    {erp.warehouses.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className="block text-xs text-slate-500 mb-1">الصنف</label>
                  <select
                    value={movItemId}
                    onChange={(e) => setMovItemId(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    {items.map((it) => (
                      <option key={it.id} value={it.id}>
                        {it.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-500 mb-1">الكمية</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={movQty}
                    onChange={(e) => setMovQty(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">ملاحظة الإذن</label>
                <input
                  type="text"
                  value={movNote}
                  onChange={(e) => setMovNote(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
              >
                اعتماد وترحيل الحركة المخزنية
              </button>
            </form>

            {/* Warehouse Matrix + History */}
            <div className="lg:col-span-8 space-y-4">
              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
                  <Warehouse className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    مصفوفة أرصدة الأصناف عبر المستودعات
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[560px] text-right text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-500">
                        <th className="py-2.5 px-3">الصنف</th>
                        {erp.warehouses.map((w) => (
                          <th key={w.id} className="py-2.5 px-3">
                            {w.name}
                          </th>
                        ))}
                        <th className="py-2.5 px-3">الإجمالي</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {items.map((it) => {
                        const total = erp.warehouses.reduce(
                          (s, w) => s + getStockQty(w.id, it.id),
                          0
                        );
                        return (
                          <tr key={it.id}>
                            <td className="py-2.5 px-3 font-semibold">
                              {it.name}
                              <span className="block text-[11px] font-mono text-slate-500 font-normal">
                                {it.sku}
                              </span>
                            </td>
                            {erp.warehouses.map((w) => (
                              <td key={w.id} className="py-2.5 px-3 font-mono tabular-nums">
                                {getStockQty(w.id, it.id)} {it.unit}
                              </td>
                            ))}
                            <td className="py-2.5 px-3 font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                              {total} {it.unit}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2">
                <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  آخر أذون الحركة المخزنية ({erp.stockMovements.length})
                </h4>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {erp.stockMovements.slice(0, 6).map((m) => {
                    const typeMeta =
                      m.type === 'receipt'
                        ? { label: 'إضافة', cls: 'text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800' }
                        : m.type === 'issue'
                        ? { label: 'صرف', cls: 'text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800' }
                        : m.type === 'return'
                        ? { label: 'مرتجع', cls: 'text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800' }
                        : m.type === 'adjustment'
                        ? { label: 'تسوية', cls: 'text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700' }
                        : { label: 'تحويل', cls: 'text-blue-700 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/50 border-blue-200 dark:border-blue-800' };
                    return (
                      <div key={m.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`px-1.5 py-0.5 text-[10px] font-semibold rounded border ${typeMeta.cls}`}>
                            {typeMeta.label}
                          </span>
                          <span className="font-mono font-semibold">{m.voucherNumber}</span>
                          <span className="text-slate-400">·</span>
                          <span>{m.itemName}</span>
                          <span className="text-slate-400">·</span>
                          <span className="text-slate-500">{m.note}</span>
                        </div>
                        <span className="font-mono font-bold tabular-nums whitespace-nowrap">
                          {m.quantity} وحدة ({formatSar(m.totalCostSar)})
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          </div>

          {/* Real-time Omnichannel Inventory Sync */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <RefreshCw className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  المزامنة اللحظية للمخزون بين الفروع والمتاجر الإلكترونية (Omnichannel)
                </h3>
              </div>
              <span className="text-xs text-slate-500">
                منع البيع المزدوج عبر قنوات سلة وزد ونقاط البيع
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] text-right text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-500">
                    <th className="py-2.5 px-3">الصنف</th>
                    <th className="py-2.5 px-3">الرصيد الفعلي</th>
                    <th className="py-2.5 px-3">محجوز أونلاين / POS</th>
                    <th className="py-2.5 px-3">المتاح الفعلي للبيع</th>
                    <th className="py-2.5 px-3">حالة الربط اللحظي</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {omnichannelRows.map((row) => (
                    <tr key={row.itemId}>
                      <td className="py-2.5 px-3 font-semibold">
                        {row.name}
                        <span className="block text-[11px] font-mono text-slate-500 font-normal">
                          {row.sku}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums">{row.physicalQty}</td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-amber-700 dark:text-amber-400">
                        {row.reservedOnlineQty}
                      </td>
                      <td className="py-2.5 px-3 font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                        {row.availableToSellQty}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                        {row.syncStatusLabel}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {subTab === 'tracking' && (
        <div className="space-y-4">
          {expiringItems.length > 0 && (
            <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-amber-900 dark:text-amber-300">
                <AlertTriangle className="w-4 h-4" />
                <span>تنبيهات تواريخ الصلاحية القريبة</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                {expiringItems.map((ex) => (
                  <div
                    key={ex.itemId}
                    className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800 flex items-center justify-between"
                  >
                    <span>
                      {ex.name} · تشغيلة {ex.batchNumber || '—'}
                    </span>
                    <span className="font-mono font-bold text-amber-700 dark:text-amber-400">
                      {ex.expiryDate} ({ex.daysLeft} يوم)
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
              <Boxes className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                المنتجات المجمعة (Bundles)، الأرقام التسلسلية (Serials)، والباركود
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] text-right text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-500">
                    <th className="py-2.5 px-3">الصنف والباركود</th>
                    <th className="py-2.5 px-3">حزمة مجمعة (Bundle)</th>
                    <th className="py-2.5 px-3">الأرقام التسلسلية</th>
                    <th className="py-2.5 px-3">التشغيلة والصلاحية</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {items.map((it) => {
                    const meta = erp.itemMeta.find((m) => m.itemId === it.id);
                    return (
                      <tr key={it.id}>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold">{it.name}</div>
                          <div className="text-[11px] font-mono text-slate-500">
                            Barcode: {meta?.barcode || '—'}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                          {meta?.isBundle && meta.bundleComponents?.length
                            ? meta.bundleComponents
                                .map((c) => `${c.itemName} (×${c.qty})`)
                                .join(' + ')
                            : 'صنف مفرد'}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-400">
                          {meta?.serialNumbers?.join(' · ') || 'غير مفعل'}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px]">
                          {meta?.batchNumber || '—'} · انتهاء {meta?.expiryDate || '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {subTab === 'stocktake' && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                وضع الجرد السريع عبر الجوال (تحديث فوري للفروقات)
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={stWhId}
                onChange={(e) => {
                  setStWhId(e.target.value);
                  setCountedMap({});
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                {erp.warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={countedBy}
                onChange={(e) => setCountedBy(e.target.value)}
                placeholder="اسم الجارد"
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {items.map((it) => {
              const sysQty = getStockQty(stWhId, it.id);
              const val = countedMap[it.id] ?? sysQty;
              const diff = val - sysQty;
              return (
                <div
                  key={it.id}
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/40 flex items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {it.name}
                    </div>
                    <div className="text-slate-500 mt-0.5 tabular-nums">
                      رصيد النظام: {sysQty} · الفرق:{' '}
                      <span
                        className={
                          diff === 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400 font-bold'
                        }
                      >
                        {diff > 0 ? `+${diff}` : diff}
                      </span>
                    </div>
                  </div>
                  <input
                    type="number"
                    min="0"
                    value={val}
                    onChange={(e) =>
                      setCountedMap((prev) => ({
                        ...prev,
                        [it.id]: Math.max(0, Number(e.target.value) || 0),
                      }))
                    }
                    className="w-20 px-2.5 py-2 text-center font-mono font-bold rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                  />
                </div>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() =>
              void onRunStocktake({
                warehouseId: stWhId,
                countedBy,
                countedMap,
              })
            }
            className="px-4 py-2.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg inline-flex items-center gap-2"
          >
            <PackageCheck className="w-4 h-4" />
            <span>اعتماد تسوية الجرد وتحديث أرصدة المستودع</span>
          </button>
        </section>
      )}

      {subTab === 'manufacturing' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Production Order + BOM */}
          <div className="lg:col-span-7 space-y-4">
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Factory className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                <h3 className="text-sm font-semibold">
                  أوامر الإنتاج، قوائم المواد (BOM)، وفحص الجودة (QC)
                </h3>
              </div>

              {onManageProduction && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await onManageProduction({
                      action: 'create',
                      bomId: prodBomId,
                      plannedQty: Number(prodQty) || 1,
                      warehouseId: prodWhId,
                    });
                  }}
                  className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700"
                >
                  <select
                    value={prodBomId}
                    onChange={(e) => setProdBomId(e.target.value)}
                    className="sm:col-span-2 px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    {erp.bomRecipes.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.finishedItemName}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min="1"
                    value={prodQty}
                    onChange={(e) => setProdQty(e.target.value)}
                    className="px-2.5 py-2 font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  <button
                    type="submit"
                    className="px-3 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                  >
                    إنشاء أمر إنتاج
                  </button>
                </form>
              )}

              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {erp.productionOrders.map((po) => (
                  <div
                    key={po.id}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        <span className="font-mono text-emerald-700 dark:text-emerald-400">
                          {po.orderNumber}
                        </span>{' '}
                        · {po.finishedItemName} (×{po.plannedQty})
                      </div>
                      <div className="text-slate-500 mt-0.5">
                        الحالة:{' '}
                        {po.status === 'completed'
                          ? 'مكتمل ومعتمد مخزنياً'
                          : po.qcStatus === 'rework'
                          ? 'إعادة ضبط الجودة'
                          : 'بانتظار فحص الجودة'}
                        {po.qcNotes ? ` · ${po.qcNotes}` : ''}
                      </div>
                    </div>
                    {po.status !== 'completed' && onManageProduction ? (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            void onManageProduction({
                              action: 'complete_qc',
                              orderId: po.id,
                              qcPassed: true,
                            })
                          }
                          className="px-2.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                        >
                          اعتماد الجودة والإدخال للمستودع
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void onManageProduction({
                              action: 'complete_qc',
                              orderId: po.id,
                              qcPassed: false,
                            })
                          }
                          className="px-2.5 py-1.5 text-xs font-medium text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-lg"
                        >
                          إعادة ضبط
                        </button>
                      </div>
                    ) : (
                      <span className="text-emerald-700 dark:text-emerald-400 font-semibold inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>معتمد</span>
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </section>

            {/* BOM Recipes */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2">
              <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                قوائم المواد المعيارية (BOM Recipes)
              </h4>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {erp.bomRecipes.map((b) => (
                  <div key={b.id} className="py-2 flex items-center justify-between gap-2">
                    <span className="font-semibold">{b.finishedItemName}</span>
                    <span className="text-slate-500">
                      المكونات:{' '}
                      {b.components.map((c) => `${c.itemName} (×${c.qtyPerBatch})`).join(' + ')}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Maintenance Tasks */}
          <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Wrench className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <h3 className="text-sm font-semibold">جدول الصيانة الوقائية والعلاجية</h3>
            </div>
            {onManageMaintenance && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await onManageMaintenance({
                    action: 'add',
                    assetName: mntAsset,
                    taskType: mntType,
                    technician: mntTech,
                    costSar: Number(mntCost) || 350,
                  });
                }}
                className="space-y-2 text-xs"
              >
                <input
                  type="text"
                  required
                  value={mntAsset}
                  onChange={(e) => setMntAsset(e.target.value)}
                  placeholder="اسم الأصل أو خط الإنتاج"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={mntType}
                    onChange={(e) => setMntType(e.target.value as 'preventive' | 'corrective')}
                    className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    <option value="preventive">صيانة وقائية</option>
                    <option value="corrective">صيانة تصحيحية</option>
                  </select>
                  <input
                    type="number"
                    min="0"
                    value={mntCost}
                    onChange={(e) => setMntCost(e.target.value)}
                    placeholder="التكلفة ر.س"
                    className="px-2.5 py-2 font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                >
                  جدولة مهمة صيانة
                </button>
              </form>
            )}

            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {erp.maintenanceTasks.map((t) => (
                <div key={t.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold">{t.assetName}</div>
                    <div className="text-slate-500">
                      {t.taskType === 'preventive' ? 'وقائية' : 'علاجية'} · {t.scheduledDate} ·{' '}
                      {formatSar(t.costSar)}
                    </div>
                  </div>
                  {t.status === 'scheduled' && onManageMaintenance ? (
                    <button
                      type="button"
                      onClick={() =>
                        void onManageMaintenance({ action: 'complete', taskId: t.id })
                      }
                      className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-medium"
                    >
                      إتمام الصيانة
                    </button>
                  ) : (
                    <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                      مكتملة
                    </span>
                  )}
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {subTab === 'mrp' && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                تخطيط احتياجات المواد (MRP) وتوقعات الطلب بالذكاء الاصطناعي لـ 30 يوماً
              </h3>
            </div>
            {mrpCreatedItemId && (
              <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                تم إنشاء أمر شراء MRP تلقائياً وإرساله للمورد ✓
              </span>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px] text-right text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-500">
                  <th className="py-2.5 px-3">الصنف</th>
                  <th className="py-2.5 px-3">المتاح حالياً</th>
                  <th className="py-2.5 px-3">الطلب المتوقع (30 يوم)</th>
                  <th className="py-2.5 px-3">أيام التغطية</th>
                  <th className="py-2.5 px-3">الأولوية</th>
                  <th className="py-2.5 px-3">كمية التوريد المقترحة</th>
                  <th className="py-2.5 px-3">إجراء MRP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {mrpRows.map((row) => {
                  const unitCost =
                    items.find((i) => i.id === row.itemId)?.lastPurchaseCost || 50;
                  return (
                    <tr key={row.itemId}>
                      <td className="py-2.5 px-3 font-semibold">
                        {row.name}
                        <span className="block text-[11px] text-slate-500 font-normal">
                          المورد المفضل: {row.preferredSupplierName}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums">
                        {row.currentAvailableQty}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums">
                        {row.projected30DayDemandQty}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums">
                        {row.daysUntilStockout} يوم
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`font-semibold ${
                            row.priority === 'critical'
                              ? 'text-red-700 dark:text-red-400'
                              : row.priority === 'reorder'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {row.priority === 'critical'
                            ? 'حرج (نفاذ وشيك)'
                            : row.priority === 'reorder'
                            ? 'إعادة طلب موصى بها'
                            : 'مخزون آمن'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono font-bold tabular-nums">
                        {row.suggestedOrderQty} وحدة ({formatSar(row.estimatedCostSar)})
                      </td>
                      <td className="py-2.5 px-3">
                        {row.suggestedOrderQty > 0 && onCreateMrpPo ? (
                          <button
                            type="button"
                            onClick={async () => {
                              await onCreateMrpPo({
                                supplierId: row.preferredSupplierId,
                                supplierName: row.preferredSupplierName,
                                itemId: row.itemId,
                                description: row.name,
                                qty: row.suggestedOrderQty,
                                unitCostSar: unitCost,
                              });
                              setMrpCreatedItemId(row.itemId);
                            }}
                            className="px-2.5 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <ShoppingCart className="w-3.5 h-3.5" />
                            <span>إنشاء أمر شراء MRP</span>
                          </button>
                        ) : (
                          <span className="text-slate-400">مكتفي</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
