import React, { useState } from 'react';
import { CheckCircle2, KeyRound, Lock } from 'lucide-react';
import type { UserRole } from '../types/ledger';
import type { AuthRolesStatus } from './AuthLoginScreen';

interface PasswordSettingsCardProps {
  userRole: UserRole;
  rolesStatus: AuthRolesStatus;
  onChangePassword: (payload: {
    targetRole: 'owner' | 'accountant';
    currentPassword?: string;
    newPassword: string;
  }) => Promise<void>;
}

export function PasswordSettingsCard({
  userRole,
  rolesStatus,
  onChangePassword,
}: PasswordSettingsCardProps) {
  const canManage = userRole === 'owner' || userRole === 'accountant';
  const [targetRole, setTargetRole] = useState<'owner' | 'accountant'>(
    userRole === 'accountant' ? 'accountant' : 'owner'
  );
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  if (!canManage) return null;

  const targetStatus = rolesStatus[targetRole];
  const isEnvManaged = targetStatus.source === 'env';
  const needsCurrent =
    targetStatus.configured && !(userRole === 'owner' && targetRole === 'accountant');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    if (newPassword.trim().length < 6) {
      setMessage({ type: 'err', text: 'يجب أن تتكون كلمة السر الجديدة من 6 أحرف على الأقل.' });
      return;
    }
    if (newPassword.trim() !== confirmPassword.trim()) {
      setMessage({ type: 'err', text: 'تأكيد كلمة السر غير مطابق.' });
      return;
    }

    setBusy(true);
    try {
      await onChangePassword({
        targetRole,
        currentPassword: needsCurrent ? currentPassword : undefined,
        newPassword: newPassword.trim(),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setMessage({
        type: 'ok',
        text: `تم تحديث كلمة السر بنجاح لدور ${
          targetRole === 'owner' ? 'المدير المالي / المالك' : 'المحاسب'
        }.`,
      });
    } catch (err) {
      setMessage({ type: 'err', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-label="إدارة كلمات السر للدخول"
      data-testid="password-settings-card"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <KeyRound className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm lg:text-base font-semibold text-slate-900 dark:text-slate-100">
              كلمات السر وأمان تسجيل الدخول
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              إدارة كلمة السر الخاصة بدور المدير المالي / المالك والمحاسب بشكل مشفّر على الخادم.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-[11px] font-medium">
          <span
            className={`px-2 py-0.5 rounded-md border ${
              rolesStatus.owner.configured
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300'
            }`}
          >
            المدير المالي: {rolesStatus.owner.configured ? 'مفعّلة' : 'غير معيّنة'}
          </span>
          <span
            className={`px-2 py-0.5 rounded-md border ${
              rolesStatus.accountant.configured
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300'
            }`}
          >
            المحاسب: {rolesStatus.accountant.configured ? 'مفعّلة' : 'غير معيّنة'}
          </span>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end text-xs">
        <div>
          <label className="block text-slate-600 dark:text-slate-400 mb-1">الدور المستهدف</label>
          <select
            value={targetRole}
            disabled={userRole === 'accountant'}
            onChange={(e) => {
              setTargetRole(e.target.value as 'owner' | 'accountant');
              setMessage(null);
            }}
            className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
          >
            {userRole === 'owner' && <option value="owner">المدير المالي / المالك</option>}
            <option value="accountant">المحاسب</option>
          </select>
        </div>

        {needsCurrent && !isEnvManaged && (
          <div>
            <label className="block text-slate-600 dark:text-slate-400 mb-1">كلمة السر الحالية</label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
            />
          </div>
        )}

        {!isEnvManaged && (
          <>
            <div>
              <label className="block text-slate-600 dark:text-slate-400 mb-1">كلمة السر الجديدة</label>
              <input
                type="password"
                required
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="6 أحرف على الأقل"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>

            <div>
              <label className="block text-slate-600 dark:text-slate-400 mb-1">تأكيد كلمة السر</label>
              <input
                type="password"
                required
                minLength={6}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="إعادة الإدخال"
                className="w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800"
              />
            </div>
          </>
        )}

        {isEnvManaged ? (
          <div className="md:col-span-3 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 flex items-center gap-2">
            <Lock className="w-4 h-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
            <span>
              كلمة السر لهذا الدور مُدارة حالياً عبر إعدادات الأسرار في الخادم (Secrets). لتغييرها، حدّث قيمة السر من لوحة الإعدادات الخاصة بالاستضافة.
            </span>
          </div>
        ) : (
          <button
            type="submit"
            disabled={busy}
            className={`px-4 py-2 font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-lg whitespace-nowrap ${
              needsCurrent ? 'md:col-span-4 md:justify-self-start' : ''
            }`}
          >
            {busy ? 'جاري التحديث...' : 'حفظ كلمة السر الجديدة'}
          </button>
        )}
      </form>

      {message && (
        <div
          role={message.type === 'err' ? 'alert' : 'status'}
          className={`p-3 rounded-lg border text-xs flex items-center gap-2 ${
            message.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-800 dark:text-red-300'
          }`}
        >
          {message.type === 'ok' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
          <span>{message.text}</span>
        </div>
      )}
    </section>
  );
}
