import assert from 'node:assert/strict';
import {
  extractNoteFromXhsHtml,
  formatStructuredCourseContent,
  isBlockedOrGenericXhsTitle,
  isBlockedXhsUrl,
  parseXhsShareInput,
} from '../lib/xhs-parser.ts';

// 1. 准确解析小红书 PC/App 分享口令中的真实标题与作者（不再退化为“小红书”）
const rawShare =
  '07 【哪个天才想出来的甘蔗烤鸡活动‼️ - 小风车亲子活动 | 小红书 - 你的生活兴趣社区】 LTCdDe6RFxM3AmD https://www.xiaohongshu.com/discovery/item/6b03c3be000000002a029df3?source=webshare&xhsshare=pc_web&xsec_token=ABbzq5IXEDaJThNmtuO3EVtPGodbHYGP_cROpbUxaCnoI=&xsec_source=pc_share';

const parsed = parseXhsShareInput(rawShare);
assert.equal(parsed.shareTitle, '哪个天才想出来的甘蔗烤鸡活动‼️');
assert.equal(parsed.shareAuthor, '小风车亲子活动');
assert.ok(parsed.url?.startsWith('https://www.xiaohongshu.com/discovery/item/6b03c3be000000002a029df3'));
assert.equal(parsed.pastedBody, '');

// 2. 连同正文一起粘贴时应正确识别 pastedBody
const shareWithBody = `${rawShare}

这次我们带着小朋友走进农场，开启了一场特别的「荒野小厨神·甘蔗烤鸡」探索之旅！
从认识野外生存知识，到动手准备食材、学习生火和净水知识，再到亲手参与甘蔗烤鸡的制作。`;

const parsedWithBody = parseXhsShareInput(shareWithBody);
assert.equal(parsedWithBody.shareTitle, '哪个天才想出来的甘蔗烤鸡活动‼️');
assert.ok(parsedWithBody.pastedBody.includes('荒野小厨神·甘蔗烤鸡'));

// 3. 拦截小红书 404 / 安全验证跳转页与通用标题
assert.equal(
  isBlockedXhsUrl('https://www.xiaohongshu.com/404?source=/404/sec_uSoHHzFY'),
  true
);
assert.equal(
  isBlockedXhsUrl('https://www.xiaohongshu.com/explore/6b03c3be000000002a029df3?xsec_token=abc'),
  false
);
assert.equal(isBlockedOrGenericXhsTitle('小红书'), true);
assert.equal(isBlockedOrGenericXhsTitle('小红书 - 你访问的页面不见了'), true);
assert.equal(isBlockedOrGenericXhsTitle('小红书 - 你的生活兴趣社区'), true);
assert.equal(isBlockedOrGenericXhsTitle('哪个天才想出来的甘蔗烤鸡活动‼️'), false);

// 4. HTML 解析测试：忽略 404 页面，提取 PC noteDetailMap 与 H5 noteData
const blocked404Html = `<html><head><title>小红书 - 你访问的页面不见了</title></head><body><script>window.__INITIAL_STATE__={"global":{"appSettings":{}}}</script></body></html>`;
assert.equal(extractNoteFromXhsHtml(blocked404Html), null);

const validPcHtml = `<html><head><title>哪个天才想出来的甘蔗烤鸡活动‼️ - 小红书</title></head><body><script>window.__INITIAL_STATE__={"note":{"noteDetailMap":{"6b03c3be":{"note":{"title":"哪个天才想出来的甘蔗烤鸡活动‼️","desc":"荒野小厨神甘蔗烤鸡体验：野外生存知识、生火净水实验、团队协作。","user":{"nickname":"小风车亲子活动"},"tagList":[{"name":"亲子研学"},{"name":"自然教育"}]}}}}};</script></body></html>`;
const pcExtracted = extractNoteFromXhsHtml(validPcHtml);
assert.ok(pcExtracted);
assert.equal(pcExtracted.title, '哪个天才想出来的甘蔗烤鸡活动‼️');
assert.equal(pcExtracted.author, '小风车亲子活动');
assert.deepEqual(pcExtracted.tags, ['亲子研学', '自然教育']);

// 5. 结构化课程正文格式化测试（含配图视觉细节）
const formatted = formatStructuredCourseContent({
  author: '小风车亲子活动',
  summary: '以甘蔗烤鸡为载体，融合野外生存与食育劳动体验。',
  activities: ['认识户外环境与用火安全', '动手准备食材并体验甘蔗烤鸡', '净水小实验'],
  visualDetails: ['红砖砌成简易长条土灶，甘蔗削去外皮架在火上串烤腌制整鸡', '户外草坪铺设防水野餐垫'],
  learningGoals: ['野外生存知识', '动手实践能力', '科学探索能力', '团队协作能力'],
  rawCopy: '原始文案内容',
  sourceUrl: 'https://www.xiaohongshu.com/explore/6b03c3be000000002a029df3',
});
assert.ok(formatted.includes('【核心课程环节与活动流程】'));
assert.ok(formatted.includes('1. 认识户外环境与用火安全'));
assert.ok(formatted.includes('【配图场景与物料细节（AI 看图提取）】'));
assert.ok(formatted.includes('红砖砌成简易长条土灶'));
assert.ok(formatted.includes('【能力培养与研学收获】'));

console.log('Passed: xhs-parser tests (share hint, 404 blocking, HTML extraction, structured course formatting).');
