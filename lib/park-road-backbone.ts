import type {
  ParkMapRoadEdge,
  ParkMapRoadPathType,
  ParkMapZoneCoord,
  Point2D,
} from './park-map-route';

export type ParkRoadBackboneNode = {
  id: string;
  label: string;
  x: number;
  y: number;
};

export type ParkRoadBackboneSegment = {
  from: string;
  to: string;
  pathType: 'road' | 'bridge';
  note?: string;
};

export type ParkRoadBackboneGraph = {
  id: string;
  name: string;
  nodes: ParkRoadBackboneNode[];
  segments: ParkRoadBackboneSegment[];
};

export type BackboneRouteResult = {
  waypoints: Point2D[];
  walkingMinutes: number;
  pathType: ParkMapRoadPathType;
  bridgeNotes: string[];
  pathLength: number;
};

/**
 * 基于用户实测 12 条北门道路耗时标定的默认步速系数（每 1% 地图坐标弧长约合分钟数）
 * 参考：北门->田野厨房(2分/约12%)、北门->枇杷小院/木楝花下(4分/约23%)、
 *       北门->作坊街(8分/约48%)、北门->肥米粒北区(10分/约55%)、
 *       北门->海狮表演场(12分/约65%)、北门->肥米粒南区(13分/约75%)、
 *       北门->游乐区/农家土灶/动物表演(18分/约100%)
 */
export const DEFAULT_MINUTES_PER_MAP_UNIT = 0.175;

/**
 * 《苏州江南农耕文化园》蓝色主干道与正规过桥通道骨架拓扑（基于用户标注 PDF 主干道）
 * 坐标系对应底图主体 0-100% (x: 左->右, y: 上->下)，严禁跨越天鹅湖水面与水上乐园池面。
 */
export const JIANGNAN_FARM_PARK_BACKBONE: ParkRoadBackboneGraph = {
  id: 'jiangnan-farm-main-roads-v1',
  name: '江南农耕园蓝色主干道骨架网',
  nodes: [
    // 北门与北侧永钢大道内侧
    { id: 'north_gate', label: '北门主入口广场', x: 46.5, y: 8.5 },
    { id: 'north_west_fork', label: '北门西侧路口', x: 38.5, y: 11.5 },
    { id: 'north_east_fork', label: '北门东侧永钢路口', x: 56.0, y: 13.0 },

    // 水上乐园周边道路（绕水池外围，不穿泳池）
    { id: 'water_nw', label: '水上乐园西北路口', x: 52.5, y: 21.5 },
    { id: 'water_ne', label: '水上乐园北侧通道', x: 69.5, y: 18.0 },
    { id: 'water_east', label: '水上乐园东侧步道', x: 84.5, y: 24.5 },

    // 北门中轴过桥段与农家乐园
    { id: 'north_bridge', label: '北门入园过桥通道', x: 44.5, y: 17.5 },
    { id: 'tianye_plaza', label: '田野厨房路口', x: 44.0, y: 22.0 },
    { id: 'nongjia_east', label: '农家乐园东主路', x: 45.5, y: 29.0 },
    { id: 'nongjia_west', label: '农家乐园西路口', x: 33.5, y: 33.5 },

    // 游乐区环路（西北片区）
    { id: 'amusement_ne', label: '游乐区东北入口', x: 34.0, y: 15.0 },
    { id: 'amusement_north', label: '游乐区北侧主路', x: 27.5, y: 12.5 },
    { id: 'amusement_nw', label: '游乐区西北拐角', x: 21.5, y: 15.5 },
    { id: 'amusement_west', label: '游乐区西侧主道', x: 21.0, y: 23.0 },
    { id: 'amusement_sw', label: '游乐区南出口', x: 21.5, y: 31.5 },
    { id: 'amusement_se', label: '游乐区东内环口', x: 32.5, y: 24.5 },

    // 西岸妙丰公路内侧南北主干道
    { id: 'west_gate_inner', label: '西门内侧集散点', x: 20.5, y: 41.5 },
    { id: 'west_lakeside_mid', label: '西岸湖畔北桥头', x: 19.5, y: 52.0 },
    { id: 'west_lakeside_south', label: '西岸环湖中段', x: 19.5, y: 63.0 },
    { id: 'west_bridge_approach', label: '西岸西南跨湖桥头', x: 21.0, y: 73.5 },
    { id: 'sw_corner_north', label: '西南生态步道北', x: 22.5, y: 82.0 },
    { id: 'sw_corner_south', label: '西南角永南路路口', x: 23.0, y: 90.0 },

    // 东岸阳光草坪—作坊街—小森林主干道
    { id: 'sunshine_lawn_north', label: '阳光草坪北主路', x: 54.0, y: 36.5 },
    { id: 'sunshine_lawn_south', label: '阳光草坪东南主路', x: 63.5, y: 45.5 },
    { id: 'zuofang_north', label: '作坊街北口', x: 69.5, y: 52.5 },
    { id: 'zuofang_mid', label: '作坊街中心主街', x: 67.5, y: 58.0 },
    { id: 'zuofang_south', label: '作坊街南出口', x: 62.5, y: 63.5 },
    { id: 'forest_north', label: '小森林北侧林荫路', x: 62.5, y: 72.5 },
    { id: 'forest_mid', label: '小森林营地东南主路', x: 64.5, y: 80.5 },
    { id: 'se_corner', label: '东南角沿河主路', x: 65.5, y: 88.0 },

    // 南岸永南河北侧东西向主干道
    { id: 'south_road_west', label: '南门西侧沿河主路', x: 31.0, y: 90.5 },
    { id: 'south_gate', label: '南门及南门菜地路口', x: 40.5, y: 90.5 },
    { id: 'south_road_mid', label: '南门东侧桥头主路', x: 49.5, y: 90.0 },
    { id: 'south_road_east', label: '南岸东段沿河路', x: 58.5, y: 89.0 },

    // 肥米粒萌宠乐园（北区岛）环路与过桥节点
    { id: 'north_island_bridge', label: '北岛跨水栈桥', x: 36.0, y: 40.5 },
    { id: 'pet_north_ne', label: '肥米粒北区东北桥头', x: 39.5, y: 45.5 },
    { id: 'pet_north_nw', label: '肥米粒北区西北桥头', x: 29.0, y: 49.0 },
    { id: 'pet_north_center', label: '肥米粒北区中心环道', x: 34.5, y: 52.0 },
    { id: 'pet_north_sw', label: '肥米粒北区西南展区', x: 27.5, y: 56.5 },
    { id: 'pet_north_se', label: '肥米粒北区东南桥口', x: 38.0, y: 57.5 },

    // 天鹅湖中东岛屿连桥廊道
    { id: 'east_lake_islet', label: '天鹅湖东侧观景小岛', x: 47.0, y: 51.0 },
    { id: 'east_lake_bridge', label: '作坊西湖东过桥节点', x: 55.5, y: 56.5 },
    { id: 'lake_center_bridge', label: '南北岛跨湖中桥', x: 44.5, y: 59.5 },

    // 肥米粒萌宠乐园（南区岛）环路与过桥节点
    { id: 'pet_south_ne', label: '肥米粒南区东北桥头', x: 50.5, y: 63.0 },
    { id: 'pet_south_nw', label: '肥米粒南区西北步道', x: 38.5, y: 69.5 },
    { id: 'pet_south_west', label: '肥米粒南区西桥头', x: 34.5, y: 76.0 },
    { id: 'pet_south_center', label: '肥米粒南区中央环道', x: 45.0, y: 75.5 },
    { id: 'pet_south_east', label: '肥米粒南区东侧通道', x: 54.5, y: 72.0 },
    { id: 'pet_south_south', label: '肥米粒南区南出口环道', x: 44.5, y: 83.5 },
    { id: 'south_west_bridge', label: '南区西南跨河小桥', x: 32.0, y: 84.0 },
  ],
  segments: [
    // 北门枢纽与水上乐园外围
    { from: 'north_gate', to: 'north_west_fork', pathType: 'road' },
    { from: 'north_gate', to: 'north_east_fork', pathType: 'road' },
    { from: 'north_gate', to: 'north_bridge', pathType: 'bridge', note: '经北门小桥过水前往田野厨房' },
    { from: 'north_bridge', to: 'tianye_plaza', pathType: 'road' },
    { from: 'north_east_fork', to: 'water_nw', pathType: 'road' },
    { from: 'north_east_fork', to: 'water_ne', pathType: 'road' },
    { from: 'water_ne', to: 'water_east', pathType: 'road' },
    { from: 'water_nw', to: 'nongjia_east', pathType: 'road' },
    { from: 'tianye_plaza', to: 'water_nw', pathType: 'road' },

    // 北门—游乐区—西门北环线
    { from: 'north_west_fork', to: 'amusement_ne', pathType: 'road' },
    { from: 'amusement_ne', to: 'amusement_north', pathType: 'road' },
    { from: 'amusement_north', to: 'amusement_nw', pathType: 'road' },
    { from: 'amusement_nw', to: 'amusement_west', pathType: 'road' },
    { from: 'amusement_west', to: 'amusement_sw', pathType: 'road' },
    { from: 'amusement_sw', to: 'west_gate_inner', pathType: 'road' },
    { from: 'amusement_ne', to: 'amusement_se', pathType: 'road' },
    { from: 'amusement_se', to: 'tianye_plaza', pathType: 'road' },
    { from: 'amusement_se', to: 'nongjia_west', pathType: 'road' },
    { from: 'amusement_sw', to: 'nongjia_west', pathType: 'road' },
    { from: 'nongjia_west', to: 'west_gate_inner', pathType: 'road' },
    { from: 'nongjia_west', to: 'nongjia_east', pathType: 'road' },
    { from: 'tianye_plaza', to: 'nongjia_east', pathType: 'road' },

    // 西岸妙丰公路内侧沿湖主干道
    { from: 'west_gate_inner', to: 'west_lakeside_mid', pathType: 'road' },
    { from: 'west_lakeside_mid', to: 'west_lakeside_south', pathType: 'road' },
    { from: 'west_lakeside_south', to: 'west_bridge_approach', pathType: 'road' },
    { from: 'west_bridge_approach', to: 'sw_corner_north', pathType: 'road' },
    { from: 'sw_corner_north', to: 'sw_corner_south', pathType: 'road' },

    // 东岸农家乐园—阳光草坪—作坊街—小森林主干道
    { from: 'nongjia_east', to: 'sunshine_lawn_north', pathType: 'road' },
    { from: 'sunshine_lawn_north', to: 'sunshine_lawn_south', pathType: 'road' },
    { from: 'sunshine_lawn_south', to: 'zuofang_north', pathType: 'road' },
    { from: 'zuofang_north', to: 'zuofang_mid', pathType: 'road' },
    { from: 'zuofang_mid', to: 'zuofang_south', pathType: 'road' },
    { from: 'zuofang_south', to: 'forest_north', pathType: 'road' },
    { from: 'forest_north', to: 'forest_mid', pathType: 'road' },
    { from: 'forest_mid', to: 'se_corner', pathType: 'road' },

    // 南岸永南河北侧主干道
    { from: 'sw_corner_south', to: 'south_road_west', pathType: 'road' },
    { from: 'south_road_west', to: 'south_gate', pathType: 'road' },
    { from: 'south_gate', to: 'south_road_mid', pathType: 'road' },
    { from: 'south_road_mid', to: 'south_road_east', pathType: 'road' },
    { from: 'south_road_east', to: 'se_corner', pathType: 'road' },

    // 肥米粒北区岛环路与过桥通道
    { from: 'nongjia_west', to: 'north_island_bridge', pathType: 'bridge', note: '经北岛北侧栈桥进入萌宠北区' },
    { from: 'north_island_bridge', to: 'pet_north_ne', pathType: 'bridge', note: '经北岛北侧栈桥过水' },
    { from: 'west_lakeside_mid', to: 'pet_north_nw', pathType: 'bridge', note: '经天鹅湖西北桥进入萌宠北区' },
    { from: 'pet_north_nw', to: 'pet_north_ne', pathType: 'road' },
    { from: 'pet_north_nw', to: 'pet_north_center', pathType: 'road' },
    { from: 'pet_north_ne', to: 'pet_north_center', pathType: 'road' },
    { from: 'pet_north_nw', to: 'pet_north_sw', pathType: 'road' },
    { from: 'pet_north_sw', to: 'pet_north_se', pathType: 'road' },
    { from: 'pet_north_center', to: 'pet_north_se', pathType: 'road' },
    { from: 'pet_north_ne', to: 'pet_north_se', pathType: 'road' },

    // 湖中观景岛与湖东过桥通道
    { from: 'pet_north_ne', to: 'east_lake_islet', pathType: 'bridge', note: '经湖心东侧观景桥' },
    { from: 'east_lake_islet', to: 'east_lake_bridge', pathType: 'bridge', note: '经湖东连桥接阳光草坪/作坊街' },
    { from: 'sunshine_lawn_north', to: 'east_lake_islet', pathType: 'bridge', note: '经阳光草坪西侧景观桥' },
    { from: 'sunshine_lawn_south', to: 'east_lake_bridge', pathType: 'road' },
    { from: 'east_lake_bridge', to: 'zuofang_south', pathType: 'road' },
    { from: 'east_lake_bridge', to: 'zuofang_mid', pathType: 'road' },

    // 南北两岛中桥
    { from: 'pet_north_se', to: 'lake_center_bridge', pathType: 'bridge', note: '经南北岛跨湖中桥' },
    { from: 'lake_center_bridge', to: 'pet_south_ne', pathType: 'bridge', note: '经南北岛跨湖中桥' },
    { from: 'east_lake_bridge', to: 'pet_south_ne', pathType: 'bridge', note: '经作坊西侧跨水木桥进南区' },

    // 肥米粒南区岛环路与过桥通道
    { from: 'west_bridge_approach', to: 'pet_south_west', pathType: 'bridge', note: '经西南跨湖大桥进萌宠南区' },
    { from: 'pet_south_ne', to: 'pet_south_nw', pathType: 'road' },
    { from: 'pet_south_nw', to: 'pet_south_west', pathType: 'road' },
    { from: 'pet_south_ne', to: 'pet_south_center', pathType: 'road' },
    { from: 'pet_south_west', to: 'pet_south_center', pathType: 'road' },
    { from: 'pet_south_center', to: 'pet_south_east', pathType: 'road' },
    { from: 'pet_south_ne', to: 'pet_south_east', pathType: 'road' },
    { from: 'pet_south_west', to: 'pet_south_south', pathType: 'road' },
    { from: 'pet_south_center', to: 'pet_south_south', pathType: 'road' },
    { from: 'pet_south_east', to: 'pet_south_south', pathType: 'road' },

    // 南区岛连向南门、小森林的过桥通道
    { from: 'pet_south_west', to: 'south_west_bridge', pathType: 'bridge', note: '经南区西南跨河桥接南门主路' },
    { from: 'south_west_bridge', to: 'south_road_west', pathType: 'road' },
    { from: 'pet_south_south', to: 'south_road_mid', pathType: 'bridge', note: '经南区东南桥接南门/菜地' },
    { from: 'pet_south_east', to: 'forest_north', pathType: 'bridge', note: '经东侧过水桥连通作坊与小森林' },
    { from: 'pet_south_south', to: 'forest_mid', pathType: 'bridge', note: '经小森林南桥连向东南干道' },
  ],
};

function clampCoord(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(val * 10) / 10));
}

function normalizeZoneKey(name: string): string {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/[\s()（）【】[\]·、，,.-]/g, '');
}

function hasValidCoord(z: Pick<ParkMapZoneCoord, 'x' | 'y'>): z is { x: number; y: number } {
  return (
    typeof z.x === 'number' &&
    typeof z.y === 'number' &&
    Number.isFinite(z.x) &&
    Number.isFinite(z.y)
  );
}

function matchZoneByTitle<T extends ParkMapZoneCoord>(
  rawTitle: string,
  zones: T[]
): T | null {
  const targetKey = normalizeZoneKey(rawTitle);
  if (!targetKey) return null;

  for (const z of zones) {
    if (normalizeZoneKey(z.title) === targetKey) return z;
  }
  for (const z of zones) {
    const zKey = normalizeZoneKey(z.title);
    if (zKey && (zKey.includes(targetKey) || targetKey.includes(zKey))) return z;
  }
  return null;
}

export function polylineLength(pts: Point2D[]): number {
  let total = 0;
  for (let i = 0; i < pts.length - 1; i += 1) {
    total += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
  }
  return total;
}

/**
 * 依据用户已录入实测耗时的 roadEdges 校准「每 1% 坐标弧长对应的步行分钟数」
 * 默认采用由图 4 北门 12 条实测路校准的中位步速 0.175 分/%
 */
export function calibrateMinutesPerUnit(
  zones: ParkMapZoneCoord[],
  existingRoadEdges: ParkMapRoadEdge[] = []
): number {
  if (!existingRoadEdges.length || !zones.length) {
    return DEFAULT_MINUTES_PER_MAP_UNIT;
  }

  const ratios: number[] = [];
  for (const edge of existingRoadEdges) {
    const mins = Number(edge.walkingMinutes);
    if (!Number.isFinite(mins) || mins <= 0) continue;
    const zA = matchZoneByTitle(edge.fromZone, zones);
    const zB = matchZoneByTitle(edge.toZone, zones);
    if (!zA || !zB || !hasValidCoord(zA) || !hasValidCoord(zB)) continue;

    const pts: Point2D[] = [
      { x: zA.x, y: zA.y },
      ...(edge.waypoints || []),
      { x: zB.x, y: zB.y },
    ];
    const len = polylineLength(pts);
    if (len < 3) continue;
    ratios.push(mins / len);
  }

  if (ratios.length < 2) {
    return DEFAULT_MINUTES_PER_MAP_UNIT;
  }

  ratios.sort((a, b) => a - b);
  const mid = Math.floor(ratios.length / 2);
  const median =
    ratios.length % 2 === 1 ? ratios[mid] : (ratios[mid - 1] + ratios[mid]) / 2;

  return Math.max(0.12, Math.min(0.26, Math.round(median * 1000) / 1000));
}

export function projectPointOntoSegment(
  pt: Point2D,
  a: Point2D,
  b: Point2D
): { projection: Point2D; t: number; distance: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-6) {
    return {
      projection: { x: a.x, y: a.y },
      t: 0,
      distance: Math.hypot(pt.x - a.x, pt.y - a.y),
    };
  }
  const t = Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq));
  const projection = {
    x: clampCoord(a.x + t * dx, 2, 98),
    y: clampCoord(a.y + t * dy, 2, 98),
  };
  return {
    projection,
    t,
    distance: Math.hypot(pt.x - projection.x, pt.y - projection.y),
  };
}

export function snapPointToBackbone(
  pt: Point2D,
  backbone: ParkRoadBackboneGraph = JIANGNAN_FARM_PARK_BACKBONE
): {
  segmentIndex: number;
  segment: ParkRoadBackboneSegment;
  projection: Point2D;
  t: number;
  distance: number;
} | null {
  const nodeMap = new Map(backbone.nodes.map((n) => [n.id, n]));
  let best: {
    segmentIndex: number;
    segment: ParkRoadBackboneSegment;
    projection: Point2D;
    t: number;
    distance: number;
  } | null = null;

  for (let i = 0; i < backbone.segments.length; i += 1) {
    const seg = backbone.segments[i];
    const nA = nodeMap.get(seg.from);
    const nB = nodeMap.get(seg.to);
    if (!nA || !nB) continue;
    const proj = projectPointOntoSegment(pt, nA, nB);
    if (!best || proj.distance < best.distance) {
      best = {
        segmentIndex: i,
        segment: seg,
        projection: proj.projection,
        t: proj.t,
        distance: proj.distance,
      };
    }
  }

  return best;
}

function simplifyWaypoints(
  waypoints: Point2D[],
  startPt: Point2D,
  endPt: Point2D,
  maxWaypoints: number
): Point2D[] {
  // 1. 过滤与起点、终点或前一点几乎重合的冗余点
  const deduped: Point2D[] = [];
  for (const pt of waypoints) {
    if (Math.hypot(pt.x - startPt.x, pt.y - startPt.y) < 1.6) continue;
    if (Math.hypot(pt.x - endPt.x, pt.y - endPt.y) < 1.6) continue;
    const prev = deduped[deduped.length - 1];
    if (prev && Math.hypot(pt.x - prev.x, pt.y - prev.y) < 1.6) continue;
    deduped.push({ x: clampCoord(pt.x, 2, 98), y: clampCoord(pt.y, 2, 98) });
  }

  if (deduped.length <= 2) return deduped;

  // 2. 移除几乎共线的中间点（保留明显转角，维持主干道轮廓）
  const full = [startPt, ...deduped, endPt];
  const kept: Point2D[] = [];
  for (let i = 1; i < full.length - 1; i += 1) {
    const a = kept.length > 0 ? kept[kept.length - 1] : full[0];
    const b = full[i];
    const c = full[i + 1];
    const distFromLine = projectPointOntoSegment(b, a, c).distance;
    if (distFromLine >= 0.85) {
      kept.push(b);
    }
  }

  if (kept.length <= maxWaypoints) return kept;

  // 3. 若仍超过上限，按重要性等步长抽稀保留关键转弯
  const sampled: Point2D[] = [];
  for (let i = 0; i < maxWaypoints; i += 1) {
    const idx = Math.min(
      kept.length - 1,
      Math.round((i * (kept.length - 1)) / Math.max(1, maxWaypoints - 1))
    );
    const pt = kept[idx];
    const prev = sampled[sampled.length - 1];
    if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) >= 1.2) {
      sampled.push(pt);
    }
  }
  return sampled;
}

/**
 * 沿园区蓝色主干道与正规过桥通道计算起终点之间的真实可行路线（严格不穿水面）
 */
export function routeAlongBackbone(
  fromPt: Point2D,
  toPt: Point2D,
  options?: {
    minutesPerUnit?: number;
    maxWaypoints?: number;
    backbone?: ParkRoadBackboneGraph;
  }
): BackboneRouteResult {
  const backbone = options?.backbone || JIANGNAN_FARM_PARK_BACKBONE;
  const minutesPerUnit = options?.minutesPerUnit || DEFAULT_MINUTES_PER_MAP_UNIT;
  const maxWaypoints = options?.maxWaypoints || 14;

  const snapFrom = snapPointToBackbone(fromPt, backbone);
  const snapTo = snapPointToBackbone(toPt, backbone);

  if (!snapFrom || !snapTo) {
    const len = Math.hypot(toPt.x - fromPt.x, toPt.y - fromPt.y);
    return {
      waypoints: [],
      walkingMinutes: Math.max(1, Math.min(35, Math.round(len * minutesPerUnit))),
      pathType: 'road',
      bridgeNotes: [],
      pathLength: len,
    };
  }

  const nodeMap = new Map<string, Point2D>(
    backbone.nodes.map((n) => [n.id, { x: n.x, y: n.y }])
  );

  type AdjEdge = {
    to: string;
    weight: number;
    rawLen: number;
    pathType: 'road' | 'bridge';
    note?: string;
  };
  const adj = new Map<string, AdjEdge[]>();

  const addUndirectedEdge = (
    u: string,
    v: string,
    pathType: 'road' | 'bridge',
    note?: string
  ) => {
    if (u === v) return;
    const pU = nodeMap.get(u);
    const pV = nodeMap.get(v);
    if (!pU || !pV) return;
    const rawLen = Math.hypot(pV.x - pU.x, pV.y - pU.y);
    const weight = rawLen * (pathType === 'bridge' ? 1.05 : 1);
    const listU = adj.get(u) || [];
    listU.push({ to: v, weight, rawLen, pathType, note });
    adj.set(u, listU);

    const listV = adj.get(v) || [];
    listV.push({ to: u, weight, rawLen, pathType, note });
    adj.set(v, listV);
  };

  for (const seg of backbone.segments) {
    addUndirectedEdge(seg.from, seg.to, seg.pathType, seg.note);
  }

  const startAnchorId = '__snap_start__';
  const endAnchorId = '__snap_end__';
  nodeMap.set(startAnchorId, snapFrom.projection);
  nodeMap.set(endAnchorId, snapTo.projection);

  addUndirectedEdge(
    startAnchorId,
    snapFrom.segment.from,
    snapFrom.segment.pathType,
    snapFrom.segment.note
  );
  addUndirectedEdge(
    startAnchorId,
    snapFrom.segment.to,
    snapFrom.segment.pathType,
    snapFrom.segment.note
  );
  addUndirectedEdge(
    endAnchorId,
    snapTo.segment.from,
    snapTo.segment.pathType,
    snapTo.segment.note
  );
  addUndirectedEdge(
    endAnchorId,
    snapTo.segment.to,
    snapTo.segment.pathType,
    snapTo.segment.note
  );

  // 若起终点恰好吸附在同一条主干道/桥梁线段上，允许沿该线段直连
  if (snapFrom.segmentIndex === snapTo.segmentIndex) {
    addUndirectedEdge(
      startAnchorId,
      endAnchorId,
      snapFrom.segment.pathType,
      snapFrom.segment.note
    );
  }

  // Dijkstra 最短主干道寻路
  const dist = new Map<string, number>();
  const prev = new Map<string, { from: string; edge: AdjEdge }>();
  const visited = new Set<string>();
  dist.set(startAnchorId, 0);

  while (true) {
    let curr: string | null = null;
    let currDist = Number.POSITIVE_INFINITY;
    for (const [nodeId, d] of dist.entries()) {
      if (!visited.has(nodeId) && d < currDist) {
        currDist = d;
        curr = nodeId;
      }
    }
    if (!curr || curr === endAnchorId) break;
    visited.add(curr);

    for (const edge of adj.get(curr) || []) {
      if (visited.has(edge.to)) continue;
      const alt = currDist + edge.weight;
      if (alt < (dist.get(edge.to) ?? Number.POSITIVE_INFINITY)) {
        dist.set(edge.to, alt);
        prev.set(edge.to, { from: curr, edge });
      }
    }
  }

  if (!prev.has(endAnchorId)) {
    const len = Math.hypot(toPt.x - fromPt.x, toPt.y - fromPt.y);
    return {
      waypoints: [],
      walkingMinutes: Math.max(1, Math.min(35, Math.round(len * minutesPerUnit))),
      pathType: 'road',
      bridgeNotes: [],
      pathLength: len,
    };
  }

  const nodeIds: string[] = [endAnchorId];
  const usedEdges: AdjEdge[] = [];
  let cursor = endAnchorId;
  while (cursor !== startAnchorId) {
    const p = prev.get(cursor);
    if (!p) break;
    usedEdges.push(p.edge);
    nodeIds.push(p.from);
    cursor = p.from;
  }
  nodeIds.reverse();
  usedEdges.reverse();

  const rawPoints = nodeIds
    .map((id) => nodeMap.get(id))
    .filter((pt): pt is Point2D => Boolean(pt));

  const waypoints = simplifyWaypoints(rawPoints, fromPt, toPt, maxWaypoints);
  const fullPath: Point2D[] = [fromPt, ...waypoints, toPt];
  const pathLength = polylineLength(fullPath);

  const bridgeNotes = Array.from(
    new Set(
      usedEdges
        .filter((e) => e.pathType === 'bridge')
        .map((e) => e.note || '过桥通道')
    )
  );
  const hasBridge = usedEdges.some((e) => e.pathType === 'bridge');
  const walkingMinutes = Math.max(
    1,
    Math.min(35, Math.round(pathLength * minutesPerUnit + bridgeNotes.length * 0.4))
  );

  return {
    waypoints,
    walkingMinutes,
    pathType: hasBridge ? 'bridge' : 'road',
    bridgeNotes,
    pathLength,
  };
}

/**
 * 基于蓝色主干道骨架与用户已实测的北门道路数据，智能补全所有已定位园区点位之间的真实路网与估算步行耗时。
 * 严格 100% 保留 existingRoadEdges 中用户亲手校准的数据，不覆盖已有连线。
 */
export function generateParkRoadNetworkEdges(
  zones: ParkMapZoneCoord[],
  existingRoadEdges: ParkMapRoadEdge[] = [],
  options?: { maxTotalEdges?: number; neighborsPerZone?: number }
): {
  roadEdges: ParkMapRoadEdge[];
  addedCount: number;
  preservedCount: number;
  minutesPerUnit: number;
} {
  const maxTotalEdges = Math.max(10, Math.min(120, options?.maxTotalEdges ?? 72));
  const neighborsPerZone = Math.max(2, Math.min(5, options?.neighborsPerZone ?? 3));

  const preservedEdges: ParkMapRoadEdge[] = [];
  const existingPairKeys = new Set<string>();

  for (const e of existingRoadEdges) {
    const k1 = normalizeZoneKey(e.fromZone);
    const k2 = normalizeZoneKey(e.toZone);
    if (!k1 || !k2 || k1 === k2) continue;
    const pairKey = k1 < k2 ? `${k1}::${k2}` : `${k2}::${k1}`;
    if (existingPairKeys.has(pairKey)) continue;
    existingPairKeys.add(pairKey);
    preservedEdges.push({
      ...e,
      waypoints: (e.waypoints || []).map((w) => ({
        x: clampCoord(w.x, 2, 98),
        y: clampCoord(w.y, 2, 98),
      })),
    });
  }

  const minutesPerUnit = calibrateMinutesPerUnit(zones, preservedEdges);

  const locatedZones = zones
    .map((z, idx) => ({ zone: z, index: idx, key: normalizeZoneKey(z.title) }))
    .filter((item) => Boolean(item.key) && hasValidCoord(item.zone));

  if (locatedZones.length < 2) {
    return {
      roadEdges: preservedEdges,
      addedCount: 0,
      preservedCount: preservedEdges.length,
      minutesPerUnit,
    };
  }

  type PairCandidate = {
    i: number;
    j: number;
    pairKey: string;
    route: BackboneRouteResult;
  };

  const candidates: PairCandidate[] = [];
  const pairMatrix = new Map<string, PairCandidate>();

  for (let i = 0; i < locatedZones.length; i += 1) {
    for (let j = i + 1; j < locatedZones.length; j += 1) {
      const a = locatedZones[i];
      const b = locatedZones[j];
      const pairKey = a.key < b.key ? `${a.key}::${b.key}` : `${b.key}::${a.key}`;
      const route = routeAlongBackbone(
        { x: Number(a.zone.x), y: Number(a.zone.y) },
        { x: Number(b.zone.x), y: Number(b.zone.y) },
        { minutesPerUnit }
      );
      const item: PairCandidate = { i, j, pairKey, route };
      candidates.push(item);
      pairMatrix.set(pairKey, item);
    }
  }

  // 并查集先标记已有边的连通分量，确保全园区点位 100% 连通
  const parent = locatedZones.map((_, idx) => idx);
  const findRoot = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const unionNodes = (a: number, b: number) => {
    const ra = findRoot(a);
    const rb = findRoot(b);
    if (ra !== rb) {
      parent[rb] = ra;
      return true;
    }
    return false;
  };

  const idxByZoneKey = new Map<string, number>();
  locatedZones.forEach((item, idx) => idxByZoneKey.set(item.key, idx));
  for (const edge of preservedEdges) {
    const ia = idxByZoneKey.get(normalizeZoneKey(edge.fromZone));
    const ib = idxByZoneKey.get(normalizeZoneKey(edge.toZone));
    if (ia !== undefined && ib !== undefined) {
      unionNodes(ia, ib);
    }
  }

  const chosenPairKeys = new Set<string>(existingPairKeys);
  const addedEdges: ParkMapRoadEdge[] = [];

  const appendEdgeFromCandidate = (cand: PairCandidate) => {
    if (chosenPairKeys.has(cand.pairKey)) return false;
    if (preservedEdges.length + addedEdges.length >= maxTotalEdges) return false;

    const fromZone = locatedZones[cand.i].zone.title.trim();
    const toZone = locatedZones[cand.j].zone.title.trim();
    const shortNote =
      cand.route.bridgeNotes.length > 0
        ? `沿主干道（${cand.route.bridgeNotes.slice(0, 2).join('；')}）`
        : '沿园区蓝色主干道自动生成（不跨水面）';

    chosenPairKeys.add(cand.pairKey);
    addedEdges.push({
      id: `backbone-${cand.i + 1}-${cand.j + 1}`,
      fromZone,
      toZone,
      walkingMinutes: cand.route.walkingMinutes,
      pathType: cand.route.pathType,
      note: shortNote,
      waypoints: cand.route.waypoints,
    });
    unionNodes(cand.i, cand.j);
    return true;
  };

  // 阶段 1：最小生成树保证全部区域在路网内互相连通
  const sortedByLength = [...candidates].sort((a, b) => a.route.pathLength - b.route.pathLength);
  for (const cand of sortedByLength) {
    if (findRoot(cand.i) !== findRoot(cand.j)) {
      appendEdgeFromCandidate(cand);
    }
  }

  // 阶段 2：为每个分区补足沿主干道最近且不绕越中间点位的多条直连邻边，形成环路选择
  for (let i = 0; i < locatedZones.length; i += 1) {
    const a = locatedZones[i];
    const neighbors = locatedZones
      .map((_, j) => {
        if (i === j) return null;
        const b = locatedZones[j];
        const key = a.key < b.key ? `${a.key}::${b.key}` : `${b.key}::${a.key}`;
        return pairMatrix.get(key) || null;
      })
      .filter((x): x is PairCandidate => x !== null)
      .sort((x, y) => x.route.pathLength - y.route.pathLength);

    let addedForZone = 0;
    for (const cand of neighbors) {
      if (addedForZone >= neighborsPerZone) break;
      const other = cand.i === i ? cand.j : cand.i;

      // 若已连接直接计入局部度数
      if (chosenPairKeys.has(cand.pairKey)) {
        addedForZone += 1;
        continue;
      }

      // 检查是否可以通过另一个更近中转点 k（i -> k -> other 几乎同长）替代，避免过多跨越长边
      let redundantViaMid = false;
      if (addedForZone >= 2) {
        for (let k = 0; k < locatedZones.length; k += 1) {
          if (k === i || k === other) continue;
          const kKey = locatedZones[k].key;
          const keyIK = a.key < kKey ? `${a.key}::${kKey}` : `${kKey}::${a.key}`;
          const oKey = locatedZones[other].key;
          const keyKO = kKey < oKey ? `${kKey}::${oKey}` : `${oKey}::${kKey}`;
          const leg1 = pairMatrix.get(keyIK);
          const leg2 = pairMatrix.get(keyKO);
          if (
            leg1 &&
            leg2 &&
            leg1.route.pathLength + leg2.route.pathLength <= cand.route.pathLength * 1.12
          ) {
            redundantViaMid = true;
            break;
          }
        }
      }

      if (redundantViaMid) continue;
      if (appendEdgeFromCandidate(cand)) {
        addedForZone += 1;
      }
    }
  }

  return {
    roadEdges: [...preservedEdges, ...addedEdges],
    addedCount: addedEdges.length,
    preservedCount: preservedEdges.length,
    minutesPerUnit,
  };
}
