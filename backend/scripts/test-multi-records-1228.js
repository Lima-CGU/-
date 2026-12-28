/* 多模態版 12/28：論文 Table 4 分類、需要複查、系統自動改的菜名、CSV 新欄位、舊紀錄匯出。假食物，不連網。
     node backend/scripts/test-multi-records-1228.js [舊版 multi-records.js 的路徑]
   給了舊版（main）的路徑：同一批舊紀錄用兩版匯出，原有欄位要一字不差。 */
const assert = require('assert');
const path = require('path');
const C = require('../multi-categories');
const R = require('../multi-records');
const parse = csv => { const [h, ...rows] = csv.replace(/^\ufeff/, '').trim().split('\r\n').map(l => l.split(',')); return rows.map(r => Object.fromEntries(h.map((k, i) => [k, r[i]]))); };

/* a. every field: infoType, biasType, needsHiddenCheck */
const T = [
  [{ field: 'name' }, '菜名', '食材', false],
  [{ field: 'ingredient-replace' }, '菜名', '食材', false],
  [{ field: 'ingredient-rename' }, '菜名', '食材', false],
  [{ field: 'ingredient-remove', ingredientOrigin: 'draft' }, '菜名', '食材', false],
  [{ field: 'ingredient-remove', ingredientOrigin: 'user' }, '隱藏食物', '食材', true],
  [{ field: 'ingredient-remove' }, null, '食材', false],                       // 舊紀錄：分不出來
  [{ field: 'ingredient-add' }, '隱藏食物', '食材', true],
  [{ field: 'ingredient-add', hidden: true }, '隱藏食物', '食材', true],
  [{ field: 'ingredient-add', hidden: false }, '隱藏食物', '食材', true],
  [{ field: 'dish-add' }, '隱藏食物', '食材', true],
  [{ field: 'dish-remove' }, '隱藏食物', '食材', true],
  [{ field: 'sweetness' }, '食用情境', '額外添加', false],
  [{ field: 'leftover' }, '食用情境', '吃之前vs剩下多少', false],
  [{ field: 'cooking' }, '烹調方式', '烹調方式', false],
  [{ field: 'amount' }, '份量或單位', '份量', false],
  [{ field: 'ingredient:甲' }, '份量或單位', '份量', false],
  [{ field: 'ratio' }, '份量或單位', '份量', false],
  [{ field: 'plate' }, '份量或單位', '盤子大小', false],
  [{ field: 'oil', kind: 'extra' }, null, '額外添加', false],
  [{ field: 'salt', kind: 'level' }, null, '口味', false],
  [{ field: 'salt', to: '偏鹹' }, null, '口味', false],
  [{ field: 'sugar', to: '1 匙' }, null, '額外添加', false],
  [{ field: 'note' }, null, null, false],
  [{}, null, null, false]
];
for (const [c, info, bias, check] of T){
  assert.deepStrictEqual(C.categorize(c), { infoType: info, biasType: bias }, JSON.stringify(c));
  assert.strictEqual(C.needsHiddenCheck(c), check, JSON.stringify(c));
  assert.strictEqual(C.categorizeV1(c).biasType, bias, 'biasType did not change');
}
assert.strictEqual(C.needsHiddenCheck(null), false);

/* system-made dish names, new and old records */
const auto = [{ field: 'name', systemAuto: true, renameScope: 'dish-follow' }, { field: 'name', systemAuto: true, renameScope: 'dish+ingredient' },
  { field: 'name', renameScope: 'dish-follow' }, { field: 'name', renameScope: 'dish+ingredient', dishNameFrom: '甲乙' }];
const own = [{ field: 'name', renameScope: 'dish+ingredient' }, { field: 'name', renameScope: 'dish' }, { field: 'name' }, { field: 'ingredient-replace', dishNameFrom: '甲' }, { field: 'cooking' }];
auto.forEach(c => { assert.ok(C.isSystemAuto(c), JSON.stringify(c)); assert.strictEqual(C.table4InfoType(c), null); });
own.forEach(c => assert.ok(!C.isSystemAuto(c), JSON.stringify(c)));

/* CSV: old columns first and unchanged, new ones last */
const CORR_OLD = ['recordId', 'pid', 'sessionId', 'mealKind', 'practice', 'photoId', 'draftVersion', 'aiModel', 'appVersion', 'seq', 'startAt', 'at', 'secFromStart', 'aid', 'aidName', 'via', 'dishNo', 'dishDraftName', 'dishName',
  'field', 'from', 'to', 'infoType', 'biasType', 'hidden', 'confirmed', 'taps', 'netZero', 'renameMoreUsed', 'selectedDishNo', 'selectedDishName', 'addedAid', 'addedVia', 'ingredientFrom', 'ingredient',
  'matchType', 'matchVia', 'matchQuery', 'foodId', 'renameScope'];
assert.deepStrictEqual(R.CORR_HEAD, [...CORR_OLD, 'needsHiddenCheck', 'systemAuto', 'table4InfoType']);
const DISH_NEW = R.DISH_HEAD.slice(R.DISH_HEAD.indexOf('ingredientSimilarStatus') + 1);
assert.deepStrictEqual(DISH_NEW, ['userCorrectionCount', 'draftGrams', 'draftKcal', 'finalGrams', 'finalEatenGrams', 'draftIngredientGrams', 'finalIngredientGrams', 'gramsStatus']);

// b / c. an ingredient changed + the dish name following it; a stepper pair back to where it was
const rec = more => ({ id: 'mm-test1228', study: 'multi', pid: 'DEVTEST', mealKind: 'A', appVersion: 'multi-v5-1228', draft: [], times: {}, corrections: [], dishes: [], ...more });
const now = rec({ dishes: [{ no: 1, name: '炒乙' }, { no: 2, name: '丁' }], corrections: [
  { seq: 1, dishNo: 1, field: 'ingredient-rename', from: '甲', to: '乙', infoType: '菜名', biasType: '食材' },
  { seq: 2, dishNo: 1, field: 'name', from: '炒甲', to: '炒乙', renameScope: 'dish-follow', dishNameFrom: '炒甲', systemAuto: true, infoType: '菜名', biasType: '食材' },
  { seq: 3, dishNo: 1, field: 'ingredient:乙', from: '1 份', to: '1 份', netZero: true, infoType: '份量或單位', biasType: '份量' },
  { seq: 4, dishNo: 2, field: 'name', from: '丙', to: '丁', renameScope: 'dish+ingredient', infoType: '菜名', biasType: '食材' }] });
R.validateRecord(now);
assert.deepStrictEqual(parse(R.toCorrectionsCsv([now])).map(x => [x.infoType, x.systemAuto, x.table4InfoType, x.needsHiddenCheck]),
  [['菜名', '0', '菜名', '0'], ['菜名', '1', '', '0'], ['份量或單位', '0', '份量或單位', '0'], ['菜名', '0', '菜名', '0']]);
assert.deepStrictEqual(parse(R.toDishCsv([now])).map(x => [x.correctionCount, x.userCorrectionCount]), [['2', '1'], ['1', '1']]);

/* g. old records: what was stored stays, table4InfoType is worked out again, nothing is written back */
const old = [
  rec({ id: 'mm-old00001', appVersion: 'multi-v4-1224', dishes: [{ no: 1, name: '炒乙', leftover: 'half', leftoverText: '吃了一半', leftoverGrams: null, kcal: 120, amountText: '乙 1 碗', draft: { name: '炒甲', amountText: '甲 1 碗', ingredients: [{ name: '甲', amount: 1, unit: '碗' }] },
    ingredients: [{ name: '乙', amount: 1, unit: '碗', origin: 'user', matchType: 'db', foodId: 'f1', foodName: '乙', kcalSource: 'db', kcalAmount: 1, kcalUnit: '碗', kcal: 240 }] }],
    corrections: [{ seq: 1, dishNo: 1, field: 'ingredient-replace', from: '甲', to: '乙', infoType: null, biasType: '食材', aid: 2, via: 'typed' },
      { seq: 2, dishNo: 1, field: 'name', from: '炒甲', to: '炒乙', infoType: '菜名', biasType: '食材', renameScope: 'dish-follow', dishNameFrom: '炒甲' },
      { seq: 3, dishNo: 1, field: 'ingredient-add', from: '乙', to: '乙、丙', infoType: null, biasType: '食材', hidden: false },
      { seq: 4, dishNo: 1, field: 'ingredient-remove', from: '丙', to: '', infoType: null, biasType: '食材' },
      { seq: 5, dishNo: 1, field: 'sweetness', from: '', to: '半糖', infoType: null, biasType: '額外添加' }] }),
  // the earliest design: nothing stored
  { id: 'old2', dishes: [{ no: 1, name: '丙', aiName: '丁', ingredients: ['丙'], leftover: '剩一些' }, { name: '沒有其他欄位' }], corrections: [{ seq: 1, dishNo: 1, field: 'name', from: '丁', to: '丙', method: 'tap' },
    { seq: 2, dishNo: 1, field: 'sweetness', from: '', to: '半糖' }, { seq: 3, dishNo: 1, field: 'ingredient-add', to: '戊' }, { seq: 4, field: 'taste', to: '偏鹹' }] },
  { id: 'old3' }
];
const before = JSON.stringify(old);
const oc = parse(R.toCorrectionsCsv(old)), od = parse(R.toDishCsv(old));
assert.strictEqual(JSON.stringify(old), before, 'an export never changes a record');
assert.deepStrictEqual(oc.map(x => x.infoType), ['', '菜名', '', '', '', '菜名', '', '', ''], 'infoType as stored (or by the rules of that time)');
assert.deepStrictEqual(oc.map(x => x.table4InfoType), ['菜名', '', '隱藏食物', '', '食用情境', '菜名', '食用情境', '隱藏食物', '']);
assert.deepStrictEqual(oc.map(x => x.systemAuto), ['0', '1', '0', '0', '0', '0', '0', '0', '0']);
assert.deepStrictEqual(oc.map(x => x.needsHiddenCheck), ['0', '0', '1', '0', '0', '0', '0', '1', '0']);
assert.deepStrictEqual(od.map(x => [x.correctionCount, x.userCorrectionCount]), [['5', '4'], ['3', '3'], ['1', '1']]);
od.forEach(x => assert.deepStrictEqual(DISH_NEW.slice(1).map(k => x[k]), ['', '', '', '', '', '', ''], 'no grams in old records → blank'));
old.forEach(r => R.summarize(r));
if (process.argv[2]){
  const M = require(path.resolve(process.argv[2]));
  const cut = (csv, head) => csv.trim().split('\r\n').map(l => l.split(',').slice(0, head.length).join(',')).join('\n');
  assert.deepStrictEqual(R.DISH_HEAD.slice(0, M.DISH_HEAD.length), M.DISH_HEAD);
  assert.deepStrictEqual(R.CORR_HEAD.slice(0, M.CORR_HEAD.length), M.CORR_HEAD);
  for (const list of [old, [now]]){
    assert.strictEqual(cut(R.toDishCsv(list), M.DISH_HEAD), M.toDishCsv(list).trim().replace(/\r\n/g, '\n'));
    assert.strictEqual(cut(R.toCorrectionsCsv(list), M.CORR_HEAD), M.toCorrectionsCsv(list).trim().replace(/\r\n/g, '\n'));
  }
  console.log('old columns identical to', process.argv[2]);
}
console.log('multi-records 12/28 OK');
