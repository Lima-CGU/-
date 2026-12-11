// (12/11) composite dishes + scenario question 1 wording. Public TFND data only.
// node backend/scripts/test-composite-1211.js
'use strict';
const assert = require('assert');
const path = require('path');
const c = require(path.join(__dirname, '..', 'composite-dishes'));
const est = require(path.join(__dirname, '..', 'nutrition-estimate'));
const chat = require(path.join(__dirname, '..', 'chat'));
const fd = require(path.join(__dirname, '..', 'field-defaults'));
let failed = 0;
const t = async (name, fn) => { try { await fn(); console.log('ok  ', name); } catch (e){ failed++; console.log('FAIL', name, '-', e.message); } };
const P = ['玉米', '青豆', '紅蘿蔔'];
const noAI = async () => { throw new Error('the AI must not be asked for a composite dish'); };
(async () => {
  await t('question 1 wording, word for word', () => assert.strictEqual(fd.SCENARIO_PROMPTS[0], '哪一道菜的下面還有其他食物？請點選照片中的菜。'));
  await t('composite list: the four names, (NN%) stripped', () => {
    ['三色豆', '三色蔬菜', '炒三色豆', '炒三色蔬菜(70%)'].forEach(n => assert.deepStrictEqual(c.compositeFor(n).parts, P));
    assert.strictEqual(c.compositeFor('炒青菜'), null);
  });
  await t('ratios with numbers', () => {
    assert.deepStrictEqual(c.parseRatio('2:1:1', P), { ratio: [2, 1, 1] });
    assert.deepStrictEqual(c.parseRatio('玉米:青豆:紅蘿蔔 2:1:1', P), { ratio: [2, 1, 1] });
    assert.deepStrictEqual(c.parseRatio('紅蘿蔔:玉米:青豆 3:2:1', P), { ratio: [2, 1, 3] });
    assert.deepStrictEqual(c.parseRatio('二比一比一', P), { ratio: [2, 1, 1] });
    assert.deepStrictEqual(c.parseRatio('玉米2青豆1紅蘿蔔1', P), { ratio: [2, 1, 1] });
    assert.deepStrictEqual(c.parseRatio('２：１：１', P), { ratio: [2, 1, 1] });
  });
  await t('no numbers / wrong count: never guessed', () => {
    assert.deepStrictEqual(c.parseRatio('玉米比較多', P), { vague: true });
    assert.deepStrictEqual(c.parseRatio('比例 2:1', P), { vague: true });
    assert.deepStrictEqual(c.parseRatio('30:1:1', P), { vague: true });
    assert.strictEqual(c.parseRatio('吃了一半', P), null);
    assert.strictEqual(c.parseRatio('12:30吃的', P), null); // a clock time is not a ratio
    assert.deepStrictEqual(c.parseRatio('玉米佔一半', P), { vague: true });
  });
  await t('炒三色蔬菜 12 克: a number, default 1:1:1, no AI', async () => {
    const r = await est.estimate({ name: '炒三色蔬菜', size: 'M', portionGrams: 12, cookingMethod: '炒', salt: '1/4 茶匙', foodType: 'vegetable' }, noAI);
    assert.strictEqual(r.status, 'ok'); assert.ok(r.kcal > 0);
    assert.deepStrictEqual(r.composite.ratio, [1, 1, 1]); assert.strictEqual(r.composite.ratioSource, 'default');
    assert.strictEqual(r.composite.items.reduce((a, x) => a + x.grams, 0), 12);
  });
  await t('2:1:1 from the user changes the number, source user', async () => {
    const b = { name: '炒三色蔬菜', size: 'M', portionGrams: 120, cookingMethod: '水煮', salt: '無鹽', foodType: 'vegetable' };
    const a = await est.estimate(b, noAI);
    const u = await est.estimate({ ...b, compositeRatio: [2, 1, 1], compositeRatioSource: 'user' }, noAI);
    assert.notStrictEqual(a.kcal, u.kcal); assert.strictEqual(u.composite.ratioSource, 'user');
    assert.deepStrictEqual(u.composite.items.map(x => x.grams), [60, 30, 30]);
    // a ratio not marked user (or invalid) is ignored
    const v = await est.estimate({ ...b, compositeRatio: [2, 1, 1] }, noAI);
    assert.strictEqual(v.kcal, a.kcal);
  });
  await t('no grams: size gives the portion; nothing at all -> needs-portion', async () => {
    const r = await est.estimate({ name: '三色豆', size: 'L', cookingMethod: '水煮', salt: '無鹽' }, noAI);
    assert.strictEqual(r.status, 'ok');
    assert.strictEqual(await est.needsAI({ name: '三色蔬菜', size: 'M' }), false);
  });
  const dishes = [{ no: 1, name: '白飯', fields: {} }, { no: 2, name: '炒三色蔬菜', fields: {} }];
  const ai = async () => ({ reply: '好的。', updates: [], notes: [], newDishes: [], renameDishes: [], isClarification: false });
  await t('chat: numbers -> compositeRatios (server-parsed)', async () => {
    const r = await chat.chat({ group: 'B', dishes, selected: { type: 'dish', no: 2 }, message: '2:1:1' }, ai);
    assert.deepStrictEqual(r.compositeRatios, [{ no: 2, ratio: [2, 1, 1] }]);
  });
  await t('chat: 「玉米比較多」 -> no ratio, asks for numbers', async () => {
    const r = await chat.chat({ group: 'C', dishes, selected: null, message: '玉米比較多' }, ai);
    assert.ok(!r.compositeRatios); assert.strictEqual(r.isClarification, true); assert.ok(/幾比幾/.test(r.reply));
  });
  await t('chat: the AI cannot set a ratio; another dish selected -> nothing', async () => {
    const r = await chat.chat({ group: 'B', dishes, selected: { type: 'dish', no: 1 }, message: '2:1:1' }, async () => ({ reply: '好', compositeRatios: [{ no: 2, ratio: [5, 1, 1] }] }));
    assert.ok(!r.compositeRatios);
  });
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
})();
