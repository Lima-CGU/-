/* 多模態版 12/21 chat rules (no OpenAI: the model reply is mocked).
   node backend/scripts/test-multi-chat-1221.js */
const assert = require('assert');
const mc = require('../multi-chat');
const DISHES = [
  { no: 1, name: '白飯', category: 'food', cooking: '蒸', ingredients: [{ name: '白飯', amount: 1, unit: '碗' }] },
  { no: 2, name: '炒豆干豬肉絲', category: 'food', cooking: '炒', ingredients: [{ name: '豆干', amount: 50, unit: '克' }, { name: '豬肉絲', amount: 40, unit: '克' }] },
  { no: 3, name: '番茄炒蛋', category: 'food', cooking: '炒', ingredients: [{ name: '番茄', amount: 1, unit: '份' }, { name: '蛋', amount: 1, unit: '顆' }] }
];
const NAMES = ['白飯', '豆干', '杏鮑菇', '高麗菜', '番茄', '蛋'];
let calls = 0;
const run = (aid, message, reply, extra = {}) => mc.chat({ aid, dishes: DISHES, history: [], message, ...extra }, async () => { calls++; return reply; }, { foodNames: NAMES, model: 'm' });

(async () => {
  // (a) 豆干改成杏鮑菇 = replace (even when the model only adds)
  let r = await run(3, '豆干改成杏鮑菇', { reply: '好', ops: [{ op: 'addIngredient', no: 2, name: '杏鮑菇' }] });
  assert.deepStrictEqual(r.ops, [{ op: 'replaceIngredient', no: 2, from: '豆干', name: '杏鮑菇', amount: null, unit: null }]);
  r = await run(3, '不是豆干，是杏鮑菇', { reply: '好', ops: [{ op: 'replaceIngredient', from: '豆干', name: '杏鮑菇' }] });
  assert.strictEqual(r.ops[0].op, 'replaceIngredient'); assert.strictEqual(r.ops[0].no, 2, 'the dish that has 豆干');
  r = await run(3, '杏鮑菇', { reply: '好', ops: [{ op: 'replaceIngredient', no: 2, from: '豆干', name: '杏鮑菇' }] });
  assert.deepStrictEqual(r.ops, [], 'from not said → no replace');
  r = await run(2, '拿掉豆干', { reply: '好', ops: [{ op: 'removeIngredient', no: 2, name: '豆干' }] });
  assert.deepStrictEqual(r.ops, [{ op: 'removeIngredient', no: 2, name: '豆干' }]);
  r = await run(2, '拿掉', { reply: '好', ops: [{ op: 'removeIngredient', no: 2, name: '豆干' }] });
  assert.deepStrictEqual(r.ops, [], 'remove only an ingredient the user named');
  // (b) 沒有了 / 好了 / 完成 = done, no AI call, no leftover
  calls = 0;
  for (const t of ['沒有了', '沒了', '好了', '完成', '沒有了。', '就這樣']){
    r = await run(3, t, { reply: '好', ops: [{ op: 'leftover', no: 1, leftover: 'none' }] });
    assert.ok(r.doneIntent, t); assert.deepStrictEqual(r.ops, []); assert.strictEqual(r.reply, '要完成修改嗎？');
  }
  assert.strictEqual(calls, 0, 'never sent to the AI');
  r = await run(2, '沒有了', {});
  assert.match(r.reply, /完成修改/);
  r = await run(3, '白飯沒有了', { reply: '好', ops: [{ op: 'leftover', no: 1, leftover: 'none' }] });
  assert.deepStrictEqual(r.ops, [], '吃完 only when said');
  r = await run(3, '白飯吃完了', { reply: '好', ops: [{ op: 'leftover', no: 1, leftover: 'none' }] });
  assert.strictEqual(r.ops.length, 1);
  // (e) 中英混合: confirming = no change, no duplicate 雞蛋
  r = await run(3, '番茄炒egg的 ingredients 有 雞蛋及番茄', { reply: '食材是番茄、蛋，不用改。', ops: [{ op: 'addIngredient', no: 3, name: '雞蛋' }] });
  assert.deepStrictEqual(r.ops, []); assert.match(r.reply, /食材是番茄、蛋，不用改/);
  assert.ok(mc.buildMessages(mc.parseRequest({ aid: 3, dishes: DISHES, message: 'x' }))[0].content.includes('中英混合'));
  // whole-dish amount: one ingredient → that ingredient; several → ask which (Aid 3) / say which (Aid 2)
  r = await run(2, '白飯半碗', { reply: '好', ops: [{ op: 'amount', no: 1, amount: 0.5, unit: '碗' }] });
  assert.deepStrictEqual(r.ops, [{ op: 'amount', no: 1, amount: 0.5, unit: '碗' }]);
  r = await run(3, '番茄炒蛋兩份', { reply: '好', ops: [{ op: 'amount', no: 3, amount: 2, unit: '份' }] });
  assert.deepStrictEqual(r.ops, []); assert.match(r.question, /要改哪一個的量/);
  // Aid 2: no option buttons
  r = await run(2, '白飯是蒸的', { reply: '好', ops: [{ op: 'cooking', no: 1, cooking: '蒸' }], suggestions: ['剩一些'] });
  assert.deepStrictEqual(r.suggestions, []);
  console.log('multi-chat 12/21 rules OK');
})().catch(e => { console.error(e); process.exit(1); });
