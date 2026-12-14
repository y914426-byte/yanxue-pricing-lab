export type ParsedXhsShareInput = {
  url: string | null;
  shareTitle: string;
  shareAuthor: string;
  pastedBody: string;
};

export type ExtractedXhsNote = {
  title: string;
  desc: string;
  author: string;
  tags: string[];
};

export function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

export function isBlockedXhsUrl(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    const path = parsed.pathname.toLowerCase();
    const search = parsed.search.toLowerCase();
    return (
      path.startsWith('/404') ||
      path.startsWith('/login') ||
      search.includes('/404/sec_') ||
      path.includes('captcha') ||
      path.includes('verify')
    );
  } catch {
    return false;
  }
}

export function isBlockedOrGenericXhsTitle(title: string): boolean {
  const t = title.trim();
  if (!t) return true;
  const exactGeneric = new Set([
    '小红书',
    '小红书 - 你的生活指南',
    '小红书 - 标记我的生活',
    '小红书 - 你的生活兴趣社区',
    '小红书 - 你访问的页面不见了',
    '你访问的页面不见了',
    '页面不见了',
    '安全验证',
    '登录',
    '访问受限',
    '验证码',
    '404',
  ]);
  if (exactGeneric.has(t)) return true;
  return (
    t.includes('安全验证') ||
    t.includes('请完成验证') ||
    t.includes('你访问的页面不见了')
  );
}

export function parseXhsShareInput(rawInput: string): ParsedXhsShareInput {
  const urlMatch = rawInput.match(/https?:\/\/[^\s"'<>，。；！？]+/i);
  const url = urlMatch ? urlMatch[0].replace(/[),.]+$/, '') : null;

  let shareTitle = '';
  let shareAuthor = '';
  const bracketMatch = rawInput.match(/【([^【】]{2,160})】/);
  if (bracketMatch?.[1]) {
    let inner = bracketMatch[1]
      .replace(/\s*\|\s*小红书.*$/i, '')
      .replace(/\s*-\s*小红书.*$/i, '')
      .trim();

    const lastDashIdx = inner.lastIndexOf(' - ');
    if (lastDashIdx > 0) {
      const possibleTitle = inner.slice(0, lastDashIdx).trim();
      const possibleAuthor = inner.slice(lastDashIdx + 3).trim();
      if (
        possibleTitle &&
        possibleAuthor.length >= 1 &&
        possibleAuthor.length <= 30
      ) {
        shareTitle = possibleTitle;
        shareAuthor = possibleAuthor;
        inner = possibleTitle;
      }
    }
    if (!shareTitle && !isBlockedOrGenericXhsTitle(inner)) {
      shareTitle = inner;
    }
  }

  let remainder = rawInput
    .replace(/https?:\/\/[^\s]+/gi, ' ')
    .replace(/【[^【】]*】/g, ' ')
    .replace(/复制后打开【?小红书】?查看笔记！?/g, ' ')
    .replace(/小红书App/gi, ' ')
    .replace(/^\s*\d{1,3}\s+/, ' ');

  // 清除如 "LTCdDe6RFxM3AmD" 这类分享口令短码
  remainder = remainder
    .replace(/(?:^|\s)[A-Za-z0-9]{8,24}(?=\s|$)/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const pastedBody =
    remainder.length >= 20 || remainder.includes('\n') ? remainder : '';

  if (!shareTitle && pastedBody) {
    const firstLine = pastedBody
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l.length >= 2);
    if (firstLine && !isBlockedOrGenericXhsTitle(firstLine)) {
      shareTitle = firstLine.slice(0, 60);
    }
  }

  return {
    url,
    shareTitle: shareTitle.slice(0, 100),
    shareAuthor: shareAuthor.slice(0, 40),
    pastedBody: pastedBody.slice(0, 12000),
  };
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

function readNoteObject(note: Record<string, unknown> | undefined): ExtractedXhsNote | null {
  if (!note || typeof note !== 'object') return null;
  const title = typeof note.title === 'string' ? note.title.trim() : '';
  const desc = typeof note.desc === 'string' ? note.desc.trim() : '';
  const userObj = note.user as Record<string, unknown> | undefined;
  const author =
    typeof userObj?.nickname === 'string'
      ? userObj.nickname.trim()
      : typeof userObj?.nickName === 'string'
      ? userObj.nickName.trim()
      : '';
  const rawTags = Array.isArray(note.tagList) ? note.tagList : [];
  const tags = rawTags
    .map((t) =>
      t && typeof t === 'object' && typeof (t as Record<string, unknown>).name === 'string'
        ? String((t as Record<string, unknown>).name).trim()
        : ''
    )
    .filter(Boolean);

  if (!title && !desc) return null;
  if (isBlockedOrGenericXhsTitle(title || desc)) return null;
  return { title, desc, author, tags };
}

function extractFromInitialState(html: string): ExtractedXhsNote | null {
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

    // 1. PC 结构：note.noteDetailMap[id].note
    const noteModule = parsed?.note as Record<string, unknown> | undefined;
    const detailMap = noteModule?.noteDetailMap as Record<string, unknown> | undefined;
    if (detailMap && typeof detailMap === 'object') {
      for (const key of Object.keys(detailMap)) {
        const entry = detailMap[key] as Record<string, unknown> | undefined;
        const found = readNoteObject(entry?.note as Record<string, unknown> | undefined);
        if (found) return found;
      }
    }

    // 2. 移动端 H5 结构：noteData.data.noteData 或 note.note
    const noteDataMod = parsed?.noteData as Record<string, unknown> | undefined;
    const dataWrapper = noteDataMod?.data as Record<string, unknown> | undefined;
    const h5Note = readNoteObject(
      (dataWrapper?.noteData as Record<string, unknown> | undefined) ??
        (noteModule?.note as Record<string, unknown> | undefined)
    );
    if (h5Note) return h5Note;

    return null;
  } catch {
    return null;
  }
}

export function extractNoteFromXhsHtml(html: string): ExtractedXhsNote | null {
  const tagTitleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const rawHtmlTitle = tagTitleMatch?.[1]
    ? decodeHtmlEntities(tagTitleMatch[1]).replace(/\s*-\s*小红书\s*$/, '').trim()
    : '';

  if (tagTitleMatch?.[1] && isBlockedOrGenericXhsTitle(decodeHtmlEntities(tagTitleMatch[1]))) {
    // 即使页面标题像404，也仅当 __INITIAL_STATE__ 里真有笔记正文才采用
    const stateOnly = extractFromInitialState(html);
    return stateOnly && stateOnly.desc ? stateOnly : null;
  }

  const stateData = extractFromInitialState(html);
  if (stateData) return stateData;

  const ogTitle = extractMetaTag(html, 'og:title').replace(/\s*-\s*小红书\s*$/, '').trim();
  const ogDesc = (
    extractMetaTag(html, 'description') || extractMetaTag(html, 'og:description')
  ).trim();

  const candidateTitle = !isBlockedOrGenericXhsTitle(ogTitle)
    ? ogTitle
    : !isBlockedOrGenericXhsTitle(rawHtmlTitle)
    ? rawHtmlTitle
    : '';

  const candidateDesc = !isBlockedOrGenericXhsTitle(ogDesc) ? ogDesc : '';

  if (!candidateDesc && !candidateTitle) return null;
  return {
    title: candidateTitle,
    desc: candidateDesc,
    author: '',
    tags: [],
  };
}

export function formatStructuredCourseContent(params: {
  author?: string;
  summary?: string;
  activities?: string[];
  visualDetails?: string[];
  learningGoals?: string[];
  rawCopy?: string;
  sourceUrl?: string;
}): string {
  const sections: string[] = [];

  if (params.author?.trim()) {
    sections.push(`作者/机构：${params.author.trim()}`);
  }
  if (params.summary?.trim()) {
    sections.push(`【课程主题与亮点】\n${params.summary.trim()}`);
  }
  if (params.activities && params.activities.length > 0) {
    sections.push(
      `【核心课程环节与活动流程】\n${params.activities.map((a, i) => `${i + 1}. ${a}`).join('\n')}`
    );
  }
  if (params.visualDetails && params.visualDetails.length > 0) {
    sections.push(
      `【配图场景与物料细节（AI 看图提取）】\n${params.visualDetails.map((v) => `- ${v}`).join('\n')}`
    );
  }
  if (params.learningGoals && params.learningGoals.length > 0) {
    sections.push(
      `【能力培养与研学收获】\n${params.learningGoals.map((g) => `- ${g}`).join('\n')}`
    );
  }
  if (params.rawCopy?.trim()) {
    sections.push(`【笔记原文内容】\n${params.rawCopy.trim()}`);
  }
  if (params.sourceUrl?.trim()) {
    sections.push(`原小红书链接：${params.sourceUrl.trim()}`);
  }

  return sections.join('\n\n').trim();
}
