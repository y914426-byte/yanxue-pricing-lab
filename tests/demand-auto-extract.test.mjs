import assert from 'node:assert/strict';
import { extractDemandFieldsFromText } from '../lib/demand-auto-extract.ts';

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

console.log('Passed: demand auto-extract tests (natural text, time ranges, Chinese numbers, labeled briefs).');
