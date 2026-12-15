export type WarehouseMaterialRole = 'craft' | 'food' | 'other';

export type WarehouseMaterialLite = {
  name: string;
  zone: string;
  category: string;
  quantity: number;
  unit: string;
};

export function classifyWarehouseMaterial(m: {
  name: string;
  category: string;
}): WarehouseMaterialRole {
  const hay = `${m.category} ${m.name}`.toLowerCase();
  if (
    /厨具|食育|烘焙|餐|锅|碗|勺|筷|烤|炸锅|电磁炉|擀面杖|打蛋|月饼|预拌粉|寿司|榨汁|电饭煲|消毒柜|冰箱|保鲜膜|量杯|菜板|菜刀|围裙|打谷|饮水/.test(
      hay
    )
  ) {
    return 'food';
  }
  if (
    /研学|手工|非遗|画|纸|笔|香包|干花|相框|麻绳|铁丝|扎丝|剪刀|纸鸢|投箭|飞盘|套圈|气球|彩|磨|染|粘|绳|框|垫|相机|相纸|贺卡|奖牌|挖沙/.test(
      hay
    )
  ) {
    return 'craft';
  }
  return 'other';
}

export function formatWarehouseMaterialSummary(m: WarehouseMaterialLite): string {
  return `${m.name}（${m.zone || '主仓'}｜${m.category}｜现存 ${m.quantity}${m.unit}）`;
}
