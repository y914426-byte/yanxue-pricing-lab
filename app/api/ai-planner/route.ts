import { env } from 'cloudflare:workers';
import { getDb } from '@/db';
import { authReply, getGoogleUser, sameOrigin } from '@/lib/google-auth';
import { checkCalendarUserRole } from '@/lib/calendar-auth';
import { isAdminGoogleUser } from '@/lib/admin-auth';
import {
  ensureKnowledgeSchema,
  extractDemandFieldsWithAI,
  generateLandingStudyPlan,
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

async function getUserEditPermission(db: D1Database, request: Request) {
  const user = await getGoogleUser(request, () => db);
  if (!user) return { user: null, canEdit: false };
  if (isAdminGoogleUser(user)) return { user, canEdit: true };
  const role = await checkCalendarUserRole(db, user.email);
  return { user, canEdit: role.canEdit || role.isAdmin };
}

export async function GET(request: Request) {
  try {
    const db = getDb();
    await ensureKnowledgeSchema(db);
    const { user, canEdit } = await getUserEditPermission(db, request);

    const envObj = env as unknown as Record<string, unknown>;
    const hasOpenAI =
      typeof envObj.OPENAI_API_KEY === 'string' && envObj.OPENAI_API_KEY.trim().length > 0;

    let plans: {
      id: string;
      title: string;
      demand: PlannerDemandInput | null;
      plan: OfficialStudyPlan | null;
      generationMode: string;
      createdBy: string;
      createdAt: string;
      updatedAt: string;
    }[] = [];

    if (user) {
      const res = await db
        .prepare('SELECT * FROM ai_generated_plans ORDER BY updated_at DESC, created_at DESC LIMIT 50')
        .all<DbPlanRow>();
      plans = (res.results || []).map((r) => {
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
      canEdit,
      plans,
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

    const db = getDb();
    await ensureKnowledgeSchema(db);
    const { user, canEdit } = await getUserEditPermission(db, request);

    // 动作1：将已生成的方案一键沉淀到内部案例库
    if (body.action === 'save_to_knowledge') {
      if (!user || !canEdit) {
        return authReply({ error: '请先使用管理员或编辑人员账号登录后再沉淀内部案例' }, 403);
      }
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
           (id, scope, title, category, tags, capacity, duration_hint, season_hint, content, source_name, is_active, created_by, created_at, updated_at)
           VALUES (?, 'internal_case', ?, 'AI沉淀案例', 'AI沉淀,可落地线路', ?, ?, ?, ?, 'AI 策划方案沉淀', 1, ?, ?, ?)`
        )
        .bind(
          id,
          plan.docTitle.slice(0, 120),
          `${plan.meta?.peopleCount || 40} 人`,
          plan.meta?.totalDuration || '',
          plan.meta?.seasonOrDate || '',
          summaryText.slice(0, 18000),
          user.email,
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
    const { plan, usedKnowledgeIds } = await generateLandingStudyPlan(db, demand, {
      apiKey: typeof envObj.OPENAI_API_KEY === 'string' ? envObj.OPENAI_API_KEY : undefined,
      model: typeof envObj.AI_ANALYSIS_MODEL === 'string' ? envObj.AI_ANALYSIS_MODEL : undefined,
      baseUrl: typeof envObj.OPENAI_API_BASE === 'string' ? envObj.OPENAI_API_BASE : undefined,
    });

    const planId = crypto.randomUUID();
    plan.id = planId;
    const now = new Date().toISOString();
    let saved = false;

    if (user && canEdit) {
      await db
        .prepare(
          `INSERT INTO ai_generated_plans
           (id, title, demand_json, plan_json, generation_mode, used_knowledge_ids, created_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          planId,
          plan.docTitle.slice(0, 120),
          JSON.stringify(demand),
          JSON.stringify(plan),
          plan.generationMode || 'smart_engine',
          JSON.stringify(usedKnowledgeIds),
          user.email,
          now,
          now
        )
        .run();
      saved = true;
    }

    return authReply({
      ok: true,
      saved,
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
    const db = getDb();
    await ensureKnowledgeSchema(db);
    const { user, canEdit } = await getUserEditPermission(db, request);
    if (!user || !canEdit) {
      return authReply({ error: '请先使用管理员或授权编辑者账号登录后再保存路线' }, 403);
    }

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
        .prepare('SELECT * FROM ai_generated_plans WHERE id = ? LIMIT 1')
        .bind(rawId)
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
             WHERE id = ?`
          )
          .bind(
            (updatedPlan.docTitle || existing.title).slice(0, 120),
            JSON.stringify(updatedPlan),
            now,
            rawId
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

    const newId = rawId || crypto.randomUUID();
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
         (id, title, demand_json, plan_json, generation_mode, used_knowledge_ids, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, '[]', ?, ?, ?)`
      )
      .bind(
        newId,
        savedPlan.docTitle.slice(0, 120),
        demandJson,
        JSON.stringify(savedPlan),
        savedPlan.generationMode || 'smart_engine',
        user.email,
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
    const db = getDb();
    const { user, canEdit } = await getUserEditPermission(db, request);
    if (!user || !canEdit) {
      return authReply({ error: '仅管理员或授权编辑者可删除历史方案' }, 403);
    }

    const url = new URL(request.url);
    const id = (url.searchParams.get('id') || '').trim();
    if (!id) return authReply({ error: '缺少方案 ID' }, 400);

    await db.prepare('DELETE FROM ai_generated_plans WHERE id = ?').bind(id).run();
    return authReply({ ok: true });
  } catch (err) {
    return authReply(
      { error: err instanceof Error ? err.message : '删除历史方案失败' },
      500
    );
  }
}
