/**
 * 多模態版 end-to-end test (12/21 flow; Playwright, 390×844, mocked backend —
 * no OpenAI, no Firestore). The AI draft (/api/multi/detect) is mocked; the
 * /api/multi/chat answers run through the REAL backend rules (multi-chat.js)
 * with a canned model reply, and the server's homophone fix (food-pinyin.js)
 * when pinyin-pro is installed.
 *
 *   練習餐 → 過場 → 第 1 餐 → 過場 → 第 2 餐 → 結束
 *   - AI draft: one automatic retry; two failures → 「AI 辨識失敗」＋重試
 *   - 點選: first ingredient tab open, amount → summary + kcal, 剩下 30 克
 *   - 點選 + 食物資料庫 (12/21 階段 4, README 第 10 節): 鯖魚 auto-confirmed (units 片/克); 搜尋 zzqq / 黑木耳 / 紫米飯
 *     (相似 → 估算), Esc keeps the name, 分類, ＋ 新增菜色 / ＋ 新增食材 / 改菜名 (one ingredient) in the same sheet, 430 px
 *   - 對話: 豆干改成杏鮑菇 = replace; 沒有了 = 要完成修改嗎 (leftover unchanged); 中英混合 = no change
 *   - 語音打字輸入: no bubbles / option buttons; 下面有高麗菜 → 是炒的 changes the new dish; 信包辜 → 杏鮑菇
 *
 *   node tests/multi-e2e.js http://localhost:5600 [outDir]
 */
const path = require('path');
const fs = require('fs');
const assert = require('assert');
const { chromium } = require('playwright');
const multiChat = require('../backend/multi-chat');
const multiFoods = require('../backend/multi-foods');
// a made-up food database (names generic, numbers invented — never the teacher's table); the real
// multi-foods.js search / match / browse / kcal rules run on it
multiFoods._setFoods([
  { id: 'm1', name: '鯖魚', category: '魚貝類', unit: '片', kcal: 200, refWeightG: 100 },
  { id: 'm2', name: '高麗菜', category: '蔬菜類', unit: '碗', kcal: 30, refWeightG: 100 },
  { id: 'm3', name: '高麗菜', category: '蔬菜類', unit: '公克(g)', kcal: 25, refWeightG: 100 },
  { id: 'm4', name: '黑木耳', category: '菇類', unit: '公克(g)', kcal: 35, refWeightG: 100 },
  { id: 'm5', name: '乾黑木耳', category: '菇類', unit: '公克(g)', kcal: 280, refWeightG: 100 },
  { id: 'm6', name: '糙米飯', category: '穀物類', unit: '碗', kcal: 250, refWeightG: 200 },
  { id: 'm7', name: '黑糯米飯', category: '穀物類', unit: '碗', kcal: 270, refWeightG: 200 },
  { id: 'm8', name: '紫米酒釀', category: '穀物類', unit: '碗', kcal: 200, refWeightG: 200 },
  { id: 'm9', name: '杏鮑菇', category: '菇類', unit: '公克(g)', kcal: 40, refWeightG: 100 },
  { id: 'm10', name: '豆干', category: '豆類', unit: '公克(g)', kcal: 150, refWeightG: 100 },
  { id: 'm11', name: '甜椒', category: '蔬菜類', unit: '公克(g)', kcal: 30, refWeightG: 100 },
  // 12/21 前測：每 100 公克的食物，AI 草稿用杯／碗／份 → 依 multi-config.json 單位換算表換成克
  { id: 'm12', name: '豆漿', category: '飲料類', unit: '公克(g)', kcal: 40, refWeightG: 100 },
  { id: 'm13', name: '炒泡麵', category: '加工調理食品', unit: '公克(g)', kcal: 180, refWeightG: 100 },
  { id: 'm14', name: '番茄炒蛋', category: '加工調理食品', unit: '公克(g)', kcal: 120, refWeightG: 100 },
  { id: 'm15', name: '烏龍麵', category: '穀物類', unit: '公克(g)', kcal: 130, refWeightG: 100 },
  { id: 'm16', name: '泡麵', category: '穀物類', unit: '公克(g)', kcal: 180, refWeightG: 100 }
]);

const BASE = process.argv[2] || 'http://localhost:5600';
const OUT = process.argv[3] || path.join(__dirname, '..', 'docs', 'multi-screenshots-1224');
fs.mkdirSync(OUT, { recursive: true });

let fixer = null;
try { fixer = require('../backend/food-pinyin').createFixer(require('../backend/nutrition-db').foodNames()); } catch (e) { console.warn('(pinyin-pro not installed: homophone check skipped)'); }

// mocked AI drafts (made-up; one per meal, by the order the drafts are delivered)
const ING = (name, amount, unit) => ({ name, amount, unit });
const DRAFTS = [
  { 1: ['豆漿', 'beverage', [ING('豆漿', 1, '杯')]], 2: ['豆干炒甜椒', 'food', [ING('豆干', 60, '克'), ING('甜椒', 40, '克')]], 3: ['番茄炒蛋', 'food', [ING('番茄炒蛋', 1, '份')]],
    4: ['炒泡麵', 'food', [ING('泡麵', 1, '份'), ING('紅蘿蔔絲', 1, '份')]], 5: ['煎鯖魚', 'food', [ING('鯖魚', 1, '片')]], 6: ['番茄蛋', 'food', [ING('番茄', 1, '份'), ING('蛋', 1, '顆')]] },
  { 1: ['綠茶', 'beverage', [ING('綠茶', 1, '杯')]], 2: ['炒高麗菜', 'food', [ING('高麗菜', 80, '克')]], 3: ['豆干四季豆', 'food', [ING('豆干', 50, '克'), ING('四季豆', 50, '克')]],
    4: ['白飯', 'food', [ING('白飯', 1, '碗')]], 5: ['炸雞腿', 'food', [ING('雞腿', 1, '隻')]], 6: ['番茄炒蛋', 'food', [ING('番茄', 1, '份'), ING('蛋', 1, '顆')]] },
  { 1: ['淡綠色飲品', 'beverage', [ING('淡綠色飲品', 1, '份')]], 2: ['甜椒花椰菜', 'food', [ING('甜椒', 40, '克'), ING('花椰菜', 60, '克')]], 3: ['豆干牛肉', 'food', [ING('豆干', 50, '克'), ING('牛肉', 50, '克')]],
    4: ['炒泡麵', 'food', [ING('泡麵', 1, '份'), ING('紅蘿蔔絲', 1, '份')]], 5: ['炸豬排', 'food', [ING('豬排', 1, '片')]], 6: ['炒綠豆芽', 'food', [ING('綠豆芽', 80, '克')]] }
];
// canned model replies (the real validate() then applies the rules)
function modelReply(msg){
  if (/泡麵換成烏龍麵/.test(msg)) return { reply: '好的。', ops: [{ op: 'replaceIngredient', no: 4, from: '泡麵', name: '烏龍麵', amount: null, unit: null }], suggestions: [] };
  if (/1 是豆漿/.test(msg)) return { reply: '好的，改成豆漿。', ops: [{ op: 'rename', no: 1, name: '豆漿' }], suggestions: [] };
  if (/豆干改成杏鮑菇/.test(msg)) return { reply: '好的，加上杏鮑菇。', ops: [{ op: 'addIngredient', no: 3, name: '杏鮑菇', amount: null, unit: null }], suggestions: ['沒有了', '剩一些'] };
  if (/ingredients/.test(msg)) return { reply: '食材是番茄、蛋，不用改。', ops: [{ op: 'addIngredient', no: 6, name: '雞蛋' }], suggestions: [] };
  if (/下面有高麗菜/.test(msg)) return { reply: '好的，新增高麗菜。', ops: [{ op: 'addDish', name: '高麗菜', category: 'food' }], suggestions: ['是炒的'] };
  if (/是炒的/.test(msg)) return { reply: '好的，是炒的。', ops: [{ op: 'cooking', cooking: '炒' }], suggestions: [] };
  if (/杏鮑菇/.test(msg)) return { reply: '好的，加上杏鮑菇。', ops: [{ op: 'addIngredient', no: 2, name: '杏鮑菇' }], suggestions: [] };
  return { reply: '好的。', ops: [{ op: 'leftover', no: 2, leftover: 'none' }], suggestions: [] };
}
const PER_UNIT = { 鯖魚: 200, 豆干: 150, 甜椒: 30 };   // made-up numbers per unit / per 100 g (not from any nutrition table)

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: Number(process.argv[4]) || 844 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/502/.test(m.text())) errors.push('console: ' + m.text()); });
  const uploads = [];
  const chatBodies = [];
  let detectCalls = 0, drafted = 0, failNext = 1;   // the 1st detect fails once (auto retry)
  await page.route('**/*', async route => {
    const req = route.request();
    const url = req.url();
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
    if (url.includes('/api/detect') || url.includes('/api/chat')) throw new Error('the multi version must not call the three-group endpoints');
    if (url.includes('/api/multi/detect')){
      detectCalls++;
      const b = JSON.parse(req.postData());
      assert.ok(/^data:image\/jpeg;base64,/.test(b.image), 'the photo is sent');
      assert.deepStrictEqual(Object.keys(b).sort(), ['image', 'positions'], 'only the photo + positions reach the AI');
      if (failNext > 0){ failNext--; return json({ error: '辨識暫時失敗。' }, 502); }
      const D = DRAFTS[drafted++];
      return json({ model: 'mock-vision', latencyMs: 4321, raw: JSON.stringify({ dishes: Object.keys(D) }),
        dishes: b.positions.map(p => ({ no: p.no, name: D[p.no][0], category: D[p.no][1], foodType: D[p.no][1] === 'beverage' ? 'beverage' : 'other',
          cooking: D[p.no][1] === 'beverage' ? null : '蒸', ingredients: D[p.no][2] })) });
    }
    if (url.includes('/api/foods/') || url.includes('/api/multi/kcal')){
      const u = new URL(url);
      if (u.pathname.endsWith('/api/foods/search')) return json(multiFoods.search(u.searchParams.get('q') || ''));
      if (u.pathname.endsWith('/api/foods/match')) return json({ exact: multiFoods.exact(JSON.parse(req.postData()).names) });
      if (u.pathname.endsWith('/api/foods/categories')) return json(multiFoods.categories());
      if (u.pathname.endsWith('/api/foods/browse')) return json(multiFoods.browse(['category', 'sub', 'detail'].map(k => u.searchParams.get(k)).filter(v => v != null)));
      if (u.pathname.endsWith('/api/multi/kcal')){ const { httpStatus, ...pl } = multiFoods.kcalFor(JSON.parse(req.postData())); return json(pl, httpStatus); }
    }
    if (url.includes('/api/nutrition')){
      const b = JSON.parse(req.postData());
      return json({ status: 'ok', match: 'exact', matchedName: '示範項目', source: 'tfnd', kcal: b.portionGrams ? Math.round((PER_UNIT[b.name] || 100) * b.portionGrams / 100) : (PER_UNIT[b.name] || 100) });
    }
    if (url.includes('/api/multi/chat')){
      const b = JSON.parse(req.postData());
      let fixed = null;
      if (fixer){ const r = fixer.fix(b.message); if (r.changed) fixed = r; }
      const body = fixed ? { ...b, message: fixed.text } : b;
      chatBodies.push(body);
      const out = await multiChat.chat(body, async () => modelReply(body.message), { foodNames: ['杏鮑菇', '高麗菜', '豆干'], model: 'mock-chat' });
      const { httpStatus, ...payload } = out;
      return json(fixed ? { ...payload, fixedText: fixed.text, fixes: fixed.fixes } : payload, httpStatus);
    }
    if (url.includes('/api/multi/records')){ uploads.push(JSON.parse(req.postData()).record); return json({ ok: true }); }
    if (url.startsWith('https://xianghu-backend.onrender.com')) return json({ ok: true });
    return route.continue();
  });
  let n = 0;
  const shot = name => page.screenshot({ path: path.join(OUT, `${String(++n).padStart(2, '0')}-${name}.png`) });
  const wait = ms => page.waitForTimeout(ms);
  const noHScroll = async where => {
    const w = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    assert.ok(w[0] <= w[1], `horizontal scroll on ${where}: ${w}`);
  };
  const marker = no => page.locator(`#mOverlay .marker:has(.num:text-is("${no}"))`);
  const multi = () => page.evaluate(() => ({ dishes: window.__multi.dishes.map(d => ({ no: d.no, name: d.name, cooking: d.cooking, leftover: d.leftover,
    leftoverGrams: d.leftoverGrams, ings: d.ingredients.map(g => g.name), onPhoto: d.onPhoto })), corrections: window.__multi.meal && window.__multi.meal.corrections }));
  const screenIs = name => page.waitForSelector(`[data-screen="${name}"]:not([hidden])`);
  const say = async text => { await page.fill('#mChatInput', text); await page.click('#mSendBtn'); await page.waitForFunction(() => !document.querySelector('#mChatInput').disabled); await wait(150); };

  await page.goto(`${BASE}/index.html?study=multi&pid=DEVTEST`);
  await page.waitForURL(/multi\.html\?study=multi/);
  await page.evaluate(() => { localStorage.removeItem('pictameal:multi:progress'); localStorage.removeItem('pictameal:multi:queue'); });
  await page.reload();
  await page.waitForSelector('#mStartBtn:visible');
  await shot('start');
  await page.click('#mStartBtn');

  /* ===== 練習餐 ===== */
  await screenIs('photo');
  assert.strictEqual(await page.textContent('#mPhotoTitle'), '練習餐');
  await shot('photo');
  await page.click('#mPhotoNextBtn');
  await screenIs('overview');
  await page.waitForSelector('#mOverviewList .saved-dish');
  assert.strictEqual(detectCalls, 2, 'one failure + one automatic retry');
  assert.strictEqual(await page.locator('#mOverviewOverlay .num.st-on').count(), 6, 'overview numbers solid purple');
  assert.match(await page.textContent('#mOverviewList'), /鯖魚 1 片/);
  await shot('overview');
  await noHScroll('overview');
  await page.click('#mOverviewNextBtn');
  await screenIs('draft');
  // D before 修改: solid numbers, not tappable, field tags 推測
  assert.strictEqual(await page.locator('#mOverlay .marker.marker-static .num.st-on').count(), 6);
  assert.ok(await page.locator('#mDishList .fs-guess').count() >= 12);
  await shot('draft-before-edit');
  await page.click('#mEditBtn');
  await page.click('.aid-big[data-aid="1"]');
  assert.strictEqual(await page.locator('#mOverlay .num.st-draft').count(), 6, 'modify screen: hollow = not edited');
  assert.ok(!(await page.isHidden('#mEditDoneBtn')), '完成修改 visible');
  await marker(5).click();
  await page.waitForSelector('#mTagCard:not([hidden])');
  assert.strictEqual(await page.textContent('.tc-tags .tag.is-on'), '鯖魚', 'first ingredient tag open by default');
  assert.strictEqual(await page.locator('.tc-hint').count(), 0, 'no empty card');
  assert.strictEqual(await page.locator('[data-act="amount"]').count(), 0, 'no whole-dish 改份量');
  await page.waitForFunction(() => /200 kcal/.test(document.querySelector('.tc-sum').textContent));
  await shot('aid1-dish');
  await page.click('.tc-panel [data-step="1"]');
  await page.waitForFunction(() => /鯖魚 1½ 片/.test(document.querySelector('.tc-sum').textContent) && /300 kcal/.test(document.querySelector('.tc-sum').textContent));
  await page.fill('#mLeftGrams', '30');
  await page.press('#mLeftGrams', 'Enter');
  await wait(150);
  assert.strictEqual((await multi()).dishes[4].leftoverGrams, 30);
  await shot('aid1-leftover-grams');
  await noHScroll('aid1');
  /* ----- 食物資料庫（README 第 10 節）----- */
  const pkRows = () => page.$$eval('.pk .pk-row[data-id] .pk-row-name', els => els.map(e => { const c = e.cloneNode(true); c.querySelectorAll('small').forEach(x => x.remove()); return c.textContent; }));
  const pkSearch = async q => { await page.fill('#pkInput', q); await page.waitForFunction(() => !/搜尋中/.test(document.querySelector('#pkBody').textContent)); };
  const unitBtns = () => page.$$eval('.tc-panel .unit-btn', els => els.map(e => e.textContent));
  // 名稱對的食材：不按改菜名就已確認，單位只剩能換算的
  assert.strictEqual(await page.locator('.tc-tags .tag.is-on .mk.ok').count(), 1, '鯖魚 auto-confirmed');
  assert.match(await page.textContent('.ing-stat'), /已確認・魚貝類・每 1 片/);
  assert.deepStrictEqual(await unitBtns(), ['片', '份', '盤', '克']);
  assert.strictEqual(await page.textContent('[data-act="rename-ing"]'), '名稱不對？改食材');
  assert.strictEqual(await page.textContent('.tc-name .tc-rename'), '改菜名', '改菜名 beside the dish name');
  await page.click('[data-act="rename-ing"]');
  await page.waitForSelector('.pk #pkInput');
  assert.strictEqual(await page.textContent('.pk-top h2'), '改食材');
  assert.match(await page.textContent('.pk-current'), /目前：鯖魚/);
  await wait(400);   // the sheet slides in
  await shot('picker-open');
  await pkSearch('zzqq');
  assert.deepStrictEqual(await pkRows(), [], 'zzqq: no food rows');
  assert.strictEqual(await page.locator('.pk .pk-row.is-free').count(), 1, 'zzqq: 直接用我輸入的名稱');
  assert.strictEqual(await page.locator('.pk [data-act="browse"]').count(), 1, 'zzqq: 用分類找');
  await shot('picker-zzqq');
  await pkSearch('黑木耳');
  assert.deepStrictEqual(await pkRows(), ['黑木耳', '乾黑木耳']);
  // 用分類找
  await page.fill('#pkInput', '');
  await page.click('.pk [data-act="browse"]');
  await page.waitForSelector('.pk [data-cat="魚貝類"]');
  await page.click('.pk [data-cat="魚貝類"]');
  await page.waitForSelector('.pk .pk-row[data-id="m1"]');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.pk', { state: 'detached' });
  let m = await multi();
  assert.strictEqual(m.dishes[4].name, '煎鯖魚'); assert.deepStrictEqual(m.dishes[4].ings, ['鯖魚'], 'Esc: nothing changed');
  assert.ok(!m.corrections.some(c => c.field === 'name'));
  // 其他 → 油鹽糖 on the left only then
  assert.strictEqual(await page.locator('.side-tag').count(), 0);
  await page.click('.tag-other');
  assert.strictEqual(await page.locator('.side-tag').count(), 3);
  // ＋ 新增菜色 → the same sheet, pick 高麗菜 (每 1 碗) → selected, units 碗／克
  await page.click('#mAddDishBtn');
  await page.waitForSelector('.pk #pkInput');
  assert.strictEqual(await page.textContent('.pk-top h2'), '新增菜色');
  await pkSearch('高麗菜');
  assert.deepStrictEqual(await pkRows(), ['高麗菜', '高麗菜'], 'same name: both listed, with their basis');
  await page.click('.pk .pk-row[data-id="m2"]');
  assert.strictEqual(await page.textContent('#pkBar .pk-btn'), '確認加入「高麗菜」');
  await shot('picker-add-dish');
  // 430 px: no sideways scroll, the confirm button is on screen
  await page.setViewportSize({ width: 430, height: 844 });
  await noHScroll('picker 430');
  const bar = await page.locator('#pkBar .pk-btn').boundingBox();
  assert.ok(bar && bar.y + bar.height <= 844, 'confirm button not cut off');
  await page.setViewportSize({ width: 390, height: Number(process.argv[4]) || 844 });
  await page.click('#pkBar .pk-btn');
  await page.waitForSelector('.pk', { state: 'detached' });
  assert.strictEqual(await page.textContent('.tc-title'), '高麗菜', 'the new dish is selected');
  assert.deepStrictEqual(await unitBtns(), ['份', '盤', '克', '碗']);
  await shot('aid1-new-dish');
  // ＋ 新增食材 in ⑥: 紫米飯 → not found → 相似 (糙米飯, 黑糯米飯; not 紫米酒釀) → 以「糙米飯」估算
  await marker(6).click();
  await page.click('[data-act="add-ing"]');
  await page.waitForSelector('.pk #pkInput');
  await pkSearch('紫米飯');
  assert.match(await page.textContent('#pkBody'), /找不到「紫米飯」/);
  assert.deepStrictEqual(await pkRows(), ['糙米飯', '黑糯米飯']);
  await page.click('.pk .pk-row[data-id="m6"]');
  assert.strictEqual(await page.textContent('#pkBar .pk-btn'), '確認用「糙米飯」估算');
  await shot('picker-near');
  await page.click('#pkBar .pk-btn');
  await page.waitForSelector('.pk', { state: 'detached' });
  assert.strictEqual(await page.textContent('.tc-tags .tag.is-on'), '紫米飯', 'the name stays the typed one');
  assert.match(await page.textContent('.ing-stat.est'), /以「糙米飯」估算/);
  assert.strictEqual(await page.locator('[data-act="add-ing"]').count(), 0, 'max 3 ingredients');
  await shot('aid1-estimate');
  await page.click('[data-remove-ing]');
  assert.deepStrictEqual((await multi()).dishes[5].ings, ['番茄', '蛋']);
  // 改菜名 in a mixed dish = one ingredient; the dish keeps its name; 克 still converts → amount kept
  await marker(2).click();
  await page.click('[data-act="rename-ing"]');
  await page.waitForSelector('.pk #pkInput');
  await pkSearch('杏鮑菇');
  await page.click('.pk .pk-row[data-id="m9"]');
  await page.click('#pkBar .pk-btn');
  await page.waitForSelector('.pk', { state: 'detached' });
  m = await multi();
  assert.strictEqual(m.dishes[1].name, '杏鮑菇炒甜椒', '改食材: the dish name follows'); assert.deepStrictEqual(m.dishes[1].ings, ['杏鮑菇', '甜椒']);
  assert.ok(m.corrections.some(c => c.renameScope === 'dish-follow' && c.from === '豆干炒甜椒' && c.to === '杏鮑菇炒甜椒'));
  await page.waitForFunction(() => /杏鮑菇 60 克/.test(document.querySelector('.tc-sum').textContent) && /36 kcal/.test(document.querySelector('.tc-sum').textContent));
  const addDishC = m.corrections.find(c => c.field === 'dish-add');
  assert.strictEqual(addDishC.addedAid, 1); assert.strictEqual(addDishC.addedVia, 'list');
  assert.strictEqual(addDishC.matchType, 'db'); assert.strictEqual(addDishC.matchVia, 'search'); assert.strictEqual(addDishC.matchQuery, '高麗菜'); assert.strictEqual(addDishC.foodId, 'm2');
  const addIngC = m.corrections.find(c => c.field === 'ingredient-add');
  assert.strictEqual(addIngC.ingredient, '紫米飯'); assert.strictEqual(addIngC.matchType, 'estimate'); assert.strictEqual(addIngC.matchVia, 'near'); assert.strictEqual(addIngC.foodId, 'm6');
  assert.ok(m.corrections.some(c => c.field === 'ingredient-remove' && c.ingredient === '紫米飯'));
  const renC = m.corrections.find(c => c.field === 'ingredient-rename');
  assert.strictEqual(renC.ingredientFrom, '豆干'); assert.strictEqual(renC.ingredient, '杏鮑菇'); assert.strictEqual(renC.foodId, 'm9');
  assert.strictEqual(renC.renameScope, 'ingredient');
  // 混合菜：菜名旁的「改菜名」= 改整道菜名（自己輸入的名稱一定可以用），食材和熱量不變
  await page.click('.tc-name .tc-rename');
  await page.waitForSelector('.pk #pkInput');
  assert.strictEqual(await page.textContent('.pk-top h2'), '改菜名');
  assert.match(await page.textContent('.pk-current'), /目前：杏鮑菇炒甜椒/);
  await pkSearch('菇菇炒甜椒');
  await page.click('.pk .pk-row.is-free');
  await page.click('#pkBar .pk-btn');
  await page.waitForSelector('.pk', { state: 'detached' });
  m = await multi();
  assert.strictEqual(m.dishes[1].name, '菇菇炒甜椒'); assert.deepStrictEqual(m.dishes[1].ings, ['杏鮑菇', '甜椒'], 'whole-dish rename keeps the ingredients');
  assert.strictEqual(await page.textContent('.tc-title'), '菇菇炒甜椒');
  await page.waitForFunction(() => /杏鮑菇 60 克/.test(document.querySelector('.tc-sum').textContent) && /36 kcal/.test(document.querySelector('.tc-sum').textContent));
  const dishRen = m.corrections.filter(c => c.field === 'name' && c.dishNo === 2).pop();
  assert.strictEqual(dishRen.renameScope, 'dish'); assert.strictEqual(dishRen.from, '杏鮑菇炒甜椒'); assert.strictEqual(dishRen.matchType, 'free');
  await shot('aid1-dish-rename');
  // AI 草稿的份量保留：豆漿 1 杯（資料庫每 100 公克）→ 240 克 → 96 kcal；炒泡麵 1 碗 → 200 克；番茄炒蛋 1 份 → 100 克
  await marker(1).click();
  await page.waitForFunction(() => /豆漿 1 杯/.test(document.querySelector('.tc-sum').textContent) && /96 kcal/.test(document.querySelector('.tc-sum').textContent));
  assert.match(await page.textContent('.tc-panel .amount'), /^1$/);
  assert.deepStrictEqual(await unitBtns(), ['杯', '毫升', '克']);
  assert.match(await page.textContent('.ing-stat'), /已確認・飲料類・每 100 公克/);
  assert.strictEqual(await page.locator('.ing-unit-hint').count(), 0);
  await page.waitForSelector('#mToast', { state: 'hidden' });
  await shot('aid1-soymilk-cup');
  // 改食材（Aid 1）：泡麵 → 烏龍麵，份量保留、菜名跟著改（炒泡麵 → 炒烏龍麵）、重新算熱量
  await marker(4).click();
  await page.click('.tc-tags .tag[data-tab="ing:0"]').catch(() => {});
  await page.waitForFunction(() => /泡麵 1 份/.test(document.querySelector('.tc-sum').textContent) && /280 kcal/.test(document.querySelector('.tc-sum').textContent));
  await page.click('[data-act="rename-ing"]');
  await page.waitForSelector('.pk #pkInput');
  await pkSearch('烏龍麵');
  await page.click('.pk .pk-row[data-id="m15"]');
  await page.click('#pkBar .pk-btn');
  await page.waitForSelector('.pk', { state: 'detached' });
  m = await multi();
  assert.strictEqual(m.dishes[3].name, '炒烏龍麵', 'Aid 1: dish name follows'); assert.deepStrictEqual(m.dishes[3].ings, ['烏龍麵', '紅蘿蔔絲']);
  await page.waitForFunction(() => /烏龍麵 1 份/.test(document.querySelector('.tc-sum').textContent) && /230 kcal/.test(document.querySelector('.tc-sum').textContent));
  assert.ok(!/部分/.test(await page.textContent('.tc-sum')));
  assert.strictEqual(await page.textContent('.tc-title'), '炒烏龍麵');
  assert.match(await page.textContent('#mOverlay'), /炒烏龍麵/, 'photo label shows the new name');
  const fol1 = m.corrections.filter(c => c.renameScope === 'dish-follow' && c.dishNo === 4).pop();
  assert.ok(fol1 && fol1.from === '炒泡麵' && fol1.to === '炒烏龍麵' && fol1.field === 'name' && fol1.aid === 1, 'Aid 1 dish-follow record');
  await marker(3).click();
  await page.waitForFunction(() => /番茄炒蛋 1 份/.test(document.querySelector('.tc-sum').textContent) && /120 kcal/.test(document.querySelector('.tc-sum').textContent));
  assert.deepStrictEqual(await unitBtns(), ['份', '盤', '克']);
  // 使用者自己改單位：份 → 盤 數字保留（同一類），熱量用換算表 250 克
  await page.click('.tc-panel .unit-btn:has-text("盤")');
  await page.waitForFunction(() => /番茄炒蛋 1 盤/.test(document.querySelector('.tc-sum').textContent) && /300 kcal/.test(document.querySelector('.tc-sum').textContent));
  await page.click('#mEditDoneBtn');
  await screenIs('overview');
  assert.strictEqual(await page.textContent('#mOverviewNextBtn'), '完成');
  assert.ok(await page.locator('#mOverviewOverlay .num.st-done').count() >= 2, 'edited dishes green');
  await shot('overview-after-edit');
  await page.click('#mOverviewNextBtn');
  await screenIs('between');
  assert.strictEqual(await page.textContent('#mBetweenTitle'), '練習餐已完成');
  assert.match(await page.textContent('[data-screen="between"]'), /請等研究人員給您下一張情境卡，再按「下一餐」/);
  await shot('between-1');
  await wait(400);   // the between screen is not part of the meal's time
  await page.click('#mNextMealBtn');

  /* ===== 第 1 餐: two failures → 重試; 對話 (Aid 3) ===== */
  failNext = 2;
  await screenIs('photo');
  assert.strictEqual(await page.textContent('#mPhotoTitle'), '第 1 餐');
  await page.click('#mPhotoNextBtn');
  await page.waitForSelector('#mDetectFailed:not([hidden])');
  assert.match(await page.textContent('#mDetectFailed'), /AI 辨識失敗，請通知研究人員/);
  assert.ok(await page.isDisabled('#mOverviewNextBtn'));
  await shot('detect-failed');
  await page.click('#mDetectRetryBtn');
  await page.waitForSelector('#mOverviewList .saved-dish');
  await page.click('#mOverviewNextBtn');
  await page.click('#mEditBtn');
  await page.click('.aid-big[data-aid="3"]');
  assert.strictEqual(await page.textContent('#mAidHint'), '和 AI 對話，確認後更新');
  await marker(3).click();
  await say('豆干改成杏鮑菇');
  assert.ok(await page.locator('.msg-row-ai .ai-avatar').count() >= 1, 'AI avatar');
  await page.click('.confirm-box [data-ok="1"]');
  m = await multi();
  assert.deepStrictEqual(m.dishes[2].ings, ['杏鮑菇', '四季豆'], '豆干 replaced, not kept');
  const rep = m.corrections.find(c => c.field === 'ingredient-replace');
  assert.strictEqual(rep.ingredientFrom, '豆干'); assert.strictEqual(rep.ingredient, '杏鮑菇');
  assert.ok(await page.locator('#mSuggest .quick-btn').count() >= 1, 'Aid 3 has option buttons');
  await shot('aid3-replace');
  // 沒有了 (the option button) = 要完成修改嗎, leftover unchanged
  const before = JSON.stringify((await multi()).dishes);
  await page.click('#mSuggest .quick-btn:text-is("沒有了")');
  await wait(150);
  assert.match(await page.locator('.msg-ai').last().textContent(), /要完成修改嗎/);
  assert.strictEqual(JSON.stringify((await multi()).dishes), before, '沒有了 changes nothing (not 吃完)');
  await page.locator('.confirm-box [data-fin="0"]').last().click();
  // 中英混合: confirm only
  await say('番茄炒egg的 ingredients 有 雞蛋及蕃茄');
  assert.match(await page.locator('.msg-ai').last().textContent(), /食材是番茄、蛋，不用改/);
  assert.strictEqual(JSON.stringify((await multi()).dishes), before, 'nothing changed');
  await say('沒了');
  assert.strictEqual(JSON.stringify((await multi()).dishes), before);
  await shot('aid3-done-ask');
  await noHScroll('aid3');
  await page.locator('.confirm-box [data-fin="1"]').last().click();
  await screenIs('overview');
  await page.click('#mOverviewNextBtn');
  await screenIs('between');
  assert.strictEqual(await page.textContent('#mBetweenTitle'), '第 1 餐已完成');
  await page.click('#mNextMealBtn');

  /* ===== 第 2 餐: 語音打字輸入 (Aid 2) ===== */
  await screenIs('photo');
  await page.click('#mPhotoNextBtn');
  await page.waitForSelector('#mOverviewList .saved-dish');
  await page.click('#mOverviewNextBtn');
  await page.click('#mEditBtn');
  await page.click('.aid-big[data-aid="2"]');
  assert.strictEqual(await page.textContent('#mAidHint'), '說一句，直接填入');
  // 提示文字不能洩漏測試餐答案
  const ph0 = await page.getAttribute('#mChatInput', 'placeholder');
  assert.strictEqual(ph0, '說出或打出要改什麼，例如：玉米換成青豆、湯只喝一半');
  assert.ok(!/白飯|半碗/.test(ph0));
  // 換食材（Aid 2）：泡麵換成烏龍麵 → 炒烏龍麵、烏龍麵保留 1 份、有熱量
  await marker(4).click();
  const ph1 = await page.getAttribute('#mChatInput', 'placeholder');
  assert.strictEqual(ph1, '說出或打出 ④ 炒泡麵要怎麼改，例如：改菜名、換食材、改份量'); assert.ok(!/白飯|半碗/.test(ph1));
  await say('泡麵換成烏龍麵');
  m = await multi();
  assert.strictEqual(m.dishes[3].name, '炒烏龍麵', 'Aid 2: dish name follows'); assert.deepStrictEqual(m.dishes[3].ings, ['烏龍麵', '紅蘿蔔絲']);
  await page.waitForFunction(() => { const g = window.__multi.dishes[3].ingredients[0]; return g.nut && g.nut.status === 'ok'; });
  assert.deepStrictEqual(await page.evaluate(() => { const g = window.__multi.dishes[3].ingredients[0]; return [g.amount, g.unit, g.food && g.food.id]; }), [1, '份', 'm15']);
  const row4 = await page.$eval('#mDishList > *:nth-child(4)', e => e.textContent);
  assert.ok(/炒烏龍麵/.test(row4) && /230 kcal/.test(row4) && !/部分|無法估算/.test(row4), 'row ④: ' + row4);
  const fol2 = m.corrections.filter(c => c.renameScope === 'dish-follow' && c.dishNo === 4).pop();
  assert.ok(fol2 && fol2.from === '炒泡麵' && fol2.to === '炒烏龍麵' && fol2.aid === 2, 'Aid 2 dish-follow record');
  assert.match(await page.textContent('#mOverlay'), /炒烏龍麵/, 'photo label shows the new name');
  await marker(5).click();
  await say('下面有高麗菜');
  assert.match(await page.locator('.fill-line').last().textContent(), /已填入：新增 高麗菜/);
  assert.strictEqual(await page.evaluate(() => window.__multi.dishes.find(d => d.name === '高麗菜').no), 7);
  assert.match(await page.getAttribute('#mChatInput', 'placeholder'), /⑦ 高麗菜/, 'the new dish is selected');
  await say('是炒的');
  m = await multi();
  assert.strictEqual(m.dishes.find(d => d.no === 7).cooking, '炒', '是炒的 → the new dish');
  assert.strictEqual(m.dishes.find(d => d.no === 5).cooking, '蒸', 'not the dish selected before');
  // 只有一樣食材的菜：Aid 2 改菜名 = 菜名和食材一起改（份量保留），重新比對資料庫 → 有熱量；① 改過又選中 = 綠色＋紫框
  await marker(1).click();
  assert.strictEqual(await marker(1).locator('.num.st-on').count(), 1, 'selected, not edited yet = solid purple');
  await say('1 是豆漿');
  m = await multi();
  assert.strictEqual(m.dishes[0].name, '豆漿'); assert.deepStrictEqual(m.dishes[0].ings, ['豆漿'], 'dish + ingredient renamed');
  await page.waitForFunction(() => { const g = window.__multi.dishes[0].ingredients[0]; return g.nut && g.nut.status === 'ok'; });
  const soy2 = await page.evaluate(() => { const g = window.__multi.dishes[0].ingredients[0]; return { amount: g.amount, unit: g.unit, foodId: g.food && g.food.id, kcal: g.nut.total }; });
  assert.deepStrictEqual(soy2, { amount: 1, unit: '份', foodId: 'm12', kcal: 40 }, 'amount kept, re-matched, 1 份 = 100 克 → 40 kcal');
  const ren2 = m.corrections.filter(c => c.field === 'name' && c.dishNo === 1).pop();
  assert.strictEqual(ren2.renameScope, 'dish+ingredient'); assert.strictEqual(ren2.ingredientFrom, '淡綠色飲品'); assert.strictEqual(ren2.ingredient, '豆漿'); assert.strictEqual(ren2.aid, 2);
  assert.strictEqual(await marker(1).locator('.num.st-done-on').count(), 1, 'edited + selected = green with a purple ring');
  const row1 = await page.$eval('#mDishList > *:first-child', e => e.textContent);
  assert.ok(/豆漿/.test(row1) && /40 kcal/.test(row1) && !/無法估算/.test(row1), 'dish ① has kcal, not 無法估算');
  await shot('aid2-rename-single');
  if (fixer){
    await marker(2).click();
    await say('信包辜也要加');
    assert.ok(chatBodies.some(b => /杏鮑菇也要加/.test(b.message)), 'homophone fixed before the AI');
    assert.deepStrictEqual((await multi()).dishes[1].ings, ['甜椒', '花椰菜', '杏鮑菇']);
  }
  await say('沒有了');
  assert.match(await page.locator('.fill-line').last().textContent(), /完成修改/);
  assert.strictEqual(await page.locator('#mChatLog .msg').count(), 0, 'Aid 2: no chat bubbles');
  assert.ok(await page.isHidden('#mChatLog'));
  assert.ok(await page.isHidden('#mSuggest'), 'Aid 2: no option buttons');
  await shot('aid2');
  await noHScroll('aid2');
  await page.click('#mEditDoneBtn');
  await screenIs('overview');
  await shot('overview-meal2');
  await page.click('#mOverviewNextBtn');
  await screenIs('end');
  assert.match(await page.textContent('[data-screen="end"]'), /全部完成，謝謝您/);
  await wait(500);
  await shot('end');

  /* ===== records ===== */
  assert.strictEqual(uploads.length, 3);
  const [r1, r2, r3] = uploads;
  assert.deepStrictEqual(uploads.map(r => r.mealKind), ['practice', 'A', 'B']);
  for (const r of uploads){
    assert.strictEqual(r.aiDraft.mode, 'ai'); assert.strictEqual(r.aiDraft.model, 'mock-vision'); assert.ok(r.aiDraft.raw.length > 0);
    assert.ok(r.aiDraft.sec >= 0); assert.strictEqual(r.editDoneCount, 1); assert.ok(r.times.doneAt);
    assert.strictEqual(r.draft.length, 6);
  }
  assert.strictEqual(r1.aiDraft.retries, 1); assert.strictEqual(r2.aiDraft.retries, 2); assert.strictEqual(r2.aiDraft.manualRetries, 1);
  assert.strictEqual(r3.aiDraft.retries, 0);
  // the between screen is not counted: meal 1 ends at 完成
  assert.ok(Date.parse(r2.times.startedAt) - Date.parse(r1.times.doneAt) >= 400, 'next meal starts at 下一餐');
  const fish = r1.dishes.find(d => d.no === 5);
  assert.strictEqual(fish.leftoverGrams, 30); assert.strictEqual(fish.leftoverApplied, false, '片 is not grams: only recorded');
  assert.strictEqual(fish.kcal, 300);
  assert.deepStrictEqual(r1.dishes.find(d => d.no === 7).addedBy, { aid: 1, via: 'list', pick: 'search' });
  const fishIng = fish.ingredients[0];
  assert.strictEqual(fishIng.foodId, 'm1'); assert.strictEqual(fishIng.matchType, 'db'); assert.strictEqual(fishIng.matchVia, 'auto'); assert.strictEqual(fishIng.kcalSource, 'db');
  assert.strictEqual(r1.dishes.find(d => d.no === 6).ingredients[0].kcalSource, 'ai-estimate', 'not in the database → AI estimate as before');
  const soy = r1.dishes.find(d => d.no === 1).ingredients[0];
  assert.strictEqual(soy.amount, 1); assert.strictEqual(soy.unit, '杯', 'the AI draft amount is kept');
  assert.strictEqual(soy.kcalSource, 'db'); assert.strictEqual(soy.kcalAmount, 240); assert.strictEqual(soy.kcalUnit, '克'); assert.strictEqual(soy.unitConv, 'table');
  assert.strictEqual(r1.dishes.find(d => d.no === 1).kcal, 96);
  assert.strictEqual(r1.dishes.find(d => d.no === 2).name, '菇菇炒甜椒');
  assert.ok(r2.corrections.some(c => c.field === 'ingredient-replace' && c.confirmed && c.aid === 3));
  assert.ok(!r2.corrections.some(c => c.field === 'leftover'), '沒有了 never became 吃完');
  assert.ok(r2.chat.messages.some(x => x.doneIntent));
  assert.deepStrictEqual(r3.dishes.find(d => d.no === 7).addedBy, { aid: 2, via: 'typed' });
  // 高麗菜 said in Aid 2: the name matches → auto-confirmed, two items share it → the 碗 one (pickPreferred)
  const cab = r3.dishes.find(d => d.no === 7).ingredients[0];
  assert.strictEqual(cab.foodId, 'm2'); assert.strictEqual(cab.matchVia, 'auto');
  // CSVs: new columns at the end
  const rec = require('../backend/multi-records');
  // 12/28 columns come last: cut every row at the last 12/24 column, the older checks stay as they were
  const cutAfter = (csv, head, last) => csv.split('\r\n').map(l => { const n = head.length - 1 - head.indexOf(last); return l ? l.split(',').slice(0, -n).join(',') : l; });
  const dishCsv = cutAfter(rec.toDishCsv(uploads), rec.DISH_HEAD, 'ingredientSimilarStatus');
  const NEW_1224 = ',displayPosition,leftoverCode,ingredientSimilarIds,ingredientSimilarNames,ingredientSimilarStatus';
  assert.ok(dishCsv[0].endsWith('addedAid,addedVia,editDoneCount,mealDoneAt,ingredientFoodIds,ingredientFoodNames,ingredientMatchTypes,ingredientMatchVia,ingredientKcalSource,ingredientKcalAmounts' + NEW_1224), '12/24 columns after the old ones');
  assert.ok(dishCsv.some(l => /,240克,1,,,,$/.test(l)), '1 杯 → 240克 in the CSV');
  const corrCsv = cutAfter(rec.toCorrectionsCsv(uploads), rec.CORR_HEAD, 'renameScope').join('\r\n');
  assert.ok(corrCsv.split('\r\n')[0].endsWith('addedAid,addedVia,ingredientFrom,ingredient,matchType,matchVia,matchQuery,foodId,renameScope'));
  assert.ok(/,菇菇炒甜椒,[^\r\n]*,dish$/m.test(corrCsv) || corrCsv.split('\r\n').some(l => l.includes('菇菇炒甜椒') && l.endsWith(',dish')), 'whole-dish rename = dish');
  assert.ok(corrCsv.split('\r\n').some(l => l.includes('ingredient-rename') && l.endsWith(',ingredient')), 'ingredient rename = ingredient');
  assert.ok(/dish-add,[^\r\n]*,db,search,高麗菜,m2/.test(corrCsv), 'onConfirm fields in the CSV');
  assert.ok(/ingredient-replace,[^\r\n]*,豆干,杏鮑菇/.test(corrCsv));
  // events
  assert.ok(r1.events.some(e => e.event === 'edit_done'));
  assert.ok(r1.events.some(e => e.event === 'food_picked' && e.detail.matchType === 'estimate' && e.detail.matchQuery === '紫米飯'));
  assert.ok(r1.events.some(e => e.event === 'picker_cancelled'));
  assert.ok(r1.events.some(e => e.event === 'food_auto_matched' && e.detail.foodId === 'm1'));
  assert.ok(r2.events.some(e => e.event === 'ai_draft_failed'));
  assert.ok(r3.events.some(e => e.event === 'dish_added' && e.detail.aid === 2));

  assert.deepStrictEqual(errors, [], 'no console errors');
  await browser.close();
  console.log(`multi e2e OK (${n} screenshots in ${path.relative(process.cwd(), OUT)})`);
})().catch(e => { console.error(e); process.exit(1); });
