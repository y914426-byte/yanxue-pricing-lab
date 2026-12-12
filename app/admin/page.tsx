'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Globe,
  Calendar,
  Package,
  BookOpen,
  Database,
  ClipboardCheck,
  Calculator,
  Users,
  Settings,
  LogOut,
  ExternalLink,
  Menu,
  X,
  RefreshCw,
  AlertTriangle,
  ArrowRight,
  Download,
  Layers,
  Sparkles,
} from 'lucide-react';
import { AdminLogin } from '@/components/admin/admin-login';
import { SiteConfigPanel } from '@/components/admin/site-config-panel';
import { ModuleManagerPanel } from '@/components/admin/module-manager-panel';
import { DataManagerPanel, type DataModuleKey } from '@/components/admin/data-manager-panel';
import { TeamPermissionsPanel } from '@/components/admin/team-permissions-panel';
import { SystemOpsPanel } from '@/components/admin/system-ops-panel';
import { AiPlannerWorkspace } from '@/components/ai/ai-planner-workspace';
import type { SiteConfig } from '@/lib/site-config';

type AdminTab =
  | 'overview'
  | 'site'
  | 'modules'
  | 'ai-planner'
  | 'events'
  | 'materials'
  | 'schemes'
  | 'prices'
  | 'reviews'
  | 'estimates'
  | 'permissions'
  | 'system';

type AuthStatus = {
  authenticated: boolean;
  isAdmin: boolean;
  user: {
    userId: string;
    displayName: string;
    email: string;
    role: string;
    department?: string;
  } | null;
  clientId: string | null;
};

type OverviewData = {
  currentMonth: string;
  counts: {
    totalEvents: number;
    monthEvents: number;
    pendingEvents: number;
    totalMaterials: number;
    lowStockMaterials: number;
    totalSchemes: number;
    totalPriceCatalogs: number;
    totalPriceItems: number;
    totalReviews: number;
    totalEstimates: number;
    totalAuthorizedUsers: number;
  };
  recentEvents: {
    id: string;
    event_date: string;
    name: string;
    people: number;
    place: string;
    status: string;
  }[];
  recentSchemes: {
    id: string;
    title: string;
    file_name: string;
    file_type: string;
    updated_at: string;
  }[];
  siteConfig: SiteConfig;
};

const SIDEBAR_GROUPS: {
  group: string;
  items: { key: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }[];
}[] = [
  {
    group: '总控台',
    items: [
      { key: 'overview', label: '数据概览', icon: LayoutDashboard },
      { key: 'site', label: '前台内容配置', icon: Globe },
      { key: 'modules', label: '前台模块管理', icon: Layers },
      { key: 'ai-planner', label: 'AI 知识库与策划', icon: Sparkles },
    ],
  },
  {
    group: '业务数据管理',
    items: [
      { key: 'events', label: '活动排期管理', icon: Calendar },
      { key: 'materials', label: '物资仓库管理', icon: Package },
      { key: 'schemes', label: '研学方案库', icon: BookOpen },
      { key: 'prices', label: '价格数据库', icon: Database },
      { key: 'reviews', label: '活动复盘库', icon: ClipboardCheck },
      { key: 'estimates', label: '定价测算记录', icon: Calculator },
    ],
  },
  {
    group: '权限与运维',
    items: [
      { key: 'permissions', label: '团队权限管理', icon: Users },
      { key: 'system', label: '备份与安全设置', icon: Settings },
    ],
  },
];

const DATA_TABS = new Set<AdminTab>([
  'events',
  'materials',
  'schemes',
  'prices',
  'reviews',
  'estimates',
]);

export default function AdminDashboardPage() {
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);

  const loadAuthStatus = useCallback(async () => {
    setAuthLoading(true);
    try {
      const res = await fetch('/api/admin/auth/status', { cache: 'no-store' });
      const data = (await res.json()) as AuthStatus;
      setAuthStatus(data);
    } catch {
      setAuthStatus({
        authenticated: false,
        isAdmin: false,
        user: null,
        clientId: null,
      });
    } finally {
      setAuthLoading(false);
    }
  }, []);

  const loadOverview = useCallback(async () => {
    setOverviewLoading(true);
    try {
      const res = await fetch('/api/admin/overview', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as OverviewData;
        setOverview(data);
      }
    } finally {
      setOverviewLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAuthStatus();
  }, [loadAuthStatus]);

  useEffect(() => {
    if (authStatus?.isAdmin && activeTab === 'overview') {
      void loadOverview();
    }
  }, [authStatus?.isAdmin, activeTab, loadOverview]);

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    await loadAuthStatus();
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#f4f5f4] flex items-center justify-center">
        <div className="text-xs font-semibold text-stone-500 flex items-center gap-2">
          <RefreshCw className="w-4 h-4 animate-spin" />
          正在校验管理员身份…
        </div>
      </div>
    );
  }

  if (!authStatus?.isAdmin) {
    return (
      <AdminLogin
        clientId={authStatus?.clientId ?? null}
        authenticatedNonAdmin={
          authStatus?.authenticated && authStatus.user
            ? { displayName: authStatus.user.displayName, email: authStatus.user.email }
            : null
        }
        onSuccess={() => void loadAuthStatus()}
      />
    );
  }

  const brandName = overview?.siteConfig?.brandName || '江南农耕研学';
  const brandMark = overview?.siteConfig?.brandMark || '耕';

  const SidebarContent = (
    <div className="flex flex-col h-full bg-[#14281d] text-white">
      {/* 顶部品牌 */}
      <div className="px-5 py-5 border-b border-white/10 flex items-center justify-between">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-lg bg-emerald-400/20 border border-emerald-300/30 text-emerald-100 font-black text-sm flex items-center justify-center flex-shrink-0">
            {brandMark}
          </span>
          <div className="min-w-0">
            <div className="text-sm font-extrabold truncate">{brandName}</div>
            <div className="text-[10px] text-emerald-200/70 tracking-wider uppercase">
              后台管理系统
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1 rounded-lg text-white/70 hover:text-white"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* 导航分组 */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
        {SIDEBAR_GROUPS.map((grp) => (
          <div key={grp.group} className="space-y-1">
            <div className="px-2.5 text-[10px] font-bold uppercase tracking-wider text-emerald-200/50">
              {grp.group}
            </div>
            {grp.items.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.key);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold transition-colors ${
                    isActive
                      ? 'bg-white text-[#14281d] shadow-sm'
                      : 'text-emerald-50/80 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4 flex-shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* 底部当前管理员与退出 */}
      <div className="p-3 border-t border-white/10 space-y-2">
        <div className="px-2.5 py-2 rounded-xl bg-white/5 text-xs">
          <div className="font-bold text-white truncate">
            {authStatus.user?.displayName || '管理员'}
          </div>
          <div className="text-[11px] text-emerald-200/70 truncate">
            {authStatus.user?.email}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <a
            href="/"
            className="flex items-center justify-center gap-1 py-2 rounded-lg bg-white/15 hover:bg-white/25 text-[11px] font-semibold transition-colors"
            style={{ color: '#ffffff' }}
          >
            <ExternalLink className="w-3.5 h-3.5" style={{ color: '#ffffff' }} />
            <span style={{ color: '#ffffff' }}>返回前台</span>
          </a>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="flex items-center justify-center gap-1 py-2 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-[11px] font-semibold text-red-100"
          >
            <LogOut className="w-3.5 h-3.5" />
            退出
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#f4f5f4] text-stone-900 flex">
      {/* 桌面端固定左侧边栏 */}
      <aside className="hidden lg:block w-60 flex-shrink-0 sticky top-0 h-screen">
        {SidebarContent}
      </aside>

      {/* 移动端侧滑抽屉 */}
      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="w-64 h-full shadow-2xl">{SidebarContent}</div>
          <button
            type="button"
            aria-label="关闭菜单"
            onClick={() => setMobileMenuOpen(false)}
            className="flex-1 bg-black/40 backdrop-blur-xs"
          />
        </div>
      )}

      {/* 右侧主区域 */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* 顶栏 */}
        <header className="sticky top-0 z-30 h-14 bg-white/95 backdrop-blur border-b border-stone-200 px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 rounded-lg border border-stone-200 text-stone-700"
              aria-label="打开菜单"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-sm font-extrabold text-stone-900 truncate">
              {SIDEBAR_GROUPS.flatMap((g) => g.items).find((i) => i.key === activeTab)?.label ||
                '后台管理'}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <a
              href="/api/admin/backup"
              download
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-200 bg-white hover:bg-stone-50 text-xs font-semibold text-stone-700"
            >
              <Download className="w-3.5 h-3.5" />
              导出备份
            </a>
            <a
              href="/"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#183325] hover:bg-[#234935] text-xs font-semibold transition-colors"
              style={{ color: '#ffffff' }}
            >
              <ExternalLink className="w-3.5 h-3.5" style={{ color: '#ffffff' }} />
              <span style={{ color: '#ffffff' }}>访问前台网站</span>
            </a>
          </div>
        </header>

        {/* 主内容区 */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-6xl w-full mx-auto">
          {activeTab === 'overview' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h1 className="text-xl font-extrabold text-stone-900">后台管理总览</h1>
                  <p className="text-xs text-stone-500 mt-0.5">
                    一站式管理网站前台文案、排期活动、物资库存、研学方案、价格库与团队权限。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void loadOverview()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-xs font-semibold text-stone-700 self-start"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${overviewLoading ? 'animate-spin' : ''}`} />
                  刷新统计
                </button>
              </div>

              {/* 核心指标网格 */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {[
                  {
                    label: '总排期活动',
                    value: overview?.counts.totalEvents ?? '—',
                    sub: `本月 ${overview?.counts.monthEvents ?? 0} 场 · 待确认 ${overview?.counts.pendingEvents ?? 0}`,
                    tab: 'events' as AdminTab,
                  },
                  {
                    label: '仓库物资种类',
                    value: overview?.counts.totalMaterials ?? '—',
                    sub:
                      (overview?.counts.lowStockMaterials ?? 0) > 0
                        ? `⚠ ${overview?.counts.lowStockMaterials} 项低于安全库存`
                        : '库存状态良好',
                    tab: 'materials' as AdminTab,
                    warn: (overview?.counts.lowStockMaterials ?? 0) > 0,
                  },
                  {
                    label: '研学方案 / 价格项',
                    value: overview
                      ? `${overview.counts.totalSchemes} / ${overview.counts.totalPriceItems}`
                      : '—',
                    sub: `价格库 ${overview?.counts.totalPriceCatalogs ?? 0} 套`,
                    tab: 'prices' as AdminTab,
                  },
                  {
                    label: '复盘 / 测算 / 成员',
                    value: overview
                      ? `${overview.counts.totalReviews} / ${overview.counts.totalEstimates}`
                      : '—',
                    sub: `授权协作者 ${overview?.counts.totalAuthorizedUsers ?? 0} 位`,
                    tab: 'permissions' as AdminTab,
                  },
                ].map((card) => (
                  <button
                    key={card.label}
                    type="button"
                    onClick={() => setActiveTab(card.tab)}
                    className="text-left bg-white rounded-2xl border border-stone-200 hover:border-[#183325] p-4 transition-all group"
                  >
                    <div className="flex items-center justify-between text-xs text-stone-500 font-semibold">
                      <span>{card.label}</span>
                      <ArrowRight className="w-3.5 h-3.5 text-stone-300 group-hover:text-[#183325] transition-colors" />
                    </div>
                    <div className="mt-2 text-2xl font-black text-stone-900 tabular-nums">
                      {card.value}
                    </div>
                    <div
                      className={`mt-1 text-[11px] flex items-center gap-1 ${
                        card.warn ? 'text-amber-700 font-semibold' : 'text-stone-400'
                      }`}
                    >
                      {card.warn && <AlertTriangle className="w-3 h-3" />}
                      <span>{card.sub}</span>
                    </div>
                  </button>
                ))}
              </div>

              {/* 快捷操作卡片 */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <button
                  type="button"
                  onClick={() => setActiveTab('site')}
                  className="text-left p-4 rounded-2xl bg-[#183325] text-white hover:bg-[#234935] transition-colors space-y-1.5"
                >
                  <div className="text-xs font-bold text-emerald-200">前台即时更新</div>
                  <div className="text-sm font-extrabold">修改网站标题、标语与顶部公告</div>
                  <div className="text-[11px] text-white/75">
                    保存后立即生效，无需重新部署代码
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('modules')}
                  className="text-left p-4 rounded-2xl bg-white border border-stone-200 hover:border-[#183325] transition-colors space-y-1.5"
                >
                  <div className="text-xs font-bold text-emerald-700">模块与区块开关</div>
                  <div className="text-sm font-extrabold text-stone-900">增删导航模块与首页展示</div>
                  <div className="text-[11px] text-stone-500">
                    随时增减功能卡片、课程推荐与区块显隐
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('system')}
                  className="text-left p-4 rounded-2xl bg-white border border-stone-200 hover:border-[#183325] transition-colors space-y-1.5"
                >
                  <div className="text-xs font-bold text-amber-700">安全与数据保障</div>
                  <div className="text-sm font-extrabold text-stone-900">备份全站数据与体检</div>
                  <div className="text-[11px] text-stone-500">
                    一键导出 JSON 备份、监测云端服务状态
                  </div>
                </button>
              </div>

              {/* 最近动态 */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <section className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
                  <div className="px-4 py-3 border-b border-stone-100 flex items-center justify-between text-xs font-bold">
                    <span>最近更新的排期活动</span>
                    <button
                      type="button"
                      onClick={() => setActiveTab('events')}
                      className="text-[#183325] hover:underline"
                    >
                      查看全部 →
                    </button>
                  </div>
                  <div className="divide-y divide-stone-100">
                    {(overview?.recentEvents || []).length === 0 ? (
                      <div className="py-10 text-center text-xs text-stone-400">暂无排期活动</div>
                    ) : (
                      (overview?.recentEvents || []).map((ev) => (
                        <div
                          key={ev.id}
                          className="px-4 py-3 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-stone-900 truncate">{ev.name}</div>
                            <div className="text-[11px] text-stone-400">
                              {ev.event_date} · {ev.people} 人 · {ev.place || '待定'}
                            </div>
                          </div>
                          <span className="px-2 py-0.5 rounded-full bg-stone-100 text-stone-600 text-[11px] font-semibold flex-shrink-0">
                            {ev.status === 'completed'
                              ? '已完成'
                              : ev.status === 'confirmed'
                              ? '已确定'
                              : '待确认'}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </section>

                <section className="bg-white rounded-2xl border border-stone-200 overflow-hidden">
                  <div className="px-4 py-3 border-b border-stone-100 flex items-center justify-between text-xs font-bold">
                    <span>最近导入的研学方案</span>
                    <button
                      type="button"
                      onClick={() => setActiveTab('schemes')}
                      className="text-[#183325] hover:underline"
                    >
                      查看全部 →
                    </button>
                  </div>
                  <div className="divide-y divide-stone-100">
                    {(overview?.recentSchemes || []).length === 0 ? (
                      <div className="py-10 text-center text-xs text-stone-400">暂无研学方案</div>
                    ) : (
                      (overview?.recentSchemes || []).map((sc) => (
                        <div
                          key={sc.id}
                          className="px-4 py-3 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-stone-900 truncate">{sc.title}</div>
                            <div className="text-[11px] text-stone-400 truncate">
                              {sc.file_name}
                            </div>
                          </div>
                          <span className="text-[11px] text-stone-400 whitespace-nowrap">
                            {sc.updated_at.slice(0, 10)}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </section>
              </div>
            </div>
          )}

          {activeTab === 'site' && (
            <SiteConfigPanel
              onSaved={(cfg) => {
                setOverview((prev) => (prev ? { ...prev, siteConfig: cfg } : prev));
              }}
            />
          )}

          {activeTab === 'modules' && (
            <ModuleManagerPanel
              onSaved={(cfg) => {
                setOverview((prev) => (prev ? { ...prev, siteConfig: cfg } : prev));
              }}
            />
          )}

          {activeTab === 'ai-planner' && <AiPlannerWorkspace compactHeader />}

          {DATA_TABS.has(activeTab) && <DataManagerPanel module={activeTab as DataModuleKey} />}

          {activeTab === 'permissions' && <TeamPermissionsPanel />}

          {activeTab === 'system' && (
            <SystemOpsPanel adminEmail={authStatus.user?.email} />
          )}
        </main>
      </div>
    </div>
  );
}
