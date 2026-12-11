/**
 * Regression test for the three-group study (A / B / C).
 * Runs each group's normal flow in Chromium against a mocked backend
 * (no OpenAI, no Firestore), captures the record the app uploads, and
 * prints a fingerprint: userActionCount + the event sequence
 * (event / actor / target / field / source). The timing values are left out.
 *
 *   node tests/regression-abc.js http://localhost:5600 > after.json
 *   (run the same on the old version and compare the two files:
 *    node tests/regression-abc.js --compare before.json after.json)
 */
const fs = require('fs');
const path = require('path');

if (process.argv[2] === '--compare'){
  const a = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
  const b = JSON.parse(fs.readFileSync(process.argv[4], 'utf8'));
  let ok = true;
  for (const g of ['A', 'B', 'C']){
    const same = JSON.stringify(a[g]) === JSON.stringify(b[g]);
    console.log(`${g}: userActionCount ${a[g].userActionCount} → ${b[g].userActionCount}, events ${a[g].events.length} → ${b[g].events.length}: ${same ? 'IDENTICAL' : 'DIFFERENT'}`);
    if (!same) ok = false;
  }
  process.exit(ok ? 0 : 1);
}

const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://localhost:5600';
const PHOTO = path.join(__dirname, '..', 'sample-meals', '01-breakfast-toast-egg-fruit-salad.png');

const DISHES = [
  { name: '荷包蛋', confidence: 90, category: 'food', foodType: 'protein', x: 10, y: 10, w: 30, h: 30 },
  { name: '炒青菜', confidence: 85, category: 'food', foodType: 'vegetable', x: 55, y: 50, w: 30, h: 30 }
];

async function mock(page, out){
  await page.route('**/*', async route => {
    const url = route.request().url();
    const json = body => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.includes('/api/detect')) return json({ dishes: DISHES });
    if (url.includes('/api/nutrition')) {
      return json({ status: 'ok', match: 'exact', matchedName: '測試食物', source: 'tfnd', sourceLabel: 'TFND',
        kcal: 120, foodKcal: 120, proteinG: 5, fatG: 3, carbohydrateG: 10, sodiumMg: 100, basisKind: 'discrete', multiplier: 1,
        formula: '測試食物 1 份 120 kcal', explanation: '' });
    }
    if (url.includes('/api/chat')) {
      const req = JSON.parse(route.request().postData() || '{}');
      return json({ reply: '好的,荷包蛋一般大小。', updates: [{ no: 1, fields: { size: 'M' } }], notes: [], newDishes: [], renameDishes: [],
        isClarification: false, askCountFor: null, offTopic: false, ...(req.group === 'C' ? { suggestions: ['比較鹹', '吃了一半'] } : {}) });
    }
    if (url.includes('/api/records')) {
      const req = JSON.parse(route.request().postData() || '{}');
      out.record = req.record;
      return json({ ok: true });
    }
    if (url.startsWith('https://xianghu-backend.onrender.com')) return json({ ok: true });
    return route.continue();
  });
}

async function run(group){
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());
  const out = {};
  await mock(page, out);
  await page.goto(`${BASE}/?group=${group}&pid=DEVTEST`);
  await page.click('#toCameraBtn');
  await page.setInputFiles('#fileInput', PHOTO);
  await page.click('#confirmUploadBtn');
  await page.waitForSelector('#recognizeNextBtn:not([disabled])', { timeout: 15000 });
  await page.waitForTimeout(300);
  await page.click('#recognizeNextBtn');
  await page.waitForTimeout(500);

  if (group === 'A'){
    for (let i = 0; i < DISHES.length; i++){
      await page.locator('#reportPhotoSlot .det-marker').nth(i).click();
      for (let s = 0; s < 10; s++){
        await page.waitForTimeout(450);
        const label = await page.textContent('#reportStepNext');
        await page.click('#reportStepNext');
        if (/完成/.test(label)) break;
      }
      await page.waitForTimeout(450);
    }
    await page.click('#reportDoneBtn');
    for (let q = 0; q < 3; q++){
      await page.waitForTimeout(600);
      await page.click('#reportScenarioNo2');
    }
  } else {
    await page.locator('#reportPhotoSlot .det-marker').first().click();
    await page.fill('#chatInput', '一般大小');
    await page.click('#chatSendBtn');
    await page.waitForTimeout(800);
    await page.click('#chatDoneBtn');
    for (let q = 0; q < 3; q++){
      await page.waitForTimeout(800);
      await page.click('#chatScenarioNextBtn');
    }
  }
  for (let t = 0; t < 40 && !out.record; t++) await page.waitForTimeout(250);
  await browser.close();
  if (!out.record) throw new Error(`group ${group}: no record uploaded`);
  if (errors.length) throw new Error(`group ${group}: page errors: ${errors.join(' | ')}`);
  const r = out.record;
  return {
    group: r.group,
    userActionCount: r.userActionCount,
    dishCount: (r.dishes || []).length,
    events: (r.events || []).map(e => [e.event, e.actor, e.target, e.field, e.source || null].join('|'))
  };
}

(async () => {
  const result = {};
  for (const g of ['A', 'B', 'C']) result[g] = await run(g);
  console.log(JSON.stringify(result, null, 1));
})().catch(e => { console.error(e.message); process.exit(1); });
