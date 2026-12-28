/* 多模態版 /api/multi/chat rules (no OpenAI: the model reply is mocked).
   node backend/scripts/test-multi-chat-1220.js */
const assert = require('assert');
const mc = require('../multi-chat');
const DISHES = [
  { no: 1, name: '白飯', category: 'food', amount: 1.5, unit: '碗', cooking: '蒸', ingredients: [{ name: '白飯' }] },
  { no: 2, name: '饅頭', category: 'food', amount: 1, unit: '個', cooking: '蒸', ingredients: [{ name: '饅頭' }] },
  { no: 3, name: '炒三色豆', category: 'food', amount: 1, unit: '份', cooking: '炒', ingredients: [{ name: '玉米' }, { name: '青豆' }, { name: '紅蘿蔔' }] }
];
const NAMES = ['白飯', '滷蛋', '香腸', '饅頭', '玉米', '青豆', '紅蘿蔔', '花椰菜'];
const run = async (aid, message, reply, extra = {}) => mc.chat({ aid, dishes: DISHES, history: [], message, ...extra }, async () => reply, { foodNames: NAMES, model: 'm-test' });

(async () => {
  // numbers: only what the user said
  assert.deepStrictEqual([...mc.numbersIn('一碗半')], [1.5]);
  assert.deepStrictEqual([...mc.numbersIn('豆腐四季豆剩一些')], [], '一些 / 四季 are not numbers');
  assert.deepStrictEqual([...mc.numbersIn('白飯剩一半')], [], '剩一半 = leftover');
  assert.deepStrictEqual(mc.quantitiesIn('半碗'), [{ n: 0.5, unit: '碗' }]);
  assert.ok(mc.said(2, '吃了兩顆')); assert.ok(!mc.said(1, '很鹹'));
  let r = await run(3, '高麗菜很鹹', { reply: '好的，偏鹹。', ops: [{ op: 'extra', no: 1, field: 'salt', amount: 1, unit: '匙' }, { op: 'level', no: 1, field: 'salt', level: '偏鹹' }] });
  assert.deepStrictEqual(r.ops.map(o => o.op), ['level'], 'salt number dropped');
  assert.strictEqual(r.dropped[0].reason, 'number-not-said');
  assert.strictEqual(r.model, 'm-test');
  r = await run(2, '白飯只吃了一碗', { reply: '好', ops: [{ op: 'amount', no: 1, amount: 1, unit: '碗' }], question: '還有嗎？' });
  assert.deepStrictEqual(r.ops, [{ op: 'amount', no: 1, amount: 1, unit: '碗' }]);
  assert.strictEqual(r.question, null, 'Aid 2 never asks');
  r = await run(2, '白飯吃很多', { reply: '好', ops: [{ op: 'amount', no: 1, amount: 2, unit: '碗' }] });
  assert.deepStrictEqual(r.ops, [], 'no guessed amount');
  // number bound to its unit / seasoning
  r = await run(3, '高麗菜很鹹，白飯吃1碗', { reply: '好的，鹽 1 茶匙。', ops: [{ op: 'extra', no: 1, field: 'salt', amount: 1, unit: '匙' }] });
  assert.deepStrictEqual(r.ops, [], 'salt 1 not said for salt'); assert.ok(!/1/.test(r.reply), 'unsaid number removed from reply');
  r = await run(2, '饅頭吃一個', { reply: '好', ops: [{ op: 'amount', no: 2, amount: 1, unit: '碗' }] });
  assert.deepStrictEqual(r.ops, [], 'unit swapped');
  r = await run(2, '饅頭吃一個', { reply: '好', ops: [{ op: 'amount', no: 2, amount: 1, unit: '個' }] });
  assert.strictEqual(r.ops.length, 1);
  // names must be the user's exact words; hint phrasing dropped; one question max
  r = await run(3, '高麗菜是炒的', { reply: '好', ops: [{ op: 'rename', no: 1, name: '炒高麗菜綠豆芽' }] });
  assert.deepStrictEqual(r.ops, []);
  r = await run(3, '饅頭是蒸的', { reply: '好的。饅頭裡面有包肉嗎？', ops: [], question: '下面還有別的東西嗎？', suggestions: ['裡面有肉', '下面有料', '是蒸的'] });
  assert.strictEqual(r.question, null); assert.ok(!/裡面|下面/.test(r.reply)); assert.deepStrictEqual(r.suggestions, ['是蒸的']);
  r = await run(3, '剩下的那個', { reply: '好。是哪一道？', ops: [] }, { askedCount: 2 });
  assert.ok(!/？/.test(r.reply), 'no question in reply when the limit is reached');
  r = await run(3, '剩下的那個', { reply: '是哪一道？大約剩多少？', ops: [] }, { askedCount: 0 });
  assert.strictEqual(r.question, '是哪一道？'); assert.strictEqual((r.reply.match(/？/g) || []).length, 1);
  r = await run(3, '高麗菜培根黑木耳剩一半', { reply: '好', ops: [] });
  assert.ok(!r.isClarification, '剩一半 is not a vague ratio');
  // hidden food: inside → ingredient; under → new dish (only if the user said it)
  r = await run(3, '饅頭裡面包香腸', { reply: '好的，饅頭裡有香腸。', ops: [{ op: 'addIngredient', no: 2, name: '香腸' }, { op: 'rename', no: 2, name: '饅頭香腸捲' }] });
  assert.deepStrictEqual(r.ops.map(o => o.op), ['addIngredient'], 'rename only with the exact name the user said');
  r = await run(2, '白飯下面有一顆滷蛋', { reply: '好', ops: [{ op: 'addDish', name: '滷蛋', amount: 1, unit: '顆', cooking: '滷' }] });
  assert.strictEqual(r.ops[0].name, '滷蛋'); assert.strictEqual(r.ops[0].amount, 1);
  r = await run(3, '白飯吃一半', { reply: '好的。白飯下面是不是有滷蛋？', ops: [{ op: 'addDish', name: '滷蛋' }, { op: 'leftover', no: 1, leftover: 'half' }],
    question: '白飯下面還有滷蛋嗎？', suggestions: ['有滷蛋', '剩一些', '吃了2碗'] });
  assert.deepStrictEqual(r.ops.map(o => o.op), ['leftover'], 'AI-invented food dropped');
  assert.ok(!/滷蛋/.test(r.reply), 'no hint in the reply');
  assert.strictEqual(r.question, null, 'hinting question dropped');
  assert.deepStrictEqual(r.suggestions, ['吃了大部分'], '12/24: the old wording is shown with the new words');
  // Aid 3 question limit
  r = await run(3, '剩下的那個', { reply: '', ops: [], question: '你說的是哪一道菜呢？' }, { askedCount: 2 });
  assert.strictEqual(r.question, null);
  r = await run(3, '剩下的那個', { reply: '', ops: [], question: '你說的是哪一道菜呢？' }, { askedCount: 1 });
  assert.ok(r.isClarification);
  // composite ratio: numbers the user said
  r = await run(2, '三色豆玉米青豆紅蘿蔔 2:1:1', { reply: '好', ops: [] });
  assert.deepStrictEqual(r.ops.find(o => o.op === 'ratio').ratio, [2, 1, 1]);
  r = await run(3, '三色豆玉米比較多', { reply: '好', ops: [] });
  assert.ok(r.isClarification && /幾比幾/.test(r.question), 'vague ratio → ask');
  // off topic, bad values
  r = await run(3, '幫我寫作業', { reply: 'x', ops: [{ op: 'cooking', no: 1, cooking: '炒' }], offTopic: true });
  assert.ok(r.offTopic && !r.ops.length);
  r = await run(2, '白飯是用煮的', { reply: '好', ops: [{ op: 'cooking', no: 1, cooking: '水煮' }, { op: 'cooking', no: 9, cooking: '炒' }, { op: 'cooking', no: 1, cooking: '微波' }] });
  assert.deepStrictEqual(r.ops, [{ op: 'cooking', no: 1, cooking: '煮' }]);
  assert.strictEqual((await mc.chat({ aid: 1, message: 'x' }, async () => ({}))).httpStatus, 400);
  // (12/20) selected dish: an op with no dish → the selected one; a dish named by the model wins; the prompt tells the model
  r = await run(2, '只吃一半', { reply: '好', ops: [{ op: 'leftover', no: null, leftover: 'half' }] }, { selected: 2 });
  assert.deepStrictEqual(r.ops, [{ op: 'leftover', no: 2, leftover: 'half' }], 'selected dish used when the op has none');
  r = await run(2, '白飯吃一半', { reply: '好', ops: [{ op: 'leftover', no: 1, leftover: 'half' }] }, { selected: 2 });
  assert.deepStrictEqual(r.ops, [{ op: 'leftover', no: 1, leftover: 'half' }], 'the sentence wins over the selection');
  r = await run(2, '只吃一半', { reply: '好', ops: [{ op: 'leftover', no: null, leftover: 'half' }] });
  assert.deepStrictEqual(r.ops, [], 'nothing selected: no guessing');
  r = await run(2, '只吃一半', { reply: '好', ops: [{ op: 'leftover', leftover: 'half' }] }, { selected: 99 });
  assert.deepStrictEqual(r.ops, [], 'unknown selection ignored');
  const msgs = mc.buildMessages(mc.parseRequest({ aid: 2, dishes: DISHES, message: '只吃一半', selected: 3 }));
  assert.ok(msgs.some(m => m.role === 'system' && /選定了第 3 道：炒三色豆/.test(m.content)));
  assert.ok(!mc.buildMessages(mc.parseRequest({ aid: 2, dishes: DISHES, message: 'x' })).some(m => /選定了第/.test(m.content)));
  r = await run(2, '2比1比1', { reply: '好', ops: [] }, { selected: 3 });
  assert.deepStrictEqual(r.ops.map(o => [o.op, o.no]), [['ratio', 3]], 'ratio target = the selected composite dish');
  r = await run(2, '2比1比1', { reply: '好', ops: [] });
  assert.deepStrictEqual(r.ops, [], 'no selection, no dish named: no ratio');
  console.log('multi-chat rules OK');
})().catch(e => { console.error(e); process.exit(1); });
