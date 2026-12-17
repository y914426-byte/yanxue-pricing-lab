import assert from 'node:assert/strict';
import { extractDemandFieldsFromText } from '../lib/demand-auto-extract.ts';
import {
  AUDIENCE_PROFILES,
  inferAudienceProfile,
  matchResourcesForDemand,
  parseImportedKeywords,
  synthesizeCleanStudyPlanTitle,
} from '../lib/demand-resource-match.ts';
import { renderOfficialDocHtml } from '../lib/official-doc-export.ts';
import {
  applyEditedScheduleToPlan,
  applyRouteTemplateFull,
  applyRouteTemplateWaypointsToMarkers,
  autoLayoutMarkerLabels,
  buildCalendarEventPayloadFromPlan,
  buildInitialMapMarkersFromPlan,
  buildInitialRainyMarkersFromPlan,
  buildSmoothPathPoints,
  buildSvgPathD,
  clearAllWaypoints,
  clearSegmentWaypoints,
  detectCalendarDateConflicts,
  estimateSegmentWalkingMinutes,
  extractRoadEdgesFromMarkers,
  findParkRoadPath,
  getSegmentPoints,
  insertMarkerAfter,
  insertWaypointOnSegment,
  isMarkersOutOfSyncWithSchedule,
  mergeParkResourcesIntoMapZones,
  moveMarkerOrder,
  removeLastWaypointFromSegment,
  removeLastWaypointOverall,
  removeMarkerCleanly,
  removeWaypointFromSegment,
  samplePolylineAtFraction,
  sanitizeRoadEdges,
  sanitizeRouteMarkers,
  stripZoneAttributeHeader,
  syncMarkersFromSchedule,
  syncPlanSectionsWithSchedule,
  syncScheduleFromMarkers,
  updateWaypointPosition,
} from '../lib/park-map-route.ts';

// 1. 空白文本安全返回空对象
assert.deepEqual(extractDemandFieldsFromText(''), {});
assert.deepEqual(extractDemandFieldsFromText('   \n  '), {});

// 2. 自然语言微信需求文本提取（小学生）
const case1 = extractDemandFieldsFromText(
  '明天下午临时来60名三年级学生，只有2.5小时，想体验水稻文化加一份伴手礼手作，预算紧凑，需准备雨天室内备选方案'
);
assert.equal(case1.audience, '三年级学生');
assert.equal(case1.peopleCount, 60);
assert.equal(case1.durationHours, 2.5);
assert.equal(case1.startTime, '13:30');
assert.equal(case1.seasonOrDate, '明天 下午');
assert.ok(case1.specialConstraints?.includes('伴手礼'));
assert.ok(case1.specialConstraints?.includes('预算紧凑'));
assert.ok(case1.specialConstraints?.includes('雨天室内备选方案'));

// 3. 明确时间段与中文数字提取（企业团建）
const case2 = extractDemandFieldsFromText(
  '10月18日公司团建大约五十人，09:00-15:00在园区开展农耕体验和团队拓展，含午餐，注意控制刀具安全'
);
assert.equal(case2.audience, '公司团建');
assert.equal(case2.peopleCount, 50);
assert.equal(case2.startTime, '09:00');
assert.equal(case2.durationHours, 6);
assert.equal(case2.seasonOrDate, '10月18日');
assert.ok(case2.specialConstraints?.includes('含午餐'));
assert.ok(case2.specialConstraints?.includes('控制刀具安全'));

// 4. 亲子家庭（组数换算）+ 半天/两天一夜
const case3 = extractDemandFieldsFromText(
  '秋季 周六上午 25组亲子家庭来参加割水稻与石磨豆浆半天活动，9点半开始，注意低龄防滑'
);
assert.equal(case3.audience, '亲子家庭');
assert.equal(case3.peopleCount, 50);
assert.equal(case3.durationHours, 3.5);
assert.equal(case3.startTime, '09:30');
assert.equal(case3.seasonOrDate, '秋季 周六 上午');
assert.ok(case3.specialConstraints?.includes('低龄防滑'));

// 5. 多行结构化标签文本
const case4 = extractDemandFieldsFromText(`
受众群体：南丰派出所职工及家属
参与人数：85人
活动日期：11月20日 全天
时间：上午8点半至下午4点
特殊要求：含农家餐，不要太累，需要大巴车位
`);
assert.equal(case4.audience, '南丰派出所职工及家属');
assert.equal(case4.peopleCount, 85);
assert.equal(case4.startTime, '08:30');
assert.equal(case4.durationHours, 7.5);
assert.equal(case4.seasonOrDate, '11月20日 全天');
assert.ok(case4.specialConstraints?.includes('含农家餐'));
assert.ok(case4.specialConstraints?.includes('不要太累'));

// 6. 口语化/语音转文字长需求（用户真实反馈案例）
const case5 = extractDemandFieldsFromText(
  '有没有适合小班的，然后做一些跟蔬菜有关的活动呢？三十二三十个小朋友。可以在稻田餐厅做一个拔萝卜的小活动，我们提前把萝卜种进去，小朋友戴上手套拔，然后我们加工弄成小胡萝卜，他们自己可以拿去喂小动物；还有一个就是我们稻田餐厅这里有个小菜地可以做一个蔬菜认识，有一块区域可以正常的做拔蔬菜的活动.或者说咱们是要做手工方面的吗，还是食育方面的，或者其他方面的他们想要做一些蔬菜采摘类的活动。'
);
assert.equal(case5.audience, '幼儿园小班');
assert.equal(case5.peopleCount, 30);
assert.ok(case5.specialConstraints?.includes('稻田餐厅'));
assert.ok(case5.specialConstraints?.includes('拔萝卜'));
assert.ok(case5.specialConstraints?.includes('喂小动物'));
assert.ok(case5.specialConstraints?.includes('小菜地'));
assert.ok(case5.specialConstraints?.includes('蔬菜采摘'));

// 7. 多种口语约数、范围与幼儿园班型
const case6 = extractDemandFieldsFromText('二三十个小朋友想参加农耕活动');
assert.equal(case6.peopleCount, 30);

const case7 = extractDemandFieldsFromText('三十多个孩子来体验插秧');
assert.equal(case7.peopleCount, 30);

const case8 = extractDemandFieldsFromText('20-30人中班小朋友想做食育活动');
assert.equal(case8.peopleCount, 30);
assert.equal(case8.audience, '幼儿园中班小朋友');

const case9 = extractDemandFieldsFromText('大概一两百人来研学');
assert.equal(case9.peopleCount, 200);

// 8. 方案标题提炼（严禁复制聊天前缀原话）
const titleResult = synthesizeCleanStudyPlanTitle({
  prompt:
    '这个我复制粘贴之后，没有把我剩下的内容直接识别出来，有没有适合小班的，可以在稻田餐厅拔萝卜、喂小动物、小菜地蔬菜认识和蔬菜采摘',
  audience: '幼儿园小班',
  specialConstraints:
    '蔬菜主题活动：稻田餐厅拔萝卜，小朋友戴手套拔，加工成小胡萝卜喂小动物；小菜地蔬菜认识；蔬菜采摘类活动',
});
assert.ok(!titleResult.docTitle.includes('复制粘贴'));
assert.ok(titleResult.docTitle.includes('小小菜农'));
assert.ok(titleResult.docTitle.includes('拔萝卜'));
assert.ok(!titleResult.mainStepName.includes('复制粘贴'));

// 9. 内部案例、外部灵感与仓库材料智能匹配（无关外部方案不应被强行勾选）
const matchRes = matchResourcesForDemand(
  {
    prompt: '幼儿园小班30人蔬菜采摘拔萝卜喂小动物',
    audience: '幼儿园小班',
    specialConstraints: '稻田餐厅拔萝卜，戴手套拔，喂小动物，小菜地蔬菜认识',
  },
  [
    {
      id: 'in-1',
      scope: 'internal_case',
      title: '稻田里的小小农场主',
      category: '农耕研学',
      tags: '稻田,幼儿园,农耕,蔬菜',
      content: '适合低龄小朋友的稻田农耕与菜地体验',
    },
    {
      id: 'in-2',
      scope: 'internal_case',
      title: '团建活动（20人左右）11.7',
      category: '企业团建',
      tags: '团建,拓展',
      content: '企业员工户外团队拓展竞赛',
    },
    {
      id: 'ex-1',
      scope: 'external_reference',
      title: '哪个天才想出来的甘蔗烧烤活动!!',
      category: '小红书灵感',
      tags: '甘蔗,烧烤,露营',
      content: '户外炭火烤甘蔗',
    },
    {
      id: 'ex-2',
      scope: 'external_reference',
      title: '青瓷 | 医药塑料瓶爆改!',
      category: '小红书灵感',
      tags: '青瓷,塑料瓶,DIY',
      content: '废旧瓶子手工改造',
    },
  ],
  [
    { name: '儿童防护手套', zone: '稻田餐厅仓库', category: '研学', quantity: 50, unit: '副' },
    { name: '园艺小铲子', zone: '稻田餐厅仓库', category: '农耕', quantity: 30, unit: '把' },
    { name: '烧烤炭炉', zone: '摩天轮仓库', category: '露营', quantity: 5, unit: '套' },
  ]
);
assert.deepEqual(matchRes.recommendedInternalIds, ['in-1']);
assert.deepEqual(matchRes.recommendedExternalIds, []);
assert.ok(matchRes.recommendedMaterialNames.includes('儿童防护手套'));
assert.ok(!matchRes.recommendedMaterialNames.includes('烧烤炭炉'));

// 10. 受众群体风格自动推断
assert.equal(inferAudienceProfile('幼儿园小班', ''), 'kindergarten');
assert.equal(inferAudienceProfile('三年级学生', ''), 'primary_low');
assert.equal(inferAudienceProfile('高二学生团建', ''), 'high_school');
assert.equal(inferAudienceProfile('某公司部门团建', '不玩游戏不要对抗，喝茶休闲'), 'corporate_relax');
assert.equal(inferAudienceProfile('某公司部门团建', '需要破冰游戏分组对抗拓展'), 'corporate_team');
assert.equal(inferAudienceProfile('党支部主题活动', '红色党建工会团建'), 'corporate_party');
assert.equal(inferAudienceProfile('退休职工春游', '银发康养慢游'), 'elderly_leisure');
assert.equal(inferAudienceProfile('亲子家庭', ''), 'family');
assert.ok(AUDIENCE_PROFILES.length >= 9);

// 11. 双版本导出隔离验证（客户版不泄露内部成本/毛利/物资清单；执行版完整包含）
const samplePlan = {
  docTitle: '关于开展“小小菜农·田间拔萝卜与萌宠互动”幼儿园小班研学实践活动的实施方案',
  subtitle: '幼儿园小班 · 30人 · 3.5小时落地实施方案',
  meta: {
    audience: '幼儿园小班',
    peopleCount: 30,
    totalDuration: '3.5 小时',
    seasonOrDate: '近期排期',
    parkLocation: '稻田餐厅及小菜地',
  },
  sections: [
    { level: 'h1', text: '一、活动概述' },
    { level: 'body', text: '面向幼儿园小班开展趣味蔬菜采摘与萌宠互动体验。' },
  ],
  schedule: [
    {
      timeRange: '09:00-10:30',
      duration: '90分钟',
      activityName: '核心田野实践：田间拔萝卜',
      location: '稻田餐厅小菜地',
      goalAndContent: '戴手套拔萝卜并喂食小动物',
      supportNotes: '主导师1名、配班老师2名及库房备货手套',
    },
  ],
  materials: [
    { name: '儿童防护手套', qty: '30 副', note: '稻田餐厅仓库领用' },
  ],
  safetyPlan: ['严禁幼儿独自接触尖锐农具'],
  backupPlan: ['雨天整体转入稻田餐厅室内区开展蔬菜认知与食育手作'],
  staffExecutionNotes: ['开营前30分钟由库管完成手套出库分装'],
  pricingEstimate: {
    perPersonCost: 42,
    totalCost: 1260,
    suggestedPricePerPerson: 75,
    suggestedTotalPrice: 2250,
    grossMarginHint: '约 44%',
    costBreakdown: [
      { item: '内部导师人工成本', unitPrice: '¥200/人', qty: '2名', subtotal: 400, source: '价格库' },
    ],
    clientPriceIncludes: '含场地体验、导师带队与活动道具',
    pricingNotes: '按30人标准测算',
  },
  landingChecks: ['场地承载匹配'],
  knowledgeSources: [],
};

const clientHtml = renderOfficialDocHtml(samplePlan, true, 'client');
const clientText = clientHtml.replace(/<[^>]+>/g, '');
assert.ok(clientText.includes('活动参考报价汇总表'));
assert.ok(clientText.includes('¥75'));
assert.ok(clientText.includes('雨天整体转入稻田餐厅室内区'));
assert.ok(!clientText.includes('内部导师人工成本'));
assert.ok(!clientText.includes('约 44%'));
assert.ok(!clientText.includes('现场物资与教具配置清单'));
assert.ok(!clientText.includes('开营前30分钟由库管完成手套出库分装'));

const staffHtml = renderOfficialDocHtml(samplePlan, true, 'staff');
const staffText = staffHtml.replace(/<[^>]+>/g, '');
assert.ok(staffText.includes('内部执行与成本手册'));
assert.ok(staffText.includes('开营前30分钟由库管完成手套出库分装'));
assert.ok(staffText.includes('现场物资与教具配置清单'));
assert.ok(staffText.includes('儿童防护手套'));
assert.ok(staffText.includes('预估成本与对外报价测算表'));
assert.ok(staffText.includes('内部导师人工成本'));

// 12. 园区地图点位自动映射与附图嵌入验证
const mappedMarkers = buildInitialMapMarkersFromPlan(
  {
    ...samplePlan,
    schedule: [
      {
        timeRange: '09:00-09:30',
        duration: '30分钟',
        activityName: '集合整队',
        location: '北门主入口与游客中心',
        goalAndContent: '入园集合',
        supportNotes: '导师接车',
      },
      {
        timeRange: '09:30-11:00',
        duration: '90分钟',
        activityName: '田间拔萝卜',
        location: '稻田餐厅小菜地',
        goalAndContent: '体验拔萝卜',
        supportNotes: '戴手套',
      },
    ],
  },
  {
    mapName: '农耕园平面图',
    imageDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    zones: [
      { title: '北门主入口与游客中心', x: 52, y: 14 },
      { title: '稻田餐厅小菜地', content: '位于园区中部偏南', adjacentZones: '北门' },
    ],
  }
);
assert.equal(mappedMarkers.length, 2);
assert.equal(mappedMarkers[0].order, 1);
assert.equal(mappedMarkers[0].x, 52);
assert.equal(mappedMarkers[0].y, 14);
assert.equal(mappedMarkers[1].order, 2);
assert.ok(mappedMarkers[1].x >= 3 && mappedMarkers[1].x <= 97);

const htmlWithMap = renderOfficialDocHtml(
  {
    ...samplePlan,
    routeMapImageDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
  },
  true,
  'client'
);
assert.ok(htmlWithMap.includes('附图：园区研学路线与点位动线标注图'));
assert.ok(htmlWithMap.includes('data:image/png;base64,iVBORw0KGgo='));

// 13. 园区折线路径、折点增删改、点位插删与方向采样验证
const preservedWithWaypoints = buildInitialMapMarkersFromPlan(
  {
    ...samplePlan,
    mapRouteMarkers: [
      {
        id: 'p1',
        order: 1,
        x: 10,
        y: 20,
        timeRange: '09:00-09:30',
        duration: '30分钟',
        activityName: '集合',
        location: '北门',
        waypointsToNext: [
          { id: '', x: -5, y: 105.44 },
          { id: 'wp-valid', x: 30.26, y: 40.82 },
          { id: 'wp-bad', x: Number.NaN, y: 50 },
        ],
      },
      {
        id: 'p2',
        order: 2,
        x: 60,
        y: 80,
        timeRange: '09:30-10:30',
        duration: '60分钟',
        activityName: '手工',
        location: '作坊区',
        waypointsToNext: [{ id: 'wp-tail', x: 50, y: 50 }],
      },
    ],
  },
  null
);
assert.equal(preservedWithWaypoints.length, 2);
assert.equal(preservedWithWaypoints[0].waypointsToNext?.length, 2);
assert.deepEqual(preservedWithWaypoints[0].waypointsToNext?.[0], {
  id: 'p1-wp-1',
  x: 2,
  y: 98,
});
assert.deepEqual(preservedWithWaypoints[0].waypointsToNext?.[1], {
  id: 'wp-valid',
  x: 30.3,
  y: 40.8,
});
// 最后一个点位不应保留指向下一段的折点
assert.equal(preservedWithWaypoints[1].waypointsToNext, undefined);

// 折点插入、更新、单删、单段拉直、全部拉直
let routeMarkers = [
  {
    id: 'm1',
    order: 1,
    x: 10,
    y: 10,
    timeRange: '09:00',
    duration: '30分钟',
    activityName: '点1',
    location: '北门',
  },
  {
    id: 'm2',
    order: 2,
    x: 50,
    y: 10,
    timeRange: '10:00',
    duration: '30分钟',
    activityName: '点2',
    location: '草坪',
  },
  {
    id: 'm3',
    order: 3,
    x: 80,
    y: 60,
    timeRange: '11:00',
    duration: '30分钟',
    activityName: '点3',
    location: '作坊区',
  },
];

const insWp1 = insertWaypointOnSegment(routeMarkers, 'm1', 0, { x: 30, y: 25 });
routeMarkers = insWp1.markers;
assert.equal(routeMarkers[0].waypointsToNext?.length, 1);
assert.equal(routeMarkers[0].waypointsToNext?.[0].id, insWp1.waypointId);

routeMarkers = updateWaypointPosition(routeMarkers, 'm1', insWp1.waypointId, 32.34, 28.66);
assert.equal(routeMarkers[0].waypointsToNext?.[0].x, 32.3);
assert.equal(routeMarkers[0].waypointsToNext?.[0].y, 28.7);

const insWp2 = insertWaypointOnSegment(routeMarkers, 'm2', 0, { x: 65, y: 40 });
routeMarkers = insWp2.markers;
assert.equal(routeMarkers[1].waypointsToNext?.length, 1);

routeMarkers = removeWaypointFromSegment(routeMarkers, 'm1', insWp1.waypointId);
assert.equal(routeMarkers[0].waypointsToNext, undefined);
assert.equal(routeMarkers[1].waypointsToNext?.length, 1);

routeMarkers = insertWaypointOnSegment(routeMarkers, 'm1', 0, { x: 25, y: 35 }).markers;
routeMarkers = clearSegmentWaypoints(routeMarkers, 'm1');
assert.equal(routeMarkers[0].waypointsToNext, undefined);
assert.equal(routeMarkers[1].waypointsToNext?.length, 1);

routeMarkers = clearAllWaypoints(routeMarkers);
assert.equal(routeMarkers[1].waypointsToNext, undefined);

// 点位插入、移动重排、清理删除与受影响路段折点清理
routeMarkers = insertWaypointOnSegment(routeMarkers, 'm1', 0, { x: 28, y: 20 }).markers;
routeMarkers = insertWaypointOnSegment(routeMarkers, 'm2', 0, { x: 68, y: 35 }).markers;

const moved = moveMarkerOrder(routeMarkers, 0, 1);
assert.deepEqual(
  moved.map((m) => [m.id, m.order]),
  [
    ['m2', 1],
    ['m1', 2],
    ['m3', 3],
  ]
);
// m2->m1 与 m1->m3 的端点对都已变化，旧折点应被清理
assert.equal(moved[0].waypointsToNext, undefined);
assert.equal(moved[1].waypointsToNext, undefined);

const insertedMid = insertMarkerAfter(routeMarkers, 0, '游客中心');
assert.equal(insertedMid.markers.length, 4);
assert.deepEqual(
  insertedMid.markers.map((m) => m.order),
  [1, 2, 3, 4]
);
// 被拆分的 m1->m2 旧折点清空，未受影响的 m2->m3 保留
assert.equal(insertedMid.markers[0].waypointsToNext, undefined);
assert.equal(insertedMid.markers[1].x, 30);
assert.equal(insertedMid.markers[1].y, 10);
assert.equal(insertedMid.markers[2].waypointsToNext?.length, 1);

const removedMid = removeMarkerCleanly(insertedMid.markers, 'm2');
assert.deepEqual(
  removedMid.map((m) => [m.id, m.order]),
  [
    ['m1', 1],
    [insertedMid.markerId, 2],
    ['m3', 3],
  ]
);
// m2 被删后，其前驱新点位的 waypointsToNext 应保持为空
assert.equal(removedMid[1].waypointsToNext, undefined);

// SVG 折线与平滑曲线路径生成 & L 型折线中点箭头采样
const lShapePoints = [
  { x: 10, y: 10 },
  { x: 50, y: 10 },
  { x: 50, y: 50 },
];
const polyD = buildSvgPathD(lShapePoints, 'polyline');
assert.equal(polyD, 'M 10 10 L 50 10 L 50 50');

const smoothPts = buildSmoothPathPoints(lShapePoints, 6);
assert.ok(smoothPts.length > lShapePoints.length);
assert.deepEqual(smoothPts[0], lShapePoints[0]);
assert.deepEqual(smoothPts[smoothPts.length - 1], lShapePoints[2]);
const smoothD = buildSvgPathD(lShapePoints, 'smooth');
assert.ok(smoothD.startsWith('M 10 10 L '));

const segPts = getSegmentPoints(
  { ...routeMarkers[0], x: 10, y: 10, waypointsToNext: [{ id: 'w1', x: 50, y: 10 }] },
  { ...routeMarkers[1], x: 50, y: 50 }
);
assert.equal(segPts.length, 3);

// L 型等长两段（横40 + 竖40 = 80），50% 弧长恰好落在拐点 (50, 10)，75% 落在竖直段中点 (50, 30) 向下 (+90°)
const lMid = samplePolylineAtFraction(lShapePoints, 0.75, 1);
assert.ok(lMid);
assert.equal(Math.round(lMid.x), 50);
assert.equal(Math.round(lMid.y), 30);
assert.equal(Math.round(lMid.angleDeg), 90);
assert.equal(Math.round(lMid.totalLength), 80);

// 逐个减少折点：指定路段减少最后一个折点 & 全局优先/从后往前逐个减少
let reduceMarkers = clearAllWaypoints(routeMarkers);
reduceMarkers = insertWaypointOnSegment(reduceMarkers, 'm1', 0, { x: 20, y: 20 }).markers;
reduceMarkers = insertWaypointOnSegment(reduceMarkers, 'm1', 1, { x: 35, y: 30 }).markers;
reduceMarkers = insertWaypointOnSegment(reduceMarkers, 'm2', 0, { x: 70, y: 40 }).markers;
assert.equal(reduceMarkers[0].waypointsToNext?.length, 2);
assert.equal(reduceMarkers[1].waypointsToNext?.length, 1);

// 优先减 m1 的最后一个折点
reduceMarkers = removeLastWaypointOverall(reduceMarkers, 'm1');
assert.equal(reduceMarkers[0].waypointsToNext?.length, 1);
assert.equal(reduceMarkers[1].waypointsToNext?.length, 1);

// 未指定偏好时从后往前删掉 m2 的折点
reduceMarkers = removeLastWaypointOverall(reduceMarkers);
assert.equal(reduceMarkers[0].waypointsToNext?.length, 1);
assert.equal(reduceMarkers[1].waypointsToNext, undefined);

// 单段移除最后一个折点直至为空
reduceMarkers = removeLastWaypointFromSegment(reduceMarkers, 'm1');
assert.equal(reduceMarkers[0].waypointsToNext, undefined);

// 14. 地图点位同步至方案时间轴 & 路线模板复用验证
const baseSchedule = [
  {
    timeRange: '09:00-09:30',
    duration: '30分钟',
    activityName: '集合签到',
    location: '北门主入口',
    goalAndContent: '原有签到目标与分组规则',
    supportNotes: '原有接车与队旗分工',
  },
  {
    timeRange: '09:30-10:30',
    duration: '60分钟',
    activityName: '农耕采摘',
    location: '稻田餐厅小菜地',
    goalAndContent: '原有蔬菜认知教学目标',
    supportNotes: '原有手套与篮筐准备',
  },
];

const editedMarkersForSync = [
  {
    id: 'stop-2',
    order: 1,
    x: 40,
    y: 55,
    timeRange: '09:15-10:15',
    duration: '60分钟',
    activityName: '农耕采摘（先采后学）',
    location: '稻田餐厅小菜地',
  },
  {
    id: 'stop-new',
    order: 2,
    x: 68,
    y: 42,
    timeRange: '10:15-10:45',
    duration: '30分钟',
    activityName: '草坪拓展热身',
    location: '阳光大草坪',
  },
];

assert.equal(isMarkersOutOfSyncWithSchedule(editedMarkersForSync, baseSchedule), true);
const syncedSchedule = syncScheduleFromMarkers(editedMarkersForSync, baseSchedule);
assert.equal(syncedSchedule.length, 2);
// 匹配到“农耕采摘”并保留原有教学目标与支持备注
assert.equal(syncedSchedule[0].timeRange, '09:15-10:15');
assert.equal(syncedSchedule[0].goalAndContent, '原有蔬菜认知教学目标');
assert.equal(syncedSchedule[0].supportNotes, '原有手套与篮筐准备');
// 全新插入点位自动生成清晰默认内容
assert.equal(syncedSchedule[1].location, '阳光大草坪');
assert.ok(syncedSchedule[1].goalAndContent.includes('阳光大草坪'));
assert.equal(isMarkersOutOfSyncWithSchedule(editedMarkersForSync, syncedSchedule), false);

// 路线模板：整线套用 & 仅套折线
const sampleTemplate = {
  id: 'tpl-1',
  name: '标准绕湖亲子线',
  routeStyle: 'smooth',
  updatedAt: '2026-12-17T00:00:00Z',
  markers: [
    {
      id: 't1',
      order: 1,
      x: 52,
      y: 16,
      timeRange: '09:00-09:30',
      duration: '30分钟',
      activityName: '模板集合',
      location: '北门主入口',
      waypointsToNext: [{ id: 'tw1', x: 42, y: 30 }],
    },
    {
      id: 't2',
      order: 2,
      x: 36,
      y: 62,
      timeRange: '09:30-10:30',
      duration: '60分钟',
      activityName: '模板采摘',
      location: '稻田餐厅小菜地',
    },
  ],
};

const fullApplied = applyRouteTemplateFull(sampleTemplate);
assert.equal(fullApplied.routeStyle, 'smooth');
assert.equal(fullApplied.markers.length, 2);
assert.equal(fullApplied.markers[0].waypointsToNext?.length, 1);
assert.notEqual(fullApplied.markers[0].id, 't1');

const currentPlanMarkers = [
  {
    id: 'c1',
    order: 1,
    x: 10,
    y: 10,
    timeRange: '13:30-14:00',
    duration: '30分钟',
    activityName: '下午开营',
    location: '北门主入口',
  },
  {
    id: 'c2',
    order: 2,
    x: 90,
    y: 90,
    timeRange: '14:00-15:00',
    duration: '60分钟',
    activityName: '干花相框',
    location: '稻田餐厅小菜地',
  },
];

const wpOnlyApplied = applyRouteTemplateWaypointsToMarkers(currentPlanMarkers, sampleTemplate);
assert.equal(wpOnlyApplied.matchedStops, 2);
assert.equal(wpOnlyApplied.matchedSegments, 1);
assert.equal(wpOnlyApplied.routeStyle, 'smooth');
// 保留原时间与活动名称，复用模板坐标与折线
assert.equal(wpOnlyApplied.markers[0].timeRange, '13:30-14:00');
assert.equal(wpOnlyApplied.markers[0].activityName, '下午开营');
assert.equal(wpOnlyApplied.markers[0].x, 52);
assert.equal(wpOnlyApplied.markers[0].y, 16);
assert.equal(wpOnlyApplied.markers[0].waypointsToNext?.length, 1);
assert.equal(wpOnlyApplied.markers[0].waypointsToNext?.[0].x, 42);
assert.equal(wpOnlyApplied.markers[1].x, 36);
assert.equal(wpOnlyApplied.markers[1].y, 62);

// 15. labelPos 保留、雨天室内线自动生成与一键转入排期载荷/冲突检测
const sanitizedWithLabelPos = sanitizeRouteMarkers([
  { id: 's1', x: 25, y: 30, location: '北门', activityName: '集合', labelPos: 'top' },
  { id: 's2', x: 55, y: 60, location: '工坊', activityName: '手作', labelPos: 'invalid' },
]);
assert.equal(sanitizedWithLabelPos[0].labelPos, 'top');
assert.equal(sanitizedWithLabelPos[1].labelPos, undefined);

const rainyMarkers = buildInitialRainyMarkersFromPlan(
  { ...samplePlan, mapRouteMarkers: sanitizedWithLabelPos },
  {
    mapName: '测试园区图',
    imageDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
    zones: [
      { title: '稻田餐厅室内区', indoorOutdoor: '室内', x: 45, y: 55 },
      { title: '阳光大草坪', indoorOutdoor: '户外', x: 60, y: 40 },
    ],
  }
);
assert.equal(rainyMarkers.length, 2);
assert.ok(rainyMarkers[1].location.includes('稻田餐厅室内区'));

const calPayload = buildCalendarEventPayloadFromPlan(samplePlan, {
  date: '2026-12-20',
  startTime: '09:30',
});
assert.equal(calPayload.date, '2026-12-20');
assert.equal(calPayload.startTime, '09:30');
assert.equal(calPayload.people, `${samplePlan.meta.peopleCount}人`);
assert.ok(calPayload.materials.length > 0);
assert.ok(calPayload.flow.includes('田间拔萝卜'));

const calConflicts = detectCalendarDateConflicts(
  [
    {
      date: '2026-12-20',
      startTime: '09:00',
      name: '一中研学团',
      people: '80人',
      place: '稻田餐厅小菜地',
    },
    {
      date: '2026-12-21',
      startTime: '09:00',
      name: '次日团',
      people: '40人',
      place: '阳光草坪',
    },
  ],
  '2026-12-20',
  {
    ...samplePlan,
    schedule: [
      {
        timeRange: '09:30-11:00',
        duration: '90分钟',
        activityName: '田间拔萝卜',
        location: '稻田餐厅小菜地',
        goalAndContent: '拔萝卜',
        supportNotes: '手套',
      },
    ],
  }
);
assert.equal(calConflicts.length, 1);
assert.ok(calConflicts[0].includes('点位「稻田餐厅小菜地」可能撞车'));

// 16. 公文/Word 导出支持晴天主线 + 雨天室内线双图嵌入
const htmlWithDualMaps = renderOfficialDocHtml(
  {
    ...samplePlan,
    routeMapImageDataUrl: 'data:image/png;base64,SUNNYMAP',
    rainyRouteMapImageDataUrl: 'data:image/png;base64,RAINYMAP',
  },
  true,
  'client'
);
assert.ok(htmlWithDualMaps.includes('附图：园区研学路线与点位动线标注图'));
assert.ok(htmlWithDualMaps.includes('data:image/png;base64,SUNNYMAP'));
assert.ok(htmlWithDualMaps.includes('附图（雨天备选）：园区研学雨天室内动线标注图'));
assert.ok(htmlWithDualMaps.includes('data:image/png;base64,RAINYMAP'));

// 17. 标签自由偏移保留钳制 & 智能防重叠排版验证
const sanitizedOffsets = sanitizeRouteMarkers([
  { id: 'o1', x: 30, y: 30, location: '点A', activityName: '活动A', labelOffsetX: 50, labelOffsetY: -45 },
  { id: 'o2', x: 42, y: 30, location: '点B', activityName: '活动B', labelOffsetX: -12.34, labelOffsetY: 8.56 },
]);
assert.equal(sanitizedOffsets[0].labelOffsetX, 35);
assert.equal(sanitizedOffsets[0].labelOffsetY, -30);
assert.equal(sanitizedOffsets[1].labelOffsetX, -12.3);
assert.equal(sanitizedOffsets[1].labelOffsetY, 8.6);

const crowdedMarkers = [
  { id: 'k1', order: 1, x: 38, y: 32, timeRange: '09:30', duration: '30m', activityName: '集合', location: '北门' },
  { id: 'k2', order: 2, x: 50, y: 32, timeRange: '10:00', duration: '45m', activityName: '萌宠', location: '萌宠园' },
];
const arranged = autoLayoutMarkerLabels(crowdedMarkers, 1.4);
assert.equal(arranged.length, 2);
assert.equal(typeof arranged[0].labelOffsetX, 'number');
assert.equal(typeof arranged[1].labelOffsetX, 'number');
// 两点水平紧邻（间距12%），排好后的两个标签中心不应落在重叠区域
const c1x = arranged[0].x + (arranged[0].labelOffsetX ?? 0);
const c1y = arranged[0].y + (arranged[0].labelOffsetY ?? 0);
const c2x = arranged[1].x + (arranged[1].labelOffsetX ?? 0);
const c2y = arranged[1].y + (arranged[1].labelOffsetY ?? 0);
const labelsTooClose = Math.abs(c1x - c2x) < 12 && Math.abs(c1y - c2y) < 5;
assert.equal(labelsTooClose, false);

// 18. 时间轴在线修改 -> Word 正文、排程表与地图点位全链路前后一致
const planWithSections = {
  ...samplePlan,
  docTitle: '原研学方案标题',
  sections: [
    { level: 'h1', text: '一、活动总体思路' },
    { level: 'body', text: '围绕江南农耕开展实践体验。' },
    { level: 'h2', text: '（二）全流程分段线路安排' },
    { level: 'h4', text: '（1）旧开营（09:00-09:30）：旧描述。' },
    { level: 'h1', text: '三、物资保障与安全应急预案' },
    { level: 'body', text: '配齐防护手套与医药箱。' },
  ],
  mapRouteMarkers: [
    {
      id: 'stop-1',
      order: 1,
      x: 52,
      y: 18,
      timeRange: '09:00-09:30',
      duration: '30分钟',
      activityName: '集合签到',
      location: '北门主入口',
      labelOffsetX: 12,
      labelOffsetY: 0,
      waypointsToNext: [{ id: 'wp-keep', x: 48, y: 35 }],
    },
    {
      id: 'stop-2',
      order: 2,
      x: 38,
      y: 64,
      timeRange: '09:30-11:00',
      duration: '90分钟',
      activityName: '田间拔萝卜',
      location: '稻田餐厅小菜地',
    },
  ],
};

const editedSchedule = [
  {
    timeRange: '09:00-09:45',
    duration: '45分钟',
    activityName: '开营仪式与分组破冰',
    location: '北门主入口',
    goalAndContent: '分组发放冬日暖艺任务卡并强调安全规范',
    supportNotes: '主导师提前到岗',
  },
  {
    timeRange: '09:45-12:00',
    duration: '135分钟',
    activityName: '石磨豆浆与干花相框轮转体验',
    location: '稻田餐厅小菜地',
    goalAndContent: 'AB组交替体验非遗石磨与植物标本干花相框',
    supportNotes: '准备豆浆杯与相框材料包',
  },
];

const syncedSections = syncPlanSectionsWithSchedule(planWithSections.sections, editedSchedule);
assert.ok(syncedSections.some((n) => n.text.includes('开营仪式与分组破冰')));
assert.ok(syncedSections.some((n) => n.text.includes('石磨豆浆与干花相框轮转体验')));
assert.ok(!syncedSections.some((n) => n.text.includes('旧开营')));
assert.ok(syncedSections.some((n) => n.text === '三、物资保障与安全应急预案'));

const syncedMap = syncMarkersFromSchedule(
  editedSchedule,
  planWithSections.mapRouteMarkers,
  null
);
assert.equal(syncedMap.length, 2);
// 保留原有位置、标签偏移与未变动相邻点的折点
assert.equal(syncedMap[0].x, 52);
assert.equal(syncedMap[0].labelOffsetX, 12);
assert.equal(syncedMap[0].waypointsToNext?.length, 1);
assert.equal(syncedMap[1].activityName, '石磨豆浆与干花相框轮转体验');

const fullyUpdatedPlan = applyEditedScheduleToPlan(
  planWithSections,
  editedSchedule,
  null,
  { docTitle: '更新后的冬季亲子研学方案' }
);
assert.equal(fullyUpdatedPlan.docTitle, '更新后的冬季亲子研学方案');
assert.equal(fullyUpdatedPlan.meta.totalDuration, '3 小时');
const updatedWordHtml = renderOfficialDocHtml(fullyUpdatedPlan, true, 'client').replace(/<[^>]+>/g, '');
assert.ok(updatedWordHtml.includes('更新后的冬季亲子研学方案'));
assert.ok(updatedWordHtml.includes('开营仪式与分组破冰'));
assert.ok(updatedWordHtml.includes('AB组交替体验非遗石磨与植物标本干花相框'));
assert.ok(!updatedWordHtml.includes('旧开营'));

// 19. 自定义关键词批量解析与资源推荐加权验证
const parsedKws = parseImportedKeywords('不要游戏对抗， 围炉煮茶、适合穿正装; 围炉煮茶\n可带走伴手礼');
assert.deepEqual(parsedKws, ['不要游戏对抗', '围炉煮茶', '适合穿正装', '可带走伴手礼']);

const kwMatch = matchResourcesForDemand(
  {
    prompt: '部门半日团建',
    audience: '企业团建',
    customKeywords: ['围炉煮茶', '香包'],
  },
  [
    {
      id: 'case-tea',
      scope: 'internal_case',
      title: '秋季围炉煮茶雅集非遗香包体验',
      tags: '围炉煮茶,休闲团建',
      content: '适合不喜对抗的公司部门，品茶做香包',
    },
    {
      id: 'case-pk',
      scope: 'internal_case',
      title: '户外撕名牌拓展竞技日',
      tags: '对抗,拓展',
      content: '分组竞技比拼',
    },
  ],
  []
);
assert.equal(kwMatch.internalCases[0].id, 'case-tea');
assert.ok(kwMatch.internalCases[0].score > kwMatch.internalCases[1].score);

// 20. 园区真实道路网清洗、Dijkstra 多跳最短路寻路、自动沿路填充折点与沉淀回写
const sanitizedRoads = sanitizeRoadEdges([
  {
    id: 'r1',
    fromZone: '北门主入口',
    toZone: '北门主入口',
    walkingMinutes: 3,
    waypoints: [],
  },
  {
    id: 'r2',
    fromZone: '北门主入口',
    toZone: '西门步道',
    walkingMinutes: 4,
    pathType: 'road',
    note: '沿永钢大道南侧步行',
    waypoints: [{ x: 35, y: 22 }, { x: 24, y: 38 }],
  },
  {
    id: 'r3',
    fromZone: '西门步道',
    toZone: '肥米粒萌宠乐园',
    walkingMinutes: 6,
    pathType: 'bridge',
    note: '走西侧南桥过水系，严禁穿湖',
    waypoints: [{ x: 16, y: 65 }, { x: 28, y: 74 }],
  },
  // 反向重复边应被去重
  {
    id: 'r2-dup',
    fromZone: '西门步道',
    toZone: '北门主入口',
    walkingMinutes: 9,
    waypoints: [],
  },
]);
assert.equal(sanitizedRoads.length, 2);

const roadParkMap = {
  mapName: '江南农耕文化园实景图',
  imageDataUrl: '',
  zones: [
    { title: '北门主入口', x: 56, y: 18 },
    { title: '西门步道', x: 18, y: 45 },
    { title: '肥米粒萌宠乐园', x: 42, y: 72 },
  ],
  roadEdges: sanitizedRoads,
};

const forwardPath = findParkRoadPath('北门主入口', '肥米粒萌宠乐园', roadParkMap);
assert.ok(forwardPath);
assert.equal(forwardPath.walkingMinutes, 10);
assert.deepEqual(forwardPath.viaZones, ['西门步道']);
// 多跳依次拼接 r2 的 2 个折点 + 中间点 西门步道(18,45) + r3 的 2 个折点
assert.equal(forwardPath.waypoints.length, 5);
assert.deepEqual(forwardPath.waypoints[0], { x: 35, y: 22 });

const reversePath = findParkRoadPath('肥米粒萌宠乐园', '北门主入口', roadParkMap);
assert.ok(reversePath);
assert.equal(reversePath.walkingMinutes, 10);
assert.deepEqual(reversePath.waypoints[0], { x: 28, y: 74 });

const routedMarkers = buildInitialMapMarkersFromPlan(
  {
    ...samplePlan,
    mapRouteMarkers: undefined,
    schedule: [
      {
        timeRange: '09:30-10:00',
        duration: '30分钟',
        activityName: '集合入园',
        location: '北门主入口',
        goalAndContent: '入园',
        supportNotes: '引导',
      },
      {
        timeRange: '10:00-11:00',
        duration: '60分钟',
        activityName: '萌宠喂养',
        location: '肥米粒萌宠乐园',
        goalAndContent: '互动',
        supportNotes: '安全',
      },
    ],
  },
  roadParkMap
);
assert.equal(routedMarkers.length, 2);
assert.equal(routedMarkers[0].waypointsToNext?.length, 5);

const roadWalkEst = estimateSegmentWalkingMinutes(routedMarkers[0], routedMarkers[1], roadParkMap);
assert.equal(roadWalkEst.source, 'road_network');
assert.equal(roadWalkEst.minutes, 10);
assert.equal(roadWalkEst.viaZones[0], '西门步道');

const fallbackWalkEst = estimateSegmentWalkingMinutes(routedMarkers[0], routedMarkers[1], null);
assert.equal(fallbackWalkEst.source, 'distance_estimate');
assert.ok(fallbackWalkEst.minutes >= 1);

const extractedBack = extractRoadEdgesFromMarkers(
  [
    {
      ...routedMarkers[0],
      location: '北门主入口',
      waypointsToNext: [{ id: 'w1', x: 50, y: 30 }],
    },
    {
      id: 'stop-new',
      order: 2,
      x: 68,
      y: 55,
      timeRange: '10:30-11:30',
      duration: '60分钟',
      activityName: '非遗作坊',
      location: '作坊街',
    },
  ],
  roadParkMap.zones,
  sanitizedRoads
);
assert.equal(extractedBack.addedCount, 1);
assert.equal(extractedBack.roadEdges.length, 3);
const addedEdge = extractedBack.roadEdges.find((e) => e.toZone === '作坊街');
assert.ok(addedEdge);
assert.equal(addedEdge.waypoints.length, 1);

// 21. 图一地图打点与图二「园区实景设施」双向合并与属性头防重复解析
const stripped = stripZoneAttributeHeader(
  '【空间属性】室内 ｜ 相邻分区：阳光草坪、农家乐园 ｜ 真实道路直达：阳光草坪(步行3分)\n包含豆腐坊与豆浆体验。'
);
assert.equal(stripped.indoorOutdoor, '室内');
assert.equal(stripped.adjacentZones, '阳光草坪、农家乐园');
assert.equal(stripped.cleanContent, '包含豆腐坊与豆浆体验。');

const mergedZonesRes = mergeParkResourcesIntoMapZones(
  [
    {
      title: '作坊街',
      category: '室内工坊',
      indoorOutdoor: '室内',
      capacity: '400人',
      durationHint: '20分钟',
      seasonHint: '全年',
      adjacentZones: '农家乐园',
      tags: '室内,作坊',
      content: '已有地图说明',
      x: 72.2,
      y: 43,
      selected: true,
    },
  ],
  [
    {
      title: '作坊街',
      category: '室内工坊',
      content: '【空间属性】室内 ｜ 相邻分区：农家乐园\n被包裹的新描述',
    },
    {
      title: '海狮表演场',
      category: '园区实景场地',
      capacity: '最多400人',
      durationHint: '20分钟',
      seasonHint: '全年',
      tags: '户外,萌宠',
      content: '在萌宠乐园（南区块），序号3，平日10:00/13:00/15:00',
    },
  ]
);
assert.equal(mergedZonesRes.addedCount, 1);
assert.equal(mergedZonesRes.zones.length, 2);
// 已存在的分区保留原有地图打点坐标且不覆盖已有详细说明
assert.equal(mergedZonesRes.zones[0].x, 72.2);
assert.equal(mergedZonesRes.zones[0].y, 43);
assert.equal(mergedZonesRes.zones[0].content, '已有地图说明');
// 图二手工录入的新设施进入图一清单并保持待定位状态
assert.equal(mergedZonesRes.zones[1].title, '海狮表演场');
assert.equal(mergedZonesRes.zones[1].indoorOutdoor, '户外');
assert.equal(mergedZonesRes.zones[1].x, undefined);
assert.equal(mergedZonesRes.zones[1].y, undefined);

console.log('Passed: demand auto-extract, resource matching, audience profiles, dual-edition export & park-map route tests.');
