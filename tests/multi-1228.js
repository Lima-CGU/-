/**
 * 多模態版 12/28 UI tests (Playwright, mocked backend, made-up foods only).
 * foods / kcal run the real multi-foods.js; the AI's answers are the ops each scenario sets (t.state.ops).
 *   node tests/multi-1228.js http://localhost:5600
 */
const assert = require('assert');
const { chromium } = require('playwright');
const multiFoods = require('../backend/multi-foods');
const records = require('../backend/multi-records');

multiFoods._setFoods([
  { id: 'f1', name: '甲乙飯', category: '測試類', unit: '碗', kcal: 200, refWeightG: 180 },
  { id: 'f2', name: '丙子', category: '測試類', unit: '公克(g)', kcal: 150, refWeightG: 100 },
  { id: 'f3', name: '戊寅', category: '測試類', unit: '個', kcal: 60, refWeightG: 50 },
  { id: 'f4', name: '庚辰', category: '測試類', unit: '公克(g)', kcal: 100, refWeightG: 100 },
  { id: 'f5', name: '己卯', category: '測試類', unit: '公克(g)', kcal: 90, refWeightG: 100 },
  { id: 'f6', name: '癸未', category: '測試類', unit: '份', kcal: 90, refWeightG: null }
]);
const BASE = process.argv[2] || 'http://localhost:5600';
const DRAFT = { 1: ['甲乙飯', [['甲乙飯', 1, '碗']]], 2: ['炒丙子', [['丙子', 80, '克'], ['庚辰', 1, '碗']]], 3: ['戊寅', [['戊寅', 2, '個']]],
  4: ['己卯庚辰', [['己卯', 1, '條'], ['庚辰', 50, '克']]], 5: ['辛巳', [['辛巳', null, null]]], 6: ['壬午湯', [['壬午', 1, '碗']]] };
const parse = csv => { const [h, ...rows] = csv.replace(/^\ufeff/, '').trim().split('\r\n').map(l => l.split(',')); return rows.map(r => Object.fromEntries(h.map((k, i) => [k, r[i]]))); };
const corrRows = r => parse(records.toCorrectionsCsv([r]));
const dishRows = r => parse(records.toDishCsv([r]));

async function open(browser, { aid, state = {}, draft }){
  const DR = { ...DRAFT, ...(draft || {}) };
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage(); page.setDefaultTimeout(10000);
  const errors = [], uploads = [], calls = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.route('https://xianghu-backend.onrender.com/**', async route => {
    const req = route.request(), u = new URL(req.url());
    const json = body => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) }).catch(() => {});
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
    const body = req.method() === 'POST' ? JSON.parse(req.postData()) : null;
    calls.push(u.pathname);
    const lim = state.limited && state.limited.includes(u.pathname) ? { limited: true } : {};
    switch (u.pathname){
      case '/api/multi/detect': return json({ model: 'mock', latencyMs: 1, raw: '{}', dishes: body.positions.map(p => ({ no: p.no, name: DR[p.no][0], category: 'food', foodType: 'other', cooking: null,
        ingredients: DR[p.no][1].map(([name, amount, unit]) => ({ name, amount, unit })) })) });
      case '/api/foods/search': return json({ ...multiFoods.search(u.searchParams.get('q') || ''), ...lim });
      case '/api/foods/match': if (state.matchDelay) await state.matchDelay; return json({ exact: multiFoods.exact(body.names), ...lim });
      case '/api/foods/categories': return json(multiFoods.categories());
      case '/api/multi/kcal': { if (state.kcalDelay) await state.kcalDelay; const { httpStatus, ...pl } = multiFoods.kcalFor(body); return json(pl); }
      case '/api/nutrition': return json(body.name === '壬午' ? { status: 'ok', kcal: 70, matchedName: '假', source: 'tfnd', match: 'exact' } : { status: 'none' });
      case '/api/multi/similar': if (state.similar === 'wait') return; return json({ ...(state.similar || { status: 'none' }), ...lim });
      case '/api/multi/chat': return json({ reply: '好的。', ops: state.ops || [], question: null, suggestions: [], dropped: [] });
      case '/api/multi/records': uploads.push(body.record); return json({ ok: true });
      default: return json({ ok: true });
    }
  });
  const t = { page, ctx, errors, calls, state,
    marker: no => page.locator(`#mOverlay .marker:has(.num:text-is("${no}"))`).click(),
    aid: n => page.click(`.aid-tab[data-aid="${n}"]`),
    // 語音打字輸入 (Aid 2) or 對話 (Aid 3, with 「確認更新」)
    say: async (ops, text = '改這個') => {
      state.ops = ops; await page.fill('#mChatInput', text); await page.click('#mSendBtn');
      await page.waitForFunction(() => !document.querySelector('#mChatInput').disabled);
      const ok = page.locator('.confirm-box [data-ok="1"]:not([disabled])'); if (await ok.count()) await ok.last().click();
    },
    pick: async (open, text) => {      // the search screen: the first database item, else the typed name
      await page.click(open); await page.fill('#pkInput', text);
      await page.waitForFunction(() => document.querySelector('.pk .pk-row.is-free, .pk .pk-row[data-id]') && !/搜尋中/.test(document.querySelector('#pkBody').textContent));
      const hit = page.locator('.pk .pk-row[data-id]'); await ((await hit.count()) ? hit.first() : page.locator('.pk .pk-row.is-free')).click();
      await page.click('#pkBar .pk-btn'); await page.waitForSelector('.pk', { state: 'detached' });
    },
    corr: () => page.evaluate(() => window.__multi.meal.corrections),
    save: async () => {
      await page.click('#mEditDoneBtn'); await page.waitForSelector('[data-screen="overview"]:not([hidden])');
      await page.click('#mOverviewNextBtn'); await page.waitForSelector('[data-screen="between"]:not([hidden])');
      for (let i = 0; i < 60 && !uploads.length; i++) await page.waitForTimeout(50);
      const r = uploads[uploads.length - 1]; records.validateRecord(r); return r;
    } };
  await page.goto(`${BASE}/multi.html?study=multi&pid=DEVTEST`);
  await page.click('#mStartBtn'); await page.click('#mPhotoNextBtn');
  await page.waitForSelector('#mOverviewList .saved-dish'); await page.click('#mOverviewNextBtn');
  await page.click('#mEditBtn'); await page.click(`.aid-big[data-aid="${aid}"]`);
  return t;
}

const SCENARIOS = {
  /* a: an ingredient added in the three ways → the same class; removed: the AI's own / a replaced one / the user's own */
  async addAndRemove(b){
    const t = await open(b, { aid: 1 });
    await t.marker(1); await t.pick('[data-act="add-ing"]', '己卯');
    await t.aid(2); await t.say([{ op: 'addIngredient', no: 3, name: '庚辰' }]);
    await t.aid(3); await t.say([{ op: 'addIngredient', no: 5, name: '庚辰' }]);
    await t.say([{ op: 'removeIngredient', no: 5, name: '庚辰' }]);                        // the user's own
    await t.say([{ op: 'removeIngredient', no: 4, name: '己卯' }]);                        // the AI's
    await t.say([{ op: 'replaceIngredient', no: 2, from: '庚辰', name: '己卯' }]);
    await t.say([{ op: 'removeIngredient', no: 2, name: '己卯' }]);                        // the AI's, replaced before
    await t.say([{ op: 'addDish', name: '癸未', category: 'food' }]);
    const r = await t.save(), c = corrRows(r);
    const row = x => [x.field, x.aid, x.infoType, x.table4InfoType, x.biasType, x.needsHiddenCheck];
    assert.deepStrictEqual(c.map(row), [
      ['ingredient-add', '1', '隱藏食物', '隱藏食物', '食材', '1'], ['ingredient-add', '2', '隱藏食物', '隱藏食物', '食材', '1'], ['ingredient-add', '3', '隱藏食物', '隱藏食物', '食材', '1'],
      ['ingredient-remove', '3', '隱藏食物', '隱藏食物', '食材', '1'], ['ingredient-remove', '3', '菜名', '菜名', '食材', '0'],
      ['ingredient-replace', '3', '菜名', '菜名', '食材', '0'], ['ingredient-remove', '3', '菜名', '菜名', '食材', '0'], ['dish-add', '3', '隱藏食物', '隱藏食物', '食材', '1']]);
    assert.deepStrictEqual(r.corrections.filter(x => x.field === 'ingredient-remove').map(x => x.ingredientOrigin), ['user', 'draft', 'draft']);
    return t;
  },
  /* b + c: the dish name follows an ingredient (system) / the user renames a one-ingredient dish (not system) */
  async names(b){
    const t = await open(b, { aid: 1 });
    await t.marker(2); await t.pick('[data-act="rename-ing"]', '戊寅');                    // 炒丙子 → 炒戊寅 (dish-follow)
    await t.marker(3); await t.pick('[data-act="rename-dish"]', '己卯');                   // the user's own: one row
    await t.aid(2); await t.say([{ op: 'replaceIngredient', no: 6, from: '壬午', name: '庚辰' }]);   // 壬午湯 → 庚辰湯
    await t.say([{ op: 'rename', no: 1, name: '癸未' }]);
    await t.say([{ op: 'rename', no: 5, name: '酉戌' }]); await t.say([{ op: 'replaceIngredient', no: 5, from: '酉戌', name: '庚辰' }]);
    const r = await t.save();
    const c = corrRows(r).map(x => [x.dishNo, x.field, x.renameScope, x.systemAuto, x.table4InfoType]);
    assert.deepStrictEqual(c, [['2', 'ingredient-rename', 'ingredient', '0', '菜名'], ['2', 'name', 'dish-follow', '1', ''], ['3', 'name', 'dish+ingredient', '0', '菜名'],
      ['6', 'ingredient-replace', '', '0', '菜名'], ['6', 'name', 'dish-follow', '1', ''], ['1', 'name', 'dish+ingredient', '0', '菜名'],
      ['5', 'name', 'dish+ingredient', '0', '菜名'], ['5', 'ingredient-replace', '', '0', '菜名'], ['5', 'name', 'dish-follow', '1', '']]);
    // the same sentence changes the ingredient AND names the dish: the name is the user's
    const u = await open(b, { aid: 2 });
    await u.say([{ op: 'replaceIngredient', no: 2, from: '丙子', name: '己卯' }, { op: 'rename', no: 2, name: '炒己卯' }]);
    assert.deepStrictEqual((await u.corr()).map(x => [x.field, x.systemAuto]), [['ingredient-replace', undefined], ['name', false]]);
    assert.strictEqual(dishRows(await u.save())[1].userCorrectionCount, '2'); t.errors.push(...u.errors); await u.ctx.close();
    assert.deepStrictEqual(r.dishes.slice(0, 6).map(d => d.name), ['癸未', '炒戊寅', '己卯', '己卯庚辰', '庚辰', '庚辰湯']);
    assert.deepStrictEqual(dishRows(r).map(x => [x.correctionCount, x.userCorrectionCount]), [['1', '1'], ['2', '1'], ['1', '1'], ['0', '0'], ['3', '2'], ['2', '1']]);
    return t;
  },
  /* the one-ingredient dish whose name does not hold the ingredient's name: 'dish+ingredient' made by the system */
  async followWhole(b){
    const t = await open(b, { aid: 1 });
    await t.marker(4);
    await t.aid(2); await t.say([{ op: 'removeIngredient', no: 4, name: '己卯' }]); await t.say([{ op: 'rename', no: 4, name: '亥' }]); await t.page.evaluate(() => { window.__multi.dishes[3].name = '別的名字'; });
    await t.say([{ op: 'replaceIngredient', no: 4, from: '亥', name: '丙子' }]);
    const c = (await t.corr()).slice(-1)[0];
    assert.strictEqual(c.renameScope, 'dish+ingredient'); assert.strictEqual(c.systemAuto, true);
    return t;
  },
  /* d: draft and final grams — 克, 碗 (own weight / table), 個, a mixed dish, one that cannot be converted, no portion, a similar food; never on the screen */
  async grams(b){
    const t = await open(b, { aid: 2, state: { similar: { status: 'ok', food: { id: 'f3', name: '戊寅', unit: '個', refWeightG: 50 } } } });
    await t.say([{ op: 'addDish', name: '子丑寅', category: 'food', amount: 3, unit: '個' }]);           // not in the database → similar food, 50 g each
    await t.page.waitForFunction(() => { const g = window.__multi.dishes[6].ingredients[0]; return g.nut && g.nut.source === 'similar'; });
    await t.say([{ op: 'addDish', name: '癸未', category: 'food', amount: 2, unit: '份' }]);             // its own 份 has no weight → not guessed
    await t.page.waitForFunction(() => { const g = window.__multi.dishes[7].ingredients[0]; return g.nut && g.nut.status === 'ok'; });
    await t.say([{ op: 'ingredientAmount', no: 3, name: '戊寅', amount: 3, unit: '個' }]);
    assert.ok(!/80\.0|280|180 克|100 克|150 克/.test(await t.page.textContent('#app')), 'no grams on the screen');
    const d = dishRows(await t.save()).map(x => [x.draftGrams, x.draftKcal, x.finalGrams, x.finalEatenGrams, x.draftIngredientGrams, x.finalIngredientGrams, x.gramsStatus]);
    assert.deepStrictEqual(d, [
      ['180', '200', '180', '180', '180', '180', '草稿：完整；最終：完整'],
      ['280', '320', '280', '280', '80、200', '80、200', '草稿：完整；最終：完整'],
      ['100', '120', '150', '150', '100', '150', '草稿：完整；最終：完整'],
      ['', '', '', '', '、50', '、50', '草稿：有食材換算不了；最終：有食材換算不了；草稿熱量：有食材算不出來'],
      ['', '', '', '', '', '', '草稿：有食材換算不了；最終：有食材換算不了；草稿熱量：有食材算不出來'],
      ['200', '70', '200', '200', '200', '200', '草稿：完整；最終：完整；草稿第 1 個食材沒有對到資料庫，用單位換算表；最終第 1 個食材沒有對到資料庫，用單位換算表'],
      ['', '', '150', '150', '', '150', '草稿：沒有草稿（使用者新增的菜）；最終：完整；最終第 1 個食材用相似食材的重量換算'],
      ['', '', '', '', '', '', '草稿：沒有草稿（使用者新增的菜）；最終：有食材換算不了']]);
    return t;
  },
  /* 個／片／顆 on a food whose own unit is another one: same number, but the status says so (draft / final, which ingredient) */
  async otherUnit(b){
    const t = await open(b, { aid: 2, draft: { 1: ['乾坤', [['庚辰', 50, '克'], ['甲乙飯', 2, '個']]], 2: ['甲乙飯', [['甲乙飯', 1, '片']]], 3: ['戊寅', [['戊寅', 2, '顆']]] },
      state: { similar: { status: 'ok', food: { id: 'f1', name: '甲乙飯', unit: '碗', refWeightG: 180 } } } });
    await t.say([{ op: 'ingredientAmount', no: 2, name: '甲乙飯', amount: 1, unit: '碗' }]);              // final: its own unit again
    await t.say([{ op: 'ingredientAmount', no: 3, name: '戊寅', amount: 2, unit: '個' }]);
    await t.say([{ op: 'addDish', name: '子丑寅', category: 'food', amount: 1, unit: '顆' }]);           // a similar food of another unit
    await t.page.waitForFunction(() => { const g = window.__multi.dishes[6].ingredients[0]; return g.nut && g.nut.source === 'similar'; });
    const d = dishRows(await t.save()), W = '用資料庫其他單位的參考重量換算，可能偏高';
    assert.deepStrictEqual([0, 1, 2, 5, 6].map(i => [d[i].draftGrams, d[i].finalGrams, d[i].gramsStatus]), [
      ['410', '410', `草稿：完整；最終：完整；草稿第 2 個食材${W}；最終第 2 個食材${W}`],
      ['180', '180', `草稿：完整；最終：完整；草稿第 1 個食材${W}`],
      ['100', '100', `草稿：完整；最終：完整；草稿第 1 個食材${W}`],
      ['200', '200', '草稿：完整；最終：完整；草稿第 1 個食材沒有對到資料庫，用單位換算表；最終第 1 個食材沒有對到資料庫，用單位換算表'],
      ['', '180', `草稿：沒有草稿（使用者新增的菜）；最終：完整；最終第 1 個食材用相似食材的重量換算；最終第 1 個食材${W}`]]);
    return t;
  },
  /* 點選: a one-ingredient dish 「改菜名」 to the name it already has → one ingredient row when the ingredient changed (as 語音打字 does), none when it is only confirmed */
  async sameDishName(b){
    const draft = { 1: ['招牌菜', [['己卯', 1, '碗']]], 2: ['庚辰', [['庚辰', 80, '克']]] };
    const t = await open(b, { aid: 1, draft });
    await t.marker(1); await t.pick('[data-act="rename-dish"]', '招牌菜');
    await t.marker(2); await t.pick('[data-act="rename-dish"]', '庚辰');
    await t.marker(1); await t.pick('[data-act="rename-dish"]', '招牌菜');                                // again: only confirmed
    const u = await open(b, { aid: 2, draft });
    await u.say([{ op: 'rename', no: 1, name: '招牌菜' }]);
    const r = await t.save(), v = await u.save();
    const row = x => [x.dishNo, x.field, x.from, x.to, x.renameScope, x.ingredientFrom, x.ingredient, x.systemAuto, x.infoType, x.biasType, x.table4InfoType, x.needsHiddenCheck];
    assert.deepStrictEqual(corrRows(r).map(row), [['1', 'ingredient-rename', '己卯 1 碗', '招牌菜 1 碗', 'ingredient', '己卯', '招牌菜', '0', '菜名', '食材', '菜名', '0']]);
    assert.deepStrictEqual(corrRows(v).map(row), corrRows(r).map(row), 'the same row as 語音打字');
    assert.deepStrictEqual(dishRows(r).slice(0, 2).map(x => [x.correctionCount, x.userCorrectionCount]), [['1', '1'], ['0', '0']]);
    assert.strictEqual(r.events.filter(e => e.event === 'food_picked').length, 3);
    t.errors.push(...u.errors); await u.ctx.close();
    return t;
  },
  /* 「相似項目」 picked in the search screen = a similar food's weight; an ingredient renamed while its calories are on the way: no error;
     a similar food still being looked up when saved = not finished, not 「換算不了」 */
  async gramsEdges(b){
    let go; const state = { similar: 'wait', kcalDelay: null };
    const t = await open(b, { aid: 1, state });
    await t.marker(3); await t.pick('[data-act="rename-ing"]', '大戊寅');         // 近似：戊寅
    state.kcalDelay = new Promise(r => { go = r; });
    await t.marker(1); await t.page.click('.tc-panel [data-step="1"]');            // 1 → 1.5 碗: the calories are asked
    await t.pick('[data-act="rename-ing"]', '天地'); state.kcalDelay = null; go(); await t.page.waitForTimeout(150);
    await t.aid(2); await t.say([{ op: 'addDish', name: '玄黃', category: 'food', amount: 2, unit: '個' }]);
    const d = dishRows(await t.save());
    assert.strictEqual(d[2].finalGrams, '100'); assert.match(d[2].gramsStatus, /最終第 1 個食材用相似食材的重量換算/);
    assert.match(d[0].gramsStatus, /最終：完整；最終第 1 個食材沒有對到資料庫/); assert.match(d[6].gramsStatus, /最終：存檔時還沒算完/);
    return t;
  },
  /* e: 吃了多少 → finalEatenGrams; the calorie rules stay (剩下克數 only with all 克) */
  async eaten(b){
    const t = await open(b, { aid: 1 });
    const left = async (no, k) => { await t.marker(no); await t.page.click(`[data-left="${k}"]`); };
    await left(1, 'none'); await left(2, 'some'); await left(3, 'half'); await left(6, 'lots');
    const r = await t.save();
    assert.deepStrictEqual([0, 1, 2, 5].map(i => [r.dishes[i].finalGrams, r.dishes[i].finalEatenGrams]), [[180, 180], [280, 210], [100, 50], [200, 50]]);
    const u = await open(b, { aid: 1 });
    const grams = async (no, n) => { await u.marker(no); await u.page.fill('#mLeftGrams', String(n)); await u.page.press('#mLeftGrams', 'Enter'); };
    await grams(1, 30); await grams(3, 500); await grams(4, 20);
    const s = await u.save();
    assert.deepStrictEqual([0, 2, 3].map(i => [s.dishes[i].finalGrams, s.dishes[i].finalEatenGrams, s.dishes[i].leftoverApplied]), [[180, 150, false], [100, 0, false], [null, null, false]]);
    assert.strictEqual(s.dishes[0].kcal, 200, 'calories as before'); assert.strictEqual(dishRows(s)[2].finalEatenGrams, '0');
    t.errors.push(...u.errors); await u.ctx.close();
    return t;
  },
  /* f: the ingredient is changed before the draft's lookup is back → the draft's numbers stay the draft's */
  async draftKept(b){
    let go; const state = { matchDelay: new Promise(r => { go = r; }) };
    const t = await open(b, { aid: 2, state });
    await t.say([{ op: 'replaceIngredient', no: 1, from: '甲乙飯', name: '庚辰' }, { op: 'cooking', no: 1, cooking: '炸' }, { op: 'ingredientAmount', no: 3, name: '戊寅', amount: 9, unit: '個' }]);
    await t.say([{ op: 'replaceIngredient', no: 2, from: '丙子', name: '己卯' }, { op: 'removeIngredient', no: 2, name: '庚辰' }]);
    state.matchDelay = null; go();
    await t.page.waitForFunction(() => window.__multi.dishes.every(d => d.draftCalc.kcalStatus !== 'pending'));
    const r = await t.save();
    assert.deepStrictEqual(r.dishes.slice(0, 3).map(d => [d.draftGrams, d.draftKcal, d.finalGrams]), [[180, 200, 200], [280, 320, 80], [100, 120, 450]]);
    assert.strictEqual(r.dishes[0].name, '庚辰');
    return t;
  },
  /* saved while the draft's lookup is still on its way: blank + a note, 「完成」 is not held up by it */
  async draftPending(b){
    let go; const state = { matchDelay: new Promise(r => { go = r; }) };
    const t = await open(b, { aid: 2, state });
    for (const [no, from] of [[1, '甲乙飯'], [2, '丙子'], [3, '戊寅'], [4, '己卯'], [5, '辛巳'], [6, '壬午']]) await t.say([{ op: 'replaceIngredient', no, from, name: '新' + no }]);
    await t.say([{ op: 'removeIngredient', no: 2, name: '庚辰' }, { op: 'removeIngredient', no: 4, name: '庚辰' }]);
    // the new foods are looked up without delay from here on
    state.matchDelay = null;
    await t.say([{ op: 'rename', no: 1, name: '庚辰' }]);
    await t.page.evaluate(() => window.__multi.dishes.forEach(d => d.ingredients.forEach(g => { g.matchPending = false; g.nut = { status: 'none' }; })));   // only the draft's own lookup is left
    const t0 = Date.now(); const r = await t.save(); assert.ok(Date.now() - t0 < 5000, 'not held up');
    assert.deepStrictEqual(dishRows(r).slice(0, 1).map(x => [x.draftGrams, x.draftKcal, x.draftIngredientGrams, x.gramsStatus]), [['', '', '', '草稿：存檔時還沒算完；最終：完整；草稿熱量：存檔時還沒算完']]);
    go(); await t.page.waitForTimeout(200);
    return t;
  },
  /* h: the foods quota → one event for the meal, no food name in it, nothing on the screen */
  async limited(b){
    const t = await open(b, { aid: 1, state: { limited: ['/api/foods/search', '/api/foods/match', '/api/multi/similar'] } });
    await t.pick('#mAddDishBtn', '不存在的'); await t.pick('#mAddDishBtn', '庚辰');
    assert.ok(!/上限|limit/i.test(await t.page.textContent('body')));
    const r = await t.save(), ev = r.events.filter(e => e.event === 'foods_limit_reached');
    assert.match(dishRows(r)[0].gramsStatus, /草稿比對時碰到查詢上限；最終第 1 個食材比對時碰到查詢上限/);
    assert.strictEqual(ev.length, 1); assert.ok(ev[0].detail.count >= 3); assert.deepStrictEqual(ev[0].detail.apis.slice().sort(), ['match', 'search', 'similar']);
    assert.deepStrictEqual(Object.keys(ev[0].detail).sort(), ['apis', 'count', 'lastAt']);
    return t;
  },
  /* the back office: Table 4 class, 系統自動, 需要複查 (new and old records) */
  async admin(b){
    const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage(); page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    const recs = [{ id: 'mm-new00001', pid: 'P1', study: 'multi', mealKind: 'A', times: {}, dishes: [{ no: 1, name: '乙', draft: { name: '甲', ingredients: [] }, ingredients: [], draftGrams: 180, finalGrams: 200, finalEatenGrams: 100, gramsStatus: { draft: 'ok', final: 'ok', draftKcal: 'ok' } }],
      events: [{ event: 'foods_limit_reached', t: 12, detail: { count: 3, apis: ['search'], lastAt: '2026-12-28T00:00:00Z' } }], corrections: [
      { seq: 1, field: 'ingredient-add', from: '', to: '甲', infoType: null, biasType: '食材' }, { seq: 2, field: 'name', from: '甲', to: '乙', dishNameFrom: '甲', infoType: '菜名', biasType: '食材' }] },
      { id: 'mm-old00002', pid: 'P0', times: {} }];
    await page.route('https://xianghu-backend.onrender.com/**', route => {
      const u = new URL(route.request().url()), id = u.pathname.match(/multi\/records\/(.+)$/);
      return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
        body: JSON.stringify(id ? { record: recs.find(r => r.id === id[1]) } : /multi\/records$/.test(u.pathname) ? { records: recs.map(records.summarize) } : { ok: true }) });
    });
    await page.goto(`${BASE}/admin-multi.html`);
    await page.fill('#tokenInput', 'fake'); await page.press('#tokenInput', 'Enter'); await page.waitForSelector('.mm-row');
    await page.locator('.mm-row').nth(0).click(); await page.waitForSelector('#detail .mm-table');
    const cells = await page.$$eval('#detail .mm-table:first-of-type tbody tr', trs => trs.slice(0, 2).map(tr => [...tr.cells].slice(8).map(td => td.textContent)));
    assert.deepStrictEqual(cells, [['', '食材', '隱藏食物', '', '需要複查'], ['菜名', '食材', '', '系統自動', '']]);
    assert.match(await page.textContent('#detail'), /查詢上限.*共 3 次（搜尋）/); assert.match(await page.textContent('#detail'), /草稿 180 克 → 最終 200 克，實際吃 100 克/);
    await page.locator('.mm-row').nth(1).click(); await page.waitForFunction(() => /舊版紀錄/.test(document.querySelector('#detail').textContent));
    assert.ok(!/undefined|NaN/.test(await page.textContent('#detail')));
    return { errors, ctx };
  }
};

(async () => {
  const browser = await chromium.launch();
  const jobs = Object.entries(SCENARIOS), failed = [];
  const next = async () => {
    for (let j = jobs.shift(); j; j = jobs.shift()){
      try { const t = await j[1](browser); assert.deepStrictEqual(t.errors, [], 'no console errors'); console.log('ok  ', j[0]); await t.ctx.close(); }
      catch (e){ failed.push(j[0]); console.error('FAIL', j[0], '\n', e.stack.split('\n').slice(0, 40).join('\n')); }
    }
  };
  await Promise.all([next(), next(), next(), next()]);
  await browser.close();
  if (failed.length){ console.error('failed: ' + failed.join(', ')); process.exit(1); }
  console.log('multi 12/28 OK');
})();
