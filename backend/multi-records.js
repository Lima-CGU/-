/**
 * 多模態版（單一組）study data — Firestore collection `multi_meals` ONLY.
 * Never touches the three-group collections (meals / photos) or their CSV.
 *
 *   POST /api/multi/records             { record }   (no photo: the photos are the standardized set)
 *   GET  /api/admin/multi/records       summaries
 *   GET  /api/admin/multi/records/:id   one record
 *   GET  /api/admin/multi/export?format=csv|corrections|json
 */
const MULTI_MEALS = 'multi_meals';
const MAX_BYTES = 900 * 1024;
const MAX_DEPTH = 12;
const MAX_STRING = 5000;
const MAX_ARRAY = 2000;

class BadRequest extends Error {}

function checkValue(v, depth, path){
  if (depth > MAX_DEPTH) throw new BadRequest(`資料太深:${path}`);
  if (typeof v === 'string'){ if (v.length > MAX_STRING) throw new BadRequest(`文字太長:${path}`); return; }
  if (v == null || typeof v === 'number' || typeof v === 'boolean'){
    if (typeof v === 'number' && !Number.isFinite(v)) throw new BadRequest(`數字不正確:${path}`);
    return;
  }
  if (Array.isArray(v)){
    if (v.length > MAX_ARRAY) throw new BadRequest(`陣列太長:${path}`);
    v.forEach((x, i) => {
      if (Array.isArray(x)) throw new BadRequest(`不能有陣列中的陣列:${path}`);
      checkValue(x, depth + 1, `${path}[${i}]`);
    });
    return;
  }
  if (typeof v === 'object'){
    for (const [k, x] of Object.entries(v)){
      if (/^__.*__$/.test(k) || k.length > 80) throw new BadRequest(`欄位名稱不正確:${path}.${k}`);
      checkValue(x, depth + 1, `${path}.${k}`);
    }
    return;
  }
  throw new BadRequest(`型別不正確:${path}`);
}

function validateRecord(r){
  if (!r || typeof r !== 'object' || Array.isArray(r)) throw new BadRequest('缺少 record。');
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(String(r.id || ''))) throw new BadRequest('id 格式不正確。');
  if (r.study !== 'multi') throw new BadRequest('study 必須是 multi。');
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(String(r.pid || ''))) throw new BadRequest('pid 格式不正確。');
  if (r.mealId != null && !/^[A-Za-z0-9_-]{0,20}$/.test(String(r.mealId))) throw new BadRequest('mealId 格式不正確。');
  if (!Array.isArray(r.dishes) || r.dishes.length > 60) throw new BadRequest('dishes 必須是陣列(最多 60)。');
  if (!Array.isArray(r.corrections)) throw new BadRequest('corrections 必須是陣列。');
  checkValue(r, 0, 'record');
  if (Buffer.byteLength(JSON.stringify(r)) > MAX_BYTES) throw new BadRequest('紀錄太大。');
}

async function saveRecord(db, body, { aiModel = null } = {}){
  const record = body && body.record;
  validateRecord(record);
  // the model the backend runs (OPENAI_MODEL) is stamped here, never trusted from the page
  record.aiModel = aiModel;
  const ref = db.collection(MULTI_MEALS).doc(record.id);
  const now = new Date().toISOString();
  return db.runTransaction(async tx => {
    const old = await tx.get(ref);
    const prev = old.exists ? old.data() : null;
    // a re-upload keeps the model stamped at the first upload
    const model = (prev && prev.aiModel) || record.aiModel || null;
    tx.set(ref, { ...record, aiModel: model, receivedAt: now, firstReceivedAt: (prev && prev.firstReceivedAt) || now,
      uploadCount: ((prev && prev.uploadCount) || 0) + 1 });
    return { id: record.id, uploadCount: ((prev && prev.uploadCount) || 0) + 1 };
  });
}

const TEST_PIDS = ['TEST', 'DEVTEST'];
const isPractice = r => r.practice === true || r.mealKind === 'practice';
/* filters: pid, mealId, hideTest (TEST / DEVTEST / no pid), hidePractice (練習餐) */
async function loadRecords(db, { pid, mealId, hideTest = false, hidePractice = false } = {}){
  let q = db.collection(MULTI_MEALS);
  if (pid) q = q.where('pid', '==', pid);
  if (mealId) q = q.where('mealId', '==', mealId);
  const snap = await q.get();
  return snap.docs.map(d => d.data())
    .filter(r => !(hideTest && (!r.pid || TEST_PIDS.includes(r.pid))))
    .filter(r => !(hidePractice && isPractice(r)))
    .sort((a, b) => String(a.times && a.times.savedAt).localeCompare(String(b.times && b.times.savedAt)));
}
async function getRecord(db, id){
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(String(id || ''))) throw new BadRequest('id 格式不正確。');
  const doc = await db.collection(MULTI_MEALS).doc(id).get();
  return doc.exists ? doc.data() : null;
}

const numOr = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const CAT = require('./multi-categories');
const LEFTOVER_CODES = require('./multi-leftover').KEYS;
const OVERTIME_SEC = 300;                 // #9 逾時: a dish over 5 minutes 【待研究助理確認】
const AID_LABEL = { 1: '點選', 2: '語音打字輸入', 3: '對話' };
const MEAL_LABEL = { practice: '練習', A: 'A', B: 'B' };
const secBetween = (a, b) => (a && b ? Math.round((Date.parse(b) - Date.parse(a)) / 100) / 10 : null);
const pidLabel = r => r.pid || 'TEST';
const isV2 = r => Array.isArray(r.draft) || !!r.mealKind;   // 12/17 records (older ones are the earlier design)
/** per-dish timing + #9 逾時: dwell (Aid 1 time on the dish) or first → last correction over OVERTIME_SEC */
function dishTiming(d){
  const editSpanSec = secBetween(d.firstEditAt, d.lastEditAt);
  const dwellSec = numOr(d.dwellSec);
  const overtime = (dwellSec != null && dwellSec > OVERTIME_SEC) || (editSpanSec != null && editSpanSec > OVERTIME_SEC);
  return { editSpanSec, dwellSec, overtime };
}
function summarize(r){
  const t = r.times || {};
  const dishes = r.dishes || [];
  return {
    id: r.id, pid: pidLabel(r), mealId: r.mealId || '', version: isV2(r) ? 'v2' : 'old',
    sessionId: r.sessionId || null, mealKind: r.mealKind || null, mealLabel: r.mealKind ? MEAL_LABEL[r.mealKind] || r.mealKind : '舊版',
    practice: r.practice === true || r.mealKind === 'practice',
    photoId: r.photo && typeof r.photo.id === 'string' ? r.photo.id : null, savedAt: t.savedAt || null,
    totalSec: numOr(t.totalSec), editSec: numOr(t.editSec),
    dishCount: dishes.length, correctionCount: numOr(r.correctionCount) || 0,
    aidSwitchCount: numOr(r.aidSwitchCount) || 0, aidsUsed: Array.isArray(r.aidsUsed) ? r.aidsUsed : [],
    overtimeDishes: dishes.filter(d => dishTiming(d).overtime).length,
    userMessageCount: numOr(r.chat && r.chat.userMessageCount) || 0,
    totalKcal: numOr(r.nutrition && (r.nutrition.totalKcal != null ? r.nutrition.totalKcal : r.nutrition.kcal && r.nutrition.kcal.value)),
    aiModel: r.aiModel || null, appVersion: r.appVersion || null, draftVersion: r.draftVersion || null,
    aiDraftSec: r.aiDraft ? numOr(r.aiDraft.sec) : null, aiDraftRetries: r.aiDraft ? numOr(r.aiDraft.retries) : null,
    editDoneCount: numOr(r.editDoneCount)
  };
}

/* ---------- CSV (own columns; the three-group CSV is untouched) ---------- */
function csvCell(v){
  if (v == null) return '';
  let s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  if (typeof v === 'string' && /^[=+\-@]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function toCsv(head, rows){
  return '\ufeff' + [head.join(','), ...rows.map(r => head.map(h => csvCell(r[h])).join(','))].join('\r\n') + '\r\n';
}
// every row: who, which meal, which draft, which AI model and app version
const base = r => ({
  recordId: r.id, pid: pidLabel(r), sessionId: r.sessionId || '', mealKind: r.mealKind ? MEAL_LABEL[r.mealKind] || r.mealKind : '舊版',
  practice: r.practice === true || r.mealKind === 'practice' ? 1 : 0, photoId: r.photo && r.photo.id, draftVersion: r.draftVersion || '',
  aiModel: r.aiModel || '', appVersion: r.appVersion || ''
});
const BASE_HEAD = ['recordId', 'pid', 'sessionId', 'mealKind', 'practice', 'photoId', 'draftVersion', 'aiModel', 'appVersion'];
const ingNames = list => (list || []).map(i => (typeof i === 'string' ? i : i && i.name)).filter(Boolean).join('、');
const ingFull = list => (list || []).map(i => (typeof i === 'string' ? i : i && (i.amount != null ? `${i.name} ${i.amount}${i.unit || ''}` : i.name))).filter(Boolean).join('、');
const extraOut = e => (e && typeof e === 'object' ? e.text || '' : e || '');

// AI 即時草稿 (12/21): 模型、成功那次的秒數、從開始到草稿出現的秒數、重試次數（舊紀錄＝空白）
const aiDraftCols = r => {
  const a = r.aiDraft && typeof r.aiDraft === 'object' ? r.aiDraft : null;
  if (!a) return { aiDraftMode: '', aiDraftModel: '', aiDraftSec: '', aiDraftTotalSec: '', aiDraftRetries: '' };
  return { aiDraftMode: a.mode || '', aiDraftModel: a.model || '', aiDraftSec: numOr(a.sec) != null ? a.sec : '',
    aiDraftTotalSec: numOr(a.totalSec) != null ? a.totalSec : '', aiDraftRetries: numOr(a.retries) != null ? a.retries : '' };
};
// (a) one row per dish
// 舊紀錄沒有這些欄位 → 空白；沒對到的食材在那一段是空的（位置仍保留，好對回食材）
function ingMatchCols(d){
  const ings = Array.isArray(d.ingredients) ? d.ingredients.filter(i => i && typeof i === 'object') : [];
  if (!ings.some(i => 'matchType' in i || 'foodId' in i)) return { ingredientFoodIds: '', ingredientFoodNames: '', ingredientMatchTypes: '', ingredientMatchVia: '', ingredientKcalSource: '', ingredientKcalAmounts: '' };
  // a 、 inside a value (database names have them) would add a segment → ， so segments stay one per ingredient
  const col = k => { const v = ings.map(i => (i[k] == null ? '' : String(i[k]).replace(/、/g, '，'))); return v.some(Boolean) ? v.join('、') : ''; };
  return { ingredientFoodIds: col('foodId'), ingredientFoodNames: col('foodName'), ingredientMatchTypes: col('matchType'), ingredientMatchVia: col('matchVia'), ingredientKcalSource: col('kcalSource'),
    // 12/21 前測：熱量實際用的量（例如 1 杯 → 240克，依單位換算表）
    ingredientKcalAmounts: (() => { const v = ings.map(i => (i.kcalAmount != null && i.kcalUnit ? `${i.kcalAmount}${i.kcalUnit}` : '')); return v.some(Boolean) ? v.join('、') : ''; })() };
}
// (12/24) 相似食材（自己輸入、資料庫沒有的食材）：每個食材一段；不適用的那一段空白，整道菜都不適用 → 整格空白
function similarCols(d){
  const ings = Array.isArray(d.ingredients) ? d.ingredients.filter(i => i && typeof i === 'object') : [];
  const col = k => { const v = ings.map(i => (i.similar && i.similar[k] != null ? String(i.similar[k]).replace(/、/g, '，') : '')); return v.some(Boolean) ? v.join('、') : ''; };
  return { ingredientSimilarIds: col('foodId'), ingredientSimilarNames: col('foodName'), ingredientSimilarStatus: col('status') };
}
const DISH_HEAD = [...BASE_HEAD, 'savedAt', 'mealEditSec', 'mealTotalSec', 'aidSwitchCount',
  'dishNo', 'origin', 'onPhoto', 'draftName', 'finalName', 'draftIngredients', 'finalIngredients',
  'draftAmount', 'finalAmount', 'finalAmountNumber', 'finalUnit', 'draftCooking', 'finalCooking',
  'draftSweetness', 'finalSweetness', 'leftover', 'oil', 'salt', 'sugar', 'plate', 'ratio', 'notes', 'kcal',
  'aidsUsed', 'correctionCount', 'firstEditAt', 'lastEditAt', 'editSpanSec', 'dwellSec', 'overtime9', 'renameMoreUsed',
  // 12/21: AI 即時草稿（論文 Table 3）＋每個食材自己的量
  'aiDraftMode', 'aiDraftModel', 'aiDraftSec', 'aiDraftTotalSec', 'aiDraftRetries', 'draftIngredientAmounts', 'leftoverGrams', 'leftoverApplied',
  // 12/21: 誰新增了這道菜（Aid、打字／點選／語音／對話）、完成修改次數、這一餐按「完成」的時間
  'addedAid', 'addedVia', 'editDoneCount', 'mealDoneAt',
  // (12/21 階段 4) 食物資料庫對應，每個食材一段，用「、」連接（同 ingredients 的順序）
  'ingredientFoodIds', 'ingredientFoodNames', 'ingredientMatchTypes', 'ingredientMatchVia', 'ingredientKcalSource', 'ingredientKcalAmounts',
  // 12/24: 畫面上的位置（1 = 最上面）、吃了多少的代碼（none／some／half／lots；文字 12/24 改過，分析請用這一欄）、相似食材（ok／none／failed／pending）
  'displayPosition', 'leftoverCode', 'ingredientSimilarIds', 'ingredientSimilarNames', 'ingredientSimilarStatus',
  // 12/28: 受試者自己的修正次數（不算系統自動改的菜名 systemAuto，也不算 netZero）
  'userCorrectionCount',
  // 12/28: 克數（論文 Table 6）和 AI 草稿的熱量；網頁在當時算好存進紀錄，這裡只輸出，舊紀錄空白（不回頭推算）
  'draftGrams', 'draftKcal', 'finalGrams', 'finalEatenGrams', 'draftIngredientGrams', 'finalIngredientGrams', 'gramsStatus'];
const GRAMS_LABEL = { ok: '完整', partial: '有食材換算不了', empty: '沒有食材', pending: '存檔時還沒算完', failed: '資料庫查詢失敗', none: '沒有草稿（使用者新增的菜）' };
const DRAFT_KCAL_LABEL = { partial: '草稿熱量：有食材算不出來', pending: '草稿熱量：存檔時還沒算完', failed: '草稿熱量：查詢失敗' };
const OTHER_UNIT = '用資料庫其他單位的參考重量換算，可能偏高';
function gramsCols(d){
  const s = d.gramsStatus && typeof d.gramsStatus === 'object' ? d.gramsStatus : null;
  if (!s) return {};
  const seg = list => { const v = (Array.isArray(list) ? list : []).map(i => (i && numOr(i.grams) != null ? String(i.grams) : '')); return v.some(Boolean) ? v.join('、') : ''; };
  // the numbers that are not the food's own database weight are named here, never silent
  const which = (list, test) => (Array.isArray(list) ? list : []).map((i, k) => (i && test(i) ? k + 1 : null)).filter(Boolean).join('、');
  const note = (nos, before, after) => (nos ? `${before}第 ${nos} 個食材${after}` : '');
  const byTable = basis => i => i[basis] === 'table' && !i.foodId;
  return { draftGrams: numOr(d.draftGrams), draftKcal: numOr(d.draftKcal), finalGrams: numOr(d.finalGrams), finalEatenGrams: numOr(d.finalEatenGrams),
    draftIngredientGrams: seg(d.draftIngredientGrams), finalIngredientGrams: seg(d.ingredients),
    gramsStatus: [`草稿：${GRAMS_LABEL[s.draft] || s.draft}`, `最終：${GRAMS_LABEL[s.final] || s.final}`, DRAFT_KCAL_LABEL[s.draftKcal],
      note(which(d.draftIngredientGrams, byTable('basis')), '草稿', '沒有對到資料庫，用單位換算表'),
      note(which(d.ingredients, byTable('gramsBasis')), '最終', '沒有對到資料庫，用單位換算表'),
      note(which(d.ingredients, i => i.gramsBasis === 'similar'), '最終', '用相似食材的重量換算'),
      note(which(d.draftIngredientGrams, i => i.otherUnit), '草稿', OTHER_UNIT),
      note(which(d.ingredients, i => i.gramsOtherUnit), '最終', OTHER_UNIT),
      s.draftMatchLimited ? '草稿比對時碰到查詢上限' : '',
      note(which(d.ingredients, i => i.matchNote === 'limited'), '最終', '比對時碰到查詢上限'),
      note(which(d.ingredients, i => i.matchNote === 'failed'), '最終', '比對失敗')].filter(Boolean).join('；') };
}
function toDishCsv(list){
  const rows = [];
  for (const r of list){
    const t = r.times || {};
    for (const d of r.dishes || []){
      const dr = d.draft || {};
      const tm = dishTiming(d);
      rows.push({ ...base(r), savedAt: t.savedAt, mealEditSec: t.editSec != null ? t.editSec : t.correctionSec, mealTotalSec: t.totalSec,
        aidSwitchCount: r.aidSwitchCount,
        dishNo: d.no, origin: d.origin, onPhoto: d.onPhoto ? 1 : 0,
        draftName: d.draft ? dr.name : (d.aiName || ''), finalName: d.name,
        draftIngredients: ingNames(dr.ingredients), finalIngredients: ingFull(d.ingredients),
        draftAmount: d.draft ? dr.amountText : (d.aiAmount != null ? `${d.aiAmount} ${d.aiUnit || ''}` : ''),
        finalAmount: d.amountText, finalAmountNumber: d.amount, finalUnit: d.unit,
        draftCooking: dr.cooking || '', finalCooking: d.cooking,
        draftSweetness: dr.sweetness || '', finalSweetness: d.sweetness || '',
        leftover: d.leftoverText || '', oil: extraOut(d.oil), salt: extraOut(d.salt), sugar: extraOut(d.sugar),
        plate: d.plate || '', ratio: Array.isArray(d.ratio) ? `${(d.ratioParts || []).join(':')} = ${d.ratio.join(':')}` : '',
        notes: (d.notes || []).join('；'), kcal: numOr(d.kcal) != null ? d.kcal : d.nutrition && d.nutrition.kcal,
        aidsUsed: (d.aidsUsed || []).join('+'),
        correctionCount: (r.corrections || []).filter(c => c.dishNo === d.no && !c.netZero).length,
        firstEditAt: d.firstEditAt || '', lastEditAt: d.lastEditAt || '', editSpanSec: tm.editSpanSec, dwellSec: tm.dwellSec,
        overtime9: tm.overtime ? '#9 逾時' : '', renameMoreUsed: d.renameMore === undefined ? '' : (d.renameMore ? 1 : 0),
        ...aiDraftCols(r), draftIngredientAmounts: d.draft ? ingFull(dr.ingredients) : '',
        leftoverGrams: numOr(d.leftoverGrams) != null ? d.leftoverGrams : '', leftoverApplied: d.leftoverGrams == null ? '' : (d.leftoverApplied ? 1 : 0),
        addedAid: d.addedBy && d.addedBy.aid != null ? d.addedBy.aid : '', addedVia: d.addedBy && d.addedBy.via || '',
        ...ingMatchCols(d), ...similarCols(d),
        displayPosition: numOr(d.displayPosition) != null ? d.displayPosition : '', leftoverCode: LEFTOVER_CODES.includes(d.leftover) ? d.leftover : '',
        ...gramsCols(d),
        userCorrectionCount: (r.corrections || []).filter(c => c.dishNo === d.no && !c.netZero && !CAT.isSystemAuto(c)).length,
        editDoneCount: numOr(r.editDoneCount) != null ? r.editDoneCount : '', mealDoneAt: t.doneAt || '' });
    }
  }
  return toCsv(DISH_HEAD, rows);
}

// (b) one row per correction — the 修正紀錄表
const CORR_HEAD = [...BASE_HEAD, 'seq', 'startAt', 'at', 'secFromStart', 'aid', 'aidName', 'via', 'dishNo', 'dishDraftName', 'dishName',
  'field', 'from', 'to', 'infoType', 'biasType', 'hidden', 'confirmed', 'taps', 'netZero', 'renameMoreUsed', 'selectedDishNo', 'selectedDishName',
  // 12/21: 新增／替換／刪除食材與菜色 — 哪個 Aid、打字還是點選、換掉的與新的食材
  'addedAid', 'addedVia', 'ingredientFrom', 'ingredient',
  // (12/21 階段 4) 點選的搜尋畫面按確認時：matchType db/estimate/free、via search/near/browse/free、query、foodId
  'matchType', 'matchVia', 'matchQuery', 'foodId', 'renameScope',
  // 12/28: 需要複查（看不到還是 AI 漏掉）、系統自動改的菜名、用目前規則重新算的論文 Table 4 資訊類型（infoType 欄位維持紀錄裡存的值）
  'needsHiddenCheck', 'systemAuto', 'table4InfoType'];
function toCorrectionsCsv(list){
  const rows = [];
  for (const r of list){
    for (const c of r.corrections || []){
      const cat = c.infoType !== undefined || c.biasType !== undefined ? c : CAT.categorizeV1(c);   // nothing stored → the rules of that time
      rows.push({ ...base(r), seq: c.seq, startAt: c.startAt || c.at, at: c.at, secFromStart: c.t,
        aid: c.aid, aidName: AID_LABEL[c.aid] || (c.method ? `舊版:${c.method}` : ''), via: c.via || c.method,
        dishNo: c.dishNo, dishDraftName: c.dishDraftName || '', dishName: c.dishName, field: c.field, from: c.from, to: c.to,
        infoType: cat.infoType || '', biasType: cat.biasType || '', hidden: c.hidden ? 1 : 0, confirmed: c.confirmed ? 1 : 0,
        taps: c.taps || 1, netZero: c.netZero ? 1 : 0, renameMoreUsed: c.field === 'name' && c.aid === 1 ? (c.moreUsed ? 1 : 0) : '',
        selectedDishNo: c.selectedNo != null ? c.selectedNo : '', selectedDishName: c.selectedName || '',
        addedAid: c.addedAid != null ? c.addedAid : '', addedVia: c.addedVia || '', ingredientFrom: c.ingredientFrom || '', ingredient: c.ingredient || '',
        matchType: c.matchType || '', matchVia: c.matchVia || '', matchQuery: c.matchQuery || '', foodId: c.foodId || '',
        // 改整道菜名 dish ／ 單一食材的菜（菜名和食材一起改）dish+ingredient ／ 改食材 ingredient
        renameScope: c.renameScope || (c.field === 'ingredient-rename' ? 'ingredient' : ''),
        needsHiddenCheck: CAT.needsHiddenCheck(c) ? 1 : 0, systemAuto: CAT.isSystemAuto(c) ? 1 : 0, table4InfoType: CAT.table4InfoType(c) || '' });
    }
  }
  return toCsv(CORR_HEAD, rows);
}

module.exports = { OVERTIME_SEC, TEST_PIDS, dishTiming, MULTI_MEALS, BadRequest, validateRecord, saveRecord, loadRecords, getRecord, summarize, toDishCsv, toCorrectionsCsv, DISH_HEAD, CORR_HEAD };
