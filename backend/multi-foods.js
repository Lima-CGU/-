/**
 * 多模態版（12/21 階段 4）食物資料庫搜尋：給「改菜名／加食材／新增菜色」的搜尋畫面
 * （multi/food-picker-ui，README 第 4、7 節）。
 *
 * 資料只在記憶體：
 *  - foods1000（老師的 1000 筆，機密）：init() 從 Firestore 讀（與 nutrition-db 同一份），從不寫檔。
 *  - TFND（公開，data/tfnd.json）：每 100 公克。
 *
 * 對外只回「一次查詢的少量結果」（搜尋最多 30 筆、相似最多 5 筆、分類最後一層最多 BROWSE_MAX 筆），
 * 每筆只有 8 個欄位：id、name、category、subCategory、detailCategory、unit、kcal、refWeightG
 * （TFND 另加 alias＝使用者打的俗名）。沒有任何「一次下載全部」的 API。
 *
 * 熱量（README 第 9 節第 3 點）：calcKcal(food, amount, unit, cooking) — 純計算，可單元測試。
 */
'use strict';

const path = require('path');

const SEARCH_MAX = 30;
const NEAR_MAX = 5;
const BROWSE_MAX = 60;
const MATCH_NAMES_MAX = 40;
const QUERY_MAX = 30;
const MEASURED = { '公克(g)': '克', '毫升(c.c.)': '毫升' };
const CATEGORY_ALIAS = { 傳統地方小吃: '傳統/地方小吃' };
const LEVELS = ['category', 'subCategory', 'detailCategory'];

let tfndFoods = null;
let f1000Foods = null;
let all = [];
const status = { foods1000: 'not loaded', foods1000Count: 0, tfndCount: 0 };

const squash = s => String(s == null ? '' : s).replace(/\s+/g, '').toLowerCase();
const text = v => (v == null ? '' : String(v).trim());
const numOrNull = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function fromTfnd(f){
  return { id: 't' + f.id, name: f.name, category: f.category || '其他', subCategory: '', detailCategory: '',
    unit: '公克(g)', kcal: numOrNull(f.per100g && f.per100g.kcal), refWeightG: 100,
    _aliases: (f.aliases || []).filter(Boolean) };
}
function fromF1000(f){
  const cat = text(f.category) || '其他';
  return { id: 'f' + f.id, name: text(f.name), category: CATEGORY_ALIAS[cat] || cat,
    subCategory: text(f.subcategory), detailCategory: text(f.categoryGroup),
    unit: text(f.unit), kcal: numOrNull(f.kcal), refWeightG: numOrNull(f.weightG), _aliases: [] };
}
function rebuild(){
  all = [...(f1000Foods || []), ...(tfndFoods || [])].filter(f => f.name && f.unit && f.kcal != null);
  all.forEach(f => { f._n = squash(f.name); f._a = f._aliases.map(squash).filter(Boolean); });
}
function loadTfnd(){
  if (!tfndFoods){
    const raw = require(path.join(__dirname, 'data', 'tfnd.json'));
    tfndFoods = raw.foods.map(fromTfnd);
    status.tfndCount = tfndFoods.length;
    rebuild();
  }
}
/** For tests: replace the data with made-up rows (never real foods1000 rows). */
function _setFoods(rows){
  tfndFoods = []; f1000Foods = null;
  all = rows.map(r => ({ subCategory: '', detailCategory: '', refWeightG: null, _aliases: [], ...r }));
  all.forEach(f => { f._n = squash(f.name); f._a = f._aliases.map(squash).filter(Boolean); });
}

let initPromise = null;
/** Loads TFND now and foods1000 from Firestore (once). Never throws. */
function init(){
  loadTfnd();
  if (!initPromise) initPromise = (async () => {
    try {
      const { getFirestore } = require('./firebase-admin-init');
      const { db } = getFirestore();
      const [metaSnap, chunkSnap] = await Promise.all([
        db.collection('foods1000_meta').doc('current').get(),
        db.collection('foods1000_chunks').get()
      ]);
      if (!metaSnap.exists) throw new Error('foods1000_meta/current not found');
      const items = chunkSnap.docs.sort((a, b) => (a.get('index') ?? 0) - (b.get('index') ?? 0)).flatMap(d => d.get('items') || []);
      f1000Foods = items.map(fromF1000);
      status.foods1000 = 'loaded'; status.foods1000Count = f1000Foods.length;
      rebuild();
      console.log(`[multi-foods] ${f1000Foods.length} + ${status.tfndCount} foods in memory`);
    } catch (err){
      status.foods1000 = 'unavailable';
      console.error(`[multi-foods] foods1000 not loaded — TFND only (${status.tfndCount}). ${err.message}`);
    }
  })();
  return initPromise;
}

/* ---------- output ---------- */
function out(f, extra){
  return { id: f.id, name: f.name, category: f.category, subCategory: f.subCategory || '', detailCategory: f.detailCategory || '',
    unit: f.unit, kcal: f.kcal, refWeightG: f.refWeightG == null ? null : f.refWeightG, ...(extra || {}) };
}

/* ---------- search (README 第 7 節) ---------- */
// (12/24) every character of q in the same order, not necessarily next to each other (甲乙 → 甲大乙)
function inOrder(name, q){
  let i = 0;
  for (const ch of name) if (ch === q[i] && ++i === q.length) return true;
  return false;
}
// rank: 0 exact, 1 starts with, 2 contains, 3 (query ≥ 2 characters) in order but not together; a match on a TFND 俗名 counts the same but after a name match
function hitOf(f, q){
  const i = f._n.indexOf(q);
  if (i >= 0) return { rank: f._n === q ? 0 : i === 0 ? 1 : 2, alias: null, len: f._n.length, at: i };
  let best = null;
  f._a.forEach((a, k) => {
    const j = a.indexOf(q);
    if (j < 0) return;
    const r = a === q ? 0 : j === 0 ? 1 : 2;
    if (!best || r < best.rank) best = { rank: r, alias: f._aliases[k], len: f._n.length, at: -1 };
  });
  if (best || q.length < 2) return best;
  if (inOrder(f._n, q)) return { rank: 3, alias: null, len: f._n.length, at: -1 };
  const k = f._a.findIndex(a => inOrder(a, q));
  return k < 0 ? null : { rank: 3, alias: f._aliases[k], len: f._n.length, at: -1 };
}
function lcs(a, b){
  let best = 0, prev = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++){
    const cur = new Array(b.length + 1).fill(0);
    for (let j = 1; j <= b.length; j++) if (a[i - 1] === b[j - 1]){ cur[j] = prev[j - 1] + 1; if (cur[j] > best) best = cur[j]; }
    prev = cur;
  }
  return best;
}
// similar = shares >= 2 chars in a row, covers >= 2/3 of the query, and ends in the same character
/* allow (multi-foods-gate.js): may this caller see the food? Rows it may not see are skipped, so the public rows
   further down the list still come through. No allow → everything. */
function take(list, max, allow){
  const res = [];
  for (const x of list){ if (res.length >= max) break; if (!allow || allow(x.f)) res.push(x); }
  return res;
}
const totalOf = (list, allow) => (allow && allow.blocked && allow.blocked() ? list.filter(x => allow.peek(x.f)).length : list.length);
function near(q, allow){
  if (q.length < 2) return [];
  const hits = [];
  all.forEach(f => {
    const n = f._n, r = lcs(q, n);
    if (r >= 2 && r / q.length >= 2 / 3 && n.slice(-1) === q.slice(-1)) hits.push({ f, score: r, len: n.length });
  });
  hits.sort((a, b) => b.score - a.score || a.len - b.len || cmpId(a.f, b.f));
  return take(hits, NEAR_MAX, allow).map(h => out(h.f));
}
const cmpId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
// f-ids (foods1000) before t-ids (TFND) on a tie, then by id → stable
function search(query, allow){
  loadTfnd();
  const q = squash(query).slice(0, QUERY_MAX);
  if (!q) return { query: '', total: 0, items: [], near: [] };
  const hits = [];
  all.forEach(f => { const h = hitOf(f, q); if (h) hits.push({ f, ...h }); });
  hits.sort((a, b) => a.rank - b.rank || (a.alias ? 1 : 0) - (b.alias ? 1 : 0) || a.len - b.len || cmpId(a.f, b.f));
  const items = take(hits, SEARCH_MAX, allow).map(h => out(h.f, h.alias ? { alias: h.alias } : null));
  return { query: q, total: totalOf(hits, allow), items, near: hits.length ? [] : near(q, allow) };
}
/** Exact-name items for each name (auto-confirm, README 5.3): { name: [items] } — name only, never a 俗名. */
function exact(names, allow){
  loadTfnd();
  const res = {};
  (Array.isArray(names) ? names : []).slice(0, MATCH_NAMES_MAX).forEach(n => {
    const nm = String(n || '').slice(0, QUERY_MAX);
    const q = squash(nm);
    if (!q || res[nm]) return;
    res[nm] = take(all.filter(f => f._n === q).sort(cmpId).map(f => ({ f })), 5, allow).map(x => out(x.f));
  });
  return res;
}

/* ---------- category browse ---------- */
const byZh = (a, b) => a.localeCompare(b, 'zh-Hant');
function categories(){
  loadTfnd();
  const counts = {};
  all.forEach(f => { counts[f.category] = (counts[f.category] || 0) + 1; });
  return { groups: Object.keys(counts).sort(byZh).map(k => ({ label: k, count: counts[k] })) };
}
// path = [category, sub, detail]; levels with one branch are skipped (like the package's browseView)
function browse(pathIn, allow){
  loadTfnd();
  const p = (Array.isArray(pathIn) ? pathIn : []).slice(0, 3).map(x => String(x == null ? '' : x).slice(0, 40));
  const path = p.slice();
  for (;;){
    const items = all.filter(f => path.every((v, i) => (f[LEVELS[i]] || '') === v));
    if (!items.length) return { path, groups: [], items: [], total: 0 };
    if (path.length >= LEVELS.length){
      const sorted = items.slice().sort((a, b) => byZh(a.name, b.name)).map(f => ({ f }));
      const shown = take(sorted, BROWSE_MAX, allow).map(x => out(x.f));
      return { path, groups: null, total: totalOf(sorted, allow), items: shown };
    }
    const counts = {};
    items.forEach(f => { const k = f[LEVELS[path.length]] || ''; counts[k] = (counts[k] || 0) + 1; });
    const keys = Object.keys(counts);
    if (keys.length === 1){ path.push(keys[0]); continue; }
    return { path, groups: keys.sort(byZh).map(k => ({ label: k, count: counts[k] })), items: null };
  }
}

/* ---------- 熱量（README 第 9 節第 3 點）---------- */
/**
 * food = { name, unit, kcal, refWeightG }; amount + unit = 受試者的量；cooking = 烹調（沿用三組的用油規則）。
 *  - 單位是食物自己的單位（碗、份、個…）：熱量 = kcal × 數量
 *  - 單位是克，食物的單位是公克／毫升：熱量 = kcal × 克數 ÷ refWeightG（沒有就 100）
 *  - 單位是克，食物的單位是碗、份、個（有 refWeightG）：份數 = 克數 ÷ refWeightG，熱量 = kcal × 份數
 *  - 單位是毫升，食物的單位是毫升：同公克
 *  - 其他（單位對不上、沒有 refWeightG、沒有量）→ null，不猜
 * 用油：nutrition-calc.oilFor（三組現有規則：烹調方式的茶匙數 × M；食物名稱已含烹調字就不加）。
 */
function servings(food, amount, unit){
  if (!food || !(Number(amount) > 0) || !unit) return null;
  const a = Number(amount);
  const measured = MEASURED[food.unit];
  if (measured){
    if (unit !== measured) return null;
    return a / (Number(food.refWeightG) > 0 ? Number(food.refWeightG) : 100);
  }
  if (unit === food.unit) return a;
  if (unit === '克' && Number(food.refWeightG) > 0) return a / Number(food.refWeightG);
  return null;
}
const round1 = n => Math.round(n * 10) / 10;
function calcKcal(food, amount, unit, cooking){
  const s = servings(food, amount, unit);
  if (s == null || typeof food.kcal !== 'number') return { status: 'no-unit' };
  const foodKcal = food.kcal * s;
  let oilTsp = 0;
  if (cooking){
    try {
      const calc = require('./nutrition-calc');
      oilTsp = calc.oilFor({ name: food.name, category: 'food' }, { cookingMethod: cooking, size: 'M' }) || 0;
    } catch (e){ oilTsp = 0; }
  }
  let oilKcal = 0;
  try { oilKcal = oilTsp * require('./nutrition-config').OIL_PER_TEASPOON.kcal; } catch (e){ oilKcal = 0; }
  return { status: 'ok', servings: round1(s * 100) / 100, foodKcal: round1(foodKcal), oilTeaspoons: oilTsp, oilKcal: round1(oilKcal),
    kcal: Math.round(foodKcal + oilKcal) };
}
/** Units the portion buttons may offer for a matched food (README unitsFor). */
function unitsFor(food){
  if (!food) return null;
  if (MEASURED[food.unit]) return [MEASURED[food.unit]];
  const u = [food.unit];
  if (food.refWeightG) u.push('克');
  return u;
}
const byId = id => all.find(f => f.id === id) || null;
/** POST /api/multi/kcal body → result (foodId must exist; the client never sends kcal numbers). */
function kcalFor(body, allow){
  loadTfnd();
  const b = body && typeof body === 'object' ? body : {};
  const food = byId(String(b.foodId || '').slice(0, 20));
  if (!food) return { httpStatus: 404, error: '找不到這個食物。' };
  if (allow && !allow(food)) return { httpStatus: 200, status: 'failed' };
  const cooking = typeof b.cooking === 'string' ? b.cooking.slice(0, 6) : null;
  return { httpStatus: 200, foodId: food.id, ...calcKcal(food, b.amount, typeof b.unit === 'string' ? b.unit.slice(0, 8) : null, cooking) };
}

module.exports = { init, search, exact, categories, browse, calcKcal, servings, unitsFor, kcalFor, byId, getStatus: () => ({ ...status }), _setFoods,
  SEARCH_MAX, NEAR_MAX, BROWSE_MAX };
