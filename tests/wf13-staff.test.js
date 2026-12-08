// בדיקות מקומיות ל-WF13, ה-Webhook של הצוות: בדיקת בקשה, לוח בקרה, רשימות, מעברי סטטוס וטיוטת מסמך.
// הרצה:  node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, run, rec, hook } = require('./wf13-harness');

const CHECK = load('wf13-staff-check.js');
const DASH = load('wf13-dashboard.js');
const LIST = load('wf13-list.js');
const STATUS = load('wf13-order-status.js');

const check = (body, headers) => run(CHECK, { input: hook(body, headers) })[0];
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());

test('פעולה לא מוכרת: 400', () => {
  const r = check({ action: 'delete.everything', payload: {} });
  assert.equal(r.httpStatus, 400);
  assert.equal(r.response.status, 'unknown_action');
});

test('list: רק טבלאות מהרשימה, limit 1–100, ברירת מחדל 50', () => {
  assert.deepEqual(check({ action: 'list', payload: { table: 'Orders' } }).payload, { table: 'Orders', limit: 50 });
  assert.equal(check({ action: 'list', payload: { table: 'Users' } }).response.status, 'invalid');
  assert.equal(check({ action: 'list', payload: { table: 'Leads', limit: 101 } }).response.status, 'invalid');
});

test('invoice.draft: טיוטה בלבד, בלי מספר. Receipt ותמיד Paid, חשבונית מס לפי הבקשה', () => {
  const r = check({ action: 'invoice.draft', payload: { docType: 'TaxInvoice', customerId: 'cust-0003', description: 'ייעוץ התקנה', total: 590 } });
  assert.deepEqual(r.payload.draft, { DocType: 'TaxInvoice', CustomerId: 'CUST-0003', OrderId: '', Description: 'ייעוץ התקנה', Total: 590, PaymentStatus: 'Unpaid', Status: 'Draft' });
  const receipt = check({ action: 'invoice.draft', payload: { docType: 'Receipt', customerId: 'CUST-0003', description: 'תשלום', total: 100, paymentStatus: 'Unpaid' } });
  assert.equal(receipt.payload.draft.PaymentStatus, 'Paid');
  assert.equal(check({ action: 'invoice.draft', payload: { docType: 'Quote', customerId: 'CUST-0003', description: 'x', total: 1 } }).response.status, 'invalid');
});

test('order.status ו-task.update: ערכים מהרשימה בלבד', () => {
  const ok = check({ action: 'order.status', payload: { orderId: 'ord-0002', status: 'Shipped' } });
  assert.equal(ok.formula.order, '{OrderId}="ORD-0002"');
  assert.equal(check({ action: 'order.status', payload: { orderId: 'ORD-0002', status: 'New' } }).response.status, 'invalid');
  assert.equal(check({ action: 'task.update', payload: { recordId: 'recAAAAAAAAAAAAAA', status: 'Done' } }).route, 'task.update');
  assert.equal(check({ action: 'task.update', payload: { recordId: 'rec1', status: 'Done' } }).response.status, 'invalid');
});

test('list: סינון לפי Type רק ב-Tasks (Sales / Service / Ops)', () => {
  assert.deepEqual(check({ action: 'list', payload: { table: 'Tasks', type: 'Service' } }).payload, { table: 'Tasks', limit: 50, type: 'Service' });
  assert.equal(check({ action: 'list', payload: { table: 'Orders', type: 'Service' } }).response.status, 'invalid');
  assert.equal(check({ action: 'list', payload: { table: 'Tasks', type: 'Support' } }).response.status, 'invalid');
});

test('invoice.draft: חיפוש ההזמנה לפני הטיוטה, כדי לא להפיק מסמך להזמנה שבוטלה או זוכתה', () => {
  const withOrder = check({ action: 'invoice.draft', payload: { docType: 'TaxInvoiceReceipt', customerId: 'CUST-0001', orderId: 'ord-0004', description: 'הזמנה', total: 100 } });
  assert.equal(withOrder.formula.order, '{OrderId}="ORD-0004"');
  const noOrder = check({ action: 'invoice.draft', payload: { docType: 'TaxInvoice', customerId: 'CUST-0001', description: 'ייעוץ', total: 100 } });
  assert.equal(noOrder.formula.order, 'FALSE()');
});

test('מקור לא מורשה נחסם גם בצוות', () => {
  assert.equal(check({ action: 'dashboard', payload: {} }, { origin: 'https://evil.example' }).httpStatus, 403);
});

test('dashboard: הכנסה החודש ממסמכים שהופקו, חשבוניות פתוחות, לידים, משימות להיום, הזמנות', () => {
  const month = today.slice(0, 7);
  const nodes = {
    'מסמכים': [
      rec({ Status: 'Issued', DocType: 'TaxInvoiceReceipt', IssueDate: `${month}-01`, Total: 1000, PaymentStatus: 'Paid' }),
      rec({ Status: 'Issued', DocType: 'TaxInvoice', IssueDate: `${month}-02`, Total: 500.5, PaymentStatus: 'Unpaid' }),
      rec({ Status: 'Issued', DocType: 'Receipt', IssueDate: `${month}-02`, Total: 500.5, PaymentStatus: 'Paid' }),
      rec({ Status: 'Issued', DocType: 'TaxInvoice', IssueDate: '2020-01-01', Total: 99, PaymentStatus: 'Paid' }),
      rec({ Status: 'Draft', DocType: 'TaxInvoice', Total: 1 }),
      rec({ Status: 'Rejected', DocType: 'TaxInvoice', Total: 1 }),
    ],
    'לידים': [rec({ Status: 'New' }), rec({ Status: 'New' }), rec({ Status: 'Won' })],
    'משימות': [rec({ Title: 'היום', Type: 'Service', Status: 'Open', DueDate: today, Priority: 'High' }), rec({ Title: 'שירות סגור', Type: 'Service', Status: 'Done' }), rec({ Title: 'עבר', Status: 'InProgress', DueDate: '2020-01-01' }), rec({ Title: 'מחר', Status: 'Open', DueDate: '2999-01-01' }), rec({ Title: 'נסגר', Status: 'Done', DueDate: today })],
    'הזמנות לצוות': [rec({ Status: 'New' }), rec({ Status: 'Paid' }), rec({ Status: 'Paid' })],
  };
  const { response: r } = run(DASH, { nodes })[0];
  assert.deepEqual(r.revenueMonth, { month, total: 1500.5, documents: 2 });
  assert.deepEqual(r.invoices, { unpaid: { count: 1, total: 500.5 }, inProgress: 1, rejected: 1 });
  assert.deepEqual(r.leadsByStatus, { New: 2, Won: 1 });
  assert.equal(r.tasksToday.count, 2);
  assert.equal(r.tasksToday.items[0].title, 'עבר');
  assert.equal(r.tasksToday.items[0].type, 'Sales');
  assert.equal(r.serviceOpen, 1);
  assert.deepEqual(r.ordersByStatus, { New: 1, Paid: 2 });
});

test('list: רק שדות מהרשימה המותרת, החדשים קודם, חיתוך ל-limit', () => {
  const input = [
    rec({ OrderId: 'ORD-0001', Status: 'New', Notes: 'PAY:TX-secret', Total: 10 }, '2026-12-01T10:00:00.000Z'),
    rec({ OrderId: 'ORD-0002', Status: 'Paid', Notes: 'x', Total: 20 }, '2026-12-03T10:00:00.000Z'),
    rec({ OrderId: 'ORD-0003', Status: 'Paid', Total: 30 }, '2026-12-02T10:00:00.000Z'),
  ];
  const { response: r } = run(LIST, { input, nodes: { 'בדיקת בקשת צוות': [{ payload: { table: 'Orders', limit: 2 } }] } })[0];
  assert.equal(r.total, 3);
  assert.equal(r.count, 2);
  assert.deepEqual(r.rows.map((x) => x.OrderId), ['ORD-0002', 'ORD-0003']);
  assert.equal(JSON.stringify(r).includes('PAY:'), false);
  assert.equal(r.rows[0].Notes, undefined);
});

test('list Tasks: בלי Type נחשב Sales, וסינון Service מחזיר רק פניות שירות', () => {
  const input = [
    rec({ Title: 'ליד חם', Status: 'Open' }, '2026-12-01T10:00:00.000Z'),
    rec({ Title: 'לקוח שואל על משלוח', Type: 'Service', Channel: 'Store', Status: 'Open' }, '2026-12-02T10:00:00.000Z'),
    rec({ Title: 'בדיקת תשלום', Type: 'Ops', Channel: 'Store', Status: 'Open' }, '2026-12-03T10:00:00.000Z'),
  ];
  const all = run(LIST, { input, nodes: { 'בדיקת בקשת צוות': [{ payload: { table: 'Tasks', limit: 50 } }] } })[0].response;
  assert.deepEqual(all.rows.map((x) => x.Type), ['Ops', 'Service', 'Sales']);
  const service = run(LIST, { input, nodes: { 'בדיקת בקשת צוות': [{ payload: { table: 'Tasks', limit: 50, type: 'Service' } }] } })[0].response;
  assert.equal(service.type, 'Service');
  assert.equal(service.total, 1);
  assert.equal(service.rows[0].Channel, 'Store');
});

const statusRun = (status, order, { invoices = [], customer = rec({ CustomerId: 'CUST-0001', Email: 'a@b.co' }) } = {}) => run(STATUS, {
  nodes: {
    'בדיקת בקשת צוות': [{ payload: { orderId: 'ORD-0002', status } }],
    'הזמנה לעדכון': [order || {}],
    'לקוח להזמנה לעדכון': [customer],
    'מסמכים להזמנה לעדכון': invoices.length ? invoices : [{}],
  },
})[0];
const ord = (Status) => rec({ OrderId: 'ORD-0002', CustomerId: 'CUST-0001', Status, Total: 468, Lines: 'SE-AC-8001 × 1 · 429 ₪\nמשלוח (שליח עד הבית) · 39 ₪' });

test('order.status: כל המעברים המותרים עוברים, וכל השאר נדחים', () => {
  const allowed = { New: ['Paid', 'Cancelled'], Paid: ['Shipped', 'Cancelled'], Shipped: ['Delivered'], Delivered: ['Refunded'], Cancelled: [], Refunded: [] };
  for (const [from, list] of Object.entries(allowed)) {
    for (const to of ['Paid', 'Shipped', 'Delivered', 'Cancelled', 'Refunded']) {
      const r = statusRun(to, ord(from));
      assert.equal(r.route, list.includes(to) ? 'update' : 'done', `${from}→${to}`);
      if (!list.includes(to)) assert.equal(r.response.reason, 'bad_transition');
    }
  }
});

test('order.status New→Paid (אישור ידני, למשל העברה): טיוטת מסמך, ורק אם אין מסמך חי', () => {
  const r = statusRun('Paid', ord('New'));
  assert.equal(r.needInvoice, true);
  assert.equal(r.invoice.DocType, 'TaxInvoiceReceipt');
  assert.equal(r.invoice.Total, 468);
  const again = statusRun('Paid', ord('New'), { invoices: [rec({ OrderId: 'ORD-0002', Status: 'Queued', DocType: 'TaxInvoiceReceipt' })] });
  assert.equal(again.needInvoice, false);
  assert.equal(statusRun('Shipped', ord('Paid')).needInvoice, false);
});

test('order.status: הזמנה שלא קיימת', () => {
  assert.equal(statusRun('Paid', null).response.reason, 'order_not_found');
});

test('R47: table ברמת הבקשה חייב להתאים לפעולה (ב-list: ל-payload.table)', () => {
  assert.equal(check({ action: 'task.update', table: 'Tasks', payload: { recordId: 'rec00000000000001', status: 'Done' } }).route, 'task.update');
  assert.equal(check({ action: 'task.update', table: 'Orders', payload: { recordId: 'rec00000000000001', status: 'Done' } }).response.status, 'wrong_table');
  assert.equal(check({ action: 'order.status', table: 'Orders', payload: { orderId: 'ORD-0001', status: 'Shipped' } }).route, 'order.status');
  assert.equal(check({ action: 'invoice.draft', table: 'Leads', payload: { docType: 'Receipt', customerId: 'CUST-0003', description: 'תשלום', total: 100 } }).httpStatus, 400);
  assert.equal(check({ action: 'list', table: 'Orders', payload: { table: 'Orders' } }).route, 'list');
  assert.equal(check({ action: 'list', table: 'Invoices', payload: { table: 'Orders' } }).response.status, 'wrong_table');
  assert.equal(check({ action: 'dashboard', table: 'Orders', payload: {} }).response.status, 'wrong_table');
  assert.equal(check({ action: 'dashboard', payload: {} }).route, 'dashboard');
});
