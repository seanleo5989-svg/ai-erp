'use strict';
// בדיקות לכניסה עם שם משתמש וסיסמה (app/shared/js/auth-core.js + store-db.js).
// הסיסמאות כאן הן סיסמאות ההצגה של הפרויקט, הכתובות גם בקובץ הכניסה המהירה (app/shared/js/demo-logins.js). בקוד האתר נשמרת רק טביעה.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

require('../app/shared/js/store-data.js');
const StoreDb = require('../app/shared/js/store-db.js');
const Auth = require('../app/shared/js/auth-core.js');

const DATA = globalThis.SE_DATA;
const DEMO = { manager: 'Manager#2026', sales: 'Sales#2026', warehouse: 'Warehouse#2026', customer: 'Customer#2026' };

function memory() {
  const map = new Map();
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
}
function makeDb() {
  let t = new Date('2026-12-04T10:00:00Z').getTime();
  const clock = { now: () => new Date(t), advance: (ms) => { t += ms; } };
  const storage = memory();
  return { db: StoreDb.createStoreDb({ data: DATA, storage, now: clock.now }), clock, storage };
}
const ORDER = {
  name: 'לקוחה חדשה', email: 'new.buyer@example.com', phone: '050-123-4567', city: 'חולון', street: 'הרצל 10',
  shippingMethod: 'courier', paymentMethod: 'card', acceptTerms: true, lines: [{ sku: 'SE-AC-8001', qty: 1 }],
};

test('core: password is stored only as a salted hash and verified', async () => {
  const a = await Auth.makeCredential('correct horse');
  const b = await Auth.makeCredential('correct horse');
  assert.equal(a.alg, 'pbkdf2-sha256');
  assert.ok(a.iter >= 100000);
  assert.notEqual(a.salt, b.salt);
  assert.notEqual(a.hash, b.hash, 'same password, different salt, different hash');
  assert.equal(await Auth.verify('correct horse', a), true);
  assert.equal(await Auth.verify('correct hors', a), false);
  assert.equal(await Auth.verify('anything', null), false);
  assert.ok(Auth.passwordProblem('short'));
  assert.equal(Auth.passwordProblem('long enough'), null);
});

test('staff: username and password open the right role, wrong ones give one generic error', async () => {
  const { db } = makeDb();
  assert.equal(db.session.staff(), null);
  const bad = await db.session.staffSignIn('manager', 'nope-nope');
  const unknown = await db.session.staffSignIn('nobody', 'nope-nope');
  assert.equal(bad.ok, false);
  assert.equal(bad.error, unknown.error, 'the message does not reveal whether the user exists');
  assert.equal(db.session.staff(), null);
  const ok = await db.session.staffSignIn('Manager', DEMO.manager);
  assert.equal(ok.ok, true);
  assert.equal(db.session.staff(), 'manager');
  assert.equal(db.session.staffUser(), 'manager');
  db.session.staffSignOut();
  assert.equal(db.session.staff(), null);
  assert.equal((await db.session.staffSignIn('warehouse', DEMO.warehouse)).role, 'ops');
  assert.equal((await db.session.staffSignIn('sales', DEMO.sales)).role, 'sales');
});

test('staff: an old session that chose a role without a password is signed out', () => {
  const { db, storage } = makeDb();
  storage.setItem('se-session-v1', JSON.stringify({ staffRole: 'manager' }));
  assert.equal(db.session.staff(), null);
});

test('lockout: 5 wrong passwords lock the user for a minute, even with the right password', async () => {
  const { db, clock } = makeDb();
  for (let i = 0; i < 5; i += 1) assert.equal((await db.session.staffSignIn('sales', 'wrong-password')).ok, false);
  const locked = await db.session.staffSignIn('sales', DEMO.sales);
  assert.equal(locked.ok, false);
  assert.equal(locked.locked, true);
  assert.match(locked.error, /יותר מדי ניסיונות/u);
  assert.equal((await db.session.staffSignIn('manager', DEMO.manager)).ok, true, 'other users are not locked');
  clock.advance(61 * 1000);
  assert.equal((await db.session.staffSignIn('sales', DEMO.sales)).ok, true);
});

test('customer: email and password; wrong password and unknown email look the same', async () => {
  const { db } = makeDb();
  const wrong = await db.session.signIn('noa.levi@example.com', 'nope-nope');
  const unknown = await db.session.signIn('nobody@example.com', 'nope-nope');
  assert.equal(wrong.ok, false);
  assert.equal(wrong.error, unknown.error);
  assert.equal(db.session.customer(), null);
  assert.equal((await db.session.signIn('Noa.Levi@example.com', DEMO.customer)).ok, true);
  assert.equal(db.session.customer().id, 'CUST-0001');
  db.session.signOut();
  assert.equal(db.session.customer(), null);
});

test('checkout: a new customer can set a password, and is signed in once after the order', async () => {
  const { db } = makeDb();
  const cred = await Auth.makeCredential('my-new-pass');
  const r = db.placeOrder({ ...ORDER, requestId: 'req-1', cred });
  assert.equal(r.ok, true);
  assert.equal(r.isNewCustomer, true);
  assert.equal(db.session.signInAfterOrder('req-other').ok, false);
  assert.equal(db.session.signInAfterOrder('req-1').ok, true);
  assert.equal(db.session.customer().id, r.customer.id);
  db.session.signOut();
  assert.equal(db.session.signInAfterOrder('req-1').ok, false, 'one time only');
  assert.equal((await db.session.signIn('new.buyer@example.com', 'my-new-pass')).ok, true);
});

test('checkout: an order with an existing email does not sign in or change that password', async () => {
  const { db } = makeDb();
  const cred = await Auth.makeCredential('takeover-pass');
  const r = db.placeOrder({ ...ORDER, email: 'noa.levi@example.com', requestId: 'req-2', cred });
  assert.equal(r.ok, true);
  assert.equal(r.isNewCustomer, false);
  assert.equal(db.session.signInAfterOrder('req-2').ok, false);
  assert.equal(db.session.customer(), null);
  assert.equal((await db.session.signIn('noa.levi@example.com', 'takeover-pass')).ok, false);
  assert.equal((await db.session.signIn('noa.levi@example.com', DEMO.customer)).ok, true);
});

test('privacy: no plain passwords in the site code, and no password hash in the customer data export', () => {
  // סיסמאות ההצגה מופיעות בגלוי רק בקובץ הכניסה המהירה (demo-logins.js). בשאר הקוד ובנתונים: אף פעם
  const appDir = path.join(__dirname, '..', 'app');
  const jsFiles = fs.readdirSync(appDir, { recursive: true }).filter((f) => /\.(js|html)$/u.test(f) && !/demo-logins\.js$/u.test(f));
  assert.ok(jsFiles.length > 10);
  jsFiles.forEach((f) => {
    const src = fs.readFileSync(path.join(appDir, f), 'utf8');
    Object.values(DEMO).forEach((pw) => assert.ok(!src.includes(pw), `plain demo password found in app/${f}`));
  });
  const { db } = makeDb();
  const exported = JSON.stringify(db.exportCustomerData('CUST-0001'));
  assert.doesNotMatch(exported, /pbkdf2|"hash"|"salt"/u);
  assert.doesNotMatch(JSON.stringify(db.customers()), /pbkdf2/u);
});

test('staff: a space around the password (phone keyboards) does not block sign-in', async () => {
  const { db } = makeDb();
  assert.equal((await db.session.staffSignIn(' manager ', `${DEMO.manager} `)).ok, true);
  db.session.staffSignOut();
  assert.equal((await db.session.staffSignIn('manager', DEMO.manager.toLowerCase())).ok, false, 'case still matters');
});

test('demo logins: the quick sign-in buttons use the documented demo accounts', async () => {
  require('../app/shared/js/demo-logins.js');
  const demo = globalThis.SE_DEMO_LOGINS;
  // מדריך ההצגה (docs/front-guide.md), אם הוא נמצא בעותק: הסיסמאות בו חייבות להתאים לכפתורים
  const guidePath = path.join(__dirname, '..', 'docs', 'front-guide.md');
  const guide = fs.existsSync(guidePath) ? fs.readFileSync(guidePath, 'utf8') : null;
  for (const a of demo.staff) {
    if (guide !== null) assert.ok(guide.includes(a.password), `${a.username} matches docs/front-guide.md`);
    const { db } = makeDb();
    assert.equal((await db.session.staffSignIn(a.username, a.password)).ok, true, a.username);
  }
  const { db } = makeDb();
  assert.equal((await db.session.signIn(demo.customer.email, demo.customer.password)).ok, true);
  assert.equal(JSON.stringify(DATA.logins).includes(DEMO.manager), false, 'the data itself keeps only hashes');
});
