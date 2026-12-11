/**
 * Records the 多模態版 demo video (390×844, mocked backend — no OpenAI).
 *   node tests/multi-demo-video.js http://localhost:5600 [out.mp4]
 * Needs ffmpeg (webm → mp4). Taps are shown as a purple dot.
 */
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');

const BASE = process.argv[2] || 'http://localhost:5600';
const OUT = process.argv[3] || path.join(__dirname, '..', 'docs', 'multi-demo.mp4');
const TMP = fs.mkdtempSync(path.join(require('os').tmpdir(), 'multi-video-'));

// made-up numbers (not from any nutrition table)
const PER_UNIT = { 白飯: [280, 5, 0.6, 62], 荷包蛋: [90, 6.5, 7, 0.5], 炒青菜: [60, null, null, null], 高麗菜: [30, 1.2, 0.2, 5] };
const DETECT = [
  { name: '白飯', confidence: 92, category: 'food', foodType: 'staple', x: 20, y: 25, w: 28, h: 32 },
  { name: '荷包蛋', confidence: 88, category: 'food', foodType: 'protein', x: 58, y: 20, w: 24, h: 26, count: 1, countUnit: '個' },
  { name: '炒青菜', confidence: 81, category: 'food', foodType: 'vegetable', x: 50, y: 60, w: 30, h: 22 }
];

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2,
    recordVideo: { dir: TMP, size: { width: 390, height: 844 } } });
  await ctx.addInitScript(() => {
    addEventListener('pointerdown', e => {
      const d = document.createElement('div');
      d.style.cssText = `position:fixed;left:${e.clientX - 18}px;top:${e.clientY - 18}px;width:36px;height:36px;border-radius:50%;
        background:rgba(109,79,224,.35);border:2px solid rgba(109,79,224,.8);pointer-events:none;z-index:99999;transition:opacity .6s,transform .6s`;
      document.documentElement.appendChild(d);
      requestAnimationFrame(() => { d.style.transform = 'scale(1.6)'; d.style.opacity = '0'; });
      setTimeout(() => d.remove(), 700);
    }, true);
  });
  const page = await ctx.newPage();
  await page.route('**/*', async route => {
    const req = route.request();
    const url = req.url();
    const json = (body, delay) => setTimeout(() => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => {}), delay || 0);
    if (url.includes('/api/detect')) return json({ dishes: DETECT }, 1500);
    if (url.includes('/api/nutrition')){
      const b = JSON.parse(req.postData());
      const [kcal, p, f, c] = PER_UNIT[b.name] || [100, 1, 1, 1];
      return json({ status: 'ok', match: 'exact', matchedName: '示範項目', source: 'tfnd', kcal: b.portionGrams ? b.portionGrams * 0.5 : kcal, proteinG: p, fatG: f, carbohydrateG: c }, 300);
    }
    if (url.includes('/api/chat')){
      return json({ reply: '好的，炒青菜比較鹹，也補上高麗菜。', updates: [{ no: 3, fields: { salt: '1 茶匙' } }], notes: [],
        newDishes: [{ name: '高麗菜', category: 'food', fields: {}, note: '' }], renameDishes: [], isClarification: false, offTopic: false }, 1400);
    }
    if (url.includes('/api/multi/records')) return json({ ok: true });
    if (url.startsWith('https://xianghu-backend.onrender.com')) return json({ ok: true });
    return route.continue();
  });
  const pause = ms => page.waitForTimeout(ms);

  await page.goto(`${BASE}/index.html?study=multi&pid=DEVTEST`);
  await page.waitForSelector('#mStartBtn:visible');
  await pause(1800);
  await page.click('#mStartBtn');                                   // 開始
  await page.waitForSelector('.grid-item');
  await pause(1500);
  await page.locator('.grid-item').first().click();                 // 選照片
  await pause(1200);
  await page.click('#mUsePhotoBtn');
  await page.waitForSelector('#mScenarioCard li');
  await pause(2500);                                                // 情境卡
  await page.click('#mConfirmBtn');
  await page.waitForSelector('.dish-row');                          // AI 草稿
  await page.waitForFunction(() => !document.querySelector('.kcal.muted'));
  await pause(2500);
  await page.locator('.dish-row').first().click();                  // 白飯 → 數量面板
  await page.waitForSelector('#mAmountSheet:not([hidden])');
  await pause(1300);
  await page.click('#mPlusBtn');                                    // 1 → 1½ 份
  await pause(1500);
  await page.click('#mAmountOk');
  await page.waitForFunction(() => /1½ 份/.test(document.querySelector('.dish-row').textContent) && !document.querySelector('.kcal.muted'));
  await pause(1800);
  await page.click('#mChatInput');                                  // 聊天列
  await page.keyboard.type('很鹹，底下還有高麗菜', { delay: 180 });
  await pause(900);
  await page.click('#mSendBtn');
  await page.waitForFunction(() => document.querySelectorAll('.dish-row').length === 4 && !document.querySelector('.kcal.muted'));
  await page.evaluate(() => document.getElementById('mDraftBody').scrollTo({ top: 99999, behavior: 'smooth' }));
  await pause(2200);                                                // AI 更新
  await page.evaluate(() => document.getElementById('mDraftBody').scrollTo({ top: 0, behavior: 'smooth' }));
  await pause(1500);
  await page.click('#mDoneBtn');                                    // 完成
  const asked = await page.waitForSelector('.quick-btn', { timeout: 4000 }).then(() => true).catch(() => false);
  if (asked){                                                       // fixed-rule follow-up (荷包蛋)
    await pause(2200);
    await page.locator('.quick-btn', { hasText: '全部' }).click();
  }
  await page.waitForSelector('[data-screen="saved"]:not([hidden])');
  await pause(2500);                                                // 存檔紀錄
  await page.evaluate(() => document.querySelector('[data-screen="saved"] .scroll').scrollTo({ top: 99999, behavior: 'smooth' }));
  await pause(2500);
  await page.evaluate(() => document.querySelector('[data-screen="saved"] .scroll').scrollTo({ top: 0, behavior: 'smooth' }));
  await pause(1500);

  const video = page.video();
  await ctx.close();
  const webm = await video.path();
  await browser.close();
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', webm, '-vf', 'scale=780:-2:flags=lanczos', '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
    '-crf', '23', '-movflags', '+faststart', OUT]);
  fs.rmSync(TMP, { recursive: true, force: true });
  console.log('video:', OUT);
})().catch(e => { console.error(e); process.exit(1); });
