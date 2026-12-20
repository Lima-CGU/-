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
  assert.deepStrictEqual([...mc.numbersIn('一碗半')].sort(), [0.5, 1, 1.5]);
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
  // hidden food: inside → ingredient; under → new dish (only if the user said it)
  r = await run(3, '饅頭裡面包香腸', { reply: '好的，饅頭裡有香腸。', ops: [{ op: 'addIngredient', no: 2, name: '香腸' }, { op: 'rename', no: 2, name: '饅頭香腸捲' }] });
  assert.deepStrictEqual(r.ops.map(o => o.op), ['addIngredient', 'rename']);
  r = await run(2, '白飯下面有一顆滷蛋', { reply: '好', ops: [{ op: 'addDish', name: '滷蛋', amount: 1, unit: '顆', cooking: '滷' }] });
  assert.strictEqual(r.ops[0].name, '滷蛋'); assert.strictEqual(r.ops[0].amount, 1);
  r = await run(3, '白飯吃一半', { reply: '好的。白飯下面是不是有滷蛋？', ops: [{ op: 'addDish', name: '滷蛋' }, { op: 'leftover', no: 1, leftover: 'half' }],
    question: '白飯下面還有滷蛋嗎？', suggestions: ['有滷蛋', '剩一些', '吃了2碗'] });
  assert.deepStrictEqual(r.ops.map(o => o.op), ['leftover'], 'AI-invented food dropped');
  assert.ok(!/滷蛋/.test(r.reply), 'no hint in the reply');
  assert.strictEqual(r.question, null, 'hinting question dropped');
  assert.deepStrictEqual(r.suggestions, ['剩一些']);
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
  console.log('multi-chat rules OK');
})().catch(e => { console.error(e); process.exit(1); });
