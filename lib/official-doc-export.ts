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

export type PlanExportVariant = 'client' | 'staff';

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

export type PlanCostItem = {
  item: string;
  unitPrice: string;
  qty: string;
  subtotal: number;
  source: string;
};

export type PlanPricingEstimate = {
  perPersonCost: number;
  totalCost: number;
  suggestedPricePerPerson: number;
  suggestedTotalPrice: number;
  grossMarginHint: string;
  costBreakdown: PlanCostItem[];
  clientPriceIncludes: string;
  pricingNotes: string;
};

export type PlanKnowledgeSource = {
  id: string;
  scope: 'park_resource' | 'internal_case' | 'external_reference' | 'cost_pricing';
  title: string;
  adaptationNote: string;
};

export type PlanMapWaypoint = {
  id: string;
  x: number;
  y: number;
};

export type PlanMapRouteStyle = 'polyline' | 'smooth';

export type PlanMapLabelPosition = 'right' | 'left' | 'top' | 'bottom';

export type PlanMapMarker = {
  id: string;
  order: number;
  x: number;
  y: number;
  timeRange: string;
  duration: string;
  activityName: string;
  location: string;
  note?: string;
  /** 标签相对圆点的方位（用于避免遮挡相邻点位或底图道路） */
  labelPos?: PlanMapLabelPosition;
  /** 标签中心相对点位圆心的自由偏移（百分比，优先于 labelPos） */
  labelOffsetX?: number;
  labelOffsetY?: number;
  /** 从当前点位到下一顺序点位之间的折线中间拐点（百分比坐标 0-100） */
  waypointsToNext?: PlanMapWaypoint[];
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
  backupPlan?: string[];
  staffExecutionNotes?: string[];
  pricingEstimate?: PlanPricingEstimate;
  mapRouteMarkers?: PlanMapMarker[];
  mapRouteStyle?: PlanMapRouteStyle;
  rainyMapRouteMarkers?: PlanMapMarker[];
  rainyMapRouteStyle?: PlanMapRouteStyle;
  routeMapImageDataUrl?: string;
  rainyRouteMapImageDataUrl?: string;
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
 * variant = 'client'：给客户看的方案（线路亮点、时间轴、园区点位、备选方案、对外参考报价；不含内部物资采购清单及内部成本）
 * variant = 'staff'：给工作人员看的内部执行与成本手册（执行分工、安全应急、现场物资清单、预估成本与对外报价测算）
 */
export function renderOfficialDocHtml(
  plan: OfficialStudyPlan,
  forWord = false,
  variant: PlanExportVariant = 'client'
): string {
  const isStaff = variant === 'staff';
  const docHeading = isStaff
    ? `${plan.docTitle}（内部执行与成本手册）`
    : plan.docTitle;
  const titleHtml = wrapLatinWithTimesNewRoman(docHeading);

  const thBase =
    "border: 1pt solid #000000; background-color: #f2f4f3; padding: 5pt 4pt; text-align: center; vertical-align: middle; font-size: 10.5pt; line-height: 16pt; font-family: 'SimHei', '黑体', sans-serif; font-weight: bold; mso-line-height-rule: exactly;";
  const tdCenter =
    "border: 1pt solid #000000; padding: 5pt 4pt; text-align: center; vertical-align: middle; font-size: 10.5pt; line-height: 16pt; font-family: '仿宋_GB2312', '仿宋', 'Times New Roman', serif; mso-line-height-rule: exactly;";
  const tdContent =
    "border: 1pt solid #000000; padding: 5pt 6pt; text-align: justify; vertical-align: top; font-size: 10.5pt; line-height: 17pt; font-family: '仿宋_GB2312', '仿宋', 'Times New Roman', serif; mso-line-height-rule: exactly;";

  const backupList = (plan.backupPlan || []).filter(Boolean);
  const staffNotes = (plan.staffExecutionNotes || []).filter(Boolean);
  const pricing = plan.pricingEstimate;

  let bodyNodes = '';
  if (!isStaff) {
    const clientNodes: DocParagraphNode[] = [...(plan.sections || [])];
    if (backupList.length > 0) {
      clientNodes.push({ level: 'h1', text: '备选方案与天气应急预案' });
      backupList.forEach((b, i) => {
        clientNodes.push({ level: 'body', text: `${i + 1}. ${b}` });
      });
    }
    if (pricing && pricing.suggestedPricePerPerson > 0) {
      clientNodes.push({ level: 'h1', text: '活动参考报价说明' });
      clientNodes.push({
        level: 'body',
        text: `本次活动对外参考报价为每人 ${pricing.suggestedPricePerPerson} 元，按 ${plan.meta?.peopleCount || 0} 人计参考总价 ${pricing.suggestedTotalPrice} 元（具体以最终确认人数与服务菜单为准）。费用包含：${pricing.clientPriceIncludes || '园区场地使用、导师带队讲解、课程材料与安全保障'}。`,
      });
    }
    bodyNodes = clientNodes.map(renderNodeHtml).join('\n');
  } else {
    const staffNodes: DocParagraphNode[] = [
      {
        level: 'body',
        text: `本手册供园区带队导师、库房备货及统筹执行人员使用。活动对象：${plan.meta?.audience || '研学团队'}；预计人数：${plan.meta?.peopleCount || 0}人；总时长：${plan.meta?.totalDuration || ''}；排期：${plan.meta?.seasonOrDate || '近期'}；主场地：${plan.meta?.parkLocation || '苏州江南农耕文化园'}。`,
      },
      { level: 'h1', text: '一、线路执行与现场分工要点' },
      ...staffNotes.map((n, i) => ({ level: 'body' as const, text: `${i + 1}. ${n}` })),
      ...(plan.landingChecks || []).map((c) => ({ level: 'body' as const, text: `核验要点：${c}` })),
      { level: 'h1', text: '二、安全防控、备选切换与应急处置' },
      ...(plan.safetyPlan || []).map((s, i) => ({ level: 'body' as const, text: `${i + 1}. ${s}` })),
      ...backupList.map((b, i) => ({ level: 'body' as const, text: `备选预案${i + 1}：${b}` })),
    ];
    bodyNodes = staffNodes.map(renderNodeHtml).join('\n');
  }

  const scheduleRows = (plan.schedule || [])
    .map(
      (step, idx) => `
      <tr style="page-break-inside: avoid; break-inside: avoid;">
        <td width="7%" style="${tdCenter} font-family: 'Times New Roman', '仿宋_GB2312', serif; white-space: nowrap;">${idx + 1}</td>
        <td width="15%" style="${tdCenter} font-family: 'Times New Roman', '仿宋_GB2312', serif;">${wrapLatinWithTimesNewRoman(step.timeRange)}<br/>（${wrapLatinWithTimesNewRoman(step.duration)}）</td>
        <td width="46%" style="${tdContent}"><div style="font-weight: bold; margin-bottom: 2pt;">${wrapLatinWithTimesNewRoman(step.activityName)}</div><div>${wrapLatinWithTimesNewRoman(step.goalAndContent)}</div></td>
        <td width="${isStaff ? '14%' : '16%'}" style="${tdCenter}">${wrapLatinWithTimesNewRoman(step.location)}</td>
        <td width="${isStaff ? '18%' : '16%'}" style="${tdContent}">${wrapLatinWithTimesNewRoman(
          isStaff
            ? step.supportNotes
            : step.supportNotes.replace(/主导师.*?随队。?/g, '园区专业导师全程带队').slice(0, 48) || '园区专业导师全程护航'
        )}</td>
      </tr>`
    )
    .join('\n');

  const materialRows = isStaff
    ? (plan.materials || [])
        .map(
          (m, idx) => `
      <tr style="page-break-inside: avoid; break-inside: avoid;">
        <td width="7%" style="${tdCenter} font-family: 'Times New Roman', serif; white-space: nowrap;">${idx + 1}</td>
        <td width="23%" style="${tdCenter} font-weight: bold; text-align: left; padding-left: 6pt;">${wrapLatinWithTimesNewRoman(m.name)}</td>
        <td width="15%" style="${tdCenter}">${wrapLatinWithTimesNewRoman(m.qty)}</td>
        <td width="55%" style="${tdContent}">${wrapLatinWithTimesNewRoman(m.note)}</td>
      </tr>`
        )
        .join('\n')
    : '';

  const clientPriceRows =
    !isStaff && pricing && pricing.suggestedPricePerPerson > 0
      ? `
      <tr style="page-break-inside: avoid; break-inside: avoid;">
        <td width="7%" style="${tdCenter} font-family: 'Times New Roman', serif; white-space: nowrap;">1</td>
        <td width="25%" style="${tdCenter} font-weight: bold; text-align: left; padding-left: 6pt;">研学课程与活动套票</td>
        <td width="18%" style="${tdCenter}">¥${wrapLatinWithTimesNewRoman(String(pricing.suggestedPricePerPerson))}/人</td>
        <td width="50%" style="${tdContent}">按 ${wrapLatinWithTimesNewRoman(String(plan.meta?.peopleCount || 0))} 人计参考总价 ¥${wrapLatinWithTimesNewRoman(String(pricing.suggestedTotalPrice))}；包含：${wrapLatinWithTimesNewRoman(pricing.clientPriceIncludes || '场地、导师带队、课程体验材料及保险保障')}</td>
      </tr>`
      : '';

  const staffCostRows =
    isStaff && pricing
      ? [
          ...(pricing.costBreakdown || []).map(
            (c, idx) => `
      <tr style="page-break-inside: avoid; break-inside: avoid;">
        <td width="7%" style="${tdCenter} font-family: 'Times New Roman', serif; white-space: nowrap;">${idx + 1}</td>
        <td width="23%" style="${tdCenter} font-weight: bold; text-align: left; padding-left: 6pt;">${wrapLatinWithTimesNewRoman(c.item)}</td>
        <td width="14%" style="${tdCenter}">${wrapLatinWithTimesNewRoman(c.unitPrice)}</td>
        <td width="12%" style="${tdCenter}">${wrapLatinWithTimesNewRoman(c.qty)}</td>
        <td width="14%" style="${tdCenter}">¥${wrapLatinWithTimesNewRoman(String(c.subtotal))}</td>
        <td width="30%" style="${tdContent}">${wrapLatinWithTimesNewRoman(c.source)}</td>
      </tr>`
          ),
          `<tr style="page-break-inside: avoid; break-inside: avoid; background-color: #f8f9f8;">
        <td colspan="4" style="${tdCenter} font-weight: bold; text-align: right; padding-right: 8pt;">合计测算（参考毛利：${wrapLatinWithTimesNewRoman(pricing.grossMarginHint)}）</td>
        <td width="14%" style="${tdCenter} font-weight: bold;">¥${wrapLatinWithTimesNewRoman(String(pricing.totalCost))}</td>
        <td width="30%" style="${tdContent}">人均成本 ¥${wrapLatinWithTimesNewRoman(String(pricing.perPersonCost))} ｜ 建议对外售价 ¥${wrapLatinWithTimesNewRoman(String(pricing.suggestedPricePerPerson))}/人（总价 ¥${wrapLatinWithTimesNewRoman(String(pricing.suggestedTotalPrice))}）</td>
      </tr>`,
        ].join('\n')
      : '';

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
  <title>${escapeHtml(docHeading)}</title>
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
      table-layout: fixed;
      margin-top: 8pt;
      margin-bottom: 14pt;
      border: 1pt solid #000000;
    }
    tr {
      page-break-inside: avoid;
      break-inside: avoid;
    }
    th, td {
      word-break: break-word;
      overflow-wrap: break-word;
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

    <!-- 公文主正文 -->
    ${bodyNodes}

    <!-- 附图：园区研学路线与点位动线标注图（支持晴天主线 + 雨天室内线双图） -->
    ${[
      {
        url: plan.routeMapImageDataUrl,
        heading: '附图：园区研学路线与点位动线标注图',
        alt: '园区研学路线与点位动线标注图',
      },
      {
        url: plan.rainyRouteMapImageDataUrl,
        heading: '附图（雨天备选）：园区研学雨天室内动线标注图',
        alt: '园区研学雨天室内动线标注图',
      },
    ]
      .filter((item) => item.url && item.url.startsWith('data:image/'))
      .map(
        (item) => `
    <p style="margin: 16pt 0 6pt 0; text-indent: 0; line-height: 28pt; font-size: 16pt; font-family: 'SimHei', '黑体', sans-serif; mso-line-height-rule: exactly;">
      ${item.heading}
    </p>
    <div style="margin: 6pt 0 12pt 0; text-align: center; page-break-inside: avoid; break-inside: avoid;">
      <img src="${escapeHtml(item.url!)}" alt="${item.alt}" style="width: 100%; max-width: 156mm; height: auto; border: 1pt solid #000000; display: block; margin: 0 auto;" />
    </div>`
      )
      .join('')}

    <!-- 附件1：可落地时间轴与园区点位排程表 -->
    ${
      scheduleRows
        ? `
    <p style="margin: 16pt 0 6pt 0; text-indent: 0; line-height: 28pt; font-size: 16pt; font-family: 'SimHei', '黑体', sans-serif; mso-line-height-rule: exactly;">
      附件<span style="font-family: 'Times New Roman', serif;">1</span>：${isStaff ? '活动实施时间轴与现场执行分工表' : '活动实施时间轴与园区落地安排表'}
    </p>
    <table width="100%" cellspacing="0" cellpadding="0" style="width: 100%; border-collapse: collapse; table-layout: fixed;">
      <colgroup>
        <col style="width: 7%;" />
        <col style="width: 15%;" />
        <col style="width: 46%;" />
        <col style="width: ${isStaff ? '14%' : '16%'};" />
        <col style="width: ${isStaff ? '18%' : '16%'};" />
      </colgroup>
      <thead>
        <tr>
          <th width="7%" style="${thBase} white-space: nowrap;">序号</th>
          <th width="15%" style="${thBase}">时段与时长</th>
          <th width="46%" style="${thBase}">${isStaff ? '环节执行内容与目标' : '环节内容与教学目标'}</th>
          <th width="${isStaff ? '14%' : '16%'}" style="${thBase}">${isStaff ? '落地场地' : '园区点位'}</th>
          <th width="${isStaff ? '18%' : '16%'}" style="${thBase}">${isStaff ? '保障与人员分工' : '温馨提示'}</th>
        </tr>
      </thead>
      <tbody>
        ${scheduleRows}
      </tbody>
    </table>`
        : ''
    }

    <!-- 客户版附件2：对外参考报价汇总表 -->
    ${
      clientPriceRows
        ? `
    <p style="margin: 16pt 0 6pt 0; text-indent: 0; line-height: 28pt; font-size: 16pt; font-family: 'SimHei', '黑体', sans-serif; mso-line-height-rule: exactly;">
      附件<span style="font-family: 'Times New Roman', serif;">2</span>：活动参考报价汇总表
    </p>
    <table width="100%" cellspacing="0" cellpadding="0" style="width: 100%; border-collapse: collapse; table-layout: fixed;">
      <colgroup>
        <col style="width: 7%;" />
        <col style="width: 25%;" />
        <col style="width: 18%;" />
        <col style="width: 50%;" />
      </colgroup>
      <thead>
        <tr>
          <th width="7%" style="${thBase} white-space: nowrap;">序号</th>
          <th width="25%" style="${thBase}">报价项目</th>
          <th width="18%" style="${thBase}">参考标准</th>
          <th width="50%" style="${thBase}">费用包含与说明</th>
        </tr>
      </thead>
      <tbody>
        ${clientPriceRows}
      </tbody>
    </table>`
        : ''
    }

    <!-- 工作人员执行版附件2：现场物资与教具准备清单 -->
    ${
      materialRows
        ? `
    <p style="margin: 16pt 0 6pt 0; text-indent: 0; line-height: 28pt; font-size: 16pt; font-family: 'SimHei', '黑体', sans-serif; mso-line-height-rule: exactly;">
      附件<span style="font-family: 'Times New Roman', serif;">2</span>：现场物资与教具配置清单
    </p>
    <table width="100%" cellspacing="0" cellpadding="0" style="width: 100%; border-collapse: collapse; table-layout: fixed;">
      <colgroup>
        <col style="width: 7%;" />
        <col style="width: 23%;" />
        <col style="width: 15%;" />
        <col style="width: 55%;" />
      </colgroup>
      <thead>
        <tr>
          <th width="7%" style="${thBase} white-space: nowrap;">序号</th>
          <th width="23%" style="${thBase}">物资名称</th>
          <th width="15%" style="${thBase}">配置数量</th>
          <th width="55%" style="${thBase}">用途及领用核验说明</th>
        </tr>
      </thead>
      <tbody>
        ${materialRows}
      </tbody>
    </table>`
        : ''
    }

    <!-- 工作人员执行版附件3：预估成本与对外报价测算表 -->
    ${
      staffCostRows
        ? `
    <p style="margin: 16pt 0 6pt 0; text-indent: 0; line-height: 28pt; font-size: 16pt; font-family: 'SimHei', '黑体', sans-serif; mso-line-height-rule: exactly;">
      附件<span style="font-family: 'Times New Roman', serif;">3</span>：预估成本与对外报价测算表
    </p>
    <table width="100%" cellspacing="0" cellpadding="0" style="width: 100%; border-collapse: collapse; table-layout: fixed;">
      <colgroup>
        <col style="width: 7%;" />
        <col style="width: 23%;" />
        <col style="width: 14%;" />
        <col style="width: 12%;" />
        <col style="width: 14%;" />
        <col style="width: 30%;" />
      </colgroup>
      <thead>
        <tr>
          <th width="7%" style="${thBase} white-space: nowrap;">序号</th>
          <th width="23%" style="${thBase}">成本项目</th>
          <th width="14%" style="${thBase}">单价/口径</th>
          <th width="12%" style="${thBase}">数量</th>
          <th width="14%" style="${thBase}">预估小计</th>
          <th width="30%" style="${thBase}">定价依据与说明</th>
        </tr>
      </thead>
      <tbody>
        ${staffCostRows}
      </tbody>
    </table>
    ${
      pricing?.pricingNotes
        ? `<p style="margin: 6pt 0 0 0; text-indent: 0; font-size: 12pt; line-height: 20pt; font-family: '仿宋_GB2312', '仿宋', serif;">测算说明：${wrapLatinWithTimesNewRoman(pricing.pricingNotes)}</p>`
        : ''
    }`
        : ''
    }
  </div>
</body>
</html>`;
}

/**
 * 浏览器端：导出严格符合公文 A4 排版的 Word (.doc) 文件
 */
export function downloadOfficialWordDoc(
  plan: OfficialStudyPlan,
  variant: PlanExportVariant = 'client'
): void {
  const html = renderOfficialDocHtml(plan, true, variant);
  const blob = new Blob(['\ufeff', html], {
    type: 'application/msword;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeName = (plan.docTitle || '研学方案').replace(/[\\/:*?"<>|]/g, '_').slice(0, 56);
  const suffix = variant === 'staff' ? '执行版' : '客户版';
  link.href = url;
  link.download = `${safeName}-${suffix}.doc`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * 浏览器端：打开 A4 标准公文排版打印/另存 PDF 窗口
 */
export function printOfficialDoc(
  plan: OfficialStudyPlan,
  variant: PlanExportVariant = 'client'
): void {
  const html = renderOfficialDocHtml(plan, false, variant);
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
