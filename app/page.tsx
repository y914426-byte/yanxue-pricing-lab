'use client';

import { useEffect, useMemo, useState } from 'react';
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
  Sparkles,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Check
} from 'lucide-react';
import { MascotClusterLeft, MascotClusterRight } from '@/components/family-mascots';
import { getBeijingToday, getBeijingMonth, computeEndTime } from '@/lib/beijing-time';

type Event = {
  id: string;
  date: string;
  startTime?: string;
  duration?: string;
  name: string;
  people: number;
  place: string;
  status: string;
  materials: { name: string; done: boolean }[];
};

const statusText: Record<string, string> = {
  confirmed: '已确定',
  pending: '待确认',
  booking: '预约中',
  postponed: '已延期',
  completed: '已完成',
  cancelled: '已取消',
};

// 精品江南农耕研学方案示范
const featuredSchemes = [
  {
    title: '江南稻香探秘 · 水稻全生命周期与农耕手作',
    grade: '小学 1-6 年级 / 亲子家庭',
    duration: '1 日研学 (09:00 - 16:00)',
    highlights: ['水稻田间生态观察', '传统石磨碾米与脱粒', '非遗五彩稻香饭手作'],
    targetPrice: '¥ 198 / 人',
    badge: '秋季爆款',
  },
  {
    title: '二十四节气智慧 · 农事节令与非遗草木染',
    grade: '中小学全学段 / 研学团',
    duration: '1 日研学 (09:30 - 15:30)',
    highlights: ['农耕二十四节气探源', '田间植物采摘识百草', '传统板蓝草木染织体验'],
    targetPrice: '¥ 218 / 人',
    badge: '传统文化',
  },
  {
    title: '小小水利家 · 江南圩田系统与古代水车研造',
    grade: '小学 3 年级以上 / 初中',
    duration: '1 日研学 (09:00 - 16:30)',
    highlights: ['太湖流域圩田水系探究', '古法龙骨水车踩水体验', '鲁班锁与微缩水车模型拼装'],
    targetPrice: '¥ 238 / 人',
    badge: 'STEAM 探究',
  },
];

export default function Home() {
  const defaultBeijingMonth = getBeijingMonth();
  const today = getBeijingToday();

  const [events, setEvents] = useState<Event[]>([]);
  const [canEdit, setCanEdit] = useState(false);
  const [selectedMonth, setSelectedMonth] = useState(defaultBeijingMonth);
  const [rightPanelMode, setRightPanelMode] = useState<'upcoming' | 'month'>('upcoming');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toastMsg, setToastMsg] = useState('');

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 2500);
  };

  const loadCalendar = () => {
    fetch('/api/learning-calendar', { cache: 'no-store' })
      .then(async (r) => {
        const d = (await r.json()) as any;
        if (!r.ok) throw new Error(d?.error || '读取日历失败');
        setEvents(d?.events || []);
        setCanEdit(!!d?.canEdit);
      })
      .catch((e) => {
        setError(e instanceof Error ? e.message : '日历暂不可用');
      })
      .finally(() => {
        setLoading(false);
      });
  };

  useEffect(() => {
    loadCalendar();
  }, []);

  const isCurrentMonth = selectedMonth === defaultBeijingMonth;
  const [selY, selM] = selectedMonth.split('-').map(Number);

  const shiftMonth = (delta: number) => {
    const d = new Date(selY, selM - 1 + delta, 1);
    const next = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    setSelectedMonth(next);
    if (next !== defaultBeijingMonth) {
      setRightPanelMode('month');
    }
  };

  // 可快速切换的月份列表（含当前月前后月份及所有有活动的月份）
  const quickMonths = useMemo(() => {
    const [cy, cm] = defaultBeijingMonth.split('-').map(Number);
    const set = new Set<string>();
    for (let offset = -1; offset <= 2; offset++) {
      const d = new Date(cy, cm - 1 + offset, 1);
      set.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    }
    events.forEach((e) => {
      if (e.date && e.date.length >= 7) set.add(e.date.slice(0, 7));
    });
    set.add(selectedMonth);
    return Array.from(set).sort();
  }, [events, defaultBeijingMonth, selectedMonth]);

  const monthEvents = useMemo(
    () =>
      events
        .filter((e) => e.date.startsWith(selectedMonth))
        .sort(
          (a, b) =>
            a.date.localeCompare(b.date) ||
            (a.startTime || '09:00').localeCompare(b.startTime || '09:00')
        ),
    [events, selectedMonth]
  );

  const completedCount = monthEvents.filter((e) => e.status === 'completed').length;
  const followups = monthEvents.filter((e) => e.status === 'pending' || e.status === 'booking');
  const unready = monthEvents.reduce(
    (n, e) => n + (e.materials || []).filter((m) => !m.done).length,
    0
  );

  const upcoming = useMemo(
    () =>
      events
        .filter((e) => e.date >= today && e.status !== 'cancelled')
        .sort(
          (a, b) =>
            a.date.localeCompare(b.date) ||
            (a.startTime || '09:00').localeCompare(b.startTime || '09:00')
        )
        .slice(0, 6),
    [events, today]
  );

  const displayedEvents = rightPanelMode === 'month' ? monthEvents : upcoming;

  // 一键切换活动“已完成 / 已确定”状态
  const toggleCompleted = async (ev: React.MouseEvent, target: Event) => {
    ev.preventDefault();
    ev.stopPropagation();
    const nextStatus = target.status === 'completed' ? 'confirmed' : 'completed';
    setEvents((prev) => prev.map((x) => (x.id === target.id ? { ...x, status: nextStatus } : x)));
    if (!canEdit) {
      showToast(
        nextStatus === 'completed'
          ? `✓ 已标记「${target.name}」为已完成`
          : `↺ 已恢复「${target.name}」为已确定状态`
      );
      return;
    }
    try {
      const r = await fetch('/api/learning-calendar', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: target.id, status: nextStatus }),
      });
      if (!r.ok) throw new Error('保存失败');
      showToast(
        nextStatus === 'completed'
          ? `🎉 已将「${target.name}」标记为已完成！`
          : `✓ 已将「${target.name}」恢复为已确定状态`
      );
      loadCalendar();
    } catch {
      loadCalendar();
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#fbfaf9] text-[#121212]">
      <GlobalNav active="overview" />

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-6 sm:px-8 py-8 space-y-10">
        {/* Banner Hero */}
        <section className="relative overflow-hidden rounded-[14px] bg-[#ffffff] border border-[#e5d5c3] px-6 py-12 sm:py-16 md:py-20 flex flex-col items-center justify-center text-center">
          <div className="absolute left-0 lg:left-4 top-1/2 -translate-y-1/2 w-48 sm:w-60 lg:w-72 hidden md:block pointer-events-none opacity-95">
            <MascotClusterLeft />
          </div>

          <div className="absolute right-0 lg:right-4 top-1/2 -translate-y-1/2 w-48 sm:w-60 lg:w-72 hidden md:block pointer-events-none opacity-95">
            <MascotClusterRight />
          </div>

          <div className="relative z-10 max-w-xl mx-auto space-y-5">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#f6f4ef] text-[#343433] text-xs font-semibold tracking-wider border border-[#e5d5c3]">
              <Sparkles className="w-3.5 h-3.5 text-[#d48f00]" />
              江南农耕文化研学 · 数字化运营平台
            </div>

            <h1 className="text-3xl sm:text-5xl font-black tracking-tight text-[#121212] leading-[1.15]">
              研学运营工作台
            </h1>

            <p className="text-[#474645] text-sm sm:text-base leading-relaxed max-w-lg mx-auto">
              覆盖方案策划、精准测算、排期日历与物资备货四大关键环节。让每一场田野农耕研学有据可依、高效协同。
            </p>

            <div className="pt-3 flex flex-wrap items-center justify-center gap-3">
              <a
                href="/pricing"
                className="btn-dark-pill inline-flex items-center gap-2 text-xs sm:text-sm font-semibold px-6 py-3 rounded-full transition-all hover:scale-[1.02] shadow-sm"
                style={{ backgroundColor: '#121212', color: '#ffffff' }}
              >
                <Calculator className="w-4 h-4 text-white" />
                <span style={{ color: '#ffffff' }}>开始成本测算</span>
              </a>

              <a
                href={`/yanxue-calendar?month=${selectedMonth}`}
                className="btn-sand-pill inline-flex items-center gap-2 text-xs sm:text-sm font-semibold px-5 py-3 rounded-full border border-[#e5d5c3] transition-all hover:scale-[1.02]"
                style={{ backgroundColor: '#f6f4ef', color: '#121212' }}
              >
                <CalendarIcon className="w-4 h-4 text-[#d48f00]" />
                <span style={{ color: '#121212' }}>查看排期日历</span>
              </a>

              <a
                href="/scheme-import"
                className="btn-sand-pill inline-flex items-center gap-2 text-xs sm:text-sm font-semibold px-5 py-3 rounded-full border border-[#e5d5c3] transition-all hover:scale-[1.02]"
                style={{ backgroundColor: '#f6f4ef', color: '#121212' }}
              >
                <FileText className="w-4 h-4 text-[#0086fc]" />
                <span style={{ color: '#121212' }}>导入新方案</span>
              </a>
            </div>

            <div className="flex md:hidden items-center justify-center gap-2 pt-2 text-xs text-[#7e7e7d]">
              <span>🌾 探秘自然</span>
              <span>·</span>
              <span>🌱 躬耕田野</span>
              <span>·</span>
              <span>🎒 快乐研学</span>
            </div>
          </div>
        </section>

        {/* 顶部月度实时运营速览（默认本月，支持切换任意月份） */}
        <section className="rounded-[12px] bg-[#ffffff] border border-[#e5d5c3] p-5 sm:p-6">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between pb-4 mb-4 border-b border-[#f2f0ed] gap-3">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="w-2.5 h-2.5 rounded-full bg-[#00c978] animate-pulse" />
              <h2 className="text-sm font-bold text-[#121212]">
                {isCurrentMonth ? '本月实时运营速览' : `${selY}年${selM}月 运营统计速览`}
              </h2>
              <div className="flex items-center gap-1 bg-[#f6f4ef] px-1.5 py-0.5 rounded-full border border-[#e5d5c3]">
                <button
                  type="button"
                  onClick={() => shiftMonth(-1)}
                  className="p-0.5 hover:bg-white rounded-full text-[#474645] hover:text-[#121212] transition"
                  title="查看上个月统计"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="text-[11px] px-1.5 text-[#121212] font-bold">{selectedMonth}</span>
                <button
                  type="button"
                  onClick={() => shiftMonth(1)}
                  className="p-0.5 hover:bg-white rounded-full text-[#474645] hover:text-[#121212] transition"
                  title="查看下个月统计"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
              {!isCurrentMonth && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedMonth(defaultBeijingMonth);
                    setRightPanelMode('upcoming');
                  }}
                  className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[#27563c] text-white hover:bg-[#1e4530] transition"
                >
                  回到本月 ({defaultBeijingMonth})
                </button>
              )}
            </div>
            <span className="text-xs text-[#7e7e7d]">默认展示本月 · 可自由切换月份查看历史与未来排期统计</span>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
            <div className="p-4 rounded-[8px] bg-[#fbfaf9] border border-[#f2f0ed]">
              <span className="text-xs text-[#7e7e7d] block font-medium">
                {isCurrentMonth ? '本月出团场次' : `${selM}月出团场次`}
              </span>
              <strong className="text-2xl sm:text-3xl font-black text-[#121212] block mt-1">
                {loading ? '—' : monthEvents.length}{' '}
                <small className="text-xs font-normal text-[#7e7e7d]">场</small>
              </strong>
            </div>
            <div className="p-4 rounded-[8px] bg-[#fbfaf9] border border-[#f2f0ed]">
              <span className="text-xs text-[#7e7e7d] block font-medium">总服务人数</span>
              <strong className="text-2xl sm:text-3xl font-black text-[#121212] block mt-1">
                {loading ? '—' : monthEvents.reduce((n, e) => n + Number(e.people || 0), 0)}{' '}
                <small className="text-xs font-normal text-[#7e7e7d]">人</small>
              </strong>
            </div>
            <div className="p-4 rounded-[8px] bg-[#fbfaf9] border border-[#f2f0ed]">
              <span className="text-xs text-[#7e7e7d] block font-medium">已完成活动</span>
              <strong className="text-2xl sm:text-3xl font-black text-[#27563c] block mt-1">
                {loading ? '—' : completedCount}{' '}
                <small className="text-xs font-normal text-[#7e7e7d]">场</small>
              </strong>
            </div>
            <div className="p-4 rounded-[8px] bg-[#fbfaf9] border border-[#f2f0ed]">
              <span className="text-xs text-[#7e7e7d] block font-medium">待确认活动</span>
              <strong className="text-2xl sm:text-3xl font-black text-[#d48f00] block mt-1">
                {loading ? '—' : followups.length}{' '}
                <small className="text-xs font-normal text-[#7e7e7d]">场</small>
              </strong>
            </div>
            <div className="p-4 rounded-[8px] bg-[#fbfaf9] border border-[#f2f0ed] col-span-2 md:col-span-1">
              <span className="text-xs text-[#7e7e7d] block font-medium">待备货物资</span>
              <strong className="text-2xl sm:text-3xl font-black text-[#00c978] block mt-1">
                {loading ? '—' : unready}{' '}
                <small className="text-xs font-normal text-[#7e7e7d]">项</small>
              </strong>
            </div>
          </div>
        </section>

        {/* 核心工作区卡片 */}
        <section className="space-y-4">
          <div className="flex justify-between items-end">
            <div>
              <span className="text-xs font-bold text-[#7e7e7d] tracking-wider uppercase">WORKSPACES</span>
              <h2 className="text-2xl font-bold text-[#121212]">研学运营核心工作区</h2>
              <p className="text-sm text-[#474645] mt-1">覆盖研学活动全生命周期业务流程</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {/* 01 方案库 */}
            <a
              href="/schemes"
              className="group p-6 rounded-[10px] bg-white border border-[#e5d5c3] hover:border-[#121212] transition-all flex flex-col justify-between"
            >
              <div className="space-y-4">
                <div className="flex justify-between items-center">
                  <div className="w-11 h-11 rounded-full bg-[#64c6ff]/15 text-[#0086fc] flex items-center justify-center">
                    <BookOpen className="w-5 h-5" />
                  </div>
                  <span className="text-[11px] font-bold tracking-wider text-[#7e7e7d]">WORKSPACE 01</span>
                </div>
                <div>
                  <h3 className="text-lg font-bold text-[#121212] group-hover:text-[#ff3e00] transition-colors">
                    研学方案库
                  </h3>
                  <p className="text-xs text-[#474645] mt-2 leading-relaxed">
                    沉淀农耕文化精品教案，解析课程目标、行程与物料需求。
                  </p>
                </div>
              </div>
              <div className="mt-6 pt-4 border-t border-[#f2f0ed] flex items-center justify-between text-xs font-semibold text-[#121212] group-hover:text-[#ff3e00]">
                <span>进入方案库</span>
                <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
              </div>
            </a>

            {/* 02 定价台 */}
            <a
              href="/pricing"
              className="group p-6 rounded-[10px] bg-white border border-[#e5d5c3] hover:border-[#121212] transition-all flex flex-col justify-between"
            >
              <div className="space-y-4">
                <div className="flex justify-between items-center">
                  <div className="w-11 h-11 rounded-full bg-[#ffbb26]/20 text-[#d48f00] flex items-center justify-center">
                    <Calculator className="w-5 h-5" />
                  </div>
                  <span className="text-[11px] font-bold tracking-wider text-[#7e7e7d]">WORKSPACE 02</span>
                </div>
                <div>
                  <h3 className="text-lg font-bold text-[#121212] group-hover:text-[#ff3e00] transition-colors">
                    研学定价台
                  </h3>
                  <p className="text-xs text-[#474645] mt-2 leading-relaxed">
                    按人/组精准核算成本，实时计算保本售价、毛利率与云端档案。
                  </p>
                </div>
              </div>
              <div className="mt-6 pt-4 border-t border-[#f2f0ed] flex items-center justify-between text-xs font-semibold text-[#121212] group-hover:text-[#ff3e00]">
                <span>开始定价测算</span>
                <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
              </div>
            </a>

            {/* 03 日历台 */}
            <a
              href={`/yanxue-calendar?month=${selectedMonth}`}
              className="group p-6 rounded-[10px] bg-white border border-[#e5d5c3] hover:border-[#121212] transition-all flex flex-col justify-between"
            >
              <div className="space-y-4">
                <div className="flex justify-between items-center">
                  <div className="w-11 h-11 rounded-full bg-[#00c978]/15 text-[#00c978] flex items-center justify-center">
                    <CalendarIcon className="w-5 h-5" />
                  </div>
                  <span className="text-[11px] font-bold tracking-wider text-[#7e7e7d]">WORKSPACE 03</span>
                </div>
                <div>
                  <h3 className="text-lg font-bold text-[#121212] group-hover:text-[#ff3e00] transition-colors">
                    活动排期日历
                  </h3>
                  <p className="text-xs text-[#474645] mt-2 leading-relaxed">
                    支持同日多场次时间轴、持续时长设置与一键完成状态标记。
                  </p>
                </div>
              </div>
              <div className="mt-6 pt-4 border-t border-[#f2f0ed] flex items-center justify-between text-xs font-semibold text-[#121212] group-hover:text-[#ff3e00]">
                <span>查看排期日历</span>
                <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
              </div>
            </a>

            {/* 04 物资中心 */}
            <a
              href="/yanxue-calendar/materials"
              className="group p-6 rounded-[10px] bg-white border border-[#e5d5c3] hover:border-[#121212] transition-all flex flex-col justify-between"
            >
              <div className="space-y-4">
                <div className="flex justify-between items-center">
                  <div className="w-11 h-11 rounded-full bg-[#9f4fff]/15 text-[#9f4fff] flex items-center justify-center">
                    <PackageCheck className="w-5 h-5" />
                  </div>
                  <span className="text-[11px] font-bold tracking-wider text-[#7e7e7d]">WORKSPACE 04</span>
                </div>
                <div>
                  <h3 className="text-lg font-bold text-[#121212] group-hover:text-[#ff3e00] transition-colors">
                    物资准备中心
                  </h3>
                  <p className="text-xs text-[#474645] mt-2 leading-relaxed">
                    按月汇总备货需求，直观勾选准备进度，避免活动现场物料遗漏。
                  </p>
                </div>
              </div>
              <div className="mt-6 pt-4 border-t border-[#f2f0ed] flex items-center justify-between text-xs font-semibold text-[#121212] group-hover:text-[#ff3e00]">
                <span>管理备货物资</span>
                <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
              </div>
            </a>
          </div>
        </section>

        {/* 运营概览与近期活动（核心升级：默认本月，支持一键选择其他月份统计与查看） */}
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* 左侧：月度运营概览看板（用户截图红框区域） */}
          <div className="lg:col-span-1 p-6 rounded-[14px] bg-white border border-[#e5d5c3] shadow-xs flex flex-col justify-between space-y-5">
            <div className="space-y-4">
              {/* 顶部标题 + 左右月份切换器 */}
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="text-[11px] font-bold text-[#7e7e7d] tracking-wider uppercase block">
                    {isCurrentMonth ? 'THIS MONTH · 默认本月' : 'MONTHLY STATS · 月度统计'}
                  </span>
                  <h3 className="text-xl font-extrabold text-[#121212] mt-0.5">
                    {isCurrentMonth ? '本月运营概览' : `${selY}年${selM}月 运营概览`}
                  </h3>
                </div>

                {/* 月份左右切换按钮 + 年月选择器 */}
                <div className="flex items-center gap-1 bg-[#f6f4ef] p-1 rounded-xl border border-[#e5d5c3]">
                  <button
                    type="button"
                    aria-label="上个月"
                    onClick={() => shiftMonth(-1)}
                    className="w-7 h-7 rounded-lg bg-white hover:bg-[#edf5ef] text-[#343433] hover:text-[#27563c] flex items-center justify-center shadow-3xs transition"
                    title="切换到上个月"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <input
                    type="month"
                    aria-label="选择月份"
                    value={selectedMonth}
                    onChange={(e) => {
                      if (e.target.value) {
                        setSelectedMonth(e.target.value);
                        if (e.target.value !== defaultBeijingMonth) {
                          setRightPanelMode('month');
                        }
                      }
                    }}
                    className="text-xs font-bold text-[#121212] bg-transparent px-1.5 py-0.5 cursor-pointer focus:outline-none w-[98px]"
                    title="点击选择任意月份"
                  />
                  <button
                    type="button"
                    aria-label="下个月"
                    onClick={() => shiftMonth(1)}
                    className="w-7 h-7 rounded-lg bg-white hover:bg-[#edf5ef] text-[#343433] hover:text-[#27563c] flex items-center justify-center shadow-3xs transition"
                    title="切换到下个月"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* 月份快捷选择按钮组（一键看其他月份情况，随时回到本月） */}
              <div className="flex items-center gap-1.5 flex-wrap pt-1">
                {quickMonths.map((qm) => {
                  const isSel = qm === selectedMonth;
                  const isCur = qm === defaultBeijingMonth;
                  const mNum = Number(qm.slice(5));
                  const cnt = events.filter((e) => e.date.startsWith(qm)).length;
                  return (
                    <button
                      key={qm}
                      type="button"
                      onClick={() => {
                        setSelectedMonth(qm);
                        if (qm !== defaultBeijingMonth) {
                          setRightPanelMode('month');
                        }
                      }}
                      className={`text-[11px] px-2.5 py-1 rounded-lg font-bold transition-all border flex items-center gap-1 ${
                        isSel
                          ? 'bg-[#27563c] text-white border-[#27563c] shadow-2xs'
                          : 'bg-[#fbfaf9] text-[#474645] border-[#e5d5c3] hover:border-[#27563c]'
                      }`}
                    >
                      <span>
                        {mNum}月{isCur ? '(本月)' : ''}
                      </span>
                      {cnt > 0 && (
                        <span
                          className={`text-[10px] px-1 rounded-full ${
                            isSel ? 'bg-white/20 text-white' : 'bg-[#f2f0ed] text-[#121212]'
                          }`}
                        >
                          {cnt}
                        </span>
                      )}
                    </button>
                  );
                })}
                {!isCurrentMonth && (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedMonth(defaultBeijingMonth);
                      setRightPanelMode('upcoming');
                    }}
                    className="text-[11px] px-2.5 py-1 rounded-lg font-bold bg-amber-50 text-amber-900 border border-amber-200 hover:bg-amber-100 inline-flex items-center gap-1 transition"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>回到本月</span>
                  </button>
                )}
              </div>

              {/* 4 宫格核心统计指标 */}
              <div className="grid grid-cols-2 gap-3.5">
                <div className="p-3.5 rounded-[10px] bg-[#fbfaf9] border border-[#f2f0ed]">
                  <div className="flex items-center justify-between text-[#7e7e7d] mb-1">
                    <span className="text-xs font-medium">
                      {isCurrentMonth ? '本月活动' : `${selM}月活动`}
                    </span>
                    <CalendarIcon className="w-4 h-4 text-[#121212]" />
                  </div>
                  <strong className="block text-2xl font-black text-[#121212]">
                    {loading ? '—' : monthEvents.length}{' '}
                    <small className="text-xs font-normal text-[#7e7e7d]">场</small>
                  </strong>
                  <span className="text-[11px] text-[#27563c] font-semibold mt-1 block">
                    ✓ 已完成 {loading ? '—' : completedCount} 场
                  </span>
                </div>

                <div className="p-3.5 rounded-[10px] bg-[#fbfaf9] border border-[#f2f0ed]">
                  <div className="flex items-center justify-between text-[#7e7e7d] mb-1">
                    <span className="text-xs font-medium">预计参与</span>
                    <Users className="w-4 h-4 text-[#121212]" />
                  </div>
                  <strong className="block text-2xl font-black text-[#121212]">
                    {loading ? '—' : monthEvents.reduce((n, e) => n + Number(e.people || 0), 0)}{' '}
                    <small className="text-xs font-normal text-[#7e7e7d]">人</small>
                  </strong>
                  <span className="text-[11px] text-[#7e7e7d] mt-1 block">
                    场均 {monthEvents.length ? Math.round(monthEvents.reduce((n, e) => n + Number(e.people || 0), 0) / monthEvents.length) : 0} 人
                  </span>
                </div>

                <div className="p-3.5 rounded-[10px] bg-[#fbfaf9] border border-[#f2f0ed]">
                  <div className="flex items-center justify-between text-[#7e7e7d] mb-1">
                    <span className="text-xs font-medium">待跟进确认</span>
                    <Clock className="w-4 h-4 text-[#d48f00]" />
                  </div>
                  <strong className="block text-2xl font-black text-[#d48f00]">
                    {loading ? '—' : followups.length}{' '}
                    <small className="text-xs font-normal text-[#7e7e7d]">场</small>
                  </strong>
                  <span className="text-[11px] text-[#7e7e7d] mt-1 block">
                    已确定 {monthEvents.filter((e) => e.status === 'confirmed').length} 场
                  </span>
                </div>

                <div className="p-3.5 rounded-[10px] bg-[#fbfaf9] border border-[#f2f0ed]">
                  <div className="flex items-center justify-between text-[#7e7e7d] mb-1">
                    <span className="text-xs font-medium">待准备物资</span>
                    <PackageCheck className="w-4 h-4 text-[#ff3e00]" />
                  </div>
                  <strong className="block text-2xl font-black text-[#ff3e00]">
                    {loading ? '—' : unready}{' '}
                    <small className="text-xs font-normal text-[#7e7e7d]">项</small>
                  </strong>
                  <span className="text-[11px] text-[#7e7e7d] mt-1 block">
                    跨场次待办汇总
                  </span>
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-[#f2f0ed] flex items-center justify-between gap-2">
              <a
                href="/yanxue-calendar/materials"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#121212] hover:text-[#ff3e00] hover:underline"
              >
                前往物资中心核对清单 <ArrowRight className="w-3.5 h-3.5" />
              </a>
              <a
                href={`/yanxue-calendar?month=${selectedMonth}`}
                className="text-xs font-bold text-[#27563c] hover:underline"
              >
                查看 {selM} 月日历 →
              </a>
            </div>
          </div>

          {/* 右侧：近期活动安排 / 所选月份活动列表（含活动开始时间、持续时长与一键完成按钮） */}
          <div className="lg:col-span-2 p-6 rounded-[14px] bg-white border border-[#e5d5c3] shadow-xs flex flex-col justify-between">
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="text-xs font-bold text-[#7e7e7d] tracking-wider uppercase">
                    {rightPanelMode === 'month' ? `${selectedMonth} EVENTS` : 'UPCOMING EVENTS'}
                  </span>
                  <h3 className="text-xl font-bold text-[#121212]">
                    {rightPanelMode === 'month'
                      ? `${selY}年${selM}月 活动排期明细 (${monthEvents.length}场)`
                      : '近期活动安排'}
                  </h3>
                </div>

                <div className="flex items-center gap-2">
                  <div className="flex rounded-lg border border-[#e5d5c3] p-0.5 bg-[#f6f4ef] text-xs">
                    <button
                      type="button"
                      onClick={() => setRightPanelMode('upcoming')}
                      className={`px-2.5 py-1 rounded-md font-bold transition ${
                        rightPanelMode === 'upcoming'
                          ? 'bg-white text-[#121212] shadow-2xs'
                          : 'text-[#7e7e7d]'
                      }`}
                    >
                      近期排期
                    </button>
                    <button
                      type="button"
                      onClick={() => setRightPanelMode('month')}
                      className={`px-2.5 py-1 rounded-md font-bold transition ${
                        rightPanelMode === 'month'
                          ? 'bg-white text-[#27563c] shadow-2xs'
                          : 'text-[#7e7e7d]'
                      }`}
                    >
                      {selM}月全部 ({monthEvents.length})
                    </button>
                  </div>

                  <a
                    href={`/yanxue-calendar?month=${selectedMonth}`}
                    className="text-xs font-semibold text-[#121212] hover:text-[#ff3e00] hover:underline inline-flex items-center gap-1 ml-1"
                  >
                    查看完整日历 <ArrowRight className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>

              {error && (
                <div className="p-3 bg-[#ff2b3a]/10 text-[#ff2b3a] text-xs rounded-[6px] border border-[#ff2b3a]/20">
                  {error}
                </div>
              )}

              {loading ? (
                <div className="py-12 text-center text-xs text-[#7e7e7d]">正在同步活动数据…</div>
              ) : displayedEvents.length === 0 ? (
                <div className="py-10 text-center space-y-3">
                  <div className="w-12 h-12 mx-auto rounded-full bg-[#f2f0ed] text-[#121212] flex items-center justify-center">
                    <CalendarIcon className="w-6 h-6" />
                  </div>
                  <p className="text-sm font-semibold text-[#121212]">
                    {rightPanelMode === 'month'
                      ? `${selY}年${selM}月 暂无排期活动`
                      : '近期暂无待举办活动'}
                  </p>
                  <p className="text-xs text-[#474645] max-w-sm mx-auto">
                    可点击下方按钮安排一场新活动，排期信息将自动同步到日历和物资中心。
                  </p>
                  <a
                    href={`/yanxue-calendar?action=new`}
                    className="btn-dark-pill inline-flex items-center gap-1.5 text-xs font-semibold px-4 py-2 rounded-full transition-colors"
                    style={{ backgroundColor: '#121212', color: '#ffffff' }}
                  >
                    <span style={{ color: '#ffffff' }}>＋ 立即安排活动</span>
                  </a>
                </div>
              ) : (
                <div className="divide-y divide-[#f2f0ed]">
                  {displayedEvents.map((e) => {
                    const isDone = e.status === 'completed';
                    const startStr = e.startTime || '09:00';
                    const durStr = e.duration || '2小时';
                    const endStr = computeEndTime(startStr, durStr);

                    return (
                      <a
                        key={e.id}
                        href={`/yanxue-calendar?eventId=${encodeURIComponent(e.id)}&date=${encodeURIComponent(e.date)}`}
                        className="group py-3.5 flex items-center justify-between gap-4 hover:bg-[#fbfaf9] px-2.5 -mx-2.5 rounded-[10px] transition-colors"
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div className="w-14 py-1.5 rounded-lg bg-[#f6f4ef] border border-[#e5d5c3]/70 text-center flex-shrink-0">
                            <span className="block text-xs font-extrabold text-[#121212]">
                              {e.date.slice(5).replace('-', '/')}
                            </span>
                            <span className="block text-[10px] font-mono font-bold text-[#27563c]">
                              {startStr}
                            </span>
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <strong className="block text-sm font-bold text-[#121212] truncate group-hover:text-[#ff3e00] transition-colors">
                                {e.name}
                              </strong>
                              <span className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold px-2 py-0.5 rounded-md bg-[#edf7f0] text-[#27563c] border border-[#c9e3d2]">
                                <Clock className="w-3 h-3" />
                                {startStr}-{endStr} · {durStr}
                              </span>
                            </div>
                            <div className="flex items-center gap-3 text-xs text-[#7e7e7d] mt-1">
                              <span className="flex items-center gap-1">
                                <Users className="w-3.5 h-3.5" /> {e.people || 0} 人
                              </span>
                              <span className="flex items-center gap-1 truncate">
                                <MapPin className="w-3.5 h-3.5 flex-shrink-0" /> {e.place || '场地待定'}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 flex-shrink-0">
                          {/* 一键切换是否已完成按钮 */}
                          <button
                            type="button"
                            onClick={(ev) => void toggleCompleted(ev, e)}
                            title={
                              isDone
                                ? '当前已完成，点击可改回「已确定」'
                                : '点击一键标记此活动为「已完成」'
                            }
                            className={`inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-full font-bold border transition-all ${
                              isDone
                                ? 'bg-[#27563c] text-white border-[#27563c] hover:bg-[#1e4530]'
                                : 'bg-white text-[#27563c] border-[#27563c]/40 hover:bg-[#edf7f0]'
                            }`}
                          >
                            <Check className="w-3 h-3 stroke-[2.5]" />
                            <span>{isDone ? '已完成' : '标记完成'}</span>
                          </button>

                          {!isDone && (
                            <span
                              className={`text-xs px-2.5 py-0.5 rounded-full font-semibold ${
                                e.status === 'confirmed'
                                  ? 'bg-[#00c978]/15 text-[#008f55]'
                                  : e.status === 'pending'
                                  ? 'bg-[#ffbb26]/25 text-[#9a6700]'
                                  : e.status === 'booking'
                                  ? 'bg-[#64c6ff]/20 text-[#0070c9]'
                                  : 'bg-[#f2f0ed] text-[#474645]'
                              }`}
                            >
                              {statusText[e.status] || e.status}
                            </span>
                          )}
                          <ArrowRight className="w-4 h-4 text-[#7e7e7d] group-hover:text-[#121212] group-hover:translate-x-0.5 transition-all" />
                        </div>
                      </a>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="pt-4 border-t border-[#f2f0ed] flex justify-between items-center text-xs text-[#7e7e7d]">
              <span>点击活动可查看完整时间轴与物资清单，也可直接点击右侧按钮标记完成</span>
              <a
                href="/yanxue-calendar?action=new"
                className="text-[#121212] font-semibold hover:text-[#ff3e00] hover:underline"
              >
                ＋ 新增排期
              </a>
            </div>
          </div>
        </section>

        {/* 精品江南农耕研学方案推荐 */}
        <section className="space-y-4">
          <div className="flex justify-between items-end">
            <div>
              <span className="text-xs font-bold text-[#7e7e7d] tracking-wider uppercase">
                FEATURED CURRICULUM
              </span>
              <h2 className="text-2xl font-bold text-[#121212]">江南农耕特色研学课程方案</h2>
              <p className="text-sm text-[#474645] mt-1">
                系统预置典型农耕研学场景，可一键导入并进行成本定价测算
              </p>
            </div>
            <a
              href="/schemes"
              className="text-xs font-semibold text-[#121212] hover:text-[#ff3e00] hover:underline inline-flex items-center gap-1"
            >
              查看全部方案 <ArrowRight className="w-3.5 h-3.5" />
            </a>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {featuredSchemes.map((scheme, idx) => (
              <div
                key={idx}
                className="p-6 rounded-[10px] bg-white border border-[#e5d5c3] flex flex-col justify-between space-y-5 hover:border-[#121212] transition-all"
              >
                <div className="space-y-3">
                  <div className="flex justify-between items-center">
                    <span className="text-xs px-2.5 py-0.5 rounded-[4px] bg-[#f2f0ed] text-[#343433] font-semibold border border-[#e5d5c3]">
                      {scheme.badge}
                    </span>
                    <span className="text-xs font-bold text-[#121212]">{scheme.targetPrice}</span>
                  </div>
                  <h3 className="text-base font-bold text-[#121212] leading-snug">{scheme.title}</h3>
                  <div className="text-xs text-[#474645] space-y-1">
                    <p>🎯 适合对象：{scheme.grade}</p>
                    <p>⏱ 活动时长：{scheme.duration}</p>
                  </div>
                  <div className="pt-2 border-t border-[#f2f0ed] space-y-1.5">
                    <span className="text-[11px] font-bold text-[#7e7e7d]">核心研学亮点：</span>
                    {scheme.highlights.map((h, i) => (
                      <div key={i} className="flex items-center gap-2 text-xs text-[#343433]">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#00c978] flex-shrink-0" />
                        <span>{h}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="pt-3 border-t border-[#f2f0ed] flex gap-2">
                  <a
                    href={`/pricing`}
                    className="btn-dark-pill flex-1 py-2.5 text-center text-xs font-semibold rounded-full transition-all hover:scale-[1.01]"
                    style={{ backgroundColor: '#121212', color: '#ffffff' }}
                  >
                    <span style={{ color: '#ffffff' }}>按此方案定价</span>
                  </a>
                  <a
                    href={`/yanxue-calendar`}
                    className="btn-sand-pill py-2.5 px-4 text-xs font-semibold rounded-full border border-[#e5d5c3] transition-all hover:scale-[1.01]"
                    style={{ backgroundColor: '#f6f4ef', color: '#121212' }}
                  >
                    <span style={{ color: '#121212' }}>排期</span>
                  </a>
                </div>
              </div>
            ))}
          </div>
        </section>

        {toastMsg && (
          <div className="fixed bottom-6 right-6 z-50 px-4 py-2.5 rounded-2xl bg-[#121212] text-white text-xs font-semibold shadow-xl flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#ffbb26]" />
            <span>{toastMsg}</span>
          </div>
        )}
      </main>

      <footer className="global-footer">
        <div className="global-footer-inner">
          <div>
            <strong>江南农耕研学 · 运营工作台</strong>
            <span className="ml-3 text-xs text-[#7e7e7d]">
              方案策划 · 成本测算 · 排期日历 · 备货跟踪
            </span>
          </div>
          <span>© 2026 江南农耕文化研学项目组 · All Rights Reserved</span>
        </div>
      </footer>
    </div>
  );
}
