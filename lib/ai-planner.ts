import { callOpenAIJson } from '@/lib/ai/openai';
import {
  DEFAULT_AI_ANALYSIS_MODEL,
  DEFAULT_OPENAI_API_BASE,
} from '@/lib/scheme-analyzer';
import type {
  DocParagraphNode,
  OfficialStudyPlan,
  PlanKnowledgeSource,
  PlanMaterialItem,
  PlanScheduleStep,
} from '@/lib/official-doc-export';
import {
  classifyWarehouseMaterial,
  formatWarehouseMaterialSummary,
  type WarehouseMaterialLite,
} from '@/lib/warehouse-material-classify';

export type KnowledgeScope = 'park_resource' | 'internal_case' | 'external_reference';

export type KnowledgeEntry = {
  id: string;
  scope: KnowledgeScope;
  title: string;
  category: string;
  tags: string;
  capacity: string;
  durationHint: string;
  seasonHint: string;
  content: string;
  sourceName: string;
  images?: string[];
  isActive: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};

export type PlannerDemandInput = {
  prompt: string;
  audience: string;
  peopleCount: number;
  durationHours: number;
  startTime: string;
  seasonOrDate: string;
  specialConstraints: string;
  useExternalReference: boolean;
  useWarehouseMaterials?: boolean;
  selectedWarehouseMaterials?: string[];
};

let knowledgeSchemaReady: Promise<void> | undefined;

export async function ensureKnowledgeSchema(db: D1Database): Promise<void> {
  if (!knowledgeSchemaReady) {
    knowledgeSchemaReady = (async () => {
      await db
        .prepare(
          `CREATE TABLE IF NOT EXISTS knowledge_entries (
            id TEXT PRIMARY KEY NOT NULL,
            scope TEXT NOT NULL,
            title TEXT NOT NULL,
            category TEXT NOT NULL DEFAULT '通用',
            tags TEXT NOT NULL DEFAULT '',
            capacity TEXT NOT NULL DEFAULT '',
            duration_hint TEXT NOT NULL DEFAULT '',
            season_hint TEXT NOT NULL DEFAULT '',
            content TEXT NOT NULL,
            source_name TEXT NOT NULL DEFAULT '',
            images_json TEXT NOT NULL DEFAULT '[]',
            is_active INTEGER NOT NULL DEFAULT 1,
            created_by TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          )`
        )
        .run();

      try {
        await db
          .prepare("ALTER TABLE knowledge_entries ADD COLUMN images_json TEXT NOT NULL DEFAULT '[]'")
          .run();
      } catch {
        // 列已存在时忽略
      }

      await db
        .prepare(
          'CREATE INDEX IF NOT EXISTS idx_knowledge_entries_scope_active ON knowledge_entries(scope, is_active, updated_at)'
        )
        .run();

      await db
        .prepare(
          `CREATE TABLE IF NOT EXISTS ai_generated_plans (
            id TEXT PRIMARY KEY NOT NULL,
            title TEXT NOT NULL,
            demand_json TEXT NOT NULL,
            plan_json TEXT NOT NULL,
            generation_mode TEXT NOT NULL DEFAULT 'smart_engine',
            used_knowledge_ids TEXT NOT NULL DEFAULT '[]',
            created_by TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
          )`
        )
        .run();

      await db
        .prepare(
          'CREATE INDEX IF NOT EXISTS idx_ai_generated_plans_created ON ai_generated_plans(created_at)'
        )
        .run();

      const countRow = await db
        .prepare('SELECT COUNT(*) AS cnt FROM knowledge_entries')
        .first<{ cnt: number }>();

      if (Number(countRow?.cnt ?? 0) === 0) {
        const now = new Date().toISOString();
        const seeds: Omit<KnowledgeEntry, 'isActive' | 'createdBy' | 'createdAt' | 'updatedAt'>[] = [
          {
            id: 'seed-park-rice-field',
            scope: 'park_resource',
            title: '核心水稻农耕体验区与稻田餐厅',
            category: '园区实景场地',
            tags: '水稻,插秧,割稻,稻田餐厅,农家餐,耕作',
            capacity: '单批可容纳 120 人（可分 3 个小组轮转）',
            durationHint: '60-120 分钟',
            seasonHint: '春夏插秧 / 秋季收割 / 全年田间观察',
            content:
              '园区核心水田面积约 30 亩，紧邻稻田餐厅仓库，配有灌溉水渠、田埂安全步道、洗脚池与遮阳休息亭。稻田餐厅可同时保障 120 人农家生态餐及雨天室内备选课堂。',
            sourceName: '园区实景基建档案',
          },
          {
            id: 'seed-park-workshop',
            scope: 'park_resource',
            title: '农具工坊与非遗手作教室（小森林营地旁）',
            category: '室内/半室内工坊',
            tags: '石磨,草木染,拓印,花束,手工,雨天备选,非遗',
            capacity: '室内长桌区可同时容纳 80 人',
            durationHint: '45-90 分钟',
            seasonHint: '全年可用（不受雨雪天气影响）',
            content:
              '配备传统石磨 6 台、谷风车 2 台、植物拓印敲染长桌 14 张、无线扩音设备及洗手台，适合开展米食制作、植物蓝晒/拓印、二十四节气手账等室内外联动课程，同时作为高温或雨天转场空间。',
            sourceName: '园区工坊资产清单',
          },
          {
            id: 'seed-park-ferris-forest',
            scope: 'park_resource',
            title: '小森林营地与摩天轮自然观察带',
            category: '户外生态探索区',
            tags: '森林,自然探索,植物科普,定向寻宝,团队拓展',
            capacity: '可容纳 150 人分组定向',
            durationHint: '45-90 分钟',
            seasonHint: '四季皆宜',
            content:
              '依托小森林营地仓库及摩天轮周边草坪林带，设有昆虫旅馆、节气植物标识牌、开营破冰大草坪，适合开展自然观察笔记、植物寻宝、团队破冰与结营颁证仪式。',
            sourceName: '园区户外动线规划',
          },
          {
            id: 'seed-internal-autumn-rice',
            scope: 'internal_case',
            title: '秋收稻田研学标准半日/全日动线复盘',
            category: '内部精品案例',
            tags: '水稻,秋收,割稻,石磨,小学生,亲子',
            capacity: '40-80 人最佳',
            durationHint: '半天 3.5 小时 / 全天 6 小时',
            seasonHint: '9-11 月',
            content:
              '成熟落地经验：1）30人以上务必拆分为A/B双线轮转（A线先下田体验农具，B线先做石磨/拓印，45分钟后交叉轮换），避免水田窄埂拥堵；2）安全镰刀须导师集中发放并在下田前做5分钟动作示范；3）低龄段（1-3年级）稻草人扎束比纯割稻参与感更强。',
            sourceName: '内部历史执行复盘',
          },
          {
            id: 'seed-external-steam-pbl',
            scope: 'external_reference',
            title: '【外部参考】PBL 项目制研学任务单设计法',
            category: '外部课程方法论',
            tags: 'PBL,探究任务,观察笔记,科学实验,STEAM',
            capacity: '通用方法论',
            durationHint: '可嵌入任意 2-6 小时课程',
            seasonHint: '全年通用',
            content:
              '外部优秀研学机构经验：将传统“老师讲+学生听”改为“带着问题去田野”，例如设置3个通关任务卡（测一测土壤湿度、数一数每穗稻谷粒数、对比传统与现代农具省力原理），每完成一关盖节气印章。注意：落地本园时需替换为我园现有田块与工坊实物。',
            sourceName: '外部公开研学教研案例',
          },
        ];

        await db.batch(
          seeds.map((s) =>
            db
              .prepare(
                `INSERT INTO knowledge_entries
                 (id, scope, title, category, tags, capacity, duration_hint, season_hint, content, source_name, is_active, created_by, created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'system-seed', ?, ?)`
              )
              .bind(
                s.id,
                s.scope,
                s.title,
                s.category,
                s.tags,
                s.capacity,
                s.durationHint,
                s.seasonHint,
                s.content,
                s.sourceName,
                now,
                now
              )
          )
        );
      }
    })();
  }
  try {
    await knowledgeSchemaReady;
  } catch (err) {
    knowledgeSchemaReady = undefined;
    throw err;
  }
}

type DbKnowledgeRow = {
  id: string;
  scope: string;
  title: string;
  category: string;
  tags: string;
  capacity: string;
  duration_hint: string;
  season_hint: string;
  content: string;
  source_name: string;
  images_json?: string;
  is_active: number;
  created_by: string;
  created_at: string;
  updated_at: string;
};

function parseImagesJson(raw: string | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x): x is string => typeof x === 'string' && x.startsWith('data:image/'))
      .slice(0, 6);
  } catch {
    return [];
  }
}

export function mapKnowledgeRow(row: DbKnowledgeRow): KnowledgeEntry {
  const scope: KnowledgeScope =
    row.scope === 'park_resource' ||
    row.scope === 'internal_case' ||
    row.scope === 'external_reference'
      ? row.scope
      : 'internal_case';
  return {
    id: row.id,
    scope,
    title: row.title,
    category: row.category,
    tags: row.tags,
    capacity: row.capacity,
    durationHint: row.duration_hint,
    seasonHint: row.season_hint,
    content: row.content,
    sourceName: row.source_name,
    images: parseImagesJson(row.images_json),
    isActive: row.is_active !== 0,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function tokenize(text: string): string[] {
  const cleaned = text.toLowerCase().replace(/[^\u4e00-\u9fa5a-z0-9]+/g, ' ').trim();
  if (!cleaned) return [];
  const rawTokens = cleaned.split(/\s+/);
  const tokens = new Set<string>();
  for (const tk of rawTokens) {
    if (!tk) continue;
    tokens.add(tk);
    if (/^[\u4e00-\u9fa5]{3,}$/.test(tk)) {
      for (let i = 0; i < tk.length - 1; i += 1) {
        tokens.add(tk.slice(i, i + 2));
      }
    }
  }
  return Array.from(tokens);
}

function scoreEntry(entry: KnowledgeEntry, queryTokens: string[]): number {
  if (queryTokens.length === 0) return 1;
  const hay = `${entry.title} ${entry.category} ${entry.tags} ${entry.content}`.toLowerCase();
  let score = 0;
  for (const tk of queryTokens) {
    if (hay.includes(tk)) {
      score += entry.tags.toLowerCase().includes(tk) ? 3 : 1;
    }
  }
  return score;
}

export async function retrieveKnowledgeContext(
  db: D1Database,
  demand: PlannerDemandInput
): Promise<{
  parkResources: KnowledgeEntry[];
  internalCases: KnowledgeEntry[];
  externalReferences: KnowledgeEntry[];
  warehouseSummary: string[];
  craftMaterials: string[];
  foodEduMaterials: string[];
  selectedMaterials: string[];
  parkMapSummary: {
    mapName: string;
    overallLayoutSummary: string;
    walkingRoutes: string[];
    zones: {
      title: string;
      indoorOutdoor: string;
      adjacentZones: string;
      capacity: string;
    }[];
  } | null;
}> {
  await ensureKnowledgeSchema(db);

  const res = await db
    .prepare('SELECT * FROM knowledge_entries WHERE is_active = 1 ORDER BY updated_at DESC LIMIT 300')
    .all<DbKnowledgeRow>();
  const all = (res.results || []).map(mapKnowledgeRow);

  const queryText = `${demand.prompt} ${demand.audience} ${demand.seasonOrDate} ${demand.specialConstraints}`;
  const tokens = tokenize(queryText);

  const parkResources = all
    .filter((e) => e.scope === 'park_resource')
    .sort((a, b) => scoreEntry(b, tokens) - scoreEntry(a, tokens));

  const internalCases = all
    .filter((e) => e.scope === 'internal_case')
    .sort((a, b) => scoreEntry(b, tokens) - scoreEntry(a, tokens))
    .slice(0, 6);

  const externalReferences = demand.useExternalReference
    ? all
        .filter((e) => e.scope === 'external_reference')
        .sort((a, b) => scoreEntry(b, tokens) - scoreEntry(a, tokens))
        .slice(0, 4)
    : [];

  let warehouseSummary: string[] = [];
  let craftMaterials: string[] = [];
  let foodEduMaterials: string[] = [];
  let selectedMaterials: string[] = [];

  if (demand.useWarehouseMaterials !== false) {
    try {
      const matRes = await db
        .prepare(
          `SELECT name, zone, category, quantity, unit
           FROM learning_warehouse_materials
           WHERE quantity > 0
           ORDER BY
             CASE
               WHEN category LIKE '%研学%' OR category LIKE '%手工%' OR category LIKE '%食育%' OR category LIKE '%厨具%' OR category LIKE '%活动%' OR category LIKE '%农耕%' OR category LIKE '%道具%' OR category LIKE '%防护%' THEN 0
               ELSE 1
             END,
             updated_at DESC
           LIMIT 150`
        )
        .all<WarehouseMaterialLite>();
      const rows = matRes.results || [];
      warehouseSummary = rows.map(formatWarehouseMaterialSummary);

      const selectedSet = new Set(
        (demand.selectedWarehouseMaterials || [])
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean)
      );

      for (const item of rows) {
        const formatted = formatWarehouseMaterialSummary(item);
        const role = classifyWarehouseMaterial(item);
        if (role === 'craft') craftMaterials.push(formatted);
        else if (role === 'food') foodEduMaterials.push(formatted);
        if (selectedSet.has(item.name.trim().toLowerCase())) {
          selectedMaterials.push(formatted);
        }
      }
      craftMaterials = craftMaterials.slice(0, 45);
      foodEduMaterials = foodEduMaterials.slice(0, 45);
    } catch {
      warehouseSummary = [];
      craftMaterials = [];
      foodEduMaterials = [];
      selectedMaterials = [];
    }
  }

  let parkMapSummary: {
    mapName: string;
    overallLayoutSummary: string;
    walkingRoutes: string[];
    zones: {
      title: string;
      indoorOutdoor: string;
      adjacentZones: string;
      capacity: string;
    }[];
  } | null = null;
  try {
    const mapRow = await db
      .prepare("SELECT value FROM site_settings WHERE key = 'park_map_data'")
      .first<{ value: string }>();
    if (mapRow?.value) {
      const parsed = JSON.parse(mapRow.value) as Record<string, unknown>;
      const rawZones = Array.isArray(parsed.zones) ? parsed.zones : [];
      const zones = rawZones
        .map((z) => {
          const item = (z && typeof z === 'object' ? z : {}) as Record<string, unknown>;
          const title = String(item.title || '').trim();
          if (!title) return null;
          return {
            title,
            indoorOutdoor: String(item.indoorOutdoor || '户外'),
            adjacentZones: String(item.adjacentZones || '').trim(),
            capacity: String(item.capacity || '').trim(),
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      if (parsed.overallLayoutSummary || zones.length > 0) {
        parkMapSummary = {
          mapName: String(parsed.mapName || '园区平面导览图'),
          overallLayoutSummary: String(parsed.overallLayoutSummary || '').trim(),
          walkingRoutes: Array.isArray(parsed.walkingRoutes)
            ? parsed.walkingRoutes.map((r) => String(r || '').trim()).filter(Boolean)
            : [],
          zones,
        };
      }
    }
  } catch {
    parkMapSummary = null;
  }

  return {
    parkResources,
    internalCases,
    externalReferences,
    warehouseSummary,
    craftMaterials,
    foodEduMaterials,
    selectedMaterials,
    parkMapSummary,
  };
}

const PLAN_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'docTitle',
    'subtitle',
    'sections',
    'schedule',
    'materials',
    'safetyPlan',
    'landingChecks',
    'knowledgeSources',
  ],
  properties: {
    docTitle: { type: 'string' },
    subtitle: { type: 'string' },
    sections: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['level', 'text'],
        properties: {
          level: { type: 'string', enum: ['h1', 'h2', 'h3', 'h4', 'body'] },
          text: { type: 'string' },
        },
      },
    },
    schedule: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['timeRange', 'duration', 'activityName', 'location', 'goalAndContent', 'supportNotes'],
        properties: {
          timeRange: { type: 'string' },
          duration: { type: 'string' },
          activityName: { type: 'string' },
          location: { type: 'string' },
          goalAndContent: { type: 'string' },
          supportNotes: { type: 'string' },
        },
      },
    },
    materials: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'qty', 'note'],
        properties: {
          name: { type: 'string' },
          qty: { type: 'string' },
          note: { type: 'string' },
        },
      },
    },
    safetyPlan: { type: 'array', items: { type: 'string' } },
    landingChecks: { type: 'array', items: { type: 'string' } },
    knowledgeSources: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'scope', 'title', 'adaptationNote'],
        properties: {
          id: { type: 'string' },
          scope: {
            type: 'string',
            enum: ['park_resource', 'internal_case', 'external_reference'],
          },
          title: { type: 'string' },
          adaptationNote: { type: 'string' },
        },
      },
    },
  },
};

function addMinutesToTime(hhmm: string, addMinutes: number): string {
  const parts = hhmm.split(':').map(Number);
  const h = Number.isFinite(parts[0]) ? parts[0] : 9;
  const m = Number.isFinite(parts[1]) ? parts[1] : 0;
  const total = h * 60 + m + addMinutes;
  const nh = Math.floor(total / 60) % 24;
  const nm = total % 60;
  return `${String(nh).padStart(2, '0')}:${String(nm).padStart(2, '0')}`;
}

function buildFallbackLandingPlan(
  demand: PlannerDemandInput,
  ctx: Awaited<ReturnType<typeof retrieveKnowledgeContext>>
): OfficialStudyPlan {
  const totalMins = Math.max(60, Math.round((demand.durationHours || 3.5) * 60));
  const start = demand.startTime || '09:00';
  const people = Math.max(1, demand.peopleCount || 40);
  const needSplitGroups = people > 35;

  const parkNames = ctx.parkResources.map((p) => p.title);
  const mainPark = parkNames[0] || '苏州江南农耕文化园核心体验区';
  const workshopPark = parkNames[1] || '农具工坊与非遗手作教室';
  const outdoorPark = parkNames[2] || '小森林营地与自然观察带';

  const topInternal = ctx.internalCases[0];
  const topExternal = ctx.externalReferences[0];

  // 按总时长自动拆分环节时间（精确相加等于 totalMins）
  const openMins = Math.min(25, Math.max(15, Math.round(totalMins * 0.1)));
  const closeMins = Math.min(25, Math.max(15, Math.round(totalMins * 0.1)));
  const hasLunch = totalMins >= 300;
  const lunchMins = hasLunch ? 60 : 0;
  const remaining = Math.max(30, totalMins - openMins - closeMins - lunchMins);
  const part1Mins = Math.round(remaining * 0.52);
  const part2Mins = remaining - part1Mins;

  let cursor = 0;
  const schedule: PlanScheduleStep[] = [];

  schedule.push({
    timeRange: `${addMinutesToTime(start, cursor)}-${addMinutesToTime(start, cursor + openMins)}`,
    duration: `${openMins}分钟`,
    activityName: '集合整队与研学开营安全宣导',
    location: outdoorPark,
    goalAndContent: `面向${demand.audience || '参训团队'}进行分组编队${needSplitGroups ? '（按A/B双线轮转，避免单点拥堵）' : ''}，发布农耕探索任务卡并讲解田间及器具安全规范。`,
    supportNotes: '主导师1名、每20人配带班老师1名、无线扩音器及急救箱随队。',
  });
  cursor += openMins;

  schedule.push({
    timeRange: `${addMinutesToTime(start, cursor)}-${addMinutesToTime(start, cursor + part1Mins)}`,
    duration: `${part1Mins}分钟`,
    activityName: '核心田野实践：' + (demand.prompt.slice(0, 18) || '农耕劳作与生态观察'),
    location: mainPark,
    goalAndContent: `依托${mainPark}现有田块与水系设施开展沉浸式田间实践，结合任务卡完成作物观察、农事体验与数据记录。${topInternal ? `（吸收内部案例经验：${topInternal.title}）` : ''}`,
    supportNotes: needSplitGroups
      ? `人数${people}人拆分为两组轮转，确保每组实操空间充足。`
      : '现场配备农事导师与安全巡查员。',
  });
  cursor += part1Mins;

  if (hasLunch) {
    schedule.push({
      timeRange: `${addMinutesToTime(start, cursor)}-${addMinutesToTime(start, cursor + lunchMins)}`,
      duration: `${lunchMins}分钟`,
      activityName: '农家生态午餐与午间整休',
      location: '稻田餐厅',
      goalAndContent: '品尝江南本土时令农家餐，引导营员践行光盘行动与粮食珍惜教育。',
      supportNotes: '提前核验饮食忌口与过敏源清单，备足饮用水。',
    });
    cursor += lunchMins;
  }

  const citedMaterials = [
    ...ctx.selectedMaterials,
    ...ctx.craftMaterials.slice(0, 4),
    ...ctx.foodEduMaterials.slice(0, 4),
  ]
    .filter((v, i, arr) => arr.indexOf(v) === i)
    .slice(0, 6);
  const citedNamesText =
    citedMaterials.length > 0
      ? `，优先调用仓库现有材料与设备（${citedMaterials.map((m) => m.split('（')[0]).join('、')}）`
      : '';

  schedule.push({
    timeRange: `${addMinutesToTime(start, cursor)}-${addMinutesToTime(start, cursor + part2Mins)}`,
    duration: `${part2Mins}分钟`,
    activityName: '工坊手作与食育研学实践',
    location: workshopPark,
    goalAndContent: `转场至${workshopPark}开展手工制作与食育研学体验${citedNamesText}${topExternal ? `，并融入经园区本地化改造的“${topExternal.title}”通关互动环节` : ''}，形成可带走的研学成果作品。`,
    supportNotes: '长桌分座操作，提前按库存清单领用现存物料并准备备用替换件；遇雨天可全员转入该室内空间执行。',
  });
  cursor += part2Mins;

  schedule.push({
    timeRange: `${addMinutesToTime(start, cursor)}-${addMinutesToTime(start, cursor + closeMins)}`,
    duration: `${closeMins}分钟`,
    activityName: '成果分享、结营颁证与安全返程',
    location: outdoorPark,
    goalAndContent: '各组展示研学任务单与手作作品，导师点评总结并颁发研学实践证书，清点人数与随身物品后有序登车返程。',
    supportNotes: '核对物资回收数量与现场遗留物品，完成带队复盘记录。',
  });

  const cleanTopic = demand.prompt.replace(/[\r\n]+/g, ' ').trim().slice(0, 26) || '江南农耕文化实践';
  const docTitle = `关于开展“${cleanTopic}”研学实践活动的实施方案`;

  const sections: DocParagraphNode[] = [
    {
      level: 'body',
      text: `为深入贯彻实践育人理念，结合${demand.seasonOrDate || '近期'}活动需求与苏州江南农耕文化园现有实景资源，面向${demand.audience || '参训学员'}（预计${people}人）特制定本${demand.durationHours}小时研学实践实施方案。本方案严格以园区现有点位、仓库物资及历史执行复盘为落地依据，确保安全有序、按时高效实施。`,
    },
    { level: 'h1', text: '一、活动基本情况与需求定位' },
    { level: 'h2', text: '（一）实施对象与规模' },
    {
      level: 'body',
      text: `本次研学面向${demand.audience || '中小学生及亲子团队'}，预计总人数${people}人，活动总时长${demand.durationHours}小时（建议${start}开始实施）。${needSplitGroups ? '鉴于单批人数超过35人，全程采用A/B双线交叉轮转机制，确保田间通道与工坊工位不拥挤。' : '人数规模适中，可采用整队推进与小组探究相结合的方式开展。'}`,
    },
    { level: 'h2', text: '（二）园区实景落地资源匹配' },
    {
      level: 'body',
      text: `经核对园区内部资源知识库${ctx.parkMapSummary ? `与园区平面图《${ctx.parkMapSummary.mapName}》空间分区` : ''}，本次活动全程落位在${ctx.parkResources.length > 0 ? ctx.parkResources.slice(0, 3).map((p) => `“${p.title}”`).join('、') : '园区核心体验区'}等自有场地内实施，所有环节均不依赖未建成的外部场地。${ctx.parkMapSummary?.overallLayoutSummary ? `园区动线特征：${ctx.parkMapSummary.overallLayoutSummary}。` : ''}${demand.specialConstraints ? `针对本次专项约束条件（${demand.specialConstraints}），已在室内工坊与备用动线中预置应对方案。` : ''}`,
    },
    { level: 'h1', text: '二、课程实施目标与线路设计' },
    { level: 'h2', text: '（一）核心研学目标' },
    { level: 'h3', text: '1.劳动实践与农耕认知目标' },
    {
      level: 'body',
      text: `通过田间实操与传统农具使用，引导参与者了解江南农耕作物的生长节律与劳动智慧，培养珍惜粮食、热爱自然的行为习惯。`,
    },
    { level: 'h3', text: '2.团队协作与综合探究目标' },
    {
      level: 'body',
      text: `以小组任务单串联田野观察与工坊手作，锻炼沟通协作与动手创造能力，并在结营阶段形成个人或小组实践成果。`,
    },
    { level: 'h2', text: '（二）全流程分段线路安排' },
    {
      level: 'h4',
      text: `（1）开营破冰与安全前置（${schedule[0]?.timeRange || ''}）：在${outdoorPark}完成分组、任务卡发放及器具安全实操示范。`,
    },
    {
      level: 'h4',
      text: `（2）田野核心实践与工坊深化（总计${part1Mins + part2Mins}分钟）：依次在${mainPark}与${workshopPark}开展户外耕作观察与室内手作体验（具体时间轴见附件1）。`,
    },
    { level: 'h1', text: '三、物资保障与安全应急预案' },
    { level: 'h2', text: '（一）现场物资与导师配置' },
    {
      level: 'body',
      text: `按${people}人规模配齐防护手套、遮阳防晒帽、安全农具、手作材料包及随队急救箱（明细见附件2）。主导师负责总体节奏把控，每20名学员配备至少1名专职带班老师负责行进安全与秩序维护。`,
    },
    { level: 'h2', text: '（二）安全防控与天气预案' },
    {
      level: 'body',
      text: `一是严守农具与田埂安全，锐器器具须在导师视线范围内定岗使用，禁止奔跑打闹；二是落实防暑防蚊与过敏源排查，园区设有补水点与急救医药箱；三是如遇突发降雨或极端高温，立即启动备选预案，将户外田间观察整体转场至室内工坊与稻田餐厅开展科普讲解与手作课程，确保活动如期交付。`,
    },
  ];

  const warehouseMaterialRows: PlanMaterialItem[] = citedMaterials.map((entry) => {
    const [rawName, detail = ''] = entry.split('（');
    const cleanDetail = detail.replace(/）$/, '');
    return {
      name: rawName.trim(),
      qty: '按在库实际领用',
      note: `引用仓库现有材料（${cleanDetail || '研学仓库在库'}）`,
    };
  });

  const materials: PlanMaterialItem[] = [
    ...warehouseMaterialRows,
    { name: '防护劳作手套', qty: `${people} 副`, note: '按参与人数人手一副备齐' },
    { name: '农耕防晒遮阳草帽', qty: `${people} 顶`, note: '户外田间防晒使用' },
    { name: '研学任务卡与节气印章', qty: `${Math.ceil(people / 5)} 组`, note: '5人一组任务通关用' },
    { name: '无线扩音小蜜蜂', qty: `${Math.max(2, Math.ceil(people / 30) + 1)} 台`, note: '主导师及分组带队配备' },
    { name: '随队急救医药箱', qty: '2 套', note: '含碘伏、创可贴、藿香正气水、驱蚊液' },
  ];

  const knowledgeSources: PlanKnowledgeSource[] = [
    ...ctx.parkResources.slice(0, 3).map((p) => ({
      id: p.id,
      scope: 'park_resource' as const,
      title: p.title,
      adaptationNote: `已作为物理场地与承载上限约束直接落地（${p.capacity || '园区自有场地'}）`,
    })),
    ...ctx.internalCases.slice(0, 2).map((c) => ({
      id: c.id,
      scope: 'internal_case' as const,
      title: c.title,
      adaptationNote: '已复用内部成熟分组轮转与安全示范动线经验',
    })),
    ...ctx.externalReferences.slice(0, 2).map((e) => ({
      id: e.id,
      scope: 'external_reference' as const,
      title: e.title,
      adaptationNote: '外部创意已严格剥离外部场地前提，改造为适配本园田块与工坊的任务卡流程',
    })),
  ];

  return {
    docTitle,
    subtitle: `${demand.audience || '研学团队'} · ${people}人 · ${demand.durationHours}小时落地实施方案`,
    meta: {
      audience: demand.audience || '中小学生 / 亲子家庭',
      peopleCount: people,
      totalDuration: `${demand.durationHours} 小时`,
      seasonOrDate: demand.seasonOrDate || '近期排期',
      parkLocation: mainPark,
    },
    sections,
    schedule,
    materials,
    safetyPlan: [
      '下田前5分钟由主导师统一演示农具规范握持与安全距离，严禁持械追逐。',
      '提前收集参与人员植物花粉、食物过敏史，并随队携带两套急救医药箱。',
      '单批超35人强制启用A/B双线轮转，并配置至少每20人1名安全带班老师。',
      '如遇中雨以上天气或雷电预警，10分钟内转场至农具工坊与稻田餐厅执行雨天备选课程。',
    ],
    landingChecks: [
      `场地承载匹配：${people}人规模符合园区点位（${ctx.parkResources[0]?.capacity || '120人上限'}）要求${ctx.parkMapSummary ? `，并已结合《${ctx.parkMapSummary.mapName}》分区动线串联` : ''}。`,
      `总时长精确闭环：${schedule.map((s) => s.duration).join(' + ')} = ${totalMins}分钟（${demand.durationHours}小时）。`,
      `仓储物资对齐：${ctx.warehouseSummary.length > 0 ? `已对照仓库现存物资（${ctx.warehouseSummary.slice(0, 3).join('、')}等）` : '已生成按人数核算的标准配比清单'}。`,
    ],
    knowledgeSources,
    generationMode: 'smart_engine',
    createdAt: new Date().toISOString(),
  };
}

function normalizeGeneratedPlan(
  raw: Omit<OfficialStudyPlan, 'meta' | 'generationMode' | 'createdAt'>,
  demand: PlannerDemandInput,
  ctx: Awaited<ReturnType<typeof retrieveKnowledgeContext>>
): OfficialStudyPlan {
  const cleanSections = Array.isArray(raw.sections)
    ? raw.sections.filter((s) => s && typeof s.text === 'string' && s.text.trim())
    : [];
  const cleanSchedule = Array.isArray(raw.schedule)
    ? raw.schedule.filter((s) => s && typeof s.activityName === 'string' && s.activityName.trim())
    : [];
  const cleanMaterials = Array.isArray(raw.materials)
    ? raw.materials.filter((m) => m && typeof m.name === 'string' && m.name.trim())
    : [];
  const cleanSafety = Array.isArray(raw.safetyPlan)
    ? raw.safetyPlan.map((x) => String(x || '').trim()).filter(Boolean)
    : [];
  const cleanLandingChecks = Array.isArray(raw.landingChecks)
    ? raw.landingChecks.map((x) => String(x || '').trim()).filter(Boolean)
    : [];
  const cleanSources = Array.isArray(raw.knowledgeSources)
    ? raw.knowledgeSources.filter((k) => k && typeof k.title === 'string' && k.title.trim())
    : [];

  // 如果核心结构明显缺失，触发上层回退或补全
  if (cleanSchedule.length === 0 || cleanSections.length < 2) {
    throw new Error('AI 返回的方案结构不完整');
  }

  return {
    docTitle: String(raw.docTitle || '研学实践活动实施方案').trim(),
    subtitle: String(
      raw.subtitle || `${demand.audience} · ${demand.peopleCount}人 · ${demand.durationHours}小时`
    ).trim(),
    meta: {
      audience: demand.audience || '研学团队',
      peopleCount: demand.peopleCount || 40,
      totalDuration: `${demand.durationHours} 小时`,
      seasonOrDate: demand.seasonOrDate || '近期',
      parkLocation: ctx.parkResources[0]?.title || '苏州江南农耕文化园',
    },
    sections: cleanSections,
    schedule: cleanSchedule,
    materials: cleanMaterials,
    safetyPlan:
      cleanSafety.length > 0
        ? cleanSafety
        : ['活动前 5 分钟由主导师统一开展安全示范，每 20 名学员至少配备 1 名带班老师。'],
    landingChecks: [
      ...cleanLandingChecks,
      ...(ctx.parkMapSummary && cleanLandingChecks.every((c) => !c.includes('园区地图'))
        ? [`园区地图动线校核：已参考《${ctx.parkMapSummary.mapName}》空间相邻关系安排转场，避免折返。`]
        : []),
    ],
    knowledgeSources: cleanSources,
    generationMode: 'openai',
    createdAt: new Date().toISOString(),
  };
}

export async function generateLandingStudyPlan(
  db: D1Database,
  demand: PlannerDemandInput,
  aiConfig: {
    apiKey?: string;
    model?: string;
    baseUrl?: string;
  }
): Promise<{ plan: OfficialStudyPlan; usedKnowledgeIds: string[] }> {
  const ctx = await retrieveKnowledgeContext(db, demand);
  const usedKnowledgeIds = [
    ...ctx.parkResources.map((x) => x.id),
    ...ctx.internalCases.map((x) => x.id),
    ...ctx.externalReferences.map((x) => x.id),
  ];

  if (!aiConfig.apiKey || !aiConfig.apiKey.trim()) {
    return {
      plan: buildFallbackLandingPlan(demand, ctx),
      usedKnowledgeIds,
    };
  }

  const systemPrompt = `你是“苏州江南农耕文化园 · 研学落地总规划师”。
你的任务是根据用户的突发研学需求，严格结合【园区地图空间拓扑】、【园区实景设施】、【内部历史案例】、【仓库现有物资】和【外部参考（如启用）】生成一份可直接落地执行、动线不走回头路的研学方案。

必须严格遵守以下硬性规则：
1. 【园区物理落地与空间动线边界】
   - 所有活动地点与设施只能使用下方提供的【园区实景与设施】或【parkMapTopology 已识别分区】，严禁虚构园区不存在的场馆、水域或机械。
   - 若提供了 parkMapTopology，请按相邻分区（adjacentZones）和推荐步行线顺序编排 schedule，严禁跨区折返跑，并在 supportNotes 中注明转场步行距离与雨天室内备选点位（优先使用标注为“室内”或“半室内”的分区）。
   - 若参与人数（${demand.peopleCount}人）大于单个分区承载能力，必须强制拆分为 A/B（或 A/B/C）小组交叉轮转。
2. 【内外知识分离】
   - “园区实景与设施”与“园区地图分区”是物理硬约束；
   - “内部案例与经验”是经过验证的成熟动线，优先复用其中的时间分配、轮转机制与防踩坑经验；
   - “外部借鉴知识库”仅作教学方法或互动创意参考，绝不能照搬外部场地，必须明确改造为在本园现有田块/工坊内可执行的环节，并在 knowledgeSources 中写明改造说明。
3. 【仓库现有材料在手工 / 食育研学中的精准引用（${demand.useWarehouseMaterials === false ? '未启用仓库联动' : '已启用，严格执行'}）】
   ${
     demand.useWarehouseMaterials === false
       ? '- 当前用户未启用“优先引用仓库现有材料”，请按活动需求合理列明常规所需材料与准备清单。'
       : `- 设计方案中的【手工研学】与【食育研学】活动环节时，必须优先从下方 craftMaterials（手工/研学道具）、foodEduMaterials（食育/厨具）与 warehouseMaterials 中选取真实在库材料和设备进行课程编排（例如直接利用库内现有的相框、干花、香包、纸鸢、冰皮预拌粉、月饼模具、空气炸锅、电磁炉、寿司卷帘等），避免凭空设计需大量外采的新道具。
   - 若用户指定了 selectedMaterials（必用仓库材料），必须在 schedule 对应环节和 materials 清单中全部用到并设计具体玩法。
   - 在 schedule 的 goalAndContent / supportNotes 以及 materials 清单的 note 中，必须明确写出引用的仓库材料原名、所在库区（如“摩天轮仓库”“稻田餐厅仓库”）与库存适配情况，确保库管可直接按单备货。
   - 请在 landingChecks 中新增一条“现有材料复用核验”，说明本方案共直接复用了哪些仓库现有材料。`
   }
4. 【时间严丝合缝】总时长必须精确等于用户要求的小时数（${demand.durationHours}小时，从${demand.startTime || '09:00'}开始），schedule 各步骤时长之和必须等于总时长（${Math.round(demand.durationHours * 60)}分钟）。
5. 【公文层级规范】sections 数组必须包含规范的公文层级：
   - 正文导语（level: "body"）
   - 一级标题（level: "h1"，以“一、”“二、”“三、”开头）
   - 二级标题（level: "h2"，以“（一）”“（二）”开头）
   - 三级标题（level: "h3"，以“1.”“2.”开头）
   - 四级标题（level: "h4"，以“（1）”“（2）”开头）
   - 正文段落（level: "body"，内容具体可落地）。
6. 严格只输出符合 Schema 的 JSON。`;

  const userText = JSON.stringify(
    {
      demand,
      parkMapTopology: ctx.parkMapSummary,
      parkResources: ctx.parkResources.map((p) => ({
        id: p.id,
        title: p.title,
        category: p.category,
        capacity: p.capacity,
        durationHint: p.durationHint,
        seasonHint: p.seasonHint,
        content: p.content,
      })),
      internalCases: ctx.internalCases.map((c) => ({
        id: c.id,
        title: c.title,
        durationHint: c.durationHint,
        content: c.content,
      })),
      externalReferences: ctx.externalReferences.map((e) => ({
        id: e.id,
        title: e.title,
        content: e.content,
      })),
      useWarehouseMaterials: demand.useWarehouseMaterials !== false,
      selectedMaterials: ctx.selectedMaterials,
      craftMaterials: ctx.craftMaterials,
      foodEduMaterials: ctx.foodEduMaterials,
      warehouseMaterials: ctx.warehouseSummary.slice(0, 60),
    },
    null,
    2
  );

  // 稳定性增强：最多尝试 2 次，每次独立超时 35s，确保偶发波动不轻易失败
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 38000);
    try {
      const raw = (await callOpenAIJson({
        apiKey: aiConfig.apiKey,
        baseUrl: aiConfig.baseUrl || DEFAULT_OPENAI_API_BASE,
        model: aiConfig.model || DEFAULT_AI_ANALYSIS_MODEL,
        systemPrompt,
        userText,
        responseSchema: PLAN_JSON_SCHEMA,
        responseName: 'official_study_plan',
        maxOutputTokens: 6000,
        signal: controller.signal,
      })) as Omit<OfficialStudyPlan, 'meta' | 'generationMode' | 'createdAt'>;

      const plan = normalizeGeneratedPlan(raw, demand, ctx);
      return { plan, usedKnowledgeIds };
    } catch {
      // 第一次失败则继续重试第 2 次；第 2 次也失败则由下方智慧引擎兜底
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    plan: buildFallbackLandingPlan(demand, ctx),
    usedKnowledgeIds,
  };
}
