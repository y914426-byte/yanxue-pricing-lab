import type {
  DocParagraphNode,
  OfficialStudyPlan,
  PlanExportVariant,
  PlanMapLabelPosition,
  PlanMapMarker,
  PlanMapRouteStyle,
  PlanMapWaypoint,
  PlanScheduleStep,
} from '@/lib/official-doc-export';
import { calibrateMinutesPerUnit, routeAlongBackbone } from './park-road-backbone';

export type Point2D = {
  x: number;
  y: number;
};

export type ParkMapRoadPathType = 'road' | 'bridge' | 'indoor';

export type ParkMapRoadEdge = {
  id: string;
  fromZone: string;
  toZone: string;
  walkingMinutes: number;
  pathType?: ParkMapRoadPathType;
  note?: string;
  waypoints: Point2D[];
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
  indoorOutdoor?: string;
  content?: string;
  adjacentZones?: string;
  x?: number;
  y?: number;
};

function normalizeLabelPos(raw: unknown): PlanMapLabelPosition | undefined {
  if (raw === 'left' || raw === 'right' || raw === 'top' || raw === 'bottom') {
    return raw;
  }
  return undefined;
}

function normalizeLabelOffset(raw: unknown, min: number, max: number): number | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const num = Number(raw);
  if (!Number.isFinite(num)) return undefined;
  return clampCoord(num, min, max);
}

export type ParkMapSource = {
  mapName: string;
  imageDataUrl: string;
  overallLayoutSummary?: string;
  zones: ParkMapZoneCoord[];
  roadEdges?: ParkMapRoadEdge[];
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
          labelPos: normalizeLabelPos(m.labelPos),
          labelOffsetX: normalizeLabelOffset(m.labelOffsetX, -35, 35),
          labelOffsetY: normalizeLabelOffset(m.labelOffsetY, -30, 30),
          waypointsToNext: normalizeWaypoints(m.waypointsToNext, id),
        };
      })
    );
  }

  const steps = Array.isArray(plan.schedule) ? plan.schedule : [];
  const zones = parkMap?.zones || [];
  const placed: { x: number; y: number }[] = [];
  const matchedTitles: string[] = [];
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
    matchedTitles.push(matched?.zone.title || step.location || '');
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

  // 只要已配置园区地图（含已有 roadEdges 或内置蓝色主干道骨架），自动沿真实道路/桥梁填充折点避免穿湖直线
  if (parkMap && markers.length >= 2) {
    return reindexMarkers(applyRoadNetworkWaypointsToMarkers(markers, parkMap, matchedTitles));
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
      labelPos: normalizeLabelPos(item.labelPos),
      labelOffsetX: normalizeLabelOffset(item.labelOffsetX, -35, 35),
      labelOffsetY: normalizeLabelOffset(item.labelOffsetY, -30, 30),
      waypointsToNext: normalizeWaypoints(item.waypointsToNext, id),
    });
  }
  return reindexMarkers(result);
}

/**
 * 为「雨天室内备选线」生成初始点位：优先匹配园区室内/半室内分区，或复用现有主线点位
 */
export function buildInitialRainyMarkersFromPlan(
  plan: OfficialStudyPlan,
  parkMap: ParkMapSource | null
): PlanMapMarker[] {
  if (Array.isArray(plan.rainyMapRouteMarkers) && plan.rainyMapRouteMarkers.length > 0) {
    return sanitizeRouteMarkers(plan.rainyMapRouteMarkers);
  }

  const zones = parkMap?.zones || [];
  const indoorZones = zones.filter(
    (z) =>
      z.indoorOutdoor === '室内' ||
      z.indoorOutdoor === '半室内' ||
      /室内|工坊|大厅|教室|餐厅|展馆|雨天/.test(`${z.title} ${z.content || ''}`)
  );

  const baseMarkers =
    plan.mapRouteMarkers && plan.mapRouteMarkers.length > 0
      ? sanitizeRouteMarkers(plan.mapRouteMarkers)
      : buildInitialMapMarkersFromPlan(plan, parkMap);

  const result =
    indoorZones.length === 0
      ? baseMarkers.map((m, idx) => ({
          ...m,
          id: `rainy-stop-${idx + 1}`,
          waypointsToNext: undefined,
        }))
      : reindexMarkers(
          baseMarkers.map((m, idx) => {
            const matched = matchBestZone(m.location, m.activityName, indoorZones);
            if (matched) {
              const coords = inferZoneCoordinates(matched.zone, matched.index, indoorZones.length);
              return {
                ...m,
                id: `rainy-stop-${idx + 1}`,
                x: coords.x,
                y: coords.y,
                location: matched.zone.title,
                waypointsToNext: undefined,
              };
            }
            const fallbackZone = indoorZones[idx % indoorZones.length];
            const coords = inferZoneCoordinates(
              fallbackZone,
              idx % indoorZones.length,
              indoorZones.length
            );
            return {
              ...m,
              id: `rainy-stop-${idx + 1}`,
              x: idx === 0 ? m.x : coords.x,
              y: idx === 0 ? m.y : coords.y,
              location: idx === 0 ? m.location : `${fallbackZone.title}（室内备选）`,
              waypointsToNext: undefined,
            };
          })
        );

  if (parkMap && result.length >= 2) {
    return reindexMarkers(applyRoadNetworkWaypointsToMarkers(result, parkMap));
  }
  return result;
}

type RectBox = { left: number; right: number; top: number; bottom: number };

function rectOverlapArea(a: RectBox, b: RectBox): number {
  const ox = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
  const oy = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
  return ox * oy;
}

/**
 * 智能防重叠排版：围绕每个序号圆点评估 8 方位及外扩候选位置，自动避让边界、圆点与其它标签
 */
export function autoLayoutMarkerLabels(
  markers: PlanMapMarker[],
  aspectRatio = 1.4
): PlanMapMarker[] {
  if (!markers.length) return markers;
  const ratio = Number.isFinite(aspectRatio) && aspectRatio > 0 ? aspectRatio : 1.4;
  // 估算标准标签在百分比画布上的宽高
  const boxW = clampCoord(20 / Math.max(0.85, Math.min(1.6, ratio / 1.2)), 13, 22);
  const boxH = 6.8;
  const pinRadiusX = 3.2;
  const pinRadiusY = 4.2;

  const candidates: Array<{ ox: number; oy: number; basePenalty: number }> = [
    { ox: boxW / 2 + 3.2, oy: 0, basePenalty: 0 }, // 正右
    { ox: -(boxW / 2 + 3.2), oy: 0, basePenalty: 0.2 }, // 正左
    { ox: 0, oy: -(boxH / 2 + 4.4), basePenalty: 0.6 }, // 正上
    { ox: 0, oy: boxH / 2 + 4.4, basePenalty: 0.8 }, // 正下
    { ox: boxW / 2 + 1.5, oy: -(boxH / 2 + 3.6), basePenalty: 1.5 }, // 右上
    { ox: boxW / 2 + 1.5, oy: boxH / 2 + 3.6, basePenalty: 1.6 }, // 右下
    { ox: -(boxW / 2 + 1.5), oy: -(boxH / 2 + 3.6), basePenalty: 1.7 }, // 左上
    { ox: -(boxW / 2 + 1.5), oy: boxH / 2 + 3.6, basePenalty: 1.8 }, // 左下
    { ox: boxW / 2 + 6.5, oy: -4.5, basePenalty: 3.5 }, // 外扩右偏上
    { ox: -(boxW / 2 + 6.5), oy: -4.5, basePenalty: 3.7 }, // 外扩左偏上
    { ox: 0, oy: -(boxH + 6.5), basePenalty: 4.0 }, // 外扩正上
    { ox: 0, oy: boxH + 6.5, basePenalty: 4.2 }, // 外扩正下
  ];

  const placedBoxes: RectBox[] = [];
  const pinBoxes: RectBox[] = markers.map((m) => ({
    left: m.x - pinRadiusX,
    right: m.x + pinRadiusX,
    top: m.y - pinRadiusY,
    bottom: m.y + pinRadiusY,
  }));

  const result = markers.map((m, idx) => {
    let bestCandidate = candidates[0];
    let bestScore = Number.POSITIVE_INFINITY;

    for (const cand of candidates) {
      const ox = clampCoord(cand.ox, -35, 35);
      const oy = clampCoord(cand.oy, -30, 30);
      const cx = m.x + ox;
      const cy = m.y + oy;
      const box: RectBox = {
        left: cx - boxW / 2,
        right: cx + boxW / 2,
        top: cy - boxH / 2,
        bottom: cy + boxH / 2,
      };

      let score = cand.basePenalty;

      // 1. 边界溢出惩罚
      const overflow =
        Math.max(0, 2 - box.left) +
        Math.max(0, box.right - 98) +
        Math.max(0, 5 - box.top) +
        Math.max(0, box.bottom - 96);
      score += overflow * 80;

      // 2. 与任何编号圆点重叠惩罚
      for (let pIdx = 0; pIdx < pinBoxes.length; pIdx += 1) {
        const overlapPin = rectOverlapArea(box, pinBoxes[pIdx]);
        if (overlapPin > 0) {
          score += overlapPin * (pIdx === idx ? 120 : 90);
        }
      }

      // 3. 与已排好标签重叠惩罚
      for (const prevBox of placedBoxes) {
        const overlapLabel = rectOverlapArea(box, prevBox);
        if (overlapLabel > 0) {
          score += overlapLabel * 65;
        }
      }

      if (score < bestScore) {
        bestScore = score;
        bestCandidate = { ox, oy, basePenalty: cand.basePenalty };
      }
    }

    const finalOx = clampCoord(bestCandidate.ox, -35, 35);
    const finalOy = clampCoord(bestCandidate.oy, -30, 30);
    const cx = m.x + finalOx;
    const cy = m.y + finalOy;
    placedBoxes.push({
      left: cx - boxW / 2,
      right: cx + boxW / 2,
      top: cy - boxH / 2,
      bottom: cy + boxH / 2,
    });

    return {
      ...m,
      labelPos: undefined,
      labelOffsetX: finalOx,
      labelOffsetY: finalOy,
    };
  });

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
  routeStyle: PlanMapRouteStyle = 'polyline',
  options?: { compactLabels?: boolean }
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

  // 2. 计算信息标签卡片布局（支持自由拖拽偏移与四方向定位），并绘制引线与卡片
  const compactLabels = Boolean(options?.compactLabels);
  ctx.font = 'bold 14px "Microsoft YaHei", "PingFang SC", sans-serif';
  const maxBoxW = Math.min(compactLabels ? 190 : 270, Math.round(width * 0.28));
  const labelCards: Array<{
    px: number;
    py: number;
    bx: number;
    by: number;
    boxW: number;
    boxH: number;
    t1: string;
    t2: string;
  }> = [];

  for (const { m, px, py } of pts) {
    const line1 = compactLabels
      ? `${m.order}. ${m.location || m.activityName || '点位'}`.trim()
      : `${m.order}. ${m.timeRange || ''} ${m.location || ''}`.trim();
    const line2 = compactLabels
      ? ''
      : `${m.activityName || ''}${m.duration ? `（${m.duration}）` : ''}`.trim();

    ctx.font = 'bold 13px "Microsoft YaHei", "PingFang SC", sans-serif';
    const t1 = truncateText(ctx, line1, maxBoxW - 18);
    const w1 = ctx.measureText(t1).width;
    ctx.font = '12px "Microsoft YaHei", "PingFang SC", sans-serif';
    const t2 = line2 ? truncateText(ctx, line2, maxBoxW - 18) : '';
    const w2 = t2 ? ctx.measureText(t2).width : 0;

    const boxW = Math.max(compactLabels ? 86 : 120, Math.min(maxBoxW, Math.max(w1, w2) + 20));
    const boxH = t2 ? 44 : 26;

    const hasCustomOffset =
      typeof m.labelOffsetX === 'number' || typeof m.labelOffsetY === 'number';

    let bx = px + 20;
    let by = py - boxH / 2;

    if (hasCustomOffset) {
      const cx = px + ((m.labelOffsetX ?? 0) / 100) * width;
      const cy = py + ((m.labelOffsetY ?? 0) / 100) * height;
      bx = cx - boxW / 2;
      by = cy - boxH / 2;
    } else {
      const resolvedPos: PlanMapLabelPosition =
        m.labelPos ?? (px > width * 0.64 ? 'left' : 'right');
      if (resolvedPos === 'left') {
        bx = px - boxW - 20;
        by = py - boxH / 2;
      } else if (resolvedPos === 'top') {
        bx = px - boxW / 2;
        by = py - boxH - 22;
      } else if (resolvedPos === 'bottom') {
        bx = px - boxW / 2;
        by = py + 22;
      }
    }

    bx = Math.max(10, Math.min(width - boxW - 10, bx));
    by = Math.max(title ? 48 : 10, Math.min(height - boxH - 10, by));
    labelCards.push({ px, py, bx, by, boxW, boxH, t1, t2 });
  }

  // 2a. 绘制圆点到偏移标签的细虚线引线（位于卡片和圆点下方）
  for (const card of labelCards) {
    const labelCx = card.bx + card.boxW / 2;
    const labelCy = card.by + card.boxH / 2;
    const dist = Math.hypot(labelCx - card.px, labelCy - card.py);
    if (dist > Math.max(card.boxW / 2 + 12, 28)) {
      ctx.save();
      ctx.beginPath();
      ctx.setLineDash([4, 4]);
      ctx.moveTo(card.px, card.py);
      ctx.lineTo(labelCx, labelCy);
      ctx.strokeStyle = 'rgba(24, 51, 37, 0.5)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();
    }
  }

  // 2b. 绘制信息标签卡片
  for (const { bx, by, boxW, boxH, t1, t2 } of labelCards) {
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

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const clean = (text || '').trim();
  if (!clean) return [];
  const lines: string[] = [];
  let line = '';
  for (const ch of clean) {
    if (ch === '\n') {
      lines.push(line);
      line = '';
      continue;
    }
    if (ctx.measureText(line + ch).width > maxWidth && line) {
      lines.push(line);
      line = ch;
    } else {
      line += ch;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * 浏览器端：将方案标题、园区折线路线图、时间轴与报价亮点合成为高清微信长图海报
 */
export async function renderPlanWechatPosterToDataUrl(
  plan: OfficialStudyPlan,
  mapImageDataUrl: string | null | undefined,
  markers: PlanMapMarker[],
  routeStyle: PlanMapRouteStyle = 'polyline',
  variant: PlanExportVariant = 'client',
  options?: { compactLabels?: boolean; layerLabel?: string }
): Promise<string> {
  if (typeof document === 'undefined') {
    throw new Error('仅支持在浏览器端合成微信长图');
  }

  const width = 900;
  const padX = 44;
  const contentW = width - padX * 2;

  // 若有园区底图，先合成本次调好的折线路线图
  let mapImg: HTMLImageElement | null = null;
  if (mapImageDataUrl && markers.length > 0) {
    const annotatedUrl = await renderAnnotatedMapToDataUrl(
      mapImageDataUrl,
      markers,
      undefined,
      routeStyle,
      { compactLabels: options?.compactLabels }
    );
    mapImg = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('加载路线标注图失败'));
      el.src = annotatedUrl;
    });
  }

  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) throw new Error('无法初始化长图画布');

  mctx.font = 'bold 30px "Microsoft YaHei", "PingFang SC", sans-serif';
  const titleLines = wrapTextLines(mctx, plan.docTitle || '研学方案行程单', contentW - 40);

  const scheduleSteps = (plan.schedule || []).slice(0, 10);
  mctx.font = '18px "Microsoft YaHei", "PingFang SC", sans-serif';
  const stepLayouts = scheduleSteps.map((step) => {
    const descLines = wrapTextLines(
      mctx,
      step.goalAndContent || '',
      contentW - 86
    ).slice(0, 2);
    return { step, descLines, h: 66 + descLines.length * 24 };
  });

  const backupLines = (plan.backupPlan || []).slice(0, 2);
  const mapDrawH = mapImg
    ? Math.round((contentW * (mapImg.naturalHeight || mapImg.height)) / Math.max(1, mapImg.naturalWidth || mapImg.width))
    : 0;

  // 精确测算画布总高度
  let totalH = 148; // 顶部品牌横幅
  totalH += 44 + titleLines.length * 40 + 78; // 标题 + 元信息卡片
  if (mapImg) {
    totalH += 64 + mapDrawH + 28;
  }
  totalH += 56 + stepLayouts.reduce((s, item) => s + item.h + 12, 0) + 16;
  if (variant === 'client' && plan.pricingEstimate) {
    totalH += 136;
  }
  if (backupLines.length > 0) {
    totalH += 72 + backupLines.length * 26;
  }
  totalH += 76; // 底部落款

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = totalH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法初始化长图画布');

  // 背景底色
  ctx.fillStyle = '#f6f5f0';
  ctx.fillRect(0, 0, width, totalH);

  // 顶部深绿品牌横幅
  ctx.fillStyle = '#183325';
  ctx.fillRect(0, 0, width, 128);
  ctx.fillStyle = '#d1fae5';
  ctx.font = 'bold 16px "Microsoft YaHei", "PingFang SC", sans-serif';
  ctx.fillText('苏州江南农耕文化园 · 研学行程定制方案', padX, 46);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 26px "Microsoft YaHei", "PingFang SC", sans-serif';
  ctx.fillText(
    variant === 'staff' ? '现场执行行程与动线简图' : '专属研学行程与园区动线',
    padX,
    88
  );

  if (options?.layerLabel) {
    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 16px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(options.layerLabel, width - padX, 46);
    ctx.textAlign = 'left';
  }

  let y = 148;

  // 标题与基本信息白色卡片
  const headerCardH = 38 + titleLines.length * 40 + 66;
  drawRoundedRect(ctx, padX, y, contentW, headerCardH, 16);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.strokeStyle = '#e7e5e4';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#1c1917';
  ctx.font = 'bold 30px "Microsoft YaHei", "PingFang SC", sans-serif';
  titleLines.forEach((line, idx) => {
    ctx.fillText(line, padX + 24, y + 46 + idx * 40);
  });

  const metaY = y + 38 + titleLines.length * 40 + 18;
  ctx.fillStyle = '#059669';
  ctx.font = 'bold 18px "Microsoft YaHei", "PingFang SC", sans-serif';
  const metaText = `👥 ${plan.meta?.audience || '亲子/学生'}（约 ${plan.meta?.peopleCount || 0} 人） · ⏱ ${plan.meta?.totalDuration || '半天'} · 📅 ${plan.meta?.seasonOrDate || '待定'}`;
  ctx.fillText(truncateText(ctx, metaText, contentW - 48), padX + 24, metaY);

  y += headerCardH + 22;

  // 园区路线标注大图
  if (mapImg) {
    ctx.fillStyle = '#183325';
    ctx.font = 'bold 21px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillText('🗺️ 园区研学实地动线图', padX, y + 24);
    y += 40;

    drawRoundedRect(ctx, padX, y, contentW, mapDrawH + 16, 16);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#d6d3d1';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.drawImage(mapImg, padX + 8, y + 8, contentW - 16, mapDrawH);
    y += mapDrawH + 38;
  }

  // 分段行程时间轴
  ctx.fillStyle = '#183325';
  ctx.font = 'bold 21px "Microsoft YaHei", "PingFang SC", sans-serif';
  ctx.fillText('⏰ 行程节奏与点位安排', padX, y + 22);
  y += 40;

  stepLayouts.forEach(({ step, descLines, h }, idx) => {
    drawRoundedRect(ctx, padX, y, contentW, h, 14);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#e7e5e4';
    ctx.lineWidth = 1;
    ctx.stroke();

    // 序号圆徽标
    ctx.beginPath();
    ctx.arc(padX + 28, y + 28, 14, 0, Math.PI * 2);
    ctx.fillStyle = '#183325';
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 15px "Arial", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(idx + 1), padX + 28, y + 29);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    ctx.fillStyle = '#047857';
    ctx.font = 'bold 17px "Microsoft YaHei", "PingFang SC", sans-serif';
    const headStr = `${step.timeRange || ''}  ${step.activityName || ''}（${step.duration || ''}）`;
    ctx.fillText(truncateText(ctx, headStr, contentW - 72), padX + 54, y + 30);

    ctx.fillStyle = '#57534e';
    ctx.font = '15px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillText(
      truncateText(ctx, `📍 ${step.location || '园区点位'}`, contentW - 72),
      padX + 54,
      y + 52
    );

    ctx.fillStyle = '#44403c';
    ctx.font = '17px "Microsoft YaHei", "PingFang SC", sans-serif';
    descLines.forEach((dl, di) => {
      ctx.fillText(dl, padX + 54, y + 76 + di * 24);
    });

    y += h + 12;
  });

  y += 10;

  // 客户版参考报价卡片
  if (variant === 'client' && plan.pricingEstimate) {
    drawRoundedRect(ctx, padX, y, contentW, 114, 16);
    ctx.fillStyle = '#ecfdf5';
    ctx.fill();
    ctx.strokeStyle = '#a7f3d0';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#065f46';
    ctx.font = 'bold 20px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillText(
      `💰 参考报价：人均 ¥${plan.pricingEstimate.suggestedPricePerPerson} /人 · 团队总价约 ¥${plan.pricingEstimate.suggestedTotalPrice}`,
      padX + 24,
      y + 42
    );

    ctx.fillStyle = '#047857';
    ctx.font = '16px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillText(
      truncateText(
        ctx,
        `费用包含：${plan.pricingEstimate.clientPriceIncludes || '研学课程、导师带队、体验物料与场地保障'}`,
        contentW - 48
      ),
      padX + 24,
      y + 78
    );

    y += 134;
  }

  // 雨天/安全保障提醒
  if (backupLines.length > 0) {
    const bh = 48 + backupLines.length * 26;
    drawRoundedRect(ctx, padX, y, contentW, bh, 14);
    ctx.fillStyle = '#fffbeb';
    ctx.fill();
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#92400e';
    ctx.font = 'bold 17px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillText('☔ 保障与雨天备选说明', padX + 20, y + 32);

    ctx.font = '15px "Microsoft YaHei", "PingFang SC", sans-serif';
    backupLines.forEach((line, idx) => {
      ctx.fillText(truncateText(ctx, `• ${line}`, contentW - 40), padX + 20, y + 58 + idx * 26);
    });
    y += bh + 20;
  }

  ctx.fillStyle = '#78716c';
  ctx.font = '15px "Microsoft YaHei", "PingFang SC", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('苏州江南农耕文化园 · 研学运营中心定制生成', width / 2, y + 34);

  const pngUrl = canvas.toDataURL('image/png');
  if (pngUrl.length <= 2_400_000) return pngUrl;
  return canvas.toDataURL('image/jpeg', 0.88);
}

/**
 * 将 AI 研学方案转换为「排期执行日历」接口写入所需的载荷
 */
export function buildCalendarEventPayloadFromPlan(
  plan: OfficialStudyPlan,
  options: {
    date: string;
    startTime?: string;
    place?: string;
    note?: string;
  }
) {
  const steps = Array.isArray(plan.schedule) ? plan.schedule : [];
  const firstStepTime = steps[0]?.timeRange?.match(/(\d{1,2}:\d{2})/)?.[1];
  const startTime = (options.startTime || firstStepTime || '09:00').trim();

  const flowLines = steps.map(
    (s, idx) =>
      `${idx + 1}. ${s.timeRange || ''}【${s.location || '园区'}】${s.activityName || ''}（${s.duration || ''}）`
  );

  const materials = (plan.materials || []).map((m) => ({
    name: m.name,
    quantity: m.qty,
    note: m.note,
    checked: false,
  }));

  const uniquePlaces = Array.from(
    new Set(steps.map((s) => (s.location || '').trim()).filter(Boolean))
  );

  const precautions = [
    ...(plan.safetyPlan || []),
    ...(plan.backupPlan || []).map((b) => `备选方案：${b}`),
  ]
    .slice(0, 8)
    .join('\n');

  return {
    date: options.date.slice(0, 10),
    startTime,
    duration: plan.meta?.totalDuration || '3.5小时',
    name: (plan.docTitle || 'AI 研学方案').slice(0, 120),
    audience: plan.meta?.audience || '亲子/学生团体',
    people: `${plan.meta?.peopleCount || 40}人`,
    place: options.place?.trim() || uniquePlaces.slice(0, 4).join(' → ') || plan.meta?.parkLocation || '江南农耕文化园',
    status: '待定',
    flow: flowLines.join('\n'),
    materials,
    note:
      options.note?.trim() ||
      `由 AI 研学策划转入${plan.id ? `（方案ID：${plan.id}）` : ''}`,
    precautions,
  };
}

/**
 * 检测目标日期在排期日历中是否已有其他研学团，返回撞团与负荷预警提示
 */
export function detectCalendarDateConflicts(
  existingEvents: Array<{
    id?: string;
    date?: string;
    startTime?: string;
    name?: string;
    people?: string;
    place?: string;
  }>,
  date: string,
  plan: OfficialStudyPlan
): string[] {
  const targetDate = date.slice(0, 10);
  const sameDay = (existingEvents || []).filter(
    (ev) => (ev.date || '').slice(0, 10) === targetDate
  );
  if (sameDay.length === 0) return [];

  const planLocations = new Set(
    (plan.schedule || []).map((s) => (s.location || '').trim()).filter(Boolean)
  );

  return sameDay.map((ev) => {
    const overlapLoc = [...planLocations].find(
      (loc) => ev.place && (ev.place.includes(loc) || loc.includes(ev.place))
    );
    return `同日已有排期：${ev.startTime || '09:00'}「${ev.name || '未命名活动'}」（${ev.people || '人数未知'} · ${ev.place || '园区'}）${overlapLoc ? ` — 点位「${overlapLoc}」可能撞车，请注意错峰` : ''}`;
  });
}

function parseDurationMinutes(raw: string): number | null {
  const s = (raw || '').trim();
  if (!s) return null;
  let total = 0;
  let matched = false;
  const hourMatch = s.match(/(\d+(?:\.\d+)?)\s*(?:小时|h|hr)/i);
  if (hourMatch) {
    total += Number(hourMatch[1]) * 60;
    matched = true;
  }
  const minMatch = s.match(/(\d+(?:\.\d+)?)\s*(?:分钟|分|min|m(?![a-z]))/i);
  if (minMatch) {
    total += Number(minMatch[1]);
    matched = true;
  }
  if (!matched && /^\d+$/.test(s)) {
    total = Number(s);
    matched = true;
  }
  return matched && total > 0 ? Math.round(total) : null;
}

function formatTotalDurationText(schedule: PlanScheduleStep[], fallback: string): string {
  if (!schedule.length) return fallback;
  let sum = 0;
  for (const step of schedule) {
    const mins = parseDurationMinutes(step.duration);
    if (mins === null) return fallback;
    sum += mins;
  }
  if (sum <= 0) return fallback;
  if (sum < 60) return `${sum} 分钟`;
  const hours = Math.round((sum / 60) * 10) / 10;
  return `${hours} 小时`;
}

/**
 * 将修改后的时间轴同步更新到 Word 公文正文段落（sections）的分段线路安排节点，确保正文与附件排程表前后一致
 */
export function syncPlanSectionsWithSchedule(
  sections: DocParagraphNode[],
  schedule: PlanScheduleStep[]
): DocParagraphNode[] {
  const source = Array.isArray(sections) ? [...sections] : [];
  const stepNodes: DocParagraphNode[] = (schedule || []).map((step, idx) => {
    const timePart = [step.timeRange?.trim(), step.duration?.trim()].filter(Boolean).join('，');
    const loc = step.location?.trim() || '园区点位';
    const act = step.activityName?.trim() || `环节 ${idx + 1}`;
    const desc = (step.goalAndContent || '').trim().replace(/[。；;]+$/, '');
    return {
      level: 'h4',
      text: `（${idx + 1}）${act}${timePart ? `（${timePart}）` : ''}：在${loc}开展${desc ? `，${desc}` : ''}。`,
    };
  });

  const headingIdx = source.findIndex(
    (s) =>
      (s.level === 'h2' || s.level === 'h3') &&
      /分段线路|行程安排|流程安排|线路安排|时间轴|实施步骤/.test(s.text)
  );

  if (headingIdx >= 0) {
    const headingLevel = source[headingIdx].level;
    let endIdx = source.length;
    for (let i = headingIdx + 1; i < source.length; i += 1) {
      const lv = source[i].level;
      if (lv === 'h1' || lv === 'h2' || (headingLevel === 'h3' && lv === 'h3')) {
        endIdx = i;
        break;
      }
    }
    return [...source.slice(0, headingIdx + 1), ...stepNodes, ...source.slice(endIdx)];
  }

  const insertBefore = source.findIndex(
    (s) => s.level === 'h1' && /物资|保障|安全/.test(s.text)
  );
  const idx = insertBefore >= 0 ? insertBefore : source.length;
  const headingNode: DocParagraphNode = { level: 'h2', text: '（二）全流程分段线路安排' };
  return [...source.slice(0, idx), headingNode, ...stepNodes, ...source.slice(idx)];
}

/**
 * 将编辑后的方案时间轴同步回园区地图点位，保留原有位置、标签偏移与未改端点的折线拐点
 */
export function syncMarkersFromSchedule(
  nextSchedule: PlanScheduleStep[],
  currentMarkers: PlanMapMarker[],
  parkMap: ParkMapSource | null
): PlanMapMarker[] {
  const oldList = Array.isArray(currentMarkers) ? currentMarkers : [];
  const zones = parkMap?.zones || [];
  const usedOldIndices = new Set<number>();

  const oldNextIdMap = new Map<string, string | null>();
  for (let i = 0; i < oldList.length; i += 1) {
    oldNextIdMap.set(oldList[i].id, i + 1 < oldList.length ? oldList[i + 1].id : null);
  }

  const matchedOldIndices: number[] = nextSchedule.map((step, idx) => {
    if (idx < oldList.length && !usedOldIndices.has(idx)) {
      const sameIdxScore =
        textOverlapScore(step.activityName, oldList[idx].activityName || '') +
        textOverlapScore(step.location, oldList[idx].location || '');
      if (sameIdxScore >= 10) {
        usedOldIndices.add(idx);
        return idx;
      }
    }

    let bestIdx = -1;
    let bestScore = 0;
    for (let j = 0; j < oldList.length; j += 1) {
      if (usedOldIndices.has(j)) continue;
      const score =
        textOverlapScore(step.activityName, oldList[j].activityName || '') * 2 +
        textOverlapScore(step.location, oldList[j].location || '');
      if (score > bestScore) {
        bestScore = score;
        bestIdx = j;
      }
    }
    if (bestIdx >= 0 && bestScore >= 15) {
      usedOldIndices.add(bestIdx);
      return bestIdx;
    }
    return -1;
  });

  const draftMarkers: PlanMapMarker[] = nextSchedule.map((step, idx) => {
    const oldIdx = matchedOldIndices[idx];
    const oldMarker = oldIdx >= 0 ? oldList[oldIdx] : null;
    const zoneMatch = matchBestZone(step.location || '', step.activityName || '', zones);

    let x = oldMarker?.x ?? 50;
    let y = oldMarker?.y ?? 50;

    if (!oldMarker) {
      if (zoneMatch) {
        const coords = inferZoneCoordinates(zoneMatch.zone, zoneMatch.index, zones.length);
        x = coords.x;
        y = coords.y;
      } else {
        const coords = inferZoneCoordinates(
          { title: step.location || `点位${idx + 1}` },
          idx,
          Math.max(1, nextSchedule.length)
        );
        x = coords.x;
        y = coords.y;
      }
    } else if (
      zoneMatch &&
      textOverlapScore(step.location, oldMarker.location || '') < 20
    ) {
      // 用户修改了点位名称并匹配到新园区区域时，自动挪到新区域坐标
      const coords = inferZoneCoordinates(zoneMatch.zone, zoneMatch.index, zones.length);
      x = coords.x;
      y = coords.y;
    }

    return {
      id: oldMarker?.id || createId(`stop-${idx + 1}`),
      order: idx + 1,
      x: clampCoord(x, 3, 97),
      y: clampCoord(y, 4, 96),
      timeRange: step.timeRange || '',
      duration: step.duration || '',
      activityName: step.activityName || `环节 ${idx + 1}`,
      location: step.location || zoneMatch?.zone.title || '园区点位',
      note: oldMarker?.note || '',
      labelPos: oldMarker?.labelPos,
      labelOffsetX: oldMarker?.labelOffsetX,
      labelOffsetY: oldMarker?.labelOffsetY,
      waypointsToNext: oldMarker?.waypointsToNext,
    };
  });

  // 仅当相邻点位前后顺序关系未发生变化时保留原折线拐点
  const cleaned = draftMarkers.map((m, idx) => {
    if (idx >= draftMarkers.length - 1) return { ...m, waypointsToNext: undefined };
    const nextId = draftMarkers[idx + 1].id;
    const expectedOldNextId = oldNextIdMap.get(m.id) ?? null;
    if (expectedOldNextId && expectedOldNextId === nextId) {
      return m;
    }
    return { ...m, waypointsToNext: undefined };
  });

  if (parkMap && cleaned.length >= 2) {
    const routed = applyRoadNetworkWaypointsToMarkers(cleaned, parkMap, undefined, true);
    return reindexMarkers(routed);
  }

  return reindexMarkers(cleaned);
}

function normalizeRoadPathType(raw: unknown): ParkMapRoadPathType {
  if (raw === 'bridge' || raw === 'indoor') return raw;
  return 'road';
}

function normalizeZoneKey(name: string): string {
  return name.trim().toLowerCase().replace(/[\s()（）【】[\]·、，,.-]/g, '');
}

function resolveCanonicalZoneTitle(rawName: string, zones: ParkMapZoneCoord[]): string {
  const trimmed = rawName.trim();
  if (!trimmed) return '';
  if (!zones.length) return trimmed;
  const exact = zones.find((z) => normalizeZoneKey(z.title) === normalizeZoneKey(trimmed));
  if (exact) return exact.title.trim();
  const matched = matchBestZone(trimmed, '', zones);
  return matched ? matched.zone.title.trim() : trimmed;
}

/**
 * 清洗并规范化园区真实道路连线数据（限制 120 条、折点坐标限制在 2..98）
 */
export function sanitizeRoadEdges(raw: unknown): ParkMapRoadEdge[] {
  if (!Array.isArray(raw)) return [];
  const result: ParkMapRoadEdge[] = [];
  const seenKeys = new Set<string>();

  for (let i = 0; i < raw.length && result.length < 120; i += 1) {
    const item = raw[i] as Partial<ParkMapRoadEdge> | null | undefined;
    if (!item || typeof item !== 'object') continue;
    const fromZone = String(item.fromZone || '').trim().slice(0, 80);
    const toZone = String(item.toZone || '').trim().slice(0, 80);
    if (!fromZone || !toZone) continue;
    const fromKey = normalizeZoneKey(fromZone);
    const toKey = normalizeZoneKey(toZone);
    if (!fromKey || !toKey || fromKey === toKey) continue;

    const edgeKey = fromKey < toKey ? `${fromKey}::${toKey}` : `${toKey}::${fromKey}`;
    if (seenKeys.has(edgeKey)) continue;
    seenKeys.add(edgeKey);

    const rawMins = Number(item.walkingMinutes);
    const walkingMinutes = Number.isFinite(rawMins)
      ? Math.max(1, Math.min(60, Math.round(rawMins)))
      : 4;

    const waypoints: Point2D[] = [];
    if (Array.isArray(item.waypoints)) {
      for (const wp of item.waypoints) {
        if (waypoints.length >= 20) break;
        if (!wp || typeof wp !== 'object') continue;
        const nx = Number((wp as Point2D).x);
        const ny = Number((wp as Point2D).y);
        if (!Number.isFinite(nx) || !Number.isFinite(ny)) continue;
        waypoints.push({
          x: clampCoord(nx, 2, 98),
          y: clampCoord(ny, 2, 98),
        });
      }
    }

    const note = typeof item.note === 'string' ? item.note.trim().slice(0, 160) : '';
    result.push({
      id:
        typeof item.id === 'string' && item.id.trim()
          ? item.id.trim().slice(0, 64)
          : `road-${i + 1}`,
      fromZone,
      toZone,
      walkingMinutes,
      pathType: normalizeRoadPathType(item.pathType),
      ...(note ? { note } : {}),
      waypoints,
    });
  }

  return result;
}

/**
 * 在园区真实道路网络中按 Dijkstra 寻找两个分区之间的最短可行步行路径
 */
export function findParkRoadPath(
  fromZoneTitle: string,
  toZoneTitle: string,
  parkMap: ParkMapSource | null
): {
  waypoints: Point2D[];
  walkingMinutes: number;
  viaZones: string[];
  matchedEdges: ParkMapRoadEdge[];
} | null {
  const edges = parkMap?.roadEdges || [];
  const zones = parkMap?.zones || [];

  const canonicalStart = resolveCanonicalZoneTitle(fromZoneTitle, zones);
  const canonicalEnd = resolveCanonicalZoneTitle(toZoneTitle, zones);
  if (!canonicalStart || !canonicalEnd) return null;
  if (normalizeZoneKey(canonicalStart) === normalizeZoneKey(canonicalEnd)) return null;

  type AdjItem = {
    to: string;
    edge: ParkMapRoadEdge;
    reversed: boolean;
    weight: number;
  };
  const adj = new Map<string, AdjItem[]>();
  const displayTitleByNode = new Map<string, string>();
  const coordByNode = new Map<string, Point2D>();

  zones.forEach((z, idx) => {
    const key = normalizeZoneKey(z.title);
    if (!key) return;
    displayTitleByNode.set(key, z.title.trim());
    coordByNode.set(key, inferZoneCoordinates(z, idx, zones.length));
  });

  const startKey = normalizeZoneKey(canonicalStart);
  const endKey = normalizeZoneKey(canonicalEnd);
  const minutesPerUnit = calibrateMinutesPerUnit(zones, edges);

  const buildBackboneFallback = () => {
    const startCoord = coordByNode.get(startKey);
    const endCoord = coordByNode.get(endKey);
    if (!startCoord || !endCoord) return null;
    const backboneRoute = routeAlongBackbone(startCoord, endCoord, { minutesPerUnit });
    const note =
      backboneRoute.bridgeNotes.length > 0
        ? `沿主干道（${backboneRoute.bridgeNotes.slice(0, 2).join('；')}）`
        : '沿园区蓝色主干道绕行（不跨水面）';
    const syntheticEdge: ParkMapRoadEdge = {
      id: `backbone-${startKey}-${endKey}`,
      fromZone: canonicalStart,
      toZone: canonicalEnd,
      walkingMinutes: backboneRoute.walkingMinutes,
      pathType: backboneRoute.pathType,
      note,
      waypoints: backboneRoute.waypoints,
    };
    return {
      waypoints: backboneRoute.waypoints,
      walkingMinutes: backboneRoute.walkingMinutes,
      viaZones: [] as string[],
      matchedEdges: [syntheticEdge],
    };
  };

  if (!edges.length) {
    return buildBackboneFallback();
  }

  for (const edge of edges) {
    const fromCanonical = resolveCanonicalZoneTitle(edge.fromZone, zones);
    const toCanonical = resolveCanonicalZoneTitle(edge.toZone, zones);
    const fromKey = normalizeZoneKey(fromCanonical);
    const toKey = normalizeZoneKey(toCanonical);
    if (!fromKey || !toKey || fromKey === toKey) continue;
    if (!displayTitleByNode.has(fromKey)) displayTitleByNode.set(fromKey, fromCanonical);
    if (!displayTitleByNode.has(toKey)) displayTitleByNode.set(toKey, toCanonical);

    const w = Math.max(1, Number(edge.walkingMinutes) || 4);
    const listA = adj.get(fromKey) || [];
    listA.push({ to: toKey, edge, reversed: false, weight: w });
    adj.set(fromKey, listA);

    const listB = adj.get(toKey) || [];
    listB.push({ to: fromKey, edge, reversed: true, weight: w });
    adj.set(toKey, listB);
  }

  if (!adj.has(startKey) || !adj.has(endKey)) {
    return buildBackboneFallback();
  }

  const dist = new Map<string, number>();
  const prev = new Map<string, { from: string; item: AdjItem }>();
  const visited = new Set<string>();
  dist.set(startKey, 0);

  while (true) {
    let curr: string | null = null;
    let currDist = Number.POSITIVE_INFINITY;
    for (const [node, d] of dist.entries()) {
      if (!visited.has(node) && d < currDist) {
        currDist = d;
        curr = node;
      }
    }
    if (!curr || curr === endKey) break;
    visited.add(curr);

    for (const item of adj.get(curr) || []) {
      if (visited.has(item.to)) continue;
      const alt = currDist + item.weight;
      if (alt < (dist.get(item.to) ?? Number.POSITIVE_INFINITY)) {
        dist.set(item.to, alt);
        prev.set(item.to, { from: curr, item });
      }
    }
  }

  if (!prev.has(endKey)) {
    return buildBackboneFallback();
  }

  const steps: { from: string; item: AdjItem }[] = [];
  let cursor = endKey;
  while (cursor !== startKey) {
    const p = prev.get(cursor);
    if (!p) break;
    steps.push(p);
    cursor = p.from;
  }
  steps.reverse();

  const waypoints: Point2D[] = [];
  const viaZones: string[] = [];
  const matchedEdges: ParkMapRoadEdge[] = [];
  let totalMinutes = 0;

  for (let i = 0; i < steps.length; i += 1) {
    const { item } = steps[i];
    totalMinutes += Math.max(1, Number(item.edge.walkingMinutes) || 4);
    matchedEdges.push(item.edge);

    const edgePts = item.reversed
      ? [...(item.edge.waypoints || [])].reverse()
      : [...(item.edge.waypoints || [])];
    for (const pt of edgePts) {
      waypoints.push({ x: clampCoord(pt.x, 2, 98), y: clampCoord(pt.y, 2, 98) });
    }

    if (i < steps.length - 1) {
      const midTitle = displayTitleByNode.get(item.to);
      if (midTitle) viaZones.push(midTitle);
      const midCoord = coordByNode.get(item.to);
      if (midCoord) {
        waypoints.push({ x: clampCoord(midCoord.x, 2, 98), y: clampCoord(midCoord.y, 2, 98) });
      }
    }
  }

  // 若已有 roadEdges 仅为单边放射状连线，需要多跳大幅绕回（如必须经北门绕行），则优先改走蓝色主干道近路
  if (steps.length >= 2) {
    const backboneFallback = buildBackboneFallback();
    if (backboneFallback && backboneFallback.walkingMinutes < totalMinutes * 0.78) {
      return backboneFallback;
    }
  }

  return {
    waypoints,
    walkingMinutes: totalMinutes,
    viaZones,
    matchedEdges,
  };
}

function applyRoadNetworkWaypointsToMarkers(
  markers: PlanMapMarker[],
  parkMap: ParkMapSource,
  preferredZoneTitles?: string[],
  onlyFillMissing = false
): PlanMapMarker[] {
  const zones = parkMap.zones || [];
  const minutesPerUnit = calibrateMinutesPerUnit(zones, parkMap.roadEdges || []);
  return markers.map((m, idx) => {
    if (idx >= markers.length - 1) return { ...m, waypointsToNext: undefined };
    if (onlyFillMissing && m.waypointsToNext && m.waypointsToNext.length > 0) {
      return m;
    }
    const next = markers[idx + 1];
    const fromTitle =
      preferredZoneTitles?.[idx] ||
      matchBestZone(m.location, m.activityName, zones)?.zone.title ||
      m.location;
    const toTitle =
      preferredZoneTitles?.[idx + 1] ||
      matchBestZone(next.location, next.activityName, zones)?.zone.title ||
      next.location;

    const found = findParkRoadPath(fromTitle, toTitle, parkMap);
    const resolvedWaypoints =
      found && found.waypoints.length > 0
        ? found.waypoints
        : !found
          ? routeAlongBackbone({ x: m.x, y: m.y }, { x: next.x, y: next.y }, { minutesPerUnit })
              .waypoints
          : [];

    if (resolvedWaypoints.length === 0) return m;

    return {
      ...m,
      waypointsToNext: resolvedWaypoints.map((pt, wIdx) => ({
        id: `${m.id}-road-wp-${wIdx + 1}`,
        x: clampCoord(pt.x, 2, 98),
        y: clampCoord(pt.y, 2, 98),
      })),
    };
  });
}

/**
 * 估算两个相邻站点之间的步行耗时：优先查园区道路网，其次按折线长度换算
 */
export function estimateSegmentWalkingMinutes(
  from: PlanMapMarker,
  to: PlanMapMarker,
  parkMap: ParkMapSource | null
): {
  minutes: number;
  source: 'road_network' | 'distance_estimate';
  viaZones: string[];
  note?: string;
} {
  const zones = parkMap?.zones || [];
  const fromTitle =
    matchBestZone(from.location, from.activityName, zones)?.zone.title || from.location;
  const toTitle =
    matchBestZone(to.location, to.activityName, zones)?.zone.title || to.location;

  const found = findParkRoadPath(fromTitle, toTitle, parkMap);
  if (found) {
    const firstNote = found.matchedEdges.find((e) => e.note)?.note;
    return {
      minutes: found.walkingMinutes,
      source: 'road_network',
      viaZones: found.viaZones,
      ...(firstNote ? { note: firstNote } : {}),
    };
  }

  const segPts = getSegmentPoints(from, to);
  let len = 0;
  for (let i = 0; i < segPts.length - 1; i += 1) {
    len += Math.hypot(segPts[i + 1].x - segPts[i].x, segPts[i + 1].y - segPts[i].y);
  }
  const minutes = Math.max(1, Math.min(25, Math.round(len * 0.14)));
  return {
    minutes,
    source: 'distance_estimate',
    viaZones: [],
  };
}

/**
 * 将方案图上用户手工调整好的折线走势，一键沉淀为园区真实可复用路网（roadEdges）
 */
export function extractRoadEdgesFromMarkers(
  markers: PlanMapMarker[],
  zones: ParkMapZoneCoord[],
  existingEdges: ParkMapRoadEdge[] = []
): {
  roadEdges: ParkMapRoadEdge[];
  addedCount: number;
  updatedCount: number;
} {
  const nextEdges = existingEdges.map((e) => ({
    ...e,
    waypoints: e.waypoints.map((w) => ({ ...w })),
  }));
  let addedCount = 0;
  let updatedCount = 0;

  for (let i = 0; i < markers.length - 1; i += 1) {
    const m1 = markers[i];
    const m2 = markers[i + 1];
    const cleanLoc1 =
      m1.location.trim().replace(/（.*?）|\(.*?\)/g, '').trim() || m1.location.trim();
    const cleanLoc2 =
      m2.location.trim().replace(/（.*?）|\(.*?\)/g, '').trim() || m2.location.trim();

    const fromZone =
      matchBestZone(m1.location, m1.activityName, zones)?.zone.title.trim() || cleanLoc1;
    const toZone =
      matchBestZone(m2.location, m2.activityName, zones)?.zone.title.trim() || cleanLoc2;

    const fromKey = normalizeZoneKey(fromZone);
    const toKey = normalizeZoneKey(toZone);
    if (!fromKey || !toKey || fromKey === toKey) continue;

    const rawWaypoints = (m1.waypointsToNext || []).map((w) => ({
      x: clampCoord(w.x, 2, 98),
      y: clampCoord(w.y, 2, 98),
    }));

    const existingIdx = nextEdges.findIndex((e) => {
      const ekFrom = normalizeZoneKey(e.fromZone);
      const ekTo = normalizeZoneKey(e.toZone);
      return (
        (ekFrom === fromKey && ekTo === toKey) || (ekFrom === toKey && ekTo === fromKey)
      );
    });

    if (existingIdx >= 0) {
      const target = nextEdges[existingIdx];
      const sameDirection = normalizeZoneKey(target.fromZone) === fromKey;
      target.waypoints = sameDirection ? rawWaypoints : [...rawWaypoints].reverse();
      updatedCount += 1;
    } else {
      const est = estimateSegmentWalkingMinutes(m1, m2, null);
      nextEdges.push({
        id: createId('road'),
        fromZone,
        toZone,
        walkingMinutes: est.minutes,
        pathType: 'road',
        note: '从方案调整线路沉淀',
        waypoints: rawWaypoints,
      });
      addedCount += 1;
    }
  }

  return {
    roadEdges: sanitizeRoadEdges(nextEdges),
    addedCount,
    updatedCount,
  };
}

/**
 * 将在线修改后的方案（标题/副标题/时间轴）全链路同步至正文段落、Word 排程表与地图点位
 */
export function applyEditedScheduleToPlan(
  plan: OfficialStudyPlan,
  nextSchedule: PlanScheduleStep[],
  parkMap: ParkMapSource | null,
  titlePatch?: { docTitle?: string; subtitle?: string }
): OfficialStudyPlan {
  const cleanTitle = titlePatch?.docTitle?.trim() || plan.docTitle;
  const cleanSubtitle =
    titlePatch?.subtitle !== undefined ? titlePatch.subtitle.trim() : plan.subtitle;
  const nextTotalDuration = formatTotalDurationText(
    nextSchedule,
    plan.meta?.totalDuration || '半天'
  );
  const nextSections = syncPlanSectionsWithSchedule(plan.sections || [], nextSchedule);
  const shouldSyncMarkers =
    (plan.mapRouteMarkers && plan.mapRouteMarkers.length > 0) ||
    Boolean(parkMap?.imageDataUrl);
  const nextMarkers = shouldSyncMarkers
    ? syncMarkersFromSchedule(nextSchedule, plan.mapRouteMarkers || [], parkMap)
    : plan.mapRouteMarkers;

  return {
    ...plan,
    docTitle: cleanTitle,
    subtitle: cleanSubtitle,
    meta: {
      ...plan.meta,
      totalDuration: nextTotalDuration,
    },
    schedule: nextSchedule,
    sections: nextSections,
    ...(nextMarkers ? { mapRouteMarkers: nextMarkers } : {}),
  };
}

export type ParkResourceSyncItem = {
  id?: string;
  title: string;
  category?: string;
  tags?: string;
  capacity?: string;
  durationHint?: string;
  seasonHint?: string;
  content?: string;
  updatedAt?: string;
};

export type ParkMapZoneSyncable = {
  title: string;
  category: string;
  indoorOutdoor: '室内' | '户外' | '半室内';
  capacity: string;
  durationHint: string;
  seasonHint: string;
  adjacentZones: string;
  tags: string;
  content: string;
  x?: number;
  y?: number;
  selected?: boolean;
};

/**
 * 剥离由地图同步写入知识库时附加的【空间属性】首行，避免反复保存叠加重复前缀
 */
export function stripZoneAttributeHeader(content: string): {
  indoorOutdoor?: '室内' | '户外' | '半室内';
  adjacentZones?: string;
  cleanContent: string;
} {
  const raw = String(content || '').trim();
  if (!raw.startsWith('【空间属性】')) {
    return { cleanContent: raw };
  }
  const lines = raw.split(/\r?\n/);
  const header = lines[0] || '';
  const body = lines.slice(1).join('\n').trim();

  let indoorOutdoor: '室内' | '户外' | '半室内' | undefined;
  if (/【空间属性】\s*半室内/.test(header)) indoorOutdoor = '半室内';
  else if (/【空间属性】\s*室内/.test(header)) indoorOutdoor = '室内';
  else if (/【空间属性】\s*户外/.test(header)) indoorOutdoor = '户外';

  const adjMatch = /相邻分区[:：]\s*([^|\｜\n]+)/.exec(header);
  const adjacentZones = adjMatch ? adjMatch[1].trim() : undefined;

  return {
    ...(indoorOutdoor ? { indoorOutdoor } : {}),
    ...(adjacentZones ? { adjacentZones } : {}),
    cleanContent: body,
  };
}

/**
 * 根据园区实景设施条目字段推断空间属性（室内 / 户外 / 半室内）
 */
export function inferIndoorOutdoorFromResource(
  item: ParkResourceSyncItem,
  parsedHeader?: '室内' | '户外' | '半室内'
): '室内' | '户外' | '半室内' {
  if (parsedHeader === '室内' || parsedHeader === '半室内' || parsedHeader === '户外') {
    return parsedHeader;
  }
  const hay = `${item.tags || ''} ${item.category || ''} ${item.title || ''} ${item.content || ''}`;
  if (/半室内|棚|顶棚|雨棚|连廊|亭/.test(hay)) return '半室内';
  if (/室内|工坊|作坊|教室|餐厅|展馆|礼堂|报告厅|客厅/.test(hay)) return '室内';
  return '户外';
}

/**
 * 将「园区实景设施」知识库中手工新增/修改的点位合并入园区地图 zones（保留原有地图坐标）
 */
export function mergeParkResourcesIntoMapZones<T extends ParkMapZoneSyncable>(
  mapZones: T[],
  parkResources: ParkResourceSyncItem[]
): { zones: T[]; addedCount: number } {
  const result = mapZones.map((z) => ({ ...z }));
  const indexByKey = new Map<string, number>();

  result.forEach((z, idx) => {
    const key = z.title.trim().toLowerCase();
    if (key) indexByKey.set(key, idx);
  });

  let addedCount = 0;
  for (const res of parkResources || []) {
    const title = String(res.title || '').trim();
    if (!title) continue;
    const key = title.toLowerCase();
    const parsed = stripZoneAttributeHeader(res.content || '');
    const inferredIo = inferIndoorOutdoorFromResource(res, parsed.indoorOutdoor);

    const existingIdx = indexByKey.get(key);
    if (existingIdx !== undefined) {
      const target = result[existingIdx];
      result[existingIdx] = {
        ...target,
        category: target.category || res.category || '园区功能分区',
        capacity: target.capacity || res.capacity || '待核定',
        durationHint: target.durationHint || res.durationHint || '30-60 分钟',
        seasonHint: target.seasonHint || res.seasonHint || '全年可用',
        adjacentZones: target.adjacentZones || parsed.adjacentZones || '',
        tags: target.tags || res.tags || '',
        content: target.content?.trim() ? target.content : parsed.cleanContent,
      };
    } else {
      indexByKey.set(key, result.length);
      const newZone: ParkMapZoneSyncable = {
        title,
        category: String(res.category || '园区实景场地').trim() || '园区实景场地',
        indoorOutdoor: inferredIo,
        capacity: String(res.capacity || '待核定').trim() || '待核定',
        durationHint: String(res.durationHint || '30-60 分钟').trim() || '30-60 分钟',
        seasonHint: String(res.seasonHint || '全年可用').trim() || '全年可用',
        adjacentZones: parsed.adjacentZones || '',
        tags: String(res.tags || '园区实景设施').trim() || '园区实景设施',
        content: parsed.cleanContent,
        x: undefined,
        y: undefined,
        selected: true,
      };
      result.push(newZone as T);
      addedCount += 1;
    }
  }

  return { zones: result, addedCount };
}
