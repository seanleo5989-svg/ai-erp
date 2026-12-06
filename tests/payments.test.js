'use strict';
// בדיקות למסלול התשלום: ליבה (pay-core), ספק סביבת הבדיקה (pay-provider-sim), מתאם (pay-adapter) ושכבת הנתונים.
const test = require('node:test');
const assert = require('node:assert/strict');

require('../app/shared/js/store-data.js');
const StoreDb = require('../app/shared/js/store-db.js');
const PayCore = require('../app/shared/js/pay-core.js');
const PaySim = require('../app/shared/js/pay-provider-sim.js');
const PayAdapter = require('../app/shared/js/pay-adapter.js');

const DATA = globalThis.SE_DATA;
const KEYS = { tokenKey: 'a1'.repeat(32), webhookSecret: 'b2'.repeat(32) };
const ALLOWED_PAYMENT_FIELDS = ['id', 'orderId', 'provider', 'providerRef', 'txId', 'amount', 'currency', 'status', 'method', 'installments', 'idempotencyKey', 'createdAt', 'confirmedAt', 'confirmedBy'];

function memory() {
  const map = new Map();
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
}

function setup(orderInput) {
  let t = new Date('2026-12-04T10:00:00Z').getTime();
  const clock = { now: () => new Date(t), advance: (ms) => { t += ms; } };
  const storage = memory();
  const db = StoreDb.createStoreDb({ data: DATA, storage, now: clock.now });
  const provider = PaySim.createSimProvider({ storage, now: clock.now, keys: KEYS });
  const adapter = PayAdapter.createPaymentAdapter({ db, provider, webhookSecret: KEYS.webhookSecret, now: clock.now });
  const placed = db.placeOrder({
    name: 'ישראל ישראלי', email: 'pay.test@example.com', phone: '050-123-4567', city: 'חולון', street: 'הרצל 10',
    shippingMethod: 'courier', paymentMethod: 'card', installments: 3, acceptTerms: true, lines: [{ sku: 'SE-AC-8001', qty: 1 }],
    ...(orderInput || {}),
  });
  assert.equal(placed.ok, true, JSON.stringify(placed.errors));
  return { db, provider, adapter, clock, storage, order: placed.order };
}
const tokenOf = (pageUrl) => pageUrl.split('#t=')[1];
const base = () => ({ name: 'ישראל ישראלי', email: 'pay.test2@example.com', phone: '050-123-4567', city: 'חולון', street: 'הרצל 10', shippingMethod: 'courier', paymentMethod: 'card', acceptTerms: true });

test('core: token signature, expiry and tampering', async () => {
  const token = await PayCore.signToken(KEYS.tokenKey, { ref: 'SIM-1', exp: 2000 });
  assert.equal((await PayCore.readToken(KEYS.tokenKey, token, 1000)).ok, true);
  assert.equal((await PayCore.readToken(KEYS.tokenKey, token, 3000)).error, 'expired');
  const [body, sig] = token.split('.');
  const forged = `${PayCore.b64urlEncode(JSON.stringify({ ref: 'SIM-2', exp: 2000 }))}.${sig}`;
  assert.equal((await PayCore.readToken(KEYS.tokenKey, forged, 1000)).error, 'bad_signature');
  assert.equal((await PayCore.readToken('c3'.repeat(32), token, 1000)).error, 'bad_signature', 'other key');
  assert.equal((await PayCore.readToken(KEYS.tokenKey, `${body}`, 1000)).error, 'malformed');
  assert.equal(PayCore.safeEqual('abc', 'abc'), true);
  assert.equal(PayCore.safeEqual('abc', 'abd'), false);
  assert.equal(PayCore.sameAmount(468, 468.0), true);
  assert.equal(PayCore.sameAmount(468, 467.99), false);
});

test('happy path: card payment, signed notification, paid with one document', async () => {
  const { db, provider, adapter, order } = setup();
  const pay = await adapter.createPayment(order.id);
  assert.equal(pay.ok, true);
  assert.match(pay.pageUrl, /^\.\.\/pay\/index\.html#t=/);
  const opened = await provider.openSession(tokenOf(pay.pageUrl));
  assert.equal(opened.ok, true);
  assert.equal(opened.session.amount, order.total);
  assert.equal(opened.session.installments, 3);
  const done = await provider.complete(tokenOf(pay.pageUrl), 'success');
  const r = await adapter.verifyNotification(done.notification);
  assert.equal(r.http, 200);
  assert.equal(r.status, 'paid');
  const after = db.order(order.id);
  assert.equal(after.status, 'paid');
  assert.equal(after.documents.length, 1);
  assert.equal(after.payment.txId, done.session.providerRef ? JSON.parse(done.notification.rawBody).txId : null);
  const rec = db.paymentsFor(order.id)[0];
  assert.equal(rec.status, 'paid');
  assert.equal(rec.confirmedBy, 'provider');
  assert.ok(after.timeline.some((e) => e.title && e.title.includes(after.documents[0].number)), 'document shows in the timeline');
});

test('amount and installments come from the stored order, not from the browser', async () => {
  const { provider, adapter, order } = setup();
  const pay = await adapter.createPayment(order.id, { amount: 1, installments: 12 });
  const opened = await provider.openSession(tokenOf(pay.pageUrl));
  assert.equal(opened.session.amount, order.total);
  assert.equal(opened.session.installments, 3, 'the browser cannot change the number chosen at checkout');
});

test('installments: no interest; up to 12, and up to 36 above 2,000', async () => {
  const policy = DATA.installments;
  assert.deepEqual(policy, { max: 12, maxAbove: 36, above: 2000 });
  // 1,790 ₪: עד 12 תשלומים
  const small = setup({ installments: 12, lines: [{ sku: 'SE-AU-3001', qty: 1 }] });
  assert.equal(small.order.payment.installments, 12);
  assert.equal(small.db.placeOrder({ ...base(), installments: 13, lines: [{ sku: 'SE-AU-3001', qty: 1 }] }).errors.installments, 'בהזמנה בסכום הזה אפשר לחלק עד 12 תשלומים');
  // 10,490 ₪: עד 36 תשלומים, והסכום לא משתנה
  const { db, provider, adapter, order } = setup({ installments: 36, lines: [{ sku: 'SE-LT-1001', qty: 1 }] });
  assert.equal(order.total, order.subtotal + order.shipping, 'no interest');
  assert.equal(order.interest, undefined);
  assert.ok(db.placeOrder({ ...base(), installments: 37, lines: [{ sku: 'SE-LT-1001', qty: 1 }] }).errors.installments);
  const pay = await adapter.createPayment(order.id);
  const done = await provider.complete(tokenOf(pay.pageUrl), 'success');
  assert.equal(done.session.installments, 36);
  assert.equal(done.session.amount, order.total);
  assert.equal((await adapter.verifyNotification(done.notification)).status, 'paid');
  assert.equal(db.order(order.id).documents[0].amount, order.total);
  assert.equal(db.installmentsMax(2000), 12, 'exactly 2,000 is not above');
  assert.equal(db.installmentsMax(2000.01), 36);
  // תשלומים רק בכרטיס
  assert.equal(setup({ paymentMethod: 'bit', installments: 36 }).order.payment.installments, 1);
});

test('double click on "לתשלום" opens one payment', async () => {
  const { db, adapter, order } = setup();
  const [a, b] = await Promise.all([adapter.createPayment(order.id), adapter.createPayment(order.id)]);
  assert.equal(a.ok && b.ok, true);
  assert.equal(a.providerRef, b.providerRef);
  assert.equal(db.paymentsFor(order.id).length, 1);
  const c = await adapter.createPayment(order.id);
  assert.equal(c.providerRef, a.providerRef);
  assert.equal(c.repeated, true);
});

test('duplicate notification is processed once', async () => {
  const { db, provider, adapter, order } = setup();
  const pay = await adapter.createPayment(order.id);
  const done = await provider.complete(tokenOf(pay.pageUrl), 'success');
  await adapter.verifyNotification(done.notification);
  const invoices = db.snapshot().counters.invoice;
  const again = await adapter.verifyNotification(done.notification);
  assert.equal(again.status, 'duplicate');
  assert.equal(db.order(order.id).documents.length, 1);
  assert.equal(db.snapshot().counters.invoice, invoices);
});

test('bad signature or a body changed after signing: 401, order untouched', async () => {
  const { db, provider, adapter, order } = setup();
  const pay = await adapter.createPayment(order.id);
  const done = await provider.complete(tokenOf(pay.pageUrl), 'success');
  const badSig = await adapter.verifyNotification({ rawBody: done.notification.rawBody, signature: '0'.repeat(64) });
  assert.equal(badSig.http, 401);
  assert.equal(badSig.reason, 'bad_signature');
  const tampered = done.notification.rawBody.replace(`"amount":${order.total}`, '"amount":1');
  const badBody = await adapter.verifyNotification({ rawBody: tampered, signature: done.notification.signature });
  assert.equal(badBody.http, 401);
  assert.equal(db.order(order.id).status, 'received');
  assert.equal(db.automations()[0].flow, 'error-handler');
  const good = await adapter.verifyNotification(done.notification);
  assert.equal(good.status, 'paid', 'the real notification still works afterwards');
});

test('signed notification with a different amount is rejected and a task opens', async () => {
  const { db, adapter, order } = setup();
  const pay = await adapter.createPayment(order.id);
  const forged = await PayCore.signNotification(KEYS.webhookSecret, {
    type: 'payment.result', providerRef: pay.providerRef, txId: 'TX-MISMATCH', orderId: order.id, amount: order.total - 100,
    currency: 'ILS', status: 'success', method: 'card', installments: 1, occurredAt: new Date('2026-12-04T10:00:00Z').toISOString(),
  });
  const r = await adapter.verifyNotification(forged);
  assert.equal(r.status, 'rejected');
  assert.equal(r.reason, 'amount_mismatch');
  assert.equal(db.order(order.id).status, 'received');
  assert.equal(db.order(order.id).documents.length, 0);
  assert.ok(db.tasks().some((t) => /הסכום לא תואם/u.test(t.title)));
});

test('one-time code: a used code and an expired code are refused', async () => {
  const { db, provider, adapter, clock, order } = setup();
  const pay = await adapter.createPayment(order.id);
  await provider.complete(tokenOf(pay.pageUrl), 'cancelled');
  assert.equal((await provider.openSession(tokenOf(pay.pageUrl))).error, 'used');
  assert.equal((await provider.complete(tokenOf(pay.pageUrl), 'success')).ok, false, 'cannot pay twice with one code');
  const second = await adapter.createPayment(order.id);
  assert.notEqual(second.providerRef, pay.providerRef, 'after the page closed, a new attempt opens');
  clock.advance(PaySim.TTL_MS + 60000);
  assert.equal((await provider.openSession(tokenOf(second.pageUrl))).error, 'expired');
  const third = await adapter.createPayment(order.id);
  assert.notEqual(third.providerRef, second.providerRef);
  assert.equal(db.paymentsFor(order.id).find((p) => p.providerRef === second.providerRef).status, 'expired');
});

test('declined keeps the order waiting; a retry can then succeed', async () => {
  const { db, provider, adapter, order } = setup();
  const first = await adapter.createPayment(order.id);
  const declined = await provider.complete(tokenOf(first.pageUrl), 'declined');
  const r1 = await adapter.verifyNotification(declined.notification);
  assert.equal(r1.status, 'declined');
  assert.equal(db.order(order.id).status, 'received');
  assert.equal(db.order(order.id).payment.lastResult.status, 'failed');
  const retry = await adapter.createPayment(order.id);
  assert.notEqual(retry.providerRef, first.providerRef);
  const ok = await provider.complete(tokenOf(retry.pageUrl), 'success');
  assert.equal((await adapter.verifyNotification(ok.notification)).status, 'paid');
  assert.deepEqual(db.paymentsFor(order.id).map((p) => p.status).sort(), ['failed', 'paid']);
});

test('missing notification is resolved through getStatus, and a late copy is a duplicate', async () => {
  const { db, provider, adapter, order } = setup();
  const pay = await adapter.createPayment(order.id);
  const done = await provider.complete(tokenOf(pay.pageUrl), 'success'); // ההודעה "לא הגיעה"
  assert.equal(db.order(order.id).status, 'received');
  assert.equal(adapter.getStatus(pay.providerRef).status, 'success');
  const r = await adapter.reconcile(order.id);
  assert.equal(r.status, 'paid');
  assert.equal(db.paymentsFor(order.id)[0].confirmedBy, 'status-check');
  assert.equal((await adapter.verifyNotification(done.notification)).status, 'duplicate');
  assert.equal(db.order(order.id).documents.length, 1);
});

test('stale notification is rejected; a direct status check still settles it', async () => {
  const { db, provider, adapter, clock, order } = setup();
  const pay = await adapter.createPayment(order.id);
  const done = await provider.complete(tokenOf(pay.pageUrl), 'success');
  clock.advance(PayAdapter.FRESH_MS + 60000);
  const r = await adapter.verifyNotification(done.notification);
  assert.equal(r.reason, 'stale');
  assert.equal(db.order(order.id).status, 'received');
  assert.equal((await adapter.reconcile(order.id)).status, 'paid');
});

test('payment for a cancelled order is rejected and flagged for refund', async () => {
  const { db, provider, adapter, order } = setup();
  const pay = await adapter.createPayment(order.id);
  assert.equal(db.updateOrderStatus(order.id, 'cancelled', { by: 'sales' }).ok, true);
  const done = await provider.complete(tokenOf(pay.pageUrl), 'success');
  const r = await adapter.verifyNotification(done.notification);
  assert.equal(r.status, 'rejected');
  assert.equal(r.reason, 'order_not_payable');
  assert.equal(db.order(order.id).documents.length, 0);
  assert.equal(db.paymentsFor(order.id)[0].status, 'needs_refund');
  assert.ok(db.tasks().some((t) => /להחזיר/u.test(t.title)));
  assert.equal((await adapter.createPayment(order.id)).error, 'not_payable');
});

test('a second successful payment on a paid order is rejected as double payment', async () => {
  const { db, provider, adapter, order } = setup();
  const a = await adapter.createPayment(order.id);
  // עסקה שנייה שנפתחה אצל הספק לפני שהראשונה הושלמה (למשל מלשונית אחרת)
  const b = await provider.createSession({ orderId: order.id, amount: order.total, currency: 'ILS', method: 'card', installments: 1, idempotencyKey: `pay:${order.id}:9` });
  db.recordPaymentStart({ orderId: order.id, provider: 'sim', providerRef: b.providerRef, idempotencyKey: `pay:${order.id}:9`, installments: 1 });
  const first = await provider.complete(tokenOf(a.pageUrl), 'success');
  assert.equal((await adapter.verifyNotification(first.notification)).status, 'paid');
  const second = await provider.complete(b.token, 'success');
  const r = await adapter.verifyNotification(second.notification);
  assert.equal(r.reason, 'double_payment');
  assert.equal(db.order(order.id).documents.length, 1);
  assert.ok(db.tasks().some((t) => /תשלום כפול/u.test(t.title)));
});

test('bank transfer: no payment page; staff confirm with a reference', async () => {
  const { db, adapter, order } = setup({ paymentMethod: 'bank', installments: undefined });
  const pay = await adapter.createPayment(order.id);
  assert.equal(pay.ok, false);
  assert.equal(pay.error, 'bank');
  assert.equal(db.confirmBankTransfer(order.id, { reference: 'x', by: 'sales' }).ok, false);
  const r = db.confirmBankTransfer(order.id, { reference: '884213', by: 'sales' });
  assert.equal(r.ok, true);
  assert.equal(r.order.status, 'paid');
  const rec = db.paymentsFor(order.id)[0];
  assert.equal(rec.provider, 'bank');
  assert.equal(rec.confirmedBy, 'staff:sales');
  assert.equal(db.confirmBankTransfer(order.id, { reference: '884213', by: 'sales' }).ok, false, 'cannot confirm twice');
});

test('payment records hold no card data, only the allowed fields', async () => {
  const { db, provider, adapter, order } = setup();
  const pay = await adapter.createPayment(order.id);
  const done = await provider.complete(tokenOf(pay.pageUrl), 'success');
  await adapter.verifyNotification(done.notification);
  db.payments().forEach((p) => Object.keys(p).forEach((k) => assert.ok(ALLOWED_PAYMENT_FIELDS.includes(k), `unexpected field ${k}`)));
  const raw = JSON.stringify(db.snapshot()) + JSON.stringify(provider.getStatus(pay.providerRef));
  assert.doesNotMatch(raw, /cvv|cardNumber|expiry|pan"/iu);
});

test('installments: only for card, and within the store limit', () => {
  const { db } = setup();
  const base = { name: 'ישראל ישראלי', email: 'x.y@example.com', phone: '050-123-4567', city: 'חולון', street: 'הרצל 10', shippingMethod: 'courier', acceptTerms: true, lines: [{ sku: 'SE-AC-8001', qty: 1 }] };
  assert.ok(db.placeOrder({ ...base, paymentMethod: 'card', installments: 99 }).errors.installments);
  assert.equal(db.placeOrder({ ...base, paymentMethod: 'bit', installments: 6 }).order.payment.installments, 1);
});

test('paying again after a lost success notification settles the order instead of charging twice', async () => {
  const { db, provider, adapter, order } = setup();
  const pay = await adapter.createPayment(order.id);
  await provider.complete(tokenOf(pay.pageUrl), 'success'); // ההודעה לא הגיעה
  const again = await adapter.createPayment(order.id);
  assert.equal(again.ok, false);
  assert.equal(again.error, 'already_paid');
  assert.equal(db.order(order.id).status, 'paid');
  assert.equal(db.paymentsFor(order.id).length, 1, 'no second payment attempt was opened');
});

test('a cancelled payment page lets the customer try again', async () => {
  const { db, provider, adapter, order } = setup();
  const pay = await adapter.createPayment(order.id);
  await provider.complete(tokenOf(pay.pageUrl), 'cancelled'); // גם כאן ההודעה לא הגיעה
  const again = await adapter.createPayment(order.id);
  assert.equal(again.ok, true);
  assert.equal(db.paymentsFor(order.id).find((p) => p.providerRef === pay.providerRef).status, 'cancelled');
});
