import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function resolveTsTarget(specifier, parentURL) {
  if (specifier.startsWith('@/')) {
    return pathToFileURL(path.join(rootDir, specifier.slice(2) + '.ts')).href;
  }
  if ((specifier.startsWith('./') || specifier.startsWith('../')) && parentURL?.endsWith('.ts')) {
    const base = path.dirname(fileURLToPath(parentURL));
    const candidates = [
      path.resolve(base, specifier + '.ts'),
      path.resolve(base, specifier, 'route.ts'),
      path.resolve(base, specifier, 'index.ts'),
    ];
    for (const candidate of candidates) {
      try {
        readFileSync(candidate);
        return pathToFileURL(candidate).href;
      } catch {
        // continue
      }
    }
  }
  return null;
}

let mockDb;
const mockEnv = {
  GOOGLE_CLIENT_ID: 'test.apps.googleusercontent.com',
};

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'cloudflare:workers' || specifier === '@/db') {
      return {
        shortCircuit: true,
        url: `virtual:${specifier}`,
      };
    }
    const mapped = resolveTsTarget(specifier, context.parentURL);
    if (mapped) {
      return { shortCircuit: true, url: mapped };
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url === 'virtual:cloudflare:workers') {
      return {
        shortCircuit: true,
        format: 'module',
        source: 'export const env = globalThis.__TEST_ENV__;',
      };
    }
    if (url === 'virtual:@/db') {
      return {
        shortCircuit: true,
        format: 'module',
        source: 'export function getDb() { return globalThis.__TEST_DB__; }',
      };
    }
    return next(url, context);
  },
});

const sqlite = new DatabaseSync(':memory:');
for (const file of readdirSync(path.join(rootDir, 'drizzle')).filter((f) => f.endsWith('.sql'))) {
  sqlite.exec(readFileSync(path.join(rootDir, 'drizzle', file), 'utf8'));
}

// 模拟线上旧版表结构：drizzle 迁移已先建了没有 owner_email 的 knowledge_entries / ai_generated_plans，这里验证字段回填迁移与增量列兼容
sqlite.exec(`
  DROP TABLE IF EXISTS knowledge_entries;
  DROP TABLE IF EXISTS ai_generated_plans;
  CREATE TABLE knowledge_entries (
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
  );
  CREATE TABLE ai_generated_plans (
    id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    demand_json TEXT NOT NULL,
    plan_json TEXT NOT NULL,
    generation_mode TEXT NOT NULL DEFAULT 'smart_engine',
    used_knowledge_ids TEXT NOT NULL DEFAULT '[]',
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS site_settings (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL,
    updated_by TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  );
`);

const nowIso = new Date().toISOString();
sqlite
  .prepare(
    `INSERT INTO knowledge_entries
     (id, scope, title, category, tags, capacity, duration_hint, season_hint, content, source_name, images_json, is_active, created_by, created_at, updated_at)
     VALUES (?, 'park_resource', ?, '园区实景场地', '农耕,水稻', '60人', '60分钟', '全年', '主账号存量园区田块资料', '历史档案', '[]', 1, 'system-seed', ?, ?)`
  )
  .run('legacy-k1', '存量主账号园区资源', nowIso, nowIso);

sqlite
  .prepare(
    `INSERT INTO ai_generated_plans
     (id, title, demand_json, plan_json, generation_mode, used_knowledge_ids, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'smart_engine', '[]', '', ?, ?)`
  )
  .run(
    'legacy-p1',
    '存量主账号历史方案',
    JSON.stringify({ prompt: '春季农耕' }),
    JSON.stringify({ id: 'legacy-p1', docTitle: '存量主账号历史方案' }),
    nowIso,
    nowIso
  );

sqlite
  .prepare(
    `INSERT INTO site_settings (key, value, updated_by, updated_at)
     VALUES ('park_map_data', ?, 'y914426@gmail.com', ?)`
  )
  .run(
    JSON.stringify({
      mapName: '主账号存量园区地图',
      imageDataUrl: 'data:image/png;base64,AAAA',
      overallLayoutSummary: '存量主账号园区总览',
      walkingRoutes: ['北门 -> 稻田'],
      zones: [
        {
          title: '存量主账号园区资源',
          category: '园区实景场地',
          indoorOutdoor: '户外',
          capacity: '60人',
          durationHint: '60分钟',
          seasonHint: '全年',
          adjacentZones: '',
          tags: '',
          content: '测试分区',
          x: 20,
          y: 30,
        },
      ],
      roadEdges: [],
    }),
    nowIso
  );

sqlite
  .prepare(
    `INSERT INTO site_settings (key, value, updated_by, updated_at)
     VALUES ('park_route_templates', ?, 'y914426@gmail.com', ?)`
  )
  .run(
    JSON.stringify([
      {
        id: 'legacy-tpl-1',
        name: '主账号存量路线模板',
        description: '旧模板',
        routeStyle: 'polyline',
        markers: [{ stepIndex: 0, title: '北门', x: 10, y: 10 }],
        updatedAt: nowIso,
      },
    ]),
    nowIso
  );

function createStatement(sql, boundArgs = []) {
  const s = sqlite.prepare(sql);
  return {
    _sql: sql,
    _args: boundArgs,
    bind(...args) {
      return createStatement(sql, args);
    },
    async run() {
      return s.run(...boundArgs);
    },
    async first() {
      return s.get(...boundArgs) ?? null;
    },
    async all() {
      return { results: s.all(...boundArgs) };
    },
  };
}

mockDb = {
  prepare(sql) {
    return createStatement(sql);
  },
  async batch(statements) {
    sqlite.exec('BEGIN');
    try {
      const results = [];
      for (const stmt of statements) {
        results.push(await stmt.run());
      }
      sqlite.exec('COMMIT');
      return results;
    } catch (err) {
      sqlite.exec('ROLLBACK');
      throw err;
    }
  },
};

globalThis.__TEST_DB__ = mockDb;
globalThis.__TEST_ENV__ = mockEnv;

const { hashToken, randomToken } = await import('../lib/google-auth.ts');
const knowledgeRoute = await import('../app/api/ai-knowledge/route.ts');
const parkMapRoute = await import('../app/api/ai-knowledge/park-map/route.ts');
const routeTemplatesRoute = await import('../app/api/ai-knowledge/route-templates/route.ts');
const plannerRoute = await import('../app/api/ai-planner/route.ts');
const douyinRoute = await import('../app/api/ai-knowledge/import-douyin/route.ts');
const xhsRoute = await import('../app/api/ai-knowledge/import-xhs/route.ts');
const { retrieveKnowledgeContext } = await import('../lib/ai-planner.ts');

const ORIGIN = 'https://pricing.test';

async function createSessionCookie(userId, displayName, email) {
  const token = randomToken();
  const tokenHash = await hashToken(token);
  sqlite
    .prepare(
      'INSERT INTO google_sessions (token_hash, owner_id, display_name, email, expires_at) VALUES (?, ?, ?, ?, ?)'
    )
    .run(tokenHash, userId, displayName, email, Date.now() + 3600_000);
  return `__Host-pricing-session=${token}`;
}

function makeReq(pathName, { method = 'GET', cookie = '', body } = {}) {
  return new Request(`${ORIGIN}${pathName}`, {
    method,
    headers: {
      Origin: ORIGIN,
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

try {
  // 1. 未登录用户全部返回 401
  assert.equal((await knowledgeRoute.GET(makeReq('/api/ai-knowledge'))).status, 401);
  assert.equal(
    (
      await knowledgeRoute.POST(
        makeReq('/api/ai-knowledge', {
          method: 'POST',
          body: { scope: 'park_resource', title: '未登录', content: '禁止' },
        })
      )
    ).status,
    401
  );
  assert.equal((await parkMapRoute.GET(makeReq('/api/ai-knowledge/park-map'))).status, 401);
  assert.equal(
    (
      await parkMapRoute.POST(
        makeReq('/api/ai-knowledge/park-map', { method: 'POST', body: { action: 'save' } })
      )
    ).status,
    401
  );
  assert.equal(
    (await routeTemplatesRoute.GET(makeReq('/api/ai-knowledge/route-templates'))).status,
    401
  );
  assert.equal((await plannerRoute.GET(makeReq('/api/ai-planner'))).status, 401);
  assert.equal(
    (
      await plannerRoute.POST(
        makeReq('/api/ai-planner', { method: 'POST', body: { prompt: '春季农耕' } })
      )
    ).status,
    401
  );
  assert.equal(
    (
      await douyinRoute.POST(
        makeReq('/api/ai-knowledge/import-douyin', { method: 'POST', body: { input: 'https://v.douyin.com/abc' } })
      )
    ).status,
    401
  );
  assert.equal(
    (
      await xhsRoute.POST(
        makeReq('/api/ai-knowledge/import-xhs', { method: 'POST', body: { input: 'https://www.xiaohongshu.com/explore/123' } })
      )
    ).status,
    401
  );

  // 2. 创建两个账号会话：主账号 y914426@gmail.com 与普通成员 other@example.com
  const ownerCookie = await createSessionCookie('google:owner-1', '主账号', 'Y914426@gmail.com');
  const otherCookie = await createSessionCookie('google:other-2', '同事乙', 'other@example.com');

  // 3. 存量数据仅主账号可见，其他账号看不到
  const ownerKnowledge = await (
    await knowledgeRoute.GET(makeReq('/api/ai-knowledge', { cookie: ownerCookie }))
  ).json();
  assert.equal(ownerKnowledge.items.length, 1);
  assert.equal(ownerKnowledge.items[0].id, 'legacy-k1');

  const otherKnowledge = await (
    await knowledgeRoute.GET(makeReq('/api/ai-knowledge', { cookie: otherCookie }))
  ).json();
  assert.equal(otherKnowledge.items.length, 0);

  const ownerMap = await (
    await parkMapRoute.GET(makeReq('/api/ai-knowledge/park-map', { cookie: ownerCookie }))
  ).json();
  assert.equal(ownerMap.parkMap?.mapName, '主账号存量园区地图');

  const otherMap = await (
    await parkMapRoute.GET(makeReq('/api/ai-knowledge/park-map', { cookie: otherCookie }))
  ).json();
  assert.equal(otherMap.parkMap, null);

  const ownerTpls = await (
    await routeTemplatesRoute.GET(
      makeReq('/api/ai-knowledge/route-templates', { cookie: ownerCookie })
    )
  ).json();
  assert.equal(ownerTpls.templates.length, 1);
  assert.equal(ownerTpls.templates[0].name, '主账号存量路线模板');

  const otherTpls = await (
    await routeTemplatesRoute.GET(
      makeReq('/api/ai-knowledge/route-templates', { cookie: otherCookie })
    )
  ).json();
  assert.equal(otherTpls.templates.length, 0);

  const ownerPlans = await (
    await plannerRoute.GET(makeReq('/api/ai-planner', { cookie: ownerCookie }))
  ).json();
  assert.equal(ownerPlans.plans.length, 1);
  assert.equal(ownerPlans.plans[0].id, 'legacy-p1');

  const otherPlans = await (
    await plannerRoute.GET(makeReq('/api/ai-planner', { cookie: otherCookie }))
  ).json();
  assert.equal(otherPlans.plans.length, 0);

  // 4. 同事乙新增并保存自己的内容，只保存在同事乙账号中，不影响主账号
  const createOtherK = await knowledgeRoute.POST(
    makeReq('/api/ai-knowledge', {
      method: 'POST',
      cookie: otherCookie,
      body: {
        scope: 'park_resource',
        title: '同事乙私有茶室',
        content: '仅同事乙账号可见的茶室点位',
      },
    })
  );
  assert.equal(createOtherK.status, 200);
  const { id: otherKId } = await createOtherK.json();

  const saveOtherMap = await parkMapRoute.POST(
    makeReq('/api/ai-knowledge/park-map', {
      method: 'POST',
      cookie: otherCookie,
      body: {
        action: 'save',
        mapName: '同事乙专属地图',
        imageDataUrl: 'data:image/png;base64,BBBB',
        zones: [{ title: '同事乙私有茶室', indoorOutdoor: '室内', x: 50, y: 50 }],
      },
    })
  );
  assert.equal(saveOtherMap.status, 200);

  const saveOtherTpl = await routeTemplatesRoute.POST(
    makeReq('/api/ai-knowledge/route-templates', {
      method: 'POST',
      cookie: otherCookie,
      body: {
        name: '同事乙路线模板',
        markers: [{ stepIndex: 0, title: '同事乙私有茶室', x: 50, y: 50 }],
      },
    })
  );
  assert.equal(saveOtherTpl.status, 200);

  const saveOtherKeywords = await plannerRoute.POST(
    makeReq('/api/ai-planner', {
      method: 'POST',
      cookie: otherCookie,
      body: { action: 'save_custom_keywords', keywords: ['同事乙专属词', '围炉'] },
    })
  );
  assert.equal(saveOtherKeywords.status, 200);

  const createOtherPlan = await plannerRoute.POST(
    makeReq('/api/ai-planner', {
      method: 'POST',
      cookie: otherCookie,
      body: { prompt: '同事乙茶室半日体验', peopleCount: 25, durationHours: 3.5 },
    })
  );
  assert.equal(createOtherPlan.status, 200);
  const otherPlanBody = await createOtherPlan.json();
  assert.equal(otherPlanBody.saved, true);
  const otherPlanId = otherPlanBody.plan.id;

  // 校验检索上下文隔离：同事乙不会检索到主账号的知识/地图，主账号也不会检索到同事乙的知识/地图
  const ownerCtx = await retrieveKnowledgeContext(
    mockDb,
    {
      prompt: '茶室',
      audience: '成人',
      peopleCount: 20,
      durationHours: 3.5,
      startTime: '09:00',
      seasonOrDate: '春季',
      specialConstraints: '',
      useExternalReference: true,
    },
    { email: 'y914426@gmail.com', userId: 'google:owner-1' }
  );
  assert.equal(
    ownerCtx.parkResources.some((x) => x.title === '同事乙私有茶室'),
    false
  );
  assert.equal(ownerCtx.parkMapSummary?.mapName, '主账号存量园区地图');

  const otherCtx = await retrieveKnowledgeContext(
    mockDb,
    {
      prompt: '水稻',
      audience: '亲子',
      peopleCount: 20,
      durationHours: 3.5,
      startTime: '09:00',
      seasonOrDate: '春季',
      specialConstraints: '',
      useExternalReference: true,
    },
    { email: 'other@example.com', userId: 'google:other-2' }
  );
  assert.equal(
    otherCtx.parkResources.some((x) => x.title === '存量主账号园区资源'),
    false
  );
  assert.equal(otherCtx.parkMapSummary?.mapName, '同事乙专属地图');

  // 5. 跨账号越权操作均被拒绝或不影响对方数据
  assert.equal(
    (
      await knowledgeRoute.PATCH(
        makeReq('/api/ai-knowledge', {
          method: 'PATCH',
          cookie: otherCookie,
          body: { id: 'legacy-k1', title: '篡改主账号' },
        })
      )
    ).status,
    404
  );
  assert.equal(
    (
      await knowledgeRoute.DELETE(
        makeReq(`/api/ai-knowledge?id=${encodeURIComponent(otherKId)}`, {
          method: 'DELETE',
          cookie: ownerCookie,
        })
      )
    ).status,
    404
  );

  // PATCH 传入他人方案 ID 时不覆盖他人记录，而是为当前账号新建副本
  const crossPatch = await plannerRoute.PATCH(
    makeReq('/api/ai-planner', {
      method: 'PATCH',
      cookie: ownerCookie,
      body: {
        id: otherPlanId,
        plan: { docTitle: '主账号新副本', meta: {}, sections: [], schedule: [], materials: [], backupPlan: [], staffExecutionNotes: [], knowledgeSources: [], createdAt: nowIso },
      },
    })
  );
  assert.equal(crossPatch.status, 200);
  const crossPatchJson = await crossPatch.json();
  assert.notEqual(crossPatchJson.id, otherPlanId);

  // DELETE 他人方案不会删除对方记录
  await plannerRoute.DELETE(
    makeReq(`/api/ai-planner?id=${encodeURIComponent(otherPlanId)}`, {
      method: 'DELETE',
      cookie: ownerCookie,
    })
  );
  const otherPlansAfter = await (
    await plannerRoute.GET(makeReq('/api/ai-planner', { cookie: otherCookie }))
  ).json();
  assert.equal(otherPlansAfter.plans.some((p) => p.id === otherPlanId), true);

  // 主账号自定义关键词应仍为 null（未被同事乙覆盖）
  const ownerPlansAfter = await (
    await plannerRoute.GET(makeReq('/api/ai-planner', { cookie: ownerCookie }))
  ).json();
  assert.equal(ownerPlansAfter.customKeywords, null);
  assert.deepEqual(otherPlansAfter.customKeywords, ['同事乙专属词', '围炉']);

  console.log(
    'Passed: ai-planner forced login (401), legacy owner attribution (y914426@gmail.com), and strict per-account isolation across knowledge/maps/templates/keywords/plans.'
  );
} finally {
  sqlite.close();
}
