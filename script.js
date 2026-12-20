(() => {
  'use strict';

  /* ---------- elements ---------- */
  const steps       = document.querySelectorAll('.flow-steps li');
  const screens      = document.querySelectorAll('.screen');
  const phone        = document.getElementById('phone');

  const toCameraBtn      = document.getElementById('toCameraBtn');
  const usageLink        = document.getElementById('usageLink');
  const cameraDiaryBtn   = document.getElementById('cameraDiaryBtn');
  const diaryCameraBtn   = document.getElementById('diaryCameraBtn');
  const usageModal       = document.getElementById('usageModal');
  const usageModalClose  = document.getElementById('usageModalClose');
  const usageConfirmBtn  = document.getElementById('usageConfirmBtn');
  const startHomeBtn     = document.getElementById('startHomeBtn');
  const cameraHomeBtn    = document.getElementById('cameraHomeBtn');
  const retakeBtn        = document.getElementById('retakeBtn');
  const confirmUploadBtn = document.getElementById('confirmUploadBtn');

  const video        = document.getElementById('video');
  const canvas       = document.getElementById('canvas');
  const cameraIdle   = document.getElementById('cameraIdle');
  const cameraStatus = document.getElementById('cameraStatus');
  const retryCamBtn  = document.getElementById('retryCamBtn');
  const shotBtn       = document.getElementById('shotBtn');
  const fileInput     = document.getElementById('fileInput');
  const lastShotThumb = document.getElementById('lastShotThumb');
  const cameraThumbPlaceholder = document.querySelector('.camera-thumb-placeholder');

  const reviewImg   = document.getElementById('reviewImg');

  const recognizeStage   = document.getElementById('recognizeStage');
  const recognizeWrap    = document.getElementById('recognizeWrap');
  const recognizeContent = document.getElementById('recognizeContent');
  const recognizeZoomToggle = document.getElementById('recognizeZoomToggle');
  const recognizePhoto   = document.getElementById('recognizePhoto');
  const recognizeOverlay = document.getElementById('recognizeOverlay');
  const manualBoxSpawner = document.getElementById('manualBoxSpawner');
  const confirmProgress  = document.getElementById('confirmProgress');
  const recognizeScreen  = document.querySelector('.screen[data-screen="recognize"]');
  const recognizeBody    = recognizeScreen.querySelector('.recognize-body');
  const recognizeNextBtn = document.getElementById('recognizeNextBtn');
  const reportAddDishBtn = document.getElementById('reportAddDishBtn');

  // Research study arm. Never rendered anywhere on screen — participants
  // must not learn another group exists; it's only written into each saved
  // meal record. Resolution order:
  //   1. ?group=A / ?group=B in the URL (always wins, so a research
  //      assistant can switch a device by opening a link) — also saved to
  //      localStorage;
  //   2. otherwise the last group saved — e.g. when launched from the
  //      home-screen PWA icon, whose start_url has no query string;
  //   3. otherwise A.
  // Field options / food types / per-type defaults (backend/field-defaults.js,
  // the same file the backend uses) and the spoken-word table (voice-match.js)
  const FIELD_DEFAULTS = window.PictaFieldDefaults;
  const VOICE_MATCH = window.PictaVoiceMatch;

  const STUDY_GROUP_STORAGE_KEY = 'pictameal:studyGroup';
  const STUDY_GROUP = (() => {
    const fromUrl = (new URLSearchParams(location.search).get('group') || '').trim().toUpperCase();
    if (fromUrl === 'A' || fromUrl === 'B' || fromUrl === 'C'){
      try { localStorage.setItem(STUDY_GROUP_STORAGE_KEY, fromUrl); } catch (err){ /* storage unavailable */ }
      return fromUrl;
    }
    try {
      const saved = localStorage.getItem(STUDY_GROUP_STORAGE_KEY);
      if (saved === 'A' || saved === 'B' || saved === 'C') return saved;
    } catch (err){ /* storage unavailable */ }
    return 'A';
  })();
  // B (chat) and C (chat + suggestion buttons) share the chat page
  const CHAT_GROUPS = ['B', 'C'];
  const IS_CHAT_GROUP = CHAT_GROUPS.includes(STUDY_GROUP);

  // Participant id for the study data — like the group: ?pid=P001 wins and
  // is remembered (localStorage); otherwise the saved one; otherwise "TEST".
  // Never shown on screen.
  const PID_STORAGE_KEY = 'pictameal:pid';
  const PARTICIPANT_ID = (() => {
    const ok = v => /^[A-Za-z0-9_-]{1,40}$/.test(v);
    const fromUrl = (new URLSearchParams(location.search).get('pid') || '').trim();
    if (ok(fromUrl)){
      try { localStorage.setItem(PID_STORAGE_KEY, fromUrl); } catch (err){ /* storage unavailable */ }
      return fromUrl;
    }
    try {
      const saved = localStorage.getItem(PID_STORAGE_KEY);
      if (saved && ok(saved)) return saved;
    } catch (err){ /* storage unavailable */ }
    return 'TEST';
  })();

  // Lunch-box / meal id for the study data — ?meal=M01 (letters, digits, - or
  // _, up to 20): like pid, the URL wins and is remembered; otherwise the
  // saved one; otherwise ''. Never shown on screen.
  const MEAL_ID_STORAGE_KEY = 'pictameal:mealId';
  const MEAL_ID = (() => {
    const ok = v => /^[A-Za-z0-9_-]{1,20}$/.test(v);
    const fromUrl = (new URLSearchParams(location.search).get('meal') || '').trim();
    if (ok(fromUrl)){
      try { localStorage.setItem(MEAL_ID_STORAGE_KEY, fromUrl); } catch (err){ /* storage unavailable */ }
      return fromUrl;
    }
    try {
      const saved = localStorage.getItem(MEAL_ID_STORAGE_KEY);
      if (saved && ok(saved)) return saved;
    } catch (err){ /* storage unavailable */ }
    return '';
  })();

  // Upload a compressed copy of each meal photo with the record
  // (Firestore "photos" collection). false = never upload photos.
  const SAVE_PHOTOS = true;

  // Countable foods (/api/detect count): the units, and 1..COUNT_MAX
  const COUNT_UNITS = ['隻', '顆', '個', '片', '根', '塊', '粒', '條'];
  const COUNT_MAX = 50;
  // (11/17) grams the user gave stay with the food: 「鴨肉 180 克」
  const gramsText = d => (d && d.detail && Number.isInteger(d.detail.portionGrams) ? ` ${d.detail.portionGrams} 克` : '');
  // (audit 11/17) input limits that keep a record valid for the backend (records.js)
  const DISH_NAME_MAX = 40;
  const CHAT_MESSAGE_MAX = 500;
  const withCount = (name, d) => (d && d.count ? `${name} ×${d.count}` : d && d.countable ? `${name} ×?` : name) + gramsText(d);

  // App version stored with every record = sw.js's CACHE_NAME (read from the
  // cached sw.js, so it is the version of the shell actually running).
  let APP_VERSION = 'unknown';
  fetch('./sw.js').then(r => r.text()).then(t => {
    const m = /CACHE_NAME\s*=\s*['"]([^'"]+)['"]/.exec(t);
    if (m) APP_VERSION = m[1];
  }).catch(() => {});

  // Page 3 (this recognize screen) is a read-only "initial result" view for
  // both groups: a numbered marker + name per dish, no editing. The editing
  // machinery (confirm dots, × delete, manual + box, low-confidence picker,
  // auto-advance, progress text) is kept in code for Page 4 but switched
  // off here — via this flag in JS and the .recognize-preview class in CSS.
  const RECOGNIZE_PREVIEW_ONLY = true;
  recognizeScreen.classList.toggle('recognize-preview', RECOGNIZE_PREVIEW_ONLY);

  // Every saved meal, with its group and each dish's full-photo box — the
  // data a later upload / Page 4 needs (the Diary cards are only a view).
  const mealRecords = [];
  const finishRecognizeBtn = document.getElementById('finishRecognizeBtn');

  const strip      = document.getElementById('strip');
  const emptyState = document.getElementById('emptyState');
  const countTag   = document.getElementById('countTag');
  const toast       = document.getElementById('toast');

  let stream = null;
  let currentPhotoData = null;
  // Study data for the meal in progress (times, AI originals, edits, API
  // errors) — reset for every new photo, saved with the record.
  let currentMealMeta = null;
  function newMealMeta(){
    return {
      startedAt: new Date().toISOString(), nextAt: null,
      aiDetections: [],
      editLog: { renameCount: 0, fieldSetCount: 0, fieldChangeCount: 0, deletedDishes: [], addedDishes: [], diaryEditCount: 0, diaryDeletedDishes: [] },
      apiErrors: []
    };
  }
  // opts.event === false: the caller logs its own event (e.g. ai_request_failed)
  function logApiError(api, message, opts = {}){
    if (opts.event !== false) logEvent('error', { actor: 'system', status: 'failed', detail: { api, message: String(message || '').slice(0, 200) } });
    if (!currentMealMeta) return;
    currentMealMeta.apiErrors.push({ api, at: new Date().toISOString(), message: String(message || '').slice(0, 200) });
  }

  /* ---------- timing + interaction events (all groups) ----------
     One "task" per meal: task_start (the user taps 開始拍照) … final_confirmed
     (完成). Every event: { seq, event, at, elapsedMs (performance.now() since
     task_start), page, actor, target, field, before, after, attemptId, source,
     status, detail }. Never the chat's own words (those are in chat.messages).
     Saved with the record (events, times.*, userActionCount); the task ends
     when the record is saved. */
  const MAX_EVENTS = 3000;
  let currentTask = null;
  function startTask(detail){
    const previous = currentTask; // (11/13) an attempt that was never saved
    currentTask = {
      t0: performance.now(), events: [], capped: false, attempts: 0,
      marks: {}, // event name -> { at, ms } of its first occurrence
      finalConfirmed: false,
      aiAttempts: previous && previous.aiAttempts ? previous.aiAttempts.slice() : []
    };
    carryPreviousAttempt(previous, currentTask);
    flushPreTask(currentTask); // (11/13) taps made before this meal started
    logEvent('task_start', { actor: 'user', detail: detail || null });
  }
  function currentPageName(){
    const s = phone.dataset.screen;
    try { if (s === 'report' && chatMode) return 'chat'; } catch (err){ /* not set up yet */ }
    return s || null;
  }
  // A new correction attempt id: C01, C02 … (B/C: one per message sent;
  // A: one per committed change — see README)
  function nextAttemptId(){
    if (!currentTask) return null;
    currentTask.attempts += 1;
    return `C${String(currentTask.attempts).padStart(2, '0')}`;
  }
  function logEvent(event, o = {}){
    const task = currentTask;
    if (!task || task.capped) return null;
    const ms = Math.round(performance.now() - task.t0);
    const at = new Date().toISOString();
    if (task.events.length >= MAX_EVENTS - 1){
      // the last slot says why nothing more was recorded
      task.capped = true;
      task.events.push({ seq: task.events.length + 1, event: 'error', at, elapsedMs: ms, page: currentPageName(), actor: 'system',
        target: null, field: null, before: null, after: null, attemptId: null, source: null, status: 'failed',
        detail: { reason: 'event-limit', max: MAX_EVENTS, note: `已達每餐 ${MAX_EVENTS} 筆事件上限,之後的事件不再記錄` } });
      return null;
    }
    const e = {
      seq: task.events.length + 1, event, at, elapsedMs: ms,
      page: o.page !== undefined ? o.page : currentPageName(),
      actor: o.actor || 'system',
      target: o.target ?? null, field: o.field ?? null,
      before: o.before === undefined ? null : o.before, after: o.after === undefined ? null : o.after,
      attemptId: o.attemptId ?? null, source: o.source ?? null,
      status: o.status || 'success', detail: o.detail ?? null
    };
    task.events.push(e);
    if (!task.marks[event]) task.marks[event] = { at, ms };
    return e;
  }
  /* (11/13) Taps made when no meal is in progress (the start page's 查看教學,
     the Diary's camera button …) are kept here and written into the NEXT
     meal's events, before its task_start (elapsedMs 0, detail.beforeTask,
     detail.msBeforeTaskStart). At most PRE_TASK_MAX, none older than
     PRE_TASK_MAX_AGE_MS. Never counted. */
  const PRE_TASK_MAX = 30;
  const PRE_TASK_MAX_AGE_MS = 30 * 60 * 1000;
  let preTaskEvents = [];
  function bufferPreTask(event, o){
    const now = performance.now();
    preTaskEvents = preTaskEvents.filter(x => now - x.t < PRE_TASK_MAX_AGE_MS).slice(-(PRE_TASK_MAX - 1));
    preTaskEvents.push({ t: now, at: new Date().toISOString(), event, page: o.page !== undefined ? o.page : currentPageName(),
      actor: o.actor || 'user', target: o.target ?? null, field: o.field ?? null,
      before: o.before === undefined ? null : o.before, after: o.after === undefined ? null : o.after,
      source: o.source ?? null, status: o.status || 'success', detail: o.detail ?? null });
  }
  /* (11/13) An attempt that was left before saving (a photo retaken from
     Page 4, a meal left half-filled …) is not thrown away: its events go
     into the next meal first, unchanged except elapsedMs 0 and
     detail.previousAttempt: true + prevElapsedMs (its own elapsed time).
     They come before this meal's task_start, so they never change its
     marks, times or userActionCount. (At most PREVIOUS_ATTEMPT_MAX events.) */
  const PREVIOUS_ATTEMPT_MAX = 1500;
  function carryPreviousAttempt(prev, task){
    if (!prev || !prev.events || !prev.events.length) return;
    prev.events.slice(-PREVIOUS_ATTEMPT_MAX).forEach(e => {
      const d = e.detail || {};
      task.events.push({ ...e, seq: task.events.length + 1, elapsedMs: 0, attemptId: null,
        detail: { ...d, previousAttempt: true,
          // (carried twice: keep the original numbers)
          prevElapsedMs: d.previousAttempt ? d.prevElapsedMs : e.elapsedMs,
          ...(e.attemptId || d.prevAttemptId ? { prevAttemptId: d.prevAttemptId || e.attemptId } : {}) } });
    });
  }
  function flushPreTask(task){
    const now = performance.now();
    preTaskEvents.filter(x => now - x.t < PRE_TASK_MAX_AGE_MS).forEach(x => {
      task.events.push({ seq: task.events.length + 1, event: x.event, at: x.at, elapsedMs: 0, page: x.page, actor: x.actor,
        target: x.target, field: x.field, before: x.before, after: x.after, attemptId: null, source: x.source, status: x.status,
        detail: { ...(x.detail || {}), beforeTask: true, msBeforeTaskStart: Math.max(0, Math.round(task.t0 - x.t)) } });
    });
    preTaskEvents = [];
  }
  /* (11/13) A change made in the Diary AFTER the meal was saved (✏️, 刪除菜色,
     刪除整餐, ＋新增菜色 …) goes into that saved record's own events with
     detail.afterFinal: true — never into the running meal, never counted,
     never part of its times (userActionCount / totalSec / correctionSec were
     fixed at the save). elapsedMs = time since that meal's task_start. */
  const diaryDishRecord = new WeakMap(); // a Diary dish -> its saved record
  function logAfterFinal(record, event, o = {}){
    if (!record) return null;
    // (all of them are diary_*: never mistaken for the meal's own events)
    if (!/^diary_/.test(event)) event = `diary_${event}`;
    const events = Array.isArray(record.events) ? record.events : (record.events = []);
    if (events.length >= MAX_EVENTS) return null;
    const t = record.times || {};
    const start = Date.parse(t.taskStartAt || t.startedAt || '');
    const e = {
      seq: events.length + 1, event, at: new Date().toISOString(),
      elapsedMs: Number.isFinite(start) ? Math.max(0, Date.now() - start) : 0,
      page: o.page !== undefined ? o.page : currentPageName(),
      actor: o.actor || 'user', target: o.target ?? null, field: o.field ?? null,
      before: o.before === undefined ? null : o.before, after: o.after === undefined ? null : o.after,
      attemptId: null, source: o.source ?? null, status: o.status || 'success',
      detail: { ...(o.detail || {}), afterFinal: true }
    };
    events.push(e);
    // kept on this device and uploaded again (debounced, same record id)
    if (mealRecords.includes(record)) syncRecordSoon(record);
    return e;
  }
  // A tap that is not part of a correction (navigation, photo, zoom, voice,
  // calorie details …): into the running meal; during the Diary's
  // 「＋新增菜色」 photo into that saved meal (afterFinal); with no meal at all
  // into the pre-task buffer. Only recorded — none of these is counted.
  function logUserAction(event, o = {}){
    const target = addDishTargetMeal && addDishTargetMeal.record;
    if (target) return logAfterFinal(target, event, o);
    if (currentTask) return logEvent(event, { actor: 'user', ...o });
    bufferPreTask(event, { actor: 'user', ...o });
    return null;
  }

  // final_confirmed once per task (a double tap is not a second one)
  function logFinalConfirmed(detail){
    if (!currentTask || currentTask.finalConfirmed) return;
    currentTask.finalConfirmed = true;
    logEvent('final_confirmed', { actor: 'user', detail: detail || null });
  }
  /* ---------- scenario questions (11/01, all three groups) ----------
     After 「完成」 and before saving, the questions (3 since 11/14) of field-defaults.js
     SCENARIO_PROMPTS are asked in order, one per page (A) / message (B, C),
     each once; the meal is saved only after the last. Answers: 'none'
     (沒有,下一題), 'edit' (A, question 3 (3–4 before 11/14): back to the dishes), 'text'
     (A: a food typed for questions 1–2; B/C: the user's chat answer). */
  const SCENARIO_PROMPTS = FIELD_DEFAULTS.SCENARIO_PROMPTS;
  function scenarioState(){
    if (!currentMealMeta) return null;
    if (!currentMealMeta.scenario) currentMealMeta.scenario = { next: 1, answers: [], added: [] };
    return currentMealMeta.scenario;
  }
  // a question that just appeared ignores taps for a moment, so a quick
  // double tap on 「沒有，下一題」 can't also answer the next question
  const SCENARIO_TAP_GUARD_MS = 400;
  let scenarioShownAt = 0;
  const scenarioTapTooSoon = () => performance.now() - scenarioShownAt < SCENARIO_TAP_GUARD_MS;
  function logScenarioShown(no){
    scenarioShownAt = performance.now();
    logEvent('scenario_prompt_shown', { actor: 'system', detail: { no, group: STUDY_GROUP } });
  }
  // events never carry the typed words; the record keeps A's added food names
  // input: 'button' (沒有,下一題 / 有,回去修改), 'typed' (A: a food typed
  // and sent) or 'message' (B/C: a chat message) — decides how it is counted
  function recordScenarioAnswer(no, answer, extra, input, attemptId, source){
    const st = scenarioState();
    if (st) st.answers.push({ no, answer, input, at: new Date().toISOString(), ...(extra || {}) });
    // (B/C: the message's attemptId links it to its message_submitted)
    // (12/11) question 1: the dish the food is under (detail.underDish, added field)
    const under = extra && Number.isInteger(extra.underDish) ? { underDish: extra.underDish } : {};
    logEvent('scenario_answered', { actor: 'user', attemptId: attemptId || null, source: source || null, detail: { no, answer, input, ...under } });
  }
  function scenarioRecord(){
    const st = scenarioState();
    if (!st) return null;
    // each added food with its name now (renamed later?) — deleted ones stay, marked
    const now = id => (reportExtraDets.concat(typeof chatExtraDets !== 'undefined' ? chatExtraDets : [])).find(d => d.id === id);
    const added = st.added.map(a => { const d = now(a.dishId); return { ...a, ...(d ? { finalName: splitNameConfidence(d.name || '').name } : {}) }; });
    return { prompts: SCENARIO_PROMPTS.slice(), answers: st.answers.slice(), added };
  }

  // The first user change / message after the AI draft (firstEditAt)
  const FIRST_EDIT_EVENTS = ['field_set', 'field_changed', 'dish_renamed', 'count_changed', 'dish_added', 'dish_deleted', 'message_submitted'];
  // userActionCount (provisional rule, README): user events of these kinds
  // from ai_draft_displayed to final_confirmed; edit_opened only when the
  // user opened it. Same rule for all groups: tapping a dish = 1, finishing a
  // text input = 1, a send / confirm = 1 — so a typed or dictated message is
  // 2 (input + send) and a suggestion tap 1; a typed rename 2 (input +
  // confirm) and a picked one 1; everything else 1.
  function userActionWeight(e){
    if (e.event === 'message_submitted') return e.source === 'suggestion' ? 1 : 2;
    if (e.event === 'composite_ratio_set') return 2;
    if (e.event === 'dish_renamed' || e.event === 'scenario_food_edited') return e.detail && e.detail.inputType === 'typed' ? 2 : 1;
    // (11/17) grams typed on the 份量 page: input 1 + confirm 1 (like a typed rename)
    if ((e.event === 'field_set' || e.event === 'field_changed') && e.field === 'portionGrams' && e.detail && e.detail.inputType === 'typed') return 2;
    // (11/01 fix) a scenario answer: a button = 1; text typed and sent = 2
    // (input + send, like a typed rename); a chat message = 0 here, because
    // its message_submitted already counts the 2
    if (e.event === 'scenario_answered'){
      const input = e.detail && e.detail.input;
      return input === 'message' || input === 'suggestion' ? 0 : input === 'typed' ? 2 : 1;
    }
    return 1;
  }
  // (step_next / step_back / photo_expanded / photo_collapsed are logged but not counted — 待老師確認)
  // (11/01) finish_pressed = each tap on 「完成」 (counted); final_confirmed is
  // now logged when the meal is really saved, after the last scenario answer,
  // and is no longer counted (it is not a tap of its own) — 待研究助理確認
  // (12/11) scenario_under_dish_selected = tapping a dish (question 1) = 1, like item_selected
  // (12/11) question 2's chips: scenario_food_edited (typed: input + confirm = 2,
  // like a typed rename) / scenario_food_deleted (1, like dish_deleted)
  // (12/11) composite_ratio_set (A, typed / said ratio: input + confirm = 2)
  const USER_ACTION_EVENTS = ['finish_pressed', 'scenario_answered', 'scenario_under_dish_selected', 'scenario_food_edited', 'scenario_food_deleted', 'composite_ratio_set', 'dish_reviewed', 'options_next', 'item_selected', 'edit_opened', 'field_set', 'field_changed', 'dish_renamed', 'count_changed', 'dish_added', 'dish_deleted', 'message_submitted'];
  // What goes onto the record: events, the new times and userActionCount.
  function taskSummary(){
    const task = currentTask;
    if (!task) return null;
    const m = task.marks;
    const fin = m.final_confirmed;
    // (11/13) no AI draft because detection failed: the failure message on
    // screen (ai_failure_displayed) starts correctionSec, preEditDelaySec and
    // userActionCount instead (same rules otherwise); aiProcessingSec stays
    // photo -> draft (null), the wait for the failure is aiWaitSec
    const draft = m.ai_draft_displayed || m.ai_failure_displayed;
    const sec = (a, b) => (a && b ? Math.round((b.ms - a.ms) / 100) / 10 : null);
    // (11/13) only THIS attempt's events: the carried ones of an earlier,
    // unsaved attempt (detail.previousAttempt) and taps made before the meal
    // (detail.beforeTask) sit before task_start and never count here
    const own = task.events.filter(e => !(e.detail && (e.detail.previousAttempt || e.detail.beforeTask)));
    const seqOf = name => (own.find(e => e.event === name) || {}).seq || null;
    const draftSeq = seqOf('ai_draft_displayed') || seqOf('ai_failure_displayed');
    const finSeq = seqOf('final_confirmed');
    // (11/01) only changes made before the first scenario question — answers to
    // the questions never count as the first edit, in any group (a 完成 that was
    // cancelled at the 資訊不完整 prompt doesn't cut it off)
    // (12/11) question 1 is asked at the START now: the cut is the last
    // question (asked after 「完成」); question 1's answers are never edits
    // (its dish_added are system events, scenario_* are not FIRST_EDIT_EVENTS)
    const finishSeq = (own.find(e => e.event === 'scenario_prompt_shown' && e.detail && e.detail.no === SCENARIO_PROMPTS.length) || {}).seq || Infinity;
    const firstEdit = draftSeq ? own.find(e => e.seq > draftSeq && e.seq < finishSeq && e.actor === 'user' && FIRST_EDIT_EVENTS.includes(e.event)) : null;
    const userActionCount = draftSeq && finSeq ? own.filter(e => e.seq >= draftSeq && e.seq <= finSeq
      && e.actor === 'user' && USER_ACTION_EVENTS.includes(e.event)).reduce((n, e) => n + userActionWeight(e), 0) : null;
    return {
      events: task.events.slice(),
      times: {
        taskStartAt: m.task_start ? m.task_start.at : null,
        photoConfirmedAt: m.photo_confirmed ? m.photo_confirmed.at : null,
        aiDraftAt: m.ai_draft_displayed ? m.ai_draft_displayed.at : null,
        ...(m.ai_draft_displayed || !m.ai_failure_displayed ? {} : {
          aiFailedAt: m.ai_failure_displayed.at,
          aiWaitSec: sec(m.photo_confirmed, m.ai_failure_displayed)
        }),
        firstEditAt: firstEdit ? firstEdit.at : null,
        finalConfirmedAt: fin ? fin.at : null,
        totalSec: sec(m.task_start, fin),
        correctionSec: sec(draft, fin),
        aiProcessingSec: sec(m.photo_confirmed, m.ai_draft_displayed),
        preEditDelaySec: firstEdit ? sec(draft, { ms: firstEdit.elapsedMs }) : null,
        // (11/01) the scenario questions: question 1 shown -> the last question answered
        // (correctionSec includes this time; this lets analysis take it out)
        scenarioSec: (() => {
          const first = own.find(e => e.event === 'scenario_prompt_shown' && e.detail && e.detail.no === 1);
          const last = own.filter(e => e.event === 'scenario_answered' && e.detail && e.detail.no === SCENARIO_PROMPTS.length).pop();
          return first && last ? sec({ ms: first.elapsedMs }, { ms: last.elapsedMs }) : null;
        })(),
        // (12/11) new: question 1 (now at the start) and question 2 (after 完成)
        // each on its own, first shown -> its last answer (scenarioSec keeps its definition)
        ...(() => {
          const shown = no => own.find(e => e.event === 'scenario_prompt_shown' && e.detail && e.detail.no === no);
          const lastAns = no => own.filter(e => e.event === 'scenario_answered' && e.detail && e.detail.no === no).pop();
          const span = no => (shown(no) && lastAns(no) ? sec({ ms: shown(no).elapsedMs }, { ms: lastAns(no).elapsedMs }) : null);
          return { scenario1Sec: span(1), scenario2Sec: span(2) };
        })()
      },
      userActionCount,
      // (11/13) every photo's AI draft in this meal, oldest first — a failed
      // attempt before a retake stays visible (aiDraftStatus = the saved photo's)
      aiDraftAttempts: (task.aiAttempts || []).slice(-20),
      ...(task.capped ? { eventsCapped: true } : {})
    };
  }
  // A dish's number on screen (markers / chat list) — events refer to it
  function dishNoOf(det){
    try { if (chatMode) return chatAllDets().indexOf(det) + 1 || null; } catch (err){ /* not set up yet */ }
    const i = currentDetections.indexOf(det);
    if (i >= 0) return i + 1;
    // (A: a food added through the scenario questions, numbered after the photo's)
    const j = typeof reportExtraDets !== 'undefined' ? reportExtraDets.indexOf(det) : -1;
    return j >= 0 ? currentDetections.length + j + 1 : null;
  }
  document.addEventListener('pictameal:api-error', e => {
    if (reportActive) logApiError(e.detail.api, e.detail.message);
  });
  let mealCount = 0;
  // Set while the camera is being used to add one more dish to an already-
  // saved meal record, instead of starting a brand-new one — holds refs to
  // that meal card's own dish-list container and dish-count label. Cleared
  // whenever the user bails out (Home/Diary) without actually taking a photo.
  let addDishTargetMeal = null;

  /* ---------- toast ---------- */
  let toastTimer = null;
  function showToast(msg){
    toast.textContent = msg;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('show'), 2200);
  }

  /* ---------- screen navigation: iOS-style push/pop slide ---------- */
  // Order of screens along the main flow, used only to decide whether a
  // transition is a forward "push" (slide from the right) or a backward
  // "pop" (slide from the left) — diary sits after recognize since it's
  // reached once a meal is saved, or from the tab bar.
  const SCREEN_ORDER = ['start', 'camera', 'review', 'recognize', 'report', 'diary'];

  function getScreenEl(name){
    return document.querySelector(`.screen[data-screen="${name}"]`);
  }

  let pendingSlideCleanup = null;

  function finishSlide(fromEl, toEl){
    fromEl.classList.remove('active', 'slide-exit', 'slide-enter', 'slide-start');
    toEl.classList.remove('slide-enter', 'slide-exit', 'slide-start');
    toEl.classList.add('active');
    phone.classList.remove('slide-push', 'slide-pop');
  }

  function slideToScreen(fromEl, toEl, isForward){
    // If a previous transition is still in flight (rapid navigation),
    // snap it straight to its end state before starting the new one.
    if (pendingSlideCleanup){
      pendingSlideCleanup();
      pendingSlideCleanup = null;
    }

    phone.classList.remove('slide-push', 'slide-pop');
    phone.classList.add(isForward ? 'slide-push' : 'slide-pop');

    fromEl.classList.remove('active');
    fromEl.classList.add('slide-exit');
    toEl.classList.add('slide-enter', 'slide-start');

    // Commit the entering screen's off-screen starting position before
    // moving it, so the browser has a real "before" frame to animate from.
    void toEl.offsetWidth;

    const cleanup = () => {
      toEl.removeEventListener('transitionend', onTransitionEnd);
      clearTimeout(fallbackTimer);
      finishSlide(fromEl, toEl);
      pendingSlideCleanup = null;
    };
    function onTransitionEnd(e){
      if (e.target === toEl && e.propertyName === 'transform') cleanup();
    }
    toEl.addEventListener('transitionend', onTransitionEnd);
    const fallbackTimer = setTimeout(cleanup, 420);
    pendingSlideCleanup = cleanup;

    requestAnimationFrame(() => {
      toEl.classList.remove('slide-start');
    });
  }

  function goToScreen(name){
    const fromName = phone.dataset.screen;

    // Leaving the recognize screen for any reason (home icon, the
    // auto-advance itself) should drop a pending auto-advance — it must
    // never fire later while the user is looking at some other screen.
    if (fromName === 'recognize' && name !== 'recognize' && typeof cancelAutoAdvance === 'function'){
      cancelAutoAdvance();
    }

    // Bailing out to Home or Diary without ever taking the add-dish photo
    // (the success path itself already clears this before navigating away,
    // so this is purely a safety net for an abandoned attempt).
    if (name === 'start' || name === 'diary'){
      addDishTargetMeal = null;
    }

    steps.forEach(li => {
      li.classList.toggle('active', li.dataset.step === name);
      const order = ['start', 'camera', 'review', 'recognize'];
      li.classList.toggle('done', order.indexOf(li.dataset.step) < order.indexOf(name));
    });
    phone.dataset.screen = name;
    // (the Diary's "+ 新增菜色" photo belongs to a saved meal, not this task)
    if (name !== fromName && !addDishTargetMeal) logEvent('page_view', { actor: 'system', detail: { from: fromName || null } });
    if (name === 'camera') openCamera();
    else closeCamera();

    if (name === fromName) return;

    const fromEl = getScreenEl(fromName);
    const toEl = getScreenEl(name);
    if (!fromEl || !toEl){
      screens.forEach(s => s.classList.toggle('active', s.dataset.screen === name));
      return;
    }

    const isForward = SCREEN_ORDER.indexOf(name) > SCREEN_ORDER.indexOf(fromName);
    slideToScreen(fromEl, toEl, isForward);
  }

  cameraDiaryBtn.addEventListener('click', () => {
    logUserAction('back', { detail: { to: 'diary', from: 'camera' } });
    goToScreen('diary');
  });
  diaryCameraBtn.addEventListener('click', () => {
    logUserAction('back', { detail: { to: 'start', from: 'diary' } });
    goToScreen('start');
  });

  function openUsageModal(){
    usageModal.hidden = false;
  }

  function closeUsageModal(){
    usageModal.hidden = true;
  }

  usageLink.addEventListener('click', e => {
    e.preventDefault();
    logUserAction('tutorial_opened');
    openUsageModal();
  });
  usageModalClose.addEventListener('click', () => { logUserAction('tutorial_closed', { detail: { via: 'close' } }); closeUsageModal(); });
  usageConfirmBtn.addEventListener('click', () => { logUserAction('tutorial_closed', { detail: { via: 'confirm' } }); closeUsageModal(); });
  // task_start = 開始拍照. Coming back to it before a photo was confirmed
  // keeps the same task; after a confirmed photo (that meal was left
  // unfinished) it starts a new one.
  toCameraBtn.addEventListener('click', () => {
    if (!currentTask || currentTask.marks.photo_confirmed) startTask({ entry: 'start-button' });
    goToScreen('camera');
  });
  startHomeBtn?.addEventListener('click', () => goToScreen('start'));
  cameraHomeBtn?.addEventListener('click', () => {
    if (!addDishTargetMeal) logUserAction('back', { detail: { to: 'start' } });
    else logAfterFinal(addDishTargetMeal.record, 'cancel', { detail: { what: 'diary-add-dish', to: 'start' } });
    goToScreen('start');
  });
  retakeBtn.addEventListener('click', () => {
    if (!addDishTargetMeal) logEvent('back', { actor: 'user', detail: { to: 'camera', what: 'retake' } });
    else logAfterFinal(addDishTargetMeal.record, 'back', { detail: { to: 'camera', what: 'retake', via: 'diary-add-dish' } });
    goToScreen('camera');
  });

  /* ---------- camera ---------- */
  async function openCamera(){
    cameraIdle.classList.remove('hidden');
    cameraStatus.textContent = '正在開啟鏡頭…';
    retryCamBtn.hidden = true;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false
      });
      video.srcObject = stream;
      video.classList.add('active');
      cameraIdle.classList.add('hidden');
      shotBtn.disabled = false;
    } catch (err){
      cameraStatus.textContent = '無法開啟鏡頭,請確認權限已允許,或改用「從相簿選」';
      retryCamBtn.hidden = false;
      shotBtn.disabled = true;
    }
  }

  function closeCamera(){
    if (stream){
      stream.getTracks().forEach(t => t.stop());
      stream = null;
    }
    video.classList.remove('active');
    shotBtn.disabled = true;
  }

  retryCamBtn.addEventListener('click', () => { logUserAction('camera_retry'); openCamera(); });

  function updateLastShotThumb(dataUrl){
    lastShotThumb.src = dataUrl;
    lastShotThumb.hidden = false;
    if (cameraThumbPlaceholder) cameraThumbPlaceholder.hidden = true;
  }

  let currentPhotoSource = null; // 'camera' | 'library' (for photo_confirmed)
  function useDataUrl(dataUrl, source){
    currentPhotoData = dataUrl;
    currentPhotoSource = source || null;
    reviewImg.src = dataUrl;
    updateLastShotThumb(dataUrl);
    goToScreen('review');
  }

  shotBtn.addEventListener('click', () => {
    if (!stream) return;
    logUserAction('photo_taken', { detail: { via: 'camera' } });
    const w = video.videoWidth || 640;
    const h = video.videoHeight || 480;
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d').drawImage(video, 0, 0, w, h);
    useDataUrl(canvas.toDataURL('image/jpeg', 0.92), 'camera');
  });

  // 從相簿選: the tap that opens the picker, then the picked photo
  document.getElementById('pickFromLibraryLabel')?.addEventListener('click', e => {
    if (e.target === fileInput) return; // (the label's own click re-dispatched to the input)
    logUserAction('library_opened');
  });
  fileInput.addEventListener('change', e => {
    const file = e.target.files[0];
    if (!file || !file.type.startsWith('image/')){
      if (!file) logUserAction('library_closed', { status: 'cancelled' });
      return;
    }
    logUserAction('photo_picked', { detail: { via: 'library', type: file.type, bytes: file.size } });
    const reader = new FileReader();
    reader.onload = ev => useDataUrl(ev.target.result, 'library');
    reader.readAsDataURL(file);
    // (audit 11/17) the same photo picked again after 重拍 must fire 'change' again
    fileInput.value = '';
  });

  /* ---------- confirm upload -> log entry ---------- */
  function timestamp(){
    const d = new Date();
    const pad = n => String(n).padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function formatDishDetail(detail){
    if (!detail) return '';
    const parts = [];

    // (no container: the field was removed 10/22; old records keep the value)
    if (detail.size) {
      parts.push(detail.size);
    }
    if (detail.cookingMethod) {
      parts.push(detail.cookingMethod);
    }
    if (detail.sugar) {
      parts.push(detail.sugar);
    }
    if (detail.salt) {
      parts.push(detail.salt.replace(/\s+/g, ''));
    }
    return parts.join('・');
  }

  // Split "菜名(97%)" into the dish name and the confidence number, so the
  // bounding-box label can show the name as the primary text and the
  // confidence as a smaller, secondary detail.
  function splitNameConfidence(fullName){
    const match = /^(.*?)\((\d+%)\)$/.exec(fullName || '');
    return match ? { name: match[1], confidence: match[2] } : { name: fullName || '', confidence: '' };
  }

  function renderDetLabel(labelEl, det){
    const base = det && !det.loading && det.name ? det.name : '辨識中…';
    const { name, confidence } = splitNameConfidence(base);
    // Page 3/4 labels are just "name + confidence" — the filled-in details
    // live in Page 4's panel, and would only make crowded labels longer.
    const detailText = det && !RECOGNIZE_PREVIEW_ONLY ? formatDishDetail(det.detail) : '';

    labelEl.innerHTML = '';
    const lineEl = document.createElement('span');
    lineEl.className = 'det-label-line';
    labelEl.appendChild(lineEl);
    const nameEl = document.createElement('span');
    nameEl.className = 'det-label-name';
    nameEl.textContent = det && !det.loading ? withCount(name, det) : name;
    lineEl.appendChild(nameEl);

    const metaText = [confidence, detailText].filter(Boolean).join(' · ');
    if (metaText){
      const metaEl = document.createElement('span');
      metaEl.className = 'det-label-meta';
      metaEl.textContent = metaText;
      lineEl.appendChild(metaEl);
    }

    // Page 4 only (results exist only after a dish is filled in): the dish's
    // estimated calories, small, at the end of the label.
    const kcalState = det && window.PictaCalorie ? window.PictaCalorie.getState(det.id) : null;
    const kcalText = kcalState ? window.PictaCalorie.labelText(kcalState) : '';
    if (kcalText){
      const kcalEl = document.createElement('span');
      kcalEl.className = `det-label-kcal ${window.PictaCalorie.labelClass(kcalState)}`.trim();
      kcalEl.textContent = kcalText;
      labelEl.appendChild(kcalEl);
    }
  }

  // Line icons (not emoji — emoji glyphs carry their own fixed colors and
  // ignore CSS `color`, so a uniform purple line-icon look needs real SVG)
  // for each attribute row, matching the reference UI's icon style.
  const DIARY_ICON_COOKING = '<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><circle cx="10" cy="13" r="6" fill="none" stroke="currentColor" stroke-width="1.6"/><line x1="15" y1="10" x2="20" y2="6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
  const DIARY_ICON_PORTION = '<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M4 11h16a8 8 0 0 1-16 0Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M8 11c0-2.2 1.8-4 4-4s4 1.8 4 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
  const DIARY_ICON_SUGAR = '<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
  const DIARY_ICON_SALT = '<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M9.5 4h5l.9 2.5h-6.8Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M8.4 6.5h7.2L14.4 19a1 1 0 0 1-1 1h-2.8a1 1 0 0 1-1-1Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><circle cx="10.8" cy="10" r=".6" fill="currentColor"/><circle cx="13.2" cy="10" r=".6" fill="currentColor"/><circle cx="12" cy="12.4" r=".6" fill="currentColor"/></svg>';

  // The paper's AI only recognizes the dish name — portion/cooking/sugar/
  // salt are always filled in by the user by hand, for every dish, not as
  // an occasional correction. Since that makes it a mandatory per-dish step
  // rather than a rare fix, the spec's separate "Edit" (name) and "Expand"
  // (attributes) entries are merged into one ✏️ editor here, instead of
  // making the user open two different places to describe one dish.
  const DIARY_ATTR_FIELDS = [
    { icon: DIARY_ICON_COOKING, get: d => d.cookingMethod || '' },
    { icon: DIARY_ICON_PORTION, get: d => {
      const parts = [];
      if (d.size) parts.push(d.size);
      return parts.join('・');
    } },
    { icon: DIARY_ICON_SUGAR, get: d => d.sugar || '' },
    { icon: DIARY_ICON_SALT, get: d => d.salt ? d.salt.replace(/\s+/g, '') : '' }
  ];

  // One row per saved dish in the Diary: its own bounding-box crop thumbnail,
  // name, a bordered block listing cooking method / portion / sugar / salt
  // (blank until the user fills them in — no placeholder example text), and
  // three actions: 🎤 voice-correct the name, ✏️ open the merged name +
  // attributes editor, 🗑️ delete this dish.
  function renderDiaryDishRow(dish, meta){
    if (meta && meta.record) diaryDishRecord.set(dish, meta.record);
    // (11/13) the dish's place in the saved meal (1-based), for event targets
    const dishNoInRecord = () => (meta && meta.record && Array.isArray(meta.record.dishes) ? meta.record.dishes.indexOf(dish) + 1 || null : null);
    const row = document.createElement('div');
    row.className = 'meal-dish-row';

    const thumb = document.createElement('img');
    thumb.className = 'meal-dish-thumb';
    thumb.src = dish.thumbUrl || '';
    thumb.alt = dish.name || '';
    row.appendChild(thumb);

    const body = document.createElement('div');
    body.className = 'meal-dish-body';

    const nameEl = document.createElement('span');
    nameEl.className = 'meal-dish-name';
    nameEl.textContent = withCount(dish.name, dish);
    const headEl = document.createElement('div');
    headEl.className = 'meal-dish-head';
    headEl.appendChild(nameEl);
    body.appendChild(headEl);

    // Saved calories (same tag + explanation as Page 4). Only dishes saved
    // with a result have one — older records and Group B show nothing.
    const kcalTag = document.createElement('button');
    kcalTag.type = 'button';
    kcalTag.className = 'kcal-tag';
    kcalTag.setAttribute('aria-expanded', 'false');
    const kcalExplain = document.createElement('div');
    kcalExplain.className = 'kcal-explain';
    kcalExplain.hidden = true;
    let kcalOpen = false;
    let kcalLoading = false;
    const renderKcal = () => {
      const st = kcalLoading ? { status: 'loading' } : window.PictaCalorie.fromSaved(dish.nutrition);
      const expandable = !!st && st.status !== 'loading';
      if (!expandable) kcalOpen = false;
      kcalTag.hidden = !st;
      window.PictaCalorie.renderBadge(kcalTag, st);
      kcalTag.disabled = !expandable;
      kcalTag.setAttribute('aria-expanded', String(kcalOpen));
      kcalExplain.hidden = !kcalOpen;
      if (kcalOpen) window.PictaCalorie.renderExplain(kcalExplain, st);
    };
    kcalTag.addEventListener('click', () => {
      kcalOpen = !kcalOpen;
      if (meta && meta.record) logAfterFinal(meta.record, 'diary_kcal_toggled', { target: dishNoInRecord(), after: kcalOpen ? 'open' : 'closed' });
      renderKcal();
    });
    headEl.appendChild(kcalTag);
    body.appendChild(kcalExplain);
    renderKcal();

    // Group B: what the user said that doesn't fit a field (from the chat)
    if (dish.notes && dish.notes.length){
      const notesEl = document.createElement('div');
      notesEl.className = 'meal-dish-notes';
      notesEl.textContent = `備註:${dish.notes.join(';')}`;
      body.appendChild(notesEl);
    }

    // After a ✏️ edit: recalculate a dish that had calories (only the last
    // edit's reply is kept), then refresh the card's meal total.
    let kcalSeq = 0;
    const recalcKcal = async () => {
      if (!dish.nutrition) return;
      const seq = ++kcalSeq;
      kcalLoading = true;
      renderKcal();
      // a dish saved as 資料不足，未估算 is only calculated once every field
      // it needs has a value (no request, nothing guessed, until then)
      const result = savedDishMissingField(dish) ? { status: 'incomplete' } : await window.PictaCalorie.calculate(dish);
      if (seq !== kcalSeq) return;
      kcalLoading = false;
      dish.nutrition = result;
      if (result && (result.status === 'needs-count' || result.countable) && !dish.countable){
        dish.countable = true;
        dish.countUnit = dish.countUnit || result.countUnit || result.itemUnit || null;
        nameEl.textContent = withCount(dish.name, dish);
      }
      renderKcal();
      if (meta && meta.refreshTotal) meta.refreshTotal();
      if (meta && meta.record) syncRecordSoon(meta.record);
    };

    const attrsBox = document.createElement('div');
    attrsBox.className = 'meal-dish-attrs';
    const attrValueEls = DIARY_ATTR_FIELDS.map(field => {
      const attrRow = document.createElement('div');
      attrRow.className = 'meal-dish-attr';
      const iconEl = document.createElement('span');
      iconEl.className = 'meal-dish-attr-icon';
      iconEl.innerHTML = field.icon;
      const valueEl = document.createElement('span');
      valueEl.className = 'meal-dish-attr-value';
      valueEl.textContent = field.get(dish.detail || {});
      attrRow.append(iconEl, valueEl);
      attrsBox.appendChild(attrRow);
      return valueEl;
    });
    body.appendChild(attrsBox);

    row.appendChild(body);

    // Recognize-screen dets refresh their own labelEl; a Diary dish has no
    // labelEl, so applyVoiceResult/confirmDetailAdjust call this instead.
    dish.refreshRow = () => {
      nameEl.textContent = withCount(dish.name, dish);
      DIARY_ATTR_FIELDS.forEach((field, i) => {
        attrValueEls[i].textContent = field.get(dish.detail || {});
      });
      if (meta && meta.record){
        meta.record.editLog = meta.record.editLog || {};
        meta.record.editLog.diaryEditCount = (meta.record.editLog.diaryEditCount || 0) + 1;
        meta.record.lastEditedAt = new Date().toISOString();
        syncRecordSoon(meta.record);
      }
      recalcKcal();
    };

    const actions = document.createElement('div');
    actions.className = 'meal-dish-actions';

    const actionsTop = document.createElement('div');
    actionsTop.className = 'meal-dish-actions-top';

    const micBtn = document.createElement('button');
    micBtn.type = 'button';
    micBtn.className = 'meal-dish-mic-btn';
    micBtn.innerHTML = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M6 11a6 6 0 0 0 12 0M12 17v3M9 20h6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
    micBtn.setAttribute('aria-label', `用語音修正「${dish.name}」的菜名`);
    micBtn.addEventListener('click', () => {
      if (meta && meta.record) logAfterFinal(meta.record, 'diary_voice_opened', { target: dishNoInRecord(), source: 'voice' });
      openVoiceModal(dish, 'name');
    });

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'meal-dish-edit-btn';
    editBtn.innerHTML = '<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M4 20l1-4.2L15.6 5.2a1.5 1.5 0 0 1 2.1 0l1.1 1.1a1.5 1.5 0 0 1 0 2.1L8.2 19l-4.2 1Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';
    editBtn.setAttribute('aria-label', `編輯「${dish.name}」的菜名與細部屬性`);
    editBtn.addEventListener('click', () => {
      if (meta && meta.record) logAfterFinal(meta.record, 'diary_edit_opened', { target: dishNoInRecord(), before: splitNameConfidence(dish.name || '').name });
      openDetailAdjustModal(dish);
    });

    // Group A reports with buttons only — no voice entry point anywhere
    // Group B / C records come from the chat — to change them, go back to the
    // chat; their cards keep only 刪除
    const chatRecord = !!(meta && meta.record && CHAT_GROUPS.includes(meta.record.group));
    if (STUDY_GROUP === 'A') actionsTop.append(editBtn);
    else if (!chatRecord) actionsTop.append(micBtn, editBtn);

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'meal-dish-delete-btn';
    deleteBtn.innerHTML = '<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M5 7h14M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M7 7l1 12a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1l1-12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    deleteBtn.setAttribute('aria-label', `刪除「${dish.name}」這道菜`);
    deleteBtn.addEventListener('click', () => {
      if (meta && meta.record) logAfterFinal(meta.record, 'diary_dish_deleted', { target: dishNoInRecord(), before: splitNameConfidence(dish.name || '').name, after: null,
        detail: { source: dish.source || null, scenarioNo: dish.scenarioNo || null } });
      row.remove();
      kcalSeq += 1; // ignore a recalculation still in flight
      if (meta) meta.dishCount = Math.max(0, meta.dishCount - 1);
      if (meta && meta.record) meta.record.dishes = meta.record.dishes.filter(d => d !== dish);
      if (meta && meta.refreshDishCount) meta.refreshDishCount();
      if (meta && meta.refreshTotal) meta.refreshTotal();
      if (meta && meta.record){
        const log = meta.record.editLog = meta.record.editLog || {};
        log.diaryDeletedDishes = (log.diaryDeletedDishes || []).concat({ name: splitNameConfidence(dish.name || '').name, at: new Date().toISOString() });
        meta.record.lastEditedAt = new Date().toISOString();
        syncRecordSoon(meta.record);
      }
    });

    actions.append(actionsTop, deleteBtn);
    row.appendChild(actions);

    return row;
  }

  function addMealCard(dataUrl, dishCount, dishes, record){
    emptyState.style.display = 'none';
    mealCount += 1;
    countTag.textContent = `已記錄 ${mealCount} 餐`;

    const card = document.createElement('div');
    card.className = 'meal-card';
    // data only — the group is never displayed
    if (record){
      card.dataset.mealId = record.id;
      card.dataset.group = record.group;
    }

    const img = document.createElement('img');
    img.className = 'meal-photo';
    img.src = dataUrl;
    img.alt = `餐點照片,標記 ${dishCount} 道菜`;

    const dishesEl = document.createElement('span');
    dishesEl.className = 'meal-dishes';
    // (11/07) 「N 道菜＋M 項補充食材」: scenario question 2's foods are
    // ingredients of this meal, not dishes of their own
    const refreshDishCount = () => {
      dishesEl.textContent = record && Array.isArray(record.dishes) ? dishCountText(record.dishes) : `${dishCountMeta.dishCount} 道菜`;
    };
    const meta = document.createElement('div');
    meta.className = 'meal-meta';

    const timeEl = document.createElement('span');
    timeEl.className = 'meal-time';
    timeEl.textContent = record && record.createdAt ? formatMealTime(record.createdAt) : timestamp();

    // upload state, small: 已同步 / 等待上傳
    const syncEl = document.createElement('span');
    syncEl.className = 'meal-sync';
    if (record){
      card.dataset.recordId = record.id;
      renderSyncStatus(syncEl, record.syncStatus);
    } else {
      syncEl.hidden = true;
    }

    // "整餐 N kcal 估算值" beside "N 道菜" — from the saved results only;
    // hidden for records saved without calories (older ones, Group B).
    const totalKcalEl = document.createElement('span');
    totalKcalEl.className = 'meal-total-kcal';
    const totalNumEl = document.createElement('span');
    const totalNoteEl = document.createElement('small');
    totalNoteEl.textContent = '估算值';
    // 「有 N 道未估算」: saved dishes without a number (資料不足 / 待補 / 無法估算)
    const totalMissEl = document.createElement('small');
    totalMissEl.className = 'meal-total-miss';
    totalKcalEl.append(totalNumEl, totalNoteEl, totalMissEl);
    const refreshTotal = () => {
      const saved = record && record.dishes ? record.dishes : [];
      const hasCalories = saved.some(d => d && d.nutrition);
      if (record) record.nutrition = hasCalories ? window.PictaCalorie.mealFromSaved(saved) : null;
      const ok = hasCalories && record.nutrition.estimatedDishes > 0;
      // same split as Page 4: 未估算 = a value is missing, 無法估算 = no match / failed
      const counts = savedKcalGaps(saved);
      totalKcalEl.hidden = !ok && !counts.missing && !counts.failed;
      totalNumEl.textContent = ok ? `整餐 ${record.nutrition.totalKcal} kcal` : '';
      totalNoteEl.hidden = !ok;
      const parts = [];
      if (counts.failed) parts.push(`另有 ${counts.failed} 道無法估算`);
      if (counts.missing) parts.push(`有 ${counts.missing} 道未估算`);
      totalMissEl.hidden = !parts.length;
      totalMissEl.textContent = parts.join('・');
    };
    refreshTotal();

    const dishCountMeta = { dishCount, dishesEl, record, refreshTotal, refreshDishCount };
    refreshDishCount();

    const status = document.createElement('div');

    // Lets the user add one more dish to this already-saved record later,
    // without redoing the whole capture -> detect -> confirm flow — see
    // handleAddDishPhoto/appendDishToMeal, which this button hands off to.
    const addDishBtn = document.createElement('button');
    addDishBtn.type = 'button';
    addDishBtn.className = 'meal-add-dish-btn';
    addDishBtn.textContent = '+ 新增菜色';
    addDishBtn.setAttribute('aria-label', '為這筆紀錄新增一道菜');
    addDishBtn.addEventListener('click', () => {
      if (record) logAfterFinal(record, 'diary_add_dish_opened', {});
      addDishTargetMeal = { status, dishCountMeta, cardEl: card, record };
      goToScreen('camera');
    });

    const metaRight = document.createElement('div');
    metaRight.className = 'meal-meta-right';
    // (11/14, teacher) no 「＋新增菜色」 after the save, in any group — the
    // button and its flow stay in the code but it is not shown
    metaRight.append(syncEl, timeEl);
    const metaLeft = document.createElement('div');
    metaLeft.className = 'meal-meta-left';
    metaLeft.append(dishesEl, totalKcalEl);
    meta.append(metaLeft, metaRight);

    if (dishes && dishes.length){
      status.className = 'meal-status done';
      dishes.forEach(dish => {
        status.appendChild(renderDiaryDishRow(dish, dishCountMeta));
      });
    } else {
      status.className = 'meal-status';
      status.textContent = '等待辨識';
    }

    const removeBtn = document.createElement('button');
    removeBtn.className = 'meal-remove';
    removeBtn.setAttribute('aria-label', '移除這筆紀錄');
    removeBtn.textContent = '×';
    removeBtn.addEventListener('click', () => {
      if (record) logAfterFinal(record, 'diary_meal_deleted', { target: 'meal', detail: { dishCount: Array.isArray(record.dishes) ? record.dishes.length : 0 } });
      card.remove();
      mealCount = Math.max(0, mealCount - 1);
      countTag.textContent = `已記錄 ${mealCount} 餐`;
      if (mealCount === 0) emptyState.style.display = 'block';
      // the study data keeps it, marked as removed from the Diary
      if (record){
        record.deletedFromDiary = true;
        record.deletedFromDiaryAt = new Date().toISOString();
        syncRecordSoon(record);
      }
    });

    card.append(img, meta, status, removeBtn);
    strip.prepend(card);
  }

  /* ---------- study data: upload + this device's Diary copy (sync.js) ---------- */
  function formatMealTime(iso){
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return timestamp();
    const pad = n => String(n).padStart(2, '0');
    const today = new Date().toDateString() === d.toDateString();
    return `${today ? '' : `${d.getMonth() + 1}/${d.getDate()} `}${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  function renderSyncStatus(el, status){
    const synced = status === 'synced';
    el.textContent = synced ? '已同步雲端' : '等待上傳';
    el.classList.toggle('is-synced', synced);
  }
  // A record must stay under the backend's 900 KB limit: if the events would
  // push it over, the oldest-first list is cut (and the cut is noted).
  const MAX_RECORD_UPLOAD_BYTES = 850 * 1024;
  function fitRecordSize(record){
    const size = () => new Blob([JSON.stringify(record)]).size;
    if (!Array.isArray(record.events) || size() <= MAX_RECORD_UPLOAD_BYTES) return;
    const total = record.events.length;
    // (11/13) an earlier unsaved attempt's carried events go first
    const carried = e => e && e.detail && e.detail.previousAttempt;
    if (record.events.some(carried)){
      record.events = record.events.filter(e => !carried(e));
      record.events.forEach((e, i) => { e.seq = i + 1; });
    }
    while (record.events.length && size() > MAX_RECORD_UPLOAD_BYTES){
      record.events = record.events.slice(0, Math.floor(record.events.length * 0.9));
    }
    record.eventsTruncated = { kept: record.events.length, total };
  }
  // What goes to /api/records: the record without images or UI-only fields.
  const LOCAL_ONLY_KEYS = new Set(['thumbUrl', 'localPhoto', 'syncStatus']);
  function uploadableRecord(record){
    const up = JSON.parse(JSON.stringify(record, (k, v) => (LOCAL_ONLY_KEYS.has(k) ? undefined : v)));
    // (audit 11/17) the backend rejects a dish name over 80 characters (the whole
    // meal would never upload): a too-long name from an old copy is cut
    if (Array.isArray(up.dishes)) up.dishes.forEach(d => { if (d && typeof d.name === 'string' && d.name.length > 80) d.name = d.name.slice(0, 80); });
    return up;
  }
  // This device's Diary (records with small thumbnails + a small photo), so
  // it survives a reload. Removed meals are not kept here.
  function persistDiary(){
    window.PictaSync.saveDiary(mealRecords.filter(r => !r.deletedFromDiary).map(r => ({
      record: JSON.parse(JSON.stringify(r, (k, v) => (k === 'localPhoto' || k === 'syncStatus' ? undefined : v))),
      photo: r.localPhoto || ''
    })));
  }
  // Diary edits after saving: upload the changed record again (same id).
  const syncTimers = new Map();
  function syncRecordSoon(record){
    clearTimeout(syncTimers.get(record.id));
    // (audit 11/17) the device copy is saved at once — a reload / close within
    // the debounce must not lose a Diary edit or delete
    persistDiary();
    syncTimers.set(record.id, setTimeout(() => uploadRecordNow(record), 1200));
  }
  function uploadRecordNow(record){
    clearTimeout(syncTimers.get(record.id));
    syncTimers.delete(record.id);
    record.syncStatus = 'pending';
    persistDiary();
    // (11/13) Diary events after the save make a record grow: the upload
    // copy is trimmed like at the save (fitRecordSize), the device copy isn't
    const up = uploadableRecord(record);
    fitRecordSize(up);
    window.PictaSync.enqueue(up, null);
  }
  // leaving the page: queue every pending Diary upload now (the queue survives a reload)
  function flushPendingSyncs(){
    [...syncTimers.keys()].forEach(id => {
      const record = mealRecords.find(r => r.id === id);
      if (record) uploadRecordNow(record); else { clearTimeout(syncTimers.get(id)); syncTimers.delete(id); }
    });
  }
  window.addEventListener('pagehide', flushPendingSyncs);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushPendingSyncs(); });
  document.addEventListener('pictameal:sync-update', e => {
    const { id, status } = e.detail;
    const record = mealRecords.find(r => r.id === id);
    if (!record) return;
    record.syncStatus = status;
    const el = document.querySelector(`.meal-card[data-record-id="${id}"] .meal-sync`);
    if (el) renderSyncStatus(el, status);
    persistDiary();
  });

  confirmUploadBtn.addEventListener('click', () => {
    if (!currentPhotoData) return;
    if (addDishTargetMeal){
      if (addDishTargetMeal.record) logAfterFinal(addDishTargetMeal.record, 'photo_confirmed', { detail: { source: currentPhotoSource, via: 'diary-add-dish' } }); // (11/13)
      handleAddDishPhoto(currentPhotoData, addDishTargetMeal);
      return;
    }
    // no 開始拍照 tap before this photo (or that one already had a photo): new task
    if (!currentTask || currentTask.marks.photo_confirmed) startTask({ entry: 'photo-confirmed', noStartTap: true });
    logEvent('photo_confirmed', { actor: 'user', detail: { source: currentPhotoSource } });
    goToScreen('recognize');
    setupRecognizeScreen(currentPhotoData);
  });

  // Add-dish mode: skip /api/detect entirely (that's for finding multiple
  // dishes in a whole plate) and send the single photo straight to
  // /api/recognize, same as a manual box does. photoDataUrl/target are
  // captured here rather than re-read from the mutable globals later, so a
  // retake or a second add-dish click mid-request can't corrupt this run.
  async function handleAddDishPhoto(photoDataUrl, target){
    showToast('正在辨識新菜色…');

    let candidates = [];
    try {
      const data = await callRecognizeAPI(photoDataUrl);
      candidates = (data.dishes || [])
        .map(d => ({
          name: String(d.name || '').trim(),
          confidence: Math.max(0, Math.min(100, Math.round(Number(d.confidence) || 0))),
          category: d.category === 'beverage' ? 'beverage' : 'food'
        }))
        .filter(d => d.name && d.name !== '看不出來')
        .sort((a, b) => b.confidence - a.confidence)
        .slice(0, 3);
    } catch (err){
      console.error('[handleAddDishPhoto] recognize call failed:', err);
      showToast('辨識失敗,請重新拍照試試');
      return;
    }

    if (!candidates.length){
      appendDishToMeal(target, { name: '辨識失敗,自己填', category: 'food' }, photoDataUrl);
      return;
    }

    const top = candidates[0];
    if (top.confidence >= CONFIDENCE_DIALOG_THRESHOLD * 100){
      appendDishToMeal(target, { name: `${top.name}(${top.confidence}%)`, category: top.category }, photoDataUrl);
      return;
    }

    // Reuses the same candidate-name bottom sheet the recognize screen uses;
    // a plain object works because openCandidateDialog/setConfirmState only
    // touch box/dot/labelEl when they exist (see setConfirmState).
    const virtualDet = { name: null, confidence: 0, category: 'food', confirmState: 'pending' };
    openCandidateDialog(virtualDet, candidates, () => {
      // onClose fires for both Confirm and Cancel; only Confirm sets a name.
      if (!virtualDet.name){
        if (target.record) logAfterFinal(target.record, 'cancel', { detail: { what: 'diary-add-dish' } }); // (11/13)
        showToast('已取消新增菜色');
        return;
      }
      appendDishToMeal(target, { name: virtualDet.name, category: virtualDet.category }, photoDataUrl);
    });
  }

  function appendDishToMeal(target, dishInfo, photoDataUrl){
    const dish = {
      name: dishInfo.name,
      detail: null,
      category: dishInfo.category === 'beverage' ? 'beverage' : 'food',
      thumbUrl: photoDataUrl
    };
    // the same object in the record and the row, so later edits reach both
    Object.assign(dish, { confidence: null, box: null, source: 'diary' });
    if (target.record){
      target.record.dishes.push(dish);
      logAfterFinal(target.record, 'diary_dish_added', { target: target.record.dishes.length, after: splitNameConfidence(dish.name || '').name, detail: { source: 'diary' } });
      const log = target.record.editLog = target.record.editLog || {};
      log.addedDishes = (log.addedDishes || []).concat({ name: splitNameConfidence(dish.name || '').name, source: 'diary' });
      target.record.lastEditedAt = new Date().toISOString();
    }
    target.status.appendChild(renderDiaryDishRow(dish, target.dishCountMeta));
    if (target.record) syncRecordSoon(target.record);
    target.dishCountMeta.dishCount += 1;
    target.dishCountMeta.refreshDishCount();

    addDishTargetMeal = null;
    currentPhotoData = null;
    goToScreen('diary');
    showToast('新菜色已加入!');
    requestAnimationFrame(() => {
      target.cardEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }

  /* ---------- mock recognition (demo data, no real AI) ---------- */
  const DISH_NAME_POOL = [
    '白飯', '蕃茄炒蛋', '滷雞腿', '炒高麗菜', '味噌湯',
    '涼拌小黃瓜', '紅燒豆腐', '糖醋排骨', '蒜炒地瓜葉', '蒸魚',
    '木耳炒肉絲', '滷豆干', '玉米濃湯', '煎鮭魚', '芹菜炒豆包'
  ];
  function pickRandomNames(n){
    const pool = [...DISH_NAME_POOL];
    const picked = [];
    for (let i = 0; i < n; i++){
      const idx = Math.floor(Math.random() * pool.length);
      picked.push(pool.splice(idx, 1)[0] || `菜色 ${i + 1}`);
    }
    return picked;
  }

  /* ---------- real recognition via backend (Hugging Face food model) ---------- */
  const BACKEND_URL = 'https://xianghu-backend.onrender.com';
  // Wake the backend (Render's free plan sleeps; a cold start takes ~80 s) as
  // soon as the page loads, so it is up by the time a photo is sent. Once per
  // page load, fire-and-forget: no waiting, no error shown, no event logged.
  fetch(`${BACKEND_URL}/`, { mode: 'no-cors', cache: 'no-store' }).catch(() => {});
  // Start the upload queue (retries anything left from earlier), then restore
  // this device's Diary. Here, after BACKEND_URL exists.
  window.PictaSync.init({ backendUrl: BACKEND_URL });
  (function restoreDiary(){
    const entries = window.PictaSync.loadDiary();
    entries.forEach(entry => {
      const record = entry && entry.record;
      if (!record || !record.id || !Array.isArray(record.dishes)) return;
      record.localPhoto = entry.photo || '';
      record.syncStatus = window.PictaSync.isPending(record.id) ? 'pending' : 'synced';
      mealRecords.push(record);
      addMealCard(record.localPhoto, record.dishes.length, record.dishes, record);
    });
  })();

  let backendWarned = false;

  // Design decision: the original spec always popped a candidate-name dialog
  // after AI recognition. In practice GPT-4.1's confidence is usually high
  // enough that showing the result directly is faster for the user, so the
  // dialog now only appears when confidence falls below this threshold —
  // everything else still goes through the existing pending/editing/confirmed
  // flow (voice correction, detail adjustment, manual box) unchanged.
  const CONFIDENCE_DIALOG_THRESHOLD = 0.85;

  // Crop just the boxed region out of the full photo, return a data URL of the crop
  function cropRegionToDataUrl(photoDataUrl, xPct, yPct, wPct, hPct){
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const sx = (xPct / 100) * img.naturalWidth;
        const sy = (yPct / 100) * img.naturalHeight;
        const sw = (wPct / 100) * img.naturalWidth;
        const sh = (hPct / 100) * img.naturalHeight;
        const cnv = document.createElement('canvas');
        cnv.width = Math.max(1, Math.round(sw));
        cnv.height = Math.max(1, Math.round(sh));
        cnv.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, cnv.width, cnv.height);
        resolve(cnv.toDataURL('image/jpeg', 0.9));
      };
      img.onerror = reject;
      img.src = photoDataUrl;
    });
  }

  async function callRecognizeAPI(croppedDataUrl, attempt){
    attempt = attempt || 1;
    const res = await fetch(`${BACKEND_URL}/api/recognize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageBase64: croppedDataUrl })
    });
    const data = await res.json();

    if (!res.ok){
      if (res.status === 503 && data.estimated_time && attempt < 3){
        logEvent('error', { actor: 'system', status: 'failed', detail: { api: 'recognize', status: 503, retry: attempt } });
        await new Promise(r => setTimeout(r, Math.min(data.estimated_time, 20) * 1000));
        return callRecognizeAPI(croppedDataUrl, attempt + 1);
      }
      throw new Error(data.error || '辨識失敗');
    }
    return data;
  }

  // Crop a det's own region out of the current photo and ask /api/recognize
  // for up to 3 ranked name candidates — used both to re-check a low
  // confidence auto-detected dish and to name a freshly manual-drawn box.
  async function fetchCandidatesForDet(det){
    try {
      const cropped = await cropRegionToDataUrl(currentPhotoData, det.x, det.y, det.w, det.h);
      const data = await callRecognizeAPI(cropped);
      console.log('[fetchCandidatesForDet] raw /api/recognize dishes for det %s:', det.id, data.dishes);
      const candidates = (data.dishes || [])
        .map(d => ({
          name: String(d.name || '').trim(),
          confidence: Math.max(0, Math.min(100, Math.round(Number(d.confidence) || 0))),
          category: d.category === 'beverage' ? 'beverage' : 'food'
        }))
        // "看不出來" is GPT saying it couldn't identify anything — never show
        // it as a pickable candidate (it can carry any confidence number).
        .filter(d => d.name && d.name !== '看不出來')
        .sort((a, b) => b.confidence - a.confidence)
        .slice(0, 3);
      if (!candidates.length){
        console.warn('[fetchCandidatesForDet] no usable candidates for det %s (raw:', det.id, data.dishes, ')');
      }
      return candidates;
    } catch (err){
      console.error('[fetchCandidatesForDet] recognize call failed for det', det.id, err);
      logApiError('recognize', err && err.message);
      return [];
    }
  }

  // Ask the backend to auto-detect every dish (position + name) in one go
  async function callDetectAPI(photoDataUrl, attempt){
    attempt = attempt || 1;
    // (11/13) the failure reason goes into ai_request_failed: err.kind =
    // 'network' (no answer at all) / 'bad-response' (not JSON) / 'http';
    // err.status = the HTTP status (408 / 504 / 524 = a timeout)
    let res;
    try {
      res = await fetch(`${BACKEND_URL}/api/detect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: photoDataUrl })
      });
    } catch (err){
      err.kind = 'network';
      throw err;
    }
    let data;
    try { data = await res.json(); }
    catch (err){
      const e = new Error(`detect: not JSON (HTTP ${res.status})`);
      e.kind = res.ok ? 'bad-response' : 'http'; e.status = res.status;
      throw e;
    }

    if (!res.ok){
      if (res.status === 503 && data.estimated_time && attempt < 3){
        logEvent('error', { actor: 'system', status: 'failed', detail: { api: 'detect', status: 503, retry: attempt } });
        await new Promise(r => setTimeout(r, Math.min(data.estimated_time, 20) * 1000));
        return callDetectAPI(photoDataUrl, attempt + 1);
      }
      const e = new Error(data.error || '自動辨識失敗');
      e.kind = 'http'; e.status = res.status;
      throw e;
    }
    return data;
  }
  function detectFailReason(err){
    if (!err) return 'error';
    if (err.kind === 'network') return 'network';
    if (err.kind === 'bad-response') return 'bad-response';
    if ([408, 504, 524].includes(err.status) || /timeout|timed out|逾時/i.test(err.message || '')) return 'timeout';
    if (err.status) return `http-${err.status}`;
    return 'error';
  }

  function normalizeDetectionBox(raw){
    const w = Number(raw?.w ?? 0);
    const h = Number(raw?.h ?? 0);
    let x = Number(raw?.x ?? 0);
    let y = Number(raw?.y ?? 0);
    let width = Number.isFinite(w) ? w : 0;
    let height = Number.isFinite(h) ? h : 0;

    if (!Number.isFinite(x) || !Number.isFinite(y)) return { x: 0, y: 0, w: 10, h: 10 };

    x = Math.max(0, Math.min(100, x));
    y = Math.max(0, Math.min(100, y));
    width = Math.max(8, Math.min(100, width));
    height = Math.max(8, Math.min(100, height));

    const originalX = x;
    const originalY = y;
    const originalWidth = width;
    const originalHeight = height;

    if (x + width > 100) width = Math.max(8, 100 - x);
    if (y + height > 100) height = Math.max(8, 100 - y);

    // 這裡要保留整道菜的主要範圍，不要把框縮得只剩一小塊食材。
    // 只在明顯超大時做收斂，讓它能覆蓋整道菜但不會把整個容器都當進去。
    const maxDimension = 72;
    if (width > maxDimension || height > maxDimension){
      const scale = Math.min(maxDimension / width, maxDimension / height, 1);
      width *= scale;
      height *= scale;
    }

    const area = width * height;
    if (area > 4200){
      const scale = Math.sqrt(4200 / area);
      width *= scale;
      height *= scale;
    }

    // 如果仍過大，最多縮到約 68% 左右，避免把整個盤/背景都框進去
    if (width > 68 || height > 68){
      const scale = Math.min(68 / width, 68 / height, 1);
      width *= scale;
      height *= scale;
    }

    // 如果框太小，代表模型只抓到局部食材，補足到整道菜的主體範圍
    if (width < 18 || height < 18){
      const expandFactor = Math.max(1.4, 28 / Math.max(width, 1), 28 / Math.max(height, 1));
      width *= expandFactor;
      height *= expandFactor;
    }

    // 保底防止長寬過大或過小，讓 box 更像整道菜的主體區塊
    width = Math.max(18, Math.min(68, width));
    height = Math.max(18, Math.min(68, height));

    // 以原本中心點為基準縮放，避免框被擠到邊緣
    x = originalX + (originalWidth - width) / 2;
    y = originalY + (originalHeight - height) / 2;

    x = Math.max(0, Math.min(100 - width, x));
    y = Math.max(0, Math.min(100 - height, y));

    return { x, y, w: width, h: height };
  }

  // Single source of truth for "AI is working" — the spinner lives here,
  // next to the text that already says so, instead of a second indicator
  // repeating the same fact in different words further down the screen.
  function setRecognizeHint(text, loading){
    recognizeHint.textContent = text;
    recognizeHint.classList.toggle('recognize-hint-loading', !!loading);
  }

  async function autoDetectDishes(photoDataUrl){
    isAutoDetecting = true;
    updateProgress();

    if (!backendWarned){
      backendWarned = true;
      showToast('第一次辨識可能要等後端伺服器醒過來,約 30-50 秒');
    }
    setRecognizeHint('AI 正在自動框出並辨識菜色…', true);
    finishRecognizeBtn.disabled = true;

    const detectStarted = performance.now();
    logEvent('ai_request_started', { actor: 'system', detail: { api: 'detect' } });
    try {
      const data = await callDetectAPI(photoDataUrl);
      const dishes = data.dishes || [];
      // the draft is on screen once the markers / labels are laid out
      const logDraft = () => requestAnimationFrame(() => requestAnimationFrame(() => logEvent('ai_draft_displayed', {
        actor: 'ai', page: 'recognize',
        detail: { dishCount: dishes.length, latencyMs: Math.round(performance.now() - detectStarted) }
      })));

      // (11/13) 'ok' / 'empty' (the AI answered: no food) / 'failed' (no answer)
      if (currentMealMeta) currentMealMeta.aiDraftStatus = dishes.length ? 'ok' : 'empty';
      if (currentTask) currentTask.aiAttempts.push({ status: dishes.length ? 'ok' : 'empty', dishCount: dishes.length, at: new Date().toISOString() });
      if (!dishes.length){
        setRecognizeHint('沒有辨識到菜色,可以拖曳左下角的框自己補一個', false);
        logDraft();
      } else {
        const lowConfidenceDishes = [];
        dishes.forEach((d, i) => {
          const box = normalizeDetectionBox(d);
          const confidence = Math.max(0, Math.min(100, Math.round(Number(d.confidence) || 0)));
          const det = {
            id: `auto${i}`,
            x: box.x, y: box.y, w: box.w, h: box.h,
            // the box exactly as /api/detect returned it (% of the full
            // photo) — x/y/w/h above are normalizeDetectionBox()'s enlarged
            // / edge-clamped version, whose center can drift off the dish
            apiBox: { x: Number(d.x), y: Number(d.y), w: Number(d.w), h: Number(d.h) },
            name: `${d.name}(${confidence}%)`,
            confidence,
            category: d.category === 'beverage' ? 'beverage' : 'food',
            loading: false,
            confirmState: 'pending'
          };
          det.foodType = FIELD_DEFAULTS.normalizeFoodType(d.foodType, det.category);
          // what the AI said, kept even if the user renames / deletes the dish
          // countable foods: how many the AI saw (the user can change it on Page 4)
          if (Number.isInteger(d.count) && d.count >= 1 && d.count <= COUNT_MAX && COUNT_UNITS.includes(d.countUnit)){
            det.count = d.count;
            det.countUnit = d.countUnit;
            det.countEdits = 0;
          }
          det.aiOriginal = { name: String(d.name || ''), confidence, category: det.category, box: { ...det.apiBox },
            ...(det.count ? { count: det.count, countUnit: det.countUnit } : {}) };
          if (currentMealMeta) currentMealMeta.aiDetections.push({ no: i + 1, ...det.aiOriginal });
          currentDetections.push(det);
          renderOneDetection(det, i);
          if (confidence < CONFIDENCE_DIALOG_THRESHOLD * 100){
            lowConfidenceDishes.push(det);
          }
        });
        // every dish (all groups) starts from its food type's preset values
        currentDetections.forEach((det, i) => applyFieldDefaults(det, i + 1, 'ai-draft'));
        setRecognizeHint('', false);
        // Clearing the hint resizes the stage; let that re-layout (via the
        // ResizeObserver) land first so it doesn't cut the zoom animation.
        requestAnimationFrame(() => requestAnimationFrame(zoomToFood));
        logDraft();
        // Page 3 is read-only — no low-confidence name picker here (kept for Page 4)
        if (lowConfidenceDishes.length && !RECOGNIZE_PREVIEW_ONLY){
          lowConfidenceQueue.push(...lowConfidenceDishes);
          processLowConfidenceQueue();
        }
      }
    } catch (err){
      console.error(err);
      logApiError('detect', err && err.message, { event: false });
      // (11/13) why, and how long the participant waited for it
      const reason = detectFailReason(err);
      const waitedMs = Math.round(performance.now() - detectStarted);
      if (currentMealMeta){ currentMealMeta.aiDraftStatus = 'failed'; currentMealMeta.aiDraftFailReason = reason; }
      if (currentTask) currentTask.aiAttempts.push({ status: 'failed', reason, waitedMs, at: new Date().toISOString() });
      logEvent('ai_request_failed', { actor: 'system', status: 'failed', detail: { api: 'detect', reason, httpStatus: (err && err.status) || null, latencyMs: waitedMs, message: String((err && err.message) || '').slice(0, 200) } });
      setRecognizeHint('自動辨識失敗,請重新拍一張照片試試', false);
      showToast('自動辨識失敗,請重新拍照');
      // the failure message is on screen: correctionSec / userActionCount
      // start here when there is no AI draft (taskSummary)
      requestAnimationFrame(() => requestAnimationFrame(() => logEvent('ai_failure_displayed', {
        actor: 'system', page: 'recognize', status: 'failed', detail: { api: 'detect', reason, latencyMs: waitedMs }
      })));
    }

    isAutoDetecting = false;
    updateProgress();
  }

  const recognizeHint    = document.getElementById('recognizeHint');

  let currentDetections = [];
  // True only while the initial /api/detect call is in flight — lets
  // updateProgress() show a distinct "still working" message instead of
  // reusing the same text/color as a genuine "0 dishes" result.
  let isAutoDetecting = false;
  // True while "下一步" is cropping thumbnails / saving, to block a double tap.
  let isSavingMeal = false;

  // Once every dish is confirmed (and none is mid-edit, mid-recognition, or a
  // freshly-dropped manual box still awaiting its "✓ 確認範圍"), the screen
  // auto-advances to Diary after a short pause so the all-green state is
  // actually visible before it navigates away. Any state change that makes
  // "all confirmed" untrue again (e.g. dragging in a new manual box during
  // that pause) must cancel the pending timer — checkAutoAdvance() re-derives
  // this from currentDetections every time updateProgress() runs, so that
  // just falls out naturally rather than needing separate bookkeeping.
  let autoAdvanceTimer = null;

  function cancelAutoAdvance(){
    if (autoAdvanceTimer){
      clearTimeout(autoAdvanceTimer);
      autoAdvanceTimer = null;
    }
  }

  function allDishesConfirmed(){
    return currentDetections.length > 0 && currentDetections.every(d => d.confirmState === 'confirmed');
  }

  function checkAutoAdvance(){
    // Page 3 has no confirming at all; leaving it is only via "下一步"
    if (RECOGNIZE_PREVIEW_ONLY) return;
    if (!allDishesConfirmed()){
      cancelAutoAdvance();
      return;
    }
    if (autoAdvanceTimer) return; // already scheduled
    showToast('全部確認完成,即將進入日記…');
    // Aim for the whole pause (this wait + the thumbnail-cropping work
    // performFinishRecognize does before the screen actually changes) to
    // land within ~0.5-0.8s, not just this timer in isolation.
    autoAdvanceTimer = setTimeout(() => {
      autoAdvanceTimer = null;
      if (allDishesConfirmed()) performFinishRecognize();
    }, 550);
  }

  function updateProgress(){
    const total = currentDetections.length;
    const done = currentDetections.filter(d => d.confirmState === 'confirmed').length;

    // While AI is still detecting, recognizeHint above the photo already
    // says so (with its own spinner) — stay quiet here instead of repeating
    // the same "still working" message in different words.
    confirmProgress.textContent = isAutoDetecting
      ? ''
      : (total ? `已確認 ${done}` : '還沒有框任何一道菜');

    // Nothing to say here when there's nothing detected yet (confirmProgress
    // above already covers that with "還沒有框任何一道菜") or once every dish
    // is confirmed (auto-advance is about to take over) — only show this as
    // a status label for the one state in between: some dishes exist, not
    // all confirmed yet.
    if (total === 0 || done === total){
      finishRecognizeBtn.hidden = true;
    } else {
      finishRecognizeBtn.hidden = false;
      finishRecognizeBtn.disabled = true;
      finishRecognizeBtn.textContent = `還有 ${total - done} 道菜未確認`;
    }

    // Page 3's only way forward; usable once detection has finished (even
    // with nothing found — Page 4 is where dishes get added/fixed)
    recognizeNextBtn.hidden = !RECOGNIZE_PREVIEW_ONLY;
    recognizeNextBtn.disabled = isAutoDetecting || isSavingMeal;

    checkAutoAdvance();
    resolveLabelOverlaps();
  }

  // Picks where each box's (single-line, never width-clamped) label goes:
  // above the box's top edge, else below its bottom edge, else inside its
  // top-left corner — the first slot that stays inside the visible photo
  // and doesn't hit an already-placed label or any confirm dot. A label is
  // also shifted sideways to stay inside the visible photo. If no slot is
  // clean, the least-bad one wins (fewest collisions, staying visible
  // first). Its size is never reduced — a squeezed, unreadable label is
  // what this replaced. Re-run after every render/state change (from
  // updateProgress) and every photo re-layout/zoom; fine for the <=8 boxes
  // this screen shows (a few getBoundingClientRect reads per label).
  // Tried in order; 'right' variants right-align the label to the box's
  // right edge instead of its left (more room to dodge a neighbor in dense
  // layouts).
  const LABEL_SLOTS = [
    { v: 'above', right: false },
    { v: 'above', right: true },
    { v: 'below', right: false },
    { v: 'below', right: true },
    { v: 'inside', right: false }
  ];
  const LABEL_NUDGES = [0, -36, 36, -72, 72]; // px, sideways

  // Page 3 (read-only preview): a label must read as belonging to its own
  // numbered marker at a glance, so it only ever sits snug directly under
  // that marker — or, if that can't be made clean, directly above it — and
  // dodges neighbors only by sliding sideways a little (previewLabelNudges).
  const PREVIEW_LABEL_SLOTS = [
    { v: 'under', right: false },
    { v: 'over', right: false }
  ];
  // Smallest shift first; never more than 1.5x the marker's own width.
  function previewLabelNudges(markerWidth){
    const max = markerWidth * 1.5;
    const steps = [0, 1 / 3, 2 / 3, 1].map(f => Math.round(f * max));
    return [0, ...steps.slice(1).flatMap(s => [-s, s])];
  }
  const LABEL_SLOT_CLASSES = ['det-label-below', 'det-label-inside', 'det-label-right',
    'det-label-under', 'det-label-over'];

  function setLabelSlot(labelEl, slot){
    labelEl.classList.remove(...LABEL_SLOT_CLASSES);
    if (slot.v !== 'above') labelEl.classList.add(`det-label-${slot.v}`);
    if (slot.right) labelEl.classList.add('det-label-right');
    labelEl.style.transform = '';
  }

  function resolveLabelOverlaps(){
    const dets = currentDetections.filter(d => d.labelEl && d.boxEl && d.dotEl);
    if (!dets.length) return;
    const clip = recognizeWrap.getBoundingClientRect();
    if (!clip.width || !clip.height) return; // screen hidden

    function overlaps(a, b){
      return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    }

    // what a label must not sit under: on Page 3 every dish's numbered
    // marker, otherwise every box's confirm dot
    const dotRects = dets
      .map(d => (RECOGNIZE_PREVIEW_ONLY && d.markerEl ? d.markerEl : d.dotEl).getBoundingClientRect());
    // controls that sit on the photo itself — a label under them is unreadable
    // (CSS-hidden ones measure 0x0 and are skipped)
    const controlRects = [recognizeZoomToggle, manualBoxSpawner, reportAddDishBtn, photoPeekHint]
      .filter(el => !el.hidden)
      .map(el => el.getBoundingClientRect())
      .filter(r => r.width && r.height);
    const allSlots = RECOGNIZE_PREVIEW_ONLY ? PREVIEW_LABEL_SLOTS : LABEL_SLOTS;
    // Group B's chat photo is smaller, so labels would flip ABOVE their marker
    // far more often — and a label above one marker reads as the label under
    // the marker above it. There, try UNDER only first (hiding calorie lines,
    // then compact), and allow ABOVE only if labels still collide after that.
    let slots = chatMode && RECOGNIZE_PREVIEW_ONLY ? PREVIEW_LABEL_SLOTS.filter(s => s.v === 'under') : allSlots;
    const fixedRects = dotRects.concat(controlRects);

    // Labels start full size; only those that still collide after a full
    // placement pass get the compact style (≈15% smaller font, confidence
    // hidden) and then everything is placed again with their new sizes.
    dets.forEach(d => d.labelEl.classList.remove('det-label-compact', 'det-label-nokcal'));
    let stillColliding = placeAll();
    // Page 4: calorie lines are all-or-nothing — if any colliding label has
    // one, EVERY label drops it (only names), so no dish looks uncalculated.
    if (stillColliding.some(k => dets[k].labelEl.querySelector('.det-label-kcal'))){
      dets.forEach(d => d.labelEl.classList.add('det-label-nokcal'));
      stillColliding = placeAll();
    }
    if (stillColliding.length){
      stillColliding.forEach(i => dets[i].labelEl.classList.add('det-label-compact'));
      stillColliding = placeAll();
    }
    if (stillColliding.length && slots !== allSlots){
      slots = allSlots;
      placeAll();
    }

    // Places every label; returns the indices of labels that still overlap
    // another label, a marker/dot, or an on-photo control afterwards.
    function placeAll(){
      // 1) Every allowed spot for every label, measured once, in preference
      //    order (earlier slot first, then smallest sideways shift first).
      //    Each candidate is clamped to stay inside the visible photo — only
      //    that edge clamp can ever move a label further than its nudge.
      const cands = dets.map(d => {
        const el = d.labelEl;
        const markerW = RECOGNIZE_PREVIEW_ONLY && d.markerEl ? (d.markerEl.getBoundingClientRect().width || 24) : 0;
        const nudges = markerW ? previewLabelNudges(markerW) : LABEL_NUDGES;
        // Page 3/4: the edge clamp pushing a label further than 1.5x the
        // marker width also breaks "reads as its own marker's label", so
        // treat that like a collision (it then gets the compact style).
        const maxShift = markerW ? markerW * 1.5 + 0.5 : Infinity;
        const list = [];
        slots.forEach((slot, si) => {
          setLabelSlot(el, slot);
          const r0 = el.getBoundingClientRect();
          nudges.forEach(nudge => {
            let shift = nudge;
            if (r0.right + shift > clip.right - 4) shift = clip.right - 4 - r0.right;
            if (r0.left + shift < clip.left + 4) shift = clip.left + 4 - r0.left;
            const rect = { left: r0.left + shift, right: r0.right + shift, top: r0.top, bottom: r0.bottom };
            const leaves = rect.top < clip.top || rect.bottom > clip.bottom;
            const fixedHits = fixedRects.filter(fr => overlaps(rect, fr)).length;
            // not counting other labels — those depend on where they end up
            const tooFar = Math.abs(shift) > maxShift;
            const base = (leaves ? 100 : 0) + fixedHits * 10 + (tooFar ? 10 : 0)
              + si * 0.5 + Math.min(0.4, Math.abs(nudge) / 100);
            list.push({ slot, shift, rect, base, ok: !leaves && fixedHits === 0 && !tooFar });
          });
        });
        return list;
      });

      const pick = new Array(dets.length);
      const hitsWith = (i, ci, others) => others.reduce((n, j) =>
        n + (j !== i && pick[j] !== undefined && overlaps(cands[i][ci].rect, cands[j][pick[j]].rect) ? 1 : 0), 0);
      const all = dets.map((_, i) => i);

      // 2) Greedy, in order: the first candidate that's clean against the
      //    labels already placed, else the least bad.
      all.forEach(i => {
        let bestC = 0, bestS = Infinity;
        for (let ci = 0; ci < cands[i].length; ci++){
          const hits = hitsWith(i, ci, all.slice(0, i));
          const s = cands[i][ci].base + hits * 10;
          if (s < bestS){ bestS = s; bestC = ci; }
          if (cands[i][ci].ok && hits === 0) break;
        }
        pick[i] = bestC;
      });

      // 3) Greedy can paint itself into a corner in dense layouts (a label's
      //    only free spot is taken by a neighbor that had another option), so
      //    for the few labels still overlapping — plus the neighbors sitting
      //    where they could move — try every combination of their allowed
      //    spots and keep the one with the fewest overlaps.
      const conflicted = all.filter(i => hitsWith(i, pick[i], all) > 0);
      if (conflicted.length){
        const cluster = new Set(conflicted);
        conflicted.forEach(i => cands[i].forEach(c => all.forEach(j => {
          if (!cluster.has(j) && overlaps(c.rect, cands[j][pick[j]].rect)) cluster.add(j);
        })));
        const members = [...cluster].slice(0, 5);
        const memberSet = new Set(members);
        const outside = all.filter(j => !memberSet.has(j));
        const options = members.map(i => {
          const ok = cands[i].map((c, ci) => ci).filter(ci => cands[i][ci].ok);
          return (ok.length ? ok : [pick[i]]).slice(0, 10);
        });
        const choice = new Array(members.length);
        let bestChoice = members.map(i => pick[i]);
        let bestScore = Infinity;
        (function search(a, partial){
          if (partial >= bestScore) return;
          if (a === members.length){ bestScore = partial; bestChoice = choice.slice(); return; }
          const i = members[a];
          for (const ci of options[a]){
            const r = cands[i][ci].rect;
            let s = cands[i][ci].base;
            for (const j of outside) if (overlaps(r, cands[j][pick[j]].rect)) s += 10;
            for (let b = 0; b < a; b++) if (overlaps(r, cands[members[b]][choice[b]].rect)) s += 10;
            choice[a] = ci;
            search(a + 1, partial + s);
          }
        })(0, 0);
        members.forEach((i, a) => { pick[i] = bestChoice[a]; });
      }

      // 4) Apply.
      dets.forEach((d, i) => {
        const c = cands[i][pick[i]];
        setLabelSlot(d.labelEl, c.slot);
        d.labelEl.style.transform = c.shift ? `translateX(${c.shift}px)` : '';
      });

      return all.filter(i => !cands[i][pick[i]].ok || hitsWith(i, pick[i], all) > 0);
    }
  }

  // Drives the three-state ✓ indicator: pending (hollow) -> editing (thin
  // outline, while a voice/detail edit is open) -> confirmed (solid green).
  // The box border itself stays a fixed, neutral color in every state —
  // only the center dot signals where a dish stands.
  function setConfirmState(det, state){
    det.confirmState = state;
    const box = det.boxEl;
    const dot = det.dotEl;

    if (box){
      box.classList.toggle('confirmed', state === 'confirmed');
    }

    if (dot){
      dot.classList.remove('state-pending', 'state-editing', 'state-confirmed');
      dot.classList.add(`state-${state}`);
    }

    // Only a recognize-screen det has a box/dot; a saved Diary dish reusing
    // this same state machinery shouldn't touch the recognize screen's
    // "已確認 N" progress readout.
    if (box || dot){
      updateProgress();
    }
  }

  /* ---------- candidate-name bottom sheet (only for low-confidence dishes) ---------- */
  const candidateSheet      = document.getElementById('candidateSheet');
  const candidateList       = document.getElementById('candidateList');
  const candidateCancelBtn  = document.getElementById('candidateCancelBtn');
  const candidateConfirmBtn = document.getElementById('candidateConfirmBtn');

  const candidateCustomInput = document.getElementById('candidateCustomInput');
  const candidateLoading     = document.getElementById('candidateLoading');

  let candidateTargetDet = null;
  let candidateChoices = [];
  let candidateSelectedIndex = 0;
  let candidateOnClose = null;
  let candidateOnConfirm = null;
  let candidatePrepare = null; // (round 2) async text -> prepared foods (Group A rename)
  let candidateHideTimer = null;
  const CANDIDATE_LOADING_TEXT = candidateLoading ? candidateLoading.textContent : '';

  function renderCandidateList(){
    candidateList.innerHTML = '';
    candidateChoices.forEach((choice, i) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'candidate-row' + (i === candidateSelectedIndex ? ' selected' : '');
      row.textContent = choice.confidence ? `${choice.name}(${choice.confidence}%)` : choice.name;
      row.addEventListener('click', () => {
        candidateSelectedIndex = i;
        candidateCustomInput.value = ''; // a picked candidate replaces any typed name
        renderCandidateList();
      });
      candidateList.appendChild(row);
    });
  }

  // Page 4 rename: the sheet opens right away (loading) and candidates
  // arrive later from /api/recognize.
  function setCandidateChoices(choices){
    candidateChoices = choices;
    candidateSelectedIndex = choices.length ? 0 : -1;
    candidateLoading.hidden = true;
    renderCandidateList();
  }

  // Typing a name deselects any picked candidate — the typed name wins.
  candidateCustomInput.addEventListener('input', () => {
    if (candidateCustomInput.value.trim() && candidateSelectedIndex !== -1){
      candidateSelectedIndex = -1;
      renderCandidateList();
    }
  });

  // onClose is called after the sheet fully closes, whether by Cancel or
  // Confirm — the low-confidence queue uses it to chain to the next dish.
  // opts (Page 4 rename): allowCustom shows the "type a name" field and
  // lets the sheet open with no candidates yet; loading shows a
  // "searching" line until setCandidateChoices(); onConfirm(det,
  // prevCategory) runs after a confirmed rename.
  function openCandidateDialog(det, choices, onClose, opts){
    opts = opts || {};
    if (!choices.length && !opts.allowCustom){
      if (onClose) onClose();
      return;
    }
    clearTimeout(candidateHideTimer);

    candidateTargetDet = det;
    candidateChoices = choices;
    candidateSelectedIndex = choices.length ? 0 : -1;
    candidateOnClose = onClose || null;
    candidateOnConfirm = opts.onConfirm || null;
    candidatePrepare = opts.prepare || null;
    candidateCustomInput.hidden = !opts.allowCustom;
    candidateCustomInput.value = '';
    candidateLoading.hidden = !opts.loading;

    det.preEditState = det.confirmState;
    setConfirmState(det, 'editing');

    renderCandidateList();
    candidateSheet.hidden = false;
    document.body.classList.add('candidate-sheet-open');
    requestAnimationFrame(() => candidateSheet.classList.add('show'));
  }

  // silent=true skips the onClose callback — used when the recognize screen
  // resets for a new photo and any in-flight dialog must just disappear.
  function closeCandidateDialog(silent){
    const cb = candidateOnClose;
    candidateSheet.classList.remove('show');
    document.body.classList.remove('candidate-sheet-open');
    clearTimeout(candidateHideTimer);
    candidateHideTimer = setTimeout(() => { candidateSheet.hidden = true; }, 320);
    candidateTargetDet = null;
    candidateChoices = [];
    candidateOnClose = null;
    candidateOnConfirm = null;
    candidatePrepare = null;
    candidateCustomInput.hidden = true;
    candidateCustomInput.value = '';
    candidateLoading.hidden = true;
    if (!silent && cb) cb();
  }

  candidateCancelBtn.addEventListener('click', () => {
    if (candidateTargetDet && reportActive){
      logEvent('cancel', { actor: 'user', target: dishNoOf(candidateTargetDet), field: 'name', detail: { what: 'rename' } });
    }
    if (candidateTargetDet){
      setConfirmState(candidateTargetDet, candidateTargetDet.preEditState || 'pending');
    }
    closeCandidateDialog();
  });

  // (11/17 RA) Enter in the name box = 確認 (the same as tapping it)
  candidateCustomInput?.addEventListener('keydown', e => {
    // (Safari ends an IME choice with keyCode 229 and isComposing false)
    if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229){ e.preventDefault(); candidateConfirmBtn.click(); }
  });
  let candidateBusy = false;
  candidateConfirmBtn.addEventListener('click', async () => {
    if (candidateBusy) return;
    const det = candidateTargetDet;
    const typedRaw = candidateCustomInput.hidden ? '' : candidateCustomInput.value.trim();
    let custom = typedRaw.slice(0, DISH_NAME_MAX); // (a longer name made the record fail validation)
    const choice = candidateChoices[candidateSelectedIndex];
    if (det && !custom && !choice && !candidateCustomInput.hidden){
      showToast('請選一個菜名,或自己輸入');
      return;
    }
    const onConfirm = candidateOnConfirm;
    const prevCategory = det ? det.category : null;
    // (teacher 11/27 round 2) Group A rename: the typed text goes through
    // homophones -> connector split -> dictionary split first (prepareFoodInput);
    // the first food is the name, the others come back to onConfirm
    let prep = null;
    if (det && custom && candidatePrepare){
      const prepare = candidatePrepare;
      candidateBusy = true;
      const ctrls = [candidateConfirmBtn, candidateCancelBtn, candidateCustomInput];
      ctrls.forEach(el => { el.disabled = true; });
      candidateLoading.textContent = '整理中…';
      candidateLoading.hidden = false;
      try { prep = await prepare(typedRaw.slice(0, 80)); }
      catch (err){ prep = null; }
      finally {
        candidateBusy = false;
        ctrls.forEach(el => { el.disabled = false; });
        candidateLoading.hidden = true;
        candidateLoading.textContent = CANDIDATE_LOADING_TEXT;
      }
      // the sheet was closed / reset while the server answered
      if (candidateTargetDet !== det) return;
      if (prep && prep.foods.length) custom = prep.foods[0].name.slice(0, DISH_NAME_MAX);
    }
    const restCount = prep ? prep.foods.length - 1 : 0;
    const how = { inputType: 'typed', typed: typedRaw || null, prep };
    if (det && custom && custom === splitNameConfidence(det.name || '').name){
      // (audit 11/17) the same name typed again: nothing changes (no rename, the
      // confidence stays) — the sheet just closes. (round 2) Other foods in the
      // same text are still added.
      closeCandidateDialog();
      if (onConfirm) onConfirm(det, prevCategory, { ...how, unchanged: !restCount, nameKept: true });
      return;
    }
    if (det && custom){
      // typed by the user: no AI confidence, category left as it was
      det.name = custom;
      det.confidence = null;
      if (det.labelEl) renderDetLabel(det.labelEl, det);
      setConfirmState(det, 'confirmed');
    } else if (det && choice){
      det.name = `${choice.name}(${choice.confidence}%)`;
      det.confidence = choice.confidence;
      det.category = choice.category === 'beverage' ? 'beverage' : 'food';
      if (det.labelEl) renderDetLabel(det.labelEl, det);
      setConfirmState(det, 'confirmed');
    }
    closeCandidateDialog();
    if (det && onConfirm) onConfirm(det, prevCategory, custom ? how : { inputType: 'picked', typed: null });
  });

  // Low-confidence auto-detected dishes queue up here and are reviewed one
  // dialog at a time, instead of stacking several sheets at once.
  let lowConfidenceQueue = [];

  async function processLowConfidenceQueue(){
    if (!lowConfidenceQueue.length) return;
    const det = lowConfidenceQueue.shift();
    if (!currentDetections.includes(det)){
      processLowConfidenceQueue();
      return;
    }
    const candidates = await fetchCandidatesForDet(det);
    const fallback = { name: splitNameConfidence(det.name).name || det.name, confidence: det.confidence, category: det.category === 'beverage' ? 'beverage' : 'food' };
    const choices = candidates.length ? candidates : [fallback];
    openCandidateDialog(det, choices, () => processLowConfidenceQueue());
  }

  function setupRecognizeScreen(photoDataUrl){
    exitReportMode(); // a new photo always starts back on Page 3
    currentMealMeta = newMealMeta(); // "started" = the photo was confirmed
    recognizePhoto.src = photoDataUrl;
    resetRecognizeZoom(); // full photo while detecting / if nothing is found
    layoutRecognizePhoto(false); // again on 'load' once natural size is known
    recognizeOverlay.innerHTML = '';
    currentDetections = [];
    lowConfidenceQueue = [];
    cancelAutoAdvance();
    closeCandidateDialog(true);
    finishRecognizeBtn.disabled = true;
    updateProgress();
    autoDetectDishes(photoDataUrl);
  }

  function renderOneDetection(det, i){
    const box = document.createElement('div');
    box.className = 'det-box';
    box.dataset.detId = det.id;
    box.style.left = det.x + '%';
    box.style.top = det.y + '%';
    box.style.width = det.w + '%';
    box.style.height = det.h + '%';

    const label = document.createElement('span');
    label.className = 'det-label';
    det.labelEl = label;
    renderDetLabel(label, det);
    box.appendChild(label);

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'det-remove';
    removeBtn.setAttribute('aria-label', '刪除這個框');
    removeBtn.textContent = '×';
    removeBtn.addEventListener('click', e => {
      e.stopPropagation();
      currentDetections = currentDetections.filter(d => d.id !== det.id);
      box.remove();
      updateProgress();
    });

    const dot = document.createElement('button');
    dot.type = 'button';
    dot.className = 'det-dot';
    if (det.loading) dot.classList.add('loading');
    dot.setAttribute('aria-label', `確認第 ${i + 1} 道菜`);
    det.dotEl = dot;
    det.boxEl = box;

    dot.addEventListener('click', e => {
      e.stopPropagation();
      if (det.loading){
        showToast('還在辨識中,等結果出來再確認');
        return;
      }
      if (det.manualPendingSubmit){
        showToast('請先拖曳調整範圍,再按「✓ 確認範圍」送出辨識');
        return;
      }
      if (det.confirmState === 'pending'){
        setConfirmState(det, 'confirmed');
      }
    });

    // Voice-correct and detail-adjust now live only behind Diary's unified
    // ✏️ editor (see renderDiaryDishRow) — this screen just needs the ✓
    // confirm indicator, so there's no mic/⚙ button here anymore.
    box.append(removeBtn, dot);

    // Page 3's read-only marker: a numbered dot at the box's center, with
    // the label placed right under it (see resolveLabelOverlaps). The
    // confirm dot / × above stay in the DOM for Page 4 but are hidden by
    // the .recognize-preview CSS.
    if (RECOGNIZE_PREVIEW_ONLY){
      const marker = document.createElement('span');
      marker.className = 'det-marker';
      marker.textContent = String(i + 1);
      marker.setAttribute('aria-hidden', 'true');
      det.markerEl = marker;
      box.appendChild(marker);
      // The marker (and its label, via the same vars) sits at the center of
      // the box the backend returned, not the normalized display box — or,
      // for a dish added on Page 4, exactly where the user tapped.
      const a = det.apiBox;
      const center = a && [a.x, a.y, a.w, a.h].every(Number.isFinite)
        ? { x: a.x + a.w / 2, y: a.y + a.h / 2 }
        : det.tapPoint || null;
      if (center && det.w > 0 && det.h > 0){
        box.style.setProperty('--mx', `${(center.x - det.x) / det.w * 100}%`);
        box.style.setProperty('--my', `${(center.y - det.y) / det.h * 100}%`);
      }
      // Page 4 (Group A) selects a dish by tapping its marker; inert on Page 3
      marker.addEventListener('click', e => {
        if (!reportActive) return;
        e.stopPropagation();
        onReportMarkerTap(det);
      });
      marker.addEventListener('keydown', e => {
        if (!reportActive || (e.key !== 'Enter' && e.key !== ' ')) return;
        e.preventDefault();
        onReportMarkerTap(det);
      });
    }
    recognizeOverlay.appendChild(box);

    if (det.manualPendingSubmit){
      addManualBoxControls(det, box);
    }

    setConfirmState(det, det.confirmState);
  }

  /* ---------- manual box: drag the corner spawner onto the photo ---------- */
  const MANUAL_BOX_DEFAULT_SIZE = 24; // percent of the photo, a reasonable default dish size

  // The rectangle (client coords) the photo is actually drawn in. The <img>
  // fills recognizeWrap with object-fit:contain, so when the photo's aspect
  // ratio differs from the frame it's letterboxed — every /api/detect box is
  // a percentage of the FULL photo, so boxes, manual-box drops, and resizing
  // must all be measured against this rect, never the <img>/wrap box itself.
  function photoRect(){
    const r = recognizePhoto.getBoundingClientRect();
    const nw = recognizePhoto.naturalWidth;
    const nh = recognizePhoto.naturalHeight;
    if (!nw || !nh || !r.width || !r.height) return r; // not loaded yet
    const scale = Math.min(r.width / nw, r.height / nh);
    const width = nw * scale;
    const height = nh * scale;
    const left = r.left + (r.width - width) / 2;
    const top = r.top + (r.height - height) / 2;
    return { left, top, width, height, right: left + width, bottom: top + height };
  }

  // Pin the overlay (which holds every .det-box, positioned in %) exactly
  // over the drawn photo area, so a box's % maps to the same % of the photo.
  function layoutRecognizeOverlay(){
    const wrap = recognizeWrap.getBoundingClientRect();
    if (!wrap.width || !wrap.height) return; // screen hidden — redone on show
    const p = photoRect();
    recognizeOverlay.style.left = `${p.left - wrap.left}px`;
    recognizeOverlay.style.top = `${p.top - wrap.top}px`;
    recognizeOverlay.style.width = `${p.width}px`;
    recognizeOverlay.style.height = `${p.height}px`;
    // label positions/clamps depend on pixel sizes, so redo them too
    resolveLabelOverlaps();
  }

  /* ---------- photo display frame + zoom-to-food ---------- */
  // Display-only zoom: every det keeps its x/y/w/h as % of the FULL photo.
  // Zooming just draws the whole <img> bigger and shifted inside the
  // clipping frame (recognizeWrap); photoRect() then reports that full,
  // partly-offscreen photo rect, so layoutRecognizeOverlay() and
  // clientToPct() keep mapping boxes / manual drops correctly unchanged.
  const FOOD_CROP_MARGIN = 8;   // % of the photo added around the dishes, each side
  const FOOD_CROP_MIN_W = 0.4;  // never zoom in past 40% of the photo's width (one tiny dish)

  let zoomMode = 'full';  // 'full' | 'food'
  let foodCrop = null;    // {x,y,w,h} in natural px; null = nothing to zoom to
  let shownCrop = null;   // the crop currently laid out, to animate from

  // Union of every box + margin, grown to the frame's aspect ratio (which
  // is the photo's own) and kept inside the photo.
  function computeFoodCrop(){
    const nw = recognizePhoto.naturalWidth;
    const nh = recognizePhoto.naturalHeight;
    if (!nw || !nh || !currentDetections.length) return null;
    let x0 = 100, y0 = 100, x1 = 0, y1 = 0;
    currentDetections.forEach(d => {
      x0 = Math.min(x0, d.x); y0 = Math.min(y0, d.y);
      x1 = Math.max(x1, d.x + d.w); y1 = Math.max(y1, d.y + d.h);
    });
    x0 = Math.max(0, x0 - FOOD_CROP_MARGIN); y0 = Math.max(0, y0 - FOOD_CROP_MARGIN);
    x1 = Math.min(100, x1 + FOOD_CROP_MARGIN); y1 = Math.min(100, y1 + FOOD_CROP_MARGIN);

    const aspect = nw / nh;
    let w = (x1 - x0) / 100 * nw;
    let h = (y1 - y0) / 100 * nh;
    if (w / h < aspect) w = h * aspect; else h = w / aspect;
    if (w < nw * FOOD_CROP_MIN_W){ w = nw * FOOD_CROP_MIN_W; h = w / aspect; }
    w = Math.min(w, nw);
    h = Math.min(h, nh);
    if (w >= nw * 0.98) return null; // food already fills the photo — nothing to zoom

    const cx = (x0 + x1) / 2 / 100 * nw;
    const cy = (y0 + y1) / 2 / 100 * nh;
    return {
      x: Math.max(0, Math.min(nw - w, cx - w / 2)),
      y: Math.max(0, Math.min(nh - h, cy - h / 2)),
      w, h
    };
  }

  // Sizes the frame to the photo's aspect ratio (width-filled; height-filled
  // only when the photo is too tall), centers it on the plain stage, then
  // draws the photo at the current crop and re-pins the overlay.
  function layoutRecognizePhoto(animate){
    // Always measure with no zoom animation transform in play. Removing the
    // transition class alone isn't enough: a transition already running
    // stays applied until the next style flush, so a re-layout mid-animation
    // (e.g. the ResizeObserver firing as the hint line disappears) would
    // measure the half-zoomed photo — cancel it explicitly.
    if (recognizeContent.getAnimations){
      recognizeContent.getAnimations().forEach(a => a.cancel());
    }
    recognizeContent.classList.remove('zoom-animating');
    recognizeContent.style.transform = '';

    const stage = recognizeStage.getBoundingClientRect();
    if (!stage.width || !stage.height) return; // screen hidden — redone on show
    const nw = recognizePhoto.naturalWidth;
    const nh = recognizePhoto.naturalHeight;
    if (!nw || !nh){
      // not loaded yet: CSS fallback (frame = stage, photo contained in it)
      ['left', 'top', 'width', 'height'].forEach(p => {
        recognizeWrap.style[p] = '';
        recognizePhoto.style[p] = '';
      });
      layoutRecognizeOverlay();
      updateZoomToggle();
      return;
    }

    const fit = Math.min(stage.width / nw, stage.height / nh);
    const fw = nw * fit;
    const fh = nh * fit;
    recognizeWrap.style.left = `${(stage.width - fw) / 2}px`;
    recognizeWrap.style.top = `${(stage.height - fh) / 2}px`;
    recognizeWrap.style.width = `${fw}px`;
    recognizeWrap.style.height = `${fh}px`;

    const crop = (zoomMode === 'food' && foodCrop) ? foodCrop : { x: 0, y: 0, w: nw, h: nh };
    const s = fw / crop.w;
    recognizePhoto.style.left = `${-crop.x * s}px`;
    recognizePhoto.style.top = `${-crop.y * s}px`;
    recognizePhoto.style.width = `${nw * s}px`;
    recognizePhoto.style.height = `${nh * s}px`;

    layoutRecognizeOverlay();

    const prev = shownCrop;
    shownCrop = crop;
    if (animate && prev && (prev.x !== crop.x || prev.y !== crop.y || prev.w !== crop.w)){
      animateZoomFrom(prev, crop, fw);
    }
    updateZoomToggle();
  }

  // FLIP: the final layout is already in place (and was measured); briefly
  // transform the content back to where the previous crop drew it, then let
  // it transition to identity.
  function animateZoomFrom(prev, next, frameW){
    const sPrev = frameW / prev.w;
    const sNext = frameW / next.w;
    const tx = (next.x - prev.x) * sPrev;
    const ty = (next.y - prev.y) * sPrev;
    recognizeContent.style.transform = `translate(${tx}px, ${ty}px) scale(${sPrev / sNext})`;
    recognizeContent.getBoundingClientRect(); // commit the start frame
    recognizeContent.classList.add('zoom-animating');
    recognizeContent.style.transform = '';
    recognizeContent.addEventListener('transitionend', () => {
      recognizeContent.classList.remove('zoom-animating');
      resolveLabelOverlaps(); // re-place labels against the settled layout
    }, { once: true });
  }

  function updateZoomToggle(){
    recognizeZoomToggle.hidden = !foodCrop;
    recognizeZoomToggle.textContent = zoomMode === 'food' ? '查看完整照片' : '放大到食物範圍';
  }

  function zoomToFood(){
    foodCrop = computeFoodCrop();
    zoomMode = foodCrop ? 'food' : 'full';
    layoutRecognizePhoto(true);
  }

  function resetRecognizeZoom(){
    zoomMode = 'full';
    foodCrop = null;
    shownCrop = null;
  }

  recognizeZoomToggle.addEventListener('click', e => {
    e.stopPropagation();
    // (11/13) 查看完整照片 / back to the dishes: recorded, not counted
    logUserAction('photo_zoom_toggled', { before: zoomMode, after: zoomMode === 'food' ? 'full' : 'food' });
    if (zoomMode === 'food'){
      zoomMode = 'full';
      layoutRecognizePhoto(true);
    } else {
      zoomToFood(); // recompute — manual boxes may have been added since
    }
  });

  recognizePhoto.addEventListener('load', () => layoutRecognizePhoto(false));
  window.addEventListener('resize', () => layoutRecognizePhoto(false));
  // Also catches layout changes that aren't window resizes: the screen
  // becoming visible, the hint line above the photo appearing/disappearing.
  if ('ResizeObserver' in window){
    new ResizeObserver(() => layoutRecognizePhoto(false)).observe(recognizeStage);
  }

  function clientToPct(clientX, clientY){
    const r = photoRect();
    return {
      x: Math.max(0, Math.min(100, ((clientX - r.left) / r.width) * 100)),
      y: Math.max(0, Math.min(100, ((clientY - r.top) / r.height) * 100))
    };
  }

  function addManualBoxControls(det, box){
    const handle = document.createElement('button');
    handle.type = 'button';
    handle.className = 'det-box-resize-handle';
    handle.setAttribute('aria-label', '拖曳調整這個框的大小');

    const confirmRangeBtn = document.createElement('button');
    confirmRangeBtn.type = 'button';
    confirmRangeBtn.className = 'det-box-confirm-range';
    confirmRangeBtn.textContent = '✓ 確認範圍';
    confirmRangeBtn.setAttribute('aria-label', '確認框選範圍,送出辨識');

    handle.addEventListener('pointerdown', e => {
      e.stopPropagation();
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);

      function onMove(ev){
        const p = clientToPct(ev.clientX, ev.clientY);
        det.w = Math.max(8, Math.min(100 - det.x, p.x - det.x));
        det.h = Math.max(8, Math.min(100 - det.y, p.y - det.y));
        box.style.width = det.w + '%';
        box.style.height = det.h + '%';
      }
      function onUp(){
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
      }
      document.addEventListener('pointermove', onMove);
      document.addEventListener('pointerup', onUp);
    });

    confirmRangeBtn.addEventListener('click', e => {
      e.stopPropagation();
      handle.remove();
      confirmRangeBtn.remove();
      det.manualPendingSubmit = false;
      submitManualBoxForRecognition(det);
    });

    box.append(handle, confirmRangeBtn);
  }

  async function submitManualBoxForRecognition(det){
    det.loading = true;
    det.name = null;
    if (det.labelEl) renderDetLabel(det.labelEl, det);
    if (det.dotEl) det.dotEl.classList.add('loading');
    showToast('框好了,正在辨識這道菜…');

    const candidates = await fetchCandidatesForDet(det);

    det.loading = false;
    if (det.dotEl) det.dotEl.classList.remove('loading');

    if (!candidates.length){
      det.name = '辨識失敗,自己填';
      det.confidence = 0;
      if (det.labelEl) renderDetLabel(det.labelEl, det);
      updateProgress();
      showToast('辨識失敗,可以用語音或細部調整自己填菜名');
      return;
    }

    const top = candidates[0];
    det.name = `${top.name}(${top.confidence}%)`;
    det.confidence = top.confidence;
    det.category = top.category === 'beverage' ? 'beverage' : 'food';
    if (det.labelEl) renderDetLabel(det.labelEl, det);
    updateProgress();

    if (top.confidence < CONFIDENCE_DIALOG_THRESHOLD * 100){
      openCandidateDialog(det, candidates, null);
    }
  }

  function createManualBox(centerXPct, centerYPct){
    let w = MANUAL_BOX_DEFAULT_SIZE;
    let h = MANUAL_BOX_DEFAULT_SIZE;
    let x = Math.max(0, Math.min(100 - w, centerXPct - w / 2));
    let y = Math.max(0, Math.min(100 - h, centerYPct - h / 2));

    const idx = currentDetections.length;
    const det = {
      id: `manual${Date.now()}`,
      x, y, w, h,
      name: '拖曳邊角調整範圍,再按 ✓ 確認',
      confidence: 0,
      category: 'food',
      loading: false,
      confirmState: 'pending',
      manualPendingSubmit: true
    };
    currentDetections.push(det);
    renderOneDetection(det, idx);
    updateProgress();
  }

  manualBoxSpawner.addEventListener('pointerdown', e => {
    e.preventDefault();
    const ghost = document.createElement('div');
    ghost.className = 'manual-box-ghost';
    document.body.appendChild(ghost);

    function positionGhost(clientX, clientY){
      ghost.style.left = clientX + 'px';
      ghost.style.top = clientY + 'px';
    }
    positionGhost(e.clientX, e.clientY);

    function onMove(ev){
      positionGhost(ev.clientX, ev.clientY);
    }
    function onUp(ev){
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onUp);
      ghost.remove();

      // must land on the photo AND inside the visible frame (when zoomed,
      // the photo rect extends past the frame's clipped edges)
      const r = photoRect();
      const v = recognizeWrap.getBoundingClientRect();
      if (ev.clientX < Math.max(r.left, v.left) || ev.clientX > Math.min(r.right, v.right)
          || ev.clientY < Math.max(r.top, v.top) || ev.clientY > Math.min(r.bottom, v.bottom)){
        return; // dropped outside the photo — do nothing, spawner stays put
      }
      const p = clientToPct(ev.clientX, ev.clientY);
      createManualBox(p.x, p.y);
    }
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
  });

  // GPT-4o's boxes are an estimate, not pixel-accurate detection (see
  // README), so a Diary thumbnail cropped exactly to the box can end up
  // clipping a bit of the dish at the edges. Padding the crop region a
  // little — just for the thumbnail, not the live det.x/y/w/h used for
  // confirming/re-recognizing — lowers the odds of that without needing a
  // more precise (and non-free) detection model.
  const THUMBNAIL_SAFETY_MARGIN = 0.12; // 12% of the box's own size, each side
  function padBoxForThumbnail(x, y, w, h){
    const padW = w * THUMBNAIL_SAFETY_MARGIN;
    const padH = h * THUMBNAIL_SAFETY_MARGIN;
    let nx = x - padW;
    let ny = y - padH;
    let nw = w + padW * 2;
    let nh = h + padH * 2;

    if (nx < 0){ nw += nx; nx = 0; }
    if (ny < 0){ nh += ny; ny = 0; }
    if (nx + nw > 100) nw = 100 - nx;
    if (ny + nh > 100) nh = 100 - ny;

    return { x: nx, y: ny, w: nw, h: nh };
  }

  // Shared by the auto-advance timer once every dish is confirmed. The
  // button itself is now a non-interactive status label (see
  // updateProgress) — it's hidden exactly when this would be reachable, so
  // there's no click path into this anymore, only the auto-advance one.
  async function performFinishRecognize(){
    const total = currentDetections.length;
    if (total === 0 || currentDetections.some(d => d.loading) || !allDishesConfirmed()){
      return;
    }
    cancelAutoAdvance();
    await saveCurrentMeal();
  }

  // Shared save path: Page 3's "下一步" and the (Page 4) confirm flow above.
  // Builds the meal record — study group + each dish's name, confidence,
  // category and full-photo box (% coordinates, for later thumbnail crops
  // and Page 4 marking) — then shows it as a Diary card.
  // opts (Group B chat only): extraDets = dishes added in the chat that are
  // not on the photo (no box); recordExtra = extra record fields (the chat).
  // all five fields, null when empty / not applicable (fieldSource 'na');
  // containerType is always null since 10/22 (the field was removed)
  function savedDetail(d){
    const x = d.detail || {};
    return {
      ...Object.fromEntries(REPORT_FIELDS.map(k => [k, k === 'containerType' ? null : x[k] || null])),
      // 調味 (11/01): a list ([] = nothing picked), null where it doesn't apply
      seasonings: Array.isArray(x.seasonings) ? x.seasonings.slice() : null,
      // (11/17) grams the user gave (A typed / scenario food, B/C said in the chat); null = none
      portionGrams: Number.isInteger(x.portionGrams) ? x.portionGrams : null
    };
  }
  function savedFieldSource(d){
    const src = { ...(d.fieldSource || {}), containerType: 'na' };
    if (!src.seasonings) src.seasonings = Array.isArray((d.detail || {}).seasonings) ? 'default' : 'na';
    // a count that applies but was never given stays empty (not 'na')
    if (!src.count){
      if (Number.isInteger(d.count)) src.count = 'default';
      else if (!hasCountStep(d)) src.count = 'na';
    }
    return src;
  }

  async function saveCurrentMeal(opts = {}){
    const photoDataUrl = currentPhotoData;
    const allDets = currentDetections.concat(opts.extraDets || []);
    // Each Diary dish gets its own thumbnail — the actual bounding-box crop,
    // not the whole plate photo — so cards stay recognizable at a glance.
    const dishes = await Promise.all(allDets.map(async d => {
      let thumbUrl = photoDataUrl;
      if (d.onPhoto !== false) try {
        const padded = padBoxForThumbnail(d.x, d.y, d.w, d.h);
        thumbUrl = await cropRegionToDataUrl(photoDataUrl, padded.x, padded.y, padded.w, padded.h);
      } catch (err){
        console.error('[finishRecognize] crop failed for dish thumbnail:', err);
      }
      if (d.onPhoto === false){
        // Group B: a dish the user mentioned in the chat — no box on the photo
        return {
          name: d.name, confidence: null,
          detail: savedDetail(d),
          category: d.category === 'beverage' ? 'beverage' : 'food',
          box: null, displayBox: null, source: d.source || 'chat', tapPoint: null,
          foodType: d.foodType || 'other', fieldSource: savedFieldSource(d),
          ...(d.scenarioNo ? { scenarioNo: d.scenarioNo } : {}),
          // (12/11) question 1: the dish it is under — its number in THIS record (null if that dish was deleted)
          ...(d.underDishId ? { underDish: (() => { const i = currentDetections.findIndex(x => x.id === d.underDishId); return i >= 0 ? i + 1 : null; })(), underDishName: d.underDishName || null } : {}),
          ...(d.splitFromDish ? { splitFromDish: d.splitFromDish, splitFromNo: d.splitFromNo } : {}),
          // (11/17) what the user typed, when the name was cleaned (殭屍 → 薑絲, 180克 → portionGrams)
          ...(d.inputText ? { inputText: d.inputText } : {}),
          // (A: an added food can be walked through to 完成這道菜 too)
          ...(chatMode ? {} : { userReviewed: !!d.userReviewed }),
          // (方案①) A: only 份量 was asked (true) / every page was opened from question 2 (false)
          ...(!chatMode && d.source === 'scenario' ? { sizeOnlyPages: d.userReviewed ? !d.allSteps : null } : {}),
          notes: [...(d.notes || [])],
          ...(d.count || d.countable ? { count: d.count || null, countUnit: d.countUnit || null, countEdits: d.countEdits || 0, countable: true, ...(chatMode ? { countConfirmed: !!d.countConfirmed } : {}) } : {}),
          ...savedComposite(d),
          nutrition: savedNutrition(d),
          thumbUrl
        };
      }
      return {
        name: d.name,
        confidence: d.confidence,
        detail: savedDetail(d),
        category: d.category === 'beverage' ? 'beverage' : 'food',
        // box = exactly what /api/detect returned (manual boxes: as drawn);
        // displayBox = the normalized one drawn on screen / used for the thumbnail
        box: d.apiBox ? { ...d.apiBox } : { x: d.x, y: d.y, w: d.w, h: d.h },
        displayBox: { x: d.x, y: d.y, w: d.w, h: d.h },
        // 'ai' = from /api/detect; 'user' = added on Page 4 by tapping the
        // photo (tapPoint = where, % of the full photo)
        source: d.addedByUser ? 'user' : 'ai',
        tapPoint: d.tapPoint ? { ...d.tapPoint } : null,
        foodType: d.foodType || 'other',
        fieldSource: savedFieldSource(d),
        // Group A: the user walked through this dish's pages to 完成這道菜
        ...(chatMode ? {} : { userReviewed: !!d.userReviewed }),
        // countable dishes: final count (AI's is in aiOriginal.count) + edits
        ...(d.count || d.countable ? {
          count: d.count || null, countUnit: d.countUnit || null, countEdits: d.countEdits || 0, countable: true,
          ...(chatMode ? { countConfirmed: !!d.countConfirmed } : {})
        } : {}),
        // calorie result for this dish (match level, matched item, source,
        // numbers, explanation); null when never calculated (Group B for now)
        ...savedComposite(d),
        nutrition: savedNutrition(d),
        // Group B only: notes from the chat, the AI's original recognition,
        // and the name before a rename made in the chat
        ...(d.notes ? { notes: [...d.notes] } : {}),
        ...(d.aiOriginal ? { aiOriginal: { ...d.aiOriginal } } : {}),
        ...(d.renamedFrom ? { renamedFrom: d.renamedFrom } : {}),
        // (11/27) a rename typed as a sentence and split into several foods: the sentence as typed
        ...(d.inputText ? { inputText: d.inputText } : {}),
        thumbUrl
      };
    }));

    // small thumbnails: they are also kept in this device's Diary copy
    await Promise.all(dishes.map(async d => {
      if (d.thumbUrl) d.thumbUrl = (await window.PictaSync.shrink(d.thumbUrl, 160, 0.75)) || d.thumbUrl;
    }));
    const meta = currentMealMeta || newMealMeta();
    const doneAt = new Date().toISOString();
    meta.editLog.addedDishes = allDets.filter(d => d.addedByUser || d.onPhoto === false)
      .map(d => ({ name: splitNameConfidence(d.name || '').name, source: d.source === 'scenario' || d.source === 'rename-split' ? d.source : d.onPhoto === false ? 'chat' : 'user' }));
    let photoUpload = null;
    let photoInfo = { saved: false, reason: 'disabled' };
    if (SAVE_PHOTOS){
      try {
        photoUpload = await window.PictaSync.compressPhoto(photoDataUrl, { maxEdge: 1024, quality: 0.7, maxBytes: 900 * 1024 });
        photoInfo = { saved: true, width: photoUpload.width, height: photoUpload.height, bytes: photoUpload.bytes, quality: photoUpload.quality };
      } catch (err){
        photoInfo = { saved: false, reason: 'compress-failed' };
      }
    }

    const task = taskSummary();
    const record = {
      // unique, and the Firestore document id (so a retry can't duplicate)
      id: `m-${(crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12))}`,
      pid: PARTICIPANT_ID,
      group: STUDY_GROUP,
      mealId: MEAL_ID,
      appVersion: APP_VERSION,
      userAgent: navigator.userAgent,
      createdAt: doneAt,
      times: {
        startedAt: meta.startedAt,
        nextAt: meta.nextAt,
        doneAt,
        durationSec: Math.round((Date.parse(doneAt) - Date.parse(meta.startedAt)) / 100) / 10,
        // task_start … final_confirmed (events below)
        ...(task ? task.times : {})
      },
      events: task ? task.events : [],
      userActionCount: task ? task.userActionCount : null,
      // (11/13) the AI draft of the photo that was saved: 'ok' / 'empty' (the
      // AI answered, no food) / 'failed' (error or timeout — no draft at all)
      aiDraftStatus: meta.aiDraftStatus || null,
      aiDraftFailed: meta.aiDraftStatus === 'failed',
      ...(meta.aiDraftStatus === 'failed' ? { aiDraftFailReason: meta.aiDraftFailReason || null } : {}),
      aiDraftAttempts: task ? task.aiDraftAttempts : [],
      ...(task && task.eventsCapped ? { eventsCapped: true } : {}),
      aiDetections: meta.aiDetections,
      editLog: meta.editLog,
      apiErrors: meta.apiErrors,
      photo: photoInfo,
      // whole-meal estimate (only dishes with a number add in)
      nutrition: dishes.some(x => x.nutrition) ? window.PictaCalorie.mealSnapshot(allDets.map(d => d.id)) : null,
      dishes,
      ...(opts.recordExtra || {})
    };
    currentTask = null; // this meal's task ends with its record
    fitRecordSize(record);
    mealRecords.push(record);
    record.localPhoto = await window.PictaSync.shrink(photoDataUrl, 640, 0.6);
    record.syncStatus = 'pending';

    addMealCard(photoDataUrl, dishes.length, dishes, record);
    persistDiary();
    window.PictaSync.enqueue(uploadableRecord(record), photoUpload ? photoUpload.dataUrl : null);
    currentMealMeta = null;
    showToast('這餐記錄好了!');
    currentPhotoData = null;
    goToScreen('diary');
  }

  // Page 3 -> Page 4. Group A fills in each dish on its own Page 4 (report
  // screen); Groups B and C report by chatting, on the same screen in chat
  // mode (C also gets suggestion buttons above the input).
  // The group goes onto the record.
  recognizeNextBtn.addEventListener('click', async () => {
    if (isAutoDetecting || isSavingMeal || !currentPhotoData) return;
    // (11/13) recorded, not counted; dishCount = dishes on the draft
    logUserAction('next_pressed', { detail: { from: 'recognize', dishCount: currentDetections.length, aiDraft: currentMealMeta ? currentMealMeta.aiDraftStatus || null : null } });
    if (currentMealMeta && !currentMealMeta.nextAt) currentMealMeta.nextAt = new Date().toISOString();
    if (STUDY_GROUP === 'A'){
      enterReportMode();
      return;
    }
    if (IS_CHAT_GROUP){
      enterChatMode();
      return;
    }
    logFinalConfirmed();
    isSavingMeal = true;
    updateProgress();
    try {
      await saveCurrentMeal();
    } finally {
      isSavingMeal = false;
      updateProgress();
    }
  });

  window.addEventListener('beforeunload', () => {
    if (stream) stream.getTracks().forEach(t => t.stop());
  });

  /* ---------- detail adjustment panel ---------- */
  const detailAdjustModal = document.getElementById('detailAdjustModal');
  const detailAdjustClose = document.getElementById('detailAdjustClose');
  const detailAdjustCancelBtn = document.getElementById('detailAdjustCancelBtn');
  const detailAdjustConfirmBtn = document.getElementById('detailAdjustConfirmBtn');
  const detailNameField = document.getElementById('detailNameField');
  const detailNameInput = document.getElementById('detailNameInput');
  const detailContainerList = document.getElementById('detailContainerList');
  const detailSizeList = document.getElementById('detailSizeList');
  const detailCookingList = document.getElementById('detailCookingList');
  const detailSugarList = document.getElementById('detailSugarList');
  const detailSaltList = document.getElementById('detailSaltList');

  // Same reasoning as DIARY_ICON_*/FOOD_COOKING_METHODS above: plain emoji
  // render inconsistently across devices, so every picker icon in this
  // modal is inline SVG.
  const containerOptions = [
    { value: 'plate', icon: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><ellipse cx="12" cy="12" rx="8.5" ry="6" fill="none" stroke="currentColor" stroke-width="1.6"/><ellipse cx="12" cy="12" rx="4" ry="2.8" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>', label: '盤子' },
    { value: 'bowl', icon: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M4 11h16a8 8 0 0 1-16 0Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>', label: '碗' },
    { value: 'cup', icon: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M7 4h10l-1.2 15a1.5 1.5 0 0 1-1.5 1.3h-4.6a1.5 1.5 0 0 1-1.5-1.3Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>', label: '杯子' }
  ];
  // 便當盒 (10/22) — a plain box
  containerOptions.push({ value: 'lunchbox', icon: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect x="3.5" y="7" width="17" height="11" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M3.5 10.5h17M12 10.5V18" stroke="currentColor" stroke-width="1.4"/></svg>', label: '便當盒' });
  const sizeOptions = ['XS', 'S', 'M', 'L', 'XL'];
  // Same reasoning as DIARY_ICON_* above: these were emoji and rendered as a
  // garbled glyph on some devices/fonts. Every cooking-method icon — both the
  // fixed Diary-row one and this per-option picker set — is now inline SVG.
  const FOOD_COOKING_METHODS = [
    { value: '沙拉', icon: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M4 12h16a8 8 0 0 1-16 0Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9 12c0-3 1-6 1-6M15 12c0-3-1-6-1-6M12 12c0-4 .5-7 .5-7" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>' },
    { value: '水煮', icon: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M5 11h14v3a7 7 0 0 1-14 0Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9 8c0-1.2.8-1.2.8-2.4S9 4.2 9 3M13 8c0-1.2.8-1.2.8-2.4S13 4.2 13 3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>' },
    { value: '蒸', icon: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect x="5" y="13" width="14" height="7" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M9 10c0-1.2.9-1.2.9-2.4S9 5.2 9 4M12.5 10c0-1.2.9-1.2.9-2.4S12.5 5.2 12.5 4M16 10c0-1.2.9-1.2.9-2.4S16 5.2 16 4" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>' },
    { value: '炒', icon: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M3 12h14v1a7 7 0 0 1-14 0Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><line x1="17" y1="12.5" x2="21.5" y2="12.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="7.5" cy="8" r=".9" fill="currentColor"/><circle cx="10.5" cy="6.3" r=".9" fill="currentColor"/><circle cx="13.5" cy="8" r=".9" fill="currentColor"/></svg>' },
    { value: '煎', icon: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M3 15h13" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><line x1="16" y1="15" x2="20.5" y2="15" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M6 15c0-1.8 1.3-2.8 3-2.8s3 1 3 2.8" fill="none" stroke="currentColor" stroke-width="1.3"/><circle cx="9" cy="13.4" r=".7" fill="currentColor"/></svg>' },
    { value: '炸', icon: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M5 11h14v3a7 7 0 0 1-14 0Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><circle cx="9" cy="6" r="1" fill="currentColor"/><circle cx="12.5" cy="4.5" r="1" fill="currentColor"/><circle cx="16" cy="6" r="1" fill="currentColor"/></svg>' },
    { value: '烤', icon: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect x="4" y="6" width="16" height="13" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.6"/><line x1="4" y1="11" x2="20" y2="11" stroke="currentColor" stroke-width="1.4"/><circle cx="7" cy="15.5" r="1" fill="currentColor"/><circle cx="12" cy="15.5" r="1" fill="currentColor"/><circle cx="17" cy="15.5" r="1" fill="currentColor"/></svg>' },
    { value: '燒烤', icon: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><line x1="4" y1="10" x2="20" y2="10" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><line x1="4" y1="14" x2="20" y2="14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M7 20c-1.5-2 1-3 0-5M12 20c-1.5-2 1-3 0-5M17 20c-1.5-2 1-3 0-5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>' },
    { value: '烘焙', icon: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 4c1.5 2-1 3 0 5s2.5 2.5 2.5 4.5A2.5 2.5 0 0 1 12 16a2.5 2.5 0 0 1-2.5-2.5c0-2 2.5-3.5 2.5-4.5s-1.5-3 0-5Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M6 20c0-3 2.7-5 6-5s6 2 6 5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>' }
  ];
  FOOD_COOKING_METHODS.push(
    { value: '生食', icon: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 6c-4 0-7 3.5-7 7.5S8 20 12 20s7-2.5 7-6.5S16 6 12 6Z" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M12 6c0-1.5 1-2.5 2.5-3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>' },
    { value: '滷', icon: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M4 11h16v2a6 6 0 0 1-6 6h-4a6 6 0 0 1-6-6Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M7 14h10" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path d="M10 8c0-1 1-1 1-2M14 8c0-1 1-1 1-2" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>' },
    { value: '燉', icon: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M5 10h14v5a5 5 0 0 1-5 5h-4a5 5 0 0 1-5-5Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M3 10h18M10 7h4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>' }
  );
  // same order as field-defaults.js OPTIONS.cookingMethodFood
  FOOD_COOKING_METHODS.sort((a, b) => FIELD_DEFAULTS.OPTIONS.cookingMethodFood.indexOf(a.value) - FIELD_DEFAULTS.OPTIONS.cookingMethodFood.indexOf(b.value));
  const BEVERAGE_COOKING_METHODS = [
    { value: '沖泡', icon: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M6 9h12l-1.5 10a2 2 0 0 1-2 1.7h-5a2 2 0 0 1-2-1.7Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9 4c1 1-1 2 0 3M13 4c1 1-1 2 0 3" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>' },
    { value: '現煮', icon: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M5 12h10v3a5 5 0 0 1-10 0Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M15 13h2a2.5 2.5 0 0 1 0 5h-2" fill="none" stroke="currentColor" stroke-width="1.5"/><line x1="7" y1="9" x2="7" y2="6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>' },
    { value: '現榨', icon: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16Z" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M12 4v16M12 4 8 8M12 4l4 4M12 20l-4-4M12 20l4-4" fill="none" stroke="currentColor" stroke-width="1.2"/></svg>' },
    { value: '冰鎮', icon: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><line x1="5" y1="12" x2="19" y2="12" stroke="currentColor" stroke-width="1.3"/><line x1="12" y1="5" x2="12" y2="19" stroke="currentColor" stroke-width="1.3"/></svg>' },
    { value: '熱飲', icon: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M5 11h12v3a6 6 0 0 1-12 0Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M17 12h1.5a2 2 0 0 1 0 4H17" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M9 8c0-1.2.9-1.2.9-2.4S9 3.2 9 2M13 8c0-1.2.9-1.2.9-2.4S13 3.2 13 2" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>' },
    { value: '調製', icon: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M5 5h14l-7 8Z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><line x1="12" y1="13" x2="12" y2="20" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><line x1="8.5" y1="20" x2="15.5" y2="20" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>' },
    { value: '不適用', icon: '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="1.6"/><line x1="6.5" y1="17.5" x2="17.5" y2="6.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>' }
  ];
  const sugarOptions = [
    { value: '無糖', level: 0 },
    { value: '微糖(四分之一)', level: 25 },
    { value: '半糖', level: 50 },
    { value: '少糖(四分之三)', level: 75 },
    { value: '全糖', level: 100 }
  ];
  // Same salt-shaker glyph as DIARY_ICON_SALT — the amount already reads
  // from the label text, so every option reuses one consistent icon.
  const SALT_SHAKER_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M9.5 4h5l.9 2.5h-6.8Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><path d="M8.4 6.5h7.2L14.4 19a1 1 0 0 1-1 1h-2.8a1 1 0 0 1-1-1Z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/><circle cx="10.8" cy="10" r=".6" fill="currentColor"/><circle cx="13.2" cy="10" r=".6" fill="currentColor"/><circle cx="12" cy="12.4" r=".6" fill="currentColor"/></svg>';
  const saltOptions = [
    { value: '無鹽', icon: SALT_SHAKER_ICON },
    { value: '1/4 茶匙', icon: SALT_SHAKER_ICON },
    { value: '1/2 茶匙', icon: SALT_SHAKER_ICON },
    { value: '3/4 茶匙', icon: SALT_SHAKER_ICON },
    { value: '1 茶匙', icon: SALT_SHAKER_ICON }
  ];

  let detailAdjustTarget = null;
  let detailDraft = {};
  let detailCountDraft = null; // the Diary edit sheet's 數量 (null = not known yet: "?")
  let detailCountShown = false;
  const detailCountRow = document.getElementById('detailCountRow');
  // (11/13) a tap inside the Diary ✏️ sheet: into that saved meal's events
  // (afterFinal); the change itself is diary_field_changed on 確認
  function logDiarySheet(event, o = {}){
    const rec = detailAdjustTarget && diaryDishRecord.get(detailAdjustTarget);
    if (!rec) return null;
    return logAfterFinal(rec, event, { target: rec.dishes.indexOf(detailAdjustTarget) + 1 || null, ...o });
  }
  const stepDetailCount = delta => {
    if (!detailCountShown) return;
    logDiarySheet('diary_option_tapped', { field: 'count', before: detailCountDraft ?? null, after: stepCount(detailCountDraft, delta) ?? null, detail: { delta } });
    detailCountDraft = stepCount(detailCountDraft, delta);
    renderCountStepper('detailCount', detailCountDraft, detailAdjustTarget && detailAdjustTarget.countUnit);
    // the row's visibility depends on whether the draft differs (a user count is kept on rename)
    if (detailAdjustTarget && !detailNameField.hidden) syncDetailSections(detailAdjustTarget, detailNameInput.value.trim());
  };
  document.getElementById('detailCountMinus')?.addEventListener('click', () => stepDetailCount(-1));
  document.getElementById('detailCountPlus')?.addEventListener('click', () => stepDetailCount(1));

  // Rebuilds the cooking-method picker for the given dish category, reusing
  // the same list/scroll-hint UI for both — only which array feeds it differs.
  function renderCookingMethodOptions(category){
    const methods = category === 'beverage' ? BEVERAGE_COOKING_METHODS : FOOD_COOKING_METHODS;
    detailCookingList.innerHTML = methods.map(option => `
      <button type="button" class="detail-choice detail-cooking-choice" data-kind="cookingMethod" data-value="${option.value}" aria-label="${option.value}">
        <span class="detail-choice-icon">${option.icon}</span>
        <span class="detail-choice-label">${option.value}</span>
      </button>
    `).join('');
    detailCookingList.querySelectorAll('.detail-choice').forEach(btn => {
      btn.addEventListener('click', () => {
        logDiarySheet('diary_option_tapped', { field: 'cookingMethod', before: detailDraft.cookingMethod ?? null, after: btn.dataset.value });
        detailDraft.cookingMethod = btn.dataset.value;
        syncDetailSelectionState();
      });
    });
  }

  function renderDetailSelectorButtons(){
    detailContainerList.innerHTML = containerOptions.map(option => `
      <button type="button" class="detail-choice detail-container-choice" data-kind="containerType" data-value="${option.value}" aria-label="${option.label}">
        <span class="detail-choice-icon">${option.icon}</span>
        <span class="detail-choice-label">${option.label}</span>
      </button>
    `).join('');

    detailSizeList.innerHTML = sizeOptions.map(size => `
      <button type="button" class="detail-choice detail-size-choice" data-kind="size" data-value="${size}" aria-label="尺寸 ${size}">${size}</button>
    `).join('');

    renderCookingMethodOptions('food');

    detailSugarList.innerHTML = sugarOptions.map(option => `
      <button type="button" class="detail-choice detail-sugar-choice" data-kind="sugar" data-value="${option.value}" aria-label="糖 ${option.value}">
        <span class="detail-sugar-cup" aria-hidden="true">
          <span class="detail-sugar-fill" style="height:${option.level}%"></span>
        </span>
        <span class="detail-choice-label">${option.value}</span>
      </button>
    `).join('');

    detailSaltList.innerHTML = saltOptions.map(option => `
      <button type="button" class="detail-choice detail-salt-choice" data-kind="salt" data-value="${option.value}" aria-label="鹽 ${option.value}">
        <span class="detail-choice-icon">${option.icon}</span>
        <span class="detail-choice-label">${option.value}</span>
      </button>
    `).join('');

    detailContainerList.querySelectorAll('.detail-choice').forEach(btn => {
      btn.addEventListener('click', () => {
        detailDraft.containerType = btn.dataset.value;
        syncDetailSelectionState();
      });
    });

    detailSizeList.querySelectorAll('.detail-choice').forEach(btn => {
      btn.addEventListener('click', () => {
        logDiarySheet('diary_option_tapped', { field: 'size', before: detailDraft.size ?? null, after: btn.dataset.value });
        detailDraft.size = btn.dataset.value;
        syncDetailSelectionState();
      });
    });

    detailSugarList.querySelectorAll('.detail-choice').forEach(btn => {
      btn.addEventListener('click', () => {
        logDiarySheet('diary_option_tapped', { field: 'sugar', before: detailDraft.sugar ?? null, after: btn.dataset.value });
        detailDraft.sugar = btn.dataset.value;
        syncDetailSelectionState();
      });
    });

    detailSaltList.querySelectorAll('.detail-choice').forEach(btn => {
      btn.addEventListener('click', () => {
        logDiarySheet('diary_option_tapped', { field: 'salt', before: detailDraft.salt ?? null, after: btn.dataset.value });
        detailDraft.salt = btn.dataset.value;
        syncDetailSelectionState();
      });
    });
  }

  function syncDetailSelectionState(){
    const selected = detailDraft;
    detailContainerList.querySelectorAll('.detail-choice').forEach(btn => {
      btn.classList.toggle('selected', btn.dataset.value === selected.containerType);
    });
    detailSizeList.querySelectorAll('.detail-choice').forEach(btn => {
      btn.classList.toggle('selected', btn.dataset.value === selected.size);
    });
    detailCookingList.querySelectorAll('.detail-choice').forEach(btn => {
      btn.classList.toggle('selected', btn.dataset.value === selected.cookingMethod);
    });
    detailSugarList.querySelectorAll('.detail-choice').forEach(btn => {
      btn.classList.toggle('selected', btn.dataset.value === selected.sugar);
    });
    detailSaltList.querySelectorAll('.detail-choice').forEach(btn => {
      btn.classList.toggle('selected', btn.dataset.value === selected.salt);
    });
  }

  function closeDetailAdjustModal(){
    detailAdjustModal.hidden = true;
    detailAdjustTarget = null;
    detailDraft = {};
  }

  function cancelDetailAdjust(){
    const rec = detailAdjustTarget && diaryDishRecord.get(detailAdjustTarget);
    if (rec) logAfterFinal(rec, 'diary_edit_cancelled', { target: rec.dishes.indexOf(detailAdjustTarget) + 1 || null });
    if (detailAdjustTarget && detailAdjustTarget.confirmState === 'editing'){
      setConfirmState(detailAdjustTarget, detailAdjustTarget.preEditState || 'pending');
    }
    closeDetailAdjustModal();
  }

  function openDetailAdjustModal(det){
    detailAdjustTarget = det;
    det.preEditState = det.confirmState;
    setConfirmState(det, 'editing');
    detailDraft = { ...(det.detail || {}) };
    detailSeasonOtherOpen = false;
    renderDetailSeasonings();
    renderCookingMethodOptions(det.category === 'beverage' ? 'beverage' : 'food');
    syncDetailSelectionState();
    // only the fields that apply to this dish's food type (same rule as Group
    // A's pages; a saved dish without foodType: guessed from its name)
    syncDetailSections(det, null);

    // Only a Diary dish (identified by having a refreshRow hook) gets the
    // merged name field — the recognize screen's own ⚙ button still edits
    // attributes only, with 🎤 staying its separate name-correction entry.
    const isDiaryDish = typeof det.refreshRow === 'function';
    detailNameField.hidden = !isDiaryDish;
    // 數量: Diary dishes that have a count
    detailCountShown = isDiaryDish && !!(det.count || det.countable);
    detailCountDraft = detailCountShown ? (det.count || null) : null;
    if (detailCountRow) detailCountRow.hidden = !detailCountShown;
    if (detailCountShown) renderCountStepper('detailCount', detailCountDraft, det.countUnit);
    if (isDiaryDish){
      detailNameInput.value = stripConfidenceText(det.name || '');
    }

    detailAdjustModal.hidden = false;
  }

  // Shows only the sections that apply. typedName: the name in the sheet's
  // name box — when it differs from the dish's, the food type is guessed
  // from it (what retypeAfterRename will do on 確認).
  function syncDetailSections(det, typedName){
    if (!det) return;
    const category = det.category === 'beverage' ? 'beverage' : 'food';
    const current = stripConfidenceText(det.name || '');
    const renamed = typedName && typedName !== current;
    const foodType = renamed ? FIELD_DEFAULTS.guessFoodType(typedName, category)
      : det.foodType || FIELD_DEFAULTS.guessFoodType(current, category);
    const shown = FIELD_DEFAULTS.applicableFields(foodType, category).concat(renamed ? [] : det.extraFields || []);
    [['cookingMethod', detailCookingList], ['sugar', detailSugarList], ['salt', detailSaltList]].forEach(([k, list]) => {
      const section = list.closest('.detail-section');
      if (section) section.hidden = !shown.includes(k);
    });
    if (detailSeasonSection) detailSeasonSection.hidden = !FIELD_DEFAULTS.seasoningsApply(foodType, category);
    // the 數量 row: hidden while the typed name means a type whose count
    // retypeAfterRename would drop (a count the user set stays)
    if (detailCountRow && detailCountShown){
      const userCount = (det.fieldSource || {}).count === 'user' || det.countEdits > 0 || detailCountDraft !== (det.count || null);
      const typeChanges = renamed && foodType !== (det.foodType || FIELD_DEFAULTS.guessFoodType(current, category));
      detailCountRow.hidden = typeChanges && !userCount && !FIELD_DEFAULTS.alwaysCounted(foodType, category);
    }
  }
  detailNameInput?.addEventListener('input', () => {
    if (detailAdjustTarget && !detailNameField.hidden) syncDetailSections(detailAdjustTarget, detailNameInput.value.trim());
  });

  // 調味 in the Diary sheet (same cards as Group A's page)
  const detailSeasonSection = document.getElementById('detailSeasonSection');
  const detailSeasonList    = document.getElementById('detailSeasonList');
  const detailSeasonOther   = document.getElementById('detailSeasonOther');
  const detailSeasonInput   = document.getElementById('detailSeasonInput');
  let detailSeasonOtherOpen = false;
  const draftSeasonings = () => (Array.isArray(detailDraft.seasonings) ? detailDraft.seasonings : []);
  function renderDetailSeasonings(){
    if (!detailSeasonList) return;
    detailSeasonList.innerHTML = seasoningCardsHtml(draftSeasonings());
    detailSeasonList.querySelectorAll('.detail-choice').forEach(btn => {
      btn.classList.toggle('selected', btn.dataset.kind === 'seasonings' && draftSeasonings().includes(btn.dataset.value));
      btn.classList.toggle('is-open', btn.dataset.kind === 'seasonings-other' && detailSeasonOtherOpen);
    });
    if (detailSeasonOther) detailSeasonOther.hidden = !detailSeasonOtherOpen;
  }
  detailSeasonList?.addEventListener('click', e => {
    const btn = e.target.closest('.detail-choice');
    if (!btn) return;
    if (btn.dataset.kind === 'seasonings-other'){
      detailSeasonOtherOpen = !detailSeasonOtherOpen;
      logDiarySheet('other_input_toggled', { field: 'seasonings', after: detailSeasonOtherOpen ? 'open' : 'closed' });
      renderDetailSeasonings();
      if (detailSeasonOtherOpen) detailSeasonInput?.focus();
      return;
    }
    logDiarySheet('diary_option_tapped', { field: 'seasonings', before: draftSeasonings().slice(), after: btn.dataset.value });
    detailDraft.seasonings = toggledSeasoningsFor(detailAdjustTarget && detailAdjustTarget.fieldSource, draftSeasonings(), btn.dataset.value);
    renderDetailSeasonings();
  });
  function addDetailSeasoningText(){
    const text = detailSeasonInput ? detailSeasonInput.value.trim() : '';
    if (!text) return;
    detailSeasonInput.value = '';
    detailSeasonOtherOpen = false;
    logDiarySheet('diary_option_tapped', { field: 'seasonings', before: draftSeasonings().slice(), after: text, source: 'typed', detail: { other: true } });
    if (!draftSeasonings().includes(text)) detailDraft.seasonings = toggledSeasonings(draftSeasonings(), text);
    renderDetailSeasonings();
  }
  document.getElementById('detailSeasonAdd')?.addEventListener('click', addDetailSeasoningText);
  detailSeasonInput?.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing){ e.preventDefault(); addDetailSeasoningText(); }
  });

  function confirmDetailAdjust(){
    if (!detailAdjustTarget) return;
    const prevDetail = detailAdjustTarget.detail || {};
    // (11/13) a Diary edit after the save: one event per changed field /
    // name / count, into that saved meal (afterFinal) — compared below
    const diaryRec = diaryDishRecord.get(detailAdjustTarget);
    const diaryBefore = diaryRec ? { name: stripConfidenceText(detailAdjustTarget.name || ''), detail: JSON.parse(JSON.stringify(prevDetail)), count: detailAdjustTarget.count ?? null } : null;
    Object.keys(detailDraft).forEach(k => {
      if (k === 'seasonings'){
        const before = Array.isArray(prevDetail.seasonings) ? prevDetail.seasonings : [];
        if (Array.isArray(detailDraft.seasonings) && !sameList(before, detailDraft.seasonings)) setFieldSource(detailAdjustTarget, k, 'user');
        return;
      }
      if (detailDraft[k] && detailDraft[k] !== prevDetail[k]) setFieldSource(detailAdjustTarget, k, 'user');
    });
    detailAdjustTarget.detail = { ...detailDraft };
    // (11/13) what the USER set in the sheet, before a rename re-applies presets
    const diaryUserDetail = diaryRec ? JSON.parse(JSON.stringify(detailAdjustTarget.detail)) : null;
    // (11/17) a size picked in the sheet for a dish with typed grams: the size is
    // used again (logged below as a system change, reason 'size-picked')
    let gramsClearedFrom = null;
    if (Number.isInteger(detailAdjustTarget.detail.portionGrams) && detailAdjustTarget.detail.size !== prevDetail.size){
      gramsClearedFrom = detailAdjustTarget.detail.portionGrams;
      delete detailAdjustTarget.detail.portionGrams;
      if (detailAdjustTarget.fieldSource) delete detailAdjustTarget.fieldSource.portionGrams;
    }
    if (detailCountDraft && detailCountDraft !== detailAdjustTarget.count){
      detailAdjustTarget.count = detailCountDraft;
      detailAdjustTarget.countEdits = (detailAdjustTarget.countEdits || 0) + 1;
      setFieldSource(detailAdjustTarget, 'count', 'user'); // (before the rename below, which keeps user counts)
    }
    if (!detailNameField.hidden){
      const newName = detailNameInput.value.trim().slice(0, DISH_NAME_MAX);
      const oldName = stripConfidenceText(detailAdjustTarget.name || '');
      const renamed = !!newName && newName !== oldName;
      if (renamed) detailAdjustTarget.name = newName; // (audit 11/17) unchanged: keep 「白飯(92%)」
      // same rule as Group A Page 4: a new name may be another food type —
      // its fields (and a count the user didn't set) follow. A Diary dish
      // belongs to no running meal: no event, no Page-4 page state.
      if (renamed) retypeAfterRename(detailAdjustTarget, { oldName, diary: true });
    }
    if (detailAdjustTarget.labelEl) {
      renderDetLabel(detailAdjustTarget.labelEl, detailAdjustTarget);
    }
    if (typeof detailAdjustTarget.refreshRow === 'function') {
      detailAdjustTarget.refreshRow();
    }
    if (diaryRec && diaryBefore){
      const no = diaryRec.dishes.indexOf(detailAdjustTarget) + 1 || null;
      const after = detailAdjustTarget.detail || {};
      const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
      let changes = 0;
      // the user's changes (sheet) …
      REPORT_FIELDS.concat('seasonings', 'portionGrams').forEach(k => {
        if (same(diaryBefore.detail[k], diaryUserDetail[k])) return;
        changes += 1;
        logAfterFinal(diaryRec, 'diary_field_changed', { target: no, field: k, before: diaryBefore.detail[k] ?? null, after: diaryUserDetail[k] ?? null });
      });
      if (detailCountDraft && detailCountDraft !== diaryBefore.count){
        changes += 1;
        logAfterFinal(diaryRec, 'diary_count_changed', { target: no, field: 'count', before: diaryBefore.count, after: detailCountDraft });
      }
      // … and what the system did after a rename to another food type
      // (presets put in / fields that no longer apply / a preset count)
      REPORT_FIELDS.concat('seasonings').forEach(k => {
        if (same(diaryUserDetail[k], after[k])) return;
        logAfterFinal(diaryRec, 'diary_field_changed', { actor: 'system', target: no, field: k, before: diaryUserDetail[k] ?? null, after: after[k] ?? null, detail: { reason: 'rename', source: (detailAdjustTarget.fieldSource || {})[k] || null } });
      });
      const countAfterUser = detailCountDraft || diaryBefore.count;
      if ((detailAdjustTarget.count ?? null) !== (countAfterUser ?? null)){
        logAfterFinal(diaryRec, 'diary_count_changed', { actor: 'system', target: no, field: 'count', before: countAfterUser ?? null, after: detailAdjustTarget.count ?? null, detail: { reason: 'rename' } });
      }
      if (gramsClearedFrom != null){
        logAfterFinal(diaryRec, 'diary_field_changed', { actor: 'system', target: no, field: 'portionGrams', before: gramsClearedFrom, after: null, detail: { reason: 'size-picked' } });
      }
      const newName = stripConfidenceText(detailAdjustTarget.name || '');
      if (newName !== diaryBefore.name){
        changes += 1;
        logAfterFinal(diaryRec, 'diary_dish_renamed', { target: no, before: diaryBefore.name, after: newName, detail: { inputType: 'typed' } });
      }
      logAfterFinal(diaryRec, 'diary_edit_saved', { target: no, detail: { changes } });
    }
    setConfirmState(detailAdjustTarget, 'confirmed');
    closeDetailAdjustModal();
    showToast('細部調整已更新');
  }

  renderDetailSelectorButtons();
  detailAdjustClose.addEventListener('click', cancelDetailAdjust);
  detailAdjustCancelBtn.addEventListener('click', cancelDetailAdjust);
  detailAdjustConfirmBtn.addEventListener('click', confirmDetailAdjust);

  /* ---------- Page 4, Group A: fill in each dish ----------
     Same photo, markers, labels and zoom as Page 3: the #recognizeStage
     node is moved into #reportPhotoSlot, so photoRect() /
     layoutRecognizeOverlay() / zoom / resolveLabelOverlaps() all keep
     working unchanged (the report screen also carries .recognize-preview).
     Tap a marker -> that one dish shows below; its five fields use the same
     option lists as the detail-adjust modal. */
  const reportPhotoSlot     = document.getElementById('reportPhotoSlot');
  const reportCountTag      = document.getElementById('reportCountTag');
  const reportCameraBtn     = document.getElementById('reportCameraBtn');
  const reportAddHint       = document.getElementById('reportAddHint');
  const reportEmptyHint     = document.getElementById('reportEmptyHint');
  const reportDish          = document.getElementById('reportDish');
  const reportDishThumb     = document.getElementById('reportDishThumb');
  const reportDishNum       = document.getElementById('reportDishNum');
  const reportDishName      = document.getElementById('reportDishName');
  const reportDishConf      = document.getElementById('reportDishConf');
  const reportDishKcal      = document.getElementById('reportDishKcal');
  const reportKcalExplain   = document.getElementById('reportKcalExplain');
  const reportTotal         = document.getElementById('reportTotal');
  const reportTotalNum      = document.getElementById('reportTotalNum');
  const reportTotalNote     = document.getElementById('reportTotalNote');
  const reportRenameBtn     = document.getElementById('reportRenameBtn');
  const reportDeleteBtn     = document.getElementById('reportDeleteBtn');
  const reportDeleteConfirm = document.getElementById('reportDeleteConfirm');
  const reportDeleteCancel  = document.getElementById('reportDeleteCancel');
  const reportDeleteYes     = document.getElementById('reportDeleteYes');
  const reportDoneBtn       = document.getElementById('reportDoneBtn');
  const reportProgress      = document.getElementById('reportProgress');
  const reportPanel         = document.getElementById('reportPanel');
  const reportNextDishBtn   = document.getElementById('reportNextDishBtn');
  const reportScreenEl      = document.querySelector('.screen[data-screen="report"]');
  // one field per page (10/22)
  const reportStepTitle   = document.getElementById('reportStepTitle');
  const reportStepCards   = document.getElementById('reportStepCards');
  const reportStepCurrent = document.getElementById('reportStepCurrent');
  const reportOtherBtn    = document.getElementById('reportOtherBtn');
  const reportRevealBtn   = document.getElementById('reportRevealBtn');
  const reportSeasonOther = document.getElementById('reportSeasonOther');
  // (11/17) 份量 page: grams typed by the user
  const reportGramsBtn = document.getElementById('reportGramsBtn');
  const reportGramsRow = document.getElementById('reportGramsRow');
  const reportGramsInput = document.getElementById('reportGramsInput');
  const reportGramsOk = document.getElementById('reportGramsOk');
  const reportGramsMsg = document.getElementById('reportGramsMsg');
  const reportSeasonInput = document.getElementById('reportSeasonInput');
  const reportSeasonAdd   = document.getElementById('reportSeasonAdd');
  const reportStepBack    = document.getElementById('reportStepBack');
  const reportStepNext    = document.getElementById('reportStepNext');
  const photoPeekHint     = document.getElementById('photoPeekHint');
  // the five fields (a dish is "filled" when every one that APPLIES has a value)
  const REPORT_FIELDS = ['containerType', 'size', 'cookingMethod', 'sugar', 'salt'];
  // the fields a dish can still have (containerType was removed 10/22 — it
  // stays in REPORT_FIELDS only so a record keeps all five keys)
  const ACTIVE_FIELDS = ['size', 'cookingMethod', 'sugar', 'salt'];
  // page order; fields that don't apply are skipped
  // (11/01) 調味 seasonings: its own page after 烹調方式 — a list, preset 沒有特別調味 (11/07)
  const STEP_ORDER = ['size', 'count', 'cookingMethod', 'seasonings', 'sugar', 'salt'];
  const STEP_LABEL = { size: '份量', count: '數量', containerType: '容器', cookingMethod: '烹調方式', seasonings: '調味', sugar: '糖', salt: '鹽' };
  // seasonings apply to every food type but fruit and beverage (field-defaults.js)
  function hasSeasonings(det){
    return FIELD_DEFAULTS.seasoningsApply(det.foodType, det.category);
  }
  const seasoningsOf = det => (Array.isArray((det.detail || {}).seasonings) ? det.detail.seasonings : []);

  /* Which fields a dish has: its food type's (field-defaults.js APPLICABLE),
     plus any the user called back with 「還要補充其他欄位」 (det.extraFields). */
  function dishFields(det){
    const own = FIELD_DEFAULTS.applicableFields(det.foodType, det.category);
    return ACTIVE_FIELDS.filter(f => own.includes(f) || (det.extraFields || []).includes(f));
  }
  function hasCountStep(det){
    return FIELD_DEFAULTS.alwaysCounted(det.foodType, det.category) || !!det.count || !!det.countable;
  }
  function hiddenFields(det){
    const shown = dishFields(det);
    return ACTIVE_FIELDS.filter(f => !shown.includes(f));
  }
  /* (12/11 方案①) Group A: a food added at the scenario questions (薑絲, 滷蛋)
     asks only 份量 (size or grams) — plus 數量 only when its count is still
     unknown (a count is never guessed). 烹調 / 調味 / 糖 / 鹽 keep the presets
     (fieldSource 'default', shown as 預設). Tapped on question 2 it gets every
     page like any dish (det.allSteps). Photo dishes and B/C: unchanged. */
  function quickExtra(det){
    return !chatMode && !!det && det.onPhoto === false && det.source === 'scenario' && !det.allSteps;
  }
  function reportSteps(det){
    const fields = dishFields(det);
    if (quickExtra(det)){
      // 只問份量；數量只在還沒經使用者確認時問（一旦出現就保留，可以調到 2 以上）；
      // 沒有預設值的欄位（或「還要補充其他欄位」打開的欄位）也要問，否則填不完。
      const v = det.detail || {};
      const extra = det.extraFields || [];
      if (hasCountStep(det) && (!Number.isInteger(det.count) || (det.fieldSource || {}).count !== 'user')) det.askCount = true;
      return STEP_ORDER.filter(f => (
        f === 'size' ? fields.includes('size')
        : f === 'count' ? hasCountStep(det) && !!det.askCount
        : f === 'seasonings' ? false
        : fields.includes(f) && (extra.includes(f) || v[f] == null)
      ));
    }
    return STEP_ORDER.filter(f => (f === 'count' ? hasCountStep(det) : f === 'seasonings' ? hasSeasonings(det) : fields.includes(f)));
  }

  const reportScenario         = document.getElementById('reportScenario');
  const reportScenarioNoEl     = document.getElementById('reportScenarioNo');
  const reportScenarioQ        = document.getElementById('reportScenarioQ');
  const reportScenarioAdded    = document.getElementById('reportScenarioAdded');
  const reportScenarioInputRow = document.getElementById('reportScenarioInputRow');
  const reportScenarioInput    = document.getElementById('reportScenarioInput');
  const reportScenarioYes      = document.getElementById('reportScenarioYes');
  const reportScenarioNone     = document.getElementById('reportScenarioNo2');
  // (11/01) Group A scenario questions — see showReportScenario()
  const reportExtraChips = document.getElementById('reportExtraChips');
  let reportScenarioOn = false;
  const REPORT_EMPTY_HINT = document.getElementById('reportEmptyHint').textContent;
  let reportExtraDets = []; // foods added through questions 1–2 (no box on the photo)
  let reportActive = false;      // Page 4 is showing (and owns the photo stage)
  let chatMode = false;          // ...as Group B's chat page (see "Group B chat" below)
  let reportSelectedId = null;   // det.id shown in the panel, or null
  let reportAddingDish = false;  // waiting for a tap on the photo
  let reportRenaming = false;    // a rename sheet is open / loading

  function isDishComplete(det){
    const d = det.detail || {};
    // a countable dish (AI counted it, or its matched item is per 隻/顆/個 …)
    // also needs its 數量 — never silently 1
    // only the fields that apply; a dish with a 數量 step needs its count
    return dishFields(det).every(k => !!d[k]) && (!hasCountStep(det) || Number.isInteger(det.count));
  }
  /* Group A (10/22): a dish counts as done only once the USER walked through
     its pages and tapped 「完成這道菜」 (det.userReviewed) — presets alone fill
     every field but are not a confirmation. Markers, 已填 n / N, 下一道 and
     完成 use this; calories still start from the presets (isDishComplete).
     A later edit keeps userReviewed true. */
  function isDishReviewed(det){
    return !!det.userReviewed && isDishComplete(det);
  }

  /* Preset values by food type (backend/field-defaults.js, 【待老師確認】).
     det.fieldSource[field]: 'default' (preset, untouched) / 'user' (Group A
     tap or voice, Diary edit) / 'ai' (Groups B/C, from what the user said). */
  function applyFieldDefaults(det, no, reason){
    const values = FIELD_DEFAULTS.defaultsFor(splitNameConfidence(det.name || '').name, det.foodType, det.category);
    det.detail = { ...values, ...(det.detail || {}) };
    det.fieldSource = det.fieldSource || {};
    Object.keys(values).forEach(k => { if (!det.fieldSource[k]) det.fieldSource[k] = 'default'; });
    // a field that doesn't apply to this food type: no value, source 'na'
    const applicable = FIELD_DEFAULTS.applicableFields(det.foodType, det.category);
    REPORT_FIELDS.forEach(k => { if (!applicable.includes(k) && !det.detail[k]) det.fieldSource[k] = 'na'; });
    // fruit always has a 數量 (Group A starts it at DEFAULT_COUNT on Page 4)
    if (FIELD_DEFAULTS.alwaysCounted(det.foodType, det.category)){
      det.countable = true;
      det.countUnit = det.countUnit || '個';
    }
    if (Number.isInteger(det.count) && !det.fieldSource.count) det.fieldSource.count = 'default'; // the photo's count
    applySeasoningsDefault(det);
    logEvent('default_applied', { actor: 'system', target: no, detail: { foodType: det.foodType, fields: appliedPresets(det, values), notApplicable: REPORT_FIELDS.filter(k => !applicable.includes(k)), reason,
      ...(Number.isInteger(det.count) && det.fieldSource.count === 'default' ? { photoCount: det.count } : {}) } });
  }
  // (11/13) every preset that was put in: the five-field values plus 調味
  // (沒有特別調味) and a preset count, when their source is still 'default'
  function appliedPresets(det, values){
    const out = { ...(values || {}) };
    const src = det.fieldSource || {};
    if (src.seasonings === 'default' && Array.isArray((det.detail || {}).seasonings)) out.seasonings = det.detail.seasonings.slice();
    return out; // (a preset count gets its own default_applied, reason 'default-count')
  }
  // 調味: preset 沒有特別調味 (teacher 11/07) with source 'default' where it
  // applies, null / 'na' where it doesn't (fruit, beverage)
  function applySeasoningsDefault(det){
    det.fieldSource = det.fieldSource || {};
    if (hasSeasonings(det)){
      if (!Array.isArray(det.detail.seasonings)){
        det.detail.seasonings = FIELD_DEFAULTS.SEASONING_DEFAULT.slice();
        det.fieldSource.seasonings = 'default';
      } else if (!det.fieldSource.seasonings) det.fieldSource.seasonings = 'default';
    } else {
      det.detail.seasonings = null;
      det.fieldSource.seasonings = 'na';
    }
  }
  function setFieldSource(det, field, source){
    det.fieldSource = det.fieldSource || {};
    det.fieldSource[field] = source;
  }

  // THE hook for the upcoming calorie feature. Fired on document whenever a
  // dish has all five fields filled: reason 'completed' the moment it first
  // becomes complete, 'changed' on any later edit (a field or its name) to
  // a dish that is still complete. Listen with
  //   document.addEventListener('pictameal:dish-detail-complete', e => ...)
  // Group A, a food added through the scenario questions (not on the photo):
  // while a field it needs is empty its calories show 「資料不足，未估算」
  // (it can be saved that way — 完成 doesn't wait for it). Photo dishes are
  // never saved incomplete in Group A, so they keep showing nothing meanwhile.
  function markExtraIncomplete(det){
    if (chatMode || !det || det.onPhoto !== false || isDishComplete(det) || !window.PictaCalorie) return;
    // only the 數量 is missing: keep the calculation's own 「待補數量」
    const d = det.detail || {};
    if (dishFields(det).every(k => !!d[k])) return;
    window.PictaCalorie.markIncomplete(det.id);
  }
  // Saved calorie result; a dish never calculated because a field it needs
  // is still empty is saved as { status: 'incomplete' } (資料不足，未估算),
  // so the gap is visible in the Diary, the admin page and the CSV
  // (11/07, teacher: 「這不是 3 道菜」) a food added at scenario question 2
  // (「還有其他需要補充的食材嗎？」) is an ingredient of the meal, not a dish:
  // 「N 道菜＋M 項補充食材」. Question 1's foods stay dishes. Data unchanged
  // (dishSource 'scenario' + scenarioNo 2); calories still add up.
  function isIngredientDish(d){
    return !!d && d.source === 'scenario' && d.scenarioNo === 2;
  }
  function dishCountText(list){
    const all = (list || []).filter(Boolean);
    const ingredients = all.filter(isIngredientDish).length;
    const dishes = all.length - ingredients;
    return ingredients ? `${dishes} 道菜＋${ingredients} 項補充食材` : `${dishes} 道菜`;
  }
  // Saved dishes without a number: missing = a value was missing (資料不足 /
  // 待補數量 / 待補份量), failed = no match / anomaly / error
  // (a function declaration, no outer const: the Diary calls it while
  // restoring at page load, before this part of the file has run)
  function savedKcalGaps(dishes){
    const KCAL_MISSING = ['incomplete', 'needs-count', 'needs-portion'];
    const out = { missing: 0, failed: 0 };
    (dishes || []).forEach(d => {
      const st = d && d.nutrition && d.nutrition.status;
      if (!st || st === 'ok') return;
      if (KCAL_MISSING.includes(st)) out.missing += 1; else out.failed += 1;
    });
    return out;
  }
  // A saved (Diary) dish still missing a field it needs
  function savedDishMissingField(dish){
    const d = dish.detail || {};
    const type = dish.foodType || FIELD_DEFAULTS.guessFoodType(dish.name || '');
    return FIELD_DEFAULTS.applicableFields(type, dish.category).some(k => !d[k]);
  }
  function savedNutrition(d){
    if (!window.PictaCalorie) return null;
    const snap = window.PictaCalorie.snapshot(d.id);
    if (snap) return snap;
    return !chatMode && !d.loading && !isDishComplete(d) ? { status: 'incomplete' } : null;
  }

  function notifyDishDetailComplete(det, reason){
    document.dispatchEvent(new CustomEvent('pictameal:dish-detail-complete', {
      detail: {
        dishId: det.id,
        name: splitNameConfidence(det.name || '').name,
        confidence: det.confidence ?? null,
        category: det.category === 'beverage' ? 'beverage' : 'food',
        detail: { ...det.detail },
        // Group B: the photo's count is not what was eaten — only a count the
        // user confirmed is calculated (otherwise 待補數量)
        count: Number.isInteger(det.count) && (!chatMode || det.countConfirmed) ? det.count : null,
        countUnit: det.countUnit || null,
        foodType: det.foodType || null,
        composite: det.composite || null, // (12/11) a ratio the user gave
        group: STUDY_GROUP,
        reason
      }
    }));
  }

  function selectedReportDet(){
    return currentDetections.find(d => d.id === reportSelectedId)
      || extraDets().find(d => d.id === reportSelectedId) || null;
  }
  // (12/11) foods added off the photo: A's list, or (B/C) the chat's
  function extraDets(){ return chatMode ? chatExtraDets : reportExtraDets; }

  // White hollow = not filled, green ring = selected, solid green = filled.
  function refreshMarkerStates(){
    currentDetections.forEach((d, i) => {
      const m = d.markerEl;
      if (!m) return;
      // Group B: "done" = described in the chat
      // Group A: "done" = the user confirmed it (完成這道菜)
      const done = reportActive && (chatMode ? !!d.chatDescribed : isDishReviewed(d));
      m.classList.toggle('marker-empty', reportActive && !done);
      m.classList.toggle('marker-done', done);
      m.classList.toggle('marker-active', reportActive && (reportScenarioOn ? d === scenarioUnderDet : d.id === reportSelectedId));
      if (reportActive){
        m.setAttribute('role', 'button');
        m.setAttribute('tabindex', '0');
        m.removeAttribute('aria-hidden');
        m.setAttribute('aria-label', `第 ${i + 1} 道菜${done ? (chatMode ? '(已填完)' : '(已確認)') : ''}`);
      } else {
        m.removeAttribute('role');
        m.removeAttribute('tabindex');
        m.removeAttribute('aria-label');
        m.setAttribute('aria-hidden', 'true');
      }
    });
  }

  function renumberMarkers(){
    currentDetections.forEach((d, i) => {
      if (d.markerEl) d.markerEl.textContent = String(i + 1);
    });
    refreshMarkerStates();
  }

  // Footer: "已填 N / 總數 道" while anything is unfilled — plus "下一道 ›"
  // once the selected dish is itself filled — and only "完成" when every
  // dish is filled. Called on every select / field / rename / add / delete.
  // (12/11) Group A: the foods added at scenario question 1 are dishes like
  // the photo's — walked through (份量, 烹調 …) and needed for 完成; question
  // 2's (ingredients, asked after 完成) are not
  function requiredReportDets(){
    return currentDetections.concat(reportExtraDets.filter(d => d.scenarioNo === 1));
  }
  function updateReportDone(){
    const all = requiredReportDets();
    const filled = all.filter(d => !d.loading && isDishReviewed(d)).length;
    // (an empty photo is fine once foods were added through the questions)
    const allDone = (all.length > 0 || reportExtraDets.length > 0) && filled === all.length;
    const sel = selectedReportDet();
    // (11/07) all filled and foods were added through the questions: the
    // meal's 「共 N 道菜＋M 項補充食材」 (question 2 adds ingredients, not dishes)
    if (allDone){
      reportProgress.textContent = reportExtraDets.length ? `共 ${dishCountText(currentDetections.concat(reportExtraDets))}` : '';
      reportProgress.hidden = !reportExtraDets.length;
    } else {
      reportProgress.textContent = `已填 ${filled} / ${all.length} 道`;
      reportProgress.hidden = false;
    }
    // while picking a dish (none open): 「下一道 ›」 opens the next unfilled one
    reportNextDishBtn.hidden = allDone || !!sel || !nextUnfilledReportDet();
    reportDoneBtn.hidden = !allDone;
    reportDoneBtn.disabled = isSavingMeal || !allDone;
    renderReportTotal();
    // the footer's height may have changed: the photo fills what's left
    if (reportActive && !chatMode) sizeReportPhotoSlot();
  }

  /* ---------- 數量 (countable dishes) ---------- */
  // Shared by Page 4 (Group A) and the Diary edit sheet: "−  N 隻  +",
  // 1..COUNT_MAX, buttons only.
  function renderCountStepper(prefix, count, unit){
    const value = document.getElementById(`${prefix}Value`);
    const minus = document.getElementById(`${prefix}Minus`);
    const plus = document.getElementById(`${prefix}Plus`);
    if (value) value.textContent = `${count || '?'} ${unit || '個'}`;
    if (minus) minus.disabled = !count || count <= 1;
    if (plus) plus.disabled = !!count && count >= COUNT_MAX;
  }
  // 1 + 1 = 2, ? + 1 = 1 (a missing count starts at 1), ? − 1 = ?
  const stepCount = (count, delta) => (count ? Math.max(1, Math.min(COUNT_MAX, count + delta)) : (delta > 0 ? 1 : null));
  const reportCountRow = document.getElementById('reportCountRow');
  // (the 數量 page is shown by renderReportStep; this only refreshes the numbers)
  function renderReportCount(det){
    if (det && !det.loading) renderCountStepper('reportCount', det.count, det.countUnit);
  }
  function changeReportCount(delta){
    const det = selectedReportDet();
    if (!det || !hasCountStep(det) || det.loading) return;
    setReportCount(stepCount(det.count, delta));
  }
  // source 'voice' when said on the 數量 page
  function setReportCount(next, source){
    const det = selectedReportDet();
    if (!det || !hasCountStep(det) || det.loading) return;
    next = Number.isInteger(next) ? Math.max(1, Math.min(COUNT_MAX, next)) : null;
    if (!next || next === (det.count || null)) return;
    const wasComplete = isDishComplete(det);
    logEvent('count_changed', { actor: 'user', target: dishNoOf(det), field: 'count', before: det.count || null, after: next, attemptId: nextAttemptId(), source: source || null });
    det.count = next;
    det.countEdits = (det.countEdits || 0) + 1;
    setFieldSource(det, 'count', 'user');
    renderReportCount(det);
    if (reportActive && !chatMode && selectedReportDet() === det) renderReportStep(det);
    if (det.labelEl) renderDetLabel(det.labelEl, det);
    resolveLabelOverlaps();
    refreshMarkerStates();
    updateReportDone();
    // only a filled dish is (re)calculated
    if (isDishComplete(det)) notifyDishDetailComplete(det, wasComplete ? 'changed' : 'completed');
    else markExtraIncomplete(det);
  }
  document.getElementById('reportCountMinus')?.addEventListener('click', () => changeReportCount(-1));
  document.getElementById('reportCountPlus')?.addEventListener('click', () => changeReportCount(1));

  /* ---------- calories (shared component: calorie.js) ---------- */
  const Calorie = window.PictaCalorie;
  Calorie.init({ backendUrl: BACKEND_URL });
  let reportKcalOpen = false; // the explanation under the dish name is expanded

  // Whole-meal estimate beside the progress / 完成 button.
  function renderReportTotal(){
    // (11/01: foods added through the scenario questions count too)
    // (an added food that is still missing a field counts as 未估算)
    const ids = currentDetections.concat(reportExtraDets).filter(d => !d.loading && (isDishComplete(d) || d.onPhoto === false)).map(d => d.id);
    const sum = Calorie.summary(ids);
    // 未估算 = a value is missing (資料不足 / 待補數量 / 待補份量); 無法估算 = none / anomaly / error
    const missing = sum.incomplete + sum.needsCount + sum.needsPortion;
    // the total box only when there is (or soon will be) a number — never 「0 kcal 估算值」
    reportTotal.hidden = !(sum.estimated || sum.pending);
    reportTotalNum.textContent = sum.estimated ? String(sum.kcal) : '…';
    const notes = [];
    if (sum.unavailable) notes.push(`另有 ${sum.unavailable} 道無法估算`);
    if (missing) notes.push(`有 ${missing} 道未估算`);
    reportTotalNote.hidden = !notes.length;
    reportTotalNote.textContent = notes.join('・');
  }

  // Calories beside the selected dish's name, and its expandable explanation.
  function renderReportKcal(){
    const det = selectedReportDet();
    const st = det ? Calorie.getState(det.id) : null;
    const expandable = !!st && st.status !== 'loading';
    if (!expandable) reportKcalOpen = false;
    reportDishKcal.hidden = !st;
    Calorie.renderBadge(reportDishKcal, st);
    reportDishKcal.disabled = !expandable;
    reportDishKcal.setAttribute('aria-expanded', String(reportKcalOpen));
    reportKcalExplain.hidden = !reportKcalOpen;
    if (reportKcalOpen) Calorie.renderExplain(reportKcalExplain, st);
    // (10/23) the formula takes room on the page: re-fit the photo strip so
    // no option card hides behind the buttons
    if (reportActive && !chatMode && reportSelectedId) sizeReportPhotoSlot();
  }
  reportDishKcal.addEventListener('click', () => {
    reportKcalOpen = !reportKcalOpen;
    logUserAction('kcal_toggled', { target: dishNoOf(selectedReportDet()), after: reportKcalOpen ? 'open' : 'closed' });
    renderReportKcal();
  });

  // Any dish's calculation started / finished / was dropped.
  document.addEventListener('pictameal:calorie-update', e => {
    const det = (chatMode ? chatAllDets() : currentDetections.concat(reportExtraDets)).find(d => d.id === e.detail.dishId);
    // the matched item is counted per 隻/顆/個 …: the dish needs a 數量
    const st = Calorie.getState(e.detail.dishId);
    const r = st && st.result;
    if (det && r && (st.status === 'needs-count' || r.countable) && !det.countable){
      det.countable = true;
      det.countUnit = det.countUnit || r.countUnit || r.itemUnit || null;
      if (reportActive && !chatMode){
        refreshMarkerStates();
        updateReportDone();
        // the 數量 page just appeared: redraw the current page (its number changes)
        if (det.id === reportSelectedId) renderReportStep(det);
      }
    }
    if (det && det.labelEl) renderDetLabel(det.labelEl, det);
    if (!reportActive) return;
    if (!chatMode) renderReportExtraChips(); // (an added food may have become filled)
    resolveLabelOverlaps(); // label width changed
    if (chatMode){
      renderChatKcalRows(e.detail.dishId);
      renderChatTotal();
      return;
    }
    renderReportKcal();
    renderReportTotal();
  });

  // Next unfilled dish after the selected one, in marker-number order,
  // wrapping to the start; null if none is left.
  // (with no dish open: after the one edited last — 1 → 2 → 3, then wrap)
  let lastReportDishId = null;
  function nextUnfilledReportDet(){
    const all = requiredReportDets();
    const from = selectedReportDet() || all.find(d => d.id === lastReportDishId) || null;
    const start = all.indexOf(from); // -1: nothing edited yet -> from dish 1
    for (let k = 1; k <= all.length; k++){
      const d = all[(start + k + all.length) % all.length];
      if (!d.loading && !isDishReviewed(d)) return d;
    }
    return null;
  }

  // Option buttons — same markup/classes as the detail-adjust modal.
  function choiceHtml(kind, value, inner, aria){
    return `<button type="button" class="detail-choice detail-${kind === 'containerType' ? 'container' : kind === 'cookingMethod' ? 'cooking' : kind}-choice" data-kind="${kind}" data-value="${value}" aria-label="${aria}">${inner}</button>`;
  }
  // One option button per value, for each field
  function optionButton(kind, value, category){
    if (kind === 'containerType'){
      const o = containerOptions.find(x => x.value === value);
      return o ? choiceHtml(kind, o.value, `<span class="detail-choice-icon">${o.icon}</span><span class="detail-choice-label">${o.label}</span>`, o.label) : '';
    }
    if (kind === 'size') return choiceHtml(kind, value, value, `尺寸 ${value}`);
    if (kind === 'cookingMethod'){
      const o = (category === 'beverage' ? BEVERAGE_COOKING_METHODS : FOOD_COOKING_METHODS).find(x => x.value === value);
      return o ? choiceHtml(kind, o.value, `<span class="detail-choice-icon">${o.icon}</span><span class="detail-choice-label">${o.value}</span>`, o.value) : '';
    }
    if (kind === 'sugar'){
      const o = sugarOptions.find(x => x.value === value);
      // 「微糖(四分之一)」: the part in brackets on a second, smaller line
      const [main, sub] = o.value.split(/(?=\()/);
      return o ? choiceHtml(kind, o.value, `<span class="detail-sugar-cup" aria-hidden="true"><span class="detail-sugar-fill" style="height:${o.level}%"></span></span><span class="detail-choice-label">${main}${sub ? `<span class="detail-choice-sub">${sub}</span>` : ''}</span>`, `糖 ${o.value}`) : '';
    }
    const o = saltOptions.find(x => x.value === value);
    return o ? choiceHtml(kind, o.value, `<span class="detail-choice-icon">${o.icon}</span><span class="detail-choice-label">${o.value}</span>`, `鹽 ${o.value}`) : '';
  }
  function allValues(kind, category){
    if (kind === 'containerType') return containerOptions.map(o => o.value);
    if (kind === 'size') return sizeOptions.slice();
    if (kind === 'cookingMethod') return (category === 'beverage' ? BEVERAGE_COOKING_METHODS : FOOD_COOKING_METHODS).map(o => o.value);
    return (kind === 'sugar' ? sugarOptions : saltOptions).map(o => o.value);
  }
  /* One field per page. Cards come in groups of 3–4 (field-defaults.js
     cardGroups: the group holding the preset first); 「其他 ↻」 shows the next
     group and wraps around. det.step = the current page's FIELD NAME (not an
     index), so a 數量 page appearing / disappearing never shifts the user
     onto another question; det.cardGroup[field]. */
  function currentStepField(det){
    const steps = reportSteps(det);
    if (!steps.includes(det.step)){
      // the page left the list (e.g. a rename): the next one in STEP_ORDER that's still there
      const after = STEP_ORDER.slice(STEP_ORDER.indexOf(det.step) + 1).find(f => steps.includes(f));
      det.step = STEP_ORDER.includes(det.step) ? (after || steps[steps.length - 1]) : steps[0];
    }
    return det.step;
  }
  function stepGroups(det, field){
    const category = det.category === 'beverage' ? 'beverage' : 'food';
    det.groupOrder = det.groupOrder || {};
    // fixed per dish+field once shown, so 「其他 ↻」 walks a stable list
    if (!det.groupOrder[field]) det.groupOrder[field] = FIELD_DEFAULTS.cardGroups(field, det.foodType, category, (det.detail || {})[field]);
    return det.groupOrder[field];
  }
  const fieldValueLabel = (field, v) => (field === 'containerType' ? FIELD_DEFAULTS.CONTAINER_LABELS[v] || v : v);
  function renderReportStep(det){
    const steps = reportSteps(det);
    const field = currentStepField(det);
    const category = det.category === 'beverage' ? 'beverage' : 'food';
    const idx = steps.indexOf(field);
    // (11/07) 「份量（1/5）」 — the scenario questions keep 「第 1 / 3 題」
    reportStepTitle.textContent = `${STEP_LABEL[field]}（${idx + 1}/${steps.length}）`;
    const isCount = field === 'count';
    if (reportCountRow) reportCountRow.hidden = !isCount;
    if (isCount) renderCountStepper('reportCount', det.count, det.countUnit);
    reportStepCards.hidden = isCount;
    let groups = [];
    const isSeason = field === 'seasonings';
    if (reportSeasonOther) reportSeasonOther.hidden = !(isSeason && det.seasonOtherOpen);
    if (isSeason){
      // 調味 (11/01): several can be picked; nothing is preselected
      reportStepCards.innerHTML = seasoningCardsHtml(seasoningsOf(det));
      reportStepCurrent.hidden = true;
    } else if (!isCount){
      groups = stepGroups(det, field);
      det.cardGroup = det.cardGroup || {};
      const g = (det.cardGroup[field] || 0) % groups.length;
      reportStepCards.innerHTML = groups[g].map(v => optionButton(field, v, category)).join('');
      const current = (det.detail || {})[field];
      // only a split field (more than one group) needs 「目前:…」
      reportStepCurrent.hidden = groups.length < 2 || !current || groups[g].includes(current);
      reportStepCurrent.textContent = current ? `目前:${fieldValueLabel(field, current)}` : '';
    } else {
      reportStepCurrent.hidden = true;
    }
    // (11/17) 份量: 「其他（輸入公克）」 opens a grams box; with grams the
    // 「目前」 line shows them (the size card stays as it was, not highlighted)
    const isSize = field === 'size';
    const grams = (det.detail || {}).portionGrams;
    if (reportGramsBtn){
      reportGramsBtn.hidden = !isSize;
      reportGramsBtn.classList.toggle('is-open', !!det.gramsOpen);
    }
    if (reportGramsRow) reportGramsRow.hidden = !(isSize && det.gramsOpen);
    if (reportGramsMsg && !(isSize && det.gramsOpen)) reportGramsMsg.hidden = true;
    if (isSize && Number.isInteger(grams)){
      reportStepCurrent.hidden = false;
      reportStepCurrent.textContent = `目前:${grams} 克`;
    }
    reportOtherBtn.hidden = isCount || groups.length < 2;
    const last = idx === steps.length - 1;
    reportRevealBtn.hidden = !last || !hiddenFields(det).length;
    reportStepBack.disabled = idx === 0;
    reportStepNext.textContent = last ? '完成這道菜' : '下一步';
    syncReportChoices(det);
    if (reportActive && !chatMode) sizeReportPhotoSlot(); // re-fit the page (lines appear / disappear)
  }
  function renderReportChoiceLists(){ /* built per page by renderReportStep() */ }
  function syncReportChoices(det){
    const d = det.detail || {};
    reportStepCards.querySelectorAll('.detail-choice').forEach(btn => {
      const kind = btn.dataset.kind;
      btn.classList.toggle('selected', kind === 'seasonings' ? seasoningsOf(det).includes(btn.dataset.value)
        : kind === 'seasonings-other' ? false
        : kind === 'size' && Number.isInteger(d.portionGrams) ? false // (11/17) grams replace the size card
        : btn.dataset.value === d[kind]);
      if (kind === 'seasonings-other') btn.classList.toggle('is-open', !!det.seasonOtherOpen); // (open box, not a pick)
    });
  }

  /* ---------- 調味 seasonings (11/01, 【待老師確認】) ----------
     Cards: 醬油, 米酒, every seasoning typed under 其他, 其他…, 沒有特別調味.
     Several can be picked; 沒有特別調味 clears the others (and picking any
     other clears it). Shared by Group A's page and the Diary edit sheet. */
  const escHtml = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function seasoningCardsHtml(list){
    const custom = list.filter(v => !FIELD_DEFAULTS.SEASONING_OPTIONS.includes(v) && v !== FIELD_DEFAULTS.SEASONING_NONE);
    const card = (kind, value, label) => `<button type="button" class="detail-choice detail-seasoning-choice" data-kind="${kind}" data-value="${escHtml(value)}" aria-label="${escHtml(label)}"><span class="detail-choice-label">${escHtml(label)}</span></button>`;
    return [
      ...FIELD_DEFAULTS.SEASONING_OPTIONS.map(v => card('seasonings', v, v)),
      ...custom.map(v => card('seasonings', v, v)),
      card('seasonings-other', FIELD_DEFAULTS.SEASONING_OTHER, `${FIELD_DEFAULTS.SEASONING_OTHER}…`),
      card('seasonings', FIELD_DEFAULTS.SEASONING_NONE, FIELD_DEFAULTS.SEASONING_NONE)
    ].join('');
  }
  // the list after tapping / saying one value
  function toggledSeasonings(list, value){
    const NONE = FIELD_DEFAULTS.SEASONING_NONE;
    if (value === NONE) return list.includes(NONE) ? [] : [NONE];
    if (list.includes(value)) return list.filter(v => v !== value);
    return FIELD_DEFAULTS.cleanSeasonings(list.filter(v => v !== NONE).concat(value));
  }
  const sameList = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  // (11/07) a tap on the still-preset 沒有特別調味 confirms it (the list
  // stays) — tapping it again after the user chose it still clears it
  function toggledSeasoningsFor(fieldSource, list, value){
    const NONE = FIELD_DEFAULTS.SEASONING_NONE;
    if (value === NONE && sameList(list, [NONE]) && (fieldSource || {}).seasonings === 'default') return list.slice();
    return toggledSeasonings(list, value);
  }
  // Group A: one committed change = one attempt (like a card tap)
  function setReportSeasonings(det, next, source){
    const prev = seasoningsOf(det);
    if (sameList(prev, next)){
      // (11/07) choosing the preset itself (a spoken 「沒有」 while 沒有特別調味
      // is preset) confirms it — like a tap on any other field's preset
      // (setReportField): field_set, before = after, detail.confirmedDefault
      // (no editLog.fieldSetCount: setReportField doesn't count a confirmed preset either)
      if (next.length && (det.fieldSource || {}).seasonings === 'default'){
        logEvent('field_set', {
          actor: 'user', target: dishNoOf(det), field: 'seasonings', before: prev.slice(), after: next.slice(),
          attemptId: nextAttemptId(), source: source || null, detail: { confirmedDefault: true }
        });
        setFieldSource(det, 'seasonings', 'user');
      }
      renderReportStep(det); return; // (e.g. a dropped 其他 text: close its box)
    }
    // (11/07) replacing the preset 沒有特別調味 is not a changed answer — the
    // same rule as the other fields (setReportField)
    const fromDefault = prev.length > 0 && (det.fieldSource || {}).seasonings === 'default';
    if (currentMealMeta){
      currentMealMeta.editLog.fieldSetCount += 1;
      if (prev.length && !fromDefault) currentMealMeta.editLog.fieldChangeCount += 1;
    }
    logEvent(prev.length ? 'field_changed' : 'field_set', {
      actor: 'user', target: dishNoOf(det), field: 'seasonings', before: prev.length ? prev.slice() : null, after: next.slice(),
      attemptId: nextAttemptId(), source: source || null, detail: fromDefault ? { fromDefault: true } : null
    });
    setFieldSource(det, 'seasonings', 'user');
    det.detail = { ...(det.detail || {}), seasonings: next };
    renderReportStep(det);
    refreshMarkerStates();
    updateReportDone();
  }
  function addReportSeasoningText(){
    const det = selectedReportDet();
    if (!det || !reportSeasonInput) return;
    const text = reportSeasonInput.value.trim();
    if (!text) return;
    reportSeasonInput.value = '';
    det.seasonOtherOpen = false;
    const list = seasoningsOf(det);
    if (!list.includes(text)) setReportSeasonings(det, toggledSeasonings(list, text));
    else renderReportStep(det);
  }
  // (10/23) right after 「其他 ↻」 swaps the cards, a tap is ignored for a
  // moment: a quick double tap (or a tap landing as the cards move) must
  // never pick a card of the new group — switching groups never changes
  // the value
  let cardsSwappedAt = 0;
  const CARD_SWAP_GUARD_MS = 400;
  reportStepCards.addEventListener('click', e => {
    const btn = e.target.closest('.detail-choice');
    if (!btn) return;
    if (performance.now() - cardsSwappedAt < CARD_SWAP_GUARD_MS) return;
    const det = selectedReportDet();
    if (btn.dataset.kind === 'seasonings'){
      if (det && !det.loading) setReportSeasonings(det, toggledSeasoningsFor(det.fieldSource, seasoningsOf(det), btn.dataset.value));
      return;
    }
    if (btn.dataset.kind === 'seasonings-other'){
      if (!det) return;
      det.seasonOtherOpen = !det.seasonOtherOpen;
      logUserAction('other_input_toggled', { target: dishNoOf(det), field: 'seasonings', after: det.seasonOtherOpen ? 'open' : 'closed' });
      renderReportStep(det);
      if (det.seasonOtherOpen) reportSeasonInput?.focus();
      return;
    }
    setReportField(btn.dataset.kind, btn.dataset.value);
  });
  reportSeasonAdd?.addEventListener('click', addReportSeasoningText);

  /* (11/17, teacher) 份量 page: 「其他（輸入公克）」 -> a number box (1–2000 克).
     The grams are kept in detail.portionGrams and replace food type × size in
     the calorie calculation; detail.size keeps its value. One typed entry
     confirmed = field_set / field_changed 'portionGrams' (input 1 + confirm 1). */
  reportGramsBtn?.addEventListener('click', () => {
    const det = selectedReportDet();
    if (!det || det.loading) return;
    det.gramsOpen = !det.gramsOpen;
    logUserAction('other_input_toggled', { target: dishNoOf(det), field: 'portionGrams', after: det.gramsOpen ? 'open' : 'closed' });
    if (reportGramsMsg) reportGramsMsg.hidden = true;
    if (det.gramsOpen && reportGramsInput){
      const g = (det.detail || {}).portionGrams;
      reportGramsInput.value = Number.isInteger(g) ? String(g) : '';
    }
    renderReportStep(det);
    if (det.gramsOpen) reportGramsInput?.focus();
  });
  function confirmReportGrams(){
    const det = selectedReportDet();
    if (!det || det.loading || !reportGramsInput) return;
    const text = String(reportGramsInput.value || '').trim().replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
    const n = /^\d+$/.test(text) ? Number(text) : NaN;
    if (!FIELD_DEFAULTS.validGrams(n)){
      if (reportGramsMsg){
        reportGramsMsg.textContent = `請輸入 ${FIELD_DEFAULTS.PORTION_GRAMS_MIN}～${FIELD_DEFAULTS.PORTION_GRAMS_MAX} 的整數`;
        reportGramsMsg.hidden = false;
      }
      if (reportActive && !chatMode) sizeReportPhotoSlot(); // (the line must not push the page past the screen)
      return;
    }
    if (reportGramsMsg) reportGramsMsg.hidden = true;
    setReportGrams(det, n);
  }
  function setReportGrams(det, grams){
    const wasComplete = isDishComplete(det);
    const prev = (det.detail || {}).portionGrams;
    det.gramsOpen = false;
    if (prev === grams){ renderReportStep(det); return; }
    if (currentMealMeta){
      currentMealMeta.editLog.fieldSetCount += 1;
      if (Number.isInteger(prev)) currentMealMeta.editLog.fieldChangeCount += 1;
    }
    logEvent(Number.isInteger(prev) ? 'field_changed' : 'field_set', {
      actor: 'user', target: dishNoOf(det), field: 'portionGrams', before: Number.isInteger(prev) ? prev : null, after: grams,
      attemptId: nextAttemptId(), source: 'typed', detail: { inputType: 'typed', unit: 'g' }
    });
    setFieldSource(det, 'portionGrams', 'user');
    det.detail = { ...(det.detail || {}), portionGrams: grams };
    renderReportStep(det);
    refreshMarkerStates();
    updateReportDone();
    renderReportExtraChips();
    if (isDishComplete(det)) notifyDishDetailComplete(det, wasComplete ? 'changed' : 'completed');
    else markExtraIncomplete(det);
  }
  reportGramsOk?.addEventListener('click', confirmReportGrams);
  reportGramsInput?.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing){ e.preventDefault(); confirmReportGrams(); }
  });
  // a phone keyboard would cover these low input rows: bring them into view
  ['reportSeasonInput', 'reportScenarioInput', 'detailSeasonInput', 'reportGramsInput'].forEach(id => {
    document.getElementById(id)?.addEventListener('focus', e => {
      setTimeout(() => { try { e.target.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (err){ /* old browsers */ } }, 300);
    });
  });
  reportSeasonInput?.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing){ e.preventDefault(); addReportSeasoningText(); }
  });
  // 「其他 ↻」: the next group of cards (counted as one user action)
  function nextCardGroup(source){
    const det = selectedReportDet();
    if (!det || det.loading) return;
    const field = currentStepField(det);
    if (field === 'count') return;
    const groups = stepGroups(det, field);
    if (groups.length < 2) return;
    det.cardGroup = det.cardGroup || {};
    det.cardGroup[field] = ((det.cardGroup[field] || 0) + 1) % groups.length;
    cardsSwappedAt = performance.now();
    logEvent('options_next', { actor: 'user', target: dishNoOf(det), field, source: source || null,
      detail: { group: det.cardGroup[field] + 1, groups: groups.length } });
    renderReportStep(det);
  }
  reportOtherBtn.addEventListener('click', () => nextCardGroup());
  // 上一步 / 下一步 (not counted in userActionCount — 待老師確認); the last 下一步
  // is 「完成這道菜」 and goes back to picking a dish
  function goReportStep(delta, source){
    const det = selectedReportDet();
    if (!det || det.loading) return;
    const steps = reportSteps(det);
    const field = currentStepField(det);
    const to = steps.indexOf(field) + delta;
    if (to < 0) return;
    stopReportListening();
    if (to >= steps.length){
      // 「完成這道菜」: every page must have an answer (a 數量 page that appeared
      // behind the user, an empty cooking method …) — else go there first
      const missing = steps.find(f => (f === 'count' ? !Number.isInteger(det.count) : f === 'seasonings' ? false : !(det.detail || {})[f])); // 調味 may stay empty
      if (missing){
        det.step = missing;
        renderReportStep(det);
        setReportVoiceMsg(`還有「${STEP_LABEL[missing]}」沒有選`, true);
        return;
      }
      logEvent('step_next', { actor: 'user', target: dishNoOf(det), field, source: source || null, detail: { field, to: 'done' } });
      const first = !det.userReviewed;
      det.userReviewed = true;
      // a confirmation, not a change: no attemptId (README: A's attempts are actual edits only)
      logEvent('dish_reviewed', { actor: 'user', target: dishNoOf(det), attemptId: null, source: source || null, detail: { first } });
      selectReportDish(null);
      return;
    }
    logEvent(delta > 0 ? 'step_next' : 'step_back', { actor: 'user', target: dishNoOf(det), field, source: source || null, detail: { field, to: steps[to] } });
    det.step = steps[to];
    setReportVoiceMsg('');
    renderReportStep(det);
    reportPanel.scrollTop = 0;
  }
  // (audit 11/17) a quick double tap moves one page only, and the second tap of
  // 「完成這道菜」 never lands on the 「下一道 ›」 that appears in its place
  let stepTappedAt = -1e9;
  const STEP_TAP_GUARD_MS = 300; // (a double tap; a real next tap after reading a page is slower)
  const stepTapTooSoon = () => performance.now() - stepTappedAt < STEP_TAP_GUARD_MS;
  reportStepNext.addEventListener('click', () => { if (stepTapTooSoon()) return; stepTappedAt = performance.now(); goReportStep(1); });
  reportStepBack.addEventListener('click', () => { if (stepTapTooSoon()) return; stepTappedAt = performance.now(); goReportStep(-1); });
  // the AI put the dish in the wrong type: call back the hidden fields
  reportRevealBtn.addEventListener('click', () => {
    const det = selectedReportDet();
    if (!det) return;
    const fields = hiddenFields(det);
    if (!fields.length) return;
    det.extraFields = (det.extraFields || []).concat(fields);
    logEvent('edit_opened', { actor: 'user', target: dishNoOf(det), detail: { what: 'hidden-fields', fields } });
    det.step = fields.find(f => reportSteps(det).includes(f)) || det.step;
    renderReportStep(det);
    refreshMarkerStates();
    updateReportDone();
  });

  // opts.source: 'voice' when picked by the 🎤 button (events only)
  function setReportField(kind, value, opts = {}){
    const det = selectedReportDet();
    if (!det || det.loading) return;
    const wasComplete = isDishComplete(det);
    const prev = (det.detail || {})[kind];
    const prevSource = (det.fieldSource || {})[kind];
    const fromDefault = !!prev && prevSource === 'default';
    if (currentMealMeta && prev !== value){
      currentMealMeta.editLog.fieldSetCount += 1;
      // changed an answer the user had given (replacing a preset is not one)
      if (prev && !fromDefault) currentMealMeta.editLog.fieldChangeCount += 1;
    }
    // one tap (or one spoken option) = one committed change = one attempt.
    // Tapping the preset value itself confirms it: field_set, before = after.
    const source = opts.source === 'voice' ? 'voice' : null;
    // (11/17) a size card picked after grams were typed: the size is used again
    const gramsBefore = kind === 'size' ? (det.detail || {}).portionGrams : null;
    const clearsGrams = Number.isInteger(gramsBefore);
    const aid = prev !== value || fromDefault || clearsGrams ? nextAttemptId() : null;
    if (prev !== value) logEvent(prev ? 'field_changed' : 'field_set', {
      actor: 'user', target: dishNoOf(det), field: kind, before: prev || null, after: value, attemptId: aid, source,
      detail: fromDefault ? { fromDefault: true } : null
    });
    else if (fromDefault || clearsGrams) logEvent('field_set', {
      actor: 'user', target: dishNoOf(det), field: kind, before: prev, after: value, attemptId: aid, source,
      detail: fromDefault ? { confirmedDefault: true } : { replacesGrams: true }
    });
    setFieldSource(det, kind, 'user');
    det.detail = { ...(det.detail || {}), [kind]: value };
    if (clearsGrams){
      delete det.detail.portionGrams;
      if (det.fieldSource) delete det.fieldSource.portionGrams;
      det.gramsOpen = false;
      logEvent('field_changed', { actor: 'system', target: dishNoOf(det), field: 'portionGrams', before: gramsBefore, after: null, attemptId: aid, detail: { reason: 'size-picked' } });
    }
    renderReportStep(det); // selected card + the 「目前:…」 line
    refreshMarkerStates();
    updateReportDone();
    if (isDishComplete(det)) notifyDishDetailComplete(det, wasComplete ? 'changed' : 'completed');
    else markExtraIncomplete(det);
  }

  // Thumbnail = the dish's own (padded) box, cropped once and cached.
  function ensureReportThumb(det){
    if (det.onPhoto === false) return Promise.resolve(''); // (no box on the photo)
    if (!det.reportThumb){
      const p = padBoxForThumbnail(det.x, det.y, det.w, det.h);
      det.reportThumb = cropRegionToDataUrl(currentPhotoData, p.x, p.y, p.w, p.h).catch(() => '');
    }
    return det.reportThumb;
  }

  /* (12/11) 組合菜 (backend/composite-dishes.js): a dish like 炒三色蔬菜 is
     calculated from its ingredients by a ratio — 1:1:1 (default) until the
     user gives numbers. A: 「成分：玉米、青豆、紅蘿蔔（1:1:1，預設）」 under the
     dish + 修改 (type or 🎤). 「玉米比較多」 (no numbers) changes nothing and
     asks for numbers. B/C: said in the chat (chat.js parses it the same way). */
  const PictaComposite = window.PictaComposite;
  function compositeOf(det){
    const c = PictaComposite && det && PictaComposite.compositeFor(det.name);
    if (!c) return null;
    // (review) the food data has the dish itself: calculated as one item, no ratio
    const st = window.PictaCalorie && det.id ? window.PictaCalorie.getState(det.id) : null;
    if (st && st.result && st.result.match && st.result.match !== 'composite') return null;
    const own = det.composite && PictaComposite.validRatio(det.composite.ratio, c.parts) ? det.composite : null;
    return { parts: c.parts, ratio: own ? own.ratio.slice() : PictaComposite.defaultRatio(c.parts), ratioSource: own ? own.ratioSource : 'default' };
  }
  // 「烹調、調味、糖、鹽先用預設：水煮、沒有特別調味、無糖、鹽 1/4 茶匙」
  function renderPresetNote(det){
    const el = document.getElementById('reportPresetNote');
    if (!el) return;
    const on = quickExtra(det) && !det.loading;
    el.hidden = !on;
    if (!on) return;
    const v = det.detail || {};
    const fields = dishFields(det);
    const parts = [];
    if (fields.includes('cookingMethod') && v.cookingMethod) parts.push(['烹調', v.cookingMethod]);
    if (hasSeasonings(det) && seasoningsOf(det).length) parts.push(['調味', seasoningsOf(det).join('、')]);
    if (fields.includes('sugar') && v.sugar) parts.push(['糖', v.sugar]);
    if (fields.includes('salt') && v.salt) parts.push(['鹽', v.salt]);
    const src = det.fieldSource || {};
    const mark = k => (src[{ 烹調: 'cookingMethod', 調味: 'seasonings', 糖: 'sugar', 鹽: 'salt' }[k]] === 'default' ? '（預設）' : '');
    el.textContent = '';
    if (parts.length){
      el.append('其他用預設：');
      parts.forEach(([k, x], i) => {
        if (i) el.append('、');
        const span = document.createElement('span');
        span.className = 'nowrap';
        span.textContent = `${k} ${x}${mark(k)}`;
        el.append(span);
      });
      el.append('。要改的話，在最後一題點這樣食物。');
    }
    el.hidden = !parts.length;
  }
  function savedComposite(d){
    const c = compositeOf(d);
    return c ? { composite: c } : {};
  }
  const reportComposite = document.getElementById('reportComposite');
  const reportCompositeRow = document.getElementById('reportCompositeRow');
  const reportCompositeInput = document.getElementById('reportCompositeInput');
  const reportCompositeMsg = document.getElementById('reportCompositeMsg');
  const COMPOSITE_ASK = '請用數字說比例，例如「2:1:1」或「玉米:青豆:紅蘿蔔 2:1:1」。大概幾比幾？';
  function setCompositeMsg(text){
    if (!reportCompositeMsg) return;
    reportCompositeMsg.textContent = text || '';
    reportCompositeMsg.hidden = !text;
  }
  function renderReportComposite(det){
    if (!reportComposite) return;
    const c = !chatMode && det && !det.loading ? compositeOf(det) : null;
    if (!c || reportCompositeDetId !== (det && det.id)){
      if (compositeRecognition){ try { compositeRecognition.abort(); } catch (err){ /* ended */ } compositeRecognition = null; }
      compositeVoiceUsed = false;
      reportCompositeRow.hidden = true;
      setCompositeMsg('');
      reportCompositeDetId = det ? det.id : null;
    }
    reportComposite.hidden = !c;
    if (!c) return;
    document.getElementById('reportCompositeText').textContent =
      `成分：${c.parts.join('、')}（${c.ratio.join(':')}${c.ratioSource === 'user' ? '' : '，預設'}）`;
  }
  var reportCompositeDetId = null;
  var compositeVoiceUsed = false;
  document.getElementById('reportCompositeEdit')?.addEventListener('click', () => {
    const det = selectedReportDet();
    if (!det || !compositeOf(det)) return;
    reportCompositeRow.hidden = !reportCompositeRow.hidden;
    setCompositeMsg('');
    if (!reportCompositeRow.hidden){
      logUserAction('composite_ratio_opened', { target: dishNoOf(det) }); // recorded, not counted
      reportCompositeInput.value = '';
      compositeVoiceUsed = false;
      reportCompositeInput.focus();
    }
    sizeReportPhotoSlot();
  });
  function submitCompositeRatio(){
    const det = selectedReportDet();
    const c = det && compositeOf(det);
    const text = reportCompositeInput.value.trim().slice(0, 30);
    if (!c || !text) return;
    const parsed = PictaComposite.parseRatio(text, c.parts);
    const source = compositeVoiceUsed ? 'voice' : 'typed';
    if (!parsed || !parsed.ratio){
      // no numbers (「玉米比較多」) / not a ratio: nothing is guessed
      logEvent('composite_ratio_unclear', { actor: 'user', target: dishNoOf(det), field: 'compositeRatio', status: 'failed', source, detail: { chars: text.length, vague: !!(parsed && parsed.vague) } });
      setCompositeMsg(COMPOSITE_ASK);
      sizeReportPhotoSlot();
      return;
    }
    const before = c.ratio.join(':');
    const after = parsed.ratio.join(':');
    const wasComplete = isDishComplete(det);
    logEvent('composite_ratio_set', { actor: 'user', target: dishNoOf(det), field: 'compositeRatio', before, after, attemptId: nextAttemptId(), source,
      detail: { inputType: 'typed', parts: c.parts.slice(), sourceBefore: c.ratioSource } });
    det.composite = { ratio: parsed.ratio.slice(), ratioSource: 'user' };
    compositeVoiceUsed = false;
    reportCompositeRow.hidden = true;
    setCompositeMsg('');
    renderReportComposite(det);
    if (isDishComplete(det)) notifyDishDetailComplete(det, wasComplete ? 'changed' : 'completed');
    sizeReportPhotoSlot();
  }
  document.getElementById('reportCompositeOk')?.addEventListener('click', submitCompositeRatio);
  reportCompositeInput?.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing){ e.preventDefault(); submitCompositeRatio(); } });
  var compositeRecognition = null;
  document.getElementById('reportCompositeMic')?.addEventListener('click', e => {
    const btn = e.currentTarget;
    if (compositeRecognition){ try { compositeRecognition.abort(); } catch (err){ /* ended */ } compositeRecognition = null; btn.classList.remove('is-listening'); logVoice('voice_stopped', 'composite', { actor: 'user' }); return; }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor){ logVoice('voice_failed', 'composite', { reason: 'unsupported' }); setCompositeMsg('這個瀏覽器不支援語音輸入，請直接打字'); return; }
    const rec = new Ctor();
    rec.lang = 'zh-TW'; rec.interimResults = true; rec.continuous = false;
    rec.onresult = ev => { let t = ''; for (let i = 0; i < ev.results.length; i++) t += ev.results[i][0].transcript; reportCompositeInput.value = t.slice(0, 30); compositeVoiceUsed = true; };
    rec.onerror = ev => { logVoice('voice_failed', 'composite', { reason: ev.error || 'unknown', task: rec.task }); };
    rec.onend = () => {
      if (!rec.loggedEnd){ rec.loggedEnd = true; logVoice('voice_ended', 'composite', { chars: reportCompositeInput.value.length, task: rec.task }); }
      if (compositeRecognition === rec){ compositeRecognition = null; btn.classList.remove('is-listening'); }
    };
    try { rec.start(); rec.task = currentTask; compositeRecognition = rec; btn.classList.add('is-listening'); logVoice('voice_started', 'composite', { actor: 'user' }); }
    catch (err){ logVoice('voice_failed', 'composite', { reason: 'start-failed' }); setCompositeMsg('語音無法啟動，請直接打字'); }
  });

  function renderReportPanel(){
    const det = selectedReportDet();
    reportEmptyHint.hidden = !!det;
    reportDish.hidden = !det;
    updateReportDone();
    if (!det) return;

    const { name, confidence } = splitNameConfidence(det.loading ? '辨識中…' : (det.name || ''));
    reportDishNum.textContent = det.onPhoto === false ? '＋' : String(currentDetections.indexOf(det) + 1);
    reportDishName.textContent = name;
    reportDishConf.textContent = confidence;
    reportRenameBtn.disabled = !!det.loading || reportRenaming;
    reportDeleteBtn.disabled = !!det.loading;
    renderReportStep(det);
    renderReportKcal();
    renderReportComposite(det);
    renderPresetNote(det);

    reportDishThumb.removeAttribute('src');
    // an added (not on the photo) dish has no crop: no empty image box
    reportDishThumb.hidden = det.onPhoto === false;
    ensureReportThumb(det).then(url => {
      if (reportSelectedId === det.id && url) reportDishThumb.src = url;
    });
  }

  function selectReportDish(id){
    if (!id && scenarioReturnTo2 && reportActive && !chatMode && !isSavingMeal){
      // (12/11) a dish opened from question 2 is closed (完成這道菜 / deleted): back to the question
      scenarioReturnTo2 = false;
      reportSelectedId = null;
      reportScreenEl.classList.remove('report-stepping');
      stopReportListening();
      setReportVoiceMsg('');
      logEvent('scenario_returned', { actor: 'system', detail: { no: SCENARIO_PROMPTS.length } });
      refreshMarkerStates();
      renderReportPanel();
      showReportScenario();
      return;
    }
    if (id !== reportSelectedId){
      stopReportListening();
      setReportVoiceMsg('');
      const det = currentDetections.concat(extraDets()).find(d => d.id === id);
      if (det) det.step = null; // -> the first page
      photoPeek = false;
    }
    reportSelectedId = id;
    if (id) lastReportDishId = id;
    renderReportExtraChips();
    reportScreenEl.classList.toggle('report-stepping', !!id && !chatMode);
    reportKcalOpen = false;
    reportDeleteConfirm.hidden = true;
    refreshMarkerStates();
    renderReportPanel();
    sizeReportPhotoSlot();
  }

  function onReportMarkerTap(det){
    if (reportScenarioOn){ onScenarioDishTap(det, 'marker'); return; } // (12/11) question 1: the dish with food under it
    if (reportAddingDish) return;
    if (chatMode){ toggleChatDish(det); return; }
    if (reportSelectedId !== det.id) logReportSelect(det, 'user', 'marker');
    selectReportDish(det.id);
  }
  // Group A: selecting a dish opens its field panel by itself
  function logReportSelect(det, actor, via){
    const no = dishNoOf(det);
    logEvent('item_selected', { actor, target: no, detail: { via } });
    logEvent('edit_opened', { actor: 'system', target: no, detail: { what: 'fields' } });
  }

  function enterReportMode(){
    reportActive = true;
    scenarioReturnTo2 = false;
    reportExtraDets = [];
    reportEmptyHint.textContent = REPORT_EMPTY_HINT;
    hideReportScenario();
    reportSelectedId = null; // nothing selected until the user taps a dish
    lastReportDishId = null;
    setReportAdding(false);
    reportDeleteConfirm.hidden = true;
    currentDetections.forEach(d => { d.detail = d.detail || {}; });
    reportPhotoSlot.appendChild(recognizeStage);
    if (reportCountTag) reportCountTag.textContent = countTag.textContent;
    renumberMarkers();
    renderReportPanel();
    if (!chatMode) currentDetections.forEach(d => {
      // fruit without a photo count starts at DEFAULT_COUNT (shown selected; 待老師確認)
      if (FIELD_DEFAULTS.alwaysCounted(d.foodType, d.category) && !Number.isInteger(d.count)){
        d.count = FIELD_DEFAULTS.DEFAULT_COUNT;
        setFieldSource(d, 'count', 'default');
        logEvent('default_applied', { actor: 'system', target: dishNoOf(d), detail: { foodType: d.foodType, fields: { count: d.count }, reason: 'default-count' } });
        if (d.labelEl) renderDetLabel(d.labelEl, d);
      }
      // presets can fill a dish completely: its calories start right away
      if (isDishComplete(d)) notifyDishDetailComplete(d, 'completed');
    });
    goToScreen('report');
    // (12/11, teacher) scenario question 1 first — before filling in (A) /
    // the chat (B/C); B/C's opening message comes once it is answered
    const st = scenarioState();
    if (st && st.next === 1) showReportScenario();
    requestAnimationFrame(() => {
      sizeReportPhotoSlot();
      layoutRecognizePhoto(false);
    });
  }

  // Page 4's photo area: full content width, height following the photo's
  // aspect ratio, but never taller than half the Page 4 screen (then the
  // photo is height-limited inside it — never cropped, since box
  // coordinates are % of the full photo). The stage's ResizeObserver then
  // re-lays out the photo, markers and labels.
  const REPORT_PHOTO_MAX_SCREEN_SHARE = 0.5;
  // While editing (A: a dish is open; B/C: always on the chat page) the photo
  // shrinks to a strip of PHOTO_COMPACT_SHARE of its normal height — the same
  // for all three groups. Tapping it shows it full size until tapped again.
  const PHOTO_COMPACT_SHARE = 1 / 3;
  const PHOTO_COMPACT_MIN_PX = 96;
  // (11/07) B/C with large system text: keep this much of the chat log
  // visible; the photo strip may shrink down to CHAT_PHOTO_MIN_PX for it
  const CHAT_LOG_MIN_PX = 96;
  const CHAT_PHOTO_MIN_PX = 64;
  // Group A (10/22, no wasted space): picking a dish = the photo fills the
  // room between the heading and the footer (the hint right under it);
  // a dish open = a strip of A_STRIP_SHARE of that room; tapped = A_PEEK_SHARE.
  const A_STRIP_SHARE = 0.38;
  const A_PEEK_SHARE = 0.6;
  function reportPhotoRoom(){
    const body = reportPhotoSlot.parentElement;
    const head = body.querySelector('.report-heading');
    const headH = head ? head.offsetHeight + (parseFloat(getComputedStyle(head).marginBottom) || 0) : 0;
    return body.clientHeight - headH;
  }
  let photoPeek = false;
  let lastReportStripH = 0; // (A) the strip's height with a dish open, last computed
  let peekOverflow = false;  // (A) the enlarged photo was kept larger than the page fits
  // (12/11) not while a scenario question shows (the photo is tapped to pick a dish)
  const photoCompactMode = () => reportActive && !reportScenarioOn && (chatMode || !!reportSelectedId);
  function sizeReportPhotoSlot(){
    if (!reportActive) return;
    const nw = recognizePhoto.naturalWidth;
    const nh = recognizePhoto.naturalHeight;
    const width = reportPhotoSlot.clientWidth;
    const screenH = reportScreenEl.clientHeight;
    if (!nw || !nh || !width || !screenH) return;
    const normal = Math.min(width * nh / nw, screenH * REPORT_PHOTO_MAX_SCREEN_SHARE);
    // an added dish (not on the photo) gets the smallest strip (a tap still enlarges it)
    const selDet = reportSelectedId && !chatMode ? reportExtraDets.find(d => d.id === reportSelectedId) : null;
    const compact = photoCompactMode() && !photoPeek;
    let h = compact ? Math.max(PHOTO_COMPACT_MIN_PX, normal * PHOTO_COMPACT_SHARE) : normal;
    if (chatMode && !reportScenarioOn){
      // (11/07, large system text) the photo — even tapped large — never
      // takes the chat log's last lines or runs under the footer: at most
      // the room the footer leaves minus CHAT_LOG_MIN_PX (normal text sizes
      // never hit this). Measured from the screen, not the body, whose
      // min-height (set below) would otherwise feed back into the room.
      const room = chatBodyRoom();
      if (room > 0) h = Math.max(Math.min(h, CHAT_PHOTO_MIN_PX), Math.min(h, room - CHAT_LOG_MIN_PX));
    }
    if (!chatMode || reportScenarioOn){
      const fit = width * nh / nw;
      const room = reportPhotoRoom();
      if (room > 0){
        // the hint line under the photo while picking
        // (the scenario question block sits under the photo instead of the hint)
        const chipsH = reportExtraChips && !reportExtraChips.hidden ? reportExtraChips.offsetHeight + 8 : 0;
        const hintH = reportSelectedId && !reportScenarioOn ? 0 : (reportScenarioOn ? reportScenario.offsetHeight + 20 : reportEmptyHint.offsetHeight + 16) + chipsH;
        h = !reportSelectedId || reportScenarioOn ? Math.max(Math.min(fit, reportScenarioOn ? 150 : PHOTO_COMPACT_MIN_PX), Math.min(fit, room - hintH))
          : compact && selDet ? Math.min(fit, PHOTO_COMPACT_MIN_PX)
          : compact ? Math.max(PHOTO_COMPACT_MIN_PX, Math.min(fit, room * A_STRIP_SHARE))
          : Math.min(fit, room * A_PEEK_SHARE);
      }
    }
    reportPhotoSlot.style.height = `${Math.round(h)}px`;
    // (10/23) Group A, a dish open: if the page still doesn't fit (a short
    // screen, the desktop phone frame, a voice message line), the photo
    // strip gives up the missing pixels — down to its minimum — so the
    // page needs no scrolling
    // The same cap applies to a tapped (enlarged) photo, so no option card
    // ever ends up hidden below the buttons.
    if (!chatMode && reportSelectedId && !reportScenarioOn){
      // The page's NATURAL height (no stretching / centring, .report-measure)
      // against the room the panel will have at the TARGET height h — the
      // slot's height animates, so its current height is only used to
      // convert. Always computed from the target, never from the current
      // height, so repeated calls never creep smaller and it grows back.
      reportScreenEl.classList.add('report-measure');
      const natural = reportDish.offsetHeight;
      reportScreenEl.classList.remove('report-measure');
      const slotNow = reportPhotoSlot.getBoundingClientRect().height;
      const panelAtTarget = reportPanel.clientHeight + slotNow - h;
      const over = natural - panelAtTarget;
      peekOverflow = false;
      if (over > 0){
        let floor = compact ? PHOTO_COMPACT_MIN_PX : Math.min(h, Math.max(PHOTO_COMPACT_MIN_PX, h - over));
        // (11/07) with large system text the fitted 「enlarged」 photo can end
        // up no bigger than the strip, so 「點照片放大」 seems to do nothing:
        // then it is 1.5× the strip and the panel scrolls (scrollbar shown,
        // .report-peek-scroll). (Normal text: 390×700 數量 page is the tightest, 236 vs 226 px — not hit.)
        peekOverflow = !compact && lastReportStripH > 0 && h - over <= lastReportStripH * 1.02;
        if (peekOverflow) floor = Math.min(h, Math.round(lastReportStripH * 1.5));
        h = Math.max(floor, h - Math.ceil(over));
        reportPhotoSlot.style.height = `${Math.round(h)}px`;
      }
    }
    if (!chatMode && compact && reportSelectedId) lastReportStripH = h;
    if (compact || chatMode || !reportSelectedId) peekOverflow = false;
    reportScreenEl.classList.toggle('report-peek-scroll', peekOverflow);
    reportPhotoSlot.classList.toggle('is-compact', compact);
    // on the small photo the 「+ 整餐/其他」 button would cover it: beside it
    // instead (placePhotoTools, below; under the photo when there's no room)
    reportPhotoSlot.classList.toggle('photo-tappable', photoCompactMode());
    if (photoPeekHint){
      photoPeekHint.hidden = !photoCompactMode();
      photoPeekHint.textContent = photoPeek ? '點照片縮小' : '點照片放大';
    }
    placePhotoTools(compact, h, width, nw, nh);
    // (11/07) B/C: the body never shrinks below heading + photo + the photo
    // tools row + CHAT_LOG_MIN_PX — with large system text the screen scrolls
    // instead of the photo / chat log sliding under the footer
    const body = reportPhotoSlot.parentElement;
    if (chatMode && !reportScenarioOn){
      const toolsH = reportPhotoTools && !reportPhotoTools.hidden ? reportPhotoTools.offsetHeight + 6 : 0;
      body.style.minHeight = `${Math.ceil(reportHeadingHeight() + h + toolsH + CHAT_LOG_MIN_PX)}px`;
    } else body.style.minHeight = '';
  }
  function reportHeadingHeight(){
    const head = reportPhotoSlot.parentElement.querySelector('.report-heading');
    return head ? head.offsetHeight + (parseFloat(getComputedStyle(head).marginBottom) || 0) : 0;
  }
  // B/C: the height the screen leaves for the body (screen minus its
  // padding, the chat footer and the heading)
  function chatBodyRoom(){
    const cs = getComputedStyle(reportScreenEl);
    const foot = reportScreenEl.querySelector('.chat-foot');
    const footH = foot ? foot.offsetHeight + (parseFloat(getComputedStyle(foot).marginTop) || 0) : 0;
    return reportScreenEl.clientHeight - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0) - footH - reportHeadingHeight();
  }
  // (11/07, large system text) On the small photo strip 「+ 整餐/其他」 sits
  // at the slot's bottom-left and 「點照片放大」 at its bottom-right. When the
  // two would run into each other (very large text / a very narrow screen;
  // they also cover the markers then), both move into the row under the
  // photo (#reportPhotoTools). Normal text sizes never get there, so the
  // layout there is unchanged. On the enlarged photo the tag sits at the
  // photo's own top-left (inside #recognizeWrap), the add button at its
  // bottom-right.
  const reportPhotoTools = document.getElementById('reportPhotoTools');
  function naturalWidth(el){
    const ws = el.style.whiteSpace, mw = el.style.maxWidth;
    el.style.whiteSpace = 'nowrap'; el.style.maxWidth = 'none';
    const w = el.offsetWidth;
    el.style.whiteSpace = ws; el.style.maxWidth = mw;
    return w;
  }
  function placePhotoTools(compact, h, width, nw, nh){
    if (!reportPhotoTools) return;
    // back in their usual places first (measured there)
    const btnHome = compact ? reportPhotoSlot : recognizeWrap;
    if (photoPeekHint && photoPeekHint.parentElement !== btnHome) btnHome.appendChild(photoPeekHint);
    if (reportAddDishBtn.parentElement !== btnHome) btnHome.appendChild(reportAddDishBtn);
    let below = false;
    const shown = [reportAddDishBtn, photoPeekHint].filter(el => el && el.getClientRects().length);
    if (shown.length){
      const sumW = shown.reduce((sum, el) => sum + naturalWidth(el), 0) + 16 + 8 * shown.length;
      if (compact) below = sumW > width;
      else if (shown.length === 2){
        // enlarged photo: the tag top-left, the button bottom-right — they
        // collide only when the photo is both too narrow and too short
        // (the photo's size at the TARGET height — the slot is still animating)
        const photoW = Math.min(width, h * nw / nh), photoH = photoW * nh / nw;
        const sumH = shown.reduce((sum, el) => sum + el.offsetHeight, 0) + 24;
        below = sumW > photoW && sumH > photoH;
      }
    }
    reportPhotoTools.hidden = !below;
    if (below){
      if (reportAddDishBtn.getClientRects().length) reportPhotoTools.appendChild(reportAddDishBtn);
      if (photoPeekHint && !photoPeekHint.hidden) reportPhotoTools.appendChild(photoPeekHint);
    }
  }
  // A tap on the photo (or its blank sides, or the 「點照片放大／縮小」 tag)
  // toggles the size — not on a marker / label / other button. (11/07: the
  // tag used to ignore taps (pointer-events: none) and sits outside the photo
  // frame; iPhone Safari also needs the pointer cursor (.photo-tappable) to
  // deliver a tap on the plain image.)
  function onPhotoSlotTap(e){
    if (!reportActive || !photoCompactMode() || reportAddingDish) return;
    const hint = e.target.closest('#photoPeekHint');
    if (!hint && e.target.closest('button, .det-marker, .det-label, .det-dot')) return;
    if (!hint && e.currentTarget === reportPhotoTools) return; // (the row's blank space)
    photoPeek = !photoPeek;
    logEvent(photoPeek ? 'photo_expanded' : 'photo_collapsed', { actor: 'user' });
    sizeReportPhotoSlot();
  }
  reportPhotoSlot.addEventListener('click', onPhotoSlotTap);
  reportPhotoTools?.addEventListener('click', onPhotoSlotTap);
  window.addEventListener('resize', sizeReportPhotoSlot);
  // the chat footer grows (a selected-dish chip, suggestion buttons, a
  // two-line input, large system text): re-fit the photo to what is left
  if (typeof ResizeObserver === 'function'){
    const chatFootEl = reportScreenEl.querySelector('.chat-foot');
    if (chatFootEl) new ResizeObserver(() => { if (chatMode) sizeReportPhotoSlot(); }).observe(chatFootEl);
  }
  recognizePhoto.addEventListener('load', sizeReportPhotoSlot);

  // Hands the photo stage back to Page 3. Safe to call any time.
  function exitReportMode(){
    reportActive = false;
    hideReportScenario();
    stopReportListening();
    if (chatMode) resetChat();
    Calorie.reset();
    reportSelectedId = null;
    setReportAdding(false);
    if (recognizeStage.parentElement !== recognizeBody) recognizeBody.appendChild(recognizeStage);
    reportPhotoSlot.style.height = '';
    reportPhotoSlot.classList.remove('is-compact');
    if (reportAddDishBtn.parentElement !== recognizeWrap) recognizeWrap.appendChild(reportAddDishBtn);
    if (photoPeekHint && photoPeekHint.parentElement !== reportPhotoSlot) reportPhotoSlot.appendChild(photoPeekHint);
    if (reportPhotoTools) reportPhotoTools.hidden = true;
    reportPhotoSlot.parentElement.style.minHeight = '';
    reportScreenEl.classList.remove('report-stepping');
    photoPeek = false;
    if (photoPeekHint) photoPeekHint.hidden = true;
    reportPhotoSlot.classList.remove('photo-tappable');
    refreshMarkerStates();
  }

  /* 🎤 Group A: say an option (「鹽二分之一」「蒸的」「碗」「半糖」). The words are
     matched with voice-match.js's fixed table — no AI, no conversation. */
  const reportVoiceBtn = document.getElementById('reportVoiceBtn');
  const reportVoiceMsg = document.getElementById('reportVoiceMsg');
  let reportRecognition = null;
  const FIELD_NAME = { containerType: '容器', size: '尺寸', cookingMethod: '烹調', sugar: '糖', salt: '鹽' };
  function setReportVoiceMsg(text, isError){
    if (!reportVoiceMsg) return;
    reportVoiceMsg.textContent = text || '';
    reportVoiceMsg.classList.toggle('is-error', !!isError);
    if (reportActive && !chatMode) sizeReportPhotoSlot(); // the line takes room on the page
  }
  function stopReportListening(){
    if (reportRecognition){
      try { reportRecognition.stop(); } catch (err){ /* already stopped */ }
      reportRecognition = null;
    }
    reportVoiceBtn?.classList.remove('is-listening');
  }
  /* (11/27) Food homophones, the same for all groups: first the fixed table
     (voice-match.js fixFoodWords: 殭屍 → 薑絲 …), then the PINYIN check on the
     server (/api/food-words: same sound, tones ignored, zh=z ch=c sh=s
     in=ing en=eng, against the food data loaded there + cooking / seasoning
     words: 鄉間旗魚 → 香煎旗魚). Server slow or down -> the table's result only.
     -> { text, changed, fixes: [{ from, to, method: 'table'|'pinyin' }] } */
  const FOOD_WORDS_TIMEOUT_MS = 2500;
  async function fixFoodText(text, opts = {}){
    const raw = String(text || '');
    const local = VOICE_MATCH && VOICE_MATCH.fixFoodWords ? VOICE_MATCH.fixFoodWords(raw, opts) : { text: raw, fixes: [] };
    const fixes = (local.fixes || []).map(f => ({ from: f.from, to: f.to, method: 'table' }));
    let out = local.text;
    let pieces = null;
    let pinyin = 'none'; // 'ok' | 'skipped' (server slow / down / busy) | 'none' (nothing to check)
    if (/[\u3400-\u9fff]{2}/.test(out)){
      pinyin = 'skipped';
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), FOOD_WORDS_TIMEOUT_MS);
      try {
        const res = await fetch(`${BACKEND_URL}/api/food-words`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(opts.split ? { text: out, split: true } : { text: out }), signal: ctrl.signal
        });
        const data = res.ok ? await res.json() : null;
        if (data && typeof data.text === 'string' && !data.error) pinyin = 'ok';
        // a replacement keeps the length (same number of syllables); anything else is ignored
        let textOk = !!(data && typeof data.text === 'string' && data.text.length === out.length);
        if (textOk && Array.isArray(data.fixes) && data.fixes.length){
          const ok = data.fixes.filter(f => f && typeof f.from === 'string' && typeof f.to === 'string' && f.from.length >= 2 && f.from.length === f.to.length);
          if (ok.length === data.fixes.length){
            out = data.text;
            ok.forEach(f => fixes.push({ from: f.from, to: f.to, method: 'pinyin' }));
          } else textOk = false;
        }
        // (round 2) split: the server's pieces, each read by the longest
        // dictionary match; only if they are really pieces of this text
        if (opts.split && textOk && pinyin === 'ok') pieces = cleanSplitPieces(data.pieces, out);
      } catch (err){ /* offline / slow: the table's result stands */ }
      finally { clearTimeout(timer); }
    }
    return { text: out, changed: out !== raw, fixes, pinyin, ...(opts.split ? { pieces } : {}) };
  }
  // the server's split, checked: every piece / food / cooking word is text
  // that is really in the (fixed) sentence; anything odd -> null (local split)
  function cleanSplitPieces(list, text){
    if (!Array.isArray(list) || !list.length || list.length > MAX_SPLIT_FOODS) return null;
    const str = (v, max) => typeof v === 'string' && v.trim() && v.length <= max && text.includes(v.trim());
    const out = [];
    for (const p of list){
      if (!p || !str(p.piece, 500) || !Array.isArray(p.foods) || !p.foods.length || p.foods.length > MAX_SPLIT_FOODS) return null;
      const foods = [];
      for (const f of p.foods){
        if (!f || !str(f.name, 500)) return null;
        const cooking = f.cooking == null ? null : (str(f.cooking, 10) ? f.cooking.trim() : undefined);
        if (cooking === undefined) return null;
        foods.push({ name: f.name.trim(), cooking });
      }
      const unmatched = Array.isArray(p.unmatched) ? p.unmatched.filter(u => str(u, 500)).map(u => u.trim()).slice(0, 10) : [];
      out.push({ piece: p.piece.trim(), foods, split: foods.length > 1, unmatched, ...(p.capped === true ? { capped: true } : {}) });
    }
    // (review) one text is at most MAX_SPLIT_FOODS foods (the server caps it too)
    if (out.reduce((n, p) => n + p.foods.length, 0) > MAX_SPLIT_FOODS) return null;
    return out;
  }
  /* (teacher 11/27 round 2) Group A rename + scenario food box: a typed text
     -> foods, in this order: ① homophones (table, then pinyin on the server),
     ② split at connectors / position words, ③ each piece split by the
     longest match against the food data (on the server, where the data is
     loaded — 炒玉米青豆紅蘿蔔 -> 玉米 / 青豆 / 紅蘿蔔, cooking 炒). Server slow /
     down -> ① table only and ② here (no ③).
     -> fixFoodText's result + foods: [{ name, cooking }], pieces, dictionary (③ ran) */
  const MAX_SPLIT_FOODS = 10;   // (review) foods from one typed text
  const MAX_MEAL_DISHES = 40;   // (review) photo + added dishes (records.js takes ≤ 60)
  // opts.renaming: the first food replaces a name (it is not one more dish)
  async function prepareFoodInput(text, opts = {}){
    const food = await fixFoodText(String(text || '').slice(0, 80), { foodInput: true, split: true });
    let pieces = food.pieces;
    const dictionary = !!pieces;
    if (!pieces) pieces = FIELD_DEFAULTS.splitFoods(food.text).map(piece => ({ piece, foods: [{ name: piece, cooking: null }], split: false, unmatched: [] }));
    if (!pieces.length) pieces = [{ piece: food.text, foods: [{ name: food.text, cooking: null }], split: false, unmatched: [] }];
    // (review) too many foods for one text, or for the meal: fewer pieces —
    // first the dictionary split is undone, then the text is one food
    const room = Math.max(1, MAX_MEAL_DISHES - currentDetections.length - extraDets().length + (opts.renaming ? 1 : 0));
    const limit = Math.min(MAX_SPLIT_FOODS, room);
    if (pieces.reduce((n, p) => n + p.foods.length, 0) > limit) pieces = pieces.map(p => ({ ...p, foods: [{ name: p.piece, cooking: null }], split: false, unmatched: [], capped: true }));
    if (pieces.length > limit) pieces = [{ piece: food.text, foods: [{ name: food.text, cooking: null }], split: false, unmatched: [], capped: true }];
    return { ...food, pieces, dictionary, foods: pieces.flatMap(p => p.foods) };
  }
  /* Events of one prepared text (system, not counted): homophone_corrected /
     homophone_check_skipped as before, (round 2) food_split when it became 2+
     foods, food_split_unmatched for each piece with a part that matched nothing
     (that piece was kept as typed). */
  function logFoodPrep(prep, typed, input, o = {}){
    logFoodWordFixes(prep.fixes, input, o);
    logFoodWordSkip(prep, input, o);
    const base = { actor: 'system', target: o.target == null ? null : o.target, attemptId: o.attemptId || null, source: o.source || null };
    if (prep.foods.length > 1) logEvent('food_split', { ...base, field: 'text', before: typed, after: prep.foods.map(f => f.name).join('、'), detail: {
      text: typed, ...(prep.text !== typed ? { fixedText: prep.text } : {}),
      foods: prep.foods.map(f => ({ name: f.name, ...(f.cooking ? { cooking: f.cooking } : {}) })),
      by: prep.pieces.length > 1 && prep.pieces.some(p => p.split) ? 'both' : prep.pieces.length > 1 ? 'separator' : 'dictionary',
      dictionary: prep.dictionary, ...(prep.pieces.some(p => p.capped) ? { capped: true } : {}), input } });
    prep.pieces.filter(p => p.unmatched.length).forEach(p => logEvent('food_split_unmatched', { ...base, field: 'text', before: typed, after: p.piece, status: 'failed', detail: {
      text: typed, ...(prep.text !== typed ? { fixedText: prep.text } : {}), piece: p.piece, unmatched: p.unmatched, input } }));
  }
  // one system event per replacement (not counted in userActionCount)
  // (review) when the pinyin check could not run (server slow / down / too many
  // requests) the data says so: a system event, not counted
  function logFoodWordSkip(food, input, o = {}){
    if (food && food.pinyin === 'skipped') logEvent('homophone_check_skipped', {
      actor: 'system', target: o.target == null ? null : o.target, attemptId: o.attemptId || null, source: o.source || null,
      status: 'failed', detail: { input }
    });
  }
  function logFoodWordFixes(fixes, input, o = {}){
    (fixes || []).forEach(f => logEvent('homophone_corrected', {
      actor: 'system', target: o.target == null ? null : o.target, field: 'text',
      before: f.from, after: f.to, attemptId: o.attemptId || null, source: o.source || null,
      detail: { from: f.from, to: f.to, method: f.method, input }
    }));
  }

  // Only this page's field (「真的」 on the 烹調方式 page = 蒸), then a command:
  // 「換一組 / 其他」 = 其他 ↻, 「下一步 / 好了」 = 下一步, 「上一步」 = 上一步.
  async function applySpokenOptions(text){
    let det = selectedReportDet();
    if (!det || det.loading) return;
    const stepBefore = currentStepField(det);
    // (11/17, 11/27) food homophones first (殭屍 → 薑絲, 鄉間 → 香煎), like every food text
    const food = await fixFoodText(text);
    // the user moved on while the server answered: this speech no longer applies
    if (selectedReportDet() !== det || currentStepField(det) !== stepBefore || det.loading) return;
    text = food.text;
    logFoodWordFixes(food.fixes, 'voice', { target: dishNoOf(det), source: 'voice' });
    logFoodWordSkip(food, 'voice', { target: dishNoOf(det), source: 'voice' });
    const category = det.category === 'beverage' ? 'beverage' : 'food';
    const field = currentStepField(det);
    let picked = null;
    const cmd = VOICE_MATCH.command(text);
    if (field === 'count'){
      // a command (下一步 / 換一組 / 上一步 …) is never read as a number
      let n = cmd ? null : VOICE_MATCH.count(text);
      if (n === 'all') n = (det.aiOriginal && det.aiOriginal.count) || det.count || null; // 全部 = the photo's count
      if (n){
        setReportCount(n, 'voice');
        picked = `數量 ${n} ${det.countUnit || '個'}`;
      }
    } else if (field === 'seasonings'){
      // 「醬油」「米酒」 add; 「沒有」 = 沒有特別調味 (11/01). (11/17 RA 2)
      // 「不要醬油」 removes only 醬油 (others stay; 沒有特別調味 only when
      // nothing is left); 「不加冰」 (not a seasoning, not one typed under
      // 其他) chooses nothing, so the page asks again
      const NONE = FIELD_DEFAULTS.SEASONING_NONE;
      const cur = seasoningsOf(det);
      const custom = cur.filter(v => v !== NONE && !FIELD_DEFAULTS.SEASONING_OPTIONS.includes(v));
      const intent = VOICE_MATCH.seasoningIntent ? VOICE_MATCH.seasoningIntent(text, { custom }) : null;
      const next = intent ? VOICE_MATCH.applySeasoningIntent(cur, intent, NONE) : null;
      if (next){
        const clean = FIELD_DEFAULTS.cleanSeasonings(next);
        setReportSeasonings(det, clean, 'voice');
        picked = `調味 ${clean.join('、')}`;
      }
    } else {
      const m = VOICE_MATCH.match(text, { category, fields: [field] }).matches
        .find(x => x.field === field && allValues(field, category).includes(x.value));
      if (m){
        setReportField(field, m.value, { source: 'voice' });
        picked = `${FIELD_NAME[field]} ${fieldValueLabel(field, m.value)}`;
      }
    }
    if (!picked && !cmd){
      // (11/13) heard, but no option / command matched (length only, not the words)
      logVoice('voice_unmatched', 'report', { chars: String(text || '').replace(/\s+/g, '').length });
      const heard = String(text || '').replace(/\s+/g, '');
      setReportVoiceMsg(`沒有聽懂,請再說一次,或直接點選卡牌${heard ? `(聽到:${heard.length > 10 ? heard.slice(0, 10) + '…' : heard})` : ''}`, true);
      return;
    }
    if (picked) setReportVoiceMsg(`已選:${picked}`);
    if (cmd === 'more') nextCardGroup('voice');
    else if (cmd === 'next') goReportStep(1, 'voice');
    else if (cmd === 'back') goReportStep(-1, 'voice');
    if (cmd && !picked) setReportVoiceMsg('');
  }
  reportVoiceBtn?.addEventListener('click', () => {
    if (reportRecognition){ logVoice('voice_stopped', 'report', { actor: 'user' }); stopReportListening(); return; }
    if (!selectedReportDet()) return;
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor){ logVoice('voice_failed', 'report', { reason: 'unsupported' }); setReportVoiceMsg('這個瀏覽器不支援語音,請直接點選', true); return; }
    const rec = new Ctor();
    rec.lang = 'zh-TW';
    rec.interimResults = false;
    rec.continuous = false;
    rec.onresult = ev => {
      let text = '';
      for (let i = 0; i < ev.results.length; i++) text += ev.results[i][0].transcript;
      applySpokenOptions(text.trim());
    };
    rec.onerror = ev => {
      logVoice('voice_failed', 'report', { reason: ev.error || 'unknown', task: rec.task });
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') setReportVoiceMsg('沒有麥克風權限,請直接點選', true);
      else if (ev.error === 'no-speech') setReportVoiceMsg('沒有聽到聲音,請再說一次或直接點選', true);
      else if (ev.error !== 'aborted') setReportVoiceMsg('語音辨識失敗,請再說一次或直接點選', true);
    };
    rec.onend = () => {
      if (!rec.loggedEnd){ rec.loggedEnd = true; logVoice('voice_ended', 'report', { task: rec.task }); } // (once per recognition)
      if (reportRecognition === rec) stopReportListening();
    };
    try {
      rec.start();
      rec.task = currentTask;
      logVoice('voice_started', 'report', { actor: 'user' });
      reportRecognition = rec;
      reportVoiceBtn.classList.add('is-listening');
      setReportVoiceMsg('請說出這一題的選項,或「換一組」「下一步」「上一步」');
    } catch (err){
      logVoice('voice_failed', 'report', { reason: 'start-failed' });
      setReportVoiceMsg('語音無法啟動,請直接點選', true);
    }
  });

  /* rename: type a new name (the AI's suggested names were removed 10/21) */
  reportRenameBtn.addEventListener('click', async () => {
    const det = selectedReportDet();
    if (!det || det.loading || reportRenaming) return;
    reportRenaming = true;
    renderReportPanel();
    const wasComplete = isDishComplete(det);
    const nameBefore = det.name;
    const confidenceBefore = det.confidence;
    logEvent('edit_opened', { actor: 'user', target: dishNoOf(det), field: 'name', detail: { what: 'rename' } });
    // typed name only — no AI-suggested names (teacher 10/21)
    openCandidateDialog(det, [], () => {
      reportRenaming = false;
      renderReportPanel();
    }, {
      allowCustom: true,
      loading: false,
      // (round 2) ① homophones ② connectors / position words ③ longest dictionary match
      prepare: text => prepareFoodInput(text, { renaming: true }),
      onConfirm(target, prevCategory, how){
        // (11/27) a whole sentence typed as the name (「醬燒肉塊上有薑絲下方有滷蛋」):
        // the first food is this dish's name (set by the sheet), the others are
        // added foods (like the scenario ones: chips under the photo, each can
        // be opened / deleted)
        const prep = how && how.inputType === 'typed' ? how.prep : null;
        const foods = prep ? prep.foods : [];
        const restFoods = foods.length > 1 ? foods.slice(1) : [];
        const typed = how && how.typed;
        const renamed = target.name !== nameBefore;
        // one attempt for this rename and the foods it added
        const renameAid = renamed || restFoods.length ? nextAttemptId() : null;
        // (round 2) what happened to the typed text (system, not counted)
        if (prep) logFoodPrep(prep, typed, 'rename', { target: dishNoOf(target), attemptId: renameAid, source: 'typed' });
        if (how && how.unchanged) return;
        // the sentence as typed (CSV inputText) when the name is not exactly it
        // (fixed / split); a later plain rename clears it (an added food keeps
        // the text it was typed as)
        if (how && how.inputType === 'typed' && typed && target.onPhoto !== false){
          target.inputText = splitNameConfidence(target.name || '').name !== typed ? typed : undefined;
        }
        if (currentMealMeta && renamed) currentMealMeta.editLog.renameCount += 1;
        if (renamed) logEvent('dish_renamed', {
          actor: 'user', target: dishNoOf(target), field: 'name',
          before: splitNameConfidence(nameBefore || '').name, after: splitNameConfidence(target.name || '').name,
          attemptId: renameAid,
          detail: {
            inputType: (how && how.inputType) || 'picked', // typed a name / picked a candidate
            ...(restFoods.length ? { splitInto: foods.length } : {}),
            ...(prep && prep.changed ? { foodWordsFixed: true } : {}),
            ...(target.category !== prevCategory ? { categoryBefore: prevCategory, categoryAfter: target.category } : {})
          }
        });
        if (renamed && !target.count) target.countable = false; // re-learned from the next calculation
        // a new name may mean another food type (蘋果 → 炒飯): its fields follow
        if (renamed) retypeAfterRename(target, { oldName: splitNameConfidence(nameBefore || '').name });
        // (round 2) 「炒玉米青豆」: 炒 is the cooking of 玉米 (this dish) too —
        // also when 玉米 was already its name (review)
        if (foods[0] && foods[0].cooking) applySplitCooking(target, foods[0].cooking, dishNoOf(target));
        // a category switch (food <-> beverage) swaps the cooking options;
        // drop a cooking method the new list doesn't have
        if (target.category !== prevCategory && target.detail && target.detail.cookingMethod){
          const methods = target.category === 'beverage' ? BEVERAGE_COOKING_METHODS : FOOD_COOKING_METHODS;
          if (!methods.some(m => m.value === target.detail.cookingMethod)){
            target.detail = { ...target.detail, cookingMethod: undefined };
          }
        }
        resolveLabelOverlaps();
        refreshMarkerStates();
        renderReportPanel();
        if (isDishComplete(target)) notifyDishDetailComplete(target, wasComplete ? 'changed' : 'completed');
        else {
          Calorie.forget(target.id); // lost its cooking method: the old figure no longer applies
          markExtraIncomplete(target); // (an added food: 資料不足，未估算)
        }
        if (restFoods.length){
          const added = restFoods.map(f => addReportExtraFood(f.name, {
            // (review) the name kept as it was: no dish_renamed, but the added foods still share one attempt
            source: 'rename-split', typed, attemptId: renameAid, nameKept: !renamed,
            splitFromDish: target.id, splitFromNo: dishNoOf(target), splitCount: foods.length,
            foodWordsFixed: !!(prep && prep.changed), cooking: f.cooking
          }).name);
          renderReportExtraChips();
          updateReportDone();
          // shown on screen: the chips under the photo (when this dish is closed) + this note
          // (shown inline; a toast covered 上一步 / 下一步 on small screens)
          setReportVoiceMsg(`已另外加入：${added.join('、')}（完成這道菜後會出現在照片下方，點開可刪除）`);
        }
      }
    });
    requestAnimationFrame(() => { if (candidateTargetDet === det) candidateCustomInput.focus(); });
  });

  /* Group A rename (10/22): guess the food type again from the new name and
     re-apply its fields. Newly applicable fields that have no value — or
     still hold an untouched preset — get the new type's preset (source
     'default'); fields that no longer apply become null / 'na'. Values the
     user set are kept. The page list follows (det.step is a field name). */
  // opts.oldName: the name before (an old record without foodType: its type
  // is guessed from it); opts.diary: a saved Diary dish (no event, no
  // Page-4 page state on it)
  function retypeAfterRename(det, opts = {}){
    const name = splitNameConfidence(det.name || '').name;
    const category = det.category === 'beverage' ? 'beverage' : 'food';
    const before = det.foodType || FIELD_DEFAULTS.normalizeFoodType(FIELD_DEFAULTS.guessFoodType(opts.oldName || '', category), category);
    const foodType = FIELD_DEFAULTS.normalizeFoodType(FIELD_DEFAULTS.guessFoodType(name, category), category);
    det.foodType = foodType;
    if (opts.diary) delete det.extraFields; else det.extraFields = [];
    const presets = FIELD_DEFAULTS.defaultsFor(name, foodType, category);
    const applicable = FIELD_DEFAULTS.applicableFields(foodType, category);
    const detail = { ...(det.detail || {}) };
    det.fieldSource = det.fieldSource || {};
    ACTIVE_FIELDS.forEach(k => {
      const src = det.fieldSource[k];
      if (!applicable.includes(k)){
        detail[k] = null;
        det.fieldSource[k] = 'na';
      } else if (!detail[k] || src === 'default' || src === 'na'){
        detail[k] = presets[k] || null;
        if (presets[k]) det.fieldSource[k] = 'default'; else delete det.fieldSource[k];
      }
    });
    det.detail = detail;
    applySeasoningsDefault(det); // 調味 follows the new type (fruit / beverage: none)
    if (opts.diary){ delete det.groupOrder; delete det.cardGroup; }
    else { det.groupOrder = {}; det.cardGroup = {}; }
    // another food type: a count the user didn't set (the AI's photo count,
    // a preset) no longer applies — the next calculation decides again
    // whether the dish is countable. A count the user set is kept.
    // (a Diary count edit before 10/22 fix3 left no 'user' source: countEdits says so)
    const userCount = det.fieldSource.count === 'user' || det.countEdits > 0;
    let presetCountNow = false;
    if (foodType !== before && !userCount){
      det.count = null;
      det.countable = false;
      det.countUnit = null;
      delete det.fieldSource.count;
    }
    if (FIELD_DEFAULTS.alwaysCounted(foodType, category)){
      det.countable = true;
      det.countUnit = det.countUnit || '個';
      if (!Number.isInteger(det.count) && !chatMode){ // (12/11 review) the preset count is A-only
        det.count = FIELD_DEFAULTS.DEFAULT_COUNT;
        setFieldSource(det, 'count', 'default');
        presetCountNow = true;
      }
    } else if (det.fieldSource.count === 'default' && !(det.aiOriginal && det.aiOriginal.count)){
      // a preset count of the old type (fruit = 1) means nothing for 炒飯
      det.count = null;
      det.countable = false;
      delete det.fieldSource.count;
    }
    if (!opts.diary) logEvent('default_applied', { actor: 'system', target: dishNoOf(det), detail: { foodType, foodTypeBefore: before, fields: { ...appliedPresets(det, presets), ...(presetCountNow ? { count: det.count } : {}) }, notApplicable: ACTIVE_FIELDS.filter(k => !applicable.includes(k)), reason: 'rename' } });
    if (det.labelEl) renderDetLabel(det.labelEl, det);
  }

  /* delete, with a second confirmation */
  reportDeleteBtn.addEventListener('click', () => {
    if (!selectedReportDet()) return;
    reportDeleteConfirm.hidden = false;
    logUserAction('delete_asked', { target: dishNoOf(selectedReportDet()) }); // (11/13) recorded, not counted
  });
  reportDeleteCancel.addEventListener('click', () => {
    reportDeleteConfirm.hidden = true;
    logEvent('cancel', { actor: 'user', target: dishNoOf(selectedReportDet()), detail: { what: 'delete' } });
  });
  reportDeleteYes.addEventListener('click', () => {
    const det = selectedReportDet();
    reportDeleteConfirm.hidden = true;
    if (!det) return;
    logEvent('dish_deleted', { actor: 'user', target: dishNoOf(det), before: splitNameConfidence(det.name || '').name, after: null, attemptId: nextAttemptId() });
    currentDetections = currentDetections.filter(d => d !== det);
    reportExtraDets = reportExtraDets.filter(d => d !== det);
    // the scenario record keeps the history, marked deleted
    (scenarioState() || { added: [] }).added.forEach(a => { if (a.dishId === det.id) a.deleted = true; });
    if (det.boxEl) det.boxEl.remove();
    if (currentMealMeta) currentMealMeta.editLog.deletedDishes.push({
      name: splitNameConfidence(det.name || '').name,
      source: det.source === 'scenario' || det.source === 'rename-split' ? det.source : det.addedByUser ? 'user' : 'ai',
      aiName: det.aiOriginal ? det.aiOriginal.name : null
    });
    Calorie.forget(det.id);
    // back to picking a dish (selectReportDish also restores the footer / photo size)
    selectReportDish(null);
    renumberMarkers();
    renderReportPanel();
    resolveLabelOverlaps();
    showToast('已刪除這道菜');
  });

  /* add a dish the AI missed: tap the photo where it is */
  function setReportAdding(on){
    reportAddingDish = on;
    reportAddHint.hidden = !on;
    reportAddDishBtn.textContent = on ? '取消新增' : (chatMode ? '+ 整餐/其他' : '+ 新增菜色');
    reportScreenEl.classList.toggle('report-adding', on);
  }
  reportAddDishBtn.addEventListener('click', e => {
    e.stopPropagation();
    if (reportActive && chatMode){ toggleChatMeal(); return; }
    if (reportActive && reportAddingDish) logEvent('cancel', { actor: 'user', detail: { what: 'add-dish' } });
    if (reportActive) setReportAdding(!reportAddingDish);
  });
  recognizeWrap.addEventListener('click', e => {
    if (!reportActive || !reportAddingDish || e.target.closest('button')) return;
    const r = photoRect();
    const v = recognizeWrap.getBoundingClientRect();
    if (e.clientX < Math.max(r.left, v.left) || e.clientX > Math.min(r.right, v.right)
        || e.clientY < Math.max(r.top, v.top) || e.clientY > Math.min(r.bottom, v.bottom)) return;
    const p = clientToPct(e.clientX, e.clientY);
    setReportAdding(false);
    addReportDishAt(p.x, p.y);
  });

  async function addReportDishAt(cx, cy){
    const w = MANUAL_BOX_DEFAULT_SIZE;
    const h = MANUAL_BOX_DEFAULT_SIZE;
    const det = {
      id: `added${Date.now()}`,
      // crop box centered on the tap (kept inside the photo)
      x: Math.max(0, Math.min(100 - w, cx - w / 2)),
      y: Math.max(0, Math.min(100 - h, cy - h / 2)),
      w, h,
      tapPoint: { x: cx, y: cy },
      addedByUser: true,
      name: null,
      confidence: null,
      category: 'food',
      loading: true,
      confirmState: 'pending',
      detail: {}
    };
    currentDetections.push(det);
    renderOneDetection(det, currentDetections.length - 1);
    renumberMarkers();
    logEvent('dish_added', { actor: 'user', target: dishNoOf(det), after: { tapPoint: { x: Math.round(cx * 10) / 10, y: Math.round(cy * 10) / 10 } }, attemptId: nextAttemptId() });
    logReportSelect(det, 'system', 'added');
    selectReportDish(det.id);
    resolveLabelOverlaps();

    const candidates = await fetchCandidatesForDet(det);
    if (!currentDetections.includes(det)) return; // deleted while recognizing
    det.loading = false;
    if (det.dotEl) det.dotEl.classList.remove('loading');
    if (candidates.length){
      const top = candidates[0];
      det.name = `${top.name}(${top.confidence}%)`;
      det.confidence = top.confidence;
      det.category = top.category === 'beverage' ? 'beverage' : 'food';
    } else {
      det.name = '沒認出來,請改菜名';
    }
    renderDetLabel(det.labelEl, det);
    resolveLabelOverlaps();
    refreshMarkerStates();
    if (reportSelectedId === det.id) renderReportPanel();
    else updateReportDone();
  }

  /* done: every dish filled -> the scenario questions (11/01; 2 since 11/27) -> save
     (with group) -> Diary */
  reportDoneBtn.addEventListener('click', () => {
    if (reportDoneBtn.disabled || isSavingMeal || reportScenarioOn) return;
    logEvent('finish_pressed', { actor: 'user' });
    showReportScenario();
  });

  /* The scenario block (12/11: ALL groups, same block). 「第 n / 2 題」 and
     the exact question.
     Question 1 (asked at the START, before filling in / chatting): the user
     taps a dish (its marker, or the list under the question) -> 「這道菜下面
     有什麼？」 box (typed or 🎤) -> 送出 -> the foods, split like A's food box,
     become dishes off the photo, each remembering the dish it is under
     (underDish). 「都沒有」, or 「沒有了，下一步」 once something was added.
     Question 2 (after 「完成」): 「有，補充食物」 -> the food box; 「沒有，完成」. */
  const scenarioDishList = document.getElementById('scenarioDishList');
  const scenarioListHint = document.getElementById('scenarioListHint');
  const scenarioChips = document.getElementById('scenarioChips');
  const reportScenarioInputLabel = document.getElementById('reportScenarioInputLabel');
  const reportScenarioMic = document.getElementById('reportScenarioMic');
  const scenarioBackBtn = document.getElementById('scenarioBackBtn');
  var scenarioUnderDet = null; // question 1: the dish picked (var: read by refreshMarkerStates)
  const circledNo = n => (n >= 1 && n <= 20 ? String.fromCharCode(0x245f + n) : `(${n})`);
  function scenarioAddedNow(no){
    const st = scenarioState();
    return st ? st.added.filter(a => (no == null || a.no === no) && !a.deleted) : [];
  }
  function showReportScenario(again){
    const st = scenarioState();
    if (!st || !reportScenario) return;
    const no = st.next;
    reportScenarioOn = true;
    if (chatMode){ stopChatListening(); renderChatSuggestions([]); }
    reportEmptyHint.textContent = REPORT_EMPTY_HINT;
    reportScreenEl.classList.add('report-scenario-on');
    reportScenario.hidden = false;
    reportScenarioNoEl.textContent = `第 ${no} / ${SCENARIO_PROMPTS.length} 題`;
    reportScenarioQ.textContent = SCENARIO_PROMPTS[no - 1];
    const hadText = st.answers.some(a => a.no === no && a.answer === 'text');
    if (scenarioBackBtn) scenarioBackBtn.hidden = no === 1;
    closeScenarioChipEdit();
    if (no === 1){
      reportScenarioYes.hidden = true;
      reportScenarioNone.textContent = scenarioAddedNow(1).length ? '沒有了，下一步' : '都沒有';
    } else {
      reportScenarioYes.hidden = false;
      reportScenarioYes.textContent = '有，補充食物';
      reportScenarioNone.textContent = hadText ? '完成' : '沒有，完成';
    }
    if (!again){
      scenarioVoiceUsed = false;
      scenarioUnderDet = null;
      reportScenarioInputRow.hidden = true;
      reportScenarioInput.value = '';
      setScenarioMsg('');
    }
    renderScenarioInputLabel();
    renderScenarioDishList();
    renderScenarioChips();
    reportScenarioYes.disabled = reportScenarioNone.disabled = isSavingMeal;
    // each question's prompt event once (a question shown again is the same question)
    st.shown = st.shown || [];
    if (!st.shown.includes(no)){ st.shown.push(no); logScenarioShown(no); }
    renderReportExtraChips();
    refreshMarkerStates();
    sizeReportPhotoSlot();
  }
  function setScenarioMsg(text){
    if (!reportScenarioAdded) return;
    reportScenarioAdded.textContent = text || '';
    reportScenarioAdded.hidden = !text;
  }
  function renderScenarioInputLabel(){
    const st = scenarioState();
    if (!reportScenarioInputLabel || !st) return;
    if (st.next === 1 && scenarioUnderDet){
      const no = dishNoOf(scenarioUnderDet);
      reportScenarioInputLabel.textContent = `${circledNo(no)} ${splitNameConfidence(scenarioUnderDet.name || '').name}：這道菜下面有什麼？`;
      reportScenarioInput.placeholder = '這道菜下面有什麼？';
      reportScenarioInput.setAttribute('aria-label', '這道菜下面有什麼？');
    } else {
      reportScenarioInputLabel.textContent = '';
      reportScenarioInput.placeholder = '請輸入要補充的食物';
      reportScenarioInput.setAttribute('aria-label', '請輸入要補充的食物');
    }
    reportScenarioInputLabel.hidden = !reportScenarioInputLabel.textContent;
  }
  // question 1: the photo's dishes as buttons (「① 醬燒肉塊」), same as tapping the marker
  function renderScenarioDishList(){
    if (!scenarioDishList) return;
    const st = scenarioState();
    scenarioDishList.textContent = '';
    // question 1: the photo's dishes; question 2 (12/11): every dish, to go back and change it
    const list = !st ? [] : st.next === 1 ? currentDetections.filter(d => !d.loading) : currentDetections.concat(extraDets()).filter(d => !d.loading);
    list.forEach(det => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'scenario-dish-btn';
      b.dataset.id = det.id;
      b.classList.toggle('is-active', det === scenarioUnderDet);
      b.setAttribute('aria-pressed', String(det === scenarioUnderDet));
      b.textContent = `${det.onPhoto === false ? `＋${dishNoOf(det)}.` : circledNo(dishNoOf(det))} ${splitNameConfidence(det.name || '').name}`;
      scenarioDishList.appendChild(b);
    });
    scenarioDishList.hidden = !list.length;
    if (scenarioListHint){
      scenarioListHint.textContent = !list.length ? '' : st.next === 1 ? '也可以點下面的菜名：' : '要修改哪一道菜？點照片上或下面的菜名：';
      scenarioListHint.hidden = !list.length;
    }
  }
  // the foods added so far: 「＋薑絲（在 ① 醬燒肉塊下面）」
  function scenarioChipText(a){
    const all = currentDetections.concat(extraDets());
    const d = all.find(x => x.id === a.dishId);
    const name = d ? splitNameConfidence(d.name || '').name : a.name;
    let where = '';
    if (a.underDishId){
      const u = currentDetections.find(x => x.id === a.underDishId);
      where = u ? `（在 ${circledNo(dishNoOf(u))} ${splitNameConfidence(u.name || '').name}下面）` : `（在 ${a.underDishName || '已刪除的菜'}下面）`;
    }
    return `＋${name}${d ? gramsText(d) : ''}${where}`;
  }
  function renderScenarioChips(){
    if (!scenarioChips) return;
    const st = scenarioState();
    scenarioChips.textContent = '';
    // question 1: its own foods; question 2: every food added (12/11 stage 2)
    const list = st ? scenarioAddedNow(st.next === 1 ? 1 : null) : [];
    list.forEach(a => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'scenario-chip';
      chip.dataset.id = a.dishId;
      chip.textContent = scenarioChipText(a);
      scenarioChips.appendChild(chip);
    });
    scenarioChips.hidden = !list.length;
  }
  function onScenarioDishTap(det, via){
    const st = scenarioState();
    if (!st || !det || isSavingMeal || scenarioFoodBusy || scenarioTapTooSoon()) return;
    if (st.next !== 1){ scenarioEditDish(det, via); return; }
    if (scenarioUnderDet !== det){
      scenarioUnderDet = det;
      // (12/11) recorded + counted 1 (tapping a dish)
      logEvent('scenario_under_dish_selected', { actor: 'user', target: dishNoOf(det), detail: { no: 1, via } });
      reportScenarioInput.value = '';
      scenarioVoiceUsed = false;
    }
    reportScenarioInputRow.hidden = false;
    setScenarioMsg('');
    renderScenarioInputLabel();
    renderScenarioDishList();
    refreshMarkerStates();
    sizeReportPhotoSlot();
    reportScenarioInput.focus();
  }
  scenarioDishList?.addEventListener('click', e => {
    const b = e.target.closest('.scenario-dish-btn');
    const det = b && currentDetections.concat(extraDets()).find(d => d.id === b.dataset.id);
    if (det) onScenarioDishTap(det, 'list');
  });
  /* 「＋香蕉」 chips under the photo for the foods added off the photo. A: a
     tap opens that dish's pages (edit / delete, 數量 too); B/C (12/11): the
     chat's dish list — a tap selects it, like its marker. During question 2
     (A) it leaves the question (no answer recorded); the next 「完成」 goes on
     with the same question. */
  function renderReportExtraChips(){
    if (!reportExtraChips) return;
    const list = reportActive ? extraDets() : [];
    const show = reportActive && list.length > 0 && !reportScenarioOn && (chatMode || !reportSelectedId);
    reportExtraChips.hidden = !show;
    reportExtraChips.textContent = '';
    if (!show) return;
    list.forEach(det => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'report-extra-chip';
      const done = chatMode ? !!det.chatDescribed : isDishReviewed(det);
      chip.classList.toggle('is-done', done);
      chip.classList.toggle('is-active', chatMode && det.id === reportSelectedId);
      chip.dataset.id = det.id;
      chip.textContent = `${chatMode ? `${dishNoOf(det)}. ` : '＋'}${splitNameConfidence(det.name || '').name}${gramsText(det)}`;
      // same states as the photo markers: hollow = not finished, green + ✓ = 完成這道菜 (A) / described (B/C)
      chip.setAttribute('aria-label', `補充的菜:${splitNameConfidence(det.name || '').name}(${done ? '已完成' : '還沒填完'},點一下${chatMode ? '選取' : '修改'})`);
      reportExtraChips.appendChild(chip);
    });
  }
  reportExtraChips?.addEventListener('click', e => {
    const chip = e.target.closest('.report-extra-chip');
    const det = chip && extraDets().find(d => d.id === chip.dataset.id);
    // (review) not while a typed food is being checked (it would be dropped)
    if (!det || isSavingMeal || scenarioFoodBusy) return;
    if (chatMode){
      if (chatBusy) return;
      toggleChatDish(det, 'extra-chip');
      renderReportExtraChips();
      return;
    }
    if (reportScenarioOn){
      hideReportScenario();
      reportEmptyHint.textContent = '修改完請再按下方的「完成」';
    }
    logReportSelect(det, 'user', 'extra-chip');
    selectReportDish(det.id);
  });
  function hideReportScenario(){
    reportScenarioOn = false;
    scenarioUnderDet = null;
    stopScenarioListening();
    reportScreenEl.classList.remove('report-scenario-on');
    if (reportScenario) reportScenario.hidden = true;
    renderReportExtraChips();
    if (reportActive){ refreshMarkerStates(); sizeReportPhotoSlot(); }
  }
  /* (12/11) question 2: go back and change any dish (marker or list).
     A: that dish's pages open; closing it (完成這道菜 / delete) comes back to
     question 2. B/C: the dish is selected in the chat — 「完成」 asks
     question 2 again. Recorded (scenario_edit_dish_opened), not counted:
     the tap itself is the counted item_selected, as anywhere else. */
  var scenarioReturnTo2 = false;
  function scenarioEditDish(det, via){
    const st = scenarioState();
    logUserAction('scenario_edit_dish_opened', { target: dishNoOf(det), detail: { no: st ? st.next : null, via } });
    hideReportScenario();
    if (chatMode){
      if (reportSelectedId !== det.id) toggleChatDish(det, 'scenario');
      else updateChatSelection();
      renderReportExtraChips();
      requestAnimationFrame(sizeChatInput);
      return;
    }
    scenarioReturnTo2 = true;
    // (方案①) an added food opened here gets every page (烹調, 調味 …), like any dish
    if (det.onPhoto === false && det.source === 'scenario') det.allSteps = true;
    logReportSelect(det, 'user', 'scenario');
    selectReportDish(det.id);
  }
  // 上一步 on question 2: A -> the last dish's last page; B/C -> the chat
  scenarioBackBtn?.addEventListener('click', () => {
    const st = scenarioState();
    if (!st || st.next === 1 || isSavingMeal || scenarioFoodBusy || scenarioTapTooSoon()) return;
    if (chatMode){
      logUserAction('scenario_back', { detail: { no: st.next, to: 'chat' } }); // recorded, not counted (like step_back)
      hideReportScenario();
      requestAnimationFrame(sizeChatInput);
      return;
    }
    const all = requiredReportDets().filter(d => !d.loading);
    const last = all[all.length - 1];
    logUserAction('scenario_back', { target: last ? dishNoOf(last) : null, detail: { no: st.next, to: last ? 'dish' : 'dishes' } });
    hideReportScenario();
    if (!last){ updateReportDone(); return; }
    scenarioReturnTo2 = true;
    logEvent('edit_opened', { actor: 'system', target: dishNoOf(last), detail: { what: 'fields' } });
    selectReportDish(last.id);
    const steps = reportSteps(last);
    last.step = steps[steps.length - 1];
    renderReportStep(last);
    sizeReportPhotoSlot();
  });
  /* the added-food chips (both questions): a tap opens 修改 (the name, grams
     too: 「薑絲5克」) / 刪除 / 取消 */
  const scenarioChipEdit = document.getElementById('scenarioChipEdit');
  const scenarioChipInput = document.getElementById('scenarioChipInput');
  var scenarioChipDet = null;
  function closeScenarioChipEdit(){
    scenarioChipDet = null;
    if (scenarioChipEdit) scenarioChipEdit.hidden = true;
    if (scenarioChips) scenarioChips.querySelectorAll('.scenario-chip').forEach(c => c.classList.remove('is-active'));
  }
  scenarioChips?.addEventListener('click', e => {
    const chip = e.target.closest('.scenario-chip');
    const det = chip && extraDets().find(d => d.id === chip.dataset.id);
    if (!det || isSavingMeal || scenarioFoodBusy) return;
    if (scenarioChipDet === det){ closeScenarioChipEdit(); sizeReportPhotoSlot(); return; }
    closeScenarioChipEdit();
    scenarioChipDet = det;
    chip.classList.add('is-active');
    logUserAction('scenario_food_opened', { target: dishNoOf(det), detail: { no: det.scenarioNo || null } }); // recorded, not counted
    const g = Number.isInteger((det.detail || {}).portionGrams) ? `${det.detail.portionGrams}克` : '';
    scenarioChipInput.value = `${splitNameConfidence(det.name || '').name}${g}`;
    scenarioChipEdit.hidden = false;
    sizeReportPhotoSlot();
    scenarioChipInput.focus();
  });
  document.getElementById('scenarioChipCancel')?.addEventListener('click', () => {
    if (scenarioChipDet) logUserAction('cancel', { target: dishNoOf(scenarioChipDet), detail: { what: 'scenario-food' } });
    closeScenarioChipEdit();
    sizeReportPhotoSlot();
  });
  // calories of an added food after its name / grams changed
  function recalcExtraFood(det, wasComplete){
    if (chatMode){
      if (det.countable && !det.countConfirmed) Calorie.markNeedsCount(det.id, det.countUnit);
      else if ((det.detail || {}).size || Number.isInteger((det.detail || {}).portionGrams)) notifyDishDetailComplete(det, det.kcalStarted ? 'changed' : 'completed');
      det.kcalStarted = true;
      renderChatTotal();
      return;
    }
    if (isDishComplete(det)) notifyDishDetailComplete(det, wasComplete ? 'changed' : 'completed');
    else { Calorie.forget(det.id); markExtraIncomplete(det); }
    updateReportDone();
  }
  function saveScenarioChip(){
    const det = scenarioChipDet;
    const typed = scenarioChipInput.value.trim().slice(0, 30);
    if (!det || !typed || isSavingMeal || scenarioFoodBusy) return;
    const parsed = FIELD_DEFAULTS.parseGrams(typed);
    const name = (parsed.name || '').trim().slice(0, 30);
    const oldName = splitNameConfidence(det.name || '').name;
    const oldGrams = Number.isInteger((det.detail || {}).portionGrams) ? det.detail.portionGrams : null;
    // (review) the box starts with the grams in it: no amount left = the grams removed
    const grams = Number.isInteger(parsed.grams) ? parsed.grams : null;
    if (!name || (name === oldName && grams === oldGrams)){ closeScenarioChipEdit(); sizeReportPhotoSlot(); return; }
    const wasComplete = isDishComplete(det);
    logEvent('scenario_food_edited', { actor: 'user', target: dishNoOf(det), field: 'name', before: oldName, after: name, attemptId: nextAttemptId(),
      detail: { no: det.scenarioNo || null, inputType: 'typed', ...(grams !== oldGrams ? { portionGramsBefore: oldGrams, portionGramsAfter: grams } : {}) } });
    if (name !== oldName){
      det.name = name;
      if (currentMealMeta) currentMealMeta.editLog.renameCount += 1;
      if (!det.count) det.countable = false; // re-learned from the next calculation
      retypeAfterRename(det, { oldName });
    }
    if (grams !== oldGrams){
      det.detail = { ...(det.detail || {}), portionGrams: grams };
      if (grams === null){ delete det.detail.portionGrams; if (det.fieldSource) delete det.fieldSource.portionGrams; }
      else setFieldSource(det, 'portionGrams', 'user');
    }
    if (typed !== name) det.inputText = typed;
    closeScenarioChipEdit();
    recalcExtraFood(det, wasComplete);
    setScenarioMsg(`已修改：${oldName} → ${name}${gramsText(det)}`);
    showReportScenario(true);
  }
  document.getElementById('scenarioChipSave')?.addEventListener('click', saveScenarioChip);
  scenarioChipInput?.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing){ e.preventDefault(); saveScenarioChip(); } });
  document.getElementById('scenarioChipDelete')?.addEventListener('click', () => {
    const det = scenarioChipDet;
    if (!det || isSavingMeal || scenarioFoodBusy) return;
    const name = splitNameConfidence(det.name || '').name;
    logEvent('scenario_food_deleted', { actor: 'user', target: dishNoOf(det), before: name, after: null, attemptId: nextAttemptId(), detail: { no: det.scenarioNo || null } });
    if (chatMode) chatExtraDets = chatExtraDets.filter(d => d !== det);
    else reportExtraDets = reportExtraDets.filter(d => d !== det);
    (scenarioState() || { added: [] }).added.forEach(a => { if (a.dishId === det.id) a.deleted = true; });
    if (currentMealMeta) currentMealMeta.editLog.deletedDishes.push({ name, source: det.source || 'scenario', aiName: null });
    Calorie.forget(det.id);
    if (reportSelectedId === det.id){ reportSelectedId = null; if (chatMode) updateChatSelection(); }
    closeScenarioChipEdit();
    setScenarioMsg(`已刪除：${name}`);
    showReportScenario(true);
    if (chatMode) renderChatTotal(); else updateReportDone();
  });
  // question 1 answered: A picks dishes, B/C start the chat
  function endScenarioQ1(){
    hideReportScenario();
    if (chatMode){
      postChatOpening();
      requestAnimationFrame(sizeChatInput);
    } else updateReportDone();
  }
  reportScenarioNone?.addEventListener('click', () => {
    const st = scenarioState();
    if (!st || isSavingMeal || scenarioFoodBusy || scenarioTapTooSoon()) return;
    // a food was already added on this question: still a 'text' answer (as in B/C);
    // (review) a food added on question 1 and then deleted again: 'none', as the button says
    const hadText = st.answers.some(a => a.no === st.next && a.answer === 'text') && (st.next !== 1 || scenarioAddedNow(1).length > 0);
    const no = st.next;
    recordScenarioAnswer(no, hadText ? 'text' : 'none', hadText ? { closedBy: 'button' } : null, 'button');
    st.next += 1;
    if (no === 1){ endScenarioQ1(); return; }
    if (st.next > SCENARIO_PROMPTS.length){ if (chatMode) finishChatMeal(); else finishReportMeal(); }
    else showReportScenario();
  });
  reportScenarioYes?.addEventListener('click', () => {
    const st = scenarioState();
    if (!st || isSavingMeal || scenarioTapTooSoon()) return;
    // question 2: type the food to add (not an answer until it is sent)
    logUserAction('scenario_input_opened', { detail: { no: st.next } }); // (11/13) recorded, not counted
    reportScenarioInputRow.hidden = false;
    renderScenarioInputLabel();
    reportScenarioInput.focus();
    sizeReportPhotoSlot();
  });
  // 🎤 for the food box: fills it, the user sends (like the chat's mic)
  var scenarioRecognition = null;
  var scenarioVoiceUsed = false;
  function stopScenarioListening(){
    if (scenarioRecognition){ try { scenarioRecognition.abort(); } catch (err){ /* ended */ } }
    scenarioRecognition = null;
    reportScenarioMic?.classList.remove('is-listening');
  }
  reportScenarioMic?.addEventListener('click', () => {
    if (scenarioRecognition){ logVoice('voice_stopped', 'scenario', { actor: 'user' }); stopScenarioListening(); return; }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor){ logVoice('voice_failed', 'scenario', { reason: 'unsupported' }); setScenarioMsg('這個瀏覽器不支援語音輸入，請直接打字'); return; }
    const rec = new Ctor();
    rec.lang = 'zh-TW';
    rec.interimResults = true;
    rec.continuous = false;
    const base = reportScenarioInput.value ? `${reportScenarioInput.value.trim()} ` : '';
    rec.onresult = ev => {
      let text = '';
      for (let i = 0; i < ev.results.length; i++) text += ev.results[i][0].transcript;
      reportScenarioInput.value = (base + text).slice(0, 30);
      scenarioVoiceUsed = true;
    };
    rec.onerror = ev => {
      logVoice('voice_failed', 'scenario', { reason: ev.error || 'unknown', task: rec.task });
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') setScenarioMsg('沒有麥克風權限，請直接打字');
      else if (ev.error !== 'aborted' && ev.error !== 'no-speech') setScenarioMsg('語音辨識失敗，請再試一次或直接打字');
    };
    rec.onend = () => {
      if (!rec.loggedEnd){ rec.loggedEnd = true; logVoice('voice_ended', 'scenario', { chars: reportScenarioInput.value.length, task: rec.task }); }
      if (scenarioRecognition === rec) stopScenarioListening();
      reportScenarioInput.focus();
    };
    try {
      rec.start();
      rec.task = currentTask;
      logVoice('voice_started', 'scenario', { actor: 'user' });
      scenarioRecognition = rec;
      reportScenarioMic.classList.add('is-listening');
    } catch (err){
      logVoice('voice_failed', 'scenario', { reason: 'start-failed' });
      setScenarioMsg('語音無法啟動，請直接打字');
    }
  });
  /* One added food, off the photo (A): a scenario answer, or (11/27) the
     other foods of a rename typed as a whole sentence. Same rules for both:
     food type guessed from the name, presets, grams, fruit count, a system
     dish_added, calories. -> the new det */
  function addReportExtraFood(piece, o){
    const parsed = FIELD_DEFAULTS.parseGrams(piece);
    const name = parsed.name.slice(0, 30);
    const grams = parsed.grams;
    const list = extraDets(); // (12/11) B/C: question 1 / 2 foods join the chat's dishes
    const det = {
      id: `scn${Date.now()}_${list.length}`,
      name, confidence: null, category: 'food',
      detail: {}, notes: [], onPhoto: false, source: o.source,
      ...(o.scenarioNo ? { scenarioNo: o.scenarioNo } : {}),
      // (12/11) question 1: the dish this food is under (its number then + id)
      ...(o.underDet ? { underDish: dishNoOf(o.underDet), underDishId: o.underDet.id, underDishName: splitNameConfidence(o.underDet.name || '').name } : {}),
      ...(o.splitFromDish ? { splitFromDish: o.splitFromDish, splitFromNo: o.splitFromNo } : {}),
      ...(name !== o.typed ? { inputText: o.typed } : {}) // the whole text as typed
    };
    det.foodType = FIELD_DEFAULTS.guessFoodType(name, 'food');
    if (chatMode) det.aiOriginal = { name, confidence: null };
    list.push(det);
    const target = currentDetections.length + list.length;
    applyFieldDefaults(det, target, o.source === 'scenario' ? 'scenario' : 'rename-split');
    if (Number.isInteger(grams)){
      det.detail = { ...(det.detail || {}), portionGrams: grams };
      setFieldSource(det, 'portionGrams', 'user');
    }
    // (round 2) a cooking word split off the text (「炒玉米青豆紅蘿蔔」): its
    // cooking method is this food's preset (like a cooking word in a name)
    applySplitCooking(det, o.cooking, target);
    // fruit starts at DEFAULT_COUNT, as on Page 4 (待老師確認) — A only (B/C: the count the user says)
    if (!chatMode && FIELD_DEFAULTS.alwaysCounted(det.foodType, det.category) && !Number.isInteger(det.count)){
      det.count = FIELD_DEFAULTS.DEFAULT_COUNT;
      setFieldSource(det, 'count', 'default');
      logEvent('default_applied', { actor: 'system', target, detail: { foodType: det.foodType, fields: { count: det.count }, reason: 'default-count' } });
    }
    if (currentMealMeta) currentMealMeta.editLog.addedDishes.push({ name, source: o.source });
    // the dish itself (system — the user's action is the answer / rename it came from)
    logEvent('dish_added', { actor: 'system', target, after: name, attemptId: o.attemptId,
      detail: { via: o.source === 'scenario' ? 'scenario' : 'rename-split', ...(o.scenarioNo ? { scenarioNo: o.scenarioNo } : {}),
        ...(o.splitFromDish ? { renamedDish: o.splitFromNo } : {}), ...(o.nameKept ? { nameKept: true } : {}),
        ...(Number.isInteger(grams) ? { portionGrams: grams } : {}), ...(o.foodWordsFixed ? { foodWordsFixed: true } : {}), ...(o.splitCount > 1 ? { splitFrom: o.splitCount } : {}),
        ...(det.underDishId ? { underDish: det.underDish } : {}) } });
    if (chatMode){
      // B/C: like a dish added in the chat — a countable one waits for the
      // count the user ate, otherwise the presets' size gives calories
      if (det.countable && !det.countConfirmed) Calorie.markNeedsCount(det.id, det.countUnit);
      else if (det.detail.size || Number.isInteger(det.detail.portionGrams)){ notifyDishDetailComplete(det, 'completed'); det.kcalStarted = true; }
      renderChatTotal();
      return { det, name, grams };
    }
    // calories from the presets, like any dish (a per-piece item may stay 待補數量)
    if (isDishComplete(det)) notifyDishDetailComplete(det, 'completed');
    // still missing a field: 資料不足，未估算 — nothing is guessed
    else markExtraIncomplete(det);
    return { det, name, grams };
  }
  /* (round 2) The cooking word in front of split foods (炒 of 炒玉米青豆紅蘿蔔)
     -> each food's cooking method, as a preset (source 'default', like a
     cooking word in a dish name); only where the type has 烹調方式 and the
     user has not chosen one. default_applied reason 'split-cooking'. */
  function applySplitCooking(det, word, target){
    if (!word) return;
    const method = FIELD_DEFAULTS.cookingFromName(word, det.category === 'beverage' ? 'beverage' : 'food');
    if (!method || !dishFields(det).includes('cookingMethod')) return;
    if (det.fieldSource && det.fieldSource.cookingMethod === 'user') return;
    if (det.detail && det.detail.cookingMethod === method) return; // already that (no extra event)
    if (!FOOD_COOKING_METHODS.some(m => m.value === method)) return;
    det.detail = { ...(det.detail || {}), cookingMethod: method };
    setFieldSource(det, 'cookingMethod', 'default');
    logEvent('default_applied', { actor: 'system', target, detail: { foodType: det.foodType, fields: { cookingMethod: method }, reason: 'split-cooking', cookingWord: word } });
  }
  let scenarioFoodBusy = false;
  async function submitScenarioFood(){
    const st = scenarioState();
    const typed = reportScenarioInput ? reportScenarioInput.value.trim().slice(0, 30) : '';
    if (!st || !typed || isSavingMeal || scenarioFoodBusy) return;
    const no = st.next;
    // (12/11) question 1: the food is under the dish picked (still on the photo)
    const under = no === 1 ? scenarioUnderDet : null;
    if (no === 1 && (!under || !currentDetections.includes(under))){ setScenarioMsg('請先點選照片中的菜'); return; }
    const voiceUsed = scenarioVoiceUsed;
    // (11/17) food homophones (殭屍 → 薑絲; this box holds food names, so 輕鬆 → 青蔥
    // too), (11/27) then by pinyin on the server (鄉間 → 香煎), and a gram amount
    // (「鴨肉180克」 -> 鴨肉 + portionGrams 180); the typed text is kept
    // (inputText) when it was changed
    scenarioFoodBusy = true;
    stopScenarioListening();
    const scenarioCtrls = [reportScenarioInput, document.getElementById('reportScenarioSubmit'), reportScenarioYes, reportScenarioNone, reportScenarioMic, scenarioBackBtn];
    scenarioCtrls.forEach(el => { if (el) el.disabled = true; });
    let food;
    // (round 2) ① homophones ② connectors / position words ③ longest dictionary match
    try { food = await prepareFoodInput(typed); }
    finally {
      scenarioFoodBusy = false;
      scenarioCtrls.forEach(el => { if (el) el.disabled = isSavingMeal; });
    }
    // the question moved on / the meal was left while the server answered
    if (scenarioState() !== st || st.next !== no || !reportScenarioOn || isSavingMeal) return;
    if (under && !currentDetections.includes(under)) return;
    // (11/17) several foods in one send (「薑絲5克以及青蔥」, 11/27 also 「…上有…下方有…」
    // and 「炒玉米青豆紅蘿蔔」): one added food each, each with its own grams.
    // Still ONE answer and ONE attempt (the counting is unchanged); one system dish_added per food.
    const pieces = food.foods;
    const split = pieces.length > 1;
    const aid = nextAttemptId();
    logFoodPrep(food, typed, 'scenario', { attemptId: aid, source: voiceUsed ? 'voice' : 'typed' });
    const items = [];
    // (12/20) question 1: a food already added under THIS dish (same name after
    // the homophone fix; case / spaces / full-width ignored) is not added again.
    // Other dishes may hold the same food. Skipped silently: no message, input
    // cleared, still ONE answer / ONE attempt; only a system event is added.
    const sameFood = s => String(s || '').normalize('NFKC').toLowerCase().replace(/\s+/g, '');
    const seenUnder = new Set(under ? extraDets().filter(d => d.underDishId === under.id).map(d => sameFood(d.name)) : []);
    pieces.forEach(f => {
      if (under){
        const key = sameFood(FIELD_DEFAULTS.parseGrams(f.name).name.slice(0, 30));
        if (key && seenUnder.has(key)){
          logEvent('food_duplicate_skipped', { actor: 'system', attemptId: aid, detail: { name: FIELD_DEFAULTS.parseGrams(f.name).name.slice(0, 30), underDish: dishNoOf(under), scenarioNo: no } });
          return;
        }
        if (key) seenUnder.add(key);
      }
      const { det, name, grams } = addReportExtraFood(f.name, { source: 'scenario', scenarioNo: no, typed, attemptId: aid, foodWordsFixed: food.changed, splitCount: pieces.length, cooking: f.cooking, underDet: under });
      const extraInfo = { ...(under ? { underDish: det.underDish, underDishId: det.underDishId, underDishName: det.underDishName } : {}), ...(name !== typed ? { text: typed } : {}), ...(food.changed ? { foodWordFixes: food.fixes } : {}), ...(Number.isInteger(grams) ? { portionGrams: grams } : {}) };
      st.added.push({ no, name, dishId: det.id, ...extraInfo });
      items.push({ name, ...(Number.isInteger(grams) ? { portionGrams: grams } : {}) });
    });
    // one answer for this send (input 'typed' = 2, as before)
    recordScenarioAnswer(no, 'text', {
      added: items.map(x => x.name).join('、'),
      ...(items.map(x => x.name).join('、') !== typed ? { text: typed } : {}),
      ...(food.changed ? { foodWordFixes: food.fixes } : {}),
      ...(split ? { items } : items[0] && items[0].portionGrams ? { portionGrams: items[0].portionGrams } : {}),
      ...(under ? { underDish: dishNoOf(under) } : {})
    }, 'typed', aid, voiceUsed ? 'voice' : 'typed');
    scenarioVoiceUsed = false;
    reportScenarioInput.value = '';
    if (no === 1){
      // stays on question 1: tap another dish to add more, or 「沒有了，下一步」
      setScenarioMsg(items.length ? `已補上：${items.map(x => x.name).join('、')}` : '');
      scenarioUnderDet = null;
      reportScenarioInputRow.hidden = true;
      showReportScenario(true);
      if (chatMode) updateChatSelection();
      else updateReportDone();
      return;
    }
    // (12/11) the last question too stays on screen after a food is sent:
    // check the chips, then 「完成」 (all groups; was: saved at once in A)
    setScenarioMsg(`已補上：${items.map(x => x.name).join('、')}`);
    reportScenarioInputRow.hidden = true;
    showReportScenario(true);
    if (chatMode) renderReportExtraChips();
    else updateReportDone();
  }
  document.getElementById('reportScenarioSubmit')?.addEventListener('click', submitScenarioFood);
  reportScenarioInput?.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.isComposing){ e.preventDefault(); submitScenarioFood(); }
  });
  async function finishReportMeal(){
    if (isSavingMeal) return;
    logFinalConfirmed();
    isSavingMeal = true;
    reportScenarioYes.disabled = reportScenarioNone.disabled = true;
    try {
      const all = currentDetections.concat(reportExtraDets);
      await Calorie.settle(all.map(d => d.id)); // don't save a half-calculated meal
      await saveCurrentMeal({ extraDets: reportExtraDets.slice(), recordExtra: { scenario: scenarioRecord() } });
    } finally {
      isSavingMeal = false;
      exitReportMode();
    }
  }

  reportNextDishBtn.addEventListener('click', () => {
    if (stepTapTooSoon()) return; // (the 2nd tap of a double tap on 完成這道菜)
    stepTappedAt = performance.now();
    const next = nextUnfilledReportDet();
    if (next){
      logReportSelect(next, 'user', 'next');
      selectReportDish(next.id);
      reportPanel.scrollTop = 0; // start the next dish at its first field
    }
  });

  reportCameraBtn.addEventListener('click', () => {
    // (audit 11/17) presets are not the user's input: only a value the user set,
    // a renamed / deleted / added dish, an added food or a chat message counts
    const userTouched = d => Object.values(d.fieldSource || {}).includes('user') || !!d.userReviewed || (d.countEdits || 0) > 0;
    const started = currentDetections.some(userTouched) || reportExtraDets.length > 0
      || (currentMealMeta && (currentMealMeta.editLog.renameCount > 0 || currentMealMeta.editLog.deletedDishes.length > 0))
      || currentDetections.some(d => d.addedByUser)
      || (chatMode && chatMessages.some(m => m.role === 'user'));
    if (started && !window.confirm('這一餐還沒完成,離開的話剛剛填的不會儲存。確定要離開嗎?')){
      logEvent('cancel', { actor: 'user', detail: { what: 'leave' } });
      return;
    }
    if (started) logEvent('confirmed', { actor: 'user', detail: { what: 'leave' } }); // (11/13)
    logEvent('back', { actor: 'user', detail: { to: 'start', discarded: !!started } });
    exitReportMode();
    goToScreen('start');
  });

  /* ---------- Page 4, Groups B and C: report by chatting with the AI ----------
     (Group C = the same chat plus suggestion buttons above the input.)
     Same screen and photo stage as Group A (markers, labels, zoom, label
     calorie lines) with .report-chat: the field panel is replaced by a
     conversation. Each turn goes to POST /api/chat, which returns Group A's
     five fields (values checked server-side), notes, new / renamed dishes.
     Calories come from calorie.js once a dish has a size (and, for a
     gram / ml item, a container); the chat shows them in a tag row the page
     adds under the AI's reply — never in the AI's own text. */
  const chatLog        = document.getElementById('chatLog');
  const chatForm       = document.getElementById('chatForm');
  const chatInput      = document.getElementById('chatInput');
  const chatSendBtn    = document.getElementById('chatSendBtn');
  const chatMicBtn     = document.getElementById('chatMicBtn');
  const chatDoneBtn    = document.getElementById('chatDoneBtn');
  const chatScenarioNextBtn = document.getElementById('chatScenarioNextBtn');
  const chatTotalNum   = document.getElementById('chatTotalNum');
  const chatTotalNote  = document.getElementById('chatTotalNote');
  const chatSelChip    = document.getElementById('chatSelChip');
  const chatSelValues  = document.getElementById('chatSelValues');
  const chatSuggestRow = document.getElementById('chatSuggestRow');
  const CHAT_HISTORY_SENT = 12;      // recent messages sent with each turn
  const CHAT_TIMEOUT_MS = 45000;

  let chatMessages = [];   // the full conversation, saved with the record
  let chatExtraDets = [];  // dishes added in the chat (not on the photo)
  let chatMealSelected = false;
  let chatBusy = false;
  let chatSession = 0; // bumped by resetChatState: replies of an earlier chat are dropped
  let chatRenames = [];    // [{ no, from, to }]
  let chatRecognition = null;
  // Group C: the suggestion buttons from the latest AI reply
  let chatSuggestions = [];
  let chatSuggestionShownCount = 0;
  let chatSuggestionTaps = []; // [{ text, at }]
  let chatAttemptId = null;  // events: the attempt of the message in flight / last sent
  let chatVoiceUsed = false; // 🎤 filled the text box since the last send

  const CHAT_AI_AVATAR = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><rect x="5" y="8" width="14" height="11" rx="3" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M12 4v4M9 13h.01M15 13h.01M10 16h4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="12" cy="4" r="1" fill="currentColor"/></svg>';
  const CHAT_USER_AVATAR = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="8.5" r="3.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';

  // Every dish the chat knows about: the photo's (numbered like their
  // markers) then the chat-added ones.
  function chatAllDets(){ return currentDetections.concat(chatExtraDets); }
  function chatDishNo(det){ return chatAllDets().indexOf(det) + 1; }
  function chatDishName(det){ return splitNameConfidence(det.name || '').name; }

  function enterChatMode(){
    chatMode = true;
    reportScreenEl.classList.add('report-chat');
    resetChatState();
    currentDetections.forEach(d => {
      d.notes = d.notes || [];
      d.aiOriginal = d.aiOriginal || { name: chatDishName(d), confidence: d.confidence ?? null };
    });
    enterReportMode();
    requestAnimationFrame(sizeChatInput); // (11/07) a wrapped hint is not cut off
    // presets give every dish a size: start its calories (a countable dish
    // still waits for the count the user ate — 待補數量)
    currentDetections.forEach(d => {
      if ((d.count || d.countable) && !d.countConfirmed){ Calorie.markNeedsCount(d.id, d.countUnit); return; }
      if (d.detail && d.detail.size){ notifyDishDetailComplete(d, 'completed'); d.kcalStarted = true; }
    });
    updateChatSelection();
    renderChatTotal();
    if (!reportScenarioOn) postChatOpening();
  }
  // the chat's first message (12/11: after scenario question 1)
  function postChatOpening(){
    if (chatMessages.length) return;
    const n = currentDetections.length;
    const extra = chatExtraDets.map(chatDishName);
    // (12/11) foods added at question 1 are listed too (numbered after the photo's)
    const added = extra.length ? `另外補充了${extra.join('、')}(在照片下方)。` : '';
    addChatMessage('assistant', n
      ? `我已辨識到 ${n} 個食物項目(如上圖)。${added}請點選你想描述的食物,然後告訴我你吃了多少、餐點的烹調方式或其他細節。`
      : added ? `${added}請點選你想描述的食物,然後告訴我你吃了多少、餐點的烹調方式或其他細節。`
      // (11/14) detection failed / timed out: not a problem with the photo
      : (currentMealMeta && currentMealMeta.aiDraftStatus === 'failed'
        ? '自動辨識暫時失敗，可以重新拍照，或點「+ 整餐/其他」告訴我你吃了什麼、吃了多少。'
        : '照片上沒有辨識到食物。請點「+ 整餐/其他」,告訴我你吃了什麼、吃了多少。'));
  }

  function resetChatState(){
    chatSession += 1; // (audit 11/17) a reply still on its way belongs to the old meal
    chatContextDet = null;
    chatScenarioNo = null;
    chatFinishIncomplete = 0;
    updateChatScenarioUi();
    chatMessages = [];
    chatExtraDets = [];
    chatRenames = [];
    chatMealSelected = false;
    chatBusy = false;
    updateChatBusy(); // (audit 11/17) a request left pending must not keep the new chat disabled
    if (chatLog) chatLog.textContent = '';
    if (chatInput) chatInput.value = '';
    sizeChatInput();
    chatSuggestionShownCount = 0;
    chatSuggestionTaps = [];
    chatAttemptId = null;
    chatVoiceUsed = false;
    renderChatSuggestions([]);
    stopChatListening();
  }

  /* Group C: up to 4 buttons right above the input, replaced after every AI
     reply and hidden when there are none. Tapping one sends its text exactly
     as if it had been typed (with the current selection). */
  function renderChatSuggestions(list, opts = {}){
    chatSuggestions = STUDY_GROUP === 'C' && Array.isArray(list) ? list.slice(0, 4) : [];
    // an index.html without the row (older cached page): no buttons, no error
    if (!chatSuggestRow){ chatSuggestions = []; return; }
    chatSuggestRow.textContent = '';
    chatSuggestRow.hidden = !chatSuggestions.length;
    chatSuggestRow.scrollLeft = 0;
    chatSuggestions.forEach(text => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chat-suggest-btn';
      btn.textContent = text;
      btn.disabled = chatBusy || isSavingMeal;
      btn.addEventListener('click', () => {
        if (chatBusy || isSavingMeal) return;
        stopChatListening();
        chatSuggestionTaps.push({ text, at: new Date().toISOString() });
        sendChat(text, 'suggestion');
      });
      chatSuggestRow.appendChild(btn);
    });
    if (opts.restored) return; // (the same buttons again after a failed send: already counted as shown)
    chatSuggestionShownCount += chatSuggestions.length;
    if (chatSuggestions.length) logEvent('suggestion_shown', {
      actor: 'system', attemptId: chatAttemptId, detail: { texts: chatSuggestions.slice(), count: chatSuggestions.length }
    });
  }

  // Leaving the chat page (save, camera, new photo): back to plain Page 4.
  function resetChat(){
    resetChatState();
    chatMode = false;
    reportScreenEl.classList.remove('report-chat');
    reportAddDishBtn.classList.remove('is-active');
  }

  /* selection: a marker, or "+ 整餐/其他"; tapping again deselects */
  function toggleChatDish(det, via){
    logEvent('item_selected', { actor: 'user', target: chatDishNo(det), detail: { via: via || 'marker', deselect: reportSelectedId === det.id } });
    chatMealSelected = false;
    selectReportDish(reportSelectedId === det.id ? null : det.id);
    updateChatSelection();
  }
  function toggleChatMeal(){
    logEvent('item_selected', { actor: 'user', target: 'meal', detail: { via: 'meal-button', deselect: chatMealSelected } });
    chatMealSelected = !chatMealSelected;
    if (chatMealSelected && reportSelectedId) selectReportDish(null);
    updateChatSelection();
  }
  function updateChatSelection(){
    updateChatValues();
    reportAddDishBtn.classList.toggle('is-active', chatMealSelected);
    reportAddDishBtn.setAttribute('aria-pressed', String(chatMealSelected));
    const det = selectedReportDet();
    if (!chatSelChip) return;
    chatSelChip.hidden = !det && !chatMealSelected;
    chatSelChip.textContent = '';
    if (!det && !chatMealSelected) return;
    // a thumbnail first: the dish's own box crop (same as Group A's panel),
    // or the whole photo for 整餐/其他
    const img = document.createElement('img');
    img.className = 'chat-sel-thumb';
    img.alt = '';
    const label = document.createElement('span');
    label.textContent = det ? `已選取:${chatDishNo(det)}. ${chatDishName(det)}(再點一次${det.onPhoto === false ? '' : '圓圈'}取消)`
      : '已選取:整餐/其他(再點一次按鈕取消)';
    chatSelChip.append(img, label);
    if (det) ensureReportThumb(det).then(url => { if (url && img.isConnected) img.src = url; });
    else img.src = currentPhotoData || '';
    img.hidden = !!det && det.onPhoto === false; // (review) no crop for a food added off the photo
  }
  // one line with the selected dish's current values (its applicable fields only)
  const CHAT_SIZE_WORDS = { XS: '特小份', S: '小份', M: '一般大小', L: '大份', XL: '特大份' };
  function chatValuesLine(det){
    const v = det.detail || {};
    const fields = dishFields(det);
    const parts = [];
    if (fields.includes('size') && v.size) parts.push(CHAT_SIZE_WORDS[v.size] || v.size);
    if (Number.isInteger(v.portionGrams)) parts.push(`${v.portionGrams} 克`); // (11/17)
    if (det.count && det.countConfirmed) parts.push(`${det.count} ${det.countUnit || '個'}`); // the photo count isn't what was eaten
    if (fields.includes('containerType') && v.containerType) parts.push(FIELD_DEFAULTS.CONTAINER_LABELS[v.containerType] || v.containerType);
    if (fields.includes('cookingMethod') && v.cookingMethod) parts.push(v.cookingMethod);
    if (hasSeasonings(det) && seasoningsOf(det).length) parts.push(seasoningsOf(det).join('、')); // 調味 (11/01)
    if (fields.includes('sugar') && v.sugar) parts.push(v.sugar);
    if (fields.includes('salt') && v.salt) parts.push(v.salt === '無鹽' ? v.salt : `鹽 ${v.salt}`);
    return parts.join('・');
  }
  function updateChatValues(){
    if (!chatSelValues) return;
    const det = selectedReportDet();
    const text = det ? chatValuesLine(det) : '';
    chatSelValues.hidden = !text;
    chatSelValues.textContent = text;
  }
  function chatSelection(){
    const det = selectedReportDet();
    if (det) return { type: 'dish', no: chatDishNo(det), name: chatDishName(det), det };
    return chatMealSelected ? { type: 'meal' } : null;
  }

  /* messages */
  // extra.thumb: a Promise of a thumbnail URL shown in the bubble (display
  // only — the record keeps just which dish was selected)
  function addChatMessage(role, content, extra = {}){
    const msg = { role, content, at: new Date().toISOString(), selected: extra.selected || null, ...extra.meta };
    chatMessages.push(msg);
    const row = renderChatMessage(msg, extra.dishIds || [], extra.thumb);
    scrollChatToEnd();
    return { msg, row };
  }

  function renderChatMessage(msg, dishIds, thumb){
    const row = document.createElement('div');
    row.className = `chat-msg ${msg.role === 'assistant' ? 'chat-msg-ai' : 'chat-msg-user'}`;
    const avatar = document.createElement('span');
    avatar.className = 'chat-avatar';
    avatar.innerHTML = msg.role === 'assistant' ? CHAT_AI_AVATAR : CHAT_USER_AVATAR;
    const wrap = document.createElement('div');
    wrap.className = 'chat-bubble-wrap';
    const bubble = document.createElement('div');
    bubble.className = 'chat-bubble';
    if (thumb){
      // "我點選了 X" with that dish's crop beside it
      bubble.classList.add('has-thumb');
      const img = document.createElement('img');
      img.className = 'chat-msg-thumb';
      img.alt = '';
      thumb.then(url => { if (url) img.src = url; });
      const text = document.createElement('span');
      text.textContent = msg.content;
      bubble.append(img, text);
    } else {
      bubble.textContent = msg.content;
      // (11/01) a scenario question: 「第 n / 3 題」 above the exact question words
      if (msg.scenario){
        const tag = document.createElement('span');
        tag.className = 'chat-scenario-tag';
        tag.textContent = `第 ${msg.scenario} / ${SCENARIO_PROMPTS.length} 題`;
        bubble.prepend(tag);
      }
    }
    wrap.appendChild(bubble);
    if (dishIds.length){
      const rows = document.createElement('div');
      rows.className = 'chat-kcal-rows';
      rows.dataset.dishIds = dishIds.join(' ');
      wrap.appendChild(rows);
      dishIds.forEach(id => renderChatKcalItem(rows, id));
    }
    const time = document.createElement('span');
    time.className = 'chat-time';
    const at = new Date(msg.at);
    time.textContent = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
    wrap.appendChild(time);
    row.append(avatar, wrap);
    if (chatLog) chatLog.appendChild(row);
    return row;
  }

  // One "dish name + calorie tag" line under an AI reply, tap to expand.
  function renderChatKcalItem(rows, id){
    let item = rows.querySelector(`[data-dish-id="${id}"]`);
    if (!item){
      item = document.createElement('div');
      item.className = 'chat-kcal-entry';
      item.dataset.dishId = id;
      item.innerHTML = '<div class="chat-kcal-item"><span class="chat-kcal-name"></span><button type="button" class="kcal-tag" aria-expanded="false"></button></div><div class="kcal-explain" hidden></div>';
      const tag = item.querySelector('.kcal-tag');
      tag.addEventListener('click', () => {
        item.dataset.open = item.dataset.open === '1' ? '' : '1';
        logUserAction('kcal_toggled', { target: dishNoOf(chatAllDets().find(d => d.id === id)), after: item.dataset.open === '1' ? 'open' : 'closed' });
        renderChatKcalItem(rows, id);
      });
      rows.appendChild(item);
    }
    const det = chatAllDets().find(d => d.id === id);
    const st = Calorie.getState(id);
    const tag = item.querySelector('.kcal-tag');
    const explain = item.querySelector('.kcal-explain');
    item.querySelector('.chat-kcal-name').textContent = det ? chatDishName(det) : '';
    const expandable = !!st && st.status !== 'loading';
    if (!expandable) item.dataset.open = '';
    const open = item.dataset.open === '1';
    tag.hidden = !st;
    Calorie.renderBadge(tag, st);
    tag.disabled = !expandable;
    tag.setAttribute('aria-expanded', String(open));
    explain.hidden = !open;
    if (open) Calorie.renderExplain(explain, st);
  }

  function renderChatKcalRows(id){
    if (chatLog) chatLog.querySelectorAll('.chat-kcal-rows').forEach(rows => {
      if (rows.dataset.dishIds.split(' ').includes(id)) renderChatKcalItem(rows, id);
    });
  }

  function scrollChatToEnd(){
    requestAnimationFrame(() => { if (chatLog) chatLog.scrollTop = chatLog.scrollHeight; });
  }

  function renderChatTotal(){
    const sum = Calorie.summary(chatAllDets().map(d => d.id));
    if (chatTotalNum) chatTotalNum.textContent = sum.estimated ? String(sum.kcal) : (sum.pending ? '…' : '0');
    const notes = [];
    if (sum.needsPortion) notes.push(`${sum.needsPortion} 道待補份量`);
    if (sum.needsCount) notes.push(`${sum.needsCount} 道待補數量`);
    if (sum.unavailable) notes.push(`另有 ${sum.unavailable} 道無法估算`);
    if (chatTotalNote){
      chatTotalNote.hidden = !notes.length;
      chatTotalNote.textContent = notes.join('・');
    }
  }

  /* one turn */
  function chatDishesPayload(){
    return chatAllDets().map(d => ({
      no: chatDishNo(d),
      name: chatDishName(d),
      category: d.category === 'beverage' ? 'beverage' : 'food',
      onPhoto: d.onPhoto !== false,
      foodType: d.foodType || null,
      // every current value + where it came from ('default' = the preset);
      // the AI keeps the ones the user doesn't mention
      fields: Object.fromEntries(Object.entries(d.detail || {}).filter(([, v]) => v)),
      fieldSource: Object.fromEntries(REPORT_FIELDS.concat('seasonings').map(k => [k, (d.fieldSource || {})[k] || null])),
      notes: [...(d.notes || [])],
      // calorie.js couldn't estimate it yet (a gram / ml item with no container)
      needsPortion: (Calorie.getState(d.id) || {}).status === 'needs-portion',
      count: d.count || null,
      aiCount: (d.aiOriginal && d.aiOriginal.count) || null,
      countUnit: d.countUnit || null,
      countable: !!(d.count || d.countable),
      countConfirmed: !!d.countConfirmed,
      countAsked: !!d.countAsked,
      // (12/11) a composite dish's ratio, when the user gave one
      ...(d.composite ? { composite: { ratio: d.composite.ratio.slice(), ratioSource: d.composite.ratioSource } } : {})
    }));
  }

  // source: 'typed' (text box, incl. 🎤 dictation) or 'suggestion' (a Group C button)
  /* (10/23) the dish talked about most recently: the one the user selected,
     or the one the AI's last answer updated. A message sent without a
     selection is about this dish by default (the AI is told so), and Group
     C's buttons follow it. 整餐/其他 clears it. */
  let chatContextDet = null;
  // the dish a message is about: the selected one, else the recent one
  function chatContextNo(sel){
    if (sel) return sel.type === 'dish' ? sel.no : null;
    return chatContextDet && chatAllDets().includes(chatContextDet) ? chatDishNo(chatContextDet) : null;
  }

  async function sendChat(text, source = 'typed'){
    if (chatBusy) return;
    // (audit 11/17) one message ≤ 500 characters (what the server reads anyway); a
    // longer one made the saved record fail validation, so the meal never uploaded
    text = String(text || '').slice(0, CHAT_MESSAGE_MAX);
    const sel = chatSelection();
    // 🎤 text: fix speech homophones (真的雞 → 蒸的雞) before the AI sees it;
    // the record keeps both versions
    const voice = source === 'typed' && chatVoiceUsed;
    const fixedVoice = voice && VOICE_MATCH && VOICE_MATCH.fixHomophones ? VOICE_MATCH.fixHomophones(text) : { text, changed: false };
    // (11/17) food homophones (殭屍 → 薑絲), for typed text too — the phone
    // keyboard's dictation arrives as typing; a real word (輕鬆) only where it
    // stands like a list item. The bubble shows the corrected text; the
    // record keeps the original (textRaw).
    // (11/27) then by pinyin on the server (鄉間旗魚 → 香煎旗魚); input is locked meanwhile
    const sessionAtSend = chatSession;
    chatBusy = true;
    updateChatBusy();
    let food;
    const fixStarted = performance.now();
    // (review 11/27) a C suggestion button is the app's own text: never "corrected"
    try { food = source === 'suggestion' ? { text: fixedVoice.text, changed: false, fixes: [] } : await fixFoodText(fixedVoice.text); }
    finally { chatBusy = false; updateChatBusy(); }
    const fixWaitMs = Math.round(performance.now() - fixStarted);
    if (sessionAtSend !== chatSession) return; // the chat was left meanwhile
    const fixed = { text: food.text, changed: fixedVoice.changed };
    const said = fixed.text;
    const content = sel && sel.type === 'dish' ? `我點選了 ${sel.name}。${said}`
      : sel && sel.type === 'meal' ? `關於整餐:${said}` : said;
    const history = chatMessages.slice(-CHAT_HISTORY_SENT).map(m => ({ role: m.role, content: m.content }));
    // events: one message = one correction attempt; never the words themselves
    const attemptId = chatAttemptId = nextAttemptId();
    logEvent('message_submitted', {
      actor: 'user', target: sel ? (sel.type === 'dish' ? sel.no : 'meal') : null, attemptId,
      source: source === 'suggestion' ? 'suggestion' : (chatVoiceUsed ? 'voice' : 'typed'),
      // contextDish: the dish this message is about (selected, or the recent one; 'meal' for 整餐)
      detail: { length: text.length, selected: sel ? sel.type : null, voiceFixed: fixed.changed, foodWordsFixed: food.changed, fixWaitMs, contextDish: sel && sel.type === 'meal' ? 'meal' : chatContextNo(sel), scenario: chatScenarioNo }
    });
    logFoodWordFixes(food.fixes, 'chat', { attemptId, target: sel ? (sel.type === 'dish' ? sel.no : 'meal') : null, source: source === 'suggestion' ? 'suggestion' : (chatVoiceUsed ? 'voice' : 'typed') });
    logFoodWordSkip(food, 'chat', { attemptId, target: sel ? (sel.type === 'dish' ? sel.no : 'meal') : null, source: chatVoiceUsed ? 'voice' : 'typed' });
    if (source === 'typed') chatVoiceUsed = false;
    addChatMessage('user', content, {
      selected: sel ? (sel.type === 'dish' ? { type: 'dish', no: sel.no } : { type: 'meal' }) : null,
      thumb: sel && sel.type === 'dish' && sel.det.onPhoto !== false ? ensureReportThumb(sel.det) : null,
      meta: { source, ...(voice ? { voiceRaw: text, voiceFixed: said } : {}), ...(food.changed ? { textRaw: text, foodWordFixes: food.fixes } : {}) }
    });
    if (source === 'typed' && chatInput) chatInput.value = '';
    sizeChatInput();
    const session = chatSession;
    const shownBefore = chatSuggestions.slice(); // (C) put back if this send fails
    renderChatSuggestions([]); // no buttons while waiting
    // the selection applies to this message only
    chatMealSelected = false;
    if (reportSelectedId) selectReportDish(null);
    updateChatSelection();

    chatBusy = true;
    updateChatBusy();
    // "AI is typing" bubble until the reply arrives
    const typing = renderChatMessage({ role: 'assistant', content: '', at: new Date().toISOString() }, []);
    const typingBubble = typing.querySelector('.chat-bubble');
    typingBubble.classList.add('is-typing');
    typingBubble.innerHTML = '正在整理<span class="chat-dots" aria-hidden="true"><i></i><i></i><i></i></span>';
    typing.querySelector('.chat-time').textContent = '';
    scrollChatToEnd();

    // what this message is about; a selected dish becomes the recent one
    const contextNo = chatContextNo(sel);
    // (11/01) the scenario question this message answers, if one is asked
    const askedScenario = chatScenarioNo;
    if (sel) chatContextDet = sel.type === 'dish' ? sel.det : null;
    const started = performance.now();
    let data = null;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), CHAT_TIMEOUT_MS);
    try {
      const res = await fetch(`${BACKEND_URL}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ group: STUDY_GROUP === 'C' ? 'C' : 'B', dishes: chatDishesPayload(), selected: sel ? { type: sel.type, no: sel.no } : null, contextDish: contextNo, scenario: askedScenario, history, message: content }),
        signal: ctrl.signal
      });
      data = await res.json().catch(() => null);
      if (!res.ok || !data || typeof data.reply !== 'string') data = null;
    } catch (err){
      console.error('[chat] request failed:', err);
    } finally {
      clearTimeout(timer);
    }
    const latencyMs = Math.round(performance.now() - started);
    typing.remove();
    // (audit 11/17) the user left this chat (another meal may be open now): the
    // late reply is dropped and the new chat's state is not touched
    if (session !== chatSession) return;
    chatBusy = false;
    updateChatBusy();
    if (!reportActive || !chatMode) return; // left the page meanwhile

    if (!data){
      logApiError('chat', latencyMs >= CHAT_TIMEOUT_MS ? 'timeout' : 'request failed', { event: false });
      logEvent('error', { actor: 'system', status: 'failed', attemptId, detail: { api: 'chat', reason: latencyMs >= CHAT_TIMEOUT_MS ? 'timeout' : 'request failed', latencyMs } });
      addChatMessage('assistant', '連線有點慢,請再送一次', { meta: { failed: true, latencyMs } });
      // (audit 11/17, C) a failed suggestion tap: the same buttons come back (tap again =
      // a suggestion, as before); a typed / spoken message goes back into the box
      if (source === 'suggestion'){
        renderChatSuggestions(shownBefore, { restored: true });
        return;
      }
      if (chatInput){
        if (!chatInput.value) chatInput.value = text; // ready to resend
        sizeChatInput();
        chatInput.focus();
      }
      return;
    }
    const snap = d => ({
      name: chatDishName(d), category: d.category === 'beverage' ? 'beverage' : 'food',
      // (a list — 調味 — as text, so an unchanged list is not a change)
      ...Object.fromEntries(Object.entries(d.detail || {}).map(([k, v]) => [k, Array.isArray(v) ? v.join('、') : v]).filter(([, v]) => v)),
      count: d.count || null, notes: (d.notes || []).length,
      ...(d.composite ? { compositeRatio: d.composite.ratio.join(':') } : {})
    });
    const beforeSnaps = new Map(chatAllDets().map(d => [d, snap(d)]));
    const beforeSources = new Map(chatAllDets().map(d => [d, { ...(d.fieldSource || {}) }])); // (11/13) sourceOnly
    const touched = applyChatResult(data);
    // the answer touched exactly one dish (updated, renamed, a note, or a
    // dish just added in the chat): that is now the dish being talked about
    if (touched.length === 1) chatContextDet = touched[0];
    addChatMessage('assistant', data.reply, {
      dishIds: touched.map(d => d.id),
      meta: {
        isClarification: !!data.isClarification,
        offTopic: !!data.offTopic,
        latencyMs,
        updates: data.updates, notes: data.notes, newDishes: data.newDishes, renameDishes: data.renameDishes,
        ...(STUDY_GROUP === 'C' ? { suggestions: Array.isArray(data.suggestions) ? data.suggestions.slice(0, 4) : [] } : {})
      }
    });
    logEvent('ai_response_displayed', {
      actor: 'ai', attemptId,
      detail: {
        isClarification: !!data.isClarification, offTopic: !!data.offTopic, latencyMs,
        updatedDishes: touched.map(chatDishNo),
        newDishes: (data.newDishes || []).length, renamedDishes: (data.renameDishes || []).length
      }
    });
    // one record_updated per dish the AI changed: only the fields that changed
    touched.forEach(det => {
      const b = beforeSnaps.get(det) || null;
      const a = snap(det);
      const autoSize = chatAutoSized.has(det) && !(b && b.size) && a.size === 'M';
      const keys = [...new Set([...Object.keys(b || {}), ...Object.keys(a)])]
        .filter(k => k !== 'notes' && !(autoSize && k === 'size') && (b ? b[k] ?? null : null) !== (a[k] ?? null));
      // the size the system filled in from a count: its own event
      if (autoSize) logEvent('record_updated', {
        actor: 'system', target: chatDishNo(det), attemptId, field: 'size', before: null, after: 'M',
        detail: { auto: 'size-from-count', newDish: !b }
      });
      const notesAdded = a.notes - (b ? b.notes : 0);
      if (!keys.length && !notesAdded && b) return; // touched, but nothing changed
      logEvent('record_updated', {
        actor: 'system', target: chatDishNo(det), attemptId,
        field: keys.join(',') || null,
        before: b ? Object.fromEntries(keys.map(k => [k, b[k] ?? null])) : null,
        after: Object.fromEntries(keys.map(k => [k, a[k] ?? null])),
        detail: { newDish: !b, notesAdded }
      });
    });
    // (11/13) the AI gave a field the value it already had (a preset): the
    // value is the same, only its source changes default -> ai. One event per
    // dish, before = after, detail.sourceOnly (not counted).
    chatAllDets().forEach(det => {
      const b = beforeSnaps.get(det);
      const bs = beforeSources.get(det);
      if (!b || !bs) return; // (a new dish: its record_updated above covers it)
      const a = snap(det);
      const src = det.fieldSource || {};
      const fields = Object.keys(src).filter(k => bs[k] === 'default' && src[k] === 'ai' && (b[k] ?? null) === (a[k] ?? null));
      if (!fields.length) return;
      const vals = Object.fromEntries(fields.map(k => [k, a[k] ?? null]));
      logEvent('record_updated', {
        actor: 'system', target: chatDishNo(det), attemptId, field: fields.join(','), before: vals, after: { ...vals },
        detail: { sourceOnly: true, sourceBefore: 'default', sourceAfter: 'ai' }
      });
    });
    // (11/01) an answer to a scenario question: the next question — unless the
    // reply is off-topic or the AI asks back (then the user answers that first),
    // or it is the last question (11/14: only 「沒有，完成」 saves)
    // Every on-topic message about the question is kept as a 'text' answer
    // (also when the AI asks back — the user then answers again, or taps
    // 「沒有，下一題」, which is then recorded as 'text' too).
    const onQuestion = askedScenario && chatScenarioNo === askedScenario && !data.offTopic;
    if (onQuestion) recordScenarioAnswer(askedScenario, 'text', data.isClarification ? { askedBack: true } : null,
      source === 'suggestion' ? 'suggestion' : 'message', attemptId); // (a C button answer: 'suggestion', 0 here — its message_submitted counts 1)
    // (11/14) the LAST question never moves on (= saves) by itself: the user
    // can correct the AI with more messages and saves with 「沒有，完成」
    // (recorded like questions 1–2 after a message: 'text', input 'button',
    // closedBy). Questions 1–2 unchanged.
    const answered = onQuestion && !data.isClarification && askedScenario < SCENARIO_PROMPTS.length;
    if (onQuestion) setChatScenarioBtnLabel();
    // (buttons that would be cleared by the next question at once are not
    // shown, so they are not counted as shown either)
    if (!answered) renderChatSuggestions(data.suggestions);
    if (answered) advanceChatScenario();
  }

  function updateChatBusy(){
    if (chatSendBtn) chatSendBtn.disabled = chatBusy;
    if (chatInput) chatInput.disabled = chatBusy;
    if (chatMicBtn) chatMicBtn.disabled = chatBusy;
    if (chatDoneBtn) chatDoneBtn.disabled = chatBusy || isSavingMeal;
    if (chatScenarioNextBtn) chatScenarioNextBtn.disabled = chatBusy || isSavingMeal;
    if (chatSuggestRow) chatSuggestRow.querySelectorAll('button').forEach(b => { b.disabled = chatBusy || isSavingMeal; });
  }

  // Dishes whose size the last applyChatResult filled in from a count
  // (record_updated with detail.auto 'size-from-count')
  let chatAutoSized = new Set();
  // Applies one /api/chat answer; returns the dishes it touched (in order).
  function applyChatResult(data){
    chatAutoSized = new Set();
    const all = chatAllDets();
    const byNo = no => all[no - 1] || null;
    const touched = [];
    const touch = det => { if (det && !touched.includes(det)) touched.push(det); };
    const before = new Map(all.map(d => [d, calorieKey(d)]));

    // (12/11) a composite dish's ratio — only numbers the user said (server-parsed)
    (data.compositeRatios || []).forEach(c => {
      const det = byNo(c.no);
      const comp = det && compositeOf(det);
      if (!comp || !PictaComposite.validRatio(c.ratio, comp.parts)) return;
      det.composite = { ratio: c.ratio.slice(), ratioSource: 'user' };
      det.chatDescribed = true;
      touch(det);
    });
    (data.renameDishes || []).forEach(r => {
      const det = byNo(r.no);
      if (!det) return;
      const from = chatDishName(det);
      det.renamedFrom = det.renamedFrom || from;
      det.name = r.name;
      det.confidence = null;
      // (audit 11/17) like Group A's rename: the photo's count of the OLD food
      // doesn't belong to the new one — unless the user already said how many
      if (!det.countConfirmed){
        delete det.count; delete det.countUnit; det.countable = false; det.countAsked = false;
        if (det.fieldSource) delete det.fieldSource.count;
      }
      if (r.category && r.category !== det.category){
        det.category = r.category;
        const methods = det.category === 'beverage' ? BEVERAGE_COOKING_METHODS : FOOD_COOKING_METHODS;
        if (det.detail && det.detail.cookingMethod && !methods.some(m => m.value === det.detail.cookingMethod)){
          det.detail = { ...det.detail, cookingMethod: undefined };
        }
      }
      // food ↔ beverage also changes the food type (the fields stay as they are)
      if (det.category === 'beverage') det.foodType = 'beverage';
      else if (det.foodType === 'beverage') det.foodType = FIELD_DEFAULTS.guessFoodType(r.name, det.category);
      chatRenames.push({ no: r.no, from, to: r.name });
      if (currentMealMeta) currentMealMeta.editLog.renameCount += 1;
      if (det.labelEl) renderDetLabel(det.labelEl, det);
      det.chatDescribed = true;
      touch(det);
    });
    (data.updates || []).forEach(u => {
      const det = byNo(u.no);
      if (!det) return;
      if (currentMealMeta) Object.entries(u.fields).forEach(([k, v]) => {
        if (k === 'size' && u.autoSize) return; // filled in by the system, not the user
        if (k === 'seasonings'){
          const prev = seasoningsOf(det);
          if (v.every(x => prev.includes(x))) return; // nothing new
          currentMealMeta.editLog.fieldSetCount += 1;
          if (prev.length) currentMealMeta.editLog.fieldChangeCount += 1;
          return;
        }
        const prev = (det.detail || {})[k];
        if (prev === v) return;
        currentMealMeta.editLog.fieldSetCount += 1;
        if (prev) currentMealMeta.editLog.fieldChangeCount += 1;
      });
      Object.entries(u.fields).forEach(([k, v]) => {
        if (k === 'size' && u.autoSize){
          if ((det.detail || {}).size !== v) setFieldSource(det, k, 'default');
          return;
        }
        // (調味: only when the AI's list adds something — or when the user
        // said the preset itself, e.g. 「沒有特別調味」: then it is theirs, 11/07)
        if (k === 'seasonings' && Array.isArray(v) && v.every(x => seasoningsOf(det).includes(x)) && (det.fieldSource || {}).seasonings !== 'default') return;
        setFieldSource(det, k, 'ai');
      });
      // 調味 (11/01): what the user said now is ADDED to the list
      // (沒有特別調味 replaces it, and any seasoning replaces 沒有特別調味)
      const fields = { ...u.fields };
      if (Array.isArray(fields.seasonings)){
        let next = seasoningsOf(det);
        fields.seasonings.forEach(v => { if (!next.includes(v)) next = toggledSeasonings(next, v); });
        fields.seasonings = next;
      }
      // (11/17) a size the user said now, without grams: the size is used again
      // (like Group A picking a size card after typing grams)
      if (fields.size && fields.size !== (det.detail || {}).size && !u.autoSize && !Number.isInteger(fields.portionGrams) && Number.isInteger((det.detail || {}).portionGrams)){
        det.detail = { ...det.detail };
        delete det.detail.portionGrams;
        if (det.fieldSource) delete det.fieldSource.portionGrams;
      }
      det.detail = { ...(det.detail || {}), ...fields };
      if (u.autoSize) chatAutoSized.add(det);
      // "雞腿吃了 4 隻": what the user ate wins over the photo's count
      if (Number.isInteger(u.count)){
        setFieldSource(det, 'count', 'ai');
        if (u.count !== det.count) det.countEdits = (det.countEdits || 0) + 1;
        det.count = u.count;
        det.countConfirmed = true;
        det.countable = true;
        det.countUnit = det.countUnit || COUNT_UNITS[2];
        if (det.labelEl) renderDetLabel(det.labelEl, det);
      }
      det.chatDescribed = true;
      touch(det);
    });
    (data.notes || []).forEach(n => {
      const det = byNo(n.no);
      if (!det) return;
      det.notes = det.notes || [];
      if (!det.notes.includes(n.note)) det.notes.push(n.note);
      det.chatDescribed = true;
      touch(det);
    });
    (data.newDishes || []).forEach((nd, i) => {
      const det = {
        id: `chat${Date.now()}_${i}`,
        name: nd.name, confidence: null,
        category: nd.category === 'beverage' ? 'beverage' : 'food',
        detail: { ...(nd.fields || {}) },
        notes: nd.note ? [nd.note] : [],
        ...(Number.isInteger(nd.count) ? { count: nd.count, countUnit: COUNT_UNITS[2], countEdits: 0 } : {}),
        onPhoto: false,
        chatDescribed: true,
        // (11/01 fix) added while answering scenario question 1 or 2: saved as
        // source 'scenario', like Group A's added foods (otherwise 'chat')
        ...(nd.scenario === 1 || nd.scenario === 2 ? { source: 'scenario', scenarioNo: nd.scenario } : {})
      };
      if (det.source === 'scenario'){
        const st = scenarioState();
        if (st) st.added.push({ no: det.scenarioNo, name: det.name, dishId: det.id,
          ...(Number.isInteger((nd.fields || {}).portionGrams) ? { portionGrams: nd.fields.portionGrams } : {}) });
      }
      // presets by food type (guessed from the name), then what the AI recorded
      det.foodType = FIELD_DEFAULTS.guessFoodType(det.name, det.category);
      const said = det.detail;
      det.detail = {};
      chatExtraDets.push(det);
      applyFieldDefaults(det, chatDishNo(det), 'chat-new-dish');
      Object.entries(said).forEach(([k, v]) => {
        if (!v) return;
        det.detail[k] = v;
        setFieldSource(det, k, k === 'size' && nd.autoSize ? 'default' : 'ai');
      });
      if (nd.autoSize) chatAutoSized.add(det);
      touch(det);
    });

    // Safety net (backend does the same): a confirmed count with no size
    // means each one is a normal size -> M, so the calorie can be estimated.
    // A size the user gave is never replaced (only an empty one is filled).
    chatAllDets().forEach(det => {
      if (det.countConfirmed && !(det.detail && det.detail.size)){
        det.detail = { ...(det.detail || {}), size: 'M' };
        chatAutoSized.add(det);
        touch(det);
      }
    });

    // the AI asked how many of this dish were eaten (asked once per dish)
    const asked = byNo(data.askCountFor);
    if (asked){ asked.countAsked = true; asked.countable = true; }

    resolveLabelOverlaps();
    refreshMarkerStates();
    touched.forEach(det => {
      if ((det.count || det.countable) && !det.countConfirmed){
        Calorie.markNeedsCount(det.id, det.countUnit); // 待補數量
        det.kcalStarted = false;
        return;
      }
      if (!det.detail || !(det.detail.size || Number.isInteger(det.detail.portionGrams))){
        Calorie.markNeedsPortion(det.id); // 待補份量 (11/17: grams are a portion too)
        det.kcalStarted = false;
        return;
      }
      if (!det.kcalStarted || before.get(det) !== calorieKey(det)){
        notifyDishDetailComplete(det, det.kcalStarted ? 'changed' : 'completed');
        det.kcalStarted = true;
      }
    });
    renderChatTotal();
    return touched;
  }
  // What the calorie depends on (notes alone never trigger a recalculation)
  // (調味 never changes the calories: left out)
  const calorieKey = d => JSON.stringify([chatDishName(d), d.category, { ...(d.detail || {}), seasonings: undefined }, d.count || null, !!d.countConfirmed, d.composite ? d.composite.ratio : null]);

  chatForm?.addEventListener('submit', e => {
    e.preventDefault();
    stopChatListening();
    const text = chatInput ? chatInput.value.trim() : '';
    if (text) sendChat(text);
  });
  chatInput?.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing){
      e.preventDefault();
      chatForm?.requestSubmit();
    }
  });
  // The box grows with its text up to its max-height (CSS, in em so large
  // system text keeps ~5 lines); empty, it is as tall as the placeholder
  // needs (11/07: at 150–200 % text the hint wrapped and was cut off)
  function sizeChatInput(){
    if (!chatInput) return;
    chatInput.style.height = 'auto';
    let needed = chatInput.scrollHeight;
    if (!chatInput.value && chatInput.placeholder){
      // measured at the placeholder's own (smaller) font size
      const phSize = getComputedStyle(chatInput, '::placeholder').fontSize;
      chatInput.style.fontSize = phSize;
      chatInput.value = chatInput.placeholder;
      needed = chatInput.scrollHeight;
      chatInput.value = '';
      chatInput.style.fontSize = '';
    }
    const cs = getComputedStyle(chatInput);
    const max = parseFloat(cs.maxHeight) || 110;
    const borders = (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
    chatInput.style.height = `${Math.ceil(Math.min(needed + borders, max))}px`;
  }
  chatInput?.addEventListener('input', sizeChatInput);
  window.addEventListener('resize', () => { if (chatMode) sizeChatInput(); });

  /* 🎤 Web Speech: the words go into the text box; the user sends them */
  function stopChatListening(){
    if (chatRecognition){
      try { chatRecognition.stop(); } catch (err){ /* already stopped */ }
      chatRecognition = null;
    }
    chatMicBtn?.classList.remove('is-listening');
  }
  chatMicBtn?.addEventListener('click', () => {
    if (chatRecognition){ logVoice('voice_stopped', 'chat', { actor: 'user' }); stopChatListening(); return; }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor){ logVoice('voice_failed', 'chat', { reason: 'unsupported' }); showToast('這個瀏覽器不支援語音輸入,請直接打字'); return; }
    const rec = new Ctor();
    rec.lang = 'zh-TW';
    rec.interimResults = true;
    rec.continuous = false;
    if (!chatInput) return;
    const base = chatInput.value ? `${chatInput.value.trim()} ` : '';
    rec.onresult = ev => {
      let text = '';
      for (let i = 0; i < ev.results.length; i++) text += ev.results[i][0].transcript;
      chatInput.value = base + text;
      sizeChatInput();
      chatVoiceUsed = true;
      chatInput.dispatchEvent(new Event('input'));
    };
    rec.onerror = ev => {
      logVoice('voice_failed', 'chat', { reason: ev.error || 'unknown', task: rec.task });
      if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') showToast('沒有麥克風權限,請直接打字');
      else if (ev.error !== 'aborted' && ev.error !== 'no-speech') showToast('語音辨識失敗,請再試一次或直接打字');
    };
    rec.onend = () => {
      if (!rec.loggedEnd){ rec.loggedEnd = true; logVoice('voice_ended', 'chat', { chars: chatInput.value.length, task: rec.task }); } // (once per recognition)
      if (chatRecognition === rec) stopChatListening();
      chatInput.focus();
    };
    try {
      rec.start();
      rec.task = currentTask;
      logVoice('voice_started', 'chat', { actor: 'user' });
      chatRecognition = rec;
      chatMicBtn.classList.add('is-listening');
    } catch (err){
      logVoice('voice_failed', 'chat', { reason: 'start-failed' });
      showToast('語音辨識無法啟動,請直接打字');
    }
  });

  /* 完成: any time; asks first when something is incomplete */
  chatDoneBtn?.addEventListener('click', () => {
    if (chatBusy || isSavingMeal || chatScenarioNo) return;
    const all = chatAllDets();
    const incomplete = all.filter(d => !d.chatDescribed || !d.detail || !(d.detail.size || Number.isInteger(d.detail.portionGrams))
      || (Calorie.getState(d.id) || {}).status === 'needs-portion' // (11/17) grams the item can't use, and no size
      || ((d.count || d.countable) && !d.countConfirmed)).length; // count not confirmed yet
    logEvent('finish_pressed', { actor: 'user', detail: { incomplete } });
    if (incomplete && !window.confirm(`還有 ${incomplete} 道菜的資訊不完整,確定要完成嗎?`)){
      logEvent('cancel', { actor: 'user', detail: { what: 'finish', incomplete } });
      return;
    }
    // (11/13) 確定 on that question is recorded too (not counted)
    if (incomplete) logEvent('confirmed', { actor: 'user', detail: { what: 'finish', incomplete } });
    chatFinishIncomplete = incomplete;
    // (11/01) the scenario questions first; saved after the last
    const st = scenarioState();
    if (st){ stopChatListening(); showReportScenario(); }
  });

  /* B/C scenario questions (11/01): the system posts each question as an AI
     message with the exact words (not generated, not reworded); the user
     answers by voice / typing as usual (the AI updates the record), or taps
     「沒有,下一題」. After the reply to an answer, or that tap, the next one —
     except the last question, which only that button closes (11/14). */
  let chatScenarioNo = null;     // the question being asked (1–3), or null
  let chatFinishIncomplete = 0;  // dishes still incomplete when 完成 was tapped
  function updateChatScenarioUi(){
    if (chatDoneBtn) chatDoneBtn.hidden = !!chatScenarioNo;
    if (chatScenarioNextBtn) chatScenarioNextBtn.hidden = !chatScenarioNo;
  }
  function askChatScenario(no){
    chatScenarioNo = no;
    setChatScenarioBtnLabel();
    addChatMessage('assistant', SCENARIO_PROMPTS[no - 1], { meta: { scenario: no } });
    logScenarioShown(no);
    renderChatSuggestions([]); // (the buttons come with AI replies only)
    updateChatScenarioUi();
    updateChatBusy();
  }
  // (11/14) 「沒有，下一題」; the last question saves: 「沒有，完成」, or 「完成」
  // once the user has answered it in a message (label only — what the tap
  // records is unchanged)
  function setChatScenarioBtnLabel(){
    if (!chatScenarioNextBtn || !chatScenarioNo) return;
    const st = scenarioState();
    const answeredByMessage = !!st && st.answers.some(a => a.no === chatScenarioNo && a.answer === 'text');
    chatScenarioNextBtn.textContent = chatScenarioNo < SCENARIO_PROMPTS.length ? '沒有，下一題'
      : (answeredByMessage ? '完成' : '沒有，完成');
  }
  function advanceChatScenario(){
    const st = scenarioState();
    if (!st) return;
    st.next += 1;
    if (st.next > SCENARIO_PROMPTS.length){
      chatScenarioNo = null;
      updateChatScenarioUi();
      finishChatMeal();
    } else askChatScenario(st.next);
  }
  chatScenarioNextBtn?.addEventListener('click', () => {
    if (!chatScenarioNo || chatBusy || isSavingMeal || scenarioTapTooSoon()) return;
    // already answered in a message (e.g. the AI asked back): still a 'text' answer
    const st = scenarioState();
    const hadText = !!st && st.answers.some(a => a.no === chatScenarioNo && a.answer === 'text');
    recordScenarioAnswer(chatScenarioNo, hadText ? 'text' : 'none', hadText ? { closedBy: 'button' } : null, 'button');
    advanceChatScenario();
  });

  async function finishChatMeal(){
    if (isSavingMeal) return;
    const all = chatAllDets();
    logFinalConfirmed({ incomplete: chatFinishIncomplete });
    isSavingMeal = true;
    updateChatBusy();
    try {
      await Calorie.settle(all.map(d => d.id));
      const recordExtra = {
        chat: {
          messages: chatMessages.map(m => ({ ...m })),
          messageCount: chatMessages.length,
          userMessageCount: chatMessages.filter(m => m.role === 'user').length,
          clarificationCount: chatMessages.filter(m => m.isClarification).length,
          offTopicCount: chatMessages.filter(m => m.offTopic).length,
          ...(STUDY_GROUP === 'C' ? {
            suggestionShownCount: chatSuggestionShownCount,
            suggestionTapCount: chatSuggestionTaps.length,
            suggestionTaps: chatSuggestionTaps.map(t => ({ ...t }))
          } : {}),
          newDishes: chatExtraDets.map(d => d.name),
          renamedDishes: chatRenames.map(r => ({ ...r }))
        },
        scenario: scenarioRecord()
      };
      await saveCurrentMeal({ extraDets: chatExtraDets.slice(), recordExtra });
    } finally {
      isSavingMeal = false;
      exitReportMode();
      updateChatBusy();
    }
  }

  renderReportChoiceLists();

  /* ---------- voice correction + feedback translation (Web Speech API) ---------- */
  const voiceModal            = document.getElementById('voiceModal');
  const voiceModalClose       = document.getElementById('voiceModalClose');
  const voiceStateListening   = document.getElementById('voiceStateListening');
  const voiceStateResult      = document.getElementById('voiceStateResult');
  const voiceStateFallback    = document.getElementById('voiceStateFallback');
  const voiceListeningText    = document.getElementById('voiceListeningText');
  const voiceCancelBtn        = document.getElementById('voiceCancelBtn');
  const voiceResultText       = document.getElementById('voiceResultText');
  const voiceRenameWarning    = document.getElementById('voiceRenameWarning');
  const voiceRetryBtn         = document.getElementById('voiceRetryBtn');
  const voiceConfirmBtn       = document.getElementById('voiceConfirmBtn');
  const voiceFallbackInput    = document.getElementById('voiceFallbackInput');
  const voiceFallbackConfirmBtn = document.getElementById('voiceFallbackConfirmBtn');

  /* (11/13) the microphone, all groups: voice_started (user tap),
     voice_stopped (user tap while listening), voice_ended (recognition
     ended), voice_failed (reason = the Web Speech error: no-speech,
     not-allowed, network … / unsupported / start-failed). source 'voice';
     recorded, never counted (what was said is counted where it lands: a
     field_set, a sent message). The Diary's 🎤 goes to its saved meal. */
  function logVoice(event, where, o = {}){
    // a recognition started in a meal that has since been saved: drop its
    // late end / failure (o.task = the meal it started in)
    if (o.task !== undefined && o.task !== currentTask && !o.record) return null;
    const failed = event === 'voice_failed';
    const detail = { where, ...(o.reason ? { reason: o.reason } : {}), ...(o.chars != null ? { chars: o.chars } : {}) };
    const opts = { actor: o.actor || (event === 'voice_started' || event === 'voice_stopped' ? 'user' : 'system'), source: 'voice',
      status: failed ? 'failed' : 'success', target: o.target ?? null, detail };
    if (o.record) return logAfterFinal(o.record, event, opts);
    return currentTask ? logEvent(event, opts) : bufferPreTask(event, opts);
  }
  function getSpeechRecognitionCtor(){
    return window.SpeechRecognition || window.webkitSpeechRecognition;
  }

  let voiceTargetDet = null;
  let voiceMode = 'name';
  let recognition = null;
  let recognizedText = '';
  let renameWarningPending = null;
  let renameRequiresExplicitOverride = false;

  function normalizeRenameText(value){
    return String(value || '')
      .replace(/\(\d+%\)$/g, '')
      .replace(/[（()）]/g, '')
      .replace(/[，、。！？]/g, '')
      .replace(/\s+/g, '')
      .trim()
      .toLowerCase();
  }

  function isRenameDifferenceLarge(originalValue, candidateValue){
    const originalName = normalizeRenameText(originalValue);
    const candidateName = normalizeRenameText(candidateValue);

    if (!originalName || !candidateName || originalName === candidateName) return false;
    if (originalName.includes(candidateName) || candidateName.includes(originalName)) return false;

    const originalChars = [...new Set(originalName)];
    const candidateChars = [...new Set(candidateName)];
    const sharedChars = originalChars.filter(ch => candidateChars.includes(ch));
    const sharedRatio = sharedChars.length / Math.max(originalChars.length, candidateChars.length, 1);
    const lengthGap = Math.abs(originalName.length - candidateName.length);

    return sharedRatio < 0.35 || lengthGap >= 3;
  }

  function stripConfidenceText(value){
    return String(value || '').replace(/\(\d+%\)$/g, '').trim();
  }

  function clearRenameWarningState(){
    renameWarningPending = null;
    renameRequiresExplicitOverride = false;
    voiceRenameWarning.hidden = true;
    voiceRenameWarning.textContent = '';
    voiceConfirmBtn.textContent = '✓ 確認';
  }

  function maybeShowRenameWarning(candidateText){
    const originalName = voiceTargetDet ? stripConfidenceText(voiceTargetDet.name || '') : '';
    const normalizedOriginal = normalizeRenameText(originalName);
    const normalizedCandidate = normalizeRenameText(candidateText || '');

    if (!normalizedOriginal || !normalizedCandidate || normalizedOriginal === normalizedCandidate){
      clearRenameWarningState();
      return false;
    }

    if (!isRenameDifferenceLarge(originalName, candidateText)) {
      clearRenameWarningState();
      return false;
    }

    renameWarningPending = candidateText.trim();
    renameRequiresExplicitOverride = true;
    voiceRenameWarning.textContent = `你想把這道菜改成「${candidateText.trim()}」，但目前辨識結果更像是「${originalName}」。這兩個名稱差異很大，若你確認是系統誤判，請點「我確認是誤判」；若不確定，請保留目前結果。`;
    voiceRenameWarning.hidden = false;
    voiceConfirmBtn.textContent = '我確認是誤判';
    return true;
  }

  function showVoiceState(name){
    voiceStateListening.hidden = name !== 'listening';
    voiceStateResult.hidden = name !== 'result';
    voiceStateFallback.hidden = name !== 'fallback';
    if (name !== 'result') clearRenameWarningState();
  }

  function stopRecognition(){
    if (!recognition) return;
    // (11/13) still listening when the dialog closes / restarts: recorded
    if (!recognition.loggedEnd){
      recognition.loggedEnd = true;
      logVoice('voice_stopped', 'diary', { actor: 'user', record: voiceTargetDet && diaryDishRecord.get(voiceTargetDet) });
    }
    recognition.onresult = null;
    recognition.onerror = null;
    recognition.onend = null;
    try { recognition.stop(); } catch (err){ /* already stopped */ }
    recognition = null;
  }

  function closeVoiceModal(){
    voiceModal.hidden = true;
    stopRecognition();
    voiceTargetDet = null;
    clearRenameWarningState();
  }

  function startListening(){
    const SpeechRecognitionCtor = getSpeechRecognitionCtor();
    recognizedText = '';
    showVoiceState('listening');
    stopRecognition();

    if (!SpeechRecognitionCtor){
      showVoiceState('fallback');
      voiceFallbackInput.value = '';
      setTimeout(() => voiceFallbackInput.focus(), 50);
      return;
    }

    recognition = new SpeechRecognitionCtor();
    recognition.lang = 'zh-TW';
    recognition.interimResults = false;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      recognizedText = transcript.trim();
      if (!recognizedText){
        showToast('沒聽清楚,再說一次看看');
        return;
      }
      voiceResultText.textContent = recognizedText;
      if (maybeShowRenameWarning(recognizedText)) {
        showVoiceState('result');
        return;
      }
      showVoiceState('result');
    };

    const thisRec = recognition;
    recognition.onend = () => {
      if (thisRec.loggedEnd) return;
      thisRec.loggedEnd = true;
      logVoice('voice_ended', 'diary', { record: voiceTargetDet && diaryDishRecord.get(voiceTargetDet) });
    };
    recognition.onerror = (event) => {
      logVoice('voice_failed', 'diary', { reason: event.error || 'unknown', record: voiceTargetDet && diaryDishRecord.get(voiceTargetDet) });
      if (event.error === 'no-speech'){
        showToast('沒聽到聲音,再試一次');
        showVoiceState('listening');
      } else if (event.error === 'not-allowed' || event.error === 'service-not-allowed'){
        showToast('沒有麥克風權限,改用文字輸入');
        showVoiceState('fallback');
        voiceFallbackInput.value = '';
        voiceFallbackInput.focus();
      } else {
        showToast('語音辨識發生問題,改用文字輸入');
        showVoiceState('fallback');
      }
    };

    try {
      recognition.start();
      logVoice('voice_started', 'diary', { actor: 'user', record: voiceTargetDet && diaryDishRecord.get(voiceTargetDet) });
    } catch (err){
      logVoice('voice_failed', 'diary', { reason: 'start-failed', record: voiceTargetDet && diaryDishRecord.get(voiceTargetDet) });
      showVoiceState('fallback');
    }
  }

  function openVoiceModal(det, mode){
    voiceTargetDet = det;
    voiceMode = mode;
    voiceListeningText.textContent = '請說出菜名…';
    voiceFallbackInput.placeholder = '輸入菜名';
    voiceModal.hidden = false;

    if (!getSpeechRecognitionCtor()){
      showVoiceState('fallback');
      voiceFallbackInput.value = '';
      setTimeout(() => voiceFallbackInput.focus(), 50);
      return;
    }
    startListening();
  }

  function applyVoiceResult(text){
    const det = voiceTargetDet;
    if (!det || !text) return;
    const vrec = diaryDishRecord.get(det);
    if (vrec && stripConfidenceText(det.name || '') !== text) logAfterFinal(vrec, 'diary_dish_renamed', { target: vrec.dishes.indexOf(det) + 1 || null, before: stripConfidenceText(det.name || ''), after: text, source: recognizedText === text ? 'voice' : 'typed', detail: { via: 'voice-dialog' } });
    det.name = text;
    det.loading = false;
    if (det.labelEl) renderDetLabel(det.labelEl, det);
    if (det.dotEl) det.dotEl.classList.remove('loading');
    if (typeof det.refreshRow === 'function') det.refreshRow();
    closeVoiceModal();
    setConfirmState(det, 'confirmed');
    showToast('菜名已更新');
  }

  function cancelVoiceEditing(){
    const vrec = voiceTargetDet && diaryDishRecord.get(voiceTargetDet);
    if (vrec) logAfterFinal(vrec, 'diary_edit_cancelled', { target: vrec.dishes.indexOf(voiceTargetDet) + 1 || null, source: 'voice' });
    if (voiceTargetDet && voiceTargetDet.confirmState === 'editing'){
      setConfirmState(voiceTargetDet, voiceTargetDet.preEditState || 'pending');
    }
    closeVoiceModal();
  }

  voiceModalClose.addEventListener('click', cancelVoiceEditing);
  voiceCancelBtn.addEventListener('click', cancelVoiceEditing);
  voiceRetryBtn.addEventListener('click', startListening);
  voiceConfirmBtn.addEventListener('click', () => {
    const candidate = recognizedText.trim();
    if (!candidate) return;

    const originalName = voiceTargetDet ? stripConfidenceText(voiceTargetDet.name || '') : '';
    const normalizedOriginal = normalizeRenameText(originalName);
    const normalizedCandidate = normalizeRenameText(candidate);

    if (renameWarningPending && normalizedCandidate === normalizeRenameText(renameWarningPending)) {
      if (renameRequiresExplicitOverride) {
        applyVoiceResult(candidate);
        return;
      }
      applyVoiceResult(candidate);
      return;
    }

    if (normalizedOriginal && normalizedCandidate && normalizedOriginal !== normalizedCandidate) {
      if (isRenameDifferenceLarge(originalName, candidate)) {
        if (renameRequiresExplicitOverride) {
          applyVoiceResult(candidate);
          return;
        }
        maybeShowRenameWarning(candidate);
        return;
      }
    }

    applyVoiceResult(candidate);
  });
  voiceFallbackConfirmBtn.addEventListener('click', () => {
    const text = voiceFallbackInput.value.trim().slice(0, DISH_NAME_MAX);
    if (!text) return;
    const originalName = voiceTargetDet ? stripConfidenceText(voiceTargetDet.name || '') : '';
    const normalizedOriginal = normalizeRenameText(originalName);
    const normalizedCandidate = normalizeRenameText(text);
    recognizedText = text;

    if (normalizedOriginal && normalizedCandidate && normalizedOriginal !== normalizedCandidate) {
      if (!isRenameDifferenceLarge(originalName, text)) {
        applyVoiceResult(text);
        return;
      }

      voiceResultText.textContent = text;
      renameWarningPending = text;
      renameRequiresExplicitOverride = true;
      voiceRenameWarning.textContent = `你想把這道菜改成「${text}」，但目前辨識結果更像是「${originalName}」。這兩個名稱差異很大，若你確認是系統誤判，請點「我確認是誤判」；若不確定，請保留目前結果。`;
      voiceRenameWarning.hidden = false;
      voiceConfirmBtn.textContent = '我確認是誤判';
      showVoiceState('result');
      return;
    }

    applyVoiceResult(text);
  });
  voiceFallbackInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') voiceFallbackConfirmBtn.click();
  });
})();
