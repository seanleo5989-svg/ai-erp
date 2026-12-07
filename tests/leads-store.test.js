const test = require('node:test');
const assert = require('node:assert/strict');

const core = require('../app/shared/js/leads-core.js');
const { createLeadsStore } = require('../app/shared/js/leads-store.js');

function fakeStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); },
    raw(key) { return values.get(key); },
  };
}

function input(overrides = {}) {
  return {
    Name: '  נועה   לביא ',
    Email: ' Noa@Example.com ',
    Phone: '050-123-4567',
    Company: '',
    Interest: 'מסך',
    ...overrides,
  };
}

function storeFor(storage, overrides = {}) {
  return createLeadsStore({
    core,
    storage,
    now: () => new Date('2026-12-02T10:00:00.000Z'),
    newId: () => 'lead-fixed',
    ...overrides,
  });
}

test('יצירה נשמרת ומאגר חדש על אותו storage רואה אותה אחרי רענון', async () => {
  const storage = fakeStorage();
  const created = await storeFor(storage).create(input(), { requestId: 'request-1' });
  assert.equal(created.ok, true);
  assert.deepEqual(created.lead, {
    Name: 'נועה לביא',
    Email: 'noa@example.com',
    Company: '',
    Phone: '+972501234567',
    Status: 'New',
    Source: 'App',
    Interest: 'מסך',
    id: 'lead-fixed',
    Created: '2026-12-02T10:00:00.000Z',
    Demo: true,
  });
  const refreshed = await storeFor(storage).list();
  assert.deepEqual(refreshed, { leads: [created.lead], warning: null });
});

test('לחיצה כפולה עם אותו requestId מחזירה אותו ליד ושומרת רשומה אחת', async () => {
  const storage = fakeStorage();
  let id = 0;
  const store = storeFor(storage, { newId: () => `lead-${++id}` });
  const first = await store.create(input(), { requestId: 'same-request' });
  const second = await store.create(input({ Name: 'שם אחר' }), { requestId: 'same-request' });
  assert.deepEqual(second, first);
  assert.equal((await store.list()).leads.length, 1);
  assert.equal(id, 1);
});

test('requestId שונה אינו עוקף בדיקת כפילות מייל', async () => {
  const storage = fakeStorage();
  const store = storeFor(storage);
  const first = await store.create(input(), { requestId: 'first' });
  const duplicate = await store.create(input({ Email: 'NOA@example.COM' }), { requestId: 'second' });
  assert.equal(first.ok, true);
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.duplicateOf.id, first.lead.id);
  assert.match(duplicate.errors.Email, /כבר קיים/u);
  assert.equal((await store.list()).leads.length, 1);
});

test('קלט לא תקין אינו נשמר ומחזיר שגיאות שדות', async () => {
  const storage = fakeStorage();
  const result = await storeFor(storage).create(input({ Name: '', Email: 'bad' }), { requestId: 'invalid' });
  assert.equal(result.ok, false);
  assert.ok(result.errors.Name);
  assert.ok(result.errors.Email);
  assert.equal(storage.raw('aierp-demo-leads-v1'), undefined);
});

test('כשל setItem מחזיר storage ואינו מוסיף רשומה', async () => {
  const values = fakeStorage();
  const storage = {
    getItem: values.getItem,
    setItem() { throw new Error('quota'); },
    removeItem: values.removeItem,
  };
  const result = await storeFor(storage).create(input(), { requestId: 'save-fails' });
  assert.deepEqual(result, {
    ok: false,
    error: 'storage',
    message: 'השמירה נכשלה. בדוק שיש מקום פנוי באחסון ונסה שוב',
  });
  assert.deepEqual((await storeFor(values).list()).leads, []);
});

test('JSON פגום מחזיר warning ולא נדרס', async () => {
  const key = 'aierp-demo-leads-v1';
  const storage = fakeStorage({ [key]: '{not-json' });
  const before = storage.raw(key);
  assert.deepEqual(await storeFor(storage).list(), { leads: [], warning: 'corrupt' });
  assert.equal(storage.raw(key), before);
});

test('schemaVersion לא מוכר מחזיר warning ולא נדרס', async () => {
  const key = 'aierp-demo-leads-v1';
  const raw = JSON.stringify({ schemaVersion: 2, leads: [{ id: 'future' }] });
  const storage = fakeStorage({ [key]: raw });
  assert.deepEqual(await storeFor(storage).list(), { leads: [], warning: 'version' });
  assert.equal(storage.raw(key), raw);
});

test('עדכון מזהה לא קיים מחזיר שגיאת id', async () => {
  const result = await storeFor(fakeStorage()).update('missing', { Status: 'Won' });
  assert.equal(result.ok, false);
  assert.match(result.errors.id, /לא נמצא/u);
});

test('עדכון סטטוס לא חוקי נדחה והרשומה השמורה לא משתנה', async () => {
  const storage = fakeStorage();
  const store = storeFor(storage);
  const created = await store.create(input(), { requestId: 'create' });
  const before = storage.raw('aierp-demo-leads-v1');
  const result = await store.update(created.lead.id, { Status: 'Pending' });
  assert.equal(result.ok, false);
  assert.ok(result.errors.Status);
  assert.equal(storage.raw('aierp-demo-leads-v1'), before);
});

test('עדכון משנה רק שדות מותרים, מנרמל אותם ומתמיד אותם', async () => {
  const storage = fakeStorage();
  const store = storeFor(storage);
  const created = await store.create(input(), { requestId: 'create' });
  const result = await store.update(created.lead.id, {
    Status: 'Won',
    Phone: '03-1234567',
    Interest: '  תחנת עבודה  ',
    Company: '  אופק   מערכות ',
    Email: 'changed@example.com',
    id: 'changed',
  });
  assert.equal(result.ok, true);
  assert.equal(result.lead.Status, 'Won');
  assert.equal(result.lead.Phone, '+97231234567');
  assert.equal(result.lead.Interest, 'תחנת עבודה');
  assert.equal(result.lead.Company, 'אופק מערכות');
  assert.equal(result.lead.Email, created.lead.Email);
  assert.equal(result.lead.id, created.lead.id);
  assert.deepEqual((await store.list()).leads, [result.lead]);
});

test('כשל שמירה בעדכון אינו משנה את הרשימה הקיימת', async () => {
  const key = 'aierp-demo-leads-v1';
  const existing = { schemaVersion: 1, leads: [{
    ...core.normalizeLead(input()),
    id: 'lead-1',
    Created: '2026-12-02T09:00:00.000Z',
    Demo: true,
  }] };
  const raw = JSON.stringify(existing);
  const storage = {
    getItem() { return raw; },
    setItem() { throw new Error('quota'); },
    removeItem() {},
  };
  const result = await storeFor(storage).update('lead-1', { Status: 'Won' });
  assert.equal(result.error, 'storage');
  assert.deepEqual((await storeFor(storage).list()).leads, existing.leads);
  assert.equal(key, 'aierp-demo-leads-v1');
});

test('reset מוחק רק את מפתח ההדגמה שנבחר', async () => {
  const key = 'custom-demo-key';
  const storage = fakeStorage({ [key]: JSON.stringify({ schemaVersion: 1, leads: [] }), other: 'keep' });
  const result = await storeFor(storage, { key }).reset();
  assert.deepEqual(result, { ok: true });
  assert.equal(storage.raw(key), undefined);
  assert.equal(storage.raw('other'), 'keep');
});

test('replaceAll: ייבוא מקובץ מחליף את כל הלידים, רק עם שדות של ליד; ליד לא תקין או מזהה כפול לא משנים כלום', async () => {
  const storage = fakeStorage();
  const store = storeFor(storage);
  await store.create(input(), {});
  const before = storage.raw('aierp-demo-leads-v1');
  const good = [
    { id: 'a1', Name: 'דנה כהן', Email: 'dana@example.com', Phone: '050-111-2233', Status: 'Contacted', Source: 'Form', Interest: 'מחשב', Extra: '<script>' },
    { id: 'a2', Name: 'יוסי לוי', Email: 'yossi@example.com', Phone: '', Status: 'New', Source: 'App', Interest: '' },
  ];
  assert.equal((await store.replaceAll([good[0], { ...good[1], id: 'a1' }])).ok, false, 'duplicate id');
  assert.equal((await store.replaceAll([{ ...good[0], Email: 'not-an-email' }])).ok, false, 'invalid lead');
  assert.equal((await store.replaceAll('x')).ok, false);
  assert.equal(storage.raw('aierp-demo-leads-v1'), before, 'nothing changed');
  const r = await store.replaceAll(good);
  assert.equal(r.ok, true);
  assert.equal(r.count, 2);
  const { leads } = await storeFor(storage).list();
  assert.deepEqual(leads.map((l) => l.id), ['a1', 'a2']);
  assert.equal('Extra' in leads[0], false, 'unknown fields are dropped');
  assert.equal(leads[0].Status, 'Contacted');
});
