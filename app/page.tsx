'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { GlobalNav } from '@/components/global-nav';
import {
  Calendar as CalendarIcon,
  Calculator,
  PackageCheck,
  FileText,
  ArrowRight,
  CheckCircle2,
  Clock,
  Users,
  MapPin,
  BookOpen,
  ClipboardCheck,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Check,
  Search,
  X,
} from 'lucide-react';
import { getBeijingToday, getBeijingMonth, computeEndTime } from '@/lib/beijing-time';
import { DEFAULT_SITE_CONFIG, type SiteConfig } from '@/lib/site-config';
import {
  STATUS_LABELS,
  buildQuickMonths,
  collectPendingMaterials,
  computeMonthMetrics,
  filterWorkbenchEvents,
  shiftYearMonth,
  toggleEventMaterial,
  type EventStatusFilter,
  type ScheduleScope,
  type WorkbenchEvent,
} from '@/lib/workbench-metrics';

const MODULE_SHORTCUTS = [
  { key: 'calendar', label: '活动日历', href: '/yanxue-calendar', icon: CalendarIcon },
  { key: 'materials', label: '物资中心', href: '/yanxue-calendar/materials', icon: PackageCheck },
  { key: 'pricing', label: '研学定价台', href: '/pricing', icon: Calculator },
  { key: 'schemes', label: '研学方案库', href: '/schemes', icon: BookOpen },
  { key: 'import', label: '方案导入', href: '/scheme-import', icon: FileText },
  { key: 'reviews', label: '活动复盘库', href: '/reviews', icon: ClipboardCheck },
] as const;

const STATUS_FILTER_OPTIONS: { value: EventStatusFilter; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'pending', label: '待确认' },
  { value: 'confirmed', label: '已确定' },
  { value: 'completed', label: '已完成' },
];

export default function Home() {
  const currentMonth = getBeijingMonth();
  const today = getBeijingToday();

  const [events, setEvents] = useState<WorkbenchEvent[]>([]);
  const [siteConfig, setSiteConfig] = useState<SiteConfig>(DEFAULT_SITE_CONFIG);
  const [canEdit, setCanEdit] = useState(false);
  const [selectedMonth, setSelectedMonth] = useState(currentMonth);
  const [scope, setScope] = useState<ScheduleScope>('upcoming');
  const [statusFilter, setStatusFilter] = useState<EventStatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toastMsg, setToastMsg] = useState('');

  const materialsPanelRef = useRef<HTMLElement>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = (msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(''), 2400);
  };

  const loadCalendar = () => {
    fetch('/api/learning-calendar', { cache: 'no-store' })
      .then(async (r) => {
        const d = (await r.json()) as {
          events?: WorkbenchEvent[];
          canEdit?: boolean;
          error?: string;
        };
        if (!r.ok) throw new Error(d?.error || '读取排期失败');
        setEvents(d?.events || []);
        setCanEdit(!!d?.canEdit);
        setError('');
      })
      .catch((e) => {
        setError(e instanceof Error ? e.message : '排期服务暂不可用');
      })
      .finally(() => {
        setLoading(false);
      });
  };

  useEffect(() => {
    loadCalendar();
    fetch('/api/site-config', { cache: 'no-store' })
      .then(async (r) => {
        const d = (await r.json()) as { config?: SiteConfig };
        if (r.ok && d?.config) setSiteConfig(d.config);
      })
      .catch(() => {});
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const isCurrentMonth = selectedMonth === currentMonth;
  const [selY, selM] = selectedMonth.split('-').map(Number);

  const selectMonth = (nextMonth: string) => {
    setSelectedMonth(nextMonth);
    setScope(nextMonth === currentMonth ? 'upcoming' : 'month');
  };

  const handleShiftMonth = (delta: number) => {
    const next = shiftYearMonth(selectedMonth, delta);
    selectMonth(next);
  };

  const quickMonths = useMemo(
    () => buildQuickMonths(events, currentMonth, selectedMonth),
    [events, currentMonth, selectedMonth]
  );

  const metrics = useMemo(
    () => computeMonthMetrics(events, selectedMonth),
    [events, selectedMonth]
  );

  const displayedEvents = useMemo(
    () =>
      filterWorkbenchEvents(events, {
        scope,
        selectedMonth,
        today,
        statusFilter,
        query: searchQuery,
      }),
    [events, scope, selectedMonth, today, statusFilter, searchQuery]
  );

  const pendingMaterials = useMemo(
    () =>
      collectPendingMaterials(events, {
        scope,
        selectedMonth,
        today,
      }),
    [events, scope, selectedMonth, today]
  );

  const updateEventStatus = async (
    ev: React.MouseEvent,
    target: WorkbenchEvent,
    nextStatus: string
  ) => {
    ev.preventDefault();
    ev.stopPropagation();

    const prevEvents = events;
    setEvents((prev) => prev.map((x) => (x.id === target.id ? { ...x, status: nextStatus } : x)));

    if (!canEdit) {
      showToast(`${target.name} · ${STATUS_LABELS[nextStatus] || nextStatus}`);
      return;
    }

    try {
      const r = await fetch('/api/learning-calendar', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: target.id, status: nextStatus }),
      });
      if (!r.ok) throw new Error('保存失败');
      showToast(`${target.name} · ${STATUS_LABELS[nextStatus] || nextStatus}`);
      loadCalendar();
    } catch {
      setEvents(prevEvents);
      showToast('状态更新失败，已还原');
    }
  };

  const handleCheckMaterial = async (eventId: string, materialIndex: number, materialName: string) => {
    const prevEvents = events;
    const { nextEvents, updatedMaterials } = toggleEventMaterial(events, eventId, materialIndex);
    if (!updatedMaterials) return;

    setEvents(nextEvents);

    if (!canEdit) {
      showToast(`已勾选：${materialName}`);
      return;
    }

    try {
      const r = await fetch('/api/learning-calendar', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: eventId, materials: updatedMaterials }),
      });
      if (!r.ok) throw new Error('保存失败');
      showToast(`已备齐：${materialName}`);
      loadCalendar();
    } catch {
      setEvents(prevEvents);
      showToast('物资状态更新失败，已还原');
    }
  };

  const applyKpiFilter = (filter: EventStatusFilter) => {
    setScope('month');
    setStatusFilter((prev) => (prev === filter && scope === 'month' ? 'all' : filter));
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#fbfaf9] text-[#121212]">
      <GlobalNav active="overview" />

      <main
        className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-6 space-y-5"
        data-testid="workbench-main"
      >
        {/* 顶部紧凑操作栏：标题 + 月份切换 + 核心动作 */}
        <section
          aria-label="工作台操作栏"
          className="flex flex-col lg:flex-row lg:items-center justify-between gap-3"
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <div>
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#121212]">
                {siteConfig.workbenchTitle}
              </h1>
              {siteConfig.workbenchSubtitle && (
                <p className="text-xs text-[#7e7e7d] mt-0.5 hidden sm:block">
                  {siteConfig.workbenchSubtitle}
                </p>
              )}
            </div>

            {/* 月份选择器 */}
            <div className="flex items-center gap-0.5 bg-white p-1 rounded-[10px] border border-[#e5d5c3]">
              <button
                type="button"
                aria-label="上个月"
                onClick={() => handleShiftMonth(-1)}
                className="w-7 h-7 rounded-[7px] hover:bg-[#f2f0ed] text-[#474645] hover:text-[#121212] flex items-center justify-center transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <input
                type="month"
                aria-label="选择月份"
                value={selectedMonth}
                onChange={(e) => {
                  if (e.target.value) selectMonth(e.target.value);
                }}
                className="text-xs font-bold text-[#121212] bg-transparent px-1.5 py-0.5 cursor-pointer focus:outline-none w-[104px]"
              />
              <button
                type="button"
                aria-label="下个月"
                onClick={() => handleShiftMonth(1)}
                className="w-7 h-7 rounded-[7px] hover:bg-[#f2f0ed] text-[#474645] hover:text-[#121212] flex items-center justify-center transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {!isCurrentMonth && (
              <button
                type="button"
                onClick={() => {
                  setSelectedMonth(currentMonth);
                  setScope('upcoming');
                  setStatusFilter('all');
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-[8px] bg-[#27563c] text-white hover:bg-[#1e4530] transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                <span>本月</span>
              </button>
            )}

            {/* 快捷月份胶囊 */}
            <div className="hidden xl:flex items-center gap-1">
              {quickMonths.slice(-5).map((qm) => {
                const isSel = qm.month === selectedMonth;
                return (
                  <button
                    key={qm.month}
                    type="button"
                    onClick={() => selectMonth(qm.month)}
                    className={`text-xs px-2.5 py-1 rounded-full font-semibold border transition-colors inline-flex items-center gap-1 ${
                      isSel
                        ? 'bg-[#121212] text-white border-[#121212]'
                        : 'bg-white text-[#474645] border-[#e5d5c3] hover:border-[#121212]'
                    }`}
                  >
                    <span>{qm.monthNumber}月</span>
                    {qm.count > 0 && (
                      <span
                        className={`text-[10px] font-mono px-1 rounded-full ${
                          isSel ? 'bg-white/20 text-white' : 'bg-[#f2f0ed] text-[#121212]'
                        }`}
                      >
                        {qm.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/pricing"
              className="btn-sand-pill inline-flex items-center gap-1.5 text-xs font-semibold px-3.5 py-2 rounded-full transition-colors"
            >
              <Calculator className="w-3.5 h-3.5 text-[#d48f00]" />
              <span>成本测算</span>
            </Link>
            <Link
              href="/scheme-import"
              className="btn-sand-pill inline-flex items-center gap-1.5 text-xs font-semibold px-3.5 py-2 rounded-full transition-colors"
            >
              <FileText className="w-3.5 h-3.5 text-[#0086fc]" />
              <span>导入方案</span>
            </Link>
            <Link
              href={`/yanxue-calendar?month=${selectedMonth}`}
              className="btn-dark-pill inline-flex items-center gap-1.5 text-xs font-semibold px-4 py-2 rounded-full transition-colors"
            >
              <CalendarIcon className="w-3.5 h-3.5" />
              <span>完整日历</span>
            </Link>
          </div>
        </section>

        {/* 单一口径交互式 KPI 指标栏（点击直接联动下方排期筛选） */}
        <section
          aria-label="月度运营指标"
          data-testid="kpi-strip"
          className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3"
        >
          <button
            type="button"
            data-kpi="total"
            aria-pressed={scope === 'month' && statusFilter === 'all'}
            onClick={() => applyKpiFilter('all')}
            className={`text-left p-4 rounded-[12px] bg-white border transition-all ${
              scope === 'month' && statusFilter === 'all'
                ? 'border-[#121212] ring-1 ring-[#121212]'
                : 'border-[#e5d5c3] hover:border-[#121212]'
            }`}
          >
            <div className="flex items-center justify-between text-xs text-[#7e7e7d] font-medium">
              <span>{selM}月出团</span>
              <CalendarIcon className="w-3.5 h-3.5 text-[#121212]" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-1.5">
              <strong className="text-2xl sm:text-3xl font-black text-[#121212] tabular-nums">
                {loading ? '—' : metrics.totalCount}
              </strong>
              <span className="text-xs text-[#7e7e7d]">场</span>
            </div>
          </button>

          <div
            data-kpi="people"
            className="p-4 rounded-[12px] bg-white border border-[#e5d5c3]"
          >
            <div className="flex items-center justify-between text-xs text-[#7e7e7d] font-medium">
              <span>服务人数</span>
              <Users className="w-3.5 h-3.5 text-[#121212]" />
            </div>
            <div className="mt-1.5 flex items-baseline justify-between gap-2">
              <div className="flex items-baseline gap-1">
                <strong className="text-2xl sm:text-3xl font-black text-[#121212] tabular-nums">
                  {loading ? '—' : metrics.totalPeople}
                </strong>
                <span className="text-xs text-[#7e7e7d]">人</span>
              </div>
              {!loading && metrics.totalCount > 0 && (
                <span className="text-[11px] font-medium text-[#7e7e7d] tabular-nums">
                  场均 {metrics.avgPeople}
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            data-kpi="pending"
            aria-pressed={scope === 'month' && statusFilter === 'pending'}
            onClick={() => applyKpiFilter('pending')}
            className={`text-left p-4 rounded-[12px] bg-white border transition-all ${
              scope === 'month' && statusFilter === 'pending'
                ? 'border-[#d48f00] ring-1 ring-[#d48f00]'
                : 'border-[#e5d5c3] hover:border-[#d48f00]'
            }`}
          >
            <div className="flex items-center justify-between text-xs text-[#7e7e7d] font-medium">
              <span>待确认</span>
              <Clock className="w-3.5 h-3.5 text-[#d48f00]" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-1.5">
              <strong className="text-2xl sm:text-3xl font-black text-[#d48f00] tabular-nums">
                {loading ? '—' : metrics.pendingCount}
              </strong>
              <span className="text-xs text-[#7e7e7d]">场</span>
            </div>
          </button>

          <button
            type="button"
            data-kpi="completed"
            aria-pressed={scope === 'month' && statusFilter === 'completed'}
            onClick={() => applyKpiFilter('completed')}
            className={`text-left p-4 rounded-[12px] bg-white border transition-all ${
              scope === 'month' && statusFilter === 'completed'
                ? 'border-[#27563c] ring-1 ring-[#27563c]'
                : 'border-[#e5d5c3] hover:border-[#27563c]'
            }`}
          >
            <div className="flex items-center justify-between text-xs text-[#7e7e7d] font-medium">
              <span>已完成</span>
              <CheckCircle2 className="w-3.5 h-3.5 text-[#27563c]" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-1.5">
              <strong className="text-2xl sm:text-3xl font-black text-[#27563c] tabular-nums">
                {loading ? '—' : metrics.completedCount}
              </strong>
              <span className="text-xs text-[#7e7e7d]">场</span>
            </div>
          </button>

          <button
            type="button"
            data-kpi="materials"
            onClick={() =>
              materialsPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
            }
            className="text-left p-4 rounded-[12px] bg-white border border-[#e5d5c3] hover:border-[#ff3e00] transition-all col-span-2 sm:col-span-1"
          >
            <div className="flex items-center justify-between text-xs text-[#7e7e7d] font-medium">
              <span>待备货物资</span>
              <PackageCheck className="w-3.5 h-3.5 text-[#ff3e00]" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-1.5">
              <strong
                className={`text-2xl sm:text-3xl font-black tabular-nums ${
                  metrics.unreadyMaterialCount > 0 ? 'text-[#ff3e00]' : 'text-[#008f55]'
                }`}
              >
                {loading ? '—' : metrics.unreadyMaterialCount}
              </strong>
              <span className="text-xs text-[#7e7e7d]">项</span>
            </div>
          </button>
        </section>

        {/* 主工作区：左侧 8 列排期队列 + 右侧 4 列待备货物资与业务入口 */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* 左侧：排期工作台 */}
          <div
            className="lg:col-span-8 rounded-[12px] bg-white border border-[#e5d5c3] overflow-hidden"
            data-testid="schedule-panel"
          >
            {/* 排期工具栏 */}
            <div className="p-4 border-b border-[#f2f0ed] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 flex-wrap">
                <div
                  role="tablist"
                  aria-label="排期范围"
                  className="inline-flex rounded-[8px] border border-[#e5d5c3] p-0.5 bg-[#f6f4ef] text-xs"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={scope === 'upcoming'}
                    onClick={() => setScope('upcoming')}
                    className={`px-2.5 py-1 rounded-[6px] font-semibold transition-colors ${
                      scope === 'upcoming'
                        ? 'bg-white text-[#121212] shadow-2xs'
                        : 'text-[#7e7e7d] hover:text-[#121212]'
                    }`}
                  >
                    近期排期
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={scope === 'month'}
                    onClick={() => setScope('month')}
                    className={`px-2.5 py-1 rounded-[6px] font-semibold transition-colors ${
                      scope === 'month'
                        ? 'bg-white text-[#121212] shadow-2xs'
                        : 'text-[#7e7e7d] hover:text-[#121212]'
                    }`}
                  >
                    {selY}年{selM}月 ({metrics.totalCount})
                  </button>
                </div>

                {/* 状态筛选 */}
                <div className="flex items-center gap-1">
                  {STATUS_FILTER_OPTIONS.map((opt) => {
                    const active = statusFilter === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        data-filter-status={opt.value}
                        aria-pressed={active}
                        onClick={() => setStatusFilter(opt.value)}
                        className={`px-2.5 py-1 rounded-full text-xs font-semibold transition-colors ${
                          active
                            ? 'bg-[#121212] text-white'
                            : 'bg-[#f6f4ef] text-[#474645] hover:bg-[#ede9e2]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 即时搜索 */}
              <div className="relative sm:w-52">
                <Search className="w-3.5 h-3.5 text-[#7e7e7d] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="搜索活动或场地"
                  aria-label="搜索活动或场地"
                  data-testid="schedule-search-input"
                  className="w-full h-8 pl-8 pr-7 rounded-[8px] bg-[#fbfaf9] border border-[#e5d5c3] text-xs text-[#121212] placeholder:text-[#7e7e7d] focus:outline-none focus:border-[#121212]"
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="清除搜索"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[#7e7e7d] hover:text-[#121212]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {error && (
              <div className="m-4 p-3 bg-[#ff2b3a]/10 text-[#ff2b3a] text-xs rounded-[8px] border border-[#ff2b3a]/20">
                {error}
              </div>
            )}

            {/* 活动列表 */}
            {loading ? (
              <div className="p-8 space-y-3" aria-busy="true">
                {[0, 1, 2, 3].map((idx) => (
                  <div
                    key={idx}
                    className="h-14 rounded-[10px] bg-[#f6f4ef] animate-pulse"
                  />
                ))}
              </div>
            ) : displayedEvents.length === 0 ? (
              <div className="py-12 px-4 text-center space-y-3">
                <p className="text-sm font-semibold text-[#343433]">
                  {searchQuery || statusFilter !== 'all'
                    ? '无匹配排期'
                    : scope === 'month'
                    ? `${selY}年${selM}月暂无排期`
                    : '近期暂无待办排期'}
                </p>
                <div className="flex items-center justify-center gap-2">
                  {(searchQuery || statusFilter !== 'all') && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setStatusFilter('all');
                      }}
                      className="btn-sand-pill px-3.5 py-1.5 rounded-full text-xs font-semibold"
                    >
                      重置筛选
                    </button>
                  )}
                  <Link
                    href="/yanxue-calendar?action=new"
                    className="btn-dark-pill px-4 py-1.5 rounded-full text-xs font-semibold"
                  >
                    ＋ 排期新活动
                  </Link>
                </div>
              </div>
            ) : (
              <div className="divide-y divide-[#f2f0ed]">
                {displayedEvents.map((e) => {
                  const isDone = e.status === 'completed';
                  const isPending = e.status === 'pending' || e.status === 'booking';
                  const startStr = e.startTime || '09:00';
                  const durStr = e.duration || '2小时';
                  const endStr = computeEndTime(startStr, durStr);
                  const unreadyCount = (e.materials || []).filter((m) => !m.done).length;

                  return (
                    <Link
                      key={e.id}
                      href={`/yanxue-calendar?eventId=${encodeURIComponent(e.id)}&date=${encodeURIComponent(e.date)}`}
                      data-event-id={e.id}
                      data-status={e.status}
                      className="group px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#fbfaf9] transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-13 py-1 rounded-[8px] bg-[#f6f4ef] border border-[#e5d5c3]/80 text-center flex-shrink-0">
                          <span className="block text-xs font-extrabold text-[#121212] tabular-nums">
                            {e.date.slice(5).replace('-', '/')}
                          </span>
                          <span className="block text-[10px] font-mono font-bold text-[#27563c]">
                            {startStr}
                          </span>
                        </div>

                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <strong className="text-sm font-bold text-[#121212] truncate group-hover:text-[#ff3e00] transition-colors">
                              {e.name}
                            </strong>
                            <span className="text-[11px] font-mono text-[#27563c] bg-[#edf7f0] px-1.5 py-0.5 rounded-[5px]">
                              {startStr}-{endStr}
                            </span>
                            {unreadyCount > 0 && !isDone && (
                              <span className="text-[11px] font-semibold text-[#ff3e00] bg-[#ff3e00]/10 px-1.5 py-0.5 rounded-[5px]">
                                缺 {unreadyCount} 项物资
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-3 text-xs text-[#7e7e7d] mt-1">
                            <span className="inline-flex items-center gap-1 tabular-nums">
                              <Users className="w-3.5 h-3.5" />
                              {e.people || 0} 人
                            </span>
                            <span className="inline-flex items-center gap-1 truncate">
                              <MapPin className="w-3.5 h-3.5 flex-shrink-0" />
                              {e.place || '待定'}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        {isPending && (
                          <button
                            type="button"
                            onClick={(ev) => void updateEventStatus(ev, e, 'confirmed')}
                            className="text-xs px-2.5 py-1 rounded-full font-semibold bg-[#ffbb26]/20 text-[#9a6700] hover:bg-[#ffbb26]/35 border border-[#ffbb26]/40 transition-colors"
                          >
                            确认
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={(ev) =>
                            void updateEventStatus(ev, e, isDone ? 'confirmed' : 'completed')
                          }
                          aria-pressed={isDone}
                          className={`inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-full font-semibold border transition-colors ${
                            isDone
                              ? 'bg-[#27563c] text-white border-[#27563c] hover:bg-[#1e4530]'
                              : 'bg-white text-[#27563c] border-[#27563c]/40 hover:bg-[#edf7f0]'
                          }`}
                        >
                          <Check className="w-3 h-3 stroke-[2.5]" />
                          <span>{isDone ? '已完成' : '完成'}</span>
                        </button>

                        {!isDone && !isPending && (
                          <span className="hidden sm:inline-block text-[11px] px-2 py-0.5 rounded-full font-semibold bg-[#00c978]/15 text-[#008f55]">
                            {STATUS_LABELS[e.status] || e.status}
                          </span>
                        )}

                        <ArrowRight className="w-4 h-4 text-[#7e7e7d] group-hover:text-[#121212] transition-colors" />
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>

          {/* 右侧：待备货物资清单 + 模块快捷入口 */}
          <div className="lg:col-span-4 space-y-5">
            {/* 待备货物资（可直接勾选） */}
            <section
              ref={materialsPanelRef}
              aria-label="待备货物资"
              data-testid="pending-materials-panel"
              className="rounded-[12px] bg-white border border-[#e5d5c3] overflow-hidden"
            >
              <div className="px-4 py-3 border-b border-[#f2f0ed] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <PackageCheck className="w-4 h-4 text-[#ff3e00]" />
                  <h2 className="text-sm font-bold text-[#121212]">待备货物资</h2>
                  <span className="text-xs font-mono font-bold px-1.5 py-0.5 rounded-full bg-[#f2f0ed] text-[#121212]">
                    {pendingMaterials.length}
                  </span>
                </div>
                <Link
                  href="/yanxue-calendar/materials"
                  className="text-xs font-semibold text-[#474645] hover:text-[#121212] inline-flex items-center gap-1"
                >
                  物资中心
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>

              {loading ? (
                <div className="p-4 space-y-2.5">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="h-10 rounded-[8px] bg-[#f6f4ef] animate-pulse" />
                  ))}
                </div>
              ) : pendingMaterials.length === 0 ? (
                <div className="py-8 px-4 text-center flex flex-col items-center gap-1.5">
                  <CheckCircle2 className="w-6 h-6 text-[#008f55]" />
                  <span className="text-xs font-semibold text-[#343433]">全部已备齐</span>
                </div>
              ) : (
                <div className="divide-y divide-[#f2f0ed]">
                  {pendingMaterials.slice(0, 8).map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      data-material-item={item.key}
                      onClick={() =>
                        void handleCheckMaterial(
                          item.eventId,
                          item.materialIndex,
                          item.materialName
                        )
                      }
                      className="w-full text-left px-4 py-2.5 hover:bg-[#fbfaf9] transition-colors flex items-start gap-2.5 group"
                    >
                      <span className="mt-0.5 w-4 h-4 rounded-[4px] border border-[#d4c4b0] group-hover:border-[#27563c] group-hover:bg-[#edf7f0] flex items-center justify-center flex-shrink-0 transition-colors">
                        <Check className="w-3 h-3 text-[#27563c] opacity-0 group-hover:opacity-100 transition-opacity" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <span className="block text-xs font-semibold text-[#121212] truncate">
                          {item.materialName}
                        </span>
                        <span className="block text-[11px] text-[#7e7e7d] truncate mt-0.5">
                          {item.eventDate.slice(5)} · {item.eventName}
                        </span>
                      </div>
                    </button>
                  ))}
                  {pendingMaterials.length > 8 && (
                    <Link
                      href="/yanxue-calendar/materials"
                      className="block py-2.5 text-center text-xs font-semibold text-[#27563c] hover:bg-[#fbfaf9]"
                    >
                      查看全部 {pendingMaterials.length} 项 →
                    </Link>
                  )}
                </div>
              )}
            </section>

            {/* 核心业务快捷入口 */}
            <section
              aria-label="业务模块"
              data-testid="module-shortcuts"
              className="rounded-[12px] bg-white border border-[#e5d5c3] p-4"
            >
              <div className="grid grid-cols-2 gap-2">
                {MODULE_SHORTCUTS.map((mod) => {
                  const Icon = mod.icon;
                  const href =
                    mod.key === 'calendar'
                      ? `/yanxue-calendar?month=${selectedMonth}`
                      : mod.href;
                  return (
                    <Link
                      key={mod.key}
                      href={href}
                      data-module-key={mod.key}
                      className="group p-3 rounded-[9px] bg-[#fbfaf9] hover:bg-[#f2f0ed] border border-[#f2f0ed] hover:border-[#e5d5c3] flex items-center justify-between gap-2 transition-colors"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Icon className="w-4 h-4 text-[#343433] flex-shrink-0" />
                        <span className="text-xs font-semibold text-[#121212] truncate">
                          {mod.label}
                        </span>
                      </span>
                      <ArrowRight className="w-3.5 h-3.5 text-[#7e7e7d] group-hover:text-[#121212] flex-shrink-0" />
                    </Link>
                  );
                })}
              </div>
            </section>
          </div>
        </section>

        {toastMsg && (
          <output
            aria-live="polite"
            className="fixed bottom-5 right-5 z-50 px-4 py-2 rounded-full bg-[#121212] text-white text-xs font-semibold shadow-xl flex items-center gap-2"
          >
            <Check className="w-3.5 h-3.5 text-[#00c978]" />
            <span>{toastMsg}</span>
          </output>
        )}
      </main>

      <footer className="border-t border-[#f2f0ed] bg-white/70">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#7e7e7d]">
          <span>{siteConfig.footerText}</span>
          <div className="flex items-center gap-4">
            {siteConfig.contactPhone && <span>联系：{siteConfig.contactPhone}</span>}
            <Link href="/admin" className="hover:text-[#121212] font-semibold transition-colors">
              后台管理
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
