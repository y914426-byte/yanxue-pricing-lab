import assert from 'node:assert/strict';
import {
  MAX_KNOWLEDGE_FILE_BYTES,
  extractTextFromPdfBytes,
  parseKnowledgeDocFile,
  validateKnowledgeDocFile,
} from '../lib/knowledge-doc-parser.ts';

// 1. 文件类型与 30MB 容量校验测试
assert.equal(
  validateKnowledgeDocFile({ name: '研学线路方案.pdf', size: 18 * 1024 * 1024 }),
  'pdf'
);
assert.equal(
  validateKnowledgeDocFile({ name: '永联村考察一日游.DOCX', size: 12 * 1024 * 1024 }),
  'docx',
  '应支持超过 5MB（如 12MB）的 Word 文档'
);
assert.equal(
  validateKnowledgeDocFile({ name: 'note.md', size: 1024 }),
  'md'
);
assert.throws(
  () => validateKnowledgeDocFile({ name: 'huge.pdf', size: MAX_KNOWLEDGE_FILE_BYTES + 1 }),
  /30 MB/
);
assert.throws(
  () => validateKnowledgeDocFile({ name: 'empty.pdf', size: 0 }),
  /为空/
);
assert.throws(
  () => validateKnowledgeDocFile({ name: 'table.xlsx', size: 1024 }),
  /仅支持/
);

// 2. 构造最小有效 PDF（含 ASCII 文本流）验证 pdfjs-dist 提取文字
function buildSamplePdfBytes(text) {
  const escaped = text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const streamContent = `BT\n/F1 12 Tf\n72 720 Td\n(${escaped}) Tj\nET\n`;
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamContent, 'utf8')} >>\nstream\n${streamContent}endstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(pdf, 'utf8'));
}

const pdfBytes = buildSamplePdfBytes('Yonglian Study Tour Day 1');
const pdfResult = await extractTextFromPdfBytes(pdfBytes);
assert.equal(pdfResult.pageCount, 1);
assert.ok(
  pdfResult.text.includes('Yonglian Study Tour Day 1'),
  `应成功提取 PDF 文本，实际得到: ${pdfResult.text}`
);

const parsedPdfFile = await parseKnowledgeDocFile(
  new File([pdfBytes], '永联研学指南.pdf', { type: 'application/pdf' })
);
assert.equal(parsedPdfFile.title, '永联研学指南');
assert.equal(parsedPdfFile.fileType, 'pdf');
assert.equal(parsedPdfFile.pageCount, 1);
assert.ok(parsedPdfFile.rawText.includes('Yonglian Study Tour Day 1'));

// 3. Markdown / TXT 解析与非法 PDF 魔数拦截
const parsedMd = await parseKnowledgeDocFile(
  new File(['# 春日农耕路线\n上午插秧，下午窑烤小披萨'], '春日路线.md', {
    type: 'text/markdown',
  })
);
assert.equal(parsedMd.fileType, 'md');
assert.ok(parsedMd.rawText.includes('窑烤小披萨'));

await assert.rejects(
  () => extractTextFromPdfBytes(new Uint8Array([1, 2, 3, 4])),
  /有效的 PDF/
);

console.log('Passed: knowledge doc parser validation (30MB PDF/DOCX), PDF text extraction, and MD/TXT parsing.');
