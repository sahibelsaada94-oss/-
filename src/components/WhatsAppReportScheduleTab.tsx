import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  Clock,
  MessageSquareText,
  Save,
  Send,
  ShieldAlert,
} from 'lucide-react';
import {
  ARABIC_WEEKDAY_LABELS,
  composeCfoWhatsAppPerformanceReport,
  computeNextScheduledRun,
  DEFAULT_WHATSAPP_REPORT_SCHEDULE,
  isValidWhatsAppPhone,
  normalizeWhatsAppReportSchedule,
  SUPPORTED_REPORT_TIMEZONES,
} from '../lib/ledgerEngine';
import type {
  LedgerSnapshot,
  ReportScheduleFrequency,
  ReportWeekday,
  UserRole,
  WhatsAppReportSchedule,
} from '../types/ledger';

interface WhatsAppReportScheduleTabProps {
  snapshot: LedgerSnapshot;
  userRole: UserRole;
  onSaveSchedule: (schedule: WhatsAppReportSchedule) => Promise<void>;
  onSendNow: (scheduleOverride?: Partial<WhatsAppReportSchedule>) => Promise<void>;
}

const WEEKDAY_ORDER: ReportWeekday[] = [0, 1, 2, 3, 4, 5, 6];

export function WhatsAppReportScheduleTab({
  snapshot,
  userRole,
  onSaveSchedule,
  onSendNow,
}: WhatsAppReportScheduleTabProps) {
  const isOwner = userRole === 'owner';
  const canTriggerTest = userRole === 'owner' || userRole === 'accountant';

  const initialSchedule = useMemo(
    () =>
      normalizeWhatsAppReportSchedule(
        snapshot.organization.whatsappReportSchedule,
        DEFAULT_WHATSAPP_REPORT_SCHEDULE
      ),
    [snapshot.organization.whatsappReportSchedule]
  );

  const [draft, setDraft] = useState<WhatsAppReportSchedule>(initialSchedule);
  const [isSaving, setIsSaving] = useState(false);
  const [isSendingNow, setIsSendingNow] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    setDraft(initialSchedule);
    setErrorMsg(null);
  }, [snapshot.organization.id, initialSchedule]);

  const nextRun = useMemo(() => computeNextScheduledRun(draft), [draft]);
  const livePreviewText = useMemo(
    () =>
      composeCfoWhatsAppPerformanceReport(
        snapshot,
        draft.frequency,
        draft.sections
      ),
    [snapshot, draft.frequency, draft.sections]
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    setErrorMsg(null);
    setStatusMsg(null);

    if (!isValidWhatsAppPhone(draft.cfoPhone)) {
      setErrorMsg(
        'يرجى إدخال رقم واتساب صالح للمدير المالي بصيغة دولية (مثل +966501234567).'
      );
      return;
    }

    setIsSaving(true);
    try {
      await onSaveSchedule(draft);
      setStatusMsg(
        draft.enabled
          ? `تم حفظ جدول تقارير واتساب (${draft.frequency === 'daily' ? 'يومي' : 'أسبوعي'} الساعة ${draft.sendTime}) وتفعيله تلقائياً.`
          : 'تم حفظ إعدادات الجدول (الإرسال التلقائي متوقف مؤقتاً).'
      );
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setIsSaving(false);
    }
  };

  const handleSendNowClick = async () => {
    if (!canTriggerTest) return;
    setErrorMsg(null);
    setStatusMsg(null);

    if (!isValidWhatsAppPhone(draft.cfoPhone)) {
      setErrorMsg(
        'يرجى إدخال رقم واتساب صالح للمدير المالي قبل الإرسال الفوري.'
      );
      return;
    }

    setIsSendingNow(true);
    try {
      await onSendNow(draft);
      setStatusMsg(
        `تم إرسال تقرير الأداء المالي فوراً إلى ${draft.cfoName} (${draft.cfoPhone}) وتوثيقه في سجل الإرسال.`
      );
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setIsSendingNow(false);
    }
  };

  const dispatches = snapshot.whatsappReportDispatches || [];

  return (
    <div className="space-y-6">
      {!isOwner && (
        <div
          role="status"
          className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5"
        >
          <ShieldAlert className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold">صلاحية المالك مطلوبة لحفظ الجدول: </span>
            <span>
              لتعديل توقيت أو تكرار الإشعارات التلقائية، بدّل إلى دور "المالك". يمكن للمحاسب اختبار الإرسال الفوري واستعراض السجل.
            </span>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left / Right RTL primary column: Schedule Configuration Form */}
        <form
          onSubmit={handleSave}
          aria-label="إعدادات جدولة تقارير واتساب للمدير المالي"
          className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
        >
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <CalendarClock className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  جدولة تقارير الأداء التلقائية للمدير المالي
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  اضبط توقيت وتكرار ملخص الأداء المالي المرسل آلياً عبر واتساب من السجل الموحد.
                </p>
              </div>
            </div>
            <span
              className={`px-2.5 py-1 text-xs font-medium rounded-md border ${
                draft.enabled
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700'
              }`}
            >
              {draft.enabled ? 'مفعّل ومجدول' : 'متوقف مؤقتاً'}
            </span>
          </div>

          <div className="p-5 space-y-5">
            {/* Master toggle */}
            <label
              htmlFor="wa-schedule-enabled"
              className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 cursor-pointer"
            >
              <div>
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  تفعيل الإرسال التلقائي عبر واتساب
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  يرسل النظام الملخص تلقائياً عند حلول الموعد المحدد بدون تدخل يدوي.
                </div>
              </div>
              <input
                id="wa-schedule-enabled"
                type="checkbox"
                disabled={!isOwner}
                checked={draft.enabled}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, enabled: e.target.checked }))
                }
                className="w-4 h-4 rounded border-slate-300 text-emerald-700 focus:ring-emerald-600 disabled:opacity-50"
              />
            </label>

            {/* CFO Recipient Info */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="wa-cfo-name"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  اسم المدير المالي المستلم
                </label>
                <input
                  id="wa-cfo-name"
                  type="text"
                  disabled={!isOwner}
                  value={draft.cfoName}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, cfoName: e.target.value }))
                  }
                  placeholder="خالد السبيعي (المدير المالي)"
                  className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 rounded-lg disabled:bg-slate-50 dark:disabled:bg-slate-800/60"
                />
              </div>

              <div>
                <label
                  htmlFor="wa-cfo-phone"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  رقم واتساب المدير المالي (بصيغة دولية)
                </label>
                <input
                  id="wa-cfo-phone"
                  type="tel"
                  dir="ltr"
                  disabled={!isOwner}
                  value={draft.cfoPhone}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, cfoPhone: e.target.value }))
                  }
                  placeholder="+966501234567"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 rounded-lg disabled:bg-slate-50 dark:disabled:bg-slate-800/60"
                />
              </div>
            </div>

            {/* Frequency, Day of Week, Send Time, Timezone */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="wa-frequency"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  تكرار الإرسال
                </label>
                <select
                  id="wa-frequency"
                  disabled={!isOwner}
                  value={draft.frequency}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      frequency: e.target.value as ReportScheduleFrequency,
                    }))
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 rounded-lg disabled:bg-slate-50 dark:disabled:bg-slate-800/60"
                >
                  <option value="daily">يومي</option>
                  <option value="weekly">أسبوعي</option>
                </select>
              </div>

              {draft.frequency === 'weekly' && (
                <div>
                  <label
                    htmlFor="wa-weekday"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    يوم الإرسال الأسبوعي
                  </label>
                  <select
                    id="wa-weekday"
                    disabled={!isOwner}
                    value={draft.dayOfWeek}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        dayOfWeek: Number(e.target.value) as ReportWeekday,
                      }))
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 rounded-lg disabled:bg-slate-50 dark:disabled:bg-slate-800/60"
                  >
                    {WEEKDAY_ORDER.map((dayIdx) => (
                      <option key={dayIdx} value={dayIdx}>
                        {ARABIC_WEEKDAY_LABELS[dayIdx]}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label
                  htmlFor="wa-send-time"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  توقيت الإرسال
                </label>
                <input
                  id="wa-send-time"
                  type="time"
                  dir="ltr"
                  disabled={!isOwner}
                  value={draft.sendTime}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      sendTime: e.target.value || '08:30',
                    }))
                  }
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 rounded-lg disabled:bg-slate-50 dark:disabled:bg-slate-800/60"
                />
              </div>

              <div className={draft.frequency === 'daily' ? 'sm:col-span-2' : ''}>
                <label
                  htmlFor="wa-timezone"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  المنطقة الزمنية
                </label>
                <select
                  id="wa-timezone"
                  disabled={!isOwner}
                  value={draft.timezone}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, timezone: e.target.value }))
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 rounded-lg disabled:bg-slate-50 dark:disabled:bg-slate-800/60"
                >
                  {SUPPORTED_REPORT_TIMEZONES.map((tz) => (
                    <option key={tz.value} value={tz.value}>
                      {tz.labelAr}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Next Scheduled Run Readout */}
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                <Clock className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>الموعد القادم للإرسال التلقائي:</span>
              </div>
              <strong className="text-slate-900 dark:text-slate-100 tabular-nums">
                {draft.enabled
                  ? nextRun.nextRunLabelAr
                  : 'الجدول متوقف حالياً'}
              </strong>
            </div>

            {/* Report Sections Included */}
            <div className="space-y-2.5">
              <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                محاور تقرير الأداء المضمنة في الرسالة
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                <label
                  htmlFor="sec-sales"
                  className="flex items-center justify-between gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 cursor-pointer"
                >
                  <span className="font-medium text-slate-800 dark:text-slate-200">
                    ملخص المبيعات وطلبات واتساب
                  </span>
                  <input
                    id="sec-sales"
                    type="checkbox"
                    disabled={!isOwner}
                    checked={draft.sections.includeSalesSummary}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        sections: {
                          ...prev.sections,
                          includeSalesSummary: e.target.checked,
                        },
                      }))
                    }
                    className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                  />
                </label>

                <label
                  htmlFor="sec-purchases"
                  className="flex items-center justify-between gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 cursor-pointer"
                >
                  <span className="font-medium text-slate-800 dark:text-slate-200">
                    المشتريات وتنبيهات الأسعار
                  </span>
                  <input
                    id="sec-purchases"
                    type="checkbox"
                    disabled={!isOwner}
                    checked={draft.sections.includePurchasesAndAlerts}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        sections: {
                          ...prev.sections,
                          includePurchasesAndAlerts: e.target.checked,
                        },
                      }))
                    }
                    className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                  />
                </label>

                <label
                  htmlFor="sec-reconciliation"
                  className="flex items-center justify-between gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 cursor-pointer"
                >
                  <span className="font-medium text-slate-800 dark:text-slate-200">
                    حالة المطابقة البنكية والتسويات
                  </span>
                  <input
                    id="sec-reconciliation"
                    type="checkbox"
                    disabled={!isOwner}
                    checked={draft.sections.includeReconciliationStatus}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        sections: {
                          ...prev.sections,
                          includeReconciliationStatus: e.target.checked,
                        },
                      }))
                    }
                    className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                  />
                </label>

                <label
                  htmlFor="sec-budget"
                  className="flex items-center justify-between gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 cursor-pointer"
                >
                  <span className="font-medium text-slate-800 dark:text-slate-200">
                    مؤشر استهلاك الميزانية (Burn Rate)
                  </span>
                  <input
                    id="sec-budget"
                    type="checkbox"
                    disabled={!isOwner}
                    checked={draft.sections.includeBudgetBurnRate}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        sections: {
                          ...prev.sections,
                          includeBudgetBurnRate: e.target.checked,
                        },
                      }))
                    }
                    className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
                  />
                </label>
              </div>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-800 dark:text-red-300"
              >
                {errorMsg}
              </div>
            )}

            {statusMsg && (
              <div
                role="status"
                className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <span>{statusMsg}</span>
              </div>
            )}
          </div>

          <div className="px-5 py-4 bg-slate-50 dark:bg-slate-800/50 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              disabled={!canTriggerTest || isSendingNow}
              onClick={handleSendNowClick}
              className="px-3.5 py-2 text-xs font-medium text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800 disabled:opacity-50 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              <span>
                {isSendingNow ? 'جارٍ الإرسال...' : 'إرسال تقرير فوري الآن'}
              </span>
            </button>

            <button
              type="submit"
              disabled={!isOwner || isSaving}
              className="px-4 py-2 text-xs lg:text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg inline-flex items-center gap-2 whitespace-nowrap"
            >
              <Save className="w-4 h-4" />
              <span>{isSaving ? 'جارٍ الحفظ...' : 'حفظ جدول التقارير'}</span>
            </button>
          </div>
        </form>

        {/* Preview Column */}
        <section
          aria-label="معاينة رسالة التقرير عبر واتساب"
          className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
        >
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
            <MessageSquareText className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                معاينة حية لرسالة واتساب للمدير المالي
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                يُحدّث المحتوى تلقائياً من السجل المالي المباشر للمنشأة.
              </p>
            </div>
          </div>

          <div className="p-5 space-y-3 bg-slate-50/70 dark:bg-slate-800/30">
            <div className="text-xs text-slate-600 dark:text-slate-400 flex items-center justify-between">
              <span>المستلم: {draft.cfoName}</span>
              <span dir="ltr" className="font-mono text-slate-700 dark:text-slate-300">
                {draft.cfoPhone}
              </span>
            </div>

            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-slate-900 dark:text-slate-100 leading-relaxed whitespace-pre-line font-normal">
              {livePreviewText}
            </div>

            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              ملاحظة التكامل: عند ضبط مفاتيح Meta Cloud API على الخادم يرسل النظام الرسالة مباشرة إلى رقم واتساب المدير المالي، وفي وضع المعاينة يتم توثيق كل إرسال مجدول في السجل أدناه.
            </p>
          </div>
        </section>
      </div>

      {/* Delivery Log Table */}
      <section
        aria-label="سجل إرسال تقارير واتساب المجدولة"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              سجل إرسال تقارير الأداء للمدير المالي
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              توثيق كامل لكل التقارير المرسلة تلقائياً أو يدوياً عبر واتساب.
            </p>
          </div>
          <span className="text-xs font-medium text-slate-600 dark:text-slate-400 tabular-nums">
            إجمالي السجلات: {dispatches.length}
          </span>
        </div>

        {dispatches.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            لم يتم إرسال تقارير مجدولة بعد لهذه المنشأة. يمكنك الضغط على «إرسال تقرير فوري الآن» لاختبار الإرسال.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {dispatches.map((d) => (
              <div key={d.id} className="p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`px-2 py-0.5 font-medium rounded-md border ${
                        d.status === 'delivered'
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                          : 'bg-red-50 dark:bg-red-950/50 text-red-800 dark:text-red-300 border-red-200 dark:border-red-800'
                      }`}
                    >
                      {d.status === 'delivered' ? 'تم التسليم' : 'تعذر الإرسال'}
                    </span>
                    <span className="px-2 py-0.5 font-medium rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                      {d.triggeredBy === 'auto_scheduler'
                        ? 'جدول تلقائي'
                        : 'إرسال فوري'}
                    </span>
                    <span className="px-2 py-0.5 font-medium rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                      {d.frequency === 'daily' ? 'تقرير يومي' : 'تقرير أسبوعي'}
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {d.recipientName}
                    </span>
                    <span dir="ltr" className="font-mono text-slate-500 dark:text-slate-400">
                      {d.recipientPhone}
                    </span>
                  </div>

                  <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    <span>
                      {d.deliveryChannel === 'whatsapp_cloud_api'
                        ? 'WhatsApp Cloud API'
                        : 'معاينة محلية موثقة'}
                    </span>
                    <span dir="ltr" className="font-mono">
                      {d.sentAt.slice(0, 16).replace('T', ' ')} UTC
                    </span>
                  </div>
                </div>

                <p className="text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/70 rounded-lg p-3 whitespace-pre-line leading-relaxed">
                  {d.messageText}
                </p>

                {d.errorDetail && (
                  <p className="text-xs text-red-700 dark:text-red-400">{d.errorDetail}</p>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
