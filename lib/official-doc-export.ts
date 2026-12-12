/**
 * 研学方案国标公文排版与 Word/打印导出工具（客户端与服务端共用）
 * 严格遵循 GB/T 9704 党政机关公文格式要求：
 * - A4 (210mm x 297mm)，页边距 上3.7cm 下3.5cm 左2.8cm 右2.6cm
 * - 版心约 22行/页、28字/行，正文固定行距 28pt，标题行距 35pt
 * - 公文标题：二号 (22pt) 小标宋体居中
 * - 正文：三号 (16pt) 仿宋_GB2312，首行缩进 2 字符；英文数字 Times New Roman
 * - 一级标题“一、”：三号黑体；二级“（一）”：三号楷体_GB2312；三级“1.”：三号仿宋_GB2312 加粗；四级“（1）”：三号仿宋_GB2312
 */

export type DocParagraphNode = {
  level: 'h1' | 'h2' | 'h3' | 'h4' | 'body';
  text: string;
};

export type PlanScheduleStep = {
  timeRange: string;
  duration: string;
  activityName: string;
  location: string;
  goalAndContent: string;
  supportNotes: string;
};

export type PlanMaterialItem = {
  name: string;
  qty: string;
  note: string;
};

export type PlanKnowledgeSource = {
  id: string;
  scope: 'park_resource' | 'internal_case' | 'external_reference';
  title: string;
  adaptationNote: string;
};

export type OfficialStudyPlan = {
  id?: string;
  docTitle: string;
  subtitle: string;
  meta: {
    audience: string;
    peopleCount: number;
    totalDuration: string;
    seasonOrDate: string;
    parkLocation: string;
  };
  sections: DocParagraphNode[];
  schedule: PlanScheduleStep[];
  materials: PlanMaterialItem[];
  safetyPlan: string[];
  landingChecks: string[];
  knowledgeSources: PlanKnowledgeSource[];
  generationMode?: 'openai' | 'smart_engine';
  createdAt?: string;
};

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * 将文本中的数字、英文单词、常见符号（如 - / : %）包裹为 Times New Roman 字体
 */
export function wrapLatinWithTimesNewRoman(rawText: string): string {
  const escaped = escapeHtml(rawText);
  return escaped.replace(/([A-Za-z0-9]+(?:[.:/-][A-Za-z0-9]+)*%?)/g, (match) => {
    return `<span style="font-family: 'Times New Roman', serif;">${match}</span>`;
  });
}

function renderNodeHtml(node: DocParagraphNode): string {
  const content = wrapLatinWithTimesNewRoman(node.text);
  if (node.level === 'h1') {
    return `<p style="margin: 0; padding: 0; text-indent: 2em; line-height: 28pt; font-size: 16pt; font-family: 'SimHei', '黑体', 'Heiti SC', sans-serif; font-weight: normal; mso-line-height-rule: exactly;">${content}</p>`;
  }
  if (node.level === 'h2') {
    return `<p style="margin: 0; padding: 0; text-indent: 2em; line-height: 28pt; font-size: 16pt; font-family: '楷体_GB2312', 'KaiTi_GB2312', '楷体', 'KaiTi', serif; font-weight: normal; mso-line-height-rule: exactly;">${content}</p>`;
  }
  if (node.level === 'h3') {
    return `<p style="margin: 0; padding: 0; text-indent: 2em; line-height: 28pt; font-size: 16pt; font-family: '仿宋_GB2312', 'FangSong_GB2312', '仿宋', 'FangSong', serif; font-weight: bold; mso-line-height-rule: exactly;">${content}</p>`;
  }
  if (node.level === 'h4') {
    return `<p style="margin: 0; padding: 0; text-indent: 2em; line-height: 28pt; font-size: 16pt; font-family: '仿宋_GB2312', 'FangSong_GB2312', '仿宋', 'FangSong', serif; font-weight: normal; mso-line-height-rule: exactly;">${content}</p>`;
  }
  return `<p style="margin: 0; padding: 0; text-indent: 2em; line-height: 28pt; font-size: 16pt; font-family: '仿宋_GB2312', 'FangSong_GB2312', '仿宋', 'FangSong', serif; font-weight: normal; mso-line-height-rule: exactly; text-align: justify;">${content}</p>`;
}

/**
 * 将结构化研学方案渲染为符合国标公文 A4 规范的完整 HTML（兼顾网页仿真预览、打印与 Word .doc 导出）
 */
export function renderOfficialDocHtml(plan: OfficialStudyPlan, forWord = false): string {
  const titleHtml = wrapLatinWithTimesNewRoman(plan.docTitle);
  const bodyNodes = (plan.sections || []).map(renderNodeHtml).join('\n');

  const scheduleRows = (plan.schedule || [])
    .map(
      (step, idx) => `
      <tr>
        <td style="border: 1pt solid #000000; padding: 4pt 5pt; text-align: center; font-size: 12pt; line-height: 20pt; font-family: 'Times New Roman', '仿宋_GB2312', serif;">${idx + 1}</td>
        <td style="border: 1pt solid #000000; padding: 4pt 5pt; text-align: center; font-size: 12pt; line-height: 20pt; font-family: 'Times New Roman', '仿宋_GB2312', serif;">${wrapLatinWithTimesNewRoman(step.timeRange)}<br/>(${wrapLatinWithTimesNewRoman(step.duration)})</td>
        <td style="border: 1pt solid #000000; padding: 4pt 5pt; font-size: 12pt; line-height: 20pt; font-family: '仿宋_GB2312', '仿宋', serif;"><strong>${wrapLatinWithTimesNewRoman(step.activityName)}</strong><br/>${wrapLatinWithTimesNewRoman(step.goalAndContent)}</td>
        <td style="border: 1pt solid #000000; padding: 4pt 5pt; font-size: 12pt; line-height: 20pt; font-family: '仿宋_GB2312', '仿宋', serif;">${wrapLatinWithTimesNewRoman(step.location)}</td>
        <td style="border: 1pt solid #000000; padding: 4pt 5pt; font-size: 12pt; line-height: 20pt; font-family: '仿宋_GB2312', '仿宋', serif;">${wrapLatinWithTimesNewRoman(step.supportNotes)}</td>
      </tr>`
    )
    .join('\n');

  const materialRows = (plan.materials || [])
    .map(
      (m, idx) => `
      <tr>
        <td style="border: 1pt solid #000000; padding: 4pt 5pt; text-align: center; font-size: 12pt; line-height: 20pt; font-family: 'Times New Roman', serif;">${idx + 1}</td>
        <td style="border: 1pt solid #000000; padding: 4pt 5pt; font-size: 12pt; line-height: 20pt; font-family: '仿宋_GB2312', '仿宋', serif;">${wrapLatinWithTimesNewRoman(m.name)}</td>
        <td style="border: 1pt solid #000000; padding: 4pt 5pt; text-align: center; font-size: 12pt; line-height: 20pt; font-family: '仿宋_GB2312', '仿宋', serif;">${wrapLatinWithTimesNewRoman(m.qty)}</td>
        <td style="border: 1pt solid #000000; padding: 4pt 5pt; font-size: 12pt; line-height: 20pt; font-family: '仿宋_GB2312', '仿宋', serif;">${wrapLatinWithTimesNewRoman(m.note)}</td>
      </tr>`
    )
    .join('\n');

  const wordAttrs = forWord
    ? `xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"`
    : '';

  const wordXml = forWord
    ? `<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom><w:DoNotOptimizeForBrowser/></w:WordDocument></xml><![endif]-->`
    : '';

  return `<!DOCTYPE html>
<html lang="zh-CN" ${wordAttrs}>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(plan.docTitle)}</title>
  ${wordXml}
  <style>
    @page {
      size: A4 portrait;
      margin: 3.7cm 2.6cm 3.5cm 2.8cm;
      mso-page-orientation: portrait;
    }
    @page Section1 {
      size: 210mm 297mm;
      margin: 3.7cm 2.6cm 3.5cm 2.8cm;
      mso-header-margin: 1.5cm;
      mso-footer-margin: 1.75cm;
      mso-gutter-margin: 0cm;
    }
    div.Section1 {
      page: Section1;
    }
    body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #000000;
      font-family: '仿宋_GB2312', 'FangSong_GB2312', '仿宋', 'FangSong', 'Times New Roman', serif;
      font-size: 16pt;
      line-height: 28pt;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 8pt;
      margin-bottom: 12pt;
    }
    th, td {
      word-break: break-word;
    }
    @media print {
      body {
        -webkit-print-color-adjust: exact;
      }
      .no-print {
        display: none !important;
      }
    }
  </style>
</head>
<body>
  <div class="Section1" style="max-width: 156mm; margin: 0 auto;">
    <!-- 公文标题：二号 (22pt) 小标宋体，居中排列，行距 35pt -->
    <h1 style="margin: 0 0 18pt 0; padding: 0; text-align: center; font-size: 22pt; line-height: 35pt; font-family: '方正小标宋简体', 'FZXiaoBiaoSong-B05S', '小标宋体', 'SimSun', 'Times New Roman', serif; font-weight: normal; mso-line-height-rule: exactly;">
      ${titleHtml}
    </h1>

    <!-- 公文主正文（含一、/（一）/1./（1）各级标题与首行缩进正文） -->
    ${bodyNodes}

    <!-- 附件1：可落地时间轴与园区点位排程表 -->
    ${
      scheduleRows
        ? `
    <p style="margin: 16pt 0 6pt 0; text-indent: 0; line-height: 28pt; font-size: 16pt; font-family: 'SimHei', '黑体', sans-serif; mso-line-height-rule: exactly;">
      附件<span style="font-family: 'Times New Roman', serif;">1</span>：活动实施时间轴与园区落地安排表
    </p>
    <table>
      <thead>
        <tr>
          <th style="border: 1pt solid #000000; padding: 4pt 5pt; width: 32pt; font-size: 12pt; font-family: 'SimHei', '黑体', sans-serif;">序号</th>
          <th style="border: 1pt solid #000000; padding: 4pt 5pt; width: 92pt; font-size: 12pt; font-family: 'SimHei', '黑体', sans-serif;">时段与时长</th>
          <th style="border: 1pt solid #000000; padding: 4pt 5pt; font-size: 12pt; font-family: 'SimHei', '黑体', sans-serif;">环节内容与教学目标</th>
          <th style="border: 1pt solid #000000; padding: 4pt 5pt; width: 85pt; font-size: 12pt; font-family: 'SimHei', '黑体', sans-serif;">园区落地场地</th>
          <th style="border: 1pt solid #000000; padding: 4pt 5pt; width: 95pt; font-size: 12pt; font-family: 'SimHei', '黑体', sans-serif;">落地保障与人员</th>
        </tr>
      </thead>
      <tbody>
        ${scheduleRows}
      </tbody>
    </table>`
        : ''
    }

    <!-- 附件2：现场物资与教具准备清单 -->
    ${
      materialRows
        ? `
    <p style="margin: 16pt 0 6pt 0; text-indent: 0; line-height: 28pt; font-size: 16pt; font-family: 'SimHei', '黑体', sans-serif; mso-line-height-rule: exactly;">
      附件<span style="font-family: 'Times New Roman', serif;">2</span>：现场物资与教具配置清单
    </p>
    <table>
      <thead>
        <tr>
          <th style="border: 1pt solid #000000; padding: 4pt 5pt; width: 36pt; font-size: 12pt; font-family: 'SimHei', '黑体', sans-serif;">序号</th>
          <th style="border: 1pt solid #000000; padding: 4pt 5pt; font-size: 12pt; font-family: 'SimHei', '黑体', sans-serif;">物资名称</th>
          <th style="border: 1pt solid #000000; padding: 4pt 5pt; width: 80pt; font-size: 12pt; font-family: 'SimHei', '黑体', sans-serif;">配置数量</th>
          <th style="border: 1pt solid #000000; padding: 4pt 5pt; font-size: 12pt; font-family: 'SimHei', '黑体', sans-serif;">用途及核验说明</th>
        </tr>
      </thead>
      <tbody>
        ${materialRows}
      </tbody>
    </table>`
        : ''
    }
  </div>
</body>
</html>`;
}

/**
 * 浏览器端：导出严格符合公文 A4 排版的 Word (.doc) 文件
 */
export function downloadOfficialWordDoc(plan: OfficialStudyPlan): void {
  const html = renderOfficialDocHtml(plan, true);
  const blob = new Blob(['\ufeff', html], {
    type: 'application/msword;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeName = (plan.docTitle || '研学方案').replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);
  link.href = url;
  link.download = `${safeName}.doc`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * 浏览器端：打开 A4 标准公文排版打印/另存 PDF 窗口
 */
export function printOfficialDoc(plan: OfficialStudyPlan): void {
  const html = renderOfficialDocHtml(plan, false);
  const win = window.open('', '_blank', 'width=900,height=1000');
  if (!win) {
    alert('浏览器拦截了弹出窗口，请允许弹窗后重试打印。');
    return;
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
  setTimeout(() => {
    win.focus();
    win.print();
  }, 300);
}
