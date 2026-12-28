import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Bell,
  BellOff,
  BellRing,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  Clock,
  FileSpreadsheet,
  ArrowLeftRight,
  Gauge,
  Send,
  ShieldAlert,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import type {
  BrowserNotificationCategory,
  BrowserNotificationPermission,
  BrowserNotificationPreferences,
  BrowserNotificationRecord,
} from '../lib/browserNotifications';

interface NotificationCenterPopoverProps {
  permission: BrowserNotificationPermission;
  preferences: BrowserNotificationPreferences;
  records: BrowserNotificationRecord[];
  onRequestPermission: () => Promise<void>;
  onUpdatePreferences: (next: BrowserNotificationPreferences) => void;
  onSendTestNotification: (category?: BrowserNotificationCategory) => void;
  onSelectRecord: (record: BrowserNotificationRecord) => void;
  onMarkAllRead: () => void;
  onClearRecords: () => void;
}

function getPermissionStatusLabel(
  permission: BrowserNotificationPermission
): string {
  if (permission === 'granted') return 'مصرّح من المتصفح';
  if (permission === 'denied') return 'محظور من المتصفح';
  if (permission === 'default') return 'بانتظار السماح';
  return 'غير مدعوم';
}

function formatTimeShort(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('ar-SA', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function NotificationCenterPopover({
  permission,
  preferences,
  records,
  onRequestPermission,
  onUpdatePreferences,
  onSendTestNotification,
  onSelectRecord,
  onMarkAllRead,
  onClearRecords,
}: NotificationCenterPopoverProps) {
  const [open, setOpen] = useState(false);
  const [showPrefs, setShowPrefs] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );
  const containerRef = useRef<HTMLDivElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  const unreadCount = records.filter((r) => !r.read).length;

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(max-width: 639px)');
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        (containerRef.current && containerRef.current.contains(target)) ||
        (dialogRef.current && dialogRef.current.contains(target))
      ) {
        return;
      }
      setOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const handleRequestClick = async () => {
    setRequesting(true);
    try {
      await onRequestPermission();
    } finally {
      setRequesting(false);
    }
  };

  const BellIcon = !preferences.enabled
    ? BellOff
    : permission === 'granted'
    ? BellRing
    : Bell;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-label="إشعارات المتصفح"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="relative h-9 px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
      >
        <BellIcon
          className={`w-4 h-4 shrink-0 ${
            preferences.enabled && permission === 'granted'
              ? 'text-emerald-700 dark:text-emerald-400'
              : 'text-slate-600 dark:text-slate-300'
          }`}
        />
        <span className="hidden sm:inline">الإشعارات</span>
        {unreadCount > 0 && (
          <span
            data-testid="unread-notif-count"
            className="font-mono tabular-nums text-[11px] font-bold text-amber-700 dark:text-amber-400"
          >
            {unreadCount}
          </span>
        )}
      </button>

      {open &&
        (() => {
          const popoverContent = (
            <>
              <div
                className="fixed inset-0 bg-slate-950/50 z-[55] sm:hidden"
                aria-hidden="true"
                onClick={() => setOpen(false)}
              />
              <div
                ref={dialogRef}
                role="dialog"
                aria-label="مركز إشعارات المتصفح"
                data-testid="notif-center-dialog"
                className="fixed inset-x-3 top-16 max-h-[calc(100dvh-5rem)] sm:inset-x-auto sm:top-auto sm:absolute sm:left-0 sm:mt-2 sm:w-[380px] sm:max-w-[calc(100vw-2rem)] sm:max-h-[calc(100dvh-6rem)] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl sm:rounded-xl shadow-2xl sm:shadow-lg z-[60] overflow-hidden flex flex-col"
              >
            {/* Header */}
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
            <div>
              <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                إشعارات المتصفح الفورية
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                حالة الإذن:{' '}
                <span
                  className={
                    permission === 'granted'
                      ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                      : permission === 'denied'
                      ? 'text-red-700 dark:text-red-400 font-medium'
                      : 'text-amber-700 dark:text-amber-400 font-medium'
                  }
                >
                  {getPermissionStatusLabel(permission)}
                </span>
              </p>
            </div>
            <button
              type="button"
              aria-label="إغلاق مركز الإشعارات"
              onClick={() => setOpen(false)}
              className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Permission Request Banner */}
          {permission === 'default' && (
            <div className="px-4 py-3 bg-emerald-50/70 dark:bg-emerald-950/40 border-b border-emerald-100 dark:border-emerald-900 flex items-center justify-between gap-3">
              <p className="text-[11px] text-emerald-950 dark:text-emerald-200 leading-relaxed">
                فعّل إذن المتصفح لتلقي تنبيهات فورية لفواتير واتساب والمطابقة البنكية.
              </p>
              <button
                type="button"
                disabled={requesting}
                onClick={handleRequestClick}
                className="px-2.5 py-1.5 text-[11px] font-medium text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg whitespace-nowrap shrink-0"
              >
                {requesting ? 'جارٍ الطلب...' : 'السماح بالإشعارات'}
              </button>
            </div>
          )}

          {permission === 'denied' && (
            <div className="px-4 py-2.5 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800 text-[11px] text-amber-900 dark:text-amber-200">
              تم حظر الإشعارات في إعدادات المتصفح. يمكنك إعادة تفعيلها من أيقونة القفل في شريط العنوان، وستستمر التنبيهات بالظهور في هذا السجل.
            </div>
          )}

          {/* Collapsible Preferences Controls (keeps all notifications visible on mobile) */}
          <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 shrink-0">
            <button
              type="button"
              data-testid="notif-prefs-toggle"
              onClick={() => setShowPrefs((v) => !v)}
              className="w-full px-4 py-2.5 flex items-center justify-between gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100/70 dark:hover:bg-slate-800/80 transition-colors"
            >
              <span className="inline-flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" />
                <span>تخصيص أنواع الإشعارات</span>
              </span>
              {showPrefs ? (
                <ChevronUp className="w-4 h-4 text-slate-400" />
              ) : (
                <ChevronDown className="w-4 h-4 text-slate-400" />
              )}
            </button>

            {showPrefs && (
            <div className="px-4 pb-3 pt-1 space-y-2 max-h-[38dvh] sm:max-h-52 overflow-y-auto overscroll-contain border-t border-slate-200/70 dark:border-slate-700/70">
            <label
              htmlFor="notif-pop-enabled"
              className="flex items-center justify-between gap-2 text-xs text-slate-800 dark:text-slate-200 cursor-pointer"
            >
              <span className="font-medium">تفعيل خدمة الإشعارات</span>
              <input
                id="notif-pop-enabled"
                type="checkbox"
                checked={preferences.enabled}
                onChange={(e) =>
                  onUpdatePreferences({
                    ...preferences,
                    enabled: e.target.checked,
                  })
                }
                className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
              />
            </label>

            <label
              htmlFor="notif-pop-purchases"
              className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              <span>فواتير المشتريات الجديدة (واتساب)</span>
              <input
                id="notif-pop-purchases"
                type="checkbox"
                disabled={!preferences.enabled}
                checked={preferences.whatsappPurchaseInvoices}
                onChange={(e) =>
                  onUpdatePreferences({
                    ...preferences,
                    whatsappPurchaseInvoices: e.target.checked,
                  })
                }
                className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600 disabled:opacity-50"
              />
            </label>

            <label
              htmlFor="notif-pop-reconciliation"
              className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              <span>تحديثات المطابقة البنكية والاستثناءات</span>
              <input
                id="notif-pop-reconciliation"
                type="checkbox"
                disabled={!preferences.enabled}
                checked={preferences.bankReconciliationUpdates}
                onChange={(e) =>
                  onUpdatePreferences({
                    ...preferences,
                    bankReconciliationUpdates: e.target.checked,
                  })
                }
                className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600 disabled:opacity-50"
              />
            </label>

            <label
              htmlFor="notif-pop-budget"
              className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              <span>تنبيهات اقتراب سقف الميزانية (90%+)</span>
              <input
                id="notif-pop-budget"
                type="checkbox"
                disabled={!preferences.enabled}
                checked={preferences.budgetThresholdAlerts}
                onChange={(e) =>
                  onUpdatePreferences({
                    ...preferences,
                    budgetThresholdAlerts: e.target.checked,
                  })
                }
                className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600 disabled:opacity-50"
              />
            </label>

            <label
              htmlFor="notif-pop-budget-exceeded"
              className="flex items-center justify-between gap-2 text-[11px] font-medium text-red-700 dark:text-red-300 cursor-pointer"
            >
              <span>تصعيد تجاوز سقف الميزانية للمدير المالي (100%+)</span>
              <input
                id="notif-pop-budget-exceeded"
                type="checkbox"
                disabled={!preferences.enabled}
                checked={preferences.budgetExceededAlerts}
                onChange={(e) =>
                  onUpdatePreferences({
                    ...preferences,
                    budgetExceededAlerts: e.target.checked,
                  })
                }
                className="rounded border-slate-300 text-red-700 focus:ring-red-600 disabled:opacity-50"
              />
            </label>

            <label
              htmlFor="notif-pop-stale"
              className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              <span>فواتير المشتريات المتأخرة (أكثر من 7 أيام)</span>
              <input
                id="notif-pop-stale"
                type="checkbox"
                disabled={!preferences.enabled}
                checked={preferences.stalePendingInvoicesAlerts}
                onChange={(e) =>
                  onUpdatePreferences({
                    ...preferences,
                    stalePendingInvoicesAlerts: e.target.checked,
                  })
                }
                className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600 disabled:opacity-50"
              />
            </label>

            <label
              htmlFor="notif-pop-audit"
              className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              <span>تنبيهات مساعد التدقيق المالي</span>
              <input
                id="notif-pop-audit"
                type="checkbox"
                disabled={!preferences.enabled}
                checked={preferences.auditAnomalyAlerts}
                onChange={(e) =>
                  onUpdatePreferences({
                    ...preferences,
                    auditAnomalyAlerts: e.target.checked,
                  })
                }
                className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600 disabled:opacity-50"
              />
            </label>
            </div>
            )}
          </div>

          {/* Actions Row */}
          <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px] shrink-0">
            <button
              type="button"
              onClick={() => onSendTestNotification('whatsapp_purchase')}
              className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 whitespace-nowrap"
            >
              <Send className="w-3 h-3" />
              <span>إرسال إشعار تجريبي</span>
            </button>

            {records.length > 0 && (
              <div className="flex items-center gap-3">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={onMarkAllRead}
                    className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap"
                  >
                    <CheckCheck className="w-3 h-3" />
                    <span>قراءة الكل</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClearRecords}
                  className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 hover:text-red-700 dark:hover:text-red-400 whitespace-nowrap"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>مسح</span>
                </button>
              </div>
            )}
          </div>

          {/* Records Feed */}
          <div
            data-testid="notif-history-list"
            className="flex-1 min-h-0 sm:max-h-96 overflow-y-auto overscroll-contain divide-y divide-slate-100 dark:divide-slate-800"
          >
            {records.length === 0 ? (
              <div className="px-4 py-6 text-center text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                لا توجد إشعارات مسجلة بعد. سيصلك تنبيه فوري عند وصول فاتورة مشتريات عبر واتساب أو ظهور تحديث في المطابقة البنكية.
              </div>
            ) : (
              records.map((rec) => {
                const Icon =
                  rec.category === 'whatsapp_purchase'
                    ? FileSpreadsheet
                    : rec.category === 'budget_exceeded'
                    ? ShieldAlert
                    : rec.category === 'budget_threshold'
                    ? Gauge
                    : rec.category === 'stale_purchase'
                    ? Clock
                    : rec.category === 'audit_anomaly'
                    ? ShieldAlert
                    : ArrowLeftRight;
                const isBudgetExceeded = rec.category === 'budget_exceeded';
                return (
                  <button
                    key={rec.id}
                    type="button"
                    onClick={() => {
                      onSelectRecord(rec);
                      setOpen(false);
                    }}
                    className={`w-full text-right px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors flex items-start gap-2.5 ${
                      isBudgetExceeded ? 'border-r-2 border-r-red-600' : ''
                    } ${
                      rec.read
                        ? 'bg-white dark:bg-slate-900'
                        : isBudgetExceeded
                        ? 'bg-red-50/50 dark:bg-red-950/30'
                        : 'bg-emerald-50/40 dark:bg-emerald-950/30'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 mt-0.5 shrink-0 ${
                        rec.severity === 'high'
                          ? 'text-red-600 dark:text-red-400'
                          : rec.severity === 'medium'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 break-words leading-snug">
                          {rec.title}
                        </span>
                        <span className="text-[10px] font-mono text-slate-400 shrink-0 mt-0.5">
                          {formatTimeShort(rec.createdAt)}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed break-words">
                        {rec.body}
                      </p>
                      <div className="text-[10px] text-slate-400 flex items-center gap-1.5">
                        {isBudgetExceeded && (
                          <span className="px-1.5 py-0.5 rounded bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 font-semibold">
                            تصعيد 100%+
                          </span>
                        )}
                        <span>
                          {rec.deliveredNatively
                            ? 'إشعار متصفح فوري'
                            : 'إشعار داخل التطبيق'}
                        </span>
                        {!rec.read && (
                          <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                            · جديد
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
          </div>
            </>
          );
          return isMobile && typeof document !== 'undefined'
            ? createPortal(popoverContent, document.body)
            : popoverContent;
        })()}
    </div>
  );
}
