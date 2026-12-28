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
  page.setDefaultTimeout(8000);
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

  // (12/24) state-driven: the scenario questions now come before the dishes / the chat,
  // so each round does the one thing the screen is asking for
  const vis = sel => page.locator(sel).first().isVisible();
  const enabled = async sel => (await vis(sel)) && page.locator(sel).first().isEnabled();
  let marker = 0, said = false;
  for (let i = 0; i < 60 && !out.record; i++){
    await page.waitForTimeout(450);     // past the double-tap guards
    if (await vis('#reportScenarioNo2')) await page.click('#reportScenarioNo2');
    else if (group === 'A'){
      if (await vis('#reportStepNext')) await page.click('#reportStepNext');
      else if (marker < DISHES.length) await page.locator('#reportPhotoSlot .det-marker').nth(marker++).click();
      else if (await enabled('#reportDoneBtn')) await page.click('#reportDoneBtn');
    } else {
      if (await vis('#chatScenarioNextBtn')) await page.click('#chatScenarioNextBtn');
      else if (!said){
        said = true;
        await page.locator('#reportPhotoSlot .det-marker').first().click();
        await page.fill('#chatInput', '一般大小');
        await page.click('#chatSendBtn');
      } else if (await enabled('#chatDoneBtn')) await page.click('#chatDoneBtn');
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
  const groups = ['A', 'B', 'C'];
  const runs = await Promise.all(groups.map(run));
  const result = Object.fromEntries(groups.map((g, i) => [g, runs[i]]));
  console.log(JSON.stringify(result, null, 1));
})().catch(e => { console.error(e.message); process.exit(1); });
