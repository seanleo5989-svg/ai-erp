// בדיקות מקומיות ל-WF13, order.create: מחיר מ-Products, משלוח לפי כללי החנות, לקוח, ומספרים רצים.
// הרצה:  node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, run, rec } = require('./wf13-harness');

require('../app/shared/js/store-data.js');
const DATA = globalThis.SE_DATA;
const ORDER = load('wf13-order.js');

const PRODUCTS = [
  rec({ ProductId: 'SE-AU-3001', Name: 'אוזניות', Price: 1790, InStock: true }),
  rec({ ProductId: 'SE-AC-8001', Name: 'מטען', Price: 129, InStock: true }),
  rec({ ProductId: 'SE-AC-8002', Name: 'כבל', Price: 49.9, InStock: false }),
];
const CUSTOMERS = [
  rec({ CustomerId: 'CUST-0001', Email: 'noa.levi@example.com', Name: 'נועה לוי' }),
  rec({ CustomerId: 'CUST-0012', Email: 'b2b@example.org', Name: 'עסק', Company: 'עסק בע"מ' }),
];
const ORDERS = [
  rec({ OrderId: 'ORD-0001', StoreOrderId: 'SE-10231', CustomerId: 'CUST-0001', Total: 1790, Status: 'Delivered' }),
  rec({ OrderId: 'ORD-0016', StoreOrderId: 'SE-10246', CustomerId: 'CUST-0012', Total: 19490, Status: 'New' }),
];

function order(payload, { products = PRODUCTS, customers = CUSTOMERS, orders = ORDERS } = {}) {
  const base = {
    storeOrderId: 'SE-10247',
    customer: { name: 'דנה חדשה', email: 'dana.new@example.com', phone: '050-123-4567', company: '', city: 'חיפה' },
    lines: [{ sku: 'SE-AU-3001', qty: 1 }],
    shipping: { method: 'courier' },
  };
  return run(ORDER, { nodes: { 'בדיקת הבקשה': [{ payload: Object.assign(base, payload) }], 'מוצרים': products, 'לקוחות': customers, 'הזמנות': orders } })[0];
}

test('מחיר מ-Products בלבד, משלוח שליח חינם מ-499 ₪, ORD ו-CUST הבאים', () => {
  const r = order({});
  assert.equal(r.route, 'create');
  assert.equal(r.order.OrderId, 'ORD-0017');
  assert.equal(r.order.Total, 1790);
  assert.equal(r.order.UnitPrice, 1790);
  assert.equal(r.order.Status, 'New');
  assert.equal(r.order.Lines, 'SE-AU-3001 × 1 · 1,790 ₪');
  assert.match(r.order.OrderDate, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(r.needCustomer, true);
  assert.equal(r.newCustomer.CustomerId, 'CUST-0013');
  assert.equal(r.newCustomer.Type, 'B2C');
  assert.deepEqual(r.response, { ok: true, status: 'created', orderId: 'ORD-0017', total: 1790, subtotal: 1790, shipping: 0 });
});

test('משלוח לכל שיטה ולכל צד של הסף: זהה ל-store-data.js', () => {
  for (const m of DATA.shippingMethods) {
    for (const [sku, qty] of [['SE-AC-8001', 1], ['SE-AC-8001', 4]]) {
      const r = order({ lines: [{ sku, qty }], shipping: { method: m.id } });
      const subtotal = 129 * qty;
      const expected = m.freeAbove && subtotal >= DATA.freeShippingFrom ? 0 : m.price;
      assert.equal(r.response.shipping, expected, `${m.id} ${subtotal}`);
      assert.equal(r.order.Total, subtotal + expected);
      if (expected) assert.match(r.order.Lines, new RegExp(`משלוח \\(${m.name}\\) · ${expected} ₪`));
    }
  }
});

test('כמה שורות: ProductId/Quantity/UnitPrice מהשורה הראשונה, Lines לכל השורות, אגורות', () => {
  const r = order({ lines: [{ sku: 'SE-AC-8002', qty: 2 }, { sku: 'SE-AC-8001', qty: 1 }], shipping: { method: 'locker' } });
  assert.equal(r.order.ProductId, 'SE-AC-8002');
  assert.equal(r.order.Quantity, 2);
  assert.equal(r.order.UnitPrice, 49.9);
  assert.equal(r.order.Total, 228.8 + 25);
  assert.equal(r.order.Lines, 'SE-AC-8002 × 2 · 49.90 ₪\nSE-AC-8001 × 1 · 129 ₪\nמשלוח (נקודת איסוף או לוקר) · 25 ₪');
});

test('לקוח קיים לפי מייל (בלי תלות באותיות): בלי לקוח חדש. עם חברה: B2B', () => {
  const r = order({ customer: { name: 'נועה', email: 'Noa.Levi@example.com', phone: '0501234567', city: 'תל אביב' } });
  assert.equal(r.needCustomer, false);
  assert.equal(r.newCustomer, null);
  assert.equal(r.order.CustomerId, 'CUST-0001');
  const b = order({ customer: { name: 'חברה', email: 'new.biz@example.com', phone: '0501234567', company: 'חדשה בע"מ', city: 'חולון' } });
  assert.equal(b.newCustomer.Type, 'B2B');
  assert.equal(b.response.customerId, undefined);
});

test('אותה הזמנה מהחנות פעמיים: מחזירים את הקיימת (אידמפוטנטי)', () => {
  const r = order({ storeOrderId: 'SE-10246', customer: { name: 'עסק', email: 'b2b@example.org', phone: '0501234567', city: 'x' } });
  assert.equal(r.route, 'existing');
  assert.deepEqual(r.response, { ok: true, status: 'existing', orderId: 'ORD-0016', total: 19490 });
});

test('אותו מספר הזמנה מלקוח אחר: נדחה, לא דורס ולא מחזיר את ההזמנה של האחר', () => {
  const r = order({ storeOrderId: 'SE-10246' });
  assert.equal(r.route, 'error');
  assert.equal(r.response.reason, 'conflict');
  assert.equal(JSON.stringify(r).includes('ORD-0016'), false);
});

test('מק"ט שלא בקטלוג נדחה', () => {
  const r = order({ lines: [{ sku: 'SE-XX-9999', qty: 1 }] });
  assert.equal(r.route, 'error');
  assert.equal(r.response.reason, 'unknown_product');
});

test('טבלאות ריקות (alwaysOutputData): ORD-0001 ו-CUST-0001', () => {
  const r = order({}, { customers: [{}], orders: [{}] });
  assert.equal(r.order.OrderId, 'ORD-0001');
  assert.equal(r.newCustomer.CustomerId, 'CUST-0001');
});
