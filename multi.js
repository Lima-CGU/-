/**
 * PICTAMEAL 多模態版（單一組，12/17 論文表格範本）— multi.html only.
 * Completely separate from the three-group study (index.html / script.js):
 * its own screens, state, record shape, upload endpoint (/api/multi/records →
 * Firestore `multi_meals`) and localStorage keys (pictameal:multi:*).
 *
 * Flow per meal (fixed order from multi/multi-config.json: 練習餐 → 第 1 餐 → 第 2 餐):
 *   B photo → 總覽 (fixed AI draft) → D (photo + dishes) → 修改 → pick an Aid
 *   (1 點選 / 2 語音打字輸入 / 3 對話, switchable at any time, one shared record)
 *   → 回到總覽 → 完成 → next meal … → 已完成，謝謝您.
 * The AI draft is NOT made from the photo: every participant sees the same
 * pre-written draft (config), so corrections are comparable.
 * Numbers marked 【待研究助理確認】 are placeholders.
 */
(function (){
  'use strict';
  const BACKEND_URL = 'https://xianghu-backend.onrender.com';
  const FD = window.PictaFieldDefaults;
  const VM = window.PictaVoiceMatch;
  const CAT = window.PictaMultiCategories;
  const COMP = window.PictaComposite;
  const $ = id => document.getElementById(id);
  const APP_VERSION = 'multi-v5-1228';

  /* ---------- settings 【待研究助理確認】 ---------- */
  const STEP = 0.5;
  const MIN_AMOUNT = 0.5;
  const MAX_AMOUNT = 50;
  const MAX_INGREDIENTS = 3;               // 一道菜最多 3 樣食材（AI 草稿、點選、Aid 2/3 都一樣）
  const COOKING = ['炒', '炸', '蒸', '煮', '烤', '滷', '煎', '燉', '生食'];
  const COOKING_TO_API = { 煮: '水煮' };   // our label → /api/nutrition's value
  const COOKING_FROM_API = { 水煮: '煮', 燒烤: '烤', 烘焙: '烤', 沙拉: '生食' };
  const LEFT = window.PictaMultiLeftover;  // 吃了多少：四個選項與聽懂新舊說法（backend/multi-leftover.js，前後端同一份）
  const LEFTOVER = LEFT.LEFTOVER;
  const EXTRAS = [
    { key: 'oil', label: '油', units: ['匙', '克'] },
    { key: 'salt', label: '鹽', units: ['匙', '克'] },
    { key: 'sugar', label: '糖', units: ['匙', '克'] }
  ];
  const INGREDIENT_UNITS = ['克', '份', '個', '片', '顆', '碗', '杯', '隻', '條', '盤', '毫升', '匙'];   // 每個食材自己的量（12/21）
  const COUNT_UNITS = ['個', '顆', '片', '隻', '條'];
  const AIDS = { 1: '點選', 2: '語音打字輸入', 3: '對話' };
  const UNCLEAR_TEXT = '沒有聽懂要改哪裡，請再說一次（例如：玉米換成青豆、湯只喝一半）。';
  const SWEETNESS = ['無糖', '微糖', '半糖', '全糖'];             // drinks only
  const SWEET_TO_API = { 無糖: '無糖', 微糖: '微糖(四分之一)', 半糖: '半糖', 全糖: '全糖' };
  const MERGE_MS = 2500;
  const GRAM_STEP = 10;                    // −／＋ in 克 【待研究助理確認】
  const GRAM_LIKE = ['克', '毫升'];       // 量的單位（不是「幾個」）
  const stepOf = unit => (GRAM_LIKE.includes(unit) ? GRAM_STEP : STEP);                   // −／＋ taps on the same field within this time = one correction

  /* ---------- URL params (own storage keys; never the three-group keys) ---------- */
  function param(name, key, re, fallback){
    let v = null;
    try { v = new URLSearchParams(location.search).get(name); } catch (e){ /* */ }
    if (v && re.test(v)){ try { localStorage.setItem(key, v); } catch (e){ /* */ } return v; }
    try { const s = localStorage.getItem(key); if (s && re.test(s)) return s; } catch (e){ /* */ }
    return fallback;
  }
  const PID = param('pid', 'pictameal:multi:pid', /^[A-Za-z0-9_-]{1,40}$/, 'TEST');
  const MEAL_ID = param('meal', 'pictameal:multi:mealId', /^[A-Za-z0-9_-]{1,20}$/, '');
  const PROGRESS_KEY = 'pictameal:multi:progress';

  /* ---------- state ---------- */
  let config = null;
  let session = null;      // { id, pid, next }
  let mealCfg = null;
  let meal = null;         // the running meal record-in-progress
  let dishes = [];
  let aid = null;          // 1 / 2 / 3 / null
  let selectedNo = null;   // the selected dish (all three Aids; kept when switching Aid)
  let tab = null;          // Aid 1 active tag: 'amount' | 'ing:i' | 'cooking' | 'other' | 'extra:oil' …
  let chatBusy = false;    // an Aid 2 / 3 message is waiting for the AI
  let finishing = false;   // 完成 is saving
  const CHAT_TIMEOUT_MS = 25000;
  const DETECT_TIMEOUT_MS = 60000;   // 一次 AI 辨識最多等多久 【待研究助理確認】
  const SIMILAR_TIMEOUT_MS = 25000;  // 相似食材最多等多久（伺服器自己 20 秒） 【待研究助理確認】
  const DETECT_TRIES = 2;            // 失敗或逾時自動重試 1 次
  // ?draft=fixed: 開發測試用舊的固定草稿（multi-config.json meals[].dishes），正式一律 AI 即時辨識
  const DRAFT_MODE = (() => { try { return new URLSearchParams(location.search).get('draft') === 'fixed' ? 'fixed' : 'ai'; } catch (e){ return 'ai'; } })();
  let voiceRaw = null;
  const nutritionCache = new Map();

  const nowIso = () => new Date().toISOString();
  const sec = (a, b) => (a && b ? Math.round((Date.parse(b) - Date.parse(a)) / 100) / 10 : null);
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  function circled(n){ return n >= 1 && n <= 20 ? String.fromCharCode(0x245F + n) : `(${n})`; }
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function logEvent(event, detail){
    if (!meal) return;
    meal.events.push({ event, at: nowIso(), t: sec(meal.times.startedAt, nowIso()), ...(aid ? { aid } : {}), ...(detail ? { detail } : {}) });
  }
  function show(name){
    document.querySelectorAll('.screen').forEach(s => { s.hidden = s.dataset.screen !== name; });
    logEvent('page_view', { page: name });
  }
  function toast(text, atTop){
    const t = $('mToast');
    t.textContent = text; t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { t.hidden = true; }, 2200);
    const foot = $('mDraftFoot');            // never over the buttons at the bottom of the 修改 screen
    t.style.top = atTop ? `${Math.round($('mDraftBody').getBoundingClientRect().top + 8)}px` : '';
    t.style.bottom = atTop ? 'auto' : foot.offsetHeight ? `${foot.offsetHeight + 14}px` : '';
  }
  // a question with buttons: buttons = [{ key, label, cls }]; dismiss = the key for a tap outside / Esc (none → must choose)
  function askBox(text, buttons, onChoice, dismiss){
    $('mToast').hidden = true;             // never over the question
    const back = document.createElement('div');
    back.className = 'sheet-backdrop ask-box';
    back.innerHTML = `<div class="sheet" role="alertdialog" aria-modal="true" aria-label="${esc(text)}"><h3>${esc(text)}</h3>
      <div class="sheet-actions">${buttons.map(b => `<button type="button" class="btn ${b.cls}" data-key="${b.key}">${esc(b.label)}</button>`).join('')}</div></div>`;
    let open = true;
    const close = key => { if (!open) return; open = false; back.remove(); document.removeEventListener('keydown', onKey); onChoice(key); };
    const onKey = e => { if (e.key === 'Escape' && dismiss) close(dismiss); };
    back.addEventListener('click', e => { const b = e.target.closest('[data-key]'); if (b) close(b.dataset.key); else if (e.target === back && dismiss) close(dismiss); });
    document.addEventListener('keydown', onKey);
    $('app').appendChild(back);
    back.querySelector('.btn').focus({ preventScroll: true });
  }

  /* ---------- config ---------- */
  async function loadConfig(){
    // ?photoset=private → the RA's own copy in multi-private/ (never in the repo)
    let usePrivate = false;
    try { usePrivate = new URLSearchParams(location.search).get('photoset') === 'private'; } catch (e){ /* */ }
    for (const url of usePrivate ? ['multi-private/multi-config.json', 'multi/multi-config.json'] : ['multi/multi-config.json']){
      try {
        const res = await fetch(url, { cache: 'no-cache' });
        if (!res.ok) continue;
        const c = await res.json();
        if (c && Array.isArray(c.meals) && c.meals.length){
          if (url.startsWith('multi-private/')) c.meals.forEach(m => { if (!/^(https?:|\/|multi)/.test(m.image)) m.image = 'multi-private/' + m.image; });
          return c;
        }
      } catch (e){ /* try the next */ }
    }
    return { meals: [], nameChoices: {} };
  }

  /* ---------- session progress (a reload resumes at the same meal) ---------- */
  function loadProgress(){
    try {
      const p = JSON.parse(localStorage.getItem(PROGRESS_KEY) || 'null');
      if (p && p.pid === PID && Number.isInteger(p.next) && typeof p.id === 'string') return p;
    } catch (e){ /* */ }
    return null;
  }
  function saveProgress(){ try { localStorage.setItem(PROGRESS_KEY, JSON.stringify(session)); } catch (e){ /* */ } }

  /* ---------- a dish ---------- */
  // raw = an AI draft dish (/api/multi/detect) or a fixed dev draft; pos = the fixed plate position { no, x, y }
  function draftDish(raw, no, pos){
    const category = raw.category === 'beverage' ? 'beverage' : 'food';
    const foodType = FD.normalizeFoodType(raw.foodType, category);
    const ings = (raw.ingredients || []).slice(0, MAX_INGREDIENTS).map(i => {
      const o = typeof i === 'string' ? { name: i } : (i || {});
      const unit = INGREDIENT_UNITS.includes(o.unit) ? o.unit : null;
      const amount = unit && Number(o.amount) > 0 ? Number(o.amount) : null;
      return { name: String(o.name || ''), amount, unit: amount != null ? unit : null, origin: 'draft', fromDraft: true, nut: null };
    }).filter(i => i.name);
    const d = {
      no, name: raw.name || '看不出來', category, foodType, x: pos ? pos.x : raw.x, y: pos ? pos.y : raw.y, onPhoto: true, origin: 'draft',
      related: pos && Array.isArray(pos.related) ? pos.related : null,
      cooking: category === 'beverage' ? null : (COOKING.includes(raw.cooking) ? raw.cooking : null),
      sweetness: category === 'beverage' && SWEETNESS.includes(raw.sweetness) ? raw.sweetness : null,
      ingredients: ings, leftover: null, leftoverGrams: null,
      extras: { oil: blankExtra(), salt: blankExtra(), sugar: blankExtra() },
      notes: []
    };
    d.draft = snapshot(d);
    return d;
  }
  function blankExtra(){ return { amount: null, unit: null, level: null }; }
  function snapshot(d){
    return { name: d.name, amountText: amountText(d), cooking: d.cooking, sweetness: d.sweetness || null,
      ingredients: d.ingredients.map(i => ({ name: i.name, amount: i.amount, unit: i.unit })), leftover: d.leftover, leftoverGrams: d.leftoverGrams,
      oil: extraText(d.extras.oil), salt: extraText(d.extras.salt), sugar: extraText(d.extras.sugar) };
  }
  function fmtNum(a){
    if (a == null) return '—';
    const whole = Math.floor(a + 1e-6);
    const rem = a - whole;
    if (Math.abs(rem - 0.5) < 0.01) return whole ? `${whole}½` : '½';
    return String(Math.round(a * 100) / 100);
  }
  const fmtAmount = (a, unit) => (a == null ? '未填' : `${fmtNum(a)} ${unit || ''}`.trim());
  // 份量 = 各食材自己的量（「番茄 1 份、蛋 1 顆」）
  const amountText = d => d.ingredients.map(ingText).join('、') || '—';
  function extraText(e){
    if (!e) return '';
    const parts = [];
    if (e.amount != null) parts.push(fmtAmount(e.amount, e.unit));
    if (e.level) parts.push(e.level);
    return parts.join('，');
  }
  const leftoverLabel = k => (LEFTOVER.find(l => l.key === k) || {}).label || '';
  const leftoverText = d => (d.leftoverGrams != null ? `剩下 ${d.leftoverGrams} 克` : leftoverLabel(d.leftover));
  const ingText = i => (i.amount == null ? i.name : `${i.name} ${fmtAmount(i.amount, i.unit)}`);

  /* (12/24) 顯示順序：dishes 永遠照 no 排，畫面（清單、總覽、照片外的菜）照 meal.order。
     刪掉的編號留在 order 裡（只是不顯示），接在它後面新增的菜才會在原來的位置。 */
  const orderedDishes = () => (meal && meal.order ? meal.order.map(no => dishes.find(d => d.no === no)).filter(Boolean) : dishes);
  const displayPosition = d => orderedDishes().indexOf(d) + 1 || null;

  /* ---------- corrections (one row per field change) ---------- */
  // the dish selected when the correction was made; for Aid 2 / 3 the one selected when the message was SENT
  let selOverride = null;
  function curSel(){
    if (selOverride) return selOverride;
    const d = dishes.find(x => x.no === selectedNo);
    return { no: d ? d.no : null, name: d ? d.name : null };
  }
  function addCorrection(d, field, from, to, via, extra){
    if (from === to) return null;
    const at = nowIso();
    const last = meal.corrections[meal.corrections.length - 1];
    // −／＋ taps in a row on the same field (same Aid, nothing else in between): one correction,
    // from = before the first tap, startAt = first tap, at = last tap
    if (via === 'tap' && extra && extra.stepper && last && last.stepper && last.via === 'tap' && last.aid === aid
        && last.dishNo === (d && d.no) && last.field === field && Date.parse(at) - Date.parse(last.at) < MERGE_MS
        && meal.lastActionSeq === last.seq){
      last.to = to; last.at = at; last.t = sec(meal.times.startedAt, at); last.taps = (last.taps || 1) + 1;
      last.netZero = last.from === last.to;   // kept (and flagged) so the dish's edit times stay true
      Object.assign(last, CAT.categorize(last));
      touchDish(d, at);
      return last;
    }
    const c = { seq: meal.corrections.length + 1, at, startAt: at, t: sec(meal.times.startedAt, at), aid, via,
      dishNo: d ? d.no : null, dishName: d ? d.name : null, dishDraftName: d && d.draft ? d.draft.name : null,
      field, from, to, selectedNo: curSel().no, selectedName: curSel().name, ...(extra || {}) };
    Object.assign(c, CAT.categorize(c));
    meal.corrections.push(c);
    meal.lastActionSeq = c.seq;
    touchDish(d, at);
    return c;
  }
  function touchDish(d, at){
    if (!d) return;
    d.firstEditAt = d.firstEditAt || at;
    d.lastEditAt = at;
    (d.aidsUsed = d.aidsUsed || []).includes(aid) || d.aidsUsed.push(aid);
  }

  /* ---------- nutrition: per ingredient (per unit from the backend × the ingredient's amount), summed × eaten share ---------- */
  function ingPayload(d, g, countUnit){
    const body = { name: g.name, category: d.category, foodType: d.category === 'beverage' ? 'beverage' : FD.guessFoodType(g.name, d.category), size: 'M' };
    if (d.cooking) body.cookingMethod = COOKING_TO_API[d.cooking] || d.cooking;
    if (d.category === 'beverage' && d.sweetness) body.sugar = SWEET_TO_API[d.sweetness];
    if (GRAM_LIKE.includes(g.unit) && g.amount != null) body.portionGrams = Math.round(g.amount);   // 毫升視同克
    else if (COUNT_UNITS.includes(g.unit) || countUnit){ body.count = 1; body.countUnit = countUnit || g.unit; }
    return body;
  }
  async function fetchNutrition(body){
    const key = JSON.stringify(body);
    if (nutritionCache.has(key)) return nutritionCache.get(key);
    const p = fetch(`${BACKEND_URL}/api/nutrition`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    }).then(r => r.json()).catch(() => ({ status: 'failed' }));
    nutritionCache.set(key, p);
    const out = await p;
    if (!['ok', 'none', 'needs-count', 'anomaly'].includes(out.status)) nutritionCache.delete(key);
    return out;
  }
  /* ---------- 食物資料庫（12/21 階段 4，multi/food-picker-ui）：只在伺服器，前端每次查少量 ---------- */
  const PK = window.FoodPicker || null;
  async function getJson(url, timeoutMs){
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs || 10000) : null;
    try {
      const res = await fetch(url, ctrl ? { signal: ctrl.signal } : {});
      if (!res.ok) throw new Error('http ' + res.status);
      return await res.json();
    } finally { if (timer) clearTimeout(timer); }
  }
  const BROWSE_KEYS = ['category', 'sub', 'detail'];
  // (12/28) the server left some database foods out (查詢上限, limited: true): ONE event per meal for the research
  // assistant — which calls and how many times, never a food name; nothing is shown to the participant
  function noteLimit(data, api, mealThen){
    if (!data || data.limited !== true || !meal || meal !== mealThen) return data;
    let e = meal.events.find(x => x.event === 'foods_limit_reached');
    if (!e){ logEvent('foods_limit_reached', { count: 0, apis: [] }); e = meal.events[meal.events.length - 1]; }
    e.detail.count += 1; e.detail.lastAt = nowIso();
    if (!e.detail.apis.includes(api)) e.detail.apis.push(api);
    return data;
  }
  const noted = (p, api) => { const m = meal; return p.then(data => noteLimit(data, api, m)); };
  const foodsApi = {
    search: q => noted(getJson(`${BACKEND_URL}/api/foods/search?q=${encodeURIComponent(q)}`), 'search'),
    categories: () => getJson(`${BACKEND_URL}/api/foods/categories`),
    browse: path => noted(getJson(`${BACKEND_URL}/api/foods/browse?` + path.slice(0, 3).map((v, i) => `${BROWSE_KEYS[i]}=${encodeURIComponent(v)}`).join('&')), 'browse')
  };
  const foodLite = f => (f ? { id: String(f.id), name: f.name, category: f.category || '', subCategory: f.subCategory || '', detailCategory: f.detailCategory || '',
    unit: f.unit, kcal: f.kcal, refWeightG: f.refWeightG == null ? null : f.refWeightG } : null);
  const basisOf = f => (f && PK ? PK.basisLabel(f) : '');
  function matchFrom(p){
    return { matchType: p.matchType, via: p.via, query: String(p.query || '').slice(0, 30), foodId: p.food ? String(p.food.id) : null,
      foodName: p.food ? p.food.name : null, basisLabel: p.basisLabel || null, at: nowIso() };
  }
  /* 單位（12/21 前測修正）：AI 草稿的數量和單位一律保留。對到資料庫的食物：
     單位按鈕 = 這類食物常用的單位（multi-config.json commonUnits）＋資料庫能換算的單位（README unitsFor）＋目前的單位；
     熱量：食物自己的單位直接算；其他單位用「單位換算表」（multi-config.json unitConversion）換成克／毫升（毫升視同克）；
     個、片、顆用資料庫的 refWeightG（每 100 克／毫升的食物沒有一個的重量 → 無法估算）。都不行 → 無法估算，數量照樣保留。 */
  const PIECE_UNITS = ['個', '片', '顆'];
  const UNMATCHED_UNITS = ['克', '份', '個', '片', '顆', '碗', '杯', '隻', '條'];
  const MEASURED_FOOD = { '公克(g)': '克', '毫升(c.c.)': '毫升' };
  const unitTable = () => (config && config.unitConversion) || {};
  const commonUnitsFor = (d, g) => {
    const cu = (config && config.commonUnits) || {};
    const type = d && d.category === 'beverage' ? 'beverage' : FD.guessFoodType(g ? g.name : '', d ? d.category : 'food');
    const list = Array.isArray(cu[type]) ? cu[type] : Array.isArray(cu.default) ? cu.default : [];
    return list.filter(u => typeof u === 'string' && u);
  };
  // a portion → { grams, conv }: 克／毫升 as they are, the table (杯、碗、盤、份、匙), or the food's weight of one 個／片／顆; null = cannot be converted
  const refOf = f => (f && Number(f.refWeightG) > 0 ? Number(f.refWeightG) : null);
  function unitGrams(unit, a, f){
    if (unit === '克' || unit === '毫升') return { grams: a, conv: 'g-ml' };
    const t = unitTable()[unit];
    if (t && typeof t === 'object'){
      const per = Number(t.g) > 0 ? Number(t.g) : Number(t.ml) > 0 ? Number(t.ml) : null;
      return per ? { grams: a * per, conv: 'table' } : null;
    }
    return PIECE_UNITS.includes(unit) && refOf(f) && !MEASURED_FOOD[f.unit] ? { grams: a * refOf(f), conv: 'refWeight' } : null;
  }
  // → { amount, unit, conv } in a unit /api/multi/kcal understands, or null (cannot be converted)
  // (food: another item than g.food — the similar food of a typed name, 12/24)
  function dbAmount(g, amount, food){
    const f = food || (g && g.food);
    const a = amount != null ? amount : g && g.amount;
    if (!f || !(a > 0) || !g.unit) return null;
    const own = (PK && PK.unitsFor(f)) || [];
    if (own.includes(g.unit)) return { amount: a, unit: g.unit, conv: 'own' };
    const measured = MEASURED_FOOD[f.unit] || null;
    const u = unitGrams(g.unit, a, f);
    if (!u) return null;
    const grams = round1(u.grams);
    if (measured) return { amount: grams, unit: measured, conv: u.conv };
    if (refOf(f)) return { amount: grams, unit: '克', conv: u.conv };
    return null;
  }
  const round1 = n => Math.round(n * 10) / 10;
  /* (12/28) 克數（論文 Table 6）— 只存在紀錄，畫面不顯示。和 dbAmount 同一套規則：食物自己的單位（1 碗）用它的參考重量，
     其他單位用 unitGrams；沒有份量、換算不了 → null（不猜）。basis：g-ml / table / refWeight / similar（用相似食材的參考重量：AI 找的，或使用者在搜尋畫面選「相似項目」估算的） */
  function ingGrams(g){
    if (!g || !(g.amount > 0) || !g.unit) return null;
    const similar = similarFood(g), f = g.food || similar;
    const own = !!f && !GRAM_LIKE.includes(g.unit) && ((PK && PK.unitsFor(f)) || []).includes(g.unit);
    const u = own ? (refOf(f) ? { grams: g.amount * refOf(f), conv: 'refWeight' } : null) : unitGrams(g.unit, g.amount, f);
    // otherUnit：選的是個／片／顆，資料庫食物是別的單位（一份、一碗的重量）→ 可能偏高，後台註明；數字不變
    return u ? { grams: round1(u.grams), ...(!own && u.conv === 'refWeight' ? { otherUnit: true } : {}), basis: u.conv === 'refWeight' && (similar || (g.match && g.match.matchType === 'estimate')) ? 'similar' : u.conv } : null;
  }
  // one ingredient that cannot be converted → no total for the dish
  const sumAll = list => (list.length && list.every(v => v != null) ? round1(list.reduce((a, b) => a + b, 0)) : null);
  const gramsState = list => (!list.length ? 'empty' : list.every(v => v != null) ? 'ok' : 'partial');
  /* AI 草稿的克數和熱量：草稿出現時就用那時的食材、份量、資料庫比對結果算（自己的一份拷貝），之後怎麼改都不影響。
     和畫面共用同一次查詢（fetchExact / fetchKcal / fetchNutrition 都有快取），不等它、不重畫。 */
  function startDraftCalc(d){
    const c = d.draftCalc = { status: 'pending', kcalStatus: 'pending', grams: null, kcal: null, ingredients: [] };
    const copy = { category: d.category, cooking: d.cooking, sweetness: d.sweetness, ingredients: d.ingredients.map(g => ({ name: g.name, amount: g.amount, unit: g.unit, food: null })) };
    (async () => {
      const names = [...new Set(copy.ingredients.map(g => g.name))];
      const m = names.length ? await fetchExact(names) : { ok: true, exact: {} };
      if (!m.ok){ c.status = c.kcalStatus = 'failed'; return; }      // not known what it would have matched
      if (m.limited) c.matchLimited = true;
      copy.ingredients.forEach(g => { g.food = PK ? foodLite(PK.pickPreferred(m.exact[g.name] || [])) : null; });
      c.ingredients = copy.ingredients.map(g => { const w = ingGrams(g);
        return { name: g.name, amount: g.amount, unit: g.unit, foodId: g.food ? g.food.id : null, foodName: g.food ? g.food.name : null, grams: w ? w.grams : null, basis: w ? w.basis : null, ...(w && w.otherUnit ? { otherUnit: true } : {}), kcal: null }; });
      const grams = c.ingredients.map(i => i.grams);
      c.grams = sumAll(grams); c.status = gramsState(grams);
      let failed = false;
      await Promise.all(copy.ingredients.map(async (g, i) => {
        if (g.amount == null) return;
        const conv = g.food ? dbAmount(g) : null;
        if (g.food && !conv) return;
        const nut = g.food ? await dbNut(copy, g, conv) : await aiNut(copy, g);
        if (nut.status === 'failed') failed = true;
        c.ingredients[i].kcal = ingKcal({ ...g, nut });
      }));
      const kcals = c.ingredients.map(i => i.kcal), total = sumAll(kcals);
      c.kcal = total == null ? null : Math.round(total);
      c.kcalStatus = failed ? 'failed' : gramsState(kcals);
    })().catch(() => { if (c.status === 'pending') c.status = 'failed'; c.kcalStatus = 'failed'; });
  }
  // the final record: what is on the screen now
  function finalGramsOf(d){
    const list = d.ingredients.map(g => (g.matchPending ? null : ingGrams(g)));
    const grams = list.map(w => (w ? w.grams : null)), total = sumAll(grams);
    const waiting = (g, k) => g.matchPending || (grams[k] == null && !g.food && g.amount != null && g.similar && g.similar.status === 'pending');
    return { list, total, status: d.ingredients.some(waiting) ? 'pending' : gramsState(grams),
      eaten: total == null ? null : round1(d.leftoverGrams != null ? Math.max(0, total - d.leftoverGrams) : total * eatenShare(d)) };
  }
  // exact names in the database → { ok, exact }; the same names asked at the same time share one request
  const exactAsking = new Map();
  function fetchExact(names){
    const key = JSON.stringify(names);
    if (exactAsking.has(key)) return exactAsking.get(key);
    const p = noted(postJson(`${BACKEND_URL}/api/foods/match`, { names }, 8000).then(({ res, data }) => (res.ok && data && data.exact
      ? { ok: true, exact: data.exact, limited: data.limited } : { ok: false })), 'match').catch(() => ({ ok: false }));
    exactAsking.set(key, p);
    p.then(() => exactAsking.delete(key));
    return p;
  }
  const allowedUnits = (g, d) => {
    // 沒對到資料庫：沿用原本 9 個單位（AI 推估只看得懂克、個…；盤、毫升、匙只給對到資料庫的食物）
    if (!g || !g.food || !PK) return g && g.unit && !UNMATCHED_UNITS.includes(g.unit) ? [g.unit, ...UNMATCHED_UNITS] : UNMATCHED_UNITS;
    const list = [...commonUnitsFor(d, g), ...((PK.unitsFor(g.food)) || [])];
    if (g.unit) list.unshift(g.unit);
    return [...new Set(list)];
  };
  const similarFood = g => (g && !g.food && g.similar && g.similar.status === 'ok' ? g.similar.food : null);
  const unitOk = g => g.unit == null || !(g.food || similarFood(g)) || dbAmount(g, 1, similarFood(g)) != null;
  // 名稱完全相同 → 自動確認（README 5.3：同名多筆用 pickPreferred，不問使用者）；每個食材只試一次
  async function autoMatch(pairs){
    const todo = pairs.filter(x => x.g && x.g.name && !x.g.match && !x.g.matchTried);
    if (!todo.length) return;
    todo.forEach(x => { x.g.matchTried = true; x.g.matchPending = true; x.sent = x.g.name; });
    let exact = {}, note = null;
    if (PK){
      const m = await fetchExact([...new Set(todo.map(x => x.g.name))]);
      note = !m.ok ? 'failed' : m.limited ? 'limited' : null;
      if (m.ok) exact = m.exact;                             // else: no match → AI estimate as before
    }
    todo.forEach(({ d, g, sent }) => {
      if (d.removed || g.name !== sent) return;             // deleted, or renamed meanwhile: the newer match answers for it
      g.matchPending = false;
      g.matchNote = note;                                   // back office only: the lookup failed / the foods quota left some out
      const pick = !g.match && PK ? PK.pickPreferred(exact[g.name] || []) : null;
      if (pick){
        g.food = foodLite(pick);
        g.match = { matchType: 'db', via: 'auto', query: g.name, foodId: String(pick.id), foodName: pick.name, basisLabel: basisOf(pick), at: nowIso() };
        if (meal && dishes.includes(d)) logEvent('food_auto_matched', { no: d.no, name: g.name, foodId: String(pick.id) });
      }
      updateIngNut(d, g);
    });
    renderAll();
  }
  const kcalCache = new Map();
  async function fetchKcal(body){
    const key = JSON.stringify(body);
    if (kcalCache.has(key)) return kcalCache.get(key);
    const p = noted(postJson(`${BACKEND_URL}/api/multi/kcal`, body, 10000).then(({ res, data }) => (res.ok && data ? data : { status: 'failed' })), 'kcal').catch(() => ({ status: 'failed' }));
    kcalCache.set(key, p);
    const out = await p;
    if (out.status === 'failed') kcalCache.delete(key);
    return out;
  }
  // calories of one ingredient of dish d → what is kept in g.nut (also used for the draft's own copy)
  async function dbNut(d, g, conv){
    const foodId = g.food.id;           // g.food may be gone when the answer comes (renamed meanwhile)
    const r = await fetchKcal({ foodId, amount: conv.amount, unit: conv.unit,
      cooking: d.category === 'beverage' || !d.cooking ? null : (COOKING_TO_API[d.cooking] || d.cooking) });
    // kcalAmount / kcalUnit / unitConv: what the calculation really used (e.g. 1 杯 → 240 克 by the table)
    const used = { kcalAmount: conv.amount, kcalUnit: conv.unit, unitConv: conv.conv };
    return r.status === 'ok'
      ? { status: 'ok', source: 'db', foodId, total: r.kcal, foodKcal: r.foodKcal, oilKcal: r.oilKcal, servings: r.servings, ...used }
      : { status: r.status || 'failed', source: 'db', foodId, ...used };
  }
  async function aiNut(d, g){
    let r = await fetchNutrition(ingPayload(d, g));
    if (r.status === 'needs-count') r = await fetchNutrition(ingPayload(d, g, r.countUnit || '個'));
    return r.status === 'ok'
      ? { status: 'ok', perUnitKcal: r.kcal, matchedName: r.matchedName || null, source: r.source || null, match: r.match || null, estimate: 'ai' }
      : { status: r.status || 'failed', estimate: 'ai' };
  }
  async function updateIngNut(d, g){
    if (g.food || (g.similar && g.similar.forName !== g.name)) g.similar = null;   // matched / renamed: the old similar food is gone
    if (d.removed || g.matchPending) return;              // deleted; or autoMatch calls back when it knows
    const token = (g.nutToken || 0) + 1;
    g.nutToken = token;
    // 對到資料庫：README 第 9 節第 3 點的算法（後端 /api/multi/kcal，用油沿用三組規則）
    if (g.food){
      const conv = g.amount == null ? null : dbAmount(g);
      if (!conv){ g.nut = { status: g.amount == null ? 'no-amount' : 'no-unit', source: 'db', foodId: g.food.id }; renderAll(); return; }
      g.nut = { status: 'loading' };
      const nut = await dbNut(d, g, conv);
      if (g.nutToken !== token) return;
      g.nut = nut;
      renderAll();
      return;
    }
    // 自己輸入的名稱：沒有熱量資料（README）
    if (g.match && g.match.matchType === 'free'){ await updateSimilar(d, g, token, { status: 'free' }); return; }
    // 沒對到資料庫（AI 草稿、語音／對話說的名稱）：沿用原本的 AI 推估
    g.nut = { status: 'loading' };
    const nut = await aiNut(d, g);
    if (g.nutToken !== token) return;
    // 使用者說出的食材，現有推估找不到資料 → 相似食材；AI 草稿原本的食材不找
    if (nut.status === 'none' && g.saidByUser){ await updateSimilar(d, g, token, { status: 'none', estimate: 'ai' }); return; }
    g.nut = nut;
    renderAll();
  }
  /* (12/24) 自己輸入／說出、資料庫沒有的食材：AI 從資料庫選一個最相似的（/api/multi/similar），熱量由 /api/multi/kcal 用資料庫數字算。
     存在 g.similar（不寫進 g.food / g.match）；畫面只顯示熱量和「AI 估算」，不顯示是哪個食材。
     不算「計算中」：不擋操作、不擋「完成」（來不及的存成 pending）。 */
  const SIMILAR_TRIES = 2;       // a failed one is asked again at the next change of this ingredient, once
  async function updateSimilar(d, g, token, base){
    if (g.similar && g.similar.forName !== g.name) g.similar = null;
    const s = g.similar;
    g.nut = { ...base };
    if (!s || (s.status === 'failed' && s.tries < SIMILAR_TRIES)) askSimilar(d, g, s ? s.tries + 1 : 1);
    if (s && s.status === 'ok' && g.amount != null){
      const conv = dbAmount(g, null, s.food);
      if (!conv) g.nut = { ...base, similarKcal: 'no-unit' };
      else {
        g.nut = { ...base, similarKcal: 'loading' };
        renderAll();
        const r = await fetchKcal({ foodId: s.foodId, amount: conv.amount, unit: conv.unit,
          cooking: d.category === 'beverage' || !d.cooking ? null : (COOKING_TO_API[d.cooking] || d.cooking) });
        if (g.nutToken !== token || d.removed) return;
        const used = { kcalAmount: conv.amount, kcalUnit: conv.unit, unitConv: conv.conv };
        g.nut = r.status === 'ok' ? { status: 'ok', source: 'similar', total: r.kcal, foodKcal: r.foodKcal, oilKcal: r.oilKcal, servings: r.servings, ...used }
          : { ...base, similarKcal: r.status || 'failed' };
      }
    }
    renderAll();
  }
  async function askSimilar(d, g, tries){
    const forName = g.name, mine = g.similar = { status: 'pending', forName, foodId: null, foodName: null, tries };
    const t0 = performance.now();
    let out = { status: 'failed', reason: 'network' };
    try {
      const image = await photoDataUrl(mealCfg.image), mealThen = meal;
      const { res, data } = await postJson(`${BACKEND_URL}/api/multi/similar`, { name: forName, dishName: d.name,
        others: d.ingredients.filter(x => x !== g).map(x => x.name), image }, SIMILAR_TIMEOUT_MS);
      noteLimit(data, 'similar', mealThen);
      if (res.ok && data && data.status === 'ok' && data.food && data.food.id && data.food.unit) out = data;
      else if (res.ok && data && data.status === 'none') out = { status: 'none' };
      else out = { status: 'failed', reason: (res.ok && data && data.reason) || `http ${res.status}` };
    } catch (err){ out.reason = err && err.name === 'AbortError' ? 'timeout' : 'network'; }
    // deleted, renamed or the meal is over: the answer is dropped
    if (g.similar !== mine || g.name !== forName || d.removed || !dishes.includes(d) || !d.ingredients.includes(g)) return;
    Object.assign(mine, { status: out.status, latencyMs: Math.round(performance.now() - t0) }, out.status === 'ok'
      ? { foodId: String(out.food.id), foodName: out.food.name, food: { id: String(out.food.id), name: out.food.name, unit: out.food.unit, refWeightG: out.food.refWeightG == null ? null : out.food.refWeightG } }
      : out.status === 'failed' ? { reason: String(out.reason || '').slice(0, 40) } : {});
    logEvent('similar_food', { no: d.no, name: forName, status: mine.status, ...(mine.foodId ? { foodId: mine.foodId } : {}), ...(mine.reason ? { reason: mine.reason } : {}) });
    if (mine.status === 'ok') updateIngNut(d, g); else renderAll();
  }
  function updateNutrition(d, onlyIng){
    const list = onlyIng ? [onlyIng] : d.ingredients;
    const fresh = list.filter(g => !g.match && !g.matchTried);
    list.filter(g => !fresh.includes(g)).forEach(g => updateIngNut(d, g));
    if (fresh.length) autoMatch(fresh.map(g => ({ d, g })));
    renderAll();
  }
  // 吃了多少：四個選項，或「剩下 __ 克」（只有所有食材都用克、都有量時才能扣，否則只記錄）
  function gramsTotal(d){
    if (!d.ingredients.length || d.ingredients.some(g => g.unit !== '克' || g.amount == null)) return null;   // 毫升 is not 克
    return d.ingredients.reduce((a, g) => a + g.amount, 0);
  }
  function eatenShare(d){
    if (d.leftoverGrams != null){
      const total = gramsTotal(d);
      return total ? Math.max(0, (total - d.leftoverGrams) / total) : 1;
    }
    const l = LEFTOVER.find(x => x.key === d.leftover); return l ? l.eaten : 1;
  }
  const leftoverApplied = d => d.leftoverGrams == null || gramsTotal(d) != null;
  const ingKcal = g => (!g.nut || g.nut.status !== 'ok' ? null : g.nut.total != null ? g.nut.total
    : g.amount != null ? g.nut.perUnitKcal * (GRAM_LIKE.includes(g.unit) ? 1 : g.amount) : null);
  function kcalInfo(d){
    const loading = d.ingredients.some(g => g.matchPending || (g.nut && g.nut.status === 'loading'));
    const known = d.ingredients.map(ingKcal).filter(v => v != null);
    return { loading, kcal: known.length ? Math.round(known.reduce((a, b) => a + b, 0) * eatenShare(d)) : null,
      missing: d.ingredients.length - known.length,
      similar: d.ingredients.some(g => g.nut && g.nut.source === 'similar' && ingKcal(g) != null),
      waiting: d.ingredients.some(g => g.similar && !g.food && ((g.similar.status === 'pending' && g.amount != null) || (g.nut && g.nut.similarKcal === 'loading'))) };
  }
  const kcalOf = d => kcalInfo(d).kcal;
  function kcalHtml(d){
    const k = kcalInfo(d);
    if (k.loading) return '<span class="kcal muted">計算中…</span>';
    if (k.kcal == null) return `<span class="kcal muted">${k.waiting ? '估算中…' : '無法估算'}</span>`;
    return `<span class="kcal">${k.kcal} kcal${k.missing ? '<small class="kcal-part">（部分）</small>' : ''}${k.similar ? '<small class="kcal-ai">AI 估算</small>' : ''}</span>`;
  }
  function totalHtml(){
    const known = dishes.map(kcalOf).filter(v => v != null);
    const loading = dishes.some(d => kcalInfo(d).loading);
    if (!dishes.length) return '';
    if (loading && !known.length) return '<span>整餐熱量</span><b>…</b>';
    return `<span>整餐熱量</span><b>${known.reduce((a, b) => a + b, 0)}</b><span>kcal（估算值）</span>`;
  }

  /* ---------- start → meals ---------- */
  $('mStartBtn').addEventListener('click', () => {
    session = loadProgress() || { id: 'ms-' + uid(), pid: PID, next: 0 };
    if (session.next >= config.meals.length){ finishSession(); return; }   // a new pid (?pid=…) starts a new round
    saveProgress();
    startMeal();
  });

  function startMeal(){
    mealCfg = config.meals[session.next];
    if (!mealCfg){ finishSession(); return; }
    aid = null; selectedNo = null; tab = null;
    stopVoice();
    chatBusy = false;
    meal = {
      id: 'mm-' + uid(),
      times: { startedAt: nowIso() },
      corrections: [], aidSwitches: [], messages: [], events: [], dwell: {}, suggestions: {}, askedCount: 0, aiModel: null,
      aiDraft: { mode: DRAFT_MODE, status: 'loading', attempts: [] }, editDone: [],
      order: [], maxNo: 0, deletedDishes: []     // (12/24) display order, the highest number ever used, dishes deleted by the participant
    };
    input.value = ''; input.style.height = 'auto';   // words not sent in the last meal never carry over
    dishes = [];
    meal.draft = [];
    $('mPhotoTitle').textContent = mealCfg.label || '';
    $('mMealStep').textContent = `${session.next + 1} / ${config.meals.length}`;
    $('mMealPhoto').src = mealCfg.image;
    $('mPhotoImg').src = mealCfg.image;
    $('mChatLog').innerHTML = '';
    $('mFillLog').innerHTML = '';
    show('photo');
    logEvent('meal_started', { mealKind: mealCfg.kind, index: session.next });
    if (DRAFT_MODE === 'fixed') setDraft((mealCfg.dishes || []), null);
    else runDetect();
  }
  // fixed plate positions (numbered left → right, top row first); a config without positions uses its dishes' x / y
  const positionsOf = m => (Array.isArray(m.positions) && m.positions.length ? m.positions
    : (m.dishes || []).map((d, i) => ({ no: i + 1, x: d.x, y: d.y }))).map((p, i) => ({ ...p, related: ((m.dishes || [])[i] || {}).related || null }));
  function setDraft(list, info){
    const pos = positionsOf(mealCfg);
    dishes = pos.map((p, i) => draftDish(list.find(x => Number(x.no) === p.no) || (info ? {} : list[i]) || {}, p.no, p));
    meal.draft = dishes.map(d => ({ no: d.no, ...d.draft }));
    meal.order = dishes.map(d => d.no);
    meal.maxNo = Math.max(0, ...meal.order);
    meal.aiDraft.status = 'ok';
    meal.times.aiDraftAt = nowIso();
    logEvent('ai_draft_ready', { mode: meal.aiDraft.mode, dishes: dishes.length });
    dishes.forEach(d => { updateNutrition(d); startDraftCalc(d); });
    renderAll();
  }

  /* ---------- AI 即時草稿：照片 + 固定位置 → /api/multi/detect（失敗自動重試 1 次） ---------- */
  const photoCache = new Map();
  function photoDataUrl(src){
    if (photoCache.has(src)) return photoCache.get(src);
    const p = new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => reject(new Error('photo-load'));
      img.src = src;
    });
    photoCache.set(src, p);
    p.catch(() => photoCache.delete(src));
    return p;
  }
  async function runDetect(manual){
    const mealNow = meal;
    const ad = meal.aiDraft;
    ad.status = 'loading';
    ad.startedAt = ad.startedAt || nowIso();
    if (manual){ ad.manualRetries = (ad.manualRetries || 0) + 1; logEvent('ai_draft_retry_pressed'); }
    renderAll();
    for (let i = 0; i < DETECT_TRIES; i++){
      const at = nowIso();
      const t0 = performance.now();
      const attempt = { startAt: at, ok: false };
      ad.attempts.push(attempt);
      logEvent('ai_draft_requested', { attempt: ad.attempts.length });
      try {
        const image = await photoDataUrl(mealCfg.image);
        const positions = positionsOf(mealCfg).map(p => ({ no: p.no, x: p.x, y: p.y }));
        const { res, data } = await postJson(`${BACKEND_URL}/api/multi/detect`, { image, positions }, DETECT_TIMEOUT_MS);
        if (meal !== mealNow) return;
        if (!res.ok || !data || !Array.isArray(data.dishes)) throw new Error((data && data.error) || `http ${res.status}`);
        attempt.ok = true;
        attempt.sec = Math.round((performance.now() - t0) / 100) / 10;
        attempt.serverMs = typeof data.latencyMs === 'number' ? data.latencyMs : null;
        Object.assign(ad, { model: data.model || null, raw: typeof data.raw === 'string' ? data.raw.slice(0, 4500) : '', sec: attempt.sec,
          retries: ad.attempts.length - 1, doneAt: nowIso() });
        ad.totalSec = sec(ad.startedAt, ad.doneAt);
        setDraft(data.dishes, data);
        return;
      } catch (err){
        if (meal !== mealNow) return;
        attempt.sec = Math.round((performance.now() - t0) / 100) / 10;
        attempt.reason = String(err && err.name === 'AbortError' ? 'timeout' : (err && err.message) || err).slice(0, 80);
        logEvent('ai_draft_failed', { attempt: ad.attempts.length, reason: attempt.reason });
      }
    }
    ad.status = 'failed';
    ad.retries = ad.attempts.length - 1;
    renderAll();
  }

  $('mPhotoNextBtn').addEventListener('click', () => {
    meal.times.overviewAt = meal.times.overviewAt || nowIso();
    logEvent('photo_next');
    openOverview();
  });
  $('mDetectRetryBtn').addEventListener('click', () => { if (meal && meal.aiDraft.status === 'failed') runDetect(true); });

  /* ---------- 總覽 ---------- */
  function openOverview(){
    const visited = !!meal.times.draftEnteredAt;
    $('mOverviewStep').textContent = mealCfg.label || '';
    $('mOverviewNextBtn').textContent = visited ? '完成' : '下一步';
    $('mOverviewEditBtn').hidden = !visited;
    renderOverview();
    show('overview');
  }
  function renderOverview(){
    const st = meal ? meal.aiDraft.status : 'ok';
    $('mDetectStatus').hidden = st === 'ok';
    $('mDetectLoading').hidden = st !== 'loading';
    $('mDetectFailed').hidden = st !== 'failed';
    $('mOverviewNextBtn').disabled = st !== 'ok' || finishing;
    $('mOverviewList').hidden = st !== 'ok';
    $('mOverviewTotal').hidden = st !== 'ok';
    const oi = $('mOverviewImg');
    if (mealCfg && mealCfg.image && oi.getAttribute('src') !== mealCfg.image) oi.src = mealCfg.image;
    const oo = $('mOverviewOverlay');
    oo.innerHTML = dishes.filter(d => d.onPhoto && d.x != null)
      .map(d => `<span class="marker marker-static" style="left:${d.x}%;top:${d.y}%">${numHtml(d, d.firstEditAt ? 'done' : 'on')}</span>`).join('');
    $('mOverviewTotal').innerHTML = totalHtml();
    $('mOverviewList').innerHTML = orderedDishes().map(d => {
      const tg = fieldTagger(d);
      const ex = EXTRAS.map(e => extraText(d.extras[e.key]) ? `${e.label} ${extraText(d.extras[e.key])}` : '').filter(Boolean).join('、');
      return `<article class="saved-dish">
        <div class="saved-head">${numHtml(d, d.firstEditAt ? 'done' : 'on')}<b class="dish-name">${esc(d.name)}${d.onPhoto ? '' : ' <small class="added-mark">（補充）</small>'}</b>${modTag(d)}${kcalHtml(d)}</div>
        <dl class="ov">
          <dt>食材</dt><dd>${esc(amountText(d))} ${tg('ing')}</dd>
          <dt>吃多少</dt><dd>${esc(leftoverText(d) || leftoverLabel('none'))} ${tg('left')}</dd>
          ${d.category === 'beverage' ? `<dt>甜度</dt><dd>${esc(d.sweetness || '未填')} ${tg('cook')}</dd>` : `<dt>烹調</dt><dd>${esc(d.cooking || '—')} ${tg('cook')}</dd>`}
          ${ex ? `<dt>其他</dt><dd>${esc(ex)} ${tg('other')}</dd>` : ''}
          ${d.notes.length ? `<dt>備註</dt><dd>${esc(d.notes.join('；'))} ${tg('note')}</dd>` : ''}
        </dl></article>`;
    }).join('');
  }
  $('mOverviewNextBtn').addEventListener('click', () => {
    if (!meal.times.draftEnteredAt){ enterDraft(); return; }
    finishMeal();
  });
  $('mOverviewEditBtn').addEventListener('click', () => { if (finishing) return; logEvent('overview_edit_again'); enterDraft(); });

  /* ---------- D ---------- */
  function enterDraft(){
    if (finishing) return;
    const first = !meal.times.draftEnteredAt;
    meal.times.draftEnteredAt = meal.times.draftEnteredAt || nowIso();
    $('mDraftTitle').textContent = mealCfg.label || '這一餐';
    if (first){ setAid(null); }
    else setAid(aid);
    if (aid === 1 && selectedNo != null) meal.dwellStart = { no: selectedNo, at: Date.now() };
    show('draft');
    renderDraft();
  }
  // 「完成修改」（三個修改畫面最下方，或對話裡「要完成修改嗎？」→ 完成修改）→ 回到總覽，再按「完成」存檔
  function editDone(how){
    if (chatBusy){ toast('AI 還在整理上一句，請稍等一下'); return; }
    stopVoice();
    stopDwell();
    dropPending('edit-done');
    const at = nowIso();
    meal.editDone.push({ at, t: sec(meal.times.startedAt, at), aid, how });
    logEvent('edit_done', { how, corrections: meal.corrections.length });
    openOverview();
  }
  $('mEditDoneBtn').addEventListener('click', () => { if (chatBusy) editDone('button'); else checkUnsent(() => editDone('button')); });
  // (12/24) 語音打字輸入／對話：輸入框還有字 → 先問。事件只記字數，不記內容
  function checkUnsent(finish){
    const length = aid === 2 || aid === 3 ? input.value.trim().length : 0;
    if (!length){ finish(); return; }
    const heard = voiceRaw;                  // the words may come from the microphone: keep that when they are sent
    stopVoice();
    voiceRaw = heard;
    logEvent('unsent_prompt_shown', { length });
    askBox('還有一句沒送出', [{ key: 'send', label: '送出這句', cls: 'btn-primary' }, { key: 'finish', label: '直接完成', cls: 'btn-outline' }], choice => {
      logEvent('unsent_prompt_choice', { choice, length });
      if (choice === 'send') send(); else finish();
    });
  }
  $('mNextMealBtn').addEventListener('click', () => {
    if (!session || session.next >= config.meals.length){ finishSession(); return; }
    startMeal();
  });
  $('mBackOverviewBtn').addEventListener('click', () => {
    stopDwell();
    logEvent('back_to_overview');
    openOverview();
  });
  $('mEditBtn').addEventListener('click', () => {
    logEvent('edit_pressed');
    $('mEditStart').hidden = true;
    $('mAidPick').hidden = false;
  });
  document.querySelectorAll('.aid-big, .aid-tab').forEach(b => b.addEventListener('click', () => {
    const next = Number(b.dataset.aid);
    if (next === aid) return;
    switchAid(next, b.classList.contains('aid-tab') ? 'switch' : 'pick');
  }));
  function switchAid(next, how){
    const at = nowIso();
    meal.aidSwitches.push({ at, t: sec(meal.times.startedAt, at), from: aid, to: next, how });
    logEvent('aid_selected', { from: aid, to: next, how });
    meal.lastActionSeq = null;
    stopVoice();
    stopDwell();
    setAid(next);
    if (next === 1 && selectedNo != null) meal.dwellStart = { no: selectedNo, at: Date.now() };
    renderDraft();
  }
  function setAid(next){
    aid = next;
    const draft = document.querySelector('[data-screen="draft"]');
    draft.dataset.aid = next || '';
    $('mAidSwitch').hidden = !next;
    $('mBackOverviewBtn').hidden = !!next;            // 修改中：用最下方的「完成修改」回到總覽
    $('mEditDoneBtn').hidden = !next;
    $('mAidHint').hidden = !(next === 2 || next === 3);
    $('mAidHint').textContent = next === 2 ? '說一句，直接填入' : next === 3 ? '和 AI 對話，確認後更新' : '';
    $('mFillLog').hidden = next !== 2 || !$('mFillLog').children.length;
    document.querySelectorAll('.aid-tab').forEach(t => {
      t.classList.toggle('is-on', Number(t.dataset.aid) === next);
      t.setAttribute('aria-selected', Number(t.dataset.aid) === next ? 'true' : 'false');
    });
    $('mEditStart').hidden = !!next;
    $('mAidPick').hidden = true;
    $('mAid1Hint').hidden = next !== 1;
    $('mTagCard').hidden = next !== 1 || selectedNo == null;
    $('mChatLog').hidden = next !== 3;
    $('mChatFoot').hidden = !(next === 2 || next === 3);
    updateChatPlaceholder();
    renderSuggestions(next === 3 ? ((meal.suggestions || {})[3] || []) : []);   // 選項按鈕只有對話（Aid 3）
  }

  // 選定菜之後，輸入框提示改成「說出或打出 ① 炒麵要怎麼改」
  function updateChatPlaceholder(){
    const d = selected();
    // 例子只用三餐都沒有的食物（不能提示答案）
    $('mChatInput').placeholder = d ? `說出或打出 ${circled(d.no)} ${d.name}要怎麼改${aid === 2 ? '，例如：改菜名、換食材、改份量' : ''}`
      : aid === 2 ? '說出或打出要改什麼，例如：玉米換成青豆、湯只喝一半' : '跟 AI 說哪裡要改';
    $('mChatInput').rows = $('mChatInput').placeholder.length > 15 ? 2 : 1;   // a long placeholder is never cut off
  }
  function renderDraft(){
    const ov = $('mOverlay');
    ov.innerHTML = '';
    dishes.filter(d => d.onPhoto && d.x != null).forEach(d => {
      const m = document.createElement('button');
      m.type = 'button';
      m.className = 'marker' + (d.no === selectedNo && aid ? ' is-on' : '') + (d.firstEditAt ? ' is-done' : '') + (aid ? '' : ' marker-static');
      if (!aid) m.tabIndex = -1;
      m.style.left = `${d.x}%`;
      m.style.top = `${d.y}%`;
      m.setAttribute('aria-label', `${d.no} ${d.name}`);
      m.innerHTML = `${numHtml(d)}<span class="label">${esc(d.name)}</span>`;
      m.addEventListener('click', () => onMarker(d, 'photo'));
      ov.appendChild(m);
    });
    const extra = orderedDishes().filter(d => !d.onPhoto || d.x == null);
    $('mExtraDishes').hidden = aid !== 1 || !extra.length;
    $('mExtraDishes').innerHTML = extra.map(d => `<button type="button" class="tag tag-extra${d.no === selectedNo ? ' is-on' : ''}${isNew(d)}" data-no="${d.no}">${numHtml(d)} ${esc(d.name)}${modTag(d)}</button>`).join('');
    $('mExtraDishes').querySelectorAll('[data-no]').forEach(b => b.addEventListener('click', () => onMarker(dishes.find(x => x.no === Number(b.dataset.no)), 'list')));
    const list = $('mDishList');
    list.hidden = aid === 1;
    list.innerHTML = orderedDishes().map(d => !aid ? draftRowHtml(d) : `<li class="dish-row${d.no === selectedNo ? ' is-on' : ''}${isNew(d)}" data-no="${d.no}">
      ${numHtml(d)}
      <span class="name">${esc(d.name)}${d.onPhoto ? '' : ' <small class="added-mark">（補充）</small>'}${modTag(d)}
        <small class="ings">${esc(amountText(d))}${d.cooking ? `・${esc(d.cooking)}` : ''}${d.sweetness ? `・${esc(d.sweetness)}` : ''}${leftoverText(d) ? `・${esc(leftoverText(d))}` : ''}${EXTRAS.map(e => extraText(d.extras[e.key]) ? `・${e.label} ${esc(extraText(d.extras[e.key]))}` : '').join('')}${d.plate ? `・盤子${esc(d.plate)}` : ''}</small></span>
      ${kcalHtml(d)}${canRemove(d) ? `<button type="button" class="dish-del" data-del="${d.no}" aria-label="刪除${esc(d.name)}">刪除</button>` : ''}</li>`).join('');
    list.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); askRemoveDish(dishes.find(x => x.no === Number(b.dataset.del))); }));
    list.querySelectorAll('.dish-row').forEach(li => li.addEventListener('click', () => { const x = dishes.find(y => y.no === Number(li.dataset.no)); if (x) onMarker(x, 'list'); }));
    updateChatPlaceholder();
    if (aid === 1) renderTagCard();
  }
  // 按「修改」之前的清單：每個欄位標「推測」（灰）或「已修改」（綠），跟總覽頁一樣
  function draftRowHtml(d){
    const tg = fieldTagger(d);
    const cook = d.category === 'beverage' ? `甜度 ${esc(d.sweetness || '未填')} ${tg('cook')}` : `烹調 ${esc(d.cooking || '—')} ${tg('cook')}`;
    return `<li class="dish-row dish-row-draft" data-no="${d.no}">${numHtml(d)}
      <span class="name">${esc(d.name)}${d.onPhoto ? '' : ' <small class="added-mark">（補充）</small>'}${modTag(d)}
        <small class="ings">食材 ${esc(amountText(d))} ${tg('ing')}</small>
        <small class="ings">${cook}・${esc(leftoverText(d) || leftoverLabel('none'))} ${tg('left')}</small></span>
      ${kcalHtml(d)}</li>`;
  }
  function renderAll(){
    if (!document.querySelector('[data-screen="draft"]').hidden) renderDraft();
    if (!document.querySelector('[data-screen="overview"]').hidden) renderOverview();
  }

  /* ---------- Aid 1: tag card ---------- */
  function onMarker(d, how){
    if (!aid){
      toast('請先按「修改」，選擇修改的方式');
      return;
    }
    selectDish(d.no === selectedNo ? null : d, how || 'photo', d);
    if (aid !== 1 && window.matchMedia && window.matchMedia('(pointer: fine)').matches) input.focus({ preventScroll: true });
  }
  // select a dish (null = unselect). how: photo / list / added (a dish just added → selected automatically)
  function selectDish(d, how, tapped){
    stopDwell();
    meal.lastActionSeq = null;
    selectedNo = d ? d.no : null;
    tab = d && d.ingredients.length ? 'ing:0' : null;   // 打開一道菜：直接打開第一個食材標籤
    const ref = d || tapped;
    if (ref){
      logEvent('dish_selected', { no: ref.no, selected: selectedNo != null, ...(how === 'added' ? { auto: true } : {}) });
      // (12/20) every selection, in any Aid: which dish, its name, how, when (event time + aid)
      logEvent('select_dish', { no: ref.no, name: ref.name, selected: selectedNo != null, via: how });
    }
    if (aid === 1 && selectedNo != null) meal.dwellStart = { no: selectedNo, at: Date.now() };
    $('mTagCard').hidden = aid !== 1 || selectedNo == null;
    renderDraft();
    if (aid === 1 && selectedNo != null && how !== 'added') requestAnimationFrame(() => $('mTagCard').scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  }
  function stopDwell(){
    const s = meal && meal.dwellStart;
    if (!s) return;
    meal.dwell[s.no] = Math.round(((meal.dwell[s.no] || 0) + (Date.now() - s.at) / 1000) * 10) / 10;
    meal.dwellStart = null;
  }
  const selected = () => dishes.find(d => d.no === selectedNo) || null;
  // 編號狀態：正在修改（選定）= 實心紫；改過 = 綠；還沒改（AI 草稿）= 空心
  // 按「修改」之前（D 畫面）和總覽一樣：實心紫＝未改、綠＝改過（不可點）
  // 選中：改過 → 綠色＋紫色外框（done-on）；沒改過 → 實心紫色（on）。沒選中：改過 → 綠色；沒改過 → 空心
  const numState = d => (d.no === selectedNo && aid ? (d.firstEditAt ? 'done-on' : 'on') : d.firstEditAt ? 'done' : aid ? 'draft' : 'on');
  const numHtml = (d, st) => `<span class="num st-${st || numState(d)}">${d.no}</span>`;
  const modTag = d => (d.firstEditAt ? ' <small class="mod-tag">已修改</small>' : '');
  // 總覽：每個欄位改過 → 已修改，沒改 → 推測（依這道菜的修正紀錄）
  const FIELD_GROUP = f => (f === 'name' ? 'name' : f === 'leftover' ? 'left' : f === 'cooking' || f === 'sweetness' ? 'cook'
    : f === 'amount' || f.startsWith('ingredient') || f === 'ratio' ? 'ing' : f === 'note' ? 'note' : f === 'dish-add' ? 'all'
    : f === 'oil' || f === 'salt' || f === 'sugar' || f === 'plate' ? 'other' : '');
  function fieldTagger(d){
    const mod = new Set(meal.corrections.filter(c => c.dishNo === d.no).map(c => FIELD_GROUP(String(c.field))));
    return g => (mod.has(g) || mod.has('all') ? '<span class="fs fs-mod">已修改</span>' : '<span class="fs fs-guess">推測</span>');
  }

  /* 一道菜由上到下：(1) 菜名＋改菜名＋食材量摘要 (2) 標籤卡：食材 → ＋新增食材 → 烹調 → 其他 (3) 吃了多少 */
  function renderTagCard(){
    const d = selected();
    const card = $('mTagCard');
    card.hidden = !d;
    if (!d) return;
    if (tab == null || (tab.startsWith('ing:') && !d.ingredients[Number(tab.slice(4))])) tab = d.ingredients.length ? 'ing:0' : (d.category === 'beverage' ? 'sweet' : 'cooking');
    // keep what is being typed in 「剩下 __ 克」 when the card re-renders (e.g. a calorie answer arrives)
    const typing = document.activeElement && document.activeElement.id === 'mLeftGrams' ? document.activeElement.value : null;
    const ingTabs = d.ingredients.map((g, i) => `<button type="button" class="tag${tab === 'ing:' + i ? ' is-on' : ''}" data-tab="ing:${i}" aria-label="${esc(g.name)}，${g.food ? '已確認' : '還沒確認'}">${esc(g.name)}<i class="mk ${g.food ? 'ok' : 'no'}" aria-hidden="true"></i></button>`).join('');
    const isOther = tab === 'other' || (tab || '').startsWith('extra:');
    const gramsOk = gramsTotal(d) != null;
    card.innerHTML = `
      <div class="tc-top">
        <div class="tc-name">${numHtml(d, 'on')}<span class="tc-title">${esc(d.name)}</span><button type="button" class="tc-rename" data-act="rename-dish">改菜名</button></div>
        <div class="tc-sum"><span>${esc(amountText(d))}</span>${kcalHtml(d)}</div>
      </div>
      <div class="tc-tags">
        ${ingTabs}
        ${d.ingredients.length < MAX_INGREDIENTS ? '<button type="button" class="tag tag-add" data-act="add-ing">＋ 新增食材</button>' : ''}
        ${d.category === 'beverage'
          ? `<button type="button" class="tag tag-cook${tab === 'sweet' ? ' is-on' : ''}" data-tab="sweet">甜度${d.sweetness ? `：${esc(d.sweetness)}` : ''}</button>`
          : `<button type="button" class="tag tag-cook${tab === 'cooking' ? ' is-on' : ''}" data-tab="cooking">烹調${d.cooking ? `：${esc(d.cooking)}` : ''}</button>`}
        <button type="button" class="tag tag-other${isOther ? ' is-on' : ''}" data-tab="other">其他</button>
      </div>
      <div class="tc-body${isOther ? ' has-side' : ''}">
        ${isOther ? `<div class="tc-side">${EXTRAS.map(e => `<button type="button" class="side-tag${tab === 'extra:' + e.key ? ' is-on' : ''}" data-tab="extra:${e.key}">${e.label}${extraText(d.extras[e.key]) ? '<i></i>' : ''}</button>`).join('')}</div>` : ''}
        <div class="tc-panel">${panelHtml(d)}</div>
      </div>
      <div class="tc-eat">
        <p class="tc-eat-q">這道菜吃了多少？</p>
        <div class="tc-left" role="group" aria-label="這道菜吃了多少？">
          ${LEFTOVER.map(l => `<button type="button" class="left-btn${d.leftover === l.key && d.leftoverGrams == null ? ' is-on' : ''}" data-left="${l.key}">${l.label}</button>`).join('')}
        </div>
        <label class="eat-grams${d.leftoverGrams != null ? ' is-on' : ''}">或 剩下
          <input id="mLeftGrams" type="number" inputmode="numeric" min="1" max="2000" step="1" placeholder="__" value="${d.leftoverGrams != null ? d.leftoverGrams : ''}"> 克</label>
        ${d.leftoverGrams != null && !gramsOk ? '<p class="eat-note">（食材不是都用「克」，熱量照全部吃完算，只記錄剩下的克數）</p>' : ''}
      </div>
      ${canRemove(d) ? '<button type="button" class="clear-btn remove-btn remove-dish-btn" data-act="remove-dish">刪除這道菜</button>' : ''}`;
    card.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => {
      if (b.dataset.tab === tab) return;          // the open tag stays open (never an empty card)
      tab = b.dataset.tab;
      meal.lastActionSeq = null;
      logEvent('tag_opened', { no: d.no, tab });
      renderTagCard();
    }));
    const renameIng = card.querySelector('[data-act="rename-ing"]');
    if (renameIng) renameIng.addEventListener('click', () => openPicker('rename-ing', d, Number(renameIng.dataset.i)));
    const renameDish = card.querySelector('[data-act="rename-dish"]');
    if (renameDish) renameDish.addEventListener('click', () => openPicker('rename-dish', d));
    const addIng = card.querySelector('[data-act="add-ing"]');
    if (addIng) addIng.addEventListener('click', () => openPicker('add-ing', d));
    const removeBtn = card.querySelector('[data-act="remove-dish"]');
    if (removeBtn) removeBtn.addEventListener('click', () => askRemoveDish(d));
    card.querySelectorAll('[data-left]').forEach(b => b.addEventListener('click', () => {
      const before = leftoverText(d);
      const on = d.leftover === b.dataset.left && d.leftoverGrams == null;
      d.leftover = on ? null : b.dataset.left;
      d.leftoverGrams = null;
      addCorrection(d, 'leftover', before, leftoverText(d), 'tap');
      meal.lastActionSeq = null;
      renderAll();
    }));
    const gi = card.querySelector('#mLeftGrams');
    if (typing != null){ gi.value = typing; gi.focus(); }
    gi.addEventListener('keydown', e => { if (e.key === 'Enter'){ e.preventDefault(); gi.blur(); } });
    gi.addEventListener('change', () => {
      const n = Math.round(Number(gi.value));
      const v = gi.value.trim() === '' || !Number.isFinite(n) || n < 1 ? null : Math.min(2000, n);
      if (v === d.leftoverGrams) return;
      const before = leftoverText(d);
      d.leftoverGrams = v;
      if (v != null) d.leftover = null;
      addCorrection(d, 'leftover', before, leftoverText(d), 'typed', { leftoverGrams: v });
      meal.lastActionSeq = null;
      renderAll();
    });
    card.querySelectorAll('[data-step]').forEach(b => b.addEventListener('click', () => step(d, Number(b.dataset.step))));
    card.querySelectorAll('[data-unit]').forEach(b => b.addEventListener('click', () => setUnit(d, b.dataset.unit)));
    card.querySelectorAll('[data-clear]').forEach(b => b.addEventListener('click', () => clearValue(d)));
    card.querySelectorAll('[data-remove-ing]').forEach(b => b.addEventListener('click', () => removeIngredient(d, Number(b.dataset.removeIng), 'tap')));
    card.querySelectorAll('[data-sweet]').forEach(b => b.addEventListener('click', () => {
      const before = d.sweetness || '';
      d.sweetness = b.dataset.sweet;
      if (addCorrection(d, 'sweetness', before, d.sweetness, 'tap')) updateNutrition(d);
      meal.lastActionSeq = null;
      renderAll();
    }));
    card.querySelectorAll('[data-cook]').forEach(b => b.addEventListener('click', () => {
      const before = d.cooking || '';
      d.cooking = b.dataset.cook;
      if (addCorrection(d, 'cooking', before, d.cooking, 'tap')) updateNutrition(d);
      renderAll();
    }));
  }
  // 拿掉一個食材（點選的「拿掉這個食材」、Aid 2/3 的 removeIngredient）
  function removeIngredient(d, i, via, extra){
    const g = d.ingredients[i];
    if (!g) return null;
    d.ingredients.splice(i, 1);
    const c = addCorrection(d, 'ingredient-remove', ingText(g), '', via, { ingredient: g.name, ingredientOrigin: g.fromDraft ? 'draft' : 'user', ...(extra || {}) });
    logEvent('ingredient_removed', { no: d.no, name: g.name, via });
    if (aid === 1 && tab && tab.startsWith('ing:')) tab = d.ingredients.length ? `ing:${Math.min(i, d.ingredients.length - 1)}` : null;
    meal.lastActionSeq = null;
    renderAll();
    return c;
  }
  // what the active tag edits: { get, set, units, label, field }
  function target(d){
    if ((tab || '').startsWith('ing:')){
      const g = d.ingredients[Number(tab.slice(4))];
      if (!g) return null;
      return { field: `ingredient:${g.name}`, label: `${g.name} 的量`, value: g.amount, unit: g.unit, units: allowedUnits(g, d), min: MIN_AMOUNT, ing: g,
        set: (v, u) => { g.amount = v; g.unit = u; } };
    }
    if ((tab || '').startsWith('extra:')){
      const key = tab.slice(6);
      const e = d.extras[key];
      const meta = EXTRAS.find(x => x.key === key);
      return { field: key, label: `${meta.label}`, value: e.amount, unit: e.unit, units: meta.units, min: MIN_AMOUNT, level: e.level,
        set: (v, u) => { e.amount = v; e.unit = u; } };
    }
    return null;
  }
  function panelHtml(d){
    if (tab === 'sweet'){
      return `<p class="tc-label">甜度</p><div class="units">${SWEETNESS.map(c => `<button type="button" class="unit-btn${d.sweetness === c ? ' is-on' : ''}" data-sweet="${c}">${c}</button>`).join('')}</div>`;
    }
    if (tab === 'cooking'){
      return `<p class="tc-label">烹調方式</p><div class="units">${COOKING.map(c => `<button type="button" class="unit-btn${d.cooking === c ? ' is-on' : ''}" data-cook="${c}">${c}</button>`).join('')}</div>`;
    }
    if (tab === 'other') return '<p class="tc-hint">點左邊的「油、鹽、糖」修改。</p>';
    const t = target(d);
    if (!t) return '<p class="tc-hint">這道菜還沒有食材，請按「＋ 新增食材」。</p>';
    const unitFallback = t.unit || null;
    const g = t.ing;
    const badUnit = g && g.amount != null && !unitOk(g);
    return `${g ? ingStatusHtml(d, g) : ''}<p class="tc-label">${esc(t.label)}${t.level ? `<span class="level">${esc(t.level)}</span>` : ''}</p>
      <div class="stepper">
        <button type="button" class="step-btn" data-step="-1" aria-label="減少"${t.value == null || t.value <= stepOf(t.unit) + 1e-6 ? ' disabled' : ''}>−</button>
        <span class="amount">${t.value == null ? '未填' : esc(fmtNum(t.value))}${badUnit && !t.units.includes(g.unit) ? `<small> ${esc(g.unit)}</small>` : ''}</span>
        <button type="button" class="step-btn" data-step="1" aria-label="增加"${t.value != null && t.value >= maxOf(t.unit) ? ' disabled' : ''}>＋</button>
      </div>
      <div class="units">${t.units.map(u => `<button type="button" class="unit-btn${unitFallback === u ? ' is-on' : ''}" data-unit="${esc(u)}">${esc(u)}</button>`).join('')}</div>
      ${badUnit ? `<p class="ing-unit-hint">「${esc(g.unit)}」換算不了熱量，可以改選其他單位</p>` : ''}
      <div class="tc-panel-foot">
        ${t.value != null ? '<button type="button" class="clear-btn" data-clear="1">清除數量</button>' : ''}
        ${t.ing ? `<button type="button" class="clear-btn remove-btn" data-remove-ing="${d.ingredients.indexOf(t.ing)}"${d.ingredients.length <= 1 ? ' disabled' : ''}>拿掉這個食材</button>` : ''}
      </div>`;
  }
  // 食材分頁上方：資料庫對應的狀態＋改菜名（README 5.2：已對到 → 較輕的「名稱不對？改菜名」）
  function ingStatusHtml(d, g){
    const m = g.match;
    let stat = '', cls = '';
    if (g.food && m && m.matchType === 'estimate'){ stat = `以「${g.food.name}」估算・${g.food.category}・${basisOf(g.food)}`; cls = 'est'; }
    else if (g.food){ stat = `✓ 已確認・${g.food.category}・${basisOf(g.food)}`; cls = 'ok'; }
    else if (g.similar && !g.matchPending){
      const st = g.similar.status, has = ingKcal(g) != null;
      stat = has ? 'AI 估算' : st === 'pending' || (g.nut && g.nut.similarKcal === 'loading') ? '熱量估算中…'
        : st === 'ok' && g.amount == null ? '填上份量後，熱量由 AI 估算' : m && m.matchType === 'free' ? '自己輸入，沒有熱量資料' : '沒有熱量資料';
      cls = has ? 'est' : 'no';
    }
    else if (m && m.matchType === 'free'){ stat = '自己輸入，沒有熱量資料'; cls = 'no'; }
    else if (g.matchPending){ stat = '查詢食物資料庫…'; cls = 'no'; }
    else { stat = '還沒對到食物資料庫，熱量是推估'; cls = 'no'; }
    return `<div class="ing-status"><span class="ing-stat ${cls}">${esc(stat)}</span>
      <button type="button" class="tc-btn${g.food ? '' : ' is-main'}" data-act="rename-ing" data-i="${d.ingredients.indexOf(g)}">${g.food ? '名稱不對？改食材' : '改食材'}</button></div>`;
  }
  function step(d, dir){
    const t = target(d);
    if (!t) return;
    const before = targetText(d, t);
    const unit = t.unit || t.units[0];
    const st = stepOf(unit);
    let v = t.value == null ? (dir > 0 ? st : null) : Math.round((t.value + dir * st) / st) * st;
    if (v == null) return;
    v = Math.min(maxOf(unit), Math.max(st, v));
    t.set(v, unit);
    const after = targetText(d, target(d));
    if (addCorrection(d, t.field, before, after, 'tap', { stepper: true }) && t.ing) updateNutrition(d, t.ing);
    renderAll();
  }
  function setUnit(d, u){
    const t = target(d);
    if (!t) return;
    const before = targetText(d, t);
    // never invent a number: no value → only the unit; to / from 克 the old number means nothing → 未填
    // 克 ↔ 毫升 or 克 ↔ 份 …: a different kind of unit → 未填 (never carry a number across)
    const kind = x => (x === '克' || x === '毫升' ? x : 'count');
    const keep = t.value != null && kind(u) === kind(t.unit);
    t.set(keep ? t.value : null, u);
    const after = targetText(d, target(d));
    if (addCorrection(d, t.field, before, after, 'tap', { unitOnly: keep }) && t.ing) updateNutrition(d, t.ing);
    meal.lastActionSeq = null;
    renderAll();
  }
  function clearValue(d){
    const t = target(d);
    if (!t) return;
    const before = targetText(d, t);
    t.set(null, t.unit);
    if (addCorrection(d, t.field, before, '', 'tap', { cleared: true }) && t.ing) updateNutrition(d, t.ing);
    meal.lastActionSeq = null;
    renderAll();
  }
  const maxOf = unit => (GRAM_LIKE.includes(unit) ? 2000 : MAX_AMOUNT);
  function targetText(d, t){
    if (t.field.startsWith('ingredient:')){ const g = d.ingredients.find(x => `ingredient:${x.name}` === t.field); return g && g.amount != null ? fmtAmount(g.amount, g.unit) : ''; }
    return d.extras[t.field] && d.extras[t.field].amount != null ? fmtAmount(d.extras[t.field].amount, d.extras[t.field].unit) : '';
  }

  /* 點選模式（12/21 階段 4）：改菜名（只改一個食材）、＋ 新增食材、＋ 新增菜色 — 同一個食物資料庫搜尋畫面
     （multi/food-picker-ui，README）。名稱完全對得上的食材已自動確認；找不到可用相似項目估算或自己輸入的名稱。 */
  const cleanName = t => String(t || '').replace(/[\u0000-\u001f]/g, '').replace(/\s+/g, '').slice(0, 20);
  const isDrinkFood = f => !!f && /飲料|飲品|茶|咖啡|果汁/.test(`${f.category}${f.subCategory}`);
  /* 換食材／改食材時菜名跟著改（Aid 1／2／3 同一規則，12/21 前測）：
     菜名裡有舊食材名 → 那段換成新名（炒泡麵 → 炒烏龍麵、苦瓜炒鹹蛋 → 苦瓜炒蛋），記一筆菜名修正 renameScope 'dish-follow'；
     只有一樣食材、菜名裡沒有舊名 → 菜名改成新食材名（同 PR #36，'dish+ingredient'）；其他情況菜名不動。
     這一筆是系統改的，不是使用者改的 → systemAuto（只有這裡會寫；舊紀錄靠 dishNameFrom 認，別的地方不要寫這個欄位）。 */
  function followDishName(d, from, to, via, extra){
    if (!d || !from || !to || from === to) return null;
    const before = d.name;
    let after = null, scope = null;
    if (before.includes(from)){ after = before.replace(from, to).slice(0, 40); scope = 'dish-follow'; }   // first match only
    else if (d.ingredients.length === 1){ after = to; scope = 'dish+ingredient'; }
    if (!after || after === before) return null;
    d.name = after; d.nameMatch = null;
    return addCorrection(d, 'name', before, after, via, { ...(extra || {}), renameScope: scope, dishNameFrom: before, dishNameTo: after, ingredientFrom: from, ingredient: to, systemAuto: true });
  }
  let pickerOpen = false;
  function openPicker(scope, d, i){
    if (aid !== 1 || !PK || pickerOpen) return;
    // 改菜名（菜卡最上面）：只有一樣食材 → 菜名和食材一起改；混合菜 → 只改整道菜名（食材、熱量不變，一定可以用自己輸入的）
    // 改食材（食材分頁）：只改那一個食材
    const mode = scope === 'rename-ing' ? 'ingredient' : scope === 'rename-dish' ? (d && d.ingredients.length === 1 ? 'single' : 'dish') : null;
    if (mode === 'single') i = 0;
    const g = (mode === 'ingredient' || mode === 'single') && d ? d.ingredients[i] : null;
    if ((mode === 'ingredient' || mode === 'single') && !g) return;
    if (mode === 'dish' && !d) return;
    const free = q => `直接加入我輸入的「${q}」`;
    const freeHint = '資料庫沒有的食物，熱量由 AI 估算';
    const cfg = mode === 'ingredient' ? { title: '改食材', currentName: g.name, suggestions: [g.name], freeHint }
      : mode === 'single' ? { title: '改菜名', currentName: g.name, suggestions: [g.name], freeHint }
      : mode === 'dish' ? { title: '改菜名', currentName: d.name, suggestions: [], freeLabel: q => `直接用我輸入的「${q}」`,
          freeHint: '只改菜名，食材和熱量不變', dbHint: '只改菜名，食材和熱量不變' }
      : scope === 'add-ing' ? { title: '加一個食材', currentName: '', emptyCurrent: `加進 ${circled(d.no)} ${d.name}`, suggestions: [], confirmVerb: '加入', freeLabel: free, freeHint }
      : { title: '新增菜色', currentName: '', emptyCurrent: '照片上沒有標出的菜，在這裡找', suggestions: [], confirmVerb: '加入', freeLabel: free, freeHint };
    pickerOpen = true;
    meal.lastActionSeq = null;
    logEvent('picker_opened', { scope, ...(mode ? { renameScope: mode } : {}), ...(d ? { no: d.no } : {}), ...(g ? { name: g.name } : mode === 'dish' ? { name: d.name } : {}) });
    const app = $('app');
    app.setAttribute('aria-hidden', 'true');
    const done = () => { pickerOpen = false; app.removeAttribute('aria-hidden'); };
    try {
      PK.open({ root: document.body, api: foodsApi, ...cfg,
        context: { scope, mode, no: d ? d.no : null, index: g ? i : null, anchorNo: scope === 'add-dish' ? selectedNo : null, name: g ? g.name : mode === 'dish' ? d.name : null },
        onCancel: () => { done(); logEvent('picker_cancelled', { scope, ...(d ? { no: d.no } : {}) }); },
        onConfirm: p => { done(); onPicked(p); } });
    } catch (e){ done(); toast('搜尋畫面打不開，請再按一次'); }
  }
  function onPicked(p){
    if (!meal) return;
    const c = p.context || {};
    const name = cleanName(p.name);
    if (!name) return;
    const d = c.no != null ? dishes.find(x => x.no === c.no) : null;
    const m = matchFrom(p);
    // what the back-office keeps for every confirm (README 第 6 節): matchType, via, query, foodId
    const mx = { matchType: m.matchType, matchVia: m.via, matchQuery: m.query, foodId: m.foodId, foodName: m.foodName };
    // every confirm leaves one food_picked (also when the name stays — no correction then — or when it is not applied)
    const logPick = more => logEvent('food_picked', { scope: c.scope, ...(d ? { no: d.no } : {}), name, ...mx, ...more });
    const via = m.matchType === 'free' ? 'typed' : 'list';
    if (c.mode === 'dish'){
      // 混合菜：只改整道菜名；食材、份量、熱量都不動
      if (!d || d.name !== c.name){ logPick({ applied: false, reason: 'changed-meanwhile', renameScope: 'dish' }); return; }
      const before = d.name;
      d.name = name;
      d.nameMatch = { ...mx };
      if (name !== before) addCorrection(d, 'name', before, name, via, { renameScope: 'dish', ...mx });
      logPick({ applied: true, renameScope: 'dish', changed: name !== before, from: before });
      meal.lastActionSeq = null;
      toast(name === before ? `「${name}」沒有改` : `菜名改成「${name}」`);
      renderAll();
      return;
    }
    if (c.mode === 'single' || c.mode === 'ingredient'){
      const g = d && d.ingredients[c.index];
      if (!g || g.name !== c.name){ logPick({ applied: false, reason: 'changed-meanwhile' }); return; }
      if (d.ingredients.some((x, k) => k !== c.index && x.name === name)){ logPick({ applied: false, reason: 'duplicate' }); toast('已經有這個食材了'); return; }
      const foodIdBefore = g.food ? g.food.id : null;
      const single = c.mode === 'single' && d.ingredients.length === 1;
      const renameScope = single ? 'dish+ingredient' : 'ingredient';
      const beforeIng = ingText(g), beforeDish = d.name, beforeAmt = g.amount != null ? fmtAmount(g.amount, g.unit) : '';
      g.name = name; g.food = foodLite(p.food); g.match = m; g.matchTried = true; g.matchPending = false; g.matchNote = null;
      // 12/21 前測：份量（數量＋單位）一律保留；換算不了的單位只是算不出熱量，由使用者自己改單位
      const unitBad = g.unit != null && !unitOk(g);
      if (single) d.name = name;                       // 單一食物的菜：改菜名 = 菜名和食材一起改
      const extra = { ingredientFrom: c.name, ingredient: name, renameScope, ...mx };
      // 菜名本來就是這個名稱、只有食材變了 → 記食材那一列（和語音打字、對話同一規則）；食材也沒變（只是確認）→ 不記
      if (single && beforeDish === name){
        if (name !== c.name) addCorrection(d, 'ingredient-rename', beforeIng, ingText(g), via, { ...extra, renameScope: 'ingredient' });
      } else if (single) addCorrection(d, 'name', beforeDish, d.name, via, extra);
      else {
        addCorrection(d, 'ingredient-rename', beforeIng, ingText(g), via, extra);
        followDishName(d, c.name, name, via);          // 改食材：菜名裡有舊食材名就一起換（菜名修正不帶食材的資料庫比對資訊）
      }
      logPick({ applied: true, renameScope, changed: name !== c.name, from: c.name, foodIdBefore, foodIdAfter: m.foodId, amountKept: beforeAmt || null, ...(unitBad ? { unitNotConvertible: g.unit } : {}) });
      meal.lastActionSeq = null;
      toast(unitBad ? `「${g.unit}」換算不了熱量，可以改選其他單位`
        : m.matchType === 'estimate' ? `「${name}」以「${m.foodName}」的熱量估算`
        : name === c.name ? `「${name}」已確認` : `已改成「${name}」`);
      updateIngNut(d, g);
      renderAll();
      return;
    }
    const by = { aid: 1, via, pick: m.via };
    if (c.scope === 'add-ing'){
      if (!d){ logPick({ applied: false, reason: 'no-dish' }); return; }
      if (d.ingredients.some(x => x.name === name)){ logPick({ applied: false, reason: 'duplicate' }); toast('已經有這個食材了'); return; }
      if (d.ingredients.length >= MAX_INGREDIENTS){ logPick({ applied: false, reason: 'full' }); toast(`一道菜最多 ${MAX_INGREDIENTS} 樣食材`); return; }
      logPick({ applied: true });
      addIngredient(d, name, null, null, via, by, mx, p);
      tab = `ing:${d.ingredients.length - 1}`;     // 新增後直接調這個食材的量
    } else {
      logPick({ applied: true });
      const nd = addDish({ name, category: isDrinkFood(p.food) ? 'beverage' : 'food' }, via, by, mx, p, c.anchorNo);
      delete nd.addCorrection;
      selectDish(nd, 'added');
      announceAdded([nd]);
    }
    renderAll();
  }
  $('mAddDishBtn').addEventListener('click', () => openPicker('add-dish'));
  // shared by 點選 and Aid 2 / 3
  // pick = the food-picker payload (點選); otherwise the name is matched to the database automatically
  function setPicked(g, pick){ if (pick){ g.food = foodLite(pick.food); g.match = matchFrom(pick); g.matchTried = true; } }
  function addIngredient(d, name, amount, unit, via, by, extra, pick){
    const before = d.ingredients.map(ingText).join('、');
    const g = { name, amount: amount != null ? amount : null, unit: amount != null && INGREDIENT_UNITS.includes(unit) ? unit : null, origin: 'user', addedBy: by, saidByUser: !pick, nut: null };
    if (g.amount != null && !g.unit) g.amount = null;
    setPicked(g, pick);
    d.ingredients.push(g);
    const c = addCorrection(d, 'ingredient-add', before, d.ingredients.map(ingText).join('、'), via,
      { ingredient: name, addedAid: by.aid, addedVia: by.via, ...(by.more ? { moreUsed: true } : {}), ...(extra || {}) });
    logEvent('ingredient_added', { no: d.no, name, aid: by.aid, via: by.via });
    updateNutrition(d, g);
    return c;
  }
  // anchorNo: the dish the new one is shown right under (none → the end); its number is always a new one
  function addDish(o, via, by, extra, pick, anchorNo){
    const no = meal.maxNo + 1;               // a deleted dish's number is never used again
    meal.maxNo = no;
    const at = anchorNo != null ? meal.order.indexOf(anchorNo) : -1;
    if (at >= 0) meal.order.splice(at + 1, 0, no); else meal.order.push(no);
    const category = o.category === 'beverage' ? 'beverage' : 'food';
    const foodType = FD.guessFoodType(o.name, category);
    const amt = o.amount != null && INGREDIENT_UNITS.includes(o.unit) ? o.amount : null;
    const nd = { no, name: o.name, category, foodType, onPhoto: false, origin: 'user', x: null, y: null, addedBy: by,
      cooking: category === 'beverage' ? null : (COOKING.includes(o.cooking) ? o.cooking : null),
      ingredients: [{ name: o.name, amount: amt, unit: amt != null ? o.unit : null, origin: 'user', addedBy: by, saidByUser: !pick, nut: null }],
      leftover: null, leftoverGrams: null, sweetness: null,
      extras: { oil: blankExtra(), salt: blankExtra(), sugar: blankExtra() }, notes: [], draft: null };
    setPicked(nd.ingredients[0], pick);
    dishes.push(nd);
    const c = addCorrection(nd, 'dish-add', '', `${nd.name}${amt != null ? ' ' + fmtAmount(amt, nd.ingredients[0].unit) : ''}`, via,
      { addedAid: by.aid, addedVia: by.via, ...(by.more ? { moreUsed: true } : {}), ...(extra || {}) });
    nd.addCorrection = c;
    logEvent('dish_added', { no, name: nd.name, aid: by.aid, via: by.via });
    updateNutrition(nd);
    return nd;
  }
  // (12/24) after an add, in every Aid: scroll to the new dish, light it up for about 2 s, say what was added
  const NEW_MS = 2000;
  let newNos = [];
  const isNew = d => (newNos.includes(d.no) ? ' is-new' : '');
  function announceAdded(list){
    if (!list.length) return;
    newNos = list.map(d => d.no);
    clearTimeout(announceAdded.timer);
    announceAdded.timer = setTimeout(() => { newNos = []; document.querySelectorAll('.is-new').forEach(el => el.classList.remove('is-new')); }, NEW_MS);
    toast(`已新增 ${list.map(d => `${circled(d.no)} ${d.name}`).join('、')}`, aid !== 1);     // the list: on top, so it never covers the new row
    renderAll();
    // two frames later: after the other scrolls of this answer (the 「已填入」 line, the tag card)
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const el = (aid === 1 ? $('mExtraDishes') : $('mDishList')).querySelector(`[data-no="${list[0].no}"]`);
      if (el) el.scrollIntoView({ block: aid === 1 ? 'start' : 'center', behavior: 'smooth' });
    }));
  }
  /* (12/24) 刪除整道菜：只限受測者自己新增的（origin 'user'）；AI 辨識的菜不能刪 */
  const canRemove = d => !!d && d.origin === 'user' && !d.removed;
  function askRemoveDish(d){
    if (!canRemove(d) || !dishes.includes(d)) return;
    meal.lastActionSeq = null;
    logEvent('dish_remove_asked', { no: d.no, name: d.name });
    askBox(`要刪除「${d.name}」嗎？`, [{ key: 'remove', label: '刪除', cls: 'btn-danger' }, { key: 'cancel', label: '取消', cls: 'btn-outline' }], choice => {
      if (choice !== 'remove'){ logEvent('dish_remove_cancelled', { no: d.no, name: d.name }); return; }
      if (removeDish(d, 'tap')) toast(`已刪除 ${circled(d.no)} ${d.name}`);
    }, 'cancel');
  }
  // the dish-add correction stays; the dish itself is kept in record.deletedDishes
  function removeDish(d, via, extra){
    if (!canRemove(d) || !dishes.includes(d)) return null;
    if (meal.dwellStart && meal.dwellStart.no === d.no) stopDwell();
    const position = displayPosition(d);
    const c = addCorrection(d, 'dish-remove', d.name, '', via, extra);
    logEvent('dish_removed', { no: d.no, name: d.name, via });
    meal.deletedDishes.push(JSON.parse(JSON.stringify({ ...dishRecord(d), displayPosition: position, deletedAt: c.at, deletedAid: aid, deletedVia: via })));
    d.removed = true;
    const p = meal.pendingConfirm;           // a proposal about this dish can no longer be applied
    if (p && (p.ops || []).some(o => o.no === d.no)){
      dropPending('dish-removed');
      if (p.ops.some(o => o.no !== d.no)) toast('剛才的更新已取消，請再說一次', true);
    }
    d.ingredients.forEach(g => { g.nutToken = (g.nutToken || 0) + 1; });   // a calorie answer still on its way is dropped
    dishes = dishes.filter(x => x !== d);
    if (selectedNo === d.no){
      selectedNo = null; tab = null;
      meal.suggestions = {}; renderSuggestions([]);   // the option buttons were about this dish
      $('mTagCard').hidden = true;
    }
    meal.lastActionSeq = null;
    renderAll();
    return c;
  }

  /* ---------- Aid 2 / Aid 3: voice + typing + AI option buttons ---------- */
  const input = $('mChatInput');
  input.addEventListener('input', () => {
    const log = $('mDraftBody'), atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 24;
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 110) + 'px';
    if (atEnd) log.scrollTop = log.scrollHeight;      // the AI's last question stays visible
  });
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing){ e.preventDefault(); send(); }
  });
  $('mSendBtn').addEventListener('click', () => send());

  // Aid 3 only: chat bubbles (the AI's with an avatar)
  function addMessage(role, text, opts = {}){
    const row = document.createElement('div');
    row.className = `msg-row msg-row-${role}`;
    if (role === 'ai') row.innerHTML = '<span class="ai-avatar" aria-hidden="true">AI</span>';
    const el = document.createElement('div');
    el.className = `msg msg-${role}${opts.waiting ? ' is-waiting' : ''}`;
    el.innerHTML = opts.waiting ? '<span class="dots"><i></i><i></i><i></i></span> 正在整理' : esc(text);
    row.appendChild(el);
    $('mChatLog').appendChild(row);
    el.row = row;
    requestAnimationFrame(() => { row.scrollIntoView({ block: 'end' }); });
    return el;
  }
  // Aid 2 only: one line per sentence above the dish list (「已填入：…」), no bubbles
  function addFillLine(text, cls){
    const el = document.createElement('p');
    el.className = `fill-line${cls ? ' ' + cls : ''}`;
    el.innerHTML = cls === 'is-waiting' ? '<span class="dots"><i></i><i></i><i></i></span> 正在填入…' : esc(text);
    $('mFillLog').appendChild(el);
    // only the last 3 lines stay on screen (the record keeps every message) — the list must stay visible at 390×700
    const log = $('mFillLog');
    while (log.children.length > 3) log.removeChild(log.firstElementChild);
    log.hidden = aid !== 2;
    requestAnimationFrame(() => { el.scrollIntoView({ block: 'nearest' }); });
    return el;
  }
  function renderSuggestions(list){
    const row = $('mSuggest');
    row.innerHTML = '';
    (list || []).slice(0, 3).forEach(s => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'quick-btn'; b.textContent = s;
      b.addEventListener('click', () => { if (!chatBusy) send(s, 'suggestion'); });
      row.appendChild(b);
    });
    row.hidden = !row.children.length;
    setBusy();
  }
  function setBusy(){
    ['mSendBtn', 'mMicBtn'].forEach(id => { $(id).disabled = chatBusy; });
    input.disabled = chatBusy;
    $('mSuggest').querySelectorAll('button').forEach(b => { b.disabled = chatBusy; });
  }

  function chatDish(d){
    return { no: d.no, name: d.name, category: d.category, foodType: d.foodType, onPhoto: d.onPhoto, userAdded: d.origin === 'user',
      cooking: d.cooking, ingredients: d.ingredients.map(i => ({ name: i.name, amount: i.amount, unit: i.unit })),
      leftover: d.leftover, leftoverGrams: d.leftoverGrams, oil: extraText(d.extras.oil), salt: extraText(d.extras.salt), sugar: extraText(d.extras.sugar),
      sweetness: d.sweetness || null, plate: d.plate || '', notes: d.notes };
  }
  // the old three-group-compatible request, used only while /api/multi/chat is not deployed yet
  function legacyDish(d){
    return {
      no: d.no, name: d.name, category: d.category, foodType: d.foodType, onPhoto: d.onPhoto,
      fields: { size: 'M', cookingMethod: d.cooking ? (COOKING_TO_API[d.cooking] || d.cooking) : null, sugar: null, salt: null, seasonings: null,
        portionGrams: null },
      fieldSource: { size: 'user', cookingMethod: 'default', sugar: 'default', salt: 'default', seasonings: 'default' },
      notes: d.notes.concat(d.ingredients.length ? [`食材:${d.ingredients.map(i => i.name).join('、')}`] : []),
      count: null, aiCount: null, countUnit: null, countable: false, countConfirmed: false, countAsked: true
    };
  }
  async function postJson(url, body, timeoutMs){
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs || CHAT_TIMEOUT_MS) : null;
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), ...(ctrl ? { signal: ctrl.signal } : {}) });
      let data = null;
      try { data = await res.json(); } catch (e){ data = null; }
      return { res, data };
    } finally { if (timer) clearTimeout(timer); }
  }
  async function askAI(sentAid, text, noDone){
    const history = meal.messages.filter(m => m.aid === sentAid && !m.failed).slice(-13, -1).map(m => ({ role: m.role === 'ai' ? 'assistant' : 'user', content: m.text }));
    let { res, data } = await postJson(`${BACKEND_URL}/api/multi/chat`, {
      aid: sentAid, dishes: dishes.map(chatDish), history, message: text, askedCount: meal.askedCount || 0, selected: selectedNo,
      ...(noDone ? { noDoneIntent: true } : {}) });
    if (res.status === 404){
      ({ res, data } = await postJson(`${BACKEND_URL}/api/chat`, { group: 'C', dishes: dishes.map(legacyDish), selected: selectedNo != null ? { type: 'dish', no: selectedNo } : null, history, message: text }));
      if (!res.ok || !data || typeof data.reply !== 'string') throw new Error('chat failed');
      return { ...legacyToOps(data, text), endpoint: 'legacy' };
    }
    if (!res.ok || !data || typeof data.reply !== 'string' || !Array.isArray(data.ops)) throw new Error((data && data.error) || 'chat failed');
    return { ...data, endpoint: 'multi' };
  }

  // 「沒有了／沒了／好了／完成」= 沒有要再修改（不是吃完了）→ 問要不要完成修改；選項按鈕的「沒有了」也一樣
  const DONE_RE = /^(那就|那|嗯|好的?[，,]?)?(沒有|沒|沒有要(再)?(修)?改的?|不用(再)?(修)?改|不用|不需要|好|完成|完成修改|就這樣|就這些|都對|都正確|正確|可以|結束|ok|okay|done|no|nothing)$/i;
  const isDoneIntent = t => DONE_RE.test(String(t || '').replace(/[\s。．.!！～~，,、?？]/g, '').replace(/[了啦喔哦呢囉吧耶]+$/, ''));
  async function send(textArg, viaArg){
    if (chatBusy || finishing || !(aid === 2 || aid === 3)) return;
    const raw = (textArg != null ? textArg : input.value).trim();
    if (!raw) return;
    const via = viaArg || (voiceRaw != null ? 'voice' : 'typed');
    const heard = via === 'voice' ? voiceRaw : null;
    let text = raw;
    try { if (VM){ text = VM.fixHomophones(text).text; text = VM.fixFoodWords(text).text; } } catch (e){ /* keep */ }
    if (textArg == null) input.value = '';
    input.style.height = 'auto';
    voiceRaw = null;
    // 「沒有／好」 right after an AI question is an answer to it, not "done" → goes to the AI as usual
    const lastAi = [...meal.messages].reverse().find(m => m.role === 'ai' && m.aid === aid);
    const answersQuestion = !!(lastAi && lastAi.isClarification);
    const doneIntent = !answersQuestion && isDoneIntent(text);
    // a proposal still waits for 「確認更新」: 「好／可以」 does not drop it — point at the button
    const pendingHint = doneIntent && aid === 3 && meal.pendingConfirm;
    if (!pendingHint) dropPending('new-message');
    const sentAid = aid;
    const selAtSend = (() => { const d = dishes.find(x => x.no === selectedNo); return { no: d ? d.no : null, name: d ? d.name : null }; })();
    const userMsg = { role: 'user', aid: sentAid, text, ...(raw !== text ? { textRaw: raw } : {}), ...(heard ? { voiceTranscript: heard } : {}), via, at: nowIso() };
    meal.messages.push(userMsg);
    const bubble = sentAid === 3 ? addMessage('user', text) : null;
    logEvent('message_submitted', { via, length: text.length, ...(selectedNo != null ? { selectedNo } : {}) });
    renderSuggestions([]);

    // done intent: answered here, no AI call, no change to the record
    if (pendingHint){
      const aiMsg = { role: 'ai', aid: sentAid, text: '要套用上面的修改，請按「確認更新」；不要的話請按「不用」。', at: nowIso(), endpoint: 'local', pendingHint: true, selAtSend, proposed: [] };
      meal.messages.push(aiMsg);
      logEvent('pending_hint', { via });
      addMessage('ai', aiMsg.text);
      return;
    }
    if (doneIntent){
      const aiMsg = { role: 'ai', aid: sentAid, text: sentAid === 3 ? '要完成修改嗎？' : '沒有要改的話，請按下方「完成修改」。', at: nowIso(), endpoint: 'local', doneIntent: true, selAtSend, proposed: [] };
      meal.messages.push(aiMsg);
      logEvent('done_intent', { via });
      if (sentAid === 2) addFillLine(aiMsg.text, 'is-info');
      else askFinish(addMessage('ai', aiMsg.text), aiMsg);
      return;
    }

    chatBusy = true; setBusy();
    const wait = sentAid === 3 ? addMessage('ai', '', { waiting: true }) : addFillLine('', 'is-waiting');
    const t0 = performance.now();
    const mealNow = meal;
    try {
      const data = await askAI(sentAid, text, answersQuestion);
      if (meal !== mealNow) return;     // the meal ended while waiting
      (wait.row || wait).remove();
      if (data.model) meal.aiModel = data.model;
      // the server's homophone fix (「信包辜」→ 杏鮑菇): show and keep the fixed sentence
      if (typeof data.fixedText === 'string' && data.fixedText && data.fixedText !== text){
        userMsg.textBeforeHomophone = text; userMsg.text = data.fixedText; userMsg.homophoneFixes = Array.isArray(data.fixes) ? data.fixes.slice(0, 10) : [];
        text = data.fixedText;
        if (bubble) bubble.textContent = text;
        logEvent('homophone_corrected', { fixes: userMsg.homophoneFixes });
      }
      const ops = data.offTopic || data.doneIntent ? [] : data.ops;
      const asked = sentAid === 3 && !!data.question;
      if (asked) meal.askedCount = (meal.askedCount || 0) + 1;
      const aiMsg = { role: 'ai', aid: sentAid, text: '', at: nowIso(), latencyMs: Math.round(performance.now() - t0), endpoint: data.endpoint, selAtSend,
        isClarification: asked, question: asked ? data.question : null, offTopic: !!data.offTopic, proposed: ops, dropped: data.dropped || [],
        ...(data.doneIntent ? { doneIntent: true } : {}) };
      meal.messages.push(aiMsg);
      if (sentAid === 2){
        // Aid 2: fills in at once, never asks back — one line 「已填入：…」
        const changes = applyOps(ops, via, { aid: 2, text, sel: selAtSend });
        aiMsg.text = changes.length ? `已填入：${changes.map(c => c.summary).join('；')}${data.notice ? `。${data.notice}` : ''}`
          : data.notice ? data.notice             // the server's own fixed sentence (e.g. AI 辨識的菜不能刪除)
          : data.offTopic || data.doneIntent ? data.reply
          : ops.length ? '紀錄裡已經是這樣了，沒有更改。'
          : UNCLEAR_TEXT;                       // fixed text: the AI's own wording could carry an example
        aiMsg.applied = changes.map(c => c.seq);
        addFillLine(aiMsg.text, changes.length ? 'is-done' : 'is-info');
      } else {
        // Aid 3: the participant confirms before the record changes
        aiMsg.text = data.reply || (ops.length ? '要這樣更新嗎？' : '好的。');
        const el = addMessage('ai', aiMsg.text);
        if (data.doneIntent) askFinish(el, aiMsg);
        else if (ops.length) askConfirm(el, aiMsg, ops, via, text);
      }
      meal.suggestions = { ...(meal.suggestions || {}), [sentAid]: sentAid === 3 && Array.isArray(data.suggestions) ? data.suggestions.slice(0, 3) : [] };
      if (aid === sentAid) renderSuggestions(meal.suggestions[sentAid]);
      logEvent('ai_response', { ops: ops.length, asked, endpoint: data.endpoint });
    } catch (err){
      if (meal !== mealNow) return;
      (wait.row || wait).remove();
      if (bubble) bubble.row.remove();
      userMsg.failed = true;
      if (sentAid === 3) addMessage('ai', '連線有點慢，請再送一次。'); else addFillLine('連線有點慢，請再送一次。', 'is-info');
      if (textArg == null && !input.value) input.value = raw;
      logEvent('chat_failed', { reason: String(err && err.name === 'AbortError' ? 'timeout' : (err && err.message) || err).slice(0, 60) });
    } finally {
      chatBusy = false; setBusy();
    }
  }
  // Aid 3 「要完成修改嗎？」: 完成修改 (= the button at the bottom) / 繼續修改
  function askFinish(el, aiMsg){
    const box = document.createElement('div');
    box.className = 'confirm-box';
    box.innerHTML = '<div class="quick"><button type="button" class="quick-btn is-main" data-fin="1">完成修改</button><button type="button" class="quick-btn" data-fin="0">繼續修改</button></div>';
    el.appendChild(box);
    box.querySelectorAll('[data-fin]').forEach(b => b.addEventListener('click', () => {
      if (chatBusy){ toast('AI 還在整理上一句，請稍等一下'); return; }
      if (b.dataset.fin === '1') checkUnsent(() => decide(b)); else decide(b);
    }));
    const decide = b => {
      box.querySelectorAll('button').forEach(x => { x.disabled = true; x.classList.toggle('is-on', x === b); });
      aiMsg.decision = b.dataset.fin === '1' ? 'finish' : 'continue';
      aiMsg.decidedAt = nowIso();
      logEvent('done_intent_' + aiMsg.decision);
      if (b.dataset.fin === '1') editDone('chat');
    };
    requestAnimationFrame(() => box.scrollIntoView({ block: 'end' }));
  }

  /* Aid 3: 「確認更新」 applies the proposal (the correction time = the confirmation) */
  function opSummary(o){
    const d = dishes.find(x => x.no === o.no);
    const n = d ? `${circled(d.no)} ` : '';
    switch (o.op){
      case 'rename': return `${n}菜名改成 ${o.name}`;
      case 'amount': return `${n}份量 ${fmtAmount(o.amount, o.unit)}`;
      case 'cooking': return `${n}烹調 ${o.cooking}`;
      case 'leftover': return `${n}${leftoverLabel(o.leftover)}`;
      case 'level': return `${n}${o.level}`;
      case 'extra': return `${n}${(EXTRAS.find(e => e.key === o.field) || {}).label || ''} ${fmtAmount(o.amount, o.unit)}`;
      case 'addIngredient': return `${n}加上食材 ${o.name}${o.amount != null ? ' ' + fmtAmount(o.amount, o.unit) : ''}`;
      case 'replaceIngredient': return `${n}${o.from} 換成 ${o.name}`;
      case 'removeIngredient': return `${n}拿掉 ${o.name}`;
      case 'ingredientAmount': return `${n}${o.name} ${fmtAmount(o.amount, o.unit)}`;
      case 'ratio': return `${n}比例 ${(o.parts || []).join(':')} = ${o.ratio.join(':')}`;
      case 'addDish': return `新增 ${o.name}${o.amount != null ? ' ' + fmtAmount(o.amount, o.unit) : ''}`;
      case 'removeDish': return d ? `刪除 ${n}${d.name}` : '';
      case 'plate': return `${n}盤子${o.plate}`;
      case 'sweetness': return `${n}甜度 ${o.sweetness}`;
      case 'note': return `${n}備註：${o.note}`;
      default: return '';
    }
  }
  function askConfirm(el, aiMsg, ops, via, text){
    const box = document.createElement('div');
    box.className = 'confirm-box';
    box.innerHTML = `<p>${esc(ops.map(opSummary).filter(Boolean).join('；'))}</p>
      <div class="quick"><button type="button" class="quick-btn is-main" data-ok="1">確認更新</button><button type="button" class="quick-btn" data-ok="0">不用</button></div>`;
    el.appendChild(box);
    meal.pendingConfirm = { aiMsg, box, ops };
    box.querySelectorAll('[data-ok]').forEach(b => b.addEventListener('click', () => {
      if (!meal || meal.pendingConfirm == null || meal.pendingConfirm.aiMsg !== aiMsg) return;
      const ok = b.dataset.ok === '1';
      meal.pendingConfirm = null;
      box.querySelectorAll('button').forEach(x => { x.disabled = true; x.classList.toggle('is-on', x === b); });
      aiMsg.decision = ok ? 'confirmed' : 'declined';
      aiMsg.decidedAt = nowIso();
      const prev = aid; aid = 3;
      try { if (ok) aiMsg.applied = applyOps(ops, via, { aid: 3, text, confirmed: true, sel: aiMsg.selAtSend }).map(c => c.seq); } finally { aid = prev; }
      logEvent('ai_proposal_' + aiMsg.decision, { ops: ops.length });
    }));
    requestAnimationFrame(() => box.scrollIntoView({ block: 'end' }));
  }
  function dropPending(reason){
    const p = meal && meal.pendingConfirm;
    if (!p) return;
    p.aiMsg.decision = 'skipped'; p.aiMsg.decidedAt = nowIso(); p.aiMsg.skipReason = reason;
    p.box.querySelectorAll('button').forEach(x => { x.disabled = true; });
    meal.pendingConfirm = null;
  }

  /** Applies validated ops; every field change = one correction row. */
  function applyOps(ops, via, { aid: opAid, text = '', confirmed = false, sel = null } = {}){
    const out = [];
    const prevAid = aid; aid = opAid;
    selOverride = sel;
    const hiddenWords = /裡|包|夾|下面|底下|下方|藏|看不到|沒拍到/.test(text);
    const extra = { ...(confirmed ? { confirmed: true } : {}) };
    const note = (c, d, o) => { if (c){ out.push({ seq: c.seq, summary: opSummary(o) }); if (d) touched.add(d); } return !!c; };
    const touched = new Set();
    const addedList = [], firstSeq = meal.corrections.length;
    let anchor = sel ? sel.no : selectedNo;   // new dishes go under the dish selected when the sentence was sent, in the order they were said
    let added = null;    // a dish added by this answer becomes the selected dish (「下面有高麗菜」→「是炒的」 = the cabbage)
    try {
      for (const o of ops || []){
        const d = dishes.find(x => x.no === o.no);
        switch (o.op){
          case 'rename': if (d){
            // 同一句話先換食材（菜名已自動跟著改）再說同樣的菜名：菜名是使用者自己說的，不是系統自動
            if (d.name === o.name) meal.corrections.slice(firstSeq).forEach(c => { if (c.systemAuto && c.dishNo === d.no && c.to === o.name) c.systemAuto = false; });
            const b = d.name; d.name = o.name; d.nameMatch = null;
            // 只有一樣食材的菜：和點選一樣，菜名和食材一起改（份量、單位保留），再重新比對食物資料庫
            const g = d.ingredients.length === 1 ? d.ingredients[0] : null;
            if (g && g.name !== o.name){
              const fromIng = g.name, beforeIng = ingText(g);
              g.name = o.name; g.food = null; g.match = null; g.matchTried = false; g.matchPending = false; g.nut = null; g.saidByUser = true;
              g.nutToken = (g.nutToken || 0) + 1;      // an answer for the old name is dropped
              touched.add(d);                           // re-match the database even if no correction is kept
              const ix = { ...extra, ingredientFrom: fromIng, ingredient: g.name };
              // the dish already had this name → only the ingredient changed
              if (b === d.name) note(addCorrection(d, 'ingredient-rename', beforeIng, ingText(g), via, { ...ix, renameScope: 'ingredient' }), d, o);
              else note(addCorrection(d, 'name', b, d.name, via, { ...ix, renameScope: 'dish+ingredient' }), d, o);
            } else note(addCorrection(d, 'name', b, d.name, via, { ...extra, renameScope: g ? 'dish+ingredient' : 'dish' }), d, o);
          } break;
          // 整道菜的量：只有一個食材時改那個食材（多食材的菜後端會先問是哪個食材）
          case 'amount': if (d && d.ingredients.length === 1){
            const g = d.ingredients[0]; const b = g.amount != null ? fmtAmount(g.amount, g.unit) : '';
            g.amount = o.amount; g.unit = INGREDIENT_UNITS.includes(o.unit) ? o.unit : (g.unit || '份');
            note(addCorrection(d, `ingredient:${g.name}`, b, fmtAmount(g.amount, g.unit), via, extra), d, o);
          } break;
          case 'cooking': if (d && d.category !== 'beverage'){ const b = d.cooking || ''; d.cooking = o.cooking; note(addCorrection(d, 'cooking', b, d.cooking, via, extra), d, o); } break;
          case 'leftover': if (d){ const b = leftoverText(d); d.leftover = o.leftover; d.leftoverGrams = null; note(addCorrection(d, 'leftover', b, leftoverText(d), via, extra), d, o); } break;
          case 'level': case 'extra': if (d && d.extras[o.field]){
            const e = d.extras[o.field]; const b = extraText(e);
            if (o.op === 'level') e.level = o.level; else { e.amount = o.amount; e.unit = o.unit; }
            note(addCorrection(d, o.field, b, extraText(e), via, { ...extra, kind: o.op }), d, o);
          } break;
          case 'addIngredient': if (d && !d.ingredients.some(i => i.name === o.name) && d.ingredients.length < MAX_INGREDIENTS){
            note(addIngredient(d, o.name, o.amount, o.unit, via, { aid: opAid, via }, { ...extra, hidden: hiddenWords }), d, o);
          } break;
          // (12/21) 替換＝拿掉舊食材、加上新食材（同一個位置）；拿掉＝刪除這個食材
          case 'replaceIngredient': if (d){
            const i = d.ingredients.findIndex(g => g.name === o.from);
            if (i < 0 || d.ingredients.some(g => g.name === o.name)) break;
            const old = d.ingredients[i];
            const before = d.ingredients.map(ingText).join('、');
            // 沒說新的量 → 保留舊食材的份量和單位（泡麵 1 份 → 烏龍麵 1 份）
            const said = o.amount != null && INGREDIENT_UNITS.includes(o.unit);
            const g = { name: o.name, amount: said ? o.amount : old.amount, unit: said ? o.unit : old.unit, origin: 'user', addedBy: { aid: opAid, via }, saidByUser: true, nut: null,
              fromDraft: !!old.fromDraft };      // AI 草稿的食材換掉後，還是那個位置的食材（不是使用者自己多加的）
            if (g.amount == null) g.unit = null;
            d.ingredients.splice(i, 1, g);
            note(addCorrection(d, 'ingredient-replace', before, d.ingredients.map(ingText).join('、'), via,
              { ...extra, ingredientFrom: old.name, ingredient: g.name, addedAid: opAid, addedVia: via, ...(said ? {} : { amountKept: true }) }), d, o);
            followDishName(d, old.name, g.name, via, extra);   // 菜名裡有舊食材名就一起換（不另外列一行摘要）
            logEvent('ingredient_replaced', { no: d.no, from: old.name, to: g.name, via });
          } break;
          case 'removeIngredient': if (d){
            const i = d.ingredients.findIndex(g => g.name === o.name);
            if (i >= 0) note(removeIngredient(d, i, via, extra), d, o);
          } break;
          case 'ingredientAmount': if (d){
            const g = d.ingredients.find(i => i.name === o.name); if (!g) break;
            const b = g.amount != null ? fmtAmount(g.amount, g.unit) : '';
            g.amount = o.amount; g.unit = INGREDIENT_UNITS.includes(o.unit) ? o.unit : (g.unit || '份');
            note(addCorrection(d, `ingredient:${g.name}`, b, fmtAmount(g.amount, g.unit), via, extra), d, o);
          } break;
          case 'ratio': if (d){
            const b = d.ratio ? d.ratio.join(':') : '';
            d.ratio = o.ratio.slice(); d.ratioParts = (o.parts || []).slice();
            note(addCorrection(d, 'ratio', b, `${d.ratioParts.join(':')} = ${d.ratio.join(':')}`, via, extra), d, o);
          } break;
          case 'sweetness': if (d && d.category === 'beverage' && SWEETNESS.includes(o.sweetness)){
            const b = d.sweetness || ''; d.sweetness = o.sweetness; note(addCorrection(d, 'sweetness', b, d.sweetness, via, extra), d, o);
          } break;
          case 'plate': if (d){ const b = d.plate || ''; d.plate = o.plate; note(addCorrection(d, 'plate', b, d.plate, via, extra), d, o); } break;
          case 'note': if (d){ d.notes.push(o.note); note(addCorrection(d, 'note', '', o.note, via, extra), d, o); } break;
          case 'addDish': {
            if (dishes.some(x => x.name === o.name)) break;   // said again: no second copy
            const nd = addDish(o, via, { aid: opAid, via }, { ...extra, hidden: true }, null, anchor);
            note(nd.addCorrection, nd, o);
            delete nd.addCorrection;
            added = nd;
            addedList.push(nd);
            if (anchor != null) anchor = nd.no;
            break;
          }
          case 'removeDish': if (canRemove(d)){    // checked again here: never an AI dish
            const summary = opSummary(o);
            const c = removeDish(d, via, extra);
            if (c){ out.push({ seq: c.seq, summary }); touched.delete(d); }
          } break;
          default: break;
        }
      }
    } finally { aid = prevAid; selOverride = null; }
    meal.lastActionSeq = null;
    touched.forEach(d => updateNutrition(d));   // cached per ingredient: only changed payloads reach the backend
    if (added && !added.removed){ const prev = aid; aid = opAid; try { selectDish(added, 'added'); } finally { aid = prev; } }
    announceAdded(addedList.filter(d => !d.removed));
    renderAll();
    return out;
  }

  /* ---------- fallback: the old /api/chat answer → ops (same rules: no number the user didn't say) ---------- */
  // 半 only as an amount: before a unit word (半碗) or after 吃/喝/剩 (吃了一半)
  const FRACTION_WORDS = [['三分之一', 1 / 3], ['三分之二', 2 / 3], ['四分之一', 0.25], ['四分之三', 0.75], ['一半', 0.5], ['半', 0.5]];
  function fractionIn(text){
    for (const [word, v] of FRACTION_WORDS){
      let i = text.indexOf(word);
      while (i >= 0){
        const after = text.slice(i + word.length, i + word.length + 1);
        const before = text.slice(Math.max(0, i - 2), i);
        const unitWord = /[碗盤份個顆片隻條杯]/.test(after) ? after : null;
        if (!/[糖熟筋生甜鹹辣]/.test(after) && (unitWord || /[吃喝剩了]/.test(before) || word.length > 2)) return { value: v, unit: unitWord, leftover: /剩/.test(before) };
        i = text.indexOf(word, i + 1);
      }
    }
    return null;
  }
  // taste words → a level only, never a number (「很鹹」 → 偏鹹, not 「鹽 1 茶匙」)
  function tasteLevels(text){
    const out = {};
    if (/(很|太|好|偏|比較|有點|超)鹹|鹹了/.test(text)) out.salt = '偏鹹';
    else if (/(很|太|偏|比較)淡|不(太)?鹹/.test(text)) out.salt = '偏淡';
    if (/(很|太|好|偏|比較|有點|超)甜/.test(text)) out.sugar = '偏甜';
    if (/(很|太|好|偏|比較|有點|超)油|油膩/.test(text)) out.oil = '偏油';
    return out;
  }
  const leftoverIn = text => { const k = LEFT.parse(text); return k === 'not-all' ? null : k; };
  const CN_NUM = { 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
  const core = name => String(name).replace(/^(炒|炸|蒸|煮|烤|滷|煎|燙|燉)/, '');
  function legacyToOps(data, text){
    const ops = [];
    const byNo = no => dishes.find(d => d.no === no);
    const named = dishes.filter(d => text.includes(d.name) || (core(d.name).length >= 2 && text.includes(core(d.name)))
      || d.ingredients.some(i => i.name.length >= 2 && text.includes(i.name)));
    for (const r of data.renameDishes || []) if (byNo(r.no) && r.name && text.includes(String(r.name))) ops.push({ op: 'rename', no: r.no, name: String(r.name).slice(0, 40) });
    for (const u of data.updates || []){
      const f = u.fields || {};
      if (f.cookingMethod && byNo(u.no)){ const c = COOKING_FROM_API[f.cookingMethod] || f.cookingMethod; if (COOKING.includes(c) && (text.includes(c) || text.includes(f.cookingMethod))) ops.push({ op: 'cooking', no: u.no, cooking: c }); }
    }
    // nothing named in the sentence → the dish the participant selected (a dish named in the sentence wins)
    const focus = named.length === 1 ? named[0] : (!named.length && selectedNo != null ? byNo(selectedNo) || null : null);
    if (focus){
      const left = leftoverIn(text);
      const frac = left ? null : fractionIn(text);
      if (left) ops.push({ op: 'leftover', no: focus.no, leftover: left });
      else if (frac && frac.unit && focus.ingredients.length === 1) ops.push({ op: 'amount', no: focus.no, amount: frac.value, unit: INGREDIENT_UNITS.includes(frac.unit) ? frac.unit : '份' });
      Object.entries(tasteLevels(text)).forEach(([field, level]) => ops.push({ op: 'level', no: focus.no, field, level }));
      const sw = SWEETNESS.find(w => text.includes(w)) || (/不加糖|沒加糖|沒有加糖/.test(text) ? '無糖' : null);
      if (sw && focus.category === 'beverage') ops.push({ op: 'sweetness', no: focus.no, sweetness: sw });
    }
    for (const nd of data.newDishes || []){
      const name = String(nd.name || '').slice(0, 40);
      if (!name || !text.includes(name)) continue;    // only foods the user said
      const host = dishes.find(d => new RegExp(`${escRe(core(d.name))}(裡面?|裡頭|內|中間)?(有)?(包|夾)`).test(text));
      if (host){ ops.push({ op: 'addIngredient', no: host.no, name, amount: null, unit: null }); continue; }
      const m = text.match(new RegExp(`([一二兩三四五六七八九十\\d]+)\\s*(顆|個|片|隻|條|塊|碗|盤|杯|份)\\s*${escRe(name)}`));
      const n = m ? (/\d/.test(m[1]) ? Number(m[1]) : CN_NUM[m[1]] || null) : null;
      ops.push({ op: 'addDish', name, category: nd.category, amount: n, unit: n ? (m[2] === '塊' ? '個' : m[2]) : null, cooking: null });
    }
    // the old endpoint has none of the multi rules: never show its own words, suggestions or questions
    return { reply: data.offTopic ? '我只能協助記錄這一餐吃了什麼喔～請告訴我哪裡要修改。' : (ops.length ? '' : UNCLEAR_TEXT),
      ops: data.offTopic ? [] : ops, question: null, offTopic: !!data.offTopic, suggestions: [], dropped: [] };
  }
  const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  /* voice: Web Speech → the box (the raw transcript is kept) */
  let rec = null;
  function setMic(on){
    $('mMicBtn').classList.toggle('is-on', on);
    $('mMicText').textContent = on ? '正在聽…' : '按這裡說話';
  }
  function stopVoice(){
    voiceRaw = null;
    if (rec){ const r = rec; rec = null; r.onresult = null; try { r.abort ? r.abort() : r.stop(); } catch (e){ /* */ } setMic(false); }
  }
  $('mMicBtn').addEventListener('click', () => {
    const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Ctor){ toast('這個瀏覽器不支援語音，請直接打字'); logEvent('voice_unsupported'); return; }
    if (rec){ rec.stop(); return; }
    rec = new Ctor();
    rec.lang = 'zh-TW';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    setMic(true);
    logEvent('voice_started');
    rec.onresult = e => {
      const t = Array.from(e.results).map(r => r[0].transcript).join('').trim();
      if (!t) return;
      voiceRaw = t;
      input.value = t;
      input.dispatchEvent(new Event('input'));
      logEvent('voice_result', { length: t.length });
    };
    rec.onerror = e => { logEvent('voice_failed', { reason: e.error }); if (e.error === 'not-allowed') toast('請允許使用麥克風，或直接打字'); };
    const thisRec = rec;
    rec.onend = () => { if (rec === thisRec){ rec = null; setMic(false); } };
    try { rec.start(); } catch (e){ rec = null; setMic(false); }
  });

  /* ---------- 完成 → record → next meal ---------- */
  function waitNutrition(){
    return new Promise(resolve => {
      const t0 = Date.now();
      (function check(){
        if (!dishes.some(d => kcalInfo(d).loading) || Date.now() - t0 > 15000) resolve();
        else setTimeout(check, 150);
      })();
    });
  }
  async function finishMeal(){
    if (finishing) return;
    if (chatBusy){ toast('AI 還在整理上一句，請稍等一下再按「完成」'); return; }
    finishing = true;
    $('mOverviewNextBtn').disabled = true;
    try {
      stopVoice();
      stopDwell();
      dropPending('meal-done');
      meal.times.doneAt = nowIso();
      logEvent('meal_done');
      await waitNutrition();
      upload(buildRecord());
      const doneLabel = mealCfg.label || '這一餐';
      session.next += 1;
      saveProgress();
      if (session.next >= config.meals.length){ finishSession(); return; }
      // 過場畫面：不算進該餐計時（計時到按「完成」為止）；下一餐從按「下一餐」開始
      meal = null;
      $('mBetweenTitle').textContent = `${doneLabel}已完成`;
      show('between');
    } finally {
      finishing = false;
      $('mOverviewNextBtn').disabled = false;
    }
  }
  function finishSession(){
    meal = null;
    show('end');
  }

  function dishRecord(d){
    const w = finalGramsOf(d), dc = d.draftCalc || null;      // (12/28) grams: only in the record / back office, never on the screen
    return {
      no: d.no, displayPosition: displayPosition(d), name: d.name, category: d.category, foodType: d.foodType, onPhoto: d.onPhoto, origin: d.origin,
      ...(d.nameMatch ? { nameMatch: d.nameMatch } : {}),
      plate: d.plate || null, ratio: d.ratio || null, ratioParts: d.ratioParts || null,
      amount: null, unit: null, amountText: amountText(d), cooking: d.cooking,
      ingredients: d.ingredients.map((i, k) => ({ name: i.name, amount: i.amount, unit: i.unit, origin: i.origin,
        grams: w.list[k] ? w.list[k].grams : null, gramsBasis: w.list[k] ? w.list[k].basis : null, ...(w.list[k] && w.list[k].otherUnit ? { gramsOtherUnit: true } : {}), ...(i.matchNote ? { matchNote: i.matchNote } : {}),
        ...(i.addedBy ? { addedBy: i.addedBy } : {}), kcal: ingKcal(i) != null ? Math.round(ingKcal(i)) : null,
        // (12/21 階段 4) 食物資料庫對應：matchType db / estimate / free（null = 沒對到，熱量是 AI 推估）、via auto / search / near / browse / free
        foodId: i.food ? i.food.id : null, foodName: i.food ? i.food.name : null, basisLabel: i.food ? basisOf(i.food) : null,
        matchType: i.match ? i.match.matchType : null, matchVia: i.match ? i.match.via : null, matchQuery: i.match ? i.match.query : null,
        kcalSource: i.food ? (i.match && i.match.matchType === 'estimate' ? 'db-estimate' : 'db') : i.nut && i.nut.source === 'similar' ? 'similar-estimate' : i.match && i.match.matchType === 'free' ? 'none' : 'ai-estimate',
        kcalAmount: i.nut && i.nut.kcalAmount != null ? i.nut.kcalAmount : null, kcalUnit: i.nut && i.nut.kcalUnit ? i.nut.kcalUnit : null,
        unitConv: i.nut && i.nut.unitConv ? i.nut.unitConv : null,
        // (12/24) 相似食材（只給後台看；和上面的 foodId / foodName / matchType 分開）
        ...(i.similar ? { similar: { status: i.nut && i.nut.similarKcal === 'loading' ? 'pending' : i.similar.status, foodId: i.similar.foodId, foodName: i.similar.foodName,
          ...(i.similar.reason ? { reason: i.similar.reason } : {}), ...(i.similar.latencyMs != null ? { latencyMs: i.similar.latencyMs } : {}) } } : {}),
        nutrition: i.nut && i.nut.status !== 'loading' ? i.nut : { status: 'failed' } })),
      sweetness: d.category === 'beverage' ? (d.sweetness || null) : null,
      leftover: d.leftover, leftoverText: leftoverText(d) || null, leftoverGrams: d.leftoverGrams, leftoverApplied: leftoverApplied(d),
      oil: { ...d.extras.oil, text: extraText(d.extras.oil) }, salt: { ...d.extras.salt, text: extraText(d.extras.salt) },
      sugar: { ...d.extras.sugar, text: extraText(d.extras.sugar) },
      notes: d.notes, draft: d.draft,
      // status: ok / partial（有食材換算不了）/ empty（沒有食材）/ pending（存檔時還沒算完）/ failed（查詢失敗）/ none（使用者新增的菜，沒有草稿）
      draftGrams: dc ? dc.grams : null, draftKcal: dc ? dc.kcal : null, finalGrams: w.total, finalEatenGrams: w.eaten,
      gramsStatus: { draft: dc ? dc.status : 'none', draftKcal: dc ? dc.kcalStatus : 'none', final: w.status, ...(dc && dc.matchLimited ? { draftMatchLimited: true } : {}) },
      draftIngredientGrams: dc ? dc.ingredients.map(i => ({ ...i })) : [],
      aidsUsed: (d.aidsUsed || []).slice().sort(), firstEditAt: d.firstEditAt || null, lastEditAt: d.lastEditAt || null,
      dwellSec: meal.dwell[d.no] || 0, renameMore: !!d.renameMore,
      kcal: kcalOf(d), kcalMissingIngredients: kcalInfo(d).missing, ...(d.addedBy ? { addedBy: d.addedBy } : {})
    };
  }
  function buildRecord(){
    const t = meal.times;
    meal.times.savedAt = nowIso();
    const known = dishes.map(kcalOf).filter(v => v != null);
    return {
      id: meal.id, study: 'multi', appVersion: APP_VERSION, pid: PID, mealId: MEAL_ID,
      sessionId: session.id, mealIndex: session.next, mealKind: mealCfg.kind, mealLabel: mealCfg.label, practice: mealCfg.kind === 'practice',
      draftVersion: DRAFT_MODE === 'fixed' ? (config.draftVersion || 'fixed') : 'ai-live',
      aiDraft: { ...meal.aiDraft },
      userAgent: navigator.userAgent.slice(0, 300),
      photo: { id: mealCfg.id, image: mealCfg.image },
      times: { ...t, totalSec: sec(t.startedAt, t.doneAt), editSec: sec(t.draftEnteredAt, t.doneAt) },
      draft: meal.draft,
      dishes: dishes.map(dishRecord),                       // by number (no); displayPosition = where it was on the screen
      deletedDishes: meal.deletedDishes,
      corrections: meal.corrections,
      correctionCount: meal.corrections.filter(c => !c.netZero).length,
      aidSwitches: meal.aidSwitches,
      aidSwitchCount: meal.aidSwitches.filter(s => s.from != null).length,
      aidsUsed: [...new Set(meal.corrections.map(c => c.aid).filter(Boolean))].sort(),
      aiModelSeen: meal.aiModel || null,
      aidPicked: (meal.aidSwitches[0] || {}).to || null,
      editDone: meal.editDone || [], editDoneCount: (meal.editDone || []).length,
      chat: { messages: meal.messages.map(({ ...m }) => m),
        aid3QuestionCount: meal.askedCount || 0,
        userMessageCount: meal.messages.filter(m => m.role === 'user').length,
        voiceMessageCount: meal.messages.filter(m => m.role === 'user' && m.via === 'voice').length },
      nutrition: { totalKcal: known.length ? known.reduce((a, b) => a + b, 0) : null, missing: dishes.length - known.length },
      events: meal.events.slice(-2000)
    };
  }

  /* ---------- upload (own queue) ---------- */
  const QUEUE_KEY = 'pictameal:multi:queue';
  function readQueue(){ try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]'); } catch (e){ return []; } }
  function writeQueue(q){ try { localStorage.setItem(QUEUE_KEY, JSON.stringify(q.slice(-20))); } catch (e){ /* full */ } }
  let flushing = false;
  async function upload(record){
    const q = readQueue().filter(r => r.id !== record.id);
    q.push(record);
    writeQueue(q);
    setSync('資料上傳中…');
    await flush();
  }
  async function flush(){
    if (flushing) return;
    flushing = true;
    try {
      for (const r of readQueue()){
        try {
          const res = await fetch(`${BACKEND_URL}/api/multi/records`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ record: r })
          });
          if (res.ok) writeQueue(readQueue().filter(x => x.id !== r.id));
          else if (res.status === 400){
            // rejected (too big …): keep it, retry once trimmed; never silently drop a meal
            const q = readQueue(); const it = q.find(x => x.id === r.id);
            if (it && !it.trimmed){ it.events = (it.events || []).slice(-300); (it.chat && it.chat.messages || []).forEach(m => { if (m.text) m.text = String(m.text).slice(0, 500); }); it.trimmed = true; writeQueue(q); }
            else if (it){ it.uploadRejected = true; writeQueue(q); }
          }
        } catch (e){ /* retry later */ }
      }
    } finally { flushing = false; }
    const q = readQueue();
    setSync(q.some(x => x.uploadRejected) ? '有資料無法上傳，請通知研究人員' : q.length ? '有資料等待上傳，請保持網路連線' : '資料已上傳');
  }
  function setSync(t){ $('mSync').textContent = t; }
  window.addEventListener('online', flush);
  setInterval(flush, 60000);

  /* ---------- start ---------- */
  (async () => {
    try { fetch(BACKEND_URL + '/', { mode: 'no-cors' }).catch(() => {}); } catch (e){ /* wake only */ }
    config = await loadConfig();
    flush();
    show('start');
  })();

  // for tests only (no effect on the page)
  window.__multi = { fmtAmount, fractionIn, tasteLevels, leftoverIn, get dishes(){ return dishes; }, get meal(){ return meal; }, buildRecord };
})();
