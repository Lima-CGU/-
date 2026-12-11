/**
 * Study data: one Firestore document per saved meal.
 *
 *   meals/{recordId}   the whole record (no image), written by POST /api/records
 *   photos/{recordId}  the compressed JPEG (bytes field), only when one is sent
 *
 * Only this backend writes (firebase-admin, the service account); Firestore
 * security rules keep denying every client. The record id is the document
 * id, so a retried upload overwrites the same document instead of adding a
 * duplicate. Everything is validated first; a bad request gets a 400 with a
 * reason and never reaches Firestore.
 */
'use strict';

const crypto = require('crypto');

const MEALS = 'meals';
const PHOTOS = 'photos';
// Firestore's hard limit is 1 MiB per document (incl. field names); keep a margin.
const MAX_RECORD_BYTES = 900 * 1024;
const MAX_PHOTO_BYTES = 900 * 1024;
const MAX_DEPTH = 12;
const MAX_STRING = 5000;
// A = buttons/options, B = chat, C = chat + suggestion buttons
const GROUPS = ['A', 'B', 'C'];
const CHAT_GROUPS = ['B', 'C'];
// timing / interaction events (one list per meal)
const MAX_EVENTS = 3000;
const EVENT_ACTORS = ['user', 'system', 'ai'];
const EVENT_SOURCES = ['typed', 'voice', 'suggestion'];
const EVENT_STATUSES = ['success', 'failed', 'cancelled'];
const MEAL_ID_RE = /^[A-Za-z0-9_-]{0,20}$/;
// set on the admin page only (POST /api/admin/records/:id/exclude)
const EXCLUDE_FIELDS = ['excluded', 'excludeReason', 'excludedAt'];
const MAX_EXCLUDE_REASON = 200;
// test participants (no pid in the URL = TEST; automated tests = DEVTEST)
const TEST_PIDS = ['TEST', 'DEVTEST'];
const isHidden = r => !!r.excluded || TEST_PIDS.includes(r.pid);
const SAVE_PHOTOS = !/^(0|false|no|off)$/i.test(process.env.SAVE_PHOTOS || '');

class BadRequest extends Error {}

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isIso = v => typeof v === 'string' && v.length <= 40 && !Number.isNaN(Date.parse(v));

function need(cond, msg){ if (!cond) throw new BadRequest(msg); }

// Firestore rejects arrays directly inside arrays and field names like __x__;
// also bound depth and string length so one record can't be pathological.
function checkValue(v, where, depth, inArray){
  need(depth <= MAX_DEPTH, `${where}: nested too deeply`);
  if (v === null || typeof v === 'boolean') return;
  if (typeof v === 'number'){ need(Number.isFinite(v), `${where}: not a finite number`); return; }
  if (typeof v === 'string'){ need(v.length <= MAX_STRING, `${where}: string too long`); return; }
  if (Array.isArray(v)){
    need(!inArray, `${where}: arrays inside arrays are not allowed`);
    // events may hold up to MAX_EVENTS; every other list stays <= 1000
    need(v.length <= (where === 'record.events' ? MAX_EVENTS : 1000), `${where}: too many items`);
    v.forEach((x, i) => checkValue(x, `${where}[${i}]`, depth + 1, true));
    return;
  }
  need(isObj(v), `${where}: unsupported value`);
  for (const [k, x] of Object.entries(v)){
    need(k.length > 0 && k.length <= 100 && !/^__.*__$/.test(k) && !k.includes('/'), `${where}: bad field name "${k.slice(0, 20)}"`);
    checkValue(x, `${where}.${k}`, depth + 1, false);
  }
}

const optStr = (v, max) => v == null || (typeof v === 'string' && v.length <= max);
function validateEvent(e, where){
  need(isObj(e), `${where} must be an object`);
  need(Number.isInteger(e.seq) && e.seq >= 1, `${where}.seq must be an integer >= 1`);
  need(typeof e.event === 'string' && /^[a-z_]{1,40}$/.test(e.event), `${where}.event must be a lowercase name`);
  need(isIso(e.at), `${where}.at must be an ISO date`);
  need(typeof e.elapsedMs === 'number' && Number.isFinite(e.elapsedMs) && e.elapsedMs >= 0, `${where}.elapsedMs must be a number >= 0`);
  need(optStr(e.page, 40), `${where}.page must be a string`);
  need(EVENT_ACTORS.includes(e.actor), `${where}.actor must be user, system or ai`);
  need(e.target == null || (typeof e.target === 'number' && Number.isFinite(e.target)) || (typeof e.target === 'string' && e.target.length <= 80), `${where}.target must be a number or string`);
  need(optStr(e.field, 120), `${where}.field must be a string`);
  need(optStr(e.attemptId, 20), `${where}.attemptId must be a string`);
  need(e.source == null || EVENT_SOURCES.includes(e.source), `${where}.source must be typed, voice or suggestion`);
  need(EVENT_STATUSES.includes(e.status), `${where}.status must be success, failed or cancelled`);
  need(e.detail == null || isObj(e.detail), `${where}.detail must be an object`);
  // before / after: any JSON value (checked below with the whole record)
}

/** Throws BadRequest with a reason; returns the record ready to store. */
function validateRecord(r){
  need(isObj(r), 'record must be an object');
  need(typeof r.id === 'string' && /^[A-Za-z0-9_-]{8,80}$/.test(r.id), 'record.id: 8–80 letters, digits, - or _');
  need(typeof r.pid === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(r.pid), 'record.pid: 1–40 letters, digits, - or _');
  need(GROUPS.includes(r.group), 'record.group must be "A", "B" or "C"');
  need(typeof r.appVersion === 'string' && r.appVersion.length <= 80, 'record.appVersion must be a string');
  need(r.userAgent == null || (typeof r.userAgent === 'string' && r.userAgent.length <= 600), 'record.userAgent must be a string');
  need(isObj(r.times), 'record.times must be an object');
  for (const k of ['startedAt', 'nextAt', 'doneAt']) need(r.times[k] == null || isIso(r.times[k]), `record.times.${k} must be an ISO date`);
  need(r.times.durationSec == null || (typeof r.times.durationSec === 'number' && r.times.durationSec >= 0), 'record.times.durationSec must be a number >= 0');
  need(Array.isArray(r.dishes) && r.dishes.length <= 60, 'record.dishes must be an array (max 60)');
  r.dishes.forEach((d, i) => {
    need(isObj(d), `record.dishes[${i}] must be an object`);
    need(typeof d.name === 'string' && d.name.length <= 80, `record.dishes[${i}].name must be a string of at most 80 characters`);
    need(d.detail == null || isObj(d.detail), `record.dishes[${i}].detail must be an object`);
    need(d.nutrition == null || isObj(d.nutrition), `record.dishes[${i}].nutrition must be an object`);
  });
  need(r.aiDetections == null || (Array.isArray(r.aiDetections) && r.aiDetections.length <= 60), 'record.aiDetections must be an array');
  need(r.editLog == null || isObj(r.editLog), 'record.editLog must be an object');
  need(r.apiErrors == null || (Array.isArray(r.apiErrors) && r.apiErrors.length <= 300), 'record.apiErrors must be an array');
  need(r.nutrition == null || isObj(r.nutrition), 'record.nutrition must be an object');
  need(r.chat == null || (isObj(r.chat) && Array.isArray(r.chat.messages)), 'record.chat must be an object with messages');
  need(r.mealId == null || (typeof r.mealId === 'string' && MEAL_ID_RE.test(r.mealId)), 'record.mealId: up to 20 letters, digits, - or _');
  for (const k of ['taskStartAt', 'photoConfirmedAt', 'aiDraftAt', 'aiFailedAt', 'firstEditAt', 'finalConfirmedAt']) need(r.times[k] == null || isIso(r.times[k]), `record.times.${k} must be an ISO date`);
  for (const k of ['totalSec', 'correctionSec', 'aiProcessingSec', 'preEditDelaySec', 'scenarioSec', 'aiWaitSec', 'scenario1Sec', 'scenario2Sec']) need(r.times[k] == null || (typeof r.times[k] === 'number' && Number.isFinite(r.times[k]) && r.times[k] >= 0), `record.times.${k} must be a number >= 0`);
  need(r.userActionCount == null || (Number.isInteger(r.userActionCount) && r.userActionCount >= 0), 'record.userActionCount must be an integer >= 0');
  // (11/13) the AI draft's outcome
  need(r.aiDraftStatus == null || ['ok', 'empty', 'failed'].includes(r.aiDraftStatus), 'record.aiDraftStatus must be ok, empty or failed');
  need(r.aiDraftFailed == null || typeof r.aiDraftFailed === 'boolean', 'record.aiDraftFailed must be true or false');
  need(optStr(r.aiDraftFailReason, 40), 'record.aiDraftFailReason must be a short string');
  need(r.events == null || (Array.isArray(r.events) && r.events.length <= MAX_EVENTS), `record.events must be an array (max ${MAX_EVENTS})`);
  (r.events || []).forEach((e, i) => validateEvent(e, `record.events[${i}]`));
  checkValue(r, 'record', 0, false);
  need(Buffer.byteLength(JSON.stringify(r)) <= MAX_RECORD_BYTES, `record is larger than ${MAX_RECORD_BYTES} bytes`);
  return r;
}

/** "data:image/jpeg;base64,…" -> Buffer (JPEG, <= MAX_PHOTO_BYTES), or throws. */
function decodePhoto(photo){
  need(typeof photo === 'string', 'photo must be a data URL string');
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(photo);
  need(m, 'photo must be a base64 JPEG data URL');
  const buf = Buffer.from(m[1], 'base64');
  need(buf.length > 100 && buf[0] === 0xFF && buf[1] === 0xD8, 'photo is not a JPEG');
  need(buf.length <= MAX_PHOTO_BYTES, `photo is larger than ${MAX_PHOTO_BYTES} bytes`);
  return buf;
}

/**
 * Writes meals/{id} (and photos/{id} when a photo is sent). Idempotent per id:
 * a retry overwrites; firstReceivedAt and uploadCount survive overwrites.
 */
async function saveRecord(db, body){
  need(isObj(body), 'body must be an object');
  const record = validateRecord(body.record);
  // exclusion is set only by the admin page (setExcluded), never by an upload
  for (const k of EXCLUDE_FIELDS) delete record[k];
  const photo = body.photo != null && SAVE_PHOTOS ? decodePhoto(body.photo) : null;
  const { FieldValue } = require('firebase-admin/firestore');
  const mealRef = db.collection(MEALS).doc(record.id);
  const nowIso = new Date().toISOString();

  await db.runTransaction(async tx => {
    const prev = await tx.get(mealRef);
    const prevData = prev.exists ? prev.data() : null;
    tx.set(mealRef, {
      ...record,
      receivedAt: nowIso,
      receivedAtTs: FieldValue.serverTimestamp(),
      firstReceivedAt: (prevData && prevData.firstReceivedAt) || nowIso,
      uploadCount: ((prevData && prevData.uploadCount) || 0) + 1,
      // a later re-sync without the photo keeps the earlier photo's info
      photoStored: !!photo || !!(prevData && prevData.photoStored),
      photoBytes: photo ? photo.length : ((prevData && prevData.photoBytes) || null),
      // a re-upload (e.g. a Diary edit) keeps an exclusion made on the admin page
      ...Object.fromEntries(EXCLUDE_FIELDS.filter(k => prevData && prevData[k] !== undefined).map(k => [k, prevData[k]]))
    });
    if (photo){
      tx.set(db.collection(PHOTOS).doc(record.id), {
        recordId: record.id,
        pid: record.pid,
        group: record.group,
        contentType: 'image/jpeg',
        bytes: photo.length,
        width: (record.photo && record.photo.width) || null,
        height: (record.photo && record.photo.height) || null,
        data: photo,
        uploadedAt: nowIso
      });
    }
  });
  return { id: record.id, photoStored: !!photo };
}

/* ---------- admin ---------- */

// Constant-time comparison of the presented token with env ADMIN_TOKEN.
function checkAdmin(req){
  const expected = process.env.ADMIN_TOKEN || '';
  if (expected.length < 16) return { ok: false, status: 503, error: '伺服器沒有設定 ADMIN_TOKEN(至少 16 字元),匯出功能停用。' };
  const auth = String(req.get('authorization') || '');
  const given = auth.startsWith('Bearer ') ? auth.slice(7).trim() : String(req.get('x-admin-token') || '').trim();
  const h = s => crypto.createHash('sha256').update(s).digest();
  if (!given || !crypto.timingSafeEqual(h(given), h(expected))) return { ok: false, status: 401, error: '需要正確的 ADMIN_TOKEN。' };
  return { ok: true };
}

async function loadRecords(db, { pid, group, mealId } = {}){
  let q = db.collection(MEALS);
  if (pid) q = q.where('pid', '==', pid);
  if (group) q = q.where('group', '==', group);
  if (mealId) q = q.where('mealId', '==', mealId);
  const snap = await q.get();
  return snap.docs.map(d => {
    const { receivedAtTs, ...rest } = d.data();
    return rest;
  }).sort((a, b) => String(a.times && a.times.doneAt).localeCompare(String(b.times && b.times.doneAt)));
}

/* ---------- correction attempts (RA 「Interaction Effort Coding Protocol」,
   Table 4 secondary measure) ----------
   Computed at export / overview time from record.events (also for old
   records), never stored. One attempt = one distinct attemptId carried by a
   user event of this meal (A: one committed change — a field, a rename, a
   count step, an add, a delete; B/C: one message). Events of an earlier
   unsaved attempt (previousAttempt), from before the meal (beforeTask), Diary
   changes after the save (afterFinal) and source-only updates (sourceOnly)
   are left out. An attempt with any cancelled / failed event (e.g. a chat
   message whose request failed) is not counted but goes to
   cancelledAttemptCount. ('cancel' events — a rename / delete / add-dish the
   user backed out of before committing — never got an attemptId, so they
   are in neither number; they stay in the events.) dish_reviewed (「完成這道
   菜」, a confirmation) is never an attempt — records from 10/22 fix2 gave it
   an attemptId by mistake.
   No events (missing or empty), or events trimmed on the device
   (eventsTruncated / eventsCapped) -> null (unknown, not an undercount). */
function correctionAttempts(r){
  if (!isObj(r) || !Array.isArray(r.events) || !r.events.length || r.eventsTruncated || r.eventsCapped) return { correctionAttemptCount: null, cancelledAttemptCount: null };
  const own = r.events.filter(e => {
    if (!isObj(e)) return false;
    const d = isObj(e.detail) ? e.detail : {};
    return !d.previousAttempt && !d.beforeTask && !d.afterFinal && !d.sourceOnly && !/^diary_/.test(String(e.event || '')) && e.event !== 'dish_reviewed';
  });
  const hasId = e => e.attemptId != null && e.attemptId !== '';
  const userIds = new Set(own.filter(e => e.actor === 'user' && hasId(e)).map(e => String(e.attemptId)));
  const badIds = new Set(own.filter(e => hasId(e) && (e.status === 'cancelled' || e.status === 'failed')).map(e => String(e.attemptId)));
  let ok = 0, bad = 0;
  userIds.forEach(id => { if (badIds.has(id)) bad += 1; else ok += 1; });
  return { correctionAttemptCount: ok, cancelledAttemptCount: bad };
}

const CSV_COLUMNS = [
  'recordId', 'pid', 'group', 'mealId', 'appVersion', 'startedAt', 'nextAt', 'doneAt', 'durationSec',
  'totalSec', 'correctionSec', 'aiProcessingSec', 'preEditDelaySec', 'userActionCount',
  // (11/14) correction attempts, computed from the events (see correctionAttempts)
  'correctionAttemptCount', 'cancelledAttemptCount',
  // (11/13) the AI draft: aiDraftFailed = detection failed / timed out (then
  // correctionSec starts at the failure message), aiDraftStatus ok / empty /
  // failed (empty = the AI answered but found no food), aiWaitSec = photo ->
  // failure message
  'aiDraftFailed', 'aiDraftStatus', 'aiWaitSec', 'aiDraftFailReason',
  // every photo's AI draft in this meal, oldest first (e.g. failed(timeout)+ok
  // = the first photo failed, the retaken one worked)
  'aiDraftAttempts',
  // (11/01) the scenario questions: question 1 shown -> the last question answered (part of
  // correctionSec), and each question's answers in order (none / edit / text, joined by +)
  'scenarioSec', 'scenario1', 'scenario2', 'scenario3', 'scenario4',
  'dishNo', 'dishSource', 'aiName', 'aiConfidence', 'finalName', 'renamedFrom',
  'containerType', 'size', 'cookingMethod', 'sugar', 'salt',
  // (11/01) 調味, joined by 、 (empty = nothing picked; NA = fruit / beverage)
  'seasonings',
  // where each field's value came from: default (system preset, never changed) / user / ai
  // (a field that doesn't apply to the food type: value NA, source na)
  'foodType', 'containerTypeSource', 'sizeSource', 'cookingMethodSource', 'sugarSource', 'saltSource', 'seasoningsSource', 'countSource',
  'aiCount', 'finalCount', 'countUnit', 'countEdits',
  // Group A: the user walked through this dish's pages and tapped 完成這道菜
  'userReviewed',
  'kcal', 'oilTeaspoons', 'oilKcal', 'nutritionStatus', 'match', 'matchedName', 'nutritionSource',
  'proteinG', 'fatG', 'carbohydrateG', 'sodiumMg', 'notes',
  'mealTotalKcal', 'messageCount', 'userMessageCount', 'clarificationCount',
  'suggestionShownCount', 'suggestionTapCount', 'offTopicCount',
  'renameCount', 'fieldChangeCount', 'fieldSetCount', 'deletedDishes', 'addedDishes',
  'apiErrorCount', 'deletedFromDiary', 'photoStored', 'firstReceivedAt', 'receivedAt',
  'excluded', 'excludeReason',
  // (11/17) appended (the columns above keep their order): grams the user gave
  // for this dish (A typed / a scenario food 「鴨肉180克」 / B·C said in the chat),
  // their source (user / ai), whether the calculation used them, and the text
  // the user typed when the name was cleaned (殭屍 → 薑絲, 180克 → portionGrams)
  'portionGrams', 'portionGramsSource', 'portionGramsUsed', 'inputText',
  // (12/11) appended: a food added at scenario question 1 — the number / name of
  // the dish it is under (in this record; empty if that dish was deleted)
  'underDish', 'underDishName',
  // (12/11) appended: a composite dish (炒三色蔬菜): its ingredients, the ratio
  // used and where it came from (default = 1:1:… / user = numbers the user gave)
  'compositeParts', 'compositeRatio', 'compositeRatioSource',
  // (12/11) question 1 (at the start) / question 2 (after 完成), each shown -> answered
  'scenario1Sec', 'scenario2Sec'
];

function csvCell(v){
  if (v == null) return '';
  let s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  // (11/17 RA) text a participant typed (dish names, notes, input text …) that
  // starts with = + - @ is not run as a formula by Excel: a leading ' is added.
  // Export only — the stored data is unchanged; numbers are left as they are.
  // (an id like a pid / mealId — letters, digits, _ and - only — is left as it is)
  if (typeof v === 'string' && /^[=+\-@]/.test(s) && !/^[A-Za-z0-9_-]+$/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const names = list => (Array.isArray(list) ? list.map(x => (isObj(x) ? x.name : x)).filter(Boolean).join('; ') : '');
const stripPct = s => String(s || '').replace(/\(\d+%\)$/, '');

// (11/01) scenario1..4: that question's answers in order, each with how it was
// given when known, e.g. 'text(typed)+text(button)' / 'none(button)' /
// 'text(message)+text(button)' (button / typed / message / suggestion)
function scenarioColumns(sc){
  const answers = sc && Array.isArray(sc.answers) ? sc.answers : [];
  const out = {};
  for (let no = 1; no <= 4; no++){
    const list = answers.filter(a => isObj(a) && a.no === no).map(a => (a.input ? `${a.answer}(${a.input})` : a.answer));
    out[`scenario${no}`] = list.length ? list.join('+') : null;
  }
  return out;
}

function toCsv(records){
  const rows = [CSV_COLUMNS.join(',')];
  for (const r of records){
    const t = r.times || {}, e = r.editLog || {}, c = r.chat || {};
    const chat = CHAT_GROUPS.includes(r.group);
    const meal = {
      recordId: r.id, pid: r.pid, group: r.group, mealId: r.mealId || '', appVersion: r.appVersion,
      startedAt: t.startedAt, nextAt: t.nextAt, doneAt: t.doneAt, durationSec: t.durationSec,
      totalSec: t.totalSec, correctionSec: t.correctionSec, aiProcessingSec: t.aiProcessingSec,
      preEditDelaySec: t.preEditDelaySec, userActionCount: r.userActionCount,
      ...correctionAttempts(r),
      aiDraftFailed: r.aiDraftStatus ? r.aiDraftStatus === 'failed' : (r.aiDraftFailed == null ? null : !!r.aiDraftFailed),
      aiDraftStatus: r.aiDraftStatus || null, aiWaitSec: t.aiWaitSec ?? null,
      aiDraftFailReason: r.aiDraftStatus === 'failed' ? r.aiDraftFailReason || null : null,
      aiDraftAttempts: Array.isArray(r.aiDraftAttempts) && r.aiDraftAttempts.length
        ? r.aiDraftAttempts.filter(isObj).map(a => (a.status === 'failed' && a.reason ? `failed(${a.reason})` : String(a.status))).join('+') : null,
      scenarioSec: t.scenarioSec ?? null,
      scenario1Sec: t.scenario1Sec ?? null, scenario2Sec: t.scenario2Sec ?? null,
      ...scenarioColumns(r.scenario),
      mealTotalKcal: r.nutrition ? r.nutrition.totalKcal : null,
      messageCount: chat ? c.messageCount : null,
      userMessageCount: chat ? c.userMessageCount : null,
      clarificationCount: chat ? c.clarificationCount : null,
      // suggestion buttons exist only in Group C
      suggestionShownCount: r.group === 'C' ? c.suggestionShownCount ?? 0 : null,
      suggestionTapCount: r.group === 'C' ? c.suggestionTapCount ?? 0 : null,
      offTopicCount: chat ? c.offTopicCount ?? 0 : null,
      renameCount: e.renameCount, fieldChangeCount: e.fieldChangeCount, fieldSetCount: e.fieldSetCount,
      deletedDishes: names(e.deletedDishes), addedDishes: names(e.addedDishes),
      apiErrorCount: Array.isArray(r.apiErrors) ? r.apiErrors.length : 0,
      deletedFromDiary: !!r.deletedFromDiary, photoStored: !!r.photoStored,
      firstReceivedAt: r.firstReceivedAt, receivedAt: r.receivedAt,
      excluded: !!r.excluded, excludeReason: r.excluded ? r.excludeReason || '' : ''
    };
    const dishes = Array.isArray(r.dishes) && r.dishes.length ? r.dishes : [null];
    dishes.forEach((d, i) => {
      const x = (d && d.detail) || {}, n = (d && d.nutrition) || {}, ai = (d && d.aiOriginal) || {};
      const row = d ? {
        ...meal,
        dishNo: i + 1, dishSource: d.source, aiName: ai.name || null, aiConfidence: ai.confidence ?? null,
        finalName: stripPct(d.name), renamedFrom: d.renamedFrom,
        ...Object.fromEntries(['containerType', 'size', 'cookingMethod', 'sugar', 'salt']
          // (the container field was removed 10/22: an empty cell, an old record's value as saved)
          .map(k => [k, d.fieldSource && d.fieldSource[k] === 'na' && !x[k] ? (k === 'containerType' ? null : 'NA') : x[k]])),
        seasonings: Array.isArray(x.seasonings) ? x.seasonings.join('、') : d.fieldSource && d.fieldSource.seasonings === 'na' ? 'NA' : null,
        foodType: d.foodType || null,
        ...Object.fromEntries(['containerType', 'size', 'cookingMethod', 'sugar', 'salt', 'seasonings', 'count']
          .map(k => [`${k}Source`, (d.fieldSource && d.fieldSource[k]) || ((k === 'count' ? d.count : x[k]) ? 'unknown' : null)])),
        aiCount: ai.count ?? null, finalCount: d.count ?? null, countUnit: d.countUnit || ai.countUnit || null,
        countEdits: d.countEdits ?? (d.count != null || ai.count != null ? 0 : null),
        userReviewed: r.group === 'A' && typeof d.userReviewed === 'boolean' ? d.userReviewed : null,
        kcal: n.status === 'ok' ? n.kcal : null, nutritionStatus: n.status, match: n.match,
        oilTeaspoons: n.status === 'ok' ? n.oilTeaspoons ?? 0 : null, oilKcal: n.status === 'ok' ? n.oilKcal ?? 0 : null,
        matchedName: n.matchedName, nutritionSource: n.source,
        proteinG: n.proteinG, fatG: n.fatG, carbohydrateG: n.carbohydrateG, sodiumMg: n.sodiumMg,
        notes: Array.isArray(d.notes) ? d.notes.join('; ') : '',
        portionGrams: Number.isInteger(x.portionGrams) ? x.portionGrams : null,
        portionGramsSource: Number.isInteger(x.portionGrams) ? (d.fieldSource && d.fieldSource.portionGrams) || 'unknown' : null,
        portionGramsUsed: Number.isInteger(x.portionGrams) && n.status === 'ok' ? !!n.portionGramsUsed : null,
        inputText: d.inputText || null,
        underDish: Number.isInteger(d.underDish) ? d.underDish : null,
        underDishName: d.underDishName || null,
        compositeParts: isObj(d.composite) && Array.isArray(d.composite.parts) ? d.composite.parts.join('、') : null,
        compositeRatio: isObj(d.composite) && Array.isArray(d.composite.ratio) ? d.composite.ratio.join(':') : null,
        compositeRatioSource: isObj(d.composite) ? d.composite.ratioSource || null : null
      } : meal;
      rows.push(CSV_COLUMNS.map(k => csvCell(row[k])).join(','));
    });
  }
  // BOM so Excel opens the UTF-8 Chinese text correctly
  return '﻿' + rows.join('\r\n') + '\r\n';
}

// format=events: one row per event (every record's events, in order)
const EVENT_CSV_COLUMNS = [
  'recordId', 'pid', 'group', 'mealId',
  'seq', 'event', 'at', 'elapsedMs', 'page', 'actor', 'target', 'field', 'before', 'after',
  'attemptId', 'source', 'status', 'detail', 'excluded', 'excludeReason'
];
function toEventsCsv(records){
  const rows = [EVENT_CSV_COLUMNS.join(',')];
  for (const r of records){
    for (const e of Array.isArray(r.events) ? r.events : []){
      if (!isObj(e)) continue;
      const row = { ...e, recordId: r.id, pid: r.pid, group: r.group, mealId: r.mealId || '',
        excluded: !!r.excluded, excludeReason: r.excluded ? r.excludeReason || '' : '' };
      rows.push(EVENT_CSV_COLUMNS.map(k => csvCell(row[k])).join(','));
    }
  }
  return '﻿' + rows.join('\r\n') + '\r\n';
}

/* ---------- admin page ---------- */

const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const kcalStatusCount = (r, test) => (Array.isArray(r.dishes) ? r.dishes.filter(d => isObj(d) && isObj(d.nutrition) && d.nutrition.status && test(d.nutrition.status)).length : 0);
// One row of the admin page's list / overview: no photo, no conversation.
function summarize(r){
  const t = r.times || {};
  return {
    id: r.id, pid: r.pid, group: r.group, mealId: r.mealId || '',
    doneAt: t.doneAt || r.createdAt || null,
    dishCount: Array.isArray(r.dishes) ? r.dishes.length : 0,
    // (11/07) foods added at scenario question 2 are ingredients, not dishes:
    // the admin list shows 「N 道菜＋M 項補充食材」 (dishCount stays the total)
    ingredientCount: Array.isArray(r.dishes) ? r.dishes.filter(d => isObj(d) && d.source === 'scenario' && d.scenarioNo === 2).length : 0,
    correctionSec: num(t.correctionSec), totalSec: num(t.totalSec),
    aiProcessingSec: num(t.aiProcessingSec), userActionCount: num(r.userActionCount),
    ...correctionAttempts(r), // (11/14)
    aiDraftFailed: r.aiDraftStatus === 'failed' || r.aiDraftFailed === true,
    totalKcal: r.nutrition ? num(r.nutrition.totalKcal) : null,
    // dishes saved without a number, as in the participant's Diary:
    // unestimated = a value was missing (資料不足 / 待補數量 / 待補份量),
    // failed = no match / anomaly / error
    unestimatedDishes: kcalStatusCount(r, s => ['incomplete', 'needs-count', 'needs-portion'].includes(s)),
    failedKcalDishes: kcalStatusCount(r, s => s !== 'ok' && !['incomplete', 'needs-count', 'needs-portion'].includes(s)),
    uploadCount: r.uploadCount || 0, receivedAt: r.receivedAt || null, photoStored: !!r.photoStored,
    deletedFromDiary: !!r.deletedFromDiary,
    excluded: !!r.excluded, excludeReason: r.excluded ? r.excludeReason || '' : '', excludedAt: r.excludedAt || null
  };
}

async function getRecord(db, id){
  need(typeof id === 'string' && /^[A-Za-z0-9_-]{8,80}$/.test(id), 'id is not a record id');
  const snap = await db.collection(MEALS).doc(id).get();
  if (!snap.exists) return null;
  const { receivedAtTs, ...rest } = snap.data();
  return rest;
}

/** Marks / unmarks a meal as excluded. Writes only the three exclude fields. */
async function setExcluded(db, id, body){
  need(typeof id === 'string' && /^[A-Za-z0-9_-]{8,80}$/.test(id), 'id is not a record id');
  need(isObj(body) && typeof body.excluded === 'boolean', 'excluded must be true or false');
  const reason = body.excluded ? String(body.reason == null ? '' : body.reason).trim().slice(0, MAX_EXCLUDE_REASON) : '';
  const ref = db.collection(MEALS).doc(id);
  const fields = { excluded: body.excluded, excludeReason: reason, excludedAt: body.excluded ? new Date().toISOString() : null };
  try {
    await ref.update(fields); // update() fails on a missing document instead of creating one
  } catch (err){
    if (err && (err.code === 5 || /NOT_FOUND/i.test(String(err.message)))) return null;
    throw err;
  }
  return { id, ...fields };
}

async function getPhoto(db, id){
  need(typeof id === 'string' && /^[A-Za-z0-9_-]{8,80}$/.test(id), 'id is not a record id');
  const snap = await db.collection(PHOTOS).doc(id).get();
  if (!snap.exists) return null;
  return snap.get('data');
}

module.exports = { correctionAttempts, TEST_PIDS, isHidden, GROUPS, MAX_EVENTS, EXCLUDE_FIELDS, summarize, getRecord, setExcluded, saveRecord, validateRecord, decodePhoto, checkAdmin, loadRecords, toCsv, toEventsCsv, getPhoto, BadRequest, MEALS, PHOTOS };
