import { getDb } from '@/db';
import { authReply, getGoogleUser, sameOrigin } from '@/lib/google-auth';
import { checkCalendarUserRole } from '@/lib/calendar-auth';
import { isAdminGoogleUser } from '@/lib/admin-auth';

export const dynamic = 'force-dynamic';

const ALLOWED_HOST_SUFFIXES = ['xiaohongshu.com', 'xhslink.com'];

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

function extractUrlAndShareHint(rawInput: string): { url: string | null; shareHint: string } {
  const urlMatch = rawInput.match(/https?:\/\/[^\s"'<>，。；！？]+/i);
  const url = urlMatch ? urlMatch[0].replace(/[),.]+$/, '') : null;

  // 提取小红书分享口令里的文字描述（去掉 URL 和常见复制尾巴）
  const hint = rawInput
    .replace(/https?:\/\/[^\s]+/gi, '')
    .replace(/复制后打开【?小红书】?查看笔记！?/g, '')
    .replace(/小红书App/gi, '')
    .replace(/^[0-9\s]+/, '')
    .replace(/[😆🎉🌟🔥💡👉]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return { url, shareHint: hint.slice(0, 200) };
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function extractMetaTag(html: string, nameOrProp: string): string {
  const re1 = new RegExp(
    `<meta[^>]+(?:name|property)=["']${nameOrProp}["'][^>]+content=["']([^"']*)["']`,
    'i'
  );
  const re2 = new RegExp(
    `<meta[^>]+content=["']([^"']*)["'][^>]+(?:name|property)=["']${nameOrProp}["']`,
    'i'
  );
  const m = html.match(re1) || html.match(re2);
  return m?.[1] ? decodeHtmlEntities(m[1]).trim() : '';
}

function isBlockedOrGenericTitle(title: string): boolean {
  const t = title.trim();
  if (!t) return true;
  const blocked = [
    '安全验证',
    '小红书 - 你的生活指南',
    '小红书 - 标记我的生活',
    '登录',
    '访问受限',
    '验证码',
    '404',
  ];
  return blocked.some((b) => t === b || t.includes('安全验证') || t.includes('请完成验证'));
}

function extractFromInitialState(html: string): {
  title: string;
  desc: string;
  author: string;
  tags: string[];
} | null {
  const marker = 'window.__INITIAL_STATE__=';
  const idx = html.indexOf(marker);
  if (idx === -1) return null;

  const after = html.slice(idx + marker.length);
  const endIdx = after.indexOf('</script>');
  if (endIdx === -1) return null;

  const jsonCandidate = after
    .slice(0, endIdx)
    .trim()
    .replace(/;$/, '')
    .replace(/\bundefined\b/g, 'null');

  try {
    const parsed = JSON.parse(jsonCandidate) as Record<string, unknown>;
    const noteModule = parsed?.note as Record<string, unknown> | undefined;
    const detailMap = noteModule?.noteDetailMap as Record<string, unknown> | undefined;
    if (!detailMap || typeof detailMap !== 'object') return null;

    for (const key of Object.keys(detailMap)) {
      const entry = detailMap[key] as Record<string, unknown> | undefined;
      const note = entry?.note as Record<string, unknown> | undefined;
      if (!note) continue;

      const title = typeof note.title === 'string' ? note.title.trim() : '';
      const desc = typeof note.desc === 'string' ? note.desc.trim() : '';
      const userObj = note.user as Record<string, unknown> | undefined;
      const author = typeof userObj?.nickname === 'string' ? userObj.nickname.trim() : '';
      const rawTags = Array.isArray(note.tagList) ? note.tagList : [];
      const tags = rawTags
        .map((t) =>
          t && typeof t === 'object' && typeof (t as Record<string, unknown>).name === 'string'
            ? String((t as Record<string, unknown>).name).trim()
            : ''
        )
        .filter(Boolean);

      if (title || desc) {
        return { title, desc, author, tags };
      }
    }
    return null;
  } catch {
    return null;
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
    const rawInput = typeof body?.input === 'string' ? body.input.trim() : '';
    if (!rawInput) {
      return authReply({ error: '请粘贴小红书链接或小红书分享文案' }, 400);
    }

    const { url, shareHint } = extractUrlAndShareHint(rawInput);
    if (!url) {
      return authReply({ error: '未识别到有效的小红书链接（需包含 http:// 或 https://）' }, 400);
    }

    if (!isAllowedXhsHost(url)) {
      return authReply(
        { error: '仅支持小红书域名链接（xiaohongshu.com 或 xhslink.com）' },
        400
      );
    }

    let finalUrl = url;
    let extractedTitle = '';
    let extractedDesc = '';
    let extractedAuthor = '';
    let extractedTags: string[] = [];
    let fetched = false;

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

      if (res.url && isAllowedXhsHost(res.url)) {
        finalUrl = res.url;
      }

      if (res.ok) {
        const html = await readUpTo1MB(res);
        const stateData = extractFromInitialState(html);
        if (stateData && !isBlockedOrGenericTitle(stateData.title || stateData.desc)) {
          extractedTitle = stateData.title;
          extractedDesc = stateData.desc;
          extractedAuthor = stateData.author;
          extractedTags = stateData.tags;
          fetched = Boolean(extractedDesc || extractedTitle);
        } else {
          const ogTitle = extractMetaTag(html, 'og:title');
          const ogDesc =
            extractMetaTag(html, 'description') || extractMetaTag(html, 'og:description');
          const tagTitleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
          const rawHtmlTitle = tagTitleMatch?.[1]
            ? decodeHtmlEntities(tagTitleMatch[1]).replace(/\s*-\s*小红书\s*$/, '').trim()
            : '';

          const candidateTitle = !isBlockedOrGenericTitle(ogTitle)
            ? ogTitle.replace(/\s*-\s*小红书\s*$/, '').trim()
            : !isBlockedOrGenericTitle(rawHtmlTitle)
            ? rawHtmlTitle
            : '';

          if (candidateTitle || (ogDesc && !isBlockedOrGenericTitle(ogDesc))) {
            extractedTitle = candidateTitle;
            extractedDesc = ogDesc;
            fetched = Boolean(extractedDesc);
          }
        }
      }
    } catch {
      // 网络超时或被目标站点限制时自动降级，保留分享文案与链接
      fetched = false;
    } finally {
      clearTimeout(timer);
    }

    const fallbackTitle = shareHint
      ? shareHint.replace(/[【】]/g, '').slice(0, 60)
      : '小红书研学灵感笔记';
    const finalTitle = (extractedTitle || fallbackTitle).slice(0, 100);

    const contentParts: string[] = [];
    if (extractedDesc) {
      contentParts.push(extractedDesc);
    } else if (shareHint) {
      contentParts.push(`分享摘要：${shareHint}`);
    }
    contentParts.push(`\n原小红书链接：${finalUrl}`);

    const tags = Array.from(
      new Set(['小红书', '外部灵感', ...extractedTags.slice(0, 6)])
    ).join(',');

    return authReply({
      ok: true,
      fetched,
      notice: fetched
        ? '已成功解析小红书笔记内容，请确认后存入「外部学习库」。'
        : '该小红书笔记开启了访问限制，已自动提取链接与分享标题，请在下方补充粘贴笔记正文后一键保存。',
      draft: {
        scope: 'external_reference' as const,
        title: finalTitle,
        category: '小红书研学灵感',
        tags,
        capacity: '',
        durationHint: '',
        seasonHint: '',
        content: contentParts.join('\n').trim(),
        sourceName: extractedAuthor
          ? `小红书 @${extractedAuthor}｜${finalUrl}`
          : `小红书导入｜${finalUrl}`,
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
