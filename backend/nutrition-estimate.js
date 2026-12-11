/**
 * One dish -> calories. Steps:
 *   1. find up to 10 candidates in foods1000 and 10 in tfnd (nutrition-db)
 *   2. the AI picks ONE candidate by its number + how close it is
 *      (exact / close / approx / none). It never sees or returns a number.
 *   3. nutrition-calc.js does the arithmetic with the picked item.
 * The response carries only this one dish's figures — never the candidates.
 */
'use strict';

const fieldDefaults = require('./field-defaults');

const nutrition = require('./nutrition-db');
const calc = require('./nutrition-calc');
const cfg = require('./nutrition-config');
const composite = require('./composite-dishes');

const MATCH_LEVELS = ['exact', 'close', 'approx', 'none'];
const SOURCE_LABEL = { foods1000: '老師提供的食材資料', tfnd: '衛福部食藥署食品營養成分資料庫' };
const CANDIDATES_PER_SOURCE = 10;
const CACHE_MAX = 500;

/* ---------- candidates ---------- */

// The whole name first, then its 2+ character pieces (and finally its last character), longest first and
// (at equal length) nearest the end first — Chinese head nouns come last.
function keywordsFor(name){
  const k = nutrition.normalize(name);
  const out = [k];
  for (let len = k.length - 1; len >= 2; len--){
    for (let start = k.length - len; start >= 0; start--) out.push(k.slice(start, start + len));
  }
  // a filler ending (柿子 → 柿, 桃子 → 桃) — TFND has 甜柿 / 筆柿 but no 柿子
  const core = k.length >= 2 && /[子兒]$/.test(k) ? k.slice(0, -1) : null;
  if (core && !out.includes(core)) out.push(core);
  // last, the head noun alone (煎餃 -> 餃, so 水餃 can be offered as a close dish)
  if (k.length >= 2 && !out.includes(k.slice(-1))) out.push(k.slice(-1));
  return out;
}

// Interleaves the best hits of every keyword (rank 1 of each, then rank 2 …)
// so one broad keyword can't crowd out the others.
function candidatesFrom(source, name){
  const lists = keywordsFor(name).map(kw => nutrition.searchFoods(kw, { limit: 5, source }));
  const out = [];
  const seen = new Set();
  for (let rank = 0; rank < 5 && out.length < CANDIDATES_PER_SOURCE; rank++){
    for (const list of lists){
      const hit = list[rank];
      if (hit && !seen.has(hit.id) && out.length < CANDIDATES_PER_SOURCE){
        seen.add(hit.id);
        out.push(hit);
      }
    }
  }
  return out;
}

function describeCandidate(c){
  if (c.basis === 'perUnit'){
    const unit = String(c.unit || '').replace(/[(（].*$/, '');
    return `${c.name}(每 1 ${unit}${c.weightG ? `,約 ${c.weightG} g` : ''})`;
  }
  const state = c.description ? `;${String(c.description).slice(0, 40)}` : '';
  return `${c.name}(每 100 g${state})`;
}

/* ---------- AI pick ---------- */

// Discrete-unit items (份/碗/顆/根/片/個/杯 …) — in practice foods1000's —
// come first, as list A; per-100 g / per-g / per-ml items are list B.
const isDiscrete = c => !calc.isContinuous(c);

function buildPrompt(input, candidates){
  const isBev = input.category === 'beverage';
  const nA = candidates.filter(isDiscrete).length;
  const line = (c, i) => `${i + 1}. ${describeCandidate(c)}`;
  const listA = candidates.slice(0, nA).map(line).join('\n') || '(沒有)';
  const listB = candidates.slice(nA).map((c, i) => line(c, nA + i)).join('\n') || '(沒有)';
  const lines = `A. 以「份、碗、顆、根、片、個、杯…」計的品項:\n${listA}\n\nB. 以每 100 g(或公克、毫升)計的品項:\n${listB}`;
  return `你是食物營養資料庫的「比對助手」。使用者記錄了一道菜,請從下面的候選清單中,挑出最能代表這道菜的一筆。
菜名:${input.name}(${isBev ? '飲料' : '食物'})
類型:${cfg.FOOD_TYPE_LABELS[input.foodType] || '其他'}${isBev ? `\n糖量:${input.sugar || '未記錄'}` : ''}${input.count ? `\n數量:${input.count} ${input.countUnit || '個'}(這道菜是可數的)` : ''}${input.portionGrams ? `\n份量:使用者說吃了 ${input.portionGrams} 公克` : ''}

候選清單:
${lines}

規則:
- 你只能回傳候選的「編號」和「比對程度」,絕對不能回傳任何熱量或營養數字。
- 比對程度 match:exact = 同一道菜;close = 同一道菜但做法或名稱略有不同;approx = 不同但最接近(例如煎餃→水餃);none = 差太多,不能拿來代表(此時 pick 填 null)。
- 一律優先從 A 清單挑:只要 A 裡有同一種食物,即使名稱不完全相同、做法略有不同(例如「水煮蛋」選以「顆」計的雞蛋類品項、「香蕉切片」選以「根」計的香蕉),就選 A 的那一筆,不要選 B 的每 100 g 品項。只有 A 裡完全沒有合適的,才從 B 挑。
- 這道菜有「數量」時,一樣適合的品項中優先選以「隻、顆、個、片、根、塊、粒、條」計的品項(每一個的熱量),而且單位最好和數量的單位相同(例如 9 隻雞腿 → 以「隻」計的雞腿),不要選「份、碗」或每 100 g 的。
- 這道菜有「份量公克」時,一樣適合的品項中優先選標明重量的品項(A 清單裡寫了「約 N g」的,或 B 清單的每 100 g 品項),熱量才能用公克換算。
- 飲料若糖量是「無糖」,優先選不含糖的品項(例如黑咖啡應選美式咖啡,不是冰咖啡)。
- 像「蘋果切片」這種切開的食物,可以選整顆/整根的品項(吃了多少由尺寸換算),但不要選成別的加工品(例如蘋果汁、蘋果派)。
- 混合菜餚(例如「甜椒炒香腸」「青椒炒牛肉」「番茄炒蛋」)在清單裡通常沒有整道菜:請改選這道菜的「主要食材」——和上面「類型」相符的那一個(類型是蛋白質就選肉、蛋、香腸這類;主食就選飯、麵;蔬菜就選蔬菜),通常是菜名最後的名詞,match 填 approx。
- 「樣品狀態:生」只是資料庫取樣時的狀態,不代表不能用:烹調方式和用油會另外計算,所以生的原料品項也可以選。
- 只有清單裡完全沒有這道菜、也沒有它的主要食材時,才填 none。
請「只」回傳如下格式的 JSON,不要加任何說明文字:
{"pick":3,"match":"close"}`;
}

/* ---------- cache ---------- */

// The pick depends only on what could change WHICH food is the right one:
// the name, food/beverage, the food type, and (beverages) whether it's
// sugar-free. Size, salt, cooking method and sugar level never change the pick,
// so a dish re-edited only in those fields reuses it — and the numbers stay
// consistent. Concurrent identical requests share one AI call.
const pickCache = new Map();
const inFlight = new Map();

function pickKey(input){
  const sugarFree = input.category === 'beverage' ? (input.sugar === '無糖' ? 'sf' : 'sw') : '-';
  // a count changes which item fits best (per piece vs per serving)
  // (11/17) grams given: an item with a known weight is preferred
  return [nutrition.normalize(input.name), input.category, input.foodType, sugarFree, input.count ? 'n' : '-', input.portionGrams ? 'g' : '-'].join('|');
}

async function pickCandidate(input, askAI){
  const key = pickKey(input);
  if (pickCache.has(key)) return pickCache.get(key);
  if (inFlight.has(key)) return inFlight.get(key);

  const job = (async () => {
    const all = [
      ...candidatesFrom('foods1000', input.name),
      ...candidatesFrom('tfnd', input.name)
    ];
    // list A (discrete units) first, then list B — numbering follows this order
    const candidates = [...all.filter(isDiscrete), ...all.filter(c => !isDiscrete(c))];
    let result = { item: null, match: 'none' };
    if (candidates.length){
      const parsed = await askAI(buildPrompt(input, candidates));
      const match = MATCH_LEVELS.includes(parsed && parsed.match) ? parsed.match : 'none';
      const idx = Number.isInteger(parsed && parsed.pick) ? parsed.pick - 1 : -1;
      const item = candidates[idx] || null;
      if (item && match !== 'none') result = { item, match };
    }
    if (pickCache.size >= CACHE_MAX) pickCache.delete(pickCache.keys().next().value);
    pickCache.set(key, result);
    return result;
  })();
  inFlight.set(key, job);
  try { return await job; } finally { inFlight.delete(key); }
}

/* ---------- main ---------- */

// a table key of its own (never 'constructor' / 'toString' from the prototype)
const own = (obj, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(obj, k);

function validate(body){
  const b = body || {};
  const name = String(b.name || '').replace(/\(\d+%\)$/, '').trim();
  if (!name || name.length > 40) return { error: '缺少或不合理的 name。' };
  const category = b.category === 'beverage' ? 'beverage' : 'food';
  // salt may be left out (Group B only records what the user said). A
  // containerType (old records: plate / bowl / cup / lunchbox / none) is
  // accepted and ignored — portions come from the food type (10/22).
  const hasSalt = b.salt != null && b.salt !== '';
  // (11/17) grams the user gave (portionGrams, 1–2000) replace food type × size;
  // with grams the size may be missing (Group B/C: only grams were said)
  const hasGrams = b.portionGrams != null && b.portionGrams !== '';
  if (hasGrams && !fieldDefaults.validGrams(b.portionGrams)) return { error: `portionGrams 必須是 ${fieldDefaults.PORTION_GRAMS_MIN}~${fieldDefaults.PORTION_GRAMS_MAX} 的整數。` };
  if (!own(cfg.SIZE_MULTIPLIERS.default, b.size) && !(hasGrams && (b.size == null || b.size === ''))) return { error: 'size 必須是 XS / S / M / L / XL。' };
  if (hasSalt && calc.saltTeaspoons(b.salt) === undefined) return { error: 'salt 不在對照表內。' };
  const hasCount = b.count != null && b.count !== '';
  if (hasCount && !(Number.isInteger(b.count) && b.count >= 1 && b.count <= cfg.MAX_COUNT)) return { error: `count 必須是 1~${cfg.MAX_COUNT} 的整數。` };
  const countUnit = cfg.COUNTABLE_UNITS.includes(b.countUnit) ? b.countUnit : null;
  return {
    input: {
      name, category,
      size: own(cfg.SIZE_MULTIPLIERS.default, b.size) ? b.size : null,
      portionGrams: hasGrams ? b.portionGrams : null,
      cookingMethod: String(b.cookingMethod || '').slice(0, 20),   // recorded only
      sugar: String(b.sugar || '').slice(0, 20),
      salt: hasSalt ? String(b.salt) : null,  // null = not recorded: sodium is the item's own only
      count: hasCount ? b.count : null,        // only used with a countable-unit item
      // grams / ml of a gram item come from food type × size (fruit: per piece × count);
      // no foodType sent (an older record / saved dish): guess it from the name, 甜柿 → fruit
      foodType: fieldDefaults.normalizeFoodType(b.foodType || fieldDefaults.guessFoodType(name, category), category),
      countUnit,
      // (12/11) a composite dish's ratio (in its parts' order) and where it came from
      compositeRatio: Array.isArray(b.compositeRatio) ? b.compositeRatio.slice(0, 10) : null,
      compositeRatioSource: b.compositeRatioSource === 'user' ? 'user' : 'default'
    }
  };
}

/**
 * @param body   request body (see validate)
 * @param askAI  async (prompt) => parsed JSON object
 */
/* (12/11) 組合菜: the food data has no item of this dish's own name, but
   composite-dishes.js lists its ingredients -> the dish's grams (the user's
   portionGrams, else food type × size) are shared by the ratio and each
   ingredient is calculated from its own item (the first match — foods1000,
   then TFND — that has a gram basis); no AI. Oil (by the dish's cooking
   method) and added salt are counted once for the whole dish.
   -> null when this is not a composite case. */
function compositeCase(input){
  const comp = composite.compositeFor(input.name);
  if (!comp) return null;
  const own = nutrition.searchFoods(input.name, { limit: 1 });
  if (own.length && nutrition.isExactMatch(own[0])) return null; // the data has the dish itself
  return comp;
}
function pickIngredient(name){
  const hits = nutrition.searchFoods(name, { limit: 10 });
  return hits.find(h => calc.isContinuous(h) && Number.isFinite(h.weightG) && h.weightG > 0)
    || hits.find(h => Number.isFinite(h.weightG) && h.weightG > 0) || null;
}
function estimateComposite(input, comp){
  const parts = comp.parts;
  const user = input.compositeRatioSource === 'user' && composite.validRatio(input.compositeRatio, parts);
  const ratio = user ? input.compositeRatio.slice() : composite.defaultRatio(parts);
  const ratioSource = user ? 'user' : 'default';
  const base = { name: input.name, cookingMethod: input.cookingMethod, sugar: input.sugar, salt: input.salt, ...(input.portionGrams ? { portionGrams: input.portionGrams } : {}) };
  const info = { parts, ratio, ratioSource };
  let total = input.portionGrams || null;
  if (!total){
    const type = Object.prototype.hasOwnProperty.call(cfg.FOOD_TYPE_PORTIONS, input.foodType) ? input.foodType : 'other';
    total = input.size ? cfg.FOOD_TYPE_PORTIONS[type][input.size] : null;
  }
  if (!total) return { httpStatus: 200, status: 'needs-portion', match: 'composite', composite: info, ...base, explanation: '需要知道份量大小才能估算熱量。' };
  const sum = ratio.reduce((a, b) => a + b, 0);
  const rows = [];
  for (let i = 0; i < parts.length; i++){
    const item = pickIngredient(parts[i]);
    const grams = Math.round(total * ratio[i] / sum * 10) / 10;
    if (!item) return { httpStatus: 200, status: 'none', match: 'none', composite: info, ...base, explanation: `組合菜的食材「${parts[i]}」在資料庫中找不到,無法估算。` };
    // each part: grams only — no size multiplier, no oil, no added salt (counted once below)
    const r = calc.compute(item, { ...input, portionGrams: Math.max(1, Math.round(grams)), salt: null, cookingMethod: '', count: null });
    if (r.status !== 'ok') return { httpStatus: 200, status: 'none', match: 'none', composite: info, ...base, explanation: `組合菜的食材「${parts[i]}」缺少換算所需的資料,無法估算。` };
    rows.push({ name: parts[i], ratio: ratio[i], grams, matchedName: item.name, source: item.source, kcal: r.kcal, proteinG: r.proteinG, fatG: r.fatG, carbohydrateG: r.carbohydrateG, sodiumMg: r.sodiumMg });
  }
  const add = k => Math.round(rows.reduce((a, r) => a + (Number.isFinite(r[k]) ? r[k] : 0), 0) * 10) / 10;
  const saltTsp = input.salt == null ? 0 : (calc.saltTeaspoons(input.salt) || 0);
  const oil = calc.oilFor({ name: '', category: input.category }, input.size ? input : { ...input, size: 'M' }, null);
  const foodKcal = Math.round(add('kcal'));
  const oilKcal = Math.round(oil * cfg.OIL_PER_TEASPOON.kcal);
  let formula = rows.map(r => `${r.name} ${r.grams}g ${r.kcal} kcal`).join(' ＋ ');
  if (oil > 0) formula += ` ＋ 用油 ${oil} 茶匙 ${oilKcal} kcal`;
  const sources = [...new Set(rows.map(r => r.source))];
  return {
    httpStatus: 200, status: 'ok', match: 'composite',
    matchedName: rows.map(r => r.matchedName).join('、'),
    source: sources.length === 1 ? sources[0] : 'mixed',
    sourceLabel: sources.map(x => SOURCE_LABEL[x]).filter(Boolean).join('、'),
    unit: 'g', ...base,
    kcal: foodKcal + oilKcal, foodKcal, oilTeaspoons: oil, oilKcal,
    proteinG: add('proteinG'), fatG: Math.round((add('fatG') + oil * cfg.OIL_PER_TEASPOON.fatG) * 10) / 10,
    carbohydrateG: add('carbohydrateG'),
    sodiumMg: Math.round(add('sodiumMg') + saltTsp * cfg.SODIUM_MG_PER_TEASPOON),
    basisKind: 'continuous', multiplier: null, amount: total, amountUnit: 'g', countUsed: null,
    portionGramsUsed: !!input.portionGrams, countable: false, itemUnit: 'g',
    composite: { ...info, totalGrams: total, items: rows.map(({ name, ratio, grams, matchedName, source, kcal }) => ({ name, ratio, grams, matchedName, source, kcal })) },
    explanation: `組合菜「${input.name}」:${parts.join('、')} 依 ${ratio.join(':')}(${ratioSource === 'user' ? '使用者說的' : '預設平分'})分配 ${total} 公克,各自計算後加總`,
    formula
  };
}

async function estimate(body, askAI){
  const v = validate(body);
  if (v.error) return { httpStatus: 400, error: v.error };
  const input = v.input;
  await nutrition.init();
  const comp = compositeCase(input);
  if (comp) return estimateComposite(input, comp);

  const { item, match } = await pickCandidate(input, askAI);
  const base = { name: input.name, cookingMethod: input.cookingMethod, sugar: input.sugar, salt: input.salt, ...(input.portionGrams ? { portionGrams: input.portionGrams } : {}) };
  if (!item){
    return { httpStatus: 200, status: 'none', match: 'none', ...base, explanation: '資料庫中找不到足以代表這道菜的品項,無法估算。' };
  }

  const r = calc.compute(item, input);
  if (r.status === 'anomaly'){
    console.warn(`[nutrition] ANOMALY: "${input.name}" matched "${item.name}" (${item.source}) -> ${r.perGram} kcal/g over ${r.grams} g, exceeds ${cfg.MAX_KCAL_PER_GRAM}; numbers withheld`);
    return { httpStatus: 200, status: 'anomaly', match, matchedName: item.name, source: item.source, sourceLabel: SOURCE_LABEL[item.source], ...base, explanation: '換算後的熱量異常,視為資料異常,不顯示數字。' };
  }
  if (r.status === 'needs-count'){
    return { httpStatus: 200, status: 'needs-count', match, matchedName: item.name, source: item.source, sourceLabel: SOURCE_LABEL[item.source], countable: true, countUnit: r.countUnit, ...base, explanation: `這個品項以「${r.countUnit}」計,需要知道吃了幾${r.countUnit}才能估算熱量。` };
  }
  if (r.status === 'needs-portion'){
    // (11/17) grams given but this item's unit has no weight, and no size: not guessed
    return { httpStatus: 200, status: 'needs-portion', match, matchedName: item.name, source: item.source, sourceLabel: SOURCE_LABEL[item.source], ...base, explanation: '這個品項以份計、沒有重量資料,需要知道份量大小才能估算熱量。' };
  }
  if (r.status !== 'ok'){
    console.warn(`[nutrition] cannot compute "${input.name}" with "${item.name}" (${item.source}): ${r.reason}`);
    return { httpStatus: 200, status: 'none', match: 'none', ...base, explanation: '這個品項缺少換算所需的資料,無法估算。' };
  }
  const { status, ...numbers } = r;
  return {
    httpStatus: 200,
    status: 'ok',
    match,
    matchedName: item.name,
    source: item.source,
    sourceLabel: SOURCE_LABEL[item.source],
    unit: item.basis === 'perUnit' ? String(item.unit || '').replace(/[(（].*$/, '') : '100 g',
    ...base,
    ...numbers
  };
}

// (12/11) a composite dish needs no AI (server: no OpenAI key is fine for it)
async function needsAI(body){
  const v = validate(body);
  if (v.error) return true;
  await nutrition.init();
  return !compositeCase(v.input);
}

module.exports = { estimate, validate, needsAI, SOURCE_LABEL };
