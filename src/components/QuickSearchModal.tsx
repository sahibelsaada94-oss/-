import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckSquare,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { ActiveTab } from './LayoutShell';

export interface QuickSearchNavEntry {
  id: ActiveTab;
  label: string;
  groupLabel: string;
  keywords: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface QuickSearchActionEntry {
  id: string;
  label: string;
  description: string;
  keywords: string;
  icon: React.ComponentType<{ className?: string }>;
  onRun: () => void;
}

interface QuickSearchModalProps {
  open: boolean;
  onClose: () => void;
  navEntries: QuickSearchNavEntry[];
  onSelectTab: (tab: ActiveTab) => void;
  onOpenAiCfo?: () => void;
  onOpenApprovals?: () => void;
  onToggleTheme?: () => void;
}

export function QuickSearchModal({
  open,
  onClose,
  navEntries,
  onSelectTab,
  onOpenAiCfo,
  onOpenApprovals,
  onToggleTheme,
}: QuickSearchModalProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setActiveIndex(0);
      return;
    }
    const timer = window.setTimeout(() => inputRef.current?.focus(), 40);
    return () => window.clearTimeout(timer);
  }, [open]);

  const actions = useMemo<QuickSearchActionEntry[]>(() => {
    const list: QuickSearchActionEntry[] = [];
    if (onOpenAiCfo) {
      list.push({
        id: 'action-ai-cfo',
        label: 'المساعد المالي الذكي (سؤال وجواب)',
        description: 'اسأل عن السيولة، الفواتير، أو اطلب شرح الملاحظات المالية',
        keywords: 'ذكاء اصطناعي مساعد سؤال تحليل انحراف ai cfo copilot',
        icon: Sparkles,
        onRun: onOpenAiCfo,
      });
    }
    if (onOpenApprovals) {
      list.push({
        id: 'action-approvals',
        label: 'سير عمل الاعتمادات متعددة الخطوات',
        description: 'مراجعة واعتماد طلبات الشراء والمصروفات والقيود المالية',
        keywords: 'اعتماد موافقة سير عمل طلب approvals workflow',
        icon: CheckSquare,
        onRun: onOpenApprovals,
      });
    }
    if (onToggleTheme) {
      list.push({
        id: 'action-theme',
        label: 'تبديل المظهر (نهاري / مظلم)',
        description: 'تغيير ألوان الواجهة فوراً',
        keywords: 'مظهر وضع ليلي نهاري مظلم داكن theme dark light',
        icon: ArrowLeft,
        onRun: onToggleTheme,
      });
    }
    return list;
  }, [onOpenAiCfo, onOpenApprovals, onToggleTheme]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matchedActions = actions.filter(
      (a) =>
        !q ||
        a.label.toLowerCase().includes(q) ||
        a.description.toLowerCase().includes(q) ||
        a.keywords.toLowerCase().includes(q)
    );
    const matchedNav = navEntries.filter(
      (n) =>
        !q ||
        n.label.toLowerCase().includes(q) ||
        n.groupLabel.toLowerCase().includes(q) ||
        n.keywords.toLowerCase().includes(q)
    );
    return [
      ...matchedActions.map((a) => ({ kind: 'action' as const, item: a })),
      ...matchedNav.map((n) => ({ kind: 'nav' as const, item: n })),
    ];
  }, [query, actions, navEntries]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const runItem = (idx: number) => {
    const entry = filtered[idx];
    if (!entry) return;
    onClose();
    if (entry.kind === 'action') {
      entry.item.onRun();
    } else {
      onSelectTab(entry.item.id);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[75] flex items-start justify-center pt-[10vh] px-3 bg-slate-950/55 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="البحث السريع في مدار"
      data-testid="quick-search-modal"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden flex flex-col max-h-[72dvh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2.5 shrink-0">
          <Search className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIndex((i) => Math.min(filtered.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIndex((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                runItem(activeIndex);
              }
            }}
            placeholder="ابحث عن صفحة أو إجراء (مثال: زاتكا، نقاط البيع، اعتماد، واتساب)..."
            className="flex-1 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            aria-label="إغلاق البحث السريع"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2 space-y-1">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              لا توجد نتائج مطابقة لـ «{query}»
            </div>
          ) : (
            filtered.map((entry, idx) => {
              const Icon = entry.item.icon;
              const active = idx === activeIndex;
              return (
                <button
                  key={entry.item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => runItem(idx)}
                  className={`w-full text-right px-3 py-2.5 rounded-xl flex items-center justify-between gap-3 transition-colors ${
                    active
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                        entry.kind === 'action'
                          ? 'bg-emerald-700 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">
                        {entry.item.label}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {entry.kind === 'action'
                          ? entry.item.description
                          : entry.item.groupLabel}
                      </div>
                    </div>
                  </div>
                  <ArrowLeft className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/80 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
          <span>استخدم الأسهم للتنقل و Enter للفتح</span>
          <span className="font-mono">Ctrl + K</span>
        </div>
      </div>
    </div>
  );
}
