/**
 * 多模態版 12/24 UI tests (Playwright, mocked backend, made-up foods only: 甲乙飯, 戊湯 …).
 * /api/multi/chat runs the REAL multi-chat.js rules on a canned model reply; foods / kcal run the real multi-foods.js.
 * Scenarios run at the same time, each in its own browser context, alternating 390×844 and 390×700.
 *   node tests/multi-1224.js http://localhost:5600 [outDir]
 */
const path = require('path');
const fs = require('fs');
const assert = require('assert');
const { chromium } = require('playwright');
const multiChat = require('../backend/multi-chat');
const multiFoods = require('../backend/multi-foods');
const records = require('../backend/multi-records');

multiFoods._setFoods([
  { id: 'f1', name: '甲乙飯', category: '測試類', unit: '碗', kcal: 200, refWeightG: 200 },
  { id: 'f2', name: '戊湯', category: '測試類', unit: '碗', kcal: 80, refWeightG: 200 },
  { id: 'f3', name: '己糕', category: '測試類', unit: '公克(g)', kcal: 150, refWeightG: 100 },
  { id: 'f4', name: '庚大辛糕', category: '測試類', unit: '公克(g)', kcal: 120, refWeightG: 100 }
]);
const BASE = process.argv[2] || 'http://localhost:5600';
const OUT = process.argv[3] || path.join(__dirname, '..', 'docs', 'multi-screenshots-1224');
fs.mkdirSync(OUT, { recursive: true });

const DRAFT = { 1: ['甲乙飯', [['甲乙飯', 1, '碗']]], 2: ['丙丁羹', [['丙丁', 80, '克'], ['子丑', 40, '克']]], 3: ['壬菜', [['壬菜', 60, '克']]],
  4: ['癸麵', [['癸麵', 1, '碗']]], 5: ['寅卵', [['寅卵', 1, '顆']]], 6: ['卯片', [['卯片', 2, '片']]] };
const op = (o, reply = '好的。') => ({ reply, ops: [].concat(o), suggestions: [] });
function modelReply(msg){
  const no = /⑦|第7道/.test(msg) ? 7 : null;
  if (/加戊湯和己糕/.test(msg)) return op([{ op: 'addDish', name: '戊湯', category: 'food' }, { op: 'addDish', name: '己糕', category: 'food' }]);
  if (/刪掉剛剛加的戊湯/.test(msg)) return op({ op: 'removeDish', no: 7 }, '好的，已刪除戊湯。');
  if (/刪掉甲乙飯/.test(msg)) return op({ op: 'removeDish', no: 1 }, '好的，已刪除甲乙飯。');
  if (/加午未糕塊?100克/.test(msg)) return op({ op: 'addDish', name: /糕塊/.test(msg) ? '午未糕塊' : '午未糕', category: 'food', amount: 100, unit: '克' });
  if (/再加戊湯/.test(msg)) return op({ op: 'addDish', name: '戊湯', category: 'food' });
  if (/加戊湯/.test(msg)) return op({ op: 'addDish', name: '戊湯', category: 'food', amount: 1, unit: '碗' });
  if (/剩一點/.test(msg)) return op({ op: 'leftover', no: 1, leftover: 'lots' });          // the model has it backwards: the user's words win
  if (/只吃一點/.test(msg)) return op({ op: 'leftover', no: 1, leftover: 'some' });
  if (/⑧只喝一半/.test(msg)) return op({ op: 'leftover', no: 8, leftover: 'half' });
  if (/沒有全部吃完/.test(msg)) return op({ op: 'leftover', no: 1, leftover: 'none' });
  if (/吃了一半|剩一半/.test(msg)) return { reply: '好的，甲乙飯剩一半。', ops: [{ op: 'leftover', no: 1, leftover: 'half' }], suggestions: ['剩一些', '沒有了'] };
  return op([], '沒有聽懂。');
}

// 相似食材 (g): the real multi-similar.js with a mocked AI, by the typed name
const makeSimilar = () => require('../backend/multi-similar').create({ search: multiFoods.search, timeoutMs: 2500,
  askText: async () => ({ terms: ['庚辛', '戊湯'] }),
  askPhoto: async (img, p) => (/午未糕/.test(p) ? { id: 'f4' } : /申酉餅/.test(p) ? { id: null } : /戌亥羹/.test(p) ? { id: 'f1' } : new Promise(() => {})) });

async function open(browser, name, { height = 844, aid, kcalDelay = 0, extra } = {}){
  const ctx = await browser.newContext({ viewport: { width: 390, height }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  const errors = [], uploads = [], chat = [], similarBodies = [];
  const state = { kcalDelay }, similar = makeSimilar();      // own cache: the same lookup of a parallel scenario must not answer this one
  page.on('pageerror', e => errors.push(`${name} pageerror: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error' && !(extra && extra.allow && extra.allow.test(m.text()))) errors.push(`${name} console: ${m.text()}`); });
  // a fake Web Speech: window.__say(text) ends the listening
  await page.addInitScript(() => {
    window.SpeechRecognition = window.webkitSpeechRecognition = class {
      start(){ window.__rec = this; } stop(){ this.onend && this.onend(); } abort(){ this.onend && this.onend(); }
    };
    window.__say = t => { const r = window.__rec; if (t && r.onresult) r.onresult({ results: [[{ transcript: t }]] }); r.onend && r.onend(); };
  });
  await page.route('**/*', async route => {
    const req = route.request(); const url = req.url();
    const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => {});
    if (!url.startsWith('https://xianghu-backend.onrender.com')) return route.continue();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
    const u = new URL(url); const body = () => JSON.parse(req.postData());
    if (extra && extra.route){ const r = await extra.route(u.pathname, req.method() === 'POST' ? body() : null, json); if (r) return; }
    if (u.pathname === '/api/multi/detect') return json({ model: 'mock', latencyMs: 1, raw: '{}', dishes: body().positions.map(p => ({ no: p.no, name: DRAFT[p.no][0], category: 'food', foodType: 'other', cooking: '蒸',
      ingredients: DRAFT[p.no][1].map(([n, amount, unit]) => ({ name: n, amount, unit })) })) });
    if (u.pathname === '/api/foods/search') return json(multiFoods.search(u.searchParams.get('q') || ''));
    if (u.pathname === '/api/foods/match') return json({ exact: multiFoods.exact(body().names) });
    if (u.pathname === '/api/foods/categories') return json(multiFoods.categories());
    if (u.pathname === '/api/multi/kcal'){ const { httpStatus, ...pl } = multiFoods.kcalFor(body()); if (state.kcalDelay) await new Promise(r => setTimeout(r, state.kcalDelay)); return json(pl, httpStatus); }
    if (u.pathname === '/api/nutrition') return json({ status: 'none' });
    if (u.pathname === '/api/multi/chat'){
      chat.push(body());
      const { httpStatus, ...pl } = await multiChat.chat(body(), async () => modelReply(body().message), { foodNames: ['甲乙飯', '戊湯', '己糕'], model: 'mock' });
      return json(pl, httpStatus);
    }
    if (u.pathname === '/api/multi/similar'){ similarBodies.push(body()); const { httpStatus, ...pl } = await similar(body()); return json(pl, httpStatus); }
    if (u.pathname === '/api/multi/records'){ uploads.push(body().record); return json({ ok: true }); }
    return json({ ok: true });
  });
  const wait = ms => page.waitForTimeout(ms);
  const T = {
    page, errors, uploads, chat, similarBodies, state, wait, ctx, height,
    shot: n => page.screenshot({ path: path.join(OUT, `ui-${n}-${height}.png`) }),
    marker: no => page.locator(`#mOverlay .marker:has(.num:text-is("${no}"))`),
    corr: () => page.evaluate(() => window.__multi.meal.corrections),
    events: () => page.evaluate(() => window.__multi.meal.events),
    dishes: () => page.evaluate(() => window.__multi.dishes.map(d => ({ no: d.no, name: d.name, leftover: d.leftover, ings: d.ingredients.map(g => ({ name: g.name, match: g.match && g.match.matchType, nut: g.nut, food: g.food, similar: g.similar })) }))),
    listNos: sel => page.$$eval(`${sel} .num`, els => els.map(e => Number(e.textContent))),
    say: async text => { await page.fill('#mChatInput', text); await page.click('#mSendBtn'); await page.waitForFunction(() => !document.querySelector('#mChatInput').disabled); await wait(120); },
    aidTab: n => page.click(`.aid-tab[data-aid="${n}"]`),
    addByPicker: async text => {
      await page.click('#mAddDishBtn'); await page.fill('#pkInput', text);
      await page.waitForFunction(() => document.querySelector('.pk .pk-row.is-free, .pk .pk-row[data-id]') && !/搜尋中/.test(document.querySelector('#pkBody').textContent));
      const hit = page.locator('.pk .pk-row[data-id]'); await ((await hit.count()) ? hit.first() : page.locator('.pk .pk-row.is-free')).click();
      await page.click('#pkBar .pk-btn'); await page.waitForSelector('.pk', { state: 'detached' });
    },
    noHScroll: async where => { const w = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]); assert.ok(w[0] <= w[1], `${where}: horizontal scroll ${w}`); },
    inView: async sel => { await wait(650); let b = null; for (let i = 0; i < 5 && !b; i++) b = await page.locator(sel).boundingBox();   // (null = the list was drawn again at that moment)
      const body = await page.locator('#mDraftBody').boundingBox();
      assert.ok(b && b.y >= body.y - 2 && b.y + b.height <= body.y + body.height + 2, `${sel} is on screen: ${JSON.stringify([b, body])}`); },
    finish: async () => { await page.click('#mEditDoneBtn'); await page.waitForSelector('[data-screen="overview"]:not([hidden])'); },
    save: async () => { await page.click('#mOverviewNextBtn'); await page.waitForSelector('[data-screen="between"]:not([hidden])'); for (let i = 0; i < 40 && !uploads.length; i++) await wait(50); return uploads[uploads.length - 1]; }
  };
  await page.goto(`${BASE}/multi.html?study=multi&pid=DEVTEST`);
  await page.click('#mStartBtn'); await page.click('#mPhotoNextBtn');
  await page.waitForSelector('#mOverviewList .saved-dish'); await page.click('#mOverviewNextBtn');
  await page.click('#mEditBtn'); await page.click(`.aid-big[data-aid="${aid}"]`);
  return T;
}

const SCENARIOS = {
  /* a + 4: where a new dish is shown (typed, several in one sentence, picker), same order in the overview */
  async order(b, height){
    const t = await open(b, 'order', { aid: 2, height });
    await t.marker(2).click();
    await t.say('加戊湯和己糕');
    assert.deepStrictEqual(await t.listNos('#mDishList'), [1, 2, 7, 8, 3, 4, 5, 6], 'under the selected dish, in the order they were said');
    assert.strictEqual(await t.page.textContent('#mToast'), '已新增 ⑦ 戊湯、⑧ 己糕');
    assert.strictEqual(await t.page.locator('.dish-row.is-new').count(), 2, 'lit up');
    await t.inView('.dish-row[data-no="7"]');
    await t.shot('aid2-added');
    await t.page.waitForFunction(() => !document.querySelector('.is-new'));
    await t.aidTab(1);
    await t.marker(4).click();
    await t.addByPicker('午未茶');
    assert.strictEqual(await t.page.textContent('#mToast'), '已新增 ⑨ 午未茶');
    assert.deepStrictEqual(await t.listNos('#mExtraDishes'), [7, 8, 9]);
    assert.strictEqual(await t.page.locator('.tag-extra.is-new[data-no="9"]').count(), 1);
    await t.inView('.tag-extra[data-no="9"]');
    await t.shot('aid1-added');
    await t.page.locator('.tag-extra[data-no="9"]').click();      // unselect → the next one goes to the end
    await t.addByPicker('申酉餅');
    await t.aidTab(3);
    const want = [1, 2, 7, 8, 3, 4, 9, 5, 6, 10];
    assert.deepStrictEqual(await t.listNos('#mDishList'), want);
    await t.finish();
    assert.deepStrictEqual(await t.listNos('#mOverviewList'), want, 'overview = the same order');
    const r = await t.save();
    assert.deepStrictEqual(r.dishes.map(d => d.no), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 'the record stays in number order');
    assert.deepStrictEqual(r.dishes.map(d => d.displayPosition), [1, 2, 5, 6, 8, 9, 3, 4, 7, 10]);
    return t;
  },
  /* b + c + 5: delete */
  async remove(b, height){
    const t = await open(b, 'remove', { aid: 1, height });
    for (const no of [1, 2]){ await t.marker(no).click(); assert.strictEqual(await t.page.locator('[data-act="remove-dish"]').count(), 0, 'an AI dish has no delete button'); }
    await t.addByPicker('戊湯');
    await t.page.locator('[data-act="remove-dish"]').scrollIntoViewIfNeeded(); await t.shot('aid1-remove-button');
    await t.page.click('[data-act="remove-dish"]');
    assert.strictEqual(await t.page.textContent('.ask-box h3'), '要刪除「戊湯」嗎？');
    assert.ok(await t.page.isHidden('#mToast'), 'the toast is never over the question');
    await t.shot('remove-ask');
    await t.page.click('.ask-box [data-key="cancel"]');
    assert.strictEqual((await t.dishes()).length, 7, 'cancel keeps it');
    t.state.kcalDelay = 500;                                       // delete while its calories are being calculated
    await t.page.click('.tc-panel [data-unit="碗"]'); await t.page.click('.tc-panel [data-step="1"]');
    await t.page.click('[data-act="remove-dish"]'); await t.page.click('.ask-box [data-key="remove"]');
    assert.strictEqual(await t.page.textContent('#mToast'), '已刪除 ⑦ 戊湯');
    assert.ok(await t.page.isHidden('#mTagCard')); assert.ok(await t.page.isHidden('#mExtraDishes'));
    t.state.kcalDelay = 0;
    await t.wait(650);
    assert.strictEqual((await t.dishes()).length, 6, 'the late calorie answer does not bring it back');
    await t.aidTab(2);
    assert.strictEqual(await t.page.locator('.dish-del').count(), 0);
    await t.say('加戊湯');
    assert.deepStrictEqual((await t.dishes()).map(d => d.no), [1, 2, 3, 4, 5, 6, 8], 'number 7 is never used again');
    assert.strictEqual(await t.page.locator('.dish-del').count(), 1, 'only the added dish has a delete button');
    await t.shot('aid2-remove-button');
    await t.page.click('.dish-del'); await t.page.click('.ask-box [data-key="remove"]');
    await t.aidTab(3);
    await t.say('加戊湯'); await t.page.locator('.confirm-box [data-ok="1"]').last().click();
    assert.deepStrictEqual((await t.dishes()).map(d => d.no), [1, 2, 3, 4, 5, 6, 9]);
    // an AI dish: refused, and the reply never says it was deleted
    await t.say('刪掉甲乙飯');
    assert.strictEqual(await t.page.locator('.msg-ai').last().textContent(), multiChat.AI_DISH_NOTICE);
    assert.strictEqual((await t.dishes()).length, 7);
    const c = (await t.corr()).filter(x => /^dish-/.test(x.field));
    assert.deepStrictEqual(c.map(x => [x.field, x.dishNo, x.dishName, x.aid, x.via]),
      [['dish-add', 7, '戊湯', 1, 'list'], ['dish-remove', 7, '戊湯', 1, 'tap'], ['dish-add', 8, '戊湯', 2, 'typed'], ['dish-remove', 8, '戊湯', 2, 'tap'], ['dish-add', 9, '戊湯', 3, 'typed']]);
    assert.ok(c.every(x => x.infoType === '隱藏食物'));
    await t.finish();
    const r = await t.save();
    assert.deepStrictEqual(r.dishes.map(d => d.no), [1, 2, 3, 4, 5, 6, 9]);
    assert.deepStrictEqual(r.deletedDishes.map(d => [d.no, d.name, d.deletedAid, d.deletedVia]), [[7, '戊湯', 1, 'tap'], [8, '戊湯', 2, 'tap']]);
    assert.ok(r.events.some(e => e.event === 'dish_removed') && r.events.some(e => e.event === 'dish_remove_cancelled'));
    records.validateRecord(r);
    return t;
  },
  /* 5 in 對話: the user's own dish, after 確認更新 */
  async removeByChat(b, height){
    const t = await open(b, 'removeByChat', { aid: 3, height });
    await t.say('加戊湯'); await t.page.locator('.confirm-box [data-ok="1"]').last().click();
    await t.wait(300); await t.shot('aid3-added');
    await t.say('刪掉剛剛加的戊湯');
    assert.match(await t.page.locator('.confirm-box p').last().textContent(), /刪除 ⑦ 戊湯/);
    assert.strictEqual((await t.dishes()).length, 7, 'nothing happens before 確認更新');
    await t.page.locator('.confirm-box [data-ok="1"]').last().click();
    assert.strictEqual((await t.dishes()).length, 6);
    const c = (await t.corr()).pop(); assert.strictEqual(c.field, 'dish-remove'); assert.strictEqual(c.via, 'typed'); assert.strictEqual(c.confirmed, true);
    assert.strictEqual(t.chat[1].dishes.find(d => d.no === 7).userAdded, true); assert.strictEqual(t.chat[1].dishes[0].userAdded, false);
    // a proposal waiting for 確認更新 is dropped when its dish is deleted from the list
    await t.say('加戊湯'); await t.page.locator('.confirm-box [data-ok="1"]').last().click();
    await t.say('⑧只喝一半'); await t.page.click('.dish-del'); await t.page.click('.ask-box [data-key="remove"]');
    assert.ok(await t.page.locator('.confirm-box [data-ok="1"]').last().isDisabled());
    const last = await t.page.evaluate(() => { const m = window.__multi.meal.messages.filter(x => x.role === 'ai' && x.decision).pop(); return [m.decision, m.skipReason]; });
    assert.deepStrictEqual(last, ['skipped', 'dish-removed']);
    return t;
  },
  /* d + 1 + 2 + 3: mic, buttons, the words not sent */
  async unsent(b, height){
    const t = await open(b, 'unsent', { aid: 2, height });
    const p = t.page;
    assert.match(await p.textContent('#mMicBtn'), /按這裡說話/); assert.strictEqual(await p.textContent('#mSendBtn'), '送出');
    const color = () => p.$eval('#mMicBtn', e => getComputedStyle(e).backgroundColor);
    const c0 = await color();
    await t.shot('aid2-input');
    const box = s => p.locator(s).boundingBox();
    const [inp, snd, mic, done] = await Promise.all(['#mChatInput', '#mSendBtn', '#mMicBtn', '#mEditDoneBtn'].map(box));
    assert.ok(inp.width >= 220, 'the box is wide enough'); assert.ok(snd.height >= 44 && snd.width >= 70 && mic.height >= 44);
    assert.ok(done.y - (mic.y + mic.height) >= 20, 'gap to 完成修改'); assert.ok(done.y + done.height <= height, 'on screen');
    await t.noHScroll('aid2');
    await p.click('#mMicBtn');
    assert.match(await p.textContent('#mMicBtn'), /正在聽…/); await t.shot('mic-listening'); assert.notStrictEqual(await color(), c0);
    await p.evaluate(() => window.__say('甲乙飯吃了一半'));
    assert.match(await p.textContent('#mMicBtn'), /按這裡說話/); assert.strictEqual(await color(), c0);
    // 送出這句
    await p.click('#mEditDoneBtn');
    assert.strictEqual(await p.textContent('.ask-box h3'), '還有一句沒送出'); await t.shot('unsent-ask');
    assert.deepStrictEqual(await p.$$eval('.ask-box .btn', e => e.map(x => x.textContent)), ['送出這句', '直接完成']);
    await p.click('.ask-box [data-key="send"]');
    await p.waitForFunction(() => window.__multi.dishes[0].leftover === 'half');
    assert.ok(await p.isVisible('[data-screen="draft"]'), 'stays on the edit screen');
    assert.strictEqual((await t.corr()).pop().via, 'voice', 'still counted as voice');
    // 直接完成 (spaces only = empty: no question)
    await p.fill('#mChatInput', '甲乙飯只吃一點'); await p.click('#mEditDoneBtn'); await p.click('.ask-box [data-key="finish"]');
    await p.waitForSelector('[data-screen="overview"]:not([hidden])');
    assert.strictEqual((await t.dishes())[0].leftover, 'half', 'not sent');
    await p.click('#mOverviewEditBtn'); await p.fill('#mChatInput', '   '); await p.click('#mEditDoneBtn');
    await p.waitForSelector('[data-screen="overview"]:not([hidden])'); assert.strictEqual(await p.locator('.ask-box').count(), 0);
    // 對話, and its own 完成修改 button; 點選 never asks
    await p.click('#mOverviewEditBtn'); await t.aidTab(3); await t.say('沒有了');
    await p.fill('#mChatInput', '甲乙飯剩一點'); await p.locator('[data-fin="1"]').last().click();
    assert.strictEqual(await p.locator('.ask-box').count(), 1); await p.click('.ask-box [data-key="send"]');
    await p.locator('.confirm-box [data-ok="1"]').last().waitFor();
    await t.noHScroll('aid3'); await t.shot('aid3-input');
    await p.fill('#mChatInput', '還有字'); await t.aidTab(1); await p.click('#mEditDoneBtn');
    await p.waitForSelector('[data-screen="overview"]:not([hidden])');
    const ev = (await t.events()).filter(e => /^unsent/.test(e.event));
    assert.deepStrictEqual(ev.map(e => [e.event, e.detail.choice, e.detail.length]), [['unsent_prompt_shown', undefined, 7], ['unsent_prompt_choice', 'send', 7],
      ['unsent_prompt_shown', undefined, 7], ['unsent_prompt_choice', 'finish', 7], ['unsent_prompt_shown', undefined, 6], ['unsent_prompt_choice', 'send', 6]]);
    assert.ok(!/只吃一點/.test(JSON.stringify(ev)), 'never the words');
    await t.save(); await p.click('#mNextMealBtn');
    assert.strictEqual(await p.inputValue('#mChatInput'), '', 'unsent words do not reach the next meal');
    return t;
  },
  /* e + 6: how much was eaten */
  async eaten(b, height){
    const t = await open(b, 'eaten', { aid: 1, height });
    const p = t.page;
    await t.marker(1).click();
    assert.strictEqual(await p.textContent('.tc-eat-q'), '這道菜吃了多少？'); assert.strictEqual(await p.getAttribute('.tc-left', 'aria-label'), '這道菜吃了多少？');
    assert.deepStrictEqual(await p.$$eval('.left-btn', e => e.map(x => [x.dataset.left, x.textContent])), [['none', '全部吃完'], ['some', '吃了大部分'], ['half', '吃了一半'], ['lots', '只吃一點']]);
    const h = await p.$$eval('.left-btn', e => e.map(x => x.getBoundingClientRect().height)); assert.ok(new Set(h).size === 1 && h[0] < 50, 'one line each: ' + h);
    assert.strictEqual(await p.locator('.left-btn.is-on').count(), 0, 'nothing chosen for the user'); assert.strictEqual((await t.corr()).length, 0);
    await p.waitForFunction(() => /200 kcal/.test(document.querySelector('.tc-sum').textContent));
    for (const [k, kcal] of [['none', 200], ['some', 150], ['half', 100], ['lots', 50]]){
      await p.click(`[data-left="${k}"]`); assert.match(await p.textContent('.tc-sum'), new RegExp(`${kcal} kcal`), k);
    }
    await p.locator('.tc-eat').scrollIntoViewIfNeeded(); await t.shot('aid1-eaten');
    const twice = async where => { const x = await p.evaluate(() => { document.querySelectorAll('.msg-user').forEach(e => { e.textContent = ''; }); return document.querySelector('#app').innerText; }).then(v => v.replace(/\s+/g, '')); assert.ok(!/吃了(吃了|只吃|全部|剩)|剩一[些半]|剩很多|全吃完/.test(x), where + ': ' + x); };
    await t.aidTab(2);
    await t.say('甲乙飯剩一點'); assert.strictEqual((await t.dishes())[0].leftover, 'some');
    assert.match(await p.locator('.fill-line').last().textContent(), /① 吃了大部分/);
    await t.say('甲乙飯只吃一點'); assert.strictEqual((await t.dishes())[0].leftover, 'lots');
    await t.say('甲乙飯沒有全部吃完'); assert.strictEqual((await t.dishes())[0].leftover, 'lots', 'not turned into 全部吃完');
    assert.match(await p.locator('.fill-line').last().textContent(), /吃了多少/);
    await twice('aid2');
    await t.aidTab(3); await t.say('甲乙飯剩一半');
    assert.match(await p.locator('.msg-ai').last().textContent(), /甲乙飯吃了一半。① 吃了一半/);
    assert.deepStrictEqual(await p.$$eval('#mSuggest .quick-btn', e => e.map(x => x.textContent)), ['吃了大部分', '沒有了']);
    await p.click('.confirm-box [data-ok="1"]'); await twice('aid3');
    await t.aidTab(1); await t.marker(3).click(); await p.fill('#mLeftGrams', '30'); await p.press('#mLeftGrams', 'Enter');
    await t.finish(); await twice('overview');
    const ov = await p.$$eval('#mOverviewList .saved-dish', e => e.map(x => x.innerText.replace(/\s+/g, '')));
    assert.match(ov[0], /吃多少吃了一半/); assert.match(ov[1], /吃多少全部吃完/); assert.match(ov[2], /吃多少剩下30克/);
    await t.shot('overview-eaten');
    // the same words before 修改 (the draft list)
    const r = await t.save();
    assert.strictEqual(r.dishes[0].leftover, 'half'); assert.strictEqual(r.dishes[0].leftoverText, '吃了一半'); assert.strictEqual(r.dishes[1].leftover, null);
    const w = await p.evaluate(list => list.map(window.__multi.leftoverIn), ['剩一些', '剩一半', '剩很多', '全吃完', '吃了大部分', '吃了一半', '只吃一點點', '只吃幾口', '全部吃完', '剩一點', '只吃一點', '沒有全部吃完', '沒有了']);
    assert.deepStrictEqual(w, ['some', 'half', 'lots', 'none', 'some', 'half', 'lots', 'lots', 'none', 'some', 'lots', null, null]);
    return t;
  },
  /* g + 8: the similar food — found / none / timeout / an id outside the candidates; found by in-order search too */
  async similarFood(b, height){
    const t = await open(b, 'similar', { aid: 1, height });
    const p = t.page;
    const status = name => p.waitForFunction(n => { const g = window.__multi.dishes.flatMap(d => d.ingredients).find(x => x.name === n); return g && g.similar && g.similar.status !== 'pending' && g.similar.status; }, name).then(h => h.jsonValue());
    await p.click('#mAddDishBtn'); await p.fill('#pkInput', '庚辛糕');
    await p.waitForSelector('.pk .pk-row[data-id="f4"]');                       // 庚大辛糕: in order, not together
    await p.fill('#pkInput', '午未糕'); await p.waitForSelector('.pk .pk-row.is-free'); await p.click('.pk .pk-row.is-free');
    await t.shot('picker-free'); await p.click('#pkBar .pk-btn'); await p.waitForSelector('.pk', { state: 'detached' });
    assert.strictEqual(await status('午未糕'), 'ok');
    assert.match(await p.textContent('.tc-sum'), /無法估算/, 'no portion → no calories');
    assert.match(await p.textContent('.ing-stat'), /填上份量/);
    await p.click('.tc-panel [data-unit="克"]'); for (let i = 0; i < 5; i++) await p.click('.tc-panel [data-step="1"]');
    await p.waitForFunction(() => /60 kcal/.test(document.querySelector('.tc-sum').textContent));     // 50 g × 120 / 100
    assert.strictEqual(await p.textContent('.ing-stat'), 'AI 估算');
    assert.ok(!/庚大辛|已確認/.test(await p.evaluate(() => document.querySelector('#app').textContent)), 'never says which food, never 已確認');
    assert.strictEqual(await p.locator('.tc-tags .tag.is-on .mk.no').count(), 1);
    await t.shot('aid1-similar');
    await p.click('.tc-panel [data-unit="條"]'); await p.click('.tc-panel [data-step="1"]');
    await p.waitForSelector('.ing-unit-hint'); assert.match(await p.textContent('.tc-sum'), /無法估算/, 'a unit that cannot be converted: not calculated');
    assert.ok(!/AI 估算/.test(await p.textContent('.ing-stat')));
    await p.click('.tc-panel [data-unit="克"]'); for (let i = 0; i < 5; i++) await p.click('.tc-panel [data-step="1"]');
    await p.waitForFunction(() => /60 kcal/.test(document.querySelector('.tc-sum').textContent));
    await t.addByPicker('申酉餅'); assert.strictEqual(await status('申酉餅'), 'none');
    assert.match(await p.textContent('.ing-stat'), /沒有熱量資料/);
    await t.addByPicker('戌亥羹'); assert.strictEqual(await status('戌亥羹'), 'failed');      // f1 was never a candidate
    // a mixed dish renamed as a whole: the ingredients and calories stay, no lookup
    const n = t.similarBodies.length;
    await t.marker(2).click(); await p.click('[data-act="rename-dish"]'); await p.fill('#pkInput', '亂取名'); await p.waitForSelector('.pk .pk-row.is-free'); await p.click('.pk .pk-row.is-free'); await p.click('#pkBar .pk-btn');
    await t.wait(200); assert.strictEqual(t.similarBodies.length, n, 'no lookup for a whole-dish rename or for the AI draft\'s own foods');
    // said in 語音打字輸入, not in the database
    await t.aidTab(2); await t.say('加午未糕塊100克');
    // timeout / the calories still being calculated: 完成 is not held up; saved as pending
    await t.aidTab(1); await t.addByPicker('子丑茶');
    t.state.kcalDelay = 3000; const saidNo = await p.evaluate(() => window.__multi.dishes.find(d => d.ingredients[0].amount === 100).no);
    await p.click(`.tag-extra[data-no="${saidNo}"]`); await p.locator('.tc-tags .tag').first().click(); await p.click('.tc-panel [data-step="1"]'); await t.finish();
    const t0 = Date.now(); const r = await t.save(); assert.ok(Date.now() - t0 < 700, '完成 does not wait');
    const ing = name => r.dishes.flatMap(d => d.ingredients).find(g => g.name === name);
    const a = ing('午未糕');
    assert.strictEqual(a.matchType, 'free'); assert.strictEqual(a.foodId, null); assert.strictEqual(a.foodName, null); assert.strictEqual(a.kcalSource, 'similar-estimate');
    assert.strictEqual(a.similar.status, 'ok'); assert.strictEqual(a.similar.foodId, 'f4'); assert.strictEqual(a.kcal, 60); assert.strictEqual(a.kcalAmount, 50);
    assert.strictEqual(ing('申酉餅').similar.status, 'none'); assert.strictEqual(ing('戌亥羹').similar.status, 'failed'); assert.strictEqual(ing('戌亥羹').similar.reason, 'bad-id');
    assert.strictEqual(ing('子丑茶').similar.status, 'pending'); assert.ok(!ing('丙丁').similar && !ing('壬菜').similar);
    assert.ok(t.similarBodies.every(x => /^data:image\/jpeg/.test(x.image) && x.dishName && Array.isArray(x.others)));
    const late = r.dishes.find(d => d.no === saidNo).ingredients[0]; assert.strictEqual(late.name, '午未糕塊'); assert.strictEqual(late.similar.status, 'pending'); assert.strictEqual(late.kcal, null);
    const names = r.dishes.map(d => d.name); ['午未糕', '申酉餅', '戌亥羹', '子丑茶'].forEach(x => assert.ok(names.includes(x), 'the typed name is unchanged'));
    records.validateRecord(r);
    return t;
  },
  /* 8: said in 對話／語音 — looked up only when the existing estimate has nothing; a timeout ends as failed and nothing breaks */
  async similarSaid(b, height){
    const t = await open(b, 'similarSaid', { aid: 2, height });
    const p = t.page;
    await t.say('加午未糕100克');
    await p.waitForFunction(() => /120 kcal\s*AI 估算/.test(document.querySelector('.dish-row[data-no="7"]').textContent));
    await t.wait(700); await t.shot('aid2-similar'); await t.noHScroll('similar');
    assert.strictEqual(t.similarBodies.length, 1, 'only the food the user said');
    await t.aidTab(1); await t.addByPicker('子丑茶');
    await p.waitForFunction(() => { const g = window.__multi.dishes[7].ingredients[0]; return g.similar && g.similar.status === 'failed' && g.similar.reason === 'timeout'; });
    await t.finish(); const r = await t.save();
    assert.strictEqual(r.dishes[6].kcal, 120); assert.strictEqual(r.dishes[6].ingredients[0].matchType, null); assert.strictEqual(r.dishes[7].kcal, null);
    return t;
  },
  /* h: the back office shows a new record and an old one */
  async admin(b, height){
    const ctx = await b.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage(); page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    const ing = (name, more) => ({ name, amount: 1, unit: '份', matchType: 'free', matchVia: 'free', ...more });
    const recs = [
      { id: 'mm-new00001', pid: 'P1', study: 'multi', mealKind: 'A', times: { savedAt: '2026-12-24T01:00:00Z' }, appVersion: 'multi-v4-1224', draft: [],
        dishes: [{ no: 8, name: '戊湯', displayPosition: 1, leftover: 'half', leftoverText: '吃了一半', ingredients: [ing('戊湯', { similar: { status: 'none' } }), ing('己糕', { similar: { status: 'ok', foodId: 'f4', foodName: '庚大辛糕' } })] }],
        deletedDishes: [{ no: 7, name: '壬糕', ingredients: [ing('壬糕')], deletedAt: '2026-12-24T01:00:00Z', deletedAid: 1, deletedVia: 'tap' }],
        corrections: [{ seq: 1, at: '2026-12-24T01:00:00Z', field: 'dish-remove', dishNo: 7, dishName: '壬糕', from: '壬糕', to: '', aid: 1, via: 'tap', infoType: '隱藏食物', biasType: '食材' }] },
      { id: 'mm-old00001', pid: 'P0', mealKind: 'A', times: {}, dishes: [{ no: 1, name: '丙', leftover: 'lots', leftoverText: '剩很多', ingredients: ['丙'] }, { no: 2, name: '丁' }], corrections: [{ seq: 1, field: 'leftover', from: '', to: '剩很多' }] },
      { id: 'mm-old00002', pid: 'P0', times: {} }];
    await page.route('https://xianghu-backend.onrender.com/**', route => {
      const u = new URL(route.request().url());
      const json = x => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(x) });
      const id = u.pathname.match(/multi\/records\/(.+)$/);
      return json(id ? { record: recs.find(r => r.id === id[1]) } : /multi\/records$/.test(u.pathname) ? { records: recs.map(records.summarize) } : { ok: true });
    });
    await page.goto(`${BASE}/admin-multi.html`);
    await page.fill('#tokenInput', 'fake'); await page.press('#tokenInput', 'Enter');
    await page.waitForSelector('.mm-row');
    const open1 = async i => { await page.locator('.mm-row').nth(i).click(); await page.waitForFunction(() => /修正紀錄表/.test(document.querySelector('#detail').textContent)); await page.waitForTimeout(150); return page.textContent('#detail'); };
    const a = await open1(0);
    assert.match(a, /刪除菜/); assert.match(a, /受試者刪除的菜/); assert.match(a, /壬糕/); assert.match(a, /沒有相似食材（資料庫可能要補這個食材）/); assert.match(a, /相似食材 庚大辛糕/); assert.match(a, /吃了一半/);
    const o = await open1(1); assert.match(o, /剩很多/); assert.ok(!/undefined|受試者刪除的菜/.test(o));
    const o2 = await open1(2); assert.ok(!/undefined/.test(o2));
    return { errors, ctx };
  }
};

(async () => {
  const browser = await chromium.launch();
  const jobs = Object.entries(SCENARIOS).flatMap(([name, fn]) => (name === 'admin' ? [844] : [844, 700]).map(height => ({ name: `${name} ${height}`, fn, height })));
  const failed = [];
  const next = async () => {
    for (let j = jobs.shift(); j; j = jobs.shift()){
      try {
        const t = await j.fn(browser, j.height);
        assert.deepStrictEqual(t.errors, [], 'no console errors');
        console.log('ok  ', j.name); await t.ctx.close();
      } catch (e){ failed.push(j.name); console.error('FAIL', j.name, '\n', e.stack.split('\n').slice(0, 14).join('\n')); }
    }
  };
  await Promise.all([next(), next(), next(), next()]);
  await browser.close();
  if (failed.length){ console.error('failed: ' + failed.join(', ')); process.exit(1); }
  console.log('multi 12/24 OK');
})();
