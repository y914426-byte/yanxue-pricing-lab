import { env } from 'cloudflare:workers';
import { getDb } from '@/db';
import { authReply, getGoogleUser, sameOrigin } from '@/lib/google-auth';
import { checkCalendarUserRole } from '@/lib/calendar-auth';
import { isAdminGoogleUser } from '@/lib/admin-auth';
import { callOpenAIJson } from '@/lib/ai/openai';
import { DEFAULT_AI_ANALYSIS_MODEL, DEFAULT_OPENAI_API_BASE } from '@/lib/scheme-analyzer';
import {
  extractNoteFromXhsHtml,
  formatStructuredCourseContent,
  isBlockedOrGenericXhsTitle,
  isBlockedXhsUrl,
  parseXhsShareInput,
} from '@/lib/xhs-parser';

export const dynamic = 'force-dynamic';

const ALLOWED_HOST_SUFFIXES = ['xiaohongshu.com', 'xhslink.com'];

const XHS_COURSE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'title',
    'author',
    'summary',
    'activities',
    'visualDetails',
    'learningGoals',
    'tags',
    'rawCopy',
  ],
  properties: {
    title: { type: 'string' },
    author: { type: 'string' },
    summary: { type: 'string' },
    activities: { type: 'array', items: { type: 'string' } },
    visualDetails: { type: 'array', items: { type: 'string' } },
    learningGoals: { type: 'array', items: { type: 'string' } },
    tags: { type: 'array', items: { type: 'string' } },
    rawCopy: { type: 'string' },
  },
};

type StructuredCourseResult = {
  title: string;
  author: string;
  summary: string;
  activities: string[];
  visualDetails: string[];
  learningGoals: string[];
  tags: string[];
  rawCopy: string;
};

function isAllowedXhsHost(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_HOST_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`));
  } catch {
    return false;
  }
}

async function readUpTo1MB(res: Response): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return res.text();
  const decoder = new TextDecoder();
  let total = 0;
  let out = '';
  const limit = 1024 * 1024;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    total += chunk.value.byteLength;
    if (total > limit) {
      await reader.cancel();
      break;
    }
    out += decoder.decode(chunk.value, { stream: true });
  }
  return out + decoder.decode();
}

function getAiConfig(preferVision = false): { apiKey: string; baseUrl: string; model: string } {
  const envObj = env as unknown as Record<string, unknown>;
  const strEnv = (k: string) => (typeof envObj[k] === 'string' ? String(envObj[k]).trim() : '');

  if (preferVision && strEnv('VISION_API_KEY')) {
    return {
      apiKey: strEnv('VISION_API_KEY'),
      baseUrl: strEnv('VISION_API_BASE') || strEnv('OPENAI_API_BASE') || DEFAULT_OPENAI_API_BASE,
      model: strEnv('VISION_MODEL') || strEnv('AI_ANALYSIS_MODEL') || DEFAULT_AI_ANALYSIS_MODEL,
    };
  }

  const apiKey = strEnv('OPENAI_API_KEY');
  const baseUrl = strEnv('OPENAI_API_BASE') || DEFAULT_OPENAI_API_BASE;
  const model =
    (preferVision && strEnv('VISION_MODEL')) || strEnv('AI_ANALYSIS_MODEL') || DEFAULT_AI_ANALYSIS_MODEL;
  return { apiKey, baseUrl, model };
}

function sanitizeImages(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  let total = 0;
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed.startsWith('data:image/') || trimmed.length > 400_000) continue;
    if (total + trimmed.length > 1_800_000) break;
    out.push(trimmed);
    total += trimmed.length;
    if (out.length >= 6) break;
  }
  return out;
}

function sanitizeStructuredCourse(raw: unknown): StructuredCourseResult {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const toStrArray = (v: unknown, maxItems = 10) =>
    Array.isArray(v)
      ? v
          .map((item) => (typeof item === 'string' ? item.trim() : ''))
          .filter(Boolean)
          .slice(0, maxItems)
      : [];

  return {
    title: typeof r.title === 'string' ? r.title.trim().slice(0, 100) : '',
    author: typeof r.author === 'string' ? r.author.trim().slice(0, 40) : '',
    summary: typeof r.summary === 'string' ? r.summary.trim().slice(0, 400) : '',
    activities: toStrArray(r.activities, 12),
    visualDetails: toStrArray(r.visualDetails, 12),
    learningGoals: toStrArray(r.learningGoals, 10),
    tags: toStrArray(r.tags, 8),
    rawCopy: typeof r.rawCopy === 'string' ? r.rawCopy.trim().slice(0, 12000) : '',
  };
}

async function structureXhsContentWithAi(params: {
  rawText?: string;
  titleHint?: string;
  authorHint?: string;
  imageDataUrls?: string[];
}): Promise<StructuredCourseResult | null> {
  const imgs = (params.imageDataUrls || []).filter((u) => typeof u === 'string' && u.trim().length > 0);
  const isVision = imgs.length > 0;
  const { apiKey, baseUrl, model } = getAiConfig(isVision);
  if (!apiKey) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 35000);

  try {
    const systemPrompt = isVision
      ? `你是“研学活动课程与视觉细节提炼助手”。请结合小红书笔记文字和这组配图，完整提炼出可直接落地参考的研学课程信息。
要求：
1. title：提取真实笔记标题（不要输出“小红书”等泛称）。
2. author：提取作者/机构昵称（若可见）。
3. summary：用 1-2 句话概括该研学/亲子活动的核心主题与玩法亮点。
4. activities：按流程顺序提炼核心活动环节、动手内容或体验步骤。
5. visualDetails：重点观察配图，提炼文字里未写清的关键视觉信息——例如搭建方式（竹架/灶台/长桌/地垫）、使用道具与物料（甘蔗/陶锅/材料包/工具）、场地环境（林地/草坪/室内工坊/农田）、安全防护与成品效果。
6. learningGoals：提炼能力培养、知识科普或研学收获。
7. tags：提炼 3-6 个适合检索的关键词标签。
8. rawCopy：保留或还原完整清晰的笔记原文。
严格只输出符合 Schema 的 JSON。`
      : `你是“研学活动课程提炼助手”。请根据提供的小红书笔记正文，提炼其中的课程情况与活动流程。
要求：
1. title：若提供文本中已有标题请准确提取，否则结合参考标题提炼。
2. author：提取作者/机构名称（若能识别）。
3. summary：用 1-2 句话概括活动主题与核心玩法亮点。
4. activities：按顺序列出核心体验环节、课程流程或动手制作内容（严格基于原文，不要凭空编造）。
5. visualDetails：若正文未提供图片，返回空数组 []；若提及物料/搭建/成品细节可简述。
6. learningGoals：提炼能力培养、知识科普或教育收获要点。
7. tags：提炼 3-6 个研学关键词标签。
8. rawCopy：保留完整清晰的原文文案内容。
严格只输出符合 Schema 的 JSON。`;

    const userParts: string[] = [];
    if (params.titleHint) userParts.push(`参考标题：${params.titleHint}`);
    if (params.authorHint) userParts.push(`参考作者：${params.authorHint}`);
    if (params.rawText) userParts.push(`笔记原文：\n${params.rawText.slice(0, 12000)}`);
    if (isVision && userParts.length === 0) {
      userParts.push('请完整识别图片中的小红书笔记标题、文案、道具搭建细节与课程环节。');
    }

    const res = await callOpenAIJson({
      apiKey,
      baseUrl,
      model,
      systemPrompt,
      userText: userParts.join('\n\n'),
      imageDataUrls: isVision ? imgs.slice(0, 4) : undefined,
      responseSchema: XHS_COURSE_SCHEMA,
      responseName: 'xhs_course_extract',
      maxOutputTokens: 2500,
      signal: controller.signal,
    });

    return sanitizeStructuredCourse(res);
  } finally {
    clearTimeout(timer);
  }
}

export async function POST(request: Request) {
  if (!sameOrigin(request)) return authReply({ error: '请求来源无效' }, 403);

  try {
    const db = getDb();
    const user = await getGoogleUser(request, () => db);
    if (!user) {
      return authReply({ error: '请先使用管理员或编辑人员 Google 账号登录后再导入小红书内容' }, 403);
    }

    let canEdit = isAdminGoogleUser(user);
    if (!canEdit) {
      const role = await checkCalendarUserRole(db, user.email);
      canEdit = role.canEdit || role.isAdmin;
    }
    if (!canEdit) {
      return authReply({ error: '当前账号无编辑知识库权限' }, 403);
    }

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) {
      return authReply({ error: '请求格式无效' }, 400);
    }

    const action = typeof body.action === 'string' ? body.action : 'parse_url';

    // 分支 0：来自浏览器剪藏插件或前端多图上传的「图文联合学习」
    if (action === 'analyze_clip') {
      const rawText = typeof body.rawText === 'string' ? body.rawText.trim() : '';
      const titleHint = typeof body.title === 'string' ? body.title.trim() : '';
      const authorHint = typeof body.author === 'string' ? body.author.trim() : '';
      const sourceUrl = typeof body.sourceUrl === 'string' ? body.sourceUrl.trim() : '';
      const images = sanitizeImages(body.images);

      if (!rawText && images.length === 0) {
        return authReply({ error: '未收到小红书笔记正文或配图' }, 400);
      }

      let aiResult: StructuredCourseResult | null = null;
      let visionUsed = false;

      if (images.length > 0) {
        try {
          aiResult = await structureXhsContentWithAi({
            rawText,
            titleHint: isBlockedOrGenericXhsTitle(titleHint) ? '' : titleHint,
            authorHint,
            imageDataUrls: images,
          });
          visionUsed = Boolean(aiResult);
        } catch {
          visionUsed = false;
        }
      }

      if (!aiResult && rawText) {
        try {
          aiResult = await structureXhsContentWithAi({
            rawText,
            titleHint: isBlockedOrGenericXhsTitle(titleHint) ? '' : titleHint,
            authorHint,
          });
        } catch {
          aiResult = null;
        }
      }

      const finalTitle =
        (aiResult && !isBlockedOrGenericXhsTitle(aiResult.title) ? aiResult.title : '') ||
        (!isBlockedOrGenericXhsTitle(titleHint) ? titleHint : '') ||
        '小红书研学图文笔记';
      const finalAuthor = (aiResult?.author || authorHint).trim();
      const content = formatStructuredCourseContent({
        author: finalAuthor,
        summary: aiResult?.summary,
        activities: aiResult?.activities,
        visualDetails: aiResult?.visualDetails,
        learningGoals: aiResult?.learningGoals,
        rawCopy: aiResult?.rawCopy || rawText,
        sourceUrl,
      });
      const tags = Array.from(
        new Set(['小红书', '外部灵感', ...(aiResult?.tags || [])])
      ).join(',');

      let notice = '已导入笔记正文与配图，请核对后存入「外部学习库」。';
      if (visionUsed) {
        notice = `已完成「图文联合 AI 提炼」：已解析 ${images.length} 张配图中的场地/道具/搭建细节与课程环节，请核对后保存。`;
      } else if (images.length > 0 && aiResult) {
        notice = `已提取笔记正文与 ${images.length} 张活动配图并完成课程提炼（当前默认文本模型未开启看图，配图已完整保存至图文画廊，如需 AI 自动看图提炼物料可在后台配置 VISION_API_KEY / VISION_MODEL）。`;
      }

      return authReply({
        ok: true,
        fetched: true,
        visionUsed,
        notice,
        draft: {
          scope: 'external_reference' as const,
          title: finalTitle,
          category: '小红书研学灵感',
          tags,
          capacity: '',
          durationHint: '',
          seasonHint: '',
          content,
          images,
          sourceName: finalAuthor
            ? `小红书 @${finalAuthor}${sourceUrl ? `｜${sourceUrl}` : ''}`
            : sourceUrl
            ? `小红书剪藏｜${sourceUrl}`
            : '小红书图文剪藏',
          sourceUrl,
        },
      });
    }

    // 分支 1：截图 AI 识图提炼课程
    if (action === 'parse_screenshot') {
      const imageDataUrl = typeof body.imageDataUrl === 'string' ? body.imageDataUrl.trim() : '';
      if (!imageDataUrl.startsWith('data:image/')) {
        return authReply({ error: '请上传或粘贴有效的小红书笔记截图图片' }, 400);
      }
      if (imageDataUrl.length > 1_600_000) {
        return authReply({ error: '截图文件过大，请裁剪后重试' }, 400);
      }

      const rawHintInput = typeof body.input === 'string' ? body.input.trim() : '';
      const hintParsed = rawHintInput ? parseXhsShareInput(rawHintInput) : null;
      const sourceUrl = hintParsed?.url && isAllowedXhsHost(hintParsed.url) ? hintParsed.url : '';

      try {
        const aiResult = await structureXhsContentWithAi({
          imageDataUrls: [imageDataUrl],
          titleHint: hintParsed?.shareTitle,
          authorHint: hintParsed?.shareAuthor,
        });
        if (!aiResult || (!aiResult.rawCopy && aiResult.activities.length === 0 && !aiResult.summary)) {
          return authReply(
            { error: '未能从截图中识别出课程文字，请上传清晰的小红书正文截图，或直接复制正文粘贴到下方提炼。' },
            422
          );
        }

        const title =
          (!isBlockedOrGenericXhsTitle(aiResult.title) ? aiResult.title : '') ||
          hintParsed?.shareTitle ||
          '小红书研学课程笔记';
        const author = aiResult.author || hintParsed?.shareAuthor || '';
        const content = formatStructuredCourseContent({
          author,
          summary: aiResult.summary,
          activities: aiResult.activities,
          visualDetails: aiResult.visualDetails,
          learningGoals: aiResult.learningGoals,
          rawCopy: aiResult.rawCopy,
          sourceUrl,
        });
        const tags = Array.from(new Set(['小红书', '外部灵感', ...aiResult.tags])).join(',');

        return authReply({
          ok: true,
          fetched: true,
          notice: '已通过 AI 识图提取截图中的笔记原文与课程环节，请核对后存入「外部学习库」。',
          draft: {
            scope: 'external_reference' as const,
            title,
            category: '小红书研学灵感',
            tags,
            capacity: '',
            durationHint: '',
            seasonHint: '',
            content,
            images: imageDataUrl.length <= 400_000 ? [imageDataUrl] : [],
            sourceName: author
              ? `小红书 @${author}${sourceUrl ? `｜${sourceUrl}` : ''}`
              : sourceUrl
              ? `小红书截图识图｜${sourceUrl}`
              : '小红书截图识图导入',
            sourceUrl,
          },
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        return authReply(
          {
            error:
              msg.includes('OPENAI_API_KEY')
                ? '当前环境未配置 AI 密钥，暂不支持截图识图，请直接复制小红书正文粘贴到下方表单。'
                : '当前 AI 模型暂不支持图片识别或识别超时，请直接选中笔记文字（Ctrl+C）粘贴到下方正文框后点击「AI 提炼课程结构」。',
          },
          422
        );
      }
    }

    // 分支 2：对用户粘贴的正文文案执行 AI 课程结构提炼
    if (action === 'refine_text') {
      const rawText = typeof body.rawText === 'string' ? body.rawText.trim() : '';
      const images = sanitizeImages(body.images);
      if (!rawText && images.length === 0) {
        return authReply({ error: '请先在正文框粘贴小红书笔记内容或上传配图后再提炼' }, 400);
      }
      const titleHint = typeof body.title === 'string' ? body.title.trim() : '';
      const authorHint = typeof body.author === 'string' ? body.author.trim() : '';
      const sourceUrl = typeof body.sourceUrl === 'string' ? body.sourceUrl.trim() : '';

      let aiResult: StructuredCourseResult | null = null;
      let visionUsed = false;
      if (images.length > 0) {
        try {
          aiResult = await structureXhsContentWithAi({
            rawText,
            titleHint: isBlockedOrGenericXhsTitle(titleHint) ? '' : titleHint,
            authorHint,
            imageDataUrls: images,
          });
          visionUsed = Boolean(aiResult);
        } catch {
          visionUsed = false;
        }
      }
      if (!aiResult && rawText) {
        aiResult = await structureXhsContentWithAi({
          rawText,
          titleHint: isBlockedOrGenericXhsTitle(titleHint) ? '' : titleHint,
          authorHint,
        });
      }

      if (!aiResult) {
        return authReply(
          { error: '当前未配置 AI 提炼密钥，已为您保留原文内容，可直接编辑保存。' },
          422
        );
      }

      const finalTitle =
        (!isBlockedOrGenericXhsTitle(aiResult.title) ? aiResult.title : '') ||
        (!isBlockedOrGenericXhsTitle(titleHint) ? titleHint : '') ||
        '小红书研学课程笔记';
      const author = aiResult.author || authorHint;
      const content = formatStructuredCourseContent({
        author,
        summary: aiResult.summary,
        activities: aiResult.activities,
        visualDetails: aiResult.visualDetails,
        learningGoals: aiResult.learningGoals,
        rawCopy: aiResult.rawCopy || rawText,
        sourceUrl,
      });
      const tags = Array.from(new Set(['小红书', '外部灵感', ...aiResult.tags])).join(',');

      return authReply({
        ok: true,
        fetched: true,
        visionUsed,
        notice: visionUsed
          ? `已结合正文与 ${images.length} 张配图提炼课程亮点、物料搭建细节与研学收获，请核对后保存。`
          : '已自动提炼笔记中的课程亮点、环节流程与研学收获，请核对后保存。',
        draft: {
          scope: 'external_reference' as const,
          title: finalTitle,
          category: '小红书研学灵感',
          tags,
          capacity: '',
          durationHint: '',
          seasonHint: '',
          content,
          images,
          sourceName: author
            ? `小红书 @${author}${sourceUrl ? `｜${sourceUrl}` : ''}`
            : sourceUrl
            ? `小红书导入｜${sourceUrl}`
            : '小红书导入',
          sourceUrl,
        },
      });
    }

    // 分支 3：链接 / 分享口令解析（支持同时附带粘贴正文）
    const rawInput = typeof body.input === 'string' ? body.input.trim() : '';
    if (!rawInput) {
      return authReply({ error: '请粘贴小红书链接、分享口令或笔记正文' }, 400);
    }

    const { url, shareTitle, shareAuthor, pastedBody } = parseXhsShareInput(rawInput);
    if (!url && !pastedBody) {
      return authReply({ error: '未识别到有效的小红书链接（需包含 http:// 或 https://）' }, 400);
    }

    if (url && !isAllowedXhsHost(url)) {
      return authReply(
        { error: '仅支持小红书域名链接（xiaohongshu.com 或 xhslink.com）' },
        400
      );
    }

    let finalUrl = url || '';
    let extractedTitle = '';
    let extractedDesc = '';
    let extractedAuthor = '';
    let extractedTags: string[] = [];
    let fetched = false;

    if (url) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);

      try {
        const res = await fetch(url, {
          method: 'GET',
          redirect: 'follow',
          signal: controller.signal,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'zh-CN,zh;q=0.9',
          },
        });

        if (res.url && isAllowedXhsHost(res.url) && !isBlockedXhsUrl(res.url)) {
          finalUrl = res.url;
        }

        if (res.ok && !isBlockedXhsUrl(res.url || url)) {
          const html = await readUpTo1MB(res);
          const noteData = extractNoteFromXhsHtml(html);
          if (noteData) {
            extractedTitle = noteData.title;
            extractedDesc = noteData.desc;
            extractedAuthor = noteData.author;
            extractedTags = noteData.tags;
            fetched = Boolean(extractedDesc);
          }
        }
      } catch {
        fetched = false;
      } finally {
        clearTimeout(timer);
      }
    }

    const effectiveBody = extractedDesc || pastedBody;
    const effectiveTitle =
      (!isBlockedOrGenericXhsTitle(extractedTitle) ? extractedTitle : '') ||
      shareTitle ||
      '小红书研学灵感笔记';
    const effectiveAuthor = extractedAuthor || shareAuthor;

    let finalTitle = effectiveTitle.slice(0, 100);
    let finalContent = '';
    let finalTags = Array.from(new Set(['小红书', '外部灵感', ...extractedTags.slice(0, 6)]));

    if (effectiveBody) {
      // 有正文（抓取成功或用户连同正文一起粘贴）时，尝试 AI 自动提炼课程结构
      try {
        const aiResult = await structureXhsContentWithAi({
          rawText: effectiveBody,
          titleHint: effectiveTitle,
          authorHint: effectiveAuthor,
        });
        if (aiResult && (aiResult.activities.length > 0 || aiResult.summary)) {
          if (!isBlockedOrGenericXhsTitle(aiResult.title)) {
            finalTitle = aiResult.title;
          }
          finalContent = formatStructuredCourseContent({
            author: aiResult.author || effectiveAuthor,
            summary: aiResult.summary,
            activities: aiResult.activities,
            visualDetails: aiResult.visualDetails,
            learningGoals: aiResult.learningGoals,
            rawCopy: aiResult.rawCopy || effectiveBody,
            sourceUrl: finalUrl,
          });
          finalTags = Array.from(new Set([...finalTags, ...aiResult.tags]));
          fetched = true;
        }
      } catch {
        // AI 提炼失败时降级保留完整正文
      }

      if (!finalContent) {
        finalContent = formatStructuredCourseContent({
          author: effectiveAuthor,
          rawCopy: effectiveBody,
          sourceUrl: finalUrl,
        });
        fetched = true;
      }
    } else {
      finalContent = [
        shareTitle ? `分享标题：${shareTitle}` : '',
        effectiveAuthor ? `作者/机构：${effectiveAuthor}` : '',
        '【笔记正文待补充】',
        '提示：小红书网页端开启了登录/反爬访问限制，外部服务器无法直接读取正文。您可在上方「上传或 Ctrl+V 粘贴截图」由 AI 自动识图提取课程，或直接把笔记正文粘贴到此处后点击「AI 提炼课程结构」。',
        finalUrl ? `\n原小红书链接：${finalUrl}` : '',
      ]
        .filter(Boolean)
        .join('\n');
    }

    return authReply({
      ok: true,
      fetched,
      notice: fetched
        ? '已成功解析笔记文案与课程结构，请核对后存入「外部学习库」。'
        : '已准确提取笔记标题与作者，但该小红书链接需登录后才可查看正文。您可以直接上传/粘贴笔记截图（Ctrl+V）AI 识图，或把原文粘贴到下方正文框后点击「AI 提炼课程结构」。',
      draft: {
        scope: 'external_reference' as const,
        title: finalTitle,
        category: '小红书研学灵感',
        tags: finalTags.join(','),
        capacity: '',
        durationHint: '',
        seasonHint: '',
        content: finalContent.trim(),
        sourceName: effectiveAuthor
          ? `小红书 @${effectiveAuthor}${finalUrl ? `｜${finalUrl}` : ''}`
          : finalUrl
          ? `小红书导入｜${finalUrl}`
          : '小红书导入',
        sourceUrl: finalUrl,
      },
    });
  } catch (err) {
    return authReply(
      { error: err instanceof Error ? err.message : '解析小红书链接失败' },
      500
    );
  }
}
