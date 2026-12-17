import type { WarehouseMaterialLite } from './warehouse-material-classify';

export type MatchableKnowledgeItem = {
  id: string;
  scope: 'park_resource' | 'internal_case' | 'external_reference' | 'cost_pricing';
  title: string;
  category?: string;
  tags?: string;
  content?: string;
};

export type AudienceProfileOption = {
  id: string;
  label: string;
  guidance: string;
};

export const AUDIENCE_PROFILES: AudienceProfileOption[] = [
  {
    id: 'kindergarten',
    label: '幼儿园/低龄',
    guidance: '手工极简安全、大肌肉感官体验、单环节≤30分钟、少走路、严禁锐器',
  },
  {
    id: 'primary_low',
    label: '小学低中年级',
    guidance: '手工简单易上手、故事化闯关任务卡、趣味观察与轻度农事体验',
  },
  {
    id: 'primary_high',
    label: '小学高年级/初中',
    guidance: '学科探究与动手实操结合、小组协作挑战与成果展示',
  },
  {
    id: 'high_school',
    label: '高中生/大学生',
    guidance: '强趣味性团建竞技、深度农耕生态课题、青春协作与拍照打卡',
  },
  {
    id: 'family',
    label: '亲子家庭',
    guidance: '亲子协作互动、出片打卡、节奏轻松、可带走实用伴手礼成果',
  },
  {
    id: 'corporate_relax',
    label: '休闲团建(无对抗)',
    guidance: '严禁游戏对抗、奔跑竞赛和尴尬破冰；以田园雅集、轻松手作、围炉茶歇/生态美食、漫步拍照打卡为主，节奏舒缓体面',
  },
  {
    id: 'corporate_team',
    label: '活力团建(游戏对抗)',
    guidance: '团队凝聚力与趣味分组对抗拓展、协作闯关挑战、农家美食与欢乐颁奖',
  },
  {
    id: 'corporate_party',
    label: '党建/工会主题',
    guidance: '突出红色文化/农耕劳模精神与仪式感，庄重得体、轻手作与生态用餐，避免低幼化游戏',
  },
  {
    id: 'elderly_leisure',
    label: '银发/康养休闲',
    guidance: '慢节奏少步行、平坦无障碍路线、赏花观光、非遗轻体验与养生农家菜，严禁剧烈运动与游戏对抗',
  },
];

export const PLAN_DIRECTION_OPTIONS: string[] = [
  '无游戏对抗/舒缓休闲',
  '简单易上手手工',
  '趣味团建/竞技互动',
  '围炉煮茶/雅集茶歇',
  '农耕劳动/采摘体验',
  '食育美食/田园烹饪',
  '自然科普/生态探究',
  '非遗传承/文化手作',
  '党建红培/工会主题',
  '萌宠互动/轻松休闲',
  '拍照出片/网红打卡',
  '全室内/不晒不淋雨',
  '可带走伴手礼',
  '高性价比/控成本',
];

/**
 * 批量解析用户输入或导入的自定义关键词（支持逗号、顿号、分号、斜杠、空格、换行）
 */
export function parseImportedKeywords(rawText: string): string[] {
  if (!rawText || typeof rawText !== 'string') return [];
  const parts = rawText
    .split(/[,，、;；/|\r\n\s]+/)
    .map((s) =>
      s
        .trim()
        .replace(/^[#\-*•"“”'‘’()（）【】]+|[#\-*•"“”'‘’()（）【】]+$/g, '')
        .trim()
    )
    .filter((s) => s.length >= 1)
    .map((s) => s.slice(0, 24));
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of parts) {
    const key = item.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(item);
      if (result.length >= 30) break;
    }
  }
  return result;
}

export function inferAudienceProfile(audience?: string, prompt?: string): string {
  const combined = `${audience || ''} ${prompt || ''}`;
  if (/幼儿园|小班|中班|大班|托班|学前班|幼小衔接|低龄/.test(combined)) {
    return 'kindergarten';
  }
  if (/一年级|二年级|三年级|四年级|小学低|小学中|小学生/.test(combined)) {
    return 'primary_low';
  }
  if (/五年级|六年级|小学高|初中|初一|初二|初三|中学生/.test(combined)) {
    return 'primary_high';
  }
  if (/高中|高一|高二|高三|大学|青年/.test(combined)) {
    return 'high_school';
  }
  if (/亲子|家庭/.test(combined)) {
    return 'family';
  }
  if (/银发|老年|老人|退休|康养|长者/.test(combined)) {
    return 'elderly_leisure';
  }
  if (/党建|工会|党员|支部|红培|党群/.test(combined)) {
    return 'corporate_party';
  }
  if (/公司|企业|单位|团建|机关|党政|职工|派出所/.test(combined)) {
    if (/不玩游戏|不要游戏|不要对抗|无对抗|不搞对抗|拒绝游戏|休闲|茶歇|雅集|女职工|轻团建/.test(combined)) {
      return 'corporate_relax';
    }
    if (/对抗|拓展|竞技|破冰|比拼|撕名牌|pk|竞赛/.test(combined)) {
      return 'corporate_team';
    }
    return 'corporate_relax';
  }
  return '';
}

export type DemandMatchInput = {
  prompt?: string;
  audience?: string;
  specialConstraints?: string;
  suggestedTitle?: string;
  customKeywords?: string[];
};

export type MatchedKnowledgeResult = {
  id: string;
  title: string;
  category: string;
  tags: string;
  score: number;
  matchedKeywords: string[];
  recommended: boolean;
};

export type MatchedMaterialResult = WarehouseMaterialLite & {
  score: number;
  matchedKeywords: string[];
  recommended: boolean;
};

export type ResourceMatchBundle = {
  internalCases: MatchedKnowledgeResult[];
  externalReferences: MatchedKnowledgeResult[];
  warehouseMaterials: MatchedMaterialResult[];
  recommendedInternalIds: string[];
  recommendedExternalIds: string[];
  recommendedMaterialNames: string[];
};

const STOP_WORDS = new Set([
  '可以',
  '一个',
  '我们',
  '他们',
  '你们',
  '咱们',
  '活动',
  '研学',
  '方案',
  '实践',
  '体验',
  '方面',
  '或者',
  '还有',
  '这里',
  '进行',
  '开展',
  '需要',
  '想要',
  '一些',
  '什么',
  '没有',
  '复制',
  '粘贴',
  '识别',
  '内容',
  '剩下',
  '直接',
  '更新',
  '功能',
  '现在',
  '还是',
  '有点',
  '就是',
  '然后',
  '这个',
  '那个',
  '怎么',
  '有没有',
  '适合',
  '有关',
  '正常',
  '一块',
  '区域',
  '其他',
  '或者说',
  '目前',
  '倾向',
  '安排',
  '时间',
  '人员',
  '要求',
  '限制',
  '落地',
  '小朋友',
  '孩子',
  '学生',
]);

// 领域词典与关联扩展（用于语义相近匹配内部案例、外部参考和仓库材料）
const DOMAIN_EXPANSIONS: { trigger: RegExp; keywords: { term: string; weight: number }[] }[] = [
  {
    trigger: /拔萝卜|萝卜|蔬菜|小菜地|菜地|拔蔬菜|蔬菜采摘|摘菜|蔬菜认识|认识蔬菜/,
    keywords: [
      { term: '蔬菜', weight: 4 },
      { term: '萝卜', weight: 4 },
      { term: '采摘', weight: 4 },
      { term: '菜地', weight: 4 },
      { term: '农夫', weight: 3 },
      { term: '农场主', weight: 3 },
      { term: '农耕', weight: 2 },
      { term: '手套', weight: 4 },
      { term: '铲', weight: 3 },
      { term: '篮', weight: 3 },
      { term: '桶', weight: 2 },
      { term: '园艺', weight: 3 },
    ],
  },
  {
    trigger: /喂小动物|小动物|萌宠|投喂|小胡萝卜|羊|兔|鸭/,
    keywords: [
      { term: '小动物', weight: 4 },
      { term: '萌宠', weight: 4 },
      { term: '喂养', weight: 3 },
      { term: '投喂', weight: 3 },
      { term: '农场', weight: 2 },
    ],
  },
  {
    trigger: /稻田餐厅|稻田|水稻|插秧|割水稻|割稻|摸鱼/,
    keywords: [
      { term: '稻田', weight: 4 },
      { term: '水稻', weight: 4 },
      { term: '农场主', weight: 3 },
      { term: '农耕', weight: 2 },
      { term: '镰刀', weight: 3 },
      { term: '草帽', weight: 2 },
    ],
  },
  {
    trigger: /小班|中班|大班|幼儿园|托班|低龄|亲子/,
    keywords: [
      { term: '幼儿园', weight: 3 },
      { term: '亲子', weight: 3 },
      { term: '儿童', weight: 3 },
      { term: '低龄', weight: 3 },
      { term: '小小', weight: 2 },
    ],
  },
  {
    trigger: /食育|加工|烘焙|包饺子|磨豆浆|豆腐|月饼|寿司|美食|做饭|灶/,
    keywords: [
      { term: '食育', weight: 4 },
      { term: '厨具', weight: 3 },
      { term: '围裙', weight: 3 },
      { term: '豆浆', weight: 3 },
      { term: '豆腐', weight: 3 },
      { term: '烘焙', weight: 3 },
      { term: '模具', weight: 2 },
    ],
  },
  {
    trigger: /手工|手作|非遗|扎染|拓印|陶艺|青瓷|纸鸢|风筝|香包|干花|相框/,
    keywords: [
      { term: '手工', weight: 4 },
      { term: '手作', weight: 4 },
      { term: '非遗', weight: 3 },
      { term: '拓印', weight: 3 },
      { term: '扎染', weight: 3 },
      { term: '陶艺', weight: 3 },
      { term: '干花', weight: 3 },
      { term: '相框', weight: 3 },
    ],
  },
  {
    trigger: /团建|拓展|企业|公司|单位|党政|工会|派出所/,
    keywords: [
      { term: '团建', weight: 5 },
      { term: '拓展', weight: 4 },
      { term: '团队', weight: 3 },
      { term: '竞赛', weight: 2 },
    ],
  },
  {
    trigger: /露营|烧烤|天幕|篝火|甘蔗/,
    keywords: [
      { term: '露营', weight: 4 },
      { term: '烧烤', weight: 4 },
      { term: '天幕', weight: 3 },
      { term: '甘蔗', weight: 4 },
    ],
  },
  {
    trigger: /手套|戴手套|戴上手套/,
    keywords: [{ term: '手套', weight: 6 }],
  },
];

function extractWeightedKeywords(input: DemandMatchInput): Map<string, number> {
  const weights = new Map<string, number>();
  const addTerm = (term: string, w: number) => {
    const clean = term.trim().toLowerCase();
    if (!clean || clean.length < 2 || STOP_WORDS.has(clean)) return;
    const prev = weights.get(clean) || 0;
    if (w > prev) weights.set(clean, w);
  };

  // 1. 优先从落地要求、自定义关键词、受众和原始需求中提取领域语义词
  const customKwText = (input.customKeywords || []).filter(Boolean).join(' ');
  const combined = `${customKwText} ${input.specialConstraints || ''} ${input.audience || ''} ${input.prompt || ''}`;
  for (const rule of DOMAIN_EXPANSIONS) {
    if (rule.trigger.test(combined)) {
      for (const kw of rule.keywords) {
        addTerm(kw.term, kw.weight);
      }
    }
  }

  for (const kw of input.customKeywords || []) {
    const cleanKw = kw.trim();
    if (cleanKw.length >= 2) {
      addTerm(cleanKw, 6);
    }
  }

  // 2. 提取具体词组（重点加权 customKeywords 与 specialConstraints）
  const scanSegment = (raw: string | undefined, baseWeight: number) => {
    if (!raw) return;
    const chunks = raw
      .split(/[\s,，。；;、：:！？?!()（）【】《》“”"'./\-—]+/)
      .map((c) => c.trim())
      .filter(Boolean);
    for (const chunk of chunks) {
      if (chunk.length >= 2 && chunk.length <= 6) {
        addTerm(chunk, baseWeight);
      }
      // 抽取 2 字核心词（过滤停用词）
      if (/^[\u4e00-\u9fa5]+$/.test(chunk) && chunk.length >= 4 && chunk.length <= 16) {
        for (let i = 0; i <= chunk.length - 2; i += 2) {
          addTerm(chunk.slice(i, i + 2), Math.max(1, baseWeight - 1));
        }
      }
    }
  };

  scanSegment(customKwText, 5);
  scanSegment(input.specialConstraints, 3);
  scanSegment(input.audience, 2);
  scanSegment(input.prompt, 1);

  return weights;
}

function scoreKnowledgeCandidate(
  item: MatchableKnowledgeItem,
  keywords: Map<string, number>
): { score: number; matchedKeywords: string[] } {
  if (keywords.size === 0) return { score: 0, matchedKeywords: [] };

  const titleLower = (item.title || '').toLowerCase();
  const tagsLower = `${item.category || ''} ${item.tags || ''}`.toLowerCase();
  const contentLower = (item.content || '').toLowerCase();

  let score = 0;
  const matched: string[] = [];

  for (const [term, w] of keywords.entries()) {
    let hit = false;
    if (titleLower.includes(term)) {
      score += w * 2.5;
      hit = true;
    }
    if (tagsLower.includes(term)) {
      score += w * 1.8;
      hit = true;
    }
    if (!hit && contentLower.includes(term)) {
      score += w * 0.7;
      hit = true;
    }
    if (hit && matched.length < 5) {
      matched.push(term);
    }
  }

  return { score: Math.round(score * 10) / 10, matchedKeywords: matched };
}

function scoreMaterialCandidate(
  item: WarehouseMaterialLite,
  keywords: Map<string, number>
): { score: number; matchedKeywords: string[] } {
  if (keywords.size === 0) return { score: 0, matchedKeywords: [] };

  const nameLower = (item.name || '').toLowerCase();
  const metaLower = `${item.zone || ''} ${item.category || ''}`.toLowerCase();

  let score = 0;
  const matched: string[] = [];

  for (const [term, w] of keywords.entries()) {
    let hit = false;
    if (nameLower.includes(term)) {
      score += w * 2.5;
      hit = true;
    } else if (metaLower.includes(term)) {
      score += w * 1.2;
      hit = true;
    }
    if (hit && matched.length < 4) {
      matched.push(term);
    }
  }

  return { score: Math.round(score * 10) / 10, matchedKeywords: matched };
}

/**
 * 根据需求与已识别落地要求，自动匹配相近的内部案例、外部灵感和仓库材料
 */
export function matchResourcesForDemand(
  demand: DemandMatchInput,
  knowledgeItems: MatchableKnowledgeItem[],
  warehouseMaterials: WarehouseMaterialLite[]
): ResourceMatchBundle {
  const keywords = extractWeightedKeywords(demand);

  const internalRaw = knowledgeItems
    .filter((item) => item.scope === 'internal_case')
    .map((item) => {
      const { score, matchedKeywords } = scoreKnowledgeCandidate(item, keywords);
      return {
        id: item.id,
        title: item.title,
        category: item.category || '',
        tags: item.tags || '',
        score,
        matchedKeywords,
        recommended: false,
      };
    })
    .sort((a, b) => b.score - a.score);

  const recommendedInternalIds: string[] = [];
  for (const item of internalRaw) {
    if (item.score >= 5 && recommendedInternalIds.length < 3) {
      item.recommended = true;
      recommendedInternalIds.push(item.id);
    }
  }

  const externalRaw = knowledgeItems
    .filter((item) => item.scope === 'external_reference')
    .map((item) => {
      const { score, matchedKeywords } = scoreKnowledgeCandidate(item, keywords);
      return {
        id: item.id,
        title: item.title,
        category: item.category || '',
        tags: item.tags || '',
        score,
        matchedKeywords,
        recommended: false,
      };
    })
    .sort((a, b) => b.score - a.score);

  const recommendedExternalIds: string[] = [];
  for (const item of externalRaw) {
    if (item.score >= 6 && recommendedExternalIds.length < 2) {
      item.recommended = true;
      recommendedExternalIds.push(item.id);
    }
  }

  const materialRaw = warehouseMaterials
    .map((item) => {
      const { score, matchedKeywords } = scoreMaterialCandidate(item, keywords);
      return {
        ...item,
        score,
        matchedKeywords,
        recommended: false,
      };
    })
    .sort((a, b) => b.score - a.score);

  const recommendedMaterialNames: string[] = [];
  for (const item of materialRaw) {
    if (item.score >= 6 && recommendedMaterialNames.length < 6) {
      item.recommended = true;
      recommendedMaterialNames.push(item.name);
    }
  }

  return {
    internalCases: internalRaw,
    externalReferences: externalRaw,
    warehouseMaterials: materialRaw,
    recommendedInternalIds,
    recommendedExternalIds,
    recommendedMaterialNames,
  };
}

/**
 * 提炼好听、正式、非原话复制的研学方案名称与核心环节名称
 */
export function synthesizeCleanStudyPlanTitle(demand: DemandMatchInput): {
  docTitle: string;
  coreTheme: string;
  mainStepName: string;
} {
  const audience = (demand.audience || '').trim();
  const suggested = (demand.suggestedTitle || '')
    .replace(/^关于开展[“"《]?/, '')
    .replace(/[”"》]?(?:研学实践活动)?(?:的)?实施方案$/, '')
    .replace(/[“”"《》]/g, '')
    .trim();

  if (suggested && suggested.length >= 4 && suggested.length <= 32) {
    const audienceTag =
      audience && !suggested.includes(audience) && audience.length <= 10 ? audience : '';
    return {
      docTitle: `关于开展“${suggested}”${audienceTag}研学实践活动的实施方案`,
      coreTheme: suggested,
      mainStepName: `核心田野实践：${suggested.slice(0, 18)}`,
    };
  }

  const combined = `${demand.specialConstraints || ''} ${demand.prompt || ''}`;

  const themeParts: string[] = [];
  let leadPrefix = '';

  if (/拔萝卜/.test(combined) && /蔬菜|小菜地|采摘/.test(combined)) {
    leadPrefix = /小班|幼儿园|低龄|亲子/.test(`${audience} ${combined}`) ? '小小菜农·' : '田园农夫·';
    themeParts.push('田间拔萝卜与蔬菜采摘');
  } else if (/拔萝卜/.test(combined)) {
    leadPrefix = '童趣农耕·';
    themeParts.push('田间拔萝卜体验');
  } else if (/蔬菜采摘|拔蔬菜|小菜地|蔬菜认识|认识蔬菜|蔬菜/.test(combined)) {
    leadPrefix = /小班|幼儿园|低龄|亲子/.test(`${audience} ${combined}`) ? '小小菜农·' : '江南农耕·';
    themeParts.push('小菜地蔬菜认知与采摘');
  } else if (/割水稻|插秧|水稻|稻田/.test(combined)) {
    leadPrefix = '稻田小农夫·';
    themeParts.push('水稻农耕文化实践');
  } else if (/团建|拓展/.test(combined)) {
    leadPrefix = '江南农耕·';
    themeParts.push('生态团建与团队协作拓展');
  } else if (/陶艺|青瓷|扎染|拓印|非遗|手工|手作/.test(combined)) {
    leadPrefix = '匠心江南·';
    themeParts.push('农耕非遗手作研学');
  }

  if (/喂小动物|萌宠|投喂/.test(combined) && !themeParts.some((p) => p.includes('萌宠'))) {
    themeParts.push('萌宠互动');
  } else if (/食育|磨豆浆|豆腐|烘焙|包饺子/.test(combined) && themeParts.length < 2) {
    themeParts.push('自然食育');
  } else if (/手工|手作/.test(combined) && themeParts.length < 2 && !themeParts[0]?.includes('手作')) {
    themeParts.push('自然手作');
  }

  const coreTheme =
    themeParts.length > 0
      ? `${leadPrefix}${themeParts.slice(0, 2).join('与')}`
      : '江南农耕文化与自然探索';

  const audienceTag =
    audience && !coreTheme.includes(audience) && audience.length <= 10 ? audience : '';

  return {
    docTitle: `关于开展“${coreTheme}”${audienceTag}研学实践活动的实施方案`,
    coreTheme,
    mainStepName: `核心田野实践：${coreTheme.replace(/^[^·]+·/, '')}`,
  };
}
