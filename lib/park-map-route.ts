import type {
  OfficialStudyPlan,
  PlanMapMarker,
  PlanMapRouteStyle,
  PlanMapWaypoint,
  PlanScheduleStep,
} from '@/lib/official-doc-export';

export type Point2D = {
  x: number;
  y: number;
};

export type ParkRouteTemplate = {
  id: string;
  name: string;
  description?: string;
  routeStyle: PlanMapRouteStyle;
  markers: PlanMapMarker[];
  updatedAt: string;
  updatedBy?: string;
};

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

function createId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
}

function normalizeWaypoints(raw: unknown, prefixId: string): PlanMapWaypoint[] | undefined {
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const cleaned: PlanMapWaypoint[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i] as Partial<PlanMapWaypoint> | null | undefined;
    if (!item || typeof item !== 'object') continue;
    const nx = Number(item.x);
    const ny = Number(item.y);
    if (!Number.isFinite(nx) || !Number.isFinite(ny)) continue;
    cleaned.push({
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `${prefixId}-wp-${i + 1}`,
      x: clampCoord(nx, 2, 98),
      y: clampCoord(ny, 2, 98),
    });
  }
  return cleaned.length > 0 ? cleaned : undefined;
}

function reindexMarkers(list: PlanMapMarker[]): PlanMapMarker[] {
  return list.map((m, idx) => ({
    ...m,
    order: idx + 1,
    waypointsToNext:
      idx === list.length - 1
        ? undefined
        : m.waypointsToNext && m.waypointsToNext.length > 0
          ? m.waypointsToNext
          : undefined,
  }));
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
    return reindexMarkers(
      plan.mapRouteMarkers.map((m, idx) => {
        const id = m.id || `stop-${idx + 1}`;
        return {
          id,
          order: idx + 1,
          x: clampCoord(Number(m.x) || 50, 3, 97),
          y: clampCoord(Number(m.y) || 50, 4, 96),
          timeRange: String(m.timeRange || ''),
          duration: String(m.duration || ''),
          activityName: String(m.activityName || ''),
          location: String(m.location || ''),
          note: m.note ? String(m.note) : '',
          waypointsToNext: normalizeWaypoints(m.waypointsToNext, id),
        };
      })
    );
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

/**
 * 获取从当前点位到下一个点位的完整折点序列（起点 + 中间折点 + 终点）
 */
export function getSegmentPoints(from: PlanMapMarker, to: PlanMapMarker): Point2D[] {
  const mids = (from.waypointsToNext || []).map((w) => ({ x: w.x, y: w.y }));
  return [{ x: from.x, y: from.y }, ...mids, { x: to.x, y: to.y }];
}

function interpolateCatmullRomPoint(
  p0: Point2D,
  p1: Point2D,
  p2: Point2D,
  p3: Point2D,
  t0: number,
  t1: number,
  t2: number,
  t3: number,
  t: number
): Point2D {
  const lerp = (a: Point2D, b: Point2D, ta: number, tb: number): Point2D => {
    const denom = tb - ta;
    if (Math.abs(denom) < 1e-6) return { x: a.x, y: a.y };
    const w1 = (tb - t) / denom;
    const w2 = (t - ta) / denom;
    return {
      x: w1 * a.x + w2 * b.x,
      y: w1 * a.y + w2 * b.y,
    };
  };

  const A1 = lerp(p0, p1, t0, t1);
  const A2 = lerp(p1, p2, t1, t2);
  const A3 = lerp(p2, p3, t2, t3);
  const B1 = lerp(A1, A2, t0, t2);
  const B2 = lerp(A2, A3, t1, t3);
  const C = lerp(B1, B2, t1, t2);
  return {
    x: clampCoord(C.x, 1, 99),
    y: clampCoord(C.y, 1, 99),
  };
}

/**
 * 使用向心 Catmull-Rom 样条为 >= 3 点的折线生成经过每个控制点的平滑曲线点列
 */
export function buildSmoothPathPoints(points: Point2D[], samplesPerSpan = 10): Point2D[] {
  if (points.length < 3) return points.map((p) => ({ x: p.x, y: p.y }));
  const steps = Math.max(2, Math.round(samplesPerSpan));
  const result: Point2D[] = [{ x: points[0].x, y: points[0].y }];

  for (let i = 0; i < points.length - 1; i += 1) {
    const p1 = points[i];
    const p2 = points[i + 1];
    const p0 =
      i === 0
        ? { x: 2 * points[0].x - points[1].x, y: 2 * points[0].y - points[1].y }
        : points[i - 1];
    const p3 =
      i + 2 < points.length
        ? points[i + 2]
        : {
            x: 2 * points[points.length - 1].x - points[points.length - 2].x,
            y: 2 * points[points.length - 1].y - points[points.length - 2].y,
          };

    const t0 = 0;
    const dt01 = Math.max(0.001, Math.sqrt(Math.hypot(p1.x - p0.x, p1.y - p0.y)));
    const dt12 = Math.max(0.001, Math.sqrt(Math.hypot(p2.x - p1.x, p2.y - p1.y)));
    const dt23 = Math.max(0.001, Math.sqrt(Math.hypot(p3.x - p2.x, p3.y - p2.y)));
    const t1 = t0 + dt01;
    const t2 = t1 + dt12;
    const t3 = t2 + dt23;

    for (let s = 1; s < steps; s += 1) {
      const t = t1 + (s / steps) * (t2 - t1);
      result.push(interpolateCatmullRomPoint(p0, p1, p2, p3, t0, t1, t2, t3, t));
    }
    result.push({ x: p2.x, y: p2.y });
  }

  return result;
}

/**
 * 生成 SVG <path d="..." /> 字符串，支持折线与平滑曲线两种模式
 */
export function buildSvgPathD(
  points: Point2D[],
  style: PlanMapRouteStyle = 'polyline'
): string {
  if (points.length === 0) return '';
  const displayPoints = style === 'smooth' ? buildSmoothPathPoints(points) : points;
  return displayPoints
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${Number(p.x.toFixed(2))} ${Number(p.y.toFixed(2))}`)
    .join(' ');
}

/**
 * 在按 aspectRatio 校正的坐标系中按总弧长比例采样点位置和切线方向角
 */
export function samplePolylineAtFraction(
  points: Point2D[],
  fraction = 0.58,
  aspectRatio = 1
): {
  x: number;
  y: number;
  angleDeg: number;
  angleRad: number;
  totalLength: number;
} | null {
  if (points.length < 2) return null;
  const ratio = Number.isFinite(aspectRatio) && aspectRatio > 0 ? aspectRatio : 1;
  const clampedFraction = Math.max(0, Math.min(1, fraction));

  const spans: { p1: Point2D; p2: Point2D; dx: number; dy: number; len: number }[] = [];
  let totalLength = 0;

  for (let i = 0; i < points.length - 1; i += 1) {
    const p1 = points[i];
    const p2 = points[i + 1];
    const dx = (p2.x - p1.x) * ratio;
    const dy = p2.y - p1.y;
    const len = Math.hypot(dx, dy);
    spans.push({ p1, p2, dx, dy, len });
    totalLength += len;
  }

  if (totalLength <= 0.0001) return null;

  const target = clampedFraction * totalLength;
  let accumulated = 0;

  for (const span of spans) {
    if (span.len <= 0) continue;
    if (accumulated + span.len >= target || span === spans[spans.length - 1]) {
      const localT = Math.max(0, Math.min(1, (target - accumulated) / span.len));
      const x = span.p1.x + (span.p2.x - span.p1.x) * localT;
      const y = span.p1.y + (span.p2.y - span.p1.y) * localT;
      const angleRad = Math.atan2(span.dy, span.dx);
      const angleDeg = (angleRad * 180) / Math.PI;
      return { x, y, angleDeg, angleRad, totalLength };
    }
    accumulated += span.len;
  }

  return null;
}

/**
 * 在指定路段的第 insertIndex 位置插入新折点
 */
export function insertWaypointOnSegment(
  markers: PlanMapMarker[],
  fromMarkerId: string,
  insertIndex: number,
  point: Point2D
): { markers: PlanMapMarker[]; waypointId: string } {
  const waypointId = createId('wp');
  const clampedPoint: PlanMapWaypoint = {
    id: waypointId,
    x: clampCoord(point.x, 2, 98),
    y: clampCoord(point.y, 2, 98),
  };

  const nextMarkers = markers.map((m) => {
    if (m.id !== fromMarkerId) return m;
    const current = [...(m.waypointsToNext || [])];
    const safeIdx = Math.max(0, Math.min(current.length, insertIndex));
    current.splice(safeIdx, 0, clampedPoint);
    return { ...m, waypointsToNext: current };
  });

  return { markers: reindexMarkers(nextMarkers), waypointId };
}

/**
 * 更新指定路段中单个折点的坐标
 */
export function updateWaypointPosition(
  markers: PlanMapMarker[],
  fromMarkerId: string,
  waypointId: string,
  x: number,
  y: number
): PlanMapMarker[] {
  const cx = clampCoord(x, 2, 98);
  const cy = clampCoord(y, 2, 98);
  return markers.map((m) => {
    if (m.id !== fromMarkerId || !m.waypointsToNext?.length) return m;
    return {
      ...m,
      waypointsToNext: m.waypointsToNext.map((wp) =>
        wp.id === waypointId ? { ...wp, x: cx, y: cy } : wp
      ),
    };
  });
}

/**
 * 删除指定路段中的单个折点
 */
export function removeWaypointFromSegment(
  markers: PlanMapMarker[],
  fromMarkerId: string,
  waypointId: string
): PlanMapMarker[] {
  return reindexMarkers(
    markers.map((m) => {
      if (m.id !== fromMarkerId || !m.waypointsToNext?.length) return m;
      const filtered = m.waypointsToNext.filter((wp) => wp.id !== waypointId);
      return {
        ...m,
        waypointsToNext: filtered.length > 0 ? filtered : undefined,
      };
    })
  );
}

/**
 * 删除指定路段中的最后一个折点
 */
export function removeLastWaypointFromSegment(
  markers: PlanMapMarker[],
  fromMarkerId: string
): PlanMapMarker[] {
  return reindexMarkers(
    markers.map((m) => {
      if (m.id !== fromMarkerId || !m.waypointsToNext?.length) return m;
      const nextWps = m.waypointsToNext.slice(0, -1);
      return {
        ...m,
        waypointsToNext: nextWps.length > 0 ? nextWps : undefined,
      };
    })
  );
}

/**
 * 逐个减少折点：优先删除 preferredMarkerId 对应路段的最后一个折点，否则从后往前删掉最后一个折点
 */
export function removeLastWaypointOverall(
  markers: PlanMapMarker[],
  preferredMarkerId?: string | null
): PlanMapMarker[] {
  if (preferredMarkerId) {
    const preferred = markers.find(
      (m, idx) =>
        idx < markers.length - 1 &&
        m.id === preferredMarkerId &&
        Boolean(m.waypointsToNext?.length)
    );
    if (preferred) {
      return removeLastWaypointFromSegment(markers, preferred.id);
    }
  }

  for (let i = markers.length - 2; i >= 0; i -= 1) {
    const m = markers[i];
    if (m.waypointsToNext && m.waypointsToNext.length > 0) {
      return removeLastWaypointFromSegment(markers, m.id);
    }
  }
  return markers;
}

/**
 * 清空单段路线的中间折点（拉直该段）
 */
export function clearSegmentWaypoints(
  markers: PlanMapMarker[],
  fromMarkerId: string
): PlanMapMarker[] {
  return reindexMarkers(
    markers.map((m) => (m.id === fromMarkerId ? { ...m, waypointsToNext: undefined } : m))
  );
}

/**
 * 清空全部路段的中间折点（全部拉直）
 */
export function clearAllWaypoints(markers: PlanMapMarker[]): PlanMapMarker[] {
  return reindexMarkers(markers.map((m) => ({ ...m, waypointsToNext: undefined })));
}

/**
 * 在指定下标之后插入新点位（自动取前后两点中点并清理被拆分路段的旧折点）
 */
export function insertMarkerAfter(
  markers: PlanMapMarker[],
  afterIndex: number,
  defaultLocation = '园区点位'
): { markers: PlanMapMarker[]; markerId: string } {
  const markerId = createId('stop');
  const safeAfter = Math.max(-1, Math.min(markers.length - 1, afterIndex));

  let x = 50;
  let y = 50;
  if (markers.length === 0) {
    x = 50;
    y = 50;
  } else if (safeAfter < 0) {
    x = clampCoord(markers[0].x - 6, 6, 94);
    y = clampCoord(markers[0].y - 6, 6, 94);
  } else if (safeAfter === markers.length - 1) {
    const prev = markers[safeAfter];
    x = clampCoord(prev.x > 80 ? prev.x - 8 : prev.x + 8, 6, 94);
    y = clampCoord(prev.y > 80 ? prev.y - 8 : prev.y + 8, 6, 94);
  } else {
    const prev = markers[safeAfter];
    const next = markers[safeAfter + 1];
    x = clampCoord((prev.x + next.x) / 2, 4, 96);
    y = clampCoord((prev.y + next.y) / 2, 4, 96);
  }

  const insertPos = safeAfter + 1;
  const newMarker: PlanMapMarker = {
    id: markerId,
    order: insertPos + 1,
    x,
    y,
    timeRange: '待定',
    duration: '30分钟',
    activityName: `新增活动点位 ${markers.length + 1}`,
    location: defaultLocation || '园区点位',
    note: '',
  };

  const next = markers.map((m, idx) =>
    idx === safeAfter ? { ...m, waypointsToNext: undefined } : m
  );
  next.splice(insertPos, 0, newMarker);

  return { markers: reindexMarkers(next), markerId };
}

/**
 * 删除点位并自动清理受影响前驱路段的旧折点
 */
export function removeMarkerCleanly(markers: PlanMapMarker[], id: string): PlanMapMarker[] {
  const removeIdx = markers.findIndex((m) => m.id === id);
  if (removeIdx < 0) return markers;
  const filtered = markers
    .filter((m) => m.id !== id)
    .map((m, idx) => {
      if (removeIdx > 0 && idx === removeIdx - 1) {
        return { ...m, waypointsToNext: undefined };
      }
      return m;
    });
  return reindexMarkers(filtered);
}

/**
 * 调整点位顺序并清理端点发生变化的路段折点
 */
export function moveMarkerOrder(
  markers: PlanMapMarker[],
  idx: number,
  delta: -1 | 1
): PlanMapMarker[] {
  const target = idx + delta;
  if (idx < 0 || idx >= markers.length || target < 0 || target >= markers.length) {
    return markers;
  }

  const oldPairs = new Map<string, string | null>();
  for (let i = 0; i < markers.length; i += 1) {
    oldPairs.set(markers[i].id, i + 1 < markers.length ? markers[i + 1].id : null);
  }

  const next = [...markers];
  [next[idx], next[target]] = [next[target], next[idx]];

  const cleaned = next.map((m, i) => {
    const newNextId = i + 1 < next.length ? next[i + 1].id : null;
    const oldNextId = oldPairs.get(m.id) ?? null;
    if (!newNextId || newNextId !== oldNextId) {
      return { ...m, waypointsToNext: undefined };
    }
    return m;
  });

  return reindexMarkers(cleaned);
}

/**
 * 清洗并规范化点位数组（供 API 与本地缓存复用）
 */
export function sanitizeRouteMarkers(raw: unknown): PlanMapMarker[] {
  if (!Array.isArray(raw)) return [];
  const result: PlanMapMarker[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i] as Partial<PlanMapMarker> | null | undefined;
    if (!item || typeof item !== 'object') continue;
    const id =
      typeof item.id === 'string' && item.id.trim()
        ? item.id.trim().slice(0, 80)
        : `stop-${i + 1}`;
    const nx = Number(item.x);
    const ny = Number(item.y);
    result.push({
      id,
      order: i + 1,
      x: clampCoord(Number.isFinite(nx) ? nx : 50, 3, 97),
      y: clampCoord(Number.isFinite(ny) ? ny : 50, 4, 96),
      timeRange: String(item.timeRange || '').trim().slice(0, 40),
      duration: String(item.duration || '').trim().slice(0, 30),
      activityName: String(item.activityName || `环节 ${i + 1}`).trim().slice(0, 120),
      location: String(item.location || '园区点位').trim().slice(0, 80),
      note: item.note ? String(item.note).trim().slice(0, 200) : '',
      waypointsToNext: normalizeWaypoints(item.waypointsToNext, id),
    });
  }
  return reindexMarkers(result);
}

function textOverlapScore(a: string, b: string): number {
  const cleanA = a.trim().toLowerCase();
  const cleanB = b.trim().toLowerCase();
  if (!cleanA || !cleanB) return 0;
  if (cleanA === cleanB) return 100;
  if (cleanA.includes(cleanB) || cleanB.includes(cleanA)) return 40;
  const tokensA = twoCharTokens(cleanA);
  let hits = 0;
  for (const tk of tokensA) {
    if (cleanB.includes(tk)) hits += 1;
  }
  return hits * 5;
}

/**
 * 将地图上调整后的点位列表同步回方案时间轴（保留原有教学内容与支持备注）
 */
export function syncScheduleFromMarkers(
  markers: PlanMapMarker[],
  currentSchedule: PlanScheduleStep[]
): PlanScheduleStep[] {
  const scheduleList = Array.isArray(currentSchedule) ? currentSchedule : [];
  const usedIndices = new Set<number>();

  return markers.map((marker) => {
    let matchedIdx = -1;

    // 1. 优先尝试 stop-N 原始编号对应关系（且活动名或地点相符）
    const idMatch = /^stop-(\d+)$/.exec(marker.id);
    if (idMatch) {
      const candidateIdx = Number(idMatch[1]) - 1;
      if (
        candidateIdx >= 0 &&
        candidateIdx < scheduleList.length &&
        !usedIndices.has(candidateIdx)
      ) {
        const cand = scheduleList[candidateIdx];
        const score =
          textOverlapScore(marker.activityName, cand.activityName || '') +
          textOverlapScore(marker.location, cand.location || '');
        if (score > 0 || (!marker.activityName && !marker.location)) {
          matchedIdx = candidateIdx;
        }
      }
    }

    // 2. 按活动名称与地点相似度匹配未被占用的原环节
    if (matchedIdx < 0) {
      let bestScore = 0;
      for (let i = 0; i < scheduleList.length; i += 1) {
        if (usedIndices.has(i)) continue;
        const cand = scheduleList[i];
        const actScore = textOverlapScore(marker.activityName, cand.activityName || '') * 2;
        const locScore = textOverlapScore(marker.location, cand.location || '');
        const total = actScore + locScore;
        if (total > bestScore) {
          bestScore = total;
          matchedIdx = i;
        }
      }
      if (bestScore < 10) {
        matchedIdx = -1;
      }
    }

    const matched = matchedIdx >= 0 ? scheduleList[matchedIdx] : null;
    if (matchedIdx >= 0) {
      usedIndices.add(matchedIdx);
    }

    const loc = marker.location.trim() || matched?.location || '园区点位';
    const act = marker.activityName.trim() || matched?.activityName || '研学体验活动';
    return {
      timeRange: marker.timeRange.trim() || matched?.timeRange || '待定',
      duration: marker.duration.trim() || matched?.duration || '30分钟',
      activityName: act,
      location: loc,
      goalAndContent:
        matched?.goalAndContent ||
        `组织学生前往「${loc}」开展「${act}」研学实践与现场观察体验。`,
      supportNotes:
        matched?.supportNotes || '带队导师提前核对路线动线与点位安全，做好分组秩序引导。',
    };
  });
}

/**
 * 判断当前地图点位是否与方案时间轴存在差异（用于高亮提示同步按钮）
 */
export function isMarkersOutOfSyncWithSchedule(
  markers: PlanMapMarker[],
  schedule: PlanScheduleStep[]
): boolean {
  if (!Array.isArray(markers) || !Array.isArray(schedule)) return false;
  if (markers.length !== schedule.length) return true;
  for (let i = 0; i < markers.length; i += 1) {
    const m = markers[i];
    const s = schedule[i];
    if (
      (m.timeRange || '').trim() !== (s.timeRange || '').trim() ||
      (m.duration || '').trim() !== (s.duration || '').trim() ||
      (m.location || '').trim() !== (s.location || '').trim() ||
      (m.activityName || '').trim() !== (s.activityName || '').trim()
    ) {
      return true;
    }
  }
  return false;
}

function cloneWaypointsWithFreshIds(
  waypoints: PlanMapWaypoint[] | undefined,
  reverse = false
): PlanMapWaypoint[] | undefined {
  if (!waypoints || waypoints.length === 0) return undefined;
  const source = reverse ? [...waypoints].reverse() : waypoints;
  return source.map((wp) => ({
    id: createId('wp'),
    x: clampCoord(wp.x, 2, 98),
    y: clampCoord(wp.y, 2, 98),
  }));
}

/**
 * 整线套用路线模板（深拷贝全部点位、折点与路线样式）
 */
export function applyRouteTemplateFull(template: ParkRouteTemplate): {
  markers: PlanMapMarker[];
  routeStyle: PlanMapRouteStyle;
} {
  const cloned = template.markers.map((m, idx) => ({
    ...m,
    id: createId(`stop-${idx + 1}`),
    order: idx + 1,
    waypointsToNext: cloneWaypointsWithFreshIds(m.waypointsToNext, false),
  }));
  return {
    markers: reindexMarkers(cloned),
    routeStyle: template.routeStyle === 'smooth' ? 'smooth' : 'polyline',
  };
}

function findMatchingTemplateMarkerIndex(
  location: string,
  templateMarkers: PlanMapMarker[]
): number {
  const loc = location.trim().toLowerCase();
  if (!loc) return -1;
  let bestIdx = -1;
  let bestScore = 0;
  for (let i = 0; i < templateMarkers.length; i += 1) {
    const tLoc = (templateMarkers[i].location || '').trim().toLowerCase();
    if (!tLoc) continue;
    const score = textOverlapScore(loc, tLoc);
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestScore >= 5 ? bestIdx : -1;
}

/**
 * 仅套用模板中的点位坐标与折线形状（保留当前方案的时段、时长、活动名称与点位顺序）
 */
export function applyRouteTemplateWaypointsToMarkers(
  currentMarkers: PlanMapMarker[],
  template: ParkRouteTemplate
): {
  markers: PlanMapMarker[];
  routeStyle: PlanMapRouteStyle;
  matchedStops: number;
  matchedSegments: number;
} {
  const tplMarkers = template.markers || [];
  const matchedIndices = currentMarkers.map((m) =>
    findMatchingTemplateMarkerIndex(m.location, tplMarkers)
  );

  let matchedStops = 0;
  let matchedSegments = 0;

  const updated = currentMarkers.map((m, idx) => {
    const tplIdx = matchedIndices[idx];
    let nextX = m.x;
    let nextY = m.y;
    if (tplIdx >= 0) {
      nextX = clampCoord(tplMarkers[tplIdx].x, 3, 97);
      nextY = clampCoord(tplMarkers[tplIdx].y, 4, 96);
      matchedStops += 1;
    }

    let nextWaypoints = m.waypointsToNext;
    if (idx < currentMarkers.length - 1) {
      const nextTplIdx = matchedIndices[idx + 1];
      if (tplIdx >= 0 && nextTplIdx >= 0) {
        if (nextTplIdx === tplIdx + 1 && tplMarkers[tplIdx]?.waypointsToNext?.length) {
          nextWaypoints = cloneWaypointsWithFreshIds(tplMarkers[tplIdx].waypointsToNext, false);
          matchedSegments += 1;
        } else if (nextTplIdx === tplIdx - 1 && tplMarkers[nextTplIdx]?.waypointsToNext?.length) {
          nextWaypoints = cloneWaypointsWithFreshIds(tplMarkers[nextTplIdx].waypointsToNext, true);
          matchedSegments += 1;
        }
      }
    }

    return {
      ...m,
      x: nextX,
      y: nextY,
      waypointsToNext: nextWaypoints,
    };
  });

  return {
    markers: reindexMarkers(updated),
    routeStyle: template.routeStyle === 'smooth' ? 'smooth' : 'polyline',
    matchedStops,
    matchedSegments,
  };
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
  title?: string,
  routeStyle: PlanMapRouteStyle = 'polyline'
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

  // 1. 绘制动线连线与方向箭头（支持多折点折线与平滑曲线）
  if (pts.length >= 2) {
    for (let i = 0; i < pts.length - 1; i += 1) {
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const rawPercentPts = getSegmentPoints(p1.m, p2.m);
      const displayPercentPts =
        routeStyle === 'smooth' ? buildSmoothPathPoints(rawPercentPts) : rawPercentPts;
      const pixelPts = displayPercentPts.map((pt) => ({
        x: (pt.x / 100) * width,
        y: (pt.y / 100) * height,
      }));

      // 白色外描边增强在复杂底图上的可读性
      ctx.save();
      ctx.beginPath();
      pixelPts.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.strokeStyle = 'rgba(255,255,255,0.92)';
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();

      // 深绿虚线路径
      ctx.beginPath();
      ctx.setLineDash([10, 6]);
      pixelPts.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.strokeStyle = '#059669';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.restore();

      // 方向箭头（沿实际折线/曲线弧长 58% 处绘制，清晰指示走向）
      const sampled = samplePolylineAtFraction(pixelPts, 0.58, 1);
      if (sampled && sampled.totalLength > 26) {
        const headLen = 15;
        ctx.save();
        ctx.translate(sampled.x, sampled.y);
        ctx.rotate(sampled.angleRad);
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
