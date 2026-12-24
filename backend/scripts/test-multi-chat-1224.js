/* 多模態版 12/24 chat rules: 吃了多少 (new / old wording) and deleting a dish the user added.
   No OpenAI (the model reply is mocked), made-up foods only.
   node backend/scripts/test-multi-chat-1224.js */
const assert = require('assert');
const mc = require('../multi-chat');
const L = require('../multi-leftover');
const CAT = require('../multi-categories');

/* ---------- the four options: keys and eaten shares unchanged, only the text ---------- */
assert.deepStrictEqual(L.LEFTOVER, [
  { key: 'none', label: '全部吃完', eaten: 1 }, { key: 'some', label: '吃了大部分', eaten: 0.75 },
  { key: 'half', label: '吃了一半', eaten: 0.5 }, { key: 'lots', label: '只吃一點', eaten: 0.25 }]);
const SAID = {
  some: ['剩一些', '剩一點', '剩一點點', '湯剩下一點', '只剩一點', '吃了大部分', '大部分吃完了', '大部分都吃了', '剩幾口', '剩一點點沒吃完', '沒有全部吃完，剩一點', '只有一點沒吃', '還剩一些沒吃', '吃剩一點', '吃了一大半', '全部吃完只剩一點', '最後剩一點'],
  half: ['剩一半', '吃了一半', '吃一半', '只吃一半', '喝了一半', '吃完一半', '吃掉了一半', '剩下大約一半', '一半沒吃', '湯只喝一半', '剛好吃一半'],
  lots: ['剩很多', '只吃一點', '只吃一點點', '只吃幾口', '只吃了幾口', '吃了一點點', '才吃一口', '剩下很多', '大部分沒吃', '沒吃多少', '只喝一點', '剩一大半'],
  none: ['全吃完', '全部吃完', '吃完了', '都吃完', '吃光光', '都吃了', '全部都吃完了', '沒有剩，全部吃完', '喝光了', '沒剩', '不是剩很多，我全部吃完了', '沒有只吃一點，全部吃光', '不是吃了一半是全部吃完', '本來剩一點後來全部吃完了', '我先吃了一半再全部吃完'],
  'not-all': ['沒有全部吃完', '沒吃完', '沒有吃完', '不是全部吃完', '沒全吃完', '吃不完', '沒有都吃完', '我沒有把湯喝完'],
  null: ['沒有了', '好了', '完成', '多吃一點', '是炒的', '沒剩很多', '甲剩一點乙只吃一點', '吃了半碗', '吃兩碗', '比較鹹', '剩下30克', '快吃完了', '幾乎吃完', '差點吃完', '不想吃完', '這個很好吃很多料', '好吃一點', '吃了一點鹽', '不是剩很多']
};
for (const [want, list] of Object.entries(SAID)) for (const t of list) assert.strictEqual(String(L.parse(t)), want, t);
assert.strictEqual(L.modernize('第 2 道剩一些。'), '第 2 道吃了大部分。');
assert.strictEqual(L.modernize('吃了 吃了一半'), '吃了一半');

const DISHES = [
  { no: 1, name: '甲乙飯', category: 'food', onPhoto: true, ingredients: [{ name: '甲乙飯', amount: 1, unit: '碗' }] },
  { no: 2, name: '丙丁湯', category: 'food', onPhoto: true, ingredients: [{ name: '丙丁' }] },
  { no: 7, name: '戊湯', category: 'food', onPhoto: false, userAdded: true, ingredients: [{ name: '戊湯' }] },
  { no: 8, name: '己糕', category: 'food', onPhoto: false, userAdded: true, ingredients: [{ name: '己糕' }, { name: '庚粒' }] }
];
const run = (aid, message, reply, extra = {}) => mc.chat({ aid, dishes: DISHES, history: [], message, ...extra }, async () => reply, { foodNames: ['甲乙飯', '丙丁湯', '戊湯', '己糕'], model: 'm' });
const left = (no, leftover) => ({ reply: '好的。', ops: [{ op: 'leftover', no, leftover }] });
const del = no => ({ reply: '好的，已刪除。', ops: [{ op: 'removeDish', no }] });

(async () => {
  let r;
  // the words win over the model's key, both directions
  r = await run(2, '甲乙飯剩一點', left(1, 'lots')); assert.strictEqual(r.ops[0].leftover, 'some');
  r = await run(2, '甲乙飯只吃一點', left(1, 'some')); assert.strictEqual(r.ops[0].leftover, 'lots');
  r = await run(3, '甲乙飯吃了大部分', left(1, 'none')); assert.strictEqual(r.ops[0].leftover, 'some');
  r = await run(2, '甲乙飯剩一點丙丁湯只喝一點', { reply: '好', ops: [{ op: 'leftover', no: 1, leftover: 'lots' }, { op: 'leftover', no: 2, leftover: 'some' }] });
  assert.deepStrictEqual(r.ops.map(o => [o.no, o.leftover]), [[1, 'some'], [2, 'lots']], 'one sentence, two dishes, no commas');
  for (const [m, a, b] of [['吃了一半的戊湯跟全部吃完的己糕', 'half', 'none'], ['戊湯吃了一半，己糕全部吃完', 'half', 'none'], ['全部吃完的戊湯和只吃一點的己糕', 'none', 'lots']]){
    r = await run(2, m, { reply: '好', ops: [{ op: 'leftover', no: 7, leftover: a }, { op: 'leftover', no: 8, leftover: b }] });
    assert.deepStrictEqual(r.ops.map(o => o.leftover), [a, b], m);
  }
  // 沒有全部吃完: never none, never a guess; Aid 3 asks how much
  r = await run(2, '甲乙飯沒有全部吃完', left(1, 'none')); assert.deepStrictEqual(r.ops, []); assert.match(r.notice, /吃了多少/);
  r = await run(2, '甲乙飯沒有全部吃完', left(1, 'some')); assert.deepStrictEqual(r.ops, []);
  r = await run(3, '甲乙飯沒有全部吃完', left(1, 'none')); assert.deepStrictEqual(r.ops, []); assert.match(r.question, /吃了多少/);
  r = await run(3, '甲乙飯沒有全部吃完，丙丁湯全部喝完', { reply: '好', ops: [{ op: 'leftover', no: 1, leftover: 'none' }, { op: 'leftover', no: 2, leftover: 'none' }] });
  assert.deepStrictEqual(r.ops, [{ op: 'leftover', no: 2, leftover: 'none' }]);
  r = await run(3, '甲乙飯沒有了', left(1, 'none')); assert.deepStrictEqual(r.ops, [], '沒有了 is not 吃完');
  // the AI's own wording → the words on the screen
  r = await run(3, '甲乙飯剩一半', { reply: '好的，甲乙飯剩一半。', ops: [{ op: 'leftover', no: 1, leftover: 'half' }], suggestions: ['剩很多', '全吃完'] });
  assert.strictEqual(r.reply, '好的，甲乙飯吃了一半。'); assert.deepStrictEqual(r.suggestions, ['只吃一點', '全部吃完']);
  const prompt = mc.buildMessages(mc.parseRequest({ aid: 3, dishes: [{ ...DISHES[0], leftover: 'half' }, DISHES[2]], message: 'x' })).map(m => m.content).join('\n');
  assert.match(prompt, /吃了一半/); assert.ok(!/吃了 ?吃了/.test(prompt)); assert.match(prompt, /戊湯.*可以刪除/);

  /* ---------- delete ---------- */
  const ok = async (msg, no, extra) => { const x = await run(3, msg, del(no), extra); assert.deepStrictEqual(x.ops, [{ op: 'removeDish', no }], msg); };
  const no = async (msg, n, extra) => { const x = await run(3, msg, del(n), extra); assert.deepStrictEqual(x.ops, [], msg); assert.ok(!/已刪除/.test(x.reply), 'never says it was deleted: ' + msg); return x; };
  await ok('刪掉戊湯', 7); await ok('把剛剛加的湯刪掉', 7); await ok('幫我刪除第7道', 7); await ok('刪掉⑦', 7);
  await ok('剛剛加的刪掉', 8); await ok('刪掉這道菜', 7, { selected: 7 }); await ok('刪掉', 8, { selected: 8 });
  await ok('戊湯，刪掉', 7); await ok('戊湯不要了刪掉', 7); await ok('拿掉剛剛加的那碗湯', 7); await ok('取消剛剛加的湯', 7);
  r = await run(3, '把我加的全部刪掉', { reply: '好', ops: [{ op: 'removeDish', no: 7 }, { op: 'removeDish', no: 8 }] }); assert.strictEqual(r.ops.length, 2);
  r = await run(2, '刪掉戊湯', { reply: '好', ops: [{ op: 'removeIngredient', no: 7, name: '戊湯' }] });
  assert.deepStrictEqual(r.ops, [{ op: 'removeDish', no: 7 }], 'its only ingredient is itself = the dish');
  // an AI-recognized dish is never deleted
  for (const m of ['刪掉甲乙飯', '刪掉第一道', '刪掉丙丁湯']){ r = await no(m, /湯/.test(m) ? 2 : 1); assert.strictEqual(r.notice, mc.AI_DISH_NOTICE, m); }
  r = await run(2, '刪掉甲乙飯', { reply: '沒有聽懂', ops: [] }); assert.strictEqual(r.notice, mc.AI_DISH_NOTICE, 'also when the model leaves the op out');
  r = await no('刪掉', 1, { selected: 1 }); assert.strictEqual(r.notice, mc.AI_DISH_NOTICE);
  // the model must not swap in a dish the user did not name, or delete on its own
  await no('刪掉甲乙飯', 7); await no('刪掉戊湯', 8); await no('剛剛加的刪掉', 7);
  await no('戊湯很鹹', 7); await no('戊湯不好喝', 7, { selected: 7 }); await no('沒有戊湯', 7); await no('不要刪掉戊湯', 7); await no('戊湯別刪', 8);
  await no('取消', 7, { selected: 7 }); await no('刪掉戊湯的份量', 7); await no('拿掉己糕裡的庚粒', 8); await no('刪掉', 7);
  r = await run(3, '刪掉己糕，戊湯是煮的', { reply: '好', ops: [{ op: 'removeDish', no: 8 }, { op: 'removeDish', no: 7 }, { op: 'cooking', no: 7, cooking: '煮' }] });
  assert.deepStrictEqual(r.ops, [{ op: 'removeDish', no: 8 }, { op: 'cooking', no: 7, cooking: '煮' }]);
  // (review) not a request to delete the whole dish
  for (const m of ['戊湯不刪', '我沒有刪戊湯', '戊湯不需要刪', '戊湯不是要刪掉', '戊湯刪錯了', '可以不刪戊湯嗎', '戊湯幹嘛刪掉', '除了戊湯以外都刪掉', '除了戊湯，剛剛加的都刪掉',
    '戊湯拿掉香菜', '戊湯的香菜拿掉', '戊湯去掉冰塊', '刪掉戊湯上面的蔥花', '戊湯拿掉一半', '戊湯喝一半就好剩下刪掉', '全部刪掉', '戊湯吃完了刪掉己糕']) await no(m, 7, { selected: 7 });
  await no('剛剛的取消', 8); await no('除了戊湯以外都刪掉', 8);
  await ok('戊湯我沒吃刪掉', 7); await ok('戊湯加錯了，刪掉', 7); await ok('可以幫我刪掉戊湯嗎', 7);
  r = await run(3, '戊湯和己糕都刪掉', { reply: '好', ops: [{ op: 'removeDish', no: 7 }, { op: 'removeDish', no: 8 }] }); assert.strictEqual(r.ops.length, 2);
  // same name on the photo and added: only when it is clear which one
  const twin = [...DISHES, { no: 9, name: '甲乙飯', userAdded: true, onPhoto: false, ingredients: [{ name: '甲乙飯' }] }];
  await no('刪掉甲乙飯', 9, { dishes: twin }); await ok('刪掉剛剛加的甲乙飯', 9, { dishes: twin });
  // a page that does not send userAdded: nothing can be deleted
  await no('刪掉戊湯', 7, { dishes: DISHES.map(({ userAdded, ...d }) => d) });

  const a = CAT.categorize({ field: 'dish-add' }), b = CAT.categorize({ field: 'dish-remove' });
  assert.deepStrictEqual(b, a, 'dish-remove is classified like dish-add');
  console.log('multi-chat 12/24 rules OK');
})().catch(e => { console.error(e); process.exit(1); });
