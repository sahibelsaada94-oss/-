import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  History,
  KeyRound,
  LogIn,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';

type AuditCategory = 'all' | 'auth' | 'password' | 'approval' | 'accounting' | 'reminder';

interface AuditLogEntry {
  id: string;
  timestamp: string;
  category: Exclude<AuditCategory, 'all'>;
  action: string;
  actorRole: 'owner' | 'accountant' | 'sales_rep' | 'system';
  orgId?: string;
  targetLabel: string;
  summary: string;
  status: 'ok' | 'warning' | 'denied';
  ipMasked?: string;
}

interface AuditLogPanelProps {
  orgId?: string;
  authHeaders: () => Record<string, string>;
}

const ROLE_LABELS: Record<AuditLogEntry['actorRole'], string> = {
  owner: 'المدير المالي',
  accountant: 'المحاسب',
  sales_rep: 'موظف المبيعات',
  system: 'النظام التلقائي',
};

const CATEGORY_TABS: Array<{ id: AuditCategory; label: string }> = [
  { id: 'all', label: 'الكل' },
  { id: 'auth', label: 'تسجيل الدخول' },
  { id: 'approval', label: 'الاعتمادات' },
  { id: 'accounting', label: 'المحاسبة' },
  { id: 'password', label: 'كلمات السر' },
  { id: 'reminder', label: 'التذكيرات الدورية' },
];

function formatAuditTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat('ar-SA', {
      dateStyle: 'short',
      timeStyle: 'short',
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
}

export function AuditLogPanel({ orgId, authHeaders }: AuditLogPanelProps) {
  const [category, setCategory] = useState<AuditCategory>('all');
  const [query, setQuery] = useState('');
  const [entries, setEntries] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadEntries = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set('category', category);
      if (query.trim()) params.set('q', query.trim());
      if (orgId) params.set('orgId', orgId);
      params.set('limit', '120');

      const res = await fetch(`/api/audit-log?${params.toString()}`, {
        headers: authHeaders(),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'تعذر تحميل سجل التدقيق.');
      }
      const data = (await res.json()) as { entries?: AuditLogEntry[] };
      setEntries(Array.isArray(data.entries) ? data.entries : []);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [authHeaders, category, orgId, query]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadEntries();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [loadEntries]);

  const renderCategoryIcon = (cat: AuditLogEntry['category']) => {
    if (cat === 'auth') return <LogIn className="w-3.5 h-3.5" />;
    if (cat === 'password') return <KeyRound className="w-3.5 h-3.5" />;
    if (cat === 'reminder') return <Send className="w-3.5 h-3.5" />;
    return <ShieldCheck className="w-3.5 h-3.5" />;
  };

  return (
    <div data-testid="audit-log-panel" className="space-y-3">
      {/* Filter bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {CATEGORY_TABS.map((tab) => {
            const active = category === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategory(tab.id)}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg border transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
          <div className="relative flex-1 sm:w-52">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="بحث في السجل..."
              className="w-full pr-8 pl-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
          </div>
          <button
            type="button"
            aria-label="تحديث سجل التدقيق"
            onClick={() => void loadEntries()}
            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-200"
        >
          {error}
        </div>
      )}

      {!error && entries.length === 0 && !loading ? (
        <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400 space-y-1">
          <History className="w-5 h-5 mx-auto opacity-50" />
          <p>لا توجد أحداث مسجلة مطابقة حالياً.</p>
        </div>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-slate-900 max-h-[52dvh] overflow-y-auto overscroll-contain">
          {entries.map((entry) => {
            const badgeCls =
              entry.status === 'denied'
                ? 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800'
                : entry.status === 'warning'
                ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
                : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800';

            return (
              <div
                key={entry.id}
                className="p-3 flex items-start gap-2.5 text-xs hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
              >
                <span
                  className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 mt-0.5 ${badgeCls}`}
                >
                  {entry.status === 'denied' ? (
                    <ShieldAlert className="w-3.5 h-3.5" />
                  ) : entry.status === 'ok' ? (
                    renderCategoryIcon(entry.category)
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  )}
                </span>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="font-bold text-slate-900 dark:text-slate-100 break-words">
                      {entry.targetLabel}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      {formatAuditTime(entry.timestamp)}
                    </span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-300 break-words leading-relaxed">
                    {entry.summary}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-500 dark:text-slate-400 pt-0.5">
                    <span>الدور: {ROLE_LABELS[entry.actorRole]}</span>
                    {entry.ipMasked && (
                      <span dir="ltr" className="font-mono">
                        IP: {entry.ipMasked}
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
