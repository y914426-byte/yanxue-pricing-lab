export type ExtractedDemandFields = {
  audience?: string;
  peopleCount?: number;
  durationHours?: number;
  startTime?: string;
  seasonOrDate?: string;
  specialConstraints?: string;
};

const CN_DIGIT_MAP: Record<string, number> = {
  零: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

function parseSimpleChineseNumber(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;
  if (/^\d+(?:\.\d+)?$/.test(s)) {
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }

  // 处理诸如 “两个半” -> 2.5
  const halfMatch = s.match(/^([一二两三四五六七八九十]+)个?半$/);
  if (halfMatch) {
    const base = parseSimpleChineseNumber(halfMatch[1]);
    return base !== null ? base + 0.5 : null;
  }

  if (s === '半') return 0.5;
  if (s === '十') return 10;

  let total = 0;
  const hundredIdx = s.indexOf('百');
  let rest = s;
  if (hundredIdx !== -1) {
    const hChar = s.slice(0, hundredIdx);
    const hVal = hChar ? CN_DIGIT_MAP[hChar] : 1;
    if (hVal === undefined) return null;
    total += hVal * 100;
    rest = s.slice(hundredIdx + 1);
    if (rest && /^[一二两三四五六七八九]$/.test(rest)) {
      // 如 “一百二” -> 120
      total += CN_DIGIT_MAP[rest] * 10;
      return total;
    }
  }

  const tenIdx = rest.indexOf('十');
  if (tenIdx !== -1) {
    const tChar = rest.slice(0, tenIdx);
    const tVal = tChar ? CN_DIGIT_MAP[tChar] : 1;
    if (tVal === undefined) return null;
    total += tVal * 10;
    rest = rest.slice(tenIdx + 1);
  }

  rest = rest.replace(/^零+/, '');
  if (rest) {
    const uVal = CN_DIGIT_MAP[rest];
    if (uVal === undefined) return null;
    total += uVal;
  }
  return total > 0 ? total : null;
}

function formatClock(hour: number, minute: number): string {
  const h = Math.max(0, Math.min(23, Math.floor(hour)));
  const m = Math.max(0, Math.min(59, Math.floor(minute)));
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function normalizePeriodHour(period: string | undefined, rawHour: number): number {
  let h = rawHour;
  if (!period) return h;
  if (/下午|午后|晚上|傍晚|晚间/.test(period) && h >= 1 && h <= 11) {
    h += 12;
  } else if (/中午/.test(period) && h >= 1 && h < 11) {
    h += 12;
  }
  return h;
}

function parseClockToken(
  period: string | undefined,
  hourStr: string,
  minuteStr?: string
): { hour: number; minute: number } | null {
  const hour = Number(hourStr);
  if (!Number.isFinite(hour) || hour < 0 || hour > 23) return null;
  let minute = 0;
  if (minuteStr === '半') {
    minute = 30;
  } else if (minuteStr) {
    const m = Number(minuteStr);
    if (!Number.isFinite(m) || m < 0 || m > 59) return null;
    minute = m;
  }
  return {
    hour: normalizePeriodHour(period, hour),
    minute,
  };
}

function extractLabeledLine(text: string, labelPattern: string): string | undefined {
  const regex = new RegExp(
    `(?:^|[\\n\\r；;，,])\\s*(?:${labelPattern})\\s*[:：]\\s*([^\\n\\r；;]+)`,
    'i'
  );
  const m = text.match(regex);
  return m?.[1]?.trim() || undefined;
}

function extractAudience(text: string): string | undefined {
  const labeled = extractLabeledLine(
    text,
    '受众(?:群体)?|面向群体|参与对象|活动对象|对象|客群|人群|参训人员'
  );
  if (labeled) {
    return labeled.slice(0, 60);
  }

  const patterns: RegExp[] = [
    /(?:小学|初中|高中)?[一二三四五六七八九1-6]年级(?:学生|小朋友|同学)?/,
    /小学[低中高]年级(?:学生)?/,
    /幼儿园(?:大班|中班|小班)?(?:小朋友|儿童|幼儿)?/,
    /小学生|初中生|高中生|中学生|大学生|青少年学生|青少年|研学小营员/,
    /(?:亲子家庭|亲子团|亲子)/,
    /(?:老年团|老年人|银发群体|银发团|退休人员)/,
    /(?:(?![年月日号天周名人位来有批了的在想做去与和及])[\u4e00-\u9fa5]){1,6}?(?:公司|企业|单位|机关|党政|党支部|工会|派出所|学校|医院|老师|教师|员工|团队)(?:团建|考察团|培训班|员工|团队|活动)?/,
    /(?:公司|企业|单位|机关|党政|党支部|工会|派出所|学校|医院|老师|教师|员工|团队)(?:团建|考察团|培训班|员工|团队|活动)?/,
    /考察团|研学团|夏令营|冬令营/,
  ];

  for (const pat of patterns) {
    const m = text.match(pat);
    if (m?.[0]) {
      return m[0].trim().slice(0, 60);
    }
  }
  return undefined;
}

function extractPeopleCount(text: string): number | undefined {
  const labeled = extractLabeledLine(text, '参与人数|人数|规模|人数规模|预计人数');
  if (labeled) {
    const numMatch = labeled.match(/([0-9]+|[一二两三四五六七八九十百]+)/);
    if (numMatch?.[1]) {
      const parsed = parseSimpleChineseNumber(numMatch[1]);
      if (parsed !== null && parsed >= 1) {
        return Math.max(1, Math.min(2000, Math.round(parsed)));
      }
    }
  }

  const directMatch = text.match(
    /(?:约|大约|共|一共|合计|大概|预计)?\s*(\d{1,4})\s*(?:名|人|位|个(?:学生|孩子|小朋友|人|员工|老师|游客))/
  );
  if (directMatch?.[1]) {
    const n = Number(directMatch[1]);
    if (Number.isFinite(n) && n >= 1) {
      return Math.max(1, Math.min(2000, Math.round(n)));
    }
  }

  const cnMatch = text.match(
    /(?:约|大约|共|一共|大概|预计|来|接待)?\s*([一二两三四五六七八九十百]{1,5})\s*(?:名|人|位|个(?:学生|孩子|小朋友|人))/
  );
  if (cnMatch?.[1]) {
    const parsed = parseSimpleChineseNumber(cnMatch[1]);
    if (parsed !== null && parsed >= 1) {
      return Math.max(1, Math.min(2000, Math.round(parsed)));
    }
  }

  const familyGroupMatch = text.match(/(\d{1,3})\s*(?:组|对)\s*(?:亲子|家庭)/);
  if (familyGroupMatch?.[1]) {
    const groups = Number(familyGroupMatch[1]);
    if (Number.isFinite(groups) && groups >= 1) {
      return Math.max(1, Math.min(2000, Math.round(groups * 2)));
    }
  }

  return undefined;
}

function extractTimeAndDuration(text: string): {
  startTime?: string;
  durationHours?: number;
} {
  let startTime: string | undefined;
  let durationHours: number | undefined;

  // 1. 显式时间段，如 09:00-12:30 / 上午9点到下午3点 / 9点半至11点半
  const rangeMatch = text.match(
    /(上午|早上|早晨|中午|下午|午后|晚上|傍晚)?\s*(\d{1,2})\s*(?:[:：]\s*(\d{2})|[点时]\s*(半|\d{1,2})?分?)\s*(?:-|~|～|到|至|—)\s*(上午|早上|早晨|中午|下午|午后|晚上|傍晚)?\s*(\d{1,2})\s*(?:[:：]\s*(\d{2})|[点时]\s*(半|\d{1,2})?分?)/
  );
  if (rangeMatch) {
    const sClock = parseClockToken(rangeMatch[1], rangeMatch[2], rangeMatch[3] || rangeMatch[4]);
    const ePeriod = rangeMatch[5] ?? rangeMatch[1];
    const eClock = parseClockToken(ePeriod, rangeMatch[6], rangeMatch[7] || rangeMatch[8]);
    if (sClock && eClock) {
      startTime = formatClock(sClock.hour, sClock.minute);
      const startMin = sClock.hour * 60 + sClock.minute;
      let endMin = eClock.hour * 60 + eClock.minute;
      if (endMin <= startMin && !rangeMatch[5] && eClock.hour <= 12) {
        endMin += 12 * 60;
      }
      if (endMin > startMin) {
        const rawHours = (endMin - startMin) / 60;
        const rounded = Math.round(rawHours * 2) / 2;
        durationHours = Math.max(1, Math.min(72, rounded));
      }
    }
  }

  // 2. 显式时长字段或文本
  if (durationHours === undefined) {
    const labeledDur = extractLabeledLine(text, '活动总时长|活动时长|时长|用时');
    const durTarget = labeledDur || text;
    const numDur = durTarget.match(/(\d+(?:\.\d+)?)\s*(?:个)?(?:小时|h|hr|hrs)/i);
    if (numDur?.[1]) {
      const h = Number(numDur[1]);
      if (Number.isFinite(h) && h > 0) {
        durationHours = Math.max(1, Math.min(72, Math.round(h * 2) / 2));
      }
    } else {
      const cnDur = durTarget.match(/([一二两三四五六七八九十]+(?:个?半)?|半)\s*(?:个)?小时/);
      if (cnDur?.[1]) {
        const h = parseSimpleChineseNumber(cnDur[1]);
        if (h !== null && h > 0) {
          durationHours = Math.max(1, Math.min(72, Math.round(h * 2) / 2));
        }
      }
    }
  }

  if (durationHours === undefined) {
    if (/(?:两天一夜|2天1晚|两日一晚)/.test(text)) durationHours = 12;
    else if (/(?:三天两夜|3天2晚|三日两晚)/.test(text)) durationHours = 24;
    else if (/(?:全天|整天|一天|一日游|1天)/.test(text)) durationHours = 6;
    else if (/(?:半天|半日)/.test(text)) durationHours = 3.5;
  }

  // 3. 开始时间兜底（单个时间点或 上午/下午）
  if (!startTime) {
    const labeledStart = extractLabeledLine(text, '开始时间|集合时间|入园时间|出发时间');
    const startTarget = labeledStart || text;
    const singleClock = startTarget.match(
      /(上午|早上|早晨|中午|下午|午后|晚上|傍晚)?\s*(\d{1,2})\s*(?:[:：]\s*(\d{2})|[点时]\s*(半|\d{1,2})?分?)/
    );
    if (singleClock) {
      const parsed = parseClockToken(
        singleClock[1],
        singleClock[2],
        singleClock[3] || singleClock[4]
      );
      if (parsed) {
        startTime = formatClock(parsed.hour, parsed.minute);
      }
    } else if (/上午|早上|早晨/.test(text)) {
      startTime = '09:00';
    } else if (/下午|午后/.test(text)) {
      startTime = '13:30';
    }
  }

  return { startTime, durationHours };
}

function extractSeasonOrDate(text: string): string | undefined {
  const labeled = extractLabeledLine(text, '季节\\s*/\\s*排期日期|排期日期|活动日期|日期|季节|时间安排');
  if (labeled) {
    return labeled.slice(0, 60);
  }

  const parts: string[] = [];
  const pushUnique = (val: string) => {
    const clean = val.trim();
    if (clean && !parts.includes(clean)) parts.push(clean);
  };

  const seasonMatch = text.match(/(?:春季|春天|夏季|夏天|暑期|秋季|秋天|金秋|冬季|冬天|寒假|暑假|国庆|五一|清明|端午|中秋|元旦)/);
  if (seasonMatch?.[0]) pushUnique(seasonMatch[0]);

  const dateMatch = text.match(
    /(?:\d{4}年\s*)?\d{1,2}月\s*(?:\d{1,2}[日号]?)?|(?:明天|后天|大后天|今天|本周末|下周末|这周末|下周[一二三四五六日天]|周[一二三四五六日天]|星期[一二三四五六日天])/
  );
  if (dateMatch?.[0]) pushUnique(dateMatch[0].replace(/\s+/g, ''));

  const periodMatch = text.match(/上午|下午|全天|半天/);
  if (parts.length > 0 && periodMatch?.[0] && !parts.some((p) => p.includes(periodMatch[0]))) {
    pushUnique(periodMatch[0]);
  } else if (parts.length === 0 && periodMatch?.[0]) {
    pushUnique(periodMatch[0]);
  }

  return parts.length > 0 ? parts.join(' ').slice(0, 60) : undefined;
}

function extractSpecialConstraints(text: string): string | undefined {
  const labeled = extractLabeledLine(text, '特殊限制或落地要求|特殊限制|特殊要求|落地要求|注意事项|备注|禁忌');
  const notes: string[] = [];
  const addNote = (s: string) => {
    const clean = s.trim().replace(/^[，,、；;]+|[，,、；;]+$/g, '');
    if (clean && !notes.some((n) => n.includes(clean) || clean.includes(n))) {
      notes.push(clean);
    }
  };

  if (labeled) addNote(labeled);

  const clauses = text
    .split(/[，,。；;\n\r]+/)
    .map((c) => c.trim())
    .filter(Boolean);

  const constraintKeyword =
    /雨天|下雨|室内备选|备选方案|安全|刀具|镰刀|防滑|防晒|遮阳|低龄|忌口|过敏|清真|素食|预算|人均|含餐|午餐|农家餐|伴手礼|大巴|车位|团建|拓展|不要太累|少走路|拍照|颁证|仪式/;

  for (const clause of clauses) {
    if (constraintKeyword.test(clause) && clause.length <= 60) {
      addNote(clause);
    }
  }

  return notes.length > 0 ? notes.join('；').slice(0, 300) : undefined;
}

export function extractDemandFieldsFromText(rawText: string): ExtractedDemandFields {
  const text = rawText.trim();
  if (!text) return {};

  const audience = extractAudience(text);
  const peopleCount = extractPeopleCount(text);
  const { startTime, durationHours } = extractTimeAndDuration(text);
  const seasonOrDate = extractSeasonOrDate(text);
  const specialConstraints = extractSpecialConstraints(text);

  return {
    ...(audience ? { audience } : {}),
    ...(peopleCount !== undefined ? { peopleCount } : {}),
    ...(durationHours !== undefined ? { durationHours } : {}),
    ...(startTime ? { startTime } : {}),
    ...(seasonOrDate ? { seasonOrDate } : {}),
    ...(specialConstraints ? { specialConstraints } : {}),
  };
}
