/* 多模態版 12/28：食物資料庫查詢上限（multi-foods-gate.js）— 環境變數、五支 API 共用同一個上限、碰到上限時公開資料與看過的照常可用。
   跑真的 server.js，資料全部是假的，不連 Firestore / OpenAI。   node backend/scripts/test-multi-foods-gate-1228.js */
const assert = require('assert');
const { parseLimit, createGate } = require('../multi-foods-gate');
const F = require('../multi-foods');
const S = require('../multi-similar');

/* FOODS_PER_IP: set, not set, wrong */
for (const [v, n] of [[undefined, 400], ['', 400], ['100', 100], ['3000', 3000], [' 800 ', 800], ['99', 400], ['3001', 400], ['400.5', 400], ['1e3', 400], ['-500', 400], ['abc', 400], ['0500', 400], ['99999999', 400]]) assert.strictEqual(parseLimit(v), n, String(v));

/* the window, items seen before, the public rows */
{
  let t = 0, warned = 0;
  const g = createGate({ limit: 2, now: () => t, warn: () => warned++ });
  const f = id => ({ id });
  let a = g('ip1');
  assert.ok(a(f('f1')) && a(f('f2')) && a(f('f1')) && !a.blocked());
  assert.ok(!a.peek(f('f3')) && !a.blocked(), 'peek refuses without marking');
  assert.ok(!a(f('f3')) && a.blocked() && a(f('t9')) && a(f('f2')));
  assert.ok(!g('ip1').blocked(), 'blocked is per request'); assert.ok(!g('ip1')(f('f3')));
  assert.strictEqual(warned, 1); assert.ok(g('ip2')(f('f3')), 'another IP');
  t = 11 * 60000; a = g('ip1');
  assert.ok(a(f('f3')) && a(f('f4')) && !a(f('f5')), 'a new window'); assert.ok(a(f('f1')), 'seen in an earlier window: still usable');
}

const pad = n => String(n).padStart(3, '0');
const rows = Array.from({ length: 130 }, (_, i) => ({ id: 'f' + (i + 1), name: '假甲' + pad(i), category: '假類', unit: '份', kcal: 100 + i, refWeightG: 100 }));
rows.push({ id: 't1', name: '假甲公開食物很長的名字', category: '假類', unit: '公克(g)', kcal: 50, refWeightG: 100 }, { id: 't2', name: '假乙公開', category: '假乙類', unit: '公克(g)', kcal: 50, refWeightG: 100 },
  { id: 'f900', name: '假乙公開', category: '假乙類', unit: '份', kcal: 77, refWeightG: 100 });
F._setFoods(rows);
F.init = () => Promise.resolve();                 // no Firestore
process.env.FOODS_PER_IP = '100';
const PORT = process.env.PORT = String(3400 + Math.floor(Math.random() * 300));
console.log = (l => (...a) => (/監聽|nutrition-db/.test(String(a[0])) ? null : l(...a)))(console.log); console.error = () => {}; console.warn = () => {};
require('../server');
const base = `http://127.0.0.1:${PORT}`;
const get = async (p, ip) => (await fetch(base + p, { headers: { 'X-Forwarded-For': ip } })).json();
const post = async (p, b, ip) => (await fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip }, body: JSON.stringify(b) })).json();
const search = (q, ip) => get('/api/foods/search?q=' + encodeURIComponent(q), ip);
const teacher = items => items.filter(x => x.id[0] === 'f').length;

(async () => {
  await new Promise(r => setTimeout(r, 300));
  /* names with fixed digits (「假甲012」): a search finds that one item only */
  const names = (a, b) => rows.slice(a, b).map(x => x.name);
  const ip = '10.0.0.1';
  let r = null;
  for (let i = 0; i < 100; i += 25){ r = await post('/api/foods/match', { names: names(i, i + 25) }, ip); assert.ok(Object.values(r.exact).every(x => x.length === 1) && !('limited' in r)); }
  r = await search('假甲100', ip);
  assert.deepStrictEqual([r.items.length, r.total, r.limited], [0, 0, true], 'over the limit: left out, no crash');
  r = await search('假甲050', ip); assert.deepStrictEqual([r.items.length, r.limited], [1, undefined], 'already seen');
  r = await search('公開', ip);
  assert.deepStrictEqual([r.items.map(x => x.id), r.limited], [['t2', 't1'], true], 'public rows stay (also behind refused ones)');
  r = await post('/api/foods/match', { names: ['假甲120', '假甲001', '假乙公開'] }, ip);
  assert.deepStrictEqual([r.exact['假甲120'].length, r.exact['假甲001'].length, r.exact['假乙公開'].map(x => x.id), r.limited], [0, 1, ['t2'], true]);
  r = await get('/api/foods/browse?category=' + encodeURIComponent('假類'), ip);
  assert.ok(r.items.every(x => x.id[0] === 't' || Number(x.id.slice(1)) <= 100)); assert.ok(r.items.length <= 60);
  r = await get('/api/foods/browse?category=' + encodeURIComponent('假乙類'), ip);
  assert.deepStrictEqual([r.items.map(x => x.id), r.total, r.limited], [['t2'], 1, true]);
  r = await post('/api/multi/kcal', { foodId: 'f121', amount: 1, unit: '份' }, ip);
  assert.deepStrictEqual(r, { status: 'failed', limited: true }, 'ids cannot be tried one by one');
  assert.strictEqual((await post('/api/multi/kcal', { foodId: 'f5', amount: 1, unit: '份' }, ip)).kcal, 104); assert.strictEqual((await post('/api/multi/kcal', { foodId: 't2', amount: 200, unit: '克' }, ip)).kcal, 100);
  /* every API adds to the same limit; another IP has its own */
  const ip2 = '10.0.0.2';
  for (let i = 1; i <= 40; i++) assert.strictEqual((await post('/api/multi/kcal', { foodId: 'f' + i, amount: 1, unit: '份' }, ip2)).status, 'ok');
  assert.strictEqual((await post('/api/foods/match', { names: rows.slice(40, 70).map(x => x.name) }, ip2)).limited, undefined);
  for (let i = 70; i < 95; i++) assert.strictEqual((await search(names(i, i + 1)[0], ip2)).items.length, 1);
  r = await get('/api/foods/browse?category=' + encodeURIComponent('假類'), ip2);       // f1–f59 + the public one: all seen
  assert.deepStrictEqual([r.items.length, r.limited], [60, undefined]);
  await post('/api/foods/match', { names: names(95, 100) }, ip2);
  assert.strictEqual((await search('假甲100', ip2)).limited, true, '40 kcal + 30 match + 25 search + 5 match = 100');
  assert.strictEqual((await search('假甲100', '10.0.0.3')).items.length, 1);

  /* similar food: the candidates use the same gate; at the limit the public ones are still offered, limited goes to the page */
  const gate = createGate({ limit: 1 });
  let seen = null;
  const similar = S.create({ search: F.search, askText: async () => ({ terms: ['假甲', '假乙公開'] }), askPhoto: async (i, p) => { seen = p; return { id: 't2' }; } });
  const body = { name: '假丙', dishName: '假丙', others: [], image: 'data:image/jpeg;base64,' + 'A'.repeat(200) };
  r = await similar(body, gate('x'));
  assert.deepStrictEqual([r.status, r.food && r.food.id, r.limited], ['ok', 't2', true], JSON.stringify(r));
  assert.strictEqual((seen.match(/^f\d+｜/gm) || []).length, 1, 'one teacher item only'); assert.ok(/^t1｜/m.test(seen));
  r = await similar(body, gate('y')); assert.strictEqual(r.limited, true, 'a limited answer is not cached');
  console.log('multi-foods gate 12/28 OK');
  process.exit(0);
})().catch(e => { process.stderr.write(e.stack + '\n'); process.exit(1); });
