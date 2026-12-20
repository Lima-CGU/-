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
  const MERGE_MS = 2500;                   // −／＋ taps on the same field within this time = one correction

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
  let selectedNo = null;   // Aid 1 selected dish
  let tab = null;          // Aid 1 active tag: 'amount' | 'ing:i' | 'cooking' | 'other' | 'extra:oil' …
  let busy = false;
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
      ingredients: ings, leftover: null,
      extras: { oil: blankExtra(), salt: blankExtra(), sugar: blankExtra() },
      notes: [], nut: null
    };
    d.draft = snapshot(d);
    return d;
  }
  function blankExtra(){ return { amount: null, unit: null, level: null }; }
  function snapshot(d){
    return { name: d.name, amount: d.amount, unit: d.unit, amountText: amountText(d), cooking: d.cooking,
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
  function addCorrection(d, field, from, to, via, extra){
    if (from === to) return null;
    const at = nowIso();
    const last = meal.corrections[meal.corrections.length - 1];
    // −／＋ taps in a row on the same field: one correction (from = before the first tap)
    if (via === 'tap' && last && last.via === 'tap' && last.dishNo === (d && d.no) && last.field === field
        && Date.parse(at) - Date.parse(last.at) < MERGE_MS && extra && extra.stepper && last.stepper){
      last.to = to; last.at = at; last.t = sec(meal.times.startedAt, at); last.taps = (last.taps || 1) + 1;
      if (last.from === last.to) meal.corrections.pop();
      touchDish(d, at);
      return last;
    }
    const c = { seq: meal.corrections.length + 1, at, t: sec(meal.times.startedAt, at), aid, via,
      dishNo: d ? d.no : null, dishName: d ? d.name : null, field, from, to, ...(extra || {}) };
    meal.corrections.push(c);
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
    if (d.unit === '克') body.portionGrams = Math.round(d.amount);
    else if (COUNT_UNITS.includes(d.unit) || countUnit){ body.count = 1; body.countUnit = countUnit || d.unit; }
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
    if (session.next >= config.meals.length) session = { id: 'ms-' + uid(), pid: PID, next: 0 };
    saveProgress();
    startMeal();
  });

  function startMeal(){
    mealCfg = config.meals[session.next];
    if (!mealCfg){ finishSession(); return; }
    aid = null; selectedNo = null; tab = null;
    meal = {
      id: 'mm-' + uid(),
      times: { startedAt: nowIso() },
      corrections: [], aidSwitches: [], messages: [], events: [], dwell: {}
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
    $('mOverviewTotal').innerHTML = totalHtml();
    $('mOverviewList').innerHTML = dishes.map(d => {
      const ex = EXTRAS.map(e => extraText(d.extras[e.key]) ? `${e.label} ${extraText(d.extras[e.key])}` : '').filter(Boolean).join('、');
      return `<article class="saved-dish">
        <div class="saved-head"><span class="num">${d.no}</span><b class="dish-name">${esc(d.name)}${d.onPhoto ? '' : ' <small>（補充）</small>'}</b>${kcalHtml(d)}</div>
        <dl class="ov">
          <dt>食材</dt><dd>${esc(d.ingredients.map(ingText).join('、') || '—')}</dd>
          <dt>份量</dt><dd>${esc(amountText(d))}${d.leftover ? `（${esc(leftoverLabel(d.leftover))}）` : ''}</dd>
          ${d.category === 'beverage' ? '' : `<dt>烹調</dt><dd>${esc(d.cooking || '—')}</dd>`}
          ${ex ? `<dt>其他</dt><dd>${esc(ex)}</dd>` : ''}
          ${d.notes.length ? `<dt>備註</dt><dd>${esc(d.notes.join('；'))}</dd>` : ''}
        </dl></article>`;
    }).join('');
  }
  $('mOverviewNextBtn').addEventListener('click', () => {
    if (!meal.times.draftEnteredAt){ enterDraft(); return; }
    finishMeal();
  });
  $('mOverviewEditBtn').addEventListener('click', () => { logEvent('overview_edit_again'); enterDraft(); });

  /* ---------- D ---------- */
  function enterDraft(){
    const first = !meal.times.draftEnteredAt;
    meal.times.draftEnteredAt = meal.times.draftEnteredAt || nowIso();
    $('mDraftTitle').textContent = mealCfg.label || '這一餐';
    if (first){ setAid(null); }
    else setAid(aid);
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
    stopDwell();
    setAid(next);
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
    $('mChatInput').placeholder = next === 2 ? '說出或打出食物與份量，例如：白飯只吃半碗' : '跟 AI 說哪裡要改';
    if (next !== 1) selectedNo = null;
    renderSuggestions(next === 2 || next === 3 ? (meal.suggestions || []) : []);
  }

  function renderDraft(){
    const ov = $('mOverlay');
    ov.innerHTML = '';
    dishes.filter(d => d.onPhoto && d.x != null).forEach(d => {
      const m = document.createElement('button');
      m.type = 'button';
      m.className = 'marker' + (d.no === selectedNo ? ' is-on' : '') + (d.lastEditAt ? ' is-done' : '');
      m.style.left = `${d.x}%`;
      m.style.top = `${d.y}%`;
      m.setAttribute('aria-label', `${d.no} ${d.name}`);
      m.innerHTML = `<span class="num">${d.no}</span><span class="label">${esc(d.name)}</span>`;
      m.addEventListener('click', () => onMarker(d));
      ov.appendChild(m);
    });
    const list = $('mDishList');
    list.hidden = aid === 1;
    list.innerHTML = dishes.map(d => `<li class="dish-row${d.no === selectedNo ? ' is-on' : ''}">
      <span class="num">${d.no}</span>
      <span class="name">${esc(d.name)}${d.onPhoto ? '' : ' <small>（補充）</small>'}
        <small class="ings">${esc(d.ingredients.map(ingText).join('、'))}${d.cooking ? `・${esc(d.cooking)}` : ''}${d.leftover ? `・${esc(leftoverLabel(d.leftover))}` : ''}${EXTRAS.map(e => extraText(d.extras[e.key]) ? `・${e.label} ${esc(extraText(d.extras[e.key]))}` : '').join('')}</small></span>
      <span class="amount-tag">${esc(amountText(d))}</span>${kcalHtml(d)}</li>`).join('');
    if (aid === 1) renderTagCard();
  }
  function renderAll(){
    if (!document.querySelector('[data-screen="draft"]').hidden) renderDraft();
    if (!document.querySelector('[data-screen="overview"]').hidden) renderOverview();
  }

  /* ---------- Aid 1: tag card ---------- */
  function onMarker(d){
    if (aid !== 1){
      if (!aid) toast('請先按「修改」，選擇修改的方式');
      return;
    }
    stopDwell();
    selectedNo = d.no === selectedNo ? null : d.no;
    tab = null;
    logEvent('dish_selected', { no: d.no, selected: selectedNo != null });
    if (selectedNo != null) meal.dwellStart = { no: d.no, at: Date.now() };
    $('mTagCard').hidden = selectedNo == null;
    renderDraft();
    if (selectedNo != null) requestAnimationFrame(() => $('mTagCard').scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  }
  function stopDwell(){
    const s = meal && meal.dwellStart;
    if (!s) return;
    meal.dwell[s.no] = Math.round(((meal.dwell[s.no] || 0) + (Date.now() - s.at) / 1000) * 10) / 10;
    meal.dwellStart = null;
  }
  const selected = () => dishes.find(d => d.no === selectedNo) || null;

  function renderTagCard(){
    const d = selected();
    const card = $('mTagCard');
    card.hidden = !d;
    if (!d) return;
    const ingTabs = d.ingredients.map((g, i) => `<button type="button" class="tag${tab === 'ing:' + i ? ' is-on' : ''}" data-tab="ing:${i}">${esc(g.name)}</button>`).join('');
    const isOther = tab === 'other' || (tab || '').startsWith('extra:');
    card.innerHTML = `
      <div class="tc-top">
        <div class="tc-name"><span class="num">${d.no}</span>${esc(d.name)}</div>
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
        ${d.category === 'beverage' ? '' : `<button type="button" class="tag tag-cook${tab === 'cooking' ? ' is-on' : ''}" data-tab="cooking">烹調${d.cooking ? `：${esc(d.cooking)}` : ''}</button>`}
        <button type="button" class="tag tag-other${isOther ? ' is-on' : ''}" data-tab="other">其他</button>
      </div>
      <div class="tc-body${isOther ? ' has-side' : ''}">
        ${isOther ? `<div class="tc-side">${EXTRAS.map(e => `<button type="button" class="side-tag${tab === 'extra:' + e.key ? ' is-on' : ''}" data-tab="extra:${e.key}">${e.label}${extraText(d.extras[e.key]) ? '<i></i>' : ''}</button>`).join('')}</div>` : ''}
        <div class="tc-panel">${panelHtml(d)}</div>
      </div>`;
    card.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => {
      tab = b.dataset.tab === tab ? null : b.dataset.tab;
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
      renderAll();
    }));
    card.querySelectorAll('[data-step]').forEach(b => b.addEventListener('click', () => step(d, Number(b.dataset.step))));
    card.querySelectorAll('[data-unit]').forEach(b => b.addEventListener('click', () => setUnit(d, b.dataset.unit)));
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
    if (tab === 'cooking'){
      return `<p class="tc-label">烹調方式</p><div class="units">${COOKING.map(c => `<button type="button" class="unit-btn${d.cooking === c ? ' is-on' : ''}" data-cook="${c}">${c}</button>`).join('')}</div>`;
    }
    if (tab === 'other') return '<p class="tc-hint">點左邊的「油、鹽、糖」修改。</p>';
    const t = target(d);
    if (!t) return '<p class="tc-hint">點上面的標籤修改：食材、烹調或其他。</p>';
    const unitFallback = t.unit || null;
    return `<p class="tc-label">${esc(t.label)}${t.level ? `<span class="level">${esc(t.level)}</span>` : ''}</p>
      <div class="stepper">
        <button type="button" class="step-btn" data-step="-1" aria-label="減少"${t.value == null || t.value <= t.min + 1e-6 ? ' disabled' : ''}>−</button>
        <span class="amount">${t.value == null ? '未填' : esc(fmtNum(t.value))}</span>
        <button type="button" class="step-btn" data-step="1" aria-label="增加"${t.value != null && t.value >= MAX_AMOUNT ? ' disabled' : ''}>＋</button>
      </div>
      <div class="units">${t.units.map(u => `<button type="button" class="unit-btn${unitFallback === u ? ' is-on' : ''}" data-unit="${u}">${u}</button>`).join('')}</div>`;
  }
  function step(d, dir){
    const t = target(d);
    if (!t) return;
    const before = targetText(d, t);
    let v = t.value == null ? (dir > 0 ? STEP : null) : Math.round((t.value + dir * STEP) / STEP) * STEP;
    if (v == null) return;
    v = Math.min(MAX_AMOUNT, Math.max(t.min, v));
    t.set(v, t.unit || t.units[0]);
    const after = targetText(d, target(d));
    if (addCorrection(d, t.field, before, after, 'tap', { stepper: true }) && t.field === 'amount') updateNutrition(d);
    renderAll();
  }
  function setUnit(d, u){
    const t = target(d);
    if (!t) return;
    const before = targetText(d, t);
    t.set(t.value == null ? 1 : t.value, u);
    const after = targetText(d, target(d));
    if (addCorrection(d, t.field, before, after, 'tap', { unitOnly: true }) && t.field === 'amount') updateNutrition(d);
    renderAll();
  }
  function targetText(d, t){
    if (t.field === 'amount') return amountText(d);
    if (t.field.startsWith('ingredient:')){ const g = d.ingredients.find(x => `ingredient:${x.name}` === t.field); return g && g.amount != null ? fmtAmount(g.amount, g.unit) : ''; }
    return d.extras[t.field] && d.extras[t.field].amount != null ? fmtAmount(d.extras[t.field].amount, d.extras[t.field].unit) : '';
  }

  /* 改菜名：清單選擇 (never free text in Aid 1) */
  let nameDish = null;
  function openNameSheet(d){
    nameDish = d;
    logEvent('rename_opened', { no: d.no });
    const list = (config.nameChoices && (config.nameChoices[d.foodType] || config.nameChoices.other)) || [];
    const choices = [...new Set([d.name, ...list])];
    $('mNameTitle').textContent = `${circled(d.no)} 改菜名`;
    $('mNameChoices').innerHTML = choices.map(n => `<button type="button" class="unit-btn${n === d.name ? ' is-on' : ''}">${esc(n)}</button>`).join('');
    $('mNameChoices').querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
      const before = d.name;
      d.name = b.textContent;
      $('mNameSheet').hidden = true;
      if (addCorrection(d, 'name', before, d.name, 'tap')) updateNutrition(d);
      nameDish = null;
      renderAll();
    }));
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
      b.addEventListener('click', () => { if (!busy) send(s, 'suggestion'); });
      row.appendChild(b);
    });
    row.hidden = !row.children.length;
  }
  function setBusy(){
    ['mSendBtn', 'mMicBtn'].forEach(id => { $(id).disabled = busy; });
    input.disabled = busy;
    $('mSuggest').querySelectorAll('button').forEach(b => { b.disabled = busy; });
  }

  function chatPayloadDish(d){
    return {
      no: d.no, name: d.name, category: d.category, foodType: d.foodType, onPhoto: d.onPhoto,
      fields: { size: 'M', cookingMethod: d.cooking ? (COOKING_TO_API[d.cooking] || d.cooking) : null, sugar: null, salt: null, seasonings: null,
        portionGrams: d.unit === '克' ? Math.round(d.amount) : null },
      fieldSource: { size: 'user', cookingMethod: 'default', sugar: 'default', salt: 'default', seasonings: 'default' },
      notes: d.notes.concat(d.ingredients.length ? [`食材:${d.ingredients.map(i => i.name).join('、')}`] : []),
      count: null, aiCount: null, countUnit: null, countable: false, countConfirmed: false, countAsked: true
    };
  }

  async function send(textArg, viaArg){
    if (busy || !(aid === 2 || aid === 3)) return;
    const raw = (textArg != null ? textArg : input.value).trim();
    if (!raw) return;
    const via = viaArg || (voiceRaw != null ? 'voice' : 'typed');
    const heard = via === 'voice' ? voiceRaw : null;
    let text = raw;
    try { if (VM){ text = VM.fixHomophones(text).text; text = VM.fixFoodWords(text).text; } } catch (e){ /* keep */ }
    if (textArg == null) input.value = '';
    input.style.height = 'auto';
    voiceRaw = null;
    const userMsg = { role: 'user', aid, text, ...(raw !== text ? { textRaw: raw } : {}), ...(heard ? { voiceTranscript: heard } : {}), via, at: nowIso() };
    meal.messages.push(userMsg);
    addMessage('user', text, { tag: AIDS[aid] });
    logEvent('message_submitted', { via, length: text.length });
    renderSuggestions([]);

    busy = true; setBusy();
    const wait = addMessage('ai', '', { waiting: true });
    const t0 = performance.now();
    const sentAid = aid;
    try {
      const history = meal.messages.filter(m => m.aid === sentAid).slice(-13, -1).map(m => ({ role: m.role === 'ai' ? 'assistant' : 'user', content: m.text }));
      const res = await fetch(`${BACKEND_URL}/api/chat`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ group: 'C', dishes: dishes.map(chatPayloadDish), selected: null, history, message: text })
      });
      const data = await res.json();
      if (!res.ok || typeof data.reply !== 'string') throw new Error(data.error || 'chat failed');
      wait.remove();
      const prevAid = aid; aid = sentAid;   // corrections carry the Aid the message was sent with
      let changes;
      try { changes = applyChat(data, text, via); } finally { aid = prevAid; }
      // Aid 2 never asks back: it only says what was filled in
      const reply = sentAid === 2
        ? (changes.length ? `已填入：${changes.map(c => c.summary).join('；')}` : '沒有聽懂要改哪裡，請再說一次（例如：白飯只吃半碗）。')
        : data.reply;
      meal.messages.push({ role: 'ai', aid: sentAid, text: reply, at: nowIso(), latencyMs: Math.round(performance.now() - t0),
        isClarification: sentAid === 3 && !!data.isClarification, offTopic: !!data.offTopic, changes: changes.map(c => c.correctionSeq) });
      addMessage('ai', reply);
      meal.suggestions = Array.isArray(data.suggestions) ? data.suggestions.slice(0, 3) : [];
      if (aid === sentAid) renderSuggestions(meal.suggestions);
      logEvent('ai_response', { changes: changes.length, aid: sentAid });
    } catch (err){
      wait.remove();
      addMessage('ai', '連線有點慢，請再送一次。');
      if (textArg == null) input.value = raw;
      meal.messages.pop();
      logEvent('chat_failed');
    }
    busy = false; setBusy();
  }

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

  /** Applies only what the AI read from the user's words; every change = one correction row. */
  function applyChat(data, text, via){
    const out = [];
    const byNo = no => dishes.find(d => d.no === no);
    const touched = new Set();
    const note = (c, d, summary) => { if (c){ out.push({ correctionSeq: c.seq, summary }); touched.add(d); } };
    for (const r of data.renameDishes || []){
      const d = byNo(r.no); if (!d) continue;
      const before = d.name;
      d.name = String(r.name).slice(0, 40);
      note(addCorrection(d, 'name', before, d.name, via), d, `${circled(d.no)} 菜名改成 ${d.name}`);
    }
    const updated = (data.updates || []).map(u => u.no);
    const oneDish = new Set(updated).size === 1 ? updated[0] : null;
    for (const u of data.updates || []){
      const d = byNo(u.no); if (!d) continue;
      const f = u.fields || {};
      if (u.count != null || f.portionGrams){
        const before = amountText(d);
        if (u.count != null){ d.amount = u.count; if (!COUNT_UNITS.includes(d.unit)) d.unit = u.countUnit || '個'; }
        else { d.amount = f.portionGrams; d.unit = '克'; }
        note(addCorrection(d, 'amount', before, amountText(d), via), d, `${circled(d.no)} 份量 ${amountText(d)}`);
      }
      if (f.cookingMethod && d.category !== 'beverage'){
        const before = d.cooking || '';
        d.cooking = COOKING_FROM_API[f.cookingMethod] || f.cookingMethod;
        note(addCorrection(d, 'cooking', before, d.cooking, via), d, `${circled(d.no)} 烹調 ${d.cooking}`);
      }
      touched.add(d);
    }
    // amounts / leftovers / taste words from the user's own text, for the one dish the message is about
    const focus = byNo(oneDish) || dishes.find(d => text.includes(d.name) || d.ingredients.some(i => i.name.length >= 2 && text.includes(i.name) && d.ingredients.length === 1));
    if (focus){
      const left = leftoverIn(text);
      const frac = left ? null : fractionIn(text);
      if (left){
        const before = leftoverLabel(focus.leftover);
        focus.leftover = left;
        note(addCorrection(focus, 'leftover', before, leftoverLabel(left), via), focus, `${circled(focus.no)} ${leftoverLabel(left)}`);
      } else if (frac){
        const before = amountText(focus);
        if (frac.unit){ focus.amount = frac.value; focus.unit = unitsFor(focus).includes(frac.unit) ? frac.unit : focus.unit; }
        else focus.amount = Math.max(MIN_AMOUNT, Math.round(focus.amount * frac.value / STEP) * STEP);
        note(addCorrection(focus, 'amount', before, amountText(focus), via), focus, `${circled(focus.no)} 份量 ${amountText(focus)}`);
      }
      const levels = tasteLevels(text);
      Object.entries(levels).forEach(([k, level]) => {
        const e = focus.extras[k];
        const before = extraText(e);
        e.level = level;
        note(addCorrection(focus, k, before, extraText(e), via), focus, `${circled(focus.no)} ${level}`);
      });
    }
    // hidden food: inside a dish (饅頭裡包香腸) → that dish's ingredient; elsewhere → a new dish
    for (const nd of data.newDishes || []){
      const name = String(nd.name || '').slice(0, 40);
      if (!name) continue;
      const host = dishes.find(d => new RegExp(`${escRe(d.name)}(裡面?|裡頭|內|中間)?(包|夾|有包|有夾)`).test(text) && text.includes(name));
      if (host && host.ingredients.length < MAX_INGREDIENTS_AI){
        const before = host.ingredients.map(i => i.name).join('、');
        host.ingredients.push({ name, amount: null, unit: null, origin: 'user' });
        note(addCorrection(host, 'ingredient-add', before, host.ingredients.map(i => i.name).join('、'), via, { hidden: true }), host, `${circled(host.no)} 加上食材 ${name}`);
        continue;
      }
      const no = dishes.reduce((m, d) => Math.max(m, d.no), 0) + 1;
      const category = nd.category === 'beverage' ? 'beverage' : 'food';
      const foodType = FD.guessFoodType(name, category);
      const f = nd.fields || {};
      const d = { no, name, category, foodType, onPhoto: false, origin: 'user', x: null, y: null,
        amount: nd.count || 1, unit: nd.count ? (nd.countUnit || '個') : unitsFor({ foodType })[0],
        cooking: category === 'beverage' ? null : (COOKING_FROM_API[f.cookingMethod] || f.cookingMethod || null),
        ingredients: [{ name, amount: null, unit: null, origin: 'user' }], leftover: null,
        extras: { oil: blankExtra(), salt: blankExtra(), sugar: blankExtra() }, notes: [], nut: null, draft: null };
      const countMatch = text.match(/([一二兩三四五六七八九十\d]+)\s*(顆|個|片|隻|條|塊)/);
      if (!nd.count && countMatch && text.indexOf(countMatch[0]) > text.indexOf(name) - 4){
        const n = /\d/.test(countMatch[1]) ? Number(countMatch[1]) : ({ 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 }[countMatch[1]] || null);
        if (n){ d.amount = n; d.unit = countMatch[2] === '塊' ? '個' : countMatch[2]; }
      }
      dishes.push(d);
      note(addCorrection(d, 'dish-add', '', `${d.name} ${amountText(d)}`, via, { hidden: true }), d, `新增 ${d.name} ${amountText(d)}`);
    }
    touched.forEach(d => updateNutrition(d));
    renderAll();
    return out;
  }
  const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  /* voice: Web Speech → the box (the raw transcript is kept) */
  let rec = null;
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
    rec.onend = () => { rec = null; $('mMicBtn').classList.remove('is-on'); };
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
    if (busy) return;
    busy = true;
    $('mOverviewNextBtn').disabled = true;
    stopDwell();
    meal.times.doneAt = nowIso();
    logEvent('meal_done');
    await waitNutrition();
    const record = buildRecord();
    upload(record);
    busy = false;
    $('mOverviewNextBtn').disabled = false;
    session.next += 1;
    saveProgress();
    if (session.next >= config.meals.length) finishSession();
    else startMeal();
  }
  function finishSession(){
    meal = null;
    show('end');
  }

  function dishRecord(d){
    return {
      no: d.no, name: d.name, category: d.category, foodType: d.foodType, onPhoto: d.onPhoto, origin: d.origin,
      amount: d.amount, unit: d.unit, amountText: amountText(d), cooking: d.cooking,
      ingredients: d.ingredients.map(i => ({ name: i.name, amount: i.amount, unit: i.unit, origin: i.origin })),
      leftover: d.leftover, leftoverText: leftoverLabel(d.leftover) || null,
      oil: { ...d.extras.oil, text: extraText(d.extras.oil) }, salt: { ...d.extras.salt, text: extraText(d.extras.salt) },
      sugar: { ...d.extras.sugar, text: extraText(d.extras.sugar) },
      notes: d.notes, draft: d.draft,
      aidsUsed: (d.aidsUsed || []).slice().sort(), firstEditAt: d.firstEditAt || null, lastEditAt: d.lastEditAt || null,
      dwellSec: meal.dwell[d.no] || 0,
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
      correctionCount: meal.corrections.length,
      aidSwitches: meal.aidSwitches,
      aidSwitchCount: meal.aidSwitches.filter(s => s.from != null).length,
      aidsUsed: [...new Set(meal.corrections.map(c => c.aid).filter(Boolean))].sort(),
      chat: { messages: meal.messages,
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
          if (res.ok || res.status === 400) writeQueue(readQueue().filter(x => x.id !== r.id));
        } catch (e){ /* retry later */ }
      }
    } finally { flushing = false; }
    setSync(readQueue().length ? '有資料等待上傳，請保持網路連線' : '資料已上傳');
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
