'use client';

import React, { useEffect, useState } from 'react';
import {
  Save,
  RotateCcw,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Eye,
  EyeOff,
  LayoutGrid,
  Navigation,
  Layers,
  Sparkles,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import {
  DEFAULT_FEATURED_SCHEMES,
  DEFAULT_HOME_SECTIONS,
  DEFAULT_NAV_MODULES,
  DEFAULT_SITE_CONFIG,
  DEFAULT_WORKSPACE_CARDS,
  type FeaturedSchemeItem,
  type HomeSectionsConfig,
  type NavModuleItem,
  type SiteConfig,
  type WorkspaceCardItem,
} from '@/lib/site-config';

interface ModuleManagerPanelProps {
  onSaved?: (config: SiteConfig) => void;
}

type SubTab = 'sections' | 'nav' | 'workspaces' | 'schemes';

const ICON_OPTIONS = [
  { value: 'sparkles', label: '星光 (Sparkles)' },
  { value: 'calculator', label: '计算器 (Calculator)' },
  { value: 'calendar', label: '日历 (Calendar)' },
  { value: 'clipboard-check', label: '复盘清单 (ClipboardCheck)' },
  { value: 'package-check', label: '物资包裹 (PackageCheck)' },
  { value: 'book-open', label: '书本教案 (BookOpen)' },
  { value: 'file-text', label: '文档导入 (FileText)' },
  { value: 'book-marked', label: '知识库 (BookMarked)' },
  { value: 'database', label: '数据库 (Database)' },
  { value: 'compass', label: '探索指南 (Compass)' },
  { value: 'layers', label: '模块叠层 (Layers)' },
];

const ACCENT_OPTIONS = [
  { value: 'blue', label: '天蓝' },
  { value: 'amber', label: '琥珀金' },
  { value: 'green', label: '翡翠绿' },
  { value: 'purple', label: '丁香紫' },
  { value: 'coral', label: '珊瑚橙' },
];

const HOME_SECTION_META: { key: keyof HomeSectionsConfig; title: string; desc: string }[] = [
  {
    key: 'showHero',
    title: '顶部主视觉 Banner 区',
    desc: '包含插画、徽标标语、主标题、副标题及三个快捷入口按钮',
  },
  {
    key: 'showMonthlyBanner',
    title: '月度实时运营速览条',
    desc: '展示所选月份出团场次、总服务人数、已完成、待确认与待备货物资统计',
  },
  {
    key: 'showWorkspaces',
    title: '研学运营核心工作区卡片',
    desc: '展示 WORKSPACE 01~04 等业务功能入口卡片，可自由增删卡片',
  },
  {
    key: 'showOverviewAndSchedule',
    title: '月度运营概览 & 近期活动排期',
    desc: '左侧月度 4 宫格指标看板 + 右侧近期排期列表与一键完成按钮',
  },
  {
    key: 'showFeaturedSchemes',
    title: '特色研学课程方案推荐区',
    desc: '展示首页底部的精选课程方案卡片，可随时删减或新增推荐课程',
  },
];

export function ModuleManagerPanel({ onSaved }: ModuleManagerPanelProps) {
  const [subTab, setSubTab] = useState<SubTab>('sections');
  const [homeSections, setHomeSections] = useState<HomeSectionsConfig>(DEFAULT_HOME_SECTIONS);
  const [navModules, setNavModules] = useState<NavModuleItem[]>(DEFAULT_NAV_MODULES);
  const [workspaceCards, setWorkspaceCards] = useState<WorkspaceCardItem[]>(DEFAULT_WORKSPACE_CARDS);
  const [featuredSchemes, setFeaturedSchemes] = useState<FeaturedSchemeItem[]>(DEFAULT_FEATURED_SCHEMES);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    fetch('/api/admin/site-config', { cache: 'no-store' })
      .then(async (res) => {
        const data = (await res.json()) as { config?: SiteConfig; error?: string };
        if (res.ok && data.config) {
          setHomeSections(data.config.homeSections || DEFAULT_HOME_SECTIONS);
          setNavModules(data.config.navModules || DEFAULT_NAV_MODULES);
          setWorkspaceCards(data.config.workspaceCards || DEFAULT_WORKSPACE_CARDS);
          setFeaturedSchemes(data.config.featuredSchemes || DEFAULT_FEATURED_SCHEMES);
        } else {
          setFeedback({ type: 'error', text: data.error || '加载模块配置失败' });
        }
      })
      .catch(() => setFeedback({ type: 'error', text: '无法连接配置接口' }))
      .finally(() => setLoading(false));
  }, []);

  const handleSave = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/site-config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          homeSections,
          navModules,
          workspaceCards,
          featuredSchemes,
        }),
      });
      const data = (await res.json()) as { config?: SiteConfig; error?: string };
      if (!res.ok) {
        setFeedback({ type: 'error', text: data.error || '保存模块失败' });
        return;
      }
      if (data.config) {
        setHomeSections(data.config.homeSections);
        setNavModules(data.config.navModules);
        setWorkspaceCards(data.config.workspaceCards);
        setFeaturedSchemes(data.config.featuredSchemes);
        onSaved?.(data.config);
      }
      setFeedback({ type: 'success', text: '前台模块配置已保存并生效！刷新前台页面即可看到最新模块与展示内容。' });
    } catch {
      setFeedback({ type: 'error', text: '网络异常，请重试' });
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefaults = () => {
    if (!window.confirm('确定恢复所有模块为系统默认配置？（需点击“保存并发布”才会应用到前台）')) return;
    setHomeSections({ ...DEFAULT_SITE_CONFIG.homeSections });
    setNavModules(DEFAULT_NAV_MODULES.map((m) => ({ ...m })));
    setWorkspaceCards(DEFAULT_WORKSPACE_CARDS.map((c) => ({ ...c })));
    setFeaturedSchemes(DEFAULT_FEATURED_SCHEMES.map((s) => ({ ...s, highlights: [...s.highlights] })));
    setFeedback({ type: 'success', text: '已恢复默认模块列表，请点击“保存并发布”生效。' });
  };

  const moveItem = <T,>(list: T[], idx: number, dir: -1 | 1, setter: (v: T[]) => void) => {
    const target = idx + dir;
    if (target < 0 || target >= list.length) return;
    const next = [...list];
    const [picked] = next.splice(idx, 1);
    next.splice(target, 0, picked);
    setter(next);
  };

  const addNavModule = () => {
    const id = `nav-custom-${Date.now().toString(36)}`;
    setNavModules((prev) => [
      ...prev,
      {
        id,
        key: id,
        label: '新功能模块',
        href: '/schemes',
        desc: '自定义导航入口',
        icon: 'sparkles',
        enabled: true,
        builtin: false,
      },
    ]);
  };

  const addWorkspaceCard = () => {
    const num = String(workspaceCards.length + 1).padStart(2, '0');
    setWorkspaceCards((prev) => [
      ...prev,
      {
        id: `ws-custom-${Date.now().toString(36)}`,
        badge: `WORKSPACE ${num}`,
        title: '自定义工作区',
        desc: '点击进入对应业务功能或外部系统页面。',
        ctaText: '立即进入',
        href: '/schemes',
        icon: 'layers',
        accent: 'blue',
        enabled: true,
      },
    ]);
  };

  const addFeaturedScheme = () => {
    setFeaturedSchemes((prev) => [
      ...prev,
      {
        id: `scheme-custom-${Date.now().toString(36)}`,
        title: '新研学课程方案',
        grade: '小学 1-6 年级 / 亲子家庭',
        duration: '1 日研学 (09:00 - 16:00)',
        highlights: ['田间农事观察体验', '传统手工制作'],
        targetPrice: '¥ 198 / 人',
        badge: '新上线',
        pricingHref: '/pricing',
        calendarHref: '/yanxue-calendar',
        enabled: true,
      },
    ]);
  };

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-stone-200 p-8 space-y-4">
        <div className="h-6 w-48 bg-stone-100 rounded animate-pulse" />
        <div className="h-32 bg-stone-100 rounded-xl animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-stone-900">前台模块与内容增删管理</h2>
          <p className="text-xs text-stone-500 mt-0.5">
            自由开关首页展示区块，增删、排序或编辑顶部导航模块、核心工作区卡片与首页推荐方案。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleResetDefaults}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-stone-200 bg-white hover:bg-stone-50 text-xs font-semibold text-stone-700"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            恢复默认模块
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#183325] hover:bg-[#234935] text-white text-xs font-bold disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? '保存中…' : '保存并发布到前台'}
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl text-xs font-semibold flex items-center gap-2 border ${
            feedback.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-red-50 text-red-700 border-red-200'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* 子标签切换 */}
      <div className="flex flex-wrap gap-2 bg-white p-2 rounded-2xl border border-stone-200">
        {[
          { key: 'sections' as SubTab, label: '首页区块显隐', icon: LayoutGrid },
          { key: 'nav' as SubTab, label: `顶部导航模块 (${navModules.length})`, icon: Navigation },
          { key: 'workspaces' as SubTab, label: `工作区卡片 (${workspaceCards.length})`, icon: Layers },
          { key: 'schemes' as SubTab, label: `推荐方案卡片 (${featuredSchemes.length})`, icon: Sparkles },
        ].map((t) => {
          const Icon = t.icon;
          const active = subTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setSubTab(t.key)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ${
                active
                  ? 'bg-[#183325] text-white'
                  : 'text-stone-600 hover:bg-stone-100'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* 1. 首页区块显隐 */}
      {subTab === 'sections' && (
        <div className="bg-white rounded-2xl border border-stone-200 divide-y divide-stone-100">
          {HOME_SECTION_META.map((sec) => {
            const enabled = homeSections[sec.key];
            return (
              <div
                key={sec.key}
                className="p-4 sm:p-5 flex items-center justify-between gap-4 hover:bg-stone-50/70"
              >
                <div className="space-y-0.5">
                  <div className="text-sm font-bold text-stone-900 flex items-center gap-2">
                    <span>{sec.title}</span>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                        enabled
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-stone-200 text-stone-600'
                      }`}
                    >
                      {enabled ? '前台显示中' : '已隐藏'}
                    </span>
                  </div>
                  <p className="text-xs text-stone-500">{sec.desc}</p>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setHomeSections((prev) => ({ ...prev, [sec.key]: !prev[sec.key] }))
                  }
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors flex-shrink-0 ${
                    enabled
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                      : 'bg-stone-100 text-stone-600 border-stone-200 hover:bg-stone-200'
                  }`}
                >
                  {enabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  <span>{enabled ? '显示中' : '已隐藏'}</span>
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* 2. 顶部导航模块 */}
      {subTab === 'nav' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-stone-500">
              可随时新增、删除、重命名或调整顶部导航栏与手机端功能抽屉的模块顺序。
            </p>
            <button
              type="button"
              onClick={addNavModule}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold"
            >
              <Plus className="w-3.5 h-3.5" />
              新增导航模块
            </button>
          </div>

          <div className="space-y-3">
            {navModules.map((mod, idx) => (
              <div
                key={mod.id}
                className={`bg-white rounded-2xl border p-4 space-y-3 ${
                  mod.enabled ? 'border-stone-200' : 'border-stone-200/70 opacity-70 bg-stone-50'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-stone-100">
                  <div className="flex items-center gap-2 text-xs font-bold text-stone-800">
                    <span className="px-2 py-0.5 rounded bg-stone-100 text-stone-600 font-mono">
                      #{idx + 1}
                    </span>
                    <span>{mod.label || '未命名模块'}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveItem(navModules, idx, -1, setNavModules)}
                      className="p-1.5 rounded-lg border border-stone-200 text-stone-600 hover:bg-stone-100 disabled:opacity-30"
                      title="上移"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === navModules.length - 1}
                      onClick={() => moveItem(navModules, idx, 1, setNavModules)}
                      className="p-1.5 rounded-lg border border-stone-200 text-stone-600 hover:bg-stone-100 disabled:opacity-30"
                      title="下移"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setNavModules((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, enabled: !x.enabled } : x))
                        )
                      }
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold border ${
                        mod.enabled
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : 'bg-stone-100 text-stone-600 border-stone-200'
                      }`}
                    >
                      {mod.enabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      {mod.enabled ? '显示' : '隐藏'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setNavModules((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="p-1.5 rounded-lg text-stone-400 hover:text-red-600 hover:bg-red-50"
                      title="删除模块"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 text-xs">
                  <div className="sm:col-span-3">
                    <label className="block font-bold text-stone-600 mb-1">模块名称</label>
                    <input
                      type="text"
                      value={mod.label}
                      onChange={(e) =>
                        setNavModules((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x))
                        )
                      }
                      className="w-full px-3 py-1.5 rounded-xl border border-stone-200"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block font-bold text-stone-600 mb-1">跳转路径 / URL</label>
                    <input
                      type="text"
                      value={mod.href}
                      onChange={(e) =>
                        setNavModules((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, href: e.target.value } : x))
                        )
                      }
                      className="w-full px-3 py-1.5 rounded-xl border border-stone-200 font-mono"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block font-bold text-stone-600 mb-1">图标</label>
                    <select
                      value={mod.icon}
                      onChange={(e) =>
                        setNavModules((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, icon: e.target.value } : x))
                        )
                      }
                      className="w-full px-3 py-1.5 rounded-xl border border-stone-200 bg-white"
                    >
                      {ICON_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block font-bold text-stone-600 mb-1">简短说明</label>
                    <input
                      type="text"
                      value={mod.desc}
                      onChange={(e) =>
                        setNavModules((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, desc: e.target.value } : x))
                        )
                      }
                      className="w-full px-3 py-1.5 rounded-xl border border-stone-200"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 3. 核心工作区卡片 */}
      {subTab === 'workspaces' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-stone-500">
              管理首页「研学运营核心工作区」展示的功能卡片，支持新增、删除、隐藏和排序。
            </p>
            <button
              type="button"
              onClick={addWorkspaceCard}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold"
            >
              <Plus className="w-3.5 h-3.5" />
              新增工作区卡片
            </button>
          </div>

          <div className="space-y-3">
            {workspaceCards.map((card, idx) => (
              <div
                key={card.id}
                className={`bg-white rounded-2xl border p-4 space-y-3 ${
                  card.enabled ? 'border-stone-200' : 'border-stone-200/70 opacity-70 bg-stone-50'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-stone-100">
                  <div className="flex items-center gap-2 text-xs font-bold text-stone-800">
                    <span className="px-2 py-0.5 rounded bg-stone-100 text-stone-600 font-mono">
                      #{idx + 1}
                    </span>
                    <span>{card.title || '未命名卡片'}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveItem(workspaceCards, idx, -1, setWorkspaceCards)}
                      className="p-1.5 rounded-lg border border-stone-200 text-stone-600 hover:bg-stone-100 disabled:opacity-30"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === workspaceCards.length - 1}
                      onClick={() => moveItem(workspaceCards, idx, 1, setWorkspaceCards)}
                      className="p-1.5 rounded-lg border border-stone-200 text-stone-600 hover:bg-stone-100 disabled:opacity-30"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setWorkspaceCards((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, enabled: !x.enabled } : x))
                        )
                      }
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold border ${
                        card.enabled
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : 'bg-stone-100 text-stone-600 border-stone-200'
                      }`}
                    >
                      {card.enabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      {card.enabled ? '显示' : '隐藏'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setWorkspaceCards((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="p-1.5 rounded-lg text-stone-400 hover:text-red-600 hover:bg-red-50"
                      title="删除卡片"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 text-xs">
                  <div className="sm:col-span-3">
                    <label className="block font-bold text-stone-600 mb-1">标题</label>
                    <input
                      type="text"
                      value={card.title}
                      onChange={(e) =>
                        setWorkspaceCards((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x))
                        )
                      }
                      className="w-full px-3 py-1.5 rounded-xl border border-stone-200"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block font-bold text-stone-600 mb-1">角标</label>
                    <input
                      type="text"
                      value={card.badge}
                      onChange={(e) =>
                        setWorkspaceCards((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, badge: e.target.value } : x))
                        )
                      }
                      className="w-full px-3 py-1.5 rounded-xl border border-stone-200"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block font-bold text-stone-600 mb-1">跳转路径</label>
                    <input
                      type="text"
                      value={card.href}
                      onChange={(e) =>
                        setWorkspaceCards((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, href: e.target.value } : x))
                        )
                      }
                      className="w-full px-3 py-1.5 rounded-xl border border-stone-200 font-mono"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block font-bold text-stone-600 mb-1">按钮文字</label>
                    <input
                      type="text"
                      value={card.ctaText}
                      onChange={(e) =>
                        setWorkspaceCards((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, ctaText: e.target.value } : x))
                        )
                      }
                      className="w-full px-3 py-1.5 rounded-xl border border-stone-200"
                    />
                  </div>
                  <div className="sm:col-span-6">
                    <label className="block font-bold text-stone-600 mb-1">功能说明</label>
                    <input
                      type="text"
                      value={card.desc}
                      onChange={(e) =>
                        setWorkspaceCards((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, desc: e.target.value } : x))
                        )
                      }
                      className="w-full px-3 py-1.5 rounded-xl border border-stone-200"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block font-bold text-stone-600 mb-1">图标</label>
                    <select
                      value={card.icon}
                      onChange={(e) =>
                        setWorkspaceCards((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, icon: e.target.value } : x))
                        )
                      }
                      className="w-full px-3 py-1.5 rounded-xl border border-stone-200 bg-white"
                    >
                      {ICON_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block font-bold text-stone-600 mb-1">主题配色</label>
                    <select
                      value={card.accent}
                      onChange={(e) =>
                        setWorkspaceCards((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, accent: e.target.value } : x))
                        )
                      }
                      className="w-full px-3 py-1.5 rounded-xl border border-stone-200 bg-white"
                    >
                      {ACCENT_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4. 首页推荐课程方案 */}
      {subTab === 'schemes' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-stone-500">
              管理首页底部的「特色研学课程方案」，支持新增课程、删除旧方案或随时隐藏某张卡片。
            </p>
            <button
              type="button"
              onClick={addFeaturedScheme}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold"
            >
              <Plus className="w-3.5 h-3.5" />
              新增推荐方案
            </button>
          </div>

          <div className="space-y-3">
            {featuredSchemes.map((scheme, idx) => (
              <div
                key={scheme.id}
                className={`bg-white rounded-2xl border p-4 space-y-3 ${
                  scheme.enabled ? 'border-stone-200' : 'border-stone-200/70 opacity-70 bg-stone-50'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-stone-100">
                  <div className="flex items-center gap-2 text-xs font-bold text-stone-800">
                    <span className="px-2 py-0.5 rounded bg-stone-100 text-stone-600 font-mono">
                      #{idx + 1}
                    </span>
                    <span>{scheme.title || '未命名方案'}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveItem(featuredSchemes, idx, -1, setFeaturedSchemes)}
                      className="p-1.5 rounded-lg border border-stone-200 text-stone-600 hover:bg-stone-100 disabled:opacity-30"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === featuredSchemes.length - 1}
                      onClick={() => moveItem(featuredSchemes, idx, 1, setFeaturedSchemes)}
                      className="p-1.5 rounded-lg border border-stone-200 text-stone-600 hover:bg-stone-100 disabled:opacity-30"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setFeaturedSchemes((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, enabled: !x.enabled } : x))
                        )
                      }
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold border ${
                        scheme.enabled
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : 'bg-stone-100 text-stone-600 border-stone-200'
                      }`}
                    >
                      {scheme.enabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      {scheme.enabled ? '显示' : '隐藏'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setFeaturedSchemes((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="p-1.5 rounded-lg text-stone-400 hover:text-red-600 hover:bg-red-50"
                      title="删除方案"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 text-xs">
                  <div className="sm:col-span-6">
                    <label className="block font-bold text-stone-600 mb-1">方案标题</label>
                    <input
                      type="text"
                      value={scheme.title}
                      onChange={(e) =>
                        setFeaturedSchemes((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x))
                        )
                      }
                      className="w-full px-3 py-1.5 rounded-xl border border-stone-200"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block font-bold text-stone-600 mb-1">标签角标</label>
                    <input
                      type="text"
                      value={scheme.badge}
                      onChange={(e) =>
                        setFeaturedSchemes((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, badge: e.target.value } : x))
                        )
                      }
                      className="w-full px-3 py-1.5 rounded-xl border border-stone-200"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block font-bold text-stone-600 mb-1">参考售价</label>
                    <input
                      type="text"
                      value={scheme.targetPrice}
                      onChange={(e) =>
                        setFeaturedSchemes((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, targetPrice: e.target.value } : x))
                        )
                      }
                      className="w-full px-3 py-1.5 rounded-xl border border-stone-200"
                    />
                  </div>
                  <div className="sm:col-span-6">
                    <label className="block font-bold text-stone-600 mb-1">适合对象</label>
                    <input
                      type="text"
                      value={scheme.grade}
                      onChange={(e) =>
                        setFeaturedSchemes((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, grade: e.target.value } : x))
                        )
                      }
                      className="w-full px-3 py-1.5 rounded-xl border border-stone-200"
                    />
                  </div>
                  <div className="sm:col-span-6">
                    <label className="block font-bold text-stone-600 mb-1">活动时长</label>
                    <input
                      type="text"
                      value={scheme.duration}
                      onChange={(e) =>
                        setFeaturedSchemes((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, duration: e.target.value } : x))
                        )
                      }
                      className="w-full px-3 py-1.5 rounded-xl border border-stone-200"
                    />
                  </div>
                  <div className="sm:col-span-12">
                    <label className="block font-bold text-stone-600 mb-1">
                      核心研学亮点（每行一条）
                    </label>
                    <textarea
                      rows={3}
                      value={scheme.highlights.join('\n')}
                      onChange={(e) => {
                        const lines = e.target.value
                          .split('\n')
                          .map((s) => s.trim())
                          .filter(Boolean);
                        setFeaturedSchemes((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, highlights: lines } : x))
                        );
                      }}
                      className="w-full px-3 py-1.5 rounded-xl border border-stone-200"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
