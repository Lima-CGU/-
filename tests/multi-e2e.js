/**
 * 多模態版 end-to-end test (12/21 flow; Playwright, 390×844, mocked backend —
 * no OpenAI, no Firestore). The AI draft (/api/multi/detect) is mocked; the
 * /api/multi/chat answers run through the REAL backend rules (multi-chat.js)
 * with a canned model reply, and the server's homophone fix (food-pinyin.js)
 * when pinyin-pro is installed.
 *
 *   練習餐 → 過場 → 第 1 餐 → 過場 → 第 2 餐 → 結束
 *   - AI draft: one automatic retry; two failures → 「AI 辨識失敗」＋重試
 *   - 點選: first ingredient tab open, amount → summary + kcal, 剩下 30 克, add dish (typed) → selected, add ingredient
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

const BASE = process.argv[2] || 'http://localhost:5600';
const OUT = process.argv[3] || path.join(__dirname, '..', 'docs', 'multi-screenshots-1221');
fs.mkdirSync(OUT, { recursive: true });

let fixer = null;
try { fixer = require('../backend/food-pinyin').createFixer(require('../backend/nutrition-db').foodNames()); } catch (e) { console.warn('(pinyin-pro not installed: homophone check skipped)'); }

// mocked AI drafts (made-up; one per meal, by the order the drafts are delivered)
const ING = (name, amount, unit) => ({ name, amount, unit });
const DRAFTS = [
  { 1: ['豆漿', 'beverage', [ING('豆漿', 1, '杯')]], 2: ['豆干炒甜椒', 'food', [ING('豆干', 60, '克'), ING('甜椒', 40, '克')]], 3: ['苦瓜炒蛋', 'food', [ING('苦瓜', 1, '份'), ING('蛋', 1, '顆')]],
    4: ['炒麵', 'food', [ING('麵', 1, '份')]], 5: ['煎鯖魚', 'food', [ING('鯖魚', 1, '片')]], 6: ['番茄炒蛋', 'food', [ING('番茄', 1, '份'), ING('蛋', 1, '顆')]] },
  { 1: ['綠茶', 'beverage', [ING('綠茶', 1, '杯')]], 2: ['炒高麗菜', 'food', [ING('高麗菜', 80, '克')]], 3: ['豆干四季豆', 'food', [ING('豆干', 50, '克'), ING('四季豆', 50, '克')]],
    4: ['白飯', 'food', [ING('白飯', 1, '碗')]], 5: ['炸雞腿', 'food', [ING('雞腿', 1, '隻')]], 6: ['番茄炒蛋', 'food', [ING('番茄', 1, '份'), ING('蛋', 1, '顆')]] },
  { 1: ['紅茶', 'beverage', [ING('紅茶', 1, '杯')]], 2: ['甜椒花椰菜', 'food', [ING('甜椒', 40, '克'), ING('花椰菜', 60, '克')]], 3: ['豆干牛肉', 'food', [ING('豆干', 50, '克'), ING('牛肉', 50, '克')]],
    4: ['饅頭', 'food', [ING('饅頭', 1, '個')]], 5: ['炸豬排', 'food', [ING('豬排', 1, '片')]], 6: ['炒綠豆芽', 'food', [ING('綠豆芽', 80, '克')]] }
];
// canned model replies (the real validate() then applies the rules)
function modelReply(msg){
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
  // rename: related list first, 更多 = all
  await page.click('[data-act="name"]');
  await page.waitForSelector('#mNameSheet:not([hidden])');
  assert.ok(await page.locator('#mNameChoices [data-more]').count() === 1);
  await page.click('#mNameCancel');
  // 其他 → 油鹽糖 on the left only then
  assert.strictEqual(await page.locator('.side-tag').count(), 0);
  await page.click('.tag-other');
  assert.strictEqual(await page.locator('.side-tag').count(), 3);
  // ＋ 新增菜色 (typed) → selected
  await page.click('#mAddDishBtn');
  await page.waitForSelector('#mAddSheet:not([hidden])');
  await shot('aid1-add-dish');
  await page.fill('#mAddInput', '高麗菜');
  await page.click('#mAddTypedBtn');
  await wait(150);
  assert.strictEqual(await page.textContent('.tc-title'), '高麗菜', 'the new dish is selected');
  assert.strictEqual(await page.textContent('.tc-tags .tag.is-on'), '高麗菜');
  await shot('aid1-new-dish');
  // ＋ 新增食材 (list) in ⑥
  await marker(6).click();
  await page.click('[data-act="add-ing"]');
  await page.click('#mAddChoices [data-add="蔥"]');
  await wait(100);
  assert.strictEqual(await page.textContent('.tc-tags .tag.is-on'), '蔥');
  assert.strictEqual(await page.locator('[data-act="add-ing"]').count(), 0, 'max 3 ingredients');
  // remove 蔥 again, then add it back is possible
  await page.click('[data-remove-ing]');
  assert.deepStrictEqual((await multi()).dishes[5].ings, ['番茄', '蛋']);
  let m = await multi();
  const addDishC = m.corrections.find(c => c.field === 'dish-add');
  assert.strictEqual(addDishC.addedAid, 1); assert.strictEqual(addDishC.addedVia, 'typed');
  const addIngC = m.corrections.find(c => c.field === 'ingredient-add');
  assert.strictEqual(addIngC.addedVia, 'list'); assert.strictEqual(addIngC.ingredient, '蔥');
  assert.ok(m.corrections.some(c => c.field === 'ingredient-remove' && c.ingredient === '蔥'));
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
  await marker(5).click();
  await say('下面有高麗菜');
  assert.match(await page.locator('.fill-line').last().textContent(), /已填入：新增 高麗菜/);
  assert.strictEqual(await page.evaluate(() => window.__multi.dishes.find(d => d.name === '高麗菜').no), 7);
  assert.match(await page.getAttribute('#mChatInput', 'placeholder'), /⑦ 高麗菜/, 'the new dish is selected');
  await say('是炒的');
  m = await multi();
  assert.strictEqual(m.dishes.find(d => d.no === 7).cooking, '炒', '是炒的 → the new dish');
  assert.strictEqual(m.dishes.find(d => d.no === 5).cooking, '蒸', 'not the dish selected before');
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
  assert.deepStrictEqual(r1.dishes.find(d => d.no === 7).addedBy, { aid: 1, via: 'typed' });
  assert.ok(r2.corrections.some(c => c.field === 'ingredient-replace' && c.confirmed && c.aid === 3));
  assert.ok(!r2.corrections.some(c => c.field === 'leftover'), '沒有了 never became 吃完');
  assert.ok(r2.chat.messages.some(x => x.doneIntent));
  assert.deepStrictEqual(r3.dishes.find(d => d.no === 7).addedBy, { aid: 2, via: 'typed' });
  // CSVs: new columns at the end
  const rec = require('../backend/multi-records');
  const dishCsv = rec.toDishCsv(uploads).split('\r\n');
  assert.ok(dishCsv[0].endsWith('addedAid,addedVia,editDoneCount,mealDoneAt'));
  const corrCsv = rec.toCorrectionsCsv(uploads);
  assert.ok(corrCsv.split('\r\n')[0].endsWith('addedAid,addedVia,ingredientFrom,ingredient'));
  assert.ok(/ingredient-replace,[^\r\n]*,豆干,杏鮑菇/.test(corrCsv));
  // events
  assert.ok(r1.events.some(e => e.event === 'edit_done'));
  assert.ok(r2.events.some(e => e.event === 'ai_draft_failed'));
  assert.ok(r3.events.some(e => e.event === 'dish_added' && e.detail.aid === 2));

  assert.deepStrictEqual(errors, [], 'no console errors');
  await browser.close();
  console.log(`multi e2e OK (${n} screenshots in ${path.relative(process.cwd(), OUT)})`);
})().catch(e => { console.error(e); process.exit(1); });
