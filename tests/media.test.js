'use strict';
// בדיקות לתיק התמונות: איור לכל סוג מוצר, תוכנית צילומים, ושמירת הבחירות (store-data.js, product-icons.js, store-db.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

require('../app/shared/js/store-data.js');
require('../app/shared/js/product-icons.js');
const StoreDb = require('../app/shared/js/store-db.js');

const DATA = globalThis.SE_DATA;
const ICONS = globalThis.SEIcons;

function memory() {
  const map = new Map();
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
}
const makeDb = (storage) => StoreDb.createStoreDb({ data: DATA, storage: storage || memory(), now: () => new Date('2026-12-04T10:00:00Z') });

test('every product has a kind with a line icon and at least 2 planned shots', () => {
  DATA.products.forEach((p) => {
    assert.ok(p.kind, `${p.sku} has no kind`);
    assert.ok(ICONS.kinds.includes(p.kind), `${p.sku}: no icon for ${p.kind}`);
    assert.ok((DATA.media.shots[p.kind] || []).length >= 2, `${p.sku}: no shot list for ${p.kind}`);
  });
});

test('the media plan holds names only (no links), and every listed image has a file and a known source', () => {
  assert.doesNotMatch(JSON.stringify(DATA.media), /https?:|www\./iu);
  const dir = path.join(__dirname, '..', 'app', 'assets', 'products');
  DATA.images.forEach((sku) => {
    assert.ok(DATA.products.some((p) => p.sku === sku), `${sku} is not a product`);
    assert.ok(fs.existsSync(path.join(dir, `${sku}.webp`)), `${sku}.webp is missing`);
    assert.ok(['ai', 'similar', 'photo'].includes(DATA.imageSource[sku]), `${sku} has no image source`);
  });
  Object.keys(DATA.imageSource).forEach((sku) => assert.ok(DATA.images.includes(sku), `${sku} has a source but no image`));
  const db = makeDb();
  assert.equal(db.imageSource('SE-XX-0000'), null);
  if (DATA.images.length) assert.equal(db.imageSource(DATA.images[0]), DATA.imageSource[DATA.images[0]]);
  assert.ok(db.mediaPlan().sources.some((s) => s.id === 'ai'));
});

test('media choice: saved, validated, survives a reload, cleared by reset', () => {
  const storage = memory();
  const db = makeDb(storage);
  assert.equal(db.mediaChoice('SE-AU-3001'), null);
  assert.equal(db.setMediaChoice('SE-AU-3001', { source: 'ksp', display: 'art', note: '  שחור  ' }).ok, true);
  assert.deepEqual(
    (({ source, display, note }) => ({ source, display, note }))(db.mediaChoice('SE-AU-3001')),
    { source: 'ksp', display: 'art', note: 'שחור' },
  );
  assert.equal(db.setMediaChoice('SE-AU-3001', { source: 'not-a-source' }).ok, false);
  assert.equal(db.setMediaChoice('SE-AU-3001', { display: 'photo-only' }).ok, false);
  assert.equal(db.setMediaChoice('SE-XX-0000', { source: 'ksp' }).ok, false);
  assert.equal(db.mediaChoice('SE-AU-3001').source, 'ksp', 'a rejected change leaves the saved choice as it was');

  assert.equal(db.setMediaChoice('SE-AU-3001', { source: '', note: '' }).ok, true);
  assert.equal(db.mediaChoice('SE-AU-3001').source, undefined);
  assert.equal(db.mediaChoice('SE-AU-3001').note, undefined);

  db.setMediaChoice('SE-DS-5003', { source: 'maker' });
  assert.equal(makeDb(storage).mediaChoice('SE-DS-5003').source, 'maker', 'kept after a reload');
  db.reset();
  assert.deepEqual(db.mediaChoices(), {});
});
