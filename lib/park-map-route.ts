import type { OfficialStudyPlan, PlanMapMarker } from '@/lib/official-doc-export';

export type ParkMapZoneCoord = {
  title: string;
  content?: string;
  adjacentZones?: string;
  x?: number;
  y?: number;
};

export type ParkMapSource = {
  mapName: string;
  imageDataUrl: string;
  overallLayoutSummary?: string;
  zones: ParkMapZoneCoord[];
};

function clampCoord(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(val * 10) / 10));
}

function twoCharTokens(text: string): string[] {
  const clean = text.replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, '').toLowerCase();
  const tokens: string[] = [];
  for (let i = 0; i < clean.length - 1; i += 1) {
    tokens.push(clean.slice(i, i + 2));
  }
  return tokens;
}

/**
 * 根据分区自带坐标或文本方位描述（如“北门”“东侧”“中部”）推断点位百分比坐标 (0-100)
 */
export function inferZoneCoordinates(
  zone: ParkMapZoneCoord,
  index: number,
  total: number
): { x: number; y: number } {
  if (
    typeof zone.x === 'number' &&
    typeof zone.y === 'number' &&
    Number.isFinite(zone.x) &&
    Number.isFinite(zone.y) &&
    zone.x >= 0 &&
    zone.x <= 100 &&
    zone.y >= 0 &&
    zone.y <= 100
  ) {
    return {
      x: clampCoord(zone.x, 4, 96),
      y: clampCoord(zone.y, 6, 94),
    };
  }

  const hay = `${zone.title} ${zone.content || ''}`;
  const count = Math.max(1, total);
  const cols = Math.min(4, Math.max(2, Math.ceil(Math.sqrt(count))));
  const row = Math.floor(index / cols);
  const col = index % cols;
  const rows = Math.max(1, Math.ceil(count / cols));

  // 基础网格分布（蛇形顺序，避免同一批点位挤在一起）
  const effectiveCol = row % 2 === 1 ? cols - 1 - col : col;
  let x = cols > 1 ? 18 + (effectiveCol / (cols - 1)) * 64 : 50;
  let y = rows > 1 ? 22 + (row / (rows - 1)) * 56 : 50;

  // 叠加中文方位提示（如“北门”“东侧”“中心”）
  if (/北门|北侧|北部|最北|上方|左上|右上/.test(hay)) y = 18 + (index % 3) * 4;
  else if (/南门|南侧|南部|最南|下方|左下|右下/.test(hay)) y = 78 - (index % 3) * 4;
  else if (/中部|中心|中央|中轴/.test(hay)) y = 48 + ((index % 3) - 1) * 6;

  if (/西门|西侧|西部|最西|左侧|左上|左下/.test(hay)) x = 18 + (index % 3) * 5;
  else if (/东门|东侧|东部|最东|右侧|右上|右下/.test(hay)) x = 80 - (index % 3) * 5;
  else if (/中部|中心|中央|中轴/.test(hay)) x = 48 + ((index % 3) - 1) * 7;

  return {
    x: clampCoord(x, 6, 94),
    y: clampCoord(y, 8, 92),
  };
}

function matchBestZone(
  locationText: string,
  activityText: string,
  zones: ParkMapZoneCoord[]
): { zone: ParkMapZoneCoord; index: number } | null {
  if (!zones.length) return null;
  const target = `${locationText} ${activityText}`.toLowerCase();
  const locLower = locationText.trim().toLowerCase();

  let bestIdx = -1;
  let bestScore = 0;

  for (let i = 0; i < zones.length; i += 1) {
    const z = zones[i];
    const titleLower = z.title.trim().toLowerCase();
    if (!titleLower) continue;

    if (locLower && (locLower.includes(titleLower) || titleLower.includes(locLower))) {
      return { zone: z, index: i };
    }

    const tokens = twoCharTokens(z.title);
    let score = 0;
    for (const tk of tokens) {
      if (target.includes(tk)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  if (bestIdx >= 0 && bestScore >= 1) {
    return { zone: zones[bestIdx], index: bestIdx };
  }
  return null;
}

/**
 * 将研学方案时间轴自动映射到园区平面图点位，生成可拖拽编辑的路线标注
 */
export function buildInitialMapMarkersFromPlan(
  plan: OfficialStudyPlan,
  parkMap: ParkMapSource | null
): PlanMapMarker[] {
  if (Array.isArray(plan.mapRouteMarkers) && plan.mapRouteMarkers.length > 0) {
    return plan.mapRouteMarkers.map((m, idx) => ({
      id: m.id || `stop-${idx + 1}`,
      order: idx + 1,
      x: clampCoord(Number(m.x) || 50, 3, 97),
      y: clampCoord(Number(m.y) || 50, 4, 96),
      timeRange: String(m.timeRange || ''),
      duration: String(m.duration || ''),
      activityName: String(m.activityName || ''),
      location: String(m.location || ''),
      note: m.note ? String(m.note) : '',
    }));
  }

  const steps = Array.isArray(plan.schedule) ? plan.schedule : [];
  const zones = parkMap?.zones || [];
  const placed: { x: number; y: number }[] = [];
  const markers: PlanMapMarker[] = [];

  for (let i = 0; i < steps.length; i += 1) {
    const step = steps[i];
    const matched = matchBestZone(step.location || '', step.activityName || '', zones);
    let { x, y } = matched
      ? inferZoneCoordinates(matched.zone, matched.index, zones.length)
      : inferZoneCoordinates({ title: step.location || `点位${i + 1}` }, i, Math.max(1, steps.length));

    // 若两点过于靠近，沿螺旋偏移避免图标完全重叠
    const offsets = [
      [0, 0],
      [7, 5],
      [-7, 5],
      [7, -6],
      [-7, -6],
      [11, 0],
      [-11, 0],
    ];
    for (const [dx, dy] of offsets) {
      const cx = clampCoord(x + dx, 6, 94);
      const cy = clampCoord(y + dy, 8, 92);
      const tooClose = placed.some((p) => Math.hypot(p.x - cx, p.y - cy) < 6.5);
      if (!tooClose) {
        x = cx;
        y = cy;
        break;
      }
    }

    placed.push({ x, y });
    markers.push({
      id: `stop-${i + 1}`,
      order: i + 1,
      x,
      y,
      timeRange: step.timeRange || '',
      duration: step.duration || '',
      activityName: step.activityName || `环节 ${i + 1}`,
      location: step.location || matched?.zone.title || '园区点位',
      note: '',
    });
  }

  return markers;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let s = text;
  while (s.length > 2 && ctx.measureText(`${s}…`).width > maxWidth) {
    s = s.slice(0, -1);
  }
  return `${s}…`;
}

/**
 * 浏览器端：将园区底图与点位、方向箭头、时间、活动名称合成为高清图片 DataURL（用于下载或嵌入 Word/PDF）
 */
export async function renderAnnotatedMapToDataUrl(
  mapImageDataUrl: string,
  markers: PlanMapMarker[],
  title?: string
): Promise<string> {
  if (typeof document === 'undefined') {
    throw new Error('仅支持在浏览器端渲染路线标注图');
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('加载园区地图底图失败'));
    el.src = mapImageDataUrl;
  });

  const srcW = Math.max(1, img.naturalWidth || img.width);
  const srcH = Math.max(1, img.naturalHeight || img.height);
  const targetW = Math.max(1000, Math.min(1600, srcW));
  const scale = targetW / srcW;
  const width = Math.round(srcW * scale);
  const height = Math.round(srcH * scale);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法初始化画布');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  const ordered = [...markers].sort((a, b) => a.order - b.order);
  const pts = ordered.map((m) => ({
    m,
    px: (m.x / 100) * width,
    py: (m.y / 100) * height,
  }));

  // 1. 绘制动线连线与方向箭头
  if (pts.length >= 2) {
    for (let i = 0; i < pts.length - 1; i += 1) {
      const p1 = pts[i];
      const p2 = pts[i + 1];

      // 白色外描边增强在复杂底图上的可读性
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(p1.px, p1.py);
      ctx.lineTo(p2.px, p2.py);
      ctx.strokeStyle = 'rgba(255,255,255,0.92)';
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.stroke();

      // 深绿实线或虚线路径
      ctx.beginPath();
      ctx.setLineDash([10, 6]);
      ctx.moveTo(p1.px, p1.py);
      ctx.lineTo(p2.px, p2.py);
      ctx.strokeStyle = '#059669';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();

      // 方向箭头（放在线段 62% 处，清晰指示走向）
      const dx = p2.px - p1.px;
      const dy = p2.py - p1.py;
      const dist = Math.hypot(dx, dy);
      if (dist > 26) {
        const angle = Math.atan2(dy, dx);
        const ax = p1.px + dx * 0.62;
        const ay = p1.py + dy * 0.62;
        const headLen = 15;
        ctx.save();
        ctx.translate(ax, ay);
        ctx.rotate(angle);
        ctx.beginPath();
        ctx.moveTo(6, 0);
        ctx.lineTo(-headLen, -9);
        ctx.lineTo(-headLen + 4, 0);
        ctx.lineTo(-headLen, 9);
        ctx.closePath();
        ctx.fillStyle = '#d97706';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.fill();
        ctx.restore();
      }
    }
  }

  // 2. 绘制信息标签卡片（置于点位旁，自动避让右/下边缘）
  ctx.font = 'bold 14px "Microsoft YaHei", "PingFang SC", sans-serif';
  const maxBoxW = Math.min(270, Math.round(width * 0.28));
  for (const { m, px, py } of pts) {
    const line1 = `${m.order}. ${m.timeRange || ''} ${m.location || ''}`.trim();
    const line2 = `${m.activityName || ''}${m.duration ? `（${m.duration}）` : ''}`.trim();

    ctx.font = 'bold 13px "Microsoft YaHei", "PingFang SC", sans-serif';
    const t1 = truncateText(ctx, line1, maxBoxW - 18);
    const w1 = ctx.measureText(t1).width;
    ctx.font = '12px "Microsoft YaHei", "PingFang SC", sans-serif';
    const t2 = truncateText(ctx, line2, maxBoxW - 18);
    const w2 = ctx.measureText(t2).width;

    const boxW = Math.max(120, Math.min(maxBoxW, Math.max(w1, w2) + 20));
    const boxH = t2 ? 44 : 26;

    const placeLeft = px > width * 0.64;
    let bx = placeLeft ? px - boxW - 20 : px + 20;
    let by = py - boxH / 2;
    bx = Math.max(10, Math.min(width - boxW - 10, bx));
    by = Math.max(title ? 48 : 10, Math.min(height - boxH - 10, by));

    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.18)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;
    drawRoundedRect(ctx, bx, by, boxW, boxH, 8);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.fill();
    ctx.restore();

    ctx.save();
    drawRoundedRect(ctx, bx, by, boxW, boxH, 8);
    ctx.strokeStyle = '#183325';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#183325';
    ctx.font = 'bold 13px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.textBaseline = 'top';
    ctx.fillText(t1, bx + 10, by + 6);

    if (t2) {
      ctx.fillStyle = '#44403c';
      ctx.font = '12px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.fillText(t2, bx + 10, by + 24);
    }
    ctx.restore();
  }

  // 3. 绘制编号圆形点位（在标签之上，确保序号清晰可见）
  for (const { m, px, py } of pts) {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.28)';
    ctx.shadowBlur = 6;
    ctx.beginPath();
    ctx.arc(px, py, 16, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();

    ctx.beginPath();
    ctx.arc(px, py, 13, 0, Math.PI * 2);
    ctx.fillStyle = '#183325';
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 14px "Arial", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(m.order), px, py + 0.5);
  }

  // 4. 顶部方案标题水印条
  if (title) {
    const cleanTitle = truncateText(ctx, title, width - 60);
    ctx.font = 'bold 15px "Microsoft YaHei", "PingFang SC", sans-serif';
    const tw = Math.min(width - 24, ctx.measureText(cleanTitle).width + 28);
    ctx.save();
    drawRoundedRect(ctx, 12, 12, tw, 32, 8);
    ctx.fillStyle = 'rgba(24, 51, 37, 0.9)';
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(cleanTitle, 24, 28);
    ctx.restore();
  }

  const pngUrl = canvas.toDataURL('image/png');
  if (pngUrl.length <= 1_600_000) return pngUrl;
  return canvas.toDataURL('image/jpeg', 0.88);
}
