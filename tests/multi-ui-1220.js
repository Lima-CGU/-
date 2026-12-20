/**
 * 多模態版 12/20 介面：改菜名（相關菜名＋更多）、資料夾分頁標籤卡、編號三種狀態。
 *   node tests/multi-ui-1220.js http://localhost:5602 [outDir]   (390×844，後端全用假資料)
 */
const path = require('path');
const fs = require('fs');
const assert = require('assert');
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:5602';
const OUT = process.argv[3] || path.join(__dirname, '..', 'docs', 'multi-screenshots-1220');
fs.mkdirSync(OUT, { recursive: true });
(async () => {
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })).newPage();
  const errors = [], uploads = [], chatBodies = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.route('**/*', async route => {
    const url = route.request().url();
    const json = b => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (url.includes('/api/nutrition')) return json({ status: 'ok', match: 'exact', matchedName: '示範', source: 'tfnd', kcal: 100 });
    if (url.includes('/api/multi/records')){ uploads.push(JSON.parse(route.request().postData()).record); return json({ ok: true }); }
    if (url.includes('/api/multi/chat')){
      const b = JSON.parse(route.request().postData() || '{}');
      chatBodies.push(b);
      // 假 AI：句子沒指明菜 → 用 selected
      const ops = b.message === '只吃一半' ? [{ op: 'leftover', no: b.selected, leftover: 'half' }]
        : b.message === '無糖' ? [{ op: 'sweetness', no: b.selected, sweetness: '無糖' }] : [];
      return json({ reply: '好的。', ops, question: null, isClarification: false, offTopic: false, suggestions: [], model: 'mock' });
    }
    if (url.includes('/api/')) return json({ ok: true });
    if (url.startsWith('https://xianghu-backend.onrender.com')) return json({ ok: true });
    return route.continue();
  });
  const shot = n => page.screenshot({ path: path.join(OUT, `${n}.png`) });
  const states = sel => page.locator(sel).evaluateAll(els => els.map(e => (e.className.match(/st-(\w+)/) || [])[1]));
  await page.goto(`${BASE}/index.html?study=multi&pid=DEVTEST`);
  await page.waitForURL(/multi\.html/);
  await page.evaluate(() => localStorage.removeItem('pictameal:multi:progress'));
  await page.reload();
  await page.click('#mStartBtn');
  await page.click('#mPhotoNextBtn');                 // 練習餐 總覽
  await page.click('#mOverviewNextBtn');              // → 草稿
  await page.click('#mEditBtn');
  await page.click('.aid-big[data-aid="1"]');
  // 開始：全部空心
  let s = await states('#mOverlay .marker .num');
  assert.ok(s.length >= 5 && s.every(x => x === 'draft'), 'all hollow at start: ' + s);
  // 點 ①：實心（正在修改）
  await page.locator('#mOverlay .marker').first().click();
  s = await states('#mOverlay .marker .num');
  assert.strictEqual(s[0], 'on'); assert.ok(s.slice(1).every(x => x === 'draft'));
  await page.waitForTimeout(500);
  await shot('A1-marker-selected');
  // 改菜名：先只有相關菜名（6–8），沒有「更多」之前不是 48 個
  await page.click('[data-act="name"]');
  const before = await page.locator('#mNameChoices [data-name]').allTextContents();
  assert.ok(before.length >= 6 && before.length <= 8, 'related names: ' + before.length);
  assert.strictEqual(before[0], '炒麵'); // 目前的菜名第一個
  assert.strictEqual(await page.locator('#mNameChoices [data-more]').count(), 1);
  assert.strictEqual(await page.locator('#mNameSheet input, #mNameSheet textarea').count(), 0);
  await shot('B1-rename-before-more');
  await page.click('#mNameChoices [data-more]');
  const all = await page.locator('#mNameChoices [data-name]').allTextContents();
  assert.strictEqual(all.length, 48); assert.strictEqual(all[0], '炒麵');
  assert.strictEqual(await page.locator('#mNameChoices [data-more]').count(), 0);
  await shot('B2-rename-after-more');
  await page.click('#mNameCancel');
  // 改份量 → 選別道菜 → ① 變綠
  await page.click('[data-act="amount"]');
  await page.click('.tc-panel [data-step="1"]');
  await shot('C1-tab-amount');
  await page.locator('#mOverlay .marker').nth(1).click();
  s = await states('#mOverlay .marker .num');
  assert.deepStrictEqual(s.slice(0, 2), ['done', 'on']);
  await page.locator('#mOverlay .marker').first().click();      // 再選 ① → 實心紫
  assert.strictEqual((await states('#mOverlay .marker .num'))[0], 'on');
  await page.locator('#mOverlay .marker').first().click();      // 取消選取 → 回綠色
  assert.strictEqual((await states('#mOverlay .marker .num'))[0], 'done');
  // 回總覽也是綠色，並有「已修改／推測」
  await page.click('#mBackOverviewBtn');
  s = await states('#mOverviewOverlay .marker .num');
  assert.strictEqual(s[0], 'done'); assert.ok(s.slice(1).every(x => x === 'on'), 'overview: unchanged dishes are solid purple, never hollow');
  const lst = await states('#mOverviewList .num');
  assert.strictEqual(lst[0], 'done'); assert.ok(lst.slice(1).every(x => x === 'on'));
  assert.ok(await page.locator('#mOverviewList .fs-mod').count() >= 1);
  assert.ok(await page.locator('#mOverviewList .fs-guess').count() >= 5);
  assert.strictEqual(await page.locator('#mOverviewList .saved-dish').first().locator('.mod-tag').count(), 1);
  await shot('D1-overview-states');
  // 回草稿：清單同步（編號狀態＋「已修改」）
  await page.click('#mOverviewEditBtn');
  await page.click('.aid-tab[data-aid="2"]');
  s = await states('#mDishList .num');
  assert.strictEqual(s[0], 'done');
  assert.strictEqual(await page.locator('#mDishList .mod-tag').count(), 1);
  await shot('E1-list-aid2');
  await page.click('.aid-tab[data-aid="1"]');
  // 標籤卡：食材／烹調／其他（左邊油鹽糖）
  await page.locator('#mOverlay .marker').nth(3).click();       // 兩種食材的菜
  await page.click('.tc-tags .tag[data-tab="ing:0"]');
  await shot('F1-tab-ingredient');
  await page.click('.tc-tags .tag[data-tab="cooking"]');
  await shot('F2-tab-cooking');
  await page.click('.tc-tags .tag-other');
  await page.click('.side-tag[data-tab="extra:oil"]');
  assert.strictEqual(await page.locator('.side-tag').count(), 3);
  await shot('F3-tab-other-side');
  const w = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  assert.ok(w[0] <= w[1], 'h-scroll ' + w);
  // ---- 第四個修改：Aid 2 / Aid 3 也能選菜 ----
  await page.click('.aid-tab[data-aid="2"]');
  assert.strictEqual(await page.locator('#mTagCard').isHidden(), true);
  await page.locator('#mOverlay .marker').first().click();     // ① 炒麵
  assert.strictEqual(await page.getAttribute('#mChatInput', 'placeholder'), '說出或打出 ① 炒麵要怎麼改');
  assert.strictEqual((await states('#mOverlay .marker .num'))[0], 'on');
  await shot('G1-aid2-selected');
  await page.fill('#mChatInput', '只吃一半');
  await page.click('#mSendBtn');
  await page.waitForFunction(() => /剩一半/.test(document.querySelector('#mDishList .dish-row').textContent));
  assert.strictEqual(chatBodies[0].selected, 1);
  await shot('G2-aid2-after');
  // 再點一次取消選定
  await page.locator('#mOverlay .marker').first().click();
  assert.strictEqual(await page.getAttribute('#mChatInput', 'placeholder'), '說出或打出食物與份量，例如：白飯只吃半碗');
  // 清單也能選；切換 Aid 保留選定
  await page.locator('#mDishList .dish-row').nth(5).click();
  assert.strictEqual(await page.getAttribute('#mChatInput', 'placeholder'), '說出或打出 ⑥ 豆漿要怎麼改');
  await page.click('.aid-tab[data-aid="3"]');
  assert.strictEqual(await page.getAttribute('#mChatInput', 'placeholder'), '跟 AI 說哪裡要改'.replace('跟 AI 說哪裡要改', '說出或打出 ⑥ 豆漿要怎麼改'));
  assert.strictEqual((await states('#mOverlay .marker .num'))[5], 'on');
  await page.fill('#mChatInput', '無糖');
  await page.click('#mSendBtn');
  await page.getByRole('button', { name: '確認更新' }).click();
  await page.waitForFunction(() => /無糖/.test(document.querySelectorAll('#mDishList .dish-row')[5].textContent));
  assert.strictEqual(chatBodies[1].selected, 6);
  await shot('G3-aid3-after');
  await page.click('.aid-tab[data-aid="1"]');                  // 回點選：仍選著 ⑥，標籤卡出現（不能直接改數量）
  assert.strictEqual(await page.locator('#mTagCard').isVisible(), true);
  // 後台：改菜名有沒有按「更多」
  assert.ok(!errors.length, errors.join(' | '));
  await browser.close();
  console.log('multi ui 12/20 OK — screenshots in ' + OUT);
})().catch(e => { console.error(e.message); process.exit(1); });
