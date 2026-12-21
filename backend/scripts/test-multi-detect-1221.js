/* 多模態版 /api/multi/detect rules (no OpenAI: the model reply is mocked).
   node backend/scripts/test-multi-detect-1221.js */
const assert = require('assert');
const md = require('../multi-detect');
const IMG = 'data:image/jpeg;base64,' + Buffer.from('fake').toString('base64');
const POS = [{ no: 1, x: 17, y: 17 }, { no: 2, x: 46, y: 25 }, { no: 3, x: 80, y: 25 }];

(async () => {
  // request checks
  assert.ok(md.parseRequest({ image: 'http://x/y.jpg', positions: POS }).error, 'only a data URL');
  assert.ok(md.parseRequest({ image: IMG, positions: [] }).error, 'positions needed');
  assert.ok(md.parseRequest({ image: IMG, positions: [{ no: 1, x: 1, y: 1 }, { no: 1, x: 2, y: 2 }] }).error, 'no duplicate numbers');

  // the prompt holds the photo positions only — never a dish name or an answer
  let seenPrompt = '', seenImage = '';
  const r = await md.detect({ image: IMG, positions: POS, answer: '炒高麗菜', dishes: [{ name: '豆漿' }] }, async (image, prompt) => {
    seenImage = image; seenPrompt = prompt;
    return { dishes: [
      { no: 1, name: '豆漿', category: 'beverage', foodType: 'beverage', cooking: '炒', ingredients: [{ name: '豆漿', amount: 1, unit: '杯' }] },
      { no: 2, name: '炒豆干', category: 'food', foodType: 'protein', cooking: '燒烤',
        ingredients: [{ name: '豆干', amount: 80.4, unit: '公克' }, { name: '甜椒', amount: 0.7, unit: '盤' }, { name: '紅蘿蔔', amount: -1, unit: '克' }, { name: '洋蔥', amount: 1, unit: '份' }] },
      { no: 3, name: '' },
      { no: 9, name: '不在位置上' }
    ] };
  }, { model: 'm-test' });
  assert.strictEqual(seenImage, IMG);
  assert.ok(seenPrompt.includes('第 1 個位置：x=17、y=17'));
  // no food of the three meals (dish names / ingredients / name lists in the config) appears in the prompt
  const cfg = require('../../multi/multi-config.json');
  const mealFoods = new Set([...cfg.nameChoices, ...cfg.ingredientChoices, ...cfg.meals.flatMap(m => m.dishes.flatMap(d => [d.name, ...d.ingredients.map(i => i.name)]))]);
  const leaked = [...mealFoods].filter(n => n.length >= 2 && seenPrompt.includes(n));
  assert.deepStrictEqual(leaked, [], 'no meal food in the prompt');
  assert.strictEqual(r.model, 'm-test');
  assert.strictEqual(r.dishes.length, 3, 'one per position, extra numbers ignored');
  const [a, b, c] = r.dishes;
  assert.strictEqual(a.cooking, null, 'a drink has no cooking');
  assert.deepStrictEqual(a.ingredients, [{ name: '豆漿', amount: 1, unit: '杯' }]);
  assert.strictEqual(b.cooking, '烤', 'alias');
  assert.strictEqual(b.ingredients.length, 3, 'max 3 ingredients');
  assert.deepStrictEqual(b.ingredients[0], { name: '豆干', amount: 80, unit: '克' });
  assert.deepStrictEqual(b.ingredients[1], { name: '甜椒', amount: 0.5, unit: '份' }, '盤 → 份, rounded to 0.5');
  assert.deepStrictEqual(b.ingredients[2], { name: '紅蘿蔔', amount: null, unit: null }, 'no invalid number');
  assert.ok(c.empty, 'an empty position');
  assert.ok(r.raw.includes('炒豆干'), 'raw AI answer kept');

  // a dish without ingredients gets itself as the one ingredient (no amount)
  const r2 = await md.detect({ image: IMG, positions: POS.slice(0, 1) }, async () => ({ dishes: [{ no: 1, name: '饅頭', ingredients: [] }] }));
  assert.deepStrictEqual(r2.dishes[0].ingredients, [{ name: '饅頭', amount: null, unit: null }]);
  console.log('multi-detect rules OK');
})().catch(e => { console.error(e); process.exit(1); });
