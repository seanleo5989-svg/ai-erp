'use strict';
// בדיקות לרשימת המוצרים המשלימים (app/shared/js/complements.js).
const test = require('node:test');
const assert = require('node:assert/strict');

require('../app/shared/js/store-data.js');
const C = require('../app/shared/js/complements.js');

const DATA = globalThis.SE_DATA;
const BY = Object.fromEntries(DATA.products.map((p) => [p.sku, p]));

test('every SKU in the list is a real product, never itself, never twice', () => {
  for (const [src, list] of Object.entries(C.BY_SKU)) {
    assert.ok(BY[src], `unknown source ${src}`);
    const seen = new Set();
    for (const [target, why] of list) {
      assert.ok(BY[target], `${src} → unknown ${target}`);
      assert.notEqual(target, src, `${src} points to itself`);
      assert.ok(!seen.has(target), `${src} lists ${target} twice`);
      seen.add(target);
      assert.ok(typeof why === 'string' && why.trim().length > 0 && why.length <= 40, `${src} → ${target}: reason "${why}"`);
    }
  }
});

test('"same maker" is said only when the brands really match', () => {
  for (const [src, list] of Object.entries(C.BY_SKU)) {
    for (const [target, why] of list) {
      if (why.includes('מאותו יצרן')) assert.equal(BY[target].brand, BY[src].brand, `${src} → ${target}`);
    }
  }
});

test('a gaming console suggests a screen and sound (the example from the brief)', () => {
  const kinds = C.forSkus(['SE-GM-4001']).map((x) => BY[x.sku].category);
  assert.ok(kinds.includes('displays'));
  assert.ok(kinds.includes('audio'));
});

test('forSkus: skips what is already in the list, no duplicates, keeps order, respects the limit', () => {
  const out = C.forSkus(['SE-GM-4001', 'SE-DS-5003']);
  const skus = out.map((x) => x.sku);
  assert.ok(!skus.includes('SE-GM-4001') && !skus.includes('SE-DS-5003'));
  assert.equal(new Set(skus).size, skus.length);
  assert.equal(skus[0], 'SE-AU-3001');
  assert.equal(out[0].from, 'SE-GM-4001');
  assert.equal(C.forSkus(['SE-LT-1003'], 2).length, 2);
  assert.deepEqual(C.forSkus(['NO-SUCH-SKU']), []);
  assert.deepEqual(C.forSkus([]), []);
});

test('most products have at least one complement', () => {
  const missing = DATA.products.filter((p) => !(C.BY_SKU[p.sku] || []).length).map((p) => p.sku);
  // אוזניות: אין משלים טבעי בקטלוג הנוכחי, ולכן לא ממציאים
  assert.ok(missing.length <= 4, `no complements for: ${missing.join(', ')}`);
});
