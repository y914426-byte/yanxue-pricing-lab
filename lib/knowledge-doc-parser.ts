export const MAX_KNOWLEDGE_FILE_BYTES = 30 * 1024 * 1024;
export const MAX_KNOWLEDGE_TEXT_LENGTH = 100000;
const MAX_PDF_PAGES = 120;

export type KnowledgeDocFileType = 'pdf' | 'docx' | 'txt' | 'md';

export type ParsedKnowledgeDoc = {
  title: string;
  fileName: string;
  fileType: KnowledgeDocFileType;
  rawText: string;
  pageCount?: number;
};

export function validateKnowledgeDocFile(file: {
  name: string;
  size: number;
  type?: string;
}): KnowledgeDocFileType {
  const extension = file.name.split('.').pop()?.toLowerCase();
  if (
    extension !== 'pdf' &&
    extension !== 'docx' &&
    extension !== 'txt' &&
    extension !== 'md'
  ) {
    throw new Error('仅支持 .pdf、.docx、.txt 和 .md 文件');
  }
  if (!file.size) {
    throw new Error('文件为空，请重新选择');
  }
  if (file.size > MAX_KNOWLEDGE_FILE_BYTES) {
    throw new Error('文件不能超过 30 MB，请压缩或拆分后重试');
  }
  return extension;
}

function shouldInsertSpace(prevText: string, nextText: string): boolean {
  if (!prevText || !nextText) return false;
  const lastChar = prevText[prevText.length - 1];
  const firstChar = nextText[0];
  if (/\s/.test(lastChar) || /\s/.test(firstChar)) return false;
  const isAsciiWord = (ch: string) => /[A-Za-z0-9.,:;!?%)\]}'"/-]/.test(ch);
  return isAsciiWord(lastChar) && isAsciiWord(firstChar);
}

function joinPdfPageItems(items: Array<{ str?: string; hasEOL?: boolean }>): string {
  let line = '';
  const lines: string[] = [];

  for (const item of items) {
    const str = typeof item.str === 'string' ? item.str : '';
    if (str) {
      if (shouldInsertSpace(line, str)) {
        line += ' ';
      }
      line += str;
    }
    if (item.hasEOL) {
      lines.push(line.trimEnd());
      line = '';
    }
  }
  if (line.trim()) {
    lines.push(line.trimEnd());
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export async function extractTextFromPdfBytes(
  bytes: Uint8Array | ArrayBuffer
): Promise<{ text: string; pageCount: number }> {
  const raw = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (
    raw.length < 4 ||
    raw[0] !== 0x25 ||
    raw[1] !== 0x50 ||
    raw[2] !== 0x44 ||
    raw[3] !== 0x46
  ) {
    throw new Error('文件不是有效的 PDF 文档');
  }

  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  if (typeof window !== 'undefined') {
    const { default: workerSrc } = await import(
      'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
    );
    pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
  }

  const loadingTask = pdfjs.getDocument({
    data: raw.slice(),
    useSystemFonts: true,
    verbosity: 0,
  });

  try {
    const pdf = await loadingTask.promise;
    const pageCount = pdf.numPages;
    const limit = Math.min(pageCount, MAX_PDF_PAGES);
    const pageTexts: string[] = [];
    let totalLen = 0;

    for (let pageNum = 1; pageNum <= limit; pageNum += 1) {
      const page = await pdf.getPage(pageNum);
      const content = await page.getTextContent();
      const textItems = content.items.filter(
        (item): item is { str: string; hasEOL?: boolean } & typeof item =>
          'str' in item
      );
      const pageText = joinPdfPageItems(textItems);
      if (pageText) {
        pageTexts.push(pageText);
        totalLen += pageText.length + 2;
      }
      page.cleanup();
      if (totalLen >= MAX_KNOWLEDGE_TEXT_LENGTH) {
        break;
      }
    }

    await pdf.cleanup();
    const combined = pageTexts
      .join('\n\n')
      .slice(0, MAX_KNOWLEDGE_TEXT_LENGTH)
      .trim();

    return { text: combined, pageCount };
  } finally {
    await loadingTask.destroy();
  }
}

async function extractTextFromDocxBytes(bytes: ArrayBuffer): Promise<string> {
  const view = new Uint8Array(bytes);
  if (view.length < 2 || view[0] !== 0x50 || view[1] !== 0x4b) {
    throw new Error('文件不是有效的 DOCX 文档');
  }
  const { default: workerUrl } = await import(
    './scheme-parser.worker?worker&url'
  );
  return new Promise<string>((resolve, reject) => {
    const worker = new Worker(new URL(workerUrl, window.location.origin), {
      type: 'module',
    });
    const finish = () => {
      clearTimeout(timer);
      worker.terminate();
    };
    const timer = setTimeout(() => {
      finish();
      reject(new Error('Word 解析超时，请导出为 PDF 或精简图片后重试'));
    }, 30000);
    worker.onmessage = (
      event: MessageEvent<{ text?: string; error?: string }>
    ) => {
      finish();
      if (event.data.error) reject(new Error(event.data.error));
      else resolve(event.data.text ?? '');
    };
    worker.onerror = () => {
      finish();
      reject(new Error('Word 解析失败，请导出为 PDF 或 TXT 后重试'));
    };
    worker.postMessage(bytes, [bytes]);
  });
}

export async function parseKnowledgeDocFile(
  file: File
): Promise<ParsedKnowledgeDoc> {
  const fileType = validateKnowledgeDocFile(file);
  const title = file.name.replace(/\.[^.]+$/, '').slice(0, 100);
  let rawText = '';
  let pageCount: number | undefined;

  if (fileType === 'txt' || fileType === 'md') {
    const bytes = await file.arrayBuffer();
    try {
      rawText = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      throw new Error('文本文件请使用 UTF-8 编码保存后重新上传');
    }
    if (rawText.includes('\0')) {
      throw new Error('文件不是有效的纯文本，请使用 UTF-8 TXT / Markdown');
    }
  } else if (fileType === 'docx') {
    const bytes = await file.arrayBuffer();
    rawText = await extractTextFromDocxBytes(bytes);
  } else {
    const bytes = await file.arrayBuffer();
    const extracted = await extractTextFromPdfBytes(bytes);
    rawText = extracted.text;
    pageCount = extracted.pageCount;
  }

  const trimmed = rawText.trim().slice(0, MAX_KNOWLEDGE_TEXT_LENGTH);
  if (!trimmed) {
    throw new Error(
      fileType === 'pdf'
        ? '未从 PDF 中提取到文字（可能是纯图片扫描件），请转为可选中文字的 PDF 后重试'
        : '未解析到有效文字，请检查文档内容是否为空'
    );
  }

  return {
    title,
    fileName: file.name,
    fileType,
    rawText: trimmed,
    pageCount,
  };
}

export async function renderPdfFirstPageToWebpDataUrl(
  file: File,
  maxDimension = 1400
): Promise<{ imageDataUrl: string; pageCount: number; pdfTextHint: string }> {
  if (typeof document === 'undefined') {
    throw new Error('仅支持在浏览器环境中渲染 PDF 地图');
  }
  const raw = new Uint8Array(await file.arrayBuffer());
  if (
    raw.length < 4 ||
    raw[0] !== 0x25 ||
    raw[1] !== 0x50 ||
    raw[2] !== 0x44 ||
    raw[3] !== 0x46
  ) {
    throw new Error('文件不是有效的 PDF 文档');
  }

  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  if (typeof window !== 'undefined') {
    const { default: workerSrc } = await import(
      'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
    );
    pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
  }

  const loadingTask = pdfjs.getDocument({
    data: raw.slice(),
    useSystemFonts: true,
    verbosity: 0,
  });

  const pdf = await loadingTask.promise;
  try {
    const pageCount = pdf.numPages;
    const page = await pdf.getPage(1);
    try {
      const baseViewport = page.getViewport({ scale: 1 });
      const longest = Math.max(baseViewport.width, baseViewport.height, 1);
      const scale = Math.min(2.5, Math.max(1, maxDimension / longest));
      const viewport = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('无法创建画布上下文以渲染 PDF 地图');

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvasContext: ctx, viewport, canvas }).promise;

      let pdfTextHint = '';
      try {
        const textContent = await page.getTextContent();
        const items = textContent.items.filter(
          (item): item is { str: string; hasEOL?: boolean } & typeof item => 'str' in item
        );
        pdfTextHint = joinPdfPageItems(items).slice(0, 4000);
      } catch {
        pdfTextHint = '';
      }

      let imageDataUrl = canvas.toDataURL('image/webp', 0.85);
      if (!imageDataUrl.startsWith('data:image/webp')) {
        imageDataUrl = canvas.toDataURL('image/jpeg', 0.85);
      }
      if (imageDataUrl.length > 1_100_000) {
        imageDataUrl = canvas.toDataURL('image/webp', 0.7);
      }
      if (imageDataUrl.length > 1_100_000) {
        imageDataUrl = canvas.toDataURL('image/jpeg', 0.65);
      }

      return { imageDataUrl, pageCount, pdfTextHint };
    } finally {
      page.cleanup();
    }
  } finally {
    await loadingTask.destroy();
  }
}
