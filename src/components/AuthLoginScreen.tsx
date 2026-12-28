import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Moon,
  ShieldCheck,
  Sun,
  UserCheck,
  X,
} from 'lucide-react';
import type { ThemeMode } from '../lib/themePreferences';
import type { UserRole } from '../types/ledger';

export type AuthRoleSource = 'env' | 'claimed' | 'unset';

export interface AuthRolesStatus {
  owner: { configured: boolean; source: AuthRoleSource };
  accountant: { configured: boolean; source: AuthRoleSource };
}

interface AuthLoginScreenProps {
  variant?: 'screen' | 'modal';
  initialRole?: UserRole;
  rolesStatus: AuthRolesStatus;
  themeMode: ThemeMode;
  onToggleThemeMode?: () => void;
  onAuthenticated: (payload: {
    token: string;
    role: UserRole;
    updatedStatus?: AuthRolesStatus;
  }) => void;
  onCancel?: () => void;
  notice?: string | null;
}

const ROLE_OPTIONS: Array<{
  id: UserRole;
  title: string;
  subtitle: string;
  requiresPassword: boolean;
}> = [
  {
    id: 'owner',
    title: 'المدير المالي / المالك',
    subtitle: 'صلاحية كاملة على القرارات والموافقات والإعدادات',
    requiresPassword: true,
  },
  {
    id: 'accountant',
    title: 'المحاسب',
    subtitle: 'الفواتير والمطابقة البنكية والقيود اليومية والتقارير',
    requiresPassword: true,
  },
  {
    id: 'sales_rep',
    title: 'موظف المبيعات',
    subtitle: 'دخول مباشر لوكيل المبيعات ونقاط البيع والمحادثات',
    requiresPassword: false,
  },
];

export function AuthLoginScreen({
  variant = 'screen',
  initialRole = 'owner',
  rolesStatus,
  themeMode,
  onToggleThemeMode,
  onAuthenticated,
  onCancel,
  notice,
}: AuthLoginScreenProps) {
  const [selectedRole, setSelectedRole] = useState<UserRole>(initialRole);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSelectedRole(initialRole);
    setPassword('');
    setConfirmPassword('');
    setError(null);
  }, [initialRole]);

  const roleMeta = ROLE_OPTIONS.find((r) => r.id === selectedRole) || ROLE_OPTIONS[0];
  const isProtected = selectedRole === 'owner' || selectedRole === 'accountant';
  const protectedStatus = isProtected ? rolesStatus[selectedRole] : null;
  const needsInitialSetup = Boolean(isProtected && protectedStatus && !protectedStatus.configured);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (selectedRole === 'sales_rep') {
      setBusy(true);
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ role: 'sales_rep' }),
        });
        const data = (await res.json()) as {
          token?: string;
          role?: UserRole;
          error?: string;
        };
        if (!res.ok || !data.token || !data.role) {
          throw new Error(data.error || 'تعذر تسجيل الدخول.');
        }
        onAuthenticated({ token: data.token, role: data.role });
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setBusy(false);
      }
      return;
    }

    const trimmed = password.trim();
    if (trimmed.length < 6) {
      setError('يجب أن تتكون كلمة السر من 6 أحرف على الأقل.');
      return;
    }

    if (needsInitialSetup && trimmed !== confirmPassword.trim()) {
      setError('تأكيد كلمة السر غير مطابق.');
      return;
    }

    setBusy(true);
    try {
      const endpoint = needsInitialSetup ? '/api/auth/setup' : '/api/auth/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: selectedRole, password: trimmed }),
      });
      const data = (await res.json()) as {
        token?: string;
        role?: UserRole;
        error?: string;
      };
      if (!res.ok || !data.token || !data.role) {
        throw new Error(data.error || 'تعذر التحقق من كلمة السر.');
      }

      let updatedStatus: AuthRolesStatus | undefined;
      if (needsInitialSetup) {
        updatedStatus = {
          ...rolesStatus,
          [selectedRole]: { configured: true, source: 'claimed' },
        };
      }

      onAuthenticated({ token: data.token, role: data.role, updatedStatus });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const cardContent = (
    <div
      className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-lg overflow-hidden"
      data-testid={variant === 'modal' ? 'role-auth-modal' : 'auth-login-screen'}
    >
      {/* Header */}
      <div className="p-6 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="w-9 h-9 rounded-xl bg-emerald-700 text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </span>
            <div>
              <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                {variant === 'modal' ? 'التحقق من كلمة السر لتبديل الدور' : 'تسجيل الدخول — مدار'}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                مساعد المالية والعمليات للمنشآت
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {variant === 'screen' && onToggleThemeMode && (
            <button
              type="button"
              aria-label={
                themeMode === 'dark'
                  ? 'التبديل إلى الوضع النهاري'
                  : 'التبديل إلى الوضع المظلم'
              }
              onClick={onToggleThemeMode}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              {themeMode === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-400" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>
          )}
          {variant === 'modal' && onCancel && (
            <button
              type="button"
              aria-label="إلغاء وإغلاق"
              onClick={onCancel}
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Body */}
      <form onSubmit={handleSubmit} className="p-6 space-y-5">
        {notice && (
          <div
            role="status"
            className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-300"
          >
            {notice}
          </div>
        )}

        {/* Role Selector */}
        <div className="space-y-2">
          <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
            اختر الدور والصلاحية
          </span>
          <div className="grid grid-cols-1 gap-2">
            {(variant === 'modal'
              ? ROLE_OPTIONS.filter((r) => r.requiresPassword)
              : ROLE_OPTIONS
            ).map((opt) => {
              const isActive = selectedRole === opt.id;
              const isUnset =
                (opt.id === 'owner' || opt.id === 'accountant') &&
                !rolesStatus[opt.id].configured;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`auth-role-${opt.id}`}
                  onClick={() => {
                    setSelectedRole(opt.id);
                    setPassword('');
                    setConfirmPassword('');
                    setError(null);
                  }}
                  className={`w-full text-right p-3 rounded-xl border transition-colors flex items-center justify-between gap-3 ${
                    isActive
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-600 dark:border-emerald-500'
                      : 'bg-slate-50/70 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                      {opt.requiresPassword ? (
                        <Lock className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                      ) : (
                        <UserCheck className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      )}
                      <span>{opt.title}</span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {opt.subtitle}
                    </p>
                  </div>
                  <span
                    className={`text-[11px] font-medium px-2 py-0.5 rounded-md shrink-0 whitespace-nowrap ${
                      !opt.requiresPassword
                        ? 'bg-slate-200/70 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                        : isUnset
                        ? 'bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-300'
                        : 'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-300'
                    }`}
                  >
                    {!opt.requiresPassword
                      ? 'دخول مباشر'
                      : isUnset
                      ? 'إعداد أولي'
                      : 'كلمة سر'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Password Input or Setup Form */}
        {isProtected && (
          <div className="space-y-3 pt-1">
            {needsInitialSetup && (
              <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-xs text-blue-900 dark:text-blue-200 space-y-1">
                <div className="font-semibold flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 shrink-0" />
                  <span>إعداد كلمة السر لأول مرة ({roleMeta.title})</span>
                </div>
                <p className="text-[11px] leading-relaxed">
                  لم يتم تعيين كلمة سر لهذا الدور بعد. اختر كلمة سر قوية (6 أحرف على الأقل) لحفظها بشكل مشفّر على الخادم.
                </p>
              </div>
            )}

            <div>
              <label
                htmlFor="auth-password-input"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                {needsInitialSetup ? 'كلمة السر الجديدة' : `كلمة السر (${roleMeta.title})`}
              </label>
              <div className="relative">
                <input
                  id="auth-password-input"
                  data-testid="auth-password-input"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={needsInitialSetup ? 'new-password' : 'current-password'}
                  autoFocus
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={needsInitialSetup ? 'أدخل 6 أحرف على الأقل...' : 'أدخل كلمة السر...'}
                  className="w-full pr-3 pl-10 py-2.5 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'إخفاء كلمة السر' : 'إظهار كلمة السر'}
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {needsInitialSetup && (
              <div>
                <label
                  htmlFor="auth-password-confirm"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  تأكيد كلمة السر
                </label>
                <input
                  id="auth-password-confirm"
                  data-testid="auth-password-confirm"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="أعد إدخال كلمة السر..."
                  className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            )}
          </div>
        )}

        {error && (
          <div
            role="alert"
            data-testid="auth-error-banner"
            className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-300"
          >
            {error}
          </div>
        )}

        <div className="flex items-center gap-2 pt-1">
          {variant === 'modal' && onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition-colors"
            >
              إلغاء
            </button>
          )}
          <button
            type="submit"
            disabled={busy}
            data-testid="auth-submit-btn"
            className="flex-1 py-2.5 px-4 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 rounded-xl transition-colors inline-flex items-center justify-center gap-2"
          >
            <span>
              {busy
                ? 'جاري التحقق...'
                : !isProtected
                ? 'الدخول كموظف مبيعات'
                : needsInitialSetup
                ? 'حفظ كلمة السر والدخول'
                : 'تسجيل الدخول'}
            </span>
            <ArrowLeft className="w-4 h-4" />
          </button>
        </div>

        <p className="text-[11px] text-center text-slate-500 dark:text-slate-400">
          يتم التحقق من كلمات السر وتشفيرها على الخادم، وتُحفظ الجلسة في الذاكرة فقط.
        </p>
      </form>
    </div>
  );

  if (variant === 'modal') {
    return (
      <div
        className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-4"
        role="dialog"
        aria-modal="true"
        aria-label="التحقق من كلمة السر"
      >
        {cardContent}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-4 transition-colors">
      {cardContent}
    </div>
  );
}
