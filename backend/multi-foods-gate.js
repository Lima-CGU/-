/**
 * 多模態版：食物資料庫（老師的 1000 筆，'f…' id）的查詢上限 — 每個 IP 在 10 分鐘內最多看到幾筆「不同的」老師資料，
 * 避免有人用很多次小查詢把整張表拼回來。公開的 TFND（'t…' id）不算、也不擋。
 *
 * 搜尋、瀏覽分類、自動比對、找相似食材、熱量（/api/multi/kcal）都用同一個上限（server.js foodsGate）。
 * 到了上限：沒看過的老師資料不回傳；這個 IP 看過的（包含更早之前看過的）照常可用。
 */
'use strict';
const DEFAULT_LIMIT = 400;
const MIN_LIMIT = 100;
const MAX_LIMIT = 3000;
const WINDOW_MS = 10 * 60000;
const MAX_IPS = 5000;

/** Render 環境變數 FOODS_PER_IP：只接受 100～3000 的整數，其他（沒設、空白、小數、文字、超出範圍）→ 400 */
function parseLimit(v){
  const s = String(v == null ? '' : v).trim();
  const n = /^[1-9]\d{2,3}$/.test(s) ? Number(s) : NaN;
  return n >= MIN_LIMIT && n <= MAX_LIMIT ? n : DEFAULT_LIMIT;
}

/** createGate({ limit })(ip) → gate for ONE request:
 *    gate(food)       may this food be shown? (counts it when it is new)
 *    gate.peek(food)  the same question without counting
 *    gate.blocked()   was anything refused in this request? */
function createGate({ limit = DEFAULT_LIMIT, now = () => Date.now(), warn = () => {} } = {}){
  const byIp = new Map();     // ip → { start, ids: this window, known: ever shown to this IP, warned }
  return function forIp(ip){
    const t = now();
    let e = byIp.get(ip);
    if (!e){ e = { start: t, ids: new Set(), known: new Set(), warned: false }; byIp.set(ip, e); }
    else if (t - e.start > WINDOW_MS){ e.start = t; e.ids = new Set(); e.warned = false; }
    if (byIp.size > MAX_IPS) for (const [k, v] of byIp) if (v !== e && t - v.start > WINDOW_MS) byIp.delete(k);
    let blocked = false;
    const isPublic = f => !f || typeof f.id !== 'string' || f.id[0] !== 'f';
    const peek = f => isPublic(f) || e.known.has(f.id) || e.ids.size < limit;
    const gate = f => {
      if (isPublic(f)) return true;
      if (!peek(f)){
        blocked = true;
        if (!e.warned){ e.warned = true; warn(); }
        return false;
      }
      if (e.ids.size < limit) e.ids.add(f.id);
      e.known.add(f.id);
      return true;
    };
    gate.peek = peek;
    gate.blocked = () => blocked;
    return gate;
  };
}
module.exports = { parseLimit, createGate, DEFAULT_LIMIT, MIN_LIMIT, MAX_LIMIT, WINDOW_MS };
