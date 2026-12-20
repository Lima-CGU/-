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
  const APP_VERSION = 'multi-v2-1217';

  /* ---------- settings 【待研究助理確認】 ---------- */
  const STEP = 0.5;
  const MIN_AMOUNT = 0.5;
  const MAX_AMOUNT = 50;
  const MAX_INGREDIENTS = 3;               // tags shown per dish (Aid 2/3 may add up to MAX_INGREDIENTS_AI)
  const MAX_INGREDIENTS_AI = 5;
  const COOKING = ['炒', '炸', '蒸', '煮', '烤', '滷', '煎', '燉', '生食'];
  const COOKING_TO_API = { 煮: '水煮' };   // our label → /api/nutrition's value
  const COOKING_FROM_API = { 水煮: '煮', 燒烤: '烤', 烘焙: '烤', 沙拉: '生食' };
  const LEFTOVER = [
    { key: 'none', label: '全吃完', eaten: 1 },
    { key: 'some', label: '剩一些', eaten: 0.75 },
    { key: 'half', label: '剩一半', eaten: 0.5 },
    { key: 'lots', label: '剩很多', eaten: 0.25 }
  ];
  const EXTRAS = [
    { key: 'oil', label: '油', units: ['匙', '克'] },
    { key: 'salt', label: '鹽', units: ['匙', '克'] },
    { key: 'sugar', label: '糖', units: ['匙', '克'] }
  ];
  const UNITS_BY_TYPE = {
    staple: ['碗', '盤', '份', '個', '片', '克'],
    protein: ['隻', '片', '個', '顆', '條', '份', '盤', '克'],
    vegetable: ['盤', '份', '碗', '克'],
    soup: ['碗', '杯', '份', '克'],
    fruit: ['顆', '片', '個', '份', '克'],
    beverage: ['杯', '克'],
    snack: ['個', '片', '份', '克'],
    other: ['份', '個', '碗', '盤', '克']
  };
  const INGREDIENT_UNITS = ['份', '個', '顆', '片', '條', '匙', '克'];
  const COUNT_UNITS = ['個', '顆', '片', '隻', '條'];
  const AIDS = { 1: '點選', 2: '語音打字輸入', 3: '對話' };
  const SWEETNESS = ['無糖', '微糖', '半糖', '全糖'];             // drinks only
  const SWEET_TO_API = { 無糖: '無糖', 微糖: '微糖(四分之一)', 半糖: '半糖', 全糖: '全糖' };
  const MERGE_MS = 2500;
  const GRAM_STEP = 10;                    // −／＋ in 克 【待研究助理確認】
  const stepOf = unit => (unit === '克' ? GRAM_STEP : STEP);                   // −／＋ taps on the same field within this time = one correction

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
  function toast(text){
    const t = $('mToast');
    t.textContent = text; t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { t.hidden = true; }, 2200);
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
  function draftDish(raw, no){
    const category = raw.category === 'beverage' ? 'beverage' : 'food';
    const foodType = FD.normalizeFoodType(raw.foodType, category);
    const ings = (raw.ingredients || []).slice(0, MAX_INGREDIENTS).map(n => ({ name: String(n), amount: null, unit: null, origin: 'draft' }));
    const d = {
      no, name: raw.name, category, foodType, x: raw.x, y: raw.y, onPhoto: true, origin: 'draft',
      amount: Number(raw.amount) || 1, unit: raw.unit || unitsFor({ foodType })[0],
      cooking: category === 'beverage' ? null : (raw.cooking || null),
      sweetness: category === 'beverage' && SWEETNESS.includes(raw.sweetness) ? raw.sweetness : null,
      ingredients: ings, leftover: null,
      extras: { oil: blankExtra(), salt: blankExtra(), sugar: blankExtra() },
      notes: [], nut: null
    };
    d.draft = snapshot(d);
    return d;
  }
  function blankExtra(){ return { amount: null, unit: null, level: null }; }
  function snapshot(d){
    return { name: d.name, amount: d.amount, unit: d.unit, amountText: amountText(d), cooking: d.cooking, sweetness: d.sweetness || null,
      ingredients: d.ingredients.map(i => i.name), leftover: d.leftover,
      oil: extraText(d.extras.oil), salt: extraText(d.extras.salt), sugar: extraText(d.extras.sugar) };
  }
  const unitsFor = d => UNITS_BY_TYPE[d.foodType] || UNITS_BY_TYPE.other;
  function fmtNum(a){
    if (a == null) return '—';
    const whole = Math.floor(a + 1e-6);
    const rem = a - whole;
    if (Math.abs(rem - 0.5) < 0.01) return whole ? `${whole}½` : '½';
    return String(Math.round(a * 100) / 100);
  }
  const fmtAmount = (a, unit) => (a == null ? '未填' : `${fmtNum(a)} ${unit || ''}`.trim());
  const amountText = d => fmtAmount(d.amount, d.unit);
  function extraText(e){
    if (!e) return '';
    const parts = [];
    if (e.amount != null) parts.push(fmtAmount(e.amount, e.unit));
    if (e.level) parts.push(e.level);
    return parts.join('，');
  }
  const leftoverLabel = k => (LEFTOVER.find(l => l.key === k) || {}).label || '';
  const ingText = i => (i.amount == null ? i.name : `${i.name} ${fmtAmount(i.amount, i.unit)}`);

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

  /* ---------- nutrition (per unit from the backend × amount × eaten share) ---------- */
  function nutritionPayload(d, countUnit){
    const body = { name: d.name, category: d.category, foodType: d.foodType, size: 'M' };
    if (d.cooking) body.cookingMethod = COOKING_TO_API[d.cooking] || d.cooking;
    if (d.category === 'beverage' && d.sweetness) body.sugar = SWEET_TO_API[d.sweetness];
    if (d.unit === '克') body.portionGrams = Math.round(d.amount);
    else if (COUNT_UNITS.includes(d.unit) || countUnit){ body.count = 1; body.countUnit = countUnit || d.unit; }
    if (d.ratio && COMP && COMP.compositeFor(d.name)){ body.compositeRatio = d.ratio; body.compositeRatioSource = 'user'; }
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
  async function updateNutrition(d){
    const token = (d.nutToken || 0) + 1;
    d.nutToken = token;
    d.nut = { status: 'loading' };
    renderAll();
    let r = await fetchNutrition(nutritionPayload(d));
    if (r.status === 'needs-count') r = await fetchNutrition(nutritionPayload(d, r.countUnit || '個'));
    if (d.nutToken !== token) return;
    d.nut = r.status === 'ok'
      ? { status: 'ok', perUnitKcal: r.kcal, matchedName: r.matchedName || null, source: r.source || null, match: r.match || null }
      : { status: r.status || 'failed' };
    renderAll();
  }
  function eatenShare(d){ const l = LEFTOVER.find(x => x.key === d.leftover); return l ? l.eaten : 1; }
  function kcalOf(d){
    if (!d.nut || d.nut.status !== 'ok' || d.amount == null) return null;
    const factor = d.unit === '克' ? 1 : d.amount;
    return Math.round(d.nut.perUnitKcal * factor * eatenShare(d));
  }
  function kcalHtml(d){
    if (!d.nut || d.nut.status === 'loading') return '<span class="kcal muted">計算中…</span>';
    const k = kcalOf(d);
    return k == null ? '<span class="kcal muted">無法估算</span>' : `<span class="kcal">${k} kcal</span>`;
  }
  function totalHtml(){
    const known = dishes.map(kcalOf).filter(v => v != null);
    const loading = dishes.some(d => d.nut && d.nut.status === 'loading');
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
      corrections: [], aidSwitches: [], messages: [], events: [], dwell: {}, suggestions: {}, askedCount: 0, aiModel: null
    };
    dishes = (mealCfg.dishes || []).map((d, i) => draftDish(d, i + 1));
    meal.draft = dishes.map(d => ({ no: d.no, ...d.draft }));
    $('mPhotoTitle').textContent = mealCfg.label || '';
    $('mMealStep').textContent = `${session.next + 1} / ${config.meals.length}`;
    $('mMealPhoto').src = mealCfg.image;
    $('mPhotoImg').src = mealCfg.image;
    $('mChatLog').innerHTML = '';
    show('photo');
    logEvent('meal_started', { mealKind: mealCfg.kind, index: session.next });
    dishes.forEach(updateNutrition);
  }
  $('mPhotoNextBtn').addEventListener('click', () => {
    meal.times.overviewAt = nowIso();
    logEvent('photo_next');
    openOverview();
  });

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
    const oi = $('mOverviewImg');
    if (mealCfg && mealCfg.image && oi.getAttribute('src') !== mealCfg.image) oi.src = mealCfg.image;
    const oo = $('mOverviewOverlay');
    oo.innerHTML = dishes.filter(d => d.onPhoto && d.x != null)
      .map(d => `<span class="marker marker-static" style="left:${d.x}%;top:${d.y}%">${numHtml(d, d.firstEditAt ? 'done' : 'draft')}</span>`).join('');
    $('mOverviewTotal').innerHTML = totalHtml();
    $('mOverviewList').innerHTML = dishes.map(d => {
      const tg = fieldTagger(d);
      const ex = EXTRAS.map(e => extraText(d.extras[e.key]) ? `${e.label} ${extraText(d.extras[e.key])}` : '').filter(Boolean).join('、');
      return `<article class="saved-dish">
        <div class="saved-head">${numHtml(d, d.firstEditAt ? 'done' : 'draft')}<b class="dish-name">${esc(d.name)}${d.onPhoto ? '' : ' <small>（補充）</small>'}</b>${modTag(d)}${kcalHtml(d)}</div>
        <dl class="ov">
          <dt>食材</dt><dd>${esc(d.ingredients.map(ingText).join('、') || '—')} ${tg('ing')}</dd>
          <dt>份量</dt><dd>${esc(amountText(d))}${d.leftover ? `（${esc(leftoverLabel(d.leftover))}）` : ''} ${tg('amount')}</dd>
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
    document.querySelectorAll('.aid-tab').forEach(t => {
      t.classList.toggle('is-on', Number(t.dataset.aid) === next);
      t.setAttribute('aria-selected', Number(t.dataset.aid) === next ? 'true' : 'false');
    });
    $('mEditStart').hidden = !!next;
    $('mAidPick').hidden = true;
    $('mAid1Hint').hidden = next !== 1;
    $('mTagCard').hidden = next !== 1 || selectedNo == null;
    $('mChatLog').hidden = !(next === 2 || next === 3);
    $('mChatFoot').hidden = !(next === 2 || next === 3);
    updateChatPlaceholder();
    renderSuggestions(next === 2 || next === 3 ? ((meal.suggestions || {})[next] || []) : []);
  }

  // 選定菜之後，輸入框提示改成「說出或打出 ① 炒麵要怎麼改」
  function updateChatPlaceholder(){
    const d = selected();
    $('mChatInput').placeholder = d ? `說出或打出 ${circled(d.no)} ${d.name}要怎麼改`
      : aid === 2 ? '說出或打出食物與份量，例如：白飯只吃半碗' : '跟 AI 說哪裡要改';
  }
  function renderDraft(){
    const ov = $('mOverlay');
    ov.innerHTML = '';
    dishes.filter(d => d.onPhoto && d.x != null).forEach(d => {
      const m = document.createElement('button');
      m.type = 'button';
      m.className = 'marker' + (d.no === selectedNo ? ' is-on' : '') + (d.firstEditAt ? ' is-done' : '');
      m.style.left = `${d.x}%`;
      m.style.top = `${d.y}%`;
      m.setAttribute('aria-label', `${d.no} ${d.name}`);
      m.innerHTML = `${numHtml(d)}<span class="label">${esc(d.name)}</span>`;
      m.addEventListener('click', () => onMarker(d, 'photo'));
      ov.appendChild(m);
    });
    const extra = dishes.filter(d => !d.onPhoto || d.x == null);
    $('mExtraDishes').hidden = aid !== 1 || !extra.length;
    $('mExtraDishes').innerHTML = extra.map(d => `<button type="button" class="tag tag-extra${d.no === selectedNo ? ' is-on' : ''}" data-no="${d.no}">${numHtml(d)} ${esc(d.name)}${modTag(d)}</button>`).join('');
    $('mExtraDishes').querySelectorAll('[data-no]').forEach(b => b.addEventListener('click', () => onMarker(dishes.find(x => x.no === Number(b.dataset.no)), 'list')));
    const list = $('mDishList');
    list.hidden = aid === 1;
    list.innerHTML = dishes.map(d => `<li class="dish-row${d.no === selectedNo ? ' is-on' : ''}" data-no="${d.no}">
      ${numHtml(d)}
      <span class="name">${esc(d.name)}${d.onPhoto ? '' : ' <small>（補充）</small>'}${modTag(d)}
        <small class="ings">${esc(d.ingredients.map(ingText).join('、'))}${d.cooking ? `・${esc(d.cooking)}` : ''}${d.sweetness ? `・${esc(d.sweetness)}` : ''}${d.leftover ? `・${esc(leftoverLabel(d.leftover))}` : ''}${EXTRAS.map(e => extraText(d.extras[e.key]) ? `・${e.label} ${esc(extraText(d.extras[e.key]))}` : '').join('')}${d.plate ? `・盤子${esc(d.plate)}` : ''}</small></span>
      <span class="amount-tag">${esc(amountText(d))}</span>${kcalHtml(d)}</li>`).join('');
    list.querySelectorAll('.dish-row').forEach(li => li.addEventListener('click', () => { const x = dishes.find(y => y.no === Number(li.dataset.no)); if (x) onMarker(x, 'list'); }));
    updateChatPlaceholder();
    if (aid === 1) renderTagCard();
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
    stopDwell();
    meal.lastActionSeq = null;
    selectedNo = d.no === selectedNo ? null : d.no;
    tab = null;
    logEvent('dish_selected', { no: d.no, selected: selectedNo != null });
    // (12/20) every selection, in any Aid: which dish, its name, how, when (event time + aid)
    logEvent('select_dish', { no: d.no, name: d.name, selected: selectedNo != null, via: how || 'photo' });
    if (aid === 1 && selectedNo != null) meal.dwellStart = { no: d.no, at: Date.now() };
    $('mTagCard').hidden = aid !== 1 || selectedNo == null;
    renderDraft();
    if (aid === 1 && selectedNo != null) requestAnimationFrame(() => $('mTagCard').scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
    if (aid !== 1) input.focus({ preventScroll: true });
  }
  function stopDwell(){
    const s = meal && meal.dwellStart;
    if (!s) return;
    meal.dwell[s.no] = Math.round(((meal.dwell[s.no] || 0) + (Date.now() - s.at) / 1000) * 10) / 10;
    meal.dwellStart = null;
  }
  const selected = () => dishes.find(d => d.no === selectedNo) || null;
  // 編號狀態：正在修改（選定）= 實心紫；改過 = 綠；還沒改（AI 草稿）= 空心
  const numState = d => (d.no === selectedNo ? 'on' : d.firstEditAt ? 'done' : 'draft');
  const numHtml = (d, st) => `<span class="num st-${st || numState(d)}">${d.no}</span>`;
  const modTag = d => (d.firstEditAt ? ' <small class="mod-tag">已修改</small>' : '');
  // 總覽：每個欄位改過 → 已修改，沒改 → 推測（依這道菜的修正紀錄）
  const FIELD_GROUP = f => (f === 'name' ? 'name' : f === 'amount' || f === 'leftover' ? 'amount' : f === 'cooking' || f === 'sweetness' ? 'cook'
    : f === 'ingredient-add' || f === 'ratio' || f.startsWith('ingredient:') ? 'ing' : f === 'note' ? 'note' : f === 'dish-add' ? 'all'
    : f === 'oil' || f === 'salt' || f === 'sugar' || f === 'plate' ? 'other' : '');
  function fieldTagger(d){
    const mod = new Set(meal.corrections.filter(c => c.dishNo === d.no).map(c => FIELD_GROUP(String(c.field))));
    return g => (mod.has(g) || mod.has('all') ? '<span class="fs fs-mod">已修改</span>' : '<span class="fs fs-guess">推測</span>');
  }

  function renderTagCard(){
    const d = selected();
    const card = $('mTagCard');
    card.hidden = !d;
    if (!d) return;
    const ingTabs = d.ingredients.map((g, i) => `<button type="button" class="tag${tab === 'ing:' + i ? ' is-on' : ''}" data-tab="ing:${i}">${esc(g.name)}</button>`).join('');
    const isOther = tab === 'other' || (tab || '').startsWith('extra:');
    card.innerHTML = `
      <div class="tc-top">
        <div class="tc-name">${numHtml(d, 'on')}<span class="tc-title">${esc(d.name)}</span>${kcalHtml(d)}</div>
        <div class="tc-actions">
          <button type="button" class="tc-btn${tab === 'name' ? ' is-on' : ''}" data-act="name">改菜名</button>
          <button type="button" class="tc-btn${tab === 'amount' ? ' is-on' : ''}" data-act="amount">改份量 <b>${esc(amountText(d))}</b></button>
        </div>
        <div class="tc-left" role="group" aria-label="剩多少">
          ${LEFTOVER.map(l => `<button type="button" class="left-btn${d.leftover === l.key ? ' is-on' : ''}" data-left="${l.key}">${l.label}</button>`).join('')}
        </div>
      </div>
      <div class="tc-tags">
        ${ingTabs}
        ${d.category === 'beverage'
          ? `<button type="button" class="tag tag-cook${tab === 'sweet' ? ' is-on' : ''}" data-tab="sweet">甜度${d.sweetness ? `：${esc(d.sweetness)}` : ''}</button>`
          : `<button type="button" class="tag tag-cook${tab === 'cooking' ? ' is-on' : ''}" data-tab="cooking">烹調${d.cooking ? `：${esc(d.cooking)}` : ''}</button>`}
        <button type="button" class="tag tag-other${isOther ? ' is-on' : ''}" data-tab="other">其他</button>
      </div>
      <div class="tc-body${isOther ? ' has-side' : ''}">
        ${isOther ? `<div class="tc-side">${EXTRAS.map(e => `<button type="button" class="side-tag${tab === 'extra:' + e.key ? ' is-on' : ''}" data-tab="extra:${e.key}">${e.label}${extraText(d.extras[e.key]) ? '<i></i>' : ''}</button>`).join('')}</div>` : ''}
        <div class="tc-panel">${panelHtml(d)}</div>
      </div>`;
    card.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => {
      tab = b.dataset.tab === tab ? null : b.dataset.tab;
      meal.lastActionSeq = null;
      logEvent('tag_opened', { no: d.no, tab });
      renderTagCard();
    }));
    card.querySelector('[data-act="amount"]').addEventListener('click', () => {
      tab = tab === 'amount' ? null : 'amount';
      logEvent('tag_opened', { no: d.no, tab });
      renderTagCard();
    });
    card.querySelector('[data-act="name"]').addEventListener('click', () => openNameSheet(d));
    card.querySelectorAll('[data-left]').forEach(b => b.addEventListener('click', () => {
      const before = leftoverLabel(d.leftover);
      d.leftover = d.leftover === b.dataset.left ? null : b.dataset.left;
      addCorrection(d, 'leftover', before, leftoverLabel(d.leftover), 'tap');
      meal.lastActionSeq = null;
      renderAll();
    }));
    card.querySelectorAll('[data-step]').forEach(b => b.addEventListener('click', () => step(d, Number(b.dataset.step))));
    card.querySelectorAll('[data-unit]').forEach(b => b.addEventListener('click', () => setUnit(d, b.dataset.unit)));
    card.querySelectorAll('[data-clear]').forEach(b => b.addEventListener('click', () => clearValue(d)));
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
  // what the active tag edits: { get, set, units, label, field }
  function target(d){
    if (tab === 'amount' || (tab === 'ing:0' && d.ingredients.length === 1)){
      return { field: 'amount', label: `${d.name} 的份量`, value: d.amount, unit: d.unit, units: unitsFor(d), min: MIN_AMOUNT,
        set: (v, u) => { d.amount = v; d.unit = u; } };
    }
    if ((tab || '').startsWith('ing:')){
      const g = d.ingredients[Number(tab.slice(4))];
      if (!g) return null;
      return { field: `ingredient:${g.name}`, label: `${g.name} 的份量`, value: g.amount, unit: g.unit, units: INGREDIENT_UNITS, min: MIN_AMOUNT,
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
    if (!t) return '<p class="tc-hint">點上面的標籤修改：食材、烹調或其他。</p>';
    const unitFallback = t.unit || null;
    return `<p class="tc-label">${esc(t.label)}${t.level ? `<span class="level">${esc(t.level)}</span>` : ''}</p>
      <div class="stepper">
        <button type="button" class="step-btn" data-step="-1" aria-label="減少"${t.value == null || t.value <= stepOf(t.unit) + 1e-6 ? ' disabled' : ''}>−</button>
        <span class="amount">${t.value == null ? '未填' : esc(fmtNum(t.value))}</span>
        <button type="button" class="step-btn" data-step="1" aria-label="增加"${t.value != null && t.value >= maxOf(t.unit) ? ' disabled' : ''}>＋</button>
      </div>
      <div class="units">${t.units.map(u => `<button type="button" class="unit-btn${unitFallback === u ? ' is-on' : ''}" data-unit="${u}">${u}</button>`).join('')}</div>
      ${t.field !== 'amount' && t.value != null ? '<button type="button" class="clear-btn" data-clear="1">清除（改回未填）</button>' : ''}`;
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
    if (addCorrection(d, t.field, before, after, 'tap', { stepper: true }) && t.field === 'amount') updateNutrition(d);
    renderAll();
  }
  function setUnit(d, u){
    const t = target(d);
    if (!t) return;
    const before = targetText(d, t);
    // never invent a number: no value → only the unit; to / from 克 the old number means nothing → 未填
    const keep = t.value != null && (u === '克') === (t.unit === '克');
    t.set(keep ? t.value : null, u);
    const after = targetText(d, target(d));
    if (addCorrection(d, t.field, before, after, 'tap', { unitOnly: keep }) && t.field === 'amount') updateNutrition(d);
    meal.lastActionSeq = null;
    renderAll();
  }
  function clearValue(d){
    const t = target(d);
    if (!t || t.field === 'amount') return;
    const before = targetText(d, t);
    t.set(null, t.unit);
    addCorrection(d, t.field, before, '', 'tap', { cleared: true });
    meal.lastActionSeq = null;
    renderAll();
  }
  const maxOf = unit => (unit === '克' ? 2000 : MAX_AMOUNT);
  function targetText(d, t){
    if (t.field === 'amount') return amountText(d);
    if (t.field.startsWith('ingredient:')){ const g = d.ingredients.find(x => `ingredient:${x.name}` === t.field); return g && g.amount != null ? fmtAmount(g.amount, g.unit) : ''; }
    return d.extras[t.field] && d.extras[t.field].amount != null ? fmtAmount(d.extras[t.field].amount, d.extras[t.field].unit) : '';
  }

  /* 改菜名：清單選擇 (never free text in Aid 1).
     先只顯示這道菜的相關菜名（multi-config.json nameRelated，key = 草稿菜名；目前的菜名排第一個，
     其餘固定順序、不標示答案），「更多」才展開 nameChoices 全部。 */
  let nameDish = null, nameMore = false;
  function nameChoiceList(d, all){
    const nc = config.nameChoices || [];
    const full = Array.isArray(nc) ? nc : (nc[d.foodType] || nc.other || []);
    const rel = (config.nameRelated || {})[(d.draft && d.draft.name) || d.name];
    if (!Array.isArray(rel) || !rel.length) return [...new Set([d.name, ...full])]; // no related group → the whole list
    const list = [...new Set([d.name, ...rel])];
    return all ? [...new Set([...list, ...full])] : list.slice(0, 8);
  }
  function renderNameChoices(){
    const d = nameDish;
    if (!d) return;
    const choices = nameChoiceList(d, nameMore);
    const hasRel = Array.isArray((config.nameRelated || {})[(d.draft && d.draft.name) || d.name]);
    $('mNameChoices').innerHTML = choices.map(n => `<button type="button" class="unit-btn${n === d.name ? ' is-on' : ''}" data-name="${esc(n)}">${esc(n)}</button>`).join('')
      + (!nameMore && hasRel ? '<button type="button" class="unit-btn more-btn" data-more="1">更多 ▾</button>' : '');
    $('mNameChoices').querySelectorAll('[data-name]').forEach(b => b.addEventListener('click', () => {
      const before = d.name;
      const moreUsed = nameMore;
      d.name = b.dataset.name;
      $('mNameSheet').hidden = true;
      if (addCorrection(d, 'name', before, d.name, 'tap', moreUsed ? { moreUsed: true } : undefined)) updateNutrition(d);
      nameDish = null;
      renderAll();
    }));
    const more = $('mNameChoices').querySelector('[data-more]');
    if (more) more.addEventListener('click', () => {
      nameMore = true;
      d.renameMore = true;
      logEvent('rename_more', { no: d.no });
      renderNameChoices();
      $('mNameChoices').scrollIntoView({ block: 'nearest' });
    });
  }
  function openNameSheet(d){
    nameDish = d;
    nameMore = false;
    logEvent('rename_opened', { no: d.no });
    $('mNameTitle').textContent = `${circled(d.no)} 改菜名`;
    renderNameChoices();
    $('mNameSheet').hidden = false;
  }
  $('mNameCancel').addEventListener('click', () => { $('mNameSheet').hidden = true; logEvent('rename_cancelled', { no: nameDish && nameDish.no }); nameDish = null; });

  /* ---------- Aid 2 / Aid 3: voice + typing + AI option buttons ---------- */
  const input = $('mChatInput');
  input.addEventListener('input', () => {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 110) + 'px';
  });
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing){ e.preventDefault(); send(); }
  });
  $('mSendBtn').addEventListener('click', () => send());

  function addMessage(role, text, opts = {}){
    const el = document.createElement('div');
    el.className = `msg msg-${role}${opts.waiting ? ' is-waiting' : ''}`;
    el.innerHTML = opts.waiting ? '<span class="dots"><i></i><i></i><i></i></span> 正在整理' : esc(text);
    if (opts.tag) el.insertAdjacentHTML('afterbegin', `<span class="msg-tag">${esc(opts.tag)}</span>`);
    $('mChatLog').appendChild(el);
    requestAnimationFrame(() => { el.scrollIntoView({ block: 'end' }); });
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
    return { no: d.no, name: d.name, category: d.category, foodType: d.foodType, onPhoto: d.onPhoto,
      amount: d.amount, unit: d.unit, cooking: d.cooking, ingredients: d.ingredients.map(i => ({ name: i.name, amount: i.amount, unit: i.unit })),
      leftover: d.leftover, oil: extraText(d.extras.oil), salt: extraText(d.extras.salt), sugar: extraText(d.extras.sugar),
      sweetness: d.sweetness || null, plate: d.plate || '', notes: d.notes };
  }
  // the old three-group-compatible request, used only while /api/multi/chat is not deployed yet
  function legacyDish(d){
    return {
      no: d.no, name: d.name, category: d.category, foodType: d.foodType, onPhoto: d.onPhoto,
      fields: { size: 'M', cookingMethod: d.cooking ? (COOKING_TO_API[d.cooking] || d.cooking) : null, sugar: null, salt: null, seasonings: null,
        portionGrams: d.unit === '克' ? Math.round(d.amount) : null },
      fieldSource: { size: 'user', cookingMethod: 'default', sugar: 'default', salt: 'default', seasonings: 'default' },
      notes: d.notes.concat(d.ingredients.length ? [`食材:${d.ingredients.map(i => i.name).join('、')}`] : []),
      count: null, aiCount: null, countUnit: null, countable: false, countConfirmed: false, countAsked: true
    };
  }
  async function postJson(url, body){
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), CHAT_TIMEOUT_MS) : null;
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), ...(ctrl ? { signal: ctrl.signal } : {}) });
      let data = null;
      try { data = await res.json(); } catch (e){ data = null; }
      return { res, data };
    } finally { if (timer) clearTimeout(timer); }
  }
  async function askAI(sentAid, text){
    const history = meal.messages.filter(m => m.aid === sentAid && !m.failed).slice(-13, -1).map(m => ({ role: m.role === 'ai' ? 'assistant' : 'user', content: m.text }));
    let { res, data } = await postJson(`${BACKEND_URL}/api/multi/chat`, {
      aid: sentAid, dishes: dishes.map(chatDish), history, message: text, askedCount: meal.askedCount || 0, selected: selectedNo });
    if (res.status === 404){
      ({ res, data } = await postJson(`${BACKEND_URL}/api/chat`, { group: 'C', dishes: dishes.map(legacyDish), selected: selectedNo != null ? { type: 'dish', no: selectedNo } : null, history, message: text }));
      if (!res.ok || !data || typeof data.reply !== 'string') throw new Error('chat failed');
      return { ...legacyToOps(data, text), endpoint: 'legacy' };
    }
    if (!res.ok || !data || typeof data.reply !== 'string' || !Array.isArray(data.ops)) throw new Error((data && data.error) || 'chat failed');
    return { ...data, endpoint: 'multi' };
  }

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
    dropPending('new-message');
    const sentAid = aid;
    const selAtSend = (() => { const d = dishes.find(x => x.no === selectedNo); return { no: d ? d.no : null, name: d ? d.name : null }; })();
    const userMsg = { role: 'user', aid: sentAid, text, ...(raw !== text ? { textRaw: raw } : {}), ...(heard ? { voiceTranscript: heard } : {}), via, at: nowIso() };
    meal.messages.push(userMsg);
    const bubble = addMessage('user', text, { tag: AIDS[sentAid] });
    logEvent('message_submitted', { via, length: text.length, ...(selectedNo != null ? { selectedNo } : {}) });
    renderSuggestions([]);

    chatBusy = true; setBusy();
    const wait = addMessage('ai', '', { waiting: true });
    const t0 = performance.now();
    const mealNow = meal;
    try {
      const data = await askAI(sentAid, text);
      if (meal !== mealNow) return;     // the meal ended while waiting
      wait.remove();
      if (data.model) meal.aiModel = data.model;
      const ops = data.offTopic ? [] : data.ops;
      const asked = sentAid === 3 && !!data.question;
      if (asked) meal.askedCount = (meal.askedCount || 0) + 1;
      const aiMsg = { role: 'ai', aid: sentAid, text: '', at: nowIso(), latencyMs: Math.round(performance.now() - t0), endpoint: data.endpoint, selAtSend,
        isClarification: asked, question: asked ? data.question : null, offTopic: !!data.offTopic, proposed: ops, dropped: data.dropped || [] };
      meal.messages.push(aiMsg);
      if (sentAid === 2){
        // Aid 2: fills in at once, never asks back
        const changes = applyOps(ops, via, { aid: 2, text, sel: selAtSend });
        aiMsg.text = changes.length ? `已填入：${changes.map(c => c.summary).join('；')}`
          : data.offTopic ? data.reply
          : ops.length ? '紀錄裡已經是這樣了，沒有更改。'
          : '沒有聽懂要改哪裡，請再說一次（例如：白飯只吃半碗）。';
        aiMsg.applied = changes.map(c => c.seq);
        addMessage('ai', aiMsg.text);
      } else {
        // Aid 3: the participant confirms before the record changes
        aiMsg.text = data.reply || (ops.length ? '要這樣更新嗎？' : '好的。');
        const el = addMessage('ai', aiMsg.text);
        if (ops.length) askConfirm(el, aiMsg, ops, via, text);
      }
      meal.suggestions = { ...(meal.suggestions || {}), [sentAid]: Array.isArray(data.suggestions) ? data.suggestions.slice(0, 3) : [] };
      if (aid === sentAid) renderSuggestions(meal.suggestions[sentAid]);
      logEvent('ai_response', { ops: ops.length, asked, endpoint: data.endpoint });
    } catch (err){
      if (meal !== mealNow) return;
      wait.remove();
      bubble.remove();
      userMsg.failed = true;
      addMessage('ai', '連線有點慢，請再送一次。');
      if (textArg == null && !input.value) input.value = raw;
      logEvent('chat_failed', { reason: String(err && err.name === 'AbortError' ? 'timeout' : (err && err.message) || err).slice(0, 60) });
    } finally {
      chatBusy = false; setBusy();
    }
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
      case 'ingredientAmount': return `${n}${o.name} ${fmtAmount(o.amount, o.unit)}`;
      case 'ratio': return `${n}比例 ${(o.parts || []).join(':')} = ${o.ratio.join(':')}`;
      case 'addDish': return `新增 ${o.name}${o.amount != null ? ' ' + fmtAmount(o.amount, o.unit) : ''}`;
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
    meal.pendingConfirm = { aiMsg, box };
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
    const note = (c, d, o) => { if (c){ out.push({ seq: c.seq, summary: opSummary(o) }); if (d) touched.add(d); } };
    const touched = new Set();
    try {
      for (const o of ops || []){
        const d = dishes.find(x => x.no === o.no);
        switch (o.op){
          case 'rename': if (d){ const b = d.name; d.name = o.name; note(addCorrection(d, 'name', b, d.name, via, extra), d, o); } break;
          case 'amount': if (d){ const b = amountText(d); d.amount = o.amount; d.unit = o.unit; note(addCorrection(d, 'amount', b, amountText(d), via, extra), d, o); } break;
          case 'cooking': if (d && d.category !== 'beverage'){ const b = d.cooking || ''; d.cooking = o.cooking; note(addCorrection(d, 'cooking', b, d.cooking, via, extra), d, o); } break;
          case 'leftover': if (d){ const b = leftoverLabel(d.leftover); d.leftover = o.leftover; note(addCorrection(d, 'leftover', b, leftoverLabel(d.leftover), via, extra), d, o); } break;
          case 'level': case 'extra': if (d && d.extras[o.field]){
            const e = d.extras[o.field]; const b = extraText(e);
            if (o.op === 'level') e.level = o.level; else { e.amount = o.amount; e.unit = o.unit; }
            note(addCorrection(d, o.field, b, extraText(e), via, { ...extra, kind: o.op }), d, o);
          } break;
          case 'addIngredient': if (d && !d.ingredients.some(i => i.name === o.name) && d.ingredients.length < MAX_INGREDIENTS_AI){
            const b = d.ingredients.map(i => i.name).join('、');
            d.ingredients.push({ name: o.name, amount: o.amount, unit: o.unit, origin: 'user' });
            note(addCorrection(d, 'ingredient-add', b, d.ingredients.map(ingText).join('、'), via, { ...extra, hidden: hiddenWords, ingredient: o.name }), d, o);
          } break;
          case 'ingredientAmount': if (d){
            const g = d.ingredients.find(i => i.name === o.name); if (!g) break;
            const b = g.amount != null ? fmtAmount(g.amount, g.unit) : '';
            g.amount = o.amount; g.unit = o.unit;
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
            const no = dishes.reduce((m, x) => Math.max(m, x.no), 0) + 1;
            const category = o.category === 'beverage' ? 'beverage' : 'food';
            const foodType = FD.guessFoodType(o.name, category);
            const nd = { no, name: o.name, category, foodType, onPhoto: false, origin: 'user', x: null, y: null,
              amount: o.amount != null ? o.amount : null, unit: o.unit || unitsFor({ foodType })[0],
              cooking: category === 'beverage' ? null : (o.cooking || null),
              ingredients: [{ name: o.name, amount: null, unit: null, origin: 'user' }], leftover: null, sweetness: null,
              extras: { oil: blankExtra(), salt: blankExtra(), sugar: blankExtra() }, notes: [], nut: null, draft: null };
            dishes.push(nd);
            note(addCorrection(nd, 'dish-add', '', `${nd.name} ${amountText(nd)}`, via, { ...extra, hidden: true }), nd, o);
            break;
          }
          default: break;
        }
      }
    } finally { aid = prevAid; selOverride = null; }
    meal.lastActionSeq = null;
    touched.forEach(d => updateNutrition(d));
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
  function leftoverIn(text){
    if (/全(部)?吃完|吃光|都吃完|全吃了/.test(text)) return 'none';
    if (/剩(下)?(很多|大部分|一大半)/.test(text)) return 'lots';
    if (/剩(下)?一半|吃了?一半/.test(text)) return 'half';
    if (/剩(下)?(一些|一點|一點點|幾口)/.test(text)) return 'some';
    return null;
  }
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
      else if (frac && frac.unit) ops.push({ op: 'amount', no: focus.no, amount: frac.value, unit: unitsFor(focus).includes(frac.unit) ? frac.unit : focus.unit });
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
    return { reply: data.offTopic ? '我只能協助記錄這一餐吃了什麼喔～請告訴我哪裡要修改。' : (ops.length ? '' : '沒有聽懂要改哪裡，請再說一次。'),
      ops: data.offTopic ? [] : ops, question: null, offTopic: !!data.offTopic, suggestions: [], dropped: [] };
  }
  const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  /* voice: Web Speech → the box (the raw transcript is kept) */
  let rec = null;
  function stopVoice(){
    voiceRaw = null;
    if (rec){ const r = rec; rec = null; r.onresult = null; try { r.abort ? r.abort() : r.stop(); } catch (e){ /* */ } $('mMicBtn').classList.remove('is-on'); }
  }
  $('mMicBtn').addEventListener('click', () => {
    const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Ctor){ toast('這個瀏覽器不支援語音，請直接打字'); logEvent('voice_unsupported'); return; }
    if (rec){ rec.stop(); return; }
    rec = new Ctor();
    rec.lang = 'zh-TW';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    $('mMicBtn').classList.add('is-on');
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
    rec.onend = () => { if (rec === thisRec){ rec = null; $('mMicBtn').classList.remove('is-on'); } };
    try { rec.start(); } catch (e){ rec = null; $('mMicBtn').classList.remove('is-on'); }
  });

  /* ---------- 完成 → record → next meal ---------- */
  function waitNutrition(){
    return new Promise(resolve => {
      const t0 = Date.now();
      (function check(){
        if (!dishes.some(d => d.nut && d.nut.status === 'loading') || Date.now() - t0 > 15000) resolve();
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
      session.next += 1;
      saveProgress();
      if (session.next >= config.meals.length) finishSession();
      else startMeal();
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
    return {
      no: d.no, name: d.name, category: d.category, foodType: d.foodType, onPhoto: d.onPhoto, origin: d.origin,
      plate: d.plate || null, ratio: d.ratio || null, ratioParts: d.ratioParts || null,
      amount: d.amount, unit: d.unit, amountText: amountText(d), cooking: d.cooking,
      ingredients: d.ingredients.map(i => ({ name: i.name, amount: i.amount, unit: i.unit, origin: i.origin })),
      sweetness: d.category === 'beverage' ? (d.sweetness || null) : null,
      leftover: d.leftover, leftoverText: leftoverLabel(d.leftover) || null,
      oil: { ...d.extras.oil, text: extraText(d.extras.oil) }, salt: { ...d.extras.salt, text: extraText(d.extras.salt) },
      sugar: { ...d.extras.sugar, text: extraText(d.extras.sugar) },
      notes: d.notes, draft: d.draft,
      aidsUsed: (d.aidsUsed || []).slice().sort(), firstEditAt: d.firstEditAt || null, lastEditAt: d.lastEditAt || null,
      dwellSec: meal.dwell[d.no] || 0, renameMore: !!d.renameMore,
      kcal: kcalOf(d), nutrition: d.nut && d.nut.status !== 'loading' ? d.nut : { status: 'failed' }
    };
  }
  function buildRecord(){
    const t = meal.times;
    meal.times.savedAt = nowIso();
    const known = dishes.map(kcalOf).filter(v => v != null);
    return {
      id: meal.id, study: 'multi', appVersion: APP_VERSION, pid: PID, mealId: MEAL_ID,
      sessionId: session.id, mealIndex: session.next, mealKind: mealCfg.kind, mealLabel: mealCfg.label, practice: mealCfg.kind === 'practice',
      draftVersion: config.draftVersion || null,
      userAgent: navigator.userAgent.slice(0, 300),
      photo: { id: mealCfg.id, image: mealCfg.image },
      times: { ...t, totalSec: sec(t.startedAt, t.doneAt), editSec: sec(t.draftEnteredAt, t.doneAt) },
      draft: meal.draft,
      dishes: dishes.map(dishRecord),
      corrections: meal.corrections,
      correctionCount: meal.corrections.filter(c => !c.netZero).length,
      aidSwitches: meal.aidSwitches,
      aidSwitchCount: meal.aidSwitches.filter(s => s.from != null).length,
      aidsUsed: [...new Set(meal.corrections.map(c => c.aid).filter(Boolean))].sort(),
      aiModelSeen: meal.aiModel || null,
      aidPicked: (meal.aidSwitches[0] || {}).to || null,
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
