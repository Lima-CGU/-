/**
 * Field options, food types and per-type defaults — ONE file for both sides:
 *   backend:  require('./field-defaults')          (server.js, chat.js, nutrition-*)
 *   frontend: <script src="backend/field-defaults.js"> -> window.PictaFieldDefaults
 * (GitHub Pages serves the whole repo, so the page loads this very file —
 * there is no second copy to keep in sync.) Change values HERE only.
 *
 * Every default and every "relevant options" list is 【待老師確認】.
 */
(function (root, factory){
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PictaFieldDefaults = factory();
})(typeof self !== 'undefined' ? self : this, function (){
  'use strict';

  /* ---------- the five fields' allowed values ---------- */
  const OPTIONS = {
    // The container field was removed for every group (teacher 10/22: all the
    // dishes of a lunch box sit in the same box, so it says nothing about the
    // portion). No value is allowed any more; old records keep theirs.
    containerType: [],
    size: ['XS', 'S', 'M', 'L', 'XL'],
    cookingMethodFood: ['生食', '沙拉', '水煮', '蒸', '炒', '煎', '炸', '烤', '燒烤', '滷', '燉', '烘焙'],
    cookingMethodBeverage: ['沖泡', '現煮', '現榨', '冰鎮', '熱飲', '調製', '不適用'],
    sugar: ['無糖', '微糖(四分之一)', '半糖', '少糖(四分之三)', '全糖'],
    salt: ['無鹽', '1/4 茶匙', '1/2 茶匙', '3/4 茶匙', '1 茶匙']
  };
  const FIELDS = ['containerType', 'size', 'cookingMethod', 'sugar', 'salt'];

  /* ---------- seasonings 調味 (teacher 11/01) 【待老師確認】 ----------
     A list (several can be picked): 醬油, 米酒, anything typed under 其他,
     or 沒有特別調味 (which clears the others). Applies to every food type
     except fruit and beverage. Preset (teacher 11/07): 沒有特別調味 —
     SEASONING_DEFAULT, fieldSource 'default' until the user / AI changes it;
     a type it doesn't apply to is null / 'na'.
     It never changes the calories. Group B/C's AI fills it only with what
     the user said (never guessed from the dish name). */
  const SEASONING_OPTIONS = ['醬油', '米酒'];                 // 【待老師確認】
  const SEASONING_NONE = '沒有特別調味';                       // 【待老師確認】
  const SEASONING_OTHER = '其他';                             // + the typed text 【待老師確認】
  // every dish it applies to starts with this list (teacher 11/07)
  const SEASONING_DEFAULT = [SEASONING_NONE];
  const SEASONING_MAX_CHARS = 10;
  const SEASONING_MAX_ITEMS = 6;
  const NO_SEASONING_TYPES = ['fruit', 'beverage'];           // 【待老師確認】
  function seasoningsApply(foodType, category){
    return !NO_SEASONING_TYPES.includes(normalizeFoodType(foodType, category));
  }
  /** A clean seasonings list: strings ≤ 10 chars, deduped, ≤ 6;
   *  沒有特別調味 alone when present. */
  function cleanSeasonings(list){
    const out = [];
    for (const v of Array.isArray(list) ? list : []){
      const t = typeof v === 'string' ? v.trim().replace(/^其他[:：]?/, '') : '';
      if (!t || [...t].length > SEASONING_MAX_CHARS || out.includes(t)) continue;
      out.push(t);
    }
    if (out.includes(SEASONING_NONE)) return [SEASONING_NONE];
    return out.slice(0, SEASONING_MAX_ITEMS);
  }

  /* ---------- scenario questions (teacher 11/01; 2 questions since 11/27) ----------
     Asked after 「完成」 and before saving, in this order, one per page /
     message, in ALL groups with exactly these words (研究助理工作單「對話組
     AI 提問」 — the traditional group asks the same). Do not reword.
     Teacher 11/14: the old questions 3 (調味料) and 4 (烹調方式) were merged
     into question 3; teacher 11/27: question 3 (「除了目前記錄的內容，還有其他
     調味料或烹調方式需要補充或修改嗎？」) is deleted. Old records keep their
     questions and answers (record.scenario.prompts, CSV scenario3 / scenario4);
     new records leave scenario3 and scenario4 empty. */
  // (12/11, teacher) question 1 is asked at the START (before filling in /
  // chatting) and names no 「主菜」: the user taps the dish that has food under it
  const SCENARIO_PROMPTS = [
    '哪一道菜的下面還有其他食物？請點選照片中的菜。',
    '除了目前辨識出的食材，還有其他需要補充的食材嗎？'
  ];
  // labels only for old records (plate / bowl / cup / lunchbox / none)
  const CONTAINER_LABELS = { plate: '盤子', bowl: '碗', cup: '杯子', lunchbox: '便當盒', none: '直接拿' };

  /* ---------- food types (from /api/detect) ---------- */
  const FOOD_TYPES = ['staple', 'protein', 'vegetable', 'soup', 'fruit', 'beverage', 'snack', 'other'];
  const FOOD_TYPE_LABELS = {
    staple: '主食', protein: '蛋白質', vegetable: '蔬菜', soup: '湯品',
    fruit: '水果', beverage: '飲料', snack: '點心', other: '其他'
  };
  // anything else -> 'other'; a beverage category always means foodType beverage
  function normalizeFoodType(v, category){
    if (category === 'beverage') return 'beverage';
    const t = String(v || '').trim().toLowerCase();
    if (!FOOD_TYPES.includes(t)) return 'other';
    // a solid food the AI called a beverage type: keep the category's word
    return t === 'beverage' && category && category !== 'beverage' ? 'other' : t;
  }

  /* ---------- fields that apply to each food type 【待老師確認】 ----------
     A field that doesn't apply is not shown, gets no preset, is saved as
     null with fieldSource 'na', and is not needed for a dish to be filled.
     'count' = the 數量 step (other types get it only when the dish is countable). */
  // (no type has containerType any more — removed 10/22)
  const OTHER_FIELDS = ['size', 'cookingMethod', 'sugar', 'salt'];
  const APPLICABLE = {
    fruit:    ['size', 'count'],                     // 【待老師確認】
    beverage: ['size', 'sugar']                      // 【待老師確認】
    // every other type: size, cooking, sugar, salt (+ count when countable) 【待老師確認】
  };
  /** The five-field keys that apply (no 'count'). */
  function applicableFields(foodType, category){
    const t = normalizeFoodType(foodType, category);
    return (APPLICABLE[t] || OTHER_FIELDS).filter(f => f !== 'count');
  }
  /** Does this type always have a 數量 step (not only when countable)? */
  function alwaysCounted(foodType, category){
    const t = normalizeFoodType(foodType, category);
    return !!(APPLICABLE[t] && APPLICABLE[t].includes('count'));
  }

  // a type that always has a 數量 step (fruit) starts at this many when the
  // photo gave no count (Group A; shown selected, the user can change it)
  const DEFAULT_COUNT = 1; // 【待老師確認】

  /* ---------- defaults per food type 【待老師確認】 ----------
     cookingMethod here is only the fallback when the dish name has no
     cooking word (see cookingFromName). Teacher 11/07: a dish whose name
     has no cooking word starts at 水煮 (DEFAULT_COOKING) — every group,
     including foods added through the scenario questions (鴨肉, 高麗菜). */
  const DEFAULT_COOKING = '水煮';
  const DEFAULTS = {
    staple:    { size: 'M', cookingMethod: DEFAULT_COOKING, sugar: '無糖', salt: '無鹽' },     // 【待老師確認】
    protein:   { size: 'M', cookingMethod: DEFAULT_COOKING, sugar: '無糖', salt: '1/4 茶匙' }, // 【待老師確認】
    vegetable: { size: 'M', cookingMethod: DEFAULT_COOKING, sugar: '無糖', salt: '1/4 茶匙' }, // 【待老師確認】
    soup:      { size: 'M', cookingMethod: DEFAULT_COOKING, sugar: '無糖', salt: '1/4 茶匙' }, // 【待老師確認】
    fruit:     { size: 'M' },                                    // 【待老師確認】 (only size + count apply)
    beverage:  { size: 'M', sugar: '無糖' },                     // 【待老師確認】 (no cooking / salt)
    snack:     { size: 'M', cookingMethod: DEFAULT_COOKING, sugar: '半糖', salt: '無鹽' },     // 【待老師確認】
    other:     { size: 'M', cookingMethod: DEFAULT_COOKING, sugar: '無糖', salt: '1/4 茶匙' }  // 【待老師確認】
  };

  /* ---------- option cards (Group A, one field per page) 【待老師確認】 ----------
     A page shows one group of 3–4 cards; 「其他 ↻」 shows the next group and
     wraps back to the first. The group holding the dish's preset is shown
     first. CARD_GROUPS_BY_TYPE overrides a field for one food type. */
  // A field with at most 6 options shows them all on one page (no 「其他 ↻」);
  // only a longer list (food cooking methods) is split into groups of ≤ 6.
  const MAX_CARDS_PER_PAGE = 6;
  const CARD_GROUPS = {
    size: [['XS', 'S', 'M', 'L', 'XL']],
    cookingMethod: [['炒', '煎', '炸', '蒸', '水煮', '烤'], ['滷', '燉', '燒烤', '生食', '沙拉', '烘焙']],
    cookingMethodBeverage: [['沖泡', '現煮', '現榨', '冰鎮', '熱飲', '調製'], ['不適用']],
    sugar: [['無糖', '微糖(四分之一)', '半糖', '少糖(四分之三)', '全糖']],
    salt: [['無鹽', '1/4 茶匙', '1/2 茶匙', '3/4 茶匙', '1 茶匙']]
  };
  // per food type overrides of a field's cards (only held the container
  // lists, removed 10/22; kept for later per-type lists) 【待老師確認】
  const CARD_GROUPS_BY_TYPE = {};
  /** The card groups for one field of one dish; the group with `current` first. */
  function cardGroups(field, foodType, category, current){
    const t = normalizeFoodType(foodType, category);
    const key = field === 'cookingMethod' && category === 'beverage' ? 'cookingMethodBeverage' : field;
    const own = (CARD_GROUPS_BY_TYPE[t] || {})[field];
    const groups = (((category === 'beverage' && field === 'cookingMethod') ? CARD_GROUPS[key] : (own || CARD_GROUPS[key])) || [[]]).map(g => g.slice());
    // a current value the type's list lacks (e.g. set in the Diary) is still shown
    if (current && !groups.some(g => g.includes(current))){
      const last = groups[groups.length - 1];
      if (last.length < MAX_CARDS_PER_PAGE) last.push(current); else groups.push([current]);
    }
    const i = groups.findIndex(g => g.includes(current));
    return i > 0 ? groups.slice(i).concat(groups.slice(0, i)) : groups;
  }

  /* ---------- cooking word in the dish name -> cooking method ----------
     Longest / most specific first (燒烤 before 烤, 水煮 before 煮). 生 means
     生食 only as a word of its own (生魚片, 生菜 …), not inside 花生 / 生煎. */
  const COOKING_KEYWORDS = [
    ['燒烤', '燒烤'], ['烘焙', '烘焙'], ['沙拉', '沙拉'], ['水煮', '水煮'],
    // 汆燙 / 川燙 = blanched in boiling water -> 水煮 (teacher 10/23) 【待老師確認】
    ['汆燙', '水煮'], ['川燙', '水煮'],
    ['炒', '炒'], ['煎', '煎'], ['炸', '炸'], ['烤', '烤'], ['蒸', '蒸'],
    ['滷', '滷'], ['燉', '燉'], ['煮', '水煮'],
    // a bare 燙 last, so 燙青菜炒肉 is still 炒 (燙麵 / 滾燙 are exceptions)
    ['燙', '水煮']
  ];
  const RAW_WORDS = /生魚片|生菜|生食|生鮮|生吃|涼拌/;
  // words whose cooking character is NOT the cooking method: 炸醬(麵) is a
  // sauce, not fried; 紅燒 is braised, not 燒烤; 烤麩 is a braised gluten dish;
  // 燒賣 is steamed. They are taken out of the name before the keyword search.
  // 【待老師確認】
  // 燙麵 / 燙捲 = hot-water dough (燙麵蒸餃 is 蒸), 滾燙 = just hot (10/23)
  const COOKING_EXCEPTIONS = ['炸醬', '紅燒', '烤麩', '燒賣', '燙麵', '燙捲', '滾燙'];
  const BEVERAGE_KEYWORDS = [['現榨', '現榨'], ['現煮', '現煮'], ['沖泡', '沖泡'], ['冰鎮', '冰鎮'], ['熱', '熱飲'], ['調酒', '調製']];

  function cookingFromName(name, category){
    const n = String(name || '').replace(/\(\d+%\)$/, '');
    if (category === 'beverage'){
      const hit = BEVERAGE_KEYWORDS.find(([k]) => n.includes(k));
      return hit ? hit[1] : '';
    }
    const m = COOKING_EXCEPTIONS.reduce((s, w) => s.split(w).join('·'), n);
    const hit = COOKING_KEYWORDS.find(([k]) => m.includes(k));
    if (hit) return hit[1];
    return RAW_WORDS.test(m) ? '生食' : '';
  }

  /** The default value of every field for one dish: { containerType, size, cookingMethod?, sugar, salt }. */
  function defaultsFor(name, foodType, category){
    const t = normalizeFoodType(foodType, category);
    const d = { ...DEFAULTS[t] };
    const fields = applicableFields(t, category);
    if (fields.includes('cookingMethod')) d.cookingMethod = cookingFromName(name, category) || d.cookingMethod;
    // only the fields that apply get a preset
    Object.keys(d).forEach(k => { if (!d[k] || !fields.includes(k)) delete d[k]; });
    return d;
  }

  /* ---------- food type of a dish that has none (added in the chat) ----------
     A keyword guess from the name; 'other' when nothing fits. */
  const TYPE_WORDS = [
    ['soup', /湯|羹/],
    ['fruit', /蘋果|香蕉|柿|橘|柑|橙|柳丁|葡萄|芭樂|奇異果|鳳梨|芒果|西瓜|哈密瓜|木瓜|草莓|藍莓|櫻桃|水梨|梨子|桃子|水蜜桃|荔枝|龍眼|火龍果|蓮霧|棗|水果/],
    ['snack', /蛋糕|餅乾|布丁|甜甜圈|冰淇淋|巧克力|甜點|點心|鬆餅|蛋塔|麻糬|果凍|洋芋片|雪花冰/],
    ['staple', /飯|麵|粥|吐司|麵包|饅頭|包子|水餃|煎餃|餃|粄條|米粉|冬粉|燒餅|蛋餅|三明治|漢堡|貝果|壽司/],
    ['protein', /雞|鴨|鵝|豬|牛|羊|魚|蝦|蟹|貝|蚵|花枝|魷|肉|排骨|蛋|豆腐|豆干|豆皮|培根|火腿|香腸/],
    ['vegetable', /菜|葉|青江|空心|高麗|花椰|筍|菇|茄子|苦瓜|絲瓜|南瓜|豆芽|四季豆|秋葵|蘿蔔|番茄|小黃瓜|洋蔥|沙拉|甜椒|青椒|彩椒/],
    // starchy vegetables count as a staple only when nothing above matched:
    // 「玉米」「烤地瓜」 → staple, 「玉米炒蔬菜丁」 → vegetable, 「玉米濃湯」 → soup,
    // 「玉米飯」 → staple (飯) (10/23) 【待老師確認】
    ['staple', /地瓜|馬鈴薯|玉米/]
  ];
  function guessFoodType(name, category){
    if (category === 'beverage') return 'beverage';
    // tea leaves (茶葉 / 桑葉茶) are not a vegetable — no regex lookbehind
    // (older iPhone Safari can't parse it)
    const n = String(name || '').replace(/茶葉|葉茶/g, '茶');
    const hit = TYPE_WORDS.find(([, re]) => re.test(n));
    return hit ? hit[0] : 'other';
  }

  /* ---------- portion in grams (teacher 11/14, 11/15) ----------
     A dish may carry detail.portionGrams (an integer, 1–2000 g): typed on
     Group A's 份量 page (「其他（輸入公克）」), written in a food added at a
     scenario question (「鴨肉180克」), or said in the B/C chat. When it is
     there the calorie calculation uses it instead of the grams that
     food type × size would give; detail.size keeps its value. */
  const PORTION_GRAMS_MIN = 1;
  const PORTION_GRAMS_MAX = 2000;
  const validGrams = n => Number.isInteger(n) && n >= PORTION_GRAMS_MIN && n <= PORTION_GRAMS_MAX;
  // 「180克」「50g」「5公克」「180 公克」, with 大概 / 約 before or 左右 after
  const GRAMS_RE = /(大概|大約|約|差不多)?\s*([0-9０-９]{1,5}(?:[.．][0-9０-９]+)?|[零一二兩三四五六七八九十百千]{1,8})\s*(公克|克|grams?|g)(?![a-zA-Z])\s*(左右)?\s*(的)?/gi;
  // 「兩百」「一百五十」「一千二」 -> 200 / 150 / 1200 (spoken amounts); Arabic digits as they are
  const CN_DIGIT = { 零: 0, 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  const CN_UNIT = { 十: 10, 百: 100, 千: 1000 };
  function amountOf(t){
    // (a decimal, 1.5 克: not a whole gram — not read, the text stays as typed)
    if (/[.．]/.test(t)) return NaN;
    if (/^[0-9０-９]+$/.test(t)) return Number(t.replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)));
    let total = 0, digit = null, lastUnit = 1, zero = false;
    for (const c of t){
      if (c === '零'){ zero = true; digit = null; }
      else if (c in CN_DIGIT) digit = CN_DIGIT[c];
      else if (c in CN_UNIT){ total += (digit == null ? 1 : digit) * CN_UNIT[c]; lastUnit = CN_UNIT[c]; digit = null; zero = false; }
      else return NaN;
    }
    // 「一千二」 = 1200, 「兩百五」 = 250 (a trailing digit right after a unit is one
    // unit lower); after 零 it is the digit itself: 「一百零五」 = 105
    if (digit != null) total += lastUnit > 1 && !zero ? digit * (lastUnit / 10) : digit;
    return total;
  }
  /** 「鴨肉180克」 -> { name: '鴨肉', grams: 180, raw: '鴨肉180克' }.
   *  Exactly one gram amount, 1–2000, and a food name left over — otherwise
   *  nothing is read (grams null, name = the text as typed): not sure = no change. */
  // a thousands comma inside a number: 1,500克 -> 1500克
  const joinThousands = t => String(t || '').replace(/([0-9０-９])[,，](?=[0-9０-９]{3})/g, '$1');
  // the amount must start the number: not 「1.5」「一點五」, nor the tail of a longer
  // number (「100500克」, 「2千克」)
  const amountStartsHere = (text, h) => !/[點.．0-9０-９]$/.test(text.slice(0, h.index + h[0].indexOf(h[2])));
  function parseGrams(text){
    const typed = String(text || '').trim();
    const raw = joinThousands(typed);
    const hits = [...raw.matchAll(GRAMS_RE)];
    if (hits.length !== 1) return { name: typed, grams: null, raw: typed };
    const h = hits[0];
    if (!amountStartsHere(raw, h)) return { name: typed, grams: null, raw: typed };
    const grams = amountOf(h[2]);
    if (!validGrams(grams)) return { name: typed, grams: null, raw: typed };
    const name = (raw.slice(0, h.index) + ' ' + raw.slice(h.index + h[0].length))
      .replace(/\s+/g, ' ').replace(/^[\s,，、:：的]+|[\s,，、。:：]+$/g, '').trim();
    if (!name) return { name: typed, grams: null, raw: typed };
    return { name, grams, raw: typed };
  }
  /** (11/17) A scenario food box often holds several foods: 「薑絲5克以及青蔥」
   *  -> ['薑絲5克', '青蔥']. Split at 以及 / 還有 / 和 / 跟 / 及 / 、 / ， / ,
   *  and (11/27) the position words in POSITION_SEPARATORS (上有 / 下方有 / 配 …);
   *  one piece (or nothing to split) -> [the text as it is]. */
  // (11/27) also position words: 「醬燒肉塊上有薑絲下方有滷蛋」 -> 醬燒肉塊 / 薑絲 / 滷蛋
  // (longest first, so 上面還有 is one separator, not 上面 + 還有)
  const POSITION_SEPARATORS = ['上面還有', '上面有', '下面有', '下方有', '底下有', '旁邊有', '裡面有', '上有', '下有', '配'];
  // (加 family) 滷蛋加肉鬆 -> 滷蛋 / 肉鬆: longest first, so 加上 is one separator, not 加 + 上.
  // A 加 word only splits with text on BOTH sides: a leading 「加蛋」 / 「加辣」 stays one word
  // (masked with ADD_MASK in splitFoods; trailing ones leave an empty piece that is dropped).
  const ADD_SEPARATORS = ['加上', '再加', '外加', '加了', '加', '與', '另外', '搭'];
  const ADD_MASK = String.fromCharCode(0xE100);
  const FOOD_SEPARATORS = new RegExp(POSITION_SEPARATORS.concat(ADD_SEPARATORS).join('|') + '|以及|還有|和|跟|及|[、，,]');
  // (11/17) food words whose 和 / 及 is not a separator: 鮭魚和風沙拉, 和牛漢堡, 及第粥
  // (和牛 only as the first word of a food; 及第 not inside 以及 — see splitFoods)
  // (11/27 review) 配 is a separator, but not inside 配菜 / 搭配 / 配方 / 配料
  const SPLIT_PROTECTED = ['和菓子', '和風', '和牛', '和式', '及第', '配菜', '搭配', '配方', '配料', '加州', '加工', '加味', '加熱', '加倍', '加大', '加量', '加碼', '加厚'];
  function splitFoods(text){
    // a thousands comma is part of a number, not a separator: 1,000克 -> 1000克
    const raw = String(text || '').trim().replace(/([0-9０-９])[,，](?=[0-9０-９]{3})/g, '$1');
    // protected words are swapped for placeholders (private-use characters) while splitting
    // 和牛 only at the start or right after a separator (「豬肉和牛肉」 is 豬肉 + 牛肉);
    // 及第 not inside 以及 (「白飯以及第二碗湯」); the others anywhere
    const protectAt = (w, before) => (w === '和牛' ? before === '' || new RegExp('(' + POSITION_SEPARATORS.join('|') + '|以及|還有|和|跟|及|[、，,\\s])$').test(before)
      : w === '及第' ? !/以$/.test(before) : true);
    let masked = raw;
    SPLIT_PROTECTED.forEach((w, i) => {
      let k = masked.indexOf(w);
      while (k >= 0){
        if (protectAt(w, masked.slice(0, k))){
          masked = masked.slice(0, k) + String.fromCharCode(0xE000 + i) + masked.slice(k + w.length);
          k = masked.indexOf(w, k + 1);
        } else k = masked.indexOf(w, k + w.length);
      }
    });
    // a 加 word at the very start (or right after a separator) has no food before it: keep it whole
    masked = masked.replace(new RegExp('(^|' + POSITION_SEPARATORS.concat(ADD_SEPARATORS).join('|') + '|以及|還有|和|跟|及|[、，,\\s])(再加|外加|加上|加了|加)', 'g'),
      (m, lead, w) => lead + w.replace(/加/, ADD_MASK));
    const unmask = t => SPLIT_PROTECTED.reduce((acc, w, i) => acc.split(String.fromCharCode(0xE000 + i)).join(w), t).split(ADD_MASK).join('加');
    const parts = masked.split(FOOD_SEPARATORS).map(x => unmask(x).trim()).filter(Boolean);
    return parts.length > 1 ? parts : (raw ? [raw] : []);
  }
  /** Every gram amount written in a text (the B/C safety net: the AI may
   *  only record grams the user actually said). */
  function gramsIn(text){
    const t = joinThousands(text);
    return [...t.matchAll(GRAMS_RE)]
      .filter(h => amountStartsHere(t, h))
      .map(h => amountOf(h[2]))
      .filter(validGrams);
  }

  return {
    PORTION_GRAMS_MIN, PORTION_GRAMS_MAX, validGrams, parseGrams, gramsIn, splitFoods, SPLIT_PROTECTED, POSITION_SEPARATORS, ADD_SEPARATORS,
    DEFAULT_COUNT, MAX_CARDS_PER_PAGE, OPTIONS, FIELDS, CONTAINER_LABELS, FOOD_TYPES, FOOD_TYPE_LABELS, DEFAULTS, APPLICABLE, CARD_GROUPS, CARD_GROUPS_BY_TYPE, COOKING_KEYWORDS, COOKING_EXCEPTIONS,
    normalizeFoodType, cookingFromName, defaultsFor, applicableFields, alwaysCounted, cardGroups, guessFoodType,
    SEASONING_OPTIONS, SEASONING_NONE, SEASONING_OTHER, SEASONING_DEFAULT, SEASONING_MAX_CHARS, seasoningsApply, cleanSeasonings, DEFAULT_COOKING,
    SCENARIO_PROMPTS
  };
});
