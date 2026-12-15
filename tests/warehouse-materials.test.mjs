import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {
  parseWorkbookBuffer,
  pickDefaultImportSheetNames,
} from '../lib/warehouse-excel-import.ts';
import { classifyWarehouseMaterial } from '../lib/warehouse-material-classify.ts';

// 测试：研学仓库现有物资与区块管理核心业务逻辑

// 1. 模拟物料数据
const testMaterials = [
  {
    id: 'm1',
    name: '手工编织斗笠草帽',
    zone: '西门隔壁仓库',
    category: '农耕工具',
    quantity: 60,
    unit: '顶',
    safeQuantity: 20,
    specification: '手工竹编带防风系带',
    status: 'normal',
    note: '悬挂于 西门隔壁仓库农具墙',
  },
  {
    id: 'm2',
    name: '传统双耳青石小石磨',
    zone: '稻田餐厅仓库',
    category: '农耕工具',
    quantity: 8,
    unit: '台',
    safeQuantity: 2,
    specification: '直径20cm 天然青石',
    status: 'normal',
    note: '稻田餐厅手作台专用',
  },
  {
    id: 'm3',
    name: '扎染天然植物蓼蓝染液',
    zone: '摩天轮仓库',
    category: '手工非遗',
    quantity: 3,
    unit: '瓶',
    safeQuantity: 5, // 低于安全库存
    specification: '500ml 纯天然植物萃取',
    status: 'normal',
    note: '避光保存',
  },
  {
    id: 'm4',
    name: '儿童防刺防滑农耕手套',
    zone: '', // 未分配区块
    category: '防护安全',
    quantity: 0, // 缺货
    unit: '双',
    safeQuantity: 30,
    specification: '乳胶加厚耐磨',
    status: 'normal',
    note: '小森林营地总务箱待分拣',
  },
];

// 2. 统计指标计算测试
function computeStats(list) {
  const zoneSet = new Set();
  let totalQty = 0;
  let lowStockCount = 0;

  for (const item of list) {
    if (item.zone.trim()) zoneSet.add(item.zone.trim());
    totalQty += item.quantity;
    if (item.quantity === 0 || (item.safeQuantity > 0 && item.quantity <= item.safeQuantity)) {
      lowStockCount++;
    }
  }

  return {
    totalKinds: list.length,
    totalQuantity: totalQty,
    zoneCount: zoneSet.size,
    lowStockCount,
    zones: Array.from(zoneSet).sort(),
  };
}

const stats = computeStats(testMaterials);
assert.equal(stats.totalKinds, 4, '品类数应为 4');
assert.equal(stats.totalQuantity, 71, '总库存应为 60+8+3+0 = 71');
assert.equal(stats.zoneCount, 3, '区块数应为 3 (西门隔壁仓库, 摩天轮仓库, 稻田餐厅仓库)');
assert.equal(stats.lowStockCount, 2, '待补货应为 2 (蓼蓝染液低于安全库存5，手套缺货0)');

// 3. 区块与品名关键词模糊过滤逻辑测试
function filterMaterials(list, query, zone) {
  return list.filter((item) => {
    if (query) {
      const q = query.toLowerCase();
      const match =
        item.name.toLowerCase().includes(q) ||
        item.zone.toLowerCase().includes(q) ||
        item.specification.toLowerCase().includes(q) ||
        item.note.toLowerCase().includes(q);
      if (!match) return false;
    }
    if (zone && zone !== 'all') {
      if (zone === '__unassigned__') {
        if (item.zone.trim() !== '') return false;
      } else if (item.zone !== zone) {
        return false;
      }
    }
    return true;
  });
}

// 搜区块关键字 "摩天轮"
const matchedByZone = filterMaterials(testMaterials, '摩天轮', 'all');
assert.equal(matchedByZone.length, 1);
assert.equal(matchedByZone[0].id, 'm3');

// 搜未分配区块
const unassigned = filterMaterials(testMaterials, '', '__unassigned__');
assert.equal(unassigned.length, 1);
assert.equal(unassigned[0].id, 'm4');

// 4. 活动所需物资与仓库明细及所在区块的智能匹配测试
function matchWarehouseItem(whList, activityMaterialName) {
  const clean = activityMaterialName.trim().toLowerCase();
  const exact = whList.find((w) => w.name.trim().toLowerCase() === clean);
  if (exact) return exact;
  return whList.find((w) => clean.includes(w.name.trim().toLowerCase()) || w.name.trim().toLowerCase().includes(clean)) || null;
}

const matched1 = matchWarehouseItem(testMaterials, '草帽');
assert.ok(matched1, '活动所需「草帽」应模糊匹配到仓库中的「手工编织斗笠草帽」');
assert.equal(matched1.zone, '西门隔壁仓库');

const matched2 = matchWarehouseItem(testMaterials, '传统双耳青石小石磨');
assert.ok(matched2, '精确匹配小石磨');
assert.equal(matched2.zone, '稻田餐厅仓库');

// 5. Excel 批量导入多 Sheet 默认选择、隐藏行过滤与盘盈计算测试
function buildDualHeaderWorkbookBuffer({ markFirstSheetHidden = false } = {}) {
  const wb = XLSX.utils.book_new();
  const headerRows = [
    ['苏州永联旅游管理有限公司账外资产管理台账'],
    ['序号', '资产类别', '名称', '规格', '单位', '用途', '存放地点', '责任人', '上期结存', '新增', '盘盈', '盘亏', '库存'],
    ['', '', '', '', '', '', '', '', '数量', '数量', '数量', '数量', '数量'],
  ];

  const companySheet = XLSX.utils.aoa_to_sheet([
    ...headerRows,
    [1, '低值易耗品', '微波炉', '', '个', '厨具', '西门售票室', '顾小兵', 1, 0, 0, 0, 1],
    [2, '低值易耗品', '验钞机', '', '台', '验钞', '西门售票室', '顾小兵', 2, 0, 0, 0, 2],
    [3, '低值易耗品', '隐藏行物资', '', '个', '办公', '北门仓库', '顾小兵', 5, 0, 0, 0, 5],
  ]);
  companySheet['!rows'] = [undefined, undefined, undefined, undefined, undefined, { hidden: true }];

  const warehouseSheet = XLSX.utils.aoa_to_sheet([
    ...headerRows,
    [164, '低值易耗品', '投箭', '', '根', '研学', '摩天轮仓库', '陈凯航', 27, 0, 0, 0, 27],
    // 库存列留空，触发 上期结存(10) + 新增(5) + 盘盈(3) - 盘亏(2) = 16
    [165, '低值易耗品', '画桶', '', '个', '研学', '摩天轮仓库', '陈凯航', 10, 5, 3, 2, null],
    [166, '低值易耗品', '零库存道具', '', '个', '研学', '摩天轮仓库', '陈凯航', 1, 0, 0, 1, 0],
  ]);

  XLSX.utils.book_append_sheet(wb, companySheet, '苏州永联旅游管理有限公司');
  XLSX.utils.book_append_sheet(wb, warehouseSheet, '摩天轮仓库账外物资');
  if (markFirstSheetHidden) {
    // SheetJS write_wb_xml 会在首表隐藏时写出 <workbookView firstSheet="1" activeTab="1"/>
    wb.Workbook = { Sheets: [{ Hidden: 1 }, { Hidden: 0 }] };
  }
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', cellStyles: true });
}

// Case A: activeTab 指向第二个工作表时，仅默认选中当前活跃表，且过滤隐藏行、正确计算盘盈
const parsedWithActive = parseWorkbookBuffer(buildDualHeaderWorkbookBuffer({ markFirstSheetHidden: true }));
assert.equal(parsedWithActive.length, 2);
assert.equal(parsedWithActive[0].items.length, 2, '应跳过隐藏行（第 3 条隐藏行物资）');
assert.equal(parsedWithActive[0].hiddenRowsSkipped, 1);
assert.equal(parsedWithActive[1].isActive, true);
assert.equal(parsedWithActive[1].items[1].quantity, 16, '盘盈应做加法：10 + 5 + 3 - 2 = 16');
assert.deepEqual(
  pickDefaultImportSheetNames(parsedWithActive),
  ['摩天轮仓库账外物资'],
  '有 activeTab 时应仅默认选中当前工作表'
);

// Case B: 无 activeTab（如 .xls）时，自动识别专用仓库/研学工作表而不全选
const parsedWithoutActive = parseWorkbookBuffer(buildDualHeaderWorkbookBuffer({ markFirstSheetHidden: false }));
assert.deepEqual(
  pickDefaultImportSheetNames(parsedWithoutActive),
  ['摩天轮仓库账外物资'],
  '无 activeTab 时应优先仅选中专用仓库/研学工作表'
);

// Case C: activeTab 优先于工作表名称启发式
const genericActive = parsedWithoutActive.map((sheet, idx) => ({
  ...sheet,
  sheetName: idx === 0 ? '总账表' : '分表',
  isActive: idx === 0,
}));
assert.deepEqual(
  pickDefaultImportSheetNames(genericActive),
  ['总账表'],
  '存在 activeTab 时应优先选中当前活跃工作表'
);

// 6. 仓库现有材料分类（手工研学 vs 食育厨具）测试
assert.equal(classifyWarehouseMaterial({ name: '冰皮预拌粉', category: '研学' }), 'food');
assert.equal(classifyWarehouseMaterial({ name: '月饼模具', category: '研学' }), 'food');
assert.equal(classifyWarehouseMaterial({ name: '空气炸锅', category: '厨具' }), 'food');
assert.equal(classifyWarehouseMaterial({ name: '寿司卷帘', category: '厨具' }), 'food');
assert.equal(classifyWarehouseMaterial({ name: '干花', category: '研学' }), 'craft');
assert.equal(classifyWarehouseMaterial({ name: '相框', category: '研学' }), 'craft');
assert.equal(classifyWarehouseMaterial({ name: '可涂色纸鸢', category: '研学' }), 'craft');
assert.equal(classifyWarehouseMaterial({ name: '香包', category: '研学' }), 'craft');
assert.equal(classifyWarehouseMaterial({ name: '交换机', category: '维修' }), 'other');

console.log('Passed: warehouse materials stats, zone extraction, search filtering, activity-warehouse matching, and Excel multi-sheet import.');
