import { env } from 'cloudflare:workers';
import { getDb } from '@/db';
import { authReply, getGoogleUser, sameOrigin } from '@/lib/google-auth';
import { ensureAdminSchema } from '@/lib/admin-auth';
import {
  customKeywordsSettingKey,
  ensureKnowledgeSchema,
  extractDemandFieldsWithAI,
  generateLandingStudyPlan,
  normalizeOwnerEmail,
  type PlannerDemandInput,
} from '@/lib/ai-planner';
import { extractDemandFieldsFromText } from '@/lib/demand-auto-extract';
import type { WarehouseMaterialLite } from '@/lib/warehouse-material-classify';
import type { OfficialStudyPlan } from '@/lib/official-doc-export';

export const dynamic = 'force-dynamic';

type DbPlanRow = {
  id: string;
  title: string;
  demand_json: string;
  plan_json: string;
  generation_mode: string;
  used_knowledge_ids: string;
  created_by: string;
  created_at: string;
  updated_at: string;
};

async function requireSignedInUser(request: Request) {
  const db = getDb();
  const user = await getGoogleUser(request, () => db);
  if (!user) return null;
  return { user, ownerEmail: normalizeOwnerEmail(user.email), db };
}

function sanitizeCustomKeywords(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const dedup = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, 24);
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (dedup.has(key)) continue;
    dedup.add(key);
    out.push(trimmed);
    if (out.length >= 50) break;
  }
  return out;
}

export async function GET(request: Request) {
  try {
    const auth = await requireSignedInUser(request);
    if (!auth) {
      return authReply({ error: '请先登录后再使用 AI 研学策划功能' }, 401);
    }

    const { db, ownerEmail } = auth;
    await ensureKnowledgeSchema(db);
    await ensureAdminSchema(db);

    const envObj = env as unknown as Record<string, unknown>;
    const hasOpenAI =
      typeof envObj.OPENAI_API_KEY === 'string' && envObj.OPENAI_API_KEY.trim().length > 0;

    const res = await db
      .prepare(
        'SELECT * FROM ai_generated_plans WHERE owner_email = ? ORDER BY updated_at DESC, created_at DESC LIMIT 50'
      )
      .bind(ownerEmail)
      .all<DbPlanRow>();

    const plans = (res.results || []).map((r) => {
      let demand: PlannerDemandInput | null = null;
      let plan: OfficialStudyPlan | null = null;
      try {
        demand = JSON.parse(r.demand_json) as PlannerDemandInput;
      } catch {}
      try {
        plan = JSON.parse(r.plan_json) as OfficialStudyPlan;
      } catch {}
      if (plan && !plan.id) {
        plan = { ...plan, id: r.id };
      }
      return {
        id: r.id,
        title: r.title,
        demand,
        plan,
        generationMode: r.generation_mode,
        createdBy: r.created_by,
        createdAt: r.created_at,
        updatedAt: r.updated_at || r.created_at,
      };
    });

    let customKeywords: string[] | null = null;
    try {
      const kwRow = await db
        .prepare('SELECT value FROM site_settings WHERE key = ? LIMIT 1')
        .bind(customKeywordsSettingKey(ownerEmail))
        .first<{ value: string }>();
      if (kwRow?.value) {
        customKeywords = sanitizeCustomKeywords(JSON.parse(kwRow.value));
      }
    } catch {
      customKeywords = null;
    }

    let warehouseMaterials: WarehouseMaterialLite[] = [];
    try {
      const matRes = await db
        .prepare(
          `SELECT name, zone, category, quantity, unit
           FROM learning_warehouse_materials
           WHERE quantity > 0
           ORDER BY zone ASC, category ASC, name ASC
           LIMIT 200`
        )
        .all<WarehouseMaterialLite>();
      warehouseMaterials = (matRes.results || []).map((m) => ({
        name: String(m.name || '').trim(),
        zone: String(m.zone || '').trim(),
        category: String(m.category || '').trim(),
        quantity: Number(m.quantity ?? 0),
        unit: String(m.unit || '件').trim(),
      }));
    } catch {
      warehouseMaterials = [];
    }

    return authReply({
      aiReady: hasOpenAI,
      canEdit: true,
      userEmail: ownerEmail,
      plans,
      customKeywords,
      warehouseMaterials,
    });
  } catch (err) {
    return authReply(
      { error: err instanceof Error ? err.message : '读取 AI 策划记录失败' },
      500
    );
  }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return authReply({ error: '请求来源无效' }, 403);
  try {
    const auth = await requireSignedInUser(request);
    if (!auth) {
      return authReply({ error: '请先登录后再使用 AI 研学策划功能' }, 401);
    }

    const { db, user, ownerEmail } = auth;
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return authReply({ error: '请求格式无效' }, 400);

    // 动作0：智能识别突发需求文本中的结构化字段（AI + 本地规则兜底）
    if (body.action === 'extract_demand') {
      const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
      if (!prompt) {
        return authReply({ ok: true, fields: {}, mode: 'heuristic' });
      }
      const envObj = env as unknown as Record<string, unknown>;
      const { fields, mode } = await extractDemandFieldsWithAI(prompt.slice(0, 2000), {
        apiKey: typeof envObj.OPENAI_API_KEY === 'string' ? envObj.OPENAI_API_KEY : undefined,
        model: typeof envObj.AI_ANALYSIS_MODEL === 'string' ? envObj.AI_ANALYSIS_MODEL : undefined,
        baseUrl: typeof envObj.OPENAI_API_BASE === 'string' ? envObj.OPENAI_API_BASE : undefined,
      });
      return authReply({ ok: true, fields, mode });
    }

    // 动作0.5：保存当前操作账号的自定义关键词库
    if (body.action === 'save_custom_keywords') {
      await ensureAdminSchema(db);
      const customKeywords = sanitizeCustomKeywords(body.keywords);
      const now = new Date().toISOString();
      await db
        .prepare(
          `INSERT INTO site_settings (key, value, updated_by, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET
             value = excluded.value,
             updated_by = excluded.updated_by,
             updated_at = excluded.updated_at`
        )
        .bind(customKeywordsSettingKey(ownerEmail), JSON.stringify(customKeywords), ownerEmail, now)
        .run();
      return authReply({ ok: true, customKeywords });
    }

    await ensureKnowledgeSchema(db);

    // 动作1：将已生成的方案一键沉淀到当前账号的内部案例库
    if (body.action === 'save_to_knowledge') {
      const plan = body.plan as OfficialStudyPlan | undefined;
      if (!plan || !plan.docTitle) {
        return authReply({ error: '缺少有效的方案数据' }, 400);
      }

      const summaryText = [
        `方案标题：${plan.docTitle}`,
        `对象与规模：${plan.meta?.audience || ''} · ${plan.meta?.peopleCount || 0}人 · ${plan.meta?.totalDuration || ''}`,
        `落地园区：${plan.meta?.parkLocation || ''}`,
        '时间轴安排：',
        ...(plan.schedule || []).map(
          (s) => `- ${s.timeRange}（${s.duration}）${s.activityName} @ ${s.location}：${s.goalAndContent}`
        ),
        '物资清单：',
        ...(plan.materials || []).map((m) => `- ${m.name} × ${m.qty}（${m.note}）`),
      ].join('\n');

      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      await db
        .prepare(
          `INSERT INTO knowledge_entries
           (id, owner_email, scope, title, category, tags, capacity, duration_hint, season_hint, content, source_name, is_active, created_by, created_at, updated_at)
           VALUES (?, ?, 'internal_case', ?, 'AI沉淀案例', 'AI沉淀,可落地线路', ?, ?, ?, ?, 'AI 策划方案沉淀', 1, ?, ?, ?)`
        )
        .bind(
          id,
          ownerEmail,
          plan.docTitle.slice(0, 120),
          `${plan.meta?.peopleCount || 40} 人`,
          plan.meta?.totalDuration || '',
          plan.meta?.seasonOrDate || '',
          summaryText.slice(0, 18000),
          ownerEmail,
          now,
          now
        )
        .run();

      return authReply({ ok: true, knowledgeId: id });
    }

    // 动作2：根据突发需求生成可落地的研学方案
    const strField = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
    const prompt = strField(body.prompt);
    if (!prompt) {
      return authReply({ error: '请描述您的研学主题或突发需求' }, 400);
    }

    const extracted = extractDemandFieldsFromText(prompt);
    const rawPeople = Number(body.peopleCount);
    const rawDuration = Number(body.durationHours);

    const demand: PlannerDemandInput = {
      prompt: prompt.slice(0, 2000),
      audience: (
        strField(body.audience) ||
        extracted.audience ||
        '小学中高年级 / 亲子家庭'
      ).slice(0, 80),
      peopleCount: Math.max(
        1,
        Math.min(2000, (Number.isFinite(rawPeople) && rawPeople > 0 ? rawPeople : extracted.peopleCount) || 40)
      ),
      durationHours: Math.max(
        1,
        Math.min(
          72,
          (Number.isFinite(rawDuration) && rawDuration > 0
            ? rawDuration
            : extracted.durationHours) || 3.5
        )
      ),
      startTime: (
        strField(body.startTime) ||
        extracted.startTime ||
        '09:00'
      ).slice(0, 10),
      seasonOrDate: (
        strField(body.seasonOrDate) ||
        extracted.seasonOrDate ||
        '近期'
      ).slice(0, 60),
      specialConstraints: (
        strField(body.specialConstraints) ||
        extracted.specialConstraints ||
        ''
      ).slice(0, 300),
      suggestedTitle: strField(body.suggestedTitle).slice(0, 50) || undefined,
      audienceProfile: strField(body.audienceProfile).slice(0, 40) || undefined,
      planDirections: Array.isArray(body.planDirections)
        ? body.planDirections
            .map((x) => (typeof x === 'string' ? x.trim() : ''))
            .filter(Boolean)
            .slice(0, 14)
        : undefined,
      customKeywords: Array.isArray(body.customKeywords)
        ? body.customKeywords
            .map((x) => (typeof x === 'string' ? x.trim().slice(0, 24) : ''))
            .filter(Boolean)
            .slice(0, 30)
        : undefined,
      useExternalReference: body.useExternalReference !== false,
      useWarehouseMaterials: body.useWarehouseMaterials !== false,
      selectedInternalCaseIds: Array.isArray(body.selectedInternalCaseIds)
        ? body.selectedInternalCaseIds
            .map((x) => (typeof x === 'string' ? x.trim() : ''))
            .filter(Boolean)
            .slice(0, 12)
        : undefined,
      selectedExternalRefIds: Array.isArray(body.selectedExternalRefIds)
        ? body.selectedExternalRefIds
            .map((x) => (typeof x === 'string' ? x.trim() : ''))
            .filter(Boolean)
            .slice(0, 10)
        : undefined,
      selectedWarehouseMaterials: Array.isArray(body.selectedWarehouseMaterials)
        ? body.selectedWarehouseMaterials
            .map((x) => (typeof x === 'string' ? x.trim() : ''))
            .filter(Boolean)
            .slice(0, 20)
        : [],
    };

    const envObj = env as unknown as Record<string, unknown>;
    const { plan, usedKnowledgeIds } = await generateLandingStudyPlan(
      db,
      demand,
      {
        apiKey: typeof envObj.OPENAI_API_KEY === 'string' ? envObj.OPENAI_API_KEY : undefined,
        model: typeof envObj.AI_ANALYSIS_MODEL === 'string' ? envObj.AI_ANALYSIS_MODEL : undefined,
        baseUrl: typeof envObj.OPENAI_API_BASE === 'string' ? envObj.OPENAI_API_BASE : undefined,
      },
      { email: ownerEmail, userId: user.userId }
    );

    const planId = crypto.randomUUID();
    plan.id = planId;
    const now = new Date().toISOString();

    await db
      .prepare(
        `INSERT INTO ai_generated_plans
         (id, owner_email, title, demand_json, plan_json, generation_mode, used_knowledge_ids, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        planId,
        ownerEmail,
        plan.docTitle.slice(0, 120),
        JSON.stringify(demand),
        JSON.stringify(plan),
        plan.generationMode || 'smart_engine',
        JSON.stringify(usedKnowledgeIds),
        ownerEmail,
        now,
        now
      )
      .run();

    return authReply({
      ok: true,
      saved: true,
      plan,
      demand,
    });
  } catch (err) {
    return authReply(
      { error: err instanceof Error ? err.message : 'AI 生成研学方案失败' },
      500
    );
  }
}

export async function PATCH(request: Request) {
  if (!sameOrigin(request)) return authReply({ error: '请求来源无效' }, 403);
  try {
    const auth = await requireSignedInUser(request);
    if (!auth) {
      return authReply({ error: '请先登录后再保存路线' }, 401);
    }

    const { db, ownerEmail } = auth;
    await ensureKnowledgeSchema(db);

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return authReply({ error: '请求格式无效' }, 400);

    const rawId = typeof body.id === 'string' ? body.id.trim() : '';
    const incomingPlan = body.plan as OfficialStudyPlan | undefined;
    const incomingMarkers = Array.isArray(body.mapRouteMarkers)
      ? body.mapRouteMarkers
      : incomingPlan?.mapRouteMarkers;
    const incomingStyle =
      body.mapRouteStyle === 'smooth' || body.mapRouteStyle === 'polyline'
        ? body.mapRouteStyle
        : incomingPlan?.mapRouteStyle;
    const incomingRainyMarkers = Array.isArray(body.rainyMapRouteMarkers)
      ? body.rainyMapRouteMarkers
      : incomingPlan?.rainyMapRouteMarkers;
    const incomingRainyStyle =
      body.rainyMapRouteStyle === 'smooth' || body.rainyMapRouteStyle === 'polyline'
        ? body.rainyMapRouteStyle
        : incomingPlan?.rainyMapRouteStyle;

    const now = new Date().toISOString();

    if (rawId) {
      const existing = await db
        .prepare('SELECT * FROM ai_generated_plans WHERE id = ? AND owner_email = ? LIMIT 1')
        .bind(rawId, ownerEmail)
        .first<DbPlanRow>();

      if (existing) {
        let mergedPlan: OfficialStudyPlan | null = null;
        try {
          mergedPlan = JSON.parse(existing.plan_json) as OfficialStudyPlan;
        } catch {
          mergedPlan = null;
        }
        const basePlan = incomingPlan && incomingPlan.docTitle ? incomingPlan : mergedPlan;
        if (!basePlan) {
          return authReply({ error: '原方案数据无效，无法保存' }, 400);
        }

        const updatedPlan: OfficialStudyPlan = {
          ...basePlan,
          id: rawId,
          ...(incomingMarkers ? { mapRouteMarkers: incomingMarkers } : {}),
          ...(incomingStyle ? { mapRouteStyle: incomingStyle } : {}),
          ...(incomingRainyMarkers ? { rainyMapRouteMarkers: incomingRainyMarkers } : {}),
          ...(incomingRainyStyle ? { rainyMapRouteStyle: incomingRainyStyle } : {}),
        };

        await db
          .prepare(
            `UPDATE ai_generated_plans
             SET title = ?, plan_json = ?, updated_at = ?
             WHERE id = ? AND owner_email = ?`
          )
          .bind(
            (updatedPlan.docTitle || existing.title).slice(0, 120),
            JSON.stringify(updatedPlan),
            now,
            rawId,
            ownerEmail
          )
          .run();

        return authReply({
          ok: true,
          id: rawId,
          updatedAt: now,
          plan: updatedPlan,
        });
      }
    }

    if (!incomingPlan || !incomingPlan.docTitle) {
      return authReply({ error: '缺少可保存的方案数据' }, 400);
    }

    const newId = crypto.randomUUID();
    const savedPlan: OfficialStudyPlan = {
      ...incomingPlan,
      id: newId,
      ...(incomingMarkers ? { mapRouteMarkers: incomingMarkers } : {}),
      ...(incomingStyle ? { mapRouteStyle: incomingStyle } : {}),
      ...(incomingRainyMarkers ? { rainyMapRouteMarkers: incomingRainyMarkers } : {}),
      ...(incomingRainyStyle ? { rainyMapRouteStyle: incomingRainyStyle } : {}),
    };

    const demandJson = body.demand ? JSON.stringify(body.demand) : '{}';
    await db
      .prepare(
        `INSERT INTO ai_generated_plans
         (id, owner_email, title, demand_json, plan_json, generation_mode, used_knowledge_ids, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, '[]', ?, ?, ?)`
      )
      .bind(
        newId,
        ownerEmail,
        savedPlan.docTitle.slice(0, 120),
        demandJson,
        JSON.stringify(savedPlan),
        savedPlan.generationMode || 'smart_engine',
        ownerEmail,
        now,
        now
      )
      .run();

    return authReply({
      ok: true,
      id: newId,
      updatedAt: now,
      plan: savedPlan,
    });
  } catch (err) {
    return authReply(
      { error: err instanceof Error ? err.message : '保存路线失败' },
      500
    );
  }
}

export async function DELETE(request: Request) {
  if (!sameOrigin(request)) return authReply({ error: '请求来源无效' }, 403);
  try {
    const auth = await requireSignedInUser(request);
    if (!auth) {
      return authReply({ error: '请先登录后再删除历史方案' }, 401);
    }

    const { db, ownerEmail } = auth;
    const url = new URL(request.url);
    const id = (url.searchParams.get('id') || '').trim();
    if (!id) return authReply({ error: '缺少方案 ID' }, 400);

    await db
      .prepare('DELETE FROM ai_generated_plans WHERE id = ? AND owner_email = ?')
      .bind(id, ownerEmail)
      .run();
    return authReply({ ok: true });
  } catch (err) {
    return authReply(
      { error: err instanceof Error ? err.message : '删除历史方案失败' },
      500
    );
  }
}
