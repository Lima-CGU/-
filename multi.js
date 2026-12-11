/**
 * PICTAMEAL 多模態版（單一組）— multi.html only.
 * Completely separate from the three-group study (index.html / script.js):
 * its own screens, state, record shape, upload endpoint (/api/multi/records →
 * Firestore `multi_meals`) and localStorage keys (pictameal:multi:*).
 * It reuses the backend's /api/detect, /api/chat (Group B mode) and
 * /api/nutrition, and the shared field-defaults.js / voice-match.js.
 *
 * Field sources: ai_inferred (推測) / user_confirmed (✓ 確認) / user_edited (已修改).
 * A value the user set equal to the AI's original is "confirmed", any other
 * value the user set is "edited"; everything the AI or a preset filled in is
 * "inferred". 【多模態版暫定，待老師確認】
 */
(function (){
  'use strict';
  const BACKEND_URL = 'https://xianghu-backend.onrender.com';
  const FD = window.PictaFieldDefaults;
  const VM = window.PictaVoiceMatch;
  const $ = id => document.getElementById(id);

  /* ---------- settings 【多模態版暫定，待老師確認】 ---------- */
  const UNITS = ['份', '個', '克', '盤'];
  const STEP = 0.5;                       // −／＋ step
  const MIN_AMOUNT = 0.5;
  const GRAMS_MIN = 1, GRAMS_MAX = 2000;
  const SIZE_TO_AMOUNT = { XS: 0.5, S: 0.75, M: 1, L: 1.5, XL: 2 }; // the chat's size → 份
  const MAX_FOLLOWUPS = 2;
  const FOLLOWUP_OPTIONS = [
    { key: 'all', label: '全部', factor: 1 },
    { key: 'half', label: '大約一半', factor: 0.5 },
    { key: 'lt-half', label: '少於一半', factor: 1 / 3 }
  ];
  const FOLLOWUP_TEXT = [
    (no, name) => `最後確認一件事（熱量影響最大）：${circled(no)} ${name} 大約吃了多少？`,
    (no, name) => `再確認一件事（熱量第二高）：${circled(no)} ${name} 大約吃了多少？`
  ];
  const FIRST_MESSAGE = n => `我看到 ${n} 樣食物。點數字可以改數量；名稱、份量、口味或沒拍到的，直接說或打字告訴我。`;
  const FRACTION_WORDS = [
    ['三分之一', 1 / 3], ['三分之二', 2 / 3], ['四分之一', 0.25], ['四分之三', 0.75], ['一半', 0.5], ['半', 0.5]
  ];
  const UNIT_WORDS = { 碗: '份', 份: '份', 盤: '盤', 個: '個', 顆: '個', 塊: '個', 片: '個', 隻: '個' };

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
  const APP_VERSION = 'multi-v1';

  /* ---------- state ---------- */
  let config = null;
  let picked = null;            // config photo
  let photoDataUrl = '';
  let dishes = [];
  let meal = null;              // the running meal (times, corrections, chat, …)
  let busy = false;
  let voiceRaw = null;          // last transcript put into the box (null = typed)
  let currentTranscript = null; // the transcript of the message being applied
  let contextNo = null;
  let followQueue = [];
  let followActive = null;
  let following = false;        // 完成 pressed: follow-ups running until the save
  let savedRecord = null;
  const nutritionCache = new Map();

  const nowIso = () => new Date().toISOString();
  const sec = (a, b) => (a && b ? Math.round((Date.parse(b) - Date.parse(a)) / 100) / 10 : null);
  function circled(n){ return n >= 1 && n <= 20 ? String.fromCharCode(0x245F + n) : `(${n})`; }

  function newMeal(){
    return {
      id: 'mm-' + (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)),
      times: { startedAt: nowIso(), cardReopens: [] },
      corrections: [], followups: [], messages: [], events: []
    };
  }
  function logEvent(event, detail){
    if (!meal) return;
    meal.events.push({ event, at: nowIso(), t: sec(meal.times.startedAt, nowIso()), ...(detail ? { detail } : {}) });
  }

  /* ---------- screens ---------- */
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

  /* ---------- config: the demo set, or ?photoset=private (local only) ---------- */
  async function loadConfig(){
    // ?photoset=private → the RA's own Study 1 set (multi-private/, never in the repo)
    let usePrivate = false;
    try { usePrivate = new URLSearchParams(location.search).get('photoset') === 'private'; } catch (e){ /* */ }
    for (const url of usePrivate ? ['multi-private/multi-config.json', 'multi/multi-config.json'] : ['multi/multi-config.json']){
      try {
        const res = await fetch(url, { cache: 'no-cache' });
        if (!res.ok) continue;
        const c = await res.json();
        if (c && Array.isArray(c.photos) && c.photos.length){
          const base = url.slice(0, url.lastIndexOf('/') + 1);
          // a private config's images are relative to its own folder
          c.photos.forEach(p => { if (url.startsWith('multi-private/') && !/^(https?:|\/|multi-private\/)/.test(p.image)) p.image = base + p.image; });
          return c;
        }
      } catch (e){ /* try the next */ }
    }
    return { demo: true, photos: [] };
  }

  /* ---------- A → B ---------- */
  $('mStartBtn').addEventListener('click', () => {
    meal = newMeal();
    logEvent('start');
    renderGrid();
    show('pick');
  });

  function renderGrid(){
    $('mDemoTag').hidden = !config.demo;
    const grid = $('mGrid');
    grid.innerHTML = '';
    picked = null;
    $('mUsePhotoBtn').disabled = true;
    config.photos.forEach((p, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'grid-item';
      b.innerHTML = `<img alt=""><span>${i + 1}</span>`;
      b.querySelector('img').src = p.image;
      b.setAttribute('aria-label', p.title || `照片 ${i + 1}`);
      b.addEventListener('click', () => {
        picked = p;
        grid.querySelectorAll('.grid-item').forEach(x => x.classList.toggle('is-picked', x === b));
        $('mUsePhotoBtn').disabled = false;
        logEvent('photo_tapped', { photoId: p.id });
      });
      grid.appendChild(b);
    });
  }

  function cardHtml(p){
    const items = (p.card || []).map(t => `<li>${esc(t)}</li>`).join('');
    return `<h3>情境卡・${esc(p.title || '')}${config.demo ? ' <span class="demo-tag">示範</span>' : ''}</h3>
      <p class="card-lead">照片看不到的資訊：</p><ul>${items}</ul>`;
  }

  $('mUsePhotoBtn').addEventListener('click', () => {
    if (!picked) return;
    meal.photo = { id: picked.id, title: picked.title || '', image: picked.image, demo: !!config.demo };
    meal.times.photoPickedAt = nowIso();
    logEvent('photo_picked', { photoId: picked.id });
    $('mCardPhoto').src = picked.image;
    $('mScenarioCard').innerHTML = cardHtml(picked);
    meal.times.cardShownAt = nowIso();
    show('card');
  });
  $('mCardBackBtn').addEventListener('click', () => { logEvent('back', { from: 'card' }); show('pick'); });

  /* ---------- C → D: detection ---------- */
  $('mConfirmBtn').addEventListener('click', async () => {
    meal.times.cardConfirmedAt = nowIso();
    meal.times.cardViewSec = sec(meal.times.cardShownAt, meal.times.cardConfirmedAt);
    logEvent('card_confirmed');
    dishes = []; contextNo = null; followQueue = []; followActive = null;
    $('mChatLog').innerHTML = '';
    $('mPhotoImg').src = picked.image;
    renderDraft();
    show('draft');
    const wait = addMessage('ai', '', { waiting: true });
    try {
      photoDataUrl = await toJpeg(picked.image);
      meal.times.aiRequestAt = nowIso();
      const res = await fetch(`${BACKEND_URL}/api/detect`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: photoDataUrl })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'detect failed');
      dishes = (data.dishes || []).map((d, i) => draftDish(d, i + 1));
      meal.aiDraft = dishes.map(d => ({ no: d.no, name: d.name, confidence: d.confidence, amount: d.amount, unit: d.unit, cooking: d.cooking, foodType: d.foodType }));
      meal.times.draftAt = nowIso();
      wait.remove();
      addMessage('ai', FIRST_MESSAGE(dishes.length));
      logEvent('draft_displayed', { dishes: dishes.length });
    } catch (err){
      meal.times.draftAt = nowIso();
      meal.aiDraftFailed = true;
      wait.remove();
      addMessage('ai', '自動辨識暫時失敗，可以直接說或打字告訴我吃了什麼、吃了多少。');
      logEvent('draft_failed', { reason: String(err && err.message || err).slice(0, 80) });
    }
    $('mDoneBtn').disabled = false;
    renderDraft();
    dishes.forEach(updateNutrition);
  });

  function toJpeg(src){
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 1024 / Math.max(img.naturalWidth || 800, img.naturalHeight || 600));
        const c = document.createElement('canvas');
        c.width = Math.round((img.naturalWidth || 800) * scale);
        c.height = Math.round((img.naturalHeight || 600) * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.8));
      };
      img.onerror = () => reject(new Error('image load failed'));
      img.src = src;
    });
  }

  /* ---------- a dish ---------- */
  function presetFor(name, foodType, category){
    const d = FD.defaultsFor(name, foodType, category);
    return {
      cookingMethod: d.cookingMethod || null,
      sugar: d.sugar || null,
      salt: d.salt || null,
      seasonings: FD.seasoningsApply(foodType, category) ? FD.SEASONING_DEFAULT.slice() : null
    };
  }
  function defaultUnit(d){
    if (d.count) return '個';
    return d.foodType === 'vegetable' || d.foodType === 'protein' ? '盤' : '份'; // 【待老師確認】
  }
  function draftDish(raw, no){
    const category = raw.category === 'beverage' ? 'beverage' : 'food';
    const foodType = FD.normalizeFoodType(raw.foodType, category);
    const f = presetFor(raw.name, foodType, category);
    const d = {
      no, name: raw.name, category, foodType, onPhoto: true, origin: 'ai',
      confidence: raw.confidence, box: { x: raw.x, y: raw.y, w: raw.w, h: raw.h },
      aiCount: raw.count || null, countUnit: raw.countUnit || null,
      amount: raw.count || 1, unit: null,
      cookingMethod: f.cookingMethod, sugar: f.sugar, salt: f.salt, seasonings: f.seasonings, tasteText: null,
      notes: [],
      src: { name: 'ai_inferred', amount: 'ai_inferred', cooking: 'ai_inferred', taste: 'ai_inferred' },
      nut: null
    };
    d.unit = defaultUnit({ count: raw.count, foodType });
    d.ai = { name: d.name, amount: d.amount, unit: d.unit, cooking: d.cookingMethod, taste: tasteText(d) };
    return d;
  }
  function hasCooking(d){ return FD.applicableFields(d.foodType, d.category).includes('cookingMethod'); }
  function hasTaste(d){ return d.foodType !== 'fruit'; }
  function tasteText(d){
    if (d.tasteText) return d.tasteText;
    if (d.category === 'beverage' || d.foodType === 'beverage') return d.sugar || '無糖';
    const parts = [];
    const seas = (d.seasonings || []).filter(s => s !== FD.SEASONING_NONE);
    parts.push(...seas);
    if (d.saltSaid && d.salt) parts.push(d.salt === '無鹽' ? '無鹽' : `鹽 ${d.salt}`);
    if (d.sugarSaid && d.sugar && d.sugar !== '無糖') parts.push(d.sugar);
    return parts.length ? parts.join('、') : (d.seasonings ? FD.SEASONING_NONE : '');
  }
  function fmtAmount(a, unit){
    if (unit === '克') return `${Math.round(a)} 克`;
    const whole = Math.floor(a + 1e-6);
    const rem = a - whole;
    const fr = [[0, ''], [0.25, '¼'], [1 / 3, '⅓'], [0.5, '½'], [2 / 3, '⅔'], [0.75, '¾']]
      .find(([v]) => Math.abs(rem - v) < 0.02);
    const txt = fr ? `${whole || ''}${fr[1]}` || '0' : String(Math.round(a * 10) / 10);
    return `${txt} ${unit}`;
  }
  const amountText = d => fmtAmount(d.amount, d.unit);
  const fieldValue = (d, field) => field === 'name' ? d.name : field === 'amount' ? amountText(d)
    : field === 'cooking' ? (d.cookingMethod || '') : field === 'taste' ? tasteText(d) : '';
  const aiValue = (d, field) => !d.ai ? null : field === 'amount' ? fmtAmount(d.ai.amount, d.ai.unit) : d.ai[field];

  /** Record one change (or a confirmation) and set the field's source. */
  function noteChange(d, field, before, method, phase, extra){
    const after = fieldValue(d, field);
    const confirm = before === after;
    if (['name', 'amount', 'cooking', 'taste'].includes(field)){
      d.src[field] = d.origin === 'ai' && after !== aiValue(d, field) ? 'user_edited' : 'user_confirmed';
    }
    meal.corrections.push({
      at: nowIso(), t: sec(meal.times.startedAt, nowIso()), phase,
      dishNo: d.no, dishName: d.name, field, from: before, to: after, method,
      kind: confirm ? 'confirm' : 'edit', source: d.src[field] || null,
      ...(method === 'voice' && currentTranscript ? { voiceTranscript: currentTranscript } : {}), ...(extra || {})
    });
  }
  function logCorrection(d, field, from, to, method, phase, kind, extra){
    meal.corrections.push({ at: nowIso(), t: sec(meal.times.startedAt, nowIso()), phase,
      dishNo: d ? d.no : null, dishName: d ? d.name : null, field, from, to, method, kind,
      ...(method === 'voice' && currentTranscript ? { voiceTranscript: currentTranscript } : {}), ...(extra || {}) });
  }

  /* ---------- nutrition (per unit from the backend, × amount here) ---------- */
  function nutritionPayload(d, withCount){
    const body = { name: d.name, category: d.category, foodType: d.foodType, size: 'M',
      cookingMethod: d.cookingMethod || undefined, sugar: d.sugar || undefined, salt: d.salt || undefined };
    if (d.unit === '克') body.portionGrams = Math.round(d.amount);
    else if (d.unit === '個' || withCount) { body.count = 1; body.countUnit = d.countUnit || withCount || '個'; }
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
    const factor = d.unit === '克' ? 1 : d.amount;
    const n = v => (typeof v === 'number' && isFinite(v) ? Math.round(v * factor * 10) / 10 : null);
    d.nut = r.status === 'ok'
      ? { status: 'ok', kcal: Math.round(r.kcal * factor), proteinG: n(r.proteinG), fatG: n(r.fatG), carbohydrateG: n(r.carbohydrateG),
          perUnitKcal: r.kcal, matchedName: r.matchedName || null, source: r.source || null, match: r.match || null }
      : { status: r.status || 'failed' };
    renderAll();
    afterSavedEdit(); // a saved record gets the new numbers too
  }
  const kcalOf = d => (d.nut && d.nut.status === 'ok' ? d.nut.kcal : null);

  /* ---------- D rendering ---------- */
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function kcalHtml(d){
    if (!d.nut || d.nut.status === 'loading') return '<span class="kcal muted">計算中…</span>';
    if (d.nut.status === 'ok') return `<span class="kcal">${d.nut.kcal} kcal</span>`;
    return '<span class="kcal muted">無法估算</span>';
  }
  function renderDraft(){
    const ov = $('mOverlay');
    ov.innerHTML = '';
    dishes.filter(d => d.onPhoto && d.box).forEach(d => {
      const m = document.createElement('button');
      m.type = 'button';
      m.className = 'marker';
      m.style.left = `${d.box.x + d.box.w / 2}%`;
      m.style.top = `${d.box.y + d.box.h / 2}%`;
      m.innerHTML = `<span class="num">${d.no}</span><span class="label">${esc(d.name)}</span>`;
      m.addEventListener('click', () => openAmount(d, 'marker'));
      ov.appendChild(m);
    });
    const list = $('mDishList');
    list.innerHTML = '';
    dishes.forEach(d => {
      const li = document.createElement('li');
      li.innerHTML = `<button type="button" class="dish-row"><span class="num">${d.no}</span>
        <span class="name">${esc(d.name)}${d.onPhoto ? '' : ' <small>（補充）</small>'}</span>
        <span class="amount-tag">${esc(amountText(d))}</span>${kcalHtml(d)}</button>`;
      li.querySelector('button').addEventListener('click', () => openAmount(d, 'list'));
      list.appendChild(li);
    });
    renderTotal();
  }
  function renderTotal(){
    const known = dishes.map(kcalOf).filter(v => v != null);
    const loading = dishes.some(d => d.nut && d.nut.status === 'loading');
    $('mTotal').innerHTML = !dishes.length ? '' : loading && !known.length ? '整餐熱量 計算中…'
      : `整餐熱量 <b>${known.reduce((a, b) => a + b, 0)}</b> kcal <small>估算值</small>`;
  }
  function renderAll(){
    if (!$('mDraftBody').closest('.screen').hidden) renderDraft();
    if (savedRecord && !document.querySelector('[data-screen="saved"]').hidden) renderSaved();
  }

  /* ---------- chat log ---------- */
  function addMessage(role, text, opts = {}){
    const log = $('mChatLog');
    const el = document.createElement('div');
    el.className = `msg msg-${role}${opts.waiting ? ' is-waiting' : ''}`;
    el.innerHTML = opts.waiting ? '<span class="dots"><i></i><i></i><i></i></span> 正在整理' : esc(text);
    if (opts.options){
      const row = document.createElement('div');
      row.className = 'quick';
      opts.options.forEach(o => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'quick-btn';
        b.textContent = o.label;
        b.addEventListener('click', () => o.onClick(b));
        row.appendChild(b);
      });
      el.appendChild(row);
    }
    log.appendChild(el);
    requestAnimationFrame(() => { el.scrollIntoView({ block: 'end' }); });
    return el;
  }

  /* ---------- amount panel ---------- */
  let panel = null;
  function openAmount(d, from, phase){
    if (busy) return;
    panel = { d, phase: phase || phaseNow(), from, unit: d.unit, amount: d.unit === '克' ? 1 : d.amount,
      grams: d.unit === '克' ? Math.round(d.amount) : '' };
    $('mAmountTitle').textContent = `${circled(d.no)} ${d.name}`;
    $('mUnits').innerHTML = '';
    UNITS.forEach(u => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'unit-btn';
      b.textContent = u;
      b.dataset.unit = u;
      b.addEventListener('click', () => { panel.unit = u; logEvent('unit_tapped', { no: d.no, unit: u }); renderPanel(true); });
      $('mUnits').appendChild(b);
    });
    $('mAmountSheet').hidden = false;
    logEvent('amount_panel_opened', { no: d.no, from });
    renderPanel(false);
  }
  function renderPanel(focus){
    const gram = panel.unit === '克';
    $('mStepper').hidden = gram;
    $('mGramRow').hidden = !gram;
    $('mAmountValue').textContent = fmtAmount(panel.amount, panel.unit);
    $('mMinusBtn').disabled = panel.amount <= MIN_AMOUNT + 1e-6;
    $('mUnits').querySelectorAll('.unit-btn').forEach(b => b.classList.toggle('is-on', b.dataset.unit === panel.unit));
    $('mGramInput').value = panel.grams;
    if (gram && focus) setTimeout(() => $('mGramInput').focus(), 30);
  }
  $('mMinusBtn').addEventListener('click', () => {
    panel.amount = Math.max(MIN_AMOUNT, Math.ceil(panel.amount / STEP - 1e-6) * STEP - STEP);
    renderPanel(false);
  });
  $('mPlusBtn').addEventListener('click', () => {
    panel.amount = Math.floor(panel.amount / STEP + 1e-6) * STEP + STEP;
    renderPanel(false);
  });
  $('mGramInput').addEventListener('input', e => { panel.grams = e.target.value.replace(/[^0-9]/g, '').slice(0, 4); });
  $('mAmountCancel').addEventListener('click', () => { logEvent('amount_panel_cancelled', { no: panel.d.no }); closeAmount(); });
  $('mAmountSheet').addEventListener('click', e => { if (e.target === $('mAmountSheet')) { logEvent('amount_panel_cancelled', { no: panel.d.no }); closeAmount(); } });
  function closeAmount(){ $('mAmountSheet').hidden = true; panel = null; }
  $('mAmountOk').addEventListener('click', () => {
    const { d, phase } = panel;
    let amount = panel.amount;
    if (panel.unit === '克'){
      const g = Number(panel.grams);
      if (!Number.isInteger(g) || g < GRAMS_MIN || g > GRAMS_MAX){ toast(`請輸入 ${GRAMS_MIN}～${GRAMS_MAX} 克`); return; }
      amount = g;
    }
    const before = amountText(d);
    const unitBefore = d.unit;
    d.amount = amount;
    d.unit = panel.unit;
    if (unitBefore !== d.unit) logCorrection(d, 'unit', unitBefore, d.unit, 'button', phase, 'edit');
    noteChange(d, 'amount', before, 'button', phase);
    contextNo = d.no;
    closeAmount();
    updateNutrition(d);
    afterSavedEdit();
  });

  /* ---------- chat (same path for typed and spoken text) ---------- */
  const input = $('mChatInput');
  input.addEventListener('input', () => {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 110) + 'px';
  });
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing){ e.preventDefault(); send(); }
  });
  $('mSendBtn').addEventListener('click', () => send());

  function chatPayloadDish(d){
    const unconfirmed = d.src.amount === 'ai_inferred';
    const size = d.unit === '份' || d.unit === '盤'
      ? (Object.entries(SIZE_TO_AMOUNT).find(([, v]) => Math.abs(v - d.amount) < 0.01) || ['M'])[0] : 'M';
    const tasteDefault = d.src.taste === 'ai_inferred' ? 'default' : 'user';
    return {
      no: d.no, name: d.name, category: d.category, foodType: d.foodType, onPhoto: d.onPhoto,
      fields: { size, cookingMethod: d.cookingMethod, sugar: d.sugar, salt: d.salt, seasonings: d.seasonings,
        portionGrams: d.unit === '克' ? Math.round(d.amount) : null },
      fieldSource: { size: unconfirmed ? 'default' : 'user', cookingMethod: d.src.cooking === 'ai_inferred' ? 'default' : 'user',
        sugar: tasteDefault, salt: tasteDefault, seasonings: tasteDefault },
      notes: d.notes,
      count: d.unit === '個' && !unconfirmed && Number.isInteger(d.amount) ? d.amount : null,
      aiCount: d.aiCount, countUnit: d.countUnit, countable: !!d.aiCount,
      countConfirmed: d.unit === '個' && !unconfirmed, countAsked: true
    };
  }

  async function send(textArg, methodArg){
    if (busy) return;
    const raw = (textArg != null ? textArg : input.value).trim();
    if (!raw) return;
    const method = methodArg || (voiceRaw != null ? 'voice' : 'typing');
    const heard = method === 'voice' ? voiceRaw : null;
    // the same fixes for typed and spoken text
    let text = raw;
    try { if (VM){ text = VM.fixHomophones(text).text; text = VM.fixFoodWords(text).text; } } catch (e){ /* keep */ }
    if (textArg == null) input.value = '';
    input.style.height = 'auto';
    voiceRaw = null;
    currentTranscript = heard;
    const userMsg = { role: 'user', text, textRaw: raw !== text ? raw : undefined, voiceTranscript: heard || undefined, method, at: nowIso(),
      ...(followActive ? { followupNo: followActive.idx + 1 } : {}) };
    meal.messages.push(userMsg);
    addMessage('user', text);
    logEvent('message_submitted', { method, length: text.length });

    // a follow-up question answered in words
    if (followActive){
      const opt = matchFollowupWords(text);
      if (opt){ answerFollowup(opt, method, text); currentTranscript = null; return; }
    }

    busy = true; setBusy();
    const wait = addMessage('ai', '', { waiting: true });
    const t0 = performance.now();
    try {
      const history = meal.messages.slice(-13, -1).map(m => ({ role: m.role === 'ai' ? 'assistant' : 'user', content: m.text }));
      const res = await fetch(`${BACKEND_URL}/api/chat`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ group: 'B', dishes: dishes.map(chatPayloadDish), selected: null,
          contextDish: contextNo, history, message: text })
      });
      const data = await res.json();
      if (!res.ok || typeof data.reply !== 'string') throw new Error(data.error || 'chat failed');
      wait.remove();
      const changed = applyChat(data, text, method);
      meal.messages.push({ role: 'ai', text: data.reply, at: nowIso(), latencyMs: Math.round(performance.now() - t0),
        isClarification: !!data.isClarification, offTopic: !!data.offTopic, changes: changed });
      addMessage('ai', data.reply);
      logEvent('ai_response', { changes: changed.length });
      if (followActive) answerFollowup(null, method, text);
    } catch (err){
      wait.remove();
      addMessage('ai', '連線有點慢，請再送一次。');
      if (textArg == null) input.value = raw;
      meal.messages.pop();
      logEvent('chat_failed');
    }
    busy = false; setBusy();
    currentTranscript = null;
  }
  function setBusy(){
    ['mSendBtn', 'mMicBtn', 'mDoneBtn'].forEach(id => { $(id).disabled = busy || (id === 'mDoneBtn' && (following || !meal.times.draftAt)); });
    input.disabled = busy;
  }

  // 半 counts only as an amount: before a unit word (半碗) or after 吃/喝/剩 (吃了一半);
  // never 半糖 / 半熟 / 半筋 … (those are taste / cooking words)
  function fractionIn(text){
    for (const [word, v] of FRACTION_WORDS){
      let i = text.indexOf(word);
      while (i >= 0){
        const after = text.slice(i + word.length, i + word.length + 1);
        const before = text.slice(Math.max(0, i - 2), i);
        const unit = UNIT_WORDS[after] || null;
        if (!/[糖熟筋生甜鹹辣]/.test(after) && (unit || /[吃喝剩了]/.test(before) || word.length > 2)) return { value: v, unit };
        i = text.indexOf(word, i + 1);
      }
    }
    return null;
  }

  /** Applies only what the AI read from the user's words (chat.js validates it). */
  function applyChat(data, text, method){
    const changed = [];
    const byNo = no => dishes.find(d => d.no === no);
    const touched = new Set();
    for (const r of data.renameDishes || []){
      const d = byNo(r.no); if (!d) continue;
      const before = d.name;
      d.name = r.name; d.category = r.category || d.category;
      noteChange(d, 'name', before, method, phaseNow());
      touched.add(d); changed.push({ no: d.no, field: 'name' });
    }
    // a fraction the user said (三分之一碗 / 吃了一半) goes to the one dish this message is about
    const frac = fractionIn(text);
    const updatedNos = (data.updates || []).map(u => u.no);
    const fracNo = frac ? (new Set(updatedNos).size === 1 ? updatedNos[0] : contextNo) : null;
    for (const u of data.updates || []){
      const d = byNo(u.no); if (!d) continue;
      const f = u.fields || {};
      const amountBefore = amountText(d), unitBefore = d.unit;
      let amountSet = false;
      if (u.count != null){ d.amount = u.count; d.unit = '個'; amountSet = true; }
      else if (f.portionGrams){ d.amount = f.portionGrams; d.unit = '克'; amountSet = true; }
      else if (f.size && !u.autoSize && u.no !== fracNo){ d.amount = SIZE_TO_AMOUNT[f.size] || 1; if (d.unit !== '盤') d.unit = '份'; amountSet = true; }
      if (amountSet){
        if (unitBefore !== d.unit) logCorrection(d, 'unit', unitBefore, d.unit, method, phaseNow(), 'edit');
        noteChange(d, 'amount', amountBefore, method, phaseNow());
        changed.push({ no: d.no, field: 'amount' });
      }
      if (f.cookingMethod){
        const before = fieldValue(d, 'cooking');
        d.cookingMethod = f.cookingMethod;
        noteChange(d, 'cooking', before, method, phaseNow());
        changed.push({ no: d.no, field: 'cooking' });
      }
      if (f.salt || f.sugar || f.seasonings){
        const before = tasteText(d);
        if (f.salt){ d.salt = f.salt; d.saltSaid = true; }
        if (f.sugar){ d.sugar = f.sugar; d.sugarSaid = true; }
        if (f.seasonings) d.seasonings = FD.cleanSeasonings(f.seasonings);
        d.tasteText = null;
        noteChange(d, 'taste', before, method, phaseNow());
        changed.push({ no: d.no, field: 'taste' });
      }
      touched.add(d);
    }
    if (frac && byNo(fracNo)){
      const d = byNo(fracNo);
      const before = amountText(d), unitBefore = d.unit;
      if (frac.unit){ d.amount = frac.value; d.unit = frac.unit; }
      else d.amount = Math.max(0.05, d.amount * frac.value);
      if (d.unit === '克') d.amount = Math.max(1, Math.round(d.amount));
      if (unitBefore !== d.unit) logCorrection(d, 'unit', unitBefore, d.unit, method, phaseNow(), 'edit');
      noteChange(d, 'amount', before, method, phaseNow(), { fromWords: true });
      touched.add(d); changed.push({ no: d.no, field: 'amount' });
    }
    for (const n of data.notes || []){
      const d = byNo(n.no); if (!d) continue;
      d.notes.push(n.note);
      logCorrection(d, 'note', '', n.note, method, phaseNow(), 'edit');
      touched.add(d); changed.push({ no: d.no, field: 'note' });
    }
    for (const nd of data.newDishes || []){
      const no = dishes.reduce((m, d) => Math.max(m, d.no), 0) + 1;
      const category = nd.category === 'beverage' ? 'beverage' : 'food';
      const foodType = FD.guessFoodType(nd.name, category);
      const f = presetFor(nd.name, foodType, category);
      const fields = nd.fields || {};
      const d = {
        no, name: nd.name, category, foodType, onPhoto: false, origin: 'chat', box: null, aiCount: null, countUnit: null,
        amount: 1, unit: foodType === 'vegetable' || foodType === 'protein' ? '盤' : '份',
        cookingMethod: fields.cookingMethod || f.cookingMethod, sugar: fields.sugar || f.sugar, salt: fields.salt || f.salt,
        seasonings: fields.seasonings ? FD.cleanSeasonings(fields.seasonings) : f.seasonings, tasteText: null,
        saltSaid: !!fields.salt, sugarSaid: !!fields.sugar,
        notes: nd.note ? [nd.note] : [],
        src: { name: 'user_confirmed', amount: 'ai_inferred', cooking: fields.cookingMethod ? 'user_confirmed' : 'ai_inferred',
          taste: fields.salt || fields.sugar || fields.seasonings ? 'user_confirmed' : 'ai_inferred' },
        nut: null, ai: null
      };
      if (nd.count){ d.amount = nd.count; d.unit = '個'; d.src.amount = 'user_confirmed'; }
      else if (fields.portionGrams){ d.amount = fields.portionGrams; d.unit = '克'; d.src.amount = 'user_confirmed'; }
      else if (fields.size && !nd.autoSize){ d.amount = SIZE_TO_AMOUNT[fields.size] || 1; d.src.amount = 'user_confirmed'; }
      dishes.push(d);
      logCorrection(d, 'add', '', `${d.name} ${amountText(d)}`, method, phaseNow(), 'add');
      touched.add(d); changed.push({ no: d.no, field: 'add' });
    }
    if (touched.size === 1) contextNo = [...touched][0].no;
    touched.forEach(d => updateNutrition(d));
    renderAll();
    afterSavedEdit();
    return changed;
  }
  const phaseNow = () => (followActive ? 'followup' : savedRecord ? 'saved' : 'draft');

  /* ---------- voice: Web Speech → the box (raw transcript kept) ---------- */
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
  // editing the box by hand after speaking: still the spoken message (transcript kept)

  /* ---------- 完成 → fixed-rule follow-ups (≤ 2) → save ---------- */
  $('mDoneBtn').addEventListener('click', async () => {
    if (busy || followActive || following) return;
    following = true;
    meal.times.finishPressedAt = meal.times.finishPressedAt || nowIso();
    logEvent('finish_pressed');
    busy = true; setBusy();
    await waitNutrition();
    busy = false; setBusy();
    // rank by calories (highest first); ask about rank 1 / rank 2 only when
    // the user has neither changed nor confirmed that dish's amount
    const ranked = dishes.filter(d => kcalOf(d) != null).sort((a, b) => kcalOf(b) - kcalOf(a) || a.no - b.no);
    followQueue = ranked.slice(0, MAX_FOLLOWUPS)
      .map((d, idx) => ({ d, idx }))
      .filter(q => q.d.src.amount === 'ai_inferred' && !meal.followups.some(f => f.dishNo === q.d.no));
    nextFollowup();
  });
  function waitNutrition(){
    return new Promise(resolve => {
      const t0 = Date.now();
      (function check(){
        if (!dishes.some(d => d.nut && d.nut.status === 'loading') || Date.now() - t0 > 15000) resolve();
        else setTimeout(check, 150);
      })();
    });
  }
  function nextFollowup(){
    const q = followQueue.shift();
    if (!q){ followActive = null; saveMeal(); following = false; return; }
    followActive = { ...q, askedAt: nowIso(), question: FOLLOWUP_TEXT[q.idx](q.d.no, q.d.name) };
    meal.followups.push({ no: meal.followups.length + 1, rank: q.idx + 1, dishNo: q.d.no, dishName: q.d.name,
      question: followActive.question, options: FOLLOWUP_OPTIONS.map(o => o.label), askedAt: followActive.askedAt,
      amountBefore: amountText(q.d), kcalBefore: kcalOf(q.d) });
    meal.messages.push({ role: 'ai', text: followActive.question, at: nowIso(), followupNo: meal.followups.length });
    followActive.el = addMessage('ai', followActive.question, {
      options: FOLLOWUP_OPTIONS.map(o => ({ label: o.label, onClick: () => answerFollowup(o, 'button', o.label) }))
    });
    $('mDoneBtn').disabled = true;
    logEvent('followup_asked', { no: meal.followups.length, dishNo: q.d.no });
  }
  function matchFollowupWords(text){
    if (/少於一半|不到一半|一點點|幾口|三分之一|四分之一/.test(text)) return FOLLOWUP_OPTIONS[2];
    if (fractionIn(text) && fractionIn(text).value === 0.5) return FOLLOWUP_OPTIONS[1];
    if (/全部|都吃完|吃完了|吃光|全吃/.test(text)) return FOLLOWUP_OPTIONS[0];
    return null;
  }
  /** opt null = answered in words that went to the AI (whatever it changed is already logged). */
  function answerFollowup(opt, method, text){
    const f = followActive;
    if (!f) return;
    const rec = meal.followups[meal.followups.length - 1];
    if (f.el) f.el.querySelectorAll('.quick-btn').forEach(b => { b.disabled = true; b.classList.toggle('is-on', opt && b.textContent === opt.label); });
    if (opt){
      if (method === 'button'){
        meal.messages.push({ role: 'user', text: opt.label, method, at: nowIso(), followupNo: rec.no });
        addMessage('user', opt.label);
      }
      const d = f.d;
      const before = amountText(d);
      if (opt.factor !== 1){
        d.amount = d.unit === '克' ? Math.max(1, Math.round(d.amount * opt.factor)) : d.amount * opt.factor;
      }
      noteChange(d, 'amount', before, method, 'followup', { followupNo: rec.no, answer: opt.key });
      updateNutrition(d);
    }
    Object.assign(rec, { answer: opt ? opt.key : 'text', answerText: text, method, answeredAt: nowIso(),
      answerSec: sec(rec.askedAt, nowIso()), amountAfter: amountText(f.d) });
    logEvent('followup_answered', { no: rec.no, answer: rec.answer, method });
    followActive = null;
    renderAll();
    setTimeout(nextFollowup, 350);
  }

  /* ---------- the record ---------- */
  function dishRecord(d){
    return {
      no: d.no, name: d.name, aiName: d.ai ? d.ai.name : null, confidence: d.confidence == null ? null : d.confidence,
      category: d.category, foodType: d.foodType, onPhoto: d.onPhoto, origin: d.origin, box: d.box,
      amount: Math.round(d.amount * 1000) / 1000, unit: d.unit, amountText: amountText(d),
      aiAmount: d.ai ? d.ai.amount : null, aiUnit: d.ai ? d.ai.unit : null, aiCount: d.aiCount,
      cooking: hasCooking(d) ? d.cookingMethod : null, taste: hasTaste(d) ? tasteText(d) : null,
      salt: d.salt, sugar: d.sugar, seasonings: d.seasonings, notes: d.notes,
      fieldSource: { name: d.src.name, amount: d.src.amount, cooking: hasCooking(d) ? d.src.cooking : 'na', taste: hasTaste(d) ? d.src.taste : 'na' },
      nutrition: d.nut && d.nut.status !== 'loading' ? d.nut : { status: 'failed' }
    };
  }
  function nutritionSummary(list){
    const sum = key => {
      const vals = list.map(d => d.nut && d.nut.status === 'ok' ? d.nut[key] : null);
      const have = vals.filter(v => typeof v === 'number');
      return { value: have.length ? Math.round(have.reduce((a, b) => a + b, 0) * 10) / 10 : null, missing: vals.length - have.length };
    };
    return { kcal: sum('kcal'), proteinG: sum('proteinG'), fatG: sum('fatG'), carbohydrateG: sum('carbohydrateG') };
  }
  function inferredCount(list){
    let n = 0;
    list.forEach(d => ['name', 'amount', 'cooking', 'taste'].forEach(k => {
      if ((k !== 'cooking' || hasCooking(d)) && (k !== 'taste' || hasTaste(d)) && d.src[k] === 'ai_inferred') n++;
    }));
    return n;
  }
  function buildRecord(){
    const t = meal.times;
    return {
      id: meal.id, study: 'multi', appVersion: APP_VERSION, pid: PID, mealId: MEAL_ID,
      userAgent: navigator.userAgent.slice(0, 300), demo: !!(meal.photo && meal.photo.demo),
      photo: meal.photo ? { id: meal.photo.id, title: meal.photo.title, demo: meal.photo.demo } : null,
      times: { ...t, totalSec: sec(t.startedAt, t.savedAt), correctionSec: sec(t.draftAt, t.savedAt),
        cardReopenCount: t.cardReopens.length, cardReopenSec: Math.round(t.cardReopens.reduce((a, r) => a + (r.sec || 0), 0) * 10) / 10 },
      aiDraft: meal.aiDraft || [], aiDraftFailed: !!meal.aiDraftFailed,
      dishes: dishes.map(dishRecord),
      corrections: meal.corrections,
      correctionCount: meal.corrections.filter(c => c.kind !== 'confirm').length,
      followups: meal.followups, followupCount: meal.followups.length,
      chat: { messages: meal.messages.map(m => Object.fromEntries(Object.entries(m).filter(([, v]) => v !== undefined))),
        userMessageCount: meal.messages.filter(m => m.role === 'user').length,
        voiceMessageCount: meal.messages.filter(m => m.role === 'user' && m.method === 'voice').length },
      inferredFieldCount: inferredCount(dishes),
      nutrition: nutritionSummary(dishes),
      events: meal.events.slice(-2000)
    };
  }
  function saveMeal(){
    meal.times.savedAt = nowIso();
    logEvent('saved');
    savedRecord = buildRecord();
    upload(savedRecord);
    renderSaved();
    show('saved');
  }
  function afterSavedEdit(){
    if (!savedRecord) return;
    clearTimeout(afterSavedEdit.timer);
    afterSavedEdit.timer = setTimeout(uploadEdited, 600);
  }
  function uploadEdited(){
    afterSavedEdit.timer = null;
    if (!savedRecord || !meal) return;
    const times = savedRecord.times;
    savedRecord = { ...buildRecord(), times: { ...times, lastEditedAt: nowIso() } };
    upload(savedRecord);
  }

  /* ---------- upload (own queue) ---------- */
  const QUEUE_KEY = 'pictameal:multi:queue';
  function readQueue(){ try { return JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]'); } catch (e){ return []; } }
  function writeQueue(q){ try { localStorage.setItem(QUEUE_KEY, JSON.stringify(q.slice(-20))); } catch (e){ /* full */ } }
  async function upload(record){
    const q = readQueue().filter(r => r.id !== record.id);
    q.push(record);
    writeQueue(q);
    setSync('等待上傳');
    await flush();
  }
  async function flush(){
    const q = readQueue();
    for (const r of q){
      try {
        const res = await fetch(`${BACKEND_URL}/api/multi/records`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ record: r })
        });
        if (res.ok || res.status === 400){
          writeQueue(readQueue().filter(x => !(x.id === r.id && x.times && r.times && x.times.lastEditedAt === r.times.lastEditedAt)));
          if (savedRecord && r.id === savedRecord.id) setSync(res.ok ? '已同步雲端' : '上傳失敗');
        }
      } catch (e){ /* retry later */ }
    }
  }
  function setSync(t){ $('mSync').textContent = t; }
  window.addEventListener('online', flush);
  setInterval(flush, 60000);

  /* ---------- H: saved record ---------- */
  function srcBadge(src){
    if (src === 'user_edited') return '<span class="src src-edit">已修改</span>';
    if (src === 'user_confirmed') return '<span class="src src-ok">✓ 確認</span>';
    return '<span class="src src-ai">推測</span>';
  }
  function fieldRow(d, field, label, value){
    const ai = d.src[field] === 'ai_inferred';
    return `<button type="button" class="field-row${ai ? ' is-ai' : ''}" data-no="${d.no}" data-field="${field}">
      <span class="f-label">${label}</span><span class="f-value">${esc(value)}</span>${srcBadge(d.src[field])}</button>`;
  }
  function renderSaved(){
    const s = nutritionSummary(dishes);
    $('mSavedTotal').innerHTML = `<span>總熱量</span><b>${s.kcal.value == null ? '—' : Math.round(s.kcal.value)}</b><span>kcal</span>
      <span class="infer-count">推測 ${inferredCount(dishes)} 項</span>`;
    $('mSavedList').innerHTML = dishes.map(d => `
      <article class="saved-dish">
        <div class="saved-head">${fieldRow(d, 'name', `<span class="num">${d.no}</span>`, d.name)}${kcalHtml(d)}</div>
        ${fieldRow(d, 'amount', '份量', amountText(d))}
        ${hasCooking(d) ? fieldRow(d, 'cooking', '做法', d.cookingMethod || '—') : ''}
        ${hasTaste(d) ? fieldRow(d, 'taste', '口味', tasteText(d) || '—') : ''}
        ${d.notes.length ? `<p class="notes">備註：${esc(d.notes.join('；'))}</p>` : ''}
      </article>`).join('');
    $('mSavedList').querySelectorAll('.field-row').forEach(b => b.addEventListener('click', () => {
      const d = dishes.find(x => x.no === Number(b.dataset.no));
      if (d) openEdit(d, b.dataset.field);
    }));
  }

  let edit = null;
  function openEdit(d, field){
    logEvent('saved_field_tapped', { no: d.no, field });
    if (field === 'amount'){ openAmount(d, 'saved', 'saved'); return; }
    edit = { d, field, value: fieldValue(d, field) };
    $('mEditTitle').textContent = `${circled(d.no)} ${d.name}・${{ name: '名稱', cooking: '做法', taste: '口味' }[field]}`;
    const choices = field === 'cooking' ? (d.category === 'beverage' ? FD.OPTIONS.cookingMethodBeverage : FD.OPTIONS.cookingMethodFood)
      : field === 'taste' ? [FD.SEASONING_NONE, ...FD.SEASONING_OPTIONS, '偏鹹', '偏甜', '偏辣'] : [];
    $('mEditChoices').innerHTML = '';
    choices.forEach(c => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'unit-btn'; b.textContent = c;
      b.addEventListener('click', () => {
        if (field === 'cooking'){ edit.value = c; $('mEditInput').value = c; }
        else {
          let list = $('mEditInput').value.split(/[、,，]/).map(s => s.trim()).filter(Boolean).filter(s => s !== FD.SEASONING_NONE);
          list = c === FD.SEASONING_NONE ? [c] : list.includes(c) ? list.filter(s => s !== c) : list.concat(c);
          $('mEditInput').value = list.join('、');
        }
        syncChoices();
      });
      $('mEditChoices').appendChild(b);
    });
    $('mEditInput').hidden = field === 'cooking';
    $('mEditInput').value = edit.value;
    syncChoices();
    $('mEditSheet').hidden = false;
  }
  function syncChoices(){
    const cur = $('mEditInput').value.split(/[、,，]/).map(s => s.trim());
    $('mEditChoices').querySelectorAll('.unit-btn').forEach(b => b.classList.toggle('is-on', cur.includes(b.textContent)));
  }
  $('mEditCancel').addEventListener('click', () => { $('mEditSheet').hidden = true; edit = null; });
  $('mEditOk').addEventListener('click', () => {
    const { d, field } = edit;
    const v = $('mEditInput').value.trim().slice(0, 40);
    if (!v){ toast('請輸入內容'); return; }
    const before = fieldValue(d, field);
    if (field === 'name') d.name = v;
    if (field === 'cooking') d.cookingMethod = v;
    if (field === 'taste') d.tasteText = v;
    noteChange(d, field, before, field === 'cooking' ? 'button' : 'typing', 'saved');
    $('mEditSheet').hidden = true; edit = null;
    if (field !== 'taste') updateNutrition(d);
    renderSaved();
    afterSavedEdit();
  });

  /* ---------- summary ---------- */
  $('mSummaryBtn').addEventListener('click', () => { logEvent('summary_opened'); renderSummary(); show('summary'); });
  $('mSummaryBackBtn').addEventListener('click', () => { renderSaved(); show('saved'); });
  function renderSummary(){
    const s = nutritionSummary(dishes);
    const cell = (x, unit, digits) => x.value == null ? '—' : `${digits ? x.value.toFixed(1) : Math.round(x.value)} ${unit}`
      + (x.missing ? `<small>（${x.missing} 樣沒有資料）</small>` : '');
    const v = (d, k) => d.nut && d.nut.status === 'ok' && typeof d.nut[k] === 'number' ? (k === 'kcal' ? Math.round(d.nut[k]) : d.nut[k].toFixed(1)) : '—';
    $('mSummary').innerHTML = `
      <div class="sum-kcal"><span>總熱量</span><b>${s.kcal.value == null ? '—' : Math.round(s.kcal.value)}</b><span>kcal</span></div>
      <div class="sum-grid">
        <div><span>蛋白質</span><b>${cell(s.proteinG, 'g', true)}</b></div>
        <div><span>脂肪</span><b>${cell(s.fatG, 'g', true)}</b></div>
        <div><span>碳水化合物</span><b>${cell(s.carbohydrateG, 'g', true)}</b></div>
      </div>
      <table class="sum-table"><thead><tr><th>食物</th><th>熱量</th><th>蛋白質</th><th>脂肪</th><th>碳水</th></tr></thead><tbody>
      ${dishes.map(d => `<tr><td>${d.no}. ${esc(d.name)}</td><td>${v(d, 'kcal')}</td><td>${v(d, 'proteinG')}</td><td>${v(d, 'fatG')}</td><td>${v(d, 'carbohydrateG')}</td></tr>`).join('')}
      </tbody></table>
      <p class="sum-note">數值是依食物資料庫估算的參考值；「—」表示資料庫沒有這項資料。</p>`;
  }
  $('mNewMealBtn').addEventListener('click', () => {
    if (afterSavedEdit.timer){ clearTimeout(afterSavedEdit.timer); afterSavedEdit.timer = null; uploadEdited(); }
    following = false; followActive = null;
    savedRecord = null; meal = null; dishes = [];
    show('start');
  });

  /* ---------- scenario card again (D, top right) ---------- */
  let cardOpenedAt = null;
  $('mCardOpenBtn').addEventListener('click', () => {
    $('mCardSheetBody').innerHTML = cardHtml(picked);
    $('mCardSheet').hidden = false;
    cardOpenedAt = nowIso();
    logEvent('card_reopened');
  });
  $('mCardClose').addEventListener('click', () => {
    $('mCardSheet').hidden = true;
    meal.times.cardReopens.push({ openedAt: cardOpenedAt, closedAt: nowIso(), sec: sec(cardOpenedAt, nowIso()) });
    logEvent('card_closed');
  });

  /* ---------- start ---------- */
  (async () => {
    try { fetch(BACKEND_URL + '/', { mode: 'no-cors' }).catch(() => {}); } catch (e){ /* wake only */ }
    config = await loadConfig();
    flush();
    show('start');
  })();

  // for tests only (no effect on the page)
  window.__multi = { fmtAmount, matchFollowupWords, fractionIn, get dishes(){ return dishes; }, get record(){ return savedRecord; } };
})();
