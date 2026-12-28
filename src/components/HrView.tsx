import React, { useState } from 'react';
import {
  BadgeCheck,
  Check,
  Clock,
  Fingerprint,
  MapPin,
  Users,
  Wallet,
  Wifi,
  X,
} from 'lucide-react';
import type { AttendanceMethod, HrRequest, OrgErpState } from '../types/erp';
import { formatSar } from '../utils/formatters';

interface HrViewProps {
  erp: OrgErpState;
  onRecordAttendance: (payload: {
    employeeId: string;
    action: 'check_in' | 'check_out';
    method: AttendanceMethod;
    overtimeHours?: number;
  }) => Promise<void>;
  onRunPayroll: (payload: { monthKey: string; monthLabelAr: string }) => Promise<void>;
  onCreateRequest: (payload: {
    employeeId: string;
    type: HrRequest['type'];
    title: string;
    amountSar?: number;
    daysCount?: number;
    details: string;
  }) => Promise<void>;
  onDecideRequest: (
    reqId: string,
    decision: 'approved' | 'rejected'
  ) => Promise<void>;
}

export function HrView({
  erp,
  onRecordAttendance,
  onRunPayroll,
  onCreateRequest,
  onDecideRequest,
}: HrViewProps) {
  const [subTab, setSubTab] = useState<'ess' | 'payroll' | 'requests'>('ess');
  const [selectedEmpId, setSelectedEmpId] = useState(erp.employees[0]?.id || '');
  const [method, setMethod] = useState<AttendanceMethod>('gps');
  const [overtimeHours, setOvertimeHours] = useState('1.5');
  const [busy, setBusy] = useState(false);

  // Payroll
  const [monthKey, setMonthKey] = useState('2026-12');
  const [monthLabelAr, setMonthLabelAr] = useState('ديسمبر 2026');

  // New HR Request
  const [reqType, setReqType] = useState<HrRequest['type']>('leave');
  const [reqTitle, setReqTitle] = useState('طلب إجازة اعتيادية');
  const [reqVal, setReqVal] = useState('3');
  const [reqDetails, setReqDetails] = useState('طلب مقدم عبر بوابة الخدمة الذاتية للموظف');

  const handleEssCheck = async (action: 'check_in' | 'check_out') => {
    if (!selectedEmpId) return;
    setBusy(true);
    try {
      await onRecordAttendance({
        employeeId: selectedEmpId,
        action,
        method,
        overtimeHours: Number(overtimeHours) || 0,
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
            إدارة الموارد البشرية (HR) والخدمة الذاتية للموظفين (ESS)
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            تسجيل الحضور والانصراف (GPS / Wi-Fi / البصمة)، مسيرات الرواتب الآلية المربوطة بالمحاسبة، والعقود والطلبات.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start max-w-full">
          {(
            [
              ['ess', 'الحضور والانصراف ESS'],
              ['payroll', 'مسيرات الرواتب'],
              ['requests', 'العقود، الإجازات والسلف'],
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
          <div className="text-xs text-slate-500">الموظفون النشطون</div>
          <div className="text-2xl font-bold tabular-nums mt-1">
            {erp.employees.length} موظفين
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500">سجلات الحضور اليوم</div>
          <div className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums mt-1">
            {erp.attendanceLogs.length} حركة
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500">الطلبات بانتظار الاعتماد</div>
          <div className="text-2xl font-bold text-amber-700 dark:text-amber-400 tabular-nums mt-1">
            {erp.hrRequests.filter((r) => r.status === 'pending').length} طلبات
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500">آخر مسير رواتب صادر</div>
          <div className="text-2xl font-bold tabular-nums mt-1 whitespace-nowrap">
            {formatSar(erp.payrollRuns[0]?.totalNetSar || 0)}
          </div>
        </div>
      </div>

      {subTab === 'ess' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Mobile ESS Check-In Simulator */}
          <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                تطبيق الخدمة الذاتية للموظف (تسجيل الحضور عبر الجوال)
              </h3>
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1">اختر الموظف</label>
              <select
                value={selectedEmpId}
                onChange={(e) => setSelectedEmpId(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                {erp.employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.empCode} · {e.name} ({e.roleTitle})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs text-slate-500">وسيلة التحقق</label>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setMethod('gps')}
                  className={`p-2.5 rounded-lg border text-xs font-medium flex flex-col items-center gap-1 ${
                    method === 'gps'
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <MapPin className="w-4 h-4" />
                  <span>موقع GPS</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMethod('wifi')}
                  className={`p-2.5 rounded-lg border text-xs font-medium flex flex-col items-center gap-1 ${
                    method === 'wifi'
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <Wifi className="w-4 h-4" />
                  <span>شبكة Wi-Fi</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMethod('biometric')}
                  className={`p-2.5 rounded-lg border text-xs font-medium flex flex-col items-center gap-1 ${
                    method === 'biometric'
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <Fingerprint className="w-4 h-4" />
                  <span>البصمة</span>
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-500 mb-1">
                ساعات العمل الإضافي المحتسبة (تُرحّل آلياً لمسير الرواتب)
              </label>
              <input
                type="number"
                step="0.5"
                min="0"
                value={overtimeHours}
                onChange={(e) => setOvertimeHours(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleEssCheck('check_in')}
                className="py-2.5 px-3 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
              >
                تسجيل حضور الآن
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleEssCheck('check_out')}
                className="py-2.5 px-3 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                تسجيل انصراف
              </button>
            </div>
          </section>

          {/* Attendance Log */}
          <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
              <Users className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <h3 className="text-sm font-semibold">سجل الحضور والانصراف المباشر</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[520px] text-right text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-500">
                    <th className="py-2.5 px-3">الموظف</th>
                    <th className="py-2.5 px-3">الحضور / الانصراف</th>
                    <th className="py-2.5 px-3">التحقق</th>
                    <th className="py-2.5 px-3">إضافي</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {erp.attendanceLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="py-2.5 px-3 font-semibold">
                        {log.employeeName}
                        <span className="block text-[11px] text-slate-500 font-normal">
                          {log.date}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums">
                        دخول {log.checkInTime}
                        {log.checkOutTime ? ` · خروج ${log.checkOutTime}` : ' (على رأس العمل)'}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                        {log.locationNote}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-semibold">
                        {log.overtimeHours} س
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {subTab === 'payroll' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Wallet className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <span className="font-semibold">إصدار مسير رواتب تلقائي (مربوط بالحضور والسلف والقيود):</span>
              <input
                type="text"
                value={monthKey}
                onChange={(e) => setMonthKey(e.target.value)}
                className="w-24 px-2.5 py-1.5 font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
              <input
                type="text"
                value={monthLabelAr}
                onChange={(e) => setMonthLabelAr(e.target.value)}
                className="w-32 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>
            <button
              type="button"
              onClick={() => void onRunPayroll({ monthKey, monthLabelAr })}
              className="px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap"
            >
              توليد مسير الرواتب وترحيل القيد المحاسبي
            </button>
          </div>

          {erp.payrollRuns.map((run) => (
            <section
              key={run.id}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
            >
              <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="font-bold text-slate-900 dark:text-slate-100">
                  مسير رواتب {run.monthLabelAr} · تاريخ الإصدار {run.runDate}
                </div>
                <div className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                  الإجمالي الصافي: {formatSar(run.totalNetSar)}
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[600px] text-right text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 text-slate-500">
                      <th className="py-2 px-3">الموظف</th>
                      <th className="py-2 px-3">الأساسي</th>
                      <th className="py-2 px-3">البدلات</th>
                      <th className="py-2 px-3">الإضافي</th>
                      <th className="py-2 px-3">استقطاع السلف/الخصم</th>
                      <th className="py-2 px-3">صافي الراتب</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {run.lines.map((l) => (
                      <tr key={l.employeeId}>
                        <td className="py-2.5 px-3 font-semibold">{l.employeeName}</td>
                        <td className="py-2.5 px-3 font-mono tabular-nums">{formatSar(l.basicSar)}</td>
                        <td className="py-2.5 px-3 font-mono tabular-nums">{formatSar(l.allowancesSar)}</td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                          {formatSar(l.overtimeSar)}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-red-700 dark:text-red-400">
                          ({formatSar(l.deductionsSar + l.advanceDeductionSar)})
                        </td>
                        <td className="py-2.5 px-3 font-mono font-bold tabular-nums">
                          {formatSar(l.netSalarySar)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </div>
      )}

      {subTab === 'requests' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Submit New Leave / Advance / Custody Settlement */}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await onCreateRequest({
                employeeId: selectedEmpId,
                type: reqType,
                title: reqTitle,
                daysCount: reqType === 'leave' ? Number(reqVal) || 1 : undefined,
                amountSar: reqType !== 'leave' ? Number(reqVal) || 500 : undefined,
                details: reqDetails,
              });
            }}
            className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs"
          >
            <div className="flex items-center gap-2">
              <BadgeCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <h3 className="text-sm font-semibold">تقديم طلب إجازة / سلفة / عهدة</h3>
            </div>
            <select
              value={selectedEmpId}
              onChange={(e) => setSelectedEmpId(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            >
              {erp.employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </select>
            <select
              value={reqType}
              onChange={(e) => {
                const t = e.target.value as HrRequest['type'];
                setReqType(t);
                setReqTitle(
                  t === 'leave'
                    ? 'طلب إجازة اعتيادية'
                    : t === 'advance'
                    ? 'طلب سلفة راتب'
                    : 'طلب تسوية عهدة مالية'
                );
              }}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
            >
              <option value="leave">طلب إجازة</option>
              <option value="advance">طلب سلفة مالية</option>
              <option value="custody_settlement">تسوية عهدة</option>
            </select>
            <input
              type="text"
              required
              value={reqTitle}
              onChange={(e) => setReqTitle(e.target.value)}
              placeholder="عنوان الطلب"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
            <input
              type="number"
              min="1"
              value={reqVal}
              onChange={(e) => setReqVal(e.target.value)}
              placeholder={reqType === 'leave' ? 'عدد الأيام' : 'المبلغ ر.س'}
              className="w-full px-3 py-2 font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
            <textarea
              rows={2}
              value={reqDetails}
              onChange={(e) => setReqDetails(e.target.value)}
              className="w-full p-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
            <button
              type="submit"
              className="w-full py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
            >
              إرسال لدورة الموافقات
            </button>
          </form>

          {/* Contracts & Approvals */}
          <div className="lg:col-span-8 space-y-4">
            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-semibold">طلبات الإجازات والسلف وتسوية العهد</h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {erp.hrRequests.map((req) => (
                  <div
                    key={req.id}
                    className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {req.title} — {req.employeeName}
                      </div>
                      <div className="text-slate-500 dark:text-slate-400">
                        {req.details}
                        {req.amountSar ? ` · ${formatSar(req.amountSar)}` : ''}
                        {req.daysCount ? ` · ${req.daysCount} أيام` : ''}
                      </div>
                    </div>
                    {req.status === 'pending' ? (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => void onDecideRequest(req.id, 'approved')}
                          className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg inline-flex items-center gap-1"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>اعتماد</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDecideRequest(req.id, 'rejected')}
                          className="px-3 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 rounded-lg inline-flex items-center gap-1"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>رفض</span>
                        </button>
                      </div>
                    ) : (
                      <span
                        className={`font-semibold whitespace-nowrap ${
                          req.status === 'approved'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {req.status === 'approved' ? 'معتمد' : 'مرفوض'}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </section>

            <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">سجل عقود الموظفين، الآيبان والرواتب الأساسية</h3>
                <span className="text-xs text-slate-500">
                  {erp.employees.length} عقود نشطة · مرتبطة بمسير الرواتب والخدمة الذاتية
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] text-right text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <th className="py-2 px-2">الموظف والرمز</th>
                      <th className="py-2 px-2">القسم والمنصب</th>
                      <th className="py-2 px-2">نوع العقد وانتهاؤه</th>
                      <th className="py-2 px-2">حساب IBAN</th>
                      <th className="py-2 px-2">إجمالي الراتب الثابت</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {erp.employees.map((e) => (
                      <tr key={e.id}>
                        <td className="py-2 px-2 font-semibold">
                          {e.name}
                          <span className="block text-[11px] font-mono text-slate-500 font-normal">
                            {e.empCode}
                          </span>
                        </td>
                        <td className="py-2 px-2 text-slate-600 dark:text-slate-400">
                          {e.department} · {e.roleTitle}
                        </td>
                        <td className="py-2 px-2">
                          <span className="font-medium text-slate-800 dark:text-slate-200">
                            {e.contractType === 'full_time'
                              ? 'دوام كامل'
                              : e.contractType === 'part_time'
                              ? 'دوام جزئي'
                              : 'عقد استشاري'}
                          </span>
                          <span className="block font-mono text-[11px] text-slate-500">
                            ينتهي {e.contractEndDate}
                          </span>
                        </td>
                        <td dir="ltr" className="py-2 px-2 font-mono text-[11px] text-slate-500 text-right">
                          {e.iban}
                        </td>
                        <td className="py-2 px-2 font-mono font-bold tabular-nums">
                          {formatSar(
                            e.basicSalarySar +
                              e.housingAllowanceSar +
                              e.transportAllowanceSar
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
