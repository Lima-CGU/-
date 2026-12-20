/** 「加」類分隔詞（滷蛋加肉鬆 → 滷蛋｜肉鬆）。 node backend/scripts/test-split-add-1220.js */
'use strict';
const assert = require('assert');
const fd = require('../field-defaults');
let fails = 0;
const t = (name, fn) => { try { fn(); console.log('ok  ', name); } catch (e){ fails += 1; console.log('FAIL', name, '-', e.message); } };
const eq = (text, want) => assert.deepStrictEqual(fd.splitFoods(text), want, text);
t('加 splits', () => eq('滷蛋加肉鬆', ['滷蛋', '肉鬆']));
t('加上 is one separator', () => eq('滷蛋加上肉鬆', ['滷蛋', '肉鬆']));
t('再加', () => eq('白飯再加一顆滷蛋', ['白飯', '一顆滷蛋']));
t('外加 / 加了 / 另外 / 搭 / 與', () => {
  eq('白飯外加滷蛋', ['白飯', '滷蛋']); eq('白飯加了滷蛋', ['白飯', '滷蛋']);
  eq('白飯另外滷蛋', ['白飯', '滷蛋']); eq('白飯搭滷蛋', ['白飯', '滷蛋']);
  eq('滷蛋與肉鬆', ['滷蛋', '肉鬆']);
});
t('not split', () => { ['加州捲', '加工肉品', '加蛋', '加辣', '搭配沙拉', '滷蛋加'].forEach(w => eq(w, [w])); });
t('加熱 / 加大 etc. are protected', () => ['微波加熱雞肉', '雞排加大', '份量加倍'].forEach(w => eq(w, [w])));
t('leading 加 after a separator stays whole', () => eq('白飯、加蛋', ['白飯', '加蛋']));
t('old cases', () => {
  eq('醬燒肉塊上有薑絲下方有滷蛋', ['醬燒肉塊', '薑絲', '滷蛋']);
  eq('炒玉米青豆紅蘿蔔', ['炒玉米青豆紅蘿蔔']); eq('番茄炒蛋', ['番茄炒蛋']);
  eq('我很努力', ['我很努力']); eq('鮭魚和風沙拉', ['鮭魚和風沙拉']);
});
if (fails){ console.log(fails + ' failed'); process.exit(1); }
console.log('all passed');
