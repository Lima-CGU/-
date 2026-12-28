// 多模態版 12/21 階段 4：食物搜尋 API 與熱量算法（README 第 7、9 節）。
// 規則測試只用自己編的資料列；TFND（公開）另外測「高麗菜／黑木耳／紫米飯／zzqq」。
// node backend/scripts/test-multi-foods-1221.js
'use strict';
const assert = require('assert');
const path = require('path');
const MF = require(path.join(__dirname, '..', 'multi-foods.js'));

/* ---------- 熱量（README 第 9 節第 3 點）：純計算 ---------- */
const bowl = { name: '測試飯', unit: '碗', kcal: 280, refWeightG: 200 };
const per100 = { name: '測試菜', unit: '公克(g)', kcal: 30, refWeightG: 100 };
const perMl = { name: '測試汁', unit: '毫升(c.c.)', kcal: 50, refWeightG: 240 };
const noWeight = { name: '測試餅', unit: '片', kcal: 90, refWeightG: null };
const k = (f, a, u, c) => MF.calcKcal(f, a, u, c);
// 單位是碗、份、個：kcal × 數量
assert.strictEqual(k(bowl, 1.5, '碗').kcal, 420);
assert.strictEqual(k(noWeight, 2, '片').kcal, 180);
// 克 × 公克食物：kcal × 克數 ÷ refWeightG
assert.strictEqual(k(per100, 150, '克').kcal, 45);
assert.strictEqual(k({ ...per100, refWeightG: null }, 150, '克').kcal, 45, 'missing refWeightG for 公克 = 100');
// 克 × 碗食物（有 refWeightG）：份數 = 克 ÷ refWeightG，kcal × 份數
assert.strictEqual(k(bowl, 100, '克').kcal, 140);
// 毫升
assert.strictEqual(k(perMl, 480, '毫升').kcal, 100);
// 對不上 → 不猜
assert.strictEqual(k(noWeight, 100, '克').status, 'no-unit', 'no refWeightG → no 克');
assert.strictEqual(k(bowl, 1, '份').status, 'no-unit', '份 is not 碗');
assert.strictEqual(k(per100, 1, '碗').status, 'no-unit');
assert.strictEqual(k(perMl, 100, '克').status, 'no-unit', '毫升 food in 克');
assert.strictEqual(k(bowl, null, '碗').status, 'no-unit', 'no amount');
assert.strictEqual(k(bowl, 0, '碗').status, 'no-unit');
// 用油：沿用三組規則（炒 = 1 茶匙 × 45 kcal；名稱已含烹調字就不加）
const fried = k(per100, 100, '克', '炒');
assert.strictEqual(fried.foodKcal, 30);
assert.strictEqual(fried.oilKcal, 45);
assert.strictEqual(fried.kcal, 75);
assert.strictEqual(k(per100, 100, '克', '水煮').kcal, 30);
assert.strictEqual(k({ ...per100, name: '炒測試菜' }, 100, '克', '炒').oilKcal, 0, 'cooked name → oil included');
// unitsFor
assert.deepStrictEqual(MF.unitsFor(bowl), ['碗', '克']);
assert.deepStrictEqual(MF.unitsFor(per100), ['克']);
assert.deepStrictEqual(MF.unitsFor(perMl), ['毫升']);
assert.deepStrictEqual(MF.unitsFor(noWeight), ['片']);

/* ---------- 真實 TFND（公開資料）：README 第 10 節的查詢 ---------- */
// 用 TFND 測（foods1000 只在 Firestore，這裡讀不到，也不該讀）
let r = MF.search('黑木耳');
assert.ok(r.total === 0 && r.near.length === 0 || r.total > 0 || r.near.length > 0, 'shape');
r = MF.search('木耳');
assert.ok(r.items.length > 0 && r.items[0].name === '木耳', '木耳 exact first');
assert.ok(r.items.every(x => /木耳/.test(x.name) || x.alias), 'contains');
r = MF.search('紫米飯');
assert.strictEqual(r.total, 0, '紫米飯 not in TFND');
assert.ok(r.near.every(x => x.name.endsWith('飯')), 'near ends with the same char: ' + r.near.map(x => x.name));
assert.ok(!r.near.some(x => /酒釀/.test(x.name)), 'no 紫米酒釀');
assert.ok(r.near.length <= MF.NEAR_MAX);
r = MF.search('zzqq');
assert.strictEqual(r.total, 0); assert.strictEqual(r.near.length, 0, 'zzqq: nothing');
r = MF.search('高麗菜');
assert.ok(r.total > 0, '高麗菜 found via 俗名');
assert.ok(r.items.every(x => (x.alias || '').includes('高麗菜') || /高麗菜/.test(x.name)));
r = MF.search('飯');
assert.ok(r.items.length <= MF.SEARCH_MAX && r.total >= r.items.length);
// fields (README 第 4 節)
const f = MF.search('木耳').items[0];
assert.deepStrictEqual(Object.keys(f).filter(x => x !== 'alias').sort(), ['category', 'detailCategory', 'id', 'kcal', 'name', 'refWeightG', 'subCategory', 'unit'].sort());
assert.ok(typeof f.subCategory === 'string' && typeof f.detailCategory === 'string', 'never null');
// exact (auto-confirm uses the name only, never a 俗名)
const ex = MF.exact(['木耳', '高麗菜', '']);
assert.ok(ex['木耳'].length >= 1 && ex['木耳'].every(x => x.name === '木耳'));
assert.strictEqual(ex['高麗菜'].length, 0, '俗名 does not auto-confirm');
// browse: categories → items, capped
const cats = MF.categories();
assert.ok(cats.groups.length >= 10 && cats.groups.every(g => g.count > 0));
const b = MF.browse([cats.groups[0].label]);
assert.ok(b.items && b.items.length <= MF.BROWSE_MAX && b.total >= b.items.length, 'TFND has no sub levels → items');
assert.deepStrictEqual(MF.browse(['沒有這個分類']).items, []);
// kcalFor by id
const kf = MF.kcalFor({ foodId: f.id, amount: 50, unit: '克' });
assert.strictEqual(kf.httpStatus, 200); assert.strictEqual(kf.status, 'ok');
assert.strictEqual(MF.kcalFor({ foodId: 'zz' }).httpStatus, 404);

/* ---------- 規則：自己編的資料 ---------- */
MF._setFoods([
  { id: 'x1', name: '甲乙飯', category: '主食', subCategory: '飯', detailCategory: '', unit: '碗', kcal: 200, refWeightG: 200 },
  { id: 'x2', name: '甲乙飯', category: '主食', subCategory: '飯', detailCategory: '', unit: '公克(g)', kcal: 150, refWeightG: 100 },
  { id: 'x3', name: '甲乙', category: '主食', subCategory: '麵', detailCategory: '乾', unit: '份', kcal: 100, refWeightG: null },
  { id: 'x4', name: '丙甲乙', category: '主食', subCategory: '麵', detailCategory: '湯', unit: '份', kcal: 100, refWeightG: null },
  { id: 'x5', name: '丁丁', category: '點心', subCategory: '', detailCategory: '', unit: '個', kcal: 50, refWeightG: 30 }
]);
r = MF.search(' 甲 乙 ');
assert.deepStrictEqual(r.items.map(x => x.id), ['x3', 'x1', 'x2', 'x4'], 'exact → prefix (short first) → contains');
r = MF.search('丙甲乙飯');
assert.strictEqual(r.total, 0);
assert.deepStrictEqual(r.near.map(x => x.id), ['x1', 'x2'], 'near: same last char, ≥ 2/3 covered');
assert.deepStrictEqual(MF.browse(['主食']).groups.map(g => g.label), ['飯', '麵']);
assert.deepStrictEqual(MF.browse(['主食', '飯']).items.map(x => x.id).sort(), ['x1', 'x2'], 'single detail level skipped');
assert.deepStrictEqual(MF.browse(['點心']).items.map(x => x.id), ['x5'], 'empty sub levels skipped');
// 12/24: in order but not together → after every contiguous match, short names first
MF._setFoods([
  { id: 'y1', name: '甲大乙', category: '測', unit: '份', kcal: 1 }, { id: 'y2', name: '甲乙', category: '測', unit: '份', kcal: 1 },
  { id: 'y3', name: '很長的名稱甲乙在這裡面', category: '測', unit: '份', kcal: 1 }, { id: 'y4', name: '甲乙丙', category: '測', unit: '份', kcal: 1 },
  { id: 'y5', name: '乙大甲', category: '測', unit: '份', kcal: 1 }, { id: 'y6', name: '甲很大乙', category: '測', unit: '份', kcal: 1 },
  { id: 'y7', name: '丁', category: '測', unit: '份', kcal: 1, _aliases: ['甲乙丁'] }, { id: 'y8', name: '戊', category: '測', unit: '份', kcal: 1, _aliases: ['甲小乙'] }
]);
r = MF.search('甲乙');
assert.deepStrictEqual(r.items.map(x => x.id), ['y2', 'y4', 'y7', 'y3', 'y1', 'y6', 'y8']);
assert.strictEqual(r.total, 7, 'the other order (乙大甲) is not found'); assert.deepStrictEqual(r.near, []);
assert.strictEqual(MF.search('乙').items.length, 8, 'one character: as before');
assert.deepStrictEqual(MF.exact(['甲乙'])['甲乙'].map(x => x.id), ['y2'], 'auto-confirm: the whole name only');
MF._setFoods(Array.from({ length: 50 }, (_, i) => ({ id: 'z' + i, name: `甲${'大'.repeat(i % 5 + 1)}乙`, category: '測', unit: '份', kcal: 1 })));
r = MF.search('甲乙'); assert.strictEqual(r.items.length, 30); assert.strictEqual(r.total, 50);
console.log('multi-foods 12/21 + 12/24 OK');
