/**
 * 多模態版 end-to-end test (12/17 flow; Playwright, 390×844, mocked backend —
 * no OpenAI, no Firestore). Walks 練習餐 → 第 1 餐 → 第 2 餐 → 結束, checks the
 * fixed draft, Aid 1 tag card (leftover, amount, cannot add food), Aid 2 / 3
 * (hidden food, cooking, taste level without numbers), the uploaded records,
 * and writes the screenshots.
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

// made-up per-unit numbers (not from any nutrition table)
const PER_UNIT = { 白飯: 200, 炸雞腿: 300, 滷蛋: 70 };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  const uploads = [];
  let multiDeployed = true;
  const chatBodies = [];
  await page.route('**/*', async route => {
    const req = route.request();
    const url = req.url();
    const json = body => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.includes('/api/detect')) throw new Error('the multi version must not call /api/detect');
    if (url.includes('/api/nutrition')){
      const b = JSON.parse(req.postData());
      return json({ status: 'ok', match: 'exact', matchedName: '示範項目', source: 'tfnd', kcal: PER_UNIT[b.name] || 100 });
    }
    if (url.includes('/api/multi/chat')){
      const b = JSON.parse(req.postData());
      chatBodies.push({ url, ...b });
      if (!multiDeployed) return route.fulfill({ status: 404, contentType: 'text/html', body: 'Cannot POST' });
      if (/滷蛋/.test(b.message)){
        return json({ reply: '好的。', ops: [{ op: 'addDish', no: null, name: '滷蛋', category: 'food', amount: 1, unit: '顆', cooking: null }],
          question: null, isClarification: false, offTopic: false, suggestions: ['滷蛋吃完了', '還有別的', '沒有了'], model: 'mock-model' });
      }
      if (/高麗菜是炒的/.test(b.message)){
        return json({ reply: '好的，高麗菜培根黑木耳是炒的，口味偏鹹，要這樣更新嗎？', ops: [{ op: 'cooking', no: 5, cooking: '炒' }, { op: 'level', no: 5, field: 'salt', level: '偏鹹' }],
          question: null, isClarification: false, offTopic: false, suggestions: ['比較油', '剩一些', '沒有了'], model: 'mock-model' });
      }
      return json({ reply: '好的。', ops: [], question: null, isClarification: false, offTopic: false, suggestions: [], model: 'mock-model' });
    }
    if (url.includes('/api/chat')){
      const b = JSON.parse(req.postData());
      chatBodies.push({ url, ...b });
      // legacy answer, with a salt NUMBER the page must not use
      return json({ reply: '好的，饅頭比較鹹。', updates: [{ no: 1, fields: { salt: '1 茶匙' } }], notes: [], newDishes: [{ name: '香腸', category: 'food', fields: {} }],
        renameDishes: [], isClarification: false, offTopic: false, suggestions: ['吃了2個', '比較鹹'] });
    }
    if (url.includes('/api/multi/records')){ uploads.push(JSON.parse(req.postData()).record); return json({ ok: true }); }
    if (url.startsWith('https://xianghu-backend.onrender.com')) return json({ ok: true });
    return route.continue();
  });
  const shot = name => page.screenshot({ path: path.join(OUT, `${name}.png`) });
  const wait = ms => page.waitForTimeout(ms);
  const noHScroll = async where => {
    const w = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    assert.ok(w[0] <= w[1], `horizontal scroll on ${where}: ${w}`);
  };

  await page.goto(`${BASE}/index.html?study=multi&pid=DEVTEST`);
  await page.waitForURL(/multi\.html\?study=multi/);
  await page.evaluate(() => localStorage.removeItem('pictameal:multi:progress'));
  await page.reload();
  await page.waitForSelector('#mStartBtn:visible');
  await shot('01-start');
  await page.click('#mStartBtn');

  // 練習餐: B → 總覽 → 下一步 (D) → 回到總覽 → 完成
  await page.waitForSelector('[data-screen="photo"]:not([hidden])');
  assert.strictEqual(await page.textContent('#mPhotoTitle'), '練習餐');
  assert.match(await page.getAttribute('#mMealPhoto', 'src'), /meal3\.jpg/);
  await shot('02-photo-practice');
  await page.click('#mPhotoNextBtn');
  await page.waitForSelector('[data-screen="overview"]:not([hidden])');
  assert.strictEqual(await page.locator('#mOverviewList .saved-dish').count(), 6);
  assert.strictEqual(await page.locator('#mOverviewOverlay .marker').count(), 6);
  assert.match(await page.getAttribute('#mOverviewImg', 'src'), /meal3\.jpg/);
  await shot('02b-overview-practice');
  assert.strictEqual(await page.textContent('#mOverviewNextBtn'), '下一步');
  await page.click('#mOverviewNextBtn');
  await page.waitForSelector('[data-screen="draft"]:not([hidden])');
  await page.click('#mBackOverviewBtn');
  assert.ok(await page.locator('#mOverviewOverlay .marker').count() >= 1);
  assert.strictEqual(await page.textContent('#mOverviewNextBtn'), '完成');
  await page.click('#mOverviewNextBtn');

  // 第 1 餐
  await page.waitForSelector('[data-screen="photo"]:not([hidden])');
  assert.strictEqual(await page.textContent('#mPhotoTitle'), '第 1 餐');
  assert.match(await page.getAttribute('#mMealPhoto', 'src'), /meal1\.jpg/);
  await page.click('#mPhotoNextBtn');
  await page.waitForFunction(() => !document.querySelector('#mOverviewList .kcal.muted'));
  const ov = await page.textContent('#mOverviewList');
  assert.match(ov, /白飯/); assert.match(ov, /1½ 碗/); assert.match(ov, /炸雞腿/); assert.ok(!/滷蛋/.test(ov));
  await shot('03-overview');
  await noHScroll('overview');
  await page.click('#mOverviewNextBtn');
  await page.waitForSelector('#mEditBtn:visible');
  assert.strictEqual(await page.textContent('#mEditBtn'), '修改');
  await shot('04-draft');
  await page.click('#mEditBtn');
  await page.waitForSelector('#mAidPick:not([hidden])');
  assert.strictEqual(await page.locator('.aid-big').count(), 3);
  await shot('05-aid-pick');

  // Aid 1: 白飯 → 剩一半, 份量 1 碗
  await page.click('.aid-big[data-aid="1"]');
  await page.waitForSelector('#mAidSwitch:not([hidden])');
  await page.click('.marker[aria-label="1 白飯"]');
  await page.waitForSelector('#mTagCard:not([hidden]) .tc-name');
  assert.match(await page.textContent('.tc-name'), /白飯/);
  await page.click('.left-btn[data-left="half"]');
  await page.click('[data-act="amount"]');
  assert.strictEqual(await page.textContent('.tc-panel .amount'), '1½');
  await page.click('.tc-panel [data-step="-1"]');
  assert.strictEqual(await page.textContent('.tc-panel .amount'), '1');
  await page.waitForFunction(() => !document.querySelector('.kcal.muted'));
  await shot('06-aid1-tagcard');
  // 其他 → 油鹽糖 on the left
  await page.click('.tag-other');
  assert.strictEqual(await page.locator('.side-tag').count(), 3);
  await page.click('.side-tag[data-tab="extra:salt"]');
  await page.waitForSelector('.tc-panel .stepper');
  await shot('07-aid1-other');
  await noHScroll('aid1');
  // Aid 1 has no way to add a food or an ingredient
  assert.strictEqual(await page.locator('#mTagCard :text-matches("新增|加入|＋ ?食材")').count(), 0);
  assert.strictEqual(await page.locator('[data-screen="draft"] input, #mTagCard textarea').count(), 0);
  // 炒豆腐四季豆 (2 ingredients) — tags in order: 食材…, 烹調, 其他
  await page.click('.marker[aria-label="4 炒豆腐四季豆"]');
  const tags = await page.locator('.tc-tags .tag').allTextContents();
  assert.deepStrictEqual(tags.map(t => t.replace(/：.*/, '')), ['豆腐', '四季豆', '烹調', '其他']);
  // rename from the list
  await page.click('[data-act="name"]');
  await page.waitForSelector('#mNameSheet:not([hidden])');
  await page.click('#mNameCancel');
  // the rename list comes from multi-config.json nameChoices (a flat list)
  // beverage 綠茶: 甜度 tag (無糖／微糖／半糖／全糖), no 烹調; kcal shown on the card
  await page.click('.marker[aria-label="6 綠茶"]');
  const drinkTags = (await page.locator('.tc-tags .tag').allTextContents()).map(t => t.replace(/：.*/, ''));
  assert.ok(drinkTags.includes('甜度') && !drinkTags.includes('烹調'), 'drink tags ' + drinkTags);
  await page.click('.tag[data-tab="sweet"]');
  assert.deepStrictEqual(await page.locator('[data-sweet]').allTextContents(), ['無糖', '微糖', '半糖', '全糖']);
  await page.click('[data-sweet="半糖"]');
  await shot('07b-aid1-drink');
  assert.strictEqual(await page.evaluate(() => window.__multi.dishes.find(d => d.no === 6).sweetness), '半糖');

  // Aid 2: hidden food
  await page.click('.aid-tab[data-aid="2"]');
  await page.waitForSelector('#mChatFoot:not([hidden])');
  await page.fill('#mChatInput', '白飯下面有一顆滷蛋');
  await page.click('#mSendBtn');
  await page.waitForFunction(() => window.__multi.dishes.some(d => d.name === '滷蛋'));
  const egg = await page.evaluate(() => window.__multi.dishes.find(d => d.name === '滷蛋'));
  assert.strictEqual(egg.amount, 1); assert.strictEqual(egg.unit, '顆');
  assert.match(await page.textContent('#mChatLog'), /已填入：/);
  assert.ok(chatBodies.some(b => b.url.includes('/api/multi/chat') && b.aid === 2));
  // said again: no second 滷蛋
  await page.fill('#mChatInput', '白飯下面有一顆滷蛋');
  await page.click('#mSendBtn');
  await page.waitForFunction(() => document.querySelectorAll('#mChatLog .msg-ai').length >= 2 && !document.querySelector('#mChatLog .is-waiting'));
  assert.strictEqual(await page.evaluate(() => window.__multi.dishes.filter(d => d.name === '滷蛋').length), 1);
  await shot('08-aid2');

  // Aid 3: cooking + taste level (no number)
  await page.click('.aid-tab[data-aid="3"]');
  await page.fill('#mChatInput', '高麗菜是炒的，很鹹');
  await page.click('#mSendBtn');
  await page.waitForSelector('.confirm-box [data-ok="1"]');
  assert.strictEqual(await page.evaluate(() => window.__multi.dishes[4].cooking), '煮', 'Aid 3 waits for the confirmation');
  await page.click('.confirm-box [data-ok="1"]');
  await page.waitForFunction(() => window.__multi.dishes[4].cooking === '炒');
  const cab = await page.evaluate(() => window.__multi.dishes[4]);
  assert.strictEqual(cab.extras.salt.level, '偏鹹');
  assert.strictEqual(cab.extras.salt.amount, null, 'no salt number guessed');
  assert.strictEqual(await page.locator('#mSuggest .quick-btn').count(), 3);
  await shot('09-aid3');
  await noHScroll('aid3');

  await page.click('#mBackOverviewBtn');
  await page.waitForFunction(() => !document.querySelector('#mOverviewList .kcal.muted'));
  assert.match(await page.textContent('#mOverviewList'), /滷蛋/);
  assert.match(await page.textContent('#mOverviewList'), /偏鹹/);
  await shot('10-overview-after');
  await page.click('#mOverviewNextBtn');

  // 第 2 餐: 直接完成
  await page.waitForSelector('[data-screen="photo"]:not([hidden])');
  assert.strictEqual(await page.textContent('#mPhotoTitle'), '第 2 餐');
  await page.click('#mPhotoNextBtn');
  await page.click('#mOverviewNextBtn');
  // backend not deployed yet → the old /api/chat; still no salt number, 香腸 inside 饅頭 = an ingredient
  multiDeployed = false;
  await page.click('#mEditBtn');
  await page.click('.aid-big[data-aid="2"]');
  await page.fill('#mChatInput', '饅頭裡面包香腸，很鹹');
  await page.click('#mSendBtn');
  await page.waitForFunction(() => window.__multi.dishes[0].ingredients.length === 2);
  const bun = await page.evaluate(() => window.__multi.dishes[0]);
  assert.deepStrictEqual(bun.ingredients.map(i => i.name), ['饅頭', '香腸']);
  assert.strictEqual(bun.extras.salt.level, '偏鹹'); assert.strictEqual(bun.extras.salt.amount, null);
  assert.strictEqual(await page.evaluate(() => window.__multi.dishes.length), 6, 'no separate 香腸 dish');
  assert.ok(!(await page.textContent('#mSuggest')).includes('2'), 'no number suggestions');
  await page.click('#mBackOverviewBtn');
  await page.click('#mOverviewNextBtn');
  await page.waitForSelector('[data-screen="end"]:not([hidden])');
  assert.match(await page.textContent('[data-screen="end"]'), /已完成，謝謝您/);
  await wait(300);
  await shot('11-end');

  // records
  assert.strictEqual(uploads.length, 3);
  assert.deepStrictEqual(uploads.map(r => r.mealKind), ['practice', 'A', 'B']);
  assert.ok(uploads.every(r => r.pid === 'DEVTEST' && r.sessionId === uploads[0].sessionId && r.draftVersion));
  const A = uploads[1];
  const c = A.corrections;
  const find = (field, aid) => c.find(x => x.field === field && x.aid === aid);
  assert.ok(find('leftover', 1) && find('leftover', 1).to === '剩一半');
  assert.strictEqual(find('amount', 1).from, '1½ 碗'); assert.strictEqual(find('amount', 1).to, '1 碗');
  assert.ok(find('dish-add', 2) && find('dish-add', 2).to.startsWith('滷蛋'));
  assert.ok(find('cooking', 3) && find('cooking', 3).to === '炒');
  assert.ok(find('salt', 3) && find('salt', 3).to === '偏鹹');
  assert.ok(find('salt', 3).biasType === '口味');
  assert.ok(find('sweetness', 1) && find('sweetness', 1).to === '半糖' && find('sweetness', 1).biasType === '額外添加');
  assert.strictEqual(A.dishes.find(d => d.no === 6).sweetness, '半糖');
  assert.ok(A.aidSwitchCount >= 2);
  assert.deepStrictEqual(A.aidsUsed, [1, 2, 3]);
  assert.strictEqual(uploads[0].corrections.length, 0);
  assert.ok(c.every(x => x.biasType !== undefined && 'infoType' in x), 'categories on every row');
  assert.strictEqual(find('dish-add', 2).infoType, '隱藏食物');
  assert.strictEqual(find('salt', 3).biasType, '口味');
  assert.ok(find('cooking', 3).confirmed);
  assert.strictEqual(A.aiModelSeen, 'mock-model');
  assert.ok(uploads[2].corrections.some(x => x.field === 'ingredient-add' && x.hidden && x.infoType === '隱藏食物'));
  // Aid 1 has no way to add a food: 改菜名 list holds names only, and the tag card has no text field
  // reload after the end: stays on the end screen (no second round with the same pid)
  await page.reload();
  await page.click('#mStartBtn');
  await page.waitForSelector('[data-screen="end"]:not([hidden])');
  // ---------- admin: the uploads go through the real multi-records.js (fake in-memory Firestore) ----------
  const mr = require('../backend/multi-records');
  const store = new Map();
  const fakeDb = {
    collection: () => {
      const q = { filters: [], where(f, op, v){ this.filters.push([f, v]); return this; },
        async get(){ return { docs: [...store.values()].filter(d => this.filters.every(([f, v]) => d[f] === v)).map(d => ({ data: () => d })) }; },
        doc: id => ({ id, async get(){ return { exists: store.has(id), data: () => store.get(id) }; } }) };
      return q;
    },
    runTransaction: async fn => fn({ get: async ref => ({ exists: store.has(ref.id), data: () => store.get(ref.id) }), set: (ref, v) => store.set(ref.id, v) })
  };
  for (const r of uploads) await mr.saveRecord(fakeDb, { record: JSON.parse(JSON.stringify(r)) }, { aiModel: 'gpt-test-model' });
  // a participant's record next to the test ones
  const real = JSON.parse(JSON.stringify(uploads[1])); real.id = 'mm-real-0001'; real.pid = 'P001';
  await mr.saveRecord(fakeDb, { record: real }, { aiModel: 'gpt-test-model' });
  const all = await mr.loadRecords(fakeDb, {});
  assert.strictEqual(all.length, 4);
  assert.deepStrictEqual((await mr.loadRecords(fakeDb, { hideTest: true, hidePractice: true })).map(r => r.pid), ['P001'], 'TEST / DEVTEST and 練習 hidden');
  assert.ok(all.every(r => r.aiModel === 'gpt-test-model'));
  const dishCsv = mr.toDishCsv(all), corrCsv = mr.toCorrectionsCsv(all);
  const head = csv => csv.replace(/^\ufeff/, '').split('\r\n')[0].split(',');
  for (const col of ['pid', 'mealKind', 'draftName', 'finalName', 'aidsUsed', 'firstEditAt', 'lastEditAt', 'overtime9', 'finalSweetness', 'aiModel', 'appVersion']) assert.ok(head(dishCsv).includes(col), 'dish csv ' + col);
  for (const col of ['pid', 'mealKind', 'dishName', 'field', 'from', 'to', 'aid', 'infoType', 'biasType', 'at', 'aiModel', 'appVersion']) assert.ok(head(corrCsv).includes(col), 'corr csv ' + col);
  assert.match(corrCsv, /隱藏食物/); assert.match(dishCsv, /練習/);
  const admin = await browser.newPage({ viewport: { width: 1200, height: 1000 }, deviceScaleFactor: 1 });
  admin.on('pageerror', e => errors.push('admin pageerror: ' + e.message));
  await admin.route('**/*', async route => {
    const url = new URL(route.request().url());
    const json = body => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/api/admin/check') return json({ ok: true });
    const f = { pid: url.searchParams.get('pid'), hideTest: url.searchParams.get('hideTest') === '1', hidePractice: url.searchParams.get('hidePractice') === '1' };
    if (url.pathname.startsWith('/api/admin/multi/records/')) return json({ record: store.get(decodeURIComponent(url.pathname.split('/').pop())) });
    if (url.pathname === '/api/admin/multi/records'){ const list = await mr.loadRecords(fakeDb, f); return json({ count: list.length, records: list.map(mr.summarize) }); }
    if (url.pathname === '/api/admin/multi/export') return route.fulfill({ status: 200, contentType: 'text/csv', body: mr.toCorrectionsCsv(await mr.loadRecords(fakeDb, f)) });
    return route.continue();
  });
  await admin.goto(`${BASE}/admin-multi.html`);
  await admin.fill('#tokenInput', 'mock-token-for-test-only');
  await admin.click('#loginForm button[type=submit]');
  await admin.waitForSelector('.mm-row');
  assert.strictEqual(await admin.locator('.mm-row').count(), 1, 'only P001 by default');
  await admin.uncheck('#fHideTest');
  await admin.waitForFunction(() => document.querySelectorAll('.mm-row').length === 3);
  await admin.uncheck('#fHidePractice');
  await admin.waitForFunction(() => document.querySelectorAll('.mm-row').length === 4);
  // the list row and its 修正紀錄表 show the same pid
  for (let i = 0; i < 4; i++){
    const rowPid = await admin.locator('.mm-row').nth(i).locator('td').nth(1).textContent();
    await admin.locator('.mm-row').nth(i).click();
    await admin.waitForFunction(p => document.querySelector('#detail .mm-meta') && document.querySelector('#detail .mm-meta').textContent.includes('受試者 ' + p), rowPid);
  }
  await admin.locator('.mm-row').filter({ hasText: 'DEVTEST' }).nth(1).click();
  await admin.waitForSelector('#detail h3');
  const det = await admin.textContent('#detail');
  assert.match(det, /gpt-test-model/); assert.match(det, /隱藏食物/); assert.match(det, /對話/); assert.match(det, /點選/);
  await admin.screenshot({ path: path.join(OUT, '12-admin.png'), fullPage: true });

  // the 404 of /api/multi/chat in the fallback step is expected (browser log only)
  assert.deepStrictEqual(errors.filter(e => !/status of 404/.test(e)), []);
  console.log(`multi e2e OK — ${uploads.length} meals, ${c.length} corrections in meal A, screenshots in ${OUT}`);
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
