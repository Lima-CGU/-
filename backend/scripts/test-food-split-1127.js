/**
 * Teacher 11/27 round 2 (made-up data; food words are the teacher's examples
 * or public TFND names — never the private food table):
 *  1. a text with no connector is split by the LONGEST match against the food
 *     data (food-pinyin.js segment(), the same in-memory word list as the
 *     pinyin check); cooking words never become foods; unmatched parts keep
 *     the piece whole and are reported;
 *  2. the order is ① homophones (table, then pinyin) ② connectors / position
 *     words ③ longest match — also through POST /api/food-words {split: true};
 *  3. two scenario questions; old records with a 3rd still export.
 *   node backend/scripts/test-food-split-1127.js
 */
'use strict';
const assert = require('assert');
const path = require('path');
const { spawn } = require('child_process');
require.cache[require.resolve('../firebase-admin-init.js')] = { exports: { getFirestore: () => { throw new Error('no firestore in tests'); } } };
const db = require('../nutrition-db');
const fp = require('../food-pinyin');
const fd = require('../field-defaults');
const VM = require('../../voice-match.js');
const records = require('../records');

let fails = 0;
const t = (name, fn) => { try { fn(); console.log('ok  ', name); } catch (e){ fails += 1; console.log('FAIL', name, '-', e.message); } };

// the "test DB": TFND (public) + two dish names the teacher listed (滷排骨, 炒三色豆)
const fixer = fp.createFixer(db.foodNames().concat(['滷排骨', '炒三色豆']));
// a DB without them (to show 炒三色豆 is whole only because the DB has it)
const plain = fp.createFixer(db.foodNames());

// the whole chain, as the A rename / scenario box runs it:
// ① table (voice-match fixFoodWords, in the browser) + pinyin (server) ② connectors ③ longest match
function run(text, f = fixer){
  const table = VM.fixFoodWords(text, { foodInput: true }).text;
  const fixed = f.fix(table).text;
  const pieces = fd.splitFoods(fixed).map(p => ({ piece: p, ...f.segment(p) }));
  return { fixed, pieces, foods: pieces.flatMap(p => p.foods) };
}
const names = r => r.foods.map(x => x.name);

// ---------- should split ----------
t('醬燒肉塊上有薑絲下方有滷蛋 -> 醬燒肉塊、薑絲、滷蛋', () => {
  assert.deepStrictEqual(names(run('醬燒肉塊上有薑絲下方有滷蛋')), ['醬燒肉塊', '薑絲', '滷蛋']);
});
t('醬燒肉塊上有殭屍下方有滷蛋 -> 殭屍 is 薑絲 first -> 醬燒肉塊、薑絲、滷蛋', () => {
  const r = run('醬燒肉塊上有殭屍下方有滷蛋');
  assert.strictEqual(r.fixed, '醬燒肉塊上有薑絲下方有滷蛋');
  assert.deepStrictEqual(names(r), ['醬燒肉塊', '薑絲', '滷蛋']);
});
t('清燙青花菜下面有蛋花 -> 清燙青花菜、蛋花', () => {
  assert.deepStrictEqual(names(run('清燙青花菜下面有蛋花')), ['清燙青花菜', '蛋花']);
});
t('炒玉米青豆紅蘿蔔 -> 玉米、青豆、紅蘿蔔, cooking 炒', () => {
  const r = run('炒玉米青豆紅蘿蔔');
  assert.deepStrictEqual(names(r), ['玉米', '青豆', '紅蘿蔔']);
  assert.ok(r.foods.every(x => x.cooking === '炒'));
  assert.strictEqual(fd.cookingFromName(r.foods[0].cooking, 'food'), '炒');
});
t('炒玉米青豆紅羅波 -> 紅羅波 is 紅蘿蔔 first -> 玉米、青豆、紅蘿蔔', () => {
  const r = run('炒玉米青豆紅羅波');
  assert.strictEqual(r.fixed, '炒玉米青豆紅蘿蔔');
  assert.deepStrictEqual(names(r), ['玉米', '青豆', '紅蘿蔔']);
});
t('滷排骨高麗菜 -> 滷排骨 (a DB name: cooking + food kept whole)、高麗菜', () => {
  const r = run('滷排骨高麗菜');
  assert.deepStrictEqual(names(r), ['滷排骨', '高麗菜']);
  assert.ok(r.foods.every(x => !x.cooking));
});
t('青花菜蛋花 -> 青花菜、蛋花', () => {
  assert.deepStrictEqual(names(run('青花菜蛋花')), ['青花菜', '蛋花']);
});

// ---------- should not split ----------
for (const w of ['番茄炒蛋', '三杯雞', '滷肉飯', '和風沙拉']){
  t(`${w} stays one food (no unmatched part)`, () => {
    const r = run(w);
    assert.deepStrictEqual(names(r), [w]);
    assert.deepStrictEqual(r.pieces[0].unmatched, []);
    assert.strictEqual(r.pieces[0].split, false);
  });
}
t('炒三色豆 stays whole when the test DB has it', () => {
  assert.deepStrictEqual(names(run('炒三色豆')), ['炒三色豆']);
  assert.deepStrictEqual(run('炒三色豆').pieces[0].unmatched, []);
});
t('one food with a cooking word in front stays whole (醬燒肉塊, 清燙青花菜)', () => {
  assert.deepStrictEqual(names(run('醬燒肉塊')), ['醬燒肉塊']);
  assert.deepStrictEqual(names(run('清燙青花菜')), ['清燙青花菜']);
});
t('a cooking word between foods / 炒 starting a later word -> whole (高麗菜炒肉絲, 青菜炒蛋)', () => {
  assert.deepStrictEqual(names(run('高麗菜炒肉絲')), ['高麗菜炒肉絲']);
  assert.deepStrictEqual(names(run('青菜炒蛋')), ['青菜炒蛋']);
});
t('a cooking word never becomes a food', () => {
  ['炒', '清燙', '醬燒', '紅燒'].forEach(w => {
    const r = run(w + '玉米青豆');
    assert.ok(!names(r).includes(w), w);
  });
});
t('grams / letters: the piece is kept for parseGrams (鴨肉180克)', () => {
  assert.deepStrictEqual(names(run('鴨肉180克')), ['鴨肉180克']);
});

// ---------- review fixes ----------
t('a cooking word with no cooking method (燜 / 拌 / 燒 / 熏) keeps the piece whole', () => {
  ['燜南瓜排骨', '拌小黃瓜豆干', '燒茄子豆腐', '熏雞肉豆干'].forEach(w => assert.deepStrictEqual(names(run(w)), [w], w));
});
t('everyday one-dish names stay whole (起司蛋餅, 火腿蛋餅, 雞肉沙拉)', () => {
  ['起司蛋餅', '火腿蛋餅', '雞肉沙拉'].forEach(w => assert.deepStrictEqual(names(run(w)), [w], w));
});
t('鹹酥雞 is not changed to 鹹樹雞', () => {
  assert.strictEqual(fixer.fix('鹹酥雞').text, '鹹酥雞');
  assert.deepStrictEqual(names(run('鹹酥雞')), ['鹹酥雞']);
});

// ---------- unmatched ----------
t('a part not in the DB: the piece is kept as typed + reported', () => {
  const r = run('雞腿阿嬤菜');
  assert.deepStrictEqual(names(r), ['雞腿阿嬤菜']);
  assert.deepStrictEqual(r.pieces[0].unmatched, ['阿嬤']);
  // the other pieces still split as usual
  const r2 = run('白飯上有雞腿阿嬤菜');
  assert.deepStrictEqual(names(r2), ['白飯', '雞腿阿嬤菜']);
  assert.deepStrictEqual(r2.pieces.map(p => p.unmatched), [[], ['阿嬤']]);
});
t('炒三色豆 without it in the DB: kept whole, the unknown part reported (nothing guessed)', () => {
  const r = run('炒三色豆', plain);
  assert.deepStrictEqual(names(r), ['炒三色豆']);
  assert.ok(r.pieces[0].unmatched.length > 0);
});
t('nothing is dropped: the foods put back together are the text', () => {
  ['醬燒肉塊上有薑絲下方有滷蛋', '炒玉米青豆紅蘿蔔', '雞腿阿嬤菜', '青花菜蛋花'].forEach(text => {
    const r = run(text);
    const joined = r.pieces.map(p => p.split ? (p.foods[0].cooking || '') + p.foods.map(f => f.name).join('') : p.foods[0].name).join('');
    assert.strictEqual(joined, fd.splitFoods(r.fixed).join(''), text);
  });
});

// ---------- no food list written anywhere ----------
t('food-pinyin.js reads no file and writes none', () => {
  const src = require('fs').readFileSync(path.join(__dirname, '../food-pinyin.js'), 'utf8');
  assert.ok(!/readFileSync|writeFile|createWriteStream|appendFile/.test(src));
});

// ---------- scenario: 2 questions, old 3rd still exported ----------
t('two scenario questions, word for word', () => {
  assert.deepStrictEqual(fd.SCENARIO_PROMPTS, ['哪一道菜的下面還有其他食物？請點選照片中的菜。', '除了目前辨識出的食材，還有其他需要補充的食材嗎？']);
});
t('CSV: a new record has scenario1–2, scenario3 empty; an old record keeps its scenario3', () => {
  const now = { id: 'm-test-1127-0001', pid: 'DEVTEST', group: 'A', times: {}, dishes: [{ name: '炒青菜', detail: {} }],
    scenario: { prompts: fd.SCENARIO_PROMPTS.slice(), answers: [{ no: 1, answer: 'none', input: 'button' }, { no: 2, answer: 'text', input: 'typed' }] } };
  const old = { ...now, id: 'm-test-1127-0002', scenario: { prompts: fd.SCENARIO_PROMPTS.concat('除了目前記錄的內容，還有其他調味料或烹調方式需要補充或修改嗎？'),
    answers: [1, 2, 3].map(no => ({ no, answer: 'none', input: 'button' })) } };
  const rows = records.toCsv([now, old]).replace(/^﻿/, '').split(/\r?\n/);
  const head = rows[0].split(',');
  const cell = (row, k) => rows[row].split(',')[head.indexOf(k)];
  assert.deepStrictEqual(['scenario1', 'scenario2', 'scenario3'].map(k => cell(1, k)), ['none(button)', 'text(typed)', '']);
  assert.deepStrictEqual(['scenario1', 'scenario2', 'scenario3'].map(k => cell(2, k)), ['none(button)', 'none(button)', 'none(button)']);
});

// ---------- the endpoint: same chain on the server (TFND only here) ----------
async function endpoint(){
  const port = 3000 + Math.floor(Math.random() * 400) + 200;
  const srv = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: String(port), FIREBASE_SERVICE_ACCOUNT: '' }, stdio: 'ignore' });
  const base = `http://127.0.0.1:${port}`;
  try {
    for (let i = 0; i < 60; i++){ try { await fetch(base + '/'); break; } catch (e){ await new Promise(r => setTimeout(r, 250)); } }
    const post = body => fetch(base + '/api/food-words', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
    const a = await post({ text: '炒玉米青豆紅羅波', split: true });
    const b = await post({ text: '醬燒肉塊上有薑絲下方有滷蛋', split: true });
    const c = await post({ text: '雞腿阿嬤菜', split: true });
    const d = await post({ text: '炒玉米青豆紅羅波' }); // B/C: no split asked -> no split in the answer
    const many = await post({ text: '玉米青豆'.repeat(10), split: true });
    const big = await fetch(base + '/api/food-words', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: '雞'.repeat(3000) }) });
    const tooMany = await post({ text: Array(12).fill('白飯').join('和'), split: true });
    const burst = { total: 0, noSplit: 0, fixed: 0 };
    for (let i = 0; i < 60; i++){
      const r = await post({ text: '紅羅波', split: true });
      burst.total += 1;
      if (!('pieces' in r)) burst.noSplit += 1;
      if (r.text === '紅蘿蔔') burst.fixed += 1;
    }
    const at = (name, fn) => { try { fn(); console.log('ok  ', name); } catch (e){ fails += 1; console.log('FAIL', name, '-', e.message); } };
    at('endpoint split: fixed first, then split, cooking 炒', () => {
      assert.strictEqual(a.text, '炒玉米青豆紅蘿蔔');
      assert.deepStrictEqual(a.foods, [{ name: '玉米', cooking: '炒' }, { name: '青豆', cooking: '炒' }, { name: '紅蘿蔔', cooking: '炒' }]);
    });
    at('endpoint split: position words', () => assert.deepStrictEqual(b.foods.map(f => f.name), ['醬燒肉塊', '薑絲', '滷蛋']));
    at('endpoint split: unmatched part reported, piece kept', () => {
      assert.deepStrictEqual(c.foods.map(f => f.name), ['雞腿阿嬤菜']);
      assert.deepStrictEqual(c.pieces[0].unmatched, ['阿嬤']);
    });
    at('endpoint without split: no foods / pieces (Groups B and C)', () => {
      assert.ok(!('foods' in d) && !('pieces' in d));
      assert.strictEqual(d.text, '炒玉米青豆紅蘿蔔');
    });
    at('endpoint split: at most 10 foods, else the pieces stay whole', () => {
      assert.ok(many.foods.length <= 10, String(many.foods.length));
    });
    at('endpoint: a body over 4 KB is refused (413)', () => assert.strictEqual(big.status, 413));
    at('endpoint: over 60 split requests per minute -> the split is skipped, the pinyin fix stays', () => assert.ok(burst.noSplit > 0 && burst.fixed === burst.total, JSON.stringify(burst)));
    at('endpoint: more than 10 pieces -> one food, no unmatched parts, capped', () => {
      assert.deepStrictEqual(tooMany.foods.length, 1);
      assert.deepStrictEqual(tooMany.pieces[0].unmatched, []);
      assert.strictEqual(tooMany.pieces[0].capped, true);
    });
  } finally { srv.kill(); }
}

endpoint().catch(e => { fails += 1; console.log('FAIL endpoint -', e.message); }).finally(() => {
  if (fails){ console.log(`${fails} failed`); process.exit(1); }
  console.log('all passed');
});
