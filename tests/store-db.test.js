'use strict';
// בדיקות לשכבת הנתונים של החנות והמערכת (app/shared/js/store-db.js).
const test = require('node:test');
const assert = require('node:assert/strict');

require('../app/shared/js/store-data.js');
const StoreDb = require('../app/shared/js/store-db.js');

const DATA = globalThis.SE_DATA;
const FIXED = new Date('2026-12-04T10:00:00Z');

function memory() {
  const map = new Map();
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k), map };
}

function makeDb(storage, now) {
  return StoreDb.createStoreDb({ data: DATA, storage: storage || memory(), now: now || (() => new Date(FIXED)) });
}

const GOOD = {
  name: 'ישראל ישראלי',
  email: 'Israel.Test@Example.com ',
  phone: '+972 50 123 4567',
  city: 'חולון',
  street: 'הרצל 10',
  shippingMethod: 'courier',
  paymentMethod: 'card',
  acceptTerms: true,
  lines: [{ sku: 'SE-AC-8001', qty: 1 }],
};

test('seed: every order line points at a real product and totals add up', () => {
  const db = makeDb();
  const skus = new Set(db.products().map((p) => p.sku));
  for (const o of db.orders()) {
    assert.ok(o.lines.length > 0, o.id);
    o.lines.forEach((l) => assert.ok(skus.has(l.sku), `${o.id} ${l.sku}`));
    const sub = o.lines.reduce((s, l) => s + l.price * l.qty, 0);
    assert.equal(o.subtotal, sub, o.id);
    assert.equal(o.total, o.subtotal + o.shipping, o.id);
    assert.ok(!JSON.stringify(o).includes('@today'), `${o.id} has unresolved date`);
    assert.equal(typeof o.shipping, 'number', `${o.id} shipping cost`);
    assert.ok(o.delivery && o.delivery.method && o.delivery.city, `${o.id} delivery details`);
  }
});

test('seed: paid orders have a tax document, unpaid ones do not', () => {
  const db = makeDb();
  for (const o of db.orders()) {
    const paidLike = o.payment.status === 'paid' || o.payment.status === 'refunded';
    assert.equal(o.documents.length > 0, paidLike, o.id);
  }
  const numbers = db.orders().flatMap((o) => o.documents.map((d) => d.number));
  assert.equal(new Set(numbers).size, numbers.length, 'document numbers are unique');
});

test('seed: free courier shipping from 499, paid below it', () => {
  const db = makeDb();
  const big = db.order('SE-10231'); // אוזניות 1,790
  assert.equal(big.shipping, 0);
  const s = db.cart.summary('courier');
  assert.equal(s.shipping, 0, 'empty cart has no shipping');
});

test('placeOrder: validation errors are returned in Hebrew and nothing is saved', () => {
  const db = makeDb();
  const before = db.orders().length;
  const r = db.placeOrder({ ...GOOD, email: 'not-an-email', phone: '123', acceptTerms: false });
  assert.equal(r.ok, false);
  assert.ok(r.errors.email && r.errors.phone && r.errors.acceptTerms);
  assert.equal(db.orders().length, before);
});

test('placeOrder: creates order, customer, task and log; reduces stock', () => {
  const db = makeDb();
  const stock = db.product('SE-AC-8001').stock;
  const r = db.placeOrder(GOOD);
  assert.equal(r.ok, true);
  assert.equal(r.isNewCustomer, true);
  assert.equal(r.order.status, 'received');
  assert.equal(r.order.shipping, 39, 'below 499 courier costs 39');
  assert.deepEqual(r.order.delivery, { method: 'courier', city: 'חולון', street: 'הרצל 10' }, 'delivery details are kept next to the cost');
  assert.equal(r.customer.email, 'israel.test@example.com');
  assert.equal(r.customer.phone, '050-123-4567');
  assert.equal(db.product('SE-AC-8001').stock, stock - 1);
  assert.ok(db.tasks().some((t) => t.related && t.related.id === r.order.id));
  assert.ok(db.automations()[0].text.includes(r.order.id));
});

test('placeOrder: same email joins the existing customer (no duplicate card)', () => {
  const db = makeDb();
  const count = db.customers().length;
  const r = db.placeOrder({ ...GOOD, email: 'NOA.LEVI@example.com' });
  assert.equal(r.ok, true);
  assert.equal(r.isNewCustomer, false);
  assert.equal(r.order.customerId, 'CUST-0001');
  assert.equal(db.customers().length, count);
});

test('placeOrder: every browser gets its own SE block, so two new browsers never start on the same number', () => {
  // אם כל דפדפן חדש מתחיל מאותו SE, WF13 דוחה את ההזמנה הראשונה של כל מבקר חדש כ-conflict
  const make = (r) => StoreDb.createStoreDb({ data: DATA, storage: memory(), now: () => new Date(FIXED), random: () => r });
  const a = make(0.1).placeOrder(GOOD);
  const b = make(0.7).placeOrder(GOOD);
  assert.equal(a.ok && b.ok, true);
  assert.notEqual(a.order.id, b.order.id);
  for (const id of [a.order.id, b.order.id]) assert.match(id, /^SE-\d{6,7}$/u, 'WF13 accepts SE-0000 to SE-0000000');
  const seedMax = Math.max(...makeDb().orders().map((o) => Number(o.id.replace(/\D/gu, ''))));
  assert.ok(Number(a.order.id.slice(3)) > seedMax, 'new numbers never reuse the demo orders');
  // the next order in the same browser continues the same block
  const db = make(0.5);
  const first = db.placeOrder(GOOD).order.id;
  const second = db.placeOrder({ ...GOOD, email: 'second@example.com' }).order.id;
  assert.equal(Number(second.slice(3)), Number(first.slice(3)) + 1);
  // the highest block still fits in 7 digits
  const top = make(0.999999).placeOrder(GOOD).order.id;
  assert.match(top, /^SE-\d{7}$/u);
});

test('placeOrder: repeated requestId returns the same order (idempotent)', () => {
  const db = makeDb();
  const a = db.placeOrder({ ...GOOD, requestId: 'req-1' });
  const b = db.placeOrder({ ...GOOD, requestId: 'req-1' });
  assert.equal(a.order.id, b.order.id);
  assert.equal(b.repeated, true);
  assert.equal(db.orders().filter((o) => o.id === a.order.id).length, 1);
});

test('placeOrder: cannot buy more than stock', () => {
  const db = makeDb();
  const r = db.placeOrder({ ...GOOD, lines: [{ sku: 'SE-DS-5003', qty: 99 }] });
  assert.equal(r.ok, false);
  assert.match(r.errors.lines, /נשארו רק/);
});

test('status: only allowed transitions; paid issues a document; cancel restocks', () => {
  const db = makeDb();
  const { order } = db.placeOrder({ ...GOOD, paymentMethod: 'bank' });
  assert.equal(db.updateOrderStatus(order.id, 'shipped').ok, false, 'cannot skip payment');
  assert.equal(db.updateOrderStatus(order.id, 'paid').ok, false, 'paid is never set by hand');
  assert.equal(db.confirmBankTransfer(order.id, { reference: '', by: 'sales' }).ok, false, 'bank transfer needs a reference');
  const paid = db.confirmBankTransfer(order.id, { reference: '884213', by: 'sales' });
  assert.equal(paid.ok, true);
  assert.equal(paid.order.documents[0].type, 'חשבונית מס-קבלה');
  const packTask = db.tasks().find((t) => t.related && t.related.id === order.id && /לארוז/.test(t.title));
  assert.ok(packTask && packTask.status === 'open', 'paid opens a packing task');
  const stock = db.product('SE-AC-8001').stock;
  const cancelled = db.updateOrderStatus(order.id, 'cancelled');
  assert.equal(cancelled.ok, true);
  assert.equal(cancelled.order.payment.status, 'refunded');
  assert.equal(cancelled.order.documents.at(-1).type, 'חשבונית זיכוי');
  assert.equal(db.product('SE-AC-8001').stock, stock + 1);
});

test('return: allowed within 14 days of delivery, refused after', () => {
  const db = makeDb();
  const recent = db.order('SE-10239');
  const old = db.order('SE-10237');
  assert.equal(db.returnWindow(recent).eligible, true);
  assert.equal(db.returnWindow(old).eligible, false);
  const bad = db.openTicket({ customerId: old.customerId, orderId: old.id, type: 'return', text: 'רוצה להחזיר' });
  assert.equal(bad.ok, false);
  const good = db.openTicket({ customerId: recent.customerId, orderId: recent.id, type: 'return', text: 'רוצה להחזיר את הטלפון' });
  assert.equal(good.ok, true);
  assert.equal(db.order('SE-10239').status, 'return_requested');
});

test('tickets: a customer cannot open a ticket on someone else\'s order', () => {
  const db = makeDb();
  const r = db.openTicket({ customerId: 'CUST-0002', orderId: 'SE-10231', type: 'question', text: 'שאלה על ההזמנה' });
  assert.equal(r.ok, false);
  assert.ok(r.errors.orderId);
});

test('session: sign in needs a known email and its password', async () => {
  const db = makeDb();
  assert.equal((await db.session.signIn('nobody@example.com', 'Customer#2026')).ok, false);
  assert.equal((await db.session.signIn('Noa.Levi@example.com', 'Customer#2026')).ok, true);
  assert.equal(db.session.customer().id, 'CUST-0001');
  db.session.signOut();
  assert.equal(db.session.customer(), null);
});

test('storage: state survives a reload, corrupt state is backed up and reseeded', () => {
  const storage = memory();
  const a = makeDb(storage);
  const { order } = a.placeOrder(GOOD);
  const b = makeDb(storage);
  assert.ok(b.order(order.id), 'order persisted');
  storage.setItem(StoreDb.keys.store, '{broken');
  const c = makeDb(storage);
  assert.equal(c.warning(), 'corrupt');
  assert.equal(storage.getItem(`${StoreDb.keys.store}-backup`), '{broken');
  assert.equal(c.order(order.id), null);
});

test('cart: quantity is capped by stock and by 5 per product', () => {
  const db = makeDb();
  db.cart.add('SE-DS-5003', 9); // מלאי 2
  assert.equal(db.cart.lines()[0].qty, 2);
  db.cart.add('SE-AC-8001', 9); // מלאי 30
  assert.equal(db.cart.lines()[1].qty, 5);
  assert.equal(db.cart.add('SE-LT-1005', 1).ok, true, 'preorder can be added');
});

test('status: shipping closes the packing task and adds tracking', () => {
  const db = makeDb();
  const { order } = db.placeOrder({ ...GOOD, paymentMethod: 'bank' });
  db.confirmBankTransfer(order.id, { reference: '884213', by: 'sales' });
  db.updateOrderStatus(order.id, 'packing');
  const shipped = db.updateOrderStatus(order.id, 'shipped');
  assert.ok(shipped.order.tracking && /^SEL\d{8}IL$/.test(shipped.order.tracking.number));
  const open = db.tasks().filter((t) => t.related && t.related.id === order.id && t.status !== 'done');
  assert.equal(open.length, 0, 'no open tasks left for a shipped order');
});

test('live chat: handoff opens a chat with the transcript and a task, staff replies, customer closes', () => {
  const storage = memory();
  const db = makeDb(storage);
  const sid = 'web:wtest1234abcd';
  assert.equal(db.openChat({ sessionId: 'bad id!' }).ok, false);
  assert.equal(db.openChat({ sessionId: sid, email: 'not-an-email' }).ok, false);
  const r = db.openChat({ sessionId: sid, name: 'נועה', transcript: [{ from: 'customer', text: 'אפשר להחזיר?' }, { from: 'bot', text: 'אין לי מידע מדויק' }, { from: 'hacker', text: 'x' }] });
  assert.equal(r.ok, true);
  assert.match(r.chat.id, /^C-\d{4}$/u);
  assert.equal(r.chat.status, 'waiting');
  assert.deepEqual(r.chat.messages.map((m) => m.from), ['customer', 'bot', 'system']);
  assert.equal(db.openChat({ sessionId: sid }).existing, true, 'one open chat per session');
  const task = db.tasks().find((t) => t.related && t.related.type === 'chat' && t.related.id === r.chat.id);
  assert.ok(task && task.status === 'open' && task.priority === 'high');
  assert.equal(db.chatSay(r.chat.id, { from: 'customer', sessionId: 'web:other12345', text: 'hi' }).ok, false, 'other session cannot write');
  assert.equal(db.chatSay(r.chat.id, { from: 'staff', text: 'שלום, כאן הצוות', by: 'sales' }).chat.status, 'active');
  assert.equal(db.chatSay(r.chat.id, { from: 'customer', sessionId: sid, text: 'תודה' }).ok, true);
  const again = makeDb(storage);
  assert.equal(again.chatBySession(sid).messages.length, 5, 'persisted');
  assert.equal(again.closeChat(r.chat.id, 'customer').chat.status, 'closed');
  assert.equal(again.chatBySession(sid), null);
  assert.equal(again.tasks().find((t) => t.id === task.id).status, 'done');
  assert.equal(again.chatSay(r.chat.id, { from: 'staff', text: 'עוד משהו' }).ok, false);
});

test('stock moves: reason, note and history; outgoing cannot exceed stock; count sets the real number', () => {
  const storage = memory();
  const db = makeDb(storage);
  const sku = 'SE-LT-1001';
  const start = db.product(sku).stock;
  const out = db.moveStock(sku, { reason: 'transfer_out', qty: 2, note: 'סניף צפון', by: 'manager' });
  assert.equal(out.ok, true);
  assert.equal(db.product(sku).stock, start - 2);
  assert.deepEqual([out.move.delta, out.move.before, out.move.after, out.move.by], [-2, start, start - 2, 'manager']);
  assert.equal(db.moveStock(sku, { reason: 'repair_out', qty: 999 }).errors.qty.includes('אין מספיק'), true);
  assert.ok(db.moveStock(sku, { reason: 'other_out', qty: 1 }).errors.note, 'other_out needs a note');
  assert.ok(db.moveStock(sku, { reason: 'order', qty: 1 }).errors.reason, 'automatic reasons are not manual');
  assert.ok(db.moveStock(sku, { reason: 'count', qty: '' }).errors.qty, 'empty count is not zero');
  assert.ok(db.moveStock(sku, { reason: 'receive', qty: 0 }).errors.qty);
  assert.equal(db.moveStock(sku, { reason: 'count', qty: 10 }).move.delta, 10 - (start - 2));
  assert.equal(db.moveStock(sku, { reason: 'count', qty: 10 }).unchanged, true, 'same count records nothing');
  assert.equal(db.setStock(sku, 7).ok, true);
  const again = makeDb(storage);
  assert.equal(again.product(sku).stock, 7, 'persisted');
  assert.deepEqual(again.stockMoves(sku).map((m) => m.reason), ['count', 'count', 'transfer_out']);
});

test('stock moves: an order and its cancellation are recorded automatically', () => {
  const db = makeDb();
  const before = db.product('SE-AC-8001').stock;
  const r = db.placeOrder(GOOD);
  assert.equal(r.ok, true);
  const m = db.stockMoves('SE-AC-8001')[0];
  assert.deepEqual([m.reason, m.delta, m.before, m.ref], ['order', -1, before, r.order.id]);
  assert.equal(db.updateOrderStatus(r.order.id, 'cancelled', { by: 'sales' }).ok, true);
  const c = db.stockMoves('SE-AC-8001')[0];
  assert.deepEqual([c.reason, c.delta, c.after, c.by], ['order_cancel', 1, before, 'sales']);
});

test('documents: every tax document from every order, newest first, with its order and customer', () => {
  const db = makeDb();
  const docs = db.documents();
  const expected = db.orders().reduce((n, o) => n + (o.documents || []).length, 0);
  assert.equal(docs.length, expected);
  assert.ok(docs.length > 0);
  for (let i = 1; i < docs.length; i += 1) assert.ok(String(docs[i - 1].issuedAt) >= String(docs[i].issuedAt));
  docs.forEach((d) => { assert.ok(d.orderId && d.customerId && d.number && d.type, JSON.stringify(d)); });
  assert.ok(docs.some((d) => d.amount < 0 && d.type === 'חשבונית זיכוי'), 'credit notes are included');
});

test('export/import: no password hashes in the file, bad files change nothing, import keeps a backup and restore undoes it', () => {
  const storage = memory();
  const db = makeDb(storage);
  const file = db.exportSnapshot();
  assert.equal(file.kind, 'ai-erp-store');
  assert.equal('credentials' in file.state, false);
  assert.equal('pendingSignIn' in file.state, false);
  const before = JSON.stringify(db.snapshot());
  assert.equal(db.importSnapshot('{not json').ok, false);
  assert.equal(db.importSnapshot({ ...file, state: { ...file.state, dataVersion: 'other' } }).ok, false);
  assert.equal(db.importSnapshot({ ...file, state: { ...file.state, products: file.state.products.concat([{ sku: 'SE-XX-0000', stock: 1 }]) } }).ok, false, 'unknown product');
  assert.equal(db.importSnapshot({ ...file, state: { ...file.state, products: file.state.products.map((p, i) => (i === 0 ? { ...p, stock: -1 } : p)) } }).ok, false, 'negative stock');
  const dupOrders = file.state.orders.concat([file.state.orders[0]]);
  assert.equal(db.importSnapshot({ ...file, state: { ...file.state, orders: dupOrders } }).ok, false, 'duplicate order id');
  assert.equal(JSON.stringify(db.snapshot()), before, 'rejected files change nothing');

  const edited = JSON.parse(JSON.stringify(file));
  edited.state.products.find((p) => p.sku === 'SE-LT-1001').stock = 3;
  const r = db.importSnapshot(JSON.stringify(edited));
  assert.equal(r.ok, true);
  assert.equal(r.summary.products, DATA.products.length);
  assert.equal(db.product('SE-LT-1001').stock, 3);
  assert.ok(Object.keys(db.snapshot().credentials || {}).length > 0, 'passwords stay from the current state');
  assert.equal(db.backupInfo().ok, true);
  assert.equal(db.restoreBackup().ok, true);
  assert.equal(db.product('SE-LT-1001').stock, JSON.parse(before).products.find((p) => p.sku === 'SE-LT-1001').stock);
  assert.equal(db.restoreBackup().ok, true, 'restore can be undone');
  assert.equal(db.product('SE-LT-1001').stock, 3);
});

test('addCustomer: a new customer from the CRM form, normalised, B2C or B2B by company, saved and kept after reload', () => {
  const storage = memory();
  const db = makeDb(storage);
  const before = db.customers().length;
  const r = db.addCustomer({ name: '  רונית   אברהם ', email: ' Ronit.A@Example.CO.IL ', phone: '+972 54 765 4321', city: ' באר  שבע ', marketing: true });
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.match(r.customer.id, /^CUST-\d{4}$/u);
  assert.equal(r.customer.name, 'רונית אברהם');
  assert.equal(r.customer.email, 'ronit.a@example.co.il');
  assert.equal(r.customer.phone, '054-765-4321');
  assert.equal(r.customer.city, 'באר שבע');
  assert.equal(r.customer.type, 'B2C');
  assert.equal(r.customer.company, undefined);
  assert.equal(r.customer.marketing, true);
  assert.equal(r.customer.marketingAt, FIXED.toISOString());
  assert.equal(r.customer.since, FIXED.toISOString());
  assert.equal(db.customers().length, before + 1);
  assert.ok(!db.customers().some((c, i, all) => all.findIndex((x) => x.id === c.id) !== i), 'ids stay unique');

  const b2b = db.addCustomer({ name: 'אבי שרון', email: 'avi@firm.example.com', phone: '03-5551234', city: 'תל אביב', company: " שרון   ושות' " });
  assert.equal(b2b.ok, true, JSON.stringify(b2b.errors));
  assert.equal(b2b.customer.type, 'B2B');
  assert.equal(b2b.customer.company, "שרון ושות'");
  assert.equal(b2b.customer.marketing, false);
  assert.equal(b2b.customer.marketingAt, null);
  assert.notEqual(b2b.customer.id, r.customer.id);

  const again = makeDb(storage);
  assert.ok(again.customer(r.customer.id), 'kept after reload');
  assert.equal(again.customer(b2b.customer.id).company, "שרון ושות'");
});

test('addCustomer: bad fields and a duplicate email change nothing', () => {
  const db = makeDb();
  const before = JSON.stringify(db.customers());
  const bad = db.addCustomer({ name: 'א', email: 'not-an-email', phone: '123', city: '', company: 'x'.repeat(81) });
  assert.equal(bad.ok, false);
  assert.deepEqual(Object.keys(bad.errors).sort(), ['city', 'company', 'email', 'phone', 'name'].sort());
  assert.equal(db.addCustomer({ name: 'x'.repeat(81), email: 'long@example.com', phone: '050-1234567', city: 'חיפה' }).errors.name !== undefined, true);
  assert.equal(db.addCustomer({ name: 'ארוך', email: `${'a'.repeat(115)}@example.com`, phone: '050-1234567', city: 'חיפה' }).errors.email !== undefined, true);
  assert.equal(db.addCustomer(null).ok, false);

  const taken = db.customers()[0];
  const dup = db.addCustomer({ name: 'מישהו אחר', email: ` ${taken.email.toUpperCase()} `, phone: '050-1234567', city: 'חיפה' });
  assert.equal(dup.ok, false);
  assert.ok(dup.errors.email);
  assert.equal(dup.existing.id, taken.id);
  assert.equal(JSON.stringify(db.customers()), before, 'nothing was saved');
});
