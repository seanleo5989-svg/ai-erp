// WF13 · בדיקת בקשה ממערכת הצוות (CRM).
// הקוד הזה רץ בצומת Code "בדיקת בקשת צוות" ב-WF13 (מצב Run Once for All Items).
// הבקשה כבר עברה אימות כותרת (Header Auth, x-aierp-key) בצומת ה-Webhook. כאן: מבנה, רשימה מותרת
// של פעולות וטבלאות, וערכים בתבנית קבועה בלבד. Why Code: חמש פעולות עם סכמה שונה לכל אחת.
// הבדיקות המקומיות: tests/wf13-staff.test.js.
//
// פלט: פריט אחד. route = שם הפעולה, או 'error' עם response ו-httpStatus.

const ORIGINS = ['http://127.0.0.1:8795', 'http://localhost:8795', 'https://seanleo5989-svg.github.io'];
// R47: table ברמת הבקשה, אם נשלח, חייב להתאים לפעולה. ב-list הוא חייב להתאים ל-payload.table. בקשה בלי table עובדת כרגיל
const ACTION_TABLE = { dashboard: '', 'invoice.draft': 'Invoices', 'order.status': 'Orders', 'task.update': 'Tasks' };
const TABLES = ['Orders', 'Invoices', 'Leads', 'Tasks', 'Customers', 'Products', 'ErrorLog'];
const DOC_TYPES = ['TaxInvoice', 'TaxInvoiceReceipt', 'Receipt'];
const ORDER_STATUS = ['Paid', 'Shipped', 'Delivered', 'Cancelled', 'Refunded'];
const TASK_STATUS = ['Open', 'InProgress', 'Done'];
const TASK_TYPES = ['Sales', 'Service', 'Ops']; // D-19. משימה בלי Type נחשבת Sales

const item = $input.first().json || {};
const headers = item.headers || {};
const body = item.body;
const text = (v) => (v === undefined || v === null ? '' : String(v)).replace(/[ \t]+/gu, ' ').trim();
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const q = (v) => '"' + String(v).replace(/\\/gu, '\\\\').replace(/"/gu, '\\"') + '"';
const fail = (httpStatus, status, message) => [{ json: { route: 'error', httpStatus, response: { ok: false, status, message } } }];

const origin = text(headers.origin);
if (origin && !ORIGINS.includes(origin)) return fail(403, 'forbidden', 'הבקשה הגיעה ממקור לא מורשה');
if (!isObj(body)) return fail(400, 'invalid', 'הבקשה לא במבנה הנכון');
let size = 0;
try { size = JSON.stringify(body).length; } catch (error) { size = Infinity; }
if (size > 8000) return fail(400, 'too_large', 'הבקשה ארוכה מדי');

const action = text(body.action);
const p = isObj(body.payload) ? body.payload : {};
const errors = [];
const need = (cond, msg) => { if (!cond) errors.push(msg); };
let payload = {};
let formula = {};

if (action === 'dashboard') {
  payload = {};
} else if (action === 'list') {
  const table = text(p.table);
  const limit = p.limit === undefined || p.limit === null || p.limit === '' ? 50 : Number(p.limit);
  need(TABLES.includes(table), 'טבלה מהרשימה: ' + TABLES.join(', '));
  need(Number.isInteger(limit) && limit >= 1 && limit <= 100, 'limit בין 1 ל-100');
  const type = text(p.type);
  need(!type || (table === 'Tasks' && TASK_TYPES.includes(type)), 'סינון type רק בטבלת Tasks: ' + TASK_TYPES.join(' / '));
  payload = type ? { table, limit, type } : { table, limit };
} else if (action === 'invoice.draft') {
  const docType = text(p.docType);
  const customerId = text(p.customerId).toUpperCase();
  const orderId = text(p.orderId).toUpperCase();
  const description = typeof p.description === 'string' ? p.description.trim() : '';
  const total = Number(p.total);
  need(DOC_TYPES.includes(docType), 'סוג מסמך: ' + DOC_TYPES.join(' / '));
  need(/^CUST-\d{4}$/u.test(customerId), 'לקוח בצורה CUST-0000');
  need(!orderId || /^ORD-\d{4,6}$/u.test(orderId), 'הזמנה בצורה ORD-0000, או ריק למסמך בלי הזמנה');
  need(description.length >= 2 && description.length <= 500, 'תיאור 2–500 תווים');
  need(Number.isFinite(total) && total > 0 && total <= 1000000, 'סכום כולל מע"מ, חיובי');
  const paymentStatus = docType === 'TaxInvoice' ? (text(p.paymentStatus) === 'Paid' ? 'Paid' : 'Unpaid') : 'Paid';
  // טיוטה בלבד. WF1 מאמת אותה (לקוח קיים, הזמנה, מע"מ, כפילות) ומפיק מספר
  payload = { draft: { DocType: docType, CustomerId: customerId, OrderId: orderId, Description: description, Total: Math.round(total * 100) / 100, PaymentStatus: paymentStatus, Status: 'Draft' } };
  // הזמנה שבוטלה או זוכתה לא מקבלת מסמך מס (כלל 10 ב-WF1). בודקים כבר כאן, כדי לא ליצור טיוטה שתידחה
  formula = { order: orderId ? '{OrderId}=' + q(orderId) : 'FALSE()' };
} else if (action === 'order.status') {
  const orderId = text(p.orderId).toUpperCase();
  const status = text(p.status);
  need(/^ORD-\d{4,6}$/u.test(orderId), 'הזמנה בצורה ORD-0000');
  need(ORDER_STATUS.includes(status), 'סטטוס: ' + ORDER_STATUS.join(' / '));
  payload = { orderId, status };
  formula = { order: '{OrderId}=' + q(orderId), invoices: '{OrderId}=' + q(orderId) };
} else if (action === 'task.update') {
  const recordId = text(p.recordId);
  const status = text(p.status);
  need(/^rec[A-Za-z0-9]{14}$/u.test(recordId), 'מזהה רשומה של Airtable (rec…)');
  need(TASK_STATUS.includes(status), 'סטטוס משימה: ' + TASK_STATUS.join(' / '));
  payload = { recordId, status };
} else {
  return fail(400, 'unknown_action', 'פעולה לא מוכרת');
}

const sentTable = text(body.table);
const wantTable = action === 'list' ? payload.table : ACTION_TABLE[action];
if (sentTable && sentTable !== wantTable) {
  return fail(400, 'wrong_table', wantTable ? 'הטבלה לא מתאימה לפעולה: ' + action + ' עובדת על ' + wantTable : 'לפעולה ' + action + ' לא שולחים table');
}
if (errors.length) return fail(400, 'invalid', 'חלק מהפרטים חסרים או לא תקינים: ' + errors.join('; '));
return [{ json: { route: action, payload, formula } }];
