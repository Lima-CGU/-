/* PICTAMEAL 多模態版後台 — reads /api/admin/multi/* only (Firestore multi_meals).
   The password (ADMIN_TOKEN) stays in sessionStorage, sent as Authorization. */
(function (){
  'use strict';
  const BACKEND_URL = 'https://xianghu-backend.onrender.com';
  const TOKEN_KEY = 'pictameal:adminToken';
  const TEST_PIDS = ['TEST', 'DEVTEST'];
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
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
  async function loadList(){
    $('listMsg').textContent = '讀取中…';
    try {
      const data = await (await api(`/api/admin/multi/records?${pidQuery()}`)).json();
      rows = data.records.filter(r => !($('fHideTest').checked && TEST_PIDS.includes(r.pid)));
      $('listMsg').textContent = `共 ${rows.length} 筆`;
      renderList();
    } catch (err){
      $('listMsg').textContent = err.message;
      if (err.status === 401){ setToken(''); location.reload(); }
    }
  }
  const time = iso => iso ? new Date(iso).toLocaleString('zh-TW', { hour12: false }) : '—';
  function renderList(){
    $('listTable').innerHTML = `<thead><tr><th>存檔時間</th><th>受試者</th><th>照片</th><th>菜數</th><th>修正次數</th><th>追問</th><th>推測欄位</th><th>總時間(秒)</th><th>看情境卡(秒)</th><th>總熱量</th></tr></thead><tbody>${
      rows.map((r, i) => `<tr class="mm-row" data-i="${i}"><td>${esc(time(r.savedAt))}</td><td>${esc(r.pid)}</td><td>${esc(r.photoId)}${r.demo ? '（示範）' : ''}</td><td>${num(r.dishCount)}</td>
        <td>${num(r.correctionCount)}</td><td>${num(r.followupCount)}</td><td>${num(r.inferredFieldCount)}</td><td>${num(r.totalSec)}</td><td>${num(r.cardViewSec)}</td><td>${typeof r.totalKcal === 'number' ? Math.round(r.totalKcal) : '—'}</td></tr>`).join('')}</tbody>`;
    $('listTable').querySelectorAll('.mm-row').forEach(tr => tr.addEventListener('click', () => {
      $('listTable').querySelectorAll('.mm-row').forEach(x => x.classList.toggle('is-on', x === tr));
      openDetail(rows[Number(tr.dataset.i)].id);
    }));
  }

  /* one meal: 修正紀錄表 */
  const FIELD_LABEL = { amount: '份量 amount', unit: '單位 unit', name: '名稱 name', taste: '口味 taste', cooking: '做法 cooking', add: '新增 add', delete: '刪除 delete', note: '備註 note' };
  const METHOD_LABEL = { button: '按鈕 button', typing: '打字 typing', voice: '語音 voice' };
  const PHASE_LABEL = { draft: '草稿修正', followup: 'AI 追問', saved: '存檔後' };
  const srcTag = s => s === 'user_edited' ? '<span class="mm-tag t-edit">user_edited</span>' : s === 'user_confirmed' ? '<span class="mm-tag t-ok">user_confirmed</span>'
    : s === 'ai_inferred' ? '<span class="mm-tag t-ai">ai_inferred</span>' : esc(s || '—');
  async function openDetail(id){
    const box = $('detail');
    box.hidden = false;
    box.innerHTML = '讀取中…';
    try {
      const { record: r } = await (await api(`/api/admin/multi/records/${encodeURIComponent(id)}`)).json();
      const t = r.times || {};
      const start = t.startedAt ? Date.parse(t.startedAt) : null;
      const clock = iso => { const d = new Date(iso); return isNaN(d) ? '—' : d.toLocaleTimeString('zh-TW', { hour12: false }); };
      box.innerHTML = `
        <h2>修正紀錄表</h2>
        <div class="mm-meta"><span>受試者 <b>${esc(r.pid)}</b></span><span>照片 <b>${esc(r.photo && r.photo.id)}</b>${r.demo ? '（示範）' : ''}</span>
          <span>開始 → 存檔 <b>${num(t.totalSec)} 秒</b></span><span>看情境卡 <b>${num(t.cardViewSec)} 秒</b>（再打開 ${num(t.cardReopenCount || 0)} 次，${num(t.cardReopenSec || 0)} 秒）</span>
          <span>修正 <b>${num(r.correctionCount)}</b> 次</span><span>AI 追問 <b>${num(r.followupCount)}</b> 題</span></div>
        <div class="mm-scroll"><table class="mm-table"><thead><tr><th>時間</th><th>開始後(秒)</th><th>階段</th><th>食物</th><th>欄位</th><th>原值 → 新值</th><th>方式</th><th>來源</th><th>語音原始轉錄</th></tr></thead><tbody>
        ${(r.corrections || []).map(c => `<tr><td>${clock(c.at)}</td><td>${num(c.t)}</td><td>${esc(PHASE_LABEL[c.phase] || c.phase)}</td>
          <td>${c.dishNo == null ? '' : num(c.dishNo)} ${esc(c.dishName)}</td><td>${esc(FIELD_LABEL[c.field] || c.field)}</td>
          <td>${c.kind === 'confirm' ? `${esc(c.to)}（確認，沒有改）` : `${esc(c.from || '（無）')}<span class="mm-arrow">→</span>${esc(c.to)}`}</td>
          <td>${esc(METHOD_LABEL[c.method] || c.method)}</td><td>${srcTag(c.source)}</td><td>${esc(c.voiceTranscript || '')}</td></tr>`).join('') || '<tr><td colspan="9">沒有修正</td></tr>'}
        </tbody></table></div>
        <h3>每個欄位的來源</h3>
        <div class="mm-scroll"><table class="mm-table"><thead><tr><th>#</th><th>AI 辨識</th><th>名稱</th><th>份量</th><th>做法</th><th>口味</th><th>熱量</th></tr></thead><tbody>
        ${(r.dishes || []).map(d => { const s = d.fieldSource || {}; return `<tr><td>${num(d.no)}</td><td>${esc(d.aiName || '（使用者補充）')}</td>
          <td>${esc(d.name)} ${srcTag(s.name)}</td><td>${esc(d.amountText)} ${srcTag(s.amount)}</td><td>${esc(d.cooking ?? '—')} ${s.cooking === 'na' ? '' : srcTag(s.cooking)}</td>
          <td>${esc(d.taste ?? '—')} ${s.taste === 'na' ? '' : srcTag(s.taste)}</td><td>${d.nutrition && d.nutrition.status === 'ok' ? num(Math.round(d.nutrition.kcal)) + ' kcal' : '—'}</td></tr>`; }).join('')}
        </tbody></table></div>
        <h3>AI 追問</h3>
        <div class="mm-scroll"><table class="mm-table"><thead><tr><th>題</th><th>問題</th><th>回答</th><th>方式</th><th>份量</th><th>回答花(秒)</th></tr></thead><tbody>
        ${(r.followups || []).map(f => `<tr><td>${num(f.no)}</td><td>${esc(f.question)}</td><td>${esc(f.answerText || f.answer || '（沒有回答）')}</td><td>${esc(METHOD_LABEL[f.method] || f.method || '')}</td>
          <td>${esc(f.amountBefore)} → ${esc(f.amountAfter || '')}</td><td>${num(f.answerSec)}</td></tr>`).join('') || '<tr><td colspan="6">沒有追問</td></tr>'}
        </tbody></table></div>
        <h3>對話（語音的原始轉錄另外列出）</h3>
        <div class="mm-scroll"><table class="mm-table"><thead><tr><th>時間</th><th>誰</th><th>送給 AI 的文字</th><th>方式</th><th>語音原始轉錄</th></tr></thead><tbody>
        ${((r.chat && r.chat.messages) || []).map(m => `<tr><td>${clock(m.at)}</td><td>${m.role === 'user' ? '受試者' : 'AI'}</td><td>${esc(m.text)}</td>
          <td>${esc(METHOD_LABEL[m.method] || m.method || '')}</td><td>${esc(m.voiceTranscript || '')}</td></tr>`).join('')}
        </tbody></table></div>`;
    } catch (err){ box.textContent = err.message; }
  }

  /* downloads (with the header, saved as blobs) */
  async function download(format, name){
    try {
      const res = await api(`/api/admin/multi/export?format=${format}&${pidQuery()}`);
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
