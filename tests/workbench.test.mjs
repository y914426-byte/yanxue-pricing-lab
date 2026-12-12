import assert from 'node:assert/strict';
import {
  ALL_NAV_ITEMS,
  PRIMARY_NAV_ITEMS,
  MORE_NAV_ITEMS,
  isMoreNavTab,
  matchNavItems,
  matchQuickActions,
} from '../lib/workbench-nav.ts';
import {
  shiftYearMonth,
  buildQuickMonths,
  computeMonthMetrics,
  filterWorkbenchEvents,
  collectPendingMaterials,
  toggleEventMaterial,
} from '../lib/workbench-metrics.ts';

// 1. 导航数据源完整性校验
assert.equal(
  PRIMARY_NAV_ITEMS.length + MORE_NAV_ITEMS.length,
  ALL_NAV_ITEMS.length,
  '主导航与更多导航之和应等于全部导航'
);
assert.equal(PRIMARY_NAV_ITEMS.length, 6, '桌面主导航应控制在 6 项以内防止溢出截断');
assert.equal(isMoreNavTab('import'), true);
assert.equal(isMoreNavTab('prices'), true);
assert.equal(isMoreNavTab('learning'), true);
assert.equal(isMoreNavTab('overview'), false);
assert.equal(matchNavItems('物资')[0]?.key, 'materials');
assert.equal(matchNavItems('pricing')[0]?.key, 'pricing');
assert.equal(matchQuickActions('排期')[0]?.id, 'new-event');

// 2. 月份偏移与跨年边界
assert.equal(shiftYearMonth('2026-11', 1), '2026-12');
assert.equal(shiftYearMonth('2026-12', 1), '2027-01');
assert.equal(shiftYearMonth('2026-01', -1), '2025-12');

// 3. 工作台 KPI 与筛选逻辑
const sampleEvents = [
  {
    id: 'e1',
    date: '2026-11-10',
    startTime: '09:00',
    duration: '全天 (6小时)',
    name: '江南稻香探秘',
    people: 120,
    place: '太湖农耕基地',
    status: 'completed',
    materials: [
      { name: '镰刀', done: true },
      { name: '草帽', done: true },
    ],
  },
  {
    id: 'e2',
    date: '2026-11-24',
    startTime: '09:30',
    duration: '半天 (3小时)',
    name: '草木染非遗体验',
    people: 80,
    place: '染坊工坊',
    status: 'pending',
    materials: [
      { name: '板蓝根染液', done: false },
      { name: '白棉布', done: true },
    ],
  },
  {
    id: 'e3',
    date: '2026-11-26',
    startTime: '13:30',
    duration: '2小时',
    name: '古法水车研造',
    people: 100,
    place: '水利研学区',
    status: 'confirmed',
    materials: [{ name: '水车木件', done: false }],
  },
  {
    id: 'e4',
    date: '2026-12-03',
    startTime: '09:00',
    duration: '2小时',
    name: '冬日农事观察',
    people: 60,
    place: '大棚基地',
    status: 'booking',
    materials: [{ name: '观察手册', done: false }],
  },
];

const metrics = computeMonthMetrics(sampleEvents, '2026-11');
assert.equal(metrics.totalCount, 3);
assert.equal(metrics.totalPeople, 300);
assert.equal(metrics.avgPeople, 100);
assert.equal(metrics.completedCount, 1);
assert.equal(metrics.confirmedCount, 1);
assert.equal(metrics.pendingCount, 1);
assert.equal(metrics.unreadyMaterialCount, 2);

const quickMonths = buildQuickMonths(sampleEvents, '2026-11', '2026-11');
assert.equal(quickMonths.find((m) => m.month === '2026-11')?.count, 3);
assert.equal(quickMonths.find((m) => m.month === '2026-11')?.isCurrent, true);
assert.equal(quickMonths.find((m) => m.month === '2026-12')?.count, 1);

// 4. 视图范围、状态与搜索过滤
const upcomingAll = filterWorkbenchEvents(sampleEvents, {
  scope: 'upcoming',
  selectedMonth: '2026-11',
  today: '2026-11-22',
  statusFilter: 'all',
  query: '',
});
assert.deepEqual(
  upcomingAll.map((e) => e.id),
  ['e2', 'e3', 'e4']
);

const monthPending = filterWorkbenchEvents(sampleEvents, {
  scope: 'month',
  selectedMonth: '2026-11',
  today: '2026-11-22',
  statusFilter: 'pending',
  query: '',
});
assert.deepEqual(
  monthPending.map((e) => e.id),
  ['e2']
);

const searchPlace = filterWorkbenchEvents(sampleEvents, {
  scope: 'month',
  selectedMonth: '2026-11',
  today: '2026-11-22',
  statusFilter: 'all',
  query: '水车',
});
assert.deepEqual(
  searchPlace.map((e) => e.id),
  ['e3']
);

// 5. 待备货物资汇总与不可变勾选
const pendingMaterials = collectPendingMaterials(sampleEvents, {
  scope: 'month',
  selectedMonth: '2026-11',
  today: '2026-11-22',
});
assert.deepEqual(
  pendingMaterials.map((m) => `${m.eventId}:${m.materialName}`),
  ['e2:板蓝根染液', 'e3:水车木件']
);

const toggled = toggleEventMaterial(sampleEvents, 'e2', 0);
assert.equal(toggled.updatedMaterials?.[0]?.done, true);
assert.equal(sampleEvents[1].materials[0].done, false, '原数组不应被就地修改');
assert.equal(
  collectPendingMaterials(toggled.nextEvents, {
    scope: 'month',
    selectedMonth: '2026-11',
    today: '2026-11-22',
  }).length,
  1
);

console.log('Passed: workbench navigation registry, KPI metrics, filters, and material checklist.');
