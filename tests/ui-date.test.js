// R50: כל תאריך שמוצג למשתמש באפליקציה בפורמט dd/mm/yyyy (app/shared/js/ui.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

require(path.join(__dirname, '..', 'app', 'shared', 'js', 'ui.js'));
const UI = globalThis.SEUI;

test('UI.date: dd/mm/yyyy עם אפסים מובילים', () => {
  assert.equal(UI.date('2026-12-07T10:00:00'), '07/12/2026');
  assert.equal(UI.date('2026-01-05T10:00:00'), '05/01/2026');
});

test('UI.dateTime: dd/mm/yyyy · HH:MM', () => {
  assert.equal(UI.dateTime('2026-12-07T09:05:00'), '07/12/2026 · 09:05');
});

test('UI.date: ערך ריק מחזיר מחרוזת ריקה', () => {
  assert.equal(UI.date(''), '');
  assert.equal(UI.date(null), '');
  assert.equal(UI.dateTime(undefined), '');
});
