/**
 * 多模態版（12/21）AI 即時草稿 — POST /api/multi/detect. Separate from the
 * three-group /api/detect (DETECT_PROMPT is not touched).
 *
 * in  { image: 'data:image/jpeg;base64,…', positions: [{ no, x, y }] }  (≤ 10 positions, x / y = % of the photo)
 * out { dishes: [{ no, name, category, foodType, cooking, ingredients: [{ name, amount, unit }] (≤ 3) }],
 *       raw (the AI's JSON as text, for the record), model }
 *
 * The AI gets ONLY the photo and the numbered positions — never a dish name,
 * an answer or anything from the scenario cards. The prompt's examples use
 * foods that are in none of the three meals (so they hint at nothing).
 */
const fieldDefaults = require('./field-defaults');

const MAX_POSITIONS = 10;
const MAX_INGREDIENTS = 3;
const MAX_IMAGE_CHARS = 3 * 1024 * 1024;       // base64 text
const MAX_RAW_CHARS = 4500;   // < multi-records MAX_STRING (5000)
const COOKING = ['炒', '炸', '蒸', '煮', '烤', '滷', '煎', '燉', '生食'];
const COOKING_ALIAS = { 水煮: '煮', 燙: '煮', 汆燙: '煮', 川燙: '煮', 燒烤: '烤', 烘焙: '烤', 沙拉: '生食', 涼拌: '生食', 紅燒: '滷' };
const UNITS = ['克', '份', '個', '片', '顆', '碗', '杯', '隻', '條'];
const UNIT_ALIAS = { 公克: '克', g: '克', 塊: '個', 粒: '顆', 盤: '份', 根: '條' };   // 毫升/ml: no conversion to 杯 → amount dropped

function prompt(positions){
  return `你是食物辨識助手。這張照片是一餐，桌上有幾個固定位置，每個位置放一道菜或一杯飲料。
位置（照片左上角 (0,0)、右下角 (100,100)，單位是百分比）：
${positions.map(p => `第 ${p.no} 個位置：x=${p.x}、y=${p.y}`).join('\n')}

請只根據照片，判斷每個位置放的是什麼，用繁體中文：
- name：菜名（例如「炒空心菜」「滷豬腳」「奶茶」），最多 10 個字。
- category：飲料填 "beverage"，其他填 "food"。
- foodType：staple（主食）、protein（蛋白質）、vegetable（蔬菜）、soup（湯）、fruit（水果）、beverage（飲料）、snack（點心）、other。
- cooking：烹調方式，只能是 炒、炸、蒸、煮、烤、滷、煎、燉、生食 其中一個；飲料填 null。
- ingredients：看得到的主要食材，最多 3 樣，每樣有 name、amount（數字）、unit（只能是 克、份、個、片、顆、碗、杯、隻、條）。
  一個一個的東西用個／片／顆／隻／條（例如包子 1 個、雞翅 1 隻、吐司 1 片），飯用碗，飲料用杯，其他用克或份。
- 只寫照片上看得到的東西，看不到的不要猜。
- 某個位置看不出有食物時，name 填空字串 ""。

請「只」回傳如下格式的 JSON，不要加任何說明文字：
{"dishes":[{"no":1,"name":"地瓜","category":"food","foodType":"staple","cooking":"蒸","ingredients":[{"name":"地瓜","amount":1,"unit":"條"}]},{"no":2,"name":"絲瓜炒蝦仁","category":"food","foodType":"protein","cooking":"炒","ingredients":[{"name":"絲瓜","amount":80,"unit":"克"},{"name":"蝦仁","amount":40,"unit":"克"}]}]}`;
}

/** The meal photo as a data URL → an error text, or null (also used by multi-similar.js). */
function imageError(image){
  if (typeof image !== 'string' || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image)) return '照片格式不正確。';
  return image.length > MAX_IMAGE_CHARS ? '照片太大。' : null;
}
function parseRequest(b){
  if (!b || typeof b !== 'object') return { error: '缺少內容。' };
  const image = typeof b.image === 'string' ? b.image : '';
  const bad = imageError(image);
  if (bad) return { error: bad };
  const positions = (Array.isArray(b.positions) ? b.positions : []).slice(0, MAX_POSITIONS)
    .map(p => ({ no: Number(p && p.no), x: Math.round(Number(p && p.x)), y: Math.round(Number(p && p.y)) }))
    .filter(p => Number.isInteger(p.no) && p.no > 0 && p.x >= 0 && p.x <= 100 && p.y >= 0 && p.y <= 100);
  if (!positions.length) return { error: '缺少位置。' };
  if (new Set(positions.map(p => p.no)).size !== positions.length) return { error: '位置編號重複。' };
  return { image, positions };
}

const str = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, '').trim().slice(0, max) : '');
function unitOf(u){ const s = str(u, 4); const v = UNIT_ALIAS[s] || s; return UNITS.includes(v) ? v : null; }
function cookingOf(c){ const s = str(c, 4); const v = COOKING_ALIAS[s] || s; return COOKING.includes(v) ? v : null; }
function amountOf(a, unit){
  const n = Number(a);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (unit === '克') return Math.min(2000, Math.max(1, Math.round(n)));
  return Math.min(50, Math.max(0.5, Math.round(n * 2) / 2));
}

/** The AI's answer → one draft dish per position (a position the AI skipped or left empty → null). */
function validate(parsed, req){
  const list = parsed && Array.isArray(parsed.dishes) ? parsed.dishes : [];
  return req.positions.map(p => {
    const raw = list.find(d => d && Number(d.no) === p.no);
    const name = raw ? str(raw.name, 20) : '';
    if (!name) return { no: p.no, name: '', empty: true };
    const category = raw.category === 'beverage' ? 'beverage' : 'food';
    const foodType = fieldDefaults.normalizeFoodType(raw.foodType, category) || (category === 'beverage' ? 'beverage' : 'other');
    const seen = new Set();
    let ingredients = (Array.isArray(raw.ingredients) ? raw.ingredients : []).map(i => {
      const iname = str(i && (i.name || i), 12);
      if (!iname || seen.has(iname)) return null;
      seen.add(iname);
      const unit = unitOf(i && i.unit);
      const amount = unit ? amountOf(i && i.amount, unit) : null;
      return { name: iname, amount: amount != null ? amount : null, unit: amount != null ? unit : null };
    }).filter(Boolean).slice(0, MAX_INGREDIENTS);
    if (!ingredients.length) ingredients = [{ name, amount: null, unit: null }];
    return { no: p.no, name, category, foodType, cooking: category === 'beverage' ? null : cookingOf(raw.cooking), ingredients };
  });
}

async function detect(body, askAI, { model = null } = {}){
  const req = parseRequest(body);
  if (req.error) return { httpStatus: 400, error: req.error };
  const parsed = await askAI(req.image, prompt(req.positions));
  let raw = '';
  try { raw = JSON.stringify(parsed).slice(0, MAX_RAW_CHARS); } catch (e){ raw = ''; }
  return { httpStatus: 200, dishes: validate(parsed, req), raw, model };
}

module.exports = { detect, parseRequest, imageError, validate, prompt, UNITS, COOKING, MAX_INGREDIENTS };
