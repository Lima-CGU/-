/* 多模態版（12/24）「這道菜吃了多少？」— one place for the four options and for understanding what people say.
   Only the TEXT changed on 12/24; the keys (none / some / half / lots) and the eaten shares did not:
     none 全部吃完 1、some 吃了大部分 0.75、half 吃了一半 0.5、lots 只吃一點 0.25
   (old wording: 全吃完／剩一些／剩一半／剩很多 — still understood, old records keep their own text).
   Careful: 「剩一點」 = some, 「只吃一點」 = lots.
   UMD: loaded by multi.html (window.PictaMultiLeftover) and required by multi-chat.js.
   No regex lookbehind (old Safari). */
(function (root, factory){
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PictaMultiLeftover = factory();
})(typeof self !== 'undefined' ? self : this, function (){
  'use strict';
  const LEFTOVER = [
    { key: 'none', label: '全部吃完', eaten: 1 },
    { key: 'some', label: '吃了大部分', eaten: 0.75 },
    { key: 'half', label: '吃了一半', eaten: 0.5 },
    { key: 'lots', label: '只吃一點', eaten: 0.25 }
  ];
  const KEYS = LEFTOVER.map(l => l.key);
  const labelOf = k => (LEFTOVER.find(l => l.key === k) || {}).label || '';

  // said "not finished" without saying how much: never 'none', and never a guess
  const NOT_ALL = /(沒有?|沒能|還沒|並?未|不是|不算)(把[^，,。；;]{0,8})?(全部?|都|完全)[吃喝](完|光|乾淨|掉|了)?|(沒有?|沒能|還沒|未)(把[^，,。；;]{0,8})?[吃喝](完|光|乾淨)|[吃喝]不(完|下)/g;
  // 「沒剩很多」 is not 「剩很多」; 「多吃一點」 is not 「只吃一點」
  const IGNORE = /(沒有?|不)剩(下)?(很多|多少|什麼|太多|一大半|大部分|一半|一些|一點點?)|(多|少|想|再|要|會)[吃喝]了?(一點點?|幾口)/g;
  // 「不是剩很多，我全部吃完了」: the denied amount is not what was eaten
  const DENIED = /(不是|並非|沒有?|不算)(只|才)?(剩下?了?|[吃喝]了?)(很多|好多|大部分|一?大半|一半|一些|一點點?|幾口)/g;
  // 「快吃完」「幾乎吃完」「不想吃完」 are not 「吃完了」 (and no option is guessed from them)
  const NEARLY = /(快要?|就要|幾乎|差一?點|差不多|不想|本來要|想要?)(把[^，,。；;]{0,8})?(全部?|都)*[吃喝](完|光)了?/g;
  // 「先吃了一半再全部吃完」「本來剩一點，後來吃完了」: how it ended counts
  const ENDED = /^.*(後來|最後|結果|再)(?=[^剩]{0,8}(全部?|都)*[吃喝](完|光))/;
  // 「好吃一點」「很好吃很多料」 say nothing about how much (but 剛好吃一半, 好吃完了)
  const TASTY = /(剛)?好[吃喝](?!完|光|了)/g;
  const LEFT = '(剩下?了?|剩餘)(還有|大約|大概|差不多|約)?';
  const ATE = '[吃喝](掉|完|了|掉了|完了)?(大約|大概|差不多|約)?';
  const RULES = [
    ['lots', new RegExp(`${LEFT}(很多|好多|蠻多|滿多|不少|大部分|一?大半|一大堆)|(大部分|很多|一大半)(都)?(還)?沒有?[吃喝]`)],
    ['some', new RegExp(`${LEFT}(一些|一點|一小|幾口|一口|兩口|少許|不多|沒多少)|(一些|一點點?|幾口|一小部分)(還)?沒有?[吃喝]|${ATE}(大部分|一?大半|很多)|(大部分|一大半)(都|已經)*[吃喝](完|掉|了|光)`)],
    ['half', new RegExp(`${LEFT}(一半|二分之一)|${ATE}(一半|二分之一)|一半(都)?(還)?沒有?[吃喝]|[吃喝]剩一半`)],
    ['lots', new RegExp(`[吃喝]了?(一點(?!點?(鹽|糖|油|醬|辣|醋|蔥|蒜))|幾口|一口|兩口|三口|一小口|一小部分|少少|很少)|沒(怎麼|什麼)[吃喝]|沒[吃喝](多少|幾口)`)]
  ];
  const NONE = /全部?都?[吃喝](完|光|掉|了|乾淨)|[吃喝](完|光|乾淨)|都[吃喝](了|掉)|全部[吃喝]|沒有?剩|ate all|finished/i;

  /** text → the options it says: 'none' | 'some' | 'half' | 'lots' | 'not-all' | null (nothing, or several different ones). */
  function parse(text){
    let t = String(text || '').replace(/\s+/g, '');
    let notAll = false;
    t = t.replace(NOT_ALL, () => { notAll = true; return '＿'; });
    t = t.replace(IGNORE, '＿').replace(DENIED, '＿').replace(NEARLY, '＿').replace(ENDED, '').replace(TASTY, (m, just) => (just ? m : '＿'));
    const noneSaid = NONE.test(t);
    const hit = new Set(RULES.filter(([, re]) => re.test(t)).map(([k]) => k));
    if (hit.size === 1) return [...hit][0];
    if (hit.size > 1) return null;
    if (notAll) return 'not-all';
    return noneSaid ? 'none' : null;
  }
  /** Wording the AI may still use → the words on the screen (「吃了剩一半」 / 「吃了 吃了一半」 never appear). */
  function modernize(text){
    return String(text || '')
      .replace(/(吃了?\s*)?全吃完/g, '全部吃完')
      .replace(/(吃了?\s*)?剩下?了?(一些|一點點?)/g, '吃了大部分')
      .replace(/(吃了?\s*)?剩下?了?一半/g, '吃了一半')
      .replace(/(吃了?\s*)?剩下?了?很多/g, '只吃一點')
      .replace(/吃了\s*(吃了|只吃|全部吃完)/g, '$1');
  }
  return { LEFTOVER, KEYS, labelOf, parse, modernize };
});
