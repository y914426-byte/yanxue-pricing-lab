'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { QQSignIn } from '@/components/qq-sign-in';
import {
  LogOut,
  ShieldCheck,
  ChevronDown,
  LayoutDashboard,
  Calculator,
  Calendar as CalendarIcon,
  PackageCheck,
  BookOpen,
  FileText,
  BookMarked,
  Database,
  ClipboardCheck,
  LayoutGrid,
  Search,
  Plus,
  X,
  Settings,
} from 'lucide-react';
import { PermissionManagementModal } from '@/components/permission-management-modal';
import { DEFAULT_SITE_CONFIG, type SiteConfig } from '@/lib/site-config';
import {
  ALL_NAV_ITEMS,
  MORE_NAV_ITEMS,
  PRIMARY_NAV_ITEMS,
  isMoreNavTab,
  matchNavItems,
  matchQuickActions,
  type NavTab,
} from '@/lib/workbench-nav';

export type { NavTab };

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

const NAV_ICONS: Record<NavTab, React.ComponentType<{ className?: string }>> = {
  overview: LayoutDashboard,
  pricing: Calculator,
  calendar: CalendarIcon,
  reviews: ClipboardCheck,
  materials: PackageCheck,
  schemes: BookOpen,
  import: FileText,
  learning: BookMarked,
  prices: Database,
};

export function GlobalNav({ active = 'overview', extraRight, hideCta = false }: GlobalNavProps) {
  const [account, setAccount] = useState<UserAccount | null>(null);
  const [siteConfig, setSiteConfig] = useState<SiteConfig>(DEFAULT_SITE_CONFIG);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showMobileDrawer, setShowMobileDrawer] = useState(false);
  const [showPermModal, setShowPermModal] = useState(false);
  const [showCommand, setShowCommand] = useState(false);
  const [commandQuery, setCommandQuery] = useState('');
  const [busy, setBusy] = useState(false);

  const moreMenuRef = useRef<HTMLDivElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const mobileNavRef = useRef<HTMLDivElement>(null);
  const commandInputRef = useRef<HTMLInputElement>(null);

  const fetchAccount = async () => {
    try {
      const res = await fetch('/api/account', { cache: 'no-store' });
      const data = (await res.json()) as { user?: UserAccount };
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
    let activeReq = true;
    fetch('/api/account', { cache: 'no-store' })
      .then(async (res) => {
        const data = (await res.json()) as { user?: UserAccount };
        if (activeReq) {
          setAccount(res.ok && data?.user ? data.user : null);
        }
      })
      .catch(() => {
        if (activeReq) setAccount(null);
      });
    fetch('/api/site-config', { cache: 'no-store' })
      .then(async (res) => {
        const data = (await res.json()) as { config?: SiteConfig };
        if (activeReq && res.ok && data?.config) {
          setSiteConfig(data.config);
        }
      })
      .catch(() => {
        // 保持默认站点配置
      });
    return () => {
      activeReq = false;
    };
  }, []);

  const openCommandPalette = () => {
    setCommandQuery('');
    setShowMoreMenu(false);
    setShowUserMenu(false);
    setShowCommand(true);
  };

  // 全局 ⌘K / Ctrl+K 快捷跳转与 Escape 关闭弹层
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowCommand((prev) => {
          if (!prev) {
            setCommandQuery('');
            setShowMoreMenu(false);
            setShowUserMenu(false);
          }
          return !prev;
        });
      } else if (e.key === 'Escape') {
        setShowCommand(false);
        setShowMoreMenu(false);
        setShowUserMenu(false);
        setShowMobileDrawer(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // 点击外部自动收起下拉菜单
  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (showMoreMenu && moreMenuRef.current && !moreMenuRef.current.contains(target)) {
        setShowMoreMenu(false);
      }
      if (showUserMenu && userMenuRef.current && !userMenuRef.current.contains(target)) {
        setShowUserMenu(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [showMoreMenu, showUserMenu]);

  // 打开命令面板时自动聚焦输入框
  useEffect(() => {
    if (showCommand) {
      const timer = setTimeout(() => commandInputRef.current?.focus(), 0);
      return () => clearTimeout(timer);
    }
  }, [showCommand]);

  // 移动端横向导航自动居中当前项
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
  const moreActive = isMoreNavTab(active);
  const activeMoreItem = moreActive ? MORE_NAV_ITEMS.find((item) => item.key === active) : null;

  const matchedNavs = matchNavItems(commandQuery);
  const matchedActions = matchQuickActions(commandQuery);

  return (
    <header className="global-topbar relative z-40" data-testid="global-nav">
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
      <div className="global-topbar-inner">
        {/* 品牌标识 */}
        <Link
          className="global-brand group flex-shrink-0"
          href="/"
          aria-label={`${siteConfig.brandName}首页`}
          data-nav-key="brand"
        >
          <span className="global-brand-mark relative overflow-hidden group-hover:scale-105 transition-transform w-8 h-8 text-sm">
            {siteConfig.brandMark || '耕'}
          </span>
          <strong className="text-[14px] sm:text-[15px] font-bold tracking-tight text-[#121212] whitespace-nowrap">
            {siteConfig.brandName}
          </strong>
        </Link>

        {/* 桌面端主导航（6 个核心模块 + 更多菜单，零溢出截断） */}
        <nav
          className="hidden md:flex items-center gap-1 flex-1 min-w-0 mx-3"
          aria-label="主导航"
        >
          {PRIMARY_NAV_ITEMS.map((item) => {
            const isActive = active === item.key;
            return (
              <Link
                key={item.key}
                href={item.href}
                data-nav-key={item.key}
                aria-current={isActive ? 'page' : undefined}
                className={`global-nav-link ${isActive ? 'active' : ''}`}
              >
                {item.shortLabel}
              </Link>
            );
          })}

          {/* 更多工具菜单 */}
          <div className="relative" ref={moreMenuRef}>
            <button
              type="button"
              onClick={() => setShowMoreMenu((prev) => !prev)}
              aria-expanded={showMoreMenu}
              aria-haspopup="menu"
              data-testid="nav-more-trigger"
              className={`global-nav-link inline-flex items-center gap-1 ${moreActive ? 'active' : ''}`}
            >
              <span>{activeMoreItem ? activeMoreItem.shortLabel : '更多'}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-[#7e7e7d] transition-transform ${showMoreMenu ? 'rotate-180' : ''}`}
              />
            </button>

            {showMoreMenu && (
              <div
                role="menu"
                className="absolute left-0 mt-1.5 w-44 rounded-[10px] bg-white border border-[#e5d5c3] p-1.5 shadow-lg z-50"
              >
                {MORE_NAV_ITEMS.map((item) => {
                  const Icon = NAV_ICONS[item.key];
                  const isActive = active === item.key;
                  return (
                    <Link
                      key={item.key}
                      role="menuitem"
                      href={item.href}
                      data-nav-key={item.key}
                      aria-current={isActive ? 'page' : undefined}
                      onClick={() => setShowMoreMenu(false)}
                      className={`flex items-center gap-2.5 px-2.5 py-2 rounded-[7px] text-xs font-medium transition-colors ${
                        isActive
                          ? 'bg-[#f2f0ed] text-[#121212] font-semibold'
                          : 'text-[#474645] hover:bg-[#fbfaf9] hover:text-[#121212]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 text-[#7e7e7d]" />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </nav>

        {/* 顶栏右侧操作区 */}
        <div className="global-topbar-actions flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
          {extraRight}

          {/* 全局快捷搜索触发器 */}
          <button
            type="button"
            onClick={openCommandPalette}
            data-testid="command-palette-trigger"
            aria-label="快捷跳转 (Ctrl+K)"
            className="hidden lg:inline-flex items-center gap-2 h-8 px-2.5 rounded-full bg-[#f6f4ef] hover:bg-[#ede9e2] border border-[#e5d5c3] text-xs text-[#7e7e7d] hover:text-[#121212] transition-colors"
          >
            <Search className="w-3.5 h-3.5" />
            <kbd className="font-mono text-[10px] px-1 py-0.5 rounded bg-white border border-[#e5d5c3] text-[#474645]">
              Ctrl K
            </kbd>
          </button>

          {account?.isAdmin && (
            <>
              <Link
                href="/admin"
                data-testid="admin-console-link"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[#183325] hover:bg-[#234935] text-white font-semibold text-xs transition-colors"
                aria-label="进入后台管理系统"
              >
                <Settings className="w-3.5 h-3.5 text-emerald-200" />
                <span className="hidden sm:inline">后台管理</span>
              </Link>
              <button
                type="button"
                onClick={() => setShowPermModal(true)}
                data-testid="team-permissions-btn"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-[#f6f4ef] hover:bg-[#ede9e2] text-[#121212] border border-[#e5d5c3] font-semibold text-xs transition-colors"
                aria-label="团队权限"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-[#d48f00]" />
                <span className="hidden sm:inline">权限</span>
              </button>
            </>
          )}

          {showDefaultCta && (
            <Link
              className="global-btn-cta btn-dark-pill text-xs px-3 sm:px-3.5 py-1.5 whitespace-nowrap"
              href="/yanxue-calendar?action=new"
              data-testid="quick-schedule-cta"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">排期新活动</span>
              <span className="sm:hidden">排期</span>
            </Link>
          )}

          {/* 账号菜单 */}
          {account ? (
            <div className="relative" ref={userMenuRef}>
              <button
                type="button"
                onClick={() => setShowUserMenu((prev) => !prev)}
                aria-expanded={showUserMenu}
                aria-label="账号菜单"
                data-testid="user-menu-trigger"
                className="flex items-center gap-1.5 p-1 pr-2 rounded-[8px] border border-[#e5d5c3] bg-white hover:bg-[#f6f4ef] transition-colors text-xs"
              >
                {account.avatarUrl ? (
                  <img
                    src={account.avatarUrl}
                    alt={account.displayName}
                    className="w-5 h-5 sm:w-6 sm:h-6 rounded-full object-cover border border-[#e5d5c3]"
                  />
                ) : (
                  <div className="w-5 h-5 sm:w-6 sm:h-6 rounded-full bg-[#121212] text-white flex items-center justify-center text-[10px] font-bold">
                    {account.displayName.slice(0, 1)}
                  </div>
                )}
                <span className="font-semibold text-[#121212] max-w-[72px] truncate hidden sm:inline">
                  {account.displayName}
                </span>
                <ChevronDown className="w-3 h-3 text-[#7e7e7d]" />
              </button>

              {showUserMenu && (
                <div className="absolute right-0 mt-2 w-64 bg-white rounded-[10px] border border-[#e5d5c3] p-3.5 space-y-3 z-50 text-xs shadow-xl">
                  <div className="flex items-center gap-2.5 pb-2.5 border-b border-[#f2f0ed]">
                    {account.avatarUrl ? (
                      <img
                        src={account.avatarUrl}
                        alt={account.displayName}
                        className="w-9 h-9 rounded-full object-cover border border-[#e5d5c3]"
                      />
                    ) : (
                      <div className="w-9 h-9 rounded-full bg-[#121212] text-white flex items-center justify-center font-bold text-sm">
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

                  <dl className="space-y-1.5 text-[11px] bg-[#fbfaf9] p-2.5 rounded-[8px] border border-[#f2f0ed]">
                    <div className="flex justify-between">
                      <dt className="text-[#7e7e7d]">部门</dt>
                      <dd className="font-semibold text-[#121212]">
                        {account.department || '研学项目组'}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[#7e7e7d]">权限</dt>
                      <dd className={`font-semibold ${account.isAdmin ? 'text-[#d48f00]' : 'text-[#008f55]'}`}>
                        {account.isAdmin ? '管理员' : account.canEdit ? '编辑' : '只读'}
                      </dd>
                    </div>
                  </dl>

                  {account.isAdmin && (
                    <div className="space-y-1.5">
                      <Link
                        href="/admin"
                        onClick={() => setShowUserMenu(false)}
                        className="w-full py-2 px-3 text-left rounded-[8px] bg-[#183325] hover:bg-[#234935] text-white font-semibold text-xs transition-colors flex items-center gap-2"
                      >
                        <Settings className="w-3.5 h-3.5 text-emerald-200" />
                        <span>进入后台管理系统</span>
                      </Link>
                      <button
                        type="button"
                        onClick={() => {
                          setShowUserMenu(false);
                          setShowPermModal(true);
                        }}
                        className="w-full py-2 px-3 text-left rounded-[8px] bg-[#f6f4ef] hover:bg-[#ede9e2] text-[#121212] font-semibold text-xs border border-[#e5d5c3] transition-colors flex items-center gap-2"
                      >
                        <ShieldCheck className="w-3.5 h-3.5 text-[#d48f00]" />
                        <span>团队权限设置</span>
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSignOut}
                    className="w-full py-2 text-center rounded-full border border-[#ff2b3a]/30 text-[#ff2b3a] hover:bg-[#ff2b3a]/10 font-semibold transition-colors flex items-center justify-center gap-1.5"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>退出登录</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <QQSignIn theme="compact" text="登录" onSuccess={fetchAccount} />
          )}

          {/* 移动端全部模块抽屉按钮 */}
          <button
            type="button"
            onClick={() => setShowMobileDrawer((prev) => !prev)}
            className="md:hidden inline-flex items-center justify-center w-8 h-8 rounded-full bg-[#f6f4ef] hover:bg-[#ede9e2] border border-[#e5d5c3] text-[#121212] transition-colors"
            aria-label="切换导航菜单"
            aria-expanded={showMobileDrawer}
          >
            {showMobileDrawer ? <X className="w-4 h-4" /> : <LayoutGrid className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* 移动端横向快捷导航 */}
      <div className="md:hidden border-t border-[#f2f0ed] bg-[#fbfaf9]">
        <div
          ref={mobileNavRef}
          className="flex items-center gap-1.5 px-3 py-2 overflow-x-auto no-scrollbar scroll-smooth"
        >
          {ALL_NAV_ITEMS.map((item) => {
            const isActive = active === item.key;
            return (
              <Link
                key={item.key}
                href={item.href}
                data-active={isActive ? 'true' : 'false'}
                data-nav-key={item.key}
                aria-current={isActive ? 'page' : undefined}
                className={`whitespace-nowrap px-3 py-1 rounded-full text-xs font-semibold flex-shrink-0 transition-colors ${
                  isActive
                    ? 'btn-dark-pill border border-[#121212]'
                    : 'bg-[#f2f0ed] text-[#474645] border border-[#e5d5c3]/50'
                }`}
              >
                {item.shortLabel}
              </Link>
            );
          })}
        </div>
      </div>

      {/* 移动端模块网格抽屉 */}
      {showMobileDrawer && (
        <div className="md:hidden fixed inset-x-0 top-[96px] bottom-0 z-50">
          <button
            type="button"
            aria-label="关闭导航抽屉"
            onClick={() => setShowMobileDrawer(false)}
            className="absolute inset-0 bg-[#121212]/30 backdrop-blur-xs"
          />
          <div className="relative bg-[#fbfaf9] border-b border-[#e5d5c3] p-4 max-h-[75vh] overflow-y-auto shadow-2xl rounded-b-2xl">
            <div className="grid grid-cols-3 gap-2">
              {ALL_NAV_ITEMS.map((item) => {
                const Icon = NAV_ICONS[item.key];
                const isActive = active === item.key;
                return (
                  <Link
                    key={item.key}
                    href={item.href}
                    onClick={() => setShowMobileDrawer(false)}
                    className={`p-3 rounded-xl border flex flex-col items-center gap-1.5 text-center transition-colors ${
                      isActive
                        ? 'bg-white border-[#121212] text-[#121212]'
                        : 'bg-white border-[#e5d5c3] text-[#474645]'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span className="text-xs font-semibold">{item.shortLabel}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 全局快捷跳转命令面板 (⌘K / Ctrl+K) */}
      {showCommand && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="快捷跳转"
          data-testid="command-palette"
          className="fixed inset-0 z-50 flex items-start justify-center pt-[14vh] px-4"
        >
          <button
            type="button"
            aria-label="关闭快捷跳转"
            onClick={() => setShowCommand(false)}
            className="absolute inset-0 bg-[#121212]/35 backdrop-blur-xs"
          />
          <div className="relative w-full max-w-md rounded-[12px] bg-white border border-[#e5d5c3] shadow-2xl overflow-hidden">
            <div className="flex items-center gap-2.5 px-3.5 py-2.5 border-b border-[#f2f0ed]">
              <Search className="w-4 h-4 text-[#7e7e7d] flex-shrink-0" />
              <input
                ref={commandInputRef}
                type="text"
                value={commandQuery}
                onChange={(e) => setCommandQuery(e.target.value)}
                placeholder="跳转模块或执行操作…"
                aria-label="搜索模块或操作"
                className="flex-1 text-sm bg-transparent text-[#121212] placeholder:text-[#7e7e7d] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowCommand(false)}
                aria-label="关闭"
                className="p-1 rounded hover:bg-[#f2f0ed] text-[#7e7e7d]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-80 overflow-y-auto p-2 space-y-2">
              {matchedActions.length > 0 && (
                <div>
                  <div className="px-2 py-1 text-[11px] font-semibold text-[#7e7e7d]">操作</div>
                  {matchedActions.map((action) => (
                    <Link
                      key={action.id}
                      href={action.href}
                      onClick={() => setShowCommand(false)}
                      className="flex items-center justify-between px-2.5 py-2 rounded-[8px] text-xs font-semibold text-[#121212] hover:bg-[#f6f4ef] transition-colors"
                    >
                      <span className="flex items-center gap-2">
                        <Plus className="w-3.5 h-3.5 text-[#27563c]" />
                        {action.label}
                      </span>
                    </Link>
                  ))}
                </div>
              )}

              {matchedNavs.length > 0 && (
                <div>
                  <div className="px-2 py-1 text-[11px] font-semibold text-[#7e7e7d]">模块</div>
                  {matchedNavs.map((item) => {
                    const Icon = NAV_ICONS[item.key];
                    const isActive = active === item.key;
                    return (
                      <Link
                        key={item.key}
                        href={item.href}
                        onClick={() => setShowCommand(false)}
                        className={`flex items-center justify-between px-2.5 py-2 rounded-[8px] text-xs font-medium transition-colors ${
                          isActive
                            ? 'bg-[#f2f0ed] text-[#121212] font-semibold'
                            : 'text-[#343433] hover:bg-[#f6f4ef]'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <Icon className="w-3.5 h-3.5 text-[#7e7e7d]" />
                          {item.label}
                        </span>
                      </Link>
                    );
                  })}
                </div>
              )}

              {matchedActions.length === 0 && matchedNavs.length === 0 && (
                <div className="py-8 text-center text-xs text-[#7e7e7d]">无匹配结果</div>
              )}
            </div>
          </div>
        </div>
      )}

      <PermissionManagementModal
        isOpen={showPermModal}
        onClose={() => setShowPermModal(false)}
        onUpdated={fetchAccount}
      />
    </header>
  );
}
