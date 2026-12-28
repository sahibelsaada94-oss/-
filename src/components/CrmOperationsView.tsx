import React, { useState } from 'react';
import {
  Award,
  Building2,
  CalendarDays,
  Car,
  Clock4,
  ExternalLink,
  Factory,
  Gift,
  HardHat,
  Megaphone,
  Wrench,
  X,
} from 'lucide-react';
import type { CrmCustomerProfile, OrgErpState } from '../types/erp';
import { formatSar } from '../utils/formatters';

interface CrmOperationsViewProps {
  erp: OrgErpState;
  onAdjustLoyalty: (payload: {
    customerId: string;
    actionType: 'earn' | 'redeem' | 'wallet_topup';
    amountOrPoints: number;
    note?: string;
  }) => Promise<void>;
  onAddWorkOrder: (payload: {
    title: string;
    customerName: string;
    assignedTo: string;
    estimatedSar: number;
  }) => Promise<void>;
  onCycleWorkOrder: (id: string) => Promise<void>;
  onAddBooking: (payload: {
    customerName: string;
    serviceName: string;
    date: string;
    timeSlot: string;
    feeSar: number;
  }) => Promise<void>;
  onCompleteBooking: (id: string) => Promise<void>;
  onAddTimeLog: (payload: {
    projectName: string;
    staffName: string;
    hours: number;
    hourlyRateSar: number;
    costCenterId?: string;
  }) => Promise<void>;
  onToggleRentalPayment: (unitId: string) => Promise<void>;
  onAddRentalUnit: (payload: {
    unitCode: string;
    propertyName: string;
    tenantName: string;
    monthlyRentSar: number;
  }) => Promise<void>;
  onManageCampaign?: (payload: {
    action: 'add' | 'toggle';
    campaignId?: string;
    title?: string;
    channel?: 'whatsapp' | 'storefront' | 'email_sms';
    promoCode?: string;
    discountPct?: number;
    targetSegment?: 'all' | 'vip' | 'inactive';
  }) => Promise<void>;
  onManageContracting?: (payload: {
    action: 'add' | 'advance_status';
    claimId?: string;
    projectName?: string;
    clientName?: string;
    contractValueSar?: number;
    completionPct?: number;
    claimAmountSar?: number;
    retentionPct?: number;
  }) => Promise<void>;
  onManageFleet?: (payload: {
    action: 'add' | 'rent' | 'return';
    vehicleId?: string;
    plateNumber?: string;
    vehicleModel?: string;
    dailyRateSar?: number;
    renterName?: string;
  }) => Promise<void>;
  onManageFactory?: (payload: {
    action: 'toggle' | 'log_output';
    lineId: string;
    units?: number;
  }) => Promise<void>;
}

export function CrmOperationsView({
  erp,
  onAdjustLoyalty,
  onAddWorkOrder,
  onCycleWorkOrder,
  onAddBooking,
  onCompleteBooking,
  onAddTimeLog,
  onToggleRentalPayment,
  onAddRentalUnit,
  onManageCampaign,
  onManageContracting,
  onManageFleet,
  onManageFactory,
}: CrmOperationsViewProps) {
  const [subTab, setSubTab] = useState<
    'crm_loyalty' | 'marketing' | 'work_orders' | 'bookings' | 'time_rentals' | 'sectors'
  >('crm_loyalty');

  const [selectedCustId, setSelectedCustId] = useState(
    erp.crmCustomers[0]?.id || ''
  );
  const [loyaltyAction, setLoyaltyAction] = useState<
    'earn' | 'redeem' | 'wallet_topup'
  >('earn');
  const [loyaltyVal, setLoyaltyVal] = useState('250');
  const [portalCustomer, setPortalCustomer] = useState<CrmCustomerProfile | null>(
    null
  );

  // Work order
  const [woTitle, setWoTitle] = useState('');
  const [woCust, setWoCust] = useState(erp.crmCustomers[0]?.name || '');
  const [woEst, setWoEst] = useState('850');

  // Booking
  const [bkCust, setBkCust] = useState(erp.crmCustomers[0]?.name || '');
  const [bkService, setBkService] = useState('استشارة تشغيلية وتوريد');
  const [bkDate, setBkDate] = useState('2026-12-08');
  const [bkTime, setBkTime] = useState('01:00 م');

  // Project Time Log
  const [ptProject, setPtProject] = useState('تجهيز نقطة بيع الفرع الجديد');
  const [ptHours, setPtHours] = useState('4');
  const [ptRate, setPtRate] = useState('160');

  // Rental Unit
  const [unitCode, setUnitCode] = useState('');
  const [propName] = useState('مجمع الأعمال التجاري');
  const [tenantName, setTenantName] = useState('');
  const [rentSar, setRentSar] = useState('4800');

  // Marketing campaign
  const [campTitle, setCampTitle] = useState('');
  const [campChannel, setCampChannel] = useState<'whatsapp' | 'storefront' | 'email_sms'>('whatsapp');
  const [campPromo, setCampPromo] = useState('WINTER15');
  const [campDisc, setCampDisc] = useState('8');

  // Contracting Claim
  const [claimProj, setClaimProj] = useState('');
  const [claimAmt, setClaimAmt] = useState('30000');
  const [claimPct, setClaimPct] = useState('50');

  // Fleet Vehicle
  const [vehPlate, setVehPlate] = useState('');
  const [vehModel, setVehModel] = useState('');
  const [vehRate, setVehRate] = useState('210');

  const activeCustomer =
    erp.crmCustomers.find((c) => c.id === selectedCustId) || erp.crmCustomers[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
            إدارة علاقات العملاء (CRM)، التسويق، والتشغيل القطاعي
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            ملفات العملاء وبوابة العميل والولاء، الحملات التسويقية والمتجر، أوامر الشغل، المقاولات والمستخلصات، الأسطول، والمصانع.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start max-w-full">
          {(
            [
              ['crm_loyalty', 'العملاء وبوابة الولاء'],
              ['marketing', 'التسويق وبناء المتجر'],
              ['work_orders', 'أوامر الشغل'],
              ['bookings', 'الحجوزات والمواعيد'],
              ['time_rentals', 'وقت المشاريع والإيجارات'],
              ['sectors', 'القطاعات (مقاولات / أسطول / مصانع)'],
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

      {subTab === 'crm_loyalty' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Customer Directory & Subscriptions */}
          <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Award className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                <h3 className="text-sm font-semibold">
                  ملفات العملاء، العضويات، وبوابة العميل ({erp.crmCustomers.length})
                </h3>
              </div>
              {activeCustomer && (
                <button
                  type="button"
                  onClick={() => setPortalCustomer(activeCustomer)}
                  className="px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg inline-flex items-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>معاينة بوابة العميل</span>
                </button>
              )}
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {erp.crmCustomers.map((cust) => (
                <button
                  key={cust.id}
                  type="button"
                  onClick={() => setSelectedCustId(cust.id)}
                  className={`w-full text-right p-4 flex flex-wrap items-center justify-between gap-3 transition-colors ${
                    activeCustomer?.id === cust.id
                      ? 'bg-emerald-50/70 dark:bg-emerald-950/30'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div>
                    <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {cust.name}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      فئة {cust.tier.toUpperCase()} · {cust.subscriptionPlan || 'بدون اشتراك'} (
                      {cust.subscriptionStatus === 'active' ? 'نشط' : 'متوقف'})
                    </div>
                  </div>
                  <div className="text-left font-mono text-xs tabular-nums">
                    <div className="font-bold text-emerald-700 dark:text-emerald-400">
                      {cust.loyaltyPoints.toLocaleString('en-US')} نقطة
                    </div>
                    <div className="text-slate-600 dark:text-slate-300">
                      رصيد المحفظة: {formatSar(cust.walletBalanceSar)}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </section>

          {/* Loyalty Action Panel */}
          <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Gift className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <h3 className="text-sm font-semibold">
                إدارة نقاط الولاء ورصيد المحفظة
              </h3>
            </div>
            {activeCustomer && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await onAdjustLoyalty({
                    customerId: activeCustomer.id,
                    actionType: loyaltyAction,
                    amountOrPoints: Number(loyaltyVal) || 0,
                  });
                }}
                className="space-y-3 text-xs"
              >
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 flex justify-between">
                  <span className="font-semibold">{activeCustomer.name}</span>
                  <span className="font-mono text-emerald-700 dark:text-emerald-400 font-bold">
                    {activeCustomer.loyaltyPoints} نقطة · {formatSar(activeCustomer.walletBalanceSar)}
                  </span>
                </div>
                <select
                  value={loyaltyAction}
                  onChange={(e) =>
                    setLoyaltyAction(e.target.value as 'earn' | 'redeem' | 'wallet_topup')
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  <option value="earn">منح نقاط ولاء عن مشتريات (1 نقطة/ريال)</option>
                  <option value="redeem">استبدال نقاط برصيد محفظة (20 نقطة = 1 ر.س)</option>
                  <option value="wallet_topup">شحن رصيد المحفظة مباشرة (ر.س)</option>
                </select>
                <input
                  type="number"
                  min="1"
                  required
                  value={loyaltyVal}
                  onChange={(e) => setLoyaltyVal(e.target.value)}
                  className="w-full px-3 py-2 font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
                <button
                  type="submit"
                  className="w-full py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                >
                  تنفيذ وتحديث رصيد العميل
                </button>
              </form>
            )}

            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {erp.loyaltyTransactions.slice(0, 5).map((tx) => (
                <div key={tx.id} className="py-2 flex items-center justify-between">
                  <span>
                    {tx.customerName} · {tx.note}
                  </span>
                  <span className="font-mono font-bold tabular-nums">
                    {tx.pointsDelta >= 0 ? `+${tx.pointsDelta}` : tx.pointsDelta} نقطة
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {subTab === 'marketing' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {onManageCampaign && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await onManageCampaign({
                  action: 'add',
                  title: campTitle,
                  channel: campChannel,
                  promoCode: campPromo,
                  discountPct: Number(campDisc) || 5,
                });
                setCampTitle('');
              }}
              className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs"
            >
              <div className="flex items-center gap-2">
                <Megaphone className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                <h3 className="text-sm font-semibold">إطلاق حملة تسويقية / متجر إلكتروني</h3>
              </div>
              <input
                type="text"
                required
                placeholder="عنوان الحملة الترويجية..."
                value={campTitle}
                onChange={(e) => setCampTitle(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={campChannel}
                  onChange={(e) => setCampChannel(e.target.value as 'whatsapp' | 'storefront' | 'email_sms')}
                  className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  <option value="whatsapp">حملة واتساب</option>
                  <option value="storefront">صفحة المتجر Storefront</option>
                  <option value="email_sms">بريد ورسائل SMS</option>
                </select>
                <input
                  type="text"
                  value={campPromo}
                  onChange={(e) => setCampPromo(e.target.value)}
                  placeholder="كود الخصم"
                  className="px-2.5 py-2 font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
              </div>
              <input
                type="number"
                min="1"
                max="25"
                value={campDisc}
                onChange={(e) => setCampDisc(e.target.value)}
                placeholder="نسبة الخصم %"
                className="w-full px-3 py-2 font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
              <button
                type="submit"
                className="w-full py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
              >
                إطلاق الحملة الآن
              </button>
            </form>
          )}

          <section className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold">
              الحملات التسويقية وأداء المبيعات ({erp.marketingCampaigns.length})
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {erp.marketingCampaigns.map((camp) => (
                <div key={camp.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      {camp.title}
                    </div>
                    <div className="text-slate-500 mt-0.5">
                      الكود <span className="font-mono font-semibold">{camp.promoCode}</span> ({camp.discountPct}% خصم) · {camp.sentCount} وصول · {camp.conversionsCount} طلبات
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {formatSar(camp.revenueSar)}
                    </span>
                    {onManageCampaign && (
                      <button
                        type="button"
                        onClick={() =>
                          void onManageCampaign({ action: 'toggle', campaignId: camp.id })
                        }
                        className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-medium"
                      >
                        {camp.status === 'active' ? 'نشطة (إيقاف)' : 'مكتملة (إعادة تنشيط)'}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {subTab === 'work_orders' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await onAddWorkOrder({
                title: woTitle,
                customerName: woCust,
                assignedTo: erp.employees[0]?.name || 'فريق التشغيل',
                estimatedSar: Number(woEst) || 0,
              });
              setWoTitle('');
            }}
            className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs"
          >
            <div className="flex items-center gap-2">
              <Wrench className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <h3 className="text-sm font-semibold">إنشاء أمر شغل جديد</h3>
            </div>
            <input
              type="text"
              required
              placeholder="وصف أمر الشغل (صيانة / تركيب / تجهيز)"
              value={woTitle}
              onChange={(e) => setWoTitle(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
            <input
              type="text"
              required
              placeholder="اسم العميل"
              value={woCust}
              onChange={(e) => setWoCust(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
            <input
              type="number"
              required
              placeholder="التقدير المالي ر.س"
              value={woEst}
              onChange={(e) => setWoEst(e.target.value)}
              className="w-full px-3 py-2 font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
            <button
              type="submit"
              className="w-full py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
            >
              فتح أمر الشغل
            </button>
          </form>

          <section className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold">أوامر الشغل النشطة ({erp.workOrders.length})</h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {erp.workOrders.map((wo) => (
                <div
                  key={wo.id}
                  className="py-3 flex flex-wrap items-center justify-between gap-3"
                >
                  <div>
                    <div className="font-semibold">
                      <span className="font-mono text-emerald-700 dark:text-emerald-400">
                        {wo.orderNumber}
                      </span>{' '}
                      · {wo.title}
                    </div>
                    <div className="text-slate-500 mt-0.5">
                      العميل: {wo.customerName} · المسؤول: {wo.assignedTo} · الاستحقاق {wo.dueDate}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono font-bold tabular-nums">
                      {formatSar(wo.estimatedSar)}
                    </span>
                    <button
                      type="button"
                      onClick={() => void onCycleWorkOrder(wo.id)}
                      className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-medium"
                    >
                      {wo.status === 'open'
                        ? 'مفتوح (بدء التنفيذ)'
                        : wo.status === 'in_progress'
                        ? 'قيد التنفيذ (إكمال)'
                        : 'مكتمل ✓'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {subTab === 'bookings' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await onAddBooking({
                customerName: bkCust,
                serviceName: bkService,
                date: bkDate,
                timeSlot: bkTime,
                feeSar: 350,
              });
            }}
            className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs"
          >
            <div className="flex items-center gap-2">
              <CalendarDays className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <h3 className="text-sm font-semibold">حجز موعد جديد</h3>
            </div>
            <input
              type="text"
              required
              value={bkCust}
              onChange={(e) => setBkCust(e.target.value)}
              placeholder="اسم العميل"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
            <input
              type="text"
              required
              value={bkService}
              onChange={(e) => setBkService(e.target.value)}
              placeholder="الخدمة المحجوزة"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                value={bkDate}
                onChange={(e) => setBkDate(e.target.value)}
                className="px-2.5 py-2 font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
              <input
                type="text"
                value={bkTime}
                onChange={(e) => setBkTime(e.target.value)}
                className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
            >
              تأكيد الحجز
            </button>
          </form>

          <section className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold">جدول الحجوزات والمواعيد ({erp.bookings.length})</h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {erp.bookings.map((bk) => (
                <div key={bk.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold">
                      {bk.customerName} · {bk.serviceName}
                    </div>
                    <div className="text-slate-500 mt-0.5">
                      {bk.date} الساعة {bk.timeSlot} · {bk.staffName}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono font-bold tabular-nums">
                      {formatSar(bk.feeSar)}
                    </span>
                    <button
                      type="button"
                      onClick={() => void onCompleteBooking(bk.id)}
                      className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    >
                      {bk.status === 'completed' ? 'مكتمل ✓' : 'مؤكد (إتمام)'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {subTab === 'time_rentals' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {/* Project Time Tracking */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Clock4 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <h3 className="text-sm font-semibold">تتبع الوقت للمشاريع والفوترة</h3>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await onAddTimeLog({
                  projectName: ptProject,
                  staffName: erp.employees[1]?.name || 'نورة القحطاني',
                  hours: Number(ptHours) || 1,
                  hourlyRateSar: Number(ptRate) || 150,
                });
              }}
              className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs"
            >
              <input
                type="text"
                required
                value={ptProject}
                onChange={(e) => setPtProject(e.target.value)}
                className="sm:col-span-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
              <input
                type="number"
                step="0.5"
                value={ptHours}
                onChange={(e) => setPtHours(e.target.value)}
                placeholder="الساعات"
                className="px-2.5 py-2 font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
              <button
                type="submit"
                className="px-3 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
              >
                تسجيل ساعات
              </button>
            </form>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {erp.projectTimeLogs.map((log) => (
                <div key={log.id} className="py-2.5 flex justify-between gap-2">
                  <div>
                    <div className="font-semibold">{log.projectName}</div>
                    <div className="text-slate-500">
                      {log.staffName} · {log.hours} ساعة × {log.hourlyRateSar} ر.س
                    </div>
                  </div>
                  <span className="font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatSar(log.billableSar)}
                  </span>
                </div>
              ))}
            </div>
          </section>

          {/* Rentals & Units */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <h3 className="text-sm font-semibold">إدارة الإيجارات والوحدات العقارية</h3>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await onAddRentalUnit({
                  unitCode,
                  propertyName: propName,
                  tenantName,
                  monthlyRentSar: Number(rentSar) || 4000,
                });
                setUnitCode('');
                setTenantName('');
              }}
              className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs"
            >
              <input
                type="text"
                required
                placeholder="UNIT-C02"
                value={unitCode}
                onChange={(e) => setUnitCode(e.target.value)}
                className="px-2.5 py-2 font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
              <input
                type="text"
                placeholder="اسم المستأجر"
                value={tenantName}
                onChange={(e) => setTenantName(e.target.value)}
                className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
              <input
                type="number"
                value={rentSar}
                onChange={(e) => setRentSar(e.target.value)}
                className="px-2.5 py-2 font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
              <button
                type="submit"
                className="px-3 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
              >
                إضافة وحدة
              </button>
            </form>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {erp.rentalUnits.map((unit) => (
                <div key={unit.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold">
                      <span className="font-mono">{unit.unitCode}</span> · {unit.propertyName}
                    </div>
                    <div className="text-slate-500">
                      المستأجر: {unit.tenantName} · الإيجار {formatSar(unit.monthlyRentSar)}/شهر
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void onToggleRentalPayment(unit.id)}
                    className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap ${
                      unit.paymentStatus === 'paid'
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                        : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    {unit.paymentStatus === 'paid' ? 'مسدد ✓' : 'مستحق (تحصيل)'}
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {subTab === 'sectors' && (
        <div className="space-y-6">
          {/* Contracting Progress Claims */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <HardHat className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <h3 className="text-sm font-semibold">
                المقاولات والمستخلصات (مع احتساب 10% ضمان أعمال Retention)
              </h3>
            </div>
            {onManageContracting && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await onManageContracting({
                    action: 'add',
                    projectName: claimProj,
                    claimAmountSar: Number(claimAmt) || 25000,
                    completionPct: Number(claimPct) || 40,
                    retentionPct: 10,
                  });
                  setClaimProj('');
                }}
                className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs"
              >
                <input
                  type="text"
                  required
                  placeholder="اسم مشروع المقاولات..."
                  value={claimProj}
                  onChange={(e) => setClaimProj(e.target.value)}
                  className="sm:col-span-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
                <input
                  type="number"
                  value={claimAmt}
                  onChange={(e) => setClaimAmt(e.target.value)}
                  placeholder="قيمة المستخلص ر.س"
                  className="px-2.5 py-2 font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                />
                <button
                  type="submit"
                  className="px-3 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                >
                  إصدار مستخلص جديد
                </button>
              </form>
            )}
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {erp.contractingClaims.map((cl) => (
                <div key={cl.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold">
                      <span className="font-mono text-emerald-700 dark:text-emerald-400">
                        {cl.claimNumber}
                      </span>{' '}
                      · {cl.projectName} ({cl.completionPct}% إنجاز)
                    </div>
                    <div className="text-slate-500 mt-0.5 tabular-nums">
                      الإجمالي: {formatSar(cl.claimAmountSar)} · محجوز ضمان 10%: ({formatSar(cl.retentionSar)}) · الصافي المستحق:{' '}
                      <strong className="text-slate-800 dark:text-slate-200">
                        {formatSar(cl.netPayableSar)}
                      </strong>
                    </div>
                  </div>
                  {onManageContracting && (
                    <button
                      type="button"
                      onClick={() =>
                        void onManageContracting({ action: 'advance_status', claimId: cl.id })
                      }
                      className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-medium"
                    >
                      {cl.status === 'submitted'
                        ? 'مرفوع (اعتماد الاستشاري)'
                        : cl.status === 'certified'
                        ? 'معتمد (تسجيل الصرف)'
                        : 'مصروف ✓'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            {/* Fleet / Car Rental */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Car className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                <h3 className="text-sm font-semibold">تأجير السيارات وإدارة الأسطول</h3>
              </div>
              {onManageFleet && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await onManageFleet({
                      action: 'add',
                      plateNumber: vehPlate,
                      vehicleModel: vehModel,
                      dailyRateSar: Number(vehRate) || 200,
                    });
                    setVehPlate('');
                    setVehModel('');
                  }}
                  className="grid grid-cols-3 gap-2 text-xs"
                >
                  <input
                    type="text"
                    required
                    placeholder="رقم اللوحة"
                    value={vehPlate}
                    onChange={(e) => setVehPlate(e.target.value)}
                    className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                  <input
                    type="text"
                    required
                    placeholder="الموديل"
                    value={vehModel}
                    onChange={(e) => setVehModel(e.target.value)}
                    className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
                  />
                  <button
                    type="submit"
                    className="px-2.5 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                  >
                    إضافة مركبة
                  </button>
                </form>
              )}
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {erp.fleetVehicles.map((v) => (
                  <div key={v.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold">
                        {v.vehicleModel} · <span className="font-mono">{v.plateNumber}</span>
                      </div>
                      <div className="text-slate-500">
                        {formatSar(v.dailyRateSar)}/يوم · عداد {v.odometerKm.toLocaleString('en-US')} كم
                        {v.currentRenterName ? ` · المستأجر: ${v.currentRenterName}` : ''}
                      </div>
                    </div>
                    {onManageFleet && (
                      <button
                        type="button"
                        onClick={() =>
                          void onManageFleet({
                            action: v.status === 'rented' ? 'return' : 'rent',
                            vehicleId: v.id,
                          })
                        }
                        className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-medium whitespace-nowrap"
                      >
                        {v.status === 'rented' ? 'تسجيل عودة' : 'تأجير الآن'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>

            {/* Factory Production Lines */}
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Factory className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                <h3 className="text-sm font-semibold">خطوط الإنتاج والمصانع (كفاءة التشغيل OEE)</h3>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {erp.factoryLines.map((line) => (
                  <div key={line.id} className="py-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold">
                          <span className="font-mono text-emerald-700 dark:text-emerald-400">
                            {line.lineCode}
                          </span>{' '}
                          · {line.lineName}
                        </div>
                        <div className="text-slate-500">
                          المنتج: {line.productFocus} · الإنتاج {line.actualOutputUnits} / {line.shiftCapacityUnits} وحدة · OEE:{' '}
                          <strong className="font-mono">{line.oeePct}%</strong>
                        </div>
                      </div>
                      {onManageFactory && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              void onManageFactory({
                                action: 'log_output',
                                lineId: line.id,
                                units: 25,
                              })
                            }
                            className="px-2.5 py-1 text-white bg-emerald-700 hover:bg-emerald-800 rounded-md font-medium whitespace-nowrap"
                          >
                            +25 وحدة
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void onManageFactory({ action: 'toggle', lineId: line.id })
                            }
                            className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                          >
                            {line.status === 'running' ? 'إيقاف' : 'تشغيل'}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* Client Portal Preview Modal */}
      {portalCustomer && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="بوابة العميل الذاتية"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  بوابة العميل الذاتية — {portalCustomer.name}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  عضوية {portalCustomer.tier.toUpperCase()} · اشتراك {portalCustomer.subscriptionPlan || 'قياسي'}
                </p>
              </div>
              <button
                type="button"
                aria-label="إغلاق"
                onClick={() => setPortalCustomer(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3 text-center text-xs">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                <div className="text-slate-500">نقاط الولاء</div>
                <div className="text-lg font-bold font-mono text-emerald-700 dark:text-emerald-400 mt-1">
                  {portalCustomer.loyaltyPoints}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                <div className="text-slate-500">رصيد المحفظة</div>
                <div className="text-lg font-bold font-mono mt-1">
                  {formatSar(portalCustomer.walletBalanceSar)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                <div className="text-slate-500">إجمالي المشتريات</div>
                <div className="text-lg font-bold font-mono mt-1">
                  {formatSar(portalCustomer.totalSpentSar)}
                </div>
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <div className="font-semibold text-slate-700 dark:text-slate-300">
                سجل حركات العميل في البوابة:
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-40 overflow-y-auto">
                {erp.loyaltyTransactions
                  .filter((tx) => tx.customerId === portalCustomer.id)
                  .slice(0, 5)
                  .map((tx) => (
                    <div key={tx.id} className="py-2 flex justify-between">
                      <span>{tx.note}</span>
                      <span className="font-mono font-bold">
                        {tx.pointsDelta >= 0 ? `+${tx.pointsDelta}` : tx.pointsDelta} نقطة
                      </span>
                    </div>
                  ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
