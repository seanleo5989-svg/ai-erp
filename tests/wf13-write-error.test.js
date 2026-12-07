// בדיקות מקומיות ל-WF13, כשל בשמירה ל-Airtable (B6): תשובת 503 בעברית ורשומת ErrorLog.
// הרצה:  node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load, run } = require('./wf13-harness');

const CODE = load('wf13-write-error.js');
const PUBLIC_ORDER = { route: 'order.create', ip: '10.0.0.1', payload: { storeOrderId: 'SE-10247', email: 'noa.levi@example.com', phone: '050-0000000' } };
const ORDER_CALC = { order: { OrderId: 'ORD-0018', StoreOrderId: 'SE-10247' } };
const PUBLIC_PAY = { route: 'payment.confirmed', ip: '10.0.0.1', payload: { orderId: 'ORD-0017', email: 'noa.levi@example.com', txId: 'TX-111111' } };
const STAFF_DRAFT = { route: 'invoice.draft', payload: { draft: { DocType: 'TaxInvoice', CustomerId: 'CUST-0005', OrderId: 'ORD-0002' } } };
const STAFF_TASK = { route: 'task.update', payload: { recordId: 'recTASK0000000001', status: 'Done' } };
const AIRTABLE_ERR = [{ error: { message: 'The service is receiving too many requests from you', description: 'rate limit' } }];

// n8n זורק כשמבקשים צומת שלא רץ. הבדיקה מדמה את זה
const nodesFor = (map) => map;

test('order.create נכשל אחרי 2 ניסיונות: 503, unavailable, הודעה בעברית, בלי שם הצומת ובלי פרטי השגיאה', () => {
  const r = run(CODE, { input: AIRTABLE_ERR, prevNode: 'יצירת הזמנה', execution: { id: '1234' }, nodes: nodesFor({ 'בדיקת הבקשה': [PUBLIC_ORDER], 'חישוב ההזמנה': [ORDER_CALC] }) })[0];
  assert.equal(r.httpStatus, 503);
  assert.equal(r.response.ok, false);
  assert.equal(r.response.status, 'unavailable');
  assert.equal(r.response.error, 'write_failed');
  assert.match(r.response.message, /ההזמנה/);
  assert.equal(r.response.step, undefined);
  assert.doesNotMatch(JSON.stringify(r.response), /too many|Airtable|יצירת הזמנה/);
  assert.equal(r.errorLog.Node, 'יצירת הזמנה');
  assert.equal(r.errorLog.RecordRef, 'ORD-0018');
  assert.equal(r.errorLog.Severity, 'High');
  assert.equal(r.errorLog.Status, 'Open');
  assert.match(r.errorLog.Message, /order\.create/);
  assert.match(r.errorLog.Message, /too many requests/);
  assert.match(r.errorLog.Message, /הרצה 1234/);
});

test('ErrorLog לא שומר מייל או טלפון של הלקוח', () => {
  const r = run(CODE, { input: AIRTABLE_ERR, prevNode: 'יצירת לקוח', nodes: { 'בדיקת הבקשה': [PUBLIC_ORDER], 'חישוב ההזמנה': [ORDER_CALC] } })[0];
  const all = JSON.stringify(r);
  assert.doesNotMatch(all, /noa\.levi|050-0000000/);
  assert.equal(r.errorLog.RecordRef, 'ORD-0018');
});

test('payment.confirmed: מספר ההזמנה כמזהה, והודעה שלא מחייבים שוב', () => {
  const r = run(CODE, { input: AIRTABLE_ERR, prevNode: 'טיוטה ב-Invoices', nodes: { 'בדיקת הבקשה': [PUBLIC_PAY] } })[0];
  assert.equal(r.httpStatus, 503);
  assert.equal(r.errorLog.RecordRef, 'ORD-0017');
  assert.equal(r.errorLog.Node, 'טיוטה ב-Invoices');
  assert.match(r.response.message, /לא מחייבים שוב/);
});

test('צוות: מזהים לפי הצומת שנכשל, הצוות רואה את השלב', () => {
  const r = run(CODE, { input: AIRTABLE_ERR, prevNode: 'טיוטת מסמך ידנית', nodes: { 'בדיקת בקשת צוות': [STAFF_DRAFT] } })[0];
  assert.equal(r.httpStatus, 503);
  assert.equal(r.response.status, 'unavailable');
  assert.equal(r.response.step, 'טיוטת מסמך ידנית');
  assert.match(r.response.message, /ErrorLog/);
  assert.equal(r.errorLog.RecordRef, 'ORD-0002');
  assert.match(r.errorLog.Message, /invoice\.draft/);
  const t = run(CODE, { input: [{ error: 'NodeApiError: 422' }], prevNode: 'עדכון משימה', nodes: { 'בדיקת בקשת צוות': [STAFF_TASK] } })[0];
  assert.equal(t.errorLog.RecordRef, 'recTASK0000000001');
  assert.match(t.errorLog.Message, /422/);
});

test('בלי $prevNode ובלי פירוט שגיאה: עדיין תשובה תקינה ו-ErrorLog', () => {
  const r = run(CODE, { input: [{}], nodes: { 'בדיקת הבקשה': [PUBLIC_ORDER], 'חישוב ההזמנה': [ORDER_CALC] } })[0];
  assert.equal(r.httpStatus, 503);
  assert.equal(r.errorLog.Node, 'לא ידוע');
  assert.match(r.errorLog.Message, /שגיאה בלי פירוט/);
});

test('הודעת שגיאה ארוכה מקוצרת ל-300 תווים', () => {
  const r = run(CODE, { input: [{ error: { message: 'x'.repeat(2000) } }], prevNode: 'סימון ההזמנה Paid', nodes: { 'בדיקת הבקשה': [PUBLIC_PAY] } })[0];
  assert.ok(r.errorLog.Message.length < 400);
});

test('התבנית: 11 צמתי הכתיבה עם ניסיון חוזר ויציאת שגיאה, ושני צמתי הכשל מחוברים לתשובות', () => {
  const tpl = fs.readFileSync(path.join(__dirname, '..', 'workflows', 'src', 'wf13.sdk.template.js'), 'utf8');
  const WRITES = ['createCustomer', 'createOrder', 'writeMarker', 'markPaid', 'createDraft', 'logPayIssue', 'payTask', 'manualDraft', 'stUpdate', 'stDraft', 'taskUpdate'];
  for (const v of WRITES) {
    const m = tpl.match(new RegExp('const ' + v + ' = node\\(\\{[\\s\\S]*?\\n\\}\\);'));
    assert.ok(m, 'חסר צומת ' + v);
    assert.match(m[0], /\.\.\.writeSafety/, v + ' בלי writeSafety');
    assert.match(tpl, new RegExp(v + '\\.onError\\('), v + ' בלי חיבור ליציאת השגיאה');
  }
  assert.match(tpl, /retryOnFail: true, maxTries: 2, waitBetweenTries: 2000, onError: 'continueErrorOutput'/);
  assert.match(tpl, /__CODE_WRITE_ERROR__/);
  assert.match(tpl, /writeErrorWeb[\s\S]*respondWeb/);
  assert.match(tpl, /writeErrorStaff[\s\S]*respondStaff/);
});
