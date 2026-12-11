/**
 * 多模態版 end-to-end test (Playwright, 390×844, mocked backend — no OpenAI,
 * no Firestore). Walks the whole flow, checks the amount panel (½ steps, unit
 * switch, 克 → number keyboard), the chat correction, the fixed-rule
 * follow-ups, field sources, the saved record, and writes the screenshots.
 *
 *   node tests/multi-e2e.js http://localhost:5600 [outDir]
 */
const path = require('path');
const fs = require('fs');
const assert = require('assert');
const { chromium } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:5600';
const OUT = process.argv[3] || path.join(__dirname, '..', 'docs', 'multi-screenshots');
fs.mkdirSync(OUT, { recursive: true });

// made-up numbers (not from any nutrition table)
const PER_UNIT = { 白飯: [280, 5, 0.6, 62], 荷包蛋: [90, 6.5, 7, 0.5], 炒青菜: [60, null, null, null], 高麗菜: [30, 1.2, 0.2, 5] };
const DETECT = [
  { name: '白飯', confidence: 92, category: 'food', foodType: 'staple', x: 20, y: 25, w: 28, h: 32 },
  { name: '荷包蛋', confidence: 88, category: 'food', foodType: 'protein', x: 58, y: 20, w: 24, h: 26, count: 1, countUnit: '個' },
  { name: '炒青菜', confidence: 81, category: 'food', foodType: 'vegetable', x: 50, y: 60, w: 30, h: 22 }
];

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const uploads = [];
  const chatBodies = [];
  await page.route('**/*', async route => {
    const req = route.request();
    const url = req.url();
    const json = body => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.includes('/api/detect')) return json({ dishes: DETECT });
    if (url.includes('/api/nutrition')){
      const b = JSON.parse(req.postData());
      const [kcal, p, f, c] = PER_UNIT[b.name] || [100, 1, 1, 1];
      const k = b.portionGrams ? b.portionGrams * 0.5 : kcal;
      return json({ status: 'ok', match: 'exact', matchedName: '示範項目', source: 'tfnd', kcal: k, proteinG: p, fatG: f, carbohydrateG: c, sodiumMg: 100 });
    }
    if (url.includes('/api/chat')){
      const b = JSON.parse(req.postData());
      chatBodies.push(b);
      if (/很鹹/.test(b.message)){
        return json({ reply: '好的，炒青菜比較鹹，也補上高麗菜。', updates: [{ no: 3, fields: { salt: '1 茶匙' } }], notes: [],
          newDishes: [{ name: '高麗菜', category: 'food', fields: {}, note: '' }], renameDishes: [], isClarification: false, offTopic: false });
      }
      return json({ reply: '好的。', updates: [], notes: [], newDishes: [], renameDishes: [], isClarification: false, offTopic: false });
    }
    if (url.includes('/api/multi/records')){ uploads.push(JSON.parse(req.postData()).record); return json({ ok: true }); }
    if (url.startsWith('https://xianghu-backend.onrender.com')) return json({ ok: true });
    return route.continue();
  });
  const shot = name => page.screenshot({ path: path.join(OUT, `${name}.png`) });
  const wait = ms => page.waitForTimeout(ms);

  // entry through index.html?study=multi
  await page.goto(`${BASE}/index.html?study=multi&pid=DEVTEST`);
  await page.waitForURL(/multi\.html\?study=multi/);
  await page.waitForSelector('#mStartBtn:visible');
  await shot('01-start');
  await page.click('#mStartBtn');

  // B
  await page.waitForSelector('.grid-item');
  assert.strictEqual(await page.locator('.grid-item').count(), 4);
  assert.ok(await page.isVisible('#mDemoTag'), '示範 tag');
  assert.ok(await page.isDisabled('#mUsePhotoBtn'));
  await page.locator('.grid-item').first().click();
  await wait(150);
  await shot('02-pick-photo');
  await page.click('#mUsePhotoBtn');

  // C
  await page.waitForSelector('#mScenarioCard li');
  assert.match(await page.textContent('#mScenarioCard h3'), /情境卡・餐點 1/);
  assert.match(await page.textContent('#mScenarioCard'), /照片看不到的資訊：/);
  await wait(200);
  await shot('03-scenario-card');
  await page.click('#mConfirmBtn');

  // D draft
  await page.waitForSelector('.dish-row');
  await page.waitForFunction(() => !document.querySelector('.kcal.muted'));
  assert.strictEqual(await page.locator('.dish-row').count(), 3);
  assert.match(await page.textContent('#mChatLog'), /我看到 3 樣食物。點數字可以改數量/);
  assert.match(await page.locator('.dish-row').nth(1).textContent(), /1 個/);
  assert.match(await page.locator('.dish-row').nth(2).textContent(), /1 盤/);
  await shot('04-draft');
  // fraction words: 半糖 / 半熟 are not amounts; 半碗 / 吃了一半 / 三分之一碗 are
  const fr = await page.evaluate(() => ['飲料是半糖', '蛋是半熟的', '吃了半碗', '只吃了一半', '三分之一碗', '剩一半'].map(t => window.__multi.fractionIn(t)));
  assert.deepStrictEqual(fr.map(x => x && [Math.round(x.value * 100), x.unit]), [null, null, [50, '份'], [50, null], [33, '份'], [50, null]]);
  assert.strictEqual(await page.evaluate(() => window.__multi.matchFollowupWords('半糖的')), null);

  // amount panel: ½ steps
  await page.locator('.dish-row').nth(1).click();
  await page.waitForSelector('#mAmountSheet:not([hidden])');
  assert.strictEqual(await page.textContent('#mAmountValue'), '1 個');
  await page.click('#mPlusBtn');
  assert.strictEqual(await page.textContent('#mAmountValue'), '1½ 個');
  await shot('05-amount-panel');
  await page.click('#mMinusBtn'); await page.click('#mMinusBtn');
  assert.strictEqual(await page.textContent('#mAmountValue'), '½ 個');
  assert.ok(await page.isDisabled('#mMinusBtn'), 'min ½');
  await page.click('#mPlusBtn'); await page.click('#mPlusBtn'); await page.click('#mPlusBtn');
  assert.strictEqual(await page.textContent('#mAmountValue'), '2 個');
  await page.click('.unit-btn[data-unit="份"]');
  assert.strictEqual(await page.textContent('#mAmountValue'), '2 份', 'unit switch');
  await page.click('#mAmountCancel');
  assert.match(await page.locator('.dish-row').nth(1).textContent(), /1 個/, 'cancel keeps the value');

  // 克 → number keyboard
  await page.locator('.dish-row').nth(2).click();
  await page.click('.unit-btn[data-unit="克"]');
  assert.ok(await page.isVisible('#mGramInput'));
  assert.ok(!(await page.isVisible('#mStepper')));
  assert.strictEqual(await page.getAttribute('#mGramInput', 'inputmode'), 'numeric');
  await wait(100);
  assert.strictEqual(await page.evaluate(() => document.activeElement.id), 'mGramInput');
  await page.fill('#mGramInput', '150');
  await shot('06-amount-gram');
  await page.click('#mAmountOk');
  await page.waitForFunction(() => /150 克/.test(document.querySelectorAll('.dish-row')[2].textContent) && /75 kcal/.test(document.querySelectorAll('.dish-row')[2].textContent));

  // chat correction
  await page.fill('#mChatInput', '很鹹，底下還有高麗菜');
  await page.click('#mSendBtn');
  await page.waitForFunction(() => document.querySelectorAll('.dish-row').length === 4);
  await page.waitForFunction(() => !document.querySelector('.kcal.muted'));
  assert.strictEqual(chatBodies[0].group, 'B');
  assert.strictEqual(chatBodies[0].dishes[2].fields.portionGrams, 150);
  await shot('07-chat-correction');

  // 完成 → follow-ups: 白飯 (highest, inferred) then 荷包蛋 (2nd, inferred)
  await page.click('#mDoneBtn');
  await page.waitForSelector('.quick-btn');
  assert.ok(await page.isDisabled('#mDoneBtn'), '完成 locked during follow-ups');
  assert.match(await page.textContent('#mChatLog'), /最後確認一件事（熱量影響最大）：① 白飯 大約吃了多少？/);
  await shot('08-followup');
  await page.locator('.quick-btn', { hasText: '大約一半' }).click();
  await page.waitForFunction(() => /再確認一件事（熱量第二高）：② 荷包蛋/.test(document.getElementById('mChatLog').textContent));
  await page.fill('#mChatInput', '全部吃完');
  await page.click('#mSendBtn');
  await page.click('#mDoneBtn', { force: true, timeout: 500 }).catch(() => {});

  // H
  await page.waitForSelector('[data-screen="saved"]:not([hidden])');
  await page.waitForFunction(() => document.getElementById('mSync').textContent === '已同步雲端');
  const rec = uploads[uploads.length - 1];
  assert.strictEqual(rec.study, 'multi');
  assert.strictEqual(rec.pid, 'DEVTEST');
  assert.strictEqual(rec.photo.id, 'demo-1');
  assert.strictEqual(rec.followupCount, 2);
  await wait(500);
  assert.strictEqual(new Set(uploads.map(u => u.times.savedAt)).size, 1, 'saved once');
  assert.deepStrictEqual(rec.followups.map(f => [f.dishName, f.answer, f.method]), [['白飯', 'half', 'button'], ['荷包蛋', 'all', 'typing']]);
  const byName = n => rec.dishes.find(d => d.name === n);
  assert.strictEqual(byName('白飯').amountText, '½ 份');
  assert.strictEqual(byName('白飯').fieldSource.amount, 'user_edited');
  assert.strictEqual(byName('白飯').fieldSource.cooking, 'ai_inferred');
  assert.strictEqual(byName('荷包蛋').fieldSource.amount, 'user_confirmed');
  assert.strictEqual(byName('炒青菜').fieldSource.amount, 'user_edited');
  assert.strictEqual(byName('炒青菜').fieldSource.taste, 'user_edited');
  assert.strictEqual(byName('高麗菜').origin, 'chat');
  assert.ok(rec.corrections.some(c => c.field === 'unit' && c.from === '盤' && c.to === '克' && c.method === 'button'));
  assert.ok(rec.corrections.some(c => c.field === 'add' && c.method === 'typing'));
  assert.ok(rec.times.cardViewSec >= 0 && rec.times.totalSec >= 0);
  assert.strictEqual(rec.nutrition.kcal.value, 140 + 90 + 75 + 30);
  assert.strictEqual(rec.nutrition.proteinG.missing, 1);
  await page.locator('.saved-dish').nth(1).locator('.field-row[data-field="cooking"]').click();
  await page.locator('#mEditChoices .unit-btn', { hasText: '煎' }).click();
  await page.click('#mEditOk');
  await page.waitForFunction(() => document.querySelectorAll('.saved-dish')[1].querySelector('[data-field="cooking"] .src-edit'));
  for (let i = 0; i < 20 && !(uploads[uploads.length - 1].times.lastEditedAt); i++) await wait(150);
  const rec2 = uploads[uploads.length - 1];
  assert.strictEqual(rec2.id, rec.id, 'same record re-uploaded');
  assert.ok(rec2.corrections.some(c => c.phase === 'saved' && c.field === 'cooking' && c.to === '煎'));
  assert.ok(await page.locator('.src-ai').count() > 1 && await page.locator('.src-ok').count() > 0 && await page.locator('.src-edit').count() > 0);
  await shot('09-saved-record');

  await page.click('#mSummaryBtn');
  await page.waitForSelector('.sum-grid');
  assert.match(await page.textContent('.sum-grid'), /1 樣沒有資料/);
  await shot('10-summary');

  // no horizontal scroll on any screen
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

  // 11: admin page (mocked admin API, fed with this run's record)
  const mr = require('../backend/multi-records');
  mr.validateRecord(rec2);
  const csv = mr.toCorrectionsCsv([rec2]);
  assert.ok(csv.split('\r\n').length > rec2.corrections.length, 'one CSV row per correction');
  assert.ok(mr.toDishCsv([rec2]).includes('user_edited'));
  const admin = await browser.newPage({ viewport: { width: 1100, height: 900 }, deviceScaleFactor: 2 });
  admin.on('pageerror', e => errors.push('admin pageerror: ' + e.message));
  await admin.route('**/*', route => {
    const url = route.request().url();
    const json = body => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.includes('/api/admin/check')) return json({ ok: true });
    if (url.includes('/api/admin/multi/records/')) return json({ record: rec2 });
    if (url.includes('/api/admin/multi/records')) return json({ count: 1, records: [{ ...mr.summarize(rec2), pid: 'P001' }] });
    return route.continue();
  });
  await admin.goto(`${BASE}/admin-multi.html`);
  await admin.fill('#tokenInput', 'mock-token-for-test-only');
  await admin.click('#loginForm button[type=submit]');
  await admin.waitForSelector('.mm-row');
  await admin.click('.mm-row');
  await admin.waitForSelector('#detail h3');
  assert.match(await admin.textContent('#detail'), /單位 unit/);
  await admin.screenshot({ path: path.join(OUT, '11-admin-log.png'), fullPage: true });
  await browser.close();
  if (errors.length) throw new Error(errors.join('\n'));
  console.log('multi e2e: all checks passed;', uploads.length, 'uploads; screenshots in', OUT);
})().catch(e => { console.error(e); process.exit(1); });
