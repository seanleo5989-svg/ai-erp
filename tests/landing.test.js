// דף הכניסה (app/index.html): שלוש דלתות, כמו שכתוב ב-README: מערכת ה-CRM, החנות ופרטי הפרויקט.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8');

test('דף הכניסה: שלוש דלתות, וכל אחת לתיקייה קיימת', () => {
  const doors = [...html.matchAll(/class="btn [^"]*gate-door" href="([^"]+)"/gu)].map((m) => m[1]);
  assert.deepEqual(doors, ['crm/', 'store/', 'project/']);
  for (const d of doors) assert.ok(fs.existsSync(path.join(__dirname, '..', 'app', d, 'index.html')), d);
});

test('דף הכניסה: כל אייקון בשימוש מוגדר ב-sprite', () => {
  const used = new Set([...html.matchAll(/<use href="#(i-[a-z-]+)"/gu)].map((m) => m[1]));
  for (const id of used) assert.ok(html.includes(`id="${id}"`), id);
});
