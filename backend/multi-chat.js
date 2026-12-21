/**
 * 多模態版（單一組，12/17）AI 修正 — POST /api/multi/chat. Separate from the
 * three-group /api/chat (chat.js is not touched).
 *
 * in  { aid: 2|3, dishes:[{no,name,category,foodType,onPhoto,amount,unit,cooking,ingredients:[{name,amount,unit}],leftover,oil,salt,sugar,plate,notes}],
 *       history:[{role,content}] (≤ 12), message, askedCount (Aid 3 questions already asked this meal) }
 * out { reply, ops:[…], question|null, isClarification, suggestions:[≤3], offTopic, model }
 *
 * Rules enforced HERE (not only in the prompt):
 *  - Aid 2 never asks back; Aid 3 asks at most MAX_QUESTIONS times per meal.
 *  - No number the user did not say: an amount is kept only when that number is
 *    in the user's message (「很鹹」 → level 偏鹹, never 「鹽 1 匙」).
 *  - No hints: a sentence / suggestion naming a food that is neither in the
 *    record nor in anything the user said is removed; a new food / ingredient /
 *    new name must come from the user's own words.
 *  - Composite ratio (composite-dishes.js): numbers the user said → ratio op.
 */
const composite = require('./composite-dishes');

const MAX_QUESTIONS = 2;
const MAX_MESSAGE_CHARS = 500;
const MAX_OPS = 20;
const COOKING = ['炒', '炸', '蒸', '煮', '烤', '滷', '煎', '燉', '生食'];
const COOKING_ALIAS = { 水煮: '煮', 燙: '煮', 汆燙: '煮', 川燙: '煮', 燒烤: '烤', 烘焙: '烤', 沙拉: '生食', 涼拌: '生食', 紅燒: '滷' };
const UNITS = ['碗', '盤', '杯', '份', '個', '顆', '片', '隻', '條', '克', '匙'];
const UNIT_ALIAS = { 塊: '個', 粒: '顆', 茶匙: '匙', 湯匙: '匙', 公克: '克', g: '克' };
const LEFTOVER = ['none', 'some', 'half', 'lots'];
const LEVELS = { salt: ['偏鹹', '偏淡'], sugar: ['偏甜', '不甜'], oil: ['偏油', '少油'] };
const PLATE = ['比較大', '比較小'];
const SWEETNESS = ['無糖', '微糖', '半糖', '全糖'];
const sweetSaid = (v, text) => text.includes(v) || (v === '無糖' && /不加糖|沒加糖|沒有加糖|沒放糖/.test(text)) || (v === '微糖' && /少糖/.test(text));
const OFF_TOPIC_REPLY = '我只能協助記錄這一餐吃了什麼喔～請告訴我哪裡要修改。';

const SYSTEM_PROMPT = `你是飲食紀錄的修正助手。使用者正在修正一份 AI 草稿（一餐的菜色清單）。只根據使用者說的話更新紀錄。
繁體中文、口語、簡短（最多 2 行）。只回 JSON。

紀錄每道菜的欄位：name 菜名、ingredients 食材（最多 3 樣，每樣有自己的量＋單位，例如「番茄 1 份、蛋 1 顆」）、cooking 烹調、sweetness 飲料甜度（無糖／微糖／半糖／全糖）、leftover 剩多少、oil/salt/sugar 油鹽糖、plate 盤子大小、notes 備註。

規則：
1. 只做使用者明確說的修改。沒提到的欄位不要動。
2. 不能自己猜數字：使用者沒說數字，就不要填數字。「很鹹」只記 level 偏鹹，不能換成「鹽 1 匙」；「吃很多」不能變成 2 份。
3. 不能主動提示答案：不要主動問或說出使用者沒提過的食物（例如不能問「這道菜下面是不是還有東西」「裡面有沒有包東西」）。追問只能問使用者自己提到但不清楚的事。
4. 隱藏食物：使用者說某道菜「裡面包／夾／裡面有」某食物 → addIngredient 到那道菜（例如「蛋餅裡包玉米」→ 蛋餅加食材玉米；可以 rename 成使用者說的組合名稱，但只有使用者說出名稱時）。在某道菜「下面／旁邊／另外」的食物 → addDish 新的一道菜。
5. 剩多少：「剩一些」some、「剩一半／吃一半」half、「剩很多」lots、「全吃完」none → leftover。吃之前的量（盤上本來有多少）才改食材的量（ingredientAmount）。
6. 量：每個食材各自的量用 ingredientAmount（例如「蛋 2 顆」）。只有一個食材的菜（例如白飯），說整道菜的量（「白飯半碗」）就改那個食材。食材的單位只能用：克 份 個 片 顆 碗 杯 隻 條。烹調只能用：炒 炸 蒸 煮 烤 滷 煎 燉 生食。
7. 盤子／碗的大小（「盤子比較大」）→ plate：比較大／比較小，不要改量。
8. 組合菜比例：使用者說「2:1:1」之類的數字比例時，照順序放 ratio（不要自己算）；沒有數字就不要填。
9. 跟這一餐紀錄無關的話題 → offTopic true，ops 空的。
10. 不要說熱量、營養、健康建議，不要說「已存檔」。
11. 換食材：「豆干改成杏鮑菇」「不是豆干是杏鮑菇」→ replaceIngredient（拿掉豆干、加上杏鮑菇），不要只加上新的。「沒有豆干」「拿掉豆干」→ removeIngredient。
12. 「沒有了」「沒了」「好了」「完成」「就這樣」是「沒有要再修改了」，不是「吃完了」：不要改 leftover，ops 空的。只有使用者說「吃完」「吃光」「都吃了」才是 leftover none。
13. 使用者可能中英混合（egg＝蛋、tomato＝番茄、rice＝飯、ingredients＝食材、cabbage＝高麗菜…），要聽得懂。只是在確認紀錄裡已經有的東西（例如「番茄炒egg的 ingredients 有雞蛋及番茄」）時，ops 空的，reply 說「食材是番茄、蛋，不用改」這樣一句；雞蛋＝蛋、蕃茄＝番茄，不要重複加。

ops 格式（no＝菜的編號）：
{"op":"rename","no":1,"name":"…"}
{"op":"amount","no":1,"amount":1,"unit":"碗"}   （只用在只有一個食材的菜）
{"op":"cooking","no":1,"cooking":"炒"}
{"op":"leftover","no":1,"leftover":"half"}
{"op":"level","no":1,"field":"salt","level":"偏鹹"}   （salt: 偏鹹/偏淡；sugar: 偏甜/不甜；oil: 偏油/少油）
{"op":"extra","no":1,"field":"sugar","amount":1,"unit":"匙"}   （使用者說了數字才用）
{"op":"addIngredient","no":1,"name":"玉米","amount":null,"unit":null}
{"op":"ingredientAmount","no":1,"name":"玉米","amount":2,"unit":"份"}
{"op":"replaceIngredient","no":1,"from":"豆干","name":"杏鮑菇","amount":null,"unit":null}
{"op":"removeIngredient","no":1,"name":"豆干"}
{"op":"ratio","no":1,"ratio":[2,1,1]}
{"op":"addDish","name":"布丁","category":"food","amount":1,"unit":"個","cooking":null}
{"op":"plate","no":1,"plate":"比較大"}
{"op":"sweetness","no":6,"sweetness":"微糖"}   （只有飲料，使用者說了甜度才用）
{"op":"note","no":1,"note":"…"}

輸出：{"reply":"一句確認","ops":[],"question":null,"offTopic":false,"suggestions":[]}`;

const AID2_PROMPT = `模式：語音打字輸入（不追問）。question 一律 null，suggestions 一律空的。聽不懂就 ops 空的、reply 說「沒有聽懂，請再說一次」。reply 只用一句話說填了什麼。`;
const AID3_PROMPT = `模式：對話。使用者的話不清楚時，可以用 question 問「一個」具體問題（只能問使用者自己提到的東西；例如「你說的高麗菜是第 5 道嗎？」「大約剩多少呢？」），這時 ops 只放確定的部分。不要問使用者沒提到的食物。`;
const SUGGEST_PROMPT = `另外給 suggestions：最多 3 個使用者接下來可能想說的短句（每個 ≤ 10 字），只能用目前紀錄裡已有的菜名／食材，或一般說法（剩一些、比較鹹、是炒的、沒有了）。不能出現紀錄裡沒有的食物，不能有數字。`;

/* ---------- numbers the user said ---------- */
const CN = { 零: 0, 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
function cnNumber(s){
  if (s === '十') return 10;
  if (/^十[一二三四五六七八九]$/.test(s)) return 10 + CN[s[1]];
  if (/^[一二兩三四五六七八九]十$/.test(s)) return CN[s[0]] * 10;
  if (/^[一二兩三四五六七八九]十[一二三四五六七八九]$/.test(s)) return CN[s[0]] * 10 + CN[s[2]];
  return s.length === 1 && CN[s] != null ? CN[s] : null;
}
// words whose Chinese numeral is not a quantity (一些, 四季豆, 三色, 第 5 道 …) and 剩一半 / 吃一半 (= leftover)
const NOT_A_NUMBER = /一些|一點|一下|一樣|一起|一直|一定|一般|一共|四季|三色|五花|五香|七分熟|十足|[剩吃]了?一半|一半|第\s*[\d一二兩三四五六七八九十]+\s*道?/g;
const UNIT_RE = '(茶匙|湯匙|公克|[碗盤杯份個顆片隻條匙克塊粒g])';
function normDigits(text){
  return String(text || '').replace(/[０-９．]/g, c => c === '．' ? '.' : String.fromCharCode(c.charCodeAt(0) - 0xfee0));
}
/** Every quantity in the text: [{ n, unit|null }] (半碗 = 0.5 碗, 一碗半 = 1.5 碗, 1.5, 三, 十二 …). */
function quantitiesIn(text){
  const t = normDigits(text).replace(NOT_A_NUMBER, m => ' '.repeat(m.length));
  const out = [];
  const re = new RegExp('(\\d+(?:\\.\\d+)?|[一二兩三四五六七八九十]{1,3})\\s*' + UNIT_RE + '?(半)?', 'g');
  for (const m of t.matchAll(re)){
    const n = /\d/.test(m[1]) ? Number(m[1]) : cnNumber(m[1]);
    if (n == null) continue;
    const unit = m[2] ? (UNIT_ALIAS[m[2]] || m[2]) : null;
    out.push({ n: m[3] && unit ? n + 0.5 : n, unit });
  }
  for (const m of t.matchAll(new RegExp('半\\s*' + UNIT_RE, 'g'))) out.push({ n: 0.5, unit: UNIT_ALIAS[m[1]] || m[1] });
  return out;
}
function numbersIn(text){ return new Set(quantitiesIn(text).map(q => q.n)); }
const same = (a, b) => Math.abs(a - b) < 1e-6;
const said = (value, text) => typeof value === 'number' && Number.isFinite(value) && quantitiesIn(text).some(q => same(q.n, value));
/** value said together with this unit (or with no unit at all when the unit is the dish's current one) */
const saidWithUnit = (value, unit, text, currentUnit) => quantitiesIn(text).some(q => same(q.n, value) && (q.unit === unit || (!q.unit && unit === currentUnit)));
/** value said in the same clause as the seasoning word (鹽 / 糖 / 油) */
const EXTRA_WORD = { salt: '鹽', sugar: '糖', oil: '油' };
const saidFor = (value, field, text) => normDigits(text).split(/[，,。；;！!？?\n]/).some(c => c.includes(EXTRA_WORD[field]) && said(value, c));
/** a sentence with a number the user did not say (digits, 一匙, 兩碗 …) */
function hasUnsaidNumber(sentence, text){
  const qs = quantitiesIn(sentence).filter(q => q.unit || /\d/.test(sentence));
  const fields = Object.keys(EXTRA_WORD).filter(f => sentence.includes(EXTRA_WORD[f]));
  return qs.some(q => !said(q.n, text) || fields.some(f => !saidFor(q.n, f, text)));
}

/* ---------- hint guard ---------- */
const clean = s => String(s || '').replace(/\s+/g, '').trim();
/** Food names in `text` that are in neither the record nor the user's words. */
function leakedFoods(text, allowedText, foodNames){
  const t = clean(text);
  if (!t) return [];
  return foodNames.filter(n => n.length >= 2 && t.includes(n) && !allowedText.includes(n));
}
// hint phrasing (下面還有東西嗎 / 裡面有包肉嗎) — allowed only when the user used that word in this message
const HINT_WORDS = ['下面', '底下', '下方', '裡面', '裡頭', '包', '夾', '藏', '看不到', '沒拍到', '別的', '其他東西', '還有'];
const hintsIn = (s, message) => HINT_WORDS.some(w => s.includes(w) && !message.includes(w)) || /肉|蛋|菜|豆/.test(s) && /還有|有沒有|是不是/.test(s) && !/還有|有沒有|是不是/.test(message);
const isQuestion = s => /[？?]\s*$|[嗎呢]\s*[。]?\s*$/.test(s.trim());
const sentences = text => String(text || '').split(/(?<=[。！？!?\n])/).map(s => s).filter(s => s.trim());
function dropLeakySentences(text, allowedText, foodNames, message = ''){
  return sentences(text).filter(p => !leakedFoods(p, allowedText, foodNames).length && !hintsIn(p, message) && !hasUnsaidNumber(p, message)).join('').trim();
}

/* ---------- 「沒有了／好了／完成」= 沒有要再修改（不是吃完） ---------- */
const DONE_RE = /^(那就|那|嗯|好的?[，,]?)?(沒有|沒|沒有要(再)?(修)?改的?|不用(再)?(修)?改|不用|不需要|好|完成|完成修改|就這樣|就這些|都對|都正確|正確|可以|結束|ok|okay|done|no|nothing)$/i;
const isDoneIntent = text => DONE_RE.test(String(text || '').replace(/[\s。．.!！～~，,、?？]/g, '').replace(/[了啦喔哦呢囉吧耶]+$/, ''));
const DONE_REPLY = { 2: '沒有要改的話，請按下方「完成修改」。', 3: '要完成修改嗎？' };
// 吃完 only when the user said eaten-up words (never from 沒有了 / 好了)
const ATE_ALL_RE = /吃完|吃光|吃乾淨|都吃了|全部吃|全吃|喝完|喝光|沒剩|一點都沒剩|ate all|finished/i;
// the same ingredient under another name: never added twice (雞蛋 = 蛋, 蕃茄 = 番茄 …)
const SYNONYMS = { 雞蛋: '蛋', 蛋: '蛋', egg: '蛋', 蕃茄: '番茄', 西紅柿: '番茄', tomato: '番茄', 高麗菜: '高麗菜', 包心菜: '高麗菜', 甘藍: '高麗菜', cabbage: '高麗菜' };
const sameFood = (a, b) => { const n = x => { const t = String(x || '').trim().toLowerCase(); return SYNONYMS[t] || t.replace(/蕃/g, '番'); }; return n(a) === n(b); };
// 「豆干改成杏鮑菇」「不是豆干是杏鮑菇」: the user replaces an ingredient
function replacedIn(message, from, to){
  const m = clean(message), f = escRe(clean(from)), t = escRe(clean(to));
  return new RegExp(`${f}(要|應該)?(改成|換成|改為|換為|應該是|其實是|是錯的[，,]?是)${t}`).test(m) || new RegExp(`不是${f}[，,]?(而)?是${t}`).test(m);
}
const escRe = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/* ---------- request ---------- */
// one normalized list → names + amounts stay index-aligned
function ingLists(list){
  const ings = (Array.isArray(list) ? list : []).slice(0, 8)
    .map(i => (typeof i === 'string' ? { name: i } : i && typeof i === 'object' ? i : {}))
    .map(i => ({ name: typeof i.name === 'string' ? i.name.slice(0, 20) : '', amount: i.amount, unit: i.unit }))
    .filter(i => i.name);
  return { ingredients: ings.map(i => i.name),
    ingAmounts: ings.map(i => (typeof i.amount === 'number' && Number.isFinite(i.amount) ? `${i.amount} ${String(i.unit || '').slice(0, 2)}`.trim() : '')) };
}
function parseRequest(b){
  if (!b || typeof b !== 'object') return { error: '缺少內容。' };
  const aid = b.aid === 3 ? 3 : b.aid === 2 ? 2 : null;
  if (!aid) return { error: 'aid 必須是 2 或 3。' };
  const message = String(b.message || '').slice(0, MAX_MESSAGE_CHARS).trim();
  if (!message) return { error: '缺少訊息。' };
  const dishes = (Array.isArray(b.dishes) ? b.dishes : []).slice(0, 40).map(d => ({
    no: Number(d.no), name: String(d.name || '').slice(0, 40), category: d.category === 'beverage' ? 'beverage' : 'food',
    amount: typeof d.amount === 'number' ? d.amount : null, unit: typeof d.unit === 'string' ? d.unit.slice(0, 4) : null,
    cooking: typeof d.cooking === 'string' ? d.cooking.slice(0, 6) : null,
    ...ingLists(d.ingredients),
    leftover: LEFTOVER.includes(d.leftover) ? d.leftover : null,
    salt: typeof d.salt === 'string' ? d.salt.slice(0, 20) : '', sugar: typeof d.sugar === 'string' ? d.sugar.slice(0, 20) : '',
    oil: typeof d.oil === 'string' ? d.oil.slice(0, 20) : '', sweetness: SWEETNESS.includes(d.sweetness) ? d.sweetness : '', plate: typeof d.plate === 'string' ? d.plate.slice(0, 6) : '',
    onPhoto: d.onPhoto !== false
  })).filter(d => Number.isInteger(d.no) && d.no > 0 && d.name);
  const history = (Array.isArray(b.history) ? b.history : []).slice(-12)
    .filter(h => h && (h.role === 'user' || h.role === 'assistant') && typeof h.content === 'string')
    .map(h => ({ role: h.role, content: h.content.slice(0, MAX_MESSAGE_CHARS) }));
  const askedCount = Number.isInteger(b.askedCount) && b.askedCount >= 0 ? b.askedCount : 0;
  // (12/20) the dish the participant selected on the photo / list (optional)
  const selected = Number.isInteger(b.selected) && dishes.some(d => d.no === b.selected) ? b.selected : null;
  return { aid, message, dishes, history, askedCount, selected, noDoneIntent: b.noDoneIntent === true };
}
const LEFT_TEXT = { none: '全吃完', some: '剩一些', half: '剩一半', lots: '剩很多' };
function describe(d){
  const ings = d.ingredients.map((n, i) => (d.ingAmounts && d.ingAmounts[i] ? `${n} ${d.ingAmounts[i]}` : `${n}（量未填）`));
  const parts = [`第 ${d.no} 道：${d.name}`, `食材 ${ings.join('、') || '—'}`];
  if (d.category !== 'beverage') parts.push(`烹調 ${d.cooking || '—'}`);
  else parts.push(`甜度 ${d.sweetness || '未填'}`);
  if (d.leftover) parts.push(LEFT_TEXT[d.leftover]);
  ['oil', 'salt', 'sugar'].forEach(k => { if (d[k]) parts.push(`${{ oil: '油', salt: '鹽', sugar: '糖' }[k]} ${d[k]}`); });
  if (d.plate) parts.push(`盤子${d.plate}`);
  if (!d.onPhoto) parts.push('（使用者補充）');
  return parts.join('，');
}
function buildMessages(req){
  const canAsk = req.aid === 3 && req.askedCount < MAX_QUESTIONS;
  return [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'system', content: req.aid === 2 ? AID2_PROMPT : canAsk ? AID3_PROMPT : `${AID3_PROMPT}\n這一餐已經問過 ${MAX_QUESTIONS} 題，不能再問，question 一律 null。` },
    { role: 'system', content: SUGGEST_PROMPT },
    { role: 'system', content: `目前紀錄：\n${req.dishes.map(describe).join('\n') || '（沒有菜）'}` },
    ...(req.selected != null ? [{ role: 'system', content: `使用者目前選定了第 ${req.selected} 道：${(req.dishes.find(d => d.no === req.selected) || {}).name}。使用者的話沒有指明是哪一道菜時，修改的對象就是這道（ops 的 no 用 ${req.selected}）；句子裡明確講了別道菜（菜名或編號）時，以句子為準。選定這道菜不代表使用者說了任何內容：沒說的欄位不要動、不要猜數字。` }] : []),
    ...req.history,
    { role: 'user', content: req.message }
  ];
}

/* ---------- validation ---------- */
const str = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, '').trim().slice(0, max) : '');
const unitOf = u => { const s = str(u, 4); const v = UNIT_ALIAS[s] || s; return UNITS.includes(v) ? v : null; };
// a food ingredient's own unit (克 份 個 片 顆 碗 杯 隻 條; 盤 → 份; never 匙)
const ING_UNITS = ['克', '份', '個', '片', '顆', '碗', '杯', '隻', '條'];
const ingUnitOf = u => { const v = unitOf(u) || (str(u, 2) === '盤' ? '份' : null); const w = v === '盤' ? '份' : v; return ING_UNITS.includes(w) ? w : null; };
const cookingOf = c => { const s = str(c, 4); const v = COOKING_ALIAS[s] || s; return COOKING.includes(v) ? v : null; };

function validate(parsed, req, foodNames = []){
  const p = parsed && typeof parsed === 'object' ? parsed : {};
  const byNo = new Map(req.dishes.map(d => [d.no, d]));
  const userText = [req.message, ...req.history.filter(h => h.role === 'user').map(h => h.content)].join('\n');
  const recordText = req.dishes.map(d => [d.name, ...d.ingredients].join('|')).join('|');
  const allowed = clean(`${recordText}|${userText}`);
  // a new name / food must be the user's own words in THIS message (no bigram overlap: 「炒高麗菜綠豆芽」 ≠ 「高麗菜是炒的」)
  const fromUser = name => !!clean(name) && clean(req.message).includes(clean(name));
  if (p.offTopic === true){
    return { reply: OFF_TOPIC_REPLY, ops: [], question: null, isClarification: false, suggestions: [], offTopic: true, dropped: [] };
  }
  const ops = [];
  const dropped = [];
  let whichIngredient = null;   // a whole-dish amount for a dish with several ingredients
  const num = (v, opName) => {
    if (v == null) return null;
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0 || n > 2000) return null;
    if (!said(n, req.message)){ dropped.push({ op: opName, reason: 'number-not-said', value: n }); return null; }
    return n;
  };
  for (const o of (Array.isArray(p.ops) ? p.ops : []).slice(0, MAX_OPS)){
    if (!o || typeof o !== 'object') continue;
    // no dish named in the op: the selected dish (not for a new dish)
    const oNo = o.no == null || o.no === '' ? (o.op === 'addDish' ? null : req.selected) : Number(o.no);
    const d = byNo.get(oNo);
    switch (o.op){
      case 'rename': {
        const name = str(o.name, 40);
        if (!d || !name || name === d.name) break;
        if (!fromUser(name)){ dropped.push({ op: 'rename', reason: 'not-said', name }); break; }
        ops.push({ op: 'rename', no: d.no, name });
        break;
      }
      case 'amount': {
        // (12/21) 整道菜的量 = 只有一個食材時，那個食材的量；多食材的菜不知道是哪個食材 → 不改（Aid 3 會問）
        if (!d) break;
        const ingUnit = d.ingredients.length === 1 && d.ingAmounts && d.ingAmounts[0] ? d.ingAmounts[0].split(' ')[1] || null : null;
        const unit = ingUnitOf(o.unit) || ingUnit;
        const amount = num(o.amount, 'amount');
        if (amount == null || !unit) break;
        if (d.ingredients.length !== 1){ dropped.push({ op: 'amount', reason: 'which-ingredient', value: amount, unit }); whichIngredient = whichIngredient || d; break; }
        if (saidWithUnit(amount, unit, req.message, ingUnit)) ops.push({ op: 'amount', no: d.no, amount, unit });
        else dropped.push({ op: 'amount', reason: 'unit-not-said', value: amount, unit });
        break;
      }
      case 'cooking': {
        const c = cookingOf(o.cooking);
        if (d && c && d.category !== 'beverage') ops.push({ op: 'cooking', no: d.no, cooking: c });
        break;
      }
      case 'leftover':
        if (d && LEFTOVER.includes(o.leftover)){
          if (o.leftover === 'none' && !ATE_ALL_RE.test(req.message)){ dropped.push({ op: 'leftover', reason: 'not-ate-all', value: 'none' }); break; }
          ops.push({ op: 'leftover', no: d.no, leftover: o.leftover });
        }
        break;
      case 'level':
        if (d && LEVELS[o.field] && LEVELS[o.field].includes(o.level)) ops.push({ op: 'level', no: d.no, field: o.field, level: o.level });
        break;
      case 'extra': {
        const amount = num(o.amount, 'extra');
        const unit = o.unit === '克' || o.unit === '公克' ? '克' : '匙';
        if (d && LEVELS[o.field] && amount != null){
          if (saidFor(amount, o.field, req.message)) ops.push({ op: 'extra', no: d.no, field: o.field, amount, unit });
          else dropped.push({ op: 'extra', reason: 'not-said-for-field', value: amount, field: o.field });
        }
        break;
      }
      case 'addIngredient': case 'replaceIngredient': {
        const name = str(o.name, 20);
        if (!name) break;
        // 「豆干改成杏鮑菇」: the ingredient being replaced (the op's from, or one the user named before 改成)
        let from = o.op === 'replaceIngredient' ? str(o.from, 20) : '';
        let host = d;
        const hasIng = (x, n) => x && x.ingredients.some(i => i === n);
        if (from && !hasIng(host, from)){ const hs = req.dishes.filter(x => hasIng(x, from)); host = hs.length === 1 ? hs[0] : null; }
        if (!from && host){ const f = host.ingredients.find(i => replacedIn(req.message, i, name)); if (f) from = f; }
        if (!host){ dropped.push({ op: o.op, reason: from ? 'from-not-found' : 'no-dish', name, from }); break; }
        if (host.ingredients.some(i => sameFood(i, name) && i !== from)){ dropped.push({ op: o.op, reason: 'already-there', name }); break; }
        if (!fromUser(name)){ dropped.push({ op: o.op, reason: 'not-said', name }); break; }
        const amount = num(o.amount, o.op);
        const unit = amount != null ? ingUnitOf(o.unit) : null;
        if (from && hasIng(host, from)){
          if (!clean(req.message).includes(clean(from))){ dropped.push({ op: 'replaceIngredient', reason: 'from-not-said', name, from }); break; }
          ops.push({ op: 'replaceIngredient', no: host.no, from, name, amount: unit ? amount : null, unit });
        } else if (o.op === 'addIngredient') ops.push({ op: 'addIngredient', no: host.no, name, amount: unit ? amount : null, unit });
        else dropped.push({ op: o.op, reason: 'from-not-found', name, from });
        break;
      }
      case 'removeIngredient': {
        const name = str(o.name, 20);
        let host = d && d.ingredients.includes(name) ? d : null;
        if (!host){ const hs = req.dishes.filter(x => x.ingredients.includes(name)); host = hs.length === 1 ? hs[0] : null; }
        if (!host) break;
        if (!clean(req.message).includes(clean(name))){ dropped.push({ op: 'removeIngredient', reason: 'not-said', name }); break; }
        ops.push({ op: 'removeIngredient', no: host.no, name });
        break;
      }
      case 'ingredientAmount': {
        const name = str(o.name, 20);
        const amount = num(o.amount, 'ingredientAmount');
        const unit = ingUnitOf(o.unit);
        if (d && d.ingredients.includes(name) && amount != null && unit && saidWithUnit(amount, unit, req.message, null)) ops.push({ op: 'ingredientAmount', no: d.no, name, amount, unit });
        break;
      }
      case 'addDish': {
        const name = str(o.name, 40);
        if (!name) break;
        if (!fromUser(name)){ dropped.push({ op: 'addDish', reason: 'not-said', name }); break; }
        const amount = num(o.amount, 'addDish');
        const unit = amount != null ? ingUnitOf(o.unit) : null;
        ops.push({ op: 'addDish', name, category: o.category === 'beverage' ? 'beverage' : 'food',
          amount: unit ? amount : null, unit, cooking: cookingOf(o.cooking) });
        break;
      }
      case 'sweetness':
        if (d && d.category === 'beverage' && SWEETNESS.includes(o.sweetness)){
          if (sweetSaid(o.sweetness, req.message)) ops.push({ op: 'sweetness', no: d.no, sweetness: o.sweetness });
          else dropped.push({ op: 'sweetness', reason: 'not-said', value: o.sweetness });
        }
        break;
      case 'plate':
        if (d && PLATE.includes(o.plate)) ops.push({ op: 'plate', no: d.no, plate: o.plate });
        break;
      case 'note': {
        const note = str(o.note, 60);
        if (d && note && !leakedFoods(note, allowed, foodNames).length && !hintsIn(note, req.message) && !hasUnsaidNumber(note, req.message)) ops.push({ op: 'note', no: d.no, note });
        break;
      }
      default: break;
    }
  }
  // composite ratio: only numbers the user said (composite-dishes.js), never the model's arithmetic
  let ratioAsk = null;
  const ratioTargets = req.dishes.filter(d => d.ingredients.length >= 2 && (d.ingredients.some(i => req.message.includes(i)) || req.message.includes(d.name)));
  const selDish = req.selected != null ? req.dishes.find(d => d.no === req.selected && d.ingredients.length >= 2) : null;
  const comp = ratioTargets.length === 1 ? ratioTargets[0] : (!ratioTargets.length && selDish ? selDish : null);
  const parts = comp ? (composite.compositeFor(comp.name) || { parts: comp.ingredients }).parts : null;
  const parsedRatio = comp ? composite.parseRatio(req.message, parts) : null;
  const opsNoRatio = ops.filter(o => o.op !== 'ratio');
  if (parsedRatio && parsedRatio.ratio) opsNoRatio.push({ op: 'ratio', no: comp.no, parts, ratio: parsedRatio.ratio });
  else if (parsedRatio && parsedRatio.vague && !/剩|吃/.test(req.message)) ratioAsk = comp;   // 剩一半 = leftover, not a ratio

  const canAsk = req.aid === 3 && req.askedCount < MAX_QUESTIONS;
  // one question at most, and only in Aid 3 while questions remain; a question hidden in reply counts as the question
  const firstQ = t => sentences(t).find(isQuestion) || '';
  let replyParts = sentences(dropLeakySentences(str(p.reply, 200), allowed, foodNames, req.message))
    .filter(s => !/熱量|kcal|大卡|蛋白質|脂肪|醣|碳水|鈉|已存檔|記錄完成|記錄好了/.test(s));
  let question = canAsk ? firstQ(dropLeakySentences(str(p.question, 120), allowed, foodNames, req.message)) : '';
  if (canAsk && !question) question = replyParts.find(isQuestion) || '';
  if (canAsk && !question && whichIngredient && !opsNoRatio.length) question = `${whichIngredient.name}的${whichIngredient.ingredients.join('、')}，要改哪一個的量呢？`;
  if (canAsk && !question && ratioAsk && !opsNoRatio.length) question = `${ratioAsk.name}的${parts.join('、')}大約是幾比幾呢？（例如 2:1:1）`;
  replyParts = replyParts.filter(s => !isQuestion(s));
  let reply = replyParts.join('').trim();
  if (!question && whichIngredient && !opsNoRatio.length) reply = `請說是哪個食材要改（${whichIngredient.ingredients.join('、')}）。`;
  question = question.trim();
  if (question) reply = reply ? `${reply}\n${question}` : question;
  const suggestions = (req.aid === 3 && Array.isArray(p.suggestions) ? p.suggestions : [])
    .map(s => str(s, 20)).filter(s => s && s.length <= 10 && !/\d|[一二兩三四五六七八九十]\s*[碗盤杯份個顆片隻條匙克]/.test(s)
      && !leakedFoods(s, allowed, foodNames).length && !hintsIn(s, '') && !isQuestion(s) && !/熱量|kcal|健康|營養/.test(s))
    .filter((s, i, a) => a.indexOf(s) === i).slice(0, 3);
  // dedupe: a replaced / removed ingredient is not also added or changed in the same answer
  return { reply, ops: opsNoRatio, question: question || null, isClarification: !!question, suggestions, offTopic: false, dropped };
}

async function chat(body, askAI, { foodNames = [], model = null } = {}){
  const req = parseRequest(body);
  if (req.error) return { httpStatus: 400, error: req.error };
  // 「沒有了／好了／完成」(also a suggestion button): no AI call, never a leftover change — ask to finish
  if (!req.noDoneIntent && isDoneIntent(req.message)){
    return { httpStatus: 200, reply: DONE_REPLY[req.aid], ops: [], question: null, isClarification: false, suggestions: [], offTopic: false, dropped: [], doneIntent: true, model };
  }
  const parsed = await askAI(buildMessages(req));
  return { httpStatus: 200, ...validate(parsed, req, foodNames), model };
}

module.exports = { isDoneIntent, sameFood, replacedIn, chat, parseRequest, buildMessages, validate, numbersIn, quantitiesIn, said, saidWithUnit, hintsIn, isQuestion, leakedFoods, COOKING, UNITS, MAX_QUESTIONS, OFF_TOPIC_REPLY };
