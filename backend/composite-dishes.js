/* (12/11) 組合菜清單 — dishes that are a fixed mix of ingredients (public
   common knowledge only; never the teacher's food table). When the food data
   has no item of the dish's own name, /api/nutrition splits it into these
   ingredients, shares the portion (grams) by the ratio and adds each
   ingredient's calories up (nutrition-estimate.js).
   Ratio: 1:1:… (source 'default') until the user gives NUMBERS (2:1:1 /
   玉米:青豆:紅蘿蔔 2:1:1 / 玉米2青豆1紅蘿蔔1 → source 'user'). 「玉米比較多」
   has no numbers: nothing is guessed — the ratio stays, the user is asked for
   numbers. README 「組合菜」 says how to add a dish.
   UMD: required by the backend, loaded by index.html (window.PictaComposite). */
(function (root, factory){
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PictaComposite = factory();
})(typeof self !== 'undefined' ? self : this, function (){
  'use strict';
  const COMPOSITE_DISHES = [
    { names: ['三色豆', '三色蔬菜', '炒三色豆', '炒三色蔬菜'], parts: ['玉米', '青豆', '紅蘿蔔'] }
  ];
  const RATIO_MIN = 1, RATIO_MAX = 20;
  const clean = name => String(name || '').replace(/\(\d+%\)$/, '').replace(/\s+/g, '').trim();
  // -> { name, parts } or null
  function compositeFor(name){
    const n = clean(name);
    const hit = COMPOSITE_DISHES.find(d => d.names.includes(n));
    return hit ? { name: n, parts: hit.parts.slice() } : null;
  }
  const defaultRatio = parts => parts.map(() => 1);
  // a ratio usable for these parts: integers RATIO_MIN–RATIO_MAX, one each
  function validRatio(ratio, parts){
    return Array.isArray(ratio) && Array.isArray(parts) && ratio.length === parts.length
      && ratio.every(x => Number.isInteger(x) && x >= RATIO_MIN && x <= RATIO_MAX);
  }
  const CN = { 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
  function normalizeText(text){
    return String(text || '')
      .replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
      .replace(/[：︰∶]/g, ':')
      .replace(/(^|[^一二兩三四五六七八九十])(十[一二三四五六七八九]?|[一二兩三四五六七八九])(?=\s*(?:比|:|份|$|[^一二兩三四五六七八九十]))/g,
        (m, pre, num) => pre + (num.length === 2 ? 10 + CN[num[1]] : num === '十' ? 10 : CN[num]));
  }
  const VAGUE = /比較多|比較少|多一點|少一點|多一些|少一些|居多|較多|較少|大部分|大多|主要是|很多|很少|偏多|偏少|一半|多數/;
  /* text -> { ratio:[…] } (numbers given, in the parts' order) | { vague: true }
     (talks about the mix without numbers) | null (nothing about the ratio) */
  function parseRatio(text, parts){
    if (!Array.isArray(parts) || parts.length < 2) return null;
    const raw = String(text || '');
    const t = normalizeText(raw);
    // 「玉米2青豆1紅蘿蔔1」 / 「玉米2份、青豆1份…」: every part with its own number
    const each = parts.map(p => { const m = t.match(new RegExp(`${p}\\s*:?\\s*(\\d+)\\s*份?`)); return m ? Number(m[1]) : null; });
    if (each.every(x => x !== null)) return validRatio(each, parts) ? { ratio: each } : { vague: true };
    // 「2:1:1」 / 「2比1比1」 (after the names, if they were said, in their order)
    // (not a clock time: 「12:30吃的」 / 「12:30分」)
    const seq = t.match(/(\d+)(?:\s*(?::|比)\s*(\d+))+/);
    if (seq && /^\s*[吃點分前後左]/.test(t.slice(seq.index + seq[0].length))) return null;
    if (seq){
      const nums = seq[0].split(/\s*(?::|比)\s*/).map(Number);
      if (nums.length !== parts.length) return { vague: true };
      const before = t.slice(0, seq.index);
      const order = parts.map(p => ({ p, at: before.indexOf(p) }));
      const named = order.every(o => o.at >= 0);
      const ratio = named
        ? parts.map(p => nums[order.slice().sort((a, b) => a.at - b.at).findIndex(o => o.p === p)])
        : nums;
      return validRatio(ratio, parts) ? { ratio } : { vague: true };
    }
    // talks about the mix with no numbers: ask, never guess
    if (VAGUE.test(raw) && (parts.some(p => raw.includes(p)) || /比例|成分/.test(raw))) return { vague: true };
    if (/比例/.test(t)) return { vague: true };
    return null;
  }
  const ratioText = ratio => ratio.join(':');
  return { COMPOSITE_DISHES, RATIO_MIN, RATIO_MAX, compositeFor, defaultRatio, validRatio, parseRatio, ratioText };
});
