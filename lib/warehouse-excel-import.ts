import * as XLSX from 'xlsx';

export type ParsedWarehouseImportItem = {
  name: string;
  zone: string;
  category: string;
  quantity: number;
  unit: string;
  safeQuantity: number;
  specification: string;
  unitPrice: number;
  supplier: string;
  status: string;
  note: string;
  sheetName: string;
  rowNumber: number;
};

export type ParsedWorkbookSheet = {
  sheetName: string;
  templateType: 'dual_header_asset_ledger' | 'standard_table';
  items: ParsedWarehouseImportItem[];
  skippedRows: number;
};

function cleanCellStr(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    return v.toISOString().slice(0, 10);
  }
  return String(v).replace(/\s+/g, ' ').trim();
}

function safeFiniteNumber(v: unknown): number | null {
  if (typeof v === 'number') {
    return Number.isFinite(v) ? v : null;
  }
  if (typeof v === 'string') {
    const cleaned = v.replace(/[,，\s]/g, '').trim();
    if (!cleaned) return null;
    if (/^-?\d+(\.\d+)?$/.test(cleaned)) {
      const n = Number(cleaned);
      return Number.isFinite(n) ? n : null;
    }
    return null;
  }
  return null;
}

function isSummaryOrInvalidName(name: string): boolean {
  if (!name) return true;
  const compact = name.replace(/\s+/g, '');
  if (/^(合计|总计|小计|汇总|名称|序号)$/i.test(compact)) return true;
  return false;
}

/**
 * 识别双行合并表头（例如《苏州永联旅游管理有限公司账外资产管理台账》）
 */
function findDualHeaderRow(rows: unknown[][]): {
  headerRowIdx: number;
  subHeaderRowIdx: number;
  isDual: boolean;
} | null {
  const maxScan = Math.min(rows.length, 12);
  for (let r = 0; r < maxScan; r += 1) {
    const rowStrs = (rows[r] || []).map(cleanCellStr);
    const hasNameCol = rowStrs.some(
      (s) => s === '名称' || s === '物资名称' || s === '物资品名' || s === '品名' || s === '资产名称'
    );
    if (!hasNameCol) continue;

    const nextRowStrs = (rows[r + 1] || []).map(cleanCellStr);
    const nextQtyCount = nextRowStrs.filter((s) => s === '数量' || s === '金额').length;
    const isDual = nextQtyCount >= 2;
    return {
      headerRowIdx: r,
      subHeaderRowIdx: isDual ? r + 1 : r,
      isDual,
    };
  }
  return null;
}

function buildCombinedHeaders(rows: unknown[][], headerRowIdx: number, isDual: boolean): string[] {
  const topRow = rows[headerRowIdx] || [];
  const subRow = isDual ? rows[headerRowIdx + 1] || [] : [];
  const maxCols = Math.max(topRow.length, subRow.length);

  // 对双行表头做合并单元格横向传播（如“上期结存”“新增”“库存”占两列：数量+金额）
  const propagatedTop: string[] = [];
  let lastGroup = '';
  for (let c = 0; c < maxCols; c += 1) {
    const rawTop = cleanCellStr(topRow[c]);
    const rawSub = isDual ? cleanCellStr(subRow[c]) : '';
    if (rawTop) {
      lastGroup = rawTop;
      propagatedTop[c] = rawTop;
    } else if (isDual && (rawSub === '数量' || rawSub === '金额')) {
      propagatedTop[c] = lastGroup;
    } else {
      lastGroup = '';
      propagatedTop[c] = '';
    }
  }

  const combined: string[] = [];
  for (let c = 0; c < maxCols; c += 1) {
    const t = propagatedTop[c] || '';
    const s = isDual ? cleanCellStr(subRow[c]) : '';
    if (t && s && t !== s) {
      combined[c] = `${t}_${s}`;
    } else {
      combined[c] = t || s;
    }
  }
  return combined;
}

function findColIndex(headers: string[], candidates: string[]): number {
  for (const cand of candidates) {
    const idx = headers.findIndex((h) => h === cand);
    if (idx !== -1) return idx;
  }
  for (const cand of candidates) {
    const idx = headers.findIndex((h) => h.includes(cand));
    if (idx !== -1) return idx;
  }
  return -1;
}

function parseSingleSheet(sheetName: string, sheet: XLSX.WorkSheet): ParsedWorkbookSheet {
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: null,
    raw: true,
  });

  if (!rows || rows.length === 0) {
    return {
      sheetName,
      templateType: 'standard_table',
      items: [],
      skippedRows: 0,
    };
  }

  const headerInfo = findDualHeaderRow(rows);
  if (!headerInfo) {
    return {
      sheetName,
      templateType: 'standard_table',
      items: [],
      skippedRows: rows.length,
    };
  }

  const headers = buildCombinedHeaders(rows, headerInfo.headerRowIdx, headerInfo.isDual);
  const dataStartIdx = headerInfo.subHeaderRowIdx + 1;

  const colName = findColIndex(headers, ['名称', '物资名称', '物资品名', '品名', '资产名称']);
  const colZone = findColIndex(headers, ['存放地点', '所在区块', '库区', '存放位置', '仓库']);
  const colCategory = findColIndex(headers, ['用途', '物资分类', '分类', '类别']);
  const colAssetType = findColIndex(headers, ['资产类别', '资产分类']);
  const colSpec = findColIndex(headers, ['规格', '规格型号', '型号']);
  const colAssetNo = findColIndex(headers, ['资产编号', '编号']);
  const colUnit = findColIndex(headers, ['单位', '计量单位']);
  const colUnitPrice = findColIndex(headers, ['资产原值', '单价', '参考单价']);
  const colStatus = findColIndex(headers, ['使用状况', '状态']);
  const colDate = findColIndex(headers, ['使用日期', '购置日期', '入库日期']);
  const colOwner = findColIndex(headers, ['责任人', '保管人', '供应商']);
  const colNote = findColIndex(headers, ['备注', '存放备注', '说明']);
  const colSafeQty = findColIndex(headers, ['安全库存']);

  // 数量列映射（兼容双表头台账的结存、新增、出库与库存列）
  const colStockQty = findColIndex(headers, ['库存_数量', '现有库存', '当前库存', '库存数量', '库存', '数量']);
  const colPrevQty = findColIndex(headers, ['上期结存_数量', '期初数量']);
  const colAddQty = findColIndex(headers, ['新增_数量', '本月新增_数量', '入库数量']);
  const minusQtyCols = headers
    .map((h, i) => ({ h, i }))
    .filter(
      ({ h, i }) =>
        i !== colStockQty &&
        i !== colPrevQty &&
        i !== colAddQty &&
        i !== colSafeQty &&
        (h.endsWith('_数量') ||
          h.includes('出库') ||
          h.includes('报废') ||
          h.includes('减少') ||
          h.includes('盘亏') ||
          h.includes('调出') ||
          h.includes('领用'))
    )
    .map((x) => x.i);

  if (colName === -1) {
    return {
      sheetName,
      templateType: headerInfo.isDual ? 'dual_header_asset_ledger' : 'standard_table',
      items: [],
      skippedRows: rows.length,
    };
  }

  const items: ParsedWarehouseImportItem[] = [];
  let skippedRows = 0;

  for (let r = dataStartIdx; r < rows.length; r += 1) {
    const row = rows[r] || [];
    const name = cleanCellStr(row[colName]);
    if (isSummaryOrInvalidName(name)) {
      skippedRows += 1;
      continue;
    }

    const zone = (colZone !== -1 ? cleanCellStr(row[colZone]) : '') || '未分配库区';
    const rawUsage = colCategory !== -1 ? cleanCellStr(row[colCategory]) : '';
    const rawAssetType = colAssetType !== -1 ? cleanCellStr(row[colAssetType]) : '';
    const category = rawUsage || rawAssetType || '常规物资';

    const unit = (colUnit !== -1 ? cleanCellStr(row[colUnit]) : '') || '件';

    const specText = colSpec !== -1 ? cleanCellStr(row[colSpec]) : '';
    const assetNoText = colAssetNo !== -1 ? cleanCellStr(row[colAssetNo]) : '';
    const specification = [specText, assetNoText ? `编号:${assetNoText}` : '']
      .filter(Boolean)
      .join(' ｜ ')
      .slice(0, 120);

    const unitPriceRaw = colUnitPrice !== -1 ? safeFiniteNumber(row[colUnitPrice]) : null;
    const unitPrice = unitPriceRaw !== null && unitPriceRaw >= 0 ? Math.round(unitPriceRaw * 100) / 100 : 0;

    const ownerText = colOwner !== -1 ? cleanCellStr(row[colOwner]) : '';
    const supplier = ownerText ? `责任人：${ownerText}` : '';

    const rawStatusText = colStatus !== -1 ? cleanCellStr(row[colStatus]) : '';
    const rawDateText = colDate !== -1 ? cleanCellStr(row[colDate]) : '';
    const rawNoteText = colNote !== -1 ? cleanCellStr(row[colNote]) : '';
    const noteParts = [
      rawAssetType && rawUsage && rawAssetType !== rawUsage ? `资产类别:${rawAssetType}` : '',
      rawStatusText ? `状况:${rawStatusText}` : '',
      rawDateText ? `启用:${rawDateText}` : '',
      rawNoteText,
    ].filter(Boolean);
    const note = noteParts.join(' ｜ ').slice(0, 300);

    // 数量精准核算：优先读取库存数量列，若库存公式结果缺失则按 上期结存 + 新增 - 各类减少/盘亏 计算
    let quantity = 0;
    const directStock = colStockQty !== -1 ? safeFiniteNumber(row[colStockQty]) : null;
    if (directStock !== null) {
      quantity = Math.max(0, Math.round(directStock * 100) / 100);
    } else {
      const prevQty = colPrevQty !== -1 ? safeFiniteNumber(row[colPrevQty]) ?? 0 : 0;
      const addQty = colAddQty !== -1 ? safeFiniteNumber(row[colAddQty]) ?? 0 : 0;
      let minusSum = 0;
      for (const mCol of minusQtyCols) {
        minusSum += safeFiniteNumber(row[mCol]) ?? 0;
      }
      quantity = Math.max(0, Math.round((prevQty + addQty - minusSum) * 100) / 100);
    }

    const safeQtyRaw = colSafeQty !== -1 ? safeFiniteNumber(row[colSafeQty]) : null;
    const safeQuantity =
      safeQtyRaw !== null && safeQtyRaw >= 0
        ? safeQtyRaw
        : quantity > 0
        ? Math.min(5, Math.max(1, Math.floor(quantity * 0.2)))
        : 1;

    items.push({
      name: name.slice(0, 100),
      zone: zone.slice(0, 80),
      category: category.slice(0, 60),
      quantity,
      unit: unit.slice(0, 20),
      safeQuantity,
      specification,
      unitPrice,
      supplier: supplier.slice(0, 80),
      status: rawStatusText.includes('报废') || rawStatusText.includes('损坏') ? 'maintenance' : 'normal',
      note,
      sheetName,
      rowNumber: r + 1,
    });
  }

  return {
    sheetName,
    templateType: headerInfo.isDual ? 'dual_header_asset_ledger' : 'standard_table',
    items,
    skippedRows,
  };
}

export function parseWorkbookBuffer(buffer: ArrayBuffer | Uint8Array): ParsedWorkbookSheet[] {
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  return workbook.SheetNames.map((name) => {
    const sheet = workbook.Sheets[name];
    return parseSingleSheet(name, sheet);
  }).filter((s) => s.items.length > 0);
}

export async function parseWarehouseExcelFile(file: File): Promise<ParsedWorkbookSheet[]> {
  const buf = await file.arrayBuffer();
  return parseWorkbookBuffer(buf);
}

export function isStudyActivityMaterial(item: ParsedWarehouseImportItem): boolean {
  const hay = `${item.category} ${item.name} ${item.note} ${item.zone}`.toLowerCase();
  return /研学|活动|农耕|稻田|农具|手工|非遗|拓展|游客|营地|道具|草帽|篮|镰刀|磨|染|苗/.test(
    hay
  );
}
