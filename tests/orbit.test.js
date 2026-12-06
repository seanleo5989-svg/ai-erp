'use strict';
// בדיקות לחישובי ספירלת המוצרים בעמוד קטגוריה (app/store/orbit-core.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const O = require('../app/store/orbit-core.js');

test('slots: at least 7, always a whole number of copies of the list', () => {
  assert.equal(O.slotCount(0), 0);
  assert.equal(O.slotCount(1), 7);
  assert.equal(O.slotCount(2), 8);
  assert.equal(O.slotCount(3), 9);
  assert.equal(O.slotCount(5), 10);
  assert.equal(O.slotCount(7), 7);
  assert.equal(O.slotCount(9), 9);
  for (let n = 1; n <= 12; n += 1) {
    const m = O.slotCount(n);
    assert.equal(m % n, 0, `${n} products`);
    assert.ok(m >= 2 * O.VISIBLE + 3 || m === n, 'room for 5 visible cards and 2 hidden behind');
  }
});

test('offset: circular, in [-m/2, m/2), and works with a half-step while dragging', () => {
  assert.equal(O.offset(3, 3, 10), 0);
  assert.equal(O.offset(4, 3, 10), 1);
  assert.equal(O.offset(2, 3, 10), -1);
  assert.equal(O.offset(0, 9, 10), 1, 'the slot after the last one is the first one');
  assert.equal(O.offset(9, 0, 10), -1);
  assert.equal(O.offset(5, 0, 10), -5);
  assert.equal(O.offset(4, 3 - 0.5, 10), 1.5);
  for (let i = 0; i < 9; i += 1) {
    const o = O.offset(i, 4, 9);
    assert.ok(o >= -4.5 && o < 4.5);
  }
});

test('pose: centre faces forward, sides turn in, mirrored for Hebrew, far cards hidden', () => {
  const w = 300;
  const c = O.pose(0, w, -1);
  assert.equal(c.x, 0);
  assert.equal(c.z, 0);
  assert.equal(c.opacity, 1);
  assert.equal(c.dim, 0);
  assert.equal(Math.abs(c.ry), 0);

  const nextRtl = O.pose(1, w, -1);
  const nextLtr = O.pose(1, w, 1);
  assert.ok(nextRtl.x < 0, 'in Hebrew the next product sits on the left');
  assert.ok(nextLtr.x > 0);
  assert.equal(nextRtl.x, -nextLtr.x);
  assert.equal(nextRtl.ry, -nextLtr.ry);
  assert.ok(nextRtl.z < 0 && nextRtl.zIndex < c.zIndex);

  const two = O.pose(2, w, -1);
  assert.ok(Math.abs(two.x) > Math.abs(nextRtl.x) && two.z < nextRtl.z, 'further out and deeper');
  assert.equal(two.opacity, 1, 'two cards on each side are visible');
  assert.equal(O.pose(3, w, -1).opacity, 0, 'the third one is behind, invisible');
  assert.equal(O.pose(-4, w, -1).opacity, 0);
  assert.ok(O.pose(2.3, w, -1).opacity > 0 && O.pose(2.3, w, -1).opacity < 1, 'fades while dragging');
  assert.deepEqual(O.pose(-1, w, -1).x, -nextRtl.x);
});

test('drag: follows the hand, snaps to the nearest card, a short flick still moves one', () => {
  const w = 300;
  const unit = 0.64 * w;
  // בעברית הבא נמצא משמאל: גרירה ימינה (dx חיובי) מושכת אותו למרכז, וגרירה שמאלה מחזירה את הקודם
  assert.equal(O.stepsForDrag(unit, w, -1), 1);
  assert.equal(O.stepsForDrag(-unit, w, -1), -1);
  assert.equal(O.stepsForDrag(2 * unit, w, -1), 2);
  assert.equal(O.stepsForDrag(40, w, -1), 1, 'a flick of 40px moves one card');
  assert.equal(O.stepsForDrag(20, w, -1), 0, 'a tiny drag stays');
  assert.equal(O.stepsForDrag(unit, w, 1), -1, 'left to right: dragging right brings the previous one');
  assert.equal(O.dragShift(unit, w, 1), 1);
  assert.equal(O.dragShift(unit, w, -1), -1);
  assert.equal(O.stepsForDrag(100, 0, 1), 0);
});
