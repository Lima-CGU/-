/**
 * Tests for the 11/01 additions (made-up data only):
 * - SCENARIO_PROMPTS are exactly the instructor's four questions
 * - seasonings: cleanSeasonings, which food types have it, chat.js keeps only
 *   what the AI says for dishes that have it, the scenario question reaches
 *   the AI's context
 * - CSV: seasonings / seasoningsSource / scenarioSec / scenario1..4
 *   node backend/scripts/test-scenario-seasonings.js
 */
'use strict';
const assert = require('assert');
const fd = require('../field-defaults');
const { parseRequest, buildMessages, validate } = require('../chat');
require.cache[require.resolve('../firebase-admin-init.js')] = { exports: { getFirestore: () => { throw new Error('no firestore in tests'); } } };
const records = require('../records');

const tests = [];
const t = (name, fn) => tests.push([name, fn]);

t('two questions since 11/27 (question 3 deleted), word for word', () => {
  assert.deepStrictEqual(fd.SCENARIO_PROMPTS, [
    '哪一道菜的下面還有其他食物？請點選照片中的菜。',
    '除了目前辨識出的食材，還有其他需要補充的食材嗎？'
  ]);
});
t('seasonings apply to food but not fruit / beverage', () => {
  assert.ok(fd.seasoningsApply('vegetable', 'food'));
  assert.ok(fd.seasoningsApply('staple', 'food'));
  assert.ok(!fd.seasoningsApply('fruit', 'food'));
  assert.ok(!fd.seasoningsApply('beverage', 'beverage'));
});
t('cleanSeasonings: 其他 text, dedupe, 沒有特別調味 alone, length limit', () => {
  assert.deepStrictEqual(fd.cleanSeasonings(['醬油', '其他:沙茶醬', '醬油']), ['醬油', '沙茶醬']);
  assert.deepStrictEqual(fd.cleanSeasonings(['醬油', '沒有特別調味']), ['沒有特別調味']);
  assert.deepStrictEqual(fd.cleanSeasonings(['一二三四五六七八九十一']), []);
});
const dishes = [
  { no: 1, name: '炒青菜', category: 'food', foodType: 'vegetable', fields: { size: 'M', seasonings: [] }, fieldSource: { size: 'default', seasonings: 'default' } },
  { no: 2, name: '蘋果', category: 'food', foodType: 'fruit', fields: { size: 'M' }, fieldSource: { size: 'default' } }
];
t('chat: the AI seasonings are kept for 炒青菜, dropped for 蘋果', () => {
  const r = parseRequest({ group: 'B', dishes, history: [], message: '有加醬油', selected: { type: 'dish', no: 1 } });
  const v = validate({ reply: '好的。', updates: [{ no: 1, fields: { seasonings: ['醬油'] } }, { no: 2, fields: { seasonings: ['醬油'] } }] }, r.dishes, 'B', r.selected, { contextNo: r.contextNo });
  assert.deepStrictEqual(v.updates, [{ no: 1, fields: { seasonings: ['醬油'] } }]);
});
t('chat: nothing said about seasonings -> no seasonings update', () => {
  const r = parseRequest({ group: 'B', dishes, history: [], message: '很好吃', selected: { type: 'dish', no: 1 } });
  const v = validate({ reply: '好的。' }, r.dishes, 'B', r.selected, { contextNo: r.contextNo });
  assert.strictEqual(v.updates.length, 0);
});
t('chat: the prompt forbids seasonings guessed from the dish name', () => {
  const r = parseRequest({ group: 'B', dishes, history: [], message: 'x' });
  assert.ok(buildMessages(r)[0].content.includes('絕對不可以依菜名自己加入'));
});
t('chat: the scenario question reaches the AI context', () => {
  const r = parseRequest({ group: 'C', dishes, history: [], message: '還有薑絲', scenario: 2 });
  const ctx = buildMessages(r).find(m => m.role === 'system' && m.content.includes('使用者目前選取')).content;
  assert.ok(ctx.includes('情境提問中:系統剛問了第 2 題「除了目前辨識出的食材，還有其他需要補充的食材嗎？」'));
  assert.strictEqual(parseRequest({ group: 'B', dishes, history: [], message: 'x', scenario: 9 }).scenario, null);
  // (11/27) only 2 questions: a 3rd / 4th is no scenario question any more
  assert.strictEqual(parseRequest({ group: 'B', dishes, history: [], message: 'x', scenario: 3 }).scenario, null);
  assert.strictEqual(parseRequest({ group: 'B', dishes, history: [], message: 'x', scenario: 4 }).scenario, null);
});
t('CSV: seasonings, seasoningsSource, scenarioSec, scenario1..4', () => {
  const rec = { id: 'm-test12345', pid: 'DEVTEST', group: 'A', times: { scenarioSec: 8.5 },
    scenario: { answers: [{ no: 1, answer: 'text', input: 'typed' }, { no: 1, answer: 'text', input: 'button' }, { no: 2, answer: 'none' }, { no: 3, answer: 'edit', input: 'button' }, { no: 3, answer: 'none', input: 'button' }, { no: 4, answer: 'text', input: 'message' }] },
    dishes: [{ name: '炒青菜', detail: { seasonings: ['醬油', '米酒'] }, fieldSource: { seasonings: 'user' } },
      { name: '蘋果', detail: { seasonings: null }, fieldSource: { seasonings: 'na' } }] };
  const rows = records.toCsv([rec]).replace(/^\uFEFF/, '').split(/\r?\n/);
  const head = rows[0].split(',');
  const cell = (row, k) => rows[row].split(',')[head.indexOf(k)];
  assert.strictEqual(cell(1, 'seasonings'), '醬油、米酒');
  assert.strictEqual(cell(1, 'seasoningsSource'), 'user');
  assert.strictEqual(cell(2, 'seasonings'), 'NA');
  assert.strictEqual(cell(1, 'scenarioSec'), '8.5');
  assert.deepStrictEqual(['scenario1', 'scenario2', 'scenario3', 'scenario4'].map(k => cell(1, k)), ['text(typed)+text(button)', 'none', 'edit(button)+none(button)', 'text(message)']);
});

t('voice: a negated seasoning is not added', () => {
  const v = require('../../voice-match');
  // (11/17 RA) only negated seasonings -> 沒有特別調味 (never the seasoning itself)
  assert.deepStrictEqual(v.seasonings('沒有醬油'), ['沒有特別調味']);
  assert.deepStrictEqual(v.seasonings('不加米酒'), ['沒有特別調味']);
  assert.deepStrictEqual(v.seasonings('醬油但沒有米酒'), ['醬油']);
  assert.deepStrictEqual(v.seasonings('有醬油跟米酒'), ['醬油', '米酒']);
  assert.deepStrictEqual(v.seasonings('沒有'), ['沒有特別調味']);
  assert.deepStrictEqual(v.seasonings('沒有，醬油有'), ['醬油']);
  assert.deepStrictEqual(v.seasonings('沒有米酒，有醬油'), ['醬油']);
});
t('C buttons never name 醬油 / 米酒', () => {
  const r = parseRequest({ group: 'C', dishes, history: [], message: 'x', selected: { type: 'dish', no: 1 } });
  const v = validate({ reply: '好的。', suggestions: ['有加醬油', '有放米酒', '比較鹹'] }, r.dishes, 'C', r.selected, { contextNo: r.contextNo });
  assert.deepStrictEqual(v.suggestions, ['比較鹹']);
});

t('scenario questions 1–2: a new food is a scenario dish; question 3 is not', () => {
  for (const [no, want] of [[1, 1], [2, 2], [3, undefined], [null, undefined]]){
    const r = parseRequest({ group: 'B', dishes, history: [], message: '還有一顆滷蛋', ...(no ? { scenario: no } : {}) });
    const v = validate({ reply: '好的。', newDishes: [{ name: '滷蛋', category: 'food', fields: { size: 'M' } }] }, r.dishes, 'B', r.selected, { contextNo: r.contextNo, scenario: r.scenario });
    assert.strictEqual(v.newDishes.length, 1);
    assert.strictEqual(v.newDishes[0].scenario, want, `question ${no}`);
  }
});
t('the prompt: during questions 1–2 every new food goes into newDishes, not notes', () => {
  const r = parseRequest({ group: 'B', dishes, history: [], message: 'x' });
  assert.ok(buildMessages(r)[0].content.includes('第 1、2 題:使用者說出的每一樣清單上沒有的食物或食材,一律放進 newDishes'));
});

let failed = 0;
for (const [name, fn] of tests){
  try { fn(); console.log(`ok   ${name}`); } catch (e){ failed += 1; console.log(`FAIL ${name}: ${e.message}`); }
}
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
