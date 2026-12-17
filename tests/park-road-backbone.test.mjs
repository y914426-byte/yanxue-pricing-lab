import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function resolveTsTarget(specifier, parentURL) {
  if (specifier.startsWith('@/')) {
    return pathToFileURL(path.join(rootDir, specifier.slice(2) + '.ts')).href;
  }
  if ((specifier.startsWith('./') || specifier.startsWith('../')) && parentURL?.endsWith('.ts')) {
    const base = path.dirname(fileURLToPath(parentURL));
    const candidates = [
      path.resolve(base, specifier + '.ts'),
      path.resolve(base, specifier, 'index.ts'),
    ];
    for (const candidate of candidates) {
      try {
        readFileSync(candidate);
        return pathToFileURL(candidate).href;
      } catch {
        // continue
      }
    }
  }
  return null;
}

registerHooks({
  resolve(specifier, context, next) {
    const mapped = resolveTsTarget(specifier, context.parentURL);
    if (mapped) {
      return { shortCircuit: true, url: mapped };
    }
    return next(specifier, context);
  },
});

const backboneMod = await import('../lib/park-road-backbone.ts');
const mapRouteMod = await import('../lib/park-map-route.ts');

const {
  JIANGNAN_FARM_PARK_BACKBONE,
  calibrateMinutesPerUnit,
  routeAlongBackbone,
  generateParkRoadNetworkEdges,
} = backboneMod;

const {
  findParkRoadPath,
  buildInitialMapMarkersFromPlan,
  syncMarkersFromSchedule,
  sanitizeRoadEdges,
} = mapRouteMod;

// 辅助函数：判断折线是否穿入禁止跨水的湖面矩形区域
function pointInRect(pt, rect) {
  return pt.x >= rect.minX && pt.x <= rect.maxX && pt.y >= rect.minY && pt.y <= rect.maxY;
}

function segmentIntersectsRect(a, b, rect) {
  const steps = 40;
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const pt = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    if (pointInRect(pt, rect)) return true;
  }
  return false;
}

function polylineHitsRect(pts, rect) {
  for (let i = 0; i < pts.length - 1; i += 1) {
    if (segmentIntersectsRect(pts[i], pts[i + 1], rect)) return true;
  }
  return false;
}

// 1. 构造江南农耕园 17 个主要功能分区与用户图 4 中的 12 条北门实测道路
const zones = [
  { title: '北门主入口与游客中心', x: 46.5, y: 8.5, indoorOutdoor: '半室内' },
  { title: '田野厨房', x: 44.0, y: 21.5, indoorOutdoor: '室内' },
  { title: '枇杷小院', x: 37.5, y: 28.0, indoorOutdoor: '室内' },
  { title: '木楝花下', x: 39.5, y: 29.5, indoorOutdoor: '半室内' },
  { title: '阳光草坪', x: 57.5, y: 45.0, indoorOutdoor: '户外' },
  { title: '作坊街', x: 68.5, y: 58.0, indoorOutdoor: '室内' },
  { title: '肥米粒萌宠乐园（北区）', x: 34.5, y: 52.0, indoorOutdoor: '户外' },
  { title: '肥米粒萌宠乐园（南区）', x: 45.0, y: 75.5, indoorOutdoor: '户外' },
  { title: '海狮表演场', x: 32.0, y: 54.0, indoorOutdoor: '半室内' },
  { title: '小猪跳水', x: 38.5, y: 69.0, indoorOutdoor: '户外' },
  { title: '动物表演', x: 45.5, y: 78.0, indoorOutdoor: '半室内' },
  { title: '游乐区', x: 26.5, y: 22.0, indoorOutdoor: '户外' },
  { title: '农家土灶', x: 64.0, y: 61.0, indoorOutdoor: '半室内' },
  { title: '小森林营地', x: 63.0, y: 76.0, indoorOutdoor: '户外' },
  { title: '南门菜地', x: 40.5, y: 90.0, indoorOutdoor: '户外' },
  { title: '西门步道驿站', x: 20.5, y: 42.0, indoorOutdoor: '半室内' },
  { title: '水上乐园外部观景带', x: 68.0, y: 28.0, indoorOutdoor: '户外' },
];

const userManualNorthGateRoads = [
  { id: 'u-1', fromZone: '北门主入口与游客中心', toZone: '田野厨房', walkingMinutes: 2, pathType: 'bridge', waypoints: [] },
  { id: 'u-2', fromZone: '北门主入口与游客中心', toZone: '枇杷小院', walkingMinutes: 4, pathType: 'road', waypoints: [{ x: 44, y: 18 }, { x: 44, y: 23 }] },
  { id: 'u-3', fromZone: '北门主入口与游客中心', toZone: '木楝花下', walkingMinutes: 4, pathType: 'road', waypoints: [{ x: 44, y: 18 }, { x: 45, y: 25 }] },
  { id: 'u-4', fromZone: '北门主入口与游客中心', toZone: '作坊街', walkingMinutes: 8, pathType: 'road', waypoints: [{ x: 44, y: 22 }, { x: 54, y: 37 }, { x: 64, y: 46 }] },
  { id: 'u-5', fromZone: '北门主入口与游客中心', toZone: '肥米粒萌宠乐园（北区）', walkingMinutes: 10, pathType: 'road', waypoints: [{ x: 44, y: 22 }, { x: 34, y: 34 }, { x: 36, y: 41 }] },
  { id: 'u-6', fromZone: '北门主入口与游客中心', toZone: '海狮表演场', walkingMinutes: 12, pathType: 'road', waypoints: [{ x: 44, y: 22 }, { x: 34, y: 34 }, { x: 39, y: 46 }] },
  { id: 'u-7', fromZone: '北门主入口与游客中心', toZone: '肥米粒萌宠乐园（南区）', walkingMinutes: 13, pathType: 'road', waypoints: [{ x: 44, y: 22 }, { x: 54, y: 37 }, { x: 55, y: 56 }, { x: 50, y: 63 }] },
  { id: 'u-8', fromZone: '北门主入口与游客中心', toZone: '小猪跳水', walkingMinutes: 14, pathType: 'road', waypoints: [{ x: 38, y: 12 }, { x: 21, y: 41 }, { x: 20, y: 63 }, { x: 21, y: 74 }] },
  { id: 'u-9', fromZone: '北门主入口与游客中心', toZone: '动物表演', walkingMinutes: 18, pathType: 'road', waypoints: [{ x: 44, y: 22 }, { x: 54, y: 37 }, { x: 55, y: 56 }, { x: 50, y: 63 }, { x: 45, y: 75 }] },
  { id: 'u-10', fromZone: '北门主入口与游客中心', toZone: '游乐区', walkingMinutes: 18, pathType: 'road', waypoints: [{ x: 38.5, y: 11.5 }] },
  { id: 'u-11', fromZone: '北门主入口与游客中心', toZone: '农家土灶', walkingMinutes: 18, pathType: 'road', waypoints: [{ x: 44, y: 22 }, { x: 54, y: 37 }, { x: 64, y: 46 }, { x: 69, y: 53 }] },
  { id: 'u-12', fromZone: '北门主入口与游客中心', toZone: '南门菜地', walkingMinutes: 18, pathType: 'road', waypoints: [{ x: 44, y: 22 }, { x: 64, y: 46 }, { x: 65, y: 88 }] },
];

// 2. 验证蓝色主干道骨架网本身完全连通且无悬空引用
{
  const nodeIds = new Set(JIANGNAN_FARM_PARK_BACKBONE.nodes.map((n) => n.id));
  assert.ok(nodeIds.size >= 30, '主干道骨架节点数应足够覆盖全园');
  for (const seg of JIANGNAN_FARM_PARK_BACKBONE.segments) {
    assert.ok(nodeIds.has(seg.from), `骨架段起点不存在: ${seg.from}`);
    assert.ok(nodeIds.has(seg.to), `骨架段终点不存在: ${seg.to}`);
  }
}

// 3. 验证步速标定落在合理范围
const speed = calibrateMinutesPerUnit(zones, userManualNorthGateRoads);
assert.ok(speed >= 0.13 && speed <= 0.24, `标定步速应在 [0.13, 0.24]，实际为 ${speed}`);

// 4. 验证防跨水寻路：
// (a) 从肥米粒南区 (45, 75.5) 到 游乐区 (26.5, 22)：直线会穿过天鹅湖西湖大水域 {minX:22.5, maxX:27.5, minY:56, maxY:68}
{
  const res = routeAlongBackbone({ x: 45, y: 75.5 }, { x: 26.5, y: 22 }, { minutesPerUnit: speed });
  const fullPath = [{ x: 45, y: 75.5 }, ...res.waypoints, { x: 26.5, y: 22 }];
  assert.ok(res.waypoints.length >= 2, '隔湖点对必须有主干道弯折点');
  assert.equal(res.pathType, 'bridge', '隔湖进出岛屿必须经由正规过桥通道');
  assert.equal(
    polylineHitsRect(fullPath, { minX: 22.5, maxX: 27.2, minY: 57.5, maxY: 69.5 }),
    false,
    `路线不应穿过天鹅湖西湖水域，实际路径: ${JSON.stringify(fullPath)}`
  );
}

// (b) 从游乐区 (26.5, 22) 到 水上乐园外部观景带 (68, 28)：必须绕行北端道路，不能穿入农家乐园-水上乐园中心泳池
{
  const res = routeAlongBackbone({ x: 26.5, y: 22 }, { x: 68, y: 28 }, { minutesPerUnit: speed });
  const fullPath = [{ x: 26.5, y: 22 }, ...res.waypoints, { x: 68, y: 28 }];
  assert.ok(res.waypoints.length >= 2, '游乐区到水上乐园应有沿北门主路的折点');
  assert.equal(
    polylineHitsRect(fullPath, { minX: 54, maxX: 66, minY: 23, maxY: 32 }),
    false,
    `路线不应斜穿水上乐园中心泳池，实际路径: ${JSON.stringify(fullPath)}`
  );
}

// 5. 验证 generateParkRoadNetworkEdges 保留全部 12 条手工实测路网并实现全园 17 点位连通
const network = generateParkRoadNetworkEdges(zones, userManualNorthGateRoads);
assert.equal(network.preservedCount, 12, '必须 100% 保留用户已录入的 12 条道路');
assert.ok(network.addedCount > 0, '应为主干道自动补全其余点位之间道路');
assert.ok(network.roadEdges.length <= 72, `总边数应不超过 72，实际 ${network.roadEdges.length}`);
assert.ok(
  sanitizeRoadEdges(network.roadEdges).length === network.roadEdges.length,
  '生成的全部道路应通过 sanitizeRoadEdges 校验不被截断'
);

for (const manual of userManualNorthGateRoads) {
  const found = network.roadEdges.find((e) => e.id === manual.id);
  assert.ok(found, `用户手工道路 ${manual.id} 丢失`);
  assert.equal(found.walkingMinutes, manual.walkingMinutes, `用户实测耗时被修改: ${manual.id}`);
}

// 检查 17 个点位图连通性（BFS）
{
  const adj = new Map();
  for (const z of zones) adj.set(z.title, []);
  for (const e of network.roadEdges) {
    adj.get(e.fromZone)?.push(e.toZone);
    adj.get(e.toZone)?.push(e.fromZone);
  }
  const visited = new Set([zones[0].title]);
  const queue = [zones[0].title];
  while (queue.length > 0) {
    const cur = queue.shift();
    for (const nxt of adj.get(cur) || []) {
      if (!visited.has(nxt)) {
        visited.add(nxt);
        queue.push(nxt);
      }
    }
  }
  assert.equal(visited.size, zones.length, `17个点位应全图连通，当前连通 ${visited.size}/${zones.length}`);
}

// 6. 验证 findParkRoadPath 在仅有北门放射边的情况下也能智能绕行、不强迫绕回北门
{
  const parkMapOnlyManual = {
    mapName: '农耕园地图',
    imageDataUrl: '',
    zones,
    roadEdges: userManualNorthGateRoads,
  };

  // (a) 查询用户直连的 北门 -> 作坊街：必须严格返回用户实测的 8 分钟
  const directNorthToZuofang = findParkRoadPath('北门主入口与游客中心', '作坊街', parkMapOnlyManual);
  assert.ok(directNorthToZuofang);
  assert.equal(directNorthToZuofang.walkingMinutes, 8);

  // (b) 查询 作坊街 -> 肥米粒萌宠乐园（南区）：旧逻辑会绕回北门走 8+13=21分，新逻辑应直接走东桥主干道（<= 10分）
  const zuofangToPetSouth = findParkRoadPath('作坊街', '肥米粒萌宠乐园（南区）', parkMapOnlyManual);
  assert.ok(zuofangToPetSouth);
  assert.ok(
    zuofangToPetSouth.walkingMinutes <= 10,
    `作坊街去肥米粒南区不应绕回北门，应 <=10分，实际 ${zuofangToPetSouth.walkingMinutes}分`
  );
  assert.ok(zuofangToPetSouth.waypoints.length >= 1, '作坊街去肥米粒南区应有主干道/过桥折点');
}

// 7. 验证 buildInitialMapMarkersFromPlan 与 syncMarkersFromSchedule 自动沿主干道填充 waypointsToNext
{
  const parkMapNoEdgesYet = {
    mapName: '农耕园地图',
    imageDataUrl: 'data:image/png;base64,AAA',
    zones,
    roadEdges: [],
  };

  const mockPlan = {
    id: 'test-plan',
    docTitle: '测试线路',
    subtitle: '测试',
    meta: { audience: '小学生', peopleCount: 50, totalDuration: '3小时', seasonOrDate: '春季', parkLocation: '农耕园' },
    highlights: [],
    sections: [],
    schedule: [
      { timeRange: '09:00-09:20', duration: '20分钟', activityName: '北门集合', location: '北门主入口与游客中心', goalAndContent: '', supportNotes: '' },
      { timeRange: '09:20-10:20', duration: '60分钟', activityName: '作坊体验', location: '作坊街', goalAndContent: '', supportNotes: '' },
      { timeRange: '10:20-11:20', duration: '60分钟', activityName: '萌宠喂养', location: '肥米粒萌宠乐园（南区）', goalAndContent: '', supportNotes: '' },
      { timeRange: '11:20-12:00', duration: '40分钟', activityName: '嘉年华游玩', location: '游乐区', goalAndContent: '', supportNotes: '' },
    ],
    materials: [],
    safetyPlan: [],
    backupPlan: [],
    staffExecutionNotes: [],
    landingChecks: [],
    knowledgeSources: [],
    generationMode: 'fallback',
    createdAt: new Date().toISOString(),
  };

  const initialMarkers = buildInitialMapMarkersFromPlan(mockPlan, parkMapNoEdgesYet);
  assert.equal(initialMarkers.length, 4);
  for (let i = 0; i < initialMarkers.length - 1; i += 1) {
    assert.ok(
      (initialMarkers[i].waypointsToNext || []).length >= 1,
      `第 ${i + 1} 段即使未手工连边也应自动沿主干道填充折点`
    );
  }

  // 调换/插入日程后，syncMarkersFromSchedule 也应为变化路段补齐防跨水折点
  const editedSchedule = [
    mockPlan.schedule[0],
    mockPlan.schedule[2],
    mockPlan.schedule[1],
    mockPlan.schedule[3],
  ];
  const resynced = syncMarkersFromSchedule(editedSchedule, initialMarkers, parkMapNoEdgesYet);
  assert.equal(resynced.length, 4);
  for (let i = 0; i < resynced.length - 1; i += 1) {
    assert.ok(
      (resynced[i].waypointsToNext || []).length >= 1,
      `重排后第 ${i + 1} 段应自动补全沿主干道的折点`
    );
  }
}

console.log('✅ park-road-backbone tests passed (17 zones, 12 manual edges preserved, calibrated speed =', speed, ')');
