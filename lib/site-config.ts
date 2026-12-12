/**
 * 全站动态配置定义与校验（客户端与服务端共用，无服务端运行时依赖）
 */

export type AnnouncementType = 'info' | 'warning' | 'success';

export type NavModuleItem = {
  id: string;
  key: string;
  label: string;
  href: string;
  desc: string;
  icon: string;
  enabled: boolean;
  builtin?: boolean;
};

export type WorkspaceCardItem = {
  id: string;
  badge: string;
  title: string;
  desc: string;
  ctaText: string;
  href: string;
  icon: string;
  accent: string;
  enabled: boolean;
};

export type FeaturedSchemeItem = {
  id: string;
  title: string;
  grade: string;
  duration: string;
  highlights: string[];
  targetPrice: string;
  badge: string;
  pricingHref?: string;
  calendarHref?: string;
  enabled: boolean;
};

export type HomeSectionsConfig = {
  showHero: boolean;
  showMonthlyBanner: boolean;
  showWorkspaces: boolean;
  showOverviewAndSchedule: boolean;
  showFeaturedSchemes: boolean;
};

export type SiteConfig = {
  brandName: string;
  brandMark: string;
  heroBadge: string;
  workbenchTitle: string;
  workbenchSubtitle: string;
  announcementEnabled: boolean;
  announcementText: string;
  announcementType: AnnouncementType;
  contactPhone: string;
  contactWechat: string;
  defaultLocation: string;
  footerText: string;
  homeSections: HomeSectionsConfig;
  navModules: NavModuleItem[];
  workspaceCards: WorkspaceCardItem[];
  featuredSchemes: FeaturedSchemeItem[];
  updatedAt?: string;
  updatedBy?: string;
};

export const DEFAULT_HOME_SECTIONS: HomeSectionsConfig = {
  showHero: true,
  showMonthlyBanner: true,
  showWorkspaces: true,
  showOverviewAndSchedule: true,
  showFeaturedSchemes: true,
};

export const DEFAULT_NAV_MODULES: NavModuleItem[] = [
  { id: 'nav-overview', key: 'overview', label: '运营总览', href: '/', desc: '数据速览与近期动态', icon: 'sparkles', enabled: true, builtin: true },
  { id: 'nav-calendar', key: 'calendar', label: '活动日历', href: '/yanxue-calendar', desc: '团期排期与日程状态', icon: 'calendar', enabled: true, builtin: true },
  { id: 'nav-ai-planner', key: 'ai-planner', label: 'AI 研学策划', href: '/ai-planner', desc: '内外知识库与公文方案生成', icon: 'sparkles', enabled: true, builtin: true },
  { id: 'nav-materials', key: 'materials', label: '物资中心', href: '/yanxue-calendar/materials', desc: '备货清单与清点核对', icon: 'package-check', enabled: true, builtin: true },
  { id: 'nav-reviews', key: 'reviews', label: '活动复盘库', href: '/reviews', desc: '执行复盘、经验沉淀与照片', icon: 'clipboard-check', enabled: true, builtin: true },
  { id: 'nav-pricing', key: 'pricing', label: '研学定价台', href: '/pricing', desc: '保本核算与毛利测算', icon: 'calculator', enabled: true, builtin: true },
  { id: 'nav-schemes', key: 'schemes', label: '研学方案库', href: '/schemes', desc: '精品农耕教案与课程', icon: 'book-open', enabled: true, builtin: true },
  { id: 'nav-import', key: 'import', label: '方案导入', href: '/scheme-import', desc: '快速录入与结构化建档', icon: 'file-text', enabled: true, builtin: true },
  { id: 'nav-learning', key: 'learning', label: '成本知识库', href: '/learning', desc: '定价逻辑与实操指南', icon: 'book-marked', enabled: true, builtin: true },
  { id: 'nav-prices', key: 'prices', label: '价格数据库', href: '/prices', desc: '采买单价与参考基准', icon: 'database', enabled: true, builtin: true },
];

export const DEFAULT_WORKSPACE_CARDS: WorkspaceCardItem[] = [
  {
    id: 'ws-schemes',
    badge: 'WORKSPACE 01',
    title: '研学方案库',
    desc: '沉淀农耕文化精品教案，解析课程目标、行程与物料需求。',
    ctaText: '进入方案库',
    href: '/schemes',
    icon: 'book-open',
    accent: 'blue',
    enabled: true,
  },
  {
    id: 'ws-pricing',
    badge: 'WORKSPACE 02',
    title: '研学定价台',
    desc: '按人/组精准核算成本，实时计算保本售价、毛利率与云端档案。',
    ctaText: '开始定价测算',
    href: '/pricing',
    icon: 'calculator',
    accent: 'amber',
    enabled: true,
  },
  {
    id: 'ws-calendar',
    badge: 'WORKSPACE 03',
    title: '活动排期日历',
    desc: '支持同日多场次时间轴、持续时长设置与一键完成状态标记。',
    ctaText: '查看排期日历',
    href: '/yanxue-calendar',
    icon: 'calendar',
    accent: 'green',
    enabled: true,
  },
  {
    id: 'ws-materials',
    badge: 'WORKSPACE 04',
    title: '物资准备中心',
    desc: '按月汇总备货需求，直观勾选准备进度，避免活动现场物料遗漏。',
    ctaText: '管理备货物资',
    href: '/yanxue-calendar/materials',
    icon: 'package-check',
    accent: 'purple',
    enabled: true,
  },
];

export const DEFAULT_FEATURED_SCHEMES: FeaturedSchemeItem[] = [
  {
    id: 'scheme-rice',
    title: '江南稻香探秘 · 水稻全生命周期与农耕手作',
    grade: '小学 1-6 年级 / 亲子家庭',
    duration: '1 日研学 (09:00 - 16:00)',
    highlights: ['水稻田间生态观察', '传统石磨碾米与脱粒', '非遗五彩稻香饭手作'],
    targetPrice: '¥ 198 / 人',
    badge: '秋季爆款',
    pricingHref: '/pricing',
    calendarHref: '/yanxue-calendar',
    enabled: true,
  },
  {
    id: 'scheme-solar-terms',
    title: '二十四节气智慧 · 农事节令与非遗草木染',
    grade: '中小学全学段 / 研学团',
    duration: '1 日研学 (09:30 - 15:30)',
    highlights: ['农耕二十四节气探源', '田间植物采摘识百草', '传统板蓝草木染织体验'],
    targetPrice: '¥ 218 / 人',
    badge: '传统文化',
    pricingHref: '/pricing',
    calendarHref: '/yanxue-calendar',
    enabled: true,
  },
  {
    id: 'scheme-waterwheel',
    title: '小小水利家 · 江南圩田系统与古代水车研造',
    grade: '小学 3 年级以上 / 初中',
    duration: '1 日研学 (09:00 - 16:30)',
    highlights: ['太湖流域圩田水系探究', '古法龙骨水车踩水体验', '鲁班锁与微缩水车模型拼装'],
    targetPrice: '¥ 238 / 人',
    badge: 'STEAM 探究',
    pricingHref: '/pricing',
    calendarHref: '/yanxue-calendar',
    enabled: true,
  },
];

export const DEFAULT_SITE_CONFIG: SiteConfig = {
  brandName: '江南农耕研学',
  brandMark: '耕',
  heroBadge: '江南农耕文化研学 · 数字化运营平台',
  workbenchTitle: '研学运营工作台',
  workbenchSubtitle: '覆盖方案策划、精准测算、排期日历与物资备货四大关键环节。让每一场田野农耕研学有据可依、高效协同。',
  announcementEnabled: false,
  announcementText: '',
  announcementType: 'info',
  contactPhone: '',
  contactWechat: '',
  defaultLocation: '江南农耕文化园',
  footerText: '© 2026 江南农耕文化研学项目组 · All Rights Reserved',
  homeSections: { ...DEFAULT_HOME_SECTIONS },
  navModules: DEFAULT_NAV_MODULES.map((m) => ({ ...m })),
  workspaceCards: DEFAULT_WORKSPACE_CARDS.map((c) => ({ ...c })),
  featuredSchemes: DEFAULT_FEATURED_SCHEMES.map((s) => ({ ...s, highlights: [...s.highlights] })),
};

function cleanStr(val: unknown, fallback: string, maxLen: number): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  return trimmed.slice(0, maxLen);
}

function cleanHref(val: unknown, fallback = '/'): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim().slice(0, 240);
  if (!trimmed) return fallback;
  if (trimmed.startsWith('/') || trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed;
  }
  return `/${trimmed}`;
}

function normalizeHomeSections(raw: unknown): HomeSectionsConfig {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    showHero: typeof obj.showHero === 'boolean' ? obj.showHero : DEFAULT_HOME_SECTIONS.showHero,
    showMonthlyBanner:
      typeof obj.showMonthlyBanner === 'boolean' ? obj.showMonthlyBanner : DEFAULT_HOME_SECTIONS.showMonthlyBanner,
    showWorkspaces:
      typeof obj.showWorkspaces === 'boolean' ? obj.showWorkspaces : DEFAULT_HOME_SECTIONS.showWorkspaces,
    showOverviewAndSchedule:
      typeof obj.showOverviewAndSchedule === 'boolean'
        ? obj.showOverviewAndSchedule
        : DEFAULT_HOME_SECTIONS.showOverviewAndSchedule,
    showFeaturedSchemes:
      typeof obj.showFeaturedSchemes === 'boolean'
        ? obj.showFeaturedSchemes
        : DEFAULT_HOME_SECTIONS.showFeaturedSchemes,
  };
}

function normalizeNavModules(raw: unknown): NavModuleItem[] {
  if (!Array.isArray(raw)) {
    return DEFAULT_NAV_MODULES.map((m) => ({ ...m }));
  }
  return raw
    .slice(0, 30)
    .map((item, idx) => {
      const r = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const id = cleanStr(r.id, `nav-${idx + 1}`, 60) || `nav-${idx + 1}`;
      const key = cleanStr(r.key, id, 40) || id;
      const label = cleanStr(r.label, '', 30);
      if (!label) return null;
      return {
        id,
        key,
        label,
        href: cleanHref(r.href, '/'),
        desc: cleanStr(r.desc, '', 80),
        icon: cleanStr(r.icon, 'sparkles', 40) || 'sparkles',
        enabled: r.enabled !== false,
        builtin: Boolean(r.builtin),
      } as NavModuleItem;
    })
    .filter((x): x is NavModuleItem => x !== null);
}

function normalizeWorkspaceCards(raw: unknown): WorkspaceCardItem[] {
  if (!Array.isArray(raw)) {
    return DEFAULT_WORKSPACE_CARDS.map((c) => ({ ...c }));
  }
  return raw
    .slice(0, 24)
    .map((item, idx) => {
      const r = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const id = cleanStr(r.id, `ws-${idx + 1}`, 60) || `ws-${idx + 1}`;
      const title = cleanStr(r.title, '', 40);
      if (!title) return null;
      return {
        id,
        badge: cleanStr(r.badge, `WORKSPACE 0${idx + 1}`, 30),
        title,
        desc: cleanStr(r.desc, '', 160),
        ctaText: cleanStr(r.ctaText, '立即进入', 30) || '立即进入',
        href: cleanHref(r.href, '/'),
        icon: cleanStr(r.icon, 'sparkles', 40) || 'sparkles',
        accent: cleanStr(r.accent, 'blue', 20) || 'blue',
        enabled: r.enabled !== false,
      } as WorkspaceCardItem;
    })
    .filter((x): x is WorkspaceCardItem => x !== null);
}

function normalizeFeaturedSchemes(raw: unknown): FeaturedSchemeItem[] {
  if (!Array.isArray(raw)) {
    return DEFAULT_FEATURED_SCHEMES.map((s) => ({ ...s, highlights: [...s.highlights] }));
  }
  return raw
    .slice(0, 24)
    .map((item, idx) => {
      const r = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const id = cleanStr(r.id, `scheme-${idx + 1}`, 60) || `scheme-${idx + 1}`;
      const title = cleanStr(r.title, '', 80);
      if (!title) return null;
      const highlights = Array.isArray(r.highlights)
        ? r.highlights
            .map((h) => cleanStr(h, '', 60))
            .filter(Boolean)
            .slice(0, 8)
        : [];
      return {
        id,
        title,
        grade: cleanStr(r.grade, '全学段 / 研学团', 60),
        duration: cleanStr(r.duration, '1 日研学', 60),
        highlights,
        targetPrice: cleanStr(r.targetPrice, '¥ 198 / 人', 30),
        badge: cleanStr(r.badge, '精选方案', 24),
        pricingHref: cleanHref(r.pricingHref, '/pricing'),
        calendarHref: cleanHref(r.calendarHref, '/yanxue-calendar'),
        enabled: r.enabled !== false,
      } as FeaturedSchemeItem;
    })
    .filter((x): x is FeaturedSchemeItem => x !== null);
}

export function normalizeSiteConfig(input: unknown): SiteConfig {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const typeVal = raw.announcementType;
  const announcementType: AnnouncementType =
    typeVal === 'warning' || typeVal === 'success' || typeVal === 'info' ? typeVal : 'info';

  return {
    brandName: cleanStr(raw.brandName, DEFAULT_SITE_CONFIG.brandName, 40) || DEFAULT_SITE_CONFIG.brandName,
    brandMark: cleanStr(raw.brandMark, DEFAULT_SITE_CONFIG.brandMark, 4) || DEFAULT_SITE_CONFIG.brandMark,
    heroBadge: cleanStr(raw.heroBadge, DEFAULT_SITE_CONFIG.heroBadge, 80),
    workbenchTitle:
      cleanStr(raw.workbenchTitle, DEFAULT_SITE_CONFIG.workbenchTitle, 40) || DEFAULT_SITE_CONFIG.workbenchTitle,
    workbenchSubtitle:
      typeof raw.workbenchSubtitle === 'string'
        ? cleanStr(raw.workbenchSubtitle, DEFAULT_SITE_CONFIG.workbenchSubtitle, 200)
        : DEFAULT_SITE_CONFIG.workbenchSubtitle,
    announcementEnabled: Boolean(raw.announcementEnabled),
    announcementText: cleanStr(raw.announcementText, '', 300),
    announcementType,
    contactPhone: cleanStr(raw.contactPhone, '', 60),
    contactWechat: cleanStr(raw.contactWechat, '', 80),
    defaultLocation:
      cleanStr(raw.defaultLocation, DEFAULT_SITE_CONFIG.defaultLocation, 80) || DEFAULT_SITE_CONFIG.defaultLocation,
    footerText: cleanStr(raw.footerText, DEFAULT_SITE_CONFIG.footerText, 120) || DEFAULT_SITE_CONFIG.footerText,
    homeSections: normalizeHomeSections(raw.homeSections),
    navModules: normalizeNavModules(raw.navModules),
    workspaceCards: normalizeWorkspaceCards(raw.workspaceCards),
    featuredSchemes: normalizeFeaturedSchemes(raw.featuredSchemes),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
    updatedBy: typeof raw.updatedBy === 'string' ? raw.updatedBy : undefined,
  };
}
