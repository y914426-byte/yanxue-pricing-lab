/**
 * 运营工作台纯业务逻辑模块（无 React 依赖）
 * 统一月度 KPI 计算、活动筛选、待备货物资汇总与状态流转，保证视图与测试完全一致。
 */

export type EventMaterial = {
  name: string;
  done: boolean;
};

export type WorkbenchEvent = {
  id: string;
  date: string;
  startTime?: string;
  duration?: string;
  name: string;
  people: number;
  place: string;
  status: string;
  materials: EventMaterial[];
};

export type EventStatusFilter = 'all' | 'pending' | 'confirmed' | 'completed';
export type ScheduleScope = 'upcoming' | 'month';

export type QuickMonthItem = {
  month: string;
  monthNumber: number;
  count: number;
  isCurrent: boolean;
};

export type MonthMetrics = {
  monthEvents: WorkbenchEvent[];
  totalCount: number;
  totalPeople: number;
  avgPeople: number;
  completedCount: number;
  confirmedCount: number;
  pendingCount: number;
  unreadyMaterialCount: number;
};

export type PendingMaterialEntry = {
  key: string;
  eventId: string;
  eventName: string;
  eventDate: string;
  startTime: string;
  materialIndex: number;
  materialName: string;
};

export const STATUS_LABELS: Record<string, string> = {
  confirmed: '已确定',
  pending: '待确认',
  booking: '预约中',
  postponed: '已延期',
  completed: '已完成',
  cancelled: '已取消',
};

export function compareEventsChronologically(a: WorkbenchEvent, b: WorkbenchEvent): number {
  return (
    a.date.localeCompare(b.date) ||
    (a.startTime || '09:00').localeCompare(b.startTime || '09:00') ||
    a.id.localeCompare(b.id)
  );
}

/**
 * 偏移 YYYY-MM 月份字符串
 */
export function shiftYearMonth(yearMonth: string, delta: number): string {
  const [y, m] = yearMonth.split('-').map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m)) return yearMonth;
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/**
 * 构建快捷月份列表（包含当前月前后范围、已选中月以及所有有排期的月份）
 */
export function buildQuickMonths(
  events: readonly WorkbenchEvent[],
  currentMonth: string,
  selectedMonth: string
): QuickMonthItem[] {
  const set = new Set<string>();
  for (let offset = -1; offset <= 2; offset += 1) {
    set.add(shiftYearMonth(currentMonth, offset));
  }
  for (const event of events) {
    if (event.date && event.date.length >= 7) {
      set.add(event.date.slice(0, 7));
    }
  }
  set.add(selectedMonth);

  const counts = new Map<string, number>();
  for (const event of events) {
    if (event.date && event.date.length >= 7) {
      const ym = event.date.slice(0, 7);
      counts.set(ym, (counts.get(ym) ?? 0) + 1);
    }
  }

  return Array.from(set)
    .sort()
    .map((month) => ({
      month,
      monthNumber: Number(month.slice(5, 7)),
      count: counts.get(month) ?? 0,
      isCurrent: month === currentMonth,
    }));
}

/**
 * 计算指定月份的运营 KPI 指标（单一口径）
 */
export function computeMonthMetrics(
  events: readonly WorkbenchEvent[],
  selectedMonth: string
): MonthMetrics {
  const monthEvents = events
    .filter((e) => e.date.startsWith(selectedMonth))
    .sort(compareEventsChronologically);

  const totalCount = monthEvents.length;
  const totalPeople = monthEvents.reduce((sum, e) => sum + Number(e.people || 0), 0);
  const avgPeople = totalCount > 0 ? Math.round(totalPeople / totalCount) : 0;
  const completedCount = monthEvents.filter((e) => e.status === 'completed').length;
  const confirmedCount = monthEvents.filter((e) => e.status === 'confirmed').length;
  const pendingCount = monthEvents.filter(
    (e) => e.status === 'pending' || e.status === 'booking'
  ).length;
  const unreadyMaterialCount = monthEvents.reduce(
    (sum, e) => sum + (e.materials || []).filter((m) => !m.done).length,
    0
  );

  return {
    monthEvents,
    totalCount,
    totalPeople,
    avgPeople,
    completedCount,
    confirmedCount,
    pendingCount,
    unreadyMaterialCount,
  };
}

/**
 * 按视图范围、状态与关键词筛选工作台活动列表
 */
export function filterWorkbenchEvents(
  events: readonly WorkbenchEvent[],
  options: {
    scope: ScheduleScope;
    selectedMonth: string;
    today: string;
    statusFilter: EventStatusFilter;
    query: string;
    upcomingLimit?: number;
  }
): WorkbenchEvent[] {
  const { scope, selectedMonth, today, statusFilter, query, upcomingLimit = 12 } = options;

  let base: WorkbenchEvent[];
  if (scope === 'month') {
    base = events
      .filter((e) => e.date.startsWith(selectedMonth))
      .sort(compareEventsChronologically);
  } else {
    base = events
      .filter((e) => e.date >= today && e.status !== 'cancelled')
      .sort(compareEventsChronologically);
  }

  if (statusFilter === 'pending') {
    base = base.filter((e) => e.status === 'pending' || e.status === 'booking');
  } else if (statusFilter === 'confirmed') {
    base = base.filter((e) => e.status === 'confirmed');
  } else if (statusFilter === 'completed') {
    base = base.filter((e) => e.status === 'completed');
  }

  const trimmed = query.trim().toLowerCase();
  if (trimmed) {
    base = base.filter(
      (e) =>
        e.name.toLowerCase().includes(trimmed) ||
        (e.place || '').toLowerCase().includes(trimmed) ||
        e.date.includes(trimmed)
    );
  }

  if (scope === 'upcoming' && !trimmed && statusFilter === 'all') {
    return base.slice(0, upcomingLimit);
  }
  return base;
}

/**
 * 汇总当前视图范围内的未备货物资清单（按日期先后排序，支持直接勾选）
 */
export function collectPendingMaterials(
  events: readonly WorkbenchEvent[],
  options: {
    scope: ScheduleScope;
    selectedMonth: string;
    today: string;
  }
): PendingMaterialEntry[] {
  const { scope, selectedMonth, today } = options;
  const scopedEvents =
    scope === 'month'
      ? events.filter((e) => e.date.startsWith(selectedMonth) && e.status !== 'cancelled')
      : events.filter((e) => e.date >= today && e.status !== 'cancelled');

  const sorted = [...scopedEvents].sort(compareEventsChronologically);
  const items: PendingMaterialEntry[] = [];

  for (const event of sorted) {
    const materials = event.materials || [];
    for (let i = 0; i < materials.length; i += 1) {
      const m = materials[i];
      if (!m || m.done) continue;
      items.push({
        key: `${event.id}:${i}`,
        eventId: event.id,
        eventName: event.name,
        eventDate: event.date,
        startTime: event.startTime || '09:00',
        materialIndex: i,
        materialName: m.name,
      });
    }
  }

  return items;
}

/**
 * 不可变切换指定活动的某项物资完成状态
 */
export function toggleEventMaterial(
  events: readonly WorkbenchEvent[],
  eventId: string,
  materialIndex: number
): { nextEvents: WorkbenchEvent[]; updatedMaterials: EventMaterial[] | null } {
  let updatedMaterials: EventMaterial[] | null = null;
  const nextEvents = events.map((ev) => {
    if (ev.id !== eventId) return ev;
    const materials = (ev.materials || []).map((m, idx) =>
      idx === materialIndex ? { ...m, done: !m.done } : m
    );
    updatedMaterials = materials;
    return { ...ev, materials };
  });

  return { nextEvents, updatedMaterials };
}
