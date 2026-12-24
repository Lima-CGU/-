/* 多模態版 12/24 similar food (multi-similar.js): found / none / timeout / an id that is not a candidate, cache, quota.
   No OpenAI, no Firestore, made-up foods only.   node backend/scripts/test-multi-similar-1224.js */
const assert = require('assert');
const MF = require('../multi-foods');
const S = require('../multi-similar');
MF._setFoods([
  { id: 'f1', name: '甲大乙糕', category: '測', unit: '份', kcal: 777, refWeightG: 100 },
  { id: 'f2', name: '丙丁餅', category: '測', unit: '個', kcal: 666, refWeightG: 50 },
  { id: 't3', name: '戊己湯', category: '測', unit: '公克(g)', kcal: 555, refWeightG: 100 }
]);
const image = 'data:image/jpeg;base64,AAAA';
const body = (name, more) => ({ name, dishName: '庚辛盤', others: ['壬癸'], image, ...more });
const calls = [];
const make = (pick, { terms = ['丙丁', '戊己'], ms = 2000 } = {}) => S.create({ search: MF.search, timeoutMs: ms,
  askText: async p => { calls.push(['text', p]); return { terms }; },
  askPhoto: async (img, p) => { calls.push(['photo', p, img]); return typeof pick === 'function' ? pick() : pick; } });
const error = console.error; console.error = () => {};
(async () => {
  // found: by the search words, not by the typed letters; one item only, no kcal
  let f = make({ id: 'f2' });
  let r = await f(body('子丑'));
  assert.deepStrictEqual(r, { httpStatus: 200, status: 'ok', food: { id: 'f2', name: '丙丁餅', unit: '個', refWeightG: 50 } });
  const pick = calls[1][1];
  assert.strictEqual(calls[1][2], image, 'the photo is sent'); assert.match(pick, /子丑/); assert.match(pick, /庚辛盤/); assert.match(pick, /壬癸/); assert.match(pick, /f2｜丙丁餅/);
  assert.ok(!/777|666|555/.test(calls.map(c => c[1]).join()), 'the AI never sees calorie numbers');
  // the same input again (and two at once) → no new AI call; another dish → asked
  calls.length = 0; await f(body('子丑')); assert.strictEqual(calls.length, 0, 'cached');
  await Promise.all([f(body('寅卯')), f(body('寅卯'))]); assert.strictEqual(calls.length, 2, 'the two share one lookup');
  await f(body('寅卯', { dishName: '別的菜' })); assert.strictEqual(calls.length, 4);
  // nothing suitable
  assert.deepStrictEqual(await make({ id: null })(body('子丑')), { httpStatus: 200, status: 'none' });
  calls.length = 0; assert.strictEqual((await make({ id: 'f1' }, { terms: ['沒有'] })(body('子丑'))).status, 'none'); assert.strictEqual(calls.length, 1, 'no candidates → no second AI call');
  // an id outside the candidates (also a real food that was not offered), a calorie number, an empty answer
  assert.deepStrictEqual(await make({ id: 'f999' })(body('子丑')), { httpStatus: 200, status: 'failed', reason: 'bad-id' });
  assert.strictEqual((await make({ id: 'f1' })(body('子丑'))).reason, 'bad-id');
  assert.strictEqual((await make({ kcal: 300 })(body('子丑'))).status, 'failed');
  r = await make({ id: 'f2', kcal: 9999, name: '改掉的名字' })(body('子丑')); assert.ok(!('kcal' in r) && !('kcal' in r.food) && r.food.name === '丙丁餅');
  // timeout and an AI error: failed, not cached
  let slow = true;
  f = make(() => (slow ? new Promise(() => {}) : { id: 'f2' }), { ms: 60 });
  assert.deepStrictEqual(await f(body('子丑')), { httpStatus: 200, status: 'failed', reason: 'timeout' });
  slow = false; assert.strictEqual((await f(body('子丑'))).status, 'ok', 'a failure is not cached');
  assert.strictEqual((await make(() => { throw new Error('x'); })(body('子丑'))).reason, 'ai');
  // at most N lookups at the same time; free again afterwards
  let go; const gateP = new Promise(res => { go = res; });
  f = S.create({ search: MF.search, maxRunning: 1, askText: async () => { await gateP; return { terms: ['丙丁'] }; }, askPhoto: async () => ({ id: 'f2' }) });
  const first = f(body('子丑')); assert.strictEqual((await f(body('寅卯'))).reason, 'busy'); go();
  assert.strictEqual((await first).status, 'ok'); assert.strictEqual((await f(body('寅卯'))).status, 'ok');
  // the foods quota: every candidate goes through it; a cached answer too
  const seen = []; f = make({ id: 'f2' });
  await f(body('子丑'), x => { seen.push(x.id); return true; }); assert.deepStrictEqual([...new Set(seen)].sort(), ['f2', 't3']);
  assert.strictEqual((await f(body('子丑'), () => false)).reason, 'quota');
  assert.strictEqual((await make({ id: 'f2' })(body('子丑'), () => false)).reason, 'quota');
  // bad requests
  for (const b of [null, {}, body(''), body('子丑', { image: 'http://x/y.jpg' })]) assert.strictEqual((await make({ id: 'f2' })(b)).httpStatus, 400);
  // calories: only from the database numbers, and only when the unit converts
  assert.strictEqual(MF.kcalFor({ foodId: 'f2', amount: 2, unit: '個' }).kcal, 1332);
  assert.strictEqual(MF.kcalFor({ foodId: 'f2', amount: 2, unit: '條' }).status, 'no-unit');
  console.error = error;
  console.log('multi-similar 12/24 OK');
})().catch(e => { console.error = error; console.error(e); process.exit(1); });
