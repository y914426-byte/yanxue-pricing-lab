import { callOpenAIJson } from '@/lib/ai/openai';
import {
  DEFAULT_AI_ANALYSIS_MODEL,
  DEFAULT_OPENAI_API_BASE,
} from '@/lib/scheme-analyzer';
import type {
  DocParagraphNode,
  OfficialStudyPlan,
  PlanCostItem,
  PlanKnowledgeSource,
  PlanMaterialItem,
  PlanPricingEstimate,
  PlanScheduleStep,
} from '@/lib/official-doc-export';
import {
  classifyWarehouseMaterial,
  formatWarehouseMaterialSummary,
  type WarehouseMaterialLite,
} from '@/lib/warehouse-material-classify';
import {
  extractDemandFieldsFromText,
  type ExtractedDemandFields,
} from '@/lib/demand-auto-extract';
import {
  AUDIENCE_PROFILES,
  synthesizeCleanStudyPlanTitle,
} from '@/lib/demand-resource-match';

export type KnowledgeScope =
  | 'park_resource'
  | 'internal_case'
  | 'external_reference'
  | 'cost_pricing';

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
  suggestedTitle?: string;
  audienceProfile?: string;
  planDirections?: string[];
  customKeywords?: string[];
  useExternalReference: boolean;
  useWarehouseMaterials?: boolean;
  selectedInternalCaseIds?: string[];
  selectedExternalRefIds?: string[];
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
    row.scope === 'external_reference' ||
    row.scope === 'cost_pricing'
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

export type PriceLibraryItemLite = {
  name: string;
  category: string;
  groupType: string;
  mode: string;
  amount: number;
  capacity: number;
  note: string;
};

export async function retrieveKnowledgeContext(
  db: D1Database,
  demand: PlannerDemandInput
): Promise<{
  parkResources: KnowledgeEntry[];
  internalCases: KnowledgeEntry[];
  externalReferences: KnowledgeEntry[];
  costPricingKnowledge: KnowledgeEntry[];
  priceLibraryItems: PriceLibraryItemLite[];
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
      durationHint: string;
      content: string;
      x?: number;
      y?: number;
    }[];
    roadEdges: {
      fromZone: string;
      toZone: string;
      walkingMinutes: number;
      pathType?: string;
      note?: string;
    }[];
  } | null;
}> {
  await ensureKnowledgeSchema(db);

  const res = await db
    .prepare('SELECT * FROM knowledge_entries WHERE is_active = 1 ORDER BY updated_at DESC LIMIT 300')
    .all<DbKnowledgeRow>();
  const all = (res.results || []).map(mapKnowledgeRow);

  const queryText = `${demand.prompt} ${demand.audience} ${demand.seasonOrDate} ${demand.specialConstraints} ${(demand.planDirections || []).join(' ')} ${(demand.customKeywords || []).join(' ')}`;
  const tokens = tokenize(queryText);

  const parkResources = all
    .filter((e) => e.scope === 'park_resource')
    .sort((a, b) => scoreEntry(b, tokens) - scoreEntry(a, tokens));

  const allInternalCases = all.filter((e) => e.scope === 'internal_case');
  const internalCases = Array.isArray(demand.selectedInternalCaseIds)
    ? demand.selectedInternalCaseIds
        .map((id) => allInternalCases.find((e) => e.id === id))
        .filter((e): e is KnowledgeEntry => Boolean(e))
    : allInternalCases
        .sort((a, b) => scoreEntry(b, tokens) - scoreEntry(a, tokens))
        .slice(0, 6);

  const allExternalRefs = all.filter((e) => e.scope === 'external_reference');
  const externalReferences = !demand.useExternalReference
    ? []
    : Array.isArray(demand.selectedExternalRefIds)
      ? demand.selectedExternalRefIds
          .map((id) => allExternalRefs.find((e) => e.id === id))
          .filter((e): e is KnowledgeEntry => Boolean(e))
      : allExternalRefs
          .sort((a, b) => scoreEntry(b, tokens) - scoreEntry(a, tokens))
          .slice(0, 4);

  const costPricingKnowledge = all
    .filter((e) => e.scope === 'cost_pricing')
    .sort((a, b) => scoreEntry(b, tokens) - scoreEntry(a, tokens))
    .slice(0, 12);

  let priceLibraryItems: PriceLibraryItemLite[] = [];
  try {
    const priceRes = await db
      .prepare(
        `SELECT pi.name, pi.category, pi.group_type, pi.mode, pi.amount, pi.capacity, pi.note
         FROM price_items pi
         JOIN price_catalogs pc ON pi.catalog_id = pc.id
         WHERE pc.is_active = 1
         ORDER BY pi.sort_order ASC
         LIMIT 100`
      )
      .all<{
        name: string;
        category: string;
        group_type: string;
        mode: string;
        amount: number;
        capacity: number;
        note: string;
      }>();
    priceLibraryItems = (priceRes.results || []).map((r) => ({
      name: String(r.name || '').trim(),
      category: String(r.category || '').trim(),
      groupType: String(r.group_type || '').trim(),
      mode: String(r.mode || '').trim(),
      amount: Number(r.amount ?? 0),
      capacity: Math.max(1, Number(r.capacity ?? 1)),
      note: String(r.note || '').trim(),
    }));
  } catch {
    priceLibraryItems = [];
  }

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
      durationHint: string;
      content: string;
      x?: number;
      y?: number;
    }[];
    roadEdges: {
      fromZone: string;
      toZone: string;
      walkingMinutes: number;
      pathType?: string;
      note?: string;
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
          const xNum = Number(item.x);
          const yNum = Number(item.y);
          return {
            title,
            indoorOutdoor: String(item.indoorOutdoor || '户外'),
            adjacentZones: String(item.adjacentZones || '').trim(),
            capacity: String(item.capacity || '').trim(),
            durationHint: String(item.durationHint || '').trim(),
            content: String(item.content || '').trim().slice(0, 280),
            ...(Number.isFinite(xNum) ? { x: xNum } : {}),
            ...(Number.isFinite(yNum) ? { y: yNum } : {}),
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);
      const rawEdges = Array.isArray(parsed.roadEdges) ? parsed.roadEdges : [];
      const roadEdges = rawEdges
        .map((e) => {
          const item = (e && typeof e === 'object' ? e : {}) as Record<string, unknown>;
          const fromZone = String(item.fromZone || '').trim();
          const toZone = String(item.toZone || '').trim();
          if (!fromZone || !toZone) return null;
          const walkingMinutes = Math.max(1, Math.min(60, Number(item.walkingMinutes) || 4));
          const note = String(item.note || '').trim().slice(0, 120);
          return {
            fromZone,
            toZone,
            walkingMinutes,
            pathType: String(item.pathType || 'road'),
            ...(note ? { note } : {}),
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      if (parsed.overallLayoutSummary || zones.length > 0 || roadEdges.length > 0) {
        parkMapSummary = {
          mapName: String(parsed.mapName || '园区平面导览图'),
          overallLayoutSummary: String(parsed.overallLayoutSummary || '').trim(),
          walkingRoutes: Array.isArray(parsed.walkingRoutes)
            ? parsed.walkingRoutes.map((r) => String(r || '').trim()).filter(Boolean)
            : [],
          zones,
          roadEdges,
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
    costPricingKnowledge,
    priceLibraryItems,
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
    'backupPlan',
    'staffExecutionNotes',
    'pricingEstimate',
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
    backupPlan: { type: 'array', items: { type: 'string' } },
    staffExecutionNotes: { type: 'array', items: { type: 'string' } },
    pricingEstimate: {
      type: 'object',
      additionalProperties: false,
      required: [
        'perPersonCost',
        'totalCost',
        'suggestedPricePerPerson',
        'suggestedTotalPrice',
        'grossMarginHint',
        'costBreakdown',
        'clientPriceIncludes',
        'pricingNotes',
      ],
      properties: {
        perPersonCost: { type: 'number' },
        totalCost: { type: 'number' },
        suggestedPricePerPerson: { type: 'number' },
        suggestedTotalPrice: { type: 'number' },
        grossMarginHint: { type: 'string' },
        costBreakdown: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['item', 'unitPrice', 'qty', 'subtotal', 'source'],
            properties: {
              item: { type: 'string' },
              unitPrice: { type: 'string' },
              qty: { type: 'string' },
              subtotal: { type: 'number' },
              source: { type: 'string' },
            },
          },
        },
        clientPriceIncludes: { type: 'string' },
        pricingNotes: { type: 'string' },
      },
    },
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
            enum: ['park_resource', 'internal_case', 'external_reference', 'cost_pricing'],
          },
          title: { type: 'string' },
          adaptationNote: { type: 'string' },
        },
      },
    },
  },
};

function computeFallbackPricingEstimate(
  demand: PlannerDemandInput,
  ctx: Awaited<ReturnType<typeof retrieveKnowledgeContext>>
): PlanPricingEstimate {
  const people = Math.max(1, demand.peopleCount || 30);
  const hours = Math.max(1, demand.durationHours || 3.5);
  const combined = `${demand.prompt} ${demand.specialConstraints} ${(demand.planDirections || []).join(' ')}`;
  const isLowCost = (demand.planDirections || []).some((d) => d.includes('控成本') || d.includes('性价比'));
  const hasMeal = hours >= 5 || /含餐|午餐|农家餐|做饭|灶|烧烤/.test(combined);
  const hasCraftOrFood = /手工|手作|食育|加工|烘焙|包饺子|磨豆浆|扎染|拓印|陶艺/.test(combined);
  const hasAnimalFeed = /喂小动物|小动物|萌宠|胡萝卜/.test(combined);

  const findPriceItem = (pattern: RegExp) =>
    ctx.priceLibraryItems.find((p) => pattern.test(`${p.name} ${p.category} ${p.note}`));

  const costBreakdown: PlanCostItem[] = [];

  // 1. 导师与带班人员成本
  const coachItem = findPriceItem(/导师|教官|老师|带队|人工|讲解/);
  const coachCount = Math.max(1, Math.ceil(people / 20));
  const coachUnit = coachItem && coachItem.amount > 0 ? coachItem.amount : hours >= 5 ? 300 : 200;
  const coachSubtotal = Math.round(coachCount * coachUnit);
  costBreakdown.push({
    item: coachItem ? `${coachItem.name}（带队导师）` : '研学主导师与带班人员',
    unitPrice: `¥${coachUnit}/人·场`,
    qty: `${coachCount} 名`,
    subtotal: coachSubtotal,
    source: coachItem ? `价格库引用（${coachItem.category || '人工'}）` : '按每20人配1名导师标准估算',
  });

  // 2. 园区点位与基础体验成本
  const venueItem = findPriceItem(/门票|入园|场地|菜地|稻田|农耕|拔萝卜|采摘/);
  const venuePerPerson =
    venueItem && venueItem.amount > 0 && /person|per_person|人/i.test(venueItem.mode)
      ? venueItem.amount
      : isLowCost
      ? 10
      : 15;
  const venueSubtotal = Math.round(people * venuePerPerson);
  costBreakdown.push({
    item: venueItem ? venueItem.name : '园区场地使用与田间体验维护',
    unitPrice: `¥${venuePerPerson}/人`,
    qty: `${people} 人`,
    subtotal: venueSubtotal,
    source: venueItem ? `价格库引用（${venueItem.category || '场地项目'}）` : '园区基础点位与作物维护成本估算',
  });

  // 3. 课程材料、手工/食育耗材与喂养物料（扣除仓库现有复用的节省）
  const reuseCount =
    (demand.selectedWarehouseMaterials?.length || 0) +
    Math.min(3, ctx.craftMaterials.length + ctx.foodEduMaterials.length);
  const materialItem = findPriceItem(/材料|手工|食育|物料|手套|采摘|胡萝卜/);
  const baseMatPerPerson =
    materialItem && materialItem.amount > 0
      ? Math.min(40, materialItem.amount)
      : (hasCraftOrFood ? 12 : 8) + (hasAnimalFeed ? 4 : 0);
  const effectiveMatPerPerson = Math.max(
    4,
    Math.round(baseMatPerPerson - (reuseCount > 0 ? Math.min(4, reuseCount * 0.8) : 0))
  );
  const materialSubtotal = Math.round(people * effectiveMatPerPerson);
  costBreakdown.push({
    item: hasAnimalFeed
      ? '采摘物料、手套及萌宠投喂小胡萝卜'
      : hasCraftOrFood
      ? '手工/食育课程耗材与道具损耗'
      : '农耕体验道具损耗与基础耗材',
    unitPrice: `¥${effectiveMatPerPerson}/人`,
    qty: `${people} 人`,
    subtotal: materialSubtotal,
    source:
      reuseCount > 0
        ? `已优先复用仓库现存道具（减少外采成本约¥${Math.round(people * 3)}）`
        : materialItem
        ? `价格库引用（${materialItem.name}）`
        : '按在库耗材与生鲜物料核算',
  });

  // 4. 餐食或茶歇饮水
  if (hasMeal) {
    const mealItem = findPriceItem(/餐|午餐|农家|饭/);
    const mealUnit = mealItem && mealItem.amount > 0 ? mealItem.amount : 32;
    const mealSubtotal = Math.round(people * mealUnit);
    costBreakdown.push({
      item: mealItem ? mealItem.name : '稻田餐厅生态农家午餐',
      unitPrice: `¥${mealUnit}/人`,
      qty: `${people} 份`,
      subtotal: mealSubtotal,
      source: mealItem ? `价格库引用（${mealItem.category || '餐饮'}）` : '园区餐厅标准简餐口径',
    });
  } else {
    const drinkSubtotal = Math.round(people * 3);
    costBreakdown.push({
      item: '饮用水补给及园区清扫消杀',
      unitPrice: '¥3/人',
      qty: `${people} 人`,
      subtotal: drinkSubtotal,
      source: '园区半日基础后勤标准',
    });
  }

  // 5. 任务卡、证书与保险
  const miscPerPerson = 5;
  const miscSubtotal = Math.round(people * miscPerPerson);
  costBreakdown.push({
    item: '研学任务卡、结营证书及场地意外险',
    unitPrice: `¥${miscPerPerson}/人`,
    qty: `${people} 份`,
    subtotal: miscSubtotal,
    source: '标准教学物料与公共安全保险',
  });

  const totalCost = costBreakdown.reduce((sum, c) => sum + c.subtotal, 0);
  const perPersonCost = Math.round((totalCost / people) * 10) / 10;

  // 默认目标毛利率约 38%~42%，高性价比模式约 30%
  const targetMargin = isLowCost ? 0.3 : 0.4;
  const rawSuggestedPerPerson = perPersonCost / (1 - targetMargin);
  const suggestedPricePerPerson = Math.max(
    Math.ceil(perPersonCost + 10),
    Math.ceil(rawSuggestedPerPerson / 5) * 5
  );
  const suggestedTotalPrice = Math.round(suggestedPricePerPerson * people);
  const actualMarginPct =
    suggestedPricePerPerson > 0
      ? Math.round(((suggestedPricePerPerson - perPersonCost) / suggestedPricePerPerson) * 100)
      : 35;

  const costNoteRef =
    ctx.costPricingKnowledge.length > 0
      ? `已参考成本知识库《${ctx.costPricingKnowledge[0].title}》；`
      : ctx.priceLibraryItems.length > 0
      ? `已参考价格库 ${ctx.priceLibraryItems.length} 项标准报价；`
      : '已按园区标准人效与物料口径测算；';

  return {
    perPersonCost,
    totalCost,
    suggestedPricePerPerson,
    suggestedTotalPrice,
    grossMarginHint: `约 ${actualMarginPct}%（单人毛利 ¥${Math.round((suggestedPricePerPerson - perPersonCost) * 10) / 10}）`,
    costBreakdown,
    clientPriceIncludes: hasMeal
      ? '含园区点位体验、专业导师全程带队、课程耗材/道具、生态农家午餐、任务卡证书及保险'
      : '含园区点位体验、专业导师全程带队、课程体验物料/道具、饮水补给、任务卡证书及保险',
    pricingNotes: `${costNoteRef}当前为预估测算口径，具体可通过「成本与报价知识库」补充最新单价或去「方案与定价」精算核价。`,
  };
}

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

  const mapZones = ctx.parkMapSummary?.zones || [];
  const mapEdges = ctx.parkMapSummary?.roadEdges || [];
  const findEdgeWalkHint = (a: string, b: string): string => {
    const hit = mapEdges.find(
      (e) =>
        (a.includes(e.fromZone) && b.includes(e.toZone)) ||
        (a.includes(e.toZone) && b.includes(e.fromZone)) ||
        (e.fromZone.includes(a) && e.toZone.includes(b)) ||
        (e.toZone.includes(a) && e.fromZone.includes(b))
    );
    if (!hit) return '';
    return `沿${hit.pathType === 'bridge' ? '过桥通道' : hit.pathType === 'indoor' ? '室内连廊' : '园路步道'}步行约 ${hit.walkingMinutes} 分钟${hit.note ? `（${hit.note}）` : ''}`;
  };

  const uniqueZoneTitles = Array.from(
    new Set([
      ...mapZones.map((z) => z.title),
      ...ctx.parkResources.map((p) => p.title),
    ])
  ).filter(Boolean);

  const entryPark =
    uniqueZoneTitles.find((t) => /北门|西门|东门|南门|入口|游客中心|集合/.test(t)) ||
    uniqueZoneTitles[0] ||
    '北门主入口与游客中心';
  const mainPark =
    uniqueZoneTitles.find(
      (t) => t !== entryPark && /田|水稻|菜|萌宠|观察|营地|乐园|户外/.test(t)
    ) ||
    uniqueZoneTitles[1] ||
    '核心水稻农耕体验区';
  const workshopPark =
    uniqueZoneTitles.find(
      (t) =>
        t !== entryPark &&
        t !== mainPark &&
        /工坊|作坊|教室|手作|室内|餐厅/.test(t)
    ) ||
    uniqueZoneTitles[2] ||
    '农具工坊与非遗手作教室';
  const closingPark =
    uniqueZoneTitles.find(
      (t) => t !== mainPark && t !== entryPark && /广场|草坪|出口|北门|西门|农家乐/.test(t)
    ) ||
    workshopPark;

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

  const openWalkHint = findEdgeWalkHint(entryPark, mainPark);
  schedule.push({
    timeRange: `${addMinutesToTime(start, cursor)}-${addMinutesToTime(start, cursor + openMins)}`,
    duration: `${openMins}分钟`,
    activityName: '集合整队与研学开营安全宣导',
    location: entryPark,
    goalAndContent: `面向${demand.audience || '参训团队'}进行分组编队${needSplitGroups ? '（按A/B双线相邻点位轮转，避免单点拥堵与反复横跨）' : ''}，发布农耕探索任务卡并讲解田间及器具安全规范。`,
    supportNotes: `主导师1名、每20人配带班老师1名、无线扩音器及急救箱随队。${openWalkHint ? `开营后前往下一站：${openWalkHint}。` : ''}`,
  });
  cursor += openMins;

  const { docTitle, mainStepName } = synthesizeCleanStudyPlanTitle(demand);

  const part1WalkHint = findEdgeWalkHint(mainPark, hasLunch ? '餐厅' : workshopPark);
  schedule.push({
    timeRange: `${addMinutesToTime(start, cursor)}-${addMinutesToTime(start, cursor + part1Mins)}`,
    duration: `${part1Mins}分钟`,
    activityName: mainStepName,
    location: mainPark,
    goalAndContent: `依托${mainPark}现有田块与场地设施开展沉浸式田间实践${demand.specialConstraints ? `，重点落实：${demand.specialConstraints.slice(0, 120)}` : '，结合任务卡完成作物观察、农事体验与数据记录'}。${topInternal ? `（吸收内部案例经验：${topInternal.title}）` : ''}`,
    supportNotes: `${
      needSplitGroups
        ? `人数${people}人拆分为两组同片区错峰轮转，确保不跨区往返；`
        : '现场配备农事导师与安全巡查员；'
    }${part1WalkHint ? `转场提示：${part1WalkHint}。` : ''}`,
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

  const profileObj = AUDIENCE_PROFILES.find((p) => p.id === demand.audienceProfile);
  const directions = (demand.planDirections || []).filter(Boolean);
  const customKeywords = (demand.customKeywords || []).filter(Boolean);
  const combinedPreferenceText = `${demand.prompt} ${demand.specialConstraints} ${directions.join(' ')} ${customKeywords.join(' ')}`;
  const isNoCompetition =
    profileObj?.id === 'corporate_relax' ||
    profileObj?.id === 'elderly_leisure' ||
    /无游戏对抗|不要游戏|不玩游戏|不要对抗|无对抗|不搞对抗|舒缓休闲/.test(combinedPreferenceText);
  const isCompetitiveTeam =
    !isNoCompetition &&
    (profileObj?.id === 'corporate_team' ||
      directions.some((d) => d.includes('竞技互动') || d.includes('趣味团建')));
  const styleHintText = [
    profileObj ? `群体策略（${profileObj.label}）：${profileObj.guidance}` : '',
    directions.length > 0 ? `方案侧重方向：${directions.join('、')}` : '',
    customKeywords.length > 0 ? `核心要求关键词：${customKeywords.join('、')}` : '',
  ]
    .filter(Boolean)
    .join('；');

  schedule.push({
    timeRange: `${addMinutesToTime(start, cursor)}-${addMinutesToTime(start, cursor + part2Mins)}`,
    duration: `${part2Mins}分钟`,
    activityName: isNoCompetition
      ? '田园雅集茶歇与非遗轻手作体验'
      : isCompetitiveTeam
        ? '趣味团队挑战与田园协作体验'
        : '工坊手作与食育研学实践',
    location: workshopPark,
    goalAndContent: `转场至${workshopPark}开展${
      profileObj?.id === 'kindergarten' || profileObj?.id === 'primary_low'
        ? '简单易上手的手作与趣味食育体验'
        : isNoCompetition
          ? '舒缓轻松的非遗手工制作、田园茶歇品鉴与漫步打卡体验（全程不设体能竞赛与游戏对抗）'
          : isCompetitiveTeam
            ? '高趣味性团队协作闯关与手作共创'
            : '手工制作与食育研学体验'
    }${citedNamesText}${topExternal ? `，并融入经园区本地化改造的“${topExternal.title}”互动环节` : ''}，形成可带走的特色成果作品。`,
    supportNotes: '长桌分座操作，提前按库存清单领用现存物料并准备备用替换件；遇雨天可全员转入该室内空间执行。',
  });
  cursor += part2Mins;

  schedule.push({
    timeRange: `${addMinutesToTime(start, cursor)}-${addMinutesToTime(start, cursor + closeMins)}`,
    duration: `${closeMins}分钟`,
    activityName: '成果分享、结营颁证与安全返程',
    location: closingPark === workshopPark ? `${closingPark}（集散口）` : closingPark,
    goalAndContent: '各组展示研学任务单与手作作品，导师点评总结并颁发研学实践证书，就近清点人数与随身物品后沿顺路出入口有序返程。',
    supportNotes: '就近集合结营，避免再次折返园区深处；核对物资回收数量，完成带队复盘记录。',
  });

  const sections: DocParagraphNode[] = [
    {
      level: 'body',
      text: `为深入贯彻实践育人理念，结合${demand.seasonOrDate || '近期'}活动需求与苏州江南农耕文化园现有实景资源，面向${demand.audience || '参训学员'}（预计${people}人）特制定本${demand.durationHours}小时研学实践实施方案。本方案严格以园区现有点位、仓库物资及历史执行复盘为落地依据，确保安全有序、按时高效实施。`,
    },
    { level: 'h1', text: '一、活动基本情况与需求定位' },
    { level: 'h2', text: '（一）实施对象与规模' },
    {
      level: 'body',
      text: `本次研学面向${demand.audience || '中小学生及亲子团队'}，预计总人数${people}人，活动总时长${demand.durationHours}小时（建议${start}开始实施）。${needSplitGroups ? '鉴于单批人数超过35人，全程采用A/B双线交叉轮转机制，确保田间通道与工坊工位不拥挤。' : '人数规模适中，可采用整队推进与小组探究相结合的方式开展。'}${styleHintText ? `（${styleHintText}）` : ''}`,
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
      text: `（1）开营破冰与安全前置（${schedule[0]?.timeRange || ''}）：在${entryPark}完成分组、任务卡发放及器具安全实操示范。`,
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
    ...ctx.costPricingKnowledge.slice(0, 2).map((cp) => ({
      id: cp.id,
      scope: 'cost_pricing' as const,
      title: cp.title,
      adaptationNote: '已纳入本方案预估成本与对外参考售价测算依据',
    })),
  ];

  const pricingEstimate = computeFallbackPricingEstimate(demand, ctx);

  const backupPlan = [
    `雨天/极端高温备选：若遇降雨或35℃以上高温，户外田间体验整体转场至“${workshopPark}”与“稻田餐厅”室内空间，改开展室内作物认知、趣味农耕知识竞赛与手工/食育课程，保证总时长与体验质量不变。`,
    `人数/年龄动态调整：若到场人数波动超过10%或低龄学员体力下降，主导师可压缩转场等待时间，并在${entryPark}增设室内外休息补水点。`,
  ];

  const staffExecutionNotes = [
    `人员分工：主导师1名负责全流程控场与安全宣导；按每20人配1名带班执行老师（共${Math.max(1, Math.ceil(people / 20))}名）负责队列安全、物资分发与时间卡点。`,
    `开营前30分钟准备：库管按附件2物资清单提前核对并分装道具至${mainPark}与${workshopPark}工位，避免现场等待发料。`,
    `转场衔接：上一环节结束前5分钟由助教提前前往下一场地${workshopPark}调试桌椅与物料，主导师带领队伍沿园区主步道有序转场。`,
    ...(ctx.selectedMaterials.length > 0
      ? [`必用仓库物料核验：重点确保 ${ctx.selectedMaterials.map((m) => m.split('（')[0]).join('、')} 提前出库到位。`]
      : []),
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
    backupPlan,
    staffExecutionNotes,
    pricingEstimate,
    landingChecks: [
      `场地承载匹配：${people}人规模符合园区点位（${ctx.parkResources[0]?.capacity || '120人上限'}）要求${ctx.parkMapSummary ? `，并已结合《${ctx.parkMapSummary.mapName}》分区动线串联` : ''}。`,
      `总时长精确闭环：${schedule.map((s) => s.duration).join(' + ')} = ${totalMins}分钟（${demand.durationHours}小时）。`,
      `仓储物资对齐：${ctx.warehouseSummary.length > 0 ? `已对照仓库现存物资（${ctx.warehouseSummary.slice(0, 3).join('、')}等）` : '已生成按人数核算的标准配比清单'}。`,
      `成本报价预估：预估总成本 ¥${pricingEstimate.totalCost}（人均 ¥${pricingEstimate.perPersonCost}），建议对外报价 ¥${pricingEstimate.suggestedPricePerPerson}/人。`,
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
  const cleanBackup = Array.isArray(raw.backupPlan)
    ? raw.backupPlan.map((x) => String(x || '').trim()).filter(Boolean)
    : [];
  const cleanStaffNotes = Array.isArray(raw.staffExecutionNotes)
    ? raw.staffExecutionNotes.map((x) => String(x || '').trim()).filter(Boolean)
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

  const fallbackPricing = computeFallbackPricingEstimate(demand, ctx);
  const rawPricing = raw.pricingEstimate;
  let pricingEstimate: PlanPricingEstimate = fallbackPricing;
  if (
    rawPricing &&
    typeof rawPricing === 'object' &&
    Number.isFinite(Number(rawPricing.totalCost)) &&
    Number(rawPricing.totalCost) > 0 &&
    Number.isFinite(Number(rawPricing.suggestedPricePerPerson)) &&
    Number(rawPricing.suggestedPricePerPerson) > 0 &&
    Array.isArray(rawPricing.costBreakdown) &&
    rawPricing.costBreakdown.length > 0
  ) {
    const people = Math.max(1, demand.peopleCount || 30);
    const totalCost = Math.round(Number(rawPricing.totalCost));
    const perPersonCost =
      Number(rawPricing.perPersonCost) > 0
        ? Math.round(Number(rawPricing.perPersonCost) * 10) / 10
        : Math.round((totalCost / people) * 10) / 10;
    const suggestedPricePerPerson = Math.round(Number(rawPricing.suggestedPricePerPerson));
    const suggestedTotalPrice =
      Number(rawPricing.suggestedTotalPrice) > 0
        ? Math.round(Number(rawPricing.suggestedTotalPrice))
        : Math.round(suggestedPricePerPerson * people);
    pricingEstimate = {
      perPersonCost,
      totalCost,
      suggestedPricePerPerson,
      suggestedTotalPrice,
      grossMarginHint: String(rawPricing.grossMarginHint || fallbackPricing.grossMarginHint).trim(),
      costBreakdown: rawPricing.costBreakdown
        .filter((c) => c && typeof c.item === 'string' && c.item.trim())
        .map((c) => ({
          item: String(c.item).trim(),
          unitPrice: String(c.unitPrice || '').trim(),
          qty: String(c.qty || '').trim(),
          subtotal: Math.round(Number(c.subtotal) || 0),
          source: String(c.source || 'AI测算').trim(),
        })),
      clientPriceIncludes: String(
        rawPricing.clientPriceIncludes || fallbackPricing.clientPriceIncludes
      ).trim(),
      pricingNotes: String(rawPricing.pricingNotes || fallbackPricing.pricingNotes).trim(),
    };
  }

  const people = Math.max(1, demand.peopleCount || 30);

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
    backupPlan:
      cleanBackup.length > 0
        ? cleanBackup
        : [
            '如遇雨天或高温天气，整体转场至农具工坊与稻田餐厅室内区执行备选课程，保障活动如期交付。',
          ],
    staffExecutionNotes:
      cleanStaffNotes.length > 0
        ? cleanStaffNotes
        : [
            `按每20人配置1名带班老师（共${Math.max(1, Math.ceil(people / 20))}名），开营前30分钟完成仓库物资出库与场地摆台。`,
          ],
    pricingEstimate,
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
    ...ctx.costPricingKnowledge.map((x) => x.id),
  ];

  if (!aiConfig.apiKey || !aiConfig.apiKey.trim()) {
    return {
      plan: buildFallbackLandingPlan(demand, ctx),
      usedKnowledgeIds,
    };
  }

  const profileObj = AUDIENCE_PROFILES.find((p) => p.id === demand.audienceProfile);
  const directionStr = (demand.planDirections || []).filter(Boolean).join('、');
  const customKeywordsStr = (demand.customKeywords || []).filter(Boolean).join('、');
  const noGameConflict =
    profileObj?.id === 'corporate_relax' ||
    profileObj?.id === 'elderly_leisure' ||
    /无游戏对抗|不要游戏|不玩游戏|不要对抗|无对抗|不搞对抗|舒缓休闲/.test(
      `${demand.prompt} ${demand.specialConstraints} ${directionStr} ${customKeywordsStr}`
    );

  const systemPrompt = `你是“苏州江南农耕文化园 · 研学落地总规划师”。
你的任务是根据用户的突发研学需求，严格结合【园区地图空间拓扑】、【园区实景设施】、【内部历史案例】、【成本与报价知识库】、【价格库明细】、【仓库现有物资】和【外部参考（如启用）】生成一份同时支持「客户展示版」与「工作人员执行+成本版」的双版本可落地方案。

必须严格遵守以下硬性规则：
1. 【园区物理落地、道路走向与防重复硬约束】
   - 所有活动地点与设施只能使用下方提供的【园区实景与设施】或【parkMapTopology 已识别分区】，严禁虚构园区不存在的场馆、水域或机械。
   - 【严格按真实道路与点位实况规划】：必须认真阅读 parkMapTopology.zones 中每个分区的实况描述（content、capacity、indoorOutdoor）与 parkMapTopology.roadEdges（真实可步行道路/过桥通道及步行分钟数）。转场必须沿连通道路与桥梁推进，严禁隔湖/隔水跨区直连；并在 supportNotes 中写明具体转场步行分钟数、经由桥梁或主干道提示，以及雨天室内备选点位。
   - 【严禁路线重复与折返跑（核心约束）】：schedule 必须沿着单向顺/逆时针环线或单线向前推进！不同时间段严禁重复访问同一个功能分区或绕回已走过的区域（例如不要第2步去作坊区、第3步去萌宠园、第4步又回到作坊区）。若参与人数（${demand.peopleCount}人）超出单个分区承载力需要 A/B 组轮换，必须合并在一个连续的大时间段内“同区双点位（如工坊内A做手工+B做石磨）同步交换完成”，不得把同一片区拆到不相邻的时段反复折返！
   - 最后一环「结营返程」应就近安排在末站邻近集散区或顺路出入口完成，不要从园区另一端长距离折回起点的开营点。
2. 【群体差异化与方案方向】
   - 受众群体策略：${profileObj ? `${profileObj.label}（${profileObj.guidance}）` : '请结合受众年龄段合理匹配难度与节奏'}。
   - 用户指定方案方向：${directionStr || '均衡兼顾体验感与落地效率'}。
   - 用户自定义导入关键词（重点响应并优先匹配落地）：${customKeywordsStr || '无额外自定义关键词'}。
   - ${
     noGameConflict
       ? '【重要禁用规则】当前客户明确不适合或不接受游戏对抗！严禁安排撕名牌、体能比拼、分组PK或尴尬破冰游戏，必须以舒缓雅集、围炉茶歇/生态美食、轻松非遗手作、田园观光与拍照打卡为主。'
       : '如面向幼儿园/小学生，手工须简单安全易上手；仅当选择“活力团建(游戏对抗)”或“趣味团建/竞技互动”时，才安排分组趣味对抗与挑战环节。'
   }
3. 【内外知识分离】
   - “园区实景与设施”与“园区地图分区”是物理硬约束；
   - “内部案例与经验”是经过验证的成熟动线，优先复用其中的时间分配、轮转机制与防踩坑经验；
   - “外部借鉴知识库”仅作教学方法或互动创意参考，绝不能照搬外部场地，必须明确改造为在本园现有田块/工坊内可执行的环节，并在 knowledgeSources 中写明改造说明。
4. 【仓库现有材料在手工 / 食育研学中的精准引用（${demand.useWarehouseMaterials === false ? '未启用仓库联动' : '已启用，严格执行'}）】
   ${
     demand.useWarehouseMaterials === false
       ? '- 当前用户未启用“优先引用仓库现有材料”，请按活动需求合理列明常规所需材料与准备清单。'
       : `- 设计方案中的【手工研学】与【食育研学】活动环节时，必须优先从下方 craftMaterials（手工/研学道具）、foodEduMaterials（食育/厨具）与 warehouseMaterials 中选取真实在库材料和设备进行课程编排，避免凭空设计需大量外采的新道具。
   - 若用户指定了 selectedMaterials（必用仓库材料），必须在 schedule 对应环节和 materials 清单中全部用到并设计具体玩法。
   - 在 schedule 的 goalAndContent / supportNotes 以及 materials 清单的 note 中，必须明确写出引用的仓库材料原名、所在库区与库存适配情况，确保库管可直接按单备货。`
   }
5. 【双版本字段与预估成本报价（重要）】
   - backupPlan：输出2~3条给客户看的雨天/高温/人数波动备选预案；
   - staffExecutionNotes：输出3~4条给工作人员看的分工、库房提前备料、转场衔接执行要点；
   - pricingEstimate：必须参考下方 costPricingKnowledge（用户喂养的成本规则）和 priceLibraryItems（价格库标准），按 ${demand.peopleCount} 人核算真实可信的 costBreakdown（含导师人工、场地体验、物料耗材、餐食/饮水、保险任务卡等，并体现仓库物料复用省钱效果），给出 totalCost、perPersonCost、suggestedPricePerPerson（合理毛利率约35%-42%，“高性价比/控成本”方向可调至28%-32%）、suggestedTotalPrice、grossMarginHint、clientPriceIncludes（对外客户报价包含项，不露成本）和 pricingNotes。
6. 【时间严丝合缝】总时长必须精确等于用户要求的小时数（${demand.durationHours}小时，从${demand.startTime || '09:00'}开始），schedule 各步骤时长之和必须等于总时长（${Math.round(demand.durationHours * 60)}分钟）。
7. 【公文层级规范】sections 数组必须包含规范的公文层级（body导语、h1一、h2（一）、h3 1.、h4（1）及具体body段落）。
8. 【方案标题与环节命名规范】docTitle 必须根据活动主题、受众与特色亮点提炼一个好听、凝练、正式的研学方案名称（如《关于开展“小小菜农·田间拔萝卜与萌宠互动”幼儿园小班研学实践活动的实施方案》），若 demand.suggestedTitle 已提供则可优先润色使用；严禁直接复制或截断用户的口语原话或聊天前缀作为方案标题或 schedule 环节名称。
9. 严格只输出符合 Schema 的 JSON。`;

  const userText = JSON.stringify(
    {
      demand,
      audienceProfileGuidance: profileObj || null,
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
      costPricingKnowledge: ctx.costPricingKnowledge.map((cp) => ({
        id: cp.id,
        title: cp.title,
        category: cp.category,
        content: cp.content,
      })),
      priceLibraryItems: ctx.priceLibraryItems.slice(0, 40),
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

const DEMAND_EXTRACT_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'audience',
    'peopleCount',
    'durationHours',
    'startTime',
    'seasonOrDate',
    'specialConstraints',
    'suggestedTitle',
  ],
  properties: {
    audience: { type: ['string', 'null'] },
    peopleCount: { type: ['integer', 'null'] },
    durationHours: { type: ['number', 'null'] },
    startTime: { type: ['string', 'null'] },
    seasonOrDate: { type: ['string', 'null'] },
    specialConstraints: { type: ['string', 'null'] },
    suggestedTitle: { type: ['string', 'null'] },
  },
} as const;

export async function extractDemandFieldsWithAI(
  rawText: string,
  aiConfig?: {
    apiKey?: string;
    model?: string;
    baseUrl?: string;
  }
): Promise<{ fields: ExtractedDemandFields; mode: 'ai' | 'heuristic' }> {
  const text = rawText.trim();
  const local = extractDemandFieldsFromText(text);
  if (!text || !aiConfig?.apiKey?.trim()) {
    return { fields: local, mode: 'heuristic' };
  }

  const systemPrompt = `你是“研学需求字段结构化识别器”。请从一段自然语言、口语化或微信语音转文字的研学咨询中，准确提取以下 6 个字段：
- audience：受众群体（如“幼儿园小班”“三年级学生”“亲子家庭”“公司团建”；仅写“小班/中班/大班”请规范为“幼儿园小班/幼儿园中班/幼儿园大班”；未提及返回 null）。
- peopleCount：参与人数（整数；口语约数或语音连读如“三十二三十个小朋友”“二三十人”请给出合理的策划整数如 30，“三十多个”给 30，“25组亲子家庭”换算为 50；未提及返回 null）。
- durationHours：活动总时长（小时数，支持 0.5 步长；如“半天”=3.5，“全天”=6，“两天一夜”=12；若文本完全未提及具体时长或半天/全天/时间段，必须返回 null，严禁猜测编造）。
- startTime：开始时间（严格 24 小时制 HH:MM，如“09:00”“13:30”；仅提及“上午”可填“09:00”，仅提及“下午”可填“13:30”；若文本完全未提及任何时间点或时段，必须返回 null，严禁猜测编造）。
- seasonOrDate：季节或排期日期（如“10月18日”“秋季 周六 上午”；未提及返回 null，严禁猜测编造）。
- specialConstraints：特殊限制、指定园区点位、具体活动内容、操作流程、物资道具、活动方向（如手工/食育/采摘等）及安全/天气/餐食/预算要求。请简洁凝练地归纳要点（用中文分号“；”分隔，总长不超过 260 字；未提及任何具体要求或活动细节则返回 null）。
- suggestedTitle：根据核心活动主题与特色亮点，提炼一个好听、有画面感且正式的研学活动主题短名称（8~20字，例如“小小菜农·田间拔萝卜与萌宠食育”或“稻田小农夫·秋收农耕文化探索”），严禁照抄用户的口语原话或聊天前缀；若文本信息过少无法提炼则返回 null。

严格遵守：未在文本中提及的日期、时间、时长一律返回 null，绝不凭空补全。严格只输出 JSON。`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const raw = (await callOpenAIJson({
      apiKey: aiConfig.apiKey,
      baseUrl: aiConfig.baseUrl || DEFAULT_OPENAI_API_BASE,
      model: aiConfig.model || DEFAULT_AI_ANALYSIS_MODEL,
      systemPrompt,
      userText: text.slice(0, 2000),
      responseSchema: DEMAND_EXTRACT_JSON_SCHEMA,
      responseName: 'demand_field_extraction',
      maxOutputTokens: 500,
      signal: controller.signal,
    })) as Record<string, unknown>;

    const aiFields: ExtractedDemandFields = {};

    if (typeof raw.audience === 'string' && raw.audience.trim()) {
      aiFields.audience = raw.audience.trim().slice(0, 80);
    }

    if (typeof raw.peopleCount === 'number' && Number.isFinite(raw.peopleCount) && raw.peopleCount >= 1) {
      aiFields.peopleCount = Math.max(1, Math.min(2000, Math.round(raw.peopleCount)));
    }

    if (
      typeof raw.durationHours === 'number' &&
      Number.isFinite(raw.durationHours) &&
      raw.durationHours > 0
    ) {
      aiFields.durationHours = Math.max(1, Math.min(72, Math.round(raw.durationHours * 2) / 2));
    }

    if (typeof raw.startTime === 'string') {
      const clockMatch = raw.startTime.trim().match(/^(\d{1,2}):(\d{2})$/);
      if (clockMatch) {
        const hh = Number(clockMatch[1]);
        const mm = Number(clockMatch[2]);
        if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
          aiFields.startTime = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
        }
      }
    }

    if (typeof raw.seasonOrDate === 'string' && raw.seasonOrDate.trim()) {
      aiFields.seasonOrDate = raw.seasonOrDate.trim().slice(0, 60);
    }

    if (typeof raw.specialConstraints === 'string' && raw.specialConstraints.trim()) {
      aiFields.specialConstraints = raw.specialConstraints.trim().slice(0, 300);
    }

    if (typeof raw.suggestedTitle === 'string' && raw.suggestedTitle.trim()) {
      aiFields.suggestedTitle = raw.suggestedTitle.trim().slice(0, 40);
    }

    const merged: ExtractedDemandFields = {
      ...local,
      ...aiFields,
    };

    return { fields: merged, mode: 'ai' };
  } catch {
    return { fields: local, mode: 'heuristic' };
  } finally {
    clearTimeout(timer);
  }
}
