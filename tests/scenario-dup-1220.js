/**
 * 第 1 題「補過的食物不重複」測試（A / B / C）。
 *   node tests/scenario-dup-1220.js http://localhost:5601          # 驗證重複規則
 *   node tests/scenario-dup-1220.js http://localhost:5601 --print  # 只印「沒有重複」流程的指紋（和 main 比對用）
 * 後端全用假資料（不接 OpenAI / Firestore）。
 */
const path = require('path');
const assert = require('assert');
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:5601';
const PRINT = process.argv.includes('--print');
const PHOTO = path.join(__dirname, '..', 'sample-meals', '01-breakfast-toast-egg-fruit-salad.png');
const DISHES = [
  { name: '白飯', confidence: 90, category: 'food', foodType: 'staple', x: 10, y: 10, w: 30, h: 30 },
  { name: '醬燒肉塊', confidence: 85, category: 'food', foodType: 'protein', x: 55, y: 50, w: 30, h: 30 }
];

async function run(group, steps){
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  const errors = [], out = {};
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());
  await page.route('**/*', async route => {
    const url = route.request().url();
    const json = body => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.includes('/api/detect')) return json({ dishes: DISHES });
    if (url.includes('/api/food-words')) return json({ text: JSON.parse(route.request().postData() || '{}').text, changed: false, fixes: [] });
    if (url.includes('/api/nutrition')) return json({ status: 'ok', match: 'exact', matchedName: '測試', source: 'tfnd', sourceLabel: 'TFND', kcal: 120, foodKcal: 120, proteinG: 5, fatG: 3, carbohydrateG: 10, sodiumMg: 100, basisKind: 'discrete', multiplier: 1, formula: 'x', explanation: '' });
    if (url.includes('/api/chat')) return json({ reply: '好的。', updates: [{ no: 1, fields: { size: 'M' } }], notes: [], newDishes: [], renameDishes: [], isClarification: false, askCountFor: null, offTopic: false });
    if (url.includes('/api/records')){ out.record = JSON.parse(route.request().postData() || '{}').record; return json({ ok: true }); }
    if (url.startsWith('https://xianghu-backend.onrender.com')) return json({ ok: true });
    return route.continue();
  });
  await page.goto(`${BASE}/?group=${group}&pid=DEVTEST`);
  await page.click('#toCameraBtn');
  await page.setInputFiles('#fileInput', PHOTO);
  await page.click('#confirmUploadBtn');
  await page.waitForSelector('#recognizeNextBtn:not([disabled])', { timeout: 15000 });
  await page.waitForTimeout(300);
  await page.click('#recognizeNextBtn');
  await page.waitForTimeout(700);
  // 第 1 題：[dishIndex, text] 依序送出
  for (const [i, text] of steps){
    await page.locator('#scenarioDishList .scenario-dish-btn').nth(i).click();
    await page.fill('#reportScenarioInput', text);
    await page.click('#reportScenarioSubmit');
    await page.waitForTimeout(700);
  }
  const chips = await page.locator('#scenarioChips .scenario-chip').allTextContents();
  await page.click('#reportScenarioNo2'); // 沒有了，下一步 / 都沒有
  if (process.env.DBG){ await page.waitForTimeout(800); await page.screenshot({ path: process.env.DBG }); console.log(await page.evaluate(() => [...document.querySelectorAll('button')].filter(b => b.offsetParent).map(b => b.id + ':' + b.textContent.trim().slice(0, 12)).join(' | '))); }
  await page.waitForTimeout(600);
  if (group === 'A'){
    // 還沒「完成」前：一頁一頁填（含補充的食物），用「下一道」找下一個
    for (let n = 0; n < 120 && !(await page.locator('#reportDoneBtn').isVisible()); n++){
      await page.waitForTimeout(400);
      if (await page.locator('#reportStepNext').isVisible()) await page.click('#reportStepNext');
      else if (await page.locator('#reportNextDishBtn').isVisible()) await page.click('#reportNextDishBtn');
    }
    if (process.env.DBG2){ await page.screenshot({ path: process.env.DBG2 }); console.log(await page.evaluate(() => [...document.querySelectorAll('button')].filter(b => b.offsetParent).map(b => b.id + ':' + b.textContent.trim().slice(0, 12)).join(' | '))); }
    await page.click('#reportDoneBtn');
    await page.waitForTimeout(600);
    await page.click('#reportScenarioNo2');
  } else {
    await page.locator('#reportPhotoSlot .det-marker').first().click();
    await page.fill('#chatInput', '一般大小');
    await page.click('#chatSendBtn');
    await page.waitForTimeout(800);
    await page.click('#chatDoneBtn');
    await page.waitForTimeout(800);
    await page.click('#reportScenarioNo2');
  }
  for (let t = 0; t < 40 && !out.record; t++) await page.waitForTimeout(250);
  await browser.close();
  if (!out.record) throw new Error(`${group}: no record`);
  if (errors.length) throw new Error(`${group}: ${errors.join(' | ')}`);
  return { record: out.record, chips };
}
const added = r => (r.scenario.added || []).map(a => `${a.name}@${a.underDish}`).sort();
const evs = (r, n) => r.events.filter(e => e.event === n);

(async () => {
  if (PRINT){
    const res = {};
    for (const g of ['A', 'B', 'C']){
      const { record: r } = await run(g, [[0, '肉鬆'], [1, '肉鬆']]);
      res[g] = { userActionCount: r.userActionCount, events: r.events.map(e => [e.event, e.actor, e.target, e.field, e.source || null].join('|')) };
    }
    console.log(JSON.stringify(res, null, 1));
    return;
  }
  let fails = 0;
  const t = async (name, fn) => { try { await fn(); console.log('ok  ', name); } catch (e){ fails++; console.log('FAIL', name, '-', e.message); } };
  for (const g of ['A', 'B', 'C']){
    // 同一道菜補兩次 → 一個
    await t(`${g}: 白飯送「肉鬆」兩次 → 只有一個`, async () => {
      const { record: r, chips } = await run(g, [[0, '肉鬆'], [0, '肉鬆']]);
      assert.deepStrictEqual(added(r), ['肉鬆@1']);
      assert.strictEqual(chips.length, 1);
      assert.strictEqual(evs(r, 'dish_added').filter(e => e.actor === 'system').length, 1);
      const skip = evs(r, 'food_duplicate_skipped');
      assert.strictEqual(skip.length, 1);
      assert.strictEqual(skip[0].detail.name, '肉鬆'); assert.strictEqual(skip[0].detail.underDish, 1);
      assert.ok(skip[0].attemptId);
      const ans = evs(r, 'scenario_answered');
      assert.strictEqual(ans.length, 4); // Q1 ×2 + 沒有了，下一步 + Q2
      assert.strictEqual(ans[1].attemptId, skip[0].attemptId); // 照樣算一次回答／一次 attempt
    });
    await t(`${g}: 不同菜下面可以有同一種食物`, async () => {
      const { record: r } = await run(g, [[0, '肉鬆'], [1, '肉鬆']]);
      assert.deepStrictEqual(added(r), ['肉鬆@1', '肉鬆@2']);
      assert.strictEqual(evs(r, 'food_duplicate_skipped').length, 0);
    });
    await t(`${g}: 白飯下已有肉鬆，再送「滷蛋加肉鬆」→ 只新增滷蛋`, async () => {
      const { record: r } = await run(g, [[0, '肉鬆'], [0, '滷蛋加肉鬆']]);
      assert.deepStrictEqual(added(r), ['滷蛋@1', '肉鬆@1'].sort());
      assert.strictEqual(evs(r, 'food_duplicate_skipped').length, 1);
      assert.strictEqual(evs(r, 'scenario_answered').length, 4);
    });
  }
  console.log(fails ? `${fails} failed` : 'all passed');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e.message); process.exit(1); });
