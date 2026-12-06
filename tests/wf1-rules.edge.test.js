// בדיקות קצה לכללי WF1. מריצות את קוד הייצור בלי n8n ובלי רשת.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const CODE = fs.readFileSync(path.join(__dirname, '..', 'workflows', 'src', 'wf1-rules.js'), 'utf8');
const TODAY = '2026-12-01';

const DATA = {
  customers: [{ id: 'recC1', CustomerId: 'CUST-0001', Name: 'לקוח לדוגמה' }],
  orders: [
    {
      id: 'recO1',
      OrderId: 'ORD-0001',
      CustomerId: 'CUST-0001',
      ProductId: 'PRD-0001',
      Quantity: 2,
      Total: 118.01,
    },
  ],
  products: [{ id: 'recP1', ProductId: 'PRD-0001', Name: 'מוצר לדוגמה' }],
};

const asAirtable = ({ id, ...fields }) => ({
  id,
  createdTime: '2026-12-01T08:00:00.000Z',
  fields,
});

function run(drafts, invoices = []) {
  const nodes = {
    'טיוטה לבדיקה': drafts,
    'כל הלקוחות': DATA.customers.map(asAirtable),
    'כל ההזמנות': DATA.orders.map(asAirtable),
    'כל המוצרים': DATA.products.map(asAirtable),
    'מסמכים קיימים': invoices.length ? invoices.map(asAirtable) : [{}],
  };
  const $ = (name) => ({ all: () => (nodes[name] || []).map((json) => ({ json })) });
  const DateTime = { now: () => ({ setZone: () => ({ toISODate: () => TODAY }) }) };
  return new Function('$', 'DateTime', CODE)($, DateTime).map(({ json }) => json);
}

const draft = (overrides = {}) => ({
  recordId: 'recD1',
  DocType: 'TaxInvoice',
  CustomerId: 'CUST-0001',
  Description: 'שירות בדיקה',
  ...overrides,
});

test('סכום כולל עם אגורות מתעגל לשתי ספרות ושומר על הסכום הכולל', () => {
  const [result] = run([draft({ Total: 100.01 })]);
  assert.equal(result.valid, true, result.reasons);
  assert.equal(result.Amount, 84.75);
  assert.equal(result.VatAmount, 15.26);
  assert.equal(result.Total, 100.01);
});

test('סכום לפני מע״מ עם אגורות מעגל את המע״מ ואת הסכום הכולל', () => {
  const [result] = run([draft({ Amount: 12.34 })]);
  assert.equal(result.valid, true, result.reasons);
  assert.equal(result.VatAmount, 2.22);
  assert.equal(result.Total, 14.56);
});

test('סכום זעיר של אגורה אינו נעלם בעיגול', () => {
  const [result] = run([draft({ Total: 0.01 })]);
  assert.equal(result.valid, true, result.reasons);
  assert.equal(result.Amount, 0.01);
  assert.equal(result.VatAmount, 0);
  assert.equal(result.Total, 0.01);
});

test('תאריך הזהה בדיוק לתאריך המסמך האחרון מאותו סוג מותר', () => {
  const invoices = [
    {
      id: 'recI1',
      InvoiceId: 'DOC-0007',
      DocType: 'TaxInvoice',
      Status: 'Issued',
      IssueDate: '2026-11-30',
    },
  ];
  const [result] = run([draft({ Total: 10, IssueDate: '2026-11-30' })], invoices);
  assert.equal(result.valid, true, result.reasons);
});

test('יום 31.12.2024 משתמש במע״מ 17%', () => {
  const [result] = run([draft({ Amount: 100, IssueDate: '2024-12-31' })]);
  assert.equal(result.valid, true, result.reasons);
  assert.equal(result.VatRate, 0.17);
  assert.equal(result.VatAmount, 17);
  assert.equal(result.Total, 117);
});

test('יום 01.01.2025 משתמש במע״מ 18%', () => {
  const [result] = run([draft({ Amount: 100, IssueDate: '2025-01-01' })]);
  assert.equal(result.valid, true, result.reasons);
  assert.equal(result.VatRate, 0.18);
  assert.equal(result.VatAmount, 18);
  assert.equal(result.Total, 118);
});

test('שדות חובה ריקים ו-null נדחים באותן סיבות', () => {
  const [empty, nil] = run([
    draft({ recordId: 'recE', DocType: '', CustomerId: '', Total: 10 }),
    draft({ recordId: 'recN', DocType: null, CustomerId: null, Total: 10 }),
  ]);
  assert.equal(empty.valid, false);
  assert.equal(nil.valid, false);
  assert.equal(empty.reasons, nil.reasons);
  assert.match(empty.reasons, /סוג מסמך חסר או לא מוכר/);
  assert.match(empty.reasons, /CustomerId חסר או לא בפורמט/);
});

test('שדות רשות ריקים ו-null מנורמלים באותה צורה', () => {
  const [empty] = run([
    draft({ Total: 10, OrderId: '', IssueDate: '', InvoiceId: '', InvoiceNumber: '' }),
  ]);
  const [nil] = run([
    draft({ Total: 10, OrderId: null, IssueDate: null, InvoiceId: null, InvoiceNumber: null }),
  ]);
  assert.equal(empty.valid, true, empty.reasons);
  assert.equal(nil.valid, true, nil.reasons);
  assert.equal(empty.orderId, '');
  assert.equal(nil.orderId, '');
  assert.equal(empty.invoiceId, 'DOC-0001');
  assert.equal(nil.invoiceId, 'DOC-0001');
});

test('רווחים סביב מזהי לקוח והזמנה מוסרים לפני האימות', () => {
  const [result] = run([
    draft({
      DocType: ' TaxInvoiceReceipt ',
      CustomerId: '  CUST-0001  ',
      OrderId: '\tORD-0001\n',
      Description: '',
    }),
  ]);
  assert.equal(result.valid, true, result.reasons);
  assert.equal(result.docType, 'TaxInvoiceReceipt');
  assert.equal(result.customerId, 'CUST-0001');
  assert.equal(result.orderId, 'ORD-0001');
  assert.equal(result.Total, 118.01);
});

test('קבלה ללא הזמנה תקינה כשיש סכום ותיאור', () => {
  const [result] = run([
    draft({ DocType: 'Receipt', OrderId: null, Total: 45.67, Description: 'תשלום במזומן' }),
  ]);
  assert.equal(result.valid, true, result.reasons);
  assert.equal(result.VatRate, 0);
  assert.equal(result.Amount, 45.67);
  assert.equal(result.VatAmount, 0);
  assert.equal(result.PaymentStatus, 'Paid');
});

test('מתוך שלוש טיוטות מס לאותה הזמנה רק הראשונה עוברת', () => {
  const results = run([
    draft({ recordId: 'recD1', OrderId: 'ORD-0001', Description: '' }),
    draft({ recordId: 'recD2', OrderId: 'ORD-0001', Description: '' }),
    draft({ recordId: 'recD3', OrderId: 'ORD-0001', Description: '' }),
  ]);
  assert.equal(results[0].valid, true, results[0].reasons);
  for (const result of results.slice(1)) {
    assert.equal(result.valid, false);
    assert.match(result.reasons, /יותר מטיוטה אחת להזמנה ORD-0001/);
  }
  assert.deepEqual(results.map((result) => result.invoiceId), ['DOC-0001', 'DOC-0002', 'DOC-0003']);
});

test('InvoiceId בפורמט שגוי נדחה ללא todo', () => {
  const [result] = run([draft({ InvoiceId: 'invoice-42', Total: 10 })]);
  assert.equal(result.valid, false);
  assert.match(result.reasons, /לא בפורמט DOC-0000/);
});

test('רווחים סביב InvoiceId תקין מוסרים והערך מתקבל', () => {
  const [result] = run([draft({ InvoiceId: '  DOC-0042  ', Total: 10 })]);
  assert.equal(result.valid, true, result.reasons);
  assert.equal(result.invoiceId, 'DOC-0042');
});

test('InvoiceId שהוא null מקבל מזהה חדש אחרי המזהה הקיים הגבוה ביותר', () => {
  const invoices = [
    { id: 'recI1', InvoiceId: 'DOC-0099', DocType: 'Receipt', Status: 'Issued', IssueDate: '2026-11-01' },
  ];
  const [result] = run([draft({ InvoiceId: null, Total: 10 })], invoices);
  assert.equal(result.valid, true, result.reasons);
  assert.equal(result.invoiceId, 'DOC-0100');
});

test('תאריך של היום מותר ואינו נחשב לתאריך עתידי', () => {
  const [result] = run([draft({ Total: 10, IssueDate: TODAY })]);
  assert.equal(result.valid, true, result.reasons);
});
