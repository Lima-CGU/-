/* 多模態版 12/24 records + CSV: the new columns, deleted dishes, and old records (no new fields, old wording).
   Made-up foods only.   node backend/scripts/test-multi-records-1224.js */
const assert = require('assert');
const R = require('../multi-records');
const parse = csv => { const [h, ...rows] = csv.replace(/^\ufeff/, '').trim().split('\r\n').map(l => l.split(',')); return rows.map(r => Object.fromEntries(h.map((k, i) => [k, r[i]]))); };
const rec = more => ({ id: 'mm-test0001', study: 'multi', pid: 'DEVTEST', mealKind: 'A', appVersion: 'multi-v4-1224', draft: [], times: {}, corrections: [], ...more });
// the columns before 12/24, in their old order, then the new ones
const OLD_LAST = ['ingredientFoodIds', 'ingredientFoodNames', 'ingredientMatchTypes', 'ingredientMatchVia', 'ingredientKcalSource', 'ingredientKcalAmounts'];
const NEW = ['displayPosition', 'leftoverCode', 'ingredientSimilarIds', 'ingredientSimilarNames', 'ingredientSimilarStatus'];
// 12/28 columns come after these (test-multi-records-1228.js)
const at = R.DISH_HEAD.indexOf(OLD_LAST[0]);
assert.deepStrictEqual(R.DISH_HEAD.slice(at, at + 11), [...OLD_LAST, ...NEW]);
assert.strictEqual(R.CORR_HEAD[R.CORR_HEAD.indexOf('foodId') + 1], 'renameScope');

const now = rec({
  dishes: [{ no: 1, name: '甲乙飯', displayPosition: 1, leftover: 'some', leftoverText: '吃了大部分', ingredients: [{ name: '甲乙飯', matchType: 'db' }] },
    { no: 8, name: '戊湯', displayPosition: 2, origin: 'user', leftover: null, leftoverText: null, ingredients: [
      { name: '戊', matchType: 'free', similar: { status: 'ok', foodId: 'f1', foodName: '己、庚' } }, { name: '甲乙飯', matchType: 'db' }, { name: '辛', matchType: 'free', similar: { status: 'none', foodId: null, foodName: null } }] }],
  deletedDishes: [{ no: 7, name: '壬糕' }],
  corrections: [{ seq: 1, field: 'dish-add', dishNo: 7, dishName: '壬糕', from: '', to: '壬糕', aid: 1, via: 'typed' }, { seq: 2, field: 'dish-remove', dishNo: 7, dishName: '壬糕', from: '壬糕', to: '', aid: 1, via: 'tap' }]
});
R.validateRecord(now);
let d = parse(R.toDishCsv([now]));
assert.deepStrictEqual(d.map(x => x.finalName), ['甲乙飯', '戊湯'], 'a deleted dish is not a dish row');
assert.deepStrictEqual(d.map(x => NEW.map(k => x[k])), [['1', 'some', '', '', ''], ['2', '', 'f1、、', '己，庚、、', 'ok、、none']]);
assert.strictEqual(d[0].leftover, '吃了大部分');
const c = parse(R.toCorrectionsCsv([now]));
assert.deepStrictEqual(c.map(x => [x.field, x.dishNo, x.dishName, x.infoType]), [['dish-add', '7', '壬糕', '隱藏食物'], ['dish-remove', '7', '壬糕', '隱藏食物']]);

// old records: 12/21 (code + old words), 12/17 (no ingredient objects), the earliest design
const old = [rec({ id: 'mm-old00001', appVersion: 'multi-v3-1221', dishes: [{ no: 1, name: '甲乙飯', leftover: 'lots', leftoverText: '剩很多', ingredients: [{ name: '甲乙飯', matchType: 'db', foodId: 'f1' }] }, { no: 2, name: '丙', leftoverGrams: 30, leftoverText: '剩下 30 克', leftover: null }] }),
  { id: 'old2', dishes: [{ no: 1, name: '丙', aiName: '丁', ingredients: ['丙'], leftover: '剩一些' }, { name: '沒有其他欄位' }] }, { id: 'old3' }];
d = parse(R.toDishCsv(old));
assert.deepStrictEqual(d.map(x => NEW.map(k => x[k])), [['', 'lots', '', '', ''], ['', '', '', '', ''], ['', '', '', '', ''], ['', '', '', '', '']]);
assert.strictEqual(d[0].leftover, '剩很多', 'the old words as they were'); assert.strictEqual(d[1].leftoverGrams, '30');
old.forEach(r => R.summarize(r)); R.toCorrectionsCsv(old);
console.log('multi-records 12/24 OK');
