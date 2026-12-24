/* 多模態版（12/17）修正類別 — every correction row gets two labels:
   infoType: 論文 Table 4 資訊類型 — 菜名 / 份量或單位 / 烹調方式 / 隱藏食物 / 食用情境
   biasType: 老師手寫的 AI 辨識偏誤 — 烹調方式 / 食材 / 盤子大小 / 份量 / 吃之前vs剩下多少 / 口味 / 額外添加
   (null = 不屬於任何一類；mapping 【待研究助理確認】)
   UMD: loaded by multi.html (window.PictaMultiCategories) and required by multi-records.js. */
(function (root, factory){
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PictaMultiCategories = factory();
})(typeof self !== 'undefined' ? self : this, function (){
  'use strict';
  const INFO_TYPES = ['菜名', '份量或單位', '烹調方式', '隱藏食物', '食用情境'];
  const BIAS_TYPES = ['烹調方式', '食材', '盤子大小', '份量', '吃之前vs剩下多少', '口味', '額外添加'];
  const LEVEL_WORDS = /偏鹹|偏淡|偏甜|不甜|偏油|少油/;
  /** c = { field, to, hidden } -> { infoType, biasType } */
  function categorize(c){
    const f = String(c && c.field || '');
    if (f === 'name') return { infoType: '菜名', biasType: '食材' };
    if (f === 'amount') return { infoType: '份量或單位', biasType: '份量' };
    if (f === 'cooking') return { infoType: '烹調方式', biasType: '烹調方式' };
    if (f === 'leftover') return { infoType: '食用情境', biasType: '吃之前vs剩下多少' };
    if (f === 'sweetness') return { infoType: null, biasType: '額外添加' };   // 飲料甜度
    if (f === 'plate') return { infoType: '份量或單位', biasType: '盤子大小' };
    if (f === 'dish-add' || f === 'dish-remove') return { infoType: '隱藏食物', biasType: '食材' };
    if (f === 'ingredient-add') return { infoType: c.hidden ? '隱藏食物' : null, biasType: '食材' };
    // (12/21) 替換／拿掉食材：AI 辨識的食材錯了（資訊類型 【待研究助理確認】）
    if (f === 'ingredient-replace' || f === 'ingredient-remove' || f === 'ingredient-rename') return { infoType: null, biasType: '食材' };
    if (f.startsWith('ingredient:') || f === 'ratio') return { infoType: '份量或單位', biasType: '份量' };
    if (f === 'oil' || f === 'salt' || f === 'sugar'){
      // a level the user described (很鹹 → 偏鹹) = 口味; an amount of oil / salt / sugar = 額外添加
      if (c.kind === 'level') return { infoType: null, biasType: '口味' };
      if (c.kind === 'extra') return { infoType: null, biasType: '額外添加' };
      return { infoType: null, biasType: LEVEL_WORDS.test(String(c.to || '')) && !/\d/.test(String(c.to || '')) ? '口味' : '額外添加' };
    }
    return { infoType: null, biasType: null };
  }
  return { INFO_TYPES, BIAS_TYPES, categorize };
});
