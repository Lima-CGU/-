/**
 * Teacher 11/14: 3 scenario questions (old 3 + 4 merged); 11/27: 2 questions
 * (question 3 deleted), exact words; the CSV keeps scenario3 / scenario4
 * (empty for new records, filled for old ones).
 *   node backend/scripts/test-scenario-1114.js
 */
const assert = require('assert');
const fd = require('../field-defaults');
require.cache[require.resolve('../firebase-admin-init.js')] = { exports: { getFirestore: () => { throw new Error('no firestore in tests'); } } };
const records = require('../records');
let fails = 0;
const t = (name, fn) => { try { fn(); console.log('ok  ', name); } catch (e){ fails += 1; console.log('FAIL', name, '-', e.message); } };

t('two questions since 11/27 (question 3 deleted), word for word', () => {
  assert.deepStrictEqual(fd.SCENARIO_PROMPTS, [
    '哪一道菜的下面還有其他食物？請點選照片中的菜。',
    '除了目前辨識出的食材，還有其他需要補充的食材嗎？'
  ]);
});
t('CSV keeps scenario4: empty for a new record, filled for an old one', () => {
  const now = { id: 'm-test-1114-0001', pid: 'DEVTEST', group: 'A', times: {}, dishes: [{ name: '炒青菜', detail: {} }],
    scenario: { answers: [{ no: 1, answer: 'none', input: 'button' }, { no: 2, answer: 'none', input: 'button' }, { no: 3, answer: 'none', input: 'button' }] } };
  const old = { ...now, id: 'm-test-1114-0002', scenario: { answers: [1, 2, 3, 4].map(no => ({ no, answer: 'none', input: 'button' })) } };
  const rows = records.toCsv([now, old]).replace(/^﻿/, '').split(/\r?\n/);
  const head = rows[0].split(',');
  const cell = (row, k) => rows[row].split(',')[head.indexOf(k)];
  assert.ok(['scenario1', 'scenario2', 'scenario3', 'scenario4'].every(k => head.includes(k)));
  assert.deepStrictEqual(['scenario3', 'scenario4'].map(k => cell(1, k)), ['none(button)', '']);
  assert.deepStrictEqual(['scenario3', 'scenario4'].map(k => cell(2, k)), ['none(button)', 'none(button)']);
});
t('CSV: a last question answered by message, then 「沒有，完成」', () => {
  const r = { id: 'm-test-1114-0003', pid: 'DEVTEST', group: 'B', times: {}, dishes: [{ name: '炒青菜', detail: {} }],
    scenario: { answers: [{ no: 1, answer: 'none', input: 'button' }, { no: 2, answer: 'none', input: 'button' },
      { no: 3, answer: 'text', input: 'message' }, { no: 3, answer: 'text', input: 'button', closedBy: 'button' }] } };
  const rows = records.toCsv([r]).replace(/^\uFEFF/, '').split(/\r?\n/);
  const head = rows[0].split(',');
  assert.strictEqual(rows[1].split(',')[head.indexOf('scenario3')], 'text(message)+text(button)');
});
if (fails){ console.log(`${fails} failed`); process.exit(1); }
console.log('all passed');
