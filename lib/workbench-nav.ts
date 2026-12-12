/**
 * 全局导航与快捷动作单一数据源
 * 同时服务于桌面顶栏、更多菜单、移动端抽屉、全局命令面板（⌘K / Ctrl+K）及自动化测试/智能体定位。
 */

export type NavTab =
  | 'overview'
  | 'pricing'
  | 'calendar'
  | 'reviews'
  | 'materials'
  | 'schemes'
  | 'import'
  | 'learning'
  | 'prices';

export type NavGroup = 'primary' | 'more';

export type NavItemMeta = {
  key: NavTab;
  label: string;
  shortLabel: string;
  href: string;
  group: NavGroup;
  keywords: string[];
};

export type QuickActionMeta = {
  id: string;
  label: string;
  href: string;
  keywords: string[];
};

export const ALL_NAV_ITEMS: readonly NavItemMeta[] = [
  {
    key: 'overview',
    label: '运营总览',
    shortLabel: '总览',
    href: '/',
    group: 'primary',
    keywords: ['工作台', '首页', '总览', '看板', 'dashboard', 'home'],
  },
  {
    key: 'calendar',
    label: '活动日历',
    shortLabel: '排期日历',
    href: '/yanxue-calendar',
    group: 'primary',
    keywords: ['排期', '日历', '活动', '团期', 'calendar', 'schedule'],
  },
  {
    key: 'materials',
    label: '物资中心',
    shortLabel: '物资中心',
    href: '/yanxue-calendar/materials',
    group: 'primary',
    keywords: ['物资', '备货', '物料', '清单', 'materials', 'warehouse'],
  },
  {
    key: 'pricing',
    label: '研学定价台',
    shortLabel: '定价台',
    href: '/pricing',
    group: 'primary',
    keywords: ['定价', '成本', '测算', '报价', '毛利', 'pricing'],
  },
  {
    key: 'schemes',
    label: '研学方案库',
    shortLabel: '方案库',
    href: '/schemes',
    group: 'primary',
    keywords: ['方案', '教案', '课程', 'schemes'],
  },
  {
    key: 'reviews',
    label: '活动复盘库',
    shortLabel: '复盘库',
    href: '/reviews',
    group: 'primary',
    keywords: ['复盘', '总结', '照片', 'reviews'],
  },
  {
    key: 'import',
    label: '方案导入',
    shortLabel: '方案导入',
    href: '/scheme-import',
    group: 'more',
    keywords: ['导入', '上传', '文档', 'import'],
  },
  {
    key: 'prices',
    label: '价格数据库',
    shortLabel: '价格库',
    href: '/prices',
    group: 'more',
    keywords: ['价格', '单价', '采购', '参考', 'prices'],
  },
  {
    key: 'learning',
    label: '成本知识库',
    shortLabel: '知识库',
    href: '/learning',
    group: 'more',
    keywords: ['知识', '指南', '规则', 'learning'],
  },
] as const;

export const PRIMARY_NAV_ITEMS: readonly NavItemMeta[] = ALL_NAV_ITEMS.filter(
  (item) => item.group === 'primary'
);

export const MORE_NAV_ITEMS: readonly NavItemMeta[] = ALL_NAV_ITEMS.filter(
  (item) => item.group === 'more'
);

export const QUICK_ACTIONS: readonly QuickActionMeta[] = [
  {
    id: 'new-event',
    label: '排期新活动',
    href: '/yanxue-calendar?action=new',
    keywords: ['新建', '排期', '新增活动', 'new', 'event'],
  },
  {
    id: 'start-pricing',
    label: '开始成本测算',
    href: '/pricing',
    keywords: ['测算', '定价', '报价', 'pricing'],
  },
  {
    id: 'import-scheme',
    label: '导入新方案',
    href: '/scheme-import',
    keywords: ['导入', '方案', '上传', 'import'],
  },
] as const;

export function isMoreNavTab(active: NavTab): boolean {
  return MORE_NAV_ITEMS.some((item) => item.key === active);
}

export function matchNavItems(query: string): NavItemMeta[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...ALL_NAV_ITEMS];
  return ALL_NAV_ITEMS.filter(
    (item) =>
      item.label.toLowerCase().includes(q) ||
      item.shortLabel.toLowerCase().includes(q) ||
      item.href.toLowerCase().includes(q) ||
      item.keywords.some((kw) => kw.toLowerCase().includes(q))
  );
}

export function matchQuickActions(query: string): QuickActionMeta[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...QUICK_ACTIONS];
  return QUICK_ACTIONS.filter(
    (action) =>
      action.label.toLowerCase().includes(q) ||
      action.keywords.some((kw) => kw.toLowerCase().includes(q))
  );
}
