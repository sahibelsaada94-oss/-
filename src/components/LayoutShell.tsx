import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Award,
  BookOpen,
  Boxes,
  Building2,
  CalendarClock,
  ChevronDown,
  FileSpreadsheet,
  LayoutDashboard,
  Link2,
  LogOut,
  Menu,
  MessageSquareText,
  Moon,
  MoreHorizontal,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Sun,
  TrendingUp,
  Truck,
  Users,
  X,
} from 'lucide-react';
import type {
  BrowserNotificationCategory,
  BrowserNotificationPermission,
  BrowserNotificationPreferences,
  BrowserNotificationRecord,
} from '../lib/browserNotifications';
import { isTabEnabledByModules } from '../lib/erpEngine';
import type { ThemeMode } from '../lib/themePreferences';
import type { CompanionAppMode, ErpModuleKey } from '../types/erp';
import type { Organization, UserRole } from '../types/ledger';
import { NotificationCenterPopover } from './NotificationCenterPopover';
import { OfflineIndicator } from './OfflineIndicator';
import { PWAInstallButton } from './PWAInstallButton';
import {
  QuickSearchModal,
  type QuickSearchNavEntry,
} from './QuickSearchModal';

export type ActiveTab =
  | 'dashboard'
  | 'zatca'
  | 'accounting'
  | 'pos'
  | 'purchases'
  | 'inventory'
  | 'suppliers'
  | 'sales'
  | 'collections'
  | 'reconciliation'
  | 'hr'
  | 'crm_ops'
  | 'analytics'
  | 'integrations'
  | 'settings';

interface LayoutShellProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  organization: Organization;
  organizations: Organization[];
  onSwitchOrg: (orgId: string) => void;
  userRole: UserRole;
  onSwitchRole: (role: UserRole) => void;
  onSignOut?: () => void;
  openAlertsCount: number;
  pendingApprovalsCount?: number;
  primaryActionLabel: string;
  onPrimaryAction: () => void;
  themeMode: ThemeMode;
  onToggleThemeMode: () => void;
  notificationPermission: BrowserNotificationPermission;
  notificationPreferences: BrowserNotificationPreferences;
  notificationRecords: BrowserNotificationRecord[];
  onRequestNotificationPermission: () => Promise<void>;
  onUpdateNotificationPreferences: (
    next: BrowserNotificationPreferences
  ) => void;
  onSendTestNotification: (category?: BrowserNotificationCategory) => void;
  onSelectNotificationRecord: (record: BrowserNotificationRecord) => void;
  onMarkAllNotificationsRead: () => void;
  onClearNotifications: () => void;
  enabledModules?: ErpModuleKey[];
  companionMode?: CompanionAppMode;
  onExitCompanionMode?: () => void;
  onOpenAiCfo?: () => void;
  onOpenApprovals?: () => void;
  children: React.ReactNode;
}

interface NavItemDef {
  id: ActiveTab;
  label: string;
  shortLabel?: string;
  keywords: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface NavGroupDef {
  id: string;
  label: string;
  items: NavItemDef[];
}

const DASHBOARD_ITEM: NavItemDef = {
  id: 'dashboard',
  label: 'لوحة القرارات',
  shortLabel: 'القرارات',
  keywords: 'الرئيسية لوحة قيادة ملخص قرارات dashboard home',
  icon: LayoutDashboard,
};

const NAV_GROUPS: NavGroupDef[] = [
  {
    id: 'finance',
    label: 'المالية والضرائب',
    items: [
      {
        id: 'zatca',
        label: 'الضرائب وزاتكا',
        keywords: 'فاتورة ضريبة قيمة مضافة اقرار دورية qr zatca vat tax',
        icon: ShieldCheck,
      },
      {
        id: 'accounting',
        label: 'المحاسبة والمالية',
        keywords: 'قيود يومية دليل حسابات ميزانية دخل اصول accounting ledger',
        icon: BookOpen,
      },
      {
        id: 'reconciliation',
        label: 'المطابقة البنكية',
        keywords: 'بنك مطابقة كشف حساب ودائع reconciliation bank',
        icon: ArrowLeftRight,
      },
    ],
  },
  {
    id: 'commerce',
    label: 'المبيعات والمخزون',
    items: [
      {
        id: 'pos',
        label: 'نقاط البيع POS',
        shortLabel: 'الكاشير',
        keywords: 'كاشير مبيعات باركود ايصال offline pos cashier',
        icon: ShoppingBag,
      },
      {
        id: 'purchases',
        label: 'فواتير المشتريات',
        shortLabel: 'المشتريات',
        keywords: 'مشتريات فواتير موردين واتساب purchases invoices',
        icon: FileSpreadsheet,
      },
      {
        id: 'inventory',
        label: 'المخزون والمستودعات',
        keywords: 'مستودع مخزون جرد مرتجع اصناف inventory stock warehouse',
        icon: Boxes,
      },
      {
        id: 'suppliers',
        label: 'الموردون وأوامر الشراء',
        keywords: 'مورد امر شراء تكلفة بضاعة cogs suppliers po',
        icon: Truck,
      },
    ],
  },
  {
    id: 'growth',
    label: 'الوكلاء والعمليات',
    items: [
      {
        id: 'sales',
        label: 'وكيل المبيعات',
        keywords: 'مبيعات محادثة واتساب عروض روابط دفع sales agent',
        icon: MessageSquareText,
      },
      {
        id: 'collections',
        label: 'وكيل التحصيل والسيولة',
        shortLabel: 'التحصيل',
        keywords: 'تحصيل ديون سيولة تذكير ايصال تحويل collections cashflow',
        icon: CalendarClock,
      },
      {
        id: 'hr',
        label: 'الموارد البشرية HR',
        keywords: 'موظفين رواتب حضور اجازات hr payroll',
        icon: Users,
      },
      {
        id: 'crm_ops',
        label: 'العملاء والتشغيل',
        keywords: 'عملاء ولاء حملات اوامر عمل crm operations',
        icon: Award,
      },
    ],
  },
  {
    id: 'system',
    label: 'التحليلات والتكاملات',
    items: [
      {
        id: 'analytics',
        label: 'التحليلات والتوسع',
        keywords: 'تقارير تحليلات تنبؤ توسع analytics reports',
        icon: TrendingUp,
      },
      {
        id: 'integrations',
        label: 'التكاملات والتطبيقات',
        keywords: 'سلة زد api واتساب سحابي webhook integrations whatsapp',
        icon: Link2,
      },
      {
        id: 'settings',
        label: 'الإعدادات والتخصيص',
        keywords: 'اعدادات كلمة سر وحدات مظهر settings password',
        icon: Settings,
      },
    ],
  },
];

const ALL_NAV_ITEMS: NavItemDef[] = [
  DASHBOARD_ITEM,
  ...NAV_GROUPS.flatMap((g) => g.items),
];

const ROLE_LABELS: Record<UserRole, string> = {
  owner: 'المالك (صلاحية كاملة)',
  accountant: 'المحاسب (المطابقة والمشتريات)',
  sales_rep: 'موظف المبيعات (المحادثات)',
};

const MOBILE_BOTTOM_TABS: ActiveTab[] = [
  'dashboard',
  'pos',
  'purchases',
  'collections',
];

export function LayoutShell({
  activeTab,
  onSelectTab,
  organization,
  organizations,
  onSwitchOrg,
  userRole,
  onSwitchRole,
  onSignOut,
  openAlertsCount,
  pendingApprovalsCount = 0,
  primaryActionLabel,
  onPrimaryAction,
  themeMode,
  onToggleThemeMode,
  notificationPermission,
  notificationPreferences,
  notificationRecords,
  onRequestNotificationPermission,
  onUpdateNotificationPreferences,
  onSendTestNotification,
  onSelectNotificationRecord,
  onMarkAllNotificationsRead,
  onClearNotifications,
  enabledModules,
  companionMode = 'full_erp',
  onExitCompanionMode,
  onOpenAiCfo,
  onOpenApprovals,
  children,
}: LayoutShellProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Automatically expand the sidebar group containing the active tab
  useEffect(() => {
    const activeGroup = NAV_GROUPS.find((g) =>
      g.items.some((it) => it.id === activeTab)
    );
    if (activeGroup && collapsedGroups[activeGroup.id]) {
      setCollapsedGroups((prev) => ({ ...prev, [activeGroup.id]: false }));
    }
  }, [activeTab]);

  const visibleGroups = useMemo(
    () =>
      NAV_GROUPS.map((group) => ({
        ...group,
        items: group.items.filter((item) =>
          isTabEnabledByModules(item.id, enabledModules)
        ),
      })).filter((g) => g.items.length > 0),
    [enabledModules]
  );

  const visibleNavItems = useMemo(
    () => [DASHBOARD_ITEM, ...visibleGroups.flatMap((g) => g.items)],
    [visibleGroups]
  );

  const quickSearchEntries = useMemo<QuickSearchNavEntry[]>(
    () => [
      {
        id: DASHBOARD_ITEM.id,
        label: DASHBOARD_ITEM.label,
        groupLabel: 'رئيسي',
        keywords: DASHBOARD_ITEM.keywords,
        icon: DASHBOARD_ITEM.icon,
      },
      ...visibleGroups.flatMap((g) =>
        g.items.map((it) => ({
          id: it.id,
          label: it.label,
          groupLabel: g.label,
          keywords: it.keywords,
          icon: it.icon,
        }))
      ),
    ],
    [visibleGroups]
  );

  const currentNav =
    visibleNavItems.find((n) => n.id === activeTab) ||
    ALL_NAV_ITEMS.find((n) => n.id === activeTab) ||
    DASHBOARD_ITEM;

  const handleNavClick = (tab: ActiveTab) => {
    onSelectTab(tab);
    setMobileMenuOpen(false);
  };

  const toggleGroup = (groupId: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  };

  const dashboardBadgeCount = openAlertsCount + pendingApprovalsCount;

  const renderNavButton = (item: NavItemDef, isMobile = false) => {
    const Icon = item.icon;
    const isActive = activeTab === item.id;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => handleNavClick(item.id)}
        className={`w-full flex items-center justify-between px-3 ${
          isMobile ? 'py-2.5 text-sm' : 'py-1.5 text-xs'
        } font-medium rounded-lg transition-colors whitespace-nowrap ${
          isActive
            ? 'bg-emerald-700 text-white'
            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
        }`}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <Icon className="w-4 h-4 shrink-0" />
          <span className="truncate">{item.label}</span>
        </span>
        {item.id === 'dashboard' && dashboardBadgeCount > 0 && (
          <span
            className={`text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded ${
              isActive
                ? 'bg-white/20 text-white'
                : 'text-amber-700 dark:text-amber-400 font-semibold'
            }`}
          >
            {dashboardBadgeCount}
          </span>
        )}
      </button>
    );
  };

  const mobileBottomItems = MOBILE_BOTTOM_TABS.map((id) =>
    visibleNavItems.find((n) => n.id === id)
  ).filter((n): n is NavItemDef => Boolean(n));

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row overflow-x-hidden transition-colors">
      <OfflineIndicator />

      {/* Desktop Sidebar (RTL right side) */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col lg:sticky lg:top-0 lg:h-screen bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800">
        <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
          <span className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
            مدار
          </span>
          <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
            المالية والعمليات
          </span>
        </div>

        {/* Sidebar quick search trigger */}
        <div className="px-3 pt-2.5 pb-1 shrink-0">
          <button
            type="button"
            data-testid="sidebar-quick-search-btn"
            onClick={() => setSearchOpen(true)}
            className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2 transition-colors"
          >
            <span className="inline-flex items-center gap-2">
              <Search className="w-3.5 h-3.5 shrink-0" />
              <span>بحث وانتقال سريع...</span>
            </span>
            <span className="font-mono text-[10px] text-slate-400" dir="ltr">
              ⌘K
            </span>
          </button>
        </div>

        <nav
          aria-label="التنقل الرئيسي"
          className="flex-1 px-3 py-2 space-y-2 overflow-y-auto overscroll-contain"
        >
          {renderNavButton(DASHBOARD_ITEM)}

          {visibleGroups.map((group) => {
            const isCollapsed = Boolean(collapsedGroups[group.id]);
            return (
              <div key={group.id} className="space-y-0.5 pt-1 border-t border-slate-100 dark:border-slate-800/80">
                <button
                  type="button"
                  onClick={() => toggleGroup(group.id)}
                  aria-expanded={!isCollapsed}
                  className="w-full px-2.5 py-1 flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 transition-colors"
                >
                  <span>{group.label}</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform ${
                      isCollapsed ? 'rotate-90' : ''
                    }`}
                  />
                </button>
                {!isCollapsed && (
                  <div className="space-y-0.5">
                    {group.items.map((item) => renderNavButton(item))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        <div className="p-3.5 border-t border-slate-200 dark:border-slate-800 space-y-2 shrink-0">
          <PWAInstallButton />

          <div>
            <label
              htmlFor="org-switcher-desktop"
              className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
            >
              المنشأة النشطة
            </label>
            <select
              id="org-switcher-desktop"
              value={organization.id}
              onChange={(e) => onSwitchOrg(e.target.value)}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            >
              {organizations.map((org) => (
                <option key={org.id} value={org.id}>
                  {org.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="role-switcher-desktop"
              className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1"
            >
              الدور والصلاحية
            </label>
            <select
              id="role-switcher-desktop"
              value={userRole}
              onChange={(e) => onSwitchRole(e.target.value as UserRole)}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            >
              {(Object.keys(ROLE_LABELS) as UserRole[]).map((roleKey) => (
                <option key={roleKey} value={roleKey}>
                  {ROLE_LABELS[roleKey]}
                </option>
              ))}
            </select>
          </div>

          {onSignOut && (
            <button
              type="button"
              data-testid="sign-out-btn-desktop"
              onClick={onSignOut}
              className="w-full py-1.5 px-3 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950/40 dark:hover:text-red-300 border border-slate-200 dark:border-slate-700 rounded-lg inline-flex items-center justify-center gap-2 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              <span>تسجيل الخروج</span>
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="قائمة التنقل"
        >
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] bg-white dark:bg-slate-900 h-full flex flex-col border-l border-slate-200 dark:border-slate-800 z-10">
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
              <span className="text-lg font-bold text-slate-900 dark:text-slate-100">
                مدار
              </span>
              <button
                type="button"
                aria-label="إغلاق القائمة"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <nav className="flex-1 p-3 space-y-2.5 overflow-y-auto overscroll-contain">
              {renderNavButton(DASHBOARD_ITEM, true)}
              {visibleGroups.map((group) => (
                <div
                  key={group.id}
                  className="space-y-1 pt-2 border-t border-slate-100 dark:border-slate-800"
                >
                  <div className="px-2.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {group.label}
                  </div>
                  {group.items.map((item) => renderNavButton(item, true))}
                </div>
              ))}
            </nav>

            <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5 shrink-0">
              <PWAInstallButton />
              <div>
                <label
                  htmlFor="org-switcher-mobile"
                  className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1"
                >
                  المنشأة النشطة
                </label>
                <select
                  id="org-switcher-mobile"
                  value={organization.id}
                  onChange={(e) => {
                    onSwitchOrg(e.target.value);
                    setMobileMenuOpen(false);
                  }}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-100"
                >
                  {organizations.map((org) => (
                    <option key={org.id} value={org.id}>
                      {org.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="role-switcher-mobile"
                  className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1"
                >
                  الدور والصلاحية
                </label>
                <select
                  id="role-switcher-mobile"
                  value={userRole}
                  onChange={(e) => {
                    onSwitchRole(e.target.value as UserRole);
                    setMobileMenuOpen(false);
                  }}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-100"
                >
                  {(Object.keys(ROLE_LABELS) as UserRole[]).map((roleKey) => (
                    <option key={roleKey} value={roleKey}>
                      {ROLE_LABELS[roleKey]}
                    </option>
                  ))}
                </select>
              </div>
              {onSignOut && (
                <button
                  type="button"
                  data-testid="sign-out-btn-mobile"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onSignOut();
                  }}
                  className="w-full py-2 px-3 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950/40 dark:hover:text-red-300 border border-slate-200 dark:border-slate-700 rounded-lg inline-flex items-center justify-center gap-2 transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5 shrink-0" />
                  <span>تسجيل الخروج</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-14 lg:h-16 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-3 sm:px-4 lg:px-8 flex items-center justify-between gap-2 sm:gap-4 lg:gap-8">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              aria-label="فتح قائمة التنقل"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -mr-1 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded-lg"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-sm sm:text-base lg:text-lg font-semibold text-slate-900 dark:text-slate-100 truncate">
              {currentNav.label}
            </h1>
          </div>

          <div className="hidden md:flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 truncate">
            <Building2 className="w-3.5 h-3.5 shrink-0 text-slate-400" />
            <span className="truncate">{organization.name}</span>
            <span aria-hidden="true">·</span>
            <span className="whitespace-nowrap">{ROLE_LABELS[userRole]}</span>
          </div>

          <div className="shrink-0 flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              data-testid="header-quick-search-btn"
              aria-label="بحث سريع"
              title="بحث سريع (Ctrl+K)"
              onClick={() => setSearchOpen(true)}
              className="h-9 px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <Search className="w-4 h-4 shrink-0" />
              <span className="hidden xl:inline">بحث</span>
            </button>

            <button
              type="button"
              aria-label={
                themeMode === 'dark'
                  ? 'التبديل إلى الوضع النهاري'
                  : 'التبديل إلى الوضع المظلم'
              }
              title={
                themeMode === 'dark' ? 'الوضع النهاري' : 'الوضع المظلم'
              }
              onClick={onToggleThemeMode}
              className="h-9 px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              {themeMode === 'dark' ? (
                <Sun className="w-4 h-4 text-amber-400 shrink-0" />
              ) : (
                <Moon className="w-4 h-4 text-slate-600 shrink-0" />
              )}
              <span className="hidden sm:inline">
                {themeMode === 'dark' ? 'نهاري' : 'مظلم'}
              </span>
            </button>

            <NotificationCenterPopover
              permission={notificationPermission}
              preferences={notificationPreferences}
              records={notificationRecords}
              onRequestPermission={onRequestNotificationPermission}
              onUpdatePreferences={onUpdateNotificationPreferences}
              onSendTestNotification={onSendTestNotification}
              onSelectRecord={onSelectNotificationRecord}
              onMarkAllRead={onMarkAllNotificationsRead}
              onClearRecords={onClearNotifications}
            />
            <button
              type="button"
              onClick={onPrimaryAction}
              className="hidden sm:inline-flex items-center px-3.5 py-2 text-xs lg:text-sm font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
            >
              {primaryActionLabel}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 pb-24 lg:p-8 lg:pb-8 max-w-7xl w-full mx-auto min-w-0">
          {companionMode !== 'full_erp' && onExitCompanionMode && (
            <div className="mb-5 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-900 dark:text-emerald-200">
              <span>
                أنت تعمل حالياً في وضع التطبيق المصاحب:{' '}
                <strong>
                  {companionMode === 'pos_offline'
                    ? 'تطبيق نقاط البيع (Offline POS)'
                    : companionMode === 'ess_mobile'
                    ? 'تطبيق الخدمة الذاتية للموظف (ESS)'
                    : companionMode === 'stocktake_mobile'
                    ? 'تطبيق الجرد السريع للمستودعات (Mobile)'
                    : 'تطبيق قارئ الفاتورة الإلكترونية (ZATCA)'}
                </strong>
              </span>
              <button
                type="button"
                onClick={onExitCompanionMode}
                className="px-3 py-1 font-semibold bg-white dark:bg-slate-800 border border-emerald-300 dark:border-emerald-700 rounded-lg hover:bg-emerald-100"
              >
                العودة إلى الإدارة الشاملة
              </button>
            </div>
          )}
          {children}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar (< lg) */}
      <nav
        aria-label="شريط التنقل السريع للجوال"
        data-testid="mobile-bottom-nav"
        className="lg:hidden fixed inset-x-0 bottom-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-t border-slate-200 dark:border-slate-800 grid grid-cols-5 h-16 px-1 pb-[env(safe-area-inset-bottom)]"
      >
        {mobileBottomItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              className={`relative flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
                active
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="truncate max-w-full px-1">
                {item.shortLabel || item.label}
              </span>
              {item.id === 'dashboard' && dashboardBadgeCount > 0 && (
                <span className="absolute top-1.5 left-1/2 -translate-x-5 min-w-[16px] h-4 px-1 rounded-full bg-amber-600 text-white text-[9px] font-bold font-mono flex items-center justify-center tabular-nums">
                  {dashboardBadgeCount}
                </span>
              )}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium text-slate-500 dark:text-slate-400"
        >
          <MoreHorizontal className="w-5 h-5" />
          <span>المزيد</span>
        </button>
      </nav>

      <QuickSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        navEntries={quickSearchEntries}
        onSelectTab={handleNavClick}
        onOpenAiCfo={onOpenAiCfo}
        onOpenApprovals={onOpenApprovals}
        onToggleTheme={onToggleThemeMode}
      />
    </div>
  );
}
