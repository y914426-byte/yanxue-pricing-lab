'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { GoogleSignIn } from '@/components/google-sign-in';
import {
  LogOut,
  ShieldCheck,
  ChevronDown,
  Sparkles,
  Settings,
  Calculator,
  Calendar as CalendarIcon,
  PackageCheck,
  BookOpen,
  FileText,
  BookMarked,
  Database,
  ClipboardCheck,
  LayoutGrid,
  Compass,
  Layers,
  X,
} from 'lucide-react';
import { PermissionManagementModal } from '@/components/permission-management-modal';
import { DEFAULT_NAV_MODULES, DEFAULT_SITE_CONFIG, type NavModuleItem, type SiteConfig } from '@/lib/site-config';

const ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  sparkles: Sparkles,
  calculator: Calculator,
  calendar: CalendarIcon,
  'clipboard-check': ClipboardCheck,
  'package-check': PackageCheck,
  'book-open': BookOpen,
  'file-text': FileText,
  'book-marked': BookMarked,
  database: Database,
  compass: Compass,
  layers: Layers,
};

export type NavTab =
  | 'overview'
  | 'pricing'
  | 'calendar'
  | 'reviews'
  | 'materials'
  | 'schemes'
  | 'import'
  | 'learning'
  | 'prices'
  | 'ai-planner';

interface GlobalNavProps {
  active?: NavTab;
  extraRight?: React.ReactNode;
  hideCta?: boolean;
}

type UserAccount = {
  displayName: string;
  email: string;
  isQQ?: boolean;
  avatarUrl?: string;
  role?: string;
  department?: string;
  isAdmin?: boolean;
  canEdit?: boolean;
};

const EXEC_GROUP_KEYS = new Set(['calendar', 'materials', 'reviews']);
const PLAN_GROUP_KEYS = new Set(['pricing', 'schemes', 'import', 'prices', 'learning']);
const BUILTIN_KEYS = new Set([
  'overview',
  'ai-planner',
  'calendar',
  'materials',
  'reviews',
  'pricing',
  'schemes',
  'import',
  'prices',
  'learning',
]);

export function GlobalNav({ active = 'overview', extraRight, hideCta = false }: GlobalNavProps) {
  const [account, setAccount] = useState<UserAccount | null>(null);
  const [googleClientId, setGoogleClientId] = useState<string | null>(null);
  const [showGoogleModal, setShowGoogleModal] = useState(false);
  const [siteConfig, setSiteConfig] = useState<SiteConfig>(DEFAULT_SITE_CONFIG);
  const [openDropdown, setOpenDropdown] = useState<'exec' | 'plan' | 'more' | null>(null);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showPermModal, setShowPermModal] = useState(false);
  const [showMobileDrawer, setShowMobileDrawer] = useState(false);
  const [busy, setBusy] = useState(false);

  const navWrapperRef = useRef<HTMLDivElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const mobileNavRef = useRef<HTMLDivElement>(null);

  // 合并后台配置与内置模块：确保兼容旧版配置中缺失 ai-planner 的情况，且尊重后台显隐开关
  const resolvedModules = useMemo(() => {
    const raw = siteConfig.navModules || DEFAULT_NAV_MODULES;
    const hasAiPlanner = raw.some((m) => m.key === 'ai-planner' || m.href === '/ai-planner');
    const merged: NavModuleItem[] = hasAiPlanner
      ? [...raw]
      : [
          ...raw.slice(0, 2),
          DEFAULT_NAV_MODULES.find((m) => m.key === 'ai-planner')!,
          ...raw.slice(2),
        ];

    return merged
      .filter((m) => m.enabled !== false)
      .map((m) => ({
        ...m,
        Icon: ICON_MAP[m.icon] || Sparkles,
      }));
  }, [siteConfig.navModules]);

  const overviewItem = resolvedModules.find((m) => m.key === 'overview');
  const aiPlannerItem = resolvedModules.find((m) => m.key === 'ai-planner' || m.href === '/ai-planner');
  const execItems = resolvedModules.filter((m) => EXEC_GROUP_KEYS.has(m.key));
  const planItems = resolvedModules.filter((m) => PLAN_GROUP_KEYS.has(m.key));
  const customItems = resolvedModules.filter((m) => !BUILTIN_KEYS.has(m.key));

  // 移动端胶囊导航：把 AI 研学策划固定排在第 3 位
  const mobileOrderedItems = useMemo(() => {
    const list = [...resolvedModules];
    const aiIdx = list.findIndex((m) => m.key === 'ai-planner' || m.href === '/ai-planner');
    if (aiIdx > -1 && list.length >= 3) {
      const [ai] = list.splice(aiIdx, 1);
      list.splice(2, 0, ai);
    }
    return list;
  }, [resolvedModules]);

  const fetchAccount = async () => {
    try {
      const res = await fetch('/api/account', { cache: 'no-store' });
      const data = (await res.json()) as {
        clientId?: string;
        user?: UserAccount;
      };
      if (typeof data?.clientId === 'string' && data.clientId) {
        setGoogleClientId(data.clientId);
      }
      if (res.ok && data?.user) {
        setAccount(data.user);
      } else {
        setAccount(null);
      }
    } catch {
      setAccount(null);
    }
  };

  useEffect(() => {
    void fetchAccount();
    fetch('/api/site-config', { cache: 'no-store' })
      .then(async (res) => {
        const data = (await res.json()) as { config?: SiteConfig };
        if (res.ok && data?.config) {
          setSiteConfig(data.config);
          if (data.config.updatedAt && typeof document !== 'undefined') {
            document.title = `${data.config.brandName} · ${data.config.workbenchTitle}`;
          }
        }
      })
      .catch(() => {});
  }, []);

  // 点击外部或按 Escape 自动收起下拉菜单
  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (openDropdown && navWrapperRef.current && !navWrapperRef.current.contains(target)) {
        setOpenDropdown(null);
      }
      if (showUserMenu && userMenuRef.current && !userMenuRef.current.contains(target)) {
        setShowUserMenu(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenDropdown(null);
        setShowUserMenu(false);
        setShowMobileDrawer(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openDropdown, showUserMenu]);

  // 移动端横向滑动标签自动居中
  useEffect(() => {
    if (mobileNavRef.current) {
      const activeEl = mobileNavRef.current.querySelector('[data-active="true"]') as HTMLElement | null;
      activeEl?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
    }
  }, [active]);

  const handleSignOut = async () => {
    setBusy(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
      setAccount(null);
      setShowUserMenu(false);
      window.location.reload();
    } catch {
      alert('退出登录失败，请重试');
    } finally {
      setBusy(false);
    }
  };

  const showDefaultCta = !hideCta && active !== 'calendar';
  const isExecActive = EXEC_GROUP_KEYS.has(active);
  const isPlanActive = PLAN_GROUP_KEYS.has(active);

  return (
    <header className="global-topbar relative z-40">
      {siteConfig.announcementEnabled && siteConfig.announcementText.trim() && (
        <div
          className={`px-4 py-1.5 text-center text-xs font-semibold border-b ${
            siteConfig.announcementType === 'warning'
              ? 'bg-amber-50 text-amber-900 border-amber-200'
              : siteConfig.announcementType === 'success'
              ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
              : 'bg-[#183325] text-white border-[#183325]'
          }`}
        >
          {siteConfig.announcementText}
        </div>
      )}

      {/* 顶部主行：品牌 + 4组精简导航 + 右侧操作区 */}
      <div className="global-topbar-inner">
        {/* 品牌 */}
        <a
          className="global-brand group flex-shrink-0"
          href="/"
          title={`返回${siteConfig.brandName}首页`}
        >
          <span className="global-brand-mark relative overflow-hidden group-hover:scale-105 transition-transform w-8 h-8 sm:w-9 sm:h-9 text-xs sm:text-base">
            {siteConfig.brandMark || '耕'}
          </span>
          <div className="global-brand-text">
            <strong className="text-[14px] sm:text-[15px] whitespace-nowrap">
              {siteConfig.brandName}
            </strong>
            <small className="hidden sm:block">数字化运营工作台 · OPERATIONS HUB</small>
          </div>
        </a>

        {/* 桌面端精简 4 项分组导航（绝不截断、无需横向滚动） */}
        <nav
          ref={navWrapperRef}
          className="hidden md:flex items-center gap-1.5 flex-1 min-w-0 mx-3"
          aria-label="全局主导航"
        >
          {/* 1. 运营总览 */}
          {overviewItem && (
            <a
              href={overviewItem.href}
              className={`global-nav-link ${active === 'overview' ? 'active' : ''}`}
            >
              {overviewItem.label}
            </a>
          )}

          {/* 2. 排期执行（活动日历 / 物资中心 / 活动复盘库） */}
          {execItems.length > 0 && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenDropdown((prev) => (prev === 'exec' ? null : 'exec'))}
                aria-expanded={openDropdown === 'exec'}
                className={`global-nav-link inline-flex items-center gap-1 ${
                  isExecActive ? 'active' : ''
                }`}
              >
                <span>排期执行</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-[#7e7e7d] transition-transform ${
                    openDropdown === 'exec' ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {openDropdown === 'exec' && (
                <div className="absolute left-0 mt-2 w-60 rounded-[12px] bg-white border border-[#e5d5c3] p-1.5 shadow-xl z-50 space-y-0.5">
                  {execItems.map((item) => {
                    const Icon = item.Icon;
                    const isItemActive = active === item.key;
                    return (
                      <a
                        key={item.id || item.key}
                        href={item.href}
                        onClick={() => setOpenDropdown(null)}
                        className={`flex items-start gap-2.5 px-3 py-2 rounded-[8px] transition-colors ${
                          isItemActive
                            ? 'bg-[#f2f0ed] text-[#121212]'
                            : 'text-[#343433] hover:bg-[#fbfaf9]'
                        }`}
                      >
                        <Icon className="w-4 h-4 text-[#27563c] flex-shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#121212]">{item.label}</div>
                          {item.desc && (
                            <div className="text-[11px] text-[#7e7e7d] truncate">{item.desc}</div>
                          )}
                        </div>
                      </a>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* 3. AI 研学策划（固定在第 3 位：含内外知识库、小红书导入与公文导出） */}
          {aiPlannerItem && (
            <a
              href={aiPlannerItem.href}
              className={`global-nav-link inline-flex items-center gap-1.5 ${
                active === 'ai-planner' ? 'active' : ''
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 text-[#27563c]" />
              <span>{aiPlannerItem.label}</span>
            </a>
          )}

          {/* 4. 方案与定价（研学定价台 / 研学方案库 / 方案导入 / 价格数据库 / 成本知识库） */}
          {planItems.length > 0 && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenDropdown((prev) => (prev === 'plan' ? null : 'plan'))}
                aria-expanded={openDropdown === 'plan'}
                className={`global-nav-link inline-flex items-center gap-1 ${
                  isPlanActive ? 'active' : ''
                }`}
              >
                <span>方案与定价</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-[#7e7e7d] transition-transform ${
                    openDropdown === 'plan' ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {openDropdown === 'plan' && (
                <div className="absolute left-0 mt-2 w-64 rounded-[12px] bg-white border border-[#e5d5c3] p-1.5 shadow-xl z-50 space-y-0.5">
                  {planItems.map((item) => {
                    const Icon = item.Icon;
                    const isItemActive = active === item.key;
                    return (
                      <a
                        key={item.id || item.key}
                        href={item.href}
                        onClick={() => setOpenDropdown(null)}
                        className={`flex items-start gap-2.5 px-3 py-2 rounded-[8px] transition-colors ${
                          isItemActive
                            ? 'bg-[#f2f0ed] text-[#121212]'
                            : 'text-[#343433] hover:bg-[#fbfaf9]'
                        }`}
                      >
                        <Icon className="w-4 h-4 text-[#d48f00] flex-shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#121212]">{item.label}</div>
                          {item.desc && (
                            <div className="text-[11px] text-[#7e7e7d] truncate">{item.desc}</div>
                          )}
                        </div>
                      </a>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* 5. 后台自定义扩展模块（仅当管理员手动新增自定义模块时出现） */}
          {customItems.length > 0 && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenDropdown((prev) => (prev === 'more' ? null : 'more'))}
                aria-expanded={openDropdown === 'more'}
                className="global-nav-link inline-flex items-center gap-1"
              >
                <span>扩展模块</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-[#7e7e7d] transition-transform ${
                    openDropdown === 'more' ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {openDropdown === 'more' && (
                <div className="absolute left-0 mt-2 w-56 rounded-[12px] bg-white border border-[#e5d5c3] p-1.5 shadow-xl z-50 space-y-0.5">
                  {customItems.map((item) => {
                    const Icon = item.Icon;
                    return (
                      <a
                        key={item.id || item.key}
                        href={item.href}
                        onClick={() => setOpenDropdown(null)}
                        className="flex items-start gap-2.5 px-3 py-2 rounded-[8px] text-[#343433] hover:bg-[#fbfaf9] transition-colors"
                      >
                        <Icon className="w-4 h-4 text-[#7e7e7d] flex-shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#121212]">{item.label}</div>
                          {item.desc && (
                            <div className="text-[11px] text-[#7e7e7d] truncate">{item.desc}</div>
                          )}
                        </div>
                      </a>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </nav>

        {/* 顶栏右侧快捷操作区 */}
        <div className="global-topbar-actions flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
          {extraRight}

          {/* 后台管理入口：一键直达 /admin */}
          <a
            href="/admin"
            className="inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 rounded-full bg-[#f6f4ef] hover:bg-[#ede9e2] text-[#121212] border border-[#e5d5c3] font-semibold text-xs transition-all whitespace-nowrap hover:scale-[1.02]"
            title="进入后台管理系统"
          >
            <Settings className="w-3.5 h-3.5 text-[#27563c]" />
            <span className="hidden sm:inline">后台管理</span>
            <span className="sm:hidden">后台</span>
          </a>

          {/* 排期按钮 */}
          {showDefaultCta && (
            <a
              className="global-btn-cta btn-dark-pill text-xs px-2.5 sm:px-4 py-1.5 sm:py-2 whitespace-nowrap"
              href="/yanxue-calendar?action=new"
              title="排期并安排新活动"
              style={{ backgroundColor: '#121212', color: '#ffffff' }}
            >
              <span style={{ color: '#ffffff' }}>＋</span>
              <span className="hidden sm:inline" style={{ color: '#ffffff' }}>
                排期新活动
              </span>
              <span className="sm:hidden" style={{ color: '#ffffff' }}>
                排期
              </span>
            </a>
          )}

          {/* 全局账号状态与 Google 登录中心 */}
          {account ? (
            <div className="relative" ref={userMenuRef}>
              <button
                type="button"
                onClick={() => setShowUserMenu(!showUserMenu)}
                className="flex items-center gap-1.5 p-1 pr-2 rounded-[8px] sm:rounded-[10px] border border-[#e5d5c3] bg-white hover:bg-[#f6f4ef] transition-all text-xs"
                title="查看当前登录账号"
              >
                {account.avatarUrl ? (
                  <img
                    src={account.avatarUrl}
                    alt={account.displayName}
                    className="w-5 h-5 sm:w-6 sm:h-6 rounded-full object-cover border border-[#e5d5c3]"
                  />
                ) : (
                  <div className="w-5 h-5 sm:w-6 sm:h-6 rounded-full bg-[#121212] text-white flex items-center justify-center text-[10px] sm:text-[11px] font-bold">
                    {account.displayName.slice(0, 1)}
                  </div>
                )}
                <span className="font-bold text-[#121212] max-w-[60px] sm:max-w-[90px] truncate hidden xs:inline">
                  {account.displayName}
                </span>
                <ChevronDown className="w-3 h-3 text-[#7e7e7d]" />
              </button>

              {showUserMenu && (
                <div
                  className="absolute right-0 mt-2 w-72 bg-[#ffffff] rounded-[10px] border border-[#e5d5c3] p-4 space-y-3 animate-in fade-in z-50 text-xs shadow-xl"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center gap-3 pb-3 border-b border-[#f2f0ed]">
                    {account.avatarUrl ? (
                      <img
                        src={account.avatarUrl}
                        alt={account.displayName}
                        className="w-10 h-10 rounded-full object-cover border border-[#e5d5c3]"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-[#121212] text-white flex items-center justify-center font-bold text-sm">
                        {account.displayName.slice(0, 1)}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <strong className="block text-sm font-bold text-[#121212] truncate">
                        {account.displayName}
                      </strong>
                      <span className="text-[11px] text-[#7e7e7d] truncate block">
                        {account.email}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1.5 text-[11px] text-[#474645] bg-[#f2f0ed] p-2.5 rounded-[10px] border border-[#e5d5c3]/60">
                    <div className="flex justify-between items-center">
                      <span className="text-[#7e7e7d]">账号通道：</span>
                      <span className="font-bold text-[#121212]">🌐 Google 账户</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-[#7e7e7d]">所属部门：</span>
                      <span className="font-bold text-[#121212]">
                        {account.department || '研学项目组'}
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-[#7e7e7d]">系统权限：</span>
                      <span
                        className={`font-bold ${
                          account.isAdmin ? 'text-[#d48f00]' : 'text-[#008f55]'
                        }`}
                      >
                        {account.isAdmin
                          ? '★ 系统主管理员'
                          : account.canEdit
                          ? '✓ 团队编辑人员'
                          : '只读查看人员'}
                      </span>
                    </div>
                  </div>

                  {account.isAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowUserMenu(false);
                        setShowPermModal(true);
                      }}
                      className="w-full py-2.5 px-3 text-left rounded-[10px] bg-[#f6f4ef] hover:bg-[#ede9e2] text-[#121212] font-bold text-xs border border-[#e5d5c3] transition-colors flex items-center justify-between"
                    >
                      <span className="flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-[#d48f00]" />
                        配置团队成员与编辑权限
                      </span>
                      <span className="text-[10px] bg-[#ffbb26]/30 text-[#9a6700] px-1.5 py-0.5 rounded-[4px] font-bold">
                        管理
                      </span>
                    </button>
                  )}

                  <div className="pt-1 flex gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleSignOut}
                      className="w-full py-2 text-center rounded-full border border-[#ff2b3a]/30 text-[#ff2b3a] hover:bg-[#ff2b3a]/10 font-semibold transition-colors flex items-center justify-center gap-1.5"
                    >
                      <LogOut className="w-3.5 h-3.5" /> 退出并切换账号
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowGoogleModal(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white hover:bg-[#f6f4ef] text-[#121212] border border-[#e5d5c3] font-semibold text-xs transition-all whitespace-nowrap"
              title="使用 Google 账号登录"
            >
              <span>Google 登录</span>
            </button>
          )}

          {/* 手机端全部功能抽屉开关 */}
          <button
            type="button"
            onClick={() => setShowMobileDrawer(!showMobileDrawer)}
            className="md:hidden inline-flex items-center justify-center w-8 h-8 rounded-full bg-[#f6f4ef] hover:bg-[#ede9e2] border border-[#e5d5c3] text-[#121212] transition-colors ml-0.5"
            title={showMobileDrawer ? '收起功能菜单' : '查看全部业务功能'}
            aria-label="切换移动端功能菜单"
          >
            {showMobileDrawer ? (
              <X className="w-4 h-4 text-[#121212]" />
            ) : (
              <LayoutGrid className="w-4 h-4 text-[#121212]" />
            )}
          </button>
        </div>
      </div>

      {/* 手机端第二行：横向胶囊导航（第3位固定为 AI 研学策划） */}
      <div className="md:hidden border-t border-[#f2f0ed] bg-[#fbfaf9] relative overflow-hidden">
        <div
          ref={mobileNavRef}
          className="flex items-center gap-1.5 px-3 py-2 overflow-x-auto no-scrollbar scroll-smooth"
          style={{ WebkitOverflowScrolling: 'touch' }}
        >
          {mobileOrderedItems.map((item) => {
            const isActive = active === item.key;
            return (
              <a
                key={item.id || item.key}
                href={item.href}
                data-active={isActive ? 'true' : 'false'}
                className={`whitespace-nowrap px-3.5 py-1 rounded-full text-xs font-semibold flex-shrink-0 transition-all ${
                  isActive
                    ? 'bg-[#121212] text-white border border-[#121212] shadow-xs'
                    : 'bg-[#f2f0ed] text-[#474645] border border-[#e5d5c3]/50 hover:bg-[#ede9e2]'
                }`}
                style={isActive ? { backgroundColor: '#121212', color: '#ffffff' } : {}}
              >
                <span style={isActive ? { color: '#ffffff' } : {}}>{item.label}</span>
              </a>
            );
          })}
        </div>
      </div>

      {/* 手机端功能分组抽屉 */}
      {showMobileDrawer && (
        <div
          className="md:hidden fixed inset-x-0 top-[96px] bottom-0 bg-[#121212]/35 backdrop-blur-xs z-50 animate-in fade-in"
          onClick={() => setShowMobileDrawer(false)}
        >
          <div
            className="bg-[#fbfaf9] border-b border-[#e5d5c3] p-4 max-h-[80vh] overflow-y-auto space-y-4 shadow-2xl rounded-b-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {[
              {
                title: '核心工作台',
                list: [overviewItem, aiPlannerItem].filter(Boolean) as typeof resolvedModules,
              },
              { title: '排期执行', list: execItems },
              { title: '方案与定价', list: planItems },
              ...(customItems.length > 0 ? [{ title: '扩展模块', list: customItems }] : []),
            ]
              .filter((grp) => grp.list.length > 0)
              .map((grp) => (
                <div key={grp.title} className="space-y-2">
                  <div className="text-[11px] font-bold text-[#7e7e7d] uppercase tracking-wider">
                    {grp.title}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {grp.list.map((item) => {
                      const Icon = item.Icon;
                      const isActive = active === item.key;
                      return (
                        <a
                          key={item.id || item.key}
                          href={item.href}
                          onClick={() => setShowMobileDrawer(false)}
                          className={`p-3 rounded-xl border flex flex-col justify-between transition-all ${
                            isActive
                              ? 'bg-white border-[#121212] shadow-sm'
                              : 'bg-[#ffffff] border-[#e5d5c3] hover:border-[#121212]'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <div
                              className={`w-7 h-7 rounded-lg flex items-center justify-center ${
                                isActive
                                  ? 'bg-[#121212] text-white'
                                  : 'bg-[#f2f0ed] text-[#121212]'
                              }`}
                            >
                              <Icon className="w-4 h-4" />
                            </div>
                            <span className="text-xs font-bold text-[#121212]">{item.label}</span>
                          </div>
                          <p className="text-[10px] text-[#7e7e7d] mt-1.5 line-clamp-1">
                            {item.desc}
                          </p>
                        </a>
                      );
                    })}
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      <PermissionManagementModal
        isOpen={showPermModal}
        onClose={() => setShowPermModal(false)}
        onUpdated={fetchAccount}
      />

      {showGoogleModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-xs"
          onClick={() => setShowGoogleModal(false)}
        >
          <div
            className="w-full max-w-sm bg-white rounded-2xl border border-[#e5d5c3] p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-[#121212]">Google 账号登录</h3>
              <button
                type="button"
                onClick={() => setShowGoogleModal(false)}
                className="p-1 rounded-lg text-[#7e7e7d] hover:text-[#121212] hover:bg-[#f2f0ed]"
                aria-label="关闭登录弹窗"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#7e7e7d]">
              请使用您的 Google 账号登录{siteConfig.brandName}工作台。
            </p>
            {googleClientId ? (
              <div className="flex justify-center py-2">
                <GoogleSignIn
                  clientId={googleClientId}
                  onSuccess={() => {
                    setShowGoogleModal(false);
                    void fetchAccount();
                  }}
                />
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                暂未配置 Google 登录（GOOGLE_CLIENT_ID）。
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
