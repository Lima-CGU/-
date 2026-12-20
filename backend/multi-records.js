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
    tx.set(ref, { ...record, receivedAt: now, firstReceivedAt: (prev && prev.firstReceivedAt) || now,
      uploadCount: ((prev && prev.uploadCount) || 0) + 1 });
    return { id: record.id, uploadCount: ((prev && prev.uploadCount) || 0) + 1 };
  });
}

async function loadRecords(db, { pid, mealId } = {}){
  let q = db.collection(MULTI_MEALS);
  if (pid) q = q.where('pid', '==', pid);
  if (mealId) q = q.where('mealId', '==', mealId);
  const snap = await q.get();
  return snap.docs.map(d => d.data())
    .sort((a, b) => String(a.times && a.times.savedAt).localeCompare(String(b.times && b.times.savedAt)));
}
async function getRecord(db, id){
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(String(id || ''))) throw new BadRequest('id 格式不正確。');
  const doc = await db.collection(MULTI_MEALS).doc(id).get();
  return doc.exists ? doc.data() : null;
}

const numOr = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
function summarize(r){
  const t = r.times || {};
  return {
    id: r.id, pid: r.pid, mealId: r.mealId || '', demo: !!r.demo,
    photoId: r.photo && typeof r.photo.id === 'string' ? r.photo.id : null, savedAt: t.savedAt || null, lastEditedAt: t.lastEditedAt || null,
    totalSec: numOr(t.totalSec), correctionSec: numOr(t.correctionSec), cardViewSec: numOr(t.cardViewSec), cardReopenCount: numOr(t.cardReopenCount) || 0,
    dishCount: (r.dishes || []).length, correctionCount: numOr(r.correctionCount) || 0, followupCount: numOr(r.followupCount) || 0,
    userMessageCount: numOr(r.chat && r.chat.userMessageCount) || 0, voiceMessageCount: numOr(r.chat && r.chat.voiceMessageCount) || 0,
    inferredFieldCount: numOr(r.inferredFieldCount), totalKcal: numOr(r.nutrition && r.nutrition.kcal && r.nutrition.kcal.value),
    aiDraftFailed: !!r.aiDraftFailed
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
  return '﻿' + [head.join(','), ...rows.map(r => head.map(h => csvCell(r[h])).join(','))].join('\r\n') + '\r\n';
}
const base = r => ({
  recordId: r.id, pid: r.pid, mealId: r.mealId || '', demo: r.demo ? 1 : 0, photoId: r.photo && r.photo.id,
  savedAt: r.times && r.times.savedAt, totalSec: r.times && r.times.totalSec, correctionSec: r.times && r.times.correctionSec,
  cardViewSec: r.times && r.times.cardViewSec, cardReopenCount: r.times && r.times.cardReopenCount,
  correctionCount: r.correctionCount, followupCount: r.followupCount, inferredFieldCount: r.inferredFieldCount
});

const DISH_HEAD = ['recordId', 'pid', 'mealId', 'demo', 'photoId', 'savedAt', 'totalSec', 'correctionSec', 'cardViewSec', 'cardReopenCount',
  'correctionCount', 'followupCount', 'inferredFieldCount',
  'dishNo', 'aiName', 'finalName', 'nameSource', 'onPhoto', 'origin', 'aiAmount', 'aiUnit', 'finalAmount', 'finalUnit', 'amountSource',
  'cooking', 'cookingSource', 'taste', 'tasteSource', 'notes', 'kcal', 'proteinG', 'fatG', 'carbohydrateG', 'nutritionStatus', 'matchedName',
  'followupAsked', 'followupAnswer'];
function toDishCsv(list){
  const rows = [];
  for (const r of list){
    for (const d of r.dishes || []){
      const fs = d.fieldSource || {};
      const n = d.nutrition || {};
      const f = (r.followups || []).find(x => x.dishNo === d.no);
      rows.push({ ...base(r), dishNo: d.no, aiName: d.aiName, finalName: d.name, nameSource: fs.name, onPhoto: d.onPhoto ? 1 : 0, origin: d.origin,
        aiAmount: d.aiAmount, aiUnit: d.aiUnit, finalAmount: d.amount, finalUnit: d.unit, amountSource: fs.amount,
        cooking: d.cooking, cookingSource: fs.cooking, taste: d.taste, tasteSource: fs.taste, notes: (d.notes || []).join('；'),
        kcal: n.kcal, proteinG: n.proteinG, fatG: n.fatG, carbohydrateG: n.carbohydrateG, nutritionStatus: n.status, matchedName: n.matchedName,
        followupAsked: f ? 1 : 0, followupAnswer: f ? f.answer : '' });
    }
  }
  return toCsv(DISH_HEAD, rows);
}

// one row per change — the teacher's 修正紀錄表 (時間, 食物, 欄位, 原值 → 新值, 方式)
const CORR_HEAD = ['recordId', 'pid', 'mealId', 'photoId', 'at', 'secFromStart', 'phase', 'dishNo', 'dishName', 'field', 'from', 'to', 'method', 'kind',
  'fieldSource', 'followupNo', 'followupAnswer', 'voiceTranscript'];
function toCorrectionsCsv(list){
  const rows = [];
  for (const r of list){
    for (const c of r.corrections || []){
      rows.push({ recordId: r.id, pid: r.pid, mealId: r.mealId || '', photoId: r.photo && r.photo.id, at: c.at, secFromStart: c.t, phase: c.phase,
        dishNo: c.dishNo, dishName: c.dishName, field: c.field, from: c.from, to: c.to, method: c.method, kind: c.kind,
        fieldSource: c.source, followupNo: c.followupNo, followupAnswer: c.answer, voiceTranscript: c.voiceTranscript });
    }
  }
  return toCsv(CORR_HEAD, rows);
}

module.exports = { MULTI_MEALS, BadRequest, validateRecord, saveRecord, loadRecords, getRecord, summarize, toDishCsv, toCorrectionsCsv, DISH_HEAD, CORR_HEAD };
