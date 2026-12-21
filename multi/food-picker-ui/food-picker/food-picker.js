/* PICTAMEAL food picker — the "改菜名" search sheet.  Plain JS, no dependencies.
 *
 *   FoodPicker.open({ root, foods, title, currentName, suggestions, confirmVerb,
 *                     dbHint, freeLabel(q), freeHint, noDbNote, context,
 *                     onConfirm(payload), onCancel() })
 *
 * `foods` is the database (array of objects, see FoodPicker.fromCompact).
 * PICTAMEAL 多模態版 (12/21) passes `api` instead: { search(q) → Promise<{total, items, near}>,
 *   categories() → Promise<{groups}>, browse(path) → Promise<{path, groups, items, total}> } — the
 *   database stays on the server (the teacher's 1000 items are private); ids may be strings.
 * Leave it out, or pass [], to run WITHOUT a database: the sheet then only lets
 * the user type a name, and onConfirm gets matchType "free".
 *
 * Helpers for the host app:  FoodPicker.fromCompact(rows), .normalize(foods), .basisLabel(food),
 * .unitsFor(food), .findExact(foods, name), .pickPreferred(list), .MEASURED
 *
 * Pair with food-picker.css.  All class names start with "pk".
 */
(function (global) {
  'use strict';

  /* ---------------- data helpers ---------------- */
  var MEASURED = { '公克(g)': '公克', '毫升(c.c.)': '毫升' };
  var FOODS = []; // set by open()
  var API = null;  // set by open(): async server search instead of FOODS
  var seen = {};   // id -> food, every row the server has shown in this sheet

  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function squash(s) { return String(s).replace(/\s+/g, ''); }
  function fmtKcal(n) { return n >= 10 ? String(Math.round(n)) : String(Math.round(n * 10) / 10); }

  // rows of [id, name, category, subCategory, detailCategory, unit, kcal, refWeightG] -> objects
  function fromCompact(rows) {
    return (rows || []).map(function (r) {
      return { id: r[0], name: r[1], category: r[2], subCategory: r[3], detailCategory: r[4], unit: r[5], kcal: r[6], refWeightG: r[7] };
    });
  }
  // Use this when you load data/foods.json directly instead of foods.compact.js:
  // keeps only the fields the picker reads, fills missing levels with '' and applies
  // the one category merge the team uses (傳統地方小吃 -> 傳統/地方小吃).
  var CATEGORY_ALIAS = { '傳統地方小吃': '傳統/地方小吃' };
  function normalize(foods) {
    return (foods || []).map(function (f) {
      return { id: f.id, name: f.name, category: CATEGORY_ALIAS[f.category] || f.category, subCategory: f.subCategory || '', detailCategory: f.detailCategory || '',
        unit: f.unit, kcal: f.kcal, refWeightG: f.refWeightG == null ? null : f.refWeightG };
    });
  }
  // "每 1 碗" / "每 100 公克"
  function basisLabel(f) {
    return MEASURED[f.unit] ? '每 ' + (f.refWeightG || 100) + ' ' + MEASURED[f.unit] : '每 1 ' + f.unit;
  }
  function metaLine(f) { return f.category + ' · ' + basisLabel(f) + ' · ' + fmtKcal(f.kcal) + ' kcal'; }
  // Units a portion editor may offer for a matched item: only ones that convert.
  // Works on a food object or on anything with { unit, refWeightG }. null = unknown.
  function unitsFor(m) {
    if (!m) return null;
    if (MEASURED[m.unit]) return [MEASURED[m.unit] === '公克' ? '克' : '毫升'];
    var u = [m.unit];
    if (m.refWeightG) u.push('克');
    return u;
  }
  // every item whose name is exactly `name` (spaces ignored)
  function findExact(foods, name) {
    var q = squash(name);
    return (foods || []).filter(function (x) { return squash(x.name) === q; });
  }
  // When several items share a name, prefer the one measured in a household unit
  // (碗, 片, 個) that also converts to grams: that is how people think of a portion.
  function pickPreferred(list) {
    if (!list || !list.length) return null;
    return list.filter(function (x) { return !MEASURED[x.unit] && x.refWeightG; })[0] || list[0];
  }

  /* ---------------- search ---------------- */
  var MAX_ROWS = 60;

  function searchByName(query) {
    var q = squash(query), out = [];
    FOODS.forEach(function (f) {
      var n = squash(f.name), i = n.indexOf(q);
      if (i >= 0) out.push({ f: f, rank: n === q ? 0 : i === 0 ? 1 : 2, len: n.length, at: i, span: q.length });
    });
    out.sort(function (a, b) { return a.rank - b.rank || a.len - b.len; });
    return out;
  }

  // longest common substring: returns [length, end index in b]
  function lcs(a, b) {
    var best = 0, end = 0, prev = new Array(b.length + 1).fill(0);
    for (var i = 1; i <= a.length; i++) {
      var cur = new Array(b.length + 1).fill(0);
      for (var j = 1; j <= b.length; j++) {
        if (a[i - 1] === b[j - 1]) { cur[j] = prev[j - 1] + 1; if (cur[j] > best) { best = cur[j]; end = j; } }
      }
      prev = cur;
    }
    return [best, end];
  }

  // "similar" = shares >= 2 chars in a row, covers >= 2/3 of the query, and ends in the same character
  function searchNear(query) {
    var q = squash(query), out = [];
    if (q.length < 2) return out;
    FOODS.forEach(function (f) {
      var n = squash(f.name), r = lcs(q, n);
      if (r[0] >= 2 && r[0] / q.length >= 2 / 3 && n.slice(-1) === q.slice(-1)) out.push({ f: f, score: r[0], len: n.length, at: r[1] - r[0], span: r[0] });
    });
    out.sort(function (a, b) { return b.score - a.score || a.len - b.len; });
    return out.slice(0, 5);
  }

  function highlight(name, at, span) {
    var n = squash(name);
    if (n !== name) return esc(name); // names with spaces: skip highlight, stay correct
    return esc(n.slice(0, at)) + '<mark>' + esc(n.slice(at, at + span)) + '</mark>' + esc(n.slice(at + span));
  }

  /* ---------------- category browse ---------------- */
  var LEVELS = ['category', 'subCategory', 'detailCategory'];

  function browseView(path) {
    path = path.slice();
    for (;;) {
      var items = FOODS.filter(function (f) { return path.every(function (p, i) { return f[LEVELS[i]] === p; }); });
      if (path.length >= LEVELS.length) return { path: path, items: items, groups: null };
      var counts = {};
      items.forEach(function (f) { var k = f[LEVELS[path.length]]; counts[k] = (counts[k] || 0) + 1; });
      var keys = Object.keys(counts);
      if (keys.length === 1) { path.push(keys[0]); continue; } // single branch: skip the level
      keys.sort(function (a, b) { return a.localeCompare(b, 'zh-Hant'); });
      return { path: path, items: items, groups: keys.map(function (k) { return { label: k, count: counts[k] }; }) };
    }
  }

  /* ---------------- component ---------------- */
  var ICON_X = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  var ICON_MAG = '<svg class="pk-mag" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>';
  var ICON_CHECK = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>';
  var ICON_CHEV = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';

  var el, opts, st, input, body, bar, timer, token = 0;

  function hasDb() { return !!API || FOODS.length > 0; }
  var idEq = function (a, b) { return String(a) === String(b); };
  function remember(list) { (list || []).forEach(function (f) { seen[String(f.id)] = f; }); return list || []; }
  // server search, debounced; a late answer for an older query is dropped
  function runSearch() {
    clearTimeout(timer);
    var q = squash(st.query);
    if (!API || !q) { st.result = null; return; }
    st.result = { q: q, loading: true };
    var my = ++token;
    timer = setTimeout(function () {
      API.search(st.query.trim()).then(function (r) {
        if (!el || my !== token) return;
        st.result = { q: q, total: r.total || 0, items: remember(r.items), near: remember(r.near) };
        render(true);
      }, function () {
        if (!el || my !== token) return;
        st.result = { q: q, failed: true };
        render(true);
      });
    }, 220);
  }
  function runBrowse() {
    if (!API) return;
    var my = ++token, path = st.path.slice();
    st.view = { loading: true, path: path };
    (path.length ? API.browse(path) : API.categories().then(function (r) { return { path: [], groups: r.groups, items: null }; })).then(function (v) {
      if (!el || my !== token) return;
      remember(v.items);
      st.view = v;
      if (v.path) st.path = v.path.slice();
      render();
    }, function () { if (el && my === token) { st.view = { failed: true, path: path }; render(); } });
  }

  function open(o) {
    if (el) close();
    opts = o;
    FOODS = o.foods || [];
    API = o.api || null;
    seen = {};
    st = { query: '', browsing: false, path: [], sel: null, via: 'search', result: null, view: null };
    el = document.createElement('div');
    el.className = 'pk is-enter';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', o.title);
    el.innerHTML =
      '<div class="pk-top"><button type="button" class="pk-icon-btn" data-act="close" aria-label="關閉，不更改">' + ICON_X + '</button><h2>' + esc(o.title) + '</h2></div>' +
      (o.currentName ? '<div class="pk-current">目前：<b>' + esc(o.currentName) + '</b></div>' : '<div class="pk-current">' + esc(o.emptyCurrent || '挑一個食材加進這道菜') + '</div>') +
      '<div class="pk-search">' + ICON_MAG +
        '<input type="search" id="pkInput" placeholder="輸入食物名稱，例如：高麗菜" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" aria-label="食物名稱">' +
        '<button type="button" class="pk-clear" data-act="clear" aria-label="清除輸入" hidden>' + ICON_X + '</button></div>' +
      '<div class="pk-body" id="pkBody"></div>' +
      '<div class="pk-bar" id="pkBar"></div>';
    o.root.appendChild(el);
    input = el.querySelector('#pkInput');
    body = el.querySelector('#pkBody');
    bar = el.querySelector('#pkBar');

    el.addEventListener('click', onClick);
    input.addEventListener('input', function () {
      st.query = input.value;
      st.browsing = false;
      st.sel = null;
      runSearch();
      render();
    });
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); input.blur(); } });
    // Esc anywhere while the sheet is open (focus may be on <body> after a list re-renders)
    document.addEventListener('keydown', onKey);

    render();
    requestAnimationFrame(function () { el.classList.remove('is-enter'); });
    setTimeout(function () { try { input.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }, 260);
  }

  function onKey(e) { if (e.key === 'Escape' && el) cancel(); }
  function close() { clearTimeout(timer); token++; document.removeEventListener('keydown', onKey); if (el) { el.remove(); el = null; } }
  function cancel() { var cb = opts && opts.onCancel; close(); if (cb) cb(); }

  function onClick(e) {
    var t = e.target.closest('[data-act],[data-id],[data-chip],[data-cat],[data-crumb]');
    if (!t || !el.contains(t)) return;
    if (t.dataset.act === 'close') return cancel();
    if (t.dataset.act === 'clear') { input.value = ''; st.query = ''; st.sel = null; st.browsing = false; runSearch(); render(); input.focus(); return; }
    if (t.dataset.act === 'browse') { st.browsing = true; st.path = []; st.sel = null; input.value = ''; st.query = ''; runSearch(); runBrowse(); render(); return; }
    if (t.dataset.act === 'search') { st.browsing = false; st.sel = null; render(); input.focus(); return; }
    if (t.dataset.act === 'free') { st.sel = { free: true }; st.via = 'free'; render(); return; }
    if (t.dataset.act === 'confirm') return confirm();
    if (t.dataset.chip !== undefined) { input.value = t.dataset.chip; st.query = t.dataset.chip; st.sel = null; runSearch(); render(); input.focus(); return; }
    if (t.dataset.cat !== undefined) { st.path = st.path.concat(t.dataset.cat); runBrowse(); render(); body.scrollTop = 0; return; }
    if (t.dataset.crumb !== undefined) { st.path = st.path.slice(0, Number(t.dataset.crumb)); runBrowse(); render(); body.scrollTop = 0; return; }
    if (t.dataset.id !== undefined) {
      st.sel = { id: t.dataset.id };
      st.via = t.dataset.via;
      render(true);
    }
  }

  function foodById(id) { return API ? seen[String(id)] : FOODS.filter(function (x) { return idEq(x.id, id); })[0]; }

  function confirm() {
    if (!st.sel) return;
    var payload;
    if (st.sel.free) {
      var nm = squash(st.query) ? st.query.trim() : '';
      payload = { matchType: 'free', name: nm, basisLabel: null, via: 'free', query: st.query, context: opts.context };
    } else {
      var f = foodById(st.sel.id);
      var est = st.via === 'near';
      payload = { matchType: est ? 'estimate' : 'db', name: est ? st.query.trim() : f.name, basisLabel: basisLabel(f), via: st.via, query: st.query,
        food: { id: f.id, name: f.name, category: f.category, subCategory: f.subCategory, detailCategory: f.detailCategory, unit: f.unit, kcal: f.kcal, refWeightG: f.refWeightG },
        context: opts.context };
    }
    var cb = opts.onConfirm;
    close();
    if (cb) cb(payload);
  }

  function rowHtml(f, via, at, span) {
    var sel = st.sel && idEq(st.sel.id, f.id);
    if (API && via !== 'browse' && at == null) { var qq = squash(st.query), ii = squash(f.name).indexOf(qq); if (qq && ii >= 0) { at = ii; span = qq.length; } }
    var nm = (span ? highlight(f.name, at, span) : esc(f.name)) + (f.alias ? '<small class="pk-alias">（又稱 ' + esc(f.alias) + '）</small>' : '');
    return '<li><button type="button" class="pk-row' + (sel ? ' is-sel' : '') + '" data-id="' + esc(f.id) + '" data-via="' + via + '" aria-pressed="' + (sel ? 'true' : 'false') + '">' +
      '<span><span class="pk-row-name">' + nm + '</span><span class="pk-row-meta">' + esc(metaLine(f)) + '</span></span>' +
      '<span class="pk-row-check">' + ICON_CHECK + '</span></button></li>';
  }

  function freeRow() {
    var q = st.query.trim();
    if (!q) return '';
    var sel = st.sel && st.sel.free;
    var label = opts.freeLabel ? opts.freeLabel(q) : '直接用我輸入的「' + q + '」';
    return '<div class="pk-free-wrap"><button type="button" class="pk-row is-free' + (sel ? ' is-sel' : '') + '" data-act="free" aria-pressed="' + (sel ? 'true' : 'false') + '">' +
      '<span><span class="pk-row-name">' + esc(label) + '</span><span class="pk-row-meta">' + esc(opts.freeHint || '沒有熱量資料') + '</span></span>' +
      '<span class="pk-row-check">' + ICON_CHECK + '</span></button></div>';
  }

  function browseLink(label, sub, extraStyle) {
    return '<button type="button" class="pk-biglink" data-act="browse"' + (extraStyle ? ' style="' + extraStyle + '"' : '') + '><div>' + label + '<span>' + sub + '</span></div>' + ICON_CHEV + '</button>';
  }

  function render(keepScroll) {
    var top = body.scrollTop;
    el.querySelector('.pk-clear').hidden = !st.query;
    var q = st.query.trim(), html = '';
    var chips = (opts.suggestions || []).map(function (s) { return '<button type="button" class="pk-chip" data-chip="' + esc(s) + '">' + esc(s) + '</button>'; }).join('');

    if (!hasDb()) {
      // No database: this is only a name editor. Typing a name is enough; nothing to choose from.
      if (q) { st.sel = { free: true }; st.via = 'free'; } else st.sel = null;
      html = (chips && !q ? '<p class="pk-note"><b>建議的名稱</b>，點一下就會帶入：</p><div class="pk-chips">' + chips + '</div>' : '') +
        '<p class="pk-note">' + esc(opts.noDbNote || (q ? '沒有連接食物資料庫，輸入的名稱會直接使用，沒有熱量資料。' : '輸入名稱後，按下面的確認。')) + '</p>';
    } else if (st.browsing) {
      html = browseHtml();
    } else if (!q) {
      html = (chips ? '<p class="pk-note"><b>建議的名稱</b>，點一下就會幫你搜尋：</p><div class="pk-chips">' + chips + '</div>' : '') +
        browseLink('用分類找', '不知道名稱時，一層一層點選');
    } else if (API) {
      html = apiResultHtml(q);
    } else {
      var hits = searchByName(q);
      if (hits.length) {
        var shown = hits.slice(0, MAX_ROWS);
        html = '<p class="pk-note">找到 <b>' + hits.length + '</b> 項' + (hits.length > MAX_ROWS ? '，只顯示前 ' + MAX_ROWS + ' 項，多打幾個字可以縮小範圍' : '，請點選正確的那一項') + '</p>' +
          '<ul class="pk-list">' + shown.map(function (h) { return rowHtml(h.f, 'search', h.at, h.span); }).join('') + '</ul>' + freeRow();
      } else {
        var near = searchNear(q);
        if (near.length) {
          html = '<p class="pk-note">找不到「<b>' + esc(q) + '</b>」。你是不是要找下面這些？選一個，<b>名稱仍保留你輸入的</b>，熱量用它來估算：</p>' +
            '<ul class="pk-list">' + near.map(function (h) { return rowHtml(h.f, 'near', h.at, h.span); }).join('') + '</ul>' + freeRow();
        } else {
          html = '<div class="pk-empty">找不到「<b>' + esc(q) + '</b>」。<br>你可以直接用這個名稱，或改用分類找。</div>' + freeRow() +
            '<div class="pk-free-wrap">' + browseLink('用分類找', '一層一層點選') + '</div>';
        }
      }
    }
    body.innerHTML = html;
    body.scrollTop = keepScroll ? top : 0;
    renderBar();
  }

  function apiResultHtml(q) {
    var r = st.result;
    if (!r || r.loading) return '<p class="pk-note">搜尋中…</p>';
    if (r.failed) return '<p class="pk-note">連線有點慢，請再打一次字，或直接用自己輸入的名稱。</p>' + freeRow();
    if (r.items.length) {
      return '<p class="pk-note">找到 <b>' + r.total + '</b> 項' + (r.total > r.items.length ? '，只顯示前 ' + r.items.length + ' 項，多打幾個字可以縮小範圍' : '，請點選正確的那一項') + '</p>' +
        '<ul class="pk-list">' + r.items.map(function (f) { return rowHtml(f, 'search'); }).join('') + '</ul>' + freeRow();
    }
    if (r.near.length) {
      return '<p class="pk-note">找不到「<b>' + esc(q) + '</b>」。你是不是要找下面這些？選一個，<b>名稱仍保留你輸入的</b>，熱量用它來估算：</p>' +
        '<ul class="pk-list">' + r.near.map(function (f) { return rowHtml(f, 'near'); }).join('') + '</ul>' + freeRow();
    }
    return '<div class="pk-empty">找不到「<b>' + esc(q) + '</b>」。<br>你可以直接用這個名稱，或改用分類找。</div>' + freeRow() +
      '<div class="pk-free-wrap">' + browseLink('用分類找', '一層一層點選') + '</div>';
  }

  function browseHtml() {
    var v = API ? st.view : browseView(st.path);
    if (API && (!v || v.loading)) return '<button type="button" class="pk-biglink" data-act="search" style="min-height:48px;margin-bottom:10px">回到文字搜尋</button><p class="pk-note">載入中…</p>';
    if (API && v.failed) return '<button type="button" class="pk-biglink" data-act="search" style="min-height:48px;margin-bottom:10px">回到文字搜尋</button><p class="pk-note">連線有點慢，請再點一次分類。</p>';
    var labels = [];
    v.path.forEach(function (p, i) { if (!p) return; if (labels.length === 0 || labels[labels.length - 1].label !== p) labels.push({ label: p, upto: i + 1 }); });
    var crumbs = '<button type="button" class="pk-crumb" data-crumb="0">全部分類</button>' +
      labels.map(function (c, i) {
        var last = i === labels.length - 1 && !v.groups;
        return '<span aria-hidden="true">›</span><button type="button" class="pk-crumb" data-crumb="' + c.upto + '"' + (last ? ' aria-current="true"' : '') + '>' + esc(c.label) + '</button>';
      }).join('');
    var head = '<button type="button" class="pk-biglink" data-act="search" style="min-height:48px;margin-bottom:10px">回到文字搜尋</button><div class="pk-crumbs">' + crumbs + '</div>';
    if (v.groups) {
      return head + '<ul class="pk-list">' + v.groups.map(function (g) {
        return '<li><button type="button" class="pk-biglink" data-cat="' + esc(g.label) + '"><div>' + esc(g.label || '其他') + ' <span class="pk-count" style="display:inline">· ' + g.count + ' 項</span></div>' + ICON_CHEV + '</button></li>';
      }).join('') + '</ul>';
    }
    var items = v.items.slice().sort(function (a, b) { return a.name.localeCompare(b.name, 'zh-Hant'); });
    var total = v.total != null ? v.total : items.length;
    return head + '<p class="pk-note">共 <b>' + total + '</b> 項' + (total > items.length ? '，只顯示前 ' + items.length + ' 項，可以改用文字搜尋' : '，請點選正確的那一項') + '</p><ul class="pk-list">' + items.map(function (f) { return rowHtml(f, 'browse'); }).join('') + '</ul>';
  }

  function renderBar() {
    if (!st.sel) {
      bar.innerHTML = '<button type="button" class="pk-btn pk-btn-primary" disabled>確認</button><p class="pk-hint">' + esc(hasDb() ? '請先點選一個食物' : '請先輸入名稱') + '</p>';
      return;
    }
    var picked = st.sel.free ? null : foodById(st.sel.id);
    if (!st.sel.free && !picked) { st.sel = null; return renderBar(); }
    var label = st.sel.free ? st.query.trim() : picked.name;
    var verb = opts.confirmVerb || '改成';
    var est = !st.sel.free && st.via === 'near';
    var btn = est ? '確認用「' + label + '」估算' : '確認' + verb + '「' + label + '」';
    var hint = st.sel.free ? (opts.freeHint || '這個名稱沒有熱量資料')
      : est ? '名稱保留「' + st.query.trim() + '」，熱量以「' + label + '」估算，不是準確值' + (opts.dbHint ? '；' + opts.dbHint : '')
      : (opts.dbHint || '點上方其他食物可以改選');
    bar.innerHTML = '<button type="button" class="pk-btn pk-btn-primary" data-act="confirm">' + esc(btn) + '</button><p class="pk-hint">' + esc(hint) + '</p>';
  }

  global.FoodPicker = {
    open: open, close: close,
    fromCompact: fromCompact, normalize: normalize, basisLabel: basisLabel, unitsFor: unitsFor,
    findExact: findExact, pickPreferred: pickPreferred, MEASURED: MEASURED
  };
})(window);
