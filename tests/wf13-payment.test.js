// בדיקות מקומיות ל-WF13, payment.confirmed (הדמיה): טבלת המצבים של docs/api-contract.md §2.2.
// הרצה:  node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, run, rec } = require('./wf13-harness');

const PAY = load('wf13-payment.js');
const VERIFY = load('wf13-payment-verify.js');

const PRIVATE = rec({ CustomerId: 'CUST-0001', Email: 'noa.levi@example.com', Name: 'נועה' });
const BUSINESS = rec({ CustomerId: 'CUST-0005', Email: 'b2b@example.org', Name: 'עסק', Company: 'עסק בע"מ' });
const orderRec = (fields) => rec(Object.assign({ OrderId: 'ORD-0017', CustomerId: 'CUST-0001', Total: 1815, Status: 'New', Lines: 'SE-AU-3003 × 1 · 1,790 ₪\nמשלוח (נקודת איסוף או לוקר) · 25 ₪' }, fields));
const REQ = { orderId: 'ORD-0017', email: 'noa.levi@example.com', txId: 'TX-111111', amount: 1815, currency: 'ILS', method: 'card', installments: 1 };

function decide({ order = orderRec({}), customer = PRIVATE, invoices = [], req = {} } = {}) {
  return run(PAY, { nodes: { 'בדיקת הבקשה': [{ payload: Object.assign({}, REQ, req) }], 'ההזמנה לתשלום': [order || {}], 'לקוח ההזמנה': [customer || {}], 'מסמכים להזמנה': invoices.length ? invoices : [{}] } })[0];
}

test('New + סכום נכון: ממשיכים. סימון PAY בשורה ראשונה, טיוטת חשבונית מס/קבלה ללקוח פרטי', () => {
  const r = decide({ order: orderRec({ Notes: 'הערה קודמת' }) });
  assert.equal(r.route, 'pay');
  assert.equal(r.marker, 'PAY:TX-111111');
  assert.equal(r.notes, 'PAY:TX-111111\nהערה קודמת');
  assert.equal(r.needInvoice, true);
  assert.deepEqual(r.invoice, {
    DocType: 'TaxInvoiceReceipt', CustomerId: 'CUST-0001', OrderId: 'ORD-0017',
    Description: 'SE-AU-3003 × 1 · 1,790 ₪\nמשלוח (נקודת איסוף או לוקר) · 25 ₪', Total: 1815, PaymentStatus: 'Paid', Status: 'Draft',
  });
  assert.equal(r.response.status, 'paid');
});

test('לקוח עסקי (יש Company): חשבונית מס ששולמה', () => {
  const r = decide({ order: orderRec({ CustomerId: 'CUST-0005' }), customer: BUSINESS, req: { email: 'b2b@example.org' } });
  assert.equal(r.invoice.DocType, 'TaxInvoice');
  assert.equal(r.invoice.PaymentStatus, 'Paid');
});

test('הסכום נבדק באגורות: 1815.004 עובר, 1815.01 נדחה ונרשם', () => {
  assert.equal(decide({ req: { amount: 1815.004 } }).route, 'pay');
  const r = decide({ req: { amount: 1815.01 } });
  assert.equal(r.route, 'alert');
  assert.equal(r.response.reason, 'amount_mismatch');
  assert.equal(r.errorLog.Severity, 'High');
  assert.equal(r.task.Priority, 'High');
  assert.equal(r.task.RelatedId, 'ORD-0017');
});

test('Paid עם אותו txId בלי מסמך (הטיוטה נכשלה בניסיון הקודם): משלימים רק את הטיוטה', () => {
  const r = decide({ order: orderRec({ Status: 'Paid', Notes: 'PAY:TX-111111\nישן' }) });
  assert.equal(r.route, 'pay');
  assert.equal(r.resume, true);
  assert.equal(r.notes, 'PAY:TX-111111\nישן');
  assert.equal(r.needInvoice, true);
  assert.equal(r.invoice.DocType, 'TaxInvoiceReceipt');
  assert.equal(r.invoice.OrderId, 'ORD-0017');
  assert.equal(r.response.status, 'paid');
  const rejectedOnly = decide({ order: orderRec({ Status: 'Paid', Notes: 'PAY:TX-111111' }), invoices: [rec({ OrderId: 'ORD-0017', Status: 'Rejected', DocType: 'TaxInvoiceReceipt' })] });
  assert.equal(rejectedOnly.route, 'pay');
  const other = decide({ order: orderRec({ Status: 'Paid', Notes: 'PAY:TX-999999' }) });
  assert.equal(other.route, 'alert');
});

test('Paid עם אותו txId ויש מסמך: duplicate, בלי כתיבה ובלי מסמך שני', () => {
  const r = decide({ order: orderRec({ Status: 'Paid', Notes: 'PAY:TX-111111\nישן' }), invoices: [rec({ OrderId: 'ORD-0017', Status: 'Queued', DocType: 'TaxInvoiceReceipt' })] });
  assert.equal(r.route, 'done');
  assert.equal(r.response.ok, true);
  assert.equal(r.response.status, 'duplicate');
});

test('Paid עם txId אחר: double_payment, ErrorLog ומשימה', () => {
  const r = decide({ order: orderRec({ Status: 'Paid', Notes: 'PAY:TX-999999' }) });
  assert.equal(r.route, 'alert');
  assert.equal(r.response.reason, 'double_payment');
  assert.match(r.errorLog.Message, /TX-111111/);
});

test('New עם סימון של עסקה אחרת (תשלום במקביל): double_payment', () => {
  const r = decide({ order: orderRec({ Notes: 'PAY:TX-222222' }) });
  assert.equal(r.response.reason, 'double_payment');
});

test('ניסיון חוזר אחרי כשל באמצע (New עם הסימון שלנו): ממשיכים בלי לשכפל את הסימון', () => {
  const r = decide({ order: orderRec({ Notes: 'PAY:TX-111111\nהערה' }) });
  assert.equal(r.route, 'pay');
  assert.equal(r.notes, 'PAY:TX-111111\nהערה');
});

test('Cancelled / Shipped / Delivered: order_not_payable', () => {
  for (const Status of ['Cancelled', 'Shipped', 'Delivered', 'Refunded']) {
    const r = decide({ order: orderRec({ Status }) });
    assert.equal(r.response.reason, 'order_not_payable', Status);
    assert.equal(r.route, 'alert');
  }
});

test('הזמנה לא קיימת, או מייל של לקוח אחר: אותה תשובה בדיוק', () => {
  const a = decide({ order: null });
  const b = decide({ req: { email: 'other@example.com' } });
  assert.deepEqual(a, b);
  assert.equal(a.response.reason, 'order_not_found');
  assert.equal(a.route, 'done');
});

test('כבר יש מסמך חי להזמנה: לא יוצרים טיוטה שנייה', () => {
  const r = decide({ invoices: [rec({ OrderId: 'ORD-0017', Status: 'Issued', DocType: 'TaxInvoiceReceipt' })] });
  assert.equal(r.needInvoice, false);
  assert.equal(r.invoice, null);
  const rejected = decide({ invoices: [rec({ OrderId: 'ORD-0017', Status: 'Rejected', DocType: 'TaxInvoiceReceipt' })] });
  assert.equal(rejected.needInvoice, true);
});

test('אימות הסימון: ממשיכים רק אם השורה הראשונה שלנו וההזמנה עדיין New', () => {
  const decision = decide({});
  const verify = (fields) => run(VERIFY, { input: [rec(fields)], nodes: { 'בדיקת התשלום': [decision] } })[0];
  assert.equal(verify({ Notes: 'PAY:TX-111111\nהערה', Status: 'New' }).verified, true);
  const lost = verify({ Notes: 'PAY:TX-222222\nPAY:TX-111111', Status: 'New' });
  assert.equal(lost.verified, false);
  assert.equal(lost.response.reason, 'in_progress');
  assert.equal(verify({ Notes: 'PAY:TX-111111', Status: 'Paid' }).verified, false);
  // השלמת טיוטה (resume): Paid עם הסימון שלנו עובר, סימון של עסקה אחרת או מצב אחר לא
  const resume = decide({ order: orderRec({ Status: 'Paid', Notes: 'PAY:TX-111111' }) });
  const verifyResume = (fields) => run(VERIFY, { input: [rec(fields)], nodes: { 'בדיקת התשלום': [resume] } })[0];
  assert.equal(verifyResume({ Notes: 'PAY:TX-111111', Status: 'Paid' }).verified, true);
  assert.equal(verifyResume({ Notes: 'PAY:TX-222222', Status: 'Paid' }).verified, false);
  assert.equal(verifyResume({ Notes: 'PAY:TX-111111', Status: 'Cancelled' }).verified, false);
});
