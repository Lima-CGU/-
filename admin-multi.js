/* PICTAMEAL 多模態版後台 — reads /api/admin/multi/* only (Firestore multi_meals).
   The password (ADMIN_TOKEN) stays in sessionStorage, sent as Authorization. */
(function (){
  'use strict';
  const BACKEND_URL = 'https://xianghu-backend.onrender.com';
  const TOKEN_KEY = 'pictameal:adminToken';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // (12/21 階段 4) 每個食材對到的食物資料庫品項
  const MATCH_LABEL = { db: '資料庫', estimate: '估算', free: '自己輸入' };
  const MATCH_VIA = { auto: '自動', search: '搜尋', near: '相似', browse: '分類', free: '自己輸入' };
  // (12/24) 自己輸入、資料庫沒有的食材：用哪個相似食材算熱量。none = 資料庫可能要補這個食材
  const SIMILAR_LABEL = { ok: '相似食材', none: '沒有相似食材（資料庫可能要補這個食材）', failed: '相似食材查詢失敗', pending: '存檔時相似食材還沒查完' };
  const similarHtml = i => (i.similar && i.similar.status ? `，<b>${esc(SIMILAR_LABEL[i.similar.status] || i.similar.status)}</b>${i.similar.foodName ? ` ${esc(i.similar.foodName)}` : ''}` : '');
  function matchHtml(d){
    const ings = (d.ingredients || []).filter(i => i && typeof i === 'object' && ('matchType' in i || 'foodId' in i));
    if (!ings.length) return '';
    return '<br><small>' + ings.map(i => esc(i.name) + '：' + (i.matchType
      ? `${esc(MATCH_LABEL[i.matchType] || i.matchType)}（${esc(MATCH_VIA[i.matchVia] || i.matchVia || '')}${i.matchQuery && i.matchVia !== 'auto' ? `「${esc(i.matchQuery)}」` : ''}）${i.foodName ? ' ' + esc(i.foodName) : ''}`
      : 'AI 推估') + similarHtml(i)).join('；') + '</small>';
  }
  const num = v => (typeof v === 'number' && Number.isFinite(v) ? String(v) : '—');
  const getToken = () => { try { return sessionStorage.getItem(TOKEN_KEY) || ''; } catch (e){ return ''; } };
  const setToken = t => { try { t ? sessionStorage.setItem(TOKEN_KEY, t) : sessionStorage.removeItem(TOKEN_KEY); } catch (e){ /* */ } };

  async function api(path, token){
    let res;
    try { res = await fetch(BACKEND_URL + path, { headers: { Authorization: `Bearer ${token || getToken()}` }, cache: 'no-store' }); }
    catch (e){ throw Object.assign(new Error('連不上伺服器。後端可能在休眠，請等 30～60 秒後再試。'), { status: 0 }); }
    if (res.ok) return res;
    let msg = '';
    try { msg = (await res.json()).error || ''; } catch (e){ /* */ }
    if (res.status === 401) msg = '密碼錯誤，請重新輸入。';
    throw Object.assign(new Error(msg || `伺服器錯誤（${res.status}）`), { status: res.status });
  }
  const pidQuery = () => { const p = $('fPid').value.trim(); return /^[A-Za-z0-9_-]{1,40}$/.test(p) ? `pid=${encodeURIComponent(p)}` : ''; };
  // the same filters for the list and every download
  const filterQuery = () => [pidQuery(), $('fHideTest').checked ? 'hideTest=1' : '', $('fHidePractice').checked ? 'hidePractice=1' : ''].filter(Boolean).join('&');
  /* login */
  $('loginForm').addEventListener('submit', async e => {
    e.preventDefault();
    const t = $('tokenInput').value.trim();
    try { await api('/api/admin/check', t); setToken(t); enter(); }
    catch (err){ $('loginMsg').textContent = err.message; }
  });
  $('logoutBtn').addEventListener('click', () => { setToken(''); location.reload(); });
  function enter(){
    $('loginView').hidden = true; $('appView').hidden = false; $('logoutBtn').hidden = false;
    loadList();
  }

  /* list */
  let rows = [];
  $('filterForm').addEventListener('submit', e => { e.preventDefault(); loadList(); });
  ['fHideTest', 'fHidePractice'].forEach(id => $(id).addEventListener('change', loadList));
  async function loadList(){
    $('listMsg').textContent = '讀取中…';
    try {
      const data = await (await api(`/api/admin/multi/records?${filterQuery()}`)).json();
      rows = data.records;
      $('listMsg').textContent = `共 ${rows.length} 筆`;
      renderList();
    } catch (err){
      $('listMsg').textContent = err.message;
      if (err.status === 401){ setToken(''); location.reload(); }
    }
  }
  const time = iso => iso ? new Date(iso).toLocaleString('zh-TW', { hour12: false }) : '—';
  const AID = { 1: '點選', 2: '語音打字', 3: '對話' };
  const aidsText = list => (list || []).map(a => AID[a] || a).join('、') || '—';
  function renderList(){
    $('listTable').innerHTML = `<thead><tr><th>存檔時間</th><th>受試者</th><th>餐別</th><th>菜數</th><th>修正次數</th><th>用過的 Aid</th><th>Aid 切換</th><th>進入修改→完成(秒)</th><th>逾時菜數</th><th>AI 模型</th><th>版本</th></tr></thead><tbody>${
      rows.map((r, i) => `<tr class="mm-row" data-i="${i}"><td>${esc(time(r.savedAt))}</td><td>${esc(r.pid)}</td>
        <td>${esc(r.mealLabel)}${r.practice ? '（練習）' : ''}</td><td>${num(r.dishCount)}</td><td>${num(r.correctionCount)}</td>
        <td>${esc(aidsText(r.aidsUsed))}</td><td>${num(r.aidSwitchCount)}</td><td>${num(r.editSec)}</td>
        <td>${r.overtimeDishes ? `<span class="mm-tag t-over">#9 ${num(r.overtimeDishes)}</span>` : '0'}</td>
        <td>${esc(r.aiModel || '—')}</td><td>${esc(r.appVersion || '')}</td></tr>`).join('') || '<tr><td colspan="11">沒有資料</td></tr>'}</tbody>`;
    $('listTable').querySelectorAll('.mm-row').forEach(tr => tr.addEventListener('click', () => {
      $('listTable').querySelectorAll('.mm-row').forEach(x => x.classList.toggle('is-on', x === tr));
      openDetail(rows[Number(tr.dataset.i)].id);
    }));
  }

  /* one meal: 修正紀錄表 (every row from the same record as the list row) */
  const FIELD_LABEL = { name: '菜名', amount: '份量', cooking: '烹調', leftover: '吃了多少', oil: '油', salt: '鹽', sugar: '糖', plate: '盤子大小',
    ratio: '比例', sweetness: '甜度', 'dish-add': '新增菜', 'dish-remove': '刪除菜', 'ingredient-add': '新增食材', note: '備註', unit: '單位', taste: '口味', add: '新增' };
  const fieldLabel = f => FIELD_LABEL[f] || (String(f).startsWith('ingredient:') ? `食材份量：${String(f).slice(11)}` : f);
  const VIA = { tap: '點選', voice: '語音', typed: '打字', suggestion: '選項按鈕', button: '按鈕', typing: '打字', list: '從清單點選' };
  Object.assign(FIELD_LABEL, { 'ingredient-replace': '替換食材', 'ingredient-remove': '拿掉食材', 'ingredient-rename': '改食材' });
  const RENAME_SCOPE = { dish: '改整道菜名', 'dish+ingredient': '菜名和食材一起改', ingredient: '只改食材' };
  const CAT = window.PictaMultiCategories;      // the same rules as the CSV (backend/multi-categories.js)
  // (12/28) grams of a dish: draft → final (eaten); records before 12/28 have none
  const g1 = v => (typeof v === 'number' ? `${v} 克` : '—');
  const gramsHtml = d => (d.gramsStatus ? `<br><small>克數：${d.draft ? `草稿 ${g1(d.draftGrams)} → ` : ''}最終 ${g1(d.finalGrams)}，實際吃 ${g1(d.finalEatenGrams)}</small>` : '');
  const LIMIT_API = { search: '搜尋', browse: '分類', match: '自動比對', similar: '相似食材', kcal: '熱量' };
  function limitHtml(r){       // the foods quota was reached during this meal
    const e = (Array.isArray(r.events) ? r.events : []).find(x => x && x.event === 'foods_limit_reached');
    if (!e) return '';
    const d = e.detail || {};
    return `<p class="mm-limit"><b>這一餐碰到食物資料庫的查詢上限</b>：開始後 ${num(e.t)} 秒起，共 ${num(d.count)} 次（${esc((d.apis || []).map(a => LIMIT_API[a] || a).join('、'))}）。當時可能有食物搜尋不到。</p>`;
  }
  let detailToken = 0;
  async function openDetail(id){
    const box = $('detail');
    const token = ++detailToken;          // a slower earlier answer never overwrites a later click
    box.hidden = false;
    box.innerHTML = '讀取中…';
    try {
      const { record: r } = await (await api(`/api/admin/multi/records/${encodeURIComponent(id)}`)).json();
      if (token !== detailToken) return;
      const t = r.times || {};
      const clock = iso => { const d = new Date(iso); return isNaN(d) ? '—' : d.toLocaleTimeString('zh-TW', { hour12: false }); };
      const secs = (a, b) => (a && b ? Math.round((Date.parse(b) - Date.parse(a)) / 100) / 10 : null);
      const kind = { practice: '練習餐', A: 'Meal A', B: 'Meal B' }[r.mealKind] || '舊版紀錄';
      box.innerHTML = `
        <h2>修正紀錄表</h2>
        <div class="mm-meta"><span>受試者 <b>${esc(r.pid || 'TEST')}</b></span><span>餐別 <b>${esc(kind)}</b></span><span>照片 <b>${esc(r.photo && r.photo.image || r.photo && r.photo.id)}</b></span>
          <span>草稿版本 <b>${esc(r.draftVersion || '—')}</b></span><span>AI 模型 <b>${esc(r.aiModel || '—')}</b></span><span>appVersion <b>${esc(r.appVersion || '—')}</b></span>
          <span>進入修改 → 完成 <b>${num(t.editSec)} 秒</b></span><span>照片 → 完成 <b>${num(t.totalSec)} 秒</b></span>
          <span>修正 <b>${num(r.correctionCount)}</b> 次</span><span>Aid 切換 <b>${num(r.aidSwitchCount)}</b> 次</span><span>Aid 3 追問 <b>${num(r.chat && r.chat.aid3QuestionCount || 0)}</b> 題</span>
          ${r.aiDraft ? `<span>AI 草稿 <b>${esc(r.aiDraft.mode === 'fixed' ? '固定（測試）' : '即時辨識')}</b></span><span>辨識 <b>${num(r.aiDraft.sec)} 秒</b>（重試 ${num(r.aiDraft.retries)} 次）</span>` : ''}
          ${r.editDoneCount != null ? `<span>完成修改 <b>${num(r.editDoneCount)}</b> 次</span>` : ''}</div>
        ${limitHtml(r)}
        ${r.aiDraft && r.aiDraft.raw ? `<details class="mm-raw"><summary>AI 草稿原文</summary><pre style="white-space:pre-wrap;word-break:break-all;font-size:12px">${esc(r.aiDraft.raw)}</pre></details>` : ''}
        <div class="mm-scroll"><table class="mm-table"><thead><tr><th>#</th><th>時間</th><th>開始後(秒)</th><th>Aid</th><th>方式</th><th>菜</th><th>欄位</th><th>改前 → 改後</th><th>資訊類型</th><th>偏誤類別</th><th>Table 4 資訊類型</th><th>系統自動</th><th>需要複查</th></tr></thead><tbody>
        ${(r.corrections || []).map(c => `<tr><td>${num(c.seq)}</td><td>${clock(c.at)}</td><td>${num(c.t)}</td><td>${esc(AID[c.aid] || '')}</td><td>${esc(VIA[c.via || c.method] || c.via || c.method || '')}${c.confirmed ? '（確認後）' : ''}${c.taps > 1 ? `（連點 ${c.taps} 次）` : ''}</td>
          <td>${c.dishNo == null ? '' : num(c.dishNo)} ${esc(c.dishName)}${c.dishDraftName && c.dishDraftName !== c.dishName ? `<br><small>草稿：${esc(c.dishDraftName)}</small>` : ''}</td><td>${esc(fieldLabel(c.field))}${RENAME_SCOPE[c.renameScope] ? `<br><small>${RENAME_SCOPE[c.renameScope]}</small>` : ''}</td>
          <td>${esc(c.from || '（無）')}<span class="mm-arrow">→</span>${esc(c.to || '（無）')}${c.netZero ? '（改回原值）' : ''}</td>
          <td>${esc(c.infoType || '')}</td><td>${esc(c.biasType || '')}</td>
          <td>${esc(CAT.table4InfoType(c) || '')}</td><td>${CAT.isSystemAuto(c) ? '系統自動' : ''}</td><td>${CAT.needsHiddenCheck(c) ? '需要複查' : ''}</td></tr>`).join('') || '<tr><td colspan="13">沒有修正</td></tr>'}
        </tbody></table></div>
        <h3>每道菜：草稿 → 最終</h3>
        <div class="mm-scroll"><table class="mm-table"><thead><tr><th>#</th><th>菜名</th><th>食材</th><th>份量</th><th>烹調／甜度</th><th>吃了多少</th><th>油／鹽／糖</th><th>用過的 Aid</th><th>第一次 → 最後一次修正</th><th>停留(秒)</th><th>逾時</th></tr></thead><tbody>
        ${(r.dishes || []).map(d => { const dr = d.draft || {}; const span = secs(d.firstEditAt, d.lastEditAt); const over = (d.dwellSec || 0) > 300 || (span || 0) > 300;
          const diff = (a, b) => (a != null && a !== '' && String(a) !== String(b) ? `<small>${esc(a)} →</small> ` : '') + esc(b == null || b === '' ? '—' : b);
          const ex = ['oil', 'salt', 'sugar'].map(k => d[k] && d[k].text ? d[k].text : '').map(x => x || '—').join('／');
          return `<tr><td>${num(d.no)}</td><td>${d.draft ? diff(dr.name, d.name) : esc(d.name) + '<br><small>（使用者補充）</small>'}</td>
            <td>${diff((dr.ingredients || []).map(i => (i && i.name) || i).join('、'), (d.ingredients || []).map(i => i.name || i).join('、'))}${matchHtml(d)}</td><td>${diff(dr.amountText, d.amountText)}${gramsHtml(d)}</td>
            <td>${d.category === 'beverage' ? diff(dr.sweetness, d.sweetness) : diff(dr.cooking, d.cooking)}</td><td>${esc(d.leftoverText || '—')}</td><td>${esc(ex)}</td><td>${esc(aidsText(d.aidsUsed))}</td>
            <td>${d.firstEditAt ? `${clock(d.firstEditAt)} → ${clock(d.lastEditAt)}` : '—'}</td><td>${num(d.dwellSec)}</td><td>${over ? '<span class="mm-tag t-over">#9 逾時</span>' : ''}</td></tr>`; }).join('')}
        </tbody></table></div>
        ${Array.isArray(r.deletedDishes) && r.deletedDishes.length ? `<h3>受試者刪除的菜（自己新增後又刪除，不算進最終菜色和熱量）</h3>
        <div class="mm-scroll"><table class="mm-table"><thead><tr><th>#</th><th>菜名</th><th>食材</th><th>份量</th><th>刪除時間</th><th>Aid</th><th>方式</th></tr></thead><tbody>
        ${r.deletedDishes.map(d => `<tr><td>${num(d.no)}</td><td>${esc(d.name)}</td><td>${esc((d.ingredients || []).map(i => i.name || i).join('、'))}${matchHtml(d)}</td><td>${esc(d.amountText || '—')}</td>
          <td>${clock(d.deletedAt)}</td><td>${esc(AID[d.deletedAid] || '')}</td><td>${esc(VIA[d.deletedVia] || d.deletedVia || '')}</td></tr>`).join('')}
        </tbody></table></div>` : ''}
        <h3>Aid 選擇與切換</h3>
        <div class="mm-scroll"><table class="mm-table"><thead><tr><th>時間</th><th>開始後(秒)</th><th>從</th><th>到</th></tr></thead><tbody>
        ${(r.aidSwitches || []).map(a => `<tr><td>${clock(a.at)}</td><td>${num(a.t)}</td><td>${esc(AID[a.from] || '（第一次選）')}</td><td>${esc(AID[a.to] || '')}</td></tr>`).join('') || '<tr><td colspan="4">沒有進入修改</td></tr>'}
        </tbody></table></div>
        <h3>語音打字輸入／對話（語音的原始轉錄另外列出）</h3>
        <div class="mm-scroll"><table class="mm-table"><thead><tr><th>時間</th><th>Aid</th><th>誰</th><th>內容</th><th>方式／結果</th><th>語音原始轉錄</th></tr></thead><tbody>
        ${((r.chat && r.chat.messages) || []).map(m => `<tr><td>${clock(m.at)}</td><td>${esc(AID[m.aid] || '')}</td><td>${m.role === 'user' ? '受試者' : 'AI'}</td><td>${esc(m.text)}${m.failed ? '（送出失敗）' : ''}</td>
          <td>${esc(m.role === 'user' ? (VIA[m.via || m.method] || '') : [m.isClarification ? '追問' : '', m.decision ? { confirmed: '受試者確認', declined: '受試者說不用', skipped: '沒有回應' }[m.decision] : '', m.dropped && m.dropped.length ? `擋掉 ${m.dropped.length} 項（沒說的數字／食物）` : ''].filter(Boolean).join('、'))}</td>
          <td>${esc(m.voiceTranscript || '')}</td></tr>`).join('') || '<tr><td colspan="6">沒有</td></tr>'}
        </tbody></table></div>`;
    } catch (err){ if (token === detailToken) box.textContent = err.message; }
  }

  /* downloads (with the header, saved as blobs) */
  async function download(format, name){
    try {
      const res = await api(`/api/admin/multi/export?format=${format}&${filterQuery()}`);
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${name}-${new Date().toISOString().slice(0, 10)}.${format === 'json' ? 'json' : 'csv'}`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (err){ $('listMsg').textContent = err.message; }
  }
  $('dlDishes').addEventListener('click', () => download('csv', 'pictameal-multi-dishes'));
  $('dlCorr').addEventListener('click', () => download('corrections', 'pictameal-multi-corrections'));
  $('dlJson').addEventListener('click', () => download('json', 'pictameal-multi'));

  if (getToken()) api('/api/admin/check').then(enter).catch(() => setToken(''));
})();
