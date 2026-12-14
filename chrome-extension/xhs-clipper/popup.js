const TARGET_BASE = 'https://yanxue-pricing-lab.pages.dev';
const TARGET_URL = `${TARGET_BASE}/ai-planner?clipper=1`;

const statusEl = document.getElementById('status');
const previewEl = document.getElementById('preview');
const titleEl = document.getElementById('noteTitle');
const metaEl = document.getElementById('noteMeta');
const excerptEl = document.getElementById('noteExcerpt');
const thumbsEl = document.getElementById('noteThumbs');
const sendBtn = document.getElementById('sendBtn');

let preparedPayload = null;

function setStatus(text, isError = false) {
  statusEl.textContent = text;
  statusEl.className = isError ? 'status error' : 'status';
}

function extractXhsDomNote() {
  const cleanText = (el) => (el ? (el.innerText || el.textContent || '').trim() : '');

  const titleCandidates = [
    document.querySelector('#detail-title'),
    document.querySelector('.note-content .title'),
    document.querySelector('[class*="note-detail"] [class*="title"]'),
  ];
  let title = '';
  for (const el of titleCandidates) {
    const t = cleanText(el);
    if (t) {
      title = t;
      break;
    }
  }
  if (!title) {
    title = document.title.replace(/\s*-\s*小红书.*$/, '').trim();
  }

  const authorCandidates = [
    document.querySelector('.author-wrapper .username'),
    document.querySelector('.note-container .username'),
    document.querySelector('[class*="author"] [class*="name"]'),
  ];
  let author = '';
  for (const el of authorCandidates) {
    const a = cleanText(el);
    if (a) {
      author = a;
      break;
    }
  }

  const descCandidates = [
    document.querySelector('#detail-desc .note-text'),
    document.querySelector('#detail-desc'),
    document.querySelector('.note-content .desc'),
    document.querySelector('[class*="note-text"]'),
  ];
  let rawText = '';
  for (const el of descCandidates) {
    const d = cleanText(el);
    if (d && d.length > rawText.length) {
      rawText = d;
    }
  }

  const imgSelectors = [
    '.swiper-slide:not(.swiper-slide-duplicate) img',
    '.note-slider-img img',
    '.media-container img',
    '[class*="slider"] img',
    'img[src*="xhscdn.com"]',
  ];
  const imgUrls = [];
  const seen = new Set();

  for (const sel of imgSelectors) {
    const nodes = document.querySelectorAll(sel);
    for (const img of nodes) {
      const src = img.currentSrc || img.src || '';
      if (!src || !src.startsWith('http') || seen.has(src)) continue;
      if (src.includes('avatar') || src.includes('/fe-platform/')) continue;
      const rect = img.getBoundingClientRect();
      if ((img.naturalWidth > 0 && img.naturalWidth < 180) || (rect.width > 0 && rect.width < 120)) {
        continue;
      }
      seen.add(src);
      imgUrls.push(src);
      if (imgUrls.length >= 6) break;
    }
    if (imgUrls.length >= 6) break;
  }

  return {
    title,
    author,
    rawText,
    sourceUrl: window.location.href,
    imageUrls: imgUrls,
  };
}

async function fetchAndCompressImage(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('image fetch failed');
  const blob = await res.blob();
  const bitmap = await createImageBitmap(blob);
  try {
    const maxEdge = 960;
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas unsupported');
    ctx.drawImage(bitmap, 0, 0, width, height);
    let dataUrl = canvas.toDataURL('image/webp', 0.78);
    if (dataUrl.length > 350000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.72);
    }
    return dataUrl;
  } finally {
    bitmap.close();
  }
}

async function init() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id || !tab.url || !tab.url.includes('xiaohongshu.com')) {
      setStatus('请先打开一条小红书笔记详情页，再点击本插件按钮。', true);
      return;
    }

    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractXhsDomNote,
    });
    const note = results?.[0]?.result;
    if (!note || (!note.rawText && (!note.imageUrls || note.imageUrls.length === 0))) {
      setStatus('当前页面未检测到笔记正文或配图，请先点开一条具体小红书笔记弹窗/详情页后重试。', true);
      return;
    }

    titleEl.textContent = note.title || '未命名小红书笔记';
    metaEl.textContent = `${note.author ? `@${note.author} · ` : ''}正文 ${note.rawText.length} 字 · 发现 ${note.imageUrls.length} 张配图`;
    excerptEl.textContent = note.rawText || '（无正文文字，仅配图）';
    previewEl.style.display = 'block';

    setStatus(`正在打包压缩 ${note.imageUrls.length} 张配图…`);
    const compressedImages = [];
    for (const imgUrl of note.imageUrls) {
      try {
        const dataUrl = await fetchAndCompressImage(imgUrl);
        compressedImages.push(dataUrl);
        const thumb = document.createElement('img');
        thumb.src = dataUrl;
        thumbsEl.appendChild(thumb);
      } catch {
        // 单张图片失败时跳过
      }
    }

    preparedPayload = {
      title: note.title,
      author: note.author,
      rawText: note.rawText,
      sourceUrl: note.sourceUrl,
      images: compressedImages,
      clippedAt: Date.now(),
    };

    setStatus(`已就绪：正文 ${note.rawText.length} 字 + ${compressedImages.length} 张配图，点击下方按钮即可导入并由 AI 联合学习。`);
    sendBtn.disabled = false;
  } catch (err) {
    setStatus(`提取失败：${err instanceof Error ? err.message : '未知错误'}`, true);
  }
}

sendBtn.addEventListener('click', async () => {
  if (!preparedPayload) return;
  sendBtn.disabled = true;
  setStatus('正在发送到研学工作台…');

  await chrome.storage.local.set({ pendingXhsClip: preparedPayload });
  const existingTabs = await chrome.tabs.query({ url: `${TARGET_BASE}/*` });
  if (existingTabs.length > 0 && existingTabs[0].id) {
    const targetTab = existingTabs[0];
    await chrome.tabs.update(targetTab.id, {
      active: true,
      ...(targetTab.url && targetTab.url.includes('/ai-planner') ? {} : { url: TARGET_URL }),
    });
    if (targetTab.windowId) {
      await chrome.windows.update(targetTab.windowId, { focused: true });
    }
  } else {
    await chrome.tabs.create({ url: TARGET_URL });
  }
  window.close();
});

void init();
