import { getDb } from '@/db';
import { authReply, getGoogleUser, sameOrigin } from '@/lib/google-auth';
import { checkCalendarUserRole } from '@/lib/calendar-auth';
import { isAdminGoogleUser } from '@/lib/admin-auth';

export const dynamic = 'force-dynamic';

const ALLOWED_HOST_SUFFIXES = ['douyin.com', 'iesdouyin.com'];

function isAllowedDouyinHost(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_HOST_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`));
  } catch {
    return false;
  }
}

function extractDouyinShareMeta(rawInput: string): {
  url: string | null;
  shareHint: string;
  authorHint: string;
  hashtags: string[];
} {
  const urlMatch = rawInput.match(/https?:\/\/[^\s"'<>，。；！？]+/i);
  const url = urlMatch ? urlMatch[0].replace(/[),.]+$/, '') : null;

  const hashtags = Array.from(
    new Set(
      (rawInput.match(/#([^\s#@，。！？]+)/g) || [])
        .map((t) => t.replace(/^#/, '').trim())
        .filter((t) => t.length >= 2 && t.length <= 24)
    )
  );

  let authorHint = '';
  const authorMatch = rawInput.match(/看看【([^】]{1,40})的作品】/);
  if (authorMatch?.[1]) {
    authorHint = authorMatch[1].trim();
  }

  const hint = rawInput
    .replace(/https?:\/\/[^\s]+/gi, '')
    .replace(/\d+(\.\d+)?\s*复制打开抖音[，,]?\s*看看【[^】]*的作品】/g, '')
    .replace(/[a-zA-Z0-9]{2,}\/[a-zA-Z0-9]{2,}\s*\d{2}\/\d{2}\s*/g, '')
    .replace(/复制此链接[，,]?\s*打开抖音搜索[，,]?\s*直接观看视频[！!]?/g, '')
    .replace(/打开抖音/g, '')
    .replace(/^[0-9.\s]+/, '')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    url,
    shareHint: hint.slice(0, 300),
    authorHint,
    hashtags,
  };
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
    '抖音-记录美好生活',
    '抖音',
    '安全验证',
    '验证码',
    '访问受限',
    '请完成验证',
    '404',
  ];
  return blocked.some((b) => t === b || t.includes('验证码') || t.includes('安全验证'));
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
      return authReply({ error: '请先使用管理员或编辑人员 Google 账号登录后再导入抖音内容' }, 403);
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
      return authReply({ error: '请粘贴抖音视频链接或抖音分享口令文案' }, 400);
    }

    const { url, shareHint, authorHint, hashtags } = extractDouyinShareMeta(rawInput);
    if (!url) {
      return authReply({ error: '未识别到有效的抖音链接（需包含 http:// 或 https://）' }, 400);
    }

    if (!isAllowedDouyinHost(url)) {
      return authReply(
        { error: '仅支持抖音域名链接（v.douyin.com / douyin.com / iesdouyin.com）' },
        400
      );
    }

    let finalUrl = url;
    let extractedTitle = '';
    let extractedDesc = '';
    let fetched = false;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);

    try {
      const res = await fetch(url, {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'zh-CN,zh;q=0.9',
        },
      });

      if (res.url && isAllowedDouyinHost(res.url)) {
        finalUrl = res.url;
      }

      if (res.ok) {
        const html = await readUpTo1MB(res);
        const ogTitle = extractMetaTag(html, 'og:title');
        const ogDesc =
          extractMetaTag(html, 'description') || extractMetaTag(html, 'og:description');
        const tagTitleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        const rawHtmlTitle = tagTitleMatch?.[1]
          ? decodeHtmlEntities(tagTitleMatch[1])
              .replace(/\s*-\s*抖音\s*$/, '')
              .trim()
          : '';

        const candidateTitle = !isBlockedOrGenericTitle(ogTitle)
          ? ogTitle.replace(/\s*-\s*抖音\s*$/, '').trim()
          : !isBlockedOrGenericTitle(rawHtmlTitle)
          ? rawHtmlTitle
          : '';

        if (candidateTitle || (ogDesc && !isBlockedOrGenericTitle(ogDesc))) {
          extractedTitle = candidateTitle;
          extractedDesc = ogDesc;
          fetched = Boolean(extractedDesc || extractedTitle);
        }
      }
    } catch {
      fetched = false;
    } finally {
      clearTimeout(timer);
    }

    const fallbackTitle = shareHint
      ? shareHint.replace(/#[^\s#]+/g, '').trim().slice(0, 60) || '抖音研学灵感视频'
      : '抖音研学灵感视频';
    const finalTitle = (extractedTitle || fallbackTitle).slice(0, 100);

    const contentParts: string[] = [];
    if (extractedDesc) {
      contentParts.push(extractedDesc);
    } else if (shareHint) {
      contentParts.push(`抖音视频描述：${shareHint}`);
    } else {
      contentParts.push('（抖音链接已记录，可在下方补充视频里的流程要点、互动玩法与物料清单）');
    }
    contentParts.push(`\n原抖音链接：${finalUrl}`);

    const tags = Array.from(new Set(['抖音', '外部灵感', ...hashtags.slice(0, 6)])).join(',');

    return authReply({
      ok: true,
      fetched,
      notice: fetched
        ? '已成功解析抖音视频公开摘要，请核对或补充玩法细节后存入「外部学习库」。'
        : '已提取抖音原链接与分享文案（抖音网页端存在访问校验）。您可在下方补充视频核心流程，一键存入「外部学习库」。',
      draft: {
        scope: 'external_reference' as const,
        title: finalTitle,
        category: '抖音研学灵感',
        tags,
        capacity: '',
        durationHint: '',
        seasonHint: '',
        content: contentParts.join('\n').trim(),
        sourceName: authorHint
          ? `抖音分享 @${authorHint}｜${finalUrl}`
          : `抖音分享｜${finalUrl}`,
        sourceUrl: finalUrl,
      },
    });
  } catch (err) {
    return authReply(
      { error: err instanceof Error ? err.message : '解析抖音链接失败' },
      500
    );
  }
}
